/* Rollenroutes – 3D-wereld in het ritscherm (weergave "3D" bij routes)
 *
 * Schakelaar in Instellingen › Weergave:  3D-wereld = Nieuw (v2) | Oud (v1) | Uit,  kwaliteit = Automatisch | Licht | Gebalanceerd | Hoog.
 * De wereld toont alleen: afstand, snelheid en helling komen uit de rit (ride.js). Tussen twee ritberekeningen
 * (om de 250 ms) wordt de positie voor het beeld vloeiend doorgetrokken met de huidige snelheid – dat verandert
 * niets aan de rit zelf. Het tekenen stopt als de 3D-weergave niet zichtbaar is of de app op de achtergrond staat.
 */
(() => {
const RR = window.RR, $ = RR.$, S = () => RR.settings;
const ios = /iPad|iPhone|iPod/.test(navigator.userAgent) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
let world = null, kind = '', building = null, raf = 0, lastF = 0, shown = false, ride = null, cam = 'achter', fpsN = 0, fpsT = 0;

const enabled = () => S().world3d !== 'uit';
const quality = () => S().worldQ || (ios ? 'licht' : 'gebalanceerd');
function syncBody() { document.body.classList.toggle('w3d', enabled()); }
syncBody();

async function ensure(r) {
  const want = S().world3d === 'v1' ? 'v1' : 'v2';
  if (world && kind === want && ride === r) return world;
  if (building) return building;
  close();
  ride = r; kind = want;
  $('w3dMsg').hidden = false; $('w3dMsg').textContent = '3D-wereld bouwen…';
  building = (async () => {
    try {
      const mod = await import(want === 'v1' ? './world.js' : './world2.js');
      if (ride !== r) return null;
      const A = r.A, canvas = $('w3d');
      world = mod.createWorld(canvas, {name: r.title, pts: r.pts, d: A.d, e: A.e, g: A.g, len: A.len, climbs: r.climbs, colorFor: RR.bandC, surf: r.surf ? r.surf.runs : null}, {quality: quality()});
      world.setCamera(cam);
      $('w3dMsg').hidden = true;
      return world;
    } catch (e) {
      console.error(e); world = null;
      $('w3dMsg').textContent = 'De 3D-wereld kon niet starten op dit toestel. Kies Kaart of zet de 3D-wereld uit bij Instellingen › Weergave.';
      return null;
    } finally { building = null; }
  })();
  return building;
}
function frame(now) {
  raf = 0;
  if (!shown || !world || document.hidden) return;
  raf = requestAnimationFrame(frame);
  const st = RR.rideState && RR.rideState(); if (!st) return;
  const dt = Math.min(.1, lastF ? (now - lastF) / 1000 : 0); lastF = now;
  const r = st.ride, moving = !r.paused && !r.finished && r.cd <= 0;
  const m = Math.min(r.len, r.m + (moving ? r.v * Math.min(.35, (now - st.lastTick) / 1000) : 0));
  const pos = RR.posAt(r.A, r.pts, m), cad = RR.trainer.cadence();
  const ghostM = r.ghost && RR.ghostAt ? RR.ghostAt(r.ghost, r.elapsed + (moving ? Math.min(.35, (now - st.lastTick) / 1000) : 0)) : null;
  world.update({m, speed: moving ? r.v : 0, cadence: moving && cad ? cad : 0, g: pos.g, ghostM, dt});
  // bescheiden fps-meter in de hoek (alleen zichtbaar met ?fps=1)
  fpsN++; if (!fpsT) fpsT = now;
  if (now - fpsT > 2000) { const fps = fpsN * 1000 / (now - fpsT); fpsN = 0; fpsT = now; if ($('w3dFps')) { const i = world.info(); $('w3dFps').textContent = `${Math.round(fps)} fps · ${Math.round(i.triangles / 1000)}k · ${i.calls} · ${i.quality || kind}`; } }
}
function start() { if (!raf && shown && world) { lastF = 0; raf = requestAnimationFrame(frame); } }
function close() {
  if (raf) cancelAnimationFrame(raf); raf = 0;
  if (world) { try { world.dispose(); } catch (e) {} }
  world = null; ride = null; kind = '';
  // een nieuw canvas: een WebGL-context kan na dispose niet altijd opnieuw gebruikt worden
  const c = $('w3d'), n = c.cloneNode(); c.replaceWith(n);
}
RR.w3d = {
  enabled,
  async show(r) {
    shown = true;
    const w = await ensure(r);
    if (w && shown) { w.resize(); start(); }
  },
  hide() { shown = false; if (raf) cancelAnimationFrame(raf); raf = 0; },
  camera() { cam = cam === 'achter' ? 'zij' : cam === 'zij' ? 'hoog' : 'achter'; if (world) world.setCamera(cam); return cam; },
  close
};
$('w3dCam').addEventListener('click', () => { const c = RR.w3d.camera(); $('w3dCam').querySelector('span').textContent = {achter: 'Achter', zij: 'Zijkant', hoog: 'Boven'}[c]; });
addEventListener('resize', () => { if (world) world.resize(); });
document.addEventListener('visibilitychange', () => { if (!document.hidden) start(); });
RR.on('rideend', () => { shown = false; close(); });
RR.on('settings', () => {
  syncBody();
  if (!world) return;
  const want = S().world3d === 'v1' ? 'v1' : 'v2';
  if (!enabled() || want !== kind) { const r = ride, was = shown; close(); if (enabled() && was && r) RR.w3d.show(r); return; }
  if (world.setQuality) world.setQuality(quality());
});
if (new URLSearchParams(location.search).get('fps') === '1') $('w3dFps').hidden = false;
})();
