/**
 * Restore-backup CLI (Phase 3.6).
 *
 * Usage:
 *   npm run restore-backup --workspace=apps/node -- <backupPath> <passphrase> [targetDbPath]
 *
 * Stop the node first. Decrypts the backup, moves any current database aside,
 * writes the SQLite file and verifies the chains with the node's keys
 * (KEYS_DIR). The backup is a full snapshot, so nothing needs rebuilding.
 */
import { existsSync } from 'node:fs';
import { join, resolve, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { restoreEncryptedBackup } from '../core/backup.js';
import { resolveKeysDir } from '../core/keys.js';

const here = dirname(fileURLToPath(import.meta.url));

const [backupPath, passphrase, targetDbPath] = process.argv.slice(2);

if (!backupPath || !passphrase) {
  console.error('Usage: restore-backup <backupPath> <passphrase> [targetDbPath]');
  process.exit(1);
}

// Same default as the running node.
const target = targetDbPath ?? process.env.DB_PATH ?? resolve(here, '../../hospital.db');

if (!existsSync(join(resolveKeysDir(), 'node_signing_key.pem'))) {
  console.error(`[restore] no node keys in ${resolveKeysDir()}. Restore the keys first, or set KEYS_DIR.`);
  process.exit(1);
}

console.log(`[restore] restoring from ${backupPath} to ${target}...`);
const result = restoreEncryptedBackup(backupPath, passphrase, target);

if (!result.verified) {
  console.error(`[restore] CHAIN VERIFICATION FAILED after restore. local=${result.localEntries}, share=${result.shareEntries}`);
  process.exit(1);
}

console.log(`[restore] chains verified (local=${result.localEntries}, share=${result.shareEntries})`);

console.log('[restore] done. Node is ready to start.');
