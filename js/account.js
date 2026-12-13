/* Velo – inloggen met Google (alleen via doorsturen: pop-ups werken niet in Bluefy)
 *
 * - De app stuurt je naar Google en Google stuurt je terug met een toegangssleutel (1 uur geldig) in het #-adres.
 * - Dit bestand draait vóór de rest van de app, zodat dat #-adres meteen weer opgeruimd is.
 * - Toegang: alleen je e-mailadres en de bestanden die deze app zelf in je Drive maakt (drive.file).
 * - Verloopt de sleutel, dan vernieuwen we bij het openen van de app automatisch (zonder te kiezen),
 *   nooit tijdens een rit.
 */
(() => {
const RR = window.RR;
const AKEY = 'velo.auth.v1';
const SCOPE = 'openid email https://www.googleapis.com/auth/drive.file';
const clientId = () => String((RR.config && RR.config.googleClientId) || '').trim();
const redirectUri = () => location.origin + location.pathname;

const load = () => { try { return JSON.parse(localStorage.getItem(AKEY)) || {}; } catch (e) { return {}; } };
let A = load();
const save = () => { try { localStorage.setItem(AKEY, JSON.stringify(A)); } catch (e) {} };

/* ---------- terug van Google: #access_token=… of #error=… ---------- */
(function handleReturn() {
  const h = location.hash;
  if (!/[#&](access_token|error)=/.test(h)) return;
  const p = new URLSearchParams(h.slice(1));
  const ret = A.ret || '';
  delete A.ret;
  if (p.get('state') !== A.state) {
    A.msg = 'Inloggen afgebroken: het antwoord van Google hoorde niet bij deze aanvraag.';
  } else if (p.get('error')) {
    const silent = A.silent;
    A.msg = silent ? '' : 'Inloggen mislukt (' + p.get('error') + ').';
    if (silent) A.needLogin = true;   // stil vernieuwen lukte niet: één keer zelf opnieuw inloggen
  } else {
    A.tok = p.get('access_token');
    A.exp = Date.now() + (+p.get('expires_in') || 3600) * 1000;
    A.needLogin = false; A.msg = ''; A.fresh = !A.silent;
  }
  delete A.state; delete A.silent;
  save();
  history.replaceState(null, '', redirectUri() + ret);
})();

function login(silent) {
  if (!clientId()) { RR.toast && RR.toast('Inloggen is nog niet ingesteld (geen Google client-ID).'); return; }
  A.state = Math.random().toString(36).slice(2) + Date.now().toString(36);
  A.ret = location.hash || '';
  A.silent = !!silent;
  if (silent) A.lastSilent = Date.now();
  save();
  const q = {client_id: clientId(), redirect_uri: redirectUri(), response_type: 'token', scope: SCOPE,
    include_granted_scopes: 'true', state: A.state, prompt: silent ? 'none' : 'select_account'};
  if (A.email) q.login_hint = A.email;
  location.href = 'https://accounts.google.com/o/oauth2/v2/auth?' + new URLSearchParams(q);
}

const valid = () => !!A.tok && A.exp > Date.now() + 60000;
RR.account = {
  get email() { return A.email || ''; },
  get signedIn() { return !!A.email || valid(); },   // ingelogd geweest op dit toestel (sleutel kan verlopen zijn)
  get ready() { return valid(); },                    // sleutel nu bruikbaar
  get needLogin() { return !!A.needLogin; },
  token: () => valid() ? A.tok : '',
  configured: () => !!clientId(),
  login: () => login(false),
  /* bij het openen van de app: verlopen sleutel stil vernieuwen (niet tijdens een rit, niet offline, niet in een lus) */
  renewIfNeeded() {
    if (!A.email || valid() || A.needLogin || !navigator.onLine || !clientId()) return false;
    if (RR.ride && RR.ride.active) return false;
    if (A.lastSilent && Date.now() - A.lastSilent < 3 * 60000) return false;
    login(true); return true;
  },
  /* sleutel geweigerd door Google (401): als verlopen beschouwen */
  expire() { A.exp = 0; save(); RR.emit('account'); },
  async whoami() {
    const t = RR.account.token(); if (!t) return '';
    const r = await fetch('https://www.googleapis.com/oauth2/v3/userinfo', {headers: {Authorization: 'Bearer ' + t}});
    if (r.status === 401) { RR.account.expire(); return ''; }
    if (!r.ok) throw new Error('HTTP ' + r.status);
    const u = await r.json();
    const prev = A.email;
    A.email = u.email || ''; A.name = u.given_name || u.name || ''; save();
    if (prev && prev !== A.email) RR.emit('accountswitch', {from: prev, to: A.email});
    return A.email;
  },
  async logout() {
    const t = A.tok;
    A = {}; save();
    if (t) { try { await fetch('https://oauth2.googleapis.com/revoke?token=' + encodeURIComponent(t), {method: 'POST', headers: {'Content-Type': 'application/x-www-form-urlencoded'}}); } catch (e) {} }
    RR.emit('account');
  },
  /* meldingen van het terugkeren (eenmalig tonen) */
  takeMessage() { const m = A.msg || ''; const fresh = !!A.fresh; A.msg = ''; A.fresh = false; save(); return {msg: m, fresh}; }
};
})();
