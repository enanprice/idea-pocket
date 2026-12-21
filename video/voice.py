"""Narration -> build/voice/<id>.wav + build/words.json (word timings).
Drop your own recording at voice/<id>.wav (any rate) and it replaces the synthetic line."""
import json, os, re, sys
import numpy as np, soundfile as sf
from scipy.signal import butter, resample_poly, sosfilt
SR = 48000
S = json.load(open('script.json')); os.makedirs('build/voice', exist_ok=True)

def trim(x):
    e = np.convolve(np.abs(x), np.ones(480)/480, 'same'); on = np.where(e > 0.012*np.abs(x).max()+1e-4)[0]
    return x[max(0, on[0]-1680):on[-1]+2400]
def load(p):
    x, r = sf.read(p); x = x if x.ndim == 1 else x.mean(1); g = np.gcd(SR, r)
    return resample_poly(x, SR//g, r//g)

from faster_whisper import WhisperModel
W = WhisperModel('small.en', device='cpu', compute_type='int8', cpu_threads=4, download_root='models')
def words(x):
    segs, _ = W.transcribe(resample_poly(np.r_[np.zeros(SR//4), x, np.zeros(SR//2)], 1, 3).astype('f4'), word_timestamps=True, beam_size=5)
    return [[w.word.strip(), round(max(0., float(w.start)-.25), 3), round(float(w.end)-.25, 3)] for s in segs for w in s.words]

K = None; out = {}
for L in S['lines']:
    own = f"voice/{L['id']}.wav"
    if os.path.exists(own): x = trim(load(own))
    else:
        if K is None:
            from kokoro_onnx import Kokoro
            K = Kokoro('models/kokoro.onnx', 'models/voices.bin')
        x, r = K.create(L.get('say', L['text']), voice=S['voice'], speed=L.get('speed', S['speed']), lang='en-gb')
        x = trim(resample_poly(x, SR//r, 1))
        if 'cut_before' in L:
            t = next(w[1] for w in words(x) if re.sub(r'\W', '', w[0]).lower() in (L['cut_before'], '3', '3am'))
            # whisper is loose, so near its guess find the first long voiced run ("three A..."), then step back
            # over the unvoiced "th" to where the previous word stops
            v = sosfilt(butter(2, [150, 1200], 'band', fs=SR, output='sos'), x)
            e = 10*np.log10(np.convolve(v**2, np.ones(960)/960, 'same')+1e-12); on = e > e.max()-20
            c = int((t-.3)*SR)
            while not on[c:c+int(.3*SR)].all(): c += 48
            c -= 480
            while not on[c]: c -= 48
            c += 960; x = x[:c]; x[-960:] *= np.linspace(1, 0, 960)
    x = x/np.sqrt(np.mean(x[np.abs(x) > .02*np.abs(x).max()]**2))*.1
    sf.write(f"build/voice/{L['id']}.wav", x, SR); w = words(x)
    out[L['id']] = {'dur': round(len(x)/SR, 3), 'words': w, 'own': os.path.exists(own)}
    print(L['id'], out[L['id']]['dur'], w)
json.dump(out, open('build/words.json', 'w'), indent=1)
print('total', sum(v['dur'] for v in out.values()))
