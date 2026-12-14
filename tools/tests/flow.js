async page => {
  const B = 'http://localhost:3000';
  const browser = page.context().browser();
  const out = [];
  const shot = async (p, n) => { await p.screenshot({ path: `/home/bashtv/test/${n}.png`, fullPage: true }); };
  const opts = { viewport: { width: 390, height: 844 }, deviceScaleFactor: 2, hasTouch: false };

  // --- Responder phone
  const rc = await browser.newContext(opts);
  const r = await rc.newPage();
  r.on('pageerror', (e) => out.push('R pageerror: ' + e.message));
  await r.goto(B + '/');
  await shot(r, '01-entry');
  await r.click('[data-act=chooseCell]');
  await r.fill('#f-code', 'artemis-demo-2026');
  await r.click('[data-act=joinCode]');
  await r.fill('#j-cellName', 'Campus Safety Cell (demo)');
  await r.fill('#j-org', 'Volunteer team');
  await r.fill('#j-smsNumber', '+91 90000 11111');
  await r.fill('#j-name', 'Priya');
  await r.fill('#j-phone', '+91 90000 22222');
  await shot(r, '02-cell-create');
  await r.click('[data-act=joinSubmit]');
  await r.waitForSelector('text=Active alerts');
  const cellId = await r.evaluate(() => JSON.parse(localStorage.getItem('artemis.v1')).responder.cellId);
  out.push('cellId ' + cellId);
  await shot(r, '03-cell-dash');
  await r.click('[data-act=go][data-arg="#/cell/share"]');
  await r.waitForTimeout(300);
  await shot(r, '04-cell-share');
  await r.click('[data-act=back]');

  // --- Woman phone
  const wc = await browser.newContext({ ...opts, permissions: ['geolocation'], geolocation: { latitude: 28.6139, longitude: 77.209, accuracy: 18 } });
  const w = await wc.newPage();
  w.on('pageerror', (e) => out.push('W pageerror: ' + e.message));
  w.on('console', (m) => { if (m.type() === 'error') out.push('W console: ' + m.text()); });
  await w.goto(B + '/');
  await w.click('[data-act=chooseWoman]');
  await w.fill('#f-name', 'Ananya Sharma');
  await w.fill('#f-phone', '+91 98765 43210');
  await w.fill('#f-note', 'Blood group B+');
  await w.click('[data-act=setupNext]');
  await w.fill('#c-n-0', 'Mom');
  await w.fill('#c-p-0', '+91 98111 22333');
  await w.click('[data-act=addContact]');
  await w.fill('#c-n-1', 'Rohan');
  await w.fill('#c-p-1', '+91 98222 33444');
  await shot(w, '05-contacts');
  await w.click('[data-act=setupNext]');
  await w.fill('#f-cellid', cellId.toLowerCase());
  await w.click('[data-act=linkCell]');
  await w.waitForSelector('text=Linked');
  await shot(w, '06-cell-linked');
  await w.click('[data-act=setupNext]');
  await w.fill('#f-phrase', 'help me');
  await w.click('[data-act=setupNext]');
  out.push('weak phrase blocked: ' + (await w.locator('#toast').textContent()));
  await w.fill('#f-phrase', 'is the blue parcel ready');
  await shot(w, '07-phrase');
  await w.click('[data-act=setupNext]');
  await w.waitForTimeout(300);
  await shot(w, '08-perms');
  await w.click('[data-act=setupNext]');
  await w.click('[data-act=setupNext]');
  await w.waitForSelector('text=Safe Mode is off');
  await w.waitForTimeout(3500);
  await shot(w, '09-home');
  // this test covers relay + SOS; the AI models are tested separately (they need ~450 MB, too much beside a 2nd phone here)
  await w.evaluate(() => { S.ai.sound = false; S.ai.motion = false; S.speech.offline = false; persist(); });
  await w.click('[data-act=activate]');
  await w.waitForTimeout(1500);
  await shot(w, '10-safe-on');

  // matching unit checks inside page
  out.push('match ' + JSON.stringify(await w.evaluate(() => [
    phraseScore('hey is the blue parcel ready yet'), phraseScore('is the blue parcel already'), phraseScore('is the glue parcel ready'), phraseScore('where is the bus'), phraseScore('the parcel'),
  ].map((x) => x.toFixed(2)))));

  // manual SOS hold (1.5s)
  await w.locator('.sos-btn').scrollIntoViewIfNeeded();
  const box = await w.locator('.sos-btn').boundingBox();
  await w.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
  await w.mouse.down(); await w.waitForTimeout(1800); await w.mouse.up();
  await w.waitForURL(/#\/alert\//);
  await w.waitForTimeout(2500);
  await shot(w, '11-alert');
  const smsHref = await w.locator('a[data-act=smsOpened]').first().getAttribute('href');
  out.push('sms href: ' + decodeURIComponent(smsHref).slice(0, 400));

  // responder sees it
  await r.waitForSelector('.list-item.new', { timeout: 30000 });
  await shot(r, '12-cell-new');
  await r.click('.list-item.new');
  await r.waitForSelector('[data-act=cellAck][data-arg=ack]');
  await shot(r, '13-cell-detail');
  await r.click('[data-act=cellAck][data-arg=ack]');
  await r.waitForSelector('text=You acknowledged');
  await r.fill('#f-cellmsg', 'Stay on the main road, we are 5 min away');
  await r.click('[data-act=cellAck][data-arg=message]');
  await r.waitForTimeout(500);

  // woman sees ack
  await w.waitForSelector('.ack', { timeout: 10000 });
  await w.waitForTimeout(3500);
  await shot(w, '14-alert-acked');

  // contact tracking link
  const a = await w.evaluate(() => JSON.parse(localStorage.getItem('artemis.v1')).alerts[0]);
  const cc = await browser.newContext(opts);
  const c = await cc.newPage();
  await c.goto(`${B}/track?id=${a.id}&k=${a.viewKey}&r=c`);
  await c.waitForSelector('text=Let her know');
  await c.fill('#nm', 'Mom');
  await c.click('[data-k=enroute]');
  await c.waitForTimeout(800);
  await shot(c, '15-track');
  await w.waitForTimeout(3500);
  out.push('woman acks: ' + (await w.locator('.ack').count()));
  return out.join('\n');
}
