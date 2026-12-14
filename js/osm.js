/* Velo – OpenStreetMap langs de route.
 *
 * Eén keer per route haalt de app via Overpass de wegen, sporen, water, bos, grondgebruik en gebouwen
 * in een smalle strook rond de route op. Dat wordt lokaal bewaard (IndexedDB, 'kv' → 'osm:<sig>').
 * Daarna koppelt match() de route om de 10 m aan de dichtstbijzijnde weg: wegdek (asfalt, kasseien,
 * grind, …), breedte, markering en straatnaam. Dat gebruikt de routestudio (strook onder het profiel),
 * de coach ("kasseistrook"), de trainer (rolweerstand) en de 3D-wereld.
 *
 * Alles is beeld en gevoel: afstand en helling blijven uit de GPX komen.
 */
(() => {
const RR = window.RR;
const API = 'https://overpass-api.de/api/interpreter';
const VER = 1;
const STEP = 10;                 // m tussen koppelpunten
const CHUNK = 8000;              // m route per Overpass-vraag
const COV = 40;                  // m tussen punten van de opgevraagde strook

/* ---------- soorten wegdek ---------- */
const KINDS = {
  asphalt: {l: 'Asfalt', c: '#6b7682', crr: 0.004},
  cycle: {l: 'Fietspad', c: '#c8553f', crr: 0.004},
  concrete: {l: 'Beton', c: '#b9bbb2', crr: 0.0045},
  plates: {l: 'Betonplaten', c: '#dcdccf', crr: 0.0055},
  paving: {l: 'Klinkers', c: '#b98a58', crr: 0.006},
  sett: {l: 'Kasseien', c: '#f0a630', crr: 0.009},
  gravel: {l: 'Grind', c: '#e2cf8e', crr: 0.008},
  dirt: {l: 'Onverhard', c: '#8d6a40', crr: 0.010},
  unknown: {l: 'Onbekend', c: '#38423e', crr: 0.004}
};
const ROUGH = new Set(['sett', 'gravel', 'dirt']);
const SURF = {
  sett: 'sett', cobblestone: 'sett', 'cobblestone:flattened': 'sett', unhewn_cobblestone: 'sett', stone: 'sett',
  paving_stones: 'paving', 'paving_stones:30': 'paving', bricks: 'paving', brick: 'paving', wood: 'paving', clay: 'paving',
  concrete: 'concrete', 'concrete:plates': 'plates', 'concrete:lanes': 'plates',
  gravel: 'gravel', fine_gravel: 'gravel', compacted: 'gravel', pebblestone: 'gravel', rock: 'gravel',
  dirt: 'dirt', ground: 'dirt', earth: 'dirt', grass: 'dirt', mud: 'dirt', sand: 'dirt', unpaved: 'dirt', woodchips: 'dirt', grass_paver: 'dirt',
  asphalt: 'asphalt', paved: 'asphalt', chipseal: 'asphalt', metal: 'asphalt', tartan: 'asphalt'
};
const W0 = {motorway: 9, trunk: 8, primary: 7, secondary: 6.2, tertiary: 5.5, unclassified: 4.6, residential: 4.8, living_street: 4,
  service: 3.4, track: 3, cycleway: 2.6, path: 2, footway: 1.8, bridleway: 2.2, pedestrian: 5, road: 4.5, steps: 1.5};

function classify(t) {
  const hw = String(t.highway || '').replace('_link', '');
  const s = String(t.surface || '').split(';')[0].trim();
  let k = SURF[s] || (/cobble|sett/.test(s) ? 'sett' : /gravel/.test(s) ? 'gravel' : null);
  if (!k) {
    if (hw === 'track') k = t.tracktype === 'grade1' ? 'concrete' : t.tracktype === 'grade2' ? 'gravel' : 'dirt';
    else if (hw === 'path' || hw === 'bridleway') k = t.bicycle === 'designated' ? 'cycle' : 'dirt';
    else k = 'asphalt';
  }
  if (k === 'asphalt' && hw === 'cycleway') k = 'cycle';
  let w = parseFloat(String(t.width || '').replace(',', '.'));
  if (!(w >= 1 && w <= 30)) {
    const ln = parseInt(t.lanes, 10);
    w = ln >= 2 ? Math.min(14, ln * 3.1) : W0[hw] || 4.5;
    if (hw === 'cycleway' && t.oneway === 'yes') w = 2;
  }
  const big = /^(motorway|trunk|primary|secondary)$/.test(hw);
  const mk = (k === 'asphalt' || k === 'concrete') && (big || hw === 'tertiary') ? (big ? 2 : 1) : 0;
  return {k, w: Math.round(Math.min(14, Math.max(1.5, w)) * 2) / 2, mk, hw};
}

/* ---------- ophalen ---------- */
const TAGS = ['highway', 'surface', 'tracktype', 'width', 'lanes', 'oneway', 'bicycle', 'name', 'ref', 'service', 'bridge', 'tunnel', 'layer',
  'railway', 'electrified', 'usage', 'waterway', 'natural', 'landuse', 'leisure', 'building', 'building:levels', 'height', 'roof:shape', 'barrier', 'leaf_type'];
function category(t) {
  if (t.highway) return 'hw';
  if (t.railway) return 'rail';
  if (t.waterway) return 'wway';
  if (t.natural === 'water') return 'water';
  if (t.natural === 'wood' || t.landuse === 'forest') return 'wood';
  if (t.natural === 'tree_row' || t.barrier === 'hedge') return 'row';
  if (t.building) return 'bld';
  if (t.landuse || t.natural || t.leisure) return 'land';
  return null;
}
function corridor(pts) {
  const A = RR.analyse(pts), out = [];
  for (let m = 0; m <= A.len; m += COV) { const p = RR.posAt(A, pts, m); out.push([+p.lat.toFixed(5), +p.lon.toFixed(5), m]); }
  const e = pts[pts.length - 1]; out.push([+e[0].toFixed(5), +e[1].toFixed(5), A.len]);
  return out;
}
function query(ll) {
  const L = ll.map(p => p[0] + ',' + p[1]).join(',');
  return '[out:json][timeout:90];(' +
    `way(around:22,${L})[highway];` +
    `way(around:120,${L})[railway~"^(rail|light_rail|tram|narrow_gauge|disused|abandoned|preserved)$"];` +
    `way(around:150,${L})[waterway~"^(river|canal|stream|ditch|drain)$"];` +
    `way(around:150,${L})[natural~"^(water|wood|tree_row|scrub|heath|wetland)$"];` +
    `way(around:150,${L})[landuse~"^(forest|residential|meadow|farmland|orchard|grass|industrial|commercial|cemetery|allotments|vineyard)$"];` +
    `way(around:150,${L})[leisure~"^(park|golf_course|pitch)$"];` +
    `way(around:60,${L})[barrier=hedge];` +
    `way(around:90,${L})[building];` +
    ');out geom qt;';
}
const wait = ms => new Promise(r => setTimeout(r, ms));
async function ask(q, signal) {
  let last = null;
  for (let t = 0; t < 4; t++) {
    try {
      const res = await fetch(API, {method: 'POST', body: 'data=' + encodeURIComponent(q), headers: {'Content-Type': 'application/x-www-form-urlencoded'}, signal});
      if (res.ok) return await res.json();
      last = new Error(res.status === 429 ? 'Overpass is even te druk' : res.status === 504 ? 'Overpass reageert te traag' : 'Overpass gaf fout ' + res.status);
      if (res.status !== 429 && res.status !== 504 && res.status < 500) break;
    } catch (e) { if (e.name === 'AbortError') throw e; last = new Error('Geen verbinding met OpenStreetMap'); }
    if (t < 3) await wait(4000 * (t + 1));
  }
  throw last;
}
function pack(el) {
  const t = {};
  for (const k of TAGS) if (el.tags[k] != null) t[k] = el.tags[k];
  const g = new Int32Array(el.geometry.length * 2);
  el.geometry.forEach((p, i) => { g[i * 2] = Math.round(p.lat * 1e5); g[i * 2 + 1] = Math.round(p.lon * 1e5); });
  return {id: el.id, c: category(el.tags), t, g};
}
/* volledige ophaling: onProgress(f, tekst) met f in 0..1 */
async function fetchFor(pts, onProgress, signal) {
  const cov = corridor(pts), ways = new Map();
  const parts = [];
  for (let i = 0; i < cov.length;) {
    let j = i; while (j < cov.length - 1 && cov[j][2] - cov[i][2] < CHUNK) j++;
    parts.push(cov.slice(i, j + 1)); i = j === i ? j + 1 : j;
    if (j >= cov.length - 1) break;
  }
  for (let p = 0; p < parts.length; p++) {
    onProgress && onProgress(p / parts.length, parts.length > 1 ? `Deel ${p + 1} van ${parts.length}` : '');
    const js = await ask(query(parts[p]), signal);
    for (const el of js.elements || []) if (el.type === 'way' && el.geometry && el.geometry.length > 1 && el.tags && !ways.has(el.id)) {
      const w = pack(el); if (w.c) ways.set(el.id, w);
    }
    if (p < parts.length - 1) await wait(1200);
  }
  const g = new Int32Array(cov.length * 2);
  cov.forEach((p, i) => { g[i * 2] = Math.round(p[0] * 1e5); g[i * 2 + 1] = Math.round(p[1] * 1e5); });
  onProgress && onProgress(1, '');
  return {v: VER, at: Date.now(), cov: g, ways: [...ways.values()]};
}

/* ---------- lokale vlakke projectie ---------- */
function proj(lat0, lon0) {
  const kx = Math.cos(lat0 * Math.PI / 180) * 111320, kz = 110540;
  return {x: lon => (lon - lon0) * kx, z: lat => -(lat - lat0) * kz};
}
/* raster van lijnstukken voor snelle "dichtstbijzijnde" */
function grid(cell) {
  const M = new Map();
  const key = (ix, iz) => ix * 100003 + iz;
  return {
    add(x1, z1, x2, z2, ref, pad) {
      const a = Math.floor((Math.min(x1, x2) - pad) / cell), b = Math.floor((Math.max(x1, x2) + pad) / cell);
      const c = Math.floor((Math.min(z1, z2) - pad) / cell), d = Math.floor((Math.max(z1, z2) + pad) / cell);
      if ((b - a + 1) * (d - c + 1) > 400) return;
      const s = [x1, z1, x2, z2, ref];
      for (let i = a; i <= b; i++) for (let j = c; j <= d; j++) { const k = key(i, j); let l = M.get(k); if (!l) M.set(k, l = []); l.push(s); }
    },
    at(x, z) { return M.get(key(Math.floor(x / cell), Math.floor(z / cell))) || []; }
  };
}
function segDist(px, pz, s) {
  const dx = s[2] - s[0], dz = s[3] - s[1], L2 = dx * dx + dz * dz || 1e-9;
  const f = Math.max(0, Math.min(1, ((px - s[0]) * dx + (pz - s[1]) * dz) / L2));
  const qx = s[0] + f * dx - px, qz = s[1] + f * dz - pz, L = Math.sqrt(L2);
  return {d: Math.hypot(qx, qz), ux: dx / L, uz: dz / L, qx, qz};
}

/* ---------- route koppelen ---------- */
function match(pts, D) {
  const A = RR.analyse(pts), P = proj(pts[0][0], pts[0][1]);
  const hw = [], gH = grid(25), gR = grid(40), gW = grid(40);
  for (const w of D.ways) {
    const g = w.g, n = g.length / 2;
    let into = null, pad = 0, ref = null;
    if (w.c === 'hw') {
      if (w.t.highway === 'steps' || w.t.highway === 'proposed' || w.t.highway === 'construction' || w.t.tunnel === 'yes' && w.t.layer < 0) continue;
      ref = hw.length; hw.push(Object.assign(classify(w.t), {nm: w.t.name || w.t.ref || '', br: w.t.bridge === 'yes'})); into = gH; pad = 16;
    } else if (w.c === 'rail') { into = gR; pad = 70; ref = /^(disused|abandoned)$/.test(w.t.railway) ? 0 : 1; }
    else if (w.c === 'wway' || w.c === 'water') { into = gW; pad = 60; ref = w.c === 'water' || /^(river|canal)$/.test(w.t.waterway) ? 1 : 0; }
    else continue;
    for (let i = 0; i < n - 1; i++) into.add(P.x(g[i * 2 + 1] / 1e5), P.z(g[i * 2] / 1e5), P.x(g[i * 2 + 3] / 1e5), P.z(g[i * 2 + 2] / 1e5), ref, pad);
  }
  const ns = Math.max(2, Math.floor(A.len / STEP) + 1), X = new Float64Array(ns), Z = new Float64Array(ns);
  for (let s = 0; s < ns; s++) { const p = RR.posAt(A, pts, s * STEP); X[s] = P.x(p.lon); Z[s] = P.z(p.lat); }
  const way = new Int32Array(ns).fill(-1), rail = new Float32Array(ns), water = new Float32Array(ns);
  let prev = -1;
  for (let s = 0; s < ns; s++) {
    const a = Math.max(0, s - 1), b = Math.min(ns - 1, s + 1);
    let hx = X[b] - X[a], hz = Z[b] - Z[a]; const hl = Math.hypot(hx, hz) || 1; hx /= hl; hz /= hl;
    let best = -1, bs = 1e9;
    for (const sg of gH.at(X[s], Z[s])) {
      const r = segDist(X[s], Z[s], sg); if (r.d > 15) continue;
      const al = Math.abs(r.ux * hx + r.uz * hz);
      if (al < .55 && r.d > 2.5) continue;
      const sc = r.d + (1 - al) * 18 - (sg[4] === prev ? 4 : 0) - (hw[sg[4]].hw === 'cycleway' ? 0 : 0.5);
      if (sc < bs) { bs = sc; best = sg[4]; }
    }
    way[s] = best; if (best >= 0) prev = best;
    // naast de route: spoor en water (positief = rechts, negatief = links, in meter)
    const side = (gr, maxD, store) => {
      let bd = maxD, v = 0;
      for (const sg of gr.at(X[s], Z[s])) {
        if (!sg[4] && gr === gR) continue;
        const r = segDist(X[s], Z[s], sg); if (r.d >= bd) continue;
        if (gr === gR && Math.abs(r.ux * hx + r.uz * hz) < .75) continue;
        bd = r.d; v = hx * r.qz - hz * r.qx > 0 ? r.d : -r.d;   // rechts van de rijrichting = positief
      }
      store[s] = v;
    };
    side(gR, 70, rail); side(gW, 60, water);
  }
  // korte flikkeringen (< 30 m) en gaten (< 150 m) opvullen
  const runsOf = arr => { const r = []; let i = 0; while (i < arr.length) { let j = i; while (j + 1 < arr.length && arr[j + 1] === arr[i]) j++; r.push([i, j, arr[i]]); i = j + 1; } return r; };
  for (let pass = 0; pass < 2; pass++) {
    const r = runsOf(way);
    r.forEach(([i, j, v], q) => {
      const len = j - i + 1, L = r[q - 1], R = r[q + 1];
      if (v >= 0 && len >= 3) return;
      if (v < 0 && len >= 15) return;
      const fill = L && L[2] >= 0 ? L[2] : R && R[2] >= 0 ? R[2] : -1;
      if (fill !== v) for (let s = i; s <= j; s++) way[s] = fill;
    });
  }
  // per punt een klasse; runs met hetzelfde wegdek, breedte en markering
  const cls = Array.from(way, w => w >= 0 ? hw[w] : null);
  const sameK = (p, q) => p && q ? p.k === q.k && Math.abs(p.w - q.w) < 1.1 && p.mk === q.mk : p === q;
  const runs = [];
  for (let s = 0; s < ns; s++) {
    const c = cls[s], last = runs[runs.length - 1];
    if (last && sameK(last.c, c)) { last.j = s; if (c && c.nm) last.nm[c.nm] = (last.nm[c.nm] || 0) + 1; continue; }
    runs.push({i: s, j: s, c, nm: c && c.nm ? {[c.nm]: 1} : {}});
  }
  // klassewissel korter dan 30 m bij de buur voegen
  for (let q = runs.length - 2; q > 0; q--) {
    const r = runs[q];
    if (r.j - r.i + 1 < 3) { const L = runs[q - 1]; L.j = r.j; for (const k in r.nm) L.nm[k] = (L.nm[k] || 0) + r.nm[k]; runs.splice(q, 1); }
  }
  for (let q = runs.length - 1; q > 0; q--) if (sameK(runs[q - 1].c, runs[q].c)) { runs[q - 1].j = runs[q].j; for (const k in runs[q].nm) runs[q - 1].nm[k] = (runs[q - 1].nm[k] || 0) + runs[q].nm[k]; runs.splice(q, 1); }
  const top = o => Object.keys(o).sort((x, y) => o[y] - o[x])[0] || '';
  const out = runs.map((r, q) => ({a: r.i * STEP, b: Math.min(A.len, (q === runs.length - 1 ? ns : r.j + 1) * STEP),
    k: r.c ? r.c.k : 'unknown', w: r.c ? r.c.w : 4.5, mk: r.c ? r.c.mk : 0, hw: r.c ? r.c.hw : '', nm: top(r.nm)}));
  if (out.length) { out[0].a = 0; out[out.length - 1].b = A.len; }
  const beside = (arr, minLen) => {
    const r = []; let s0 = -1, sum = 0;
    for (let s = 0; s <= ns; s++) {
      const on = s < ns && arr[s] !== 0;
      if (on && s0 < 0) { s0 = s; sum = 0; }
      if (on) sum += arr[s];
      if (!on && s0 >= 0) { if ((s - s0) * STEP >= minLen) r.push({a: s0 * STEP, b: Math.min(A.len, s * STEP), off: Math.round(sum / (s - s0))}); s0 = -1; }
    }
    return r;
  };
  const tot = {};
  for (const r of out) tot[r.k] = (tot[r.k] || 0) + (r.b - r.a);
  return {v: VER, len: A.len, runs: out, rail: beside(rail, 100), water: beside(water, 100), tot, known: 1 - (tot.unknown || 0) / Math.max(1, A.len)};
}

/* ---------- opslag ----------
 * kv 'osm:<sig>' = ruwe gegevens; kv 'osmidx' = [{sig, box}] om een bewerkte route (geknipt, omgekeerd,
 * herhaald) aan bestaande gegevens te koppelen zonder opnieuw op te halen. */
const mem = new Map();
const bbox = pts => { let a = 90, b = -90, c = 180, d = -180; for (const p of pts) { a = Math.min(a, p[0]); b = Math.max(b, p[0]); c = Math.min(c, p[1]); d = Math.max(d, p[1]); } return [a, b, c, d]; };
function covers(D, pts) {
  const P = proj(pts[0][0], pts[0][1]), g = grid(50), c = D.cov, n = c.length / 2;
  for (let i = 0; i < n; i++) { const x = P.x(c[i * 2 + 1] / 1e5), z = P.z(c[i * 2] / 1e5); g.add(x, z, x, z, 0, 45); }
  const A = RR.analyse(pts);
  for (let m = 0; m <= A.len; m += 100) {
    const p = RR.posAt(A, pts, m), x = P.x(p.lon), z = P.z(p.lat);
    if (!g.at(x, z).some(s => Math.hypot(s[0] - x, s[1] - z) < 45)) return false;
  }
  return true;
}
async function data(pts) {
  const sig = RR.routeSig(pts);
  if (mem.has(sig)) return mem.get(sig);
  let D = await RR.db.get('kv', 'osm:' + sig);
  if (!D) {
    const idx = (await RR.db.get('kv', 'osmidx')) || [], bb = bbox(pts);
    for (const e of idx) {
      if (e.box[0] > bb[0] + 1e-3 || e.box[1] < bb[1] - 1e-3 || e.box[2] > bb[2] + 1e-3 || e.box[3] < bb[3] - 1e-3) continue;
      const X = await RR.db.get('kv', 'osm:' + e.sig);
      if (X && X.v === VER && covers(X, pts)) { D = X; break; }
    }
  }
  if (D && D.v !== VER) D = null;
  if (D) mem.set(sig, D);
  return D || null;
}
const matches = new Map();
/* gekoppelde route (cache per routesignatuur) of null als er nog niets is opgehaald */
async function get(pts) {
  const sig = RR.routeSig(pts);
  if (matches.has(sig)) return matches.get(sig);
  const D = await data(pts); if (!D) return null;
  const M = match(pts, D); M.sig = sig; M.at = D.at;
  matches.set(sig, M);
  return M;
}
let busy = null;
async function load(pts, onProgress) {
  const sig = RR.routeSig(pts);
  if (busy && busy.sig === sig) return busy.p;
  if (busy) busy.ctl.abort();
  const ctl = new AbortController();
  const p = (async () => {
    const D = await fetchFor(pts, onProgress, ctl.signal);
    await RR.db.put('kv', 'osm:' + sig, D);
    const idx = ((await RR.db.get('kv', 'osmidx')) || []).filter(e => e.sig !== sig);
    idx.push({sig, box: bbox(pts), at: D.at});
    while (idx.length > 60) { const o = idx.shift(); RR.db.del('kv', 'osm:' + o.sig); }
    await RR.db.put('kv', 'osmidx', idx);
    mem.clear(); matches.clear();
    const M = await get(pts);
    RR.emit('osm', {sig, M});
    return M;
  })();
  busy = {sig, p, ctl};
  try { return await p; } finally { if (busy && busy.p === p) busy = null; }
}
const kindAt = (M, m) => {
  if (!M) return null;
  let lo = 0, hi = M.runs.length - 1;
  while (lo < hi) { const mid = (lo + hi + 1) >> 1; if (M.runs[mid].a <= m) lo = mid; else hi = mid - 1; }
  return M.runs[lo] || null;
};
/* opvallende stroken voor lijst en coach: kasseien, grind, onverhard (≥ min m) */
const sectors = (M, min = 200) => M ? M.runs.filter(r => ROUGH.has(r.k) && r.b - r.a >= min) : [];
const sectorName = r => (r.k === 'sett' ? 'Kasseistrook' : r.k === 'gravel' ? 'Grindstrook' : 'Onverharde strook') + (r.nm ? ' ' + r.nm : '');

RR.osm = {KINDS, ROUGH, classify, match, get, load, data, kindAt, sectors, sectorName, busy: () => busy && busy.sig,
  sync: pts => matches.get(RR.routeSig(pts)) || null, _query: query, _corridor: corridor};
})();
