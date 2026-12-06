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
from mathutils import Vector, Matrix, Euler, Quaternion, noise
import numpy as np
from sculpt import Blob, Strands, coords, paint, shape_keys, key_loop, smoothstep, _fcurves

A = H.A
ONLY = A.get('only')
LOOKS = ['ice-moon', 'ice-wand', 'free', 'dawn']
RL = random.Random(1225)
S = bpy.context.scene

# ---------- where things are (metres, the hall's plan: y down the hall, z up) ----------
HM = Vector((0.45, 16.95, 0.0))          # the Headmaster's feet: in the aisle, at the foot of the dais
LAN0 = Vector((-1.5, 17.2, .6))         # the torn-down Lantern's flame point (before it settles onto the floor)
LAN_SCALE = .9                           # it was LANTERN_SCALE up in the roof; seen close it is a little smaller
CAM = (Vector((0.0, float(A.get('camy', 9.6)), 1.42)), Vector((0.12, 16.95, 1.95)), 30.0)   # place, target, lens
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
    # plum velvet, with a gold border down the front and round the hem (worked out on the figure's own coordinates),
    # a little darker toward the floor
    rv, out = bare('Headmaster robe')
    tc = N(rv, 'ShaderNodeTexCoord'); sep = N(rv, 'ShaderNodeSeparateXYZ'); L(rv, tc.outputs['Object'], sep.inputs[0])
    front = M(rv, 'LESS_THAN', sep.outputs['Y'], -.05)
    band = M(rv, 'MULTIPLY', M(rv, 'LESS_THAN', M(rv, 'ABSOLUTE', sep.outputs['X']), .05), M(rv, 'MULTIPLY', front, M(rv, 'LESS_THAN', sep.outputs['Z'], 1.02)))
    hem = M(rv, 'LESS_THAN', sep.outputs['Z'], .085)
    gold_ = M(rv, 'MAXIMUM', band, hem)
    wv = N(rv, 'ShaderNodeTexWave', Scale=22.0, Distortion=4.0, Detail=3.0); L(rv, tc.outputs['Object'], wv.inputs['Vector'])
    vel = N(rv, 'ShaderNodeBsdfPrincipled')
    L(rv, mixc(rv, map_r(rv, sep.outputs['Z'], 0, .9, 0, 1), (.03, .006, .022), (.085, .016, .06)), vel.inputs['Base Color'])
    vel.inputs['Roughness'].default_value = .6
    vel.inputs['Sheen Weight'].default_value = 1.0; vel.inputs['Sheen Roughness'].default_value = .32
    vel.inputs['Sheen Tint'].default_value = (.9, .6, .95, 1)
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
    mn = mat('Headmaster mantle', (.014, .05, .03), .8, sheen=.7, sheen_roughness=.45)
    tc = N(mn, 'ShaderNodeTexCoord'); wv = N(mn, 'ShaderNodeTexWave', Scale=90.0, Distortion=1.0, Detail=2.0); wv.wave_type = 'BANDS'
    L(mn, tc.outputs['Object'], wv.inputs['Vector'])
    bp = N(mn, 'ShaderNodeBump', Strength=.08); L(mn, wv.outputs['Fac'], bp.inputs['Height']); L(mn, bp.outputs[0], P(mn).inputs['Normal'])
    m['mantle'] = mn
    m['lining'] = mat('Mantle lining', (.34, .21, .07), .35, sheen=.4)
    # the fur collar: pale, soft, a little grey at the tips
    fr = mat('Fur collar', (.2, .17, .14), .9, sheen=.5, sheen_roughness=.6)
    tc = N(fr, 'ShaderNodeTexCoord'); nz = N(fr, 'ShaderNodeTexNoise', Scale=160.0, Detail=10.0, Roughness=.7); L(fr, tc.outputs['Object'], nz.inputs['Vector'])
    bp = N(fr, 'ShaderNodeBump', Strength=.7); L(fr, nz.outputs['Fac'], bp.inputs['Height']); L(fr, bp.outputs[0], P(fr).inputs['Normal'])
    L(fr, mixc(fr, nz.outputs['Fac'], (.09, .075, .06), (.3, .27, .23)), P(fr).inputs['Base Color'])
    m['fur'] = fr
    # skin: warm, with rosy cheeks and nose (painted onto the head as 'blush')
    sk = mat('Headmaster skin', (.6, .38, .29), .45, subsurface=.18, coat=.08, coat_roughness=.35)
    try:
        P(sk).inputs['Subsurface Radius'].default_value = (1.0, .45, .3)
        P(sk).inputs['Subsurface Scale'].default_value = .01
    except Exception: pass
    at = N(sk, 'ShaderNodeAttribute'); at.attribute_name = 'blush'
    L(sk, mixc(sk, at.outputs['Fac'], (.6, .38, .29), (.72, .25, .2)), P(sk).inputs['Base Color'])
    tc = N(sk, 'ShaderNodeTexCoord'); nz = N(sk, 'ShaderNodeTexNoise', Scale=220.0, Detail=8.0); L(sk, tc.outputs['Object'], nz.inputs['Vector'])
    bp = N(sk, 'ShaderNodeBump', Strength=.06); L(sk, nz.outputs['Fac'], bp.inputs['Height']); L(sk, bp.outputs[0], P(sk).inputs['Normal'])
    m['skin'] = sk
    # white hair and beard: chunky stylised locks, warm grey at the root to bright white at the tips, fine strands
    # running along each lock (its UV: u round it, v from root to tip)
    hr = mat('White hair', (.8, .78, .75), .4, sheen=.6, sheen_roughness=.35, coat=.2, coat_roughness=.25)
    uv = N(hr, 'ShaderNodeUVMap'); sp = N(hr, 'ShaderNodeSeparateXYZ'); L(hr, uv.outputs['UV'], sp.inputs[0])
    mp = N(hr, 'ShaderNodeMapping'); mp.inputs['Scale'].default_value = (34.0, 2.5, 1.0); L(hr, uv.outputs['UV'], mp.inputs['Vector'])
    nz = N(hr, 'ShaderNodeTexNoise', Scale=1.0, Detail=5.0, Roughness=.6); L(hr, mp.outputs['Vector'], nz.inputs['Vector'])
    root = ramp(hr, sp.outputs['Y'], [(0.0, (.32, .3, .28)), (.35, (.68, .66, .62)), (1.0, (.92, .91, .88))])
    L(hr, mixc(hr, map_r(hr, nz.outputs['Fac'], .35, .65, 0, .45), root, (.45, .44, .42), 'MULTIPLY'), P(hr).inputs['Base Color'])
    bp = N(hr, 'ShaderNodeBump', Strength=.45); L(hr, nz.outputs['Fac'], bp.inputs['Height']); L(hr, bp.outputs[0], P(hr).inputs['Normal'])
    m['hair'] = hr
    m['hair_core'] = mat('Beard core', (.5, .49, .47), .55, sheen=.5)
    # the eyes: a glossy white, a warm hazel iris, a dark pupil, and a spark of light in each
    m['white'] = mat('Eye white', (.62, .58, .54), .3, coat=1.0, coat_roughness=.02)
    m['iris'] = mat('Eye iris', (.16, .085, .03), .25, coat=1.0, coat_roughness=.02)
    m['pupil'] = mat('Eye pupil', (.005, .004, .004), .2, coat=1.0, coat_roughness=.02)
    m['spark'] = emit('Eye spark', (1.0, .95, .85), 6.0)
    m['linen'] = mat('Undersleeve', (.42, .36, .27), .7, sheen=.4)
    m['gold'] = metal('Chain gold', (1.0, .72, .32), .2, .08)
    m['wand'] = wood('Wand wood', (.07, .035, .015), 'Z', .35, .3, 9.0)
    m['gem'] = mat('Pendant gem', (.9, .45, .08), .05, transmission=.6, emission=(1.0, .55, .15), emission_strength=.0)
    m['tip'] = emit('Wand tip light', (1.0, .86, .6), 0.0)
    m['shoe'] = mat('Shoe leather', (.03, .016, .01), .35, coat=.4)
    return m

# ---------- the Headmaster ----------
# An original figure, stylised (about five heads tall): a big bald head with a fringe of white hair, huge bushy brows,
# a round red nose, smiling eyes, and a long white beard down over a round belly; a plum robe, a pine-green mantle
# with a deep fur collar, wide bell sleeves, big hands. His wand is raised in his left hand (screen right); his right
# hand (screen left) is held out, open. Built in his own coordinates: feet at the origin, facing -y, z up.
HC = Vector((0.0, -.1, 1.59))                                       # the middle of his head
RH = Matrix.Rotation(math.radians(9), 3, 'Z') @ Matrix.Rotation(math.radians(-6), 3, 'X')   # turned to his wand, chin up a little
def hp(x, y, z): return HC + RH @ Vector((x, y, z))                  # a point given in head space (x right, -y front, z up)

