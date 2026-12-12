/**
 * Synthetic demo records, created through the same domain modules staff use,
 * so every one has real log, audit and projection entries.
 *
 * Usage: npm run seed:demo --workspace=apps/node   (DB_PATH / KEYS_DIR apply)
 */
import { pathToFileURL } from 'node:url';
import type { Actor } from '../core/authorize.js';
import type { NodeContext } from '../context.js';
import { boot } from '../context.js';
import { closeDb } from '../db/client.js';
import { registerPatient, admitPatient } from '../modules/admission/index.js';
import { createClinicalNote } from '../modules/clinical/index.js';
import { createLabOrder, updateSpecimen, submitLabResult, verifyLabResult } from '../modules/lab/index.js';
import { registerInventoryItem, registerInventoryBatch } from '../modules/warehouse/index.js';
import { createMedicationRequest } from '../modules/pharmacy/index.js';
import { createImagingOrder } from '../modules/radiology/index.js';
import { scheduleProcedure } from '../modules/surgery/index.js';
import { emergencyIntake } from '../modules/emergency/index.js';

export async function seedDemoData(ctx: NodeContext): Promise<boolean> {
  const { db, orgId, bus } = ctx;
  if ((db.prepare('SELECT COUNT(*) c FROM patients').get() as { c: number }).c > 0) return false;

  const actor = (username: string): Actor => {
    const u = db.prepare('SELECT user_id, username, role, department FROM users WHERE username = ?').get(username) as {
      user_id: string; username: string; role: Actor['role']; department: string | null;
    };
    return { userId: u.user_id, username: u.username, role: u.role, department: u.department };
  };
  const [clerk, doctor, triage, tech, verifier, pharmacist] = ['clerk1', 'doctor1', 'triage1', 'labtech1', 'labtech2', 'pharma1'].map(actor) as [Actor, Actor, Actor, Actor, Actor, Actor];
  const deps = { db, signingKeyPem: ctx.keys.signingKeyPem, orgId, bus, enabled: true, patientLocalSaltHex: ctx.keys.patientLocalSaltHex };

  const inDays = (n: number) => new Date(Date.now() + n * 86_400_000).toISOString().slice(0, 10);
  const stock: Array<[string, string, string, number, Array<[number, number]>]> = [
    ['med-aspirin-300', 'Aspirin 300 mg tablets', 'tablet', 100, [[60, 120], [400, 400]]],
    ['med-cefazolin-1g', 'Cefazolin 1 g injection', 'vial', 40, [[45, 36], [300, 80]]],
    ['med-paracetamol-500', 'Paracetamol 500 mg tablets', 'tablet', 300, [[200, 900]]],
  ];
  for (const [item_id, name, unit, reorder_level, batches] of stock) {
    registerInventoryItem(deps, pharmacist, { item_id, name, category: 'medication', unit, reorder_level });
    batches.forEach(([days, quantity], i) =>
      registerInventoryBatch(deps, pharmacist, { batch_id: `${item_id}-B${i + 1}`, item_id, quantity, expiry_date: inDays(days), supplier: 'Synthetic supplier' }));
  }

  const register = (mrn: string, name: string, sex: 'female' | 'male', birth_date: string, allergies: string[] = []) =>
    registerPatient(deps, clerk, { mrn, name, sex, birth_date, allergies, phone: '0555 00 00 00', emergency_contact: 'Synthetic contact' }).patientId;
  const yasmine = register('MRN-1024', 'Yasmine Haddad', 'female', '1971-06-14', ['Penicillin']);
  const karim = register('MRN-1031', 'Karim Ouali', 'male', '1984-03-02');
  const walid = register('MRN-1052', 'Walid Cherif', 'male', '1958-01-09', ['Latex']);

  admitPatient(deps, clerk, { patient_id: yasmine, ward_id: 'ward-cardiology', attending_id: doctor.userId, bed_id: 'C1' });
  admitPatient(deps, clerk, { patient_id: walid, ward_id: 'ward-surgery', attending_id: doctor.userId, bed_id: 'S2' });

  createClinicalNote(deps, doctor, { patient_id: yasmine, content: 'Chest pain for two hours, radiating to the left arm. Suspected cardiac cause.' });
  createClinicalNote(deps, doctor, { patient_id: walid, content: 'Right inguinal hernia. Fit for surgery. Latex-free gloves required.' });

  const runLab = (patient_id: string, code: string, priority: 'routine' | 'urgent', value: string | null, release: boolean) => {
    const { orderId } = createLabOrder(deps, doctor, { patient_id, test_codes: [code], priority });
    if (value === null) return;
    updateSpecimen(deps, tech, orderId, 'collected');
    updateSpecimen(deps, tech, orderId, 'in_progress');
    const { resultId } = submitLabResult(deps, tech, { order_id: orderId, values_json: value });
    if (release) verifyLabResult(deps, verifier, resultId);
  };
  runLab(yasmine, 'TROP', 'urgent', '0.9 ng/mL (high)', true);
  runLab(yasmine, 'CREAT', 'urgent', '0.9 mg/dL (normal)', false);
  runLab(karim, 'CBC', 'routine', null, false);

  createMedicationRequest(deps, doctor, { patient_id: yasmine, medication_code: 'med-aspirin-300', quantity: 2 });
  createImagingOrder(deps, doctor, { patient_id: yasmine, modality: 'CXR', clinical_indication: 'Chest pain', priority: 'urgent' });
  scheduleProcedure(deps, doctor, { patient_id: walid, procedure_name: 'Inguinal hernia repair', or_room: 'OR1', scheduled_at: `${inDays(1)}T10:00` });
  emergencyIntake(deps, triage, { sex: 'male', approx_age_or_notes: 'About 40, road accident, conscious', triage_level: 'yellow' });

  await bus.drainOnce();
  return true;
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const ctx = await boot();
  const created = await seedDemoData(ctx);
  console.log(created ? '[seed] synthetic demo records created' : '[seed] patients already exist; nothing added');
  closeDb(ctx.db);
}
