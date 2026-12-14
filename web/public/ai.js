'use strict';
/* Artemis on-device AI. Everything here runs on the phone; no API keys, no cloud AI, nothing recorded.
   - Mic: ONE shared microphone stream (16 kHz) feeding both the offline voice model and the sound model,
     so they never fight over the microphone.
   - OfflineVoice: Vosk / Kaldi speech recognition (Apache-2.0) in WebAssembly. English (India) and Hindi bundled.
   - Distress: YAMNet audio classifier (Google, Apache-2.0) in TensorFlow.js — screams, shouting, crying, glass.
   - Motion: fall and struggle/snatch detection from the accelerometer and gyroscope.
   - Evidence + incidentSummary(): a short situation summary for responders, built from the signals above.
   Uses globals from app.js at call time (S, R, beginSOS, toast, render, refreshLive). */

function loadScript(src) {
  return new Promise((res, rej) => {
    if (document.querySelector(`script[data-src="${src}"]`)) return res();
    const s = document.createElement('script'); s.src = src; s.dataset.src = src;
    s.onload = res; s.onerror = () => rej(new Error('Could not load ' + src)); document.head.appendChild(s);
  });
}

// ------------------------------------------------------------------ shared microphone
const Mic = {
  stream: null, ctx: null, src: null, node: null, sink: null, subs: new Map(), opening: null, pos: 0, prev: 0,
  get on() { return !!this.stream; },
  async acquire(name, fn) {
    this.subs.set(name, fn);
    if (this.stream) return;
    if (!this.opening) this.opening = this._open().finally(() => { this.opening = null; });
    try { await this.opening; } catch (e) { this.subs.delete(name); throw e; }
  },
  release(name) { this.subs.delete(name); if (!this.subs.size) this._close(); },
  async _open() {
    if (!navigator.mediaDevices?.getUserMedia) { const e = new Error('Microphone not available here.'); e.name = 'NotSupportedError'; throw e; }
    const stream = await navigator.mediaDevices.getUserMedia({ audio: { channelCount: 1, echoCancellation: false, noiseSuppression: false, autoGainControl: true } });
    const AC = window.AudioContext || window.webkitAudioContext;
    let ctx; try { ctx = new AC({ sampleRate: 16000 }); } catch { ctx = new AC(); }
    await ctx.resume().catch(() => {});
    const src = ctx.createMediaStreamSource(stream);
    const node = ctx.createScriptProcessor(4096, 1, 1);
    const ratio = ctx.sampleRate / 16000;
    this.pos = 0; this.prev = 0;
    node.onaudioprocess = (e) => {
      const x = e.inputBuffer.getChannelData(0);
      let out;
      if (ratio === 1) out = new Float32Array(x);
      else {
        // linear resample to 16 kHz, carrying the fractional position across chunks
        const arr = []; let t = this.pos;
        const at = (i) => (i < 0 ? this.prev : x[i]);
        while (t <= x.length - 1) { const i = Math.floor(t), f = t - i; arr.push(at(i) * (1 - f) + at(Math.min(i + 1, x.length - 1)) * f); t += ratio; }
        this.pos = t - x.length; this.prev = x[x.length - 1];
        out = Float32Array.from(arr);
      }
      for (const fn of this.subs.values()) { try { fn(out); } catch {} }
    };
    const sink = ctx.createGain(); sink.gain.value = 0;
    src.connect(node); node.connect(sink); sink.connect(ctx.destination);
    Object.assign(this, { stream, ctx, src, node, sink });
    if (!this.subs.size) this._close();
  },
  _close() {
    try { if (this.node) this.node.onaudioprocess = null; this.src?.disconnect(); this.node?.disconnect(); this.sink?.disconnect(); } catch {}
    try { this.ctx?.close(); } catch {}
    this.stream?.getTracks().forEach((t) => t.stop());
    this.stream = this.ctx = this.src = this.node = this.sink = null;
  },
};
const micErrorText = (e) => e?.name === 'NotAllowedError' ? 'Mic blocked' : e?.name === 'NotReadableError' ? 'Mic busy' : e?.name === 'NotFoundError' ? 'No mic found' : e?.name === 'NotSupportedError' ? 'No mic here' : 'Mic failed';

