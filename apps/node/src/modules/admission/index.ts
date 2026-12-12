/**
 * Admission module (Phase 2.2).
 *
 * Patients, identity links, encounters, beds, and referrals. All clinical
 * facts are appended to the log; projections are updated. Cross-department
 * triggers go through the event bus (ADR-001).
 */
import type Database from 'better-sqlite3';
import { randomUUID } from 'node:crypto';
import { ulid } from 'ulid';
import { appendEntry, computePatientKey } from '../../core/log-store.js';
import { authorize, type Actor } from '../../core/authorize.js';
import type { EventBus } from '../../core/event-bus.js';

export interface AdmissionDeps {
  db: Database.Database;
  signingKeyPem: string;
  signingPubPem?: string;
  orgId: string;
  patientLocalSaltHex?: string;
  bus: EventBus;
}

/**
 * Register a patient. Creates the patients projection row and appends a
 * PatientRegistered event + a LOCAL audit entry.
 */
export function registerPatient(
  deps: AdmissionDeps,
  actor: Actor,
  input: {
    mrn?: string;
    sex: 'male' | 'female' | 'other' | 'unknown';
    birth_date?: string | null;
    national_id?: string | null;
    is_temporary?: boolean;
    notes?: string;
    name?: string;
    phone?: string;
    emergency_contact?: string;
    allergies?: string[];
  },
): { patientId: string; patientKey: string } {
  const { db, signingKeyPem, orgId, patientLocalSaltHex, bus } = deps;

  const decision = authorize(db, signingKeyPem, orgId, actor, 'propose', 'patient_demographics');
  if (!decision.allowed) throw new Error(`FORBIDDEN: ${decision.reason}`);

  const patientId = randomUUID();
  const mrn = input.mrn?.trim() || `MRN-${patientId.slice(0, 8).toUpperCase()}`;
  if (db.prepare('SELECT 1 FROM patients WHERE mrn = ?').get(mrn)) throw new Error('DUPLICATE_MRN: that record number is already used');
  const patientKey = computePatientKey(input.national_id ?? null, input.birth_date ?? null, patientLocalSaltHex ?? '');

  db.prepare(
    `INSERT INTO patients (patient_id, mrn, patient_key, demographics_json, is_temporary)
     VALUES (?, ?, ?, ?, ?)`,
  ).run(
    patientId,
    mrn,
    patientKey || null,
    JSON.stringify({
      sex: input.sex,
      birth_date: input.birth_date ?? null,
      national_id: input.national_id ?? null,
      notes: input.notes ?? null,
      name: input.name ?? null,
      phone: input.phone ?? null,
      emergency_contact: input.emergency_contact ?? null,
      allergies: input.allergies ?? [],
    }),
    input.is_temporary ? 1 : 0,
  );

  // Audit the write to the LOCAL chain.
  appendEntry(db, signingKeyPem, {
    chainId: 'LOCAL',
    orgId,
    patientId,
    type: 'PatientRegistered',
    payload: { patient_id: patientId, mrn, is_temporary: input.is_temporary ?? false },
    authorId: actor.userId,
    shareClass: 'LOCAL_ONLY',
  });

  // Emit the domain event (idempotency key derived from the patient id).
  bus.publish('admission', 'PatientRegistered', { patientId, mrn, isTemporary: input.is_temporary ?? false }, `patient-registered-${patientId}`);

  return { patientId, patientKey };
}

/**
 * Search patients by mrn or patient_key. Logs a read audit entry.
 */
