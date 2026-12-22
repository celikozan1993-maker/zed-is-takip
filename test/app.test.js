'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { createServer } = require('../server');
const A = require('../lib/auth');

const PNG = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg==', 'base64');

async function boot() {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'zed-'));
  const { server, db } = createServer({ dir });
  await new Promise((r) => server.listen(0, '127.0.0.1', r));
  const base = `http://127.0.0.1:${server.address().port}`;
  const jar = {};
  async function call(who, method, url, body, extra = {}) {
    const headers = { 'X-ZED': '1', 'Content-Type': 'application/json', ...extra };
    if (jar[who]) headers.Cookie = jar[who];
    const r = await fetch(base + url, { method, headers, body: body === undefined ? undefined : JSON.stringify(body), redirect: 'manual' });
    const sc = r.headers.get('set-cookie');
    if (sc) jar[who] = sc.split(';')[0].endsWith('=') ? '' : sc.split(';')[0];
    const text = await r.text();
    let json; try { json = JSON.parse(text); } catch { json = text; }
    return { status: r.status, body: json, headers: r.headers };
  }
  const now = new Date().toISOString();
  db.prepare("INSERT INTO users(username,name,pass_hash,role,status,created_at) VALUES('oguzhan','Oğuzhan','" + A.hashPassword('parola123') + "','admin','active',?)").run(now);
  return { call, db, server, dir, base, close: () => new Promise((r) => { server.close(r); server.closeAllConnections(); }) };
}
const nextWeek = () => new Date(Date.now() + 7 * 864e5).toISOString().slice(0, 10);
const jobBody = (o = {}) => ({ musteri: 'Test Market', tur: 'Kutu harf', is: 'Cephe harfi', adet: 2, teslim: nextWeek(), ...o });

test('kayıt → onay bekler → yönetici rol verir → giriş', async () => {
  const t = await boot();
  assert.equal((await t.call('ali', 'POST', '/api/register', { name: 'Ali Usta', username: 'ali', password: 'sifre1234', password2: 'sifre1234' })).status, 201);
  const l1 = await t.call('ali', 'POST', '/api/login', { username: 'ali', password: 'sifre1234' });
  assert.equal(l1.status, 403);
  assert.match(l1.body.error, /onay/);
  assert.equal((await t.call('ogz', 'POST', '/api/login', { username: 'oguzhan', password: 'parola123' })).status, 200);
  const users = (await t.call('ogz', 'GET', '/api/users')).body;
  const ali = users.find((u) => u.username === 'ali');
  assert.equal(users[0].username, 'ali', 'onay bekleyen en üstte');
  assert.equal((await t.call('ogz', 'POST', `/api/users/${ali.id}`, { status: 'active' })).status, 400, 'rolsüz onay olmaz');
  assert.equal((await t.call('ogz', 'POST', `/api/users/${ali.id}`, { role: 'uretim', status: 'active' })).status, 200);
  assert.equal((await t.call('ali', 'POST', '/api/login', { username: 'ali', password: 'sifre1234' })).status, 200);
  assert.equal((await t.call('ali', 'GET', '/api/me')).body.role, 'uretim');
  await t.close();
});

test('kayıt doğrulamaları ve oturumsuz erişim', async () => {
  const t = await boot();
  const reg = (b) => t.call('x', 'POST', '/api/register', b);
  assert.equal((await reg({ name: 'A', username: 'AB', password: 'sifre1234', password2: 'sifre1234' })).status, 400);
  assert.equal((await reg({ name: 'A', username: 'abc', password: 'kisa', password2: 'kisa' })).status, 400);
  assert.equal((await reg({ name: 'A', username: 'abc', password: 'sifre1234', password2: 'baska1234' })).status, 400);
  assert.equal((await reg({ name: 'A', username: 'oguzhan', password: 'sifre1234', password2: 'sifre1234' })).status, 400, 'var olan kullanıcı adı');
  assert.equal((await t.call('anon', 'GET', '/api/jobs')).status, 401);
  assert.equal((await t.call('anon', 'POST', '/api/jobs', {}, { 'X-ZED': '' })).status, 403, 'CSRF başlığı yoksa');
  const home = await fetch(t.base + '/', { redirect: 'manual' });
  assert.equal(home.status, 302);
  assert.equal((await fetch(t.base + '/app.js')).status, 401, 'panel kodu girişsiz verilmez');
  await t.close();
});

test('yanlış parola hız sınırına takılır', async () => {
  const t = await boot();
  let last;
  for (let i = 0; i < 9; i++) last = await t.call('z', 'POST', '/api/login', { username: 'oguzhan', password: 'yanlis-parola' });
  assert.equal(last.status, 429);
  await t.close();
});

