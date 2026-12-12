/**
 * Notifications HTTP routes (Phase 7.6).
 */
import { Router } from 'express';
import type { NodeContext } from '../context.js';
import { acknowledgeNotification, listNotifications } from '../modules/notifications/index.js';
import type { AuthRequest } from './auth.js';
import { sendError } from './errors.js';

export function buildNotificationsRouter(ctx: NodeContext): Router {
  const router = Router();

  router.get('/notifications', (req: AuthRequest, res) => {
    const actor = req.actor;
    if (!actor) return res.status(401).json({ error: 'authentication required' });
    try {
      const unreadOnly = req.query.unread === 'true';
      res.json({ notifications: listNotifications(ctx.db, actor, unreadOnly) });
    } catch (e) {
      sendError(res, e);
    }
  });

  router.post('/notifications/:id/acknowledge', (req: AuthRequest, res) => {
    const actor = req.actor;
    if (!actor) return res.status(401).json({ error: 'authentication required' });
    try {
      res.json(acknowledgeNotification(ctx.db, actor, String(req.params.id)));
    } catch (e) {
      sendError(res, e);
    }
  });

  return router;
}
