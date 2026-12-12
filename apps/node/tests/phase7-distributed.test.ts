import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import { makeTestEnv, type TestEnv } from './helpers.js';
import { verifyChains, appendEntry } from '../src/core/log-store.js';
import {
  registerInventoryItem,
  registerInventoryBatch,
  recordStockMovement,
  getWarehouseStock,
} from '../src/modules/warehouse/index.js';
import {
  createClinicalNote,
  recordObservation,
  recordDiagnosis,
} from '../src/modules/clinical/index.js';
import {
  createNotification,
  listNotifications,
  acknowledgeNotification,
  transitionWorkflowState,
} from '../src/modules/notifications/index.js';
import {
  createTransfer,
  acceptTransfer,
  departTransfer,
  arriveTransfer,
} from '../src/modules/transfer/index.js';
import {
  pullPendingOutbox,
  receiveSyncPush,
  getSyncStatus,
  resolveConflict,
} from '../src/core/sync/index.js';
import {
  resolvePatientIdentity,
  routeToPeer,
} from '../src/core/coordination/index.js';
import type { Actor } from '../src/core/authorize.js';

describe('Phase 7 — Distributed Hospital Information Management System', () => {
  let envA: TestEnv;
  let envB: TestEnv;

  const warehouseMgr: Actor = { userId: 'user-wh-mgr', username: 'wh_mgr', role: 'warehouse_manager', department: 'warehouse' };
  const physician: Actor = { userId: 'user-doc-1', username: 'doc1', role: 'physician', department: 'medicine' };
  const admin: Actor = { userId: 'user-admin-1', username: 'admin1', role: 'hospital_admin', department: 'admin' };

  beforeEach(() => {
    envA = makeTestEnv();
    envB = makeTestEnv();

    // Seed a patient and bed in both nodes for transfer/clinical tests.
    envA.db
      .prepare(`INSERT INTO patients (patient_id, mrn, demographics_json) VALUES (?, ?, ?)`)
      .run('pat-1', 'MRN-001', JSON.stringify({ name: 'Test Patient' }));
    envB.db
      .prepare(`INSERT INTO patients (patient_id, mrn, demographics_json) VALUES (?, ?, ?)`)
      .run('pat-1', 'MRN-001', JSON.stringify({ name: 'Test Patient' }));
    envB.db
      .prepare(`INSERT INTO beds (bed_id, ward_id, status) VALUES (?, ?, 'free')`)
      .run('bed-b1', 'ICU');
  });

  afterEach(() => {
    envA.cleanup();
    envB.cleanup();
  });

  it('7.1 Warehouse: registers items/batches, prevents negative stock, flags expired batches', () => {
    const deps = { db: envA.db, signingKeyPem: envA.keys.signingKeyPem, orgId: 'org-hospital-a' };
    const item = registerInventoryItem(deps, warehouseMgr, {
      name: 'Amoxicillin 500mg',
      category: 'antibiotic',
      unit: 'box',
      reorder_level: 5,
    });

    registerInventoryBatch(deps, warehouseMgr, {
      batch_id: 'batch-exp',
      item_id: item.item_id,
      quantity: 3,
      expiry_date: '2020-01-01',
      supplier: 'PharmaCo',
    });

    registerInventoryBatch(deps, warehouseMgr, {
      batch_id: 'batch-ok',
      item_id: item.item_id,
      quantity: 10,
      expiry_date: '2030-01-01',
      supplier: 'PharmaCo',
    });

    recordStockMovement(deps, warehouseMgr, {
      item_id: item.item_id,
      batch_id: 'batch-ok',
      direction: 'out',
      quantity: 4,
      reason: 'ward_dispense',
    });

    expect(() =>
      recordStockMovement(deps, warehouseMgr, {
        item_id: item.item_id,
        batch_id: 'batch-ok',
        direction: 'out',
        quantity: 99,
        reason: 'overdraw',
      }),
    ).toThrow(/Insufficient stock/);

    const stock = getWarehouseStock(deps, warehouseMgr);
    expect(stock).toHaveLength(1);
    expect(stock[0].total_quantity).toBe(9);
    expect(stock[0].expired_warning).toBe(true);
    expect(stock[0].expired_batch_ids).toContain('batch-exp');

    const chains = verifyChains(envA.db, envA.keys.signingPubPem);
    expect(chains.local).toEqual({
      chainId: 'LOCAL',
      verified: true,
      totalEntries: expect.any(Number),
      brokenSeq: null,
      reason: null,
    });
  });

  it('7.5 & 7.6 Clinical Records + Notifications + Workflow State Machine', () => {
    const clinDeps = { db: envA.db, signingKeyPem: envA.keys.signingKeyPem, orgId: 'org-hospital-a' };
    const note = createClinicalNote(clinDeps, physician, {
      patient_id: 'pat-1',
      content: 'Patient stable on admission.',
      category: 'admission',
    });
    expect(note.note_id).toBeTruthy();

    const obs = recordObservation(clinDeps, physician, {
      patient_id: 'pat-1',
      loinc_code: '8867-4',
      value: 72,
      unit: 'bpm',
    });
    expect(obs.loinc_code).toBe('8867-4');

    const diag = recordDiagnosis(clinDeps, physician, {
      patient_id: 'pat-1',
      icd10_code: 'J18.9',
      description: 'Pneumonia, unspecified organism',
      confidence: 'confirmed',
      status: 'active',
      share_class: 'SHAREABLE',
    });
    expect(diag.share_class).toBe('SHAREABLE');

    const notif = createNotification(envA.db, {
      userId: physician.userId,
      category: 'lab_result',
      title: 'Lab Ready',
      body: 'CBC results available for pat-1',
    });
    expect(listNotifications(envA.db, physician, true)).toHaveLength(1);
    acknowledgeNotification(envA.db, physician, notif.notification_id);
    expect(listNotifications(envA.db, physician, true)).toHaveLength(0);

    const wf = transitionWorkflowState(envA.db, 'lab_order', 'ord-1', 'created', physician.userId);
    expect(wf.current_state).toBe('created');
    const wf2 = transitionWorkflowState(envA.db, 'lab_order', 'ord-1', 'accepted', physician.userId);
    expect(wf2.current_state).toBe('accepted');
    expect(() => transitionWorkflowState(envA.db, 'lab_order', 'ord-1', 'created', physician.userId)).toThrow(
      /Invalid workflow transition/,
    );
  });

  it('7.2, 7.3 & 7.4 Gate 7.A: Multi-Node Transfer, Sync, Conflict Detection & Identity Resolution', () => {
    // Register peers in peer_registry
    envA.db
      .prepare(
        `INSERT INTO peer_registry (org_id, signing_pub_key, encryption_pub_key, valid_from_seq, status, endpoint_url)
         VALUES (?, ?, ?, 1, 'active', ?)`,
      )
      .run('org-hospital-b', envB.keys.signingPubPem, 'enc-b', 'http://node-b:3000');

    const route = routeToPeer(envA.db, 'org-hospital-b');
    expect(route.org_id).toBe('org-hospital-b');

    // Identity resolution via identity_links
    envB.db
      .prepare(
        `INSERT INTO identity_links (link_id, origin_org_id, origin_patient_id, local_patient_id, status)
         VALUES ('link-1', 'org-hospital-a', 'pat-remote-99', 'pat-1', 'confirmed')`,
      )
      .run();
    const resolved = resolvePatientIdentity(envB.db, 'pat-remote-99', 'org-hospital-a');
    expect(resolved).toEqual({ local_patient_id: 'pat-1', resolved_via: 'identity_links' });

    // Node A creates transfer -> outbox -> pushed to Node B
    const depsA = { db: envA.db, signingKeyPem: envA.keys.signingKeyPem, orgId: 'org-hospital-a' };
    const xfer = createTransfer(depsA, physician, {
      destination_org: 'org-hospital-b',
      patient_id: 'pat-1',
      clinical_summary: 'Needs ICU bed',
      urgency: 'urgent',
      reason: 'ICU capacity',
    });

    const outboxPackets = pullPendingOutbox(envA.db, 'org-hospital-b');
    expect(outboxPackets.length).toBeGreaterThanOrEqual(1);

    const pushRes = receiveSyncPush(envB.db, 'org-hospital-a', outboxPackets);
    expect(pushRes[0].status).toBe('PROCESSED');
    // Idempotent duplicate push
    const dupRes = receiveSyncPush(envB.db, 'org-hospital-a', outboxPackets);
    expect(dupRes[0].status).toBe('DUPLICATE');

    // Transfer lifecycle on Node A (local projection) -> accept -> depart -> arrive
    acceptTransfer(depsA, admin, xfer.transfer_id, { assigned_attending: 'doc-b1' });
    departTransfer(depsA, physician, xfer.transfer_id);

    // Arrival on Node B (with bed)
    envB.db
      .prepare(
        `INSERT INTO patient_transfers
         (transfer_id, origin_org, destination_org, patient_id, clinical_summary, urgency, reason, status, assigned_attending, assigned_bed_id, created_at, updated_at)
         VALUES (?, 'org-hospital-a', 'org-hospital-b', 'pat-1', 'Needs ICU bed', 'urgent', 'ICU capacity', 'departed', 'doc-b1', 'bed-b1', ?, ?)`,
      )
      .run(xfer.transfer_id, new Date().toISOString(), new Date().toISOString());

    const depsB = { db: envB.db, signingKeyPem: envB.keys.signingKeyPem, orgId: 'org-hospital-b' };
    const arrived = arriveTransfer(depsB, admin, xfer.transfer_id);
    expect(arrived.status).toBe('arrived');
    expect(arrived.new_encounter_id).toBeTruthy();

    // Conflict detection test: both nodes concurrently supersede the same entry_id
    const baseEntry = appendEntry(envB.db, envB.keys.signingKeyPem, {
      chainId: 'LOCAL',
      orgId: 'org-hospital-b',
      patientId: 'pat-1',
      type: 'DemographicsUpdated',
      authorId: physician.userId,
      shareClass: 'SHAREABLE',
      payload: { name: 'Initial' },
    });
    const localSupersede = appendEntry(envB.db, envB.keys.signingKeyPem, {
      chainId: 'LOCAL',
      orgId: 'org-hospital-b',
      patientId: 'pat-1',
      type: 'DemographicsUpdated',
      authorId: physician.userId,
      shareClass: 'SHAREABLE',
      supersedes: baseEntry.entryId,
      payload: { name: 'Local Edit' },
    });
    expect(localSupersede.entryId).toBeTruthy();

    const conflictPush = receiveSyncPush(envB.db, 'org-hospital-a', [
      {
        idempotency_key: 'sync:remote-edit-1',
        entry_id: 'remote-edit-1',
        chain_id: 'LOCAL',
        seq: 99,
        prev_hash: '0'.repeat(64),
        hash: '1'.repeat(64),
        signature: 'sig',
        org_id: 'org-hospital-a',
        patient_id: 'pat-1',
        type: 'DemographicsUpdated',
        payload_hash: '2'.repeat(64),
        version: 2,
        supersedes: baseEntry.entryId,
        author_id: 'doc-a1',
        created_at: new Date().toISOString(),
        share_class: 'SHAREABLE',
        payload_json: JSON.stringify({ name: 'Remote Edit' }),
        salt_hex: '00',
      },
    ]);

    expect(conflictPush[0].status).toBe('CONFLICT');
    expect(conflictPush[0].conflict_id).toBeTruthy();

    const status = getSyncStatus(envB.db);
    expect(status.pending_conflicts).toBe(1);

    resolveConflict(envB.db, conflictPush[0].conflict_id!, admin.userId, 'Kept local edit');
    expect(getSyncStatus(envB.db).pending_conflicts).toBe(0);

    // Verify chains on both nodes
    expect(verifyChains(envA.db, envA.keys.signingPubPem).local.verified).toBe(true);
    expect(verifyChains(envA.db, envA.keys.signingPubPem).share.verified).toBe(true);
    expect(verifyChains(envB.db, envB.keys.signingPubPem).local.verified).toBe(true);
    expect(verifyChains(envB.db, envB.keys.signingPubPem).share.verified).toBe(true);
  });
});
