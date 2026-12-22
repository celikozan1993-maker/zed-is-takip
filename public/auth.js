'use strict';
const f = document.getElementById('f'), m = document.getElementById('m');
const reg = location.pathname === '/kayit';
function show(t, ok) { m.textContent = t; m.className = 'msg ' + (ok ? 'ok' : 'err'); m.hidden = false; }
f.addEventListener('submit', async (e) => {
  e.preventDefault();
  const btn = f.querySelector('button'); btn.disabled = true; m.hidden = true;
  const v = (id) => (document.getElementById(id) || {}).value || '';
  const body = reg ? { name: v('name'), username: v('username'), password: v('password'), password2: v('password2') } : { username: v('username'), password: v('password') };
  try {
    const r = await fetch(reg ? '/api/register' : '/api/login', { method: 'POST', headers: { 'Content-Type': 'application/json', 'X-ZED': '1' }, body: JSON.stringify(body) });
    const j = await r.json().catch(() => ({}));
    if (!r.ok) { show(j.error || 'İşlem yapılamadı.'); btn.disabled = false; return; }
    if (reg) { f.reset(); show('Kaydın alındı. Yönetici onaylayınca giriş yapabilirsin.', true); btn.disabled = false; }
    else location.href = '/';
  } catch { show('Sunucuya ulaşılamadı. Bağlantını kontrol et.'); btn.disabled = false; }
});
