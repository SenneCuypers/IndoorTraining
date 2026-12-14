// wegdek uit OpenStreetMap: ophalen (nagebootste Overpass), koppelen, routestudio, coach en rolweerstand
// gebruik: python3 -m http.server 8765 (in de repo), dan: node tests/ride/wegdek.js
const {chromium} = require('playwright');
const ok = (c, m) => { console.log((c ? 'OK   ' : 'FOUT ') + m); if (!c) process.exitCode = 1; };
const URL = 'http://localhost:' + (process.env.PORT || 8765) + '/';
const SHOT = process.env.SHOTS || '.';

/* noord-zuidroute van 2 km; asfalt (steenweg), kasseien, grindpad; spoor rechts, kanaal links */
const lat0 = 50.80, lon0 = 3.60, dLat = m => m / 110540, dLon = m => m / (Math.cos(lat0 * Math.PI / 180) * 111320);
const PTS = []; for (let m = 0; m <= 2000; m += 25) PTS.push([+(lat0 + dLat(m)).toFixed(6), +(lon0 + dLon(Math.sin(m / 300) * 3)).toFixed(6), 20]);
const line = (m0, m1, off) => { const g = []; for (let m = m0; m <= m1; m += 50) g.push({lat: lat0 + dLat(m), lon: lon0 + dLon(off)}); return g; };
const OSM = {elements: [
  {type: 'way', id: 1, tags: {highway: 'secondary', surface: 'asphalt', name: 'Steenweg'}, geometry: line(-100, 820, 1)},
  {type: 'way', id: 2, tags: {highway: 'unclassified', surface: 'sett', name: 'Oude Kwaremont'}, geometry: line(800, 1500, 0)},
  {type: 'way', id: 3, tags: {highway: 'track', tracktype: 'grade2'}, geometry: line(1500, 2100, -1)},
  {type: 'way', id: 4, tags: {highway: 'residential', name: 'Zijstraat'}, geometry: [{lat: lat0 + dLat(400), lon: lon0 - dLon(300)}, {lat: lat0 + dLat(400), lon: lon0 + dLon(300)}]},
  {type: 'way', id: 5, tags: {railway: 'rail', electrified: 'contact_line'}, geometry: line(150, 1250, 35)},
  {type: 'way', id: 6, tags: {waterway: 'canal'}, geometry: line(1300, 2100, -40)},
  {type: 'way', id: 7, tags: {building: 'house'}, geometry: [{lat: lat0 + dLat(100), lon: lon0 + dLon(12)}, {lat: lat0 + dLat(100), lon: lon0 + dLon(22)}, {lat: lat0 + dLat(110), lon: lon0 + dLon(22)}, {lat: lat0 + dLat(100), lon: lon0 + dLon(12)}]}
]};

