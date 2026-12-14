async page => {
  const B = 'http://localhost:3000';
  const browser = page.context().browser();
  const ctx = await browser.newContext({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 2, permissions: ['geolocation'], geolocation: { latitude: 19.076, longitude: 72.8777, accuracy: 25 } });
  const out = [];
  await ctx.addInitScript(() => {
    const log = (window.__nlog = []);
    const emit = (t, d) => setTimeout(() => window.__artemisNative(t, JSON.stringify(d)), 50);
    let sessions = 0;
    window.ArtemisNative = {
      hasPermission: (n) => true,
      requestPermission: (n) => emit('perm', { name: n, granted: true }),
      speechAvailable: () => true, onDeviceSpeech: () => true, canDownloadSpeech: () => false, downloadSpeech: () => false,
      speechStart: (lang, local) => {
        sessions++; log.push('start ' + lang + ' local=' + local);
        emit('speech', { event: 'start' });
        if (sessions === 1) { // first session: silence, then ends
          setTimeout(() => { emit('speech', { event: 'error', error: 'no-speech' }); emit('speech', { event: 'end' }); }, 400);
        } else if (sessions === 2) {
          setTimeout(() => emit('speech', { event: 'result', final: false, alts: [{ t: 'is the blue', c: 0 }] }), 300);
          setTimeout(() => emit('speech', { event: 'result', final: true, alts: [{ t: 'is the blue parcel ready', c: 0.9 }] }), 700);
          setTimeout(() => emit('speech', { event: 'end' }), 800);
        }
      },
      speechStop: () => log.push('stop'),
      keepScreenOn: (on) => log.push('screen ' + on),
      share: (t) => log.push('share'),
      smsSend: (id, nums, body) => {
        log.push('sms ' + nums + ' len=' + body.length + ' ascii=' + /^[\x00-\x7F]*$/.test(body));
        for (const n of JSON.parse(nums)) {
          emit('sms', { id, number: n, status: 'queued', parts: 2 });
          setTimeout(() => { emit('sms', { id, number: n, status: 'sent' }); emit('sms', { id, number: n, status: 'sent' }); }, 300);
          setTimeout(() => { emit('sms', { id, number: n, status: 'delivered' }); emit('sms', { id, number: n, status: 'delivered' }); }, 900);
        }
      },
    };
    localStorage.setItem('artemis.v1', JSON.stringify({
      role: 'woman', onboarded: true, relayUrl: 'http://localhost:3000',
      profile: { name: 'Meera Iyer', phone: '+91 99000 11122', note: '' },
      contacts: [{ id: 'x', name: 'Mom', phone: '+91 98111 22333' }],
      cell: { id: '', name: 'Hostel desk', org: '', phone: '+91 90000 11111' },
      phrase: { text: 'is the blue parcel ready', variants: [], lang: 'en-IN', sensitivity: 'balanced' },
      countdown: 5,
    }));
  });
  const p = await ctx.newPage();
  p.on('pageerror', (e) => out.push('pageerror: ' + e.message));
  await p.goto(B + '/#/home');
  await p.waitForTimeout(800);
  out.push('native flag ' + (await p.evaluate(() => window.ARTEMIS_NATIVE)));
  await p.screenshot({ path: '/home/bashtv/test/n1-home.png' });
  await p.click('[data-act=activate]');
  await p.waitForSelector('#cdNum', { timeout: 8000 });
  await p.screenshot({ path: '/home/bashtv/test/n2-countdown.png' });
  await p.waitForURL(/#\/alert\//, { timeout: 10000 });
  await p.waitForTimeout(3000);
  await p.screenshot({ path: '/home/bashtv/test/n3-alert.png', fullPage: true });
  out.push('log ' + JSON.stringify(await p.evaluate(() => window.__nlog)));
  out.push('timeline ' + (await p.locator('.tl').innerText()).replace(/\n/g, ' | '));
  return out.join('\n');
}
