/**
 * Warehouse & Inventory Module (Phase 7.1).
 *
 * Manages InventoryItem, InventoryBatch, and StockMovement projections.
 * Prevents negative stock, flags expired batches, and appends StockMovement
 * entries to the LOCAL hash chain.
 */
import { randomUUID } from 'node:crypto';
import type Database from 'better-sqlite3';
import { z } from 'zod';
import { appendEntry } from '../../core/log-store.js';
import { requirePermission, type Actor } from '../../core/authorize.js';

export interface WarehouseDeps {
  db: Database.Database;
  signingKeyPem: string;
  orgId: string;
}

const RegisterItemSchema = z.object({
  item_id: z.string().min(1).optional(),
  name: z.string().min(1),
  category: z.string().min(1),
  unit: z.string().min(1),
  reorder_level: z.number().int().min(0).default(0),
});

const RegisterBatchSchema = z.object({
  batch_id: z.string().min(1).optional(),
  item_id: z.string().min(1),
  quantity: z.number().int().min(0),
  expiry_date: z.string().min(1),
  supplier: z.string().min(1),
});

const RecordMovementSchema = z.object({
  item_id: z.string().min(1),
  batch_id: z.string().min(1).optional(),
  direction: z.enum(['in', 'out']),
  quantity: z.number().int().positive(),
  reason: z.string().min(1),
  authorized_by: z.string().min(1).optional(),
});

export function registerInventoryItem(
  deps: WarehouseDeps,
  actor: Actor,
  rawInput: unknown,
) {
  requirePermission(deps.db, deps.signingKeyPem, deps.orgId, actor, 'propose', 'warehouse_inventory');
  const input = RegisterItemSchema.parse(rawInput);
  const itemId = input.item_id ?? `item-${randomUUID()}`;
  const now = new Date().toISOString();

  deps.db.transaction(() => {
    deps.db
      .prepare(
        `INSERT INTO inventory_items (item_id, name, category, unit, reorder_level, created_at)
         VALUES (?, ?, ?, ?, ?, ?)`,
      )
      .run(itemId, input.name, input.category, input.unit, input.reorder_level, now);

    appendEntry(deps.db, deps.signingKeyPem, {
      chainId: 'LOCAL',
      orgId: deps.orgId,
      patientId: null,
      type: 'InventoryItemRegistered',
      authorId: actor.userId,
      shareClass: 'LOCAL_ONLY',
      payload: { item_id: itemId, ...input, created_at: now },
    });
  })();

  return { item_id: itemId, name: input.name, category: input.category, unit: input.unit, reorder_level: input.reorder_level };
}

export function registerInventoryBatch(
  deps: WarehouseDeps,
  actor: Actor,
  rawInput: unknown,
) {
  requirePermission(deps.db, deps.signingKeyPem, deps.orgId, actor, 'propose', 'warehouse_inventory');
  const input = RegisterBatchSchema.parse(rawInput);
  const item = deps.db
    .prepare(`SELECT item_id FROM inventory_items WHERE item_id = ?`)
    .get(input.item_id);
  if (!item) {
    throw new Error(`Inventory item not found: ${input.item_id}`);
  }

  const batchId = input.batch_id ?? `batch-${randomUUID()}`;
  const now = new Date().toISOString();

  deps.db.transaction(() => {
    deps.db
      .prepare(
        `INSERT INTO inventory_batches (batch_id, item_id, quantity, expiry_date, supplier, received_at)
         VALUES (?, ?, ?, ?, ?, ?)`,
      )
      .run(batchId, input.item_id, input.quantity, input.expiry_date, input.supplier, now);

    appendEntry(deps.db, deps.signingKeyPem, {
      chainId: 'LOCAL',
      orgId: deps.orgId,
      patientId: null,
      type: 'InventoryBatchRegistered',
      authorId: actor.userId,
      shareClass: 'LOCAL_ONLY',
      payload: { batch_id: batchId, ...input, received_at: now },
    });
  })();

  return { batch_id: batchId, item_id: input.item_id, quantity: input.quantity, expiry_date: input.expiry_date };
}

