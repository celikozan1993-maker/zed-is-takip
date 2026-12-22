'use strict';
// ZED iş takip sunucusu. Bağımlılık yok: Node 22 + yerleşik SQLite.
const http = require('http');
const fs = require('fs');
const path = require('path');
const { open } = require('./lib/db');
const A = require('./lib/auth');
const J = require('./lib/jobs');

const ROLES = { admin: 'Yönetici', idari: 'İdari personel', uretim: 'Üretim personeli' };
const COOKIE = 'zed_session';
const PUBLIC = path.join(__dirname, 'public');
const STATIC = {
  '/logo.jpg': ['logo.jpg', 'image/jpeg'],
  '/style.css': ['style.css', 'text/css; charset=utf-8'],
  '/app.js': ['app.js', 'application/javascript; charset=utf-8'],
  '/auth.js': ['auth.js', 'application/javascript; charset=utf-8'],
  '/admin.js': ['admin.js', 'application/javascript; charset=utf-8'],
};
const SEC = {
  'X-Content-Type-Options': 'nosniff',
  'X-Frame-Options': 'DENY',
  'Referrer-Policy': 'same-origin',
  'Content-Security-Policy': "default-src 'self'; style-src 'self' https://fonts.googleapis.com; font-src https://fonts.gstatic.com; img-src 'self' data: blob:; script-src 'self'; frame-ancestors 'none'; form-action 'self'; base-uri 'none'",
};

