"""Steam: a 3D fluid, 2.5 mm air cells and 1.25 mm vapour cells. Vapour leaves the spout invisible, condenses as it cools, evaporates as it mixes.
Writes out/steam/%04d.npz: optical depth, sunlit part, lamplit part, at half size. usage: steam.py [first last]  (frames of the 12 s loop)"""
import numpy as np, os, sys, time, math, scipy.fft as F
from numba import njit, prange
import clock as T
os.makedirs('out/steam', exist_ok=True)
h = .0025; NX, NY, NZ = 128, 90, 216; X0, Y0, Z0 = -.105, -.145, .195; SUB = 4; dt = 1/T.FPS/SUB; E = 20
u = np.zeros((3, NX, NY, NZ), 'f4'); c = np.zeros((2*NX, 2*NY, 2*NZ), 'f4'); rng = np.random.default_rng(2)
@njit(parallel=True, fastmath=True)
def adv(q, u, dt, R, out):                                     # q lives on a grid R times finer than u
    nx, ny, nz = q.shape; mx, my, mz = nx//R, ny//R, nz//R
    for i in prange(nx):
        for j in range(ny):
            for k in range(nz):
                x, y, z = (i+.5)/R-.5, (j+.5)/R-.5, (k+.5)/R-.5
                if R == 1: a, b, d = u[0, i, j, k], u[1, i, j, k], u[2, i, j, k]
                else:
                    X, Y, Z = min(max(x, 0.), mx-1.001), min(max(y, 0.), my-1.001), min(max(z, 0.), mz-1.001); I, J, K = int(X), int(Y), int(Z); f, g, e = X-I, Y-J, Z-K; a = b = d = 0.
                    for p in (0, 1):
                        for r in (0, 1):
                            for s in (0, 1): w = (f if p else 1-f)*(g if r else 1-g)*(e if s else 1-e); a += w*u[0, I+p, J+r, K+s]; b += w*u[1, I+p, J+r, K+s]; d += w*u[2, I+p, J+r, K+s]
                X, Y, Z = i-a*dt*R, j-b*dt*R, k-d*dt*R
                if X < 0 or Y < 0 or Z < 0 or X > nx-1.001 or Y > ny-1.001 or Z > nz-1.001: out[i, j, k] = 0; continue
                I, J, K = int(X), int(Y), int(Z); f, g, e = X-I, Y-J, Z-K
                A = (q[I, J, K]*(1-f)+q[I+1, J, K]*f)*(1-g)+(q[I, J+1, K]*(1-f)+q[I+1, J+1, K]*f)*g; B = (q[I, J, K+1]*(1-f)+q[I+1, J, K+1]*f)*(1-g)+(q[I, J+1, K+1]*(1-f)+q[I+1, J+1, K+1]*f)*g; out[i, j, k] = A*(1-e)+B*e
