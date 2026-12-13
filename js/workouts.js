/* Rollenroutes – workoutbibliotheek en workoutstudio */
(() => {
const RR = window.RR, $ = RR.$, {esc} = RR, Wk = RR.W;
const S = () => RR.settings;
const clone = o => JSON.parse(JSON.stringify(o));

/* =====================================================================
 * Bibliotheek: ingebouwd + eigen (IndexedDB) + gedeelde map (Drive)
 * ===================================================================== */
let custom = [], shared = [], cat = 'all';
const all = () => Wk.BUILTIN.concat(custom, shared);
const byId = id => all().find(w => w.id === id);
async function loadCustom() { custom = (await RR.db.all('workouts')).map(([, w]) => w).filter(w => w && Array.isArray(w.steps)); }
async function saveCustom(w) { w.builtin = false; delete w.shared; w.mod = Date.now(); w.created = w.created || w.mod; await RR.db.put('workouts', w.id, w); custom = custom.filter(x => x.id !== w.id).concat(w); RR.emit('workoutsave', w.id); }

RR.on('driveworkouts', async files => {
  const out = [];
  for (const f of files) {
    try { const list = await RR.drive.load(f); list.forEach((w, k) => out.push(Object.assign(w, {id: 'd:' + f.id + ':' + k, shared: true, coll: f.coll || 'Gedeeld'}))); }
    catch (e) { console.warn('Workout niet geladen', f.name, e); }
  }
  shared = out; renderLib();
});

const fmtW = (w, ftp) => {
  const fl = Wk.flat(w), d = Wk.duration(w), av = Wk.avg(w, ftp);
  return {d, av, n: fl.length};
};
function wcard(w) {
  const ftp = S().ftp, m = fmtW(w, ftp);
  const tag = w.shared ? 'Gedeeld' : w.builtin ? '' : 'Eigen';
  return `<article class="wc" data-id="${esc(w.id)}" tabindex="0">` +
    `<div class="wc-vis"><svg viewBox="0 0 300 80" preserveAspectRatio="none" aria-hidden="true">${Wk.svg(w, 300, 80, ftp)}</svg></div>` +
    `<div class="wc-body"><p class="eyebrow">${esc(Wk.CATS[w.cat] || 'Eigen')}${tag ? ' · ' + tag : ''}</p><h3>${esc(w.name)}</h3>` +
    `<p class="wc-desc">${esc(w.desc || '')}</p>` +
    `<dl class="rc-stats"><div><dt>Duur</dt><dd>${RR.fmtTime(m.d)}</dd></div><div><dt>Gemiddeld</dt><dd>${m.av ? Math.round(m.av * 100) + '%' : '–'}</dd></div><div><dt>Vermogen</dt><dd>${m.av ? '~' + Math.round(m.av * ftp) + ' W' : 'vrij'}</dd></div></dl>` +
    `<div class="rc-act"><button class="btn primary small" data-start="${esc(w.id)}"><svg><use href="#i-play"/></svg><span>Starten</span></button>` +
    `<button class="btn ghost small" data-edit="${esc(w.id)}">Bewerken</button>` +
    `<button class="iconbtn sm" data-wmore="${esc(w.id)}" aria-label="Meer"><svg><use href="#i-more"/></svg></button></div></div></article>`;
}
function renderLib() {
  $('ftpNow').textContent = S().ftp;
  const cats = [['all', 'Alles']].concat(Object.entries(Wk.CATS).filter(([k]) => all().some(w => (w.cat || 'custom') === k)), shared.length ? [['shared', 'Gedeeld']] : []);
  if (!cats.some(c => c[0] === cat)) cat = 'all';
  $('wcats').innerHTML = cats.map(([k, l]) => `<button class="chip${k === cat ? ' on' : ''}" data-cat="${k}">${esc(l)}</button>`).join('');
  const list = all().filter(w => cat === 'all' || (cat === 'shared' ? w.shared : (w.cat || 'custom') === cat));
  $('wgrid').innerHTML = list.map(wcard).join('') || '<div class="empty"><p>Nog geen workouts in deze categorie.</p></div>';
}
$('wcats').addEventListener('click', ev => { const b = ev.target.closest('[data-cat]'); if (b) { cat = b.dataset.cat; renderLib(); } });
$('wgrid').addEventListener('click', ev => {
  const st = ev.target.closest('[data-start]'); if (st) { start(byId(st.dataset.start)); return; }
  const ed = ev.target.closest('[data-edit]'); if (ed) { RR.go('workout/' + ed.dataset.edit); return; }
  const mo = ev.target.closest('[data-wmore]'); if (mo) { moreMenu(mo, byId(mo.dataset.wmore)); return; }
  const c = ev.target.closest('[data-id]'); if (c && !ev.target.closest('button')) RR.go('workout/' + c.dataset.id);
});
function moreMenu(btn, w) {
  if (!w) return;
  RR.menu(btn, [
    {l: 'Dupliceren', icon: 'i-copy', fn: async () => { const c = Object.assign(clone(w), {id: RR.uid(), name: w.name + ' (kopie)', cat: w.cat || 'custom'}); await saveCustom(c); renderLib(); RR.toast('Kopie gemaakt.'); }},
    {l: 'Exporteren (.zwo)', icon: 'i-dl', fn: () => RR.saveFile(RR.safeName(w.name) + '.zwo', Wk.toZWO(w), 'application/xml')},
    {l: 'Exporteren (.json)', icon: 'i-dl', fn: () => RR.saveFile(RR.safeName(w.name) + '.json', JSON.stringify({name: w.name, cat: w.cat, desc: w.desc, steps: w.steps}, null, 1), 'application/json')},
    !w.builtin && !w.shared && {l: 'Verwijderen', icon: 'i-trash', danger: true, fn: async () => {
      if (!await RR.confirm(`Workout "${w.name}" verwijderen${RR.account && RR.account.signedIn ? ' van al je toestellen en uit je Drive' : ''}?`, 'Verwijderen', true)) return;
      await RR.db.del('workouts', w.id); custom = custom.filter(x => x !== w); RR.emit('workoutdel', w.id); renderLib();
    }}
  ]);
}
async function importFiles(files) {
  let n = 0; const errs = [];
  for (const f of files) {
    try {
      const text = await f.text();
      const list = /\.zwo$/i.test(f.name) || /^\s*</.test(text) ? [Wk.fromZWO(text, f.name)] : Wk.fromJSON(text);
      for (const w of list) { await saveCustom(w); n++; }
    } catch (e) { errs.push(f.name + ': ' + e.message); }
  }
  renderLib();
  if (n) RR.toast(n + (n === 1 ? ' workout' : ' workouts') + ' toegevoegd.');
  if (errs.length) RR.toast('Niet geladen: ' + errs.join('; '));
}
$('wfile').addEventListener('change', ev => { importFiles([...ev.target.files]); ev.target.value = ''; });
RR.on('dropwo', fs => importFiles(fs));
$('wNew').onclick = () => RR.go('workout/new');
function start(w) { if (w) RR.ride.start({mode: 'workout', wo: clone(w)}); }

/* =====================================================================
 * Workoutstudio
 * ===================================================================== */
const DEF = {
  warmup: () => ({t: 'warmup', d: 600, p: .5, p2: .75}),
  steady: () => ({t: 'steady', d: 300, p: .75}),
  recovery: () => ({t: 'recovery', d: 180, p: .5}),
  ramp: () => ({t: 'ramp', d: 300, p: .6, p2: 1}),
  cooldown: () => ({t: 'cooldown', d: 300, p: .6, p2: .45}),
  grade: () => ({t: 'grade', d: 180, g: 5}),
  free: () => ({t: 'free', d: 300}),
  repeat: () => ({t: 'repeat', n: 4, steps: [{t: 'steady', d: 60, p: 1.1}, {t: 'recovery', d: 60, p: .5}]})
};
let WS = null; // {w, src, hist, fut, sel: [i] | [i, j], saved}
const stepAt = p => p.length === 1 ? WS.w.steps[p[0]] : (WS.w.steps[p[0]].steps || [])[p[1]];
const sameP = (a, b) => a && b && a.length === b.length && a.every((x, i) => x === b[i]);
const dirty = () => WS && JSON.stringify(WS.w) !== WS.saved;

function openStudio(id) {
  let src = id === 'new' ? null : byId(id);
  if (id !== 'new' && !src) { RR.go('workouts'); return; }
  const w = src ? clone(src) : {id: RR.uid(), name: 'Nieuwe workout', cat: 'custom', desc: '', steps: [DEF.warmup(), DEF.steady(), DEF.cooldown()]};
  if (!src || src.builtin || src.shared) { delete w.builtin; delete w.shared; }
  WS = {w, src: src && !src.builtin && !src.shared ? src : null, hist: [], fut: [], sel: [0], saved: JSON.stringify(w)};
  $('wsCat').innerHTML = Object.entries(Wk.CATS).map(([k, l]) => `<option value="${k}">${esc(l)}</option>`).join('');
  render();
  RR.setGuard(async () => !dirty() || document.body.classList.contains('riding') || RR.confirm('Je workout is nog niet bewaard. Toch verlaten?', 'Verlaten'));
}
function commit(fn) {
  WS.hist.push(JSON.stringify(WS.w)); WS.fut = [];
  fn(); render();
}
$('wsUndo').onclick = () => { if (!WS.hist.length) return; WS.fut.push(JSON.stringify(WS.w)); WS.w = JSON.parse(WS.hist.pop()); fixSel(); render(); };
$('wsRedo').onclick = () => { if (!WS.fut.length) return; WS.hist.push(JSON.stringify(WS.w)); WS.w = JSON.parse(WS.fut.pop()); fixSel(); render(); };
function fixSel() { if (!WS.sel || !stepAt(WS.sel)) WS.sel = WS.w.steps.length ? [Math.min(WS.sel ? WS.sel[0] : 0, WS.w.steps.length - 1)] : null; }

const tgtText = (s, ftp) => {
  if (s.t === 'grade') return RR.pct(s.g || 0) + ' helling';
  if (s.t === 'free') return 'vrij';
  const f = v => s.u === 'w' ? Math.round(v) + ' W' : Math.round(v * 100) + '%';
  const r = Wk.TYPES[s.t].ramp && s.p2 != null && s.p2 !== s.p ? f(s.p) + ' → ' + f(s.p2) : f(s.p);
  return r + (s.u === 'w' ? '' : ` · ${Math.round(s.p * ftp)}${Wk.TYPES[s.t].ramp && s.p2 != null && s.p2 !== s.p ? '–' + Math.round(s.p2 * ftp) : ''} W`);
};
const swatch = (s, ftp) => {
  if (!Wk.TYPES[s.t] || !Wk.TYPES[s.t].erg) return 'url(#wo-hatch)';
  const a = s.u === 'w' ? s.p / ftp : s.p, b = s.u === 'w' ? (s.p2 != null ? s.p2 : s.p) / ftp : (s.p2 != null ? s.p2 : s.p);
  return RR.ZONES[RR.zoneIdx((a + b) / 2)].c;
};

function render() {
  const w = WS.w, ftp = S().ftp;
  if (document.activeElement !== $('wsName')) $('wsName').value = w.name;
  $('wsCat').value = w.cat || 'custom';
  $('wsUndo').disabled = !WS.hist.length; $('wsRedo').disabled = !WS.fut.length;
  $('wsSave').textContent = WS.src ? 'Opslaan' : 'Bewaar als eigen workout';
  $('wsSave').classList.toggle('attn', dirty());
  // samenvatting
  const fl = Wk.flat(w), d = Wk.duration(w), av = Wk.avg(w, ftp);
  let kj = 0; for (const x of fl) { const a = Wk.watts(x, 0, ftp), b = Wk.watts(x, x.d, ftp); if (a != null) kj += (a + b) / 2 * x.d / 1000; }
  $('wsSum').innerHTML = `<div><dt>Duur</dt><dd>${RR.fmtTime(d)}</dd></div><div><dt>Gemiddeld</dt><dd>${av ? Math.round(av * 100) + '% · ' + Math.round(av * ftp) + ' W' : '–'}</dd></div>` +
    `<div><dt>Intervallen</dt><dd>${fl.length}</dd></div><div><dt>Arbeid</dt><dd>~${Math.round(kj)} kJ</dd></div>`;
  // tijdlijn
  const svg = $('wsSvg'), Wd = 1000, H = 200, tot = Math.max(1, d);
  let top = 1.25;
  for (const x of fl) { const a = Wk.watts(x, 0, ftp), b = Wk.watts(x, x.d, ftp); if (a != null) top = Math.max(top, a / ftp, b / ftp); }
  top *= 1.1;
  const y = f => (H - f / top * H).toFixed(1);
  svg.setAttribute('viewBox', `0 0 ${Wd} ${H}`); svg.setAttribute('preserveAspectRatio', 'none');
  let out = `<line x1="0" x2="${Wd}" y1="${y(1)}" y2="${y(1)}" class="ftpline" vector-effect="non-scaling-stroke"/>`;
  for (const x of fl) {
    const x0 = x.t0 / tot * Wd, x1 = (x.t0 + x.d) / tot * Wd, on = sameP(x.path, WS.sel) || (WS.sel && WS.sel.length === 1 && x.path.length === 2 && x.path[0] === WS.sel[0]);
    const a = Wk.watts(x, 0, ftp), b = Wk.watts(x, x.d, ftp);
    const fa = a == null ? (x.type === 'grade' ? Math.min(.9, .3 + x.g / 20) * top : .3 * top) : a / ftp, fb = b == null ? fa : b / ftp;
    out += `<path data-p="${x.path.join(',')}" d="M${x0.toFixed(1)},${H}L${x0.toFixed(1)},${y(fa)}L${Math.max(x0 + 1, x1 - 1.5).toFixed(1)},${y(fb)}L${Math.max(x0 + 1, x1 - 1.5).toFixed(1)},${H}Z" ` +
      `fill="${a == null ? 'url(#wo-hatch)' : RR.ZONES[RR.zoneIdx((fa + fb) / 2)].c}" class="blk${on ? ' on' : ''}" vector-effect="non-scaling-stroke"/>`;
  }
  svg.innerHTML = out;
  // lijst
  const li = (s, p, inGroup) => `<li class="wsi${sameP(p, WS.sel) ? ' on' : ''}${inGroup ? ' sub' : ''}" data-p="${p.join(',')}" tabindex="0">` +
    `<i class="sw" style="background:${swatch(s, ftp)}"></i><span class="nm">${esc(s.name || Wk.TYPES[s.t].l)}</span>` +
    `<span class="dur num">${RR.fmtTime(s.d)}</span><span class="tg">${esc(tgtText(s, ftp))}${s.cad ? ' · ' + s.cad[0] + '–' + s.cad[1] + ' rpm' : ''}</span></li>`;
  $('wsList').innerHTML = w.steps.map((s, i) => s.t === 'repeat'
    ? `<li class="wsg${sameP([i], WS.sel) ? ' on' : ''}"><div class="wsgh" data-p="${i}" tabindex="0"><span class="rep num">${s.n}×</span><span class="nm">Herhaling</span><span class="dur num">${RR.fmtTime((s.steps || []).reduce((a, c) => a + c.d, 0) * s.n)}</span></div><ol>${(s.steps || []).map((c, j) => li(c, [i, j], true)).join('')}</ol></li>`
    : li(s, [i], false)).join('') || '<li class="none">Nog geen blokken. Voeg er een toe hierboven.</li>';
  renderProps();
}
function renderProps() {
  const box = $('wsProps');
  if (!WS.sel || !stepAt(WS.sel)) { box.innerHTML = '<p class="hint">Kies een blok in de tijdlijn of de lijst om het aan te passen.</p>'; return; }
  const s = stepAt(WS.sel), ftp = S().ftp, inG = WS.sel.length === 2, T = Wk.TYPES[s.t];
  const mm = Math.floor(s.d / 60), ss = Math.round(s.d % 60);
  const pv = v => s.u === 'w' ? Math.round(v) : Math.round(v * 100);
  let h = `<h4>${s.t === 'repeat' ? 'Herhaling' : inG ? 'Blok in herhaling' : 'Blok'}</h4><div class="form">`;
  if (s.t === 'repeat') {
    h += `<label for="pN">Aantal keer</label><span class="unit"><input id="pN" type="number" inputmode="numeric" min="1" max="50" value="${s.n}">×</span>`;
  } else {
    h += `<label for="pT">Soort</label><select id="pT">${Object.entries(Wk.TYPES).filter(([k]) => k !== 'repeat').map(([k, t]) => `<option value="${k}"${k === s.t ? ' selected' : ''}>${t.l}</option>`).join('')}</select>`;
    h += `<label for="pName">Naam</label><input id="pName" type="text" maxlength="40" value="${esc(s.name || '')}" placeholder="${esc(T.l)}">`;
    h += `<label>Duur</label><span class="unit two"><input id="pMin" type="number" inputmode="numeric" min="0" max="240" value="${mm}">min<input id="pSec" type="number" inputmode="numeric" min="0" max="59" step="5" value="${ss}">s</span>`;
    if (T.erg) {
      h += `<label for="pU">Eenheid</label><div class="seg small" id="pU"><button data-u="ftp" class="${s.u === 'w' ? '' : 'on'}">% FTP</button><button data-u="w" class="${s.u === 'w' ? 'on' : ''}">Watt</button></div>`;
      h += `<label for="pP">${T.ramp ? 'Van' : 'Vermogen'}</label><span class="unit"><input id="pP" type="number" inputmode="numeric" min="0" max="${s.u === 'w' ? 2000 : 300}" value="${pv(s.p)}">${s.u === 'w' ? 'W' : '%'}</span>`;
      if (T.ramp) h += `<label for="pP2">Naar</label><span class="unit"><input id="pP2" type="number" inputmode="numeric" min="0" max="${s.u === 'w' ? 2000 : 300}" value="${pv(s.p2 != null ? s.p2 : s.p)}">${s.u === 'w' ? 'W' : '%'}</span>`;
    }
    if (s.t === 'grade') h += `<label for="pG">Helling</label><span class="unit"><input id="pG" type="number" inputmode="decimal" min="-10" max="20" step="0.5" value="${s.g || 0}">%</span>`;
    h += `<label>Cadans</label><span class="unit two"><input id="pC0" type="number" inputmode="numeric" min="30" max="140" value="${s.cad ? s.cad[0] : ''}" placeholder="min">–<input id="pC1" type="number" inputmode="numeric" min="30" max="140" value="${s.cad ? s.cad[1] : ''}" placeholder="max">rpm</span>`;
    h += `<label for="pNote">Instructie</label><input id="pNote" type="text" maxlength="200" value="${esc(s.note || '')}" placeholder="bv. blijf zitten">`;
  }
  h += '</div>';
  if (T && T.erg) h += `<p class="hint">${s.u === 'w' ? `Vast vermogen, onafhankelijk van je FTP.` : `Bij je FTP van ${ftp} W: ${Math.round(s.p * ftp)} W${T.ramp ? ' → ' + Math.round((s.p2 != null ? s.p2 : s.p) * ftp) + ' W' : ''}.`} De trainer houdt dit vast (ERG).</p>`;
  if (s.t === 'grade') h += '<p class="hint">De trainer bootst deze helling na; jij kiest zelf het tempo.</p>';
  if (s.t === 'free') h += '<p class="hint">Vlakke weg (0%), jij bepaalt het vermogen.</p>';
  if (s.cad) h += '<p class="hint">Cadans is een doel voor jou: de app toont of je erbinnen zit, de trainer stuurt het niet.</p>';
  h += `<div class="tools"><button class="btn small" id="wsLeft"><svg><use href="#i-left"/></svg><span>Eerder</span></button><button class="btn small" id="wsRight"><svg><use href="#i-right"/></svg><span>Later</span></button>` +
    `<button class="btn small" id="pDup"><svg><use href="#i-copy"/></svg><span>Dupliceren</span></button>` +
    (s.t !== 'repeat' && !inG ? `<button class="btn small" id="pWrap"><svg><use href="#i-loop"/></svg><span>Herhalen</span></button>` : '') +
    `<button class="btn ghost small danger" id="pDel"><svg><use href="#i-trash"/></svg><span>Verwijderen</span></button></div>`;
  box.innerHTML = h;
  const num = id => { const v = parseFloat(String($(id).value).replace(',', '.')); return isFinite(v) ? v : null; };
  const on = (id, fn) => { const el = $(id); if (el) el.addEventListener('change', () => commit(() => fn(stepAt(WS.sel)))); };
  on('pN', x => { x.n = Math.max(1, Math.min(50, Math.round(num('pN') || 1))); });
  on('pT', x => {
    const t = $('pT').value; x.t = t;
    if (Wk.TYPES[t].erg && x.p == null) x.p = .6;
    if (Wk.TYPES[t].ramp && x.p2 == null) x.p2 = t === 'cooldown' ? Math.max(.3, x.p - .2) : x.p + .2;
    if (t === 'grade' && x.g == null) x.g = 5;
  });
  on('pName', x => { const v = $('pName').value.trim(); if (v) x.name = v; else delete x.name; });
  const dur = x => { x.d = Math.max(5, Math.min(14400, (num('pMin') || 0) * 60 + (num('pSec') || 0))); };
  on('pMin', dur); on('pSec', dur);
  const pw = v => s.u === 'w' ? Math.max(0, Math.min(2000, v)) : Math.max(0, Math.min(3, v / 100));
  on('pP', x => { const v = num('pP'); if (v != null) x.p = pw(v); });
  on('pP2', x => { const v = num('pP2'); if (v != null) x.p2 = pw(v); });
  on('pG', x => { const v = num('pG'); if (v != null) x.g = Math.max(-10, Math.min(20, v)); });
  const cad = x => { const a = num('pC0'), b = num('pC1'); if (a == null && b == null) delete x.cad; else x.cad = [Math.min(a || b, b || a), Math.max(a || b, b || a)]; };
  on('pC0', cad); on('pC1', cad);
  on('pNote', x => { const v = $('pNote').value.trim(); if (v) x.note = v; else delete x.note; });
  const pu = $('pU');
  if (pu) pu.addEventListener('click', ev => {
    const b = ev.target.closest('[data-u]'); if (!b) return;
    commit(() => {
      const x = stepAt(WS.sel), to = b.dataset.u, from = x.u === 'w' ? 'w' : 'ftp';
      if (to === from) return;
      const conv = v => v == null ? v : to === 'w' ? Math.round(v * ftp) : +(v / ftp).toFixed(3);
      x.p = conv(x.p); if (x.p2 != null) x.p2 = conv(x.p2);
      if (to === 'w') x.u = 'w'; else delete x.u;
    });
  });
  $('wsLeft').onclick = () => move(-1);
  $('wsRight').onclick = () => move(1);
  $('pDup').onclick = () => commit(() => { const arr = listOf(WS.sel), k = WS.sel[WS.sel.length - 1]; arr.splice(k + 1, 0, clone(arr[k])); WS.sel = WS.sel.slice(0, -1).concat(k + 1); });
  $('pDel').onclick = () => commit(() => {
    const arr = listOf(WS.sel), k = WS.sel[WS.sel.length - 1]; arr.splice(k, 1);
    if (WS.sel.length === 2 && !arr.length) { WS.w.steps.splice(WS.sel[0], 1); WS.sel = [WS.sel[0]]; }
    fixSel();
  });
  if ($('pWrap')) $('pWrap').onclick = () => commit(() => { const k = WS.sel[0]; WS.w.steps[k] = {t: 'repeat', n: 3, steps: [WS.w.steps[k]]}; WS.sel = [k]; });
}
const listOf = p => p.length === 1 ? WS.w.steps : WS.w.steps[p[0]].steps;
function move(dir) {
  commit(() => {
    const arr = listOf(WS.sel), k = WS.sel[WS.sel.length - 1], j = k + dir;
    if (j < 0 || j >= arr.length) return;
    [arr[k], arr[j]] = [arr[j], arr[k]];
    WS.sel = WS.sel.slice(0, -1).concat(j);
  });
}
$('wsAdd').innerHTML = Object.entries(Wk.TYPES).map(([k, t]) => `<button class="chip" data-add="${k}"><svg><use href="#i-plus"/></svg>${t.l}</button>`).join('');
$('wsAdd').addEventListener('click', ev => {
  const b = ev.target.closest('[data-add]'); if (!b || !WS) return;
  const t = b.dataset.add;
  commit(() => {
    const s = WS.sel, item = DEF[t]();
    if (s && t !== 'repeat' && (s.length === 2 || (WS.w.steps[s[0]] && WS.w.steps[s[0]].t === 'repeat'))) {
      const g = WS.w.steps[s[0]]; const at = s.length === 2 ? s[1] + 1 : g.steps.length;
      g.steps.splice(at, 0, item); WS.sel = [s[0], at];
    } else {
      const at = s ? s[0] + 1 : WS.w.steps.length;
      WS.w.steps.splice(at, 0, item); WS.sel = [at];
    }
  });
});
const pickP = el => el ? el.dataset.p.split(',').map(Number) : null;
$('wsList').addEventListener('click', ev => { const el = ev.target.closest('[data-p]'); if (el) { WS.sel = pickP(el); render(); } });
$('wsList').addEventListener('keydown', ev => { if (ev.key === 'Enter') { const el = ev.target.closest('[data-p]'); if (el) { WS.sel = pickP(el); render(); } } });
/* tijdlijn: tik = kiezen; sleep aan de rechterrand van een blok = duur aanpassen (per 15 s) */
let rs = null;
$('wsSvg').addEventListener('pointerdown', ev => {
  const el = ev.target.closest('[data-p]'); if (!el) return;
  const p = pickP(el); WS.sel = p;
  const r = el.getBoundingClientRect();
  if (r.right - ev.clientX < 14 && r.width > 10) {
    const svgR = $('wsSvg').getBoundingClientRect();
    rs = {p, x0: ev.clientX, d0: stepAt(p).d, spp: Wk.duration(WS.w) / svgR.width, snap: JSON.stringify(WS.w)};
    $('wsSvg').setPointerCapture(ev.pointerId);
  } else render();
});
$('wsSvg').addEventListener('pointermove', ev => {
  const svgR = $('wsSvg').getBoundingClientRect();
  if (!rs) {           // cursor tonen aan de rand
    const el = ev.target.closest('[data-p]');
    $('wsSvg').style.cursor = el && el.getBoundingClientRect().right - ev.clientX < 14 ? 'ew-resize' : 'pointer';
    return;
  }
  const s = stepAt(rs.p), nd = Math.max(15, Math.round((rs.d0 + (ev.clientX - rs.x0) * rs.spp) / 15) * 15);
  if (nd !== s.d) { s.d = nd; render(); }
  void svgR;
});
const endRs = () => { if (rs) { if (JSON.stringify(WS.w) !== rs.snap) { WS.hist.push(rs.snap); WS.fut = []; } rs = null; render(); } };
$('wsSvg').addEventListener('pointerup', endRs);
$('wsSvg').addEventListener('pointercancel', endRs);

$('wsName').addEventListener('change', () => commit(() => { WS.w.name = $('wsName').value.trim() || 'Workout'; }));
$('wsCat').addEventListener('change', () => commit(() => { WS.w.cat = $('wsCat').value; }));
$('wsBack').onclick = () => RR.go('workouts');
async function save(asNew) {
  if (!WS.w.steps.length) { RR.toast('Voeg eerst een blok toe.'); return; }
  if (asNew || !WS.src) {
    const w = Object.assign(clone(WS.w), {id: RR.uid()});
    if (asNew && WS.src) w.name += ' (kopie)';
    await saveCustom(w);
    WS.src = w; WS.w = clone(w); WS.saved = JSON.stringify(WS.w);
    RR.setGuard(null); location.replace('#workout/' + encodeURIComponent(w.id));
    RR.toast('Bewaard bij je eigen workouts.');
  } else {
    const w = Object.assign(WS.src, clone(WS.w));
    await saveCustom(w); WS.saved = JSON.stringify(WS.w); render(); RR.toast('Workout bewaard.');
  }
}
$('wsSave').onclick = () => save(false);
$('wsMore').onclick = ev => RR.menu(ev.currentTarget, [
  {l: 'Opslaan als nieuwe workout', icon: 'i-copy', fn: () => save(true)},
  {l: 'Exporteren (.zwo)', icon: 'i-dl', fn: () => RR.saveFile(RR.safeName(WS.w.name) + '.zwo', Wk.toZWO(WS.w), 'application/xml')}
]);
$('wsStart').onclick = () => { if (!WS.w.steps.length) { RR.toast('Voeg eerst een blok toe.'); return; } RR.ride.start({mode: 'workout', wo: clone(WS.w)}); };

RR.on('view', ({v, arg}) => {
  if (v === 'workouts') renderLib();
  if (v === 'wstudio') openStudio(arg);
});
RR.on('settings', () => { if (document.body.dataset.view === 'workouts') renderLib(); if (document.body.dataset.view === 'wstudio' && WS) render(); });
RR.onBoot(async () => { await loadCustom(); renderLib(); });
RR.workouts = {byId, start};
/* na synchroniseren: eigen workouts opnieuw inlezen (de open workoutstudio laten we met rust) */
RR.wlib = {reload: async () => { await loadCustom(); if (document.body.dataset.view === 'workouts') renderLib(); }};
})();
