"""The Longest Night: the Great Hall after the storm, for the finale's opening and its ending (js/finale.js, the
scenes `longnight` and `dawn`). Four stills from one camera, 1920 x 1080, opaque:

    ice-moon   the hall in the dark after the storm, lit only by the moon through the burst great window: snow blown
               down the aisle, every candle, fire and tree dead, the Lantern dragged down on its chain and hanging dark
               at the foot of the dais, and beside it Headmaster Ambrose Marrowmere frozen in a pillar of ice, his wand
               raised against the storm
    ice-wand   the same, as the player's own wand-light shows it: a warm light from where the player stands (the game
               lays this over ice-moon through a pool of light that follows the wand)
    free       the ice gone (shards and meltwater at his feet), his wand alight: the hall seen by his light and the moon
    dawn       every light in the hall back, the Lantern burning (the game draws its flame), the sky through the broken
               window turned to dawn; the Headmaster as before

The Headmaster is an original design: tall and spare, a short pointed silver beard and swept-back silver hair, a plum
velvet robe with a gold border, a heavy pine-green winter mantle with a deep pale fur collar, and a chain of office with
a little gold lantern on it. He keeps one pose in all four, so the game can cross-fade between them.

    blender -b --factory-startup -P blender/longnight.py -- --save        builds the hall once and saves all four looks
                                                                          (out/longnight-<look>.blend, media/longnight.json)
    blender -b --factory-startup -P blender/longnight.py -- --only figure --save   the Headmaster alone in a studio
                                                                          (out/longnight-figure.blend), for trying his look
    options: --look one of the four (save only that one), --ice (with --only figure)

Built on blender/hall.py (imported for its parts). Everything is made in code; no floating candles, nobody else's hall.
"""
import os, sys, math, random, json
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import hall as H
from hall import *
import bpy, bmesh
from mathutils import Vector, Matrix, Euler, noise

A = H.A
ONLY = A.get('only')
LOOKS = ['ice-moon', 'ice-wand', 'free', 'dawn']
RL = random.Random(1225)
S = bpy.context.scene

# ---------- where things are (metres, the hall's plan: y down the hall, z up) ----------
HM = Vector((0.45, 16.95, 0.0))          # the Headmaster's feet: in the aisle, at the foot of the dais
LAN = Vector((-2.15, 17.7, 2.75))        # the Lantern's flame point, dragged down on its chain
CAM = (Vector((0.0, 8.7, 1.42)), Vector((0.12, 16.95, 2.0)), 30.0)   # place, target, lens
ICE_R = .7

# ---------- small mesh helpers ----------
def loft(sections, closed=True, cap0=False, cap1=False):
    n = len(sections[0]); V = [tuple(p) for s in sections for p in s]; F = []
    m = n if closed else n - 1
    for k in range(len(sections) - 1):
        for i in range(m):
            j = (i + 1) % n
            F.append((k * n + i, k * n + j, (k + 1) * n + j, (k + 1) * n + i))
    if cap0: F.append(tuple(range(n))[::-1])
    if cap1: F.append(tuple(range((len(sections) - 1) * n, len(sections) * n)))
    return V, F

def obj(name, V, F, m, smooth_=True, sub=0, solid=0.0, parent=None):
    o = mesh_from(name, V, F); assign(o, m)
    fix_normals(o)
    if solid: modifier(o, 'SOLIDIFY', thickness=solid, offset=0.0)
    if sub: modifier(o, 'SUBSURF', levels=sub, render_levels=sub)
    if smooth_:
        for p in o.data.polygons: p.use_smooth = True
    if parent: o.parent = parent
    return o

def catmull(pts, per=6):
    out = []
    P_ = [pts[0]] + list(pts) + [pts[-1]]
    for i in range(1, len(P_) - 2):
        p0, p1, p2, p3 = P_[i - 1], P_[i], P_[i + 1], P_[i + 2]
        for k in range(per):
            t = k / per; t2, t3 = t * t, t * t * t
            out.append(.5 * ((2 * p1) + (-p0 + p2) * t + (2 * p0 - 5 * p1 + 4 * p2 - p3) * t2 + (-p0 + 3 * p1 - 3 * p2 + p3) * t3))
    out.append(pts[-1])
    return out

def tube(pts, radii, n=14, cap0=True, cap1=True):
    """A tube along pts (Vectors), radius per point."""
    secs = []
    up = Vector((0, 0, 1))
    for i, p in enumerate(pts):
        t = (pts[min(i + 1, len(pts) - 1)] - pts[max(i - 1, 0)]).normalized()
        a = up if abs(t.dot(up)) < .9 else Vector((1, 0, 0))
        s = t.cross(a).normalized(); u = s.cross(t).normalized()
        r = radii[i] if isinstance(radii, (list, tuple)) else radii
        secs.append([p + (s * math.cos(2 * math.pi * k / n) + u * math.sin(2 * math.pi * k / n)) * r for k in range(n)])
    V, F = loft(secs, True, cap0, cap1)
    return V, F

def blob(c, rx, ry, rz, nu=20, nv=14, warp=None):
    """An ellipsoid (optionally warped: warp(local unit vector) -> scale) as a closed mesh."""
    V, F = [], []
    V.append(tuple(c + Vector((0, 0, -rz * (warp(Vector((0, 0, -1))) if warp else 1)))))
    for j in range(1, nv):
        ph = -math.pi / 2 + math.pi * j / nv
        for i in range(nu):
            th = 2 * math.pi * i / nu
            d = Vector((math.cos(ph) * math.sin(th), -math.cos(ph) * math.cos(th), math.sin(ph)))
            k = warp(d) if warp else 1.0
            V.append(tuple(c + Vector((d.x * rx, d.y * ry, d.z * rz)) * k))
    V.append(tuple(c + Vector((0, 0, rz * (warp(Vector((0, 0, 1))) if warp else 1)))))
    top = len(V) - 1
    for i in range(nu): F.append((0, 1 + (i + 1) % nu, 1 + i))
    for j in range(nv - 2):
        for i in range(nu):
            a, b = 1 + j * nu + i, 1 + j * nu + (i + 1) % nu
            F.append((a, b, b + nu, a + nu))
    base = 1 + (nv - 2) * nu
    for i in range(nu): F.append((base + i, base + (i + 1) % nu, top))
    return V, F

def g(x, s): return math.exp(-(x / s) ** 2)

