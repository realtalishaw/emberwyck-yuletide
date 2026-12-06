"""The Yuletide Ball: the opening film of the game's finale, and the doors film that leads into it.

Built on the Great Hall (blender/hall.py, imported for its parts), dressed for the ball:
  - enchanted instruments playing themselves on the dais before the great tree (no players, no people): a gold harp
    whose strings shimmer as they are plucked, two violins and a cello with bows sawing, a ring of silver handbells,
    a small drum with two sticks. They float and sway, in time with the theme (76 bpm: a beat every 23.68 frames,
    the first on frame 1); a few gold motes and a faint ribbon of light drift off them (thinned from a cloud by frame 60,
    and the trees' fairy lights behind them settle lower by frame 120, so each instrument reads plainly)
  - a great clock in the gable above the great window: a lit ivory dial, a small night sky with gold stars at its
    heart, a gilt sunburst, gold hands (a crescent moon on the hour hand, a star on the minute hand)
  - the Lantern burning with its gold flame; the great window made of casements that can open

    ball        1600 x 900, 30 fps, frames 1-960, opaque
      1-240     the ball: from the hall still's camera (the doors film's last frame) down the aisle to the tree
      240-450   midnight: up past the instruments and the Lantern to the clock (there at 363); from ten to twelve the
                minute hand climbs in one sweep (342-390) and lands on twelve with a click at frame 390
      404-624   twelve chimes, 20 frames apart; on each a wave of lights goes out from the doors toward the tree
                (candles snuff with wisps of smoke, fire bowls sink to embers, then the wreaths, the small trees, the
                great tree on the twelfth); the aurora dims; the instruments' glow fades and they sag and stop. Only
                the Lantern's flame and the moonlight are left
      696       the great window bursts open: casements fly in and slam, glass and ice, a storm of snow pours in;
                banners whip, the Lantern swings, the instruments tumble
      790-870   the Lantern's flame splits into four (red, blue, gold, violet), torn out (806), spiralling
      870-960   the four streak out through the window into the night; the camera chases them into a white-out (955)
    doors-ball  1600 x 100 frames: the doors film (blender/hall.py --piece doors) with the ball dressing, playing;
                its last frame is the ball's first

    blender -b --factory-startup -P blender/ball.py -- --piece ball --save           (out/ball.blend, media/ball.json)
    blender -b --factory-startup -P blender/ball.py -- --piece doors-ball --save     (out/doors-ball.blend)
    blender -b --factory-startup -P blender/ball.py -- --piece ball --frames 1,300,700 --out /tmp/b_ [--pct 50 --samples 12]

Everything is original: no floating candles, no film's hall, clock or instruments copied.
"""
import os, sys, math, random, json
from contextlib import contextmanager
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import hall as H
from hall import *            # the hall's helpers, materials and plan (it builds nothing until asked)
import bpy
from mathutils import Vector, Euler, Matrix, Quaternion

A = H.A
PIECE = A.get('piece', 'ball')
BALL = PIECE == 'ball'
OFF = 0 if BALL else 100          # the doors film runs 100 frames before the ball's frame 1
RB = random.Random(1976)
S = bpy.context.scene
S.render.use_persistent_data = True
S.cycles.samples = int(A.get('scene_samples', 16))
S.cycles.adaptive_threshold = .08

BEAT = 30 * 60 / 76                         # frames per beat; beat k falls on frame 1 + k * BEAT
CHIMES = [404 + 20 * k for k in range(12)]
CLICK = 390                                 # the minute hand reaches twelve
BURST, SPLIT, WRENCH, CHASE, WHITE, END = 696, 790, 806, 870, 955, 960
HOUSE = [('Emberhart', '#e2553f'), ('Quillmoor', '#5b93f0'), ('Hearthwell', '#e8b93e'), ('Duskthorn', '#a56be0')]
GOLD_FLAME = (1.0, .5, .13)

# ---------- small helpers ----------
def sst(a, b, x):
    t = min(1.0, max(0.0, (x - a) / (b - a))); return t * t * (3 - 2 * t)

def clamp(x, a=0.0, b=1.0): return min(b, max(a, x))

@contextmanager
def interp(mode):
    e = bpy.context.preferences.edit; old = e.keyframe_new_interpolation_type
    e.keyframe_new_interpolation_type = mode
    try: yield
    finally: e.keyframe_new_interpolation_type = old

def ksock(sock, keys, mode='LINEAR'):
    with interp(mode):
        for f, v in keys:
            sock.default_value = v; sock.keyframe_insert('default_value', frame=f)

def kprop(idb, path, keys, mode='LINEAR'):
    with interp(mode):
        for f, v in keys:
            setattr(idb, path, v); idb.keyframe_insert(path, frame=f)

def fcurves_of(idb):
    ad = idb.animation_data
    if not ad or not ad.action: return []
    act, out = ad.action, []
    if hasattr(act, 'layers') and len(act.layers):
        for layer in act.layers:
            for strip in layer.strips:
                try:
                    cb = strip.channelbag(ad.action_slot)
                    if cb: out += list(cb.fcurves)
                except Exception:
                    for cb in getattr(strip, 'channelbags', []): out += list(cb.fcurves)
    elif hasattr(act, 'fcurves'):
        out = list(act.fcurves)
    return out

def bake(idb, path, frames, values, index=0):
    """One animated channel, a key on every frame given (linear between), written in one go."""
    try: idb.keyframe_insert(path, index=index, frame=frames[0])
    except TypeError: idb.keyframe_insert(path, frame=frames[0])          # not an array (a light's energy, a lens)
    fc = [c for c in fcurves_of(idb) if c.data_path == path and c.array_index == index][0]
    kp = fc.keyframe_points
    while len(kp): kp.remove(kp[0], fast=True)
    kp.add(len(frames))
    kp.foreach_set('co', [x for fv in zip(frames, values) for x in (float(fv[0]), float(fv[1]))])
    for p in kp: p.interpolation = 'LINEAR'
    fc.update()

def bake_vec(idb, path, frames, vecs, n=3):
    for i in range(n): bake(idb, path, frames, [v[i] for v in vecs], i)

def hermite(keys, t):
    """Smooth path through (time, value[, hold]) keys; a key with hold=True is passed with zero speed."""
    ts = [k[0] for k in keys]
    if t <= ts[0]: return keys[0][1]
    if t >= ts[-1]: return keys[-1][1]
    i = max(j for j in range(len(ts) - 1) if ts[j] <= t)
    def tan(j):
        if j == 0 or j == len(keys) - 1 or (len(keys[j]) > 2 and keys[j][2]): return keys[j][1] * 0
        return (keys[j + 1][1] - keys[j - 1][1]) / (keys[j + 1][0] - keys[j - 1][0])
    t0, p0 = keys[i][0], keys[i][1]; t1, p1 = keys[i + 1][0], keys[i + 1][1]
    h = t1 - t0; u = (t - t0) / h
    m0, m1 = tan(i) * h, tan(i + 1) * h
    return p0 * (2 * u**3 - 3 * u**2 + 1) + m0 * (u**3 - 2 * u**2 + u) + p1 * (-2 * u**3 + 3 * u**2) + m1 * (u**3 - u**2)

def rod(k, p0, p1, r, m, n=6):
    p0, p1 = Vector(p0), Vector(p1); d = p1 - p0
    mtx = Matrix.Translation(p0) @ Vector((0, 0, 1)).rotation_difference(d).to_matrix().to_4x4()
    k.lathe([(0, 0), (r, 0), (r, d.length), (0, d.length)], m, n=n, mtx=mtx)

def kprism(k, pts, a0, a1, m, mtx=None):
    """A flat outline (x, z) given thickness along y, added to a kit."""
    n = len(pts)
    v = [(u, a0, w) for u, w in pts] + [(u, a1, w) for u, w in pts]
    f = [tuple(range(n))[::-1], tuple(range(n, 2 * n))] + [(i, (i + 1) % n, n + (i + 1) % n, n + i) for i in range(n)]
    k.add(v, f, m, mtx)

def loft(k, outline, rings, m, center, mtx=None):
    """An outline (x, z) swept through rings (y, scale toward center): an arched, rounded body."""
    n = len(outline); v, f = [], []
    for y, s in rings:
        for x, z in outline: v.append((center[0] + (x - center[0]) * s, y, center[1] + (z - center[1]) * s))
    for r in range(len(rings) - 1):
        for i in range(n):
            a, b = r * n + i, r * n + (i + 1) % n; f.append((a, b, b + n, a + n))
    v.append((center[0], rings[0][0], center[1])); c0 = len(v) - 1
    for i in range(n): f.append((c0, (i + 1) % n, i))
    v.append((center[0], rings[-1][0], center[1])); c1 = len(v) - 1; base = (len(rings) - 1) * n
    for i in range(n): f.append((c1, base + i, base + (i + 1) % n))
    k.add(v, f, m, mtx, True)

def catmull(pts, per=6):
    out = []
    P_ = [pts[0]] + pts + [pts[-1]]
    for i in range(1, len(P_) - 2):
        p0, p1, p2, p3 = [Vector(p) for p in P_[i - 1:i + 3]]
        for j in range(per):
            t = j / per
            out.append(.5 * ((2 * p1) + (-p0 + p2) * t + (2 * p0 - 5 * p1 + 4 * p2 - p3) * t * t + (-p0 + 3 * p1 - 3 * p2 + p3) * t ** 3))
    out.append(Vector(pts[-1]))
    return [tuple(p) for p in out]

def built(k, name, loc=(0, 0, 0), parent=None):
    o = k.build(name); fix_normals(o); smooth_kit(o)
    o.location = loc
    if parent: o.parent = parent
    return o

def smooth_kit(o):
    pass

def root(name, loc, parent=None):
    e = empty(name, loc); e.empty_display_size = .3
    if parent: e.parent = parent
    return e

def parent_keep(child, par):
    bpy.context.view_layer.update()
    mw = child.matrix_world.copy()
    child.parent = par
    child.matrix_parent_inverse = par.matrix_world.inverted()
    bpy.context.view_layer.update()

# ---------- materials for the ball ----------
def music_value(m):
    """A 'Music' value node in a material, keyed to fade with the instruments."""
    v = N(m, 'ShaderNodeValue'); v.name = 'Music'; v.outputs[0].default_value = 1.0
    MUSIC_SOCKS.append(v.outputs[0])
    return v.outputs[0]

MUSIC_SOCKS = []
def glow_strings(name, col, base, pluck_gain):
    """Strings of light: a soft glow that flares, string by string, when plucked (a 'Pluck' value keyed on the beat)."""
    m, out = bare(name)
    tc = N(m, 'ShaderNodeTexCoord'); sp = N(m, 'ShaderNodeSeparateXYZ'); L(m, tc.outputs['Object'], sp.inputs[0])
    t = N(m, 'ShaderNodeValue'); t.name = 'Time'
    pl = N(m, 'ShaderNodeValue'); pl.name = 'Pluck'
    nz = N(m, 'ShaderNodeTexNoise', Scale=1.0, Detail=1.0); nz.noise_dimensions = '4D'
    cv = N(m, 'ShaderNodeCombineXYZ'); L(m, M(m, 'MULTIPLY', sp.outputs['X'], 22.0), cv.inputs['X']); L(m, M(m, 'MULTIPLY', sp.outputs['Z'], 2.0), cv.inputs['Z'])
    L(m, cv.outputs[0], nz.inputs['Vector']); L(m, t.outputs[0], nz.inputs['W'])
    sh = M(m, 'POWER', map_r(m, nz.outputs[0], .45, .75, 0, 1), 2.0)
    st = M(m, 'ADD', base, M(m, 'MULTIPLY', M(m, 'MULTIPLY', sh, pl.outputs[0]), pluck_gain))
    st = M(m, 'MULTIPLY', st, music_value(m))
    e = N(m, 'ShaderNodeEmission'); e.inputs['Color'].default_value = (*col, 1); L(m, st, e.inputs['Strength'])
    g = N(m, 'ShaderNodeBsdfPrincipled'); g.inputs['Base Color'].default_value = (1, .8, .5, 1); g.inputs['Metallic'].default_value = 1.0; g.inputs['Roughness'].default_value = .2
    ad = N(m, 'ShaderNodeAddShader'); L(m, g.outputs[0], ad.inputs[0]); L(m, e.outputs[0], ad.inputs[1])
    L(m, ad.outputs[0], out.inputs[0])
    STRING_MATS.append(m)
    return m
STRING_MATS = []

