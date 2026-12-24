"""film.py layers_dir out_dir [first last [step]] -> one JPEG per frame, finished ones are kept. film.py ui -> phone screens"""
import sys, os, subprocess, numpy as np, consts as C, beat as T, comp as P
from scipy.ndimage import map_coordinates
UID = 'out/uif'; name = lambda f: f'{UID}/{f/30:.4f}.png'
X, Y = P._X, P._Y
def seg(p, a, b): d = b-a; u = np.clip(((X-a[0])*d[0]+(Y-a[1])*d[1])/(d@d), 0, 1); return np.hypot(X-a[0]-u*d[0], Y-a[1]-u*d[1])
fall = lambda d, a, b: (lambda u: u*u*(3-2*u))(np.clip((b-d)/(b-a), 0, 1))
def masks(state):
    q = np.array([C.px(C.on_phone(a*C.PW/2, b*C.PL/2)) for a, b in ((-1, 1), (1, 1), (1, -1), (-1, -1))]); inside = np.min([((b[0]-a[0])*(Y-a[1])-(b[1]-a[1])*(X-a[0]))/np.hypot(*(b-a)) for a, b in zip(q, np.roll(q, -1, 0))], 0); d = np.where(inside > 0, 0, np.min([seg(None, a, b) for a, b in zip(q, np.roll(q, -1, 0))], 0))
    pen = {'2022': (-.012, .128, .0046, 62), '2023': (-.018, .132, .0046, 80), '2026': (-.010, .118, .0046, 74), 'tonight': (-.002, .148, .0106, 48)}.get(state); m = fall(d, 26, 130)[..., None]
    if not pen: return m, None
    x, y, z, a = pen; e = np.array([np.cos(np.radians(a)), np.sin(np.radians(a)), 0]); return m, (fall(seg(None, C.px(np.array([x, y, z])-e*.049), C.px(np.array([x, y, z])+e*.061)), 34, 60)[..., None]*(1-m), C.px((x, y, z)))
class Year:
    def __init__(s, state, d):
        s.state, s.mask = state, masks(state); s.lay = {n: P.layer(f'{d}/{state}_{n}.exr')*k*(P.bb(c) if c else 1) for n, (k, c) in P.MIX[state].items()}; s.glow = P.layer(f'{d}/{state}_screen.exr'); s.ui = {}
    def light(s, f):
        t = f/T.FPS; g = open(name(f), 'rb').read(); k = hash(g)
        # lights out at the end: the lamp, then the last grey of the window
        lamp = 1-np.clip((t-23.55)/.10, 0, 1); rest = 1-np.clip((t-23.66)/.26, 0, 1)
        if s.ui.get('k') != (k, lamp, rest): s.ui = dict(k=(k, lamp, rest), x=P.add_screen(sum(l*(lamp if n == 'lamp' else rest) for n, l in s.lay.items()), s.glow, s.state, name(f)))
        x = s.ui['x']; sh = T.shake(t)
        def moved(tt):
            if tt < 0: tt = 0
            dx, dy, a = (T.rest(tt)+T.jitter(tt)) if T.state(tt) == s.state else T.rest(t); a = np.radians(a); U, V = X-C.W/2, Y-(1130+38); m = s.mask[0]; D = np.stack([dy*-7.6+a*U, dx*9.6-a*V], -1)*m
            if s.mask[1] is not None:
                j = T.jitter(tt, 5); pm, c = s.mask[1]; D = D+np.stack([j[1]*6+j[2]*.10*(X-c[0]), j[0]*4-j[2]*.10*(Y-c[1])], -1)*pm
            return D
        if not np.any(np.abs(T.rest(t)) > 1e-9) and sh == 0: return x
        ds = [moved(t+k/240) for k in (0, 1.3, 2.6)] if sh else [moved(t)]
        return sum(np.stack([map_coordinates(x[..., i], [Y-D[..., 0], X-D[..., 1]], order=1, mode='nearest') for i in range(3)], -1) for D in ds)/len(ds)
def hand(t): return (sum(a*np.sin(2*np.pi*f*t+p) for a, f, p in ((2.6, .11, .3), (1.5, .27, 2.), (.6, .63, 4.4), (.22, 1.7, 1.))), sum(a*np.sin(2*np.pi*f*t+p) for a, f, p in ((3.2, .09, 1.2), (1.4, .31, .4), (.6, .71, 3.), (.22, 1.9, 5.))))
def zoom(t): u = t/T.LEN; return 1.004+.056*u*u*(3-2*u)*.5+.056*u*.5
if __name__ == '__main__':
    if sys.argv[1] == 'ui':
        os.makedirs(UID, exist_ok=True); fs = [f for f in range(T.LEN*T.FPS) if not os.path.exists(name(f))]; ps = [subprocess.Popen(['node', 'ui/shot.js', UID, *[f'{f/30:.4f}' for f in fs[k::3]]], stdout=subprocess.DEVNULL) for k in range(3) if fs[k::3]]; sys.exit(max([p.wait() for p in ps] or [0]))
    d, out, *q = sys.argv[1:]; a, b, st = [*map(int, q), *[0, 720, 1][len(q):]]; os.makedirs(out, exist_ok=True); yr = None
    for f in range(a, b, st):
        o = f'{out}/{f:04d}.png'
        if os.path.exists(o): continue
        s = T.state(f/30); yr = yr if yr and yr.state == s else Year(s, d); dx, dy = hand(f/30); P.save(P.finish(yr.light(f), f, zoom(f/30), dx, dy), o+'.tmp.png'); os.replace(o+'.tmp.png', o)
