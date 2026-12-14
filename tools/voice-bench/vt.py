import json, sys, wave, subprocess, os, random, numpy as np
from vosk import Model, KaldiRecognizer, SetLogLevel
SetLogLevel(-1)
LK = os.environ.get('LANGK', 'en')
FILLER = open('/tmp/vt/filler.txt' if LK == 'en' else '/tmp/vt/filler-hi.txt').read().split()
M = Model('/tmp/vm/vosk-model-small-en-in-0.4' if LK == 'en' else '/tmp/vm/vosk-model-small-hi-0.22')
def synth(text, voice, speed, pitch, path):
    subprocess.run(['espeak-ng', '-v', voice, '-s', str(speed), '-p', str(pitch), '-w', path + '.raw.wav', text], check=True, capture_output=True)
    subprocess.run(['ffmpeg', '-loglevel', 'error', '-y', '-i', path + '.raw.wav', '-ar', '16000', '-ac', '1', '-f', 's16le', path], check=True)
def load(path): return np.frombuffer(open(path, 'rb').read(), dtype=np.int16).astype(np.float32) / 32768
NOISE = None
def degrade(x, snr, gain):
    global NOISE
    x = np.concatenate([np.zeros(8000, np.float32), x, np.zeros(16000, np.float32)])
    if snr is not None:
        rng = np.random.default_rng(1)
        n = rng.standard_normal(len(x)).astype(np.float32)
        # pinkish/babble-like: low-pass
        n = np.convolve(n, np.ones(8) / 8, mode='same')
        p = np.mean(x[x != 0] ** 2) if np.any(x) else 1e-6
        n *= np.sqrt(p / (10 ** (snr / 10)) / np.mean(n ** 2))
        x = x + n
    return np.clip(x * gain, -1, 1)
IMP = os.environ.get('IMP', '')
def agc(x):
    # same algorithm as Mic.agc in ai.js: slow automatic gain toward a target speech level
    out = np.empty_like(x); g = 1.0; env = 0.02
    for i in range(0, len(x), 1024):
        c = x[i:i+1024]; rms = float(np.sqrt(np.mean(c ** 2)) + 1e-9)
        if rms > 0.002: env = env + (rms - env) * (0.5 if rms > env else 0.08)
        want = min(30.0, max(0.5, 0.08 / env))
        g = g + (want - g) * (0.5 if want < g else 0.1)
        out[i:i+1024] = np.clip(c * g, -1, 1)
    return out
def recognize(x, phrases):
    if 'agc' in IMP: x = agc(x)
    words = []
    if 'words' in IMP and phrases: words = [w for p in phrases for w in p.lower().split()]
    g = json.dumps(sorted(set([p.lower() for p in phrases] + ([] if 'only' in IMP else FILLER) + words)) + ['[unk]'], ensure_ascii=False) if phrases is not None else None
    r = KaldiRecognizer(M, 16000, g) if g else KaldiRecognizer(M, 16000)
    alt = 'alt' in IMP
    if alt: r.SetMaxAlternatives(3)
    def texts(j, key):
        if alt and 'alternatives' in j: return [a['text'] for a in j['alternatives']]
        return [j.get(key, '')]
    out = []
    pcm = (x * 32767).astype(np.int16).tobytes()
    for i in range(0, len(pcm), 8192):
        if r.AcceptWaveform(pcm[i:i + 8192]):
            for t in texts(json.loads(r.Result()), 'text'): out.append(('F', t))
        else:
            pt = json.loads(r.PartialResult())['partial']
            if pt and (not out or out[-1][1] != pt): out.append(('p', pt))
    for t in texts(json.loads(r.FinalResult()), 'text'): out.append(('F', t))
    return [(k, t.replace('[unk]', ' ').strip()) for k, t in out if t.replace('[unk]', '').strip()]
if __name__ == '__main__':
    cfg = json.load(open(sys.argv[1]))
    res = []
    for case in cfg['cases']:
        path = '/tmp/vt/a_%d.raw' % (abs(hash((case['text'], case['voice'], case['speed'], case['pitch']))) % 10**9)
        if not os.path.exists(path): synth(case['text'], case['voice'], case['speed'], case['pitch'], path)
        x = degrade(load(path), case.get('snr'), case.get('gain', 1))
        res.append({**case, 'heard': recognize(x, cfg.get('phrases'))})
    json.dump(res, open(sys.argv[2], 'w'))
