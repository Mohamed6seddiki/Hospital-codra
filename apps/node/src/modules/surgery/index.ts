/**
 * Surgery module (Phase 3.3).
 *
 * Procedure scheduling, OR readiness checklist, and post-op handover.
 * Uses the `schedules` table with `modality_or_room` = OR room.
 */
import type Database from 'better-sqlite3';
import { ulid } from 'ulid';
import { appendEntry } from '../../core/log-store.js';
import { authorize, type Actor } from '../../core/authorize.js';
import type { EventBus } from '../../core/event-bus.js';

export interface SurgeryDeps {
  db: Database.Database;
  signingKeyPem: string;
  orgId: string;
  bus: EventBus;
  enabled: boolean;
}

/** The schedule row of a surgery (the table also holds imaging orders). */
function surgeryRecord(db: Database.Database, procedureId: string): { patient_id: string; status: string } {
  const row = db.prepare(
    `SELECT s.patient_id, s.status FROM schedules s
     WHERE s.procedure_id = ? AND EXISTS (
       SELECT 1 FROM log_entries le JOIN entry_payloads ep ON ep.entry_id = le.entry_id
       WHERE le.type = 'SurgeryScheduled' AND json_extract(ep.payload_json, '$.procedure_id') = s.procedure_id)`,
  ).get(procedureId) as { patient_id: string; status: string } | undefined;
  if (!row) throw new Error('NOT_FOUND: procedure');
  return row;
}

/**
 * Schedule a surgical procedure.
 */
export function scheduleProcedure(
  deps: SurgeryDeps,
  actor: Actor,
  input: { patient_id: string; procedure_name: string; or_room: string; scheduled_at: string; surgeon_id?: string },
): { procedureId: string; status: string } {
  const { db, signingKeyPem, orgId, bus } = deps;
  const decision = authorize(db, signingKeyPem, orgId, actor, 'propose', 'radiology_surgery_report', { patientId: input.patient_id });
  if (!decision.allowed) throw new Error(`FORBIDDEN: ${decision.reason}`);

  if (!input.procedure_name?.trim() || !input.or_room?.trim() || Number.isNaN(Date.parse(input.scheduled_at))) {
    throw new Error('INVALID_SCHEDULE: procedure, room and time are required');
  }

  const procedureId = ulid();
  db.prepare(
    `INSERT INTO schedules (procedure_id, patient_id, modality_or_room, scheduled_at, status)
     VALUES (?, ?, ?, ?, 'scheduled')`,
  ).run(procedureId, input.patient_id, input.or_room, input.scheduled_at);

  appendEntry(db, signingKeyPem, {
    chainId: 'LOCAL',
    orgId,
    patientId: input.patient_id,
    type: 'SurgeryScheduled',
    payload: {
      procedure_id: procedureId,
      patient_id: input.patient_id,
      procedure_name: input.procedure_name,
      or_room: input.or_room,
      scheduled_at: input.scheduled_at,
      surgeon_id: input.surgeon_id ?? null,
    },
    authorId: actor.userId,
    shareClass: 'LOCAL_ONLY',
  });

  bus.publish('surgery', 'SurgeryScheduled', {
    procedureId,
    patientId: input.patient_id,
    orRoom: input.or_room,
  }, `surg-sched-${procedureId}`);

  return { procedureId, status: 'scheduled' };
}

/**
 * Mark OR readiness (checklist complete).
 */
export function markOrReady(
  deps: SurgeryDeps,
  actor: Actor,
  procedureId: string,
  checklist: Record<string, boolean>,
): void {
  const { db, signingKeyPem, orgId } = deps;
  const decision = authorize(db, signingKeyPem, orgId, actor, 'propose', 'radiology_surgery_report');
  if (!decision.allowed) throw new Error(`FORBIDDEN: ${decision.reason}`);

  const schedule = surgeryRecord(db, procedureId);
  if (schedule.status !== 'scheduled') throw new Error(`WRONG_STATUS: procedure is ${schedule.status}`);

  db.prepare(`UPDATE schedules SET status = 'ready' WHERE procedure_id = ?`).run(procedureId);

  appendEntry(db, signingKeyPem, {
    chainId: 'LOCAL',
    orgId,
    patientId: schedule.patient_id,
    type: 'OrReadinessConfirmed',
    payload: { procedure_id: procedureId, patient_id: schedule.patient_id, checklist },
    authorId: actor.userId,
    shareClass: 'LOCAL_ONLY',
  });
}

/**
 * Post-operative handover.
 */
export function postOpHandover(
  deps: SurgeryDeps,
  actor: Actor,
  input: { procedure_id: string; outcome: string; handover_notes: string; receiving_unit?: string },
): { handoverId: string; status: string } {
  const { db, signingKeyPem, orgId, bus } = deps;
  const decision = authorize(db, signingKeyPem, orgId, actor, 'propose', 'radiology_surgery_report');
  if (!decision.allowed) throw new Error(`FORBIDDEN: ${decision.reason}`);

  const schedule = surgeryRecord(db, input.procedure_id);
  if (schedule.status !== 'ready') throw new Error(`WRONG_STATUS: procedure is ${schedule.status === 'scheduled' ? 'not confirmed ready' : schedule.status}`);

  const handoverId = ulid();
  db.prepare(`UPDATE schedules SET status = 'completed' WHERE procedure_id = ?`).run(input.procedure_id);

  appendEntry(db, signingKeyPem, {
    chainId: 'LOCAL',
    orgId,
    patientId: schedule.patient_id,
    type: 'PostOpHandover',
    payload: {
      handover_id: handoverId,
      procedure_id: input.procedure_id,
      patient_id: schedule.patient_id,
      outcome: input.outcome,
      handover_notes: input.handover_notes,
      receiving_unit: input.receiving_unit ?? null,
    },
    authorId: actor.userId,
    shareClass: 'LOCAL_ONLY',
  });

  bus.publish('surgery', 'PostOpHandover', {
    handoverId,
    procedureId: input.procedure_id,
    patientId: schedule.patient_id,
  }, `surg-handover-${handoverId}`);

  return { handoverId, status: 'completed' };
}