@njit(parallel=True, fastmath=True)
def sharpen(q, f, b, out, amt, u, dt, R):                       # MacCormack correction, clamped to stay between neighbours
    nx, ny, nz = q.shape
    for i in prange(1, nx-1):
        for j in range(1, ny-1):
            for k in range(1, nz-1):
                v = f[i, j, k]+amt*.5*(q[i, j, k]-b[i, j, k]); I, J, K = min(i//R, u.shape[1]-1), min(j//R, u.shape[2]-1), min(k//R, u.shape[3]-1); X, Y, Z = int(i-u[0, I, J, K]*dt*R), int(j-u[1, I, J, K]*dt*R), int(k-u[2, I, J, K]*dt*R)
                if X < 0 or Y < 0 or Z < 0 or X > nx-2 or Y > ny-2 or Z > nz-2: out[i, j, k] = f[i, j, k]; continue
                lo = hi = q[X, Y, Z]
                for p in (0, 1):
                    for r in (0, 1):
                        for s in (0, 1): w = q[X+p, Y+r, Z+s]; lo = min(lo, w); hi = max(hi, w)
                out[i, j, k] = min(max(v, lo), hi)
def move(q, u, R, amt=1.):
    f = np.empty_like(q); b = np.empty_like(q); adv(q, u*(1/h), dt, R, f); adv(f, u*(1/h), -dt, R, b); o = f.copy(); sharpen(q, f, b, o, amt, u*(1/h), dt, R); return o
kx, ky, kz = np.meshgrid(np.sin(2*np.pi*F.fftfreq(NX)), np.sin(2*np.pi*F.fftfreq(NY)), np.sin(2*np.pi*F.rfftfreq(NZ)), indexing='ij'); k2 = kx**2+ky**2+kz**2; k2[k2 < 1e-9] = 1; kx, ky, kz, k2 = (a.astype('f4') for a in (kx, ky, kz, k2))
def project(u):
    a, b, d = (F.rfftn(q, workers=4) for q in u); p = (kx*a+ky*b+kz*d)/k2; return np.stack([F.irfftn(q, s=(NX, NY, NZ), workers=4) for q in (a-kx*p, b-ky*p, d-kz*p)]).astype('f4')
x, y, z = np.meshgrid(X0+(np.arange(NX)+.5)*h, Y0+(np.arange(NY)+.5)*h, Z0+(np.arange(NZ)+.5)*h, indexing='ij'); x, y, z = (a.astype('f4') for a in (x, y, z))
edge = lambda n, w: np.clip(np.minimum(np.arange(n), n-1-np.arange(n))/w, 0, 1)
damp = (edge(NX, 10)[:, None, None]*edge(NY, 8)[None, :, None]*np.clip((NZ-1-np.arange(NZ))/6, 0, 1)[None, None]*np.clip((np.arange(NZ)+3)/6, 0, 1)[None, None]).astype('f4'); DR = damp**(.35)
fine = lambda a: np.repeat(np.repeat(np.repeat(a, 2, 0), 2, 1), 2, 2)
yaw = math.radians(-14); ex, ey = math.cos(yaw), math.sin(yaw); KX, KY = -.058, 0.
def spot(px, pz, a, b, w): d = (x-KX-px*ex)*ex+(y-KY-px*ey)*ey; s = -(x-KX)*ey+(y-KY)*ex; return np.clip(1.4-np.sqrt((d/a)**2+(s/b)**2+((z-pz)/w)**2), 0, 1)
SP = spot(.081, .2165, .0115, .0125, .006); xf, yf, zf = (np.arange(2*n)*h/2+h/4+o for n, o in ((NX, X0), (NY, Y0), (NZ, Z0))); ncf = None
def soft(shape, s):                                            # smooth random field
    n = rng.standard_normal(shape).astype('f4'); k = np.exp(-.5*(F.fftfreq(shape[0])[:, None, None]**2+F.fftfreq(shape[1])[None, :, None]**2+F.rfftfreq(shape[2])[None, None]**2)*(2*np.pi*s)**2); n = F.irfftn(F.rfftn(n, workers=4)*k, s=shape, workers=4); return (n/n.std()).astype('f4')
A = [np.stack([soft((NX, NY, NZ), s) for _ in range(3)]) for s in (16, 9)]; A = [project(a) for a in A]     # lazy draughts in the room
B = [np.stack([soft((NX, NY, NZ), s) for _ in range(3)]) for s in (1.7, 1.7, 3.6, 3.6)]; B = [project(a) for a in B]; B = [a/a.std() for a in B]     # eddies too small for the grid to grow by itself
osc = lambda t, s: sum(math.sin(2*math.pi*f*t+p)*a for f, p, a in s)
P1 = [(f, rng.random()*6.28, 1/f**.5) for f in rng.uniform(1.5, 13, 9)]; P2 = [(f, rng.random()*6.28, 1/f**.7) for f in rng.uniform(.7, 9, 8)]; P3 = [(f, rng.random()*6.28, 1/f**.7) for f in rng.uniform(.7, 9, 8)]
LEAK = [(spot(.0635*math.cos(a), .2140, .006, .006, .005) if False else np.clip(1.4-np.sqrt(((x-KX-.064*math.cos(a+yaw))/.007)**2+((y-KY-.064*math.sin(a+yaw))/.007)**2+((z-.2135)/.005)**2), 0, 1), a) for a in (-1.9, -.95, 2.4)]
def step(t):
    global u, c
    s = float(T.boil(t)); vort = 1.
    if s > .004:
        j = 1+.13*osc(t, P1); v = (.42+.85*s)*min(1, s*2.2)*max(.35, j); w = np.clip(SP*1.6, 0, 1); tx, ty = .30+.10*osc(t, P2), .16*osc(t, P3)
        for i, g in enumerate((v*(tx*ex-ty*ey), v*(tx*ey+ty*ex), v)): u[i] += w*(g*(1+.25*A[1][i])-u[i])
        c = np.maximum(c, .8*fine(w*min(1, s*1.5)*np.clip(.30+.30*j+.22*A[1][0]+.18*B[0][0], .05, 1)).astype('f4')) if s > .1 else np.maximum(c, fine(w*s*2.5).astype('f4'))
        k = float(T.sm(9., 9.5, t))*(t < 10.3)*max(0, .55+.6*osc(t*1.3, P2))*s
        if k > 0:
            for L, a in LEAK: g = np.clip(L*1.5, 0, 1); u[0] += g*(.45*k*math.cos(a+yaw)-u[0])*.5; u[1] += g*(.45*k*math.sin(a+yaw)-u[1])*.5; u[2] += g*(.35*k-u[2])*.5; c = np.maximum(c, fine(g*.45*k).astype('f4'))
    cc = c.reshape(NX, 2, NY, 2, NZ, 2).mean((1, 3, 5)); u[2] += dt*7.5*cc/(cc*.6+.4)*.75
    amb = .035*(A[0]*math.cos(t*.9)+A[1]*.7*math.sin(t*1.7)); u += (amb-u)*min(1, dt*.55)
    M = np.minimum(1, cc*7)*np.minimum(1, .25+cc*4); r = int(t*.75/h) ; ro = lambda q, m: np.roll(q, (int(9*math.sin(t*2.1+m)), int(7*math.cos(t*1.7+m)), int(r*m)), (1, 2, 3))
    u += dt*M*(3.0*(ro(B[0], 1.)*math.cos(t*11)+ro(B[1], .8)*math.sin(t*11))+2.6*(ro(B[2], .9)*math.cos(t*6)+ro(B[3], .7)*math.sin(t*6)))
    # vorticity confinement keeps the curls alive
    d = lambda q, a: (np.roll(q, -1, a)-np.roll(q, 1, a))/(2*h); wx, wy, wz = d(u[2], 1)-d(u[1], 2), d(u[0], 2)-d(u[2], 0), d(u[1], 0)-d(u[0], 1); m = np.sqrt(wx*wx+wy*wy+wz*wz)+1e-3; gx, gy, gz = d(m, 0), d(m, 1), d(m, 2); n = np.sqrt(gx*gx+gy*gy+gz*gz)+1e-2; gx, gy, gz = gx/n, gy/n, gz/n; e = .16*h*dt*4*(cc > 1e-3)
    m = np.minimum(1, 90/m); u[0] += e*m*(gy*wz-gz*wy); u[1] += e*m*(gz*wx-gx*wz); u[2] += e*m*(gx*wy-gy*wx)
    u = project(u*DR); u = np.stack([move(q, u, 1, .9) for q in u]); c = move(c, u, 2, .85); c[:, :, -1] = 0; c *= fine(DR); 
    q = c[1:-1, 1:-1, 1:-1]; q += .16*((c[2:, 1:-1, 1:-1]+c[:-2, 1:-1, 1:-1]+c[1:-1, 2:, 1:-1]+c[1:-1, :-2, 1:-1]+c[1:-1, 1:-1, 2:]+c[1:-1, 1:-1, :-2])/6-q)
satT = np.linspace(0, 100, 400); sat = 6.112*np.exp(17.62*satT/(243.12+satT))*100/(461.5*(satT+273.15))
cg = np.linspace(0, 1, 2048); liq = np.maximum(0, sat[-1]*cg+.33*np.interp(21, satT, sat)*(1-cg)-np.interp(21+79*cg, satT, sat)).astype('f4'); liq /= liq.max()     # droplets left after mixing
import scene_const as SC
@njit(parallel=True, fastmath=True)
def march(c, liq, cam, R, foc, W, H, org, vox, sd, WIN, wall, lampP, tau, sunm, lampm, jit):
    nx, ny, nz = c.shape; st = vox*1.5
    for py in prange(H):
        for px in range(W):
            dx, dy, dz = (px+.5-W/2)/foc, -(py+.5-H/2)/foc, -1.; a = R[0, 0]*dx+R[0, 1]*dy+R[0, 2]*dz; b = R[1, 0]*dx+R[1, 1]*dy+R[1, 2]*dz; d = R[2, 0]*dx+R[2, 1]*dy+R[2, 2]*dz; L = math.sqrt(a*a+b*b+d*d); a /= L; b /= L; d /= L
            t0 = (org[1]-cam[1])/b; t1 = (org[1]+ny*vox-cam[1])/b; s = t0+st*jit[py % 64, px % 64]; tt = ss = ll = 0.
            while s < t1:
                x, y, z = cam[0]+a*s, cam[1]+b*s, cam[2]+d*s; X, Y, Z = (x-org[0])/vox-.5, (y-org[1])/vox-.5, (z-org[2])/vox-.5; s += st
                if X < 0 or Y < 0 or Z < 0 or X >= nx-1 or Y >= ny-1 or Z >= nz-1: continue
                I, J, K = int(X), int(Y), int(Z)
                if c[I, J, K]+c[I+1, J+1, K+1] < .004: continue
                f, g, e = X-I, Y-J, Z-K; v = ((c[I, J, K]*(1-f)+c[I+1, J, K]*f)*(1-g)+(c[I, J+1, K]*(1-f)+c[I+1, J+1, K]*f)*g)*(1-e)+((c[I, J, K+1]*(1-f)+c[I+1, J, K+1]*f)*(1-g)+(c[I, J+1, K+1]*(1-f)+c[I+1, J+1, K+1]*f)*g)*e; q = liq[min(2047, max(0, int(v*2047)))]*st
                if q <= 0: continue
                T_ = math.exp(-tt*SIG); tt += q; k = (wall-y)/-sd[1]; wx, wz = x-sd[0]*k, z-sd[2]*k
                if WIN[0]+.05 < wx < WIN[1]-.05 and WIN[2]+.05 < wz < WIN[3]-.05 and not (-.41 < wx < -.37 or .51 < wz < .54 or -.81 < wx < -.77 or .897 < wz < .925): ss += q*T_
                r2 = (x-lampP[0])**2+(y-lampP[1])**2+(z-lampP[2])**2; ll += q*T_*.25/r2
            tau[py, px] = tt; sunm[py, px] = ss; lampm[py, px] = ll
SIG = 11.                                                      # extinction per metre at the densest
def draw(t):
    W, H = SC.W//2, SC.H//2; o = [np.zeros((H, W), 'f4') for _ in range(3)]; a, e = map(math.radians, T.sun(t)[:2]); sd = np.array([math.sin(a)*math.cos(e), -math.cos(a)*math.cos(e), -math.sin(e)]); jit = np.random.default_rng(int(t*1000) % 99991).random((64, 64)); march(c, liq, SC.CAM, SC.ROT, SC.FOC/2, W, H, np.array([X0, Y0, Z0]), h/2, sd, np.array(SC.WIN), SC.WALL+.08, np.array(SC.LAMP), *o, jit); return np.stack(o)
if __name__ == '__main__':
    a = 252; keep = {}; t0 = time.time(); last = int(sys.argv[1]) if len(sys.argv) > 1 else 288+30; only = set(map(int, sys.argv[2].split(','))) if len(sys.argv) > 2 else None
    for f in range(a-288, last+1):                              # starts in the still moment at 10.5 s, runs a whole loop and a bit more
        t = f/T.FPS; acc = []
        for s in range(SUB):
            step(t+(s-SUB)*dt)
            if s >= SUB-2: acc.append(draw(t+(s-SUB+1)*dt) if only is None or f % 288 in only else None)     # shutter open for half the frame
        if acc[0] is not None:
            m = sum(acc)/2; p = f'out/steam/{f % 288:04d}.npz'
            if f >= a: m = m+np.load(p)['m'] if os.path.exists(p) else m
            np.savez_compressed(p+'.tmp.npz', m=m.astype('f2')); os.replace(p+'.tmp.npz', p)
        if f % 12 == 0: print(f, round(time.time()-t0), 's  max c above', round(float(c[:, :, 200:].max()), 3), 'speed', round(float(np.abs(u).max()), 2), flush=True)
