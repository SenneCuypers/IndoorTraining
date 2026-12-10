/* Rollenroutes – workout-engine: structuur, ingebouwde workouts, .zwo-import/export
 *
 * Een workout = {id, name, cat, desc, steps: [...]}
 * Een stap    = {t: type, d: seconden, p: doel, p2: einddoel (ramps), u: 'ftp'|'w', cad: [min,max]|null,
 *                g: helling % (type 'grade'), name, note}
 * Herhaling   = {t: 'repeat', n: aantal, steps: [...]}  (één niveau diep)
 * p is een fractie van je FTP (u = 'ftp', standaard) of een vast aantal watt (u = 'w').
 *
 * Bediening van de trainer per type:
 *   warmup / steady / recovery / ramp / cooldown -> ERG (vast vermogen)
 *   grade -> simulatie met die helling        free -> simulatie, vlak (0%) */
(() => {
const RR = window.RR;

const TYPES = {
  warmup:   {l: 'Opwarmen',   ramp: true,  erg: true},
  steady:   {l: 'Constant',   ramp: false, erg: true},
  recovery: {l: 'Herstel',    ramp: false, erg: true},
  ramp:     {l: 'Oplopend',   ramp: true,  erg: true},
  cooldown: {l: 'Afkoelen',   ramp: true,  erg: true},
  grade:    {l: 'Helling',    ramp: false, erg: false},
  free:     {l: 'Vrij',       ramp: false, erg: false},
  repeat:   {l: 'Herhaling'}
};
const CATS = {endurance: 'Duur', recovery: 'Herstel', sweetspot: 'Sweet spot', threshold: 'Drempel', vo2: 'VO2max', cadence: 'Cadans', custom: 'Eigen'};

/* afgevlakte lijst van segmenten met begintijd */
function flat(w) {
  const out = [];
  let t = 0;
  const push = (s, rep, path) => {
    const d = Math.max(1, Math.round(+s.d || 0));
    out.push({s, path, t0: t, d, type: s.t, rep, p: s.p, p2: s.p2 != null ? s.p2 : s.p, u: s.u || 'ftp', cad: s.cad || null, g: s.g || 0, name: s.name || TYPES[s.t].l, note: s.note || ''});
    t += d;
  };
  (w.steps || []).forEach((s, i) => {
    if (s.t === 'repeat') {
      const n = Math.max(1, Math.min(50, s.n | 0));
      for (let k = 0; k < n; k++) (s.steps || []).forEach((c, j) => push(c, {k: k + 1, n}, [i, j]));
    } else push(s, null, [i]);
  });
  out.forEach((x, i) => { x.i = i; });
  return out;
}
const duration = w => { const f = flat(w); return f.length ? f[f.length - 1].t0 + f[f.length - 1].d : 0; };
/* doel in watt voor een segment op tijd 'into' seconden */
function watts(seg, into, ftp, scale = 1) {
  if (!TYPES[seg.type] || !TYPES[seg.type].erg) return null;
  const f = TYPES[seg.type].ramp ? seg.p + (seg.p2 - seg.p) * Math.min(1, Math.max(0, into / seg.d)) : seg.p;
  return (seg.u === 'w' ? f : f * ftp) * scale;
}
function at(fl, t) {
  let lo = 0, hi = fl.length - 1;
  while (lo < hi) { const m = (lo + hi + 1) >> 1; if (fl[m].t0 <= t) lo = m; else hi = m - 1; }
  return fl[lo];
}
/* gemiddeld vermogen (fractie FTP) over de ERG-segmenten */
function avg(w, ftp) {
  let s = 0, n = 0;
  for (const x of flat(w)) {
    const v = watts(x, x.d / 2, ftp);
    if (v != null) { s += v / ftp * x.d; n += x.d; }
  }
  return n ? s / n : 0;
}

/* ---------- ingebouwde workouts ---------- */
const S = (t, min, p, extra) => Object.assign({t, d: Math.round(min * 60), p}, extra || {});
const R = (n, steps) => ({t: 'repeat', n, steps});
const BUILTIN = [
  {id: 'b-duur60', cat: 'endurance', name: 'Duurrit 60', desc: 'Een uur rustig rijden in zone 2. De basis van elke conditie.',
    steps: [S('warmup', 10, .5, {p2: .68}), S('steady', 45, .68, {cad: [85, 95]}), S('cooldown', 5, .6, {p2: .45})]},
  {id: 'b-duur90', cat: 'endurance', name: 'Lange duur 90', desc: 'Anderhalf uur duur met korte tempoblokken om scherp te blijven.',
    steps: [S('warmup', 10, .5, {p2: .7}), R(3, [S('steady', 20, .7), S('steady', 5, .82, {name: 'Tempo'})]), S('cooldown', 5, .6, {p2: .45})]},
  {id: 'b-los30', cat: 'recovery', name: 'Losrijden 30', desc: 'Herstelrit: licht vermogen, hoge cadans, benen losmaken.',
    steps: [S('steady', 30, .5, {cad: [90, 100], name: 'Los'})]},
  {id: 'b-ss3x12', cat: 'sweetspot', name: 'Sweet spot 3×12', desc: 'Drie blokken net onder je drempel: veel effect voor weinig vermoeidheid.',
    steps: [S('warmup', 10, .5, {p2: .75}), R(3, [S('steady', 12, .9, {name: 'Sweet spot'}), S('recovery', 4, .55)]), S('cooldown', 8, .6, {p2: .45})]},
  {id: 'b-ss2x20', cat: 'sweetspot', name: 'Sweet spot 2×20', desc: 'Twee lange blokken op 88–92% van je FTP.',
    steps: [S('warmup', 12, .5, {p2: .78}), R(2, [S('steady', 20, .9, {name: 'Sweet spot'}), S('recovery', 5, .55)]), S('cooldown', 8, .6, {p2: .45})]},
  {id: 'b-dr2x20', cat: 'threshold', name: 'Drempel 2×20', desc: 'De klassieker: twee keer twintig minuten op je drempel.',
    steps: [S('warmup', 15, .5, {p2: .8}), R(2, [S('steady', 20, .97, {name: 'Drempel'}), S('recovery', 5, .55)]), S('cooldown', 10, .6, {p2: .45})]},
  {id: 'b-ou', cat: 'threshold', name: 'Over-unders', desc: 'Afwisselend net onder en net boven je drempel. Leert je melkzuur verwerken.',
    steps: [S('warmup', 12, .5, {p2: .8}), R(3, [S('steady', 2, .95, {name: 'Onder'}), S('steady', 1, 1.08, {name: 'Boven'}), S('steady', 2, .95, {name: 'Onder'}), S('steady', 1, 1.08, {name: 'Boven'}), S('recovery', 4, .55)]), S('cooldown', 8, .6, {p2: .45})]},
  {id: 'b-vo5x4', cat: 'vo2', name: 'VO2max 5×4', desc: 'Vijf harde blokken van vier minuten. Zwaar, maar dé manier om je plafond te verhogen.',
    steps: [S('warmup', 12, .5, {p2: .8}), R(5, [S('steady', 4, 1.15, {name: 'VO2max', cad: [95, 105]}), S('recovery', 4, .5)]), S('cooldown', 8, .6, {p2: .45})]},
  {id: 'b-3030', cat: 'vo2', name: '30/30', desc: 'Twee reeksen van tien keer 30 seconden hard en 30 seconden rustig.',
    steps: [S('warmup', 12, .5, {p2: .8}), R(10, [S('steady', .5, 1.3, {name: 'Hard'}), S('recovery', .5, .5)]), S('recovery', 6, .5), R(10, [S('steady', .5, 1.3, {name: 'Hard'}), S('recovery', .5, .5)]), S('cooldown', 8, .6, {p2: .45})]},
  {id: 'b-cadladder', cat: 'cadence', name: 'Cadansladder', desc: 'Zelfde vermogen, steeds hogere cadans. Traint een soepele pedaalslag.',
    steps: [S('warmup', 8, .5, {p2: .65}), R(2, [S('steady', 3, .68, {cad: [80, 85], name: '80–85 rpm'}), S('steady', 3, .68, {cad: [90, 95], name: '90–95 rpm'}), S('steady', 3, .68, {cad: [100, 105], name: '100–105 rpm'}), S('steady', 2, .68, {cad: [110, 120], name: '110+ rpm'}), S('recovery', 3, .5)]), S('cooldown', 5, .55, {p2: .45})]},
  {id: 'b-kracht', cat: 'cadence', name: 'Kracht op lage cadans', desc: 'Vijf blokken tempo met een lage cadans (55–65 rpm), zoals een lange klim.',
    steps: [S('warmup', 10, .5, {p2: .7}), R(5, [S('steady', 5, .85, {cad: [55, 65], name: 'Lage cadans'}), S('recovery', 3, .55, {cad: [90, 100]})]), S('cooldown', 6, .55, {p2: .45})]},
  {id: 'b-muur', cat: 'threshold', name: 'Hellingrepetities', desc: 'Vier keer drie minuten op 8% helling: jij bepaalt het tempo, de trainer de weerstand.',
    steps: [S('warmup', 10, .5, {p2: .7}), R(4, [{t: 'grade', d: 180, g: 8, name: 'Klim 8%'}, {t: 'grade', d: 180, g: 0, name: 'Herstel vlak'}]), S('cooldown', 6, .55, {p2: .45})]}
];
BUILTIN.forEach(w => { w.builtin = true; });

/* ---------- .zwo (Zwift-formaat, gebruikt door veel workoutsites) ---------- */
function fromZWO(text, fname) {
  const doc = new DOMParser().parseFromString(text, 'application/xml');
  if (doc.querySelector('parsererror')) throw new Error('geen geldig .zwo-bestand');
  const root = doc.getElementsByTagName('workout')[0];
  if (!root) throw new Error('geen <workout> gevonden');
  const num = (el, a, def) => { const v = parseFloat(el.getAttribute(a)); return isFinite(v) ? v : def; };
  const cadOf = (el, a = 'Cadence') => { const c = num(el, a, 0); return c > 0 ? [Math.round(c - 3), Math.round(c + 3)] : null; };
  const steps = [];
  for (const el of root.children) {
    const tag = el.tagName.toLowerCase(), d = num(el, 'Duration', 60);
    if (tag === 'warmup' || tag === 'cooldown' || tag === 'ramp') {
      steps.push({t: tag === 'ramp' ? 'ramp' : tag, d, p: num(el, 'PowerLow', .5), p2: num(el, 'PowerHigh', .7), cad: cadOf(el)});
    } else if (tag === 'steadystate') {
      const p = num(el, 'Power', num(el, 'PowerLow', .6));
      steps.push({t: p < .6 ? 'recovery' : 'steady', d, p, cad: cadOf(el)});
    } else if (tag === 'intervalst') {
      steps.push({t: 'repeat', n: num(el, 'Repeat', 1) | 0, steps: [
        {t: 'steady', d: num(el, 'OnDuration', 60), p: num(el, 'OnPower', 1), cad: cadOf(el)},
        {t: 'recovery', d: num(el, 'OffDuration', 60), p: num(el, 'OffPower', .5), cad: cadOf(el, 'CadenceResting')}]});
    } else if (tag === 'freeride' || tag === 'maxeffort') {
      steps.push({t: 'free', d, name: tag === 'maxeffort' ? 'Alles geven' : 'Vrij'});
    }
  }
  if (!steps.length) throw new Error('geen intervallen gevonden');
  const nm = doc.getElementsByTagName('name')[0], ds = doc.getElementsByTagName('description')[0];
  return {id: RR.uid(), cat: 'custom', name: (nm && nm.textContent.trim()) || String(fname || 'Workout').replace(/\.zwo$/i, ''), desc: ds ? ds.textContent.trim().slice(0, 300) : '', steps};
}
function toZWO(w) {
  const ftp = (RR.settings && RR.settings.ftp) || 250;
  const pf = (s, k) => ((s.u === 'w' ? (s[k] != null ? s[k] : s.p) / ftp : (s[k] != null ? s[k] : s.p)) || 0).toFixed(3);
  const cad = s => s.cad ? ` Cadence="${Math.round((s.cad[0] + s.cad[1]) / 2)}"` : '';
  const one = s => {
    const d = Math.round(s.d);
    if (s.t === 'warmup') return `<Warmup Duration="${d}" PowerLow="${pf(s, 'p')}" PowerHigh="${pf(s, 'p2')}"${cad(s)}/>`;
    if (s.t === 'cooldown') return `<Cooldown Duration="${d}" PowerLow="${pf(s, 'p')}" PowerHigh="${pf(s, 'p2')}"${cad(s)}/>`;
    if (s.t === 'ramp') return `<Ramp Duration="${d}" PowerLow="${pf(s, 'p')}" PowerHigh="${pf(s, 'p2')}"${cad(s)}/>`;
    if (s.t === 'free' || s.t === 'grade') return `<FreeRide Duration="${d}"/>`;
    return `<SteadyState Duration="${d}" Power="${pf(s, 'p')}"${cad(s)}/>`;
  };
  const body = w.steps.map(s => {
    if (s.t !== 'repeat') return '    ' + one(s);
    const c = s.steps || [];
    if (c.length === 2 && TYPES[c[0].t].erg && !TYPES[c[0].t].ramp && TYPES[c[1].t].erg && !TYPES[c[1].t].ramp)
      return `    <IntervalsT Repeat="${s.n}" OnDuration="${Math.round(c[0].d)}" OffDuration="${Math.round(c[1].d)}" OnPower="${pf(c[0], 'p')}" OffPower="${pf(c[1], 'p')}"${c[0].cad ? ` Cadence="${Math.round((c[0].cad[0] + c[0].cad[1]) / 2)}"` : ''}${c[1].cad ? ` CadenceResting="${Math.round((c[1].cad[0] + c[1].cad[1]) / 2)}"` : ''}/>`;
    const out = [];
    for (let k = 0; k < s.n; k++) c.forEach(x => out.push('    ' + one(x)));
    return out.join('\n');
  }).join('\n');
  return `<workout_file>
  <author>Rollenroutes</author>
  <name>${RR.esc(w.name)}</name>
  <description>${RR.esc(w.desc || '')}</description>
  <sportType>bike</sportType>
  <workout>
${body}
  </workout>
</workout_file>
`;
}
/* eigen JSON-formaat controleren */
function fromJSON(text) {
  const j = JSON.parse(text);
  const list = Array.isArray(j) ? j : [j];
  return list.filter(w => w && Array.isArray(w.steps) && w.steps.length).map(w => ({
    id: RR.uid(), cat: CATS[w.cat] ? w.cat : 'custom', name: String(w.name || 'Workout').slice(0, 80), desc: String(w.desc || '').slice(0, 300),
    steps: clean(w.steps)
  }));
}
function clean(steps, depth = 0) {
  return steps.filter(s => s && TYPES[s.t] && (s.t !== 'repeat' || depth === 0)).map(s => s.t === 'repeat'
    ? {t: 'repeat', n: Math.max(1, Math.min(50, s.n | 0)), steps: clean(s.steps || [], 1)}
    : Object.assign({t: s.t, d: Math.max(5, Math.min(14400, +s.d || 60))},
      s.p != null ? {p: +s.p} : {}, s.p2 != null ? {p2: +s.p2} : {}, s.u === 'w' ? {u: 'w'} : {},
      Array.isArray(s.cad) ? {cad: [+s.cad[0], +s.cad[1]]} : {}, s.g != null ? {g: +s.g} : {},
      s.name ? {name: String(s.name).slice(0, 40)} : {}, s.note ? {note: String(s.note).slice(0, 200)} : {}));
}

/* SVG-profiel: blokken met hoogte = intensiteit, kleur = zone */
function svg(w, W, H, ftp) {
  const fl = flat(w), tot = Math.max(1, duration(w));
  let top = 1.3;
  for (const x of fl) { const a = watts(x, 0, ftp), b = watts(x, x.d, ftp); if (a != null) top = Math.max(top, a / ftp, b / ftp); }
  top *= 1.08;
  const y = f => (H - f / top * (H - 2)).toFixed(1);
  let out = '';
  for (const x of fl) {
    const x0 = x.t0 / tot * W, x1 = (x.t0 + x.d) / tot * W;
    const a = watts(x, 0, ftp), b = watts(x, x.d, ftp);
    if (a == null) {
      const hh = x.type === 'grade' ? Math.min(.95, .35 + (x.g || 0) / 20) : .3;
      out += `<rect x="${x0.toFixed(1)}" y="${y(hh * top * .8)}" width="${Math.max(.5, x1 - x0 - .4).toFixed(1)}" height="${(H - +y(hh * top * .8)).toFixed(1)}" fill="url(#wo-hatch)" />`;
      continue;
    }
    const fa = a / ftp, fb = b / ftp;
    out += `<path d="M${x0.toFixed(1)},${H}L${x0.toFixed(1)},${y(fa)}L${Math.max(x0 + .5, x1 - .4).toFixed(1)},${y(fb)}L${Math.max(x0 + .5, x1 - .4).toFixed(1)},${H}Z" fill="${RR.ZONES[RR.zoneIdx((fa + fb) / 2)].c}"/>`;
  }
  return out;
}

RR.W = {TYPES, CATS, BUILTIN, flat, duration, watts, at, avg, fromZWO, toZWO, fromJSON, clean, svg};
})();
