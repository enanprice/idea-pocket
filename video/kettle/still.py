"""Lights for the three stills. usage: still.py scale samples [names]   -> out/s<scale>/<name>.exr"""
import sys, time, scene as K, clock as T, os
sc, spp = int(sys.argv[1]), int(sys.argv[2]); K.build(spp, sc); d = f'{K.A}../out/s{sc}/'
RATTLE = dict(lid=(.0011, .012, -.010), cup=(.0012, -.0008, .015, .006))
for n in (sys.argv[3].split(',') if len(sys.argv) > 3 else ['sun1.0', 'sky', 'sun5.5', 'skyR', 'lampR']):
    t = time.time(); K.pose(1, **(RATTLE if n[-1] == 'R' else {})); k = n.rstrip('R'); K.light(k[:3] if k != 'lamp' else k, T.sun(float(k[3:]))[:2] if k.startswith('sun') else None); K.shot(d+n+'.exr'); print('TIME', n, round(time.time()-t, 1), flush=True)
