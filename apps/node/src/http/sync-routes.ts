/**
 * Node-to-node sync. Peer endpoints need the shared x-peer-token and accept
 * only entries signed by the sending peer; staff endpoints need a session.
 */
import { Router, type Request, type Response } from 'express';
import type { NodeContext } from '../context.js';
import { requirePermission } from '../core/authorize.js';
import { contactPeer, tokenMatches, verifyPacket } from '../core/peers.js';
import { getSyncStatus, pullPendingOutbox, receiveSyncPush, resolveConflict, type SyncEntryPacket } from '../core/sync/index.js';
import { moduleEnabled } from '../modules/admin/index.js';
import { applyPeerEntry } from '../modules/referrals/index.js';
import type { AuthRequest } from './auth.js';
import { sendError } from './errors.js';

export function buildSyncRouter(ctx: NodeContext): Router {
  const router = Router();

  const peerOnly = (req: Request, res: Response): boolean => {
    if (!tokenMatches(ctx.peerToken, req.header('x-peer-token'))) {
      res.status(401).json({ error: 'peer authentication required' });
      return false;
    }
    if (!moduleEnabled(ctx.db, 'network')) {
      res.status(503).json({ error: 'this hospital is isolated' });
      return false;
    }
    return true;
  };

  router.get('/sync/identity', (req, res) => {
    if (!peerOnly(req, res)) return;
    res.json({ org_id: ctx.orgId, name: ctx.orgName, public_key: ctx.keys.signingPubPem });
  });

  router.post('/sync/push', async (req, res) => {
    if (!peerOnly(req, res)) return;
    const { source_org_id, entries } = (req.body ?? {}) as { source_org_id?: string; entries?: SyncEntryPacket[] };
    if (!source_org_id || !Array.isArray(entries)) {
      return res.status(400).json({ error: 'source_org_id and entries[] are required' });
    }
    try {
      await contactPeer(ctx, source_org_id); // pin the sender's key if this is first contact
      if (!entries.every((e) => verifyPacket(ctx.db, source_org_id, e))) {
        return res.status(403).json({ error: 'entry signature or integrity check failed' });
      }
      const results = ctx.db.transaction(() => {
        const received = receiveSyncPush(ctx.db, source_org_id, entries);
        received.forEach((r, i) => {
          if (r.status === 'PROCESSED') applyPeerEntry(ctx.db, ctx.orgId, entries[i]!);
        });
        return received;
      })();
      res.json({ received: results.length, results });
    } catch (e) {
      sendError(res, e);
    }
  });

  router.post('/sync/pull', (req, res) => {
    if (!peerOnly(req, res)) return;
    const { target_peer_org_id } = (req.body ?? {}) as { target_peer_org_id?: string };
    if (!target_peer_org_id) return res.status(400).json({ error: 'target_peer_org_id is required' });
    res.json({ entries: pullPendingOutbox(ctx.db, target_peer_org_id) });
  });

  router.get('/sync/status', (req: AuthRequest, res) => {
    const actor = req.actor;
    if (!actor) return res.status(401).json({ error: 'authentication required' });
    try {
      requirePermission(ctx.db, ctx.keys.signingKeyPem, ctx.orgId, actor, 'read', 'sync_coordination');
      res.json(getSyncStatus(ctx.db));
    } catch (e) {
      sendError(res, e);
    }
  });

  router.post('/sync/conflicts/:id/resolve', (req: AuthRequest, res) => {
    const actor = req.actor;
    if (!actor) return res.status(401).json({ error: 'authentication required' });
    try {
      requirePermission(ctx.db, ctx.keys.signingKeyPem, ctx.orgId, actor, 'resolve', 'sync_coordination');
      res.json(resolveConflict(ctx.db, String(req.params.id), actor.userId, req.body?.notes));
    } catch (e) {
      sendError(res, e);
    }
  });

  return router;
}
