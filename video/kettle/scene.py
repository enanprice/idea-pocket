"""The kitchen, in metres. x right, y into the wall, z up; worktop is z = 0. build() makes it, pose() moves the parts that move, light() picks one light."""
import bpy, math, os, numpy as np
from mathutils import Vector, Matrix, Euler
A = os.path.dirname(os.path.abspath(__file__))+'/assets/'; rng = np.random.default_rng(5)
from scene_const import OVER, W, H, WALL, WIN, CAM, AIM, LAMP
KX, KY, YAW = -.058, 0., math.radians(-14); MX, MY = .131, -.045
S = bpy.context.scene; D = bpy.data; O = {}
sm = lambda a, b, x: (lambda t: t*t*(3-2*t))(np.clip((x-a)/(b-a), 0, 1))

# ---------------------------------------------------------------- materials
class Mat:
    def __init__(s, name, **k):
        s.m = D.materials.new(name); s.m.use_nodes = True; s.t = s.m.node_tree; s.b = next(n for n in s.t.nodes if n.type == 'BSDF_PRINCIPLED'); s.out = next(n for n in s.t.nodes if n.type == 'OUTPUT_MATERIAL')
        for a, v in k.items(): s.set(a.replace('_', ' '), v)
    def set(s, a, v):
        a = {'color': 'Base Color', 'rough': 'Roughness', 'metal': 'Metallic', 'spec': 'Specular IOR Level', 'normal': 'Normal', 'aniso': 'Anisotropic', 'sss': 'Subsurface Weight', 'coat': 'Coat Weight', 'coatrough': 'Coat Roughness', 'trans': 'Transmission Weight'}.get(a, a); i = s.b.inputs[a]
        if hasattr(v, 'links') or isinstance(v, bpy.types.NodeSocket): s.t.links.new(v, i)
        else: i.default_value = (*v, 1) if isinstance(v, tuple) and len(v) == 3 and i.type == 'RGBA' else v
    def n(s, kind, **k):
        x = s.t.nodes.new('ShaderNode'+kind); ins = k.pop('ins', {})
        for a, v in k.items(): setattr(x, a, v)
        for a, v in ins.items():
            i = x.inputs[a]
            if isinstance(v, bpy.types.NodeSocket): s.t.links.new(v, i)
            else: i.default_value = (*v, 1) if isinstance(v, tuple) and len(v) == 3 and i.type == 'RGBA' else v
        return x
    def math(s, op, a, b=0., c=0., clamp=False): return s.n('Math', operation=op, use_clamp=clamp, ins={0: a, 1: b, 2: c}).outputs[0]
    def rng(s, v, a, b, c, d): return s.n('MapRange', ins={0: v, 1: a, 2: b, 3: c, 4: d}).outputs[0]
    def mix(s, f, a, b, mode='MIX'): return s.n('Mix', data_type='RGBA', blend_type=mode, ins={0: f, 6: a, 7: b}).outputs[2]
    def pos(s): return s.n('NewGeometry').outputs['Position']
    def obj(s): return s.n('TexCoord').outputs['Object']
    def uv(s): return s.n('TexCoord').outputs['UV']
    def map(s, v, scale=(1, 1, 1), loc=(0, 0, 0), rot=(0, 0, 0)): return s.n('Mapping', ins={'Vector': v, 'Scale': scale, 'Location': loc, 'Rotation': rot}).outputs[0]
    def img(s, f, v, data=True, ext='REPEAT'):
        x = s.n('TexImage', image=D.images.load(A+f, check_existing=True), extension=ext, ins={'Vector': v}); x.image.colorspace_settings.name = 'Non-Color' if data else 'sRGB'; return x.outputs[0]
    def rgb(s, c): return s.n('SeparateColor', ins={0: c}).outputs
    def noise(s, v, sc, det=4, r=.55): return s.n('TexNoise', ins={'Vector': v, 'Scale': sc, 'Detail': det, 'Roughness': r}).outputs[0]
    def bump(s, h, dist, st=1., nrm=None): return s.n('Bump', ins={'Height': h, 'Distance': dist, 'Strength': st, **({'Normal': nrm} if nrm else {})}).outputs[0]

def steel(name, uv=True, base=.17):
    m = Mat(name, metal=1., color=(.60, .575, .545)); c = m.uv() if uv else m.map(m.obj(), (5, 5, 5))
    p, l, b = m.rgb(m.img('steel.png', c))[:3]; q = m.rgb(m.img('steel2.png', c)); big = m.noise(m.obj(), 14, 3)
    ro = m.math('ADD', m.rng(big, .3, .7, base-.03, base+.05), m.math('MULTIPLY', p, .24)); ro = m.math('ADD', ro, m.math('MULTIPLY', l, .4)); m.set('rough', m.math('ADD', ro, m.math('MULTIPLY', b, .06)))
    m.set('metal', m.rng(l, .15, .9, 1, .25)); col = m.mix(m.math('MULTIPLY', p, .42), (.60, .575, .545), (.40, .37, .33)); m.set('color', m.mix(m.rng(l, .05, .9, 0, .85), col, (.66, .64, .60)))
    if uv: m.set('aniso', .55); m.t.links.new(m.n('Tangent', direction_type='RADIAL', axis='Z').outputs[0], m.b.inputs['Tangent'])
    n = m.bump(b, .00001, .5); n = m.bump(q[0], .00003, .6, n); n = m.bump(l, .00012, .7, n); m.set('normal', m.bump(m.noise(m.obj(), 22, 1), .0011, .35, n)); return m.m      # last: the slight pressing unevenness that wobbles reflections
