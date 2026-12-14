// Artemis cloud relay — no server of our own, no API key.
// Alerts, safety cells and acknowledgements travel as END-TO-END ENCRYPTED messages through the free
// public ntfy.sh message service. ntfy only ever sees random topic names and ciphertext.
//  • Cell IDs are derived from the cell's public keys, so a woman's phone can check it really is that cell.
//  • Alerts sent to a cell are encrypted to the cell's public key (ECDH P-256 + AES-GCM): only phones
//    holding the cell's invite key can read them.
//  • Each alert has its own key (from the private tracking link); her own updates are signed (ECDSA),
//    so nobody with the link can fake "she's safe".
//  • ntfy keeps messages for 12 hours; phones keep their own copy, so dashboards and history stay.
// Exposes the same paths as server.js so app.js and track.html can use either.
(function () {
  const HOST = 'https://ntfy.sh';
  const ACCESS = 'ARTEMIS-DEMO-2026';
  const ALPHA = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
  const C = crypto.subtle, te = new TextEncoder(), td = new TextDecoder();
  const ECDH = { name: 'ECDH', namedCurve: 'P-256' }, ECDSA = { name: 'ECDSA', namedCurve: 'P-256' }, SIG = { name: 'ECDSA', hash: 'SHA-256' };

  // ---------- small helpers
  const b64u = (buf) => { const b = new Uint8Array(buf); let s = ''; for (let i = 0; i < b.length; i++) s += String.fromCharCode(b[i]); return btoa(s).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, ''); };
  const unb64u = (s) => { s = String(s).replace(/-/g, '+').replace(/_/g, '/'); while (s.length % 4) s += '='; const bin = atob(s); const b = new Uint8Array(bin.length); for (let i = 0; i < bin.length; i++) b[i] = bin.charCodeAt(i); return b; };
  const sha = async (x) => new Uint8Array(await C.digest('SHA-256', typeof x === 'string' ? te.encode(x) : x));
  const rand = (n) => crypto.getRandomValues(new Uint8Array(n));
  const code = (n) => [...rand(n)].map((x) => ALPHA[x % 32]).join('');
  const str = (v, n) => String(v ?? '').trim().slice(0, n);
  const fail = (status, msg) => { const e = new Error(msg); e.status = status; return e; };
  const netFail = () => { const e = new Error('No connection to the Artemis relay'); e.network = true; return e; };
  const topic = async (kind, x) => 'artm' + kind + '-' + b64u(await sha('artemis-topic|' + kind + '|' + x)).slice(0, 40);
  const keyCache = new Map();
  async function aesKey(purpose, secret) {
    const id = purpose + '|' + secret; if (keyCache.has(id)) return keyCache.get(id);
    const k = await C.importKey('raw', await sha('artemis-key|' + id), 'AES-GCM', false, ['encrypt', 'decrypt']);
    keyCache.set(id, k); return k;
  }
  async function seal(key, obj) {
    const iv = rand(12); const ct = new Uint8Array(await C.encrypt({ name: 'AES-GCM', iv }, key, te.encode(JSON.stringify(obj))));
    const out = new Uint8Array(12 + ct.length); out.set(iv); out.set(ct, 12); return b64u(out);
  }
  async function unseal(key, s) { const b = unb64u(s); return JSON.parse(td.decode(await C.decrypt({ name: 'AES-GCM', iv: b.slice(0, 12) }, key, b.slice(12)))); }
  const jwkPub = (xy) => ({ kty: 'EC', crv: 'P-256', x: xy[0], y: xy[1], ext: true });
  const jwkPriv = (j) => ({ kty: 'EC', crv: 'P-256', x: j.x, y: j.y, d: j.d, ext: true });
  async function keypair(alg, uses) { const k = await C.generateKey(alg, true, uses); const pv = await C.exportKey('jwk', k.privateKey); return { pub: [pv.x, pv.y], priv: jwkPriv(pv) }; }
  async function ecdhKey(privJwk, pubXY) {
    const priv = await C.importKey('jwk', privJwk, ECDH, false, ['deriveBits']);
    const pub = await C.importKey('jwk', jwkPub(pubXY), ECDH, false, []);
    const bits = await C.deriveBits({ name: 'ECDH', public: pub }, priv, 256);
    return C.importKey('raw', await sha(new Uint8Array(bits)), 'AES-GCM', false, ['encrypt', 'decrypt']);
  }
  async function sealTo(pubXY, obj) { const eph = await keypair(ECDH, ['deriveBits']); return { e: eph.pub, c: await seal(await ecdhKey(eph.priv, pubXY), obj) }; }
  async function openFrom(privJwk, m) { return unseal(await ecdhKey(privJwk, m.e), m.c); }
  async function sign(privJwk, s) { const k = await C.importKey('jwk', privJwk, ECDSA, false, ['sign']); return b64u(await C.sign(SIG, k, te.encode(s))); }
  async function verify(pubXY, s, sig) { try { const k = await C.importKey('jwk', jwkPub(pubXY), ECDSA, false, ['verify']); return await C.verify(SIG, k, unb64u(sig), te.encode(s)); } catch { return false; } }
  async function cellIdFor(pub, spub) { const h = await sha(pub.join('.') + '|' + spub.join('.')); return 'CELL-' + [...h.slice(0, 8)].map((x) => ALPHA[x % 32]).join(''); }

  // ---------- storage (the app passes its encrypted settings object; track.html uses localStorage)
  let store = { get: () => (window.__cloudStore ||= {}), save: () => {} };
  const D = () => { const s = store.get(); s.cells ||= {}; s.recs ||= {}; s.inbox ||= {}; s.mine ||= {}; s.msgs ||= {}; s.seen ||= {}; return s; };
  let saveT = null; const save = () => { clearTimeout(saveT); saveT = setTimeout(() => { try { store.save(); } catch {} }, 300); };

  // ---------- network: one shared, throttled poller (ntfy.sh allows ~1 request / 5 s sustained)
  const fresh = new Map(); // topic -> last poll time (this session)
  let lastReq = 0, inflight = null;
  const health = { at: 0, ok: false };
  // after a "too many requests" reply, pause all relay traffic briefly instead of making it worse
  let coolUntil = 0;
  const cooling = () => { if (Date.now() < coolUntil) throw fail(429, 'The free relay is busy. Retrying shortly.'); };
  const cool = () => { coolUntil = Date.now() + 20000; };
  function addMsg(t, m) {
    const box = (D().msgs[t] ||= []);
    if (box.some((x) => x.id === m.id)) return false;
    box.push({ id: m.id, time: m.time, message: m.message });
    box.sort((a, b) => a.time - b.time);
    if (box.length > 400) box.splice(0, box.length - 400);
    save(); return true;
  }
  async function publish(t, text) {
    if (text.length > 4000) throw fail(413, 'Alert too large for the relay');
    cooling();
    let r; try { r = await fetch(`${HOST}/${t}`, { method: 'POST', body: text, cache: 'no-store', referrerPolicy: 'no-referrer' }); } catch { throw netFail(); }
    if (r.status === 429) { cool(); throw fail(429, 'The free relay is busy. Wait a minute and try again.'); }
    if (!r.ok) throw fail(r.status, 'Relay error ' + r.status);
    const j = await r.json(); addMsg(t, j); return j;
  }
  // Live stream: one long-lived connection delivers new messages instantly for every topic this phone
  // is watching. It counts as a single request, so phones stay far inside ntfy.sh's limits.
  const want = new Map(); // topic -> last time it was asked for
  const SS = { ctrl: null, topics: new Set(), ok: false, timer: null, fails: 0, lastData: 0 };
  const listeners = new Set();
  function scheduleStream(ms) { clearTimeout(SS.timer); SS.timer = setTimeout(startStream, ms); }
  function wantTopics(ts) {
    const now = Date.now(); let missing = false;
    for (const t of ts) { want.set(t, now); if (!SS.topics.has(t)) missing = true; }
    if (missing && typeof ReadableStream !== 'undefined') scheduleStream(SS.ok ? 1200 : 300);
  }
  async function startStream() {
    const now = Date.now();
    for (const [t, at] of want) if (now - at > 120000) want.delete(t);
    const ts = [...want.keys()].slice(-30);
    try { SS.ctrl?.abort(); } catch {}
    SS.ok = false; SS.topics = new Set(); SS.ctrl = null;
    if (!ts.length) return;
    const ctrl = new AbortController(); SS.ctrl = ctrl;
    const known = ts.map((t) => D().msgs[t]?.at?.(-1)?.time || 0);
    const since = known.some((x) => !x) ? 'all' : Math.min(...known) - 5;
    try {
      const r = await fetch(`${HOST}/${ts.join(',')}/json?since=${since}`, { signal: ctrl.signal, cache: 'no-store', referrerPolicy: 'no-referrer' });
      if (!r.ok || !r.body) throw new Error('stream ' + r.status);
      SS.topics = new Set(ts); SS.ok = true; SS.lastData = Date.now();
      const rd = r.body.getReader(); let buf = '';
      for (;;) {
        const { value, done } = await rd.read(); if (done) break;
        SS.lastData = Date.now(); SS.fails = 0;
        buf += td.decode(value, { stream: true });
        let i; while ((i = buf.indexOf('\n')) >= 0) {
          const line = buf.slice(0, i); buf = buf.slice(i + 1);
          let m; try { m = JSON.parse(line); } catch { continue; }
          if (m.event === 'message' && SS.topics.has(m.topic) && addMsg(m.topic, m)) listeners.forEach((f) => { try { f(m.topic); } catch {} });
        }
      }
    } catch {}
    if (SS.ctrl === ctrl) { SS.ok = false; SS.topics = new Set(); SS.fails++; scheduleStream(Math.min(30000, 1500 * SS.fails)); }
  }
  // ntfy sends a keepalive every ~45 s; if the line goes quiet the connection died (e.g. network switch)
  setInterval(() => { if (SS.ok && Date.now() - SS.lastData > 75000) { try { SS.ctrl?.abort(); } catch {} } }, 15000);
  if (typeof addEventListener === 'function') addEventListener('online', () => scheduleStream(200));

  async function pull(topics, maxAge = 6000) {
    topics = [...new Set(topics)];
    wantTopics(topics);
    const now = Date.now();
    const need = topics.filter((t) => maxAge === 0 || (!(SS.ok && SS.topics.has(t)) && now - (fresh.get(t) || 0) > maxAge));
    if (need.length) {
      if (inflight) { try { await inflight; } catch {} }
      if (maxAge > 0 && Date.now() - lastReq < 2500 && need.every((t) => D().msgs[t])) return topics.map((t) => D().msgs[t] || []);
      inflight = (async () => {
        for (let i = 0; i < need.length; i += 15) {
          const chunk = need.slice(i, i + 15);
          const known = chunk.map((t) => D().msgs[t]?.at?.(-1)?.time || 0);
          const since = known.some((x) => !x) ? 'all' : Math.min(...known) - 5;
          cooling(); lastReq = Date.now();
          let r; try { r = await fetch(`${HOST}/${chunk.join(',')}/json?poll=1&since=${since}`, { cache: 'no-store', referrerPolicy: 'no-referrer' }); } catch { throw netFail(); }
          if (r.status === 429) { cool(); throw fail(429, 'The free relay is busy. Retrying shortly.'); }
          if (!r.ok) throw fail(r.status, 'Relay error ' + r.status);
          for (const line of (await r.text()).split('\n')) {
            if (!line.trim()) continue;
            let m; try { m = JSON.parse(line); } catch { continue; }
            if (m.event === 'message' && chunk.includes(m.topic)) addMsg(m.topic, m);
          }
          for (const t of chunk) { (D().msgs[t] ||= []); fresh.set(t, Date.now()); }
        }
      })();
      try { await inflight; }
      catch (e) { if (maxAge === 0 || !topics.every((t) => D().msgs[t])) throw e; } // keep showing what we have
      finally { inflight = null; }
    }
    return topics.map((t) => D().msgs[t] || []);
  }

  // ---------- cells
  async function cellTopics(id) { return { rec: await topic('c', id), inbox: await topic('i', id) }; }
  async function readCellRecord(id, force, retry = true) {
    const cached = D().recs[id];
    if (cached && !force) return cached;
    const got = await readCellRecordOnce(id, force);
    if (got || !retry) return got;
    await new Promise((z) => setTimeout(z, 1800)); // ntfy needs a moment before a new message can be read back
    return readCellRecordOnce(id, true);
  }
  async function readCellRecordOnce(id, force) {
    const cached = D().recs[id];
    const t = await topic('c', id), key = await aesKey('cell', id);
    const [msgs] = await pull([t], force ? 0 : 60000);
    let best = null;
    for (const m of msgs) {
      try {
        const o = await unseal(key, m.message); const rec = JSON.parse(o.p);
        if (rec.id !== id || (await cellIdFor(rec.pub, rec.spub)) !== id) continue; // self-certifying ID
        if (!(await verify(rec.spub, o.p, o.s))) continue;
        if (!best || rec.at > best.at) best = rec;
      } catch {}
    }
    if (best) { D().recs[id] = best; save(); }
    return best || cached || null;
  }
  async function publishCell(c) {
    const rec = { ...c.rec, at: Date.now() };
    const p = JSON.stringify(rec);
    await publish(await topic('c', c.rec.id), await seal(await aesKey('cell', c.rec.id), { p, s: await sign(c.sigPriv, p) }));
    c.rec = rec; D().recs[rec.id] = rec; c.publishedAt = Date.now(); save();
  }
  async function publishMember(c, me) {
    await publish(await topic('m', c.rec.id + '.' + c.cellKey), await seal(await aesKey('members', c.rec.id + '.' + c.cellKey), me));
  }
  const cellPublic = (rec, team) => {
    const o = { id: rec.id, name: rec.name, org: rec.org || '', smsNumber: rec.smsNumber || '', demo: true, pub: rec.pub, responders: team ? team.length : undefined };
    if (team) o.team = team.map((r) => ({ name: r.name, role: r.role }));
    return o;
  };
  async function unlockCell(id, cellKey) {
    const have = D().cells[id];
    if (have && have.cellKey === cellKey) return have;
    const rec = await readCellRecord(id, true);
    if (!rec) throw fail(404, 'Safety cell not found. Ask a teammate to open their dashboard, then try again.');
    let priv; try { priv = await unseal(await aesKey('cellpriv', id + '.' + cellKey), rec.encPriv); } catch { throw fail(403, 'Cell ID or invite key is wrong.'); }
    const c = { rec, cellKey, ecdhPriv: priv.e, sigPriv: priv.s, members: {}, publishedAt: rec.at };
    D().cells[id] = c; save(); return c;
  }

  // ---------- alerts
  async function alertTopic(id, vk) { return topic('a', id + '.' + vk); }
  const opened = new Map(); // message id -> decrypted + verified payload (or null)
  async function foldAlert(id, vk, msgs) {
    const key = await aesKey('alert', id + '.' + vk);
    let A = null, spub = null;
    for (const m of msgs) {
      let o = opened.get(m.id);
      if (o === undefined) {
        try { const x = await unseal(key, m.message); o = { ...x, p: JSON.parse(x.p), raw: x.p, t: m.time * 1000 }; } catch { o = null; }
        opened.set(m.id, o);
      }
      if (!o) continue;
      const p = o.p;
      if (p.k === 'create') {
        if (A || p.id !== id) continue;
        if (o.ok === undefined) o.ok = await verify(p.spub, o.raw, o.s);
        if (!o.ok) continue;
        spub = p.spub;
        const loc = p.location || null;
        A = { id, ref: p.ref, cellId: p.cellId || null, cellName: p.cellName || null, createdAt: o.t, clientTime: p.clientTime || o.t, test: !!p.test, trigger: p.trigger || 'manual', reason: p.reason || '', summary: p.summary ? { ...p.summary, at: o.t } : null, status: 'active',
          person: p.person || { name: 'Artemis user' }, location: loc, locations: loc ? [loc] : [], events: [], acks: [], seen: {}, updatedAt: o.t };
        A.events.push({ t: o.t, type: 'created', text: (A.test ? 'Test alert' : 'SOS alert') + (A.reason ? ' (' + A.reason + ')' : '') + ' received by relay' + (p.queuedAt ? ' (sent from offline queue)' : ''), by: 'Relay' });
        continue;
      }
      if (!A) continue;
      if (p.k === 'upd' || p.k === 'del') {
        if (o.ok === undefined) o.ok = await verify(spub, o.raw, o.s);
        if (!o.ok) continue; // not signed by her phone: ignored
        if (p.k === 'del') return { deleted: true };
        if (p.location) { A.location = p.location; A.locations.push(p.location); if (A.locations.length > 200) A.locations.shift(); }
        if (p.status && ['resolved', 'cancelled'].includes(p.status) && A.status === 'active') { A.status = p.status; A.events.push({ t: o.t, type: p.status, text: p.status === 'resolved' ? 'She marked herself safe' : 'Alert cancelled by her', by: A.person.name }); }
        if (p.note) A.events.push({ t: o.t, type: 'note', text: str(p.note, 200), by: A.person.name });
        if (p.summary) A.summary = { ...p.summary, at: o.t };
        A.updatedAt = o.t; continue;
      }
      if (p.k === 'ack') {
        const kind = ['ack', 'enroute', 'message', 'resolved'].includes(p.kind) ? p.kind : 'ack';
        const ack = { t: o.t, kind, message: str(p.message, 200), role: p.role === 'cell' ? 'cell' : 'contact', name: str(p.name, 60) || 'Trusted contact', org: str(p.org, 80), phone: str(p.phone, 30) };
        A.acks.push(ack);
        const label = { ack: 'Acknowledged', enroute: 'On the way', message: 'Message', resolved: 'Marked resolved' }[kind];
        A.events.push({ t: o.t, type: 'ack', text: label + (ack.message ? ': ' + ack.message : ''), by: ack.name + (ack.role === 'cell' ? ' (' + ack.org + ')' : ' (contact)') });
        if (kind === 'resolved' && ack.role === 'cell' && A.status === 'active') A.status = 'resolved';
        A.updatedAt = o.t; continue;
      }
      if (p.k === 'seen' && p.rid && !A.seen[p.rid]) {
        A.seen[p.rid] = { t: o.t, name: str(p.name, 60) };
        A.events.push({ t: o.t, type: 'seen', text: 'Alert received on safety cell dashboard', by: str(p.name, 60) });
      }
    }
    if (A) { A.events = A.events.slice(-80); A.locations = A.locations.slice(-30); }
    return A;
  }
  async function getAlert(id, vk, maxAge) { const t = await alertTopic(id, vk); const [msgs] = await pull([t], maxAge); return foldAlert(id, vk, msgs); }
  const summaryOf = (a) => ({ id: a.id, ref: a.ref, createdAt: a.createdAt, test: a.test, trigger: a.trigger, reason: a.reason || '', status: a.status, name: a.person.name, location: a.location, acks: a.acks.length,
    cellAcked: a.acks.some((x) => x.role === 'cell'), lastAck: a.acks[a.acks.length - 1] || null, updatedAt: a.updatedAt });
  async function ownerPost(id, payload) {
    const me = D().mine[id]; if (!me) throw fail(403, 'Not authorised.');
    const p = JSON.stringify(payload);
    return publish(await alertTopic(id, me.vk), await seal(await aesKey('alert', id + '.' + me.vk), { p, s: await sign(me.sigPriv, p) }));
  }
  const cleanLoc = (l) => l && Number.isFinite(+l.lat) && Number.isFinite(+l.lng) ? { lat: +(+l.lat).toFixed(6), lng: +(+l.lng).toFixed(6), acc: l.acc != null ? Math.round(+l.acc) : null, ts: +l.ts || Date.now(), speed: l.speed ?? null, heading: l.heading ?? null } : null;
  const cleanSummary = (x, n = 8) => x && typeof x === 'object' && x.headline ? { headline: str(x.headline, 240), points: Array.isArray(x.points) ? x.points.slice(0, n).map((q) => str(q, 160)).filter(Boolean) : [] } : null;

  // ---------- the API (same paths as server.js)
  async function api(method, path, body = {}, headers = {}) {
    const u = new URL(path, 'https://x'); const p = u.pathname.split('/').filter(Boolean); const m = method;
    body = body || {};
    if (p[1] === 'health') {
      // the app asks every few seconds; answer from the live connection, check the network at most once a minute
      if (SS.ok || Date.now() - health.at < 60000) { if (SS.ok || health.ok) return { ok: true, relay: 'cloud' }; throw netFail(); }
      health.at = Date.now();
      try { const r = await fetch(HOST + '/v1/health', { cache: 'no-store' }); health.ok = r.ok; } catch { health.ok = false; }
      if (!health.ok) throw netFail();
      return { ok: true, relay: 'cloud' };
    }

    if (p[1] === 'cells' && p.length === 2 && m === 'POST') {
      if (str(body.accessCode, 40).toUpperCase() !== ACCESS) throw fail(403, 'Access code not recognised.');
      const name = str(body.cellName, 80), rname = str(body.responderName, 60);
      if (!name || !rname) throw fail(400, 'Cell name and your name are required.');
      const ek = await keypair(ECDH, ['deriveBits']), sk = await keypair(ECDSA, ['sign', 'verify']);
      const id = await cellIdFor(ek.pub, sk.pub), cellKey = b64u(rand(24));
      const rec = { v: 1, id, name, org: str(body.org, 80), smsNumber: str(body.smsNumber, 30), pub: ek.pub, spub: sk.pub, encPriv: await seal(await aesKey('cellpriv', id + '.' + cellKey), { e: ek.priv, s: sk.priv }), at: Date.now() };
      const c = { rec, cellKey, ecdhPriv: ek.priv, sigPriv: sk.priv, members: {} };
      const me = { rid: 'R' + code(8), name: rname, phone: str(body.responderPhone, 30), role: str(body.role, 40) || 'Responder', at: Date.now() };
      c.members[me.rid] = me; c.me = me;
      await publishCell(c); await publishMember(c, me);
      D().cells[id] = c; save();
      return { cellId: id, cellKey, responderId: me.rid, cell: cellPublic(rec, [me]) };
    }
    if (p[1] === 'cells' && p[2] && p[3] === 'join' && m === 'POST') {
      if (str(body.accessCode, 40).toUpperCase() !== ACCESS) throw fail(403, 'Access code not recognised.');
      const rname = str(body.responderName, 60); if (!rname) throw fail(400, 'Your name is required.');
      const c = await unlockCell(p[2].toUpperCase(), str(body.cellKey, 100));
      const me = { rid: 'R' + code(8), name: rname, phone: str(body.responderPhone, 30), role: str(body.role, 40) || 'Responder', at: Date.now() };
      c.members[me.rid] = me; c.me = me; await publishMember(c, me);
      try { const mk = await aesKey('members', c.rec.id + '.' + c.cellKey); const [mm] = await pull([await topic('m', c.rec.id + '.' + c.cellKey)], 0); for (const x of mm) { try { const o = await unseal(mk, x.message); if (o.rid) c.members[o.rid] = o; } catch {} } } catch {}
      save();
      return { cellId: c.rec.id, cellKey: c.cellKey, responderId: me.rid, cell: cellPublic(c.rec, Object.values(c.members)) };
    }
    if (p[1] === 'cells' && p[2] && p[3] === 'public' && m === 'GET') {
      const rec = await readCellRecord(p[2].toUpperCase(), true);
      if (!rec) throw fail(404, 'No safety cell with that ID yet. Ask the cell to open their dashboard, then try again.');
      return cellPublic(rec);
    }
    if (p[1] === 'cells' && p[2] && p[3] === 'alerts' && m === 'GET') {
      const id = p[2].toUpperCase();
      const c = await unlockCell(id, String(headers['x-cell-key'] || '')).catch((e) => { throw e.status === 403 ? fail(403, 'Not authorised for this cell.') : e; });
      const rid = String(headers['x-responder-id'] || '');
      // keep the cell discoverable (ntfy forgets after 12 h) and keep my membership listed
      if (Date.now() - (c.publishedAt || 0) > 6 * 3600e3) { c.publishedAt = Date.now(); publishCell(c).catch(() => { c.publishedAt = 0; }); if (c.me) publishMember(c, c.me).catch(() => {}); }
      const T = await cellTopics(id), Tm = await topic('m', id + '.' + c.cellKey);
      const inbox = (D().inbox[id] ||= {});
      const known = Object.entries(inbox).filter(([, x]) => Date.now() - x.at < 7 * 86400e3);
      const aTopics = await Promise.all(known.map(([aid, x]) => alertTopic(aid, x.vk)));
      const [inMsgs, memMsgs] = await pull([T.inbox, Tm, ...aTopics]);
      const mk = await aesKey('members', id + '.' + c.cellKey);
      for (const mm of memMsgs) { if (opened.has(mm.id)) continue; opened.set(mm.id, 1); try { const x = await unseal(mk, mm.message); if (x.rid) c.members[x.rid] = x; } catch {} }
      let added = false;
      for (const mm of inMsgs) {
        if (opened.has(mm.id)) continue; opened.set(mm.id, 1);
        try { const x = await openFrom(c.ecdhPriv, JSON.parse(mm.message)); if (/^A[A-Z0-9]{10}$/.test(x.id) && x.vk && !inbox[x.id]) { inbox[x.id] = { vk: x.vk, at: mm.time * 1000 }; added = true; } } catch {}
      }
      if (added) { save(); for (const [aid, x] of Object.entries(inbox)) await pull([await alertTopic(aid, x.vk)], 0).catch(() => {}); }
      const list = [];
      for (const [aid, x] of Object.entries(inbox)) {
        if (Date.now() - x.at > 7 * 86400e3) { delete inbox[aid]; continue; }
        const a = await foldAlert(aid, x.vk, D().msgs[await alertTopic(aid, x.vk)] || []);
        if (!a || a.deleted) continue;
        list.push(a);
        const me = c.members[rid];
        const sk = aid + '.' + rid;
        if (me && !a.seen[rid] && !D().seen[sk]) {
          D().seen[sk] = 1; save();
          const t = await alertTopic(aid, x.vk);
          publish(t, await seal(await aesKey('alert', aid + '.' + x.vk), { p: JSON.stringify({ k: 'seen', rid, name: me.name }) })).catch(() => { delete D().seen[sk]; });
        }
      }
      list.sort((a, b) => b.createdAt - a.createdAt);
      if (p[4]) { const a = list.find((x) => x.id === p[4]); if (!a) throw fail(404, 'Alert not found.'); return { ...a, cellName: c.rec.name }; }
      return { cell: cellPublic(c.rec, Object.values(c.members)), alerts: list.slice(0, 100).map(summaryOf) };
    }

    if (p[1] === 'alerts' && p.length === 2 && m === 'POST') {
      const id = str(body.id, 20), vk = str(body.viewKey, 100), uk = str(body.userKey, 100);
      if (!/^A[A-Z0-9]{10}$/.test(id) || uk.length < 20 || vk.length < 20) throw fail(400, 'Malformed alert.');
      const mine = D().mine[id];
      if (mine?.created) return { id, ref: mine.ref, duplicate: true };
      const cellId = str(body.cellId, 20).toUpperCase() || null;
      let rec = null;
      if (cellId) { rec = await readCellRecord(cellId); if (!rec) throw fail(404, 'The linked safety cell could not be found on the relay.'); }
      const sk = mine?.sigPriv ? { priv: mine.sigPriv, pub: mine.spub } : await keypair(ECDSA, ['sign', 'verify']);
      const ref = str(body.ref, 30) || 'ART-' + code(4) + '-' + code(2);
      D().mine[id] = { vk, ukh: b64u(await sha(uk)), sigPriv: sk.priv, spub: sk.pub, ref, at: Date.now() }; save();
      const person = body.person || {};
      const trig = ['voice', 'manual', 'duress', 'test', 'sound', 'fall', 'struggle', 'checkin'].includes(body.trigger) ? body.trigger : 'manual';
      const payload = { k: 'create', id, ref, cellId, cellName: rec?.name || null, clientTime: +body.clientTime || Date.now(), test: !!body.test, trigger: trig, reason: str(body.reason, 160),
        person: { name: str(person.name, 60) || 'Artemis user', phone: str(person.phone, 30), note: str(person.note, 300) }, location: cleanLoc(body.location), summary: cleanSummary(body.summary, 4), queuedAt: body.queuedAt || undefined, spub: sk.pub };
      const t = await alertTopic(id, vk), key = await aesKey('alert', id + '.' + vk);
      const raw = JSON.stringify(payload);
      await publish(t, await seal(key, { p: raw, s: await sign(sk.priv, raw) }));
      if (rec) await publish(await topic('i', cellId), JSON.stringify(await sealTo(rec.pub, { id, vk, at: Date.now() })));
      D().mine[id].created = true; save();
      return { id, ref };
    }
    if (p[1] === 'alerts' && p[2]) {
      const id = p[2], me = D().mine[id];
      const isOwner = async (k) => !!(me && k && b64u(await sha(String(k))) === me.ukh);
      if (m === 'GET' && !p[3]) {
        const k = u.searchParams.get('k') || '';
        const vk = (await isOwner(k)) ? me.vk : k;
        if (!vk) throw fail(403, 'Link is not valid.');
        const a = await getAlert(id, vk);
        if (!a) throw fail(404, 'Alert not found. It may have expired from the relay.');
        if (a.deleted) throw fail(404, 'This alert was deleted.');
        return a;
      }
      if (m === 'POST' && p[3] === 'update') {
        if (!(await isOwner(body.k))) throw fail(403, 'Not authorised.');
        const now = Date.now(); const upd = { k: 'upd' }; let any = false;
        const loc = cleanLoc(body.location);
        // location every 20 s at most: the free relay allows ~250 messages a day per phone
        if (loc && now - (me.locAt || 0) > 20000) { upd.location = loc; any = true; }
        if (body.status && ['resolved', 'cancelled'].includes(body.status)) { upd.status = body.status; any = true; }
        if (body.note) { upd.note = str(body.note, 200); any = true; }
        const sm = cleanSummary(body.summary, 6);
        if (sm && JSON.stringify(sm) !== me.lastSummary && (now - (me.sumAt || 0) > 45000 || upd.status || upd.note)) { upd.summary = sm; any = true; }
        if (any) {
          await ownerPost(id, upd);
          if (upd.location) me.locAt = now;
          if (upd.summary) { me.lastSummary = JSON.stringify(sm); me.sumAt = now; }
          save();
        }
        return (await getAlert(id, me.vk).catch(() => null)) || { id };
      }
      if (m === 'POST' && p[3] === 'delete') {
        if (!(await isOwner(body.k))) throw fail(403, 'Not authorised.');
        await ownerPost(id, { k: 'del' }).catch(() => {});
        delete D().msgs[await alertTopic(id, me.vk)]; delete D().mine[id]; save();
        return { ok: true, deleted: true };
      }
      if (m === 'POST' && p[3] === 'ack') {
        let vk = null, by = null;
        if (headers['x-cell-key']) {
          for (const [cid, c] of Object.entries(D().cells)) {
            if (c.cellKey !== headers['x-cell-key'] || !D().inbox[cid]?.[id]) continue;
            vk = D().inbox[cid][id].vk; const r = c.members[headers['x-responder-id']];
            by = { role: 'cell', name: r ? r.name : 'Safety cell', org: c.rec.name, phone: r ? r.phone : '' };
          }
        }
        if (!by && body.k) { vk = body.k; by = { role: 'contact', name: str(body.name, 60) || 'Trusted contact', org: '', phone: '' }; }
        if (!by) throw fail(403, 'Not authorised.');
        const a = await getAlert(id, vk); if (!a || a.deleted) throw fail(404, 'Alert not found.');
        const kind = ['ack', 'enroute', 'message', 'resolved'].includes(body.kind) ? body.kind : 'ack';
        const ack = { k: 'ack', kind, message: str(body.message, 200), ...by };
        await publish(await alertTopic(id, vk), await seal(await aesKey('alert', id + '.' + vk), { p: JSON.stringify(ack) }));
        return { ok: true, ack: { ...ack, t: Date.now() } };
      }
    }
    throw fail(404, 'Not found');
  }

  window.CloudRelay = {
    api,
    host: HOST,
    onMessage(f) { listeners.add(f); return () => listeners.delete(f); },
    get live() { return SS.ok; },
    init(s) {
      store = s;
      try { const d = D(), old = Date.now() / 1000 - 8 * 86400; for (const [t, box] of Object.entries(d.msgs)) if (!box.length || box[box.length - 1].time < old) delete d.msgs[t]; } catch {}
    },
    clear() { const s = store.get(); for (const k of Object.keys(s)) delete s[k]; opened.clear(); fresh.clear(); want.clear(); startStream(); save(); },
  };
})();
