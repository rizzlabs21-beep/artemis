async page => {
  const out = [];
  const ctx = await page.context().browser().newContext({ permissions: ['microphone', 'geolocation'], geolocation: { latitude: 19.07, longitude: 72.87, accuracy: 20 } });
  await ctx.addInitScript(() => {
    if (!sessionStorage.getItem('s')) { sessionStorage.setItem('s', 1); localStorage.setItem('artemis.v1', JSON.stringify({ role: 'woman', onboarded: true, profile: { name: 'Meera' }, contacts: [{ id: 'x', name: 'Mom', phone: '+91 98111 22333' }], phrase: { text: 'the yellow kite is flying', variants: [], lang: 'en-IN' }, countdown: 5 })); }
    window.SpeechRecognition = window.webkitSpeechRecognition = undefined;
    window.__gum = 0;
    navigator.mediaDevices.getUserMedia = async () => { window.__gum++;
      if (!window.__ac) { const ac = (window.__ac = new AudioContext()); window.__dest = ac.createMediaStreamDestination(); const o = ac.createOscillator(); const g = ac.createGain(); g.gain.value = 0.0005; o.connect(g); g.connect(window.__dest); o.start(); }
      return window.__dest.stream.clone(); };
    window.__play = async (name) => { const ac = window.__ac; const buf = await ac.decodeAudioData(await (await fetch('/__t/' + name)).arrayBuffer()); const s = ac.createBufferSource(); s.buffer = buf; s.connect(window.__dest); s.start(); return buf.duration; };
  });
  const p = await ctx.newPage();
  p.on('pageerror', (e) => out.push('pageerror: ' + e.message));
  await p.goto('http://localhost:3000/#/home');
  await p.click('[data-act=activate]');
  await p.waitForFunction(() => R.speech.status === 'listening' && Distress.status === 'listening', null, { timeout: 60000 });
  await p.evaluate(() => { window.__log = []; const st = Speech.start.bind(Speech); Speech.start = (pu, en, f) => st(pu, en, (b, fin) => { window.__log.push((fin ? 'F ' : 'p ') + b.text + ' ' + b.score.toFixed(2)); f(b, fin); }); Speech.onText && (() => { const f = Speech.onText; Speech.onText = (b, fin) => { window.__log.push((fin ? 'F ' : 'p ') + b.text + ' ' + b.score.toFixed(2)); f(b, fin); }; })(); });
  out.push('both listening · mic opened ' + (await p.evaluate(() => window.__gum)) + ' time(s)');
  await p.screenshot({ path: '/home/bashtv/test/v1-home.png' });
  for (const f of ['other.wav', 'quiet.wav', 'phrase.wav']) {
    await p.evaluate(() => { window.__log = []; });
    await p.evaluate((f) => window.__play(f), f);
    await p.waitForFunction(() => !!R.countdown, null, { timeout: 8000 }).catch(() => {});
    const r = await p.evaluate(() => R.countdown ? 'COUNTDOWN ' + JSON.stringify(R.countdown.info) : 'no trigger (heard "' + R.speech.heard + '")');
    out.push(f + ' → ' + r + ' · sound AI ' + (await p.evaluate(() => Distress.status)));
    out.push('   ' + (await p.evaluate(() => window.__log.slice(-6))).join(' | '));
    if (r.startsWith('COUNTDOWN')) { await p.evaluate(() => cancelCountdown()); }
    await p.waitForFunction(() => R.speech.status === 'listening', null, { timeout: 15000 }).catch(() => {});
    await p.waitForTimeout(1500);
  }
  out.push((await p.evaluate(() => window.__log)).join(' | '));
  await p.screenshot({ path: '/home/bashtv/test/v2-voice.png' });
  await ctx.close();
  return out.join('\n');
}
