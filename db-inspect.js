const db = require('better-sqlite3')('/var/lib/hospital-node/hospital.db');

console.log('=== USERS ===');
const users = db.prepare('SELECT user_id, username, role, department FROM users ORDER BY username').all();
for (const u of users) console.log(`${u.username}\t${u.role}\t${u.department}\t${u.user_id}`);

console.log('\n=== PATIENTS (sample) ===');
const pats = db.prepare('SELECT patient_id, mrn, is_temporary FROM patients LIMIT 10').all();
for (const p of pats) console.log(`${p.mrn}\ttemp=${p.is_temporary}\t${p.patient_id}`);

console.log('\n=== LOG_ENTRIES by type ===');
const types = db.prepare("SELECT type, COUNT(*) c FROM log_entries GROUP BY type ORDER BY c DESC").all();
for (const t of types) console.log(`${t.type}\t${t.c}`);

console.log('\n=== LOG_ENTRIES by chain ===');
const chains = db.prepare("SELECT chain_id, COUNT(*) c FROM log_entries GROUP BY chain_id").all();
for (const c of chains) console.log(`${c.chain_id}\t${c.c}`);

console.log('\n=== ORDERS by status ===');
const os = db.prepare("SELECT status, COUNT(*) c FROM orders GROUP BY status").all();
for (const o of os) console.log(`${o.status}\t${o.c}`);

console.log('\n=== SCHEDULES by status ===');
const ss = db.prepare("SELECT status, COUNT(*) c FROM schedules GROUP BY status").all();
for (const s of ss) console.log(`${s.status}\t${s.c}`);

console.log('\n=== ENCOUNTERS by status ===');
const es = db.prepare("SELECT status, COUNT(*) c FROM encounters GROUP BY status").all();
for (const e of es) console.log(`${e.status}\t${e.c}`);

console.log('\n=== FK check: entry_payloads/entry_status reference log_entries ===');
const orphanPayloads = db.prepare("SELECT COUNT(*) c FROM entry_payloads ep WHERE NOT EXISTS (SELECT 1 FROM log_entries le WHERE le.entry_id = ep.entry_id)").get().c;
const orphanStatus = db.prepare("SELECT COUNT(*) c FROM entry_status es WHERE NOT EXISTS (SELECT 1 FROM log_entries le WHERE le.entry_id = es.entry_id)").get().c;
console.log(`orphan entry_payloads: ${orphanPayloads}, orphan entry_status: ${orphanStatus}`);

console.log('\n=== sync_outbox references log_entries ===');
const orphanOutbox = db.prepare("SELECT COUNT(*) c FROM sync_outbox so WHERE NOT EXISTS (SELECT 1 FROM log_entries le WHERE le.entry_id = so.entry_id)").get().c;
console.log(`orphan sync_outbox: ${orphanOutbox}`);
