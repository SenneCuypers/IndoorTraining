/* Velo – synchroniseren met je eigen Google Drive + "Klaar om te rijden"
 *
 * In je Drive komt een map "Velo" met:
 *   route-<id>.json   één bestand per eigen route (naam, punten, origineel)
 *   workout-<id>.json één bestand per eigen workout
 *   ride-<id>.json    één bestand per rit uit je geschiedenis
 *   velo-account.json instellingen (FTP, gewicht, zones, trainer…, favorieten, klaarlijst) + gewiste routes
 * De app ziet alleen bestanden die ze zelf maakte (drive.file): de rest van je Drive blijft privé.
 *
 * Regels:
 *  - wie het laatst gewijzigd is, wint (per route; instellingen als geheel)
 *  - eigen workouts reizen op dezelfde manier mee (workout-<id>.json)
 *  - een gewiste route of workout wordt op alle toestellen gewist (lijst "deleted", 180 dagen bewaard)
 *  - nooit synchroniseren tijdens een rit; wel bij het openen, na een rit en kort na een wijziging
 *
 * Klaar om te rijden: RR.settings.ready = [sleutels], nieuwste eerst, max. 10. Werkt ook zonder inloggen.
 */
(() => {
const RR = window.RR, $ = RR.$;
const API = 'https://www.googleapis.com/drive/v3/files', UP = 'https://www.googleapis.com/upload/drive/v3/files';
const SKEY = 'velo.sync.v1', MAXREADY = 10, KEEP_DEL = 180 * 864e5;
/* instellingen die met je account meereizen (de rest is per toestel: kaartstijl, geluid, weergave, recent…) */
const SYNCED = ['name', 'rider', 'bike', 'ftp', 'hrmax', 'difficulty', 'maxgrade', 'smooth', 'descent', 'wind', 'crr', 'cda', 'eff',
  'driveFolder', 'driveKey', 'favs', 'ready'];

/* wat per stuk in Drive komt; gewiste workouts staan in "deleted" als w:<id> */
const KINDS = [
  {kind: 'route', store: 'routes', file: 'route-', del: '', valid: r => Array.isArray(r.pts),
    out: (id, r, mod) => ({id, name: r.name, pts: r.pts, created: r.created, mod, orig: r.orig, src: r.src, segs: r.segs || undefined}),
    in: (id, r, mod) => { const o = {id, name: r.name || 'Route', pts: r.pts, created: r.created || Date.now(), mod}; if (r.orig) o.orig = r.orig; if (r.src) o.src = r.src; if (Array.isArray(r.segs)) o.segs = r.segs; return o; }},
  {kind: 'workout', store: 'workouts', file: 'workout-', del: 'w:', valid: w => Array.isArray(w.steps),
    out: (id, w, mod) => Object.assign({}, w, {id, mod}),
    in: (id, w, mod) => { const o = Object.assign({}, w, {id, mod, builtin: false}); delete o.shared; return o; }},
  {kind: 'ride', store: 'rides', file: 'ride-', del: 'r:', valid: r => !!(r && r.cols && r.a), name: r => r.title || 'Rit',
    out: (id, r, mod) => Object.assign({}, r, {id, mod}),
    in: (id, r, mod) => Object.assign({}, r, {id, mod})}
];
const loadS = () => { try { return JSON.parse(localStorage.getItem(SKEY)) || {}; } catch (e) { return {}; } };
let S = Object.assign({deleted: {}}, loadS());
const saveS = () => { try { localStorage.setItem(SKEY, JSON.stringify(S)); } catch (e) {} };
const snap = () => JSON.stringify(SYNCED.map(k => RR.settings[k]));
let lastSnap = snap();
if (!S.settingsMod) { S.settingsMod = 0; saveS(); }

/* ---------- Drive-hulpjes ---------- */
class AuthErr extends Error {}
async function req(url, opt = {}) {
  const t = RR.account.token(); if (!t) throw new AuthErr('niet ingelogd');
  const r = await fetch(url, Object.assign({}, opt, {headers: Object.assign({Authorization: 'Bearer ' + t}, opt.headers || {})}));
  if (r.status === 401) { RR.account.expire(); throw new AuthErr('sessie verlopen'); }
  if (!r.ok) { let m = ''; try { m = (await r.json()).error.message; } catch (e) {} throw new Error('Drive ' + r.status + (m ? ': ' + m : '')); }
  return r.status === 204 ? null : r;
}
const q = s => "'" + String(s).replace(/\\/g, '\\\\').replace(/'/g, "\\'") + "'";
async function list(query, fields = 'files(id,name,modifiedTime,appProperties)') {
  const out = []; let page = '';
  do {
    const r = await req(`${API}?q=${encodeURIComponent(query)}&fields=nextPageToken,${encodeURIComponent(fields)}&pageSize=1000&spaces=drive` + (page ? '&pageToken=' + encodeURIComponent(page) : ''));
    const j = await r.json(); out.push(...(j.files || [])); page = j.nextPageToken || '';
  } while (page);
  return out;
}
function multipart(meta, body) {
  const fd = new FormData();
  fd.append('metadata', new Blob([JSON.stringify(meta)], {type: 'application/json'}));
  fd.append('file', new Blob([body], {type: 'application/json'}));
  return fd;
}
const create = async (meta, body) => (await req(`${UP}?uploadType=multipart&fields=id`, {method: 'POST', body: multipart(meta, body)})).json();
const update = async (id, meta, body) => (await req(`${UP}/${encodeURIComponent(id)}?uploadType=multipart&fields=id`, {method: 'PATCH', body: multipart(meta, body)})).json();
const download = async id => (await req(`${API}/${encodeURIComponent(id)}?alt=media`)).json();
const remove = id => req(`${API}/${encodeURIComponent(id)}`, {method: 'DELETE'}).catch(e => { if (!/404/.test(e.message)) throw e; });

async function folder() {
  if (S.folder) {
    try { const r = await req(`${API}/${encodeURIComponent(S.folder)}?fields=id,trashed`); const j = await r.json(); if (!j.trashed) return S.folder; }
    catch (e) { if (e instanceof AuthErr) throw e; }
  }
  const found = await list(`name = 'Velo' and mimeType = 'application/vnd.google-apps.folder' and trashed = false`, 'files(id,createdTime)');
  found.sort((a, b) => String(a.createdTime).localeCompare(String(b.createdTime)));
  S.folder = found.length ? found[0].id : (await (await req(`${API}?fields=id`, {method: 'POST', headers: {'Content-Type': 'application/json'},
    body: JSON.stringify({name: 'Velo', mimeType: 'application/vnd.google-apps.folder', description: 'Routes en instellingen van de Velo-fietsapp'})})).json()).id;
  saveS();
  return S.folder;
}

/* ---------- synchroniseren ---------- */
let busy = false, again = false, timer = 0, state = 'idle', lastErr = '';
const setState = (s, err) => { state = s; lastErr = err || ''; RR.emit('syncstate'); };

async function sync(manual) {
  if (!RR.account.signedIn) return;
  if (RR.ride && RR.ride.active) { S.pending = true; saveS(); return; }
  if (!RR.account.ready) { setState('login'); if (manual) RR.toast('Je Google-sessie is verlopen. Tik op "Opnieuw verbinden".'); return; }
  if (!navigator.onLine) { setState('offline'); return; }
  if (busy) { again = true; return; }
  busy = true; setState('busy');
  try {
    const email = RR.account.email || await RR.account.whoami();
    if (S.owner && email && S.owner !== email) await switchOwner(email);
    if (email) S.owner = email;
    const dir = await folder();
    const files = await list(`${q(dir)} in parents and trashed = false`);
    const accFile = files.find(f => f.name === 'velo-account.json');
    let changedLocal = false, pushAcc = false;

    /* 1. account: instellingen + gewiste routes */
    let acc = accFile ? await download(accFile.id).catch(() => null) : null;
    if (acc && acc.deleted) for (const [id, t] of Object.entries(acc.deleted)) if (!S.deleted[id] || S.deleted[id] < t) S.deleted[id] = t;
    for (const [id, t] of Object.entries(S.deleted)) if (Date.now() - t > KEEP_DEL) delete S.deleted[id];
    if (acc && acc.settings && (acc.settingsMod || 0) > S.settingsMod) {
      for (const k of SYNCED) if (k in acc.settings) RR.settings[k] = acc.settings[k];
      S.settingsMod = acc.settingsMod; lastSnap = snap();
      RR.saveSettings(); if (RR.trainer && RR.trainer.sendUser) try { RR.trainer.sendUser(); } catch (e) {}
      changedLocal = true;
    } else if (!acc || (S.settingsMod || 0) > (acc.settingsMod || 0)) pushAcc = true;
    if (acc && JSON.stringify(acc.deleted || {}) !== JSON.stringify(S.deleted)) pushAcc = true;

    /* 2. routes en eigen workouts: één bestand per stuk */
    for (const K of KINDS) {
      const remote = new Map();
      for (const f of files) { const p = f.appProperties || {}; if (p.velo === K.kind && p.rid) remote.set(p.rid, f); }
      const local = new Map((await RR.db.all(K.store)).filter(([, r]) => r && K.valid(r)).map(([id, r]) => [id, r]));
      const rmod = f => +((f.appProperties || {}).mod) || 0, lmod = r => r.mod || r.created || 0, dkey = id => K.del + id;
      for (const [id, r] of local) {
        const f = remote.get(id), del = S.deleted[dkey(id)];
        if (del && del >= lmod(r)) { await RR.db.del(K.store, id); changedLocal = true; if (f) await remove(f.id); remote.delete(id); continue; }
        const body = JSON.stringify(K.out(id, r, lmod(r)));
        const meta = {name: K.file + id + '.json', mimeType: 'application/json', description: K.name ? K.name(r) : r.name, appProperties: {velo: K.kind, rid: id, mod: String(lmod(r))}};
        if (!f) await create(Object.assign({parents: [dir]}, meta), body);
        else if (lmod(r) > rmod(f)) await update(f.id, {description: meta.description, appProperties: meta.appProperties}, body);
        else if (rmod(f) > lmod(r)) { await getItem(K, f, id); changedLocal = true; }
        remote.delete(id);
      }
      for (const [id, f] of remote) {
        if (S.deleted[dkey(id)] && S.deleted[dkey(id)] >= rmod(f)) { await remove(f.id); continue; }
        await getItem(K, f, id); changedLocal = true;
      }
    }
    /* gewiste routes ook uit klaarlijst en favorieten halen */
    const have = new Set((await RR.db.all('routes')).map(([id]) => id));
    const alive = k => !/^l:/.test(k) || !S.deleted[k.slice(2)] || have.has(k.slice(2));
    for (const key of ['ready', 'favs']) {
      const l = RR.settings[key]; if (!Array.isArray(l) || l.every(alive)) continue;
      RR.settings[key] = l.filter(alive); RR.saveSettings(); pushAcc = true; changedLocal = true;
    }

    /* 3. account terugschrijven */
    if (pushAcc) {
      if (!S.settingsMod) S.settingsMod = Date.now();
      const settings = {}; for (const k of SYNCED) settings[k] = RR.settings[k];
      const body = JSON.stringify({app: 'velo', v: 1, settingsMod: S.settingsMod, settings, deleted: S.deleted});
      if (accFile) await update(accFile.id, {}, body);
      else await create({name: 'velo-account.json', mimeType: 'application/json', parents: [dir]}, body);
    }
    S.last = Date.now(); S.pending = false; saveS();
    if (changedLocal) { if (RR.lib && RR.lib.reload) await RR.lib.reload(); if (RR.wlib && RR.wlib.reload) await RR.wlib.reload(); if (RR.hist && RR.hist.reload) await RR.hist.reload(); }
    setState('ok');
    if (manual) RR.toast('Gesynchroniseerd met je Google Drive.');
  } catch (e) {
    if (e instanceof AuthErr) setState('login');
    else { setState('error', e.message); if (manual) RR.toast('Synchroniseren mislukt: ' + e.message); }
  } finally {
    busy = false;
    if (again) { again = false; later(500); }
  }
}
async function getItem(K, f, id) {
  const r = await download(f.id);
  if (!r || !K.valid(r)) return;
  await RR.db.put(K.store, id, K.in(id, r, +((f.appProperties || {}).mod) || r.mod || Date.now()));
  if (K.kind === 'ride') RR.emit('ridesynced', id);
}
/* ander Google-account op dit toestel: routes van de vorige gebruiker niet zomaar meenemen */
async function switchOwner(email) {
  const own = (await RR.db.all('routes')).length;
  const take = own && await RR.confirm(`Op dit toestel staan ${own} ${own === 1 ? 'route' : 'routes'} van ${S.owner}. Wil je die ook in de Drive van ${email} bewaren? Kies "Annuleren" om ze van dit toestel te halen.`, 'Meenemen');
  if (!take) { await RR.db.clear('routes'); RR.settings.ready = []; RR.settings.favs = []; RR.saveSettings(); }
  S = {deleted: {}, settingsMod: take ? Date.now() : 0}; lastSnap = snap(); saveS();
  if (RR.lib && RR.lib.reload) await RR.lib.reload();
}
function later(ms = 4000) { clearTimeout(timer); timer = setTimeout(() => sync(false), ms); }

/* ---------- wijzigingen opvangen ---------- */
RR.on('settings', () => {
  const s = snap(); if (s === lastSnap) return;
  lastSnap = s; S.settingsMod = Date.now(); saveS();
  if (RR.account.signedIn) later();
});
RR.on('routesave', () => { if (RR.account.signedIn) later(); });
RR.on('workoutsave', () => { if (RR.account.signedIn) later(); });
RR.on('workoutdel', id => { S.deleted['w:' + id] = Date.now(); saveS(); if (RR.account.signedIn) later(); });
RR.on('ridesave', () => { if (RR.account.signedIn) later(); });
RR.on('ridedel', id => { S.deleted['r:' + id] = Date.now(); saveS(); if (RR.account.signedIn) later(); });
RR.on('routedel', id => { S.deleted[id] = Date.now(); saveS(); if (RR.account.signedIn) later(); });
RR.on('rideend', () => { if (RR.account.signedIn) later(1500); });
addEventListener('online', () => { if (RR.account.signedIn) later(1000); });
document.addEventListener('visibilitychange', () => {
  if (document.visibilityState === 'visible' && RR.account.signedIn && !(RR.ride && RR.ride.active) && Date.now() - (S.last || 0) > 5 * 60000) {
    if (!RR.account.ready) { if (!RR.account.renewIfNeeded()) setState('login'); } else later(500);
  }
});

/* ---------- Klaar om te rijden ---------- */
const ready = () => (RR.settings.ready || []).filter(k => typeof k === 'string');
RR.ready = {
  list: ready,
  has: k => ready().includes(k),
  add(k, name) {
    const l = ready().filter(x => x !== k); l.unshift(k);
    const out = l.slice(MAXREADY);
    RR.settings.ready = l.slice(0, MAXREADY); RR.saveSettings();
    if (out.length) { const it = RR.lib && RR.lib.byKey(out[0]); RR.toast(`Klaargezet. "${it ? it.name : 'De oudste route'}" is van de lijst gehaald (max. ${MAXREADY}).`); }
    else RR.toast(`"${name || 'Route'}" staat klaar om te rijden` + (RR.account.signedIn ? ' op al je toestellen.' : ' op dit toestel. Log in om ze ook op je andere toestellen te zien.'));
  },
  remove(k) { RR.settings.ready = ready().filter(x => x !== k); RR.saveSettings(); },
  /* sleutel van een lokale route aanpassen als ze bv. als nieuwe route bewaard wordt */
  max: MAXREADY
};

/* ---------- Instellingen › Account ---------- */
const fmtT = t => t ? new Date(t).toLocaleString('nl-BE', {weekday: 'short', hour: '2-digit', minute: '2-digit'}) : '';
function renderAcc() {
  const a = RR.account, on = a.signedIn;
  $('accLogin').hidden = on && !a.needLogin && state !== 'login';
  $('accLogin').querySelector('span').textContent = on ? 'Opnieuw verbinden' : 'Inloggen met Google';
  $('accSync').hidden = !on; $('accLogout').hidden = !on;
  $('accSync').disabled = state === 'busy';
  $('accState').textContent = !a.configured() ? 'Inloggen is op deze versie niet ingesteld.'
    : !on ? 'Niet ingelogd. Je routes en instellingen staan alleen op dit toestel.'
    : `Ingelogd als ${a.email || '…'}. ` + (
      state === 'busy' ? 'Bezig met synchroniseren…'
      : state === 'login' || a.needLogin ? 'De verbinding met Google is verlopen: tik op "Opnieuw verbinden".'
      : state === 'offline' ? 'Geen internet: synchroniseren gebeurt zodra je weer online bent.'
      : state === 'error' ? 'Laatste poging mislukt: ' + lastErr
      : S.last ? 'Laatst gesynchroniseerd: ' + fmtT(S.last) + '.' : 'Nog niet gesynchroniseerd.');
  const dot = $('accDot'); if (dot) dot.dataset.s = !on ? 'off' : state === 'error' || state === 'login' ? 'warn' : 'ok';
}
RR.on('syncstate', renderAcc); RR.on('account', renderAcc); RR.on('settingsopen', renderAcc);
$('accLogin').onclick = () => RR.account.login();
$('accSync').onclick = () => sync(true);
$('accLogout').onclick = async () => {
  if (!await RR.confirm('Afmelden bij Google op dit toestel? Je routes blijven in je Drive staan.', 'Afmelden')) return;
  const wipe = await RR.confirm('Wil je ook je routes en klaarlijst van dit toestel halen? Handig als iemand anders dit toestel gebruikt. Ze blijven in je Drive.', 'Van dit toestel halen', true);
  await RR.account.logout();
  if (wipe) { await RR.db.clear('routes'); RR.settings.ready = []; RR.settings.favs = []; RR.saveSettings(); if (RR.lib && RR.lib.reload) await RR.lib.reload(); }
  S = {deleted: {}, settingsMod: 0}; lastSnap = snap(); saveS();
  setState('idle'); RR.toast('Afgemeld.');
};

/* ---------- opstarten ---------- */
RR.db.ready.then(async () => {
  const {msg, fresh} = RR.account.takeMessage();
  if (msg) setTimeout(() => RR.toast(msg), 600);
  if (!RR.account.signedIn && !RR.account.ready) { renderAcc(); return; }
  if (RR.account.ready) {
    try { await RR.account.whoami(); } catch (e) {}
    if (fresh) setTimeout(() => RR.toast('Ingelogd als ' + RR.account.email + '. Je routes worden gesynchroniseerd.'), 700);
    sync(false);
  } else if (!RR.account.renewIfNeeded()) setState('login');
  renderAcc();
});
RR.sync = {now: () => sync(true), get state() { return state; }};
})();
