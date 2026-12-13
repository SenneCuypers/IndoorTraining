/* Velo World v2 — routegeometrie voor de 3D-wereld.
 *
 * Zet de GPX-route (pts + d + e van RR.analyse) om naar een middenlijn in meters, om de STEP m,
 * met een ruimtelijke index zodat terrein en objecten snel "dichtstbijzijnde weg" kunnen vragen.
 * De wereld gebruikt dit enkel voor beeld: afstand, hellingen en trainergegevens blijven uit de app komen.
 *
 * Assenstelsel: X = oost, Z = zuid (−noord), Y = omhoog. Oorsprong = midden van de route (houdt
 * Float32-coördinaten klein, ook op routes van 200 km).
 */

export const STEP = 4;          // meter tussen middenlijnpunten
export const VS = 1.0;          // hoogteschaal: 1 = echte hoogtes (de oude wereld overdreef ×1,3)
const CELL = 32;                // cel van de ruimtelijke index (m)
const KEYOFF = 32768;
const key = (ix, iz) => (ix + KEYOFF) * 65536 + (iz + KEYOFF);

export function buildCenterline(R) {
  const lat0 = R.pts[0][0], lon0 = R.pts[0][1], kx = Math.cos(lat0 * Math.PI / 180) * 111320, kz = 110540;
  const n = Math.max(2, Math.floor(R.len / STEP) + 1);
  const X = new Float64Array(n), Z = new Float64Array(n), E = new Float64Array(n);
  let j = 0;
  for (let i = 0; i < n; i++) {
    const m = Math.min(R.len, i * STEP);
    while (j < R.d.length - 2 && R.d[j + 1] < m) j++;
    const d0 = R.d[j], d1 = R.d[j + 1], f = d1 > d0 ? Math.max(0, Math.min(1, (m - d0) / (d1 - d0))) : 0;
    const L = (a, b) => a + (b - a) * f;
    X[i] = (L(R.pts[j][1], R.pts[j + 1][1]) - lon0) * kx;
    Z[i] = -(L(R.pts[j][0], R.pts[j + 1][0]) - lat0) * kz;
    E[i] = L(R.e[j], R.e[j + 1]);
  }
  const smooth = (A, w, passes) => {
    for (let p = 0; p < passes; p++) {
      const B = A.slice();
      for (let i = 0; i < n; i++) { let s = 0, c = 0; for (let k = Math.max(0, i - w); k <= Math.min(n - 1, i + w); k++) { s += B[k]; c++; } A[i] = s / c; }
    }
  };
  smooth(X, 3, 2); smooth(Z, 3, 2); smooth(E, 2, 1);
  // oorsprong in het midden van de bounding box
  let x0 = Infinity, x1 = -Infinity, z0 = Infinity, z1 = -Infinity, lo = Infinity, sum = 0;
  for (let i = 0; i < n; i++) { x0 = Math.min(x0, X[i]); x1 = Math.max(x1, X[i]); z0 = Math.min(z0, Z[i]); z1 = Math.max(z1, Z[i]); lo = Math.min(lo, E[i]); }
  const ox = (x0 + x1) / 2, oz = (z0 + z1) / 2;
  const Y = new Float64Array(n);
  for (let i = 0; i < n; i++) { X[i] -= ox; Z[i] -= oz; Y[i] = (E[i] - lo) * VS; sum += Y[i]; }
  const C = {n, X, Y, Z, len: R.len, mean: sum / n, bbox: [x0 - ox, x1 - ox, z0 - oz, z1 - oz]};
  C.dup = findRepeats(C);
  tangents(C);
  C.index = segIndex(C);
  C.coarse = coarseIndex(C);
  return C;
}

function tangents(C) {
  const {n, X, Z} = C, TX = new Float64Array(n), TZ = new Float64Array(n);
  for (let i = 0; i < n; i++) {
    const a = Math.max(0, i - 2), b = Math.min(n - 1, i + 2);
    const dx = X[b] - X[a], dz = Z[b] - Z[a], l = Math.hypot(dx, dz) || 1;
    TX[i] = dx / l; TZ[i] = dz / l;
  }
  C.TX = TX; C.TZ = TZ;
}

/* Ronde-routes en heen-en-terug: stukken die over een eerder deel van de route lopen, worden op
 * die eerdere weg gelegd (zelfde middenlijn en hoogte) en niet nog eens getekend. dup[i] = 0..1
 * (1 = volledig dubbel; het overgangsstuk loopt geleidelijk). */
function findRepeats(C) {
  const {n, X, Z, Y} = C, dup = new Float32Array(n), match = new Int32Array(n).fill(-1);
  const tmp = segIndex(C, true);
  const TX = new Float64Array(n), TZ = new Float64Array(n);
  for (let i = 0; i < n; i++) { const a = Math.max(0, i - 2), b = Math.min(n - 1, i + 2), dx = X[b] - X[a], dz = Z[b] - Z[a], l = Math.hypot(dx, dz) || 1; TX[i] = dx / l; TZ[i] = dz / l; }
  const gap = Math.round(150 / STEP);
  for (let i = gap; i < n; i++) {
    let best = 7, bj = -1;
    tmp.each(X[i], Z[i], 7, j => {
      if (j > i - gap) return;
      const d = Math.hypot(X[i] - X[j], Z[i] - Z[j]);
      if (d < best && Math.abs(TX[i] * TX[j] + TZ[i] * TZ[j]) > .8) { best = d; bj = j; }
    });
    match[i] = bj;
  }
  // alleen lange stukken (≥ 60 m) tellen: een kruispunt is geen herhaling
  const minRun = Math.round(60 / STEP), ramp = 10;
  let i = 0;
  while (i < n) {
    if (match[i] < 0) { i++; continue; }
    let k = i; while (k < n && match[k] >= 0) k++;
    if (k - i >= minRun) for (let q = i; q < k; q++) dup[q] = Math.min(1, (q - i + 1) / ramp, (k - q) / ramp);
    i = k;
  }
  // middenlijn en hoogte naar de eerdere weg trekken; j < q is dan al definitief (derde ronde → eerste ronde)
  for (let q = 0; q < n; q++) if (dup[q] > 0) {
    const j = match[q], w = dup[q] * dup[q] * (3 - 2 * dup[q]);
    X[q] += (X[j] - X[q]) * w; Z[q] += (Z[j] - Z[q]) * w; Y[q] += (Y[j] - Y[q]) * w;
  }
  return dup;
}

