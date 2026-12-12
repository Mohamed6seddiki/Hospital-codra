/**
 * Read models for the staff UI. Everything here is derived from the database
 * the write modules maintain; the UI never invents state of its own.
 */
import type Database from 'better-sqlite3';
import { isPermitted, type Resource } from '@hospital/shared';
import type { Actor } from '../../core/authorize.js';

type Row = Record<string, any>;

/** Trust state shown to staff. Only the server decides it. */
export interface Trust {
  state: 'final' | 'pending' | 'held' | 'disputed' | 'local';
  detail: string;
}

const LOCAL: Trust = { state: 'local', detail: 'Stays in this hospital' };

export function peerName(db: Database.Database, orgId: string): string {
  const row = db.prepare('SELECT value_json FROM org_config WHERE key = ?').get(`peer_name:${orgId}`) as Row | undefined;
  return row ? (JSON.parse(row.value_json) as string) : orgId;
}

/** Delivery state of an entry that leaves this hospital. */
export function deliveryTrust(db: Database.Database, entryId: string): Trust {
  const out = db.prepare('SELECT status, target_peer_org_id AS target, attempt_count AS attempts FROM sync_outbox WHERE entry_id = ?').get(entryId) as Row | undefined;
  if (!out) return LOCAL;
  const to = out.target ? peerName(db, out.target) : 'peer hospitals';
  if (out.status === 'ACKED') return { state: 'final', detail: `Delivered to ${to}` };
  return { state: 'pending', detail: out.attempts ? `Waiting for ${to}, ${out.attempts} failed attempts` : `Waiting for ${to}` };
}

/** Log entries of the given types joined with their body and author. */
function logRows(db: Database.Database, types: string[], patientId?: string): Row[] {
  const rows = db
    .prepare(
      `SELECT le.entry_id, le.type, le.patient_id, le.version, le.created_at, le.chain_id, ep.payload_json,
              u.display_name, u.username, u.role AS author_role
       FROM log_entries le
       JOIN entry_payloads ep ON ep.entry_id = le.entry_id
       LEFT JOIN users u ON u.user_id = le.author_id
       WHERE le.type IN (${types.map(() => '?').join(',')}) ${patientId ? 'AND le.patient_id = ?' : ''}
       ORDER BY le.created_at DESC, le.seq DESC`,
    )
    .all(...types, ...(patientId ? [patientId] : [])) as Row[];
  return rows.map((r) => ({
    ...r,
    payload: JSON.parse(r.payload_json),
    author: r.display_name ?? r.username ?? 'system',
  }));
}

export function patientSummary(db: Database.Database, patientId: string) {
  const p = db.prepare('SELECT patient_id, mrn, demographics_json, is_temporary FROM patients WHERE patient_id = ?').get(patientId) as Row | undefined;
  if (!p) return null;
  const d = JSON.parse(p.demographics_json) as Row;
  return {
    patient_id: p.patient_id as string,
    mrn: p.mrn as string,
    name: (d.name as string | null) || (p.is_temporary ? `Unknown patient ${p.mrn}` : (p.mrn as string)),
    sex: (d.sex as string | null) ?? 'unknown',
    birth_date: (d.birth_date ?? d.dob ?? null) as string | null,
    phone: (d.phone ?? null) as string | null,
    emergency_contact: (d.emergency_contact ?? null) as string | null,
    allergies: (d.allergies ?? []) as string[],
    national_id_recorded: Boolean(d.national_id),
    is_temporary: Boolean(p.is_temporary),
  };
}

const nameOf = (db: Database.Database, patientId: string) => patientSummary(db, patientId)?.name ?? 'Unknown patient';

/** Search by name, record number, phone or national ID. Returns partial identity only. */
export function findPatients(db: Database.Database, q: string) {
  const clean = q.trim().toLowerCase().replace(/[%_]/g, '');
  if (clean.length < 2) return [];
  const rows = db
    .prepare(
      `SELECT patient_id FROM patients
       WHERE lower(mrn) LIKE @term
          OR lower(coalesce(json_extract(demographics_json, '$.name'), '')) LIKE @term
          OR replace(coalesce(json_extract(demographics_json, '$.phone'), ''), ' ', '') LIKE replace(@term, ' ', '')
          OR lower(coalesce(json_extract(demographics_json, '$.national_id'), '')) LIKE @term
       ORDER BY mrn LIMIT 25`,
    )
    .all({ term: `%${clean}%` }) as Row[];
  return rows.map((r) => {
    const p = patientSummary(db, r.patient_id)!;
    return {
      patient_id: p.patient_id,
      mrn: p.mrn,
      initials: p.name.split(/\s+/).map((w) => w[0]?.toUpperCase()).join('.') + '.',
      birth_year: p.birth_date?.slice(0, 4) ?? null,
    };
  });
}

