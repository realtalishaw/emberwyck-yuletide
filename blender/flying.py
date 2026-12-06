"""The Flying class: the rider's gloved hands on the broom, the night sky over the flying pitch, and the snowy
pines that line the course.

Built and rendered in the cloud (see cloud.py), one piece at a time:

    MODAL_PROFILE=kalosa-lookbench uvx --python 3.12 modal run blender/cloud.py::build --script flying.py --args "--piece hands --save"
    MODAL_PROFILE=kalosa-lookbench uvx --python 3.12 modal run blender/cloud.py::render --piece fly-hands --frames 1,2,3,4

  --piece hands  out/fly-hands.blend  1920x1080, transparent. The rider's own view down the broom: the shaft rises
                 from the bottom centre and runs away to a carved, rounded head a little right of centre; two gloved
                 hands grip it (the left low by the bottom edge, the right further up), dark sleeves behind them.
                 Padded sports gloves: dark leather, padded knuckles, a strap and buckle at the wrist, stitching, and
                 a panel in the house colour on the back of each hand. Frames 1-4 are the four houses' colours
                 (emberhart, quillmoor, hearthwell, duskthorn). Cool moonlight from above left, a warm lantern rim
                 from below. Add --debug for three close-up check frames (5-7) of the hands from other angles.
  --piece runes  out/fly-runes.blend  the same camera and frame: only the band of carved runes on the shaft,
                 glowing pale gold (#ffe6a0) on black. Everything else is a holdout, so the runes are masked out
                 wherever a hand or sleeve covers them. The game screen-blends it over the hands.
  --piece sky    out/fly-sky.blend  6144x3072 equirectangular, from 4 m over the middle of the snowy pitch. Stars,
                 the aurora and the moon (train.py's night sky), snowy mountains all round, the school's castle with
                 its lit windows on a rise 1.15 km away toward -Y (the image's centre), and a frozen loch with pine
                 woods along its shores off to +X. Nothing stands within 330 m: the game draws the near ground.
  --piece pines  out/fly-pines.blend  512x1024, transparent, frames 1-4: four different snow-laden pines, each
                 alone, side-on at eye level (an orthographic camera), for camera-facing billboards.

Everything is made in code. The runes are drawn into a small image (made-up runes, no real alphabet) that both
carves the wood (bump) and lights the glow pass.
"""
import os, sys, random, json, tempfile
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from lib import *
from mathutils import noise
import numpy as np

A = args()
PIECE = A.get('piece', 'hands')
HOUSES = [('emberhart', '#e2553f'), ('quillmoor', '#5b93f0'), ('hearthwell', '#e8b93e'), ('duskthorn', '#a56be0')]
RUNE_GOLD = '#ffe6a0'
MOON_COL = (.62, .74, 1.0)

def lin(h):
    h = h.lstrip('#'); out = []
    for i in (0, 2, 4):
        c = int(h[i:i + 2], 16) / 255
        out.append(c / 12.92 if c <= .04045 else ((c + .055) / 1.055) ** 2.4)
    return tuple(out)

def sstep(a, b, x):
    t = max(0.0, min(1.0, (x - a) / (b - a)))
    return t * t * (3 - 2 * t)

# ---------- node helpers (as in train.py) ----------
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

def V3(m, op, a, b=None):
    n = m.node_tree.nodes.new('ShaderNodeVectorMath'); n.operation = op
    for i, v in enumerate((a, b)):
        if v is None: continue
        if isinstance(v, tuple): n.inputs[i].default_value = v
        else: L(m, v, n.inputs[i])
    return n.outputs['Value'] if op in ('DOT_PRODUCT', 'LENGTH', 'DISTANCE') else n.outputs['Vector']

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

def coords(m, kind='Object'): return N(m, 'ShaderNodeTexCoord').outputs[kind]

def xyz(m, v):
    n = N(m, 'ShaderNodeSeparateXYZ'); L(m, v, n.inputs[0])
    return n.outputs['X'], n.outputs['Y'], n.outputs['Z']

def comb(m, x, y, z):
    n = N(m, 'ShaderNodeCombineXYZ')
    for i, v in enumerate((x, y, z)):
        if isinstance(v, (int, float)): n.inputs[i].default_value = v
        else: L(m, v, n.inputs[i])
    return n.outputs[0]

def bump_from(m, height, strength=.3, dist=.01):
    b = N(m, 'ShaderNodeBump'); b.inputs['Strength'].default_value = strength; b.inputs['Distance'].default_value = dist
    L(m, height, b.inputs['Height']); L(m, b.outputs['Normal'], P(m).inputs['Normal'])
    return b

def keys(idb, path, frames, rows, interp='CONSTANT'):
    """Key a property at many frames. rows: one tuple per frame."""
    ad = idb.animation_data or idb.animation_data_create()
    if ad.action is None: ad.action = bpy.data.actions.new(idb.name + ' keys')
    for k in range(len(rows[0])):
        fc = ad.action.fcurve_ensure_for_datablock(idb, path, index=k)
        fc.keyframe_points.add(len(frames))
        fc.keyframe_points.foreach_set('co', [c_ for f, r in zip(frames, rows) for c_ in (f, r[k])])
        for kp in fc.keyframe_points: kp.interpolation = interp
        fc.update()

def holdout_mat():
    m = bpy.data.materials.new('Holdout'); m.use_nodes = True
    nt = m.node_tree; nt.nodes.clear()
    o = nt.nodes.new('ShaderNodeOutputMaterial'); h = nt.nodes.new('ShaderNodeHoldout')
    nt.links.new(h.outputs[0], o.inputs['Surface'])
    return m

def sun(name, frm, energy, color=MOON_COL, angle=1.2):
    l = bpy.data.lights.new(name, 'SUN'); l.energy = energy; l.color = color; l.angle = math.radians(angle)
    o = link(bpy.data.objects.new(name, l))
    o.rotation_euler = (-Vector(frm).normalized()).to_track_quat('-Z', 'Y').to_euler()
    return o

# ---------- mesh helpers ----------
class Geo:
    """Vertices and faces gathered from many small parts, made into one object at the end."""
    def __init__(self): self.V, self.F, self.MI = [], [], []
    def add(self, vf, mi=0):
        V, F = vf; b = len(self.V)
        self.V += [Vector(v) for v in V]; self.F += [tuple(i + b for i in f) for f in F]; self.MI += [mi] * len(F)
        return self
    def merge(self, g):
        b = len(self.V); self.V += g.V; self.F += [tuple(i + b for i in f) for f in g.F]; self.MI += g.MI
        return self
    def xf(self, mtx):
        self.V = [mtx @ v for v in self.V]; return self

def mesh_obj(name, V, F, mats=(), mi=None, smooth=True, subd=0, uvs=None, recalc=True):
    me = bpy.data.meshes.new(name)
    me.from_pydata([tuple(v) for v in V], [], [tuple(f) for f in F]); me.update()
    if uvs is not None:
        uvl = me.uv_layers.new(name='UVMap')
        vi = [0] * len(me.loops); me.loops.foreach_get('vertex_index', vi)
        uvl.data.foreach_set('uv', [c for i in vi for c in uvs[i]])
    if recalc:
        bm = bmesh.new(); bm.from_mesh(me)
        bmesh.ops.recalc_face_normals(bm, faces=bm.faces[:])
        bm.to_mesh(me); bm.free()
    for m_ in mats: me.materials.append(m_)
    if mi is not None: me.polygons.foreach_set('material_index', mi)
    me.polygons.foreach_set('use_smooth', [smooth] * len(me.polygons))
    me.update()
    o = link(bpy.data.objects.new(name, me))
    if subd: modifier(o, 'SUBSURF', levels=1, render_levels=subd)
    return o

def geo_obj(name, g, mats, subd=0, smooth=True):
    return mesh_obj(name, g.V, g.F, mats, g.MI, smooth, subd)

def tube(rings, n=16, cap0=True, cap1=True):
    """A tube through elliptical rings (centre, side, up, rx, ry), closed with rounded caps."""
    rr = list(rings)
    def end(i0, i1):
        c, sd, up, rx, ry = rr[i0]; t = (rr[i0][0] - rr[i1][0]).normalized(); r = (rx + ry) / 2
        return [(c + t * r * .42, sd, up, rx * .9, ry * .9), (c + t * r * .78, sd, up, rx * .6, ry * .6)], c + t * r * .96
    pre, post, p0, p1 = [], [], None, None
    if cap0: pre, p0 = end(0, 1); pre = pre[::-1]
    if cap1: post, p1 = end(len(rr) - 1, len(rr) - 2)
    allr = pre + rr + post
    V, F = [], []
    if p0 is not None: V.append(p0)
    base = len(V)
    for (c, sd, up, rx, ry) in allr:
        for k in range(n):
            a = 2 * math.pi * k / n
            V.append(c + sd * (rx * math.cos(a)) + up * (ry * math.sin(a)))
    for j in range(len(allr) - 1):
        for k in range(n):
            a_ = base + j * n + k; b_ = base + j * n + (k + 1) % n
            F.append((a_, b_, b_ + n, a_ + n))
    if p0 is not None:
        for k in range(n): F.append((0, base + (k + 1) % n, base + k))
    if p1 is not None:
        V.append(p1); pi = len(V) - 1; last = base + (len(allr) - 1) * n
        for k in range(n): F.append((last + k, last + (k + 1) % n, pi))
    return V, F

def ring_loop(rings, n):
    """A closed loop of rings (a torus of any profile)."""
    V, F = [], []
    for (c, sd, up, rx, ry) in rings:
        for k in range(n):
            a = 2 * math.pi * k / n
            V.append(c + sd * (rx * math.cos(a)) + up * (ry * math.sin(a)))
    m_ = len(rings)
    for j in range(m_):
        j2 = (j + 1) % m_
        for k in range(n): F.append((j * n + k, j * n + (k + 1) % n, j2 * n + (k + 1) % n, j2 * n + k))
    return V, F

def loop_tube(pts, centre, rad, n=8):
    """A thin round tube along a closed loop of points (piping, a rim)."""
    rings = []
    for i in range(len(pts)):
        t = (pts[(i + 1) % len(pts)] - pts[i - 1]).normalized()
        out = pts[i] - centre; out = (out - t * out.dot(t)).normalized()
        sd = t.cross(out).normalized()
        rings.append((pts[i], sd, out, rad, rad))
    return ring_loop(rings, n)

def sgnpow(x, e): return math.copysign(abs(x) ** e, x)

def pillow(c, ax, ay, az, hx, hy, hz, e=.5, nu=16, nv=10, jitter=0.0, seed=0.0):
    """A rounded box (a superellipsoid): pads, a strap tongue, snow lumps (e=1 makes an ellipsoid)."""
    V, F = [c - az * hz], []
    for j in range(1, nv):
        v = -math.pi / 2 + math.pi * j / nv
        cv, sv = math.cos(v), math.sin(v)
        for i in range(nu):
            u = -math.pi + 2 * math.pi * i / nu
            x, y, z = hx * sgnpow(cv, e) * sgnpow(math.cos(u), e), hy * sgnpow(cv, e) * sgnpow(math.sin(u), e), hz * sgnpow(sv, e)
            k = 1.0
            if jitter: k += jitter * noise.noise((math.cos(u) * 1.7 + seed, math.sin(u) * 1.7, sv * 1.7))
            V.append(c + ax * (x * k) + ay * (y * k) + az * (z * k))
    V.append(c + az * hz)
    for i in range(nu): F.append((0, 1 + (i + 1) % nu, 1 + i))
    for j in range(nv - 2):
        for i in range(nu):
            a_ = 1 + j * nu + i; b_ = 1 + j * nu + (i + 1) % nu
            F.append((a_, b_, b_ + nu, a_ + nu))
    top = len(V) - 1; last = 1 + (nv - 2) * nu
    for i in range(nu): F.append((last + i, last + (i + 1) % nu, top))
    return V, F

