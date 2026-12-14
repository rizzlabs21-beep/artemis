'use strict';
/* Artemis — women's safety prototype.
   Woman's side: setup, Safe Mode, foreground voice-phrase SOS, manual SOS, SMS handoff, relay alert.
   Safety Cell side: demo-code access, dashboard fed by the relay server, acknowledgements back to her phone. */

// ---------------------------------------------------------------- utilities
const $ = (s, r = document) => r.querySelector(s);
const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const ALPHA = 'ABCDEFGHJKMNPQRSTUVWXYZ23456789';
function rcode(n) { const a = new Uint8Array(n); crypto.getRandomValues(a); return [...a].map((x) => ALPHA[x % ALPHA.length]).join(''); }
function rkey() { const a = new Uint8Array(24); crypto.getRandomValues(a); return btoa(String.fromCharCode(...a)).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, ''); }
const fmtTime = (t) => new Date(t).toLocaleString(undefined, { day: 'numeric', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit', second: '2-digit', timeZoneName: 'short' });
const fmtClock = (t) => new Date(t).toLocaleTimeString(undefined, { hour: '2-digit', minute: '2-digit', second: '2-digit' });
const fmtHM = (t) => new Date(t).toLocaleTimeString(undefined, { hour: 'numeric', minute: '2-digit' });
function ago(t) { const s = Math.max(0, Math.round((Date.now() - t) / 1000)); if (s < 60) return s + 's ago'; const m = Math.round(s / 60); if (m < 60) return m + ' min ago'; const h = Math.round(m / 60); if (h < 24) return h + ' h ago'; return Math.round(h / 24) + ' d ago'; }
function dur(ms) { const s = Math.floor(ms / 1000); const h = Math.floor(s / 3600), m = Math.floor((s % 3600) / 60), x = s % 60; return (h ? h + ':' + String(m).padStart(2, '0') : m) + ':' + String(x).padStart(2, '0'); }
const cleanPhone = (p) => String(p || '').replace(/[^\d+]/g, '');
const validPhone = (p) => cleanPhone(p).replace(/\D/g, '').length >= 6;
const mapsLink = (l) => `https://www.google.com/maps/search/?api=1&query=${l.lat.toFixed(6)},${l.lng.toFixed(6)}`;
const osmEmbed = (l) => { const d = 0.006; return `https://www.openstreetmap.org/export/embed.html?bbox=${l.lng - d},${l.lat - d},${l.lng + d},${l.lat + d}&layer=mapnik&marker=${l.lat},${l.lng}`; };
const isIOS = /iPad|iPhone|iPod/.test(navigator.userAgent) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
const inFrame = (() => { try { return window.top !== window; } catch { return true; } })();

// Inside the Android APK, native.js sets ARTEMIS_NATIVE and the UI is bundled in the app,
// so relay calls go to the configured relay server instead of the page's own origin.
const NATIVE = !!window.ARTEMIS_NATIVE;
const N = window.ArtemisNative || null;
// Where the live tracking page is hosted for trusted contacts (this Bash space, when it is public).
const SITE = 'https://3000-03hetosk9rtij59utgkxoi3r7.proxy.onbash.tv';
const DEFAULT_RELAY = 'Artemis cloud relay (encrypted, via ntfy.sh)';
// Default relay: end-to-end encrypted messages through the free ntfy.sh service (relay-cloud.js), so
// phones on different networks reach each other without our own server. A custom server URL can be set.
function apiBase() {
  const u = String(S.relayUrl || '').trim().replace(/\/+$/, '');
  return /^https:\/\//.test(u) && u !== SITE ? u : 'cloud';
}
async function api(method, path, body, headers = {}) {
  const base = apiBase();
  if (base === 'cloud') {
    try { const j = await CloudRelay.api(method, path, body, headers); R.relayOnline = true; return j; }
    catch (e) { if (e.network) R.relayOnline = false; throw e; }
  }
  let r;
  try {
    r = await fetch(base + path, { method, headers: { 'content-type': 'application/json', ...headers }, body: body ? JSON.stringify(body) : undefined, cache: 'no-store' });
  } catch (e) { const err = new Error('No connection to the Artemis relay'); err.network = true; throw err; }
  let j = {}; try { j = await r.json(); } catch {}
  if (!r.ok) { const e = new Error(j.error || 'Relay error ' + r.status); e.status = r.status; throw e; }
  R.relayOnline = true;
  return j;
}

// ---------------------------------------------------------------- icons
const ic = (p, w = 24) => `<svg viewBox="0 0 24 24" width="${w}" height="${w}" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">${p}</svg>`;
const I = {
  shield: ic('<path d="M12 3l8 3v6c0 4.5-3.4 8.3-8 9-4.6-.7-8-4.5-8-9V6l8-3z"/>'),
  shieldOn: ic('<path d="M12 3l8 3v6c0 4.5-3.4 8.3-8 9-4.6-.7-8-4.5-8-9V6l8-3z"/><path d="M8.5 12l2.5 2.5 4.5-5"/>'),
  mic: ic('<rect x="9" y="3" width="6" height="11" rx="3"/><path d="M5 11a7 7 0 0014 0M12 18v3"/>'),
  micOff: ic('<path d="M3 3l18 18M9 9v2a3 3 0 005 2.2M15 9.3V6a3 3 0 00-5.7-1.3M5 11a7 7 0 0011.5 5.3M19 11a7 7 0 01-.7 3M12 18v3"/>'),
  radio: ic('<circle cx="12" cy="12" r="2"/><path d="M16.2 7.8a6 6 0 010 8.4M7.8 16.2a6 6 0 010-8.4M19 5a10 10 0 010 14M5 19A10 10 0 015 5"/>'),
  home: ic('<path d="M3 11l9-7 9 7v9a1 1 0 01-1 1h-5v-6H9v6H4a1 1 0 01-1-1z"/>'),
  test: ic('<path d="M9 3h6M10 3v6L4.5 18.5A1.7 1.7 0 006 21h12a1.7 1.7 0 001.5-2.5L14 9V3"/><path d="M7 15h10"/>'),
  gear: ic('<circle cx="12" cy="12" r="3"/><path d="M19.4 15a1.7 1.7 0 00.3 1.8l.1.1a2 2 0 11-2.8 2.8l-.1-.1a1.7 1.7 0 00-1.8-.3 1.7 1.7 0 00-1 1.5V21a2 2 0 01-4 0v-.1a1.7 1.7 0 00-1.1-1.5 1.7 1.7 0 00-1.8.3l-.1.1a2 2 0 11-2.8-2.8l.1-.1a1.7 1.7 0 00.3-1.8 1.7 1.7 0 00-1.5-1H3a2 2 0 010-4h.1a1.7 1.7 0 001.5-1.1 1.7 1.7 0 00-.3-1.8l-.1-.1a2 2 0 112.8-2.8l.1.1a1.7 1.7 0 001.8.3H9a1.7 1.7 0 001-1.5V3a2 2 0 014 0v.1a1.7 1.7 0 001 1.5 1.7 1.7 0 001.8-.3l.1-.1a2 2 0 112.8 2.8l-.1.1a1.7 1.7 0 00-.3 1.8V9a1.7 1.7 0 001.5 1H21a2 2 0 010 4h-.1a1.7 1.7 0 00-1.5 1z"/>'),
  back: ic('<path d="M15 18l-6-6 6-6"/>'),
  pin: ic('<path d="M12 21s-7-6.2-7-11.5A7 7 0 0112 2.5a7 7 0 017 7C19 14.8 12 21 12 21z"/><circle cx="12" cy="9.5" r="2.5"/>'),
  users: ic('<circle cx="9" cy="8" r="3.5"/><path d="M2.5 20a6.5 6.5 0 0113 0M16 4.5a3.5 3.5 0 010 7M21.5 20a6.5 6.5 0 00-4-6"/>'),
  phone: ic('<path d="M22 16.9v3a2 2 0 01-2.2 2 19.8 19.8 0 01-8.6-3.1 19.5 19.5 0 01-6-6A19.8 19.8 0 012.1 4.2 2 2 0 014.1 2h3a2 2 0 012 1.7c.1.9.4 1.8.7 2.7a2 2 0 01-.5 2.1L8 9.8a16 16 0 006 6l1.3-1.3a2 2 0 012.1-.4c.9.3 1.8.6 2.7.7a2 2 0 011.7 2z"/>'),
  msg: ic('<path d="M21 12a8.5 8.5 0 01-12.6 7.4L3 21l1.6-5.4A8.5 8.5 0 1121 12z"/>'),
  share: ic('<path d="M4 12v7a2 2 0 002 2h12a2 2 0 002-2v-7M16 6l-4-4-4 4M12 2v13"/>'),
  qr: ic('<rect x="3" y="3" width="7" height="7" rx="1"/><rect x="14" y="3" width="7" height="7" rx="1"/><rect x="3" y="14" width="7" height="7" rx="1"/><path d="M14 14h3v3M21 14v.01M14 21h3M21 17v4h-1"/>'),
  moon: ic('<path d="M21 12.8A9 9 0 1111.2 3 7 7 0 0021 12.8z"/>'),
  bell: ic('<path d="M18 8a6 6 0 00-12 0c0 7-3 9-3 9h18s-3-2-3-9M13.7 21a2 2 0 01-3.4 0"/>'),
  bellOff: ic('<path d="M3 3l18 18M8.7 3.9A6 6 0 0118 8c0 3 .6 5 1.3 6.5M6.3 6.3A6 6 0 006 8c0 7-3 9-3 9h14M13.7 21a2 2 0 01-3.4 0"/>'),
  plus: ic('<path d="M12 5v14M5 12h14"/>'),
  x: ic('<path d="M18 6L6 18M6 6l12 12"/>'),
  check: ic('<path d="M20 6L9 17l-5-5"/>'),
  info: ic('<circle cx="12" cy="12" r="9"/><path d="M12 16v-4M12 8h.01"/>'),
  alert: ic('<path d="M10.3 3.9L1.8 18a2 2 0 001.7 3h17a2 2 0 001.7-3L13.7 3.9a2 2 0 00-3.4 0zM12 9v4M12 17h.01"/>'),
  person: ic('<circle cx="12" cy="8" r="4"/><path d="M4 21a8 8 0 0116 0"/>'),
};
const LOGO = `<svg viewBox="0 0 48 48" fill="none" width="100%" height="100%"><rect width="48" height="48" rx="14" fill="#1f1416"/><path d="M24 9l12 4.5v9c0 7-5.1 12.8-12 13.9C17.1 35.3 12 29.5 12 22.5v-9L24 9z" stroke="#e5484d" stroke-width="2.6" stroke-linejoin="round"/><path d="M17 27l7-12 7 12M20 22.5h8" stroke="#eef0f3" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round"/></svg>`;

// ---------------------------------------------------------------- persisted state (on this device only)
const KEY = 'artemis.v1';
const DEFAULTS = {
  role: null, onboarded: false,
  profile: { name: '', phone: '', note: '' },
  contacts: [{ id: rcode(5), name: '', phone: '' }],
  cell: { id: '', name: '', org: '', phone: '' },
  phrase: { text: '', variants: [], lang: 'en-IN', sensitivity: 'balanced' },
  speech: { cloudConsent: false, showHeard: true, offline: true },
  pin: '', duressPin: '', countdown: 8, emergencyNumber: '112', relayShare: true,
  safe: { active: false, since: 0, voicePaused: false },
  alerts: [], accidental: 0,
  responder: null, cellSound: true,
  relayUrl: '', autoSms: true,
  ai: { sound: true, soundSensitivity: 'balanced', motion: true, motionSensitivity: 'balanced' },
  pinH: null, duressH: null, privacyScreen: false, keepDays: 30,
};
let S = load();
CloudRelay.init({ get: () => (S.cloud ||= {}), save: () => persist() });
// The contacts' live page is hosted on this Bash space. If it can't be reached (space private or asleep),
// leave the link out of the SMS rather than send a broken one; the Google Maps link is always included.
async function checkSite() {
  if (!NATIVE && location.origin === SITE) { R.siteUp = true; return; }
  try { const r = await fetch(SITE + '/api/health', { cache: 'no-store', signal: AbortSignal.timeout(6000) }); R.siteUp = r.ok; } catch { R.siteUp = false; }
}
function load() {
  try {
    let raw = null;
    if (window.ArtemisNative?.secureGet) {
      raw = window.ArtemisNative.secureGet() || null;
      const legacy = localStorage.getItem(KEY);
      if (!raw && legacy) { raw = legacy; window.ArtemisNative.secureSet(legacy); }
      if (legacy) localStorage.removeItem(KEY); // migrate plain storage into the encrypted store
    } else raw = localStorage.getItem(KEY);
    const x = JSON.parse(raw); if (x) return deepMerge(structuredClone(DEFAULTS), x);
  } catch {}
  return structuredClone(DEFAULTS);
}
async function hashPin(pin, salt) {
  salt = salt || rkey();
  const km = await crypto.subtle.importKey('raw', new TextEncoder().encode(String(pin)), 'PBKDF2', false, ['deriveBits']);
  const bits = await crypto.subtle.deriveBits({ name: 'PBKDF2', hash: 'SHA-256', salt: new TextEncoder().encode(salt), iterations: 150000 }, km, 256);
  return { s: salt, h: btoa(String.fromCharCode(...new Uint8Array(bits))) };
}
const hasPin = () => !!S.pinH;
async function checkPin(p) {
  if (S.pinH && (await hashPin(p, S.pinH.s)).h === S.pinH.h) return 'ok';
  if (S.duressH && (await hashPin(p, S.duressH.s)).h === S.duressH.h) return 'duress';
  return 'bad';
}
async function migratePins() {
  if (S.pin) { S.pinH = await hashPin(S.pin); S.pin = ''; }
  if (S.duressPin) { S.duressH = await hashPin(S.duressPin); S.duressPin = ''; }
  persist();
}
function deepMerge(a, b) { for (const k in b) { if (b[k] && typeof b[k] === 'object' && !Array.isArray(b[k]) && a[k] && typeof a[k] === 'object' && !Array.isArray(a[k])) deepMerge(a[k], b[k]); else a[k] = b[k]; } return a; }
let persistT = null;
function persist() {
  // the APK writes through Android Keystore (AES-256-GCM); debounce so frequent updates stay cheap
  if (window.ArtemisNative?.secureSet) { clearTimeout(persistT); persistT = setTimeout(() => { try { window.ArtemisNative.secureSet(JSON.stringify(S)); } catch {} }, 150); return; }
  try { localStorage.setItem(KEY, JSON.stringify(S)); } catch {}
}
window.addEventListener('pagehide', () => { if (persistT) { clearTimeout(persistT); try { window.ArtemisNative?.secureSet(JSON.stringify(S)); } catch {} } });
function purgeOld() {
  const keep = (Number(S.keepDays) || 30) * 86400000, now = Date.now();
  const before = S.alerts.length;
  S.alerts = S.alerts.filter((a) => a.status === 'active' || a.hiddenActive || now - a.createdAt < keep);
  if (S.alerts.length !== before) persist();
}
function setPath(path, val) { const ks = path.split('.'); let o = S; for (let i = 0; i < ks.length - 1; i++) o = o[ks[i]]; o[ks[ks.length - 1]] = val; persist(); }
function getPath(path) { return path.split('.').reduce((o, k) => (o == null ? o : o[k]), S); }

// ---------------------------------------------------------------- runtime state
const R = {
  perms: { geo: 'unknown', mic: 'unknown' },
  cap: { supported: !!(window.SpeechRecognition || window.webkitSpeechRecognition), local: 'checking' },
  speech: { status: 'off', engine: null, heard: '', score: 0, error: '' },
  lastFix: null, geoErr: '', geoWatch: null,
  wake: 'off', wakeLock: null,
  relayOnline: null, notice: '', hiddenAt: 0,
  countdown: null, pocket: false, sheet: null, battery: null, pinDraft: '', duressDraft: '',
  practice: null, cellData: null, cellDetail: null, cellErr: '', knownAlerts: null,
  joinStep: 1, joinMode: 'create', joinCode: '',
};

// ---------------------------------------------------------------- phrase matching (runs on this device)
function toks(s) {
  // strip Latin accents only; keep the vowel signs of Indian scripts (\p{M}), which carry meaning
  return String(s || '').toLowerCase().normalize('NFKD').replace(/[\u0300-\u036f]/g, '').normalize('NFC')
    .replace(/'/g, '').replace(/[^\p{L}\p{M}\p{N}\s]/gu, ' ').split(/\s+/).filter(Boolean);
}
function lev(a, b) {
  const m = a.length, n = b.length; if (!m) return n; if (!n) return m;
  let prev = Array.from({ length: n + 1 }, (_, i) => i);
  for (let i = 1; i <= m; i++) {
    const cur = [i];
    for (let j = 1; j <= n; j++) cur[j] = Math.min(prev[j] + 1, cur[j - 1] + 1, prev[j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1));
    prev = cur;
  }
  return prev[n];
}
const sim = (a, b) => (!a.length && !b.length ? 1 : 1 - lev(a, b) / Math.max(a.length, b.length));
function scoreAgainst(heard, target, loose) {
  const h = toks(heard), t = toks(target);
  if (!h.length || !t.length) return 0;
  const T = t.join(' ');
  let best = sim(h.join(' '), T);
  for (let n = Math.max(1, t.length - 1); n <= t.length + 1; n++) {
    for (let i = 0; i + n <= h.length; i++) best = Math.max(best, sim(h.slice(i, i + n).join(' '), T));
  }
  // distinctive words (not filler like "is", "the") heard in order, each closely matching
  const dt = t.filter((w) => !COMMON.has(w) && w.length > 2);
  if (dt.length >= 2) {
    let j = 0, start = -1, end = -1;
    for (let i = 0; i < h.length && j < dt.length; i++) if (sim(h[i], dt[j]) >= 0.8) { if (start < 0) start = i; end = i; j++; }
    const tight = end - start <= dt.length + 2; // the words come together, not scattered through a sentence
    if (j === dt.length && tight) best = Math.max(best, 0.95);
  }
  // lenient mode (offline recogniser A only): with 3+ distinctive words, one may be misheard.
  // Scores 0.86: enough for a finished sentence, not for a half-heard one.
  if (loose && dt.length >= 3) {
    let j = 0, got = 0, start = -1, end = -1;
    for (let i = 0; i < h.length && j < dt.length; i++) {
      if (sim(h[i], dt[j]) >= 0.8) { if (start < 0) start = i; end = i; j++; got++; }
      else if (j + 1 < dt.length && got === j && sim(h[i], dt[j + 1]) >= 0.8) { if (start < 0) start = i; end = i; j += 2; got++; }
    }
    if (start >= 0 && end - start <= dt.length + 2 && got >= dt.length - 1) best = Math.max(best, 0.86);
  }
  return best;
}
function phraseScore(heard, loose) {
  const targets = [S.phrase.text, ...(S.phrase.variants || [])].filter(Boolean);
  return Math.max(0, ...targets.map((t) => scoreAgainst(heard, t, loose)));
}
const THRESH = { strict: 0.9, balanced: 0.82, sensitive: 0.74 };
const COMMON = new Set('the a an i im you me my is are am to of and in it its that on for be do not with at this was we he she they so but or if go come get got okay ok yes no hi hello bye now here there what where who why how can will just like yeah oh please thanks thank sorry hey'.split(' '));
const RISKY = ['help', 'help me', 'stop', 'please stop', 'call police', 'call the police', 'save me', 'bachao', 'leave me', 'leave me alone', 'go away', 'no', 'dont', 'police', 'help help'];
// Phrases benchmarked with the offline voice model (several voices, speeds, noise and quiet speech).
const TESTED_PHRASES = [
  { t: 'the yellow kite is flying', lang: 'en-IN' },
  { t: 'the tiger is hungry tonight', lang: 'en-IN' },
  { t: 'the orange cat is sleeping', lang: 'en-IN' },
  { t: 'the monkey ate my sandwich', lang: 'en-IN' },
  { t: 'pineapple juice with ice', lang: 'en-IN' },
  { t: 'orange tiger in the garden', lang: 'en-IN' },
  { t: 'my yellow bicycle is broken', lang: 'en-IN' },
  { t: 'my laptop smells like popcorn', lang: 'en-IN' },
  { t: 'grandma loves purple flowers', lang: 'en-IN' },
  { t: 'chocolate pizza for breakfast', lang: 'en-IN' },
  { t: 'coconut tree near the temple', lang: 'en-IN' },
  { t: 'yellow submarine in the ocean', lang: 'en-IN' },
  { t: 'the giraffe is very tall', lang: 'en-IN' },
  { t: 'seven white horses running', lang: 'en-IN' },
  { t: 'pink balloon in the sky', lang: 'en-IN' },
  { t: 'my purple shoes are missing', lang: 'en-IN' },
  { t: 'चाँदी की थाली में रसगुल्ला', lang: 'hi-IN', say: 'chaandi ki thaali mein rasgulla' },
  { t: 'नीला पतंग उड़ रहा है', lang: 'hi-IN', say: 'neela patang ud raha hai' },
  { t: 'मेरी बिल्ली दूध पीती है', lang: 'hi-IN', say: 'meri billi doodh peeti hai' },
  { t: 'सात सफ़ेद घोड़े दौड़ रहे हैं', lang: 'hi-IN', say: 'saat safed ghode daud rahe hain' },
  { t: 'गुलाबी हाथी छत पर', lang: 'hi-IN', say: 'gulabi haathi chhat par' },
];
// Vocabulary + strength check. Words the offline model doesn't know can never be heard, so they block the phrase.
function phraseCheck(text, lang = S.phrase.lang) {
  const st = phraseStrength(text);
  if (st.level === 'none') return st;
  const offline = S.speech.offline !== false && OfflineVoice.key(lang);
  if (!offline) return st;
  if (OfflineVoice.key(lang) === 'hi' && /[a-z]/i.test(text)) {
    return { ...st, score: Math.min(st.score, 15), level: 'weak', issues: ['Type Hindi phrases in Hindi script (देवनागरी), or pick a tested phrase above.'] };
  }
  const unk = Vocab.unknown(text, lang);
  if (unk === null) { Vocab.load(lang).then(() => refreshPhraseMeter()).catch(() => {}); return st; }
  if (unk.length) return { ...st, score: Math.min(st.score, 15), level: 'weak', unknown: unk, issues: [`Offline voice can’t recognise ${unk.map((w) => '“' + w + '”').join(', ')}. Change ${unk.length > 1 ? 'those words' : 'that word'} or pick a tested phrase.`] };
  return st;
}
function refreshPhraseMeter() {
  const m = $('#phraseMeter'); if (!m) return;
  const st = phraseCheck(S.phrase.text); const col = { none: 'var(--line)', weak: 'var(--red)', fair: 'var(--amber)', strong: 'var(--green)' }[st.level];
  m.innerHTML = phraseMeter(st, col);
}
function phraseStrength(text) {
  const t = toks(text);
  const issues = [];
  if (!t.length) return { score: 0, level: 'none', issues: [] };
  const uncommon = t.filter((w) => !COMMON.has(w) && w.length > 2).length;
  const chars = t.join('').length;
  let score = (t.length >= 3 ? 35 : t.length === 2 ? 15 : 0) + Math.min(35, uncommon * 12) + Math.min(30, chars * 1.2);
  if (t.length < 3) issues.push('Use at least 3 words.');
  if (RISKY.includes(t.join(' '))) { score = Math.min(score, 15); issues.push('Too common. Everyday talk or TV could trigger it, and an attacker would recognise it.'); }
  else if (uncommon < 2) issues.push('Add an unusual word, like a name, colour or object.');
  if (t.length > 8) { score -= 15; issues.push('Shorter is easier to say under stress. Aim for 3–6 words.'); }
  score = Math.max(0, Math.min(100, score));
  return { score, level: score < 40 ? 'weak' : score < 70 ? 'fair' : 'strong', issues };
}

// ---------------------------------------------------------------- speech recognition (foreground only)
const SR = window.SpeechRecognition || window.webkitSpeechRecognition;
async function checkSpeechCap() {
  if (!SR) { R.cap = { supported: false, local: 'unavailable' }; return; }
  let local = 'unsupported-api';
  if (typeof SR.available === 'function') {
    try { local = await SR.available({ langs: [S.phrase.lang], processLocally: true }); } catch { local = 'unavailable'; }
  }
  R.cap = { supported: true, local };
}
function offlineVoiceOk() { return S.speech.offline !== false && !R.cap.offlineFailed && OfflineVoice.available(S.phrase.lang); }
function chooseEngine() {
  if (offlineVoiceOk()) return 'offline';
  if (!R.cap.supported) return null;
  if (R.cap.local === 'available') return 'local';
  if (S.speech.cloudConsent) return 'cloud';
  return null;
}
// the platform recogniser (Android / Chrome) opens its own microphone, so sound AI can't run alongside it
function voiceEngineUsesOwnMic() { return !!(S.phrase.text && !S.safe.voicePaused && ['local', 'cloud'].includes(chooseEngine())); }
const engineName = (e) => ({ offline: 'offline, on this phone', local: 'on-device', cloud: NATIVE ? 'Android speech service' : 'browser speech service' }[e] || '');
function voiceBlockReason() {
  if (R.perms.mic === 'denied') return 'Microphone is blocked. Allow it in settings.';
  if (!OfflineVoice.key(S.phrase.lang) && !R.cap.supported) return 'Offline voice supports English and Hindi. Choose one of those, or use manual SOS.';
  if (!R.cap.supported) return 'This browser has no speech recognition. Use Chrome on Android, or manual SOS.';
  if (R.perms.mic === 'denied') return 'Microphone is blocked. Allow it in browser site settings.';
  if (R.cap.local === 'downloadable' || R.cap.local === 'downloading') return 'On-device voice pack not installed yet.';
  if (!S.speech.cloudConsent) return 'On-device voice isn’t available in this browser. You can allow the browser speech service in setup.';
  return '';
}
const Speech = {
  rec: null, want: false, purpose: null, engine: null, starts: [], onText: null,
  start(purpose, engine, onText) {
    this.stop(true);
    this.want = true; this.purpose = purpose; this.engine = engine; this.onText = onText;
    this._spawn();
  },
  _spawn() {
    if (!this.want || (this.engine !== 'offline' && !SR)) return;
    const now = Date.now();
    this.starts = this.starts.filter((t) => now - t < 15000); this.starts.push(now);
    if (this.starts.length > 6) { R.speech.status = 'retrying'; refreshLive(); setTimeout(() => this._spawn(), 4000); this.starts = []; return; }
    const rec = this.engine === 'offline' ? new OfflineRecognition() : new SR();
    if (this.engine === 'offline') rec.phrases = [S.phrase.text, ...(S.phrase.variants || [])].filter(Boolean);
    rec.lang = S.phrase.lang; rec.continuous = true; rec.interimResults = true; rec.maxAlternatives = 3;
    if (this.engine === 'local') { try { rec.processLocally = true; } catch {} }
    try {
      if (this.engine === 'local' && S.phrase.text && 'phrases' in rec && window.SpeechRecognitionPhrase) rec.phrases = [new window.SpeechRecognitionPhrase(S.phrase.text, 4.0)];
    } catch {}
    rec.onstart = () => { R.speech.status = 'listening'; R.speech.engine = this.engine; R.speech.error = ''; R.perms.mic = 'granted'; refreshLive(); };
    rec.onresult = (e) => {
      for (let i = e.resultIndex; i < e.results.length; i++) {
        const res = e.results[i];
        let best = { text: res[0].transcript, score: 0, conf: res[0].confidence };
        for (let k = 0; k < res.length; k++) { const sc = phraseScore(res[k].transcript, res.src === 'A'); if (sc > best.score) best = { text: res[k].transcript, score: sc, conf: res[k].confidence }; }
        if (res.src !== 'B') R.speech.heard = (res[0].raw || res[0].transcript).trim(); R.speech.score = best.score;
        if (this.onText) this.onText(best, res.isFinal);
      }
      refreshLive();
    };
    rec.onerror = (e) => {
      const c = e.error;
      if (c === 'no-speech' || c === 'aborted') return;
      if (c === 'not-allowed') { R.perms.mic = 'denied'; R.speech.error = 'Microphone permission was denied.'; this.want = false; }
      else if (c === 'service-not-allowed') { R.speech.error = this.engine === 'local' ? 'On-device voice pack is not ready.' : 'Speech service blocked by the browser.'; if (this.engine === 'local') R.cap.local = 'downloadable'; this.want = false; }
      else if (c === 'network') { R.speech.error = 'Speech service needs internet on this device. Manual SOS still works.'; }
      else if (c === 'audio-capture') { R.speech.error = 'No microphone found.'; this.want = false; }
      else if (c === 'offline-model') {
        // offline model failed to load: fall back to the platform recogniser if the user allowed it
        R.cap.offlineFailed = true; R.speech.error = 'Offline voice failed to load' + (e.message ? ': ' + e.message : '') + '.';
        const next = chooseEngine();
        if (next) { this.engine = next; Distress.stop(); setTimeout(() => this._spawn(), 300); R.speech.status = 'retrying'; refreshLive(); return; }
        this.want = false;
      }
      else if (c === 'language-not-supported') { R.speech.error = 'This language isn’t supported for voice here.'; this.want = false; }
      else R.speech.error = 'Voice error: ' + c;
      R.speech.status = this.want ? 'retrying' : 'error';
      refreshLive(); render();
    };
    rec.onend = () => {
      if (this.rec !== rec) return;
      this.rec = null;
      if (this.want && !document.hidden) setTimeout(() => this._spawn(), 300);
      else if (this.want && document.hidden) { R.speech.status = 'paused-bg'; }
      else if (!this.want && R.speech.status !== 'error') { R.speech.status = 'off'; refreshLive(); }
    };
    this.rec = rec;
    R.speech.status = 'starting';
    try { rec.start(); } catch (err) { R.speech.status = 'error'; R.speech.error = 'Could not start the microphone.'; }
  },
  stop(silent) {
    this.want = false;
    const r = this.rec; this.rec = null;
    if (r) { try { r.onend = null; r.abort(); } catch {} }
    if (!silent) { R.speech.status = 'off'; R.speech.heard = ''; }
  },
};
function startMonitoring() {
  R.speech.error = '';
  startMotion();
  startDistress();
  if (!S.safe.active || S.safe.voicePaused || R.countdown) return;
  if (!S.phrase.text) { R.speech.status = 'error'; R.speech.error = 'No SOS phrase set.'; return; }
  const engine = chooseEngine();
  if (!engine) { R.speech.status = 'blocked'; return; }
  const th = THRESH[S.phrase.sensitivity] || THRESH.balanced;
  if (engine === 'offline') Vocab.load(S.phrase.lang).then(() => {
    const unk = Vocab.unknown(S.phrase.text, S.phrase.lang);
    if (unk?.length || (OfflineVoice.key(S.phrase.lang) === 'hi' && /[a-z]/i.test(S.phrase.text))) { R.speech.warn = 'Your phrase has words offline voice can’t hear. Pick a tested phrase in Settings → Voice phrase.'; refreshLive(); render(); }
    else R.speech.warn = '';
  }).catch(() => {});
  Speech.start('monitor', engine, (best, isFinal) => {
    if (R.countdown) return;
    if ((isFinal && best.score >= th) || best.score >= Math.min(0.97, th + 0.1)) {
      Speech.stop(true);
      R.speech.status = 'detected';
      beginSOS('voice', { heard: best.text.trim(), score: best.score });
    }
  });
}

// ---------------------------------------------------------------- location
function fixFrom(p) { return { lat: p.coords.latitude, lng: p.coords.longitude, acc: Math.round(p.coords.accuracy), ts: p.timestamp || Date.now(), source: 'gps' }; }
function getFix(timeout = 9000) {
  return new Promise((res) => {
    if (!navigator.geolocation) { R.geoErr = 'Location is not supported in this browser.'; return res(null); }
    navigator.geolocation.getCurrentPosition(
      (p) => { R.perms.geo = 'granted'; R.lastFix = fixFrom(p); R.geoErr = ''; res(R.lastFix); },
      (e) => { R.geoErr = e.code === 1 ? 'Location permission denied.' : e.code === 3 ? 'Location timed out.' : 'Location unavailable.'; if (e.code === 1) R.perms.geo = 'denied'; res(null); },
      { enableHighAccuracy: true, timeout, maximumAge: 10000 });
  });
}
function geoWatchNeeded() { return S.role === 'woman' && (S.safe.active || S.alerts.some((a) => a.status === 'active' || a.hiddenActive)); }
function syncGeoWatch() {
  const need = geoWatchNeeded();
  if (need && R.geoWatch == null && navigator.geolocation) {
    R.geoWatch = navigator.geolocation.watchPosition((p) => {
      R.perms.geo = 'granted'; R.lastFix = fixFrom(p); R.geoErr = '';
      onNewFix(R.lastFix); refreshLive();
    }, (e) => { if (e.code === 1) { R.perms.geo = 'denied'; R.geoErr = 'Location permission denied.'; } refreshLive(); }, { enableHighAccuracy: true, maximumAge: 15000, timeout: 30000 });
  } else if (!need && R.geoWatch != null) { navigator.geolocation.clearWatch(R.geoWatch); R.geoWatch = null; }
}
function onNewFix(fix) {
  Evidence.fix(fix);
  for (const a of S.alerts) {
    if (!(a.status === 'active' || a.hiddenActive)) continue;
    if (a.locState === 'locating' || !a.loc) { a.loc = fix; a.locState = 'ok'; persist(); }
    if (a.relay.state === 'delivered' && Date.now() - (a.lastLocSent || 0) > 15000) {
      a.lastLocSent = Date.now();
      a.summary = incidentSummary(a);
      api('POST', `/api/alerts/${a.id}/update`, { k: a.userKey, location: fix, summary: a.summary }).catch(() => {});
    }
  }
}

// ---------------------------------------------------------------- screen wake lock
async function keepAwake(on) {
  if (!on) { try { await R.wakeLock?.release(); } catch {} R.wakeLock = null; R.wake = 'off'; return; }
  if (!('wakeLock' in navigator)) { R.wake = 'unsupported'; return; }
  if (R.wakeLock) return;
  try {
    R.wakeLock = await navigator.wakeLock.request('screen'); R.wake = 'on';
    R.wakeLock.addEventListener('release', () => { R.wakeLock = null; R.wake = 'off'; refreshLive(); });
  } catch { R.wake = 'blocked'; }
  refreshLive();
}

// ---------------------------------------------------------------- permissions
const permWaiters = {};
window.__artemisPerm = (d) => { (permWaiters[d.name] || []).splice(0).forEach((f) => f(d.granted)); };
function nativePerm(name) { return new Promise((res) => { (permWaiters[name] ||= []).push(res); N.requestPermission(name); }); }
async function queryPerms() {
  if (NATIVE && N?.hasPermission) {
    R.perms.mic = N.hasPermission('mic') ? 'granted' : R.perms.mic === 'denied' ? 'denied' : 'prompt';
    R.perms.geo = N.hasPermission('location') ? 'granted' : R.perms.geo === 'denied' ? 'denied' : 'prompt';
    R.perms.sms = N.hasPermission('sms') ? 'granted' : R.perms.sms === 'denied' ? 'denied' : 'prompt';
    return;
  }
  if (!navigator.permissions) return;
  for (const [k, name] of [['geo', 'geolocation'], ['mic', 'microphone']]) {
    try {
      const st = await navigator.permissions.query({ name });
      R.perms[k] = st.state; st.onchange = () => { R.perms[k] = st.state; render(); };
    } catch {}
  }
}
async function requestSms() { const ok = await nativePerm('sms'); R.perms.sms = ok ? 'granted' : 'denied'; render(); }
async function requestMic() {
  if (NATIVE) { const ok = await nativePerm('mic'); R.perms.mic = ok ? 'granted' : 'denied'; render(); return; }
  if (!navigator.mediaDevices?.getUserMedia) { toast('Microphone not available in this browser'); return; }
  try { const s = await navigator.mediaDevices.getUserMedia({ audio: true }); s.getTracks().forEach((t) => t.stop()); R.perms.mic = 'granted'; }
  catch (e) { R.perms.mic = e.name === 'NotAllowedError' ? 'denied' : 'error'; }
  render();
}
async function requestGeo() {
  R.perms.geo = 'asking'; render();
  if (NATIVE && !N.hasPermission('location')) { const ok = await nativePerm('location'); if (!ok) { R.perms.geo = 'denied'; render(); return; } } const f = await getFix(12000); if (f) toast(`Location found (±${f.acc} m)`); render(); }

// ---------------------------------------------------------------- SOS workflow
function recipients() {
  const list = [...S.contacts.map((c) => ({ name: c.name || 'Contact', phone: cleanPhone(c.phone), kind: 'contact' })),
    ...(S.cell.phone ? [{ name: S.cell.name || 'Safety cell', phone: cleanPhone(S.cell.phone), kind: 'cell' }] : [])];
  const seen = new Set();
  return list.filter((r) => r.phone && validPhone(r.phone) && !seen.has(r.phone) && seen.add(r.phone));
}
function appBase() { if (apiBase() !== 'cloud') return apiBase(); if (NATIVE) return SITE; const pub = window.bash?.space?.publicUrl; return pub ? pub + '/-' : location.origin; }
const trackUrl = (a) => `${appBase()}/track?id=${a.id}&k=${a.viewKey}${apiBase() === 'cloud' ? '&r=c' : ''}`;
function reasonText(a) {
  if (a.trigger === 'sound') return `Distress sound detected by on-device AI${a.heard ? ' (' + a.heard.toLowerCase() + ')' : ''}`;
  if (a.trigger === 'fall') return 'Sudden fall detected by motion sensors';
  if (a.trigger === 'struggle') return 'Violent shaking or a snatch detected by motion sensors';
  if (a.trigger === 'checkin') return `No reply to safety check${a.heard ? ': ' + a.heard.toLowerCase() : ''}`;
  if (a.trigger === 'voice') return 'Secret SOS phrase spoken';
  if (a.trigger === 'manual') return 'SOS button pressed';
  return '';
}
function smsBody(a) {
  const L = [], name = S.profile.name || 'Artemis user';
  L.push(a.test ? '[TEST - NOT A REAL EMERGENCY] ARTEMIS SOS' : 'SOS - ARTEMIS EMERGENCY ALERT');
  L.push(a.test ? `${name} is testing her Artemis safety alert.` : `${name} may be in danger and needs help now.`);
  L.push('Time: ' + fmtTime(a.createdAt));
  if (['sound', 'fall', 'struggle'].includes(a.trigger)) L.push('Why: ' + reasonText(a));
  if (a.loc) {
    L.push(`Location: ${a.loc.lat.toFixed(5)}, ${a.loc.lng.toFixed(5)} (±${a.loc.acc} m${a.locState === 'last' ? ', last known ' + ago(a.loc.ts) : ''})`);
    L.push('Map: ' + mapsLink(a.loc));
  } else L.push('Location: not available from her phone');
  if (a.relayUsed && R.siteUp !== false) L.push('Live updates: ' + trackUrl(a));
  if (S.profile.phone) L.push('Her phone: ' + S.profile.phone);
  if (S.profile.note) L.push('Note: ' + S.profile.note);
  L.push('Alert ID: ' + a.ref);
  if (!a.test) L.push(`If you cannot reach her, call ${S.emergencyNumber || '112'}.`);
  // keep SMS in the GSM alphabet where possible so it isn't split into many parts
  return L.join('\n').replace(/[\u00a0\u202f\u2009]/g, ' ').replace(/\u00b1/g, '+/-').replace(/[\u2018\u2019]/g, "'").replace(/[\u201c\u201d]/g, '"').replace(/[\u2013\u2014]/g, '-');
}

// ---------------------------------------------------------------- native SMS (APK only): sent by Android, with real sent/delivered reports
const SMS_CAP = NATIVE && (N?.smsDeclared ? N.smsDeclared() : true); // the Lite APK has no SMS permission
const nativeSmsReady = () => SMS_CAP && N?.hasPermission && N.hasPermission('sms');
function sendNativeSms(a) {
  const recips = recipients();
  if (!recips.length || !nativeSmsReady()) return false;
  a.sms = { state: 'native', at: Date.now(), to: {} };
  for (const r of recips) a.sms.to[r.phone] = { name: r.name, parts: 0, sent: 0, delivered: 0, failed: 0 };
  persist();
  N.smsSend(a.id, JSON.stringify(recips.map((r) => r.phone)), smsBody(a));
  return true;
}
window.__artemisSms = (d) => {
  const a = S.alerts.find((x) => x.id === d.id); if (!a || !a.sms?.to) return;
  const t = a.sms.to[d.number] || (a.sms.to[d.number] = { name: d.number, parts: 0, sent: 0, delivered: 0, failed: 0 });
  if (d.status === 'queued') t.parts = d.parts;
  else if (d.status === 'sent') t.sent++;
  else if (d.status === 'delivered') t.delivered++;
  else if (d.status === 'failed') { t.failed++; t.code = d.code; }
  persist(); render();
};
function smsSummary(a) {
  const to = Object.values(a.sms.to || {});
  const sent = to.filter((t) => t.parts && t.sent >= t.parts && !t.failed).length;
  const deliv = to.filter((t) => t.parts && t.delivered >= t.parts).length;
  const failed = to.filter((t) => t.failed);
  return { total: to.length, sent, deliv, failed };
}
function smsHref(numbers, body) {
  const to = numbers.join(',');
  return isIOS ? `sms:/open?addresses=${to}&body=${encodeURIComponent(body)}` : `sms:${to}?body=${encodeURIComponent(body)}`;
}

function beginSOS(trigger, info = {}) {
  if (R.countdown) return;
  Distress.stop(true);
  const secs = trigger === 'manual' ? 0 : trigger === 'test' ? 3 : Number(S.countdown) || 0;
  if (!secs) return fireSOS(trigger, info);
  R.countdown = { trigger, info, left: secs, end: Date.now() + secs * 1000 };
  if (navigator.vibrate) navigator.vibrate([120, 80, 120]);
  drawLayer();
  R.countdown.timer = setInterval(() => {
    const c = R.countdown; if (!c) return;
    c.left = Math.ceil((c.end - Date.now()) / 1000);
    if (c.left <= 0) { clearInterval(c.timer); R.countdown = null; drawLayer(); fireSOS(trigger, info); }
    else { const n = $('#cdNum'); if (n) n.textContent = c.left; }
  }, 200);
}
function cancelCountdown() {
  const c = R.countdown; if (!c) return;
  clearInterval(c.timer); R.countdown = null;
  if (['voice', 'sound', 'fall', 'struggle'].includes(c.trigger)) { S.accidental++; persist(); toast('Cancelled. Still in Safe Mode.'); }
  drawLayer(); render();
  setTimeout(startMonitoring, 600);
}

async function fireSOS(trigger, info = {}) {
  const test = trigger === 'test' || !!info.test;
  const silent = trigger === 'duress';
  const relayUsed = !!(S.cell.id || S.relayShare);
  const fresh = R.lastFix && Date.now() - R.lastFix.ts < 60000 ? R.lastFix : null;
  const a = {
    id: 'A' + rcode(10), ref: 'ART-' + rcode(4) + '-' + rcode(2), userKey: rkey(), viewKey: rkey(),
    createdAt: Date.now(), test, trigger, heard: info.heard || '', score: info.score || 0,
    status: silent ? 'hidden' : 'active', hiddenActive: silent,
    loc: fresh, locState: fresh ? 'ok' : 'locating', locErr: '',
    relayUsed, relay: { state: relayUsed ? 'sending' : 'none', tries: 0, at: 0, err: '' },
    sms: { state: 'idle', at: 0 }, remote: null, ackSeen: 0, lastLocSent: Date.now(),
  };
  a.summary = incidentSummary(a);
  S.alerts.unshift(a); S.alerts = S.alerts.slice(0, 30); persist();
  syncGeoWatch();
  if (!silent) { Speech.stop(true); Distress.stop(); R.speech.status = 'off'; location.hash = '#/alert/' + a.id; render(); }
  if (relayUsed) sendRelay(a);
  setTimeout(startObserving, 1500);
  const autoSms = NATIVE && S.autoSms && nativeSmsReady();
  if (autoSms && fresh) sendNativeSms(a);
  if (!fresh) {
    const f = await getFix(10000);
    if (f) { a.loc = f; a.locState = 'ok'; }
    else if (R.lastFix) { a.loc = R.lastFix; a.locState = 'last'; }
    else { a.locState = 'none'; a.locErr = R.geoErr || 'Location unavailable'; }
    persist(); render();
    if (a.loc && a.relay.state === 'delivered') api('POST', `/api/alerts/${a.id}/update`, { k: a.userKey, location: a.loc }).catch(() => {});
    if (autoSms) sendNativeSms(a);
  }
}
async function sendRelay(a) {
  if (a.relay.busy) return;
  a.relay.busy = true; a.relay.tries++;
  try {
    await api('POST', '/api/alerts', {
      id: a.id, ref: a.ref, userKey: a.userKey, viewKey: a.viewKey, cellId: S.cell.id || null, test: a.test,
      trigger: a.trigger, reason: reasonText(a), summary: a.summary, person: S.profile, location: a.loc, clientTime: a.createdAt, queuedAt: a.relay.tries > 1 ? Date.now() : undefined,
    });
    a.relay.state = 'delivered'; a.relay.at = Date.now(); a.relay.err = '';
    if (a.trigger === 'duress' || a.hiddenActive) api('POST', `/api/alerts/${a.id}/update`, { k: a.userKey, note: 'Silent duress alert: she entered her duress PIN. She may be under coercion. Do not call her phone openly.' }).catch(() => {});
  } catch (e) {
    if (e.network || e.status >= 500 || e.status === 429) { a.relay.state = 'queued'; a.relay.err = navigator.onLine ? 'Relay unreachable' : 'Phone is offline'; R.relayOnline = false; }
    else { a.relay.state = 'failed'; a.relay.err = e.message; }
  }
  a.relay.busy = false; persist(); render();
}
async function pollAlert(a) {
  try {
    const r = await api('GET', `/api/alerts/${a.id}?k=${encodeURIComponent(a.userKey)}`);
    const before = a.remote ? a.remote.acks.length + Object.keys(a.remote.seen || {}).length : 0;
    a.remote = r;
    if (r.status !== 'active' && a.status === 'active') a.status = r.status;
    if (r.status !== 'active' && a.hiddenActive) { a.hiddenActive = false; syncGeoWatch(); }
    const n = r.acks.length;
    if (n > a.ackSeen && !a.hiddenActive) {
      const last = r.acks[n - 1]; a.ackSeen = n;
      toast(`${last.name}${last.role === 'cell' ? ' (safety cell)' : ''}: ${ackLabel(last)}`);
      if (navigator.vibrate) navigator.vibrate(200);
    }
    persist();
    if (before !== r.acks.length + Object.keys(r.seen || {}).length) render();
  } catch (e) { if (e.network) R.relayOnline = false; }
}
const trigLabel = (a) => ({ voice: 'voice phrase', manual: 'SOS button', duress: 'duress PIN', test: 'test', sound: 'distress sound (AI)', fall: 'fall detected (AI)', struggle: 'struggle detected (AI)', checkin: 'missed safety check' }[a.trigger] || a.trigger);
const ackLabel = (x) => ({ ack: 'Acknowledged your alert', enroute: 'On the way', message: 'Message', resolved: 'Marked resolved' }[x.kind] || 'Responded') + (x.message ? ' — “' + x.message + '”' : '');
async function endAlert(a, how) {
  if (how === 'duress') {
    // looks resolved on her screen; relay keeps it active and tells responders
    a.status = 'resolved'; a.hiddenActive = true; persist(); render();
    api('POST', `/api/alerts/${a.id}/update`, { k: a.userKey, note: 'Duress PIN entered when ending this alert. She may be under coercion. Alert stays active.' }).catch(() => {});
    return;
  }
  a.status = 'resolved'; persist(); render();
  if (a.relay.state === 'delivered') api('POST', `/api/alerts/${a.id}/update`, { k: a.userKey, status: 'resolved' }).catch(() => {});
  syncGeoWatch();
  if (!S.alerts.some((x) => x.status === 'active' || x.hiddenActive)) { stopObserving(); Evidence.clear(); if (S.safe.active) setTimeout(startMonitoring, 400); }
}

// ---------------------------------------------------------------- Safe Mode
async function activateSafeMode() {
  if (!S.phrase.text) { toast('Set your SOS phrase first'); location.hash = '#/settings/phrase'; return; }
  S.safe = { active: true, since: Date.now(), voicePaused: false }; persist();
  syncGeoWatch(); keepAwake(true);
  if (S.ai.motion) await Motion.requestPermission();
  startMonitoring(); render();
  if (navigator.vibrate) navigator.vibrate(60);
}
function deactivateSafeMode() {
  S.safe = { active: false, since: 0, voicePaused: false }; persist();
  Speech.stop(); Distress.stop(); Motion.stop(); keepAwake(false); syncGeoWatch(); R.pocket = false; drawLayer(); render();
  toast('Safe Mode off');
}
async function requestDeactivate() {
  if (!hasPin()) return deactivateSafeMode();
  const p = await askPin('Enter your safety PIN', 'to turn off Safe Mode');
  if (p == null) return;
  const r = await checkPin(p);
  if (r === 'ok') deactivateSafeMode();
  else if (r === 'duress') { deactivateSafeMode(); fireSOS('duress'); }
  else toast('Wrong PIN. Safe Mode stays on.');
}

// ---------------------------------------------------------------- layers: countdown, pocket screen, sheets
function drawLayer() {
  let h = '';
  if (R.countdown) {
    const c = R.countdown;
    h += `<div class="overlay countdown">
      <div class="stack" style="gap:6px"><p class="small" style="opacity:.8;font-weight:600;letter-spacing:.08em">${{ voice: 'SOS PHRASE DETECTED', sound: 'DISTRESS SOUND DETECTED', fall: 'FALL DETECTED', struggle: 'STRUGGLE DETECTED', test: 'TEST ALERT' }[c.trigger] || 'SOS'}</p>
      ${c.trigger === 'fall' || c.trigger === 'struggle' ? `<p style="opacity:.85">${esc(c.info.heard)} · motion sensors</p>` : c.trigger === 'sound' ? `<p style="opacity:.85">${esc(c.info.heard)} heard · on-device AI</p>` : c.info.heard ? `<p style="opacity:.85">Heard “${esc(c.info.heard)}” · ${Math.round(c.info.score * 100)}% match</p>` : ''}</div>
      <div class="count-num" id="cdNum">${c.left}</div>
      <p style="max-width:320px;opacity:.9">${c.trigger === 'test' ? 'Sending a test alert' : 'Sending SOS to your contacts and safety cell'}</p>
      <div class="stack" style="width:100%;max-width:360px">
        <button class="btn xl block" style="background:#fff;color:#7a1218;border-color:#fff" data-act="sendNow">Send now</button>
        <button class="btn xl block hold ghost" style="border-color:rgba(255,255,255,.4);color:#fff" data-hold="cancelCountdown" data-ms="900"><span class="fill"></span>Hold to cancel</button>
      </div></div>`;
  }
  if (R.pocket && !R.countdown) {
    const on = R.speech.status === 'listening';
    h += `<div class="overlay pocket" id="pocket">
      <div class="tiny" style="padding-top:20px">${on ? 'Listening for your phrase' : 'Voice not listening'}</div>
      <div><div class="pdot" style="${on ? '' : 'background:#333;animation:none'}"></div><div class="tiny">Safe Mode on</div></div>
      <div class="tiny" style="padding-bottom:24px">Swipe up to unlock</div></div>`;
  }
  if (R.sheet) h += `<div class="sheet-bg" data-act="sheetBg"><div class="sheet">${R.sheet.html()}</div></div>`;
  $('#layer').innerHTML = h;
  if (R.sheet?.after) R.sheet.after();
}
function openSheet(sheet) { R.sheet = sheet; drawLayer(); }
function closeSheet(v) { const s = R.sheet; R.sheet = null; s?.onClose?.(v); drawLayer(); }
function askPin(title, sub) {
  return new Promise((resolve) => {
    let val = '';
    const sheet = {
      html: () => `<div class="center stack"><h2>${esc(title)}</h2><p class="muted small">${esc(sub || '')}</p>
        <div class="pindots" id="pindots">${'<i></i>'.repeat(6)}</div></div>
        <div class="pinpad">${[1, 2, 3, 4, 5, 6, 7, 8, 9].map((n) => `<button data-act="pinKey" data-arg="${n}">${n}</button>`).join('')}
        <button data-act="pinKey" data-arg="del" aria-label="Delete">⌫</button><button data-act="pinKey" data-arg="0">0</button><button data-act="pinKey" data-arg="ok" style="background:var(--text);color:#111">OK</button></div>
        <button class="btn ghost block" data-act="sheetClose">Cancel</button>`,
      after: () => draw(),
      key: (k) => {
        if (k === 'del') val = val.slice(0, -1);
        else if (k === 'ok') { closeSheet(val); return; }
        else if (val.length < 6) val += k;
        draw();
      },
      onClose: (v) => resolve(typeof v === 'string' && v.length ? v : null),
    };
    const draw = () => { const d = $('#pindots'); if (d) d.innerHTML = Array.from({ length: Math.max(4, val.length) }, (_, i) => `<i class="${i < val.length ? 'f' : ''}"></i>`).join(''); };
    openSheet(sheet);
  });
}
// pocket screen swipe-up
let pocketY = null;
document.addEventListener('pointerdown', (e) => { if (e.target.closest('#pocket')) pocketY = e.clientY; }, true);
document.addEventListener('pointerup', (e) => { if (pocketY != null && pocketY - e.clientY > 140) { R.pocket = false; drawLayer(); render(); } pocketY = null; }, true);

// ---------------------------------------------------------------- toast
let toastT;
function toast(msg) {
  clearTimeout(toastT);
  let el = $('#toast'); if (!el) { el = document.createElement('div'); el.id = 'toast'; el.className = 'toast'; document.body.appendChild(el); }
  el.textContent = msg; el.style.display = 'block';
  toastT = setTimeout(() => { el.style.display = 'none'; }, 3600);
}

// ---------------------------------------------------------------- hold-to-confirm buttons
let hold = null;
document.addEventListener('contextmenu', (e) => { if (e.target.closest('[data-hold]')) e.preventDefault(); });
document.addEventListener('pointerdown', (e) => {
  const el = e.target.closest('[data-hold]'); if (!el || el.disabled) return;
  e.preventDefault();
  const ms = Number(el.dataset.ms) || 1500, t0 = performance.now();
  const fill = el.querySelector('.fill'), circ = el.querySelector('.prog circle');
  const C = circ ? 2 * Math.PI * Number(circ.getAttribute('r')) : 0;
  const set = (p) => { if (fill) fill.style.transform = `scaleX(${p})`; if (circ) circ.style.strokeDashoffset = C * (1 - p); };
  const stop = () => { if (!hold) return; cancelAnimationFrame(hold.raf); set(0); hold = null; };
  hold = { el, stop };
  const step = () => {
    if (!hold || hold.el !== el) return;
    const p = Math.min(1, (performance.now() - t0) / ms); set(p);
    if (p >= 1) { stop(); if (navigator.vibrate) navigator.vibrate(40); ACT[el.dataset.hold]?.(el); }
    else hold.raf = requestAnimationFrame(step);
  };
  hold.raf = requestAnimationFrame(step);
});
['pointerup', 'pointercancel'].forEach((ev) => document.addEventListener(ev, () => hold?.stop()));
document.addEventListener('pointerout', (e) => { if (hold && e.target === hold.el && !hold.el.contains(e.relatedTarget)) hold.stop(); });
document.addEventListener('keydown', (e) => {
  // keyboard users: Enter on a hold button asks for a confirm sheet instead
  const el = e.target.closest?.('[data-hold]');
  if (el && (e.key === 'Enter' || e.key === ' ')) { e.preventDefault(); ACT[el.dataset.hold]?.(el); }
});

// ---------------------------------------------------------------- routing & rendering
function route() { const h = location.hash.replace(/^#\/?/, ''); return h.split('/'); }
function render() {
  const [a, b, c] = route();
  let html = '', nav = false;
  if (S.role === 'woman' && S.onboarded && !a) { location.replace('#/home'); return; }
  if (S.role === 'cell' && S.responder && !a) { location.replace('#/cell'); return; }
  if (!a) html = vEntry();
  else if (a === 'about') html = vAbout();
  else if (a === 'setup') html = vSetup(Number(b) || 1);
  else if (a === 'home') { html = vHome(); nav = true; }
  else if (a === 'test') { html = vTest(); nav = true; }
  else if (a === 'settings') { html = b ? vSettingsSection(b) : vSettings(); nav = !b; }
  else if (a === 'alert') html = vAlert(b);
  else if (a === 'history') { html = vHistory(); }
  else if (a === 'cell') html = !S.responder || b === 'join' ? vCellJoin() : b === 'a' ? vCellAlert(c) : b === 'share' ? vCellShare() : vCellDash();
  else html = vEntry();
  const app = $('#app');
  const focusId = document.activeElement?.id; const selStart = document.activeElement?.selectionStart;
  app.innerHTML = html + (nav ? vNav(a) : '');
  app.classList.toggle('has-nav', nav);
  if (focusId) { const f = document.getElementById(focusId); if (f) { f.focus(); try { f.setSelectionRange(selStart, selStart); } catch {} } }
  for (const fn of afterRender.splice(0)) fn();
}
const afterRender = [];
window.addEventListener('hashchange', () => { R.practice && stopPractice(); stopScan(); render(); window.scrollTo(0, 0); });

// live patching without full re-render (keeps hold gestures intact)
function refreshLive() {
  const h = $('#heard'); if (h) h.textContent = liveHeard();
  const s = $('#voiceSub'); if (s) s.innerHTML = voiceSub();
  const orb = $('.orb'); if (orb) orb.classList.toggle('paused', R.speech.status !== 'listening');
  const rg = $('#readyGrid'); if (rg) rg.innerHTML = readyItems();
  const pr = $('#practiceOut'); if (pr) pr.innerHTML = practiceOut();
  const ac = $('#aiCard'); if (ac && ac.dataset.sig !== aiSig()) ac.outerHTML = aiCard().replace(/^[\s\S]*?(<div class="card ai-card")/, '$1');
  if (R.pocket) drawLayer();
}
function liveHeard() {
  if (!S.speech.showHeard || R.speech.status !== 'listening' || !R.speech.heard) return '';
  return '“' + R.speech.heard + '”';
}

// ---------------------------------------------------------------- views: entry & about
function vEntry() {
  return `<div class="entry-hero"><div class="logo">${LOGO}</div><h1>Artemis</h1><p class="muted" style="max-width:300px">Say your phrase or hold SOS. Your people and your safety cell are alerted with your location.</p></div>
  <div class="stack">
    <button class="choice" data-act="chooseWoman"><span class="ic">${I.shield}</span><span class="grow"><h3>I want protection</h3><p class="muted small">Set up your contacts, safety cell and SOS phrase</p></span></button>
    <button class="choice" data-act="chooseCell"><span class="ic alt">${I.radio}</span><span class="grow"><h3>I’m a safety cell responder</h3><p class="muted small">Receive and acknowledge alerts</p></span></button>
  </div>
  <button class="linkbtn" data-act="go" data-arg="#/about">What works today, and what doesn’t</button>
  ${!NATIVE ? `<a class="dl" href="/artemis.apk" download>${I.phone}<span class="grow"><b>Android app</b><span class="muted small" style="display:block">Download the APK · sends SMS automatically</span></span>${I.share.replace('M16 6l-4-4-4 4M12 2v13', 'M8 11l4 4 4-4M12 15V2')}</a>` : ''}
  <p class="muted tiny center" style="margin-top:auto">Artemis does not contact police automatically. In immediate danger, call 112.</p>`;
}
function vAbout() {
  return `${topbar('How Artemis works', true)}
  <div class="card cap green"><h3>Working in this prototype</h3><ul>
    <li><b>Voice-triggered SOS while Artemis is open on screen.</b> Your phrase is matched on your phone. Speech-to-text is on-device where the browser supports it; otherwise only with your consent through the browser’s speech service.</li>
    <li><b>Pocket screen</b> keeps Artemis in the foreground with a black screen and the display awake, so listening continues while the phone is in a pocket or bag.</li>
    <li><b>On-device AI distress detection.</b> YAMNet, an open-source sound model, runs on your phone while Safe Mode is on and starts the SOS countdown when it hears screaming, shouting, crying or glass breaking. No audio leaves the phone.</li>
    <li><b>Offline voice recognition.</b> Your SOS phrase is recognised by a Vosk speech model inside Artemis (English and Hindi), without internet or Google’s speech service.</li>
    <li><b>Fall and struggle detection.</b> Motion sensors notice a sudden fall, violent shaking or a snatch and start the countdown.</li>
    <li><b>Incident summary for responders</b>, written on her phone from these signals, her movement and battery: for example “Screaming detected; moving fast in a vehicle heading north”.</li>
    <li><b>Privacy:</b> nothing is recorded. In the Android app, data is encrypted with the phone’s Keystore. PINs are stored as salted hashes. Alerts can be deleted from the relay, and the relay deletes them after 7 days.</li>
    <li><b>Hold-to-send manual SOS</b> that works without voice or internet.</li>
    <li><b>Location</b> from GPS, with last-known fallback, a Google Maps link and live updates during an alert.</li>
    <li><b>SMS</b>: in the Android app, Artemis sends the SOS text itself and shows Android’s real sent and delivered reports. On the web, your messaging app opens with recipients and text filled in, and you tap Send.</li>
    <li><b>Relay to the safety cell</b>: alerts appear on the responder’s dashboard on another phone. You see when it reached the dashboard and when they acknowledge.</li>
    <li><b>Live tracking link</b> in the SMS lets trusted contacts see your location and reply “I’m responding”.</li>
    <li>Offline queue, cancel countdown for accidental triggers, safety PIN and a silent duress PIN.</li></ul></div>
  <div class="card cap amber"><h3>Limits of a web app</h3><ul>
    <li><b>No listening when Artemis is in the background,</b> minimised, or the screen is locked. Browsers stop the microphone. Artemis tells you how long listening was paused.</li>
    <li><b>On the web, SMS can’t be sent silently.</b> You must tap Send, and Artemis only shows what you confirm. The Android app sends automatically once you allow SMS.</li>
    <li>In the Android app, voice uses Android’s speech recognizer. Some phones play a short sound each time listening restarts.</li>
    <li>Chrome on Android may not offer on-device speech yet. Then speech is processed by the browser’s provider (Google) while Safe Mode is on.</li>
    <li>Voice, sound and motion detection also stop when Artemis is off screen. Pocket screen keeps them running.</li>
    <li>For languages other than English and Hindi, voice uses the phone’s speech service, which needs the microphone to itself, so sound detection pauses.</li>
    <li>Fall detection can react to the phone being dropped, and running can look like a struggle at high sensitivity. The countdown lets you cancel.</li>
    <li>The sound model can mistake TV, games or children playing for distress. The countdown lets you cancel.</li>
    <li>The responder dashboard must be open to ring. There are no push notifications yet.</li>
    <li>The relay runs on this prototype server. It isn’t a production emergency service.</li>
    <li>The demo access code doesn’t verify a responder’s identity or organisation.</li></ul></div>
  <div class="card cap"><h3>Simulated</h3><ul><li>Nothing in the alert path. Test alerts travel the same real path and are clearly labelled TEST for everyone.</li></ul></div>
  <div class="card cap"><h3>Next, as a native Android app</h3><ul>
    <li>Foreground service with an on-device wake-phrase model, so the phrase works with the screen off.</li>
    <li>A permanent relay server, so the app doesn’t depend on this prototype host.</li>
    <li>Push notifications to responders, verified safety cell organisations, and power-button or wearable triggers.</li>
    <li>Hand-off to India’s 112 emergency response system where integration is permitted.</li></ul></div>`;
}
function topbar(title, back, extra = '') { return `<div class="topbar">${back ? `<button class="iconbtn" data-act="back" aria-label="Back">${I.back}</button>` : ''}<h2>${esc(title)}</h2>${extra}</div>`; }

// ---------------------------------------------------------------- views: setup
const SETUP = ['You', 'Trusted contacts', 'Safety cell', 'SOS phrase', 'Permissions', 'Safety PIN'];
const SETUP_SUB = ['Shown to the people who help you', 'They get your SOS by text message', 'The responders who watch for your alerts', 'The words that trigger SOS hands-free', 'What Artemis needs from your phone', 'Stop anyone else switching Artemis off'];
const SETUP_IC = () => [I.person, I.users, I.radio, I.mic, I.shield, I.shieldOn];
function vSetup(step) {
  const bar = `<div class="steps">${SETUP.map((_, i) => `<i class="${i < step ? 'on' : ''}"></i>`).join('')}</div>`;
  const body = [null, secProfile, secContacts, secCell, secPhrase, secPerms, secPins][step]();
  const last = step === SETUP.length;
  return `<div class="topbar">${step > 1 ? `<button class="iconbtn" data-act="back" aria-label="Back">${I.back}</button>` : ''}<div class="grow">${bar}</div><span class="small muted">${step}/${SETUP.length}</span></div>
  <div class="step-head"><div class="step-ic">${SETUP_IC()[step - 1]}</div><div><h2>${SETUP[step - 1]}</h2><p class="muted small">${SETUP_SUB[step - 1]}</p></div></div>
  ${body}
  <div class="sticky-foot">
    <button class="btn primary xl block" data-act="setupNext" data-arg="${step}">${last ? 'Finish setup' : 'Continue'}</button>
    ${step === 1 ? '<p class="tiny muted center" style="margin-top:8px">Saved on this phone only</p>' : ''}
  </div>`;
}
function setupError(step) {
  if (step === 1 && !S.profile.name.trim()) return 'Enter your name so responders know who needs help.';
  if (step === 2) {
    const good = S.contacts.filter((c) => validPhone(c.phone));
    if (!good.length && !validPhone(S.cell.phone)) return 'Add at least one contact with a phone number.';
    if (S.contacts.some((c) => c.phone && !validPhone(c.phone))) return 'One of the phone numbers looks incomplete.';
  }
  if (step === 3 && !validPhone(S.cell.phone)) return 'Enter the safety cell’s phone number.';
  if (step === 4) { const st = phraseCheck(S.phrase.text); if (st.unknown?.length) return 'Your phrase has words offline voice can’t recognise. Pick a tested phrase.'; if (st.level === 'none' || st.level === 'weak') return 'Choose a more distinctive phrase.'; }
  if (step === 6) {
    const p = R.pinDraft, d = R.duressDraft;
    if (p && !/^\d{4,6}$/.test(p)) return 'Safety PIN must be 4–6 digits.';
    if (d && !/^\d{4,6}$/.test(d)) return 'Duress PIN must be 4–6 digits.';
    if (d && !p && !S.pinH) return 'Set a safety PIN before a duress PIN.';
    if (d && p && d === p) return 'Duress PIN must be different from your safety PIN.';
    if (/^(\d)\1+$|^(0123|1234|2345|3456|4567|5678|6789|9876|8765|4321)/.test(p || '')) return 'Choose a less obvious PIN than ' + p + '.';
  }
  return '';
}
async function commitPins() {
  if (R.pinDraft) S.pinH = await hashPin(R.pinDraft);
  if (R.duressDraft) S.duressH = await hashPin(R.duressDraft);
  R.pinDraft = ''; R.duressDraft = ''; persist();
}
function secProfile() {
  return `<div class="stack">
    <label class="field">Your name<input type="text" id="f-name" data-bind="profile.name" value="${esc(S.profile.name)}" autocomplete="name" placeholder="e.g. Ananya Sharma"></label>
    <label class="field">Your phone number<input type="tel" id="f-phone" data-bind="profile.phone" value="${esc(S.profile.phone)}" autocomplete="tel" placeholder="+91 98765 43210"></label>
    <label class="field">Details for responders (optional)<textarea id="f-note" data-bind="profile.note" placeholder="e.g. Blood group B+, usually travels by metro">${esc(S.profile.note)}</textarea></label>
    <p class="muted tiny">These details are included in your SOS message.</p></div>`;
}
function secContacts() {
  return `<div class="stack">${S.contacts.map((c, i) => `<div class="card tight stack">
      <div class="row between"><b class="small">Contact ${i + 1}</b>${S.contacts.length > 1 ? `<button class="linkbtn" style="color:var(--muted)" data-act="delContact" data-arg="${i}">Remove</button>` : ''}</div>
      <input type="text" id="c-n-${i}" data-bind="contacts.${i}.name" value="${esc(c.name)}" placeholder="Name">
      <input type="tel" id="c-p-${i}" data-bind="contacts.${i}.phone" value="${esc(c.phone)}" placeholder="Phone number with country code"></div>`).join('')}
    ${S.contacts.length < 5 ? `<button class="btn block" data-act="addContact">${I.plus} Add contact</button>` : ''}
    <p class="muted tiny">They don’t need Artemis installed.</p></div>`;
}
function secCell() {
  const linked = !!S.cell.id;
  return `<div class="stack">
    ${linked ? `<div class="card green stack"><div class="row between"><div><b>${esc(S.cell.name)}</b>${S.cell.org ? `<p class="muted small">${esc(S.cell.org)}</p>` : ''}</div><span class="chip ok"><span class="dot"></span>Linked</span></div>
      <p class="small">Your alerts also go live to this cell’s Artemis dashboard. You’ll see when they acknowledge.</p>
      <p class="tiny muted">Cell ID <span class="mono">${esc(S.cell.id)}</span> · demo cell, not officially verified</p>
      <button class="btn sm" data-act="unlinkCell">Unlink</button></div>`
    : `<div class="card stack"><h3>Link the cell’s dashboard</h3>
      <p class="muted small">Scan the QR on the responder’s Artemis, or type their Cell ID. Without this the cell only gets your SMS.</p>
      <div class="row"><input type="text" id="f-cellid" placeholder="CELL-XXXXXXXX" value="${esc(R.cellIdDraft || '')}" data-local="cellIdDraft" style="text-transform:uppercase" class="mono"><button class="btn" data-act="linkCell">Link</button></div>
      <button class="btn block" data-act="scanCell">${I.qr} Scan cell QR</button>
      <div id="scanBox"></div></div>`}
    <label class="field">Safety cell phone number (for SMS)<input type="tel" id="f-cellphone" data-bind="cell.phone" value="${esc(S.cell.phone)}" placeholder="Number that receives SOS texts"></label>
    ${!linked ? `<label class="field">Safety cell name (optional)<input type="text" id="f-cellname" data-bind="cell.name" value="${esc(S.cell.name)}" placeholder="e.g. Hostel safety desk"></label>` : ''}
    </div>`;
}
function secPhrase() {
  const st = phraseCheck(S.phrase.text);
  const col = { none: 'var(--line)', weak: 'var(--red)', fair: 'var(--amber)', strong: 'var(--green)' }[st.level];
  const tab = R.phraseTab || (OfflineVoice.key(S.phrase.lang) === 'hi' ? 'hi' : 'en');
  const list = TESTED_PHRASES.map((p, i) => ({ ...p, i })).filter((p) => (p.lang === 'hi-IN' ? 'hi' : 'en') === tab);
  return `<div class="stack">
    <div class="stack" style="gap:8px">
      <div class="row between"><h3>Pick a tested phrase</h3>
        <div class="seg"><button class="${tab === 'en' ? 'on' : ''}" data-act="phraseTab" data-arg="en">English</button><button class="${tab === 'hi' ? 'on' : ''}" data-act="phraseTab" data-arg="hi">हिन्दी</button></div></div>
      <p class="muted small">Recognised best by offline voice. Say it like a normal sentence.</p>
      <div class="phrase-list">${list.map((p) => `<button class="phrase-opt ${normPhrase(S.phrase.text) === normPhrase(p.t) ? 'on' : ''}" data-act="pickPhrase" data-arg="${p.i}"><b>${esc(p.t)}</b>${p.say ? `<span class="tiny muted">${esc(p.say)}</span>` : ''}</button>`).join('')}</div>
    </div>
    <label class="field">Or write your own<input type="text" id="f-phrase" data-bind="phrase.text" data-rerender="phraseMeter" value="${esc(S.phrase.text)}" placeholder="Type your phrase" autocomplete="off"></label>
    <div id="phraseMeter">${phraseMeter(st, col)}</div>
    <div class="row wrap" style="gap:8px">
      <label class="field grow">Language<select id="f-lang" data-bind="phrase.lang" data-change="langChanged">${[['en-IN', 'English (India)'], ['en-US', 'English (US)'], ['en-GB', 'English (UK)'], ['hi-IN', 'हिन्दी (Hindi)'], ['ta-IN', 'தமிழ் (Tamil)'], ['te-IN', 'తెలుగు (Telugu)'], ['bn-IN', 'বাংলা (Bengali)'], ['mr-IN', 'मराठी (Marathi)']].map(([v, l]) => `<option value="${v}" ${S.phrase.lang === v ? 'selected' : ''}>${l}</option>`).join('')}</select></label>
      <label class="field grow">Sensitivity<select id="f-sens" data-bind="phrase.sensitivity">${[['strict', 'Strict'], ['balanced', 'Balanced'], ['sensitive', 'Sensitive']].map(([v, l]) => `<option value="${v}" ${S.phrase.sensitivity === v ? 'selected' : ''}>${l}</option>`).join('')}</select></label>
    </div>
    <div class="card stack"><div class="row between"><h3>Practice</h3>${S.phrase.variants.length ? `<span class="chip">${S.phrase.variants.length} saved</span>` : ''}</div>
      <p class="muted small">Say your phrase. Artemis checks it’s recognised, and remembers how it heard you to improve matching.</p>
      <div id="practiceOut">${practiceOut()}</div>
      <button class="btn block" data-act="practice" ${S.phrase.text ? '' : 'disabled'}>${I.mic} ${R.practice ? 'Stop' : 'Say it now'}</button>
      ${S.phrase.variants.length ? `<button class="linkbtn" style="color:var(--muted)" data-act="clearVariants">Forget saved recordings</button>` : ''}
    </div></div>`;
}
function phraseMeter(st, col) {
  if (st.level === 'none') return '';
  return `<div class="stack" style="gap:6px"><div class="row between small"><span class="muted">Distinctiveness</span><b style="color:${col}">${st.level[0].toUpperCase() + st.level.slice(1)}</b></div>
    <div class="meter"><i style="width:${st.score}%;background:${col}"></i></div>
    ${st.issues.map((x) => `<p class="small" style="color:var(--amber)">${esc(x)}</p>`).join('')}</div>`;
}
function practiceOut() {
  const p = R.practice;
  const reason = !chooseEngine() ? voiceBlockReason() : '';
  if (!p) return reason ? `<p class="small" style="color:var(--amber)">${esc(reason)} <a href="#/setup/5" data-act="go" data-arg="${S.onboarded ? '#/settings/perms' : '#/setup/5'}">Fix</a></p>` : '';
  if (p.error) return `<p class="small" style="color:#ff8a8d">${esc(p.error)}</p>`;
  if (!p.best) return `<p class="small"><span class="chip ok"><span class="dot"></span>Listening…</span></p>`;
  const th = THRESH[S.phrase.sensitivity] || THRESH.balanced;
  const pass = p.best.score >= th;
  return `<div class="stack" style="gap:6px"><p class="small">Heard: “${esc(p.best.text)}”</p>
    <p class="small"><b style="color:${pass ? 'var(--green)' : 'var(--amber)'}">${Math.round(p.best.score * 100)}% match</b> · ${pass ? 'This would trigger SOS' : 'Not enough to trigger'} (needs ${Math.round(th * 100)}%)</p>
    ${p.saved ? '<p class="small muted">Saved to improve matching.</p>' : ''}</div>`;
}
function secPerms() {
  const st = (s) => s === 'granted' ? '<span class="chip ok"><span class="dot"></span>Allowed</span>' : s === 'denied' ? '<span class="chip bad"><span class="dot"></span>Blocked</span>' : s === 'asking' ? '<span class="chip">Asking…</span>' : '<span class="chip warn"><span class="dot"></span>Not yet</span>';
  const loc = R.cap.local;
  const offline = chooseEngine() === 'offline';
  const voice = offline ? '<span class="chip ok"><span class="dot"></span>Offline</span>' : !R.cap.supported ? '<span class="chip bad">Not supported</span>'
    : loc === 'available' ? '<span class="chip ok"><span class="dot"></span>On-device</span>'
    : S.speech.cloudConsent ? '<span class="chip warn"><span class="dot"></span>Browser service</span>' : '<span class="chip warn"><span class="dot"></span>Needs choice</span>';
  const anyDenied = R.perms.geo === 'denied' || R.perms.mic === 'denied';
  return `<div class="stack">
    <div class="card stack"><div class="row between"><div class="row">${I.pin}<h3>Location</h3></div>${st(R.perms.geo)}</div>
      <p class="muted small">Read only when Safe Mode is on or an alert is active, to put your position in the SOS.</p>
      ${R.perms.geo !== 'granted' ? `<button class="btn block" data-act="reqGeo">Allow location</button>` : R.lastFix ? `<p class="tiny muted">Last fix ±${R.lastFix.acc} m, ${ago(R.lastFix.ts)}</p>` : ''}</div>
    <div class="card stack"><div class="row between"><div class="row">${I.mic}<h3>Microphone</h3></div>${st(R.perms.mic)}</div>
      <p class="muted small">Used only while Safe Mode is on and Artemis is on screen, to listen for your phrase and distress sounds. Audio is analysed in memory and never recorded, saved or uploaded.</p>
      ${R.perms.mic !== 'granted' ? `<button class="btn block" data-act="reqMic">Allow microphone</button>` : ''}</div>
    ${SMS_CAP ? `<div class="card stack"><div class="row between"><div class="row">${I.msg}<h3>SMS</h3></div>${st(R.perms.sms)}</div>
      <p class="muted small">Lets Artemis send your SOS text itself, even when the phrase is heard with the phone in your pocket. You get real sent and delivered reports. Standard SMS charges apply.</p>
      ${R.perms.sms !== 'granted' ? `<button class="btn block" data-act="reqSms">Allow SMS</button>` : ''}</div>` : ''}
    <div class="card stack"><div class="row between"><h3>Voice recognition</h3>${voice}</div>
      ${offline ? `<p class="muted small">Your phrase is recognised by a speech model inside Artemis. No internet needed, and audio never leaves this phone.</p>`
      : !R.cap.supported ? `<p class="muted small">This browser can’t recognise speech. Manual SOS still works. Chrome on Android supports voice.</p>`
      : loc === 'available' ? `<p class="muted small">Speech is turned into text on this phone. Audio isn’t sent anywhere.</p>`
      : `${loc === 'downloadable' || loc === 'downloading' ? `<p class="muted small">This browser can recognise speech on-device after a one-time language download.</p><button class="btn block" data-act="installSpeech">${loc === 'downloading' ? 'Downloading…' : 'Download on-device voice'}</button><hr>` : `<p class="muted small">On-device speech isn’t available in this browser yet.</p>`}
        <label class="check"><input type="checkbox" id="f-cloud" data-bind="speech.cloudConsent" ${S.speech.cloudConsent ? 'checked' : ''}><span class="small">${NATIVE ? 'Use Android’s speech service while Safe Mode is on. It may send audio to Google for transcription when no offline language pack is installed.' : 'Use the browser’s speech service while Safe Mode is on. Audio is sent to the browser’s provider (Google in Chrome) for transcription.'} Phrase matching still happens on this phone.</span></label>`}
    </div>
    ${anyDenied && inFrame ? `<div class="banner warn">${I.info}<span>If no permission prompt appears, open Artemis in its own browser tab: <a href="${esc(location.origin)}/" target="_blank" rel="noopener">open full app</a>.</span></div>` : ''}
  </div>`;
}
function secAI() {
  const sel = (bind, opts) => `<select data-bind="${bind}">${opts.map(([v, l]) => `<option value="${v}" ${getPath(bind) == v ? 'selected' : ''}>${l}</option>`).join('')}</select>`;
  const offKey = OfflineVoice.key(S.phrase.lang);
  return `<div class="stack">
    <div class="card stack">
      <label class="check"><input type="checkbox" data-bind="speech.offline" ${S.speech.offline !== false ? 'checked' : ''} ${offKey ? '' : 'disabled'}><span><b>Offline voice recognition</b><span class="muted small" style="display:block">${offKey ? 'Your SOS phrase is recognised by a speech model inside Artemis. Works without internet and shares the microphone with sound detection.' : 'Available for English and Hindi. Your current language uses ' + esc(engineName(chooseEngine()) || 'no speech engine') + ', and sound detection pauses while it listens.'}</span></span></label>
    </div>
    <div class="card stack">
      <label class="check"><input type="checkbox" data-bind="ai.sound" ${S.ai.sound ? 'checked' : ''}><span><b>Distress sound detection</b><span class="muted small" style="display:block">Listens for screaming, shouting, crying or glass breaking, then starts the SOS countdown. During an alert it notes what it hears for responders, as words only.</span></span></label>
      ${S.ai.sound ? `<label class="field">Sensitivity${sel('ai.soundSensitivity', [['strict', 'Low · only clear screams'], ['balanced', 'Balanced'], ['sensitive', 'High · more false alarms']])}</label>` : ''}
    </div>
    <div class="card stack">
      <label class="check"><input type="checkbox" data-bind="ai.motion" ${S.ai.motion ? 'checked' : ''}><span><b>Fall & struggle detection</b><span class="muted small" style="display:block">Motion sensors detect a sudden fall, violent shaking or the phone being snatched, then start the SOS countdown.</span></span></label>
      ${S.ai.motion ? `<label class="field">Sensitivity${sel('ai.motionSensitivity', [['strict', 'Low · only hard falls and violent shaking'], ['balanced', 'Balanced'], ['sensitive', 'High · may react to running']])}</label>` : ''}
    </div>
    <div class="card stack"><b>Incident summary</b><p class="muted small">When an alert is sent, Artemis writes a short summary for responders from these signals, your movement and battery level. For example: “Screaming detected; moving fast in a vehicle.”</p></div>
    <p class="muted tiny">Models: Vosk speech (Alpha Cephei) and YAMNet sounds (Google), both open source, running on this phone. No API keys or cloud AI.</p>
  </div>`;
}
function secPrivacy() {
  const n = S.alerts.filter((a) => a.status !== 'hidden').length;
  return `<div class="stack">
    <div class="card stack"><b>What Artemis keeps</b>
      <p class="muted small">${NATIVE ? 'Your details, contacts, phrase and alert history are encrypted on this phone with a key held by Android Keystore.' : 'Your details, contacts, phrase and alert history stay in this browser on this phone.'} PINs are stored only as salted hashes.</p>
      <p class="muted small">Microphone audio and motion data are analysed in memory and thrown away. Only labels like “screaming heard” are kept, and only during an alert.</p>
      <p class="muted small">The relay gets your name, phone and location only when you send an alert, and deletes alerts after 7 days.</p></div>
    <label class="field">Keep alert history on this phone for<select data-bind="keepDays" data-num="1">${[[1, '1 day'], [7, '7 days'], [30, '30 days'], [90, '90 days']].map(([v, l]) => `<option value="${v}" ${Number(S.keepDays) === v ? 'selected' : ''}>${l}</option>`).join('')}</select></label>
    ${NATIVE ? `<label class="check"><input type="checkbox" data-bind="privacyScreen" ${S.privacyScreen ? 'checked' : ''}><span class="small"><b>Privacy screen.</b> Hide Artemis in the recent-apps view and block screenshots and screen recording.</span></label>` : ''}
    <p class="muted small">${n} alert${n === 1 ? '' : 's'} on this phone. Open one from Alert history to delete it from the phone and the relay.</p>
    <button class="btn ghost block" style="color:#ff8a8d" data-act="eraseAll">Erase all Artemis data</button>
  </div>`;
}
function secPins() {
  return `<div class="stack">
    <p class="muted small">A safety PIN stops someone else turning off Safe Mode or ending your alert.</p>
    <label class="field">Safety PIN (optional, 4–6 digits)<input type="password" inputmode="numeric" id="f-pin" data-local="pinDraft" value="${esc(R.pinDraft)}" maxlength="6" autocomplete="off" placeholder="${S.pinH ? 'PIN is set · type a new one to change' : ''}"></label>
    <label class="field">Duress PIN (optional)<input type="password" inputmode="numeric" id="f-duress" data-local="duressDraft" value="${esc(R.duressDraft)}" maxlength="6" autocomplete="off" placeholder="${S.duressH ? 'Duress PIN is set · type to change' : ''}"></label>
    ${S.pinH || S.duressH ? `<button class="btn ghost block" data-act="removePins">Remove PINs</button>` : ''}
    <p class="muted tiny">PINs are stored only as a salted hash, never in plain text.</p>
    <p class="muted tiny">If you’re forced to turn Artemis off, enter the duress PIN. It looks like a normal stop, but silently alerts your linked safety cell with your location.${S.cell.id ? '' : ' Requires a linked safety cell.'}</p>
    <label class="field">Countdown after your phrase is heard<select id="f-cd" data-bind="countdown" data-num="1">${[0, 5, 8, 10, 15].map((n) => `<option value="${n}" ${Number(S.countdown) === n ? 'selected' : ''}>${n ? n + ' seconds to cancel' : 'Send immediately'}</option>`).join('')}</select></label>
    <label class="field">Emergency number<input type="tel" id="f-emerg" data-bind="emergencyNumber" value="${esc(S.emergencyNumber)}"></label>
    ${SMS_CAP ? `<label class="check"><input type="checkbox" id="f-autosms" data-bind="autoSms" ${S.autoSms ? 'checked' : ''}><span class="small">Send SOS texts automatically from this phone${R.perms.sms === 'granted' ? '' : ' (needs SMS permission)'}</span></label>` : ''}
    ${NATIVE ? `<label class="field">Relay server<input type="text" id="f-relayurl" data-bind="relayUrl" value="${esc(S.relayUrl === SITE ? '' : S.relayUrl)}" placeholder="${esc(DEFAULT_RELAY)}" autocapitalize="off" autocomplete="off"></label>
    <p class="muted tiny">Leave blank to use the encrypted cloud relay. Only ciphertext passes through ntfy.sh; messages expire there after 12 hours.</p>` : ''}
    <label class="check"><input type="checkbox" id="f-relay" data-bind="relayShare" ${S.relayShare ? 'checked' : ''}><span class="small">Include a live tracking link in SOS texts. Your name and location are sent to the Artemis relay for the alert.</span></label>
  </div>`;
}

// ---------------------------------------------------------------- views: woman home
function voiceSub() {
  if (!S.safe.active) return 'Turn on before you travel';
  if (S.safe.voicePaused) return 'Voice paused. Manual SOS still works.';
  const st = R.speech.status;
  if (st === 'listening' && R.speech.warn) return esc(R.speech.warn);
  if (st === 'listening') return `${I.mic.replace('width="24" height="24"', 'width="15" height="15"')} Listening for your phrase · ${engineName(R.speech.engine)}`;
  if (st === 'starting' || st === 'retrying') return esc((R.speech.engine === 'offline' || chooseEngine() === 'offline') && OfflineVoice.label(S.phrase.lang) || 'Starting microphone…');
  if (st === 'blocked') return esc(voiceBlockReason());
  if (st === 'error') return esc(R.speech.error || 'Voice unavailable');
  if (st === 'detected') return 'Phrase detected';
  if (st === 'paused-bg') return 'Paused while Artemis was off screen';
  return 'Voice not listening';
}
function readyItems() {
  const items = [];
  const geo = R.perms.geo === 'denied' ? ['bad', 'Blocked'] : R.lastFix ? ['ok', `±${R.lastFix.acc} m · ${ago(R.lastFix.ts)}`] : R.perms.geo === 'granted' ? ['warn', S.safe.active ? 'Finding…' : 'Allowed'] : ['warn', 'Not allowed yet'];
  items.push(['Location', ...geo]);
  const eng = chooseEngine();
  const en = { offline: 'Offline', local: 'On-device', cloud: 'Speech service' };
  items.push(['Voice', ...(R.speech.status === 'listening' ? ['ok', en[R.speech.engine]] : eng ? ['ok', en[eng] + ' ready'] : ['bad', 'Unavailable'])]);
  items.push(['Safety cell', ...(S.cell.id ? ['ok', 'Linked · SMS'] : S.cell.phone ? ['warn', 'SMS only'] : ['bad', 'Not set'])]);
  const n = recipients().length;
  if (SMS_CAP && S.autoSms && R.perms.sms === 'granted') items.push(['SMS', n ? 'ok' : 'bad', n ? `Auto-sends to ${n}` : 'No numbers']);
  else items.push(['SMS', n ? 'ok' : 'bad', n ? `${n} number${n === 1 ? '' : 's'} · you tap Send` : 'No numbers']);
  items.push(['Relay', ...(R.relayOnline === false || !navigator.onLine ? ['warn', 'Offline · queued'] : R.relayOnline ? ['ok', 'Online'] : ['', 'Checking'])]);
  if (S.safe.active) items.push(['Screen', ...(R.wake === 'on' ? ['ok', 'Kept awake'] : R.wake === 'unsupported' ? ['warn', 'May sleep'] : ['warn', 'May sleep'])]);
  return items.map(([t, cls, s]) => `<div class="ready ${cls}"><span class="ind"></span><div><b>${t}</b><span>${esc(s)}</span></div></div>`).join('');
}
function vHome() {
  const on = S.safe.active;
  const active = S.alerts.find((a) => a.status === 'active');
  const notices = [];
  if (R.notice) notices.push(`<div class="banner warn">${I.info}<span class="grow">${esc(R.notice)}</span><button class="iconbtn" style="width:32px;height:32px" data-act="dismissNotice" aria-label="Dismiss">${I.x}</button></div>`);
  if (!navigator.onLine) notices.push(`<div class="banner warn">${I.info}<span>No internet. SOS texts still work over the mobile network. Relay alerts will send when you’re back online.</span></div>`);
  const first = (S.profile.name || '').trim().split(/\s+/)[0];
  const initials = (n) => (n || '?').trim().split(/\s+/).map((x) => x[0]).join('').slice(0, 2).toUpperCase();
  const who = recipients().map((r) => `<span class="p"><span class="avatar ${r.kind === 'cell' ? 'cell' : ''}">${r.kind === 'cell' ? I.radio.replace(/width="24" height="24"/, 'width="15" height="15"') : esc(initials(r.name))}</span>${esc(r.name)}</span>`).join('');
  const listening = on && R.speech.status === 'listening';
  return `<div class="greet"><div><p class="muted small">${first ? 'Hi ' + esc(first) : 'Artemis'}</p><h2>${on ? 'You’re protected' : 'Ready when you are'}</h2></div>
    <span class="pill ${on ? 'on' : ''}">${listening ? '<span class="wave"><i></i><i></i><i></i><i></i><i></i></span>' : '<span class="dot"></span>'}${on ? 'Safe Mode' : 'Off'}</span></div>
  ${notices.join('')}
  ${active ? `<button class="list-item new" data-act="go" data-arg="#/alert/${active.id}"><span class="badge red">${active.test ? 'Test' : 'SOS'}</span><span class="grow"><b>Alert in progress</b><span class="muted small" style="display:block">${active.ref} · ${ago(active.createdAt)}</span></span>${I.back.replace('M15 18l-6-6 6-6', 'M9 18l6-6-6-6')}</button>` : ''}
  <section class="status-hero ${on ? 'on' : ''}">
    <div class="orb ${on && R.speech.status !== 'listening' ? 'paused' : ''}">${on ? I.shieldOn : I.shield}</div>
    <div class="center"><div class="status-label">${on ? 'Safe Mode is on' : 'Safe Mode is off'}</div>
      <p class="muted small row" id="voiceSub" style="justify-content:center;gap:6px;margin-top:4px">${voiceSub()}</p>
      ${on ? `<p class="tiny muted" style="margin-top:4px">On for <span id="safeTimer">${dur(Date.now() - S.safe.since)}</span></p>` : ''}</div>
    <div class="heard" id="heard">${esc(liveHeard())}</div>
    ${on ? `<div class="row" style="width:100%">
        <button class="btn grow" data-act="pocket">${I.moon} Pocket</button>
        <button class="btn grow" data-act="toggleVoice">${S.safe.voicePaused ? I.mic + ' Resume voice' : I.micOff + ' Stop mic'}</button></div>
        ${hasPin() ? `<button class="btn block ghost" data-act="deactivate">Turn off Safe Mode</button>` : `<button class="btn block ghost hold" data-hold="deactivateNow" data-ms="1200"><span class="fill"></span>Hold to turn off Safe Mode</button>`}`
      : `<button class="btn primary xl block" data-act="activate">Activate Safe Mode</button>`}
  </section>
  ${aiCard()}
  <div class="sos-wrap">
    <button class="sos-btn" data-hold="manualSOS" data-ms="1500" aria-label="Hold for one and a half seconds to send SOS">
      <svg class="prog" viewBox="0 0 188 188"><circle cx="94" cy="94" r="90" stroke-dasharray="${2 * Math.PI * 90}" stroke-dashoffset="${2 * Math.PI * 90}"/></svg>SOS<small>Hold to send</small></button>
  </div>
  ${listening ? `<p class="muted tiny center">Keep Artemis open. Listening stops if you switch apps or lock the screen. Use Pocket screen instead.</p>` : ''}
  ${who ? `<p class="section-label">Your SOS goes to</p><div class="who">${who}</div>` : ''}
  <p class="section-label">Readiness</p>
  <div class="ready-grid" id="readyGrid">${readyItems()}</div>`;
}
function aiSoundLine() {
  if (!S.ai.sound) return ['', 'Off'];
  if (!S.safe.active) return ['', 'Ready'];
  if (S.safe.voicePaused) return ['warn', 'Mic paused'];
  const st = Distress.status;
  if (st === 'conflict') return ['warn', 'Needs offline voice'];
  if (st === 'listening') return ['ok', Distress.mode === 'observe' ? 'Noting sounds' : 'Listening'];
  if (st === 'starting') return ['', Distress.model ? 'Starting…' : 'Loading model…'];
  if (st === 'error') return ['bad', Distress.error];
  if (st === 'detected') return ['bad', 'Distress heard'];
  return ['', 'Paused'];
}
function aiVoiceLine() {
  const e = chooseEngine();
  if (!S.phrase.text) return ['bad', 'No phrase'];
  if (!S.safe.active) return e === 'offline' ? ['', 'Offline ready'] : e ? ['', 'Ready'] : ['bad', 'Unavailable'];
  if (S.safe.voicePaused) return ['warn', 'Mic paused'];
  const ld = e === 'offline' && OfflineVoice.label(S.phrase.lang);
  if (ld) return ['', ld.replace('offline voice', 'model')];
  const st = R.speech.status;
  if (st === 'listening' && R.speech.warn) return ['warn', 'Change phrase'];
  if (st === 'listening') return ['ok', e === 'offline' ? 'Listening · offline' : 'Listening'];
  if (st === 'error' || st === 'blocked') return ['bad', 'Not listening'];
  if (st === 'detected') return ['bad', 'Phrase heard'];
  return ['', 'Starting…'];
}
function aiMotionLine() {
  if (!S.ai.motion) return ['', 'Off'];
  if (!Motion.supported()) return ['bad', 'No sensors'];
  if (!S.safe.active) return ['', 'Ready'];
  if (Motion.status === 'error') return ['bad', Motion.error];
  return Motion.status === 'on' ? ['ok', 'Watching'] : ['', 'Off'];
}
function aiSig() { return [aiVoiceLine(), aiSoundLine(), aiMotionLine()].map((x) => x.join(':')).join('|') + Distress.mode; }
function aiCard() {
  const rows = [
    [aiVoiceLine(), '<path d="M12 2a3 3 0 0 0-3 3v6a3 3 0 0 0 6 0V5a3 3 0 0 0-3-3z"/><path d="M19 10v1a7 7 0 0 1-14 0v-1M12 18v4"/>', 'SOS phrase', chooseEngine() === 'offline' ? 'Speech model runs offline on this phone' : 'Speech: ' + (engineName(chooseEngine()) || 'unavailable')],
    [aiSoundLine(), '<path d="M2 12h2M6 8v8M10 5v14M14 8v8M18 10v4M22 12h0"/>', 'Distress sounds', 'Screams, shouting, crying, glass breaking', true],
    [aiMotionLine(), '<path d="M13 4a1.5 1.5 0 1 0 0-.01M7 21l3-6 3 2v5M10 15l-1-5 4-2 3 3 3 1M6 12l3-2"/>', 'Fall & struggle', 'Sudden falls, violent shaking, phone snatched'],
  ];
  return `<p class="section-label">On-device AI</p>
  <div class="card ai-card" id="aiCard" data-sig="${esc(aiSig())}">
    ${rows.map(([[cls, txt], icon, title, sub, meter]) => `<div class="ai-row"><span class="ai-ic">${ic(icon, 20)}</span>
      <div class="grow"><b>${title}</b><span class="muted small" style="display:block">${sub}</span>
      ${meter && S.safe.active && Distress.status === 'listening' ? `<div class="ai-meter"><i id="aiMeter" style="width:${Math.round(Distress.level * 100)}%"></i></div>` : ''}</div>
      <span class="chip ${cls}">${esc(txt)}</span></div>`).join('')}
    ${Distress.status === 'conflict' && S.ai.sound && S.safe.active ? `<p class="tiny muted">Sound AI shares the microphone with offline voice. ${OfflineVoice.key(S.phrase.lang) ? 'Turn on offline voice in Settings → On-device AI.' : 'Offline voice supports English and Hindi.'}</p>` : ''}
    <p class="tiny muted">Runs on this phone. No audio is recorded or uploaded.</p>
  </div>`;
}
function vNav(a) {
  const b = (r, icon, label) => `<button class="${a === r ? 'on' : ''}" data-act="go" data-arg="#/${r}">${icon}${label}</button>`;
  return `<nav class="nav"><div class="in">${b('home', I.home, 'Home')}${b('test', I.test, 'Test')}${b('settings', I.gear, 'Settings')}</div></nav>`;
}

// ---------------------------------------------------------------- views: test
function vTest() {
  const tests = S.alerts.filter((a) => a.test).slice(0, 3);
  return `${topbar('Test before you travel')}
  <div class="card stack"><h3>1 · Phrase check</h3><p class="muted small">Confirm Artemis recognises your phrase in this place.</p>
    <div id="practiceOut">${practiceOut()}</div>
    <button class="btn block" data-act="practice" ${S.phrase.text ? '' : 'disabled'}>${I.mic} ${R.practice ? 'Stop' : 'Say your phrase'}</button></div>
  <div class="card stack"><h3>2 · Full test alert</h3>
    <p class="muted small">Runs the real workflow with a TEST label: location, relay to your safety cell, SMS handoff, and their acknowledgement.</p>
    <button class="btn red block" data-act="runTest">Send test alert</button></div>
  ${tests.length ? `<div class="stack"><h3>Recent tests</h3>${tests.map(alertRow).join('')}</div>` : ''}
  ${S.accidental ? `<p class="muted small">Voice triggers you cancelled: ${S.accidental}. If this is often, choose a more distinctive phrase or Strict sensitivity.</p>` : ''}`;
}
function alertRow(a) {
  const cellAck = a.remote?.acks?.find((x) => x.role === 'cell');
  const st = a.status === 'active' ? '<span class="chip bad"><span class="dot"></span>Active</span>' : cellAck ? '<span class="chip ok">Acknowledged</span>' : '<span class="chip">Ended</span>';
  return `<button class="list-item" data-act="go" data-arg="#/alert/${a.id}"><span class="badge ${a.test ? '' : 'red'}">${a.test ? 'Test' : 'SOS'}</span><span class="grow"><b class="mono small">${a.ref}</b><span class="muted small" style="display:block">${fmtTime(a.createdAt)}</span></span>${st}</button>`;
}
function vHistory() {
  const list = S.alerts.filter((a) => a.status !== 'hidden' && !(a.hiddenActive && a.trigger === 'duress'));
  return `${topbar('Alert history', true)}${list.length ? list.map(alertRow).join('') : '<p class="muted">No alerts yet.</p>'}
  ${list.length ? `<button class="btn ghost block" data-act="clearHistory">Clear history on this phone</button>` : ''}`;
}

// ---------------------------------------------------------------- views: alert status (her phone)
function stepRow(cls, title, sub) { return `<div class="st"><div class="si ${cls}">${cls === 'ok' ? ic('<path d="M20 6L9 17l-5-5"/>', 16) : cls === 'bad' || cls === 'warn' ? '!' : ''}</div><div class="grow"><b>${title}</b>${sub ? `<p class="muted small">${sub}</p>` : ''}</div></div>`; }
function summaryCard(sm, who) {
  if (!sm || !sm.headline) return '';
  return `<div class="card summary stack" style="gap:8px"><div class="row between"><b class="small" style="letter-spacing:.06em;color:var(--amber)">${ic('<path d="M12 3l1.9 4.6L18.5 9l-4.6 1.9L12 15.5l-1.9-4.6L5.5 9l4.6-1.4z"/>', 16)} INCIDENT SUMMARY</b><span class="tiny muted">${ago(sm.at)}</span></div>
    <p><b>${esc(sm.headline)}</b></p>
    ${sm.points?.length ? `<ul class="small">${sm.points.map((x) => `<li>${esc(x)}</li>`).join('')}</ul>` : ''}
    <p class="tiny muted">Generated on ${who} phone from on-device AI signals. Check before acting.</p></div>`;
}
function vAlert(id) {
  const a = S.alerts.find((x) => x.id === id);
  if (!a || a.status === 'hidden') return `${topbar('Alert', true)}<p class="muted">This alert isn’t on this phone.</p>`;
  const recips = recipients();
  const rem = a.remote;
  const seen = rem ? Object.values(rem.seen || {}) : [];
  const acks = rem?.acks || [];
  const activeish = a.status === 'active';
  const trig = a.trigger === 'voice' ? `Voice phrase detected${a.heard ? ` (“${esc(a.heard)}”, ${Math.round(a.score * 100)}% match)` : ''}` : a.trigger === 'test' ? 'Test alert' : a.trigger === 'sound' ? `Distress sound detected · ${esc(a.heard)} (${Math.round(a.score * 100)}%) · on-device AI` : a.trigger === 'fall' || a.trigger === 'struggle' ? `${esc(a.heard || reasonText(a))} · motion sensors` : a.trigger === 'duress' ? 'Duress PIN' : 'Manual SOS';

  const locRow = a.locState === 'ok' ? stepRow('ok', 'Location attached', `±${a.loc.acc} m · <a href="${mapsLink(a.loc)}" target="_blank" rel="noopener">Open map</a>`)
    : a.locState === 'last' ? stepRow('warn', 'Last known location attached', `±${a.loc.acc} m from ${ago(a.loc.ts)} · current position unavailable`)
    : a.locState === 'locating' ? stepRow('wait', 'Getting location…', '')
    : stepRow('bad', 'Sent without location', esc(a.locErr || 'Location unavailable') + ' · <a href="#" data-act="retryLoc" data-arg="' + a.id + '">Try again</a>');

  let relayRows = '';
  if (!a.relayUsed) relayRows = stepRow('', 'Relay off', 'Only SMS is used for this alert.');
  else {
    relayRows += a.relay.state === 'delivered' ? stepRow('ok', 'Received by Artemis relay', fmtClock(a.relay.at))
      : a.relay.state === 'sending' ? stepRow('wait', 'Sending to relay…', '')
      : a.relay.state === 'queued' ? stepRow('warn', 'Waiting for connection', esc(a.relay.err) + '. Retrying automatically. Use SMS now.')
      : stepRow('bad', 'Relay failed', esc(a.relay.err));
    if (S.cell.id || rem?.cellId) {
      relayRows += seen.length ? stepRow('ok', 'Reached safety cell dashboard', seen.map((s) => `${esc(s.name)} at ${fmtClock(s.t)}`).join(', '))
        : stepRow(a.relay.state === 'delivered' && activeish ? 'wait' : '', 'Safety cell dashboard', a.relay.state === 'delivered' ? 'Not opened yet. Their dashboard must be open to receive it.' : 'Pending');
    }
  }
  const ackHtml = acks.length ? acks.map((x) => `<div class="ack"><div class="row between"><b>${esc(x.name)}${x.role === 'cell' ? ` · ${esc(x.org)}` : ' · contact'}</b><span class="tiny muted">${fmtClock(x.t)}</span></div><p class="small">${esc(ackLabel(x))}</p>${x.phone ? `<a class="small" href="tel:${esc(cleanPhone(x.phone))}">Call ${esc(x.phone)}</a>` : ''}</div>`).join('')
    : (a.relayUsed && activeish ? `<p class="muted small">No acknowledgement yet. Responses appear here only when a responder actually replies.</p>` : '');

  const ns = a.sms.state === 'native' ? smsSummary(a) : null;
  const smsRow = ns ? (ns.failed.length ? stepRow('bad', `SMS failed for ${ns.failed.length} of ${ns.total}`, 'Use Send SMS below to try through your messaging app.')
      : ns.sent === ns.total ? stepRow('ok', `SMS sent by your phone to ${ns.total}`, ns.deliv ? `Delivered to ${ns.deliv} of ${ns.total} (carrier report)` : 'Waiting for delivery reports from the network')
      : stepRow('wait', `Sending SMS… ${ns.sent} of ${ns.total}`, ''))
    : a.sms.state === 'confirmed' ? stepRow('ok', 'SMS sent', `You confirmed sending at ${fmtClock(a.sms.at)}. Delivery can’t be checked from the app.`)
    : a.sms.state === 'opened' ? stepRow('warn', 'Messaging app opened', 'Not confirmed. Did the message send?')
    : stepRow('', 'SMS not sent yet', recips.length ? `${recips.length} recipient${recips.length > 1 ? 's' : ''}` : 'No phone numbers set');

  const helper = acks.find((x) => x.role === 'cell') || acks[0];
  const heroCls = !activeish ? '' : helper ? 'help' : a.test ? 'test' : 'wait';
  const heroTitle = !activeish ? 'Alert ended' : helper ? (helper.kind === 'enroute' ? `${esc(helper.name)} is on the way` : `${esc(helper.name)} has responded`) : seen.length ? 'Safety cell has your alert' : a.relay.state === 'delivered' ? 'Alert sent. Waiting for a response' : 'Sending your alert…';
  const smsBtnLabel = ns ? 'Also open messaging app' : a.sms.state === 'idle' ? 'Send SMS' : 'Open SMS again';
  const smsDone = a.sms.state === 'confirmed' || (ns && !ns.failed.length && ns.sent === ns.total);
  return `${topbar(a.test ? 'Test alert' : 'SOS alert', true, `<span class="badge ${a.test ? 'amber' : 'red'}">${a.test ? 'Test' : a.status === 'active' ? 'Active' : 'Ended'}</span>`)}
  <div class="alert-hero ${heroCls}">
    <div class="row">${activeish && !helper ? '<span class="wave"><i></i><i></i><i></i><i></i><i></i></span>' : ''}<span class="big">${heroTitle}</span></div>
    ${helper?.message ? `<p>“${esc(helper.message)}”</p>` : ''}
    <p class="small muted"><span class="mono">${a.ref}</span> · ${fmtTime(a.createdAt)}</p><p class="small muted">${trig}</p></div>
  ${activeish || !smsDone ? `<div class="stack">
    ${recips.length ? `<a class="btn ${smsDone ? '' : 'red xl'} block" href="${esc(smsHref(recips.map((r) => r.phone), smsBody(a)))}" data-act="smsOpened" data-arg="${a.id}">${I.msg} ${smsBtnLabel} to ${recips.length}</a>` : `<p class="banner bad">No phone numbers. Add contacts in Settings.</p>`}
    ${a.sms.state === 'opened' ? `<div class="row"><button class="btn grow" data-act="smsConfirm" data-arg="${a.id}">${I.check} Yes, I sent it</button></div>` : ''}
    ${recips.length > 1 ? `<details><summary class="small muted" style="cursor:pointer;padding:6px 0">Send to one person at a time</summary><div class="stack" style="margin-top:8px">${recips.map((r) => `<a class="btn sm block" href="${esc(smsHref([r.phone], smsBody(a)))}" data-act="smsOpened" data-arg="${a.id}">${esc(r.name)} · ${esc(r.phone)}</a>`).join('')}</div></details>` : ''}
    <div class="row">${navigator.share ? `<button class="btn grow" data-act="shareAlert" data-arg="${a.id}">${I.share} Other app</button>` : ''}
      <a class="btn grow" href="tel:${esc(cleanPhone(S.emergencyNumber || '112'))}">${I.phone} Call ${esc(S.emergencyNumber || '112')}</a></div>
    ${S.cell.phone ? `<a class="btn block" href="tel:${esc(cleanPhone(S.cell.phone))}">${I.phone} Call safety cell</a>` : ''}
  </div>` : ''}
  ${acks.length || (a.relayUsed && activeish) ? `<div class="stack"><h3>Responses</h3>${ackHtml}</div>` : ''}
  ${summaryCard(a.summary, 'your')}
  ${activeish && Distress.mode === 'observe' && Distress.status === 'listening' ? `<p class="tiny muted center">Sound AI is noting what it hears for responders, as words only. Nothing is recorded.</p>` : ''}
  <div class="card"><div class="tl">${locRow}${relayRows}${smsRow}</div></div>
  ${a.loc ? `<div class="mapbox"><iframe class="map" loading="lazy" src="${esc(osmEmbed(a.loc))}" title="Alert location"></iframe></div>` : ''}
  <details class="card"><summary class="small" style="cursor:pointer;font-weight:600">Message text</summary><pre class="small" style="white-space:pre-wrap;margin:10px 0 0;font-family:inherit">${esc(smsBody(a))}</pre></details>
  ${activeish ? (hasPin() ? `<button class="btn block" data-act="endAlert" data-arg="${a.id}">I’m safe — end alert</button>` : `<button class="btn block hold" data-hold="endAlertNow" data-arg="${a.id}" data-ms="1200"><span class="fill"></span>Hold: I’m safe — end alert</button>`)
    : `<p class="muted small center">Alert ended.</p><button class="btn ghost block" data-act="deleteAlert" data-arg="${a.id}">Delete this alert</button>`}`;
}

// ---------------------------------------------------------------- views: settings
function vSettings() {
  const row = (sec, title, sub) => `<button class="list-item" data-act="go" data-arg="#/settings/${sec}"><span class="grow"><b>${title}</b><span class="muted small" style="display:block">${sub}</span></span>${I.back.replace('M15 18l-6-6 6-6', 'M9 18l6-6-6-6')}</button>`;
  const good = S.contacts.filter((c) => validPhone(c.phone));
  return `${topbar('Settings')}
  <div class="stack">
    ${row('profile', 'You', esc(S.profile.name || 'Not set'))}
    ${row('contacts', 'Trusted contacts', good.length ? esc(good.map((c) => c.name || c.phone).join(', ')) : 'None')}
    ${row('cell', 'Safety cell', S.cell.id ? esc(S.cell.name) + ' · linked' : S.cell.phone ? esc(S.cell.phone) + ' · SMS only' : 'Not set')}
    ${row('phrase', 'SOS phrase & voice', S.phrase.text ? '“' + esc(S.phrase.text) + '”' : 'Not set')}
    ${row('ai', 'On-device AI', [chooseEngine() === 'offline' ? 'Offline voice' : '', S.ai.sound ? 'Sounds' : '', S.ai.motion ? 'Fall & struggle' : ''].filter(Boolean).join(' · ') || 'Off')}
    ${row('privacy', 'Privacy & data', NATIVE ? 'Encrypted on this phone' : 'Stored only on this phone')}
    ${row('perms', 'Permissions', 'Location, microphone, voice engine')}
    ${row('pins', 'PINs & alert options', (S.pinH ? 'PIN on' : 'No PIN') + (S.duressH ? ' · duress PIN on' : '') + ' · ' + (Number(S.countdown) ? S.countdown + 's countdown' : 'no countdown'))}
    <button class="list-item" data-act="go" data-arg="#/history"><span class="grow"><b>Alert history</b><span class="muted small" style="display:block">${S.alerts.filter((a) => a.status !== 'hidden').length} on this phone</span></span></button>
    <button class="list-item" data-act="go" data-arg="#/about"><span class="grow"><b>What works today</b><span class="muted small" style="display:block">Capabilities and limits</span></span></button>
  </div>
  <div class="stack" style="margin-top:8px">
    <button class="btn block" data-act="switchToCell">Switch to Safety Cell mode</button>
    <button class="btn ghost block" style="color:#ff8a8d" data-act="eraseAll">Erase all Artemis data on this phone</button>
  </div>`;
}
function vSettingsSection(sec) {
  const map = { profile: ['You', secProfile], contacts: ['Trusted contacts', secContacts], cell: ['Safety cell', secCell], phrase: ['SOS phrase & voice', secPhrase], perms: ['Permissions', secPerms], pins: ['PINs & alert options', secPins], ai: ['On-device AI', secAI], privacy: ['Privacy & data', secPrivacy] };
  const [title, fn] = map[sec] || map.profile;
  const step = { profile: 1, contacts: 2, cell: 3, phrase: 4, perms: 5, pins: 6 }[sec];
  return `${topbar(title, true)}${fn()}<div class="sticky-foot"><button class="btn primary xl block" data-act="settingsDone" data-arg="${step}">Done</button></div>`;
}

// ---------------------------------------------------------------- QR scanning (jsQR, camera)
let scan = null;
async function startScan(onCode) {
  stopScan();
  const box = $('#scanBox'); if (!box) return;
  if (!navigator.mediaDevices?.getUserMedia) { toast('Camera not available. Type the Cell ID instead.'); return; }
  box.innerHTML = `<video class="scan" playsinline muted></video><button class="btn sm block" data-act="stopScan" style="margin-top:8px">Cancel scan</button>`;
  const video = box.querySelector('video');
  try {
    const stream = await navigator.mediaDevices.getUserMedia({ video: { facingMode: 'environment' } });
    video.srcObject = stream; await video.play();
    const cv = document.createElement('canvas'); const ctx = cv.getContext('2d', { willReadFrequently: true });
    scan = { stream, raf: 0 };
    const loop = () => {
      if (!scan) return;
      if (video.videoWidth) {
        const w = 480, h = Math.round(480 * video.videoHeight / video.videoWidth);
        cv.width = w; cv.height = h; ctx.drawImage(video, 0, 0, w, h);
        const r = window.jsQR?.(ctx.getImageData(0, 0, w, h).data, w, h, { inversionAttempts: 'dontInvert' });
        if (r?.data) { stopScan(); onCode(r.data); return; }
      }
      scan.raf = requestAnimationFrame(loop);
    };
    loop();
  } catch { box.innerHTML = ''; toast('Camera blocked. Type the Cell ID instead.'); }
}
function stopScan() { if (!scan) return; cancelAnimationFrame(scan.raf); scan.stream.getTracks().forEach((t) => t.stop()); scan = null; const b = $('#scanBox'); if (b) b.innerHTML = ''; }
function cellIdFrom(text) {
  try { const u = new URL(text); const c = u.searchParams.get('cell'); if (c) return c.toUpperCase(); } catch {}
  const m = String(text).toUpperCase().match(/CELL-[A-Z0-9]{6,8}/); return m ? m[0] : '';
}
async function linkCell(id) {
  id = cellIdFrom(id) || String(id || '').trim().toUpperCase();
  if (!/^CELL-[A-Z0-9]{6,8}$/.test(id)) { toast('Cell IDs look like CELL-ABCD2345'); return; }
  try {
    const c = await api('GET', `/api/cells/${id}/public`);
    S.cell = { id: c.id, name: c.name, org: c.org || '', phone: S.cell.phone || c.smsNumber || '' };
    if (c.smsNumber && !S.cell.phone) S.cell.phone = c.smsNumber;
    persist(); R.cellIdDraft = ''; toast('Linked to ' + c.name); render();
  } catch (e) { toast(e.network ? 'No connection. Try again when online.' : e.message); }
}

// ---------------------------------------------------------------- practice (phrase test)
function startPractice() {
  const engine = chooseEngine();
  if (!engine) { R.practice = { error: voiceBlockReason() }; refreshLive(); return; }
  if (S.safe.active) Speech.stop(true);
  R.practice = { best: null, saved: false };
  const th = THRESH[S.phrase.sensitivity] || THRESH.balanced;
  Speech.start('practice', engine, (best, isFinal) => {
    if (!R.practice) return;
    if (!R.practice.best || best.score >= R.practice.best.score || isFinal) R.practice.best = best;
    if (isFinal) {
      const heard = best.text.trim().toLowerCase();
      if (best.score >= 0.6 && heard && toks(heard).join(' ') !== toks(S.phrase.text).join(' ') && !S.phrase.variants.includes(heard)) {
        S.phrase.variants = [...S.phrase.variants, heard].slice(-5); persist(); R.practice.saved = true;
      }
      if (best.score >= th) setTimeout(() => { stopPractice(); render(); }, 600);
    }
    refreshLive();
  });
  render();
  R.practice.timer = setTimeout(() => { stopPractice(); render(); }, 9000);
}
function stopPractice() {
  if (!R.practice) return;
  clearTimeout(R.practice.timer);
  const keep = R.practice.best || R.practice.error ? { ...R.practice, done: true } : null;
  Speech.stop(); R.practice = null;
  R.lastPractice = keep;
  if (S.safe.active && !S.safe.voicePaused) setTimeout(startMonitoring, 400);
}

// ---------------------------------------------------------------- Safety Cell (responder) views
function vCellJoin() {
  if (R.joinStep === 1) {
    return `${topbar('Safety Cell Mode', true)}
    <p class="muted">For responders who receive and acknowledge Artemis alerts.</p>
    <label class="field">Access code<input type="text" id="f-code" data-local="joinCode" value="${esc(R.joinCode)}" placeholder="Enter access code" autocapitalize="characters" class="mono"></label>
    <div class="banner info">${I.info}<span class="small">Competition demo code: <b class="mono">ARTEMIS-DEMO-2026</b>. It unlocks demo responder access only. It doesn’t verify that you are police or an official safety organisation.</span></div>
    <button class="btn primary xl block" style="margin-top:auto" data-act="joinCode">Continue</button>`;
  }
  const m = R.joinMode;
  const D = R.joinDraft || (R.joinDraft = { cellName: '', org: '', smsNumber: '', name: '', phone: '', role: '', cellId: R.inviteId || '', cellKey: R.inviteKey || '' });
  const f = (k, label, ph, type = 'text') => `<label class="field">${label}<input type="${type}" id="j-${k}" data-draft="${k}" value="${esc(D[k])}" placeholder="${esc(ph)}"></label>`;
  return `${topbar('Responder profile', true)}
  <div class="row"><button class="btn grow ${m === 'create' ? 'primary' : ''}" data-act="joinMode" data-arg="create">New cell</button><button class="btn grow ${m === 'join' ? 'primary' : ''}" data-act="joinMode" data-arg="join">Join a cell</button></div>
  <div class="stack">
  ${m === 'create' ? `${f('cellName', 'Cell name', 'e.g. Campus Safety Cell (demo)')}${f('org', 'Organisation (optional)', 'e.g. Volunteer team, hostel desk')}${f('smsNumber', 'Cell phone number for SOS texts', '+91 …', 'tel')}`
    : `${f('cellId', 'Cell ID', 'CELL-XXXXXXXX')}${f('cellKey', 'Invite key', 'From a teammate’s dashboard')}`}
  <hr>${f('name', 'Your name', 'Shown to her when you acknowledge')}${f('phone', 'Your phone (optional)', 'Lets her call you back', 'tel')}${f('role', 'Your role (optional)', 'e.g. Volunteer responder')}
  </div>
  <button class="btn primary xl block" style="margin-top:auto" data-act="joinSubmit">${m === 'create' ? 'Create cell & open dashboard' : 'Join & open dashboard'}</button>`;
}
function vCellDash() {
  const d = R.cellData, rs = S.responder;
  const list = d?.alerts || [];
  const active = list.filter((a) => a.status === 'active'), past = list.filter((a) => a.status !== 'active');
  const item = (a) => `<button class="list-item ${a.status === 'active' && !a.cellAcked ? 'new' : ''}" data-act="go" data-arg="#/cell/a/${a.id}">
    <span class="grow"><span class="row wrap" style="gap:6px">${a.test ? '<span class="badge amber">Test</span>' : '<span class="badge red">SOS</span>'}${a.trigger === 'duress' ? '<span class="badge red">Silent duress</span>' : ''}${['sound', 'fall', 'struggle'].includes(a.trigger) ? '<span class="badge amber">AI</span>' : ''}${a.status === 'active' ? (a.cellAcked ? '<span class="badge green">Acknowledged</span>' : '<span class="badge red">New</span>') : `<span class="badge">${esc(a.status)}</span>`}</span>
    <b style="display:block;margin-top:6px">${esc(a.name)}</b><span class="muted small">${ago(a.createdAt)} · ${trigLabel(a)} · ${a.location ? '±' + a.location.acc + ' m' : 'no location'}</span></span></button>`;
  return `<div class="topbar"><div class="grow"><h2>${esc(rs.cellName)}</h2><p class="muted small">${esc(rs.name)} · <span class="mono">${esc(rs.cellId)}</span></p></div>
    <button class="iconbtn" data-act="toggleSound" aria-label="Alert sound">${S.cellSound ? I.bell : I.bellOff}</button></div>
  <div class="row wrap"><span class="chip warn">Demo cell · not officially verified</span>${R.cellErr ? `<span class="chip bad"><span class="dot"></span>${esc(R.cellErr)}</span>` : d ? '<span class="chip ok"><span class="dot"></span>Live</span>' : '<span class="chip">Connecting…</span>'}</div>
  <div class="stats"><div class="stat"><b style="color:${active.some((a) => !a.cellAcked) ? 'var(--red)' : 'inherit'}">${active.filter((a) => !a.cellAcked).length}</b><span>Need response</span></div>
    <div class="stat"><b>${active.filter((a) => a.cellAcked).length}</b><span>In progress</span></div>
    <div class="stat"><b>${list.filter((a) => Date.now() - a.createdAt < 864e5).length}</b><span>Last 24 h</span></div></div>
  ${!R.audioReady && S.cellSound ? `<button class="btn block" data-act="armSound">${I.bell} Tap to enable alarm sound</button>` : ''}
  <div class="row"><button class="btn grow" data-act="go" data-arg="#/cell/share">${I.qr} Link a woman’s app</button></div>
  <h3>Active alerts</h3>
  ${active.length ? active.map(item).join('') : `<p class="muted small">No active alerts. Keep this screen open to receive them.</p>`}
  ${past.length ? `<h3 style="margin-top:8px">History</h3>${past.slice(0, 30).map(item).join('')}` : ''}
  ${!list.length ? `<div class="card stack"><p class="small">No alerts yet. Share your cell QR so she can link her Artemis, then ask her to send a test alert from her Test tab.</p></div>` : ''}
  <hr><button class="btn ghost block" data-act="leaveCell">Leave cell on this device</button>
  <button class="btn ghost block" data-act="switchToWoman">Switch to protection mode</button>`;
}
function vCellShare() {
  const rs = S.responder;
  const link = `${appBase()}/?cell=${rs.cellId}`;
  afterRender.push(() => { const q = $('#qr'); if (q && window.qrcode) { const qr = window.qrcode(0, 'M'); qr.addData(link); qr.make(); q.innerHTML = qr.createSvgTag({ cellSize: 4, margin: 0, scalable: true }); } });
  return `${topbar('Link a woman’s app', true)}
  <p class="muted">She scans this in Artemis setup (Safety cell step), or with her phone camera.</p>
  <div class="qr" id="qr"></div>
  <div class="card center stack"><p class="muted small">Cell ID</p><p class="mono" style="font-size:24px;font-weight:700">${esc(rs.cellId)}</p>${R.cellData?.cell?.smsNumber ? `<p class="small muted">SMS number: ${esc(R.cellData.cell.smsNumber)}</p>` : ''}</div>
  <details class="card"><summary style="cursor:pointer;font-weight:600">Add another responder</summary><div class="stack" style="margin-top:10px">
    <p class="small muted">Give a teammate the Cell ID and this invite key. Anyone with it can see this cell’s alerts.</p>
    <p class="mono small" style="word-break:break-all;background:var(--bg);padding:10px;border-radius:10px">${esc(rs.cellKey)}</p>
    <button class="btn sm" data-act="copyInvite">Copy invite</button>
    ${R.cellData?.cell?.team ? `<p class="small muted">Team: ${R.cellData.cell.team.map((t) => esc(t.name)).join(', ')}</p>` : ''}</div></details>`;
}
function vCellAlert(id) {
  const a = R.cellDetail && R.cellDetail.id === id ? R.cellDetail : null;
  if (!a) { fetchCellDetail(id); return `${topbar('Alert', true)}<p class="muted">Loading…</p>`; }
  const l = a.location, p = a.person || {};
  const myAcks = a.acks.filter((x) => x.role === 'cell');
  const ackKinds = new Set(myAcks.map((x) => x.kind));
  const duress = a.trigger === 'duress' || a.events.some((e) => /duress/i.test(e.text));
  return `${topbar(a.test ? 'Test alert' : 'SOS alert', true, `<span class="badge ${a.status === 'active' ? (a.test ? 'amber' : 'red') : ''}">${a.status === 'active' ? (a.test ? 'Test' : 'Active') : esc(a.status)}</span>`)}
  ${duress ? `<div class="banner bad">${I.alert}<span><b>Silent duress alert.</b> She may be under coercion. Don’t call her phone openly. Use her location.</span></div>` : ''}
  <div class="card ${a.test ? 'amber' : 'red'} stack" style="gap:6px">
    <h2>${esc(p.name)}</h2>
    ${p.phone ? `<p class="small">${esc(p.phone)}</p>` : ''}
    ${p.note ? `<p class="small muted">${esc(p.note)}</p>` : ''}
    <p class="small"><b>${fmtTime(a.clientTime || a.createdAt)}</b> · ${esc(a.reason || trigLabel(a))}</p>
    <p class="mono small muted">${esc(a.ref)}</p></div>
  ${summaryCard(a.summary, 'her')}
  ${l ? `<div class="mapbox"><iframe class="map" loading="lazy" src="${esc(osmEmbed(l))}" title="Her location"></iframe></div>
    <div class="row wrap between"><span class="small">${l.lat.toFixed(5)}, ${l.lng.toFixed(5)} · ±${l.acc ?? '?'} m · updated ${ago(l.ts)}${a.locations.length > 1 ? ` · ${a.locations.length} updates` : ''}</span>
    <a class="btn sm" href="${mapsLink(l)}" target="_blank" rel="noopener">${I.pin} Google Maps</a></div>` : `<div class="banner warn">${I.pin}<span>Her phone hasn’t shared a location yet.</span></div>`}
  ${a.status === 'active' ? `<div class="stack">
    ${!ackKinds.has('ack') ? `<button class="btn red xl block" data-act="cellAck" data-arg="ack">${I.check} Acknowledge</button>` : `<div class="ack small">You acknowledged at ${fmtClock(myAcks.find((x) => x.kind === 'ack').t)}. She can see it.</div>`}
    <div class="row"><button class="btn grow" data-act="cellAck" data-arg="enroute">On the way</button>${p.phone && !duress ? `<a class="btn grow" href="tel:${esc(cleanPhone(p.phone))}">${I.phone} Call her</a>` : ''}</div>
    <div class="row"><input type="text" id="f-cellmsg" placeholder="Message to her" data-local="cellMsg" value="${esc(R.cellMsg || '')}"><button class="btn" data-act="cellAck" data-arg="message">Send</button></div>
    <button class="btn ghost block" data-act="cellAck" data-arg="resolved">Mark resolved</button></div>` : ''}
  <div class="card"><h3 style="margin-bottom:8px">Timeline</h3><div class="tl">${a.events.slice().reverse().map((e) => `<div class="st"><div class="grow"><p class="small"><b>${esc(e.text)}</b></p><p class="tiny muted">${fmtClock(e.t)}${e.by ? ' · ' + esc(e.by) : ''}</p></div></div>`).join('')}</div></div>`;
}
async function fetchCellDetail(id) {
  const rs = S.responder; if (!rs || R.fetchingDetail) return;
  R.fetchingDetail = true;
  let changed = true;
  try { const d = await api('GET', `/api/cells/${rs.cellId}/alerts/${id}`, null, cellHeaders()); changed = JSON.stringify(d) !== JSON.stringify(R.cellDetail); R.cellDetail = d; R.cellErr = ''; }
  catch (e) { R.cellErr = e.network ? 'Offline' : e.message; }
  R.fetchingDetail = false;
  const [x, y, z] = route(); if (changed && x === 'cell' && y === 'a' && z === id && !document.activeElement?.matches('input')) render();
}
const cellHeaders = () => ({ 'x-cell-key': S.responder.cellKey, 'x-responder-id': S.responder.responderId });
async function pollCell() {
  const rs = S.responder; if (!rs) return;
  try {
    const d = await api('GET', `/api/cells/${rs.cellId}/alerts`, null, cellHeaders());
    const ids = new Set(d.alerts.map((a) => a.id));
    if (R.knownAlerts) {
      const fresh = d.alerts.filter((a) => !R.knownAlerts.has(a.id) && a.status === 'active');
      if (fresh.length) {
        const a = fresh[0];
        toast(`${a.test ? 'TEST alert' : 'SOS'} from ${a.name}`);
        if (navigator.vibrate) navigator.vibrate([300, 150, 300, 150, 300]);
        if ('Notification' in window && Notification.permission === 'granted' && document.hidden) { try { new Notification(`${a.test ? 'Artemis TEST alert' : 'Artemis SOS'}: ${a.name}`, { body: 'Open the dashboard to respond', tag: a.id }); } catch {} }
      }
    }
    R.knownAlerts = ids;
    const unacked = d.alerts.some((a) => a.status === 'active' && !a.cellAcked);
    if (unacked && S.cellSound) Alarm.start(); else Alarm.stop();
    const changed = JSON.stringify(d) !== JSON.stringify(R.cellData);
    R.cellData = d; R.cellErr = '';
    const [x, y, z] = route();
    if (x === 'cell' && y === 'a' && z) { await fetchCellDetail(z); }
    else if (changed && x === 'cell' && !y && !document.activeElement?.matches('input')) render();
  } catch (e) {
    R.cellErr = e.network ? 'Offline' : e.status === 403 ? 'Access revoked' : e.message;
    const [x, y] = route(); if (x === 'cell' && !y) render();
  }
}
const Alarm = {
  ctx: null, timer: null,
  arm() { try { this.ctx ||= new (window.AudioContext || window.webkitAudioContext)(); this.ctx.resume(); R.audioReady = true; } catch {} },
  start() {
    if (this.timer || !this.ctx) return;
    const beep = () => {
      const c = this.ctx; if (!c || c.state !== 'running') return;
      const t = c.currentTime;
      [880, 660].forEach((f, i) => { const o = c.createOscillator(), g = c.createGain(); o.type = 'square'; o.frequency.value = f; g.gain.setValueAtTime(0.0001, t + i * 0.35); g.gain.exponentialRampToValueAtTime(0.12, t + i * 0.35 + 0.02); g.gain.exponentialRampToValueAtTime(0.0001, t + i * 0.35 + 0.32); o.connect(g).connect(c.destination); o.start(t + i * 0.35); o.stop(t + i * 0.35 + 0.34); });
    };
    beep(); this.timer = setInterval(beep, 1400);
  },
  stop() { clearInterval(this.timer); this.timer = null; },
};

// ---------------------------------------------------------------- actions
const ACT = {
  go: (el) => { location.hash = el.dataset.arg; },
  back: () => { if (history.length > 1) history.back(); else location.hash = '#/'; },
  chooseWoman: () => { S.role = 'woman'; persist(); location.hash = S.onboarded ? '#/home' : '#/setup/1'; },
  chooseCell: () => { S.role = 'cell'; persist(); R.joinStep = 1; location.hash = '#/cell'; },
  setupNext: async (el) => {
    const step = Number(el.dataset.arg); const err = setupError(step);
    if (err) return toast(err);
    if (step === 6) await commitPins();
    if (step === 2) S.contacts = S.contacts.filter((c) => c.name || c.phone).length ? S.contacts.filter((c) => c.name || c.phone) : S.contacts;
    persist();
    if (step < SETUP.length) location.hash = '#/setup/' + (step + 1);
    else { S.onboarded = true; persist(); location.hash = '#/home'; setTimeout(() => toast('Setup done. Run a test from the Test tab before you travel.'), 300); }
  },
  settingsDone: async (el) => { const step = Number(el.dataset.arg); const err = setupError(step); if (err) return toast(err); if (step === 6) await commitPins(); persist(); history.back(); },
  removePins: async () => { if (S.pinH) { const p = await askPin('Enter your safety PIN', 'to remove PINs'); if (p == null) return; if ((await checkPin(p)) !== 'ok') return toast('Wrong PIN'); } S.pinH = null; S.duressH = null; persist(); render(); toast('PINs removed'); },
  addContact: () => { S.contacts.push({ id: rcode(5), name: '', phone: '' }); persist(); render(); },
  delContact: (el) => { S.contacts.splice(Number(el.dataset.arg), 1); persist(); render(); },
  linkCell: () => linkCell($('#f-cellid')?.value || ''),
  unlinkCell: () => { S.cell.id = ''; S.cell.org = ''; persist(); render(); },
  scanCell: () => startScan((txt) => linkCell(txt)),
  stopScan: () => stopScan(),
  practice: () => { if (R.practice) { stopPractice(); render(); } else startPractice(); },
  clearVariants: () => { S.phrase.variants = []; persist(); render(); },
  phraseTab: (el) => { R.phraseTab = el.dataset.arg; render(); },
  pickPhrase: (el) => {
    const p = TESTED_PHRASES[+el.dataset.arg]; if (!p) return;
    const langChanged = OfflineVoice.key(S.phrase.lang) !== OfflineVoice.key(p.lang);
    S.phrase.text = p.t; S.phrase.variants = [];
    if (langChanged) S.phrase.lang = p.lang;
    persist(); render();
    if (S.safe.active && !R.countdown) { Speech.stop(true); setTimeout(startMonitoring, 300); }
  },
  reqGeo: () => requestGeo(),
  reqMic: () => requestMic(),
  installSpeech: async () => {
    if (!SR?.install) return;
    R.cap.local = 'downloading'; render();
    try { const ok = await SR.install({ langs: [S.phrase.lang], processLocally: true }); toast(ok ? 'On-device voice installed' : 'Could not install voice pack'); } catch { toast('This browser blocked the voice download'); }
    await checkSpeechCap(); render();
  },
  activate: () => activateSafeMode(),
  deactivate: () => requestDeactivate(),
  deactivateNow: () => deactivateSafeMode(),
  toggleVoice: () => {
    S.safe.voicePaused = !S.safe.voicePaused; persist();
    if (S.safe.voicePaused) { Speech.stop(); Distress.stop(); toast('Microphone off'); } else { R.cap.offlineFailed = false; startMonitoring(); }
    render();
  },
  pocket: () => { R.pocket = true; keepAwake(true); drawLayer(); },
  dismissNotice: () => { R.notice = ''; render(); },
  manualSOS: () => beginSOS('manual'),
  runTest: () => { if (!recipients().length && !S.cell.id) return toast('Add a contact or safety cell first'); beginSOS('test'); },
  sendNow: () => { const c = R.countdown; if (!c) return; clearInterval(c.timer); R.countdown = null; drawLayer(); fireSOS(c.trigger, c.info); },
  cancelCountdown: () => cancelCountdown(),
  reqSms: () => requestSms(),
  smsOpened: (el) => { const a = S.alerts.find((x) => x.id === el.dataset.arg); if (a && (a.sms.state === 'idle' || a.sms.state === 'opened')) { a.sms = { state: 'opened', at: Date.now() }; persist(); setTimeout(render, 50); } return 'default'; },
  smsConfirm: (el) => { const a = S.alerts.find((x) => x.id === el.dataset.arg); if (a) { a.sms = { state: 'confirmed', at: Date.now() }; persist(); render(); } },
  shareAlert: async (el) => { const a = S.alerts.find((x) => x.id === el.dataset.arg); if (!a) return; try { await navigator.share({ text: smsBody(a) }); } catch {} },
  retryLoc: async (el) => { const a = S.alerts.find((x) => x.id === el.dataset.arg); if (!a) return; a.locState = 'locating'; render(); const f = await getFix(12000); if (f) { a.loc = f; a.locState = 'ok'; if (a.relay.state === 'delivered') api('POST', `/api/alerts/${a.id}/update`, { k: a.userKey, location: f }).catch(() => {}); } else { a.locState = a.loc ? 'last' : 'none'; a.locErr = R.geoErr; } persist(); render(); },
  endAlert: async (el) => {
    const a = S.alerts.find((x) => x.id === el.dataset.arg); if (!a) return;
    const p = await askPin('Enter your safety PIN', 'to end this alert'); if (p == null) return;
    const r = await checkPin(p); if (r === 'ok') endAlert(a); else if (r === 'duress') endAlert(a, 'duress'); else toast('Wrong PIN. Alert stays active.');
  },
  endAlertNow: (el) => { const a = S.alerts.find((x) => x.id === el.dataset.arg); if (a) endAlert(a); },
  clearHistory: () => { S.alerts = S.alerts.filter((a) => a.status === 'active' || a.hiddenActive); persist(); render(); },
  switchToCell: () => { if (S.safe.active) return toast('Turn off Safe Mode first'); S.role = 'cell'; persist(); location.hash = '#/cell'; },
  switchToWoman: () => { Alarm.stop(); S.role = 'woman'; persist(); location.hash = S.onboarded ? '#/home' : '#/setup/1'; },
  eraseAll: () => {
    openSheet({ html: () => `<h2>Erase everything?</h2><p class="muted">Removes your details, contacts, phrase and alert history from this phone.</p><button class="btn red block" data-act="eraseConfirm">Erase</button><button class="btn ghost block" data-act="sheetClose">Cancel</button>` });
  },
  eraseConfirm: async () => {
    closeSheet(); toast('Erasing…');
    // delete her alerts (name, phone, locations) from the relay too
    await Promise.all(S.alerts.filter((a) => a.relayUsed && a.userKey).map((a) => api('POST', `/api/alerts/${a.id}/delete`, { k: a.userKey }).catch(() => {})));
    Speech.stop(); Distress.stop(); Motion.stop(); Evidence.clear(); keepAwake(false);
    localStorage.removeItem(KEY); localStorage.removeItem('artemis.contactName');
    try { window.ArtemisNative?.secureClear?.(); } catch {}
    try { if (window.caches) for (const k of await caches.keys()) await caches.delete(k); } catch {}
    S = structuredClone(DEFAULTS); clearTimeout(persistT); persistT = null; syncGeoWatch(); location.hash = '#/'; render(); toast('All Artemis data erased');
  },
  deleteAlert: async (el) => {
    const a = S.alerts.find((x) => x.id === el.dataset.arg); if (!a || a.status === 'active') return;
    if (a.relayUsed) await api('POST', `/api/alerts/${a.id}/delete`, { k: a.userKey }).catch(() => {});
    S.alerts = S.alerts.filter((x) => x !== a); persist(); location.hash = '#/history'; toast('Alert deleted from this phone and the relay');
  },
  sheetBg: (el, e) => { if (e.target === el) closeSheet(); },
  sheetClose: () => closeSheet(),
  pinKey: (el) => R.sheet?.key?.(el.dataset.arg),
  // responder
  joinCode: () => {
    const v = ($('#f-code')?.value || '').trim().toUpperCase();
    if (v !== 'ARTEMIS-DEMO-2026') return toast('Access code not recognised');
    R.joinCode = v; R.joinStep = 2; if (R.inviteId) R.joinMode = 'join'; render();
  },
  joinMode: (el) => { R.joinMode = el.dataset.arg; render(); },
  joinSubmit: async () => {
    const D = R.joinDraft;
    if (!D.name.trim()) return toast('Enter your name');
    try {
      let r;
      if (R.joinMode === 'create') {
        if (!D.cellName.trim()) return toast('Enter a cell name');
        r = await api('POST', '/api/cells', { accessCode: R.joinCode, cellName: D.cellName, org: D.org, smsNumber: D.smsNumber, responderName: D.name, responderPhone: D.phone, role: D.role });
      } else {
        r = await api('POST', `/api/cells/${D.cellId.trim().toUpperCase()}/join`, { accessCode: R.joinCode, cellKey: D.cellKey.trim(), responderName: D.name, responderPhone: D.phone, role: D.role });
      }
      S.responder = { cellId: r.cellId, cellKey: r.cellKey, responderId: r.responderId, name: D.name, cellName: r.cell.name };
      S.role = 'cell'; persist(); R.joinDraft = null; R.joinStep = 1; Alarm.arm();
      location.hash = '#/cell'; pollCell();
    } catch (e) { toast(e.network ? 'No connection to the relay' : e.message); }
  },
  toggleSound: () => { S.cellSound = !S.cellSound; persist(); if (S.cellSound) Alarm.arm(); else Alarm.stop(); if (S.cellSound && 'Notification' in window && Notification.permission === 'default') Notification.requestPermission().catch(() => {}); render(); },
  armSound: () => { Alarm.arm(); if ('Notification' in window && Notification.permission === 'default') Notification.requestPermission().catch(() => {}); render(); },
  copyInvite: async () => { const rs = S.responder; try { await navigator.clipboard.writeText(`Artemis Safety Cell invite\nCell ID: ${rs.cellId}\nInvite key: ${rs.cellKey}`); toast('Copied'); } catch { toast('Copy failed. Select the key and copy it.'); } },
  leaveCell: () => { Alarm.stop(); S.responder = null; persist(); R.cellData = null; R.knownAlerts = null; R.joinStep = 1; render(); },
  cellAck: async (el) => {
    const kind = el.dataset.arg; const a = R.cellDetail; if (!a) return;
    const message = kind === 'message' ? ($('#f-cellmsg')?.value || '').trim() : '';
    if (kind === 'message' && !message) return toast('Type a message');
    el.disabled = true;
    try { await api('POST', `/api/alerts/${a.id}/ack`, { kind, message }, cellHeaders()); R.cellMsg = ''; toast(kind === 'resolved' ? 'Marked resolved' : 'Sent to her phone'); Alarm.stop(); await fetchCellDetail(a.id); pollCell(); }
    catch (e) { toast(e.network ? 'Offline. Not sent.' : e.message); el.disabled = false; }
  },
};

document.addEventListener('click', (e) => {
  const el = e.target.closest('[data-act]'); if (!el) return;
  const fn = ACT[el.dataset.act]; if (!fn) return;
  const isLink = el.tagName === 'A' && /^(sms|tel|https?):/.test(el.getAttribute('href') || '');
  if (!isLink) e.preventDefault();
  fn(el, e);
});
document.addEventListener('input', (e) => {
  const el = e.target;
  if (el.dataset.bind) {
    let v = el.type === 'checkbox' ? el.checked : el.value;
    if (el.dataset.num) v = Number(v);
    if (el.id === 'f-pin' || el.id === 'f-duress') v = String(v).replace(/\D/g, '').slice(0, 6), el.value = v;
    setPath(el.dataset.bind, v);
    if (el.dataset.rerender === 'phraseMeter') {
      if (S.phrase.variants.length) { S.phrase.variants = []; persist(); }
      refreshPhraseMeter();
      document.querySelectorAll('.phrase-opt.on').forEach((b) => b.classList.remove('on'));
      const pb = $('[data-act="practice"]'); if (pb) pb.disabled = !S.phrase.text;
    }
    if (el.dataset.bind === 'ai.sound' && S.safe.active) { if (S.ai.sound) startDistress(); else Distress.stop(); }
    if (el.dataset.bind === 'ai.motion' && S.safe.active) { if (S.ai.motion) startMotion(); else Motion.stop(); }
    if (el.dataset.bind === 'speech.offline' && S.safe.active) { Speech.stop(); Distress.stop(); setTimeout(startMonitoring, 300); }
    if (el.dataset.bind === 'privacyScreen' && NATIVE && N.setSecure) N.setSecure(!!S.privacyScreen);
    if (el.type === 'checkbox') render();
  }
  if (el.dataset.local) { if (el.id === 'f-pin' || el.id === 'f-duress') el.value = el.value.replace(/\D/g, '').slice(0, 6); R[el.dataset.local] = el.value; }
  if (el.dataset.draft && R.joinDraft) R.joinDraft[el.dataset.draft] = el.value;
});
document.addEventListener('change', async (e) => {
  const el = e.target;
  if (el.tagName === 'SELECT' && el.dataset.bind) { setPath(el.dataset.bind, el.dataset.num ? Number(el.value) : el.value); }
  if (el.dataset.change === 'langChanged') { R.cap.local = 'checking'; await checkSpeechCap(); render(); }
});

// ---------------------------------------------------------------- lifecycle
document.addEventListener('visibilitychange', () => {
  if (document.hidden) {
    if (S.safe.active && !S.safe.voicePaused) { R.hiddenAt = Date.now(); Distress.stop(true); Distress.status = 'paused'; }
  } else {
    if (S.safe.active && R.hiddenAt) {
      const gap = Date.now() - R.hiddenAt;
      if (gap > 3000) R.notice = `Voice listening was paused for ${dur(gap)} while Artemis wasn’t on screen.`;
      R.hiddenAt = 0;
      keepAwake(true);
      if (!Speech.rec) startMonitoring(); else startDistress();
    }
    render();
    tick();
  }
});
window.addEventListener('online', () => { R.relayOnline = null; tick(); render(); });
window.addEventListener('offline', () => { R.relayOnline = false; render(); });

let ticking = false;
async function tick() {
  if (ticking) return; ticking = true;
  try {
    if (S.role === 'woman') {
      for (const a of S.alerts) if (a.relayUsed && (a.relay.state === 'queued' || a.relay.state === 'sending') && !a.relay.busy) await sendRelay(a);
      const live = S.alerts.filter((a) => a.relay.state === 'delivered' && (a.status === 'active' || a.hiddenActive || Date.now() - a.createdAt < 3600e3)).slice(0, 4);
      for (const a of live) await pollAlert(a);
      if (!live.length) { try { await api('GET', '/api/health'); } catch { R.relayOnline = false; } }
      const t = $('#safeTimer'); if (t && S.safe.active) t.textContent = dur(Date.now() - S.safe.since);
      refreshLive();
    } else if (S.role === 'cell' && S.responder) await pollCell();
  } finally { ticking = false; }
}
setInterval(tick, 3000);
setInterval(() => { const t = $('#safeTimer'); if (t && S.safe.active) t.textContent = dur(Date.now() - S.safe.since); }, 1000);

function handleDeepLinks() {
  const q = new URLSearchParams(location.search);
  const cell = q.get('cell');
  if (cell) {
    history.replaceState(null, '', location.pathname + location.hash);
    if (S.role === 'cell' && S.responder) return;
    S.role = 'woman'; persist();
    if (S.onboarded) { location.hash = '#/settings/cell'; } else location.hash = '#/setup/3';
    setTimeout(() => linkCell(cell), 100);
  }
}

(async function init() {
  purgeOld();
  if (S.pin || S.duressPin) migratePins();
  if (NATIVE && N?.setSecure) N.setSecure(!!S.privacyScreen);
  handleDeepLinks();
  render();
  await Promise.all([queryPerms(), checkSpeechCap()]);
  window.bash?.ready?.then(() => render()).catch(() => {});
  if (S.role === 'woman' && S.safe.active) { syncGeoWatch(); keepAwake(true); startMonitoring(); R.notice = R.notice || 'Artemis restarted. Safe Mode is still on.'; }
  syncGeoWatch();
  render(); tick();
  checkSite(); setInterval(checkSite, 5 * 60000);
  // warm up the bundled offline voice model so Safe Mode starts listening at once (APK only; on the web it loads on first use)
  if (NATIVE && S.role === 'woman' && S.onboarded && offlineVoiceOk()) setTimeout(() => OfflineVoice.load(S.phrase.lang).catch(() => {}), 2500);
  if (!NATIVE && 'serviceWorker' in navigator) navigator.serviceWorker.register('/sw.js').catch(() => {});
})();
