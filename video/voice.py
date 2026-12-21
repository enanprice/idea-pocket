"""Narration -> build/voice/<id>.wav, build/words.json (word timings) and build/voice_track.wav (voice alone, real pauses).
Voice and deliveries live in clayton.json, words in episodes/<EP>/script.json (EP=01 by default).
Shouted lines use a take from outburst.py, saved as episodes/<EP>/takes/<id>.wav.
Your own recording at episodes/<EP>/voice/<id>.wav (any rate) replaces that line, level matched and otherwise untouched."""
import json, os, re, sys, warnings
warnings.filterwarnings('ignore')
import numpy as np, pyworld as pw, soundfile as sf
from scipy.ndimage import gaussian_filter1d
from scipy.signal import butter, resample_poly, sosfilt, stft, istft
SR = 48000; KR = 24000; HOP = .005; rng = np.random.default_rng(1)
EP = f"episodes/{os.environ.get('EP', '01')}"; S = json.load(open(EP+'/script.json')); C = json.load(open('clayton.json'))['narrator']; os.makedirs('build/voice', exist_ok=True)
plain = lambda w: re.sub(r'\W', '', w).lower()

def trim(x):
    e = np.convolve(np.abs(x), np.ones(480)/480, 'same'); on = np.where(e > 0.012*e.max()+1e-5)[0]
    return x[max(0, on[0]-1680):on[-1]+2400]