export function searchPatients(
  deps: AdmissionDeps,
  actor: Actor,
  query: { mrn?: string; patient_key?: string },
): Array<Record<string, unknown>> {
  const { db, signingKeyPem, orgId } = deps;
  const decision = authorize(db, signingKeyPem, orgId, actor, 'read', 'patient_demographics');
  if (!decision.allowed) throw new Error(`FORBIDDEN: ${decision.reason}`);

  let rows: Array<Record<string, unknown>>;
  if (query.mrn) {
    rows = db.prepare('SELECT * FROM patients WHERE mrn = ?').all(query.mrn) as Array<Record<string, unknown>>;
  } else if (query.patient_key) {
    rows = db.prepare('SELECT * FROM patients WHERE patient_key = ?').all(query.patient_key) as Array<Record<string, unknown>>;
  } else {
    rows = db.prepare('SELECT * FROM patients').all() as Array<Record<string, unknown>>;
  }

  // Read audit (FR-92).
  appendEntry(db, signingKeyPem, {
    chainId: 'LOCAL',
    orgId,
    patientId: null,
    type: 'Audit',
    payload: { decision: 'ALLOW', action: 'read', resource: 'patient_search', actor_id: actor.userId, count: rows.length },
    authorId: actor.userId,
    shareClass: 'LOCAL_ONLY',
  });

  return rows;
}

/**
 * Resolve an identity link (FR-81). Confirms or disputes a suspected/disputed
 * link. Records are never auto-merged.
 */
export function resolveIdentityLink(
  deps: AdmissionDeps,
  actor: Actor,
  linkId: string,
  resolution: 'confirmed' | 'disputed',
  note?: string,
): void {
  const { db, signingKeyPem, orgId } = deps;
  const decision = authorize(db, signingKeyPem, orgId, actor, 'resolve', 'identity_links');
  if (!decision.allowed) throw new Error(`FORBIDDEN: ${decision.reason}`);

  const link = db.prepare('SELECT * FROM identity_links WHERE link_id = ?').get(linkId) as
    | { link_id: string; status: string }
    | undefined;
  if (!link) throw new Error('NOT_FOUND: identity link');
  if (link.status === 'confirmed') throw new Error('ALREADY_CONFIRMED');

  db.prepare('UPDATE identity_links SET status = ? WHERE link_id = ?').run(resolution, linkId);

  appendEntry(db, signingKeyPem, {
    chainId: 'LOCAL',
    orgId,
    patientId: null,
    type: 'IdentityLinkResolved',
    payload: { link_id: linkId, resolution, note: note ?? null, actor_id: actor.userId },
    authorId: actor.userId,
    shareClass: 'LOCAL_ONLY',
  });
}

/**
 * Admit a patient (create an encounter) and assign a bed. Emits
 * EncounterAdmitted and BedAssigned events.
 */
