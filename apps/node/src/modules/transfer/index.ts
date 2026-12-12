/**
 * Inter-Hospital Transfer Module (Phase 7.2).
 *
 * Lifecycle: proposed -> accepted | rejected -> departed -> arrived.
 * Uses SHARE chain + sync_outbox for SHAREABLE transfer packets.
 */
import { randomUUID } from 'node:crypto';
import type Database from 'better-sqlite3';
import { z } from 'zod';
import { appendEntry } from '../../core/log-store.js';
import { requirePermission, type Actor } from '../../core/authorize.js';
import { enqueueSyncOutbox } from '../../core/sync/index.js';
import { transitionWorkflowState } from '../notifications/index.js';

export interface TransferDeps {
  db: Database.Database;
  signingKeyPem: string;
  orgId: string;
}

const CreateTransferSchema = z.object({
  transfer_id: z.string().min(1).optional(),
  origin_org: z.string().min(1).optional(),
  destination_org: z.string().min(1),
  patient_id: z.string().min(1),
  clinical_summary: z.string().min(1),
  urgency: z.enum(['routine', 'urgent', 'emergent']).default('routine'),
  reason: z.string().min(1),
});

const AcceptTransferSchema = z.object({
  assigned_attending: z.string().min(1),
  bed_id: z.string().min(1).optional(),
});

const RejectTransferSchema = z.object({
  reason: z.string().min(1),
});

export function createTransfer(deps: TransferDeps, actor: Actor, rawInput: unknown) {
  requirePermission(deps.db, deps.signingKeyPem, deps.orgId, actor, 'propose', 'patient_transfer', {
    patientId: (rawInput as { patient_id?: string })?.patient_id,
  });
  const input = CreateTransferSchema.parse(rawInput);
  const transferId = input.transfer_id ?? `xfer-${randomUUID()}`;
  const originOrg = input.origin_org ?? deps.orgId;
  const now = new Date().toISOString();

  const entry = deps.db.transaction(() => {
    deps.db
      .prepare(
        `INSERT INTO patient_transfers
         (transfer_id, origin_org, destination_org, patient_id, clinical_summary, urgency, reason, status, created_at, updated_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, 'proposed', ?, ?)`,
      )
      .run(
        transferId,
        originOrg,
        input.destination_org,
        input.patient_id,
        input.clinical_summary,
        input.urgency,
        input.reason,
        now,
        now,
      );

    const logEntry = appendEntry(deps.db, deps.signingKeyPem, {
      chainId: 'SHARE',
      orgId: deps.orgId,
      patientId: input.patient_id,
      type: 'PatientTransferProposed',
      authorId: actor.userId,
      shareClass: 'SHAREABLE',
      payload: {
        transfer_id: transferId,
        origin_org: originOrg,
        destination_org: input.destination_org,
        patient_id: input.patient_id,
        clinical_summary: input.clinical_summary,
        urgency: input.urgency,
        reason: input.reason,
        created_at: now,
      },
    });

    enqueueSyncOutbox(deps.db, logEntry.entryId, input.destination_org);
    transitionWorkflowState(deps.db, 'transfer', transferId, 'created', actor.userId);
    return logEntry;
  })();

  return { transfer_id: transferId, entry_id: entry.entryId, status: 'proposed' };
}

export function acceptTransfer(deps: TransferDeps, actor: Actor, transferId: string, rawInput: unknown) {
  requirePermission(deps.db, deps.signingKeyPem, deps.orgId, actor, 'resolve', 'patient_transfer');
  const input = AcceptTransferSchema.parse(rawInput);
  const transfer = deps.db
    .prepare(`SELECT * FROM patient_transfers WHERE transfer_id = ?`)
    .get(transferId) as { transfer_id: string; patient_id: string; origin_org: string; status: string } | undefined;

  if (!transfer) throw new Error(`Transfer not found: ${transferId}`);
  if (transfer.status !== 'proposed') throw new Error(`Transfer ${transferId} is ${transfer.status}, cannot accept`);

  const now = new Date().toISOString();
  const entry = deps.db.transaction(() => {
    if (input.bed_id) {
      const bed = deps.db
        .prepare(`SELECT bed_id, status FROM beds WHERE bed_id = ?`)
        .get(input.bed_id) as { bed_id: string; status: string } | undefined;
      if (!bed || bed.status !== 'available') {
        throw new Error(`Bed ${input.bed_id} is not available`);
      }
      deps.db.prepare(`UPDATE beds SET status = 'reserved' WHERE bed_id = ?`).run(input.bed_id);
    }

    deps.db
      .prepare(
        `UPDATE patient_transfers
         SET status = 'accepted', assigned_attending = ?, assigned_bed_id = ?, updated_at = ?
         WHERE transfer_id = ?`,
      )
      .run(input.assigned_attending, input.bed_id ?? null, now, transferId);

    const logEntry = appendEntry(deps.db, deps.signingKeyPem, {
      chainId: 'SHARE',
      orgId: deps.orgId,
      patientId: transfer.patient_id,
      type: 'PatientTransferAccepted',
      authorId: actor.userId,
      shareClass: 'SHAREABLE',
      payload: { transfer_id: transferId, ...input, accepted_at: now },
    });

    enqueueSyncOutbox(deps.db, logEntry.entryId, transfer.origin_org);
    transitionWorkflowState(deps.db, 'transfer', transferId, 'accepted', actor.userId);
    return logEntry;
  })();

  return { transfer_id: transferId, entry_id: entry.entryId, status: 'accepted' };
}

