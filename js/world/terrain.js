/* Velo World v2 — terrein: hoogtefunctie, tegels met detailniveaus en akkershader.
 *
 * De hoogte is een zuivere functie van (x, z) + de route, zodat aangrenzende tegels en elk detailniveau
 * exact op elkaar aansluiten en dezelfde route altijd hetzelfde landschap geeft.
 *  - Nabij de weg volgt de grond de weg (net eronder), met een berm en een ondiepe greppel.
 *  - Verder weg: een "regionale" hoogte (gewogen gemiddelde van de weghoogtes in de buurt) + glooiing.
 *  - Een kegel onder elk wegsegment houdt de grond altijd onder élke weg (kruisingen, haarspeldbochten).
 */
import * as THREE from '../../lib/three/three.module.min.js';
import {roadDist} from './route.js';

export const TILE = 256;                               // tegelgrootte (m)
export const LODS = [4, 8, 16, 32];                    // rasterafstand per detailniveau (m)
const LAT = 64, NEAR_R = 60, KEYOFF = 32768;
const key = (ix, iz) => (ix + KEYOFF) * 65536 + (iz + KEYOFF);

/* ruis (deterministisch) */
const hash = (x, y) => { let h = Math.imul(x | 0, 374761393) ^ Math.imul(y | 0, 668265263); h = Math.imul(h ^ (h >>> 13), 1274126177); return ((h ^ (h >>> 16)) >>> 0) / 4294967296; };
function vnoise(x, y) {
  const xi = Math.floor(x), yi = Math.floor(y), xf = x - xi, yf = y - yi, u = xf * xf * (3 - 2 * xf), v = yf * yf * (3 - 2 * yf);
  const a = hash(xi, yi), b = hash(xi + 1, yi), c = hash(xi, yi + 1), d = hash(xi + 1, yi + 1);
  return (a + (b - a) * u + (c - a) * v + (a - b - c + d) * u * v) * 2 - 1;
}
export const fbm = (x, y, o = 4) => { let s = 0, a = .5, f = 1; for (let i = 0; i < o; i++) { s += a * vnoise(x * f + i * 17.3, y * f - i * 9.1); f *= 2.03; a *= .5; } return s; };
export const sstep = (a, b, x) => { const t = Math.max(0, Math.min(1, (x - a) / (b - a))); return t * t * (3 - 2 * t); };
export {hash};

