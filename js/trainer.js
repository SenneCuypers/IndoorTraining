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

const FTMS = 0x1826, FTMS_DATA = 0x2ad2, FTMS_CP = 0x2ad9, FTMS_STATUS = 0x2ada;
const FEC = '6e40fec1-b5a3-f393-e0a9-e50e24dcca9e';
const FEC_RX = '6e40fec2-b5a3-f393-e0a9-e50e24dcca9e'; // trainer -> app
const FEC_TX = '6e40fec3-b5a3-f393-e0a9-e50e24dcca9e'; // app -> trainer
const HRS = 0x180d, HRM = 0x2a37;

const CRR = 0.004, CDA = 0.32, RHO = 1.225;

const st = {
  status: 'idle',      // idle | connecting | ready | lost | sim
  name: '', proto: '', // 'ftms' | 'fec' | 'sim'
  power: 0, cadence: null, speed: null, hr: null, ts: 0,
  hrDev: null, hrBpm: null, hrTs: 0, hrName: '',
  lastGrade: 0, error: ''
};
let device = null, cp = null, fecTx = null, userClosed = false, retries = 0, simTimer = null, simPower = 150;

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
}).catch(e => console.warn('Schrijven naar trainer mislukt', e)));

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
  const s = await gatt.getPrimaryService(FTMS);
  const ibd = await s.getCharacteristic(FTMS_DATA);
  cp = await s.getCharacteristic(FTMS_CP);
  await cp.startNotifications(); // verplicht vóór we opdrachten sturen
  cp.addEventListener('characteristicvaluechanged', e => {
    const v = e.target.value;
    if (v.getUint8(0) === 0x80 && v.byteLength >= 3 && v.getUint8(2) !== 1)
      console.warn('Trainer weigerde opdracht 0x' + v.getUint8(1).toString(16) + ', resultaat ' + v.getUint8(2));
  });
  try { const sc = await s.getCharacteristic(FTMS_STATUS); await sc.startNotifications(); } catch (e) {}
  ibd.addEventListener('characteristicvaluechanged', e => parseIndoorBike(e.target.value));
  await ibd.startNotifications();
  await write(cp, new Uint8Array([0x00]));  // Request Control
  await write(cp, new Uint8Array([0x07]));  // Start / Resume
  st.proto = 'ftms';
}
function gradeFTMS(g) {
  const b = new DataView(new ArrayBuffer(7));
  b.setUint8(0, 0x11);                                  // Set Indoor Bike Simulation Parameters
  b.setInt16(1, 0, true);                               // wind 0 m/s
  b.setInt16(3, Math.round(g * 100), true);             // helling, 0,01%
  b.setUint8(5, Math.round(CRR * 10000));               // rolweerstand, 0,0001
  b.setUint8(6, Math.round(0.5 * RHO * CDA * 100));     // windweerstandscoëfficiënt, 0,01 kg/m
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
  const s = await gatt.getPrimaryService(FEC);
  const rx = await s.getCharacteristic(FEC_RX);
  fecTx = await s.getCharacteristic(FEC_TX);
  rx.addEventListener('characteristicvaluechanged', e => parseANT(e.target.value));
  await rx.startNotifications();
  st.proto = 'fec';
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
  return write(fecTx, ant([0x33, 0xFF, 0xFF, 0xFF, 0xFF, v & 0xFF, v >> 8, Math.round(CRR / 0.00005)]), false);
}

/* ---------- verbinden ---------- */
async function setup() {
  status('connecting');
  const gatt = await device.gatt.connect();
  const pref = RR.settings.proto || 'auto';
  let err = null;
  if (pref !== 'fec') {
    try { await setupFTMS(gatt); } catch (e) { err = e; cp = null; }
  }
  if (!st.proto || (pref === 'fec')) {
    if (pref === 'ftms') throw err || new Error('FTMS niet gevonden');
    try { await setupFEC(gatt); } catch (e) { throw new Error('Deze trainer spreekt geen FTMS en geen Tacx FE-C. Update de firmware via de app van de fabrikant.'); }
  }
  retries = 0;
  status('ready');
  if (st.lastGrade) setGrade(st.lastGrade);
}

async function connect() {
  if (!navigator.bluetooth) throw new Error('Deze browser kan geen Bluetooth-toestellen verbinden. Gebruik Bluefy op iPhone/iPad, of Chrome op Android of een computer.');
  await disconnect();
  userClosed = false;
  device = await navigator.bluetooth.requestDevice({
    filters: [
      {services: [FTMS]}, {services: [FEC]},
      {namePrefix: 'Tacx'}, {namePrefix: 'KICKR'}, {namePrefix: 'Wahoo'},
      {namePrefix: 'Elite'}, {namePrefix: 'DIRETO'}, {namePrefix: 'Direto'}, {namePrefix: 'SUITO'}, {namePrefix: 'Suito'},
      {namePrefix: 'JUSTO'}, {namePrefix: 'ZUMO'}, {namePrefix: 'NEO'}
    ],
    optionalServices: [FTMS, FEC, HRS]
  });
  st.name = device.name || 'Trainer';
  st.proto = '';
  const dev = device;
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
  st.proto = ''; st.name = ''; st.power = 0; st.cadence = null; st.speed = null;
  status('idle');
}

function setGrade(g) {
  st.lastGrade = g;
  if (st.status !== 'ready') return;
  if (st.proto === 'ftms' && cp) gradeFTMS(g);
  else if (st.proto === 'fec' && fecTx) gradeFEC(g);
}

/* ---------- simulator ---------- */
function startSim() {
  disconnect().then(() => {
    userClosed = false;
    st.name = 'Simulator'; st.proto = 'sim';
    simTimer = setInterval(() => data({power: simPower, cadence: simPower > 0 ? 85 + Math.round(Math.random() * 4) : 0}), 1000);
    data({power: simPower, cadence: 85});
    status('ready');
  });
}
function stopSim() { if (simTimer) clearInterval(simTimer); simTimer = null; }

/* ---------- hartslagband ---------- */
async function connectHR() {
  if (!navigator.bluetooth) throw new Error('Geen Bluetooth in deze browser.');
  const dev = await navigator.bluetooth.requestDevice({filters: [{services: [HRS]}]});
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
  st, connect, disconnect, setGrade, startSim, connectHR, disconnectHR, sendUser: sendUserFEC,
  connected: () => st.status === 'ready' || st.status === 'lost',
  isSim: () => st.proto === 'sim',
  setSimPower: w => { simPower = Math.max(0, Math.min(1500, w)); if (st.proto === 'sim') data({power: simPower, cadence: simPower > 0 ? 88 : 0}); },
  simPower: () => simPower,
  /* actueel vermogen; 0 als er al 3 s niets binnenkwam */
  power: () => (performance.now() - st.ts < 3000 ? st.power : 0),
  cadence: () => (performance.now() - st.ts < 3000 ? st.cadence : null),
  hr: () => (st.hrBpm && performance.now() - st.hrTs < 5000 ? st.hrBpm : (performance.now() - st.ts < 3000 ? st.hr : null))
};
})();
