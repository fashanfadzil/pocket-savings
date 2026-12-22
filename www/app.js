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
const blank = () => ({ goals: {}, tx: {}, rem: {}, zin: {}, set: { cur: 'MYR', budget: 0, z: { ...ZDEF } } });
let S = null, prof = null;
function load(p) { prof = p; const d = store.get(DK(p.id), null) || blank(); S = { ...blank(), ...d }; S.set = { ...blank().set, ...d.set }; S.set.z = { ...ZDEF, ...(d.set && d.set.z) }; }
function persist() { if (prof) store.set(DK(prof.id), { goals: S.goals, tx: S.tx, rem: S.rem, zin: S.zin, set: S.set }); }
function put(k, id, obj) { S[k][id] = obj; persist(); render(); if (k === 'rem') scheduleNotifs(); }
function del(k, id) { delete S[k][id]; persist(); render(); if (k === 'rem') scheduleNotifs(); }

/* ---------- formatting ---------- */
const CURS = ['MYR', 'SGD', 'BND', 'IDR', 'USD', 'EUR', 'GBP', 'AUD', 'SAR', 'AED', 'THB', 'PHP', 'INR', 'JPY', 'CNY', 'HKD'];
const money = (n, dp) => { try { return new Intl.NumberFormat('en-MY', { style: 'currency', currency: (S && S.set.cur) || 'MYR', minimumFractionDigits: dp === 0 ? 0 : 2, maximumFractionDigits: dp === 0 ? 0 : 2 }).format(+n || 0); } catch (e) { return (+n || 0).toFixed(2); } };
const mon = (d, o) => d.toLocaleDateString('en-MY', o);

/* ---------- toast ---------- */
let undoFn = null, tt = 0;
function toast(msg, undo) { $('toastMsg').textContent = msg; undoFn = undo || null; $('toastUndo').hidden = !undo; $('toast').hidden = false; clearTimeout(tt); tt = setTimeout(() => $('toast').hidden = true, 5000); }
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

const backupText = () => JSON.stringify({ app: 'pocket-savings', v: 1, name: prof.name, saved: new Date().toISOString(), data: { goals: S.goals, tx: S.tx, rem: S.rem, zin: S.zin, set: S.set } });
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
function goalCard(g, short) {
  const p = g.target > 0 ? Math.min(100, g.saved / g.target * 100) : 0, left = Math.max(0, g.target - g.saved);
  let plan;
  if (left <= 0) plan = 'Goal reached. Alhamdulillah!';
  else if (g.by && daysTo(g.by) < 0) plan = 'Target date passed · ' + money(left) + ' to go';
  else if (g.by) plan = 'Save ' + money(need(g)) + '/month until ' + mon(pd(g.by), { month: 'short', year: 'numeric' });
  else plan = money(left) + ' to go';
  return `<div class="item"><div class="row"><b class="grow">${esc(g.name)}</b><span class="amt">${money(g.saved)} <span class="muted">of ${money(g.target, 0)}</span></span></div>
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
    <div class="g-track"><div class="g-bar" style="left:${X(s).toFixed(2)}%;width:${Math.max(1, X(e) - X(s)).toFixed(2)}%"><i style="width:${p.toFixed(1)}%;background:var(--rose)"></i>${X(e) - X(s) > 18 ? `<em>${Math.round(p)}%</em>` : ''}</div></div></button>`;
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
  for (let k = 1; k <= 3; k++) { const d = new Date(now.getFullYear(), now.getMonth() - k, 1), key = ds(d).slice(0, 7), t = Object.values(S.tx).filter(x => x.date.startsWith(key)); if (t.length) res.push(sum(t, 'in') - sum(t, 'out')); }
  return res.length ? res.reduce((a, b) => a + b, 0) / res.length : 0;
}


