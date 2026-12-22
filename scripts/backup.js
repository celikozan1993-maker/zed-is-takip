'use strict';
// Veritabanının tutarlı bir kopyasını alır: node scripts/backup.js [hedef_klasör]
// Yüklenen dosyalar için data/uploads klasörünü de kopyalayın (rsync ya da disk yedeği).
const fs = require('fs');
const path = require('path');
const { DatabaseSync } = require('node:sqlite');
const dir = process.env.ZED_DATA || path.join(__dirname, '..', 'data');
const out = process.argv[2] || path.join(dir, 'backup');
fs.mkdirSync(out, { recursive: true });
const target = path.join(out, `zed-${new Date().toISOString().slice(0, 10)}.db`);
if (fs.existsSync(target)) fs.unlinkSync(target);
const db = new DatabaseSync(path.join(dir, 'zed.db'));
db.exec(`VACUUM INTO '${target.replace(/'/g, "''")}'`);
for (const f of fs.readdirSync(out).filter((n) => /^zed-.*\.db$/.test(n)).sort().slice(0, -30)) fs.unlinkSync(path.join(out, f));   // son 30 yedek kalır
console.log('Yedek alındı:', target);
