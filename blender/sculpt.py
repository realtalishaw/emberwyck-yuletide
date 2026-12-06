"""Sculpting in code: soft shapes that melt into one smooth surface, and chunky stylised hair.

Used by longnight.py (Headmaster Marrowmere) and flying.py (the Galehoop riders). Nothing here renders anything.

  Blob      a metaball sketch. Each element is given by the size it should SHOW (a ball of radius .05 shows as a
            ball of radius .05), not by Blender's influence radius; elements near each other melt together.
            .mesh() turns it into a mesh, voxel-remeshes it into one closed skin and smooths it.
  strands   tapered, flattened tubes along paths: beard and hair clumps, brows, scarf tails. UV v runs 0 at the
            root to 1 at the tip (materials use it for a root-to-tip gradient).
  shape_keys / key_loop   extra shapes made by moving every vertex by a function of where it is, and their values
            keyed frame by frame, for seamless loops (breathing, cloth stirring, blinks).
"""
import bpy, math
from mathutils import Vector, Matrix, Quaternion
import numpy as np


def _link(o):
    bpy.context.scene.collection.objects.link(o)
    return o


def _vk(s, t):
    """Blender's metaball field is s * (1 - d^2/r^2)^3; the surface sits where it equals the threshold t."""
    return math.sqrt(max(1e-6, 1.0 - (t / s) ** (1.0 / 3.0)))


def apply_mods(o):
    """Bake an object's modifiers into its mesh."""
    bpy.context.view_layer.update()
    dg = bpy.context.evaluated_depsgraph_get()
    me = bpy.data.meshes.new_from_object(o.evaluated_get(dg), preserve_all_data_layers=True, depsgraph=dg)
    old = o.data
    o.modifiers.clear()
    o.data = me
    if old.users == 0: bpy.data.meshes.remove(old)
    return o


def remesh(o, voxel, smooth=.5, iters=3):
    m = o.modifiers.new('remesh', 'REMESH'); m.mode = 'VOXEL'; m.voxel_size = voxel; m.adaptivity = 0.0
    try: m.use_smooth_shade = True
    except AttributeError: pass
    if iters:
        s = o.modifiers.new('smooth', 'SMOOTH'); s.factor = smooth; s.iterations = iters
    apply_mods(o)
    for p in o.data.polygons: p.use_smooth = True
    return o


