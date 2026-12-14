// Quantize YAMNet tfjs float32 weights to uint8 (affine) to shrink 15 MB -> ~4 MB.
const fs = require('fs'), path = require('path');
const SRC = '/tmp/yam', DST = '/home/bashtv/app/public/ai/yamnet';
fs.mkdirSync(DST, { recursive: true });
const m = JSON.parse(fs.readFileSync(path.join(SRC, 'model.json')));
const out = [];
const specs = [];
const sz = { float32: 4, int32: 4, bool: 1 };
for (const g of m.weightsManifest) {
  const buf = Buffer.concat(g.paths.map((p) => fs.readFileSync(path.join(SRC, p))));
  let off = 0;
  for (const w of g.weights) {
    const n = w.shape.reduce((a, b) => a * b, 1);
    const bytes = n * sz[w.dtype];
    const slice = buf.subarray(off, off + bytes); off += bytes;
    if (w.dtype === 'float32' && n >= 512) {
      const f = new Float32Array(slice.buffer.slice(slice.byteOffset, slice.byteOffset + bytes));
      let min = Infinity, max = -Infinity; for (const v of f) { if (v < min) min = v; if (v > max) max = v; }
      const scale = (max - min) / 255 || 1;
      const q = Buffer.alloc(n); for (let i = 0; i < n; i++) q[i] = Math.round((f[i] - min) / scale);
      out.push(q); specs.push({ name: w.name, shape: w.shape, dtype: 'float32', quantization: { dtype: 'uint8', min, scale, original_dtype: 'float32' } });
    } else { out.push(Buffer.from(slice)); specs.push(w); }
  }
}
const all = Buffer.concat(out);
fs.writeFileSync(path.join(DST, 'weights.bin'), all);
m.weightsManifest = [{ paths: ['weights.bin'], weights: specs }];
fs.writeFileSync(path.join(DST, 'model.json'), JSON.stringify(m));
console.log('wrote', (all.length / 1e6).toFixed(2), 'MB');
