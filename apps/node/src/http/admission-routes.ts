/**
 * Admission routes: patients, search, identity-links, encounters, beds,
 * referrals, and transfer summary.
 */
import { Router } from 'express';
import type { NodeContext } from '../context.js';
import { authorize } from '../core/authorize.js';
import {
  registerPatient,
  searchPatients,
  resolveIdentityLink,
  admitPatient,
  updateBed,
  movePatient,
  dischargePatient,
  createReferral,
  buildPrintableTransferSummary,
  type AdmissionDeps,
} from '../modules/admission/index.js';
import type { AuthRequest } from './auth.js';
import { sendError } from './errors.js';

export function buildAdmissionRouter(ctx: NodeContext): Router {
  const router = Router();
  const admission: AdmissionDeps = {
    db: ctx.db,
    signingKeyPem: ctx.keys.signingKeyPem,
    signingPubPem: ctx.keys.signingPubPem,
    orgId: ctx.orgId,
    bus: ctx.bus,
    patientLocalSaltHex: ctx.keys.patientLocalSaltHex,
  };

  // --- Patients ---
  // Register a patient (FR-1).
  router.post('/patients', (req: AuthRequest, res) => {
    const actor = req.actor;
    if (!actor) return res.status(401).json({ error: 'authentication required' });
    try {
      const r = registerPatient(admission, actor, req.body ?? {});
      res.status(201).json(r);
    } catch (e) {
      sendError(res, e);
    }
  });

  // Search patients (FR-2).
  router.get('/patients/search', (req: AuthRequest, res) => {
    const actor = req.actor;
    if (!actor) return res.status(401).json({ error: 'authentication required' });
    const { name, national_id } = req.query as { name?: string; national_id?: string };
    if (!name && !national_id) return res.status(400).json({ error: 'name or national_id required' });
    const decision = authorize(ctx.db, ctx.keys.signingKeyPem, ctx.orgId, actor, 'read', 'patient_demographics');
    if (!decision.allowed) return res.status(403).json({ error: 'forbidden', reason: decision.reason });
    res.json(searchPatients(admission, actor, { mrn: name ?? undefined, patient_key: national_id ?? undefined }));
  });

  // Authenticated read of a patient (audited). Declared after /patients/search.
  router.get('/patients/:id', (req: AuthRequest, res) => {
    const actor = req.actor;
    if (!actor) return res.status(401).json({ error: 'authentication required' });
    const decision = authorize(ctx.db, ctx.keys.signingKeyPem, ctx.orgId, actor, 'read', 'patient_demographics', {
      patientId: req.params.id,
    });
    if (!decision.allowed) return res.status(403).json({ error: 'forbidden', reason: decision.reason });
    const patient = ctx.db.prepare('SELECT * FROM patients WHERE patient_id = ?').get(req.params.id);
    if (!patient) return res.status(404).json({ error: 'not found' });
    res.json(patient);
  });

  // --- Identity links ---
  // Resolve an identity link (FR-3).
  router.post('/identity-links/:id/resolve', (req: AuthRequest, res) => {
    const actor = req.actor;
    if (!actor) return res.status(401).json({ error: 'authentication required' });
    try {
      const { resolution, note } = req.body ?? {};
      if (resolution !== 'confirmed' && resolution !== 'disputed') {
        return res.status(400).json({ error: "resolution must be 'confirmed' or 'disputed'" });
      }
      resolveIdentityLink(admission, actor, req.params.id!, resolution, note);
      res.json({ ok: true });
    } catch (e) {
      sendError(res, e);
    }
  });

  // --- Encounters ---
  // Admit a patient (FR-4).
  router.post('/encounters', (req: AuthRequest, res) => {
    const actor = req.actor;
    if (!actor) return res.status(401).json({ error: 'authentication required' });
    try {
      const r = admitPatient(admission, actor, req.body ?? {});
      res.status(201).json(r);
    } catch (e) {
      sendError(res, e);
    }
  });

  // --- Beds ---
  // Update a bed (FR-5).
  router.patch('/beds/:id', (req: AuthRequest, res) => {
    const actor = req.actor;
    if (!actor) return res.status(401).json({ error: 'authentication required' });
    try {
      const bed = ctx.db.prepare('SELECT status FROM beds WHERE bed_id = ?').get(req.params.id) as { status: string } | undefined;
      // Occupied beds are only freed by move or discharge, so no admission is orphaned.
      if (bed?.status === 'occupied') return res.status(400).json({ error: 'BED_OCCUPIED: move or discharge the patient first' });
      if (req.body?.status === 'occupied') return res.status(400).json({ error: 'INVALID_STATUS: admit a patient to occupy a bed' });
      updateBed(admission, actor, req.params.id!, req.body?.status, null);
      res.json({ ok: true });
    } catch (e) {
      sendError(res, e);
    }
  });

  router.post('/beds/:id/move', (req: AuthRequest, res) => {
    const actor = req.actor;
    if (!actor) return res.status(401).json({ error: 'authentication required' });
    try {
      movePatient(admission, actor, req.params.id!, req.body?.to_bed_id);
      res.json({ ok: true });
    } catch (e) {
      sendError(res, e);
    }
  });

  router.post('/encounters/:id/discharge', (req: AuthRequest, res) => {
    const actor = req.actor;
    if (!actor) return res.status(401).json({ error: 'authentication required' });
    try {
      dischargePatient(admission, actor, req.params.id!);
      res.json({ ok: true });
    } catch (e) {
      sendError(res, e);
    }
  });

  // --- Referrals (FR-24) ---
  // Create a SHAREABLE referral packet.
  router.post('/referrals', (req: AuthRequest, res) => {
    const actor = req.actor;
    if (!actor) return res.status(401).json({ error: 'authentication required' });
    try {
      const r = createReferral(admission, actor, req.body ?? {});
      res.status(201).json(r);
    } catch (e) {
      sendError(res, e);
    }
  });

  // Printable transfer summary (FR-24).
  router.get('/referrals/:id/summary', (req: AuthRequest, res) => {
    const actor = req.actor;
    if (!actor) return res.status(401).json({ error: 'authentication required' });
    const decision = authorize(ctx.db, ctx.keys.signingKeyPem, ctx.orgId, actor, 'read', 'referral_packet');
    if (!decision.allowed) return res.status(403).json({ error: 'forbidden', reason: decision.reason });
    const referral = ctx.db.prepare('SELECT * FROM referrals WHERE referral_id = ?').get(req.params.id) as
      | { referral_id: string; patient_id: string; destination: string; reason: string; attached_result_ids: string }
      | undefined;
    if (!referral) return res.status(404).json({ error: 'not found' });
    const entryId = (ctx.db.prepare(`
      SELECT le.entry_id
      FROM log_entries le
      JOIN entry_payloads ep ON ep.entry_id = le.entry_id
      WHERE le.type = ? AND ep.payload_json LIKE ?
      ORDER BY le.seq DESC
      LIMIT 1
    `).get('Referral', `%"referral_id":"${referral.referral_id}"%`) as { entry_id: string } | undefined)?.entry_id ?? '';
    res.json(buildPrintableTransferSummary(referral.referral_id, entryId, {
      patient_id: referral.patient_id,
      target_org_id: referral.destination,
      attached_result_ids: JSON.parse(referral.attached_result_ids ?? '[]'),
      summary: referral.reason,
    }, actor));
  });

  return router;
}
