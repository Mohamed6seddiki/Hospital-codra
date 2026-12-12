/**
 * Node context & boot sequence (Section 8.1).
 *
 * Boot order:
 *  1. Load keys (fail fast if missing/world-readable).
 *  2. Open SQLite (WAL, synchronous=FULL, foreign_keys=ON).
 *  3. Verify hash chains (FR-3) — lock read-only on failure.
 *  4. Recover in-flight queues (PROCESSING -> PENDING).
 *  5. Register handlers and peers, seed accounts and reference data.
 */
import { createHmac } from 'node:crypto';
import type Database from 'better-sqlite3';
import { openDb } from './db/client.js';
import { loadOrGenerateKeys, type NodeKeys } from './core/keys.js';
import { verifyChains } from './core/log-store.js';
import { EventBus } from './core/event-bus.js';
import type { AuthOptions } from './core/auth.js';
import { parsePeers, registerPeers, type PeerStatus } from './core/peers.js';
import { seedFixtures } from './seed/fixtures.js';
import { registerLabHandlers } from './modules/lab/index.js';

export interface BootOptions {
  orgId?: string;
  orgName?: string;
  dbPath?: string;
  keysDir?: string;
  /** "org-id=http://host:port,…" */
  peers?: string;
  peerToken?: string;
}

export interface NodeContext {
  db: Database.Database;
  keys: NodeKeys;
  auth: AuthOptions;
  bus: EventBus;
  orgId: string;
  orgName: string;
  peerToken: string;
  peerStatus: Map<string, PeerStatus>;
  readOnly: boolean;
}

/**
 * Run the boot sequence and return the node context. Does NOT start the HTTP
 * server (call {@link startServer} for that).
 */
export async function boot(options: BootOptions = {}): Promise<NodeContext> {
  const orgId = options.orgId ?? process.env.ORG_ID ?? 'org-hospital-a';
  const orgName = options.orgName ?? process.env.ORG_NAME ?? 'Hospital A';
  const peerToken = options.peerToken ?? process.env.PEER_TOKEN ?? '';

  const keys = loadOrGenerateKeys(options.keysDir);
  const db = openDb({ path: options.dbPath });

  const { local, share } = verifyChains(db, keys.signingPubPem);
  const readOnly = !local.verified || !share.verified;
  if (readOnly) {
    console.error(
      `[boot] CHAIN VERIFICATION FAILED — node locked read-only. ` +
        `local=${local.brokenSeq ? `broken@seq ${local.brokenSeq}` : 'ok'} ` +
        `share=${share.brokenSeq ? `broken@seq ${share.brokenSeq}` : 'ok'}`,
    );
  } else {
    console.log(`[boot] chains verified (local=${local.totalEntries}, share=${share.totalEntries})`);
  }

  const bus = new EventBus(db);
  const recovered = bus.recoverInFlight();
  if (recovered > 0) console.log(`[boot] recovered ${recovered} in-flight events`);
  registerLabHandlers({ db, signingKeyPem: keys.signingKeyPem, orgId, bus, enabled: true }, bus);

  registerPeers(db, parsePeers(options.peers ?? process.env.PEERS));

  const seed = await seedFixtures(db);
  console.log(`[boot] ready (${Object.keys(seed.users).length} new accounts, org=${orgId})`);

  // Derived from the node key, so a restart does not sign every user out.
  const auth: AuthOptions = { sessionSecret: createHmac('sha256', keys.signingKeyPem).update('session').digest() };

  return { db, keys, auth, bus, orgId, orgName, peerToken, peerStatus: new Map(), readOnly };
}
