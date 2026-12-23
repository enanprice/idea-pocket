"""layers.py state screen.png scale% samples: renders each light of one year to out/t<scale>/"""
import sys, time, table as X
st, ui, sc, spp = sys.argv[1], sys.argv[2], int(sys.argv[3]), int(sys.argv[4])
import os; X.build(st, ui, spp, sc)
for n in X.LIGHTS[st]:
  if not os.path.exists(f"out/t{sc}/{st}_{n}.exr"): t=time.time(); X.light(n); X.K.shot(f'out/t{sc}/{st}_{n}.exr'); print('TIME', st, n, round(time.time()-t,1), flush=True)
