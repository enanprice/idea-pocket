"""All sound made here, laid on a 12 s circle so the loop has no seam -> out/mix.wav"""
import numpy as np, clock as T
from scipy.signal import butter, sosfilt, fftconvolve
from scipy.io import wavfile
SR = 48000; N = SR*12; r = np.random.default_rng(8); t = np.arange(N)/SR; sm = T.sm; out = np.zeros((N, 2))
def noise(lo, hi, beta=0., seed=None):                          # circular by construction
    q = np.random.default_rng(seed) if seed is not None else r; f = np.fft.rfftfreq(N, 1/SR); m = (1/np.maximum(f, 20)**(beta/2))*(f > 0)/np.sqrt(1+(lo/np.maximum(f, 1))**8)/np.sqrt(1+(f/hi)**8); x = np.fft.irfft(np.fft.rfft(q.standard_normal(N))*m, N); return x/x.std()
def st(lo, hi, beta=0., w=.5): c, a, b = noise(lo, hi, beta), noise(lo, hi, beta), noise(lo, hi, beta); return np.stack([c*(1-w)+a*w, c*(1-w)+b*w], 1)/np.hypot(1-w, w)
db = lambda x: 10**(x/20)
def put(x, at, g=1., pan=0.): i = (int(at*SR)+np.arange(len(x))) % N; a = (pan+1)*np.pi/4; np.add.at(out, (i, 0), x*g*np.cos(a)*1.41); np.add.at(out, (i, 1), x*g*np.sin(a)*1.41)
wrap = lambda fn: sum(fn(t+k) for k in (-12, 0, 12))
# ---- boil: hiss of small bubbles first, then rumble, then a rolling, knocking boil; each louder than the last
for a, b, k in T.BOILS:
    g = db({.85: -4, 1.: -1.5, 1.3: 2.5}[k])
    up = wrap(lambda x: sm(a+.02, a+1.5, x)*(1-sm(b, b+.55, x))); roll = wrap(lambda x: sm(a+.5, a+1.9, x)*(1-sm(b, b+.35, x))); steam = wrap(lambda x: sm(a+.35, a+1.3, x)*(1-sm(b, b+.7, x)))
    lump = 1+.38*noise(2, 9)*1.; lump = np.clip(lump, .15, 2.6); kn = np.clip(1+.55*noise(5, 22), 0, 3)
    out += (st(45, 190, 1.6, .3)*(.075*up**1.5*lump)[:, None]+st(180, 850, 1., .4)*(.075*roll*lump*kn)[:, None]+st(900, 3800, .8, .6)*(.017*roll*kn)[:, None]+st(2600, 9000, .6, .7)*(.011*steam)[:, None])*g
    L = b-a; n = int(150*L*k)                                   # single bubbles: short falling-to-rising blips
    for _ in range(n):
        at = a+.5+(L-.45)*r.random()**.8; f0 = r.uniform(170, 620); d = r.uniform(.018, .06); x = np.arange(int(d*SR))/SR; put(np.sin(2*np.pi*(f0*x+f0*.45*x*x/d))*np.exp(-x/d*4.5)*np.minimum(1, x*700), at, .040*g*r.random()**1.6*float(sm(a+.4, a+1.7, at)), r.uniform(-.35, .1))
# ---- switch: a spring thunk and the snap of the contact, with a trace of kitchen after it
def click(up=True, seed=0):
    q = np.random.default_rng(seed); n = int(.16*SR); x = np.arange(n)/SR; y = np.zeros(n)
    for d, A, P in ((0, 1., [(1850, 260, .5), (3150, 330, .42), (4700, 420, .3), (610, 95, .55), (240, 60, .5)]), (.0085, .5, [(2300, 300, .5), (5200, 500, .3), (820, 110, .35)]), (.021, .16, [(1500, 260, .4), (3600, 420, .3)])):
        i = int(d*SR); z = x[:n-i]; y[i:] += A*(sum(a*np.sin(2*np.pi*f*q.uniform(.97, 1.03)*z+q.random()*3)*np.exp(-k*z) for f, k, a in P)+.8*q.standard_normal(n-i)*np.exp(-z*1500))
    y = sosfilt(butter(2, 7500 if up else 3800, fs=SR, output='sos'), y); return y/np.abs(y).max()
room = np.exp(-np.arange(int(.35*SR))/SR*17)*r.standard_normal(int(.35*SR)); room = sosfilt(butter(2, [250, 4200], 'band', fs=SR, output='sos'), room); room /= np.sqrt((room**2).sum())
wet = lambda y, a=.10: np.r_[y, np.zeros(len(room)-1)]+a*fftconvolve(y, room)
for i, (a, b, k) in enumerate(T.BOILS): put(wet(click(True, 10+i)), b, 1.05*(1, 1, 1.7)[i], -.30); put(wet(click(False, 20+i)), a % 12, .26, -.30)
# ---- mug on wood, lid on steel: only while they move
for f in T.SHAKY:
    s = T.shake(f/24)
    for _ in range(r.poisson(.8*s+.1)):
        x = np.arange(int(.07*SR))/SR; F = r.uniform(.94, 1.06); put(wet(sum(A*np.sin(2*np.pi*q*F*x)*np.exp(-d*x) for q, d, A in ((2140, 85, .6), (3390, 120, .4), (5230, 190, .22), (430, 130, .6)))*np.minimum(1, x*4000), .06), f/24+r.random()/24, .034*s*r.uniform(.3, 1), .35)
    for _ in range(r.poisson(.9*s)): x = np.arange(int(.05*SR))/SR; F = r.uniform(.95, 1.05); put(sum(A*np.sin(2*np.pi*q*F*x)*np.exp(-d*x) for q, d, A in ((3120, 110, .5), (4870, 150, .5), (7010, 210, .3))), f/24+r.random()/24, .017*s*r.uniform(.2, 1), -.1)
