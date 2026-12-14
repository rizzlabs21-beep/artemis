// Artemis relay server: static app + alert relay between a woman's device,
// her safety cell's responder dashboard, and trusted contacts' tracking links.
// No external dependencies. Data persists to data/db.json.
const http = require('http');
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');

const PORT = Number(process.env.PORT || 3000);
const PUBLIC = path.join(__dirname, 'public');
const DB_FILE = path.join(__dirname, 'data', 'db.json');
const ACCESS_CODE = 'ARTEMIS-DEMO-2026';

// ---------- persistence ----------
let db = { cells: {}, alerts: {} };
try { db = JSON.parse(fs.readFileSync(DB_FILE, 'utf8')); } catch {}
db.cells ||= {}; db.alerts ||= {};
let saveTimer = null;
function save() {
  clearTimeout(saveTimer);
  saveTimer = setTimeout(() => {
    fs.mkdirSync(path.dirname(DB_FILE), { recursive: true });
    const tmp = DB_FILE + '.tmp';
    fs.writeFileSync(tmp, JSON.stringify(db));
    fs.renameSync(tmp, DB_FILE);
  }, 150);
}

// ---------- helpers ----------
const ALPHA = 'ABCDEFGHJKMNPQRSTUVWXYZ23456789';
function code(n) { const b = crypto.randomBytes(n); let s = ''; for (const x of b) s += ALPHA[x % ALPHA.length]; return s; }
function secret() { return crypto.randomBytes(24).toString('base64url'); }
function hash(s) { return crypto.createHash('sha256').update(String(s)).digest('hex'); }
function safeEq(a, b) { const A = Buffer.from(String(a)), B = Buffer.from(String(b)); return A.length === B.length && crypto.timingSafeEqual(A, B); }
function str(v, max = 200) { return typeof v === 'string' ? v.trim().slice(0, max) : ''; }
function num(v) { const n = Number(v); return Number.isFinite(n) ? n : null; }
function cleanLoc(l) {
  if (!l || typeof l !== 'object') return null;
  const lat = num(l.lat), lng = num(l.lng);
  if (lat === null || lng === null || Math.abs(lat) > 90 || Math.abs(lng) > 180) return null;
  return { lat, lng, acc: num(l.acc), ts: num(l.ts) || Date.now(), source: str(l.source, 20) || 'gps' };
}

