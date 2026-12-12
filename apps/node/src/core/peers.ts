/**
 * Hospital-to-hospital delivery.
 *
 * Peers are configured with PEERS="org-id=http://host:port,…" and share
 * PEER_TOKEN. Each node pins a peer's signing key the first time it talks to
 * it and verifies every pushed entry against that key.
 */
import { createHash, timingSafeEqual, verify } from 'node:crypto';
import type Database from 'better-sqlite3';
import type { ChainId } from '@hospital/shared';
import { computeEntryHash, payloadMatches } from './log-store.js';
import { SyncOrchestrator } from './coordination/index.js';
import { moduleEnabled } from '../modules/admin/index.js';
import type { SyncEntryPacket } from './sync/index.js';

export interface PeerConfig {
  orgId: string;
  url: string;
}

export function parsePeers(spec: string | undefined): PeerConfig[] {
  return (spec ?? '')
    .split(',')
    .map((s) => s.trim())
    .filter(Boolean)
    .map((s) => {
      const at = s.indexOf('=');
      return { orgId: s.slice(0, at).trim(), url: s.slice(at + 1).trim().replace(/\/$/, '') };
    })
    .filter((p) => p.orgId && p.url);
}

export function registerPeers(db: Database.Database, peers: PeerConfig[]): void {
  for (const p of peers) {
    db.prepare(
      `INSERT INTO peer_registry (org_id, signing_pub_key, encryption_pub_key, valid_from_seq, status, endpoint_url)
       VALUES (?, '', '', 0, 'active', ?)
       ON CONFLICT(org_id) DO UPDATE SET endpoint_url = excluded.endpoint_url`,
    ).run(p.orgId, p.url);
  }
}

export function tokenMatches(expected: string, given: string | undefined): boolean {
  if (!expected || !given) return false;
  const h = (s: string) => createHash('sha256').update(s).digest();
  return timingSafeEqual(h(expected), h(given));
}

export const fingerprint = (pubPem: string) =>
  createHash('sha256').update(pubPem.trim()).digest('hex').slice(0, 24).toUpperCase().match(/../g)!.join(':');

export interface PeerStatus {
  reachable: boolean;
  lastSeen: string | null;
}

export interface SyncContext {
  db: Database.Database;
  orgId: string;
  peerToken: string;
  peerStatus: Map<string, PeerStatus>;
}

/** Ask a peer who it is; pins its key on first contact. */
export async function contactPeer(ctx: SyncContext, orgId: string): Promise<boolean> {
  const row = ctx.db.prepare("SELECT endpoint_url, signing_pub_key FROM peer_registry WHERE org_id = ? AND status = 'active'").get(orgId) as
    | { endpoint_url: string | null; signing_pub_key: string }
    | undefined;
  if (!row?.endpoint_url) return false;
  const previous = ctx.peerStatus.get(orgId);
  try {
    const res = await fetch(`${row.endpoint_url}/api/v1/sync/identity`, {
      headers: { 'x-peer-token': ctx.peerToken },
      signal: AbortSignal.timeout(2000),
    });
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    const id = (await res.json()) as { org_id: string; name: string; public_key: string };
    // A different org or a changed key is not the peer we pinned.
    if (id.org_id !== orgId || (row.signing_pub_key && row.signing_pub_key !== id.public_key)) throw new Error('identity mismatch');
    ctx.db.prepare('UPDATE peer_registry SET signing_pub_key = ? WHERE org_id = ?').run(id.public_key, orgId);
    ctx.db.prepare('INSERT OR REPLACE INTO org_config (key, value_json) VALUES (?, ?)').run(`peer_name:${orgId}`, JSON.stringify(id.name));
    ctx.peerStatus.set(orgId, { reachable: true, lastSeen: new Date().toISOString() });
    return true;
  } catch {
    ctx.peerStatus.set(orgId, { reachable: false, lastSeen: previous?.lastSeen ?? null });
    return false;
  }
}

/** True only if the entry is intact and signed by the peer that claims it. */
export function verifyPacket(db: Database.Database, sourceOrgId: string, e: SyncEntryPacket): boolean {
  const peer = db.prepare("SELECT signing_pub_key FROM peer_registry WHERE org_id = ? AND status = 'active'").get(sourceOrgId) as
    | { signing_pub_key: string }
    | undefined;
  if (!peer?.signing_pub_key || e.org_id !== sourceOrgId || e.share_class === 'LOCAL_ONLY') return false;
  try {
    const hash = computeEntryHash({
      chainId: e.chain_id as ChainId, seq: e.seq, prevHash: e.prev_hash, entryId: e.entry_id, orgId: e.org_id,
      patientId: e.patient_id, type: e.type, payloadHash: e.payload_hash, version: e.version,
      supersedes: e.supersedes, authorId: e.author_id, createdAt: e.created_at, shareClass: e.share_class,
    });
    return (
      hash === e.hash &&
      payloadMatches(e.payload_json, e.salt_hex, e.payload_hash) &&
      verify(null, Buffer.from(e.hash, 'hex'), peer.signing_pub_key, Buffer.from(e.signature, 'hex'))
    );
  } catch {
    return false;
  }
}

/** One delivery round: probe every peer and send what is queued for it. */
export async function syncTick(ctx: SyncContext): Promise<{ sent: number; failed: number }> {
  const total = { sent: 0, failed: 0 };
  if (!moduleEnabled(ctx.db, 'network')) {
    for (const [id, s] of ctx.peerStatus) ctx.peerStatus.set(id, { ...s, reachable: false });
    return total;
  }
  const peers = ctx.db.prepare("SELECT org_id FROM peer_registry WHERE status = 'active'").all() as Array<{ org_id: string }>;
  const orchestrator = new SyncOrchestrator(ctx.db, ctx.orgId);
  for (const { org_id } of peers) {
    if (!(await contactPeer(ctx, org_id))) continue;
    const r = await orchestrator.drainOutbox(org_id, { 'x-peer-token': ctx.peerToken });
    total.sent += r.sent;
    total.failed += r.failed;
  }
  return total;
}