def plastic(name, c, ro=.38, gr=.00006):
    m = Mat(name, spec=.5); g = m.rgb(m.img('grime.png', m.map(m.obj(), (9, 9, 9)))); o = m.obj(); du = m.noise(o, 260, 3)
    m.set('rough', m.math('ADD', m.rng(g[0], .2, .8, ro-.1, ro+.12), m.math('MULTIPLY', g[1], .1))); m.set('color', m.mix(m.rng(du, .6, .78, 0, .05), c, (.42, .38, .33))); m.set('normal', m.bump(m.noise(o, 1700, 2), gr, .7)); return m.m
def paint(name, c, ro=.45, amt=.0005, sc=60):
    m = Mat(name); o = m.pos(); g = m.noise(o, 7, 5); m.set('color', m.mix(m.rng(g, .35, .75, 0, .35), c, tuple(x*y for x, y in zip(c, (.80, .77, .70))))); m.set('rough', m.rng(g, .3, .7, ro-.08, ro+.1)); m.set('normal', m.bump(m.noise(o, sc, 5), amt, .5)); return m.m
def worktop():
    m = Mat('worktop', spec=.4); p = m.pos(); c = m.map(p, (1/1.2,)*3, (.13, .47, 0)); k = m.rgb(m.img('counter.png', m.map(p, (1/1.2, 1/1.2, 1), (.5, .7/1.2, 0)), ext='EXTEND'))
    d = m.img('oak_diff.jpg', c, False); d = m.n('Gamma', ins={0: d, 1: 1.95}).outputs[0]; d = m.n('HueSaturation', ins={'Hue': .518, 'Saturation': .80, 'Value': 1.62, 'Color': d}).outputs[0]; d = m.mix(m.math('MULTIPLY', k[1], .22), d, m.mix(.55, d, (.52, .43, .33))); d = m.mix(m.math('MULTIPLY', k[0], 1., clamp=True), d, (.055, .024, .009)); d = m.mix(m.math('MULTIPLY', k[2], .45), d, (.10, .055, .03))
    wet = m.noise(p, 3.2, 5, .6); d = m.mix(m.rng(wet, .5, .75, 0, .16), d, (.09, .05, .027)); m.set('color', d); ro = m.rng(m.img('oak_rough.jpg', c), .2, .8, .30, .56); m.set('rough', m.math('ADD', m.math('ADD', ro, m.math('MULTIPLY', k[1], .16)), m.math('MULTIPLY', k[0], -.12)))
    nm = m.n('NormalMap', ins={'Color': m.img('oak_nor.jpg', c), 'Strength': 1.}).outputs[0]; n = m.bump(m.math('SUBTRACT', 1., k[2]), .00025, .6, nm); m.set('normal', m.bump(m.noise(p, 9, 3), .0012, .35, n)); return m.m
def tile():
    m = Mat('tile', spec=.5, coat=.35, coatrough=.10); i = m.n('Attribute', attribute_name='tone').outputs['Fac']; p = m.pos(); c = m.mix(i, (.60, .575, .52), (.70, .69, .66)); po = m.noise(p, 36, 6, .65); c = m.mix(m.rng(po, .42, .8, 0, .55), c, (.50, .46, .38)); m.set('color', m.mix(m.rng(m.noise(p, 520, 2), .71, .78, 0, .5), c, (.2, .15, .1)))
    m.set('rough', m.rng(m.noise(p, 11, 4), .3, .75, .17, .36)); n = m.bump(m.noise(p, 34, 2), .0030, .22); m.set('normal', m.bump(m.noise(p, 210, 2), .0002, .5, n)); m.t.links.new(n, m.b.inputs['Coat Normal']); return m.m
def ceramic():
    m = Mat('mug', spec=.5); o = m.obj(); z = m.n('SeparateXYZ', ins={0: o}).outputs[2]; f = m.noise(o, 420, 2, .4); c = m.mix(m.rng(m.noise(o, 16, 4), .35, .7, 0, .5), (.66, .61, .52), (.58, .51, .41)); c = m.mix(m.rng(f, .67, .73, 0, .85), c, (.13, .075, .035))
    raw = m.rng(m.math('ADD', z, m.rng(m.noise(o, 30, 3), .3, .7, -.0022, .0022)), .0125, .0135, 1, 0); lip = m.rng(m.math('ADD', z, m.rng(m.noise(o, 45, 3), .3, .7, -.0015, .0015)), .0842, .0862, 0, .75); c = m.mix(lip, c, (.30, .19, .10)); m.set('color', m.mix(raw, c, (.40, .27, .17))); m.set('rough', m.mix(raw, (.17,)*3, (.8,)*3)); m.set('normal', m.bump(m.noise(o, 38, 3), .0014, .35, m.bump(raw, .0004, .6))); return m.m
def paper(name, c, fibre=.5):
    m = Mat(name, rough=.9, sss=.0); o = m.obj(); f = m.noise(m.map(o, (1, 1, .35)), 900, 4); m.set('color', m.mix(m.rng(f, .4, .7, 0, fibre), c, tuple(x*.72 for x in c))); m.set('normal', m.bump(f, .00018, .6)); return m.m