class Blob:
    _n = 0

    def __init__(self, name, res=.01, threshold=.6):
        Blob._n += 1
        self.name = name
        self.mb = bpy.data.metaballs.new(f'mb{Blob._n}{name.replace(" ", "")}')
        self.mb.resolution = res; self.mb.render_resolution = res; self.mb.threshold = threshold
        try: self.mb.update_method = 'UPDATE_ALWAYS'
        except Exception: pass
        self.t = threshold

    def _el(self, kind, c, s, neg):
        e = self.mb.elements.new(type=kind)
        e.co = Vector(c); e.stiffness = s; e.use_negative = neg
        return e

    def ball(self, c, R, s=2.0, neg=False):
        e = self._el('BALL', c, s, neg); e.radius = R / _vk(s, self.t)
        return e

    def ellipsoid(self, c, semi, s=2.0, rot=None, neg=False):
        """semi: the three semi-axes it shows (local x, y, z); rot: a Matrix (3x3) or Quaternion."""
        a = max(semi)
        e = self._el('ELLIPSOID', c, s, neg); e.radius = a / _vk(s, self.t)
        e.size_x, e.size_y, e.size_z = semi[0] / a, semi[1] / a, semi[2] / a
        if rot is not None: e.rotation = rot if isinstance(rot, Quaternion) else rot.to_quaternion()
        return e

    def capsule(self, p0, p1, R, s=2.0, neg=False):
        p0, p1 = Vector(p0), Vector(p1)
        d = p1 - p0
        e = self._el('CAPSULE', (p0 + p1) / 2, s, neg); e.radius = R / _vk(s, self.t)
        e.size_x = max(1e-4, d.length / 2)
        if d.length > 1e-6: e.rotation = d.normalized().to_track_quat('X', 'Z')
        return e

    def sweep(self, pts, radii, s=2.0, step=.45):
        """Balls along a path, close enough to melt into a smooth tapered limb."""
        pts = [Vector(p) for p in pts]
        for i in range(len(pts) - 1):
            a, b = pts[i], pts[i + 1]
            ra, rb = radii[i], radii[i + 1]
            n = max(1, int((b - a).length / (step * min(ra, rb))))
            for k in range(n):
                t = k / n
                self.ball(a.lerp(b, t), ra + (rb - ra) * t, s)
        self.ball(pts[-1], radii[-1], s)

    def mesh(self, name=None, voxel=None, smooth=.5, iters=3):
        o = _link(bpy.data.objects.new(self.mb.name, self.mb))
        bpy.context.view_layer.update()
        dg = bpy.context.evaluated_depsgraph_get()
        try: me = bpy.data.meshes.new_from_object(o.evaluated_get(dg), depsgraph=dg)
        except Exception as e:
            print('new_from_object failed for', self.name, e); me = None
        if me is None or len(me.vertices) == 0:          # the operator way, as a fallback
            for x in bpy.context.view_layer.objects: x.select_set(False)
            bpy.context.view_layer.objects.active = o; o.select_set(True)
            bpy.ops.object.convert(target='MESH')
            o2 = bpy.context.view_layer.objects.active
            me = o2.data; o2.data = bpy.data.meshes.new('empty'); o = o2
        bpy.data.objects.remove(o)
        if self.mb.users == 0: bpy.data.metaballs.remove(self.mb)
        if len(me.vertices) == 0: raise RuntimeError(f'blob {self.name} made no surface')
        print('BLOB', self.name, len(me.vertices), 'verts')
        out = _link(bpy.data.objects.new(name or self.name, me))
        if voxel: remesh(out, voxel, smooth, iters)
        else:
            for p in out.data.polygons: p.use_smooth = True
        return out


# ---------- strands ----------
def _frames(pts, facing):
    """Side and normal vectors along a path: the side lies square to the path and to `facing`."""
    out = []
    prev_side = None
    for i, p in enumerate(pts):
        t = (pts[min(i + 1, len(pts) - 1)] - pts[max(i - 1, 0)]).normalized()
        sd = t.cross(facing)
        if sd.length < 1e-4: sd = prev_side if prev_side is not None else t.orthogonal()
        sd.normalize()
        if prev_side is not None and sd.dot(prev_side) < 0: sd = -sd
        nm = sd.cross(t).normalized()
        out.append((t, sd, nm)); prev_side = sd
    return out


def spline(ctrl, n):
    """n points along a Catmull-Rom curve through ctrl (Vectors)."""
    c = [ctrl[0]] + list(ctrl) + [ctrl[-1]]
    out = []
    for s_ in range(n):
        u = s_ / (n - 1) * (len(ctrl) - 1); i = min(int(u), len(ctrl) - 2); t = u - i
        p0, p1, p2, p3 = c[i], c[i + 1], c[i + 2], c[i + 3]
        out.append(.5 * ((2 * p1) + (-p0 + p2) * t + (2 * p0 - 5 * p1 + 4 * p2 - p3) * t * t + (-p0 + 3 * p1 - 3 * p2 + p3) * t ** 3))
    return out