/* ruimtelijke index op segmenten (i → i+1) */
function segIndex(C, plain = false) {
  const {n, X, Z} = C, cells = new Map();
  for (let i = 0; i < n - 1; i++) {
    const ax = Math.floor(Math.min(X[i], X[i + 1]) / CELL), bx = Math.floor(Math.max(X[i], X[i + 1]) / CELL);
    const az = Math.floor(Math.min(Z[i], Z[i + 1]) / CELL), bz = Math.floor(Math.max(Z[i], Z[i + 1]) / CELL);
    for (let x = ax; x <= bx; x++) for (let z = az; z <= bz; z++) {
      const k = key(x, z); let a = cells.get(k); if (!a) cells.set(k, a = []); a.push(i);
    }
  }
  const packed = new Map(); for (const [k, a] of cells) packed.set(k, Int32Array.from(a));
  const each = (x, z, r, fn) => {
    const ax = Math.floor((x - r) / CELL), bx = Math.floor((x + r) / CELL), az = Math.floor((z - r) / CELL), bz = Math.floor((z + r) / CELL);
    for (let ix = ax; ix <= bx; ix++) for (let iz = az; iz <= bz; iz++) {
      const a = packed.get(key(ix, iz)); if (!a) continue;
      for (let q = 0; q < a.length; q++) fn(a[q]);
    }
  };
  if (plain) return {each};
  return {each, cells: packed};
}

/* grove index: één punt per 32 m, cellen van 160 m, voor "regionale" hoogte en grote afstanden */
function coarseIndex(C) {
  const every = Math.round(32 / STEP), cells = new Map(), CC = 160;
  for (let i = 0; i < C.n; i += every) {
    const k = key(Math.floor(C.X[i] / CC), Math.floor(C.Z[i] / CC)); let a = cells.get(k); if (!a) cells.set(k, a = []); a.push(i);
  }
  const each = (x, z, r, fn) => {
    const ax = Math.floor((x - r) / CC), bx = Math.floor((x + r) / CC), az = Math.floor((z - r) / CC), bz = Math.floor((z + r) / CC);
    for (let ix = ax; ix <= bx; ix++) for (let iz = az; iz <= bz; iz++) { const a = cells.get(key(ix, iz)); if (a) for (const i of a) fn(i); }
  };
  return {each};
}

/* Punt op de middenlijn op m meter (geïnterpoleerd; buiten de route rechtdoor verlengd). */
export function pointAt(C, m, out = {}) {
  const last = C.n - 1;
  if (m <= 0) { out.x = C.X[0] + C.TX[0] * m; out.y = C.Y[0]; out.z = C.Z[0] + C.TZ[0] * m; out.i = 0; out.t = 0; out.tx = C.TX[0]; out.tz = C.TZ[0]; return out; }
  const f = m / STEP;
  if (f >= last) { const e = m - last * STEP; out.x = C.X[last] + C.TX[last] * e; out.y = C.Y[last]; out.z = C.Z[last] + C.TZ[last] * e; out.i = last; out.t = 0; out.tx = C.TX[last]; out.tz = C.TZ[last]; return out; }
  const i = Math.floor(f), t = f - i;
  out.x = C.X[i] + (C.X[i + 1] - C.X[i]) * t; out.y = C.Y[i] + (C.Y[i + 1] - C.Y[i]) * t; out.z = C.Z[i] + (C.Z[i + 1] - C.Z[i]) * t;
  let tx = C.TX[i] + (C.TX[i + 1] - C.TX[i]) * t, tz = C.TZ[i] + (C.TZ[i + 1] - C.TZ[i]) * t; const l = Math.hypot(tx, tz) || 1;
  out.tx = tx / l; out.tz = tz / l; out.i = i; out.t = t;
  return out;
}

/* Afstand tot de dichtstbijzijnde weg binnen r (anders r). Optioneel index van dat segment. */
export function roadDist(C, x, z, r = 60) {
  let best = r * r, bi = -1;
  const {X, Z} = C;
  C.index.each(x, z, r, i => {
    const ax = X[i], az = Z[i], dx = X[i + 1] - ax, dz = Z[i + 1] - az, l2 = dx * dx + dz * dz || 1;
    let t = ((x - ax) * dx + (z - az) * dz) / l2; t = t < 0 ? 0 : t > 1 ? 1 : t;
    const ex = ax + dx * t - x, ez = az + dz * t - z, d2 = ex * ex + ez * ez;
    if (d2 < best) { best = d2; bi = i; }
  });
  return bi < 0 ? r : Math.sqrt(best);
}
