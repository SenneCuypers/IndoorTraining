/* Rollenroutes – virtuele wereld (3D, Three.js)
 *
 * Bouwt uit één route automatisch een low-poly landschap: weg die echt stijgt en daalt,
 * velden, bomen, dorpjes, bogen bij start / klim / top / finish, hellingbordjes en km-paaltjes.
 *
 *   const w = createWorld(canvas, route)
 *   route = {name, pts:[[lat,lon,ele]], d:[m], e:[m], g:[%], len, climbs:[{nr,a,b,len,gain,avg,max}], colorFor:g=>'#rrggbb'}
 *   w.update({m, speed, cadence, g, ghostM, dt})   // m = afgelegde meters, speed m/s, cadence rpm
 *   w.setCamera('achter' | 'zij' | 'hoog')
 *   w.resize(); w.dispose()
 */
import * as THREE from '../lib/three/three.module.min.js';

const VS = 1.3;     // hoogte iets overdrijven zodat bergop / bergaf duidelijk zichtbaar is
const HALF = 3.4;   // halve wegbreedte (m)
const STEP = 4;     // afstand tussen punten van de middenlijn (m)
const SHOULDER = 11;

/* ---------- ruis ---------- */
const hash = (x, y) => { let h = Math.imul(x | 0, 374761393) ^ Math.imul(y | 0, 668265263); h = Math.imul(h ^ (h >>> 13), 1274126177); return ((h ^ (h >>> 16)) >>> 0) / 4294967296; };
function vnoise(x, y) {
  const xi = Math.floor(x), yi = Math.floor(y), xf = x - xi, yf = y - yi, u = xf * xf * (3 - 2 * xf), v = yf * yf * (3 - 2 * yf);
  const a = hash(xi, yi), b = hash(xi + 1, yi), c = hash(xi, yi + 1), d = hash(xi + 1, yi + 1);
  return (a + (b - a) * u + (c - a) * v + (a - b - c + d) * u * v) * 2 - 1;
}
const fbm = (x, y, o = 4) => { let s = 0, a = .5, f = 1; for (let i = 0; i < o; i++) { s += a * vnoise(x * f + i * 17.3, y * f - i * 9.1); f *= 2.03; a *= .5; } return s; };
const sstep = (a, b, x) => { const t = Math.max(0, Math.min(1, (x - a) / (b - a))); return t * t * (3 - 2 * t); };
let seed = 1;
const rnd = () => { seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0; return seed / 4294967296; };
const nf1 = new Intl.NumberFormat('nl-BE', {maximumFractionDigits: 1, minimumFractionDigits: 1});

/* ---------- middenlijn: route om de 4 m, in meters, licht gladgestreken ---------- */
function centerline(R) {
  const lat0 = R.pts[0][0], lon0 = R.pts[0][1], kx = Math.cos(lat0 * Math.PI / 180) * 111320, kz = 110540;
  const n = Math.max(2, Math.floor(R.len / STEP) + 1);
  const X = new Float32Array(n), Z = new Float32Array(n), E = new Float32Array(n), Gr = new Float32Array(n);
  let j = 0;
  for (let i = 0; i < n; i++) {
    const m = Math.min(R.len, i * STEP);
    while (j < R.d.length - 2 && R.d[j + 1] < m) j++;
    const d0 = R.d[j], d1 = R.d[j + 1], f = d1 > d0 ? Math.max(0, Math.min(1, (m - d0) / (d1 - d0))) : 0;
    const L = (a, b) => a + (b - a) * f;
    X[i] = (L(R.pts[j][1], R.pts[j + 1][1]) - lon0) * kx;
    Z[i] = -(L(R.pts[j][0], R.pts[j + 1][0]) - lat0) * kz;
    E[i] = L(R.e[j], R.e[j + 1]);
    Gr[i] = L(R.g[j], R.g[j + 1]);
  }
  const smooth = (A, w, passes) => {
    for (let p = 0; p < passes; p++) {
      const B = A.slice();
      for (let i = 0; i < n; i++) { let s = 0, c = 0; for (let k = Math.max(0, i - w); k <= Math.min(n - 1, i + w); k++) { s += B[k]; c++; } A[i] = s / c; }
    }
  };
  smooth(X, 3, 2); smooth(Z, 3, 2); smooth(E, 2, 1);
  let lo = Infinity; for (let i = 0; i < n; i++) lo = Math.min(lo, E[i]);
  const Y = new Float32Array(n); for (let i = 0; i < n; i++) Y[i] = (E[i] - lo) * VS;
  const TX = new Float32Array(n), TZ = new Float32Array(n);
  for (let i = 0; i < n; i++) {
    const a = Math.max(0, i - 2), b = Math.min(n - 1, i + 2);
    let dx = X[b] - X[a], dz = Z[b] - Z[a]; const l = Math.hypot(dx, dz) || 1;
    TX[i] = dx / l; TZ[i] = dz / l;
  }
  return {n, X, Y, Z, E, G: Gr, TX, TZ};
}