class Strands:
    """Many tapered clumps, merged into one mesh object."""

    def __init__(self):
        self.V, self.F, self.UV = [], [], []

    def add(self, ctrl, width, thick, n=18, ring=8, facing=Vector((0, -1, 0)), taper=1.2, tip=.08, twist=0.0, root_scale=1.0):
        """ctrl: control points root to tip. width/thick: half-sizes at the root. The clump narrows to `tip` of
        its root size at the end (a rounded point), with a little swell just after the root."""
        pts = spline([Vector(p) for p in ctrl], n)
        fr = _frames(pts, facing)
        b = len(self.V)
        for j, (p, (t, sd, nm)) in enumerate(zip(pts, fr)):
            u = j / (n - 1)
            k = (tip + (1 - tip) * (1 - u) ** taper) * (root_scale + (1 - root_scale) * min(1.0, u * 4)) * (1 + .18 * math.sin(math.pi * min(1.0, u * 2.2)))
            tw = twist * u
            s2 = sd * math.cos(tw) + nm * math.sin(tw); n2 = nm * math.cos(tw) - sd * math.sin(tw)
            for i in range(ring):
                a = 2 * math.pi * i / ring
                self.V.append(p + s2 * (math.cos(a) * width * k) + n2 * (math.sin(a) * thick * k))
                self.UV.append((i / ring, u))
        for j in range(n - 1):
            for i in range(ring):
                i2 = (i + 1) % ring
                self.F.append((b + j * ring + i, b + j * ring + i2, b + (j + 1) * ring + i2, b + (j + 1) * ring + i))
        # close both ends with a fan
        for j, sgn in ((0, -1), (n - 1, 1)):
            c = len(self.V)
            p, (t, sd, nm) = pts[j], fr[j]
            self.V.append(p + t * sgn * min(width, thick) * (.5 if j == 0 else .3)); self.UV.append((.5, 0.0 if j == 0 else 1.0))
            for i in range(ring):
                i2 = (i + 1) % ring
                a_, b_ = b + j * ring + i, b + j * ring + i2
                self.F.append((a_, b_, c) if sgn > 0 else (b_, a_, c))

    def obj(self, name, material, sub=1):
        me = bpy.data.meshes.new(name)
        me.from_pydata([tuple(v) for v in self.V], [], self.F)
        me.update()
        uv = me.uv_layers.new(name='UVMap')
        for poly in me.polygons:
            for li in poly.loop_indices:
                uv.data[li].uv = self.UV[me.loops[li].vertex_index]
        for p in me.polygons: p.use_smooth = True
        o = _link(bpy.data.objects.new(name, me))
        o.data.materials.append(material)
        if sub:
            m = o.modifiers.new('subsurf', 'SUBSURF'); m.levels = sub; m.render_levels = sub
        return o


# ---------- vertex data ----------
def coords(o):
    me = o.data
    co = np.empty(len(me.vertices) * 3, dtype=np.float64)
    me.vertices.foreach_get('co', co)
    return co.reshape(-1, 3)


def paint(o, name, values):
    """A float attribute on the points, read in materials with an Attribute node."""
    me = o.data
    a = me.attributes.get(name) or me.attributes.new(name, 'FLOAT', 'POINT')
    a.data.foreach_set('value', np.asarray(values, dtype=np.float32).ravel())
    return a


def shape_keys(o, fields):
    """fields: {name: f(co Nx3) -> Nx3 displacement}. Adds a basis and one key per field (skipping ones that do
    not move this object). Returns {name: key}."""
    co = coords(o)
    if o.data.shape_keys is None: o.shape_key_add(name='Basis', from_mix=False)
    out = {}
    for name, f in fields.items():
        d = np.asarray(f(co), dtype=np.float64)
        if d.size == 0 or np.abs(d).max() < 2e-5: continue
        k = o.shape_key_add(name=name, from_mix=False)
        k.slider_min, k.slider_max = -1.0, 1.0
        k.data.foreach_set('co', (co + d).astype(np.float32).ravel())
        out[name] = k
    return out


def key_loop(idb, path, values, frame0=1):
    """Key a property on every frame of a loop (linear, so the values are exactly what was asked)."""
    for i, v in enumerate(values):
        setattr(idb, path, float(v))
        idb.keyframe_insert(path, frame=frame0 + i)
    ad = idb.id_data.animation_data
    if ad and ad.action:
        for fc in _fcurves(ad.action):
            for kp in fc.keyframe_points: kp.interpolation = 'LINEAR'


def _fcurves(action):
    try:
        return list(action.fcurves)
    except AttributeError:          # layered actions (Blender 4.4+)
        out = []
        for layer in action.layers:
            for strip in layer.strips:
                for bag in strip.channelbags:
                    out += list(bag.fcurves)
        return out


def smoothstep(a, b, x):
    t = np.clip((x - a) / (b - a), 0.0, 1.0)
    return t * t * (3 - 2 * t)
