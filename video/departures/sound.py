"""All sound made here on a 27 s circle, so the loop has no seam -> out/mix.wav"""
import numpy as np, subprocess, re, board as B
from scipy.signal import butter, sosfilt, fftconvolve
from scipy.io import wavfile
SR = 48000; N = int(SR*B.LEN); r = np.random.default_rng(4); t = np.arange(N)/SR; BUS = {k: np.zeros((N, 2)) for k in ('flaps', 'big', 'room', 'chime', 'chord')}
db = lambda x: 10**(x/20); sm = lambda a, b: (lambda u: u*u*(3-2*u))(np.clip((t-a)/(b-a), 0, 1))[:, None]; band = lambda x, lo, hi, o=2: sosfilt(butter(o, [lo, hi], 'band', fs=SR, output='sos'), x, axis=0)
def noise(lo, hi, beta=0.): f = np.fft.rfftfreq(N, 1/SR); m = (1/np.maximum(f, 20)**(beta/2))*(f > 0)/np.sqrt(1+(lo/np.maximum(f, 1))**8)/np.sqrt(1+(f/hi)**8); x = np.fft.irfft(np.fft.rfft(r.standard_normal(N))*m, N); return x/x.std()
wide = lambda lo, hi, beta=0.: np.stack([noise(lo, hi, beta), noise(lo, hi, beta)], 1)
def put(bus, x, at, g=1., pan=0.): x = np.asarray(x); np.add.at(BUS[bus], (int(round(at*SR))+np.arange(len(x))) % N, x[:, None]*np.array([np.cos((pan+1)*np.pi/4), np.sin((pan+1)*np.pi/4)])*1.41*g)      # wraps past the end into the start
def hall(x, s, a, lo, hi, seed):                                # the terminal's echo, also wrapped
    q = np.random.default_rng(seed); n = int(s*SR); h = band(q.standard_normal((n, 2))*np.exp(-np.arange(n)/n*6.5)[:, None], lo, hi); h[:int(.012*SR)] = 0; h /= np.sqrt((h**2).sum(0)); H = np.fft.rfft(h, N, 0); return x+a*np.fft.irfft(np.fft.rfft(x, axis=0)*H, N, 0)
# ---- one plastic flap slapping the next: every one is its own sound
d = np.arange(int(.045*SR))/SR; cell = {(q, c): (r.uniform(.88, 1.13), r.uniform(.8, 1.2)) for q in range(B.ROWS) for c in range(B.COLS)}
def click(q, c, v, land):
    k, dull = cell[q, c]; k *= r.uniform(.96, 1.04); n = r.standard_normal(len(d)); y = band(n, 1700*k, min(7800*k, 11000))*np.exp(-d*r.uniform(420, 700)*dull)*.8
    for f, a, z in ((2350, .30, 330), (3700, .16, 460), (1180, .34, 240)): y += a*np.sin(2*np.pi*f*k*r.uniform(.98, 1.02)*d+r.uniform(0, 6))*np.exp(-d*z)
    if land: y += .75*np.sin(2*np.pi*(330*k*d+1.4*np.exp(-d*160)))*np.exp(-d*95)+.35*np.sin(2*np.pi*760*k*d)*np.exp(-d*150); m = int(r.uniform(.006, .011)*SR); y[m:] += .28*y[:-m]          # the stop, and its small bounce
    return y*np.minimum(1, d/.0004)*np.minimum(1, (d[-1]-d)/.006)*v
lands = {(q, c, round(z, 5)) for z, q, c in B.LANDS}; order = sorted(B.LANDS); slot = {}; seen = {}
for z, q, c in order: g = seen.setdefault(q, []); g.append(z); slot[q, c, round(z, 5)] = len(g)-1 if len(g) < 2 or z-g[-2] < .5 else 0
for (q, c), fs in B.flaps.items():
    for a, b, x, y in fs:
        land = (q, c, round(b, 5)) in lands; big = 15.3 < b < 16.8; reset = b > 26.4; solo = 20.4 < b < 22.3; acc = 1.45 if slot.get((q, c, round(b, 5)), 1) % 8 in (0, 3, 6) else .85         # landings lean 3-3-2
        v = (.30 if land else .17)*(1.25 if big else .62) if big or reset else (1.15*r.uniform(.9, 1.08) if land else .16) if solo else (.72*acc if land else .20); put('big' if big or reset else 'flaps', click(q, c, v*r.uniform(.8, 1.15), land), b, .115, (c/21-.5)*.9)
thud = np.zeros(N); w = (t > 15.4) & (t < 16.8); thud[w] = np.interp(t[w], [15.4, 15.6, 16.3, 16.72, 16.8], [0, .7, 1, .6, 0]); BUS['big'] += wide(70, 420, .6)*(thud*(1+.35*noise(9, 28)))[:, None]*.045        # the whole cabinet shaking
BUS['flaps'] = hall(BUS['flaps'], 1.5, .17, 250, 5200, 1); BUS['big'] = hall(BUS['big'], 2.1, .30, 160, 4600, 2)
# ---- the empty terminal: air, a tired transformer, and somebody's suitcase a long way off
dim = 1-.55*(sm(16.6, 17.4)-sm(26.2, 26.95)); hz = lambda f: round(f*B.LEN)/B.LEN
BUS['room'] += (wide(45, 700, 1.7)*.0085+sum(a*np.sin(2*np.pi*hz(f)*t+p) for f, a, p in ((50, .0030, 0), (100, .0042, 1), (150, .0012, 2), (200, .0014, .5)))[:, None])*dim
def wheels(a, b, p0, p1, g):
    e = (np.clip((t-a)/(b-a), 0, 1)*np.pi); env = np.sin(e)**1.5; pan = np.interp(t, [a, b], [p0, p1]); y = noise(160, 1500, .8)*(.7+.3*noise(6, 22)); BUS['room'][:] += (y*env)[:, None]*np.stack([np.sqrt(.5-pan/2), np.sqrt(.5+pan/2)], 1)*g
    z = a
    while z < b: k = np.sin(np.pi*(z-a)/(b-a))**1.5; [put('room', band(r.standard_normal(2400), 300, 1900)*np.exp(-np.arange(2400)/SR*130), z+o, g*3.2*k*r.uniform(.6, 1.1), np.interp(z, [a, b], [p0, p1])) for o in (0, .055)]; z += r.uniform(.29, .33)
