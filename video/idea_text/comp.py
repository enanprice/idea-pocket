"""Light layers + phone screen + lens + grain -> 1080x1920 picture."""
import sys, os, numpy as np, consts as C; sys.path.append(os.path.dirname(os.path.abspath(__file__))+'/../kettle')
import look as L; from PIL import Image; from scipy.ndimage import gaussian_filter as G, map_coordinates
W, H = 1080, 1920; V = L.view('AgX - Medium High Contrast')
bb = lambda T: L.bb(T)/L.bb(3900)
# how strong each light is in each year: (strength, colour temperature)
MIX = {'2022': dict(lamp=(.85, 2950), window=(.05, 9000), room=(.005, 5000)), '2023': dict(lamp=(.80, 2850), window=(.15, 8000), room=(.006, 5000)), '2024': dict(bulbs=(3.2, 0), window=(.32, 9000), room=(.022, 3300)), '2025': dict(street=(34., 9000), window=(.30, 9000), room=(.0075, 7000)), '2026': dict(lamp=(.55, 3150), window=(.13, 8500), room=(.0035, 4500)), 'tonight': dict(lamp=(.46, 2950), window=(.12, 9000), room=(.0030, 4600))}
EXP, UI, GLOW = 7.5, 1.3, .11                                  # exposure; brightness of the screen as filmed; its light on the table
def homography(src, dst): A = []; [A.extend(([x, y, 1, 0, 0, 0, -u*x, -u*y], [0, 0, 0, x, y, 1, -v*x, -v*y])) for (x, y), (u, v) in zip(src, dst)]; return np.append(np.linalg.solve(np.array(A, float), np.array(dst, float).ravel()), 1).reshape(3, 3)
def layer(f): x = L.read(f); return x if x.shape[1] == C.W else np.stack([np.asarray(Image.fromarray(x[..., i]).resize((C.W, C.H), 3)) for i in range(3)], -1).clip(0)
_Y, _X = np.mgrid[0:C.H, 0:C.W].astype('f4')
def screen(png, mask=False):                                                # the webpage, seen by this camera; linear light
    u = (np.asarray(Image.open(png).convert('RGB'), 'f4')/255)**2.2; h, w = u.shape[:2]; M = homography(C.SCREEN+.0, [(0, 0), (w, 0), (w, h), (0, h)]); q = np.einsum('ij,jhw->ihw', M, np.stack([_X+.5, _Y+.5, np.ones_like(_X)])); x, y = q[0]/q[2], q[1]/q[2]
    r = 24*w/390; d = np.hypot(np.maximum(np.abs(x-w/2)-(w/2-r), 0), np.maximum(np.abs(y-h/2)-(h/2-r), 0)); m = np.clip((r-d)/2+.5, 0, 1)*((np.abs(x-w/2) < w/2+1) & (np.abs(y-h/2) < h/2+1)); s = w/(C.SCREEN[2, 0]-C.SCREEN[3, 0])*.45
    if mask: return m[..., None]
    return np.stack([map_coordinates(G(u[..., i], s), [y-.5, x-.5], order=1, mode='nearest') for i in range(3)], -1)*m[..., None]
def smudge():                                                   # the same finger marks the glass has in 3D; they scatter a little of the screen
    f = np.asarray(Image.open(L.os.path.dirname(L.os.path.abspath(L.__file__))+'/assets/steel.png'), 'f4')[..., 0]/255; c = [C.px(C.on_phone(a*C.PW/2, b*C.PL/2)) for a, b in ((-1, 1), (1, 1), (1, -1), (-1, -1))]; h, w = f.shape; M = homography(c, [(.565*w, (1-1.04)*h), (.985*w, (1-1.04)*h), (.985*w, .98*h), (.565*w, .98*h)]); q = np.einsum('ij,jhw->ihw', M, np.stack([_X+.5, _Y+.5, np.ones_like(_X)])); return map_coordinates(f, [q[1]/q[2] % h, q[0]/q[2] % w], order=1, mode='wrap')[..., None]
def add_screen(x, glow, state, png):
    u = screen(png); p = (np.asarray(Image.open(png).convert('RGB').resize((39, 86), 4), 'f4')/255)**2.2; p = p.mean((0, 1)); x = x+glow*(.45*p+.55*p.mean()*np.array([1.08, 1, .84]))*GLOW*(.7 if state == '2025' else 1)
    x = x*(1-.40*MASK(png))                                     # keep the haze on the glass from washing out the words
    return (x*EXP+u*UI*(1-.10*SMUDGE)+G(u, (26, 26, 0))*UI*(.012+.05*SMUDGE)).astype('f4')
def light(state, d, png): return add_screen(sum(layer(f'{d}/{state}_{n}.exr')*k*(bb(T) if T else 1) for n, (k, T) in MIX[state].items()), layer(f'{d}/{state}_screen.exr'), state, png)
def finish(x, seed, zoom=1., dx=0., dy=0.):
    y, X = np.mgrid[0:H, 0:W].astype('f4'); u, v = X-W/2, y-H/2; q = (u*u+v*v)/(W*W/4+H*H/4); cx, cy = 540+22, 900+38
    x = np.stack([map_coordinates(x[..., i], [(y-900)*(1+k*q)/zoom+cy+dy, (X-540)*(1+k*q)/zoom+cx+dx], order=1, mode='nearest') for i, k in enumerate((.0006, 0, -.0005))], -1)*(1-.22*q**1.4)[..., None]
    x = .88*G(x, (.45, .45, 0))+.09*G(x, (2.2, 2.2, 0))+.03*G(x, (18, 18, 0)); y = L.tone(x.astype('f4'), V); r = np.random.default_rng(seed); l = y.mean(-1, keepdims=True); n = G(r.standard_normal((H, W, 1)).astype('f4'), (.6, .6, 0))*1.5; c = G(r.standard_normal((H, W, 3)).astype('f4'), (.9, .9, 0))*2.2
    return np.clip(y+(n*.0125+c*.0045)*(.45+1.1*np.sqrt(np.clip(l*(1-l), 0, 1))), 0, 1)
def save(y, f): Image.fromarray((y*255+.5).astype('u1')).save(f)
SMUDGE = smudge(); _m = []
def MASK(png):
    if not _m: _m.append(screen(png, True))
    return _m[0]
if __name__ == '__main__': st, d, png, out = sys.argv[1:5]; save(finish(light(st, d, png), 1), out)
