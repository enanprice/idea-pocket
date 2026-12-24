"""The bedside table, in metres. build(state) makes one year; light(name) leaves one light on. Helpers come from the kettle."""
import sys, os, math, numpy as np
HERE = os.path.dirname(os.path.abspath(__file__)); sys.path[:0] = [HERE, HERE+'/../kettle']
import bpy, scene as K, consts as C
from scene import Mat, mesh, box, sweep, lathe, rnd, spline, plastic, paint, empty, S, D, O
from mathutils import Vector, Matrix
T = '../../idea_text/assets/'; STATES = ('2022', '2023', '2024', '2025', '2026', 'tonight'); R = np.random.default_rng(3)
place = lambda o, x, y, z, a=0.: (setattr(o, 'location', (x, y, z)), setattr(o, 'rotation_euler', (0, 0, math.radians(a))), o)[2]
sep = lambda m, v: m.n('SeparateXYZ', ins={0: v}).outputs

# ---------------------------------------------------------------- materials
def scan(name, f, tile, val=1., gam=1., sat=1., rough=(.35, .6), rot=0., coord='pos', nor=1., tint=None):
    m = Mat(name, spec=.4); p = m.pos() if coord == 'pos' else m.obj(); c = m.map(p, (1/tile,)*3, (.37, .21, 0), (0, 0, rot))
    d = m.n('HueSaturation', ins={'Saturation': sat, 'Value': val, 'Color': m.n('Gamma', ins={0: m.img(T+f+'_diff.jpg', c, False), 1: gam}).outputs[0]}).outputs[0]
    if tint: d = m.mix(1., d, tint, 'MULTIPLY')
    m.col, m.ro = d, m.rng(m.img(T+f+'_rough.jpg', c), .15, .8, *rough); m.nrm = m.n('NormalMap', ins={'Color': m.img(T+f+'_nor.jpg', c), 'Strength': nor}).outputs[0]; m.p = p; return m
def done(m): m.set('color', m.col); m.set('rough', m.ro); m.set('normal', m.nrm); return m.m
def dust(m, mask, col=(.50, .47, .43)):                         # a lying layer plus specks and lint; mask 0-1
    s = m.math('ADD', m.math('MULTIPLY', m.rng(m.noise(m.p, 900, 3, .7), .35, .75, .2, 1), .8), m.rng(m.noise(m.p, 2600, 1), .66, .72, 0, .6)); k = m.math('MULTIPLY', mask, m.math('MULTIPLY', s, m.rng(m.noise(m.p, 45, 4), .3, .7, .55, 1.1)), clamp=True)
    m.col = m.mix(k, m.col, col); m.ro = m.math('ADD', m.ro, m.math('MULTIPLY', k, .5), clamp=True); m.nrm = m.bump(k, .00012, .6, m.nrm)
def wood(state):
    old = state < '2026'; m = scan('wood', 'wood_table_worn', .55, 1.5, 1.0, .85, (.30, .62), math.pi/2) if old else scan('wood', 'oak_veneer_02', .8, .62, 1.6, .95, (.38, .6), .04)
    k = m.rgb(m.img('counter.png', m.map(m.p, (1.6, 1.6, 1), (.31, .22, 0)))); m.col = m.mix(m.math('MULTIPLY', k[2], .5), m.col, (.16, .10, .06) if old else (.62, .47, .32)); m.nrm = m.bump(m.math('SUBTRACT', 1., k[2]), .00012, .7, m.nrm)      # small scratches
    m.ro = m.math('ADD', m.ro, m.math('MULTIPLY', m.rgb(m.img('steel.png', m.map(m.p, (2.6, 5.2, 1), (.1, .3, 0))))[0], .16))
    if state in ('2026', 'tonight'):                            # dust; tonight the notebook has been dragged through it
        a = m.rng(sep(m, m.p)[1], .0, .10, .45, .85)
        if state == 'tonight':
            v = sep(m, m.map(m.p, (1, 1, 1), (-.047*math.cos(.24)-.07*math.sin(.24), .047*math.sin(.24)-.07*math.cos(.24), 0), (0, 0, .24))); w = m.math('ADD', v[0], m.rng(m.noise(m.p, 50, 3), .3, .7, -.003, .003)); fing = m.math('ADD', .72, m.math('MULTIPLY', .28, m.math('SINE', m.math('MULTIPLY', w, 520.))))   # three finger tracks
            a = m.math('MULTIPLY', a, m.math('SUBTRACT', 1., m.math('MULTIPLY', fing, m.math('MULTIPLY', m.math('MULTIPLY', m.rng(w, -.015, -.012, 0, 1), m.rng(w, .012, .015, 1, 0)), m.rng(v[1], -.062, -.045, 0, 1)))))
        dust(m, a)
    return done(m)
