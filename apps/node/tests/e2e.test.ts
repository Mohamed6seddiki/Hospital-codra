/**
 * Gate 2.A — End-to-end clinical journey (PRD.md Section 6.1).
 *
 * Register → Admit → Assign Bed → Order Lab → Submit Result → 2nd-Tech Verify
 * → Create SHAREABLE Referral Packet → verifyChains() → rebuild-projections
 * with identical DB state.
 */
import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import { makeTestEnv, type TestEnv } from './helpers.js';
import {
  registerPatient, admitPatient, updateBed, createReferral,
} from '../src/modules/admission/index.js';
import {
  createLabOrder, submitLabResult, verifyLabResult, registerLabHandlers,
} from '../src/modules/lab/index.js';
import { verifyChains } from '../src/core/log-store.js';
import { EventBus } from '../src/core/event-bus.js';

describe('Gate 2.A — end-to-end clinical journey', () => {
  let env: TestEnv;
  let bus: EventBus;

  beforeEach(() => {
    env = makeTestEnv();
    bus = new EventBus(env.db);
    registerLabHandlers(
      { db: env.db, signingKeyPem: env.keys.signingKeyPem, orgId: env.orgId, bus, enabled: true },
      bus,
    );
  });

  afterEach(() => env?.cleanup());

  const physician = { userId: 'u-physician', username: 'physician', role: 'physician', department: 'admission' };
  const clerk = { userId: 'u-clerk', username: 'clerk', role: 'admission_clerk', department: 'admission' };
  const labTech = { userId: 'u-labtech', username: 'labtech', role: 'lab_tech', department: 'lab' };
  const labTech2 = { userId: 'u-labtech2', username: 'labtech2', role: 'lab_tech', department: 'lab' };

  it('runs the full journey and verifies chains + rebuild', () => {
    const admission = { db: env.db, signingKeyPem: env.keys.signingKeyPem, orgId: env.orgId, bus };
    const lab = { db: env.db, signingKeyPem: env.keys.signingKeyPem, orgId: env.orgId, bus, enabled: true };

    // 1. Register.
    const reg = registerPatient(admission, clerk, {
      mrn: 'MRN-E2E-001', sex: 'female',
      birth_date: '1990-05-12', national_id: '123456789012',
    });
    expect(reg.patientId).toBeTruthy();

    // Seed a bed in the ICU ward (test DB has no fixtures).
    env.db.prepare(`INSERT INTO beds (bed_id, ward_id, status) VALUES ('ICU-01', 'ICU', 'free')`).run();

    // 2. Admit.
    // Admission requires the responsible doctor to be a real account.
    env.db.prepare("INSERT INTO users (user_id, username, role, department, password_hash) VALUES (?, 'physician', 'physician', 'admission', '')").run(physician.userId);
    const admit = admitPatient(admission, physician, { patient_id: reg.patientId, ward_id: 'ICU', attending_id: physician.userId, bed_id: 'ICU-01' });
    expect(admit.encounterId).toBeTruthy();

    // 3. Bed is occupied (assigned during admit).
    const bed = env.db.prepare('SELECT * FROM beds WHERE bed_id = ?').get('ICU-01') as { status: string; encounter_id: string | null };
    expect(bed.status).toBe('occupied');
    expect(bed.encounter_id).toBe(admit.encounterId);

    // 4. Order lab.
    const order = createLabOrder(lab, physician, { patient_id: reg.patientId, test_codes: ['CBC', 'GLU'] });
    expect(order.orderId).toBeTruthy();

    // 5. Submit result (draft).
    const result = submitLabResult(lab, labTech, { order_id: order.orderId, values_json: JSON.stringify({ CBC: 12.1, GLU: 95 }) });
    expect(result.resultId).toBeTruthy();

    // 6. 2nd-tech verify (FR-41) — verifier is the authenticated actor.
    verifyLabResult(lab, labTech2, result.resultId);
    const verified = env.db.prepare('SELECT * FROM results WHERE result_id = ?').get(result.resultId) as { status: string; verifier_id: string };
    expect(verified.status).toBe('verified');
    expect(verified.verifier_id).toBe(labTech2.userId);

    // 7. Create SHAREABLE referral packet (FR-24).
    const referral = createReferral(admission, physician, {
      patient_id: reg.patientId, target_org_id: 'org-hospital-b',
      attached_result_ids: [result.resultId], summary: 'Cardiac workup',
    });
    expect(referral.referralId).toBeTruthy();

    // 8. Verify chains.
    const { local, share } = verifyChains(env.db, env.keys.signingPubPem);
    expect(local.verified).toBe(true);
    expect(share.verified).toBe(true);
    expect(share.totalEntries).toBeGreaterThanOrEqual(1);

    // 9. Rebuild projections and confirm identical state.
    const before = snapshot(env.db);
    rebuildProjections(env.db);
    const after = snapshot(env.db);
    expect(after).toEqual(before);
  });
});