export function rejectTransfer(deps: TransferDeps, actor: Actor, transferId: string, rawInput: unknown) {
  requirePermission(deps.db, deps.signingKeyPem, deps.orgId, actor, 'resolve', 'patient_transfer');
  const input = RejectTransferSchema.parse(rawInput);
  const transfer = deps.db
    .prepare(`SELECT * FROM patient_transfers WHERE transfer_id = ?`)
    .get(transferId) as { transfer_id: string; patient_id: string; origin_org: string; status: string } | undefined;

  if (!transfer) throw new Error(`Transfer not found: ${transferId}`);
  if (transfer.status !== 'proposed') throw new Error(`Transfer ${transferId} is ${transfer.status}, cannot reject`);

  const now = new Date().toISOString();
  const entry = deps.db.transaction(() => {
    deps.db
      .prepare(`UPDATE patient_transfers SET status = 'rejected', rejection_reason = ?, updated_at = ? WHERE transfer_id = ?`)
      .run(input.reason, now, transferId);

    const logEntry = appendEntry(deps.db, deps.signingKeyPem, {
      chainId: 'SHARE',
      orgId: deps.orgId,
      patientId: transfer.patient_id,
      type: 'PatientTransferRejected',
      authorId: actor.userId,
      shareClass: 'SHAREABLE',
      payload: { transfer_id: transferId, reason: input.reason, rejected_at: now },
    });

    enqueueSyncOutbox(deps.db, logEntry.entryId, transfer.origin_org);
    transitionWorkflowState(deps.db, 'transfer', transferId, 'rejected', actor.userId);
    return logEntry;
  })();

  return { transfer_id: transferId, entry_id: entry.entryId, status: 'rejected' };
}

export function departTransfer(deps: TransferDeps, actor: Actor, transferId: string) {
  requirePermission(deps.db, deps.signingKeyPem, deps.orgId, actor, 'propose', 'patient_transfer');
  const transfer = deps.db
    .prepare(`SELECT * FROM patient_transfers WHERE transfer_id = ?`)
    .get(transferId) as { transfer_id: string; patient_id: string; destination_org: string; status: string } | undefined;

  if (!transfer) throw new Error(`Transfer not found: ${transferId}`);
  if (transfer.status !== 'accepted') throw new Error(`Transfer ${transferId} must be accepted before departure`);

  const now = new Date().toISOString();
  const entry = deps.db.transaction(() => {
    deps.db
      .prepare(`UPDATE patient_transfers SET status = 'departed', updated_at = ? WHERE transfer_id = ?`)
      .run(now, transferId);

    const logEntry = appendEntry(deps.db, deps.signingKeyPem, {
      chainId: 'SHARE',
      orgId: deps.orgId,
      patientId: transfer.patient_id,
      type: 'PatientTransferDeparted',
      authorId: actor.userId,
      shareClass: 'SHAREABLE',
      payload: { transfer_id: transferId, departed_at: now },
    });

    enqueueSyncOutbox(deps.db, logEntry.entryId, transfer.destination_org);
    transitionWorkflowState(deps.db, 'transfer', transferId, 'in_progress', actor.userId);
    return logEntry;
  })();

  return { transfer_id: transferId, entry_id: entry.entryId, status: 'departed' };
}

export function arriveTransfer(deps: TransferDeps, actor: Actor, transferId: string) {
  requirePermission(deps.db, deps.signingKeyPem, deps.orgId, actor, 'resolve', 'patient_transfer');
  const transfer = deps.db
    .prepare(`SELECT * FROM patient_transfers WHERE transfer_id = ?`)
    .get(transferId) as {
    transfer_id: string;
    patient_id: string;
    origin_org: string;
    assigned_attending: string | null;
    assigned_bed_id: string | null;
    status: string;
  } | undefined;

  if (!transfer) throw new Error(`Transfer not found: ${transferId}`);
  if (transfer.status !== 'departed') throw new Error(`Transfer ${transferId} must be departed before arrival`);

  const now = new Date().toISOString();
  const newEncounterId = `enc-${randomUUID()}`;

  const entry = deps.db.transaction(() => {
    deps.db
      .prepare(
        `INSERT INTO encounters (encounter_id, patient_id, ward_id, attending_id, status, admitted_at)
         VALUES (?, ?, ?, ?, 'active', ?)`,
      )
      .run(newEncounterId, transfer.patient_id, 'transfer', transfer.assigned_attending ?? actor.userId, now);

    if (transfer.assigned_bed_id) {
      deps.db
        .prepare(`UPDATE beds SET status = 'occupied', encounter_id = ? WHERE bed_id = ?`)
        .run(newEncounterId, transfer.assigned_bed_id);
    }

    deps.db
      .prepare(`UPDATE patient_transfers SET status = 'arrived', new_encounter_id = ?, updated_at = ? WHERE transfer_id = ?`)
      .run(newEncounterId, now, transferId);

    const logEntry = appendEntry(deps.db, deps.signingKeyPem, {
      chainId: 'SHARE',
      orgId: deps.orgId,
      patientId: transfer.patient_id,
      type: 'PatientTransferArrived',
      authorId: actor.userId,
      shareClass: 'SHAREABLE',
      payload: { transfer_id: transferId, new_encounter_id: newEncounterId, arrived_at: now },
    });

    enqueueSyncOutbox(deps.db, logEntry.entryId, transfer.origin_org);
    transitionWorkflowState(deps.db, 'transfer', transferId, 'completed', actor.userId);
    return logEntry;
  })();

  return { transfer_id: transferId, entry_id: entry.entryId, new_encounter_id: newEncounterId, status: 'arrived' };
}