def box(c, ax, ay, az, hx, hy, hz):
    V = [c + ax * (hx * sx) + ay * (hy * sy) + az * (hz * sz) for sz in (-1, 1) for sy in (-1, 1) for sx in (-1, 1)]
    F = [(0, 2, 3, 1), (4, 5, 7, 6), (0, 1, 5, 4), (2, 6, 7, 3), (0, 4, 6, 2), (1, 3, 7, 5)]
    return V, F

def dashes(path, nrm, spacing=.0042, dash=.0027, rad=.00055):
    """Stitches: short thread dashes along a path lying on a surface (nrm: the surface normal at each point)."""
    g = Geo()
    acc = [0.0]
    for i in range(1, len(path)): acc.append(acc[-1] + (path[i] - path[i - 1]).length)
    total = acc[-1]; k = 0; s_ = spacing / 2
    while s_ < total - dash / 2:
        while acc[k + 1] < s_: k += 1
        t = (s_ - acc[k]) / max(1e-9, acc[k + 1] - acc[k])
        p = path[k].lerp(path[k + 1], t); nn = nrm[k].lerp(nrm[k + 1], t).normalized()
        tg = (path[k + 1] - path[k]).normalized(); b = tg.cross(nn).normalized()
        c = p + nn * (rad * .35)
        V = [c - tg * dash / 2]
        for q in (-.25, .25):
            for (x, y) in ((1, 0), (0, 1), (-1, 0), (0, -1)):
                V.append(c + tg * (dash * q) + b * (rad * x) + nn * (rad * .75 * y))
        V.append(c + tg * dash / 2)
        F = [(0, 1 + (i + 1) % 4, 1 + i) for i in range(4)] + \
            [(1 + i, 1 + (i + 1) % 4, 5 + (i + 1) % 4, 5 + i) for i in range(4)] + \
            [(9, 5 + i, 5 + (i + 1) % 4) for i in range(4)]
        g.add((V, F)); s_ += spacing
    return g

# =====================================================================================================
# THE HANDS ON THE BROOM
# =====================================================================================================
W_, H_ = 1920, 1080
LENS, SENSOR = 24.0, 36.0
FPX = LENS / SENSOR * W_                     # focal length in pixels
PITCH = math.radians(16)                     # the rider looks a little down
D_E = .34                                    # how far ahead the shaft enters at the bottom of the frame (m)
TIP_PX = (1085.0, 462.0)                     # where the broom's head ends (57% up the frame, a little right)
RS = .0212                                   # shaft radius
U = Vector((0, math.cos(PITCH), math.sin(PITCH)))       # world up, in camera space (camera at the origin)
RT = Vector((1, 0, 0))
FH = Vector((0, math.sin(PITCH), -math.cos(PITCH)))     # level forward
NEAR_S, FAR_S = .062, .322                   # where the hands grip, metres along the shaft from the bottom edge
R0, R1 = .165, .272                          # the band of runes between them

def shaft_line():
    """The shaft: level in the world, entering at the bottom centre at depth D_E, ending at TIP_PX."""
    E = Vector((0, -(H_ / 2) / FPX * D_E, -D_E))
    ky = (H_ / 2 - TIP_PX[1]) / FPX; kx = (TIP_PX[0] - W_ / 2) / FPX
    t = D_E * ((H_ / 2) / FPX + ky) / (math.sin(PITCH) - ky * math.cos(PITCH))
    ax = kx * (D_E + t * math.cos(PITCH)) / t
    return E, E + Vector((ax, math.sin(PITCH), -math.cos(PITCH))) * t

E0, TIP = shaft_line()
AX = (TIP - E0).normalized(); LEN = (TIP - E0).length
UO = (U - AX * U.dot(AX)).normalized()       # up, square to the shaft
RO = AX.cross(UO).normalized()               # to the rider's right, square to the shaft
def on_shaft(s_): return E0 + AX * s_

# ---------- the runes ----------
IMG_U, IMG_V = 1024, 1024                    # round the shaft x along the band

def glyph(rr):
    """One made-up rune in a unit box (x across -1..1, y along 0..1): a stave and two or three marks."""
    S_ = [[(0, 0), (0, 1)]]
    pool = ['up_r', 'up_l', 'chev', 'bar', 'hook', 'diamond', 'cross', 'fork', 'twin', 'down_r']
    for p in rr.sample(pool, rr.choice((2, 2, 3))):
        y = rr.choice((.22, .38, .55, .7))
        if p == 'up_r': S_.append([(0, y), (.95, y + .26)])
        elif p == 'up_l': S_.append([(0, y), (-.95, y + .26)])
        elif p == 'down_r': S_.append([(0, y + .2), (.9, y - .06)])
        elif p == 'chev': S_.append([(-.9, y - .06), (0, y + .2), (.9, y - .06)])
        elif p == 'bar': S_.append([(-.75, y), (.75, y)])
        elif p == 'hook': S_.append([(0, 1), (.78, .84), (.78, .62)])
        elif p == 'diamond': S_.append([(0, y - .16), (.55, y), (0, y + .16), (-.55, y), (0, y - .16)])
        elif p == 'cross': S_ += [[(-.8, y - .13), (.8, y + .13)], [(-.8, y + .13), (.8, y - .13)]]
        elif p == 'fork': S_.append([(-.9, 1), (0, .8), (.9, 1)])
        elif p == 'twin': S_ = [[(-.55, 0), (-.55, 1)], [(.55, 0), (.55, 1)]] + S_[1:]
    return S_

def rune_image():
    """The carving's depth (1 at the bottom of a V-cut groove), round the shaft (u) by along the band (v)."""
    band = R1 - R0; circ = 2 * math.pi * RS
    am = ((np.arange(IMG_U) + .5) / IMG_U - .5) * circ        # metres round the shaft from its top line
    bm = (np.arange(IMG_V) + .5) / IMG_V * band                # metres along the band
    AA, BB = np.meshgrid(am, bm)
    Hh = np.zeros((IMG_V, IMG_U), np.float32)
    hw = .0008                                                 # half width of a groove
    def seg(p, q, w=hw):
        (a0, b0), (a1, b1) = p, q
        i0 = max(0, int((min(a0, a1) - 2 * w) / circ * IMG_U + IMG_U / 2)); i1 = min(IMG_U, int((max(a0, a1) + 2 * w) / circ * IMG_U + IMG_U / 2) + 2)
        j0 = max(0, int((min(b0, b1) - 2 * w) / band * IMG_V)); j1 = min(IMG_V, int((max(b0, b1) + 2 * w) / band * IMG_V) + 2)
        if i1 <= i0 or j1 <= j0: return
        sa, sb = AA[j0:j1, i0:i1], BB[j0:j1, i0:i1]
        da, db = a1 - a0, b1 - b0; l2 = da * da + db * db + 1e-12
        t = np.clip(((sa - a0) * da + (sb - b0) * db) / l2, 0, 1)
        d = np.hypot(sa - a0 - t * da, sb - b0 - t * db)
        Hh[j0:j1, i0:i1] = np.maximum(Hh[j0:j1, i0:i1], np.clip(1 - d / w, 0, 1))
    def poly(pts, w=hw):
        for p, q in zip(pts, pts[1:]): seg(p, q, w)
    rr = random.Random(77)
    n_g = 4; pitch = band / n_g; GW, GL = .0135, .021
    for k in range(n_g):
        bc = (k + .5) * pitch
        for stroke in glyph(rr):
            poly([(x * GW / 2, bc - GL / 2 + y * GL) for x, y in stroke])
        if k: poly([(0, k * pitch - .0017), (.0012, k * pitch), (0, k * pitch + .0017), (-.0012, k * pitch), (0, k * pitch - .0017)], hw * .8)
    side = GW / 2 + .0029
    for sg in (-1, 1): seg((sg * side, .0045), (sg * side, band - .0045), hw * .8)
    for b in (.0012, .0040, band - .0040, band - .0012): seg((-circ / 2 - .001, b), (circ / 2 + .001, b), hw * .8)
    rgba = np.ones((IMG_V, IMG_U, 4), np.float32); rgba[..., 0] = rgba[..., 1] = rgba[..., 2] = Hh
    img = bpy.data.images.new('Rune carving tmp', IMG_U, IMG_V, alpha=False)
    img.colorspace_settings.name = 'Non-Color'
    img.pixels.foreach_set(rgba.ravel()); img.update()
    path = os.path.join(tempfile.gettempdir(), 'fly-rune-carving.png')
    img.filepath_raw = path; img.file_format = 'PNG'; img.save()
    bpy.data.images.remove(img)
    img = bpy.data.images.load(path); img.name = 'Rune carving'
    img.colorspace_settings.name = 'Non-Color'; img.pack()
    return img

def rune_depth(m, img):
    uv = N(m, 'ShaderNodeUVMap'); uv.uv_map = 'UVMap'
    it = N(m, 'ShaderNodeTexImage'); it.image = img; it.extension = 'CLIP'; it.interpolation = 'Cubic'
    L(m, uv.outputs['UV'], it.inputs['Vector'])
    return it.outputs['Color']

# ---------- materials ----------
HOUSE_NODES = []                              # (node, brightness) keyed to each house's colour, frame by frame
def house_rgb(m, k=1.0):
    n = N(m, 'ShaderNodeRGB'); n.outputs[0].default_value = (*lin(HOUSES[0][1]), 1); HOUSE_NODES.append((n, k))
    return n.outputs[0]

def wood_material(img):
    """Dark polished wood: long flame-like grain where the turned shaft cuts the growth rings, a deep clear
    polish, and the runes cut into it with a little worn gold leaf left in the grooves."""
    m = mat('Broom wood', (.05, .022, .01), .3, coat=.7, coat_roughness=.06)
    x, y, z = xyz(m, coords(m))
    rings = N(m, 'ShaderNodeTexWave', Scale=1.0, Distortion=4.0, Detail=3.0, _wave_type='RINGS')
    L(m, comb(m, M(m, 'MULTIPLY', M(m, 'ADD', x, .05), 26), M(m, 'MULTIPLY', y, 26), M(m, 'MULTIPLY', z, 1.2)), rings.inputs['Vector'])
    fibre = N(m, 'ShaderNodeTexNoise', Scale=1.0, Detail=8.0, Roughness=.6)
    L(m, comb(m, M(m, 'MULTIPLY', x, 700), M(m, 'MULTIPLY', y, 700), M(m, 'MULTIPLY', z, 18)), fibre.inputs['Vector'])
    blot = N(m, 'ShaderNodeTexNoise', Scale=9.0, Detail=4.0); L(m, coords(m), blot.inputs['Vector'])
    grain = M(m, 'ADD', M(m, 'MULTIPLY', rings.outputs['Fac'], .65), M(m, 'MULTIPLY', fibre.outputs['Fac'], .35))
    col = mixc(m, map_r(m, grain, .25, .85, 0, 1, True), (.022, .008, .0035), (.105, .046, .018))
    col = mixc(m, M(m, 'MULTIPLY', blot.outputs['Fac'], .4), col, (.05, .02, .008))
    h = rune_depth(m, img)
    groove = map_r(m, h, .1, .55, 0, 1, True)
    col = mixc(m, M(m, 'MULTIPLY', groove, .85), col, (.36, .23, .075))
    L(m, col, P(m).inputs['Base Color'])
    L(m, M(m, 'MULTIPLY', groove, .55), P(m).inputs['Metallic'])
    L(m, M(m, 'ADD', .26, M(m, 'ADD', M(m, 'MULTIPLY', groove, .14), M(m, 'MULTIPLY', fibre.outputs['Fac'], .08))), P(m).inputs['Roughness'])
    L(m, M(m, 'SUBTRACT', 1, M(m, 'MULTIPLY', groove, .9)), P(m).inputs['Coat Weight'])
    bump_from(m, M(m, 'SUBTRACT', M(m, 'MULTIPLY', grain, .06), h), .9, .0008)
    return m

