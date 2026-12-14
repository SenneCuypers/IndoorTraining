/* Rollenroutes – opslag in de browser (IndexedDB, met terugval op geheugen + localStorage)
 * stores: routes (eigen routes), cache (verwerkte Drive-bestanden), workouts (eigen workouts), kv (losse waarden), rides (geschiedenis) */
(() => {
const RR = window.RR;
const NAME = 'rollenroutes', VER = 2, STORES = ['routes', 'cache', 'workouts', 'kv', 'rides'];
const mem = {}; STORES.forEach(s => { mem[s] = new Map(); });
let db = null;

const open = () => new Promise(res => {
  if (!window.indexedDB) return res(null);
  let rq;
  try { rq = indexedDB.open(NAME, VER); } catch (e) { return res(null); }
  rq.onupgradeneeded = () => { const d = rq.result; STORES.forEach(s => { if (!d.objectStoreNames.contains(s)) d.createObjectStore(s); }); };
  rq.onsuccess = () => res(rq.result);
  rq.onerror = () => res(null);
  rq.onblocked = () => res(null);
  setTimeout(() => res(null), 4000);
});
const tx = (s, mode, fn) => new Promise((res, rej) => {
  const t = db.transaction(s, mode), st = t.objectStore(s);
  const r = fn(st);
  t.oncomplete = () => res(r && 'result' in r ? r.result : undefined);
  t.onerror = () => rej(t.error);
  t.onabort = () => rej(t.error);
});

RR.db = {
  async get(s, k) { if (!db) return mem[s].get(k); try { return await tx(s, 'readonly', st => st.get(k)); } catch (e) { return mem[s].get(k); } },
  async put(s, k, v) { mem[s].set(k, v); if (db) { try { await tx(s, 'readwrite', st => st.put(v, k)); } catch (e) { console.warn('Opslaan mislukt', e); throw e; } } },
  async del(s, k) { mem[s].delete(k); if (db) { try { await tx(s, 'readwrite', st => st.delete(k)); } catch (e) {} } },
  async all(s) {
    if (!db) return [...mem[s].entries()];
    try {
      const [ks, vs] = await Promise.all([tx(s, 'readonly', st => st.getAllKeys()), tx(s, 'readonly', st => st.getAll())]);
      return ks.map((k, i) => [k, vs[i]]);
    } catch (e) { return [...mem[s].entries()]; }
  },
  async keys(s) { if (!db) return [...mem[s].keys()]; try { return await tx(s, 'readonly', st => st.getAllKeys()); } catch (e) { return [...mem[s].keys()]; } },
  async clear(s) { mem[s].clear(); if (db) { try { await tx(s, 'readwrite', st => st.clear()); } catch (e) {} } },
  persistent: () => !!db
};

/* openen + eenmalig de routes uit de vorige versie (localStorage) overnemen */
RR.db.ready = (async () => {
  db = await open();
  if (!db) {           // geen IndexedDB (bv. privévenster): routes uit localStorage in het geheugen laden
    try { (JSON.parse(localStorage.getItem('rollenroutes.v1') || '[]') || []).forEach(r => r && r.id && mem.routes.set(r.id, r)); } catch (e) {}
    return;
  }
  try {
    if (localStorage.getItem('rollenroutes.migrated') !== '1') {
      const old = JSON.parse(localStorage.getItem('rollenroutes.v1') || '[]');
      if (Array.isArray(old)) for (const r of old) if (r && r.id && Array.isArray(r.pts) && r.pts.length > 1 && r.id !== 'demo') await RR.db.put('routes', r.id, Object.assign({created: Date.now()}, r));
      const last = localStorage.getItem('rollenroutes.lastride.v1');
      if (last) await RR.db.put('kv', 'lastride', JSON.parse(last));
      localStorage.setItem('rollenroutes.migrated', '1');
    }
  } catch (e) { console.warn('Overnemen oude gegevens mislukt', e); }
})();
})();