def spirit_mat(name, tip=True, gain=7.0):
    """A living flame of light: its colour and brightness come from the object (Object colour and alpha), white-hot in
    the heart, thinning to nothing at the edges (and at the tip)."""
    m, out = bare(name)
    oi = N(m, 'ShaderNodeObjectInfo')
    lw = N(m, 'ShaderNodeLayerWeight', Blend=.4)
    edge = map_r(m, lw.outputs['Facing'], .2, .95, 1, 0)
    alpha = edge
    if tip:
        tc = N(m, 'ShaderNodeTexCoord'); sp = N(m, 'ShaderNodeSeparateXYZ'); L(m, tc.outputs['Generated'], sp.inputs[0])
        alpha = M(m, 'MULTIPLY', edge, map_r(m, sp.outputs['Z'], .3, 1.0, 1, 0))
        nz = N(m, 'ShaderNodeTexNoise', Scale=7.0, Detail=3.0); L(m, tc.outputs['Object'], nz.inputs['Vector'])
        alpha = M(m, 'MULTIPLY', alpha, map_r(m, nz.outputs[0], .3, .62, .15, 1))
    hot = M(m, 'POWER', edge, 3.0)
    col = mixc(m, M(m, 'MULTIPLY', hot, .12), oi.outputs['Color'], (1, .96, .88))
    e = N(m, 'ShaderNodeEmission'); L(m, col, e.inputs['Color'])
    L(m, M(m, 'MULTIPLY', oi.outputs['Alpha'], gain), e.inputs['Strength'])
    tr = N(m, 'ShaderNodeBsdfTransparent'); mx = N(m, 'ShaderNodeMixShader')
    L(m, alpha, mx.inputs['Fac']); L(m, tr.outputs[0], mx.inputs[1]); L(m, e.outputs[0], mx.inputs[2])
    L(m, mx.outputs[0], out.inputs[0])
    return m

def fade_mat(name, col, gain, translucent=None):
    """Light that fades with the object's alpha (Object colour alpha): chime rings, smoke."""
    m, out = bare(name)
    oi = N(m, 'ShaderNodeObjectInfo'); lw = N(m, 'ShaderNodeLayerWeight', Blend=.3)
    a = M(m, 'MULTIPLY', oi.outputs['Alpha'], map_r(m, lw.outputs['Facing'], 0, .9, .15, 1))
    tr = N(m, 'ShaderNodeBsdfTransparent'); mx = N(m, 'ShaderNodeMixShader')
    if translucent:
        tl = N(m, 'ShaderNodeBsdfTranslucent'); tl.inputs['Color'].default_value = (*translucent, 1)
        e = N(m, 'ShaderNodeEmission', Strength=gain); e.inputs['Color'].default_value = (*col, 1)
        sh = N(m, 'ShaderNodeAddShader'); L(m, tl.outputs[0], sh.inputs[0]); L(m, e.outputs[0], sh.inputs[1]); shader = sh.outputs[0]
    else:
        e = N(m, 'ShaderNodeEmission', Strength=gain); e.inputs['Color'].default_value = (*col, 1); shader = e.outputs[0]
    L(m, a, mx.inputs['Fac']); L(m, tr.outputs[0], mx.inputs[1]); L(m, shader, mx.inputs[2])
    L(m, mx.outputs[0], out.inputs[0])
    return m

BM = dict(
    varnish=wood('Violin varnish', (.3, .085, .02), 'Z', .22, .9, 5.0),
    ebony=mat('Ebony', (.012, .01, .01), .3, coat=.5),
    maple=mat('Maple', (.55, .38, .2), .5),
    hair=mat('Bow hair', (.85, .82, .74), .6, sheen=.5),
    stick=mat('Bow stick', (.1, .035, .015), .3, coat=.6),
    silver=metal('Silver', (.92, .93, .95), .12, .06),
    lacquer=mat('Drum lacquer', (.3, .012, .02), .22, coat=1.0, coat_roughness=.05),
    skin=mat('Drum skin', (.72, .62, .45), .6, subsurface=.2),
    cord=metal('Gold cord', (1.0, .7, .3), .35, .1),
    leather=mat('Handle leather', (.08, .03, .015), .6),
)
BM['strings'] = glow_strings('Harp strings', (1.0, .78, .42), .7, 9.0)
BM['vstrings'] = glow_strings('Violin strings', (1.0, .82, .55), .25, 3.0)
BM['spirit'] = spirit_mat('Spirit flame')
BM['spirit_ball'] = spirit_mat('Spirit spark', tip=False)
BM['mote'] = emit('Music mote', (1.0, .66, .28), 14.0)

# ---------- the instruments ----------
VIOLIN_W = [(0, 0), (.012, .055), (.04, .093), (.09, .103), (.14, .088), (.172, .062), (.195, .056), (.22, .064),
            (.26, .081), (.3, .08), (.335, .058), (.355, .028), (.36, 0)]

def violin_kit(depth=1.0, strings_mat=None):
    """A violin standing on its tail, front to -y: an arched body, neck, scroll, fingerboard, bridge, four strings."""
    k = Kit()
    side = catmull(VIOLIN_W, 5)
    outline = [(w, z) for z, w in side] + [(-w, z) for z, w in side[::-1]][1:-1]
    d = depth
    loft(k, outline, [(.034 * d, .74), (.027 * d, .95), (.018 * d, 1.0), (.0, 1.0), (-.008 * d, .95), (-.016 * d, .72)], BM['varnish'], (0, .18))
    k.box(-.013, .013, -.012, .012, .355, .5, BM['varnish'])                       # neck
    k.box(-.017, .017, -.026, -.012, .25, .54, BM['ebony'])                       # fingerboard
    k.box(-.012, .012, -.012, .012, .5, .585, BM['varnish'])                       # pegbox
    rv, rf = torus_geo(.021, .009, 12, 6); k.add(rv, rf, BM['varnish'], TRS((0, 0, .6), (0, math.pi / 2, 0)), True)   # scroll
    for i, z in enumerate((.515, .535, .555, .575)):
        s = 1 if i % 2 else -1
        k.box(min(0, s * .035), max(0, s * .035), -.004, .004, z - .004, z + .004, BM['ebony'])
    k.box(-.019, .019, -.024, -.016, .01, .1, BM['ebony'])                          # tailpiece
    k.box(-.022, .022, -.047, -.016, .118, .124, BM['maple'])                       # bridge
    for sx in (-.0095, -.0032, .0032, .0095):
        rod(k, (sx, -.022, .095), (sx * 1.1, -.048, .122), .0012, strings_mat or BM['vstrings'], 4)
        rod(k, (sx * 1.1, -.048, .122), (sx * .55, -.03, .545), .0012, strings_mat or BM['vstrings'], 4)
    for sx in (-1, 1):                                                              # f-holes, a dark slot each side
        k.box(-.003, .003, -.03, -.016, -.028, .028, BM['ebony'], TRS((sx * .036, 0, .165), (0, sx * .25, 0)))
    return k

def bow_kit(length=.74):
    k = Kit()
    rod(k, (0, 0, 0), (length, 0, 0), .0045, BM['stick'], 6)
    rod(k, (.06, 0, -.016), (length - .02, 0, -.007), .003, BM['hair'], 4)
    k.box(.015, .075, -.009, .009, -.026, .002, BM['ebony'])        # the frog
    k.box(length - .025, length + .005, -.005, .005, -.02, .006, BM['hair'])
    return k

def harp_kit():
    """A gold harp in the x-z plane: a fluted column, a soundbox rising on the slant, a curling neck, 24 strings."""
    k = Kit()
    G_, A_ = MAT['gold'], MAT['antique']
    k.box(-.12, 1.02, -.13, .13, 0, .09, A_)
    k.lathe([(0, .09), (.075, .09), (.075, .15), (.05, .2), (.042, 1.55), (.06, 1.6), (.048, 1.64), (.085, 1.7), (.1, 1.78),
             (.07, 1.84), (.03, 1.9), (0, 1.92)], G_, n=16)
    s0, s1 = Vector((.1, .13)), Vector((.98, 1.4))
    dvec = (s1 - s0).normalized(); nrm = Vector((-dvec.y, dvec.x))
    pts = [tuple(s0 - nrm * .14), tuple(s1 - nrm * .05), tuple(s1 + nrm * .04), tuple(s0 + nrm * .05)]
    kprism(k, pts, -.12, .12, A_)
    kprism(k, [tuple(s0 + nrm * .05), tuple(s1 + nrm * .04), tuple(s1 + nrm * .05 + dvec * .0), tuple(s0 + nrm * .065)], -.1, .1, G_)
    def neck_z(x):
        t = x / .98
        return 1.47 + (1.8 - 1.47) * (1 - t) + .12 * math.sin(2 * math.pi * t)
    xs = [i / 30 * 1.0 for i in range(31)]
    upper = [(x, neck_z(x) + .06) for x in xs]; lower = [(x, neck_z(x) - .045) for x in xs[::-1]]
    kprism(k, upper + lower, -.04, .04, G_)
    rv, rf = torus_geo(.08, .025, 16, 6); k.add(rv, rf, G_, TRS((1.04, 0, 1.47), (math.pi / 2, 0, 0)), True)    # the scroll
    for i in range(24):
        x = .16 + i * (.76 / 23)
        t = (x - s0.x) / (s1.x - s0.x); zb = s0.y + t * (s1.y - s0.y) + .05 * (1 - t) + .03
        zt = neck_z(x) - .045
        rod(k, (x, 0, zb), (x, 0, zt), .0028, BM['strings'], 4)
    return k

def bell_kit():
    k = Kit()
    k.lathe([(0, .13), (.03, .128), (.04, .115), (.045, .08), (.055, .04), (.07, .012), (.08, 0), (.076, -.004),
             (.066, .01), (.05, .04), (.04, .08), (.033, .108), (0, .113)], BM['silver'], n=20)
    rod(k, (0, 0, .125), (0, 0, .25), .012, BM['leather'], 8)
    rv, rf = torus_geo(.03, .008, 12, 5); k.add(rv, rf, BM['leather'], TRS((0, 0, .275), (math.pi / 2, 0, 0)), True)
    k.lathe(ball(.014, 4), BM['silver'], loc=(0, 0, .02), n=8)
    return k

def drum_kit():
    k = Kit()
    k.lathe([(0, 0), (.21, 0), (.21, .28), (0, .28)], BM['lacquer'], n=28)
    k.lathe([(0, .282), (.205, .282), (0, .284)], BM['skin'], n=28)
    for z in (.014, .27):
        rv, rf = torus_geo(.218, .016, 28, 6); k.add(rv, rf, MAT['gilt'], TRS((0, 0, z)), True)
    for i in range(14):
        a0 = 2 * math.pi * i / 14; a1 = a0 + math.pi / 14
        rod(k, (.222 * math.cos(a0), .222 * math.sin(a0), .03), (.222 * math.cos(a1), .222 * math.sin(a1), .255), .004, BM['cord'], 4)
        rod(k, (.222 * math.cos(a1), .222 * math.sin(a1), .255), (.222 * math.cos(a1 + math.pi / 14), .222 * math.sin(a1 + math.pi / 14), .03), .004, BM['cord'], 4)
    return k

def stick_kit():
    k = Kit()
    rod(k, (0, 0, 0), (.38, 0, 0), .008, MAT['oakx'], 8)
    k.lathe(ball(.016, 4), MAT['gilt'], mtx=TRS((.385, 0, 0)), n=8)
    return k

INSTR = {}
# where each floats (world), its turn (degrees) and size; a loose semicircle on the dais before the great tree
LAYOUT = {
    'harp':    ((-3.5, 20.4, 2.3), (0, 0, 16), 1.6),
    'violin1': ((-1.85, 19.3, 4.2), (-12, -58, 18), 2.0),
    'drum':    ((-.7, 19.0, 2.75), (26, 0, 10), 1.7),
    'bells':   ((.55, 19.2, 5.3), (8, 0, 0), 1.7),
    'violin2': ((1.95, 19.3, 4.1), (-12, 58, -18), 2.0),
    'cello':   ((3.4, 20.4, 2.45), (-8, 14, -20), 1.6),
}

def build_instruments():
    v_src = violin_kit().build('Violin mesh', False); fix_normals(v_src)
    c_k = Kit(); c_k.merge(violin_kit(), TRS(scale=(2.05, 2.6, 2.05)))
    rod(c_k, (0, 0, .02), (0, 0, -.36), .007, MAT['iron'], 6)
    c_src = c_k.build('Cello mesh', False); fix_normals(c_src)
    b_src = bow_kit().build('Bow mesh', False)
    for name, (loc, rot, sc) in LAYOUT.items():
        r = root(f'Instrument {name}', loc)
        r.rotation_euler = [math.radians(a) for a in rot]; r.scale = (sc,) * 3
        r['base_loc'] = loc; r['base_rot'] = rot
        INSTR[name] = {'root': r}
        if name == 'harp':
            o = harp_kit().build('Harp'); fix_normals(o); o.parent = r
        elif name in ('violin1', 'violin2', 'cello'):
            cello = name == 'cello'
            o = put(c_src if cello else v_src, name.capitalize(), (0, 0, 0)); o.parent = r
            contact = Vector((0, -.12, .36)) if cello else Vector((0, -.05, .168))
            br = root(f'{name} bow root', tuple(contact), r)
            br.rotation_euler = (0, math.radians(-8 if not cello else 6), 0)
            bow = put(b_src, f'{name} bow', (-.37, 0, .012), (0, 0, 0), 1.0); bow.parent = br
            INSTR[name]['bow'] = br
        elif name == 'bells':
            bsrc = bell_kit().build('Handbell mesh', False); fix_normals(bsrc)
            hoop = Kit(); rv, rf = torus_geo(.5, .007, 48, 5); hoop.add(rv, rf, MAT['gilt'], TRS((0, 0, .29)), True)
            for i in range(8):
                a = 2 * math.pi * i / 8
                hoop.lathe(ball(.018, 4), MAT['gilt'], loc=(.5 * math.cos(a + math.pi / 8), .5 * math.sin(a + math.pi / 8), .29), n=8)
            ho = hoop.build('Bell hoop'); ho.parent = r
            spin = root('Bell ring', (0, 0, 0), r)
            INSTR[name]['spin'] = spin; INSTR[name]['bells'] = []
            for i in range(8):
                a = 2 * math.pi * i / 8
                br = root(f'Bell {i}', (.5 * math.cos(a), .5 * math.sin(a), 0), spin)
                b = put(bsrc, f'Handbell {i}', (0, 0, 0)); b.parent = br
                INSTR[name]['bells'].append(br)
        elif name == 'drum':
            o = drum_kit().build('Drum'); fix_normals(o); o.parent = r
            s_src = stick_kit().build('Drumstick mesh', False)
            INSTR[name]['sticks'] = []
            for s in (-1, 1):
                sr = root(f'Drumstick {s}', (s * .1, -.32, .42), r)
                st = put(s_src, f'Drumstick {s} mesh', (0, 0, 0), (0, 0, math.radians(90 + s * 18))); st.parent = sr
                INSTR[name]['sticks'].append(sr)
        # each instrument's own warm glow
        lt = point_light(f'{name} glow', (0, 0, 0), 22, (1, .66, .32), .35)
        lt.parent = r; lt.location = (0, -.4, .4); INSTR[name]['light'] = lt

