/** Two real nodes talking over HTTP: the referral round trip. */
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { pair, startNode, type TestNode } from './server.js';
import { syncTick } from '../src/core/peers.js';
import type { SyncEntryPacket } from '../src/core/sync/index.js';
import { applyPeerEntry } from '../src/modules/referrals/index.js';

let a: TestNode;
let b: TestNode;
let doctor: string;
let clerkB: string;
let adminA: string;
let referralId: string;

const outgoing = async () => (await a.call('GET', '/referrals', { token: doctor })).body.referrals.find((r: any) => r.referral_id === referralId);
const incoming = async () => (await b.call('GET', '/referrals', { token: clerkB })).body.referrals.find((r: any) => r.referral_id === referralId);
const isolate = (enabled: boolean) => a.call('POST', '/admin/modules/network/toggle', { token: adminA, body: { enabled } });

beforeAll(async () => {
  a = await startNode({ orgId: 'org-hospital-a', orgName: 'Hospital A' });
  b = await startNode({ orgId: 'org-hospital-b', orgName: 'Hospital B', demo: false });
  pair(a, b);
  doctor = await a.login('doctor1');
  adminA = await a.login('admin1');
  clerkB = await b.login('clerk1');
}, 90_000);
afterAll(async () => {
  await a.close();
  await b.close();
});

describe('referral between hospitals', () => {
  it('waits in the outbox while the sender is cut off', async () => {
    await isolate(false);
    const patients = (await a.call('GET', '/patients/options', { token: doctor })).body.patients;
    const patient = patients.find((p: any) => p.mrn === 'MRN-1024');
    const record = (await a.call('GET', `/patients/${patient.patient_id}/record`, { token: doctor })).body;
    const resultId = record.entries.find((e: any) => e.result_id).result_id;

    const sent = await a.call('POST', '/referrals', {
      token: doctor,
      body: { patient_id: patient.patient_id, target_org_id: 'org-hospital-b', attached_result_ids: [resultId], summary: 'Chest pain, needs cardiology' },
    });
    expect(sent.status).toBeLessThan(300);
    referralId = sent.body.referralId;

    await syncTick(a.ctx);
    expect((await outgoing()).state).toBe('pending');
    expect(await incoming()).toBeUndefined();
  });

  it('delivers, verified, once the network is back', async () => {
    await isolate(true);
    await syncTick(a.ctx);
    expect((await outgoing()).state).toBe('final');

    const received = await incoming();
    expect(received.summary).toBe('Chest pain, needs cardiology');
    expect(received.patient.name).toBe('Yasmine Haddad');
    expect(received.results).toHaveLength(1);
  });

  it('ignores an answer from a hospital the referral was not sent to', async () => {
    const answer = (org_id: string, status: string) => applyPeerEntry(a.ctx.db, 'org-hospital-a', {
      org_id,
      type: 'ReferralResponse',
      payload_json: JSON.stringify({ referral_id: referralId, target_org_id: 'org-hospital-a', status }),
    } as SyncEntryPacket);
    answer('org-hospital-c', 'declined');
    expect((await outgoing()).response).toBeNull();
  });

  it('sends the answer back to the referring hospital', async () => {
    const r = await b.call('POST', `/referrals/${referralId}/respond`, { token: clerkB, body: { status: 'accepted', note: 'Bed tomorrow' } });
    expect(r.status).toBe(200);
    await syncTick(b.ctx);
    expect(await outgoing()).toMatchObject({ response: 'accepted', response_note: 'Bed tomorrow' });
  });

  it('rejects an entry that was altered on the way, even with the right peer token', async () => {
    const entry = a.ctx.db
      .prepare(`SELECT l.*, p.payload_json, p.salt_hex FROM log_entries l JOIN entry_payloads p ON p.entry_id = l.entry_id WHERE l.type = 'Referral'`)
      .get() as Record<string, unknown>;
    const forged = { ...entry, payload_json: String(entry.payload_json).replace('cardiology', 'oncology') };
    const push = await b.call('POST', '/sync/push', {
      headers: { 'x-peer-token': 'test-peer-token' },
      body: { source_org_id: 'org-hospital-a', entries: [forged] },
    });
    expect(push.status).toBe(403);
    expect((await incoming()).summary).toBe('Chest pain, needs cardiology');
  });
});