/* ---------- savings guide: where to keep money, payday plan ---------- */
// Figures checked 22 Dec 2026. Past returns are not promises: rates change every year.
const PLACES = {
  bank: { n: 'Digital bank savings', eg: 'Boost Bank, GXBank, or AEON Bank (Islamic)', ret: 'About 3% a year', asof: 'rates seen Dec 2026, interest paid daily', use: 'Emergency fund',
    access: 'Instant, any time', safe: 'Protected by PIDM up to RM250,000 per bank', sh: 'Pick an Islamic account (e.g. AEON Bank) for Shariah', when: 'On payday, first thing. Keep it in a separate account with no debit card, so it is not spent by accident.', src: 'https://www.pidm.gov.my/' },
  mmf: { n: 'Money market fund', eg: 'Versa Cash-i (Shariah) or Moomoo Cash Plus', ret: 'About 3.2% to 3.7% a year', asof: 'varies daily, 2026', use: 'Goals 1 to 3 years away: car, umrah, wedding',
    access: 'Usually back in your bank in 1 working day', safe: 'Low risk but not guaranteed and not PIDM-protected', sh: 'Versa Cash-i is Shariah; check before choosing other funds', when: 'On payday. Returns build daily, so any day works.', src: 'https://versa.com.my/' },
  asb: { n: 'ASB', eg: 'myASNB app or any Maybank / ASNB agent', ret: '6.00 sen per unit for 2026', asof: 'declared 17 Dec 2026; 5.75 sen for 2025', use: 'Goals 3+ years away: house deposit, car, education',
    access: 'Sell back any time at RM1 per unit', safe: 'Fixed price of RM1 per unit; payout depends on PNB\'s results each year', sh: 'Ask ASNB or your state mufti if you need a Shariah ruling', when: 'Before the 1st of the month. ASB pays on your lowest balance in each month, so money added on the 28th only starts counting next month.', src: 'https://www.asnb.com.my/' },
  asm: { n: 'ASM fixed-price funds', eg: 'ASM, ASM 2, ASM 3 via myASNB', ret: 'Check ASNB for this year\'s rate', asof: 'for non-Bumiputera; ASB is for Bumiputera only', use: 'Goals 3+ years away: house deposit, car, education',
    access: 'Sell back any time at RM1 per unit (subject to unit availability when buying)', safe: 'Fixed price of RM1 per unit; payout not guaranteed', sh: 'Check each fund\'s Shariah status with ASNB', when: 'Before the 1st of the month, like ASB.', src: 'https://www.asnb.com.my/' },
  th: { n: 'Tabung Haji', eg: 'THiJARI app or any TH counter', ret: '3.5% hibah for 2025', asof: 'declared Mar 2026; 3.25% for 2024', use: 'Haji (and umrah)',
    access: 'You can withdraw, but keep enough for your haji', safe: 'Deposits guaranteed by the Government of Malaysia', sh: 'Fully Shariah', when: 'Before the 1st of the month. Hibah uses your lowest balance in each month. Register for haji early: the queue is many years long.', src: 'https://www.tabunghaji.gov.my/' },
  epf: { n: 'EPF voluntary top-up', eg: 'KWSP i-Akaun: i-Simpan, or i-Saraan if self-employed', ret: '6.15% for 2025', asof: 'declared 28 Feb 2026, Simpanan Shariah and conventional', use: 'Retirement',
    access: 'Most of it is locked until age 55', safe: 'Government-backed, with a legal minimum dividend of 2.5%', sh: 'Choose Simpanan Shariah in i-Akaun', when: 'Any day. Up to RM100,000 a year in total. Self-employed: i-Saraan adds a 20% government top-up, up to RM500 a year.', src: 'https://www.kwsp.gov.my/' },
  other: { n: 'Other', eg: '', ret: '', asof: '', use: '', access: '', safe: '', sh: '', when: 'On payday.', src: '' }
};
const G = () => (S.set.guide = S.set.guide || { pay: '', exp: '', day: 25, bumi: true, efSaved: '' });
const placeKey = k => k === 'asb' && !G().bumi ? 'asm' : k;
function whereOf(g) {
  if (g.where) return placeKey(g.where);
  const k = g.kind || 'other';
  if (k === 'emergency') return 'bank';
  if (k === 'haji' || k === 'umrah') return 'th';
  if (k === 'retire') return 'epf';
  const months = g.by ? mi(pd(g.by)) - mi(new Date()) : 99;
  return months <= 36 ? 'mmf' : placeKey('asb');
}
function nextPayday() { const d = new Date(), day = Math.min(28, Math.max(1, +G().day || 25)); let t = new Date(d.getFullYear(), d.getMonth(), day); if (ds(t) < today()) t = new Date(d.getFullYear(), d.getMonth() + 1, day); return ds(t); }
function payRows() {
  return Object.values(S.goals).filter(g => g.by && g.saved < g.target && daysTo(g.by) >= 0).map(g => ({ g, k: whereOf(g), amt: Math.ceil(need(g)) })).filter(r => r.amt > 0).sort((a, b) => b.amt - a.amt);
}
function guideHtml() {
  const gd = G(), pay = +gd.pay || 0, exp = +gd.exp || 0, rows = payRows(), total = rows.reduce((a, r) => a + r.amt, 0), left = pay - exp - total;
  const hasEF = Object.values(S.goals).some(g => g.kind === 'emergency');
  const order = ['bank', 'mmf', placeKey('asb'), 'th', 'epf'];
  const places = order.map((k, i) => { const p = PLACES[k]; return `<div class="item place"><h4><span class="num">${i + 1}</span>${esc(p.n)}</h4>
    <div><span class="ret">${esc(p.ret)}</span> <span class="muted small">${esc(p.asof)}</span></div>
    <dl><dt>Best for</dt><dd>${esc(p.use)}</dd><dt>Where</dt><dd>${esc(p.eg)}</dd><dt>Access</dt><dd>${esc(p.access)}</dd><dt>Safety</dt><dd>${esc(p.safe)}</dd><dt>Shariah</dt><dd>${esc(p.sh)}</dd><dt>When to add</dt><dd>${esc(p.when)}</dd></dl>
    <a class="small" href="${esc(p.src)}" target="_blank" rel="noopener">Official site</a></div>`; }).join('');
  return `<p class="muted">A simple setup many Malaysians use: your salary lands in one account, then on payday you move money out to each pot before you start spending.</p>
  <div class="flow" aria-label="Salary goes to spending, emergency fund and goals"><div class="src">Salary account</div><div class="arrow">↓ on payday ↓</div>
  <div class="to"><div><b>1. Spending</b>Bills, food, transport. Your normal bank.</div><div><b>2. Emergency</b>3 to 6 months of expenses. Digital bank.</div><div><b>3. Goals</b>Car, house, haji, retirement. ASB, TH, EPF…</div></div></div>

  <h3>Your payday plan</h3>
  <form id="fGuide" class="tile">
    <div class="split"><label>Take-home pay per month<input id="gdPay" type="number" inputmode="decimal" min="0" step="1" value="${esc(gd.pay)}"></label><label>Spending per month<input id="gdExp" type="number" inputmode="decimal" min="0" step="1" value="${esc(gd.exp)}"></label></div>
    <div class="split"><label>Payday (day of month)<input id="gdDay" type="number" inputmode="numeric" min="1" max="31" value="${esc(gd.day)}"></label>
    <label>ASB eligibility<select id="gdBumi"><option value="1"${gd.bumi ? ' selected' : ''}>Bumiputera: use ASB</option><option value="0"${gd.bumi ? '' : ' selected'}>Not Bumiputera: use ASM</option></select></label></div>
    <button type="button" id="gdFill">Fill in from what I've logged</button>
    ${hasEF ? '' : `<label>Already saved for emergencies<input id="gdEF" type="number" inputmode="decimal" min="0" step="1" value="${esc(gd.efSaved)}"></label><button type="button" class="pri" id="gdEFBtn">Create my emergency fund plan (6 months of spending)</button>`}
  </form>
  <div id="gdOut">${guideOut()}</div>`;
}
function guideOut() {
  const gd = G(), pay = +gd.pay || 0, exp = +gd.exp || 0, rows = payRows(), total = rows.reduce((a, r) => a + r.amt, 0), left = pay - exp - total;
  const order = ['bank', 'mmf', placeKey('asb'), 'th', 'epf'];
  const places = order.map((k, i) => { const p = PLACES[k]; return `<div class="item place"><h4><span class="num">${i + 1}</span>${esc(p.n)}</h4>
    <div><span class="ret">${esc(p.ret)}</span> <span class="muted small">${esc(p.asof)}</span></div>
    <dl><dt>Best for</dt><dd>${esc(p.use)}</dd><dt>Where</dt><dd>${esc(p.eg)}</dd><dt>Access</dt><dd>${esc(p.access)}</dd><dt>Safety</dt><dd>${esc(p.safe)}</dd><dt>Shariah</dt><dd>${esc(p.sh)}</dd><dt>When to add</dt><dd>${esc(p.when)}</dd></dl>
    <a class="small" href="${esc(p.src)}" target="_blank" rel="noopener">Official site</a></div>`; }).join('');
  return `<div class="tile" style="margin-top:10px">
  ${rows.length ? `<table class="pay">${rows.map(r => `<tr><td><b>${esc(r.g.name)}</b><span class="muted">→ ${esc(PLACES[r.k].n)} · ${esc(PLACES[r.k].when.split('. ')[0])}</span></td><td>${money(r.amt, 0)}</td></tr>`).join('')}
    <tr><td><b>Total to move each payday</b></td><td>${money(total, 0)}</td></tr></table>
    ${pay ? `<p class="${left < 0 ? 'warn' : 'muted'} small">${left < 0 ? 'That is ' + money(-left, 0) + ' more than you have after spending. Push a target date later, or lower a target.' : 'After spending and saving you keep ' + money(left, 0) + ' a month. Extra can go to EPF (retirement) or your emergency fund.'}</p>` : '<p class="muted small">Enter your pay and spending to check you can afford it.</p>'}
    <div class="btns start"><button class="pri" id="gdRem">Add payday reminders</button></div>
    <p class="muted small">Makes one monthly reminder per plan on your payday (${esc(mon(pd(nextPayday()), { day: 'numeric', month: 'short' }))} next). Tick "Saved it" after each transfer and the plan updates. Running it again updates the same reminders.</p>`
  : '<p class="muted">Add plans with target dates (or create the emergency fund plan above) and your payday plan appears here.</p>'}</div>

  <h3>5 best places for your savings</h3>
  <div class="list">${places}</div>
  <p class="muted small">Returns shown are the latest declared or advertised as of 22 Dec 2026. They change every year and are not promised. Check each official site before you move money. If you are self-employed, also look at i-Saraan; for children's education, SSPN.</p>
  <h3>Your year at a glance</h3>
  <div class="tile"><table class="pay">
    <tr><td><b>Every payday</b><span class="muted">Move money to each pot. ASB and Tabung Haji before the 1st.</span></td><td></td></tr>
    <tr><td><b>1 January</b><span class="muted">ASB payout added to your account as new units.</span></td><td></td></tr>
    <tr><td><b>Feb to Mar</b><span class="muted">EPF dividend and Tabung Haji hibah announced. Pay last year's zakat if not done.</span></td><td></td></tr>
    <tr><td><b>Ramadan</b><span class="muted">Zakat fitrah. Many also pay zakat harta (savings, ASB, TH) now.</span></td><td></td></tr>
    <tr><td><b>December</b><span class="muted">Last chance for this year's EPF voluntary top-up. ASB announces its payout.</span></td><td></td></tr>
  </table></div>`;
}
function bindGuide() {
  const f = $('fGuide'); if (!f) return;
  f.addEventListener('input', e => { const g = G(), i = e.target; if (i.id === 'gdPay') g.pay = i.value === '' ? '' : +i.value; if (i.id === 'gdExp') g.exp = i.value === '' ? '' : +i.value; if (i.id === 'gdDay') g.day = +i.value || 25; if (i.id === 'gdEF') g.efSaved = i.value === '' ? '' : +i.value; persist(); });
  f.addEventListener('change', e => { if (e.target.id === 'gdBumi') G().bumi = e.target.value === '1'; persist(); guideRefresh(); });
  $('gdFill').onclick = () => { const now = new Date(), inc = [], out = []; for (let k = 1; k <= 3; k++) { const key = ds(new Date(now.getFullYear(), now.getMonth() - k, 1)).slice(0, 7), t = Object.values(S.tx).filter(x => x.date.startsWith(key) && x.cat !== 'Zakat'); if (t.length) { inc.push(sum(t, 'in')); out.push(sum(t, 'out')); } } if (!inc.length) return toast('Log a few months of income and spending first.'); const g = G(); g.pay = Math.round(inc.reduce((a, b) => a + b) / inc.length); g.exp = Math.round(out.reduce((a, b) => a + b) / out.length); persist(); render(); toast('Averaged your last ' + inc.length + ' month' + (inc.length > 1 ? 's' : '')); };
  const ef = $('gdEFBtn'); if (ef) ef.onclick = () => {
    const g = G(), exp = +g.exp || 0; if (!exp) return toast('Enter your spending per month first.');
    const target = exp * 6, saved = +g.efSaved || 0, perMonth = Math.max(100, Math.round((+g.pay || exp) * 0.1)), months = Math.min(36, Math.max(6, Math.ceil((target - saved) / perMonth)));
    const by = new Date(); by.setMonth(by.getMonth() + months); const id = uid();
    put('goals', id, { id, kind: 'emergency', name: 'Emergency fund', target, saved, start: today(), by: ds(by), where: 'bank', ts: Date.now() });
    toast('Emergency fund plan: ' + money(target, 0) + ' by ' + mon(by, { month: 'short', year: 'numeric' }));
  };
  bindOut();
}
function guideRefresh() { if ($('gdOut')) { $('gdOut').innerHTML = guideOut(); bindOut(); } }
function bindOut() {
  const rb = $('gdRem'); if (rb) rb.onclick = () => {
    const date = nextPayday(), rows = payRows(); let n = 0;
    for (const r of rows) { const id = 'pay-' + r.g.id; S.rem[id] = { id, name: r.g.name + ' → ' + PLACES[r.k].n, amt: r.amt, date: S.rem[id] ? S.rem[id].date : date, freq: 'monthly', goal: r.g.id }; n++; }
    persist(); render(); scheduleNotifs(); toast(n + ' payday reminder' + (n > 1 ? 's' : '') + ' set: see Reminders');
  };
}

