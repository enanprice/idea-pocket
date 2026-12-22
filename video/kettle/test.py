import sys, time, scene as K
sc, spp = int(sys.argv[1]), int(sys.argv[2]); K.build(spp, sc)
for n, a in (('sky', None), ('sunM', (60, 37)), ('sunE', (35, 15)), ('lamp', None)):
    if len(sys.argv) > 3 and n not in sys.argv[3].split(','): continue
    t = time.time(); K.light(n[:3] if n[:3] != 'lam' else 'lamp', a); K.pose(0 if n == 'sunE' else 1); K.shot(f'{K.A}../out/t/{n}.exr'); print('TIME', n, round(time.time()-t, 1), flush=True)
