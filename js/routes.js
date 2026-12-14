/* Rollenroutes – routebibliotheek en routestudio (kaart, hoogteprofiel, bewerken) */
(() => {
const RR = window.RR, $ = RR.$;
const {esc, km, pct, BANDS, band} = RR;
const S = () => RR.settings;

/* =====================================================================
 * Bibliotheek: eigen routes (IndexedDB) + gedeelde Drive-map + voorbeeld
 * item = {key, kind: 'local'|'drive'|'demo', name, pts, coll, ...}
 * ===================================================================== */
let items = [], coll = 'all', query = '', driveState = 'off', driveErr = '';
const byKey = k => items.find(x => x.key === k);
RR.lib = {get items() { return items; }, byKey, reload: async () => { await loadLocal(); renderLib(); }};

async function loadLocal() {
  const all = await RR.db.all('routes');
  const local = all.map(([id, r]) => Object.assign({}, r, {key: 'l:' + id, id, kind: 'local', coll: 'Mijn routes'}))
    .filter(r => Array.isArray(r.pts) && r.pts.length > 1);
  items = items.filter(x => x.kind !== 'local').concat(local);
  ensureDemo();
}
function ensureDemo() {
  const others = items.filter(x => x.kind !== 'demo');
  items = items.filter(x => x.kind !== 'demo');
  if (!others.length) { const d = RR.demo(); items.push({key: 'demo', kind: 'demo', name: d.name, pts: d.pts, coll: 'Voorbeeld'}); }
}
async function saveLocal(it) {
  const o = {id: it.id, name: it.name, pts: it.pts, created: it.created || Date.now(), mod: Date.now()};
  if (it.orig) o.orig = it.orig;
  if (it.src) o.src = it.src;
  if (it.segs) o.segs = it.segs;
  try { await RR.db.put('routes', it.id, o); } catch (e) { RR.toast('Opslaan mislukt: te weinig ruimte in de browser?'); throw e; }
  it.mod = o.mod; RR.emit('routesave', it.id);
}
/* eigen route wissen: ook uit de klaarlijst en (na synchroniseren) uit je Drive */
async function delLocal(it) {
  await RR.db.del('routes', it.id); items = items.filter(x => x !== it);
  if (RR.ready && RR.ready.has(it.key)) RR.ready.remove(it.key);
  RR.emit('routedel', it.id); ensureDemo();
}
async function addLocal(name, pts, extra) {
  const it = Object.assign({key: '', id: RR.uid(), kind: 'local', name, pts, coll: 'Mijn routes', created: Date.now()}, extra || {});
  it.key = 'l:' + it.id;
  await saveLocal(it);
  items.push(it); ensureDemo();
  return it;
}
async function addFiles(files) {
  let last = null; const errs = [];
  for (const f of files) {
    try { const r = RR.parseGPX(await f.text(), f.name); last = await addLocal(r.name, r.pts); if (r.noEle) RR.toast(f.name + ' bevat geen hoogtegegevens: het profiel is vlak.'); }
    catch (e) { errs.push(f.name + ': ' + e.message); }
  }
  renderLib();
  if (errs.length) RR.toast('Niet geladen: ' + errs.join('; '));
  if (last) RR.go('route/' + last.key);
}
$('file').addEventListener('change', ev => { addFiles([...ev.target.files]); ev.target.value = ''; });
RR.on('dropgpx', fs => addFiles(fs));

/* ---------- gedeelde Drive-map ---------- */
async function syncDrive(manual) {
  if (!/^https?:$/.test(location.protocol) || !RR.drive.configured()) {
    driveState = RR.drive.configured() ? 'offline' : 'off'; items = items.filter(x => x.kind !== 'drive'); ensureDemo(); renderLib(); return;
  }
  driveState = 'loading'; renderFoot();
  let files = null;
  try { files = await RR.drive.scan(); driveState = 'ok'; driveErr = ''; await RR.db.put('kv', 'drivelist', files); RR.drive.prune(files); }
  catch (e) { driveState = 'error'; driveErr = e.message; files = (await RR.db.get('kv', 'drivelist')) || []; }
  applyDrive(files || []);
  RR.emit('driveworkouts', (files || []).filter(f => f.kind === 'workout'));
  if (manual && driveState === 'ok') RR.toast(items.filter(x => x.kind === 'drive').length + ' gedeelde routes gevonden.');
}
function applyDrive(files) {
  const old = new Map(items.filter(x => x.kind === 'drive').map(x => [x.key, x]));
  const drive = files.filter(f => f.kind === 'route').map(f => {
    const o = old.get('d:' + f.id), same = o && o.time === f.time;
    return {key: 'd:' + f.id, kind: 'drive', file: f, name: f.name.replace(/\.gpx$/i, '').replace(/[_]+/g, ' ').trim(), coll: f.coll || 'Gedeeld',
      time: f.time, pts: same ? o.pts : null, updated: !!(o && !same)};
  });
  items = items.filter(x => x.kind !== 'drive').concat(drive);
  ensureDemo(); renderLib(); fetchDrive();
}
let fetching = false;
async function fetchDrive() {
  if (fetching) return; fetching = true;
  const todo = () => items.find(x => x.kind === 'drive' && !x.pts && !x.error && !x.loading);
  const worker = async () => {
    for (let it = todo(); it; it = todo()) {
      it.loading = true;
      try { const d = await RR.drive.load(it.file); it.pts = d.pts; }
      catch (e) { it.error = e.message; }
      it.loading = false; soon();
    }
  };
  await Promise.all([worker(), worker(), worker()]);
  fetching = false; renderLib();
}
let soonT = 0;
const soon = () => { if (!soonT) soonT = setTimeout(() => { soonT = 0; renderLib(); }, 250); };
$('driveRefresh').onclick = () => syncDrive(true);
RR.on('drivecfg', () => syncDrive(true));
RR.syncDrive = syncDrive;

/* ---------- weergave bibliotheek ---------- */
const favs = () => new Set(S().favs || []);
function toggleFav(key) {
  const f = favs(); f.has(key) ? f.delete(key) : f.add(key);
  S().favs = [...f]; RR.saveSettings(); renderLib();
}
const touch = key => { S().recent = Object.assign({}, S().recent, {[key]: Date.now()}); RR.saveSettings(); };
const lvlBars = l => `<span class="lvl" title="${RR.LEVELS[l]}">${[1, 2, 3, 4].map(k => `<i class="${k <= l ? 'on' : ''}"></i>`).join('')}</span>`;

function visual(it, w, h, big) {
  if (!it.pts) return `<div class="rc-vis empty">${it.error ? '<span>Kon niet laden</span>' : '<span class="spin"></span>'}</div>`;
  const I = RR.info(it.pts, S()), sh = big ? RR.shape(it.pts, w, h, 18) : I.shape;
  const sp = big ? RR.spark(I.A, w, 70) : I.spark;
  return `<div class="rc-vis"><svg viewBox="0 0 ${w} ${h}" preserveAspectRatio="xMidYMid meet" class="shape" aria-hidden="true">` +
    `<path d="${sh.d}" class="shp-casing"/><path d="${sh.d}" class="shp-line"/>` +
    `<circle cx="${sh.start[0]}" cy="${sh.start[1]}" r="${big ? 5 : 4}" class="shp-start"/></svg>` +
    `<svg viewBox="0 0 ${w} ${big ? 70 : 44}" preserveAspectRatio="none" class="spark" aria-hidden="true"><path d="${sp.area}" class="sp-area"/><path d="${sp.line}" class="sp-line"/></svg></div>`;
}
function statsHTML(it, keys) {
  const I = RR.info(it.pts, S());
  const all = {
    len: ['Afstand', km(I.len)], up: ['Stijgen', Math.round(I.up) + ' m'], down: ['Dalen', Math.round(I.down) + ' m'],
    mx: ['Steilste', pct(I.mx)], est: ['Duur', '~' + RR.fmtDur(I.est)], range: ['Hoogte', Math.round(I.low) + '–' + Math.round(I.top) + ' m']
  };
  return keys.map(k => `<div><dt>${all[k][0]}</dt><dd>${esc(all[k][1])}</dd></div>`).join('');
}
function card(it, list) {
  const fav = favs().has(it.key), I = it.pts ? RR.info(it.pts, S()) : null;
  const sub = [it.coll, I ? RR.LEVELS[I.lvl] : it.error ? 'fout bij laden' : 'laden…', it.updated ? 'bijgewerkt' : ''].filter(Boolean).map(esc).join(' · ');
  return `<article class="rc${list ? ' row' : ''}${it.pts ? '' : ' wait'}" data-key="${esc(it.key)}" tabindex="0">` +
    visual(it, 300, 170) +
    `<div class="rc-body"><div class="rc-top"><h3>${esc(it.name)}</h3>` +
    `<span class="rc-ic">${readyBtn(it)}<button class="iconbtn sm fav${fav ? ' on' : ''}" data-fav="${esc(it.key)}" aria-label="${fav ? 'Uit favorieten' : 'Favoriet'}"><svg><use href="#${fav ? 'i-starf' : 'i-star'}"/></svg></button></span></div>` +
    `<p class="rc-sub">${I ? lvlBars(I.lvl) : ''}${sub}</p>` +
    (I ? `<dl class="rc-stats">${statsHTML(it, list ? ['len', 'up', 'down', 'mx', 'range', 'est'] : ['len', 'up', 'mx', 'est'])}</dl>` : '<dl class="rc-stats"></dl>') +
    `<div class="rc-act"><button class="btn primary small" data-ride="${esc(it.key)}"${it.pts ? '' : ' disabled'}><svg><use href="#i-play"/></svg><span>Rijden</span></button>` +
    `<button class="btn ghost small" data-open="${esc(it.key)}"${it.pts ? '' : ' disabled'}>Openen</button>` +
    `<button class="iconbtn sm" data-more="${esc(it.key)}" aria-label="Meer"><svg><use href="#i-more"/></svg></button></div></div></article>`;
}
/* ---------- Klaar om te rijden ---------- */
const isReady = k => !!(RR.ready && RR.ready.has(k));
const readyBtn = it => `<button class="iconbtn sm rdy${isReady(it.key) ? ' on' : ''}" data-rdy="${esc(it.key)}" aria-label="${isReady(it.key) ? 'Uit Klaar om te rijden' : 'Klaarzetten'}" title="${isReady(it.key) ? 'Staat klaar om te rijden' : 'Klaarzetten'}"><svg><use href="#${isReady(it.key) ? 'i-rdyf' : 'i-rdy'}"/></svg></button>`;
function toggleReady(key) {
  const it = byKey(key); if (!it || !RR.ready) return;
  if (isReady(key)) { RR.ready.remove(key); RR.toast(`"${it.name}" staat niet meer klaar.`); } else RR.ready.add(key, it.name);
  renderLib();
}
const readyItem = it => it && RR.ready && {l: isReady(it.key) ? 'Uit "Klaar om te rijden"' : 'Klaarzetten om te rijden', icon: isReady(it.key) ? 'i-rdyf' : 'i-rdy', fn: () => toggleReady(it.key)};
function renderReady() {
  const keys = RR.ready ? RR.ready.list() : [];
  const list = keys.map(byKey).filter(Boolean);
  if (!list.length || query || coll !== 'all') { $('ready').innerHTML = ''; return; }
  const where = RR.account && RR.account.signedIn ? 'op al je toestellen' : 'op dit toestel';
  $('ready').innerHTML = `<div class="rdy-h"><h2>Klaar om te rijden</h2><span class="meta">${list.length} van ${RR.ready.max} · ${where}</span></div>` +
    `<div class="rdy-row">` + list.map(it => {
      const I = it.pts ? RR.info(it.pts, S()) : null;
      return `<article class="rk" data-key="${esc(it.key)}" tabindex="0">${visual(it, 300, 150)}` +
        `<div class="rk-b"><h3>${esc(it.name)}</h3><p class="meta">${I ? esc(km(I.len) + ' · +' + Math.round(I.up) + ' m · ' + RR.LEVELS[I.lvl]) : it.error ? 'Kon niet laden' : 'laden…'}</p>` +
        `<div class="rc-act"><button class="btn primary small" data-ride="${esc(it.key)}"${it.pts ? '' : ' disabled'}><svg><use href="#i-play"/></svg><span>Rijden</span></button>` +
        `<button class="iconbtn sm" data-rdy="${esc(it.key)}" aria-label="Uit Klaar om te rijden" title="Uit de lijst halen"><svg><use href="#i-x"/></svg></button></div></div></article>`;
    }).join('') + `</div>`;
}
function filtered() {
  const f = favs(), q = query.toLowerCase();
  let list = items.filter(it => (coll === 'all' || (coll === 'fav' ? f.has(it.key) : it.coll === coll)) && (!q || it.name.toLowerCase().includes(q) || String(it.coll).toLowerCase().includes(q)));
  const sort = $('sort').value, rec = S().recent || {};
  const val = it => it.pts ? RR.info(it.pts, S()) : {len: 0, up: 0};
  list.sort(sort === 'name' ? (a, b) => a.name.localeCompare(b.name, 'nl')
    : sort === 'len' ? (a, b) => val(a).len - val(b).len
    : sort === 'up' ? (a, b) => val(b).up - val(a).up
    : (a, b) => (rec[b.key] || b.created || 0) - (rec[a.key] || a.created || 0) || a.name.localeCompare(b.name, 'nl'));
  return list;
}
function renderLib() {
  // collecties
  const cs = [...new Set(items.map(x => x.coll))];
  const order = c => c === 'Mijn routes' ? 0 : c === 'Voorbeeld' ? 9 : 1;
  cs.sort((a, b) => order(a) - order(b) || a.localeCompare(b, 'nl'));
  const f = favs();
  const chips = [['all', 'Alles', items.length]].concat(f.size ? [['fav', 'Favorieten', items.filter(x => f.has(x.key)).length]] : [], cs.map(c => [c, c, items.filter(x => x.coll === c).length]));
  if (!chips.some(c => c[0] === coll)) coll = 'all';
  $('colls').innerHTML = chips.map(([k, l, n]) => `<button role="tab" class="chip${k === coll ? ' on' : ''}" data-coll="${esc(k)}">${esc(l)}<span>${n}</span></button>`).join('');
  renderReady();
  // uitgelicht: laatst geopend
  const rec = S().recent || {};
  const feat = items.filter(x => x.pts).sort((a, b) => (rec[b.key] || 0) - (rec[a.key] || 0))[0];
  if (feat && !query && coll === 'all') {
    const I = RR.info(feat.pts, S());
    $('featured').innerHTML = `<article class="feature" data-key="${esc(feat.key)}">${visual(feat, 640, 300, true)}` +
      `<div class="ft-body"><p class="eyebrow">${rec[feat.key] ? 'Verder waar je was' : 'Uitgelicht'} · ${esc(feat.coll)}</p><h2>${esc(feat.name)}</h2>` +
      `<p class="rc-sub">${lvlBars(I.lvl)}${RR.LEVELS[I.lvl]} · ${I.nc ? I.nc + (I.nc === 1 ? ' beklimming' : ' beklimmingen') : 'geen beklimmingen'}${I.loop ? ' · ronde' : ''}</p>` +
      `<dl class="rc-stats wide">${statsHTML(feat, ['len', 'up', 'down', 'mx', 'range', 'est'])}</dl>` +
      `<div class="rc-act"><button class="btn primary" data-ride="${esc(feat.key)}"><svg><use href="#i-play"/></svg><span>Rijden</span></button><button class="btn ghost" data-open="${esc(feat.key)}"><svg><use href="#i-edit"/></svg><span>Openen in studio</span></button></div></div></article>`;
  } else $('featured').innerHTML = '';
  const list = filtered(), lv = S().libView === 'list';
  $('rgrid').className = 'rgrid' + (lv ? ' list' : '');
  $('rgrid').innerHTML = list.map(it => card(it, lv)).join('') ||
    `<div class="empty"><p>${query ? 'Geen routes gevonden voor "' + esc(query) + '".' : coll === 'fav' ? 'Nog geen favorieten. Tik op het sterretje bij een route.' : 'Nog geen routes.'}</p></div>`;
  document.querySelectorAll('#lv button').forEach(b => b.classList.toggle('on', b.dataset.lv === (lv ? 'list' : 'grid')));
  renderFoot();
}
function renderFoot() {
  const n = items.filter(x => x.kind === 'drive').length;
  $('driveNote').textContent = driveState === 'off' ? 'Nog geen gedeelde map gekoppeld. Stel een Google Drive-map in via Instellingen › Bibliotheek, dan verschijnen de routes van je vrienden hier.'
    : driveState === 'loading' ? 'Gedeelde map wordt gelezen…'
    : driveState === 'error' ? 'Kon de gedeelde map niet lezen: ' + driveErr + (n ? ' Je ziet de laatst bekende versie.' : '')
    : driveState === 'offline' ? 'De gedeelde map is beschikbaar zodra de app online staat.'
    : `Gedeelde map: ${n} ${n === 1 ? 'route' : 'routes'}. Nieuwe routes zet je in de map via de Google Drive-app.`;
  $('driveRefresh').hidden = driveState === 'off';
  const url = RR.drive.folderUrl();
  $('driveOpen').hidden = !url; if (url) $('driveOpen').href = url;
  libStatus();
}
/* Instellingen › Bibliotheek: status van de map en wat er op dit toestel staat */
async function libStatus() {
  $('libStatus').textContent = $('driveNote').textContent;
  $('libRefresh').disabled = driveState === 'off' || driveState === 'loading';
  const own = items.filter(x => x.kind === 'local').length;
  const wos = (await RR.db.all('workouts')).length;
  let pers = '';
  try { if (navigator.storage && navigator.storage.persisted) pers = (await navigator.storage.persisted()) ? ' De browser bewaart deze gegevens blijvend.' : ' De browser kan deze gegevens wissen als het toestel vol raakt: download belangrijke routes als GPX.'; } catch (e) {}
  $('libLocal').textContent = `${own} eigen ${own === 1 ? 'route' : 'routes'} en ${wos} eigen ${wos === 1 ? 'workout' : 'workouts'} in deze browser.` + (RR.db.persistent() ? pers : ' Opslag is hier niet beschikbaar (privévenster?): wat je bewaart, verdwijnt bij het sluiten.');
}
RR.on('settingsopen', libStatus);
$('libRefresh').onclick = () => syncDrive(true);
$('libClear').onclick = async () => {
  await RR.db.clear('cache'); await RR.db.del('kv', 'drivelist');
  items.filter(x => x.kind === 'drive').forEach(x => { x.pts = null; x.error = null; });
  RR.toast('Cache gewist. De gedeelde map wordt opnieuw gelezen.');
  syncDrive(true);
};
$('colls').addEventListener('click', ev => { const b = ev.target.closest('[data-coll]'); if (b) { coll = b.dataset.coll; renderLib(); } });
$('q').addEventListener('input', () => { query = $('q').value.trim(); renderLib(); });
$('sort').addEventListener('change', renderLib);
$('lv').addEventListener('click', ev => { const b = ev.target.closest('[data-lv]'); if (b) { S().libView = b.dataset.lv; RR.saveSettings(); renderLib(); } });
RR.on('settings', () => { if (document.body.dataset.view === 'routes') soon(); });

function libClick(ev) {
  const fav = ev.target.closest('[data-fav]'); if (fav) { toggleFav(fav.dataset.fav); return; }
  const rdy = ev.target.closest('[data-rdy]'); if (rdy) { toggleReady(rdy.dataset.rdy); return; }
  const ride = ev.target.closest('[data-ride]'); if (ride) { rideKey(ride.dataset.ride); return; }
  const more = ev.target.closest('[data-more]'); if (more) { moreMenu(more, more.dataset.more); return; }
  const card = ev.target.closest('[data-key]');
  if (card && !ev.target.closest('button')) { const it = byKey(card.dataset.key); if (it && it.pts) RR.go('route/' + it.key); }
  const op = ev.target.closest('[data-open]'); if (op) RR.go('route/' + op.dataset.open);
}
$('rgrid').addEventListener('click', libClick);
$('featured').addEventListener('click', libClick);
$('ready').addEventListener('click', libClick);
$('ready').addEventListener('keydown', ev => { if (ev.key === 'Enter' && ev.target.matches('[data-key]')) RR.go('route/' + ev.target.dataset.key); });
$('rgrid').addEventListener('keydown', ev => { if (ev.key === 'Enter' && ev.target.matches('[data-key]')) RR.go('route/' + ev.target.dataset.key); });
const where = () => RR.account && RR.account.signedIn ? ' van al je toestellen en uit je Drive' : ' van dit toestel';
function moreMenu(btn, key) {
  const it = byKey(key); if (!it) return;
  RR.menu(btn, [
    readyItem(it),
    it.pts && {l: 'Openen in routestudio', icon: 'i-edit', fn: () => RR.go('route/' + key)},
    it.pts && {l: 'GPX downloaden', icon: 'i-dl', fn: () => RR.saveFile(RR.safeName(it.name) + '.gpx', RR.toGPX(it), 'application/gpx+xml')},
    it.pts && {l: it.kind === 'local' ? 'Dupliceren' : 'Bewaren als eigen route', icon: 'i-copy', fn: async () => { await addLocal(it.name + (it.kind === 'local' ? ' (kopie)' : ''), it.pts.slice(), Object.assign(it.kind === 'drive' ? {src: it.key} : {}, it.segs ? {segs: it.segs} : {})); renderLib(); RR.toast('Bewaard in Mijn routes.'); }},
    it.kind === 'local' && {l: 'Verwijderen', icon: 'i-trash', danger: true, fn: async () => {
      if (!await RR.confirm(`"${it.name}" verwijderen${where()}?`, 'Verwijderen', true)) return;
      await delLocal(it); renderLib();
    }}
  ]);
}
async function rideKey(key) {
  if (!await prepare(key)) return;
  touch(key);
  RR.ride.start({mode: 'route'});
}

/* =====================================================================
 * Kaart (één Leaflet-kaart, verhuist tijdens het rijden naar het ritscherm)
 * ===================================================================== */
const map = L.map('map', {zoomControl: false, attributionControl: true});
L.control.zoom({position: 'bottomright'}).addTo(map);
L.control.scale({imperial: false, position: 'bottomleft'}).addTo(map);
const TILES = {
  dark: () => L.tileLayer('https://{s}.basemaps.cartocdn.com/dark_all/{z}/{x}/{y}{r}.png', {maxZoom: 19, attribution: '© OpenStreetMap · © CARTO'}),
  topo: () => L.tileLayer('https://{s}.tile.opentopomap.org/{z}/{x}/{y}.png', {maxZoom: 17, attribution: '© OpenStreetMap · SRTM · © OpenTopoMap'}),
  sat: () => L.tileLayer('https://server.arcgisonline.com/ArcGIS/rest/services/World_Imagery/MapServer/tile/{z}/{y}/{x}', {maxZoom: 19, attribution: 'Esri, Maxar, Earthstar Geographics'})
};
let tileLayer = null, tileStyle = null;
function setTiles(st) {
  if (!TILES[st]) st = 'dark';
  if (st === tileStyle) return;
  if (tileLayer) tileLayer.remove();
  tileLayer = TILES[st]().addTo(map); tileStyle = st;
  map.getContainer().dataset.style = st;
  document.querySelectorAll('#mapStyle button').forEach(b => b.classList.toggle('on', b.dataset.ms === st));
}
setTiles(S().mapStyle);
$('mapStyle').addEventListener('click', ev => { const b = ev.target.closest('[data-ms]'); if (b) { RR.setSetting('mapStyle', b.dataset.ms); } });
RR.on('settings', s => { if (!document.body.classList.contains('riding')) setTiles(s.mapStyle); });
map.setView([50.85, 3.6], 11);
$('legend').innerHTML = BANDS.map(b => `<span><i style="background:${b.c}"></i>${b.l}</span>`).join('');
const routeLayer = L.layerGroup().addTo(map);
const dot = (c, r) => L.circleMarker([0, 0], {radius: r, color: '#101513', weight: 3, fillColor: c, fillOpacity: 1, interactive: false});
const hoverDot = L.circleMarker([0, 0], {radius: 7, color: '#f0f0e7', weight: 3, fillColor: '#101513', fillOpacity: 1, interactive: false});
const rider = L.circleMarker([0, 0], {radius: 10, color: '#101513', weight: 4, fillColor: '#c5e4b4', fillOpacity: 1, interactive: false});
const isWide = () => innerWidth > 900;
const fitOpts = () => ({padding: [36, 36]});

/* =====================================================================
 * Routestudio
 * W = werkkopie {item, name, pts, hist, fut, saved}
 * ===================================================================== */
let W = null, A = null, climbs = [], sel = null, pick = null, act = null;
/* climbs = de segmenten van de route: eigen lijst (W.segs) of automatisch herkende beklimmingen */
const setW = (pts, segs) => { W.pts = pts; if (segs !== undefined) W.segs = segs; A = RR.analyse(pts); climbs = RR.segList(A, W.segs); act = null; osmFor(pts); };

/* ---------- wegdek uit OpenStreetMap ---------- */
let OM = null, osmState = '', osmProg = '';
function osmFor(pts) {
  OM = RR.osm ? RR.osm.sync(pts) : null; osmState = OM ? 'ok' : 'checking';
  if (!RR.osm) return;
  RR.osm.get(pts).then(M => {
    if (!W || W.pts !== pts) return;
    OM = M; osmState = M ? 'ok' : RR.osm.busy() === RR.routeSig(pts) ? 'loading' : 'none';
    if (!M && S().osm !== '0' && navigator.onLine !== false && document.body.dataset.view === 'studio') osmLoad(false);
    renderOsm(); drawProfile(); drawMap(false);
  }).catch(() => {});
}
async function osmLoad(user) {
  if (!W) return;
  const pts = W.pts;
  osmState = 'loading'; osmProg = ''; renderOsm();
  try {
    const M = await RR.osm.load(pts, (f, t) => { if (W && W.pts === pts) { osmProg = t; renderOsm(); } });
    if (!W || W.pts !== pts) return;
    OM = M; osmState = 'ok';
    if (user) RR.toast('Wegdek opgehaald uit OpenStreetMap.');
  } catch (e) {
    if (e.name === 'AbortError' || !W || W.pts !== pts) return;
    osmState = 'err'; osmProg = e.message;
    if (user) RR.toast('Wegdek ophalen lukte niet: ' + e.message);
  }
  renderOsm(); drawProfile(); drawMap(false);
}
function renderOsm() {
  const K = RR.osm && RR.osm.KINDS; if (!K || !W) return;
  const has = !!OM, tot = has ? OM.tot : {};
  const order = Object.keys(K).filter(k => tot[k] > 0).sort((x, y) => tot[y] - tot[x]);
  $('surfBar').innerHTML = has ? order.map(k => `<i style="flex:${tot[k]};background:${K[k].c}" title="${K[k].l}"></i>`).join('') : '';
  $('surfBar').hidden = !has;
  $('surfList').innerHTML = has ? order.map(k => `<li><i style="background:${K[k].c}"></i>${K[k].l}<b>${km(tot[k])}</b></li>`).join('') : '';
  const sec = has ? RR.osm.sectors(OM, 150) : [], side = has ? [...OM.rail.map(r => ({r, l: 'Langs het spoor'})), ...OM.water.map(r => ({r, l: 'Langs het water'}))].filter(x => x.r.b - x.r.a >= 300) : [];
  $('surfSect').innerHTML = sec.map((r, i) => `<li data-sx="${i}"><span class="sw" style="background:${K[r.k].c}"></span><span class="cm"><b>${esc(RR.osm.sectorName(r))}</b><small>km ${RR.n1(r.a / 1000)}–${RR.n1(r.b / 1000)} · ${km(r.b - r.a)}</small></span></li>`).join('') +
    side.map(x => `<li data-sa="${x.r.a}" data-sb="${x.r.b}"><span class="sw side"></span><span class="cm"><b>${x.l}</b><small>km ${RR.n1(x.r.a / 1000)}–${RR.n1(x.r.b / 1000)} · ${km(x.r.b - x.r.a)} · ${x.r.off > 0 ? 'rechts' : 'links'}</small></span></li>`).join('');
  const txt = {checking: 'Even kijken…', loading: 'Wegdek ophalen uit OpenStreetMap…' + (osmProg ? ' ' + osmProg : ''), none: 'Nog geen wegdek voor deze route.',
    err: 'Ophalen lukte niet' + (osmProg ? ': ' + osmProg : '') + '.', ok: ''}[osmState] || '';
  $('surfHint').textContent = has ? `Uit OpenStreetMap, ${Math.round(OM.known * 100)}% van de route herkend. Kasseien en grind voel je ook in de trainer.` : txt;
  $('surfGet').textContent = has ? 'Opnieuw ophalen' : 'Wegdek ophalen';
  $('surfGet').disabled = osmState === 'loading';
  $('surfGet').classList.toggle('ghost', has);
}
$('surfGet').onclick = () => osmLoad(true);
$('surfSect').addEventListener('click', ev => {
  const li = ev.target.closest('li'); if (!li || !OM) return;
  const r = li.dataset.sx != null ? RR.osm.sectors(OM, 150)[+li.dataset.sx] : {a: +li.dataset.sa, b: +li.dataset.sb};
  if (!r) return;
  act = null; sel = [r.a, Math.min(A.len, r.b)]; showSel();
  const i0 = RR.idxAt(A, r.a), i1 = RR.idxAt(A, r.b);
  map.fitBounds(L.latLngBounds(W.pts.slice(i0, i1 + 1).map(q => [q[0], q[1]])), Object.assign(fitOpts(), {maxZoom: 16}));
});
RR.on('osm', () => { if (W) osmFor(W.pts); });

async function prepare(key) {
  const it = byKey(key);
  if (!it) { RR.toast('Route niet gevonden.'); return false; }
  if (!it.pts) {
    if (it.kind === 'drive') {
      try { const d = await RR.drive.load(it.file); it.pts = d.pts; } catch (e) { RR.toast('Kon de route niet laden: ' + e.message); return false; }
    } else return false;
  }
  if (!W || W.item !== it) {
    W = {item: it, name: it.name, hist: [], fut: [], saved: it.pts, segs: it.segs || null, savedSegs: it.segs || null};
    setW(it.pts); sel = null; pick = null;
    drawMap(true);
  }
  return true;
}
async function openStudio(key) {
  if (!await prepare(key)) { RR.go('routes'); return; }
  touch(key);
  renderStudio();
  setTimeout(() => { map.invalidateSize(); refit(); drawProfile(); }, 30);
  RR.setGuard(async () => !dirty() || document.body.classList.contains('riding') || RR.confirm('Je wijzigingen aan deze route zijn nog niet bewaard. Toch verlaten?', 'Verlaten'));
}
const dirty = () => !!W && (W.pts !== W.saved || W.name !== W.item.name || W.segs !== W.savedSegs);

function drawMap(fit) {
  routeLayer.clearLayers();
  if (!W) return;
  const p = W.pts;
  const ll = a => a.map(q => [q[0], q[1]]);
  L.polyline(ll(p), {color: '#05080a', weight: 9, opacity: .55, interactive: false}).addTo(routeLayer);
  const i0 = sel ? RR.idxAt(A, sel[0]) : 0, i1 = sel ? RR.idxAt(A, sel[1]) : A.n - 1;
  if (sel) L.polyline(ll(p), {color: '#6b7a70', weight: 4, opacity: .75, interactive: false}).addTo(routeLayer);
  let s = i0, bnd = band(A.g[i0]);
  for (let i = i0 + 1; i <= i1 + 1; i++) {
    const bi = i <= i1 ? band(A.g[i]) : -1;
    if (bi !== bnd) { L.polyline(ll(p.slice(s, Math.min(i + 1, i1 + 1))), {color: BANDS[bnd].c, weight: sel ? 6 : 5, opacity: 1, interactive: false}).addTo(routeLayer); s = i; bnd = bi; }
  }
  if (OM) for (const r of RR.osm.sectors(OM, 100)) {           // kasseien/grind/onverhard gestippeld
    const j0 = RR.idxAt(A, r.a), j1 = RR.idxAt(A, r.b);
    L.polyline(ll(p.slice(j0, j1 + 1)), {color: RR.osm.KINDS[r.k].c, weight: 3, opacity: 1, dashArray: '2 6', lineCap: 'round', interactive: false}).addTo(routeLayer);
  }
  // klikzone (onzichtbaar, breed) voor selecteren op de kaart
  L.polyline(ll(p), {color: '#000', weight: 22, opacity: 0}).on('click', ev => mapPick(ev.latlng)).addTo(routeLayer);
  const loop = RR.hav(p[0], p[p.length - 1]) < 150;
  dot('#c5e4b4', 7).setLatLng(p[0]).addTo(routeLayer).bindTooltip(loop ? 'Start en finish' : 'Start');
  if (!loop) dot('#f0f0e7', 7).setLatLng(p[p.length - 1]).addTo(routeLayer).bindTooltip('Finish');
  if (sel) { const a = RR.posAt(A, p, sel[0]), b = RR.posAt(A, p, sel[1]); dot('#f0f0e7', 6).setLatLng([a.lat, a.lon]).addTo(routeLayer); dot('#f0f0e7', 6).setLatLng([b.lat, b.lon]).addTo(routeLayer); }
  if (pick != null) { const a = RR.posAt(A, p, pick); dot('#f0f0e7', 7).setLatLng([a.lat, a.lon]).addTo(routeLayer); }
  if (fit) refit();
}
function refit() { if (W) map.fitBounds(L.latLngBounds(W.pts.map(q => [q[0], q[1]])), fitOpts()); }
/* tikken op de kaart: eerste tik = begin, tweede = einde; bestaande selectie: dichtste greep verschuiven */
function mapPick(ll) {
  if (!W || document.body.classList.contains('riding')) return;
  const m = A.d[RR.nearest(W.pts, ll.lat, ll.lng).i];
  if (sel) { const k = Math.abs(m - sel[0]) < Math.abs(m - sel[1]) ? 0 : 1; sel[k] = m; sel.sort((a, b) => a - b); pick = null; }
  else if (pick == null) { pick = m; RR.toast('Tik op een tweede punt van de route voor het einde van de selectie.'); }
  else { sel = [Math.min(pick, m), Math.max(pick, m)]; pick = null; }
  if (sel && sel[1] - sel[0] < 20) sel = null;
  showSel();
}
let mmT = 0;
map.on('mousemove', ev => {
  if (!W || document.body.classList.contains('riding') || document.body.dataset.view !== 'studio') return;
  const now = performance.now(); if (now - mmT < 40) return; mmT = now;
  const n = RR.nearest(W.pts, ev.latlng.lat, ev.latlng.lng);
  const px = map.latLngToContainerPoint([W.pts[n.i][0], W.pts[n.i][1]]).distanceTo(ev.containerPoint);
  const m = px < 24 ? A.d[n.i] : null;
  if (m !== hoverM) { hoverM = m; showHover(); }
});
map.on('mouseout', () => { if (hoverM != null && document.body.dataset.view === 'studio') { hoverM = null; showHover(); } });

/* ---------- hoogteprofiel ---------- */
const fig = $('fig'), cv = $('cv'), tip = $('tip');
let hoverM = null, view = null, riderM = null, compact = false;
const PAD_N = {l: 46, r: 14, t: 30, b: 22}, PAD_C = {l: 2, r: 2, t: 6, b: 2};
let PAD = PAD_N;
function scales() {
  const Wd = fig.clientWidth, H = fig.clientHeight;
  const a = view ? Math.max(0, view[0]) : 0, b = view ? Math.min(A.len, view[1]) : A.len;
  const i0 = Math.max(0, RR.idxAt(A, a) - 1), i1 = RR.idxAt(A, b);
  let top = -1e9, low = 1e9;
  for (let i = i0; i <= i1; i++) { if (A.e[i] > top) top = A.e[i]; if (A.e[i] < low) low = A.e[i]; }
  const span = Math.max(40, top - low);
  const lo = Math.floor((low - span * .08) / 10) * 10, hi = Math.ceil((top + span * .18) / 10) * 10;
  const w = Wd - PAD.l - PAD.r, len = Math.max(1, b - a);
  return {W: Wd, H, a, b, lo, hi,
    x: m => PAD.l + (m - a) / len * w,
    y: h => PAD.t + (1 - (h - lo) / (hi - lo)) * (H - PAD.t - PAD.b),
    m: px => a + (px - PAD.l) / w * len};
}
function drawProfile() {
  const dpr = devicePixelRatio || 1, Wd = fig.clientWidth, H = fig.clientHeight;
  cv.width = Wd * dpr; cv.height = H * dpr;
  const c = cv.getContext('2d'); c.setTransform(dpr, 0, 0, dpr, 0, 0); c.clearRect(0, 0, Wd, H);
  if (!W || Wd < 60 || H < (compact ? 14 : 40)) return;
  const Sc = scales(), ink = RR.col('--ink'), mute = RR.col('--mute'), line = RR.col('--line'), bg = RR.col('--bg2'), acc = RR.col('--acc');
  const NUM = '500 11px "Geist Mono", ui-monospace, monospace';
  c.font = NUM; c.fillStyle = mute; c.strokeStyle = line; c.lineWidth = 1;
  const stepH = [10, 20, 50, 100, 200, 250, 500].find(v => (Sc.hi - Sc.lo) / v <= 4) || 1000;
  c.textAlign = 'right'; c.textBaseline = 'middle';
  if (!compact) for (let h = Math.ceil(Sc.lo / stepH) * stepH; h <= Sc.hi; h += stepH) {
    const y = Math.round(Sc.y(h)) + .5;
    c.beginPath(); c.moveTo(PAD.l, y); c.lineTo(Wd - PAD.r, y); c.stroke();
    c.fillText(h + ' m', PAD.l - 8, y);
  }
  const lenKm = (Sc.b - Sc.a) / 1000, maxT = Math.max(2, Math.floor((Wd - PAD.l) / 70));
  const stepK = [0.5, 1, 2, 5, 10, 20, 25, 50, 100].find(v => lenKm / v <= maxT) || 200;
  c.textAlign = 'center'; c.textBaseline = 'top';
  if (!compact) for (let k = Math.ceil(Sc.a / 1000 / stepK) * stepK; k <= Sc.b / 1000 + 1e-9; k += stepK)
    c.fillText(+k.toFixed(1) + (k === 0 ? '' : ' km'), Sc.x(k * 1000), H - PAD.b + 6);
  const base = Sc.y(Sc.lo);
  for (let px = PAD.l; px < Wd - PAD.r; px++) {
    const i = RR.idxAt(A, Sc.m(px + .5));
    c.fillStyle = BANDS[band(A.g[i])].c;
    const y = Sc.y(A.e[i]); c.fillRect(px, y, 1.05, base - y);
  }
  c.beginPath(); c.strokeStyle = compact ? 'rgba(240,240,231,.5)' : ink; c.lineWidth = compact ? 1 : 1.4;
  for (let px = PAD.l; px <= Wd - PAD.r; px++) { const y = Sc.y(A.e[RR.idxAt(A, Sc.m(px))]); px === PAD.l ? c.moveTo(px, y) : c.lineTo(px, y); }
  c.stroke();
  if (OM) {                                                    // wegdekstrook onderaan het profiel
    const hS = compact ? 4 : 7, K = RR.osm.KINDS;
    c.fillStyle = bg; c.fillRect(PAD.l, base - hS - 1, Wd - PAD.l - PAD.r, hS + 1);
    for (const r of OM.runs) {
      if (r.b < Sc.a || r.a > Sc.b) continue;
      const x0 = Math.max(PAD.l, Sc.x(r.a)), x1 = Math.min(Wd - PAD.r, Sc.x(r.b));
      c.fillStyle = K[r.k].c; c.fillRect(x0, base - hS, Math.max(1, x1 - x0), hS);
    }
  }
  if ($('rawEle').checked && riderM == null) {           // ruwe hoogte uit het bestand
    c.beginPath(); c.strokeStyle = 'rgba(240,240,231,.55)'; c.lineWidth = 1; c.setLineDash([3, 3]);
    for (let px = PAD.l; px <= Wd - PAD.r; px++) { const y = Sc.y(A.raw[RR.idxAt(A, Sc.m(px))]); px === PAD.l ? c.moveTo(px, y) : c.lineTo(px, y); }
    c.stroke(); c.setLineDash([]);
  }
  const shade = (x0, x1) => { c.globalAlpha = .72; c.fillStyle = bg; c.fillRect(x0, PAD.t - 6, x1 - x0, base - PAD.t + 6); c.globalAlpha = 1; };
  if (sel && riderM == null) {
    const x0 = Sc.x(sel[0]), x1 = Sc.x(sel[1]);
    shade(PAD.l, Math.max(PAD.l, x0)); shade(Math.min(Wd - PAD.r, x1), Wd - PAD.r);
    for (const x of [x0, x1]) {
      c.fillStyle = ink; c.fillRect(x - 1, PAD.t - 10, 2, base - PAD.t + 10);
      c.beginPath(); c.arc(x, PAD.t - 12, 7, 0, 7); c.fillStyle = ink; c.fill();
      c.fillStyle = bg; c.fillRect(x - 2.5, PAD.t - 15, 1.5, 6); c.fillRect(x + 1, PAD.t - 15, 1.5, 6);
    }
  }
  // beklimmingen
  c.textBaseline = 'middle';
  for (const k of climbs) {
    if (compact || k.b < Sc.a || k.a > Sc.b || (sel && riderM == null)) continue;
    const x0 = Math.max(PAD.l, Sc.x(k.a)), x1 = Math.min(Wd - PAD.r, Sc.x(k.b)), yt = Sc.y(k.top) - 8;
    c.strokeStyle = 'rgba(240,240,231,.35)'; c.lineWidth = 1;
    c.beginPath(); c.moveTo(x0, yt + 4); c.lineTo(x0, yt); c.lineTo(x1, yt); c.lineTo(x1, yt + 4); c.stroke();
    const nm = k.own ? (k.name.length > 16 ? k.name.slice(0, 15) + '…' : k.name) : 'K' + k.nr;
    const lbl = (x1 - x0 > (k.own ? 40 + nm.length * 7 : 70) ? nm + '  ' : '') + pct(k.avg);
    c.font = '600 11px "Geist Mono", ui-monospace, monospace';
    const tw = c.measureText(lbl).width + 12, cx = Math.max(PAD.l + tw / 2, Math.min(Wd - PAD.r - tw / 2, (x0 + x1) / 2)), ty = Math.max(10, yt - 11);
    c.fillStyle = bg; c.strokeStyle = BANDS[band(k.avg)].c; c.lineWidth = 1.2; c.beginPath();
    if (c.roundRect) c.roundRect(cx - tw / 2, ty - 9, tw, 18, 4); else c.rect(cx - tw / 2, ty - 9, tw, 18);
    c.fill(); c.stroke(); c.fillStyle = ink; c.textAlign = 'center'; c.fillText(lbl, cx, ty + 1);
  }
  if (riderM != null && !compact && Sc.b - Sc.a <= 3500) {      // rijden: helling per 100 m
    c.font = '600 12px "Geist Mono", ui-monospace, monospace'; c.textAlign = 'center'; c.textBaseline = 'bottom';
    for (let m0 = Math.ceil(Sc.a / 100) * 100; m0 + 100 <= Sc.b; m0 += 100) {
      if (Sc.x(m0 + 100) - Sc.x(m0) < 38) break;
      const e0 = RR.posAt(A, W.pts, m0).ele, e1 = RR.posAt(A, W.pts, m0 + 100).ele, g = e1 - e0;
      if (Math.abs(g) < .5) continue;
      c.fillStyle = BANDS[band(g)].c;
      c.fillText(g.toFixed(1).replace('.', ',') + '%', Sc.x(m0 + 50), Sc.y(Math.max(e0, e1)) - 6);
    }
  }
  if (riderM != null) {
    const x = Math.max(PAD.l, Math.min(Wd - PAD.r, Sc.x(riderM)));
    shade(PAD.l, x);
    const y = Sc.y(RR.posAt(A, W.pts, riderM).ele);
    c.strokeStyle = compact ? ink : acc; c.lineWidth = 2; c.beginPath(); c.moveTo(x, Math.max(0, PAD.t - 8)); c.lineTo(x, base); c.stroke();
    c.fillStyle = compact ? ink : acc; c.strokeStyle = bg; c.lineWidth = 3; c.beginPath(); c.arc(x, y, compact ? 5 : 7, 0, 7); c.stroke(); c.fill();
  }
  if (hoverM != null && riderM == null) {
    const x = Sc.x(hoverM), i = RR.idxAt(A, hoverM);
    c.strokeStyle = ink; c.lineWidth = 1; c.beginPath(); c.moveTo(x + .5, PAD.t - 6); c.lineTo(x + .5, base); c.stroke();
    c.fillStyle = bg; c.lineWidth = 2; c.beginPath(); c.arc(x, Sc.y(A.e[i]), 5, 0, 7); c.fill(); c.stroke();
  }
}
new ResizeObserver(() => drawProfile()).observe(fig);
$('rawEle').addEventListener('change', drawProfile);

function showHover() {
  if (hoverM == null || !W) { tip.hidden = true; hoverDot.remove(); drawProfile(); return; }
  const i = RR.idxAt(A, hoverM), Sc = scales();
  tip.hidden = false;
  const sr = OM && RR.osm.kindAt(OM, hoverM);
  tip.textContent = `${km(hoverM)} · ${Math.round(A.e[i])} m · ${pct(A.g[i])}` + (sr ? ` · ${RR.osm.KINDS[sr.k].l}${sr.nm ? ', ' + sr.nm : ''}` : '');
  tip.style.left = Math.min(fig.clientWidth - tip.offsetWidth - 4, Math.max(4, Sc.x(hoverM) - tip.offsetWidth / 2)) + 'px';
  hoverDot.setLatLng([W.pts[i][0], W.pts[i][1]]).addTo(map);
  drawProfile();
}
let drag = null;
const riding = () => document.body.classList.contains('riding');
const mAt = ev => { const r = fig.getBoundingClientRect(), Sc = scales(); return Math.max(Sc.a, Math.min(Sc.b, Sc.m(ev.clientX - r.left))); };
fig.addEventListener('pointerdown', ev => {
  if (!W || riding()) return;
  fig.setPointerCapture(ev.pointerId);
  const m = mAt(ev), Sc = scales(), x = ev.clientX - fig.getBoundingClientRect().left;
  let h = null;
  if (sel) { const d0 = Math.abs(x - Sc.x(sel[0])), d1 = Math.abs(x - Sc.x(sel[1])); if (Math.min(d0, d1) < 18) h = d0 <= d1 ? 0 : 1; }
  drag = {m0: m, x0: ev.clientX, moved: false, h};
});
fig.addEventListener('pointermove', ev => {
  if (!W || riding()) return;
  const m = mAt(ev); hoverM = m;
  if (drag && Math.abs(ev.clientX - drag.x0) > 4) {
    drag.moved = true;
    if (drag.h != null) { sel[drag.h] = m; if (sel[0] > sel[1]) { sel.reverse(); drag.h = 1 - drag.h; } }
    else sel = [Math.min(drag.m0, m), Math.max(drag.m0, m)];
    showSel(true);
  }
  showHover();
});
fig.addEventListener('pointerup', () => {
  if (drag && !drag.moved && drag.h == null) { sel = null; pick = null; showSel(); }
  else if (drag && drag.moved) { if (sel && sel[1] - sel[0] < 20) sel = null; showSel(); }
  drag = null;
});
fig.addEventListener('pointercancel', () => { drag = null; });
fig.addEventListener('pointerleave', ev => { if (ev.pointerType === 'mouse') { hoverM = null; showHover(); } });

/* ---------- selectie en bewerkingen ---------- */
function showSel(light) {
  const has = !!(sel && sel[1] - sel[0] > 20);
  ['tKeep', 'tCut', 'tDup', 'tClear', 'tSeg'].forEach(id => { $(id).disabled = !has; });
  const k = act != null && climbs[act];
  $('tSegSet').hidden = !k; $('tSegSet').disabled = !has || !k || (Math.abs(k.a - sel[0]) < 5 && Math.abs(k.b - sel[1]) < 5);
  if (k) $('tSegSet').querySelector('span').textContent = '"' + RR.segName(k) + '" aanpassen';
  if (document.activeElement !== $('selA')) $('selA').value = has ? (sel[0] / 1000).toFixed(1) : '';
  if (document.activeElement !== $('selB')) $('selB').value = has ? (sel[1] / 1000).toFixed(1) : '';
  if (has) {
    const s = RR.segStats(A, RR.idxAt(A, sel[0]), RR.idxAt(A, sel[1]));
    $('selInfo').innerHTML = `<b>${km(s.len)}</b> · +${Math.round(s.up)} m · −${Math.round(s.down)} m · gem. ${pct(s.avg)} · max ${pct(s.mx)}`;
  } else $('selInfo').textContent = 'Sleep over het profiel, tik twee punten op de kaart, kies een beklimming of typ de kilometers.';
  if (!light) drawMap(false); else drawMapSoon();
  drawProfile();
}
let dmT = 0;
const drawMapSoon = () => { if (!dmT) dmT = setTimeout(() => { dmT = 0; drawMap(false); }, 120); };
function selFromInputs() {
  const a = parseFloat(String($('selA').value).replace(',', '.')) * 1000, b = parseFloat(String($('selB').value).replace(',', '.')) * 1000;
  if (!isFinite(a) || !isFinite(b)) return;
  const x = Math.max(0, Math.min(A.len, Math.min(a, b))), y = Math.max(0, Math.min(A.len, Math.max(a, b)));
  sel = y - x > 20 ? [x, y] : null; showSel();
}
$('selA').addEventListener('change', selFromInputs);
$('selB').addEventListener('change', selFromInputs);

function apply(pts, msg) {
  if (!pts || pts.length < 2) { RR.toast('Daarna blijft er geen route over.'); return; }
  W.hist.push({pts: W.pts, segs: W.segs}); W.fut = [];
  const old = W.segs;
  setW(pts);
  if (old) {                                   // eigen segmenten terugzoeken op de bewerkte route
    W.segs = RR.segMove(A, pts, old); climbs = RR.segList(A, W.segs);
    const lost = old.length - W.segs.length;
    if (lost) msg = (msg ? msg + ' ' : '') + (lost === 1 ? '1 segment viel weg' : lost + ' segmenten vielen weg') + ' door deze bewerking.';
  }
  sel = null; pick = null;
  renderStudio(); drawMap(true);
  if (msg) RR.toast(msg);
}
const gapText = (gap, dz) => `${gap >= 1000 ? km(gap) : Math.round(gap) + ' m'} in rechte lijn${dz != null && Math.abs(dz) >= 5 ? ` en ${Math.round(Math.abs(dz))} m hoogteverschil` : ''}`;
$('tKeep').onclick = () => apply(RR.edit.keep(W.pts, RR.idxAt(A, sel[0]), RR.idxAt(A, sel[1])));
$('tCut').onclick = async () => {
  const r = RR.edit.remove(W.pts, RR.idxAt(A, sel[0]), RR.idxAt(A, sel[1]));
  if (r.gap > 30 && !await RR.confirm(`Na het knippen liggen de twee uiteinden ${gapText(r.gap, r.dz)} uit elkaar. De app verbindt ze met een rechte lijn; de helling daarvan wordt geleidelijk verdeeld. Doorgaan?`, 'Knippen')) return;
  apply(r.pts);
};
$('tDup').onclick = async () => {
  const r = RR.edit.duplicate(W.pts, RR.idxAt(A, sel[0]), RR.idxAt(A, sel[1]));
  if (r.gap > 150 && !await RR.confirm(`Na het stuk spring je terug naar het begin ervan: ${gapText(r.gap)}. De app verbindt dat met een rechte lijn. Doorgaan?`, 'Verdubbelen')) return;
  apply(r.pts, 'Stuk verdubbeld: je rijdt het twee keer na elkaar.');
};
$('tClear').onclick = () => { sel = null; act = null; renderStudio(); };
$('tRev').onclick = () => apply(RR.edit.reverse(W.pts), 'Route omgekeerd.');
$('tRep').onclick = ev => RR.menu(ev.currentTarget, [2, 3, 4, 5].map(n => ({l: n + ' rondes', fn: async () => {
  const r = RR.edit.repeat(W.saved === W.pts ? W.pts : W.pts, n);
  if (r.gap > 150 && !await RR.confirm(`Begin en einde liggen ${gapText(r.gap)} uit elkaar: dit is geen ronde. De app verbindt ze met een rechte lijn. Doorgaan?`, 'Herhalen')) return;
  apply(r.pts, n + ' rondes na elkaar.');
}})));
$('tReset').onclick = async () => {
  const orig = W.item.orig || W.item.pts;
  if (W.pts === orig) { RR.toast('Dit is al de originele route.'); return; }
  apply(orig, 'Originele route hersteld. Je kan dit ongedaan maken.');
};
$('stUndo').onclick = () => { if (!W.hist.length) return; W.fut.push({pts: W.pts, segs: W.segs}); const h = W.hist.pop(); setW(h.pts, h.segs || null); sel = null; renderStudio(); drawMap(true); };
$('stRedo').onclick = () => { if (!W.fut.length) return; W.hist.push({pts: W.pts, segs: W.segs}); const h = W.fut.pop(); setW(h.pts, h.segs || null); sel = null; renderStudio(); drawMap(true); };
$('stName').addEventListener('input', () => { if (W) { W.name = $('stName').value.trim() || 'Naamloze route'; renderBar(); } });
$('stBack').onclick = () => RR.go('routes');
$('stRide').onclick = () => { if (W) { touch(W.item.key); RR.ride.start({mode: 'route'}); } };
async function save() {
  const it = W.item;
  if (it.kind !== 'local') return saveAsNew();
  if (!it.orig && W.pts !== it.pts) it.orig = it.pts;           // origineel altijd bewaren
  it.pts = W.pts; it.name = W.name; it.segs = W.segs || null;
  await saveLocal(it);
  W.saved = W.pts; W.savedSegs = W.segs; renderBar(); renderLib(); RR.toast('Bewaard. Het origineel kan je altijd terugzetten.');
}
async function saveAsNew() {
  const src = W.item;
  const it = await addLocal(W.name + (src.kind === 'local' && W.name === src.name ? ' (bewerkt)' : ''), W.pts, {orig: src.orig || src.pts, src: src.key, segs: W.segs || null});
  W = {item: it, name: it.name, hist: W.hist, fut: W.fut, saved: it.pts, segs: it.segs, savedSegs: it.segs}; setW(it.pts);
  renderLib(); RR.setGuard(null); location.replace('#route/' + encodeURIComponent(it.key));
  RR.toast('Bewaard als nieuwe route in Mijn routes.');
}
$('stSave').onclick = save;
$('stMore').onclick = ev => RR.menu(ev.currentTarget, [
  readyItem(W.item),
  {l: 'Opslaan als nieuwe route', icon: 'i-copy', fn: saveAsNew},
  {l: 'GPX downloaden', icon: 'i-dl', fn: () => RR.saveFile(RR.safeName(W.name) + '.gpx', RR.toGPX({name: W.name, pts: W.pts}), 'application/gpx+xml')},
  {l: 'Kaart passend maken', fn: refit},
  W.item.kind === 'local' && {l: 'Route verwijderen', icon: 'i-trash', danger: true, fn: async () => {
    if (!await RR.confirm(`"${W.item.name}" verwijderen${where()}?`, 'Verwijderen', true)) return;
    await delLocal(W.item); W = null; RR.setGuard(null); renderLib(); RR.go('routes');
  }}
]);
/* ---------- eigen segmenten ---------- */
const mkSeg = (a, b, name) => { const ia = RR.idxAt(A, a), ib = RR.idxAt(A, b); return {name, a: A.d[ia], b: A.d[ib], la: [W.pts[ia][0], W.pts[ia][1]], lb: [W.pts[ib][0], W.pts[ib][1]]}; };
/* wijziging aan de lijst; de eerste keer worden de herkende beklimmingen je eigen lijst */
function segEdit(fn, msg) {
  W.hist.push({pts: W.pts, segs: W.segs}); W.fut = [];
  const l = W.segs ? W.segs.map(x => Object.assign({}, x)) : climbs.map(k => mkSeg(k.a, k.b, RR.segName(k)));
  const keep = fn(l);
  l.sort((x, y) => x.a - y.a);
  W.segs = l; climbs = RR.segList(A, W.segs);
  act = keep ? l.indexOf(keep) : null; if (act < 0) act = null;
  renderStudio(); if (msg) RR.toast(msg);
}
$('tSeg').onclick = () => {
  if (!sel) return;
  segEdit(l => { const s = mkSeg(sel[0], sel[1], 'Segment ' + (l.length + 1)); l.push(s); return s; }, 'Segment toegevoegd. Tik op de naam om ze te wijzigen.');
};
$('tSegSet').onclick = () => {
  if (!sel || act == null || !climbs[act]) return;
  const i = act;
  segEdit(l => { l[i] = mkSeg(sel[0], sel[1], l[i].name); return l[i]; }, 'Segment aangepast.');
};
$('segAuto').onclick = async () => {
  if (!await RR.confirm('Je eigen segmenten wissen en de beklimmingen weer automatisch laten herkennen?', 'Automatisch herkennen')) return;
  W.hist.push({pts: W.pts, segs: W.segs}); W.fut = [];
  W.segs = null; climbs = RR.segList(A, null); act = null; sel = null; renderStudio();
};
$('climbs').addEventListener('change', ev => {
  const inp = ev.target.closest('input.sgn'); if (!inp) return;
  const i = +inp.dataset.c, v = inp.value.trim().slice(0, 40);
  if (!climbs[i] || v === RR.segName(climbs[i])) return;
  if (!v) { inp.value = RR.segName(climbs[i]); return; }
  segEdit(l => { l[i].name = v; return l[i]; });
});
$('climbs').addEventListener('keydown', ev => { if (ev.key === 'Enter' && ev.target.matches('input.sgn')) ev.target.blur(); });
$('climbs').addEventListener('click', ev => {
  const del = ev.target.closest('[data-sdel]');
  if (del) { const i = +del.dataset.sdel; segEdit(l => { l.splice(i, 1); }, 'Segment verwijderd. Je kan dit ongedaan maken.'); sel = null; showSel(); return; }
  const li = ev.target.closest('li[data-c]'); if (!li) return;
  const k = climbs[+li.dataset.c]; if (!k) return;
  act = +li.dataset.c;
  document.querySelectorAll('#climbs li').forEach(x => x.classList.toggle('on', x === li));
  sel = [k.a, k.b]; showSel();
  const i0 = RR.idxAt(A, k.a), i1 = RR.idxAt(A, k.b);
  map.fitBounds(L.latLngBounds(W.pts.slice(i0, i1 + 1).map(q => [q[0], q[1]])), Object.assign(fitOpts(), {maxZoom: 15}));
});

function renderBar() {
  const it = W.item;
  $('stSave').textContent = it.kind === 'local' ? 'Opslaan' : 'Bewaar als eigen route';
  $('stSave').disabled = it.kind === 'local' && !dirty();
  $('stSave').classList.toggle('attn', dirty());
  $('stUndo').disabled = !W.hist.length; $('stRedo').disabled = !W.fut.length;
  $('stSrc').textContent = (it.kind === 'drive' ? 'Gedeelde map · ' + it.coll : it.kind === 'demo' ? 'Voorbeeld' : 'Mijn routes') + (dirty() ? ' · niet bewaard' : '');
  $('tReset').disabled = W.pts === (it.orig || it.pts);
}
function renderStudio() {
  if (!W) return;
  if (document.activeElement !== $('stName')) $('stName').value = W.name;
  const st = RR.segStats(A, 0, A.n - 1), est = RR.estimate(A, S()), lvl = RR.level(A.len, st.up, climbs);
  const rows = [['Afstand', km(A.len)], ['Stijgen', Math.round(st.up) + ' m'], ['Dalen', Math.round(st.down) + ' m'], ['Steilste', pct(st.mx)],
    ['Laagste', Math.round(st.low) + ' m'], ['Hoogste', Math.round(st.top) + ' m'], ['Geschatte duur', RR.fmtDur(est)], ['Karakter', RR.LEVELS[lvl]]];
  $('stStats').innerHTML = rows.map(([l, v]) => `<div><dt>${l}</dt><dd>${esc(v)}</dd></div>`).join('');
  $('stEst').textContent = `Duur geschat bij een constant vermogen van ${Math.round(S().ftp * RR.ESTIMATE_PCT)} W (70% van je FTP), ${S().rider} kg renner en ${S().bike} kg fiets.`;
  $('profInfo').textContent = `Hoogte afgevlakt over 60 m, uitschieters verwijderd`;
  $('climbsH').textContent = climbs.length ? `Segmenten · ${climbs.length}` : 'Segmenten';
  $('climbs').innerHTML = climbs.map((k, i) => `<li data-c="${i}" class="${act === i ? 'on' : ''}"><span class="cn" style="--c:${BANDS[band(k.avg)].c}">${k.nr}</span>` +
    `<span class="cm"><input class="sgn" data-c="${i}" value="${esc(RR.segName(k))}" maxlength="40" aria-label="Naam van segment ${k.nr}" enterkeyhint="done">` +
    `<small>km ${RR.n1(k.a / 1000)}–${RR.n1(k.b / 1000)} · ${km(k.len)} aan ${pct(k.avg)} · +${Math.round(k.gain)} m · max ${pct(k.max)}</small></span>` +
    `<button class="iconbtn sm" data-sdel="${i}" aria-label="${esc(RR.segName(k))} verwijderen" title="Verwijderen"><svg><use href="#i-x"/></svg></button></li>`).join('')
    || '<li class="none">Geen beklimmingen herkend. Selecteer een stuk en kies "Als segment".</li>';
  $('segAuto').hidden = !W.segs;
  $('segHint').textContent = W.segs ? 'Je eigen segmenten. Ze worden met de route bewaard en gaan mee naar je andere toestellen.'
    : 'Automatisch herkende beklimmingen. Pas er een aan, geef ze een naam of voeg een stuk toe, en de lijst wordt de jouwe.';
  renderOsm(); renderBar(); showSel();
}
RR.on('settings', () => { if (W && document.body.dataset.view === 'studio') renderStudio(); });

RR.on('view', ({v, arg}) => {
  if (v === 'studio') openStudio(arg);
  else { RR.setGuard(null); hoverDot.remove(); }
  if (v === 'routes') renderLib();
});

/* ---------- gedeeld met het ritscherm ---------- */
RR.routes = {
  map, rider, setTiles, refit, drawProfile,
  get W() { return W; }, get A() { return A; }, get climbs() { return climbs; }, get osm() { return OM; },
  get pts() { return W && W.pts; }, get name() { return W && W.name; },
  setView: v => { view = v; drawProfile(); },
  setCompact: on => { compact = !!on; PAD = on ? PAD_C : PAD_N; drawProfile(); },
  setRider: m => { riderM = m; if (m == null) rider.remove(); drawProfile(); },
  clearSel: () => { sel = null; pick = null; hoverM = null; tip.hidden = true; hoverDot.remove(); if (W) drawMap(false); },
  touch, prepare,
  /* route met dezelfde punten zoeken in de bibliotheek (voor "opnieuw rijden") */
  findBySig: (sig, key) => {
    if (!sig) return null;
    const k = key && byKey(key); if (k && k.pts && RR.routeSig(k.pts) === sig) return key;
    for (const it of items) { if (!it.pts) continue; if (it._sigOf !== it.pts) { it._sig = RR.routeSig(it.pts); it._sigOf = it.pts; } if (it._sig === sig) return it.key; }
    return null;
  },
  /* route van een onderbroken rit terugzetten (los van de bibliotheek) */
  useTemp: r => {
    const segs = r.segs || null;
    W = {item: {key: r.key || '', name: r.name, pts: r.pts, segs, kind: 'temp'}, name: r.name, hist: [], fut: [], saved: r.pts, segs, savedSegs: segs};
    setW(r.pts, segs); sel = null; pick = null; drawMap(true);
  }
};

RR.onBoot(async () => {
  await loadLocal();
  const cached = await RR.db.get('kv', 'drivelist');
  if (cached && RR.drive.configured()) { applyDrive(cached); driveState = 'loading'; }
  renderLib();
  syncDrive(false);
});
})();
