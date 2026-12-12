/** Regression tests for defects found in code review. */
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import Database from 'better-sqlite3';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { closeDb, openDb } from '../src/db/client.js';
import { startNode, type TestNode } from './server.js';

let node: TestNode;
let pid: string;
const t: Record<string, string> = {};
const get = (who: string, path: string) => node.call('GET', path, { token: t[who] });
const post = (who: string, path: string, body?: unknown) => node.call('POST', path, { token: t[who], body: body ?? {} });

beforeAll(async () => {
  node = await startNode();
  for (const u of ['doctor1', 'labtech1', 'labtech2', 'pharma1']) t[u] = await node.login(u);
  pid = (await get('doctor1', '/patients/options')).body.patients.find((p: any) => p.mrn === 'MRN-1031').patient_id;
}, 60_000);
afterAll(() => node.close());

describe('dispensing', () => {
  it('takes exactly the prescribed quantity', async () => {
    const made = await post('doctor1', '/pharmacy/requests', { patient_id: pid, medication_code: 'med-paracetamol-500', quantity: 3 });
    const request_id = made.body.requestId ?? made.body.request_id;
    for (const quantity of [1, 1000]) {
      expect((await post('pharma1', '/pharmacy/dispense', { request_id, quantity })).body.error).toMatch(/QUANTITY_MISMATCH/);
    }
    expect((await post('pharma1', '/pharmacy/dispense', { request_id })).body.dispensed).toBe(3);
  });
});

describe('lab release', () => {
  const order = async () => {
    const r = await post('doctor1', '/lab/orders', { patient_id: pid, test_codes: ['CBC'], priority: 'routine' });
    return (r.body.orderId ?? r.body.order_id) as string;
  };
  const result = async (order_id: string, values_json: string) => {
    const r = await post('labtech1', '/lab/results', { order_id, values_json });
    return (r.body.resultId ?? r.body.result_id) as string;
  };
  const verify = (id: string) => post('labtech2', `/lab/results/${id}/verify`);

  it('refuses a result whose specimen was rejected', async () => {
    const orderId = await order();
    const resultId = await result(orderId, 'WBC 30');
    const rejected = await node.call('PATCH', `/lab/orders/${orderId}/specimen`, { token: t.labtech1, body: { status: 'rejected', reason: 'clotted' } });
    expect(rejected.status).toBe(200);
    expect((await verify(resultId)).body.error).toMatch(/ORDER_CLOSED/);
  });

  it('releases only the newest result, once', async () => {
    const orderId = await order();
    const first = await result(orderId, 'WBC 70');
    const second = await result(orderId, 'WBC 7.0');
    expect((await verify(first)).body.error).toMatch(/RESULT_SUPERSEDED/);
    expect((await verify(second)).status).toBe(200);
    expect((await verify(first)).body.error).toMatch(/ORDER_CLOSED/);
  });
});

describe('surgery and imaging steps', () => {
  it('runs surgery in order and keeps it apart from imaging', async () => {
    const made = await post('doctor1', '/surgery/schedules', { patient_id: pid, procedure_name: 'Appendectomy', or_room: 'OR1', scheduled_at: '2030-01-01T09:00' });
    const id = made.body.procedureId as string;
    const ready = () => post('doctor1', `/surgery/${id}/ready`, { checklist: { consent: true } });
    const handover = () => post('doctor1', '/surgery/handover', { procedure_id: id, outcome: 'Uneventful', handover_notes: 'Observe', receiving_unit: 'Surgical ward' });

    expect((await handover()).body.error).toMatch(/WRONG_STATUS/);
    expect((await post('doctor1', '/radiology/reports', { order_id: id, findings: 'x' })).status).toBe(404);
    expect((await ready()).status).toBeLessThan(300);
    expect((await handover()).status).toBeLessThan(300);
    expect((await ready()).body.error).toMatch(/WRONG_STATUS/);
    expect((await handover()).body.error).toMatch(/WRONG_STATUS/);
  });

  it('takes one report per imaging order', async () => {
    const made = await post('doctor1', '/radiology/orders', { patient_id: pid, modality: 'CXR' });
    const order_id = made.body.orderId as string;
    expect((await post('doctor1', '/radiology/reports', { order_id, findings: 'Clear' })).status).toBeLessThan(300);
    expect((await post('doctor1', '/radiology/reports', { order_id, findings: 'Changed' })).body.error).toMatch(/ALREADY_REPORTED/);
    expect((await post('doctor1', `/surgery/${order_id}/ready`, { checklist: {} })).status).toBe(404);
  });
});

describe('patient list', () => {
  it('can still reach a patient once there are more than one list holds', async () => {
    const insert = node.ctx.db.prepare('INSERT INTO patients (patient_id, mrn, demographics_json, is_temporary) VALUES (?, ?, ?, 0)');
    for (let i = 0; i < 501; i++) insert.run(`bulk-${i}`, `BULK-${i}`, JSON.stringify({ name: `Bulk ${i}` }));

    const all = (await get('doctor1', '/patients/options')).body;
    expect(all.more).toBe(true);
    expect(all.patients.some((p: any) => p.patient_id === pid)).toBe(false);
    const found = (await get('doctor1', '/patients/options?q=MRN-1031')).body;
    expect(found.patients.map((p: any) => p.patient_id)).toEqual([pid]);
    expect((await get('doctor1', `/patients/options?id=${pid}`)).body.patients).toHaveLength(1);
  });
});

describe('older databases', () => {
  it('gain the reserved bed status without losing beds', () => {
    const dir = mkdtempSync(join(tmpdir(), 'sijil-old-'));
    const path = join(dir, 'old.db');
    const old = new Database(path);
    old.exec(`CREATE TABLE beds (bed_id TEXT PRIMARY KEY, ward_id TEXT NOT NULL,
      status TEXT NOT NULL DEFAULT 'free' CHECK (status IN ('free', 'occupied', 'cleaning', 'blocked')), encounter_id TEXT);
      INSERT INTO beds (bed_id, ward_id, status) VALUES ('M1', 'ward-medicine', 'cleaning');`);
    old.close();

    const db = openDb({ path });
    expect(db.prepare('SELECT bed_id, status FROM beds').all()).toEqual([{ bed_id: 'M1', status: 'cleaning' }]);
    expect(() => db.prepare("UPDATE beds SET status = 'reserved'").run()).not.toThrow();
    closeDb(db);
    rmSync(dir, { recursive: true, force: true });
  });
});