def cloth(name, col, dusty=None):                               # bookcloth: the linen weave, dyed
    m = scan(name, 'rough_linen', .11, 1.7, .55, 0., (.6, .85), 0, 'obj', .9, col); fade = m.noise(m.p, 14, 3); m.col = m.mix(m.rng(fade, .3, .8, 0, .22), m.col, tuple(min(1, c*2.2+.02) for c in col))
    if dusty: dust(m, dusty(m))
    return done(m)
def sheet(name, c=(.80, .77, .69), rough=.85):
    m = Mat(name, rough=rough); o = m.obj(); f = m.noise(o, 700, 4); m.set('color', m.mix(m.rng(f, .4, .75, 0, .25), c, tuple(x*.82 for x in c))); m.set('normal', m.bump(m.noise(o, 60, 3), .0006, .3, m.bump(f, .00004, .5))); return m.m

# ---------------------------------------------------------------- phone
def rrect(w, h, r, n=14):
    p = []
    for cx, cy, a in ((w/2-r, h/2-r, 0), (-w/2+r, h/2-r, 90), (-w/2+r, -h/2+r, 180), (w/2-r, -h/2+r, 270)): p += [(cx+r*math.cos(t), cy+r*math.sin(t)) for t in np.radians(np.linspace(a, a+90, n))]
    return p
def slab(name, w, h, r, prof, mat, n=14, **k):                  # prof: (inset, z) from the bottom centre up and over; rounded-rectangle plan
    v, f = [], []; N = 4*n
    for ins, z in prof: v += [(x, y, z) for x, y in rrect(w-2*ins, h-2*ins, max(r-ins, .0004), n)]
    for i in range(len(prof)-1): f += [(i*N+j, i*N+(j+1) % N, (i+1)*N+(j+1) % N, (i+1)*N+j) for j in range(N)]
    f += [tuple(range(N))[::-1], tuple(range((len(prof)-1)*N, len(prof)*N))]; return mesh(name, v, f, mat, sharp=50, **k)
