/**
 * Admin routes: module toggle, audit log, break-glass queue, backup.
 */
import { Router } from 'express';
import type { NodeContext } from '../context.js';
import { toggleModule, getModuleFlags, getAuditLog, getBreakGlassQueue, type AdminDeps } from '../modules/admin/index.js';
import { createEncryptedBackup } from '../core/backup.js';
import { authorize } from '../core/authorize.js';
import type { AuthRequest } from './auth.js';
import { sendError } from './errors.js';

export function buildAdminRouter(ctx: NodeContext): Router {
  const router = Router();
  const deps: AdminDeps = {
    db: ctx.db,
    signingKeyPem: ctx.keys.signingKeyPem,
    orgId: ctx.orgId,
  };

  // Toggle a module (FR-13).
  router.post('/admin/modules/:name/toggle', (req: AuthRequest, res) => {
    const actor = req.actor;
    if (!actor) return res.status(401).json({ error: 'authentication required' });
    try {
      const enabled = req.body?.enabled !== false;
      const r = toggleModule(deps, actor, req.params.name!, enabled);
      res.json(r);
    } catch (e) {
      sendError(res, e);
    }
  });

  // Get module flags.
  router.get('/admin/modules', (req: AuthRequest, res) => {
    const actor = req.actor;
    if (!actor) return res.status(401).json({ error: 'authentication required' });
    if (actor.role !== 'hospital_admin') return res.status(403).json({ error: 'forbidden' });
    res.json(getModuleFlags(ctx.db));
  });

  // Audit log.
  router.get('/admin/audit', (req: AuthRequest, res) => {
    const actor = req.actor;
    if (!actor) return res.status(401).json({ error: 'authentication required' });
    try {
      const limit = Number(req.query.limit ?? 50);
      const entries = getAuditLog(deps, actor, limit);
      res.json({ entries });
    } catch (e) {
      sendError(res, e);
    }
  });

  // Break-glass review queue.
  router.get('/admin/break-glass', (req: AuthRequest, res) => {
    const actor = req.actor;
    if (!actor) return res.status(401).json({ error: 'authentication required' });
    try {
      const entries = getBreakGlassQueue(deps, actor);
      res.json({ entries });
    } catch (e) {
      sendError(res, e);
    }
  });

  // Create encrypted backup.
  router.post('/admin/backup', async (req: AuthRequest, res) => {
    const actor = req.actor;
    if (!actor) return res.status(401).json({ error: 'authentication required' });
    const { passphrase } = req.body ?? {};
    if (typeof passphrase !== 'string' || passphrase.length < 8) return res.status(400).json({ error: 'passphrase of at least 8 characters required' });
    const decision = authorize(ctx.db, ctx.keys.signingKeyPem, ctx.orgId, actor, 'backup', 'local_audit_break_glass');
    if (!decision.allowed) return res.status(403).json({ error: 'forbidden' });
    try {
      // The destination is server configuration, never client input.
      const result = createEncryptedBackup(ctx.db, passphrase, process.env.BACKUP_DIR ?? './backups');
      res.json(result);
    } catch (e) {
      sendError(res, e);
    }
  });

  return router;
}
