"""Galehoop students for the game: the rival flyer and the keeper, each sitting on a broom, made for glTF.

Built with sculpt.py: every body part is a metaball sketch melted into one smooth skin, voxel-remeshed and then
decimated, so the figures read as soft stylised toys rather than stacked shapes. About 3.5 heads tall, big head, big
eyes with catch-lights, big gloves. No textures: colour, painted shading (ambient occlusion, ray-cast here) and the
scarf's stripes are vertex colours (COLOR_0), which three.js multiplies into each material's colour.

Materials (names matter: js/world.js dyes /^(Robe|Scarf)/ in the house colour):
  Robe    near-white vertex colour (shading only), so the game's tint shows true
  Scarf   two shades (stripes) of white, the same
  Rider   skin, hair, eyes, gloves, trousers, boots: colour in the vertex colours, white material
  Broom   wood and straw, the same;  Brass  the ferrule

Frame: the broom's own (as fly-rider.glb always was): origin on the shaft at about its balance point, the tip
toward +y (the glTF file's -Z), z up. Both figures face +y.
"""
import bpy, math
from mathutils import Vector, Matrix
from mathutils.bvhtree import BVHTree
import numpy as np
from sculpt import Blob, Strands, apply_mods, smoothstep

X, Y, Z = Vector((1, 0, 0)), Vector((0, 1, 0)), Vector((0, 0, 1))
R_ = math.radians


def lin(h):
    h = h.lstrip('#'); out = []
    for i in (0, 2, 4):
        c = int(h[i:i + 2], 16) / 255
        out.append(c / 12.92 if c <= .04045 else ((c + .055) / 1.055) ** 2.4)
    return np.array(out)


def tris(o):
    o.data.calc_loop_triangles(); return len(o.data.loop_triangles)


def decimate(o, target):
    n = tris(o)
    if n > target:
        m = o.modifiers.new('dec', 'DECIMATE'); m.ratio = target / n
        apply_mods(o)
    for p in o.data.polygons: p.use_smooth = True
    return o


def frame(fwd, up):
    """A rotation whose columns are side (x), forward and up."""
    f = Vector(fwd).normalized(); u = (Vector(up) - f * Vector(up).dot(f)).normalized()
    return Matrix((f.cross(u), f, u)).transposed()


def uv_sphere(name, c, rot, semi, seg=10, rings=7):
    """A small ellipsoid mesh (eyes, catch-lights)."""
    V, F = [], []
    V.append(Vector((0, 0, -1)))
    for j in range(1, rings):
        v = -math.pi / 2 + math.pi * j / rings
        for i in range(seg):
            u = 2 * math.pi * i / seg
            V.append(Vector((math.cos(v) * math.cos(u), math.cos(v) * math.sin(u), math.sin(v))))
    V.append(Vector((0, 0, 1)))
    for i in range(seg): F.append((0, 1 + (i + 1) % seg, 1 + i))
    for j in range(rings - 2):
        for i in range(seg):
            a = 1 + j * seg + i; b = 1 + j * seg + (i + 1) % seg
            F.append((a, b, b + seg, a + seg))
    top = len(V) - 1; last = 1 + (rings - 2) * seg
    for i in range(seg): F.append((last + i, last + (i + 1) % seg, top))
    V = [c + rot @ Vector((v.x * semi[0], v.y * semi[1], v.z * semi[2])) for v in V]
    me = bpy.data.meshes.new(name); me.from_pydata([tuple(v) for v in V], [], F); me.update()
    for p in me.polygons: p.use_smooth = True
    o = bpy.data.objects.new(name, me); bpy.context.scene.collection.objects.link(o)
    return o