const OPTION_LIMIT = 500;

/** Patients for order forms: newest first, narrowed by name or record number, or one by ID. */
export function patientOptions(db: Database.Database, { q = '', id = '' }: { q?: string; id?: string } = {}) {
  const term = q.trim().toLowerCase().replace(/[%_]/g, '');
  const rows = (id
    ? db.prepare('SELECT patient_id FROM patients WHERE patient_id = ?').all(id)
    : db
        .prepare(
          `SELECT patient_id FROM patients
           WHERE lower(mrn) LIKE @term OR lower(coalesce(json_extract(demographics_json, '$.name'), '')) LIKE @term
           ORDER BY rowid DESC LIMIT @limit`,
        )
        .all({ term: `%${term}%`, limit: OPTION_LIMIT + 1 })) as Row[];
  return {
    patients: rows.slice(0, OPTION_LIMIT).map((r) => {
      const p = patientSummary(db, r.patient_id)!;
      return { patient_id: p.patient_id, mrn: p.mrn, name: p.name, allergies: p.allergies };
    }),
    more: rows.length > OPTION_LIMIT,
  };
}

// ---------------------------------------------------------------- patient file

const TIMELINE: Record<string, { resource: Resource; type: string }> = {
  ClinicalNoteCreated: { resource: 'clinical_record', type: 'note' },
  ClinicalNoteCorrected: { resource: 'clinical_record', type: 'note' },
  ObservationRecorded: { resource: 'clinical_record', type: 'note' },
  DiagnosisRecorded: { resource: 'clinical_record', type: 'note' },
  LabOrderRequested: { resource: 'lab_order', type: 'result' },
  LabResultVerified: { resource: 'lab_result', type: 'result' },
  ImagingOrderRequested: { resource: 'radiology_surgery_report', type: 'result' },
  ImagingReport: { resource: 'radiology_surgery_report', type: 'result' },
  SurgeryScheduled: { resource: 'radiology_surgery_report', type: 'care' },
  PostOpHandover: { resource: 'radiology_surgery_report', type: 'care' },
  MedicationRequested: { resource: 'medication_request', type: 'medication' },
  MedicationDispensed: { resource: 'medication_request', type: 'medication' },
  EncounterAdmitted: { resource: 'admission_encounter_bed', type: 'care' },
  EncounterDischarged: { resource: 'admission_encounter_bed', type: 'care' },
  EmergencyIntake: { resource: 'admission_encounter_bed', type: 'care' },
  Referral: { resource: 'referral_packet', type: 'referral' },
};

