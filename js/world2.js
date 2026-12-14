/* Rollenroutes / Velo – virtuele wereld v2 (Three.js r171, geen build-stap)
 *
 * Zelfde contract als js/world.js:
 *   const w = createWorld(canvas, route, {quality: 'licht'|'gebalanceerd'|'hoog', debug})
 *   route = {name, pts:[[lat,lon,ele]], d:[m], e:[m], g:[%], len, climbs:[{nr,a,b,len,gain,avg,max}], colorFor:g=>'#rrggbb'}
 *   w.update({m, speed, cadence, g, ghostM, dt})   // m = afgelegde meters, speed m/s, cadence rpm, dt s
 *   w.setCamera('achter' | 'zij' | 'hoog'); w.resize(); w.dispose(); w.info()
 *   extra (optioneel): w.setQuality(naam), w.settle(m) (alles rond m nu bouwen; voor tests)
 *
 * De wereld toont alleen. Afstand, helling, trainer en tijd komen uit de app; een renderframe stuurt niets.
 *
 * Opbouw:
 *  - js/world/route.js    middenlijn + ruimtelijke index + herhaalde stukken (ronde 2, heen-en-terug)
 *  - js/world/terrain.js  hoogtefunctie, terreintegels (4 detailniveaus), akkershader
 *  - js/world/road.js     asfalt, middenstreep, grindbermen per stuk van 300 m
 *  - js/world/scatter.js  plaatsing van huizen, bomen, hagen, afsluitingen, kerk/molen
 *  - js/world/materials.js, assets.js, landmarks.js, rider.js, arches.js  (Quality Lab-bouwstenen)
 * Alles rond de camera wordt gestreamd, met een tijdsbudget per frame.
 */
import * as THREE from '../lib/three/three.module.min.js';
import {makeMaterialSet, random} from './world/materials.js';
import {GeometryBatch, treePrototype, addBuilding, addFence} from './world/assets.js';
import {makeBuilding as landmark} from './world/landmarks.js';
import {makeRider} from './world/rider.js';
import {makeArch, makeSign} from './world/arches.js';
import {buildCenterline, pointAt, STEP} from './world/route.js';
import {makeGround, tileJob, makeTerrainMaterial, TILE, LODS} from './world/terrain.js';
import {roadChunk, chunkBounds, CHUNK} from './world/road.js';
import {surfaceModel, surfaceMaterials} from './world/surface.js';
import {planRoute, tileTrees} from './world/scatter.js';

/* ---------- afstelbare parameters ---------- */
export const PROFILES = {
  licht:        {label: 'Licht',        dpr: .85, shadow: false, live: false, near: 48,  extra: false, grass: false, blobs: true,  grassAhead: 0},
  gebalanceerd: {label: 'Gebalanceerd', dpr: 1,   shadow: true,  live: false, near: 69,  extra: false, grass: true,  blobs: false, grassAhead: 110},
  hoog:         {label: 'Hoog',         dpr: 1.5, shadow: true,  live: true,  near: 100, extra: true,  grass: true,  blobs: false, grassAhead: 150}
};
const P = {
  fog: ['#cedbd3', 105, 890], exposure: 1.04,
  sun: ['#fff0d3', 2.6], hemi: ['#d7e6f3', '#8b8b6f', 1.33], sunDir: [-64, 88, -46],
  lodDist: [330, 600, 900],       // tegelmidden → detailniveau 0/1/2, daarbuiten 3
  lodHyst: 40, viewR: 1100,       // tegels tot deze afstand (tegelmidden); mist is dicht vanaf ~890 m
  roadR: 950, buildMs: 4,        // weg-stukken tot deze afstand; bouwbudget per frame (ms)
  treeR: 780, treeVfar: 360, treeBehind: 80, refill: 8,
  shadowBox: 52, shadowRefresh: 13, shadowMap: 2048,
  archAhead: 1300, archBehind: 150,
  riderSide: 1.1
};