export function admitPatient(
  deps: AdmissionDeps,
  actor: Actor,
  input: { patient_id: string; ward_id: string; attending_id: string; bed_id?: string },
): { encounterId: string; bedId: string | null } {
  const { db, signingKeyPem, orgId, bus } = deps;
  const decision = authorize(db, signingKeyPem, orgId, actor, 'propose', 'admission_encounter_bed');
  if (!decision.allowed) throw new Error(`FORBIDDEN: ${decision.reason}`);

  if (!db.prepare('SELECT 1 FROM patients WHERE patient_id = ?').get(input.patient_id)) throw new Error('NOT_FOUND: patient');
  if (!input.ward_id) throw new Error('WARD_REQUIRED: choose a ward');
  if (db.prepare("SELECT 1 FROM encounters WHERE patient_id = ? AND status = 'active'").get(input.patient_id)) {
    throw new Error('ALREADY_ADMITTED: this patient already has an active admission');
  }
  if (!db.prepare("SELECT 1 FROM users WHERE user_id = ? AND role = 'physician'").get(input.attending_id)) {
    throw new Error('ATTENDING_REQUIRED: choose the responsible doctor');
  }
  if (input.bed_id) {
    const bed = db.prepare('SELECT status, ward_id FROM beds WHERE bed_id = ?').get(input.bed_id) as { status: string; ward_id: string } | undefined;
    if (!bed) throw new Error('NOT_FOUND: bed');
    if (bed.ward_id !== input.ward_id) throw new Error('BED_NOT_IN_WARD: that bed belongs to another ward');
    if (bed.status !== 'free' && bed.status !== 'reserved') throw new Error(`BED_NOT_FREE: bed ${input.bed_id} is ${bed.status}`);
  }

  const encounterId = ulid();
  const admittedAt = new Date().toISOString();
  db.prepare(
    `INSERT INTO encounters (encounter_id, patient_id, ward_id, attending_id, status, admitted_at)
     VALUES (?, ?, ?, ?, 'active', ?)`,
  ).run(encounterId, input.patient_id, input.ward_id, input.attending_id, admittedAt);

  appendEntry(db, signingKeyPem, {
    chainId: 'LOCAL',
    orgId,
    patientId: input.patient_id,
    type: 'EncounterAdmitted',
    payload: { encounter_id: encounterId, patient_id: input.patient_id, ward_id: input.ward_id, attending_id: input.attending_id },
    authorId: actor.userId,
    shareClass: 'LOCAL_ONLY',
  });

  bus.publish('admission', 'EncounterAdmitted', { encounterId, patientId: input.patient_id, wardId: input.ward_id, attendingId: input.attending_id }, `encounter-admitted-${encounterId}`);

  // Assign a bed if one is provided (or pick a free bed in the ward).
  let bedId: string | null = null;
  if (input.bed_id) {
    bedId = input.bed_id;
    db.prepare(`UPDATE beds SET status = 'occupied', encounter_id = ? WHERE bed_id = ?`).run(encounterId, bedId);
  } else {
    const freeBed = db.prepare(`SELECT bed_id FROM beds WHERE ward_id = ? AND status = 'free' LIMIT 1`).get(input.ward_id) as { bed_id: string } | undefined;
    if (freeBed) {
      bedId = freeBed.bed_id;
      db.prepare(`UPDATE beds SET status = 'occupied', encounter_id = ? WHERE bed_id = ?`).run(encounterId, bedId);
    }
  }

  if (bedId) {
    appendEntry(db, signingKeyPem, {
      chainId: 'LOCAL',
      orgId,
      patientId: input.patient_id,
      type: 'BedAssigned',
      payload: { bed_id: bedId, encounter_id: encounterId, status: 'occupied' },
      authorId: actor.userId,
      shareClass: 'LOCAL_ONLY',
    });
    bus.publish('admission', 'BedAssigned', { bedId, encounterId, status: 'occupied' }, `bed-assigned-${bedId}-${encounterId}`);
  }

  return { encounterId, bedId };
}

/**
 * Update a bed's status (FR-22).
 */
export function updateBed(
  deps: AdmissionDeps,
  actor: Actor,
  bedId: string,
  status: 'free' | 'occupied' | 'cleaning' | 'reserved' | 'blocked',
  encounterId?: string | null,
): void {
  const { db, signingKeyPem, orgId } = deps;
  const decision = authorize(db, signingKeyPem, orgId, actor, 'propose', 'admission_encounter_bed');
  if (!decision.allowed) throw new Error(`FORBIDDEN: ${decision.reason}`);

  if (!['free', 'occupied', 'cleaning', 'reserved', 'blocked'].includes(status)) throw new Error('INVALID_STATUS: unknown bed status');
  const changed = db.prepare('UPDATE beds SET status = ?, encounter_id = ? WHERE bed_id = ?').run(status, encounterId ?? null, bedId);
  if (changed.changes === 0) throw new Error('NOT_FOUND: bed');

  appendEntry(db, signingKeyPem, {
    chainId: 'LOCAL',
    orgId,
    patientId: null,
    type: 'BedAssigned',
    payload: { bed_id: bedId, status, encounter_id: encounterId ?? null },
    authorId: actor.userId,
    shareClass: 'LOCAL_ONLY',
  });
}

/**
 * Move an admitted patient to another free bed; the old bed goes to cleaning.
 */
