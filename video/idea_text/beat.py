"""The film's clock in seconds, shared by picture and sound. The words and typing times live in ui/index.html."""
import json, re, os, math, numpy as np
FPS, LEN = 30, 24; CUTS = [(0, '2022'), (3.4, '2023'), (5.6, '2024'), (9.2, '2025'), (12.6, '2026'), (14.8, 'tonight')]
BUZZ = [(.10, 1.), (3.4, 1.), (5.6, 1.), (9.2, 1.), (12.6, 1.), (21.4, .45)]          # start, strength; the last one is gentle
PULSE = lambda g: [(0, .24), (.36, .60)] if g == 1 else [(0, .30)]
state = lambda t: [s for a, s in CUTS if a <= t+1e-6][-1]
_h = open(os.path.dirname(os.path.abspath(__file__))+'/ui/index.html').read()
KEYS = [float(x) for x in re.findall(r"\[(\d+\.\d+),'[^']*','.'\]", _h)]+json.loads(re.search(r'const at=(\[.*?\])', _h)[1]); SEND = 19.
assert len(KEYS) == 6+23
# where the phone rests in each year, mm; each buzz walks it from the first place to the second
REST = {'2022': ((0, 0, 0), (.9, -.3, .10)), '2023': ((-.6, .2, -.1), (.8, .5, .12)), '2024': ((.9, 0, .1), (-.9, -.4, -.12)), '2025': ((-.8, .3, 0), (1.1, 0, .14)), '2026': ((.6, -.2, .1), (-.7, .3, -.08)), 'tonight': ((0, 0, 0), (.4, .1, .05))}
def shake(t):                                                   # how hard it is buzzing now, 0-1
    return max([g*min(1, (t-b-a)/.03+.3)*min(1, (b+z-t)/.03+.2) for b, g in BUZZ for a, z in PULSE(g) if b+a <= t < b+z] or [0.])
def rest(t):                                                    # mm right, mm up, degrees
    a, b = map(np.array, REST[state(t)]); B, g = [(x, g) for x, g in BUZZ if (x > 14.8) == (t >= 14.8) and state(x) == state(t)][0]; L = sum(z-a_ for a_, z in PULSE(g)); return a+(b-a)*sum(np.clip(t-B-a_, 0, z-a_) for a_, z in PULSE(g))/L
def jitter(t, seed=0): r = np.random.default_rng([int(round(t*240)), seed]); return shake(t)*r.uniform(-1, 1, 3)*(.32, .16, .10)