def envelope(g):
    """1 while the music plays; down to 0 from the sixth chime to the twelfth."""
    return 1.0 - sst(CHIMES[5], CHIMES[11], g) if BALL else 1.0

def tumble_params(name):
    r = random.Random(hash(name) % 1000)
    return dict(d=r.uniform(0, 7), v=Vector((r.uniform(-1.5, 1.5), -r.uniform(4.0, 6.5), r.uniform(1.0, 2.6))),
                w=Vector((r.uniform(-.3, .3), r.uniform(-.3, .3), r.uniform(-.25, .25))))

def animate_instruments():
    G = list(range(-110, 800 if BALL else 5))
    F = [g + OFF for g in G]
    phases = {n: i * 1.7 for i, n in enumerate(LAYOUT)}
    for name, d in INSTR.items():
        r = d['root']; base = Vector(r['base_loc']); rot0 = Vector([math.radians(a) for a in r['base_rot']])
        ph = phases[name]; tp = tumble_params(name)
        locs, rots = [], []
        pos_t = None; vel = None; ang = Vector((0, 0, 0)); rest = False
        for g in G:
            e = envelope(g); sag = 1 - e
            bob = .07 * math.sin(2 * math.pi * g / (4 * BEAT) + ph) * e
            loc = base + Vector((.03 * math.sin(2 * math.pi * g / (8 * BEAT) + ph) * e, 0, bob - .32 * sag))
            rot = rot0 + Vector((math.radians(3) * math.sin(2 * math.pi * g / (8 * BEAT) + ph) * e + math.radians(16) * sag,
                                 math.radians(2.5) * math.sin(2 * math.pi * g / (6 * BEAT) + ph * 2) * e,
                                 math.radians(2) * math.sin(2 * math.pi * g / (10 * BEAT) + ph) * e))
            if BALL and g >= BURST + tp['d']:
                if pos_t is None: pos_t = loc.copy(); vel = tp['v'] / 30
                floor = (DAIS_Z if pos_t.y > DAIS_Y else 0) + .15
                if not rest:
                    vel = vel + Vector((0, -.0035, -9.8 / 900)); pos_t = pos_t + vel
                    ang = ang + tp['w'] * (1 if not rest else 0)
                    if pos_t.z < floor:
                        pos_t.z = floor; vel = Vector((vel.x * .3, vel.y * .3, -vel.z * .25))
                        tp['w'] = tp['w'] * .5
                        if abs(vel.z) < .01 and vel.length < .02: rest = True
                loc = pos_t.copy(); rot = rot + ang
            locs.append(loc); rots.append(rot)
        bake_vec(r, 'location', F, locs); bake_vec(r, 'rotation_euler', F, rots)
        # the light fades with the music
        lt = d['light']; bake(lt.data, 'energy', F[::3], [22 * envelope(g) for g in G[::3]])
    # bows saw, changing direction on every beat
    for name, A_ in (('violin1', .22), ('violin2', .22), ('cello', .26)):
        br = INSTR[name]['bow']; xs = []
        for g in G:
            p = (g - 1) / BEAT; k = math.floor(p); f = p - k
            s = (1 if k % 2 == 0 else -1) * (2 * sst(0, 1, f) - 1)
            xs.append(A_ * s * envelope(g) * (1 if name != 'violin2' else -1))
        bake(br, 'location', F, [br.location.x + x for x in xs], 0)
    # the bells: a slow turn, and on every beat half of them dip and swing to ring
    sp = INSTR['bells']['spin']; bake(sp, 'rotation_euler', F, [g * .006 * envelope(g) for g in G], 2)
    for i, b in enumerate(INSTR['bells']['bells']):
        zs, tilts = [], []
        for g in G:
            p = (g - 1) / BEAT; k = math.floor(p); f = p - k
            on = (k + i) % 2 == 0
            e = envelope(g)
            dip = -.05 * math.sin(math.pi * min(1, f / .35)) if on else 0
            tilt = math.radians(20) * math.sin(2 * math.pi * f) * math.exp(-3 * f) if on else 0
            zs.append(dip * e); tilts.append(tilt * e)
        bake(b, 'location', F, zs, 2); bake(b, 'rotation_euler', F, tilts, 0)
    # the drum: the sticks strike in turn, one on each beat
    for j, s in enumerate(INSTR['drum']['sticks']):
        ys = []
        for g in G:
            p = (g - 1) / BEAT; k = math.floor(p); f = p - k
            mine = k % 2 == j                                     # this stick struck on beat k; the other is lifting
            if mine: up = math.radians(7) * math.sin(math.pi * min(1, f / .2))            # a little rebound
            else: up = math.radians(38) * sst(.3, .82, f) * (1 - sst(.86, 1.0, f))      # raised, then down on the next beat
            ys.append(math.radians(-20) + up * envelope(g))
        bake(s, 'rotation_euler', F, ys, 0)
    # harp and strings: pluck on every beat, shimmer always
    for m in STRING_MATS:
        nodes = m.node_tree.nodes
        ksock(nodes['Time'].outputs[0], [(OFF - 200, -20.0), (OFF + 1000, 80.0)])
        keys = []
        k0 = math.floor((-110 - 1) / BEAT)
        g = 1 + k0 * BEAT
        while g < 800:
            keys += [(g + OFF, 1.0), (g + OFF + 9, .12)]; g += BEAT
        ksock(nodes['Pluck'].outputs[0], keys, 'BEZIER')

# ---------- music made visible: motes and ribbons of light ----------
class GN:
    """A tiny helper for writing Geometry Nodes from code."""
    def __init__(s, name):
        s.ng = bpy.data.node_groups.new(name, 'GeometryNodeTree')
        s.ng.interface.new_socket('Geometry', in_out='INPUT', socket_type='NodeSocketGeometry')
        s.ng.interface.new_socket('Geometry', in_out='OUTPUT', socket_type='NodeSocketGeometry')
        s.gi = s.n('NodeGroupInput'); s.go = s.n('NodeGroupOutput')
        s.inputs = {}
    def n(s, kind, **props):
        node = s.ng.nodes.new(kind)
        for k, v in props.items(): setattr(node, k, v)
        return node
    def put(s, sock, v):
        if v is None: return
        if isinstance(v, bpy.types.NodeSocket): s.ng.links.new(v, sock)
        else: sock.default_value = v
    def input(s, name, default):
        it = s.ng.interface.new_socket(name, in_out='INPUT', socket_type='NodeSocketFloat'); it.default_value = default
        s.inputs[name] = it.identifier
        return s.gi.outputs[name]
    def math(s, op, a, b=None, c=None):
        node = s.n('ShaderNodeMath', operation=op)
        for i, v in enumerate((a, b, c)): s.put(node.inputs[i], v)
        return node.outputs[0]
    def vmath(s, op, a, b=None, scale=None):
        node = s.n('ShaderNodeVectorMath', operation=op)
        s.put(node.inputs[0], a); s.put(node.inputs[1], b)
        if scale is not None: s.put(node.inputs[3], scale)
        return node.outputs[1] if op in ('LENGTH', 'DOT_PRODUCT', 'DISTANCE') else node.outputs[0]
    def rand(s, dtype, lo, hi, seed):
        node = s.n('FunctionNodeRandomValue', data_type=dtype)
        node.inputs['Min'].default_value = lo; node.inputs['Max'].default_value = hi; node.inputs['Seed'].default_value = seed
        return node.outputs[0]
    def xyz(s, x, y, z):
        node = s.n('ShaderNodeCombineXYZ')
        for i, v in enumerate((x, y, z)): s.put(node.inputs[i], v)
        return node.outputs[0]
    def sep(s, v):
        node = s.n('ShaderNodeSeparateXYZ'); s.put(node.inputs[0], v); return node.outputs
    def frame(s):
        return s.n('GeometryNodeInputSceneTime').outputs['Frame']

def particles(name, count, seed, lo, hi, vel, spread, speed, life, kind='flake', size=(.006, .012), streak=.0,
              turb=0.0, turb_scale=.25, gravity=0.0, born=(-1e6, 1e6), kill_y=None, oneshot=False, fade=4.0,
              rate=None, material=None, spin=0.0):
    """Deterministic particles in Geometry Nodes, worked out fresh on every frame (nothing to simulate or bake, so
    any frame renders on its own): each point has a spawn place, a velocity and a lifetime and loops through it.
    Units: metres and frames. A kept 'Rate' input (0..1) shows that fraction of them (keyable)."""
    g = GN(name)
    fr = g.frame()
    rate_in = g.input('Rate', 1.0)
    span = Vector(hi) - Vector(lo)
    spawn = g.vmath('ADD', g.vmath('MULTIPLY', g.rand('FLOAT_VECTOR', (0, 0, 0), (1, 1, 1), seed), tuple(span)), tuple(lo))
    lf = g.rand('FLOAT', life[0], life[1], seed + 1)
    ph = g.rand('FLOAT', 0.0, 1.0, seed + 2)
    if oneshot:
        bt = g.math('ADD', born[0], g.math('MULTIPLY', ph, born[1] - born[0]))
        age = g.math('SUBTRACT', fr, bt)
        alive = g.math('MULTIPLY', g.math('GREATER_THAN', age, 0.0), g.math('LESS_THAN', age, lf))
    else:
        u = g.math('DIVIDE', g.math('ADD', fr, g.math('MULTIPLY', ph, lf)), lf)
        age = g.math('MULTIPLY', g.math('FRACT', u), lf)
        bt = g.math('SUBTRACT', fr, age)
        alive = g.math('MULTIPLY', g.math('GREATER_THAN', bt, born[0]), g.math('LESS_THAN', bt, born[1]))
    v = g.vmath('ADD', tuple(vel), g.rand('FLOAT_VECTOR', tuple(-x for x in spread), tuple(spread), seed + 3))
    v = g.vmath('SCALE', v, scale=g.rand('FLOAT', speed[0], speed[1], seed + 4))
    pos = g.vmath('ADD', spawn, g.vmath('SCALE', v, scale=age))
    if gravity:
        pos = g.vmath('ADD', pos, g.xyz(0, 0, g.math('MULTIPLY', g.math('MULTIPLY', age, age), .5 * gravity)))
    if turb:
        nz = g.n('ShaderNodeTexNoise', noise_dimensions='4D')
        nz.inputs['Scale'].default_value = turb_scale; nz.inputs['Detail'].default_value = 1.0
        g.put(nz.inputs['Vector'], spawn); g.put(nz.inputs['W'], g.math('ADD', g.math('MULTIPLY', age, .02), g.math('MULTIPLY', ph, 50.0)))
        off = g.vmath('SUBTRACT', nz.outputs['Color'], (.5, .5, .5))
        pos = g.vmath('ADD', pos, g.vmath('SCALE', off, scale=g.math('MULTIPLY', age, turb)))
    vis = alive
    vis = g.math('MULTIPLY', vis, g.math('LESS_THAN', g.rand('FLOAT', 0.0, 1.0, seed + 5), rate_in))
    if kill_y is not None:
        vis = g.math('MULTIPLY', vis, g.math('GREATER_THAN', g.sep(pos)[1], kill_y))
    pts = g.n('GeometryNodePoints'); pts.inputs['Count'].default_value = count
    g.put(pts.inputs['Position'], pos)
    # the shape: a streak along the velocity (snow), a spinning triangle (glass), a dot (motes)
    if kind == 'shard':
        sh = g.n('GeometryNodeMeshCircle', fill_type='NGON'); sh.inputs['Vertices'].default_value = 3; sh.inputs['Radius'].default_value = 1.0
        mesh = sh.outputs['Mesh']
    else:
        sh = g.n('GeometryNodeMeshIcoSphere'); sh.inputs['Radius'].default_value = 1.0; sh.inputs['Subdivisions'].default_value = 2
        ss = g.n('GeometryNodeSetShadeSmooth'); g.put(ss.inputs['Geometry'], sh.outputs['Mesh'])
        mesh = ss.outputs[0]
    sm = g.n('GeometryNodeSetMaterial'); g.put(sm.inputs['Geometry'], mesh); sm.inputs['Material'].default_value = material
    iop = g.n('GeometryNodeInstanceOnPoints')
    g.put(iop.inputs['Points'], pts.outputs[0]); g.put(iop.inputs['Selection'], vis); g.put(iop.inputs['Instance'], sm.outputs[0])
    w = g.rand('FLOAT', size[0], size[1], seed + 6)
    life_fade = g.math('MINIMUM', g.math('DIVIDE', age, fade), g.math('DIVIDE', g.math('SUBTRACT', lf, age), fade))
    w = g.math('MULTIPLY', w, g.math('MINIMUM', life_fade, 1.0))
    if kind == 'shard':
        rot = g.vmath('ADD', g.rand('FLOAT_VECTOR', (0, 0, 0), (6.3, 6.3, 6.3), seed + 7),
                      g.vmath('SCALE', g.rand('FLOAT_VECTOR', (-spin, -spin, -spin), (spin, spin, spin), seed + 8), scale=age))
        g.put(iop.inputs['Rotation'], rot)
        g.put(iop.inputs['Scale'], g.xyz(w, g.math('MULTIPLY', w, .7), w))
    else:
        vdir = v
        if gravity: vdir = g.vmath('ADD', v, g.xyz(0, 0, g.math('MULTIPLY', age, gravity)))
        al = g.n('FunctionNodeAlignRotationToVector', axis='Z'); g.put(al.inputs['Vector'], vdir)
        g.put(iop.inputs['Rotation'], al.outputs[0])
        ln = g.math('MAXIMUM', w, g.math('MULTIPLY', g.vmath('LENGTH', vdir), streak)) if streak else w
        g.put(iop.inputs['Scale'], g.xyz(w, w, ln))
    g.ng.links.new(iop.outputs[0], g.go.inputs[0])
    o = mesh_from(name, [], [])
    md = o.modifiers.new('particles', 'NODES'); md.node_group = g.ng
    o.visible_shadow = False
    if rate:
        ident = g.inputs['Rate']
        sock = getattr(md.properties.inputs, ident)          # Blender 5: modifier inputs live here
        with interp('LINEAR'):
            for f, val in rate:
                sock.value = val; sock.keyframe_insert('value', frame=f)
    return o