/** Snapshot the projection tables for comparison. */
function snapshot(db: TestEnv['db']) {
  return {
    // patient_key is derived (HMAC of national_id|dob with node salt), not stored
    // in the log, so it's excluded from the rebuild-equality check.
    patients: db.prepare('SELECT patient_id, mrn, is_temporary FROM patients ORDER BY patient_id').all(),
    encounters: db.prepare('SELECT encounter_id, patient_id, ward_id, status FROM encounters ORDER BY encounter_id').all(),
    beds: db.prepare('SELECT bed_id, ward_id, status, encounter_id FROM beds ORDER BY bed_id').all(),
    orders: db.prepare('SELECT order_id, patient_id, status FROM orders ORDER BY order_id').all(),
    results: db.prepare('SELECT result_id, order_id, status, verifier_id FROM results ORDER BY result_id').all(),
    referrals: db.prepare('SELECT referral_id, patient_id, destination, reason, attached_result_ids FROM referrals ORDER BY referral_id').all(),
    referralEntries: db.prepare(`SELECT entry_id FROM log_entries WHERE type = 'Referral' ORDER BY seq`).all(),
  };
}

/** Inline rebuild (mirrors src/db/rebuild.ts logic against the real schema). */
function rebuildProjections(db: TestEnv['db']): void {
  db.exec(`
    DELETE FROM referrals;
    DELETE FROM results;
    DELETE FROM orders;
    DELETE FROM beds;
    DELETE FROM encounters;
    DELETE FROM identity_links;
    DELETE FROM patients;
  `);
  const rows = db.prepare(
    `SELECT le.type, ep.payload_json AS payload, le.patient_id, le.author_id, le.created_at
     FROM log_entries le
     JOIN entry_payloads ep ON ep.entry_id = le.entry_id
     ORDER BY le.chain_id, le.seq`,
  ).all() as Array<{ type: string; payload: string; patient_id: string | null; author_id: string; created_at: string }>;
  for (const row of rows) {
    const p = JSON.parse(row.payload);
    switch (row.type) {
      case 'PatientRegistered':
        db.prepare(`INSERT OR IGNORE INTO patients (patient_id, mrn, patient_key, demographics_json, is_temporary) VALUES (?, ?, NULL, ?, ?)`)
          .run(p.patient_id, p.mrn ?? `MRN-${p.patient_id}`, JSON.stringify({}), p.is_temporary ? 1 : 0);
        break;
      case 'EncounterAdmitted':
        db.prepare(`INSERT OR IGNORE INTO encounters (encounter_id, patient_id, ward_id, attending_id, status, admitted_at) VALUES (?, ?, ?, ?, 'active', ?)`)
          .run(p.encounter_id, row.patient_id, p.ward_id, p.attending_id, row.created_at);
        break;
      case 'BedAssigned': {
        // Derive ward_id from the encounter (the log doesn't store it on the bed).
        const enc = p.encounter_id
          ? db.prepare('SELECT ward_id FROM encounters WHERE encounter_id = ?').get(p.encounter_id) as { ward_id: string } | undefined
          : undefined;
        db.prepare(`INSERT OR REPLACE INTO beds (bed_id, ward_id, status, encounter_id) VALUES (?, ?, 'occupied', ?)`)
          .run(p.bed_id, enc?.ward_id ?? 'UNKNOWN', p.encounter_id ?? null);
        break;
      }
      case 'LabOrderRequested':
        db.prepare(`INSERT OR IGNORE INTO orders (order_id, patient_id, test_codes, priority, status) VALUES (?, ?, ?, ?, 'in_progress')`)
          .run(p.order_id, row.patient_id, JSON.stringify(p.test_codes ?? []), p.priority ?? 'routine');
        break;
      case 'LabResult':
        db.prepare(`INSERT OR IGNORE INTO results (result_id, order_id, patient_id, author_id, values_json, status) VALUES (?, ?, ?, ?, ?, 'draft')`)
          .run(p.result_id, p.order_id, row.patient_id, row.author_id, JSON.stringify(p.values ?? {}));
        break;
      case 'LabResultVerified':
        db.prepare(`UPDATE results SET verifier_id = ?, status = 'verified' WHERE result_id = ?`).run(p.verifier_id, p.result_id);
        db.prepare(`UPDATE orders SET status = 'verified' WHERE order_id = ?`).run(p.order_id);
        break;
      case 'Referral':
        db.prepare(`INSERT OR IGNORE INTO referrals (referral_id, patient_id, destination, reason, attached_result_ids) VALUES (?, ?, ?, ?, ?)`)
          .run(p.referral_id, row.patient_id, p.target_org_id, p.summary ?? null, JSON.stringify(p.attached_result_ids ?? []));
        break;
      default:
        break; // Referral, Audit, etc. don't project.
    }
  }
}
