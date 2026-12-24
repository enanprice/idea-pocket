"""All sound made here on a 24 s circle, so the loop has no seam -> out/mix.wav"""
import numpy as np, subprocess, re, beat as T
from scipy.signal import butter, sosfilt, fftconvolve
from scipy.io import wavfile
SR = 48000; N = SR*T.LEN; r = np.random.default_rng(4); t = np.arange(N)/SR; BUS = {k: np.zeros((N, 2)) for k in ('piano', 'buzz', 'room', 'keys')}
db = lambda x: 10**(x/20); band = lambda x, lo, hi, o=2: sosfilt(butter(o, [lo, hi], 'band', fs=SR, output='sos'), x)
def noise(lo, hi, beta=0.): f = np.fft.rfftfreq(N, 1/SR); m = (1/np.maximum(f, 20)**(beta/2))*(f > 0)/np.sqrt(1+(lo/np.maximum(f, 1))**8)/np.sqrt(1+(f/hi)**8); x = np.fft.irfft(np.fft.rfft(r.standard_normal(N))*m, N); return x/x.std()
def st(lo, hi, beta=0., w=.5): c, a, b = (noise(lo, hi, beta) for _ in range(3)); return np.stack([c*(1-w)+a*w, c*(1-w)+b*w], 1)/np.hypot(1-w, w)
def put(bus, x, at, g=1., pan=0.):                              # wraps past the end into the start
    x = np.asarray(x); x = x[:, None]*np.array([np.cos((pan+1)*np.pi/4), np.sin((pan+1)*np.pi/4)])*1.41 if x.ndim == 1 else x; np.add.at(BUS[bus], (int(at*SR)+np.arange(len(x))) % N, x*g)
def tail(s, lo, hi, seed): q = np.random.default_rng(seed); n = int(s*SR); y = np.stack([band(q.standard_normal(n)*np.exp(-np.arange(n)/n*6.5), lo, hi) for _ in range(2)], 1); return y/np.sqrt((y**2).sum(0))
bed, hall = tail(.32, 200, 3800, 1), tail(1.5, 180, 3200, 2)
def wet(x, ir, a): n = len(x)+len(ir)-1; return np.stack([np.r_[x, np.zeros(len(ir)-1)]+a*fftconvolve(x, ir[:, c])[:n] for c in (0, 1)], 1)
# ---- the phone on wood: an eccentric motor that slaps the table once a turn, never quite the same twice
def buzz(g, seed):
    q = np.random.default_rng(seed); n = int(.95*SR); x = np.arange(n)/SR; gate = np.zeros(n); f = np.full(n, 60.)
    for a, z in T.PULSE(g): on = 1-np.exp(-np.maximum(x-a, 0)/.022); off = np.exp(-np.maximum(x-z, 0)/.028); gate = np.maximum(gate, np.where(x >= a, on*off, 0)); f = np.maximum(f, 60+(112 if g == 1 else 96)*np.where(x >= a, on*off, 0))
    f *= 1+.012*np.interp(x, np.linspace(0, 1, 40), q.standard_normal(40)); ph = np.cumsum(f)/SR; cyc = ph.astype(int); u = ph % 1; slap = q.uniform(.45, 1.15, cyc[-1]+2)[cyc]*np.exp(-u*9)*(u*30).clip(0, 1)*gate**1.5
    hum = (np.sin(2*np.pi*ph)+.5*np.sin(4*np.pi*ph+.6)+.22*np.sin(6*np.pi*ph))*gate; hit = slap*q.standard_normal(n); wood = sum(band(hit, a, b)*k for a, b, k in ((150, 260, 3.2), (380, 520, 2.3), (820, 1100, 1.5), (1700, 2300, .85), (3200, 5200, .32)))+.55*band(slap-slap.mean(), 160, 1500)
    y = .30*hum+wood*(1. if g == 1 else .45); return y/np.sqrt((y[gate > .5]**2).mean())
