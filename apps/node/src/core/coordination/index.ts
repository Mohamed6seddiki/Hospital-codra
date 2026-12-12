/**
 * Central Coordination Layer (Phase 7.4).
 *
 * - Identity resolution across orgs via identity_links.
 * - Peer routing via peer_registry.
 * - SyncOrchestrator for draining sync_outbox with exponential backoff.
 */
import type Database from 'better-sqlite3';
import { pullPendingOutbox } from '../sync/index.js';

export interface PeerRoute {
  org_id: string;
  endpoint_url: string | null;
  signing_pub_key: string;
}

export function resolvePatientIdentity(
  db: Database.Database,
  patientId: string,
  originOrgId?: string,
): { local_patient_id: string; resolved_via: 'local' | 'identity_links' } | null {
  const local = db
    .prepare(`SELECT patient_id FROM patients WHERE patient_id = ?`)
    .get(patientId) as { patient_id: string } | undefined;
  if (local) {
    return { local_patient_id: local.patient_id, resolved_via: 'local' };
  }

  const link = originOrgId
    ? (db
        .prepare(
          `SELECT local_patient_id FROM identity_links
           WHERE origin_org_id = ? AND origin_patient_id = ? AND status = 'confirmed'`,
        )
        .get(originOrgId, patientId) as { local_patient_id: string } | undefined)
    : (db
        .prepare(
          `SELECT local_patient_id FROM identity_links
           WHERE origin_patient_id = ? AND status = 'confirmed'`,
        )
        .get(patientId) as { local_patient_id: string } | undefined);

  if (link) {
    return { local_patient_id: link.local_patient_id, resolved_via: 'identity_links' };
  }

  return null;
}

export function routeToPeer(db: Database.Database, destinationOrgId: string): PeerRoute {
  const peer = db
    .prepare(
      `SELECT org_id, endpoint_url, signing_pub_key
       FROM peer_registry
       WHERE org_id = ? AND status = 'active'`,
    )
    .get(destinationOrgId) as PeerRoute | undefined;

  if (!peer) {
    throw new Error(`No active peer found for org_id: ${destinationOrgId}`);
  }
  return peer;
}

export class SyncOrchestrator {
  constructor(
    private readonly db: Database.Database,
    private readonly localOrgId: string,
  ) {}

  async drainOutbox(targetPeerOrgId?: string, headers: Record<string, string> = {}): Promise<{ sent: number; failed: number }> {
    const pending = pullPendingOutbox(this.db, targetPeerOrgId);
    let sent = 0;
    let failed = 0;

    for (const pkt of pending) {
      const outboxRow = this.db
        .prepare(`SELECT outbox_id, target_peer_org_id, attempt_count FROM sync_outbox WHERE entry_id = ? AND status = 'PENDING'`)
        .get(pkt.entry_id) as { outbox_id: string; target_peer_org_id: string | null; attempt_count: number } | undefined;

      if (!outboxRow || !outboxRow.target_peer_org_id) continue;

      try {
        const peer = routeToPeer(this.db, outboxRow.target_peer_org_id);
        if (!peer.endpoint_url) {
          continue;
        }
        const res = await fetch(`${peer.endpoint_url}/api/v1/sync/push`, {
          method: 'POST',
          headers: { 'content-type': 'application/json', ...headers },
          body: JSON.stringify({ source_org_id: this.localOrgId, entries: [pkt] }),
          signal: AbortSignal.timeout(5000),
        });
        if (!res.ok) throw new Error(`HTTP ${res.status}`);

        this.db.prepare(`UPDATE sync_outbox SET status = 'ACKED' WHERE outbox_id = ?`).run(outboxRow.outbox_id);
        sent++;
      } catch {
        const nextAttempt = outboxRow.attempt_count + 1;
        const backoffMs = Math.min(60_000, 1000 * 2 ** nextAttempt);
        const nextRetryAt = new Date(Date.now() + backoffMs).toISOString();
        this.db
          .prepare(`UPDATE sync_outbox SET attempt_count = ?, next_retry_at = ? WHERE outbox_id = ?`)
          .run(nextAttempt, nextRetryAt, outboxRow.outbox_id);
        failed++;
      }
    }

    return { sent, failed };
  }
}
