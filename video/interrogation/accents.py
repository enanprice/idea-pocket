"""Fetch a few clips per British accent from OpenSLR 83 (CC BY-SA 4.0, Google) without the whole archives -> weights/accents/<set>/<speaker>_<n>.wav + words.json"""
import time, io, os, sys, json, zipfile, urllib.request, collections, concurrent.futures as cf
class Far(io.RawIOBase):
    def __init__(s, u): s.u = u; s.p = 0; r = urllib.request.urlopen(urllib.request.Request(u, method='HEAD')); s.u = r.url; s.n = int(r.headers['content-length'])
    def seekable(s): return True
    def readable(s): return True
    def tell(s): return s.p
    def seek(s, o, w=0): s.p = [0, s.p, s.n][w]+o; return s.p
    def readinto(s, b):
        k = min(len(b), s.n-s.p)
        if k <= 0: return 0
        for w in range(8):
            try: d = urllib.request.urlopen(urllib.request.Request(s.u, headers={'Range': f'bytes={s.p}-{s.p+k-1}'}), timeout=30).read(); break
            except OSError: time.sleep(2+w)
        b[:len(d)] = d; s.p += len(d); return len(d)
def get(n):
    z = zipfile.ZipFile(io.BufferedReader(Far(f'https://openslr.trmal.net/resources/83/{n}.zip'), 1 << 20)); csv = next(x for x in z.namelist() if x.endswith('.csv')); T = {a[1].strip(): a[2].strip() for a in (l.split(',', 2) for l in z.read(csv).decode().splitlines())}
    by = collections.defaultdict(list); [by[os.path.basename(x).rsplit('_', 1)[0]].append(x) for x in z.namelist() if x.endswith('.wav')]; os.makedirs(f'weights/accents/{n}', exist_ok=True); W = {}
    for s, fs in sorted(by.items())[:7]:
        for i, f in enumerate(sorted(fs, key=lambda f: -z.getinfo(f).file_size)[4:7]): o = f'weights/accents/{n}/{s}_{i}.wav'; open(o, 'wb').write(z.read(f)); W[o] = T[os.path.basename(f)[:-4]]
    json.dump(W, open(f'weights/accents/{n}/words.json', 'w'), indent=1); return n, len(by), len(W)
with cf.ThreadPoolExecutor(1) as x: [print(*r) for r in x.map(get, sys.argv[1:])]