wheels(.3, 7.5, -.8, .1, .0055); wheels(9.2, 15.5, .7, -.2, .0045); wheels(17.3, 20.6, .2, .8, .0020); BUS['room'] = hall(BUS['room'], 1.8, .25, 150, 2600, 3)
# ---- the chime: two soft notes, G then D
def bell(m, s): x = np.arange(int(s*SR))/SR; f = 440*2**((m-69)/12); return sum(a*np.sin(2*np.pi*f*k*x)*np.exp(-x*z) for k, a, z in ((1, 1, 2.6), (2, .22, 4.5), (3.01, .10, 8), (4.2, .05, 14)))*np.minimum(1, x/.006)*np.minimum(1, (s-x)/.1)
for at, g in ((3.98, 1.), (7.78, 1.), (11.58, 1.), (17.10, .42), (23.62, .45)): put('chime', bell(79, 1.8), at, .050*g, -.1); put('chime', bell(74, 2.2), at+.27, .050*g, .1)
BUS['chime'] = hall(BUS['chime'], 2.4, .55, 250, 3200, 4)
# ---- one warm chord, G with an added A, opening as the light does
ENV = np.interp(t, [20.8, 22.2, 23.4, 24.2, 25.4, 26.9], [0, .45, 1, .92, .5, 0])**1.3
for m, a in ((43, .9), (50, .75), (55, .6), (59, .62), (62, .50), (69, .26), (74, .14)):
    f = 440*2**((m-69)/12)
    for c, p in ((-.0016, -.6), (.0004, 0), (.0017, .6)): y = sum(np.sin(2*np.pi*f*(1+c)*k*t+r.uniform(0, 6))/k**(2.6-1.0*ENV) for k in range(1, 7)); BUS['chord'] += (y*ENV*(1+.05*np.sin(2*np.pi*.23*t+m)))[:, None]*np.array([np.sqrt(.5-p/2), np.sqrt(.5+p/2)])*a*.0135
BUS['chord'] = hall(BUS['chord'], 2.4, .45, 90, 3000, 5)
if __name__ == '__main__':
    for k, v in BUS.items(): print(k, 'rms dB', [round(20*np.log10(np.sqrt((v[int(a*SR):int(b*SR)]**2).mean())+1e-9), 1) for a, b in ((.3, 2.5), (2.7, 3.5), (6.7, 7.1), (10.4, 11.1), (15.7, 16.6), (17.05, 17.3), (20.6, 22.2), (22.6, 24), (26.7, 27))])
    x = sum(BUS.values()); x = np.fft.irfft(np.fft.rfft(x, axis=0)*(np.fft.rfftfreq(N, 1/SR) > 30)[:, None], N, 0); g = 4.
    def loud(y): wavfile.write('out/mix.wav', SR, y.astype('f4')); s = subprocess.run('ffmpeg -hide_banner -i out/mix.wav -af ebur128=peak=true -f null -', shell=True, capture_output=True, text=True).stderr.split('Summary')[1]; return float(re.search(r'I:\s+(-?[\d.]+)', s)[1]), float(re.search(r'Peak:\s+(-?[\d.]+)', s)[1])
    for _ in range(8):                                          # look-ahead ceiling, then level
        y = x*g; e = np.abs(y).max(1); e = np.maximum.reduce([np.roll(e, k) for k in range(-144, 145, 8)]); G = np.minimum(1, db(-2.6)/np.maximum(e, 1e-9)); G = np.fft.irfft(np.fft.rfft(G)*np.exp(-.5*(np.fft.rfftfreq(N, 1/SR)/90)**2), N); y = np.clip(y*G[:, None], -db(-2.), db(-2.)); l, p = loud(y); g *= db(-14-l)
    print('LUFS', l, 'true peak', p, 'most limiting dB', round(20*np.log10(G.min()), 1)); R = lambda a, b: round(20*np.log10(np.sqrt((y[int(a*SR):int(b*SR)]**2).mean())), 1); print('level: opening', R(.3, 2.5), 'flips', R(2.7, 3.5), R(6.7, 7.1), R(10.4, 11.1), 'big', R(15.7, 16.6), 'after', R(17.5, 17.9), 'chord', R(22.8, 24))
    s = np.r_[y[-2400:], y[:2400]]; assert np.abs(y[0]-y[-1]).max() <= np.abs(np.diff(s, axis=0)).max()+1e-9; assert abs(l+14) < .5 and p <= -1
    assert R(15.7, 16.6) >= max(R(2.7, 3.5), R(6.7, 7.1), R(10.4, 11.1), R(22.8, 24)), 'the big flip must be the loudest'
