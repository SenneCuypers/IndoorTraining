/* Rollenroutes – gedeelde Google Drive-map
 *
 * Werkwijze (bewust zonder inloggen):
 *  - De map staat in Google Drive gedeeld als "Iedereen met de link kan bekijken".
 *  - De app leest ze met een API-sleutel die beperkt is tot deze website en tot de Drive API.
 *  - Submappen worden collecties (bv. België, Frankrijk). .gpx = route, .zwo/.json in een map = workout.
 *  - Elk bestand wordt één keer gedownload en verwerkt; daarna komt het uit de cache (IndexedDB).
 *    Verandert het bestand in Drive (modifiedTime), dan halen we het opnieuw op.
 *  - Nieuwe routes toevoegen doe je in de Google Drive-app zelf (slepen of uploaden).
 * Inloggen met Google (OAuth) is niet nodig en werkt ook zonder Google-account. */
(() => {
const RR = window.RR;
const API = 'https://www.googleapis.com/drive/v3/files';
const FOLDER = 'application/vnd.google-apps.folder';

const cfg = () => {
  const s = RR.settings || {}, c = RR.config || {};
  return {folder: String(s.driveFolder || c.driveFolder || '').trim(), key: String(s.driveKey || c.googleApiKey || '').trim()};
};
const folderId = v => {
  const m = String(v).match(/folders\/([\w-]{10,})/) || String(v).match(/[?&]id=([\w-]{10,})/);
  return m ? m[1] : (/^[\w-]{10,}$/.test(v) ? v : '');
};

async function req(url) {
  const r = await fetch(url, {cache: 'no-store'});
  if (!r.ok) {
    let msg = 'fout ' + r.status;
    try { const j = await r.json(); if (j.error && j.error.message) msg = j.error.message; } catch (e) {}
    if (r.status === 403 || r.status === 404) msg = 'geen toegang. Staat de map op "Iedereen met de link kan bekijken" en is de API-sleutel juist? (' + msg + ')';
    throw new Error(msg);
  }
  return r;
}
async function listFolder(id, key) {
  const out = []; let page = '';
  do {
    const q = encodeURIComponent(`'${id}' in parents and trashed = false`);
    const r = await req(`${API}?q=${q}&fields=nextPageToken,files(id,name,modifiedTime,mimeType,size)&orderBy=name&pageSize=500` +
      `&supportsAllDrives=true&includeItemsFromAllDrives=true&key=${encodeURIComponent(key)}` + (page ? '&pageToken=' + encodeURIComponent(page) : ''));
    const j = await r.json();
    out.push(...(j.files || []));
    page = j.nextPageToken || '';
  } while (page);
  return out;
}

/* hele boom doorlopen (max. 3 niveaus, 60 mappen) */
async function scan() {
  const c = cfg(), root = folderId(c.folder);
  if (!root || !c.key) return null;
  const files = [], queue = [{id: root, path: []}];
  let n = 0;
  while (queue.length && n < 60) {
    const f = queue.shift(); n++;
    for (const x of await listFolder(f.id, c.key)) {
      if (x.mimeType === FOLDER) { if (f.path.length < 3) queue.push({id: x.id, path: f.path.concat(x.name)}); continue; }
      const kind = /\.gpx$/i.test(x.name) ? 'route' : /\.(zwo|json)$/i.test(x.name) ? 'workout' : null;
      if (!kind || (+x.size || 0) > 25e6) continue;
      files.push({id: x.id, name: x.name, time: x.modifiedTime || '', kind, path: f.path, coll: f.path.join(' / ')});
    }
  }
  return files;
}

/* inhoud ophalen (met cache) */
async function load(f) {
  const ck = 'drive:' + f.id;
  const hit = await RR.db.get('cache', ck);
  if (hit && hit.time === f.time && hit.data) return hit.data;
  const c = cfg();
  const r = await req(`${API}/${encodeURIComponent(f.id)}?alt=media&supportsAllDrives=true&key=${encodeURIComponent(c.key)}`);
  const text = await r.text();
  let data;
  if (f.kind === 'route') { const g = RR.parseGPX(text, f.name); data = {name: g.name, pts: g.pts}; }
  else data = /\.zwo$/i.test(f.name) ? [RR.W.fromZWO(text, f.name)] : RR.W.fromJSON(text);
  try { await RR.db.put('cache', ck, {time: f.time, data, name: f.name}); } catch (e) {}
  return data;
}

RR.drive = {
  configured: () => { const c = cfg(); return !!(folderId(c.folder) && c.key); },
  folderUrl: () => { const id = folderId(cfg().folder); return id ? 'https://drive.google.com/drive/folders/' + encodeURIComponent(id) : ''; },
  folderId, scan, load,
  /* cache opruimen: alles wat niet meer in Drive staat */
  async prune(files) {
    const keep = new Set(files.map(f => 'drive:' + f.id));
    for (const [k] of await RR.db.all('cache')) if (!keep.has(k)) await RR.db.del('cache', k);
  }
};
})();
