/* Velo – ritgeschiedenis
 *  - elke rit van minstens 30 s komt in de store 'rides' (en via sync.js als ride-<id>.json in je Drive)
 *  - opname compact per kolom; een klein overzicht per rit staat apart in kv 'ridesum' (snelle lijst)
 *  - analyse: beste vermogens, NP/IF/TSS, zones, records op segmenten, vergelijking met vorige keer
 *  - opnieuw rijden: zelfde route met je vorige rit als spookrenner, zelfde workout met je vorige curve */
(() => {
const RR = window.RR, $ = RR.$, S = () => RR.settings, esc = RR.esc;
const COLS = ['d', 'p', 'cad', 'hr', 'lap', 'tg', 'lat', 'lon', 'ele'];
const DEC = {d: 1, p: 0, cad: 0, hr: 0, lap: 0, tg: 0, lat: 6, lon: 6, ele: 1};
const WIN = [[5, '5 s'], [60, '1 min'], [300, '5 min'], [1200, '20 min'], [3600, '60 min']];
const FEEL = ['Heel licht', 'Licht', 'Goed', 'Zwaar', 'Kapot'];

/* ---------- vingerafdruk van een route (zelfde punten = zelfde route) ---------- */
RR.routeSig = pts => {
  if (!Array.isArray(pts) || pts.length < 2) return '';
  let h = 2166136261 >>> 0;
  const n = pts.length, st = Math.max(1, Math.floor(n / 500));
  const mix = v => { h ^= v & 0xffff; h = Math.imul(h, 16777619) >>> 0; h ^= (v >>> 16) & 0xffff; h = Math.imul(h, 16777619) >>> 0; };
  for (let i = 0; i < n; i += st) { mix(Math.round(pts[i][0] * 1e5)); mix(Math.round(pts[i][1] * 1e5)); }
  mix(Math.round(pts[n - 1][0] * 1e5)); mix(Math.round(pts[n - 1][1] * 1e5));
  return n + '-' + h.toString(36);
};

/* ---------- opname compact bewaren ---------- */
function pack(rec) {
  const o = {n: rec.length, t0: rec.length ? rec[0].t : 0, t: rec.map(r => Math.round((r.t - (rec[0].t || 0)) / 1000))};
  for (const k of COLS) {
    if (!rec.some(r => r[k] != null && r[k] !== 0)) continue;
    const f = 10 ** DEC[k];
    o[k] = rec.map(r => r[k] == null ? null : Math.round(r[k] * f) / f);
  }
  return o;
}
function unpack(c) {
  const out = [];
  for (let i = 0; i < c.n; i++) {
    const r = {t: c.t0 + c.t[i] * 1000, d: c.d ? c.d[i] : 0, p: c.p ? c.p[i] || 0 : 0, cad: c.cad ? c.cad[i] || 0 : 0, hr: c.hr ? c.hr[i] || 0 : 0, lap: c.lap ? c.lap[i] || 0 : 0};
    if (c.tg && c.tg[i] != null) r.tg = c.tg[i];
    if (c.lat && c.lat[i] != null) { r.lat = c.lat[i]; r.lon = c.lon[i]; r.ele = c.ele ? c.ele[i] : 0; }
    const pd = i ? out[i - 1] : null;
    r.v = pd ? Math.max(0, (r.d - pd.d) / Math.max(1, (r.t - pd.t) / 1000)) : 0;
    out.push(r);
  }
  return out;
}

/* ---------- analyse ---------- */
function analyse(c, ftp, hrmax) {
  const n = c.n, P = c.p || new Array(n).fill(0), H = c.hr || [], C = c.cad || [];
  const a = {best: {}, zp: new Array(RR.ZONES.length).fill(0), zh: new Array(RR.HRZONES.length).fill(0)};
  const cum = new Float64Array(n + 1); for (let i = 0; i < n; i++) cum[i + 1] = cum[i] + (P[i] || 0);
  for (const [w] of WIN) if (n >= w) { let mx = 0; for (let i = w; i <= n; i++) mx = Math.max(mx, cum[i] - cum[i - w]); a.best[w] = Math.round(mx / w); }
  a.avgP = n ? Math.round(cum[n] / n) : 0;
  if (n >= 30) { let s4 = 0; for (let i = 30; i <= n; i++) s4 += ((cum[i] - cum[i - 30]) / 30) ** 4; a.np = Math.round((s4 / (n - 29)) ** .25); } else a.np = a.avgP;
  a.if = Math.round(a.np / Math.max(50, ftp) * 100) / 100;
  a.tss = Math.round(n * a.np * a.if / (Math.max(50, ftp) * 3600) * 100);
  for (let i = 0; i < n; i++) a.zp[RR.zoneIdx((P[i] || 0) / Math.max(50, ftp))]++;
  let hs = 0, hn = 0, hm = 0, cs = 0, cn = 0;
  for (let i = 0; i < n; i++) {
    const h = H[i]; if (h > 0) { hs += h; hn++; hm = Math.max(hm, h); let z = RR.HRZONES.findIndex(x => h / hrmax < x[0]); a.zh[z < 0 ? a.zh.length - 1 : z]++; }
    if (C[i] > 0) { cs += C[i]; cn++; }
  }
  a.avgHr = hn ? Math.round(hs / hn) : 0; a.maxHr = hm; a.avgCad = cn ? Math.round(cs / cn) : 0;
  if (c.tg) {                                   // hoe goed zat je op het doel (alleen ERG-blokken)
    let on = 0, all = 0;
    for (let i = 0; i < n; i++) { const t = c.tg[i]; if (t == null || t <= 0) continue; all++; if (Math.abs((P[i] || 0) - t) <= Math.max(10, t * .05)) on++; }
    if (all > 60) a.onTarget = Math.round(on / all * 100);
  }
  return a;
}

/* ---------- opslag ---------- */
let sums = null;                                  // {id: overzicht}
const summary = r => ({id: r.id, mode: r.mode, title: r.title, startT: r.startT, elapsed: r.elapsed, m: r.m, up: r.up, complete: r.complete,
  sig: r.sig || '', woId: r.woId || '', feel: r.feel || 0, note: r.note ? 1 : 0, a: {avgP: r.a.avgP, np: r.a.np, tss: r.a.tss, if: r.a.if, avgHr: r.a.avgHr, best: r.a.best, onTarget: r.a.onTarget},
  segs: (r.segRes || []).map(s => ({name: s.name, t: Math.round(s.t * 10) / 10, w: s.w}))});
async function loadSums() {
  if (sums) return sums;
  sums = (await RR.db.get('kv', 'ridesum')) || {};
  return sums;
}
const saveSums = () => RR.db.put('kv', 'ridesum', sums).catch(() => {});
/* na synchroniseren: overzicht bijwerken voor ritten die erbij kwamen of verdwenen */
async function reload() {
  await loadSums();
  const keys = new Set(await RR.db.keys('rides'));
  let ch = false;
  for (const id of Object.keys(sums)) if (!keys.has(id)) { delete sums[id]; ch = true; }
  for (const id of keys) {
    const s = sums[id];
    if (s && s.mod) continue;
    const r = await RR.db.get('rides', id); if (!r || !r.cols) continue;
    if (!s || (r.mod || 0) !== s.mod) { sums[id] = Object.assign(summary(r), {mod: r.mod || 0}); ch = true; }
  }
  if (ch) await saveSums();
  render();
}
RR.on('ridesynced', async id => { await loadSums(); const r = await RR.db.get('rides', id); if (r && r.cols) { sums[id] = Object.assign(summary(r), {mod: r.mod || 0}); await saveSums(); } });

async function save(src, complete) {
  if (!src || !Array.isArray(src.rec) || src.rec.length < 30) return null;
  await loadSums();
  const L = src.live || {}, id = 'r' + Math.round(src.startT).toString(36);
  const old = await RR.db.get('rides', id);
  const ftp = src.ftp || L.ftp || S().ftp, hrmax = S().hrmax, wo = src.wo || L.wo || null;
  const cols = pack(src.rec);
  const r = Object.assign({}, old || {}, {id, v: 1, mode: src.mode, title: src.title, startT: src.startT, elapsed: src.elapsed, m: src.m, up: src.up,
    kj: src.kj, pMax: src.pMax, complete: !!complete, sig: src.sig || '', routeKey: src.routeKey || '', woId: wo ? wo.id || '' : '', wo,
    ctl: src.ctl || L.ctl || null, val: src.val != null ? src.val : L.val != null ? L.val : null, ftp, hrmax, segRes: src.segRes || [], cols,
    a: analyse(cols, ftp, hrmax), created: old ? old.created : Date.now(), mod: Date.now()});
  await RR.db.put('rides', id, r);
  sums[id] = Object.assign(summary(r), {mod: r.mod}); await saveSums();
  RR.emit('ridesave', id);
  render();
  return r;
}
async function patch(id, ch) {
  const r = await RR.db.get('rides', id); if (!r) return;
  Object.assign(r, ch, {mod: Date.now()});
  await RR.db.put('rides', id, r);
  await loadSums(); sums[id] = Object.assign(summary(r), {mod: r.mod}); await saveSums();
  RR.emit('ridesave', id);
}
async function del(id) {
  await RR.db.del('rides', id);
  await loadSums(); delete sums[id]; await saveSums();
  RR.emit('ridedel', id);
  render();
}

/* ---------- vergelijken en feedback ---------- */
const list = () => Object.values(sums || {}).sort((a, b) => b.startT - a.startT);
const before = s => list().filter(x => x.startT < s.startT);
const fmtDiff = s => (s < 0 ? '−' : '+') + RR.fmtTime(Math.abs(Math.round(s)));
const dateTxt = t => new Date(t).toLocaleDateString('nl-BE', {day: 'numeric', month: 'long'});
function feedback(s) {
  const out = [], prior = before(s);
  if (!s.complete) out.push({k: 'info', t: 'Niet helemaal uitgereden (gestopt of onderbroken).'});
  if (s.mode === 'route' && s.sig) {
    const same = prior.filter(x => x.sig === s.sig);
    const done = same.filter(x => x.complete);
    if (s.complete && done.length) {
      const prev = done[0], best = done.reduce((a, b) => b.elapsed < a.elapsed ? b : a);
      const d = s.elapsed - prev.elapsed;
      out.push({k: d < 0 ? 'up' : 'down', t: `${fmtDiff(d)} ten opzichte van je vorige keer (${dateTxt(prev.startT)}).`});
      if (s.elapsed < best.elapsed && done.length > 1) out.push({k: 'pr', t: `Snelste tijd ooit op deze route: ${RR.fmtTime(s.elapsed)}.`});
      if (prev.a.avgHr && s.a.avgHr && prev.a.avgP && s.a.avgP) {
        const e0 = prev.a.avgP / prev.a.avgHr, e1 = s.a.avgP / s.a.avgHr, ch = Math.round((e1 / e0 - 1) * 100);
        if (Math.abs(ch) >= 3) out.push({k: ch > 0 ? 'up' : 'down', t: `${Math.abs(ch)}% ${ch > 0 ? 'meer' : 'minder'} watt per hartslag dan vorige keer op deze route.`});
      }
    } else if (s.complete && !same.length) out.push({k: 'info', t: 'Eerste keer op deze route: volgende keer rijd je tegen deze tijd.'});
    for (const g of s.segs || []) {
      const old = same.flatMap(x => (x.segs || []).filter(y => y.name === g.name)).map(y => y.t);
      if (!old.length) continue;
      const b = Math.min(...old);
      if (g.t < b) out.push({k: 'pr', t: `Record op ${g.name}: ${RR.fmtTime(g.t)} (${fmtDiff(g.t - b)}).`});
      else out.push({k: 'info', t: `${g.name}: ${RR.fmtTime(g.t)}, ${fmtDiff(g.t - b)} op je record.`});
    }
  }
  if (s.mode === 'workout') {
    if (s.a.onTarget != null) out.push({k: s.a.onTarget >= 85 ? 'up' : 'info', t: `Je zat ${s.a.onTarget}% van de tijd op het doelvermogen.`});
    const prev = prior.find(x => x.woId && x.woId === s.woId && x.complete);
    if (prev && prev.a.avgHr && s.a.avgHr && s.complete) {
      const d = s.a.avgHr - prev.a.avgHr;
      if (Math.abs(d) >= 3) out.push({k: d < 0 ? 'up' : 'down', t: `Gemiddelde hartslag ${Math.abs(d)} slagen ${d < 0 ? 'lager' : 'hoger'} dan vorige keer bij deze workout.`});
    }
  }
  for (const [w, l] of WIN) {
    const v = s.a.best && s.a.best[w]; if (!v) continue;
    const old = Math.max(0, ...prior.map(x => (x.a.best || {})[w] || 0));
    if (old && v > old) out.push({k: 'pr', t: `Nieuw record ${l}: ${v} W (was ${old} W).`});
  }
  const ifv = s.a.if || 0;
  if (s.a.tss) out.push({k: 'info', t: `Belasting ${s.a.tss} TSS · intensiteit ${RR.n1(ifv)}: ${ifv < .7 ? 'rustige duurtraining' : ifv < .85 ? 'stevige duurtraining' : ifv < .95 ? 'tempo / sweet spot' : ifv < 1.05 ? 'drempeltraining' : 'zeer zware training'}.`});
  return out;
}
const fbHtml = (fb, max = 99) => fb.slice(0, max).map(x => `<li class="fb-${x.k}"><i></i>${esc(x.t)}</li>`).join('');

/* ---------- spookrenner / vorige curve ---------- */
async function ghost(id) {
  const r = await RR.db.get('rides', id);
  if (!r || !r.cols || !r.cols.d) return null;
  return {id, title: r.title, startT: r.startT, d: Float64Array.from(r.cols.d, v => v || 0), elapsed: r.elapsed, complete: r.complete};
}
async function prevCurve(id) { const r = await RR.db.get('rides', id); return r && r.cols && r.cols.p ? {id, startT: r.startT, p: r.cols.p} : null; }
async function bestFor(sig) { await loadSums(); const l = list().filter(x => x.sig === sig && x.complete && x.mode === 'route'); return l.length ? l.reduce((a, b) => b.elapsed < a.elapsed ? b : a).id : null; }
async function lastWorkout(woId) { await loadSums(); const x = list().find(x => x.mode === 'workout' && x.woId === woId); return x ? x.id : null; }

async function rideAgain(id) {
  const r = await RR.db.get('rides', id); if (!r) return;
  if (r.mode === 'workout' && r.wo) { RR.ride.start({mode: 'workout', wo: JSON.parse(JSON.stringify(r.wo)), prev: id}); return; }
  if (r.mode === 'free') { RR.ride.start({mode: 'free', ctl: r.ctl || 'erg', val: r.val || 150}); return; }
  if (r.mode !== 'route') return;
  const key = RR.routes.findBySig(r.sig, r.routeKey);
  if (key && await RR.routes.prepare(key)) { RR.routes.touch(key); RR.ride.start({mode: 'route', ghost: id}); return; }
  // route niet meer in je bibliotheek: opbouwen uit de opname (om de ±10 m)
  const c = r.cols; if (!c.lat) { RR.toast('De route van deze rit staat niet meer in je bibliotheek.'); return; }
  const pts = []; let last = -1e9;
  for (let i = 0; i < c.n; i++) if (c.lat[i] != null && c.d[i] - last >= 10) { pts.push([c.lat[i], c.lon[i], c.ele ? c.ele[i] : 0]); last = c.d[i]; }
  if (pts.length < 2) { RR.toast('De route van deze rit staat niet meer in je bibliotheek.'); return; }
  RR.routes.useTemp({name: r.title, pts});
  RR.toast('Route niet meer in je bibliotheek: opgebouwd uit je rit.');
  RR.ride.start({mode: 'route', ghost: id});
}

/* =====================================================================
 * Scherm: lijst
 * ===================================================================== */
let filter = 'all';
const MODE = {route: 'Route', workout: 'Workout', free: 'Vrij'};
const weekStart = t => { const d = new Date(t); d.setHours(0, 0, 0, 0); d.setDate(d.getDate() - ((d.getDay() + 6) % 7)); return d.getTime(); };
function render() {
  if (!sums || document.body.dataset.view !== 'history') return;
  const all = list(), now = Date.now(), w0 = weekStart(now), m0 = now - 28 * 864e5;
  const tot = l => ({n: l.length, t: l.reduce((s, x) => s + x.elapsed, 0), km: l.reduce((s, x) => s + x.m, 0), tss: l.reduce((s, x) => s + (x.a.tss || 0), 0)});
  const box = (lab, o) => `<div><dt>${lab}</dt><dd>${RR.fmtDur ? RR.fmtDur(o.t) : RR.fmtTime(o.t)}</dd><small>${o.n} ${o.n === 1 ? 'rit' : 'ritten'} · ${RR.km(o.km)} · ${o.tss} TSS</small></div>`;
  $('hSum').innerHTML = all.length ? `<dl class="hsum">${box('Deze week', tot(all.filter(x => x.startT >= w0)))}${box('Laatste 4 weken', tot(all.filter(x => x.startT >= m0)))}${box('Totaal', tot(all))}</dl>` : '';
  const cnt = k => all.filter(x => k === 'all' || x.mode === k).length;
  $('hFilter').innerHTML = [['all', 'Alles'], ['route', 'Routes'], ['workout', 'Workouts'], ['free', 'Vrij rijden']]
    .map(([k, l]) => `<button class="chip${k === filter ? ' on' : ''}" data-f="${k}">${l} <span>${cnt(k)}</span></button>`).join('');
  const l = all.filter(x => filter === 'all' || x.mode === filter);
  if (!l.length) { $('hList').innerHTML = `<div class="empty"><p>${all.length ? 'Geen ritten in deze lijst.' : 'Nog geen ritten. Na elke rit van minstens 30 seconden komt die hier, met je tijden, records en hoe het voelde.'}</p></div>`; return; }
  let html = '', month = '';
  for (const s of l) {
    const d = new Date(s.startT), mk = d.toLocaleDateString('nl-BE', {month: 'long', year: 'numeric'});
    if (mk !== month) { month = mk; html += `<h4 class="hmonth">${esc(mk)}</h4>`; }
    const prs = feedback(s).filter(x => x.k === 'pr').length;
    html += `<a class="hrow" href="#rit/${encodeURIComponent(s.id)}"><span class="hdate"><b>${d.getDate()}</b>${d.toLocaleDateString('nl-BE', {weekday: 'short'})}</span>` +
      `<span class="hmain"><b>${esc(s.title || 'Rit')}</b><small>${MODE[s.mode] || ''} · ${d.toLocaleTimeString('nl-BE', {hour: '2-digit', minute: '2-digit'})}${s.complete ? '' : ' · niet uitgereden'}${s.feel ? ' · ' + FEEL[s.feel - 1].toLowerCase() : ''}</small></span>` +
      `<span class="hnums num"><span>${RR.fmtTime(s.elapsed)}</span><span>${RR.km(s.m)}</span><span>${s.a.avgP} W</span><span>${s.a.avgHr ? s.a.avgHr + ' bpm' : '–'}</span></span>` +
      (prs ? `<span class="hpr">${prs} ${prs === 1 ? 'record' : 'records'}</span>` : '<span></span>') + '</a>';
  }
  $('hList').innerHTML = html;
}
$('hFilter').addEventListener('click', ev => { const b = ev.target.closest('[data-f]'); if (b) { filter = b.dataset.f; render(); } });

/* =====================================================================
 * Scherm: één rit
 * ===================================================================== */
let cur = null;
async function openRide(id) {
  await loadSums();
  const r = await RR.db.get('rides', id);
  if (!r) { RR.toast('Deze rit bestaat niet meer.'); RR.go('history'); return; }
  cur = r;
  const d = new Date(r.startT), s = sums[id] || summary(r);
  $('rdSub').textContent = `${MODE[r.mode] || 'Rit'} · ${d.toLocaleDateString('nl-BE', {weekday: 'long', day: 'numeric', month: 'long', year: 'numeric'})} · ${d.toLocaleTimeString('nl-BE', {hour: '2-digit', minute: '2-digit'})}`;
  $('rdTitle').textContent = r.title || 'Rit';
  const again = r.mode === 'route' || (r.mode === 'workout' && r.wo) || r.mode === 'free';
  $('rdAgain').hidden = !again;
  $('rdAgain').querySelector('span').textContent = r.mode === 'route' ? 'Opnieuw rijden tegen deze rit' : r.mode === 'workout' ? 'Workout opnieuw doen' : 'Opnieuw rijden';
  const a = r.a;
  const st = [['Duur', RR.fmtTime(r.elapsed)], ['Afstand', RR.km(r.m)], ['Hoogtemeters', '+' + Math.round(r.up || 0) + ' m'], ['Gem. vermogen', a.avgP + ' W'],
    ['Genormaliseerd', a.np + ' W'], ['Max. vermogen', Math.round(r.pMax || 0) + ' W'], ['Gem. hartslag', a.avgHr ? a.avgHr + ' bpm' : '–'], ['Max. hartslag', a.maxHr ? a.maxHr + ' bpm' : '–'],
    ['Gem. cadans', a.avgCad ? a.avgCad + ' rpm' : '–'], ['Energie', '~' + Math.round(r.kj || 0) + ' kcal'], ['Belasting', a.tss + ' TSS'], ['Intensiteit', RR.n1(a.if)]];
  $('rdStats').innerHTML = st.map(([l, v]) => `<div><dt>${l}</dt><dd>${esc(v)}</dd></div>`).join('');
  const fb = feedback(s);
  $('rdFb').innerHTML = fb.length ? '<h4>Feedback</h4><ul class="fblist">' + fbHtml(fb) + '</ul>' : '';
  const sr = r.segRes || [];
  $('rdSegs').hidden = !sr.length;
  $('rdSegs').innerHTML = sr.length ? '<h4>Segmenten</h4><ol>' + sr.map(x => `<li><b>${esc(x.name)}</b><span class="num">${RR.fmtTime(x.t)}</span><small>${RR.km(x.len)} aan ${RR.pct(x.avg)} · ${x.w} W · ${RR.n1(x.kmh)} km/u</small></li>`).join('') + '</ol>' : '';
  // beste vermogens, met je record ernaast
  const prior = before(s);
  $('rdBest').innerHTML = WIN.filter(([w]) => a.best[w]).map(([w, l]) => {
    const rec = Math.max(0, ...list().filter(x => x.id !== id).map(x => (x.a.best || {})[w] || 0));
    const isPr = a.best[w] > Math.max(0, ...prior.map(x => (x.a.best || {})[w] || 0)) && prior.length;
    return `<div class="brow"><span>${l}</span><b class="num">${a.best[w]} W</b><small class="num">${isPr ? '<em>record</em>' : rec ? 'record ' + rec + ' W' : ''}</small></div>`;
  }).join('') || '<p class="meta">Te korte rit.</p>';
  const bars = (arr, cols, labs) => { const tot = arr.reduce((x, y) => x + y, 0) || 1;
    return arr.map((v, i) => v ? `<div class="hzbar"><span>${labs[i]}</span><i><b style="width:${(v / tot * 100).toFixed(1)}%;background:${cols[i]}"></b></i><small class="num">${RR.fmtTime(v)}</small></div>` : '').join(''); };
  $('rdZp').innerHTML = bars(a.zp, RR.ZONES.map(z => z.c), RR.ZONES.map(z => z.l + ' ' + z.n));
  $('rdZh').innerHTML = a.zh.some(Boolean) ? bars(a.zh, RR.HRZONES.map((z, i) => RR.ZONES[Math.min(5, i + 1)].c), RR.HRZONES.map(z => z[1])) : '<p class="meta">Geen hartslag gemeten.</p>';
  feelUi($('rdFeel'), r.feel || 0, v => patch(id, {feel: v}).then(() => { cur.feel = v; }));
  $('rdNote').value = r.note || '';
  chart($('rdChart'), r);
}
$('rdNote').addEventListener('change', () => { if (cur) { cur.note = $('rdNote').value.trim(); patch(cur.id, {note: cur.note}); } });
$('rdBack').onclick = () => RR.go('history');
$('rdAgain').onclick = () => { if (cur) rideAgain(cur.id); };
$('rdMore').onclick = ev => {
  if (!cur) return;
  const r = cur;
  RR.menu(ev.currentTarget, [
    {l: 'Exporteer als TCX', icon: 'i-dl', fn: () => RR.saveFile(tcxName(r), RR.toTCX(Object.assign({}, r, {rec: unpack(r.cols)})), 'application/vnd.garmin.tcx+xml')},
    {l: 'Rit wissen', icon: 'i-trash', danger: true, fn: async () => { if (!await RR.confirm('Deze rit uit je geschiedenis wissen? Ook op je andere toestellen.', 'Wissen', true)) return; await del(r.id); RR.go('history'); }}
  ]);
};
function tcxName(r) { const d = new Date(r.startT), p = n => String(n).padStart(2, '0'); return `${RR.safeName(r.title || 'Rit')} ${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())} ${p(d.getHours())}u${p(d.getMinutes())}.tcx`; }
function feelUi(el, val, onSet) {
  el.innerHTML = FEEL.map((l, i) => `<button class="chip${val === i + 1 ? ' on' : ''}" data-v="${i + 1}">${l}</button>`).join('');
  el.onclick = ev => { const b = ev.target.closest('[data-v]'); if (!b) return; const v = +b.dataset.v === val ? 0 : +b.dataset.v; val = v; el.querySelectorAll('[data-v]').forEach(x => x.classList.toggle('on', +x.dataset.v === v)); onSet(v); };
}
/* grafiek: vermogen (30 s afgevlakt), hartslag, hoogte */
function chart(svg, r) {
  const c = r.cols, Wd = 1000, H = 220, n = c.n;
  svg.setAttribute('viewBox', `0 0 ${Wd} ${H}`); svg.setAttribute('preserveAspectRatio', 'none');
  if (n < 2) { svg.innerHTML = ''; return; }
  const k = Math.min(500, n), idx = j => Math.floor(j / (k - 1) * (n - 1)), X = j => (j / (k - 1) * Wd).toFixed(1);
  const P = c.p || [], Hr = c.hr, E = c.ele;
  const sm = (A, i, w) => { let s = 0, m = 0; for (let q = Math.max(0, i - w); q <= i; q++) if (A[q] != null) { s += A[q]; m++; } return m ? s / m : 0; };
  let pHi = 100; for (let i = 0; i < n; i++) pHi = Math.max(pHi, sm(P, i, 10));
  pHi = Math.max(pHi, r.ftp || S().ftp) * 1.15;
  let pl = '', hl = '', ea = '', eLo = 1e9, eHi = -1e9;
  if (E) for (const v of E) if (v != null) { eLo = Math.min(eLo, v); eHi = Math.max(eHi, v); }
  for (let j = 0; j < k; j++) {
    const i = idx(j);
    pl += (j ? 'L' : 'M') + X(j) + ',' + (H - 6 - Math.min(1, sm(P, i, 10) / pHi) * (H - 20)).toFixed(1);
    if (Hr) hl += (j ? 'L' : 'M') + X(j) + ',' + (H - 6 - Math.max(0, (sm(Hr, i, 5) - 60) / Math.max(60, (r.hrmax || 190) - 60)) * (H - 20)).toFixed(1);
    if (E && eHi > eLo) ea += (j ? 'L' : `M0,${H}L`) + X(j) + ',' + (H - 4 - ((E[i] || eLo) - eLo) / Math.max(20, eHi - eLo) * H * .45).toFixed(1);
  }
  const ftpY = (H - 6 - Math.min(1, (r.ftp || S().ftp) / pHi) * (H - 20)).toFixed(1);
  svg.innerHTML = (ea ? `<path d="${ea}L${Wd},${H}Z" class="dc-ele"/>` : '') + `<line x1="0" x2="${Wd}" y1="${ftpY}" y2="${ftpY}" class="dc-ftp" vector-effect="non-scaling-stroke"/>` +
    (hl ? `<path d="${hl}" class="dc-hr" vector-effect="non-scaling-stroke"/>` : '') + `<path d="${pl}" class="dc-pow" vector-effect="non-scaling-stroke"/>`;
}

/* ---------- na de rit: feedback en gevoel in het eindscherm ---------- */
async function afterRide(r) {
  const box = $('doneFb');
  if (!r) { box.hidden = true; return; }
  await loadSums();
  const s = sums[r.id], fb = s ? feedback(s) : [];
  box.hidden = false;
  box.innerHTML = (fb.length ? '<ul class="fblist">' + fbHtml(fb.filter(x => x.k !== 'info' || /eerste keer|vorige keer|doelvermogen/i.test(x.t)), 4) + '</ul>' : '') +
    '<p class="meta">Hoe voelde het?</p><div class="chips feel" id="doneFeel"></div><a class="linkbtn" id="doneHist" href="#rit/' + encodeURIComponent(r.id) + '">Bekijk in je geschiedenis</a>';
  feelUi($('doneFeel'), r.feel || 0, v => patch(r.id, {feel: v}));
  $('doneHist').onclick = () => { $('donedlg').close(); };
}

RR.on('view', ({v, arg}) => {
  if (v === 'history') loadSums().then(render);
  if (v === 'rit') openRide(arg);
});
RR.onBoot(loadSums);
RR.hist = {save, patch, del, reload, list: () => list(), feedback, ghost, prevCurve, bestFor, lastWorkout, rideAgain, afterRide, unpack, analyse, routeSig: RR.routeSig};
})();
