"""stills.py scale out_prefix [no]  -> the three approval stills"""
import sys, os, numpy as np, comp as C, look as L, clock as T
from PIL import Image
from scipy.ndimage import zoom
sc, out = sys.argv[1], sys.argv[2]
def g(n):
    f = f'out/s{sc}/{n}.exr'; 
    if not os.path.exists(f): return None
    x = L.read(f); k = C.SC.W/x.shape[1]; return x if k == 1 else np.stack([np.clip(zoom(x[..., i], k, order=1, grid_mode=True, mode='nearest'), 0, None) for i in range(3)], -1)
for t, a, b, l in ((1.0, 'sky', 'sun1.0', 'lampR'), (5.5, 'sky', 'sun5.5', 'lampR'), (9.8, 'skyR', 'sun1.0', 'lampR')):
    a, b, l = g(a), g(b), g(l)
    if a is None: a = g('sky')
    if b is None or (t > 9 and l is None): continue
    x = C.base(t, a, b, l if T.lamp(t) else None); p = f'out/steam/{round(t*24):04d}.npz'
    if os.path.exists(p): x = C.steam(x, t, np.load(p)['m'])
    y = C.finish(x, t, round(t*24)); y = C.words(y, t) if len(sys.argv) < 4 else y; Image.fromarray(C.out8(y)).save(f'{out}_{t}.png'); print(t, y.mean())
