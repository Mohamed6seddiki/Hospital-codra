/**
 * The receiving side of a referral: store what a peer sent, answer it, and
 * record the answer on the sending hospital.
 */
import type Database from 'better-sqlite3';
import { appendEntry } from '../../core/log-store.js';
import { requirePermission, type Actor } from '../../core/authorize.js';
import { enqueueSyncOutbox, type SyncEntryPacket } from '../../core/sync/index.js';

/** Turn a verified, newly received packet into local records. */
export function applyPeerEntry(db: Database.Database, localOrgId: string, pkt: SyncEntryPacket): void {
  const p = JSON.parse(pkt.payload_json) as Record<string, any>;
  const now = new Date().toISOString();
  if (pkt.type === 'Referral' && p.target_org_id === localOrgId) {
    db.prepare(
      'INSERT OR IGNORE INTO incoming_referrals (referral_id, source_org_id, packet_json, received_at) VALUES (?, ?, ?, ?)',
    ).run(p.referral_id, pkt.org_id, pkt.payload_json, now);
  }
  if (pkt.type === 'ReferralResponse' && p.target_org_id === localOrgId && (p.status === 'accepted' || p.status === 'declined')) {
    // Only the hospital we referred to may answer; the first answer stands.
    const sent = db.prepare(
      `SELECT 1 FROM log_entries le JOIN entry_payloads ep ON ep.entry_id = le.entry_id
       WHERE le.type = 'Referral' AND le.org_id = ? AND json_extract(ep.payload_json, '$.referral_id') = ?
         AND json_extract(ep.payload_json, '$.target_org_id') = ?`,
    ).get(localOrgId, p.referral_id, pkt.org_id);
    if (!sent) return;
    db.prepare(
      'INSERT OR IGNORE INTO referral_responses (referral_id, status, note, from_org_id, received_at) VALUES (?, ?, ?, ?, ?)',
    ).run(p.referral_id, p.status, p.note ?? null, pkt.org_id, now);
  }
}

export function respondToReferral(
  deps: { db: Database.Database; signingKeyPem: string; orgId: string },
  actor: Actor,
  referralId: string,
  input: { status?: string; note?: string },
): { status: string } {
  const { db, signingKeyPem, orgId } = deps;
  requirePermission(db, signingKeyPem, orgId, actor, 'read', 'referral_packet');
  requirePermission(db, signingKeyPem, orgId, actor, 'resolve', 'patient_transfer');
  const { status, note } = input;
  if (status !== 'accepted' && status !== 'declined') throw new Error("INVALID_STATUS: 'accepted' or 'declined'");
  if (status === 'declined' && !note?.trim()) throw new Error('REASON_REQUIRED: say why the referral is declined');

  db.transaction(() => {
    const row = db.prepare('SELECT source_org_id, status FROM incoming_referrals WHERE referral_id = ?').get(referralId) as
      | { source_org_id: string; status: string }
      | undefined;
    if (!row) throw new Error('NOT_FOUND: referral');
    if (row.status !== 'received') throw new Error(`ALREADY_ANSWERED: referral is ${row.status}`);

    const entry = appendEntry(db, signingKeyPem, {
      chainId: 'SHARE',
      orgId,
      patientId: null,
      type: 'ReferralResponse',
      payload: { referral_id: referralId, target_org_id: row.source_org_id, status, note: note ?? null },
      authorId: actor.userId,
      shareClass: 'SHAREABLE',
    });
    enqueueSyncOutbox(db, entry.entryId, row.source_org_id);
    db.prepare('UPDATE incoming_referrals SET status = ?, note = ?, response_entry_id = ? WHERE referral_id = ?').run(
      status, note ?? null, entry.entryId, referralId,
    );
  }).immediate();

  return { status };
}