def plain(name, c, ro=.8): return Mat(name, color=c, rough=ro).m
def glass():
    m = Mat('pane'); t = m.n('BsdfTransparent', ins={0: (.93, .95, .94)}); g = m.n('BsdfGlossy', ins={'Color': (1, 1, 1), 'Roughness': .015, 'Normal': m.bump(m.noise(m.pos(), 5, 1), .002, .3)}); d = m.n('BsdfDiffuse', ins={0: (.5, .48, .44)}); fr = m.n('Fresnel', ins={'IOR': 1.45}).outputs[0]
    k = m.rgb(m.img('grime.png', m.map(m.n('CombineXYZ', ins={0: m.n('SeparateXYZ', ins={0: m.pos()}).outputs[0], 1: m.n('SeparateXYZ', ins={0: m.pos()}).outputs[2]}).outputs[0], (2.6, 2.6, 1)))); a = m.n('MixShader', ins={0: fr, 1: t.outputs[0], 2: g.outputs[0]}); b = m.n('MixShader', ins={0: m.math('MULTIPLY', k[1], .06), 1: a.outputs[0], 2: d.outputs[0]}); m.t.links.new(b.outputs[0], m.out.inputs[0]); return m.m

# ---------------------------------------------------------------- shapes
def mesh(name, v, f, mat, uv=None, smooth=True, loc=None, rot=None, parent=None, sharp=None):
    me = D.meshes.new(name); me.from_pydata([tuple(map(float, p)) for p in v], [], [tuple(map(int, q)) for q in f]); me.validate()
    if uv is not None: l = me.uv_layers.new(); l.data.foreach_set('uv', np.asarray([uv[i][j] for i, q in enumerate(f) for j in range(len(q))], 'f4').ravel())
    if smooth: me.polygons.foreach_set('use_smooth', [True]*len(me.polygons))
    o = D.objects.new(name, me); S.collection.objects.link(o); me.materials.append(mat)
    if sharp: me.set_sharp_from_angle(angle=math.radians(sharp))
    if loc is not None: o.location = loc
    if rot is not None: o.rotation_euler = rot
    if parent: o.parent = parent
    return o
def lathe(name, prof, mat, n=192, bend=None, **k):              # prof: (radius, z); bend(theta, r, z) -> r, z
    th = np.arange(n)/n*2*np.pi; v, f, uv = [], [], []; P = len(prof); z0, z1 = min(p[1] for p in prof), max(p[1] for p in prof)
    for r, z in prof:
        a, b = bend(th, np.full(n, r), np.full(n, z)) if bend else (np.full(n, r), np.full(n, z)); v += list(zip(a*np.cos(th), a*np.sin(th), b))
    for i in range(P-1):
        for j in range(n): J = (j+1) % n; f.append((i*n+j, i*n+J, (i+1)*n+J, (i+1)*n+j)); a, b = [(prof[q][1]-z0)/(z1-z0+1e-9) for q in (i, i+1)]; uv.append(((j/n, a), ((j+1)/n, a), ((j+1)/n, b), (j/n, b)))
    return mesh(name, v, f, mat, uv, **k)
def rnd(pts, r, n=5):                                           # round the corners of a profile
    out = []
    for i, p in enumerate(pts):
        if i in (0, len(pts)-1): out.append(p); continue
        p, a, b = map(np.array, (p, pts[i-1], pts[i+1])); R = r[i] if isinstance(r, (list, tuple)) else r; u, w = a-p, b-p; lu, lw = np.hypot(*u), np.hypot(*w); k = min(R, lu*.45, lw*.45); s, e = p+u/lu*k, p+w/lw*k
        out += [tuple((1-t)**2*s+2*t*(1-t)*p+t*t*e) for t in np.linspace(0, 1, n)]
    return out
def spline(P, n):
    P = np.array(P, float); P = np.vstack([2*P[0]-P[1], P, 2*P[-1]-P[-2]]); o = []
    for t in np.linspace(0, len(P)-3-1e-6, n): i = int(t); u = t-i; a, b, c, d = P[i:i+4]; o.append(.5*(2*b+(c-a)*u+(2*a-5*b+4*c-d)*u*u+(3*b-a-3*c+d)*u**3))
    return np.array(o)
def sweep(name, path, w, h, mat, n=96, k=28, pw=2., side=(0, 1, 0), **kw):    # superellipse section, w along side, h across it
    C = spline(path, n); T = np.gradient(C, axis=0); T /= np.linalg.norm(T, axis=1)[:, None]; a = np.arange(k)/k*2*np.pi; e = lambda q: np.sign(q)*np.abs(q)**(2/pw); v, f = [], []; s = np.array(side, float); fw = w if callable(w) else lambda t: w; fh = h if callable(h) else lambda t: h
    for i, (c, t) in enumerate(zip(C, T)): B = s-t*(s@t); B /= np.linalg.norm(B); N = np.cross(t, B); u = i/(n-1); v += [c+B*x*fw(u)+N*y*fh(u) for x, y in zip(e(np.cos(a)), e(np.sin(a)))]
    f = [(i*k+j, i*k+(j+1) % k, (i+1)*k+(j+1) % k, (i+1)*k+j) for i in range(n-1) for j in range(k)]; f += [tuple(range(k))[::-1], tuple(range((n-1)*k, n*k))]; return mesh(name, v, f, mat, **kw)
