"""Wear maps made in code: assets/steel.png, assets/counter.png, assets/glass.png (R, G, B are separate masks)."""
import numpy as np
from scipy.ndimage import gaussian_filter as G, map_coordinates
from PIL import Image, ImageDraw
r = np.random.default_rng(11)
def noise(h, w, s, wrap=True):
    x = G(r.standard_normal((h, w)).astype('f4'), s, mode='wrap' if wrap else 'reflect'); return (x-x.mean())/x.std()
def fbm(h, w, s, o=5): return sum(noise(h, w, s/2**i)/1.7**i for i in range(o))/2
sm = lambda a, b, x: (lambda t: t*t*(3-2*t))(np.clip((x-a)/(b-a), 0, 1))
def save(n, *c): Image.fromarray((np.clip(np.stack(c, -1), 0, 1)*255).astype('u1')).save(f'assets/{n}.png')
def lines(h, w, n, L, wd, ang=None, curve=.15):
    k = 2; im = Image.new('L', (w*k//2, h*k//2)); d = ImageDraw.Draw(im); k = k/2
    for _ in range(n):
        x, y = r.random()*w*k, r.random()*h*k; a = r.random()*np.pi if ang is None else r.normal(*ang); l = r.exponential(L); c = r.normal(0, curve); p = []
        for t in np.linspace(0, 1, 14): p.append((x, y)); x += np.cos(a+c*t)*l/14; y += np.sin(a+c*t)*l/14
        d.line(p, fill=int(60+195*r.random()**2), width=int(r.choice(wd)))
    return np.asarray(im, 'f4')/255
def finger(px, smear):                               # one fingertip, px pixels tall
    n = int(px); y, x = np.mgrid[-1:1:n*1j, -1:1:n*1j].astype('f4'); w = noise(n, n, n/7, False)*.09; cx, cy = r.normal(0, .15), r.normal(.1, .15)
    d = np.hypot((x-cx)*1.35, (y-cy)*(.75+.3*(y < cy)))+w; ridge = .5+.5*np.sin(d*px*.5/2.1*2*np.pi*.5)
    body = sm(1, .62, np.hypot(x/.72, y/.97)+.12*noise(n, n, n/9, False)); patch = sm(-1.3, .6, noise(n, n, n/8, False))
    f = body*patch*(.35+.65*ridge); return G(f, (smear, smear*.2)) if smear else f
def stamp(M, f, cx, cy, a, amp):
    n = f.shape[0]; R = int(n*.75); Y, X = np.mgrid[-R:R, -R:R]; c, s = np.cos(a), np.sin(a); v = map_coordinates(f, [(-s*X+c*Y)+n/2, (c*X+s*Y)+n/2], order=1)
    np.maximum.at(M, ((np.arange(-R, R)+int(cy)).clip(0, M.shape[0]-1)[:, None], ((np.arange(-R, R)+int(cx)) % M.shape[1])[None]), v*amp)

# ---- steel: u = angle (0 = spout, .5 = handle), v = height 0-1 over .20 m; 8700 px per metre round, 10000 up
H, W = 2048, 4096; P = np.zeros((H, W), 'f4')
def V(z): return (1-z)*H
for g in range(15):                                  # clusters: a hand leaves two to four prints
    u, z, a = r.random(), r.uniform(.2, .95), r.normal(.2, .7)
    if g < 5: u = r.uniform(.68, .92)                # the side the camera sees
    for k in range(r.integers(1, 5)): stamp(P, finger(r.uniform(150, 200), r.choice([0, 0, 3, 14])), (u+k*.042*np.cos(a)+r.normal(0, .004))*W, V(z+k*.07*np.sin(a)+r.normal(0, .02)), a+r.normal(0, .25), r.uniform(.3, .95))
b = np.s_[int(.12*H):int(.40*H), int(.75*W):int(.87*W)]; h, w = P[b].shape; e = np.minimum.outer(np.hanning(h), np.ones(w))*np.hanning(w); e = np.minimum(1, e*4); P[b] = P[b]*(1-e)+G(P[b], (34, 22))*.7*e   # three prints here added up to something like a logo
smear = sm(.3, 2.2, fbm(H, W, 170))*.5; wipe = G(r.standard_normal((H, W)), (5, 160), mode='wrap'); wipe = sm(.2, 2.5, wipe/wipe.std())*.09
y, x = np.mgrid[0:H, 0:W].astype('f4'); u = ((x/W+.5) % 1)-.5; z = 1-y/H
lime = np.zeros((H, W), 'f4')
for _ in range(7):                                   # dried runs under the lip, each with a brighter end
    c, l, w = r.normal(0, .028), r.uniform(.05, .42), r.uniform(.0014, .004); wob = .0035*np.sin(z*r.uniform(20, 60)+r.random()*6); d = np.abs(u-c-wob)/w; on = sm(.99-l-.01, .99-l+.01, z)
    lime = np.maximum(lime, on*(np.exp(-(d-1)**2*5)*.8+.25*np.exp(-d**2))*(.35+.65*sm(.3, 0, z-(.99-l)))*(.45+.55*sm(-1.5, 1.2, noise(H, W, 40))))
for _ in range(70):                                 # dried splashes, ring shaped
    c, q, R = r.random()-.5 if r.random() < .55 else r.normal(0, .1), r.beta(2, 1.5), r.exponential(3.5)+3; X, Y = int((c % 1)*W), int(V(q)); k = int(R*2.5); a, b = np.mgrid[-k:k, -k:k]; d = np.hypot(b, a*r.uniform(.8, 1.1))/R; s = np.exp(-(d-1)**2*9)*.7+.15*(d < 1)
    lime[(np.arange(-k, k)+Y).clip(0, H-1)[:, None], ((np.arange(-k, k)+X) % W)[None]] = np.maximum(lime[(np.arange(-k, k)+Y).clip(0, H-1)[:, None], ((np.arange(-k, k)+X) % W)[None]], s*r.uniform(.1, .5))
lime = np.maximum(lime, .5*np.exp(-(u/.07)**2)*sm(.86, 1, z)*sm(-.4, 1.4, fbm(H, W, 26)))
br = G(r.standard_normal((H, W)), (.7, 90), mode='wrap'); br = .5+.16*br/br.std(); scr = lines(H, W, 520, 190, [1, 1, 1, 2]); save('steel', np.maximum(P, np.maximum(smear, wipe)), lime, br+.0*scr); save('steel2', scr, fbm(H, W, 420)*.2+.5, np.maximum(P, 0))

# ---- worktop: 4096 px over 1.2 m, x -.6..+.6, y +.5..-.7 (row 0 is the wall)
N = 4096; m = N/1.2; X, Y = np.meshgrid((np.arange(N)/m-.6).astype('f4'), (.5-np.arange(N)/m).astype('f4')); dark = np.zeros((N, N), 'f4')
def ring(cx, cy, R, amp, gap, seed):
    a = np.arctan2(Y-cy, X-cx); q = np.random.default_rng(seed); w = sum(q.normal(0, 1/k)*np.sin(k*a+q.random()*6) for k in range(1, 9)); d = np.hypot(X-cx, Y-cy)-R-.0005*w
    b = sm(-gap, 1.2, w+.7*nz); return amp*(np.exp(-(d/.0009)**2)*1+.45*np.exp(-(d/.0028)**2)+.10*(d < 0))*b
nz = noise(N, N, 20)
dark = np.maximum.reduce([ring(.055, -.150, .0315, 1., 1.2, 1), ring(.078, -.139, .0315, .45, .1, 5), ring(-.27, -.33, .036, .3, .2, 7)])
for _ in range(26):                                  # drips by the ring
    cx, cy, R = r.normal(.085, .05), r.normal(-.165, .03), r.exponential(.0011)+.0007; s = np.s_[int((.5-cy-.012)*m):int((.5-cy+.012)*m), int((cx+.6-.012)*m):int((cx+.6+.012)*m)]; d = np.hypot(X[s]-cx, Y[s]-cy)/R; dark[s] = np.maximum(dark[s], .7*np.exp(-(d-.9)**2*8)+.25*(d < 1))
wear = sm(-.2, 1.8, fbm(N, N, 260))*.7+.3*sm(.5, 2, fbm(N, N, 40)); water = np.zeros((N, N), 'f4')
for _ in range(9): water = np.maximum(water, ring(r.uniform(-.4, .4), r.uniform(-.5, .1), r.uniform(.02, .05), .5, r.uniform(-.6, .2), int(r.integers(1e6))))
cuts = np.maximum(lines(N, N, 420, 170, [1, 1, 2], curve=.05), .5*lines(N, N, 900, 60, [1], curve=.4)); save('counter', dark, np.maximum(wear*.8, water), cuts)
# ---- general grime, tiled
save('grime', fbm(1024, 1024, 60)*.2+.5, sm(.4, 2, fbm(1024, 1024, 25)), lines(1024, 1024, 160, 120, [1]))