# ---------- the Headmaster's materials ----------
def hm_materials():
    m = {}
    # plum velvet, with a gold border down the front and round the hem (worked out on the object's own coordinates)
    rv, out = bare('Headmaster robe')
    tc = N(rv, 'ShaderNodeTexCoord'); sep = N(rv, 'ShaderNodeSeparateXYZ'); L(rv, tc.outputs['Object'], sep.inputs[0])
    front = M(rv, 'LESS_THAN', sep.outputs['Y'], -.02)
    band = M(rv, 'MULTIPLY', M(rv, 'LESS_THAN', M(rv, 'ABSOLUTE', sep.outputs['X']), .055), front)
    hem = M(rv, 'LESS_THAN', sep.outputs['Z'], .09)
    gold_ = M(rv, 'MAXIMUM', band, hem)
    wv = N(rv, 'ShaderNodeTexWave', Scale=22.0, Distortion=4.0, Detail=3.0); L(rv, tc.outputs['Object'], wv.inputs['Vector'])
    vel = N(rv, 'ShaderNodeBsdfPrincipled')
    vel.inputs['Base Color'].default_value = (.075, .012, .05, 1); vel.inputs['Roughness'].default_value = .62
    vel.inputs['Sheen Weight'].default_value = 1.0; vel.inputs['Sheen Roughness'].default_value = .3
    vel.inputs['Sheen Tint'].default_value = (.85, .55, .9, 1)
    gd = N(rv, 'ShaderNodeBsdfPrincipled')
    L(rv, mixc(rv, wv.outputs['Fac'], (.55, .34, .1), (1.0, .76, .36)), gd.inputs['Base Color'])
    gd.inputs['Metallic'].default_value = 1.0; gd.inputs['Roughness'].default_value = .33
    mx = N(rv, 'ShaderNodeMixShader'); L(rv, gold_, mx.inputs['Fac']); L(rv, vel.outputs[0], mx.inputs[1]); L(rv, gd.outputs[0], mx.inputs[2])
    L(rv, mx.outputs[0], out.inputs[0])
    nz = N(rv, 'ShaderNodeTexNoise', Scale=60.0, Detail=6.0); L(rv, tc.outputs['Object'], nz.inputs['Vector'])
    bp = N(rv, 'ShaderNodeBump', Strength=.12); L(rv, nz.outputs['Fac'], bp.inputs['Height'])
    L(rv, bp.outputs[0], vel.inputs['Normal'])
    m['robe'] = rv
    # the mantle: heavy pine-green wool, a fine twill
    mn = mat('Headmaster mantle', (.012, .04, .025), .85, sheen=.6, sheen_roughness=.5)
    tc = N(mn, 'ShaderNodeTexCoord'); wv = N(mn, 'ShaderNodeTexWave', Scale=90.0, Distortion=1.0, Detail=2.0); wv.wave_type = 'BANDS'
    L(mn, tc.outputs['Object'], wv.inputs['Vector'])
    bp = N(mn, 'ShaderNodeBump', Strength=.08); L(mn, wv.outputs['Fac'], bp.inputs['Height']); L(mn, bp.outputs[0], P(mn).inputs['Normal'])
    m['mantle'] = mn
    # lining of the mantle: old gold silk
    m['lining'] = mat('Mantle lining', (.32, .2, .07), .35, sheen=.4)
    # the fur collar: pale, soft, a little grey at the tips
    fr = mat('Fur collar', (.1, .085, .07), .95, sheen=.25, sheen_roughness=.6)
    tc = N(fr, 'ShaderNodeTexCoord'); nz = N(fr, 'ShaderNodeTexNoise', Scale=140.0, Detail=10.0, Roughness=.7); L(fr, tc.outputs['Object'], nz.inputs['Vector'])
    bp = N(fr, 'ShaderNodeBump', Strength=.6); L(fr, nz.outputs['Fac'], bp.inputs['Height']); L(fr, bp.outputs[0], P(fr).inputs['Normal'])
    L(fr, mixc(fr, nz.outputs['Fac'], (.045, .035, .028), (.2, .17, .14)), P(fr).inputs['Base Color'])
    m['fur'] = fr
    # skin: an old man's, warm, with a little colour in the nose and cheeks
    sk = mat('Headmaster skin', (.56, .37, .29), .48, subsurface=.25)
    try:
        P(sk).inputs['Subsurface Radius'].default_value = (1.0, .45, .3)
        P(sk).inputs['Subsurface Scale'].default_value = .012
    except Exception: pass
    tc = N(sk, 'ShaderNodeTexCoord'); nz = N(sk, 'ShaderNodeTexNoise', Scale=180.0, Detail=8.0); L(sk, tc.outputs['Object'], nz.inputs['Vector'])
    bp = N(sk, 'ShaderNodeBump', Strength=.08); L(sk, nz.outputs['Fac'], bp.inputs['Height']); L(sk, bp.outputs[0], P(sk).inputs['Normal'])
    m['skin'] = sk
    # silver hair and beard: fine strands (stretched noise) as bump and a little colour play
    hr = mat('Silver hair', (.6, .6, .6), .42, sheen=.5, coat=.15)
    tc = N(hr, 'ShaderNodeTexCoord'); mp = N(hr, 'ShaderNodeMapping'); mp.inputs['Scale'].default_value = (260.0, 260.0, 14.0)
    L(hr, tc.outputs['Object'], mp.inputs['Vector'])
    nz = N(hr, 'ShaderNodeTexNoise', Scale=1.0, Detail=4.0); L(hr, mp.outputs['Vector'], nz.inputs['Vector'])
    L(hr, mixc(hr, nz.outputs['Fac'], (.22, .22, .23), (.62, .61, .6)), P(hr).inputs['Base Color'])
    bp = N(hr, 'ShaderNodeBump', Strength=.5); L(hr, nz.outputs['Fac'], bp.inputs['Height']); L(hr, bp.outputs[0], P(hr).inputs['Normal'])
    m['hair'] = hr
    m['eye'] = mat('Eye', (.03, .045, .06), .05, coat=1.0, coat_roughness=.02)
    m['white'] = mat('Eye white', (.42, .4, .37), .25, coat=.8)
    m['gold'] = metal('Chain gold', (1.0, .72, .32), .2, .08)
    m['wand'] = wood('Wand wood', (.07, .035, .015), 'Z', .35, .3, 9.0)
    m['gem'] = mat('Pendant gem', (.9, .45, .08), .05, transmission=.6, emission=(1.0, .55, .15), emission_strength=.0)
    m['tip'] = emit('Wand tip light', (1.0, .86, .6), 0.0)
    return m

