"""Puts the letters and the falling flaps into the rendered light, moves the lens, adds film. film.py layers outdir [first last [step]]; finished frames are kept."""
import sys, os, math, numpy as np, cv2, functools; HERE = os.path.dirname(os.path.abspath(__file__)); sys.path += [HERE, HERE+'/../kettle']
import board as B, hall as Hl, look as L; from PIL import Image, ImageDraw, ImageFont
cv2.setNumThreads(1); W, H = 1080, 1920; V = L.view('AgX - Medium High Contrast'); sm = lambda a, b, x: (lambda u: u*u*(3-2*u))(np.clip((x-a)/(b-a), 0, 1))
WHITE, YEL = np.array([.70, .665, .565], 'f4')/.75, np.array([.80, .515, .018], 'f4')/.75; GOLD = np.array([.67, .505, .004], 'f4')/.75; EXP = 4.6; WB = L.bb(3900)
X0, Y0, X1, Y1 = [round(v*B.S) for v in Hl.crop()]
# ---- letters: one picture per character on a whole cell, 1.6 pixels to a millimetre, a little worn
TP = 1600; GW, GH = round(B.FW*TP), round((B.FL+B.SLIT)*2*TP); _f = ImageFont.truetype(Hl.FONT, int(.0905*TP/.70)); _w = cv2.GaussianBlur(np.random.default_rng(5).standard_normal((900, 900)).astype('f4'), (0, 0), 2.2); _w /= _w.std()
@functools.lru_cache(4000)
def glyph(ch, q, c):
    if ch == ' ': return np.zeros((GH, GW), 'f4')
    X = GW*2; im = Image.new('L', (X, GH), 0); d = ImageDraw.Draw(im); b = _f.getbbox(ch, anchor='ls'); cap = _f.getbbox('H', anchor='ls'); w = b[2]-b[0]; d.text((X/2-w/2-b[0], GH/2-(cap[1]+cap[3])/2), ch, 255, _f, 'ls'); a = np.asarray(im, 'f4')/255; k = min(1., .052*TP/w); a = cv2.warpAffine(a, np.float32([[k, 0, GW/2-X/2*k], [0, 1, 0]]), (GW, GH), flags=cv2.INTER_LINEAR)
    if (q, c) == (6, 3): a = cv2.warpAffine(a, cv2.getRotationMatrix2D((GW/2, GH/2), -4.5, 1.), (GW, GH))      # the one crooked letter
    y, x = (hash((q*31+c*7, ord(ch))) % 640), (q*97+c*53+ord(ch)*11) % 780; wear = _w[y:y+GH, x:x+GW]; a = a*(.90+.07*np.clip(wear, -2, 1))*(1-.7*np.clip((wear-1.9)*2.5, 0, 1)); return cv2.GaussianBlur(a, (0, 0), 1.0).astype('f4')
def to(quad, x, y, w, h, half, flipv=False):                    # texture half -> picture; quad: hinge left, right, tip right, left
    s = GH/2; src = np.float32([(0, s), (GW, s), (GW, 0), (0, 0)]) if half == 'top' else np.float32([(0, s), (GW, s), (GW, GH), (0, GH)]); return cv2.getPerspectiveTransform(src, np.float32(quad)-np.float32([x, y]))
def cr(p): a, b = p[1]-p[0], p[3]-p[0]; return a[0]*b[1]-a[1]*b[0]      # < 0: we see the old letter's side
def corners(q, c, th): a, b, t0, t1, _ = Hl.flap(q, c, th); return B.px(np.array([a, b, t1, t0]))*B.S
def rect(q, c): p = B.px(np.array([(B.cell_x(c)+i*B.CW/2, 0, B.cell_z(q)+j*B.RH/2) for i, j in ((-1, 1), (1, 1), (1, -1), (-1, -1))]))*B.S; return p
M_ = 14
@functools.lru_cache(None)
def spot(q, c): p = rect(q, c); x0, y0 = np.floor(p.min(0)).astype(int)-M_; x1, y1 = np.ceil(p.max(0)).astype(int)+M_; m = np.zeros((y1-y0, x1-x0), 'f4'); cv2.fillConvexPoly(m, np.round((p-[x0, y0])*16).astype(np.int32), 1., cv2.LINE_AA, 4); return x0, y0, x1-x0, y1-y0, np.clip(m, 0, 1)
@functools.lru_cache(None)
def hole(q, c):                                                 # the cell's opening, soft-edged: only this changes when its flap falls
    x, y, w, h, _ = spot(q, c); a = corners(q, c, 0.); b = corners(q, c, math.pi); p = np.array([a[3], a[2], b[2], b[3]])-[x, y]; p = cv2.convexHull(np.float32(p))[:, 0]; m = np.zeros((h, w), 'f4'); cv2.fillConvexPoly(m, np.round(p*16).astype(np.int32), 1., cv2.LINE_AA, 4); return cv2.GaussianBlur(np.clip(m, 0, 1), (0, 0), 1.2)
