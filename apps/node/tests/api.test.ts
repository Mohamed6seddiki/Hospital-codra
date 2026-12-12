import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { startNode, type TestNode } from './server.js';
import { verifyChains } from '../src/core/log-store.js';

let node: TestNode;
const t: Record<string, string> = {};
const get = (who: string, path: string) => node.call('GET', path, { token: t[who] });
const post = (who: string, path: string, body?: unknown) => node.call('POST', path, { token: t[who], body: body ?? {} });
const patientId = async (mrn: string) =>
  (await get('doctor1', '/patients/options')).body.patients.find((p: any) => p.mrn === mrn).patient_id as string;

beforeAll(async () => {
  node = await startNode();
  for (const u of ['clerk1', 'doctor1', 'labtech1', 'labtech2', 'pharma1', 'admin1']) t[u] = await node.login(u);
}, 60_000);
afterAll(() => node.close());

describe('sign-in', () => {
  it('returns the profile and the permissions the screens are built from', async () => {
    const me = await get('doctor1', '/me');
    expect(me.body.name).toBe('Dr. Amine B.');
    expect(me.body.permissions).toContain('clinical_record:propose');
    expect((await node.call('GET', '/queue')).status).toBe(401);
  });

  it('locks an account after five wrong passwords', async () => {
    const attempt = () => node.call('POST', '/auth/login', { body: { username: 'radio1', password: 'nope' } });
    for (let i = 0; i < 5; i++) expect((await attempt()).status).toBe(401);
    expect((await attempt()).status).toBe(429);
  });
});

describe('patients and beds', () => {
  it('finds a patient by partial identity', async () => {
    const r = await get('clerk1', '/patients/find?q=Haddad');
    expect(r.status).toBe(200);
    expect(r.body.patients[0]).toMatchObject({ mrn: 'MRN-1024', initials: 'Y.H.' });
    expect(JSON.stringify(r.body)).not.toContain('Yasmine');
  });

  it('assigns a record number and refuses a duplicate one', async () => {
    const created = await post('clerk1', '/patients', { name: 'Test Person', sex: 'female', birth_date: '1990-01-01' });
    expect(created.status).toBeLessThan(300);
    const dup = await post('clerk1', '/patients', { name: 'Other', sex: 'male', mrn: 'MRN-1024' });
    expect(dup.status).toBe(400);
    expect(dup.body.error).toMatch(/DUPLICATE_MRN/);
  });

  it('never books the same bed or patient twice, and frees beds through discharge', async () => {
    const karim = await patientId('MRN-1031');
    const doctor = (await get('clerk1', '/staff')).body.physicians[0].user_id as string;
    const admit = (bed: string, attending = doctor) => post('clerk1', '/encounters', { patient_id: karim, ward_id: 'ward-medicine', bed_id: bed, attending_id: attending });
    const bedOf = async (id: string) => (await get('clerk1', '/beds/board')).body.beds.find((b: any) => b.bed_id === id);

    expect((await admit('C1')).status).toBeGreaterThanOrEqual(400);
    expect((await admit('S3')).body.error).toMatch(/BED_NOT_IN_WARD/);
    expect((await admit('M1', 'nobody')).body.error).toMatch(/ATTENDING_REQUIRED/);
    expect((await admit('M1')).status).toBeLessThan(300);
    expect((await admit('M2')).status).toBeGreaterThanOrEqual(400);

    expect((await post('clerk1', '/beds/M1/move', { to_bed_id: 'M3' })).status).toBe(200);
    const bed = await bedOf('M3');
    expect(bed.patient_id).toBe(karim);
    expect((await bedOf('M1')).status).toBe('cleaning');

    expect((await node.call('PATCH', '/beds/M3', { token: t.clerk1, body: { status: 'free' } })).status).toBeGreaterThanOrEqual(400);
    expect((await post('clerk1', `/encounters/${bed.encounter_id}/discharge`)).status).toBe(200);
    expect((await bedOf('M3')).status).toBe('cleaning');
  });
});

