/* Rollenroutes – gesproken coach (spraak van de browser, geen internet nodig)
 *  RR.coach.say(tekst, dringend)  – uitspreken; dringend = wat nog bezig is afbreken
 *  RR.coach.unlock()              – iOS laat spraak pas toe na een tik: eenmalig stil "ontgrendelen"
 *  Spreekt alleen als zowel de geluidssignalen als de gesproken coach aan staan. */
(() => {
const RR = window.RR, S = () => RR.settings;
const syn = window.speechSynthesis, U = window.SpeechSynthesisUtterance;
let voice = null, unlocked = false, last = '', lastT = 0;

function pick() {
  if (!syn) return;
  const vs = syn.getVoices() || [];
  voice = vs.find(v => /^nl[-_]BE/i.test(v.lang)) || vs.find(v => /^nl/i.test(v.lang)) || null;
}
if (syn && U) { pick(); try { syn.addEventListener('voiceschanged', pick); } catch (e) { syn.onvoiceschanged = pick; } }

const on = () => !!(syn && U) && S().voice !== '0' && S().sound !== '0';

function unlock() {
  if (!syn || !U || unlocked) return;
  try { const u = new U(' '); u.volume = 0; syn.speak(u); unlocked = true; } catch (e) {}
}
// eerste tik op het scherm ontgrendelt de spraak (ook als een rit zonder tik verder gaat)
document.addEventListener('pointerdown', unlock, {once: true, capture: true});

function say(t, urgent) {
  if (!on() || !t) return;
  const now = Date.now();
  if (t === last && now - lastT < 5000) return;            // niet twee keer hetzelfde na elkaar
  last = t; lastT = now;
  try {
    if (urgent) syn.cancel();
    const u = new U(t);
    u.lang = voice ? voice.lang : 'nl-BE';
    if (voice) u.voice = voice;
    syn.speak(u);
  } catch (e) {}
}

/* uitspreekbare getallen */
const n1 = v => RR.n1(Math.round(v * 10) / 10);
function dur(s) {
  s = Math.max(0, Math.round(s));
  if (s < 60) return s + ' seconden';
  const h = Math.floor(s / 3600), m = Math.floor(s / 60) % 60, r = s % 60;
  if (h) return h + ' uur' + (m ? ' ' + m + (m === 1 ? ' minuut' : ' minuten') : '');
  if (!r) return m + (m === 1 ? ' minuut' : ' minuten');
  return m + (m === 1 ? ' minuut ' : ' minuten ') + r;
}
const dist = m => m < 1000 ? Math.max(50, Math.round(m / 50) * 50) + ' meter' : n1(m / 1000) + ' kilometer';
const pct = g => (g < 0 ? 'min ' : '') + n1(Math.abs(g)) + ' procent';

RR.coach = {say, unlock, on, stop: () => { try { if (syn) syn.cancel(); } catch (e) {} }, dur, dist, pct};
})();
