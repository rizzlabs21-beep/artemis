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
    countdown: 5, ...extra,
  });

  // ---------- 1) distress sound: normal speech first (should NOT trigger), then a scream
  const ctx = await browser.newContext({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 2, permissions: ['geolocation', 'microphone'], geolocation: { latitude: 19.076, longitude: 72.8777, accuracy: 20 } });
  await ctx.addInitScript((st) => {
    localStorage.setItem('artemis.v1', JSON.stringify(st));
    window.SpeechRecognition = window.webkitSpeechRecognition = undefined; // isolate the sound model
    window.__play = async (name, times) => {
      const ac = window.__ac; const b = await (await fetch('/__t/' + name + '.ogg')).arrayBuffer();
      const buf = await ac.decodeAudioData(b);
      for (let i = 0; i < times; i++) { const s = ac.createBufferSource(); s.buffer = buf; s.connect(window.__dest); s.start(ac.currentTime + i * buf.duration); }
    };
    navigator.mediaDevices.getUserMedia = async () => {
      const ac = (window.__ac = new AudioContext()); window.__dest = ac.createMediaStreamDestination();
      const o = ac.createOscillator(); const g = ac.createGain(); g.gain.value = 0.0005; o.connect(g); g.connect(window.__dest); o.start();
      return window.__dest.stream;
    };
  }, seed({ ai: { sound: true, soundSensitivity: 'balanced', journey: false } }));
  const p = await ctx.newPage();
  p.on('pageerror', (e) => out.push('pageerror: ' + e.message));
  p.on('console', (m) => { if (m.type() === 'error') out.push('console: ' + m.text().slice(0, 200)); });
  await p.goto(B + '/#/home');
  await p.click('[data-act=activate]');
  const t0 = Date.now();
  await p.waitForFunction(() => Distress.status === 'listening', null, { timeout: 30000 });
  out.push('model ready in ' + (Date.now() - t0) + 'ms, backend ' + (await p.evaluate(() => Distress.backend)));
  await p.screenshot({ path: '/home/bashtv/test/ai1-home.png' });
  await p.evaluate(() => window.__play('speech', 4));
  await p.waitForTimeout(4000);
  out.push('after speech: countdown=' + (await p.evaluate(() => !!R.countdown)) + ' maxLevel label=' + (await p.evaluate(() => Distress.label)) + ' infer ' + (await p.evaluate(() => Distress.lastMs)) + 'ms');
  await p.evaluate(() => window.__play('scream', 3));
  await p.waitForSelector('#cdNum', { timeout: 8000 });
  await p.screenshot({ path: '/home/bashtv/test/ai2-countdown.png' });
  out.push('countdown: ' + (await p.evaluate(() => JSON.stringify(R.countdown.info))));
  await p.click('[data-act=sendNow]');
  await p.waitForURL(/#\/alert\//);
  await p.waitForTimeout(1200);
  const a = await p.evaluate(() => { const a = S.alerts[0]; return { trigger: a.trigger, heard: a.heard, body: smsBody(a) }; });
  out.push('alert: ' + a.trigger + ' / ' + a.heard + '\n' + a.body);
  await p.screenshot({ path: '/home/bashtv/test/ai3-alert.png', fullPage: true });
  await ctx.close();

  // ---------- 2) journey check: move 300 m, then stop
  const c2 = await browser.newContext({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 2, permissions: ['geolocation'], geolocation: { latitude: 19.076, longitude: 72.8777, accuracy: 15 } });
  await c2.addInitScript((st) => { localStorage.setItem('artemis.v1', JSON.stringify(st)); window.SpeechRecognition = window.webkitSpeechRecognition = undefined; },
    seed({ ai: { sound: false, journey: true, stopMinutes: 0.1, checkinSeconds: 6 } }));
  const q = await c2.newPage();
  q.on('pageerror', (e) => out.push('pageerror2: ' + e.message));
  await q.goto(B + '/#/home');
  await q.click('[data-act=activate]');
  await q.waitForTimeout(1500);
  await c2.setGeolocation({ latitude: 19.0787, longitude: 72.8777, accuracy: 15 }); // ~300 m north
  await q.waitForTimeout(1500);
  out.push('journey: moved=' + (await q.evaluate(() => Journey.j.moved)));
  await q.waitForSelector('#ciNum', { timeout: 25000 });
  out.push('checkin: ' + (await q.evaluate(() => R.checkin.text)));
  await q.screenshot({ path: '/home/bashtv/test/ai4-checkin.png' });
  await q.waitForURL(/#\/alert\//, { timeout: 12000 });
  await q.waitForTimeout(800);
  out.push('auto SOS: ' + (await q.evaluate(() => S.alerts[0].trigger + ' / ' + reasonText(S.alerts[0]))));
  // relay record
  const id = await q.evaluate(() => S.alerts[0].id), k = await q.evaluate(() => S.alerts[0].viewKey);
  out.push('relay: ' + (await q.evaluate(async ([id, k]) => { const r = await (await fetch('/api/alerts/' + id + '?k=' + encodeURIComponent(k))).json(); return r.trigger + ' / ' + r.reason + ' / ' + r.events[0].text; }, [id, k])));
  await c2.close();
  return out.join('\n');
}
