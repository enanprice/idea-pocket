"""lay.py out.jpg dir state...: every light layer on its own, for checking"""
import sys, comp as c, numpy as np; from PIL import Image
out=[]
for s in sys.argv[3:]:
    for n in [*c.MIX[s], 'screen']:
        x=c.layer(f'{sys.argv[2]}/{s}_{n}.exr')[::3,::3]; out.append(np.clip(x/(np.percentile(x,97)+1e-9),0,1)**.45)
Image.fromarray((np.hstack(out)*255).astype('u1')).save(sys.argv[1])