function createServer({ dir, secureCookie = false } = {}) {
  const db = open(dir);
  const loginLimit = A.limiter(8, 10 * 60e3);   // IP + kullanıcı başına 10 dakikada 8 deneme
  const regLimit = A.limiter(5, 60 * 60e3);     // IP başına saatte 5 kayıt
  setInterval(() => A.cleanup(db), 3600e3).unref();

  const send = (res, code, body, headers = {}) => {
    const isObj = body !== null && typeof body === 'object' && !Buffer.isBuffer(body);
    const data = isObj ? JSON.stringify(body) : body;
    res.writeHead(code, { ...SEC, 'Cache-Control': 'no-store', ...(isObj ? { 'Content-Type': 'application/json; charset=utf-8' } : {}), ...headers });
    res.end(data);
  };
  const cookies = (req) => Object.fromEntries(String(req.headers.cookie || '').split(';').map((c) => c.trim().split('=')).filter((p) => p[0]).map(([k, ...v]) => [k, v.join('=')]));
  const setCookie = (val, maxAge) => `${COOKIE}=${val}; Path=/; HttpOnly; SameSite=Lax; Max-Age=${maxAge}${secureCookie ? '; Secure' : ''}`;
  const ipOf = (req) => req.socket.remoteAddress || '?';

  function readBody(req, max) {
    return new Promise((resolve, reject) => {
      const chunks = []; let n = 0;
      req.on('data', (c) => { n += c.length; if (n > max) { reject(new J.HttpError(413, 'İstek çok büyük.')); req.destroy(); } else chunks.push(c); });
      req.on('end', () => {
        if (!n) return resolve({});
        try { const v = JSON.parse(Buffer.concat(chunks).toString('utf8')); resolve(v && typeof v === 'object' ? v : {}); }
        catch { reject(J.bad('Geçersiz JSON.')); }
      });
      req.on('error', reject);
    });
  }
  const sendStatic = (res, name, mime) => {
    try { send(res, 200, fs.readFileSync(path.join(PUBLIC, name)), { 'Content-Type': mime, 'Cache-Control': name === 'logo.jpg' ? 'public, max-age=86400' : 'no-cache' }); }
    catch { send(res, 404, 'Bulunamadı'); }
  };
  const page = (res, name) => sendStatic(res, name, 'text/html; charset=utf-8');

  function userRow(r) {
    return { id: r.id, username: r.username, name: r.name, role: r.role, status: r.status, createdAt: r.created_at, lastLogin: r.last_login };
  }
  const adminCount = () => db.prepare("SELECT COUNT(*) c FROM users WHERE role='admin' AND status='active'").get().c;

  async function api(req, res, url, me) {
    const m = req.method, p = url.pathname;
    // CSRF: değiştiren isteklerde özel başlık şart (SameSite=Lax çerezine ek).
    if (m !== 'GET' && req.headers['x-zed'] !== '1') throw new J.HttpError(403, 'Geçersiz istek.');

    // --- kimlik (oturumsuz) ---
    if (m === 'POST' && p === '/api/login') {
      const b = await readBody(req, 4096);
      const username = String(b.username || '').trim().toLowerCase();
      const key = ipOf(req) + '|' + username;
      if (loginLimit.blocked(key)) throw new J.HttpError(429, 'Çok fazla deneme. On dakika sonra tekrar dene.');
      const u = db.prepare('SELECT * FROM users WHERE username=?').get(username);
      const ok = u && A.verifyPassword(String(b.password || ''), u.pass_hash);
      if (!ok) { loginLimit.hit(key); throw new J.HttpError(401, 'Kullanıcı adı ya da parola hatalı.'); }
      if (u.status === 'pending' || !u.role) throw new J.HttpError(403, 'Hesabın yönetici onayı bekliyor.');
      if (u.status !== 'active') throw new J.HttpError(403, 'Hesabın kapatılmış. Yöneticiyle görüş.');
      loginLimit.reset(key);
      db.prepare('UPDATE users SET last_login=? WHERE id=?').run(new Date().toISOString(), u.id);
      const s = A.createSession(db, u.id);
      return send(res, 200, { ok: true }, { 'Set-Cookie': setCookie(s.token, s.maxAge) });
    }
    if (m === 'POST' && p === '/api/register') {
      const b = await readBody(req, 4096);
      if (regLimit.blocked(ipOf(req))) throw new J.HttpError(429, 'Çok fazla kayıt denemesi. Daha sonra tekrar dene.');
      const name = J.str(b.name, 80, { required: true, label: 'Ad soyad' });
      const username = String(b.username || '').trim().toLowerCase();
      if (!/^[a-z0-9._-]{3,30}$/.test(username)) throw J.bad('Kullanıcı adı 3-30 karakter; küçük harf, rakam, nokta, tire ve alt çizgi kullanılabilir.');
      const pe = A.checkPassword(b.password, username); if (pe) throw J.bad(pe);
      if (b.password !== b.password2) throw J.bad('Parolalar aynı değil.');
      regLimit.hit(ipOf(req));
      if (db.prepare('SELECT 1 FROM users WHERE username=?').get(username)) throw J.bad('Bu kullanıcı adı alınmış.');
      db.prepare("INSERT INTO users(username,name,pass_hash,role,status,created_at) VALUES(?,?,?,NULL,'pending',?)")
        .run(username, name, A.hashPassword(b.password), new Date().toISOString());
      return send(res, 201, { ok: true });
    }
    if (m === 'POST' && p === '/api/logout') {
      A.endSession(db, cookies(req)[COOKIE]);
      return send(res, 200, { ok: true }, { 'Set-Cookie': setCookie('', 0) });
    }

    if (!me) throw new J.HttpError(401, 'Giriş gerekli.');
    if (m === 'GET' && p === '/api/me') return send(res, 200, { id: me.id, name: me.name, username: me.username, role: me.role, roleName: ROLES[me.role], stages: J.STAGES, templates: J.TPL });

    if (m === 'POST' && p === '/api/password') {
      const b = await readBody(req, 4096);
      const row = db.prepare('SELECT * FROM users WHERE id=?').get(me.id);
      if (!A.verifyPassword(String(b.current || ''), row.pass_hash)) throw J.bad('Mevcut parola hatalı.');
      const pe = A.checkPassword(b.password, me.username); if (pe) throw J.bad(pe);
      db.prepare('UPDATE users SET pass_hash=?, must_change=0 WHERE id=?').run(A.hashPassword(b.password), me.id);
      A.endUserSessions(db, me.id);   // parola değişince tüm oturumlar kapanır, bu oturum yenilenir
      const s = A.createSession(db, me.id);
      return send(res, 200, { ok: true }, { 'Set-Cookie': setCookie(s.token, s.maxAge) });
    }

    // --- yönetici: kullanıcılar ---
    if (p === '/api/users' || p.startsWith('/api/users/')) {
      if (me.role !== 'admin') throw J.forbidden('Bu bölüm yalnız yöneticiye açık.');
      if (m === 'GET' && p === '/api/users') return send(res, 200, db.prepare("SELECT * FROM users ORDER BY (status='pending') DESC, id").all().map(userRow));
      const id = Number(p.split('/')[3]);
      const t = db.prepare('SELECT * FROM users WHERE id=?').get(id);
      if (!t) throw J.notFound();
      if (m === 'POST' && p.endsWith('/password')) {
        const b = await readBody(req, 4096);
        const pw = typeof b.password === 'string' && b.password ? b.password : null;
        if (!pw) throw J.bad('Geçici parola yaz.');
        const pe = A.checkPassword(pw, t.username); if (pe) throw J.bad(pe);
        db.prepare('UPDATE users SET pass_hash=?, must_change=1 WHERE id=?').run(A.hashPassword(pw), id);
        A.endUserSessions(db, id);
        return send(res, 200, { ok: true });
      }
      if (m === 'POST' && p === `/api/users/${id}`) {
        const b = await readBody(req, 4096);
        const role = b.role === undefined ? t.role : b.role;
        const status = b.status === undefined ? t.status : b.status;
        if (role !== null && !ROLES[role]) throw J.bad('Rol geçersiz.');
        if (!['pending', 'active', 'disabled'].includes(status)) throw J.bad('Durum geçersiz.');
        if (status === 'active' && !role) throw J.bad('Onaylamak için bir rol seç.');
        const wasAdmin = t.role === 'admin' && t.status === 'active';
        const stillAdmin = role === 'admin' && status === 'active';
        if (wasAdmin && !stillAdmin && adminCount() <= 1) throw J.bad('Son yöneticiyi kapatamaz ya da rolünü değiştiremezsin.');
        if (id === me.id && !stillAdmin) throw J.bad('Kendi yönetici yetkini kaldıramazsın.');
        db.prepare('UPDATE users SET role=?, status=? WHERE id=?').run(role, status, id);
        if (status !== 'active' || role !== t.role) A.endUserSessions(db, id);
        return send(res, 200, userRow(db.prepare('SELECT * FROM users WHERE id=?').get(id)));
      }
      throw J.notFound();
    }

    // --- işler ---
    if (m === 'GET' && p === '/api/jobs') return send(res, 200, J.listJobs(db, me));
    if (m === 'POST' && p === '/api/jobs') return send(res, 201, J.createJob(db, me, await readBody(req, 100e3)));
    const jm = p.match(/^\/api\/jobs\/(\d+)(?:\/(advance|back|check|files))?$/);
    if (jm) {
      const id = Number(jm[1]), sub = jm[2];
      if (!sub && m === 'GET') return send(res, 200, J.getJob(db, me, id));
      if (!sub && m === 'PATCH') return send(res, 200, J.patchJob(db, me, id, await readBody(req, 100e3)));
      if (!sub && m === 'DELETE') return send(res, 200, J.removeJob(db, dir, me, id));
      if (sub === 'advance' && m === 'POST') return send(res, 200, J.advance(db, me, id, await readBody(req, 4096)));
      if (sub === 'back' && m === 'POST') return send(res, 200, J.back(db, me, id));
      if (sub === 'check' && m === 'POST') return send(res, 200, J.checkOp(db, me, id, await readBody(req, 4096)));
      if (sub === 'files' && m === 'POST') return send(res, 201, J.addFile(db, dir, me, id, await readBody(req, 12e6)));
    }
    throw J.notFound();
  }

  const server = http.createServer(async (req, res) => {
    try {
      const url = new URL(req.url, 'http://x');
      const p = url.pathname;
      const me = A.userFromToken(db, cookies(req)[COOKIE]);

      if (STATIC[p] && req.method === 'GET') {
        if ((p === '/app.js' || p === '/admin.js') && !me) return send(res, 401, 'Giriş gerekli');   // panel kodu yalnız girişle
        return sendStatic(res, ...STATIC[p]);
      }
      if (req.method === 'GET' && (p === '/giris' || p === '/kayit')) return me ? send(res, 302, '', { Location: '/' }) : page(res, p === '/giris' ? 'login.html' : 'register.html');
      if (req.method === 'GET' && p === '/') return me ? page(res, 'index.html') : send(res, 302, '', { Location: '/giris' });
      if (req.method === 'GET' && p === '/yonetim') return me && me.role === 'admin' ? page(res, 'admin.html') : send(res, 302, '', { Location: me ? '/' : '/giris' });
      if (req.method === 'GET' && p === '/healthz') return send(res, 200, { ok: true });
      if (req.method === 'GET' && p.startsWith('/files/')) {
        if (!me) return send(res, 401, 'Giriş gerekli');
        const f = J.getFile(db, dir, me, Number(p.slice(7)));
        return send(res, 200, fs.readFileSync(f.file), {
          'Content-Type': f.mime, 'Content-Disposition': `inline; filename*=UTF-8''${encodeURIComponent(f.name)}`,
          'Content-Security-Policy': "default-src 'none'; style-src 'unsafe-inline'; sandbox", 'Cache-Control': 'private, max-age=3600',
        });
      }
      if (p.startsWith('/api/')) return await api(req, res, url, me);
      send(res, 404, 'Bulunamadı');
    } catch (e) {
      if (e instanceof J.HttpError) return send(res, e.status, { error: e.message });
      console.error(e);
      send(res, 500, { error: 'Sunucu hatası.' });
    }
  });
  return { server, db };
}

module.exports = { createServer, ROLES };

if (require.main === module) {
  const dir = process.env.ZED_DATA || path.join(__dirname, 'data');
  const { server } = createServer({ dir, secureCookie: process.env.ZED_SECURE === '1' });
  const port = Number(process.env.PORT) || 3400;
  server.listen(port, process.env.HOST || '127.0.0.1', () => console.log(`ZED iş takip: http://127.0.0.1:${port}`));
}