def half_ink(q, c, ch, half, th):
    x, y, w, h, _ = spot(q, c); g = glyph(ch, q, c); g = g.copy(); s = GH//2
    if half == 'top': g[s:] = 0
    else: g[:s] = 0
    return cv2.warpPerspective(g, to(corners(q, c, th), x, y, w, h, half), (w, h), flags=cv2.INTER_LINEAR)
@functools.lru_cache(9000)
def ink(q, c, up, down): return np.clip(half_ink(q, c, up, 'top', 0.)+half_ink(q, c, down, 'bot', math.pi), 0, 1)
@functools.lru_cache(9000)
def falling(q, c, ch, deg):                                       # letter on the moving flap at angle k, and the flap's own outline
    th = math.radians(deg); x, y, w, h, _ = spot(q, c); quad = corners(q, c, th); m = np.zeros((h, w), 'f4'); cv2.fillConvexPoly(m, np.round((quad-[x, y])*16).astype(np.int32), 1., cv2.LINE_AA, 4)
    vis = (cr(quad) < 0); return (half_ink(q, c, ch[0], 'top', th) if vis else half_ink(q, c, ch[1], 'bot', th)), np.clip(m, 0, 1)
def fallen(p): return 178*np.clip(p/.84, 0, 1)**1.75            # slow to let go, quick to land, a moment's rest
# which letters are warm yellow: the status rows; for the one flight that takes three rows, its third
STAR = lambda t: 17. < t < 26.45
hue = lambda q, land: (q == 6) if STAR(land) and q in (4, 5, 6) else q % 2 == 1
# ---- light over time
LIGHT = dict(Hl.NIGHT, dawn=0.)
def power(t): dim = sm(16.55, 17.25, t)*(1-sm(26.35, 26.95, t)); w = dict(LIGHT); w['hall'] *= 1-.50*dim; w['window'] *= 1-.12*dim; w['lamp'] *= 1-.24*dim; return w
DAWN = .78
def sweep(t):                                                   # the patch of morning crossing the picture from the left
    a, b = sm(20.9, 23.3, t), sm(25.95, 26.93, t); e = a*(1-b)
    if e <= 0: return None
    y, x = np.mgrid[0:B.H, 0:B.W].astype('f4'); soft = 620*B.S; f = -soft+(B.CWID*B.S+1.6*soft)*e; return (DAWN*sm(0, soft, f-(x+.22*(y-B.H/2)))*(.35+.65*e)*(1.75-1.35*x/B.W))[..., None].astype('f4')
# ---- lens: time, zoom, canvas point held, film point it sits on
row = lambda q: B.px((0, 0, B.cell_z(q)))
KEY = [(0, .960, 3.6, 895), (1.9, .965, 3.4, 890), (3.3, 1.02, .5, 610), (4.2, 1.02, .6, 620), (5.3, 1.025, 2.5, 770), (7.4, 1.03, 2.6, 780), (9.0, 1.03, 4.5, 890), (11.2, 1.035, 4.6, 895), (12.9, 1.03, 6.5, 1040), (14.6, 1.03, 6.6, 1045), (16.5, .945, 4.6, 905), (17.6, .95, 4.6, 905), (19.6, 1.05, 5., 915), (20.8, 1.09, 5.1, 915), (23.6, 1.215, 5.2, 915), (24.15, 1.215, 5.2, 915), (25.3, 1.05, 5.6, 960), (26.4, .97, 3.9, 910), (27, .960, 3.6, 895)]
from scipy.interpolate import PchipInterpolator as PC
_k = np.array(KEY); _p = [PC(_k[:, 0], _k[:, i]) for i in (1, 2, 3)]; _t = np.arange(810)/30; _r = np.array([row(q)[1] for q in range(B.ROWS)])
def _soft(a, s=9): n = len(a); e = np.r_[a, a, a]; k = np.exp(-.5*(np.arange(-40, 41)/s)**2); return np.convolve(e, k/k.sum(), 'same')[n:2*n]
_z = _soft(_p[0](_t)); _q = _soft(np.interp(_p[1](_t), range(B.ROWS), _r)); _a = _soft(_p[2](_t))
hand = lambda t, s: sum(a*math.sin(2*math.pi*n*t/B.LEN+p+s) for a, n, p in ((3.0, 3, .3), (1.6, 7, 2.), (.8, 17, 4.4), (.35, 41, 1.), (.18, 97, 3.)))     # whole cycles, so the loop joins
def view(t):                                                    # canvas (rendered pixels) -> film, 2x3
    i = t*30; z = np.interp(i, range(810), _z); q = np.interp(i, range(810), _q); a = np.interp(i, range(810), _a); br = 1+.0022*math.sin(2*math.pi*5*t/B.LEN); z *= br; th = math.radians(.10*math.sin(2*math.pi*4*t/B.LEN+1)); k = z/B.S; c, s = math.cos(th)*k, math.sin(th)*k; x0 = B.px((0, 0, B.cell_z(4)))[0]*B.S; X, Y = 543+hand(t, 0.), a+hand(t, 2.1); return np.array([[c, -s, X-c*x0+s*q*B.S], [s, c, Y-s*x0-c*q*B.S]])