for i, (b, g) in enumerate(T.BUZZ): put('buzz', wet(buzz(g, 20+i), bed, .28), b, .155 if g == 1 else .060, -.03)
# ---- a felted piano. The same small tune climbs E D B every year and never gets its C, until the last text
def note(m, v, d=3.6, seed=0):
    q = np.random.default_rng(seed+m*7); f0 = 440*2**((m-69)/12); n = int(d*SR); x = np.arange(n)/SR; y = np.zeros(n); B = 2.2e-4*2**((m-60)/14); K = int(min(26, 9000/f0)); hit = .115
    for k in range(1, K+1):
        f = k*f0*np.sqrt(1+B*k*k); a = abs(np.sin(np.pi*k*hit))/k**1.05*np.exp(-f/(900+1900*v)); s = .55*(f0/262)**.55*(1+.16*k)
        for c in (-.35, .35): y += a*np.sin(2*np.pi*f*(1+c*3.2e-4*q.uniform(.6, 1.4))*x+q.uniform(0, .5))*(.72*np.exp(-x*s*2.4)+.28*np.exp(-x*s*.55))
    y *= np.minimum(1, x/.004); th = band(q.standard_normal(n), 90, 520)*np.exp(-x*60)*.9+band(q.standard_normal(n), 900, 2600)*np.exp(-x*160)*.10; y = y/np.abs(y).max()*v+th*.055*v
    return y*np.minimum(1, (d-x)/.25)
def play(notes, end=None):                                      # (time, midi, velocity)
    for i, (at, m, v) in enumerate(notes): at += r.normal(0, .009); y = note(m, v, min(4.2, max(.5, end-at)) if end else 4.2, i); put('piano', wet(y, hall, .16), at, .17, (m-62)/40)
C, D_, E_, F, G, A, B_ = 60, 62, 64, 65, 67, 69, 71
YEARS = [(0, 3.4, 8, (36, 48, 55), [G, E_+12, D_+12, None, B_, None, None, None]), (3.4, 2.2, 5, (45, 52, 60), [E_+12, D_+12, B_, None, None]), (5.6, 3.6, 8, (41, 48, 57), [G, A, E_+12, None, D_+12, B_, None, None]), (9.2, 3.4, 8, (38, 45, 53), [A, F+12, E_+12, None, D_+12, B_, None, None]), (12.6, 2.2, 5, (43, 50, 60), [E_+12, D_+12, B_, None, None])]
for at, L, n, (lo, mid, hi), tune in YEARS:
    s = L/n; arp = [lo, mid, hi, mid, hi, mid, hi, mid][:n]; play([(at+.02+i*s, m, (.62 if i == 0 else .34)*r.uniform(.9, 1.08)) for i, m in enumerate(arp)]+[(at+.03+(i+.5 if at else i+.5)*s, m, (.66 if i < 3 else .56)*r.uniform(.93, 1.05)) for i, m in enumerate(tune) if m], end=15.15)
