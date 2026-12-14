/* Rollenroutes – verbinding met smart trainers en hartslagband via Bluetooth
 *
 * Protocollen:
 *  - FTMS (Bluetooth Fitness Machine Service, 0x1826): Tacx Neo/Flux/Flow (recente firmware),
 *    Wahoo KICKR / KICKR Core / KICKR Snap (firmware vanaf 2020), Elite Direto/Suito/Justo/Zumo.
 *  - Tacx FE-C over Bluetooth (ANT+ FE-C-berichten via een Tacx-dienst): reserve voor Tacx-trainers.
 *  - Hartslag (0x180D): elke Bluetooth-hartslagband.
 *  - Simulator: om alles te testen zonder trainer.
 */
(() => {
const RR = window.RR;

/* Alle UUID's voluit als tekst: Bluefy (iPhone/iPad) loopt vast op korte getalcodes zoals 0x1826 */
const U = n => '0000' + n.toString(16).padStart(4, '0') + '-0000-1000-8000-00805f9b34fb';
const FTMS = U(0x1826), FTMS_DATA = U(0x2ad2), FTMS_CP = U(0x2ad9), FTMS_STATUS = U(0x2ada);
const FEC = '6e40fec1-b5a3-f393-e0a9-e50e24dcca9e';
const FEC_RX = '6e40fec2-b5a3-f393-e0a9-e50e24dcca9e'; // trainer -> app
const FEC_TX = '6e40fec3-b5a3-f393-e0a9-e50e24dcca9e'; // app -> trainer
const HRS = U(0x180d), HRM = U(0x2a37), FTMS_FEAT = U(0x2acc), BAT = U(0x180f), BAT_LVL = U(0x2a19);

const RHO = 1.225;
const CRR = () => st.crr || +(RR.settings && RR.settings.crr) || 0.004, CDA = () => +(RR.settings && RR.settings.cda) || 0.32;

const st = {
  status: 'idle',      // idle | connecting | ready | lost | sim
  name: '', proto: '', // 'ftms' | 'fec' | 'sim'
  power: 0, cadence: null, speed: null, hr: null, ts: 0,
  hrDev: null, hrBpm: null, hrTs: 0, hrName: '',
  lastGrade: 0, error: '',
  mode: 'sim', target: null,         // sim = helling volgen, erg = vast vermogen
  caps: null, battery: null, hrBattery: null, simCad: null
};
let device = null, cp = null, fecTx = null, userClosed = false, retries = 0, simTimer = null, simPower = 150;

/* Bluefy geeft enkel het getal 2 terug, zowel als je de lijst zelf sluit als wanneer hij ze weigert.
 * Bleef de lijst even open, dan heb jij ze gesloten: behandel dat als "geannuleerd". */
function pickerErr(e, t0) {
  if (String(e) === '2' && performance.now() - t0 > 1500) {
    const x = new Error('Keuzelijst gesloten'); x.name = 'NotFoundError'; return x;
  }
  return e;
}
/* verbindingslog: elke stap met tijd, zodat je ziet waar het misloopt */
const LOG = [];
let logT0 = 0;
function log(msg) {
  const t = logT0 ? ((performance.now() - logT0) / 1000).toFixed(1) + ' s' : '';
  LOG.push((t ? t.padStart(6) + '  ' : '') + msg);
  if (LOG.length > 80) LOG.shift();
  RR.emit('btlog', LOG);
}
const errTxt = e => (e && (e.name && e.name !== 'Error' ? e.name + ': ' : '') + (e.message || '')) || String(e);
/* voer een stap uit; bij een fout zegt de melding welke stap het was */
async function step(name, fn) {
  log(name + '…');
  try { const r = await fn(); log(name + ': ok'); return r; }
  catch (e) { log(name + ': MISLUKT – ' + errTxt(e)); const x = new Error(name + ' mislukt: ' + (e && e.message || e)); x.name = e && e.name || 'Error'; throw x; }
}
const status = (s, err) => { st.status = s; st.error = err || ''; RR.emit('trainer', st); };
const data = r => {
  if (r.power != null) st.power = r.power;
  if (r.cadence != null) st.cadence = r.cadence;
  if (r.speed != null) st.speed = r.speed;
  if (r.hr != null && r.hr > 0) st.hr = r.hr;
  st.ts = performance.now();
  RR.emit('data', st);
};

/* Bluetooth staat maar één opdracht tegelijk toe: alles in een wachtrij */
let queue = Promise.resolve();
const write = (ch, bytes, withResp = true) => (queue = queue.then(() => {
  if (withResp && ch.writeValueWithResponse) return ch.writeValueWithResponse(bytes);
  if (!withResp && ch.writeValueWithoutResponse) return ch.writeValueWithoutResponse(bytes);
  return ch.writeValue(bytes);
}).catch(e => { console.warn('Schrijven naar trainer mislukt', e); log('Schrijven mislukt: ' + errTxt(e)); }));

/* ---------- FTMS ---------- */
function parseIndoorBike(dv) {
  try {
    const f = dv.getUint16(0, true); let o = 2; const r = {};
    if (!(f & 1)) { r.speed = dv.getUint16(o, true) / 100; o += 2; } // km/u
    if (f & 2) o += 2;
    if (f & 4) { r.cadence = dv.getUint16(o, true) / 2; o += 2; }
    if (f & 8) o += 2;
    if (f & 16) o += 3;
    if (f & 32) o += 2;
    if (f & 64) { r.power = dv.getInt16(o, true); o += 2; }
    if (f & 128) o += 2;
    if (f & 256) o += 5;
    if (f & 512) { r.hr = dv.getUint8(o); o += 1; }
    data(r);
  } catch (e) { /* onvolledig pakket: negeren */ }
}
async function setupFTMS(gatt) {
  const s = await step('FTMS-dienst openen', () => gatt.getPrimaryService(FTMS));
  try {                                     // wat kan deze trainer? (Fitness Machine Feature)
    const f = await (await s.getCharacteristic(FTMS_FEAT)).readValue();
    const t = f.getUint32(4, true);
    st.caps = {erg: !!(t & 8), sim: !!(t & 8192), res: !!(t & 4)};
    log('FTMS-mogelijkheden: ' + JSON.stringify(st.caps));
  } catch (e) { st.caps = {erg: true, sim: true, res: false}; log('FTMS-mogelijkheden niet leesbaar (' + errTxt(e) + '), ga verder'); }
  const ibd = await step('FTMS-gegevenskanaal', () => s.getCharacteristic(FTMS_DATA));
  cp = await step('FTMS-bedieningskanaal', () => s.getCharacteristic(FTMS_CP));
  await step('FTMS-bediening: meldingen aanzetten', () => cp.startNotifications()); // verplicht vóór we opdrachten sturen
  cp.addEventListener('characteristicvaluechanged', e => {
    const v = e.target.value;
    if (v.getUint8(0) === 0x80 && v.byteLength >= 3 && v.getUint8(2) !== 1)
      log('Trainer weigerde opdracht 0x' + v.getUint8(1).toString(16) + ', resultaat ' + v.getUint8(2));
  });
  try { const sc = await s.getCharacteristic(FTMS_STATUS); await sc.startNotifications(); } catch (e) {}
  ibd.addEventListener('characteristicvaluechanged', e => parseIndoorBike(e.target.value));
  await step('FTMS-gegevens: meldingen aanzetten', () => ibd.startNotifications());
  await write(cp, new Uint8Array([0x00]));  // Request Control
  await write(cp, new Uint8Array([0x07]));  // Start / Resume
  st.proto = 'ftms';
}
function gradeFTMS(g) {
  const b = new DataView(new ArrayBuffer(7));
  b.setUint8(0, 0x11);                                  // Set Indoor Bike Simulation Parameters
  b.setInt16(1, 0, true);                               // wind 0 m/s
  b.setInt16(3, Math.round(g * 100), true);             // helling, 0,01%
  b.setUint8(5, Math.round(CRR() * 10000));             // rolweerstand, 0,0001
  b.setUint8(6, Math.min(255, Math.round(0.5 * RHO * CDA() * 100))); // windweerstandscoëfficiënt, 0,01 kg/m
  return write(cp, b.buffer);
}
function powerFTMS(w) {
  const b = new DataView(new ArrayBuffer(3));
  b.setUint8(0, 0x05);                                  // Set Target Power
  b.setInt16(1, Math.round(w), true);                   // watt
  return write(cp, b.buffer);
}

/* ---------- Tacx FE-C over Bluetooth ---------- */
const ant = page => {
  const m = [0xA4, 9, 0x4F, 5, ...page]; // sync, lengte, acknowledged data, kanaal 5
  let c = 0; for (const x of m) c ^= x;
  return new Uint8Array([...m, c]);
};
function parseANT(dv) {
  try {
    if (dv.byteLength < 12 || dv.getUint8(0) !== 0xA4) return;
    const p = 4, page = dv.getUint8(p);
    if (page === 0x10) {                         // algemene FE-data
      const sp = dv.getUint16(p + 4, true), hr = dv.getUint8(p + 6);
      data({speed: sp * 0.0036, hr: hr !== 0xFF ? hr : null});
    } else if (page === 0x19) {                  // trainerdata
      const cad = dv.getUint8(p + 2);
      const pw = dv.getUint8(p + 5) | ((dv.getUint8(p + 6) & 0x0F) << 8);
      data({cadence: cad !== 0xFF ? cad : null, power: pw !== 0xFFF ? pw : null});
    }
  } catch (e) {}
}
async function setupFEC(gatt) {
  const s = await step('Tacx FE-C-dienst openen', () => gatt.getPrimaryService(FEC));
  const rx = await step('FE-C-ontvangstkanaal', () => s.getCharacteristic(FEC_RX));
  fecTx = await step('FE-C-zendkanaal', () => s.getCharacteristic(FEC_TX));
  rx.addEventListener('characteristicvaluechanged', e => parseANT(e.target.value));
  await step('FE-C: meldingen aanzetten', () => rx.startNotifications());
  st.proto = 'fec';
  st.caps = {erg: true, sim: true, res: true};
  sendUserFEC();
}
function sendUserFEC() {
  if (st.proto !== 'fec' || !fecTx) return;
  const uw = Math.round((RR.settings.rider || 75) * 100), bw = Math.round((RR.settings.bike || 9) / 0.05);
  // pagina 55: gewicht renner (0,01 kg), fietsgewicht (0,05 kg, 12 bit), wieldiameter 0,70 m
  write(fecTx, ant([0x37, uw & 0xFF, uw >> 8, 0xFF, ((bw & 0x0F) << 4) | 0x0F, (bw >> 4) & 0xFF, 70, 0x00]), false);
}
function gradeFEC(g) {
  const v = Math.round((g + 200) * 100);           // pagina 51: helling met offset 200%, 0,01%
  return write(fecTx, ant([0x33, 0xFF, 0xFF, 0xFF, 0xFF, v & 0xFF, v >> 8, Math.min(255, Math.round(CRR() / 0.00005))]), false);
}
function powerFEC(w) {
  const v = Math.round(w * 4);                       // pagina 49: doelvermogen, 0,25 W
  return write(fecTx, ant([0x31, 0xFF, 0xFF, 0xFF, 0xFF, 0xFF, v & 0xFF, (v >> 8) & 0xFF]), false);
}
async function readBattery(gatt, key) {
  try {
    const v = await (await (await gatt.getPrimaryService(BAT)).getCharacteristic(BAT_LVL)).readValue();
    st[key] = v.getUint8(0);
  } catch (e) { st[key] = null; }
}

/* ---------- verbinden ---------- */
async function gattConnect() {
  // iOS laat de eerste poging soms mislukken: één keer opnieuw proberen
  try { return await step('Verbinden met ' + st.name, () => device.gatt.connect()); }
  catch (e) {
    await new Promise(r => setTimeout(r, 800));
    return step('Verbinden met ' + st.name + ' (2e poging)', () => device.gatt.connect());
  }
}
async function setup() {
  status('connecting');
  const gatt = await gattConnect();
  try {
    const sv = await gatt.getPrimaryServices();
    log('Diensten: ' + sv.map(x => { const u = x.uuid; return u === FTMS ? 'FTMS' : u === FEC ? 'Tacx FE-C' : u === BAT ? 'batterij' : u === HRS ? 'hartslag' : u.slice(0, 8); }).join(', '));
  } catch (e) { log('Lijst met diensten niet beschikbaar (' + errTxt(e) + ')'); }
  const pref = RR.settings.proto || 'auto';
  log('Protocol: ' + pref);
  let err = null;
  if (pref !== 'fec') {
    try { await setupFTMS(gatt); } catch (e) { err = e; cp = null; st.proto = ''; }
  }
  if (!st.proto || (pref === 'fec')) {
    if (pref === 'ftms') throw err || new Error('FTMS niet gevonden');
    try { await setupFEC(gatt); }
    catch (e) { throw new Error('Deze trainer reageert niet op FTMS of Tacx FE-C (' + ((err && err.message) || e.message) + '). Bekijk het verbindingslog hieronder.'); }
  }
  retries = 0;
  log('Verbonden via ' + (st.proto === 'ftms' ? 'FTMS' : 'Tacx FE-C'));
  readBattery(gatt, 'battery');
  status('ready');
  reapply();
}
/* na (her)verbinden: laatste opdracht opnieuw sturen */
function reapply() {
  if (st.mode === 'erg' && st.target != null) setPower(st.target);
  else if (st.lastGrade) setGrade(st.lastGrade);
}

async function connect(opts = {}) {
  if (!navigator.bluetooth) throw new Error('Deze browser kan geen Bluetooth-toestellen verbinden. Gebruik Bluefy op iPhone/iPad, of Chrome op Android of een computer.');
  LOG.length = 0; logT0 = performance.now();
  log((navigator.userAgent.match(/Bluefy[^ ]*|CriOS[^ ]*|Chrome\/[\d]+|Version\/[\d.]+ Mobile|Firefox\/[\d]+/) || ['browser'])[0] + (opts.all ? ' · alle toestellen' : ''));
  // de keuzelijst moet meteen openen (zonder eerst iets anders af te wachten), anders weigeren sommige browsers
  const req = navigator.bluetooth.requestDevice(opts.all ? {acceptAllDevices: true, optionalServices: [FTMS, FEC, HRS, BAT]} : {
    filters: [
      {services: [FTMS]}, {services: [FEC]},
      {namePrefix: 'Tacx'}, {namePrefix: 'TACX'}, {namePrefix: 'KICKR'}, {namePrefix: 'Wahoo'},
      {namePrefix: 'Elite'}, {namePrefix: 'DIRETO'}, {namePrefix: 'Direto'}, {namePrefix: 'SUITO'}, {namePrefix: 'Suito'},
      {namePrefix: 'JUSTO'}, {namePrefix: 'ZUMO'}, {namePrefix: 'NEO'}
    ],
    optionalServices: [FTMS, FEC, HRS, BAT]
  });
  log('Keuzelijst geopend');
  const tReq = performance.now();
  let dev;
  try { dev = await req; }
  catch (e) { log('Keuzelijst: ' + errTxt(e)); throw pickerErr(e, tReq); }
  log('Gekozen: ' + (dev.name || '(geen naam)'));
  await disconnect();
  userClosed = false;
  device = dev;
  st.name = device.name || 'Trainer';
  st.proto = '';

  dev.addEventListener('gattserverdisconnected', () => { if (dev === device) onLost(); });
  try { await setup(); }
  catch (e) { status('idle', e.message || String(e)); throw e; }
}

function onLost() {
  st.power = 0; st.cadence = null;
  if (userClosed || !device) { status('idle'); return; }
  status('lost');
  if (retries++ < 8) setTimeout(async () => {
    if (userClosed || !device || device.gatt.connected) return;
    try { st.proto = ''; await setup(); } catch (e) { onLost(); }
  }, Math.min(1000 * retries, 5000));
  else status('idle', 'Verbinding met de trainer verloren.');
}

async function disconnect() {
  userClosed = true;
  stopSim();
  if (device && device.gatt.connected) {
    try { if (st.proto === 'ftms' && cp) await gradeFTMS(0); } catch (e) {}
    device.gatt.disconnect();
  }
  device = null; cp = null; fecTx = null;
  st.proto = ''; st.name = ''; st.power = 0; st.cadence = null; st.speed = null; st.caps = null; st.battery = null;
  status('idle');
}

/* Twee manieren om de trainer te sturen, nooit tegelijk:
 *  setGrade(g)  – simulatie: de trainer voelt de helling (routes, vrij rijden op helling)
 *  setPower(w)  – ERG: de trainer houdt een vast vermogen vast, wat je cadans ook is (workouts)
 * De laatste opdracht bepaalt de modus. */
function setGrade(g) {
  st.lastGrade = g; st.mode = 'sim'; st.target = null;
  if (st.status !== 'ready') return;
  if (st.proto === 'ftms' && cp) gradeFTMS(g);
  else if (st.proto === 'fec' && fecTx) gradeFEC(g);
}
function setPower(w) {
  w = Math.max(0, Math.min(2000, Math.round(w)));
  st.mode = 'erg'; st.target = w;
  if (st.proto === 'sim') { simPower = w; return; }
  if (st.status !== 'ready') return;
  if (st.proto === 'ftms' && cp) powerFTMS(w);
  else if (st.proto === 'fec' && fecTx) powerFEC(w);
}

/* ---------- simulator ---------- */
function startSim() {
  disconnect().then(() => {
    userClosed = false;
    st.name = 'Simulator'; st.proto = 'sim'; st.caps = {erg: true, sim: true, res: false};
    /* simulator: een "renner" die netjes het doel volgt (ERG) of het ingestelde vermogen trapt */
    const tickSim = () => {
      const base = st.mode === 'erg' && st.target != null ? st.target : simPower;
      const cad = st.simCad || 88;
      data({power: base > 0 ? Math.max(0, Math.round(base + (Math.random() - .5) * 8)) : 0, cadence: base > 0 ? Math.round(cad + (Math.random() - .5) * 4) : 0});
    };
    simTimer = setInterval(tickSim, 1000);
    tickSim();
    status('ready');
  });
}
function stopSim() { if (simTimer) clearInterval(simTimer); simTimer = null; }

/* ---------- hartslagband ---------- */
async function connectHR() {
  if (!navigator.bluetooth) throw new Error('Geen Bluetooth in deze browser.');
  const tReq = performance.now();
  let dev;
  try { dev = await navigator.bluetooth.requestDevice({filters: [{services: [HRS]}], optionalServices: [BAT]}); }
  catch (e) { throw pickerErr(e, tReq); }
  st.hrDev = dev; st.hrName = dev.name || 'Hartslagband';
  const go = async () => {
    const s = await (await dev.gatt.connect()).getPrimaryService(HRS);
    const c = await s.getCharacteristic(HRM);
    c.addEventListener('characteristicvaluechanged', e => {
      const v = e.target.value, f = v.getUint8(0);
      st.hrBpm = f & 1 ? v.getUint16(1, true) : v.getUint8(1);
      st.hrTs = performance.now();
      RR.emit('data', st);
    });
    await c.startNotifications();
    readBattery(dev.gatt, 'hrBattery');
    RR.emit('trainer', st);
  };
  dev.addEventListener('gattserverdisconnected', () => {
    st.hrBpm = null; RR.emit('trainer', st);
    if (st.hrDev === dev) setTimeout(() => go().catch(() => {}), 2000);
  });
  await go();
}
function disconnectHR() {
  const d = st.hrDev; st.hrDev = null; st.hrBpm = null; st.hrName = '';
  if (d && d.gatt.connected) d.gatt.disconnect();
  RR.emit('trainer', st);
}

RR.trainer = {
  st, log: LOG, connect, disconnect, setGrade, setPower,
  /* tijdelijke rolweerstand (wegdek); 0 = die uit de instellingen. Opnieuw sturen in simulatiemodus. */
  setCrr: v => { v = +v || 0; if (v === (st.crr || 0)) return; st.crr = v; if (st.mode === 'sim' && st.lastGrade != null) setGrade(st.lastGrade); }, startSim, connectHR, disconnectHR, sendUser: sendUserFEC,
  connected: () => st.status === 'ready' || st.status === 'lost',
  isSim: () => st.proto === 'sim',
  setSimPower: w => { simPower = Math.max(0, Math.min(1500, w)); if (st.proto === 'sim' && st.mode !== 'erg') data({power: simPower, cadence: simPower > 0 ? 88 : 0}); },
  setSimCadence: c => { st.simCad = c; },
  simPower: () => simPower,
  /* actueel vermogen; 0 als er al 3 s niets binnenkwam */
  power: () => (performance.now() - st.ts < 3000 ? st.power : 0),
  cadence: () => (performance.now() - st.ts < 3000 ? st.cadence : null),
  hr: () => (st.hrBpm && performance.now() - st.hrTs < 5000 ? st.hrBpm : (performance.now() - st.ts < 3000 ? st.hr : null))
};
})();