def rune_glow_material(img):
    m = bpy.data.materials.new('Rune glow'); m.use_nodes = True
    nt = m.node_tree; nt.nodes.clear()
    out = nt.nodes.new('ShaderNodeOutputMaterial')
    mask = map_r(m, rune_depth(m, img), .22, .6, 0, 1, True)
    em = N(m, 'ShaderNodeEmission'); em.inputs['Color'].default_value = (*lin(RUNE_GOLD), 1); em.inputs['Strength'].default_value = 1.0
    ho = N(m, 'ShaderNodeHoldout')
    mx = N(m, 'ShaderNodeMixShader'); L(m, mask, mx.inputs[0]); L(m, ho.outputs[0], mx.inputs[1]); L(m, em.outputs[0], mx.inputs[2])
    L(m, mx.outputs[0], out.inputs['Surface'])
    return m

def leather(name, col, rough=.5, coat=.2):
    """Soft glove leather: a fine pebbled grain, a little sheen, uneven from the wear of the grip."""
    m = mat(name, col, rough, coat=coat, coat_roughness=.3, sheen=.15)
    try: P(m).inputs['Sheen Tint'].default_value = (.62, .68, .85, 1)
    except KeyError: pass
    co = coords(m)
    vo = N(m, 'ShaderNodeTexVoronoi', Scale=700.0); L(m, co, vo.inputs['Vector'])
    nz = N(m, 'ShaderNodeTexNoise', Scale=150.0, Detail=6.0); L(m, co, nz.inputs['Vector'])
    big = N(m, 'ShaderNodeTexNoise', Scale=16.0, Detail=3.0); L(m, co, big.inputs['Vector'])
    L(m, mixc(m, big.outputs['Fac'], tuple(c * .6 for c in col), tuple(c * 1.6 for c in col)), P(m).inputs['Base Color'])
    L(m, map_r(m, nz.outputs['Fac'], .3, .7, rough - .1, rough + .12), P(m).inputs['Roughness'])
    bump_from(m, M(m, 'ADD', M(m, 'MULTIPLY', vo.outputs['Distance'], .7), M(m, 'MULTIPLY', nz.outputs['Fac'], .3)), .35, .0004)
    return m

def panel_material():
    """The house panel on the back of the hand: a semi-gloss coloured leather with a patch of vent holes."""
    m = mat('Glove house panel', (.6, .1, .08), .34, coat=.4, coat_roughness=.16, sheen=.2)
    hc = house_rgb(m)
    uv = N(m, 'ShaderNodeUVMap'); uv.uv_map = 'UVMap'
    u, v, _ = xyz(m, uv.outputs['UV'])
    cell = V3(m, 'SUBTRACT', V3(m, 'FRACTION', V3(m, 'MULTIPLY', uv.outputs['UV'], (7.0, 9.0, 1.0))), (.5, .5, 0.0))
    dots = M(m, 'LESS_THAN', V3(m, 'LENGTH', cell), .2)
    zone = M(m, 'MULTIPLY', M(m, 'MULTIPLY', M(m, 'GREATER_THAN', v, .52), M(m, 'LESS_THAN', v, .9)),
             M(m, 'MULTIPLY', M(m, 'GREATER_THAN', u, .2), M(m, 'LESS_THAN', u, .8)))
    holes = M(m, 'MULTIPLY', dots, zone)
    nz = N(m, 'ShaderNodeTexNoise', Scale=220.0, Detail=5.0); L(m, coords(m), nz.inputs['Vector'])
    L(m, mixc(m, M(m, 'MULTIPLY', holes, .85), hc, (.008, .008, .01)), P(m).inputs['Base Color'])
    bump_from(m, M(m, 'SUBTRACT', M(m, 'MULTIPLY', nz.outputs['Fac'], .15), holes), .6, .0005)
    return m

def thread_material(name, house=False):
    m = mat(name, (.6, .56, .48), .7, sheen=.4)
    if house: L(m, house_rgb(m, 1.1), P(m).inputs['Base Color'])
    return m

def wool(name, col, sheen=.8):
    """Robe wool: a soft sheen at grazing angles and a fine twill."""
    m = mat(name, col, .88, sheen=sheen)
    for k, v in (('Sheen Roughness', .45), ('Sheen Tint', (.55, .6, .85, 1))):
        try: P(m).inputs[k].default_value = v
        except KeyError: pass
    co = coords(m)
    tw = N(m, 'ShaderNodeTexWave', Scale=1.0, Distortion=.5, _bands_direction='DIAGONAL'); L(m, V3(m, 'MULTIPLY', co, (1400.0, 1400.0, 1400.0)), tw.inputs['Vector'])
    nz = N(m, 'ShaderNodeTexNoise', Scale=40.0, Detail=6.0); L(m, co, nz.inputs['Vector'])
    L(m, mixc(m, nz.outputs['Fac'], tuple(c * .75 for c in col), tuple(c * 1.35 for c in col)), P(m).inputs['Base Color'])
    bump_from(m, M(m, 'ADD', M(m, 'MULTIPLY', tw.outputs['Fac'], .15), nz.outputs['Fac']), .25, .0005)
    return m

def brass(name='Brass', col=(.86, .62, .32), rough=.28):
    m = mat(name, col, rough, 1.0)
    nz = N(m, 'ShaderNodeTexNoise', Scale=400.0, Detail=6.0); L(m, coords(m), nz.inputs['Vector'])
    L(m, map_r(m, nz.outputs['Fac'], .3, .7, rough - .1, rough + .15), P(m).inputs['Roughness'])
    return m

# ---------- the broom ----------
def shaft_r(s_, phi):
    """The shaft's radius: a gentle taper, a brass-bound collar of three rings, a carved neck, and a fluted,
    rounded head."""
    base = RS * (1 - .08 * max(0.0, s_) / LEN)
    d = LEN - s_
    if d > .136: return base
    if d > .104:
        x = d - .104
        return base + .0012 + .0026 * sum(math.exp(-((x - c) / .0026) ** 2) for c in (.005, .016, .027))
    if d > .074: return .0178 + (base - .0178) * sstep(.074, .104, d)
    if d > .030: r = .0300 + (.0178 - .0300) * sstep(.030, .074, d)
    else: r = .0300 * math.sqrt(max(0.0, 1 - ((.030 - d) / .030) ** 2))
    if .006 < d < .07:
        w = math.sin(math.pi * (d - .006) / .064)
        r *= 1 - .075 * w * (.5 + .5 * math.cos(10 * phi)) ** 6
    return r

def broom(img, mats):
    S = []
    s_ = -.38
    while s_ < LEN - .14: S.append(s_); s_ += .006
    s_ = LEN - .14
    while s_ < LEN - .03: S.append(s_); s_ += .0012
    for k in range(25): S.append(LEN - .03 + .03 * math.sin(math.pi / 2 * k / 24))
    n = 96
    V, UV, F, MI = [], [], [], []
    for s_ in S[:-1]:
        for i in range(n + 1):
            phi = -math.pi + 2 * math.pi * i / n
            r = shaft_r(s_, phi)
            V.append(Vector((r * math.sin(phi), r * math.cos(phi), s_)))
            UV.append((i / n, (s_ - R0) / (R1 - R0)))
    V.append(Vector((0, 0, LEN))); UV.append((.5, (LEN - R0) / (R1 - R0)))
    rows = len(S) - 1
    for j in range(rows - 1):
        d = LEN - (S[j] + S[j + 1]) / 2
        for i in range(n):
            a_ = j * (n + 1) + i
            F.append((a_, a_ + n + 1, a_ + n + 2, a_ + 1)); MI.append(1 if .104 < d < .136 else 0)
    last = (rows - 1) * (n + 1)
    for i in range(n): F.append((last + i, len(V) - 1, last + i + 1)); MI.append(0)
    o = mesh_obj('Broom shaft', V, F, mats, MI, True, 0, UV)
    xs = UO.cross(AX)
    o.matrix_world = Matrix(((xs.x, UO.x, AX.x, E0.x), (xs.y, UO.y, AX.y, E0.y), (xs.z, UO.z, AX.z, E0.z), (0, 0, 0, 1)))
    return o

# ---------- a gloved hand ----------
# Hand space: the grip's axis is the x axis through the origin; z is the back of the hand; the fingers curl
# round the shaft from the back of the hand (angle 0) forward and under. Built as a right hand with the little
# finger toward the broom's head (the hand comes in from the right, palm down); the left hand is its mirror.
FINGERS = [  # knuckle x along the grip, finger radius, phalanx lengths, knuckle angle round the shaft (degrees)
    (-.0305, .0099, (.044, .026, .022), 34.0),   # index
    (-.0100, .0103, (.048, .030, .024), 30.0),   # middle
    (.0102, .0098, (.045, .028, .023), 31.0),    # ring
    (.0295, .0088, (.036, .021, .020), 37.0)]    # little
ALPHA = math.radians(40)                     # the palm lies across the shaft on a diagonal
HELIX = .28                                  # the fingers wind a little forward as they wrap (a diagonal grip)
GAP = .0012

def polar(x, R, th): return Vector((x, R * math.sin(th), R * math.cos(th)))
def radial(p): return Vector((0, p.y, p.z)).normalized()
def frame_ring(p, t, up_hint, rx, ry):
    sd = t.cross(up_hint).normalized(); up = sd.cross(t).normalized()
    return (p, sd, up, rx, ry)