# ---------- the Headmaster ----------
def headmaster(base):
    """Built standing at `base`, facing -y (toward the hall's entrance, where the player stands)."""
    M_ = hm_materials()
    x0, y0, z0 = base
    rr = random.Random(77)
    root = empty('Headmaster', base)
    parts = []
    def at(v): return Vector(v) + Vector(base)
    # --- the robe: velvet to the floor, folds deepening toward the hem
    folds = [(rr.uniform(.6, 1.0), rr.uniform(0, 6.28)) for _ in range(3)]
    def robe_r(z):          # (rx, ry, fold amplitude)
        ks = [(0.0, .40, .36, .045), (.25, .33, .28, .035), (.6, .25, .2, .02), (.95, .205, .155, .008), (1.15, .21, .155, .004),
              (1.32, .225, .15, .002), (1.43, .235, .14, .0), (1.5, .16, .11, .0), (1.56, .065, .065, .0)]
        for (za, *a), (zb, *b) in zip(ks, ks[1:]):
            if za <= z <= zb:
                t = (z - za) / (zb - za); t = t * t * (3 - 2 * t)
                return [a[i] + (b[i] - a[i]) * t for i in range(3)]
        return ks[-1][1:]
    NS = 72
    secs = []
    for z in [0.0, .03, .1, .2, .32, .45, .6, .75, .9, 1.0, 1.1, 1.2, 1.3, 1.38, 1.43, 1.47, 1.51, 1.56]:
        rx, ry, amp = robe_r(z)
        sec = []
        for i in range(NS):
            th = 2 * math.pi * i / NS
            f = sum(amp * a * math.sin(th * (7 + 2 * k) + ph + z * 1.5) for k, (a, ph) in enumerate(folds)) / 1.6
            sec.append(Vector((x0 + (rx + f) * math.sin(th), y0 - (ry + f) * math.cos(th), z0 + z + .004)))
        secs.append(sec)
    V, F = loft(secs, True, True, False)
    o = obj('Headmaster robe', [tuple(Vector(v) - Vector(base)) for v in V], F, M_['robe'], sub=1, parent=root)
    parts.append(o)
    # --- the mantle: open at the front (the gap widening toward the hem), flaring, deep folds, a gold lining
    secs = []
    zs = [1.53, 1.5, 1.45, 1.38, 1.28, 1.15, 1.0, .82, .62, .42, .24, .12]
    NM = 64
    for z in zs:
        t = (1.53 - z) / 1.41
        gap = math.radians(16 + 46 * t ** .8)
        rx = .26 + .26 * t ** .9 + (.03 if z > 1.4 else 0)
        ry = .19 + .24 * t ** .9
        amp = .006 + .05 * t
        sec = []
        for i in range(NM + 1):
            th = gap + (2 * math.pi - 2 * gap) * i / NM
            f = amp * (math.sin(th * 9 + 1.1) * .6 + math.sin(th * 5 + 2.3) * .4)
            if z > 1.48: rx_, ry_ = rx * .72, ry * .78
            else: rx_, ry_ = rx, ry
            # a little forward sweep of the hanging fronts, and the hem dipping at the back
            zz = z - (.05 * t * (1 - math.cos(th)) / 2 if z < .3 else 0)
            sec.append(Vector(((rx_ + f) * math.sin(th), -(ry_ + f) * math.cos(th) + .02, zz)))
        secs.append(sec)
    V, F = loft(secs, False)
    o = obj('Headmaster mantle', V, F, M_['mantle'], sub=1, solid=.022, parent=root)
    o.data.materials.append(M_['lining'])
    sm = o.modifiers['solidify']; sm.material_offset = 1
    parts.append(o)
    # --- the fur collar: a deep soft roll round the shoulders and the back of the neck, open at the throat
    secs = []
    for i in range(41):
        th = math.radians(-150 + 300 * i / 40)
        c = Vector((.185 * math.sin(th), -.14 * math.cos(th) + .03, 1.5 + .02 * math.cos(th)))
        nrm = Vector((math.sin(th), -math.cos(th) * .75, 0)).normalized()
        r = .056 - .022 * g(abs(th) - math.radians(150), .5)
        ring = []
        for k in range(12):
            a = 2 * math.pi * k / 12
            lump = 1 + .14 * noise.noise(Vector((th * 3, a * 1.5, 0.3)))
            ring.append(c + (nrm * math.cos(a) + Vector((0, 0, 1)) * math.sin(a)) * r * lump)
        secs.append(ring)
    V, F = loft(secs, True, True, True)
    o = obj('Headmaster collar', V, F, M_['fur'], sub=2, parent=root)
    parts.append(o)
    # --- the chain of office and its little gold lantern
    k = Kit()
    ch = [Vector((-.17, -.08, 1.47)), Vector((-.12, -.15, 1.33)), Vector((0, -.175, 1.24)), Vector((.12, -.15, 1.33)), Vector((.17, -.08, 1.47))]
    pts = catmull(ch, 8)
    for i, p in enumerate(pts):
        k.lathe(ball(.011, 4), M_['gold'], loc=tuple(p), n=8)
    pc = Vector((0, -.18, 1.17))
    k.lathe([(0, -.05), (.012, -.048), (.028, -.03), (.03, -.02), (.026, .025), (.03, .03), (.018, .045), (.006, .06), (0, .066)], M_['gold'], loc=tuple(pc), n=6, smooth=False)
    k.lathe(ball(.017, 5), M_['gem'], loc=tuple(pc + Vector((0, -.004, .002))), n=10)
    o = k.build('Chain of office'); o.parent = root
    parts.append(o)
    # --- the neck and the head (a little turned toward the light, chin up: he was casting when the frost took him)
    hc = Vector((0.0, -.015, 1.695))
    V, F = tube([Vector((0, .0, 1.5)), Vector((0, -.008, 1.6)), hc + Vector((0, .01, -.06))], [.058, .052, .05], 16)
    parts.append(obj('Headmaster neck', V, F, M_['skin'], sub=1, parent=root))
    tilt = Matrix.Rotation(math.radians(-7), 4, 'X') @ Matrix.Rotation(math.radians(9), 4, 'Z')   # chin up a little, turned to his wand
    def face(d):
        # d: unit direction in head space (x right, -y front, z up). Returns the radius scale.
        fr = max(0.0, -d.y); u, v = d.x, d.z
        s = 1.0
        if v < 0: s *= 1 - .16 * (-v) * (1 - fr * .3) * abs(u) * 2          # the jaw narrows
        s += .07 * fr ** 3 * g(v - .3, .1)                                       # brow
        s -= .06 * fr ** 2 * (g(u - .36, .14) + g(u + .36, .14)) * g(v - .13, .12)   # eye sockets
        s += .2 * fr ** 4 * g(u, .1) * g(v + .06, .17) * (1 + .7 * g(v + .19, .07))   # the nose, down to its tip
        s -= .03 * fr ** 4 * g(u, .25) * g(v + .33, .05)                       # under the nose
        s += .05 * fr ** 2 * (g(u - .55, .15) + g(u + .55, .15)) * g(v + .02, .12)   # cheekbones
        s += .04 * fr ** 4 * g(u, .2) * g(v + .62, .12)                          # chin
        return s
    RX, RY, RZ = .087, .1, .118
    V, F = blob(Vector((0, 0, 0)), RX, RY, RZ, 96, 64, face)
    T = Matrix.Translation(hc) @ tilt
    head = obj('Headmaster head', [tuple(T @ Vector(v)) for v in V], F, M_['skin'], sub=1, parent=root)
    parts.append(head)
    def surf(u, v, out=0.0):
        """A point on the face, by direction in head space, pushed out by `out` metres (in world, before the parent)."""
        d = Vector((u, -math.sqrt(max(0.0, 1 - u * u - v * v)), v)).normalized()
        p = Vector((d.x * RX, d.y * RY, d.z * RZ)) * face(d)
        return T @ (p + d * out)
    # eyes, set in their sockets; brows, bushy and silver
    k = Kit()
    for sx in (-1, 1):
        e = surf(.36 * sx, .14, -.01)
        k.lathe(ball(.0108, 6), M_['white'], loc=tuple(e), n=12)
        k.lathe(ball(.0069, 4), M_['eye'], loc=tuple(e + (T.to_3x3() @ Vector((0, -.0072, 0)))), n=10)
    o = k.build('Headmaster eyes'); o.parent = root; parts.append(o)
    for sx in (-1, 1):
        bp = [surf(.14 * sx, .3, .004), surf(.36 * sx, .33, .008), surf(.56 * sx, .29, .006)]
        V, F = tube(catmull(bp, 4), [.009, .012, .013, .012, .011, .01, .009, .008, .006], 8)
        parts.append(obj(f'Headmaster brow {sx}', V, F, M_['hair'], sub=1, parent=root))
    # ears, mostly under the hair
    for sx in (-1, 1):
        V, F = blob(Vector((0, 0, 0)), .012, .028, .034, 12, 8)
        o = obj(f'Headmaster ear {sx}', [tuple(T @ (Vector(v) + Vector((RX * .98 * sx, .005, .0)))) for v in V], F, M_['skin'], sub=1, parent=root)
        parts.append(o)
    # the beard: hugging the jaw from ear to ear, then down to a neat point on the chest; and the moustache
    secs = []
    for j in range(9):
        row = []
        for i in range(21):
            u = -.8 + 1.6 * i / 20
            vt = -.46 + .3 * abs(u / .8) ** 1.5      # the top edge: under the mouth, higher toward the cheeks
            v = vt + (-.93 - vt) * j / 8                # down the face to the chin
            uu = u * math.sqrt(max(.0, 1 - v * v)) * .98
            row.append(surf(uu, v, .006 + .009 * (1 - abs(u))))
        secs.append(row)
    # below the chin: taper to a point
    chin = surf(0, -.9, .02)
    tipz = chin + Vector((0, -.025, -.13))
    rows = [r for r in secs if all(p is not None for p in r)]
    for k_ in range(1, 4):
        t = k_ / 3
        last = rows[-1]
        c = sum(last, Vector()) / len(last)
        rows.append([c.lerp(p, 1 - t * .9) + (tipz - c) * t * .9 + Vector((0, -.01 * t, 0)) for p in last])
    V, F = loft(rows, False)
    o = obj('Headmaster beard', V, F, M_['hair'], sub=2, solid=.02, parent=root)
    parts.append(o)
    for sx in (-1, 1):
        mp = [surf(.02 * sx, -.38, .012), surf(.2 * sx, -.42, .014), surf(.36 * sx, -.55, .012), surf(.42 * sx, -.68, .008)]
        V, F = tube(catmull(mp, 4), [.007, .01, .011, .011, .01, .009, .008, .007, .006, .004, .003, .002, .002], 8)
        parts.append(obj(f'Headmaster moustache {sx}', V, F, M_['hair'], sub=1, parent=root))
    # the hair: swept back from a high forehead, over the top, down the back to the collar
    def hair_warp(d):
        return face(d) * 1.0
    Vh, Fh = blob(Vector((0, 0, 0)), RX * 1.07, RY * 1.07, RZ * 1.07, 64, 44, hair_warp)
    keep = []
    for f in Fh:
        c = sum((Vector(Vh[i]) for i in f), Vector()) / len(f)
        d = Vector((c.x / RX, c.y / RY, c.z / RZ)).normalized()
        front = -d.y
        # off the face; above the ears at the sides; all of the back
        if d.z > .5 - .22 * (1 - front) or (front < -.12 and d.z > -.45) or front < -.3:
            keep.append(f)
    used = sorted({i for f in keep for i in f}); idx = {i: n for n, i in enumerate(used)}
    Vh2 = [tuple(T @ (Vector(Vh[i]) + Vector((0, .004, .012)))) for i in used]
    Fh2 = [tuple(idx[i] for i in f) for f in keep]
    o = obj('Headmaster hair', Vh2, Fh2, M_['hair'], sub=1, solid=.014, parent=root)
    parts.append(o)
    # the back of the hair falls to the collar
    secs = []
    for j in range(6):
        t = j / 5
        z = hc.z - .02 - .2 * t
        row = []
        for i in range(17):
            a = math.radians(-55 + 110 * i / 16)
            rx_, ry_ = RX * (1.05 - .1 * t), RY * (1.0 - .05 * t)
            row.append(Vector((hc.x + rx_ * math.sin(a), hc.y + .02 + ry_ * math.cos(a), z)))
        secs.append(row)
    V, F = loft(secs, False)
    parts.append(obj('Headmaster hair fall', V, F, M_['hair'], sub=1, solid=.02, parent=root))
    # --- his right arm, raised, the wand held high and a little forward
    sh = Vector((.2, -.01, 1.42)); el = Vector((.4, -.13, 1.58)); wr = Vector((.43, -.24, 1.9))
    pts = catmull([sh, sh.lerp(el, .5) + Vector((.02, 0, -.02)), el, el.lerp(wr, .5) + Vector((.02, 0, 0)), wr], 5)
    rad = [.058 + .016 * (i / (len(pts) - 1)) ** 2 for i in range(len(pts))]
    V, F = tube(pts, rad, 16, True, False)
    parts.append(obj('Headmaster sleeve', V, F, M_['robe'], sub=1, parent=root))
    # a fold of sleeve hanging from the forearm (it has slipped down toward the elbow), and a gold cuff
    V, F = tube([wr - (wr - el).normalized() * .03, wr + (wr - el).normalized() * .004], [.077, .075], 16)
    parts.append(obj('Headmaster cuff', V, F, M_['gold'], sub=1, parent=root))
    # the hand: a fist round the wand, the thumb along it
    ax = (wr - el).normalized()
    hcn = wr + ax * .055
    V, F = blob(Vector((0, 0, 0)), .031, .037, .042, 16, 12)
    R_ = ax.to_track_quat('Z', 'Y').to_matrix().to_4x4()
    parts.append(obj('Headmaster hand', [tuple(Matrix.Translation(hcn) @ R_ @ Vector(v)) for v in V], F, M_['skin'], sub=1, parent=root))
    for i in range(4):                                  # knuckles
        p = hcn + R_.to_3x3() @ Vector((-.019 + .013 * i, -.031, .008 + .003 * i))
        V, F = blob(p, .009, .01, .01, 8, 6)
        parts.append(obj(f'Headmaster knuckle {i}', V, F, M_['skin'], sub=0, parent=root))
    # the wand: dark wood, a gold ring at the grip, pointing up and a little forward
    wd = Vector((.12, -.3, 1.0)).normalized()
    w0 = hcn - wd * .07; w1 = hcn + wd * .36
    V, F = tube([w0, hcn, w1], [.011, .009, .0035], 10)
    parts.append(obj('Headmaster wand', V, F, M_['wand'], sub=0, parent=root))
    V, F = tube([hcn + wd * .045, hcn + wd * .055], [.0115, .0115], 10)
    parts.append(obj('Wand ring', V, F, M_['gold'], sub=0, parent=root))
    V, F = blob(w1, .012, .012, .012, 10, 8)
    tip = obj('Wand tip', V, F, M_['tip'], sub=0, parent=root)
    tip.visible_shadow = False
    parts.append(tip)
    # --- shoes peeking from under the robe
    for sx in (-1, 1):
        V, F = blob(Vector((.09 * sx, -.31, .025)), .045, .1, .028, 12, 8)
        parts.append(obj(f'Headmaster shoe {sx}', V, F, mat('Shoe leather', (.02, .012, .008), .35, coat=.4), sub=1, parent=root))
    info = {'head': at(hc + Vector((0, -.06, .0))), 'tip': at(w1), 'top': at((0, 0, 1.86)), 'feet': at((0, 0, 0)),
            'gem': at(pc), 'tipmat': M_['tip'], 'gemmat': M_['gem'], 'root': root}
    return info

