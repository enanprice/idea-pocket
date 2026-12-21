"""Timeline + soundtrack. Everything here is synthesised with numpy, so nothing needs a licence.
Reads build/words.json, writes build/timeline.json (which times the pictures) and build/mix.wav."""
import json, os, re, subprocess
import numpy as np, soundfile as sf
from scipy.signal import butter, sosfilt, stft, istft, fftconvolve
SR = 48000; FPS = 12; rng = np.random.default_rng(3)
S = json.load(open(f"episodes/{os.environ.get('EP', '01')}/script.json")); SET = json.load(open('clayton.json')); VC, MX = SET['voice'], SET['mix']; WD = json.load(open('build/words.json'))
q = lambda t: round(round(t*FPS)/FPS, 4)   # cuts land on a pose

# ---------- timeline
t = 0; ln = {}
for L in S['lines']:
    if L.get('after_reply'): reply = q(t+.2); t = reply+S['reply_hold']     # the app answers, nobody speaks
    s = t+L['gap']; d = WD[L['id']]['dur']; ln[L['id']] = [s, s+d]; t = s+d
DUR = round(np.ceil(ln['yet'][1]*FPS-1e-6)/FPS, 4)
caps = []
for L in S['lines']:
    s, e = ln[L['id']]; w = WD[L['id']]['words']; i = 0; st = [s]
    for c in L['captions'][:-1]:                      # split where the next phrase's first word starts
        i += len(c.split()); st.append(s+w[min(i, len(w)-1)][1]-.05)
    for k, c in enumerate(L['captions']): caps.append([q(st[k]), q(st[k+1] if k+1 < len(st) else e+.12), c])
for a, b in zip(caps, caps[1:]): a[1] = min(a[1], b[0])
caps[0][0] = 0; caps[-1][1] = DUR
a = lambda k: ln[k][0]; z = lambda k: ln[k][1]
ev = dict(
    eye1=q(z('three')-.05), eye2=q(a('stirs')-.08), s2=q(a('this')-.32), label=q(a('this')+.1), pop=q(a('having')+.1),
    s3=q(a('writes')-.12), type1=q(a('writes')+.05), typed1=q(z('writes')+.15), cricket=q(z('writes')+.3),
    s4=q(a('certain')-.15), smug=q(a('noone')), s5=reply, s6=q(reply+S['reply_hold']), blink=q(a('before')-.3),
    shrug=q(z('before')-.05), s7=q(a('yet')-.12))
T = dict(dur=DUR, fps=FPS, lines=ln, caps=caps, ev=ev)
json.dump(T, open('build/timeline.json', 'w'), indent=1)
print('duration', DUR); print(ev)
assert DUR < 30, 'over 30 seconds: shorten gaps or recordings'
assert list(ev.values()) == sorted(ev.values()), 'events out of order'

# ---------- helpers; the buses are circular so every tail wraps from the end into the start
N = int(round(DUR*SR)); tt = lambda d: np.arange(int(d*SR))/SR
def put(bus, x, at, g=1, pan=0):
    i = (int(at*SR)+np.arange(len(x))) % N; l, r = np.cos((pan+1)*np.pi/4), np.sin((pan+1)*np.pi/4)
    np.add.at(bus[0], i, x*g*l*1.41); np.add.at(bus[1], i, x*g*r*1.41)
def filt(x, lo=None, hi=None, o=2):
    if lo: x = sosfilt(butter(o, lo, 'high', fs=SR, output='sos'), x)
    if hi: x = sosfilt(butter(o, hi, 'low', fs=SR, output='sos'), x)
    return x
def env(n, at, rel):
    e = np.ones(n); k = int(at*SR); r = int(rel*SR); e[:k] = np.sin(np.linspace(0, np.pi/2, k))**2; e[-r:] *= np.cos(np.linspace(0, np.pi/2, r))**2; return e
