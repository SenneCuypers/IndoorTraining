// gesproken coach + rit hervatten na een crash (simulator, versnelde klok)
// gebruik: python3 -m http.server 8765 (in de repo), dan: node tests/ride/coach-herstel.js
const {chromium} = require('playwright');
const ok = (c, m) => { console.log((c ? 'OK   ' : 'FOUT ') + m); if (!c) process.exitCode = 1; };
const URL = 'http://localhost:' + (process.env.PORT || 8765) + '/';
const FAKE = () => {
  window.__said = [];
  const fake = {speak(u) { if (u.text.trim()) window.__said.push(u.text); }, cancel() {}, getVoices() { return []; }, addEventListener() {}};
  Object.defineProperty(window, 'speechSynthesis', {value: fake, configurable: true});
  localStorage.setItem('rollenroutes.settings.v1', JSON.stringify(Object.assign(JSON.parse(localStorage.getItem('rollenroutes.settings.v1') || '{}'), {world3d: 'uit'})));
};
(async () => {
  const b = await chromium.launch();
  const ctx = await b.newContext({viewport: {width: 1280, height: 800}});
  await ctx.route(/(cartocdn|arcgisonline|opentopomap|gstatic|googleapis|overpass-api)/, r => r.abort());
  await ctx.addInitScript(FAKE);
  const errs = [];
  const open = async () => {
    const p = await ctx.newPage();
    p.on('pageerror', e => errs.push(e.message));
    p.on('console', m => { if (m.type() === 'error' && !/ERR_FAILED|Failed to load/.test(m.text())) errs.push(m.text()); });
    await p.clock.install();
    await p.goto(URL); await p.clock.runFor(1500);
    return p;
  };
  const sim = async p => { await p.click('#devBtn'); await p.click('#tSim'); await p.clock.runFor(300); if (await p.evaluate(() => document.getElementById('setdlg').open)) await p.click('#setClose'); };
  const said = p => p.evaluate(() => window.__said);
  const run = async (p, s) => { for (let t = 0; t < s; t += 20) await p.clock.runFor(20000); };

  /* ---------- workout ---------- */
  let p = await open();
  await sim(p);
  await p.evaluate(() => RR.ride.start({mode: 'workout', wo: {id: 'x', name: 'Testblokken', steps: [
    {t: 'steady', d: 90, p: .6, name: 'Blok A'}, {t: 'steady', d: 300, p: .9, name: 'Blok B', cad: [90, 95]},
    {t: 'repeat', n: 2, steps: [{t: 'steady', d: 30, p: 1.2, name: 'Hard'}, {t: 'recovery', d: 30, p: .5, name: 'Rustig'}]},
    {t: 'cooldown', d: 120, p: .6, p2: .4}]}}));
  await run(p, 3 + 90 + 250);
  let s = await said(p);
  console.log('   gezegd:', JSON.stringify(s));
  ok(s.includes('Blok A. 1 minuut 30, 150 watt.'), 'workout: begin interval uitgesproken');
  ok(s.includes('Nog tien seconden. Daarna Blok B, 225 watt.'), 'workout: 10 s vooraf het volgende blok');
  ok(s.some(x => /^Blok B\. 5 minuten, 225 watt\. Cadans 90 tot 95\.$/.test(x)), 'workout: blok met cadans');
  ok(s.includes('Nog één minuut.'), 'workout: laatste minuut');
  const t0 = await p.textContent('#iTime');
  await p.clock.runFor(16000);                                    // zeker één keer bewaard
  const tSaved = await p.textContent('#iTime');
  /* crash: pagina zonder afsluiten weg, nieuwe pagina in dezelfde browser */
  await p.close({runBeforeUnload: false});
  p = await open(); await p.clock.runFor(1500);
  ok(await p.evaluate(() => document.getElementById('cdlg').open && /onderbroken/.test(document.getElementById('cMsg').textContent)), 'herstel: vraag om verder te rijden na herstart');
  ok(await p.isVisible('#recoverGo'), 'herstel: knop "Verder rijden" in de banner');
  await p.click('#cYes'); await p.clock.runFor(500);
  ok(await p.evaluate(() => document.getElementById('setdlg').open), 'herstel: zonder trainer eerst verbinden');
  await p.click('#tSim'); await p.clock.runFor(1500);
  ok(await p.isVisible('#live') && !(await p.evaluate(() => document.getElementById('setdlg').open)), 'herstel: rit gaat verder na verbinden');
  await p.clock.runFor(4000);
  const tRes = await p.textContent('#iTime');
  const sec = x => x.split(':').reduce((a, v) => a * 60 + +v, 0);
  console.log('   tijd voor crash', t0, '/ bewaard ~', tSaved, '/ na hervatten', tRes);
  ok(sec(tRes) >= sec(tSaved) - 16 && sec(tRes) <= sec(tSaved) + 3, 'herstel: tijd loopt verder vanaf het bewaarde punt');
  s = await said(p);
  console.log('   gezegd:', JSON.stringify(s));
  ok(s.includes('Verder met Testblokken.'), 'herstel: "verder met"');
  ok(s.some(x => /^Blok B\. \d+ seconden, 225 watt|^Hard\.|^Rustig\./.test(x)), 'herstel: huidig blok opnieuw met de resterende tijd');
  await run(p, 260);
  s = await said(p);
  ok(s.includes('Hard. 300 watt.') && s.includes('Rustig. 125 watt.'), 'workout: korte blokken kort');
  ok(s.includes('Workout voltooid. Goed gedaan!'), 'workout: einde');
  ok(await p.evaluate(() => document.getElementById('donedlg').open), 'workout: eindscherm');
  const rec = await p.evaluate(async () => (await RR.db.get('kv', 'lastride')));
  ok(!rec.live && rec.rec.length > 500, 'na de finish: niet meer te hervatten, opname compleet (' + rec.rec.length + ' s)');
  await p.click('#doneClose'); await p.clock.runFor(500);

  /* ---------- route ---------- */
  await p.evaluate(() => location.hash = 'route/demo'); await p.clock.runFor(800);
  const info = await p.evaluate(() => ({len: RR.routes.A.len, climbs: RR.routes.climbs.map(k => [Math.round(k.a), Math.round(k.b)])}));
  console.log('   demo', JSON.stringify(info));
  await p.evaluate(() => RR.trainer.setSimPower(300));
  await p.click('#stRide');
  await run(p, 1500);
  s = await said(p);
  console.log('   gezegd:', JSON.stringify(s.slice(-8)));
  ok(s.some(x => /^Vertrek\. .* te gaan\.$/.test(x)), 'route: vertrek');
  ok(s.some(x => /^Over 500 meter: /.test(x)) && s.some(x => / begint\./.test(x)), 'route: klim aangekondigd en begin');
  ok(s.some(x => /erop\. Tijd /.test(x)), 'route: tijd bovenaan uitgesproken');
  const dSaved = await p.evaluate(() => RR.rideState().ride.m);
  await p.clock.runFor(16000);
  const dBefore = await p.evaluate(() => RR.rideState().ride.m);
  await p.close({runBeforeUnload: false});
  p = await open(); await p.clock.runFor(1500);
  ok(await p.evaluate(() => document.getElementById('cdlg').open), 'route-herstel: vraag na herstart');
  await p.click('#cYes'); await p.clock.runFor(500); await p.click('#tSim'); await p.clock.runFor(5000);
  const st = await p.evaluate(() => { const r = RR.rideState(); return r && {m: r.ride.m, title: r.ride.title, len: r.ride.len}; });
  console.log('   voor crash', Math.round(dBefore), 'm / na hervatten', st && Math.round(st.m));
  ok(st && st.m >= dSaved - 5 && st.m <= dBefore + 200, 'route-herstel: verder vanaf de bewaarde afstand');
  ok(st && st.len === info.len, 'route-herstel: zelfde route');
  /* coach uit */
  await p.evaluate(() => { RR.setSetting('voice', '0'); window.__said.length = 0; });
  await run(p, 300);
  ok((await said(p)).length === 0, 'coach uit: niets gezegd');
  ok(!errs.length, 'geen JS-fouten ' + JSON.stringify(errs));
  await b.close();
})();