# ---------- the pillar of ice ----------
def ice_material():
    m, out = bare('Pillar ice')
    tc = N(m, 'ShaderNodeTexCoord')
    gl = N(m, 'ShaderNodeBsdfGlass'); gl.inputs['IOR'].default_value = 1.31; gl.inputs['Color'].default_value = (.8, .92, 1.0, 1)
    # frost in patches, cracks as a bump
    nz = N(m, 'ShaderNodeTexNoise', Scale=2.2, Detail=6.0, Roughness=.6); L(m, tc.outputs['Object'], nz.inputs['Vector'])
    L(m, map_r(m, nz.outputs['Fac'], .45, .75, .01, .12), gl.inputs['Roughness'])
    vo = N(m, 'ShaderNodeTexVoronoi', Scale=7.0); vo.feature = 'DISTANCE_TO_EDGE'; L(m, tc.outputs['Object'], vo.inputs['Vector'])
    crack = M(m, 'MULTIPLY', map_r(m, vo.outputs['Distance'], 0, .02, 1, 0), map_r(m, nz.outputs['Fac'], .5, .62, 0, 1))
    bp = N(m, 'ShaderNodeBump', Strength=.35); L(m, crack, bp.inputs['Height']); L(m, bp.outputs[0], gl.inputs['Normal'])
    # a cold glow at the glancing edges, so the pillar reads in the dark
    lw = N(m, 'ShaderNodeLayerWeight', Blend=.4)
    e = N(m, 'ShaderNodeEmission'); e.inputs['Color'].default_value = (.45, .7, 1.0, 1)
    L(m, M(m, 'MULTIPLY', lw.outputs['Fresnel'], .25), e.inputs['Strength'])
    ad = N(m, 'ShaderNodeAddShader'); L(m, gl.outputs[0], ad.inputs[0]); L(m, e.outputs[0], ad.inputs[1])
    # white frost where the cracks are
    fz = N(m, 'ShaderNodeBsdfDiffuse'); fz.inputs['Color'].default_value = (.85, .92, 1.0, 1)
    mx = N(m, 'ShaderNodeMixShader'); L(m, M(m, 'MULTIPLY', crack, .4), mx.inputs['Fac']); L(m, ad.outputs[0], mx.inputs[1]); L(m, fz.outputs[0], mx.inputs[2])
    L(m, mx.outputs[0], out.inputs['Surface'])
    va = N(m, 'ShaderNodeVolumeAbsorption'); va.inputs['Color'].default_value = (.7, .88, 1.0, 1); va.inputs['Density'].default_value = .2
    L(m, va.outputs[0], out.inputs['Volume'])
    return m

