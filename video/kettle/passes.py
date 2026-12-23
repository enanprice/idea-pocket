"""Every light layer the film needs. Skips what is already on disk, so it can be stopped and restarted. usage: passes.py scale"""
import sys, os, time, scene as K, clock as T, scene_const as C
sc = int(sys.argv[1]); d = f'{K.A}../out/p{sc}/'; K.build(96, sc)
from passes_box import BOX
def border(b): x0, y0, x1, y1 = b; return (x0/C.W, 1-y1/C.H, x1/C.W, 1-y0/C.H)
def do(name, which, sun=None, box=None, spp=96, direct=False, **p):
    f = d+name+'.exr'
    if os.path.exists(f): return
    t = time.time(); K.S.cycles.samples = spp; K.S.cycles.max_bounces = 0 if direct else 10; K.pose(**p); K.light(which, sun); K.shot(f, border(BOX[box]) if box else None); print('TIME', name, round(time.time()-t, 1), time.strftime('%H:%M'), flush=True)
if __name__ == '__main__':
    do('sky', 'sky', on=1); do('sky_off', 'sky', box='switch', spp=160, on=0); do('lamp', 'lamp', on=1); do('lamp_off', 'lamp', box='switch', spp=160, on=0)
    for i in T.BOUNCE: do(f'sun{i:03d}', 'sun', T.sun(T.KEYS[i])[:2], spp=48, on=1)
    for i, t in enumerate(T.KEYS): do(f'dir{i:03d}', 'sun', T.sun(t)[:2], spp=12, direct=True, on=1)
    for i in T.OFF: do(f'dir{i:03d}_off', 'sun', T.sun(T.KEYS[i])[:2], box='switch', spp=32, direct=True, on=0)
    for i in T.OFFB: do(f'sun{i:03d}_off', 'sun', T.sun(T.KEYS[i])[:2], box='switch', spp=64, on=0)
    for f in T.SHAKY: do(f'mug{f:03d}', 'lamp', box='mug', spp=64, on=1, cup=T.cup(f/T.FPS))
    for f in T.SHAKY: do(f'lid{f:03d}', 'lamp', box='lid', spp=64, on=1, lid=T.lid(f/T.FPS))
    print('ALL', flush=True)
