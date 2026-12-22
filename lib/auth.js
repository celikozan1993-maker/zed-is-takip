'use strict';
const crypto = require('crypto');

const SESSION_DAYS = 14;
const N = 16384;

function hashPassword(pw) {
  const salt = crypto.randomBytes(16);
  const h = crypto.scryptSync(pw, salt, 64, { N, r: 8, p: 1 });
  return `scrypt$${N}$${salt.toString('hex')}$${h.toString('hex')}`;
}
function verifyPassword(pw, stored) {
  try {
    const [alg, n, saltHex, hashHex] = String(stored).split('$');
    if (alg !== 'scrypt') return false;
    const want = Buffer.from(hashHex, 'hex');
    const got = crypto.scryptSync(pw, Buffer.from(saltHex, 'hex'), want.length, { N: +n, r: 8, p: 1 });
    return got.length === want.length && crypto.timingSafeEqual(got, want);
  } catch { return false; }
}
// Parola kuralı: en az 8 karakter, kullanıcı adıyla aynı olamaz.
function checkPassword(pw, username) {
  if (typeof pw !== 'string' || pw.length < 8) return 'Parola en az 8 karakter olmalı.';
  if (pw.length > 200) return 'Parola çok uzun.';
  if (username && pw.toLowerCase() === String(username).toLowerCase()) return 'Parola kullanıcı adıyla aynı olamaz.';
  return '';
}
const sha = (t) => crypto.createHash('sha256').update(t).digest('hex');

function createSession(db, userId) {
  const token = crypto.randomBytes(32).toString('base64url');
  const exp = Date.now() + SESSION_DAYS * 864e5;
  db.prepare('INSERT INTO sessions(token_hash,user_id,created_at,expires_at) VALUES(?,?,?,?)')
    .run(sha(token), userId, new Date().toISOString(), exp);
  return { token, maxAge: SESSION_DAYS * 86400 };
}
function userFromToken(db, token) {
  if (!token) return null;
  const row = db.prepare(`SELECT u.id,u.username,u.name,u.role,u.status,u.must_change,s.expires_at
    FROM sessions s JOIN users u ON u.id=s.user_id WHERE s.token_hash=?`).get(sha(token));
  if (!row) return null;
  if (row.expires_at < Date.now()) { endSession(db, token); return null; }
  if (row.status !== 'active' || !row.role) return null;
  return { id: row.id, username: row.username, name: row.name, role: row.role, mustChange: !!row.must_change };
}
function endSession(db, token) { if (token) db.prepare('DELETE FROM sessions WHERE token_hash=?').run(sha(token)); }
function endUserSessions(db, userId) { db.prepare('DELETE FROM sessions WHERE user_id=?').run(userId); }
function cleanup(db) { db.prepare('DELETE FROM sessions WHERE expires_at<?').run(Date.now()); }

// Basit hız sınırı (bellekte): aynı anahtarda pencere içinde en çok `max` deneme.
function limiter(max, windowMs) {
  const m = new Map();
  return {
    blocked(key) { const e = m.get(key); return !!e && Date.now() - e.t < windowMs && e.n >= max; },
    hit(key) { const e = m.get(key); if (!e || Date.now() - e.t >= windowMs) m.set(key, { n: 1, t: Date.now() }); else e.n++; },
    reset(key) { m.delete(key); },
  };
}
module.exports = { hashPassword, verifyPassword, checkPassword, createSession, userFromToken, endSession, endUserSessions, cleanup, limiter };
