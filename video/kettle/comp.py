"""Puts light, steam, lens, grain and words together. frame(t, words) -> 1080x1920 picture."""
import numpy as np, math, os
from scipy.ndimage import gaussian_filter as G, zoom, map_coordinates
from PIL import Image, ImageDraw, ImageFont
import clock as T, look as L, scene_const as SC
sm = T.sm; V = L.view(); W, H = 1080, 1920
WORDS = [(0., 4., ["What\u2019s the idea", "you\u2019ve had more", "than three times?"]), (4.2, 7.8, ["Not your", "best one."]), (8.2, 11.8, ["The one that", "keeps coming back."])]
FS, LH, TOP = 112, 122, 300
EXP = 23.; SUN, LAMP = .46, .27; SIG = 4.6                       # exposure; sun and lamp against the sky
def light_mix(t, sky, sun, lamp):
    a, e, k, K = T.sun(t); s, c = T.sky(t), L.bb(K)/L.bb(5000); c = c/c[1]; lc = L.bb(2900)/L.bb(3600); lc = lc/lc[1]
    return s, k*SUN*c, T.lamp(t)*LAMP*lc
def base(t, sky, sun, lamp): a, b, c = light_mix(t, sky, sun, lamp); return (sky*a+sun*b+(lamp*c if lamp is not None else 0)).astype('f4')
def steam(x, t, m):
    a, b, c = light_mix(t, None, None, None); m = np.stack([zoom(q.astype('f4'), 2, order=1, grid_mode=True, mode='nearest') for q in m]); m = np.stack([G(q, .8) for q in m]); e = 1e-3; m[1] = .35*m[1]+.65*m[0]*G(m[1], 22)/(G(m[0], 22)+e); tr = np.exp(-m[0]*SIG)[..., None]
    return x*tr+(1-tr)*a*.030+m[1][..., None]*SIG*b*1.5+m[2][..., None]*SIG*c*.75
def drift(t):                                                   # someone holding their breath: whole cycles only, so it loops
    w = 2*np.pi*t/12; return 5.2*np.sin(w+.4)+2.6*np.sin(3*w+2)+1.1*np.sin(7*w+.9)+.5*np.sin(17*w), 4.4*np.sin(2*w+1.1)+2.1*np.sin(5*w+.3)+.9*np.sin(9*w+4)+.45*np.sin(19*w+1), .0007*np.sin(2*w+2.2)+.0004*np.sin(5*w)
def lens(x, t):
    dx, dy, r = drift(t); oy, ox = (x.shape[0]-H)/2, (x.shape[1]-W)/2; Y, X = np.mgrid[0:H, 0:W].astype('f4'); u, v = X-W/2, Y-H/2; q = (u*u+v*v)/(W*W/4+H*H/4)
    return np.stack([map_coordinates(x[..., i], [v*(1+k*q)-u*r+H/2+oy+dy, u*(1+k*q)+v*r+W/2+ox+dx], order=1, mode='nearest') for i, k in enumerate((.0005, 0, -.0004))], -1)*(1-.20*q**1.3)[..., None]
def finish(x, t, seed):
    x = lens(x*EXP, t); x = .9*G(x, (.42, .42, 0))+.1*G(x, (1.6, 1.6, 0)); y = L.tone(x, V); r = np.random.default_rng(seed); l = y.mean(-1, keepdims=True); n = G(r.standard_normal((H, W, 1)).astype('f4'), (.62, .62, 0))*1.5; c = G(r.standard_normal((H, W, 3)).astype('f4'), (.9, .9, 0))*2.2
    return y+(n*.0095+c*.0030)*(.45+1.1*np.sqrt(np.clip(l*(1-l), 0, 1)))
def words(y, t):
    for a, b, ls in WORDS:
        k = float((1. if a == 0 else sm(a, a+.25, t+1/24))*(1-sm(b-.25, b, t)))
        if not a-1e-6 <= t < b or k <= 0: continue
        f = ImageFont.truetype(os.path.dirname(os.path.abspath(__file__))+'/fonts/EBGaramond-SemiBold.ttf', FS); im = Image.new('L', (W, H)); d = ImageDraw.Draw(im); cx = 525
        for i, s in enumerate(ls): d.text((cx, TOP+i*LH), s, font=f, fill=255, anchor='mt' if False else 'ma')
        bb = im.getbbox(); assert bb[0] >= 90 and bb[2] <= W-120 and bb[1] >= 260 and bb[3] <= H-420, bb
        m = np.asarray(im, 'f4')/255; sh = np.clip(G(m, 24)*1.35+G(np.roll(m, 3, 0), 5)*.55, 0, .85)*.84; y = y*(1-k*sh[..., None]); y = y*(1-k*m[..., None])+np.array([1., .955, .875])*k*m[..., None]*.985
    return y
def out8(y, seed=0): return (np.clip(y+(np.random.default_rng(seed+9).random(y.shape)-.5)/255, 0, 1)*255+.5).astype('u1')
