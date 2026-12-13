/* Velo World v2 — plaatsing van objecten.
 *
 * 1. planRoute: één keer per route, goedkope records (geen geometrie) langs de weg: huizen, boerderijen,
 *    kapellen, bomenrijen, hagen, losse bomen, boomgaarden, afsluitingen, kerken en molens.
 *    Altijd in routevolgorde met een vaste seed → dezelfde route geeft dezelfde wereld.
 * 2. tileTrees: losse bomen en bosjes per terreintegel op een vast wereldrooster (onafhankelijk van
 *    de laadvolgorde).
 * Alles wordt getoetst aan de afstand tot élke weg (ook andere delen van de route) en aan de
 * bouwplateaus, zodat niets op of naast de weg in de weg staat.
 */
import {random} from './materials.js';
import {STEP, pointAt} from './route.js';
import {TILE, fbm, hash} from './terrain.js';

const KEYOFF = 32768, key = (ix, iz) => (ix + KEYOFF) * 65536 + (iz + KEYOFF);
const DIMS = {barn: [12.5, 8.3], farm: [12.1, 7.5], chapel: [3.9, 5.2], house: [9.3, 7.5]};

export function planRoute(C, G) {
  const r = random(90417), rr = (a, b) => a + (b - a) * r();
  const houses = [], trees = [], fences = [], landmarks = [];
  const hgrid = new Map();                    // huizen per cel van 64 m (botsingen)
  const near = (x, z, R) => {
    for (let ix = Math.floor((x - R) / 64); ix <= Math.floor((x + R) / 64); ix++)
      for (let iz = Math.floor((z - R) / 64); iz <= Math.floor((z + R) / 64); iz++) {
        const a = hgrid.get(key(ix, iz)); if (a) for (const h of a) if (Math.hypot(h.x - x, h.z - z) < R + h.rad) return true;
      }
    return false;
  };
  const P = {}, at = (m, off) => { pointAt(C, m, P); return {x: P.x - P.tz * off, z: P.z + P.tx * off, tx: P.tx, tz: P.tz, i: P.i}; };
  const dupAt = m => C.dup[Math.min(C.n - 1, Math.round(m / STEP))];
  function house(type, m, side, off, scale = 1) {
    const p = at(m, side * off), [w0, d0] = DIMS[type], w = w0 * scale, d = d0 * scale, rad = Math.hypot(w, d) / 2;
    if (dupAt(m) > .5) return null;
    if (G.roadDist(p.x, p.z, off + 12) < off - 2 - (type === 'chapel' ? 0 : 1)) return null;   // andere weg te dichtbij
    if (G.roadDist(p.x, p.z, rad + 8) < rad + 5.5) return null;
    if (near(p.x, p.z, rad + 4)) return null;
    // gevel (+Z lokaal) naar de weg
    const rot = Math.atan2(P.tz * side, -P.tx * side);
    const h = {type, x: p.x, z: p.z, rot, scale, w, d, rad, seed: Math.floor(rr(1, 1e4))};
    h.h = G.raw(p.x, p.z).h; h.y = h.h - .055;
    G.addPad({x: h.x, z: h.z, w, d, rot, h: h.h});
    houses.push(h);
    const k = key(Math.floor(h.x / 64), Math.floor(h.z / 64)); let a = hgrid.get(k); if (!a) hgrid.set(k, a = []); a.push(h);
    return h;
  }
  const treeOk = (x, z, min = 7.5) => G.roadDist(x, z, min + 1) >= min && !near(x, z, 2.5);
  function tree(kind, x, z, scale) { if (treeOk(x, z, kind === 'hedge' ? 6.2 : 7.5)) trees.push({kind, x, z, scale, rot: r() * 6.283, variant: r() < .5 ? 0 : 1}); }

  for (let m = 30; m < C.len - 30; m += 45) {
    const p = at(m, 0), vil = fbm(p.x / 1400 + 3.1, p.z / 1400 - 1.7, 3);
    for (const side of [-1, 1]) {
      const q = r();
      if (vil > .16 ? q < .42 : q < .022) house(vil > .16 && r() < .93 ? 'house' : 'chapel', m + rr(-8, 8), side, rr(15.5, 22), rr(.92, 1.05));
      else if (q > .985 && vil < .1) {                 // boerderij met schuur, boomgaard en afsluiting
        const off = rr(27, 38), f = house('farm', m, side, off);
        if (f) {
          house('barn', m + 19, side, off + rr(-2, 4));
          for (let i = 0; i < 3; i++) for (let j = 0; j < 4; j++) { const o = at(m - 20 - i * 9, side * (off + 12 + j * 8.5)); tree('apple', o.x, o.z, rr(.74, .93)); }
          const pts = []; for (let k = -40; k <= 40; k += 3.7) { const o = at(m + k, side * 9.6); if (dupAt(m + k) < .5 && G.roadDist(o.x, o.z, 9) > 8.6) pts.push(o); else if (pts.length) break; }
          if (pts.length > 3) fences.push(pts);
        }
      }
    }
  }
  // rijen populieren en hagen, losse knotwilgen/eiken langs de weg
  for (let m = 0; m < C.len; m += 300) {
    const q = r(), side = r() < .5 ? -1 : 1, len = rr(120, 360);
    if (q < .18) { const off = rr(8.9, 10); for (let k = 0; k < len; k += 12.9) { const o = at(m + k, side * (off + rr(-.4, .5))); if (dupAt(m + k) < .5) tree('poplar', o.x, o.z, rr(.7, .97)); } }
    else if (q < .3) { const off = rr(11, 15); for (let k = 0; k < len; k += 3) { const o = at(m + k, side * (off + Math.sin(k * .035) * 1.6)); if (dupAt(m + k) < .5) tree('hedge', o.x, o.z, rr(.85, 1.12)); } }
    for (let k = 0; k < 300; k += 30) if (r() < .38) { const s2 = r() < .5 ? -1 : 1, o = at(m + k, s2 * rr(9.4, 12.8)); if (dupAt(m + k) < .5) tree(r() < .4 ? 'willow' : 'oak', o.x, o.z, rr(.7, .99)); }
  }
  // kerktorens en molens: herkenningspunten op afstand
  for (let m = 1200; m < C.len; m += 2600) {
    if (r() < .45) continue;
    const side = r() < .5 ? -1 : 1, off = rr(140, 420), p = at(m, side * off);
    if (G.roadDist(p.x, p.z, 70) < 60) continue;
    const kind = fbm(p.x / 1400 + 3.1, p.z / 1400 - 1.7, 3) > .1 ? 'kerk' : 'windmolen';
    const l = {kind, x: p.x, z: p.z, rot: r() * 6.283, seed: Math.floor(rr(1, 1e4)), rad: kind === 'kerk' ? 14 : 8};
    l.h = G.raw(p.x, p.z).h; G.addPad({x: l.x, z: l.z, w: l.rad * 1.6, d: l.rad * 1.6, rot: l.rot, h: l.h});
    landmarks.push(l);
  }
  // per tegel bundelen
  const byTile = new Map(), put = (o, list) => {
    const k = key(Math.floor(o.x / TILE), Math.floor((o.z ?? o[0].z) / TILE)); let t = byTile.get(k);
    if (!t) byTile.set(k, t = {houses: [], trees: [], fences: [], landmarks: []}); t[list].push(o);
  };
  houses.forEach(h => put(h, 'houses')); trees.forEach(t => put(t, 'trees')); landmarks.forEach(l => put(l, 'landmarks'));
  fences.forEach(f => { const k = key(Math.floor(f[0].x / TILE), Math.floor(f[0].z / TILE)); let t = byTile.get(k); if (!t) byTile.set(k, t = {houses: [], trees: [], fences: [], landmarks: []}); t.fences.push(f); });
  const padHit = (x, z, m = 2) => near(x, z, m);
  return {byTile, padHit, count: {houses: houses.length, trees: trees.length, landmarks: landmarks.length}, tileOf: (ix, iz) => byTile.get(key(ix, iz))};
}