class Hand:
    """One gloved hand, built in hand space, then placed (mtx may mirror it) and given its cuff and sleeve."""
    def __init__(self):
        self.glove, self.pads, self.panel, self.panel_uv = Geo(), Geo(), Geo(), []
        self.thread, self.mcps = Geo(), []
        self.fingers()
        self.palm()
        self.thumb()
        self.panel_patch()

    def fingers(self):
        for x, fr, Ls, th0 in FINGERS:
            D = RS + fr + GAP
            Rj = [math.sqrt(D * D + (Ls[0] / 2) ** 2), math.sqrt(D * D + ((Ls[0] + Ls[1]) / 4) ** 2),
                  math.sqrt(D * D + ((Ls[1] + Ls[2]) / 4) ** 2), D + .0006]
            th = [math.radians(th0)]
            for k in range(3):
                Ra, Rb, Lk = Rj[k], Rj[k + 1], Ls[k]
                th.append(th[-1] + math.acos(max(-1.0, min(1.0, (Ra * Ra + Rb * Rb - Lk * Lk) / (2 * Ra * Rb)))))
            arc = [0.0, Ls[0], Ls[0] + Ls[1], Ls[0] + Ls[1] + Ls[2]]
            J = [polar(x * (1 - .06 * k) + HELIX * arc[k], Rj[k], th[k]) for k in range(4)]   # tips gather a little
            self.mcps.append(J[0])
            dr = [(J[k + 1] - J[k]).normalized() for k in range(3)]
            def ring(p, t, k): return frame_ring(p, t, radial(p), fr * k, fr * .9 * k)
            rings = [ring(J[0] - dr[0] * .014, dr[0], 1.04), ring(J[0], dr[0], 1.08), ring((J[0] + J[1]) / 2, dr[0], .96),
                     ring(J[1], (dr[0] + dr[1]).normalized(), 1.1), ring((J[1] + J[2]) / 2, dr[1], .94),
                     ring(J[2], (dr[1] + dr[2]).normalized(), 1.03), ring((J[2] + J[3]) / 2, dr[2], .95), ring(J[3], dr[2], .92)]
            self.glove.add(tube(rings, 16, cap0=False, cap1=True))
            # the padded knuckle
            up0 = radial(J[0])
            sd0 = dr[0].cross(up0).normalized()
            self.pads.add(pillow(J[0] + up0 * (fr * .99 + .0030) - dr[0] * .004, sd0, dr[0], up0, fr * .96, .0078, .0034, .85))

    def palm_ring(self, v):
        Mc = sum(self.mcps, Vector()) / 4
        up_m = radial(Mc)
        d = Vector((math.sin(ALPHA), math.cos(ALPHA), -.12)).normalized()
        Wc = Mc - d * .092
        c = Wc.lerp(Mc - up_m * .002, v) + Vector((0, 0, 1)) * (.004 * math.sin(math.pi * v))
        sd = Vector((math.cos(ALPHA), -math.sin(ALPHA), 0)).lerp(Vector((1, 0, 0)), sstep(0, 1, v)).normalized()
        up = Vector((0, 0, 1)).lerp(up_m, v * v).normalized()
        up = (up - d * up.dot(d)).normalized()
        sd = (sd - up * sd.dot(up)).normalized()
        return (c, sd, up, .031 + .0145 * sstep(0, .8, v), .019 - .0055 * v)

    def palm(self):
        self.glove.add(tube([self.palm_ring(v) for v in (0.0, .2, .42, .64, .84, 1.0)], 20, cap0=False, cap1=True))
        self.wrist = self.palm_ring(0.0)
        # a moulded knuckle guard across the four knuckles, under their separate pads
        a, b = self.mcps[0], self.mcps[3]
        Mc = sum(self.mcps, Vector()) / 4; up = radial(Mc)
        ax = (b - a).normalized(); ay = up.cross(ax).normalized()
        self.pads.add(pillow(Mc + up * .0108 - ay * .0045, ax, ay, up, (b - a).length / 2 + .011, .0125, .0047, .7, 20, 10))

    def thumb(self):
        J = [Vector((-.031, -.044, .028)), polar(-.046, .041, math.radians(-75)), polar(-.044, .047, math.radians(-122)),
             polar(-.038, .0495, math.radians(-160))]
        tr = .0118
        dr = [(J[k + 1] - J[k]).normalized() for k in range(3)]
        def ring(p, t, k, up=None): return frame_ring(p, t, up or radial(p), tr * k, tr * .9 * k)
        rings = [ring(J[0], dr[0], 1.2, Vector((0, 0, 1))), ring((J[0] + J[1]) / 2, dr[0], 1.15), ring(J[1], (dr[0] + dr[1]).normalized(), 1.02),
                 ring((J[1] + J[2]) / 2, dr[1], 1.0), ring(J[2], (dr[1] + dr[2]).normalized(), .98), ring((J[2] + J[3]) / 2, dr[2], .94), ring(J[3], dr[2], .88)]
        self.glove.add(tube(rings, 16, cap0=False, cap1=True))
        c = (J[1] + J[2]) / 2; up = radial(c)
        self.pads.add(pillow(c + up * (tr * .92 + .003), dr[1].cross(up).normalized(), dr[1], up, tr * .85, .012, .0035, .5, 12, 8))

    def panel_pt(self, un, vn, off):
        c, sd, up, rx, ry = self.palm_ring(.15 + .66 * vn)
        ang = math.pi / 2 + un * (.6 + .24 * vn)
        return c + sd * ((rx + off) * math.cos(ang)) + up * ((ry + off) * math.sin(ang))

    def panel_patch(self):
        """The house-colour panel: a padded shield on the back of the hand, stitched round its edge."""
        us = [-1, -.9, -.6, -.3, 0, .3, .6, .9, 1]; vs = [0, .06, .2, .35, .5, .65, .8, .94, 1]
        nu, nv = len(us), len(vs)
        V, UVs, F = [], [], []
        for off in (.0034, -.0012):
            for vn in vs:
                for un in us:
                    # the distal edge comes to a shallow point over the middle knuckles
                    V.append(self.panel_pt(un, vn * (1 - .1 * abs(un) * vn), off)); UVs.append(((un + 1) / 2, vn))
        t = lambda i, j: j * nu + i
        b = lambda i, j: nu * nv + j * nu + i
        for j in range(nv - 1):
            for i in range(nu - 1):
                F.append((t(i, j), t(i + 1, j), t(i + 1, j + 1), t(i, j + 1)))
                F.append((b(i, j), b(i, j + 1), b(i + 1, j + 1), b(i + 1, j)))
        loop = [(i, 0) for i in range(nu)] + [(nu - 1, j) for j in range(1, nv)] + [(i, nv - 1) for i in range(nu - 2, -1, -1)] + [(0, j) for j in range(nv - 2, 0, -1)]
        for k in range(len(loop)):
            (i, j), (i2, j2) = loop[k], loop[(k + 1) % len(loop)]
            F.append((t(i, j), b(i, j), b(i2, j2), t(i2, j2)))
        self.panel_V, self.panel_F, self.panel_uv = V, F, UVs
        # stitches round the panel, just inside its edge
        path, nrm = [], []
        ring_ = [(-.84, v) for v in np.linspace(.07, .93, 18)] + [(u, .93) for u in np.linspace(-.84, .84, 12)[1:]] + \
                [(.84, v) for v in np.linspace(.93, .07, 18)[1:]] + [(u, .07) for u in np.linspace(.84, -.84, 12)[1:]]
        for un, vn in ring_:
            vv = vn * (1 - .1 * abs(un) * vn)
            p = self.panel_pt(un, vv, .0031); path.append(p)
            nrm.append((self.panel_pt(un, vv, .006) - p).normalized())
        self.thread.merge(dashes(path, nrm))

def hand_matrix(grip, rho, mirror=False):
    """Hand space -> camera space: the grip's axis along the shaft (little finger toward the head), the back of
    the hand rolled rho outward from straight up. A left hand is the right hand mirrored across the shaft."""
    n = (UO * math.cos(rho) + RO * math.sin(rho)).normalized()
    X, Z = AX, n; Y = Z.cross(X)
    R = Matrix((X, Y, Z)).transposed()
    if mirror:
        R = (Matrix.Identity(3) - 2 * Matrix(((RO.x * RO.x, RO.x * RO.y, RO.x * RO.z), (RO.y * RO.x, RO.y * RO.y, RO.y * RO.z), (RO.z * RO.x, RO.z * RO.y, RO.z * RO.z)))) @ R
    mtx = R.to_4x4(); mtx.translation = grip
    return mtx

def elbow_ik(sh, w, l1, l2, pole):
    d = w - sh; dist = min(d.length, (l1 + l2) * .999); dn = d.normalized()
    a_ = (l1 * l1 - l2 * l2 + dist * dist) / (2 * dist); h = math.sqrt(max(0.0, l1 * l1 - a_ * a_))
    pp = (pole - dn * pole.dot(dn)).normalized()
    return sh + dn * a_ + pp * h

