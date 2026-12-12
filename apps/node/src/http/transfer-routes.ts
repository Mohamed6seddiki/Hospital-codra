/**
 * Inter-Hospital Transfer HTTP routes (Phase 7.2).
 */
import { Router } from 'express';
import type { NodeContext } from '../context.js';
import {
  acceptTransfer,
  arriveTransfer,
  createTransfer,
  departTransfer,
  rejectTransfer,
  type TransferDeps,
} from '../modules/transfer/index.js';
import type { AuthRequest } from './auth.js';
import { sendError } from './errors.js';

export function buildTransferRouter(ctx: NodeContext): Router {
  const router = Router();
  const deps: TransferDeps = {
    db: ctx.db,
    signingKeyPem: ctx.keys.signingKeyPem,
    orgId: ctx.orgId,
  };

  router.post('/transfers', (req: AuthRequest, res) => {
    const actor = req.actor;
    if (!actor) return res.status(401).json({ error: 'authentication required' });
    try {
      res.status(201).json(createTransfer(deps, actor, req.body ?? {}));
    } catch (e) {
      sendError(res, e);
    }
  });

  router.post('/transfers/:id/accept', (req: AuthRequest, res) => {
    const actor = req.actor;
    if (!actor) return res.status(401).json({ error: 'authentication required' });
    try {
      res.json(acceptTransfer(deps, actor, String(req.params.id), req.body ?? {}));
    } catch (e) {
      sendError(res, e);
    }
  });

  router.post('/transfers/:id/reject', (req: AuthRequest, res) => {
    const actor = req.actor;
    if (!actor) return res.status(401).json({ error: 'authentication required' });
    try {
      res.json(rejectTransfer(deps, actor, String(req.params.id), req.body ?? {}));
    } catch (e) {
      sendError(res, e);
    }
  });

  router.post('/transfers/:id/depart', (req: AuthRequest, res) => {
    const actor = req.actor;
    if (!actor) return res.status(401).json({ error: 'authentication required' });
    try {
      res.json(departTransfer(deps, actor, String(req.params.id)));
    } catch (e) {
      sendError(res, e);
    }
  });

  router.post('/transfers/:id/arrive', (req: AuthRequest, res) => {
    const actor = req.actor;
    if (!actor) return res.status(401).json({ error: 'authentication required' });
    try {
      res.json(arriveTransfer(deps, actor, String(req.params.id)));
    } catch (e) {
      sendError(res, e);
    }
  });

  return router;
}
