// geschiedenis, feedback en opnieuw rijden tegen een spookrenner (simulator, versnelde klok)
// gebruik: python3 -m http.server 8765 (in de repo), dan: node tests/ride/geschiedenis.js
const {chromium} = require('playwright');
const ok = (c, m) => { console.log((c ? 'OK   ' : 'FOUT ') + m); if (!c) process.exitCode = 1; };
const URL = 'http://localhost:' + (process.env.PORT || 8765) + '/';
const SHOT = process.env.SHOTS || '.';
(async () => {
  const b = await chromium.launch();
  const ctx = await b.newContext({viewport: {width: 1280, height: 800}});
  await ctx.route(/(cartocdn|arcgisonline|opentopomap|gstatic|googleapis|overpass-api)/, r => r.abort());
  await ctx.addInitScript(() => {
    window.__said = [];
    Object.defineProperty(window, 'speechSynthesis', {value: {speak(u) { if (u.text.trim()) window.__said.push(u.text); }, cancel() {}, getVoices() { return []; }, addEventListener() {}}, configurable: true});
    localStorage.setItem('rollenroutes.settings.v1', JSON.stringify(Object.assign(JSON.parse(localStorage.getItem('rollenroutes.settings.v1') || '{}'), {world3d: 'uit'})));
  });
  const errs = [];
  const open = async () => {
    const p = await ctx.newPage();
    p.on('pageerror', e => errs.push(e.message));
    p.on('console', m => { if (m.type() === 'error' && !/ERR_FAILED|Failed to load/.test(m.text())) errs.push(m.text()); });
    await p.clock.install(); await p.goto(URL); await p.clock.runFor(1500);
    return p;
  };
  const run = async (p, s) => { for (let t = 0; t < s; t += 20) await p.clock.runFor(20000); };
  const sim = async p => { await p.click('#devBtn'); await p.click('#tSim'); await p.clock.runFor(300); await p.click('#setClose'); };
  const testKey = p => p.evaluate(() => RR.lib.items.find(x => x.name === 'Testklim').key);
  let p = await open();
  await sim(p);
  await p.evaluate(() => { location.hash = 'history'; }); await p.clock.runFor(500);
  ok(await p.isVisible('#v-history') && /Nog geen ritten/.test(await p.textContent('#hList')), 'lege geschiedenis met uitleg');

  /* ---------- workout twee keer ---------- */
  const WO = {id: 'tw1', name: 'Korte test', steps: [{t: 'steady', d: 120, p: .6}, {t: 'steady', d: 120, p: .95, name: 'Hard'}]};
  for (let k = 0; k < 2; k++) {
    await p.evaluate(wo => RR.ride.start({mode: 'workout', wo}), WO);
    await run(p, 250);
    ok(await p.evaluate(() => document.getElementById('donedlg').open), `workout ${k + 1}: eindscherm`);
    await p.clock.runFor(1500);
    ok(await p.isVisible('#doneFb') && await p.isVisible('#doneFeel'), `workout ${k + 1}: feedback en "hoe voelde het" in eindscherm`);
    if (k === 0) { console.log('   feedback:', (await p.textContent('#doneFb')).slice(0, 200)); await p.click('#doneFeel [data-v="4"]'); await p.clock.runFor(300); }
    if (k === 1) ok(await p.evaluate(() => !!RR.ride.cur.prevP), 'workout 2: vorige curve geladen in de grafiek');
    await p.click('#doneClose'); await p.clock.runFor(500);
  }
  const rides = await p.evaluate(async () => (await RR.db.all('rides')).map(([id, r]) => ({id, mode: r.mode, n: r.cols.n, feel: r.feel, a: r.a, size: JSON.stringify(r).length})));
  console.log('   ritten:', JSON.stringify(rides.map(r => [r.id, r.mode, r.n, r.feel, r.a.avgP, r.a.np, r.a.tss, r.a.onTarget, r.size])));
  ok(rides.length === 2 && rides.some(r => r.feel === 4), 'twee ritten bewaard, gevoel bewaard');
  ok(rides.every(r => r.a.onTarget >= 90), 'workout: tijd op doelvermogen berekend');

  /* ---------- korte route: twee keer, tweede keer tegen de eerste ---------- */
  await p.evaluate(async () => {
    const pts = []; for (let i = 0; i <= 270; i++) pts.push([+(50.9 + i * .0001).toFixed(6), 4.4, +(20 + 25 * Math.sin(i / 270 * Math.PI)).toFixed(1)]);
    await RR.db.put('routes', 'ltest', {id: 'ltest', name: 'Testklim', pts, created: Date.now()}); await RR.lib.reload();
  });
  await p.evaluate(() => RR.trainer.setSimPower(260));
  await p.evaluate(k => { location.hash = 'route/' + k; }, await testKey(p)); await p.clock.runFor(800);
  await p.click('#stRide'); await run(p, 700);
  ok(await p.evaluate(() => document.getElementById('donedlg').open), 'route 1: uitgereden');
  await p.clock.runFor(1500); await p.click('#doneClose'); await p.clock.runFor(500);
  // opnieuw rijden vanuit de geschiedenis, iets harder
  await p.evaluate(() => { location.hash = 'history'; }); await p.clock.runFor(500);
  const rows = await p.$$('#hList .hrow'); ok(rows.length === 3, 'lijst toont 3 ritten');
  await rows[0].click(); await p.clock.runFor(800);
  ok(await p.isVisible('#v-rit') && /Testklim/.test(await p.textContent('#rdTitle')), 'detail van de route-rit');
  ok(/Opnieuw rijden tegen deze rit/.test(await p.textContent('#rdAgain')), 'knop opnieuw rijden tegen deze rit');
  ok((await p.$$('#rdBest .brow')).length >= 3 && (await p.$$('#rdZp .hzbar')).length >= 1, 'beste vermogens en zones');
  await p.fill('#rdNote', 'benen zwaar'); await p.dispatchEvent('#rdNote', 'change'); await p.clock.runFor(300);
  await p.screenshot({path: SHOT + '/hist-detail.png', fullPage: true});
  await p.evaluate(() => RR.trainer.setSimPower(300));
  await p.click('#rdAgain'); await p.clock.runFor(8000);
  ok(await p.evaluate(() => !!RR.ride.cur && !!RR.ride.cur.ghost), 'route 2: spookrenner geladen');
  await run(p, 120);
  const tag = await p.textContent('#ghostTag');
  console.log('   tag:', tag);
  ok(await p.isVisible('#ghostTag') && /voor/.test(tag) && /je rit van/.test(tag), 'voorsprong op de spookrenner zichtbaar');
  await p.screenshot({path: SHOT + '/hist-ghost.png'});
  await run(p, 600);
  ok(await p.evaluate(() => document.getElementById('donedlg').open), 'route 2: uitgereden');
  await p.clock.runFor(1500);
  const fb = await p.textContent('#doneFb'); console.log('   feedback:', fb.slice(0, 300));
  ok(/vorige keer/.test(fb) && /−/.test(fb), 'feedback: sneller dan vorige keer');
  ok((await p.evaluate(() => window.__said)).some(x => /voor op/.test(x) || /voorbij/.test(x)), 'coach meldt voorsprong');
  await p.click('#doneClose'); await p.clock.runFor(500);
  ok(await p.evaluate(async () => (await RR.db.get('rides', RR.hist.list()[1].id)).note === 'benen zwaar'), 'notitie bewaard');
  // gewoon starten vanuit de bibliotheek: automatisch tegen je beste rit
  await p.evaluate(k => { location.hash = 'route/' + k; }, await testKey(p)); await p.clock.runFor(800);
  await p.click('#stRide'); await p.clock.runFor(6000);
  ok(await p.evaluate(() => RR.ride.cur.ghostLbl === 'je beste rit'), 'nieuwe rit: automatisch tegen je beste rit');
  await run(p, 60);
  /* crash midden in de rit, niet hervatten → wordt bewaard als niet uitgereden */
  await p.close({runBeforeUnload: false});
  p = await open(); await p.clock.runFor(1000);
  await p.click('#cNo'); await p.clock.runFor(300);
  await sim(p);
  await p.evaluate(() => RR.ride.start({mode: 'free', ctl: 'erg', val: 150})); await run(p, 60);
  await p.click('#stopBtn'); await p.click('#stopBtn'); await p.clock.runFor(1500); await p.click('#doneClose'); await p.clock.runFor(500);
  await p.evaluate(() => { location.hash = 'history'; }); await p.clock.runFor(800);
  const txt = await p.textContent('#hList');
  ok((await p.$$('#hList .hrow')).length === 6 && /niet uitgereden/.test(txt), 'onderbroken rit staat in de geschiedenis (niet uitgereden)');
  ok(/record/.test(txt), 'records zichtbaar in de lijst');
  await p.screenshot({path: SHOT + '/hist-list.png', fullPage: true});
  // wissen
  await (await p.$$('#hList .hrow'))[0].click(); await p.clock.runFor(800);
  await p.click('#rdMore'); await p.click('#menu button.danger'); await p.click('#cYes'); await p.clock.runFor(800);
  for (let i = 0; i < 20 && (await p.$$('#hList .hrow')).length !== 5; i++) await p.clock.runFor(250);   // wissen gaat via IndexedDB (echte tijd)
  ok((await p.$$('#hList .hrow')).length === 5, 'rit gewist');
  ok(!errs.length, 'geen JS-fouten ' + JSON.stringify(errs));
  await b.close();
})();