export function makeGround(C) {
  const {X, Y, Z} = C, cells = C.index.cells, lat = new Map();
  const pads = new Map();                               // bouwplateaus, per cel van 64 m
  /* regionale hoogte + grove wegafstand op een vast rooster van 64 m (gecachet) */
  function lattice(ix, iz) {
    const k = key(ix, iz); let v = lat.get(k); if (v) return v;
    const x = ix * LAT, z = iz * LAT, R = 700; let sw = .02, sy = .02 * C.mean, dmin = 1200;
    C.coarse.each(x, z, R, i => {
      const d = Math.hypot(X[i] - x, Z[i] - z); if (d < dmin) dmin = d;
      if (d < R) { const q = 1 - (d / R) ** 2, w = q * q; sw += w; sy += w * Y[i]; }
    });
    v = [sy / sw, dmin]; lat.set(k, v); return v;
  }
  function regional(x, z, out) {
    const fx = x / LAT, fz = z / LAT, ix = Math.floor(fx), iz = Math.floor(fz), u = fx - ix, w = fz - iz;
    const a = lattice(ix, iz), b = lattice(ix + 1, iz), c = lattice(ix, iz + 1), d = lattice(ix + 1, iz + 1);
    out[0] = (a[0] * (1 - u) + b[0] * u) * (1 - w) + (c[0] * (1 - u) + d[0] * u) * w;
    out[1] = (a[1] * (1 - u) + b[1] * u) * (1 - w) + (c[1] * (1 - u) + d[1] * u) * w;
  }
  const reg = [0, 0], res = {h: 0, d: 0};
  /* hoogte zonder bouwplateaus; vult res.h en res.d (afstand tot de weg) */
  function raw(x, z) {
    // nabije wegsegmenten
    let dmin = NEAR_R, cone = Infinity, cnt = 0;
    const ax = Math.floor((x - NEAR_R) / 32), bx = Math.floor((x + NEAR_R) / 32), az = Math.floor((z - NEAR_R) / 32), bz = Math.floor((z + NEAR_R) / 32);
    for (let cx = ax; cx <= bx; cx++) for (let cz = az; cz <= bz; cz++) {
      const L = cells.get(key(cx, cz)); if (!L) continue;
      for (let q = 0; q < L.length; q++) {
        const i = L[q], x0 = X[i], z0 = Z[i], dx = X[i + 1] - x0, dz = Z[i + 1] - z0, l2 = dx * dx + dz * dz || 1;
        let t = ((x - x0) * dx + (z - z0) * dz) / l2; t = t < 0 ? 0 : t > 1 ? 1 : t;
        const ex = x0 + dx * t - x, ez = z0 + dz * t - z, d = Math.sqrt(ex * ex + ez * ez);
        if (d >= NEAR_R) continue;
        const y = Y[i] + (Y[i + 1] - Y[i]) * t;
        if (cnt < 512) { TD[cnt] = d; TY[cnt] = y; cnt++; }
        if (d < dmin) dmin = d;
        const c = y - .12 + .6 * Math.max(0, d - 4.6); if (c < cone) cone = c;
      }
    }
    regional(x, z, reg);
    const d = cnt ? dmin : Math.max(NEAR_R, reg[1]);
    const amp = sstep(10, 160, d) * (4.5 + Math.min(d, 900) * .028);
    let far = reg[0] + amp * (fbm(x / 520, z / 520) + .3) + sstep(12, 60, d) * 2.2 * fbm(x / 140 + 5, z / 140 + 9, 2)
      + sstep(450, 1100, d) * 22 * Math.max(0, fbm(x / 1500 + 40, z / 1500 - 30, 3) + .25);
    let h = far;
    if (cnt) {
      let sw = 0, sy = 0;
      for (let q = 0; q < cnt; q++) { const w = Math.exp(-(TD[q] - dmin) / 3); sw += w; sy += w * TY[q]; }
      const near = sy / sw - .1 - .38 * Math.exp(-(((d - 6.8) / 1.6) ** 2));
      const t = sstep(9, 55, d);
      h = Math.min(near * (1 - t) + far * t, cone);
    }
    res.h = h; res.d = d; return res;
  }
  /* bouwplateau: grond rond een gebouw vlak op één hoogte */
  function addPad(p) {
    const r = Math.hypot(p.w, p.d) / 2 + 8;
    for (let ix = Math.floor((p.x - r) / 64); ix <= Math.floor((p.x + r) / 64); ix++)
      for (let iz = Math.floor((p.z - r) / 64); iz <= Math.floor((p.z + r) / 64); iz++) {
        const k = key(ix, iz); let a = pads.get(k); if (!a) pads.set(k, a = []); a.push(p);
      }
  }
  function sample(x, z) {
    raw(x, z);
    const L = pads.get(key(Math.floor(x / 64), Math.floor(z / 64)));
    if (L && res.d > 8.7) for (const p of L) {
      const dx = x - p.x, dz = z - p.z, c = Math.cos(p.rot), s = Math.sin(p.rot), lx = dx * c - dz * s, lz = dx * s + dz * c;
      const e = Math.max(Math.abs(lx) - p.w / 2 - 1.2, Math.abs(lz) - p.d / 2 - 1.2);
      if (e < 6) res.h = p.h + (res.h - p.h) * sstep(0, 6, e);
    }
    return res;
  }
  const height = (x, z) => sample(x, z).h;
  return {raw, sample, height, addPad, roadDist: (x, z, r) => roadDist(C, x, z, r)};
}
const TD = new Float64Array(512), TY = new Float64Array(512);

/* Eén terreintegel als generator: bouwt rij per rij, zodat de bouw over frames verdeeld kan worden.
 * Resultaat: {geometry, ix, iz, lod, x0, z0, surf(x,z)} met lokale coördinaten (oorsprong = tegelhoek). */
