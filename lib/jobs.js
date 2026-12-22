'use strict';
// İş kuralları ve rol bazlı görünürlük. Görünürlük burada, sunucuda uygulanır; arayüz yalnız gösterir.
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');

const STAGES = ['Sipariş', 'Tasarım', 'Okey alındı', 'Üretimde', 'Montaja hazır', 'Teslim edildi'];
const FIRST_PRODUCTION = 3; // Üretimde
const TPL = {
  'Kutu harf': ['Kesim (CNC / lazer)', 'Bükme ve kaynak', 'Boya', 'LED modül ve trafo', 'Montaj malzemesi', 'Folyo', 'Paslanmaz'],
  'Lightbox': ['Çerçeve', 'Pleksi / baskı', 'LED modül ve trafo', 'Montaj malzemesi', 'Folyo'],
  'Totem': ['İskelet', 'Kaplama', 'Aydınlatma', 'Montaj malzemesi', 'Paslanmaz'],
  'Pleksi': ['Kesim', 'Yüzey işlemi', 'Montaj malzemesi', 'Folyo'],
  'Neon': ['Ölçü ve çizim', 'Neon hat', 'Trafo', 'Montaj'],
  'Diğer': ['Üretim', 'Kontrol', 'Montaj malzemesi'],
};
const ONCELIK = ['Normal', 'Acil'];
const MAX_FILE = 8 * 1024 * 1024;

class HttpError extends Error { constructor(status, msg) { super(msg); this.status = status; } }
const bad = (msg) => new HttpError(400, msg);
const forbidden = (msg = 'Bu işlem için yetkin yok.') => new HttpError(403, msg);
const notFound = () => new HttpError(404, 'Kayıt bulunamadı.');

const isFull = (u) => u.role === 'admin' || u.role === 'idari';
const nowIso = () => new Date().toISOString();
const today = () => new Date().toISOString().slice(0, 10);

function str(v, max, { required = false, label = 'Alan' } = {}) {
  const s = typeof v === 'string' ? v.trim() : v == null ? '' : String(v).trim();
  if (required && !s) throw bad(`${label} boş olamaz.`);
  if (s.length > max) throw bad(`${label} en çok ${max} karakter olabilir.`);
  // Kontrol karakterlerini at (satır sonu hariç).
  return s.replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F]/g, '');
}
function dateStr(v, label) {
  if (typeof v !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(v) || Number.isNaN(Date.parse(v))) throw bad(`${label} geçerli bir tarih olmalı.`);
  return v;
}
function intIn(v, lo, hi, label) {
  const n = Number(v);
  if (!Number.isInteger(n) || n < lo || n > hi) throw bad(`${label} ${lo}-${hi} arasında tam sayı olmalı.`);
  return n;
}

function cleanChecks(list) {
  return list.map((c) => ({ t: String(c.t).slice(0, 120), ok: !!c.ok }));
}

// --- okuma -----------------------------------------------------------------------------
function loadJob(db, id) {
  const r = db.prepare('SELECT * FROM jobs WHERE id=?').get(id);
  if (!r) throw notFound();
  return r;
}
function canSee(u, jobRow) { return isFull(u) || jobRow.st >= FIRST_PRODUCTION; }

function present(db, u, r) {
  const full = isFull(u);
  const files = db.prepare('SELECT id,kind,name,mime,size FROM files WHERE job_id=? ORDER BY id').all(r.id);
  const logRows = db.prepare('SELECT at,user_name,text,early FROM job_log WHERE job_id=? ORDER BY id').all(r.id)
    .filter((l) => full || !l.early).map((l) => ({ at: l.at, by: l.user_name, text: l.text }));
  const out = {
    id: r.id, musteri: r.musteri, tur: r.tur, is: r.is_adi, adres: r.adres, olcu: r.olcu, adet: r.adet,
    teslim: r.teslim, st: r.st, notlar: r.notlar, gecikme: r.gecikme, oncelik: r.oncelik,
    montaj: !!r.montaj, vinc: !!r.vinc, check: JSON.parse(r.check_json), files, log: logRows,
  };
  if (full) {
    out.yetkili = r.yetkili; out.telefon = r.telefon; out.okey = r.okey;
  }
  return out;
}
function listJobs(db, u) {
  const rows = isFull(u)
    ? db.prepare('SELECT * FROM jobs ORDER BY id').all()
    : db.prepare('SELECT * FROM jobs WHERE st>=? ORDER BY id').all(FIRST_PRODUCTION);
  return rows.map((r) => present(db, u, r));
}
function getJob(db, u, id) {
  const r = loadJob(db, id);
  if (!canSee(u, r)) throw notFound();
  return present(db, u, r);
}