play([(21.78, 41, .50), (21.80, 57, .36), (21.98, E_+12, .58), (22.30, D_+12, .52), (22.62, 43, .42), (22.66, B_, .50), (23.12, C+12, .66), (23.14, 36, .52), (23.17, 52, .36), (23.20, 55, .32)])
BUS['piano'] *= (1-np.clip((t-14.95)/.25, 0, 1)+np.clip((t-20.8)/.5, 0, 1))[:, None]
# ---- each year's own room, cut hard with the picture
def span(a, b, k=.012): return (np.clip((t-a)/k+.5, 0, 1)*np.clip((b-t)/k+.5, 0, 1))[:, None]
wrapped = lambda a, b: span(a, b)+span(a-T.LEN, b-T.LEN)+span(a+T.LEN, b+T.LEN)
room = BUS['room']; room += st(50, 1800, 1.8, .8)*.0030
rain = st(500, 9000, .7, .8)*.0060+st(150, 900, 1., .6)*.0030; q = np.random.default_rng(9)
for _ in range(110): d = np.arange(int(.03*SR))/SR; i = int(q.uniform(0, 3.35)*SR); rain[i:i+len(d)] += (np.sin(2*np.pi*q.uniform(900, 3200)*d)*np.exp(-d*q.uniform(150, 380)))[:, None]*q.uniform(.1, 1)**2*.020*q.uniform(.5, 1, 2)
room += rain*span(0, 3.4)                                       # 2022 rain
for i, at in enumerate(np.arange(3.62, 5.6, .5)): d = np.arange(int(.05*SR))/SR; put('room', wet(sum(a*np.sin(2*np.pi*f*d)*np.exp(-k*d) for f, a, k in ((2350 if i % 2 else 2050, .6, 260), (980, .7, 190), (4100, .25, 420))), bed, .5), at, .016, .5)      # 2023 a clock
beat = 60/118; kick = np.exp(-((t-5.6) % beat)*13)*np.sin(2*np.pi*(52*((t-5.6) % beat)-1.2*np.exp(-((t-5.6) % beat)*30))); bass = np.sin(2*np.pi*np.where(((t-5.6)//(beat*4)) % 2 == 0, 65.4, 77.8)*t)*(((t-5.6) % beat) > beat/2)
talk = sum(np.stack([noise(f, f*1.5)*p, noise(f, f*1.5)*(1-p)], 1)*(np.clip(noise(1.5, 5), 0, 3)**1.3)[:, None] for f, p in ((280, .3), (420, .7), (600, .5), (820, .4))); room += (sosfilt(butter(2, 130, fs=SR, output='sos'), kick*.075+bass*.018)[:, None]+talk*.0036)*span(5.6, 9.2)            # 2024 a party through the wall
fire = 24.5; ph = np.cumsum(fire*(1+.012*noise(.5, 4)))/SR; idle = sum(a*np.sin(2*np.pi*k*ph+p) for k, a, p in ((1, .5, 0), (2, 1, 1), (3, .5, 2), (4, .7, .4), (6, .3, 1.7), (8, .22, 2.))); clat = noise(500, 1700)*np.clip(np.sin(2*np.pi*2*ph), 0, 1)**4
room += (sosfilt(butter(2, 420, fs=SR, output='sos'), idle)*.012+clat*.0032)[:, None]*np.array([1.15, .85])*span(9.2, 12.6)     # 2025 a van outside
room += st(70, 500, 1.4, .7)*.0014*span(14.8, 24)               # 2026 silence; tonight only the room
# ---- fingertips on glass
for i, at in enumerate([*T.KEYS, T.SEND]):
    q = np.random.default_rng(50+i); d = np.arange(int(.05*SR))/SR; y = band(q.standard_normal(len(d)), 700, 3600)*np.exp(-d*330)*.55+np.sin(2*np.pi*q.uniform(205, 250)*d)*np.exp(-d*105)*.9+np.sin(2*np.pi*q.uniform(900, 1150)*d)*np.exp(-d*230)*.25; put('keys', wet(y*np.minimum(1, d/.0012), bed, .22), at, (.060 if i < len(T.KEYS) else .085)*q.uniform(.7, 1.1), q.uniform(-.12, .12))
if __name__ == '__main__':
    for k, v in BUS.items(): print(k, 'rms dB', [round(20*np.log10(np.sqrt((v[int(a*SR):int(b*SR)]**2).mean())+1e-9), 1) for a, b in ((.1, .7), (1, 3.4), (3.95, 5.5), (6.3, 9.1), (9.9, 12.5), (13.3, 14.7), (15.3, 18.9), (21.4, 21.7), (22, 23.9))])
    x = sum(BUS.values()); x = np.fft.irfft(np.fft.rfft(x, axis=0)*(np.fft.rfftfreq(N, 1/SR) > 30)[:, None], N, 0); g = 1.
    def loud(y): wavfile.write('out/mix.wav', SR, y.astype('f4')); s = subprocess.run('ffmpeg -hide_banner -i out/mix.wav -af ebur128=peak=true -f null -', shell=True, capture_output=True, text=True).stderr.split('Summary')[1]; return float(re.search(r'I:\s+(-?[\d.]+)', s)[1]), float(re.search(r'Peak:\s+(-?[\d.]+)', s)[1])
    for _ in range(6):                                          # look-ahead ceiling, then level
        y = x*g; e = np.abs(y).max(1); e = np.maximum.reduce([np.roll(e, k) for k in range(-144, 145, 8)]); G = np.minimum(1, db(-2.4)/np.maximum(e, 1e-9)); G = np.fft.irfft(np.fft.rfft(G)*np.exp(-.5*(np.fft.rfftfreq(N, 1/SR)/90)**2), N); y = np.clip(y*G[:, None], -db(-1.8), db(-1.8)); l, p = loud(y); g *= db(-14-l)
    print('LUFS', l, 'true peak', p, 'most limiting dB', round(20*np.log10(G.min()), 1), 'seam step', np.abs(y[0]-y[-1]).max(), 'biggest step nearby', np.abs(np.diff(np.r_[y[-2400:], y[:2400]], axis=0)).max())
    s = np.abs(np.r_[y[-2400:], y[:2400]]); assert np.abs(y[0]-y[-1]).max() <= np.abs(np.diff(np.r_[y[-2400:], y[:2400]], axis=0)).max()+1e-9
