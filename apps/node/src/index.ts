/**
 * Resilient Hospital Node — entry point.
 *
 * Composes the Express app from the booted context and the route modules,
 * then starts the server. All business logic lives in `modules/`; all HTTP
 * wiring lives in `http/`; this file only composes them.
 */
import express from 'express';
import type { Express } from 'express';
import swaggerUi from 'swagger-ui-express';
import { pathToFileURL } from 'node:url';
import { closeDb } from './db/client.js';
import { boot, type NodeContext } from './context.js';
import { authMiddleware, buildAuthRouter } from './http/auth.js';
import { buildSystemRouter } from './http/system-routes.js';
import { buildAdmissionRouter } from './http/admission-routes.js';
import { buildLabRouter } from './http/lab-routes.js';
import { buildPharmacyRouter } from './http/pharmacy-routes.js';
import { buildRadiologyRouter } from './http/radiology-routes.js';
import { buildSurgeryRouter } from './http/surgery-routes.js';
import { buildEmergencyRouter } from './http/emergency-routes.js';
import { buildAdminRouter } from './http/admin-routes.js';
import { buildWarehouseRouter } from './http/warehouse-routes.js';
import { buildTransferRouter } from './http/transfer-routes.js';
import { buildSyncRouter } from './http/sync-routes.js';
import { buildClinicalRouter } from './http/clinical-routes.js';
import { buildNotificationsRouter } from './http/notifications-routes.js';
import { buildViewsRouter } from './http/views-routes.js';
import { respondToReferral } from './modules/referrals/index.js';
import { syncTick } from './core/peers.js';
import { sendError } from './http/errors.js';
import type { AuthRequest } from './http/auth.js';
import openapiSpec from './http/openapi-spec.js';

export { boot, type NodeContext, type BootOptions } from './context.js';

/**
 * Build the Express app from a booted context.
 */
export function buildApp(ctx: NodeContext): Express {
  const app = express();
  app.use(express.json());

  // Swagger UI (public, no auth).
  app.use('/api/docs', swaggerUi.serve, swaggerUi.setup(openapiSpec));

  // Auth middleware (attaches req.actor).
  app.use('/api/v1', authMiddleware(ctx.auth));

  // A node whose log failed verification accepts no changes.
  app.use('/api/v1', (req, res, next) => {
    if (ctx.readOnly && req.method !== 'GET' && req.path !== '/auth/login') {
      return res.status(423).json({ error: 'node is read-only: log verification failed' });
    }
    next();
  });

  // Routers. Views come first so /patients/find is not read as /patients/:id.
  app.use('/api/v1', buildViewsRouter(ctx));
  app.post('/api/v1/referrals/:id/respond', (req: AuthRequest, res) => {
    const actor = req.actor;
    if (!actor) return res.status(401).json({ error: 'authentication required' });
    try {
      res.json(respondToReferral({ db: ctx.db, signingKeyPem: ctx.keys.signingKeyPem, orgId: ctx.orgId }, actor, String(req.params.id), req.body ?? {}));
    } catch (e) {
      sendError(res, e);
    }
  });
  app.use('/api/v1', buildAuthRouter(ctx.db, ctx.auth));
  app.use('/api/v1', buildSystemRouter(ctx));
  app.use('/api/v1', buildAdmissionRouter(ctx));
  app.use('/api/v1', buildLabRouter(ctx));
  app.use('/api/v1', buildPharmacyRouter(ctx));
  app.use('/api/v1', buildRadiologyRouter(ctx));
  app.use('/api/v1', buildSurgeryRouter(ctx));
  app.use('/api/v1', buildEmergencyRouter(ctx));
  app.use('/api/v1', buildAdminRouter(ctx));
  app.use('/api/v1', buildWarehouseRouter(ctx));
  app.use('/api/v1', buildTransferRouter(ctx));
  app.use('/api/v1', buildSyncRouter(ctx));
  app.use('/api/v1', buildClinicalRouter(ctx));
  app.use('/api/v1', buildNotificationsRouter(ctx));

  return app;
}

/**
 * Start the HTTP server. Returns the http server and a stop function.
 */
export function startServer(ctx: NodeContext, port = Number(process.env.PORT ?? 3000)) {
  const app = buildApp(ctx);
  const server = app.listen(port, () => {
    console.log(`[hospital-node] listening on :${port} (org=${ctx.orgId})`);
  });
  ctx.bus.start();
  // Deliver queued entries to peers; rounds never overlap.
  let syncing = false;
  const timer = setInterval(() => {
    if (syncing) return;
    syncing = true;
    void syncTick(ctx)
      .catch((err) => console.error('[sync]', (err as Error).message))
      .finally(() => { syncing = false; });
  }, Number(process.env.SYNC_INTERVAL_MS ?? 3000));
  timer.unref();
  return {
    server,
    stop: () => {
      clearInterval(timer);
      ctx.bus.stop();
      server.close();
      closeDb(ctx.db);
    },
  };
}

// Run directly (dev / docker).
if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  void boot()
    .then((ctx) => startServer(ctx))
    .catch((err) => {
      console.error('[boot] fatal:', err);
      process.exit(1);
    });
}