def ice_pillar(c):
    m = ice_material()
    rr = random.Random(9)
    objs = []
    # the main column: a rough many-sided crystal, its top broken into a crown of points
    n = 11
    rad = [ICE_R * rr.uniform(.85, 1.12) for _ in range(n)]
    secs = []
    for z in (0.0, .4, .9, 1.4, 1.9, 2.2):
        sec = []
        for i in range(n):
            a = 2 * math.pi * i / n + .2
            r = rad[i] * (1.05 - .07 * z / 2.2) * rr.uniform(.95, 1.05)
            sec.append(Vector((c.x + r * math.cos(a), c.y + r * math.sin(a) * .92, z)))
        secs.append(sec)
    top = []
    for i, p in enumerate(secs[-1]):
        q = Vector((c.x, c.y, p.z)) + (p - Vector((c.x, c.y, p.z))) * rr.uniform(.6, .9)
        top.append(q + Vector((0, 0, rr.uniform(.05, .6))))
    secs.append(top)
    V, F = loft(secs, True, True, True)
    o = obj('Ice pillar', V, F, m, smooth_=False)
    modifier(o, 'BEVEL', width=.02, segments=2, limit_method='ANGLE')
    objs.append(o)
    # crystals crowding its foot, leaning out
    for k in range(8):
        a = 2 * math.pi * (k + rr.uniform(-.3, .3)) / 8
        r0 = ICE_R * rr.uniform(.8, 1.0)
        base_ = Vector((c.x + r0 * math.cos(a), c.y + r0 * math.sin(a), -.05))
        d = Vector((math.cos(a) * rr.uniform(.4, .9), math.sin(a) * rr.uniform(.4, .9), 1.0)).normalized()
        h = rr.uniform(.25, .65)
        w = rr.uniform(.09, .18)
        sides = 6
        q = d.to_track_quat('Z', 'Y').to_matrix()
        ring = [base_ + q @ Vector((w * math.cos(2 * math.pi * i / sides), w * math.sin(2 * math.pi * i / sides), 0)) for i in range(sides)]
        mid = [base_ + q @ Vector((w * .9 * math.cos(2 * math.pi * i / sides), w * .9 * math.sin(2 * math.pi * i / sides), h * .7)) for i in range(sides)]
        tipv = base_ + d * h
        V = [tuple(p) for p in ring + mid] + [tuple(tipv)]
        F = [tuple(range(sides))[::-1]]
        for i in range(sides):
            j = (i + 1) % sides
            F.append((i, j, sides + j, sides + i)); F.append((sides + i, sides + j, 2 * sides))
        objs.append(obj(f'Ice crystal {k}', V, F, m, smooth_=False))
    return objs, m