CLEAR = 60          # by this frame of the ball the sparkle round the instruments has thinned to a few motes, so each
                    # instrument reads plainly; frame 1 still matches the doors film's last frame
MOTE_KEEP = .1      # the share of motes kept (about 16 an instrument at once, not a cloud of 160)
def music_motes():
    if BALL:
        ksock(BM['mote'].node_tree.nodes['Emission'].inputs['Strength'], [(1, 14.0), (CLEAR, 8.0)])
    for i, (name, (loc, rot, sc)) in enumerate(LAYOUT.items()):
        c = Vector(loc) + Vector((0, 0, .5))
        rk = [(OFF - 200, 1.0), (1, 1.0), (CLEAR, MOTE_KEEP), (CHIMES[5], MOTE_KEEP), (CHIMES[11], 0.0)] if BALL else None
        particles(f'Music motes {name}', 160, 31 + i * 11, tuple(c - Vector((.45, .3, .5))), tuple(c + Vector((.45, .3, .6))),
                  (0, -.004, .012), (.006, .004, .004), (.6, 1.4), (50, 110), kind='mote', size=(.006, .016),
                  turb=.012, turb_scale=.6, fade=14.0, rate=rk, material=BM['mote'])

def light_ribbons():
    """Ribbons of gold light curling up off the instruments, with brighter pulses running along them like phrases."""
    m, out = bare('Ribbon of light')
    tc = N(m, 'ShaderNodeTexCoord'); sp = N(m, 'ShaderNodeSeparateXYZ'); L(m, tc.outputs['UV'], sp.inputs[0])
    oi = N(m, 'ShaderNodeObjectInfo'); flow = N(m, 'ShaderNodeValue'); flow.name = 'Flow'
    u, v = sp.outputs['X'], sp.outputs['Y']
    ph = M(m, 'SUBTRACT', M(m, 'ADD', M(m, 'MULTIPLY', u, 2.2), M(m, 'MULTIPLY', oi.outputs['Random'], 7.0)), flow.outputs[0])
    pulse = M(m, 'POWER', M(m, 'MAXIMUM', M(m, 'SINE', M(m, 'MULTIPLY', ph, 6.283)), 0.0), 5.0)
    edge = M(m, 'SINE', M(m, 'MULTIPLY', v, 3.1416))
    ends = M(m, 'MULTIPLY', map_r(m, u, 0, .15, 0, 1), map_r(m, u, .7, 1.0, 1, 0))
    a = M(m, 'MULTIPLY', M(m, 'MULTIPLY', M(m, 'ADD', .06, M(m, 'MULTIPLY', pulse, .94)), M(m, 'POWER', edge, 1.5)), ends)
    a = M(m, 'MULTIPLY', a, music_value(m))
    dim = N(m, 'ShaderNodeValue'); dim.name = 'Dim'; dim.outputs[0].default_value = 1.0
    if BALL: ksock(dim.outputs[0], [(1, 1.0), (CLEAR, .2)])            # down to a faint thread, out of the instruments' way
    a = M(m, 'MULTIPLY', a, dim.outputs[0])
    e = N(m, 'ShaderNodeEmission'); e.inputs['Color'].default_value = (1, .55, .18, 1); L(m, M(m, 'MULTIPLY', a, 4.0), e.inputs['Strength'])
    tr = N(m, 'ShaderNodeBsdfTransparent'); mx = N(m, 'ShaderNodeMixShader')
    L(m, map_r(m, a, 0, .25, 0, 1), mx.inputs['Fac']); L(m, tr.outputs[0], mx.inputs[1]); L(m, e.outputs[0], mx.inputs[2])
    L(m, mx.outputs[0], out.inputs[0])
    ksock(flow.outputs[0], [(OFF - 200, -200 / 40), (OFF + 1000, 1000 / 40)])
    rr = random.Random(9)
    for name, (loc, rot, sc) in LAYOUT.items():
        for j in range(1):
            p0 = Vector(loc) + Vector((rr.uniform(-.2, .2), rr.uniform(-.2, .1), .6 + rr.uniform(0, .4)))
            amp = rr.uniform(.25, .5); ph_ = rr.uniform(0, 6.3); turns = rr.uniform(1.0, 1.8); Lr = rr.uniform(2.2, 3.4)
            drift = Vector((rr.uniform(-.6, .6), -rr.uniform(.5, 1.4), Lr))
            path = []
            for i in range(61):
                s = i / 60
                path.append(p0 + drift * s + Vector((amp * math.sin(2 * math.pi * turns * s + ph_) * (.4 + s), 0,
                                                     .25 * math.sin(2 * math.pi * turns * s * .7 + ph_))))
            verts, faces, uvs = [], [], []
            wdt = .011
            for i, p in enumerate(path):
                t = (path[min(i + 1, 60)] - path[max(i - 1, 0)]).normalized()
                side = t.cross(Vector((0, -1, 0))).normalized() * wdt * (1 + .6 * math.sin(i * .2 + ph_))
                verts += [tuple(p - side), tuple(p + side)]; uvs += [(i / 60, 0), (i / 60, 1)]
            for i in range(60): faces.append((2 * i, 2 * i + 2, 2 * i + 3, 2 * i + 1))
            o = mesh_from(f'Ribbon {name} {j}', verts, faces); assign(o, m); o.visible_shadow = False
            uvl = o.data.uv_layers.new(name='UVMap')
            for poly in o.data.polygons:
                for li in poly.loop_indices: uvl.data[li].uv = uvs[o.data.loops[li].vertex_index]

# ---------- the great clock ----------
CLOCK = Vector((0.0, YE - .14, 18.5))
def clock_mats():
    dial = mat('Clock dial', (.85, .78, .62), .5)
    tc = N(dial, 'ShaderNodeTexCoord'); sp = N(dial, 'ShaderNodeSeparateXYZ'); L(dial, tc.outputs['Object'], sp.inputs[0])
    r = M(dial, 'SQRT', M(dial, 'ADD', M(dial, 'MULTIPLY', sp.outputs['X'], sp.outputs['X']), M(dial, 'MULTIPLY', sp.outputs['Z'], sp.outputs['Z'])))
    rings = map_r(dial, M(dial, 'SINE', M(dial, 'MULTIPLY', r, 90.0)), -1, 1, .82, 1.0)
    P(dial).inputs['Emission Color'].default_value = (1, .76, .45, 1)
    strike = N(dial, 'ShaderNodeValue'); strike.name = 'Strike'; strike.outputs[0].default_value = 1.0
    L(dial, M(dial, 'MULTIPLY', M(dial, 'MULTIPLY', rings, .5), strike.outputs[0]), P(dial).inputs['Emission Strength'])
    sky = mat('Clock night', (.01, .015, .05), .3, coat=1.0)
    vo = N(sky, 'ShaderNodeTexVoronoi'); vo.inputs['Scale'].default_value = 14.0
    tc2 = N(sky, 'ShaderNodeTexCoord'); L(sky, tc2.outputs['Object'], vo.inputs['Vector'])
    st = M(sky, 'LESS_THAN', vo.outputs['Distance'], .07)
    L(sky, mixc(sky, st, (.02, .03, .09), (1, .75, .35)), P(sky).inputs['Base Color'])
    L(sky, mixc(sky, st, (.05, .09, .3), (1, .78, .4)), P(sky).inputs['Emission Color'])
    L(sky, M(sky, 'ADD', M(sky, 'MULTIPLY', st, 5.0), .35), P(sky).inputs['Emission Strength'])
    return dial, sky

def star_pts(n, r0, r1, rot=0.0, cx=0.0, cz=0.0):
    return [(cx + (r1 if i % 2 == 0 else r0) * math.sin(rot + i * math.pi / n), cz + (r1 if i % 2 == 0 else r0) * math.cos(rot + i * math.pi / n)) for i in range(2 * n)]

def build_clock():
    dial_m, sky_m = clock_mats()
    MAT['clock_dial'], MAT['clock_sky'] = dial_m, sky_m
    k = Kit()
    G_, Gi = MAT['gold'], MAT['gilt']
    circ = lambda r, n=72: [(r * math.sin(2 * math.pi * i / n), r * math.cos(2 * math.pi * i / n)) for i in range(n)]
    kprism(k, circ(1.6), .02, .12, MAT['oak'])                                   # the back
    for i in range(36):                                                           # a gilt sunburst behind the dial
        a = 2 * math.pi * i / 36; Lr = 2.05 if i % 2 == 0 else 1.78; w = .07 if i % 2 == 0 else .05
        pts = [(math.sin(a - w) * 1.4, math.cos(a - w) * 1.4), (math.sin(a) * Lr, math.cos(a) * Lr), (math.sin(a + w) * 1.4, math.cos(a + w) * 1.4)]
        kprism(k, pts, .04, .08, Gi)
    for r_, t_ in ((1.62, .06), (1.36, .035), (1.08, .02)):                     # rims and the chapter ring
        rv, rf = torus_geo(r_, t_, 72, 6); k.add(rv, rf, G_, TRS((0, -.03, 0), (math.pi / 2, 0, 0)), True)
    kprism(k, circ(1.6, 72), -.01, .02, G_)
    for i in range(60):                                                           # minute ticks
        if i % 5 == 0: continue
        a = 2 * math.pi * i / 60
        k.box(-.008, .008, -.05, -.035, 1.14, 1.24, MAT['iron'], TRS((0, 0, 0), (0, a, 0)))
    for i in range(12):                                                           # hour lozenges; a star at twelve
        a = 2 * math.pi * i / 12
        if i == 0:
            kprism(k, star_pts(4, .05, .16, 0, 0, 1.2), -.06, -.03, G_)
        else:
            kprism(k, [(0, 1.06), (.055, 1.18), (0, 1.3), (-.055, 1.18)], -.06, -.03, G_, TRS((0, 0, 0), (0, a, 0)))
            k.lathe(ball(.022, 4), G_, mtx=TRS((math.sin(a) * .98, -.05, math.cos(a) * .98)), n=8)
    o = k.build('Great clock'); fix_normals(o); o.location = CLOCK
    face = Kit(); kprism(face, circ(1.37), -.025, .0, dial_m); fo = face.build('Clock dial'); fix_normals(fo); fo.location = CLOCK
    nk = Kit(); kprism(nk, circ(.5), -.04, -.02, sky_m)
    rv, rf = torus_geo(.5, .02, 48, 6); nk.add(rv, rf, G_, TRS((0, -.04, 0), (math.pi / 2, 0, 0)), True)
    # a little crescent moon in the night at the dial's heart
    moon = [(.32 * math.cos(a), .32 * math.sin(a)) for a in [math.radians(60 + 240 * i / 24) for i in range(25)]]
    moon += [(.08 + .26 * math.cos(a), .06 + .26 * math.sin(a)) for a in [math.radians(300 - 240 * i / 24) for i in range(25)]]
    kprism(nk, [(x * .5 - .1, z * .5 + .12) for x, z in moon], -.05, -.04, G_)
    no = nk.build('Clock night'); fix_normals(no); no.location = CLOCK
    # the hands, on a pivot at the centre: +y rotation turns them clockwise as seen from the hall
    pivot = root('Clock hands', tuple(CLOCK))
    hk = Kit()
    kprism(hk, [(-.045, -.18), (.045, -.18), (.03, .5), (0, .58), (-.03, .5)], -.1, -.08, G_)
    crescent = [(.17 * math.cos(a), .66 + .17 * math.sin(a)) for a in [math.radians(-30 + 240 * i / 20) for i in range(21)]]
    crescent += [(.05 + .14 * math.cos(a), .7 + .14 * math.sin(a)) for a in [math.radians(210 - 240 * i / 20) for i in range(21)]]
    kprism(hk, crescent, -.1, -.08, G_)
    hour = hk.build('Hour hand'); fix_normals(hour); hour.parent = pivot
    mk = Kit()
    kprism(mk, [(-.03, -.3), (.03, -.3), (.018, 1.02), (0, 1.08), (-.018, 1.02)], -.13, -.11, G_)
    kprism(mk, star_pts(4, .035, .12, 0, 0, .98), -.135, -.105, G_)
    rv, rf = torus_geo(.07, .016, 20, 5); mk.add(rv, rf, G_, TRS((0, -.12, -.24), (math.pi / 2, 0, 0)), True)
    minute = mk.build('Minute hand'); fix_normals(minute); minute.parent = pivot
    cap = Kit(); cap.lathe([(0, 0), (.08, 0), (.07, .03), (.03, .06), (0, .07)], G_, mtx=TRS((0, -.12, 0), (math.pi / 2, 0, 0)), n=16)
    co = cap.build('Clock boss'); co.parent = pivot
    pivot['hour'] = hour.name; pivot['minute'] = minute.name
    cl = rect_light('Clock light', tuple(CLOCK + Vector((0, -3.0, -2.6))), (-49, 0, 0), 2.5, 1.0, 110, (1, .72, .42))
    if BALL: kprop(cl.data, 'energy', [(CHIMES[11], 110.0), (CHIMES[11] + 10, 0.0)])
    return pivot, hour, minute

