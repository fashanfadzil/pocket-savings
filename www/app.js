/* Pocket savings — all data stays in this browser/phone (localStorage), one store per profile. */
{
'use strict';
const $ = i => document.getElementById(i);
const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const pad = n => String(n).padStart(2, '0');
const ds = d => d.getFullYear() + '-' + pad(d.getMonth() + 1) + '-' + pad(d.getDate());
const pd = s => { const [y, m, d] = String(s).split('-').map(Number); return new Date(y, (m || 1) - 1, d || 1); };
const today = () => ds(new Date());
const uid = () => Date.now().toString(36) + Math.random().toString(36).slice(2, 7);
const r2 = n => Math.round((+n || 0) * 100) / 100;
const isNative = !!(window.Capacitor && window.Capacitor.isNativePlatform && window.Capacitor.isNativePlatform());

/* ---------- storage ---------- */
const store = {
  get(k, d) { try { const v = localStorage.getItem(k); return v ? JSON.parse(v) : d; } catch (e) { return d; } },
  set(k, v) { try { localStorage.setItem(k, JSON.stringify(v)); return true; } catch (e) { toast('Could not save: phone storage is full or blocked.'); return false; } },
  del(k) { try { localStorage.removeItem(k); } catch (e) {} }
};
const PK = 'ps-profiles', DK = id => 'ps-data-' + id;
const profiles = () => store.get(PK, []);
const saveProfiles = l => store.set(PK, l);

// Figures from Zakat MAINPP (zakat.mainpp.gov.my), checked 21 Dec 2026. All editable in Zakat settings.
const ZDEF = { gold: '', nisab: 33890, nisabYear: 2026, self: 9000, spouse: 3000, child: 1000, epf: 11, uruf: 250, f1: 10, f2: 15, f3: 25 };
const blank = () => ({ goals: {}, tx: {}, rem: {}, zin: {}, inc: {}, bills: {}, set: { cur: 'MYR', budget: 0, z: { ...ZDEF } } });
let S = null, prof = null;
function load(p) { prof = p; const d = store.get(DK(p.id), null) || blank(); S = { ...blank(), ...d }; S.set = { ...blank().set, ...d.set }; S.set.z = { ...ZDEF, ...(d.set && d.set.z) }; S.inc = S.inc || {}; S.bills = S.bills || {}; Object.values(S.rem).forEach(r => { if (r.id.startsWith('pp-')) r.payday = 1; }); const op = S.set.guide && +S.set.guide.pay; if (op && !Object.keys(S.inc).length) S.inc.salary = { id: 'salary', name: 'Salary', amt: op, freq: 'monthly', year: today().slice(0, 4) }; }
function persist() { if (prof) store.set(DK(prof.id), { goals: S.goals, tx: S.tx, rem: S.rem, zin: S.zin, inc: S.inc, bills: S.bills, set: S.set }); }
function put(k, id, obj) { S[k][id] = obj; persist(); render(); if (k === 'rem') scheduleNotifs(); }
function del(k, id) { delete S[k][id]; persist(); render(); if (k === 'rem') scheduleNotifs(); }

/* ---------- formatting ---------- */
const CURS = ['MYR', 'SGD', 'BND', 'IDR', 'USD', 'EUR', 'GBP', 'AUD', 'SAR', 'AED', 'THB', 'PHP', 'INR', 'JPY', 'CNY', 'HKD'];
const money = (n, dp) => { try { return new Intl.NumberFormat('en-MY', { style: 'currency', currency: (S && S.set.cur) || 'MYR', minimumFractionDigits: dp === 0 ? 0 : 2, maximumFractionDigits: dp === 0 ? 0 : 2 }).format(+n || 0); } catch (e) { return (+n || 0).toFixed(2); } };
const mon = (d, o) => d.toLocaleDateString('en-MY', o);

/* ---------- toast ---------- */
let undoFn = null, tt = 0;
function toast(msg, undo, label, ms) { $('toastMsg').textContent = msg; undoFn = undo || null; $('toastUndo').hidden = !undo; $('toastUndo').textContent = label || 'Undo'; $('toast').hidden = false; clearTimeout(tt); tt = setTimeout(() => $('toast').hidden = true, ms || 5000); }
$('toastUndo').onclick = () => { undoFn && undoFn(); $('toast').hidden = true; };

/* ---------- PIN / profiles ---------- */
async function hashPin(pin, salt) {
  const data = new TextEncoder().encode(salt + ':' + pin);
  if (crypto.subtle) { const h = await crypto.subtle.digest('SHA-256', data); return [...new Uint8Array(h)].map(b => b.toString(16).padStart(2, '0')).join(''); }
  let h = 5381; for (const b of data) h = ((h << 5) + h + b) | 0; return 'x' + (h >>> 0).toString(16); // fallback where WebCrypto is missing
}
function renderProfiles() {
  const l = profiles();
  $('profList').innerHTML = l.length ? l.map(p => `<button class="prof" data-p="${esc(p.id)}"><span class="av">${esc((p.name || '?')[0].toUpperCase())}</span><span class="grow"><b>${esc(p.name)}</b><br><span class="muted small">${p.guest ? 'Guest · no PIN' : 'PIN locked'}</span></span><span class="muted">›</span></button>`).join('') : '<div class="empty">No profiles yet. Create one with a PIN, or try the app as a guest.</div>';
  $('guestBtn').hidden = l.some(p => p.guest);
}
function showAuth() { $('app').hidden = true; $('auth').hidden = false; $('authList').hidden = false; $('pinView').hidden = true; prof = null; S = null; try { sessionStorage.removeItem('ps-cur'); } catch (e) {} renderProfiles(); }
function enter(p) { load(p); try { sessionStorage.setItem('ps-cur', p.id); } catch (e) {} $('auth').hidden = true; $('app').hidden = false; route(); render(); scheduleNotifs(); }

let pinFor = null, pinBuf = '', fails = 0, lockUntil = 0;
function askPin(p) { pinFor = p; pinBuf = ''; $('authList').hidden = true; $('pinView').hidden = false; $('pinName').textContent = p.name; $('pinMsg').textContent = 'Enter your PIN'; dots(); }
function dots() { const n = Math.max(4, pinFor && pinFor.len || 4); $('pinDots').innerHTML = Array.from({ length: n }, (_, i) => `<i class="${i < pinBuf.length ? 'on' : ''}"></i>`).join(''); }
$('pad').innerHTML = ['1','2','3','4','5','6','7','8','9','','0','⌫'].map(k => k ? `<button data-k="${k}" aria-label="${k === '⌫' ? 'Delete' : k}">${k}</button>` : '<span></span>').join('');
$('pad').onclick = e => { const b = e.target.closest('button'); if (b) key(b.dataset.k); };
addEventListener('keydown', e => { if (!$('pinView').hidden && !document.querySelector('dialog[open]')) { if (/^\d$/.test(e.key)) key(e.key); else if (e.key === 'Backspace') key('⌫'); } });
async function key(k) {
  if (Date.now() < lockUntil) return;
  if (k === '⌫') pinBuf = pinBuf.slice(0, -1); else if (pinBuf.length < 6) pinBuf += k;
  dots();
  const need = pinFor.len || 0;
  if ((need && pinBuf.length === need) || (!need && pinBuf.length >= 4)) {
    const h = await hashPin(pinBuf, pinFor.salt);
    if (h === pinFor.hash) { fails = 0; enter(pinFor); return; }
    if (need || pinBuf.length === 6) {
      fails++; pinBuf = ''; dots(); $('pinDots').classList.remove('shake'); void $('pinDots').offsetWidth; $('pinDots').classList.add('shake');
      if (fails >= 5) { lockUntil = Date.now() + 30000; fails = 0; $('pinMsg').textContent = 'Too many tries. Wait 30 seconds.'; setTimeout(() => $('pinMsg').textContent = 'Enter your PIN', 30000); }
      else $('pinMsg').textContent = 'Wrong PIN, try again';
    }
  }
}
$('pinBack').onclick = showAuth;
$('profList').onclick = e => { const b = e.target.closest('[data-p]'); if (!b) return; const p = profiles().find(x => x.id === b.dataset.p); if (!p) return; p.guest ? enter(p) : askPin(p); };
$('guestBtn').onclick = () => { const l = profiles(); let g = l.find(p => p.guest); if (!g) { g = { id: 'guest', name: 'Guest', guest: true, created: Date.now() }; l.push(g); saveProfiles(l); } enter(g); };
$('newProf').onclick = () => { $('fProf').reset(); $('pErr').textContent = ''; $('dProf').showModal(); $('pName').focus(); };
$('fProf').onsubmit = async e => {
  e.preventDefault();
  const name = $('pName').value.trim(), a = $('pPin').value, b = $('pPin2').value;
  if (!/^\d{4,6}$/.test(a)) return $('pErr').textContent = 'PIN must be 4 to 6 digits.';
  if (a !== b) return $('pErr').textContent = 'The two PINs are different.';
  const l = profiles();
  if (l.some(p => p.name.toLowerCase() === name.toLowerCase())) return $('pErr').textContent = 'A profile with this name already exists.';
  const salt = uid(), p = { id: uid(), name, salt, hash: await hashPin(a, salt), len: a.length, created: Date.now() };
  l.push(p); saveProfiles(l); $('dProf').close(); enter(p); toast('Welcome, ' + name + '!');
};

/* auto-lock after 3 minutes in the background */
let hiddenAt = 0;
document.addEventListener('visibilitychange', () => { if (document.hidden) hiddenAt = Date.now(); else if (prof && !prof.guest && hiddenAt && Date.now() - hiddenAt > 180000) { const p = prof; showAuth(); askPin(p); } });

/* ---------- menu, settings, PIN change, backup, delete ---------- */
$('whoBtn').onclick = () => { $('menuTitle').textContent = prof.name; $('mPin').hidden = !!prof.guest; $('dMenu').showModal(); };
$('dMenu').addEventListener('click', e => {
  const m = e.target.closest('[data-m]'); if (!m) return; $('dMenu').close();
  const k = m.dataset.m;
  if (k === 'update') { $('dMenu').close(); checkUpdate(true); return; }
  if (k === 'settings') { $('sCur').value = S.set.cur; $('sBudget').value = S.set.budget || ''; $('dSet').showModal(); }
  if (k === 'pin') { $('fPin').reset(); $('cErr').textContent = ''; $('dPin').showModal(); }
  if (k === 'backup') { $('bMsg').textContent = ''; $('bText').value = ''; $('bDown').hidden = isNative; $('dBackup').showModal(); }
  if (k === 'switch') showAuth();
  if (k === 'delete') confirmBox('Delete "' + prof.name + '"?', 'All goals, plans, transactions, reminders and zakat records in this profile will be removed from this phone. This cannot be undone. Make a backup first if you may need them.', () => {
    cancelNotifs(prof.id); store.del(DK(prof.id)); saveProfiles(profiles().filter(p => p.id !== prof.id)); showAuth(); toast('Profile deleted');
  });
});
$('sCur').innerHTML = CURS.map(c => `<option>${c}</option>`).join('');
$('fSet').onsubmit = e => { e.preventDefault(); S.set.cur = $('sCur').value; S.set.budget = +$('sBudget').value || 0; persist(); render(); $('dSet').close(); };
$('fPin').onsubmit = async e => {
  e.preventDefault();
  if (await hashPin($('cOld').value, prof.salt) !== prof.hash) return $('cErr').textContent = 'Current PIN is wrong.';
  const n = $('cNew').value; if (!/^\d{4,6}$/.test(n)) return $('cErr').textContent = 'New PIN must be 4 to 6 digits.';
  const l = profiles(), p = l.find(x => x.id === prof.id); p.salt = uid(); p.hash = await hashPin(n, p.salt); p.len = n.length; saveProfiles(l); prof = p; $('dPin').close(); toast('PIN changed');
};
function confirmBox(title, text, ok) { $('cfTitle').textContent = title; $('cfText').textContent = text; $('cfOk').onclick = () => { $('dConfirm').close(); ok(); }; $('dConfirm').showModal(); }

const backupText = () => JSON.stringify({ app: 'pocket-savings', v: 1, name: prof.name, saved: new Date().toISOString(), data: { goals: S.goals, tx: S.tx, rem: S.rem, zin: S.zin, inc: S.inc, bills: S.bills, set: S.set } });
$('bDown').onclick = () => { const a = document.createElement('a'); a.href = URL.createObjectURL(new Blob([backupText()], { type: 'application/json' })); a.download = 'pocket-savings-' + prof.name.replace(/\W+/g, '_') + '-' + today() + '.json'; document.body.append(a); a.click(); a.remove(); $('bMsg').textContent = 'Backup file saved to your downloads.'; };
$('bCopy').onclick = async () => { try { await navigator.clipboard.writeText(backupText()); $('bMsg').textContent = 'Copied. Paste it into a note or send it to yourself.'; } catch (e) { $('bText').value = backupText(); $('bText').select(); $('bMsg').textContent = 'Copy blocked: the backup is in the box above, select and copy it.'; } };
function restore(txt) {
  let o; try { o = JSON.parse(txt); } catch (e) { $('bMsg').textContent = 'That is not a valid backup.'; return; }
  if (!o || o.app !== 'pocket-savings' || !o.data) { $('bMsg').textContent = 'That is not a Pocket savings backup.'; return; }
  confirmBox('Replace this profile\'s data?', 'Everything in "' + prof.name + '" will be replaced by the backup from ' + (o.name || 'unknown') + ' (' + String(o.saved || '').slice(0, 10) + ').', () => {
    const prev = backupText(); const d = o.data; S = { ...blank(), ...d }; S.set = { ...blank().set, ...d.set }; S.set.z = { ...ZDEF, ...(d.set && d.set.z) };
    persist(); render(); scheduleNotifs(); $('dBackup').close(); toast('Backup restored', () => restoreRaw(prev));
  });
  $('cfOk').textContent = 'Replace';
}
function restoreRaw(t) { const d = JSON.parse(t).data; S = { ...blank(), ...d }; persist(); render(); scheduleNotifs(); }
$('bRestore').onclick = () => restore($('bText').value.trim());
$('bFile').onchange = async e => { const f = e.target.files[0]; if (f) restore(await f.text()); e.target.value = ''; };

/* ---------- dates ---------- */
function nextDate(s, f) { const d = pd(s); if (f === 'weekly') d.setDate(d.getDate() + 7); else if (f === 'monthly') { const day = d.getDate(); d.setDate(1); d.setMonth(d.getMonth() + 1); d.setDate(Math.min(day, new Date(d.getFullYear(), d.getMonth() + 1, 0).getDate())); } else if (f === 'yearly') d.setFullYear(d.getFullYear() + 1); return ds(d); }

/* ---------- pay month: from one payday to the day before the next ---------- */
const PAY = () => { const g = (S && S.set.guide) || {}; return { day: Math.min(31, Math.max(1, +g.day || 25)), early: g.early !== false, cycle: !!g.cycle }; };
function payDateIn(y, m) { // m: 0-11. Payday in that month; moved to Friday if it falls on a weekend
  const P = PAY(), d = new Date(y, m, Math.min(P.day, new Date(y, m + 1, 0).getDate()));
  if (P.early) { const w = d.getDay(); if (w === 6) d.setDate(d.getDate() - 1); if (w === 0) d.setDate(d.getDate() - 2); }
  return d;
}
const pmKey = s => { if (!PAY().cycle) return s.slice(0, 7); const d = pd(s), y = d.getFullYear(), m = d.getMonth(); return ds(payDateIn(y, m)) <= s ? ds(new Date(y, m, 1)).slice(0, 7) : ds(new Date(y, m - 1, 1)).slice(0, 7); };
const pmShift = (key, n) => { const [y, m] = key.split('-').map(Number); return ds(new Date(y, m - 1 + n, 1)).slice(0, 7); };
function pmRange(key) { const [y, m] = key.split('-').map(Number); if (!PAY().cycle) return [ds(new Date(y, m - 1, 1)), ds(new Date(y, m, 0))]; const a = payDateIn(y, m - 1), b = payDateIn(y, m); b.setDate(b.getDate() - 1); return [ds(a), ds(b)]; }
const pmLabel = key => { const [y, m] = key.split('-').map(Number); if (!PAY().cycle) return mon(new Date(y, m - 1, 1), { month: 'long', year: 'numeric' }); const [a, b] = pmRange(key), o = { day: 'numeric', month: 'short' }; return mon(pd(a), o) + ' – ' + mon(pd(b), o); };
function nextPayday(from) { const t = from || today(), d = pd(t); for (let k = 0; k < 3; k++) { const p = ds(payDateIn(d.getFullYear(), d.getMonth() + k)); if (p >= t) return p; } }
const daysTo = s => Math.round((pd(s) - pd(today())) / 864e5);
function whenTxt(s) { const n = daysTo(s); if (n < 0) return (-n) + (n === -1 ? ' day' : ' days') + ' late'; if (n === 0) return 'Due today'; if (n === 1) return 'Tomorrow'; if (n < 7) return 'In ' + n + ' days'; return mon(pd(s), { day: 'numeric', month: 'short' }); }
const FREQ = { once: 'One-off', weekly: 'Weekly', monthly: 'Monthly', yearly: 'Yearly' };
const mi = d => d.getFullYear() * 12 + d.getMonth();                      // month index
const mf = d => mi(d) + (d.getDate() - 1) / new Date(d.getFullYear(), d.getMonth() + 1, 0).getDate(); // fractional month
const miDate = m => new Date(Math.floor(m / 12), m % 12, 1);

/* ---------- plans / goals ---------- */
const KINDS = [
  ['emergency', 'Emergency fund', 'A common target is 3 to 6 months of your expenses.'],
  ['car', 'Car', 'Think down payment (often 10%), insurance, road tax and the first services.'],
  ['house', 'House', 'Think down payment (often 10%), legal fees, stamp duty and moving costs.'],
  ['haji', 'Haji', 'Many save through Tabung Haji. Registration queues can be long, so start early.'],
  ['umrah', 'Umrah', 'Package price plus spending money and anything for family left at home.'],
  ['wedding', 'Wedding', 'Include hantaran, mas kahwin, kenduri and the honeymoon.'],
  ['edu', 'Education', 'Fees, books, accommodation. Check SSPN for education savings.'],
  ['retire', 'Retirement', 'On top of EPF: how much a month will you want after you stop work?'],
  ['travel', 'Holiday', ''],
  ['other', 'Other', '']
];
const kindName = k => (KINDS.find(x => x[0] === k) || [0, ''])[1];
function need(g) { // per-month saving needed from now (or start) to the target date
  const left = Math.max(0, g.target - g.saved); if (!left || !g.by) return 0;
  const from = Math.max(mi(new Date()), g.start ? mi(pd(g.start)) : 0), to = mi(pd(g.by));
  return to < mi(new Date()) ? 0 : left / Math.max(1, to - from + 1);
}
function ring(p, size) { const r = 22, c = 2 * Math.PI * r; return `<svg class="ring" viewBox="0 0 56 56"${size ? ` style="width:${size}px;height:${size}px"` : ''} aria-hidden="true"><circle class="tr" cx="28" cy="28" r="${r}"/><circle class="fg" cx="28" cy="28" r="${r}" stroke-dasharray="${c.toFixed(2)}" stroke-dashoffset="${(c * (1 - Math.min(100, p) / 100)).toFixed(2)}"/><text x="28" y="28">${Math.round(p)}%</text></svg>`; }
function goalTrack(g) { // display only: compares saved with where a straight line from start to target date would be
  if (g.saved >= g.target) return ['good', 'Reached'];
  if (!g.by || !g.start) return ['', 'No date'];
  if (daysTo(g.by) < 0) return ['bad', 'Date passed'];
  const a = pd(g.start), b = pd(g.by), f = Math.min(1, Math.max(0, (Date.now() - a) / (b - a || 1)));
  return g.saved >= g.target * f * 0.95 ? ['good', 'On track'] : ['warn', 'Behind'];
}
function goalCard(g, short) {
  const p = g.target > 0 ? Math.min(100, g.saved / g.target * 100) : 0, left = Math.max(0, g.target - g.saved);
  let plan;
  if (left <= 0) plan = 'Goal reached. Alhamdulillah!';
  else if (g.by && daysTo(g.by) < 0) plan = 'Target date passed · ' + money(left) + ' to go';
  else if (g.by) plan = 'Save ' + money(need(g)) + '/month until ' + mon(pd(g.by), { month: 'short', year: 'numeric' });
  else plan = money(left) + ' to go';
  const [tc, tt] = goalTrack(g);
  return `<div class="item goal"><div class="top">${ring(p)}<div class="grow"><span class="name">${esc(g.name)}</span><div class="meta"><span class="pill ${tc}">${tt}</span>${g.kind ? `<span class="pill">${esc(kindName(g.kind))}</span>` : ''}</div></div></div>
  <div class="nums"><span><b>${money(g.saved)}</b> saved</span><span>of ${money(g.target, 0)}</span></div>
  <div class="bar"><i style="width:${p.toFixed(1)}%"></i></div><div class="muted small">${Math.round(p)}% · ${esc(plan)}</div>${g.by ? `<div class="muted small">Kept in: ${esc(PLACES[whereOf(g)].n)}</div>` : ''}
  ${short ? '' : `<div class="acts"><button class="pri" data-dep="${esc(g.id)}">Add money</button><button data-eg="${esc(g.id)}">Edit</button><button class="ghost" data-dg="${esc(g.id)}">Delete</button></div>`}</div>`;
}

let planMode = 'chart';
function gantt(goals) {
  const gs = goals.filter(g => g.by);
  if (!gs.length) return `<div class="empty">Add a plan with a target date (a car in 2028, Haji in 2035…) and it appears here on a timeline.<div class="btns"><button class="pri" data-new="goal">New plan</button></div></div>`;
  const now = new Date();
  let m0 = Math.min(mi(now), ...gs.map(g => mi(pd(g.start || today())))), m1 = Math.max(...gs.map(g => mi(pd(g.by))));
  if (m1 - m0 < 11) m1 = m0 + 11;
  const span = m1 + 1 - m0, X = f => ((f - m0) / span * 100);
  const step = span <= 12 ? 1 : span <= 24 ? 3 : span <= 48 ? 6 : span <= 120 ? 12 : 24;
  const ticks = []; for (let m = m0; m <= m1 + 1; m++) if (m % step === 0 || (step === 24 && m % 12 === 0 && (Math.floor(m / 12) % 2 === 0))) ticks.push(m);
  const tickSet = step === 24 ? ticks.filter(m => m % 12 === 0) : ticks;
  const axis = tickSet.filter(m => X(m) > 3 && X(m) < 97).map(m => { const d = miDate(m), y = m % 12 === 0; return `<span class="${y ? 'y' : ''}" style="left:${X(m)}%">${y ? d.getFullYear() : mon(d, { month: 'short' })}</span>`; }).join('');
  const grid = tickSet.map(m => `<i style="left:${X(m)}%"></i>`).join('');
  const rows = gs.sort((a, b) => a.by.localeCompare(b.by)).map(g => {
    const s = mf(pd(g.start || today())), e = mf(pd(g.by)) + 1 / 30, p = g.target > 0 ? Math.min(100, g.saved / g.target * 100) : 0, n = need(g);
    return `<button class="g-row" data-eg="${esc(g.id)}" aria-label="${esc(g.name)}: ${Math.round(p)}% saved, target ${esc(mon(pd(g.by), { month: 'short', year: 'numeric' }))}"><div class="lbl"><b>${esc(g.name)}</b><span>${p >= 100 ? 'Done' : n ? money(n, 0) + '/mo' : money(Math.max(0, g.target - g.saved), 0) + ' left'}</span></div>
    <div class="g-track"><div class="g-bar" style="left:${X(s).toFixed(2)}%;width:${Math.max(1, X(e) - X(s)).toFixed(2)}%"><i style="width:${p.toFixed(1)}%;background:var(--accent)"></i>${X(e) - X(s) > 18 ? `<em>${Math.round(p)}%</em>` : ''}</div></div></button>`;
  }).join('');
  const tx = X(mf(now));
  // monthly commitment from this month to the last target
  const a0 = mi(now), months = []; for (let m = a0; m <= Math.min(m1, a0 + 119); m++) months.push(m);
  const vals = months.map(m => gs.reduce((s, g) => { const st = Math.max(a0, mi(pd(g.start || today()))), en = mi(pd(g.by)); return s + (m >= st && m <= en ? need(g) : 0); }, 0));
  const max = Math.max(...vals, 1), cap = capacity();
  const peak = vals.indexOf(Math.max(...vals));
  const bars = vals.map((v, i) => `<div class="${cap > 0 && v > cap ? 'over' : ''}" style="height:${(v / max * 100).toFixed(1)}%" title="${esc(mon(miDate(months[i]), { month: 'short', year: 'numeric' }))}: ${esc(money(v, 0))}"></div>`).join('');
  return `<div class="gantt"><div class="g-axis">${axis}</div><div class="g-body"><div class="g-grid">${grid}</div>${tx >= 0 && tx <= 100 ? `<div class="g-today" style="left:${tx}%"><b>Now</b></div>` : ''}${rows}</div>
  <p class="legend-note">Each bar runs from when you start saving to the target date; the pink part is what you've saved. Tap a plan to edit it.</p></div>
  <h3>Saving needed each month</h3>
  <div class="tile"><div class="row"><span>Now <b>${money(vals[0] || 0, 0)}</b></span><span>Peak <b>${money(vals[peak] || 0, 0)}</b> <span class="muted small">${esc(mon(miDate(months[peak]), { month: 'short', year: 'numeric' }))}</span></span></div>
  <div class="commit" aria-hidden="true">${bars}</div><div class="commit-ax"><span>${esc(mon(miDate(months[0]), { month: 'short', year: 'numeric' }))}</span><span>${esc(mon(miDate(months[months.length - 1]), { month: 'short', year: 'numeric' }))}</span></div>
  <p class="muted small">${cap > 0 ? `Yellow months need more than you've had left over on average (${money(cap, 0)}/month: income minus spending over the last 3 months). Push a target date later to smooth them out.` : 'Log your income and spending for a few months to see whether you can afford each month.'}</p></div>`;
}
function capacity() { // average (in − out) over the last 3 complete months that have data
  const now = new Date(), res = [];
  for (let k = 1; k <= 3; k++) { const key = pmShift(pmKey(today()), -k), t = Object.values(S.tx).filter(x => pmKey(x.date) === key); if (t.length) res.push(sum(t, 'in') - sum(t, 'out')); }
  return res.length ? res.reduce((a, b) => a + b, 0) / res.length : 0;
}


/* ---------- savings guide: income, Shariah places, payday plan ---------- */
// Figures checked 22 Dec 2026. Past returns are not promises: rates change every year.
const PLACES = {
  bank: { n: 'Islamic digital bank', eg: 'KAF Digital Bank or AEON Bank (both fully Islamic)', ret: 'KAF: 5% on the first RM2,000, 3% above', asof: 'AEON Savings Pot 3% promo to 28 Feb 2027; rates seen Dec 2026', use: 'Emergency fund',
    access: 'Instant, any time', safe: 'Protected by PIDM up to RM250,000 per bank', sh: 'Islamic bank (hibah / profit, no interest)', when: 'On payday, first thing. Use a separate account with no debit card so it is not spent by accident.', src: 'https://www.pidm.gov.my/' },
  mmf: { n: 'Versa Cash-i', card: 'Islamic money market fund', eg: 'Versa Cash-i (Versa app), or Moomoo Cash Plus choosing only Maybank Retail Money Market-I or Eastspring Islamic Income', ret: 'Versa Cash-i: 3.23% a year after fees', asof: 'Oct 2026; Moomoo shows each fund\'s 7-day yield in the app', use: 'Goals up to 5 years away: car, umrah, wedding, house deposit',
    access: 'Usually back in your bank the same or next working day', safe: 'Low risk, but not guaranteed and not PIDM-protected', sh: 'Versa Cash-i is fully Shariah. On Moomoo, pick an Islamic fund: its United Money Market Fund is conventional', when: 'On payday. Returns build daily, so any day works.', src: 'https://versa.com.my/' },
  moomoo: { n: 'Moomoo Cash Plus (Islamic fund)', eg: 'Moomoo app → Cash Plus → Maybank Retail Money Market-I or Eastspring Investments Islamic Income', ret: '', asof: '', use: 'Goals up to 5 years away', access: 'Redeem any time', safe: 'Low risk, but not guaranteed and not PIDM-protected', sh: 'Only the two Islamic funds are Shariah-compliant', when: 'On payday. Returns build daily.', src: 'https://www.moomoo.com/my/invest/cash-plus' },
  th: { n: 'Tabung Haji', eg: 'THiJARI app or any TH counter', ret: '3.5% hibah for 2025', asof: 'declared Mar 2026; 3.25% for 2024', use: 'Haji (and umrah)',
    access: 'You can withdraw, but keep enough for your haji', safe: 'Deposits guaranteed by the Government of Malaysia', sh: 'Fully Shariah', when: 'Before the 1st of the month: hibah uses your lowest balance in each month. Register for haji early, the queue is many years long.', src: 'https://www.tabunghaji.gov.my/' },
  epf: { n: 'EPF Simpanan Shariah top-up', eg: 'KWSP i-Akaun: i-Simpan, or i-Saraan if self-employed', ret: '6.15% for 2025', asof: 'declared 28 Feb 2026', use: 'Retirement',
    access: 'Most of it is locked until age 55', safe: 'Government-backed, with a legal minimum dividend of 2.5%', sh: 'Choose Simpanan Shariah in i-Akaun (one-time switch)', when: 'Any day. Up to RM100,000 a year in total. Self-employed: i-Saraan adds a 20% government top-up, up to RM500 a year.', src: 'https://www.kwsp.gov.my/' },
  wahed: { n: 'Wahed Invest', eg: 'Wahed app: Shariah portfolios of global sukuk, stocks and gold', ret: 'Varies with markets', asof: 'can go down in a bad year', use: 'Goals 5+ years away, education, extra retirement',
    access: 'Sell any time; money back in a few working days', safe: 'Investment risk: value goes up and down. Only for money you will not need for 5+ years', sh: 'Every portfolio is Shariah-screened', when: 'On payday, the same amount every month (this smooths out market ups and downs).', src: 'https://www.wahed.com/my' },
  asb: { n: 'ASB', eg: 'myASNB app', ret: '6.00 sen per unit for 2026', asof: '5.85 sen net in Class B, where ASNB pays your zakat', use: 'Your own choice', access: 'Sell back any time at RM1 per unit', safe: 'Fixed price of RM1 per unit; payout not guaranteed',
    sh: 'Ruled harus by the National Fatwa Council (2008) but not on the Securities Commission\'s Shariah list, so not suggested here', when: 'Before the 1st of the month (lowest monthly balance).', src: 'https://www.asnb.com.my/' },
  asm: { n: 'ASM', eg: 'myASNB app', ret: '', asof: '', use: 'Your own choice', access: '', safe: '', sh: 'Not on the Shariah list', when: 'Before the 1st of the month.', src: 'https://www.asnb.com.my/' },
  zakat: { n: 'Zakat MAINPP', eg: 'Skim Sakinah salary deduction, or online at zakat.mainpp.gov.my', ret: '', asof: '', use: 'Zakat pendapatan', access: '', safe: '', sh: '', when: 'Monthly by salary deduction (Skim Sakinah) or online.', src: 'https://zakat.mainpp.gov.my/' },
  other: { n: 'Other', eg: '', ret: '', asof: '', use: '', access: '', safe: '', sh: '', when: 'On payday.', src: '' }
};
const PICKS = ['bank', 'mmf', 'th', 'epf', 'wahed'];
const LINE_WHERE = ['bank', 'mmf', 'moomoo', 'th', 'epf', 'wahed', 'zakat', 'asb', 'other'];
const G = () => (S.set.guide = S.set.guide || { exp: '', day: 25, efSaved: '' });
function whereOf(g) {
  if (g.where && PLACES[g.where]) return g.where;
  const k = g.kind || 'other';
  if (k === 'emergency') return 'bank';
  if (k === 'haji' || k === 'umrah') return 'th';
  if (k === 'retire') return 'epf';
  const months = g.by ? mi(pd(g.by)) - mi(new Date()) : 99;
  return months <= 60 ? 'mmf' : 'wahed';
}
const r10 = n => Math.max(0, Math.ceil(n / 10) * 10);

/* income sources */
const FREQS = { monthly: 'Every month', weekly: 'Every week', daily: 'Every day', any: 'Whenever I get it', yearly: 'Once a year', once: 'One-off this year' };
const AMT_LABEL = { monthly: 'Amount each month (take-home)', weekly: 'Amount each week', daily: 'Amount each day', any: 'About how much in a month? (optional guess)', yearly: 'Amount each year', once: 'Amount' };
const REGULAR = { monthly: 1, weekly: 52 / 12, daily: 365 / 12 };
const srcGot = (id, key) => sum(Object.values(S.tx).filter(t => t.kind === 'in' && t.src === id && (!key || pmKey(t.date) === key)), 'in');
function perMonth(src) { // money a source brings in a month
  if (REGULAR[src.freq]) return (+src.amt || 0) * REGULAR[src.freq];
  if (src.freq !== 'any') return 0;
  const logs = Object.values(S.tx).filter(t => t.kind === 'in' && t.src === src.id), cur = pmKey(today());
  const past = [...new Set(logs.map(t => pmKey(t.date)))].filter(k => k < cur).sort();
  if (!past.length) return +src.amt || 0; // no history yet: use the guess
  const keys = [1, 2, 3].map(i => pmShift(cur, -i)).filter(k => k >= past[0]);
  return keys.reduce((a, k) => a + srcGot(src.id, k), 0) / keys.length; // average of the last pay months (up to 3)
}
function incomeTotals() {
  const y = +today().slice(0, 4), src = Object.values(S.inc || {}).filter(s => s.freq !== 'once' || +s.year === y);
  const monthly = src.reduce((a, s) => a + perMonth(s), 0);
  const yearlyOnly = src.filter(s => s.freq === 'yearly' || s.freq === 'once').reduce((a, s) => a + (+s.amt || 0), 0);
  const ins = Object.values(S.tx).filter(t => t.kind === 'in');
  return { monthly, yearlyOnly, yearly: monthly * 12 + yearlyOnly, gotMonth: sum(ins.filter(t => pmKey(t.date) === pmKey(today())), 'in'), gotYear: sum(ins.filter(t => t.date.startsWith(String(y))), 'in'), n: src.length };
}
function incomeHtml() {
  const list = Object.values(S.inc || {}).sort((a, b) => (b.amt || 0) - (a.amt || 0)), t = incomeTotals();
  return `<div class="tile">
    ${list.length ? `<table class="pay">${list.map(s => { const got = srcGot(s.id, pmKey(today())), pm = perMonth(s); return `<tr><td><b>${esc(s.name)}</b><span class="muted">${esc(FREQS[s.freq] || '')}${s.freq === 'once' ? ' (' + esc(s.year) + ')' : ''}${s.freq !== 'monthly' && pm ? ' · about ' + money(pm, 0) + ' a month' : ''}${got ? ' · got ' + money(got, 0) + ' this month' : ''}</span>
      <span class="muted"><button class="link" data-gi="${esc(s.id)}">+ Got money</button> · <button class="link" data-ei="${esc(s.id)}">Edit</button> · <button class="link" data-di="${esc(s.id)}">Delete</button></span></td><td>${s.freq === 'any' && !s.amt ? '—' : money(s.amt, 0)}</td></tr>`; }).join('')}</table>`
    : '<p class="muted">Add your salary first, then any other money that comes in: side income, rental, allowance, bonus.</p>'}
    <div class="btns start"><button class="pri" id="addInc">Add income</button></div></div>
  ${list.length ? `<div class="split"><div class="tile"><span>Monthly income</span><b>${money(t.monthly, 0)}</b><span class="small">Received this ${PAY().cycle ? 'pay ' : ''}month: ${money(t.gotMonth, 0)}</span></div>
    <div class="tile"><span>Yearly income</span><b>${money(t.yearly, 0)}</b><span class="small">Received in ${today().slice(0, 4)}: ${money(t.gotYear, 0)}</span></div></div>
    <p class="muted small">"Received" counts money you log as Received in the Spending tab.</p>` : ''}`;
}

/* suggestion */
function suggest(Eo) {
  const t = incomeTotals(), I = t.monthly, E = Eo != null ? Eo : +G().exp || 0, A = I - E, lines = [], goals = Object.values(S.goals);
  if (!I || !E) return { lines, A, I, E };
  const zi = zCalc('income', { ...(S.zin.income || {}), monthly: I, other: t.yearlyOnly });
  if (zi.due > 0) lines.push({ id: 'zakat', name: 'Zakat pendapatan', where: 'zakat', amt: Math.ceil(zi.due / 12), goal: '', fixed: 1 });
  const ef = goals.find(g => g.kind === 'emergency');
  if (ef) { if (ef.saved < ef.target) lines.push({ id: 'g' + ef.id, name: ef.name, where: whereOf(ef), amt: r10(ef.by ? need(ef) : (ef.target - ef.saved) / 24), goal: ef.id }); }
  else { const target = E * 6, left = Math.max(0, target - (+G().efSaved || 0)); if (left) lines.push({ id: 'ef', name: 'Emergency fund', where: 'bank', amt: r10(Math.min(Math.max(left / 24, A * 0.3), left / 6)), goal: 'new-ef', target }); }
  goals.filter(g => g.kind !== 'emergency' && g.by && g.saved < g.target && daysTo(g.by) >= 0).forEach(g => { const n = need(g); if (n > 0) lines.push({ id: 'g' + g.id, name: g.name, where: whereOf(g), amt: r10(n), goal: g.id }); });
  if (!goals.some(g => g.kind === 'haji' || g.kind === 'umrah')) lines.push({ id: 'haji', name: 'Haji savings', where: 'th', amt: r10(A * 0.1), goal: '', opt: 1 });
  if (!goals.some(g => g.kind === 'retire')) lines.push({ id: 'retire', name: 'Retirement top-up', where: 'epf', amt: r10(A * 0.1), goal: '', opt: 1 });
  const B = A - Math.round(I * 0.05); // keep about 5% of income as a buffer
  let total = lines.reduce((a, l) => a + l.amt, 0);
  if (total > B) { const opt = lines.filter(l => l.opt), over = total - B, optSum = opt.reduce((a, l) => a + l.amt, 0); opt.forEach(l => l.amt = optSum ? Math.max(0, Math.floor((l.amt - over * l.amt / optSum) / 10) * 10) : 0); }
  total = lines.reduce((a, l) => a + l.amt, 0);
  if (A - total > I * 0.1) lines.push({ id: 'invest', name: 'Long-term investing', where: 'wahed', amt: Math.floor((A - total) * 0.5 / 10) * 10, goal: '', opt: 1 });
  return { lines: lines.filter(l => l.amt > 0), A, I, E };
}
let ppDraft = null; // lines being edited
function planTable(lines, sugg) {
  const total = lines.reduce((a, l) => a + (+l.amt || 0), 0), A = sugg.A;
  return `<table class="pay">${lines.map(l => `<tr><td><b>${esc(l.name)}</b><span class="muted">→ ${esc(PLACES[l.where] ? PLACES[l.where].n : l.where)} · ${esc((PLACES[l.where] || PLACES.other).when.split('. ')[0])}</span></td><td>${money(l.amt, 0)}</td></tr>`).join('')}
    <tr><td><b>Total each payday</b></td><td>${money(total, 0)}</td></tr></table>
    ${sugg.I ? `<p class="${A - total < 0 ? 'warn' : 'muted'} small">${A - total < 0 ? 'That is ' + money(total - A, 0) + ' more than you have after spending. Push a plan\'s target date later or lower an amount.' : 'Income ' + money(sugg.I, 0) + ' − spending ' + money(sugg.E, 0) + ' − saving ' + money(total, 0) + ' = ' + money(A - total, 0) + ' left as a buffer.'}</p>` : ''}`;
}
function planEditor() {
  const goalOpts = sel => '<option value="">No plan</option>' + Object.values(S.goals).map(g => `<option value="${esc(g.id)}"${sel === g.id ? ' selected' : ''}>${esc(g.name)}</option>`).join('') + (sel === 'new-ef' ? '<option value="new-ef" selected>New: Emergency fund</option>' : '');
  return `<div class="list" id="ppEdit">${ppDraft.map((l, i) => `<div class="item" data-i="${i}">
    <label>Name<input data-f="name" value="${esc(l.name)}" maxlength="40"></label>
    <div class="split"><label>Amount each payday<input data-f="amt" type="number" inputmode="decimal" min="0" step="10" value="${esc(l.amt)}"></label>
    <label>Keep it in<select data-f="where">${LINE_WHERE.map(k => `<option value="${k}"${l.where === k ? ' selected' : ''}>${esc(PLACES[k].n)}</option>`).join('')}</select></label></div>
    <label>Adds to plan<select data-f="goal">${goalOpts(l.goal)}</select></label>
    <div class="acts"><button class="ghost" data-rm="${i}">Remove</button></div></div>`).join('')}</div>
    <div class="btns start"><button id="ppAdd">Add a line</button><button class="pri" id="ppSave">Use my plan</button><button class="ghost" id="ppCancel">Cancel</button></div>`;
}
function applyPlan(lines) {
  lines = lines.map(l => ({ ...l, amt: r2(+l.amt || 0) })).filter(l => l.amt > 0 && l.name.trim());
  for (const l of lines) if (l.goal === 'new-ef') {
    const E = +G().exp || 0, target = l.target || E * 6, saved = +G().efSaved || 0, months = Math.min(60, Math.max(3, Math.ceil((target - saved) / l.amt))), by = new Date(); by.setMonth(by.getMonth() + months);
    const id = uid(); S.goals[id] = { id, kind: 'emergency', name: l.name, target, saved, start: today(), by: ds(by), where: l.where, ts: Date.now() }; l.goal = id;
  }
  const keep = new Set(lines.map(l => 'pp-' + l.id)), date = nextPayday();
  for (const id of Object.keys(S.rem)) if ((id.startsWith('pp-') || id.startsWith('pay-')) && !keep.has(id)) delete S.rem[id];
  for (const l of lines) { const id = 'pp-' + l.id, old = S.rem[id]; S.rem[id] = { id, name: l.name + ' → ' + (PLACES[l.where] || PLACES.other).n, amt: l.amt, date: old && old.date >= today() ? old.date : date, freq: 'monthly', payday: 1, goal: S.goals[l.goal] ? l.goal : '' }; }
  S.set.payplan = { lines: lines.map(({ id, name, where, amt, goal }) => ({ id, name, where, amt, goal })), saved: today() };
  ppDraft = null; persist(); render(); scheduleNotifs();
  toast(lines.length + ' payday reminder' + (lines.length > 1 ? 's' : '') + ' set: see Reminders');
}
function guideOut() {
  const sugg = suggest(), mine = S.set.payplan, places = PICKS.map((k, i) => { const p = PLACES[k]; return `<div class="item place"><h4><span class="num">${i + 1}</span>${esc(p.card || p.n)}</h4>
    <div><span class="ret">${esc(p.ret)}</span> <span class="muted small">${esc(p.asof)}</span></div>
    <dl><dt>Best for</dt><dd>${esc(p.use)}</dd><dt>Where</dt><dd>${esc(p.eg)}</dd><dt>Access</dt><dd>${esc(p.access)}</dd><dt>Safety</dt><dd>${esc(p.safe)}</dd><dt>Shariah</dt><dd>${esc(p.sh)}</dd><dt>When to add</dt><dd>${esc(p.when)}</dd></dl>
    <a class="small" href="${esc(p.src)}" target="_blank" rel="noopener">Official site</a></div>`; }).join('');
  let planBlock;
  if (ppDraft) planBlock = `<h3>Edit your payday plan</h3>${planEditor()}`;
  else if (mine && mine.lines.length) planBlock = `<h3>Your payday plan</h3><div class="tile">${planTable(mine.lines, sugg)}
    <div class="btns start"><button id="ppEditBtn">Edit</button><button class="ghost" id="ppNew">Get a new suggestion</button></div>
    <p class="muted small">Saved ${esc(mon(pd(mine.saved), { day: 'numeric', month: 'short', year: 'numeric' }))}. Reminders go off each payday (next ${esc(mon(pd(nextPayday()), { day: 'numeric', month: 'short' }))}). Tick "Saved it" after each transfer and the linked plan updates.</p></div>`;
  else if (!sugg.I) planBlock = `<h3>Suggested payday plan</h3><div class="empty">Add your monthly income above to get a suggestion.</div>`;
  else if (!sugg.E) planBlock = `<h3>Suggested payday plan</h3><div class="empty">Enter how much you spend a month above to get a suggestion.</div>`;
  else planBlock = `<h3>Suggested payday plan</h3><div class="tile">${planTable(sugg.lines, sugg)}
    <p class="muted small">How it's worked out: zakat first, then an emergency fund of 6 months' spending, then what each of your plans needs to hit its date, then, if there's room, about 10% of what's left each for haji and retirement, and half of any extra into long-term investing. About 5% of income stays as a buffer.</p>
    <div class="btns start"><button class="pri" id="ppAccept">Accept suggestion</button><button id="ppOwn">Change it to my own</button></div></div>`;
  return `${planBlock}
  <h3>5 best Shariah places for your savings</h3>
  <div class="list">${places}</div>
  <p class="muted small">Only Shariah-compliant options are suggested. Not included: Boost Bank, GXBank and Ryt Bank (conventional banks); Moomoo's United Money Market Fund (conventional); ASB (ruled harus by the National Fatwa Council but not on the Securities Commission's Shariah list), which you can still choose yourself when editing. Returns are the latest declared or advertised as of 22 Dec 2026; they change and are not promised. Check each official site before moving money.</p>
  <h3>Your year at a glance</h3>
  <div class="tile"><table class="pay">
    <tr><td><b>Every payday</b><span class="muted">Move money to each pot. Tabung Haji before the 1st.</span></td><td></td></tr>
    <tr><td><b>Feb to Mar</b><span class="muted">EPF dividend and Tabung Haji hibah announced. Pay last year's zakat if not done.</span></td><td></td></tr>
    <tr><td><b>Ramadan</b><span class="muted">Zakat fitrah. Many also pay zakat on savings now.</span></td><td></td></tr>
    <tr><td><b>December</b><span class="muted">Last chance for this year's EPF top-up. Review this plan for next year.</span></td><td></td></tr>
  </table></div>`;
}
function guideHtml() {
  const gd = G(), hasEF = Object.values(S.goals).some(g => g.kind === 'emergency');
  return `<p class="muted">Your salary lands in one account. On payday, move money out to each pot before you start spending.</p>
  <div class="flow" aria-label="Salary goes to spending, emergency fund and goals"><div class="src">Salary account</div><div class="arrow">↓ on payday ↓</div>
  <div class="to"><div><b>1. Spending</b>Bills, food, transport. Your normal bank.</div><div><b>2. Emergency</b>6 months of spending. Islamic digital bank.</div><div><b>3. Goals</b>Haji, car, house, retirement.</div></div></div>
  <h3>Your income</h3>
  <div id="incBox">${incomeHtml()}</div>
  <h3>Your spending &amp; payday</h3>
  <form id="fGuide" class="tile">
    <div class="split"><label>Spending per month<input id="gdExp" type="number" inputmode="decimal" min="0" step="1" value="${esc(gd.exp)}">${billsTotal() ? `<span class="muted small">Include your fixed bills: ${money(billsTotal(), 0)} a month</span>` : ''}</label>
    <label>Payday (day of month)<input id="gdDay" type="number" inputmode="numeric" min="1" max="31" value="${esc(gd.day)}"></label></div>
    <label class="check"><input type="checkbox" id="gdEarly"${gd.early !== false ? ' checked' : ''}> Paid on the Friday before if payday falls on a weekend</label>
    <label class="check"><input type="checkbox" id="gdCycle"${gd.cycle ? ' checked' : ''}> Count my month from payday to the day before next payday</label>
    ${hasEF ? '' : `<label>Already saved for emergencies<input id="gdEF" type="number" inputmode="decimal" min="0" step="1" value="${esc(gd.efSaved)}"></label>`}
    <button type="button" id="gdFill">Fill spending from what I've logged</button>
  </form>
  <div id="gdOut">${guideOut()}</div>`;
}
function guideRefresh() { if ($('gdOut')) { $('gdOut').innerHTML = guideOut(); $('incBox').innerHTML = incomeHtml(); bindOut(); } }
function bindGuide() {
  const f = $('fGuide'); if (!f) return;
  f.addEventListener('input', e => { const g = G(), i = e.target; if (i.id === 'gdExp') g.exp = i.value === '' ? '' : +i.value; if (i.id === 'gdDay') g.day = +i.value || 25; if (i.id === 'gdEarly') g.early = i.checked; if (i.id === 'gdCycle') { g.cycle = i.checked; month = null; } if (i.id === 'gdEF') g.efSaved = i.value === '' ? '' : +i.value; persist(); });
  f.addEventListener('change', e => { if (e.target.type === 'checkbox' || e.target.id === 'gdDay') { const np = nextPayday(); Object.values(S.rem).filter(r => r.payday).forEach(r => r.date = np); persist(); scheduleNotifs(); month = null; render(); return; } if (!ppDraft) guideRefresh(); });
  $('gdFill').onclick = () => { const now = new Date(), out = []; for (let k = 1; k <= 3; k++) { const key = pmShift(pmKey(today()), -k), t = Object.values(S.tx).filter(x => pmKey(x.date) === key && x.cat !== 'Zakat'); if (t.length) out.push(sum(t, 'out')); } if (!out.length) return toast('Log a few months of spending first.'); G().exp = Math.round(out.reduce((a, b) => a + b) / out.length); persist(); render(); toast('Averaged your last ' + out.length + ' month' + (out.length > 1 ? 's' : '')); };
  bindOut();
}
function bindOut() {
  const on = (id, fn) => { const b = $(id); if (b) b.onclick = fn; };
  on('addInc', () => openInc());
  on('ppAccept', () => applyPlan(suggest().lines));
  on('ppOwn', () => { ppDraft = suggest().lines.map(l => ({ ...l })); guideRefresh(); });
  on('ppEditBtn', () => { ppDraft = S.set.payplan.lines.map(l => ({ ...l })); guideRefresh(); });
  on('ppNew', () => { S.set.payplan = null; persist(); guideRefresh(); });
  on('ppCancel', () => { ppDraft = null; guideRefresh(); });
  on('ppAdd', () => { ppDraft.push({ id: uid(), name: 'Savings', where: 'mmf', amt: 100, goal: '' }); guideRefresh(); });
  on('ppSave', () => applyPlan(ppDraft));
  const ed = $('ppEdit'); if (ed) {
    ed.oninput = ed.onchange = e => { const row = e.target.closest('[data-i]'), f = e.target.dataset.f; if (row && f) ppDraft[+row.dataset.i][f] = f === 'amt' ? (e.target.value === '' ? '' : +e.target.value) : e.target.value; };
    ed.onclick = e => { const b = e.target.closest('[data-rm]'); if (b) { ppDraft.splice(+b.dataset.rm, 1); guideRefresh(); } };
  }
  const box = $('incBox'); if (box) box.onclick = e => { const b = e.target.closest('button'); if (!b) return; if (b.dataset.ei) openInc(S.inc[b.dataset.ei]); if (b.dataset.gi) gotMoney(S.inc[b.dataset.gi]); if (b.dataset.di) { const s = S.inc[b.dataset.di]; delete S.inc[s.id]; persist(); render(); toast('Income removed', () => { S.inc[s.id] = s; persist(); render(); }); } };
}
let incEdit = null;
const INC_PRESETS = [['Salary', 'monthly'], ['Allowance', 'monthly'], ['Side income', 'any'], ['Rental', 'monthly'], ['Bonus', 'yearly'], ['Dividend', 'yearly']];
function incLabel() { const f = $('iFreq').value; $('iAmtL').firstChild.textContent = AMT_LABEL[f] || 'Amount'; $('iAmt').required = f !== 'any'; }
function gotMoney(src) { openTx(null, { kind: 'in', cat: CATS.in.includes(src.name) ? src.name : (src.freq === 'yearly' || src.freq === 'once' ? 'Bonus' : 'Side income'), note: src.name, src: src.id, amt: REGULAR[src.freq] && src.freq !== 'monthly' ? src.amt : '' }); }
function openInc(s) {
  incEdit = s ? s.id : null; $('incTitle').textContent = s ? 'Edit income' : 'Add income'; $('incPresets').hidden = !!s;
  $('iName').value = s ? s.name : ''; $('iAmt').value = s ? s.amt : ''; $('iFreq').value = s ? s.freq : 'monthly'; incLabel(); $('dInc').showModal(); if (!s) $('iName').focus();
}

/* ---------- dashboard ---------- */
const DC = { in: '#2B6CB0', out: '#E0782F', sav: '#16A37A' }; // validated for colour-blind separation and 3:1 contrast on white
const savedIn = key => Object.values(S.goals).reduce((a, g) => a + (g.log || []).filter(l => pmKey(l[0]) === key).reduce((b, l) => b + l[1], 0), 0);
function pmStats(key) { const t = Object.values(S.tx).filter(x => pmKey(x.date) === key); return { inc: sum(t, 'in'), out: sum(t, 'out'), sav: savedIn(key), t }; }
const short = n => { n = +n || 0; const a = Math.abs(n); return (n < 0 ? '−' : '') + (a >= 1e6 ? (a / 1e6).toFixed(1) + 'm' : a >= 1e3 ? (a / 1e3).toFixed(a >= 1e4 ? 0 : 1) + 'k' : Math.round(a)); };
function barChart(keys) {
  const data = keys.map(k => ({ k, ...pmStats(k) })), max = Math.max(1, ...data.flatMap(d => [d.inc, d.out, d.sav]));
  const W = 340, H = 190, L = 34, B = 24, T = 8, pw = (W - L) / data.length, bw = Math.min(14, (pw - 14) / 3), y = v => T + (H - T - B) * (1 - v / max);
  const ticks = [0, .5, 1].map(f => max * f);
  const lab = k => { const [yy, mm] = k.split('-').map(Number); return mon(new Date(yy, mm - 1, 1), { month: 'short' }); };
  const bar = (x, v, c) => v > 0 ? `<path d="M${x},${y(0)}V${y(v) + 4}q0,-4 4,-4h${bw - 8}q4,0 4,4V${y(0)}z" fill="${c}"/>` : '';
  return `<svg viewBox="0 0 ${W} ${H}" class="chart" role="img" aria-label="Income, spending and savings for the last ${data.length} months">
    ${ticks.map(v => `<line x1="${L}" x2="${W}" y1="${y(v)}" y2="${y(v)}" class="grid"/><text x="${L - 6}" y="${y(v) + 4}" class="ax" text-anchor="end">${short(v)}</text>`).join('')}
    ${data.map((d, i) => { const x0 = L + i * pw + (pw - (bw * 3 + 4)) / 2; return `<g class="col" data-i="${i}">${bar(x0, d.inc, DC.in)}${bar(x0 + bw + 2, d.out, DC.out)}${bar(x0 + 2 * (bw + 2), d.sav, DC.sav)}
      <text x="${L + i * pw + pw / 2}" y="${H - 6}" class="ax" text-anchor="middle">${lab(d.k)}</text><rect x="${L + i * pw}" y="0" width="${pw}" height="${H}" fill="transparent"/></g>`; }).join('')}
  </svg>`;
}
let dashTable = false;
function dashHtml() {
  const cur = pmKey(today()), s = pmStats(cur), left = s.inc - s.out - s.sav, rate = s.inc ? Math.round(s.sav / s.inc * 100) : 0;
  const keys = [...Array(6)].map((_, i) => pmShift(cur, i - 5));
  const goals = Object.values(S.goals), byPlace = {};
  goals.forEach(g => { const w = whereOf(g); byPlace[w] = (byPlace[w] || 0) + (+g.saved || 0); });
  const places = Object.entries(byPlace).filter(e => e[1] > 0).sort((a, b) => b[1] - a[1]), pMax = Math.max(1, ...places.map(e => e[1])), pTot = places.reduce((a, e) => a + e[1], 0);
  const cats = {}; s.t.filter(t => t.kind === 'out').forEach(t => cats[t.cat] = (cats[t.cat] || 0) + (+t.amt || 0));
  let cl = Object.entries(cats).sort((a, b) => b[1] - a[1]); if (cl.length > 6) cl = [...cl.slice(0, 5), ['Other', cl.slice(5).reduce((a, e) => a + e[1], 0)]];
  const cMax = Math.max(1, ...cl.map(e => e[1]));
  const status = g => { if (g.saved >= g.target) return ['good', '✓', 'Reached']; if (!g.by || !g.start) return ['', '', 'No date']; const a = pd(g.start), b = pd(g.by), f = Math.min(1, Math.max(0, (Date.now() - a) / (b - a || 1))), exp = (g.target) * f; return g.saved >= exp * 0.95 ? ['good', '✓', 'On track'] : ['warn', '!', 'Behind by ' + money(exp - g.saved, 0)]; };
  const pp = Object.values(S.rem).filter(r => r.payday), payStart = pmRange(cur)[0], done = pp.filter(r => r.last && r.last >= payStart);
  const y = today().slice(0, 4), it = incomeTotals(), zPaid = sum(Object.values(S.tx).filter(t => t.cat === 'Zakat' && t.date.startsWith(y)), 'out'), zi = zCalc('income', S.zin.income || {});
  const hbar = (name, v, max, c, sub) => `<div class="hb"><div class="row"><span class="grow">${esc(name)}</span><b>${money(v, 0)}</b></div><div class="bar"><i style="width:${(v / max * 100).toFixed(1)}%;background:${c}"></i></div>${sub ? `<div class="muted small">${sub}</div>` : ''}</div>`;
  return `<p class="muted">${esc(pmLabel(cur))}${PAY().cycle ? ' (pay month)' : ''}</p>
  <div class="kpis">
    <div class="tile"><span><i class="sw" style="background:${DC.in}"></i>Income</span><b>${money(s.inc, 0)}</b></div>
    <div class="tile"><span><i class="sw" style="background:${DC.out}"></i>Spent</span><b>${money(s.out, 0)}</b>${S.set.budget || G().exp ? `<span class="small">of ${money(S.set.budget || G().exp, 0)} budget</span>` : ''}</div>
    <div class="tile"><span><i class="sw" style="background:${DC.sav}"></i>Saved</span><b>${money(s.sav, 0)}</b><span class="small">${rate}% of income</span></div>
    <div class="tile"><span>Left</span><b class="${left < 0 ? 'due' : ''}">${money(left, 0)}</b><span class="small">income − spent − saved</span></div>
  </div>
  <h3>Last 6 months</h3>
  <div class="tile">
    <div class="legend"><span><i class="sw" style="background:${DC.in}"></i>Income</span><span><i class="sw" style="background:${DC.out}"></i>Spent</span><span><i class="sw" style="background:${DC.sav}"></i>Saved</span></div>
    ${dashTable ? `<table class="pay"><tr><td class="muted">Month</td><td class="muted">Income</td><td class="muted">Spent</td><td class="muted">Saved</td></tr>${keys.map(k => { const d = pmStats(k); return `<tr><td>${esc(pmLabel(k))}</td><td>${money(d.inc, 0)}</td><td>${money(d.out, 0)}</td><td>${money(d.sav, 0)}</td></tr>`; }).join('')}</table>`
      : `<div class="chartwrap">${barChart(keys)}<div class="tip" id="dTip" aria-live="polite"></div></div><p class="muted small">Tap a month to see its numbers. "Saved" counts money you add to plans from this version on.</p>`}
    <div class="btns start"><button class="link" id="dTab">${dashTable ? 'Show as chart' : 'Show as table'}</button></div>
  </div>
  <h3>This payday's plan</h3>
  <div class="tile">${pp.length ? `<p class="pdone">${done.length} of ${pp.length} transfers done</p><div class="bar"><i style="width:${(done.length / pp.length * 100).toFixed(0)}%;background:${DC.sav}"></i></div>
    <ul class="checks">${pp.map(r => { const ok = done.includes(r); return `<li class="${ok ? 'ok' : ''}"><span aria-hidden="true">${ok ? '✓' : '○'}</span><span class="grow">${esc(r.name)}</span><span>${money(r.amt, 0)}</span><span class="sr">${ok ? 'done' : 'not done yet'}</span></li>`; }).join('')}</ul>`
    : '<p class="muted">No payday plan yet. Set one up in Goals → Guide.</p>'}</div>
  <h3>Where your savings are</h3>
  <div class="tile">${places.length ? `<p class="muted small">Total ${money(pTot, 0)}</p>` + places.map(([k, v]) => hbar((PLACES[k] || PLACES.other).n, v, pMax, DC.sav, Math.round(v / pTot * 100) + '%')).join('') : '<p class="muted">Nothing saved in plans yet.</p>'}</div>
  <h3>Plans</h3>
  <div class="tile">${goals.length ? goals.map(g => { const [c, ic, tx] = status(g), p = g.target ? Math.min(100, g.saved / g.target * 100) : 0; return `<div class="hb"><div class="row"><span class="grow">${esc(g.name)}</span><b>${Math.round(p)}%</b></div><div class="bar"><i style="width:${p.toFixed(1)}%"></i></div><div class="small"><span class="st ${c}">${ic ? `<span aria-hidden="true">${ic}</span> ` : ''}${esc(tx)}</span> · ${money(g.saved, 0)} of ${money(g.target, 0)}${g.by ? ' by ' + esc(mon(pd(g.by), { month: 'short', year: 'numeric' })) : ''}</div></div>`; }).join('') : '<p class="muted">No plans yet.</p>'}</div>
  <h3>Spending by category</h3>
  <div class="tile">${cl.length ? cl.map(([c, v]) => hbar(c, v, cMax, DC.out, Math.round(v / s.out * 100) + '% of spending')).join('') : '<p class="muted">No spending logged this month.</p>'}</div>
  <h3>${y} so far</h3>
  <div class="kpis">
    <div class="tile"><span>Income received</span><b>${money(it.gotYear, 0)}</b>${it.yearly ? `<span class="small">of ${money(it.yearly, 0)} expected</span>` : ''}</div>
    <div class="tile"><span>Zakat paid</span><b>${money(zPaid, 0)}</b>${zi.due ? `<span class="small">of ${money(zi.due, 0)} income zakat</span>` : ''}</div>
  </div>`;
}
function bindChart(svg, tip, keys) {
  if (!svg || !tip) return;
  svg.onclick = svg.onpointermove = e => { const g = e.target.closest('.col'); if (!g) return; const i = +g.dataset.i, d = pmStats(keys[i]);
    svg.querySelectorAll('.col').forEach(c => c.classList.toggle('dim', c !== g));
    tip.innerHTML = `<b>${esc(pmLabel(keys[i]))}</b><span><i class="sw" style="background:${DC.in}"></i>Income ${money(d.inc, 0)}</span><span><i class="sw" style="background:${DC.out}"></i>Spent ${money(d.out, 0)}</span><span><i class="sw" style="background:${DC.sav}"></i>Saved ${money(d.sav, 0)}</span>`;
  };
  const last = svg.querySelector('.col[data-i="' + (keys.length - 1) + '"]'); if (last) last.dispatchEvent(new MouseEvent('click', { bubbles: true }));
}
function bindDash() {
  const t = $('dTab'); if (t) t.onclick = () => { dashTable = !dashTable; render(); };
  const cur = pmKey(today()); bindChart(document.querySelector('#v-dash svg.chart'), $('dTip'), [...Array(6)].map((_, i) => pmShift(cur, i - 5)));
}

/* ---------- fixed bills: electricity, water, phone, wifi, rent… ---------- */
const BILL_PRESETS = [['Electricity (TNB)', 'Electricity'], ['Water', 'Water'], ['Phone', 'Phone'], ['Internet / Wi-Fi', 'Internet'], ['Rent', 'Rent'], ['House loan', 'Loan'], ['Car loan', 'Loan'], ['Takaful / insurance', 'Insurance'], ['PTPTN', 'Loan'], ['Streaming', 'Bills']];
const dueIn = (day, y, m) => ds(new Date(y, m, Math.min(+day || 1, new Date(y, m + 1, 0).getDate())));
function nextDue(day, from) { const d = pd(from); for (let k = 0; k < 3; k++) { const x = dueIn(day, d.getFullYear(), d.getMonth() + k); if (x >= from) return x; } }
const billPaid = (id, key) => Object.values(S.tx).filter(t => t.bill === id && pmKey(t.date) === key);
const billsTotal = () => Object.values(S.bills).reduce((a, b) => a + (+b.amt || 0), 0);
function billsHtml(key) {
  const list = Object.values(S.bills).sort((a, b) => (+a.day || 0) - (+b.day || 0));
  if (!list.length) return `<div class="empty">Add the bills you pay every month (electricity, water, phone, Wi-Fi…) and tick them off as you pay.<div class="btns"><button class="pri" id="addBill">Add a bill</button></div></div>`;
  const rows = list.map(b => { const paid = billPaid(b.id, key), amt = sum(paid, 'out'); return { b, paid, amt }; });
  const done = rows.filter(r => r.paid.length), paidSum = done.reduce((a, r) => a + r.amt, 0), left = rows.filter(r => !r.paid.length).reduce((a, r) => a + (+r.b.amt || 0), 0);
  return `<div class="tile"><div class="row"><span class="grow">Fixed bills<b>${money(billsTotal(), 0)}<span class="muted small"> a month</span></b></span><span>Paid ${done.length} of ${rows.length}<b class="${left ? '' : 'ok'}">${left ? money(left, 0) + ' to pay' : 'All paid'}</b></span></div>
    <div class="bar"><i style="width:${(done.length / rows.length * 100).toFixed(0)}%"></i></div>
    <table class="pay">${rows.map(({ b, paid, amt }) => `<tr><td><b>${esc(b.name)} ${billPill(b, paid, key)}</b><span class="muted">${paid.length ? 'Paid ' + esc(mon(pd(paid[paid.length - 1].date), { day: 'numeric', month: 'short' })) + (paid.length > 1 ? ' (' + paid.length + ' payments)' : '') : 'Due on the ' + esc(ord(b.day)) + (b.rem ? ' · reminder on' : '')}</span>
      <span class="muted">${paid.length ? '' : `<button class="link" data-pb="${esc(b.id)}">Pay</button> · `}<button class="link" data-eb="${esc(b.id)}">Edit</button></span></td><td>${money(paid.length ? amt : b.amt, 0)}</td></tr>`).join('')}</table>
    <div class="btns start"><button id="addBill">Add a bill</button></div></div>`;
}
// status label only: paid, overdue, due soon or upcoming (uses the bill's reminder date when there is one)
function billPill(b, paid, key) {
  if (paid.length) return '<span class="pill good">Paid</span>';
  if (key !== pmKey(today())) return '<span class="pill bad">Not paid</span>';
  const r = S.rem['bill-' + b.id], due = r ? r.date : nextDue(b.day, pmRange(key)[0]), n = daysTo(due);
  return n < 0 ? '<span class="pill bad">Overdue</span>' : n <= 3 ? '<span class="pill warn">Due soon</span>' : '<span class="pill">Upcoming</span>';
}
const ord = n => { n = +n || 1; const s = ['th', 'st', 'nd', 'rd'], v = n % 100; return n + (s[(v - 20) % 10] || s[v] || s[0]); };
let billEdit = null;
function openBill(b) {
  billEdit = b ? b.id : null; $('billTitle').textContent = b ? 'Edit bill' : 'Add a bill'; $('billPresets').hidden = !!b; $('bDel').hidden = !b;
  $('bCat').innerHTML = CATS.out.map(c => `<option${c === (b ? b.cat : 'Bills') ? ' selected' : ''}>${c}</option>`).join('');
  $('bName').value = b ? b.name : ''; $('bAmt').value = b ? b.amt : ''; $('bDay').value = b ? b.day : ''; $('bRem').checked = b ? !!b.rem : true; $('dBill').showModal(); if (!b) $('bName').focus();
}
function syncBillRem(b) {
  const id = 'bill-' + b.id;
  if (!b.rem) { delete S.rem[id]; return; }
  const old = S.rem[id]; S.rem[id] = { id, name: 'Pay ' + b.name, amt: +b.amt || 0, date: old && old.date >= today() ? dueIn(b.day, pd(old.date).getFullYear(), pd(old.date).getMonth()) : nextDue(b.day, today()), freq: 'monthly', goal: '', bill: b.id };
}
function payBill(b) { openTx(null, { kind: 'out', cat: b.cat, note: b.name, amt: b.amt, bill: b.id, title: 'Pay ' + b.name }); }
function billLogged(billId, date) { // a payment moves that bill's reminder past this pay month
  const r = S.rem['bill-' + billId], b = S.bills[billId]; if (!r || !b) return;
  const end = pmRange(pmKey(date))[1]; if (r.date <= end) { let d = r.date; while (d <= end) { const n = pd(d); n.setDate(n.getDate() + 1); d = nextDue(b.day, ds(n)); } S.rem[r.id] = { ...r, date: d }; }
}

/* ---------- budget: split income into bills, daily needs, personal, savings ---------- */
// Starting points when there is no history yet, as a share of monthly income (adjust them freely).
const BUD_GROUPS = [
  { k: 'needs', t: 'Daily needs', cats: [['Groceries', .10], ['Food', .07], ['Petrol', .06], ['Transport', .02], ['Health', .02]] },
  { k: 'life', t: 'Family, personal & giving', cats: [['Family', .05], ['Shopping', .04], ['Fun', .03], ['Sedekah', .02], ['Other', .03]] }
];
const BUD_HINT = { Groceries: 'Market, supermarket', Food: 'Eating out, coffee', Petrol: 'Fuel', Transport: 'Toll, parking, Grab, LRT', Health: 'Clinic, medicine', Family: 'Parents, kids, family', Shopping: 'Clothes, things for the home', Fun: 'Outings, hobbies, subscriptions', Sedekah: 'Sedekah, infaq, donations', Other: 'Anything else' };
function catHistory() { // average spent per category over the last 3 full pay months that have data (bills and zakat left out)
  const cur = pmKey(today()), keys = [1, 2, 3].map(i => pmShift(cur, -i)), per = {}, used = new Set();
  Object.values(S.tx).forEach(t => { if (t.kind !== 'out' || t.bill || t.cat === 'Zakat') return; const k = pmKey(t.date); if (!keys.includes(k)) return; used.add(k); per[t.cat] = (per[t.cat] || 0) + (+t.amt || 0); });
  const n = used.size; if (!n) return { n: 0, avg: {} };
  Object.keys(per).forEach(c => per[c] /= n); return { n, avg: per };
}
const r5 = n => Math.max(0, Math.round(n / 5) * 5);
function budSuggest() {
  const I = incomeTotals().monthly; if (!I) return null;
  const h = catHistory(), bills = Object.values(S.bills).map(b => ({ k: 'bill:' + b.id, name: b.name, amt: +b.amt || 0, hint: 'Due on the ' + ord(b.day) }));
  const known = new Set(BUD_GROUPS.flatMap(g => g.cats.map(c => c[0])));
  const groups = BUD_GROUPS.map(g => ({ ...g, lines: g.cats.map(([c, pct]) => ({ k: c, name: c, amt: r5(h.n && h.avg[c] != null ? h.avg[c] : I * pct), hint: BUD_HINT[c], from: h.n && h.avg[c] != null ? 'hist' : 'pct' })) }));
  Object.entries(h.avg).filter(([c]) => !known.has(c)).forEach(([c, v]) => groups[1].lines.push({ k: c, name: c, amt: r5(v), hint: 'From what you spent', from: 'hist' })); // other categories you use
  const billSum = bills.reduce((a, l) => a + l.amt, 0), needSum = groups[0].lines.reduce((a, l) => a + l.amt, 0);
  let lifeSum = groups[1].lines.reduce((a, l) => a + l.amt, 0);
  const zi = zCalc('income', { ...(S.zin.income || {}), monthly: I, other: incomeTotals().yearlyOnly }), zak = zi.due > 0 ? Math.ceil(zi.due / 12) : 0;
  // keep at least 20% of income for savings: trim personal spending (down to half) if needed
  const minSave = I * 0.2, room = I - zak - billSum - needSum - lifeSum;
  if (room < minSave && lifeSum) { const cut = Math.min(lifeSum / 2, minSave - room); groups[1].lines.forEach(l => l.amt = r5(l.amt - cut * l.amt / lifeSum)); lifeSum = groups[1].lines.reduce((a, l) => a + l.amt, 0); }
  const spend = billSum + needSum + lifeSum, sv = suggest(spend);
  return { I, bills, groups, spend, save: sv.lines, zak, hist: h.n };
}
let budDraft = null; // editable copy: { bills, groups, save }
function budCurrent() { return S.set.bud && S.set.bud.cats ? S.set.bud : null; }
function budTotals(d) { const I = incomeTotals().monthly, bills = d.bills.reduce((a, l) => a + (+l.amt || 0), 0), cats = d.groups.reduce((a, g) => a + g.lines.reduce((b, l) => b + (+l.amt || 0), 0), 0), save = d.save.reduce((a, l) => a + (+l.amt || 0), 0); return { I, bills, cats, save, spend: bills + cats, left: I - bills - cats - save }; }
const pctI = (v, I) => !I ? '' : v > 0 && v / I < .005 ? '<1%' : Math.round(v / I * 100) + '%';
const perWeek = v => money(v * 12 / 52, 0) + ' a week';
function budTable(d, edit) {
  const T = budTotals(d), row = (l, sec, i, gi) => `<tr><td><b>${esc(l.name)}</b><span class="muted">${esc(l.hint || '')}${['Petrol', 'Food', 'Groceries'].includes(l.name) && +l.amt ? ' · about ' + perWeek(+l.amt) : ''}</span></td><td>${edit ? `<input class="amt-in" type="number" inputmode="decimal" min="0" step="5" value="${esc(l.amt)}" data-sec="${sec}" data-i="${i}"${gi != null ? ` data-g="${gi}"` : ''} aria-label="${esc(l.name)} amount">` : money(l.amt, 0)}<span class="muted">${pctI(+l.amt || 0, T.I)}</span></td></tr>`;
  const head = (t, v) => `<tr class="grp"><td>${esc(t)}</td><td>${money(v, 0)}<span class="muted">${pctI(v, T.I)}</span></td></tr>`;
  const gsum = g => g.lines.reduce((a, l) => a + (+l.amt || 0), 0);
  return `<table class="pay bud">
    ${d.bills.length ? head('Fixed bills', T.bills) + d.bills.map((l, i) => row(l, 'bills', i)).join('') : ''}
    ${d.groups.map((g, gi) => head(g.t, gsum(g)) + g.lines.map((l, i) => row(l, 'groups', i, gi)).join('')).join('')}
    ${head('Zakat & savings (moved on payday)', T.save)}${d.save.map((l, i) => row({ ...l, hint: '→ ' + (PLACES[l.where] || PLACES.other).n }, 'save', i)).join('')}
    <tr class="grp"><td>${T.left >= 0 ? 'Left as a buffer' : 'Over your income by'}</td><td class="${T.left < 0 ? 'due' : ''}">${money(Math.abs(T.left), 0)}<span class="muted">${pctI(Math.abs(T.left), T.I)}</span></td></tr>
  </table>`;
}
function budSplitBar(d) {
  const T = budTotals(d); if (!T.I) return '';
  const seg = [['Bills', T.bills, DC.in], ['Spending', T.cats, DC.out], ['Savings & zakat', T.save, DC.sav]].filter(s => s[1] > 0), tot = Math.max(T.I, T.spend + T.save);
  return `<div class="splitbar" role="img" aria-label="${seg.map(s => s[0] + ' ' + pctI(s[1], T.I)).join(', ')}">${seg.map(s => `<i style="width:${(s[1] / tot * 100).toFixed(1)}%;background:${s[2]}"></i>`).join('')}</div>
    <div class="legend">${seg.map(s => `<span><i class="sw" style="background:${s[2]}"></i>${esc(s[0])} ${pctI(s[1], T.I)}</span>`).join('')}</div>`;
}
function budgetHtml() {
  const it = incomeTotals(), cur = budCurrent();
  if (!it.monthly) return `<div class="empty">Add your income first (salary and any side income), then the app suggests how to split it.<div class="btns"><button class="pri" id="budInc">Add income</button></div></div>`;
  const head = `<div class="tile"><span>Monthly income</span><b class="bigb">${money(it.monthly, 0)}</b><span class="small">${it.n} income source${it.n > 1 ? 's' : ''}${it.yearlyOnly ? ' · plus ' + money(it.yearlyOnly, 0) + ' a year in bonuses (not counted here)' : ''} · <button class="link" id="budInc">Edit income</button></span></div>`;
  if (budDraft) return head + `<h3>${budDraft.isNew ? 'Suggested budget' : 'Edit your budget'}</h3><div class="tile">${budSplitBar(budDraft)}<div id="budEdit">${budTable(budDraft, true)}</div>
    <div class="btns start"><button class="pri" id="budSave">Use this budget</button><button class="ghost" id="budCancel">Cancel</button></div>
    <p class="muted small">Using it sets your monthly spending budget per category, and turns the savings lines into payday reminders.</p></div>`;
  if (!cur) { const s = budSuggest(); return head + `<h3>Suggested budget</h3><div class="tile">${budSplitBar(s)}${budTable(s)}
    <p class="muted small">${s.hist ? 'Spending amounts come from your average over the last ' + s.hist + ' month' + (s.hist > 1 ? 's' : '') + '; ' : 'You have no spending history yet, so amounts start from common shares of income; '}bills use your fixed bills. At least 20% goes to zakat and savings: zakat first, then your emergency fund and plans. About 5% stays as a buffer.</p>
    <div class="btns start"><button class="pri" id="budAccept">Accept suggestion</button><button id="budOwn">Change it to my own</button></div></div>`; }
  // tracking against the saved budget, this pay month
  const key = pmKey(today()), spent = {}; Object.values(S.tx).filter(t => t.kind === 'out' && pmKey(t.date) === key && !t.bill && t.cat !== 'Zakat').forEach(t => spent[t.cat] = (spent[t.cat] || 0) + (+t.amt || 0));
  const billPaidSum = Object.values(S.tx).filter(t => t.kind === 'out' && t.bill && pmKey(t.date) === key).reduce((a, t) => a + (+t.amt || 0), 0);
  const days = Math.max(1, daysTo(pmRange(key)[1]) + 1), d = { bills: cur.bills || [], groups: cur.groups, save: cur.save || [] };
  const T = budTotals(d), totSpent = Object.values(spent).reduce((a, v) => a + v, 0) + billPaidSum, totLeft = T.spend - totSpent;
  const line = (name, b, s) => { const left = b - s, p = b ? Math.min(100, s / b * 100) : (s ? 100 : 0); return `<div class="hb"><div class="row"><span class="grow">${esc(name)}</span><b class="${left < 0 ? 'due' : ''}">${left < 0 ? 'Over ' + money(-left, 0) : money(left, 0) + ' left'}</b></div><div class="bar"><i style="width:${p.toFixed(1)}%;${left < 0 ? 'background:var(--bad)' : ''}"></i></div><div class="muted small">${money(s, 0)} of ${money(b, 0)}${left > 0 && ['Food', 'Petrol', 'Groceries'].includes(name) ? ' · about ' + money(left / days, 0) + ' a day until ' + esc(mon(pd(pmRange(key)[1]), { day: 'numeric', month: 'short' })) : ''}</div></div>`; };
  const extra = Object.keys(spent).filter(c => !d.groups.some(g => g.lines.some(l => l.name === c)));
  return head + `<h3>This month (${esc(pmLabel(key))})</h3>
    <div class="kpis"><div class="tile"><span>Spending budget</span><b>${money(T.spend, 0)}</b></div><div class="tile"><span>${totLeft >= 0 ? 'Left to spend' : 'Over budget'}</span><b class="${totLeft < 0 ? 'due' : ''}">${money(Math.abs(totLeft), 0)}</b><span class="small">${days} day${days > 1 ? 's' : ''} to go</span></div></div>
    <div class="tile">${d.bills.length ? line('Fixed bills', T.bills, billPaidSum) : ''}${d.groups.flatMap(g => g.lines).filter(l => +l.amt || spent[l.name]).map(l => line(l.name, +l.amt || 0, spent[l.name] || 0)).join('')}${extra.map(c => line(c, 0, spent[c])).join('')}</div>
    <h3>Your budget</h3><div class="tile">${budSplitBar(d)}${budTable(d)}
    <div class="btns start"><button id="budEditBtn">Edit</button><button class="ghost" id="budNew">Get a new suggestion</button></div>
    <p class="muted small">Saved ${esc(mon(pd(cur.saved), { day: 'numeric', month: 'short', year: 'numeric' }))}. Get a new suggestion after a pay rise, a new bill or a new plan.</p></div>`;
}
function budApply(d) {
  const clean = l => ({ ...l, amt: r2(+l.amt || 0) });
  const bills = d.bills.map(clean), groups = d.groups.map(g => ({ k: g.k, t: g.t, lines: g.lines.map(clean) })), save = d.save.map(clean);
  const cats = {}; groups.forEach(g => g.lines.forEach(l => cats[l.name] = l.amt));
  bills.forEach(l => { const b = S.bills[l.k.slice(5)]; if (b && b.amt !== l.amt) { b.amt = l.amt; syncBillRem(b); } }); // edited bill amounts update the bill
  const spend = bills.reduce((a, l) => a + l.amt, 0) + Object.values(cats).reduce((a, v) => a + v, 0);
  S.set.bud = { bills, groups, save, cats, saved: today() }; S.set.budget = Math.round(spend); G().exp = Math.round(spend);
  budDraft = null; applyPlan(save); // savings lines become payday reminders (also persists and renders)
}
function bindBudget() {
  const on = (id, fn) => { const b = $(id); if (b) b.onclick = fn; };
  const deep = o => JSON.parse(JSON.stringify(o));
  on('budInc', () => { location.hash = 'plan'; planMode = 'guide'; render(); setTimeout(() => { const b = $('incBox'); if (b) b.scrollIntoView({ block: 'center' }); }, 50); });
  on('budAccept', () => budApply(budSuggest()));
  on('budOwn', () => { budDraft = { ...deep(budSuggest()), isNew: 1 }; render(); });
  on('budEditBtn', () => { const c = budCurrent(); budDraft = deep({ bills: c.bills || [], groups: c.groups, save: c.save || [] }); render(); });
  on('budNew', () => { S.set.bud = null; persist(); render(); });
  on('budCancel', () => { budDraft = null; render(); });
  on('budSave', () => budApply(budDraft));
  const ed = $('budEdit'); if (ed) ed.oninput = e => { const i = e.target; if (!i.dataset.sec) return; const v = i.value === '' ? '' : +i.value; if (i.dataset.sec === 'groups') budDraft.groups[+i.dataset.g].lines[+i.dataset.i].amt = v; else budDraft[i.dataset.sec][+i.dataset.i].amt = v; const T = budTotals(budDraft), last = ed.querySelector('tr:last-child'); last.innerHTML = `<td>${T.left >= 0 ? 'Left as a buffer' : 'Over your income by'}</td><td class="${T.left < 0 ? 'due' : ''}">${money(Math.abs(T.left), 0)}<span class="muted">${pctI(Math.abs(T.left), T.I)}</span></td>`; };
  ed && ed.addEventListener('change', () => { const sc = scrollY; $('budBody').innerHTML = budgetHtml(); bindBudget(); scrollTo(0, sc); });
}

/* ---------- transactions ---------- */
const CATS = { out: ['Food', 'Groceries', 'Transport', 'Petrol', 'Electricity', 'Water', 'Phone', 'Internet', 'Bills', 'Rent', 'Loan', 'Insurance', 'Shopping', 'Health', 'Family', 'Sedekah', 'Zakat', 'Fun', 'Other'], in: ['Salary', 'Side income', 'Bonus', 'Gift', 'Refund', 'Other'] };
const ICO = {
  in: '<svg viewBox="0 0 24 24"><path d="M12 19V5M6 11l6-6 6 6"/></svg>',
  out: '<svg viewBox="0 0 24 24"><path d="M12 5v14M6 13l6 6 6-6"/></svg>',
  bill: '<svg viewBox="0 0 24 24"><path d="M6 3h12v18l-3-2-3 2-3-2-3 2z"/><path d="M9 8h6M9 12h6"/></svg>',
  sav: '<svg viewBox="0 0 24 24"><path d="M5 12a7 6 0 0 1 14 0v3a2 2 0 0 1-2 2H7a2 2 0 0 1-2-2z"/><path d="M10 5h4"/></svg>',
  bell: '<svg viewBox="0 0 24 24"><path d="M6 16V11a6 6 0 0 1 12 0v5l2 2H4z"/><path d="M10 20a2 2 0 0 0 4 0"/></svg>'
};
// one transaction row; tapping it opens the edit sheet (Delete is inside)
const txRow = (t, noDate) => `<button class="tx" data-et="${esc(t.id)}" aria-label="${esc((t.note || t.cat) + ', ' + (t.kind === 'in' ? 'received ' : 'spent ') + money(t.amt))}. Tap to edit"><span class="ic ${t.bill ? 'bill' : t.kind === 'in' ? 'in' : ''}">${t.bill ? ICO.bill : t.kind === 'in' ? ICO.in : ICO.out}</span><span class="grow"><span class="t">${esc(t.note || t.cat)}</span><span class="s">${esc(t.note ? t.cat : t.kind === 'in' ? 'Money in' : 'Spending')}${noDate ? '' : ' · ' + esc(mon(pd(t.date), { day: 'numeric', month: 'short' }))}</span></span><span class="v ${t.kind}">${t.kind === 'in' ? '+' : '−'}${money(t.amt)}</span></button>`;
const txs = () => Object.values(S.tx).sort((a, b) => b.date.localeCompare(a.date) || (b.ts || 0) - (a.ts || 0));
const sum = (arr, k) => arr.filter(t => t.kind === k).reduce((a, t) => a + (+t.amt || 0), 0);
let month = null;

/* ---------- reminders ---------- */
function remCard(r) {
  const n = daysTo(r.date), g = r.goal && S.goals[r.goal];
  return `<div class="item"><div class="row"><b class="grow">${esc(r.name)}</b>${r.amt ? `<span class="amt">${money(r.amt)}</span>` : ''}</div>
  <div class="muted small"><span class="${n <= 2 ? 'due' : ''}">${esc(whenTxt(r.date))}</span> · ${FREQ[r.freq] || ''}${g ? ' · adds to ' + esc(g.name) : ''}</div>
  <div class="acts"><button class="pri" data-done="${esc(r.id)}">${g ? 'Saved it' : r.bill ? 'Paid' : 'Done'}</button><button data-er="${esc(r.id)}">Edit</button><button class="ghost" data-dr="${esc(r.id)}">Delete</button></div></div>`;
}

/* phone notifications (Android app only) */
const LN = () => window.Capacitor && window.Capacitor.Plugins && window.Capacitor.Plugins.LocalNotifications;
const nid = s => { let h = 7; for (const c of s) h = (h * 31 + c.charCodeAt(0)) | 0; return Math.abs(h) % 2000000000; };
async function cancelNotifs(pid) { const ln = LN(); if (!ln) return; try { const p = await ln.getPending(); const mine = (p.notifications || []).filter(n => n.extra && n.extra.p === pid); if (mine.length) await ln.cancel({ notifications: mine.map(n => ({ id: n.id })) }); } catch (e) {} }
let notifAsked = false;
async function scheduleNotifs() {
  const ln = LN(); if (!ln || !prof) return;
  try {
    const rems = Object.values(S.rem);
    let perm = await ln.checkPermissions();
    if (perm.display !== 'granted') { if (!rems.length || notifAsked) return; notifAsked = true; perm = await ln.requestPermissions(); if (perm.display !== 'granted') return; }
    await cancelNotifs(prof.id);
    const list = [];
    for (const r of rems) {
      const at = pd(r.date); at.setHours(9, 0, 0, 0);
      if (at > new Date()) list.push({ id: nid(prof.id + r.id), title: r.name, body: (r.amt ? money(r.amt) + ' · ' : '') + 'Due today · ' + prof.name, schedule: { at, allowWhileIdle: true }, extra: { p: prof.id } });
      const before = new Date(at); before.setDate(before.getDate() - 1);
      if (before > new Date()) list.push({ id: nid(prof.id + r.id + 'b'), title: r.name + ' tomorrow', body: (r.amt ? money(r.amt) + ' · ' : '') + 'Due ' + mon(pd(r.date), { day: 'numeric', month: 'short' }), schedule: { at: before, allowWhileIdle: true }, extra: { p: prof.id } });
    }
    list.sort((a, b) => a.schedule.at - b.schedule.at);
    if (list.length) await ln.schedule({ notifications: list.slice(0, 60) });
  } catch (e) { console.warn('notifications', e); }
}

/* ---------- zakat ---------- */
const Z = () => S.set.z;
const nisab = () => +Z().nisab || 0;
const ZT = [
  { k: 'income', t: 'Pendapatan', sub: 'Income' },
  { k: 'savings', t: 'Simpanan', sub: 'Savings' },
  { k: 'gold', t: 'Emas', sub: 'Gold' },
  { k: 'epf', t: 'KWSP', sub: 'EPF' },
  { k: 'shares', t: 'Saham', sub: 'Shares' },
  { k: 'business', t: 'Perniagaan', sub: 'Business' },
  { k: 'fitrah', t: 'Fitrah', sub: '' }
];
const num = (id, label, help) => `<label>${label}<input id="z_${id}" type="number" inputmode="decimal" step="0.01" min="0">${help ? `<span class="small">${help}</span>` : ''}</label>`;
const ZF = {
  income: () => `<div class="seg" role="group" aria-label="I am"><button type="button" data-k="m" aria-pressed="true">Lelaki · Man</button><button type="button" data-k="f" aria-pressed="false">Perempuan · Woman</button></div>
    <h4>A. Income from all sources</h4>
    ${num('monthly', 'Monthly income (salary, allowances, side income)', 'MAINPP multiplies this by 12.')}${num('other', 'Bonus or other lump sums this year (optional)')}
    <button type="button" id="zFill">Fill in from my income</button>
    <h4>B. Allowed deductions (per year)</h4>
    <div id="zFam" class="split">${num('spouses', 'Wives (count) · RM ' + esc(Z().spouse) + ' each')}${num('kids', 'Children (count) · RM ' + esc(Z().child) + ' each')}</div>
    ${num('parents', 'Money given to parents per month')}
    ${num('epfPct', 'EPF (KWSP) contribution %')}
    ${num('th', 'Tabung Haji savings per month')}
    <div class="split">${num('moccis', 'Moccis shares bought this year')}${num('bank', 'Bank Persatuan shares this year')}</div>`,
  savings: () => `${num('bal', 'Lowest total balance during the year (all savings accounts, Tabung Haji, ASB…)', 'Use the lowest balance held for a full year (haul).')}<button type="button" id="zFillS">Use total saved in my plans</button>`,
  gold: () => `${num('kept', 'Gold kept / stored (grams)')}${num('worn', 'Gold jewellery you wear (grams)')}`,
  epf: () => num('wd', 'Amount withdrawn from EPF this year'),
  shares: () => num('val', 'Total value of shares (units × market price at year end): ASNB, Bursa shares, etc.', 'Leave out shares whose company already pays zakat for you.'),
  business: () => `${num('assets', 'A. Current assets (stock, receivables, short-term investments, fixed deposits, cash in bank and in hand)')}${num('liab', 'B. Allowed current liabilities (creditors, accrued operating costs, this year\'s tax)')}${num('adj', 'Adjustments: + fixed assets bought at end of haul, + profit taken out; − non-halal income, − already-zakat income (use a minus sign)')}${num('own', 'Muslim ownership %', 'Usually 100 for a sole proprietor.')}`,
  fitrah: () => `<label>Rice you usually eat<select id="z_tier"><option value="f1">Imported white / Thai white rice · RM ${esc(Z().f1)}</option><option value="f2">Parboiled or brown rice · RM ${esc(Z().f2)}</option><option value="f3">Fragrant, pulut, ponni, calrose, basmati · RM ${esc(Z().f3)}</option></select></label>${num('people', 'Number of people (you and your dependants)')}`
};
function zCalc(k, v) {
  const N = nisab(), rate = 0.025, out = { lines: [], due: 0, note: '' };
  const need = () => { if (!N) { out.note = 'Set the nisab first (tap Zakat settings).'; return false; } return true; };
  if (k === 'income') {
    const female = v.sex === 'f', mon = v.monthly || 0, annual = mon * 12 + (v.other || 0);
    out.lines.push(['A. Yearly income', annual]);
    const epfPct = v.epfPct === undefined || v.epfPct === '' ? +Z().epf || 0 : +v.epfPct;
    const ded = [['Self (diri)', +Z().self || 0], ...(female ? [] : [['Wives × ' + (v.spouses || 0), (v.spouses || 0) * (+Z().spouse || 0)], ['Children × ' + (v.kids || 0), (v.kids || 0) * (+Z().child || 0)]]),
      ['Parents (12 × ' + money(v.parents || 0, 0) + ')', (v.parents || 0) * 12], ['EPF ' + epfPct + '%', annual * epfPct / 100], ['Tabung Haji (12 × ' + money(v.th || 0, 0) + ')', (v.th || 0) * 12],
      ...(female ? [] : [['Moccis shares', v.moccis || 0], ['Bank Persatuan shares', v.bank || 0]])].filter(x => x[1]);
    ded.forEach(d => out.lines.push(['− ' + d[0], d[1]]));
    const base = Math.max(0, annual - ded.reduce((a, d) => a + d[1], 0));
    out.lines.push(['C. Income liable for zakat (A − B)', base]);
    if (!annual || !need()) return out;
    if (base >= N) { out.due = base * rate; out.note = 'Above the nisab (' + money(N, 0) + '), so zakat is wajib. Through Skim Sakinah (salary deduction) that is ' + money(out.due / 12) + ' a month.'; }
    else out.note = 'Below the nisab (' + money(N, 0) + '), so income zakat is not yet wajib. You can still give sedekah.';
    if (female) out.note += ' For women MAINPP allows only the self, parents, EPF and Tabung Haji deductions.';
  } else if (k === 'savings' || k === 'epf' || k === 'shares' || k === 'business') {
    const own = v.own === undefined || v.own === '' ? 100 : +v.own, base = k === 'savings' ? v.bal : k === 'epf' ? v.wd : k === 'shares' ? v.val : Math.max(0, (v.assets || 0) - (v.liab || 0) + (v.adj || 0));
    if (k === 'business') { out.lines.push(['A. Current assets', v.assets || 0], ['− B. Liabilities', v.liab || 0]); if (v.adj) out.lines.push(['Adjustments', v.adj]); }
    out.lines.push(['Zakatable amount', base || 0]);
    if (!base || !need()) return out;
    if (base >= N) { out.due = base * rate * (k === 'business' ? own / 100 : 1); out.note = 'At or above the nisab (' + money(N, 0) + '), so 2.5% is due' + (k === 'business' && own !== 100 ? ' on the ' + own + '% Muslim-owned share.' : '.'); } else out.note = 'Below the nisab (' + money(N, 0) + '), so no zakat is due on this.';
  } else if (k === 'gold') {
    const price = +Z().gold, uruf = +Z().uruf || 0, kept = v.kept || 0, worn = v.worn || 0;
    const keptZ = kept >= 85 ? kept : 0, wornZ = Math.max(0, worn - uruf), g = keptZ + wornZ;
    out.lines.push(['Stored gold' + (kept && kept < 85 ? ' (below 85 g)' : ''), keptZ, 'g'], ['Worn gold above \u2019uruf ' + uruf + ' g', wornZ, 'g']);
    if (!kept && !worn) return out;
    if (!g) { out.note = 'Stored gold under 85 g and worn gold within the \u2019uruf (' + uruf + ' g) are not charged.'; return out; }
    if (!price) { out.note = 'Enter today\'s gold price per gram in Zakat settings to get the value.'; return out; }
    out.lines.push(['Value at ' + money(price) + '/g', g * price]);
    out.due = g * price * rate; out.note = '2.5% of the value of the gold that is charged.';
  } else if (k === 'fitrah') {
    const r = +Z()[v.tier || 'f1'] || 0, n = v.people || 0;
    out.lines.push(['Rate per person', r], ['People', n, '']);
    out.due = n * r; out.note = n ? 'Best paid after dawn on 1 Syawal and before the Eid prayer; allowed throughout Ramadan.' : '';
  }
  out.due = r2(out.due); return out;
}
let zType = 'income';
function zVals() { const v = { ...(S.zin[zType] || {}) }; return v; }
function zDraw() {
  $('zTypes').innerHTML = ZT.map(t => `<button role="tab" data-z="${t.k}" aria-selected="${t.k === zType}">${t.t}${t.sub ? ` <span class="small">· ${t.sub}</span>` : ''}</button>`).join('');
  $('fZ').innerHTML = ZF[zType]();
  const v = zVals();
  $('fZ').querySelectorAll('input[id^=z_]').forEach(i => { const k = i.id.slice(2); if (i.type === 'checkbox') i.checked = v[k] !== false; else if (v[k] != null && v[k] !== '') i.value = v[k]; });
  const seg = $('fZ').querySelector('.seg');
  if (seg) { const m = v.sex || 'm'; seg.querySelectorAll('button').forEach(b => { b.setAttribute('aria-pressed', b.dataset.k === m); b.onclick = () => { S.zin[zType] = { ...zVals(), sex: b.dataset.k }; persist(); zDraw(); }; }); $('zFam').hidden = m === 'f'; }
  const epf = $('z_epfPct'); if (epf && (v.epfPct === undefined || v.epfPct === '')) epf.value = Z().epf;
  const tier = $('z_tier'); if (tier) tier.value = v.tier || 'f1';
  const f = $('zFill'); if (f) f.onclick = () => { const it = incomeTotals(); if (it.n) { S.zin.income = { ...zVals(), monthly: r2(it.monthly), other: r2(it.yearlyOnly) }; persist(); zDraw(); return toast('Filled in from your income list'); } const y = today().slice(0, 4), inc = Object.values(S.tx).filter(t => t.kind === 'in' && t.date.startsWith(y)), sal = inc.filter(t => t.cat === 'Salary'), ms = new Set(sal.map(t => t.date.slice(0, 7))).size; if (!inc.length) return toast('No income logged this year yet.'); S.zin.income = { ...zVals(), monthly: ms ? r2(sum(sal, 'in') / ms) : 0, other: r2(sum(inc.filter(t => t.cat !== 'Salary'), 'in')) }; persist(); zDraw(); toast('Filled in from ' + inc.length + ' income entries'); };
  const fs = $('zFillS'); if (fs) fs.onclick = () => { S.zin.savings = { ...zVals(), bal: r2(Object.values(S.goals).reduce((a, g) => a + (+g.saved || 0), 0)) }; persist(); zDraw(); };
  zResult();
}
function zResult() {
  const r = zCalc(zType, zVals()), t = ZT.find(x => x.k === zType);
  $('zRes').innerHTML = `<div class="tile"><span>Zakat ${esc(t.t.toLowerCase())}${zType === 'income' ? ' for the year' : ''}</span><div class="big">${money(r.due)}</div>
  ${r.lines.length ? `<table>${r.lines.map(l => `<tr><td>${esc(l[0])}</td><td>${l[2] !== undefined ? esc((+l[1] || 0).toLocaleString('en-MY', { maximumFractionDigits: 2 }) + (l[2] ? ' ' + l[2] : '')) : money(l[1])}</td></tr>`).join('')}</table>` : ''}
  ${r.note ? `<p class="muted small">${esc(r.note)}</p>` : ''}${r.due > 0 ? `<div class="btns start"><button class="pri" id="zPay">Record as paid</button><button id="zRemind">${zType === 'income' ? 'Remind me monthly' : 'Remind me yearly'}</button></div>` : ''}</div>`;
  const p = $('zPay'); if (p) p.onclick = () => { const id = uid(); put('tx', id, { id, kind: 'out', amt: r.due, cat: 'Zakat', note: 'Zakat ' + t.t.toLowerCase(), date: today(), ts: Date.now() }); toast('Recorded ' + money(r.due) + ' zakat paid', () => del('tx', id)); };
  const rm = $('zRemind'); if (rm) rm.onclick = () => { openRem({ id: null, name: 'Zakat ' + t.t.toLowerCase(), amt: r.due, date: nextDate(today(), 'yearly'), freq: zType === 'income' ? 'monthly' : 'yearly', goal: '' }, true); if (zType === 'income') { $('rAmt').value = r2(r.due / 12); } };
}
$('fZ').addEventListener('input', e => { const i = e.target; if (!i.id.startsWith('z_')) return; const v = zVals(); v[i.id.slice(2)] = i.type === 'checkbox' ? i.checked : i.tagName === 'SELECT' ? i.value : (i.value === '' ? '' : +i.value); S.zin[zType] = v; persist(); zResult(); });
$('zTypes').onclick = e => { const b = e.target.closest('[data-z]'); if (b) { zType = b.dataset.z; zDraw(); } };
$('zSetBtn').onclick = () => { const z = Z(); for (const [id, k] of [['zsGold', 'gold'], ['zsNisab', 'nisab'], ['zsYear', 'nisabYear'], ['zsSelf', 'self'], ['zsSpouse', 'spouse'], ['zsChild', 'child'], ['zsEpf', 'epf'], ['zsUruf', 'uruf'], ['zsF1', 'f1'], ['zsF2', 'f2'], ['zsF3', 'f3']]) $(id).value = z[k] ?? ''; $('dZSet').showModal(); };
$('fZSet').onsubmit = e => { e.preventDefault(); const z = Z(); for (const [id, k] of [['zsGold', 'gold'], ['zsNisab', 'nisab'], ['zsYear', 'nisabYear'], ['zsSelf', 'self'], ['zsSpouse', 'spouse'], ['zsChild', 'child'], ['zsEpf', 'epf'], ['zsUruf', 'uruf'], ['zsF1', 'f1'], ['zsF2', 'f2'], ['zsF3', 'f3']]) z[k] = $(id).value === '' ? '' : +$(id).value; persist(); $('dZSet').close(); render(); };

/* ---------- render ---------- */
function render() {
  if (!S) return;
  $('whoName').textContent = prof.name; $('whoAv').textContent = prof.name[0].toUpperCase();
  $('hdrDate').textContent = mon(new Date(), { weekday: 'short', day: 'numeric', month: 'short' });
  const goals = Object.values(S.goals).sort((a, b) => (a.ts || 0) - (b.ts || 0)), rems = Object.values(S.rem).sort((a, b) => a.date.localeCompare(b.date));
  // home
  const saved = goals.reduce((a, g) => a + (+g.saved || 0), 0), target = goals.reduce((a, g) => a + (+g.target || 0), 0);
  const cm = pmKey(today()), mt = txs().filter(t => pmKey(t.date) === cm), mOut = sum(mt, 'out'), mIn = sum(mt, 'in');
  $('mInL').textContent = PAY().cycle ? 'Income this pay month' : 'Income this month'; $('mOutL').textContent = PAY().cycle ? 'Spent this pay month' : 'Spent this month';
  $('mIn').textContent = money(mIn);
  $('mOut').textContent = money(mOut) + (S.set.budget ? ' / ' + money(S.set.budget, 0) : '');
  $('mOut').className = S.set.budget && mOut > S.set.budget ? 'due' : '';
  { // hero: safe to spend today = (spending budget − spent this pay month) ÷ days left. Same sums as before, shown first.
    const bud = S.set.budget || +G().exp || 0, left = bud - mOut, sav = savedIn(cm), avail = mIn - mOut - sav;
    const end = PAY().cycle ? nextPayday(ds(new Date(Date.now() + 864e5))) : null, days = Math.max(1, PAY().cycle ? daysTo(end) : daysTo(pmRange(cm)[1]) + 1);
    const endTxt = PAY().cycle ? 'payday (' + mon(pd(end), { day: 'numeric', month: 'short' }) + ')' : 'month end';
    const sp = bud ? Math.min(100, mOut / bud * 100) : 0;
    $('hero').innerHTML = bud ? `<div class="lbl">Safe to spend today</div><div class="big">${money(Math.max(0, left) / days, 0)}</div>
      <div class="sub" id="payLeft">${left >= 0 ? `${money(left, 0)} left until ${esc(endTxt)} · ${days} day${days > 1 ? 's' : ''}` : `Over your ${money(bud, 0)} spending budget by ${money(-left, 0)}`}</div>
      <div class="bar" role="img" aria-label="${Math.round(sp)}% of budget spent"><i class="${left < 0 ? 'over' : ''}" style="width:${sp.toFixed(1)}%"></i></div>
      <div class="sub">${money(mOut, 0)} of ${money(bud, 0)} spent</div>
      <div class="stats"><div><span>Available this month</span><b>${money(avail, 0)}</b></div><div><span>Saved toward goals</span><b id="heroBig">${money(saved, 0)}</b></div></div>`
    : `<div class="lbl">Available this month</div><div class="big">${money(avail, 0)}</div>
      <div class="sub">Income − spent − saved this ${PAY().cycle ? 'pay ' : ''}month. Set a budget to see how much is safe to spend each day.</div>
      <div class="stats"><div><span>Saved toward goals</span><b id="heroBig">${money(saved, 0)}</b></div><div><span>Goals progress</span><b>${goals.length ? Math.round(target ? saved / target * 100 : 0) + '%' : '—'}</b></div></div>
      <button class="cta" data-go="budget">Set up my budget</button>`;
  }
  { // budget overview (reads the saved budget; no new maths)
    const bud = S.set.budget || +G().exp || 0, cur = S.set.bud;
    if (!bud) $('homeBud').innerHTML = `<p class="muted" style="margin:0">Get a suggested split of your income for bills, food, petrol, savings and more.</p><div class="btns start"><button class="pri" data-go="budget">Get a suggestion</button></div>`;
    else {
      const spent = {}; mt.filter(t => t.kind === 'out' && !t.bill && t.cat !== 'Zakat').forEach(t => spent[t.cat] = (spent[t.cat] || 0) + (+t.amt || 0));
      const lines = cur ? cur.groups.flatMap(g => g.lines).filter(l => +l.amt).map(l => [l.name, +l.amt, spent[l.name] || 0]).sort((x, y) => y[2] / y[1] - x[2] / x[1]).slice(0, 3) : [];
      const hl = (n, b, v) => { const l = b - v; return `<div class="hb"><div class="row"><span class="grow">${esc(n)}</span><b class="${l < 0 ? 'due' : ''}">${l < 0 ? 'Over ' + money(-l, 0) : money(l, 0) + ' left'}</b></div><div class="bar"><i class="${l < 0 ? 'over' : ''}" style="width:${(b ? Math.min(100, v / b * 100) : 100).toFixed(1)}%"></i></div></div>`; };
      $('homeBud').innerHTML = `<div class="row"><span class="grow"><span class="muted small">Spent</span><b style="font-size:20px">${money(mOut, 0)} <span class="muted small" style="font-weight:500">of ${money(bud, 0)}</span></b></span><span class="pill ${mOut > bud ? 'bad' : mOut > bud * .85 ? 'warn' : 'good'}">${mOut > bud ? 'Over budget' : Math.round(mOut / bud * 100) + '% used'}</span></div>
        <div class="bar"><i class="${mOut > bud ? 'over' : ''}" style="width:${Math.min(100, mOut / bud * 100).toFixed(1)}%"></i></div>${lines.length ? `<div style="margin-top:6px">${lines.map(l => hl(...l)).join('')}</div>` : ''}`;
    }
  }
  const soon = rems.filter(r => daysTo(r.date) <= 14).slice(0, 4);
  const due = rems.filter(r => daysTo(r.date) <= 2).length; $('bellBadge').hidden = !due; $('bellBadge').textContent = due;
  $('homeRem').innerHTML = soon.length ? `<div class="tile mini-rows">${soon.map(r => { const n = daysTo(r.date); return `<div class="mini-row"><span class="ic ${r.bill ? 'bill' : r.goal || r.payday ? 'sav' : ''}">${r.bill ? ICO.bill : r.goal || r.payday ? ICO.sav : ICO.bell}</span><span class="grow"><span class="t">${esc(r.name)}</span><span class="s ${n <= 2 ? 'due' : ''}">${esc(whenTxt(r.date))}${r.amt ? ' · ' + money(r.amt, 0) : ''}</span></span><button data-done="${esc(r.id)}">${r.goal ? 'Saved it' : r.bill ? 'Paid' : 'Done'}</button></div>`; }).join('')}</div>`
    : `<div class="empty">${rems.length ? 'Nothing due in the next two weeks.' : 'No reminders yet. Add your bills or a monthly saving date.'}<div class="btns"><button data-go="reminders">Open reminders</button></div></div>`;
  $('homeGoals').innerHTML = goals.length ? `<div class="goal-scroll">${goals.map(g => { const p = g.target > 0 ? Math.min(100, g.saved / g.target * 100) : 0, [tc, tt] = goalTrack(g); return `<button class="tile gmini" data-eg="${esc(g.id)}" style="text-align:left;font-weight:400">${ring(p, 52)}<span class="grow"><b>${esc(g.name)}</b><span class="muted small" style="display:block">${money(g.saved, 0)} of ${money(g.target, 0)}</span><span class="pill ${tc}">${tt}</span></span></button>`; }).join('')}</div>`
    : `<div class="empty">Emergency fund, a car, a house, Haji… what are you saving for?<div class="btns"><button class="pri" data-new="goal">Create a goal</button></div></div>`;
  { const r = txs().slice(0, 5); $('homeTx').innerHTML = r.length ? `<div class="tx-group">${r.map(t => txRow(t)).join('')}</div>` : '<div class="empty">Tap + to log money you spent or received.</div>'; }
  { const keys = [...Array(6)].map((_, i) => pmShift(cm, i - 5)); $('homeChart').innerHTML = `<div class="legend"><span><i class="sw" style="background:${DC.in}"></i>Income</span><span><i class="sw" style="background:${DC.out}"></i>Spent</span><span><i class="sw" style="background:${DC.sav}"></i>Saved</span></div><div class="chartwrap">${barChart(keys)}<div class="tip" id="hTip" aria-live="polite"></div></div>`; bindChart($('homeChart').querySelector('svg.chart'), $('hTip'), keys); }
  const y = today().slice(0, 4), zPaid = sum(Object.values(S.tx).filter(t => t.cat === 'Zakat' && t.date.startsWith(y)), 'out'), zi = zCalc('income', S.zin.income || {});
  $('homeZakat').innerHTML = `<div class="row"><span>Paid in ${y}<b>${money(zPaid)}</b></span>${zi.due ? `<span>Income zakat<b>${money(zi.due / 12)}<span class="muted small">/mo</span></b></span>` : ''}</div><div class="btns start"><button data-go="zakat">Zakat calculator</button></div>`;
  // spending
  if (!month) month = pmKey(today());
  $('mLabel').textContent = pmLabel(month);
  $('mNext').disabled = month >= cm;
  $('billBox').innerHTML = billsHtml(month); { const ab = $('addBill'); if (ab) ab.onclick = () => openBill(); }
  const st = txs().filter(t => pmKey(t.date) === month), out = sum(st, 'out');
  $('sIn').textContent = money(sum(st, 'in')); $('sOut').textContent = money(out);
  const bc = {}; st.filter(t => t.kind === 'out').forEach(t => bc[t.cat] = (bc[t.cat] || 0) + (+t.amt || 0));
  const bcs = Object.entries(bc).sort((a, b) => b[1] - a[1]);
  $('cats').innerHTML = bcs.length ? bcs.map(([c, v]) => `<button class="cat" data-cat="${esc(c)}" aria-label="${esc(c)}: ${esc(money(v))}. Tap to see what you spent"><span>${esc(c)}</span><div class="bar d"><i style="width:${(v / out * 100).toFixed(1)}%"></i></div><span class="amt">${money(v)}</span><span class="chev" aria-hidden="true">›</span></button>`).join('') : '<div class="muted">No spending logged this month.</div>';
  { const days = []; st.forEach(t => { const l = days[days.length - 1]; if (l && l[0] === t.date) l[1].push(t); else days.push([t.date, [t]]); });
    $('txList').innerHTML = st.length ? days.map(([d, ts]) => `<div class="tx-day">${esc(mon(pd(d), { weekday: 'short', day: 'numeric', month: 'short' }))}</div><div class="tx-group">${ts.map(t => txRow(t, 1)).join('')}</div>`).join('') : '<div class="empty">Tap + to log money you spent or received.</div>'; }
  // plan
  $('planMode').querySelectorAll('button').forEach(b => b.setAttribute('aria-pressed', b.dataset.k === planMode));
  $('planChart').hidden = planMode !== 'chart'; $('goalList').hidden = planMode !== 'list'; $('planGuide').hidden = planMode !== 'guide'; $('addGoalRow').hidden = planMode === 'guide';
  if (location.hash === '#budget') { $('budBody').innerHTML = budgetHtml(); bindBudget(); }
  if (location.hash === '#dash') { $('dashBody').innerHTML = dashHtml(); bindDash(); }
  if (planMode === 'guide') { $('planGuide').innerHTML = guideHtml(); bindGuide(); }
  else if (planMode === 'chart') $('planChart').innerHTML = gantt(goals);
  else $('goalList').innerHTML = goals.length ? goals.map(g => goalCard(g)).join('') : '<div class="empty">No plans yet.</div>';
  // reminders
  $('remList').innerHTML = rems.length ? rems.map(remCard).join('') : '<div class="empty">No reminders yet.</div>';
  $('remHelp').textContent = 'Bills, saving dates, zakat: anything with a date. Tick one off and it moves to its next date.' + (isNative ? ' Your phone will notify you the day before and on the day at 9 am.' : ' Notifications need the Android app; here they show when you open the app.');
  // zakat
  const N = nisab();
  $('zNisab').textContent = N ? money(N, 0) : 'Not set';
  $('zNisabNote').textContent = N ? 'Zakat MAINPP rate for ' + (Z().nisabYear || '') + '. Update it each year in Zakat settings.' : 'Enter MAINPP\'s nisab for this year in Zakat settings.';
  const zl = Object.values(S.tx).filter(t => t.cat === 'Zakat' && t.date.startsWith(y)).sort((a, b) => b.date.localeCompare(a.date));
  $('zLog').innerHTML = zl.length ? zl.map(t => `<div class="item"><div class="row"><span class="grow"><b>${esc(t.note || 'Zakat')}</b><br><span class="muted small">${esc(mon(pd(t.date), { day: 'numeric', month: 'short', year: 'numeric' }))}</span></span><span class="amt">${money(t.amt)}</span></div><div class="acts"><button data-et="${esc(t.id)}">Edit</button><button class="ghost" data-dt="${esc(t.id)}">Delete</button></div></div>`).join('') : '<div class="empty">Nothing recorded yet this year. Tap "Record as paid" after you pay.</div>';
  if (location.hash === '#zakat') zDraw();
  if (catOpen && $('dCat').open) catSheet(catOpen);
}

/* ---------- routing ---------- */
const VIEWS = ['home', 'spend', 'budget', 'plan', 'reminders', 'zakat', 'dash'];
function route() {
  const v = VIEWS.includes(location.hash.slice(1)) ? location.hash.slice(1) : 'home';
  VIEWS.forEach(x => $('v-' + x).hidden = x !== v);
  const tab = v === 'reminders' || v === 'dash' ? 'home' : v; document.querySelectorAll('nav.tabs a').forEach(a => a.dataset.v === tab ? a.setAttribute('aria-current', 'page') : a.removeAttribute('aria-current'));
  $('fab').hidden = !(v === 'home' || v === 'spend'); $('bellBtn').hidden = v === 'reminders';
  if (v === 'zakat' && S) zDraw();
  if (v === 'budget' && S) { $('budBody').innerHTML = budgetHtml(); bindBudget(); }
  if (v === 'dash' && S) { $('dashBody').innerHTML = dashHtml(); bindDash(); }
  window.scrollTo(0, 0);
}
addEventListener('hashchange', route);

/* ---------- dialogs & forms ---------- */
document.querySelectorAll('dialog').forEach(d => { d.querySelectorAll('[data-close]').forEach(b => b.onclick = () => d.close()); d.addEventListener('click', e => { if (e.target === d) d.close(); }); });
function seg(form, val) { form.querySelectorAll('.seg button').forEach(b => { b.setAttribute('aria-pressed', b.dataset.k === val); b.onclick = () => { seg(form, b.dataset.k); form.dispatchEvent(new Event('segchange')); }; }); form.dataset.k = val; }

// what's inside one spending category for the month shown in Spending
let catOpen = '';
function catSheet(c) {
  catOpen = c;
  const st = txs().filter(t => t.kind === 'out' && t.cat === c && pmKey(t.date) === month);
  if (!st.length) { $('dCat').close(); return; }
  const tot = sum(st, 'out'), all = sum(txs().filter(t => pmKey(t.date) === month), 'out');
  const line = S.set.bud && S.set.bud.groups.flatMap(g => g.lines).find(l => l.name === c), bud = line ? +line.amt || 0 : 0;
  const days = []; st.forEach(t => { const l = days[days.length - 1]; if (l && l[0] === t.date) l[1].push(t); else days.push([t.date, [t]]); });
  $('catTitle').textContent = c;
  $('catBody').innerHTML = `<p class="muted small" style="margin:-8px 0 12px">${esc(pmLabel(month))}</p>
    <div class="split" style="margin-top:0"><div class="tile"><span>Spent</span><b>${money(tot)}</b><span class="small muted">${st.length} item${st.length > 1 ? 's' : ''} · ${all ? (tot / all * 100 < 1 ? '<1' : Math.round(tot / all * 100)) : 0}% of spending</span></div>
    <div class="tile"><span>${bud ? (bud - tot >= 0 ? 'Left in budget' : 'Over budget') : 'Average item'}</span><b class="${bud && bud - tot < 0 ? 'due' : ''}">${bud ? money(Math.abs(bud - tot), 0) : money(tot / st.length)}</b>${bud ? `<span class="small muted">of ${money(bud, 0)}</span>` : ''}</div></div>
    ${days.map(([d, ts]) => `<div class="tx-day">${esc(mon(pd(d), { weekday: 'short', day: 'numeric', month: 'short' }))}</div><div class="tx-group">${ts.map(t => txRow(t, 1)).join('')}</div>`).join('')}
    <p class="muted small" style="margin:12px 0 0">Tap an item to edit or delete it.</p>`;
  if (!$('dCat').open) $('dCat').showModal();
}
$('dCat').addEventListener('close', () => { catOpen = ''; });
let txEdit = null;
const fillCats = (k, cur) => $('txCat').innerHTML = CATS[k].map(c => `<option${c === cur ? ' selected' : ''}>${c}</option>`).join('');
let txSrc = '', txBill = '';
function openTx(t, pre) { txEdit = t ? t.id : null; txSrc = pre ? pre.src || '' : ''; txBill = pre ? pre.bill || '' : ''; $('txTitle').textContent = t ? 'Edit transaction' : pre ? pre.title || 'Got money' : 'Add transaction'; const k = t ? t.kind : pre ? pre.kind : 'out'; seg($('fTx'), k); fillCats(k, t ? t.cat : pre && pre.cat); $('txAmt').value = t ? t.amt : pre && pre.amt ? pre.amt : ''; $('txNote').value = t ? t.note || '' : pre ? pre.note : ''; $('txDate').value = t ? t.date : today(); $('txDel').hidden = !t; $('dTx').showModal(); if (!t) $('txAmt').focus(); }
$('fTx').addEventListener('segchange', () => fillCats($('fTx').dataset.k));
$('txDel').onclick = () => { const t = S.tx[txEdit]; if (!t) return; $('dTx').close(); del('tx', t.id); toast('Transaction deleted', () => put('tx', t.id, t)); };
$('bellBtn').onclick = () => { location.hash = 'reminders'; };
$('fTx').onsubmit = e => { e.preventDefault(); const id = txEdit || uid(), old = S.tx[id]; put('tx', id, { id, kind: $('fTx').dataset.k, amt: r2($('txAmt').value), cat: $('txCat').value, note: $('txNote').value.trim(), date: $('txDate').value, src: $('fTx').dataset.k === 'in' ? (txSrc || (old && old.src) || '') : '', bill: $('fTx').dataset.k === 'out' ? (txBill || (old && old.bill) || '') : '', ts: old ? old.ts : Date.now() }); if (txBill && !txEdit) { billLogged(txBill, $('txDate').value); persist(); scheduleNotifs(); render(); } $('dTx').close(); toast(txEdit ? 'Transaction updated' : 'Transaction added'); };
$('fab').onclick = () => openTx();

let gEdit = null;
$('goalPresets').innerHTML = KINDS.map(k => `<button type="button" data-kind="${k[0]}">${k[1]}</button>`).join('');
$('goalPresets').onclick = e => { const b = e.target.closest('[data-kind]'); if (!b) return; $('gKind').value = b.dataset.kind; if (!$('gName').value || KINDS.some(k => k[1] === $('gName').value)) $('gName').value = kindName(b.dataset.kind); $('gHint').textContent = (KINDS.find(k => k[0] === b.dataset.kind) || [])[2] || ''; };
function openGoal(g) {
  gEdit = g ? g.id : null; $('goalTitle').textContent = g ? 'Edit plan' : 'New plan'; $('goalPresets').hidden = !!g;
  $('gName').value = g ? g.name : ''; $('gTarget').value = g ? g.target : ''; $('gSaved').value = g ? g.saved : 0; $('gKind').value = g ? g.kind || 'other' : 'other';
  $('gStart').value = g ? g.start || today() : today(); const d = new Date(); d.setFullYear(d.getFullYear() + 1); $('gBy').value = g ? g.by || '' : ds(d);
  $('gWhere').innerHTML = '<option value="">Suggest for me</option>' + LINE_WHERE.filter(k => k !== 'zakat').map(k => `<option value="${k}">${esc(PLACES[k].n)}</option>`).join(''); $('gWhere').value = g && g.where ? (g.where === 'asm' ? 'asb' : g.where) : '';
  $('gHint').textContent = ''; $('dGoal').showModal();
}
$('fGoal').onsubmit = e => {
  e.preventDefault(); if ($('gBy').value < $('gStart').value) return toast('The target date must be after the start date.');
  const id = gEdit || uid(), old = S.goals[id]; put('goals', id, { id, kind: $('gKind').value, name: $('gName').value.trim(), target: r2($('gTarget').value), saved: r2($('gSaved').value), start: $('gStart').value, by: $('gBy').value, where: $('gWhere').value, ts: old ? old.ts : Date.now() });
  $('dGoal').close(); toast(gEdit ? 'Plan updated' : 'Plan created');
};
$('addGoal').onclick = () => openGoal();
$('planMode').onclick = e => { const b = e.target.closest('button'); if (b) { planMode = b.dataset.k; render(); } };

let depId = null;
function openDep(g) { depId = g.id; $('depTitle').textContent = g.name; seg($('fDep'), 'add'); $('depAmt').value = ''; $('dDep').showModal(); $('depAmt').focus(); }
$('fDep').onsubmit = e => { e.preventDefault(); const g = S.goals[depId]; if (!g) return; const a = +$('depAmt').value * ($('fDep').dataset.k === 'take' ? -1 : 1), prev = { ...g }; put('goals', g.id, { ...g, saved: Math.max(0, r2(g.saved + a)), log: [...(g.log || []), [today(), r2(Math.max(a, -g.saved))]] }); $('dDep').close(); toast((a > 0 ? 'Added ' : 'Took out ') + money(Math.abs(a)), () => put('goals', prev.id, prev)); };

let rEdit = null;
const RP = [['Rent', 'monthly'], ['Car loan', 'monthly'], ['TNB electricity', 'monthly'], ['Water bill', 'monthly'], ['Phone & internet', 'monthly'], ['PTPTN', 'monthly'], ['Tabung Haji deposit', 'monthly'], ['Save for a plan', 'monthly'], ['Insurance / takaful', 'yearly'], ['Road tax', 'yearly'], ['Zakat', 'yearly']];
$('remPresets').innerHTML = RP.map(p => `<button type="button" data-f="${p[1]}">${p[0]}</button>`).join('');
$('remPresets').onclick = e => { const b = e.target.closest('button'); if (b) { $('rName').value = b.textContent; $('rFreq').value = b.dataset.f; } };
function openRem(r, preset) {
  rEdit = r && r.id ? r.id : null; $('remTitle').textContent = rEdit ? 'Edit reminder' : 'New reminder'; $('remPresets').hidden = !!r;
  $('rName').value = r ? r.name : ''; $('rAmt').value = r && r.amt ? r2(r.amt) : ''; $('rDate').value = r ? r.date : today(); $('rFreq').value = r ? r.freq : 'monthly';
  $('rGoal').innerHTML = '<option value="">Just mark it done</option>' + Object.values(S.goals).map(g => `<option value="${esc(g.id)}"${r && r.goal === g.id ? ' selected' : ''}>Add the amount to ${esc(g.name)}</option>`).join('');
  $('dRem').showModal();
}
$('fRem').onsubmit = e => { e.preventDefault(); const id = rEdit || uid(); put('rem', id, { id, name: $('rName').value.trim(), amt: +$('rAmt').value || 0, date: $('rDate').value, freq: $('rFreq').value, goal: $('rGoal').value }); $('dRem').close(); toast(rEdit ? 'Reminder updated' : 'Reminder set'); };
$('incPresets').innerHTML = INC_PRESETS.map(p => `<button type="button" data-f="${p[1]}">${p[0]}</button>`).join('');
$('incPresets').onclick = e => { const b = e.target.closest('button'); if (b) { $('iName').value = b.textContent; $('iFreq').value = b.dataset.f; incLabel(); $('iAmt').focus(); } };
$('iFreq').onchange = incLabel;
$('fInc').onsubmit = e => { e.preventDefault(); const id = incEdit || uid(); S.inc = S.inc || {}; S.inc[id] = { id, name: $('iName').value.trim(), amt: r2($('iAmt').value), freq: $('iFreq').value, year: today().slice(0, 4) }; persist(); $('dInc').close(); render(); };
$('addRem').onclick = () => openRem();
function doneRem(r) {
  const prevR = { ...r }, g = r.goal && S.goals[r.goal], prevG = g && { ...g };
  if (g && r.amt) put('goals', g.id, { ...g, saved: r2(g.saved + r.amt), log: [...(g.log || []), [today(), r2(r.amt)]] });
  let msg = 'Done', billTx = null;
  const bl = r.bill && S.bills[r.bill]; if (bl && r.amt) { billTx = uid(); S.tx[billTx] = { id: billTx, kind: 'out', amt: r2(r.amt), cat: bl.cat, note: bl.name, date: today(), bill: bl.id, ts: Date.now() }; msg = 'Logged ' + money(r.amt) + ' for ' + bl.name + ' (edit it in Spending if different)'; }
  if (r.freq === 'once') del('rem', r.id);
  else { const nx = x => r.payday ? nextPayday(nextDate(ds(new Date(pd(x).getFullYear(), pd(x).getMonth(), 1)), 'monthly')) : nextDate(x, r.freq); let d = nx(r.date); while (daysTo(d) < 0) d = nx(d); put('rem', r.id, { ...r, date: d, last: today() }); msg = billTx ? msg + '. Next one: ' + whenTxt(d) : 'Next one: ' + whenTxt(d); }
  toast(g && r.amt ? money(r.amt) + ' added to ' + g.name : msg, () => { if (billTx) delete S.tx[billTx]; put('rem', prevR.id, prevR); if (prevG) put('goals', prevG.id, prevG); }, null, billTx ? 8000 : 0);
}

$('billBox').addEventListener('click', e => { const b = e.target.closest('button'); if (!b) return; if (b.dataset.pb) payBill(S.bills[b.dataset.pb]); if (b.dataset.eb) openBill(S.bills[b.dataset.eb]); });
$('billPresets').innerHTML = BILL_PRESETS.map(p => `<button type="button" data-c="${p[1]}">${p[0]}</button>`).join('');
$('billPresets').onclick = e => { const b = e.target.closest('button'); if (b) { $('bName').value = b.textContent; $('bCat').value = b.dataset.c; $('bAmt').focus(); } };
$('fBill').onsubmit = e => { e.preventDefault(); const id = billEdit || uid(), b = { id, name: $('bName').value.trim(), amt: r2($('bAmt').value), day: Math.min(31, Math.max(1, +$('bDay').value || 1)), cat: $('bCat').value, rem: $('bRem').checked }; S.bills[id] = b; syncBillRem(b); persist(); scheduleNotifs(); $('dBill').close(); render(); toast(billEdit ? 'Bill updated' : 'Bill added' + (b.rem ? ': reminder on the ' + ord(b.day) : '')); };
$('bDel').onclick = () => { const b = S.bills[billEdit], r = S.rem['bill-' + billEdit]; delete S.bills[billEdit]; delete S.rem['bill-' + billEdit]; persist(); scheduleNotifs(); $('dBill').close(); render(); toast('Bill removed', () => { S.bills[b.id] = b; if (r) S.rem[r.id] = r; persist(); scheduleNotifs(); render(); }); };
$('addSpend').onclick = () => openTx();
$('addIn').onclick = () => openTx(null, { kind: 'in', cat: 'Salary', note: '', title: 'Money in' });
$('mPrev').onclick = () => { month = pmShift(month, -1); render(); };
$('mNext').onclick = () => { month = pmShift(month, 1); render(); };

document.body.addEventListener('click', e => {
  const b = e.target.closest('button'); if (!b || !S) return; const d = b.dataset;
  if (d.go) location.hash = d.go;
  if (d.new === 'goal') openGoal();
  if (d.dep) openDep(S.goals[d.dep]);
  if (d.eg) openGoal(S.goals[d.eg]);
  if (d.dg) { const g = S.goals[d.dg]; del('goals', g.id); toast('Plan deleted', () => put('goals', g.id, g)); }
  if (d.cat) catSheet(d.cat);
  if (d.et) openTx(S.tx[d.et]);
  if (d.dt) { const t = S.tx[d.dt]; del('tx', t.id); toast('Transaction deleted', () => put('tx', t.id, t)); }
  if (d.er) openRem(S.rem[d.er]);
  if (d.dr) { const r = S.rem[d.dr]; del('rem', r.id); toast('Reminder deleted', () => put('rem', r.id, r)); }
  if (d.done) doneRem(S.rem[d.done]);
});

/* ---------- live updates (Android app): new screens download by themselves ---------- */
// The app checks update.json on the app's own GitHub Pages site. Your data stays on the phone and is never sent.
const UPDATE_JSON = 'https://fashanfadzil.github.io/pocket-savings/update.json';
const UPD = () => window.Capacitor && window.Capacitor.Plugins && window.Capacitor.Plugins.CapacitorUpdater;
let updChecked = 0, updBusy = false;
async function appInfo() {
  const U = UPD(), mine = await fetch('build.json', { cache: 'no-store' }).then(r => r.json()).catch(() => ({}));
  let native = ''; if (U) try { native = (await U.current()).native || ''; } catch (e) {}
  return { web: mine.web || 'dev', date: mine.date || '', native };
}
async function checkUpdate(manual) {
  const U = UPD(); if (!U || updBusy) { if (manual) toast(U ? 'Already checking…' : 'Updates install by themselves only in the Android app.'); return; }
  if (!manual && Date.now() - updChecked < 6 * 3600e3) return;
  updBusy = true; updChecked = Date.now();
  try {
    const info = await appInfo(), nativeN = +String(info.native).split('.').pop() || 0;
    const r = await fetch(UPDATE_JSON + '?t=' + Date.now(), { cache: 'no-store' }); if (!r.ok) throw new Error('no update info');
    const u = await r.json();
    if (!u.version || u.version === info.web) { if (manual) toast('You have the latest version' + (info.date ? ' (' + info.date + ')' : '') + '.'); return; }
    if (u.minNative && nativeN < u.minNative) { if (manual) toast('This update needs a new app install. Get the latest APK from the releases page.'); return; }
    const list = (await U.list()).bundles || [];
    let b = list.find(x => x.version === u.version && x.status !== 'error');
    if (!b) { const { minNative, ...opt } = u; b = await U.download(opt); } // url, version, checksum and anything else update.json carries
    await U.next({ id: b.id });
    toast('Update downloaded. It applies next time you open the app.', () => U.set({ id: b.id }), 'Restart now', 12000);
  } catch (e) { if (manual) toast('Could not update: ' + String((e && e.message) || e).slice(0, 120), null, null, 10000); }
  finally { updBusy = false; }
}
document.addEventListener('visibilitychange', () => { if (!document.hidden) checkUpdate(false); });

/* ---------- start ---------- */
(function start() {
  const U = UPD(); if (U) U.notifyAppReady().catch(() => {}); // tells the app this version started fine (otherwise it rolls back)
  setTimeout(() => checkUpdate(false), 3000);
  let cur = null; try { cur = sessionStorage.getItem('ps-cur'); } catch (e) {}
  const p = cur && profiles().find(x => x.id === cur);
  if (p) enter(p); else showAuth();
  if ('serviceWorker' in navigator && !isNative && location.protocol === 'https:') navigator.serviceWorker.register('sw.js').catch(() => {});
})();
}
