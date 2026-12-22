"""What happens when. Everything is a function of t in seconds and repeats every 12."""
import numpy as np
FPS, N, DUR = 24, 288, 12.
sm = lambda a, b, x: (lambda t: t*t*(3-2*t))(np.clip((x-a)/(b-a), 0, 1))
BOILS = [(-1.30, 2.2, .85), (4.0, 6.2, 1.), (8.0, 10.2, 1.3)]           # switch down, click off, violence
def boil(t):                                                    # steam leaving the spout; t in -1.5 .. 12
    v = 0.
    for a, b, k in BOILS: v += k*sm(a+.12, a+1.05, t)*(1-.94*sm(b-.02, b+.30, t))*(1-sm(b+.3, b+1.0, t))
    return v
def switch(t):                                                  # 1 = down (on)
    t = (t+1.5) % DUR-1.5; return float(sum(sm(a, a+.10, t)*(1-(t >= b-1e-6)) for a, b, _ in BOILS))
# sun: azimuth from the left of the window, elevation, strength, colour temperature
K = np.array([[-1.45, 70, 26, 0, 3200], [-1.0, 68, 29, .10, 3600], [0, 64, 35, .85, 4700], [2.2, 60, 37, 1, 5000], [2.9, 53, 34, 1., 4800], [3.6, 42, 24, .80, 4300], [4.2, 37, 17, .50, 3700], [6.2, 34, 14.2, .40, 3350], [6.9, 31, 10, .15, 2800], [7.3, 29, 7, 0, 2100], [10.55, 70, 26, 0, 3200]])
def sun(t): t = (t+1.45) % DUR-1.45; return [float(np.interp(t, K[:, 0], K[:, i])) for i in range(1, 5)]
# sky strength and tint, lamp
Q = np.array([[-1.5, .012, .30, .46, 1.], [-.9, .20, .62, .78, 1.12], [0, .80, .93, .98, 1.06], [2.2, 1, 1, 1, 1], [3.6, .75, 1, .93, .86], [4.2, .50, 1.04, .94, .86], [6.2, .38, 1.06, .92, .84], [6.9, .17, .82, .72, .92], [7.5, .040, .42, .58, 1.05], [8.2, .016, .30, .50, 1.], [10.5, .012, .30, .46, 1.]])
def sky(t): t = (t+1.5) % DUR-1.5; return np.interp(t, Q[:, 0], Q[:, 1])*np.array([np.interp(t, Q[:, 0], Q[:, i]) for i in (2, 3, 4)])
def lamp(t): return float(sm(7.25, 7.40, t)*(1-sm(10.75, 10.95, t)))

# ---- the third boil shakes things. Lid: lift, tilts. Mug: x, y, turn, rock. Both end where they began.
_r = np.random.default_rng(4); _F = [(_r.uniform(5.5, 11.5, 4), _r.random(4)*6.28) for _ in range(7)]
def _j(k, t): f, p = _F[k]; return float(np.sin(2*np.pi*f*t+p).sum()/2)
def shake(t): return float(sm(8.45, 9.5, t)*(1-sm(10.08, 10.21, t)))
def lid(t): a = shake(t); return (a*.0011*max(0, .55+.7*_j(0, t)), a*.013*_j(1, t), a*.013*_j(2, t))
def cup(t):
    a = shake(t); w = np.sin(np.pi*sm(8.9, 10.2, t))
    return (a*.00035*_j(3, t)+.0026*w, a*.0003*_j(4, t)-.0012*w, a*.008*_j(5, t)+.05*w, a*.0085*_j(6, t))
SHAKY = [f for f in range(N) if shake(f/FPS) > .004]
# ---- sun positions worth rendering: close enough together that a blend of two neighbours hides the step
def _tip(t): a, e = np.radians(sun(t)[:2]); return .24/np.tan(e)*np.array([np.sin(a), -np.cos(a)])
def sunkeys(step=.0045):
    out = [-26/FPS]
    for f in range(-25, 177):
        t = f/FPS; q = max(np.linalg.norm(_tip(t)-_tip(out[-1])), 1e-9)
        if q > step: out.append(t)
    return out+[176/FPS]
def bracket(keys, t):                                           # neighbours of t and the blend between them
    t = (t+1.45) % DUR-1.45; t = min(max(t, keys[0]), keys[-1]); i = min(np.searchsorted(keys, t, 'right')-1, len(keys)-2); return i, (t-keys[i])/(keys[i+1]-keys[i])
KEYS = sunkeys(); BOUNCE = sorted({int(np.argmin(np.abs(np.array(KEYS)-t))) for t in (-1.08, -.6, 0, 1.1, 2.2, 2.55, 2.85, 3.1, 3.35, 3.6, 3.9, 4.2, 5.2, 6.2, 6.6, 7.33)})

# ---- which of those are also needed with the switch up: exactly those a frame will ask for
OFF, OFFB = set(), set()
for _f in range(N):
    if switch(_f/FPS) <= .5 and sun(_f/FPS)[2] > 0:
        _i = int(bracket(KEYS, _f/FPS)[0]); _b = int(bracket([KEYS[j] for j in BOUNCE], _f/FPS)[0]); OFFB |= {BOUNCE[_b], BOUNCE[_b+1]}; OFF |= {_i, _i+1}
OFF = sorted(OFF | OFFB); OFFB = sorted(OFFB)