def meltwater(c):
    """After the thaw: a pool of meltwater and broken ice at his feet."""
    wm = mat('Meltwater', (.02, .025, .03), .02, coat=1.0, coat_roughness=.01, transmission=.0)
    rr = random.Random(31)
    n = 40; V = [tuple(c + Vector((0, 0, .006)))]
    for i in range(n):
        a = 2 * math.pi * i / n
        r = 1.05 * (1 + .25 * math.sin(a * 3 + 1) + .15 * math.sin(a * 7 + 2))
        V.append(tuple(c + Vector((r * math.cos(a), r * math.sin(a) * .9 - .15, .006))))
    F = [(0, 1 + i, 1 + (i + 1) % n) for i in range(n)]
    pool = obj('Meltwater', V, F, wm, smooth_=False)
    ice = bpy.data.materials.get('Pillar ice')
    objs = [pool]
    for k in range(11):
        a = rr.uniform(0, 2 * math.pi); r0 = rr.uniform(.4, 1.0)
        p = c + Vector((r0 * math.cos(a), r0 * math.sin(a) * .9 - .1, .0))
        s = rr.uniform(.025, .07)
        V, F = blob(Vector((0, 0, 0)), s, s * rr.uniform(.6, 1.2), s * rr.uniform(.5, .9), 6, 4)
        o = obj(f'Ice shard {k}', [tuple(Euler((rr.uniform(0, 3), rr.uniform(0, 3), rr.uniform(0, 3))).to_matrix() @ Vector(v) + p + Vector((0, 0, s * .2))) for v in V], F, ice, smooth_=False)
        objs.append(o)
    return objs

# ---------- the storm's leavings ----------
def snow_drifts():
    sn = mat('Drift snow', (.82, .87, .97), .55, subsurface=.4, coat=.1)
    tc = N(sn, 'ShaderNodeTexCoord'); vo = N(sn, 'ShaderNodeTexVoronoi', Scale=900.0); L(sn, tc.outputs['Object'], vo.inputs['Vector'])
    L(sn, map_r(sn, vo.outputs['Distance'], 0, .12, .05, .6), P(sn).inputs['Roughness'])            # glints
    # the drift down the aisle (floor) and over the front of the dais; deepest toward the window
    def h(x, y):
        k = max(0.0, min(1.0, (y - 9.0) / 14.0))
        side = max(0.0, 1 - (abs(x) / 1.3) ** 2)
        n1 = noise.noise(Vector((x * 1.3, y * .5, 1.7))) * .5 + .5
        n2 = noise.noise(Vector((x * 5.0, y * 1.2, 4.1))) * .5 + .5
        near = max(0.0, min(1.0, (y - 12.5) / 3.0))
        return (.02 + .08 * k * k) * side * (n1 * 1.7 - .72 + .4 * k) * (.7 + .6 * n2) * near
    for name, (xa, xb, ya, yb, zb) in (('Aisle drift', (-1.55, 1.55, 8.0, 17.45, 0.0)), ('Dais drift', (-1.9, 1.9, 18.02, 18.5, DAIS_Z))):
        nx, ny = 70, int((yb - ya) * 14)
        V, F, H_ = [], [], []
        for j in range(ny + 1):
            for i in range(nx + 1):
                x = xa + (xb - xa) * i / nx; y = ya + (yb - ya) * j / ny
                hh = h(x, y) * (1.6 if zb else 1.0)
                H_.append(hh)
                V.append((x, y, zb - .012 + max(hh, -.03)))             # the sheet dips under the stones where the drift thins out, so its edge is a smooth line, not a staircase
        for j in range(ny):
            for i in range(nx):
                a = j * (nx + 1) + i
                q = (a, a + 1, a + nx + 2, a + nx + 1)
                if max(H_[k] for k in q) > .012: F.append(q)            # only cells that reach above the floor (the rest lie hidden under it)
        o = obj(name, V, F, sn, smooth_=True)
    # a little snow lying on each of the tables' far ends and the dais step
    for tx in TABLES:
        V, F = [], []
        for j in range(30):
            for i in range(9):
                x = tx - .5 + i / 8; y = 12.0 + 4.6 * j / 29
                V.append((x, y, TOP + .012 + .025 * max(0.0, noise.noise(Vector((x * 3, y * 2, 3.3)))) * (y - 12) / 4.6))
        for j in range(29):
            for i in range(8):
                a = j * 9 + i
                F.append((a, a + 1, a + 10, a + 9))
        obj(f'Table snow {tx}', V, F, sn, smooth_=True)