export function recordStockMovement(
  deps: WarehouseDeps,
  actor: Actor,
  rawInput: unknown,
) {
  requirePermission(deps.db, deps.signingKeyPem, deps.orgId, actor, 'propose', 'warehouse_inventory');
  const input = RecordMovementSchema.parse(rawInput);

  const item = deps.db
    .prepare(`SELECT item_id FROM inventory_items WHERE item_id = ?`)
    .get(input.item_id);
  if (!item) {
    throw new Error(`Inventory item not found: ${input.item_id}`);
  }

  const movementId = `mov-${randomUUID()}`;
  const now = new Date().toISOString();
  const authorizedBy = input.authorized_by ?? actor.userId;

  const entry = deps.db.transaction(() => {
    if (input.batch_id) {
      const batch = deps.db
        .prepare(`SELECT batch_id, quantity FROM inventory_batches WHERE batch_id = ? AND item_id = ?`)
        .get(input.batch_id, input.item_id) as { batch_id: string; quantity: number } | undefined;
      if (!batch) {
        throw new Error(`Inventory batch not found: ${input.batch_id}`);
      }
      const nextQty = input.direction === 'in' ? batch.quantity + input.quantity : batch.quantity - input.quantity;
      if (nextQty < 0) {
        throw new Error(`Insufficient stock in batch ${input.batch_id}: available=${batch.quantity}, requested=${input.quantity}`);
      }
      deps.db
        .prepare(`UPDATE inventory_batches SET quantity = ? WHERE batch_id = ?`)
        .run(nextQty, input.batch_id);
    } else if (input.direction === 'out') {
      // Deduct from non-expired batches FIFO by expiry_date, or any batch if needed, preventing negative total stock.
      const totalRow = deps.db
        .prepare(`SELECT COALESCE(SUM(quantity), 0) AS total FROM inventory_batches WHERE item_id = ?`)
        .get(input.item_id) as { total: number };
      if (totalRow.total < input.quantity) {
        throw new Error(`Insufficient stock for item ${input.item_id}: available=${totalRow.total}, requested=${input.quantity}`);
      }
      let remaining = input.quantity;
      const batches = deps.db
        .prepare(`SELECT batch_id, quantity FROM inventory_batches WHERE item_id = ? AND quantity > 0 ORDER BY expiry_date ASC`)
        .all(input.item_id) as Array<{ batch_id: string; quantity: number }>;
      for (const b of batches) {
        if (remaining <= 0) break;
        const take = Math.min(b.quantity, remaining);
        deps.db
          .prepare(`UPDATE inventory_batches SET quantity = quantity - ? WHERE batch_id = ?`)
          .run(take, b.batch_id);
        remaining -= take;
      }
    }

    deps.db
      .prepare(
        `INSERT INTO stock_movements (movement_id, item_id, batch_id, direction, quantity, reason, authorized_by, created_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
      )
      .run(movementId, input.item_id, input.batch_id ?? null, input.direction, input.quantity, input.reason, authorizedBy, now);

    return appendEntry(deps.db, deps.signingKeyPem, {
      chainId: 'LOCAL',
      orgId: deps.orgId,
      patientId: null,
      type: 'StockMovement',
      authorId: actor.userId,
      shareClass: 'LOCAL_ONLY',
      payload: {
        movement_id: movementId,
        item_id: input.item_id,
        batch_id: input.batch_id ?? null,
        direction: input.direction,
        quantity: input.quantity,
        reason: input.reason,
        authorized_by: authorizedBy,
        created_at: now,
      },
    });
  })();

  return { movement_id: movementId, entry_id: entry.entryId, direction: input.direction, quantity: input.quantity };
}

export function getWarehouseStock(deps: WarehouseDeps, actor: Actor) {
  requirePermission(deps.db, deps.signingKeyPem, deps.orgId, actor, 'read', 'warehouse_inventory');
  const nowIso = new Date().toISOString().slice(0, 10);
  const items = deps.db
    .prepare(`SELECT item_id, name, category, unit, reorder_level FROM inventory_items ORDER BY name ASC`)
    .all() as Array<{
    item_id: string;
    name: string;
    category: string;
    unit: string;
    reorder_level: number;
  }>;

  return items.map((item) => {
    const batches = deps.db
      .prepare(`SELECT batch_id, quantity, expiry_date, supplier FROM inventory_batches WHERE item_id = ? ORDER BY expiry_date ASC`)
      .all(item.item_id) as Array<{
      batch_id: string;
      quantity: number;
      expiry_date: string;
      supplier: string;
    }>;

    const totalQuantity = batches.reduce((sum, b) => sum + b.quantity, 0);
    const expiredBatches = batches.filter((b) => b.quantity > 0 && b.expiry_date < nowIso);

    return {
      ...item,
      total_quantity: totalQuantity,
      low_stock: totalQuantity <= item.reorder_level,
      expired_warning: expiredBatches.length > 0,
      expired_batch_ids: expiredBatches.map((b) => b.batch_id),
      batches,
    };
  });
}