SWEEP0 = 342                                # the minute hand starts its climb to twelve (the clock is coming into view)
def animate_clock(hour, minute):
    """Just before 11:57 while the doors open and the camera glides in (as the doors film shows it). While the camera is
    down among the instruments and the clock is out of the picture (about frames 170-320) it stands at ten to twelve;
    as we rise to it the minute hand climbs the last ten minutes in one steady sweep, slowing into twelve, and lands
    there with a click and a small bounce at frame 390 (CLICK), before the first chime."""
    def minutes(g):
        if g < 250: return 56.6 + .4 * clamp((g + 300) / 609)               # the doors film's and the ball's first frames
        if g < SWEEP0: return 50.0
        if g < CLICK:
            u = (g - SWEEP0) / (CLICK - SWEEP0)
            e = u * u * (3 - 2 * u) * .35 + u * .65                          # eases in, travels, eases into twelve
            return 50.0 + 10.0 * e
        t = g - CLICK                                                         # the click: a little overshoot, settling
        return 60.0 + .45 * math.exp(-t / 2.5) * math.sin(t * 1.3)
    if BALL:
        G = list(range(-110, 249)) + [249, 250] + list(range(251, 470)) + [1000]
    else:
        G = list(range(-110, 5))
    G = sorted(set(G))
    frames = [g + OFF for g in G]
    mv = [2 * math.pi * minutes(g) / 60 for g in G]
    hv = [2 * math.pi * (11 + minutes(g) / 60) / 12 for g in G]
    bake(minute, 'rotation_euler', frames, mv, 1)
    bake(hour, 'rotation_euler', frames, hv, 1)

def chime_rings():
    """On every chime the dial flares (no rings of light: only the clock face answers the strike)."""
    sock = MAT['clock_dial'].node_tree.nodes['Strike'].outputs[0]
    keys = [(1, 1.0)]
    for c in CHIMES: keys += [(c - 1, 1.0), (c + 1, 2.6), (c + 12, 1.0)]
    ksock(sock, keys)

# ---------- living fire (the same drawing as flight.py's flames, so the two films cut together) ----------
LANTERN_CARD = .3                 # card scale for the Lantern's flame: about FLAME_H tall
GAIN = {'Quillmoor': .62}       # blue burns dimmer so it stays blue, not white
FLAME_CARD = .24                  # card scale of each of the four flames at full size
def smap(m, v, f0, f1, t0, t1):
    n = m.node_tree.nodes.new('ShaderNodeMapRange'); L(m, v, n.inputs['Value']); n.interpolation_type = 'SMOOTHSTEP'
    n.inputs['From Min'].default_value = f0; n.inputs['From Max'].default_value = f1
    n.inputs['To Min'].default_value = t0; n.inputs['To Max'].default_value = t1
    return n.outputs['Result']

def saturate(c, k):
    l = .2126 * c[0] + .7152 * c[1] + .0722 * c[2]
    return tuple(max(0.0, l + (x - l) * k) for x in c)

def frame_value(m):
    v = N(m, 'ShaderNodeValue'); v.name = 'Frame'
    ksock(v.outputs[0], [(-200, -200.0), (1200, 1200.0)])
    return v.outputs[0]

def fire_material(name, col0, col1, seed):
    """A living flame on a card that turns to face the camera: a teardrop whose round foot sits at the card's origin,
    its colour pushed hard toward the edges with only a small white-hot heart, the upper half pushed about by rising
    noise so the tip licks, tears and flickers. Object colour: R = brightness, G = 0..1 from col0 to col1 (so a flame
    can turn from the Lantern's gold to its own colour)."""
    m, out = bare(f'{name} fire')
    t = frame_value(m)
    tc = N(m, 'ShaderNodeTexCoord'); sp = N(m, 'ShaderNodeSeparateXYZ'); L(m, tc.outputs['Object'], sp.inputs[0])
    x, z = sp.outputs['X'], sp.outputs['Z']
    v = map_r(m, z, -.6, 1.4, 0, 1)                                     # 0 at the foot, 1 at the tip
    def nz(sx, sz, speed, wsp, scale, detail):
        cv = N(m, 'ShaderNodeCombineXYZ')
        L(m, M(m, 'MULTIPLY', x, sx), cv.inputs[0])
        L(m, M(m, 'SUBTRACT', M(m, 'MULTIPLY', z, sz), M(m, 'MULTIPLY', t, speed)), cv.inputs[1])
        cv.inputs[2].default_value = seed
        n = N(m, 'ShaderNodeTexNoise', Scale=scale, Detail=detail, Roughness=.55, _noise_dimensions='4D')
        L(m, cv.outputs[0], n.inputs['Vector']); L(m, M(m, 'MULTIPLY', t, wsp), n.inputs['W'])
        return n.outputs[0]
    n1 = nz(1.0, .8, .16, .045, 1.6, 2.0)                               # slow sway
    n2 = nz(2.6, 1.8, .42, .1, 2.8, 4.0)                                # quick licks
    vv = M(m, 'POWER', v, 1.4)
    xd = M(m, 'ADD', x, M(m, 'MULTIPLY', M(m, 'SUBTRACT', n1, .5), M(m, 'MULTIPLY', vv, 1.3)))
    zd = M(m, 'ADD', z, M(m, 'MULTIPLY', M(m, 'SUBTRACT', n2, .5), M(m, 'MULTIPLY', v, .5)))
    up_ = M(m, 'DIVIDE', M(m, 'MAXIMUM', zd, 0), 1.3)
    dn_ = M(m, 'DIVIDE', M(m, 'MAXIMUM', M(m, 'MULTIPLY', zd, -1), 0), .5)
    pinch = M(m, 'MAXIMUM', M(m, 'POWER', M(m, 'MAXIMUM', M(m, 'SUBTRACT', 1, up_), 0), 1.15), .02)
    dx = M(m, 'DIVIDE', xd, M(m, 'MULTIPLY', pinch, .52))
    ud = M(m, 'ADD', up_, dn_)
    d = M(m, 'SQRT', M(m, 'ADD', M(m, 'MULTIPLY', dx, dx), M(m, 'MULTIPLY', ud, ud)))
    i0 = M(m, 'SUBTRACT', 1, d)
    rag = M(m, 'MULTIPLY', M(m, 'SUBTRACT', n2, .36), M(m, 'ADD', M(m, 'MULTIPLY', M(m, 'POWER', up_, 1.1), 2.3), .2))   # a torn tip, a flickering edge
    I = M(m, 'MAXIMUM', M(m, 'SUBTRACT', i0, rag), 0)
    mask = smap(m, I, 0, .22, 0, 1)
    oi = N(m, 'ShaderNodeObjectInfo'); so = N(m, 'ShaderNodeSeparateXYZ'); L(m, oi.outputs['Color'], so.inputs[0])
    gain, hue = so.outputs['X'], so.outputs['Y']
    c0, c1 = saturate(col0, 1.5), saturate(col1, 1.5)
    body = mixc(m, hue, c0, c1)
    hot0 = tuple(min(1.0, c * .3 + .75) for c in col0); hot1 = tuple(min(1.0, c * .3 + .75) for c in col1)
    hotc = mixc(m, hue, hot0, hot1)
    heart = smap(m, I, .86, .98, 0, 1)                                    # a small white-hot heart only
    colr = mixc(m, heart, body, hotc)
    churn = map_r(m, n2, .3, .7, .55, 1.35)                              # brighter and darker tongues inside
    body_k = M(m, 'MULTIPLY', M(m, 'ADD', .55, M(m, 'MULTIPLY', M(m, 'POWER', I, 1.6), 3.4)), churn)
    k = M(m, 'MULTIPLY', M(m, 'MULTIPLY', mask, M(m, 'ADD', body_k, M(m, 'MULTIPLY', heart, 6.0))), gain)
    em = N(m, 'ShaderNodeEmission'); L(m, colr, em.inputs['Color']); L(m, k, em.inputs['Strength'])
    tr = N(m, 'ShaderNodeBsdfTransparent'); ad = N(m, 'ShaderNodeAddShader')
    L(m, tr.outputs[0], ad.inputs[0]); L(m, em.outputs[0], ad.inputs[1]); L(m, ad.outputs[0], out.inputs[0])
    return m

def glow_material(name, col0, col1):
    """A faint coloured glow round a flame (light in the air), scaled by the object's colour like the fire."""
    m, out = bare(f'{name} halo')
    lw = N(m, 'ShaderNodeLayerWeight', Blend=.5)
    soft = M(m, 'POWER', M(m, 'SUBTRACT', 1, lw.outputs['Facing']), 5.0)
    oi = N(m, 'ShaderNodeObjectInfo'); so = N(m, 'ShaderNodeSeparateXYZ'); L(m, oi.outputs['Color'], so.inputs[0])
    col = mixc(m, so.outputs['Y'], saturate(col0, 1.3), saturate(col1, 1.3))
    em = N(m, 'ShaderNodeEmission'); L(m, col, em.inputs['Color']); L(m, M(m, 'MULTIPLY', M(m, 'MULTIPLY', soft, .22), so.outputs['X']), em.inputs['Strength'])
    tr = N(m, 'ShaderNodeBsdfTransparent'); ad = N(m, 'ShaderNodeAddShader')
    L(m, tr.outputs[0], ad.inputs[0]); L(m, em.outputs[0], ad.inputs[1]); L(m, ad.outputs[0], out.inputs[0])
    return m

def spark_material(name, col, strength):
    """Sparks and embers: bright points that fade out right at the lens."""
    m, out = bare(name)
    cd = N(m, 'ShaderNodeCameraData')
    em = N(m, 'ShaderNodeEmission'); em.inputs['Color'].default_value = (*col, 1)
    L(m, M(m, 'MULTIPLY', map_r(m, cd.outputs['View Distance'], .35, 1.2, 0, 1), strength), em.inputs['Strength'])
    tr = N(m, 'ShaderNodeBsdfTransparent'); ad = N(m, 'ShaderNodeAddShader')
    L(m, tr.outputs[0], ad.inputs[0]); L(m, em.outputs[0], ad.inputs[1]); L(m, ad.outputs[0], out.inputs[0])
    return m

def fire_card(name, col0, col1, seed, loc, scale):
    """The fire's card (faces the camera, stays upright). Card units: the flame's foot is at 0, its tip near 1.3."""
    o = mesh_from(name, [(-1, 0, -.6), (1, 0, -.6), (1, 0, 1.4), (-1, 0, 1.4)], [(0, 1, 2, 3)])
    assign(o, fire_material(name, col0, col1, seed))
    o.location = loc; o.scale = (scale,) * 3
    o.visible_shadow = o.visible_diffuse = o.visible_glossy = o.visible_transmission = False
    c_ = o.constraints.new('TRACK_TO'); c_.target = S.camera; c_.track_axis = 'TRACK_NEGATIVE_Y'; c_.up_axis = 'UP_Z'
    return o