def place_hand(name, grip_s, rho, side, mats):
    """Build one hand, place it on the shaft, and add the glove's cuff, strap and buckle and the robe sleeve."""
    h = Hand()
    mtx = hand_matrix(on_shaft(grip_s), rho, mirror=(side < 0))
    R3 = mtx.to_3x3()
    out = RO * side
    for g in (h.glove, h.pads, h.thread): g.xf(mtx)
    geo_obj(f'{name} glove', h.glove, [mats['leather']], 2)
    geo_obj(f'{name} pads', h.pads, [mats['pads']], 1)
    mesh_obj(f'{name} panel', [mtx @ v for v in h.panel_V], h.panel_F, [mats['panel']], None, True, 2, h.panel_uv)
    # the arm: wrist, elbow (two-bone IK) and shoulder (the rider leans forward over the broom)
    c, sd, up, rx, ry = h.wrist
    Ww, sd_w, up_w = mtx @ c, (R3 @ sd).normalized(), (R3 @ up).normalized()
    # the forearm drops away toward the bottom of the picture (elbows tucked low, the rider in a racing crouch)
    el = Ww - AX * .12 - U * .22 + out * .15
    sh = el - AX * .24 + out * .05 + U * .06
    fd = (el - Ww).normalized()
    def cuff_ring(k, drx=0.0, dry=0.0):
        cc = Ww + fd * k
        upc = (up_w - fd * up_w.dot(fd)).normalized()
        sdc = fd.cross(upc).normalized()
        if sdc.dot(sd_w) < 0: sdc = -sdc
        f = max(0.0, min(1.0, k / .07))
        return (cc, sdc, upc, .0326 + .0034 * f + drx, .0212 + .0068 * f + dry)
    glove = Geo().add(tube([cuff_ring(k) for k in (-.014, 0.0, .02, .038, .052)], 20, False, False))
    geo_obj(f'{name} glove cuff', glove, [mats['leather']], 2)
    # the wrist strap, its buckle and its tongue
    ks = .021
    prof = [(-.0105, -.0012), (-.0105, .0032), (-.0088, .0047), (.0088, .0047), (.0105, .0032), (.0105, -.0012)]
    strap = Geo().add(ring_loop([cuff_ring(ks + dk, dr, dr) for dk, dr in prof], 28))
    geo_obj(f'{name} strap', strap, [mats['leather2']], 2)
    cc, sdc, upc, rxs, rys = cuff_ring(ks, .0047, .0047)
    def strap_pt(ang, k=0.0):
        c2, s2, u2, rx2, ry2 = cuff_ring(ks + k, .0047, .0047)
        return c2 + s2 * (rx2 * math.cos(ang)) + u2 * (ry2 * math.sin(ang))
    def strap_n(ang): return (sdc * (math.cos(ang) / rxs) + upc * (math.sin(ang) / rys)).normalized()
    thr = Geo()
    for k in (-.0074, .0074):
        angs = np.linspace(0, 2 * math.pi, 120)
        thr.merge(dashes([strap_pt(a, k) for a in angs], [strap_n(a) for a in angs], .0038, .0024, .0005))
    geo_obj(f'{name} strap stitches', thr, [mats['house_thread']])
    ang_b = math.pi / 2 - .35 * side
    pb, nb = strap_pt(ang_b), strap_n(ang_b)
    tb = (-sdc * (rxs * math.sin(ang_b)) + upc * (rys * math.cos(ang_b))).normalized()
    bk = Geo(); cb = pb + nb * .0017
    for sy in (-1, 1): bk.add(box(cb + tb * (sy * .0094), fd, tb, nb, .0088, .0013, .0014))
    for sx in (-1, 1): bk.add(box(cb + fd * (sx * .0076), fd, tb, nb, .0013, .0105, .0014))
    bk.add(box(cb + nb * .0006 + tb * .002, fd, tb, nb, .0007, .0085, .0007))
    o = geo_obj(f'{name} buckle', bk, [mats['buckle']], 0, False)
    modifier(o, 'BEVEL', width=.0005, segments=2)
    tongue = Geo().add(pillow(strap_pt(ang_b - .5 * side) + strap_n(ang_b - .5 * side) * .0012, fd, tb, strap_n(ang_b - .5 * side), .0085, .013, .0016, .4))
    geo_obj(f'{name} strap tongue', tongue, [mats['leather2']], 1)
    # stitches on the glove: the panel (pale thread)
    geo_obj(f'{name} panel stitches', h.thread, [mats['thread']])
    # the sleeve: a rolled cuff of robe wool, then up the forearm and the upper arm, out of the picture
    rim = Ww + fd * .046
    pts = [rim.lerp(el, k / 8) for k in range(9)] + [el.lerp(sh, k / 6) for k in range(1, 7)]
    for _ in range(2):                                                # round off the elbow
        q = [pts[0]]
        for a_, b_ in zip(pts, pts[1:]): q += [a_.lerp(b_, .25), a_.lerp(b_, .75)]
        pts = q + [pts[-1]]
    t0 = (pts[1] - pts[0]).normalized()
    def srings(p, t, r):
        p_, sd_, up_, _, _ = frame_ring(p, t, U, r * 1.08, r * .92)
        return (p_, sd_, up_, r * 1.08, r * .92)
    # a turned-back cuff: lining, lip, the thick cuff band, a step down to the sleeve
    rings = [srings(rim + t0 * .03, t0, .041), srings(rim - t0 * .002, t0, .049), srings(rim + t0 * .004, t0, .0565),
             srings(rim + t0 * .03, t0, .0578), srings(rim + t0 * .046, t0, .0545)]
    lens_ = [0.0]
    for a_, b_ in zip(pts, pts[1:]): lens_.append(lens_[-1] + (b_ - a_).length)
    for i in range(1, len(pts)):
        l_ = lens_[i]
        if l_ < .056: continue
        t = (pts[min(i + 1, len(pts) - 1)] - pts[i - 1]).normalized()
        r = .0535 - .003 * sstep(0, .06, l_) + .014 * sstep(.09, .45, l_)
        rings.append(srings(pts[i], t, r))
    V, F = tube(rings, 24, False, False)
    nn = 24
    ring_l = [0.0] * 5 + [lens_[i] for i in range(1, len(pts)) if lens_[i] >= .056]
    for j in range(5, len(rings)):                                     # folds in the wool: long drapes, bunched near the cuff
        c_ = rings[j][0]; l_ = ring_l[j]
        for k in range(nn):
            a = 2 * math.pi * k / nn
            v = V[j * nn + k]
            f = .1 * noise.noise((math.cos(a) * 3.2 + side * 3, math.sin(a) * 3.2, l_ * 7.0)) + .03 * noise.noise(v * 40)
            f += .05 * (1 - sstep(.05, .16, l_)) * math.sin(a * 5 + l_ * 30)
            V[j * nn + k] = c_ + (v - c_) * (1 + f)
    MI = [1 if j < 4 else 0 for j in range(len(rings) - 1) for _ in range(nn)]
    mesh_obj(f'{name} sleeve', V, F, [mats['wool'], mats['cuff']], MI, True, 2)
    return Ww, el

def hands_scene(runes=False):
    s = reset()
    s.render.use_motion_blur = False
    s.render.film_transparent = True
    c = s.cycles; c.samples = 160; c.adaptive_threshold = .015
    cam = bpy.data.cameras.new('Rider'); cam.lens = LENS; cam.sensor_width = SENSOR; cam.sensor_fit = 'HORIZONTAL'
    cam.clip_start = .01; cam.clip_end = 50
    co = link(bpy.data.objects.new('Rider', cam)); s.camera = co
    img = rune_image()
    mats = dict(wood=wood_material(img), brass=brass(), leather=leather('Glove leather', (.024, .019, .016), .56, .08),
                leather2=leather('Strap leather', (.017, .014, .012), .45, .15), pads=leather('Knuckle padding', (.028, .029, .033), .62, .05),
                panel=panel_material(), thread=thread_material('Glove thread'), house_thread=thread_material('House thread', True),
                buckle=brass('Buckle', (.6, .46, .3), .3), wool=wool('Robe wool', (.011, .011, .019), .55),
                cuff=wool('Sleeve cuff', (.01, .0095, .016), .95))
    shaft = broom(img, [mats['wood'], mats['brass']])
    # the left hand low by the bottom edge, the right further up the shaft
    place_hand('Left hand', NEAR_S, math.radians(26), -1, mats)
    place_hand('Right hand', FAR_S, math.radians(30), 1, mats)
    # light: cool moonlight from above left (and a little behind), a warm lantern glow from below
    mid = on_shaft(.25)
    sun('Moonlight', U * .62 - RO * .55 - FH * .3, 4.0)
    area_light('Lantern below', mid - U * .36 + FH * .5 + RO * .08, mid, 3.2, (1.0, .52, .22), .08)
    area_light('Lantern below near', on_shaft(.03) - U * .26 - RO * .16 - FH * .05, on_shaft(.06), 2.5, (1.0, .55, .25), .1)
    s.world.node_tree.nodes['Background'].inputs[0].default_value = (.010, .015, .036, 1)
    frames = len(HOUSES)
    for n, k in HOUSE_NODES:
        keys(n.id_data, f'nodes["{n.name}"].outputs[0].default_value', list(range(1, frames + 1)),
             [tuple(min(1.0, ch * k) for ch in lin(hx)) + (1.0,) for _, hx in HOUSES])
    if runes:
        ho = holdout_mat(); glow = rune_glow_material(img)
        for o in s.objects:
            if o.type != 'MESH': continue
            for i, slot in enumerate(o.material_slots):
                slot.material = glow if (o == shaft and i == 0) else ho
        s.world.node_tree.nodes['Background'].inputs[0].default_value = (0, 0, 0, 1)
        s.view_settings.view_transform = 'Standard'
        try: s.view_settings.look = 'None'
        except Exception: pass
        c.samples = 64; c.use_denoising = False
        frames = 1
    if A.get('debug') and not runes:                     # close looks at the hands, to check the modelling
        looks = [(on_shaft(NEAR_S) + UO * .2 - RO * .2 - AX * .1, on_shaft(NEAR_S)),
                 (on_shaft(FAR_S) + RO * .26 + UO * .1 - AX * .05, on_shaft(FAR_S)),
                 (on_shaft(FAR_S) - UO * .2 - RO * .18 + AX * .02, on_shaft(FAR_S))]
        fr_, locs, rots = [1], [(0.0, 0.0, 0.0)], [(0.0, 0.0, 0.0)]
        for i, (p, tgt) in enumerate(looks):
            fr_.append(5 + i); locs.append(tuple(p)); rots.append(tuple((tgt - p).to_track_quat('-Z', 'Y').to_euler()))
        keys(co, 'location', fr_, locs); keys(co, 'rotation_euler', fr_, rots)
        frames = 7
    from bpy_extras.object_utils import world_to_camera_view
    s.render.resolution_x, s.render.resolution_y = W_, H_
    s.frame_set(1); bpy.context.view_layer.update()
    def px(p):
        q = world_to_camera_view(s, co, p); return (round(q.x * W_, 1), round((1 - q.y) * H_, 1))
    print('POINTS tip', px(TIP), 'bottom', px(E0), 'near grip', px(on_shaft(NEAR_S)), 'far grip', px(on_shaft(FAR_S)),
          'runes', px(on_shaft(R0)), px(on_shaft(R1)))
    return frames

# =====================================================================================================
# THE SKY OVER THE PITCH
# =====================================================================================================
CASTLE = (0.0, -1000.0); ZC = 26.0           # the castle's hilltop, 26 m above the pitch
LC, LR = (-640.0, -560.0), (340.0, 240.0)     # the loch: centre and half-sizes (front right, beside the castle)
ICE_Z = -31.0
FLOOR = -30.0                                # the valley floor below the pitch's shelf (the game draws the shelf)
TO_MOON = Vector((.55, .83, 0)).normalized() * math.cos(math.radians(31)) + Vector((0, 0, math.sin(math.radians(31))))

HAZE_COL = (.016, .03, .065)
def haze(m, k1=9000.0, w1=.7, k2=1600.0, w2=.12, col=HAZE_COL):
    """Distance haze in the shader: far land fades to the night-blue at the horizon."""
    nt = m.node_tree
    out = next((n for n in nt.nodes if n.type == 'OUTPUT_MATERIAL'), None)
    if out is None or not out.inputs['Surface'].is_linked: return
    src = out.inputs['Surface'].links[0].from_socket
    d = N(m, 'ShaderNodeCameraData').outputs['View Distance']
    f = M(m, 'ADD', M(m, 'MULTIPLY', M(m, 'SUBTRACT', 1, M(m, 'EXPONENT', M(m, 'DIVIDE', d, -k1))), w1),
          M(m, 'MULTIPLY', M(m, 'SUBTRACT', 1, M(m, 'EXPONENT', M(m, 'DIVIDE', d, -k2))), w2))
    f = M(m, 'MAXIMUM', f, map_r(m, d, 300, 470, 1, 0, True))          # the valley's near edge melts into the haze below
    e = N(m, 'ShaderNodeEmission'); e.inputs['Color'].default_value = (*col, 1)
    mx = N(m, 'ShaderNodeMixShader'); L(m, f, mx.inputs[0]); L(m, src, mx.inputs[1]); L(m, e.outputs[0], mx.inputs[2])
    L(m, mx.outputs[0], out.inputs['Surface'])

