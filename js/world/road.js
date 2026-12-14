/* Velo World v2 — de weg: wegdek en breedte uit OpenStreetMap (anders asfalt van 6,8 m met middenstreep),
 * slijtsporen, strepen, grindbermen en een talud.
 * Per stuk van CHUNK meter route, met eigen lokale oorsprong (geen grote Float32-coördinaten).
 * Stukken die over een eerder deel van de route liggen (ronde 2, heen-en-terug) worden overgeslagen. */
import * as THREE from '../../lib/three/three.module.min.js';
import {pointAt} from './route.js';
import {DEFAULT, MAT_OF} from './surface.js';

export const HALF = 3.4, CHUNK = 500, DS = 3;
// dwarspunten als fractie van de halve breedte (sporen op ±0,5–0,6)
const ACROSS = [-1, -.6, -.3, 0, .3, .6, 1];
// gravel: vanaf de wegrand naar buiten (extra offset, hoogte t.o.v. weg)
const SHOULDER = [[0, .006], [.43, .006], [.8, -.14], [.85, -1.7]];
// verf over asfalt: kleurvermenigvuldiger (lineair) zodat strepen in hetzelfde materiaal zitten
const PAINT = new THREE.Color('#cbc9b4'), PK = 7.4;
// kleur per wegdek en dwarspositie (vermenigvuldigd met de textuur)
const TINT = {
  cycle: [2.25, .72, .55], concrete: [2.8, 2.8, 2.68],
  gravel: a => a > .45 && a < .75 ? [.62, .58, .52] : a < .15 ? [.98, .9, .74] : a >= .9 ? [.85, .82, .7] : [.9, .84, .7],
  dirt: a => a > .45 && a < .75 ? [.92, .86, .8] : a >= .9 ? [.86, 1.04, .72] : [.72, 1.2, .55]
};

export function roadChunk(C, k, SF) {
  const m0 = k * CHUNK, m1 = Math.min(C.len, m0 + CHUNK), P = {}, rows = [];
  for (let m = m0; m <= m1 + 1e-6; m += DS) {
    const mm = Math.min(m, m1);
    pointAt(C, mm, P);
    const i = Math.min(C.n - 1, Math.round(mm / 4)), r = SF ? SF.at(mm) : DEFAULT;
    rows.push({m: mm, x: P.x, y: P.y, z: P.z, rx: -P.tz, rz: P.tx, dup: C.dup[i], h: SF ? SF.half(mm) : HALF, s: r});
    if (m >= m1) break;
  }
  const ox = rows[0].x, oz = rows[0].z, lift = .015;
  const skip = j => rows[j].dup > .999 && rows[j + 1].dup > .999;
  // wegdek: één geometrie, een groep per materiaal
  const rp = [], ruv = [], rc = [], groups = new Map(), nA = ACROSS.length;
  const tri = (mi, ...v) => { let g = groups.get(mi); if (!g) groups.set(mi, g = []); g.push(...v); };
  rows.forEach(r => {
    const v = r.m % 1000, kk = r.s.k, crown = kk === 'sett' ? .07 : kk === 'dirt' || kk === 'gravel' ? .03 : .02;
    for (const a of ACROSS) {
      const o = a * r.h;
      rp.push(r.x - ox + r.rx * o, r.y + lift + crown * (1 - a * a), r.z - oz + r.rz * o); ruv.push(o, v);
      let c;
      if (TINT[kk]) c = typeof TINT[kk] === 'function' ? TINT[kk](Math.abs(a)) : TINT[kk];
      else { const w = 1 - .11 * Math.exp(-(((Math.abs(a) - .5) / .24) ** 2)) - .025 * Math.sin(r.m * .2 + a * 9); c = [w, w, w]; }
      if (kk === 'cycle' || kk === 'concrete') { const w = 1 - .05 * Math.exp(-(((Math.abs(a) - .5) / .24) ** 2)); c = c.map(z => z * w); }
      rc.push(c[0], c[1], c[2]);
    }
  });
  for (let j = 0; j < rows.length - 1; j++) if (!skip(j)) {
    const mi = MAT_OF[rows[j].s.k] ?? 0;
    for (let a = 0; a < nA - 1; a++) { const p = j * nA + a, q = p + nA; tri(mi, p, p + 1, q, p + 1, q + 1, q); }
  }
  // strepen: middenstreep (3,55 m verf om de 12 m) en kantstrepen; voegen in beton om de 5 m
  const quad = (r, s, e0, e1, o0, o1, col, up) => {
    const b = rp.length / 3;
    for (const e of [e0, e1]) {
      const px = r.x + (s.x - r.x) * e, py = r.y + (s.y - r.y) * e, pz = r.z + (s.z - r.z) * e, v = (r.m + (s.m - r.m) * e) % 1000;
      for (const o of [o0, o1]) { rp.push(px - ox + r.rx * o, py + lift + up, pz - oz + r.rz * o); ruv.push(o, v); rc.push(col[0], col[1], col[2]); }
    }
    tri(0, b, b + 1, b + 2, b + 1, b + 3, b + 2);
  };
  const paint = [PAINT.r * PK, PAINT.g * PK, PAINT.b * PK];
  for (let j = 0; j < rows.length - 1; j++) {
    if (skip(j)) continue;
    const r = rows[j], s = rows[j + 1], kk = r.s.k, mk = r.s.mk || 0;
    if (kk !== 'asphalt' && kk !== 'concrete' && kk !== 'unknown') continue;
    if (mk >= 1 && r.h >= 2.4) {
      const ph = r.m % 12;
      if (ph < 3.55) quad(r, s, 0, Math.min(1, (3.55 - ph) / DS), -.066, .066, paint, .004);
    }
    if (mk >= 2 && r.h >= 3) quad(r, s, 0, 1, r.h - .38, r.h - .26, paint, .004), quad(r, s, 0, 1, -r.h + .26, -r.h + .38, paint, .004);
    if (kk === 'concrete') { const e = (Math.ceil(r.m / 5 + 1e-6) * 5 - r.m) / DS; if (e < .96) quad(r, s, e, e + .04, -r.h, r.h, [.8, .8, .78], .003); }
  }
  // berm + talud + rok, beide kanten (gravel naast verharde wegen, gras-bruin naast onverharde)
  const gp = [], guv = [], gi = [], nS = SHOULDER.length;
  for (const side of [-1, 1]) {
    const b0 = gp.length / 3;
    rows.forEach(r => {
      for (const [o, dy] of SHOULDER) { const oo = (r.h + o) * side; gp.push(r.x - ox + r.rx * oo, r.y + lift + dy, r.z - oz + r.rz * oo); guv.push((r.h + o) / 2.5, (r.m % 1000) / 2.5); }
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
  let road = null;
  if (groups.size) {
    const idx = [], order = [...groups.keys()].sort((a, b) => a - b);
    road = geo(rp, ruv, [], rc);
    for (const mi of order) { const g = groups.get(mi); road.addGroup(idx.length, g.length, mi); for (const v of g) idx.push(v); }
    road.setIndex(idx); road.computeVertexNormals();
  }
  let cx = 0, cz = 0; rows.forEach(r => { cx += r.x; cz += r.z; }); cx /= rows.length; cz /= rows.length;
  return {k, ox, oz, cx, cz, empty: !road, road, gravel: gi.length ? geo(gp, guv, gi) : null};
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
