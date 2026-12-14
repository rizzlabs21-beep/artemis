// Android APK bridge. In a normal browser window.ArtemisNative doesn't exist and this does nothing.
// Android WebView has no Web Speech API, so speech recognition is provided by Android's
// SpeechRecognizer through a SpeechRecognition-compatible shim the app code already uses.
(function () {
  const N = window.ArtemisNative;
  if (!N) return;
  window.ARTEMIS_NATIVE = true;
  let current = null;
  const handlers = {};
  window.__artemisNative = function (type, json) {
    let d = {};
    try { d = typeof json === 'string' ? JSON.parse(json) : json || {}; } catch {}
    if (type === 'speech') handlers.speech(d);
    else if (type === 'sms') window.__artemisSms && window.__artemisSms(d);
    else if (type === 'perm') window.__artemisPerm && window.__artemisPerm(d);
  };

  class NativeSpeechRecognition {
    constructor() {
      this.lang = 'en-IN'; this.continuous = true; this.interimResults = true; this.maxAlternatives = 3;
      this.processLocally = false; this.onstart = this.onresult = this.onerror = this.onend = null;
      this._results = [];
    }
    start() { current = this; this._results = []; N.speechStart(this.lang, !!this.processLocally, !!this.interimResults, this.maxAlternatives | 0); }
    stop() { N.speechStop(); }
    abort() { if (current === this) current = null; N.speechStop(); }
  }
  NativeSpeechRecognition.available = async ({ processLocally } = {}) => {
    if (processLocally) return N.onDeviceSpeech() ? 'available' : (N.canDownloadSpeech() ? 'downloadable' : 'unavailable');
    return N.speechAvailable() ? 'available' : 'unavailable';
  };
  NativeSpeechRecognition.install = async ({ langs } = {}) => N.downloadSpeech((langs && langs[0]) || 'en-IN');

  handlers.speech = (d) => {
    const r = current; if (!r) return;
    if (d.event === 'start') r.onstart && r.onstart({});
    else if (d.event === 'result') {
      const res = (d.alts || []).map((a) => ({ transcript: a.t || '', confidence: a.c == null ? 0 : a.c }));
      if (!res.length) return;
      res.isFinal = !!d.final;
      const last = r._results[r._results.length - 1];
      if (last && !last.isFinal) r._results[r._results.length - 1] = res; else r._results.push(res);
      r.onresult && r.onresult({ resultIndex: r._results.length - 1, results: r._results });
    } else if (d.event === 'error') r.onerror && r.onerror({ error: d.error });
    else if (d.event === 'end') { if (current === r) current = null; r.onend && r.onend({}); }
  };
  window.SpeechRecognition = NativeSpeechRecognition;
  window.webkitSpeechRecognition = NativeSpeechRecognition;

  // Screen wake lock via FLAG_KEEP_SCREEN_ON
  try {
    Object.defineProperty(navigator, 'wakeLock', {
      configurable: true,
      value: {
        request: async () => {
          N.keepScreenOn(true);
          const ls = [];
          const s = { released: false, addEventListener: (t, f) => ls.push(f), async release() { if (s.released) return; s.released = true; N.keepScreenOn(false); ls.forEach((f) => f()); } };
          return s;
        },
      },
    });
  } catch {}

  // Native share sheet
  try { navigator.share = async ({ text, url } = {}) => { N.share([text, url].filter(Boolean).join('\n')); }; } catch {}
})();