// --- yazma -----------------------------------------------------------------------------
function addLog(db, u, jobRow, text) {
  db.prepare('INSERT INTO job_log(job_id,at,user_id,user_name,text,early) VALUES(?,?,?,?,?,?)')
    .run(jobRow.id, nowIso(), u.id, u.name, text, jobRow.st < FIRST_PRODUCTION ? 1 : 0);
}
function touch(db, id) { db.prepare('UPDATE jobs SET updated_at=? WHERE id=?').run(nowIso(), id); }

function createJob(db, u, b) {
  if (!isFull(u)) throw forbidden();
  const tur = TPL[b.tur] ? b.tur : null;
  if (!tur) throw bad('İş türü geçersiz.');
  const musteri = str(b.musteri, 120, { required: true, label: 'Müşteri' });
  const is = str(b.is, 160, { required: true, label: 'İş adı' });
  const adet = intIn(b.adet ?? 1, 1, 100000, 'Adet');
  const teslim = dateStr(b.teslim, 'Teslim tarihi');
  if (teslim < today()) throw bad('Teslim tarihi geçmişte olamaz.');
  const oncelik = ONCELIK.includes(b.oncelik) ? b.oncelik : 'Normal';
  const check = TPL[tur].map((t) => ({ t, ok: false }));
  const ts = nowIso();
  const res = db.prepare(`INSERT INTO jobs(musteri,yetkili,telefon,tur,is_adi,adres,olcu,adet,teslim,st,okey,notlar,gecikme,oncelik,montaj,vinc,check_json,created_by,created_at,updated_at)
    VALUES(?,?,?,?,?,?,?,?,?,0,'',?, '',?,?,?,?,?,?,?)`).run(
    musteri, str(b.yetkili, 80), str(b.telefon, 40), tur, is, str(b.adres, 200), str(b.olcu, 80), adet, teslim,
    str(b.not ?? b.notlar, 2000), oncelik, b.montaj === false ? 0 : 1, b.vinc ? 1 : 0,
    JSON.stringify(check), u.id, ts, ts);
  const row = loadJob(db, Number(res.lastInsertRowid));
  addLog(db, u, row, 'İş açıldı (Sipariş)');
  return present(db, u, row);
}

function patchJob(db, u, id, b) {
  const r = loadJob(db, id);
  if (!canSee(u, r)) throw notFound();
  const sets = {};
  const notes = [];
  if (isFull(u)) {
    if ('musteri' in b) sets.musteri = str(b.musteri, 120, { required: true, label: 'Müşteri' });
    if ('yetkili' in b) sets.yetkili = str(b.yetkili, 80);
    if ('telefon' in b) sets.telefon = str(b.telefon, 40);
    if ('is' in b) sets.is_adi = str(b.is, 160, { required: true, label: 'İş adı' });
    if ('tur' in b) { if (!TPL[b.tur]) throw bad('İş türü geçersiz.'); sets.tur = b.tur; }
    if ('adres' in b) sets.adres = str(b.adres, 200);
    if ('olcu' in b) sets.olcu = str(b.olcu, 80);
    if ('adet' in b) sets.adet = intIn(b.adet, 1, 100000, 'Adet');
    if ('teslim' in b) sets.teslim = dateStr(b.teslim, 'Teslim tarihi');
    if ('okey' in b) { sets.okey = str(b.okey, 200); notes.push('Okey notu güncellendi'); }
    if ('oncelik' in b) { if (!ONCELIK.includes(b.oncelik)) throw bad('Öncelik geçersiz.'); sets.oncelik = b.oncelik; }
    if ('montaj' in b) sets.montaj = b.montaj ? 1 : 0;
    if ('vinc' in b) sets.vinc = b.vinc ? 1 : 0;
  }
  if ('notlar' in b) { sets.notlar = str(b.notlar, 2000); notes.push('Not güncellendi'); }
  if ('gecikme' in b) { sets.gecikme = str(b.gecikme, 500); notes.push('Gecikme nedeni yazıldı'); }
  const keys = Object.keys(sets);
  if (!keys.length) throw bad('Güncellenecek alan yok.');
  db.prepare(`UPDATE jobs SET ${keys.map((k) => `${k}=?`).join(',')}, updated_at=? WHERE id=?`).run(...keys.map((k) => sets[k]), nowIso(), id);
  for (const n of notes) addLog(db, u, r, n);
  return present(db, u, loadJob(db, id));
}