hz = lambda m: 440*2**((m-69)/12)
def tone(f0, f1, d, k=4): f = np.geomspace(f0, f1, int(d*SR)); return np.sin(2*np.pi*np.cumsum(f)/SR)*np.exp(-k*tt(d)[:len(f)]/d)
def pluck(m, d=1.6, bright=2600):
    p = int(SR/hz(m)); b = filt(rng.uniform(-1, 1, p*4), hi=bright)[-p:]; out = np.empty(int(d*SR)); out[:p] = b
    for i in range(p, len(out), p):                   # Karplus-Strong, one period at a time
        prev = out[i-p:i]; n = min(p, len(out)-i); out[i:i+n] = (.996*(prev*.5+np.roll(prev, 1)*.5))[:n]
    return out/np.abs(out).max()*env(len(out), .002, min(.3, d/2))
def strings(m, d, at=.7, rel=1.0, hi=1500):
    x = tt(d); y = 0
    for det in (-.05, 0, .06):
        ph = 2*np.pi*hz(m+det)*x+.35*np.sin(2*np.pi*(4.7+det*4)*x+det*50)
        y = y+sum(np.sin(k*ph+k*det*9)/k**1.5 for k in range(1, 9))
    return filt(y, hi=hi)*env(len(x), at, rel)*.12
def flute(m, d):
    x = tt(d); v = 2*np.pi*hz(m)*x+.12*np.sin(2*np.pi*5*x)*np.minimum(1, x*3)
    return (np.sin(v)+.18*np.sin(2*v)+.05*filt(rng.normal(size=len(x)), 1500, 4000))*env(len(x), .06, .18)

mus, amb, fx, vo = (np.zeros((2, N)) for _ in range(4)); E = ev

# ---------- music: one chord per stretch of story, harp on a grid that divides the loop exactly
def pad(s, e, notes, g=1, at=.7, hi=1500):
    for i, m in enumerate(notes): put(mus, strings(m, e-s+.9, at, 1.0, hi), s-.15, g*.5, (i/len(notes)-.4)*1.1)
half = (E['s4']+E['smug'])/2; proud = E['s4']; ends = E['blink']
harm = [(0, E['s2'], (45, 57, 60, 64, 71)), (E['s2'], E['pop'], (41, 57, 60, 64, 67)), (E['pop'], E['s3'], (43, 57, 62, 65, 67)), (E['s3'], E['cricket']-.1, (38, 57, 60, 65)),
        (a('elab'), E['s4'], (43, 53, 59, 65)), (E['s4'], E['smug'], (36, 48, 55, 64, 67, 72)), (E['smug'], E['s5']-.1, (41, 53, 57, 60, 69)),
        (E['s6'], E['blink'], (41, 57, 60, 64)), (E['blink'], E['s7'], (43, 55, 62, 65)), (E['s7'], DUR, (40, 52, 57, 59, 64))]   # silence under the reply
for s, e, n in harm: pad(s, e, n, 1.6 if s == proud else 1, .25 if s == proud else .6, 2400 if s == proud else 1400)
beat = DUR/round(DUR/.27)
for i in range(round(DUR/beat)):
    at = i*beat
    for s, e, n in harm:
        if s <= at < e-.12:
            busy = E['pop'] <= at < E['s3']; k = (0, 2, 1, 3, 2, 3, 1, 2)[i % 8]
            if busy or i % 2 == 0: put(mus, pluck(n[1:][k % (len(n)-1)]+12), at+rng.uniform(0, .012), .20 if busy else .15, rng.uniform(-.5, .5))
put(mus, tone(62, 48, 1.4, 4), proud, .7)                                                 # morning: a soft timpani and three horns of dignity
for m in (60, 67, 76): put(mus, strings(m, 1.9, .12, 1.1, 1900), proud, .5, .1)
for k, (m, d) in enumerate([(76, .5), (79, .5), (84, .9), (83, .4), (79, .8)]): put(mus, flute(m, d+.12), E['s4']+.15+[0, .5, 1.0, 1.9, 2.3][k], .10, .3)