test('üretim personeli sipariş/tasarım/okey aşamasını ve fiyatı görmez', async () => {
  const t = await boot();
  await t.call('ogz', 'POST', '/api/login', { username: 'oguzhan', password: 'parola123' });
  await t.call('u', 'POST', '/api/register', { name: 'Murat', username: 'murat', password: 'sifre1234', password2: 'sifre1234' });
  const murat = (await t.call('ogz', 'GET', '/api/users')).body.find((u) => u.username === 'murat');
  await t.call('ogz', 'POST', `/api/users/${murat.id}`, { role: 'uretim', status: 'active' });
  await t.call('u', 'POST', '/api/login', { username: 'murat', password: 'sifre1234' });

  const j = (await t.call('ogz', 'POST', '/api/jobs', jobBody())).body;
  assert.equal(j.st, 0);
  assert.ok(j.yetkili !== undefined && j.okey !== undefined, 'yönetici müşteri ve okey bilgisini görür');
  assert.equal((await t.call('u', 'GET', '/api/jobs')).body.length, 0, 'sipariş aşamasındaki iş listede yok');
  assert.equal((await t.call('u', 'GET', `/api/jobs/${j.id}`)).status, 404);
  assert.equal((await t.call('u', 'POST', '/api/jobs', jobBody())).status, 403, 'üretim iş açamaz');

  await t.call('ogz', 'POST', `/api/jobs/${j.id}/advance`);          // Tasarım
  const mock = await t.call('ogz', 'POST', `/api/jobs/${j.id}/files`, { kind: 'mockup', name: 'tasarim.png', data: PNG.toString('base64') });
  assert.equal(mock.status, 201);
  const fid = mock.body.files[0].id;
  assert.equal((await t.call('u', 'GET', `/files/${fid}`)).status, 404, 'mockup erken görünmez');
  await t.call('ogz', 'POST', `/api/jobs/${j.id}/advance`, { okey: 'Mail 22.12' });   // Okey
  assert.equal((await t.call('u', 'GET', '/api/jobs')).body.length, 0);
  assert.equal((await t.call('u', 'POST', `/api/jobs/${j.id}/advance`)).status, 404, 'görmediği işi ilerletemez');
  await t.call('ogz', 'POST', `/api/jobs/${j.id}/advance`);          // Üretimde: personele düşer

  const list = (await t.call('u', 'GET', '/api/jobs')).body;
  assert.equal(list.length, 1);
  const seen = list[0];
  for (const k of ['okey', 'yetkili', 'telefon']) assert.equal(k in seen, false, `${k} sızmamalı`);
  assert.equal(/teklif|fiyat/i.test(JSON.stringify(seen)), false, 'fiyat/teklif alanı hiç yok');
  assert.ok(seen.log.every((l) => !/Sipariş|Tasarım|Okey|teklif/i.test(l.text)), 'erken aşama geçmişi gizli');
  assert.equal((await t.call('u', 'GET', `/files/${fid}`)).status, 200, 'mockup üretimde görünür');
  assert.equal((await t.call('u', 'PATCH', `/api/jobs/${j.id}`, { musteri: 'X', teklif: null })).status, 400, 'yetkisiz alanlar yok sayılır → güncellenecek alan yok');
  assert.equal((await t.call('u', 'POST', `/api/jobs/${j.id}/files`, { kind: 'mockup', name: 'a.png', data: PNG.toString('base64') })).status, 403);
  assert.equal((await t.call('u', 'DELETE', `/api/jobs/${j.id}`)).status, 403);
  assert.equal((await t.call('u', 'POST', `/api/jobs/${j.id}/back`)).status, 403);

  // montaja ver, fotoğrafsız teslim olmaz
  assert.equal((await t.call('u', 'POST', `/api/jobs/${j.id}/advance`)).body.st, 4);
  assert.equal((await t.call('u', 'POST', `/api/jobs/${j.id}/advance`)).status, 400);
  assert.equal((await t.call('u', 'POST', `/api/jobs/${j.id}/files`, { kind: 'foto', name: 'a.pdf', data: Buffer.from('%PDF-1.4').toString('base64') })).status, 400, 'foto PDF olamaz');
  assert.equal((await t.call('u', 'POST', `/api/jobs/${j.id}/files`, { kind: 'foto', name: 'montaj.png', data: PNG.toString('base64') })).status, 201);
  assert.equal((await t.call('u', 'POST', `/api/jobs/${j.id}/advance`)).body.st, 5);
  assert.equal((await t.call('u', 'POST', `/api/jobs/${j.id}/advance`)).status, 400, 'teslimden sonrası yok');
  await t.close();
});

