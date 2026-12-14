/* Velo World v2 — wegdek langs de route (uit OpenStreetMap, zie js/osm.js).
 *
 * surfaceModel(runs, len): per meter het wegdek, de (afgevlakte) halve breedte en de markering.
 * Zonder gegevens: overal de vroegere standaardweg (asfalt, 6,8 m, middenstreep).
 * surfaceMaterials(): eigen texturen (kasseien, betonplaten, klinkers), lokaal getekend met een vaste
 * zaadwaarde: geen externe beelden, geen Math.random.
 */
import * as THREE from '../../lib/three/three.module.min.js';
import {random} from './materials.js';

export const DEFAULT = {k: 'asphalt', w: 6.8, mk: 1};
const MINH = 1.1, MAXH = 4.4, RES = 2, SMOOTH = 8;
// welk materiaal (index in de materiaallijst van de weg) per wegdek
export const MAT_OF = {asphalt: 0, cycle: 0, concrete: 0, unknown: 0, sett: 1, plates: 2, paving: 3, gravel: 4, dirt: 5};

export function surfaceModel(runs, len) {
  const R = runs && runs.length ? runs : [{a: 0, b: len, ...DEFAULT}];
  const n = Math.max(2, Math.ceil(len / RES) + 2), raw = new Float32Array(n), half = new Float32Array(n);
  let q = 0;
  const at = m => {
    if (m < R[q].a) q = 0;
    while (q < R.length - 1 && R[q].b <= m) q++;
    return R[q];
  };
  for (let i = 0; i < n; i++) { q = Math.min(q, R.length - 1); const r = at(i * RES); raw[i] = Math.max(MINH, Math.min(MAXH, (r.w || DEFAULT.w) / 2)); }
  const w = Math.round(SMOOTH / RES);
  for (let i = 0; i < n; i++) { let s = 0, c = 0; for (let k = Math.max(0, i - w); k <= Math.min(n - 1, i + w); k++) { s += raw[k]; c++; } half[i] = s / c; }
  q = 0;
  return {
    has: !!(runs && runs.length),
    at: m => { q = Math.min(q, R.length - 1); return at(Math.max(0, Math.min(len, m))); },
    half: m => { const f = Math.max(0, Math.min(n - 1.001, m / RES)), i = Math.floor(f); return half[i] + (half[i + 1] - half[i]) * (f - i); },
    kinds: new Set(R.map(r => r.k))
  };
}