def phone(ui):
    P = empty('phone', rot=(0, 0, C.YAW)); O['phone'] = P; e = .0024; t = np.radians(np.linspace(-90, 90, 13)); side = [(e*(1-math.cos(a))*1., C.PT/2+(C.PT/2-.0003)*math.copysign(abs(math.sin(a))**.8, a)) for a in t]
    m = Mat('edge', metal=1.); o = m.obj(); sc = m.rgb(m.img('steel2.png', m.map(o, (9, 9, 9))))[0]; nick = m.rng(m.noise(o, 700, 5, .75), .56, .72, 0, 1); z = sep(m, o)[2]; rim = m.math('MULTIPLY', nick, m.rng(z, C.PT*.62, C.PT*.92, .15, 1)); m.set('color', m.mix(rim, m.mix(m.math('MULTIPLY', sc, .5), (.11, .112, .12), (.30, .30, .31)), (.50, .49, .47))); m.set('rough', m.rng(m.noise(o, 60, 3), .3, .7, .30, .44)); m.set('normal', m.bump(m.noise(o, 2400, 2), .00002, .5, m.bump(rim, .00008, .7)))
    slab('body', C.PW, C.PL, .0105, side, m.m, parent=P)
    # glass: black border, screen under it, and what fingers leave on top
    g = Mat('glass', color=(.0035, .0035, .004), spec=.5); u = g.uv(); st = g.rgb(g.img('steel.png', g.map(u, (.42, 1.02, 1), (.565, .02, 0)))); s2 = g.rgb(g.img('steel2.png', g.map(u, (.35, .8, 1), (.1, .1, 0)))); sm_ = g.rng(g.noise(g.map(g.obj(), (1, .45, 1), (0, 0, 0), (0, 0, .5)), 55, 4), .42, .75, 0, .35); film = g.math('ADD', g.math('MULTIPLY', st[0], .8), sm_, clamp=True)
    g.set('rough', g.math('ADD', g.math('MULTIPLY', film, .26), .045)); lint = g.rng(g.noise(g.obj(), 1900, 1), .765, .78, 0, 1); g.set('color', g.mix(g.math('MAXIMUM', g.math('MULTIPLY', film, .030), g.math('MULTIPLY', lint, .16)), (.0035, .0035, .004), (.6, .58, .55))); g.set('normal', g.bump(s2[0], .000004, .4))
    tx = g.n('TexImage', image=D.images.load(ui), extension='CLIP', ins={'Vector': g.map(u, (C.PW/C.SW, C.PL/C.SL, 1), (.5-.5*C.PW/C.SW, .5-.5*C.PL/C.SL, 0))}); lp = g.n('LightPath').outputs[0]; O['glow'] = gl = g.n('Value'); g.set('Emission Color', tx.outputs[0]); g.set('Emission Strength', g.math('MULTIPLY', gl.outputs[0], g.math('SUBTRACT', 1., lp)))   # the camera gets the screen from comp.py, sharp; the room gets its light
    n = 14; N = 4*n; V = [(x, y, C.PT) for x, y in rrect(C.PW-.0022, C.PL-.0022, .0094, n)]+[(x, y, C.PT+.00025) for x, y in rrect(C.PW-.003, C.PL-.003, .009, n)]; F = [tuple(range(N, 2*N))]+[(j, (j+1) % N, (j+1) % N+N, j+N) for j in range(N)]; mesh('glass', V, F, g.m, uv=[[(V[k][0]/C.PW+.5, V[k][1]/C.PL+.5) for k in f] for f in F], smooth=False, parent=P)
    for y, l in ((.034, .022), (.004, .013)): box('key', (C.PW/2-.0006, y, .0028), (C.PW/2+.0007, y+l, .0056), m.m, .0006, 3, parent=P)

# ---------------------------------------------------------------- things
NB = {0: (.072, .150)}; NW, NL, NT = .098, .144, .0125; INK = (.026, .058, .070)
def notebook(x, y, z, a, dusty=None, ring=False, new=False):
    N = place(empty('nb'), x, y, z, a); cl = cloth('cover', INK, dusty)
    if ring:                                                    # the mug has stood here before
        m = Mat.__new__(Mat); m.m = cl; m.t = cl.node_tree; m.b = next(n for n in m.t.nodes if n.type == 'BSDF_PRINCIPLED'); s = sep(m, m.obj()); base = m.b.inputs['Base Color'].links[0].from_socket
        r = m.n('VectorMath', operation='LENGTH', ins={0: m.n('CombineXYZ', ins={0: m.math('SUBTRACT', s[0], RING[0]), 1: m.math('SUBTRACT', s[1], RING[1])}).outputs[0]}).outputs[1]; r = m.math('ADD', r, m.rng(m.noise(m.obj(), 50, 3), .3, .7, -.0009, .0009)); d = m.math('ABSOLUTE', m.math('SUBTRACT', r, .0268)); k = m.math('MULTIPLY', m.rng(d, .0004, .0019, 1, 0), m.rng(m.noise(m.obj(), 38, 3), .36, .60, .2, 1.)); m.set('color', m.mix(k, base, (.13, .070, .028))); m.set('rough', .5)
    pg = Mat('pages', rough=.9); s = sep(pg, pg.obj()); w = pg.noise(pg.map(pg.obj(), (6, 6, 2600)), 1, 3); pg.set('color', pg.mix(pg.rng(w, .35, .65, 0, 1), (.72, .67, .56), (.42, .38, .30)))
    slab('back', NW, NL, .006, [(.0005, 0), (0, .0004), (0, .0017), (.0005, .0021)], cl, parent=N); slab('block', NW-.006, NL-.006, .004, [(0, .0021), (0, NT-.0021)], pg.m, parent=N, loc=(-.001, 0, 0)); slab('front', NW, NL, .006, [(.0005, NT-.0021), (0, NT-.0017), (0, NT-.0005), (.0005, NT)], cl, parent=N, rot=(0, math.radians(-.5 if new else -1.3), 0))
    sweep('spine', [(-NW/2+.0008, -NL/2+.001, NT/2), (-NW/2+.0008, 0, NT/2), (-NW/2+.0008, NL/2-.001, NT/2)], NT/2-.0002, .0022, cl, 12, 24, 2.6, (0, 0, 1), parent=N)
    el = plastic('elastic', (.012, .030, .032), .7); X = .006; sweep('band', [(X, -NL/2-.0009, NT/2), (X, -NL/2-.0004, NT+.0003), (X+.0004, 0, NT+.0009), (X-.0003, NL/2+.0004, NT+.0003), (X, NL/2+.0009, NT/2)], .0028, .0005, el, 60, 10, 4, (1, 0, 0), parent=N)
    return N
