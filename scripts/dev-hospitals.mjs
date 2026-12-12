/**
 * Run two connected hospital nodes for local development.
 *   A: http://localhost:3000 (seeded with synthetic records)
 *   B: http://localhost:3001 (empty, receives referrals)
 * Data lives in .data/ (delete it to start over).
 */
import { spawn, spawnSync } from 'node:child_process';
import { randomBytes } from 'node:crypto';
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const data = join(root, '.data');
mkdirSync(data, { recursive: true });
const tokenFile = join(data, 'peer-token');
if (!existsSync(tokenFile)) writeFileSync(tokenFile, randomBytes(24).toString('hex'), { mode: 0o600 });
const PEER_TOKEN = readFileSync(tokenFile, 'utf8').trim();

const env = (id, name, port, peerId, peerPort) => ({
  ...process.env,
  ORG_ID: id,
  ORG_NAME: name,
  PORT: String(port),
  DB_PATH: join(data, `${id}.db`),
  KEYS_DIR: join(data, `${id}-keys`),
  BACKUP_DIR: join(data, `${id}-backups`),
  PEERS: `${peerId}=http://localhost:${peerPort}`,
  PEER_TOKEN,
});
const nodes = [
  env('org-hospital-a', 'Hospital A (Algiers)', 3000, 'org-hospital-b', 3001),
  env('org-hospital-b', 'Hospital B (Blida)', 3001, 'org-hospital-a', 3000),
];
const cwd = join(root, 'apps', 'node');

spawnSync(process.execPath, ['--import', 'tsx', 'src/seed/demo-data.ts'], { cwd, env: nodes[0], stdio: 'inherit' });
const children = nodes.map((e) => spawn(process.execPath, ['--import', 'tsx', 'src/index.ts'], { cwd, env: e, stdio: 'inherit' }));
const stop = () => children.forEach((c) => c.kill());
process.on('SIGINT', stop);
process.on('SIGTERM', stop);