def burst_window():
    """The great window as the storm left it: the casements flung open, the glass of the head gone."""
    bpy.data.objects['Great window'].hide_render = True
    rr = random.Random(4)
    org = Vector((0, YE + .55, FAR_SILL))
    LIGHTS3 = [(-FAR_W, -1.24), (-1.06, 1.06), (1.24, FAR_W)]
    TIERS = [(FAR_SILL, 6.52), (6.68, FAR_SPRING)]
    for li, (x0, x1) in enumerate(LIGHTS3):
        xm = (x0 + x1) / 2
        for ti, (z0, z1) in enumerate(TIERS):
            for side, (a, b, hx) in enumerate(((x0, xm, x0), (xm, x1, x1))):
                k = Kit()
                lz0, lz1 = z0 - FAR_SILL + .02, z1 - FAR_SILL - .02
                if rr.random() < .6:
                    k.add([(a + .01 - hx, 0, lz0), (b - .01 - hx, 0, lz0), (b - .01 - hx, 0, lz1), (a + .01 - hx, 0, lz1)], [(0, 1, 2, 3)], FAR_GLASS)
                fw = .045
                for (u0, u1, w0, w1) in ((a, b, lz0, lz0 + fw), (a, b, lz1 - fw, lz1), (a, a + fw, lz0, lz1), (b - fw, b, lz0, lz1)):
                    k.box(u0 - hx, u1 - hx, -.03, .03, w0, w1, MAT['iron'])
                o = k.build(f'Casement {li}{ti}{side}')
                o.location = (hx, org.y, FAR_SILL)
                sgn = -1 if side == 0 else 1
                o.rotation_euler = (0, 0, math.radians(sgn * rr.uniform(64, 96)))

def drag_lantern():
    """The Lantern, torn down on its chain: it hangs dark at the foot of the dais, a little askew."""
    lo = bpy.data.objects['The Lantern']
    lo.location = LAN; lo.rotation_euler = (math.radians(4), math.radians(-7), math.radians(12))
    ch = bpy.data.objects.get('Lantern chain')
    if ch: bpy.data.objects.remove(ch, do_unlink=True)
    # its chain runs straight up into the dark of the roof, where it caught on a beam
    k = Kit(); rv, rf = torus_geo(.07, .018, 10, 5, 1.0)
    z = LAN.z + LANTERN_SCALE * 1.52; i = 0
    while z < 17.6:
        k.add(rv, rf, MAT['iron'], TRS((LAN.x, LAN.y, z), (math.pi / 2, 0, (i % 2) * math.pi / 2), (1, 1.7, 1)), True)
        z += .19; i += 1
    k.build('Lantern chain')
    return lo

# ---------- the looks ----------
def emission_strength(m, v):
    n = m.node_tree.nodes.get('Emission')
    if n: n.inputs['Strength'].default_value = v
    elif 'Principled BSDF' in m.node_tree.nodes: P(m).inputs['Emission Strength'].default_value = v

def sky_dawn(k):
    m = bpy.data.materials['Enchanted sky']
    nt = m.node_tree
    e = next(n for n in nt.nodes if n.type == 'EMISSION')
    if 'Dawn mix' not in nt.nodes:
        src = e.inputs['Color'].links[0].from_socket
        tc = nt.nodes.new('ShaderNodeTexCoord')
        nrm = nt.nodes.new('ShaderNodeVectorMath'); nrm.operation = 'NORMALIZE'; nt.links.new(tc.outputs['Object'], nrm.inputs[0])
        sep = nt.nodes.new('ShaderNodeSeparateXYZ'); nt.links.new(nrm.outputs['Vector'], sep.inputs[0])
        cr = nt.nodes.new('ShaderNodeValToRGB'); nt.links.new(sep.outputs['Z'], cr.inputs['Fac'])
        els = cr.color_ramp.elements
        els[0].position = 0.0; els[0].color = (1.0, .48, .26, 1)
        els[1].position = .5; els[1].color = (.12, .22, .55, 1)
        for pos, col in ((.08, (1.0, .62, .38, 1)), (.2, (.75, .5, .55, 1)), (.32, (.35, .38, .7, 1))):
            el = els.new(pos); el.color = col
        mx = nt.nodes.new('ShaderNodeMix'); mx.data_type = 'RGBA'; mx.name = 'Dawn mix'
        fa = [x for x in mx.inputs if x.name == 'Factor' and x.type == 'VALUE'][0]
        A_ = [x for x in mx.inputs if x.name == 'A' and x.type == 'RGBA'][0]; B_ = [x for x in mx.inputs if x.name == 'B' and x.type == 'RGBA'][0]
        nt.links.new(src, A_); nt.links.new(cr.outputs['Color'], B_)
        nt.links.new([x for x in mx.outputs if x.type == 'RGBA'][0], e.inputs['Color'])
    mx = nt.nodes['Dawn mix']
    [x for x in mx.inputs if x.name == 'Factor' and x.type == 'VALUE'][0].default_value = k
    nt.nodes['Aurora'].outputs[0].default_value = 1.0 - k * .9

STATE_BASE = {}
def remember():
    for grp, objs in LIGHTS.items():
        for o in objs: STATE_BASE[o.name] = o.data.energy
    for m in bpy.data.materials:
        if m.node_tree and 'Emission' in m.node_tree.nodes: STATE_BASE['m:' + m.name] = m.node_tree.nodes['Emission'].inputs['Strength'].default_value
        elif m.node_tree and 'Principled BSDF' in m.node_tree.nodes: STATE_BASE['m:' + m.name] = P(m).inputs['Emission Strength'].default_value

def restore():
    for grp, objs in LIGHTS.items():
        for o in objs: o.data.energy = STATE_BASE[o.name]
    for m in bpy.data.materials:
        k = 'm:' + m.name
        if k in STATE_BASE: emission_strength(m, STATE_BASE[k])

def set_look(look, hm, ice, melt, extra):
    restore()
    dark = look != 'dawn'
    hall_emits = EMIT['flame'] + EMIT['candle'] + EMIT['bulb']
    if dark:
        for grp in ('fire', 'candle', 'tree', 'fill'):
            for o in LIGHTS[grp]: o.data.energy = 0.0
        for m in hall_emits: emission_strength(m, 0.0)
        emission_strength(MAT['ember'], STATE_BASE['m:' + MAT['ember'].name] * .12)       # the fire bowls: a few embers
        for o in LIGHTS['moon']:
            o.data.energy = STATE_BASE[o.name] * (2.6 if 'great window' in o.name else .55)
        sky_dawn(0.0)
        bpy.data.materials['Enchanted sky'].node_tree.nodes['Aurora'].outputs[0].default_value = .35
        H.STATE = 'hush'
    else:
        for o in LIGHTS['moon']:
            o.data.energy = STATE_BASE[o.name] * (1.4 if 'great window' in o.name else .8)
            o.data.color = (1.0, .66, .5) if 'great window' in o.name else (.8, .7, .8)
        sky_dawn(1.0)
        H.STATE = 'normal'
    if dark:
        for o in LIGHTS['moon']:
            o.data.color = (.55, .68, 1.0) if 'great window' in o.name else (.5, .62, 1.0)
    # the player's light, the Headmaster's light, the Lantern's light
    extra['player'].data.energy = {'ice-wand': 420.0, 'free': 110.0}.get(look, 0.0)
    extra['player_near'].data.energy = {'ice-wand': 70.0, 'free': 18.0}.get(look, 0.0)
    extra['tip'].data.energy = {'free': 65.0, 'dawn': 25.0}.get(look, 0.0)
    emission_strength(hm['tipmat'], {'free': 40.0, 'dawn': 25.0}.get(look, 0.0))
    P(hm['gemmat']).inputs['Emission Strength'].default_value = 3.0 if look == 'dawn' else .0
    extra['lantern'].data.energy = 260.0 if look == 'dawn' else 0.0
    for o in ice: o.hide_render = look not in ('ice-moon', 'ice-wand')
    for o in melt: o.hide_render = look in ('ice-moon', 'ice-wand')