# ---------- the Lantern: burning, and free to swing ----------
LPIVOT = Vector((0.0, FLAME.y, APEX - .4))
def lantern_parts():
    piv = root('Lantern pivot', tuple(LPIVOT))
    for nm in ('The Lantern', 'Lantern chain'):
        parent_keep(bpy.data.objects[nm], piv)
    fl = fire_card('Lantern flame', GOLD_FLAME, GOLD_FLAME, 2.1, tuple(FLAME - Vector((0, 0, .13))), LANTERN_CARD)
    fl.color = (2.4, 0.0, 0.0, 1.0)
    parent_keep(fl, piv)
    lt = point_light('Lantern light', tuple(FLAME + Vector((0, 0, .05))), 160, (1, .62, .26), .12)
    parent_keep(lt, piv)
    return piv, fl, lt

def lantern_angles(g):
    """How far the storm swings the Lantern (radians about x: toward the camera is negative; and a little sideways)."""
    if not BALL or g < BURST: return 0.0, 0.0
    t = g - BURST
    calm = 1 - .55 * sst(CHASE - 10, CHASE + 40, g)
    eq = -math.radians(13) * sst(0, 12, t) * (1 + .25 * math.sin(.045 * t))
    osc = math.radians(11) * math.exp(-t / 140) * math.sin(2 * math.pi * t / 78) + math.radians(3) * math.sin(.21 * t + 1)
    side = math.radians(5) * math.sin(2 * math.pi * t / 112 + .7) * math.exp(-t / 260)
    return (eq + osc) * calm, side * calm

def lantern_point(g, local):
    ax, ay = lantern_angles(g)
    R_ = Euler((ax, ay, 0)).to_matrix()
    return LPIVOT + R_ @ (Vector(local) - LPIVOT)

# ---------- the great window as casements ----------
LIGHTS3 = [(-FAR_W, -1.24), (-1.06, 1.06), (1.24, FAR_W)]
TIERS = [(FAR_SILL, 6.52), (6.68, FAR_SPRING)]
def casements():
    bpy.data.objects['Great window'].hide_render = True
    org = Vector((0, YE + .55, FAR_SILL))
    leaves = []
    for li, (x0, x1) in enumerate(LIGHTS3):
        xm = (x0 + x1) / 2
        for ti, (z0, z1) in enumerate(TIERS):
            for side, (a, b, hx) in enumerate(((x0, xm, x0), (xm, x1, x1))):
                k = Kit()
                lz0, lz1 = z0 - FAR_SILL + .02, z1 - FAR_SILL - .02
                k.add([(a + .01, 0, lz0), (b - .01, 0, lz0), (b - .01, 0, lz1), (a + .01, 0, lz1)], [(0, 1, 2, 3)], FAR_GLASS)
                fw = .045
                for (u0, u1, w0, w1) in ((a, b, lz0, lz0 + fw), (a, b, lz1 - fw, lz1), (a, a + fw, lz0, lz1), (b - fw, b, lz0, lz1)):
                    k.box(u0, u1, -.03, .03, w0, w1, MAT['iron'])
                o = k.build(f'Casement {li}{ti}{side}'); o.location = org
                hinge = root(f'Casement hinge {li}{ti}{side}', (hx, org.y, (z0 + z1) / 2))
                parent_keep(o, hinge)
                hinge['sgn'] = -1 if side == 0 else 1
                leaves.append(hinge)
    gp = [(u, z - FAR_SILL) for u, z in arch_pts(FAR_W, FAR_RA, FAR_SPRING, 24)]
    head = mesh_from('Great window head', [(u, 0, z) for u, z in gp], [tuple(range(len(gp)))])
    head.location = org; assign(head, FAR_GLASS)
    return leaves, head

def animate_casements(leaves, head):
    if not BALL: return
    rr = random.Random(4)
    F = list(range(BURST - 2, END + 1))
    for h in leaves:
        d = rr.uniform(0, 3.5); amp = rr.uniform(62, 80); sgn = h['sgn']
        vals = []
        for f in F:
            t = f - BURST - d
            if t <= 0: a = 0.0
            else:
                a = amp * (1 - math.exp(-t / 2.2) * math.cos(t * .55))                 # flung open, slam, bounce
                a += 7 * math.sin(.33 * t + d) * sst(10, 30, t) + 4 * math.sin(.9 * t + 2 * d) * sst(10, 30, t)
                a = min(a, 95.0)
            vals.append(math.radians(a) * sgn)
        bake(h, 'rotation_euler', F, vals, 2)
    kprop(head, 'hide_render', [(BURST, False), (BURST + 1, True)], 'CONSTANT')

# ---------- the banners whip in the storm ----------
def banner_flutter():
    g = GN('Banner in the wind')
    amp = g.input('Wind', 0.0)
    pos = g.n('GeometryNodeInputPosition').outputs[0]
    x, y, z = g.sep(pos)
    wgt = g.math('POWER', g.math('MAXIMUM', g.math('DIVIDE', g.math('SUBTRACT', BH, z), BH), 0.0), 1.3)
    nz = g.n('ShaderNodeTexNoise', noise_dimensions='4D'); nz.inputs['Scale'].default_value = .7; nz.inputs['Detail'].default_value = 2.0
    g.put(nz.inputs['Vector'], g.xyz(g.math('MULTIPLY', x, 1.2), 0, g.math('SUBTRACT', g.math('MULTIPLY', z, .8), g.math('MULTIPLY', g.frame(), .16))))
    g.put(nz.inputs['W'], g.math('MULTIPLY', g.frame(), .05))
    off = g.vmath('SUBTRACT', nz.outputs['Color'], (.5, .5, .5))
    sx, sy, sz = g.sep(off)
    offv = g.xyz(g.math('MULTIPLY', sy, .5), g.math('MULTIPLY', sx, 2.4), g.math('MULTIPLY', sz, .5))
    offv = g.vmath('SCALE', offv, scale=g.math('MULTIPLY', wgt, amp))
    spn = g.n('GeometryNodeSetPosition'); g.ng.links.new(g.gi.outputs[0], spn.inputs['Geometry']); g.put(spn.inputs['Offset'], offv)
    g.ng.links.new(spn.outputs[0], g.go.inputs[0])
    rr = random.Random(12)
    for name, main, dark, kind, sgn, yb in HOUSES:
        ban = bpy.data.objects[f'{name} banner']; rodo = bpy.data.objects[f'{name} rod']
        bx, by, top = sgn * 5.35, yb - .32, WALL - .35
        piv = root(f'{name} banner pivot', (bx, by, top + .02))
        parent_keep(ban, piv); parent_keep(rodo, piv)
        md = ban.modifiers.new('wind', 'NODES'); md.node_group = g.ng
        if not BALL: continue
        ident = g.inputs['Wind']
        sock = getattr(md.properties.inputs, ident)
        with interp('LINEAR'):
            for f, v in ((BURST, 0.0), (BURST + 8, 1.0), (END, 1.0)):
                sock.value = v; sock.keyframe_insert('value', frame=f)
        F = list(range(BURST - 1, END + 1)); ph = rr.uniform(0, 6)
        xs = []
        for f in F:
            t = max(0, f - BURST - rr.uniform(0, 0))
            a = -(math.radians(48) * sst(0, 10, t) + math.radians(14) * math.sin(.23 * t + ph) * sst(0, 10, t)
                  + math.radians(7) * math.sin(.71 * t + 2 * ph) * sst(0, 10, t))
            xs.append(a)
        bake(piv, 'rotation_euler', F, xs, 0)

# ---------- lights out ----------
def front_keys(steps):
    keys = [(1, -60.0)]; cur = -60.0
    for k, y in steps:
        c = CHIMES[k - 1]; keys += [(c, cur), (c + 6, y)]; cur = y
    return keys

FRONTS = {
    'hall':   front_keys([(k, 27.0 * k / 8) for k in range(1, 9)]),
    'wreath': front_keys([(5, 7.0), (6, 13.0), (7, 18.5), (8, 22.0), (9, 40.0)]),
    'small_a': front_keys([(10, 200.0)]),
    'small_b': front_keys([(11, 200.0)]),
    'great':  front_keys([(12, 200.0)]),
}

def off_frame(cat, y):
    """When a category's wave front passes y (the frame a light there goes out)."""
    keys = FRONTS[cat]
    for (f0, v0), (f1, v1) in zip(keys, keys[1:]):
        if v1 > v0 and v0 <= y < v1:
            return f0 + (f1 - f0) * (y - v0) / (v1 - v0)
    return None

def gate_mat(m, cat, floor=0.0, soft=.7):
    nt = m.node_tree
    if 'Emission' in nt.nodes and nt.nodes['Emission'].type == 'EMISSION': sock = nt.nodes['Emission'].inputs['Strength']
    else: sock = P(m).inputs['Emission Strength']
    base = sock.default_value
    geo = N(m, 'ShaderNodeNewGeometry'); sp = N(m, 'ShaderNodeSeparateXYZ'); L(m, geo.outputs['Position'], sp.inputs[0])
    fr = N(m, 'ShaderNodeValue'); fr.name = 'Front'
    gt = M(m, 'ADD', M(m, 'MULTIPLY', M(m, 'SUBTRACT', sp.outputs['Y'], fr.outputs[0]), 1 / soft), .5, clamp=True)
    gt = map_r(m, gt, 0, 1, floor, 1)
    L(m, M(m, 'MULTIPLY', gt, base), sock)
    ksock(fr.outputs[0], FRONTS[cat])

TREE_DIM, SMALL_DIM = .55, .7
def dim_mat(m, keys):
    """Scale a light's glow (after its lights-out gate) by a keyed 'Dim' value."""
    nt = m.node_tree
    if 'Emission' in nt.nodes and nt.nodes['Emission'].type == 'EMISSION': sock = nt.nodes['Emission'].inputs['Strength']
    else: sock = P(m).inputs['Emission Strength']
    src = sock.links[0].from_socket
    v = N(m, 'ShaderNodeValue'); v.name = 'Dim'; v.outputs[0].default_value = 1.0
    L(m, M(m, 'MULTIPLY', src, v.outputs[0]), sock)
    ksock(v.outputs[0], keys)

def copy_mats(objs, cat):
    cache = {}
    for o in objs:
        me = o.data
        for i, m in enumerate(me.materials):
            if m in (MAT['bulb'], MAT['bulb_gold'], MAT['star']):
                if m not in cache:
                    c = m.copy(); c.name = f'{m.name} ({cat})'; cache[m] = c
                me.materials[i] = cache[m]
    return list(cache.values())

def flame_spots():
    """Every candle flame in the hall (world positions), from the meshes that carry the candle-flame material."""
    spots, cache = [], {}
    bpy.context.view_layer.update()
    for o in S.objects:
        if o.type != 'MESH' or MAT['candle_flame'].name not in [m.name for m in o.data.materials if m]: continue
        me = o.data
        if me.name not in cache:
            mi = [i for i, m in enumerate(me.materials) if m == MAT['candle_flame']][0]
            vs = set()
            for p in me.polygons:
                if p.material_index == mi: vs.update(p.vertices)
            clusters = []
            for vi in vs:
                co = me.vertices[vi].co
                for c in clusters:
                    if (c[0] - co).length < .03: c[1].append(co.copy()); break
                else: clusters.append([co.copy(), [co.copy()]])
            cache[me.name] = [sum(c[1], Vector()) / len(c[1]) + Vector((0, 0, .03)) for c in clusters]
        for c in cache[me.name]: spots.append(o.matrix_world @ c)
    return spots

def smoke_wisps():
    m = fade_mat('Candle smoke', (.55, .5, .45), .04, translucent=(.5, .5, .5))
    rr = random.Random(77)
    verts, faces, uvs = [], [], []
    n = 24
    for i in range(n + 1):
        s = i / n
        p = Vector((.025 * math.sin(s * 9) * s, .02 * math.sin(s * 6 + 1) * s, .32 * s))
        w = .004 + .03 * s
        a = s * 4.0
        side = Vector((math.cos(a), math.sin(a), 0)) * w
        verts += [tuple(p - side), tuple(p + side)]
    for i in range(n): faces.append((2 * i, 2 * i + 1, 2 * i + 3, 2 * i + 2))
    src = mesh_from('Smoke wisp mesh', verts, faces); assign(src, m)
    bpy.context.scene.collection.objects.unlink(src)
    for i, p in enumerate(flame_spots()):
        f0 = off_frame('hall', p.y)
        if f0 is None: continue
        f0 = int(f0) + rr.randint(0, 2)
        o = put(src, f'Smoke {i}', tuple(p), (0, 0, rr.uniform(0, 6.3)), 0.0); o.visible_shadow = False
        kprop(o, 'scale', [(f0, (0, 0, 0)), (f0 + 2, (.4, .4, .3)), (f0 + 40, (1.4, 1.4, 1.5)), (f0 + 75, (2.0, 2.0, 2.2)), (f0 + 76, (0, 0, 0))])
        kprop(o, 'location', [(f0, tuple(p)), (f0 + 75, tuple(p + Vector((rr.uniform(-.06, .06), rr.uniform(-.06, .06), .2))))])
        kprop(o, 'color', [(f0, (1, 1, 1, .9)), (f0 + 30, (1, 1, 1, .5)), (f0 + 75, (1, 1, 1, 0.0))])

