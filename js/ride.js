/* Rollenroutes – rijden: één ritscherm voor route, workout en vrij rijden
 *  - fysica (virtuele snelheid), sturen van de trainer (helling of ERG), opnemen, eindscherm, herstel */
(() => {
const RR = window.RR, $ = RR.$, Rt = RR.routes, Wk = RR.W;
const T = () => RR.trainer, S = () => RR.settings;

let ride = null, timer = null, wake = null, follow = true, lastTick = 0, lastPan = 0, lastStore = 0, lastChart = 0, msgT = 0, view = 'map', sat = false, audio = null;
let ccKey = '', ccSvgT = 0, ccTop = 0, viewChosen = false;
RR.rideState = () => ride && ride.mode === 'route' ? {ride, lastTick} : null;
const powBuf = [];
const fig = $('fig'), profHome = $('profHome'), mapEl = $('map'), mapHome = $('mapHome');
const say = (t, urgent) => { if (RR.coach) RR.coach.say(t, urgent); }, C = () => RR.coach;
/* spookrenner: afstand op tijd t (s) en tijd op afstand m (opname = 1 waarde per seconde) */
const ghostAt = (g, t) => { const d = g.d, n = d.length; if (!n) return 0; if (t <= 0) return d[0]; if (t >= n - 1) return d[n - 1]; const i = Math.floor(t), f = t - i; return d[i] + (d[i + 1] - d[i]) * f; };
const ghostTime = (g, m) => { const d = g.d; let lo = 0, hi = d.length - 1; if (hi < 1 || m > d[hi]) return null; while (lo < hi) { const md = (lo + hi) >> 1; if (d[md] < m) lo = md + 1; else hi = md; } if (!lo) return 0; return lo - 1 + (m - d[lo - 1]) / Math.max(1e-6, d[lo] - d[lo - 1]); };
RR.ghostAt = ghostAt;
let ghostDot = null;
let pending = null, pendingT = 0;                      // onderbroken rit die verder gaat zodra de trainer verbonden is
const lbl = (id, t) => { $(id).querySelector('span').textContent = t; };
const clamp = (v, a, b) => Math.max(a, Math.min(b, v));

/* ---------- geluid ---------- */
function beep(f = 880, d = .12, n = 1) {
  if (S().sound !== '1' || !audio) return;
  for (let k = 0; k < n; k++) {
    const t = audio.currentTime + k * (d + .08), o = audio.createOscillator(), g = audio.createGain();
    o.type = 'sine'; o.frequency.value = f; g.gain.setValueAtTime(0.0001, t);
    g.gain.exponentialRampToValueAtTime(.25, t + .01); g.gain.exponentialRampToValueAtTime(0.0001, t + d);
    o.connect(g).connect(audio.destination); o.start(t); o.stop(t + d + .02);
  }
}

/* =====================================================================
 * Vrij rijden: instellen
 * ===================================================================== */
const fr = {mode: 'erg', erg: 180, sim: 2};
function renderFree() {
  document.querySelectorAll('#frMode button').forEach(b => b.classList.toggle('on', b.dataset.fm === fr.mode));
  $('frVal').textContent = fr.mode === 'erg' ? fr.erg : RR.n1(fr.sim);
  $('frUnit').textContent = fr.mode === 'erg' ? 'watt' : '% helling';
  $('frHint').textContent = fr.mode === 'erg'
    ? `De trainer houdt ${fr.erg} W vast (${Math.round(fr.erg / S().ftp * 100)}% van je FTP), hoe snel je ook trapt.`
    : 'De trainer voelt aan als een weg met deze helling. Jij bepaalt het vermogen.';
  const st = T().st;
  $('frDev').innerHTML = T().connected() ? `<span class="ldot" data-s="ready"></span>Verbonden met ${RR.esc(st.name)}` : '<span class="ldot"></span>Nog geen trainer verbonden · <button class="linkbtn" id="frConn">verbinden</button>';
  const c = $('frConn'); if (c) c.onclick = () => RR.openSettings('dev');
}
$('frMode').addEventListener('click', ev => { const b = ev.target.closest('[data-fm]'); if (b) { fr.mode = b.dataset.fm; renderFree(); } });
const frStep = d => { if (fr.mode === 'erg') fr.erg = clamp(fr.erg + d * 10, 50, 600); else fr.sim = clamp(Math.round((fr.sim + d * .5) * 10) / 10, -5, 20); renderFree(); };
$('frMinus').onclick = () => frStep(-1);
$('frPlus').onclick = () => frStep(1);
$('frStart').onclick = () => start({mode: 'free', ctl: fr.mode, val: fr.mode === 'erg' ? fr.erg : fr.sim});
RR.on('view', ({v}) => { if (v === 'free') renderFree(); });
RR.on('devices', () => { if (document.body.dataset.view === 'free') renderFree(); });

/* =====================================================================
 * Starten
 * ===================================================================== */
function start(o, saved) {
  if (ride) return;
  if (!T().connected()) {
    if (saved) { pending = saved; pendingT = Date.now(); RR.openSettings('dev'); RR.toast('Verbind je trainer of kies de simulator: daarna gaat je rit meteen verder.'); }
    else { RR.openSettings('dev'); RR.toast('Verbind eerst je trainer, of kies de simulator.'); }
    return;
  }
  pending = null;
  try { audio = audio || new (window.AudioContext || window.webkitAudioContext)(); audio.resume(); } catch (e) { audio = null; }
  if (C()) C().unlock();
  const ftp = saved && saved.live.ftp || S().ftp;
  ride = {
    mode: o.mode, startT: Date.now(), m: 0, v: 0, elapsed: 0, rec: [], up: 0, lastEle: null, kj: 0,
    pSum: 0, pN: 0, pMax: 0, hrSum: 0, hrN: 0, cadSum: 0, cadN: 0, lastRec: -1,
    paused: false, finished: false, cd: 3, curG: 0, sentG: null, sentGT: 0, sentP: null, sentPT: 0, scale: 1, segIdx: -1, ftp
  };
  if (o.mode === 'route') {
    Rt.clearSel();
    ride.title = Rt.name; ride.pts = Rt.pts; ride.A = Rt.A; ride.len = Rt.A.len; ride.climbs = Rt.climbs.slice(); ride.segRes = [];
    ride.cum = new Float64Array(ride.A.n);                 // klimmeters tot elk punt, voor "nog te klimmen"
    for (let i = 1; i < ride.A.n; i++) ride.cum[i] = ride.cum[i - 1] + Math.max(0, ride.A.e[i] - ride.A.e[i - 1]);
    ride.curG = ride.A.g[0];
    ride.surf = Rt.osm || null; ride.crrF = 1;
    if (!ride.surf && RR.osm) { const pts = ride.pts; RR.osm.get(pts).then(M => { if (ride && ride.pts === pts) ride.surf = M; }).catch(() => {}); }
  } else if (o.mode === 'workout') {
    ride.title = o.wo.name; ride.wo = o.wo; ride.fl = Wk.flat(o.wo); ride.dur = Wk.duration(o.wo);
  } else {
    ride.title = 'Vrij rijden'; ride.ctl = o.ctl; ride.val = o.val;
  }
  if (saved) {                                         // onderbroken rit: verder vanaf waar je was
    RESUME.forEach(k => { if (saved[k] !== undefined) ride[k] = saved[k]; });
    RESUME_LIVE.forEach(k => { if (saved.live[k] !== undefined) ride[k] = saved.live[k]; });
    ride.resumed = true;
    if (o.mode === 'route') { ride.m = Math.min(ride.m, ride.len - 1); ride.curG = RR.posAt(ride.A, ride.pts, ride.m).g; }
  }
  if (o.mode === 'route' && !saved) { ride.sig = RR.routeSig(Rt.pts); ride.routeKey = Rt.W.item.key || ''; }
  if (!saved) { const st0 = ride.startT; RR.db.get('kv', 'lastride').then(x => { if (x && x.live && RR.hist && x.startT !== st0) RR.hist.save(x, false); }).catch(() => {}); }
  loadCompare(o, saved);
  if (!saved && o.mode === 'route') {
    // route apart bewaren, zodat de rit ook na een crash verder kan (ook als de route nog niet bewaard was)
    RR.db.put('kv', 'resumeroute', {key: Rt.W.item.key || '', name: Rt.name, pts: Rt.pts, segs: Rt.W.segs || null}).catch(() => {});
  }
  document.body.classList.add('riding', 'counting');
  document.body.dataset.mode = o.mode;
  $('live').hidden = false;
  $('lMode').textContent = {route: 'Route', workout: 'Workout', free: 'Vrij rijden'}[o.mode];
  $('lName').textContent = o.mode === 'free' ? (o.ctl === 'erg' ? 'Vast vermogen' : 'Helling') : ride.title;
  $('countN').textContent = '3'; $('count').hidden = false;
  lbl('pauseBtn', 'Pauze'); $('pauseBtn').querySelector('use').setAttribute('href', '#i-pause');
  lbl('stopBtn', 'Stop'); delete $('stopBtn').dataset.sure;
  $('lMsg').hidden = true; $('pausedTag').hidden = true;
  applyMetrics();
  if (o.mode === 'route') {
    // ritscherm voor routes: kaart over het hele scherm; geluid en volledig scherm bij de knoppen onderaan
    $('lCtlR').append($('lSound'), $('lFull'));
    Rt.map.dragging.disable();                // één vinger = swipen tussen kaart, profiel en cijfers
    ccKey = ''; ccTop = 0;
  }
  const w3 = RR.w3d && RR.w3d.enabled();
  setView(o.mode === 'route' ? (view === 'prof' || view === 'data' || (view === '3d' && w3) ? view : w3 && !viewChosen ? '3d' : 'map') : 'chart');
  renderAdj(); renderFreeSeg(); renderSim(); renderDev();
  follow = true; $('followBtn').hidden = true;
  $('lFull').hidden = !(document.documentElement.requestFullscreen || document.documentElement.webkitRequestFullscreen);
  soundIcon();
  if (o.mode === 'route') {
    setTimeout(() => {
      Rt.map.invalidateSize();
      const p = ride.pts[0];
      Rt.rider.setLatLng([p[0], p[1]]).addTo(Rt.map);
      Rt.map.setView([p[0], p[1]], 16, {animate: false});
    }, 60);
  }
  lockScreen();
  control(true);
  lastTick = performance.now(); powBuf.length = 0;
  beep(660);
  clearInterval(timer); timer = setInterval(tick, 250);
  tick();
}

/* ---------- weergave van het ritscherm ---------- */
function applyMetrics() {
  const m = S().metrics;
  document.querySelectorAll('#lPanel [data-m]').forEach(c => { c.hidden = !m[c.dataset.m]; });
  $('cGr').hidden = !(ride.mode === 'route' || (ride.mode === 'free' && ride.ctl === 'sim'));
  $('cInt').hidden = ride.mode !== 'workout';
  $('lPanel').dataset.n = [...$('lPanel').querySelectorAll('.cell')].filter(c => !c.hidden).length;
}
/* ---------- gsm met 3D-wereld: cijfers in twee hoekblokken, dunne profielstrook, knoppen na een tik ---------- */
const PHONE = matchMedia('(max-width:720px), (max-height:520px) and (orientation:landscape)');
const PH_L = ['cPow', 'cSpd', 'cCad', 'cHr'], PH_R = ['cGr', 'cTime', 'cDist'];
let ph3 = false, ctlT = 0, hintT = 0;
function phoneLayout() {
  const on = !!(ride && !ride.finished && ride.mode === 'route' && view === '3d' && PHONE.matches);
  if (on === ph3) return;
  ph3 = on;
  const live = $('live'), P = $('lPanel');
  live.classList.toggle('ph3', on);
  if (on) {
    const L = document.createElement('div'), R = document.createElement('div');
    L.className = 'phblk phL'; R.className = 'phblk phR';
    PH_L.forEach(id => L.appendChild($(id))); PH_R.forEach(id => R.appendChild($(id)));
    P.prepend(L, R);
    $('phHint').hidden = false; clearTimeout(hintT); hintT = setTimeout(() => { $('phHint').hidden = true; }, 6000);
  } else {
    ['cPow', 'cCad', 'cHr', 'cSpd', 'cGr', 'cInt', 'cTime', 'cDist'].forEach(id => P.appendChild($(id)));   // vaste volgorde terug
    P.querySelectorAll('.phblk').forEach(b => b.remove());
    live.classList.remove('ctlon'); $('phHint').hidden = true;
  }
  ccTop = 0;
  setTimeout(() => Rt.drawProfile(), 30);
}
function showCtl() {
  if (!ph3) return;
  $('live').classList.add('ctlon'); $('phHint').hidden = true;
  clearTimeout(ctlT); ctlT = setTimeout(() => $('live').classList.remove('ctlon'), 4000);
}
PHONE.addEventListener('change', () => phoneLayout());
$('stage3d').addEventListener('click', ev => { if (ph3 && !ev.target.closest('button')) { if ($('live').classList.contains('ctlon')) { clearTimeout(ctlT); $('live').classList.remove('ctlon'); } else showCtl(); } });
document.querySelector('#live .lctrl').addEventListener('pointerdown', () => { if (ph3 && $('live').classList.contains('ctlon')) showCtl(); });
function setView(v, auto) {
  if (v === 'sat') { sat = true; v = 'map'; }
  view = v;
  $('live').dataset.view = v;
  document.querySelectorAll('#lViews button').forEach(b => b.classList.toggle('on', b.dataset.v === v || (b.dataset.v === 'sat' && sat && v === 'map')));
  document.querySelectorAll('#lDots button').forEach(b => b.classList.toggle('on', b.dataset.p === v));
  $('cCard').hidden = !(ride && ride.mode === 'route' && (v === 'map' || v === '3d'));
  if (RR.w3d) { if (ride && ride.mode === 'route' && v === '3d') RR.w3d.show(ride); else RR.w3d.hide(); }
  if (ride && ride.mode === 'route') {
    if (mapEl.parentNode !== $('stageMap')) $('stageMap').appendChild(mapEl);
    const big = v === 'prof', target = big ? $('stageProf') : $('profSlot');
    if (fig.parentNode !== target) target.appendChild(fig);
    Rt.setCompact(!big);
    Rt.setTiles(sat ? 'sat' : S().mapStyle === 'sat' ? 'dark' : S().mapStyle);
    lbl('lSat', sat ? 'Kaart' : 'Satelliet');
    ccTop = 0;
    setTimeout(() => { Rt.map.invalidateSize(); Rt.drawProfile(); }, 40);
  }
  phoneLayout();
  drawChart(true);
}
/* routes: swipen (of de bolletjes, of pijltjestoetsen) wisselt tussen kaart, profiel en cijfers */
const PAGES = ['3d', 'map', 'prof', 'data'], pages = () => PAGES.filter(p => p !== '3d' || (RR.w3d && RR.w3d.enabled()));
function page(d) {
  if (!ride || ride.mode !== 'route') return;
  const P = pages(), i = clamp(P.indexOf(view) + d, 0, P.length - 1);
  if (P[i] !== view) { viewChosen = true; setView(P[i]); render(performance.now()); }
}
$('lDots').addEventListener('click', ev => { const b = ev.target.closest('[data-p]'); if (b && ride) { viewChosen = true; setView(b.dataset.p); render(performance.now()); } });
$('lSat').onclick = () => { sat = !sat; setView('map'); render(performance.now()); };
let sw = null;
$('live').addEventListener('pointerdown', ev => {
  if (!ride || ride.mode !== 'route' || !ev.isPrimary || ev.target.closest('button,input,.adj,.lctrl')) { sw = null; return; }
  sw = {x: ev.clientX, y: ev.clientY, t: performance.now()};
}, true);
$('live').addEventListener('pointerup', ev => {
  if (!sw) return;
  const dx = ev.clientX - sw.x, dy = ev.clientY - sw.y, dt = performance.now() - sw.t; sw = null;
  if (Math.abs(dx) > 60 && Math.abs(dx) > 1.6 * Math.abs(dy) && dt < 800) page(dx < 0 ? 1 : -1);
}, true);
$('live').addEventListener('pointercancel', () => { sw = null; }, true);
addEventListener('keydown', ev => {
  if (!ride || ride.mode !== 'route' || $('donedlg').open) return;
  if (ev.key === 'ArrowRight') page(1); else if (ev.key === 'ArrowLeft') page(-1);
});
$('lViews').addEventListener('click', ev => { const b = ev.target.closest('[data-v]'); if (b && ride) { viewChosen = true; setView(b.dataset.v); if (ride.mode === 'route') render(performance.now()); } });
function renderAdj() {
  if (!ride) return;
  const m = ride.mode;
  $('adjVal').textContent = m === 'route' ? S().difficulty + '%' : m === 'workout' ? Math.round(ride.scale * 100) + '%' : ride.ctl === 'erg' ? ride.val + ' W' : RR.pct(ride.val);
  $('adjLbl').textContent = m === 'route' ? 'moeilijkheid' : m === 'workout' ? 'intensiteit' : ride.ctl === 'erg' ? 'doelvermogen' : 'helling';
}
function renderFreeSeg() {
  $('lFree').hidden = !ride || ride.mode !== 'free';
  if (ride && ride.mode === 'free') document.querySelectorAll('#lFree button').forEach(b => b.classList.toggle('on', b.dataset.fm === ride.ctl));
}
function renderSim() {
  const show = !!ride && T().isSim() && !(T().st.mode === 'erg');
  $('simbar').hidden = !show;
  if (show) { $('simPow').value = T().simPower(); $('simOut').textContent = T().simPower() + ' W'; }
}
function renderDev() {
  const st = T().st;
  $('lTr').dataset.s = st.status; $('lTrL').textContent = st.name || 'Trainer';
  $('lHrDot').hidden = !st.hrDev; $('lHrL').textContent = st.hrDev ? 'Hartslag' : '';
  $('lHrDot').dataset.s = st.hrBpm ? 'ready' : 'connecting';
  $('connWarn').hidden = !ride || st.status !== 'lost';
}
let trSt = '';
RR.on('trainer', () => {
  const s = T().st.status;
  if (ride && !ride.finished && s !== trSt) {
    if (s === 'lost') say('Verbinding met de trainer verloren.', true);
    else if (s === 'ready' && trSt === 'lost') say('Trainer weer verbonden.');
  }
  trSt = s;
  if (ride) { renderDev(); renderSim(); }
  else if (pending && T().connected() && Date.now() - pendingT < 5 * 60e3) { const o = pending; pending = null; setTimeout(() => { if ($('setdlg').open) $('setdlg').close(); resume(o); }, 400); }
});
$('adjMinus').onclick = () => adj(-1);
$('adjPlus').onclick = () => adj(1);
function adj(d) {
  if (!ride) return;
  if (ride.mode === 'route') RR.setSetting('difficulty', S().difficulty + d * 10);
  else if (ride.mode === 'workout') ride.scale = clamp(Math.round((ride.scale + d * .05) * 100) / 100, .5, 1.5);
  else if (ride.ctl === 'erg') ride.val = clamp(ride.val + d * 10, 30, 1000);
  else ride.val = clamp(Math.round((ride.val + d * .5) * 10) / 10, -5, 20);
  renderAdj(); control(true); render(performance.now());
}
$('lFree').addEventListener('click', ev => {
  const b = ev.target.closest('[data-fm]'); if (!b || !ride || ride.mode !== 'free' || b.dataset.fm === ride.ctl) return;
  ride.ctl = b.dataset.fm;
  ride.val = ride.ctl === 'erg' ? Math.max(100, Math.round(T().power() / 10) * 10 || fr.erg) : 1;
  $('lName').textContent = ride.ctl === 'erg' ? 'Vast vermogen' : 'Helling';
  renderFreeSeg(); renderAdj(); applyMetrics(); control(true); renderSim();
});
$('simPow').addEventListener('input', () => { T().setSimPower(+$('simPow').value); $('simOut').textContent = T().simPower() + ' W'; });
$('lSound').onclick = () => { RR.setSetting('sound', S().sound === '1' ? '0' : '1'); soundIcon(); };
const soundIcon = () => $('lSound').querySelector('use').setAttribute('href', S().sound === '1' ? '#i-sound' : '#i-mute');
$('lFull').onclick = () => {
  const d = document, el = d.documentElement;
  if (d.fullscreenElement || d.webkitFullscreenElement) (d.exitFullscreen || d.webkitExitFullscreen).call(d);
  else (el.requestFullscreen || el.webkitRequestFullscreen).call(el);
};

/* =====================================================================
 * Elke 250 ms
 * ===================================================================== */
function curSeg() { return ride.fl[Math.min(ride.fl.length - 1, Math.max(0, Wk.at(ride.fl, ride.elapsed).i))]; }
function physGrade() {
  if (ride.mode === 'route') return RR.posAt(ride.A, ride.pts, ride.m).g;
  if (ride.mode === 'workout') { const s = curSeg(); return s.type === 'grade' ? s.g : 0; }
  return ride.ctl === 'sim' ? ride.val : 0;
}
function tick() {
  const now = performance.now();
  let dt = (now - lastTick) / 1000; lastTick = now;
  if (dt > 1) dt = 1;                          // app lag even stil (scherm uit): niet in één keer vooruit
  if (!ride) return;
  let P = T().power();
  if (!isFinite(P) || P < 0 || P > 2500) P = 0;   // onzinnige sensorwaarden negeren
  powBuf.push([now, P]);
  while (powBuf.length && now - powBuf[0][0] > 3000) powBuf.shift();
  if (ride.cd > 0) {
    const before = Math.ceil(ride.cd);
    ride.cd -= dt;
    const n = Math.ceil(ride.cd);
    if (ride.cd <= 0) {
      document.body.classList.remove('counting'); $('count').hidden = true; beep(1046, .25);
      if (ride.resumed) say(`Verder met ${ride.title}.`);
      if (ride.mode === 'workout') onInterval(curSeg());
      else if (ride.mode === 'route' && !ride.resumed) say(`Vertrek. ${C() ? C().dist(ride.len) : ''} te gaan.`);
      else if (!ride.resumed) say('Vertrek.');
    }
    else if (n !== before) { const c = $('countN'); c.textContent = n; c.style.animation = 'none'; void c.offsetWidth; c.style.animation = ''; beep(660); }
  } else if (!ride.paused && !ride.finished) {
    const q = RR.phys.params(S()), g = physGrade();
    if (ride.mode === 'route') q.crr *= surfF();
    ride.v = RR.phys.step(ride.v, P, g, dt, q);
    const dm = ride.v * dt;
    ride.m += dm; ride.elapsed += dt; ride.kj += P * dt / 1000;
    if (ride.mode === 'route') {
      ride.m = Math.min(ride.len, ride.m);
      const np = RR.posAt(ride.A, ride.pts, ride.m);
      if (ride.lastEle != null && np.ele > ride.lastEle) ride.up += np.ele - ride.lastEle;
      ride.lastEle = np.ele;
      segTiming(ride.m - dm, ride.m);
      routeCues(ride.m - dm, ride.m);
      ghostCues(dt);
    } else if (g > 0) ride.up += dm * g / 100;
    if (ride.mode === 'workout') {
      const s = curSeg();
      if (s.i !== ride.segIdx) onInterval(s);
      const left = s.t0 + s.d - ride.elapsed, nb = Math.ceil(left);
      if (nb <= 3 && nb >= 1 && ride.fl[s.i + 1] && ride.lastBeep !== s.i * 10 + nb) { ride.lastBeep = s.i * 10 + nb; beep(740, .09); }
      workoutCues(s, left + dt, left);
    }
    if (ride.mode === 'free') { const a = Math.floor((ride.elapsed - dt) / 600), b = Math.floor(ride.elapsed / 600); if (b > a && b > 0) say(`${b * 10} minuten. Gemiddeld ${Math.round(ride.pSum / Math.max(1, ride.pN))} watt.`); }
    const sec = Math.floor(ride.elapsed);
    if (sec > ride.lastRec) { ride.lastRec = sec; record(P); }
    control(false, dt);
    if (now - lastStore > 15000) { lastStore = now; storeRide(); }
    if (ride.mode === 'route' && ride.m >= ride.len - 0.5) { finish(true); return; }
    if (ride.mode === 'workout' && ride.elapsed >= ride.dur) { finish(true); return; }
  } else control(false, dt);
  render(now);
}
/* tijd per segment: start bij het begin, stop aan het einde (alleen als je het hele stuk reed) */
function segTiming(m0, m1) {
  ride.climbs.forEach((k, i) => {
    let r = ride.segOn && ride.segOn[i];
    if (!r && m0 <= k.a && m1 > k.a) {
      const f = (k.a - m0) / Math.max(1e-6, m1 - m0);
      (ride.segOn = ride.segOn || {})[i] = {t0: ride.elapsed - (1 - f) * ((m1 - m0) / Math.max(0.01, ride.v)), p0: ride.pSum, n0: ride.pN, up0: ride.up};
    } else if (r && m0 < k.b && m1 >= k.b) {
      const f = (k.b - m0) / Math.max(1e-6, m1 - m0), t = ride.elapsed - (1 - f) * ((m1 - m0) / Math.max(0.01, ride.v)) - r.t0;
      const n = ride.pN - r.n0, w = n ? Math.round((ride.pSum - r.p0) / n) : 0;
      ride.segRes.push({name: RR.segName(k), len: k.len, avg: k.avg, t, w, kmh: k.len / Math.max(1, t) * 3.6});
      delete ride.segOn[i];
      RR.toast(`${RR.segName(k)}: ${RR.fmtTime(t)} · ${w} W · ${RR.n1(k.len / Math.max(1, t) * 3.6)} km/u`);
      if (C()) say(`${RR.segName(k)} erop. Tijd ${C().dur(t)}. Gemiddeld ${w} watt.`);
    }
  });
}
function record(P) {
  const hr = T().hr(), cad = T().cadence(), r = {t: Date.now(), d: ride.m, v: ride.v, p: P, cad: cad || 0, hr: hr || 0, lap: 0};
  if (ride.mode === 'route') { const np = RR.posAt(ride.A, ride.pts, ride.m); r.lat = np.lat; r.lon = np.lon; r.ele = np.ele; }
  if (ride.mode === 'workout') { const s = curSeg(); r.lap = s.i; r.tg = Wk.watts(s, ride.elapsed - s.t0, ride.ftp, ride.scale); }
  if (ride.mode === 'free' && ride.ctl === 'erg') r.tg = ride.val;
  ride.rec.push(r);
  ride.pSum += P; ride.pN++; if (P > ride.pMax) ride.pMax = P;
  if (hr) { ride.hrSum += hr; ride.hrN++; }
  if (cad) { ride.cadSum += cad; ride.cadN++; }
}
/* ---------- vergelijken met een vorige rit ---------- */
function loadCompare(o, saved) {
  if (!RR.hist) return;
  const R0 = ride, L = saved ? saved.live : {}, self = 'r' + Math.round(ride.startT).toString(36);
  if (o.mode === 'route') {
    const want = o.ghost || L.ghostId || null;
    Promise.resolve(want || (S().ghost !== '0' && ride.sig ? RR.hist.bestFor(ride.sig) : null))
      .then(id => id && id !== self ? RR.hist.ghost(id) : null)
      .then(g => { if (!g || ride !== R0) return; ride.ghost = g; ride.ghostId = g.id; ride.ghostLbl = want ? 'je rit van ' + new Date(g.startT).toLocaleDateString('nl-BE', {day: 'numeric', month: 'short'}) : 'je beste rit'; })
      .catch(() => {});
  } else if (o.mode === 'workout') {
    Promise.resolve(o.prev || L.prevId || (ride.wo && ride.wo.id ? RR.hist.lastWorkout(ride.wo.id) : null))
      .then(id => id && id !== self ? RR.hist.prevCurve(id) : null)
      .then(p => { if (p && ride === R0) { ride.prevP = p.p; ride.prevId = p.id; drawChart(); } })
      .catch(() => {});
  }
}
const gapTxt = s => { s = Math.abs(s); return s < 60 ? Math.round(s) + ' s' : RR.fmtTime(s); };
function ghostLead() { if (!ride.ghost) return null; const t = ghostTime(ride.ghost, ride.m); return t == null ? null : t - ride.elapsed; }
function ghostView(R) {
  const tag = $('ghostTag');
  if (!ride.ghost) { tag.hidden = true; return; }
  const gm = Math.min(R.len, ghostAt(ride.ghost, ride.elapsed)), gp = RR.posAt(R, ride.pts, gm);
  if (!ghostDot) ghostDot = L.circleMarker([gp.lat, gp.lon], {radius: 7, color: '#bfe9ff', weight: 2, fillColor: '#bfe9ff', fillOpacity: .45, interactive: false}).addTo(Rt.map);
  else ghostDot.setLatLng([gp.lat, gp.lon]);
  const lead = ride.cd > 0 ? null : ghostLead();
  tag.hidden = lead == null;
  if (lead == null) return;
  tag.dataset.s = lead > .5 ? 'voor' : lead < -.5 ? 'achter' : '';
  tag.innerHTML = `<b>${Math.abs(lead) <= .5 ? 'gelijk' : (lead > 0 ? '▲ ' : '▼ ') + gapTxt(lead) + (lead > 0 ? ' voor' : ' achter')}</b><span>op ${RR.esc(ride.ghostLbl || 'je vorige rit')}</span>`;
}
function ghostCues(dt) {
  if (!C() || !ride.ghost) return;
  const lead = ghostLead(); if (lead == null) return;
  const sgn = lead > 3 ? 1 : lead < -3 ? -1 : 0;
  if (sgn && ride.ghostSgn && sgn !== ride.ghostSgn) say(sgn > 0 ? `Je gaat ${ride.ghostLbl || 'je vorige rit'} voorbij.` : `${ride.ghostLbl === 'je beste rit' ? 'Je beste rit' : 'Je vorige rit'} gaat je voorbij.`);
  if (sgn) ride.ghostSgn = sgn;
  const a = Math.floor((ride.elapsed - dt) / 180), b = Math.floor(ride.elapsed / 180);
  if (b > a && b > 0 && Math.abs(lead) >= 2) say(`Je ligt ${C().dur(Math.abs(lead))} ${lead > 0 ? 'voor' : 'achter'} op ${ride.ghostLbl || 'je vorige rit'}.`);
}

/* ---------- gesproken coach ---------- */
const crossed = (a, b, x) => a < x && b >= x;          // afstand of tijd ging net over x
const once = key => { ride.said = ride.said || {}; if (ride.said[key]) return false; ride.said[key] = 1; return true; };
function target(s, into) {
  if (s.type === 'grade') return `op ${C().pct(s.g)} helling`;
  if (s.type === 'free') return 'vrij rijden';
  const a = Math.round(Wk.watts(s, into, ride.ftp, ride.scale)), b = Math.round(Wk.watts(s, s.d, ride.ftp, ride.scale));
  return Wk.TYPES[s.type].ramp && Math.abs(b - a) >= 10 ? `van ${a} naar ${b} watt` : `${a} watt`;
}
function intervalText(s, left) {
  if (s.d < 60) return `${s.name}. ${target(s, s.d - left)}.`;                       // korte blokken: kort houden
  return `${s.name}. ${C().dur(left)}, ${target(s, s.d - left)}.` + (s.cad ? ` Cadans ${s.cad[0]} tot ${s.cad[1]}.` : '');
}
function workoutCues(s, l0, l1) {
  if (!C() || l1 <= 0) return;
  const nx = ride.fl[s.i + 1];
  if (s.d >= 600 && crossed(-l0, -l1, -s.d / 2) && once(s.i + 'h')) say('Halfweg dit blok.');
  if (s.d >= 240 && crossed(-l0, -l1, -60) && once(s.i + 'm')) say('Nog één minuut.');
  if (nx && s.d >= 60 && crossed(-l0, -l1, -10) && once(s.i + 't')) say(`Nog tien seconden. Daarna ${nx.name}, ${target(nx, 0)}.`);
}
function routeCues(m0, m1) {
  if (!C() || m1 <= m0) return;
  const len = ride.len;
  ride.climbs.forEach((k, i) => {
    const how = Math.abs(k.avg) >= 1 ? ` ${C().dist(k.len)} aan ${C().pct(k.avg)}.` : ` ${C().dist(k.len)}.`;
    if (k.a >= 600 && crossed(m0, m1, k.a - 500) && once('c' + i)) say(`Over 500 meter: ${RR.segName(k)}.${how}`);
    if (crossed(m0, m1, k.a) && once('s' + i)) say(`${RR.segName(k)} begint.${how}` + (k.max >= 3 && Math.abs(k.avg) >= 1 ? ` Maximaal ${C().pct(k.max)}.` : ''));
    if (k.len >= 1000 && crossed(m0, m1, (k.a + k.b) / 2) && once('h' + i)) say(`Halfweg. Nog ${C().dist(k.b - (k.a + k.b) / 2)}.`);
  });
  if (len > 7000) { const a = Math.floor(m0 / 5000), b = Math.floor(m1 / 5000); if (b > a && len - m1 > 1500) say(`${b * 5} kilometer gereden. Nog ${C().dist(len - m1)}.`); }
  if (len > 3000 && crossed(m0, m1, len - 1000) && once('lk')) say('Nog één kilometer.');
  if (ride.surf && RR.osm) RR.osm.sectors(ride.surf, 300).forEach((r, i) => {
    const what = RR.osm.sectorName(r).replace(/^\S+/, w => w.toLowerCase());
    if (r.a >= 400 && crossed(m0, m1, r.a - 300) && once('ws' + i)) say(`Over 300 meter: ${what}. ${C().dist(r.b - r.a)}.`);
    else if (r.a < 400 && crossed(m0, m1, r.a + 1) && once('ws' + i)) say(`${what.charAt(0).toUpperCase() + what.slice(1)}. ${C().dist(r.b - r.a)}.`);
    if (r.b - r.a >= 800 && r.b < len - 200 && crossed(m0, m1, r.b) && once('we' + i)) say(r.k === 'sett' ? 'Einde van de kasseien.' : 'Weer verharde weg.');
  });
}
function onInterval(s) {
  ride.segIdx = s.i;
  if (ride.cd > 0) return;
  beep(988, .22);
  if (C()) say(intervalText(s, s.t0 + s.d - ride.elapsed), true);
  const tg = s.type === 'grade' ? RR.pct(s.g) + ' helling' : s.type === 'free' ? 'vrij rijden' : Math.round(Wk.watts(s, 0, ride.ftp, ride.scale)) + ' W';
  showMsg(`<p class="eyebrow">${s.rep ? 'Herhaling ' + s.rep.k + ' van ' + s.rep.n : 'Interval ' + (s.i + 1) + ' van ' + ride.fl.length}</p><h3>${RR.esc(s.name)}</h3>` +
    `<p>${RR.fmtTime(s.d)} · ${tg}${s.cad ? ' · ' + s.cad[0] + '–' + s.cad[1] + ' rpm' : ''}</p>${s.note ? `<p class="note">${RR.esc(s.note)}</p>` : ''}`, 6000);
  T().setSimCadence(s.cad ? (s.cad[0] + s.cad[1]) / 2 : null);
}
function showMsg(html, ms) { $('lMsg').innerHTML = html; $('lMsg').hidden = false; msgT = performance.now() + ms; }

/* ---------- trainer sturen ----------
 * helling: geleidelijk (max. x %/s, instelbaar), hoogstens 1× per seconde, alleen bij ≥ 0,2% verschil
 * ERG: nieuw doel bij ≥ 3 W verschil (ramps), hoogstens 1× per seconde
 * Pauze: helling 0% (geen ERG-weerstand terwijl je stilstaat) */
/* wegdek: extra rolweerstand op kasseien, grind en onverhard (in de trainer én in de snelheid) */
function surfF() {
  if (!ride || !ride.surf || S().surfFeel === '0' || !RR.osm) return 1;
  const r = RR.osm.kindAt(ride.surf, ride.m);
  return r ? RR.osm.KINDS[r.k].crr / RR.osm.KINDS.asphalt.crr : 1;
}
function control(force, dt = 0) {
  if (!ride || ride.cd > 0 && !force) return;
  const f = ride.mode === 'route' && !ride.paused && !ride.finished ? surfF() : 1;
  if (f !== ride.crrF) { ride.crrF = f; T().setCrr && T().setCrr(f === 1 ? 0 : (+S().crr || 0.004) * f); }
  if (ride.paused || ride.finished) { grade(0, true, dt); return; }
  if (ride.mode === 'route') {
    let g = RR.posAt(ride.A, ride.pts, ride.m).g * S().difficulty / 100;
    if (S().descent === '0' && g < 0) g = 0;
    grade(clamp(g, -10, S().maxgrade), force, dt);
  } else if (ride.mode === 'workout') {
    const s = curSeg();
    if (Wk.TYPES[s.type].erg) power(Wk.watts(s, ride.elapsed - s.t0, ride.ftp, ride.scale), force);
    else grade(s.type === 'grade' ? clamp(s.g, -10, S().maxgrade) : 0, force, dt);
  } else if (ride.ctl === 'erg') power(ride.val, force);
  else grade(clamp(ride.val, -10, S().maxgrade), force, dt);
}
function grade(g, force, dt) {
  const now = performance.now(), rate = +S().smooth || 1, wasErg = T().st.mode === 'erg';
  if (force || wasErg) ride.curG = g;
  else ride.curG += clamp(g - ride.curG, -rate * dt, rate * dt);
  const v = Math.round(ride.curG * 10) / 10;
  if (!force && !wasErg) {
    if (now - ride.sentGT < 1000) return;
    if (ride.sentG != null && Math.abs(v - ride.sentG) < 0.2 && now - ride.sentGT < 10000) return;
  }
  ride.sentG = v; ride.sentGT = now; ride.sentP = null;
  T().setGrade(v);
}
function power(w, force) {
  const now = performance.now(), wasErg = T().st.mode === 'erg';
  w = Math.round(w);
  if (!force && wasErg) {
    if (now - ride.sentPT < 1000) return;
    if (ride.sentP != null && Math.abs(w - ride.sentP) < 3 && now - ride.sentPT < 10000) return;
  }
  ride.sentP = w; ride.sentPT = now; ride.sentG = null;
  T().setPower(w);
  renderSim();
}

/* ---------- dashboard ---------- */
const fmtKm = m => (m / 1000).toLocaleString('nl-BE', {minimumFractionDigits: 2, maximumFractionDigits: 2});
const fmtLeft = m => m >= 1000 ? RR.km(m) : Math.round(m / 10) * 10 + ' m';
function render(now) {
  if (!ride) return;
  const p3 = powBuf.length ? powBuf.reduce((s, x) => s + x[1], 0) / powBuf.length : 0;
  const cad = T().cadence(), hr = T().hr(), ftp = ride.ftp, z = RR.zone(p3, ftp);
  $('iPow').textContent = Math.round(p3);
  $('cPow').style.setProperty('--zc', z.c);
  $('iZone').textContent = z.l + ' ' + z.n;
  $('iZbar').style.width = Math.min(100, p3 / (ftp * 1.5) * 100) + '%';
  $('iCad').textContent = cad != null ? Math.round(cad) : '–';
  $('iHr').textContent = hr ? Math.round(hr) : '–';
  $('iHrSub').textContent = ride.hrN ? 'bpm · gem ' + Math.round(ride.hrSum / ride.hrN) : 'bpm';
  $('iSpd').textContent = RR.n1(ride.v * 3.6);
  $('iTime').textContent = RR.fmtTime(ride.elapsed);
  $('iDist').textContent = fmtKm(ride.m);
  let tgt = null, cadT = null;
  if (ride.mode === 'route') {
    const R = ride.A, pos = RR.posAt(R, ride.pts, ride.m);
    $('iGr').textContent = RR.n1(pos.g) + '%';
    $('cGr').style.setProperty('--gc', RR.bandC(pos.g));
    const ahead = Math.min(500, R.len - ride.m);
    $('iGrSub').textContent = ahead > 50 ? `daarna ${RR.pct((RR.posAt(R, ride.pts, ride.m + ahead).ele - pos.ele) / ahead * 100)}` : 'tot de finish';
    $('iDistSub').textContent = ph3 ? '/' + Math.round(R.len / 1000) + ' km' : 'van ' + RR.km(R.len);
    const avgV = ride.elapsed > 60 ? ride.m / ride.elapsed : 0;
    $('iTimeSub').textContent = avgV > 1 ? 'nog ±' + RR.fmtDur((R.len - ride.m) / avgV) : '';
    const upLeft = Math.max(0, ride.cum[R.n - 1] - ride.cum[RR.idxAt(R, ride.m)]);
    $('pDone').innerHTML = `<b>${RR.km(ride.m)}</b> · +${Math.round(ride.up)} m`;
    $('pLeft').innerHTML = `nog <b>${fmtLeft(R.len - ride.m)}</b> · +${Math.round(upLeft)} m`;
    $('pBar').style.width = (ride.m / R.len * 100).toFixed(2) + '%';
    // waardenbalk kan van hoogte veranderen (telefoon): klimkaartje en profiel eronder plaatsen
    const hudH = view === 'data' ? 0 : $('lPanel').offsetTop + $('lPanel').offsetHeight;
    if (hudH && Math.abs(hudH - ccTop) > 1) { ccTop = hudH; $('live').style.setProperty('--hudH', hudH + 'px'); $('cCard').style.top = hudH + 10 + 'px'; if (view === 'prof') setTimeout(() => Rt.drawProfile(), 0); }
    climbCard(pos, now);
    Rt.rider.setLatLng([pos.lat, pos.lon]);
    ghostView(R);
    if (follow && now - lastPan > 1000 && view !== 'data' && view !== 'prof' && view !== '3d') { lastPan = now; Rt.map.panTo([pos.lat, pos.lon], {animate: true, duration: .6}); }
    Rt.setView(view === 'prof' ? [ride.m - 200, ride.m + 2000] : ph3 ? [ride.m - 60, ride.m + 3000] : null);
    Rt.setRider(ride.m);
  } else if (ride.mode === 'workout') {
    const s = curSeg(), into = ride.elapsed - s.t0, nx = ride.fl[s.i + 1];
    tgt = Wk.watts(s, into, ftp, ride.scale); cadT = s.cad;
    $('iIntL').textContent = s.name;
    $('iInt').textContent = RR.fmtTime(Math.max(0, s.d - into));
    $('iIntSub').textContent = s.rep ? `${s.rep.k} van ${s.rep.n}` : `${s.i + 1} van ${ride.fl.length}`;
    $('iTimeSub').textContent = 'van ' + RR.fmtTime(ride.dur);
    $('iDistSub').textContent = 'km';
    $('pDone').innerHTML = `<b>${RR.fmtTime(ride.elapsed)}</b> van ${RR.fmtTime(ride.dur)}`;
    $('pLeft').innerHTML = nx ? `Hierna: <b>${RR.esc(nx.name)}</b> · ${RR.fmtTime(nx.d)} · ${nx.type === 'grade' ? RR.pct(nx.g) : nx.type === 'free' ? 'vrij' : Math.round(Wk.watts(nx, 0, ftp, ride.scale)) + ' W'}` : '<b>Laatste interval</b>';
    $('pBar').style.width = (ride.elapsed / ride.dur * 100).toFixed(2) + '%';
    if (!$('lMsg').hidden && now > msgT) $('lMsg').hidden = true;
  } else {
    if (ride.ctl === 'erg') tgt = ride.val;
    else { $('iGr').textContent = RR.n1(ride.val); $('iGrSub').textContent = '%'; $('cGr').style.setProperty('--gc', RR.bandC(ride.val)); }
    $('iTimeSub').textContent = ''; $('iDistSub').textContent = 'km';
  }
  // doel en terugkoppeling
  const pw = $('cPow');
  if (tgt != null) {
    const tol = Math.max(8, tgt * .05);
    pw.dataset.fb = ride.cd > 0 || ride.paused || p3 === 0 && tgt === 0 ? '' : p3 < tgt - tol ? 'low' : p3 > tgt + tol ? 'high' : 'ok';
    $('iPowSub').textContent = 'doel ' + Math.round(tgt) + ' W';
  } else { pw.dataset.fb = ''; $('iPowSub').textContent = ride.pN ? 'watt · gem ' + Math.round(ride.pSum / ride.pN) : 'watt'; }
  const cc = $('cCad');
  if (cadT) {
    cc.dataset.fb = cad == null || ride.cd > 0 ? '' : cad < cadT[0] ? 'low' : cad > cadT[1] ? 'high' : 'ok';
    $('iCadSub').textContent = `doel ${cadT[0]}–${cadT[1]}`;
  } else { cc.dataset.fb = ''; $('iCadSub').textContent = 'rpm'; }
  $('pausedTag').hidden = !ride.paused;
  $('live').classList.toggle('pz', !!ride.paused);
  if (now - lastChart > 1000) { lastChart = now; drawChart(); }
}
/* klimkaartje: altijd zichtbaar op de kaart – volgende klim, klim bezig, of geen klimmen meer */
function climbCard(pos, now) {
  const m = ride.m, card = $('cCard');
  if (card.hidden) return;
  const onC = ride.climbs.find(k => m >= k.a && m < k.b), nextC = onC ? null : ride.climbs.find(k => k.a > m);
  const k = onC || nextC, c = k ? RR.bandC(k.avg) : 'var(--line2)';
  card.style.setProperty('--cc', c);
  card.classList.toggle('on', !!onC);
  card.classList.toggle('soon', !!nextC && nextC.a - m <= 500);
  card.classList.toggle('far', !onC && (!nextC || nextC.a - m > 1000));
  if (onC) {
    $('ccE').innerHTML = `<i class="cdot"></i>${RR.esc(RR.segName(onC))} · bezig`;
    $('ccH').textContent = `nog ${fmtLeft(onC.b - m)}`;
    $('ccP').textContent = `nog ${Math.max(0, Math.round(onC.top - pos.ele))} hm · gem. ${RR.pct(onC.avg)} · max ${RR.pct(onC.max)}`;
  } else if (nextC) {
    const soon = nextC.a - m <= 500;
    $('ccE').innerHTML = `<i class="cdot"></i>${soon || nextC.own ? `${RR.esc(RR.segName(nextC))} ${soon ? 'begint ' : ''}over ${fmtLeft(nextC.a - m)}` : `Volgende beklimming over ${fmtLeft(nextC.a - m)}`}`;
    $('ccH').textContent = `${RR.km(nextC.len)} aan ${RR.pct(nextC.avg)}`;
    $('ccP').textContent = `+${Math.round(nextC.gain)} m · max ${RR.pct(nextC.max)}`;
  } else {
    $('ccE').innerHTML = `<i class="cdot"></i>${ride.climbs.length ? (ride.climbs[0].own ? 'Geen segmenten meer' : 'Geen beklimmingen meer') : 'Geen beklimmingen op deze route'}`;
    $('ccH').textContent = `nog ${fmtLeft(ride.len - m)}`;
    $('ccP').textContent = `tot de finish · +${Math.round(Math.max(0, ride.cum[ride.A.n - 1] - ride.cum[RR.idxAt(ride.A, m)]))} m`;
  }
  // mini-profiel: opnieuw tekenen bij een andere klim, en de positie hoogstens 1× per seconde
  const key = k ? 'k' + k.nr : 'end';
  if (key !== ccKey || now - ccSvgT > 1000) { ccKey = key; ccSvgT = now; card.querySelector('svg').innerHTML = miniProfile(k, m); }
}
function miniProfile(k, m) {
  const A = ride.A, Wd = 240, H = 46;
  let a, b;
  if (k) { const pad = Math.max(150, k.len * .15); a = Math.max(0, k.a - pad); b = Math.min(ride.len, k.b + pad * .6); }
  else { a = m; b = ride.len; if (b - a < 200) a = Math.max(0, b - 200); }
  const n = 60, E = [], G = [];
  for (let j = 0; j < n; j++) { const i = RR.idxAt(A, a + (b - a) * j / (n - 1)); E.push(A.e[i]); G.push(A.g[i]); }
  const lo = Math.min(...E) - 3, hi = Math.max(...E) + 3, X = j => j / (n - 1) * Wd, Y = e => H - (e - lo) / Math.max(10, hi - lo) * (H - 3);
  let svg = '';
  for (let j = 1; j < n; j++) {
    const inC = !k || (a + (b - a) * j / (n - 1) >= k.a && a + (b - a) * (j - 1) / (n - 1) <= k.b);
    svg += `<path d="M${X(j - 1).toFixed(1)},${H} L${X(j - 1).toFixed(1)},${Y(E[j - 1]).toFixed(1)} L${X(j).toFixed(1)},${Y(E[j]).toFixed(1)} L${X(j).toFixed(1)},${H}Z" fill="${RR.bandC(G[j])}" opacity="${inC ? .95 : .35}"/>`;
  }
  if (m >= a && m <= b) {
    const x = (m - a) / (b - a) * Wd;
    svg += `<line x1="${x.toFixed(1)}" x2="${x.toFixed(1)}" y1="0" y2="${H}" stroke="#f0f0e7" stroke-width="2" vector-effect="non-scaling-stroke"/>`;
  }
  return svg;
}

/* grafiek op het ritscherm: workout = schema + gereden vermogen; vrij = vermogen van de laatste 10 min */
function drawChart() {
  const cv = $('woCv');
  if (!ride || ride.mode === 'route' || cv.offsetParent === null) return;
  const dpr = devicePixelRatio || 1, Wd = cv.clientWidth, H = cv.clientHeight;
  if (Wd < 50 || H < 50) return;
  cv.width = Wd * dpr; cv.height = H * dpr;
  const c = cv.getContext('2d'); c.setTransform(dpr, 0, 0, dpr, 0, 0); c.clearRect(0, 0, Wd, H);
  const ink = RR.col('--ink'), mute = RR.col('--mute'), line = RR.col('--line'), acc = RR.col('--acc');
  const P = {l: 44, r: 16, t: 20, b: 24}, w = Wd - P.l - P.r, h = H - P.t - P.b, ftp = ride.ftp;
  let t0, t1, top;
  if (ride.mode === 'workout') {
    t0 = 0; t1 = ride.dur; top = ftp * 1.3;
    for (const x of ride.fl) { const a = Wk.watts(x, 0, ftp, ride.scale), b = Wk.watts(x, x.d, ftp, ride.scale); if (a != null) top = Math.max(top, a, b); }
  } else { t1 = Math.max(600, ride.elapsed); t0 = t1 - 600; top = Math.max(ftp * 1.2, (ride.val || 0) * 1.3); }
  for (let i = Math.max(0, ride.rec.length - 900); i < ride.rec.length; i++) if (ride.rec[i].p > top) top = ride.rec[i].p;
  top *= 1.08;
  const X = t => P.l + (t - t0) / (t1 - t0) * w, Y = v => P.t + h - v / top * h;
  c.font = '500 11px "Geist Mono", ui-monospace, monospace'; c.fillStyle = mute; c.strokeStyle = line; c.lineWidth = 1;
  c.textAlign = 'right'; c.textBaseline = 'middle';
  const stepW = [50, 100, 200, 250, 500].find(v => top / v <= 5) || 500;
  for (let v = 0; v <= top; v += stepW) { const y = Math.round(Y(v)) + .5; c.beginPath(); c.moveTo(P.l, y); c.lineTo(Wd - P.r, y); c.stroke(); c.fillText(v + '', P.l - 8, y); }
  c.textAlign = 'center'; c.textBaseline = 'top';
  const span = t1 - t0, stepT = [60, 120, 300, 600, 900, 1800].find(v => span / v <= Math.max(3, w / 90)) || 3600;
  const lab = t => t >= 3600 ? Math.floor(t / 3600) + ':' + String(Math.floor(t / 60) % 60).padStart(2, '0') : Math.round(t / 60) + "'";
  for (let t = Math.ceil(t0 / stepT) * stepT; t <= t1; t += stepT) c.fillText(lab(t), X(t), H - P.b + 7);
  if (ride.mode === 'workout') {
    for (const x of ride.fl) {
      const a = Wk.watts(x, 0, ftp, ride.scale), b = Wk.watts(x, x.d, ftp, ride.scale);
      const past = x.t0 + x.d <= ride.elapsed, cur = x.t0 <= ride.elapsed && !past;
      c.globalAlpha = past ? .35 : cur ? .95 : .6;
      if (a == null) { c.fillStyle = '#2f3d34'; c.fillRect(X(x.t0), Y(top * .25), Math.max(1, X(x.t0 + x.d) - X(x.t0) - 1), Y(0) - Y(top * .25)); }
      else {
        c.fillStyle = RR.ZONES[RR.zoneIdx((a + b) / 2 / ftp)].c;
        c.beginPath(); c.moveTo(X(x.t0), Y(0)); c.lineTo(X(x.t0), Y(a)); c.lineTo(Math.max(X(x.t0) + 1, X(x.t0 + x.d) - 1), Y(b)); c.lineTo(Math.max(X(x.t0) + 1, X(x.t0 + x.d) - 1), Y(0)); c.fill();
      }
    }
    c.globalAlpha = 1;
  } else if (ride.ctl === 'erg') {
    c.strokeStyle = acc; c.setLineDash([6, 5]); c.lineWidth = 1.5; c.beginPath(); c.moveTo(P.l, Y(ride.val)); c.lineTo(Wd - P.r, Y(ride.val)); c.stroke(); c.setLineDash([]);
  }
  // vorige keer dezelfde workout: dunne lijn
  if (ride.prevP && ride.mode === 'workout') {
    const pp = ride.prevP, j1 = Math.min(pp.length - 1, Math.floor(t1)), stp = Math.max(1, Math.floor((j1 - t0) / w));
    c.strokeStyle = 'rgba(191,233,255,.55)'; c.lineWidth = 1.3; c.beginPath();
    for (let i = Math.max(0, Math.floor(t0)), first = true; i <= j1; i += stp) { let sm = 0, n = 0; for (let k = Math.max(0, i - 4); k <= i; k++) { sm += pp[k] || 0; n++; } first ? c.moveTo(X(i), Y(sm / n)) : c.lineTo(X(i), Y(sm / n)); first = false; }
    c.stroke();
  }
  // FTP-lijn
  c.strokeStyle = 'rgba(240,240,231,.35)'; c.setLineDash([2, 4]); c.beginPath(); c.moveTo(P.l, Y(ftp)); c.lineTo(Wd - P.r, Y(ftp)); c.stroke(); c.setLineDash([]);
  c.fillStyle = mute; c.textAlign = 'left'; c.textBaseline = 'bottom'; c.fillText('FTP', P.l + 4, Y(ftp) - 3);
  // gereden vermogen
  // gereden vermogen (record i = seconde i), 3 s afgevlakt, hoogstens één punt per pixel
  const rec = ride.rec, i0 = Math.max(0, Math.floor(t0)), i1 = rec.length - 1;
  if (i1 - i0 > 1) {
    const step = Math.max(1, Math.floor((i1 - i0) / w));
    c.strokeStyle = ink; c.lineWidth = 1.8; c.lineJoin = 'round'; c.beginPath();
    for (let i = i0, first = true; i <= i1; i += step) {
      let sm = 0, n = 0; for (let k = Math.max(0, i - 2); k <= i; k++) { sm += rec[k].p; n++; }
      first ? c.moveTo(X(i), Y(sm / n)) : c.lineTo(X(i), Y(sm / n)); first = false;
    }
    c.stroke();
  }
  // nu
  const xn = X(Math.min(t1, ride.elapsed));
  c.strokeStyle = acc; c.lineWidth = 2; c.beginPath(); c.moveTo(xn, P.t - 4); c.lineTo(xn, Y(0)); c.stroke();
}
new ResizeObserver(() => drawChart()).observe($('woCv'));

/* ---------- bediening ---------- */
$('pauseBtn').onclick = () => {
  if (!ride || ride.finished || ride.cd > 0) return;
  ride.paused = !ride.paused;
  lbl('pauseBtn', ride.paused ? 'Verder' : 'Pauze');
  $('pauseBtn').querySelector('use').setAttribute('href', ride.paused ? '#i-play' : '#i-pause');
  control(true); render(performance.now());
};
$('stopBtn').onclick = () => {
  const b = $('stopBtn');
  if (b.dataset.sure !== '1') {
    b.dataset.sure = '1'; lbl('stopBtn', 'Zeker?');
    setTimeout(() => { if (b.dataset.sure) { delete b.dataset.sure; lbl('stopBtn', 'Stop'); } }, 4000);
    return;
  }
  delete b.dataset.sure;
  finish(false);
};
Rt.map.on('dragstart', () => { if (ride && !ride.finished && ride.mode === 'route') { follow = false; $('followBtn').hidden = false; } });
$('followBtn').onclick = () => { follow = true; $('followBtn').hidden = true; lastPan = 0; };
RR.on('settings', () => { if (ride) { renderAdj(); applyMetrics(); if (view === '3d' && !(RR.w3d && RR.w3d.enabled())) setView('map'); } });

/* ---------- scherm aan houden ---------- */
async function lockScreen() { try { if (navigator.wakeLock) wake = await navigator.wakeLock.request('screen'); } catch (e) { wake = null; } }
document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'visible' && ride && !ride.finished) lockScreen(); else if (ride) storeRide(); });
addEventListener('pagehide', () => { if (ride && !ride.finished) storeRide(); });
addEventListener('beforeunload', e => { if (ride && !ride.finished) { storeRide(); e.preventDefault(); e.returnValue = ''; } });

