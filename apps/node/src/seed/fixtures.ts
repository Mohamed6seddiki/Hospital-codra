/**
 * Account seeder: one account per role plus reference data. No clinical
 * records — `npm run seed:demo` creates synthetic ones through the domain
 * modules so they carry real audit and log entries.
 */
import type Database from 'better-sqlite3';
import { createUser } from '../core/auth.js';
import { seedConfigFixtures } from './config-fixtures.js';

export const DEMO_PASSWORD = 'Demo#2026';

export const DEMO_USERS: Array<[username: string, role: string, department: string, displayName: string]> = [
  ['clerk1', 'admission_clerk', 'admission', 'Nadia H.'],
  ['triage1', 'triage_nurse', 'emergency', 'Samira K.'],
  ['doctor1', 'physician', 'internal_medicine', 'Dr. Amine B.'],
  ['labtech1', 'lab_tech', 'laboratory', 'Yacine T.'],
  ['labtech2', 'lab_tech', 'laboratory', 'Dr. Leila R.'],
  ['pharma1', 'pharmacist', 'pharmacy', 'Karim M.'],
  ['radio1', 'radiology_or_staff', 'radiology', 'Omar S.'],
  ['surgery1', 'radiology_or_staff', 'surgery', 'Sofia D.'],
  ['admin1', 'hospital_admin', 'administration', 'Rachid A.'],
];

export interface SeedResult {
  users: Record<string, string>; // username -> user_id (newly created only)
  beds: number;
}

export async function seedFixtures(db: Database.Database): Promise<SeedResult> {
  const { beds } = seedConfigFixtures(db);

  const users: Record<string, string> = {};
  for (const [username, role, department, displayName] of DEMO_USERS) {
    if (!db.prepare('SELECT 1 FROM users WHERE username = ?').get(username)) {
      users[username] = await createUser(db, username, DEMO_PASSWORD, role, department);
    }
    db.prepare('UPDATE users SET display_name = ? WHERE username = ? AND display_name IS NULL').run(displayName, username);
  }

  return { users, beds };
}