speed = lambda t: abs(np.interp(t*30+4, range(810), _z)-np.interp(t*30-4, range(810), _z))/.27
def wear():                                                     # years of use on the flaps, and hands on the frame, drawn flat on the board and laid into the picture
    g = np.random.default_rng(11); k = 2000; w, h = int(-2*B.LEFT*k), int((B.TOP-B.BOT)*k); a = np.zeros((h, w), 'f4')
    for q in range(B.ROWS):
        for c in range(B.COLS):
            x, y = (B.cell_x(c)-B.LEFT)*k, (B.TOP-B.cell_z(q))*k; fw, fl = B.FW*k/2, B.FL*k; one = np.zeros((int(2*fl), int(2*fw)), 'f4'); H_, W_ = one.shape
            for _ in range(g.poisson(5)): p = g.uniform(0, 1, 2)*[W_, H_]; t = g.normal(math.pi/2, .7); l = g.gamma(2, 13); cv2.line(one, tuple(int(v*8) for v in p), tuple(int(v*8) for v in p+l*np.array([math.cos(t), math.sin(t)])), float(g.uniform(.15, .8)), 1+int(g.random() < .15), cv2.LINE_AA, 3)
            for _ in range(g.poisson(4)): cv2.circle(one, (int(g.choice([0, W_-1]) if g.random() < .5 else g.uniform(0, W_)), int(g.choice([0, H_-1]))), int(g.integers(1, 5)), float(g.uniform(.3, .9)), -1, cv2.LINE_AA)       # chipped edges
            y0, x0 = int(y-fl), int(x-fw); a[max(0, y0):y0+H_, x0:x0+W_] = one[max(0, -y0):][:h-max(0, y0)]
    to_ = B.px(np.array([(B.LEFT, 0, B.TOP), (-B.LEFT, 0, B.TOP), (-B.LEFT, 0, B.BOT), (B.LEFT, 0, B.BOT)]))*B.S; M = cv2.getPerspectiveTransform(np.float32([(0, 0), (w, 0), (w, h), (0, h)]), np.float32(to_)); scr = cv2.warpPerspective(cv2.GaussianBlur(a, (0, 0), .9), M, (B.W, B.H), flags=cv2.INTER_AREA)
    pr = np.zeros((B.H, B.W), 'f4'); e = .029
    for _ in range(26):                                         # fingerprints come in groups, where hands took hold
        s_ = g.integers(3); u = g.uniform(.05, .95); P = [(B.LEFT-e, u), (-B.LEFT+e, u), (u, B.BOT-.03)][s_]
        for i in range(g.integers(1, 5)): z = (P[0], -.055, B.BOT+P[1]*(B.TOP-B.BOT)+i*.021) if s_ < 2 else (B.LEFT-2*B.LEFT*P[0]+i*.021, -.053, P[1]); p = B.px(np.array(z))*B.S+g.normal(0, 2.5, 2); cv2.ellipse(pr, tuple(int(v) for v in p), (6, 9), float(g.uniform(-40, 40)), 0, 360, float(g.uniform(.12, .34)), -1, cv2.LINE_AA)
    return scr[..., None], 1-cv2.GaussianBlur(pr, (0, 0), 1.5)[..., None]
