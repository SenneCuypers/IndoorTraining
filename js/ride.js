/* Rollenroutes – rijden: natuurkundig model, helling naar de trainer, dashboard, rit opslaan */
(() => {
const RR = window.RR, A = RR.app, $ = id => document.getElementById(id);
const G = 9.81, RHO = 1.225, CDA = 0.32, CRR = 0.004;
const LAST = 'rollenroutes.lastride.v1';

let ride = null, timer = null, wake = null, follow = true, lastTick = 0, lastPan = 0, lastStore = 0;
const powBuf = [];
const lbl = (id, t) => { $(id).querySelector('span').textContent = t; };
const prof = $('prof'), profHome = prof.parentNode, profNext = prof.nextSibling;

/* ---------- starten ---------- */
$('startBtn').onclick = () => {
  if (!A.cur) { RR.toast('Kies eerst een route.'); return; }
  if (!RR.trainer.connected()) { RR.openTrainer(); RR.toast('Verbind eerst je trainer, of kies de simulator.'); return; }
  start();
};
RR.on('trainer', st => {
  // trainer net verbonden terwijl het venster openstaat: niets automatisch starten, alleen knop bijwerken
  $('startBtn').classList.toggle('ready', RR.trainer.connected());
  $('connWarn').hidden = !ride || st.status !== 'lost';
  $('simbar').hidden = !RR.trainer.isSim();
});

function start() {
  A.clearSel();
  ride = {
    route: A.cur.name, routeId: A.cur.id, len: A.R.len,
    m: 0, v: 0, elapsed: 0, rec: [], up: 0, lastEle: null, kj: 0,
    pSum: 0, pN: 0, pMax: 0, lastRec: -1, lastSent: null, lastSendT: 0,
    startT: Date.now(), paused: false, finished: false
  };
  ride.climbs = A.climbs.slice();
  ride.cd = 3;                                   // aftellen 3-2-1
  powBuf.length = 0;
  document.body.classList.add('riding', 'counting');
  $('countN').textContent = '3';
  $('profSlot').appendChild(prof);
  lbl('pauseBtn', 'Pauze'); lbl('stopBtn', 'Stop');
  delete $('stopBtn').dataset.sure;
  $('simbar').hidden = !RR.trainer.isSim();
  $('simPow').value = RR.trainer.simPower();
  $('diffVal').textContent = RR.settings.difficulty + '%';
  follow = true; $('followBtn').hidden = true;
  setTimeout(() => {
    A.map.invalidateSize();
    const p = A.cur.pts[0];
    A.rider.setLatLng([p[0], p[1]]).addTo(A.map);
    A.map.setView([p[0], p[1]], 16, {animate: false});
  }, 60);
  lockScreen();
  sendGrade(true);
  lastTick = performance.now();
  clearInterval(timer); timer = setInterval(tick, 250);
  tick();
}

/* ---------- elke 250 ms ---------- */
function tick() {
  const now = performance.now();
  let dt = (now - lastTick) / 1000; lastTick = now;
  if (dt > 1) dt = 1; // app lag even stil (scherm uit): niet in één keer vooruit springen
  if (!ride) return;
  const P = RR.trainer.power();
  powBuf.push([now, P]);
  while (powBuf.length && now - powBuf[0][0] > 3000) powBuf.shift();
  if (ride.cd > 0) {                             // aftellen: nog niet bewegen
    const before = Math.ceil(ride.cd);
    ride.cd -= dt;
    const n = Math.ceil(ride.cd);
    if (ride.cd <= 0) document.body.classList.remove('counting');
    else if (n !== before) { const c = $('countN'); c.textContent = n; c.style.animation = 'none'; void c.offsetWidth; c.style.animation = ''; }
  } else if (!ride.paused && !ride.finished) {
    const R = A.R, pts = A.cur.pts;
    const pos = RR.posAt(R, pts, ride.m);
    const M = RR.settings.rider + RR.settings.bike;
    const th = Math.atan(pos.g / 100);
    const Fg = M * G * Math.sin(th);
    const Fr = ride.v > 0.1 ? M * G * Math.cos(th) * CRR : 0;
    const Fa = 0.5 * RHO * CDA * ride.v * ride.v;
    const acc = (P / Math.max(ride.v, 1) - Fg - Fr - Fa) / (M + 1.5); // +1,5 kg voor draaiende wielen
    ride.v = Math.max(0, Math.min(30, ride.v + acc * dt));
    ride.m = Math.min(R.len, ride.m + ride.v * dt);
    ride.elapsed += dt;
    ride.kj += P * dt / 1000;
    const np = RR.posAt(R, pts, ride.m);
    if (ride.lastEle != null && np.ele > ride.lastEle) ride.up += np.ele - ride.lastEle;
    ride.lastEle = np.ele;
    const sec = Math.floor(ride.elapsed);
    if (sec > ride.lastRec) {
      ride.lastRec = sec;
      const hr = RR.trainer.hr();
      ride.rec.push({t: Date.now(), lat: np.lat, lon: np.lon, ele: np.ele, d: ride.m, v: ride.v, p: P, cad: RR.trainer.cadence() || 0, hr: hr || 0});
      ride.pSum += P; ride.pN++; if (P > ride.pMax) ride.pMax = P;
    }
    sendGrade(false);
    if (now - lastStore > 30000) { lastStore = now; storeRide(); }
    if (ride.m >= R.len - 0.5) { finish(true); return; }
  }
  render(now);
}

/* ---------- helling naar de trainer ---------- */
function targetGrade() {
  const g = RR.posAt(A.R, A.cur.pts, ride.m).g * RR.settings.difficulty / 100;
  return Math.round(Math.max(-10, Math.min(20, g)) * 10) / 10;
}
function sendGrade(force) {
  if (!ride) return;
  const g = ride.paused ? 0 : targetGrade(), now = performance.now();
  if (!force) {
    if (now - ride.lastSendT < 1000) return;                                              // max 1x per seconde
    if (ride.lastSent != null && Math.abs(g - ride.lastSent) < 0.2 && now - ride.lastSendT < 10000) return;
  }
  ride.lastSent = g; ride.lastSendT = now;
  RR.trainer.setGrade(g);
}

/* ---------- dashboard ---------- */
function render(now) {
  const R = A.R, pts = A.cur.pts, pos = RR.posAt(R, pts, ride.m);
  const p3 = powBuf.length ? powBuf.reduce((s, x) => s + x[1], 0) / powBuf.length : 0;
  const cad = RR.trainer.cadence(), hr = RR.trainer.hr();
  $('dPow').textContent = Math.round(p3);
  const ftp = RR.settings.ftp || 250, z = RR.zone(p3, ftp);
  $('tPow').style.setProperty('--zc', z.c);
  $('dZone').textContent = z.l;
  $('dZbar').style.width = Math.min(100, p3 / (ftp * 1.5) * 100) + '%';
  $('dCad').textContent = cad != null ? Math.round(cad) : '–';
  $('dSpd').textContent = RR.n1(ride.v * 3.6);
  $('dHr').textContent = hr ? Math.round(hr) : '–';
  $('dGr').textContent = RR.pct(pos.g);
  $('tGr').style.setProperty('--gc', RR.BANDS[RR.band(pos.g)].c);
  $('dDist').textContent = (ride.m / 1000).toLocaleString('nl-BE', {minimumFractionDigits: 2, maximumFractionDigits: 2});
  $('dDistL').textContent = '/ ' + RR.km(R.len);
  $('dProg').style.width = (ride.m / R.len * 100).toFixed(2) + '%';
  $('dTime').textContent = RR.fmtTime(ride.elapsed);
  $('dUp').textContent = Math.round(ride.up);
  // beklimming: bezig of in aantocht
  const onC = ride.climbs.find(k => ride.m >= k.a && ride.m < k.b);
  const nextC = ride.climbs.find(k => k.a > ride.m && k.a - ride.m < 3000);
  const cc = $('dClimb');
  if (onC) {
    const left = onC.b - ride.m, eTop = onC.top - pos.ele;
    cc.innerHTML = `<div class="ct"><i style="background:${RR.BANDS[RR.band(onC.avg)].c}">${onC.nr}</i>Klim ${onC.nr}</div>` +
      `<div class="cs">nog <b>${left >= 1000 ? RR.km(left) : Math.round(left) + ' m'}</b> · nog ${Math.max(0, Math.round(eTop))} hm · gem. ${RR.pct(onC.avg)}</div>` +
      `<div class="cp" style="--cc:${RR.BANDS[RR.band(onC.avg)].c}"><i style="width:${((ride.m - onC.a) / onC.len * 100).toFixed(1)}%"></i></div>`;
    cc.hidden = false;
  } else if (nextC) {
    const to = nextC.a - ride.m;
    cc.innerHTML = `<div class="ct"><i style="background:${RR.BANDS[RR.band(nextC.avg)].c}">${nextC.nr}</i>Klim ${nextC.nr} over ${to >= 1000 ? RR.km(to) : Math.round(to / 10) * 10 + ' m'}</div>` +
      `<div class="cs"><b>${RR.km(nextC.len)}</b> aan <b>${RR.pct(nextC.avg)}</b> · +${Math.round(nextC.gain)} m · max ${RR.pct(nextC.max)}</div>`;
    cc.hidden = false;
  } else cc.hidden = true;
  // vooruitblik
  const ahead = Math.min(1000, R.len - ride.m);
  if (ahead > 100) {
    const e1 = RR.posAt(R, pts, ride.m + ahead).ele;
    const i0 = RR.idxAt(R, ride.m), i1 = RR.idxAt(R, ride.m + ahead);
    const s = RR.segStats(R, i0, i1);
    $('dNext').innerHTML = onC || nextC ? '' : `Volgende ${ahead >= 1000 ? 'km' : Math.round(ahead) + ' m'}: gem. <b>${RR.pct((e1 - pos.ele) / ahead * 100)}</b> · max ${RR.pct(s.mx)}`;
  } else $('dNext').innerHTML = '<b>Laatste meters!</b>';
  $('pausedTag').hidden = !ride.paused;
  // kaart en profiel
  A.rider.setLatLng([pos.lat, pos.lon]);
  if (follow && now - lastPan > 1000) { lastPan = now; A.map.panTo([pos.lat, pos.lon], {animate: true, duration: .5}); }
  A.setView([ride.m - 500, ride.m + 4500]);
  A.setRider(ride.m);
}

/* ---------- bediening ---------- */
$('pauseBtn').onclick = () => {
  if (!ride || ride.finished) return;
  ride.paused = !ride.paused;
  lbl('pauseBtn', ride.paused ? 'Verder' : 'Pauze');
  $('pauseBtn').querySelector('use').setAttribute('href', ride.paused ? '#i-play' : '#i-pause');
  sendGrade(true);
  render(performance.now());
};
$('stopBtn').onclick = () => {
  const b = $('stopBtn');
  if (b.dataset.sure !== '1') {
    b.dataset.sure = '1'; lbl('stopBtn', 'Zeker stoppen?');
    setTimeout(() => { if (b.dataset.sure) { delete b.dataset.sure; lbl('stopBtn', 'Stop'); } }, 4000);
    return;
  }
  delete b.dataset.sure;
  finish(false);
};
const diff = d => { RR.setSetting('difficulty', RR.settings.difficulty + d); $('diffVal').textContent = RR.settings.difficulty + '%'; sendGrade(true); };
$('diffMinus').onclick = () => diff(-10);
$('diffPlus').onclick = () => diff(10);
const sim = w => { RR.trainer.setSimPower(w); $('simPow').value = RR.trainer.simPower(); $('simOut').textContent = RR.trainer.simPower() + ' W'; };
$('simPow').addEventListener('input', () => sim(+$('simPow').value));
$('simMinus').onclick = () => sim(RR.trainer.simPower() - 25);
$('simPlus').onclick = () => sim(RR.trainer.simPower() + 25);
$('simOut').textContent = RR.trainer.simPower() + ' W';
A.map.on('dragstart', () => { if (ride && !ride.finished) { follow = false; $('followBtn').hidden = false; } });
$('followBtn').onclick = () => { follow = true; $('followBtn').hidden = true; lastPan = 0; };

/* ---------- scherm aan houden ---------- */
async function lockScreen() {
  try { if (navigator.wakeLock) wake = await navigator.wakeLock.request('screen'); } catch (e) { wake = null; }
}
document.addEventListener('visibilitychange', () => {
  if (document.visibilityState === 'visible' && ride && !ride.finished) lockScreen();
});
addEventListener('beforeunload', e => { if (ride && !ride.finished) { storeRide(); e.preventDefault(); e.returnValue = ''; } });

/* ---------- einde ---------- */
function chart(r) {
  const svg = $('sumChart'), W = 520, H = 150, rec = r.rec;
  svg.setAttribute('viewBox', `0 0 ${W} ${H}`); svg.setAttribute('preserveAspectRatio', 'none');
  svg.hidden = rec.length < 30;               // te korte rit: geen grafiek
  if (rec.length < 2) { svg.innerHTML = ''; return; }
  const n = Math.min(240, rec.length), pick = k => rec[Math.floor(k / (n - 1) * (rec.length - 1))];
  let eLo = 1e9, eHi = -1e9, pHi = 100;
  for (const x of rec) { eLo = Math.min(eLo, x.ele); eHi = Math.max(eHi, x.ele); pHi = Math.max(pHi, x.p); }
  pHi *= 1.15;
  const eS = Math.max(20, eHi - eLo), dMax = Math.max(1, rec[rec.length - 1].d - rec[0].d);
  const X = x => ((x.d - rec[0].d) / dMax * W).toFixed(1);
  let ea = `M0,${H}`, pl = '';
  for (let k = 0; k < n; k++) {
    const x = pick(k);
    ea += `L${X(x)},${(H - 6 - (x.ele - eLo) / eS * (H * .55)).toFixed(1)}`;
    pl += (k ? 'L' : 'M') + `${X(x)},${(H - 4 - x.p / pHi * (H - 14)).toFixed(1)}`;
  }
  ea += `L${W},${H}Z`;
  svg.innerHTML = `<path d="${ea}" fill="rgba(255,255,255,.08)"/><path d="${pl}" fill="none" stroke="#ff7d4a" stroke-width="2" vector-effect="non-scaling-stroke" stroke-linejoin="round"/>`;
}
function summary(r) {
  const avgP = r.pN ? r.pSum / r.pN : 0;
  const hrs = r.rec.filter(x => x.hr > 0).map(x => x.hr);
  return [
    [RR.km(r.m), 'afstand'], [RR.fmtTime(r.elapsed), 'tijd'],
    [RR.n1(r.elapsed > 0 ? r.m / r.elapsed * 3.6 : 0) + ' km/u', 'gem. snelheid'], ['+' + Math.round(r.up) + ' m', 'hoogtemeters'],
    [Math.round(avgP) + ' W', 'gem. vermogen'], [Math.round(r.pMax) + ' W', 'max. vermogen'],
    [Math.round(r.kj) + ' kJ', 'arbeid'], [hrs.length ? Math.round(hrs.reduce((a, b) => a + b, 0) / hrs.length) + ' bpm' : '–', 'gem. hartslag']
  ];
}
function finish(done) {
  if (!ride || ride.finished) return;
  ride.finished = true;
  clearInterval(timer); timer = null;
  RR.trainer.setGrade(0);
  storeRide();
  try { if (wake) wake.release(); } catch (e) {}
  wake = null;
  $('sumTitle').textContent = done ? 'Finish!' : 'Rit gestopt';
  $('sumRoute').textContent = ride.route;
  $('sumStats').innerHTML = summary(ride).map(([v, l]) => `<div class="chip"><b>${RR.esc(v)}</b><small>${RR.esc(l)}</small></div>`).join('');
  chart(ride);
  document.body.classList.remove('counting');
  $('sumdlg').showModal();
}
function fileName(r) {
  const d = new Date(r.startT), p = n => String(n).padStart(2, '0');
  return `${RR.safeName(r.route)} ${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())} ${p(d.getHours())}u${p(d.getMinutes())}.tcx`;
}
$('sumSave').onclick = () => { if (ride) RR.saveFile(fileName(ride), RR.toTCX(ride), 'application/vnd.garmin.tcx+xml'); };
$('sumClose').onclick = () => $('sumdlg').close();
$('sumdlg').addEventListener('close', () => {
  ride = null;
  document.body.classList.remove('riding', 'counting');
  profHome.insertBefore(prof, profNext);
  A.rider.remove();
  A.setRider(null); A.setView(null);
  setTimeout(() => { A.map.invalidateSize(); A.refit(); }, 60);
  showLast();
});

/* ---------- laatste rit bewaren (ook als de app onverwacht sluit) ---------- */
function storeRide() {
  if (!ride || !ride.rec.length) return;
  const keep = ['route', 'startT', 'elapsed', 'm', 'up', 'kj', 'pSum', 'pN', 'pMax', 'rec'];
  const o = {}; keep.forEach(k => { o[k] = ride[k]; });
  try { localStorage.setItem(LAST, JSON.stringify(o)); } catch (e) { console.warn('Rit bewaren mislukt', e); }
}
function getLast() { try { const o = JSON.parse(localStorage.getItem(LAST) || 'null'); return o && Array.isArray(o.rec) && o.rec.length ? o : null; } catch (e) { return null; } }
function showLast() {
  const o = getLast();
  $('lastSec').hidden = !o;
  if (!o) return;
  const d = new Date(o.startT);
  $('lastInfo').textContent = `${o.route} · ${d.toLocaleDateString('nl-BE')} ${d.toLocaleTimeString('nl-BE', {hour: '2-digit', minute: '2-digit'})} · ${RR.km(o.m)} · ${RR.fmtTime(o.elapsed)}`;
}
$('lastDl').onclick = () => { const o = getLast(); if (o) RR.saveFile(fileName(o), RR.toTCX(o), 'application/vnd.garmin.tcx+xml'); };
$('lastDel').onclick = () => {
  const b = $('lastDel');
  if (b.dataset.sure !== '1') { b.dataset.sure = '1'; b.textContent = 'Zeker wissen?'; return; }
  delete b.dataset.sure; b.textContent = 'Wissen';
  try { localStorage.removeItem(LAST); } catch (e) {}
  showLast();
};
showLast();
})();
