/**
 * Delete dummy clinical records, keep test accounts + audit log + reference tables.
 * Runs in a single transaction. Children before parents (FK-safe).
 */
const db = require('better-sqlite3')('/var/lib/hospital-node/hospital.db');

// Tables to clear (children first). Reference/audit/user tables are NOT touched.
const toClear = [
  'sync_outbox',
  'event_queue',
  'results',
  'orders',
  'schedules',
  'referrals',
  'stock',
  'beds',
  'encounters',
  'patients',
  'identity_links',
  'care_relationships',
  'access_grants',
  'replica_store',
];

const before = {};
for (const t of toClear) before[t] = db.prepare(`SELECT COUNT(*) c FROM "${t}"`).get().c;

db.transaction(() => {
  for (const t of toClear) {
    db.prepare(`DELETE FROM "${t}"`).run();
  }
  // Clear the peers config (reduce to single node) but keep the row.
  db.prepare("UPDATE org_config SET value_json = ? WHERE key = 'peers'").run(JSON.stringify({ peers: [] }));
})();

const after = {};
for (const t of toClear) after[t] = db.prepare(`SELECT COUNT(*) c FROM "${t}"`).get().c;

console.log('=== DELETION REPORT ===');
let totalDeleted = 0;
for (const t of toClear) {
  const del = before[t] - after[t];
  totalDeleted += del;
  console.log(`${t}\t${before[t]} -> ${after[t]}\t(deleted ${del})`);
}
console.log(`\nTotal rows deleted: ${totalDeleted}`);

// Verify kept tables
console.log('\n=== KEPT (verified) ===');
const kept = ['users', 'log_entries', 'entry_payloads', 'entry_status', 'lab_tests', 'exams', 'triage_levels', 'services', 'workflow_steps', 'wards', 'org_config', 'pairing'];
for (const t of kept) {
  const c = db.prepare(`SELECT COUNT(*) c FROM "${t}"`).get().c;
  console.log(`${t}\t${c}`);
}

// Verify peers cleared
const peers = db.prepare("SELECT value_json FROM org_config WHERE key='peers'").get();
console.log('\npeers config:', peers.value_json);

db.close();