def sky_world(T):
    """train.py's night sky (gradient, stars, aurora), turned so the aurora hangs over the castle, plus a moon."""
    T.sky()
    w = T.s.world; nt = w.node_tree
    tc = next(n for n in nt.nodes if n.type == 'TEX_COORD')
    rot = nt.nodes.new('ShaderNodeVectorRotate'); rot.rotation_type = 'Z_AXIS'; rot.inputs['Angle'].default_value = math.pi * .95
    for lk in list(tc.outputs['Generated'].links):
        nt.links.new(rot.outputs[0], lk.to_socket)
    nt.links.new(tc.outputs['Generated'], rot.inputs['Vector'])
    bg = next(n for n in nt.nodes if n.type == 'BACKGROUND')
    sky_col = bg.inputs['Color'].links[0].from_socket
    d = V3(w, 'NORMALIZE', N(w, 'ShaderNodeTexCoord').outputs['Generated'])
    ang = M(w, 'ARCCOSINE', M(w, 'MINIMUM', V3(w, 'DOT_PRODUCT', d, tuple(TO_MOON)), 1.0))
    r0 = math.radians(.85)
    disk = map_r(w, ang, r0 * .9, r0, 1, 0, True)
    mar = N(w, 'ShaderNodeTexNoise', Scale=90.0, Detail=4.0); L(w, d, mar.inputs['Vector'])
    face = map_r(w, mar.outputs['Fac'], .35, .65, .62, 1.0)
    halo = M(w, 'ADD', M(w, 'MULTIPLY', M(w, 'EXPONENT', M(w, 'DIVIDE', ang, -.07)), .05), M(w, 'MULTIPLY', M(w, 'EXPONENT', M(w, 'DIVIDE', ang, -.018)), .25))
    sc = nt.nodes.new('ShaderNodeVectorMath'); sc.operation = 'SCALE'
    L(w, V3(w, 'MULTIPLY', (1.0, .96, .88), comb(w, face, face, face)), sc.inputs[0])
    L(w, M(w, 'MULTIPLY', disk, 9.0), sc.inputs['Scale'])
    moon = V3(w, 'ADD', sc.outputs['Vector'], V3(w, 'MULTIPLY', (.45, .58, .9), comb(w, halo, halo, halo)))
    tot = V3(w, 'ADD', sky_col, moon)
    # below the horizon (under the land the game draws itself): moonlit snow fading up into the blue haze
    _, _, dz = xyz(w, d)
    below = map_r(w, dz, .002, -.004, 0, 1, True)
    tot = mixc(w, below, tot, HAZE_COL)
    L(w, tot, bg.inputs['Color'])
    m_ = bpy.data.objects['Moon']
    m_.data.energy = 1.1; m_.data.color = MOON_COL
    m_.rotation_euler = (-TO_MOON).to_track_quat('-Z', 'Y').to_euler()

def loch_e(T, x, y):
    return ((x - LC[0]) / LR[0]) ** 2 + ((y - LC[1]) / LR[1]) ** 2 + .16 * T.fbm(x * .0025, y * .0025, 7)

def land(T, x, y):
    """Height of the land (the pitch at 0), how forested it is, the loch measure, distance from the castle."""
    r = math.hypot(x, y)
    z = FLOOR                                                           # the valley floor, 34 m below the camera
    z += (2 + 36 * sstep(900, 3500, r)) * T.fbm(x * .0011, y * .0011, 1.7)
    z += 240 * sstep(2400, 6500, r) * (.7 + .5 * T.fbm(x * .00035, y * .00035, 4))
    rid = noise.ridged_multi_fractal((x / 2700, y / 2700, 0), 1.0, 2.1, 6, 1.0, 2.0)
    env = sstep(3600, 7500, r) * (1 - .3 * sstep(16000, 26000, r))
    env *= 1 - .65 * math.exp(-(math.atan2(x, -y) / .2) ** 2)          # lower behind the castle: its towers meet the sky
    z += env * (max(0.0, rid) / 1.5) ** 1.6 * 1450
    dc = math.hypot(x - CASTLE[0], y - CASTLE[1])
    z += (ZC - z) * (1 - sstep(140, 560, dc))                           # the castle's rise, flat on top
    e = loch_e(T, x, y)
    if e < 1.7:
        shore = ICE_Z + .8 + 45 * sstep(1.0, 1.7, e) if e >= 1.0 else ICE_Z - 2.5 + 3.3 * sstep(.9, 1.0, e)
        z += (min(z, shore) - z) * (1 - sstep(1.3, 1.7, e))
        if 1.0 <= e < 1.12: z = max(z, ICE_Z + .8)
    f = 0.0
    if r > 480 and dc > 190 and e > 1.04 and z < 480:
        f = sstep(-.12, .22, T.fbm(x * .004, y * .004, 5))
        f = max(f, (1 - sstep(1.05, 1.6, e)) * sstep(-.35, .05, T.fbm(x * .01, y * .01, 8)))   # woods along the shore
        f *= 1 - sstep(300, 480, z)
        if e < 2.6 and r < math.hypot(*LC) + 60: f = 0.0                  # an open view over the loch from the pitch
    return z, f, e, dc

def terrain(T, mats):
    NA, NR = 2048, 270
    V, FA, F, MI = [], [], [], []
    radii = [300.0 + 28000 * (j / (NR - 1)) ** 2.3 for j in range(NR)]          # nothing within 300 m
    for r in radii:
        for i in range(NA):
            a = 2 * math.pi * i / NA
            x, y = r * math.cos(a), r * math.sin(a)
            z, f, _, _ = land(T, x, y)
            V.append(Vector((x, y, z))); FA.append(f)
    for j in range(NR - 1):
        mi = 1 if radii[j] > 4200 else 0
        for i in range(NA):
            a_ = j * NA + i; b_ = j * NA + (i + 1) % NA
            F.append((a_, a_ + NA, b_ + NA, b_)); MI.append(mi)
    o = mesh_obj('Land', V, F, [mats['ground'], mats['mount']], MI, True, 0, None, False)
    at = o.data.attributes.new('forest', 'FLOAT', 'POINT'); at.data.foreach_set('value', FA)
    print('LAND', len(V))

def loch(T, mats):
    step = 10.0
    x0, x1, y0, y1 = LC[0] - LR[0] * 1.35, LC[0] + LR[0] * 1.35, LC[1] - LR[1] * 1.25, LC[1] + LR[1] * 1.25
    nx, ny = int((x1 - x0) / step) + 1, int((y1 - y0) / step) + 1
    V, SH, F = [], [], []
    for j in range(ny):
        for i in range(nx):
            x, y = x0 + i * step, y0 + j * step
            e = loch_e(T, x, y)
            V.append((x, y, ICE_Z)); SH.append((1 - e) * 420)
    for j in range(ny - 1):
        for i in range(nx - 1):
            q = (j * nx + i, j * nx + i + 1, (j + 1) * nx + i + 1, (j + 1) * nx + i)
            if min(SH[k] for k in q) > -60: F.append(q)
    o = mesh_obj('Loch ice', V, F, [mats['ice']], None, True, 0, None, False)
    at = o.data.attributes.new('shore', 'FLOAT', 'POINT'); at.data.foreach_set('value', SH)

def instancer(name, coll, pts, var, sca, rot):
    me = bpy.data.meshes.new(name + ' points'); me.from_pydata(pts, [], []); me.update()
    for nm, kind, vals in (('variant', 'INT', var), ('scale', 'FLOAT', sca), ('rot', 'FLOAT', rot)):
        at = me.attributes.new(nm, kind, 'POINT'); at.data.foreach_set('value', vals)
    o = link(bpy.data.objects.new(name, me))
    t = bpy.data.node_groups.new(name + ' instances', 'GeometryNodeTree')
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
    return o

def woods(T):
    T.MAT['needles'] = T.needles(); T.MAT['bark'] = mat('Bark', (.05, .035, .025), .9)
    coll = bpy.data.collections.new('Pines')
    for i, (seed, sl) in enumerate(((3, 1.0), (8, .85), (13, 1.12), (21, .75))):
        coll.objects.link(T.pine(f'Pine {i}', seed, sl))
    R = random.Random(5)
    pts, var, sca, rot = [], [], [], []
    for _ in range(700000):
        r = 480 + 3000 * R.random() ** 1.4; a = R.uniform(0, 2 * math.pi)
        x, y = r * math.cos(a), r * math.sin(a)
        z, f, e, dc = land(T, x, y)
        if f < .3 or R.random() > f * (.5 if r < 1800 else .3): continue
        pts.append((x, y, z - .3)); var.append(R.randrange(4)); sca.append(R.uniform(1.2, 2.3)); rot.append(R.uniform(0, 6.28))
    instancer('Woods', coll, pts, var, sca, rot)
    print('TREES', len(pts))

