'use strict';
const $ = (id) => document.getElementById(id);
const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const ROLES = { admin: 'Yönetici', idari: 'İdari personel', uretim: 'Üretim personeli' };
const STATUS = { pending: 'Onay bekliyor', active: 'Aktif', disabled: 'Kapalı' };
let users = [], meId = null;

function note(t, ok) { const m = $('m'); m.textContent = t; m.className = 'msg ' + (ok ? 'ok' : 'err'); m.hidden = false; }
async function api(method, url, body) {
  const r = await fetch(url, { method, headers: { 'Content-Type': 'application/json', 'X-ZED': '1' }, body: body === undefined ? undefined : JSON.stringify(body) });
  if (r.status === 401) { location.href = '/giris'; throw new Error('oturum'); }
  const j = await r.json().catch(() => ({}));
  if (!r.ok) throw new Error(j.error || 'İşlem yapılamadı.');
  return j;
}
function draw() {
  $('users').innerHTML = users.map((u) => `<div class="urow ${u.status === 'pending' ? 'pend' : ''}" data-id="${u.id}">
  <div><b>${esc(u.name)}</b><span class="sub">@${esc(u.username)} · ${STATUS[u.status]}${u.lastLogin ? ' · son giriş ' + new Date(u.lastLogin).toLocaleDateString('tr-TR') : ''}</span></div>
  <label>Görev<select data-role>${u.role ? '' : '<option value="">Rol seç…</option>'}${Object.entries(ROLES).map(([k, v]) => `<option value="${k}" ${u.role === k ? 'selected' : ''}>${v}</option>`).join('')}</select></label>
  <div class="acts">${u.status === 'pending' ? '<button class="btn sm" type="button" data-do="approve">Onayla</button>' : ''}${u.status === 'active' && u.id !== meId ? '<button class="btn ghost sm" type="button" data-do="disable">Kapat</button>' : ''}${u.status === 'disabled' ? '<button class="btn ghost sm" type="button" data-do="enable">Aç</button>' : ''}<button class="btn ghost sm" type="button" data-do="pw">Geçici parola</button></div></div>`).join('') || '<div class="empty">Kullanıcı yok.</div>';
}
async function load() { users = await api('GET', '/api/users'); draw(); }
function upd(u) { const i = users.findIndex((x) => x.id === u.id); if (i >= 0) users[i] = u; draw(); }

document.addEventListener('click', async (e) => {
  const b = e.target.closest('[data-do]'); if (!b) return;
  const row = b.closest('[data-id]'), id = +row.dataset.id, u = users.find((x) => x.id === id);
  $('m').hidden = true;
  try {
    if (b.dataset.do === 'approve') {
      const role = row.querySelector('[data-role]').value;
      if (!role) return note('Onaylamadan önce görev (rol) seç.');
      upd(await api('POST', `/api/users/${id}`, { role, status: 'active' })); note(`${u.name} onaylandı.`, true);
    } else if (b.dataset.do === 'disable') {
      if (!confirm(`${u.name} hesabı kapatılsın mı? Açık oturumları hemen düşer.`)) return;
      upd(await api('POST', `/api/users/${id}`, { status: 'disabled' })); note('Hesap kapatıldı.', true);
    } else if (b.dataset.do === 'enable') {
      upd(await api('POST', `/api/users/${id}`, { status: 'active' })); note('Hesap açıldı.', true);
    } else if (b.dataset.do === 'pw') {
      const pw = prompt(`${u.name} için geçici parola (en az 8 karakter). Kullanıcıya ilet; sonra Parola düğmesinden değiştirsin.`);
      if (!pw) return;
      await api('POST', `/api/users/${id}/password`, { password: pw }); note('Geçici parola verildi, açık oturumları kapandı.', true);
    }
  } catch (er) { if (er.message !== 'oturum') note(er.message); }
});
document.addEventListener('change', async (e) => {
  const s = e.target.closest('[data-role]'); if (!s) return;
  const row = s.closest('[data-id]'), id = +row.dataset.id, u = users.find((x) => x.id === id);
  if (u.status === 'pending') return;   // bekleyende rol, Onayla ile birlikte gider
  $('m').hidden = true;
  try { upd(await api('POST', `/api/users/${id}`, { role: s.value })); note('Görev güncellendi; kullanıcının oturumu yenilendi.', true); }
  catch (er) { if (er.message !== 'oturum') note(er.message); draw(); }
});
(async () => { try { meId = (await api('GET', '/api/me')).id; await load(); } catch (er) { if (er.message !== 'oturum') note(er.message); } })();