class Kit:
    """The parts of one figure: each an object, a material key and its colours (one RGB, or f(co Nx3) -> Nx3)."""

    def __init__(self): self.parts = []

    def add(self, o, mat, col, target=None):
        if target: decimate(o, target)
        self.parts.append((o, mat, col))
        return o

    def build(self, name, mats, ao_rays=40):
        for o, key, col in self.parts:
            me = o.data
            co = np.array([v.co[:] for v in me.vertices])
            rgb = col(co) if callable(col) else np.tile(np.asarray(col, dtype=float), (len(co), 1))
            a = me.color_attributes.new('Col', 'FLOAT_COLOR', 'POINT')
            a.data.foreach_set('color', np.concatenate([rgb, np.ones((len(co), 1))], 1).astype(np.float32).ravel())
            me.materials.clear(); me.materials.append(mats[key])
        objs = [p[0] for p in self.parts]
        for o in bpy.context.view_layer.objects: o.select_set(False)
        for o in objs: o.select_set(True)
        bpy.context.view_layer.objects.active = objs[0]
        with bpy.context.temp_override(active_object=objs[0], object=objs[0], selected_objects=objs, selected_editable_objects=objs):
            bpy.ops.object.join()
        o = objs[0]; o.name = name; o.data.name = name
        bake_ao(o, ao_rays)
        try:
            o.data.color_attributes.active_color_name = 'Col'
            o.data.color_attributes.render_color_index = o.data.color_attributes.find('Col')
        except Exception: pass
        return o


def bake_ao(o, rays=40, dist=.2, k=.8):
    """Ambient occlusion into the vertex colours: the share of a hemisphere of short rays that hit the figure."""
    me = o.data
    V = [v.co.copy() for v in me.vertices]
    bvh = BVHTree.FromPolygons(V, [tuple(p.vertices) for p in me.polygons])
    rng = np.random.default_rng(4)
    u1, u2 = rng.random(rays), rng.random(rays)
    D = np.stack([np.sqrt(u1) * np.cos(2 * np.pi * u2), np.sqrt(u1) * np.sin(2 * np.pi * u2), np.sqrt(1 - u1)], 1)
    ao = np.ones(len(V))
    for i, v in enumerate(me.vertices):
        n = v.normal.copy()
        t = n.orthogonal().normalized(); b = n.cross(t)
        p = v.co + n * .003
        hit = 0
        for dx, dy, dz in D:
            if bvh.ray_cast(p, t * dx + b * dy + n * dz, dist)[0] is not None: hit += 1
        ao[i] = 1 - k * hit / rays
    # one pass of smoothing over the edges, so the few rays do not speckle
    e = np.empty(len(me.edges) * 2, dtype=np.int64); me.edges.foreach_get('vertices', e); e = e.reshape(-1, 2)
    s = ao.copy(); c = np.ones(len(V))
    np.add.at(s, e[:, 0], ao[e[:, 1]]); np.add.at(s, e[:, 1], ao[e[:, 0]])
    np.add.at(c, e[:, 0], 1); np.add.at(c, e[:, 1], 1)
    ao = s / c
    a = me.color_attributes['Col']
    col = np.empty(len(V) * 4, dtype=np.float32); a.data.foreach_get('color', col); col = col.reshape(-1, 4)
    shade = ao[:, None] * np.array((1.0, .97, .97)) + (1 - ao[:, None]) * np.array((.0, .0, .02))   # cool in the creases
    col[:, :3] *= shade
    a.data.foreach_set('color', col.ravel())


def materials():
    def vc(name, rough, metal=0.0, sheen=0.0):
        m = bpy.data.materials.new(name); m.use_nodes = True
        nt = m.node_tree; p = next(n for n in nt.nodes if n.type == 'BSDF_PRINCIPLED')
        a = nt.nodes.new('ShaderNodeVertexColor'); a.layer_name = 'Col'
        nt.links.new(a.outputs['Color'], p.inputs['Base Color'])
        p.inputs['Roughness'].default_value = rough; p.inputs['Metallic'].default_value = metal
        return m
    return {'robe': vc('Robe', .8), 'scarf': vc('Scarf', .9), 'rider': vc('Rider', .55), 'broom': vc('Broom', .6),
            'brass': vc('Brass', .35, 1.0)}