def box(name, a, b, mat, bev=.002, seg=3, **k):
    v = [(x, y, z) for x in (a[0], b[0]) for y in (a[1], b[1]) for z in (a[2], b[2])]; o = mesh(name, v, [(0, 1, 3, 2), (4, 6, 7, 5), (0, 4, 5, 1), (2, 3, 7, 6), (0, 2, 6, 4), (1, 5, 7, 3)], mat, **k)
    if bev: m = o.modifiers.new('b', 'BEVEL'); m.width = bev; m.segments = seg; m.harden_normals = True
    return o
def empty(n, loc=(0, 0, 0), rot=(0, 0, 0), parent=None): o = D.objects.new(n, None); S.collection.objects.link(o); o.location = loc; o.rotation_euler = rot; o.parent = parent; return o

# ---------------------------------------------------------------- the room
def room():
    wallm = paint('plaster', (.62, .59, .53), .75, .0008, 90); white = paint('gloss', (.72, .70, .65), .32, .0004, 34); L, R, B, T = WIN; y = WALL
    X0, X1, Y0, Z0, Z1 = -1.9, 1.6, -3.6, -.9, 1.5; th = .13
    for a, b in [((X0, y, Z0), (L, y+th, Z1)), ((R, y+.008, Z0), (X1, y+th, Z1)), ((L, y+.008, Z0), (R, y+th, B)), ((L, y, T), (R, y+th, Z1))]: box('wall', a, b, wallm, .003)
    box('sill', (L-.02, y-.022, B-.018), (R+.018, y+.12, B+.004), white, .005, 4)
    # sash frame, slightly out of true
    fy = y+.085; bars = [((L, B), (L+.05, T)), ((R-.045, B-.01), (R+.012, T+.01)), ((L, B-.012), (R+.01, B+.055)), ((L, T-.05), (R+.01, T+.012)), ((-.40, B), (-.375, T)), ((-.80, B), (-.775, T)), ((L, .515), (R, .537)), ((L, .90), (R, .922))]
    for i, ((a, c), (b, d)) in enumerate(bars): box('bar', (a, fy-.02-.0004*i, c), (b, fy+.02, d), white, .004, 3).rotation_euler = (0, rng.normal(0, .0012), 0)
    mesh('pane', [(L, fy+.004, B), (R, fy+.004, B), (R, fy+.004, T), (L, fy+.004, T)], [(0, 1, 2, 3)], glass(), smooth=False)
    # dim room behind the camera, which the steel sees
    dark = paint('cupboard', (.13, .17, .16), .5, .0003); floor = plain('floor', (.16, .11, .075), .5); rw = paint('roomwall', (.46, .42, .36), .85)
    box('floor', (X0, Y0, Z0-.05), (X1, y, Z0), floor, 0); box('ceil', (X0, Y0, Z1), (X1, y, Z1+.05), rw, 0); box('left', (X0-.1, Y0, Z0), (X0, y, Z1), rw, 0); box('right', (X1, Y0, Z0), (X1+.1, y, Z1), rw, 0)
    g = (-1.25, -.45, -.85, 1.15)                               # garden door in the far wall
    for a, b in [((X0, Z0), (g[0], Z1)), ((g[1], Z0), (X1, Z1)), ((g[0], g[3]), (g[1], Z1)), ((g[0], Z0), (g[1], g[2]))]: box('far', (a[0], Y0-.12, a[1]), (b[0], Y0, b[1]), rw, 0)
    for a, b in [((g[0], g[2]), (g[0]+.07, g[3])), ((g[1]-.07, g[2]), (g[1], g[3])), ((g[0], g[3]-.07), (g[1], g[3])), ((g[0], .1), (g[1], .16)), ((-.87, g[2]), (-.83, g[3]))]: box('dbar', (a[0], Y0-.08, a[1]), (b[0], Y0-.03, b[1]), white, .004)
    for i in range(4): box('tall', (.15+i*.36, Y0+.02, Z0+.08), (.50+i*.36, Y0+.6, 1.05), dark, .004)
    box('table', (-.9, -2.5, -.16), (.5, -1.8, -.12), floor, .004); box('chair', (-.2, -1.72, -.4), (.2, -1.68, .12), dark, .01)
    # worktop and the shadow line under it
    box('worktop', (-1.6, -.62, -.038), (1.5, y+.006, 0), worktop(), .004, 4); box('units', (-1.6, -.58, Z0), (1.5, y, -.04), dark, .002)
    sweep('sealant', [(-1.5, y-.001, .0005), (0, y-.0016, .0008), (1.4, y-.001, .0004)], .0035, .0035, plastic('silicone', (.52, .49, .42), .4), 80, 10, side=(0, 0, 1))
    # tiles: every one set by hand
    v, f, tone, G, t0 = [], [], [], .1024, .0982; tm = tile(); gro = Mat('grout', rough=.95); p = gro.pos(); gro.set('color', gro.mix(gro.rng(gro.noise(p, 18, 5), .3, .75, 0, 1), (.42, .39, .33), (.20, .165, .12))); gro.set('normal', gro.bump(gro.noise(p, 500, 3), .0006, .8))
    box('grout', (R, y+.0012, 0), (X1, y+.012, Z1), gro.m, 0); box('grout', (L-.6, y+.0012, 0), (R+.001, y+.012, B-.017), gro.m, 0)
    def one(cx, cz, w, h):
        n = 7; s = np.linspace(-1, 1, n); e = np.array([-1, -.982, -.93, 0, .93, .982, 1]); dz = np.array([-.0042, -.0012, 0, .00035, 0, -.0012, -.0042]); ta, tb = rng.normal(0, .0055, 2); of = rng.normal(0, .0005); ro = rng.normal(0, .004); k = len(v); q = rng.random(); wob = rng.normal(0, .00035, (4, n))
        for i in range(n):
            for j in range(n):
                X, Z = e[j]*w/2+wob[0, i]+wob[1, j]*.3, e[i]*h/2+wob[2, j]+wob[3, i]*.3; v.append((cx+X-Z*ro, y-.0035-of-min(dz[i], dz[j], key=lambda c: c)-X*ta-Z*tb if False else y-.0035-of-(dz[i] if dz[i] < dz[j] else dz[j])-X*ta-Z*tb, cz+Z+X*ro)); tone.append(q)
        f.extend((k+i*n+j, k+i*n+j+1, k+(i+1)*n+j+1, k+(i+1)*n+j) for i in range(n-1) for j in range(n-1))
    for r_ in range(15):
        z = .003+G*(r_+.5)
        for c_ in range(-12, 17):
            x = R+G*(c_+.5)+.001; 
            if x > X1: continue
            if x > R: one(x+rng.normal(0, .0005), z+rng.normal(0, .0005), t0, t0)
            elif r_ == 0: one(x, .034, t0, .058)
    o = mesh('tiles', v, f, tm); at = o.data.attributes.new('tone', 'FLOAT', 'POINT'); at.data.foreach_set('value', tone)