test('yönetici kuralları: son yönetici, kendi rolü, parola sıfırlama, silme', async () => {
  const t = await boot();
  await t.call('ogz', 'POST', '/api/login', { username: 'oguzhan', password: 'parola123' });
  const me = (await t.call('ogz', 'GET', '/api/me')).body;
  assert.equal((await t.call('ogz', 'POST', `/api/users/${me.id}`, { role: 'idari' })).status, 400, 'son yönetici');
  await t.call('i', 'POST', '/api/register', { name: 'Sema', username: 'sema', password: 'sifre1234', password2: 'sifre1234' });
  const sema = (await t.call('ogz', 'GET', '/api/users')).body.find((u) => u.username === 'sema');
  await t.call('ogz', 'POST', `/api/users/${sema.id}`, { role: 'idari', status: 'active' });
  await t.call('i', 'POST', '/api/login', { username: 'sema', password: 'sifre1234' });
  assert.equal((await t.call('i', 'GET', '/api/users')).status, 403, 'idari kullanıcıları göremez');
  assert.equal((await t.call('i', 'POST', '/api/jobs', jobBody())).status, 201, 'idari iş açar');
  const j = (await t.call('i', 'GET', '/api/jobs')).body[0];
  assert.equal((await t.call('i', 'DELETE', `/api/jobs/${j.id}`)).status, 403, 'silme yalnız yönetici');
  assert.equal((await t.call('ogz', 'DELETE', `/api/jobs/${j.id}`)).status, 200);

  await t.call('ogz', 'POST', `/api/users/${sema.id}/password`, { password: 'gecici1234' });
  assert.equal((await t.call('i', 'GET', '/api/me')).status, 401, 'sıfırlanınca oturum kapanır');
  assert.equal((await t.call('i', 'POST', '/api/login', { username: 'sema', password: 'gecici1234' })).status, 200);
  await t.call('ogz', 'POST', `/api/users/${sema.id}`, { status: 'disabled' });
  assert.equal((await t.call('i', 'GET', '/api/me')).status, 401, 'kapatılan hesap hemen düşer');
  assert.equal((await t.call('i', 'POST', '/api/login', { username: 'sema', password: 'gecici1234' })).status, 403);
  await t.close();
});

test('iş doğrulamaları, kontrol listesi ve dosya güvenliği', async () => {
  const t = await boot();
  await t.call('ogz', 'POST', '/api/login', { username: 'oguzhan', password: 'parola123' });
  const post = (b) => t.call('ogz', 'POST', '/api/jobs', b);
  assert.equal((await post(jobBody({ musteri: '' }))).status, 400);
  assert.equal((await post(jobBody({ tur: 'Yok' }))).status, 400);
  assert.equal((await post(jobBody({ teslim: '2020-01-01' }))).status, 400);
  assert.equal((await post(jobBody({ adet: 0 }))).status, 400);
  const j = (await post(jobBody({ musteri: '<img src=x onerror=alert(1)>' }))).body;
  assert.equal(j.musteri, '<img src=x onerror=alert(1)>', 'veri olduğu gibi saklanır; ekranda kaçışlanır');
  assert.equal('teklif' in j, false, 'teklif / fiyat özelliği yok');
  assert.ok(j.check.some((c) => c.t === 'Folyo') && j.check.some((c) => c.t === 'Paslanmaz'));
  let r = await t.call('ogz', 'POST', `/api/jobs/${j.id}/check`, { add: 'Vida seti' });
  assert.equal(r.body.check.at(-1).t, 'Vida seti');
  r = await t.call('ogz', 'POST', `/api/jobs/${j.id}/check`, { toggle: 0, ok: true });
  assert.equal(r.body.check[0].ok, true);
  assert.equal((await t.call('ogz', 'POST', `/api/jobs/${j.id}/check`, { toggle: 99, ok: true })).status, 400);
  // dosya: türü içerikten anlaşılır, adı değil
  const evil = await t.call('ogz', 'POST', `/api/jobs/${j.id}/files`, { kind: 'mockup', name: '../../etc/x.png', data: Buffer.from('<script>alert(1)</script>').toString('base64') });
  assert.equal(evil.status, 400);
  const ok = await t.call('ogz', 'POST', `/api/jobs/${j.id}/files`, { kind: 'mockup', name: '../../etc/pasa.png', data: PNG.toString('base64') });
  assert.equal(ok.body.files[0].name, 'pasa.png');
  assert.equal((await fetch(t.base + `/files/${ok.body.files[0].id}`)).status, 401, 'girişsiz dosya yok');
  const big = await t.call('ogz', 'POST', `/api/jobs/${j.id}/files`, { kind: 'mockup', name: 'b.png', data: Buffer.concat([PNG, Buffer.alloc(8.5 * 1024 * 1024)]).toString('base64') });
  assert.equal(big.status, 400, '8 MB üstü reddedilir');
  await t.close();
});

test('parola değiştirme eski parolayı ister ve diğer oturumları kapatır', async () => {
  const t = await boot();
  await t.call('a', 'POST', '/api/login', { username: 'oguzhan', password: 'parola123' });
  await t.call('b', 'POST', '/api/login', { username: 'oguzhan', password: 'parola123' });
  assert.equal((await t.call('a', 'POST', '/api/password', { current: 'yanlis', password: 'yeniparola1' })).status, 400);
  assert.equal((await t.call('a', 'POST', '/api/password', { current: 'parola123', password: 'yeniparola1' })).status, 200);
  assert.equal((await t.call('a', 'GET', '/api/me')).status, 200, 'bu oturum yenilendi');
  assert.equal((await t.call('b', 'GET', '/api/me')).status, 401, 'diğer oturum kapandı');
  assert.equal((await t.call('c', 'POST', '/api/login', { username: 'oguzhan', password: 'yeniparola1' })).status, 200);
  await t.close();
});