function advance(db, u, id, b) {
  const r = loadJob(db, id);
  if (!canSee(u, r)) throw notFound();
  if (r.st >= 5) throw bad('İş zaten teslim edildi.');
  if (!isFull(u) && !(r.st === 3 || r.st === 4)) throw forbidden('Bu aşamayı yalnız idari personel ilerletir.');
  if (r.st === 4) {
    const n = db.prepare("SELECT COUNT(*) c FROM files WHERE job_id=? AND kind='foto'").get(id).c;
    if (!n) throw bad('Teslim için en az bir montaj fotoğrafı gerekli.');
  }
  if (r.st === 1) {
    const okey = b && typeof b.okey === 'string' ? str(b.okey, 200) : null;
    if (okey !== null && isFull(u)) db.prepare('UPDATE jobs SET okey=? WHERE id=?').run(okey, id);
  }
  const to = r.st + 1;
  db.prepare('UPDATE jobs SET st=?, updated_at=? WHERE id=?').run(to, nowIso(), id);
  addLog(db, u, { ...r, st: to }, `${STAGES[to]} aşamasına geçti`);
  return present(db, u, loadJob(db, id));
}
function back(db, u, id) {
  if (!isFull(u)) throw forbidden();
  const r = loadJob(db, id);
  if (r.st <= 0) throw bad('İş zaten ilk aşamada.');
  const to = r.st - 1;
  db.prepare('UPDATE jobs SET st=?, updated_at=? WHERE id=?').run(to, nowIso(), id);
  addLog(db, u, { ...r, st: to }, `${STAGES[to]} aşamasına geri alındı`);
  return present(db, u, loadJob(db, id));
}
function removeJob(db, dir, u, id) {
  if (u.role !== 'admin') throw forbidden('İşi yalnız yönetici siler.');
  const r = loadJob(db, id);
  const files = db.prepare('SELECT path FROM files WHERE job_id=?').all(id);
  db.prepare('DELETE FROM jobs WHERE id=?').run(id);
  for (const f of files) { try { fs.unlinkSync(path.join(dir, 'uploads', f.path)); } catch { /* dosya zaten yok */ } }
  return { ok: true, id: r.id };
}

function checkOp(db, u, id, b) {
  const r = loadJob(db, id);
  if (!canSee(u, r)) throw notFound();
  const list = JSON.parse(r.check_json);
  if (typeof b.add === 'string') {
    const t = str(b.add, 120, { required: true, label: 'Madde' });
    if (list.length >= 60) throw bad('En çok 60 madde eklenebilir.');
    list.push({ t, ok: false });
    addLog(db, u, r, `Kontrol maddesi eklendi: ${t}`);
  } else if (Number.isInteger(b.toggle)) {
    const c = list[b.toggle];
    if (!c) throw bad('Madde bulunamadı.');
    c.ok = !!b.ok;
    addLog(db, u, r, `${c.ok ? 'Tamamlandı' : 'Geri alındı'}: ${c.t}`);
  } else if (Number.isInteger(b.remove)) {
    if (!isFull(u)) throw forbidden();
    const c = list[b.remove];
    if (!c) throw bad('Madde bulunamadı.');
    list.splice(b.remove, 1);
    addLog(db, u, r, `Kontrol maddesi silindi: ${c.t}`);
  } else throw bad('Geçersiz istek.');
  db.prepare('UPDATE jobs SET check_json=?, updated_at=? WHERE id=?').run(JSON.stringify(cleanChecks(list)), nowIso(), id);
  return present(db, u, loadJob(db, id));
}