def lights_out():
    great = copy_mats([bpy.data.objects[n] for n in ('Great tree lights and baubles', 'Great tree star')], 'great')
    small_a = copy_mats([bpy.data.objects[n] for n in ('Small tree 2 lights and baubles', 'Small tree 2 star')], 'small_a')
    small_b = copy_mats([bpy.data.objects[n] for n in ('Small tree 0 lights and baubles', 'Small tree 0 star',
                                                         'Small tree 1 lights and baubles', 'Small tree 1 star')], 'small_b')
    wr = bpy.data.meshes['Wreath mesh']
    wreath = []
    for i, m in enumerate(wr.materials):
        if m == MAT['bulb_gold']:
            c = m.copy(); c.name = 'Gold bulb (wreath)'; wr.materials[i] = c; wreath.append(c)
    for m in great: gate_mat(m, 'great')
    for m in small_a: gate_mat(m, 'small_a')
    for m in small_b: gate_mat(m, 'small_b')
    # the trees' fairy lights sit behind the instruments: as we come down the aisle they settle a little lower, so the
    # instruments stand out against them (frame 1 unchanged; the stars stay bright)
    for ms, k in ((great, TREE_DIM), (small_a + small_b, SMALL_DIM)):
        for m in ms:
            if not m.name.startswith(MAT['star'].name): dim_mat(m, [(1, 1.0), (120, k)])
    for m in wreath: gate_mat(m, 'wreath')
    for m in (MAT['bulb'], MAT['bulb_gold'], MAT['star'], MAT['candle_flame'], MAT['flame']): gate_mat(m, 'hall')
    gate_mat(MAT['ember'], 'hall', floor=.18)
    # the lights themselves
    def light_off(o, f, floor=0.0, ramp=4):
        base = o['base']
        kprop(o.data, 'energy', [(max(1, f - 1), base), (f + ramp, base * floor)])
    for grp in ('candle', 'fire', 'door'):
        for o in LIGHTS[grp]:
            f = off_frame('hall', o.location.y)
            if f is not None: light_off(o, int(f), .1 if grp == 'fire' else 0.0, 8 if grp == 'fire' else 3)
    for o in LIGHTS['tree']:
        n = o.name
        cat = 'great' if n.startswith('Great tree') else 'small_a' if n.startswith('Small tree 2') else 'small_b' if n.startswith('Small tree') else 'hall'
        f = off_frame(cat, o.location.y if cat == 'hall' else 0.0)
        if f is not None: light_off(o, int(f), 0.0, 6)
    for o in LIGHTS['fill']:
        kprop(o.data, 'energy', [(CHIMES[0], o['base']), (CHIMES[11] + 6, 0.0)])
    # the dial goes dark on the twelfth; the aurora dims; cold moonlight is all that is left
    d = MAT['clock_dial']; s_ = P(d).inputs['Emission Strength']
    lnk = s_.links[0].from_socket
    gv = N(d, 'ShaderNodeValue'); gv.name = 'Dial on'
    L(d, M(d, 'MULTIPLY', lnk, gv.outputs[0]), s_)
    ksock(gv.outputs[0], [(CHIMES[11], 1.0), (CHIMES[11] + 10, 0.0)])
    sky = bpy.data.materials['Enchanted sky']
    ksock(sky.node_tree.nodes['Aurora'].outputs[0], [(CHIMES[0], 1.0), (CHIMES[11] + 10, .28)])
    ml = rect_light('Moonlight in the hall', (0, YE - 1.5, 15.0), (-50, 0, 0), 8.0, 5.0, 0, (.42, .56, 1.0))
    kprop(ml.data, 'energy', [(CHIMES[0], 0.0), (CHIMES[11] + 10, 600.0), (BURST, 600.0), (BURST + 6, 1000.0)])
    # the burst: a flash of cold moonlight through the window as it gives, peaking over 4 frames, then easing
    fl = rect_light('Burst flash', (0, YE - .1, 9.2), (-82, 0, 0), 6.6, 14.0, 0, (.72, .82, 1.0))
    kprop(fl.data, 'energy', [(BURST - 1, 0.0), (BURST + 1, 16000.0), (BURST + 3, 30000.0)])
    kprop(fl.data, 'energy', [(BURST + 8, 12000.0), (BURST + 20, 2500.0), (BURST + 44, 0.0)], 'BEZIER')
    sl = bpy.data.objects['Ceiling sky light']
    kprop(sl.data, 'energy', [(CHIMES[0], sl['base']), (CHIMES[11] + 10, 260.0)])
    smoke_wisps()

# ---------- the storm ----------
def storm_materials():
    snow = mat('Storm snow', (.8, .86, 1.0), .35, emission=(.5, .62, .95), emission_strength=.12)
    ice = bare('Ice shard')
    m, out = ice
    gl = N(m, 'ShaderNodeBsdfGlossy'); gl.inputs['Roughness'].default_value = .04; gl.inputs['Color'].default_value = (.9, .95, 1, 1)
    tr = N(m, 'ShaderNodeBsdfTransparent'); tr.inputs['Color'].default_value = (.8, .9, 1, 1)
    e = N(m, 'ShaderNodeEmission', Strength=.12); e.inputs['Color'].default_value = (.6, .75, 1, 1)
    lw = N(m, 'ShaderNodeLayerWeight', Blend=.3)
    mx = N(m, 'ShaderNodeMixShader'); L(m, lw.outputs['Fresnel'], mx.inputs['Fac']); L(m, tr.outputs[0], mx.inputs[1]); L(m, gl.outputs[0], mx.inputs[2])
    ad = N(m, 'ShaderNodeAddShader'); L(m, mx.outputs[0], ad.inputs[0]); L(m, e.outputs[0], ad.inputs[1])
    L(m, ad.outputs[0], out.inputs[0])
    return snow, m

def storm():
    snow, ice = storm_materials()
    # the storm pouring in through the great window, down the hall toward us
    particles('Storm through the window', 32000, 101, (-3.2, 26.8, 2.3), (3.2, 30.5, 15.5), (0, -.31, -.03), (.08, .07, .06),
              (.65, 1.35), (70, 105), size=(.0025, .006), streak=.32, turb=.012, turb_scale=.2, born=(BURST, 1e6), fade=3.0,
              material=snow)
    # a first blast, faster and denser, the moment the window gives
    particles('Storm blast', 9000, 151, (-3.3, 26.6, 2.2), (3.3, 27.4, 16.0), (0, -.45, .0), (.14, .1, .1),
              (.7, 1.3), (40, 60), size=(.003, .007), streak=.45, turb=.01, born=(BURST, BURST + 14), fade=2.0, material=snow)
    # the night outside, flying at us as we chase the flames out
    particles('Night snow', 26000, 202, (-7.0, 27.4, 3.0), (7.0, 70.0, 26.0), (0, -.22, -.06), (.05, .05, .04),
              (.7, 1.3), (110, 190), size=(.003, .008), streak=.4, turb=.02, turb_scale=.15, born=(BURST, 1e6), kill_y=27.3,
              fade=4.0, material=snow)
    # the white-out: thick close snow at the very end
    particles('White-out snow', 22000, 303, (-3.0, 33.0, 9.0), (3.0, 50.0, 21.0), (0, -.12, -.02), (.05, .04, .04),
              (.7, 1.3), (60, 100), size=(.006, .016), streak=.3, turb=.02, fade=4.0,
              rate=[(915, 0.0), (950, 1.0)], material=snow)
    # glass and ice bursting from the window
    particles('Window glass', 1400, 404, (-3.3, 26.3, 2.2), (3.3, 26.7, 16.3), (0, -.2, .05), (.12, .12, .1),
              (.6, 1.4), (24, 60), kind='shard', size=(.015, .05), gravity=-.0109, born=(BURST, BURST + 5),
              oneshot=True, fade=3.0, spin=.35, material=ice)
    wp = lantern_point(WRENCH, FLAME)
    particles('Lantern glass', 160, 505, tuple(wp - Vector((.5, .5, .5))), tuple(wp + Vector((.5, .5, .5))), (0, -.05, .02), (.1, .1, .1),
              (.6, 1.4), (18, 40), kind='shard', size=(.006, .018), gravity=-.0109, born=(WRENCH, WRENCH + 3),
              oneshot=True, fade=2.0, spin=.5, material=ice)

# ---------- the four flames ----------
def flame_paths():
    """Per frame, where each of the four flames is (world), from the split to the end."""
    frames = list(range(SPLIT - 2, END + 1))
    chase = [(CHASE - 8, None), (893, Vector((-.15, 24.2, 11.5))), (906, Vector((0, 26.9, 11.4))), (922, Vector((0, 31.5, 12.4))),
             (942, Vector((0, 39.0, 14.3))), (960, Vector((0, 47.0, 16.8)))]
    def hover(g):
        return lantern_point(g, FLAME) + Vector((0, -1.05, .2)) * sst(WRENCH, WRENCH + 30, g)
    chase[0] = (CHASE - 8, hover(CHASE - 8), False)
    chase = [(t, p, False) for t, p, *_ in chase]
    def center(g):
        if g < CHASE - 8: return hover(g)
        return hermite(chase, g)
    def radius(g):
        if g < WRENCH: return .2 * sst(SPLIT, SPLIT + 12, g)
        if g < CHASE: return .2 + .85 * sst(WRENCH, WRENCH + 10, g) + .12 * math.sin(.11 * g) * sst(WRENCH + 8, WRENCH + 20, g)
        return (1.05 + .12 * math.sin(.11 * g)) * (1 - sst(CHASE, 905, g)) + .42 * sst(CHASE, 905, g)
    def omega(g):
        if g < WRENCH: return .14
        if g < CHASE: return .2 - .06 * sst(WRENCH, WRENCH + 20, g)
        return .14 + .1 * sst(CHASE, 900, g)
    out = {i: [] for i in range(4)}
    ang = 0.0
    for g in frames:
        ang += omega(g)
        c = center(g); r = radius(g)
        if g < CHASE:
            prec = .012 * g
            u = Vector((math.cos(prec), math.sin(prec) * .35, 0)).normalized()
            v = Vector((0, .5, .87)).normalized()
        else:
            u, v = Vector((1, 0, 0)), Vector((0, 0, 1))
        bl = sst(CHASE - 6, CHASE + 14, g)
        u = (Vector((math.cos(.012 * g), math.sin(.012 * g) * .35, 0)).normalized().lerp(Vector((1, 0, 0)), bl)).normalized()
        v = (Vector((0, .5, .87)).normalized().lerp(Vector((0, 0, 1)), bl)).normalized()
        for i in range(4):
            a = ang + i * math.pi / 2
            wob = Vector((0, 0, .08 * math.sin(.3 * g + i * 1.3)))
            out[i].append(c + (u * math.cos(a) + v * math.sin(a)) * r + wob * (r > .1))
    return frames, out, center

def build_flames():
    """The four flames: living fire (as in flight.py), a soft halo, a light that colours the snow, and a wake of
    sparks and embers. Gold as they leave the Lantern, their own colours within half a second."""
    frames, paths, center = flame_paths()
    FL = []
    for i, (house, hx) in enumerate(HOUSE):
        col = lin(hx)
        rt = empty(f'Flame of {house}', tuple(paths[i][0]))
        card = fire_card(f'Fire of {house}', GOLD_FLAME, col, 3.7 * i + 1.3, (0, 0, 0), 1.0); card.parent = rt
        bpy.ops.mesh.primitive_uv_sphere_add(segments=24, ring_count=12, radius=.5)
        halo = bpy.context.active_object; halo.name = f'Halo of {house}'; assign(halo, glow_material(house, GOLD_FLAME, col))
        halo.parent = rt; halo.location = (0, 0, .1)
        halo.visible_shadow = halo.visible_diffuse = halo.visible_glossy = halo.visible_transmission = False
        for p_ in halo.data.polygons: p_.use_smooth = True
        lt = point_light(f'Light of {house}', (0, 0, .12), 0, col, .15); lt.parent = rt
        kprop(lt.data, 'energy', [(SPLIT, 0.0), (SPLIT + 10, 120.0), (WRENCH + 8, 380.0), (END, 380.0)])
        pos = paths[i]
        scs, gains = [], []
        for j, g in enumerate(frames):
            v = pos[min(j + 1, len(pos) - 1)] - pos[max(j - 1, 0)]
            sc = 0.0 if g < SPLIT else (.35 + .65 * sst(SPLIT, WRENCH, g)) * (1 + .5 * sst(WRENCH, WRENCH + 6, g) * (1 - sst(WRENCH + 6, WRENCH + 20, g)))
            sc *= 1 + .35 * min(1, v.length * 4)
            scs.append(sc * FLAME_CARD)
            fl = .9 + .12 * math.sin(.9 * g + i * 2.1) * math.sin(.37 * g + i)
            gains.append((fl * (1 - (1 - GAIN.get(house, 1.0)) * sst(SPLIT, SPLIT + 14, g)), sst(SPLIT, SPLIT + 14, g), 0.0, 1.0))
        bake_vec(rt, 'location', frames, pos)
        bake_vec(card, 'scale', frames, [(s_ * .8, s_, s_ * 1.2) for s_ in scs])
        bake_vec(halo, 'scale', frames, [(s_ * 2.3,) * 3 for s_ in scs])
        bake_vec(card, 'color', frames, gains, 4); bake_vec(halo, 'color', frames, gains, 4)
        flame_sparks(house, col, dict(zip(frames, pos)), dict(zip(frames, scs)), i)
        FL.append(rt)
    return frames, paths, center

