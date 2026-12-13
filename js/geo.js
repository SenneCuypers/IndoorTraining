/* Rollenroutes – route-engine: GPX inlezen, hoogte opschonen, statistieken, fysica, export */
window.RR = window.RR || {};
(() => {
const RR = window.RR;

/* ---------- kleine event-bus ---------- */
const handlers = {};
RR.on = (ev, fn) => (handlers[ev] = handlers[ev] || []).push(fn);
RR.emit = (ev, data) => (handlers[ev] || []).forEach(fn => { try { fn(data); } catch (e) { console.error(e); } });

/* ---------- opmaak ---------- */
RR.BANDS = [
  {max: -3, c: '#6a9cc4', l: 'afdaling'},
  {max: 1,  c: '#8fbf7f', l: 'vlak'},
  {max: 3,  c: '#b9cf6a', l: '1–3%'},
  {max: 5,  c: '#e7c34f', l: '3–5%'},
  {max: 7,  c: '#ef9440', l: '5–7%'},
  {max: 10, c: '#e5533d', l: '7–10%'},
  {max: 99, c: '#b2304a', l: '10%+'}
];
RR.band = g => { const i = RR.BANDS.findIndex(b => g < b.max); return i < 0 ? RR.BANDS.length - 1 : i; };
RR.bandC = g => RR.BANDS[RR.band(g)].c;
RR.esc = s => String(s == null ? '' : s).replace(/[&<>"']/g, c => ({'&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;'}[c]));
const nf1 = new Intl.NumberFormat('nl-BE', {minimumFractionDigits: 1, maximumFractionDigits: 1});
RR.n1 = v => nf1.format(v);
RR.km = m => nf1.format(m / 1000) + ' km';
RR.pct = g => nf1.format(g) + '%';
RR.fmtTime = s => {
  s = Math.max(0, Math.floor(s));
  const h = Math.floor(s / 3600), m = Math.floor(s / 60) % 60, x = s % 60;
  return (h ? h + ':' + String(m).padStart(2, '0') : m) + ':' + String(x).padStart(2, '0');
};
/* "1 u 25" of "48 min" */
RR.fmtDur = s => {
  const m = Math.round(s / 60);
  return m >= 60 ? Math.floor(m / 60) + ' u ' + String(m % 60).padStart(2, '0') : m + ' min';
};
RR.uid = () => Date.now().toString(36) + Math.random().toString(36).slice(2, 6);

/* ---------- GPX inlezen ---------- */
RR.parseGPX = (text, fname) => {
  const doc = new DOMParser().parseFromString(text, 'application/xml');
  if (doc.querySelector('parsererror')) throw new Error('geen geldig GPX-bestand');
  let nodes = [...doc.getElementsByTagName('trkpt')];
  if (!nodes.length) nodes = [...doc.getElementsByTagName('rtept')];
  const pts = [];
  let withEle = 0;
  for (const n of nodes) {
    const lat = parseFloat(n.getAttribute('lat')), lon = parseFloat(n.getAttribute('lon'));
    if (!isFinite(lat) || !isFinite(lon) || Math.abs(lat) > 90 || Math.abs(lon) > 180) continue;
    const e = n.getElementsByTagName('ele')[0];
    let ele = e ? parseFloat(e.textContent) : NaN;
    if (!isFinite(ele) || ele < -450 || ele > 9000) ele = null; else withEle++;
    const p = [+lat.toFixed(6), +lon.toFixed(6), ele == null ? null : +ele.toFixed(1)];
    const q = pts[pts.length - 1];
    if (q && q[0] === p[0] && q[1] === p[1]) continue; // dubbele punten overslaan
    pts.push(p);
  }
  if (pts.length < 2) throw new Error('geen trackpunten gevonden');
  RR.fillEle(pts);
  const nm = doc.querySelector('trk > name, rte > name, metadata > name');
  return {
    id: RR.uid(),
    name: (nm && nm.textContent.trim()) || String(fname || 'Route').replace(/\.gpx$/i, '').replace(/[-_]+/g, ' ').trim(),
    pts, noEle: withEle === 0
  };
};

/* ontbrekende hoogtes lineair aanvullen (op afstand), zodat er geen sprongen naar 0 m ontstaan */
RR.fillEle = pts => {
  const known = [];
  pts.forEach((p, i) => { if (p[2] != null) known.push(i); });
  if (!known.length) { pts.forEach(p => { p[2] = 0; }); return pts; }
  for (let i = 0; i < known[0]; i++) pts[i][2] = pts[known[0]][2];
  for (let i = known[known.length - 1] + 1; i < pts.length; i++) pts[i][2] = pts[known[known.length - 1]][2];
  for (let k = 0; k < known.length - 1; k++) {
    const a = known[k], b = known[k + 1];
    if (b - a < 2) continue;
    let tot = 0; const dd = [0];
    for (let i = a + 1; i <= b; i++) { tot += RR.hav(pts[i - 1], pts[i]); dd.push(tot); }
    for (let i = a + 1; i < b; i++) pts[i][2] = +(pts[a][2] + (pts[b][2] - pts[a][2]) * (tot ? dd[i - a] / tot : 0)).toFixed(1);
  }
  return pts;
};

RR.hav = (a, b) => {
  const r = Math.PI / 180, dLa = (b[0] - a[0]) * r, dLo = (b[1] - a[1]) * r;
  const h = Math.sin(dLa / 2) ** 2 + Math.cos(a[0] * r) * Math.cos(b[0] * r) * Math.sin(dLo / 2) ** 2;
  return 12742000 * Math.asin(Math.sqrt(h));
};

/* Hoogteverwerking.
 *  raw: hoogte zoals in het bestand
 *  1. uitschieters: wijkt een punt meer dan 8 m af van de mediaan van zijn 7 buren, dan nemen we die mediaan
 *  2. afvlakken over ±30 m (GPS-ruis, ongelijke puntafstand)
 *  3. helling over een venster van ±50 m, begrensd op ±25%
 *  Zo krijgt de trainer geen plotse sprongen in weerstand. */
RR.analyse = pts => {
  const n = pts.length, d = new Float64Array(n), raw = new Float64Array(n), c = new Float64Array(n), e = new Float64Array(n), g = new Float64Array(n);
  for (let i = 0; i < n; i++) { raw[i] = pts[i][2]; if (i) d[i] = d[i - 1] + RR.hav(pts[i - 1], pts[i]); }
  const win = [];
  for (let i = 0; i < n; i++) {
    win.length = 0;
    for (let k = Math.max(0, i - 3); k <= Math.min(n - 1, i + 3); k++) win.push(raw[k]);
    win.sort((x, y) => x - y);
    const med = win[win.length >> 1];
    c[i] = Math.abs(raw[i] - med) > 8 ? med : raw[i];
  }
  let a = 0, b = 0, sum = 0;
  for (let i = 0; i < n; i++) {
    while (b < n && d[b] <= d[i] + 30) { sum += c[b]; b++; }
    while (d[a] < d[i] - 30) { sum -= c[a]; a++; }
    e[i] = sum / (b - a);
  }
  let lo = 0, hi = 0;
  for (let i = 0; i < n; i++) {
    while (lo < i && d[lo] < d[i] - 50) lo++;
    while (hi < n - 1 && d[hi] < d[i] + 50) hi++;
    const dd = d[hi] - d[lo];
    g[i] = dd > 5 ? Math.max(-25, Math.min(25, (e[hi] - e[lo]) / dd * 100)) : 0;
  }
  return {d, raw, e, g, n, len: d[n - 1]};
};

/* statistieken van een stuk; stijgen/dalen met 1 m drempel tegen ruis */
RR.segStats = (A, i0, i1) => {
  let up = 0, down = 0, mx = 0, mn = 0, top = -1e9, low = 1e9, ref = A.e[i0];
  for (let i = i0; i <= i1; i++) {
    const dz = A.e[i] - ref;
    if (dz >= 1) { up += dz; ref = A.e[i]; } else if (dz <= -1) { down -= dz; ref = A.e[i]; }
    if (A.g[i] > mx) mx = A.g[i];
    if (A.g[i] < mn) mn = A.g[i];
    if (A.e[i] > top) top = A.e[i];
    if (A.e[i] < low) low = A.e[i];
  }
  const len = A.d[i1] - A.d[i0];
  return {len, up, down, mx, mn, top, low, avg: len > 0 ? (A.e[i1] - A.e[i0]) / len * 100 : 0};
};

RR.idxAt = (A, m) => {
  let lo = 0, hi = A.n - 1;
  while (lo < hi) { const mid = (lo + hi) >> 1; if (A.d[mid] < m) lo = mid + 1; else hi = mid; }
  return lo;
};
RR.posAt = (A, pts, m) => {
  m = Math.max(0, Math.min(A.len, m));
  const i = RR.idxAt(A, m);
  if (i === 0) return {lat: pts[0][0], lon: pts[0][1], ele: A.e[0], g: A.g[0], i: 0};
  const d0 = A.d[i - 1], d1 = A.d[i], f = d1 > d0 ? (m - d0) / (d1 - d0) : 0;
  const L = (x, y) => x + (y - x) * f;
  return {lat: L(pts[i - 1][0], pts[i][0]), lon: L(pts[i - 1][1], pts[i][1]), ele: L(A.e[i - 1], A.e[i]), g: L(A.g[i - 1], A.g[i]), i};
};
/* dichtste routepunt bij een coördinaat (voor klikken op de kaart) */
RR.nearest = (pts, lat, lon) => {
  let best = 0, bd = 1e18;
  const k = Math.cos(lat * Math.PI / 180);
  for (let i = 0; i < pts.length; i++) {
    const dy = pts[i][0] - lat, dx = (pts[i][1] - lon) * k, dd = dx * dx + dy * dy;
    if (dd < bd) { bd = dd; best = i; }
  }
  return {i: best, dist: Math.sqrt(bd) * 111320};
};

/* ---------- beklimmingen ----------
 * Begint waar de helling boven 2% gaat en loopt tot het hoogste punt; stopt als het daarna
 * 10 m daalt of 400 m niet meer stijgt. Minstens 400 m, 20 hoogtemeters en 3% gemiddeld. */
RR.climbs = A => {
  const out = [];
  let i = 0;
  while (i < A.n - 1) {
    if (A.g[i] < 2) { i++; continue; }
    let s = i;
    while (s > 0 && A.e[s - 1] < A.e[s] && A.d[i] - A.d[s - 1] < 300) s--;
    let maxE = A.e[i], maxI = i, j = i + 1;
    while (j < A.n) {
      if (A.e[j] > maxE) { maxE = A.e[j]; maxI = j; }
      if (maxE - A.e[j] > 10 || A.d[j] - A.d[maxI] > 400) break;
      j++;
    }
    const len = A.d[maxI] - A.d[s], gain = A.e[maxI] - A.e[s];
    if (len >= 400 && gain >= 20 && gain / len * 100 >= 3) {
      let mx = 0; for (let k = s; k <= maxI; k++) if (A.g[k] > mx) mx = A.g[k];
      out.push({a: A.d[s], b: A.d[maxI], len, gain, avg: gain / len * 100, max: mx, top: maxE});
    }
    i = Math.max(maxI + 1, i + 1);
  }
  out.forEach((c, k) => { c.nr = k + 1; });
  return out;
};

/* ---------- eigen segmenten ----------
 * Een route kan een eigen lijst segmenten hebben: [{name, a, b, la: [lat, lon], lb: [lat, lon]}]
 * (a, b in meter vanaf de start; la/lb om ze na het bewerken van de route terug te vinden).
 * Zonder eigen lijst gebruiken we de automatisch herkende beklimmingen. */
RR.segOf = (A, a, b, name) => {
  const i0 = RR.idxAt(A, a), i1 = Math.max(i0 + 1, RR.idxAt(A, b)), st = RR.segStats(A, i0, Math.min(A.n - 1, i1));
  return {a: A.d[i0], b: A.d[Math.min(A.n - 1, i1)], len: st.len, gain: st.up, avg: st.avg, max: st.mx, top: st.top, name: name || ''};
};
RR.segList = (A, segs) => {
  const out = Array.isArray(segs) ? segs.map((s, i) => Object.assign(RR.segOf(A, s.a, s.b, s.name), {si: i, own: true})) : RR.climbs(A);
  out.forEach((c, k) => { c.nr = k + 1; });
  return out;
};
RR.segName = k => k.name || 'Beklimming ' + k.nr;
/* segmenten terugzoeken op een bewerkte route (inkorten, knippen, omkeren…); wat niet meer past valt weg */
RR.segMove = (A, pts, segs) => {
  const out = [];
  for (const s of segs || []) {
    if (!s.la || !s.lb) continue;
    const pa = RR.nearest(pts, s.la[0], s.la[1]), pb = RR.nearest(pts, s.lb[0], s.lb[1]);
    if (pa.dist > 40 || pb.dist > 40 || A.d[pb.i] - A.d[pa.i] < 50) continue;
    out.push({name: s.name, a: A.d[pa.i], b: A.d[pb.i], la: s.la, lb: s.lb});
  }
  return out.sort((x, y) => x.a - y.a);
};

/* ---------- fysica ----------
 * Kracht op de pedalen × rendement = weerstand van zwaartekracht, rolweerstand en lucht.
 * s = instellingen: rider, bike (kg), crr, cda (m²), eff (0–1), wind (km/u tegenwind). */
const G = 9.81, RHO = 1.225;
RR.phys = {
  params: s => ({M: (+s.rider || 75) + (+s.bike || 9), crr: +s.crr || 0.004, cda: +s.cda || 0.32, eff: Math.min(1, (v => v > 1 ? v / 100 : v)(+s.eff || 97)), w: (+s.wind || 0) / 3.6}),
  /* weerstand (N) bij snelheid v (m/s) op helling g (%) */
  force(v, g, q) {
    const th = Math.atan(g / 100), va = v + q.w;
    return q.M * G * Math.sin(th) + (v > 0.1 ? q.M * G * Math.cos(th) * q.crr : 0) + 0.5 * RHO * q.cda * va * Math.abs(va);
  },
  /* één tijdstap: nieuwe snelheid */
  step(v, P, g, dt, q) {
    const acc = (P * q.eff / Math.max(v, 1) - RR.phys.force(v, g, q)) / (q.M + 1.5); // +1,5 kg voor draaiende wielen
    return Math.max(0, Math.min(25, v + acc * dt));
  },
  /* constante snelheid bij vermogen P op helling g */
  speed(P, g, q) {
    let lo = 0, hi = 25;
    if (P * q.eff - hi * RR.phys.force(hi, g, q) > 0) return hi;
    for (let k = 0; k < 40; k++) {
      const v = (lo + hi) / 2;
      if (P * q.eff - v * RR.phys.force(v, g, q) > 0) lo = v; else hi = v;
    }
    return lo;
  }
};
/* geschatte rijtijd: constant 70% van je FTP, afdalingen max. 55 km/u */
RR.ESTIMATE_PCT = 0.7;
RR.estimate = (A, s) => {
  const q = RR.phys.params(s), P = (s.ftp || 250) * RR.ESTIMATE_PCT;
  let t = 0, i = 0;
  while (i < A.n - 1) {
    let j = i + 1;
    while (j < A.n - 1 && A.d[j] - A.d[i] < 100) j++;
    const dd = A.d[j] - A.d[i];
    if (dd > 0) t += dd / Math.max(1, Math.min(15.3, RR.phys.speed(P, (A.e[j] - A.e[i]) / dd * 100, q)));
    i = j;
  }
  return t;
};

/* moeilijkheid 1–4 op basis van hoogtemeters per km en de zwaarste klim */
RR.LEVELS = ['', 'Vlak', 'Glooiend', 'Heuvelachtig', 'Bergachtig'];
RR.level = (len, up, climbs) => {
  const c = up / Math.max(1, len / 1000);
  let l = c < 6 ? 1 : c < 12 ? 2 : c < 20 ? 3 : 4;
  if (climbs.some(k => k.gain >= 150 && k.avg >= 6)) l = Math.max(l, 3);
  if (climbs.some(k => k.gain >= 500)) l = 4;
  return l;
};

/* ---------- kleine previews ---------- */
RR.spark = (A, w, h, n = 80) => {
  let lo = 1e9, hi = -1e9;
  for (let i = 0; i < A.n; i++) { if (A.e[i] < lo) lo = A.e[i]; if (A.e[i] > hi) hi = A.e[i]; }
  const span = Math.max(30, hi - lo), pts = [];
  for (let k = 0; k <= n; k++) {
    const i = RR.idxAt(A, A.len * k / n);
    pts.push([(k / n * w).toFixed(1), (h - 2 - (A.e[i] - lo) / span * (h - 4)).toFixed(1)]);
  }
  const line = 'M' + pts.map(p => p.join(',')).join('L');
  return {line, area: line + `L${w},${h}L0,${h}Z`};
};
/* routevorm als SVG-pad, passend in w × h */
RR.shape = (pts, w, h, pad = 8) => {
  let a = 1e9, b = -1e9, c = 1e9, d = -1e9;
  for (const p of pts) { if (p[0] < a) a = p[0]; if (p[0] > b) b = p[0]; if (p[1] < c) c = p[1]; if (p[1] > d) d = p[1]; }
  const k = Math.cos((a + b) / 2 * Math.PI / 180), sx = (d - c) * k || 1e-6, sy = (b - a) || 1e-6;
  const sc = Math.min((w - pad * 2) / sx, (h - pad * 2) / sy), ox = (w - sx * sc) / 2, oy = (h - sy * sc) / 2;
  const step = Math.max(1, Math.floor(pts.length / 260)), out = [];
  for (let i = 0; i < pts.length; i += step) out.push(pts[i]);
  if (out[out.length - 1] !== pts[pts.length - 1]) out.push(pts[pts.length - 1]);
  const xy = p => [(ox + (p[1] - c) * k * sc).toFixed(1), (oy + (b - p[0]) * sc).toFixed(1)];
  return {d: 'M' + out.map(p => xy(p).join(',')).join('L'), start: xy(pts[0]), end: xy(pts[pts.length - 1])};
};

/* samenvatting per route (onthouden zolang de punten niet veranderen) */
const infoCache = new WeakMap();
RR.info = (pts, s) => {
  let o = infoCache.get(pts);
  const key = s ? [s.ftp, s.rider, s.bike, s.crr, s.cda, s.eff, s.wind].join() : '';
  if (!o) {
    const A = RR.analyse(pts), st = RR.segStats(A, 0, A.n - 1), cl = RR.climbs(A);
    o = {len: A.len, up: st.up, down: st.down, top: st.top, low: st.low, mx: st.mx, nc: cl.length,
      lvl: RR.level(A.len, st.up, cl), spark: RR.spark(A, 300, 44), shape: RR.shape(pts, 300, 170), A, loop: RR.hav(pts[0], pts[pts.length - 1]) < 150};
    infoCache.set(pts, o);
  }
  if (s && o.estKey !== key) { o.est = RR.estimate(o.A, s); o.estKey = key; }
  return o;
};

/* ---------- bewerkingen (geven altijd een nieuwe puntenlijst terug) ---------- */
RR.edit = {
  keep: (pts, i0, i1) => pts.slice(i0, i1 + 1),
  /* stuk eruit: de twee uiteinden worden verbonden; gap = afstand in rechte lijn, dz = hoogteverschil */
  remove(pts, i0, i1) {
    const a = pts[i0 - 1], b = pts[i1 + 1];
    return {pts: pts.slice(0, i0).concat(pts.slice(i1 + 1)), gap: a && b ? RR.hav(a, b) : 0, dz: a && b ? b[2] - a[2] : 0};
  },
  reverse: pts => pts.slice().reverse(),
  /* route n keer na elkaar; gap = afstand tussen einde en begin */
  repeat(pts, n) {
    let out = pts.slice();
    for (let k = 1; k < n; k++) out = out.concat(pts);
    return {pts: out, gap: RR.hav(pts[pts.length - 1], pts[0])};
  },
  /* stuk verdubbelen (bv. een klim twee keer) */
  duplicate(pts, i0, i1) {
    const seg = pts.slice(i0, i1 + 1);
    return {pts: pts.slice(0, i1 + 1).concat(seg, pts.slice(i1 + 1)), gap: RR.hav(pts[i1], pts[i0])};
  }
};

/* vermogenszones (Coggan, op basis van FTP) */
RR.ZONES = [
  {max: .55, c: '#7f8c84', l: 'Z1', n: 'Herstel'},
  {max: .75, c: '#6aa5c8', l: 'Z2', n: 'Duur'},
  {max: .90, c: '#8fcb7c', l: 'Z3', n: 'Tempo'},
  {max: 1.05, c: '#e0c25a', l: 'Z4', n: 'Drempel'},
  {max: 1.20, c: '#e58c4c', l: 'Z5', n: 'VO2max'},
  {max: 99, c: '#d65b4b', l: 'Z6', n: 'Anaeroob'}
];
RR.zoneIdx = f => { const i = RR.ZONES.findIndex(z => f < z.max); return i < 0 ? 5 : i; };
RR.zone = (p, ftp) => RR.ZONES[RR.zoneIdx(p / Math.max(50, ftp || 250))];
RR.HRZONES = [[.6, 'Z1'], [.7, 'Z2'], [.8, 'Z3'], [.9, 'Z4'], [1.01, 'Z5']];

/* ---------- export ---------- */
RR.toGPX = r => {
  const pts = r.pts.map(p => `      <trkpt lat="${p[0]}" lon="${p[1]}"><ele>${p[2]}</ele></trkpt>`).join('\n');
  const nm = RR.esc(r.name);
  return `<?xml version="1.0" encoding="UTF-8"?>
<gpx version="1.1" creator="Rollenroutes" xmlns="http://www.topografix.com/GPX/1/1">
  <metadata><name>${nm}</name></metadata>
  <trk>
    <name>${nm}</name>
    <trkseg>
${pts}
    </trkseg>
  </trk>
</gpx>
`;
};

/* TCX (Garmin Training Center v2) met vermogen in de ActivityExtension.
 * Volgorde van de elementen volgt het XSD-schema. Ritten zonder route krijgen geen GPS-posities.
 * Elke ronde (lap) is één interval van een workout; een route- of vrije rit is één ronde. */
RR.toTCX = ride => {
  const iso = ms => new Date(ms).toISOString();
  const rec = ride.rec || [];
  const start = rec.length ? rec[0].t : ride.startT;
  const groups = [];
  for (const r of rec) {
    const g = groups[groups.length - 1];
    if (g && g.lap === (r.lap || 0)) g.rec.push(r); else groups.push({lap: r.lap || 0, rec: [r]});
  }
  if (!groups.length) groups.push({lap: 0, rec: []});
  let prevD = 0;
  const laps = groups.map((g, gi) => {
    const r0 = g.rec[0], rl = g.rec[g.rec.length - 1];
    const t0 = r0 ? r0.t : start, dist = rl ? rl.d - prevD : 0;
    const next = groups[gi + 1];
    const secs = next ? (next.rec[0].t - t0) / 1000 : (rl ? (rl.t - t0) / 1000 + 1 : 0);
    prevD = rl ? rl.d : prevD;
    const hrs = g.rec.filter(r => r.hr > 0).map(r => r.hr);
    const kj = g.rec.reduce((s, r) => s + (r.p || 0), 0) / 1000;
    const cads = g.rec.filter(r => r.cad > 0).map(r => r.cad);
    const vmax = g.rec.reduce((m, r) => Math.max(m, r.v || 0), 0);
    const tps = g.rec.map(r =>
      `<Trackpoint><Time>${iso(r.t)}</Time>` +
      (r.lat != null ? `<Position><LatitudeDegrees>${r.lat.toFixed(6)}</LatitudeDegrees><LongitudeDegrees>${r.lon.toFixed(6)}</LongitudeDegrees></Position><AltitudeMeters>${r.ele.toFixed(1)}</AltitudeMeters>` : '') +
      `<DistanceMeters>${r.d.toFixed(1)}</DistanceMeters>` +
      (r.hr > 0 ? `<HeartRateBpm><Value>${Math.round(r.hr)}</Value></HeartRateBpm>` : '') +
      `<Cadence>${Math.min(254, Math.round(r.cad || 0))}</Cadence>` +
      `<Extensions><ns3:TPX><ns3:Speed>${(r.v || 0).toFixed(2)}</ns3:Speed><ns3:Watts>${Math.round(r.p || 0)}</ns3:Watts></ns3:TPX></Extensions></Trackpoint>`
    ).join('\n');
    return `<Lap StartTime="${iso(t0)}">
<TotalTimeSeconds>${Math.max(0, secs).toFixed(0)}</TotalTimeSeconds>
<DistanceMeters>${Math.max(0, dist).toFixed(1)}</DistanceMeters>
<MaximumSpeed>${vmax.toFixed(2)}</MaximumSpeed>
<Calories>${Math.round(kj)}</Calories>
${hrs.length ? `<AverageHeartRateBpm><Value>${Math.round(hrs.reduce((a, b) => a + b, 0) / hrs.length)}</Value></AverageHeartRateBpm>\n<MaximumHeartRateBpm><Value>${Math.max(...hrs)}</Value></MaximumHeartRateBpm>\n` : ''}<Intensity>Active</Intensity>
${cads.length ? `<Cadence>${Math.min(254, Math.round(cads.reduce((a, b) => a + b, 0) / cads.length))}</Cadence>\n` : ''}<TriggerMethod>Manual</TriggerMethod>
<Track>
${tps}
</Track>
</Lap>`;
  }).join('\n');
  return `<?xml version="1.0" encoding="UTF-8"?>
<TrainingCenterDatabase xmlns="http://www.garmin.com/xmlschemas/TrainingCenterDatabase/v2" xmlns:ns3="http://www.garmin.com/xmlschemas/ActivityExtension/v2">
<Activities>
<Activity Sport="Biking">
<Id>${iso(start)}</Id>
${laps}
<Notes>${RR.esc(ride.title || ride.route || '')} – Rollenroutes</Notes>
</Activity>
</Activities>
</TrainingCenterDatabase>
`;
};

/* Bestand bewaren: op iPhone/iPad via het deelmenu (Bestanden, Strava…), elders als download */
RR.saveFile = async (name, text, mime) => {
  const blob = new Blob([text], {type: mime});
  const ios = /iPad|iPhone|iPod/.test(navigator.userAgent) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
  if (ios && navigator.canShare) {
    for (const type of [mime, 'application/octet-stream']) {
      try {
        const f = new File([blob], name, {type});
        if (navigator.canShare({files: [f]})) { await navigator.share({files: [f], title: name}); return true; }
      } catch (e) { if (e && e.name === 'AbortError') return false; }
    }
  }
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url; a.download = name;
  document.body.appendChild(a); a.click(); a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 2000);
  return true;
};
RR.safeName = s => String(s).replace(/[\\/:*?"<>|]+/g, '_').trim() || 'route';

/* ---------- voorbeeldroute (fictief, volgt geen echte wegen) ---------- */
RR.demo = () => {
  const pts = [], N = 900, c = [50.835, 3.62];
  const hills = [[0.18, 75, .025], [0.42, 95, .018], [0.63, 60, .012], [0.8, 85, .02]];
  for (let k = 0; k <= N; k++) {
    const t = k / N, a = t * Math.PI * 2;
    const r = 0.075 + 0.02 * Math.sin(3 * a) + 0.008 * Math.sin(11 * a);
    const ele = 18 + hills.reduce((s, [p, h, w]) => s + h * Math.exp(-(((t - p) / w) ** 2)), 0) + 4 * Math.sin(29 * a);
    pts.push([+(c[0] + r * Math.sin(a) * 0.65).toFixed(6), +(c[1] + r * Math.cos(a)).toFixed(6), +ele.toFixed(1)]);
  }
  return {id: 'demo', name: 'Voorbeeldronde (fictief)', pts, demo: true};
};
})();