def pen(x, y, z, a, tilt=0.):
    P = empty('pen', (x, y, z), (0, math.radians(tilt), math.radians(a))); O['pen'] = P; bl = plastic('barrel', (.016, .017, .020), .42); st = Mat('nib', metal=1., color=(.55, .52, .47), rough=.27).m; q = dict(rot=(0, math.radians(90), 0), parent=P)
    lathe('barrel', [(.0032, -.034), (.0044, -.026), (.0046, .010), (.0046, .058), (.0042, .0605), (0, .0608)], bl, 40, **q); lathe('grip', [(.0033, -.034), (.0030, -.036), (.0011, -.0475), (.0006, -.049), (0, -.0492)], st, 40, **q); lathe('ring', [(.0046, .009), (.0049, .0094), (.0049, .0120), (.0046, .0124)], st, 40, **q); box('clip', (.024, -.0013, .0050), (.060, .0013, .0060), st, .0004, 3, parent=P); return P
def mug(x, y, z, a):
    M = place(empty('mug'), x, y, z, a); m = K.ceramic(); h = .058; ro, w = .0375, .0034
    lathe('cup', rnd([(0, .002), (.023, .002), (.0265, 0), (.031, .005), (ro, .026), (ro+.0005, h), (ro-w*.5, h+.0016), (ro-w, h), (ro-w-.0006, .026), (.024, .007), (0, .0062)], .004, 5), m, 128, parent=M)
    sweep('ear', [(ro-.001, 0, .048), (ro+.013, 0, .050), (ro+.021, 0, .036), (ro+.014, 0, .020), (ro-.002, 0, .015)], .0052, .0034, m, 60, 20, 2.3, parent=M)
    t = Mat('tea', color=(.060, .020, .006), rough=.05); lathe('tea', [(ro-w-.0004, .0402), (ro-w-.002, .0396), (0, .0396)], t.m, 96, parent=M); return M
def lamp_foot(x, y):
    b = Mat('brass', metal=1., color=(.42, .27, .11)); b.set('rough', b.rng(b.noise(b.obj(), 40, 4), .3, .7, .28, .46)); f = place(lathe('foot', rnd([(0, .013), (.012, .013), (.046, .010), (.052, .004), (.052, 0)], .003), b.m, 96), x, y, 0); sweep('stem', [(x, y, .012), (x, y, .1), (x, y, .24)], .0042, .0042, b.m, 12, 24); return f