def load(p):
    x, r = sf.read(p); x = x if x.ndim == 1 else x.mean(1); g = np.gcd(SR, r)
    return resample_poly(x, SR//g, r//g)
def level(x): return x/np.sqrt(np.mean(x[np.abs(x) > .02*np.abs(x).max()]**2))*C['level_rms']

from faster_whisper import WhisperModel
W = WhisperModel('small.en', device='cpu', compute_type='int8', cpu_threads=4, download_root='models')
def words(x, r=SR):
    segs, _ = W.transcribe(resample_poly(np.r_[np.zeros(r//4), x, np.zeros(r//2)], 16000, r).astype('f4'), word_timestamps=True, beam_size=5)
    return [[w.word.strip(), round(max(0., float(w.start)-.25), 3), round(float(w.end)-.25, 3)] for s in segs for w in s.words]

def perform(x, D, L):
    """Act the line: WORLD splits speech into pitch, mouth shape and breath, each reshaped, then puts it back together."""
    f0, t = pw.harvest(x, KR, frame_period=HOP*1e3); f0 = pw.stonemask(x, f0, t, KR); sp = pw.cheaptrick(x, f0, t, KR); ap = pw.d4c(x, f0, t, KR)
    n = len(f0); v = f0 > 0; lf = np.log2(np.where(v, f0, 1))*12; m = np.median(lf[v]); up = np.full(n, float(D.get('pitch', 0))); gain = np.zeros(n); rate = np.ones(n)
    lf = m+(lf-m)*D.get('range', 1); wd = words(x, KR); say = L.get('say', L['text']).split(); at = lambda w: next(((a, b) for (_, a, b), s in zip(wd, say) if plain(s) == w), None)
    for w, (st, stretch, db) in L.get('stress', {}).items():
        a, b = at(w); k = np.exp(-((t-(a+b)/2)/((b-a)*.55))**4); up += st*k; gain += db*k; rate += (stretch-1)*k
    if 'crack' in L:                                       # the voice gives way for a moment
        a, b = at(L['crack']); c = a+(b-a)*.45; up += 6*((t > c) & (t < c+.075))
    if D.get('tremor'): up += D['tremor']*np.sin(2*np.pi*5.8*t+.6*np.sin(2*np.pi*1.3*t))
    f = np.fft.rfftfreq((sp.shape[1]-1)*2, 1/KR); fw = D.get('formant', 1)
    if fw != 1: sp = np.array([np.interp(f/fw, f, r) for r in sp])
    sp = sp*10**(D.get('tilt', 0)*np.clip(np.log2(np.maximum(f, 1)/400), 0, 3.3)/10)*10**(gain[:, None]/10)
    if D.get('whisper'):
        f0 = np.zeros(n); sp = sp*10**(4.5*np.clip(np.log2(np.maximum(f, 1)/300), -2, 2.5)/10); sp = np.array([np.interp(f/1.05, f, r) for r in sp])
    else: f0 = np.where(v, 2**((lf+gaussian_filter1d(up, 1.2))/12), 0)
    pos = np.interp(np.arange(0, np.sum(rate)-1), np.r_[0, np.cumsum(rate)[:-1]], np.arange(n)); i = pos.astype(int); j = np.minimum(i+1, n-1); w = (pos-i)[:, None]
    F = np.where((f0[i] > 0) & (f0[j] > 0), f0[i]+(f0[j]-f0[i])*w[:, 0], np.where(w[:, 0] < .5, f0[i], f0[j]))
    y = pw.synthesize(np.ascontiguousarray(F), np.ascontiguousarray(sp[i]*(1-w)+sp[j]*w), np.ascontiguousarray(ap[i]*(1-w)+ap[j]*w), KR, HOP*1e3)
    if D.get('rough'): k = np.arange(len(y))/KR; y = y*(1+.35*D['rough']*np.sin(2*np.pi*np.cumsum(np.interp(k, np.arange(len(F))*HOP, F))/KR/2))   # half-pitch flutter = rasp
    return y
def breathe(x, amount):                                    # a layer of air shaped by the speech itself, and a little closeness
    f, _, Z = stft(x, SR, nperseg=1024); M = np.array([np.convolve(c, np.ones(9)/9, 'same') for c in np.abs(Z).T]).T; b = np.clip((f-1200)/1500, 0, 1)*np.clip((11000-f)/3000, 0, 1)
    y = istft(M*np.exp(2j*np.pi*rng.random(Z.shape))*b[:, None], SR, nperseg=1024)[1]; y = np.pad(y, (0, max(0, len(x)-len(y))))[:len(x)]
    return x+.25*amount*filt(x, 180, 'low')+amount*y
filt = lambda x, f, k: sosfilt(butter(2, f, k, fs=SR, output='sos'), x)
def compress(x, limit):                                    # level the peaks by turning them down, never by clipping
    k = int(.004*SR); from_ = np.maximum.reduce([np.roll(np.abs(x), s) for s in range(-k, k+1, 24)]); g = np.minimum(1, (limit/np.maximum(from_, 1e-9))**.8); return x*gaussian_filter1d(g, .003*SR)
def cut(x, L):
    t = next(w[1] for w in words(x) if plain(w[0]) in (L['cut_before'], '3', '3am'))
    # whisper is loose, so near its guess find the first long voiced run ("three A..."), then step back over the unvoiced "th"
    e = 10*np.log10(np.convolve(filt(x, [150, 1200], 'band')**2, np.ones(960)/960, 'same')+1e-12); on = e > e.max()-20; c = int((t-.3)*SR)
    while not on[c:c+int(.3*SR)].all(): c += 48
    c -= 480
    while not on[c]: c -= 48
    c += 960; x = x[:c]; x[-960:] *= np.linspace(1, 0, 960); return x

if __name__ == '__main__':
    only = sys.argv[1:]; out = json.load(open('build/words.json')) if only else {}; K = None
    for L in S['lines']:
        if only and L['id'] not in only: continue
        own = f"{EP}/voice/{L['id']}.wav"; D = C['deliveries'][L['as']]
        if os.path.exists(own): x = trim(load(own))
        else:
            if K is None and not D.get('take'):
                from kokoro_onnx import Kokoro
                K = Kokoro('models/kokoro.onnx', 'models/voices.bin')
            if D.get('take'):                               # an angry take picked from outburst.py
                x, r = sf.read(f"{EP}/takes/{L['id']}.wav"); x = x.astype('f8'); assert r == KR
            else: x = K.create(L.get('say', L['text']), voice=C['voice'], speed=D['speed'], lang=C['lang'])[0].astype('f8')
            x = filt(trim(resample_poly(perform(x, D, L), 2, 1)), 70, 'high')
            if 'cut_before' in L: x = cut(x, L)
            x = compress(level(breathe(level(x), D.get('breath', 0))), .42)
        x = level(x)*10**(D.get('gain', 0)/20); sf.write(f"build/voice/{L['id']}.wav", x, SR, subtype='FLOAT'); w = words(x)
        out[L['id']] = {'dur': round(len(x)/SR, 3), 'words': w, 'own': os.path.exists(own)}
        print(f"{L['id']:8} {L['as']:9} {len(x)/SR:.2f}s peak {np.abs(x).max():.2f} ", ' '.join(q[0] for q in w), flush=True)
    json.dump(out, open('build/words.json', 'w'), indent=1)
    parts = []
    for L in S['lines']: parts += [np.zeros(int(L['gap']*SR)), sf.read(f"build/voice/{L['id']}.wav")[0]]
    x = np.concatenate(parts); sf.write('build/voice_track.wav', np.stack([x, x], 1)*.89/np.abs(x).max(), SR); print('total %.2fs' % (len(x)/SR))
