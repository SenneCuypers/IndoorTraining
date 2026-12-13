/* Velo World v2 — de weg: asfalt (6,8 m) met slijtsporen en middenstreep, grindbermen en een talud.
 * Per stuk van CHUNK meter route, met eigen lokale oorsprong (geen grote Float32-coördinaten).
 * Stukken die over een eerder deel van de route liggen (ronde 2, heen-en-terug) worden overgeslagen. */
import * as THREE from '../../lib/three/three.module.min.js';
import {pointAt} from './route.js';

export const HALF = 3.4, CHUNK = 300, DS = 2;
const ACROSS = [-3.4, -2.55, -1.7, -.85, 0, .85, 1.7, 2.55, 3.4];
// gravel: vanaf de asfaltrand naar buiten (offset, hoogte t.o.v. weg)
const SHOULDER = [[3.4, .006], [3.83, .006], [4.2, -.14], [4.25, -1.7]];
// verf over asfalt: kleurvermenigvuldiger (lineair) zodat de middenstreep in hetzelfde materiaal zit
const PAINT = new THREE.Color('#cbc9b4');

export function roadChunk(C, k) {
  const m0 = k * CHUNK, m1 = Math.min(C.len, m0 + CHUNK), P = {}, rows = [];
  for (let m = m0; m <= m1 + 1e-6; m += DS) {
    pointAt(C, Math.min(m, m1), P);
    const f = Math.min(m, m1) / 4, i = Math.min(C.n - 1, Math.round(f));
    rows.push({m: Math.min(m, m1), x: P.x, y: P.y, z: P.z, rx: -P.tz, rz: P.tx, dup: C.dup[i]});
    if (m >= m1) break;
  }
  const ox = rows[0].x, oz = rows[0].z, lift = .015;
  const skip = j => rows[j].dup > .999 && rows[j + 1].dup > .999;
  // asfalt
  const rp = [], ruv = [], rc = [], ri = [], nA = ACROSS.length;
  rows.forEach(r => {
    const v = (r.m % 1000) / 5;
    for (const o of ACROSS) {
      rp.push(r.x - ox + r.rx * o, r.y + lift, r.z - oz + r.rz * o); ruv.push(o / 5, v);
      const wear = 1 - .11 * Math.exp(-(((Math.abs(o) - 1.7) / .8) ** 2)) - .025 * Math.sin(r.m * .2 + o * 3);
      rc.push(wear, wear, wear);
    }
  });
  for (let j = 0; j < rows.length - 1; j++) if (!skip(j)) for (let a = 0; a < nA - 1; a++) {
    const p = j * nA + a, q = p + nA;
    ri.push(p, p + 1, q, p + 1, q + 1, q);
  }
  // middenstreep: 3,55 m verf om de 12 m, 13 cm breed, in hetzelfde materiaal (felle vertexkleur)
  let base = rp.length / 3;
  for (let j = 0; j < rows.length - 1; j++) {
    const r = rows[j], ph = r.m % 12;
    if (ph >= 3.55 || skip(j)) continue;
    const s = rows[j + 1], v0 = (r.m % 1000) / 5, v1 = (s.m % 1000) / 5;
    const e = Math.min(1, (3.55 - ph) / DS);
    const ex = r.x + (s.x - r.x) * e, ey = r.y + (s.y - r.y) * e, ez = r.z + (s.z - r.z) * e;
    for (const [px, py, pz, v] of [[r.x, r.y, r.z, v0], [ex, ey, ez, v0 + (v1 - v0) * e]]) for (const o of [-.066, .066]) {
      rp.push(px - ox + r.rx * o, py + lift + .004, pz - oz + r.rz * o); ruv.push(o / 5, v);
      rc.push(PAINT.r * 7.4, PAINT.g * 7.4, PAINT.b * 7.4);
    }
    ri.push(base, base + 1, base + 2, base + 1, base + 3, base + 2); base += 4;
  }
  // grindberm + talud + rok, beide kanten
  const gp = [], guv = [], gi = [], nS = SHOULDER.length;
  for (const side of [-1, 1]) {
    const b0 = gp.length / 3;
    rows.forEach(r => {
      for (const [o, dy] of SHOULDER) { const oo = o * side; gp.push(r.x - ox + r.rx * oo, r.y + lift + dy, r.z - oz + r.rz * oo); guv.push(o / 2.5, (r.m % 1000) / 2.5); }
    });
    for (let j = 0; j < rows.length - 1; j++) if (!skip(j)) for (let a = 0; a < nS - 1; a++) {
      const p = b0 + j * nS + a, q = p + nS;
      if (side < 0) gi.push(p, q, p + 1, p + 1, q, q + 1); else gi.push(p, p + 1, q, p + 1, q + 1, q);
    }
  }
  const geo = (p, uv, idx, c) => {
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(p, 3));
    g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
    if (c) g.setAttribute('color', new THREE.Float32BufferAttribute(c, 3));
    g.setIndex(idx); g.computeVertexNormals(); g.computeBoundingSphere(); return g;
  };
  let cx = 0, cz = 0; rows.forEach(r => { cx += r.x; cz += r.z; }); cx /= rows.length; cz /= rows.length;
  return {k, ox, oz, cx, cz, empty: !ri.length, road: ri.length ? geo(rp, ruv, ri, rc) : null, gravel: gi.length ? geo(gp, guv, gi) : null};
}

/* middelpunt en straal per stuk, om snel te bepalen welke stukken in zicht zijn */
export function chunkBounds(C) {
  const n = Math.ceil(C.len / CHUNK), out = [], P = {};
  for (let k = 0; k < n; k++) {
    let x0 = Infinity, x1 = -Infinity, z0 = Infinity, z1 = -Infinity, all = true;
    for (let m = k * CHUNK; m <= Math.min(C.len, (k + 1) * CHUNK); m += 20) {
      pointAt(C, m, P); x0 = Math.min(x0, P.x); x1 = Math.max(x1, P.x); z0 = Math.min(z0, P.z); z1 = Math.max(z1, P.z);
      if (C.dup[P.i] < .999) all = false;
    }
    out.push({x: (x0 + x1) / 2, z: (z0 + z1) / 2, r: Math.hypot(x1 - x0, z1 - z0) / 2 + 6, dup: all});
  }
  return out;
}
