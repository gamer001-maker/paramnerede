'use strict';
const KEY = 'maas-v1';
const CATS = { 'Yakıt':'#E4632A', 'Yemek':'#B88400', 'Abonelik':'#2F6FB0', 'Market':'#2E8B6A', 'Fatura':'#7A55A8', 'Esnek Hesap':'#B23A5A', 'Diğer':'#6B7C77' };
const app = document.getElementById('app');

/* ---------- veri ---------- */
function load() {
  try {
    const d = JSON.parse(localStorage.getItem(KEY));
    if (d && d.items && d.series && d.cash) return d;
  } catch (e) {}
  return { cash: {}, items: [], series: [] };
}
let db = load();
function save() {
  try { localStorage.setItem(KEY, JSON.stringify(db)); }
  catch (e) { alert('Kaydedilemedi: telefonda yer olmayabilir ya da tarayıcı gizli modda.'); }
}

const pad = n => String(n).padStart(2, '0');
const today = () => { const d = new Date(); return `${d.getFullYear()}-${pad(d.getMonth()+1)}-${pad(d.getDate())}`; };
const thisMonth = () => today().slice(0, 7);
function shift(m, n) { const [y, mo] = m.split('-').map(Number); const d = new Date(y, mo-1+n, 1); return `${d.getFullYear()}-${pad(d.getMonth()+1)}`; }
const daysIn = m => { const [y, mo] = m.split('-').map(Number); return new Date(y, mo, 0).getDate(); };
const monthName = (m, o = { month:'long', year:'numeric' }) => new Date(m + '-01T12:00:00').toLocaleDateString('tr-TR', o);
const money = n => n.toLocaleString('tr-TR', { maximumFractionDigits: 2 }) + ' ₺';
const uid = () => Date.now().toString(36) + Math.random().toString(36).slice(2, 7);
const esc = s => String(s).replace(/[&<>"']/g, c => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const sum = list => Math.round(list.reduce((t, x) => t + x.amount, 0) * 100) / 100;

function parseAmount(s) {
  s = s.replace(/[\s₺]/g, '');
  if (/^\d{1,3}(\.\d{3})+(,\d{1,2})?$/.test(s)) s = s.replace(/\./g, '');
  s = s.replace(',', '.');
  return /^\d+(\.\d{1,2})?$/.test(s) ? Number(s) : NaN;
}

/* Esnek hesap (KMH): aylık azami faiz (TCMB). Oran değişince buraya yeni satır ekle. */
const KMH_RATES = [['0000-00', 4.25], ['2026-12', 4.08]];
const KMH_TAX = 1.30;                                 // %15 KKDF + %15 BSMV
const autoRate = m => KMH_RATES.filter(r => r[0] <= m).pop()[1];
const interest = (debt, rate) => Math.round(debt * rate * KMH_TAX) / 100;
const percent = r => '%' + r.toLocaleString('tr-TR', { maximumFractionDigits: 2 });

/* Bir ayın kayıtları: tek seferlikler + o ay geçerli olan tekrarlayanlar */
function entries(m) {
  const list = db.items.filter(i => i.month === m).map(i => ({ ...i, rec: false }));
  for (const s of db.series) {
    if (m < s.start || (s.end && m >= s.end) || s.skip.includes(m) || m > thisMonth()) continue;
    const v = s.versions.filter(v => v.from <= m).pop();
    const k = v && v.kmh;
    const amount = k && !k.manual ? interest(k.debt, k.rate == null ? autoRate(m) : k.rate) : v && v.amount;
    if (v) list.push({ id: s.id, month: m, cat: v.cat, kmh: k, amount, note: v.note, day: Math.min(v.day, daysIn(m)), rec: true });
  }
  return list.sort((a, b) => b.day - a.day);
}
function byCat(list) {
  const t = {};
  for (const e of list) t[e.cat] = Math.round(((t[e.cat] || 0) + e.amount) * 100) / 100;
  return t;
}

function removeEntry(e, onlyThisMonth) {
  if (!e.rec) { db.items = db.items.filter(i => i.id !== e.id); return; }
  const s = db.series.find(s => s.id === e.id);
  if (onlyThisMonth) s.skip.push(e.month);
  else if (e.month <= s.start) db.series = db.series.filter(x => x !== s);
  else s.end = e.month;
}

function upsert(old, data, rec) {
  const { month, ...v } = data;
  if (old && old.rec && rec) {                       // tekrarlayanı bu aydan itibaren değiştir
    const s = db.series.find(s => s.id === old.id);
    s.versions = s.versions.filter(x => x.from < old.month).concat({ from: old.month, ...v });
    return;
  }
  if (old) removeEntry(old, false);
  if (rec) db.series.push({ id: uid(), start: month, end: null, skip: [], versions: [{ from: month, ...v }] });
  else db.items.push({ id: uid(), month, ...v });
}

/* ---------- ekranlar ---------- */
let month = thisMonth();
let view = { name: 'home' };

function go(next) { history.pushState(next, ''); view = next; render(); }
function back() { history.back(); }
addEventListener('popstate', e => { view = e.state || { name: 'home' }; render(); });

const $ = s => app.querySelector(s);
const on = (s, fn) => app.querySelectorAll(s).forEach(el => el.addEventListener('click', () => fn(el)));

const monthBar = () => `<div class="top">
  <button class="sq" id="prev" aria-label="Önceki ay">‹</button>
  <h1>${monthName(month)}</h1>
  <button class="sq" id="next" aria-label="Sonraki ay" ${month >= thisMonth() ? 'disabled' : ''}>›</button></div>`;
function bindMonthBar() {
  on('#prev', () => { month = shift(month, -1); render(); });
  on('#next', () => { month = shift(month, 1); render(); });
}
const header = t => `<div class="top" style="justify-content:flex-start"><button class="sq" id="back" aria-label="Geri">‹</button><h1>${t}</h1></div>`;

function diffText(now, before) {
  const d = Math.round((now - before) * 100) / 100;
  if (!d) return '<span class="muted">aynı</span>';
  return d > 0 ? `<span class="up">▲ ${money(d)} fazla</span>` : `<span class="down">▼ ${money(-d)} az</span>`;
}

function home() {
  const list = entries(month), total = sum(list), cash = db.cash[month];
  const cats = Object.entries(byCat(list)).sort((a, b) => b[1] - a[1]);
  const prev = entries(shift(month, -1));
  app.innerHTML = monthBar() + `
  <section class="hero">
    <small>${cash == null ? 'Toplam harcama' : cash - total < 0 ? 'Eksideyiz' : 'Kalan'}</small>
    <div class="big">${money(cash == null ? total : Math.round((cash - total) * 100) / 100)}</div>
    <div class="row"><button id="cash">${cash == null ? '+ Nakit (maaş) yaz' : 'Nakit ' + money(cash)}</button><span>Harcama ${money(total)}</span></div>
  </section>
  <section class="card">
    <h2>Maaşım nereye gidiyor?</h2>
    ${cats.length ? cats.map(([c, a]) => `<div><div class="line"><span>${esc(c)}</span><b>${money(a)}</b></div>
      <div class="bar"><i style="width:${a / total * 100}%;background:${CATS[c] || CATS['Diğer']}"></i></div></div>`).join('')
      : '<span class="muted">Bu ay henüz harcama yok.</span>'}
  </section>
  <button class="card" id="compare" style="border:0;text-align:left;gap:6px">
    <b>Aylarla karşılaştır ›</b>
    <span>${prev.length ? 'Geçen aya göre ' + diffText(total, sum(prev)) : '<span class="muted">Geçen ayda kayıt yok</span>'}</span>
  </button>
  <button class="secondary" id="list">Kayıtlar (${list.length})</button>
  <div class="fixed"><div><button class="primary" id="add">+ Harcama ekle</button></div></div>`;
  bindMonthBar();
  on('#add', () => go({ name: 'form' }));
  on('#cash', () => go({ name: 'list' }));
  on('#list', () => go({ name: 'list' }));
  on('#compare', () => go({ name: 'compare' }));
}

function listView() {
  const list = entries(month), cash = db.cash[month], last = db.cash[shift(month, -1)];
  app.innerHTML = header(monthName(month)) + `
  <form class="card" id="cashForm" style="gap:10px">
    <label class="f">Nakit: bu ay elime geçen (₺)
      <input type="text" class="amount" id="cashInput" inputmode="decimal" autocomplete="off" value="${cash == null ? '' : String(cash).replace('.', ',')}"></label>
    ${cash == null && last != null ? `<button type="button" class="secondary" id="useLast">Geçen ayki gibi: ${money(last)}</button>` : ''}
    <p class="error" id="err" role="alert"></p>
    <button class="primary">Nakdi kaydet</button>
  </form>
  <h2>Harcamalar</h2>
  <span class="muted">Düzeltmek ya da silmek için kayda dokun.</span>
  ${list.map((e, i) => `<button class="item" data-i="${i}"><span><b>${esc(e.cat)}</b><br>
    <span class="muted">${e.day} ${monthName(month, { month:'long' })}${e.kmh ? ' · borç ' + money(e.kmh.debt) : ''}${e.rec ? ' · her ay ↻' : ''}${e.note ? ' · ' + esc(e.note) : ''}</span></span><b>${money(e.amount)}</b></button>`).join('') || '<span class="muted">Kayıt yok.</span>'}
  <div class="fixed"><div><button class="primary" id="add">+ Harcama ekle</button></div></div>`;
  on('#back', back);
  on('#add', () => go({ name: 'form' }));
  on('#useLast', () => { db.cash[month] = last; save(); render(); });
  on('[data-i]', el => go({ name: 'form', id: list[el.dataset.i].id }));
  $('#cashForm').addEventListener('submit', ev => {
    ev.preventDefault();
    const raw = $('#cashInput').value.trim(), n = parseAmount(raw);
    if (!raw) delete db.cash[month];
    else if (isNaN(n)) { $('#err').textContent = 'Geçerli bir tutar yaz.'; return; }
    else db.cash[month] = n;
    save(); back();
  });
}

function form() {
  const old = view.id ? entries(month).find(e => e.id === view.id) : null;
  if (view.id && !old) { view = { name: 'home' }; return home(); }
  let cat = old ? old.cat : null;
  const k = old && old.kmh;
  let manual = !!(k && k.manual);
  const date = old ? `${month}-${pad(old.day)}` : month === thisMonth() ? today() : `${month}-${pad(daysIn(month))}`;
  app.innerHTML = header(old ? 'Harcamayı düzenle' : 'Harcama ekle') + `
  <form id="f" style="display:flex;flex-direction:column;gap:14px" novalidate>
    <label class="f" id="amountBox"><span id="amountLabel">Tutar (₺)</span><input type="text" class="amount" id="amount" inputmode="decimal" autocomplete="off" value="${old ? String(old.amount).replace('.', ',') : ''}"></label>
    <div class="chips" role="group" aria-label="Kategori">${Object.keys(CATS).map(c => `<button type="button" data-cat="${c}" aria-pressed="${c === cat}">${c}</button>`).join('')}</div>
    <div id="kmh" hidden style="display:flex;flex-direction:column;gap:14px">
      <label class="f">Toplam esnek hesap borcu (₺)<input type="text" class="amount" id="debt" inputmode="decimal" autocomplete="off" value="${k ? String(k.debt).replace('.', ',') : ''}"></label>
      <label class="switch"><span><b id="autoLabel"></b><br><span class="muted">Kapatırsan oranı kendin yazarsın</span></span><input type="checkbox" id="auto" ${k && k.rate != null ? '' : 'checked'}></label>
      <label class="f" id="rateBox">Aylık faiz oranı (%)<input type="text" id="rate" inputmode="decimal" autocomplete="off" value="${k && k.rate != null ? String(k.rate).replace('.', ',') : ''}"></label>
      <span class="muted">30 günlük faiz, vergiler (KKDF + BSMV) dahil. Tahminidir; aşağıdaki tutarı elle değiştirebilirsin.</span>
    </div>
    <label class="f">Tarih<input type="date" id="date" value="${date}" ${old && old.rec ? `min="${month}-01" max="${month}-${daysIn(month)}"` : `max="${today()}"`}></label>
    <label class="f">Not (istersen)<input type="text" id="note" maxlength="60" value="${old ? esc(old.note) : ''}"></label>
    <label class="switch"><span><b>Her ay kesin ödeniyor</b><br><span class="muted">Sonraki aylara kendiliğinden eklenir</span></span><input type="checkbox" id="rec" ${old && old.rec ? 'checked' : ''}></label>
    ${old && old.rec ? '<span class="muted">Değişiklik bu aydan itibaren geçerli olur, önceki aylar aynı kalır.</span>' : ''}
    <p class="error" id="err" role="alert"></p>
    <button class="primary">Kaydet</button>
    ${old ? (old.rec
      ? '<button type="button" class="secondary danger" id="delOne">Sadece bu aydan sil</button><button type="button" class="secondary danger" id="delAll">Bu aydan itibaren sil</button>'
      : '<button type="button" class="secondary danger" id="del">Sil</button>') : ''}
  </form>`;
  on('#back', back);
  const isKmh = () => cat === 'Esnek Hesap';
  const formMonth = () => ($('#date').value || date).slice(0, 7);
  const rateNow = () => $('#auto').checked ? autoRate(formMonth()) : parseAmount($('#rate').value.replace('%', ''));
  function calc() {
    $('#autoLabel').textContent = 'Hazır faiz: aylık ' + percent(autoRate(formMonth()));
    $('#rateBox').hidden = $('#auto').checked;
    if (!isKmh() || manual) return;
    const debt = parseAmount($('#debt').value), rate = rateNow();
    $('#amount').value = debt > 0 && rate >= 0 ? String(interest(debt, rate)).replace('.', ',') : '';
  }
  function layout() {
    $('#kmh').hidden = !isKmh();
    $('#amountLabel').textContent = isKmh() ? 'Aylık gidere eklenecek faiz (₺)' : 'Tutar (₺)';
    if (isKmh()) $('#kmh').after($('#amountBox')); else $('#f').prepend($('#amountBox'));
    calc();
  }
  on('[data-cat]', el => {
    const was = isKmh();
    cat = el.dataset.cat; app.querySelectorAll('[data-cat]').forEach(b => b.setAttribute('aria-pressed', b === el));
    if (was !== isKmh()) {
      manual = false;
      if (was) $('#amount').value = '';
      if (!old) $('#rec').checked = isKmh();          // borç faizi her ay işler
    }
    layout();
  });
  // borç ya da oran değişirse yeniden hesapla; tutar elle yazılırsa ona dokunma
  for (const id of ['#debt', '#rate', '#auto']) $(id).addEventListener('input', () => { manual = false; calc(); });
  $('#date').addEventListener('input', calc);
  $('#amount').addEventListener('input', () => { manual = isKmh() && $('#amount').value.trim() !== ''; });
  layout();
  const remove = (one, msg) => { if (confirm(msg)) { removeEntry(old, one); save(); back(); } };
  on('#del', () => remove(false, 'Bu kayıt silinsin mi?'));
  on('#delOne', () => remove(true, 'Sadece bu ayki ödeme silinsin mi?'));
  on('#delAll', () => remove(false, 'Bu ay ve sonraki aylardan silinsin mi?'));
  $('#f').addEventListener('submit', ev => {
    ev.preventDefault();
    const amount = parseAmount($('#amount').value), d = $('#date').value;
    const fail = t => { $('#err').textContent = t; };
    if (!cat) return fail('Kategori seç.');
    let kmh = null;
    if (isKmh()) {
      const debt = parseAmount($('#debt').value), rate = rateNow();
      if (!(debt > 0)) return fail('Borç tutarını yaz.');
      if (!(rate >= 0)) return fail('Geçerli bir faiz oranı yaz.');
      kmh = { debt, rate: $('#auto').checked ? null : rate, manual };
    }
    if (!(amount > 0)) return fail('Geçerli bir tutar yaz.');
    if (!/^\d{4}-\d{2}-\d{2}$/.test(d)) return fail('Tarih seç.');
    if (old && old.rec && d.slice(0, 7) !== month) return fail('Tekrarlayan ödemede tarih bu ayın içinde olmalı.');
    if (d > today() && !(old && old.rec)) return fail('İleri tarihli harcama girilemez.');
    upsert(old, { month: d.slice(0, 7), day: Number(d.slice(8)), cat, amount, kmh, note: $('#note').value.trim() }, $('#rec').checked);
    save();
    month = d.slice(0, 7);
    back();
  });
}

function compare() {
  const months = [5, 4, 3, 2, 1, 0].map(n => shift(month, -n));
  const totals = months.map(m => sum(entries(m))), max = Math.max(...totals, 1);
  const before = entries(shift(month, -1)), now = byCat(entries(month)), prev = byCat(before);
  const cats = [...new Set([...Object.keys(now), ...Object.keys(prev)])].sort((a, b) => (now[b] || 0) - (now[a] || 0));
  const filled = totals.slice(0, 5).filter(t => t > 0);
  const avg = filled.length ? Math.round(sum(filled.map(amount => ({ amount }))) / filled.length) : null;
  const short = n => n >= 1000 ? (n / 1000).toLocaleString('tr-TR', { maximumFractionDigits: 1 }) + 'b' : n.toLocaleString('tr-TR', { maximumFractionDigits: 0 });
  app.innerHTML = header('Karşılaştırma') + monthBar() + `
  <section class="card">
    <h2>Son 6 ay</h2>
    <div class="chart">${months.map((m, i) => `<div class="col ${m === month ? 'now' : ''}"><span>${totals[i] ? short(totals[i]) : '–'}</span>
      <i style="height:${totals[i] / max * 120}px"></i><span>${monthName(m, { month:'short' })}</span></div>`).join('')}</div>
    <span class="muted">${avg == null ? 'Önceki aylarda kayıt yok.' : `Önceki ayların ortalaması ${money(avg)} (kayıtlı ${filled.length} ay)`}</span>
  </section>
  <section class="card">
    <h2>Geçen aya göre</h2>
    ${!before.length ? '<span class="muted">Geçen ayda kayıt yok.</span>' : `
      <div class="line"><b>Toplam</b><span>${diffText(totals[5], totals[4])}</span></div>
      ${cats.map(c => `<div><div class="line"><span>${esc(c)}</span>${diffText(now[c] || 0, prev[c] || 0)}</div>
        <span class="muted">${money(prev[c] || 0)} → ${money(now[c] || 0)}</span></div>`).join('')}`}
    ${month === thisMonth() ? '<span class="muted">Bu ay henüz bitmedi.</span>' : ''}
  </section>`;
  on('#back', back);
  bindMonthBar();
}

function render() {
  ({ home, list: listView, form, compare }[view.name] || home)();
  scrollTo(0, 0);
}

history.replaceState(view, '');
render();
// Uygulama açık kalıp ay değişirse ekranı tazele
document.addEventListener('visibilitychange', () => { if (!document.hidden && view.name === 'home') render(); });
if (navigator.storage && navigator.storage.persist) navigator.storage.persist();
if ('serviceWorker' in navigator) navigator.serviceWorker.register('sw.js');
