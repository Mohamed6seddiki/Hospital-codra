/**
 * Test-account seeder.
 *
 * Seeds the demo user accounts (one per role) and the reference/config
 * catalogs. No dummy clinical records are created — the app starts empty and
 * staff create patients, beds, orders, etc. through the UI.
 */
import type Database from 'better-sqlite3';
import { createUser } from '../core/auth.js';
import { seedConfigFixtures } from './config-fixtures.js';

export interface SeedResult {
  users: Record<string, string>; // username -> user_id
  beds: number;
  patients: number;
  stock: number;
}

/**
 * Seed the database with synthetic fixtures. Idempotent: skips if users exist.
 */
export async function seedFixtures(
  db: Database.Database,
  patientLocalSaltHex: string,
): Promise<SeedResult> {
  const existing = (db.prepare('SELECT COUNT(*) c FROM users').get() as { c: number }).c;
  if (existing > 0) {
    return { users: {}, beds: 0, patients: 0, stock: 0 };
  }

  // --- Users (all roles) ---
  const users: Record<string, string> = {};
  const userDefs: Array<[string, string, string | null]> = [
    ['clerk1', 'admission_clerk', 'admission'],
    ['triage1', 'triage_nurse', 'emergency'],
    ['doctor1', 'physician', 'internal_medicine'],
    ['labtech1', 'lab_tech', 'laboratory'],
    ['labtech2', 'lab_tech', 'laboratory'],
    ['pharma1', 'pharmacist', 'pharmacy'],
    ['radio1', 'radiology_or_staff', 'radiology'],
    ['surgery1', 'radiology_or_staff', 'surgery'],
    ['admin1', 'hospital_admin', 'administration'],
  ];
  for (const [username, role, department] of userDefs) {
    users[username] = await createUser(db, username, 'Demo#2026', role, department);
  }

  // --- Config/reference data (Phase 3) ---
  // Reference catalogs (wards, lab tests, exams, triage, services, workflow
  // steps, org config, pairing) are seeded so the UI has its config. No dummy
  // clinical records (patients, beds, stock, orders) are created — the app
  // starts empty and staff create records through the UI.
  seedConfigFixtures(db);

  return { users, beds: 0, patients: 0, stock: 0 };
}