export function createWorld(canvas, route, opts = {}) {
  const T0 = performance.now();
  const renderer = new THREE.WebGLRenderer({canvas, antialias: true, powerPreference: 'high-performance', preserveDrawingBuffer: !!opts.debug});
  renderer.outputColorSpace = THREE.SRGBColorSpace; renderer.toneMapping = THREE.ACESFilmicToneMapping; renderer.toneMappingExposure = P.exposure;
  renderer.shadowMap.type = THREE.PCFSoftShadowMap; renderer.shadowMap.autoUpdate = false;
  // r171 zet info terug ná de schaduwpass: zelf terugzetten en de schaduwpass apart tellen
  renderer.info.autoReset = false;
  let shadowStats = {triangles: 0, calls: 0};
  const origShadow = renderer.shadowMap.render.bind(renderer.shadowMap);
  renderer.shadowMap.render = (...a) => { const t = renderer.info.render.triangles, c = renderer.info.render.calls; origShadow(...a); shadowStats = {triangles: renderer.info.render.triangles - t, calls: renderer.info.render.calls - c}; };

  const scene = new THREE.Scene();
  scene.fog = new THREE.Fog(P.fog[0], P.fog[1], P.fog[2]);
  const camera = new THREE.PerspectiveCamera(58, 1, .1, 1700);
  const sky = new THREE.Mesh(new THREE.SphereGeometry(1500, 24, 16), new THREE.ShaderMaterial({
    side: THREE.BackSide, depthWrite: false, fog: false, toneMapped: false,
    uniforms: {top: {value: new THREE.Color('#6396bd')}, mid: {value: new THREE.Color('#a2c3d4')}, bot: {value: new THREE.Color('#d6dfd6')}},
    vertexShader: 'varying vec3 vP;void main(){vP=normalize(position);gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.);}',
    fragmentShader: 'uniform vec3 top;uniform vec3 mid;uniform vec3 bot;varying vec3 vP;void main(){float y=max(0.,vP.y);vec3 col=mix(bot,mid,smoothstep(0.,.24,y));col=mix(col,top,smoothstep(.2,.9,y));gl_FragColor=vec4(col,1.);\n#include <colorspace_fragment>\n}'
  }));
  sky.renderOrder = -100; sky.frustumCulled = false; scene.add(sky);
  const hemi = new THREE.HemisphereLight(P.hemi[0], P.hemi[1], P.hemi[2]);
  const sun = new THREE.DirectionalLight(P.sun[0], P.sun[1]); scene.add(hemi, sun, sun.target);
  sun.shadow.mapSize.set(P.shadowMap, P.shadowMap);
  Object.assign(sun.shadow.camera, {left: -P.shadowBox, right: P.shadowBox, top: P.shadowBox, bottom: -P.shadowBox, near: 1, far: 195});
  sun.shadow.normalBias = .08; sun.shadow.bias = -.00018;

  /* ---------- materialen (één keer per wereld) ---------- */
  const mats = makeMaterialSet();
  mats.road.vertexColors = true;
  const terr = makeTerrainMaterial(mats);
  const solid = new THREE.MeshLambertMaterial({vertexColors: true}); solid.name = 'Velo World effen kleuren';
  const flat = new THREE.MeshLambertMaterial({vertexColors: true, flatShading: true});
  const grassMat = new THREE.MeshLambertMaterial({vertexColors: true, side: THREE.DoubleSide});
  const footMat = new THREE.MeshLambertMaterial({color: '#263333'});
  const usedMats = [solid, flat, grassMat, footMat, terr.material];

  /* ---------- route, grond, plan ---------- */
  const C = buildCenterline(route), G = makeGround(C), plan = planRoute(C, G), bounds = chunkBounds(C);
  const SF = surfaceModel(route.surf, C.len), roadMats = surfaceMaterials(mats, SF.kinds);
  usedMats.push(...new Set(roadMats.filter(x => x !== mats.road)));
  const tPlan = performance.now() - T0;

  /* ---------- profielen ---------- */
  let qName = PROFILES[opts.quality] ? opts.quality : 'gebalanceerd', Q = PROFILES[qName];

  /* ---------- werkrij (tijdsbudget per frame) ---------- */
  const jobs = [];                 // {prio, it, key, done}
  const jobKeys = new Map();
  function enqueue(keyS, prio, gen, done) {
    const j = jobKeys.get(keyS); if (j) { j.prio = prio; return; }
    const job = {key: keyS, prio, it: gen, done}; jobs.push(job); jobKeys.set(keyS, job);
  }
  function runJobs(budget) {
    const t0 = performance.now(); let n = 0;
    while (jobs.length && performance.now() - t0 < budget) {
      let bi = 0; for (let i = 1; i < jobs.length; i++) if (jobs[i].prio < jobs[bi].prio) bi = i;
      const j = jobs[bi];
      for (;;) {
        const r = j.it.next();
        if (r.done) { jobs.splice(bi, 1); jobKeys.delete(j.key); j.done(r.value); n++; break; }
        if (performance.now() - t0 >= budget) break;
      }
    }
    return n;
  }

  /* ---------- terreintegels ---------- */
  const root = new THREE.Group(); scene.add(root);
  const tiles = new Map();         // key → {ix, iz, lod, want, mesh, objs:[], trees:[], surf, built}
  const tkey = (ix, iz) => ix + ',' + iz;
  let treesDirty = true, shadowDirty = true, nearObjDirty = false;
  function lodFor(t, d) {
    const L = P.lodDist; let want = d < L[0] ? 0 : d < L[1] ? 1 : d < L[2] ? 2 : 3;
    if (t && t.lod >= 0 && want !== t.lod) {   // hysterese: pas wisselen als de grens duidelijk overschreden is
      const edge = L[Math.min(want, t.lod)];
      if (Math.abs(d - edge) < P.lodHyst) want = t.lod;
    }
    return want;
  }
  function* tileBuild(t, lod) {
    const res = yield* tileJob(G, t.ix, t.iz, lod);
    yield;
    // objecten van deze tegel (huizen/kerk/molen + afsluitingen), detail volgens niveau
    const objs = yield* buildTileObjects(t, res, lod);
    if (!t.loose) { yield; t.loose = tileTrees(G, plan, t.ix, t.iz); }
    return {res, objs};
  }
  function scanTiles(cx, cz) {
    const R = P.viewR, i0 = Math.floor((cx - R) / TILE), i1 = Math.floor((cx + R) / TILE), j0 = Math.floor((cz - R) / TILE), j1 = Math.floor((cz + R) / TILE);
    const seen = new Set();
    for (let ix = i0; ix <= i1; ix++) for (let iz = j0; iz <= j1; iz++) {
      const mx = (ix + .5) * TILE, mz = (iz + .5) * TILE, d = Math.hypot(mx - cx, mz - cz);
      if (d > R) continue;
      const k = tkey(ix, iz); seen.add(k);
      let t = tiles.get(k);
      if (!t) { t = {ix, iz, lod: -1, mesh: null, objs: [], trees: null, loose: null, surf: null}; tiles.set(k, t); }
      const want = lodFor(t, d);
      if (want !== t.lod && t.building !== want) {
        t.building = want;
        const old = jobKeys.get('t' + k); if (old) { jobs.splice(jobs.indexOf(old), 1); jobKeys.delete('t' + k); }
        enqueue('t' + k, d * (t.lod < 0 ? 1 : 1.6), tileBuild(t, want), ({res, objs}) => {
          if (!tiles.has(k)) { res.geometry.dispose(); objs.forEach(o => o.geometry.dispose()); return; }
          const old = t.mesh, oldObjs = t.objs;
          const mesh = new THREE.Mesh(res.geometry, terr.material); mesh.position.set(res.x0, 0, res.z0); mesh.receiveShadow = true; mesh.matrixAutoUpdate = false; mesh.updateMatrix();
          mesh.name = 'terrein ' + k + ' L' + want;
          root.add(mesh); objs.forEach(o => root.add(o));
          if (old) { root.remove(old); old.geometry.dispose(); }
          oldObjs.forEach(o => { root.remove(o); o.geometry.dispose(); });
          t.mesh = mesh; t.objs = objs; t.lod = want; t.surf = res.surf; t.building = undefined;
          if (!t.trees) t.trees = [...(plan.tileOf(ix, iz)?.trees || []), ...t.loose];
          treesDirty = true; if (want === 0) shadowDirty = true;
        });
      }
    }
    for (const [k, t] of tiles) if (!seen.has(k)) {
      if (t.mesh) { root.remove(t.mesh); t.mesh.geometry.dispose(); }
      t.objs.forEach(o => { root.remove(o); o.geometry.dispose(); });
      const j = jobKeys.get('t' + k); if (j) { jobs.splice(jobs.indexOf(j), 1); jobKeys.delete('t' + k); }
      tiles.delete(k); treesDirty = true;
    }
  }
  /* grondhoogte van het getekende terrein (met val-terug op de exacte functie) */
  const surfY = (x, z) => { const t = tiles.get(tkey(Math.floor(x / TILE), Math.floor(z / TILE))); return t && t.surf ? t.surf(x, z) : G.height(x, z); };

  /* ---------- gebouwen per tegel (gebatcht per materiaal) ---------- */
  const lmCache = new Map();
  function* buildTileObjects(t, res, lod) {
    const items = plan.tileOf(t.ix, t.iz); if (!items) return [];
    const x0 = res.x0, z0 = res.z0, batches = new Map();
    const W = {
      mats,
      mat: hex => ({solid: hex, uuid: 'solid'}),
      add(g, mat, transform, zone, cast = true) {
        const k = mat.solid ? 'solid' : mat.uuid; let b = batches.get(k);
        if (!b) batches.set(k, b = {b: new GeometryBatch(), mat: mat.solid ? solid : mat, cast: false});
        if (!g.attributes.normal) g.computeVertexNormals();
        b.b.add(g, transform, mat.solid || '#ffffff'); b.cast = b.cast || cast; g.dispose();
      }
    };
    for (const h of items.houses) {
      if (lod <= 1) addBuilding(W, {x: h.x - x0, y: h.y, z: h.z - z0, rotation: h.rot, type: h.type, seed: h.seed, scale: h.scale});
      else farHouse(W, h, x0, z0);
      if (lod <= 1) yield;
    }
    if (lod <= 1) for (const f of items.fences) addFence(W, f.map(p => ({x: p.x - x0, z: p.z - z0})), (x, z) => res.surf(x + x0, z + z0));
    for (const l of items.landmarks) {
      const ck = l.kind + (l.seed & 1); let v = lmCache.get(ck);
      if (!v) lmCache.set(ck, v = landmark(l.kind, random(9748 + (l.seed & 1))));
      const g = v.geometry.clone();
      const mtx = new THREE.Matrix4().compose(new THREE.Vector3(l.x - x0, l.h - .2, l.z - z0), new THREE.Quaternion().setFromEuler(new THREE.Euler(0, l.rot, 0)), new THREE.Vector3(1, 1, 1));
      W.add(g, {solid: '#ffffff', uuid: 'solid'}, mtx, 0, true);
    }
    const out = [];
    for (const {b, mat, cast} of batches.values()) {
      const m = new THREE.Mesh(b.finish('tegel ' + t.ix + ',' + t.iz), mat); m.name = 'gebouwen ' + (mat === solid ? 'effen' : mat.map ? 'textuur' : '?');
      m.position.set(x0, 0, z0); m.castShadow = cast && lod === 0; m.receiveShadow = true; m.matrixAutoUpdate = false; m.updateMatrix();
      out.push(m);
    }
    return out;
  }
  const boxG = new THREE.BoxGeometry(1, 1, 1);
  function farHouse(W, h, x0, z0) {
    // eenvoudig silhouet voor ver weg: blok + zadeldak in effen kleuren
    const wall = h.type === 'farm' || h.type === 'chapel' ? '#d6ccb4' : '#9c5a3f', roofC = h.seed % 3 === 0 || h.type === 'chapel' ? '#4d504d' : '#7a4535';
    const hh = h.type === 'barn' ? 4.15 : h.type === 'chapel' ? 3.55 : h.type === 'farm' ? 3.7 : 5.65, rise = h.type === 'barn' ? 3.1 : 2.7;
    const base = new THREE.Matrix4().compose(new THREE.Vector3(h.x - x0, h.y, h.z - z0), new THREE.Quaternion().setFromEuler(new THREE.Euler(0, h.rot, 0)), new THREE.Vector3(h.scale, h.scale, h.scale));
    const g1 = boxG.clone(); g1.scale(h.w / h.scale, hh, h.d / h.scale); g1.translate(0, hh / 2, 0);
    W.add(g1, W.mat(wall), base, 0, false);
    const roof = new THREE.CylinderGeometry(.5, .5, 1, 3, 1); roof.rotateZ(Math.PI / 2); roof.rotateX(Math.PI);
    roof.scale((h.w / h.scale) + .5, rise * 1.33, (h.d / h.scale) * .58 + .3); roof.translate(0, hh + rise * .33, 0);
    W.add(roof, W.mat(roofC), base, 0, false);
  }

  /* ---------- weg ---------- */
  const roadMeshes = new Map();
  function scanRoad(cx, cz) {
    bounds.forEach((b, k) => {
      if (b.dup) return;
      const d = Math.hypot(b.x - cx, b.z - cz) - b.r, have = roadMeshes.get(k);
      if (d < P.roadR && !have) {
        roadMeshes.set(k, 'bouw');
        enqueue('r' + k, Math.max(0, d) * .8, (function* () { yield; return roadChunk(C, k, SF); })(), ch => {
          if (roadMeshes.get(k) !== 'bouw') { ch.road?.dispose(); ch.gravel?.dispose(); return; }
          const ms = [];
          if (ch.road) ms.push(Object.assign(new THREE.Mesh(ch.road, roadMats), {name: 'weg'}));
          if (ch.gravel) ms.push(Object.assign(new THREE.Mesh(ch.gravel, mats.gravel), {name: 'grindberm'}));
          ms.forEach(m => { m.position.set(ch.ox, 0, ch.oz); m.receiveShadow = true; m.matrixAutoUpdate = false; m.updateMatrix(); root.add(m); });
          roadMeshes.set(k, ms);
        });
      } else if (have && d > P.roadR + 150) {
        if (have !== 'bouw') have.forEach(m => { root.remove(m); m.geometry.dispose(); });
        const j = jobKeys.get('r' + k); if (j) { jobs.splice(jobs.indexOf(j), 1); jobKeys.delete('r' + k); }
        roadMeshes.delete(k);
      }
    });
  }

  /* ---------- bomen: wereldwijde InstancedMeshes per soort/variant/onderdeel, opnieuw gevuld om de 8 m ---------- */
  const treeGroups = new Map();    // key → {parts:[{mesh, part}], cap, far}
  const protoCache = new Map();
  function treeGroup(kind, variant, level) {   // level 0 = dichtbij, 1 = ver, 2 = heel ver (alleen kruin)
    const far = level > 0, k = ['near ', 'far ', 'vfar '][level] + kind + (far ? '' : '_' + variant);
    let g = treeGroups.get(k); if (g) return g;
    const pk = kind + (far ? 'F' : 'N' + variant); let proto = protoCache.get(pk);
    if (!proto) protoCache.set(pk, proto = treePrototype(kind, 3447 + (kind.length + 5) * 89 + variant * 1567, far));
    const bark = kind === 'birch' ? mats.birch : mats.bark;
    const parts = level === 2 ? [['core', mats.canopy]] : far ? [['trunk', bark], ['core', mats.canopy]] : [['trunk', bark], ['core', mats.canopy], ['leaves', mats.leaves], ['extra', mats.leaves]];
    g = {k, far, cap: 0, parts: parts.map(([part, mat]) => ({part, mat, geo: proto[part], mesh: null})), n: 0, list: []};
    treeGroups.set(k, g); return g;
  }
  function ensureCap(g, n) {
    if (n <= g.cap) return;
    const cap = Math.max(32, 1 << Math.ceil(Math.log2(n)));
    for (const p of g.parts) {
      if (p.mesh) { root.remove(p.mesh); p.mesh.dispose(); }
      p.mesh = new THREE.InstancedMesh(p.geo, p.mat, cap); p.mesh.name = g.k + ' ' + p.part; p.mesh.frustumCulled = true;
      p.mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
      p.mesh.castShadow = !g.far && p.part !== 'extra'; p.mesh.receiveShadow = !g.far; p.mesh.count = 0;
      root.add(p.mesh);
    }
    g.cap = cap;
  }
  const blobGeo = new THREE.PlaneGeometry(1, 1).rotateX(-Math.PI / 2);
  let blobMesh = null, blobCap = 0;
  const nearSet = new Set();
  const dummy = new THREE.Object3D(), up = new THREE.Vector3(0, 1, 0), nrm = new THREE.Vector3();
  let lastRefill = {x: Infinity, z: Infinity, h: 0}, treeCount = {near: 0, far: 0};
  function refillTrees(cx, cz, fx, fz, force) {
    if (!force && !treesDirty && Math.hypot(cx - lastRefill.x, cz - lastRefill.z) < P.refill && Math.abs(fx * lastRefill.fx + fz * lastRefill.fz) > .985) return false;
    lastRefill = {x: cx, z: cz, fx, fz}; treesDirty = false;
    for (const g of treeGroups.values()) { g.n = 0; g.list.length = 0; }
    const blobs = [];
    const nearR = Q.near, R2 = P.treeR * P.treeR;
    let nn = 0, nf = 0;
    for (const t of tiles.values()) {
      if (!t.trees || !t.surf || t.lod > 2) continue;
      for (const a of t.trees) {
        const dx = a.x - cx, dz = a.z - cz, d2 = dx * dx + dz * dz;
        if (d2 > R2) continue;
        if (dx * fx + dz * fz < -P.treeBehind) continue;
        const d = Math.sqrt(d2), was = nearSet.has(a), isNear = d < nearR + (was ? 6 : 0);
        if (isNear) nearSet.add(a); else if (was) nearSet.delete(a);
        a.y = t.surf(a.x, a.z) - .05;
        treeGroup(a.kind, a.variant, isNear ? 0 : d < P.treeVfar ? 1 : 2).list.push(a);
        if (isNear) nn++; else nf++;
        if (Q.blobs && d < 130) blobs.push(a);
      }
    }
    for (const g of treeGroups.values()) {
      ensureCap(g, g.list.length);
      g.list.forEach((a, i) => {
        dummy.position.set(a.x, a.y, a.z); dummy.rotation.set(0, a.rot, 0); dummy.scale.setScalar(a.scale); dummy.updateMatrix();
        for (const p of g.parts) p.mesh.setMatrixAt(i, dummy.matrix);
      });
      for (const p of g.parts) {
        p.mesh.count = g.list.length; p.mesh.visible = g.list.length > 0 && (p.part !== 'extra' || Q.extra);
        p.mesh.instanceMatrix.needsUpdate = true; if (g.list.length) p.mesh.computeBoundingSphere();
      }
    }
    // goedkope contactschaduwen (Licht): plat vlak dat de grond volgt
    if (Q.blobs) {
      if (!blobMesh || blobs.length > blobCap) {
        if (blobMesh) { root.remove(blobMesh); blobMesh.dispose(); }
        blobCap = Math.max(64, 1 << Math.ceil(Math.log2(blobs.length)));
        blobMesh = new THREE.InstancedMesh(blobGeo, mats.blob, blobCap); blobMesh.renderOrder = 2; root.add(blobMesh);
      }
      blobs.forEach((a, i) => {
        const s = a.kind === 'hedge' ? 2.6 : a.kind === 'poplar' ? 4 : a.kind === 'apple' ? 5 : 7.5, sc = s * a.scale, e = 1.2;
        const hx = surfY(a.x + e, a.z) - surfY(a.x - e, a.z), hz = surfY(a.x, a.z + e) - surfY(a.x, a.z - e);
        nrm.set(-hx, 2 * e, -hz).normalize();
        dummy.position.set(a.x + .25 * sc, surfY(a.x, a.z) + .06, a.z + .2 * sc); dummy.quaternion.setFromUnitVectors(up, nrm); dummy.scale.set(sc, 1, sc * 1.25); dummy.updateMatrix();
        blobMesh.setMatrixAt(i, dummy.matrix);
      });
      blobMesh.count = blobs.length; blobMesh.visible = true; blobMesh.instanceMatrix.needsUpdate = true; blobMesh.computeBoundingSphere();
    } else if (blobMesh) blobMesh.visible = false;
    treeCount = {near: nn, far: nf};
    return true;
  }

  /* ---------- gras en bloemen langs de weg (Gebalanceerd/Hoog), per stuk van 50 m ---------- */
  function crossCard() {
    const rb = random(8187), p = [], c = [];
    for (let i = 0; i < 9; i++) {
      const a = rb() * 6.28, ux = Math.cos(a), uz = Math.sin(a), sx = -uz, sz = ux, h = .42 + rb() * .58, cx = (rb() - .5) * .78, cz = (rb() - .5) * .78, w = .022 + rb() * .022, bend = .17 + rb() * .28;
      const b0 = [cx + sx * w, 0, cz + sz * w], b1 = [cx - sx * w, 0, cz - sz * w], b2 = [cx + ux * bend * .4 + sx * w * .6, h * .57, cz + uz * bend * .4 + sz * w * .6], b3 = [cx + ux * bend * .4 - sx * w * .6, h * .57, cz + uz * bend * .4 - sz * w * .6], tip = [cx + ux * bend, h, cz + uz * bend];
      const col = new THREE.Color(['#81965c', '#7d8d4e', '#a0a86a', '#9ba96a', '#637b4d'][i % 5]);
      for (const x of [b0, b1, b2, b1, b3, b2, b2, b3, tip]) { p.push(...x); const sh = .72 + x[1] * .28; c.push(col.r * sh, col.g * sh, col.b * sh); }
    }
    const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(p, 3)); g.setAttribute('color', new THREE.Float32BufferAttribute(c, 3)); g.computeVertexNormals(); return g;
  }
  function flowerGeo(head) {
    const b = new GeometryBatch(), stem = new THREE.CylinderGeometry(.005, .008, 1, 3); stem.translate(0, .5, 0);
    b.add(stem, new THREE.Matrix4(), '#849451');
    const fl = new THREE.SphereGeometry(.15, 5, 3); fl.scale(1, .35, 1); fl.translate(0, 1, 0);
    b.add(fl, new THREE.Matrix4().makeScale(1, 1, 1), head); stem.dispose(); fl.dispose();
    return b.finish('bloem');
  }
  const grassGeo = crossCard(), flowers = [flowerGeo('#e9e8cd'), flowerGeo('#cfae49')];
  const grassMesh = new THREE.InstancedMesh(grassGeo, grassMat, 4096), flowerMesh = flowers.map(g => new THREE.InstancedMesh(g, solid, 512));
  grassMesh.name = 'gras'; flowerMesh.forEach(f => f.name = 'bloemen');
  [grassMesh, ...flowerMesh].forEach(m => { m.count = 0; m.receiveShadow = true; m.instanceMatrix.setUsage(THREE.DynamicDrawUsage); root.add(m); });
  const grassCache = new Map();
  function grassChunk(k) {
    let c = grassCache.get(k); if (c) return c;
    const r = random(5113 + k * 977), rr = (a, b) => a + (b - a) * r(), g = [], f = [[], []], Pt = {};
    for (let m = k * 50; m < k * 50 + 50; m += .82) {
      pointAt(C, m + rr(-.28, .28), Pt); if (C.dup[Pt.i] > .9) continue;
      for (const side of [-1, 1]) for (let q = 0; q < 3; q++) {
        const off = side * (q === 0 ? rr(3.86, 4.6) : q === 1 ? rr(5.1, 8) : rr(8.2, 11.6)), x = Pt.x - Pt.tz * off, z = Pt.z + Pt.tx * off;
        const s = G.sample(x, z); if (s.d < 3.8) continue;
        const h = q === 0 ? rr(.11, .25) : rr(.18, .43);
        dummy.position.set(x, s.h + .005, z); dummy.rotation.set(0, r() * 6.28, 0); dummy.scale.set(rr(.34, .62), h, rr(.34, .62)); dummy.updateMatrix();
        g.push(...dummy.matrix.elements);
      }
      if (r() < .35) {
        const side = r() < .5 ? -1 : 1, off = side * rr(4.2, 8), x = Pt.x - Pt.tz * off, z = Pt.z + Pt.tx * off, s = G.sample(x, z);
        if (s.d > 3.9) { dummy.position.set(x, s.h, z); dummy.rotation.set(0, 0, 0); const h = rr(.14, .28); dummy.scale.set(rr(.16, .27), h, rr(.16, .27)); dummy.updateMatrix(); f[r() < .33 ? 0 : 1].push(...dummy.matrix.elements); }
      }
    }
    c = {g: new Float32Array(g), f: f.map(a => new Float32Array(a))};
    grassCache.set(k, c); if (grassCache.size > 24) grassCache.delete(grassCache.keys().next().value);
    return c;
  }
  let grassAt = -1e9;
  function refillGrass(m, force) {
    if (!Q.grass) { grassMesh.visible = false; flowerMesh.forEach(f => f.visible = false); return; }
    if (!force && Math.abs(m - grassAt) < 10) return;
    grassAt = m;
    const k0 = Math.floor((m - 40) / 50), k1 = Math.floor((m + Q.grassAhead) / 50);
    let ng = 0; const nf = [0, 0];
    for (let k = Math.max(0, k0); k <= k1 && k * 50 < C.len; k++) {
      const c = grassChunk(k);
      const n = Math.min(c.g.length / 16, grassMesh.instanceMatrix.count - ng); grassMesh.instanceMatrix.array.set(c.g.subarray(0, n * 16), ng * 16); ng += n;
      for (let i = 0; i < 2; i++) { const fm = flowerMesh[i], n2 = Math.min(c.f[i].length / 16, fm.instanceMatrix.count - nf[i]); fm.instanceMatrix.array.set(c.f[i].subarray(0, n2 * 16), nf[i] * 16); nf[i] += n2; }
    }
    grassMesh.count = ng; grassMesh.visible = true; grassMesh.instanceMatrix.needsUpdate = true; grassMesh.computeBoundingSphere();
    flowerMesh.forEach((f, i) => { f.count = nf[i]; f.visible = true; f.instanceMatrix.needsUpdate = true; f.computeBoundingSphere(); });
  }

  /* ---------- bogen en borden (bij echte route-afstanden), gestreamd op routepositie ---------- */
  const nf1 = new Intl.NumberFormat('nl-BE', {maximumFractionDigits: 1, minimumFractionDigits: 1});
  const events = [];
  {
    const loop = Math.hypot(C.X[0] - C.X[C.n - 1], C.Z[0] - C.Z[C.n - 1]) < 80;
    events.push({m: 12, arch: loop ? 'startfinish' : 'start', p: {title: loop ? 'START · FINISH' : 'START', sub: route.name || ''}});
    if (!loop) events.push({m: route.len - 6, arch: 'finish', p: {title: 'FINISH', sub: route.name || ''}});
    const realE = m => { pointAt(C, m, Pq); return Pq.y; }, Pq = {};
    for (const c of route.climbs || []) {
      const col = route.colorFor ? route.colorFor(c.avg) : '#b87840';
      events.push({m: c.a, arch: 'klim', p: {title: 'BEKLIMMING ' + c.nr, sub: `${nf1.format(c.len / 1000)} km · gem. ${nf1.format(c.avg)}% · max ${nf1.format(c.max)}%`, color: col}});
      events.push({m: c.b, arch: 'top', p: {title: 'TOP', sub: 'Beklimming ' + c.nr + ' · +' + Math.round(c.gain) + ' m'}});
      if (c.a > 560) events.push({m: c.a - 500, sign: 'voorklim', side: 1, p: {big: '500 m', small: 'tot klim ' + c.nr, color: '#1f2a24'}});
      for (let m = c.a + 40; m < c.b - 80; m += 250) {
        const e2 = Math.min(c.b, m + 250), g = (realE(e2) - realE(m)) / (e2 - m) * 100 / 1;
        events.push({m, sign: 'helling', side: 1, p: {big: Math.round(g) + '%', small: '▲ ' + nf1.format((c.b - m) / 1000) + ' km', color: route.colorFor ? route.colorFor(g) : '#c1833c'}});
      }
    }
    for (let m = 1000; m < route.len - 200; m += 1000) events.push({m, sign: 'km', side: -1, p: {big: String(m / 1000), small: 'km'}});
    events.sort((a, b) => a.m - b.m);
  }
  const footGeo = (() => { const b = new GeometryBatch(); for (const s of [-1, 1]) { const g = new THREE.BoxGeometry(1.06, 1.4, 1.24); g.translate(s * 4.95, -.7, 0); b.add(g); g.dispose(); } return b.finish('boogvoet'); })();
  const live = new Map();
  function disposeObj(o) {
    o.traverse(x => { if (x.isMesh) { if (x.geometry !== footGeo) x.geometry.dispose(); const ms = Array.isArray(x.material) ? x.material : [x.material]; ms.forEach(mm => { if (mm === footMat) return; mm.map?.dispose(); mm.dispose(); }); } });
  }
  function streamEvents(m) {
    const Pe = {};
    events.forEach((e, i) => {
      const inside = e.m > m - P.archBehind && e.m < m + P.archAhead, have = live.get(i);
      if (inside && !have) {
        pointAt(C, e.m, Pe);
        const yaw = Math.atan2(Pe.tx, Pe.tz);
        let o;
        if (e.arch) {
          o = makeArch(e.arch, e.p); o.position.set(Pe.x, Pe.y + .015, Pe.z);
          o.add(new THREE.Mesh(footGeo, footMat));
        } else {
          o = makeSign(e.sign, e.p); const off = e.side * 4.75, x = Pe.x - Pe.tz * off, z = Pe.z + Pe.tx * off;
          o.position.set(x, surfY(x, z), z);
        }
        o.rotation.y = yaw;
        o.traverse(x => { if (x.isMesh) { x.castShadow = true; x.receiveShadow = true; } });
        root.add(o); live.set(i, o); shadowDirty = true;
      } else if (!inside && have && (e.m < m - P.archBehind - 60 || e.m > m + P.archAhead + 100)) {
        root.remove(have); disposeObj(have); live.delete(i);
      }
    });
  }

  /* ---------- wolken (ver, zonder schaduw), schuiven mee met de camera ---------- */
  const clouds = [];
  { const r = random(77); for (let i = 0; i < 9; i++) { const m = new THREE.Mesh(new THREE.PlaneGeometry(1, 1), mats.cloud); const w = 180 + r() * 110; m.scale.set(w, w * .34, 1); m.userData = {ax: r() * 3000, az: r() * 3000, y: 125 + r() * 110}; m.frustumCulled = false; m.name = 'wolk'; scene.add(m); clouds.push(m); } }

  /* ---------- renners ---------- */
  const me = makeRider({ghost: false, jersey: '#f08a3c'}), ghost = makeRider({ghost: true});
  scene.add(me.yaw, ghost.yaw); ghost.yaw.visible = false;
  const meShadow = me.tilt.getObjectByName('contactschaduw');
  let crank = 0, crankG = 0, lastGhostM = null, camMode = 'achter', first = true;
  const camPos = new THREE.Vector3(), camLook = new THREE.Vector3(), want = new THREE.Vector3(), wantLook = new THREE.Vector3();
  const pA = {}, pB = {}, pC = {}, pQ = {}, pF = {};
  function placeRider(r, m, theta, g, speed, dt) {
    pointAt(C, m - 1.2, pA); pointAt(C, m + 1.2, pB); pointAt(C, m, pC);
    const dx = pB.x - pA.x, dz = pB.z - pA.z, dy = pB.y - pA.y, hl = Math.hypot(dx, dz) || 1, o = Math.min(P.riderSide, SF.half(m) - .45);
    r.yaw.position.set(pC.x - pC.tz * o, pC.y + .015, pC.z + pC.tx * o);
    r.yaw.rotation.y = Math.atan2(dx, dz);
    r.tilt.rotation.x = -Math.atan2(dy, hl);
    r.setSpeed(speed);
    r.pose(theta, g > 7.5 ? 1 : 0, g < -2.5 && speed > 11 ? 1 : 0, dt);
  }

  /* ---------- profielen toepassen ---------- */
  function applyQuality(name) {
    qName = PROFILES[name] ? name : 'gebalanceerd'; Q = PROFILES[qName];
    renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, Q.dpr));
    renderer.shadowMap.enabled = Q.shadow; sun.castShadow = Q.shadow;
    hemi.intensity = Q.shadow ? 1.48 : 1.56; sun.intensity = Q.shadow ? 2.3 : 2.25;
    me.yaw.traverse(o => { if (o.isMesh && o.name !== 'contactschaduw') o.castShadow = Q.live; });
    if (meShadow) meShadow.visible = !Q.live;
    treesDirty = true; shadowDirty = true; grassAt = -1e9;
    resize();
  }

  /* ---------- streaming per frame ---------- */
  let scanAt = {x: Infinity, z: Infinity}, lastM = 0, shadowAt = {x: Infinity, z: Infinity};
  let streamMax = 0;
  function stream(cx, cz, fx, fz, m, budget) {
    const ts = performance.now();
    if (Math.hypot(cx - scanAt.x, cz - scanAt.z) > 16) { scanAt = {x: cx, z: cz}; scanTiles(cx, cz); scanRoad(cx, cz); }
    if (Math.abs(m - lastM) > 20 || !live.size) { lastM = m; streamEvents(m); }
    runJobs(budget);
    refillTrees(cx, cz, fx, fz);
    refillGrass(m);
    streamMax = Math.max(streamMax, performance.now() - ts);
  }
  function settle(m) {
    pointAt(C, m, pC);
    scanAt = {x: Infinity, z: Infinity}; lastM = -1e9;
    stream(pC.x, pC.z, pC.tx, pC.tz, m, 0);
    while (jobs.length) runJobs(1e9);
    refillTrees(pC.x, pC.z, pC.tx, pC.tz, true); refillGrass(m, true);
  }

  let lost = false, disposed = false;
  const onLost = e => { e.preventDefault(); lost = true; };
  const onRestored = () => { lost = false; shadowDirty = true; };
  canvas.addEventListener('webglcontextlost', onLost); canvas.addEventListener('webglcontextrestored', onRestored);

  function update(s) {
    if (disposed) return;
    const dt = Math.max(0, Math.min(.1, Number.isFinite(s.dt) ? s.dt : .016));
    const m = Math.max(-50, Math.min(C.len + 50, s.m || 0)), speed = s.speed || 0;
    crank += (s.cadence || 0) / 60 * Math.PI * 2 * dt;
    placeRider(me, m, crank, s.g || 0, speed, dt);
    if (s.ghostM != null) {
      const gs = lastGhostM != null && dt > 0 ? Math.max(0, Math.min(25, (s.ghostM - lastGhostM) / dt)) : speed;
      lastGhostM = s.ghostM; ghost.yaw.visible = true; crankG += (gs > .5 ? 85 : 0) / 60 * Math.PI * 2 * dt;
      placeRider(ghost, s.ghostM, crankG, s.g || 0, gs, dt);
    } else { ghost.yaw.visible = false; lastGhostM = null; }
    // camera (zelfde standen en gedrag als de oude wereld)
    pointAt(C, m, pC); const rx = -pC.tz, rz = pC.tx;
    if (camMode === 'zij') {
      want.set(pC.x + rx * 15 - pC.tx * 3, pC.y + 2.8, pC.z + rz * 15 - pC.tz * 3);
      wantLook.set(pC.x + pC.tx * 4, pC.y + 1.2, pC.z + pC.tz * 4);
    } else if (camMode === 'hoog') {
      pointAt(C, m - 45, pQ); pointAt(C, m + 40, pF); want.set(pQ.x, pQ.y + 34, pQ.z); wantLook.set(pF.x, pF.y, pF.z);
    } else {
      pointAt(C, m - 7.5, pQ); pointAt(C, m + 16, pF);
      const eye = pC.y + 1.6 + Math.max(0, pQ.y - pC.y) * .5;
      want.set(pQ.x + rx * 1.1, Math.max(eye + .9, surfY(pQ.x + rx * 1.1, pQ.z + rz * 1.1) + 1.5), pQ.z + rz * 1.1);
      wantLook.set(pF.x + rx * .8, eye + (pF.y - pC.y) * .35, pF.z + rz * .8);
    }
    const k = first ? 1 : 1 - Math.exp(-Math.max(dt, .016) * 5); first = false;
    camPos.lerp(want, k); camLook.lerp(wantLook, k);
    camera.position.copy(camPos); camera.lookAt(camLook);
    // trillen op kasseien en onverhard (hangt af van de afgelegde meters, niet van de framesnelheid)
    const sk = SF.has && camMode === 'achter' && speed > 1 ? SF.at(m).k : '';
    if (sk === 'sett' || sk === 'gravel' || sk === 'dirt' || sk === 'paving') {
      const amp = (sk === 'sett' ? .016 : sk === 'paving' ? .005 : .008) * Math.min(1.4, .4 + speed / 9);
      camera.position.y += amp * (Math.sin(m * 13.1) * .55 + Math.sin(m * 31.7 + 1.3) * .3 + Math.sin(m * 57.3 + .4) * .15);
      camera.rotation.z += amp * .35 * Math.sin(m * 9.3 + .7);
    }
    sky.position.copy(camPos);
    for (const c of clouds) {
      const u = c.userData, wrap = v => ((v % 3000) + 3000) % 3000 - 1500;
      c.position.set(camPos.x + wrap(u.ax - camPos.x * .6), u.y, camPos.z + wrap(u.az - camPos.z * .6));
      c.quaternion.copy(camera.quaternion);
    }
    const fx = camLook.x - camPos.x, fz = camLook.z - camPos.z, fl = Math.hypot(fx, fz) || 1;
    stream(camPos.x, camPos.z, fx / fl, fz / fl, m, P.buildMs);
    // schaduw: lokaal, gecachet (Gebalanceerd) of elk frame (Hoog)
    if (Q.shadow) {
      const moved = Math.hypot(pC.x - shadowAt.x, pC.z - shadowAt.z);
      if (Q.live || shadowDirty || moved > P.shadowRefresh) {
        shadowAt = {x: pC.x, z: pC.z}; shadowDirty = false;
        sun.target.position.set(Math.round(pC.x + pC.tx * 20), pC.y, Math.round(pC.z + pC.tz * 20));
        sun.position.copy(sun.target.position).add(new THREE.Vector3(...P.sunDir)); sun.target.updateMatrixWorld();
        renderer.shadowMap.needsUpdate = true;
      }
    } else { sun.target.position.set(pC.x, pC.y, pC.z); sun.position.copy(sun.target.position).add(new THREE.Vector3(...P.sunDir)); sun.target.updateMatrixWorld(); }
    if (lost) return;
    renderer.info.reset(); shadowStats = {triangles: 0, calls: 0};
    renderer.render(scene, camera);
  }
  function resize() {
    const w = canvas.clientWidth || innerWidth, h = canvas.clientHeight || innerHeight;
    renderer.setSize(w, h, false); camera.aspect = w / h; camera.updateProjectionMatrix();
  }
  function dispose() {
    if (disposed) return; disposed = true;
    canvas.removeEventListener('webglcontextlost', onLost); canvas.removeEventListener('webglcontextrestored', onRestored);
    const geos = new Set(), mtls = new Set(), texs = new Set();
    scene.traverse(o => {
      if (o.geometry) geos.add(o.geometry);
      if (o.material) (Array.isArray(o.material) ? o.material : [o.material]).forEach(m => mtls.add(m));
      if (o.isInstancedMesh) o.dispose();
    });
    protoCache.forEach(pr => Object.values(pr).forEach(g => geos.add(g)));
    [grassGeo, ...flowers, blobGeo, footGeo, boxG].forEach(g => geos.add(g));
    lmCache.forEach(v => geos.add(v.geometry));
    const all = [mats.road, mats.gravel, mats.grass, mats.bare, ...Object.values(mats.fields), mats.brick, mats.plaster, mats.roof, mats.slate, mats.bark, mats.birch, mats.canopy, mats.leaves, mats.grassCards, mats.cloud, mats.blob, ...usedMats];
    all.forEach(m => mtls.add(m));
    mtls.forEach(m => { for (const v of Object.values(m)) if (v && v.isTexture) texs.add(v); });
    texs.add(terr.texture);
    geos.forEach(g => g.dispose()); mtls.forEach(m => m.dispose()); texs.forEach(t => t.dispose());
    if (renderer.shadowMap) sun.shadow.map?.dispose();
    renderer.dispose();
  }
  applyQuality(qName);
  settle(0);
  const tBuild = performance.now() - T0;
  if (opts.debug) window.__dbg2 = {C, G, plan, tiles, scene, renderer, camera, P, PROFILES};
  return {
    update, resize, dispose, settle,
    setCamera(mode) { camMode = mode; first = true; },
    setQuality(name) { applyQuality(name); },
    refreshShadow() { shadowDirty = true; },
    finish() { renderer.getContext().finish(); },
    info: () => ({
      triangles: renderer.info.render.triangles - shadowStats.triangles, calls: renderer.info.render.calls - shadowStats.calls,
      shadowTriangles: shadowStats.triangles, shadowCalls: shadowStats.calls,
      geometries: renderer.info.memory.geometries, textures: renderer.info.memory.textures,
      quality: qName, tiles: tiles.size, jobs: jobs.length, trees: treeCount.near + '/' + treeCount.far,
      streamMax: +streamMax.toFixed(1), resetStream: (streamMax = 0, undefined), plan: plan.count, buildMs: Math.round(tBuild), planMs: Math.round(tPlan)
    })
  };
}