export function patientTimeline(db: Database.Database, actor: Actor, patientId: string) {
  const types = Object.keys(TIMELINE).filter((t) => isPermitted(actor.role, 'read', TIMELINE[t]!.resource));
  if (types.length === 0) return [];
  const all = logRows(db, types, patientId);
  const one = (sql: string, id: string) => (db.prepare(sql).get(id) as Row | undefined)?.name ?? id;
  const wardName = (id: string) => one('SELECT name FROM wards WHERE ward_id = ?', id);
  const testName = (c: string) => one('SELECT name FROM lab_tests WHERE test_code = ?', c);
  const itemName = (id: string) => one('SELECT name FROM inventory_items WHERE item_id = ?', id);
  const examName = (c: string) => one('SELECT name FROM exams WHERE exam_code = ?', c);

  const seenNotes = new Set<string>();
  const entries: Row[] = [];
  for (const r of all) {
    const p = r.payload;
    let title = r.type as string;
    let body = '';
    let extra: Row = {};
    switch (r.type) {
      case 'ClinicalNoteCreated':
      case 'ClinicalNoteCorrected': {
        if (seenNotes.has(p.note_id)) continue; // newest version wins; older ones are history
        seenNotes.add(p.note_id);
        const versions = all
          .filter((x) => x.type.startsWith('ClinicalNote') && x.payload.note_id === p.note_id)
          .sort((a, b) => b.version - a.version);
        const latest = versions[0]!;
        title = 'Clinical note';
        body = latest.payload.content;
        extra = {
          note_id: p.note_id,
          author_id: (db.prepare('SELECT author_id FROM clinical_notes WHERE note_id = ?').get(p.note_id) as Row | undefined)?.author_id,
          history: versions.map((v) => ({
            version: v.version, body: v.payload.content, by: v.author, at: v.created_at, reason: v.payload.reason ?? 'Created',
          })),
        };
        break;
      }
      case 'ObservationRecorded':
        title = `Observation ${p.loinc_code}`;
        body = `${p.value}${p.unit ? ` ${p.unit}` : ''}`;
        break;
      case 'DiagnosisRecorded':
        title = `Diagnosis ${p.icd10_code}`;
        body = `${p.description} (${p.confidence}, ${p.status})`;
        break;
      case 'LabOrderRequested':
        title = 'Lab tests ordered';
        body = `${(p.test_codes as string[]).map(testName).join(', ')} (${p.priority})`;
        break;
      case 'LabResultVerified': {
        const res = db.prepare(
          'SELECT r.values_json, o.test_codes FROM results r JOIN orders o ON o.order_id = r.order_id WHERE r.result_id = ?',
        ).get(p.result_id) as Row;
        title = `Result: ${(JSON.parse(res.test_codes) as string[]).map(testName).join(', ')}`;
        body = res.values_json;
        extra = { result_id: p.result_id };
        break;
      }
      case 'ImagingOrderRequested':
        title = 'Imaging requested';
        body = `${examName(p.modality)}${p.clinical_indication ? `: ${p.clinical_indication}` : ''}`;
        break;
      case 'ImagingReport':
        title = 'Imaging report';
        body = p.impression ? `${p.findings} Impression: ${p.impression}` : p.findings;
        break;
      case 'SurgeryScheduled':
        title = 'Surgery scheduled';
        body = `${p.procedure_name} in ${p.or_room}, ${String(p.scheduled_at).replace('T', ' ').slice(0, 16)}`;
        break;
      case 'PostOpHandover':
        title = 'Post-operative handover';
        body = `${p.outcome}. ${p.handover_notes}${p.receiving_unit ? ` Receiving team: ${p.receiving_unit}.` : ''}`;
        break;
      case 'MedicationRequested':
        title = 'Medication requested';
        body = `${itemName(p.medication_code)} x${p.quantity}`;
        break;
      case 'MedicationDispensed':
        title = 'Medication dispensed';
        body = `${itemName(p.medication_code)} x${p.quantity}. Administration is recorded separately by nursing.`;
        break;
      case 'EncounterAdmitted':
        title = 'Admitted';
        body = `${wardName(p.ward_id)} ward`;
        break;
      case 'EncounterDischarged':
        title = 'Discharged';
        break;
      case 'EmergencyIntake':
        title = 'Emergency intake';
        body = `Triage ${p.triage_level}. ${p.approx_age_or_notes}`;
        break;
      case 'Referral':
        title = `Referred to ${peerName(db, p.target_org_id)}`;
        body = p.summary ?? '';
        break;
    }
    entries.push({
      id: r.entry_id,
      type: TIMELINE[r.type]!.type,
      title,
      body,
      author: r.author,
      author_role: r.author_role,
      at: r.created_at,
      version: r.version,
      ...(r.chain_id === 'SHARE' ? deliveryTrust(db, r.entry_id) : LOCAL),
      ...extra,
    });
  }
  return entries;
}

// ------------------------------------------------------------------- worklists

export function bedBoard(db: Database.Database) {
  const wards = db.prepare('SELECT ward_id, name FROM wards ORDER BY name').all() as Row[];
  const beds = (db.prepare(
    `SELECT b.bed_id, b.ward_id, b.status, b.encounter_id, e.patient_id, e.admitted_at
     FROM beds b LEFT JOIN encounters e ON e.encounter_id = b.encounter_id
     ORDER BY b.ward_id, length(b.bed_id), b.bed_id`,
  ).all() as Row[]).map((b) => ({ ...b, patient_name: b.patient_id ? nameOf(db, b.patient_id) : null }));
  return { wards, beds };
}

