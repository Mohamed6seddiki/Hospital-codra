/**
 * Clinical Records HTTP routes (Phase 7.5).
 */
import { Router } from 'express';
import type { NodeContext } from '../context.js';
import {
  createClinicalNote,
  correctClinicalNote,
  recordDiagnosis,
  recordObservation,
  type ClinicalDeps,
} from '../modules/clinical/index.js';
import type { AuthRequest } from './auth.js';
import { sendError } from './errors.js';

export function buildClinicalRouter(ctx: NodeContext): Router {
  const router = Router();
  const deps: ClinicalDeps = {
    db: ctx.db,
    signingKeyPem: ctx.keys.signingKeyPem,
    orgId: ctx.orgId,
  };

  router.post('/clinical/notes', (req: AuthRequest, res) => {
    const actor = req.actor;
    if (!actor) return res.status(401).json({ error: 'authentication required' });
    try {
      res.status(201).json(createClinicalNote(deps, actor, req.body ?? {}));
    } catch (e) {
      sendError(res, e);
    }
  });

  router.post('/clinical/notes/:id/correct', (req: AuthRequest, res) => {
    const actor = req.actor;
    if (!actor) return res.status(401).json({ error: 'authentication required' });
    try {
      res.json(correctClinicalNote(deps, actor, String(req.params.id), req.body ?? {}));
    } catch (e) {
      sendError(res, e);
    }
  });

  router.post('/clinical/observations', (req: AuthRequest, res) => {
    const actor = req.actor;
    if (!actor) return res.status(401).json({ error: 'authentication required' });
    try {
      res.status(201).json(recordObservation(deps, actor, req.body ?? {}));
    } catch (e) {
      sendError(res, e);
    }
  });

  router.post('/clinical/diagnoses', (req: AuthRequest, res) => {
    const actor = req.actor;
    if (!actor) return res.status(401).json({ error: 'authentication required' });
    try {
      res.status(201).json(recordDiagnosis(deps, actor, req.body ?? {}));
    } catch (e) {
      sendError(res, e);
    }
  });

  return router;
}
