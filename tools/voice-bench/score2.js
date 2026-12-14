// combined decision: recogniser A (phrase + everyday words) OR recogniser B (phrase only), with per-recogniser rules
const fs = require('fs');
const src = fs.readFileSync('/home/bashtv/app/public/app.js', 'utf8');
const grab = (start, end) => src.slice(src.indexOf(start), src.indexOf(end, src.indexOf(start)));
eval((grab('function toks(s)', 'function phraseScore') + grab('const COMMON = ', '\n')).replace(/const (sim|COMMON)/g, 'var $1'));
function news(heard, target, minMiss) {
  const h = toks(heard), t = toks(target); if (!h.length || !t.length) return 0;
  let best = scoreAgainst(heard, target);
  const dt = t.filter((w) => !COMMON.has(w) && w.length > 2);
  if (dt.length >= minMiss) {
    let j = 0, got = 0, start = -1, end = -1;
    for (let i = 0; i < h.length && j < dt.length; i++) {
      if (sim(h[i], dt[j]) >= 0.8) { if (start < 0) start = i; end = i; j++; got++; }
      else if (j + 1 < dt.length && sim(h[i], dt[j + 1]) >= 0.8 && got === j) { if (start < 0) start = i; end = i; j += 2; got++; }
    }
    if (start >= 0 && end - start <= dt.length + 2 && got >= dt.length - 1) best = Math.max(best, 0.86);
  }
  return best;
}
function fires(heard, phrase, f) { const win = []; let fired = false; for (const [k, t0] of heard) { const t = [...win.slice(-2), t0].join(' '); if (k === 'F') win.push(t0); const s = f(t, phrase); if ((k === 'F' && s >= 0.82) || s >= 0.92) fired = true; } return fired; }
const [fa, fb, phrase, mode] = process.argv.slice(2);
const A = JSON.parse(fs.readFileSync(fa)), B = JSON.parse(fs.readFileSync(fb));
let tp = 0, P = 0, fp = 0, N = 0;
A.forEach((a, i) => {
  const b = B[i];
  const fa_ = fires(a.heard, phrase, (h, p) => news(h, p, 3));
  const fb_ = fires(b.heard, phrase, (h, p) => scoreAgainst(h, p));
  const fbn = fires(b.heard, phrase, (h, p) => news(h, p, 3));
  const f = mode === 'and' ? fa_ && fbn : mode === 'or' ? fa_ || fb_ : mode === 'A' ? fa_ : fb_;
  if (a.pos) { P++; if (f) tp++; } else { N++; if (f) fp++; }
});
console.log(`${mode}: ${phrase}: detected ${tp}/${P} · false alarms ${fp}/${N}`);
if (process.env.V) A.forEach((a, i) => { const b = B[i]; if (a.pos && !(fires(a.heard, phrase, (h, p) => news(h, p, 3)) || fires(b.heard, phrase, scoreAgainst))) console.log('miss', a.voice, a.speed, 'snr', a.snr, 'gain', a.gain, '|', a.heard.map((x) => x[1]).slice(-1)[0], '|', b.heard.map((x) => x[1]).slice(-1)[0]); });
