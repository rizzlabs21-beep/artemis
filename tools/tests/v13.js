async page => {
  const B = 'http://localhost:3000';
  const browser = page.context().browser();
  const out = [];
  const seed = (extra) => ({
    role: 'woman', onboarded: true,
    profile: { name: 'Meera Iyer', phone: '+91 99000 11122', note: '' },
    contacts: [{ id: 'x', name: 'Mom', phone: '+91 98111 22333' }],
    cell: { id: '', name: 'Hostel desk', org: '', phone: '+91 90000 11111' },
    phrase: { text: 'is the blue parcel ready', variants: [], lang: 'en-IN', sensitivity: 'balanced' },
    countdown: 5, pin: '2580', ...extra,
  });
  const ctx = await browser.newContext({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 2, permissions: ['geolocation', 'microphone'], geolocation: { latitude: 19.076, longitude: 72.8777, accuracy: 20 } });
  await ctx.addInitScript((st) => {
    if (!sessionStorage.getItem('seeded')) { localStorage.setItem('artemis.v1', JSON.stringify(st)); sessionStorage.setItem('seeded', '1'); }
    window.SpeechRecognition = window.webkitSpeechRecognition = undefined; // prove nothing depends on Google speech
    window.__gum = 0;
    window.__play = async (name, times = 1) => {
      const ac = window.__ac; const b = await (await fetch('/__t/' + name)).arrayBuffer();
      const buf = await ac.decodeAudioData(b);
      for (let i = 0; i < times; i++) { const s = ac.createBufferSource(); s.buffer = buf; s.connect(window.__dest); s.start(ac.currentTime + 0.1 + i * buf.duration); }
      return buf.duration * times;
    };
    navigator.mediaDevices.getUserMedia = async () => {
      window.__gum++;
      if (!window.__ac) { const ac = (window.__ac = new AudioContext()); window.__dest = ac.createMediaStreamDestination(); const o = ac.createOscillator(); const g = ac.createGain(); g.gain.value = 0.0005; o.connect(g); g.connect(window.__dest); o.start(); }
      return window.__dest.stream.clone();
    };
  }, seed({}));
  const p = await ctx.newPage();
  p.on('pageerror', (e) => out.push('pageerror: ' + e.message));
  p.on('console', (m) => { if (m.type() === 'error') out.push('console: ' + m.text().slice(0, 200)); });
  await p.goto(B + '/#/home');
  await p.waitForTimeout(600);
  out.push('pin migrated: ' + (await p.evaluate(() => JSON.stringify({ plain: S.pin, hashed: !!S.pinH?.h, stored: localStorage.getItem('artemis.v1').includes('2580') }))));
  await p.click('[data-act=activate]');
  const t0 = Date.now();
  await p.waitForFunction(() => R.speech.status === 'listening' && Distress.status === 'listening', null, { timeout: 90000 });
  out.push(`both listening after ${Date.now() - t0} ms · engine=${await p.evaluate(() => R.speech.engine)} · getUserMedia calls=${await p.evaluate(() => window.__gum)} · motion=${await p.evaluate(() => Motion.status)}`);
  await p.screenshot({ path: '/home/bashtv/test/v1-home.png' });

  // 1) ordinary speech -> nothing
  await p.evaluate(() => window.__play('other.wav'));
  await p.waitForTimeout(5000);
  out.push('ordinary speech heard: "' + (await p.evaluate(() => R.speech.heard)) + '" countdown=' + (await p.evaluate(() => !!R.countdown)));
  // 2) SOS phrase while sound AI keeps running
  await p.evaluate(() => window.__play('phrase.wav'));
  await p.waitForFunction(() => !!R.countdown, null, { timeout: 12000 }).catch(() => {});
  out.push('phrase -> ' + (await p.evaluate(() => R.countdown ? R.countdown.trigger + ' ' + JSON.stringify(R.countdown.info) : 'NO COUNTDOWN; heard="' + R.speech.heard + '" score=' + R.speech.score)));
  await p.screenshot({ path: '/home/bashtv/test/v2-voice.png' });
  if (await p.evaluate(() => !!R.countdown)) { await p.evaluate(() => cancelCountdown()); }
  await p.waitForFunction(() => R.speech.status === 'listening' && Distress.status === 'listening', null, { timeout: 20000 }).catch(() => out.push('did not resume both'));
  // 3) scream
  await p.evaluate(() => window.__play('scream.ogg', 3));
  await p.waitForFunction(() => !!R.countdown, null, { timeout: 10000 }).catch(() => {});
  out.push('scream -> ' + (await p.evaluate(() => R.countdown ? R.countdown.trigger + ' ' + JSON.stringify(R.countdown.info) : 'none')));
  await p.waitForTimeout(5000); // let the scream recording finish
  await p.evaluate(() => cancelCountdown());
  await p.waitForTimeout(2500);
  // 4) fall: free fall then impact then still
  await p.evaluate(async () => {
    const ev = (x, y, z, r = 0) => window.dispatchEvent(new DeviceMotionEvent('devicemotion', { accelerationIncludingGravity: { x, y, z }, rotationRate: { alpha: r, beta: 0, gamma: 0 }, interval: 16 }));
    const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
    Motion.armedAt = 0;
    for (let i = 0; i < 30; i++) { ev(0.3, 9.7, 0.5); await sleep(16); } // normal (walking-ish)
    for (let i = 0; i < 12; i++) { ev(0.2, 0.5, 0.3); await sleep(16); } // ~200 ms free fall
    ev(5, 35, 8, 600); await sleep(16); // ~3.7 g impact
    for (let i = 0; i < 110; i++) { ev(0.05, 0.1, 9.8); await sleep(16); } // lying still
  });
  await p.waitForTimeout(300);
  out.push('fall -> ' + (await p.evaluate(() => R.countdown ? R.countdown.trigger + ' ' + JSON.stringify(R.countdown.info) : 'none')));
  await p.screenshot({ path: '/home/bashtv/test/v3-fall.png' });
  await p.evaluate(() => cancelCountdown());
  await p.waitForTimeout(1500);
  // 5) normal running should not trigger struggle (balanced): 1.6 g peaks, low rotation
  out.push('running -> ' + (await p.evaluate(async () => {
    const ev = (x, y, z, r) => window.dispatchEvent(new DeviceMotionEvent('devicemotion', { accelerationIncludingGravity: { x, y, z }, rotationRate: { alpha: r, beta: 0, gamma: 0 }, interval: 16 }));
    const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
    Motion.armedAt = 0;
    for (let i = 0; i < 240; i++) { const ph = Math.sin(i / 60 * 2 * Math.PI * 2.8); ev(1, 9.8 + 14 * Math.max(0, ph), 1, 120); await sleep(16); }
    return R.countdown ? R.countdown.trigger : 'none';
  })));
  // 6) struggle: violent jolts + rotation
  await p.evaluate(async () => {
    const ev = (x, y, z, r) => window.dispatchEvent(new DeviceMotionEvent('devicemotion', { accelerationIncludingGravity: { x, y, z }, rotationRate: { alpha: r, beta: r / 2, gamma: 0 }, interval: 16 }));
    const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
    for (let k = 0; k < 9; k++) { for (let i = 0; i < 6; i++) { ev(20, 25, 10, 500); await sleep(16); } for (let i = 0; i < 12; i++) { ev(0, 9.8, 0, 80); await sleep(16); } }
  });
  await p.waitForTimeout(300);
  out.push('struggle -> ' + (await p.evaluate(() => R.countdown ? R.countdown.trigger + ' ' + JSON.stringify(R.countdown.info) : 'none')));
  // let it send, then check summary + relay + sms
  await p.click('[data-act=sendNow]');
  await p.waitForURL(/#\/alert\//);
  await p.waitForTimeout(2500);
  const a = await p.evaluate(() => { const a = S.alerts[0]; return { id: a.id, k: a.viewKey, uk: a.userKey, summary: a.summary, observe: Distress.mode + '/' + Distress.status }; });
  out.push('summary: ' + JSON.stringify(a.summary) + ' · sound AI during alert: ' + a.observe);
  const rel = await p.evaluate(async ([id, k]) => (await (await fetch('/api/alerts/' + id + '?k=' + encodeURIComponent(k))).json()), [a.id, a.k]);
  out.push('relay summary: ' + rel.summary?.headline + ' · trigger ' + rel.trigger);
  await p.screenshot({ path: '/home/bashtv/test/v4-alert.png', fullPage: true });
  // end alert with PIN (hashed check)
  out.push('pin check: ' + (await p.evaluate(async () => [await checkPin('2580'), await checkPin('1111')].join(','))));
  // delete from relay
  await p.evaluate(async (a) => { const x = S.alerts[0]; await endAlert(x); }, a);
  const del = await p.evaluate(async ([id, uk]) => (await (await fetch('/api/alerts/' + id + '/delete', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ k: uk }) })).json()), [a.id, a.uk]);
  const gone = await p.evaluate(async ([id, k]) => (await fetch('/api/alerts/' + id + '?k=' + encodeURIComponent(k))).status, [a.id, a.k]);
  out.push('delete: ' + JSON.stringify(del) + ' then GET -> ' + gone);
  // settings screen
  await p.goto(B + '/#/settings/ai'); await p.waitForTimeout(500);
  await p.screenshot({ path: '/home/bashtv/test/v5-settings.png', fullPage: true });
  await ctx.close();
  return out.join('\n');
}