/* ---------- transactions ---------- */
const CATS = { out: ['Food', 'Groceries', 'Transport', 'Petrol', 'Bills', 'Rent', 'Loan', 'Shopping', 'Health', 'Family', 'Sedekah', 'Zakat', 'Fun', 'Other'], in: ['Salary', 'Side income', 'Bonus', 'Gift', 'Refund', 'Other'] };
const txs = () => Object.values(S.tx).sort((a, b) => b.date.localeCompare(a.date) || (b.ts || 0) - (a.ts || 0));
const sum = (arr, k) => arr.filter(t => t.kind === k).reduce((a, t) => a + (+t.amt || 0), 0);
let month = today().slice(0, 7);

/* ---------- reminders ---------- */
function remCard(r) {
  const n = daysTo(r.date), g = r.goal && S.goals[r.goal];
  return `<div class="item"><div class="row"><b class="grow">${esc(r.name)}</b>${r.amt ? `<span class="amt">${money(r.amt)}</span>` : ''}</div>
  <div class="muted small"><span class="${n <= 2 ? 'due' : ''}">${esc(whenTxt(r.date))}</span> · ${FREQ[r.freq] || ''}${g ? ' · adds to ' + esc(g.name) : ''}</div>
  <div class="acts"><button class="pri" data-done="${esc(r.id)}">${g ? 'Saved it' : 'Done'}</button><button data-er="${esc(r.id)}">Edit</button><button class="ghost" data-dr="${esc(r.id)}">Delete</button></div></div>`;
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
    <button type="button" id="zFill">Fill in from income I've logged this year</button>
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
  const f = $('zFill'); if (f) f.onclick = () => { const y = today().slice(0, 4), inc = Object.values(S.tx).filter(t => t.kind === 'in' && t.date.startsWith(y)), sal = inc.filter(t => t.cat === 'Salary'), ms = new Set(sal.map(t => t.date.slice(0, 7))).size; if (!inc.length) return toast('No income logged this year yet.'); S.zin.income = { ...zVals(), monthly: ms ? r2(sum(sal, 'in') / ms) : 0, other: r2(sum(inc.filter(t => t.cat !== 'Salary'), 'in')) }; persist(); zDraw(); toast('Filled in from ' + inc.length + ' income entries'); };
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
  $('heroBig').textContent = money(saved);
  $('heroBar').style.width = (target ? Math.min(100, saved / target * 100) : 0) + '%';
  $('heroSub').textContent = goals.length ? Math.round(target ? saved / target * 100 : 0) + '% of ' + money(target, 0) + ' across ' + goals.length + (goals.length > 1 ? ' plans' : ' plan') : 'Start a plan to see your savings grow here.';
  const cm = today().slice(0, 7), mt = txs().filter(t => t.date.startsWith(cm)), mOut = sum(mt, 'out');
  $('mIn').textContent = money(sum(mt, 'in'));
  $('mOut').textContent = money(mOut) + (S.set.budget ? ' / ' + money(S.set.budget, 0) : '');
  $('mOut').className = S.set.budget && mOut > S.set.budget ? 'due' : '';
  const soon = rems.filter(r => daysTo(r.date) <= 14).slice(0, 4);
  $('homeRem').innerHTML = soon.length ? soon.map(remCard).join('') : `<div class="empty">${rems.length ? 'Nothing due in the next two weeks.' : 'No reminders yet. Add your bills or a monthly saving date.'}<div class="btns"><button data-go="reminders">Open reminders</button></div></div>`;
  $('homeGoals').innerHTML = goals.length ? goals.slice(0, 3).map(g => goalCard(g, 1)).join('') : `<div class="empty">Emergency fund, a car, a house, Haji… what are you saving for?<div class="btns"><button class="pri" data-new="goal">Create a plan</button></div></div>`;
  const y = today().slice(0, 4), zPaid = sum(Object.values(S.tx).filter(t => t.cat === 'Zakat' && t.date.startsWith(y)), 'out'), zi = zCalc('income', S.zin.income || {});
  $('homeZakat').innerHTML = `<div class="row"><span>Paid in ${y}<b>${money(zPaid)}</b></span>${zi.due ? `<span>Income zakat<b>${money(zi.due / 12)}<span class="muted small">/mo</span></b></span>` : ''}</div><div class="btns start"><button data-go="zakat">Zakat calculator</button></div>`;
  // spending
  const [yy, mm] = month.split('-').map(Number);
  $('mLabel').textContent = mon(new Date(yy, mm - 1, 1), { month: 'long', year: 'numeric' });
  $('mNext').disabled = month >= cm;
  const st = txs().filter(t => t.date.startsWith(month)), out = sum(st, 'out');
  $('sIn').textContent = money(sum(st, 'in')); $('sOut').textContent = money(out);
  const bc = {}; st.filter(t => t.kind === 'out').forEach(t => bc[t.cat] = (bc[t.cat] || 0) + (+t.amt || 0));
  const bcs = Object.entries(bc).sort((a, b) => b[1] - a[1]);
  $('cats').innerHTML = bcs.length ? bcs.map(([c, v]) => `<div class="cat"><span>${esc(c)}</span><div class="bar d"><i style="width:${(v / out * 100).toFixed(1)}%"></i></div><span class="amt">${money(v)}</span></div>`).join('') : '<div class="muted">No spending logged this month.</div>';
  $('txList').innerHTML = st.length ? st.map(t => `<div class="item"><div class="row"><span class="grow"><b>${esc(t.note || t.cat)}</b><br><span class="muted small">${esc(t.note ? t.cat + ' · ' : '')}${esc(mon(pd(t.date), { weekday: 'short', day: 'numeric', month: 'short' }))}</span></span><span class="amt ${t.kind}">${t.kind === 'in' ? '+' : '−'}${money(t.amt)}</span></div><div class="acts"><button data-et="${esc(t.id)}">Edit</button><button class="ghost" data-dt="${esc(t.id)}">Delete</button></div></div>`).join('') : '<div class="empty">Tap + to log money you spent or received.</div>';
  // plan
  $('planMode').querySelectorAll('button').forEach(b => b.setAttribute('aria-pressed', b.dataset.k === planMode));
  $('planChart').hidden = planMode !== 'chart'; $('goalList').hidden = planMode !== 'list'; $('planGuide').hidden = planMode !== 'guide'; $('addGoalRow').hidden = planMode === 'guide';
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
}