def castle(T, mats):
    """The school on its rise: a walled court with round corner towers and a gatehouse facing the pitch, a great
    hall with tall windows, a square keep with corner turrets, a tall lantern tower, a chapel with a spire, and
    a crowd of turrets; snowy roofs and hundreds of lamplit windows."""
    R = random.Random(11)
    cx, cy, z = CASTLE[0], CASTLE[1], ZC
    mb = T.MB(); st, st2, roof, win, snow, iron = mats['stone'], mats['stone2'], mats['roof'], mats['window'], mats['snow'], mats['iron']
    def round_tower(x, y, r, h, rh=None, z0=None, cone=True, stone=st):
        z0 = z - 4 if z0 is None else z0
        mb.cyl((x, y, z0 + h / 2), 'z', r, h, stone, 36)
        mb.cyl((x, y, z0 + h - .7), 'z', r + .7, 1.4, stone, 36)
        if cone:
            rh = rh or r * 2.7
            mb.cyl((x, y, z0 + h + rh / 2), 'z', r + 1.0, rh, roof, 36, r2=.06)
            mb.cyl((x, y, z0 + h + rh + 1.4), 'z', .12, 2.8, iron, 6)
        else:
            n = int(2 * math.pi * (r + .5) / 2.4)
            for k in range(n):
                mtx = Matrix.Translation((x, y, z0 + h)) @ Matrix.Rotation(2 * math.pi * k / n, 4, 'Z')
                mb.box(r - .2, r + .6, -.6, .6, 0, 1.8, stone, mtx); mb.box(r - .22, r + .62, -.62, .62, 1.8, 2.1, snow, mtx)
        nw = max(4, int(2 * math.pi * r / 5.5))
        for zz in np.arange(z0 + 9, z0 + h - 4, 7.0):
            for k in range(nw):
                if R.random() < .3: continue
                a = 2 * math.pi * (k + .5 * ((zz // 7) % 2)) / nw
                mtx = Matrix.Translation((x, y, zz)) @ Matrix.Rotation(a, 4, 'Z')
                mb.box(r - .05, r + .09, -.95, .95, -1.9, 1.9, win, mtx)
    def block(x0, x1, y0, y1, z0, h, rh, along='x', stone=st, wrows=2, wspace=6.0, wh=3.6):
        mb.box(x0, x1, y0, y1, z0, z0 + h, stone)
        if along == 'x':
            v = [(x0 - .8, y0 - .8, z0 + h), (x0 - .8, y1 + .8, z0 + h), (x0 - .8, (y0 + y1) / 2, z0 + h + rh)]
            v2 = [(x1 + .8, p[1], p[2]) for p in v]
        else:
            v = [(x0 - .8, y0 - .8, z0 + h), (x1 + .8, y0 - .8, z0 + h), ((x0 + x1) / 2, y0 - .8, z0 + h + rh)]
            v2 = [(p[0], y1 + .8, p[2]) for p in v]
        mb.add(v + v2, [(0, 1, 2), (5, 4, 3), (0, 3, 4, 1), (1, 4, 5, 2), (2, 5, 3, 0)], roof)
        # windows on all four walls
        top = z0 + h - 3
        for row in range(wrows):
            zz = z0 + 5 + row * (h - 8) / max(1, wrows - 1) if wrows > 1 else z0 + h * .55
            if zz > top: continue
            for xx in np.arange(x0 + wspace / 2, x1, wspace):
                for yy in (y0 - .1, y1 + .1):
                    if R.random() < .72: mb.box(xx - .9, xx + .9, yy - .12, yy + .12, zz - wh / 2, zz + wh / 2, win)
            for yy in np.arange(y0 + wspace / 2, y1, wspace):
                for xx in (x0 - .1, x1 + .1):
                    if R.random() < .72: mb.box(xx - .12, xx + .12, yy - .9, yy + .9, zz - wh / 2, zz + wh / 2, win)
    def wall(x0, y0, x1, y1, h, th=3.4):
        dx, dy = x1 - x0, y1 - y0; ln = math.hypot(dx, dy); a = math.atan2(dy, dx)
        mtx = Matrix.Translation((x0, y0, z)) @ Matrix.Rotation(a, 4, 'Z')
        mb.box(0, ln, -th / 2, th / 2, -8, h, st, mtx)
        mb.box(0, ln, -th / 2 - .02, th / 2 + .02, h, h + .4, snow, mtx)
        for k in range(int(ln / 2.6)):
            x = (k + .5) * ln / int(ln / 2.6)
            mb.box(x - .7, x + .7, -th / 2 - .1, -th / 2 + .8, h, h + 1.8, st, mtx)
            mb.box(x - .72, x + .72, -th / 2 - .12, -th / 2 + .82, h + 1.8, h + 2.1, snow, mtx)
    # the walled court (the front, +y, faces the pitch)
    X0, X1, Y0, Y1 = cx - 92, cx + 104, cy - 44, cy + 40
    corners = [(X0, Y0), (X1, Y0), (X1, Y1), (X0, Y1)]
    for (ax, ay), (bx, by) in zip(corners, corners[1:] + corners[:1]): wall(ax, ay, bx, by, 15.0)
    for i, (ax, ay) in enumerate(corners): round_tower(ax, ay, 7.5, 30.0, cone=(i % 2 == 0))
    for sx in (-1, 1): round_tower(cx + sx * 9.5, Y1 + 1, 5.2, 27.0, rh=12)
    mb.box(cx - 6, cx + 6, Y1 - 2, Y1 + 3.5, z + 13, z + 19, st); mb.box(cx - 6.1, cx + 6.1, Y1 - 2.1, Y1 + 3.6, z + 19, z + 19.5, snow)
    mb.box(cx - 3.4, cx + 3.4, Y1 + 3.55, Y1 + 3.7, z, z + 8, win)                     # the open gate, lit within
    # the great hall, its long side to the pitch, with two tiers of tall windows
    block(cx - 42, cx + 38, cy - 14, cy + 10, z - 3, 24.0, 16.0, 'x', wrows=0)
    for xx in np.arange(cx - 38, cx + 36, 6.0):
        for yy in (cy - 14.1, cy + 10.1):
            mb.box(xx - 1.2, xx + 1.2, yy - .15, yy + .15, z + 4, z + 13, win)
            if R.random() < .8: mb.box(xx - .9, xx + .9, yy - .15, yy + .15, z + 16, z + 20.5, win)
    # the keep: a square tower with a steep pyramid roof and four corner turrets
    kx, ky, kh = cx - 62, cy - 10, 50.0
    block(kx - 12, kx + 12, ky - 12, ky + 12, z - 3, kh, 0.01, 'x', wrows=6, wspace=5.0, wh=3.4)
    mtx = Matrix.Translation((kx, ky, z - 3 + kh + 11)) @ Matrix.Rotation(math.pi / 4, 4, 'Z')
    mb.cyl((0, 0, 0), 'z', 12 * 1.414 + 1.2, 22, roof, 4, r2=.1, mtx=mtx)
    for sx in (-1, 1):
        for sy in (-1, 1): round_tower(kx + sx * 12, ky + sy * 12, 3.2, 14, rh=9, z0=z - 3 + kh - 6)
    # the lantern tower, tallest of all
    round_tower(cx + 48, cy - 16, 9.0, 70.0, rh=30)
    round_tower(cx + 20, cy + 22, 6.5, 48.0, rh=19)
    for x, y, r, h in ((cx - 22, cy + 24, 4.6, 39), (cx + 70, cy + 12, 4.2, 35), (cx - 80, cy + 16, 5.0, 41),
                       (cx - 34, cy - 30, 4.2, 45), (cx + 30, cy - 34, 3.8, 38), (cx + 88, cy - 30, 4.0, 33)):
        round_tower(x, y, r, h, stone=st2 if R.random() < .5 else st)
    # lower ranges along the court's sides
    block(X0 + 3, X0 + 15, cy - 38, cy + 30, z - 3, 12.0, 6.0, 'y', wrows=2, wspace=5.5)
    block(X1 - 15, X1 - 3, cy - 38, cy + 26, z - 3, 12.0, 6.0, 'y', wrows=2, wspace=5.5)
    block(cx - 30, cx + 60, Y1 - 13, Y1 - 3, z - 3, 11.0, 6.0, 'x', wrows=2, wspace=5.0)
    # the chapel and its spire
    block(cx + 64, cx + 92, cy - 22, cy - 6, z - 3, 17.0, 10.0, 'x', wrows=1, wspace=5.0, wh=7.0)
    round_tower(cx + 96, cy - 14, 3.2, 26.0, rh=20)
    before = set(bpy.data.objects)
    mb.build('Castle', None, .04)
    T.roof_snow('Court snow', None, X0 + 3, X1 - 3, Y0 + 3, Y1 - 3, z - .1, .5)
    for i, (lx, ly) in enumerate(((0, 30), (-30, 20), (30, 22), (0, 48), (60, 0), (-70, 30))):
        T.point_light(f'Castle lamp {i}', (cx + lx, cy + ly, z + 4), 9000, (1.0, .6, .3), .4)
    S = Matrix.Translation((cx, cy, z)) @ Matrix.Scale(1.4, 4) @ Matrix.Translation((-cx, -cy, -z))   # a grander school
    for o in set(bpy.data.objects) - before: o.matrix_world = S @ o.matrix_world

def stone(T, name='Castle stone', c1=(.19, .19, .2), c2=(.26, .25, .24)):
    """Grey ashlar with frost lodged on the upper faces (flight.py's castle stone)."""
    m = mat(name, c1, .82)
    x, y, z = xyz(m, coords(m))
    b = N(m, 'ShaderNodeTexBrick', Scale=1.0); b.offset = .5
    b.inputs['Color1'].default_value = (*c1, 1); b.inputs['Color2'].default_value = (*c2, 1)
    b.inputs['Mortar'].default_value = (c1[0] * .6, c1[1] * .6, c1[2] * .6, 1)
    b.inputs['Mortar Size'].default_value = .02; b.inputs['Brick Width'].default_value = .9; b.inputs['Row Height'].default_value = .42
    L(m, comb(m, M(m, 'ADD', x, y), z, 0), b.inputs['Vector'])
    nz = N(m, 'ShaderNodeTexNoise', Scale=1.5, Detail=8.0); L(m, coords(m), nz.inputs['Vector'])
    geo = N(m, 'ShaderNodeNewGeometry'); _, _, nzz = xyz(m, geo.outputs['Normal'])
    frost = map_r(m, M(m, 'ADD', nzz, M(m, 'MULTIPLY', nz.outputs['Fac'], .4)), .55, .75, 0, 1, True)
    col = mixc(m, M(m, 'MULTIPLY', nz.outputs['Fac'], .5), b.outputs['Color'], (c1[0] * .7, c1[1] * .72, c1[2] * .8))
    L(m, mixc(m, frost, col, (.78, .83, .93)), P(m).inputs['Base Color'])
    return m

def roofing(T):
    """Slate under thick snow: white on the gentle pitches, slate showing in streaks on the steep cones."""
    m = mat('Snowy roof', (.8, .85, .95), .55)
    geo = N(m, 'ShaderNodeNewGeometry'); _, _, nzz = xyz(m, geo.outputs['Normal'])
    co = coords(m)
    mp = N(m, 'ShaderNodeMapping'); mp.inputs['Scale'].default_value = (3.0, 3.0, .4); L(m, co, mp.inputs['Vector'])
    streak = N(m, 'ShaderNodeTexNoise', Scale=1.2, Detail=6.0); L(m, mp.outputs['Vector'], streak.inputs['Vector'])
    lie = M(m, 'ADD', nzz, M(m, 'MULTIPLY', M(m, 'SUBTRACT', streak.outputs['Fac'], .5), .9))
    snow = map_r(m, lie, .45, .68, 0, 1, True)
    L(m, mixc(m, snow, (.05, .055, .07), (.78, .83, .93)), P(m).inputs['Base Color'])
    return m

def loch_ice():
    """Black glassy ice that mirrors the mountains and the castle's lights: a few wind-blown drifts, faint white
    cracks, and a margin of snow along the shore."""
    m = mat('Loch ice glass', (.008, .015, .03), .03, specular_ior_level=.6, ior=1.31)
    co = coords(m)
    mp = N(m, 'ShaderNodeMapping'); mp.inputs['Scale'].default_value = (1.0, 4.0, 1.0); mp.inputs['Rotation'].default_value = (0, 0, .5)
    L(m, co, mp.inputs['Vector'])
    drift = N(m, 'ShaderNodeTexNoise', Scale=.014, Detail=6.0, Roughness=.6); L(m, mp.outputs['Vector'], drift.inputs['Vector'])
    shore = N(m, 'ShaderNodeAttribute', _attribute_name='shore', _attribute_type='GEOMETRY')
    margin = map_r(m, M(m, 'ADD', shore.outputs['Fac'], M(m, 'MULTIPLY', drift.outputs['Fac'], 20)), 14, 26, 1, 0, True)
    snowy = M(m, 'MAXIMUM', map_r(m, drift.outputs['Fac'], .64, .7, 0, 1, True), margin)
    crack = N(m, 'ShaderNodeTexVoronoi', Scale=.03, _feature='DISTANCE_TO_EDGE'); L(m, co, crack.inputs['Vector'])
    col = mixc(m, M(m, 'MULTIPLY', M(m, 'LESS_THAN', crack.outputs['Distance'], .01), .3), (.008, .015, .03), (.3, .4, .5))
    L(m, mixc(m, snowy, col, (.75, .8, .92)), P(m).inputs['Base Color'])
    clear = N(m, 'ShaderNodeTexNoise', Scale=.02, Detail=3.0); L(m, co, clear.inputs['Vector'])
    L(m, M(m, 'ADD', map_r(m, clear.outputs['Fac'], .4, .6, .01, .06), M(m, 'MULTIPLY', snowy, .6)), P(m).inputs['Roughness'])
    return m

def windows_mat(T):
    m = mat('Castle windows', (.02, .015, .01), .1)
    vo = N(m, 'ShaderNodeTexVoronoi', Scale=.35); L(m, coords(m), vo.inputs['Vector'])
    r, _, _ = xyz(m, vo.outputs['Color'])
    P(m).inputs['Emission Color'].default_value = (1.0, .52, .2, 1)
    L(m, M(m, 'MULTIPLY', map_r(m, r, 0, 1, .45, 1.3), 8.0), P(m).inputs['Emission Strength'])
    return m

def sky_scene():
    import train as T
    s = T.s
    s.render.film_transparent = False
    s.render.use_motion_blur = False
    c = s.cycles; c.samples = 128; c.use_denoising = False; c.adaptive_threshold = .012
    c.max_bounces = 4; c.diffuse_bounces = 2; c.glossy_bounces = 3
    sky_world(T)
    T.MAT['needles'] = T.needles()
    mats = dict(ground=T.ground_snow(), mount=T.mountain_rock(), ice=loch_ice(), stone=stone(T), stone2=stone(T, 'Old stone', (.22, .23, .25), (.3, .3, .31)),
                roof=roofing(T), window=windows_mat(T), snow=T.MAT['snow'], iron=T.MAT['iron'])
    terrain(T, mats)
    loch(T, mats)
    castle(T, mats)
    woods(T)
    for m in bpy.data.materials:
        if m.node_tree and m.name not in ('Castle windows',) and not m.name.startswith('Holdout'): haze(m)
    cam = camera((0, 0, 4.0), (0, -100, 4.0), lens=20, name='Pitch')
    cam.data.type = 'PANO'
    try: cam.data.panorama_type = 'EQUIRECTANGULAR'
    except Exception: cam.data.cycles.panorama_type = 'EQUIRECTANGULAR'
    cam.data.clip_start = .1; cam.data.clip_end = 60000
    T.glow_pass()
    s.view_settings.exposure = float(A.get('exposure', .4))

# =====================================================================================================
# THE PINES
# =====================================================================================================
PINES = [  # seed, height, slenderness, tiers, snow, droop, lean, sparse
    (101, 10.0, 1.0, 17, 1.0, 1.0, 0.0, 0.0),        # a full, classic fir
    (202, 12.0, .72, 21, .85, 1.25, 0.0, .05),       # a tall, narrow spruce with hanging boughs
    (303, 10.5, 1.2, 15, 1.6, 1.2, 0.0, 0.0),       # a broad fir under heavy snow
    (404, 7.0, .82, 9, .7, .75, .035, .5)]            # a young, ragged pine leaning a little

def needles_mat():
    m = mat('Pine needles', (.012, .04, .022), .8)
    co = coords(m)
    nz = N(m, 'ShaderNodeTexNoise', Scale=3.0, Detail=10.0, Roughness=.7); L(m, co, nz.inputs['Vector'])
    fine = N(m, 'ShaderNodeTexNoise', Scale=40.0, Detail=6.0); L(m, co, fine.inputs['Vector'])
    sn = N(m, 'ShaderNodeAttribute', _attribute_name='snow', _attribute_type='GEOMETRY')
    clumps = N(m, 'ShaderNodeTexNoise', Scale=1.6, Detail=4.0); L(m, co, clumps.inputs['Vector'])
    snowy = map_r(m, M(m, 'ADD', sn.outputs['Fac'], M(m, 'MULTIPLY', M(m, 'SUBTRACT', clumps.outputs['Fac'], .5), .8)), .45, .6, 0, 1, True)
    green = mixc(m, nz.outputs['Fac'], (.006, .022, .013), (.03, .075, .04))
    green = mixc(m, M(m, 'MULTIPLY', fine.outputs['Fac'], .5), green, (.002, .008, .005))
    L(m, mixc(m, snowy, green, (.8, .85, .95)), P(m).inputs['Base Color'])
    L(m, map_r(m, snowy, 0, 1, .85, .55), P(m).inputs['Roughness'])
    bump_from(m, M(m, 'ADD', nz.outputs['Fac'], fine.outputs['Fac']), .9, .04)
    return m

def hero_pine(name, seed, H, slender, tiers, snow, droop, lean, sparse, mats):
    """A snow-laden pine for close billboards: tiers of drooping, star-shaped boughs with spiky needle fringes,
    snow lying thick on their upper sides (and standing proud of them), lumps of snow on the boughs, a trunk."""
    rr = random.Random(seed)
    AN, RN = 240, 9
    V, F, SN = [], [], []
    lumps = Geo()
    sk = H / 10
    for t_i in range(tiers):
        t = t_i / (tiers - 1)
        zb = .085 * H + t * .81 * H + rr.uniform(-.3, .3) * .8 * H / tiers
        th = .12 * H * (1 - .45 * t)
        rad = (.25 * H * (1 - t) ** .88 + .03 * H) * slender * rr.uniform(.88, 1.1)
        K = rr.randint(7, 11); ph = rr.uniform(0, 6.283); wob = rr.uniform(0, 9)
        mask = [1.0 if rr.random() > sparse else rr.uniform(.35, .6) for _ in range(K)]
        ox = lean * H * (zb / H) ** 2
        def shape(a):
            q = K * a + ph + .6 * math.sin(3 * a + wob)
            br = (.5 + .5 * math.cos(q)) ** 2.2
            return br, mask[int(round(q / (2 * math.pi))) % K]
        def top(a, rho, i=0):
            br, mk = shape(a)
            fringe = sstep(.72, 1.0, rho)
            jag = 1 + .07 * fringe * (1 if i % 2 else -.7)
            rj = rad * rho * (.5 + .5 * br) * (.55 + .45 * mk) * jag * (1 + .1 * noise.noise((math.cos(a) * 3, math.sin(a) * 3, zb + seed)))
            zz = zb + th * (1 - rho ** 1.25) - droop * .075 * H * rho * rho * (.4 + .6 * br) * (1 - .45 * t)
            zz -= .05 * sk * fringe * (i % 2)
            x, y = rj * math.cos(a), rj * math.sin(a)
            sv = .55 + .5 * noise.noise((x * 1.1 + seed, y * 1.1, zz * 1.1)) - .35 * rho * (1 - br) + .15 * (1 - rho)
            sv = sv * (.75 + .25 * snow) - .12 * fringe
            zz += .13 * sk * snow * max(0.0, sv - .45) * (1 - rho ** 4)
            return Vector((x + ox, y, zz)), sv, br, mk
        base = len(V)
        for j in range(RN + 1):
            rho = j / RN
            for i in range(AN):
                p, sv, _, _ = top(2 * math.pi * i / AN, rho, i); V.append(p); SN.append(sv if j < RN else min(sv, .3))
        for j in range(RN):
            for i in range(AN):
                a_ = base + j * AN + i; b_ = base + j * AN + (i + 1) % AN
                F.append((a_, a_ + AN, b_ + AN, b_))
        # the underside: from the drooping rim back in to the trunk, dark and bare
        ub = len(V)
        for rho, dz in ((.74, None), (.35, None)):
            for i in range(AN):
                a = 2 * math.pi * i / AN
                p, _, br, _ = top(a, rho)
                zz = p.z - (.2 + .12 * br) * sk if rho > .5 else zb + th * .28
                V.append(Vector((p.x, p.y, zz))); SN.append(0.0)
        V.append(Vector((ox, 0, zb + th * .45))); SN.append(0.0)
        rim = base + RN * AN
        for ring0, ring1 in ((rim, ub), (ub, ub + AN)):
            for i in range(AN): F.append((ring0 + (i + 1) % AN, ring0 + i, ring1 + i, ring1 + (i + 1) % AN))
        cen = len(V) - 1
        for i in range(AN): F.append((ub + AN + (i + 1) % AN, ub + AN + i, cen))
        # lumps of snow on the boughs
        for k in range(K):
            if mask[k] < 1 or rr.random() > .12 + .28 * snow: continue
            a = (2 * math.pi * k - ph) / K
            for _ in range(rr.randint(1, 2)):
                a2 = a + rr.uniform(-.06, .06); rho = rr.uniform(.35, .72)
                p, _, br, _ = top(a2, rho)
                p2, _, _, _ = top(a2, rho + .08)
                ax = (p2 - p).normalized(); az = Vector((0, 0, 1)); ay = az.cross(ax).normalized(); az = ax.cross(ay).normalized()
                hx = rad * rr.uniform(.09, .15); hx *= 1.3; hy = hx * rr.uniform(.4, .55); hz = hx * rr.uniform(.18, .26) * (.7 + .3 * snow)
                lumps.add(pillow(p + az * hz * .2, ax, ay, az, hx, hy, hz, .9, 14, 8, .22, rr.uniform(0, 50)))
    # the trunk, and a little drift of snow round its foot
    tb = len(V)
    for (z_, r_) in ((-.2, .032 * H), (.95 * H, .005 * H)):
        for i in range(12):
            a = 2 * math.pi * i / 12
            V.append(Vector((r_ * math.cos(a) + lean * H * (max(0.0, z_) / H) ** 2, r_ * math.sin(a), z_))); SN.append(0.0)
    for i in range(12): F.append((tb + i, tb + (i + 1) % 12, tb + 12 + (i + 1) % 12, tb + 12 + i))
    MI = [0] * (len(F) - 12) + [1] * 12
    o = mesh_obj(name, V, F, [mats['needles'], mats['bark']], MI, True, 0, None, False)
    at = o.data.attributes.new('snow', 'FLOAT', 'POINT'); at.data.foreach_set('value', SN)
    lumps.add(pillow(Vector((0, 0, -.02 * H)), Vector((1, 0, 0)), Vector((0, 1, 0)), Vector((0, 0, 1)), .075 * H, .075 * H, .03 * H, 1.0, 20, 10, .12, seed))
    sn = geo_obj(name + ' snow', lumps, [mats['snow']])
    xs = [v.x for v in V] + [v.x for v in lumps.V]; zs = [v.z for v in V]
    return [o, sn], (min(xs), max(xs), 0.0, max(zs))

def pines_scene():
    import train as T
    s = T.s
    s.render.film_transparent = True
    s.render.use_motion_blur = False
    c = s.cycles; c.samples = 128; c.adaptive_threshold = .015
    mats = dict(needles=needles_mat(), bark=mat('Bark', (.06, .042, .03), .9), snow=T.snow('Bough snow'))
    s.world.node_tree.nodes['Background'].inputs[0].default_value = (.018, .026, .06, 1)
    sun('Moonlight', (-.55, -.42, .72), 3.0)
    cam = bpy.data.cameras.new('Side'); cam.type = 'ORTHO'
    co = link(bpy.data.objects.new('Side', cam)); s.camera = co
    co.rotation_euler = (math.pi / 2, 0, 0)                   # looking along +y, z up
    frames = list(range(1, len(PINES) + 1))
    locs, scales = [], []
    for k, (seed, H, sl, tiers, snow, droop, lean, sparse) in enumerate(PINES):
        objs, (x0, x1, z0, z1) = hero_pine(f'Pine {k + 1}', seed, H, sl, tiers, snow, droop, lean, sparse, mats)
        os_ = max((z1 - z0) * 1.035, (x1 - x0) * 1.06 * 2)
        locs.append(((x0 + x1) / 2, -80.0, z0 + os_ / 2 - .006 * os_)); scales.append((os_,))
        for o in objs: keys(o, 'hide_render', frames, [(0.0 if f == k + 1 else 1.0,) for f in frames])
        print('PINE', k + 1, 'height', round(z1, 2), 'width', round(x1 - x0, 2), 'frame height (m)', round(os_, 2))
    keys(co, 'location', frames, locs); keys(cam, 'ortho_scale', frames, scales)
    cam.clip_start = 1; cam.clip_end = 200

# =====================================================================================================
if PIECE in ('hands', 'runes'):
    n = hands_scene(runes=(PIECE == 'runes'))
    finish('fly-' + PIECE, (1, n), (W_, H_))
elif PIECE == 'sky':
    sky_scene()
    finish('fly-sky', (1, 1), (6144, 3072))
elif PIECE == 'pines':
    pines_scene()
    finish('fly-pines', (1, len(PINES)), (512, 1024))
else:
    raise SystemExit('unknown piece ' + str(PIECE))