// The Android app's UI is bundled locally and calls the relay cross-origin.
// Access is controlled by secret keys in headers/body, never cookies, so * is safe here.
const CORS = { 'access-control-allow-origin': '*', 'access-control-allow-headers': 'content-type, x-cell-key, x-responder-id', 'access-control-allow-methods': 'GET, POST, OPTIONS', 'access-control-max-age': '86400' };
const SECURITY = {
  'x-content-type-options': 'nosniff',
  'referrer-policy': 'no-referrer', // tracking links carry a secret key; never leak it to other sites
  'permissions-policy': 'camera=(self), microphone=(self), geolocation=(self)',
  'cross-origin-resource-policy': 'cross-origin',
};
// data retention: alerts (names, phones, location trails) are deleted 7 days after they were created
const RETAIN_MS = 7 * 86400000;
function purge() {
  const now = Date.now(); let n = 0;
  for (const [id, a] of Object.entries(db.alerts)) if (now - a.createdAt > RETAIN_MS) { delete db.alerts[id]; n++; }
  if (n) { save(); console.log('purged', n, 'old alerts'); }
}
setInterval(purge, 3600000); setTimeout(purge, 5000);
function send(res, status, body) {
  const data = JSON.stringify(body);
  res.writeHead(status, { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store', ...SECURITY, ...CORS });
  res.end(data);
}
function readBody(req) {
  return new Promise((resolve, reject) => {
    let size = 0; const chunks = [];
    req.on('data', (c) => { size += c.length; if (size > 64 * 1024) { reject(new Error('too large')); req.destroy(); } else chunks.push(c); });
    req.on('end', () => { try { resolve(chunks.length ? JSON.parse(Buffer.concat(chunks).toString('utf8')) : {}); } catch { reject(new Error('bad json')); } });
    req.on('error', reject);
  });
}

// simple per-IP rate limit for writes
const buckets = new Map();
function limited(req) {
  const ip = (req.headers['x-forwarded-for'] || req.socket.remoteAddress || '').split(',')[0].trim();
  const now = Date.now();
  const b = buckets.get(ip) || { t: now, n: 0 };
  if (now - b.t > 60000) { b.t = now; b.n = 0; }
  b.n++; buckets.set(ip, b);
  return b.n > 120;
}

function cellAuth(req, cellId) {
  const cell = db.cells[cellId];
  if (!cell) return null;
  const key = req.headers['x-cell-key'];
  if (!key || !safeEq(hash(key), cell.keyHash)) return null;
  const rid = String(req.headers['x-responder-id'] || '');
  const responder = cell.responders.find((r) => r.id === rid) || null;
  return { cell, responder };
}

function alertKeyRole(alert, k) {
  if (!k) return null;
  const h = hash(k);
  if (safeEq(h, alert.userKeyHash)) return 'owner';
  if (safeEq(h, alert.viewKeyHash)) return 'contact';
  return null;
}

function cleanSummary(x) {
  if (!x || typeof x !== 'object') return null;
  return { headline: str(x.headline, 240), points: Array.isArray(x.points) ? x.points.slice(0, 8).map((p) => str(p, 160)).filter(Boolean) : [], at: Date.now() };
}
function publicAlert(a, role) {
  return {
    id: a.id, ref: a.ref, cellId: a.cellId, cellName: a.cellId && db.cells[a.cellId] ? db.cells[a.cellId].name : null,
    createdAt: a.createdAt, clientTime: a.clientTime, test: a.test, trigger: a.trigger, reason: a.reason || '', summary: a.summary || null, status: a.status,
    person: role === 'contact' || role === 'cell' || role === 'owner' ? a.person : null,
    location: a.location, locations: a.locations.slice(-30), events: a.events.slice(-80), acks: a.acks,
    seen: a.seen, updatedAt: a.updatedAt,
  };
}
function summary(a) {
  return { id: a.id, ref: a.ref, createdAt: a.createdAt, test: a.test, trigger: a.trigger, reason: a.reason || '', status: a.status,
    name: a.person.name, location: a.location, acks: a.acks.length, cellAcked: a.acks.some((x) => x.role === 'cell'), lastAck: a.acks[a.acks.length - 1] || null, updatedAt: a.updatedAt };
}
function event(a, type, text, by) { a.events.push({ t: Date.now(), type, text: text || '', by: by || '' }); a.updatedAt = Date.now(); }

// ---------- API ----------
async function api(req, res, url) {
  const p = url.pathname.split('/').filter(Boolean); // ['api', ...]
  const m = req.method;
  if (m !== 'GET' && limited(req)) return send(res, 429, { error: 'Too many requests. Wait a minute and try again.' });

  if (p[1] === 'health') return send(res, 200, { ok: true, time: Date.now() });

  // --- safety cells ---
  if (p[1] === 'cells' && p.length === 2 && m === 'POST') {
    const b = await readBody(req);
    if (str(b.accessCode, 40).toUpperCase() !== ACCESS_CODE) return send(res, 403, { error: 'Access code not recognised.' });
    const name = str(b.cellName, 80), rname = str(b.responderName, 60);
    if (!name || !rname) return send(res, 400, { error: 'Cell name and your name are required.' });
    let id; do { id = 'CELL-' + code(6); } while (db.cells[id]);
    const key = secret();
    const responder = { id: 'R' + code(8), name: rname, phone: str(b.responderPhone, 30), role: str(b.role, 40) || 'Responder', joinedAt: Date.now() };
    db.cells[id] = { id, name, org: str(b.org, 80), smsNumber: str(b.smsNumber, 30), keyHash: hash(key), createdAt: Date.now(), responders: [responder], demo: true };
    save();
    return send(res, 200, { cellId: id, cellKey: key, responderId: responder.id, cell: cellPublic(db.cells[id]) });
  }
  if (p[1] === 'cells' && p[2] && p[3] === 'join' && m === 'POST') {
    const b = await readBody(req);
    if (str(b.accessCode, 40).toUpperCase() !== ACCESS_CODE) return send(res, 403, { error: 'Access code not recognised.' });
    const cell = db.cells[p[2].toUpperCase()];
    if (!cell || !b.cellKey || !safeEq(hash(b.cellKey), cell.keyHash)) return send(res, 403, { error: 'Cell ID or invite key is wrong.' });
    const rname = str(b.responderName, 60);
    if (!rname) return send(res, 400, { error: 'Your name is required.' });
    const responder = { id: 'R' + code(8), name: rname, phone: str(b.responderPhone, 30), role: str(b.role, 40) || 'Responder', joinedAt: Date.now() };
    cell.responders.push(responder); save();
    return send(res, 200, { cellId: cell.id, cellKey: b.cellKey, responderId: responder.id, cell: cellPublic(cell) });
  }
  if (p[1] === 'cells' && p[2] && p[3] === 'public' && m === 'GET') {
    const cell = db.cells[p[2].toUpperCase()];
    if (!cell) return send(res, 404, { error: 'No safety cell with that ID.' });
    return send(res, 200, cellPublic(cell));
  }
  if (p[1] === 'cells' && p[2] && p[3] === 'alerts' && m === 'GET') {
    const auth = cellAuth(req, p[2]);
    if (!auth) return send(res, 403, { error: 'Not authorised for this cell.' });
    const list = Object.values(db.alerts).filter((a) => a.cellId === auth.cell.id).sort((a, b) => b.createdAt - a.createdAt).slice(0, 100);
    // record that this responder's dashboard has received these alerts (genuine receipt)
    let changed = false;
    for (const a of list) {
      if (auth.responder && !a.seen[auth.responder.id]) {
        a.seen[auth.responder.id] = { t: Date.now(), name: auth.responder.name };
        event(a, 'seen', 'Alert received on safety cell dashboard', auth.responder.name); changed = true;
      }
    }
    if (changed) save();
    if (p[4]) {
      const a = list.find((x) => x.id === p[4]);
      if (!a) return send(res, 404, { error: 'Alert not found.' });
      return send(res, 200, publicAlert(a, 'cell'));
    }
    return send(res, 200, { cell: cellPublic(auth.cell, true), alerts: list.map(summary) });
  }

  // --- alerts ---
  if (p[1] === 'alerts' && p.length === 2 && m === 'POST') {
    const b = await readBody(req);
    // The phone generates the alert ID and both keys, so the SMS tracking link
    // can be written even before the relay is reachable (offline queue).
    const id = str(b.id, 20);
    const userKey = str(b.userKey, 100), viewKey = str(b.viewKey, 100);
    if (!/^A[A-Z0-9]{10}$/.test(id) || userKey.length < 20 || viewKey.length < 20) return send(res, 400, { error: 'Malformed alert.' });
    if (db.alerts[id]) {
      const ex = db.alerts[id];
      if (safeEq(hash(userKey), ex.userKeyHash)) return send(res, 200, { id, ref: ex.ref, duplicate: true });
      return send(res, 409, { error: 'Alert ID collision.' });
    }
    const clientAlertId = id;
    const person = b.person || {};
    const cellId = str(b.cellId, 20).toUpperCase() || null;
    if (cellId && !db.cells[cellId]) return send(res, 404, { error: 'The linked safety cell no longer exists on this relay.' });
    const ref = str(b.ref, 30) || ('ART-' + code(4) + '-' + code(2));
    const loc = cleanLoc(b.location);
    const trigger = ['voice', 'manual', 'duress', 'test', 'sound', 'fall', 'struggle', 'checkin'].includes(b.trigger) ? b.trigger : 'manual';
    const a = {
      id, ref, clientAlertId, cellId, createdAt: Date.now(), clientTime: num(b.clientTime) || Date.now(), updatedAt: Date.now(),
      test: !!b.test, trigger, reason: str(b.reason, 160), summary: cleanSummary(b.summary), status: 'active',
      person: { name: str(person.name, 60) || 'Artemis user', phone: str(person.phone, 30), note: str(person.note, 300) },
      location: loc, locations: loc ? [loc] : [], events: [], acks: [], seen: {},
      userKeyHash: hash(userKey), viewKeyHash: hash(viewKey),
    };
    event(a, 'created', (a.test ? 'Test alert' : 'SOS alert') + (a.reason ? ' (' + a.reason + ')' : '') + ' received by relay' + (b.queuedAt ? ' (sent from offline queue)' : ''), 'Relay');
    db.alerts[id] = a; save();
    return send(res, 200, { id, ref });
  }
  if (p[1] === 'alerts' && p[2]) {
    const a = db.alerts[p[2]];
    if (!a) return send(res, 404, { error: 'Alert not found.' });
    if (m === 'GET' && !p[3]) {
      const role = alertKeyRole(a, url.searchParams.get('k'));
      if (!role) return send(res, 403, { error: 'Link is not valid.' });
      return send(res, 200, publicAlert(a, role));
    }
    if (m === 'POST' && p[3] === 'update') {
      const b = await readBody(req);
      if (alertKeyRole(a, b.k) !== 'owner') return send(res, 403, { error: 'Not authorised.' });
      const loc = cleanLoc(b.location);
      if (loc) { a.location = loc; a.locations.push(loc); if (a.locations.length > 200) a.locations.shift(); a.updatedAt = Date.now(); }
      if (b.status && ['resolved', 'cancelled'].includes(b.status) && a.status === 'active') {
        a.status = b.status; event(a, b.status, b.status === 'resolved' ? 'She marked herself safe' : 'Alert cancelled by her', a.person.name);
      }
      if (b.note) event(a, 'note', str(b.note, 200), a.person.name);
      if (b.summary) a.summary = cleanSummary(b.summary);
      save();
      return send(res, 200, publicAlert(a, 'owner'));
    }
    // she can erase an alert (her name, phone, locations) from the relay at any time
    if (m === 'POST' && p[3] === 'delete') {
      const b = await readBody(req);
      if (alertKeyRole(a, b.k) !== 'owner') return send(res, 403, { error: 'Not authorised.' });
      delete db.alerts[a.id]; save();
      return send(res, 200, { ok: true, deleted: true });
    }
    if (m === 'POST' && p[3] === 'ack') {
      const b = await readBody(req);
      let by = null;
      if (a.cellId && req.headers['x-cell-key']) {
        const auth = cellAuth(req, a.cellId);
        if (auth) by = { role: 'cell', name: auth.responder ? auth.responder.name : 'Safety cell', org: auth.cell.name, phone: auth.responder ? auth.responder.phone : '' };
      }
      if (!by && alertKeyRole(a, b.k) === 'contact') by = { role: 'contact', name: str(b.name, 60) || 'Trusted contact', org: '', phone: '' };
      if (!by) return send(res, 403, { error: 'Not authorised.' });
      const kind = ['ack', 'enroute', 'message', 'resolved'].includes(b.kind) ? b.kind : 'ack';
      const ack = { t: Date.now(), kind, message: str(b.message, 200), ...by };
      a.acks.push(ack);
      const label = { ack: 'Acknowledged', enroute: 'On the way', message: 'Message', resolved: 'Marked resolved' }[kind];
      event(a, 'ack', label + (ack.message ? ': ' + ack.message : ''), by.name + (by.role === 'cell' ? ' (' + by.org + ')' : ' (contact)'));
      if (kind === 'resolved' && by.role === 'cell' && a.status === 'active') a.status = 'resolved';
      save();
      return send(res, 200, { ok: true, ack });
    }
  }
  return send(res, 404, { error: 'Not found' });
}
function cellPublic(c, full) {
  const o = { id: c.id, name: c.name, org: c.org, smsNumber: c.smsNumber, demo: true, responders: c.responders.length };
  if (full) o.team = c.responders.map((r) => ({ name: r.name, role: r.role }));
  return o;
}

// ---------- static ----------
const TYPES = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8', '.svg': 'image/svg+xml', '.png': 'image/png', '.json': 'application/json', '.webmanifest': 'application/manifest+json', '.wasm': 'application/wasm', '.gz': 'application/gzip', '.bin': 'application/octet-stream', '.woff2': 'font/woff2', '.apk': 'application/vnd.android.package-archive' };
function serveStatic(req, res, url) {
  let rel = decodeURIComponent(url.pathname);
  if (rel === '/' || rel === '') rel = '/index.html';
  if (rel === '/track') rel = '/track.html';
  const file = path.normalize(path.join(PUBLIC, rel));
  if (!file.startsWith(PUBLIC)) { res.writeHead(403); return res.end(); }
  fs.stat(file, (err, st) => {
    if (err || !st.isFile()) { res.writeHead(404, { 'content-type': 'text/plain', ...SECURITY }); return res.end('Not found'); }
    const big = rel.startsWith('/ai/');
    const headers = { 'content-type': TYPES[path.extname(file)] || 'application/octet-stream', 'content-length': st.size, 'cache-control': big ? 'public, max-age=604800' : 'no-cache', ...SECURITY };
    if (rel === '/sw.js') headers['service-worker-allowed'] = '/';
    res.writeHead(200, headers);
    if (req.method === 'HEAD') return res.end();
    fs.createReadStream(file).pipe(res);
  });
}

http.createServer(async (req, res) => {
  const url = new URL(req.url, 'http://x');
  try {
    if (url.pathname.startsWith('/api/') && req.method === 'OPTIONS') { res.writeHead(204, CORS); return res.end(); }
    if (url.pathname.startsWith('/api/')) return await api(req, res, url);
    serveStatic(req, res, url);
  } catch (e) {
    send(res, 400, { error: e.message || 'Bad request' });
  }
}).listen(PORT, '0.0.0.0', () => console.log('Artemis relay on :' + PORT));
