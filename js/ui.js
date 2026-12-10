/* Rollenroutes – app-schil: instellingen, navigatie, toestellen, meldingen, menu's */
(() => {
const RR = window.RR, $ = id => document.getElementById(id);
RR.$ = $;

/* ---------- instellingen ---------- */
const SKEY = 'rollenroutes.settings.v1';
const DEF = {name: '', rider: 75, bike: 9, ftp: 250, hrmax: 190, difficulty: 50, maxgrade: 15, smooth: '1', descent: '1', wind: 0,
  crr: 0.004, cda: 0.32, eff: 97, proto: 'auto', mapStyle: 'dark', sound: '1',
  metrics: {cad: true, hr: true, spd: true, time: true, dist: true}, driveFolder: '', driveKey: '', libView: 'grid', favs: [], recent: {}};
const LIM = {rider: [30, 200], bike: [4, 30], ftp: [80, 600], hrmax: [120, 230], difficulty: [0, 100], maxgrade: [5, 25], wind: [-30, 40],
  crr: [0.002, 0.012], cda: [0.18, 0.6], eff: [90, 100]};
RR.settings = Object.assign({}, DEF, (() => { try { return JSON.parse(localStorage.getItem(SKEY) || '{}'); } catch (e) { return {}; } })());
RR.settings.metrics = Object.assign({}, DEF.metrics, RR.settings.metrics);
RR.saveSettings = () => { try { localStorage.setItem(SKEY, JSON.stringify(RR.settings)); } catch (e) {} RR.emit('settings', RR.settings); };
RR.setSetting = (k, v) => {
  if (LIM[k]) { v = parseFloat(String(v).replace(',', '.')); if (!isFinite(v)) return; v = Math.max(LIM[k][0], Math.min(LIM[k][1], v)); }
  RR.settings[k] = v; RR.saveSettings();
};

/* ---------- meldingen ---------- */
let toastT;
RR.toast = msg => {
  const t = $('toast'); t.textContent = msg; t.hidden = false;
  clearTimeout(toastT); toastT = setTimeout(() => { t.hidden = true; }, 4500);
};
/* bevestigen: geeft een Promise<boolean> */
RR.confirm = (msg, yes = 'Doorgaan', danger = false) => new Promise(res => {
  const d = $('cdlg');
  $('cMsg').textContent = msg; $('cYes').textContent = yes;
  $('cYes').classList.toggle('danger', danger);
  const done = v => { d.close(); res(v); };
  $('cYes').onclick = () => done(true); $('cNo').onclick = () => done(false);
  d.oncancel = () => res(false);
  d.showModal();
});
/* klein menu bij een knop: items = [{l, fn, danger, icon}] */
const menu = $('menu');
RR.menu = (btn, items) => {
  menu.innerHTML = items.filter(Boolean).map((it, i) => `<button role="menuitem" data-i="${i}" class="${it.danger ? 'danger' : ''}">${it.icon ? `<svg><use href="#${it.icon}"/></svg>` : ''}<span>${RR.esc(it.l)}</span></button>`).join('');
  const list = items.filter(Boolean);
  menu.hidden = false;
  const r = btn.getBoundingClientRect(), mw = menu.offsetWidth, mh = menu.offsetHeight;
  menu.style.left = Math.max(8, Math.min(innerWidth - mw - 8, r.right - mw)) + 'px';
  menu.style.top = (r.bottom + mh + 8 > innerHeight ? Math.max(8, r.top - mh - 6) : r.bottom + 6) + 'px';
  menu.onclick = ev => { const b = ev.target.closest('[data-i]'); if (!b) return; menu.hidden = true; list[+b.dataset.i].fn(); };
  setTimeout(() => document.addEventListener('pointerdown', close, {once: true}), 0);
  function close(ev) { if (menu.contains(ev.target)) { document.addEventListener('pointerdown', close, {once: true}); return; } menu.hidden = true; }
};
/* kleur uit een CSS-variabele (voor canvas) */
const probe = $('probe');
RR.col = v => { probe.style.color = `var(${v})`; return getComputedStyle(probe).color; };

/* ---------- navigatie (via #adres, zodat de terugknop werkt) ---------- */
const TABS = {routes: 'routes', studio: 'routes', workouts: 'workouts', wstudio: 'workouts', free: 'free'};
let curHash = '', guard = null, skip = false;
RR.setGuard = fn => { guard = fn; };
RR.go = h => { if (location.hash === '#' + h) route(); else location.hash = h; };
function parse(h) {
  h = decodeURIComponent((h || '').replace(/^#/, ''));
  if (h.startsWith('route/')) return {v: 'studio', arg: h.slice(6)};
  if (h.startsWith('workout/')) return {v: 'wstudio', arg: h.slice(8)};
  return {v: TABS[h] ? h : 'routes', arg: null};
}
async function route() {
  if (skip) { skip = false; return; }
  if (guard && location.hash !== curHash) {
    const ok = await guard();
    if (!ok) { skip = true; location.hash = curHash; return; }
    guard = null;
  }
  curHash = location.hash;
  const {v, arg} = parse(location.hash);
  document.body.dataset.view = v;
  document.querySelectorAll('#tabs a').forEach(a => a.classList.toggle('on', a.dataset.tab === TABS[v]));
  document.querySelectorAll('.view').forEach(el => { el.hidden = el.id !== 'v-' + v; });
  window.scrollTo(0, 0);
  RR.emit('view', {v, arg});
}
addEventListener('hashchange', route);

/* ---------- instellingenvenster ---------- */
const setdlg = $('setdlg');
const FIELDS = ['name', 'rider', 'bike', 'ftp', 'hrmax', 'difficulty', 'maxgrade', 'smooth', 'descent', 'wind', 'crr', 'cda', 'eff', 'proto', 'mapStyle', 'sound', 'driveFolder', 'driveKey'];
function fillSettings() {
  for (const k of FIELDS) { const el = $('set-' + k); if (el && document.activeElement !== el) el.value = RR.settings[k]; }
  document.querySelectorAll('#metricChecks input').forEach(c => { c.checked = !!RR.settings.metrics[c.dataset.metric]; });
  const ftp = RR.settings.ftp;
  let lo = 0;
  $('zonesP').innerHTML = RR.ZONES.map(z => {
    const a = Math.round(lo * ftp), b = z.max > 9 ? null : Math.round(z.max * ftp) - 1; lo = z.max;
    return `<div class="zrow"><i style="background:${z.c}"></i><b>${z.l}</b><span>${z.n}</span><span class="num">${b == null ? '≥ ' + a : a + '–' + b} W</span></div>`;
  }).join('');
  let hl = .5;
  $('zonesH').innerHTML = RR.HRZONES.map(([mx, l]) => {
    const a = Math.round(hl * RR.settings.hrmax), b = Math.round(Math.min(1, mx) * RR.settings.hrmax) - (mx > 1 ? 0 : 1); hl = mx;
    return `<div class="zrow"><i style="background:${RR.ZONES[Math.min(5, RR.HRZONES.findIndex(x => x[1] === l) + 1)].c}"></i><b>${l}</b><span></span><span class="num">${a}–${b} bpm</span></div>`;
  }).join('');
}
for (const k of FIELDS) {
  const el = $('set-' + k); if (!el) continue;
  el.addEventListener('change', () => {
    RR.setSetting(k, el.type === 'number' ? el.value : el.value.trim());
    fillSettings();
    if (k === 'rider' || k === 'bike') RR.trainer.sendUser();
    if (k === 'driveFolder' || k === 'driveKey') RR.emit('drivecfg');
  });
}
document.querySelectorAll('#metricChecks input').forEach(c => c.addEventListener('change', () => {
  RR.settings.metrics[c.dataset.metric] = c.checked; RR.saveSettings();
}));
RR.openSettings = (tab = 'dev') => {
  fillSettings(); renderDevices(); showTab(tab);
  RR.emit('settingsopen');
  if (!setdlg.open) setdlg.showModal();
};
function showTab(t) {
  document.querySelectorAll('#stabs button').forEach(b => b.classList.toggle('on', b.dataset.st === t));
  document.querySelectorAll('.spane').forEach(p => { p.hidden = p.dataset.st !== t; });
}
$('stabs').addEventListener('click', ev => { const b = ev.target.closest('[data-st]'); if (b) showTab(b.dataset.st); });
$('setBtn').onclick = () => RR.openSettings('ath');
$('devBtn').onclick = () => RR.openSettings('dev');
$('setClose').onclick = () => setdlg.close();
setdlg.addEventListener('click', ev => { if (ev.target === setdlg) setdlg.close(); });
RR.on('settings', () => { if (setdlg.open) fillSettings(); });

/* ---------- toestellen ---------- */
const PROTO = {ftms: 'FTMS', fec: 'Tacx FE-C', sim: 'simulator'};
/* Bluetooth-fouten leesbaar maken. Bluefy geeft soms enkel een getal (bv. "2") als melding. */
const cancelled = e => !e || e.name === 'NotFoundError' || e.name === 'AbortError' || /cancel|annul|chooser|no device selected/i.test(e.message || '');
function btErr(e, what) {
  const m = String((e && e.message) || e || '').trim();
  if (/\.$/.test(m) && m.length > 25) return m;
  // Bluefy geeft bij geweigerde Bluetooth-toestemming enkel het getal 2 terug (iOS: toegang geweigerd)
  if (m === '2') return 'Bluefy mag Bluetooth niet gebruiken. Zet het aan in de iPhone- of iPad-instellingen: Instellingen › Privacy en beveiliging › Bluetooth › Bluefy (of Instellingen › Apps › Bluefy › Bluetooth). Sluit daarna Bluefy volledig en open de app opnieuw.';                 // al een eigen, volledige uitleg
  const code = m ? ` (${m})` : '';
  return `${what} lukte niet${code}. Trap even zodat het toestel wakker wordt, sluit andere apps die ermee verbonden zijn (Tacx, Wahoo, Zwift, Garmin) en probeer opnieuw.` +
    (what === 'Verbinden met de trainer' ? ' Lukt het nog niet, kies dan bij Protocol eens Tacx FE-C of FTMS.' : '');
}
RR.btErr = btErr;
/* Bluefy toont zijn keuzelijst bovenop de pagina. Een open (modaal) venster blokkeert die meteen,
 * dus sluiten we de instellingen eerst en openen ze daarna opnieuw. Dit moet synchroon gebeuren,
 * in dezelfde tik, anders weigert de browser de keuzelijst. */
const withPicker = async (fn, onErr) => {
  $('tErr').textContent = '';
  const reopen = setdlg.open;
  if (reopen) setdlg.close();
  let err = null;
  try { await fn(); } catch (e) { err = e; }
  if (reopen) RR.openSettings('dev');
  if (err && !cancelled(err)) onErr(err);
  renderDevices();
};
const connectTrainer = opts => withPicker(() => RR.trainer.connect(opts),
  e => { $('tErr').textContent = btErr(e, 'Verbinden met de trainer'); $('tLogBox').open = true; });
$('tConnect').onclick = () => connectTrainer();
$('tAll').onclick = () => connectTrainer({all: true});
$('tLogCopy').onclick = async () => {
  const t = RR.trainer.log.join('\n');
  try { await navigator.clipboard.writeText(t); RR.toast('Log gekopieerd.'); }
  catch (e) { const r = document.createRange(); r.selectNodeContents($('tLog')); const sel = getSelection(); sel.removeAllRanges(); sel.addRange(r); RR.toast('Selecteer en kopieer de tekst.'); }
};
RR.on('btlog', L => { $('tLogBox').hidden = !L.length; $('tLog').textContent = L.join('\n'); });
$('tSim').onclick = () => { $('tErr').textContent = ''; RR.trainer.startSim(); };
$('tDisc').onclick = () => RR.trainer.disconnect();
$('hConnect').onclick = async () => {
  $('tErr').textContent = '';
  if (RR.trainer.st.hrDev) { RR.trainer.disconnectHR(); return; }
  return withPicker(() => RR.trainer.connectHR(), e => { $('tErr').textContent = btErr(e, 'Verbinden met de hartslagband'); });
};
function renderDevices() {
  const st = RR.trainer.st, T = RR.trainer, ok = st.status === 'ready';
  const label = {idle: 'Geen trainer', connecting: 'Verbinden…', ready: st.name, lost: 'Verbinding kwijt'}[st.status] || 'Trainer';
  $('devLabel').textContent = label;
  $('devBtn').dataset.s = st.status;
  $('tDot').dataset.s = st.status;
  $('tState').textContent = ok ? `${st.name} · ${PROTO[st.proto] || st.proto}${st.battery != null ? ' · batterij ' + st.battery + '%' : ''}`
    : st.status === 'connecting' ? 'Bezig met verbinden…'
    : st.status === 'lost' ? `Verbinding met ${st.name} verloren, opnieuw proberen…` : 'Niet verbonden';
  const c = st.caps;
  $('tCaps').textContent = ok && c ? 'Kan: ' + [c.sim && 'helling nabootsen', c.erg && 'vast vermogen (ERG)', c.res && 'weerstandsniveau'].filter(Boolean).join(' · ') : '';
  if (st.error) $('tErr').textContent = btErr(st.error, 'Verbinden met de trainer');
  $('tDisc').hidden = st.status === 'idle';
  $('tConnect').hidden = ok;
  $('hDot').dataset.s = st.hrDev ? (st.hrBpm ? 'ready' : 'connecting') : 'idle';
  $('hState').textContent = st.hrDev ? `${st.hrName}${st.hrBattery != null ? ' · batterij ' + st.hrBattery + '%' : ''}` : 'Niet verbonden';
  $('hConnect').querySelector('span').textContent = st.hrDev ? 'Loskoppelen' : 'Hartslagband zoeken';
  $('noBt').hidden = !!navigator.bluetooth;
  const cad = T.cadence(), hr = T.hr();
  $('tLive').innerHTML = ok ? `<span><b class="num">${Math.round(T.power())}</b> W</span><span><b class="num">${cad != null ? Math.round(cad) : '–'}</b> rpm</span><span><b class="num">${hr || '–'}</b> bpm</span>` : '';
  RR.emit('devices', st);
}
RR.renderDevices = renderDevices;
RR.on('trainer', renderDevices);
let liveT = 0;
RR.on('data', () => { const n = performance.now(); if (n - liveT > 500) { liveT = n; if (setdlg.open) renderDevices(); } });

/* ---------- slepen van bestanden ---------- */
let dragDepth = 0;
addEventListener('dragenter', ev => { if (!ev.dataTransfer || ![...ev.dataTransfer.types].includes('Files') || document.body.classList.contains('riding')) return; ev.preventDefault(); dragDepth++; $('drop').hidden = false; });
addEventListener('dragleave', () => { if (--dragDepth <= 0) { dragDepth = 0; $('drop').hidden = true; } });
addEventListener('dragover', ev => ev.preventDefault());
addEventListener('drop', ev => {
  ev.preventDefault(); dragDepth = 0; $('drop').hidden = true;
  if (document.body.classList.contains('riding')) return;
  const fs = [...(ev.dataTransfer ? ev.dataTransfer.files : [])];
  const gpx = fs.filter(f => /\.gpx$/i.test(f.name)), wo = fs.filter(f => /\.(zwo|json)$/i.test(f.name));
  if (gpx.length) RR.emit('dropgpx', gpx);
  if (wo.length) RR.emit('dropwo', wo);
});

/* ---------- opstarten ---------- */
/* modules registreren hier wat ze bij het opstarten moeten laden; pas daarna wordt het adres (#…) verwerkt */
const bootFns = [];
RR.onBoot = fn => bootFns.push(fn);
RR.boot = async () => {
  await RR.db.ready;
  renderDevices();
  await Promise.all(bootFns.map(fn => Promise.resolve().then(fn).catch(e => console.error(e))));
  route();
};
})();