def cable(pts, w=.0017, col=(.62, .60, .56)): return sweep('cable', pts, w, w, plastic('cable', col, .5), 420, 12, side=(0, 0, 1))
def envelope(x, y, z, a, w=.162, h=.114, c=(.70, .67, .60), window=False, tilt=0.):
    E = empty('env', (x, y, z), (math.radians(tilt), 0, math.radians(a))); p = sheet('envelope', c, .8); n = 24; u, v = np.meshgrid(np.linspace(-1, 1, n), np.linspace(-1, 1, n)); q = R.uniform(-1, 1, 4); Z = .0011*(q[0]*u*u+q[1]*v*v+.6*q[2]*u*v)+.0014*np.exp(-((1-np.abs(u))*6)**2)*0+.0011*(1-u**6)*(1-v**6); V = np.stack([u*w/2, v*h/2, Z], -1).reshape(-1, 3); V = np.vstack([V, V*[1, 1, 0]-[0, 0, .0002]]); F = [(i*n+j, i*n+j+1, i*n+n+j+1, i*n+n+j) for i in range(n-1) for j in range(n-1)]; edge = [j for j in range(n)]+[i*n+n-1 for i in range(1, n)]+[(n-1)*n+j for j in range(n-2, -1, -1)]+[i*n for i in range(n-2, 0, -1)]
    F += [(a_+n*n, b_+n*n, b_, a_) for a_, b_ in zip(edge, edge[1:]+edge[:1])]; mesh('env', V, F, p, parent=E)
    if window: g = Mat('film', color=(.50, .50, .49), rough=.12); slab('win', .078, .032, .005, [(0, .0008), (0, .0016)], g.m, parent=E, loc=(-.024, -.016, 0)); ink = plain(.10); [box('line', (-.054, -.012-.0055*i, .00162), (-.054+l, -.0104-.0055*i, .00166), ink, 0, parent=E) for i, l in enumerate((.034, .046, .027))]
    else: box('stamp', (w/2-.030, h/2-.032, .0011), (w/2-.009, h/2-.007, .0015), sheet('stamp', (.36, .10, .09)), .0002, parent=E)
    return E
def plain(v): return Mat('ink', color=(v, v, v*1.05), rough=.8).m
def lights_string():
    P = [(-.135, .205, .004), (-.100, .165, .004), (-.066, .150, .005), (-.040, .178, .004), (-.012, .205, .004), (.018, .186, .014), (.040, .215, .026), (.074, .205, .026), (.110, .190, .02), (.15, .21, .004)]; Q = spline(P, 200); sweep('wire', P, .0008, .0008, plastic('wire', (.010, .035, .016), .5), 300, 8, side=(0, 0, 1)); cols = ((1, .42, .12), (1, .05, .03), (.08, .75, .16), (.10, .22, 1), (1, .55, .16), (1, .10, .28))
    for i, k in enumerate(range(6, 200, 11)):
        p = Q[k]; d = R.normal(0, .0045, 2); q = (p[0]+d[0], p[1]+.004+d[1], p[2]+.0035); m = Mat('bulb', color=(.1, .1, .1)); m.set('Emission Color', cols[i % 6]); O.setdefault('bulbs', []).append(m.b.inputs['Emission Strength']); lathe('bulb', [(0, .0052), (.0016, .0042), (.0024, .0014), (.0022, -.0022), (.0016, -.004), (0, -.004)], m.m, 20, loc=q, rot=(R.uniform(-1.2, 1.2), R.uniform(-1.2, 1.2), 0))