// ------------------------------------------------------------------ offline voice (Vosk)
const OFFLINE_LANGS = { 'en-IN': 'en-in', 'en-US': 'en-in', 'en-GB': 'en-in', 'hi-IN': 'hi' };
const OfflineVoice = {
  models: {}, loading: {}, status: {}, progress: {},
  key(lang) { return OFFLINE_LANGS[lang] || null; },
  available(lang) { return !!this.key(lang) && !!window.WebAssembly && !!window.Worker; },
  async load(lang) {
    const k = this.key(lang); if (!k) throw new Error('No offline voice for this language.');
    if (this.models[k]) return this.models[k];
    if (this.loading[k]) return this.loading[k];
    this.loading[k] = (async () => {
      this.status[k] = 'loading'; this.progress[k] = 0; refreshLive();
      await loadScript('/ai/vosk/vosk.js');
      // fetch in the page (works for bundled APK assets too), then hand the worker a same-origin blob URL
      const r = await fetch('/ai/vosk/' + k + '.tar.gz');
      if (!r.ok) throw new Error('Offline voice model missing.');
      const total = Number(r.headers.get('content-length')) || 0; const parts = []; let got = 0;
      const rd = r.body?.getReader?.();
      if (rd) { for (;;) { const { done, value } = await rd.read(); if (done) break; parts.push(value); got += value.length; if (total) { this.progress[k] = got / total; } } }
      else parts.push(new Uint8Array(await r.arrayBuffer()));
      const url = URL.createObjectURL(new Blob(parts, { type: 'application/gzip' }));
      this.status[k] = 'preparing'; refreshLive();
      const m = await window.Vosk.createModel(url, -1);
      URL.revokeObjectURL(url);
      this.models[k] = m; this.status[k] = 'ready'; refreshLive();
      return m;
    })();
    try { return await this.loading[k]; } catch (e) { this.status[k] = 'error'; throw e; } finally { delete this.loading[k]; }
  },
  label(lang) {
    const k = this.key(lang); const st = k && this.status[k];
    if (st === 'loading') return `Loading offline voice… ${Math.round((this.progress[k] || 0) * 100)}%`;
    if (st === 'preparing') return 'Preparing offline voice…';
    return '';
  },
};
const FILLER = {
  'en-in': 'yes no okay ok hello hi hey what where when why how who is are was the a an i you he she we they it this that my your our to of in on at for with and or but not do did done go going come coming get got have has had will can could would should please thanks thank sorry right now here there today tomorrow tonight time home work office bus train auto cab metro road station market shop food lunch dinner tea coffee water phone call message money mom dad brother sister friend wait stop look see meet let me just very good fine bad late early ready later soon back up down left right one two three four five ten hundred yeah nothing something everything really sure maybe'.split(' '),
  hi: 'हाँ नहीं ठीक है क्या कहाँ कब क्यों कैसे कौन मैं तुम आप वह हम वे यह वो मेरा तेरा आपका को का की के में पर से और या लेकिन नहीं करो किया जाना आना चलो रुको देखो अभी यहाँ वहाँ आज कल घर काम बस ट्रेन ऑटो खाना चाय पानी फोन माँ पापा भाई बहन दोस्त अच्छा बुरा जल्दी बाद एक दो तीन'.split(' '),
};
function fillerWords(lang) { return FILLER[OfflineVoice.key(lang)] || []; }
// Words the offline model can recognise. A phrase word outside this list can never be heard.
const normPhrase = (x) => String(x || '').normalize('NFC').toLowerCase().replace(/[^\p{L}\p{M}\p{N}' ]/gu, ' ').replace(/\s+/g, ' ').trim();
const Vocab = {
  sets: {}, loading: {},
  async load(lang) {
    const k = OfflineVoice.key(lang); if (!k) return null;
    if (this.sets[k]) return this.sets[k];
    this.loading[k] ||= fetch('/ai/vosk/' + k + '.words').then((r) => (r.ok ? r.text() : Promise.reject(new Error('no vocab'))))
      .then((t) => (this.sets[k] = new Set(t.split('\n')))).finally(() => { delete this.loading[k]; });
    return this.loading[k];
  },
  // null = can't check (other language or not loaded yet); [] = every word is known
  unknown(text, lang) {
    const set = this.sets[OfflineVoice.key(lang)]; if (!set) return null;
    return [...new Set(normPhrase(text).split(' ').filter((w) => w && !set.has(w)))];
  },
};

// Slow automatic gain so quiet or distant speech reaches the recogniser at a steady level.
function makeAgc() {
  let g = 1, env = 0.02;
  return (x) => {
    const out = new Float32Array(x.length);
    for (let i = 0; i < x.length; i += 1024) {
      const n = Math.min(1024, x.length - i); let sum = 0;
      for (let j = 0; j < n; j++) sum += x[i + j] * x[i + j];
      const rms = Math.sqrt(sum / n) + 1e-9;
      if (rms > 0.002) env += (rms - env) * (rms > env ? 0.5 : 0.08);
      const want = Math.min(30, Math.max(0.5, 0.08 / env));
      g += (want - g) * (want < g ? 0.5 : 0.1);
      for (let j = 0; j < n; j++) { const v = x[i + j] * g; out[i + j] = v > 1 ? 1 : v < -1 ? -1 : v; }
    }
    return out;
  };
}

// SpeechRecognition-compatible wrapper so app.js can use it like the browser API.
// Runs TWO recognisers on the same audio (benchmarked: catches more real phrases with no extra false alarms):
//   A: her phrase + everyday words  -> tells "her phrase" apart from ordinary talk (matched leniently)
//   B: her phrase only             -> keyword spotter, very sensitive (matched strictly)
class OfflineRecognition {
  constructor() { this.lang = 'en-IN'; this.phrases = []; this.onstart = this.onresult = this.onerror = this.onend = null; this.recs = []; this.dead = false; }
  async start() {
    try {
      const model = await OfflineVoice.load(this.lang);
      if (this.dead) return;
      const ph = [...new Set((this.phrases || []).map(normPhrase).filter(Boolean))];
      const grammars = ph.length
        ? [['A', JSON.stringify([...new Set([...ph, ...fillerWords(this.lang)])].concat('[unk]'))], ['B', JSON.stringify(ph.concat('[unk]'))]]
        : [['A', undefined]];
      for (const [src, grammar] of grammars) {
        const rec = new model.KaldiRecognizer(16000, grammar);
        try { rec.setWords(true); } catch {}
        const finals = []; // the last two finished segments, so a phrase split across a pause still matches
        const emit = (text, fin, words) => {
          text = String(text || '').replace(/\[unk\]/g, ' ').replace(/\s+/g, ' ').trim(); if (!text || this.dead) return;
          const conf = words?.length ? words.reduce((t, w) => t + (w.conf ?? 1), 0) / words.length : fin ? 0.9 : 0.5;
          const recent = finals.filter((f) => Date.now() - f.t < 6000).map((f) => f.text);
          const res = [{ transcript: [...recent, text].join(' '), confidence: conf, raw: text }]; res.isFinal = fin; res.src = src;
          if (fin) { finals.push({ text, t: Date.now() }); if (finals.length > 2) finals.shift(); }
          this.onresult && this.onresult({ resultIndex: 0, results: [res] });
        };
        rec.on('partialresult', (m) => emit(m.result?.partial, false));
        rec.on('result', (m) => emit(m.result?.text, true, m.result?.result));
        this.recs.push(rec);
      }
      const agc = makeAgc();
      await Mic.acquire('voice', (buf) => { if (this.dead) return; const x = agc(buf); for (const r of this.recs) r.acceptWaveformFloat(x, 16000); });
      if (this.dead) { Mic.release('voice'); return; }
      this.onstart && this.onstart();
    } catch (e) {
      if (this.dead) return;
      this.onerror && this.onerror({ error: e?.name === 'NotAllowedError' ? 'not-allowed' : e?.name === 'NotReadableError' || e?.name === 'NotSupportedError' ? 'audio-capture' : 'offline-model', message: e?.message });
      this.dead = true; this.onend && this.onend();
    }
  }
  abort() {
    if (this.dead) return; this.dead = true;
    Mic.release('voice');
    for (const r of this.recs) { try { r.remove(); } catch {} }
    this.recs = [];
  }
  stop() { this.abort(); this.onend && this.onend(); }
}

// ------------------------------------------------------------------ evidence log (labels only, never audio)
const Evidence = {
  events: [], fixes: [],
  add(kind, text, extra = {}) {
    const now = Date.now();
    const dup = this.events.find((e) => e.kind === kind && e.text === text && now - e.t < 20000);
    if (dup) { dup.t2 = now; dup.n = (dup.n || 1) + 1; return; }
    this.events.push({ t: now, kind, text, ...extra });
    this.events = this.events.filter((e) => now - e.t < 30 * 60000).slice(-60);
  },
  fix(f) { this.fixes.push(f); const now = Date.now(); this.fixes = this.fixes.filter((x) => now - x.ts < 20 * 60000).slice(-200); },
  clear() { this.events = []; this.fixes = []; },
};

// ------------------------------------------------------------------ distress sounds (YAMNet)
const DISTRESS_CLASSES = {
  11: ['Screaming', 1.0], 9: ['Yelling', 0.85], 6: ['Shouting', 0.8], 10: ['Shouting', 0.6], 7: ['Shouting', 0.7],
  19: ['Crying', 0.75], 21: ['Whimpering', 0.7], 22: ['Wailing', 0.75],
  437: ['Glass shattering', 0.8], 463: ['Smash or crash', 0.7], 464: ['Breaking', 0.7], 421: ['Gunshot', 0.9],
};
const DISTRESS_RULES = { strict: [3, 0.55, 0.95], balanced: [2, 0.45, 0.85], sensitive: [2, 0.3, 0.7] };

const Distress = {
  status: 'off', error: '', level: 0, label: '', model: null, loading: null,
  buf: new Float32Array(16000), filled: 0, timer: null, busy: false, history: [], onTrigger: null, mode: 'guard', backend: '', lastMs: 0,

  async ensureModel() {
    if (this.model) return this.model;
    if (this.loading) return this.loading;
    this.loading = (async () => {
      if (!window.tf) await loadScript('/ai/tf.min.js');
      if (!window.tf.wasm) await loadScript('/ai/tf-backend-wasm.min.js');
      try { tf.wasm.setWasmPaths('/ai/'); await tf.setBackend('wasm'); } catch { await tf.setBackend('cpu'); }
      await tf.ready();
      this.backend = tf.getBackend();
      const m = await tf.loadGraphModel('/ai/yamnet/model.json');
      tf.tidy(() => { m.execute(tf.zeros([16000])); });
      this.model = m;
      return m;
    })();
    try { return await this.loading; } catch (e) { this.loading = null; throw e; }
  },
  // mode 'guard' = trigger SOS; mode 'observe' = only log what is heard for the responder summary
  async start(mode, onTrigger) {
    if (this.status === 'listening' || this.status === 'starting') { this.mode = mode; this.onTrigger = onTrigger; return; }
    this.mode = mode; this.onTrigger = onTrigger; this.error = ''; this.history = []; this.filled = 0;
    if (!window.WebAssembly) { this.status = 'error'; this.error = 'Not supported'; refreshLive(); return; }
    this.status = 'starting'; refreshLive();
    try {
      await this.ensureModel();
      if (this.status !== 'starting') return;
      await Mic.acquire('sound', (x) => {
        const B = this.buf, n = x.length;
        if (n >= B.length) B.set(x.subarray(n - B.length)); else { B.copyWithin(0, n); B.set(x, B.length - n); }
        this.filled = Math.min(B.length, this.filled + n);
      });
      if (this.status !== 'starting') { Mic.release('sound'); return; }
      this.status = 'listening'; R.perms.mic = 'granted';
      clearInterval(this.timer); this.timer = setInterval(() => this.tick(), 500);
    } catch (e) {
      Mic.release('sound');
      this.status = 'error'; this.error = this.model ? micErrorText(e) : 'Model failed'; this.detail = String(e?.message || e);
      if (e?.name === 'NotAllowedError') R.perms.mic = 'denied';
    }
    refreshLive();
  },
  async tick() {
    if (this.busy || this.status !== 'listening' || !this.model || this.filled < 16000) return;
    const B = this.buf;
    let rms = 0; for (let i = 0; i < B.length; i += 4) rms += B[i] * B[i]; rms = Math.sqrt(rms / (B.length / 4));
    if (rms < 0.004) { this.push(0, ''); return; } // silence: skip the model to save battery
    this.busy = true;
    const t0 = performance.now();
    try {
      const scores = tf.tidy(() => {
        const outs = this.model.execute(tf.tensor1d(B));
        const s = (Array.isArray(outs) ? outs : [outs]).find((t) => t.shape[t.shape.length - 1] === 521);
        return s.max(0);
      });
      const v = await scores.data(); scores.dispose();
      let best = 0, label = '';
      for (const k in DISTRESS_CLASSES) { const [name, w] = DISTRESS_CLASSES[k]; const sc = v[k] * w; if (sc > best) { best = sc; label = name; } }
      this.push(best, label);
    } catch {}
    this.lastMs = Math.round(performance.now() - t0);
    this.busy = false;
  },
  push(score, label) {
    const now = Date.now();
    this.level = score; this.label = label;
    if (score >= 0.35) Evidence.add('sound', label, { score });
    const m = document.getElementById('aiMeter'); if (m) m.style.width = Math.min(100, Math.round(score * 100)) + '%';
    if (this.mode !== 'guard') return;
    this.history.push({ t: now, s: score, label });
    this.history = this.history.filter((h) => now - h.t < 4000);
    const [need, min, single] = DISTRESS_RULES[S.ai?.soundSensitivity] || DISTRESS_RULES.balanced;
    const hits = this.history.filter((h) => h.s >= min);
    if (score >= single || hits.length >= need) {
      const top = hits.sort((a, b) => b.s - a.s)[0] || { s: score, label };
      this.history = [];
      this.onTrigger && this.onTrigger({ label: top.label, score: top.s });
    }
  },
  stop(silent) {
    clearInterval(this.timer); this.timer = null;
    Mic.release('sound');
    this.filled = 0; this.level = 0;
    if (!silent) { this.status = 'off'; this.error = ''; }
    else if (this.status === 'listening' || this.status === 'starting') this.status = 'paused';
  },
};

// ------------------------------------------------------------------ motion: fall and struggle / snatch
const G = 9.81;
const MOTION_RULES = { // [impact g after free fall, struggle peak g, struggle peaks needed in 3 s]
  strict: [3.5, 2.6, 8], balanced: [3.0, 2.2, 6], sensitive: [2.5, 1.8, 5],
};
const Motion = {
  status: 'off', error: '', onTrigger: null, armedAt: 0, ff: 0, ffStart: 0, impactAt: 0, impactG: 0, post: [], peaks: [], above: false, last: 0, level: 0, hasGyro: false,
  supported() { return 'DeviceMotionEvent' in window; },
  async requestPermission() {
    // iOS needs a tap-triggered permission; Android grants motion sensors automatically
    if (typeof DeviceMotionEvent !== 'undefined' && typeof DeviceMotionEvent.requestPermission === 'function') {
      try { return (await DeviceMotionEvent.requestPermission()) === 'granted'; } catch { return false; }
    }
    return true;
  },
  start(onTrigger) {
    this.onTrigger = onTrigger;
    if (this.status === 'on') return;
    if (!this.supported()) { this.status = 'error'; this.error = 'No sensors'; return; }
    this.status = 'on'; this.error = ''; this.armedAt = Date.now() + 3000; this.reset();
    window.addEventListener('devicemotion', this.handler);
  },
  stop() { window.removeEventListener('devicemotion', this.handler); this.status = 'off'; this.reset(); },
  reset() { this.ff = 0; this.ffStart = 0; this.impactAt = 0; this.post = []; this.peaks = []; this.above = false; },
  handler: (e) => Motion.onMotion(e),
  onMotion(e) {
    const a = e.accelerationIncludingGravity; if (!a || a.x == null) return;
    const now = Date.now();
    const g = Math.sqrt(a.x * a.x + a.y * a.y + a.z * a.z) / G; // in g
    const rr = e.rotationRate; const rot = rr && rr.alpha != null ? Math.sqrt((rr.alpha || 0) ** 2 + (rr.beta || 0) ** 2 + (rr.gamma || 0) ** 2) : null;
    if (rot != null) this.hasGyro = true;
    this.level = Math.max(this.level * 0.9, Math.abs(g - 1));
    if (now < this.armedAt || R.countdown || R.pocket === 'unlocking') return;
    const [impactG, peakG, peaksNeeded] = MOTION_RULES[S.ai?.motionSensitivity] || MOTION_RULES.balanced;

    // --- fall: free fall (<0.35 g for ≥ 60 ms), then an impact within 1 s, then the phone lies still
    if (this.impactAt) {
      this.post.push(g);
      if (now - this.impactAt > 1500) {
        const mean = this.post.reduce((s, v) => s + v, 0) / this.post.length;
        const sd = Math.sqrt(this.post.reduce((s, v) => s + (v - mean) ** 2, 0) / this.post.length);
        const still = sd < 0.12;
        const ig = this.impactG; this.impactAt = 0; this.post = [];
        if (still) { Evidence.add('motion', 'Sudden fall'); this.fire('fall', `Sudden fall, ${ig.toFixed(1)} g impact`); return; }
        Evidence.add('motion', 'Hard impact');
      }
    } else if (g < 0.35) {
      if (!this.ffStart) this.ffStart = now;
      this.ff = now - this.ffStart;
    } else {
      if (this.ffStart && this.ff >= 60 && g > impactG) { this.impactAt = now; this.impactG = g; this.post = []; }
      else if (this.ffStart && now - this.ffStart > 1000) { this.ffStart = 0; this.ff = 0; }
      if (!this.impactAt && g >= 0.35 && this.ffStart && this.ff < 60) { this.ffStart = 0; this.ff = 0; }
    }

    // --- struggle / snatch: repeated violent jolts with fast rotation within 3 s
    const dyn = Math.abs(g - 1);
    if (dyn > peakG && !this.above) { this.above = true; this.peaks.push({ t: now, rot: rot ?? 999 }); }
    else if (dyn < peakG * 0.6) this.above = false;
    this.peaks = this.peaks.filter((p) => now - p.t < 3000);
    const spinning = this.peaks.filter((p) => p.rot > 250).length;
    if (this.peaks.length >= peaksNeeded && spinning >= Math.ceil(peaksNeeded / 2)) {
      this.peaks = []; Evidence.add('motion', 'Violent shaking');
      this.fire('struggle', 'Violent shaking or a snatch');
    }
  },
  fire(kind, text) { if (this.onTrigger) this.onTrigger({ kind, text }); },
};

// ------------------------------------------------------------------ orchestration (called from app.js)
function guardsWanted() { return S.safe.active && !S.safe.voicePaused && !R.countdown && !document.hidden; }
function startDistress() {
  if (!S.ai.sound || !guardsWanted()) return;
  if (voiceEngineUsesOwnMic()) { Distress.status = 'conflict'; refreshLive(); return; }
  Distress.start('guard', ({ label, score }) => {
    if (R.countdown) return;
    Distress.stop(true); Distress.status = 'detected';
    beginSOS('sound', { heard: label, score });
  });
}
function startMotion() {
  if (!S.ai.motion || !S.safe.active || R.countdown) return;
  Motion.start(({ kind, text }) => { if (!R.countdown && S.safe.active) beginSOS(kind, { heard: text }); });
}
// During an active alert keep listening for sounds/motion to inform responders (labels only)
function startObserving() {
  if (S.ai.sound && !voiceEngineUsesOwnMic() && !document.hidden) Distress.start('observe', null);
}
function stopObserving() { if (Distress.mode === 'observe') Distress.stop(); }

// ------------------------------------------------------------------ incident summary for responders
const dist = (a, b) => {
  const R0 = 6371000, r = Math.PI / 180;
  const dLat = (b.lat - a.lat) * r, dLng = (b.lng - a.lng) * r;
  const h = Math.sin(dLat / 2) ** 2 + Math.cos(a.lat * r) * Math.cos(b.lat * r) * Math.sin(dLng / 2) ** 2;
  return 2 * R0 * Math.asin(Math.sqrt(h));
};
const bearing = (a, b) => {
  const r = Math.PI / 180, y = Math.sin((b.lng - a.lng) * r) * Math.cos(b.lat * r);
  const x = Math.cos(a.lat * r) * Math.sin(b.lat * r) - Math.sin(a.lat * r) * Math.cos(b.lat * r) * Math.cos((b.lng - a.lng) * r);
  return ['north', 'north-east', 'east', 'south-east', 'south', 'south-west', 'west', 'north-west'][Math.round((((Math.atan2(y, x) / r) + 360) % 360) / 45) % 8];
};
const agoShort = (ms) => { const s = Math.round(ms / 1000); return s < 60 ? s + ' s' : Math.round(s / 60) + ' min'; };
function movementNow() {
  const now = Date.now();
  const fx = Evidence.fixes.filter((f) => now - f.ts < 3 * 60000 && (f.acc || 99) < 120);
  if (fx.length < 2) return null;
  const a = fx[0], b = fx[fx.length - 1];
  const secs = (b.ts - a.ts) / 1000; if (secs < 20) return null;
  const d = dist(a, b), kmh = (d / secs) * 3.6;
  if (d < Math.max(40, (a.acc + b.acc) / 2)) return { kind: 'still', text: `Not moving for ${agoShort(b.ts - a.ts)}` };
  const dir = bearing(a, b);
  if (kmh > 20) return { kind: 'vehicle', text: `Moving fast, about ${Math.round(kmh)} km/h heading ${dir} (likely in a vehicle)`, kmh, dir };
  if (kmh > 8) return { kind: 'run', text: `Moving quickly, about ${Math.round(kmh)} km/h heading ${dir}`, kmh, dir };
  return { kind: 'walk', text: `Walking pace heading ${dir}`, kmh, dir };
}
function incidentSummary(a) {
  const now = Date.now(), pts = [];
  const trig = {
    voice: 'She spoke her secret SOS phrase', manual: 'She pressed the SOS button', duress: 'She entered her duress PIN (may be under coercion)',
    sound: `${a.heard || 'Distress sound'} detected by sound AI`, fall: 'A sudden fall was detected', struggle: 'Violent shaking or a snatch was detected', test: 'Test alert',
  }[a.trigger] || 'SOS sent';
  const since = a.createdAt - 2 * 60000;
  const sounds = Evidence.events.filter((e) => e.kind === 'sound' && e.t >= since);
  const motion = Evidence.events.filter((e) => e.kind === 'motion' && e.t >= since);
  const soundNames = [...new Set(sounds.map((e) => e.text.toLowerCase()))];
  const lastSound = sounds[sounds.length - 1];
  const mv = movementNow();
  // headline: the most important facts in one line
  const bits = [trig];
  if (soundNames.length && a.trigger !== 'sound') bits.push(soundNames.slice(0, 2).join(' and ') + ' heard');
  if (mv && mv.kind !== 'walk') bits.push(mv.kind === 'still' ? 'she is not moving' : mv.kind === 'vehicle' ? 'moving fast in a vehicle' : 'moving quickly');
  const headline = bits.join('; ') + '.';
  if (sounds.length) pts.push(`Heard: ${soundNames.join(', ')}${lastSound ? ` (last ${agoShort(now - (lastSound.t2 || lastSound.t))} ago)` : ''}`);
  for (const m of motion) pts.push(`${m.text} ${m.t < a.createdAt ? agoShort(a.createdAt - m.t) + ' before the alert' : agoShort(now - m.t) + ' ago'}`);
  if (mv) pts.push(mv.text);
  if (a.loc) pts.push(`Location accuracy ±${a.loc.acc} m${a.locState === 'last' ? ' (last known)' : ''}`);
  if (R.battery != null) pts.push(`Phone battery ${Math.round(R.battery * 100)}%${R.battery < 0.15 ? ' (low — may switch off soon)' : ''}`);
  const h = new Date(a.createdAt).getHours(); if (h >= 21 || h < 5) pts.push('Night-time alert');
  return { headline, points: pts.slice(0, 7), at: now, source: 'on-device' };
}
if (navigator.getBattery) navigator.getBattery().then((b) => { R.battery = b.level; b.addEventListener('levelchange', () => { R.battery = b.level; }); }).catch(() => {});