def flame_sparks(house, col, path, scale, i):
    """A wake of quick bright sparks and slower embers that drift, flicker and burn out (as in flight.py, at the
    hall's scale): few while the flames hover by the Lantern, a stream once they are torn free."""
    R = random.Random(77 + i)
    bpy.ops.mesh.primitive_ico_sphere_add(subdivisions=1, radius=.05)
    proto = bpy.context.active_object; base = proto.data; bpy.data.objects.remove(proto)
    spark_me = base.copy(); spark_me.materials.append(spark_material(f'{house} spark', tuple(min(1.0, c * .6 + .4) for c in col), 40.0))
    ember_me = base.copy(); ember_me.materials.append(spark_material(f'{house} ember', tuple(min(1.0, c * 1.15 + .05) for c in col), 22.0))
    F = .3                                   # the hall's flames are about a third the size of the flight's
    births = [R.randint(SPLIT + 4, WRENCH) for _ in range(25)] + [R.randint(WRENCH, END - 3) for _ in range(190)]
    for k, b in enumerate(births):
        sc = max(.15, scale[b] / FLAME_CARD)
        vel = path[b] - path[b - 1]
        rnd = Vector((R.uniform(-1, 1), R.uniform(-1, 1), R.uniform(-.6, 1.2))).normalized()
        if R.random() < .55:
            me, life = spark_me, R.randint(8, 20)
            p0 = path[b].copy()
            v = vel * R.uniform(.05, .35) + rnd * R.uniform(.08, .35) * F * sc
            grav, size = -.004 * F, R.uniform(.6, 1.3) * F * sc
        else:
            me, life = ember_me, R.randint(22, 45)
            p0 = path[b] + rnd * R.uniform(0, .3) * F * sc + Vector((0, 0, .15 * scale[b]))
            v = vel * R.uniform(0, .12) + rnd * R.uniform(.02, .07) * F * sc + Vector((0, 0, .02 * F))
            grav, size = 0.0, R.uniform(1.0, 1.9) * F * sc
        o = link(bpy.data.objects.new(f'Spark {house} {k}', me)); o.visible_shadow = o.visible_diffuse = False
        ph = R.uniform(0, 6.3)
        fr, loc, scl = [b - 1], [tuple(p0)], [(0.0,) * 3]
        for a in sorted(set(list(range(0, life + 1, 2)) + [life])):
            t = a / life
            p = p0 + v * a * (1 - .3 * t) + Vector((0, 0, grav * a * a))
            if me is ember_me: p += Vector((math.sin(a * .3 + ph), math.cos(a * .23 + ph), 0)) * .15 * F * sc * t
            flick = .75 + .25 * math.sin(a * 1.3 + ph) if me is ember_me else 1.0
            fr.append(b + a); loc.append(tuple(p)); scl.append(((1 - t) ** 1.3 * size * flick,) * 3)
        fr.append(b + life + 1); loc.append(loc[-1]); scl.append((0.0,) * 3)
        bake_vec(o, 'location', fr, loc); bake_vec(o, 'scale', fr, scl)

# ---------- the camera ----------
def camera_path(cam, flame_center):
    def look(p, t):
        q = (t - p).to_track_quat('-Z', 'Y'); return q.to_euler()
    L0 = Vector(CAM_END[0]); pitch = math.radians(CAM_END[1])
    T0 = L0 + Vector((0, 10, 10 * math.tan(pitch)))
    V = Vector
    # we reach the clock at 363 (30 frames sooner than at first) so the minute hand's climb to twelve is seen whole
    locs = [(1, L0, True), (240, V((0, 10.4, 2.85))), (300, V((-.45, 16.3, 4.1))), (335, V((-1.5, 20.4, 10.4))),
            (363, V((-1.1, 23.35, 16.9)), True), (440, V((-.95, 23.55, 17.1)), True), (482, V((-1.5, 21.5, 14.6))),
            (535, V((-.6, 16.0, 10.0))), (600, V((0, 10.3, 6.7))), (650, V((0, 9.7, 6.45))), (694, V((0, 9.5, 6.4)), True),
            (714, V((0, 13.4, 7.4))), (760, V((0, 14.4, 7.9))), (858, V((-.3, 18.3, 11.9))), (CHASE, V((-.45, 18.7, 11.85))), (890, V((-1.25, 20.9, 11.4))),
            (905, V((-1.05, 23.1, 11.25))), (918, V((-.35, 25.5, 11.15))), (932, V((0, 29.6, 11.9))), (960, V((0, 40.5, 15.4)))]
    tgts = [(1, T0, True), (240, V((0, 21.0, 4.9))), (300, V((0, 21.0, 5.4))), (335, V((0, 22.8, 12.6))),
            (363, CLOCK, True), (440, CLOCK + V((0, 0, -.1)), True), (482, V((0, 26, 13.5))), (535, V((0, 25, 9.5))),
            (600, V((0, 24.5, 8.2))), (650, V((0, 24.5, 8.4))), (694, V((0, 24.5, 8.4)), True), (714, V((0, 24.5, 9.0))), (760, V((0, 23.4, 11.4)))]
    lens = [(1, 20.0, True), (240, 22.0), (335, 21.0), (363, 22.0, True), (440, 22.0, True), (650, 20.0), (694, 20.0, True), (716, 24.0), (760, 23.0),
            (858, 28.0), (CHASE, 27.0), (905, 22.0), (960, 20.0)]
    frames = list(range(1, END + 1))
    rots, ls, lv = [], [], []
    prev = None; tsmooth = None
    for f in frames:
        p = hermite(locs, f)
        if f <= 722: t = hermite(tgts, f)
        else:
            lp = lantern_point(f, FLAME)
            fc = flame_center(f) if f >= SPLIT - 2 else lp
            want = lp.lerp(fc, sst(WRENCH, WRENCH + 20, f))
            if f > CHASE: want = fc + V((0, 2.5, 0)) * sst(CHASE, CHASE + 30, f)
            base = hermite(tgts, 722)
            want = base.lerp(want, sst(722, 768, f))
            tsmooth = want if tsmooth is None else tsmooth.lerp(want, .18)
            t = tsmooth
        # the burst shakes us
        if f >= BURST:
            tt = f - BURST; a = .07 * math.exp(-tt / 22) + .012 * sst(0, 20, tt)
            p = p + V((a * math.sin(1.9 * tt), a * .5 * math.sin(2.7 * tt + 1), a * math.sin(2.3 * tt + 2)))
            t = t + V((a * 1.5 * math.sin(1.3 * tt + .5), 0, a * 1.5 * math.sin(1.7 * tt + 1.5)))
        e = look(p, t)
        if prev is not None: e.make_compatible(prev)
        prev = e
        ls.append(p); rots.append(e); lv.append(hermite(lens, f))
    bake_vec(cam, 'location', frames, ls); bake_vec(cam, 'rotation_euler', frames, rots)
    bake(cam.data, 'lens', frames, lv)

# ---------- finishing ----------
def comp_keys():
    nt = S.compositing_node_group
    add = [n for n in nt.nodes if n.bl_idname == 'ShaderNodeMix' and n.blend_type == 'ADD'][0]
    hazeB = [x for x in add.inputs if x.name == 'B' and x.type == 'RGBA'][0]
    mu = [n for n in nt.nodes if n.bl_idname == 'ShaderNodeMath' and n.operation == 'MULTIPLY' and abs(n.inputs[1].default_value - .2) < 1e-6][0]
    ksock(hazeB, [(CHIMES[0], (.16, .085, .035, 1)), (CHIMES[11] + 10, (.012, .02, .045, 1)), (BURST, (.012, .02, .045, 1)), (BURST + 30, (.04, .055, .09, 1))])
    ksock(mu.inputs[1], [(CHIMES[11], .2), (BURST, .2), (BURST + 20, .45), (CHASE, .45), (WHITE, .8)])
    go = [n for n in nt.nodes if n.bl_idname == 'NodeGroupOutput'][0]
    src = go.inputs[0].links[0].from_socket
    wm = nt.nodes.new('ShaderNodeMix'); wm.data_type = 'RGBA'; wm.blend_type = 'MIX'
    fa = [x for x in wm.inputs if x.name == 'Factor' and x.type == 'VALUE'][0]
    a_ = [x for x in wm.inputs if x.name == 'A' and x.type == 'RGBA'][0]; b_ = [x for x in wm.inputs if x.name == 'B' and x.type == 'RGBA'][0]
    b_.default_value = (.92, .95, 1.0, 1)
    nt.links.new(src, a_); nt.links.new([x for x in wm.outputs if x.type == 'RGBA'][0], go.inputs[0])
    ksock(fa, [(WHITE - 28, 0.0), (WHITE - 8, .35), (WHITE, 1.0)], 'BEZIER')
    # the burst's flash: a cold white-blue lift over the picture, quick in, easing out
    fm = nt.nodes.new('ShaderNodeMix'); fm.data_type = 'RGBA'; fm.blend_type = 'SCREEN'
    ff = [x for x in fm.inputs if x.name == 'Factor' and x.type == 'VALUE'][0]
    fa_ = [x for x in fm.inputs if x.name == 'A' and x.type == 'RGBA'][0]; fb_ = [x for x in fm.inputs if x.name == 'B' and x.type == 'RGBA'][0]
    fb_.default_value = (.62, .74, 1.0, 1)
    nt.links.new(src, fa_); nt.links.new([x for x in fm.outputs if x.type == 'RGBA'][0], a_)
    ksock(ff, [(BURST - 1, 0.0), (BURST + 1, .08), (BURST + 3, .13)])
    ksock(ff, [(BURST + 8, .05), (BURST + 18, .01), (BURST + 30, 0.0)], 'BEZIER')

def ball_json():
    return {'size': [1600, 900], 'fps': 30, 'chimes': CHIMES, 'lightsOut': CHIMES[-1] + 6, 'burst': BURST, 'split': SPLIT,
            'whiteout': WHITE, 'bpm': 76, 'beatFrame': 1, 'clockTwelve': CLICK, 'flamesTorn': WRENCH, 'flamesOut': 906}

def run():
    cam, hinges = H.build()
    if BALL:
        for h in hinges: h.rotation_euler = (0, 0, math.radians(97 if h.location.x < 0 else -97))
    else:
        H.doors_animation(cam, hinges)
    build_instruments(); animate_instruments(); music_motes(); light_ribbons()
    for sk in MUSIC_SOCKS:
        ksock(sk, [(OFF - 200, 1.0), (CHIMES[5], 1.0), (CHIMES[11], 0.0)] if BALL else [(1, 1.0)])
    key = rect_light('Instrument key', (0, 15.6, 6.6), (56, 0, 0), 5.0, 2.5, 280, (1, .72, .45))
    if BALL: kprop(key.data, 'energy', [(CHIMES[5], 280.0), (CHIMES[11], 0.0)])
    pivot, hour, minute = build_clock(); animate_clock(hour, minute)
    lpiv, lflame, llight = lantern_parts()
    leaves, head = casements()
    banner_flutter()
    if BALL:
        chime_rings(); lights_out()
        F = list(range(BURST - 1, END + 1))
        bake(lpiv, 'rotation_euler', F, [lantern_angles(f)[0] for f in F], 0)
        bake(lpiv, 'rotation_euler', F, [lantern_angles(f)[1] for f in F], 1)
        kprop(lflame, 'scale', [(SPLIT, (LANTERN_CARD,) * 3), (SPLIT + 6, (LANTERN_CARD * 1.45,) * 3), (SPLIT + 12, (0, 0, 0))])
        kprop(llight.data, 'energy', [(SPLIT, 160.0), (SPLIT + 12, 0.0)])
        animate_casements(leaves, head)
        storm()
        frames, paths, center = build_flames()
        camera_path(cam, center)
    H.post()
    if BALL: comp_keys()
    if A.get('exposure'): S.view_settings.exposure = float(A['exposure'])
    name = 'ball' if BALL else 'doors-ball'
    if A.get('save') and BALL:
        with open(os.path.join(HERE, '..', 'media', 'ball.json'), 'w') as f: json.dump(ball_json(), f)
        print('JSON', ball_json())
    S.frame_start, S.frame_end = 1, END if BALL else 100
    S.render.resolution_x, S.render.resolution_y = 1600, 900
    S.render.resolution_percentage = 100
    if A.get('save'):
        path = os.path.join(HERE, 'out', name + '.blend')
        bpy.ops.file.pack_all()
        bpy.ops.wm.save_as_mainfile(filepath=path, compress=True)
        print('SAVED', path)
    if A.get('frames'):
        import time
        use_gpu()
        S.render.resolution_percentage = int(A.get('pct', 50))
        if A.get('samples'): S.cycles.samples = int(A['samples'])
        for fr in [int(x) for x in str(A['frames']).split(',')]:
            S.frame_set(fr); S.render.filepath = f"{A.get('out', '/tmp/ball_')}{fr:04d}.png"
            t0 = time.time(); bpy.ops.render.render(write_still=True)
            print('FRAME', fr, round(time.time() - t0, 1), flush=True)

run()
