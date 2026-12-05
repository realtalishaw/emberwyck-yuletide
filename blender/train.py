"""The Emberwyck night train: a new student's ride to the castle, on a snowy winter night.

    blender -b --factory-startup -P blender/train.py -- --save            (writes out/train.blend and media/train.json)
    blender -b --factory-startup -P blender/train.py -- --preview p.png --frame 80 [--pct 50 --samples 48]

1600x900, 30 fps, opaque (the sky is part of the film), frames 1-270 (9 s). It plays full screen after the wand
shop; the game cross-fades from the last frame into its 3D view of the castle across the loch.

One continuous camera move:
  frames   1-35   low and close beside the line in a snowy pine forest; the engine's headlamp comes at us
  frames  35-60   the engine thunders past (the camera shakes, snow is thrown up, steam lit by its lamps)
  frames  60-120  the carriages rush by, warm amber windows; the camera starts to rise and swing after them
  frames 120-200  up over the trees: the line curves away along the shore of a frozen loch, aurora overhead
  frames 200-270  a calm, wide, dark-blue view: the train's lights small along the shore, mountains beyond

An original design (no other film's train is copied): a midnight-blue enamelled engine lined in gold, brass bands
and dome, a tall black chimney with a flared brass crown whose steam glows faintly gold and sheds sparkling motes,
a star on the smokebox door, a V-shaped snow plough, lanterns along every carriage, and the rails glow gold
for a moment as the wheels pass. No stone viaduct.

Built for a GPU render on Modal (render_modal.py): Cycles, 64 samples with adaptive sampling and denoising
(on this Mac's M1 Pro, about 60-80 s a frame at full size; an L4 is roughly five times quicker).
The only volumes are the steam puffs near the chimney; the distance haze is done in the surface shaders.
Everything is made in code (no downloaded textures or models).
"""
import os, sys, random, json
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from lib import *
from mathutils import noise, kdtree

R = random.Random(23)
A = args()
bpy.context.preferences.edit.keyframe_new_handle_type = 'AUTO_CLAMPED'
s = reset()
s.render.film_transparent = False
c = s.cycles
c.samples = 64                       # with adaptive sampling and the denoiser; see the time estimate below
c.adaptive_threshold = .035
c.max_bounces = 6
c.diffuse_bounces = 3
c.glossy_bounces = 3
c.transmission_bounces = 4
c.volume_bounces = 0                 # steam lit directly is enough, and much cheaper
c.transparent_max_bounces = 6
c.sample_clamp_indirect = 4.0
c.volume_step_rate = 2.0
c.volume_max_steps = 96
s.render.motion_blur_shutter = .5
FRAMES = (1, 270)

# ---------- small maths ----------
def sstep(a, b, x):
    t = max(0.0, min(1.0, (x - a) / (b - a)))
    return t * t * (3 - 2 * t)

def fbm(x, y, z=0.0, octaves=4):
    return noise.fractal((x, y, z), 1.0, 2.0, octaves)

# ---------- node helpers (as in storefront.py) ----------
def N(m, kind, **inputs):
    n = m.node_tree.nodes.new(kind)
    for k, v in inputs.items():
        if k.startswith('_'): setattr(n, k[1:], v)
        else: n.inputs[k].default_value = v
    return n

def L(m, a, b): m.node_tree.links.new(a, b)

def M(m, op, a=None, b=None, clamp=False):
    n = m.node_tree.nodes.new('ShaderNodeMath'); n.operation = op; n.use_clamp = clamp
    for i, v in enumerate((a, b)):
        if v is None: continue
        if isinstance(v, (int, float)): n.inputs[i].default_value = v
        else: L(m, v, n.inputs[i])
    return n.outputs[0]

def mixc(m, fac, a, b):
    n = m.node_tree.nodes.new('ShaderNodeMix'); n.data_type = 'RGBA'
    fa = [x for x in n.inputs if x.name == 'Factor' and x.type == 'VALUE'][0]
    A_ = [x for x in n.inputs if x.name == 'A' and x.type == 'RGBA'][0]
    B_ = [x for x in n.inputs if x.name == 'B' and x.type == 'RGBA'][0]
    if isinstance(fac, (int, float)): fa.default_value = fac
    else: L(m, fac, fa)
    for sock, v in ((A_, a), (B_, b)):
        if isinstance(v, tuple): sock.default_value = (*v, 1) if len(v) == 3 else v
        else: L(m, v, sock)
    return [x for x in n.outputs if x.type == 'RGBA'][0]

def map_r(m, v, f0, f1, t0, t1, smooth=False):
    n = m.node_tree.nodes.new('ShaderNodeMapRange'); L(m, v, n.inputs['Value'])
    if smooth: n.interpolation_type = 'SMOOTHSTEP'
    n.inputs['From Min'].default_value = f0; n.inputs['From Max'].default_value = f1
    n.inputs['To Min'].default_value = t0; n.inputs['To Max'].default_value = t1
    return n.outputs['Result']

def P(m): return m.node_tree.nodes['Principled BSDF']

def coords(m, kind='Object', obj=None):
    n = N(m, 'ShaderNodeTexCoord')
    if obj: n.object = obj
    return n.outputs[kind]

def xyz(m, v):
    n = N(m, 'ShaderNodeSeparateXYZ'); L(m, v, n.inputs[0])
    return n.outputs['X'], n.outputs['Y'], n.outputs['Z']

def bump_from(m, height, strength=.3, dist=.01):
    b = N(m, 'ShaderNodeBump'); b.inputs['Strength'].default_value = strength; b.inputs['Distance'].default_value = dist
    L(m, height, b.inputs['Height']); L(m, b.outputs['Normal'], P(m).inputs['Normal'])

def emit(name, col, strength):
    m = bpy.data.materials.new(name)
    nt = m.node_tree; nt.nodes.clear()
    e = nt.nodes.new('ShaderNodeEmission'); e.inputs['Color'].default_value = (*col, 1); e.inputs['Strength'].default_value = strength
    o = nt.nodes.new('ShaderNodeOutputMaterial'); nt.links.new(e.outputs[0], o.inputs[0])
    return m

# ---------- the line: one long curve, sampled every half metre ----------
# s is distance along the line. s = S_ORG is the spot beside the camera at the start (y = 0). The line runs
# north (+y) straight through the forest, then bends gently left to follow the west shore of the loch.
STEP, S_LEN, S_ORG = .5, 1700.0, 700.0

def _curv(s_):
    p = s_ - S_ORG
    return (sstep(40, 130, p) - sstep(310, 400, p)) / 380 + sstep(560, 660, p) / 1100

TRK = []
_x, _y, _th = 0.0, -S_ORG, 0.0
for _i in range(int(S_LEN / STEP) + 2):
    TRK.append((_x, _y, _th))
    _th2 = _th + _curv(_i * STEP + STEP / 2) * STEP
    _tm = (_th + _th2) / 2
    _x -= math.sin(_tm) * STEP; _y += math.cos(_tm) * STEP; _th = _th2

def track(s_):
    """Position (on the rail tops, z = 0) and heading (radians, 0 = north, positive = turned left) at s."""
    f = max(0.0, min(s_ / STEP, len(TRK) - 1.001)); i = int(f); t = f - i
    a, b = TRK[i], TRK[i + 1]
    return Vector((a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, 0.0)), a[2] + (b[2] - a[2]) * t

def right_of(th): return Vector((math.cos(th), math.sin(th), 0))
def ahead_of(th): return Vector((-math.sin(th), math.cos(th), 0))