ROBE = [(0.0, .5, .43), (.04, .49, .42), (.2, .445, .375), (.45, .395, .325), (.72, .37, .305), (.92, .37, .305), (1.05, .36, .3),
        (1.17, .34, .265), (1.26, .32, .22), (1.32, .285, .17), (1.37, .2, .125), (1.41, .11, .09), (1.45, .085, .075)]
def robe_rxy(z):
    z = max(0.0, min(ROBE[-1][0], z))
    for (za, ax, ay), (zb, bx, by) in zip(ROBE, ROBE[1:]):
        if za <= z <= zb:
            t = (z - za) / (zb - za); t = t * t * (3 - 2 * t)
            return ax + (bx - ax) * t, ay + (by - ay) * t
    return ROBE[-1][1:]
def robe_cy(z): return -.04 * (z / 1.45) ** 2                        # a stoop: the upper body a little forward
def belly(z, th): return .06 * g(z - 1.0, .17) * max(0.0, -math.cos(th)) ** 2
def robe_pt(th, z, extra=0.0):
    rx, ry = robe_rxy(z)
    return Vector(((rx + extra) * math.sin(th), robe_cy(z) - (ry + belly(z, th) + extra) * math.cos(th), z))
def front_y(x, z):
    rx, _ = robe_rxy(z)
    th = math.asin(max(-.95, min(.95, x / max(rx, .05))))
    return robe_pt(th, z).y