/* ---------- texturen ---------- */
function canvas(w, h = w) { const c = document.createElement('canvas'); c.width = w; c.height = h; return [c, c.getContext('2d')]; }
function tex(cv, rx, ry) {
  const t = new THREE.CanvasTexture(cv); t.colorSpace = THREE.SRGBColorSpace; t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.anisotropy = 4; t.repeat.set(rx, ry); return t;
}
function grain(c, w, h, r, n, a) { for (let i = 0; i < n; i++) { c.fillStyle = r() > .5 ? `rgba(255,255,255,${a})` : `rgba(0,0,0,${a})`; c.fillRect(r() * w, r() * h, 1 + r() * 2, 1 + r() * 2); } }
/* kasseien: 2 × 2 m, rijen dwars op de weg, stenen ±20 × 15 cm, verspringende voegen */
function setts() {
  const S = 512, px = S / 2, [cv, c] = canvas(S), r = random(4242);
  c.fillStyle = '#4a4740'; c.fillRect(0, 0, S, S);
  const rows = Math.round(2 / .15), rh = S / rows;
  for (let j = 0; j < rows; j++) {
    let x = -r() * .2 * px;
    while (x < S) {
      const w = (.16 + r() * .08) * px, t = r(), y = j * rh;
      const base = t < .6 ? [104, 103, 99] : t < .85 ? [108, 101, 92] : [92, 94, 97];
      const v = (r() - .5) * 18, col = base.map(z => Math.round(z + v));
      for (const dx of [0, -S, S]) {
        const x0 = x + dx + 1.6, y0 = y + 1.6, ww = w - 3.2, hh = rh - 3.2;
        if (x0 > S || x0 + ww < 0) continue;
        const g = c.createLinearGradient(0, y0, 0, y0 + hh);
        g.addColorStop(0, `rgb(${col.map(z => z + 22).join(',')})`); g.addColorStop(.45, `rgb(${col.join(',')})`); g.addColorStop(1, `rgb(${col.map(z => z - 26).join(',')})`);
        c.fillStyle = g; c.beginPath();
        if (c.roundRect) c.roundRect(x0, y0, ww, hh, 5); else c.rect(x0, y0, ww, hh);
        c.fill();
        c.fillStyle = 'rgba(255,255,240,.10)'; c.fillRect(x0 + ww * .2, y0 + 2, ww * .5, 2);   // glimmend gesleten bovenvlak
      }
      x += w;
    }
  }
  grain(c, S, S, r, 5000, .06);
  return cv;
}
/* betonplaten: 4 m breed × 5 m lang, voeg op de weg-as en dwars om de 5 m */
function plates() {
  const W = 410, H = 512, [cv, c] = canvas(W, H), r = random(808);
  c.fillStyle = '#9c9b94'; c.fillRect(0, 0, W, H);
  for (let i = 0; i < 9000; i++) { const v = r(); c.fillStyle = `rgba(${v > .5 ? '255,255,250' : '40,40,36'},${.04 + r() * .05})`; c.fillRect(r() * W, r() * H, 1 + r() * 3, 1 + r() * 3); }
  for (let i = 0; i < 7; i++) { c.fillStyle = `rgba(60,58,50,${.05 + r() * .06})`; c.beginPath(); c.ellipse(r() * W, r() * H, 20 + r() * 60, 10 + r() * 40, r() * 3, 0, 7); c.fill(); }
  c.strokeStyle = 'rgba(40,38,34,.55)'; c.lineWidth = 1.2;
  for (let i = 0; i < 3; i++) { let x = r() * W, y = r() * H; c.beginPath(); c.moveTo(x, y); for (let k = 0; k < 6; k++) { x += (r() - .5) * 40; y += r() * 30; c.lineTo(x, y); } c.stroke(); }
  c.fillStyle = '#3b3934'; c.fillRect(0, 0, 3, H); c.fillRect(W / 2 - 1.5, 0, 3, H); c.fillRect(0, 0, W, 3);   // voegen
  c.fillStyle = 'rgba(30,30,26,.35)'; c.fillRect(3, 3, W, 4);
  return cv;
}
/* klinkers: 1 × 1 m, halfsteens verband, 20 × 10 cm */
function paving() {
  const S = 256, [cv, c] = canvas(S), r = random(1717), bw = S / 5, bh = S / 10;
  c.fillStyle = '#5b4d44'; c.fillRect(0, 0, S, S);
  for (let j = 0; j < 10; j++) for (let i = -1; i < 6; i++) {
    const x = i * bw + (j % 2) * bw / 2, v = (r() - .5) * 30, t = r();
    const col = t < .7 ? [146 + v, 94 + v * .7, 72 + v * .5] : [120 + v, 112 + v, 104 + v];
    c.fillStyle = `rgb(${col.map(Math.round).join(',')})`; c.fillRect(x + 1.2, j * bh + 1.2, bw - 2.4, bh - 2.4);
  }
  grain(c, S, S, r, 2500, .07);
  return cv;
}

/* materiaallijst voor de weg; alles met vertexkleuren (slijtage, rood fietspad, sporen) */
export function surfaceMaterials(mats, kinds) {
  mats.road.map.repeat.set(.2, .2);                    // uv in meter
  const lm = map => new THREE.MeshLambertMaterial({map, vertexColors: true});
  const out = [mats.road];
  out[1] = kinds.has('sett') ? lm(tex(setts(), .5, .5)) : mats.road;
  out[2] = kinds.has('plates') ? lm(tex(plates(), .25, .2)) : mats.road;
  out[3] = kinds.has('paving') ? lm(tex(paving(), 1, 1)) : mats.road;
  out[4] = kinds.has('gravel') ? lm(tex(mats.gravel.map.image, .4, .4)) : mats.road;
  out[5] = kinds.has('dirt') ? lm(tex(mats.bare.map.image, .3, .3)) : mats.road;
  out.forEach((m, i) => { if (m !== mats.road) m.name = 'wegdek ' + i; });
  return out;
}