export function movePatient(deps: AdmissionDeps, actor: Actor, fromBedId: string, toBedId: string): void {
  const { db, signingKeyPem, orgId } = deps;
  const decision = authorize(db, signingKeyPem, orgId, actor, 'propose', 'admission_encounter_bed');
  if (!decision.allowed) throw new Error(`FORBIDDEN: ${decision.reason}`);

  db.transaction(() => {
    const from = db.prepare('SELECT encounter_id FROM beds WHERE bed_id = ?').get(fromBedId) as { encounter_id: string | null } | undefined;
    const to = db.prepare('SELECT status, ward_id FROM beds WHERE bed_id = ?').get(toBedId) as { status: string; ward_id: string } | undefined;
    if (!from?.encounter_id) throw new Error('NOT_OCCUPIED: no patient in that bed');
    if (!to) throw new Error('NOT_FOUND: bed');
    if (to.status !== 'free' && to.status !== 'reserved') throw new Error(`BED_NOT_FREE: bed ${toBedId} is ${to.status}`);
    db.prepare("UPDATE beds SET status = 'occupied', encounter_id = ? WHERE bed_id = ?").run(from.encounter_id, toBedId);
    db.prepare("UPDATE beds SET status = 'cleaning', encounter_id = NULL WHERE bed_id = ?").run(fromBedId);
    db.prepare('UPDATE encounters SET ward_id = ? WHERE encounter_id = ?').run(to.ward_id, from.encounter_id);
    const enc = db.prepare('SELECT patient_id FROM encounters WHERE encounter_id = ?').get(from.encounter_id) as { patient_id: string };
    appendEntry(db, signingKeyPem, {
      chainId: 'LOCAL', orgId, patientId: enc.patient_id, type: 'BedAssigned',
      payload: { bed_id: toBedId, from_bed_id: fromBedId, encounter_id: from.encounter_id, status: 'occupied' },
      authorId: actor.userId, shareClass: 'LOCAL_ONLY',
    });
  }).immediate();
}

/**
 * Discharge: close the encounter and send its bed to cleaning.
 */
export function dischargePatient(deps: AdmissionDeps, actor: Actor, encounterId: string): void {
  const { db, signingKeyPem, orgId } = deps;
  const decision = authorize(db, signingKeyPem, orgId, actor, 'supersede', 'admission_encounter_bed');
  if (!decision.allowed) throw new Error(`FORBIDDEN: ${decision.reason}`);

  db.transaction(() => {
    const enc = db.prepare("SELECT patient_id FROM encounters WHERE encounter_id = ? AND status = 'active'").get(encounterId) as { patient_id: string } | undefined;
    if (!enc) throw new Error('NOT_FOUND: active admission');
    db.prepare("UPDATE encounters SET status = 'discharged' WHERE encounter_id = ?").run(encounterId);
    db.prepare("UPDATE beds SET status = 'cleaning', encounter_id = NULL WHERE encounter_id = ?").run(encounterId);
    appendEntry(db, signingKeyPem, {
      chainId: 'LOCAL', orgId, patientId: enc.patient_id, type: 'EncounterDischarged',
      payload: { encounter_id: encounterId }, authorId: actor.userId, shareClass: 'LOCAL_ONLY',
    });
  }).immediate();
}

/**
 * Create an outgoing referral packet (FR-24). The referenced lab result must
 * be verified. Appends a SHAREABLE entry to the SHARE chain with status=LOCAL,
 * enqueues it in sync_outbox, and generates a printable transfer summary.
 */