def carton(x, y, a):
    B = place(empty('box'), x, y, 0, a); m = Mat('card', rough=.85); o = m.obj(); f = m.noise(m.map(o, (1, 1, .12)), 420, 4); fl = m.n('TexWave', bands_direction='X', ins={'Vector': o, 'Scale': 95., 'Distortion': .4}).outputs[1]; c = m.mix(m.rng(f, .35, .7, 0, 1), (.40, .26, .145), (.31, .195, .10)); sc = m.rng(m.noise(m.map(o, (1, 1, .5)), 32, 5, .7), .60, .72, 0, .35); m.set('color', m.mix(sc, c, (.52, .38, .24))); m.set('normal', m.bump(fl, .00004, .4, m.bump(m.noise(o, 24, 3), .0016, .3)))
    box('carton', (0, 0, .0004), (.30, .26, .24), m.m, .0022, 3, parent=B); tp = Mat('tape', color=(.36, .22, .10), rough=.22, spec=.6); tp.set('normal', tp.bump(tp.noise(tp.map(tp.obj(), (1, 1, 6)), 90, 3), .0004, .6)); box('tape', (.040, -.0004, .0002), (.088, .0008, .150), tp.m, 0, parent=B)
    ink = Mat('print', color=(.028, .024, .022), rough=.8).m
    for ax in (.118, .134): mesh('arrow', [(ax+a*.68, -.00025, .008+b*.68) for a, b in ((-.0032, 0), (.0032, 0), (.0032, .018), (.0078, .018), (0, .030), (-.0078, .018), (-.0032, .018))], [(0, 1, 2, 3, 4, 5, 6)], ink, smooth=False, parent=B)
    box('bar', (.111, -.00035, .0045), (.141, -.0001, .0058), ink, 0, parent=B); return B
def plant(x, y, s):
    b = set(D.objects); bpy.ops.import_scene.gltf(filepath=HERE+'/assets/plant/plant.gltf'); new = [o for o in D.objects if o not in b]; P = place(empty('plant'), x, y, 0, 35); P.scale = (s,)*3
    for o in new:
        if o.parent is None: o.parent = P
def opened(x, y, a):                                            # the notebook, open on a blank page
    N = place(empty('open'), x, y, 0, a); wipe = lambda m: (lambda u: m.math('SUBTRACT', 1., m.math('MULTIPLY', .95, m.math('MULTIPLY', m.rng(u, -.040, -.034, 0, 1), m.rng(u, -.008, -.002, 1, 0)))))(m.math('ADD', m.math('ADD', sep(m, m.obj())[0], m.math('MULTIPLY', sep(m, m.obj())[1], .5)), m.rng(m.noise(m.obj(), 60, 3), .3, .7, .034, .041))); slab('cover', NW*2+.014, NL+.007, .006, [(.0005, 0), (0, .0004), (0, .0017), (.0005, .0021)], cloth('cover', INK, wipe), parent=N)
    p = sheet('page', (.80, .765, .675)); e = Mat('leafs', rough=.9); w = e.noise(e.map(e.obj(), (6, 6, 2600)), 1, 3); e.set('color', e.mix(e.rng(w, .35, .65, 0, 1), (.72, .67, .56), (.42, .38, .30))); n = 48; W, L = NW-.004, NL-.007
    for sd, th in ((-1, .0036), (1, .0070)):
        u = np.linspace(0, 1, n); z = .0021+th*np.minimum(1, (1-np.exp(-u*9)))*(1+.32*np.exp(-((u-.17)/.12)**2))-.0009*u**3; prof = np.stack([sd*u*W, z], -1); vs = np.linspace(-1, 1, 9); V = [(px_, v*L/2, zz+(.0009*v*v*u_ if sd > 0 else .0005*v*u_)) for v in vs for (px_, zz), u_ in zip(prof, u)]; F = [(i*n+j, i*n+j+1, i*n+n+j+1, i*n+n+j)[::sd] for i in range(8) for j in range(n-1)]; mesh('page', V, F, p, parent=N)
        for v in (-1, 1): mesh('edge', [(q[0], v*L/2, q[1]+(.0009*u_ if sd > 0 else .0005*v*u_)) for q, u_ in zip(prof, u)]+[(q[0], v*L/2, .0021) for q in prof], [(j, j+1, n+j+1, n+j) for j in range(n-1)], e.m, parent=N)
        mesh('edge', [(sd*W, v*L/2, z[-1]+(.0009*v*v if sd > 0 else .0005*v)) for v in vs]+[(sd*W, v*L/2, .0021) for v in vs], [(j, j+1, 10+j, 9+j) for j in range(8)], e.m, parent=N)
    return N