export function labWorklist(db: Database.Database) {
  const tests = new Map((db.prepare('SELECT test_code, name FROM lab_tests').all() as Row[]).map((t) => [t.test_code, t.name]));
  const specimen = new Map<string, Row>();
  for (const s of logRows(db, ['SpecimenUpdated'])) if (!specimen.has(s.payload.order_id)) specimen.set(s.payload.order_id, s.payload);
  const results = new Map<string, Row>();
  const resultRows = db.prepare(
    `SELECT r.*, u.display_name AS author_name, v.display_name AS verifier_name
     FROM results r LEFT JOIN users u ON u.user_id = r.author_id LEFT JOIN users v ON v.user_id = r.verifier_id
     ORDER BY r.rowid`,
  ).all() as Row[];
  for (const r of resultRows) results.set(r.order_id, r);

  return logRows(db, ['LabOrderRequested']).map((entry) => {
    const o = db.prepare('SELECT * FROM orders WHERE order_id = ?').get(entry.payload.order_id) as Row;
    const spec = specimen.get(o.order_id);
    const r = results.get(o.order_id);
    const stage: string =
      o.status === 'verified' ? 'released'
      : o.status === 'cancelled' ? 'rejected'
      : r ? 'awaiting_verification'
      : spec?.specimen_status === 'in_progress' || spec?.specimen_status === 'completed' ? 'in_analysis'
      : spec?.specimen_status === 'collected' ? 'collected'
      : 'ordered';
    return {
      order_id: o.order_id as string,
      patient_id: o.patient_id as string,
      patient_name: nameOf(db, o.patient_id),
      tests: (JSON.parse(o.test_codes) as string[]).map((c) => tests.get(c) ?? c),
      priority: o.priority as string,
      stage,
      reject_reason: stage === 'rejected' ? (spec?.reason ?? null) : null,
      ordered_by: entry.author as string,
      at: entry.created_at as string,
      result: r
        ? { result_id: r.result_id, values: r.values_json, author_id: r.author_id, author: r.author_name, verifier: r.verifier_name, status: r.status }
        : null,
    };
  });
}

export function medicationRequests(db: Database.Database) {
  const dispensed = new Set(logRows(db, ['MedicationDispensed']).map((r) => r.payload.request_id));
  return logRows(db, ['MedicationRequested']).map((r) => {
    const p = patientSummary(db, r.payload.patient_id);
    const item = db.prepare('SELECT name FROM inventory_items WHERE item_id = ?').get(r.payload.medication_code) as Row | undefined;
    return {
      request_id: r.payload.request_id as string,
      patient_id: r.payload.patient_id as string,
      patient_name: p?.name ?? 'Unknown patient',
      allergies: p?.allergies ?? [],
      medication_code: r.payload.medication_code as string,
      medication: (item?.name ?? r.payload.medication_code) as string,
      quantity: r.payload.quantity as number,
      requested_by: r.author as string,
      at: r.created_at as string,
      status: dispensed.has(r.payload.request_id) ? 'dispensed' : 'pending',
    };
  });
}

/** Items a clinician can request (names only; quantities stay with pharmacy). */
export function medicationCatalog(db: Database.Database) {
  return db.prepare("SELECT item_id, name, unit FROM inventory_items WHERE category = 'medication' ORDER BY name").all();
}

export function imagingList(db: Database.Database) {
  const exams = new Map((db.prepare('SELECT exam_code, name FROM exams').all() as Row[]).map((e) => [e.exam_code, e.name]));
  const reports = new Map(logRows(db, ['ImagingReport']).reverse().map((r) => [r.payload.order_id, r]));
  return logRows(db, ['ImagingOrderRequested']).map((r) => {
    const report = reports.get(r.payload.order_id);
    return {
      order_id: r.payload.order_id as string,
      patient_id: r.payload.patient_id as string,
      patient_name: nameOf(db, r.payload.patient_id),
      exam: (exams.get(r.payload.modality) ?? r.payload.modality) as string,
      indication: r.payload.clinical_indication as string | null,
      priority: r.payload.priority as string,
      requested_by: r.author as string,
      at: r.created_at as string,
      report: report
        ? { findings: report.payload.findings, impression: report.payload.impression, author: report.author, at: report.created_at }
        : null,
    };
  });
}

