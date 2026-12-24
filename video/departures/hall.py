"""The board and the terminal in 3D, in metres. build(angle, white) makes it with every flap fallen `angle` degrees; light({name: strength}) switches lights. Helpers come from the kettle."""
import sys, os, math, numpy as np
HERE = os.path.dirname(os.path.abspath(__file__)); sys.path += [HERE, HERE+'/../kettle']
import bpy, scene as K, board as B, look
from scene import Mat, mesh, box, sweep, lathe, S, D
from mathutils import Vector, Matrix
from PIL import Image, ImageDraw, ImageFont
FONT = HERE+'/fonts/BarlowSemiCondensed-SemiBold.ttf'; GLOW = {}; LAMPS = {}
r = np.random.default_rng(7); TILT = r.normal(0, 1, (B.ROWS, B.COLS, 4))
def emit(name, col, layer, k=1.):
    m = Mat(name, color=(.02, .02, .02)); v = m.n('Value'); m.set('Emission Color', col); m.set('Emission Strength', m.math('MULTIPLY', v.outputs[0], k)); GLOW.setdefault(layer, []).append(v.outputs[0]); return m.m
def flapmat(white):
    m = Mat('flap', spec=.0 if white else .24)
    if white: m.set('color', (.75, .75, .75)); m.set('rough', 1.); return m.m
    a = m.n('Attribute', attribute_name='uvw').outputs['Vector']; k = m.rgb(m.img('counter.png', m.map(a, (3.1, 3.1, 1)))); g = m.rgb(m.img('grime.png', m.map(a, (1.9, 1.9, 1), (.3, .1, 0)))); tone = m.n('Attribute', attribute_name='tone').outputs['Fac']
    old = m.mix(tone, (.0085, .0085, .0086), (.0145, .0135, .0118)); ed = m.n('Attribute', attribute_name='edge').outputs['Fac']; big = m.noise(m.pos(), 5, 5, .65)
    c = m.mix(m.math('MULTIPLY', k[2], .62), old, (.15, .143, .128)); c = m.mix(m.math('MULTIPLY', m.rng(big, .45, .8, 0, .42), g[0]), c, (.075, .064, .046)); m.set('color', m.mix(m.math('MULTIPLY', ed, .5), c, (.085, .08, .073)))
    m.set('rough', m.math('ADD', m.rng(g[0], .2, .8, .40, .58), m.math('MULTIPLY', tone, .10))); m.set('normal', m.bump(k[2], .0002, .5, m.bump(m.noise(a, 900, 2), .00004, .5))); return m.m
def plates(name, items, mat):                                   # items: (cell, corners at the hinge, corners at the tip, outward normal, tone); thin slabs with a pale worn tip edge
    v, f, uvw, tone, edge = [], [], [], [], []; T = .0011
    for (q, c), h0, h1, t0, t1, n, tn in items:
        i = len(v); n = np.array(n); P = [np.array(p, float) for p in (h0, h1, t1, t0)]; e = [P[3]+(P[0]-P[3])*.022, P[2]+(P[1]-P[2])*.022]; v += [*P, e[0], e[1], *[p-n*T for p in P]]
        fs = [(0, 1, 5, 4), (4, 5, 2, 3), (6, 9, 8, 7), (0, 6, 7, 1), (1, 7, 8, 2), (2, 8, 9, 3), (3, 9, 6, 0)]; f += [tuple(i+j for j in x) for x in fs]; off = TILT[q, c, :2]*3
        loc = [(0, 0), (.0625, 0), (.0625, .06), (0, .06), (0, .059), (.0625, .059), (0, 0), (.0625, 0), (.0625, .06), (0, .06)]
        for k, x in enumerate(fs): uvw += [(*(np.array(loc[j])+off), 0) for j in x]; tone += [tn]*4; edge += [1. if k in (1, 5) else 0.]*4
    o = mesh(name, v, f, mat, smooth=False); me = o.data
    a = me.attributes.new('uvw', 'FLOAT_VECTOR', 'CORNER'); a.data.foreach_set('vector', np.array(uvw, 'f4').ravel())
    for n, x in (('tone', tone), ('edge', edge)): a = me.attributes.new(n, 'FLOAT', 'CORNER'); a.data.foreach_set('value', np.array(x, 'f4'))
    return o