# ---------------------------------------------------------------- a year
RING = (-.014, -.012)
def build(state, ui, spp=64, scale=100, phone_in=True):
    global R; R = np.random.default_rng(3)
    for c in (D.objects, D.meshes, D.materials, D.lights, D.cameras, D.worlds): [c.remove(x) for x in list(c)]
    O.clear(); new = state in ('2026', 'tonight'); wd = wood(state); right, back = (.064, .262) if new else (.21, .275)
    box('table', (-.24, -.16, -.024), (right, back, 0), wd, .0022 if new else .0035, 4); box('wall', (-2, .34, -.7), (2, .44, 1.8), paint('wall', (.40, .36, .31) if new else (.36, .37, .38), .85, .0008, 90), 0); box('floor', (-2, -1.8, -.72), (2, .34, -.70), paint('floor', (.16, .11, .075), .6), 0)
    if phone_in: phone(ui)
    if state == '2022': lamp_foot(-.072, .172); notebook(.066, .152, 0, -11, new=True); pen(-.012, .128, .0046, 62)
    if state == '2023': lamp_foot(-.072, .172); notebook(.066, .152, 0, -11, ring=True); mug(.076, .121, NT, -52); pen(-.018, .132, .0046, 80)
    if state == '2024':
        notebook(.066, .152, 0, -11, ring=True); envelope(.093, .178, NT+.0008, 9, window=True); envelope(.080, .205, NT+.0036, -21, c=(.52, .40, .26), tilt=1); envelope(-.055, .200, .0006, 24, .15, .105, (.74, .72, .68), tilt=0); lights_string()
        cable([(-.12, .07, .002), (-.075, .098, .002), (-.040, .090, .002), (-.030, .118, .002), (-.056, .132, .0035), (-.074, .112, .005), (-.050, .094, .0055), (-.016, .104, .002), (.004, .128, .002), (-.012, .146, .002), (-.034, .136, .0052), (-.020, .112, .0056), (.014, .098, .002), (.030, .090, .002)]); pg = plastic('plug', (.64, .62, .58), .42); box('plug', (.026, .0855, .0002), (.044, .0945, .0052), pg, .0018, 4, rot=(0, 0, math.radians(-14)), loc=(-.021, .009, 0)); box('tip', (.043, .0868, .0014), (.0505, .0930, .0040), Mat('tip', metal=1., color=(.6, .6, .6), rough=.3).m, .0010, 4, rot=(0, 0, math.radians(-14)), loc=(-.021, .009, 0))
    if state == '2025': carton(-.108, .136, -7)
    if new: plant(-.052, .128, .285) if state == '2026' else None
    if state == '2026': notebook(.056, .154, 0, -7, dusty=lambda m: m.math('MULTIPLY', .55, 1.)); pen(-.010, .118, .0046, 74)
    if state == 'tonight': opened(.040, .166, -9); pen(-.002, .148, .0106, 48)
    # lights. Each is rendered alone and balanced in comp.py
    def L(n, kind, loc, size, **k): l = D.lights.new(n, kind); l.energy = 1; o = D.objects.new(n, l); S.collection.objects.link(o); o.location = loc; O.setdefault('L', {})[n] = o; [setattr(l, a, b) for a, b in k.items()]; setattr(l, 'shadow_soft_size' if kind != 'AREA' else 'size', size); return o
    aim = lambda o, p: setattr(o, 'rotation_euler', (Vector(p)-o.location).to_track_quat('-Z', 'Y').to_euler())
    L('lamp', 'POINT', (-.205, .165, .30) if not new else (-.36, .12, .36), .04)
    w = L('window', 'AREA', (-.9, .15, .75), .8); aim(w, (0, .05, 0))
    # a flat phone barely lights its own table; this soft panel stands in for the light that comes back off the room
    g = L('screen', 'AREA', (0, 0, .055), .07, shape='RECTANGLE', size_y=.15); g.visible_camera = g.visible_glossy = False
    if state == '2025':                                         # a street lamp through half-closed blinds
        s = L('street', 'SPOT', (-1.75, .20, 1.45), .014, spot_size=math.radians(40)); aim(s, (0, .06, 0)); sl = plastic('slat', (.5, .5, .5)); d = (Vector((0, .06, 0))-s.location).normalized(); q = d.to_track_quat('-Z', 'Y').to_matrix() @ Matrix.Rotation(math.radians(62), 3, 'Z'); B = empty('blind', s.location+d*1.5, q.to_euler()); [box('slat', (-.7, i*.034-.0095, -.001), (.7, i*.034+.0095, .001), sl, 0, parent=B) for i in range(-14, 15)]
    S.world = wo = D.worlds.new('w'); wo.use_nodes = True; O['bg'] = bg = next(n for n in wo.node_tree.nodes if n.type == 'BACKGROUND'); bg.inputs[0].default_value = (1, 1, 1, 1)
    camera(); K.setup(spp, scale); S.render.resolution_x, S.render.resolution_y = C.W, C.H; S.cycles.max_bounces = 6; S.cycles.diffuse_bounces = 3; S.cycles.glossy_bounces = 3; S.cycles.shading_system = True