export function surgeryList(db: Database.Database) {
  const ready = new Set(logRows(db, ['OrReadinessConfirmed']).map((r) => r.payload.procedure_id));
  const handovers = new Map(logRows(db, ['PostOpHandover']).reverse().map((r) => [r.payload.procedure_id, r]));
  return logRows(db, ['SurgeryScheduled'])
    .map((r) => {
      const id = r.payload.procedure_id as string;
      const h = handovers.get(id);
      return {
        procedure_id: id,
        patient_id: r.payload.patient_id as string,
        patient_name: nameOf(db, r.payload.patient_id),
        procedure_name: r.payload.procedure_name as string,
        or_room: r.payload.or_room as string,
        scheduled_at: r.payload.scheduled_at as string,
        status: h ? 'completed' : ready.has(id) ? 'ready' : 'scheduled',
        handover: h
          ? { outcome: h.payload.outcome, notes: h.payload.handover_notes, unit: h.payload.receiving_unit, author: h.author, at: h.created_at }
          : null,
      };
    })
    .sort((a, b) => a.scheduled_at.localeCompare(b.scheduled_at));
}

export function emergencyList(db: Database.Database) {
  return logRows(db, ['EmergencyIntake']).map((r) => ({
    patient_id: r.patient_id as string,
    mrn: r.payload.mrn as string,
    sex: r.payload.sex as string,
    notes: r.payload.approx_age_or_notes as string,
    triage: r.payload.triage_level as string,
    at: r.created_at as string,
    admitted: Boolean(db.prepare('SELECT 1 FROM encounters WHERE patient_id = ?').get(r.patient_id)),
  }));
}

export function identityLinks(db: Database.Database) {
  return (db.prepare('SELECT * FROM identity_links ORDER BY rowid DESC').all() as Row[]).map((l) => ({
    link_id: l.link_id as string,
    status: l.status as string,
    from: patientSummary(db, l.origin_patient_id),
    to: patientSummary(db, l.local_patient_id),
  }));
}

// -------------------------------------------------------------------- referrals

export function referralList(db: Database.Database) {
  const outgoing = logRows(db, ['Referral']).map((r) => {
    const p = r.payload;
    const answer = db.prepare('SELECT status, note FROM referral_responses WHERE referral_id = ?').get(p.referral_id) as Row | undefined;
    return {
      referral_id: p.referral_id as string,
      direction: 'out' as 'out' | 'in',
      org_id: p.target_org_id as string,
      org_name: peerName(db, p.target_org_id),
      patient_id: p.patient_id as string | null,
      patient: p.patient as Row,
      summary: p.summary as string | null,
      results: (p.results ?? []) as Row[],
      at: r.created_at as string,
      author: r.author as string | null,
      response: (answer?.status ?? null) as string | null,
      response_note: (answer?.note ?? null) as string | null,
      ...deliveryTrust(db, r.entry_id),
    };
  });
  const incoming = (db.prepare('SELECT * FROM incoming_referrals ORDER BY received_at DESC').all() as Row[]).map((row) => {
    const p = JSON.parse(row.packet_json) as Row;
    const trust: Trust = row.response_entry_id
      ? deliveryTrust(db, row.response_entry_id)
      : { state: 'final', detail: `Received from ${peerName(db, row.source_org_id)}, signature checked` };
    return {
      referral_id: row.referral_id as string,
      direction: 'in' as 'out' | 'in',
      org_id: row.source_org_id as string,
      org_name: peerName(db, row.source_org_id),
      patient_id: null as string | null,
      patient: p.patient as Row,
      summary: p.summary as string | null,
      results: (p.results ?? []) as Row[],
      at: row.received_at as string,
      author: null as string | null,
      response: (row.status === 'received' ? null : row.status) as string | null,
      response_note: row.note as string | null,
      ...trust,
    };
  });
  return [...outgoing, ...incoming];
}

// ------------------------------------------------------------------------ queue

export interface QueueItem {
  id: string;
  title: string;
  owner: string;
  at: string;
  urgency: number;
  state: Trust['state'];
  detail: string;
  action: string;
  to: string;
  mine: boolean;
}