# ---------------------------------------------------------------------------------------------------------------
LOOKS = {
    'flyer': dict(skin=lin('e8b393'), blush=lin('e88a7a'), hair=lin('5a2e17'), hair2=lin('8a4a24'), iris=lin('4a2a14')),
    'keeper': dict(skin=lin('9a6446'), blush=lin('b8605a'), hair=lin('1d1512'), hair2=lin('3a2a22'), iris=lin('2a1a10')),
}
GLOVE, GLOVE_PAD = lin('5e3a22'), lin('b98f5f')
TROUSER, BOOT, SOLE = lin('2a2a33'), lin('3b2416'), lin('1a120c')
WOOD, WOOD2, STRAW, STRAW2, BIND = lin('6b3f20'), lin('8f5a2f'), lin('c99a4b'), lin('9d7232'), lin('3a2416')
WHITE = np.array((1.0, 1.0, 1.0))


def broom(kit, seed=1):
    rng = np.random.default_rng(seed)
    # the shaft: a gentle bow, a rounded knob at the tip
    sh = Blob('broom shaft', res=.006)
    pts = [Vector((0, y, .012 * math.sin(math.pi * (y + .2) / 1.25))) for y in np.linspace(-.2, 1.0, 7)]
    for a, b in zip(pts, pts[1:]): sh.capsule(a, b, .021, 3)
    sh.ball(pts[-1] + Vector((0, .02, .004)), .03, 3)
    o = sh.mesh(voxel=.006, smooth=.5, iters=2)
    def wood(co):
        t = np.sin(co[:, 1] * 23 + np.sin(co[:, 1] * 7) * 2) * .5 + .5
        return WOOD * (1 - .35 * t[:, None]) + WOOD2 * (.35 * t[:, None])
    kit.add(o, 'broom', wood, 260)
    # the brass ferrule where the bristles begin
    fe = Blob('broom ferrule', res=.005)
    fe.capsule((0, -.2, 0), (0, -.15, 0), .032, 6)
    kit.add(fe.mesh(voxel=.005, iters=1), 'brass', lin('d9a54a'), 140)
    # the bundle: a tapering, upturned sheaf...
    bu = Blob('broom bundle', res=.01)
    for t in np.linspace(0, 1, 9):
        c = Vector((0, -.2 - .62 * t, .035 * t * t))
        r = .038 + .085 * smoothstep(0, .85, t) - .02 * max(0, t - .85) / .15
        bu.ellipsoid(c, (r * 1.08, .06, r * .92), 2.5)
    o = bu.mesh(voxel=.009, smooth=.5, iters=2)
    def straw(co):
        t = np.clip((-co[:, 1] - .2) / .62, 0, 1)
        return STRAW2 * (1 - t[:, None]) + STRAW * t[:, None]
    kit.add(o, 'broom', straw, 380)
    # ...with chunky twig clumps over it, splaying past its end
    st = Strands()
    for k in range(12):
        a = 2 * math.pi * k / 12 + rng.uniform(-.2, .2)
        f0, f1 = rng.uniform(.3, .5), rng.uniform(.95, 1.12)
        ctrl = []
        for t in (f0, (f0 + f1) / 2, f1):
            c = Vector((0, -.2 - .62 * t, .035 * t * t)); r = (.038 + .085 * smoothstep(0, .85, min(t, 1))) * (1.0 + .08 * (t - f0))
            ctrl.append(c + Vector((math.sin(a) * r, 0, math.cos(a) * r * .92)))
        st.add(ctrl, .02, .008, n=6, ring=4, facing=Vector((math.sin(a), 0, math.cos(a))), taper=1.0, tip=.25)
    o = st.obj('broom twigs', None, sub=0)
    o.data.materials.clear()
    tone = rng.uniform(.8, 1.15, size=12)
    def twig(co):
        t = np.clip((-co[:, 1] - .2) / .75, 0, 1)
        return (STRAW2 * (1 - t[:, None]) + STRAW * t[:, None]) * np.repeat(tone, 6 * 4 + 2)[:len(co), None]
    kit.add(o, 'broom', twig)
    # two leather bindings round the sheaf
    bd = Strands()
    for y, w in ((-.24, .012), (-.31, .014)):
        r = .038 + .085 * float(smoothstep(0, .85, -(y + .2) / .62)) + .006
        ring = [Vector((math.sin(2 * math.pi * i / 10) * r * 1.08, y, math.cos(2 * math.pi * i / 10) * r * .92)) for i in range(11)]
        bd.add(ring, w, .005, n=14, ring=4, facing=Y, taper=0.0, tip=1.0)
    o = bd.obj('broom bindings', None, sub=0); o.data.materials.clear()
    kit.add(o, 'broom', BIND)


