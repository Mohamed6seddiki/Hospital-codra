/**
 * Multi-Node Synchronization & Conflict Resolution (Phase 7.3).
 *
 * - sync_inbox: idempotent receiver for peer-pushed entries.
 * - conflict_records: tracks concurrent supersedes conflicts (DISPUTED).
 * - HttpPeerTransport: HTTP adapter for PeerTransportPort.
 */
import { randomUUID } from 'node:crypto';
import type Database from 'better-sqlite3';
import type { PeerEnvelope, PeerTransportPort } from '../outbox.js';

export interface SyncEntryPacket {
  idempotency_key: string;
  entry_id: string;
  chain_id: 'LOCAL' | 'SHARE';
  seq: number;
  prev_hash: string;
  hash: string;
  signature: string;
  org_id: string;
  patient_id: string | null;
  type: string;
  payload_hash: string;
  version: number;
  supersedes: string | null;
  author_id: string;
  created_at: string;
  share_class: 'LOCAL_ONLY' | 'SHAREABLE' | 'SHARED';
  payload_json: string;
  salt_hex: string;
}

export function enqueueSyncOutbox(
  db: Database.Database,
  entryId: string,
  targetPeerOrgId?: string,
) {
  const outboxId = `out-${randomUUID()}`;
  const idempotencyKey = `sync:${entryId}:${targetPeerOrgId ?? 'broadcast'}`;
  db.prepare(
    `INSERT OR IGNORE INTO sync_outbox (outbox_id, idempotency_key, entry_id, target_peer_org_id, status)
     VALUES (?, ?, ?, ?, 'PENDING')`,
  ).run(outboxId, idempotencyKey, entryId, targetPeerOrgId ?? null);
  return { outbox_id: outboxId, idempotency_key: idempotencyKey };
}

export function receiveSyncPush(
  db: Database.Database,
  sourceOrgId: string,
  entries: SyncEntryPacket[],
) {
  const now = new Date().toISOString();
  const results: Array<{ entry_id: string; status: 'PROCESSED' | 'CONFLICT' | 'DUPLICATE'; conflict_id?: string }> = [];

  db.transaction(() => {
    for (const entry of entries) {
      const existing = db
        .prepare(`SELECT inbox_id FROM sync_inbox WHERE idempotency_key = ?`)
        .get(entry.idempotency_key);
      if (existing) {
        results.push({ entry_id: entry.entry_id, status: 'DUPLICATE' });
        continue;
      }

      let inboxStatus: 'PROCESSED' | 'CONFLICT' = 'PROCESSED';
      let conflictId: string | undefined;

      // Conflict detection: if another entry already supersedes the same target.
      if (entry.supersedes) {
        const competing = db
          .prepare(`SELECT entry_id FROM log_entries WHERE supersedes = ? AND entry_id != ?`)
          .get(entry.supersedes, entry.entry_id) as { entry_id: string } | undefined;

        if (competing) {
          inboxStatus = 'CONFLICT';
          conflictId = `conf-${randomUUID()}`;
          db.prepare(
            `INSERT INTO conflict_records (conflict_id, entry_id_a, entry_id_b, field, resolution)
             VALUES (?, ?, ?, ?, 'pending')`,
          ).run(conflictId, competing.entry_id, entry.entry_id, 'supersedes');
        }
      }

      const inboxId = `in-${randomUUID()}`;
      db.prepare(
        `INSERT INTO sync_inbox (inbox_id, idempotency_key, source_org_id, entry_id, status, received_at)
         VALUES (?, ?, ?, ?, ?, ?)`,
      ).run(inboxId, entry.idempotency_key, sourceOrgId, entry.entry_id, inboxStatus, now);

      // Store remote entry payload in replica_store so we preserve both entries without
      // mutating the local node's own hash chain.
      db.prepare(
        `INSERT OR IGNORE INTO replica_store (entry_id, owner_org_id, ciphertext, wrapped_keys_json)
         VALUES (?, ?, ?, ?)`,
      ).run(
        entry.entry_id,
        entry.org_id,
        Buffer.from(entry.payload_json, 'utf8'),
        JSON.stringify({
          type: entry.type,
          patient_id: entry.patient_id,
          supersedes: entry.supersedes,
          status: inboxStatus === 'CONFLICT' ? 'DISPUTED' : 'CONFIRMED',
        }),
      );

      results.push({ entry_id: entry.entry_id, status: inboxStatus, conflict_id: conflictId });
    }
  })();

  return results;
}