# ---------- ambience
def chirp(d=.055, f=4300, n=3): return np.concatenate([np.r_[np.sin(2*np.pi*f*tt(d))*np.sin(np.pi*tt(d)/d)**2*(1+.5*np.sin(2*np.pi*90*tt(d))), np.zeros(int(.014*SR))] for _ in range(n)])
night = lambda t: t < E['s4']-.1 or t > E['s7']+.35
P = DUR/round(DUR/.74)
for i in range(round(DUR/P)):                           # crickets, silent around the one that gets its moment
    for off, f, pn, g in ((0, 4300, -.7, .035), (.31, 4750, .75, .024)):
        t0 = i*P+off
        if night(t0) and not E['cricket']-.25 < t0 < a('elab')+.2: put(amb, chirp(f=f), t0, g, pn)
for k in (0, .42): put(fx, chirp(f=4050, n=4), E['cricket']+k, .17, .15)                  # the cricket
def bird(kind):
    if kind == 0: return np.concatenate([tone(3200+300*j, 4300-200*j, .09, 2)*env(int(.09*SR), .01, .03) for j in range(3)])
    if kind == 1: return np.concatenate([tone(2500, 3700, .13, 1)*env(int(.13*SR), .02, .05), np.zeros(2400), tone(3500, 2300, .2, 1.5)*env(int(.2*SR), .02, .08)])
    x = tt(.32); return np.sin(2*np.pi*3600*x+9*np.sin(2*np.pi*22*x))*env(len(x), .03, .1)
at = E['s4']-.05; k = 0
while at < E['s7']+.1:
    if not E['s5']-.35 < at < E['s6']: put(amb, bird(k % 3), at, .05*(1.5 if at < E['s4']+.4 else 1), (-.7, .6, -.1, .8)[k % 4])
    at += (.62, .41, .85)[k % 3]; k += 1
room = filt(rng.normal(size=N+SR), 60, 420); room[:SR] = room[:SR]*np.sqrt(np.linspace(0, 1, SR))+room[N:]*np.sqrt(np.linspace(1, 0, SR))
amb += room[:N]*.010

# ---------- effects
def noise(d, lo, hi, k=30): return filt(rng.normal(size=int(d*SR)), lo, hi)*np.exp(-k*tt(d))
tap = lambda: noise(.05, 700, 5200, 110)*.8+tone(rng.uniform(300, 420), 170, .05, 6)*.45
squish = lambda f=420: tone(f, f*1.9, .09, 3)*.5+noise(.09, 500, 2500, 45)*.3
def boing(f=150, d=.6): x = tt(d); return np.sin(2*np.pi*np.cumsum(f*(1+.55*np.exp(-7*x)*np.sin(2*np.pi*13*x)+.35*x/d))/SR)*np.exp(-5*x)*(1-np.exp(-x*400))+.25*np.sin(2*np.pi*np.cumsum(2.02*f*(1+.55*np.exp(-7*x)*np.sin(2*np.pi*13*x)))/SR)*np.exp(-8*x)
put(fx, squish(420), E['eye1'], .22, -.1); put(fx, squish(560), E['eye2'], .22, .1)
w = filt(rng.normal(size=int(.3*SR)), 300, 2400)*np.sin(np.pi*np.linspace(0, 1, int(.3*SR)))**2; put(fx, w, E['s2'], .20)
put(fx, boing(120, .7), E['s2']+.12, .34)
put(fx, tone(420, 1300, .1, 2), E['pop'], .30, .1)
for i, m in enumerate((88, 92, 95, 100)): put(fx, tone(hz(m), hz(m), .7, 6), E['pop']+.06+i*.055, .07, .2)
def taps(s, e, step, g):
    t = s
    while t < e: put(fx, tap(), t, g*rng.uniform(.7, 1.1), rng.uniform(-.35, .35)); t += step*rng.uniform(.8, 1.25)
