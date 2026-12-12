/**
 * Config/reference data seed (Phase 3).
 *
 * Seeds wards, lab tests, exams, triage levels, services, org config,
 * pairing code, and workflow steps. Idempotent: skips if data exists.
 */
import type Database from 'better-sqlite3';
import { randomBytes } from 'node:crypto';

export interface ConfigSeedResult {
  wards: number;
  labTests: number;
  exams: number;
  triageLevels: number;
  services: number;
  orgConfig: number;
  pairing: boolean;
  workflowSteps: number;
}

/**
 * Seed config/reference data. Idempotent: skips if wards already exist.
 */
export function seedConfigFixtures(db: Database.Database): ConfigSeedResult {
  const existing = (db.prepare('SELECT COUNT(*) c FROM wards').get() as { c: number }).c;
  if (existing > 0) {
    return {
      wards: 0,
      labTests: 0,
      exams: 0,
      triageLevels: 0,
      services: 0,
      orgConfig: 0,
      pairing: false,
      workflowSteps: 0,
    };
  }

  // --- Wards ---
  const insertWard = db.prepare(
    `INSERT INTO wards (ward_id, name, type, bed_count) VALUES (?, ?, ?, ?)`,
  );
  const wards: Array<[string, string, string, number]> = [
    ['ward-medicine', 'Medicine', 'internal', 8],
    ['ward-surgery', 'Surgery', 'surgical', 6],
    ['ward-cardiology', 'Cardiology', 'cardiac', 6],
    ['ward-maternity', 'Maternity', 'obstetric', 4],
  ];
  let wardCount = 0;
  for (const [id, name, type, count] of wards) {
    insertWard.run(id, name, type, count);
    wardCount++;
  }

  // --- Lab tests ---
  const insertTest = db.prepare(
    `INSERT INTO lab_tests (test_code, name, unit, default_priority) VALUES (?, ?, ?, ?)`,
  );
  const tests: Array<[string, string, string | null, string]> = [
    ['CBC', 'Complete blood count', null, 'routine'],
    ['BMP', 'Basic metabolic panel', null, 'routine'],
    ['LFT', 'Liver function tests', null, 'routine'],
    ['LIPID', 'Lipid panel', null, 'routine'],
    ['TSH', 'Thyroid-stimulating hormone', 'mIU/L', 'routine'],
    ['HBA1C', 'Hemoglobin A1c', '%', 'routine'],
    ['PT_INR', 'Prothrombin time / INR', null, 'urgent'],
  ];
  let testCount = 0;
  for (const [code, name, unit, priority] of tests) {
    insertTest.run(code, name, unit, priority);
    testCount++;
  }

  // --- Exams ---
  const insertExam = db.prepare(
    `INSERT INTO exams (exam_code, name, default_duration_min) VALUES (?, ?, ?)`,
  );
  const exams: Array<[string, string, number]> = [
    ['CXR', 'Chest X-ray', 15],
    ['ABD_US', 'Abdominal ultrasound', 30],
    ['CT_HEAD', 'CT head', 20],
    ['MRI_BRAIN', 'MRI brain', 45],
  ];
  let examCount = 0;
  for (const [code, name, duration] of exams) {
    insertExam.run(code, name, duration);
    examCount++;
  }

  // --- Triage levels ---
  const insertTriage = db.prepare(
    `INSERT INTO triage_levels (level, label, color) VALUES (?, ?, ?)`,
  );
  const triage: Array<[number, string, string]> = [
    [1, 'Resuscitation', 'red'],
    [2, 'Emergency', 'orange'],
    [3, 'Urgent', 'yellow'],
    [4, 'Semi-urgent', 'green'],
    [5, 'Non-urgent', 'blue'],
  ];
  let triageCount = 0;
  for (const [level, label, color] of triage) {
    insertTriage.run(level, label, color);
    triageCount++;
  }

  // --- Services ---
  const insertService = db.prepare(
    `INSERT INTO services (service_id, name) VALUES (?, ?)`,
  );
  const services: Array<[string, string]> = [
    ['svc-cardiology', 'Cardiology'],
    ['svc-surgery', 'Surgery'],
    ['svc-medicine', 'Medicine'],
    ['svc-maternity', 'Maternity'],
    ['svc-radiology', 'Radiology'],
  ];
  let serviceCount = 0;
  for (const [id, name] of services) {
    insertService.run(id, name);
    serviceCount++;
  }

  // --- Org config ---
  const insertConfig = db.prepare(
    `INSERT INTO org_config (key, value_json) VALUES (?, ?)`,
  );
  const config: Array<[string, object]> = [
    ['hospital_name', { name: 'Sijil Hospital' }],
    ['quorum', { value: 3 }],
    ['peers', { peers: ['org-hospital-b', 'org-hospital-c', 'org-hospital-d'] }],
  ];
  let configCount = 0;
  for (const [key, value] of config) {
    insertConfig.run(key, JSON.stringify(value));
    configCount++;
  }

  // --- Pairing code & fingerprint ---
  const code = generatePairingCode();
  const fingerprint = generateFingerprint();
  const insertPairing = db.prepare(
    `INSERT INTO pairing (code, fingerprint, created_at) VALUES (?, ?, ?)`,
  );
  insertPairing.run(code, fingerprint, new Date().toISOString());

  // --- Workflow steps ---
  const insertStep = db.prepare(
    `INSERT INTO workflow_steps (workflow, step_index, label) VALUES (?, ?, ?)`,
  );
  const workflows: Record<string, string[]> = {
    lab: [
      'Order received',
      'Specimen collected',
      'In analysis',
      'Result ready',
      'Verified',
      'Archived',
      'Disputed',
    ],
    pharmacy: [
      'Request received',
      'Verified',
      'Dispensed',
      'Delivered',
    ],
    radiology: [
      'Order received',
      'Exam performed',
      'Report ready',
      'Verified',
    ],
  };
  let stepCount = 0;
  for (const [workflow, steps] of Object.entries(workflows)) {
    for (let i = 0; i < steps.length; i++) {
      insertStep.run(workflow, i, steps[i]);
      stepCount++;
    }
  }

  return {
    wards: wardCount,
    labTests: testCount,
    exams: examCount,
    triageLevels: triageCount,
    services: serviceCount,
    orgConfig: configCount,
    pairing: true,
    workflowSteps: stepCount,
  };
}

/** Generate a pairing code in the format XXX-XXX-XXX. */
function generatePairingCode(): string {
  const chars = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
  const segment = (): string => {
    let result = '';
    for (let i = 0; i < 3; i++) {
      const byte = randomBytes(1)[0] ?? 0;
      const idx = byte % chars.length;
      const ch = chars.charAt(idx);
      result += ch || 'A';
    }
    return result;
  };
  return `${segment()}-${segment()}-${segment()}`;
}

/** Generate a fingerprint (hex string, 12 bytes). */
function generateFingerprint(): string {
  const hex = randomBytes(12).toString('hex').toUpperCase();
  const parts: string[] = [];
  for (let i = 0; i < hex.length; i += 2) {
    parts.push(hex.slice(i, i + 2));
  }
  return parts.join(':');
}