/* ---------- hoogteveld rond de weg ---------- */
function terrain(C) {
  let x0 = Infinity, x1 = -Infinity, z0 = Infinity, z1 = -Infinity;
  for (let i = 0; i < C.n; i++) { x0 = Math.min(x0, C.X[i]); x1 = Math.max(x1, C.X[i]); z0 = Math.min(z0, C.Z[i]); z1 = Math.max(z1, C.Z[i]); }
  const M = 1800; x0 -= M; x1 += M; z0 -= M; z1 += M;
  const ext = Math.max(x1 - x0, z1 - z0), cell = Math.max(12, Math.min(45, ext / 330));
  const nx = Math.ceil((x1 - x0) / cell) + 1, nz = Math.ceil((z1 - z0) / cell) + 1, N = nx * nz;
  const near = new Int32Array(N).fill(-1), dist = new Float32Array(N).fill(1e9);
  const cx = k => x0 + (k % nx) * cell, cz = k => z0 + Math.floor(k / nx) * cell;
  const dTo = (k, s) => Math.hypot(cx(k) - C.X[s], cz(k) - C.Z[s]);
  const R = Math.ceil(30 / cell) + 1, low = new Float32Array(N).fill(Infinity), RB = HALF + SHOULDER + cell * 1.5, RBc = Math.ceil(RB / cell);
  for (let s = 0; s < C.n; s++) { // laagste weg in de buurt: het landschap blijft onder elke weg (ook bij haarspeldbochten)
    const ix = Math.round((C.X[s] - x0) / cell), iz = Math.round((C.Z[s] - z0) / cell);
    for (let a = -RBc; a <= RBc; a++) for (let b = -RBc; b <= RBc; b++) {
      const X = ix + a, Z = iz + b; if (X < 0 || Z < 0 || X >= nx || Z >= nz) continue;
      const k = Z * nx + X; if (C.Y[s] < low[k] && dTo(k, s) < RB) low[k] = C.Y[s];
    }
  }
  for (let s = 0; s < C.n; s++) {
    const ix = Math.round((C.X[s] - x0) / cell), iz = Math.round((C.Z[s] - z0) / cell);
    for (let a = -R; a <= R; a++) for (let b = -R; b <= R; b++) {
      const X = ix + a, Z = iz + b; if (X < 0 || Z < 0 || X >= nx || Z >= nz) continue;
      const k = Z * nx + X, d = dTo(k, s); if (d < dist[k]) { dist[k] = d; near[k] = s; }
    }
  }
  const relax = (k, k2) => { const s = near[k2]; if (s < 0) return; const d = dTo(k, s); if (d < dist[k]) { dist[k] = d; near[k] = s; } };
  for (let z = 0; z < nz; z++) for (let x = 0; x < nx; x++) {
    const k = z * nx + x;
    if (x > 0) relax(k, k - 1); if (z > 0) { relax(k, k - nx); if (x > 0) relax(k, k - nx - 1); if (x < nx - 1) relax(k, k - nx + 1); }
  }
  for (let z = nz - 1; z >= 0; z--) for (let x = nx - 1; x >= 0; x--) {
    const k = z * nx + x;
    if (x < nx - 1) relax(k, k + 1); if (z < nz - 1) { relax(k, k + nx); if (x < nx - 1) relax(k, k + nx + 1); if (x > 0) relax(k, k + nx - 1); }
  }
  const H = new Float32Array(N), flatR = cell + 18;
  for (let k = 0; k < N; k++) {
    const x = cx(k), z = cz(k), d = dist[k], base = C.Y[near[k]];
    const n1 = fbm(x / 520, z / 520), n2 = fbm(x / 1500 + 40, z / 1500 - 30, 3);
    const rise = sstep(flatR, flatR + 160, d) * (8 + Math.min(d, 900) * .045) * (n1 + .35);
    const far = sstep(600, 2000, d) * (30 + 80 * Math.max(0, n2 + .3));
    H[k] = Math.min(base - 1.1 + Math.max(-4, rise) + far, low[k] - 1.1);
  }
  const at = (x, z) => {
    const fx = Math.max(0, Math.min(nx - 1.001, (x - x0) / cell)), fz = Math.max(0, Math.min(nz - 1.001, (z - z0) / cell));
    const ix = Math.floor(fx), iz = Math.floor(fz), u = fx - ix, v = fz - iz, k = iz * nx + ix;
    return H[k] * (1 - u) * (1 - v) + H[k + 1] * u * (1 - v) + H[k + nx] * (1 - u) * v + H[k + nx + 1] * u * v;
  };
  const distAt = (x, z) => {
    const ix = Math.round((x - x0) / cell), iz = Math.round((z - z0) / cell);
    if (ix < 0 || iz < 0 || ix >= nx || iz >= nz) return 1e9;
    const s = near[iz * nx + ix]; return s < 0 ? 1e9 : Math.hypot(x - C.X[s], z - C.Z[s]);
  };
  return {x0, z0, nx, nz, cell, H, dist, near, at, distAt, bbox: [x0, x1, z0, z1]};
}