# ---------------------------------------------------------------- the kettle
def kettle():
    K = O['kettle'] = empty('kettle', (KX, KY, 0), (0, 0, YAW)); st = steel('steel'); blk = plastic('black', (.011, .011, .012), .34); gap = plain('gap', (.004, .004, .004), .9)
    lathe('base', rnd([(0, .0165), (.055, .0165), (.0835, .0155), (.0855, .003), (.080, .0012), (0, .0012)], [0, 0, .004, .002, .001, 0]), blk, parent=K); lathe('neck', [(.066, .012), (.066, .024)], gap, parent=K)
    zs = np.r_[.0195, .0199, .0207, .022, .0245, .028, np.linspace(.034, .214, 84), .2155]; R = np.interp(zs, [.0195, .0199, .0207, .022, .0245, .028, .034, .08, .13, .18, .2155], [.0700, .0742, .0762, .0775, .0784, .0787, .0788, .0772, .0736, .0690, .0655])
    from scipy.ndimage import gaussian_filter1d; R[7:] = gaussian_filter1d(np.r_[R[7:], [R[-1]-.0006*i for i in range(1, 9)]], 4)[:len(R)-7]
    def beak(t, r, z): t = (t+np.pi) % (2*np.pi)-np.pi; a = sm(.128, .216, z)**1.35; g = np.exp(-np.abs(t/(.50-.10*a))**1.75); return r+.036*a*g, z+.0065*g*sm(.17, .2155, z)
    b = lathe('body', list(zip(R, zs)), st, 384, beak, parent=K); m = b.modifiers.new('s', 'SOLIDIFY'); m.thickness = .0009; m.offset = -1; m.use_rim = True; m = b.modifiers.new('b', 'BEVEL'); m.width = .0003; m.segments = 2; m.limit_method = 'ANGLE'
    lathe('band', rnd([(.0772, .0195), (.0797, .0196), (.0800, .0275), (.0786, .0286)], .001), blk, parent=K); lathe('deck', [(.066, .197), (0, .197)], gap, parent=K)
    LID = O['lid'] = empty('lid', (0, 0, .2125), parent=K); lathe('gasket', [(.0628, -.006), (.0634, -.001), (.0634, .0012), (.0600, .0016)], blk, parent=LID)
    lathe('lidtop', rnd([(.0622, .0008), (.0626, .0026), (.0600, .0052), (.048, .0085), (.030, .0106), (.0, .0112)], [0, .0012, .004, .01, .01, 0]), st, parent=LID)
    lathe('knob', rnd([(.0095, .009), (.0088, .0165), (.0160, .0205), (.0165, .0255), (.0140, .0283), (0, .0290)], [0, .003, .002, .002, .004, 0]), blk, 72, parent=LID)
    flare = lambda t, a, b: a+b*(np.exp(-(t/.07)**2)+np.exp(-((1-t)/.05)**2))
    sweep('handle', [(-.0560, 0, .2020), (-.0800, 0, .2160), (-.1080, 0, .2235), (-.1340, 0, .2140), (-.1445, 0, .1850), (-.1430, 0, .1450), (-.1350, 0, .1050), (-.1215, 0, .0740), (-.1010, 0, .0560), (-.0770, 0, .0500)], lambda t: flare(t, .0118, .0045), lambda t: flare(t, .0082+.0016*math.sin(t*3.1), .0035), blk, 150, 40, 2.7, parent=K)
    sweep('grip', [(-.1505, 0, .196), (-.1518, 0, .160), (-.1462, 0, .118)], .0068, .0016, plastic('rubber', (.045, .045, .046), .62, .0002), 40, 20, 2.6, parent=K)
    for z, x in ((.2045, -.064), (.0500, -.0790)): lathe('collar', rnd([(.0, .0), (.0175, .0), (.0178, .0035), (.0150, .0048), (0, .005)], .001), st, 64, parent=K, loc=(x, 0, z), rot=(0, -math.pi/2, 0))
    # hinged switch at the foot of the handle
    box('housing', (-.1290, -.0112, .0445), (-.0930, .0112, .0600), blk, .0045, 4, parent=K, rot=(0, 0, 0)); SW = O['switch'] = empty('switch', (-.1210, 0, .0520), parent=K)
    sweep('paddle', [(.004, 0, 0), (-.012, 0, .0012), (-.030, 0, .0008), (-.0400, 0, -.0020)], lambda t: .0100-.0012*t**3, lambda t: .0040-.0010*t, plastic('red', (.21, .016, .012), .38), 30, 28, 3., parent=SW)
    # cable from the base, behind the mug, up to the socket
    sweep('cable', [(-.02, .078, .0085), (.02, .125, .0060), (.075, .150, .0036), (.135, .128, .0036), (.190, .150, .0036), (.232, .215, .0036), (.236, .272, .006), (.226, .296, .035), (.2205, .293, .085), (.2190, .2935, .125)], .0033, .0033, plastic('cable', (.022, .022, .022), .5), 260, 14, side=(.13, .2, 1))
    pl = plastic('socket', (.68, .665, .62), .28, .00002); cx, cz = .2190, .1700; box('plate', (cx-.043, WALL-.0135, cz-.043), (cx+.043, WALL-.003, cz+.043), pl, .0042, 5).rotation_euler = (0, .012, 0)
    for sx in (-.0302, .0302): lathe('screw', rnd([(0, .0), (.0034, 0), (.0032, .0009), (0, .0013)], .0004), st, 32, loc=(cx+sx, WALL-.0133, cz), rot=(math.pi/2, 0, 0))
    box('rocker', (cx+.0115, WALL-.0172, cz+.016), (cx+.0235, WALL-.012, cz+.033), pl, .0013, 3).rotation_euler = (0, 0, 0); box('neon', (cx+.0125, WALL-.0174, cz+.0295), (cx+.0225, WALL-.014, cz+.0325), plastic('neon', (.45, .03, .02), .3), .0004)
    box('plug', (cx-.0250, WALL-.0215, cz-.0390), (cx+.0240, WALL-.0135, cz+.0095), blk, .0035, 5).rotation_euler = (0, .02, 0); box('plug', (cx-.0185, WALL-.0400, cz-.0365), (cx+.0175, WALL-.0190, cz+.0015), blk, .0080, 6).rotation_euler = (.10, .02, 0); box('plug', (cx-.0120, WALL-.0400, cz-.0160), (cx+.0110, WALL-.0385, cz-.0050), plastic('fuse', (.02, .02, .021), .55), .0006).rotation_euler = (.10, .02, 0); lathe('strain', rnd([(0, 0), (.0062, 0), (.0046, -.016), (.0036, -.017)], .001), blk, 32, loc=(cx, WALL-.0290+.0, cz-.036))