/* =====================================================================
 * Einde
 * ===================================================================== */
function summary(r) {
  const avg = (s, n) => n ? Math.round(s / n) : null;
  const pN = r.pN || r.rec.length, pS = r.pSum != null ? r.pSum : r.rec.reduce((s, x) => s + x.p, 0);
  const hrs = r.rec.filter(x => x.hr > 0), cads = r.rec.filter(x => x.cad > 0);
  return [
    ['Duur', RR.fmtTime(r.elapsed)], ['Afstand', RR.km(r.m)], ['Hoogtemeters', '+' + Math.round(r.up) + ' m'],
    ['Gem. vermogen', (avg(pS, pN) || 0) + ' W'], ['Max. vermogen', Math.round(r.pMax || 0) + ' W'],
    ['Gem. hartslag', hrs.length ? avg(hrs.reduce((s, x) => s + x.hr, 0), hrs.length) + ' bpm' : '–'],
    ['Gem. cadans', cads.length ? avg(cads.reduce((s, x) => s + x.cad, 0), cads.length) + ' rpm' : '–'],
    ['Energie', '~' + Math.round(r.kj || 0) + ' kcal']
  ];
}
function chart(r) {
  const svg = $('doneChart'), Wd = 600, H = 150, rec = r.rec;
  svg.setAttribute('viewBox', `0 0 ${Wd} ${H}`); svg.setAttribute('preserveAspectRatio', 'none');
  svg.hidden = rec.length < 20;
  if (rec.length < 2) { svg.innerHTML = ''; return; }
  const n = Math.min(300, rec.length), pick = k => rec[Math.floor(k / (n - 1) * (rec.length - 1))];
  let pHi = 100, eLo = 1e9, eHi = -1e9;
  for (const x of rec) { pHi = Math.max(pHi, x.p, x.tg || 0); if (x.ele != null) { eLo = Math.min(eLo, x.ele); eHi = Math.max(eHi, x.ele); } }
  pHi *= 1.12;
  const X = k => (k / (n - 1) * Wd).toFixed(1);
  let pl = '', tg = '', ea = `M0,${H}`;
  for (let k = 0; k < n; k++) {
    const x = pick(k), sm = rec.slice(Math.max(0, Math.floor(k / (n - 1) * (rec.length - 1)) - 4), Math.floor(k / (n - 1) * (rec.length - 1)) + 1);
    const p = sm.reduce((s, y) => s + y.p, 0) / sm.length;
    pl += (k ? 'L' : 'M') + `${X(k)},${(H - 4 - p / pHi * (H - 14)).toFixed(1)}`;
    if (x.tg != null) tg += (tg ? 'L' : 'M') + `${X(k)},${(H - 4 - x.tg / pHi * (H - 14)).toFixed(1)}`;
    if (x.ele != null) ea += `L${X(k)},${(H - 4 - (x.ele - eLo) / Math.max(20, eHi - eLo) * (H * .5)).toFixed(1)}`;
  }
  ea += `L${Wd},${H}Z`;
  svg.innerHTML = (eHi > eLo ? `<path d="${ea}" class="dc-ele"/>` : '') + (tg ? `<path d="${tg}" class="dc-tg" vector-effect="non-scaling-stroke"/>` : '') +
    `<path d="${pl}" class="dc-pow" vector-effect="non-scaling-stroke"/>`;
}
let done = null;
function finish(complete) {
  if (!ride || ride.finished) return;
  ride.finished = true;
  clearInterval(timer); timer = null;
  if (T().setCrr) T().setCrr(0);
  T().setGrade(0);
  T().setSimCadence(null);
  storeRide();
  try { if (wake) wake.release(); } catch (e) {}
  wake = null;
  beep(complete ? 1046 : 520, .3, complete ? 2 : 1);
  if (complete) say(ride.mode === 'workout' ? 'Workout voltooid. Goed gedaan!' : 'Finish! Goed gedaan!', true);
  done = snapshot();
  showDone(done, complete);
  $('doneFb').hidden = true;
  if (RR.hist) RR.hist.save(Object.assign(snapshot(), {wo: ride.wo, ctl: ride.ctl, val: ride.val, ftp: ride.ftp}), complete)
    .then(r => RR.hist.afterRide(r)).catch(e => console.warn('Rit bewaren in geschiedenis mislukt', e));
}
function showDone(r, complete) {
  $('doneTitle').textContent = complete ? (r.mode === 'workout' ? 'Workout voltooid' : 'Finish!') : 'Rit gestopt';
  const d = new Date(r.startT);
  $('doneSub').textContent = `${r.title} · ${d.toLocaleDateString('nl-BE', {weekday: 'long', day: 'numeric', month: 'long'})}`;
  $('doneStats').innerHTML = summary(r).map(([l, v]) => `<div><dt>${l}</dt><dd>${RR.esc(v)}</dd></div>`).join('');
  const sr = r.segRes || [];
  $('doneSegs').hidden = !sr.length;
  $('doneSegs').innerHTML = sr.length ? '<h3>Segmenten</h3><ol>' + sr.map(x => `<li><b>${RR.esc(x.name)}</b><span class="num">${RR.fmtTime(x.t)}</span>` +
    `<small>${RR.km(x.len)} aan ${RR.pct(x.avg)} · ${x.w} W · ${RR.n1(x.kmh)} km/u</small></li>`).join('') + '</ol>' : '';
  chart(r);
  document.body.classList.remove('counting');
  $('donedlg').showModal();
}
function fileName(r) {
  const d = new Date(r.startT), p = n => String(n).padStart(2, '0');
  return `${RR.safeName(r.title || 'Rit')} ${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())} ${p(d.getHours())}u${p(d.getMinutes())}.tcx`;
}
async function exportRide(r) {
  const ok = await RR.saveFile(fileName(r), RR.toTCX(r), 'application/vnd.garmin.tcx+xml');
  if (ok) { r.exported = true; try { if (!ride) await RR.db.put('kv', 'lastride', r); } catch (e) {} showRecover(); }
}
$('doneSave').onclick = () => { if (done) exportRide(done); };
$('doneClose').onclick = () => $('donedlg').close();
$('donedlg').addEventListener('close', () => {
  if (!ride) return;
  ride = null;
  setTimeout(() => RR.emit('rideend'), 0);
  document.body.classList.remove('riding', 'counting');
  delete document.body.dataset.mode;
  $('live').hidden = true;
  if (mapEl.parentNode !== mapHome) mapHome.appendChild(mapEl);
  if (fig.parentNode !== profHome) profHome.appendChild(fig);
  $('live').querySelector('.ltop').append($('lSound'), $('lFull'));
  Rt.map.dragging.enable();
  phoneLayout(); $('live').classList.remove('pz');
  Rt.setCompact(false);
  Rt.rider.remove(); Rt.setRider(null); Rt.setView(null);
  if (ghostDot) { ghostDot.remove(); ghostDot = null; } $('ghostTag').hidden = true;
  Rt.setTiles(S().mapStyle);
  setTimeout(() => { Rt.map.invalidateSize(); Rt.refit(); Rt.drawProfile(); }, 60);
  T().setGrade(0);
  if (document.fullscreenElement || document.webkitFullscreenElement) try { (document.exitFullscreen || document.webkitExitFullscreen).call(document); } catch (e) {}
  showRecover();
});

