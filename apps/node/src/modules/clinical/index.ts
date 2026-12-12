/**
 * Clinical Records Extension (Phase 7.5).
 *
 * - ClinicalNote (author, patient_id, encounter_id, content, category)
 * - Observation (vital signs, measurements, LOINC codes)
 * - Diagnosis (ICD-10 code, description, confidence, status, share_class)
 *
 * All entries are appended to the LOCAL chain; SHAREABLE diagnoses are also
 * eligible for referral/transfer packets.
 */
import { randomUUID } from 'node:crypto';
import type Database from 'better-sqlite3';
import { z } from 'zod';
import { appendEntry } from '../../core/log-store.js';
import { requirePermission, type Actor } from '../../core/authorize.js';

export interface ClinicalDeps {
  db: Database.Database;
  signingKeyPem: string;
  orgId: string;
}

const NoteSchema = z.object({
  patient_id: z.string().min(1),
  encounter_id: z.string().min(1).optional(),
  content: z.string().min(1),
  category: z.string().min(1).default('progress'),
});

const ObservationSchema = z.object({
  patient_id: z.string().min(1),
  encounter_id: z.string().min(1).optional(),
  loinc_code: z.string().min(1),
  value: z.union([z.string(), z.number()]).transform(String),
  unit: z.string().optional(),
});

const DiagnosisSchema = z.object({
  patient_id: z.string().min(1),
  encounter_id: z.string().min(1).optional(),
  icd10_code: z.string().min(1),
  description: z.string().min(1),
  confidence: z.enum(['provisional', 'confirmed', 'differential']).default('provisional'),
  status: z.enum(['active', 'resolved', 'ruled_out']).default('active'),
  share_class: z.enum(['LOCAL_ONLY', 'SHAREABLE']).default('LOCAL_ONLY'),
});

export function createClinicalNote(deps: ClinicalDeps, actor: Actor, rawInput: unknown) {
  requirePermission(deps.db, deps.signingKeyPem, deps.orgId, actor, 'propose', 'clinical_record', {
    patientId: (rawInput as { patient_id?: string })?.patient_id,
  });
  const input = NoteSchema.parse(rawInput);
  const noteId = `note-${randomUUID()}`;
  const now = new Date().toISOString();

  const entry = deps.db.transaction(() => {
    deps.db
      .prepare(
        `INSERT INTO clinical_notes (note_id, patient_id, encounter_id, author_id, category, content, created_at)
         VALUES (?, ?, ?, ?, ?, ?, ?)`,
      )
      .run(noteId, input.patient_id, input.encounter_id ?? null, actor.userId, input.category, input.content, now);

    return appendEntry(deps.db, deps.signingKeyPem, {
      chainId: 'LOCAL',
      orgId: deps.orgId,
      patientId: input.patient_id,
      type: 'ClinicalNoteCreated',
      authorId: actor.userId,
      shareClass: 'LOCAL_ONLY',
      payload: { note_id: noteId, ...input, author_id: actor.userId, created_at: now },
    });
  })();

  return { note_id: noteId, entry_id: entry.entryId, patient_id: input.patient_id, category: input.category };
}

export function recordObservation(deps: ClinicalDeps, actor: Actor, rawInput: unknown) {
  requirePermission(deps.db, deps.signingKeyPem, deps.orgId, actor, 'propose', 'clinical_record', {
    patientId: (rawInput as { patient_id?: string })?.patient_id,
  });
  const input = ObservationSchema.parse(rawInput);
  const observationId = `obs-${randomUUID()}`;
  const now = new Date().toISOString();

  const entry = deps.db.transaction(() => {
    deps.db
      .prepare(
        `INSERT INTO clinical_observations (observation_id, patient_id, encounter_id, author_id, loinc_code, value, unit, recorded_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
      )
      .run(
        observationId,
        input.patient_id,
        input.encounter_id ?? null,
        actor.userId,
        input.loinc_code,
        input.value,
        input.unit ?? null,
        now,
      );

    return appendEntry(deps.db, deps.signingKeyPem, {
      chainId: 'LOCAL',
      orgId: deps.orgId,
      patientId: input.patient_id,
      type: 'ObservationRecorded',
      authorId: actor.userId,
      shareClass: 'LOCAL_ONLY',
      payload: { observation_id: observationId, ...input, author_id: actor.userId, recorded_at: now },
    });
  })();

  return { observation_id: observationId, entry_id: entry.entryId, loinc_code: input.loinc_code, value: input.value };
}

export function recordDiagnosis(deps: ClinicalDeps, actor: Actor, rawInput: unknown) {
  requirePermission(deps.db, deps.signingKeyPem, deps.orgId, actor, 'propose', 'clinical_record', {
    patientId: (rawInput as { patient_id?: string })?.patient_id,
  });
  const input = DiagnosisSchema.parse(rawInput);
  const diagnosisId = `diag-${randomUUID()}`;
  const now = new Date().toISOString();

  const entry = deps.db.transaction(() => {
    deps.db
      .prepare(
        `INSERT INTO clinical_diagnoses
         (diagnosis_id, patient_id, encounter_id, author_id, icd10_code, description, confidence, status, share_class, created_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      )
      .run(
        diagnosisId,
        input.patient_id,
        input.encounter_id ?? null,
        actor.userId,
        input.icd10_code,
        input.description,
        input.confidence,
        input.status,
        input.share_class,
        now,
      );

    return appendEntry(deps.db, deps.signingKeyPem, {
      chainId: 'LOCAL',
      orgId: deps.orgId,
      patientId: input.patient_id,
      type: 'DiagnosisRecorded',
      authorId: actor.userId,
      shareClass: input.share_class,
      payload: { diagnosis_id: diagnosisId, ...input, author_id: actor.userId, created_at: now },
    });
  })();

  return {
    diagnosis_id: diagnosisId,
    entry_id: entry.entryId,
    icd10_code: input.icd10_code,
    share_class: input.share_class,
  };
}