const FIELDS = ['#86ad5c', '#93b964', '#76a052', '#aabd60', '#d2c070', '#bfa268', '#9ab35a', '#6c9a4e', '#c9b77a', '#a3b864'];
/* akkers, hagen, veldwegen en bossen als één textuur over het hele landschap */
function groundTex(T) {
  const {bbox: [x0, x1, z0, z1]} = T, ex = x1 - x0, ez = z1 - z0;
  const W = Math.min(2048, Math.max(1024, Math.round(ex / 6))), H = Math.min(2048, Math.max(1024, Math.round(ez / 6)));
  const cv = document.createElement('canvas'); cv.width = W; cv.height = H;
  const ctx = cv.getContext('2d'), img = ctx.createImageData(W, H), px = img.data;
  const pal = FIELDS.map(h => { const c = new THREE.Color(h); return [c.r * 255, c.g * 255, c.b * 255]; });
  const HEDGE = [70, 110, 52], TRACK = [206, 192, 150], WOOD = [58, 98, 48], VERGE = [128, 166, 92];
  for (let r = 0; r < H; r++) {
    const z = z0 + (r + .5) / H * ez;
    for (let c = 0; c < W; c++) {
      const x = x0 + (c + .5) / W * ex;
      const wx = x + vnoise(x / 380, z / 380) * 55, wz = z + vnoise(z / 380 + 7, x / 380 - 3) * 55;
      const fx = wx / 175, fz = wz / 125, ix = Math.floor(fx), iz = Math.floor(fz), ux = (fx - ix) * 175, uz = (fz - iz) * 125;
      const h = hash(ix, iz), edge = Math.min(ux, 175 - ux, uz, 125 - uz);
      let col = pal[Math.floor(h * pal.length)], k = 1;
      if (h > .55 && h < .8) k = .93 + .07 * Math.sin((wx * .8 + wz * .6) / 2.2);          // ploegvoren
      if (edge < 3.2) col = hash(ix * 3 + (ux < 3.2 || ux > 171.8 ? 1 : 0), iz * 5 + 2) < .55 ? HEDGE : TRACK;
      const f = fbm(x / 700, z / 700, 3);
      if (f > .22) { col = WOOD; k = .85 + .3 * hash(Math.floor(x / 7), Math.floor(z / 7)); }
      if (T.distAt(x, z) < HALF + SHOULDER + 1) { col = VERGE; k = 1; }
      const o = (r * W + c) * 4;
      px[o] = col[0] * k; px[o + 1] = col[1] * k; px[o + 2] = col[2] * k; px[o + 3] = 255;
    }
  }
  ctx.putImageData(img, 0, 0);
  const t = new THREE.CanvasTexture(cv); t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 8; t.generateMipmaps = true;
  return t;
}
function terrainMesh(T) {
  const {nx, nz, cell, x0, z0, H, dist} = T;
  const g = new THREE.PlaneGeometry((nx - 1) * cell, (nz - 1) * cell, nx - 1, nz - 1);
  g.rotateX(-Math.PI / 2);
  const p = g.attributes.position, uv = g.attributes.uv, col = new Float32Array(p.count * 3), c = new THREE.Color(), c2 = new THREE.Color();
  const [bx0, bx1, bz0, bz1] = T.bbox;
  for (let i = 0; i < p.count; i++) {
    const ix = i % nx, iz = Math.floor(i / nx), k = iz * nx + ix, x = x0 + ix * cell, z = z0 + iz * cell;
    p.setXYZ(i, x, H[k], z);
    uv.setXY(i, (x - bx0) / (bx1 - bx0), 1 - (z - bz0) / (bz1 - bz0));
    c.setRGB(1, 1, 1);
    const sl = Math.abs((H[Math.min(k + 1, H.length - 1)] - H[k]) / cell) + Math.abs((H[Math.min(k + nx, H.length - 1)] - H[k]) / cell);
    c.lerp(c2.setRGB(.78, .78, .72), sstep(.35, .9, sl));
    if (dist[k] > 1400) c.lerp(c2.setRGB(.82, .9, .92), .4);
    col.set([c.r, c.g, c.b], i * 3);
  }
  g.setAttribute('color', new THREE.BufferAttribute(col, 3));
  g.computeVertexNormals();
  return new THREE.Mesh(g, new THREE.MeshLambertMaterial({map: groundTex(T), vertexColors: true, flatShading: true}));
}