def student(kind):
    L = LOOKS[kind]
    kit = Kit()
    broom(kit, 3 if kind == 'flyer' else 5)
    flyer = kind == 'flyer'
    lean = R_(40 if flyer else 6)
    pelvis = Vector((0, .02 if flyer else 0, .105))
    spine = Vector((0, math.sin(lean), math.cos(lean)))
    front = spine.cross(X)                                    # square to the spine, toward the chest
    Rb = Matrix((X, front, spine)).transposed()
    neck = pelvis + spine * .29
    fwd = Vector((0, 1, -.04)).normalized()
    Rh = frame(fwd, Z)
    hc = neck + Rh @ Vector((0, -.012, .15))
    hp = lambda x, f, u: hc + Rh @ Vector((x, f, u))

    # ---- the robe: hips, belly, chest and shoulders in one soft body, with its sleeves and hood
    rb = Blob('robe', res=.011)
    rb.ellipsoid(pelvis, (.15, .13, .1), 2, Rb)
    rb.ellipsoid(pelvis + spine * .11, (.142, .118, .1), 2, Rb)
    rb.ellipsoid(pelvis + spine * .2, (.13, .1, .085), 2, Rb)
    rb.capsule(pelvis + spine * .255 - X * .1, pelvis + spine * .255 + X * .1, .062, 2)
    rb.ellipsoid(neck - spine * .035 - front * .075, (.11, .045, .065), 2, Rb)      # the hood, down on the back
    if flyer:      # the robe's back streams out behind the seat, flattening as it goes
        for k, (y, z, w, l, th) in enumerate(((-.12, .075, .15, .11, .05), (-.26, .1, .13, .09, .032), (-.38, .14, .1, .075, .022), (-.47, .18, .065, .05, .016))):
            rb.ellipsoid((0, y, z), (w, l, th), 3, Matrix.Rotation(R_(-14 - 8 * k), 3, 'X'))
        for sx in (-1, 1):
            rb.ellipsoid((sx * .11, .1, .03), (.07, .14, .065), 2.5, Matrix.Rotation(R_(10), 3, 'X'))
    else:          # hanging down both sides of the broom
        for sx in (-1, 1):
            rb.ellipsoid((sx * .115, .06, -.03), (.075, .13, .12), 2.5, Matrix.Rotation(R_(-sx * 8), 3, 'Y'))
        rb.ellipsoid((0, -.11, .03), (.15, .09, .11), 2.5)
    # arms
    arms = {}
    for sx in (-1, 1):
        sh = neck - spine * .045 + X * (.125 * sx)
        if flyer:
            L1, L2 = .17, .16
            gy = sh.y + math.sqrt(max(.01, ((.93 if sx < 0 else .99) * (L1 + L2)) ** 2 - (sh.x - .03 * sx) ** 2 - (sh.z - .055) ** 2))
            grip = Vector((0, gy, 0))
            wr = grip + Vector((sx * .03, -.055, .045))
            d = wr - sh; dist = min(d.length, (L1 + L2) * .999); dn = d.normalized()
            a_ = (L1 * L1 - L2 * L2 + dist * dist) / (2 * dist); h = math.sqrt(max(0.0, L1 * L1 - a_ * a_))
            pole = Vector((sx * 1.0, -.3, -.5)); pp = (pole - dn * pole.dot(dn)).normalized()
            el = sh + dn * a_ + pp * h
            arms[sx] = dict(sh=sh, el=el, wr=wr, grip=grip)
        else:
            el = sh + Vector((sx * .15, .05, .02))
            wr = el + Vector((sx * .05, .05, .13))
            arms[sx] = dict(sh=sh, el=el, wr=wr)
        a = arms[sx]
        rb.capsule(a['sh'], a['el'], .05, 2)
        cuff = a['el'].lerp(a['wr'], .82)
        rb.capsule(a['el'], cuff, .052, 2)
        rb.ball(cuff, .064, 3)                                 # a soft bell at the cuff
    o = rb.mesh(voxel=.008, smooth=.6, iters=3)
    kit.add(o, 'robe', np.array((.93, .93, .93)), 1150)
    # a dark lining just inside each cuff (on the forearm, where the hand comes out)
    for sx, a in arms.items():
        ln = Blob(f'cuff {sx}', res=.005)
        d = (a['wr'] - a['el']).normalized()
        ln.capsule(a['el'].lerp(a['wr'], .86), a['wr'] - d * .005, .04, 3)
        kit.add(ln.mesh(voxel=.005, iters=1), 'rider', TROUSER * .7, 120)

    # ---- the head: one smooth skin with the neck
    hd = Blob('head', res=.0065)
    hd.ball(hp(0, -.005, .015), .145, 2)
    hd.ellipsoid(hp(0, .03, -.05), (.122, .1, .085), 2, Rh)
    hd.ellipsoid(hp(0, .085, -.088), (.055, .04, .035), 2, Rh)
    for sx in (-1, 1):
        hd.ellipsoid(hp(sx * .068, .085, -.055), (.05, .04, .038), 2, Rh)               # round cheeks
        hd.ellipsoid(hp(sx * .142, -.01, -.022), (.02, .03, .038), 3, Rh)               # ears
    hd.ball(hp(0, .142, -.035), .019, 3)                                                  # a button nose
    hd.capsule(hp(0, -.025, -.1), neck - spine * .03, .045, 2)
    head = hd.mesh(voxel=.0055, smooth=.5, iters=3)
    bvh = BVHTree.FromObject(head, bpy.context.evaluated_depsgraph_get())

    def on_face(x, u, lift=0.0):
        p0 = hp(x, .4, u)
        hit = bvh.ray_cast(p0, -(Rh @ Y), 1.0)
        if hit[0] is None: return hp(x, .14, u), Rh @ Y
        return hit[0] + hit[1] * lift, hit[1]

    inv = Rh.inverted()
    def skin(co):
        loc = (co - np.array(hc)) @ np.array(inv).T
        out = np.tile(L['skin'], (len(co), 1))
        for sx in (-1, 1):
            w = np.exp(-(((loc[:, 0] - sx * .072) ** 2 + (loc[:, 2] + .06) ** 2) / .028 ** 2)) * (loc[:, 1] > 0)
            out = out * (1 - .55 * w[:, None]) + L['blush'] * (.55 * w[:, None])
        return out
    kit.add(head, 'rider', skin, 850)

    # ---- eyes: big dark ovals, lighter at the bottom, two catch-lights each
    for sx in (-1, 1):
        p, n = on_face(sx * .056, -.018)
        up = (Rh @ Z); up = (up - n * up.dot(n)).normalized()
        rot = Matrix((up.cross(n).normalized(), up, n)).transposed()
        e = uv_sphere(f'eye {sx}', p - n * .002, rot, (.027, .038, .009), 12, 8)
        def iris(co, p=p, up=up):
            t = ((co - np.array(p)) @ np.array(up)) / .038
            w = smoothstep(-.7, .35, t)[:, None]
            return L['iris'] * 1.6 * (1 - w) + np.array((.006, .004, .004)) * w
        kit.add(e, 'rider', iris)
        side = up.cross(n).normalized() * sx
        kit.add(uv_sphere(f'spark {sx}', p + up * .016 + side * .008 + n * .006, rot, (.0085, .0095, .004), 8, 5), 'rider', WHITE * 1.6)
        kit.add(uv_sphere(f'spark2 {sx}', p - up * .017 - side * .009 + n * .006, rot, (.004, .004, .002), 6, 4), 'rider', WHITE * 1.2)
    # brows and a small smile, lying on the face
    fs = Strands()
    for sx in (-1, 1):
        ctrl = [on_face(sx * x, u, .004)[0] for x, u in ((.032, .04), (.058, .049), (.084, .042))]
        fs.add(ctrl, .007, .004, n=6, ring=4, facing=-(Rh @ Y), taper=.7, tip=.5)
    mouth = [((-.024, -.078), (0, -.088), (.024, -.078))] if flyer else [((-.03, -.074), (0, -.084), (.03, -.072))]
    for m in mouth:
        fs.add([on_face(x, u, .002)[0] for x, u in m], .0055, .0035, n=7, ring=4, facing=-(Rh @ Y), taper=0.0, tip=1.0)
    o = fs.obj('face marks', None, sub=0); o.data.materials.clear()
    def marks(co):
        out = np.tile(L['hair'] * .8, (len(co), 1))
        out[2 * (6 * 4 + 2):] = lin('6b2a22')          # the mouth, after the two brows
        return out
    kit.add(o, 'rider', marks)

    # ---- hair: a soft cap, a chunky swept fringe, locks over the ears and a tuft at the crown
    hr = Blob('hair', res=.0075)
    hr.ellipsoid(hp(0, -.036, .042), (.16, .154, .144), 2, Rh)
    part = .012 if flyer else -.01
    for k in range(-3, 4):
        x0 = k * .03 + part
        hr.capsule(hp(x0 * .5, -.01, .155), hp(x0 * 1.15 + .016, .12, .074 - .006 * abs(k)), .029 - .0025 * abs(k), 3)
    for sx in (-1, 1):
        hr.capsule(hp(sx * .128, .0, .07), hp(sx * .14, .055, -.035), .026, 3)
        hr.capsule(hp(sx * .09, -.12, .0), hp(sx * .06, -.13, -.085), .035, 3)
    hr.ball(hp(0, -.13, -.05), .05, 2)
    hair = hr.mesh(voxel=.006, smooth=.5, iters=3)
    tuft = Strands()
    tuft.add([hp(0, -.03, .17), hp(.01, -.06, .215), hp(.04, -.1, .225)], .02, .012, n=7, ring=5, taper=1.2, tip=.15, facing=Rh @ Y)
    tuft.add([hp(-.03, -.05, .165), hp(-.05, -.09, .2), hp(-.075, -.12, .2)], .016, .01, n=6, ring=5, taper=1.2, tip=.15, facing=Rh @ Y)
    t = tuft.obj('tuft', None, sub=0); t.data.materials.clear()
    def hairc(co):
        loc = (co - np.array(hc)) @ np.array(inv).T
        w = (np.sin(loc[:, 0] * 90 + loc[:, 2] * 40) * .5 + .5)[:, None] * .45          # broad streaks
        top = smoothstep(.05, .16, loc[:, 2])[:, None] * .5                              # light catching the top
        return L['hair'] * (1 - w - top) + L['hair2'] * (w + top)
    kit.add(hair, 'rider', hairc, 720)
    kit.add(t, 'rider', hairc)

    # ---- hands: big gloves
    for sx, a in arms.items():
        gb = Blob(f'glove {sx}', res=.0055)
        d = (a['wr'] - a['el']).normalized()
        gb.capsule(a['wr'] - d * .03, a['wr'] + d * .01, .036, 2)                   # the wrist inside the cuff
        if flyer:      # a fist round the shaft, knuckles outward, the thumb over the top
            g = a['grip']
            gb.ellipsoid(g + Vector((sx * .006, 0, .012)), (.056, .06, .05), 2)
            gb.capsule(a['wr'] + d * .005, g + Vector((sx * .02, -.02, .03)), .038, 2)
            for k in range(4):
                gb.ball(g + Vector((sx * .042, -.03 + .02 * k, .0)), .019, 4)
            gb.capsule(g + Vector((-sx * .02, -.025, .045)), g + Vector((-sx * .005, .035, .042)), .017, 4)
        else:          # open, fingers spread, palm toward the oncoming player
            pc = a['wr'] + Vector((sx * .012, .01, .07))
            gb.ellipsoid(pc, (.058, .03, .062), 2.5)
            gb.capsule(a['wr'] + d * .005, pc - Vector((0, 0, .03)), .04, 2)
            for k, dx in enumerate((-.036, -.012, .012, .036)):
                b0 = pc + Vector((dx, .0, .045))
                gb.capsule(b0, b0 + Vector((dx * .7, .012, .062 - .006 * abs(k - 1.5) ** 2)), .0185, 5)
            gb.capsule(pc + Vector((-sx * .045, .006, -.012)), pc + Vector((-sx * .1, .022, .03)), .02, 5)
        o = gb.mesh(voxel=.005, smooth=.5, iters=2)
        wr = np.array(a['wr'])
        def glove(co, wr=wr, d=np.array(d)):
            cuff = smoothstep(.012, -.004, (co - wr) @ d)[:, None]                     # a pale padded cuff
            return GLOVE * (1 - cuff) + GLOVE_PAD * cuff
        kit.add(o, 'rider', glove, 340 if not flyer else 260)

    # ---- legs and boots
    for sx in (-1, 1):
        if flyer:
            hip, knee, ank = Vector((sx * .08, .03, .05)), Vector((sx * .125, .21, -.05)), Vector((sx * .115, .04, -.155))
            toe = Vector((0, -.6, -.8)).normalized()
        else:
            hip, knee, ank = Vector((sx * .08, .05, .05)), Vector((sx * .13, .2, -.01)), Vector((sx * .13, .17, -.22))
            toe = Vector((0, .9, -.3)).normalized()
        lg = Blob(f'leg {sx}', res=.007)
        lg.capsule(hip, knee, .056, 2); lg.capsule(knee, ank, .046, 2)
        kit.add(lg.mesh(voxel=.007, iters=2), 'rider', TROUSER, 160)
        bt = Blob(f'boot {sx}', res=.006)
        bt.capsule(ank + (knee - ank).normalized() * .05, ank, .05, 2)
        foot = ank + toe * .06
        rot = frame(toe, Vector((0, 0, 1)) - toe * toe.z)
        bt.ellipsoid(foot, (.048, .085, .045), 2.5, rot)
        o = bt.mesh(voxel=.006, iters=2)
        def boot(co, foot=np.array(foot), up=np.array(rot @ Z)):
            s = smoothstep(-.03, -.04, (co - foot) @ up)[:, None]
            return BOOT * (1 - s) + SOLE * s
        kit.add(o, 'rider', boot, 170)

    # ---- the scarf: wound twice round the neck, two striped ends
    sc = Strands(); spans = []
    def scarf_add(ctrl, *a, **k):
        b = len(sc.V); sc.add(ctrl, *a, **k)
        ln = sum((Vector(p) - Vector(q)).length for p, q in zip(ctrl, ctrl[1:]))
        spans.append((b, len(sc.V), ln))
    nk = neck - spine * .005
    for j, (r1, r2, dz) in enumerate(((.088, .082, .0), (.093, .086, .028))):
        ring = [nk + X * (r1 * math.cos(2 * math.pi * i / 10)) + front * (r2 * math.sin(2 * math.pi * i / 10)) + spine * (dz + .008 * math.sin(4 * math.pi * i / 10)) for i in range(11)]
        scarf_add(ring, .026, .024, n=22, ring=6, facing=spine, taper=0.0, tip=1.0)
    for sx, ln, ph in ((1, 1.0, 0.0), (-1, .8, 1.9)):
        if flyer:
            s0 = nk - front * .085 + X * (.035 * sx)
            ctrl = [s0] + [s0 + Vector((sx * (.03 * t + .03 * math.sin(t * 5 + ph)), -.5 * ln * t, .06 * t + .04 * math.sin(t * 6 + ph) * t)) for t in (.25, .5, .75, 1.0)]
            facing = Z
        else:
            s0 = nk + front * .1 + X * (.04 * sx)
            ctrl = [s0, s0 + Vector((sx * .02, .04, -.06)), s0 + Vector((sx * .035, .05, -.15 * ln)), s0 + Vector((sx * .05, .045, -.24 * ln))]
            facing = -Y
        scarf_add(ctrl, .04, .011, n=16, ring=6, facing=facing, taper=0.0, tip=1.0, twist=.6 * sx)
    o = sc.obj('scarf', None, sub=0); o.data.materials.clear()
    uvv = np.array([uv[1] for uv in sc.UV])
    def stripes(co):
        out = np.ones((len(co), 3))
        for b, e_, ln in spans:
            k = np.floor(uvv[b:e_] * ln / .045).astype(int) % 2
            out[b:e_] = np.where(k[:, None] == 0, 1.0, .26)
        return out
    kit.add(o, 'scarf', stripes)

    top = max((v.co.z for v in hair.data.vertices), default=0)
    return kit, top
