/**
 * Gate 3.A: Backup & Restore Drill.
 *
 * 1. Create a test env with some log entries.
 * 2. Create an encrypted backup.
 * 3. Delete the live SQLite DB.
 * 4. Restore from the backup with the passphrase.
 * 5. Assert verifyChains() succeeds and entry counts match.
 */
import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import { mkdtempSync, rmSync, existsSync, unlinkSync, readFileSync, readdirSync } from 'node:fs';
import { scryptSync } from 'node:crypto';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import Database from 'better-sqlite3';
import { openDb, closeDb } from '../src/db/client.js';
import { loadOrGenerateKeys } from '../src/core/keys.js';
import { appendEntry, verifyChains } from '../src/core/log-store.js';
import { createEncryptedBackup, restoreEncryptedBackup } from '../src/core/backup.js';

let dir: string;
let dbPath: string;
let keysDir: string;
let db: Database.Database;
let keys: ReturnType<typeof loadOrGenerateKeys>;

const ORG_ID = 'org-test';
const PASSPHRASE = 'test-backup-passphrase-2026';

beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), 'hn-backup-test-'));
  dbPath = join(dir, 'test.db');
  keysDir = join(dir, 'keys');
  db = openDb({ path: dbPath });
  keys = loadOrGenerateKeys(keysDir);
});

afterEach(() => {
  closeDb(db);
  rmSync(dir, { recursive: true, force: true });
});

describe('Gate 3.A: Backup & Restore Drill', () => {
  it('creates encrypted backup, deletes DB, restores, and verifies chains', () => {
    // Seed some log entries (LOCAL + SHARE).
    const entries: Array<{ type: string; chainId: 'LOCAL' | 'SHARE'; shareClass: 'LOCAL_ONLY' | 'SHAREABLE' }> = [
      { type: 'PatientRegistered', chainId: 'LOCAL', shareClass: 'LOCAL_ONLY' },
      { type: 'EncounterAdmitted', chainId: 'LOCAL', shareClass: 'LOCAL_ONLY' },
      { type: 'LabOrderRequested', chainId: 'LOCAL', shareClass: 'LOCAL_ONLY' },
      { type: 'Referral', chainId: 'SHARE', shareClass: 'SHAREABLE' },
    ];

    for (const e of entries) {
      appendEntry(db, keys.signingKeyPem, {
        chainId: e.chainId,
        orgId: ORG_ID,
        patientId: 'patient-1',
        type: e.type,
        payload: { test: true, entry: e.type },
        authorId: 'user-1',
        shareClass: e.shareClass,
      });
    }

    // Verify chains before backup.
    const before = verifyChains(db, keys.signingPubPem);
    expect(before.local.verified).toBe(true);
    expect(before.share.verified).toBe(true);
    const localCount = before.local.totalEntries;
    const shareCount = before.share.totalEntries;
    expect(localCount).toBeGreaterThanOrEqual(3);
    expect(shareCount).toBeGreaterThanOrEqual(1);

    // Create encrypted backup.
    const backupDir = join(dir, 'backups');
    const backup = createEncryptedBackup(db, PASSPHRASE, backupDir);
    expect(backup.backupPath).toBeTruthy();
    expect(backup.sizeBytes).toBeGreaterThan(0);
    expect(existsSync(backup.backupPath)).toBe(true);

    // Close and delete the live DB.
    closeDb(db);
    unlinkSync(dbPath);
    // Also remove WAL/SHM files if present.
    for (const suffix of ['-wal', '-shm']) {
      const p = dbPath + suffix;
      if (existsSync(p)) unlinkSync(p);
    }
    expect(existsSync(dbPath)).toBe(false);

    // Restore from backup.
    const result = restoreEncryptedBackup(backup.backupPath, PASSPHRASE, dbPath, keysDir);
    expect(result.verified).toBe(true);
    expect(result.localEntries).toBe(localCount);
    expect(result.shareEntries).toBe(shareCount);

    // Open the restored DB and verify chains independently.
    const restoredDb = new Database(dbPath);
    restoredDb.pragma('journal_mode = WAL');
    restoredDb.pragma('foreign_keys = ON');
    const after = verifyChains(restoredDb, keys.signingPubPem);
    expect(after.local.verified).toBe(true);
    expect(after.share.verified).toBe(true);
    expect(after.local.totalEntries).toBe(localCount);
    expect(after.share.totalEntries).toBe(shareCount);
    restoredDb.close();

    // Clean up WAL/SHM files so rmSync can remove the directory.
    for (const suffix of ['-wal', '-shm']) {
      const p = dbPath + suffix;
      if (existsSync(p)) unlinkSync(p);
    }
  });

  it('does not put the key in the file, and keeps the database it replaces', () => {
    db.prepare(`INSERT INTO patients (patient_id, mrn, demographics_json) VALUES ('p1', 'MRN-1', '{"name":"Synthetic"}')`).run();
    const backup = createEncryptedBackup(db, PASSPHRASE, join(dir, 'backups'));

    const file = readFileSync(backup.backupPath);
    const salt = file.subarray(4, 20);
    const key = scryptSync(PASSPHRASE, salt, 32, { N: 16384, r: 8, p: 1 });
    expect(file.includes(key)).toBe(false);

    db.prepare('DELETE FROM patients').run();
    closeDb(db);
    restoreEncryptedBackup(backup.backupPath, PASSPHRASE, dbPath, keysDir);

    db = new Database(dbPath);
    expect(db.prepare('SELECT demographics_json FROM patients').get()).toEqual({ demographics_json: '{"name":"Synthetic"}' });
    expect(readdirSync(dir).some((f) => f.startsWith('test.db.before-restore-'))).toBe(true);
  });

  it('rejects restore with wrong passphrase', () => {
    // Seed one entry.
    appendEntry(db, keys.signingKeyPem, {
      chainId: 'LOCAL',
      orgId: ORG_ID,
      patientId: 'patient-1',
      type: 'PatientRegistered',
      payload: { test: true },
      authorId: 'user-1',
      shareClass: 'LOCAL_ONLY',
    });

    const backupDir = join(dir, 'backups');
    const backup = createEncryptedBackup(db, PASSPHRASE, backupDir);

    closeDb(db);
    unlinkSync(dbPath);
    for (const suffix of ['-wal', '-shm']) {
      const p = dbPath + suffix;
      if (existsSync(p)) unlinkSync(p);
    }

    // Wrong passphrase should throw.
    expect(() => restoreEncryptedBackup(backup.backupPath, 'wrong-passphrase', dbPath, keysDir)).toThrow();
  });
});
