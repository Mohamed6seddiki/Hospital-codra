/**
 * Reference data: wards and their beds, lab tests, exams, triage levels,
 * services and workflow steps. Idempotent (INSERT OR IGNORE), so a database
 * from an interrupted first boot is completed on the next one.
 */
import type Database from 'better-sqlite3';

const WARDS: Array<[id: string, name: string, type: string, beds: number, prefix: string]> = [
  ['ward-medicine', 'Medicine', 'internal', 8, 'M'],
  ['ward-surgery', 'Surgery', 'surgical', 6, 'S'],
  ['ward-cardiology', 'Cardiology', 'cardiac', 6, 'C'],
  ['ward-maternity', 'Maternity', 'obstetric', 4, 'N'],
];

export function seedConfigFixtures(db: Database.Database): { wards: number; beds: number } {
  const insert = (table: string, rows: unknown[][]) => {
    for (const row of rows) {
      db.prepare(`INSERT OR IGNORE INTO ${table} VALUES (${row.map(() => '?').join(',')})`).run(...row);
    }
  };

  db.transaction(() => {
    insert('wards', WARDS.map(([id, name, type, count]) => [id, name, type, count]));
    for (const [wardId, , , count, prefix] of WARDS) {
      for (let i = 1; i <= count; i++) {
        db.prepare(`INSERT OR IGNORE INTO beds (bed_id, ward_id, status) VALUES (?, ?, 'free')`).run(`${prefix}${i}`, wardId);
      }
    }
    insert('lab_tests', [
      ['CBC', 'Complete blood count', null, 'routine'],
      ['BMP', 'Basic metabolic panel', null, 'routine'],
      ['CREAT', 'Creatinine', 'mg/dL', 'routine'],
      ['TROP', 'Troponin I', 'ng/mL', 'urgent'],
      ['LFT', 'Liver function tests', null, 'routine'],
      ['HBA1C', 'Hemoglobin A1c', '%', 'routine'],
      ['PT_INR', 'Prothrombin time / INR', null, 'urgent'],
    ]);
    insert('exams', [
      ['CXR', 'Chest X-ray', 15],
      ['ABD_US', 'Abdominal ultrasound', 30],
      ['CT_HEAD', 'CT head', 20],
      ['MRI_BRAIN', 'MRI brain', 45],
    ]);
    insert('triage_levels', [
      [1, 'Resuscitation', 'red'],
      [2, 'Emergency', 'orange'],
      [3, 'Urgent', 'yellow'],
      [4, 'Semi-urgent', 'green'],
      [5, 'Non-urgent', 'blue'],
    ]);
    insert('services', [
      ['svc-cardiology', 'Cardiology'],
      ['svc-surgery', 'Surgery'],
      ['svc-medicine', 'Medicine'],
      ['svc-maternity', 'Maternity'],
      ['svc-radiology', 'Radiology'],
    ]);
  })();

  return { wards: WARDS.length, beds: WARDS.reduce((n, w) => n + w[3], 0) };
}