export function* tileJob(G, ix, iz, lod) {
  const s = LODS[lod], N = TILE / s, W = N + 3, x0 = ix * TILE, z0 = iz * TILE;
  const H = new Float32Array(W * W), D = new Float32Array(W * W);
  for (let r = 0; r < W; r++) {
    for (let c = 0; c < W; c++) { const q = G.sample(x0 + (c - 1) * s, z0 + (r - 1) * s); H[r * W + c] = q.h; D[r * W + c] = q.d; }
    if ((r & 3) === 3) yield;
  }
  const nv = (N + 1) * (N + 1), sk = 4 * (N + 1), pos = new Float32Array((nv + sk) * 3), nor = new Float32Array((nv + sk) * 3), rd = new Float32Array(nv + sk);
  let k = 0;
  for (let r = 0; r <= N; r++) for (let c = 0; c <= N; c++, k++) {
    const g = (r + 1) * W + c + 1, h = H[g];
    pos[k * 3] = c * s; pos[k * 3 + 1] = h; pos[k * 3 + 2] = r * s;
    const nx = H[g - 1] - H[g + 1], nz = H[g - W] - H[g + W], ny = 2 * s, l = Math.hypot(nx, ny, nz);
    nor[k * 3] = nx / l; nor[k * 3 + 1] = ny / l; nor[k * 3 + 2] = nz / l; rd[k] = D[g];
  }
  // rokken langs de randen tegen kieren tussen detailniveaus
  const edge = [];
  for (let c = 0; c <= N; c++) edge.push(c);                       // boven (r=0)
  for (let r = 0; r <= N; r++) edge.push(r * (N + 1) + N);         // rechts
  for (let c = N; c >= 0; c--) edge.push(N * (N + 1) + c);         // onder
  for (let r = N; r >= 0; r--) edge.push(r * (N + 1));             // links
  const skirt = 2 + s * .25;
  for (let e = 0; e < edge.length; e++) {
    const a = edge[e], b = nv + e;
    pos[b * 3] = pos[a * 3]; pos[b * 3 + 1] = pos[a * 3 + 1] - skirt; pos[b * 3 + 2] = pos[a * 3 + 2];
    nor[b * 3] = nor[a * 3]; nor[b * 3 + 1] = nor[a * 3 + 1]; nor[b * 3 + 2] = nor[a * 3 + 2]; rd[b] = rd[a];
  }
  const idx = new Uint16Array(N * N * 6 + 4 * N * 6); let q = 0;
  for (let r = 0; r < N; r++) for (let c = 0; c < N; c++) {
    const a = r * (N + 1) + c, b = a + 1, cc = a + N + 1, d = cc + 1;
    idx[q++] = a; idx[q++] = cc; idx[q++] = b; idx[q++] = b; idx[q++] = cc; idx[q++] = d;
  }
  for (let side = 0; side < 4; side++) for (let i = 0; i < N; i++) {
    const e = side * (N + 1) + i, a = edge[e], b = edge[e + 1], a2 = nv + e, b2 = nv + e + 1;
    idx[q++] = a; idx[q++] = b; idx[q++] = a2; idx[q++] = b; idx[q++] = b2; idx[q++] = a2;
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  g.setAttribute('normal', new THREE.BufferAttribute(nor, 3));
  g.setAttribute('rd', new THREE.BufferAttribute(rd, 1));
  g.setIndex(new THREE.BufferAttribute(idx, 1));
  g.computeBoundingSphere(); g.computeBoundingBox();
  // hoogte van het getekende oppervlak (zelfde driehoeken als het raster) om objecten op te zetten
  const surf = (x, z) => {
    const fx = Math.max(0, Math.min(N - 1e-6, (x - x0) / s)), fz = Math.max(0, Math.min(N - 1e-6, (z - z0) / s));
    const c = Math.floor(fx), r = Math.floor(fz), u = fx - c, v = fz - r, h = (rr, cc) => H[(rr + 1) * W + cc + 1];
    const a = h(r, c), b = h(r, c + 1), cc = h(r + 1, c), d = h(r + 1, c + 1);
    return u + v <= 1 ? a + (b - a) * u + (cc - a) * v : d + (cc - d) * (1 - u) + (b - d) * (1 - v);
  };
  return {geometry: g, ix, iz, lod, x0, z0, surf};
}

/* Eén materiaal voor alle terreintegels: per pixel kiest de shader het perceel (weide, tarwe, ploeg,
 * maïs, stoppels, koolzaad) met eigen zaairichting; bermgras langs de weg; slagen gras tussen percelen.
 * Texturen = de procedurale kaarten van materials.js, samen in één texture-array. */
export function makeTerrainMaterial(mats, {size = 512} = {}) {
  const src = [mats.grass, mats.fields.meadow, mats.fields.wheat, mats.fields.plough, mats.fields.maize, mats.fields.stubble, mats.fields.rape].map(m => m.map.image);
  const L = src.length, data = new Uint8Array(size * size * 4 * L);
  const cv = document.createElement('canvas'); cv.width = cv.height = size;
  const ctx = cv.getContext('2d', {willReadFrequently: true});
  src.forEach((im, i) => { ctx.clearRect(0, 0, size, size); ctx.drawImage(im, 0, 0, size, size); data.set(ctx.getImageData(0, 0, size, size).data, i * size * size * 4); });
  const tex = new THREE.DataArrayTexture(data, size, size, L);
  tex.colorSpace = THREE.SRGBColorSpace; tex.wrapS = tex.wrapT = THREE.RepeatWrapping;
  tex.generateMipmaps = true; tex.minFilter = THREE.LinearMipmapLinearFilter; tex.magFilter = THREE.LinearFilter; tex.anisotropy = 4;
  tex.needsUpdate = true;
  const mat = new THREE.MeshLambertMaterial({color: '#ffffff'});
  mat.name = 'Velo World terrein';
  const uniforms = {uFields: {value: tex}, uTile: {value: [4, 8, 6.5, 6.6, 5.4, 8, 8]}};
  mat.onBeforeCompile = sh => {
    Object.assign(sh.uniforms, uniforms);
    sh.vertexShader = sh.vertexShader
      .replace('#include <common>', '#include <common>\nattribute float rd;\nvarying float vRd;\nvarying vec2 vW;')
      .replace('#include <begin_vertex>', '#include <begin_vertex>\nvRd = rd;\nvW = (modelMatrix * vec4(transformed, 1.0)).xz;');
    sh.fragmentShader = sh.fragmentShader
      .replace('#include <common>', `#include <common>
uniform highp sampler2DArray uFields;
uniform float uTile[7];
varying float vRd;
varying vec2 vW;
float vh(vec2 p){ p = fract(p * vec2(123.34, 456.21)); p += dot(p, p + 45.32); return fract(p.x * p.y); }
vec3 fieldTex(float layer, vec2 q, vec2 dx, vec2 dy, bool swap){
  float t = uTile[int(layer)];
  vec2 uv = swap ? q.yx : q; vec2 gx = swap ? dx.yx : dx; vec2 gy = swap ? dy.yx : dy;
  return textureGrad(uFields, vec3(uv / t, layer), gx / t, gy / t).rgb;
}`)
      .replace('#include <map_fragment>', `
  {
    const float A = 0.42;
    vec2 q = mat2(cos(A), sin(A), -sin(A), cos(A)) * vW;
    q += vec2(7.0 * sin(q.y * 0.0131 + 1.3), 6.0 * sin(q.x * 0.0117 + 0.4));
    vec2 qx = dFdx(q), qy = dFdy(q);
    float row = floor(q.y / 118.0);
    float cx = (q.x + vh(vec2(row, 7.1)) * 190.0) / 190.0, col = floor(cx);
    vec2 lc = vec2(fract(cx) * 190.0, fract(q.y / 118.0) * 118.0);
    float split = step(0.55, vh(vec2(col + 17.0, row - 3.0)));
    float sub = split * step(95.0, lc.x);
    float w = mix(190.0, 95.0, split); lc.x -= sub * 95.0;
    float h = vh(vec2(col * 2.0 + sub, row));
    float layer = h < 0.34 ? 1.0 : 2.0 + min(4.0, floor((h - 0.34) / 0.66 * 5.0));
    float edge = min(min(lc.x, w - lc.x), min(lc.y, 118.0 - lc.y));
    vec3 col3 = fieldTex(layer, q, qx, qy, split < 0.5);
    float margin = 1.0 - smoothstep(1.6, 2.6, edge);
    float verge = 1.0 - smoothstep(10.5, 13.0, vRd);
    float g = max(margin, verge);
    if (g > 0.0) {
      vec3 grass = fieldTex(0.0, vW, dFdx(vW), dFdy(vW), false) * mix(0.86, 1.0, verge);
      col3 = mix(col3, grass, g);
    }
    float tint = 0.94 + 0.06 * sin(vW.x * 0.10 + vW.y * 0.07) * cos(vW.y * 0.08 - vW.x * 0.073) + 0.08 * sin(vW.x * 0.022 + vW.y * 0.017);
    tint *= mix(1.0, 0.92 + 0.16 * h, 1.0 - g);
    diffuseColor.rgb *= col3 * vec3(tint, tint, tint * 0.97);
  }`);
  };
  mat.customProgramCacheKey = () => 'velo-terrain-v1';
  return {material: mat, texture: tex};
}
