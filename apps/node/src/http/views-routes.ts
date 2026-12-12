/** Read endpoints used by the staff UI. */
import { Router } from 'express';
import { PERMISSION_MATRIX, isPermitted, type Resource } from '@hospital/shared';
import type { NodeContext } from '../context.js';
import { authorize, checkRead, type Actor } from '../core/authorize.js';
import { fingerprint } from '../core/peers.js';
import { getWarehouseStock } from '../modules/warehouse/index.js';
import { moduleEnabled } from '../modules/admin/index.js';
import * as views from '../modules/views/index.js';
import type { AuthRequest } from './auth.js';
import { sendError } from './errors.js';

export function buildViewsRouter(ctx: NodeContext): Router {
  const router = Router();
  const { db, orgId } = ctx;
  const pem = ctx.keys.signingKeyPem;

  /** GET handler: authenticated, optionally limited to readers of a resource. */
  const get = (path: string, resource: Resource | null, handler: (actor: Actor, req: AuthRequest) => unknown) => {
    router.get(path, (req: AuthRequest, res) => {
      const actor = req.actor;
      if (!actor) return res.status(401).json({ error: 'authentication required' });
      try {
        if (resource) checkRead(db, pem, orgId, actor, resource);
        res.json(handler(actor, req));
      } catch (e) {
        sendError(res, e);
      }
    });
  };

  get('/me', null, (actor) => {
    const permissions: string[] = [];
    for (const [resource, actions] of Object.entries(PERMISSION_MATRIX)) {
      for (const [action, roles] of Object.entries(actions)) {
        if (roles.includes(actor.role)) permissions.push(`${resource}:${action}`);
      }
    }
    const user = db.prepare('SELECT display_name FROM users WHERE user_id = ?').get(actor.userId) as { display_name: string | null } | undefined;
    return {
      user_id: actor.userId,
      username: actor.username,
      name: user?.display_name ?? actor.username,
      role: actor.role,
      department: actor.department,
      permissions,
      org: { id: orgId, name: ctx.orgName },
    };
  });

  get('/queue', null, (actor) => ({ items: views.workQueue(db, actor) }));

  get('/patients/find', 'patient_demographics', (_a, req) => ({ patients: views.findPatients(db, String(req.query.q ?? '')) }));
  get('/patients/options', 'patient_demographics', (_a, req) =>
    views.patientOptions(db, { q: String(req.query.q ?? ''), id: String(req.query.id ?? '') }));

  router.get('/patients/:id/record', (req: AuthRequest, res) => {
    const actor = req.actor;
    if (!actor) return res.status(401).json({ error: 'authentication required' });
    const id = String(req.params.id);
    // Opening a file is always audited, allowed or not.
    const decision = authorize(db, pem, orgId, actor, 'read', 'patient_demographics', { patientId: id });
    if (!decision.allowed) return res.status(403).json({ error: 'forbidden' });
    const patient = views.patientSummary(db, id);
    if (!patient) return res.status(404).json({ error: 'patient not found' });
    res.json({ patient, entries: views.patientTimeline(db, actor, id) });
  });

  get('/beds/board', 'admission_encounter_bed', () => views.bedBoard(db));
  get('/lab/worklist', 'lab_order', () => ({ orders: views.labWorklist(db) }));
  get('/pharmacy/requests', 'medication_request', () => ({ requests: views.medicationRequests(db) }));
  get('/pharmacy/catalog', 'medication_request', () => ({ items: views.medicationCatalog(db) }));
  get('/pharmacy/stock', 'warehouse_inventory', (actor) => ({
    items: getWarehouseStock({ db, signingKeyPem: pem, orgId }, actor).filter((i) => i.category === 'medication'),
  }));
  get('/radiology/list', 'radiology_surgery_report', () => ({ orders: views.imagingList(db) }));
  get('/surgery/list', 'radiology_surgery_report', () => ({ procedures: views.surgeryList(db) }));
  get('/emergency/list', 'admission_encounter_bed', () => ({ patients: views.emergencyList(db) }));
  get('/identity-links', 'identity_links', () => ({ links: views.identityLinks(db) }));
  get('/referrals', 'referral_packet', () => ({ referrals: views.referralList(db) }));

  // Status of this node and its peers: every signed-in role sees it.
  get('/network', null, (actor) => {
    const peers = (db.prepare("SELECT org_id, signing_pub_key FROM peer_registry WHERE status = 'active'").all() as Array<{ org_id: string; signing_pub_key: string }>).map((p) => ({
      org_id: p.org_id,
      name: views.peerName(db, p.org_id),
      reachable: ctx.peerStatus.get(p.org_id)?.reachable ?? false,
      last_seen: ctx.peerStatus.get(p.org_id)?.lastSeen ?? null,
      fingerprint: p.signing_pub_key ? fingerprint(p.signing_pub_key) : null,
    }));
    const outbox = db.prepare(
      `SELECT o.outbox_id, o.status, o.attempt_count AS attempts, o.target_peer_org_id AS target, l.type, l.created_at
       FROM sync_outbox o JOIN log_entries l ON l.entry_id = o.entry_id ORDER BY l.created_at DESC LIMIT 100`,
    ).all() as Array<{ outbox_id: string; status: string; attempts: number; target: string | null; type: string; created_at: string }>;
    const conflicts = db.prepare("SELECT conflict_id, field, entry_id_a, entry_id_b FROM conflict_records WHERE resolution = 'pending'").all();
    const seesSync = isPermitted(actor.role, 'read', 'sync_coordination');
    return {
      org: { id: orgId, name: ctx.orgName, fingerprint: fingerprint(ctx.keys.signingPubPem) },
      isolated: !moduleEnabled(db, 'network'),
      lab_enabled: moduleEnabled(db, 'lab'),
      queued: outbox.filter((o) => o.status === 'PENDING').length,
      read_only: ctx.readOnly,
      peers,
      outbox: seesSync ? outbox.map((o) => ({ ...o, target_name: o.target ? views.peerName(db, o.target) : null })) : [],
      conflicts: seesSync ? conflicts : [],
    };
  });

  get('/catalogs', null, () => ({
    labTests: db.prepare('SELECT test_code, name, unit, default_priority FROM lab_tests ORDER BY name').all(),
    exams: db.prepare('SELECT exam_code, name FROM exams ORDER BY name').all(),
    wards: db.prepare('SELECT ward_id, name FROM wards ORDER BY name').all(),
  }));

  get('/staff', 'admission_encounter_bed', () => ({
    physicians: db.prepare("SELECT user_id, coalesce(display_name, username) AS name, department FROM users WHERE role = 'physician' ORDER BY name").all(),
  }));

  get('/users', 'local_audit_break_glass', () => ({
    users: db.prepare('SELECT username, coalesce(display_name, username) AS name, role, department FROM users ORDER BY username').all(),
  }));

  return router;
}