taps(E['type1'], E['typed1']-.05, .09, .15)
for k, m in enumerate((76, 83)): put(fx, tone(hz(m), hz(m), 1.1, 5), E['s5']+.12+k*.14, .16)     # the reply arrives
put(fx, squish(500), E['shrug'], .2, .1); put(fx, boing(210, .4), E['shrug']+.33, .16, .1)       # the idea shrugs
put(fx, squish(330), E['blink'], .24); put(fx, squish(300), E['blink']+.17, .15)
fall = tt(1.0); put(fx, filt(rng.normal(size=len(fall)), 150, 900)*np.sin(np.pi*fall)**2, E['s7']+.1, .10)  # night drops, clock hands whirr
for i in range(12): put(fx, noise(.02, 1800, 6000, 200), E['s7']+.15+i*.1, .10, .4)
put(fx, noise(.25, 80, 500, 16), E['s7']+.95, .5)                                         # head meets pillow
json.dump(T, open('build/timeline.json', 'w'), indent=1)

# ---------- voice: closer and hushed (warmer, softer top, a breath layer shaped by the speech itself)
def hush(x):
    f, tq, Z = stft(x, SR, nperseg=1024); n = np.exp(2j*np.pi*rng.random(Z.shape)); M = np.abs(Z)
    M = np.array([np.convolve(c, np.ones(9)/9, 'same') for c in M.T]).T; band = np.clip((f-1200)/1500, 0, 1)*np.clip((11000-f)/3000, 0, 1)
    y = istft(M*n*band[:, None], SR, nperseg=1024)[1][:len(x)]; y = np.pad(y, (0, len(x)-len(y)))
    x = x+VC['low_boost']*filt(x, hi=180); x = filt(x, 65); return x+VC['breath']*y
for L in S['lines']:
    x = sf.read(f"build/voice/{L['id']}.wav")[0]
    if not WD[L['id']]['own']: x = hush(x)
    x = np.tanh(x*VC['drive'])/VC['drive']; x[-240:] *= np.linspace(1, 0, 240); put(vo, x, a(L['id']), 1.0)

# ---------- small shared room, ducking, mix
ir = filt(rng.normal(size=int(.9*SR)), 250, 3800)*np.exp(-7*tt(.9)); ir /= np.sqrt((ir**2).sum())
wrapverb = lambda b: np.stack([np.fft.irfft(np.fft.rfft(c)*np.fft.rfft(np.r_[ir, np.zeros(N-len(ir))]), N) for c in b])
e = np.sqrt(np.convolve(vo[0]**2, np.ones(4800)/4800, 'same')); duck = 1-MX['music_duck']*np.clip(e/.04, 0, 1)
k = int(.25*SR); duck = np.convolve(np.r_[duck[-k:], duck, duck[:k]], np.ones(k)/k, 'same')[k:-k]
music = (mus+.35*wrapverb(mus))*MX['music']*duck
rest = amb*1.0+(fx+.18*wrapverb(fx))*MX['effects']*(.6+.4*duck)
mix = (vo+VC['room']*wrapverb(vo))+music+rest
rms = lambda b, m=None: 20*np.log10(np.sqrt(np.mean(b[:, m]**2) if m is not None else np.mean(b**2))+1e-9)
v = e > .02; print('while speaking: voice %.1f dB, music %.1f dB, fx+amb %.1f dB' % (rms(vo, v), rms(music, v), rms(rest, v)))
# same loudness every episode: measure, then set the gain and catch stray peaks
sf.write('build/raw.wav', mix.T, SR, subtype='FLOAT'); ff = lambda *a: subprocess.run(['ffmpeg', '-hide_banner', '-y', *a], capture_output=True, text=True, check=True).stderr
lufs = lambda f: float(re.findall(r'I:\s+(-[\d.]+) LUFS', ff('-i', f, '-af', 'ebur128', '-f', 'null', '-'))[-1])
ff('-i', 'build/raw.wav', '-af', f"volume={MX['loudness_lufs']-lufs('build/raw.wav')}dB,alimiter=limit={10**(MX['peak_db']/20):.4f}:level=0:latency=1", '-ar', str(SR), '-c:a', 'pcm_s24le', 'build/mix.wav')
print('loudness', lufs('build/mix.wav'), 'LUFS, samples', sf.info('build/mix.wav').frames, 'of', N)
for n, b in dict(voice=vo, music=music, fx=rest).items(): sf.write(f'build/stem_{n}.wav', b.T, SR)
