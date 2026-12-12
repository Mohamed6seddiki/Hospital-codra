const db = require('better-sqlite3')('backups/hospital-db-backup-20261212-040707.db');
const t = db.prepare("SELECT name FROM sqlite_master WHERE type='table' AND name NOT LIKE 'sqlite_%'").all();
let total = 0;
for (const x of t) {
  const c = db.prepare(`SELECT COUNT(*) c FROM "${x.name}"`).get().c;
  total += c;
}
console.log('Tables:', t.length, 'Total rows:', total);
const u = db.prepare('SELECT COUNT(*) c FROM users').get().c;
console.log('Users in backup:', u);
db.close();