/* ---------- routing ---------- */
const VIEWS = ['home', 'spend', 'plan', 'reminders', 'zakat'];
function route() {
  const v = VIEWS.includes(location.hash.slice(1)) ? location.hash.slice(1) : 'home';
  VIEWS.forEach(x => $('v-' + x).hidden = x !== v);
  document.querySelectorAll('nav.tabs a').forEach(a => a.dataset.v === v ? a.setAttribute('aria-current', 'page') : a.removeAttribute('aria-current'));
  $('fab').hidden = !(v === 'home' || v === 'spend');
  if (v === 'zakat' && S) zDraw();
  window.scrollTo(0, 0);
}
addEventListener('hashchange', route);

/* ---------- dialogs & forms ---------- */
document.querySelectorAll('dialog').forEach(d => { d.querySelectorAll('[data-close]').forEach(b => b.onclick = () => d.close()); d.addEventListener('click', e => { if (e.target === d) d.close(); }); });
function seg(form, val) { form.querySelectorAll('.seg button').forEach(b => { b.setAttribute('aria-pressed', b.dataset.k === val); b.onclick = () => { seg(form, b.dataset.k); form.dispatchEvent(new Event('segchange')); }; }); form.dataset.k = val; }

let txEdit = null;
const fillCats = (k, cur) => $('txCat').innerHTML = CATS[k].map(c => `<option${c === cur ? ' selected' : ''}>${c}</option>`).join('');
function openTx(t) { txEdit = t ? t.id : null; $('txTitle').textContent = t ? 'Edit transaction' : 'Add transaction'; seg($('fTx'), t ? t.kind : 'out'); fillCats(t ? t.kind : 'out', t && t.cat); $('txAmt').value = t ? t.amt : ''; $('txNote').value = t ? t.note || '' : ''; $('txDate').value = t ? t.date : today(); $('dTx').showModal(); if (!t) $('txAmt').focus(); }
$('fTx').addEventListener('segchange', () => fillCats($('fTx').dataset.k));
$('fTx').onsubmit = e => { e.preventDefault(); const id = txEdit || uid(), old = S.tx[id]; put('tx', id, { id, kind: $('fTx').dataset.k, amt: r2($('txAmt').value), cat: $('txCat').value, note: $('txNote').value.trim(), date: $('txDate').value, ts: old ? old.ts : Date.now() }); $('dTx').close(); toast(txEdit ? 'Transaction updated' : 'Transaction added'); };
$('fab').onclick = () => openTx();

