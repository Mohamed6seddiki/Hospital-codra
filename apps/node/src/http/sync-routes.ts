/**
 * Multi-Node Sync HTTP routes (Phase 7.3).
 */
import { Router } from 'express';
import type { NodeContext } from '../context.js';
import {
  getSyncStatus,
  pullPendingOutbox,
  receiveSyncPush,
  resolveConflict,
  type SyncEntryPacket,
} from '../core/sync/index.js';
import type { AuthRequest } from './auth.js';

export function buildSyncRouter(ctx: NodeContext): Router {
  const router = Router();

  router.post('/sync/push', (req, res) => {
    const { source_org_id, entries } = (req.body ?? {}) as {
      source_org_id?: string;
      entries?: SyncEntryPacket[];
    };
    if (!source_org_id || !Array.isArray(entries)) {
      return res.status(400).json({ error: 'source_org_id and entries[] are required' });
    }
    try {
      const results = receiveSyncPush(ctx.db, source_org_id, entries);
      res.json({ received: results.length, results });
    } catch (e) {
      res.status(400).json({ error: (e as Error).message });
    }
  });

  router.post('/sync/pull', (req, res) => {
    const { target_peer_org_id } = (req.body ?? {}) as { target_peer_org_id?: string };
    try {
      const entries = pullPendingOutbox(ctx.db, target_peer_org_id);
      res.json({ entries });
    } catch (e) {
      res.status(400).json({ error: (e as Error).message });
    }
  });

  router.get('/sync/status', (_req, res) => {
    res.json(getSyncStatus(ctx.db));
  });

  router.post('/sync/conflicts/:id/resolve', (req: AuthRequest, res) => {
    const actor = req.actor;
    if (!actor) return res.status(401).json({ error: 'authentication required' });
    try {
      const result = resolveConflict(ctx.db, String(req.params.id), actor.userId, req.body?.notes);
      res.json(result);
    } catch (e) {
      res.status(404).json({ error: (e as Error).message });
    }
  });

  return router;
}