def sleeve(ctrl, radii, droops, n=18, ring=28):
    """A wide sleeve along ctrl (shoulder to past the elbow): the cloth's lower side sags into a hanging bell."""
    pts = catmull(ctrl, max(2, n // (len(ctrl) - 1)))
    m_ = len(pts)
    secs, edge = [], []
    for i, p in enumerate(pts):
        u = i / (m_ - 1)
        k = u * (len(radii) - 1); a = min(int(k), len(radii) - 2); f = k - a
        r = radii[a] + (radii[a + 1] - radii[a]) * f
        D = droops[a] + (droops[a + 1] - droops[a]) * f
        t = (pts[min(i + 1, m_ - 1)] - pts[max(i - 1, 0)]).normalized()
        sd = t.cross(Vector((0, 0, 1)))
        if sd.length < 1e-3: sd = Vector((1, 0, 0))
        sd.normalize(); up = sd.cross(t).normalized()
        if up.z < 0: up = -up; sd = -sd
        sec = []
        for j in range(ring):
            a_ = 2 * math.pi * j / ring
            d = sd * math.cos(a_) + up * math.sin(a_)
            q = p + d * r * (1 + .06 * math.sin(a_ * 5 + i * .4) * u)
            q.z -= D * max(0.0, -d.z) ** 1.3
            sec.append(q)
        secs.append(sec)
    return secs

def headmaster(base):
    """Built standing at `base`, facing -y (toward the hall's entrance, where the player stands)."""
    M_ = hm_materials()
    root = empty('Headmaster', base)
    parts = []                                      # (object, motion kinds)
    def part(o, *kinds):
        o.parent = root; parts.append((o, kinds)); return o
    # --- the robe: velvet to the floor over a round belly, folds deepening toward the hem, pooling on the floor
    rr = random.Random(77)
    ph = [rr.uniform(0, 6.28) for _ in range(4)]
    def fold(th, z):
        a = .034 * max(0.0, 1 - z / 1.02) ** 1.3 * (1 + .5 * max(0.0, math.cos(th)))
        return a * (.6 * math.sin(7 * th + ph[0] + .8 * z) + .4 * math.sin(11 * th + ph[1] - .5 * z) + .25 * math.sin(4 * th + ph[2]))
    NS = 120
    rows = [(0.0, .035), (.012, .02)] + [(z, 0.0) for z in [.04 + .035 * i for i in range(40)] if z < 1.45] + [(1.45, 0.0)]
    secs = []
    for z, ex in rows:
        secs.append([robe_pt(2 * math.pi * i / NS, z, ex + fold(2 * math.pi * i / NS, z)) for i in range(NS)])
    V, F = loft(secs, True, False, True)
    part(obj('Headmaster robe', V, F, M_['robe'], sub=1), 'breath', 'robe')
    # --- the mantle: a heavy cape, open at the front and swept back behind both arms, flaring to the floor
    secs = []
    NM = 96
    for z in [1.37, 1.34, 1.3, 1.24, 1.16, 1.06, .94, .8, .64, .48, .32, .18, .08, .035]:
        t = (1.37 - z) / 1.34
        gr = math.radians(32 + 50 * g(z - 1.2, .2))            # its edge on his left (the wand side, +x)
        gl = math.radians(30 + 42 * g(z - 1.12, .22))          # and on his right
        amp = .006 + .048 * t
        sec = []
        for i in range(NM + 1):
            th = gr + (2 * math.pi - gr - gl) * i / NM
            f = amp * (math.sin(th * 9 + 1.1) * .6 + math.sin(th * 5 + 2.3) * .4)
            ex = .045 + .1 * t ** 1.3 + f + (.02 if z > 1.33 else 0)
            p = robe_pt(th, z, ex)
            if z < .2: p.z -= .03 * (1 - math.cos(th)) / 2                # the hem trails at the back
            sec.append(p)
        secs.append(sec)
    V, F = loft(secs, False)
    o = obj('Headmaster mantle', V, F, M_['mantle'], sub=1, solid=.028)
    o.data.materials.append(M_['lining']); o.modifiers['solidify'].material_offset = 1
    part(o, 'breath', 'mantle')
    # --- the fur collar: a deep, lumpy roll round his shoulders and the back of his neck
    b = Blob('Headmaster collar', res=.012)
    for i in range(29):
        th = math.radians(-150 + 300 * i / 28)
        c = robe_pt(th, 1.38, .02) + Vector((0, 0, .025))
        R = .068 * (1 + .18 * noise.noise(Vector((th * 2.0, .3, 1.7)))) * (1 + .25 * (1 - abs(math.cos(th / 2))))
        b.ball(c, R, 2.0)
    for i in range(14):
        th = math.radians(-140 + 280 * i / 13)
        b.ball(robe_pt(th, 1.36, .09), .05, 2.0)
    col = b.mesh('Headmaster collar', voxel=.008); col.data.materials.append(M_['fur'])
    part(col, 'breath')
    # --- the head: one smooth form melted together from soft shapes; dark hollows for the eyes
    b = Blob('Headmaster head', res=.0055)
    E = lambda c, s, st=2.0, rot=None: b.ellipsoid(hp(*c), s, st, (RH @ rot) if rot is not None else RH)
    E((0, .015, .035), (.132, .145, .15))                     # the dome of the skull
    E((0, -.04, -.035), (.118, .11, .12))                     # the face
    E((0, -.04, -.105), (.092, .085, .07))                    # the jaw (under the beard)
    E((0, -.112, .044), (.106, .03, .028), 3.0)               # the brow
    for sx in (-1, 1):
        b.ball(hp(.068 * sx, -.098, -.035), .05, 3.0)         # round cheeks
        b.ball(hp(.05 * sx, -.12, .012), .028, 1.6, neg=True) # eye hollows
        E((.133 * sx, .005, -.01), (.02, .036, .05), 3.0, Matrix.Rotation(math.radians(-12 * sx), 3, 'Z'))   # ears
        b.ball(hp(.03 * sx, -.152, -.06), .021, 4.0)          # the wings of the nose
    b.capsule(hp(0, -.13, .032), hp(0, -.16, -.025), .02, 4.0)   # the bridge of the nose
    b.ball(hp(0, -.168, -.05), .041, 4.0)                     # its round end
    b.capsule(hp(0, .02, -.12), Vector((0, -.04, 1.36)), .07, 2.0)   # the neck
    head = b.mesh('Headmaster head', voxel=.0035, iters=2)
    head.data.materials.append(M_['skin'])
    co = coords(head)
    hl = (co - np.array(HC)) @ np.array(RH)                    # back into head space
    def gs(p, s): return np.exp(-np.sum((hl - np.array(p)) ** 2, axis=1) / s ** 2)
    paint(head, 'blush', np.clip(.85 * gs((.07, -.13, -.04), .045) + .85 * gs((-.07, -.13, -.04), .045) + 1.0 * gs((0, -.2, -.05), .04) + .25 * gs((0, -.16, .1), .06), 0, 1))
    part(head, 'breath')
    # --- the eyes: big, set in the hollows, looking at the player; heavy upper lids make them smile
    look = (CAM[0] - HM - HC).normalized()                    # toward the player (the hall camera), wherever he is built
    k = Kit(); lids = []
    for sx in (-1, 1):
        e = hp(.05 * sx, -.108, .014); er = .025
        k.lathe(ball(er, 8), M_['white'], loc=tuple(e), n=16)
        q = look.to_track_quat('Z', 'Y').to_matrix().to_4x4()
        k.add(*_disc(er * .74, 20, er * .34), M_['iris'], Matrix.Translation(e + look * (er * .68)) @ q, True)
        k.add(*_disc(er * .36, 14, er * .06), M_['pupil'], Matrix.Translation(e + look * (er * .955)) @ q, True)
        sp_ = e + look * (er * 1.03) + (RH @ Vector((-.55, 0, .85))).normalized() * er * .36
        k.lathe(ball(.0032, 4), M_['spark'], loc=tuple(sp_), n=8)
        # the upper lid: a shell over the top of the eye, closing down to just above the pupil
        lv, lf = [], []
        ax_x = (RH @ Vector((1, 0, 0))).normalized(); ax_z = (RH @ Vector((0, 0, 1))).normalized(); ax_y = ax_x.cross(ax_z)   # ax_y: forward
        nphi, nth = 9, 16
        for i in range(nphi):
            phi = math.radians(0 + 80 * i / (nphi - 1))          # from the top of the eye down to just above the pupil
            for j in range(nth):
                th = math.radians(-105 + 210 * j / (nth - 1))
                d = ax_z * math.cos(phi) + (ax_x * math.sin(th) + ax_y * math.cos(th)) * math.sin(phi)
                lv.append(e + d * (er * 1.12))
        for i in range(nphi - 1):
            for j in range(nth - 1):
                a_ = i * nth + j
                lf.append((a_, a_ + 1, a_ + nth + 1, a_ + nth))
        lid = obj(f'Headmaster lid {sx}', lv, lf, M_['skin'], sub=1, solid=.004)
        lid['eye'] = tuple(e); lid['axis'] = tuple(ax_x)
        lids.append(part(lid, 'breath', 'blink'))
    eyes = k.build('Headmaster eyes'); part(eyes, 'breath')
    # --- hair: the long beard, the moustache, the brows, and a fringe round the back of the bald head
    st = Strands()
    chin_z = hp(0, -.1, -.17).z
    beard_mid = []
    for layer, n_, w0, th0, wide in ((0, 15, .052, .03, 1.0), (1, 21, .046, .024, 1.0), (2, 11, .038, .02, .7)):
        for i in range(n_):
            a = (-1 + 2 * i / (n_ - 1)) * wide + rr.uniform(-.04, .04)
            phi = a * math.radians(80)
            if layer == 2: rootl = (.1 * math.sin(phi), -.06 - .1 * math.cos(phi), -.02 - .05 * math.cos(phi))
            else: rootl = (.112 * math.sin(phi), -.04 - .1 * math.cos(phi), -.07 - .055 * math.cos(phi) + .02 * abs(a))
            p0 = hp(*rootl)
            out_ = Vector((p0.x - HC.x, p0.y - HC.y, 0)); out_ = (out_.normalized() + Vector((0, -.6, 0))).normalized()
            p1 = p0 + out_ * .045 + Vector((0, 0, -.05))
            z2, z3 = chin_z - .13, chin_z - .3
            ztip = .99 + .1 * abs(a) ** 1.3 + rr.uniform(-.02, .02) + (.04 if layer == 2 else 0)
            lay = .028 + .03 * layer
            wv = .016 * math.sin(a * 7 + layer * 1.3)
            x2 = p0.x * .95 + a * .02 + wv; x3 = p0.x * .72 + wv; x4 = a * .075
            ctrl = [p0, p1, Vector((x2, front_y(x2, z2) - lay, z2)), Vector((x3, front_y(x3, z3) - lay * .9, z3)),
                    Vector((x4, front_y(x4, ztip) - lay * .7 - .01, ztip))]
            st.add(ctrl, w0 * (1 - .25 * abs(a)), th0, n=22, ring=8, taper=1.1, tip=.1, twist=rr.uniform(-.5, .5))
    for sx in (-1, 1):                                          # the moustache: big and soft, sweeping down into the beard
        for j, (r0, rl) in enumerate((((.012, -.172, -.085), 1.0), ((.032, -.165, -.08), .95), ((.052, -.153, -.074), .85))):
            x0_, y0_, z0_ = r0
            ctrl = [hp(x0_ * sx, y0_, z0_), hp((.07 + .01 * j) * sx, -.172 + .01 * j, -.108), hp((.112 + .01 * j) * sx, -.15, -.15 - .01 * j),
                    hp((.13 + .008 * j) * sx, -.12, -.215 * rl - .02)]
            st.add(ctrl, .03 - .004 * j, .02, n=16, ring=8, taper=1.0, tip=.15)
    for sx in (-1, 1):                                          # the brows: bushy, sweeping up and out
        for j in range(7):
            x = (.012 + .014 * j) * sx
            yb = -.115 - .03 * math.sqrt(max(0.0, 1 - (x / .108) ** 2))
            zr = .046 + .006 * (j % 2)
            ctrl = [hp(x, yb + .008, zr), hp(x + .03 * sx, yb - .014, zr + .022), hp(x + .062 * sx, yb - .004, zr + .016 - .004 * j),
                    hp(x + .085 * sx, yb + .012, zr - .004 - .005 * j)]
            st.add(ctrl, .02, .012, n=12, ring=7, taper=1.0, tip=.2, facing=RH @ Vector((0, -1, .5)))
    for i in range(22):                                         # the fringe: round the back from ear to ear, curling out
        th = math.radians(92 + 176 * i / 21) + rr.uniform(-.05, .05)
        for lev in (-.01, .05):
            zl = lev + rr.uniform(-.012, .012)
            rad_ = .14 * math.sqrt(max(.0, 1 - ((zl - .035) / .16) ** 2))
            d = Vector((math.sin(th), -math.cos(th), 0))
            p0 = Vector((0, .015, .0)) + d * (rad_ * .95) + Vector((0, 0, zl))
            ctrl = [hp(*p0), hp(*(p0 + d * .02 + Vector((0, .005, -.035)))), hp(*(p0 + d * .03 + Vector((0, .015, -.08)))),
                    hp(*(p0 + d * .055 + Vector((0, .02, -.105 - .015 * (lev > 0)))))]
            st.add(ctrl, .028, .015, n=12, ring=7, taper=1.0, tip=.2, facing=RH @ -d)
    hair = st.obj('Headmaster hair', M_['hair'], sub=1)
    part(hair, 'breath', 'beard')
    # under the locks, a soft mass so no gaps show through
    b = Blob('Headmaster beard core', res=.012)
    for i in range(12):
        t = i / 11
        z = chin_z + .02 - t * (chin_z - 1.04)
        y = front_y(0, z) - .02 if z < 1.38 else hp(0, -.08, -.15).y
        b.ellipsoid((0, y, z), (.11 - .05 * t, .05, .07), 2.0)
    core = b.mesh('Headmaster beard core', voxel=.01)
    core.data.materials.append(M_['hair_core'])
    part(core, 'breath', 'beard')
    # --- the arms: wide bell sleeves, linen undersleeves, big hands
    SR, ER, WR = Vector((.27, -.03, 1.3)), Vector((.43, -.17, 1.47)), Vector((.47, -.27, 1.74))   # the wand arm, raised
    SL, EL, WL = Vector((-.27, -.03, 1.3)), Vector((-.4, -.1, 1.02)), Vector((-.46, -.36, 1.08))   # the other, held out
    for nm, (S_, E_, W_), rad, dro, ext in (('left', (SR, ER, WR), (.08, .1, .155), (0, .1, .34), .13), ('right', (SL, EL, WL), (.075, .095, .145), (0, .06, .3), .12)):
        fd = (W_ - E_).normalized()
        ctrl = [S_, S_.lerp(E_, .5) + Vector((0, 0, .01)), E_, E_ + fd * ext]
        secs = sleeve(ctrl, rad, dro)
        V, F = loft(secs, True)
        o = obj(f'Headmaster sleeve {nm}', V, F, M_['robe'], sub=1, solid=.012)
        part(o, 'breath', 'sleeve_' + nm)
        # a gold trim round the opening
        edge = secs[-1]
        c = sum(edge, Vector()) / len(edge)
        tv = []
        for q in edge + edge[:1]:
            tv.append(q + (q - c).normalized() * .002)
        V, F = tube(tv, .011, 8, False, False)
        part(obj(f'Headmaster cuff {nm}', V, F, M_['gold'], sub=1), 'breath', 'sleeve_' + nm)
        V, F = tube([E_ - fd * .02, E_.lerp(W_, .5), W_ + fd * .01], [.05, .047, .043], 16)
        part(obj(f'Headmaster forearm {nm}', V, F, M_['linen'], sub=1), 'breath')
    # the wand hand: a big fist round the wand, the thumb along it
    fdR = (WR - ER).normalized()
    wd = Vector((.12, -.3, 1.0)).normalized()
    Fc = WR + fdR * .065
    Fc_big = WR + (Fc - WR) * 1.35                               # where the fist's middle ends up once the hand is made big
    sd = wd.cross(Vector((0, -1, 0))).normalized(); fr_ = wd.cross(sd).normalized()      # sd, fr_, wd: right-handed
    fw = -fr_                                                                            # toward the player
    b = Blob('Headmaster fist', res=.004)
    b.capsule(WR - fdR * .02, Fc, .036, 3.0)
    b.ellipsoid(Fc, (.046, .042, .055), 3.0, Matrix((sd, fr_, wd)).transposed())
    for i, off in enumerate((-.03, -.01, .01, .03)):
        b.ellipsoid(Fc + wd * off + fw * .03 + sd * .004, (.024, .018, .0115), 4.0, Matrix((sd, fr_, wd)).transposed())   # the curled fingers
        b.ball(Fc + wd * off + sd * .032 - fw * .006, .014, 4.0)                           # the knuckles
    b.capsule(Fc - sd * .03 + fw * .015, Fc - sd * .012 + wd * .05 + fw * .03, .016, 4.0)   # the thumb
    fist = b.mesh('Headmaster fist', voxel=.003, iters=2); fist.data.materials.append(M_['skin'])
    fist.data.transform(Matrix.Translation(WR) @ Matrix.Scale(1.35, 4) @ Matrix.Translation(-WR))
    part(fist, 'breath')
    w0, w1 = Fc_big - wd * .1, Fc_big + wd * .36
    V, F = tube([w0, Fc_big, w1], [.013, .011, .004], 10)
    part(obj('Headmaster wand', V, F, M_['wand'], sub=0), 'breath')
    V, F = tube([Fc_big - wd * .085, Fc_big - wd * .075], [.0145, .0145], 10)
    part(obj('Headmaster wand ring', V, F, M_['gold'], sub=0), 'breath')
    V, F = blob(w1, .012, .012, .012, 10, 8)
    tip = obj('Headmaster wand tip', V, F, M_['tip'], sub=0); tip.visible_shadow = False
    part(tip, 'breath')
    # the open hand: palm up, the fingers a little curled, offered toward the hall
    fdL = (WL - EL).normalized()
    nrm = Vector((-.25, -.35, .9)); nrm = (nrm - fdL * nrm.dot(fdL)).normalized()
    sx_ = fdL.cross(nrm).normalized(); hand_rot = Matrix((sx_, fdL, nrm)).transposed()   # right-handed
    so = -sx_ if sx_.x > 0 else sx_                            # so: the thumb's side, out from the body
    Pc = WL + fdL * .07
    b = Blob('Headmaster hand', res=.004)
    b.capsule(WL - fdL * .02, Pc - fdL * .02, .035, 3.0)
    b.ellipsoid(Pc, (.05, .056, .019), 3.0, hand_rot)
    for i, (off, ln_) in enumerate(((-.03, .85), (-.01, 1.0), (.012, .95), (.032, .78))):
        b0 = Pc + fdL * .048 + so * off + nrm * .004
        b1 = b0 + fdL * .042 * ln_ + nrm * .008
        b2 = b1 + fdL * .032 * ln_ + nrm * .02
        b.capsule(b0, b1, .0125, 4.0); b.capsule(b1, b2, .0108, 4.0)
    t0 = Pc - so * -.04 - fdL * .015
    t1 = t0 + so * .03 + fdL * .03 + nrm * .012
    b.capsule(t0, t1, .015, 4.0); b.capsule(t1, t1 + fdL * .03 + so * .006 + nrm * .012, .0125, 4.0)
    hand = b.mesh('Headmaster hand', voxel=.003, iters=2); hand.data.materials.append(M_['skin'])
    hand.data.transform(Matrix.Translation(WL) @ Matrix.Scale(1.3, 4) @ Matrix.Translation(-WL))
    part(hand, 'breath')
    # --- the chain of office over the collar, its little gold lantern on his chest beside the beard
    k = Kit()
    ch = [robe_pt(math.radians(-60), 1.4, .07), robe_pt(math.radians(-20), 1.27, .05), Vector((.16, front_y(.16, 1.18) - .02, 1.18)),
          robe_pt(math.radians(35), 1.3, .05), robe_pt(math.radians(62), 1.41, .08)]
    for p in catmull(ch, 9):
        k.lathe(ball(.012, 4), M_['gold'], loc=tuple(p), n=8)
    pc = Vector((.165, front_y(.165, 1.12) - .035, 1.12))
    k.lathe([(0, -.05), (.012, -.048), (.028, -.03), (.03, -.02), (.026, .025), (.03, .03), (.018, .045), (.006, .06), (0, .066)], M_['gold'], loc=tuple(pc), n=6, smooth=False)
    k.lathe(ball(.017, 5), M_['gem'], loc=tuple(pc + Vector((0, -.004, .002))), n=10)
    part(k.build('Headmaster chain'), 'breath')
    # --- shoes peeking from under the robe
    for sx in (-1, 1):
        V, F = blob(Vector((.12 * sx, -.42, .03)), .055, .1, .032, 14, 10)
        part(obj(f'Headmaster shoe {sx}', V, F, M_['shoe'], sub=1))
    for o, _ in parts: o.location = (0, 0, 0)
    info = {'head': at_(base, HC + Vector((0, -.06, .0))), 'tip': at_(base, w1), 'top': at_(base, Vector((0, 0, 1.8))), 'feet': at_(base, Vector((0, 0, 0))),
            'gem': at_(base, pc), 'tipmat': M_['tip'], 'gemmat': M_['gem'], 'root': root, 'parts': parts, 'lids': lids,
            'elbows': {'left': ER, 'right': EL}}
    return info

def at_(base, v): return Vector(v) + Vector(base)

def _disc(r, n, h):
    """A shallow cone facing +z, radius r, its middle raised by h (an iris or a pupil laid on the eye)."""
    V = [(0, 0, h)] + [(r * math.cos(2 * math.pi * i / n), r * math.sin(2 * math.pi * i / n), 0) for i in range(n)]
    F = [(0, 1 + i, 1 + (i + 1) % n) for i in range(n)]
    return V, F

# ---------- breathing, the cloth stirring, a blink: a seamless loop of LOOP frames ----------
LOOP = 150                                          # five seconds at 30 a second
WIND = Vector((.3, -1.0, .12)).normalized()         # the draught from the broken window behind him
def _wave(weight, k, amp, side=.55, wind=WIND):
    W = np.array(wind); X = np.array((1.0, 0, 0))
    def A(co):
        w = weight(co) * amp; p = co @ np.array(k)
        return w[:, None] * (np.sin(p)[:, None] * W + side * np.sin(p + 1.3)[:, None] * X)
    def B(co):
        w = weight(co) * amp; p = co @ np.array(k)
        return w[:, None] * (np.cos(p)[:, None] * W + side * np.cos(p + 1.3)[:, None] * X)
    return A, B

def f_breath(co):
    x, y, z = co[:, 0], co[:, 1], co[:, 2]
    d = np.zeros_like(co)
    d[:, 2] = .011 * smoothstep(.95, 1.34, z)
    d[:, 1] -= .007 * np.exp(-((z - 1.17) / .13) ** 2) * np.clip(-(y + .02) / .25, 0, 1)
    d[:, 0] += .004 * np.sign(x) * np.exp(-((z - 1.27) / .1) ** 2) * np.clip(np.abs(x) / .3, 0, 1)
    return d

def animate_figure(hm):
    elbows = hm['elbows']
    waves = {
        'robe': _wave(lambda co: np.clip((1.05 - co[:, 2]) / 1.05, 0, 1) ** 1.6, (5.5, 2.0, 3.2), .016),
        'mantle': _wave(lambda co: np.clip((1.2 - co[:, 2]) / 1.2, 0, 1) ** 1.4, (5.0, 2.5, 2.6), .024),
        'beard': _wave(lambda co: np.clip((1.4 - co[:, 2]) / .42, 0, 1) ** 1.3, (9.0, 0.0, 4.0), .017, .8, Vector((.6, -.8, .05)).normalized()),
    }
    for nm in ('left', 'right'):
        E_ = np.array(elbows[nm])
        waves['sleeve_' + nm] = _wave(lambda co, E_=E_: np.clip((E_[2] - co[:, 2]) / .3, 0, 1) * np.clip(np.linalg.norm(co - E_, axis=1) / .2, 0, 1),
                                      (7.0, 3.0, 5.0), .02)
    u = np.arange(LOOP) / LOOP
    vals = {
        'breath': .5 - .5 * np.cos(2 * np.pi * u),
        'A': np.sin(2 * np.pi * 2 * u), 'B': np.cos(2 * np.pi * 2 * u),
        'bA': np.sin(2 * np.pi * u + .7), 'bB': np.cos(2 * np.pi * u + .7),
        'blink': np.zeros(LOOP),
    }
    for f, v in zip(range(92, 100), (.35, .8, 1.0, 1.0, .85, .55, .25, .08)): vals['blink'][f - 1] = v
    for o, kinds in hm['parts']:
        fields = {}
        if 'breath' in kinds: fields['breath'] = f_breath
        for kd in kinds:
            if kd in waves:
                A, B = waves[kd]
                fields[kd + ' A'] = A; fields[kd + ' B'] = B
        if 'blink' in kinds:
            e = np.array(o['eye']); ax = Vector(o['axis'])
            R3 = np.array(Matrix.Rotation(math.radians(50), 3, ax))
            fields['blink'] = lambda co, e=e, R3=R3: (co - e) @ R3.T + e - co
        if not fields: continue
        keys = shape_keys(o, fields)
        for name, kb in keys.items():
            if name == 'breath': v = vals['breath']
            elif name == 'blink': v = vals['blink']
            elif name.startswith('beard'): v = vals['bA'] if name.endswith('A') else vals['bB']
            else: v = vals['A'] if name.endswith('A') else vals['B']
            key_loop(kb, 'value', v)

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
    """The Lantern, torn down: it lies on its side at the foot of the dais, its crown up on the dais edge, the chain
    it fell on in a heap beside it, broken glass about it."""
    lo = bpy.data.objects['The Lantern']
    for nm in ('Lantern chain',):
        ch = bpy.data.objects.get(nm)
        if ch: bpy.data.objects.remove(ch, do_unlink=True)
    lo.scale = (LAN_SCALE,) * 3
    axis = Vector((-.62, .7, .36)).normalized()                      # its crown end, up and back toward the dais
    lo.rotation_mode = 'QUATERNION'
    lo.rotation_quaternion = axis.to_track_quat('Z', 'Y') @ Quaternion((0, 0, 1), math.radians(18))
    lo.location = LAN0
    def ground(x, y): return 0.0 if y < DAIS_Y - .5 else (DAIS_Z / 2 if y < DAIS_Y else DAIS_Z)
    bpy.context.view_layer.update()
    mw = lo.matrix_world
    lift = max(ground(w.x, w.y) - w.z for w in (mw @ v.co for v in lo.data.vertices))
    lo.location.z += lift - .015
    bpy.context.view_layer.update()
    flame = lo.matrix_world.translation.copy()
    ring = lo.matrix_world @ Vector((0, 0, 1.43))
    # the chain: from the ring up over the dais edge and into a heap
    pts = [ring, Vector((ring.x - .15, max(ring.y, DAIS_Y + .15), DAIS_Z + .03)), Vector((-2.75, 18.75, DAIS_Z + .03)), Vector((-3.25, 19.05, DAIS_Z + .03))]
    for k_ in range(14):                                               # the heap: a loose spiral, rising a little
        a = k_ * .9; r = .3 - .015 * k_
        pts.append(Vector((-3.0 + r * math.cos(a), 19.25 + r * math.sin(a), DAIS_Z + .03 + .012 * k_)))
    path = catmull(pts, 10)
    k = Kit(); rv, rf = torus_geo(.07, .018, 10, 5, 1.0)
    acc, last, i = 0.0, path[0], 0
    for p in path[1:]:
        acc += (p - last).length; last = p
        if acc < .15: continue
        acc = 0.0
        q = p.copy(); q.z = max(q.z, ground(q.x, q.y) + .016)
        t = (p - path[max(0, path.index(p) - 1)]).normalized()
        sd = t.cross(Vector((0, 0, 1))).normalized(); up = sd.cross(t).normalized()
        cols = (sd, t, up) if i % 2 == 0 else (up, t, sd)
        Mx = Matrix((cols[0], cols[1], cols[2])).transposed().to_4x4()
        k.add(rv, rf, MAT['iron'], Matrix.Translation(q) @ Mx @ Matrix.Diagonal((.8, .8 * 1.7, .8, 1)), True)
        i += 1
    k.build('Lantern chain')
    # broken glass about it
    gl = mat('Broken glass', (.8, .85, .9), .04, transmission=1.0, coat=.5)
    rr = random.Random(12)
    for j in range(16):
        a = rr.uniform(0, 2 * math.pi); r = rr.uniform(.6, 1.4)
        c = Vector((flame.x + r * math.cos(a) * 1.1, flame.y + r * math.sin(a) * .7, 0))
        c.z = ground(c.x, c.y) + .004
        s_ = rr.uniform(.03, .08)
        V = [tuple(c + Vector((s_ * math.cos(b), s_ * math.sin(b) * rr.uniform(.4, 1), rr.uniform(0, .006)))) for b in (rr.uniform(0, 2), rr.uniform(2, 4), rr.uniform(4, 6.2))]
        o = obj(f'Glass shard {j}', V, [(0, 1, 2)], gl, smooth_=False)
        modifier(o, 'SOLIDIFY', thickness=.004)
    return lo, flame

# ---------- snow, falling in a seamless loop (Geometry Nodes, driven by the frame) ----------
def snow(name, box, n, cycles, sway, size, seed, m_, fade=(.8, .8, .8)):
    """n flakes in box (x0, x1, y0, y1, z0, z1). Each loop of LOOP frames every flake travels a whole number of box
    lengths (cycles: x, y, z, may be negative) and wraps round, so frame LOOP + 1 is frame 1. Flakes shrink to nothing
    near the box's faces they enter and leave by, so none pops in or out."""
    x0, x1, y0, y1, z0, z1 = box
    rng = np.random.default_rng(seed)
    pts = np.column_stack([rng.uniform(x0, x1, n), rng.uniform(y0, y1, n), rng.uniform(z0, z1, n)])
    me = bpy.data.meshes.new(name); me.from_pydata(pts.tolist(), [], []); me.update()
    o = bpy.data.objects.new(name, me); link(o)
    ng = bpy.data.node_groups.new(name, 'GeometryNodeTree')
    try: ng.is_modifier = True
    except Exception: pass
    ng.interface.new_socket('Geometry', in_out='INPUT', socket_type='NodeSocketGeometry')
    ng.interface.new_socket('Geometry', in_out='OUTPUT', socket_type='NodeSocketGeometry')
    nn, ln = ng.nodes.new, ng.links.new
    gi, go = nn('NodeGroupInput'), nn('NodeGroupOutput')
    def mth(op, a, b=None, c=None):
        m = nn('ShaderNodeMath'); m.operation = op
        for i, v in enumerate((a, b, c)):
            if v is None: continue
            if isinstance(v, (int, float)): m.inputs[i].default_value = float(v)
            else: ln(v, m.inputs[i])
        return m.outputs[0]
    def rnd(sd):
        r = nn('FunctionNodeRandomValue'); r.data_type = 'FLOAT'; r.inputs['Seed'].default_value = sd
        return [x for x in r.outputs if x.type == 'VALUE'][0]
    pos = nn('GeometryNodeInputPosition'); sep = nn('ShaderNodeSeparateXYZ'); ln(pos.outputs[0], sep.inputs[0])
    tm = nn('GeometryNodeInputSceneTime')
    u = mth('DIVIDE', mth('SUBTRACT', tm.outputs['Frame'], 1.0), float(LOOP))
    phase = rnd(seed + 1)
    axes = []
    for ax, lo_, hi_, cy_ in (('X', x0, x1, cycles[0]), ('Y', y0, y1, cycles[1]), ('Z', z0, z1, cycles[2])):
        v = sep.outputs[ax]
        if cy_: v = mth('WRAP', mth('ADD', v, mth('MULTIPLY', u, (hi_ - lo_) * cy_)), hi_, lo_)
        axes.append(v)
    # a little sway, twice a loop, each flake in its own time
    sw = mth('MULTIPLY', mth('SINE', mth('MULTIPLY', mth('ADD', mth('MULTIPLY', u, 2.0), phase), 2 * math.pi)), sway)
    cw = mth('MULTIPLY', mth('COSINE', mth('MULTIPLY', mth('ADD', mth('MULTIPLY', u, 2.0), phase), 2 * math.pi)), sway * .6)
    axes[0] = mth('ADD', axes[0], sw); axes[1] = mth('ADD', axes[1], cw)
    cb = nn('ShaderNodeCombineXYZ')
    for i in range(3): ln(axes[i], cb.inputs[i])
    sp = nn('GeometryNodeSetPosition'); ln(gi.outputs[0], sp.inputs['Geometry']); ln(cb.outputs[0], sp.inputs['Position'])
    ico = nn('GeometryNodeMeshIcoSphere'); ico.inputs['Radius'].default_value = 1.0; ico.inputs['Subdivisions'].default_value = 1
    sm = nn('GeometryNodeSetMaterial'); ln(ico.outputs['Mesh'], sm.inputs['Geometry']); sm.inputs['Material'].default_value = m_
    inst = nn('GeometryNodeInstanceOnPoints'); ln(sp.outputs[0], inst.inputs['Points']); ln(sm.outputs[0], inst.inputs['Instance'])
    sc = mth('ADD', size[0], mth('MULTIPLY', rnd(seed + 2), size[1] - size[0]))
    for i, (lo_, hi_, cy_, f) in enumerate(((x0, x1, cycles[0], fade[0]), (y0, y1, cycles[1], fade[1]), (z0, z1, cycles[2], fade[2]))):
        if not cy_: continue
        v = axes[i]
        a_ = mth('MINIMUM', mth('DIVIDE', mth('SUBTRACT', v, lo_), f), mth('DIVIDE', mth('SUBTRACT', hi_, v), f))
        sc = mth('MULTIPLY', sc, mth('MINIMUM', mth('MAXIMUM', a_, 0.0), 1.0))
    ln(sc, inst.inputs['Scale'])
    ln(inst.outputs[0], go.inputs[0])
    md = o.modifiers.new('snow', 'NODES'); md.node_group = ng
    o.visible_shadow = False
    return o

def snowfall():
    m_ = mat('Snowflake', (.9, .93, 1.0), .6, emission=(.7, .8, 1.0), emission_strength=float(A.get('flake_glow', .5)))
    return [
        # the blizzard outside the burst window, driving across it
        snow('Snow outside', (-6.0, 6.0, YE + 1.0, YE + 9.0, .5, 15.0), 3200, (1, 0, -2), .25, (.012, .026), 3, m_),
        # flurries blown in through it, drifting down the hall toward the player
        snow('Snow in the hall', (-3.6, 3.6, 12.5, YE - .3, 0.0, 8.5), 650, (0, -1, -1), .18, (.0035, .008), 5, m_, fade=(.8, 1.6, 1.0)),
    ]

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
    for nm, lv in extra['rims'].items():                    # lights on the figure alone (light linking): rims and a face fill
        lv[0].data.energy = lv[1].get(look, 0.0)
    for o in extra['snow']: o.hide_render = look == 'dawn'

def flicker(u):
    return 1 + .1 * np.sin(2 * np.pi * 3 * u) + .07 * np.sin(2 * np.pi * 7 * u + 1) + .05 * np.sin(2 * np.pi * 13 * u + 2) + .03 * np.sin(2 * np.pi * 23 * u + .5)

def loop_lights(hm, extra, on):
    """The free look's wand-light flickers through the loop; the stills keep it steady."""
    tl = extra['tip'].data; em = hm['tipmat'].node_tree.nodes['Emission'].inputs['Strength']
    if on:
        u = np.arange(LOOP) / LOOP
        key_loop(tl, 'energy', tl.energy * flicker(u))
        key_loop(em, 'default_value', em.default_value * flicker(u + .01))
    else:
        tl.animation_data_clear(); hm['tipmat'].node_tree.animation_data_clear()

def figure_lights(hm):
    coll = bpy.data.collections.new('Headmaster figure')
    for o, _ in hm['parts']: coll.objects.link(o)
    base = HM
    def lt(name, off, tgt, size, col, levels):
        o = area_light(name, tuple(base + Vector(off)), tuple(base + Vector(tgt)), 0.0, col, size)
        o.visible_camera = o.visible_glossy = o.visible_transmission = o.visible_volume_scatter = False
        try: o.light_linking.receiver_collection = coll
        except Exception as e: print('no light linking', e)
        return o, levels
    return {'rim left': lt('Figure rim left', (-1.25, 1.7, 2.75), (0, 0, 1.5), .9, (.6, .72, 1.0), {'free': 45.0, 'dawn': 30.0, 'ice-wand': 6.0}),
            'rim right': lt('Figure rim right', (1.35, 1.5, 2.3), (0, 0, 1.45), .9, (.62, .74, 1.0), {'free': 32.0, 'dawn': 22.0, 'ice-wand': 4.0}),
            'face': lt('Figure face fill', (-.7, -1.8, 1.95), (0, -.1, 1.6), .7, (1.0, .82, .62), {'free': 5.0, 'dawn': 3.0})}

def sway_casements():
    """The flung-open casements knock a little in the wind."""
    u = np.arange(LOOP) / LOOP
    for i, o in enumerate(o for o in bpy.data.objects if o.name.startswith('Casement ')):
        z0 = o.rotation_euler.z
        vals = z0 + math.radians(1.6) * np.sin(2 * np.pi * (u + i * .137)) + math.radians(.6) * np.sin(2 * np.pi * (3 * u + i * .29))
        for f, v in enumerate(vals):
            o.rotation_euler.z = float(v); o.keyframe_insert('rotation_euler', index=2, frame=f + 1)
        for fc in _fcurves(o.animation_data.action):
            for kp in fc.keyframe_points: kp.interpolation = 'LINEAR'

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
    """A studio: frame 1 full length from the hall camera's side, 2 his face, 3 three-quarters, 76 full length at the
    top of a breath with the cloth stirred, 95 his face mid-blink."""
    S.render.film_transparent = False
    S.world.node_tree.nodes['Background'].inputs[0].default_value = (.02, .025, .04, 1)
    hm = headmaster(Vector((0, 0, 0)))
    animate_figure(hm)
    emission_strength(hm['tipmat'], 30.0)
    mesh_from('Floor', [(-4, -4, 0), (4, -4, 0), (4, 4, 0), (-4, 4, 0)], [(0, 1, 2, 3)]).data.materials.append(mat('Floor', (.08, .07, .06), .6))
    if A.get('ice'): ice_pillar(Vector((0, 0, 0)))
    area_light('Key', (-2.2, -3.0, 3.0), (0, 0, 1.4), 520, (1.0, .82, .6), 2.0)
    area_light('Rim', (1.8, 2.6, 2.6), (0, 0, 1.6), 700, (.55, .68, 1.0), 1.4)
    area_light('Rim 2', (-2.0, 2.2, 2.4), (0, 0, 1.5), 450, (.6, .7, 1.0), 1.2)
    area_light('Fill', (2.5, -2.5, 1.0), (0, 0, 1.2), 90, (.75, .82, 1.0), 3.0)
    point_light('Wand light', tuple(hm['tip'] + Vector((0, -.05, .02))), 12.0, (1.0, .84, .6), .03)
    cam = camera((0.0, -4.6, 1.4), (0.05, 0, 1.15), lens=45)
    shots = {1: ((.05, -4.6, 1.4), (.05, 0, 1.15), 45), 2: ((.1, -1.25, 1.66), (.0, -.1, 1.6), 55), 3: ((2.3, -3.2, 1.6), (0, 0, 1.2), 45),
             76: ((.05, -4.6, 1.4), (.05, 0, 1.15), 45), 95: ((.1, -1.25, 1.66), (.0, -.1, 1.6), 55)}
    for f, (loc, tgt, lens) in shots.items():
        cam.location = loc; aim(cam, tgt); cam.data.lens = lens
        cam.keyframe_insert('location', frame=f); cam.keyframe_insert('rotation_euler', frame=f); cam.data.keyframe_insert('lens', frame=f)
    for idb in (cam, cam.data):
        for fc in _fcurves(idb.animation_data.action):
            for kp in fc.keyframe_points: kp.interpolation = 'CONSTANT'
    S.cycles.samples = 96
    S.view_settings.exposure = 0
    S.render.use_motion_blur = False
    finish('longnight-figure', (1, 95), (1080, 1080), preview_frame=1)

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
    sway_casements()
    lo, LAN = drag_lantern()
    snow_drifts()
    hm = headmaster(HM)
    animate_figure(hm)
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
    extra['rims'] = figure_lights(hm)
    extra['snow'] = snowfall()
    H.haze_volume(float(A.get('air', .006)))
    H.post()
    remember()
    S.render.resolution_x, S.render.resolution_y = 1920, 1080
    S.render.resolution_percentage = 100
    S.frame_start = S.frame_end = 1
    S.frame_set(1)
    S.cycles.samples = int(A.get('final_samples', 320))
    S.cycles.seed = 7; S.cycles.use_animated_seed = False        # the same noise every frame: still things stay still
    bpy.context.view_layer.update()
    fh = FLAME_H * LAN_SCALE / LANTERN_SCALE
    info = {'size': [1920, 1080], 'lantern': screen(cam, LAN),
            'flame': round(screen(cam, LAN - Vector((0, 0, fh / 2)))[1] - screen(cam, LAN + Vector((0, 0, fh / 2)))[1], 4),
            'head': screen(cam, hm['head']), 'tip': screen(cam, hm['tip']), 'top': screen(cam, hm['top']), 'feet': screen(cam, hm['feet']),
            'gem': screen(cam, hm['gem']), 'ice': box_on_screen(cam, ice[:1]), 'window': screen(cam, (0, YE + .5, 5.6)),
            'figure': box_on_screen(cam, [o for o, _ in hm['parts'] if o.type == 'MESH']),
            'loop': {'free': 'ln-free.webm', 'frames': LOOP, 'fps': 30}}
    if A.get('film') == 'grad': return graduation(cam, hm, ice, melt, extra, LAN)
    print('JSON', info)
    if A.get('save'):
        with open(os.path.join(HERE, '..', 'media', A.get('json', 'longnight.json')), 'w') as f: json.dump(info, f)
        bpy.ops.file.pack_all()
    looks = [A['look']] if A.get('look') else LOOKS
    for look in looks:
        set_look(look, hm, ice, melt, extra)
        loop_lights(hm, extra, look == 'free')
        S.frame_start, S.frame_end = 1, (LOOP if look == 'free' else 1)
        H.post()                                    # the haze's colour follows the look (cold in the dark, warm at dawn)
        S.view_settings.exposure = float(A.get('exposure', {'ice-moon': .35, 'ice-wand': .2, 'free': .25, 'dawn': 0.0}[look]))
        if A.get('save'):
            path = os.path.join(HERE, 'out', f'longnight-{look}.blend')
            bpy.ops.wm.save_as_mainfile(filepath=path, compress=True, copy=True)
            print('SAVED', path)
        loop_lights(hm, extra, False)


# ---------- the graduation: a film of the hall coming back to life (js/finale.js plays it at the end) ----------
GF = 450                                   # frames, 30 a second: fifteen seconds
HOUSE_COLS = [(.89, .33, .25), (.36, .58, .94), (.91, .73, .24), (.65, .42, .88)]   # Emberhart, Quillmoor, Hearthwell, Duskthorn

def _key(target, path, frame, value, index=-1):
    setattr(target, path, value) if index < 0 else getattr(target, path).__setitem__(index, value)
    target.keyframe_insert(path, frame=frame, index=index)

def _sock_key(sock, frame, value):
    sock.default_value = value; sock.keyframe_insert('default_value', frame=frame)

def _wave_mask(m, centre, radius_sock_node, soft=1.6):
    """Multiply a material's emission strength by how far the wave of light has come (distance from the Lantern)."""
    nt = m.node_tree
    if 'Emission' in nt.nodes: sock = nt.nodes['Emission'].inputs['Strength']
    elif 'Principled BSDF' in nt.nodes: sock = nt.nodes['Principled BSDF'].inputs['Emission Strength']
    else: return
    base = STATE_BASE.get('m:' + m.name, sock.default_value)
    if base <= 0: return
    geo = nt.nodes.new('ShaderNodeNewGeometry')
    d = nt.nodes.new('ShaderNodeVectorMath'); d.operation = 'DISTANCE'; d.inputs[1].default_value = tuple(centre)
    nt.links.new(geo.outputs['Position'], d.inputs[0])
    val = nt.nodes.new('ShaderNodeValue'); val.name = 'Wave radius'
    val.outputs[0].default_value = 0.0
    radius_sock_node.append(val)
    sub = nt.nodes.new('ShaderNodeMath'); sub.operation = 'SUBTRACT'
    nt.links.new(val.outputs[0], sub.inputs[0]); nt.links.new(d.outputs['Value'], sub.inputs[1])
    dv = nt.nodes.new('ShaderNodeMath'); dv.operation = 'DIVIDE'; dv.use_clamp = True; dv.inputs[1].default_value = soft
    nt.links.new(sub.outputs[0], dv.inputs[0])
    mul = nt.nodes.new('ShaderNodeMath'); mul.operation = 'MULTIPLY'; mul.inputs[1].default_value = base * 1.15
    nt.links.new(dv.outputs[0], mul.inputs[0])
    nt.links.new(mul.outputs[0], sock)

def _emit_mat(name, col, strength):
    m, out = bare(name)
    e = N(m, 'ShaderNodeEmission'); e.inputs['Color'].default_value = (*col, 1); e.inputs['Strength'].default_value = strength
    L(m, e.outputs[0], out.inputs['Surface'])
    return m, e

def graduation(cam, hm, ice, melt, extra, LAN):
    """The graduation film, 1600 x 900, 30 fps, frames 1-450, opaque. The hall in the dark (the Headmaster freed,
    his wand alight); the four house flames come in through the broken window, one after another, and settle into
    the fallen Lantern; it flares, and a wave of light runs out from it down the whole hall: fire bowls, candles,
    the trees, every tiny light; the feast rises onto the tables as the light reaches them; the sky turns to dawn,
    the snow stops, and gold and house-coloured confetti falls from the enchanted ceiling while the camera rises and
    draws back to show the whole hall alive. Its last frame is the ending still."""
    S.frame_start, S.frame_end = 1, GF
    S.render.resolution_x, S.render.resolution_y = 1600, 900
    S.cycles.samples = int(A.get('final_samples', 24)); S.cycles.adaptive_threshold = .06
    S.cycles.use_animated_seed = True
    air = bpy.data.objects.get('Hall air')
    if air: bpy.data.objects.remove(air, do_unlink=True)
    set_look('free', hm, ice, melt, extra)
    H.STATE = 'hush'; H.post()
    LANv = Vector(LAN)
    F_ARRIVE = [70, 100, 128, 152]           # the house flames reach the Lantern
    F_FLARE = 165                            # the Lantern flares
    SPEED = .26                              # metres a frame, the wave of light (about 8 m/s)
    on_at = lambda p: F_FLARE + 3 + (Vector(p) - LANv).length / SPEED

    # --- exposure and the sky ---
    _key(S.view_settings, 'exposure', 1, .25); _key(S.view_settings, 'exposure', F_FLARE, .2)
    _key(S.view_settings, 'exposure', F_FLARE + 6, .55); _key(S.view_settings, 'exposure', F_FLARE + 40, 0.0)
    sky_dawn(0.0)
    sk = bpy.data.materials['Enchanted sky'].node_tree
    fac = [x for x in sk.nodes['Dawn mix'].inputs if x.name == 'Factor' and x.type == 'VALUE'][0]
    _sock_key(fac, F_FLARE, 0.0); _sock_key(fac, F_FLARE + 120, 1.0)
    au = sk.nodes['Aurora'].outputs[0]
    _sock_key(au, 1, .35); _sock_key(au, F_FLARE, .5); _sock_key(au, F_FLARE + 120, .25)

    # --- the moon turns to dawn light ---
    for o in LIGHTS['moon']:
        gw = 'great window' in o.name
        b = STATE_BASE[o.name]
        _key(o.data, 'energy', F_FLARE, b * (2.6 if gw else .55)); _key(o.data, 'energy', F_FLARE + 110, b * (1.4 if gw else .8))
        c0 = (.55, .68, 1.0) if gw else (.5, .62, 1.0); c1 = (1.0, .66, .5) if gw else (.8, .7, .8)
        o.data.color = c0; o.data.keyframe_insert('color', frame=F_FLARE)
        o.data.color = c1; o.data.keyframe_insert('color', frame=F_FLARE + 110)

    # --- the wave: every light in the hall, in the order the wave reaches it ---
    for grp in ('fire', 'candle', 'tree'):
        for o in LIGHTS[grp]:
            b = STATE_BASE[o.name]; f = on_at(o.location)
            _key(o.data, 'energy', f - 1, 0.0); _key(o.data, 'energy', f + 4, b * 1.6); _key(o.data, 'energy', f + 14, b)
    for o in LIGHTS['fill']:
        b = STATE_BASE[o.name]
        _key(o.data, 'energy', F_FLARE, 0.0); _key(o.data, 'energy', F_FLARE + 70, b)
    vals = []
    for m in EMIT['flame'] + EMIT['candle'] + EMIT['bulb'] + EMIT['ember']:
        _wave_mask(m, LANv, vals)
    R_END = (GF - F_FLARE) * SPEED + 2
    for v in vals:
        _sock_key(v.outputs[0], F_FLARE + 3, 0.0); _sock_key(v.outputs[0], GF, R_END)
        fc = [c for c in _fcurves(v.id_data.animation_data.action)]
        for c in fc:
            for kp in c.keyframe_points: kp.interpolation = 'LINEAR'

    # --- the feast rises onto the tables as the light reaches them ---
    for o in bpy.data.objects:
        if not (o.name.startswith('Dish ') or o.name.startswith('Fruit ') or o.name.startswith('Pudding ')): continue
        s0 = o.scale.copy(); f = on_at(o.matrix_world.translation) + 6
        _key(o, 'scale', 1, Vector((0, 0, 0))); _key(o, 'scale', f, Vector((0, 0, 0)))
        _key(o, 'scale', f + 6, s0 * 1.18); _key(o, 'scale', f + 12, s0)

    # --- the four house flames, in through the broken window and down into the Lantern ---
    win = Vector((0, YE + .4, 5.6))
    for i, (col, fa) in enumerate(zip(HOUSE_COLS, F_ARRIVE)):
        start = win + Vector(((i - 1.5) * 1.1, 0, (i % 2) * .5))
        ctrl = (start + LANv) / 2 + Vector(((i - 1.5) * 2.2, -2.5, 2.2 - i * .3))
        f0 = fa - 48
        sat = tuple(max(0.0, min(1.0, (c - .5) * 1.5 + .5)) ** 1.6 for c in col)     # deeper, so it does not burn out white
        m, e = _emit_mat(f'House flame {i}', sat, 3.2)
        mt, et = _emit_mat(f'House flame trail {i}', sat, 1.6)
        for j in range(7):                                         # the flame, and a trail of sparks behind it
            r = .11 * (1 - j * .12)
            bpy.ops.mesh.primitive_uv_sphere_add(radius=r, segments=16, ring_count=8)
            o = bpy.context.active_object; o.name = f'House flame {i} {j}'; assign(o, m if j == 0 else mt)
            o.visible_shadow = False
            lag = j * 2.2
            for k in range(0, 13):
                t = k / 12; f = f0 + lag + t * 48
                u = 1 - t; tt = t * t * (3 - 2 * t)
                uu = 1 - tt
                p = uu * uu * start + 2 * uu * tt * ctrl + tt * tt * LANv
                _key(o, 'location', f, p)
            _key(o, 'scale', f0 + lag - 1, Vector((0, 0, 0))); _key(o, 'scale', f0 + lag + 3, Vector((1, 1, 1)))
            _key(o, 'scale', fa + lag - 2, Vector((1, 1, 1))); _key(o, 'scale', fa + lag + 2, Vector((0, 0, 0)))
        pl = point_light(f'House flame light {i}', tuple(start), 0.0, col, .1)
        for k in range(0, 13):
            t = k / 12; tt = t * t * (3 - 2 * t); uu = 1 - tt
            _key(pl, 'location', f0 + t * 48, uu * uu * start + 2 * uu * tt * ctrl + tt * tt * LANv)
        _key(pl.data, 'energy', f0 - 1, 0.0); _key(pl.data, 'energy', f0 + 4, 120.0); _key(pl.data, 'energy', fa, 120.0); _key(pl.data, 'energy', fa + 3, 0.0)

    # --- the Lantern's own flame: catching with each house, then a great flare ---
    fm, fe = _emit_mat('Lantern flame', (1.0, .74, .34), 40.0)
    bpy.ops.mesh.primitive_uv_sphere_add(radius=1.0, segments=20, ring_count=12)
    fl = bpy.context.active_object; fl.name = 'Lantern flame'; assign(fl, fm); fl.visible_shadow = False
    fl.location = LANv
    sizes = [.0, .03, .045, .06, .075]
    _key(fl, 'scale', 1, Vector((0, 0, 0)))
    for i, fa in enumerate(F_ARRIVE):
        s_ = sizes[i + 1]; _key(fl, 'scale', fa, Vector((s_ * .9 if i else 0, 0, 0)) if False else Vector((s_, s_, s_ * 1.8)))
    _key(fl, 'scale', F_FLARE, Vector((.075, .075, .135))); _key(fl, 'scale', F_FLARE + 5, Vector((.16, .16, .3)))
    _key(fl, 'scale', F_FLARE + 20, Vector((.085, .085, .16)))
    for i, fa in enumerate(F_ARRIVE):
        _sock_key(fe.inputs['Color'], fa, (*[.4 + .6 * c for c in HOUSE_COLS[i]], 1))
    _sock_key(fe.inputs['Color'], F_FLARE, (1.0, .74, .34, 1))
    lt = extra['lantern'].data
    _key(lt, 'energy', 1, 0.0)
    for i, fa in enumerate(F_ARRIVE): _key(lt, 'energy', fa, 40.0 + 30 * i)
    _key(lt, 'energy', F_FLARE, 160.0); _key(lt, 'energy', F_FLARE + 5, 2400.0); _key(lt, 'energy', F_FLARE + 30, 320.0)
    # the Headmaster: the gem at his chain lights with the flare, his wand-light settles
    gs = P(hm['gemmat']).inputs['Emission Strength']; _sock_key(gs, F_FLARE, 0.0); _sock_key(gs, F_FLARE + 10, 3.0)
    _key(extra['tip'].data, 'energy', F_FLARE, 65.0); _key(extra['tip'].data, 'energy', F_FLARE + 40, 25.0)
    _key(extra['player'].data, 'energy', F_FLARE, 110.0); _key(extra['player'].data, 'energy', F_FLARE + 40, 0.0)
    _key(extra['player_near'].data, 'energy', F_FLARE, 18.0); _key(extra['player_near'].data, 'energy', F_FLARE + 40, 0.0)
    for nm, lv in extra['rims'].items():
        _key(lv[0].data, 'energy', F_FLARE, lv[1].get('free', 0.0)); _key(lv[0].data, 'energy', F_FLARE + 40, lv[1].get('dawn', 0.0))

    # --- the snow stops at the flare; confetti falls from the enchanted ceiling instead ---
    for o in extra['snow']:
        _key(o, 'hide_render', F_FLARE + 2, False); _key(o, 'hide_render', F_FLARE + 3, True)
    conf = []
    for i, col in enumerate(HOUSE_COLS + [(1.0, .78, .36), (1.0, .9, .7)]):
        m_ = mat(f'Confetti {i}', col, .35, .6 if i >= 4 else 0.0, emission=col, emission_strength=1.6 if i >= 4 else .9)
        o = snow(f'Confetti {i}', (-6.5, 6.5, 2.0, YE - 1.0, .3, 11.0), 380, (0, 0, -1), .35, (.02, .035), 40 + i, m_, fade=(.8, .8, 1.2))
        o.hide_render = True; o.keyframe_insert('hide_render', frame=1)
        o.hide_render = True; o.keyframe_insert('hide_render', frame=F_FLARE + 2)
        o.hide_render = False; o.keyframe_insert('hide_render', frame=F_FLARE + 3)
        conf.append(o)
    # flatten the flakes into little spinning squares of foil
    for o in conf:
        ng = o.modifiers['snow'].node_group
        ico = next(n for n in ng.nodes if n.bl_idname == 'GeometryNodeMeshIcoSphere')
        g = ng.nodes.new('GeometryNodeMeshGrid'); g.inputs['Size X'].default_value = 1.6; g.inputs['Size Y'].default_value = 1.0
        g.inputs['Vertices X'].default_value = 2; g.inputs['Vertices Y'].default_value = 2
        sm = next(n for n in ng.nodes if n.bl_idname == 'GeometryNodeSetMaterial')
        ng.links.new(g.outputs['Mesh'], sm.inputs['Geometry'])
        inst = next(n for n in ng.nodes if n.bl_idname == 'GeometryNodeInstanceOnPoints')
        rr = ng.nodes.new('FunctionNodeRandomValue'); rr.data_type = 'FLOAT_VECTOR'
        rr.inputs['Min'].default_value = (0, 0, 0); rr.inputs['Max'].default_value = (6.3, 6.3, 6.3)
        tm = ng.nodes.new('GeometryNodeInputSceneTime')
        sp = ng.nodes.new('ShaderNodeVectorMath'); sp.operation = 'SCALE'
        ng.links.new(rr.outputs[0], sp.inputs[0]); ng.links.new(tm.outputs['Seconds'], sp.inputs['Scale'])
        ad = ng.nodes.new('ShaderNodeVectorMath'); ad.operation = 'ADD'
        ng.links.new(rr.outputs[0], ad.inputs[0]); ng.links.new(sp.outputs[0], ad.inputs[1])
        ng.links.new(ad.outputs[0], inst.inputs['Rotation'])
    # confetti is a little bright: no shadows, seen in glossy too
    for o in conf: o.visible_shadow = False

    # --- the camera: in close on the Lantern and the Headmaster, then up and back to show the whole hall ---
    cam.constraints.clear()
    tgt = bpy.data.objects.new('Grad camera target', None); link(tgt)
    tc = cam.constraints.new('TRACK_TO'); tc.target = tgt; tc.track_axis = 'TRACK_NEGATIVE_Z'; tc.up_axis = 'UP_Y'
    cam.rotation_euler = (0, 0, 0)
    keys = [  # frame, camera place, where it looks, lens
        (1,   (0.25, 11.2, 1.35), (-.35, 17.0, 1.25), 34),
        (F_FLARE - 10, (0.15, 12.4, 1.3), (-.55, 17.1, 1.05), 36),
        (F_FLARE + 60, (0.0, 8.2, 2.6), (-.2, 17.0, 2.4), 30),
        (GF, (0.0, 3.4, 4.6), (0.0, 16.5, 3.6), 26),
    ]
    for f, p, t, lens in keys:
        _key(cam, 'location', f, Vector(p)); _key(tgt, 'location', f, Vector(t)); _key(cam.data, 'lens', f, float(lens))
    cam.data.dof.use_dof = False

    S.frame_set(GF); bpy.context.view_layer.update()
    print('GRAD built', GF, 'frames')
    if A.get('save'):
        with open(os.path.join(HERE, '..', 'media', 'graduation.json'), 'w') as f:
            json.dump({'size': [1600, 900], 'fps': 30, 'frames': GF, 'flare': F_FLARE}, f)
        bpy.ops.file.pack_all()
        path = os.path.join(HERE, 'out', 'graduation.blend')
        bpy.ops.wm.save_as_mainfile(filepath=path, compress=True, copy=True)
        print('SAVED', path)

if ONLY == 'figure': figure_only()
else: main()