KD = kdtree.KDTree(len(TRK) // 4 + 1)
for _i in range(0, len(TRK), 4): KD.insert((TRK[_i][0], TRK[_i][1], 0), _i)
KD.balance()

def near_line(x, y):
    """(s, signed distance to the right of the line) for a point on the ground."""
    _, i, _ = KD.find((x, y, 0))
    tx, ty, th = TRK[i]
    return i * STEP, (x - tx) * math.cos(th) + (y - ty) * math.sin(th)

# ---------- the loch: frozen, east of the line, a big oval reaching north ----------
LC, LR = (420.0, 900.0), (780.0, 950.0)
ICE_Z = -1.0

def into_loch(x, y, s_, d):
    """Roughly how many metres inside the loch a point is (negative: on land), and the oval's measure E."""
    E = ((x - LC[0]) / LR[0]) ** 2 + ((y - LC[1]) / LR[1]) ** 2
    shore = d - (13 + 4 * noise.noise((s_ * .02, 1.3, 0)))
    far = (1 - E) * 430 + 30 * noise.noise((x * .004, y * .004, 2.0))
    return min(shore, far), E

def ground_z(x, y):
    s_, d = near_line(x, y)
    m, E = into_loch(x, y, s_, d)
    ad = abs(d)
    z = 1.2 * sstep(4, 40, ad) * (1 + 1.3 * fbm(x * .03, y * .03))          # hummocks beside the line
    z += sstep(30, 450, ad) * (22 + 26 * fbm(x * .004, y * .004, 1))      # rolling forested hills
    z += sstep(1.05, 1.7, E) * sstep(40, 400, ad) * (50 + 70 * fbm(x * .002, y * .002, 3))   # higher ground round the loch
    z *= 1 - sstep(-160, -10, m)                                            # the land flattens to the shore
    z = -.5 + z
    return z + (-1.8 - z) * sstep(-10, 6, m), m, E, d

# ---------- the train: where each carriage is, frame by frame ----------
CARS = [('Engine', 12.6), ('Tender', 7.0)] + [(f'Coach {i + 1}', 14.6) for i in range(4)]
GAP = .7
OFF = []
for _i, (_n, _l) in enumerate(CARS):
    OFF.append(_l / 2 if _i == 0 else OFF[-1] + CARS[_i - 1][1] / 2 + GAP + _l / 2)
V0, V1 = .85, 1.35                    # metres a frame: 92 km/h past the camera, quickening as it leaves
ACC = (V1 - V0) / (FRAMES[1] - 1)
CAM0 = Vector((3.9, 6.0, .85))        # the camera at frame 1, beside the line
S_FRONT0 = S_ORG + CAM0.y - 31        # the front of the engine is 31 m from the camera at frame 1

def s_front(f):
    t = f - 1
    return S_FRONT0 + V0 * t + .5 * ACC * t * t

def car_pose(i, f):
    """A carriage sits on the line between its two bogies, so it turns as the curve does."""
    sc = s_front(f) - OFF[i]; h = CARS[i][1] * .34
    a, _ = track(sc + h); b, _ = track(sc - h)
    d = a - b
    return (a + b) / 2, math.atan2(-d.x, d.y)

def car_world(i, f, local):
    p, th = car_pose(i, f)
    return p + Matrix.Rotation(th, 3, 'Z') @ Vector(local)

# ---------- writing many keys at once ----------
def keys(idb, path, frames, rows, interp='LINEAR'):
    """Key a property at many frames (much faster than keyframe_insert in a loop). rows: one tuple per frame."""
    ad = idb.animation_data or idb.animation_data_create()
    if ad.action is None: ad.action = bpy.data.actions.new(idb.name + ' motion')
    for k in range(len(rows[0])):
        fc = ad.action.fcurve_ensure_for_datablock(idb, path, index=k)
        fc.keyframe_points.add(len(frames))
        fc.keyframe_points.foreach_set('co', [c_ for f, r in zip(frames, rows) for c_ in (f, r[k])])
        for kp in fc.keyframe_points: kp.interpolation = interp
        fc.update()

# ---------- a mesh builder: a whole carriage in a few objects ----------
class MB:
    """Collects boxes, cylinders and spheres (each with its own material) into one mesh."""
    def __init__(self): self.v, self.f, self.sm, self.mi, self.mats = [], [], [], [], []

    def add(self, verts, faces, m, smooth=False, mtx=None):
        if m not in self.mats: self.mats.append(m)
        b = len(self.v)
        self.v += [tuple(mtx @ Vector(p)) for p in verts] if mtx is not None else [tuple(p) for p in verts]
        self.f += [tuple(b + i for i in f) for f in faces]
        self.sm += [smooth] * len(faces); self.mi += [self.mats.index(m)] * len(faces)

    def box(self, x0, x1, y0, y1, z0, z1, m, mtx=None):
        self.add([(x0, y0, z0), (x1, y0, z0), (x1, y1, z0), (x0, y1, z0), (x0, y0, z1), (x1, y0, z1), (x1, y1, z1), (x0, y1, z1)],
                 [(0, 3, 2, 1), (4, 5, 6, 7), (0, 1, 5, 4), (1, 2, 6, 5), (2, 3, 7, 6), (3, 0, 4, 7)], m, False, mtx)

    def cyl(self, c, axis, r, h, m, n=24, r2=None, ri=None, smooth=True, mtx=None, caps=True):
        """A cylinder (a cone if r2, a tube if ri) centred on c, lying along axis 'x', 'y' or 'z'."""
        r2 = r if r2 is None else r2
        perm = {'z': lambda u, v, w: (u, v, w), 'x': lambda u, v, w: (w, u, v), 'y': lambda u, v, w: (v, w, u)}[axis]
        cx, cy, cz = c
        def P_(u, v, w):
            a, b, cc = perm(u, v, w); return (cx + a, cy + b, cz + cc)
        ring = lambda rad, w: [P_(rad * math.cos(2 * math.pi * i / n), rad * math.sin(2 * math.pi * i / n), w) for i in range(n)]
        self.add(ring(r, -h / 2) + ring(r2, h / 2), [(i, (i + 1) % n, n + (i + 1) % n, n + i) for i in range(n)], m, smooth, mtx)
        if ri is not None:
            self.add(ring(ri, -h / 2) + ring(ri, h / 2), [(n + i, n + (i + 1) % n, (i + 1) % n, i) for i in range(n)], m, smooth, mtx)
            if caps:
                self.add(ring(r, -h / 2) + ring(ri, -h / 2), [(n + i, n + (i + 1) % n, (i + 1) % n, i) for i in range(n)], m, False, mtx)
                self.add(ring(r2, h / 2) + ring(ri, h / 2), [(i, (i + 1) % n, n + (i + 1) % n, n + i) for i in range(n)], m, False, mtx)
        elif caps:
            self.add(ring(r, -h / 2), [tuple(range(n))[::-1]], m, False, mtx)
            self.add(ring(r2, h / 2), [tuple(range(n))], m, False, mtx)

    def sphere(self, c, r, m, seg=16, sz=1.0, mtx=None, top_only=False):
        rings = seg // 2
        r0 = rings // 2 if top_only else 0
        v = []
        for j in range(r0, rings + 1):
            a = math.pi * j / rings - math.pi / 2
            for i in range(seg):
                b = 2 * math.pi * i / seg
                v.append((c[0] + r * math.cos(a) * math.cos(b), c[1] + r * math.cos(a) * math.sin(b), c[2] + r * sz * math.sin(a)))
        f = [((j * seg) + i, (j * seg) + (i + 1) % seg, ((j + 1) * seg) + (i + 1) % seg, ((j + 1) * seg) + i) for j in range(rings - r0) for i in range(seg)]
        self.add(v, f, m, True, mtx)

    def prism_x(self, pts, x0, x1, m, smooth=False):
        """A flat shape drawn in y-z, given thickness from x0 to x1 (used for side panels, the plough)."""
        n = len(pts)
        v = [(x0, y, z) for y, z in pts] + [(x1, y, z) for y, z in pts]
        f = [tuple(range(n)), tuple(range(n, 2 * n))[::-1]] + [(i, n + i, n + (i + 1) % n, (i + 1) % n) for i in range(n)]
        self.add(v, f, m, smooth)

    def build(self, name, parent=None, bevel=0.0):
        me = bpy.data.meshes.new(name)
        me.from_pydata(self.v, [], self.f)
        for m in self.mats: me.materials.append(m)
        me.polygons.foreach_set('material_index', self.mi)
        me.polygons.foreach_set('use_smooth', self.sm)
        me.update()
        o = link(bpy.data.objects.new(name, me), parent)
        if bevel: modifier(o, 'BEVEL', width=bevel, segments=2, limit_method='ANGLE')
        return o

# ---------- materials ----------
def enamel():
    """Midnight-blue enamel under a hard clear coat: the lamps and the moon draw bright lines along it."""
    m = mat('Midnight enamel', (.006, .014, .055), .3, specular_ior_level=.5, coat=1.0, coat_roughness=.04)
    nz = N(m, 'ShaderNodeTexNoise', Scale=6.0, Detail=6.0); L(m, coords(m), nz.inputs['Vector'])
    L(m, mixc(m, M(m, 'MULTIPLY', nz.outputs['Fac'], .5), (.009, .02, .075), (.02, .042, .13)), P(m).inputs['Base Color'])
    return m

def brass():
    m = mat('Brass', (.95, .7, .36), .26, 1.0)
    nz = N(m, 'ShaderNodeTexNoise', Scale=30.0, Detail=6.0); L(m, coords(m), nz.inputs['Vector'])
    L(m, map_r(m, nz.outputs['Fac'], .3, .7, .16, .42), P(m).inputs['Roughness'])
    return m

def iron(name='Blackened iron', col=(.028, .028, .032), rough=.5):
    m = mat(name, col, rough, .7)
    nz = N(m, 'ShaderNodeTexNoise', Scale=25.0, Detail=8.0); L(m, coords(m), nz.inputs['Vector'])
    L(m, map_r(m, nz.outputs['Fac'], .3, .7, rough - .15, rough + .2), P(m).inputs['Roughness'])
    return m

def snow(name='Snow', sparkle=True):
    m = mat(name, (.82, .87, .97), .5, subsurface=.3, specular_ior_level=.55)
    P(m).inputs['Subsurface Radius'].default_value = (.5, .6, .9)
    try: P(m).inputs['Subsurface Scale'].default_value = .05
    except KeyError: pass
    co = coords(m)
    nz = N(m, 'ShaderNodeTexNoise', Scale=1.4, Detail=8.0); L(m, co, nz.inputs['Vector'])
    if sparkle:                                                     # the glitter of crystals
        vo = N(m, 'ShaderNodeTexVoronoi', Scale=420.0); L(m, co, vo.inputs['Vector'])
        L(m, M(m, 'SUBTRACT', .55, M(m, 'MULTIPLY', M(m, 'LESS_THAN', vo.outputs['Distance'], .045), .5)), P(m).inputs['Roughness'])
    bump_from(m, nz.outputs['Fac'], .35, .06)
    return m

def ground_snow():
    """The snowfield: wind-rippled snow, darker under the forest and where it is thin on the steep."""
    m = mat('Ground snow', (.8, .85, .95), .55, specular_ior_level=.5)
    co = coords(m)
    ripple = N(m, 'ShaderNodeTexWave', Scale=.35, Distortion=6.0, Detail=3.0); L(m, co, ripple.inputs['Vector'])
    nz = N(m, 'ShaderNodeTexNoise', Scale=.08, Detail=6.0); L(m, co, nz.inputs['Vector'])
    fine = N(m, 'ShaderNodeTexNoise', Scale=2.5, Detail=6.0); L(m, co, fine.inputs['Vector'])
    forest = N(m, 'ShaderNodeAttribute', _attribute_name='forest', _attribute_type='GEOMETRY')
    geo = N(m, 'ShaderNodeNewGeometry')
    _, _, nzz = xyz(m, geo.outputs['Normal'])
    steep = map_r(m, nzz, .72, .9, 1, 0, True)
    col = mixc(m, M(m, 'MULTIPLY', nz.outputs['Fac'], .5), (.72, .78, .9), (.86, .9, .98))
    col = mixc(m, M(m, 'MULTIPLY', forest.outputs['Fac'], .82), col, (.02, .045, .03))
    col = mixc(m, M(m, 'MULTIPLY', steep, .85), col, (.05, .05, .06))
    L(m, col, P(m).inputs['Base Color'])
    h = M(m, 'ADD', M(m, 'MULTIPLY', ripple.outputs['Fac'], .5), fine.outputs['Fac'])
    bump_from(m, h, .3, .08)
    return m

def ice():
    """The frozen loch: black glassy ice in wind-swept patches (it mirrors the aurora), snow drifts, white cracks,
    and a white margin of snow along the shore."""
    m = mat('Loch ice', (.012, .025, .045), .05, specular_ior_level=.6, ior=1.31)
    co = coords(m)
    mp = N(m, 'ShaderNodeMapping'); mp.inputs['Scale'].default_value = (1.0, 4.0, 1.0)   # drifts stretched by the wind
    mp.inputs['Rotation'].default_value = (0, 0, math.radians(30))
    L(m, co, mp.inputs['Vector'])
    drift = N(m, 'ShaderNodeTexNoise', Scale=.012, Detail=8.0, Roughness=.6); L(m, mp.outputs['Vector'], drift.inputs['Vector'])
    shore = N(m, 'ShaderNodeAttribute', _attribute_name='shore', _attribute_type='GEOMETRY')
    margin = map_r(m, M(m, 'ADD', shore.outputs['Fac'], M(m, 'MULTIPLY', drift.outputs['Fac'], 30)), 20, 34, 1, 0, True)
    snowy = M(m, 'MAXIMUM', map_r(m, drift.outputs['Fac'], .5, .62, 0, 1, True), margin)
    crack = N(m, 'ShaderNodeTexVoronoi', Scale=.025, _feature='DISTANCE_TO_EDGE'); L(m, co, crack.inputs['Vector'])
    c2 = N(m, 'ShaderNodeTexVoronoi', Scale=.11, _feature='DISTANCE_TO_EDGE'); L(m, co, c2.inputs['Vector'])
    cracks = M(m, 'MAXIMUM', M(m, 'LESS_THAN', crack.outputs['Distance'], .012), M(m, 'MULTIPLY', M(m, 'LESS_THAN', c2.outputs['Distance'], .02), .5))
    col = mixc(m, M(m, 'MULTIPLY', cracks, .35), (.012, .025, .045), (.3, .4, .5))
    col = mixc(m, snowy, col, (.75, .8, .92))
    L(m, col, P(m).inputs['Base Color'])
    clear = N(m, 'ShaderNodeTexNoise', Scale=.02, Detail=4.0); L(m, co, clear.inputs['Vector'])
    rough = M(m, 'ADD', map_r(m, clear.outputs['Fac'], .4, .6, .02, .14), M(m, 'MULTIPLY', snowy, .55))
    L(m, rough, P(m).inputs['Roughness'])
    return m

def needles():
    """Pine needles with snow lying on the tops of the boughs (where the tree mesh says, in its 'snow' attribute)."""
    m = mat('Pine needles', (.01, .035, .02), .8, specular_ior_level=.3)
    co = coords(m)
    nz = N(m, 'ShaderNodeTexNoise', Scale=3.0, Detail=10.0, Roughness=.7); L(m, co, nz.inputs['Vector'])
    sn = N(m, 'ShaderNodeAttribute', _attribute_name='snow', _attribute_type='GEOMETRY')
    clumps = N(m, 'ShaderNodeTexNoise', Scale=1.6, Detail=4.0); L(m, co, clumps.inputs['Vector'])
    snowy = map_r(m, M(m, 'ADD', sn.outputs['Fac'], M(m, 'MULTIPLY', M(m, 'SUBTRACT', clumps.outputs['Fac'], .5), .9)), .45, .62, 0, 1, True)
    green = mixc(m, nz.outputs['Fac'], (.004, .016, .01), (.02, .06, .03))
    L(m, mixc(m, snowy, green, (.8, .85, .95)), P(m).inputs['Base Color'])
    L(m, map_r(m, snowy, 0, 1, .85, .55), P(m).inputs['Roughness'])
    bump_from(m, nz.outputs['Fac'], .9, .05)
    return m

def mountain_rock():
    m = mat('Mountains', (.8, .85, .95), .6)
    geo = N(m, 'ShaderNodeNewGeometry')
    _, _, nzz = xyz(m, geo.outputs['Normal'])
    nz = N(m, 'ShaderNodeTexNoise', Scale=.004, Detail=10.0, Roughness=.65); L(m, coords(m), nz.inputs['Vector'])
    rock = map_r(m, M(m, 'ADD', nzz, M(m, 'MULTIPLY', M(m, 'SUBTRACT', nz.outputs['Fac'], .5), .5)), .5, .7, 1, 0, True)
    L(m, mixc(m, rock, (.78, .84, .95), (.035, .04, .05)), P(m).inputs['Base Color'])
    bump_from(m, nz.outputs['Fac'], .4, 30.0)
    return m

def window_glow(name='Carriage windows'):
    """Warm amber carriage windows, eight a side, 1.55 m apart: drawn-back red curtains at the sides, the
    lamplight brighter at the top, and in about half of them the dark shape of a passenger."""
    m = mat(name, (.02, .015, .01), .06, specular_ior_level=.5)
    co = coords(m)
    x, y, z = xyz(m, co)
    u = M(m, 'ADD', M(m, 'DIVIDE', y, 1.55), 4.0)
    cell = M(m, 'FLOOR', u)
    lx = M(m, 'DIVIDE', M(m, 'SUBTRACT', M(m, 'FRACT', u), .5), .34)            # -1..1 across the pane
    side = M(m, 'SIGN', x)
    oi = N(m, 'ShaderNodeObjectInfo')
    cv = N(m, 'ShaderNodeCombineXYZ'); L(m, cell, cv.inputs[0]); L(m, side, cv.inputs[1]); L(m, M(m, 'MULTIPLY', oi.outputs['Random'], 50), cv.inputs[2])
    wn = N(m, 'ShaderNodeTexWhiteNoise', _noise_dimensions='3D'); L(m, cv.outputs[0], wn.inputs['Vector'])
    r1, r2, r3 = xyz(m, wn.outputs['Color'])
    lz = map_r(m, z, 2.05, 3.0, 0, 1)
    # a passenger: a head and shoulders, placed at random across the pane
    hx = M(m, 'MULTIPLY', M(m, 'SUBTRACT', r2, .5), 1.1)
    dx = M(m, 'MULTIPLY', M(m, 'SUBTRACT', lx, hx), .53)                        # metres
    head = M(m, 'LESS_THAN', M(m, 'ADD', M(m, 'POWER', dx, 2), M(m, 'POWER', M(m, 'SUBTRACT', z, 2.6), 2)), .011)
    sh = M(m, 'ADD', M(m, 'POWER', M(m, 'DIVIDE', dx, .27), 2), M(m, 'POWER', M(m, 'DIVIDE', M(m, 'SUBTRACT', z, 2.2), .3), 2))
    person = M(m, 'MULTIPLY', M(m, 'MAXIMUM', head, M(m, 'LESS_THAN', sh, 1.0)), M(m, 'GREATER_THAN', r1, .45))
    curtain = map_r(m, M(m, 'ABSOLUTE', lx), .68, .8, 0, 1, True)
    folds = N(m, 'ShaderNodeTexWave', Scale=14.0, Distortion=1.0, _bands_direction='Y'); L(m, co, folds.inputs['Vector'])
    warm = mixc(m, lz, (1.0, .3, .06), (1.0, .5, .16))
    warm = mixc(m, curtain, warm, (.7, .1, .04))
    L(m, warm, P(m).inputs['Emission Color'])
    k = M(m, 'MULTIPLY', M(m, 'ADD', 1.0, M(m, 'MULTIPLY', lz, 1.3)), M(m, 'ADD', .7, M(m, 'MULTIPLY', r3, .6)))
    k = M(m, 'MULTIPLY', k, M(m, 'SUBTRACT', 1, M(m, 'MULTIPLY', person, .88)))
    k = M(m, 'MULTIPLY', k, M(m, 'SUBTRACT', 1, M(m, 'MULTIPLY', curtain, M(m, 'ADD', .45, M(m, 'MULTIPLY', folds.outputs['Fac'], .3)))))
    L(m, k, P(m).inputs['Emission Strength'])
    return m

def rail_steel(glow_obj):
    """Rails: polished on top, rusty-dark on the sides, and glowing gold where the train is (the glow follows an
    empty that rides along under the train)."""
    m = mat('Rail', (.12, .1, .09), .55, .8)
    geo = N(m, 'ShaderNodeNewGeometry')
    _, _, nzz = xyz(m, geo.outputs['Normal'])
    top = M(m, 'GREATER_THAN', nzz, .8)
    L(m, mixc(m, top, (.07, .05, .04), (.6, .6, .62)), P(m).inputs['Base Color'])
    L(m, map_r(m, top, 0, 1, .6, .18), P(m).inputs['Roughness'])
    gx, gy, gz = xyz(m, coords(m, 'Object', glow_obj))
    # strongest under the train (local y from -40 to +36), lingering behind it, a little ahead
    ahead = map_r(m, gy, 36, 46, 1, 0, True)
    behind = map_r(m, gy, -80, -38, 0, 1, True)
    g = M(m, 'MULTIPLY', ahead, behind)
    g = M(m, 'MULTIPLY', g, map_r(m, M(m, 'ABSOLUTE', gx), 3, 8, 1, 0))
    P(m).inputs['Emission Color'].default_value = (1.0, .42, .1, 1)
    L(m, M(m, 'MULTIPLY', g, .45), P(m).inputs['Emission Strength'])
    return m

def cab_glass():
    """The cab's side windows, lit from inside by the open firebox: brightest low down, flickering."""
    m = mat('Cab firelight', (.02, .01, .005), .08)
    _, _, z = xyz(m, coords(m))
    fl = N(m, 'ShaderNodeValue'); fl.name = 'Flicker'; fl.outputs[0].default_value = 1.0
    P(m).inputs['Emission Color'].default_value = (1.0, .34, .07, 1)
    L(m, M(m, 'MULTIPLY', map_r(m, z, 2.6, 3.5, 2.2, .25, True), fl.outputs[0]), P(m).inputs['Emission Strength'])
    return m

HAZE = (.016, .03, .065)
def add_haze(m, near=40.0):
    """Distance haze in the shader (cheaper than a volume over the whole frame): the further away, the more a
    surface fades towards the night-blue of the air near the horizon."""
    nt = m.node_tree
    out = next((n for n in nt.nodes if n.type == 'OUTPUT_MATERIAL'), None)
    if out is None or not out.inputs['Surface'].is_linked: return
    src = out.inputs['Surface'].links[0].from_socket
    cd = N(m, 'ShaderNodeCameraData')
    d = M(m, 'MAXIMUM', M(m, 'SUBTRACT', cd.outputs['View Distance'], near), 0)
    f1 = M(m, 'SUBTRACT', 1, M(m, 'EXPONENT', M(m, 'DIVIDE', d, -3200)))
    f2 = M(m, 'SUBTRACT', 1, M(m, 'EXPONENT', M(m, 'DIVIDE', d, -420)))
    fac = M(m, 'ADD', M(m, 'MULTIPLY', f1, .6), M(m, 'MULTIPLY', f2, .22))
    e = N(m, 'ShaderNodeEmission'); e.inputs['Color'].default_value = (*HAZE, 1); e.inputs['Strength'].default_value = 1.0
    mx = N(m, 'ShaderNodeMixShader')
    L(m, fac, mx.inputs[0]); L(m, src, mx.inputs[1]); L(m, e.outputs[0], mx.inputs[2])
    L(m, mx.outputs[0], out.inputs['Surface'])

MAT = dict(enamel=enamel(), gold=mat('Gold lining', (1.0, .74, .34), .2, 1.0), brass=brass(), iron=iron(),
           steel=mat('Polished steel', (.6, .6, .63), .22, 1.0), coal=iron('Coal', (.015, .015, .016), .45),
           bellows=mat('Bellows', (.015, .015, .02), .85), snow=snow(), wood=mat('Sleeper wood', (.05, .032, .02), .85),
           window=window_glow(), lens=emit('Headlamp lens', (1.0, .9, .72), 60.0),
           flame=emit('Lantern flame', (1.0, .66, .3), 28.0), crown=emit('Chimney glow', (1.0, .62, .22), 6.0),
           red=emit('Tail lamp', (1.0, .1, .04), 30.0), floor=mat('Cab floor', (.05, .03, .02), .8))
MAT['cab'] = cab_glass()

# ---------- the engine ----------
def lantern(mb, x, y, z, s_=1.0, lamp=None):
    """A small brass lantern with a warm flame (the point light is added by the caller)."""
    mb.cyl((x, y, z), 'z', .07 * s_, .18 * s_, MAT['flame'], 12)
    for dx, dy in ((-1, -1), (1, -1), (1, 1), (-1, 1)):
        mb.box(x + dx * .075 * s_ - .012 * s_, x + dx * .075 * s_ + .012 * s_, y + dy * .075 * s_ - .012 * s_, y + dy * .075 * s_ + .012 * s_,
               z - .1 * s_, z + .1 * s_, MAT['brass'])
    mb.cyl((x, y, z - .12 * s_), 'z', .11 * s_, .05 * s_, MAT['brass'], 16)
    mb.cyl((x, y, z + .15 * s_), 'z', .11 * s_, .1 * s_, MAT['brass'], 16, r2=.02 * s_)
    mb.cyl((x, y, z + .22 * s_), 'z', .025 * s_, .06 * s_, MAT['brass'], 8)

def point_light(name, loc, energy, color, radius=.05, parent=None):
    l = bpy.data.lights.new(name, 'POINT'); l.energy = energy; l.color = color; l.shadow_soft_size = radius
    o = bpy.data.objects.new(name, l); link(o, parent); o.location = loc
    o.visible_camera = o.visible_transmission = False
    return o

def star_points(r_out, r_in, n=8, rot=0.0):
    return [((r_out if i % 2 == 0 else r_in) * math.cos(rot + math.pi * i / n), (r_out if i % 2 == 0 else r_in) * math.sin(rot + math.pi * i / n)) for i in range(2 * n)]

def axle(name, parent, y, r, gauge=.75, spokes=0, crank=0.0, phase=0.0, width=.14):
    """A pair of wheels on an axle, as its own object so it can turn. spokes=0 makes a plain disc wheel."""
    mb = MB()
    for sx in (-1, 1):
        x = sx * gauge
        mb.cyl((x, 0, 0), 'x', r, width, MAT['steel'], 40, ri=r - .07)                     # the tyre
        mb.cyl((x + sx * .005, 0, 0), 'x', r - .07, .1, MAT['gold'], 40, ri=r - .1)          # a gold rim line
        if spokes:
            mb.cyl((x, 0, 0), 'x', r - .09, .06, MAT['enamel'], 40, ri=r - .16)
            for k in range(spokes):
                a = 2 * math.pi * k / spokes
                mtx = Matrix.Translation((x, 0, 0)) @ Matrix.Rotation(a, 4, 'X')
                mb.box(-.025, .025, -.035, .035, .12, r - .12, MAT['enamel'], mtx)
            # the counterweight opposite the crank
            pts = [((r - .14) * math.cos(a_), (r - .14) * math.sin(a_)) for a_ in [math.pi * (1.25 + .5 * i / 10) + phase * sx for i in range(11)]]
            pts += [(.45 * r * math.cos(a_), .45 * r * math.sin(a_)) for a_ in [math.pi * (1.75 - .5 * i / 10) + phase * sx for i in range(11)]]
            mb.prism_x([(p[0], p[1]) for p in pts], x - .03, x + .03, MAT['enamel'])
        else:
            mb.cyl((x, 0, 0), 'x', r - .08, .05, MAT['iron'], 32)
        mb.cyl((x + sx * .03, 0, 0), 'x', .14 if spokes else .1, .12, MAT['brass'], 20)        # the hub
        if crank:
            a = phase * (1 if sx > 0 else 0) + (math.pi / 2 if sx < 0 else 0)
            mb.cyl((x + sx * .13, crank * math.sin(a), crank * math.cos(a)), 'x', .055, .14, MAT['brass'], 12)
    mb.cyl((0, 0, 0), 'x', .08, 2 * gauge, MAT['iron'], 12, caps=False)
    o = mb.build(name, parent)
    o.location = (0, y, r)
    return o

def engine():
    root = empty('Engine', (0, 0, 0))
    mb = MB()
    en, gd, br, ir = MAT['enamel'], MAT['gold'], MAT['brass'], MAT['iron']
    BZ, BR = 2.45, .9                                            # boiler centre height and radius
    # frames, running boards (with a gold edge) and the valance under them
    mb.box(-.58, .58, -5.9, 6.0, .5, 1.3, ir)
    for sx in (-1, 1):
        mb.box(sx * .6 if sx > 0 else -1.4, 1.4 if sx > 0 else -.6, -2.9, 5.95, 1.38, 1.46, en)
        mb.box(sx * 1.37 - .025, sx * 1.37 + .025, -2.9, 5.95, 1.14, 1.47, gd)
        mb.box(min(sx * 1.36, sx * 1.33), max(sx * 1.36, sx * 1.33), -2.9, 5.95, 1.16, 1.38, en)
    # buffer beam, buffers, coupling hook
    mb.box(-1.42, 1.42, 6.0, 6.25, .82, 1.46, en)
    mb.box(-1.36, 1.36, 6.25, 6.27, .88, .9, gd); mb.box(-1.36, 1.36, 6.25, 6.27, 1.38, 1.4, gd)
    for sx in (-1, 1):
        mb.cyl((sx * .95, 6.42, 1.12), 'y', .085, .34, ir, 16)
        mb.cyl((sx * .95, 6.62, 1.12), 'y', .2, .06, br, 24)
        mb.box(sx * 1.36 - .02, sx * 1.36 + .02, 6.25, 6.27, .88, 1.4, gd)
    mb.box(-.06, .06, 6.25, 6.55, 1.05, 1.15, ir)
    # the snow plough: a V of iron pointing down the line, edged in brass
    for sx in (-1, 1):
        pts = [(6.0, .85), (6.25, .85), (7.15, .12), (6.25, .12)]
        v = [(0, 7.15, .12), (sx * 1.35, 6.1, .12), (sx * 1.35, 6.05, .82), (0, 6.6, .82)]
        mb.add(v + [(p[0], p[1] - .06, p[2]) for p in v], [(0, 1, 2, 3)[::sx], (4, 5, 6, 7)[::-sx], (0, 4, 5, 1), (1, 5, 6, 2), (2, 6, 7, 3), (3, 7, 4, 0)], ir)
        mb.add([(0, 7.2, .1), (sx * 1.38, 6.12, .1), (sx * 1.38, 6.12, .16), (0, 7.2, .16)], [(0, 1, 2, 3)[::sx]], br)
    # cylinders either side, with brass ends
    for sx in (-1, 1):
        mb.cyl((sx * 1.05, 4.6, 1.0), 'y', .36, 1.3, en, 28)
        for yy in (3.95, 5.25): mb.cyl((sx * 1.05, yy, 1.0), 'y', .39, .07, br, 28)
        mb.box(sx * 1.05 - .03, sx * 1.05 + .03, -1.2, 3.95, .96, 1.04, MAT['steel'])      # the slide bar
    # smokebox, saddle, door with a brass ring and an eight-pointed star
    mb.box(-.62, .62, 4.35, 5.7, 1.46, 1.95, ir)
    mb.cyl((0, 5.2, BZ), 'y', .93, 1.6, ir, 40)
    mb.cyl((0, 6.04, BZ), 'y', .86, .1, ir, 40)
    mb.cyl((0, 6.1, BZ), 'y', .88, .05, br, 40, ri=.8)
    mb.cyl((0, 4.38, BZ), 'y', .96, .1, br, 40, ri=.88)
    sp = star_points(.36, .15, 8, math.pi / 2)
    mb.add([(x, 6.1, BZ + z) for x, z in sp] + [(x, 6.14, BZ + z) for x, z in sp],
           [tuple(range(16)), tuple(range(16, 32))[::-1]] + [(i, (i + 1) % 16, 16 + (i + 1) % 16, 16 + i) for i in range(16)], br)
    mb.cyl((0, 6.15, BZ), 'y', .08, .06, br, 16)
    # boiler in blue enamel, brass bands, a gold pinstripe either side of each
    mb.cyl((0, 1.2, BZ), 'y', BR, 6.4, en, 48, caps=False)
    for yy in (-1.7, .2, 2.1, 3.95):
        mb.cyl((0, yy, BZ), 'y', BR + .025, .09, br, 48, ri=BR - .02)
        for dy in (-.11, .11): mb.cyl((0, yy + dy, BZ), 'y', BR + .006, .02, gd, 48, ri=BR - .02)
    # firebox, rounded on top to meet the boiler
    mb.box(-.98, .98, -3.05, -1.95, 1.46, BZ, en)
    mb.cyl((0, -2.5, BZ), 'y', .98, 1.1, en, 48)
    # the tall chimney: a flared base, a black stack, a brass crown whose throat glows gold
    mb.cyl((0, 5.25, 3.3), 'z', .48, .5, ir, 32, r2=.28)
    mb.cyl((0, 5.25, 4.2), 'z', .27, 1.4, ir, 32, r2=.29)
    mb.cyl((0, 5.25, 3.75), 'z', .3, .07, br, 32)
    mb.cyl((0, 5.25, 5.12), 'z', .29, .45, br, 32, r2=.5)
    mb.cyl((0, 5.25, 5.37), 'z', .52, .06, gd, 32, ri=.44)
    mb.cyl((0, 5.25, 5.3), 'z', .44, .02, MAT['crown'], 32)
    # steam dome, safety valves, whistle, sand box
    mb.cyl((0, 2.2, 3.35), 'z', .46, .35, br, 32)
    mb.sphere((0, 2.2, 3.52), .46, br, 32, .7, top_only=True)
    mb.cyl((0, -.6, 3.4), 'z', .16, .3, br, 20, r2=.1)
    mb.sphere((0, -.6, 3.58), .1, br, 12)
    mb.cyl((0, -2.6, 3.55), 'z', .05, .3, br, 12); mb.cyl((0, -2.6, 3.78), 'z', .09, .18, br, 16, r2=.05)
    mb.cyl((0, .9, 3.4), 'z', .3, .25, en, 24); mb.sphere((0, .9, 3.52), .3, en, 24, .5, top_only=True)
    # headlamp on top of the smokebox front
    mb.box(-.24, .24, 5.72, 6.1, 3.32, 3.8, br)
    mb.cyl((0, 6.11, 3.56), 'y', .19, .04, MAT['lens'], 24)
    mb.cyl((0, 6.12, 3.56), 'y', .22, .05, gd, 24, ri=.19)
    mb.cyl((0, 5.9, 3.86), 'z', .1, .12, br, 12, r2=.04)
    # marker lamps on the buffer beam
    for sx in (-1, 1): lantern(mb, sx * 1.1, 6.12, 1.65, .9)
    # the cab: blue panels lined in gold, firelit windows, a roof with snow on it
    for sx in (-1, 1):
        x0, x1 = (1.36, 1.43) if sx > 0 else (-1.43, -1.36)
        mb.box(x0, x1, -5.65, -2.95, 1.46, 2.6, en)
        mb.box(x0, x1, -3.4, -2.95, 2.6, 3.72, en); mb.box(x0, x1, -5.65, -5.25, 2.6, 3.72, en)
        mb.box(x0, x1, -5.25, -3.4, 3.48, 3.72, en)
        gx0, gx1 = (1.43, 1.445) if sx > 0 else (-1.445, -1.43)
        for (ya, yb, za, zb) in ((-5.45, -3.15, 1.62, 1.66), (-5.45, -3.15, 2.42, 2.46), (-5.45, -5.41, 1.62, 2.46), (-3.19, -3.15, 1.62, 2.46)):
            mb.box(gx0, gx1, ya, yb, za, zb, gd)
        mb.box(gx0, gx1, -5.27, -3.38, 2.58, 2.62, br); mb.box(gx0, gx1, -5.27, -3.38, 3.46, 3.5, br)
        mb.box(x0 + .02 * sx, x1 - .02 * sx, -5.25, -3.4, 2.6, 3.48, MAT['cab'])
        mb.box(gx0, gx1, -4.35, -4.3, 2.6, 3.48, br)                         # a brass glazing bar
        mb.box(gx0, gx1 + .02 * sx, -4.65, -3.95, 1.86, 2.22, br)                        # the brass number plate
    mb.box(-1.43, 1.43, -3.05, -2.95, 1.46, 3.72, en)
    for sx in (-1, 1):
        mb.cyl((sx * .62, -2.94, 3.0), 'y', .24, .02, MAT['cab'], 24)
        mb.cyl((sx * .62, -2.93, 3.0), 'y', .27, .04, br, 24, ri=.23)
    mb.box(-1.55, 1.55, -5.85, -2.8, 3.72, 3.8, en)
    mb.box(-1.57, 1.57, -5.87, -2.78, 3.66, 3.72, gd)
    mb.box(-1.36, 1.36, -5.65, -3.05, 1.46, 1.5, MAT['floor'])
    # side lanterns at the front of the running boards, small lanterns either side of the cab
    for sx in (-1, 1):
        lantern(mb, sx * 1.25, 5.6, 1.72, .8)
        lantern(mb, sx * 1.5, -3.2, 3.2, .7)
    body = mb.build('Engine body', root, .012)
    roof_snow('Engine roof snow', root, -1.52, 1.52, -5.8, -2.85, 3.8, .14)
    # wheels: a small leading pair, three big driving pairs with cranks, a trailing pair under the cab
    wheels = [axle('Engine lead 1', root, 5.55, .45), axle('Engine lead 2', root, 4.45, .45)]
    for i, y in enumerate((2.75, .85, -1.05)):
        wheels.append(axle(f'Engine driver {i}', root, y, .86, spokes=14, crank=.38))
    wheels.append(axle('Engine trailing', root, -4.3, .55))
    # coupling rods joining the three cranks, one each side
    rods = []
    for sx in (-1, 1):
        rb = MB()
        rb.box(-.035, .035, -1.05 - .12, 2.75 + .12, -.06, .06, MAT['steel'])
        for y in (2.75, .85, -1.05): rb.cyl((0, y, 0), 'x', .11, .08, MAT['steel'], 16)
        r = rb.build(f'Coupling rod {sx}', root, .006)
        r.location = (sx * .97, 0, .86)
        rods.append((r, sx))
    # lights: the great headlamp, the marker and side lamps, the fire in the cab
    l = bpy.data.lights.new('Headlamp', 'SPOT'); l.energy = 6000; l.color = (1.0, .88, .7)
    l.spot_size = math.radians(42); l.spot_blend = .55; l.shadow_soft_size = .15
    o = bpy.data.objects.new('Headlamp', l); link(o, root); o.location = (0, 6.3, 3.56)
    aim(o, (0, 40, .3))                                                   # forward, aimed a little down the line
    for sx in (-1, 1):
        point_light(f'Marker lamp {sx}', (sx * 1.1, 6.35, 1.66), 40, (1.0, .66, .32), .05, root)
        point_light(f'Side lamp {sx}', (sx * 1.3, 5.6, 1.74), 30, (1.0, .66, .32), .05, root)
        point_light(f'Cab lamp {sx}', (sx * 1.62, -3.2, 3.2), 22, (1.0, .66, .32), .05, root)
    point_light('Crown glow', (0, 5.25, 5.9), 70, (1.0, .6, .25), .3, root).visible_glossy = False
    fire = point_light('Firebox glow', (0, -4.3, 2.4), 260, (1.0, .45, .15), .4, root)
    fire.visible_glossy = False
    frames = list(range(-6, FRAMES[1] + 8, 2))
    keys(fire.data, 'energy', frames, [(R.uniform(180, 340),) for _ in frames], 'BEZIER')
    keys(MAT['cab'].node_tree, 'nodes["Flicker"].outputs[0].default_value', frames, [(R.uniform(.75, 1.25),) for _ in frames], 'BEZIER')
    return root, wheels, rods

def roof_snow(name, parent, x0, x1, y0, y1, z, h, arc_h=0.0):
    """A lumpy blanket of snow on a roof: flat (arc_h 0) or following a curved carriage roof."""
    nx, ny = 18, max(8, int((y1 - y0) / .2))
    v, f = [], []
    for j in range(ny + 1):
        for i in range(nx + 1):
            u = i / nx; y = y0 + (y1 - y0) * j / ny; x = x0 + (x1 - x0) * u
            edge = min(1.0, 4 * u * (1 - u) * 1.6) * min(1.0, (y - y0) / .25, (y1 - y) / .25)
            lump = .5 + .5 * noise.noise((x * 2.2, y * 1.4, 7.0)) + .25 * noise.noise((x * 7, y * 7, 3.0))
            base = z + arc_h * (1 - (2 * u - 1) ** 2)
            v.append((x, y, base - .03 + h * max(0.0, edge) * lump))
    for j in range(ny):
        for i in range(nx):
            a = j * (nx + 1) + i
            f.append((a, a + 1, a + nx + 2, a + nx + 1))
    o = mesh_from(name, v, f); assign(o, MAT['snow']); o.parent = parent
    for p in o.data.polygons: p.use_smooth = True
    return o

# ---------- tender and carriages ----------
def tender():
    root = empty('Tender', (0, 0, 0))
    mb = MB(); en, gd = MAT['enamel'], MAT['gold']
    mb.box(-.6, .6, -3.5, 3.5, .5, 1.2, MAT['iron'])
    mb.box(-1.4, 1.4, -3.3, 3.3, 1.15, 3.0, en)
    mb.box(-1.46, 1.46, -3.36, 3.36, 2.95, 3.05, MAT['brass'])
    for sx in (-1, 1):
        g0, g1 = (1.4, 1.415) if sx > 0 else (-1.415, -1.4)
        for (ya, yb, za, zb) in ((-3.1, 3.1, 1.32, 1.36), (-3.1, 3.1, 2.76, 2.8), (-3.1, -3.06, 1.32, 2.8), (3.06, 3.1, 1.32, 2.8)):
            mb.box(g0, g1, ya, yb, za, zb, gd)
        lantern(mb, sx * 1.55, -3.1, 2.7, .7)
    mb.box(-1.3, 1.3, -3.2, 1.8, 2.95, 3.25, MAT['coal'])
    body = mb.build('Tender body', root, .012)
    roof_snow('Tender snow', root, -1.3, 1.3, -3.15, 1.75, 3.25, .22)
    for sx in (-1, 1):
        t = text_mesh(f'Tender name {sx}', 'EMBERWYCK', 'caps', .42, .012)
        assign(t, MAT['gold']); t.parent = root
        t.rotation_euler = (math.radians(90), 0, math.radians(90 * sx)); t.location = (sx * 1.418, 0, 2.06)
        point_light(f'Tender lamp {sx}', (sx * 1.72, -3.1, 2.7), 18, (1.0, .66, .32), .05, root)
    wheels = [axle(f'Tender axle {i}', root, y, .5) for i, y in enumerate((2.2, 0, -2.2))]
    return root, wheels

def coach(n, last=False):
    root = empty(f'Coach {n}', (0, 0, 0))
    mb = MB(); en, gd, br = MAT['enamel'], MAT['gold'], MAT['brass']
    L2 = 7.3
    # the body: a profile with a little tumblehome, a curved roof, extruded along the carriage
    prof = [(-1.36, 1.05), (-1.42, 1.6), (-1.43, 3.35)] + [(-1.43 * math.cos(math.pi * i / 14), 3.35 + .55 * math.sin(math.pi * i / 14)) for i in range(1, 14)] + [(1.43, 3.35), (1.42, 1.6), (1.36, 1.05)]
    k = len(prof)
    v = [(x, -L2, z) for x, z in prof] + [(x, L2, z) for x, z in prof]
    f = [(i, (i + 1) % k, k + (i + 1) % k, k + i) for i in range(k)] + [tuple(range(k)), tuple(range(k, 2 * k))[::-1]]
    mb.add(v, f, en)
    # windows (one material that draws its own curtains and passengers), brass frames, gold lining
    for sx in (-1, 1):
        x = sx * 1.437; xo = sx * 1.452
        for w in range(8):
            yc = (w - 3.5) * 1.55
            ys = sorted((yc - .52, yc + .52))
            mb.add([(x, ys[0], 2.05), (x, ys[1], 2.05), (x, ys[1], 3.0), (x, ys[0], 3.0)], [(0, 1, 2, 3)[::sx]], MAT['window'])
            for (ya, yb, za, zb) in ((ys[0] - .05, ys[1] + .05, 1.98, 2.05), (ys[0] - .05, ys[1] + .05, 3.0, 3.07), (ys[0] - .05, ys[0], 2.05, 3.0), (ys[1], ys[1] + .05, 2.05, 3.0)):
                mb.box(min(x, xo), max(x, xo), ya, yb, za, zb, br)
        for z in (1.32, 1.86, 3.2):
            mb.box(min(sx * 1.44, sx * 1.428), max(sx * 1.44, sx * 1.428), -L2 + .15, L2 - .15, z, z + .03, gd)
        # doors at each end with a small droplight, a brass handle and a lantern
        for ey in (-1, 1):
            y0 = ey * 6.55
            mb.box(min(x, xo), max(x, xo), y0 - .45, y0 + .45, 1.3, 1.33, gd)
            mb.box(min(x, xo), max(x, xo), y0 - .45, y0 - .42, 1.3, 3.15, gd); mb.box(min(x, xo), max(x, xo), y0 + .42, y0 + .45, 1.3, 3.15, gd)
            mb.add([(x, y0 - .3, 2.3), (x, y0 + .3, 2.3), (x, y0 + .3, 2.95), (x, y0 - .3, 2.95)][::1 if sx > 0 else -1], [(0, 1, 2, 3)], MAT['window'])
            mb.box(min(xo, sx * 1.5), max(xo, sx * 1.5), y0 - .25, y0 - .2, 1.9, 2.0, br)
            lantern(mb, sx * 1.56, ey * 7.0, 3.12, .65)
    # under-frame, gangways, bogies
    mb.box(-1.25, 1.25, -L2 + .2, L2 - .2, .85, 1.08, MAT['iron'])
    for ey in (-1, 1):
        mb.box(-.75, .75, ey * L2, ey * (L2 + .36), 1.2, 3.4, MAT['bellows'])
        mb.box(-1.3, 1.3, ey * (L2 - .05), ey * (L2 + .05), 1.02, 1.12, MAT['iron'])
        mb.box(-1.15, 1.15, ey * 5.2 - 1.3, ey * 5.2 + 1.3, .35, .78, MAT['iron'])
        for sx in (-1, 1): mb.box(sx * .95, sx * .95 + sx * .08, ey * 5.2 - 1.2, ey * 5.2 + 1.2, .3, .62, MAT['iron'])
    if last:
        for sx in (-1, 1):
            mb.cyl((sx * .9, -L2 - .05, 1.5), 'y', .12, .08, MAT['red'], 20)
            mb.cyl((sx * .9, -L2 - .05, 1.5), 'y', .15, .1, br, 20, ri=.12)
    body = mb.build(f'Coach {n} body', root, .01)
    roof_snow(f'Coach {n} snow', root, -1.3, 1.3, -L2 + .1, L2 - .1, 3.42, .2, arc_h=.42)
    wheels = [axle(f'Coach {n} axle {i}', root, y, .45) for i, y in enumerate((6.1, 4.3, -4.3, -6.1))]
    # lamplight from the windows falling on the snow beside the line, and the lanterns
    for sx in (-1, 1):
        l = bpy.data.lights.new(f'Coach {n} spill {sx}', 'AREA'); l.shape = 'RECTANGLE'; l.size = 12.0; l.size_y = .9
        l.energy = 320; l.color = (1.0, .56, .24)
        o = bpy.data.objects.new(l.name, l); link(o, root)
        o.location = (sx * 1.55, 0, 2.5)
        aim(o, (sx * 6, 0, 0.0))                                              # facing out and a little down
        o.visible_camera = o.visible_glossy = o.visible_transmission = False
        for ey in (-1, 1):
            point_light(f'Coach {n} lantern {sx}{ey}', (sx * 1.7, ey * 7.0, 3.12), 16, (1.0, .66, .32), .05, root)
    if last:
        point_light(f'Tail lamp', (0, -L2 - .5, 1.5), 25, (1.0, .15, .05), .1, root)
    return root, wheels

# ---------- moving the train ----------
def animate_train(roots, wheel_sets, rods):
    frames = list(range(-4, FRAMES[1] + 6))
    for i, root in enumerate(roots):
        poses = [car_pose(i, f) for f in frames]
        keys(root, 'location', frames, [tuple(p) for p, _ in poses])
        keys(root, 'rotation_euler', frames, [(0, 0, th) for _, th in poses])
        for w in wheel_sets[i]:
            r = w.location.z
            keys(w, 'rotation_euler', frames, [(-(s_front(f) - S_FRONT0) / r, 0, 0) for f in frames])
    # the coupling rods go round with the cranks, staying level
    for r, sx in rods:
        rows = []
        for f in frames:
            a = (s_front(f) - S_FRONT0) / .86 + (math.pi / 2 if sx < 0 else 0)
            rows.append((sx * .97, .38 * math.sin(a), .86 + .38 * math.cos(a)))
        keys(r, 'location', frames, rows)
    # the empty the rail glow follows: under the middle of the train
    g = empty('Rail glow', (0, 0, 0))
    rows, rr = [], []
    for f in frames:
        p, th = track(s_front(f) - 40)
        rows.append(tuple(p)); rr.append((0, 0, th))
    keys(g, 'location', frames, rows); keys(g, 'rotation_euler', frames, rr)
    return g

# ---------- steam, motes and thrown snow ----------
CHIMNEY = (0, 5.25, 5.4)

def steam():
    """Puffs of steam from the chimney: each a small cloud (a volume) that leaves the crown, slows, rises and
    spreads, and fades. Gold light glows in it faintly; the lamps and the moon light it."""
    m = bpy.data.materials.new('Steam')
    nt = m.node_tree; nt.nodes.clear()
    out = nt.nodes.new('ShaderNodeOutputMaterial'); pv = nt.nodes.new('ShaderNodeVolumePrincipled')
    co = coords(m); oi = N(m, 'ShaderNodeObjectInfo')
    nz = N(m, 'ShaderNodeTexNoise', Scale=1.4, Detail=4.0, Roughness=.55, _noise_dimensions='4D')
    L(m, co, nz.inputs['Vector']); L(m, M(m, 'MULTIPLY', oi.outputs['Random'], 40), nz.inputs['W'])
    vl = N(m, 'ShaderNodeVectorMath', _operation='LENGTH'); L(m, co, vl.inputs[0])
    d = M(m, 'ADD', vl.outputs['Value'], M(m, 'MULTIPLY', M(m, 'SUBTRACT', nz.outputs['Fac'], .5), 1.7))
    fall = M(m, 'POWER', M(m, 'SUBTRACT', 1, d, clamp=True), 1.8)
    r_, g_, _ = xyz(m, oi.outputs['Color'])
    dens = M(m, 'MULTIPLY', fall, M(m, 'MULTIPLY', r_, .38))
    L(m, dens, pv.inputs['Density'])
    pv.inputs['Color'].default_value = (.86, .88, .95, 1); pv.inputs['Anisotropy'].default_value = .35
    pv.inputs['Emission Color'].default_value = (1.0, .66, .28, 1)
    L(m, M(m, 'MULTIPLY', dens, M(m, 'MULTIPLY', g_, 1.6)), pv.inputs['Emission Strength'])
    nt.links.new(pv.outputs[0], out.inputs['Volume'])
    bpy.ops.mesh.primitive_ico_sphere_add(subdivisions=2, radius=1.0)
    proto = bpy.context.active_object; me = proto.data; bpy.data.objects.remove(proto)
    me.materials.append(m)
    births = list(range(-60, FRAMES[1] + 1, 2))
    for k, b in enumerate(births):
        o = link(bpy.data.objects.new(f'Steam {k}', me))
        o.visible_shadow = False
        life = R.randint(55, 75)
        p0 = car_world(0, b, CHIMNEY)
        _, th = car_pose(0, b)
        vel = ahead_of(th) * (V0 + ACC * (b - 1)) * .3                    # steam leaves with a little of the train's speed
        side = Vector((R.uniform(-.04, .04), R.uniform(-.04, .04), 0))
        fr, loc, sc, col, hide = [], [], [], [], []
        for a in sorted(set(list(range(0, life + 1, 3)) + [life])):
            f = b + a
            t = a / life
            drag = 9.0 * (1 - math.exp(-a / 9.0))
            p = p0 + vel * drag + side * a + Vector((0, 0, .1 * a * (1 - .45 * t)))
            rad = .45 + 2.0 * t ** .6
            fr.append(f); loc.append(tuple(p)); sc.append((rad, rad, rad * .8))
            col.append((sstep(0, .08, t) * (1 - sstep(.35, 1.0, t)) * (1.15 - .5 * t), .45 + .55 * (1 - t), 1, 1))
        keys(o, 'location', fr, loc); keys(o, 'scale', fr, sc); keys(o, 'color', fr, col)
        o.rotation_euler = (R.uniform(0, 6), R.uniform(0, 6), R.uniform(0, 6))
        keys(o, 'hide_render', [b - 2, b - 1, b + life, b + life + 1], [(1,), (0,), (0,), (1,)], 'CONSTANT')

def motes():
    """Sparkling gold motes shed by the steam: they swirl up and back and twinkle out."""
    gm = emit('Gold mote', (1.0, .72, .3), 30.0)
    bpy.ops.mesh.primitive_ico_sphere_add(subdivisions=1, radius=.03)
    proto = bpy.context.active_object; me = proto.data; bpy.data.objects.remove(proto)
    me.materials.append(gm)
    for k in range(520):
        b = R.randint(-30, 210)
        life = R.randint(28, 64)
        o = link(bpy.data.objects.new(f'Mote {k}', me))
        o.visible_shadow = False
        _, th = car_pose(0, b)
        p0 = car_world(0, b, (R.uniform(-.3, .3), CHIMNEY[1] + R.uniform(-.2, .3), CHIMNEY[2] + R.uniform(.0, .6)))
        v = ahead_of(th) * (V0 + ACC * (b - 1)) * R.uniform(.15, .4) + Vector((R.uniform(-.06, .06), R.uniform(-.06, .06), R.uniform(.04, .12)))
        sw = R.uniform(0, 6.28); size = R.uniform(.6, 1.5)
        fr, loc, sc = [], [], []
        for a in sorted(set(list(range(0, life + 1, 3)) + [life])):
            t = a / life
            drag = 10.0 * (1 - math.exp(-a / 10.0))
            p = p0 + v * drag + Vector((.4 * math.sin(sw + a * .2), .4 * math.cos(sw + a * .2), .02 * a)) * t
            tw = (.55 + .45 * math.sin(sw * 3 + a * .9)) * (1 - t) * sstep(0, .06, t) * size
            fr.append(b + a); loc.append(tuple(p)); sc.append((tw,) * 3)
        keys(o, 'location', fr, loc); keys(o, 'scale', fr, sc)
        keys(o, 'hide_render', [b - 2, b - 1, b + life, b + life + 1], [(1,), (0,), (0,), (1,)], 'CONSTANT')

def thrown_snow():
    """Snow flung up by the plough and the wheels as the engine passes the camera."""
    fm = mat('Thrown snow', (.85, .9, 1.0), .6, emission=(.7, .8, 1.0), emission_strength=.15)
    bpy.ops.mesh.primitive_ico_sphere_add(subdivisions=1, radius=.035)
    proto = bpy.context.active_object; me = proto.data; bpy.data.objects.remove(proto)
    me.materials.append(fm)
    g = 9.8 / 900                                                         # gravity in metres a frame, squared
    for k in range(700):
        b = R.randint(-6, 150)
        life = R.randint(14, 30)
        _, th = car_pose(0, b)
        sx = R.choice((-1, 1))
        if R.random() < .6:   # off the plough
            local = (sx * R.uniform(.2, 1.3), 6.9 - R.uniform(0, .6), R.uniform(.1, .5))
            v = ahead_of(th) * (V0 * R.uniform(.5, .9)) + right_of(th) * sx * R.uniform(.06, .2) + Vector((0, 0, R.uniform(.04, .14)))
        else:                 # off the wheels, further back
            local = (sx * R.uniform(.8, 1.4), R.uniform(-6, 4), R.uniform(.1, .4))
            v = ahead_of(th) * (V0 * R.uniform(.2, .5)) + right_of(th) * sx * R.uniform(.03, .1) + Vector((0, 0, R.uniform(.02, .07)))
        p0 = car_world(0, b, local)
        o = link(bpy.data.objects.new(f'Thrown snow {k}', me))
        o.visible_shadow = False
        size = R.uniform(.4, 1.6)
        fr, loc, sc = [], [], []
        for a in sorted(set(list(range(0, life + 1, 2)) + [life])):
            t = a / life
            p = p0 + v * a * (1 - .25 * t) + Vector((0, 0, -.5 * g * a * a))
            p.z = max(p.z, -.2)
            fr.append(b + a); loc.append(tuple(p)); sc.append(((1 - t ** 2) * size,) * 3)
        keys(o, 'location', fr, loc); keys(o, 'scale', fr, sc)
        keys(o, 'hide_render', [b - 2, b - 1, b + life, b + life + 1], [(1,), (0,), (0,), (1,)], 'CONSTANT')

# ---------- the line itself: rails, sleepers, the snow it runs through ----------
RAIL = [(-.035, 0), (.035, 0), (.035, -.045), (.009, -.055), (.009, -.13), (.065, -.14), (.065, -.15), (-.065, -.15), (-.065, -.14), (-.009, -.13), (-.009, -.055), (-.035, -.045)]

def the_line(glow):
    v, f = [], []
    n = len(RAIL)
    for sx in (-1, 1):
        base = len(v)
        cnt = 0
        for i in range(0, int(S_LEN) + 1):
            p, th = track(float(i)); rt = right_of(th)
            c0 = p + rt * (sx * .7175)
            v += [tuple(c0 + rt * u + Vector((0, 0, z))) for u, z in RAIL]
            cnt += 1
        for i in range(cnt - 1):
            a, b = base + i * n, base + (i + 1) * n
            f += [(a + j, a + (j + 1) % n, b + (j + 1) % n, b + j) for j in range(n)]
    rails = mesh_from('Rails', v, f); assign(rails, rail_steel(glow))
    # sleepers every 0.65 m
    mb = MB()
    sl = 0.0
    while sl < S_LEN:
        p, th = track(sl + R.uniform(-.03, .03))
        mtx = Matrix.Translation(p) @ Matrix.Rotation(th + R.uniform(-.02, .02), 4, 'Z')
        mb.box(-1.3, 1.3, -.12, .12, -.31, -.15, MAT['wood'], mtx)
        sl += .65
    mb.build('Sleepers')
    # the snow the line runs through: buried sleepers peeping out, a shoulder of snow beside the rails,
    # sloping away under the snowfield
    ds = [i * .25 - 4.0 for i in range(33)]
    v, f = [], []
    rows = int(S_LEN / .5)
    for j in range(rows + 1):
        s_ = j * .5
        p, th = track(s_); rt = right_of(th)
        for d in ds:
            ad = abs(d)
            n1 = noise.noise((s_ * .9, d * .9, 1.0)); n2 = noise.noise((s_ * .25, d * .4, 4.0))
            if ad < .62: z = -.19 + .05 * n1
            elif ad < .84: z = -.21 + .02 * n1
            elif ad < 1.6: z = -.17 + .06 * n1 + .05 * n2
            else: z = -.17 + .06 * n2 - (ad - 1.6) / 2.4 * (.45 + .05 * n1) + .12 * max(0.0, n2) * (1 - (ad - 1.6) / 2.4)
            q = p + rt * d
            v.append((q.x, q.y, z))
    w = len(ds)
    for j in range(rows):
        for i in range(w - 1):
            a = j * w + i
            f.append((a, a + 1, a + w + 1, a + w))
    bed = mesh_from('Line snow', v, f); assign(bed, MAT['snow'])
    for pp in bed.data.polygons: pp.use_smooth = True

# ---------- the land, the loch and the mountains ----------
CENTRE = (0.0, 150.0)
def terrain():
    """One big snowfield, its vertices crowded near the camera's path and spread thin far away."""
    n, ext, c_ = 520, 4200.0, .022
    us = [-1 + 2 * i / (n - 1) for i in range(n)]
    xs = [ext * (c_ * u + (1 - c_) * u ** 3) for u in us]
    v, forest_attr = [], []
    for j in range(n):
        y = CENTRE[1] + xs[j]
        for i in range(n):
            x = CENTRE[0] + xs[i]
            z, m, E, d = ground_z(x, y)
            v.append((x, y, z))
            fa = 0.0
            if m < -8 and abs(d) > 9:
                fa = sstep(-.1, .25, fbm(x * .01, y * .01, 5)) * sstep(9, 30, abs(d))
            forest_attr.append(fa)
    f = [(j * n + i, j * n + i + 1, (j + 1) * n + i + 1, (j + 1) * n + i) for j in range(n - 1) for i in range(n - 1)]
    o = mesh_from('Snowfield', v, f)
    at = o.data.attributes.new('forest', 'FLOAT', 'POINT'); at.data.foreach_set('value', forest_attr)
    for p in o.data.polygons: p.use_smooth = True
    assign(o, ground_snow())
    return o

def loch_ice():
    step = 8.0
    x0, x1, y0, y1 = -480.0, 1240.0, 30.0, 1900.0
    nx, ny = int((x1 - x0) / step) + 1, int((y1 - y0) / step) + 1
    v, sh = [], []
    for j in range(ny):
        for i in range(nx):
            x, y = x0 + i * step, y0 + j * step
            s_, d = near_line(x, y)
            m, _ = into_loch(x, y, s_, d)
            v.append((x, y, ICE_Z)); sh.append(m)
    f = [(j * nx + i, j * nx + i + 1, (j + 1) * nx + i + 1, (j + 1) * nx + i) for j in range(ny - 1) for i in range(nx - 1)]
    o = mesh_from('Loch ice', v, f)
    at = o.data.attributes.new('shore', 'FLOAT', 'POINT'); at.data.foreach_set('value', sh)
    assign(o, ice())

def mountains():
    """A ring of high snowy mountains beyond the loch, finely made (their outline is what the last frame shows)."""
    cx, cy = 24.0, 28.0
    na, nr = 1700, 120
    a0, a1 = math.radians(-125), math.radians(125)
    v = []
    for j in range(nr):
        r = 2150 + 5200 * (j / (nr - 1)) ** 1.5
        for i in range(na):
            a = a0 + (a1 - a0) * i / (na - 1)
            x, y = cx - r * math.sin(a), cy + r * math.cos(a)
            env = sstep(2500, 3900, r) * (1 - .3 * sstep(5800, 7300, r))
            rid = noise.ridged_multi_fractal((x / 2100, y / 2100, 0), 1.0, 2.1, 6, 1.0, 2.0)
            hz = env * (max(0.0, rid) / 1.6) ** 1.6 * 560 + 25 * fbm(x / 500, y / 500, 9) - 40 + 90 * sstep(3000, 6000, r)
            v.append((x, y, hz))
    f = [(j * na + i, (j + 1) * na + i, (j + 1) * na + i + 1, j * na + i + 1) for j in range(nr - 1) for i in range(na - 1)]
    o = mesh_from('Mountains', v, f)
    for p in o.data.polygons: p.use_smooth = True
    assign(o, mountain_rock())

# ---------- the pines ----------
def pine(name, seed, slender=1.0):
    """A snow-laden pine 10 m tall: tiers of drooping, star-shaped boughs on a trunk. A 'snow' value on each vertex
    says where snow lies (the upper sides of the boughs, in clumps), and the snow there stands a little proud."""
    rr = random.Random(seed)
    H = 10.0
    v, f, sn = [], [], []
    tiers = 15
    AN, RN = 44, 6
    for t_i in range(tiers):
        t = t_i / (tiers - 1)
        zb = .1 * H + t * .8 * H + rr.uniform(-.1, .1)
        th = .15 * H * (1 - .45 * t)
        rad = (.27 * H * (1 - t) ** .85 + .035 * H) * slender * rr.uniform(.9, 1.1)
        K = rr.randint(7, 10); ph = rr.uniform(0, 6.28)
        base = len(v)
        for j in range(RN + 1):
            rho = j / RN
            for i in range(AN):
                a = 2 * math.pi * i / AN
                br = (.5 + .5 * math.cos(K * a + ph + .6 * math.sin(3 * a + seed))) ** 1.5
                rj = rad * rho * (.7 + .3 * br) * (1 + .12 * noise.noise((math.cos(a) * 3, math.sin(a) * 3, zb + seed)))
                z = zb + th * (1 - rho ** 1.3) - .05 * H * rho ** 2 * br * (1 - .5 * t)
                x, y = rj * math.cos(a), rj * math.sin(a)
                jit = .06 * noise.noise((x * 2.3 + seed, y * 2.3, z * 2.3))
                sv = 0.0
                if j < RN:
                    sv = .55 + .5 * noise.noise((x * 1.2 + seed, y * 1.2, z * 1.2)) - .35 * rho * (1 - br) + .15 * (1 - rho)
                v.append((x + jit * math.cos(a), y + jit * math.sin(a), z + jit * .5 + (.05 * max(0.0, sv - .5)))); sn.append(sv)
        for j in range(RN):
            for i in range(AN):
                a_ = base + j * AN + i; b_ = base + j * AN + (i + 1) % AN
                f.append((a_, b_, b_ + AN, a_ + AN))
        # the underside of the tier, back in to the trunk
        ub = len(v)
        for i in range(AN):
            a = 2 * math.pi * i / AN
            v.append((rad * .3 * math.cos(a), rad * .3 * math.sin(a), zb + th * .3)); sn.append(0.0)
        v.append((0, 0, zb + th * .45)); sn.append(0.0)
        rim = base + RN * AN
        for i in range(AN):
            f.append((rim + (i + 1) % AN, rim + i, ub + i, ub + (i + 1) % AN))
            f.append((ub + (i + 1) % AN, ub + i, ub + AN))
    # the trunk
    tb = len(v)
    for k, (z, r) in enumerate(((-.3, .045 * H), (.95 * H, .006 * H))):
        for i in range(10):
            a = 2 * math.pi * i / 10
            v.append((r * math.cos(a), r * math.sin(a), z)); sn.append(0.0)
    for i in range(10):
        f.append((tb + i, tb + (i + 1) % 10, tb + 10 + (i + 1) % 10, tb + 10 + i))
    me = bpy.data.meshes.new(name); me.from_pydata(v, [], f); me.update()
    at = me.attributes.new('snow', 'FLOAT', 'POINT'); at.data.foreach_set('value', sn)
    me.materials.append(MAT['needles']); me.materials.append(MAT['bark'])
    nt = len(f) - 10
    mi = [0] * nt + [1] * 10
    me.polygons.foreach_set('material_index', mi)
    me.polygons.foreach_set('use_smooth', [True] * len(f))
    return bpy.data.objects.new(name, me)

def forest(cam_path):
    MAT['needles'] = needles(); MAT['bark'] = mat('Bark', (.05, .035, .025), .9)
    coll = bpy.data.collections.new('Pines')                                 # not in the scene: only instanced
    for i, (seed, sl) in enumerate(((3, 1.0), (8, .85), (13, 1.12), (21, .75))):
        coll.objects.link(pine(f'Pine {i}', seed, sl))
    pts, var, sca, rot = [], [], [], []
    cam_kd = kdtree.KDTree(len(cam_path)); [cam_kd.insert(p, i) for i, p in enumerate(cam_path)]; cam_kd.balance()
    def place(x, y, scale):
        z, m, E, d = ground_z(x, y)
        pts.append((x, y, z - .15)); var.append(R.randrange(4)); sca.append(scale); rot.append(R.uniform(0, 6.28))
    tries = 0
    # near the line: dense, in clumps, with clearings
    while tries < 420000:
        tries += 1
        x, y = R.uniform(-1100, 1500), R.uniform(-700, 2500)
        s_, d = near_line(x, y)
        ad = abs(d)
        if ad < 7.5: continue
        m, E = into_loch(x, y, s_, d)
        if m > -7: continue
        if ad < 70: p = 1 / 20
        elif ad < 320: p = 1 / 55
        else: p = 1 / 260 if E < 2.2 else 0
        if E > 1.0 and ad > 320: p = 1 / 90 if E < 1.6 else p          # the far shore: a dark band of forest
        p *= 20                                                          # (one try per 20 square metres)
        p *= sstep(-.35, .2, fbm(x * .012, y * .012, 5))
        if R.random() > p: continue
        _, _, dc = cam_kd.find((x, y, ground_z(x, y)[0]))
        if dc < 15: continue
        place(x, y, R.uniform(.65, 1.7) if ad < 320 else R.uniform(.9, 2.0))
    me = bpy.data.meshes.new('Forest points'); me.from_pydata(pts, [], []); me.update()
    for nm, kind, vals in (('variant', 'INT', var), ('scale', 'FLOAT', sca), ('rot', 'FLOAT', rot)):
        at = me.attributes.new(nm, kind, 'POINT'); at.data.foreach_set('value', vals)
    o = link(bpy.data.objects.new('Forest', me))
    t = bpy.data.node_groups.new('Forest instances', 'GeometryNodeTree')
    t.interface.new_socket('Geometry', in_out='INPUT', socket_type='NodeSocketGeometry')
    t.interface.new_socket('Geometry', in_out='OUTPUT', socket_type='NodeSocketGeometry')
    gi = t.nodes.new('NodeGroupInput'); go = t.nodes.new('NodeGroupOutput')
    ci = t.nodes.new('GeometryNodeCollectionInfo'); ci.inputs['Collection'].default_value = coll
    ci.inputs['Separate Children'].default_value = True; ci.inputs['Reset Children'].default_value = True
    iop = t.nodes.new('GeometryNodeInstanceOnPoints'); iop.inputs['Pick Instance'].default_value = True
    def named(nm, dt):
        n = t.nodes.new('GeometryNodeInputNamedAttribute'); n.data_type = dt; n.inputs['Name'].default_value = nm
        return n.outputs['Attribute']
    cx = t.nodes.new('ShaderNodeCombineXYZ'); t.links.new(named('rot', 'FLOAT'), cx.inputs['Z'])
    t.links.new(gi.outputs[0], iop.inputs['Points']); t.links.new(ci.outputs[0], iop.inputs['Instance'])
    t.links.new(named('variant', 'INT'), iop.inputs['Instance Index'])
    t.links.new(cx.outputs[0], iop.inputs['Rotation']); t.links.new(named('scale', 'FLOAT'), iop.inputs['Scale'])
    t.links.new(iop.outputs[0], go.inputs[0])
    modifier(o, 'NODES').node_group = t
    print('TREES', len(pts))

# ---------- falling snow ----------
def snowfall(cam):
    """Snow falling all round the camera, wherever it goes: flakes keep their place in the world (drifting on the
    wind) and are wrapped round a box that travels with the camera; they shrink to nothing at the box's edges so
    none ever pops. Built in geometry nodes so every frame is exact, with real motion blur."""
    flake = mat('Snowflake', (.9, .93, 1.0), .5, emission=(.75, .82, 1.0), emission_strength=.35)
    HALF = Vector((22.0, 22.0, 13.0)); FWD = 16.0; COUNT = 9000
    o = link(bpy.data.objects.new('Snowfall', bpy.data.meshes.new('Snowfall')))
    o.visible_shadow = False
    t = bpy.data.node_groups.new('Snowfall', 'GeometryNodeTree')
    t.interface.new_socket('Geometry', in_out='INPUT', socket_type='NodeSocketGeometry')
    t.interface.new_socket('Geometry', in_out='OUTPUT', socket_type='NodeSocketGeometry')
    nn = lambda k, **kw: _gn(t, k, **kw)
    ln = t.links.new
    go = t.nodes.new('NodeGroupOutput')
    oi = nn('GeometryNodeObjectInfo'); oi.inputs['Object'].default_value = cam
    st = nn('GeometryNodeInputSceneTime')
    fwd = nn('FunctionNodeRotateVector'); fwd.inputs['Vector'].default_value = (0, 0, -FWD); ln(oi.outputs['Rotation'], fwd.inputs['Rotation'])
    centre = vmath(t, 'ADD', oi.outputs['Location'], fwd.outputs[0])
    rv = nn('FunctionNodeRandomValue', _data_type='FLOAT_VECTOR'); rv.inputs['Min'].default_value = (-1, -1, -1); rv.inputs['Max'].default_value = (1, 1, 1); rv.inputs['Seed'].default_value = 5
    spd = nn('FunctionNodeRandomValue'); spd.inputs['Min'].default_value = .7; spd.inputs['Max'].default_value = 1.3; spd.inputs['Seed'].default_value = 6
    ph = nn('FunctionNodeRandomValue'); ph.inputs['Min'].default_value = 0; ph.inputs['Max'].default_value = 6.283; ph.inputs['Seed'].default_value = 7
    sz = nn('FunctionNodeRandomValue'); sz.inputs['Min'].default_value = .45; sz.inputs['Max'].default_value = 1.5; sz.inputs['Seed'].default_value = 8
    p0 = vmath(t, 'MULTIPLY', rv.outputs[0], tuple(HALF))
    ts = gmath(t, 'MULTIPLY', st.outputs['Seconds'], spd.outputs[0])
    wind = vmath(t, 'SCALE', (.7, .5, -1.15), ts)
    wx = gmath(t, 'MULTIPLY', gmath(t, 'SINE', gmath(t, 'ADD', gmath(t, 'MULTIPLY', st.outputs['Seconds'], 1.7), ph.outputs[0])), .35)
    wy = gmath(t, 'MULTIPLY', gmath(t, 'COSINE', gmath(t, 'ADD', gmath(t, 'MULTIPLY', st.outputs['Seconds'], 1.3), ph.outputs[0])), .35)
    wob = nn('ShaderNodeCombineXYZ'); ln(wx, wob.inputs['X']); ln(wy, wob.inputs['Y'])
    p = vmath(t, 'ADD', vmath(t, 'ADD', p0, wind), wob.outputs[0])
    rel = vmath(t, 'SUBTRACT', p, centre)
    wr = nn('ShaderNodeVectorMath', _operation='WRAP'); ln(rel, wr.inputs[0])
    wr.inputs[1].default_value = tuple(HALF); wr.inputs[2].default_value = tuple(-HALF)
    pos = vmath(t, 'ADD', centre, wr.outputs[0])
    pts = nn('GeometryNodePoints'); pts.inputs['Count'].default_value = COUNT; ln(pos, pts.inputs['Position'])
    # size: fades at the box's edges and very close to the lens
    gp = nn('GeometryNodeInputPosition')
    r2 = vmath(t, 'DIVIDE', vmath(t, 'SUBTRACT', gp.outputs[0], centre), tuple(HALF))
    sep = nn('ShaderNodeSeparateXYZ'); ln(vmath(t, 'ABSOLUTE', r2), sep.inputs[0])
    edge = gmath(t, 'MAXIMUM', gmath(t, 'MAXIMUM', sep.outputs[0], sep.outputs[1]), sep.outputs[2])
    fade = nn('ShaderNodeMapRange', _interpolation_type='SMOOTHSTEP'); ln(edge, fade.inputs['Value'])
    fade.inputs['From Min'].default_value = .8; fade.inputs['From Max'].default_value = 1.0; fade.inputs['To Min'].default_value = 1.0; fade.inputs['To Max'].default_value = 0.0
    dc = nn('ShaderNodeVectorMath', _operation='DISTANCE'); ln(gp.outputs[0], dc.inputs[0]); ln(oi.outputs['Location'], dc.inputs[1])
    near = nn('ShaderNodeMapRange', _interpolation_type='SMOOTHSTEP'); ln(dc.outputs['Value'], near.inputs['Value'])
    near.inputs['From Min'].default_value = .35; near.inputs['From Max'].default_value = 1.4
    scale = gmath(t, 'MULTIPLY', gmath(t, 'MULTIPLY', fade.outputs['Result'], near.outputs['Result']), sz.outputs[0])
    ico = nn('GeometryNodeMeshIcoSphere'); ico.inputs['Radius'].default_value = .014; ico.inputs['Subdivisions'].default_value = 1
    iop = nn('GeometryNodeInstanceOnPoints'); ln(pts.outputs[0], iop.inputs['Points']); ln(ico.outputs['Mesh'], iop.inputs['Instance']); ln(scale, iop.inputs['Scale'])
    rz = nn('GeometryNodeRealizeInstances'); ln(iop.outputs[0], rz.inputs[0])
    sm = nn('GeometryNodeSetMaterial'); sm.inputs['Material'].default_value = flake; ln(rz.outputs[0], sm.inputs['Geometry'])
    ln(sm.outputs[0], go.inputs[0])
    modifier(o, 'NODES').node_group = t

def _gn(t, kind, **kw):
    n = t.nodes.new(kind)
    for k, v in kw.items(): setattr(n, k[1:], v)
    return n

def _in(t, sock, v):
    if isinstance(v, (int, float, tuple)): sock.default_value = v
    else: t.links.new(v, sock)

def vmath(t, op, a, b=None):
    n = t.nodes.new('ShaderNodeVectorMath'); n.operation = op
    _in(t, n.inputs[0], a)
    if b is not None:
        if op == 'SCALE': _in(t, n.inputs['Scale'], b)
        else: _in(t, n.inputs[1], b)
    return n.outputs['Vector']

def gmath(t, op, a, b=None):
    n = t.nodes.new('ShaderNodeMath'); n.operation = op
    _in(t, n.inputs[0], a)
    if b is not None: _in(t, n.inputs[1], b)
    return n.outputs[0]

# ---------- the sky: deep blue, stars, and the aurora ----------
def sky():
    w = s.world; nt = w.node_tree; nt.nodes.clear()
    m = w                                                                   # the node helpers want .node_tree
    out = nt.nodes.new('ShaderNodeOutputWorld'); bg = nt.nodes.new('ShaderNodeBackground')
    d = N(m, 'ShaderNodeTexCoord').outputs['Generated']
    dx, dy, dz = xyz(m, d)
    # the sky: a little lighter and greener near the horizon
    grad = N(m, 'ShaderNodeValToRGB'); L(m, dz, grad.inputs['Fac'])
    e = grad.color_ramp.elements
    e[0].position = 0.0; e[0].color = (*HAZE, 1)
    e[1].position = .45; e[1].color = (.003, .007, .028, 1)
    e.new(.12).color = (.008, .018, .05, 1)
    # stars: two layers, some brighter, none below the mountains' haze
    def stars(scale, thr, k, seed):
        vo = N(m, 'ShaderNodeTexVoronoi', Scale=scale, Randomness=1.0); L(m, d, vo.inputs['Vector'])
        if seed: vo.inputs['W'].default_value = seed
        r, _, _ = xyz(m, vo.outputs['Color'])
        return M(m, 'MULTIPLY', M(m, 'LESS_THAN', vo.outputs['Distance'], thr), M(m, 'MULTIPLY', M(m, 'POWER', r, 3), k))
    st = M(m, 'ADD', stars(180.0, .028, 14.0, 0), stars(520.0, .035, 3.0, 0))
    st = M(m, 'MULTIPLY', st, map_r(m, dz, .03, .25, 0, 1, True))
    # the aurora: two folded curtains across the northern sky. Their lower edge waves and folds (three scales of
    # noise), the rays running up them vary in width, spacing and brightness (the ray pattern is warped and two
    # sizes of rays are multiplied together, and they lean a little with height), the foot is a bright green seam,
    # and the tops fade softly through violet to a faint pink fringe. All noise works on the horizontal direction
    # (no seam) and drifts slowly over the film.
    hn = N(m, 'ShaderNodeVectorMath', _operation='NORMALIZE')
    hz = N(m, 'ShaderNodeCombineXYZ'); L(m, dx, hz.inputs[0]); L(m, dy, hz.inputs[1]); L(m, hz.outputs[0], hn.inputs[0])
    h = hn.outputs['Vector']
    _, hy, _ = xyz(m, h)
    drifting = []
    def n4(vec, scale, detail=2.0, w=0.0, rough=.5, rate=.01):
        nz = N(m, 'ShaderNodeTexNoise', Scale=scale, Detail=detail, Roughness=rough, _noise_dimensions='4D')
        L(m, vec, nz.inputs['Vector']); nz.inputs['W'].default_value = w
        drifting.append((nz, rate))
        return nz
    def vadd(a, b):
        n = N(m, 'ShaderNodeVectorMath', _operation='ADD'); L(m, a, n.inputs[0]); L(m, b, n.inputs[1]); return n.outputs[0]
    def vscale(a, k, centre=True):
        if centre:
            c_ = N(m, 'ShaderNodeVectorMath', _operation='SUBTRACT'); L(m, a, c_.inputs[0]); c_.inputs[1].default_value = (.5, .5, .5); a = c_.outputs[0]
        n = N(m, 'ShaderNodeVectorMath', _operation='SCALE'); L(m, a, n.inputs[0]); n.inputs['Scale'].default_value = k; return n.outputs[0]
    lift = N(m, 'ShaderNodeCombineXYZ'); L(m, M(m, 'MULTIPLY', dz, .1), lift.inputs[2])   # rays lean and meander with height
    base_n = n4(h, 1.1, 2.0, 0.0, rate=.004)
    fold_n = n4(h, 3.2, 1.0, 5.0, rate=.01)
    kink_n = n4(h, 9.0, 2.0, 7.0, rate=.025)
    patch = n4(h, 1.8, 2.0, 13.0, rate=.006)
    def curtain(b0, amp, height, k, seed):
        b = M(m, 'ADD', b0, M(m, 'ADD', M(m, 'MULTIPLY', M(m, 'SUBTRACT', base_n.outputs['Fac'], .5), amp),
                                     M(m, 'MULTIPLY', M(m, 'SUBTRACT', fold_n.outputs['Fac'], .5), amp * .45)))
        b = M(m, 'ADD', b, M(m, 'MULTIPLY', M(m, 'SUBTRACT', kink_n.outputs['Fac'], .5), .06))
        above = M(m, 'SUBTRACT', dz, b)
        # how tall this part of the curtain is
        tall = map_r(m, n4(h, 2.4, 1.0, 21.0 + seed, rate=.012).outputs['Fac'], .3, .7, .55 * height, 1.5 * height, True)
        tn = M(m, 'DIVIDE', M(m, 'MAXIMUM', above, 0), tall)                    # 0 at the foot, 1 at a typical top
        foot = map_r(m, above, -.012, .012, 0, 1, True)
        seam = M(m, 'ADD', 1, M(m, 'MULTIPLY', M(m, 'EXPONENT', M(m, 'MULTIPLY', tn, -9)), .9))   # the bright lower edge
        top = M(m, 'MULTIPLY', M(m, 'EXPONENT', M(m, 'MULTIPLY', tn, -1.1)), map_r(m, tn, .6, 2.6, 1, 0, True))
        # rays: a warped pattern, fine rays times broad bundles, each bundle its own brightness
        warp = vscale(n4(h, 2.6, 2.0, 31.0 + seed, rate=.015).outputs['Color'], .5)
        hw = vadd(vadd(h, warp), lift.outputs[0])
        fine = map_r(m, n4(hw, 36.0, 2.0, 40.0 + seed, .55, rate=.03).outputs['Fac'], .32, .68, 0, 1, True)
        broad = map_r(m, n4(hw, 10.0, 1.0, 50.0 + seed, rate=.02).outputs['Fac'], .3, .7, .2, 1, True)
        glow = map_r(m, n4(h, 4.5, 1.0, 60.0 + seed, rate=.01).outputs['Fac'], .3, .7, .35, 1.25, True)
        rays = M(m, 'MULTIPLY', M(m, 'ADD', .4, M(m, 'MULTIPLY', fine, .6)), M(m, 'MULTIPLY', broad, glow))
        i_ = M(m, 'MULTIPLY', M(m, 'MULTIPLY', M(m, 'MULTIPLY', foot, top), seam), rays)
        return M(m, 'MULTIPLY', i_, k), tn
    a1, t1 = curtain(.15, .3, .17, 1.0, 0)
    a2, t2 = curtain(.3, .38, .13, .5, 100)
    where = M(m, 'MULTIPLY', map_r(m, hy, -.35, .45, 0, 1, True), map_r(m, patch.outputs['Fac'], .38, .62, .15, 1.0, True))
    def tint(tn):
        """Green at the foot, teal, then violet, with a faint pink fringe at the very top."""
        rp = N(m, 'ShaderNodeValToRGB'); L(m, map_r(m, tn, 0, 2.2, 0, 1), rp.inputs['Fac'])
        el = rp.color_ramp.elements
        el[0].position = 0.0; el[0].color = (.12, 1.0, .45, 1)
        el[1].position = 1.0; el[1].color = (.85, .22, .6, 1)
        el.new(.2).color = (.05, .85, .5, 1)
        el.new(.45).color = (.4, .2, 1.0, 1)
        return rp.outputs['Color']
    def scaled(colr, k):
        n = N(m, 'ShaderNodeVectorMath', _operation='SCALE'); L(m, colr, n.inputs[0]); L(m, k, n.inputs['Scale']); return n.outputs[0]
    aurora = N(m, 'ShaderNodeVectorMath', _operation='ADD')
    L(m, scaled(tint(t1), M(m, 'MULTIPLY', a1, M(m, 'MULTIPLY', where, .5))), aurora.inputs[0])
    L(m, scaled(tint(t2), M(m, 'MULTIPLY', a2, M(m, 'MULTIPLY', where, .5))), aurora.inputs[1])
    for nzz, rate in drifting:
        w0 = nzz.inputs['W'].default_value
        keys(nt, f'nodes["{nzz.name}"].inputs[1].default_value', [1, 300], [(w0,), (w0 + rate * 300,)])
    col = N(m, 'ShaderNodeVectorMath', _operation='ADD'); L(m, grad.outputs['Color'], col.inputs[0]); L(m, aurora.outputs[0], col.inputs[1])
    col2 = N(m, 'ShaderNodeVectorMath', _operation='ADD'); L(m, col.outputs[0], col2.inputs[0])
    stv = N(m, 'ShaderNodeCombineXYZ'); [L(m, st, stv.inputs[i]) for i in range(3)]
    L(m, stv.outputs[0], col2.inputs[1])
    L(m, col2.outputs[0], bg.inputs['Color'])
    bg.inputs['Strength'].default_value = 1.0
    L(m, bg.outputs[0], out.inputs[0])
    # the moon, low in the south-east: cold light, long shadows, a rim on everything at the start
    sun = bpy.data.lights.new('Moon', 'SUN'); sun.energy = .45; sun.color = (.62, .74, 1.0); sun.angle = math.radians(.8)
    o = link(bpy.data.objects.new('Moon', sun))
    o.rotation_euler = Vector((-.55, .72, -.42)).to_track_quat('-Z', 'Y').to_euler()

# ---------- the camera ----------
CAM_KEYS = [  # frame, location, yaw (0 = looking north, + = turned left), pitch (+ = up), lens mm, focus m
    (1,   (3.9, 6.0, .85), 178, 3.0, 22, 30),
    (24,  (4.6, 6.6, 1.2), 172, 2.5, 22, 12),
    (38,  (5.4, 7.0, 1.55), 140, 3.0, 22, 6),
    (50,  (5.6, 7.2, 1.7), 88, 4.0, 22, 5),
    (64,  (5.8, 7.6, 2.0), 52, 4.5, 22, 7),
    (100, (6.8, 10.0, 4.2), 24, 1.0, 24, 16),
    (140, (11.0, 15.0, 11.5), 12, -4.5, 26, 60),
    (190, (19.0, 22.0, 22.0), 7, -4.5, 28, 150),
    (235, (23.0, 26.0, 27.5), 5, -3.2, 30, 240),
    (270, (24.0, 27.0, 28.5), 4.6, -2.8, 30, 250),
]

def lineside_lamp(x, y):
    """An old lamp on an iron post beside the line, near the camera: its warm light catches the engine's side
    and the steam as they rush past."""
    mb = MB()
    mb.cyl((x, y, 1.0), 'z', .05, 2.6, MAT['iron'], 12)
    mb.cyl((x, y, -.2), 'z', .14, .5, MAT['iron'], 16, r2=.07)
    mb.box(x - .02, x + .02, y - .02, y + .02, 2.25, 2.29, MAT['iron'])
    mb.box(x - .5, x + .02, y - .02, y + .02, 2.25, 2.29, MAT['iron'])
    lantern(mb, x - .45, y, 2.02, 1.3)
    mb.build('Lineside lamp', None, .004)
    roof_snow('Lineside lamp snow', None, x - .6, x - .3, y - .15, y + .15, 2.31, .06)
    point_light('Lineside lamp light', (x - .45, y, 2.0), 260, (1.0, .62, .3), .08)

def camera_move():
    cam = camera(CAM_KEYS[0][1], (0, -40, 1), lens=22)
    cam.data.sensor_fit = 'HORIZONTAL'; cam.data.sensor_width = 36
    cam.data.clip_start = .05; cam.data.clip_end = 12000
    cam.data.dof.use_dof = True; cam.data.dof.aperture_fstop = 4.0
    cam.rotation_mode = 'XYZ'
    for f, loc, yaw, pitch, lens, focus in CAM_KEYS:
        cam.location = loc; cam.keyframe_insert('location', frame=f)
        cam.rotation_euler = (math.radians(90 + pitch), 0, math.radians(yaw)); cam.keyframe_insert('rotation_euler', frame=f)
        cam.data.lens = lens; cam.data.keyframe_insert('lens', frame=f)
        cam.data.dof.focus_distance = focus; cam.data.dof.keyframe_insert('focus_distance', frame=f)
    shake(cam)                                                            # the ground shakes as the engine passes
    return cam

def shake(cam):
    """A small, quick tremble while the engine passes, eased in and out (added on top of the keys)."""
    act = cam.animation_data.action
    for path, idx, amp in (('location', 0, .012), ('location', 2, .016), ('rotation_euler', 0, .004), ('rotation_euler', 2, .005)):
        fc = act.fcurve_ensure_for_datablock(cam, path, index=idx)
        md = fc.modifiers.new('NOISE'); md.scale = 1.6; md.strength = amp * 2; md.phase = R.uniform(0, 50)
        md.use_restricted_range = True; md.frame_start = 22; md.frame_end = 125; md.blend_in = 12; md.blend_out = 45

def cam_path_points():
    pts = []
    for i in range(len(CAM_KEYS) - 1):
        a, b = Vector(CAM_KEYS[i][1]), Vector(CAM_KEYS[i + 1][1])
        for k in range(10): pts.append(tuple(a.lerp(b, k / 10)))
    pts.append(CAM_KEYS[-1][1])
    return pts

# ---------- compositing: a soft glow round the lamps and windows ----------
def glow_pass():
    try:
        tree = bpy.data.node_groups.new('Glow', 'CompositorNodeTree')
        s.compositing_node_group = tree
        rl = tree.nodes.new('CompositorNodeRLayers')
        gl = tree.nodes.new('CompositorNodeGlare')
        tree.interface.new_socket('Image', in_out='OUTPUT', socket_type='NodeSocketColor')
        go = tree.nodes.new('NodeGroupOutput')
        gl.inputs['Type'].default_value = 'Fog Glow'
        gl.inputs['Quality'].default_value = 'High'
        for name, v in (('Threshold', .6), ('Strength', .7), ('Size', .75), ('Saturation', 1.0)):
            if name in gl.inputs: gl.inputs[name].default_value = v
        tree.links.new(rl.outputs['Image'], gl.inputs['Image'])
        tree.links.new(gl.outputs[0], go.inputs[0])
        print('GLOW ok')
    except Exception as e:
        print('GLOW skipped', e)

# ---------- build ----------
def build():
    sky()
    lineside_lamp(2.9, 13.0)
    cam = camera_move()
    cam_path = []
    for f in range(FRAMES[0], FRAMES[1] + 1, 2):
        s.frame_set(f); cam_path.append(tuple(cam.matrix_world.translation))
    s.frame_set(1)
    eng, eng_wheels, rods = engine()
    ten, ten_wheels = tender()
    roots, wheel_sets = [eng, ten], [eng_wheels, ten_wheels]
    for n in range(1, 5):
        r, w = coach(n, last=(n == 4)); roots.append(r); wheel_sets.append(w)
    glow = animate_train(roots, wheel_sets, rods)
    the_line(glow)
    terrain(); loch_ice(); mountains()
    forest(cam_path)
    steam(); motes(); thrown_snow()
    snowfall(cam)
    for m in bpy.data.materials:
        if m.name not in ('Steam',): add_haze(m)
    return cam

# Run as a script, this builds the train film. Imported (by flight.py), it only lends its world: the line,
# the land, the loch, the mountains, the pines, the snow and the sky.
if __name__ == '__main__':
    cam = build()
    use_gpu()
    glow_pass()
    s.view_settings.exposure = float(A.get('exposure', 0.0))

    def write_json():
        path = os.path.join(HERE, '..', 'media', 'train.json')
        with open(path, 'w') as f: json.dump({'size': [1600, 900], 'fps': FPS}, f)
        print('JSON', path)

    if A.get('save'): write_json()
    finish('train', FRAMES, (1600, 900), preview_frame=80)
