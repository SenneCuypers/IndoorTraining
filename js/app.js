/* Rollenroutes – routes, kaart, hoogteprofiel, gedeelde routes, instellingen */
(() => {
const RR = window.RR, $ = id => document.getElementById(id);
const {esc, km, pct, BANDS, band} = RR;

/* ---------- instellingen ---------- */
const SKEY = 'rollenroutes.settings.v1';
const LIM = {rider: [30, 200], bike: [4, 30], difficulty: [0, 100], ftp: [80, 600]};
RR.settings = Object.assign({rider: 75, bike: 9, ftp: 250, difficulty: 50, proto: 'auto'},
  (() => { try { return JSON.parse(localStorage.getItem(SKEY) || '{}'); } catch (e) { return {}; } })());
RR.saveSettings = () => { try { localStorage.setItem(SKEY, JSON.stringify(RR.settings)); } catch (e) {} RR.emit('settings', RR.settings); };
RR.setSetting = (k, v) => {
  if (LIM[k]) { v = parseFloat(v); if (!isFinite(v)) return; v = Math.max(LIM[k][0], Math.min(LIM[k][1], v)); }
  RR.settings[k] = v; RR.saveSettings();
};
for (const k of ['rider', 'bike', 'ftp', 'difficulty', 'proto']) {
  const el = $('set-' + k);
  el.value = RR.settings[k];
  el.addEventListener('change', () => { RR.setSetting(k, el.value); el.value = RR.settings[k]; if (k === 'rider' || k === 'bike') RR.trainer.sendUser(); });
}
RR.on('settings', s => { $('set-difficulty').value = s.difficulty; });
const setdlg = $('setdlg');
$('setBtn').onclick = () => setdlg.showModal();
$('setClose').onclick = () => setdlg.close();
setdlg.addEventListener('click', ev => { if (ev.target === setdlg) setdlg.close(); });

$('legend').innerHTML = BANDS.map(b => `<span><i style="background:${b.c}"></i>${b.l}</span>`).join('');

/* ---------- routes bewaren ---------- */
let routes = [], cur = null, R = null, sel = null, undo = [];
const KEY = 'rollenroutes.v1';
function save() {
  try { localStorage.setItem(KEY, JSON.stringify(routes.map(r => ({id: r.id, name: r.name, pts: r.pts, src: r.src, srcTime: r.srcTime})))); }
  catch (e) { toast('Opslaan in de browser mislukt (te weinig ruimte?). Download je routes als GPX.'); }
}
function load() {
  try {
    const s = JSON.parse(localStorage.getItem(KEY) || '[]');
    if (Array.isArray(s)) routes = s.filter(r => r && Array.isArray(r.pts) && r.pts.length > 1);
  } catch (e) { routes = []; }
}
let toastT;
function toast(msg) {
  const t = $('toast'); t.textContent = msg; t.hidden = false;
  clearTimeout(toastT); toastT = setTimeout(() => { t.hidden = true; }, 5000);
}
RR.toast = toast;

/* ---------- kaart ---------- */
const map = L.map('map', {zoomControl: false});
L.control.zoom({position: 'bottomright'}).addTo(map);
/* op een breed scherm ligt de routekaart links over de kaart: daar rekening mee houden */
const fitOpts = () => innerWidth > 800 && !document.body.classList.contains('riding') ? {paddingTopLeft: [Math.min(400, $('routeCard').offsetWidth + 50), 40], paddingBottomRight: [40, 40]} : {padding: [30, 30]};
const tiles = {
  'Donker': L.tileLayer('https://{s}.basemaps.cartocdn.com/dark_all/{z}/{x}/{y}{r}.png', {maxZoom: 19, attribution: '&copy; OpenStreetMap, &copy; CARTO'}),
  'Licht': L.tileLayer('https://{s}.basemaps.cartocdn.com/rastertiles/voyager/{z}/{x}/{y}{r}.png', {maxZoom: 19, attribution: '&copy; OpenStreetMap, &copy; CARTO'}),
  'Satelliet': L.tileLayer('https://server.arcgisonline.com/ArcGIS/rest/services/World_Imagery/MapServer/tile/{z}/{y}/{x}', {maxZoom: 19, attribution: 'Esri, Maxar'}),
  'Hoogtelijnen': L.tileLayer('https://{s}.tile.opentopomap.org/{z}/{x}/{y}.png', {maxZoom: 17, attribution: '&copy; OpenStreetMap, SRTM, &copy; OpenTopoMap'})
};
tiles['Donker'].addTo(map);
L.control.layers(tiles, null, {position: 'topright'}).addTo(map);
L.control.scale({imperial: false}).addTo(map);
map.setView([50.85, 3.6], 11);
const routeLayer = L.layerGroup().addTo(map), selLayer = L.layerGroup().addTo(map);
const dot = (c, r) => L.circleMarker([0, 0], {radius: r, color: '#fff', weight: 3, fillColor: c, fillOpacity: 1});
const hover = dot('#0f1215', 7), mStart = dot('#2fd164', 7), mEnd = dot('#ff4d3d', 7);
const rider = L.circleMarker([0, 0], {radius: 10, color: '#fff', weight: 4, fillColor: '#ff5a1f', fillOpacity: 1});

function drawMap(fit) {
  routeLayer.clearLayers();
  if (!cur) return;
  const p = cur.pts, A = R;
  L.polyline(p.map(q => [q[0], q[1]]), {color: '#000', weight: 10, opacity: .55}).addTo(routeLayer);
  let s = 0, bnd = band(A.g[0]);
  for (let i = 1; i <= A.n; i++) {
    const bi = i < A.n ? band(A.g[i]) : -1;
    if (bi !== bnd) {
      L.polyline(p.slice(s, Math.min(i + 1, A.n)).map(q => [q[0], q[1]]), {color: BANDS[bnd].c, weight: 5, opacity: 1}).addTo(routeLayer);
      s = i; bnd = bi;
    }
  }
  const loop = RR.hav(p[0], p[p.length - 1]) < 50;
  mEnd.setLatLng(p[p.length - 1]).addTo(routeLayer).bindTooltip(loop ? 'Start en finish' : 'Finish');
  if (!loop) mStart.setLatLng(p[0]).addTo(routeLayer).bindTooltip('Start');
  if (fit) map.fitBounds(L.latLngBounds(p.map(q => [q[0], q[1]])), fitOpts());
}
function drawSelMap() {
  selLayer.clearLayers();
  if (!sel || !cur) return;
  const i0 = RR.idxAt(R, sel[0]), i1 = RR.idxAt(R, sel[1]);
  const ll = cur.pts.slice(i0, i1 + 1).map(q => [q[0], q[1]]);
  L.polyline(ll, {color: '#000', weight: 13, opacity: .7}).addTo(selLayer);
  L.polyline(ll, {color: '#fff', weight: 4, dashArray: '10 7'}).addTo(selLayer);
}

/* ---------- hoogteprofiel ---------- */
const fig = $('fig'), cv = $('cv'), tip = $('tip'), probe = $('probe');
let hoverM = null, view = null, riderM = null;
const PAD = {l: 46, r: 12, t: 30, b: 22};
let climbs = [];
const col = v => { probe.style.color = `var(${v})`; return getComputedStyle(probe).color; };

function scales() {
  const W = fig.clientWidth, H = fig.clientHeight;
  const a = view ? Math.max(0, view[0]) : 0, b = view ? Math.min(R.len, view[1]) : R.len;
  const i0 = Math.max(0, RR.idxAt(R, a) - 1), i1 = RR.idxAt(R, b);
  let top = -1e9, low = 1e9;
  for (let i = i0; i <= i1; i++) { if (R.e[i] > top) top = R.e[i]; if (R.e[i] < low) low = R.e[i]; }
  const span = Math.max(40, top - low);
  const lo = Math.floor((low - span * .08) / 10) * 10, hi = Math.ceil((top + span * .15) / 10) * 10;
  const w = W - PAD.l - PAD.r, len = Math.max(1, b - a);
  return {W, H, a, b, lo, hi,
    x: m => PAD.l + (m - a) / len * w,
    y: h => PAD.t + (1 - (h - lo) / (hi - lo)) * (H - PAD.t - PAD.b),
    m: px => a + (px - PAD.l) / w * len};
}
function drawProfile() {
  const dpr = devicePixelRatio || 1, W = fig.clientWidth, H = fig.clientHeight;
  cv.width = W * dpr; cv.height = H * dpr;
  const c = cv.getContext('2d'); c.setTransform(dpr, 0, 0, dpr, 0, 0); c.clearRect(0, 0, W, H);
  if (!cur || W < 60) return;
  const S = scales(), ink = col('--ink'), mute = col('--mute'), line = col('--line'), panel = col('--panel');
  c.font = '12px Inter, system-ui, sans-serif';
  const NUM = '600 13px "Barlow Semi Condensed", system-ui, sans-serif'; c.fillStyle = mute; c.strokeStyle = line; c.lineWidth = 1;
  const stepH = [10, 20, 50, 100, 200, 250, 500].find(v => (S.hi - S.lo) / v <= 4) || 1000;
  c.textAlign = 'right'; c.textBaseline = 'middle';
  for (let h = Math.ceil(S.lo / stepH) * stepH; h <= S.hi; h += stepH) {
    const y = Math.round(S.y(h)) + .5;
    c.beginPath(); c.moveTo(PAD.l, y); c.lineTo(W - PAD.r, y); c.stroke();
    c.fillText(h + ' m', PAD.l - 6, y);
  }
  const lenKm = (S.b - S.a) / 1000, maxT = Math.max(2, Math.floor((W - PAD.l) / 70));
  const stepK = [0.5, 1, 2, 5, 10, 20, 25, 50, 100].find(v => lenKm / v <= maxT) || 200;
  c.textAlign = 'center'; c.textBaseline = 'top';
  for (let k = Math.ceil(S.a / 1000 / stepK) * stepK; k <= S.b / 1000 + 1e-9; k += stepK)
    c.fillText(+k.toFixed(1) + (k === 0 ? '' : ' km'), S.x(k * 1000), H - PAD.b + 5);
  const base = S.y(S.lo);
  for (let px = PAD.l; px < W - PAD.r; px++) {
    const i = RR.idxAt(R, S.m(px + .5));
    c.fillStyle = BANDS[band(R.g[i])].c;
    const y = S.y(R.e[i]); c.fillRect(px, y, 1.05, base - y);
  }
  c.beginPath(); c.strokeStyle = ink; c.lineWidth = 1.5;
  for (let px = PAD.l; px <= W - PAD.r; px++) {
    const y = S.y(R.e[RR.idxAt(R, S.m(px))]);
    px === PAD.l ? c.moveTo(px, y) : c.lineTo(px, y);
  }
  c.stroke();
  // beklimmingen: haakje + label boven het profiel
  function drawClimbs() {
  c.textBaseline = 'middle';
  for (const k of climbs) {
    if (k.b < S.a || k.a > S.b) continue;
    const x0 = Math.max(PAD.l, S.x(k.a)), x1 = Math.min(W - PAD.r, S.x(k.b)), yt = S.y(k.top) - 8;
    c.strokeStyle = 'rgba(255,255,255,.35)'; c.lineWidth = 1;
    c.beginPath(); c.moveTo(x0, yt + 4); c.lineTo(x0, yt); c.lineTo(x1, yt); c.lineTo(x1, yt + 4); c.stroke();
    const lbl = (x1 - x0 > 70 ? 'K' + k.nr + ' · ' : '') + pct(k.avg);
    c.font = NUM; const tw = c.measureText(lbl).width + 12, cx = Math.max(PAD.l + tw / 2, Math.min(W - PAD.r - tw / 2, (x0 + x1) / 2));
    const ty = Math.max(10, yt - 11);
    c.fillStyle = BANDS[band(k.avg)].c; c.beginPath();
    if (c.roundRect) c.roundRect(cx - tw / 2, ty - 9, tw, 18, 6); else c.rect(cx - tw / 2, ty - 9, tw, 18);
    c.fill(); c.fillStyle = '#fff'; c.textAlign = 'center'; c.fillText(lbl, cx, ty + 1);
  }
  }
  const shade = (x0, x1) => { c.globalAlpha = .6; c.fillStyle = panel; c.fillRect(x0, PAD.t - 6, x1 - x0, base - PAD.t + 6); c.globalAlpha = 1; };
  if (sel && riderM == null) {
    const x0 = S.x(sel[0]), x1 = S.x(sel[1]);
    shade(PAD.l, x0); shade(x1, W - PAD.r);
    c.fillStyle = '#fff'; c.fillRect(x0 - 1, PAD.t - 8, 2, base - PAD.t + 8); c.fillRect(x1 - 1, PAD.t - 8, 2, base - PAD.t + 8);
  }
  drawClimbs();
  if (riderM != null) {
    const x = Math.max(PAD.l, Math.min(W - PAD.r, S.x(riderM)));
    shade(PAD.l, x);
    const y = S.y(RR.posAt(R, cur.pts, riderM).ele);
    c.strokeStyle = '#ff5a1f'; c.lineWidth = 2; c.beginPath(); c.moveTo(x, PAD.t - 8); c.lineTo(x, base); c.stroke();
    c.fillStyle = '#ff5a1f'; c.strokeStyle = '#fff'; c.lineWidth = 3;
    c.beginPath(); c.arc(x, y, 7, 0, 7); c.stroke(); c.fill();
  }
  if (hoverM != null && riderM == null) {
    const x = S.x(hoverM), i = RR.idxAt(R, hoverM);
    c.strokeStyle = ink; c.lineWidth = 1; c.beginPath(); c.moveTo(x + .5, PAD.t - 6); c.lineTo(x + .5, base); c.stroke();
    c.fillStyle = '#0f1215'; c.lineWidth = 2; c.beginPath(); c.arc(x, S.y(R.e[i]), 5, 0, 7); c.fill(); c.stroke();
  }
}
const profRO = new ResizeObserver(() => drawProfile()); profRO.observe(fig);
const themeMO = new MutationObserver(() => drawProfile());
themeMO.observe(document.documentElement, {attributes: true, attributeFilter: ['data-theme']});
matchMedia('(prefers-color-scheme: dark)').addEventListener?.('change', () => drawProfile());

let drag = null;
const riding = () => document.body.classList.contains('riding');
function mAt(ev) { const r = fig.getBoundingClientRect(), S = scales(); return Math.max(S.a, Math.min(S.b, S.m(ev.clientX - r.left))); }
fig.addEventListener('pointerdown', ev => {
  if (!cur || riding()) return;
  fig.setPointerCapture(ev.pointerId);
  drag = {m0: mAt(ev), x0: ev.clientX, moved: false};
});
fig.addEventListener('pointermove', ev => {
  if (!cur || riding()) return;
  const m = mAt(ev); hoverM = m;
  if (drag && Math.abs(ev.clientX - drag.x0) > 4) { drag.moved = true; sel = [Math.min(drag.m0, m), Math.max(drag.m0, m)]; showSel(); }
  const i = RR.idxAt(R, m), r = fig.getBoundingClientRect(), S = scales();
  tip.hidden = false;
  tip.textContent = `${km(m)} · ${Math.round(R.e[i])} m · ${pct(R.g[i])}`;
  tip.style.left = Math.min(r.width - tip.offsetWidth - 4, Math.max(4, S.x(m) - tip.offsetWidth / 2)) + 'px';
  hover.setLatLng(cur.pts[i]).addTo(map);
  drawProfile();
});
const endDrag = () => { if (drag && !drag.moved) { sel = null; showSel(); } drag = null; };
fig.addEventListener('pointerup', endDrag);
fig.addEventListener('pointercancel', () => { drag = null; });
fig.addEventListener('pointerleave', () => { hoverM = null; tip.hidden = true; hover.remove(); if (cur) drawProfile(); });

/* ---------- selectie, inkorten, knippen ---------- */
function showSel() {
  const has = !!(sel && sel[1] - sel[0] > 20);
  $('keep').disabled = $('cut').disabled = !has;
  if (has) {
    const s = RR.segStats(R, RR.idxAt(R, sel[0]), RR.idxAt(R, sel[1]));
    $('selinfo').innerHTML = `<b>${km(sel[0])} – ${km(sel[1])}</b> · ${km(s.len)} · <b>+${Math.round(s.up)} m</b> · gem. ${pct(s.avg)} · max ${pct(s.mx)}`;
  } else $('selinfo').textContent = cur ? 'Sleep in het profiel om een stuk te kiezen, of tik op een beklimming.' : '';
  drawSelMap(); drawProfile();
}
function renderStats() {
  if (!cur) { $('stats').innerHTML = ''; $('climbs').innerHTML = ''; return; }
  const s = RR.segStats(R, 0, R.n - 1);
  const items = [[km(s.len), 'afstand'], [Math.round(s.up) + ' m', 'stijging'], [pct(s.mx), 'steilste'], [Math.round(s.top) + ' m', 'hoogste']];
  $('stats').innerHTML = items.map(([v, l]) => `<div class="chip"><b>${esc(v)}</b><small>${esc(l)}</small></div>`).join('');
  $('climbsH').textContent = climbs.length ? `Beklimmingen (${climbs.length})` : 'Beklimmingen';
  $('climbs').innerHTML = climbs.map((k, i) => `<li data-c="${i}"><span class="cn" style="background:${BANDS[band(k.avg)].c}">${k.nr}</span>` +
    `<span class="cm">km ${RR.n1(k.a / 1000)} · <b>${km(k.len)}</b> · +${Math.round(k.gain)} m</span><span class="cg">${pct(k.avg)}</span></li>`).join('')
    || '<li class="none">Geen beklimmingen van betekenis: een vlakke route.</li>';
}
function renderList() {
  $('list').innerHTML = routes.map(r => {
    const A = info(r), sp = A.spark;
    return `<li data-id="${esc(r.id)}" class="card${cur && r.id === cur.id ? ' on' : ''}"><span class="nm">${esc(r.name)}</span>` +
      `<button class="del" data-del="${esc(r.id)}" aria-label="Verwijder ${esc(r.name)}" title="Verwijderen">✕</button>` +
      `<svg class="spark" viewBox="0 0 200 30" preserveAspectRatio="none"><path d="${sp.area}" fill="rgba(255,90,31,.18)"/><path d="${sp.line}" fill="none" stroke="#ff7d4a" stroke-width="1.6" vector-effect="non-scaling-stroke"/></svg>` +
      `<span class="meta"><span><b>${km(A.len)}</b></span><span><b>${Math.round(A.up)}</b> hm</span>${A.nc ? `<span><b>${A.nc}</b> ${A.nc === 1 ? 'klim' : 'klimmen'}</span>` : ''}</span></li>`;
  }).join('') || '<li class="empty">Nog geen routes. Tik op "+ GPX" om er een te openen.</li>';
  renderShared();
}
/* samenvatting per route (onthouden zolang de punten niet veranderen) */
const infoCache = new WeakMap();
function info(r) {
  let o = infoCache.get(r.pts);
  if (!o) {
    const A = RR.analyse(r.pts);
    o = {len: A.len, up: RR.segStats(A, 0, A.n - 1).up, nc: RR.climbs(A).length, spark: RR.spark(A, 200, 30)};
    infoCache.set(r.pts, o);
  }
  return o;
}
function select(id, fit = true) {
  cur = routes.find(r => r.id === id) || null;
  R = cur ? RR.analyse(cur.pts) : null;
  if (cur) cur.len = R.len;
  climbs = R ? RR.climbs(R) : [];
  sel = null; undo = []; view = null; $('undo').disabled = true;
  $('name').value = cur ? cur.name : '';
  $('name').disabled = $('dl').disabled = !cur;
  try { localStorage.setItem(KEY + '.cur', cur ? cur.id : ''); } catch (e) {}
  renderList(); renderStats(); drawMap(fit); showSel();
  RR.emit('route', cur);
}
function edit(newPts) {
  if (newPts.length < 2) return;
  undo.push(cur.pts); $('undo').disabled = false;
  cur.pts = newPts; R = RR.analyse(cur.pts); cur.len = R.len; sel = null; climbs = RR.climbs(R);
  save(); renderList(); renderStats(); drawMap(true); showSel();
}
$('keep').onclick = () => { const i0 = RR.idxAt(R, sel[0]), i1 = RR.idxAt(R, sel[1]); edit(cur.pts.slice(i0, i1 + 1)); };
$('cut').onclick = () => { const i0 = RR.idxAt(R, sel[0]), i1 = RR.idxAt(R, sel[1]); edit(cur.pts.slice(0, i0).concat(cur.pts.slice(i1 + 1))); };
$('undo').onclick = () => {
  if (!undo.length) return;
  cur.pts = undo.pop(); R = RR.analyse(cur.pts); cur.len = R.len; sel = null; climbs = RR.climbs(R);
  $('undo').disabled = !undo.length; save(); renderList(); renderStats(); drawMap(true); showSel();
};
$('climbs').addEventListener('click', ev => {
  const li = ev.target.closest('li[data-c]'); if (!li || riding()) return;
  const k = climbs[+li.dataset.c]; if (!k) return;
  sel = [k.a, k.b]; showSel();
  const i0 = RR.idxAt(R, k.a), i1 = RR.idxAt(R, k.b);
  map.fitBounds(L.latLngBounds(cur.pts.slice(i0, i1 + 1).map(q => [q[0], q[1]])), Object.assign(fitOpts(), {maxZoom: 15}));
});
$('name').addEventListener('input', () => { if (!cur) return; cur.name = $('name').value.trim() || 'Naamloze route'; save(); renderList(); });
$('list').addEventListener('click', ev => {
  const del = ev.target.closest('[data-del]');
  if (del) {
    if (del.dataset.sure !== '1') { del.dataset.sure = '1'; del.textContent = 'Zeker?'; return; }
    const id = del.dataset.del, wasCur = cur && cur.id === id;
    routes = routes.filter(x => x.id !== id); save();
    if (wasCur) select(routes[0] && routes[0].id); else renderList();
    return;
  }
  const li = ev.target.closest('li[data-id]');
  if (li && !riding()) select(li.dataset.id);
});
$('dl').onclick = () => { if (cur) RR.saveFile(RR.safeName(cur.name) + '.gpx', RR.toGPX(cur), 'application/gpx+xml'); };

/* ---------- GPX laden ---------- */
async function addFiles(files, src) {
  let last = null; const errs = [];
  for (const f of files) {
    try {
      const r = RR.parseGPX(await f.text(), f.name);
      if (src) r.src = src;
      r.len = RR.analyse(r.pts).len;
      routes.push(r); last = r.id;
    } catch (e) { errs.push(f.name + ': ' + e.message); }
  }
  save();
  if (last) select(last);
  if (errs.length) toast('Niet geladen: ' + errs.join('; '));
}
$('file').addEventListener('change', ev => { addFiles([...ev.target.files]); ev.target.value = ''; });
let dragDepth = 0;
addEventListener('dragenter', ev => { if (!ev.dataTransfer || ![...ev.dataTransfer.types].includes('Files')) return; ev.preventDefault(); dragDepth++; $('drop').hidden = false; });
addEventListener('dragleave', () => { if (--dragDepth <= 0) { dragDepth = 0; $('drop').hidden = true; } });
addEventListener('dragover', ev => ev.preventDefault());
addEventListener('drop', ev => {
  ev.preventDefault(); dragDepth = 0; $('drop').hidden = true;
  const fs = [...(ev.dataTransfer ? ev.dataTransfer.files : [])].filter(f => /\.gpx$/i.test(f.name));
  if (fs.length && !riding()) addFiles(fs);
});

/* ---------- gedeelde routes ----------
 * Bron 1: een Google Drive-map (instellen in config.js: driveFolder + googleApiKey).
 *         De map moet gedeeld zijn als "Iedereen met de link kan bekijken".
 * Bron 2: de map routes/ naast deze pagina (routes/index.json, of op GitHub Pages automatisch alle .gpx). */
const CFG = RR.config || {};
const folderId = (() => {
  const v = String(CFG.driveFolder || '').trim();
  const m = v.match(/folders\/([\w-]{10,})/) || v.match(/[?&]id=([\w-]{10,})/);
  return m ? m[1] : (/^[\w-]{10,}$/.test(v) ? v : '');
})();
const driveOn = !!(folderId && CFG.googleApiKey);
const DRIVE = 'https://www.googleapis.com/drive/v3/files';
const gpxName = n => String(n).replace(/\.gpx$/i, '').replace(/[-_]+/g, ' ').trim();
let shared = [];

async function listDrive() {
  const out = []; let page = '';
  do {
    const q = encodeURIComponent(`'${folderId}' in parents and trashed = false`);
    const url = `${DRIVE}?q=${q}&fields=nextPageToken,files(id,name,modifiedTime,mimeType)&orderBy=name&pageSize=200` +
      `&supportsAllDrives=true&includeItemsFromAllDrives=true&key=${encodeURIComponent(CFG.googleApiKey)}` + (page ? '&pageToken=' + encodeURIComponent(page) : '');
    const r = await fetch(url, {cache: 'no-store'});
    if (!r.ok) {
      let msg = 'fout ' + r.status;
      try { const j = await r.json(); if (j.error && j.error.message) msg = j.error.message; } catch (e) {}
      throw new Error(msg);
    }
    const j = await r.json();
    for (const f of j.files || []) {
      if (!/\.gpx$/i.test(f.name)) continue;
      out.push({key: 'drive:' + f.id, name: gpxName(f.name), time: f.modifiedTime || '', from: 'Drive',
        url: `${DRIVE}/${encodeURIComponent(f.id)}?alt=media&supportsAllDrives=true&key=${encodeURIComponent(CFG.googleApiKey)}`, file: f.name});
    }
    page = j.nextPageToken || '';
  } while (page);
  return out;
}
async function listRepo() {
  let list = null;
  try {
    const r = await fetch('routes/index.json', {cache: 'no-store'});
    if (r.ok) {
      const j = await r.json();
      if (Array.isArray(j)) list = j.map(x => typeof x === 'string' ? {file: x} : x).filter(x => x && typeof x.file === 'string' && /\.gpx$/i.test(x.file));
    }
  } catch (e) {}
  if ((!list || !list.length) && location.hostname.endsWith('.github.io')) {
    try {
      const owner = location.hostname.split('.')[0];
      const repo = location.pathname.split('/').filter(Boolean)[0] || location.hostname;
      const r = await fetch(`https://api.github.com/repos/${owner}/${repo}/contents/routes`, {cache: 'no-store'});
      if (r.ok) list = (await r.json()).filter(x => x.type === 'file' && /\.gpx$/i.test(x.name)).map(x => ({file: x.name}));
    } catch (e) {}
  }
  return (list || []).map(x => ({key: x.file, name: String(x.name || gpxName(x.file)), time: '', from: 'GitHub', url: 'routes/' + encodeURIComponent(x.file), file: x.file}));
}
async function loadShared(manual) {
  const note = $('sharedNote');
  if (!/^https?:$/.test(location.protocol)) {
    note.textContent = 'Gedeelde routes verschijnen zodra de app online staat (bijvoorbeeld op GitHub Pages).';
    renderShared(); return;
  }
  note.textContent = 'Laden…';
  const errs = [];
  let drive = [], repo = [];
  if (driveOn) { try { drive = await listDrive(); } catch (e) { errs.push('Google Drive: ' + e.message); } }
  try { repo = await listRepo(); } catch (e) {}
  shared = drive.concat(repo);
  const both = drive.length && repo.length;
  shared.forEach(s => { s.tag = both ? s.from : ''; });
  note.textContent = errs.length ? 'Kon de gedeelde map niet lezen. ' + errs.join(' ')
    : shared.length ? 'Tik op een route om ze over te nemen in je eigen lijst.'
    : driveOn ? 'De gedeelde Google Drive-map bevat nog geen GPX-bestanden.'
    : 'Nog geen gedeelde map ingesteld. Zie de handleiding: Google Drive koppelen.';
  if (manual && shared.length) toast(shared.length + ' gedeelde route(s) gevonden.');
  renderShared();
}
function renderShared() {
  $('shared').innerHTML = shared.map((s, i) => {
    const have = routes.find(r => r.src === s.key);
    const newer = have && s.time && have.srcTime && s.time > have.srcTime;
    const lbl = newer ? 'nieuwe versie' : have ? 'in mijn lijst' : 'overnemen';
    return `<li data-sh="${i}" class="card${have && !newer ? ' have' : ''}${newer ? ' newer' : ''}"><span class="nm">${esc(s.name)}</span><small class="tag">${s.tag ? esc(s.tag) + ' · ' : ''}${lbl}</small></li>`;
  }).join('');
}
$('shared').addEventListener('click', async ev => {
  const li = ev.target.closest('li[data-sh]'); if (!li || riding()) return;
  const s = shared[+li.dataset.sh]; if (!s) return;
  const have = routes.find(r => r.src === s.key);
  const newer = have && s.time && have.srcTime && s.time > have.srcTime;
  if (have && !newer) { select(have.id); return; }
  li.querySelector('small').textContent = 'laden…';
  try {
    const r = await fetch(s.url, {cache: 'no-store'});
    if (!r.ok) throw new Error(r.status === 403 || r.status === 404 ? 'geen toegang (staat de map op "Iedereen met de link"?)' : 'fout ' + r.status);
    const parsed = RR.parseGPX(await r.text(), s.file);
    if (newer) {                       // bijgewerkte versie: route vervangen, naam behouden
      have.pts = parsed.pts; have.srcTime = s.time; have.len = RR.analyse(have.pts).len;
      save(); select(have.id); toast('Route bijgewerkt naar de nieuwste versie.');
      return;
    }
    parsed.src = s.key; parsed.srcTime = s.time; parsed.name = s.name || parsed.name;
    parsed.len = RR.analyse(parsed.pts).len;
    routes.push(parsed); save(); select(parsed.id);
  } catch (e) { toast('Kon ' + s.name + ' niet laden: ' + e.message); renderShared(); }
});
$('sharedRefresh').onclick = () => loadShared(true);
if (driveOn) { $('driveLink').href = 'https://drive.google.com/drive/folders/' + encodeURIComponent(folderId); $('driveLink').hidden = false; }

/* ---------- trainer-venster ---------- */
const tdlg = $('tdlg');
RR.openTrainer = () => { renderTrainer(); if (!tdlg.open) tdlg.showModal(); };
$('tbtn').onclick = RR.openTrainer;
$('tclose').onclick = () => tdlg.close();
tdlg.addEventListener('click', ev => { if (ev.target === tdlg) tdlg.close(); });
$('tconnect').onclick = async () => {
  $('terr').textContent = '';
  try { await RR.trainer.connect(); }
  catch (e) { if (e && e.name !== 'NotFoundError') $('terr').textContent = e.message || String(e); }
  renderTrainer();
};
$('tsim').onclick = () => { $('terr').textContent = ''; RR.trainer.startSim(); };
$('tdisc').onclick = () => RR.trainer.disconnect();
$('hrconnect').onclick = async () => {
  $('terr').textContent = '';
  if (RR.trainer.st.hrDev) { RR.trainer.disconnectHR(); return; }
  try { await RR.trainer.connectHR(); }
  catch (e) { if (e && e.name !== 'NotFoundError') $('terr').textContent = e.message || String(e); }
};
const PROTO = {ftms: 'FTMS', fec: 'Tacx FE-C', sim: 'simulator'};
function renderTrainer() {
  const st = RR.trainer.st, ok = st.status === 'ready';
  const label = {idle: 'Trainer verbinden', connecting: 'Verbinden…', ready: st.name, lost: 'Verbinding kwijt…'}[st.status] || 'Trainer';
  $('tlabel').textContent = label;
  $('tbtn').dataset.s = st.status; $('tdot').dataset.s = st.status;
  $('tstate').textContent = ok ? `Verbonden met ${st.name} (${PROTO[st.proto] || st.proto}).`
    : st.status === 'connecting' ? 'Bezig met verbinden…'
    : st.status === 'lost' ? `Verbinding met ${st.name} verloren, opnieuw proberen…`
    : 'Niet verbonden.';
  if (st.error) $('terr').textContent = st.error;
  $('tdisc').hidden = st.status === 'idle';
  $('hrconnect').textContent = st.hrDev ? `Hartslagband loskoppelen (${st.hrName})` : 'Hartslagband verbinden';
  $('nobt').hidden = !!navigator.bluetooth;
  $('tlive').textContent = ok ? `${Math.round(RR.trainer.power())} W · ${RR.trainer.cadence() != null ? Math.round(RR.trainer.cadence()) + ' rpm' : '– rpm'}${RR.trainer.hr() ? ' · ' + RR.trainer.hr() + ' bpm' : ''}` : '';
}
RR.on('trainer', renderTrainer);
let liveT = 0;
RR.on('data', () => { const n = performance.now(); if (n - liveT > 500 && tdlg.open) { liveT = n; renderTrainer(); } });

/* ---------- gedeeld met ride.js ---------- */
RR.app = {
  map, rider,
  get cur() { return cur; }, get R() { return R; }, get climbs() { return climbs; },
  drawProfile,
  setView: v => { view = v; drawProfile(); },
  setRider: m => { riderM = m; if (m == null) { rider.remove(); } drawProfile(); },
  clearSel: () => { sel = null; hoverM = null; tip.hidden = true; hover.remove(); showSel(); },
  refit: () => { if (cur) map.fitBounds(L.latLngBounds(cur.pts.map(q => [q[0], q[1]])), fitOpts()); }
};

/* ---------- start ---------- */
load();
if (!routes.length) { const d = RR.demo(); d.len = RR.analyse(d.pts).len; routes.push(d); }
let startId = null; try { startId = localStorage.getItem(KEY + '.cur'); } catch (e) {}
select(routes.some(r => r.id === startId) ? startId : routes[0].id);
renderTrainer();
loadShared(false);
})();