/* losse bomen en bosjes op een vast rooster van 16 m */
const WOOD = ['oak', 'oak', 'birch', 'poplar', 'oak', 'birch'], LOOSE = ['oak', 'willow', 'birch', 'apple', 'oak'];
export function tileTrees(G, plan, ix, iz) {
  const out = [], S = 16, n = TILE / S;
  for (let a = 0; a < n; a++) for (let b = 0; b < n; b++) {
    const cx = ix * n + a, cz = iz * n + b, h = hash(cx * 3 + 1, cz * 7 - 5);
    const x = (cx + .15 + .7 * hash(cx, cz * 13 + 2)) * S, z = (cz + .15 + .7 * hash(cx * 11 - 4, cz)) * S;
    const wood = fbm(x / 650 + 11, z / 650 - 7, 3);
    if (h > (wood > .3 ? .8 : wood > .2 ? .25 : .06)) continue;
    if (G.roadDist(x, z, 14) < 12.5 || plan.padHit(x, z, 3)) continue;
    const k = hash(cx * 5 + 9, cz * 3 - 1), kinds = wood > .2 ? WOOD : LOOSE;
    out.push({kind: kinds[Math.floor(k * kinds.length)], x, z, scale: .68 + .5 * hash(cx - 3, cz + 8), rot: hash(cx + 2, cz - 9) * 6.283, variant: k * 7 % 1 < .5 ? 0 : 1});
  }
  return out;
}