/** Things that need a person now, limited to what this role may read. */
export function workQueue(db: Database.Database, actor: Actor): QueueItem[] {
  const can = (r: Resource) => isPermitted(actor.role, 'read', r);
  const items: QueueItem[] = [];
  const add = (i: Omit<QueueItem, 'state' | 'detail'> & Partial<Trust>) => items.push({ ...LOCAL, ...i });
  const role = actor.role;
  const dept = actor.department;

  if (can('lab_order') && (role === 'lab_tech' || role === 'physician')) {
    for (const o of labWorklist(db)) {
      if (o.stage === 'awaiting_verification') {
        add({ id: `lab-${o.order_id}`, title: `Result to verify: ${o.tests.join(', ')}, ${o.patient_name}`, owner: 'Second lab technician', at: o.at, urgency: 1, action: 'Verify', to: '/lab', mine: role === 'lab_tech' && o.result?.author_id !== actor.userId });
      } else if (role === 'lab_tech' && o.stage !== 'released' && o.stage !== 'rejected') {
        add({ id: `lab-${o.order_id}`, title: `Lab order (${o.priority}): ${o.tests.join(', ')}, ${o.patient_name}`, owner: 'Laboratory', at: o.at, urgency: o.priority === 'routine' ? 3 : 1, action: 'Open', to: '/lab', mine: true });
      }
    }
  }
  if (can('medication_request') && (role === 'pharmacist' || role === 'physician')) {
    for (const r of medicationRequests(db).filter((x) => x.status === 'pending')) {
      add({ id: `rx-${r.request_id}`, title: `Medication request: ${r.medication} x${r.quantity}, ${r.patient_name}`, owner: 'Pharmacy', at: r.at, urgency: 2, action: 'Open', to: '/pharmacy', mine: role === 'pharmacist' });
    }
  }
  if (can('radiology_surgery_report') && role !== 'secondary_participant') {
    for (const r of imagingList(db).filter((x) => !x.report)) {
      add({ id: `img-${r.order_id}`, title: `Imaging to report: ${r.exam}, ${r.patient_name}`, owner: 'Radiology', at: r.at, urgency: r.priority === 'routine' ? 3 : 1, action: 'Open', to: '/radiology', mine: dept === 'radiology' });
    }
    for (const s of surgeryList(db).filter((x) => x.status !== 'completed')) {
      add({ id: `sur-${s.procedure_id}`, title: `${s.procedure_name} in ${s.or_room}: ${s.status === 'ready' ? 'handover pending' : 'readiness not confirmed'}, ${s.patient_name}`, owner: 'Surgery', at: s.scheduled_at, urgency: 2, action: 'Open', to: '/surgery', mine: dept === 'surgery' });
    }
  }
  if (role === 'triage_nurse' || role === 'physician' || role === 'admission_clerk') {
    for (const e of emergencyList(db).filter((x) => !x.admitted)) {
      add({ id: `emg-${e.patient_id}`, title: `Emergency patient ${e.mrn} (triage ${e.triage}) not yet admitted`, owner: 'Emergency', at: e.at, urgency: e.triage === 'red' ? 0 : 1, action: 'Open', to: '/emergency', mine: role !== 'admission_clerk' });
    }
  }
  if (can('referral_packet') && role !== 'secondary_participant') {
    for (const r of referralList(db).filter((x) => !x.response)) {
      const incoming = r.direction === 'in';
      add({ id: `ref-${r.referral_id}`, title: `${incoming ? 'Incoming referral from' : 'Referral awaiting an answer from'} ${r.org_name}: ${r.patient?.name ?? r.patient?.mrn ?? 'patient'}`, owner: incoming ? 'Admissions' : r.org_name, at: r.at, urgency: incoming ? 1 : 3, state: r.state, detail: r.detail, action: incoming ? 'Review' : 'View', to: `/referrals/${r.referral_id}`, mine: incoming ? role === 'admission_clerk' || role === 'physician' : role === 'physician' });
    }
  }
  if (can('identity_links')) {
    for (const l of identityLinks(db).filter((x) => x.status === 'suspected')) {
      add({ id: `id-${l.link_id}`, title: `Identity to confirm: ${l.from?.mrn} may be ${l.to?.mrn}`, owner: 'Admissions', at: new Date().toISOString(), urgency: 2, state: 'disputed', detail: 'Two records: review', action: 'Review', to: '/sync', mine: role === 'admission_clerk' });
    }
  }
  return items.sort((a, b) => a.urgency - b.urgency || a.at.localeCompare(b.at));
}
