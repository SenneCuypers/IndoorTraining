/* Rollenroutes – route-berekeningen, import/export en hulpfuncties */
window.RR = window.RR || {};
(() => {
const RR = window.RR;

/* ---------- kleine event-bus ---------- */
const handlers = {};
RR.on = (ev, fn) => (handlers[ev] = handlers[ev] || []).push(fn);
RR.emit = (ev, data) => (handlers[ev] || []).forEach(fn => { try { fn(data); } catch (e) { console.error(e); } });

/* ---------- opmaak ---------- */
RR.BANDS = [
  {max: -3, c: '#3b82c4', l: 'afdaling'},
  {max: 3,  c: '#2fa84f', l: '0–3%'},
  {max: 6,  c: '#e2c11b', l: '3–6%'},
  {max: 9,  c: '#f08a1c', l: '6–9%'},
  {max: 12, c: '#e0301e', l: '9–12%'},
  {max: 99, c: '#7a1fa2', l: '12%+'}
];
RR.band = g => { const i = RR.BANDS.findIndex(b => g < b.max); return i < 0 ? RR.BANDS.length - 1 : i; };
RR.esc = s => String(s).replace(/[&<>"']/g, c => ({'&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;'}[c]));
const nf1 = new Intl.NumberFormat('nl-BE', {minimumFractionDigits: 1, maximumFractionDigits: 1});
RR.n1 = v => nf1.format(v);
RR.km = m => nf1.format(m / 1000) + ' km';
RR.pct = g => nf1.format(g) + '%';
RR.fmtTime = s => {
  s = Math.max(0, Math.floor(s));
  const h = Math.floor(s / 3600), m = Math.floor(s / 60) % 60, x = s % 60;
  return (h ? h + ':' + String(m).padStart(2, '0') : m) + ':' + String(x).padStart(2, '0');
};

/* ---------- GPX inlezen ---------- */
RR.parseGPX = (text, fname) => {
  const doc = new DOMParser().parseFromString(text, 'application/xml');
  if (doc.querySelector('parsererror')) throw new Error('geen geldig GPX-bestand');
  let nodes = [...doc.getElementsByTagName('trkpt')];
  if (!nodes.length) nodes = [...doc.getElementsByTagName('rtept')];
  const pts = [];
  for (const n of nodes) {
    const lat = +n.getAttribute('lat'), lon = +n.getAttribute('lon');
    if (!isFinite(lat) || !isFinite(lon)) continue;
    const e = n.getElementsByTagName('ele')[0];
    const ele = e ? +e.textContent : 0;
    const p = [+lat.toFixed(6), +lon.toFixed(6), isFinite(ele) ? +ele.toFixed(1) : 0];
    const q = pts[pts.length - 1];
    if (q && q[0] === p[0] && q[1] === p[1]) continue; // dubbele punten overslaan
    pts.push(p);
  }
  if (pts.length < 2) throw new Error('geen trackpunten gevonden');
  const nm = doc.querySelector('trk > name, rte > name, metadata > name');
  return {
    id: Date.now().toString(36) + Math.random().toString(36).slice(2, 6),
    name: (nm && nm.textContent.trim()) || fname.replace(/\.gpx$/i, ''),
    pts
  };
};

RR.hav = (a, b) => {
  const r = Math.PI / 180, dLa = (b[0] - a[0]) * r, dLo = (b[1] - a[1]) * r;
  const h = Math.sin(dLa / 2) ** 2 + Math.cos(a[0] * r) * Math.cos(b[0] * r) * Math.sin(dLo / 2) ** 2;
  return 12742000 * Math.asin(Math.sqrt(h));
};

/* afstand (d), afgevlakte hoogte (e) en helling in % (g) per punt */
RR.analyse = pts => {
  const n = pts.length, d = new Float64Array(n), e = new Float64Array(n), g = new Float64Array(n);
  for (let i = 1; i < n; i++) d[i] = d[i - 1] + RR.hav(pts[i - 1], pts[i]);
  let a = 0, b = 0, sum = 0;
  for (let i = 0; i < n; i++) {           // hoogte afvlakken over ~60 m
    while (b < n && d[b] <= d[i] + 30) { sum += pts[b][2]; b++; }
    while (d[a] < d[i] - 30) { sum -= pts[a][2]; a++; }
    e[i] = sum / (b - a);
  }
  let lo = 0, hi = 0;
  for (let i = 0; i < n; i++) {           // helling over ~100 m
    while (lo < i && d[lo] < d[i] - 50) lo++;
    while (hi < n - 1 && d[hi] < d[i] + 50) hi++;
    const dd = d[hi] - d[lo];
    g[i] = dd > 5 ? Math.max(-30, Math.min(30, (e[hi] - e[lo]) / dd * 100)) : 0;
  }
  return {d, e, g, n, len: d[n - 1]};
};

RR.segStats = (A, i0, i1) => {
  let up = 0, down = 0, mx = 0, top = -1e9, low = 1e9;
  for (let i = i0; i <= i1; i++) {
    if (i > i0) { const dz = A.e[i] - A.e[i - 1]; if (dz > 0) up += dz; else down -= dz; }
    if (A.g[i] > mx) mx = A.g[i];
    if (A.e[i] > top) top = A.e[i];
    if (A.e[i] < low) low = A.e[i];
  }
  const len = A.d[i1] - A.d[i0];
  return {len, up, down, mx, top, low, avg: len > 0 ? (A.e[i1] - A.e[i0]) / len * 100 : 0};
};

/* eerste index met afstand >= m */
RR.idxAt = (A, m) => {
  let lo = 0, hi = A.n - 1;
  while (lo < hi) { const mid = (lo + hi) >> 1; if (A.d[mid] < m) lo = mid + 1; else hi = mid; }
  return lo;
};

/* geïnterpoleerde positie op afstand m */
RR.posAt = (A, pts, m) => {
  m = Math.max(0, Math.min(A.len, m));
  const i = RR.idxAt(A, m);
  if (i === 0) return {lat: pts[0][0], lon: pts[0][1], ele: A.e[0], g: A.g[0], i: 0};
  const d0 = A.d[i - 1], d1 = A.d[i], f = d1 > d0 ? (m - d0) / (d1 - d0) : 0;
  const L = (x, y) => x + (y - x) * f;
  return {lat: L(pts[i - 1][0], pts[i][0]), lon: L(pts[i - 1][1], pts[i][1]), ele: L(A.e[i - 1], A.e[i]), g: L(A.g[i - 1], A.g[i]), i};
};

/* ---------- beklimmingen herkennen ----------
 * Een klim begint waar de helling boven 2% gaat en loopt tot het hoogste punt;
 * hij stopt als het daarna 10 m daalt of 400 m niet meer stijgt.
 * We houden klimmen van minstens 400 m, 20 hoogtemeters en 3% gemiddeld. */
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

/* mini-profiel als SVG-pad (vlak + lijn) */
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

/* vermogenszones (op basis van FTP) */
RR.ZONES = [
  {max: .55, c: '#8e98a3', l: 'Z1 herstel'},
  {max: .75, c: '#3b9fe0', l: 'Z2 duur'},
  {max: .90, c: '#2fd164', l: 'Z3 tempo'},
  {max: 1.05, c: '#f1c21b', l: 'Z4 drempel'},
  {max: 1.20, c: '#ff8a1f', l: 'Z5 VO2max'},
  {max: 99, c: '#ff4d3d', l: 'Z6 anaeroob'}
];
RR.zone = (p, ftp) => RR.ZONES.find(z => p / Math.max(50, ftp || 250) < z.max) || RR.ZONES[5];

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

/* TCX: wordt door Strava, Garmin Connect, TrainingPeaks, intervals.icu ingelezen (incl. vermogen) */
RR.toTCX = ride => {
  const iso = ms => new Date(ms).toISOString();
  const rec = ride.rec;
  const last = rec[rec.length - 1] || {d: 0};
  const hrs = rec.filter(r => r.hr > 0).map(r => r.hr);
  const tps = rec.map(r =>
    `<Trackpoint><Time>${iso(r.t)}</Time><Position><LatitudeDegrees>${r.lat.toFixed(6)}</LatitudeDegrees><LongitudeDegrees>${r.lon.toFixed(6)}</LongitudeDegrees></Position>` +
    `<AltitudeMeters>${r.ele.toFixed(1)}</AltitudeMeters><DistanceMeters>${r.d.toFixed(1)}</DistanceMeters>` +
    (r.hr > 0 ? `<HeartRateBpm><Value>${Math.round(r.hr)}</Value></HeartRateBpm>` : '') +
    `<Cadence>${Math.min(254, Math.round(r.cad || 0))}</Cadence>` +
    `<Extensions><ns3:TPX><ns3:Speed>${r.v.toFixed(2)}</ns3:Speed><ns3:Watts>${Math.round(r.p)}</ns3:Watts></ns3:TPX></Extensions></Trackpoint>`
  ).join('\n');
  const start = rec.length ? rec[0].t : ride.startT;
  return `<?xml version="1.0" encoding="UTF-8"?>
<TrainingCenterDatabase xmlns="http://www.garmin.com/xmlschemas/TrainingCenterDatabase/v2" xmlns:ns3="http://www.garmin.com/xmlschemas/ActivityExtension/v2">
<Activities><Activity Sport="Biking"><Id>${iso(start)}</Id>
<Lap StartTime="${iso(start)}">
<TotalTimeSeconds>${Math.round(ride.elapsed || rec.length)}</TotalTimeSeconds>
<DistanceMeters>${last.d.toFixed(1)}</DistanceMeters>
<Calories>${Math.round(ride.kj || 0)}</Calories>
${hrs.length ? `<AverageHeartRateBpm><Value>${Math.round(hrs.reduce((a, b) => a + b, 0) / hrs.length)}</Value></AverageHeartRateBpm><MaximumHeartRateBpm><Value>${Math.max(...hrs)}</Value></MaximumHeartRateBpm>` : ''}
<Intensity>Active</Intensity><TriggerMethod>Manual</TriggerMethod>
<Track>
${tps}
</Track>
</Lap>
<Notes>${RR.esc(ride.route || '')} – Rollenroutes</Notes>
</Activity></Activities>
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
        if (navigator.canShare({files: [f]})) { await navigator.share({files: [f], title: name}); return; }
      } catch (e) { if (e && e.name === 'AbortError') return; }
    }
  }
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url; a.download = name;
  document.body.appendChild(a); a.click(); a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 2000);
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
  return {id: 'demo', name: 'Voorbeeldronde (fictief)', pts};
};
})();