(async () => {
  const b = await chromium.launch();
  const ctx = await b.newContext({viewport: {width: 1280, height: 800}});
  await ctx.route(/(cartocdn|arcgisonline|opentopomap|gstatic|googleapis)/, r => r.abort());
  let asked = 0, fail = false, lastBody = '';
  await ctx.route('https://overpass-api.de/**', r => {
    asked++; lastBody = r.request().postData() || '';
    if (fail) return r.fulfill({status: 429, headers: {'Access-Control-Allow-Origin': '*'}, body: 'te druk'});
    r.fulfill({status: 200, contentType: 'application/json', headers: {'Access-Control-Allow-Origin': '*'}, body: JSON.stringify(OSM)});
  });
  await ctx.addInitScript(() => {
    window.__said = [];
    Object.defineProperty(window, 'speechSynthesis', {value: {speak(u) { if (u.text.trim()) window.__said.push(u.text); }, cancel() {}, getVoices() { return []; }, addEventListener() {}}, configurable: true});
    localStorage.setItem('rollenroutes.settings.v1', JSON.stringify(Object.assign(JSON.parse(localStorage.getItem('rollenroutes.settings.v1') || '{}'), {world3d: 'uit'})));
  });
  const errs = [];
  const p = await ctx.newPage();
  p.on('pageerror', e => errs.push(e.message));
  p.on('console', m => { if (m.type() === 'error' && !/ERR_FAILED|Failed to load/.test(m.text())) errs.push(m.text()); });
  await p.clock.install(); await p.goto(URL); await p.clock.runFor(1500);
  await p.click('#devBtn'); await p.click('#tSim'); await p.clock.runFor(300); await p.click('#setClose');
  await p.evaluate(async pts => { await RR.db.put('routes', 'wtest', {id: 'wtest', name: 'Kasseitest', pts, created: Date.now()}); await RR.lib.reload(); }, PTS);
  const key = await p.evaluate(() => RR.lib.items.find(x => x.name === 'Kasseitest').key);

  /* ---------- routestudio: automatisch ophalen ---------- */
  await p.evaluate(k => { location.hash = 'route/' + k; }, key);
  for (let i = 0; i < 20 && !(await p.isVisible('#surfBar')); i++) await p.clock.runFor(500);
  ok(asked === 1, `Overpass één keer gevraagd (${asked})`);
  ok(/way\(around:22,50\.8,3\.6/.test(decodeURIComponent(lastBody)) && /railway/.test(decodeURIComponent(lastBody)), 'vraag bevat de routestrook, wegen en spoor');
  ok(await p.isVisible('#surfBar'), 'wegdekbalk zichtbaar');
  const list = await p.textContent('#surfList'), sect = await p.textContent('#surfSect'), hint = await p.textContent('#surfHint');
  console.log('   lijst:', list.replace(/\s+/g, ' '), '| stroken:', sect.replace(/\s+/g, ' '), '|', hint);
  ok(/Kasseien\s*0,7 km/.test(list) && /Asfalt/.test(list) && /Grind/.test(list), 'kasseien, asfalt en grind met lengtes');
  ok(/Kasseistrook Oude Kwaremont/.test(sect) && /Langs het spoor.*rechts/.test(sect) && /Langs het water.*links/.test(sect), 'stroken: kasseien met straatnaam, spoor rechts, water links');
  ok(/100% van de route herkend/.test(hint), 'herkenning 100%');
  const M = await p.evaluate(() => RR.routes.osm && RR.routes.osm.runs.map(r => [Math.round(r.a), Math.round(r.b), r.k, r.w, r.mk]));
  console.log('   runs:', JSON.stringify(M));
  ok(M && M.length === 3 && M[0][2] === 'asphalt' && M[0][4] === 2 && M[1][2] === 'sett' && M[2][2] === 'gravel', 'runs: asfalt met markering, kasseien, grind');
  await p.click('#surfSect li[data-sx="0"]'); await p.clock.runFor(400);
  ok(await p.inputValue('#selA') === '0.8', 'klik op kasseistrook selecteert hem');
  await p.screenshot({path: SHOT + '/wegdek-studio.png'});
  // hover-tip noemt het wegdek
  const fb = await p.locator('#fig').boundingBox();
  await p.mouse.move(fb.x + fb.width * .55, fb.y + fb.height * .6); await p.clock.runFor(200);
  ok(/Kasseien, Oude Kwaremont/.test(await p.textContent('#tip')), 'profieltip noemt wegdek en straat');

  /* ---------- bewerkte route gebruikt dezelfde gegevens ---------- */
  await p.click('#tRev'); await p.clock.runFor(800);
  ok(asked === 1 && await p.isVisible('#surfBar'), 'omgekeerde route: wegdek zonder nieuwe vraag');
  ok(await p.evaluate(() => RR.routes.osm.runs[0].k === 'gravel'), 'omgekeerd begint op grind');
  await p.click('#stUndo'); await p.clock.runFor(500);

  /* ---------- rijden: coach en rolweerstand ---------- */
  await p.evaluate(() => RR.trainer.setSimPower(220));
  await p.click('#stRide');
  const seen = {};
  for (let t = 0; t < 600 && !(await p.evaluate(() => document.getElementById('donedlg').open)); t += 2) {
    await p.clock.runFor(2000);
    const s = await p.evaluate(() => ({m: RR.ride.cur && RR.ride.cur.m, crr: RR.trainer.st.crr || 0, v: RR.ride.cur && RR.ride.cur.v}));
    if (s.m == null) continue;
    const zone = s.m > 300 && s.m < 780 ? 'asfalt' : s.m > 860 && s.m < 1480 ? 'kassei' : s.m > 1560 && s.m < 1950 ? 'grind' : null;
    if (zone) (seen[zone] = seen[zone] || []).push(s);
  }
  const avg = (a, k) => a ? a.reduce((x, y) => x + y[k], 0) / a.length : NaN;
  console.log('   crr asfalt/kassei/grind:', avg(seen.asfalt, 'crr'), avg(seen.kassei, 'crr'), avg(seen.grind, 'crr'), '| km/u:', [seen.asfalt, seen.kassei, seen.grind].map(a => (avg(a, 'v') * 3.6).toFixed(1)).join(' / '));
  ok(avg(seen.asfalt, 'crr') === 0 && Math.abs(avg(seen.kassei, 'crr') - 0.009) < 1e-4 && Math.abs(avg(seen.grind, 'crr') - 0.008) < 1e-4, 'trainer: rolweerstand 0,009 op kasseien, 0,008 op grind, standaard op asfalt');
  ok(avg(seen.kassei, 'v') < avg(seen.asfalt, 'v') - 0.3, 'virtuele snelheid lager op kasseien');
  const said = await p.evaluate(() => window.__said);
  console.log('   coach:', said.filter(x => /kassei|grind|verhard/i.test(x)).join(' | '));
  ok(said.some(x => /Over 300 meter: kasseistrook Oude Kwaremont\. 700 meter/.test(x)), 'coach kondigt kasseistrook aan');
  ok(said.some(x => /grindstrook/.test(x)), 'coach kondigt grindstrook aan');
  ok(await p.evaluate(() => !RR.trainer.st.crr), 'na de finish: rolweerstand terug standaard');
  await p.clock.runFor(1500); await p.click('#doneClose'); await p.clock.runFor(500);

  /* ---------- uit te zetten; foutmelding ---------- */
  await p.evaluate(() => RR.setSetting('osm', '0'));
  await p.evaluate(async pts => { await RR.db.put('routes', 'wtest2', {id: 'wtest2', name: 'Elders', pts: pts.map(q => [q[0] + .05, q[1], q[2]]), created: Date.now()}); await RR.lib.reload(); }, PTS);
  const k2 = await p.evaluate(() => RR.lib.items.find(x => x.name === 'Elders').key);
  await p.evaluate(k => { location.hash = 'route/' + k; }, k2); await p.clock.runFor(1500);
  ok(asked === 1 && !(await p.isVisible('#surfBar')) && /Nog geen wegdek/.test(await p.textContent('#surfHint')), 'instelling "alleen op vraag": niets opgehaald');
  fail = true;
  await p.click('#surfGet');
  for (let i = 0; i < 30; i++) await p.clock.runFor(1000);
  console.log('   melding:', await p.textContent('#surfHint'));
  ok(asked === 5 && /Ophalen lukte niet: Overpass is even te druk/.test(await p.textContent('#surfHint')), `fout na 4 pogingen netjes gemeld (${asked})`);
  ok(!errs.length, 'geen JS-fouten' + (errs.length ? ': ' + errs.join(' | ') : ''));
  await b.close();
})();