let gEdit = null;
$('goalPresets').innerHTML = KINDS.map(k => `<button type="button" data-kind="${k[0]}">${k[1]}</button>`).join('');
$('goalPresets').onclick = e => { const b = e.target.closest('[data-kind]'); if (!b) return; $('gKind').value = b.dataset.kind; if (!$('gName').value || KINDS.some(k => k[1] === $('gName').value)) $('gName').value = kindName(b.dataset.kind); $('gHint').textContent = (KINDS.find(k => k[0] === b.dataset.kind) || [])[2] || ''; };
function openGoal(g) {
  gEdit = g ? g.id : null; $('goalTitle').textContent = g ? 'Edit plan' : 'New plan'; $('goalPresets').hidden = !!g;
  $('gName').value = g ? g.name : ''; $('gTarget').value = g ? g.target : ''; $('gSaved').value = g ? g.saved : 0; $('gKind').value = g ? g.kind || 'other' : 'other';
  $('gStart').value = g ? g.start || today() : today(); const d = new Date(); d.setFullYear(d.getFullYear() + 1); $('gBy').value = g ? g.by || '' : ds(d);
  $('gWhere').innerHTML = '<option value="">Suggest for me</option>' + ['bank', 'mmf', placeKey('asb'), 'th', 'epf', 'other'].map(k => `<option value="${k}">${esc(PLACES[k].n)}</option>`).join(''); $('gWhere').value = g && g.where ? placeKey(g.where) : '';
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
$('fDep').onsubmit = e => { e.preventDefault(); const g = S.goals[depId]; if (!g) return; const a = +$('depAmt').value * ($('fDep').dataset.k === 'take' ? -1 : 1), prev = { ...g }; put('goals', g.id, { ...g, saved: Math.max(0, r2(g.saved + a)) }); $('dDep').close(); toast((a > 0 ? 'Added ' : 'Took out ') + money(Math.abs(a)), () => put('goals', prev.id, prev)); };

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
$('addRem').onclick = () => openRem();
function doneRem(r) {
  const prevR = { ...r }, g = r.goal && S.goals[r.goal], prevG = g && { ...g };
  if (g && r.amt) put('goals', g.id, { ...g, saved: r2(g.saved + r.amt) });
  let msg = 'Done';
  if (r.freq === 'once') del('rem', r.id);
  else { let d = nextDate(r.date, r.freq); while (daysTo(d) < 0) d = nextDate(d, r.freq); put('rem', r.id, { ...r, date: d }); msg = 'Next one: ' + whenTxt(d); }
  toast(g && r.amt ? money(r.amt) + ' added to ' + g.name : msg, () => { put('rem', prevR.id, prevR); if (prevG) put('goals', prevG.id, prevG); });
}

$('mPrev').onclick = () => { const [y, m] = month.split('-').map(Number); month = ds(new Date(y, m - 2, 1)).slice(0, 7); render(); };
$('mNext').onclick = () => { const [y, m] = month.split('-').map(Number); month = ds(new Date(y, m, 1)).slice(0, 7); render(); };

document.body.addEventListener('click', e => {
  const b = e.target.closest('button'); if (!b || !S) return; const d = b.dataset;
  if (d.go) location.hash = d.go;
  if (d.new === 'goal') openGoal();
  if (d.dep) openDep(S.goals[d.dep]);
  if (d.eg) openGoal(S.goals[d.eg]);
  if (d.dg) { const g = S.goals[d.dg]; del('goals', g.id); toast('Plan deleted', () => put('goals', g.id, g)); }
  if (d.et) openTx(S.tx[d.et]);
  if (d.dt) { const t = S.tx[d.dt]; del('tx', t.id); toast('Transaction deleted', () => put('tx', t.id, t)); }
  if (d.er) openRem(S.rem[d.er]);
  if (d.dr) { const r = S.rem[d.dr]; del('rem', r.id); toast('Reminder deleted', () => put('rem', r.id, r)); }
  if (d.done) doneRem(S.rem[d.done]);
});

/* ---------- start ---------- */
(function start() {
  let cur = null; try { cur = sessionStorage.getItem('ps-cur'); } catch (e) {}
  const p = cur && profiles().find(x => x.id === cur);
  if (p) enter(p); else showAuth();
  if ('serviceWorker' in navigator && !isNative && location.protocol === 'https:') navigator.serviceWorker.register('sw.js').catch(() => {});
})();
}
