/* Rollenroutes – rijden: natuurkundig model, helling naar de trainer, dashboard, rit opslaan */
(() => {
const RR = window.RR, A = RR.app, $ = id => document.getElementById(id);
const G = 9.81, RHO = 1.225, CDA = 0.32, CRR = 0.004;
const LAST = 'rollenroutes.lastride.v1';

let ride = null, timer = null, wake = null, follow = true, lastTick = 0, lastPan = 0, lastStore = 0;
const powBuf = [];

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
  powBuf.length = 0;
  document.body.classList.add('riding');
  $('pauseBtn').textContent = 'Pauze';
  $('stopBtn').textContent = 'Stop';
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
  if (!ride.paused && !ride.finished) {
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
  $('dCad').textContent = cad != null ? Math.round(cad) : '–';
  $('dSpd').textContent = RR.n1(ride.v * 3.6);
  $('dHr').textContent = hr ? Math.round(hr) : '–';
  $('dGr').textContent = RR.pct(pos.g);
  $('tGr').style.setProperty('--gc', RR.BANDS[RR.band(pos.g)].c);
  $('dDist').textContent = (ride.m / 1000).toLocaleString('nl-BE', {minimumFractionDigits: 2, maximumFractionDigits: 2});
  $('dDistL').textContent = 'van ' + RR.km(R.len) + ' · nog ' + RR.km(R.len - ride.m);
  $('dTime').textContent = RR.fmtTime(ride.elapsed);
  $('dUp').textContent = Math.round(ride.up);
  // vooruitblik
  const ahead = Math.min(1000, R.len - ride.m);
  if (ahead > 100) {
    const e1 = RR.posAt(R, pts, ride.m + ahead).ele;
    const i0 = RR.idxAt(R, ride.m), i1 = RR.idxAt(R, ride.m + ahead);
    const s = RR.segStats(R, i0, i1);
    $('dNext').innerHTML = `Volgende ${ahead >= 1000 ? 'km' : Math.round(ahead) + ' m'}: gem. <b>${RR.pct((e1 - pos.ele) / ahead * 100)}</b> · max ${RR.pct(s.mx)} · +${Math.round(s.up)} m`;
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
  $('pauseBtn').textContent = ride.paused ? 'Verder' : 'Pauze';
  sendGrade(true);
  render(performance.now());
};
$('stopBtn').onclick = () => {
  const b = $('stopBtn');
  if (b.dataset.sure !== '1') {
    b.dataset.sure = '1'; b.textContent = 'Zeker stoppen?';
    setTimeout(() => { if (b.dataset.sure) { delete b.dataset.sure; b.textContent = 'Stop'; } }, 4000);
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
  $('sumStats').innerHTML = summary(ride).map(([v, l]) => `<div class="stat"><b>${RR.esc(v)}</b><small>${RR.esc(l)}</small></div>`).join('');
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
  document.body.classList.remove('riding');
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
