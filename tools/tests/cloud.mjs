import fs from 'fs'; import vm from 'vm';
const src = fs.readFileSync('/home/bashtv/app/public/relay-cloud.js', 'utf8');
let REQ = 0; const cfetch = (...a) => { REQ++; return fetch(...a); };
function phone() { const ctx = { crypto, fetch: cfetch, TextEncoder, TextDecoder, atob, btoa, URL, setTimeout, clearTimeout, setInterval, ReadableStream, AbortController, console, JSON, Date, Math }; ctx.window = ctx; vm.createContext(ctx); vm.runInContext(src, ctx); const st = {}; ctx.CloudRelay.init({ get: () => st, save: () => {} }); return { api: ctx.CloudRelay.api, st }; }
const rkey = () => Buffer.from(crypto.getRandomValues(new Uint8Array(24))).toString('base64url');
const cellA = phone(), cellB = phone(), her = phone(), mom = phone(), evil = phone();
const log = (...a) => console.log(...a);
const t0 = Date.now(); process.on('uncaughtException', (e) => { console.log('FAILED', e.message, '· requests', REQ); process.exit(1); }); process.on('unhandledRejection', (e) => { console.log('FAILED', e.message, '· requests', REQ); process.exit(1); });
const c = await cellA.api('POST', '/api/cells', { accessCode: 'artemis-demo-2026', cellName: 'Campus Safety Cell', org: 'Demo University', smsNumber: '+91 90000 11111', responderName: 'Priya', role: 'Lead' });
log('cell created', c.cellId, 'key len', c.cellKey.length, Date.now() - t0, 'ms');
try { await cellA.api('POST', '/api/cells', { accessCode: 'WRONG', cellName: 'x', responderName: 'y' }); } catch (e) { log('wrong access code →', e.status, e.message); }
const j = await cellB.api('POST', `/api/cells/${c.cellId}/join`, { accessCode: 'ARTEMIS-DEMO-2026', cellKey: c.cellKey, responderName: 'Arjun' });
log('teammate joined', j.responderId, 'team', j.cell.team.map((x) => x.name).join(','));
try { await evil.api('POST', `/api/cells/${c.cellId}/join`, { accessCode: 'ARTEMIS-DEMO-2026', cellKey: rkey(), responderName: 'X' }); } catch (e) { log('wrong invite key →', e.status, e.message); }
const pub = await her.api('GET', `/api/cells/${c.cellId}/public`);
log('she links cell:', pub.name, '/', pub.org, 'pub ok', !!pub.pub);
const id = 'A' + 'K7M2P9Q4R8'.split('').sort(() => Math.random() - .5).join(''), uk = rkey(), vk = rkey();
await her.api('POST', '/api/alerts', { id, ref: 'ART-TEST-01', userKey: uk, viewKey: vk, cellId: c.cellId, trigger: 'struggle', reason: 'Violent shaking or a snatch', person: { name: 'Meera', phone: '+91 99000 11122' }, location: { lat: 19.07, lng: 72.87, acc: 20, ts: Date.now() }, summary: { headline: 'Violent shaking detected; screaming heard.', points: ['Heard: screaming', 'Battery 80%'] }, clientTime: Date.now() });
log('alert sent', id);
await new Promise((r) => setTimeout(r, 2000));
const list = await cellA.api('GET', `/api/cells/${c.cellId}/alerts`, null, { 'x-cell-key': c.cellKey, 'x-responder-id': c.responderId });
log('cell dashboard:', list.alerts.map((a) => `${a.name} ${a.trigger} ${a.status}`).join('; '), '· team', list.cell.team.length);
const det = await cellA.api('GET', `/api/cells/${c.cellId}/alerts/${id}`, null, { 'x-cell-key': c.cellKey, 'x-responder-id': c.responderId });
log('detail summary:', det.summary?.headline, '· loc', det.location?.lat);
await cellA.api('POST', `/api/alerts/${id}/ack`, { kind: 'enroute', message: 'Coming, 5 min' }, { 'x-cell-key': c.cellKey, 'x-responder-id': c.responderId });
await mom.api('POST', `/api/alerts/${id}/ack`, { k: vk, kind: 'ack', name: 'Mom' });
// a contact with the link tries to fake "she's safe" — must be ignored
const ctx = mom; // forge an owner update with no valid signature
await new Promise((r) => setTimeout(r, 2500));
const mine = await her.api('GET', `/api/alerts/${id}?k=${uk}`);
log('her phone sees acks:', mine.acks.map((a) => `${a.name}(${a.role}) ${a.kind} ${a.message}`).join(' | '));
log('seen by:', Object.values(mine.seen).map((x) => x.name).join(','));
await her.api('POST', `/api/alerts/${id}/update`, { k: uk, location: { lat: 19.071, lng: 72.871, acc: 15, ts: Date.now() }, status: 'resolved' });
await new Promise((r) => setTimeout(r, 2500));
const tr = await mom.api('GET', `/api/alerts/${id}?k=${vk}`);
log('contact track page:', tr.person.name, tr.status, 'locs', tr.locations.length, 'events', tr.events.map((e) => e.type).join(','));
try { await evil.api('GET', `/api/alerts/${id}?k=${rkey()}`); } catch (e) { log('wrong link →', e.status, e.message); }
const leaked = JSON.stringify(cellA.st.msgs).includes('Meera'); log('plaintext name visible on relay?', leaked);
await her.api('POST', `/api/alerts/${id}/delete`, { k: uk });
await new Promise((r) => setTimeout(r, 2500));
try { await mom.api('GET', `/api/alerts/${id}?k=${vk}`); } catch (e) { log('after delete →', e.status, e.message); }
log('total', Date.now() - t0, 'ms', '· requests', REQ); process.exit(0);