SHUT = np.linspace(0, .011, 7)
class Film:
    def __init__(s, d):
        rd = lambda f, w, h: cv2.resize(L.read(f'{d}/{f}.exr'), (w, h), interpolation=cv2.INTER_CUBIC).clip(0); s.full = {n: rd(f'full_{n}', B.W, B.H).astype('f4') for n in LIGHT}; s.white = {n: np.zeros((B.H, B.W, 3), 'f4') for n in LIGHT}; s.d = d
        for n in LIGHT: s.white[n][Y0:Y1, X0:X1] = cv2.GaussianBlur(rd(f'white_{n}', X1-X0, Y1-Y0), (0, 0), .8)
        k = s.full['window']; l = k.mean(-1, keepdims=True); s.full['window'] = (l+.42*(k-l))*.62     # a duller, wetter night outside
        s.scr, pr = wear(); [np.multiply(v, pr, out=v) for v in s.full.values()]; [np.add(s.full[n], s.scr*.085*s.white[n], out=s.full[n]) for n in LIGHT]
        s.key = None; s.fl = {}; s.mean = {n: float(np.median(s.white[n][Y0+60:Y1-60, X0+60:X1-60])) for n in LIGHT}; s.rest = {}; s.A = np.zeros((B.H, B.W), 'f4'); s.T = np.zeros((B.H, B.W, 3), 'f4')
    def ang(s, k, col, l):
        if (k, col, l) not in s.fl: f = f'{Hl.ANGLES[k]}_{col}_{l}'; s.fl[k, col, l] = cv2.resize(L.read(f'{s.d}/{f}.exr'), (X1-X0, Y1-Y0), interpolation=cv2.INTER_LINEAR).clip(0).astype('f2')
        return s.fl[k, col, l]
    def light(s, t):
        w = power(t); m = sweep(t); e = round(float(sm(20.9, 23.3, t)*(1-sm(25.95, 26.93, t)))*40)/40; YL = YEL*(1-e)+GOLD*e; key = (tuple(w.values()), None if m is None else t)
        if key != s.key:
            s.base = sum(s.full[n]*w[n] for n in ('lamp', 'hall', 'window')); s.wh = sum(s.white[n]*w[n] for n in ('lamp', 'hall', 'window'))
            if m is not None: s.base = s.base+s.full['dawn']*m; s.wh = s.wh+s.white['dawn']*m
            s.key = key; s.dawn = m; s.g = sum(w[n]*s.mean[n] for n in ('lamp', 'hall', 'window'))/sum(Hl.NIGHT[n]*s.mean[n] for n in ('lamp', 'hall', 'window'))
        moving = []
        for q in range(B.ROWS):
            for c in range(B.COLS):
                fs = B.flaps.get((q, c), ()); ch, land, mv = B.FIRST[q][c], -1., []
                for a, b, x, y in fs:
                    if t+1/60 <= a: break
                    if b > t: mv.append((a, b, x, y))
                    if b <= t: ch, land = y, b
                if mv: moving.append((q, c, ch, land)); 
                if s.rest.get((q, c)) != (ch, hue(q, land), e): x, y, w_, h, r = spot(q, c); s.rest[q, c] = (ch, hue(q, land), e); a = ink(q, c, ch, ch); k = r > .5; s.A[y:y+h, x:x+w_][k] = a[k]; s.T[y:y+h, x:x+w_][k] = YL if hue(q, land) else WHITE
        im = s.base*(1-.82*s.A[..., None])+s.T*s.A[..., None]*s.wh
        for q, c, *_ in moving:                                 # moments inside a 1/90 s shutter
            x, y, w_, h, r = spot(q, c); acc = 0
            for u in SHUT:
                tt = t+u; ch, land, cur = B.FIRST[q][c], -1., None
                for a, b, i, j in B.flaps[q, c]:
                    if tt < a: break
                    if tt < b: cur = (a, b, i, j); break
                    ch, land = j, b
                S = np.s_[y:y+h, x:x+w_]; th = fallen((tt-cur[0])/(cur[1]-cur[0])) if cur else 180
                if th < 6 or th > 175: up = dn = cur[2 if th < 6 else 3] if cur else ch; a_ = ink(q, c, up, dn)[..., None]; tn = YL if hue(q, cur[1] if cur and th > 90 else land) else WHITE; acc = acc+s.base[S]*(1-.82*a_)+tn*a_*s.wh[S]; continue
                k = int(np.argmin(np.abs(np.array(Hl.ANGLES)-th))); R = np.s_[y-Y0:y-Y0+h, x-X0:x-X0+w_]; bk = s.ang(k, 'black', 'night')[R]*s.g; wt = s.ang(k, 'white', 'night')[R]*s.g
                if s.dawn is not None: bk = bk+s.ang(k, 'black', 'dawn')[R]*s.dawn[S]; wt = wt+s.ang(k, 'white', 'dawn')[R]*s.dawn[S]
                bk = .72*bk+.28*s.base[S]; wt = .72*wt+.28*s.wh[S]; f, m = falling(q, c, (cur[2], cur[3]), round(th/3)*3); front = cr(corners(q, c, math.radians(round(th/3)*3))) < 0; to_, fr = (YL if hue(q, cur[1]) else WHITE), (YL if hue(q, land) else WHITE); st = np.clip(half_ink_c(q, c, cur[3], 'top'), 0, 1), np.clip(half_ink_c(q, c, cur[2], 'bot'), 0, 1)
                a1, a2, a3 = st[0]*(1-m), st[1]*(1-m), f*m; al = np.clip(a1+a2+a3, 0, 1)[..., None]; col = a1[..., None]*to_+a2[..., None]*fr+a3[..., None]*(fr if front else to_); o = bk*(1-.82*al)+col*wt; k_ = np.maximum(hole(q, c), m)[..., None]; acc = acc+o*k_+im[S]*(1-k_)
            im[S] = acc/len(SHUT)
        return im