/* ---------- strook langs de middenlijn (weg, belijning, bermen) ---------- */
function strip(C, i0, i1, offA, offB, yA, yB, colA, colB, every = 1) {
  const pos = [], col = [], idx = [];
  const ca = new THREE.Color(), cb = new THREE.Color();
  let v = 0;
  for (let i = i0; i <= i1; i += every) {
    const rx = -C.TZ[i], rz = C.TX[i];
    const oA = typeof offA === 'function' ? offA(i) : offA, oB = typeof offB === 'function' ? offB(i) : offB;
    const ax = C.X[i] + rx * oA, az = C.Z[i] + rz * oA, bx = C.X[i] + rx * oB, bz = C.Z[i] + rz * oB;
    pos.push(ax, yA(i, ax, az), az, bx, yB(i, bx, bz), bz);
    ca.set(typeof colA === 'function' ? colA(i) : colA); cb.set(typeof colB === 'function' ? colB(i) : colB);
    col.push(ca.r, ca.g, ca.b, cb.r, cb.g, cb.b);
    if (v) idx.push(v - 2, v - 1, v, v - 1, v + 1, v);
    v += 2;
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('color', new THREE.Float32BufferAttribute(col, 3));
  g.setIndex(idx);
  g.computeVertexNormals();
  return g;
}

/* ---------- tekstborden ---------- */
function canvasTex(w, h, draw) {
  const c = document.createElement('canvas'); c.width = w; c.height = h;
  draw(c.getContext('2d'), w, h);
  const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 4;
  return t;
}
const FONT = '-apple-system, "Segoe UI", system-ui, sans-serif';
function bannerTex(title, sub, bg, fg, pattern) {
  return canvasTex(1024, 200, (x, w, h) => {
    x.fillStyle = bg; x.fillRect(0, 0, w, h);
    if (pattern === 'check') { for (let i = 0; i < w / 40; i++) for (let j = 0; j < 5; j++) if ((i + j) % 2) { x.fillStyle = '#111'; x.fillRect(i * 40, j * 40, 40, 40); } x.fillStyle = 'rgba(255,255,255,.92)'; x.fillRect(w * .22, 30, w * .56, h - 60); fg = '#111'; }
    if (pattern === 'stripes') { x.fillStyle = '#d63a2f'; for (let i = -4; i < w / 50 + 4; i++) { x.beginPath(); x.moveTo(i * 100, 0); x.lineTo(i * 100 + 50, 0); x.lineTo(i * 100 + 50 - h * .6, h); x.lineTo(i * 100 - h * .6, h); x.fill(); } x.fillStyle = 'rgba(255,255,255,.94)'; x.fillRect(w * .16, 24, w * .68, h - 48); fg = '#b52a22'; }
    x.fillStyle = fg; x.textAlign = 'center'; x.textBaseline = 'middle';
    x.font = `800 ${sub ? 76 : 96}px ${FONT}`; x.fillText(title, w / 2, sub ? h * .38 : h / 2);
    if (sub) { x.font = `600 40px ${FONT}`; x.globalAlpha = .85; x.fillText(sub, w / 2, h * .76); x.globalAlpha = 1; }
  });
}
function signTex(big, small, bg, fg) {
  return canvasTex(256, 256, (x, w, h) => {
    x.fillStyle = '#fff'; x.fillRect(0, 0, w, h);
    x.fillStyle = bg; x.fillRect(12, 12, w - 24, h - 24);
    x.fillStyle = fg; x.textAlign = 'center'; x.textBaseline = 'middle';
    x.font = `800 ${big.length > 4 ? 70 : 92}px ${FONT}`; x.fillText(big, w / 2, small ? h * .42 : h / 2);
    if (small) { x.font = `600 32px ${FONT}`; x.fillText(small, w / 2, h * .76); }
  });
}
const darkText = hex => { const c = new THREE.Color(hex); return (c.r * .3 + c.g * .59 + c.b * .11) > .55; };

/* ---------- renner (low-poly, benen trappen mee op de cadans) ---------- */
const UPV = new THREE.Vector3(0, 1, 0), TMP = new THREE.Vector3();
function placeLimb(mesh, a, b) {
  const d = TMP.subVectors(b, a), L = d.length() || 1e-3;
  mesh.position.copy(a).addScaledVector(d, .5);
  mesh.quaternion.setFromUnitVectors(UPV, d.divideScalar(L));
  mesh.scale.set(1, L, 1);
}
function makeRider(ghost) {
  const M = c => ghost ? new THREE.MeshBasicMaterial({color: '#bfe9ff', transparent: true, opacity: .38, depthWrite: false})
                       : new THREE.MeshLambertMaterial({color: c, flatShading: true});
  const jersey = M('#f08a3c'), shorts = M('#22272b'), skin = M('#e8b894'), helmet = M('#f4f2ea'), frame = M('#2f6f8f'), black = M('#1b1d1f'), shoe = M('#f4f2ea');
  const yaw = new THREE.Group(), tilt = new THREE.Group(); yaw.add(tilt);
  const cyl = (r, m) => { const o = new THREE.Mesh(new THREE.CylinderGeometry(r, r, 1, 7), m); tilt.add(o); return o; };
  const V = (x, y, z) => new THREE.Vector3(x, y, z);
  for (const z of [-.5, .52]) { const w = new THREE.Mesh(new THREE.TorusGeometry(.34, .035, 6, 18), black); w.rotation.y = Math.PI / 2; w.position.set(0, .35, z); tilt.add(w); }
  const BB = V(0, .3, .02), SEAT = V(0, .86, -.17), HEAD = V(0, .84, .4), HEADL = V(0, .66, .42), RH = V(0, .35, -.5), FH = V(0, .35, .52);
  [[BB, SEAT], [SEAT, HEAD], [BB, HEADL], [BB, RH], [SEAT, RH], [HEADL, FH], [HEADL, HEAD]].forEach(([a, b]) => placeLimb(cyl(.022, frame), a, b));
  placeLimb(cyl(.018, black), V(-.21, .92, .5), V(.21, .92, .5));
  placeLimb(cyl(.02, black), HEAD, V(0, .92, .5));
  const saddle = new THREE.Mesh(new THREE.BoxGeometry(.1, .04, .26), black); saddle.position.set(0, .9, -.17); tilt.add(saddle);
  const torso = cyl(.14, jersey), head = new THREE.Mesh(new THREE.IcosahedronGeometry(.105, 1), skin), hel = new THREE.Mesh(new THREE.IcosahedronGeometry(.125, 1), helmet);
  hel.scale.set(1, .75, 1.25); tilt.add(head, hel);
  const arms = [-1, 1].map(() => [cyl(.045, jersey), cyl(.04, skin)]);
  const legs = [-1, 1].map(() => ({thigh: cyl(.068, shorts), shin: cyl(.05, skin), crank: cyl(.015, black), foot: (() => { const f = new THREE.Mesh(new THREE.BoxGeometry(.08, .06, .2), shoe); tilt.add(f); return f; })()}));
  let stand = 0, aero = 0;
  const H = V(0, 0, 0), S = V(0, 0, 0), P = V(0, 0, 0), K = V(0, 0, 0), Hs = V(0, 0, 0), El = V(0, 0, 0);
  function pose(theta, wantStand, wantAero, dt) {
    const k = 1 - Math.exp(-dt * 4); stand += (wantStand - stand) * k; aero += (wantAero - aero) * k;
    H.set(0, .98 + .14 * stand - .02 * aero, -.16 + .22 * stand + .02 * aero);
    S.set(0, 1.36 + .06 * stand - .16 * aero, .27 + .12 * stand + .1 * aero);
    placeLimb(torso, H, S);
    head.position.set(0, S.y + .17 - .03 * aero, S.z + .11 + .04 * aero); hel.position.copy(head.position).add(TMP.set(0, .04, -.01));
    [-1, 1].forEach((s, i) => {
      const sh = V(s * .19, S.y - .03, S.z), hand = V(s * .2, .93, .5);
      El.lerpVectors(sh, hand, .5).add(TMP.set(s * .06, -.08 + .05 * aero, -.02));
      placeLimb(arms[i][0], sh, El); placeLimb(arms[i][1], El, hand);
      const th = theta + (s > 0 ? Math.PI : 0), x = s * .12;
      P.set(x, BB.y + .17 * Math.sin(th), BB.z + .17 * Math.cos(th));
      Hs.set(x, H.y - .05, H.z);
      const vy = P.y - Hs.y, vz = P.z - Hs.z, D = Math.min(.89, Math.hypot(vy, vz)), a = D / 2, h = Math.sqrt(Math.max(0, .445 * .445 - a * a));
      const uy = vy / (Math.hypot(vy, vz) || 1), uz = vz / (Math.hypot(vy, vz) || 1);
      K.set(x, Hs.y + uy * a + uz * h, Hs.z + uz * a - uy * h);
      const L = legs[i]; placeLimb(L.thigh, Hs, K); placeLimb(L.shin, K, P); placeLimb(L.crank, TMP.set(x * .8, BB.y, BB.z).clone(), P);
      L.foot.position.set(x, P.y - .02, P.z + .03);
    });
  }
  pose(0, 0, 0, 1);
  return {yaw, tilt, pose};
}

/* ---------- de wereld ---------- */
export function createWorld(canvas, route, opts = {}) {
  seed = 7;
  const C = centerline(route), T = terrain(C);
  const DBG = opts.debug ? (window.__dbg = {C, T}) : {};
  const renderer = new THREE.WebGLRenderer({canvas, antialias: true, powerPreference: 'high-performance'});
  renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, opts.maxDpr || 2));
  const scene = new THREE.Scene(); DBG.scene = scene;
  const HORIZON = new THREE.Color('#dbe9ef'), ZENITH = new THREE.Color('#5d9cd6');
  scene.fog = new THREE.Fog(HORIZON, 350, 3400);
  const camera = new THREE.PerspectiveCamera(58, 1, .3, 6000);
  scene.add(new THREE.HemisphereLight('#dff0ff', '#56703a', 1.6));
  const sun = new THREE.DirectionalLight('#fff0d8', 2.4); sun.position.set(-.55, 1, .35); scene.add(sun);

  /* lucht */
  const sky = new THREE.Mesh(new THREE.SphereGeometry(5000, 24, 12), new THREE.ShaderMaterial({
    side: THREE.BackSide, depthWrite: false, fog: false,
    uniforms: {top: {value: ZENITH}, bot: {value: HORIZON}},
    vertexShader: 'varying vec3 vP; void main(){ vP = normalize(position); gl_Position = projectionMatrix * modelViewMatrix * vec4(position,1.); }',
    fragmentShader: 'uniform vec3 top; uniform vec3 bot; varying vec3 vP; void main(){ float t = pow(clamp(vP.y*1.6,0.,1.),.7); gl_FragColor = vec4(mix(bot, top, t),1.); }'
  }));
  sky.renderOrder = -1; scene.add(sky);

  scene.add(terrainMesh(T));

  /* weg, bermen en belijning */
  const last = C.n - 1, roadY = i => C.Y[i] + .06;
  const lam = new THREE.MeshLambertMaterial({vertexColors: true, flatShading: true});
  const mark = new THREE.MeshLambertMaterial({vertexColors: true, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2});
  scene.add(new THREE.Mesh(strip(C, 0, last, -HALF, HALF, roadY, roadY, i => (hash(i >> 3, 5) > .5 ? '#474b50' : '#43474c'), i => (hash(i >> 3, 5) > .5 ? '#474b50' : '#43474c')), lam));
  const vergeIn = '#7fa35a', vergeOut = '#6f9650';
  const outer = (side) => (i, x, z) => Math.min(T.at(x, z), C.Y[i] - .25);
  scene.add(new THREE.Mesh(strip(C, 0, last, HALF, HALF + SHOULDER, roadY, outer(1), vergeIn, vergeOut), lam));
  scene.add(new THREE.Mesh(strip(C, 0, last, -HALF - SHOULDER, -HALF, outer(-1), roadY, vergeOut, vergeIn), lam));
  const lineY = i => C.Y[i] + .08, gcol = i => route.colorFor(C.G[i]);
  scene.add(new THREE.Mesh(strip(C, 0, last, HALF - .5, HALF - .22, lineY, lineY, gcol, gcol), mark));
  scene.add(new THREE.Mesh(strip(C, 0, last, -HALF + .22, -HALF + .5, lineY, lineY, gcol, gcol), mark));
  { // middenstreep: 4 m lijn, 8 m open
    const pos = [], idx = []; let v = 0;
    for (let i = 0; i < last; i += 3) {
      const j = i + 1;
      for (const k of [i, j]) { const rx = -C.TZ[k] * .08, rz = C.TX[k] * .08; pos.push(C.X[k] - rx, lineY(k), C.Z[k] - rz, C.X[k] + rx, lineY(k), C.Z[k] + rz); }
      idx.push(v, v + 1, v + 2, v + 1, v + 3, v + 2); v += 4;
    }
    const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); g.setIndex(idx); g.computeVertexNormals();
    scene.add(new THREE.Mesh(g, new THREE.MeshLambertMaterial({color: '#eceae0', polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2})));
  }
  { // pijlen op het wegdek bij steile stukken (bergop), blauwe pijlen in steile afdalingen
    const pos = [], col = [], c = new THREE.Color();
    for (let i = 2; i < last - 2; i += 4) {
      const g = C.G[i]; if (g < 6 && g > -6) continue;
      const dir = g > 0 ? 1 : -1, tx = C.TX[i] * dir, tz = C.TZ[i] * dir, rx = -C.TZ[i], rz = C.TX[i], y = C.Y[i] + .09;
      c.set(route.colorFor(g));
      for (const off of [-1.7, 1.7]) {
        const bx = C.X[i] + rx * off, bz = C.Z[i] + rz * off;
        const P = [[bx + tx * .9, bz + tz * .9], [bx - tx * .5 + rx * .7, bz - tz * .5 + rz * .7], [bx - tx * .1, bz - tz * .1], [bx - tx * .5 - rx * .7, bz - tz * .5 - rz * .7]];
        for (const [a, b, d] of [[0, 1, 2], [0, 2, 3]]) for (const q of [a, b, d]) { pos.push(P[q][0], y, P[q][1]); col.push(c.r, c.g, c.b); }
      }
    }
    if (pos.length) {
      const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); g.setAttribute('color', new THREE.Float32BufferAttribute(col, 3));
      scene.add(new THREE.Mesh(g, new THREE.MeshBasicMaterial({vertexColors: true, side: THREE.DoubleSide, transparent: true, opacity: .8, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -3, polygonOffsetUnits: -3})));
    }
  }

  /* bomen, populierenrijen, dorpjes */
  const roadAtM = m => Math.max(0, Math.min(last, Math.round(m / STEP)));
  {
    const crowns = [], trunks = [];
    const tryTree = (x, z, h, slim, col) => { if (T.distAt(x, z) < HALF + SHOULDER + 2) return; const y = T.at(x, z); trunks.push([x, y, z, h]); crowns.push([x, y, z, h, slim, col]); };
    const [bx0, bx1, bz0, bz1] = T.bbox;
    for (let k = 0; k < 26000 && crowns.length < 5200; k++) {
      const x = bx0 + rnd() * (bx1 - bx0), z = bz0 + rnd() * (bz1 - bz0), d = T.distAt(x, z);
      if (d > 1300) continue;
      const f = fbm(x / 700, z / 700);
      if ((f > .24 && rnd() < .8) || rnd() < .035) tryTree(x, z, 5 + rnd() * 5, false, f > .24 ? '#3f6f35' : '#557f3e');
    }
    for (let k = 0; k < 16000 && crowns.length < 7000; k++) {
      const i = Math.floor(rnd() * last), s = rnd() < .5 ? -1 : 1, off = s * (HALF + SHOULDER + 4 + rnd() * rnd() * 450);
      const x = C.X[i] - C.TZ[i] * off + (rnd() - .5) * 20, z = C.Z[i] + C.TX[i] * off + (rnd() - .5) * 20;
      const f = fbm(x / 700, z / 700), wx = x + vnoise(x / 380, z / 380) * 55, wz = z + vnoise(z / 380 + 7, x / 380 - 3) * 55;
      const ux = ((wx / 175) % 1 + 1) % 1 * 175, uz = ((wz / 125) % 1 + 1) % 1 * 125, edge = Math.min(ux, 175 - ux, uz, 125 - uz);
      if (f > .22 ? rnd() < .9 : edge < 5 ? rnd() < .5 : rnd() < .03) tryTree(x, z, 5 + rnd() * 6, false, f > .22 ? '#3f6f35' : '#557f3e');
    }
    for (let i = 0; i < last; i += 3) {
      if (hash(Math.floor(i / 70), 3) > .3) continue;
      for (const s of [-1, 1]) {
        if (hash(Math.floor(i / 70), s + 9) > .6) continue;
        const o = s * (HALF + SHOULDER + 3);
        tryTree(C.X[i] - C.TZ[i] * o, C.Z[i] + C.TX[i] * o, 13 + rnd() * 4, true, '#4f7f3c');
      }
    }
    const crownG = new THREE.IcosahedronGeometry(1, 0), trunkG = new THREE.CylinderGeometry(.18, .28, 1, 5);
    const cm = new THREE.InstancedMesh(crownG, new THREE.MeshLambertMaterial({flatShading: true}), crowns.length);
    const tm = new THREE.InstancedMesh(trunkG, new THREE.MeshLambertMaterial({color: '#6b4f3a', flatShading: true}), trunks.length);
    const o = new THREE.Object3D(), c = new THREE.Color();
    crowns.forEach(([x, y, z, h, slim, col], i) => {
      const r = slim ? 1.6 : h * .42;
      o.position.set(x, y + (slim ? h * .55 : h * .62), z); o.scale.set(r, slim ? h * .45 : r * (.9 + rnd() * .3), r); o.rotation.set(0, rnd() * 6, 0); o.updateMatrix(); cm.setMatrixAt(i, o.matrix);
      cm.setColorAt(i, c.set(col).multiplyScalar(.85 + rnd() * .3));
    });
    trunks.forEach(([x, y, z, h], i) => { o.position.set(x, y + h * .25, z); o.scale.set(1, h * .5, 1); o.rotation.set(0, 0, 0); o.updateMatrix(); tm.setMatrixAt(i, o.matrix); });
    scene.add(cm, tm);

    const houses = [];
    let nextVillage = 600 + rnd() * 1500;
    for (let m = 0; m < route.len; m += 20) {
      const village = m > nextVillage && m < nextVillage + 260;
      if (m > nextVillage + 260) nextVillage = m + 1800 + rnd() * 2600;
      if (!(village ? rnd() < .75 : rnd() < .025)) continue;
      const i = roadAtM(m);
      for (const s of [-1, 1]) {
        if (!village && rnd() < .5) continue;
        const off = s * (HALF + SHOULDER + 5 + rnd() * (village ? 10 : 25));
        const x = C.X[i] - C.TZ[i] * off, z = C.Z[i] + C.TX[i] * off;
        if (T.distAt(x, z) < HALF + SHOULDER + 3) continue;
        houses.push({x, z, y: T.at(x, z), yaw: Math.atan2(C.TX[i], C.TZ[i]), w: 7 + rnd() * 4, l: 9 + rnd() * 6, h: 4.5 + rnd() * 2.5});
      }
    }
    if (houses.length) {
      const roofG = new THREE.BufferGeometry();
      roofG.setAttribute('position', new THREE.Float32BufferAttribute([-.5, 0, -.5, .5, 0, -.5, 0, 1, -.5, -.5, 0, .5, 0, 1, .5, .5, 0, .5, -.5, 0, -.5, 0, 1, -.5, 0, 1, .5, -.5, 0, -.5, 0, 1, .5, -.5, 0, .5, .5, 0, -.5, .5, 0, .5, 0, 1, .5, .5, 0, -.5, 0, 1, .5, 0, 1, -.5], 3));
      roofG.computeVertexNormals();
      const wm = new THREE.InstancedMesh(new THREE.BoxGeometry(1, 1, 1), new THREE.MeshLambertMaterial({flatShading: true}), houses.length);
      const rm = new THREE.InstancedMesh(roofG, new THREE.MeshLambertMaterial({flatShading: true, side: THREE.DoubleSide}), houses.length);
      const WALL = ['#efe8d6', '#e4d9bf', '#c9764f', '#b9684a', '#f2efe6'], ROOF = ['#7b3a2c', '#3e4347', '#8c4a33', '#5a3328'];
      houses.forEach((h, i) => {
        o.position.set(h.x, h.y + h.h / 2 - .4, h.z); o.rotation.set(0, h.yaw, 0); o.scale.set(h.w, h.h, h.l); o.updateMatrix(); wm.setMatrixAt(i, o.matrix);
        wm.setColorAt(i, c.set(WALL[Math.floor(rnd() * WALL.length)]));
        o.position.set(h.x, h.y + h.h - .4, h.z); o.scale.set(h.w * 1.08, h.h * .65, h.l * 1.04); o.updateMatrix(); rm.setMatrixAt(i, o.matrix);
        rm.setColorAt(i, c.set(ROOF[Math.floor(rnd() * ROOF.length)]));
      });
      scene.add(wm, rm);
    }
  }

  /* wolken */
  {
    const [bx0, bx1, bz0, bz1] = T.bbox, top = Math.max(...C.Y) + 260;
    const cl = new THREE.InstancedMesh(new THREE.IcosahedronGeometry(1, 1), new THREE.MeshLambertMaterial({color: '#ffffff', flatShading: true, fog: false, emissive: '#cfd8e0', emissiveIntensity: .35}), 220);
    const o = new THREE.Object3D(); let k = 0;
    for (let c = 0; c < 40; c++) {
      const cx = bx0 + rnd() * (bx1 - bx0), cz = bz0 + rnd() * (bz1 - bz0), cy = top + rnd() * 220, s = 30 + rnd() * 40;
      for (let p = 0; p < 5 && k < 220; p++, k++) {
        o.position.set(cx + (p - 2) * s * .7, cy + rnd() * s * .3, cz + (rnd() - .5) * s); const r = s * (.6 + rnd() * .5);
        o.scale.set(r, r * .55, r); o.updateMatrix(); cl.setMatrixAt(k, o.matrix);
      }
    }
    cl.count = k; scene.add(cl);
  }

  /* bogen en borden */
  const frameAt = (m, side = 0) => {
    const i = roadAtM(m), rx = -C.TZ[i], rz = C.TX[i];
    return {x: C.X[i] + rx * side, y: C.Y[i], z: C.Z[i] + rz * side, yaw: Math.atan2(C.TX[i], C.TZ[i]), i};
  };
  const POST = new THREE.MeshLambertMaterial({color: '#2a2f33', flatShading: true});
  function arch(m, tex, color) {
    const f = frameAt(m), g = new THREE.Group(), span = HALF * 2 + 3.2;
    for (const s of [-1, 1]) { const p = new THREE.Mesh(new THREE.BoxGeometry(.7, 7.2, .7), new THREE.MeshLambertMaterial({color, flatShading: true})); p.position.set(s * span / 2, 3.6, 0); g.add(p); }
    const side = new THREE.MeshLambertMaterial({color, flatShading: true}), face = new THREE.MeshBasicMaterial({map: tex});
    const beam = new THREE.Mesh(new THREE.BoxGeometry(span + .7, 1.9, .5), [side, side, side, side, face, face]);
    beam.position.y = 7.2; g.add(beam);
    g.position.set(f.x, f.y, f.z); g.rotation.y = f.yaw; scene.add(g);
  }
  function sign(m, tex, side = 1, size = 1.5, height = 2.6) {
    const f = frameAt(m, side * (HALF + 2)), g = new THREE.Group();
    const post = new THREE.Mesh(new THREE.CylinderGeometry(.06, .06, height, 6), POST); post.position.y = height / 2; g.add(post);
    const back = new THREE.MeshLambertMaterial({color: '#d8d8d0'});
    const panel = new THREE.Mesh(new THREE.BoxGeometry(size, size, .06), [back, back, back, back, back, new THREE.MeshBasicMaterial({map: tex})]);
    panel.position.y = height + size / 2 - .2; g.add(panel);
    const ty = T.at(f.x, f.z);
    g.position.set(f.x, Math.min(f.y, Math.max(ty, f.y - 2)), f.z); g.rotation.y = f.yaw; scene.add(g);
  }
  const loop = Math.hypot(C.X[0] - C.X[last], C.Z[0] - C.Z[last]) < 80;
  arch(12, bannerTex(loop ? 'START · FINISH' : 'START', route.name, '#c5e4b4', '#132018'), '#c5e4b4');
  if (!loop) arch(route.len - 6, bannerTex('FINISH', null, '#ffffff', '#111', 'check'), '#ffffff');
  const realE = m => { const i = roadAtM(m); return C.E[i]; };
  for (const c of route.climbs || []) {
    const col = route.colorFor(c.avg), fg = darkText(col) ? '#17201a' : '#ffffff';
    arch(c.a, bannerTex('BEKLIMMING ' + c.nr, `${nf1.format(c.len / 1000)} km · gem. ${nf1.format(c.avg)}% · max ${nf1.format(c.max)}%`, col, fg), col);
    arch(c.b, bannerTex('TOP', 'Beklimming ' + c.nr + ' · +' + Math.round(c.gain) + ' m', '#ffffff', '#b52a22', 'stripes'), '#d63a2f');
    if (c.a > 560) sign(c.a - 500, signTex('500 m', 'tot klim ' + c.nr, '#1f2a24', '#ffffff'), 1, 1.6);
    for (let m = c.a + 40; m < c.b - 80; m += 250) {
      const e2 = Math.min(c.b, m + 250), g = (realE(e2) - realE(m)) / (e2 - m) * 100, colg = route.colorFor(g);
      sign(m, signTex(Math.round(g) + '%', '▲ ' + nf1.format((c.b - m) / 1000) + ' km', colg, darkText(colg) ? '#17201a' : '#ffffff'), 1, 1.3);
    }
  }
  for (let m = 1000; m < route.len - 200; m += 1000) sign(m, signTex(String(m / 1000), 'km', '#ffffff', '#1f2a24'), -1, .8, 1.1);

  /* renners */
  const me = makeRider(false), ghost = makeRider(true);
  scene.add(me.yaw); ghost.yaw.visible = false; scene.add(ghost.yaw);
  let crank = 0, crankG = 0, camMode = 'achter';
  const camPos = new THREE.Vector3(), camLook = new THREE.Vector3(), want = new THREE.Vector3(), wantLook = new THREE.Vector3();
  let first = true;
  const P = m => { // punt op de weg op m meter (geïnterpoleerd; vóór de start / na de finish rechtdoor verlengd)
    if (m < 0) return {x: C.X[0] + C.TX[0] * m, y: C.Y[0], z: C.Z[0] + C.TZ[0] * m, i: 0};
    if (m > route.len) { const e = m - route.len; return {x: C.X[last] + C.TX[last] * e, y: C.Y[last], z: C.Z[last] + C.TZ[last] * e, i: last}; }
    const f = Math.max(0, Math.min(last, m / STEP)), i = Math.min(last - 1, Math.floor(f)), t = f - i;
    return {x: C.X[i] + (C.X[i + 1] - C.X[i]) * t, y: C.Y[i] + (C.Y[i + 1] - C.Y[i]) * t, z: C.Z[i] + (C.Z[i + 1] - C.Z[i]) * t, i};
  };
  function placeRider(r, m, theta, g, speed, dt) {
    const a = P(m - 1.2), b = P(m + 1.2), p = P(m);
    const dx = b.x - a.x, dz = b.z - a.z, dy = b.y - a.y, hl = Math.hypot(dx, dz) || 1;
    r.yaw.position.set(p.x - C.TZ[p.i] * 1.1, p.y + .06, p.z + C.TX[p.i] * 1.1);
    r.yaw.rotation.y = Math.atan2(dx, dz);
    r.tilt.rotation.x = -Math.atan2(dy, hl);
    r.pose(theta, g > 7.5 ? 1 : 0, g < -2.5 && speed > 11 ? 1 : 0, dt);
  }

  function update(s) {
    const dt = Math.min(.1, s.dt || .016);
    crank += (s.cadence || 0) / 60 * Math.PI * 2 * dt;
    placeRider(me, s.m, crank, s.g || 0, s.speed || 0, dt);
    if (s.ghostM != null) { ghost.yaw.visible = true; crankG += 85 / 60 * Math.PI * 2 * dt; placeRider(ghost, s.ghostM, crankG, s.g || 0, s.speed || 0, dt); }
    else ghost.yaw.visible = false;
    const p = P(s.m), i = p.i, rx = -C.TZ[i], rz = C.TX[i];
    if (camMode === 'zij') {
      want.set(p.x + rx * 15 - C.TX[i] * 3, p.y + 2.8, p.z + rz * 15 - C.TZ[i] * 3);
      wantLook.set(p.x + C.TX[i] * 4, p.y + 1.2, p.z + C.TZ[i] * 4);
    } else if (camMode === 'hoog') {
      const q = P(s.m - 45), f = P(s.m + 40); want.set(q.x, q.y + 34, q.z); wantLook.set(f.x, f.y, f.z);
    } else {
      // horizon blijft rustig: de camera kijkt op ooghoogte van de renner vooruit, niet langs de helling mee.
      // Zo zie je de weg bergop voor je omhoog lopen en bergaf onder je wegvallen.
      const q = P(s.m - 7.5), f = P(s.m + 16), eye = p.y + 1.6 + Math.max(0, (q.y - p.y)) * .5;
      want.set(q.x + rx * 1.1, Math.max(eye + .9, T.at(q.x, q.z) + 1.5), q.z + rz * 1.1);
      wantLook.set(f.x + rx * .8, eye + (f.y - p.y) * .35, f.z + rz * .8);
    }
    const k = first ? 1 : 1 - Math.exp(-dt * 5); first = false;
    camPos.lerp(want, k); camLook.lerp(wantLook, k);
    camera.position.copy(camPos); camera.lookAt(camLook);
    sky.position.copy(camPos);
    renderer.render(scene, camera);
  }
  function resize() {
    const w = canvas.clientWidth || innerWidth, h = canvas.clientHeight || innerHeight;
    renderer.setSize(w, h, false); camera.aspect = w / h; camera.updateProjectionMatrix();
  }
  resize();
  return {
    update, resize,
    setCamera(m) { camMode = m; first = true; },
    dispose() { renderer.dispose(); scene.traverse(o => { if (o.geometry) o.geometry.dispose(); }); },
    info: () => ({triangles: renderer.info.render.triangles, calls: renderer.info.render.calls, geometries: renderer.info.memory.geometries, textures: renderer.info.memory.textures})
  };
}