def flap(q, c, th, extra=0.):                                   # corners of a flap fallen th radians: hinge left, right, tip left, right, and the way its old face looks
    x, z = B.cell_x(c), B.cell_z(q); w = B.FW/2; t = TILT[q, c]; th = th+math.radians(.55)*t[2]; o, u = math.sin(th), math.cos(th); s = 1 if u >= 0 else -1; sk = .0004*t[3]; hz = z+B.SLIT*max(-1, min(1, u*8))
    return (x-w, -.0022, hz), (x+w, -.0022, hz), (x-w, -.0022-B.FL*o, hz+B.FL*u-sk), (x+w, -.0022-B.FL*o, hz+B.FL*u+sk), (0, -abs(u) if s > 0 else -abs(u), -o if s > 0 else o)
def metal(name, c=(.43, .42, .40), prints=True):
    m = Mat(name, metal=1.); o = m.pos(); p = m.n('CombineXYZ', ins={0: m.n('SeparateXYZ', ins={0: o}).outputs[0], 1: m.n('SeparateXYZ', ins={0: o}).outputs[2]}).outputs[0]; k = m.rgb(m.img('steel.png', m.map(p, (1.7, 1.7, 1)))); g = m.rgb(m.img('grime.png', m.map(p, (1.3, 1.3, 1)))); s2 = m.rgb(m.img('counter.png', m.map(p, (2.2, 2.2, 1))))
    up = m.rng(m.n('SeparateXYZ', ins={0: m.n('NewGeometry').outputs['Normal']}).outputs[2], .3, .9, 0, .85); dirt = m.rng(m.noise(p, 6, 6, .7), .42, .75, 0, .55); m.set('color', m.mix(m.math('MAXIMUM', up, dirt), m.mix(m.math('MULTIPLY', s2[2], .5), c, (.65, .64, .62)), (.20, .18, .15))); m.set('metal', m.rng(m.math('MAXIMUM', up, dirt), 0, 1, 1, .35))
    m.set('rough', m.math('ADD', m.rng(g[0], .25, .7, .26, .58), m.math('MULTIPLY', k[0], .26))); m.set('normal', m.bump(s2[2], .0002, .5, m.bump(m.noise(o, 9, 2), .0012, .3))); return m.m
def signtex():
    f = ImageFont.truetype(FONT, 190); im = Image.new('L', (2400, 300), 0); d = ImageDraw.Draw(im); x = 0; W_ = sum(d.textlength(c, f)+34 for c in 'DEPARTURES')-34; x = 1200-W_/2
    for c in 'DEPARTURES': d.text((x, 150), c, 255, f, 'lm'); x += d.textlength(c, f)+34
    os.makedirs(HERE+'/out', exist_ok=True); im.save(HERE+'/out/sign.png'); return HERE+'/out/sign.png'
