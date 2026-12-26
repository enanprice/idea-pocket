"""Take table with voice identity: how close each take is to its character's own average voice"""
import json, numpy as np, glob, os
J = json.load(open('out/judge.json')); K = [f for f in J if f.startswith('out/vox/')]; V = lambda f: np.array(J[f]['id']); who = lambda f: os.path.basename(f).rsplit('_', 2)[1]
C = {w: sum(V(f) for f in K if who(f) == w) for w in {who(f) for f in K}}; C = {w: c/np.linalg.norm(c) for w, c in C.items()}
for f in sorted(K): k = J[f]; o = max(float(V(f)@c) for w, c in C.items() if w != who(f)); a = k['accent']; print(f"{os.path.basename(f)[:-4]:26}{k['secs']:5}s f0{k['f0']:4} r{k['range']:5} v{k['voiced']:.2f} h{k['hnr']:5} self {float(V(f)@C[who(f)]):.2f} oth {o:.2f} us {a.get('us',0)+a.get('canada',0):.2f} eng {a.get('england',0)+a.get('wales',0):.2f} sad {k['mood']['sad']:.2f} ang {k['mood']['ang']:.2f}| {k['heard']}")
