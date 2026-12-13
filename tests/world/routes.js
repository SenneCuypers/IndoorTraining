/* TESTROUTES – alleen voor world-test.html en de prestatietests.
 * Synthetische, deterministische GPX-achtige routes ({name, pts:[[lat,lon,ele]]}).
 * Ze komen nergens in de routebibliotheek van de app terecht. */
const rng = seed => { let s = seed >>> 0; return () => ((s = (Math.imul(s, 1664525) + 1013904223) >>> 0) / 4294967296); };

/* kronkelende weg met heuvels; cross = er bij aan het einde een lus over de eigen weg leggen */
export function synthRoute(km, seed = 1, {name, hills = 1, cross = false, outBack = false} = {}) {
  const r = rng(seed), lat0 = 50.85, lon0 = 3.6, kx = Math.cos(lat0 * Math.PI / 180) * 111320, kz = 110540;
  const step = 10, n = Math.round(km * 1000 / step);
  let x = 0, z = 0, h = r() * 6.28, curv = 0;
  const P = [];
  const H = [];                                      // heuvels langs de afstand
  for (let i = 0; i < km * 0.35; i++) H.push([r() * km * 1000, 15 + r() * 70 * hills, 300 + r() * 900]);
  const ele = m => 20 + H.reduce((s, [c, a, w]) => s + a * Math.exp(-(((m - c) / w) ** 2)), 0) + 3 * Math.sin(m / 230);
  const half = outBack ? Math.floor(n / 2) : n;
  for (let i = 0; i <= half; i++) {
    curv += (r() - .5) * .0025; curv *= .985;
    if (i % 400 === 0 && r() < .3) curv += (r() - .5) * .03;   // af en toe een scherpe bocht
    h += curv * step + (cross && i > half * .8 ? .0016 * step : 0);
    x += Math.sin(h) * step; z += Math.cos(h) * step;
    P.push([x, z, ele(i * step)]);
  }
  if (outBack) for (let i = P.length - 2; i >= 0; i--) P.push([P[i][0], P[i][1], P[i][2]]);
  return {name: name || `Test ${km} km`, pts: P.map(([X, Z, e]) => [+(lat0 + Z / kz).toFixed(6), +(lon0 + X / kx).toFixed(6), +e.toFixed(1)])};
}
/* fictieve heuvelronde van ±13 km met drie klimmen (dezelfde als vroeger in world-test) */
export function heuvelronde() {
  const pts = [], N = 1300, c = [50.80, 3.70], hills = [[.13, 48, .032], [.42, 72, .05], [.72, 38, .017]];
  for (let k = 0; k <= N; k++) {
    const t = k / N, a = t * Math.PI * 2, r = .018 + .004 * Math.sin(2 * a + 1) + .0015 * Math.sin(7 * a);
    const ele = 25 + hills.reduce((s, [p, h, w]) => s + h * Math.exp(-(((t - p) / w) ** 2)), 0) + 2 * Math.sin(17 * a);
    pts.push([+(c[0] + r * Math.sin(a) * .63).toFixed(6), +(c[1] + r * Math.cos(a)).toFixed(6), +ele.toFixed(1)]);
  }
  return {name: 'Heuvelronde', pts};
}
export const TEST_ROUTES = {
  heuvel: heuvelronde,
  t10: () => synthRoute(10, 11, {name: 'Test 10 km'}),
  t40: () => synthRoute(40, 42, {name: 'Test 40 km (kruist zichzelf)', cross: true}),
  t150: () => synthRoute(150, 150, {name: 'Test 150 km', hills: .8}),
  heenterug: () => synthRoute(12, 7, {name: 'Test heen en terug 12 km', outBack: true})
};