/* ---------- laatste rit bewaren (ook als de app onverwacht sluit) ---------- */
const RESUME = ['startT', 'elapsed', 'm', 'up', 'kj', 'pSum', 'pN', 'pMax', 'rec', 'segRes', 'sig', 'routeKey'];
const RESUME_LIVE = ['v', 'lastEle', 'hrSum', 'hrN', 'cadSum', 'cadN', 'lastRec', 'scale', 'segOn', 'said', 'ftp', 'ghostId', 'prevId'];
function snapshot() {
  const keep = ['mode', 'title'].concat(RESUME);
  const o = {}; keep.forEach(k => { o[k] = ride[k]; });
  if (!ride.finished) {                                 // genoeg om de rit na een crash te hervatten
    o.live = {savedAt: Date.now(), wo: ride.wo, ctl: ride.ctl, val: ride.val};
    RESUME_LIVE.forEach(k => { o.live[k] = ride[k]; });
  }
  return o;
}
const resumable = o => !!(o && o.live && Array.isArray(o.rec) && o.rec.length >= 5 && Date.now() - o.live.savedAt < 24 * 3600e3);
async function resume(o) {
  if (ride || !resumable(o)) return;
  const opt = {mode: o.mode};
  if (o.mode === 'route') {
    const r = await RR.db.get('kv', 'resumeroute');
    if (!r || !Array.isArray(r.pts) || r.pts.length < 2) { RR.toast('De route van deze rit is niet meer beschikbaar. Je kan de rit nog exporteren.'); return; }
    Rt.useTemp(r);
  } else if (o.mode === 'workout') { if (!o.live.wo) return; opt.wo = o.live.wo; }
  else { opt.ctl = o.live.ctl; opt.val = o.live.val; }
  start(opt, o);
}
function storeRide() {
  if (!ride || !ride.rec.length) return;
  RR.db.put('kv', 'lastride', snapshot()).catch(e => console.warn('Rit bewaren mislukt', e));
}
async function showRecover(boot) {
  if (ride) return;
  const o = await RR.db.get('kv', 'lastride');
  const can = resumable(o);
  const show = can || !!(o && Array.isArray(o.rec) && o.rec.length > 10 && !o.exported);
  $('recover').hidden = !show;
  if (!show) return;
  const d = new Date(o.startT);
  $('recoverTitle').textContent = can ? 'Je rit werd onderbroken.' : 'Je laatste rit is nog niet geëxporteerd.';
  $('recoverInfo').textContent = ` ${o.title || 'Rit'} · ${d.toLocaleDateString('nl-BE')} ${d.toLocaleTimeString('nl-BE', {hour: '2-digit', minute: '2-digit'})} · ${RR.fmtTime(o.elapsed)} · ${RR.km(o.m)}`;
  $('recoverDl').onclick = () => exportRide(o);
  $('recoverGo').hidden = !can;
  $('recoverGo').onclick = () => { if (C()) C().unlock(); resume(o); };
  if (can && boot === true) {
    const ok = await RR.confirm(`Je rit "${o.title || 'Rit'}" werd onderbroken na ${RR.fmtTime(o.elapsed)} en ${RR.km(o.m)}. Wil je verder rijden waar je was?`, 'Verder rijden');
    if (ok) { if (C()) C().unlock(); resume(o); }
  }
}
$('recoverDel').onclick = async () => {
  if (!await RR.confirm('Deze rit wissen zonder te exporteren?', 'Wissen', true)) return;
  await RR.db.del('kv', 'lastride'); showRecover();
};

RR.ride = {start, get active() { return !!ride; }, get cur() { return ride; }};
RR.onBoot(() => showRecover(true));
RR.boot();
})();
