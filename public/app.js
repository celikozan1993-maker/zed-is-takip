'use strict';
// ZED iş takip paneli. Hangi işin kime göründüğüne sunucu karar verir; burası yalnız gelen veriyi çizer.
let me = null, jobs = [], STAGES = [], TPL = {};
let tab = 'pano', flt = '', q = '', openId = null, wz = null;
const $ = (id) => document.getElementById(id);
const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const iso = (d) => d.toISOString().slice(0, 10);
const today = () => iso(new Date());
const plus = (n) => { const d = new Date(); d.setDate(d.getDate() + n); return iso(d); };
const fmt = (s) => { const [, m, d] = s.split('-'); return d + '.' + m; };
const when = (s) => new Date(s).toLocaleString('tr-TR', { day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit' });
const full = () => me && (me.role === 'admin' || me.role === 'idari');
const find = (id) => jobs.find((j) => j.id === id);
const active = (j) => j.st < 5;
const isLate = (j) => active(j) && j.teslim < today();

async function api(method, url, body) {
  const r = await fetch(url, { method, headers: { 'Content-Type': 'application/json', 'X-ZED': '1' }, body: body === undefined ? undefined : JSON.stringify(body) });
  if (r.status === 401) { location.href = '/giris'; throw new Error('oturum'); }
  const j = await r.json().catch(() => ({}));
  if (!r.ok) throw new Error(j.error || 'İşlem yapılamadı.');
  return j;
}
function put(job) { const i = jobs.findIndex((x) => x.id === job.id); if (i >= 0) jobs[i] = job; else jobs.push(job); }
function toast(t) { alert(t); }

// --- filtreler -------------------------------------------------------------------------
const FLT = {
  aktif: ['Aktif iş', (j) => active(j)],
  geciken: ['Geciken', (j) => isLate(j)],
  hafta: ['Bu hafta teslim', (j) => active(j) && j.teslim >= today() && j.teslim <= plus(7)],
  montaj: ['Montaja hazır', (j) => j.st === 4],
  teslim: ['Teslim edilen', (j) => j.st === 5],
};
const match = (j) => (!flt || FLT[flt][1](j)) && (!q || [j.musteri, j.is, j.adres, j.tur].join(' ').toLowerCase().includes(q.toLowerCase()));
const firstStage = () => (full() ? 0 : 3);

function kpis() {
  const keys = ['aktif', 'geciken', 'hafta', 'montaj', 'teslim'];
  $('kpis').innerHTML = keys.map((k) => {
    const n = jobs.filter(FLT[k][1]).length;
    return `<button type="button" class="kpi ${k === 'geciken' && n ? 'bad' : ''} ${flt === k ? 'sel' : ''}" data-kpi="${k}" aria-pressed="${flt === k}"><b>${n}</b><span>${FLT[k][0]}</span></button>`;
  }).join('') + (flt ? `<div class="fchip">Filtre: <b>${FLT[flt][0]}</b><button type="button" data-kpi="${flt}">× Kaldır</button></div>` : '');
}
function tabsR() {
  $('tabs').innerHTML = [['pano', 'Pano'], ['liste', 'Liste'], ['takvim', 'Takvim']].map((t) => `<button type="button" role="tab" data-tab="${t[0]}" aria-selected="${tab === t[0]}">${t[1]}</button>`).join('');
}
function bcard(j) {
  const n = j.check.filter((c) => c.ok).length;
  return `<button class="bc" type="button" data-open="${j.id}"><span class="tag">${esc(j.tur)}${j.oncelik === 'Acil' ? ' · ACİL' : ''}</span><h4>${esc(j.is)}</h4><span class="bm">${esc(j.musteri)}</span>${j.gecikme && isLate(j) ? `<span class="bm" style="color:var(--red)">Neden: ${esc(j.gecikme)}</span>` : ''}<span class="bf"><span class="due ${isLate(j) ? 'late' : ''}">${isLate(j) ? 'Gecikti · ' : 'Teslim '}${fmt(j.teslim)}</span><span>${n}/${j.check.length}</span></span></button>`;
}
function zero() {
  return `<div class="zero"><b>Henüz iş yok</b><p>${full() ? 'İlk kaydı açmak için “+ Yeni iş” düğmesine bas.' : 'Üretim aşamasına gelen işler burada görünür.'}</p>${full() ? '<button class="btn" type="button" data-new="1">+ Yeni iş</button>' : ''}</div>`;
}
function board() {
  if (!jobs.length) return zero();
  const v = jobs.filter(match);
  return '<div class="board">' + STAGES.map((s, i) => {
    if (i < firstStage()) return '';
    const L = v.filter((j) => j.st === i).sort((a, b) => a.teslim.localeCompare(b.teslim));
    return `<section class="col s${i}"><h3>${esc(s)}<i>${L.length}</i></h3>${L.length ? L.map(bcard).join('') : '<div class="empty">İş yok</div>'}</section>`;
  }).join('') + '</div>';
}
function list() {
  if (!jobs.length) return zero();
  const v = jobs.filter(match).sort((a, b) => (a.st === 5) - (b.st === 5) || a.teslim.localeCompare(b.teslim));
  return `<div class="tblw"><table class="tbl"><thead><tr><th>İş</th><th>Müşteri</th><th>Aşama</th><th>Teslim</th><th>Ölçü</th></tr></thead><tbody>${v.map((j) => `<tr data-open="${j.id}"><td><b>${esc(j.is)}</b><div class="tag">${esc(j.tur)}</div></td><td>${esc(j.musteri)}<div class="bm">${esc(j.adres)}</div></td><td><span class="pill p${j.st}">${esc(STAGES[j.st])}</span></td><td class="due ${isLate(j) ? 'late' : ''}"><b>${fmt(j.teslim)}</b>${isLate(j) ? ' gecikti' : ''}</td><td>${esc(j.olcu)}</td></tr>`).join('')}</tbody></table></div>${v.length ? '' : '<div class="empty">Bu filtreye uygun iş yok.</div>'}`;
}
function cal() {
  if (!jobs.length) return zero();
  const v = jobs.filter(match).filter(active).sort((a, b) => a.teslim.localeCompare(b.teslim));
  const late = v.filter(isLate), g = {};
  v.filter((j) => !isLate(j)).forEach((j) => (g[j.teslim] = g[j.teslim] || []).push(j));
  let h = '<div class="cal">';
  if (late.length) h += `<div class="day late"><h3>Geciken<small>${late.length} iş</small></h3><div class="dl">${late.map(bcard).join('')}</div></div>`;
  Object.keys(g).sort().forEach((d) => { const dt = new Date(d + 'T12:00:00'); h += `<div class="day"><h3>${dt.toLocaleDateString('tr-TR', { weekday: 'long' })}<small>${dt.toLocaleDateString('tr-TR', { day: 'numeric', month: 'long' })}</small></h3><div class="dl">${g[d].map(bcard).join('')}</div></div>`; });
  if (!v.length) h += '<div class="empty">Bu filtreye uygun aktif iş yok.</div>';
  return h + '</div>';
}
const viewHtml = () => (tab === 'pano' ? board() : tab === 'liste' ? list() : cal());
function render() { kpis(); tabsR(); $('view').innerHTML = viewHtml(); if (openId) drawer(); }

// --- iş detayı -------------------------------------------------------------------------
function fileList(j, kind) {
  return j.files.filter((f) => f.kind === kind).map((f) => f.mime === 'application/pdf'
    ? `<div class="fileline">PDF: <a href="/files/${f.id}" target="_blank" rel="noopener">${esc(f.name)}</a></div>`
    : `<a href="/files/${f.id}" target="_blank" rel="noopener"><img src="/files/${f.id}" alt="${esc(f.name)}" style="width:96px;height:96px;object-fit:cover;border:1px solid var(--line)"></a>`).join('');
}
function drawer() {
  const j = find(openId); if (!j) { closeSheet(); return; }
  const done = j.st === 5, nFoto = j.files.filter((f) => f.kind === 'foto').length, nMock = j.files.filter((f) => f.kind === 'mockup').length;
  const F = full();
  let act = '';
  if (j.st === 1 && F) act = `<h5>Tasarım ve müşteri okeyi</h5>${nMock ? '' : '<div class="sub">Önce tasarımı (fotoğraf ya da PDF) aşağıdan yükle. Mockup üretime düşünce üretim personeli işi görür.</div>'}<label>Okey notu (mail tarihi, kim onayladı)<input id="okn" type="text" placeholder="örn. Mail 22.12" value="${esc(j.okey)}"></label><div class="row"><button class="btn" type="button" data-act="okey">Okey alındı olarak kaydet</button></div>`;
  else if (j.st === 2 && F) act = `<h5>Üretime ver</h5><div class="sub">Üretime verince iş üretim ve montaj personelinin ekranına düşer.</div><div class="row"><button class="btn" type="button" data-act="next" ${nMock ? '' : 'disabled'}>Üretime ver</button>${nMock ? '' : '<span class="sub">Önce tasarım dosyası yükle</span>'}</div>`;
  else if (j.st === 3) act = `<h5>Üretim</h5><div class="row"><button class="btn" type="button" data-act="next">Üretim hazır, montaja ver</button></div>`;
  else if (j.st === 4) act = `<h5>Montaj ve teslim</h5><label>Montaj fotoğrafı (teslim için zorunlu)<input type="file" accept="image/*" data-up="foto"></label><div class="row"><button class="btn" type="button" data-act="next" ${nFoto ? '' : 'disabled'}>Teslim edildi</button>${nFoto ? '' : '<span class="sub">Önce fotoğraf ekle</span>'}</div>`;
  else if (j.st < 3 && F) act = `<h5>Sıradaki adım</h5><div class="row"><button class="btn" type="button" data-act="next">${esc(STAGES[j.st + 1])} aşamasına geç</button></div>`;
  else if (done) act = '<h5>Teslim edildi</h5><div class="sub">Bu iş tamamlandı.</div>';
  const chk = j.check.map((c, i) => `<label class="chk ${c.ok ? 'ok' : ''}"><input type="checkbox" data-chk="${i}" ${c.ok ? 'checked' : ''}><span>${esc(c.t)}</span></label>`).join('');
  const photos = fileList(j, 'foto'), mocks = fileList(j, 'mockup');
  $('sheet').innerHTML = `
 <div class="sh"><div><span class="tag">${esc(j.tur)} · ${esc(j.musteri)}${j.oncelik === 'Acil' ? ' · ACİL' : ''}</span><h2>${esc(j.is)}</h2><div class="sub">${esc(j.adres)}</div></div><button class="x" type="button" data-close="1" aria-label="Kapat">×</button></div>
 <div class="stp ${done ? 'd' : ''}" style="grid-template-columns:repeat(${6 - firstStage()},1fr)">${STAGES.map((s, i) => (i < firstStage() ? '' : `<div class="${i <= j.st ? 'on' : ''}">${esc(s)}</div>`)).join('')}</div>
 ${act ? `<div class="box">${act}</div>` : ''}
 <div class="box"><h5>İş bilgisi</h5><div class="info"><div>Ölçü<b>${esc(j.olcu || '—')}</b></div><div>Adet<b>${esc(j.adet)}</b></div><div>Teslim<b style="${isLate(j) ? 'color:var(--red)' : ''}">${fmt(j.teslim)}${isLate(j) ? ' (gecikti)' : ''}</b></div>${F ? `<div>Okey<b>${esc(j.okey || 'Henüz yok')}</b></div>` : ''}<div>Montaj<b>${j.montaj ? 'Gerekli' : 'Gerekmiyor'}${j.vinc ? ' · vinç/iskele' : ''}</b></div></div></div>
 ${F && (j.yetkili || j.telefon) ? `<div class="box"><h5>Müşteri</h5><div class="info"><div>Yetkili<b>${esc(j.yetkili || '—')}</b></div><div>Telefon<b>${j.telefon ? `<a href="tel:${esc(j.telefon)}">${esc(j.telefon)}</a>` : '—'}</b></div></div></div>` : ''}
 ${isLate(j) ? `<div class="box" style="border-color:var(--red)"><h5 style="color:var(--red)">Gecikme nedeni</h5><textarea id="gn" placeholder="Neden gecikti? (malzeme gelmedi, müşteri revize istedi, ...)">${esc(j.gecikme)}</textarea></div>` : ''}
 <div class="box"><h5>Üretim kontrol listesi (${j.check.filter((c) => c.ok).length}/${j.check.length})</h5><div>${chk}</div><div class="row" style="flex-wrap:nowrap"><input id="ckn" type="text" maxlength="120" placeholder="Madde ekle (örn. Folyo, paslanmaz)" style="flex:1"><button class="btn ghost sm" type="button" data-act="ckadd">Ekle</button></div></div>
 <div class="box"><h5>Notlar</h5><textarea id="nt" placeholder="İş notu">${esc(j.notlar)}</textarea></div>
 <div class="box"><h5>Tasarım / mockup</h5>${mocks || '<div class="sub">Henüz yüklenmedi.</div>'}${F ? '<label>Tasarım ekle (fotoğraf ya da PDF)<input type="file" accept="image/*,application/pdf" data-up="mockup"></label>' : ''}</div>
 ${photos ? `<div class="box"><h5>Montaj fotoğrafları</h5><div class="photos">${photos}</div></div>` : ''}
 <div class="box"><h5>Geçmiş</h5><ul class="hist">${j.log.slice().reverse().map((l) => `<li><b>${esc(when(l.at))}</b> · ${esc(l.by)} · ${esc(l.text)}</li>`).join('')}</ul></div>
 <div class="row">${F && j.st > 0 ? '<button class="btn ghost sm" type="button" data-act="prev">Bir aşama geri al</button>' : ''}${me.role === 'admin' ? '<button class="btn ghost sm" type="button" data-act="del">İşi sil</button>' : ''}</div>`;
}
function openSheet(id) { openId = id; $('veil').hidden = false; drawer(); }
function closeSheet() { wz = null; openId = null; $('veil').hidden = true; $('sheet').innerHTML = ''; }

// --- yeni iş sihirbazı (4 adım) ---------------------------------------------------------
const WZ = ['Müşteri', 'İş bilgisi', 'Teslim', 'Özet'];
function wzNew() { wz = { step: 0, err: '', busy: false, d: { musteri: '', yetkili: '', telefon: '', is: '', tur: 'Kutu harf', adet: 1, olcu: '', adres: '', teslim: plus(10), montaj: true, vinc: false, oncelik: 'Normal', not: '' } }; }
function wzBody() {
  const d = wz.d, sp = wz.step;
  if (sp === 0) {
    const ms = [...new Set(jobs.map((j) => j.musteri))];
    return `<label>Müşteri (var olanı seç ya da yeni yaz)<input id="w_musteri" type="text" list="mlist" value="${esc(d.musteri)}" autocomplete="off"></label><datalist id="mlist">${ms.map((m) => `<option value="${esc(m)}">`).join('')}</datalist>
  <div class="form"><label>Yetkili kişi<input id="w_yetkili" type="text" value="${esc(d.yetkili)}"></label><label>Telefon<input id="w_telefon" type="text" inputmode="tel" value="${esc(d.telefon)}"></label></div>
  <div class="sub">Kayıtlı bir müşteri seçersen yetkili ve telefon otomatik gelir.</div>`;
  }
  if (sp === 1) return `<label>İş adı<input id="w_is" type="text" placeholder="örn. Cephe ışıklı kutu harf" value="${esc(d.is)}"></label>
  <div class="form"><label>İş türü<select id="w_tur">${Object.keys(TPL).map((k) => `<option ${k === d.tur ? 'selected' : ''}>${esc(k)}</option>`).join('')}</select></label><label>Adet<input id="w_adet" type="number" min="1" value="${esc(d.adet)}"></label>
  <label class="full">Ölçü<input id="w_olcu" type="text" placeholder="örn. 3 m × 0,6 m" value="${esc(d.olcu)}"></label><label class="full">Montaj adresi<input id="w_adres" type="text" value="${esc(d.adres)}"></label></div>`;
  if (sp === 2) return `<div class="form"><label>Teslim tarihi<input id="w_teslim" type="date" value="${esc(d.teslim)}"></label><label>Öncelik<select id="w_onc">${['Normal', 'Acil'].map((x) => `<option ${x === d.oncelik ? 'selected' : ''}>${x}</option>`).join('')}</select></label></div>
  <label class="tgl"><input id="w_mon" type="checkbox" ${d.montaj ? 'checked' : ''}> Montaj gerekli</label>
  <label class="tgl"><input id="w_vinc" type="checkbox" ${d.vinc ? 'checked' : ''}> Vinç veya iskele gerekli</label>
  <label>Not<textarea id="w_not" placeholder="Keşif notu, müşteri isteği, özel durum">${esc(d.not)}</textarea></label>`;
  return `<dl class="sum"><dt>Müşteri</dt><dd>${esc(d.musteri)}${d.yetkili ? ' · ' + esc(d.yetkili) : ''}${d.telefon ? ' · ' + esc(d.telefon) : ''}</dd>
 <dt>İş</dt><dd>${esc(d.is)} (${esc(d.tur)})</dd><dt>Adet ve ölçü</dt><dd>${esc(d.adet)} adet · ${esc(d.olcu || '—')}</dd><dt>Adres</dt><dd>${esc(d.adres || '—')}</dd>
 <dt>Teslim</dt><dd>${fmt(d.teslim)} · ${esc(d.oncelik)}</dd><dt>Montaj</dt><dd>${d.montaj ? 'Gerekli' : 'Gerekmiyor'}${d.vinc ? ' · vinç/iskele' : ''}</dd><dt>Not</dt><dd>${esc(d.not || '—')}</dd></dl>
 <div class="sub">İş “Sipariş” aşamasında açılır ve ${esc(d.tur)} kontrol listesi otomatik eklenir.</div>`;
}
function wzRender() {
  $('veil').hidden = false; openId = null;
  const last = wz.step === 3;
  $('sheet').innerHTML = `<div class="sh"><div><span class="tag">Adım ${wz.step + 1} / 4</span><h2>Yeni iş</h2></div><button class="x" type="button" data-close="1" aria-label="Kapat">×</button></div>
 <div class="wzbar" style="grid-template-columns:repeat(4,1fr)">${WZ.map((n, i) => `<div class="${i <= wz.step ? 'on' : ''}">${n}</div>`).join('')}</div>
 ${wz.err ? `<div class="err" role="alert">${esc(wz.err)}</div>` : ''}
 <div class="box">${wzBody()}</div>
 <div class="wzn">${wz.step > 0 ? '<button class="btn ghost" type="button" data-wz="back">Geri</button>' : '<span></span>'}<button class="btn" type="button" data-wz="${last ? 'create' : 'next'}" ${wz.busy ? 'disabled' : ''}>${last ? 'İşi oluştur' : 'İleri'}</button></div>`;
}
function wzCheck() {
  const d = wz.d, sp = wz.step;
  if (sp === 0 && !d.musteri.trim()) return 'Müşteri adını yaz.';
  if (sp === 1) { if (!d.is.trim()) return 'İş adını yaz.'; if (!(+d.adet >= 1)) return 'Adet en az 1 olmalı.'; }
  if (sp === 2) { if (!d.teslim) return 'Teslim tarihini seç.'; if (d.teslim < today()) return 'Teslim tarihi geçmişte olamaz.'; }
  return '';
}
async function wzAct(k) {
  if (k === 'back') { wz.err = ''; wz.step = Math.max(0, wz.step - 1); return wzRender(); }
  const e = wzCheck(); if (e) { wz.err = e; return wzRender(); }
  wz.err = '';
  if (k === 'next') { wz.step++; return wzRender(); }
  if (wz.busy) return;
  wz.busy = true; wzRender();
  try {
    const j = await api('POST', '/api/jobs', { ...wz.d, adet: +wz.d.adet });
    put(j); wz = null; tab = 'pano'; flt = ''; render(); openSheet(j.id);
  } catch (er) { wz.busy = false; wz.err = er.message; wzRender(); }
}
function wzInput(t) {
  if (!wz) return false;
  const d = wz.d;
  const map = { w_musteri: 'musteri', w_yetkili: 'yetkili', w_telefon: 'telefon', w_is: 'is', w_tur: 'tur', w_adet: 'adet', w_olcu: 'olcu', w_adres: 'adres', w_teslim: 'teslim', w_onc: 'oncelik', w_not: 'not' };
  if (map[t.id]) {
    d[map[t.id]] = t.value;
    if (t.id === 'w_musteri') {
      const m = jobs.slice().reverse().find((j) => j.musteri === t.value);
      if (m) { const y = $('w_yetkili'), p = $('w_telefon'); if (y && !y.value && m.yetkili) { y.value = m.yetkili; d.yetkili = m.yetkili; } if (p && !p.value && m.telefon) { p.value = m.telefon; d.telefon = m.telefon; } }
    }
    return true;
  }
  if (t.id === 'w_mon') { d.montaj = t.checked; return true; }
  if (t.id === 'w_vinc') { d.vinc = t.checked; return true; }
  return false;
}

// --- olaylar ---------------------------------------------------------------------------
async function run(fn) { try { await fn(); } catch (e) { if (e.message !== 'oturum') toast(e.message); render(); } }
document.addEventListener('click', (e) => {
  const t = e.target;
  if (t.id === 'veil') return closeSheet();
  if (t.closest('[data-close]')) return closeSheet();
  const kp = t.closest('[data-kpi]');
  if (kp) { const k = kp.dataset.kpi; flt = flt === k ? '' : k; if (flt && tab === 'pano') tab = 'liste'; return render(); }
  const tb = t.closest('[data-tab]'); if (tb) { tab = tb.dataset.tab; return render(); }
  if (t.closest('[data-new]')) { if (full()) { wzNew(); wzRender(); } return; }
  const w = t.closest('[data-wz]'); if (w) return wzAct(w.dataset.wz);
  const o = t.closest('[data-open]'); if (o) return openSheet(+o.dataset.open);
  if (t.id === 'logout') return run(async () => { await api('POST', '/api/logout'); location.href = '/giris'; });
  if (t.id === 'pw') return pwDialog();
  const a = t.closest('[data-act]'); if (!a || !openId) return;
  const id = openId, k = a.dataset.act;
  run(async () => {
    if (k === 'next') put(await api('POST', `/api/jobs/${id}/advance`, {}));
    else if (k === 'okey') put(await api('POST', `/api/jobs/${id}/advance`, { okey: ($('okn') || {}).value || '' }));
    else if (k === 'prev') put(await api('POST', `/api/jobs/${id}/back`, {}));
    else if (k === 'ckadd') { const v = ($('ckn') || {}).value || ''; if (!v.trim()) return; put(await api('POST', `/api/jobs/${id}/check`, { add: v })); }
    else if (k === 'del') {
      if (!a.dataset.sure) { a.dataset.sure = '1'; a.textContent = 'Silmek için tekrar bas'; return; }
      await api('DELETE', `/api/jobs/${id}`); jobs = jobs.filter((x) => x.id !== id); closeSheet();
    }
    render();
  });
});
document.addEventListener('change', (e) => {
  const t = e.target;
  if (wzInput(t)) { if (t.id === 'w_tur' || t.type === 'checkbox') { /* değer zaten alındı */ } return; }
  if (!openId) return;
  const id = openId;
  if (t.dataset.chk !== undefined) return run(async () => { put(await api('POST', `/api/jobs/${id}/check`, { toggle: +t.dataset.chk, ok: t.checked })); render(); });
  if (t.id === 'nt') return run(async () => { put(await api('PATCH', `/api/jobs/${id}`, { notlar: t.value })); });
  if (t.id === 'gn') return run(async () => { put(await api('PATCH', `/api/jobs/${id}`, { gecikme: t.value })); render(); });
  if (t.type === 'file' && t.files[0]) {
    const f = t.files[0], kind = t.dataset.up;
    if (f.size > 8 * 1024 * 1024) { t.value = ''; return toast('Dosya en çok 8 MB olabilir.'); }
    const rd = new FileReader();
    rd.onload = () => run(async () => { put(await api('POST', `/api/jobs/${id}/files`, { kind, name: f.name, data: String(rd.result).split(',')[1] })); render(); });
    rd.readAsDataURL(f);
  }
});
document.addEventListener('input', (e) => {
  if (wzInput(e.target)) return;
  if (e.target.id === 'q') { q = e.target.value.trim(); $('view').innerHTML = viewHtml(); }
});
document.addEventListener('keydown', (e) => { if (e.key === 'Escape') closeSheet(); });

function pwDialog() {
  openId = null; $('veil').hidden = false;
  $('sheet').innerHTML = `<div class="sh"><div><h2>Parolayı değiştir</h2></div><button class="x" type="button" data-close="1" aria-label="Kapat">×</button></div>
  <form id="pwf" class="box"><div id="pwm" class="msg err" hidden></div><label>Mevcut parola<input id="p0" type="password" autocomplete="current-password" required></label><label>Yeni parola (en az 8 karakter)<input id="p1" type="password" autocomplete="new-password" required></label><button class="btn" type="submit">Kaydet</button></form>`;
  $('pwf').addEventListener('submit', async (e) => {
    e.preventDefault(); const m = $('pwm');
    try { await api('POST', '/api/password', { current: $('p0').value, password: $('p1').value }); closeSheet(); toast('Parola değişti.'); }
    catch (er) { m.textContent = er.message; m.hidden = false; }
  });
}

async function refresh() {
  if (openId || wz || document.hidden) return;   // açık pencereyi bozma
  try { jobs = await api('GET', '/api/jobs'); render(); } catch { /* ağ yoksa bir sonraki turda */ }
}
async function init() {
  me = await api('GET', '/api/me'); STAGES = me.stages; TPL = me.templates;
  jobs = await api('GET', '/api/jobs');
  $('who').innerHTML = `<div>${esc(me.name)}<small>${esc(me.roleName)}</small></div>${me.role === 'admin' ? '<a href="/yonetim">Kullanıcılar</a>' : ''}<button type="button" id="pw">Parola</button><button type="button" id="logout">Çıkış</button>`;
  $('newbtn').hidden = !full();
  render();
  setInterval(refresh, 30000);
}
init().catch((e) => { if (e.message !== 'oturum') document.body.insertAdjacentHTML('afterbegin', `<div class="msg err">${esc(e.message)}</div>`); });
