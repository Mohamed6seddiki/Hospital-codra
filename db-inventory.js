const db = require('better-sqlite3')('/var/lib/hospital-node/hospital.db');
const tables = db.prepare("SELECT name FROM sqlite_master WHERE type='table' AND name NOT LIKE 'sqlite_%' ORDER BY name").all();
console.log('TABLE\tROWS');
for (const t of tables) {
  const n = t.name;
  const c = db.prepare(`SELECT COUNT(*) c FROM "${n}"`).get().c;
  console.log(`${n}\t${c}`);
}