def screen(cam, p):
    from bpy_extras.object_utils import world_to_camera_view
    q = world_to_camera_view(S, cam, Vector(p)); return [round(q.x, 4), round(1 - q.y, 4)]

def box_on_screen(cam, objs):
    from bpy_extras.object_utils import world_to_camera_view
    bpy.context.view_layer.update()
    xs, ys = [], []
    for o in objs:
        for c in o.bound_box:
            q = world_to_camera_view(S, cam, o.matrix_world @ Vector(c)); xs.append(q.x); ys.append(1 - q.y)
    return [round(min(xs), 4), round(min(ys), 4), round(max(xs), 4), round(max(ys), 4)]

# ---------- the Headmaster alone, for trying his look ----------
def figure_only():
    S.render.film_transparent = False
    S.world.node_tree.nodes['Background'].inputs[0].default_value = (.02, .025, .04, 1)
    hm = headmaster(Vector((0, 0, 0)))
    emission_strength(hm['tipmat'], 30.0)
    mesh_from('Floor', [(-4, -4, 0), (4, -4, 0), (4, 4, 0), (-4, 4, 0)], [(0, 1, 2, 3)]).data.materials.append(mat('Floor', (.08, .07, .06), .6))
    if A.get('ice'): ice_pillar(Vector((0, 0, 0)))
    area_light('Key', (-2.2, -3.0, 3.0), (0, 0, 1.4), 500, (1.0, .85, .65), 2.0)
    area_light('Rim', (1.8, 2.6, 2.6), (0, 0, 1.6), 600, (.55, .68, 1.0), 1.4)
    area_light('Fill', (2.5, -2.5, 1.0), (0, 0, 1.2), 90, (.75, .82, 1.0), 3.0)
    cam = camera((0.35, -4.2, 1.45), (0.1, 0, 1.25), lens=50)
    if A.get('close'): cam = camera((0.15, -1.3, 1.72), (0.05, 0, 1.68), lens=50)
    S.cycles.samples = 96
    S.view_settings.exposure = 0
    finish('longnight-figure', (1, 1), (1200, 1200), preview_frame=1)

# ---------- the hall ----------
def main():
    cam0, hinges = H.build()
    for h in hinges: h.rotation_euler = (0, 0, math.radians(97 if h.location.x < 0 else -97))
    loc, tgt, lens = CAM
    cam = camera(tuple(loc), tuple(tgt), lens=lens, name='Long night camera')
    cam.data.sensor_fit = 'HORIZONTAL'; cam.data.sensor_width = 36; cam.data.clip_end = 400
    S.camera = cam
    bpy.data.objects.remove(cam0, do_unlink=True)
    burst_window()
    drag_lantern()
    snow_drifts()
    hm = headmaster(HM)
    ice, _ = ice_pillar(HM)
    melt = meltwater(HM)
    extra = {
        # the player's wand-light: from where they stand, warm, falling on everything in front of them
        'player': point_light('Player wand light', (0.35, 9.4, 1.75), 0.0, (1.0, .8, .55), .25),
        'player_near': point_light('Player wand light, near the Headmaster', (0.2, 13.8, 2.3), 0.0, (1.0, .82, .58), .4),
        'tip': point_light('Headmaster wand light', tuple(hm['tip'] + Vector((0, -.05, .02))), 0.0, (1.0, .84, .6), .03),
        'lantern': point_light('Lantern light', tuple(LAN), 0.0, (1.0, .62, .25), .15),
    }
    for o in extra.values(): o.visible_camera = False
    for k_ in ('player', 'player_near'): extra[k_].visible_volume_scatter = False
    H.haze_volume(float(A.get('air', .006)))
    H.post()
    remember()
    S.render.resolution_x, S.render.resolution_y = 1920, 1080
    S.render.resolution_percentage = 100
    S.frame_start = S.frame_end = 1
    S.cycles.samples = int(A.get('final_samples', 320))
    bpy.context.view_layer.update()
    info = {'size': [1920, 1080], 'lantern': screen(cam, LAN),
            'flame': round(screen(cam, LAN - Vector((0, 0, FLAME_H / 2)))[1] - screen(cam, LAN + Vector((0, 0, FLAME_H / 2)))[1], 4),
            'head': screen(cam, hm['head']), 'tip': screen(cam, hm['tip']), 'top': screen(cam, hm['top']), 'feet': screen(cam, hm['feet']),
            'gem': screen(cam, hm['gem']), 'ice': box_on_screen(cam, ice[:1]), 'window': screen(cam, (0, YE + .5, 5.6)),
            'figure': box_on_screen(cam, [o for o in bpy.data.objects if o.name.startswith('Headmaster') and o.type == 'MESH'])}
    print('JSON', info)
    if A.get('save'):
        with open(os.path.join(HERE, '..', 'media', 'longnight.json'), 'w') as f: json.dump(info, f)
        bpy.ops.file.pack_all()
    looks = [A['look']] if A.get('look') else LOOKS
    for look in looks:
        set_look(look, hm, ice, melt, extra)
        H.post()                                    # the haze's colour follows the look (cold in the dark, warm at dawn)
        S.view_settings.exposure = float(A.get('exposure', {'ice-moon': .35, 'ice-wand': .2, 'free': .25, 'dawn': 0.0}[look]))
        if A.get('save'):
            path = os.path.join(HERE, 'out', f'longnight-{look}.blend')
            bpy.ops.wm.save_as_mainfile(filepath=path, compress=True, copy=True)
            print('SAVED', path)

if ONLY == 'figure': figure_only()
else: main()