# ---------------------------------------------------------------- mug, teabag, crumbs
def mug():
    M = O['mug'] = empty('mug', (MX, MY, 0), (0, 0, math.radians(-28))); c = ceramic(); h = .0865
    pr = rnd([(0, .0022), (.0255, .0022), (.0262, .0002), (.0295, .0002), (.0345, .0065), (.0400, .0200), (.0412, .0520), (.0418, h-.0015), (.0405, h+.0009), (.0383, h-.0012), (.0376, .0500), (.0362, .0220), (.0300, .0085), (0, .0068)], [0, .0008, .0006, .001, .005, .012, .02, .0012, .0012, .0012, .02, .012, .008, 0], 7)
    q = np.random.default_rng(3); ph = q.random(4)*6; bend = lambda t, r, z: (r*(1+.007*np.sin(2*t+ph[0])+.004*np.sin(3*t+ph[1]+z*30)+.0022*np.sin(z*900)), z+.0006*np.sin(t+ph[2])*(z/h)+.0004*np.sin(3*t+ph[3])*(z/h)); lathe('cup', pr, c, 160, bend, parent=M)
    sweep('ear', [(.0385, 0, .0700), (.0520, 0, .0745), (.0660, 0, .0690), (.0705, 0, .0530), (.0650, 0, .0350), (.0520, 0, .0240), (.0385, 0, .0225)], lambda t: .0068+.004*(np.exp(-(t/.09)**2)+np.exp(-((1-t)/.09)**2)), lambda t: .0044+.0028*(np.exp(-(t/.09)**2)+np.exp(-((1-t)/.09)**2)), c, 90, 28, 2.3, parent=M)
    # teabag: two sheets of paper round a pinch of tea, leaning on the far wall of the mug
    inv = math.radians(28); T = empty('tea', (0, 0, 0), (0, 0, inv), M); n = 34; a = np.linspace(-1, 1, n); U, V_ = np.meshgrid(a, a); q = np.random.default_rng(8)
    from scipy.ndimage import gaussian_filter as GF; cr = GF(q.standard_normal((n, n)), 2); cr /= cr.std(); fill = np.clip(1-np.abs(U)**3.2, 0, 1)*np.clip(1-np.abs(V_)**3.2, 0, 1)*(.72-.42*V_)
    for s_ in (-1, 1):
        d = s_*.0052*fill**.7+.0007*cr; xs = U*.0235; zz = V_*.0290; v = np.stack([xs*(1-.05*np.abs(V_)), d, zz], -1).reshape(-1, 3); f = [(i*n+j, i*n+j+1, (i+1)*n+j+1, (i+1)*n+j) for i in range(n-1) for j in range(n-1)]
        pm = Mat('bagpaper', rough=.92); o_ = pm.obj(); xyz = pm.n('SeparateXYZ', ins={0: o_}).outputs; e = pm.math('MAXIMUM', pm.math('ABSOLUTE', pm.math('DIVIDE', xyz[0], .0235)), pm.math('ABSOLUTE', pm.math('DIVIDE', xyz[2], .0290))); tea = pm.math('MULTIPLY', pm.rng(e, .74, .84, 1, 0), pm.rng(pm.noise(o_, 700, 2), .34, .62, .25, 1)); pm.set('color', pm.mix(pm.math('MULTIPLY', tea, .85), (.52, .46, .36), (.16, .085, .038))); pm.set('normal', pm.bump(pm.noise(o_, 800, 3), .0003, .7))
        mesh('bag', v, f, pm.m, parent=T, loc=(-.004, .0190, .0655), rot=(math.radians(-17), math.radians(-7), .12))
    st = paper('string', (.72, .68, .58), .5); sweep('thread', [(-.001, .0275, .0930), (-.004, .012, .0880), (-.012, -.012, .0878), (-.0175, -.0345, .0886), (-.0186, -.0400, .0870), (-.0192, -.0425, .0790), (-.0188, -.0428, .0640), (-.0195, -.0428, .0560)], .00042, .00042, st, 140, 8, parent=T, side=(1, .1, .1))
    g = 9; a = np.linspace(-1, 1, g); v = [(x*.0112, -.0016*(1-x*x)+.0010*z, z*.0125) for z in a for x in a]; tg = mesh('tag', v, [(i*g+j, i*g+j+1, (i+1)*g+j+1, (i+1)*g+j) for i in range(g-1) for j in range(g-1)], paper('tagpaper', (.60, .45, .28), .35), parent=T, loc=(-.0197, -.0436, .0440), rot=(.03, .10, -.42)); m = tg.modifiers.new('s', 'SOLIDIFY'); m.thickness = .0003