def light(n):
    for k, o in O['L'].items(): o.hide_render = k != n
    O['bg'].inputs[1].default_value = 1. if n == 'room' else 0.
    if 'glow' in O: O['glow'].outputs[0].default_value = 1. if n == 'screen' else 0.
    for b in O.get('bulbs', []): b.default_value = 1. if n == 'bulbs' else 0.
LIGHTS = {'2022': ('lamp', 'window', 'room', 'screen'), '2023': ('lamp', 'window', 'room', 'screen'), '2024': ('bulbs', 'window', 'room', 'screen'), '2025': ('street', 'window', 'room', 'screen'), '2026': ('lamp', 'window', 'room', 'screen'), 'tonight': ('lamp', 'window', 'room', 'screen')}

# ---------------------------------------------------------------- the lens: 50 mm, phone held in focus by a tilted focal plane that lets go beyond it
OSL = '''shader lens(output point position = 0, output vector direction = 0, output color throughput = 1) {
  vector cx = %s, cy = %s, cz = %s; point org = %s; float k = %f, asp = %f, pz = %f, D = %f, rad = .006;
  vector r = camera_shader_raster_position(); vector l = camera_shader_random_sample();
  float x = (r[0]-.5)*k, y = (r[1]-.5)*k*asp; vector d = cx*x+cy*y+cz;                 /* world space, unit depth */
  float tp = (pz-org[2])/d[2]; point h = org+d*tp; vector q = vector(max(abs(h[0])-.037, 0), max(abs(h[1])-.080, 0), 0); float w = smoothstep(0., .075, length(q)); float t = mix(tp, D, w);
  float a = M_2PI*l[0], s = rad*sqrt(l[1]); position = point(cos(a)*s, sin(a)*s, 0); direction = normalize(vector(x*t, y*t, t)-position);
}'''
def camera():
    c = D.cameras.new('cam'); o = D.objects.new('cam', c); S.collection.objects.link(o); S.camera = o; M = Matrix([[*map(float, r)] for r in np.stack([C.RIGHT, C.UP, -C.FWD], 1)]).to_4x4(); M.translation = Vector(C.CAM); o.matrix_world = M; c.clip_start = .005
    v3 = lambda q: 'vector(%.9f, %.9f, %.9f)' % tuple(q); t = D.texts.get('lens.osl') or D.texts.new('lens.osl'); t.clear(); t.write(OSL % (v3(C.RIGHT), v3(C.UP), v3(C.FWD), v3(C.CAM), C.SENS/C.LENS, C.H/C.W, C.PT, C.DIST)); c.type = 'CUSTOM'; c.custom_mode = 'INTERNAL'; c.custom_shader = t
    from cycles import osl; ok, _, code, h = osl.update_internal_script(lambda k, m: print(k, m), t); assert ok and code, 'lens did not compile'; c.custom_bytecode, c.custom_bytecode_hash = code, h