describe('laboratory', () => {
  it('requires a second person to verify, and holds release while the lab is off', async () => {
    const pid = await patientId('MRN-1031');
    const order = await post('doctor1', '/lab/orders', { patient_id: pid, test_codes: ['CBC'], priority: 'urgent' });
    const orderId = order.body.orderId ?? order.body.order_id;
    expect(orderId).toBeTruthy();
    const specimen = (status: string) => node.call('PATCH', `/lab/orders/${orderId}/specimen`, { token: t.labtech1, body: { status } });
    expect((await specimen('collected')).status).toBe(200);
    expect((await specimen('in_progress')).status).toBe(200);
    const result = await post('labtech1', '/lab/results', { order_id: orderId, values_json: 'WBC 7.1 x10^9/L' });
    const resultId = result.body.resultId ?? result.body.result_id;

    expect((await post('labtech1', `/lab/results/${resultId}/verify`)).status).toBeGreaterThanOrEqual(400);

    expect((await post('admin1', '/admin/modules/lab/toggle', { enabled: false })).status).toBe(200);
    expect((await get('doctor1', '/network')).body.lab_enabled).toBe(false);
    expect((await post('labtech2', `/lab/results/${resultId}/verify`)).body.error).toMatch(/LAB_UNAVAILABLE/);
    await post('admin1', '/admin/modules/lab/toggle', { enabled: true });
    expect((await post('labtech2', `/lab/results/${resultId}/verify`)).status).toBe(200);

    const listed = (await get('labtech1', '/lab/worklist')).body.orders.find((o: any) => o.order_id === orderId);
    expect(listed.stage).toBe('released');
  });
});

describe('pharmacy', () => {
  it('dispenses once, earliest expiry first', async () => {
    const pid = await patientId('MRN-1031');
    const made = await post('doctor1', '/pharmacy/requests', { patient_id: pid, medication_code: 'med-paracetamol-500', quantity: 2 });
    const requestId = made.body.requestId ?? made.body.request_id;
    const first = await post('pharma1', '/pharmacy/dispense', { request_id: requestId });
    expect(first.status).toBeLessThan(300);
    expect(first.body.batches[0].batch_id).toMatch(/B1$/);
    const again = await post('pharma1', '/pharmacy/dispense', { request_id: requestId });
    expect(again.body.error).toMatch(/ALREADY_DISPENSED/);
  });
});

describe('access control', () => {
  it('limits backup and module switches to the admin, and ignores a client-chosen folder', async () => {
    expect((await post('doctor1', '/admin/backup', { passphrase: 'long-enough-pass', output_dir: '/' })).status).toBe(403);
    expect((await post('doctor1', '/admin/modules/network/toggle', { enabled: false })).status).toBe(403);
  });

  it('closes the peer endpoints to staff and strangers', async () => {
    for (const token of [undefined, t.doctor1]) {
      expect((await node.call('POST', '/sync/push', { token, body: { source_org_id: 'x', entries: [] } })).status).toBe(401);
      expect((await node.call('POST', '/sync/pull', { token, body: { target_peer_org_id: 'x' } })).status).toBe(401);
      expect((await node.call('GET', '/sync/identity', { token })).status).toBe(401);
    }
  });

  it('keeps break-glass inside the role matrix', async () => {
    const r = await post('pharma1', '/break-glass', { patient_id: await patientId('MRN-1024'), resource: 'clinical_record', reason: 'curious' });
    expect(r.status).toBeGreaterThanOrEqual(400);
  });

  it('writes denials to the audit log with the person named', async () => {
    const entries = (await get('admin1', '/admin/audit?limit=500')).body.entries;
    expect(entries.some((e: any) => e.payload.decision === 'DENY' && e.author === 'Dr. Amine B.')).toBe(true);
  });
});

describe('integrity', () => {
  it('detects an edited record body', () => {
    const key = node.ctx.keys.signingPubPem;
    expect(verifyChains(node.ctx.db, key).local.verified).toBe(true);
    const row = node.ctx.db.prepare('SELECT entry_id, payload_json FROM entry_payloads LIMIT 1').get() as { entry_id: string; payload_json: string };
    const write = node.ctx.db.prepare('UPDATE entry_payloads SET payload_json = ? WHERE entry_id = ?');
    write.run('{"edited":true}', row.entry_id);
    const after = verifyChains(node.ctx.db, key);
    expect(after.local.verified && after.share.verified).toBe(false);
    write.run(row.payload_json, row.entry_id);
  });

  it('refuses changes while the node is read-only', async () => {
    node.ctx.readOnly = true;
    expect((await post('clerk1', '/patients', { name: 'Nobody', sex: 'male' })).status).toBe(423);
    expect((await get('clerk1', '/queue')).status).toBe(200);
    node.ctx.readOnly = false;
  });
});