def build(angle=0., white=False, spp=32, scale=100):
    for c in (D.objects, D.meshes, D.materials, D.lights, D.cameras, D.worlds): [c.remove(x) for x in list(c)]
    GLOW.clear(); LAMPS.clear(); L, T, Bt = B.LEFT, B.TOP, B.BOT; fm = flapmat(white); th = math.radians(angle); cells = [(q, c) for q in range(B.ROWS) for c in range(B.COLS)]; tn = np.random.default_rng(2).random((B.ROWS, B.COLS, 2))**2
    it = [((q, c), *flap(q, c, 0)[:4], (0, -1, 0), tn[q, c, 0]) for q, c in cells]+[((q, c), *(lambda k: (k[1], k[0], k[3], k[2]))(flap(q, c, math.pi)), (0, -1, 0), tn[q, c, 1]) for q, c in cells]
    dn = lambda k, d, z: tuple((p[0], p[1]+d, p[2]+z) for p in k)
    for q, c in cells: k = flap(q, c, math.pi)[:4]; it += [((q, c), *dn((k[1], k[0], k[3], k[2]), .0016*i, -.0011*i), (0, -1, 0), 1.) for i in (1, 2)]      # the waiting flaps show as a stack of edges
    if angle: it += [((q, c), *[(p[0], p[1]-.0016, p[2]) for p in flap(q, c, th)[:4]], flap(q, c, th)[4], tn[q, c, 0]) for q, c in cells]
    plates('flaps', it, fm)
    dark = Mat('inside', color=(.010, .010, .010), rough=.8).m; face = K.paint('face', (.75,)*3 if white else (.011, .011, .012), .55, .0002, 300); al = metal('frame'); steel = metal('post', (.20, .20, .20))
    box('back', (L-.03, .030, Bt-.03), (-L+.03, .06, T+.03), dark, 0)
    for c in range(B.COLS+1): box('bar', (L+c*B.CW-.0026, -.0065, Bt), (L+c*B.CW+.0026, .02, T), face, .0008, 2)
    for q in range(B.ROWS+1): a = T if q == 0 else B.cell_z(q-1)-B.RH/2; b = Bt if q == B.ROWS else B.cell_z(q)+B.RH/2; box('row', (L-.004, -.0075, b-.0068), (-L+.004, .02, a+.0068), face, .0010, 2)
    pin = metal('pin', (.5, .48, .44)); [box('pin', (B.cell_x(c)+s*.0322-.0013, -.0045, B.cell_z(q)-.0026), (B.cell_x(c)+s*.0322+.0013, .004, B.cell_z(q)+.0026), pin, .0005, 2) for q, c in cells for s in (-1, 1)]
    e = .052; box('frL', (L-e, -.055, Bt-e), (L-.006, .10, B.SIGN[1]+e*.8), al, .005, 4); box('frR', (-L+.006, -.055, Bt-e), (-L+e, .10, B.SIGN[1]+e*.8), al, .005, 4); box('frB', (L-e+.002, -.053, Bt-e), (-L+e-.002, .10, Bt-.009), al, .005, 4); box('frT', (L-e+.002, -.053, B.SIGN[1]), (-L+e-.002, .10, B.SIGN[1]+e*.8), al, .005, 4); box('case', (L-e+.01, .02, Bt-e+.01), (-L+e-.01, .16, B.SIGN[1]+.03), steel, .004, 2)
    s = Mat('sign', rough=.5); uv = s.map(s.uv(), (1, 1, 1)); x = s.n('TexImage', image=D.images.load(signtex()), extension='CLIP', ins={'Vector': uv}); g = s.rgb(s.img('grime.png', s.map(s.uv(), (2.2, .3, 1)))); base = s.mix(s.rng(g[0], .3, .8, 0, .5), (.026, .026, .027), (.055, .05, .042)); s.set('color', s.mix(s.math('MULTIPLY', x.outputs[0], s.rng(g[0], .2, .9, .95, .72)), base, (.72, .69, .60)))
    z0, z1 = B.SIGN[0]-.012, B.SIGN[1]; hw = (z1-z0)*4; box('signback', (L-.003, -.006, z0), (-L+.003, .02, z1), face if not white else dark, 0); k = (-L-.004)/(2*hw); mesh('sign', [(L+.004, -.0068, z0+.004), (-L-.004, -.0068, z0+.004), (-L-.004, -.0068, z1-.002), (L+.004, -.0068, z1-.002)], [(0, 1, 2, 3)], s.m, uv=[[(.5-k, 0), (.5+k, 0), (.5+k, 1), (.5-k, 1)]], smooth=False)
    [box('screw', (x-.006, -.0585, z-.006), (x+.006, -.052, z+.006), steel, .002, 3) for x in (L-e/2-.003, -L+e/2+.003) for z in (Bt-.02, Bt+.55, T-.35, B.SIGN[1]+.01)]
    for x in (-.52, .52): box('post', (x-.03, .05, B.SIGN[1]), (x+.03, .11, 5.4), steel, .004, 2)
    # three shaded lamps on arms, lighting the board from above
    zl = B.SIGN[1]+.21; warm = tuple(look.bb(3000)/look.bb(3000).max())
    for i, x in enumerate((-.54, .0, .54)):
        y = -.50; sweep('arm', [(x, .02, B.SIGN[1]+.03), (x, -.05, B.SIGN[1]+.20), (x, -.26, zl+.12), (x, y+.02, zl+.07)], .009, .009, steel, 60, 14); d = (Vector((x*.9, .0, 2.05))-Vector((x, y, zl))).normalized(); rot = (-d).to_track_quat('Z', 'X').to_euler()
        lathe('shade', [(.018, .085), (.024, .08), (.03, .05), (.075, -.02), (.078, -.02), (.072, -.017), (.028, .045), (.0, .046)], steel, 48, loc=(x, y, zl), rot=rot); lathe('bulb', [(0, -.004), (.018, .004), (.022, .02), (.012, .042), (0, .044)], emit('bulb', warm, 'lamp', 70.), 24, loc=(x, y, zl), rot=rot)
        lamp('lamp', 'SPOT', (x, y, zl), .03, (x*.9, 0, 2.05), 1., spot_size=math.radians(112), spot_blend=.85)
    # ---- the terminal
    fl = Mat('floor', spec=.5); p = fl.pos(); n = fl.noise(p, 1.1, 5, .65); sp = fl.noise(p, 160, 2); fl.set('color', fl.mix(fl.rng(sp, .55, .7, 0, 1), (.045, .044, .043), (.12, .115, .105))); fl.set('rough', fl.rng(n, .3, .75, .09, .28)); fl.set('normal', fl.bump(fl.noise(p, 1.6, 2), .004, .12)); box('floor', (-16, -12, -.1), (16, 24, 0), fl.m, 0)
    wl = K.paint('wall', (.17, .18, .19), .7, .0004, 40); box('ceil', (-16, -12, 5.4), (16, 24, 5.6), wl, 0); box('wL', (-9.2, -12, 0), (-9, 24, 5.4), wl, 0); box('wR', (9, -12, 0), (9.2, 24, 5.4), wl, 0); box('wB', (-9, -12.2, 0), (9, -12, 5.4), wl, 0)
    cool = tuple(look.bb(4300)/look.bb(4300).max()); st = emit('strip', cool, 'hall', 5.)
    for x in (-5.2, -1.75, 1.75, 5.2):
        for y in (-8, -4.6, 3.4, 6.6, 9.8, 13):
            if (x, y) in ((1.75, 6.6), (-5.2, 9.8), (-1.75, -4.6)): continue                # dead tubes
            box('strip', (x-.07, y-.75, 5.30), (x+.07, y+.75, 5.33), st, 0); box('tray', (x-.13, y-.85, 5.33), (x+.13, y+.85, 5.40), steel, .01, 2)
    [box('col', (x-.24, 8.6, 0), (x+.24, 9.1, 5.4), wl, .03, 3) for x in (-4.2, 4.2)]
    seat = Mat('seat', color=(.030, .034, .042), rough=.5).m
    for y in (6.0, 8.0, 10.6):
        for i in range(-9, 10):
            if i % 5 == 0: continue
            x = i*.58+.2*(y == 8.); box('sit', (x-.25, y-.05, .40), (x+.25, y+.42, .46), seat, .02, 3); box('lean', (x-.25, y+.40, .46), (x+.25, y+.46, .95), seat, .02, 3)
        box('rail', (-5.6, y+.15, .30), (5.8, y+.23, .38), steel, .01, 2)
    fr = Mat('mullion', color=(.03, .03, .032), rough=.5).m; [box('mul', (x-.04, 15.0, 0), (x+.04, 15.16, 4.6), fr, 0) for x in np.arange(-9, 9.1, 2.25)]; [box('mul', (-9, 15.0, z-.04), (9, 15.14, z+.04), fr, 0) for z in (.1, 1.0, 3.4, 4.6)]; box('head', (-9, 15, 4.6), (9, 15.3, 5.4), wl, 0)
    drop = Mat('drop', rough=.0, trans=1.); drop.set('IOR', 1.33); q = np.random.default_rng(3); v, f = [], []
    for _ in range(1500):
        x, z, a = q.uniform(-6, 6), q.uniform(.2, 4.5), q.uniform(.010, .030); i = len(v); k = q.uniform(1, 2.4); ph = np.arange(8)/8*2*np.pi; v += [(x, 14.97-a*.5, z)]+[(x+a*.75*math.cos(t), 14.975-a*.3, z+a*.75*k*math.sin(t)) for t in ph]+[(x+a*math.cos(t), 14.98, z+a*k*math.sin(t)) for t in ph]+[(x, 14.981, z)]
        for j in range(8): J = (j+1) % 8; f += [(i, i+1+J, i+1+j), (i+1+j, i+1+J, i+9+J, i+9+j), (i+9+j, i+9+J, i+17)]
    mesh('drops', v, f, drop.m)
    ap = Mat('apron', color=(.02, .021, .024)); ap.set('rough', ap.rng(ap.noise(ap.pos(), .35, 4), .35, .65, .08, .35)); box('apron', (-90, 15.3, -1.1), (90, 160, -1.), ap.m, 0)
    for i in range(30):                                         # runway and taxiway lights
        k = i % 5; y = 34+q.random()**1.4*95; x = q.uniform(-.34, .34)*y; col = ((.16, .32, 1), (1, .60, .22), (1, .86, .66), (1, .72, .38), (.35, 1, .55))[k]; a = .10+y*.0012; mesh('rl', [(x, y-a, .3+q.uniform(-1, .4)*(k != 1)), *[(x+a*math.cos(t), y, .3+a*math.sin(t)) for t in np.arange(8)/8*2*np.pi]], [(0, 1+(j+1) % 8, 1+j) for j in range(8)], emit('rl', col, 'window', 42*q.uniform(.3, 1.3)), smooth=False) if k != 1 else box('mast', (x-a, y, 3.+q.random()*4), (x+a, y+.1, 3.2+q.random()*4+a), emit('mast', col, 'window', 45), 0)
    lamp('window', 'AREA', (0, 14.6, 2.6), 10., (0, 0, 2.), 1., shape='RECTANGLE', size_y=3.6)
    # behind the camera: the rest of the hall's strips as one soft light; and, for the end, an opened gate door
    lamp('hall', 'AREA', (1.2, -6.5, 5.2), 7., (0, 0, 2.2), 1., shape='RECTANGLE', size_y=5.)
    lamp('dawn', 'AREA', (-6.4, -2.4, 1.8), 1.2, (0, .2, 2.2), 1., shape='RECTANGLE', size_y=2.6, spread=math.radians(80))
    S.world = w = D.worlds.new('w'); w.use_nodes = True; bg = next(n for n in w.node_tree.nodes if n.type == 'BACKGROUND'); bg.inputs[0].default_value = (.10, .16, .34, 1); bg.inputs[1].default_value = 0.; GLOW['window'].append(bg.inputs[1])
    c = D.cameras.new('cam'); o = D.objects.new('cam', c); S.collection.objects.link(o); S.camera = o; M = Matrix([[*map(float, a)] for a in np.stack([B.RIGHT, B.UP, -B.F_], 1)]).to_4x4(); M.translation = Vector(B.CAM); o.matrix_world = M; c.sensor_fit = 'HORIZONTAL'; c.sensor_width = 24*B.CWID/1080; c.lens = 50; c.dof.use_dof = True; c.dof.focus_distance = float((np.array([0, 0, 2.35])-B.CAM)@B.F_); c.dof.aperture_fstop = 1.0; c.dof.aperture_blades = 9
    K.setup(spp, scale); S.render.resolution_x, S.render.resolution_y = B.W, B.H; S.cycles.max_bounces = 5; S.cycles.diffuse_bounces = 2; S.cycles.glossy_bounces = 3; S.cycles.transmission_bounces = 4