# ---- the room: air, garden birds in the morning, leaves in the evening, a fridge at night
out += st(60, 2500, 1.7, .8)*.0060; day = wrap(lambda x: sm(-1.3, -.2, x)*(1-sm(2.6, 4., x))); eve = wrap(lambda x: sm(3.4, 4.6, x)*(1-sm(6.6, 7.6, x))); ngt = wrap(lambda x: sm(6.8, 7.7, x)*(1-sm(10.6, 11.4, x)))
out += st(300, 3500, 1.1, .8)*(.0050*eve*(1+.5*noise(.15, .7)))[:, None]+st(400, 6000, .9, .8)*(.0030*day)[:, None]
fr = sum(a*np.sin(2*np.pi*round(f*12)/12*t+p) for f, a, p in ((50, .5, 0), (100, 1, 1), (150, .35, 2), (200, .4, .5), (300, .16, 1.4), (400, .08, 2.2)))*(1+.08*noise(.3, 2)); out += (fr*.0085*ngt)[:, None]+st(90, 700, 1.2, .5)*(.0035*ngt)[:, None]
def bird(kind, q):
    y = []
    if kind == 0:                                               # great-tit-like two-note
        for i in range(q.integers(3, 5)):
            for f, d in ((q.normal(5100, 40), .085), (q.normal(3900, 40), .115)): x = np.arange(int(d*SR))/SR; y += [np.sin(2*np.pi*f*x+.6*np.sin(2*np.pi*31*x))*np.sin(np.pi*x/d)**.6, np.zeros(int(.03*SR))]
    else:                                                       # a robin-ish trickle
        for i in range(q.integers(6, 11)): d = q.uniform(.03, .11); f0, f1 = q.uniform(2700, 6200, 2); x = np.arange(int(d*SR))/SR; y += [np.sin(2*np.pi*(f0*x+(f1-f0)*x*x/2/d)+q.uniform(0, 1.6)*np.sin(2*np.pi*q.uniform(25, 70)*x))*np.sin(np.pi*x/d)*q.uniform(.4, 1), np.zeros(int(q.uniform(.01, .07)*SR))]
    y = np.concatenate(y); return sosfilt(butter(1, 5200, fs=SR, output='sos'), y)
q = np.random.default_rng(31)
for at, k, g, p in ((11.35, 1, .010, -.8), (.25, 0, .013, -.55), (1.45, 1, .011, -.9), (2.45, 0, .012, -.6), (2.95, 1, .010, -.75), (3.7, 1, .004, -.8)): put(wet(bird(k, q), .5), at, g, p)
if __name__ == '__main__':
    import subprocess, re
    x = np.fft.irfft(np.fft.rfft(out, axis=0)*(np.fft.rfftfreq(N, 1/SR) > 28)[:, None], N, 0)
    def write(x): wavfile.write('out/mix.wav', SR, x.astype('f4'))
    def loud(): s = subprocess.run('ffmpeg -hide_banner -stream_loop 2 -i out/mix.wav -af ebur128=peak=true -f null -', shell=True, capture_output=True, text=True).stderr.split('Summary')[1]; return float(re.search(r'I:\s+(-?[\d.]+)', s)[1]), float(re.search(r'Peak:\s+(-?[\d.]+)', s)[1])
    g = 1.
    for _ in range(5):                                          # soft ceiling, then level
        y = x*g; c = db(-2.6); e = np.abs(y).max(1); e = np.fft.irfft(np.fft.rfft(np.maximum.reduce([np.roll(e, k) for k in range(-96, 97, 8)]))*np.exp(-.5*(np.fft.rfftfreq(N, 1/SR)/180)**2), N); y = y*np.minimum(1, c/np.maximum(e, 1e-9))[:, None]; y = np.where(np.abs(y) > c, np.sign(y)*(c+(1-c)*.45*np.tanh((np.abs(y)-c)/((1-c)*.45))), y); write(y); l, p = loud(); g *= db(-16-l)
    print('LUFS', l, 'peak', p, 'seam step', np.abs(y[0]-y[-1]).max(), 'typical step', np.abs(np.diff(y, axis=0)).mean()); 
    for a, b in ((0, 2.1), (2.18, 2.3), (2.9, 3.9), (4.8, 6.1), (6.18, 6.3), (7, 7.9), (9, 10.1), (10.18, 10.3), (10.35, 10.9)): print(a, b, round(20*np.log10(np.sqrt((y[int(a*SR):int(b*SR)]**2).mean())), 1), 'peak', round(20*np.log10(np.abs(y[int(a*SR):int(b*SR)]).max()), 1))
