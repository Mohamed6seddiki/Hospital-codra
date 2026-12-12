/**
 * Encrypted backup & restore (Phase 3.6).
 *
 * Backup: VACUUM INTO atomic snapshot → scrypt KDF → AES-256-GCM envelope.
 * Restore: decrypt → move any current database aside → verifyChains().
 *
 * Binary envelope format:
 *   [4 bytes magic "HBK2"]
 *   [16 bytes scrypt salt]
 *   [12 bytes AES-GCM IV]
 *   [N bytes ciphertext (AES-256-GCM of the SQLite file)]
 *   [16 bytes GCM auth tag]
 *
 * The older "HBKP" format also stored the derived key after the IV, so anyone
 * holding such a file can decrypt it. It is still readable, never written.
 */
import { createCipheriv, createDecipheriv, createHash, randomBytes, scryptSync } from 'node:crypto';
import { readFileSync, writeFileSync, existsSync, unlinkSync, mkdirSync, renameSync } from 'node:fs';
import { join } from 'node:path';
import Database from 'better-sqlite3';
import { verifyChains } from './log-store.js';
import { loadOrGenerateKeys } from './keys.js';

const MAGIC = Buffer.from('HBK2', 'utf8');
const LEGACY_MAGIC = Buffer.from('HBKP', 'utf8');
const SALT_LEN = 16;
const IV_LEN = 12;
const KEY_LEN = 32;
const TAG_LEN = 16;

export interface BackupResult {
  backupPath: string;
  sizeBytes: number;
  createdAt: string;
}

export interface RestoreResult {
  verified: boolean;
  localEntries: number;
  shareEntries: number;
  restoredAt: string;
}

/**
 * Derive an AES-256 key from a passphrase using scrypt (Node built-in).
 * (argon2 is used for password hashing in auth; scrypt is sufficient for
 * key derivation here and avoids an extra native dependency in the backup path.)
 */
function deriveKey(passphrase: string, salt: Buffer): Buffer {
  return scryptSync(passphrase, salt, KEY_LEN, { N: 16384, r: 8, p: 1 });
}

/**
 * Create an encrypted backup of the SQLite database.
 * 1. VACUUM INTO creates a consistent snapshot.
 * 2. Encrypt the snapshot with AES-256-GCM.
 * 3. Write the binary envelope to disk.
 */
export function createEncryptedBackup(
  db: Database.Database,
  passphrase: string,
  outputDir: string,
): BackupResult {
  const timestamp = new Date().toISOString().replace(/[:.]/g, '-');
  const snapshotPath = join(outputDir, `snapshot-${timestamp}.db`);
  const backupPath = join(outputDir, `backup-${timestamp}.hbkp`);

  // Ensure the output directory exists.
  mkdirSync(outputDir, { recursive: true });

  // 1. Atomic snapshot via VACUUM INTO.
  db.exec(`VACUUM INTO '${snapshotPath.replace(/'/g, "''")}'`);

  // 2. Read the snapshot and encrypt.
  const plaintext = readFileSync(snapshotPath);
  const salt = randomBytes(SALT_LEN);
  const iv = randomBytes(IV_LEN);
  const key = deriveKey(passphrase, salt);

  const cipher = createCipheriv('aes-256-gcm', key, iv);
  const ciphertext = Buffer.concat([cipher.update(plaintext), cipher.final()]);
  const tag = cipher.getAuthTag();

  // 3. Write the envelope: magic | salt | iv | ciphertext | tag (never the key)
  const envelope = Buffer.concat([MAGIC, salt, iv, ciphertext, tag]);
  writeFileSync(backupPath, envelope);

  // Clean up the raw snapshot.
  unlinkSync(snapshotPath);

  return {
    backupPath,
    sizeBytes: envelope.length,
    createdAt: new Date().toISOString(),
  };
}

/**
 * Restore from an encrypted backup.
 * 1. Read and parse the envelope.
 * 2. Decrypt with AES-256-GCM (verifies integrity via auth tag).
 * 3. Write the decrypted SQLite file to the target path.
 * 4. Verify hash chains on the restored DB.
 */
export function restoreEncryptedBackup(
  backupPath: string,
  passphrase: string,
  targetDbPath: string,
  keysDir?: string,
): RestoreResult {
  if (!existsSync(backupPath)) throw new Error(`BACKUP_NOT_FOUND: ${backupPath}`);

  const envelope = readFileSync(backupPath);

  // Parse the envelope.
  const magic = envelope.subarray(0, 4);
  const legacy = magic.equals(LEGACY_MAGIC);
  if (!legacy && !magic.equals(MAGIC)) {
    throw new Error('INVALID_BACKUP: bad magic bytes');
  }
  const salt = envelope.subarray(4, 4 + SALT_LEN);
  const iv = envelope.subarray(4 + SALT_LEN, 4 + SALT_LEN + IV_LEN);
  const tag = envelope.subarray(envelope.length - TAG_LEN);
  const headerLen = 4 + SALT_LEN + IV_LEN + (legacy ? KEY_LEN : 0);
  const ciphertext = envelope.subarray(headerLen, envelope.length - TAG_LEN);

  // Decrypt; the GCM tag rejects a wrong passphrase or a damaged file.
  const key = deriveKey(passphrase, salt);
  const decipher = createDecipheriv('aes-256-gcm', key, iv);
  decipher.setAuthTag(tag);
  let plaintext: Buffer;
  try {
    plaintext = Buffer.concat([decipher.update(ciphertext), decipher.final()]);
  } catch {
    throw new Error('DECRYPTION_FAILED: auth tag mismatch (corrupt backup or wrong passphrase)');
  }

  // Keep whatever is there now, and never leave an old WAL beside the new file.
  const aside = `.before-restore-${new Date().toISOString().replace(/[:.]/g, '-')}`;
  for (const suffix of ['', '-wal', '-shm']) {
    if (existsSync(targetDbPath + suffix)) renameSync(targetDbPath + suffix, targetDbPath + aside + suffix);
  }

  // Write the restored DB.
  writeFileSync(targetDbPath, plaintext);

  // Verify chains on the restored database.
  const restoredDb = new Database(targetDbPath);
  restoredDb.pragma('journal_mode = WAL');
  restoredDb.pragma('synchronous = FULL');
  restoredDb.pragma('foreign_keys = ON');

  const keys = loadOrGenerateKeys(keysDir);
  const { local, share } = verifyChains(restoredDb, keys.signingPubPem);

  restoredDb.close();

  return {
    verified: local.verified && share.verified,
    localEntries: local.totalEntries,
    shareEntries: share.totalEntries,
    restoredAt: new Date().toISOString(),
  };
}