def lamp(layer, kind, loc, size, at, energy, **k):
    l = D.lights.new(layer, kind); l.energy = energy; o = D.objects.new(layer, l); S.collection.objects.link(o); o.location = loc; o.rotation_euler = (Vector(at)-o.location).to_track_quat('-Z', 'Y').to_euler(); [setattr(l, a, b) for a, b in k.items()]; setattr(l, 'size' if kind == 'AREA' else 'shadow_soft_size', size); o.visible_camera = False; LAMPS.setdefault(layer, []).append(o)
POWER = dict(lamp=34., hall=260., window=40., dawn=520.)
def light(w):
    for n, os_ in LAMPS.items():
        for o in os_: o.hide_render = n not in w; o.data.energy = POWER[n]*w.get(n, 0)
        col = dict(lamp=look.bb(3300), hall=look.bb(4600), window=look.bb(9000), dawn=look.bb(2600))[n]
        for o in os_: o.data.color = [float(x) for x in col/col.max()]
    for n, vs in GLOW.items():
        for v in vs: v.default_value = float(w.get(n, 0))*(.35 if v.node.type == 'BACKGROUND' else 1.)
REG = (*(B.px((B.LEFT-.06, 0, B.BOT-.05))-[20, -20]), *(B.px((-B.LEFT+.06, 0, B.TOP+.02))+[20, -20]))     # the flaps' part of the canvas: x0, y1, x1, y0
def crop(): x0 = min(REG[0], B.px((B.LEFT-.06, 0, B.TOP))[0]-20); x1 = max(REG[2], B.px((-B.LEFT+.06, 0, B.BOT))[0]+20); y1 = max(REG[1], B.px((-B.LEFT, 0, B.BOT))[1]+20); y0 = min(REG[3], B.px((B.LEFT, 0, B.TOP))[1]-20); return tuple(int(round(v)) for v in (x0, y0, x1, y1))
NIGHT = dict(lamp=1., hall=.55, window=.0065); ANGLES = (12, 30, 48, 66, 80, 92, 104, 118, 136, 156, 172)
if __name__ == '__main__':                                      # hall.py outdir scale samples what...: full pictures (each light), or 'still'/'flaps' for the letters' light
    import time; out, sc, spp, *what = sys.argv[1:]; sc, spp = int(sc), int(spp); os.makedirs(out, exist_ok=True); x0, y0, x1, y1 = crop(); bor = (x0/B.CWID, 1-y1/B.CHEI, x1/B.CWID, 1-y0/B.CHEI)
    def go(name, w, border=None):
        if os.path.exists(f'{out}/{name}.exr'): return
        t = time.time(); light(w); K.shot(f'{out}/{name}.exr', border); print('TIME', name, round(time.time()-t, 1), flush=True)
    for w in what:
        if w == 'full': build(0, False, spp, sc); [go(f'full_{n}', {n: 1.}) for n in ('lamp', 'hall', 'window', 'dawn')]
        if w == 'still': build(0, True, max(8, spp//2), max(30, sc//2)); [go(f'white_{n}', {n: 1.}, bor) for n in ('lamp', 'hall', 'window', 'dawn')]
        if w == 'flaps':
            for a in ANGLES:
                for wh in (False, True):
                    build(a, wh, max(8, spp//3), max(30, sc*6//10)); [go(f'{a}_{"white" if wh else "black"}_{n}', l, bor) for n, l in (('night', NIGHT), ('dawn', dict(dawn=1.)))]