def crumbs():
    q = np.random.default_rng(21); m = Mat('crumb', rough=.95); o = m.obj(); r = m.n('ObjectInfo').outputs['Random']; m.set('color', m.mix(r, (.42, .24, .10), (.17, .075, .028))); m.set('normal', m.bump(m.noise(o, 3, 4), .3, .8)); leaf = plain('tealeaf', (.030, .017, .010), .7)
    def bit(x, y, s, mat, flat=.75):
        import bmesh; bm = bmesh.new(); bmesh.ops.create_icosphere(bm, subdivisions=2, radius=1); a = q.standard_normal((3, 3))*2; 
        for v in bm.verts: k = 1+.28*math.sin(a[0]@np.array(v.co)+a[1, 0])+.22*math.sin(1.9*(a[1]@np.array(v.co))+a[2, 1])+.10*q.standard_normal(); v.co *= k
        me = D.meshes.new('crumb'); bm.to_mesh(me); bm.free(); me.materials.append(mat); ob = D.objects.new('crumb', me); S.collection.objects.link(ob); w = q.uniform(.6, 1.3, 2); ob.scale = (s*w[0], s*w[1], s*flat); ob.rotation_euler = (0, 0, q.random()*6); ob.location = (x, y, s*flat*.62)
    for cx, cy, n, sp in ((-.12, -.26, 34, .035), (.16, -.20, 20, .05), (-.02, -.13, 9, .03), (0, -.2, 26, .16)):
        for _ in range(n): x, y = q.normal(cx, sp), q.normal(cy, sp*.7); s = min(.0016, .00028+q.exponential(.00034)); bit(x, max(y, -.5), s, m.m)
    for _ in range(22): bit(q.normal(.085, .035), q.normal(-.13, .03), q.uniform(.0003, .0007), leaf, .4)