@functools.lru_cache(9000)
def half_ink_c(q, c, ch, half): return half_ink(q, c, ch, half, 0. if half == 'top' else math.pi)
_y, _x = np.mgrid[0:H, 0:W].astype('f4'); _q2 = ((_x-W/2)**2+(_y-H/2)**2)/(W*W/4+H*H/4)
def finish(x, seed, t):
    sp = min(1.1, speed(t)*9); x = cv2.warpAffine(x.astype('f4'), view(t), (W, H), flags=cv2.INTER_LINEAR, borderMode=cv2.BORDER_REPLICATE)*(1-.26*_q2**1.3)[..., None]; G = lambda a, s: cv2.GaussianBlur(a, (0, 0), s)
    x = G(x, .42+.45*sp)*.935+G(x, 3.)*.035+G(x, 26.)*.03; y = L.tone((x*EXP/WB).astype('f4'), V); r = np.random.default_rng(seed); l = y.mean(-1, keepdims=True); n = G(r.standard_normal((H, W)).astype('f4'), .6)[..., None]*1.5; c = G(r.standard_normal((H, W, 3)).astype('f4'), .9)*2.2
    return np.clip(y+(n*.0145+c*.0050)*(.45+1.1*np.sqrt(np.clip(l*(1-l), 0, 1))), 0, 1)
def safe():                                                     # every letter on every frame inside x 90-960, y 260-1500
    lo, hi = np.array([9e9, 9e9]), -np.array([9e9, 9e9])
    for i in range(810):
        t = i/30; M = view(t); pts = [B.px((s*.40*(B.SIGN[1]-B.SIGN[0]+.012)*8*.5*.52, 0, z))*B.S for s in (-1, 1) for z in (B.SIGN[0]+.03, B.SIGN[1]-.03)]
        for q in range(B.ROWS):
            for c in range(B.COLS):
                a, b, p = B.cell(q, c, t)
                if a+b != '  ': pts += [B.px((B.cell_x(c)+u*.024, 0, B.cell_z(q)+v*.046))*B.S for u in (-1, 1) for v in (-1, 1)]
        p = np.array(pts)@M[:, :2].T+M[:, 2]; lo = np.minimum(lo, p.min(0)); hi = np.maximum(hi, p.max(0)); assert p[:, 0].min() >= 90 and p[:, 0].max() <= 960 and p[:, 1].min() >= 260 and p[:, 1].max() <= 1500, (t, p.min(0), p.max(0))
        k = np.linalg.inv(np.vstack([M, [0, 0, 1]])); e = np.array([(0, 0, 1), (W, 0, 1), (0, H, 1), (W, H, 1)])@k.T; assert e[:, 0].min() >= 0 and e[:, 0].max() <= B.W and e[:, 1].min() >= 0 and e[:, 1].max() <= B.H, ('off the canvas', t, e)
    print('text stays within', lo.round(), hi.round())
if __name__ == '__main__':
    if sys.argv[1] == 'safe': safe(); sys.exit()
    d, out, *q = sys.argv[1:]; a, b, st = [*map(int, q), *[0, 810, 1][len(q):]]; os.makedirs(out, exist_ok=True); F = None
    for i in range(a, b, st):
        o = f'{out}/{i:04d}.png'
        if os.path.exists(o): continue
        F = F or Film(d); y = finish(F.light(i/30), i, i/30); Image.fromarray((y*255+.5).astype('u1')).save(o+'.tmp.png'); os.replace(o+'.tmp.png', o)