export function pullPendingOutbox(db: Database.Database, targetPeerOrgId?: string): SyncEntryPacket[] {
  const rows = targetPeerOrgId
    ? db
        .prepare(
          `SELECT o.outbox_id, o.idempotency_key, l.*, p.payload_json, p.salt_hex
           FROM sync_outbox o
           JOIN log_entries l ON l.entry_id = o.entry_id
           JOIN entry_payloads p ON p.entry_id = l.entry_id
           WHERE o.status = 'PENDING' AND (o.target_peer_org_id IS NULL OR o.target_peer_org_id = ?)
           ORDER BY l.seq ASC`,
        )
        .all(targetPeerOrgId)
    : db
        .prepare(
          `SELECT o.outbox_id, o.idempotency_key, l.*, p.payload_json, p.salt_hex
           FROM sync_outbox o
           JOIN log_entries l ON l.entry_id = o.entry_id
           JOIN entry_payloads p ON p.entry_id = l.entry_id
           WHERE o.status = 'PENDING'
           ORDER BY l.seq ASC`,
        )
        .all();

  return rows as SyncEntryPacket[];
}

export function getSyncStatus(db: Database.Database) {
  const peers = db
    .prepare(`SELECT org_id, status, endpoint_url FROM peer_registry`)
    .all() as Array<{ org_id: string; status: string; endpoint_url: string | null }>;

  const conflicts = (
    db.prepare(`SELECT COUNT(*) AS c FROM conflict_records WHERE resolution = 'pending'`).get() as { c: number }
  ).c;

  const perPeer = peers.map((peer) => {
    const queueDepth = (
      db
        .prepare(
          `SELECT COUNT(*) AS c FROM sync_outbox
           WHERE status = 'PENDING' AND (target_peer_org_id IS NULL OR target_peer_org_id = ?)`,
        )
        .get(peer.org_id) as { c: number }
    ).c;

    const lastSync = db
      .prepare(`SELECT MAX(received_at) AS ts FROM sync_inbox WHERE source_org_id = ?`)
      .get(peer.org_id) as { ts: string | null };

    return {
      org_id: peer.org_id,
      status: peer.status,
      endpoint_url: peer.endpoint_url,
      queue_depth: queueDepth,
      last_sync_at: lastSync?.ts ?? null,
    };
  });

  return {
    peers: perPeer,
    pending_conflicts: conflicts,
  };
}

export function resolveConflict(
  db: Database.Database,
  conflictId: string,
  resolvedBy: string,
  notes?: string,
) {
  const now = new Date().toISOString();
  const res = db
    .prepare(
      `UPDATE conflict_records
       SET resolution = 'resolved', resolved_by = ?, resolved_at = ?, notes = ?
       WHERE conflict_id = ? AND resolution = 'pending'`,
    )
    .run(resolvedBy, now, notes ?? null, conflictId);

  if (res.changes === 0) {
    throw new Error(`Pending conflict not found: ${conflictId}`);
  }
  return { conflict_id: conflictId, resolution: 'resolved', resolved_by: resolvedBy, resolved_at: now };
}

/**
 * HttpPeerTransport — HTTP adapter for PeerTransportPort (Phase 7.3).
 */
export class HttpPeerTransport implements PeerTransportPort {
  constructor(private readonly resolvePeerUrl: (peerId: string) => string | null) {}

  async send(peerId: string, envelope: PeerEnvelope): Promise<void> {
    const baseUrl = this.resolvePeerUrl(peerId);
    if (!baseUrl) {
      throw new Error(`No endpoint_url configured for peer ${peerId}`);
    }
    const res = await fetch(`${baseUrl}/api/v1/sync/push`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({
        source_org_id: peerId,
        entries: [JSON.parse(envelope.ciphertext.toString('utf8'))],
      }),
    });
    if (!res.ok) {
      throw new Error(`Peer ${peerId} sync push failed: HTTP ${res.status}`);
    }
  }

  receive(_handler: (envelope: PeerEnvelope) => void): void {
    // Handled via HTTP POST /api/v1/sync/push route.
  }
}