export function createReferral(
  deps: AdmissionDeps,
  actor: Actor,
  input: { patient_id: string; target_org_id: string; attached_result_ids: string[]; summary?: string },
): { referralId: string; entryId: string; printableSummary: string } {
  const { db, signingKeyPem, orgId, bus } = deps;
  const decision = authorize(db, signingKeyPem, orgId, actor, 'propose', 'referral_packet');
  if (!decision.allowed) throw new Error(`FORBIDDEN: ${decision.reason}`);

  // Verify all attached lab results are verified (FR-24).
  for (const resultId of input.attached_result_ids) {
    const result = db.prepare('SELECT status FROM results WHERE result_id = ?').get(resultId) as { status: string } | undefined;
    if (!result) throw new Error(`NOT_FOUND: lab result ${resultId}`);
    if (result.status !== 'verified') throw new Error(`LAB_RESULT_NOT_VERIFIED: ${resultId}`);
  }

  const patient = db.prepare('SELECT mrn, demographics_json FROM patients WHERE patient_id = ?').get(input.patient_id) as
    | { mrn: string; demographics_json: string }
    | undefined;
  if (!patient) throw new Error('NOT_FOUND: patient');
  if (!input.target_org_id || input.target_org_id === orgId) throw new Error('INVALID_TARGET: choose another hospital');

  // The receiving hospital has none of our rows, so the packet carries what was consented to share.
  const demographics = JSON.parse(patient.demographics_json) as Record<string, unknown>;
  const attachedResults = input.attached_result_ids.map((resultId) => {
    const row = db.prepare(
      'SELECT r.values_json, o.test_codes FROM results r JOIN orders o ON o.order_id = r.order_id WHERE r.result_id = ? AND r.patient_id = ?',
    ).get(resultId, input.patient_id) as { values_json: string; test_codes: string } | undefined;
    if (!row) throw new Error(`WRONG_PATIENT: result ${resultId} belongs to another patient`);
    return { result_id: resultId, test_codes: JSON.parse(row.test_codes) as string[], values: row.values_json };
  });

  const referralId = ulid();
  const payload = {
    referral_id: referralId,
    patient: {
      mrn: patient.mrn,
      name: demographics.name ?? null,
      sex: demographics.sex ?? null,
      birth_date: demographics.birth_date ?? null,
      allergies: demographics.allergies ?? [],
    },
    results: attachedResults,
    patient_id: input.patient_id,
    target_org_id: input.target_org_id,
    attached_result_ids: input.attached_result_ids,
    summary: input.summary ?? null,
    author_id: actor.userId,
    author_org_id: orgId,
  };

  // Projection row for the printable transfer summary.
  db.prepare(
    `INSERT INTO referrals (referral_id, patient_id, destination, reason, attached_result_ids)
     VALUES (?, ?, ?, ?, ?)`,
  ).run(referralId, input.patient_id, input.target_org_id, input.summary ?? null, JSON.stringify(input.attached_result_ids));

  // Append to the SHARE chain (SHAREABLE, status=LOCAL).
  const entry = appendEntry(db, signingKeyPem, {
    chainId: 'SHARE',
    orgId,
    patientId: input.patient_id,
    type: 'Referral',
    payload,
    authorId: actor.userId,
    shareClass: 'SHAREABLE',
  });

  // Enqueue in sync_outbox (idempotency key = entry_id).
  db.prepare(
    `INSERT INTO sync_outbox (outbox_id, idempotency_key, entry_id, target_peer_org_id, status, attempt_count, next_retry_at)
     VALUES (?, ?, ?, ?, 'PENDING', 0, NULL)`,
  ).run(ulid(), entry.entryId, entry.entryId, input.target_org_id);

  // Emit the domain event.
  bus.publish('admission', 'ReferralPacketCreated', { referralId, patientId: input.patient_id, targetOrgId: input.target_org_id, attachedResultIds: input.attached_result_ids }, `referral-created-${referralId}`);

  // Printable transfer summary (FR-24 / edge case: offline referral).
  const printableSummary = buildPrintableTransferSummary(referralId, entry.entryId, input, actor);

  return { referralId, entryId: entry.entryId, printableSummary };
}

/**
 * Build a printable/exportable physical transfer summary with the entry ID so
 * ambulance transport is not delayed when the network is offline.
 */
export function buildPrintableTransferSummary(
  referralId: string,
  entryId: string,
  input: { patient_id: string; target_org_id: string; attached_result_ids: string[]; summary?: string },
  actor: Actor,
): string {
  return [
    '=== HOSPITAL TRANSFER SUMMARY ===',
    `Referral ID:   ${referralId}`,
    `Log Entry ID:  ${entryId}`,
    `Patient ID:    ${input.patient_id}`,
    `Target Org:    ${input.target_org_id}`,
    `Attached Labs: ${input.attached_result_ids.join(', ') || '(none)'}`,
    `Requested By:  ${actor.username}`,
    `Summary:       ${input.summary ?? '(none)'}`,
    '================================',
  ].join('\n');
}
