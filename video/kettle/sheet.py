import look as L, numpy as np, sys
from PIL import Image
p=L.view(); o=[]
for a in sys.argv[2:]:
    n,g=(a.split(':')+['auto'])[:2]; x=L.read(n); k=.32/np.median(x.mean(-1)+1e-6) if g=='auto' else float(g); print(n,x.shape,round(float(np.median(x)),4),round(k,2)); o.append(L.tone(x*min(k,1e4),p))
Image.fromarray((np.concatenate(o,1)*255).astype('u1')).save(sys.argv[1])
