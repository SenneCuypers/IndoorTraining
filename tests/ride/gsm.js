// gsm met 3D-wereld: hoekblokken, profielstrook, knoppen na een tik (staand en liggend)
// gebruik: python3 -m http.server 8765 (in de repo), dan: node tests/ride/gsm.js
const {chromium, devices} = require('playwright');
const ok = (c, m) => { console.log((c ? 'OK   ' : 'FOUT ') + m); if (!c) process.exitCode = 1; };
const URL = 'http://localhost:' + (process.env.PORT || 8765) + '/';
const SHOT = process.env.SHOTS || '';
(async () => {
  const b = await chromium.launch({args: ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader']});
  const errs = [];
  for (const [n, vp] of [['staand', {width: 402, height: 658}], ['liggend', {width: 750, height: 322}]]) {
    const ctx = await b.newContext({...devices['iPhone 13'], viewport: vp});
    await ctx.route(/(cartocdn|arcgisonline|opentopomap|gstatic|googleapis|overpass-api)/, r => r.abort());
    const p = await ctx.newPage();
    p.on('pageerror', e => errs.push(e.message));
    await p.goto(URL); await p.waitForTimeout(1500);
    await p.evaluate(() => RR.trainer.startSim()); await p.waitForTimeout(800);
    await p.evaluate(() => { location.hash = 'route/demo'; }); await p.waitForTimeout(1500);
    await p.evaluate(() => RR.ride.start({mode: 'route'})); await p.waitForTimeout(5000);
    const st = () => p.evaluate(() => {
      const L = document.getElementById('live'), q = s => document.querySelector(s), box = e => e.getBoundingClientRect();
      const l = q('.phL'), r = q('.phR'), strip = box(q('#lStrip'));
      return {ph3: L.classList.contains('ph3'), ctl: +getComputedStyle(q('.lctrl')).opacity, hint: !q('#phHint').hidden,
        L: l && box(l), R: r && box(r), strip, vw: innerWidth, vh: innerHeight, cv: document.getElementById('cv').height,
        cells: l ? [...l.querySelectorAll('.cell')].map(c => c.id).concat([...r.querySelectorAll('.cell')].map(c => c.id)) : []};
    });
    let s = await st();
    ok(s.ph3, `${n}: hoekindeling actief`);
    ok(s.cells.join() === 'cPow,cSpd,cCad,cHr,cGr,cTime,cDist', `${n}: links vermogen/snelheid/cadans/hartslag, rechts helling/tijd/afstand`);
    ok(s.L.left < 20 && s.R.right > s.vw - 20 && s.L.width < 140 && s.R.width < 140, `${n}: twee smalle blokken in de hoeken`);
    ok(s.strip.width > s.vw - 30 && s.strip.height < (n === 'staand' ? 70 : 60), `${n}: profielstrook over de hele breedte, laag (${Math.round(s.strip.height)} px)`);
    ok(s.ctl === 0 && s.hint, `${n}: knoppen verborgen, hint zichtbaar`);
    const vis = (s.vh - s.strip.height - Math.max(s.L.height, s.R.height)) / s.vh;
    console.log(`   vrij 3D-beeld in het midden: ${Math.round(vis * 100)}% van de hoogte`);
    await p.tap('#stage3d', {position: {x: vp.width / 2, y: vp.height / 2}}); await p.waitForTimeout(400);
    ok((await st()).ctl === 1, `${n}: tik toont de knoppen`);
    await p.waitForTimeout(4500);
    ok((await st()).ctl === 0, `${n}: knoppen weer weg na 4 s`);
    await p.tap('#stage3d', {position: {x: vp.width / 2, y: vp.height / 2}}); await p.waitForTimeout(300);
    await p.click('#pauseBtn'); await p.waitForTimeout(5000);
    ok((await st()).ctl === 1, `${n}: tijdens pauze blijven de knoppen staan`);
    await p.click('#pauseBtn'); await p.waitForTimeout(500);
    if (SHOT) await p.screenshot({path: `${SHOT}/gsm-${n}.png`});
    // naar kaart: gewone indeling terug
    await p.evaluate(() => document.querySelector('#lDots [data-p=map]').click()); await p.waitForTimeout(500);
    s = await st();
    ok(!s.ph3, `${n}: op de kaart de gewone indeling`);
    ok(await p.evaluate(() => [...document.getElementById('lPanel').children].map(c => c.id).join()) === 'cPow,cCad,cHr,cSpd,cGr,cInt,cTime,cDist', `${n}: cijfers in de oorspronkelijke volgorde terug`);
    await ctx.close();
  }
  // iPad blijft ongewijzigd
  const ctx = await b.newContext({...devices['iPad Pro 11'], viewport: {width: 1194, height: 834}});
  await ctx.route(/(cartocdn|arcgisonline|opentopomap|gstatic|googleapis|overpass-api)/, r => r.abort());
  const p = await ctx.newPage(); p.on('pageerror', e => errs.push(e.message));
  await p.goto(URL); await p.waitForTimeout(1500);
  await p.evaluate(() => RR.trainer.startSim()); await p.waitForTimeout(800);
  await p.evaluate(() => { location.hash = 'route/demo'; }); await p.waitForTimeout(1500);
  await p.evaluate(() => RR.ride.start({mode: 'route'})); await p.waitForTimeout(4000);
  ok(await p.evaluate(() => !document.getElementById('live').classList.contains('ph3') && +getComputedStyle(document.querySelector('.lctrl')).opacity === 1), 'iPad: gewone indeling, knoppen zichtbaar');
  ok(!errs.length, 'geen JS-fouten' + (errs.length ? ': ' + errs.join(' | ') : ''));
  await b.close();
})();