# ---------------------------------------------------------------- lights and camera
def lights():
    w = D.worlds.new('garden'); S.world = w; w.use_nodes = True; t = w.node_tree; bg = next(n for n in t.nodes if n.type == 'BACKGROUND'); e = t.nodes.new('ShaderNodeTexEnvironment'); e.image = D.images.load(A+'garden.hdr'); mp = t.nodes.new('ShaderNodeMapping'); tc = t.nodes.new('ShaderNodeTexCoord'); t.links.new(tc.outputs['Generated'], mp.inputs[0]); t.links.new(mp.outputs[0], e.inputs[0]); t.links.new(e.outputs[0], bg.inputs[0]); mp.inputs['Rotation'].default_value = (0, math.radians(2), math.radians(98)); O['bg'] = bg
    L = WIN
    for i, (c, s, r) in enumerate([(((L[0]+L[1])/2, WALL+.20, (L[2]+L[3])/2), (L[1]-L[0], L[3]-L[2]), (-math.pi/2, 0, 0)), ((-.85, -3.75, .15), (.8, 2.), (math.pi/2, 0, 0))]):
        l = D.lights.new('portal', 'AREA'); l.shape = 'RECTANGLE'; l.size, l.size_y = s; l.cycles.is_portal = True; o = D.objects.new('portal', l); S.collection.objects.link(o); o.location = c; o.rotation_euler = r; O[f'portal{i}'] = o
    l = D.lights.new('sun', 'SUN'); l.angle = math.radians(.6); l.energy = 10; O['sun'] = o = D.objects.new('sun', l); S.collection.objects.link(o)
    # lamp: a small table lamp just out of frame on the right
    P = (*LAMP[:2], 0); m = Mat('shade', rough=.9, color=(.78, .66, .48)); tr = m.n('BsdfTranslucent', ins={0: (.80, .62, .40)}); mx = m.n('MixShader', ins={0: .5, 1: m.b.outputs[0], 2: tr.outputs[0]}); m.t.links.new(mx.outputs[0], m.out.inputs[0]); lathe('shade', [(.115, .27), (.075, .43)], m.m, 96, loc=P); lathe('stand', rnd([(0, .012), (.06, .010), (.062, 0)], .003)+[(.062, 0)], plastic('brass', (.10, .07, .03), .4), 64, loc=P); sweep('stem', [(P[0], P[1], .01), (P[0], P[1], .15), (P[0], P[1], .30)], .006, .006, D.materials['brass'], 20, 16)
    l = D.lights.new('lamp', 'POINT'); l.shadow_soft_size = .028; l.energy = 6; O['lamp'] = o = D.objects.new('lamp', l); S.collection.objects.link(o); o.location = LAMP
    c = D.cameras.new('cam'); c.sensor_fit = 'HORIZONTAL'; c.sensor_width = 24*OVER; c.lens = 50; c.clip_start = .02; c.dof.use_dof = True; c.dof.aperture_fstop = 4.2; c.dof.aperture_blades = 7; O['cam'] = o = D.objects.new('cam', c); S.collection.objects.link(o); S.camera = o; o.location = CAM; d = Vector(AIM)-o.location; o.rotation_euler = d.to_track_quat('-Z', 'Y').to_euler(); c.dof.focus_distance = .905

def light(which, sun=None):                                    # 'sky', 'sun' (azimuth from the left, elevation, degrees) or 'lamp'
    O['bg'].inputs[1].default_value = 1. if which == 'sky' else 0.
    for k in ('portal0', 'portal1'): O[k].hide_render = which != 'sky'
    O['sun'].hide_render = which != 'sun'; O['lamp'].hide_render = which != 'lamp'; S.world.cycles.sampling_method = 'AUTOMATIC' if which == 'sky' else 'NONE'
    if sun: a, e = map(math.radians, sun); O['sun'].rotation_euler = Vector((math.sin(-a)*math.cos(e)*-1, -math.cos(a)*math.cos(e), -math.sin(e))).to_track_quat('-Z', 'Y').to_euler()
def pose(on=1., lid=(0, 0, 0), cup=(0, 0, 0, 0)):               # switch 0-1; lid lift (m) and tilts; mug dx, dy, turn, rock
    O['switch'].rotation_euler = (0, math.radians(-24+42*(1-on))*1., 0); O['lid'].location.z = .2125+lid[0]; O['lid'].rotation_euler = (lid[1], lid[2], 0); m = O['mug']; m.location = (MX+cup[0], MY+cup[1], abs(math.sin(cup[3]))*.036); m.rotation_euler = (0, cup[3], math.radians(-28)+cup[2])

def setup(spp=128, scale=100):
    r = S.render; r.engine = 'CYCLES'; r.resolution_x, r.resolution_y, r.resolution_percentage = W, H, scale; c = S.cycles; c.samples = spp; c.use_adaptive_sampling = True; c.adaptive_threshold = .012; c.use_denoising = True; c.denoiser = 'OPENIMAGEDENOISE'; c.denoising_input_passes = 'RGB_ALBEDO_NORMAL'; c.denoising_prefilter = 'ACCURATE'
    c.max_bounces = 10; c.diffuse_bounces = 5; c.glossy_bounces = 5; c.transparent_max_bounces = 8; c.sample_clamp_indirect = 6; c.caustics_reflective = False; c.caustics_refractive = False; r.use_persistent_data = True; r.film_transparent = False; c.blur_glossy = .5
    r.image_settings.file_format = 'OPEN_EXR'; r.image_settings.color_depth = '16'; r.image_settings.exr_codec = 'ZIP'; r.image_settings.color_mode = 'RGB'; r.threads_mode = 'AUTO'; S.view_settings.view_transform = 'Raw'
def shot(path, border=None):                                   # border in 0-1, from the bottom left
    r = S.render; r.use_border = bool(border); r.use_crop_to_border = bool(border)
    if border: r.border_min_x, r.border_min_y, r.border_max_x, r.border_max_y = border
    os.makedirs(os.path.dirname(path), exist_ok=True); r.filepath = path+'.tmp.exr'; bpy.ops.render.render(write_still=True); os.replace(path+'.tmp.exr', path)
def build(spp=128, scale=100):
    for o in list(D.objects): D.objects.remove(o)
    room(); kettle(); mug(); crumbs(); lights(); setup(spp, scale); pose()
