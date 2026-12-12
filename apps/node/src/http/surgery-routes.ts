/**
 * Surgery routes: schedules, OR readiness, post-op handover.
 */
import { Router } from 'express';
import type { NodeContext } from '../context.js';
import { scheduleProcedure, markOrReady, postOpHandover, type SurgeryDeps } from '../modules/surgery/index.js';
import type { AuthRequest } from './auth.js';
import { sendError } from './errors.js';

export function buildSurgeryRouter(ctx: NodeContext): Router {
  const router = Router();
  const deps: SurgeryDeps = {
    db: ctx.db,
    signingKeyPem: ctx.keys.signingKeyPem,
    orgId: ctx.orgId,
    bus: ctx.bus,
    enabled: true,
  };

  // Schedule a surgical procedure.
  router.post('/surgery/schedules', (req: AuthRequest, res) => {
    const actor = req.actor;
    if (!actor) return res.status(401).json({ error: 'authentication required' });
    try {
      const r = scheduleProcedure(deps, actor, req.body ?? {});
      res.status(201).json(r);
    } catch (e) {
      sendError(res, e);
    }
  });

  // Mark OR readiness.
  router.post('/surgery/:id/ready', (req: AuthRequest, res) => {
    const actor = req.actor;
    if (!actor) return res.status(401).json({ error: 'authentication required' });
    try {
      markOrReady(deps, actor, req.params.id!, req.body?.checklist ?? {});
      res.json({ ok: true });
    } catch (e) {
      sendError(res, e);
    }
  });

  // Post-op handover.
  router.post('/surgery/handover', (req: AuthRequest, res) => {
    const actor = req.actor;
    if (!actor) return res.status(401).json({ error: 'authentication required' });
    try {
      const r = postOpHandover(deps, actor, req.body ?? {});
      res.status(201).json(r);
    } catch (e) {
      sendError(res, e);
    }
  });

  return router;
}
