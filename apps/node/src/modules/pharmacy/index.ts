/**
 * Pharmacy module (Phase 3.1).
 *
 * Medication requests (physician) and dispensing (pharmacist).
 * Dispensing draws from warehouse inventory batches (earliest expiry first),
 * never goes negative, never uses expired stock, and happens once per request.
 */
import type Database from 'better-sqlite3';
import { ulid } from 'ulid';
import { appendEntry } from '../../core/log-store.js';
import { authorize, type Actor } from '../../core/authorize.js';
import type { EventBus } from '../../core/event-bus.js';

export interface PharmacyDeps {
  db: Database.Database;
  signingKeyPem: string;
  orgId: string;
  bus: EventBus;
  enabled: boolean;
}

/**
 * Create a medication request (physician proposes).
 */
export function createMedicationRequest(
  deps: PharmacyDeps,
  actor: Actor,
  input: { patient_id: string; medication_code: string; quantity: number; unit?: string; notes?: string },
): { requestId: string; status: string } {
  const { db, signingKeyPem, orgId, bus } = deps;
  const decision = authorize(db, signingKeyPem, orgId, actor, 'propose', 'medication_request', { patientId: input.patient_id });
  if (!decision.allowed) throw new Error(`FORBIDDEN: ${decision.reason}`);

  if (!Number.isInteger(input.quantity) || input.quantity <= 0) throw new Error('INVALID_QUANTITY: must be a positive whole number');
  if (!db.prepare('SELECT 1 FROM patients WHERE patient_id = ?').get(input.patient_id)) throw new Error('NOT_FOUND: patient');
  if (!db.prepare('SELECT 1 FROM inventory_items WHERE item_id = ?').get(input.medication_code)) throw new Error('NOT_FOUND: medication');

  const requestId = ulid();
  appendEntry(db, signingKeyPem, {
    chainId: 'LOCAL',
    orgId,
    patientId: input.patient_id,
    type: 'MedicationRequested',
    payload: {
      request_id: requestId,
      patient_id: input.patient_id,
      medication_code: input.medication_code,
      quantity: input.quantity,
      unit: input.unit ?? 'unit',
      notes: input.notes ?? null,
    },
    authorId: actor.userId,
    shareClass: 'LOCAL_ONLY',
  });

  bus.publish('pharmacy', 'MedicationRequested', {
    requestId,
    patientId: input.patient_id,
    medicationCode: input.medication_code,
    quantity: input.quantity,
  }, `med-req-${requestId}`);

  return { requestId, status: 'pending' };
}

/**
 * Dispense a medication (pharmacist). Decrements stock; throws if insufficient.
 */
export function dispenseMedication(
  deps: PharmacyDeps,
  actor: Actor,
  input: { request_id: string; quantity?: number; batch_id?: string; reason?: string },
): { dispensed: number; remaining: number; batches: Array<{ batch_id: string; quantity: number }> } {
  const { db, signingKeyPem, orgId, bus } = deps;
  const decision = authorize(db, signingKeyPem, orgId, actor, 'dispense', 'medication_request');
  if (!decision.allowed) throw new Error(`FORBIDDEN: ${decision.reason}`);

  // Look up the request from the log (most recent MedicationRequested with this id).
  const entry = db.prepare(
    `SELECT le.patient_id, ep.payload_json
     FROM log_entries le JOIN entry_payloads ep ON ep.entry_id = le.entry_id
     WHERE le.type = 'MedicationRequested' AND ep.payload_json LIKE ?
     ORDER BY le.seq DESC LIMIT 1`,
  ).get(`%"request_id":"${input.request_id}"%`) as
    | { patient_id: string; payload_json: string }
    | undefined;
  if (!entry) throw new Error('NOT_FOUND: medication request');

  const payload = JSON.parse(entry.payload_json) as {
    medication_code: string;
    quantity: number;
    unit: string;
  };
  const dispenseQty = input.quantity ?? payload.quantity;

  if (!Number.isInteger(dispenseQty) || dispenseQty <= 0) throw new Error('INVALID_QUANTITY: must be a positive whole number');
  // One dispensing closes the request, so it must cover exactly what was prescribed.
  if (dispenseQty !== payload.quantity) throw new Error(`QUANTITY_MISMATCH: dispense the prescribed quantity (${payload.quantity})`);

  const today = new Date().toISOString().slice(0, 10);
  const used: Array<{ batch_id: string; quantity: number }> = [];
  let remaining = 0;

  // Stock check, decrement and log append are one atomic step.
  db.transaction(() => {
    const already = db.prepare(
      `SELECT 1 FROM log_entries le JOIN entry_payloads ep ON ep.entry_id = le.entry_id
       WHERE le.type = 'MedicationDispensed' AND json_extract(ep.payload_json, '$.request_id') = ?`,
    ).get(input.request_id);
    if (already) throw new Error('ALREADY_DISPENSED: this request was already dispensed');

    const batches = db.prepare(
      'SELECT batch_id, quantity FROM inventory_batches WHERE item_id = ? AND quantity > 0 AND expiry_date >= ? ORDER BY expiry_date, batch_id',
    ).all(payload.medication_code, today) as Array<{ batch_id: string; quantity: number }>;

    let pool = batches;
    if (input.batch_id && batches[0]?.batch_id !== input.batch_id) {
      if (!input.reason?.trim()) throw new Error('REASON_REQUIRED: say why the earliest-expiry batch is not used');
      pool = batches.filter((b) => b.batch_id === input.batch_id);
    } else if (input.batch_id) {
      pool = batches.filter((b) => b.batch_id === input.batch_id);
    }

    const available = pool.reduce((n, b) => n + b.quantity, 0);
    if (available < dispenseQty) throw new Error(`INSUFFICIENT_STOCK: have ${available}, need ${dispenseQty}`);

    let need = dispenseQty;
    for (const b of pool) {
      if (need === 0) break;
      const take = Math.min(b.quantity, need);
      db.prepare('UPDATE inventory_batches SET quantity = quantity - ? WHERE batch_id = ?').run(take, b.batch_id);
      db.prepare(
        `INSERT INTO stock_movements (movement_id, item_id, batch_id, direction, quantity, reason, authorized_by, created_at)
         VALUES (?, ?, ?, 'out', ?, ?, ?, ?)`,
      ).run(`mov-${ulid()}`, payload.medication_code, b.batch_id, take, `Dispensed for request ${input.request_id}`, actor.userId, new Date().toISOString());
      used.push({ batch_id: b.batch_id, quantity: take });
      need -= take;
    }
    remaining = (db.prepare('SELECT COALESCE(SUM(quantity), 0) q FROM inventory_batches WHERE item_id = ?').get(payload.medication_code) as { q: number }).q;

    appendEntry(db, signingKeyPem, {
    chainId: 'LOCAL',
    orgId,
    patientId: entry.patient_id,
    type: 'MedicationDispensed',
    payload: {
      request_id: input.request_id,
      patient_id: entry.patient_id,
      medication_code: payload.medication_code,
      quantity: dispenseQty,
      unit: payload.unit,
      remaining_stock: remaining,
      batches: used,
      reason: input.reason ?? null,
    },
    authorId: actor.userId,
    shareClass: 'LOCAL_ONLY',
  });
  }).immediate();

  bus.publish('pharmacy', 'MedicationDispensed', {
    requestId: input.request_id,
    patientId: entry.patient_id,
    medicationCode: payload.medication_code,
    quantity: dispenseQty,
  }, `med-disp-${input.request_id}`);

  return { dispensed: dispenseQty, remaining, batches: used };
}
