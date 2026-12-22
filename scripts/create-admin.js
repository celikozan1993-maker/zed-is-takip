'use strict';
// İlk yönetici hesabını açar (ya da var olan hesabı yönetici yapar ve parolasını sıfırlar).
// Kullanım: node scripts/create-admin.js <kullanici_adi> "<Ad Soyad>"
// Parola komut satırına yazılmaz; sorulur (ya da ZED_ADMIN_PASSWORD ortam değişkeninden okunur).
const path = require('path');
const readline = require('readline');
const { open } = require('../lib/db');
const A = require('../lib/auth');

const [username, ...rest] = process.argv.slice(2);
const name = rest.join(' ').trim();
if (!username || !name) { console.error('Kullanım: node scripts/create-admin.js <kullanici_adi> "<Ad Soyad>"'); process.exit(1); }
if (!/^[a-z0-9._-]{3,30}$/.test(username)) { console.error('Kullanıcı adı 3-30 karakter, küçük harf/rakam/nokta/tire/alt çizgi olmalı.'); process.exit(1); }

function ask(q) {
  return new Promise((resolve) => {
    const rl = readline.createInterface({ input: process.stdin, output: process.stdout, terminal: true });
    rl._writeToOutput = (s) => { if (s.includes(q)) rl.output.write(s); };   // yazılanı gösterme
    rl.question(q, (a) => { rl.close(); process.stdout.write('\n'); resolve(a); });
  });
}

(async () => {
  const pw = process.env.ZED_ADMIN_PASSWORD || await ask('Parola (en az 8 karakter): ');
  const err = A.checkPassword(pw, username);
  if (err) { console.error(err); process.exit(1); }
  const db = open(process.env.ZED_DATA || path.join(__dirname, '..', 'data'));
  const now = new Date().toISOString();
  const ex = db.prepare('SELECT id FROM users WHERE username=?').get(username);
  if (ex) {
    db.prepare("UPDATE users SET name=?, pass_hash=?, role='admin', status='active', must_change=0 WHERE id=?").run(name, A.hashPassword(pw), ex.id);
    A.endUserSessions(db, ex.id);
    console.log(`'${username}' yönetici yapıldı, parola güncellendi.`);
  } else {
    db.prepare("INSERT INTO users(username,name,pass_hash,role,status,created_at) VALUES(?,?,?,'admin','active',?)").run(username, name, A.hashPassword(pw), now);
    console.log(`Yönetici '${username}' oluşturuldu.`);
  }
})();
