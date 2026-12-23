"""film.py scale outdir [first last]  -> words/%04d.png and plain/%04d.png. Skips finished frames."""
import sys, os, numpy as np, comp as C, look as L, clock as T, scene_const as SC
from functools import lru_cache
from scipy.ndimage import zoom, median_filter, gaussian_filter as G
from PIL import Image
from passes_box import BOX
sc, out = sys.argv[1], sys.argv[2]; a, b = (int(sys.argv[3]), int(sys.argv[4])) if len(sys.argv) > 4 else (0, T.N)
def fit(x, w, h): return x if x.shape[:2] == (h, w) else np.clip(np.stack([zoom(x[..., i], (h/x.shape[0], w/x.shape[1]), order=1, grid_mode=True, mode='nearest') for i in range(3)], -1), 0, None)
@lru_cache(12)
def full(n): return fit(L.read(f'out/p{sc}/{n}.exr'), SC.W, SC.H).astype('f4')
@lru_cache(12)
def crop(n, box): x0, y0, x1, y1 = BOX[box]; return fit(L.read(f'out/p{sc}/{n}.exr'), x1-x0, y1-y0).astype('f4')
@lru_cache(8)
def feather(box, e=14): x0, y0, x1, y1 = BOX[box]; r = lambda n: np.clip(np.minimum(np.arange(n), n-1-np.arange(n))/e, 0, 1); return (r(x1-x0)[None]*r(y1-y0)[:, None])[..., None].astype('f4')
def patch(x, c, box): x0, y0, x1, y1 = BOX[box]; m = feather(box); s = np.s_[y0:y1, x0:x1]; x = x.copy(); x[s] = x[s]*(1-m)+c*m; return x
@lru_cache(4)
def bounce(i, off):                                             # sunlight that has hit something else first
    if off: return np.clip(crop(f'sun{i:03d}_off', 'switch')-crop(f'dir{i:03d}_off', 'switch'), 0, None)
    return np.clip(full(f'sun{i:03d}')-full(f'dir{i:03d}'), 0, None)
def light(f):
    t = f/T.FPS; on = T.switch(t) > .5; sky = full('sky'); w = C.light_mix(t, None, None, None); x = sky if on else patch(sky, crop('sky_off', 'switch'), 'switch'); x = x*w[0].astype('f4')
    if max(w[1]) > 1e-4:
        i, k = T.bracket(T.KEYS, t); K = [T.KEYS[j] for j in T.BOUNCE]; j, q = T.bracket(K, t); s = full(f'dir{i:03d}')*(1-k)+full(f'dir{i+1:03d}')*k+bounce(T.BOUNCE[j], 0)*(1-q)+bounce(T.BOUNCE[j+1], 0)*q
        if not on:
            p = [crop(f'dir{z:03d}_off', 'switch') for z in (i, i+1)]; r = [bounce(T.BOUNCE[z], 1) for z in (j, j+1)]
            s = patch(s, p[0]*(1-k)+p[1]*k+r[0]*(1-q)+r[1]*q, 'switch')
        if t > 6:                                               # grazing sun breaks into dots on the rim of the base; melt them
            z = np.s_[1298:1354, 236:300]; c = s[z]; e = np.minimum(1, 4*np.outer(np.hanning(56), np.hanning(64)))[..., None]*T.sm(6., 6.2, t); s = s.copy(); s[z] = (c*(1-e)+G(median_filter(c, (9, 9, 1)), (2.5, 2.5, 0))*e).astype('f4')
        x = x+s*w[1].astype('f4')
    if max(w[2]) > 1e-4:
        l = full('lamp'); l = l if on else patch(l, crop('lamp_off', 'switch'), 'switch')
        if f in T.SHAKY: l = patch(patch(l, crop(f'mug{f:03d}', 'mug'), 'mug'), crop(f'lid{f:03d}', 'lid'), 'lid')
        x = x+l*w[2].astype('f4')
    return x
if __name__ == '__main__':
    for d in ('words', 'plain'): os.makedirs(f'{out}/{d}', exist_ok=True)
    for f in range(a, b):
        if os.path.exists(f'{out}/words/{f:04d}.png'): continue
        t = f/T.FPS; y = C.finish(C.steam(light(f), t, np.load(f'out/steam/{f:04d}.npz')['m']), t, f)
        for d, z in (('plain', y), ('words', C.words(y, t))): p = f'{out}/{d}/{f:04d}'; Image.fromarray(C.out8(z, f)).save(p+'.tmp.png', compress_level=1); os.replace(p+'.tmp.png', p+'.png')