// --- dosyalar --------------------------------------------------------------------------
function sniff(buf) {
  if (buf.length > 3 && buf[0] === 0xff && buf[1] === 0xd8 && buf[2] === 0xff) return { mime: 'image/jpeg', ext: '.jpg' };
  if (buf.length > 8 && buf.subarray(0, 8).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]))) return { mime: 'image/png', ext: '.png' };
  if (buf.length > 12 && buf.subarray(0, 4).toString() === 'RIFF' && buf.subarray(8, 12).toString() === 'WEBP') return { mime: 'image/webp', ext: '.webp' };
  if (buf.length > 5 && buf.subarray(0, 5).toString() === '%PDF-') return { mime: 'application/pdf', ext: '.pdf' };
  return null;
}
function cleanName(n) {
  const base = String(n || 'dosya').split(/[\\/]/).pop().replace(/[\u0000-\u001F\u007F"<>:*?|]/g, '').trim();
  return (base || 'dosya').slice(0, 100);
}
function addFile(db, dir, u, id, b) {
  const r = loadJob(db, id);
  if (!canSee(u, r)) throw notFound();
  const kind = b.kind;
  if (kind !== 'mockup' && kind !== 'foto') throw bad('Dosya türü geçersiz.');
  if (kind === 'mockup' && !isFull(u)) throw forbidden('Tasarım dosyasını yalnız idari personel ekler.');
  if (typeof b.data !== 'string' || !b.data) throw bad('Dosya verisi boş.');
  const buf = Buffer.from(b.data, 'base64');
  if (!buf.length) throw bad('Dosya verisi boş.');
  if (buf.length > MAX_FILE) throw bad('Dosya en çok 8 MB olabilir.');
  const t = sniff(buf);
  if (!t) throw bad('Yalnız JPEG, PNG, WebP ve PDF kabul edilir.');
  if (kind === 'foto' && t.mime === 'application/pdf') throw bad('Montaj fotoğrafı PDF olamaz.');
  const count = db.prepare('SELECT COUNT(*) c FROM files WHERE job_id=?').get(id).c;
  if (count >= 30) throw bad('Bir işe en çok 30 dosya eklenebilir.');
  const stored = crypto.randomUUID() + t.ext;
  fs.writeFileSync(path.join(dir, 'uploads', stored), buf, { flag: 'wx', mode: 0o640 });
  const name = cleanName(b.name);
  db.prepare('INSERT INTO files(job_id,kind,name,mime,size,path,created_by,created_at) VALUES(?,?,?,?,?,?,?,?)')
    .run(id, kind, name, t.mime, buf.length, stored, u.id, nowIso());
  addLog(db, u, r, `${kind === 'foto' ? 'Montaj fotoğrafı' : 'Tasarım / mockup'} eklendi: ${name}`);
  return present(db, u, loadJob(db, id));
}
function getFile(db, dir, u, fileId) {
  const f = db.prepare('SELECT * FROM files WHERE id=?').get(fileId);
  if (!f) throw notFound();
  const r = loadJob(db, f.job_id);
  if (!canSee(u, r)) throw notFound();
  return { file: path.join(dir, 'uploads', path.basename(f.path)), mime: f.mime, name: f.name };
}

module.exports = {
  STAGES, TPL, HttpError, bad, forbidden, notFound, isFull, str,
  listJobs, getJob, createJob, patchJob, advance, back, removeJob, checkOp, addFile, getFile,
};
