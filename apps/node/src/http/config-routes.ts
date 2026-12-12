/**
 * Config routes: reference data & catalogs (Phase 3).
 *
 * All endpoints are read-only and require authentication.
 */
import { Router } from 'express';
import type { NodeContext } from '../context.js';
import type { AuthRequest } from './auth.js';

export function buildConfigRouter(ctx: NodeContext): Router {
  const router = Router();

  // Lab tests + exams + workflow steps.
  router.get('/config/catalogs', (req: AuthRequest, res) => {
    const actor = req.actor;
    if (!actor) return res.status(401).json({ error: 'authentication required' });

    const labTests = ctx.db.prepare('SELECT * FROM lab_tests ORDER BY test_code').all();
    const exams = ctx.db.prepare('SELECT * FROM exams ORDER BY exam_code').all();
    const steps = ctx.db.prepare('SELECT * FROM workflow_steps ORDER BY workflow, step_index').all();

    // Group workflow steps by workflow.
    const workflowSteps: Record<string, string[]> = {};
    for (const row of steps as Array<{ workflow: string; step_index: number; label: string }>) {
      if (!workflowSteps[row.workflow]) workflowSteps[row.workflow] = [];
      workflowSteps[row.workflow]![row.step_index] = row.label;
    }

    res.json({ labTests, exams, workflowSteps });
  });

  // Wards + beds.
  router.get('/config/wards', (req: AuthRequest, res) => {
    const actor = req.actor;
    if (!actor) return res.status(401).json({ error: 'authentication required' });

    const wards = ctx.db.prepare('SELECT * FROM wards ORDER BY name').all();
    const beds = ctx.db.prepare('SELECT * FROM beds ORDER BY bed_id').all();

    res.json({ wards, beds });
  });

  // Triage levels.
  router.get('/config/triage', (req: AuthRequest, res) => {
    const actor = req.actor;
    if (!actor) return res.status(401).json({ error: 'authentication required' });

    const levels = ctx.db.prepare('SELECT * FROM triage_levels ORDER BY level').all();
    res.json({ levels });
  });

  // Emergency services.
  router.get('/config/services', (req: AuthRequest, res) => {
    const actor = req.actor;
    if (!actor) return res.status(401).json({ error: 'authentication required' });

    const services = ctx.db.prepare('SELECT * FROM services ORDER BY name').all();
    res.json({ services });
  });

  // Org config (hospital name, quorum, peers).
  router.get('/config/org', (req: AuthRequest, res) => {
    const actor = req.actor;
    if (!actor) return res.status(401).json({ error: 'authentication required' });

    const rows = ctx.db.prepare('SELECT key, value_json FROM org_config').all() as Array<{
      key: string;
      value_json: string;
    }>;
    const org: Record<string, unknown> = {};
    for (const row of rows) {
      org[row.key] = JSON.parse(row.value_json);
    }
    res.json(org);
  });

  // Pairing code & fingerprint.
  router.get('/config/pairing', (req: AuthRequest, res) => {
    const actor = req.actor;
    if (!actor) return res.status(401).json({ error: 'authentication required' });

    const row = ctx.db.prepare('SELECT code, fingerprint, created_at FROM pairing').get() as
      | { code: string; fingerprint: string; created_at: string }
      | undefined;
    if (!row) return res.status(404).json({ error: 'pairing not configured' });

    res.json(row);
  });

  // Users list (admin-only).
  router.get('/users', (req: AuthRequest, res) => {
    const actor = req.actor;
    if (!actor) return res.status(401).json({ error: 'authentication required' });
    if (actor.role !== 'hospital_admin') {
      return res.status(403).json({ error: 'admin role required' });
    }

    const users = ctx.db
      .prepare('SELECT user_id, username, role, department FROM users ORDER BY username')
      .all();
    res.json({ users });
  });

  return router;
}
