/**
 * Warehouse & Inventory HTTP routes (Phase 7.1).
 */
import { Router } from 'express';
import type { NodeContext } from '../context.js';
import {
  getWarehouseStock,
  recordStockMovement,
  registerInventoryBatch,
  registerInventoryItem,
  type WarehouseDeps,
} from '../modules/warehouse/index.js';
import type { AuthRequest } from './auth.js';

export function buildWarehouseRouter(ctx: NodeContext): Router {
  const router = Router();
  const deps: WarehouseDeps = {
    db: ctx.db,
    signingKeyPem: ctx.keys.signingKeyPem,
    orgId: ctx.orgId,
  };

  router.post('/warehouse/items', (req: AuthRequest, res) => {
    const actor = req.actor;
    if (!actor) return res.status(401).json({ error: 'authentication required' });
    try {
      const result = registerInventoryItem(deps, actor, req.body ?? {});
      res.status(201).json(result);
    } catch (e) {
      const msg = (e as Error).message;
      res.status(msg.includes('Forbidden') ? 403 : 400).json({ error: msg });
    }
  });

  router.post('/warehouse/batches', (req: AuthRequest, res) => {
    const actor = req.actor;
    if (!actor) return res.status(401).json({ error: 'authentication required' });
    try {
      const result = registerInventoryBatch(deps, actor, req.body ?? {});
      res.status(201).json(result);
    } catch (e) {
      const msg = (e as Error).message;
      res.status(msg.includes('Forbidden') ? 403 : 400).json({ error: msg });
    }
  });

  router.post('/warehouse/movements', (req: AuthRequest, res) => {
    const actor = req.actor;
    if (!actor) return res.status(401).json({ error: 'authentication required' });
    try {
      const result = recordStockMovement(deps, actor, req.body ?? {});
      res.status(201).json(result);
    } catch (e) {
      const msg = (e as Error).message;
      res.status(msg.includes('Forbidden') ? 403 : 400).json({ error: msg });
    }
  });

  router.get('/warehouse/stock', (req: AuthRequest, res) => {
    const actor = req.actor;
    if (!actor) return res.status(401).json({ error: 'authentication required' });
    try {
      const stock = getWarehouseStock(deps, actor);
      res.json({ items: stock });
    } catch (e) {
      const msg = (e as Error).message;
      res.status(msg.includes('Forbidden') ? 403 : 400).json({ error: msg });
    }
  });

  return router;
}
