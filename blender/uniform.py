"""The school uniform for the Yuletide Ball's school list: a folded near-black wool robe (a sleeve folded on
top with a turned-back wine cuff, the collar laid flat, the wine lining showing as a soft rolled edge, gold
piping), a cream Fair-Isle knitted scarf with forest-green and wine bands that falls and drapes over it, and
a charcoal felt hat with a wine velvet band that drops on top. 900 x 900, 30 fps, frames 1-105; the last
frame is the one the game holds.

    blender -b --factory-startup -P blender/uniform.py -- --save                 (builds, bakes the scarf, saves out/uniform.blend)
    blender -b --factory-startup -P blender/uniform.py -- --preview p.png --frame 105 [--pct 50 --samples 40] [--nosim]

Timing: the robe floats down and lands (1-35); the scarf falls and drapes over it (25-70, a cloth
simulation baked into the .blend); the hat drops on top and settles (60-90); everything holds (90-105).
The camera is framed automatically on the finished arrangement (about 70% of the width, centred).
All the designs here are the school's own: no other school's colours or marks.
"""
import sys, os, math, random
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from lib import *

FRAMES = (1, 105)
SIZE = (900, 900)
A = args()

reset()
scene = bpy.context.scene
scene.frame_start, scene.frame_end = FRAMES
scene.cycles.transparent_max_bounces = 48      # fading objects are see-through; too few bounces shows them black

# ================================================================ materials

def fadeable(m):
    """Lets an object fade in: its custom property 'appear' (0..1) mixes the material with see-through."""
    n, l = m.node_tree.nodes, m.node_tree.links
    out = n['Material Output']
    shader = out.inputs['Surface'].links[0].from_socket
    attr = n.new('ShaderNodeAttribute'); attr.attribute_type = 'OBJECT'; attr.attribute_name = 'appear'
    tr = n.new('ShaderNodeBsdfTransparent')
    mix = n.new('ShaderNodeMixShader')
    l.new(attr.outputs['Fac'], mix.inputs['Fac'])
    l.new(tr.outputs[0], mix.inputs[1])
    l.new(shader, mix.inputs[2])
    l.new(mix.outputs[0], out.inputs['Surface'])
    return m

def M(n, l, op, a=None, b=None, c=None):
    """A math node; a, b, c are sockets or numbers."""
    m = n.new('ShaderNodeMath'); m.operation = op
    for i, x in enumerate((a, b, c)):
        if x is None: continue
        if isinstance(x, (int, float)): m.inputs[i].default_value = x
        else: l.new(x, m.inputs[i])
    return m.outputs[0]

def cloth_fibre(n, l, p, coords, weave_scale, fuzz_scale, strength, dist, diagonal=True):
    """Fine woven or knitted relief plus loose fibres, into the material's normal."""
    tw = n.new('ShaderNodeTexWave'); tw.wave_type = 'BANDS'; tw.bands_direction = 'DIAGONAL' if diagonal else 'X'
    tw.inputs['Scale'].default_value = weave_scale; tw.inputs['Distortion'].default_value = .6; tw.inputs['Detail'].default_value = 1
    fz = n.new('ShaderNodeTexNoise'); fz.inputs['Scale'].default_value = fuzz_scale; fz.inputs['Detail'].default_value = 6
    for t in (tw, fz): l.new(coords, t.inputs['Vector'])
    h = M(n, l, 'MULTIPLY_ADD', tw.outputs['Fac'], .7, fz.outputs['Fac'])
    bump = n.new('ShaderNodeBump'); bump.inputs['Strength'].default_value = strength; bump.inputs['Distance'].default_value = dist
    l.new(h, bump.inputs['Height']); l.new(bump.outputs['Normal'], p.inputs['Normal'])
    return bump

def wool():
    """Near-black wool: a cool sheen that catches the moonlight rim, a fine twill, a little colour variation."""
    m = mat('Wool', (.004, .004, .006), .85, sheen=.6, sheen_roughness=.3)
    n, l, p = nodes(m)
    p.inputs['Sheen Tint'].default_value = (.16, .18, .25, 1)
    p.inputs['Specular IOR Level'].default_value = .1         # cloth hardly reflects; more looks like grey plastic
    tc = n.new('ShaderNodeTexCoord')
    cloth_fibre(n, l, p, tc.outputs['Object'], 230, 700, .42, .0011)
    big = n.new('ShaderNodeTexNoise'); big.inputs['Scale'].default_value = 7; big.inputs['Detail'].default_value = 3
    l.new(tc.outputs['Object'], big.inputs['Vector'])
    ramp = n.new('ShaderNodeValToRGB')
    ramp.color_ramp.elements[0].color = (.0028, .0028, .0042, 1); ramp.color_ramp.elements[1].color = (.0075, .0072, .010, 1)
    l.new(big.outputs['Fac'], ramp.inputs['Fac']); l.new(ramp.outputs['Color'], p.inputs['Base Color'])
    rr = n.new('ShaderNodeMapRange'); rr.inputs['To Min'].default_value = .78; rr.inputs['To Max'].default_value = .92
    l.new(big.outputs['Fac'], rr.inputs['Value']); l.new(rr.outputs['Result'], p.inputs['Roughness'])
    return fadeable(m)

def velvet(name, color):
    """Wine velvet: deep colour, a bright soft sheen at the edges, no shine."""
    m = mat(name, color, .9, sheen=1.0, sheen_roughness=.35)
    n, l, p = nodes(m)
    p.inputs['Sheen Tint'].default_value = (1.0, .55, .6, 1)
    p.inputs['Specular IOR Level'].default_value = .1
    noise_bump(m, scale=500, strength=.18, detail=6)
    return fadeable(m)

def felt():
    """Charcoal-navy felt: matte, fuzzy at the edges, slightly uneven."""
    m = mat('Felt', (.010, .011, .019), .9, sheen=.45, sheen_roughness=.45)
    n, l, p = nodes(m)
    p.inputs['Sheen Tint'].default_value = (.17, .19, .28, 1)
    p.inputs['Specular IOR Level'].default_value = .04
    tc = n.new('ShaderNodeTexCoord')
    nz = n.new('ShaderNodeTexNoise'); nz.inputs['Scale'].default_value = 340; nz.inputs['Detail'].default_value = 12
    blot = n.new('ShaderNodeTexNoise'); blot.inputs['Scale'].default_value = 6; blot.inputs['Detail'].default_value = 4
    for t in (nz, blot): l.new(tc.outputs['Object'], t.inputs['Vector'])
    bump = n.new('ShaderNodeBump'); bump.inputs['Strength'].default_value = .3; bump.inputs['Distance'].default_value = .0012
    l.new(nz.outputs['Fac'], bump.inputs['Height']); l.new(bump.outputs['Normal'], p.inputs['Normal'])
    rr = n.new('ShaderNodeMapRange'); rr.inputs['To Min'].default_value = .84; rr.inputs['To Max'].default_value = .98
    l.new(blot.outputs['Fac'], rr.inputs['Value']); l.new(rr.outputs['Result'], p.inputs['Roughness'])
    ramp = n.new('ShaderNodeValToRGB')
    ramp.color_ramp.elements[0].color = (.008, .009, .016, 1); ramp.color_ramp.elements[1].color = (.015, .016, .026, 1)
    l.new(blot.outputs['Fac'], ramp.inputs['Fac']); l.new(ramp.outputs['Color'], p.inputs['Base Color'])
    return fadeable(m)

def gilt(name='Gilt', rough=.24):
    return fadeable(gold(name, rough))

def enamel():
    return fadeable(mat('Enamel', (.33, .01, .04), .12, coat=1.0, coat_roughness=.05))

CREAM = (.46, .39, .28)
GREEN = (.010, .075, .035)
WINE = (.17, .004, .016)
SW, SL = .30, 2.5          # the scarf's width and length, in metres

def knit():
    """A cream Fair-Isle knit: near each end a band of green, wine, green with dot rows either side;
    stripes run across the scarf. A V-stitch relief at a fine scale and a soft yarn fuzz."""
    m = mat('Knit', CREAM, .9, sheen=.5, sheen_roughness=.35)
    n, l, p = nodes(m)
    p.inputs['Sheen Tint'].default_value = (1, .96, .9, 1)
    p.inputs['Specular IOR Level'].default_value = .08
    uv = n.new('ShaderNodeUVMap')
    sep = n.new('ShaderNodeSeparateXYZ'); l.new(uv.outputs['UV'], sep.inputs[0])
    u, v = sep.outputs['X'], sep.outputs['Y']
    d = M(n, l, 'MULTIPLY', v, SL)                          # metres along
    e = M(n, l, 'MINIMUM', d, M(n, l, 'SUBTRACT', SL, d))   # metres from the nearest end
    x = M(n, l, 'MULTIPLY', u, SW)                          # metres across

    def band(a, b):
        return M(n, l, 'MULTIPLY', M(n, l, 'GREATER_THAN', e, a), M(n, l, 'LESS_THAN', e, b))

    def dots(e0, count, r):
        # a row of round dots across the scarf, centred at e0 from each end
        cell = SW / count
        fx = M(n, l, 'MULTIPLY', M(n, l, 'SUBTRACT', M(n, l, 'FRACT', M(n, l, 'MULTIPLY', u, count)), .5), cell)
        de = M(n, l, 'SUBTRACT', e, e0)
        dist = M(n, l, 'SQRT', M(n, l, 'ADD', M(n, l, 'MULTIPLY', fx, fx), M(n, l, 'MULTIPLY', de, de)))
        return M(n, l, 'LESS_THAN', dist, r)

    def tiny_flakes(e0, count):
        # small plus-shaped snowflake marks between the stripes
        cell = SW / count
        fx = M(n, l, 'ABSOLUTE', M(n, l, 'MULTIPLY', M(n, l, 'SUBTRACT', M(n, l, 'FRACT', M(n, l, 'MULTIPLY', u, count)), .5), cell))
        de = M(n, l, 'ABSOLUTE', M(n, l, 'SUBTRACT', e, e0))
        arm_a = M(n, l, 'MULTIPLY', M(n, l, 'LESS_THAN', fx, .0028), M(n, l, 'LESS_THAN', de, .011))
        arm_b = M(n, l, 'MULTIPLY', M(n, l, 'LESS_THAN', de, .0028), M(n, l, 'LESS_THAN', fx, .011))
        return M(n, l, 'MAXIMUM', arm_a, arm_b)

    green = M(n, l, 'MAXIMUM', M(n, l, 'MAXIMUM', band(.095, .128), band(.215, .248)), dots(.068, 10, .0055))
    green = M(n, l, 'MAXIMUM', green, dots(.275, 10, .0055))
    wine = M(n, l, 'MAXIMUM', band(.150, .193), tiny_flakes(.36, 6))
    wine = M(n, l, 'MAXIMUM', wine, band(.505, .515))
    c1 = n.new('ShaderNodeMix'); c1.data_type = 'RGBA'
    c1.inputs['A'].default_value = (*CREAM, 1); c1.inputs['B'].default_value = (*GREEN, 1)
    l.new(green, c1.inputs['Factor'])
    c2 = n.new('ShaderNodeMix'); c2.data_type = 'RGBA'; c2.inputs['B'].default_value = (*WINE, 1)
    l.new(c1.outputs['Result'], c2.inputs['A']); l.new(wine, c2.inputs['Factor'])
    # yarn colour variation
    yv = n.new('ShaderNodeTexNoise'); yv.inputs['Scale'].default_value = 90; yv.inputs['Detail'].default_value = 4
    l.new(uv.outputs['UV'], yv.inputs['Vector'])
    c3 = n.new('ShaderNodeMix'); c3.data_type = 'RGBA'; c3.blend_type = 'MULTIPLY'; c3.inputs['Factor'].default_value = .22
    l.new(c2.outputs['Result'], c3.inputs['A']); l.new(yv.outputs['Color'], c3.inputs['B'])
    l.new(c3.outputs['Result'], p.inputs['Base Color'])
    # knit relief: columns of V stitches about 7 mm wide and 6 mm tall
    cu = M(n, l, 'MULTIPLY', u, 42.0)
    au = M(n, l, 'ABSOLUTE', M(n, l, 'SUBTRACT', M(n, l, 'FRACT', cu), .5))
    rows = M(n, l, 'ADD', M(n, l, 'MULTIPLY', v, SL / .006), M(n, l, 'MULTIPLY', au, 1.1))
    wave = M(n, l, 'SINE', M(n, l, 'MULTIPLY', rows, 2 * math.pi))
    h = M(n, l, 'ADD', M(n, l, 'MULTIPLY', wave, .6), M(n, l, 'MULTIPLY', au, -2.2))
    fz = n.new('ShaderNodeTexNoise'); fz.inputs['Scale'].default_value = 900; fz.inputs['Detail'].default_value = 6
    l.new(uv.outputs['UV'], fz.inputs['Vector'])
    h = M(n, l, 'MULTIPLY_ADD', fz.outputs['Fac'], .5, h)
    bump = n.new('ShaderNodeBump'); bump.inputs['Strength'].default_value = .8; bump.inputs['Distance'].default_value = .0024
    l.new(h, bump.inputs['Height']); l.new(bump.outputs['Normal'], p.inputs['Normal'])
    return fadeable(m)

def yarn(name, color):
    # the same yarn as the knit (its colour, as the knit's own colour variation leaves it, and its sheen)
    m = mat(name, color, .9, sheen=.5, sheen_roughness=.35)
    n, l, p = nodes(m)
    p.inputs['Sheen Tint'].default_value = (1, .96, .9, 1)
    p.inputs['Specular IOR Level'].default_value = .06
    noise_bump(m, scale=600, strength=.45)
    return fadeable(m)

WOOL, FELT, GILT, ENAMEL, KNIT = wool(), felt(), gilt(), enamel(), knit()
LINING = velvet('Lining', (.16, .004, .02))
BAND = velvet('Band', (.20, .005, .024))
YARN_CREAM = yarn('YarnCream', tuple(c * .89 for c in CREAM))

def appear(o, keys):
    """keys: [(frame, value)]: fades an object in."""
    o['appear'] = 1.0
    for f, v in keys:
        o['appear'] = v
        o.keyframe_insert('["appear"]', frame=f)

# ================================================================ the folded robe

robe = empty('Robe')

def tex(name, kind, size, depth=2):
    t = bpy.data.textures.new(name, kind)
    if hasattr(t, 'noise_scale'): t.noise_scale = size
    if hasattr(t, 'noise_depth'): t.noise_depth = depth
    return t

def groove(x, y, x0, y0, x1, y1, width):
    """0..1: how close (x, y) is to the line segment from (x0, y0) to (x1, y1)."""
    dx, dy = x1 - x0, y1 - y0
    t = max(0.0, min(1.0, ((x - x0) * dx + (y - y0) * dy) / (dx * dx + dy * dy)))
    px, py = x0 + dx * t, y0 + dy * t
    return math.exp(-((x - px) ** 2 + (y - py) ** 2) / (width * width))

def fold_layer(name, sx, sy, sz, z0, material, front=0.0, soft=.012, seed=0, dx=0.0, creases=()):
    """One folded layer of cloth: fully rounded folds, an uneven outline, pinched corners and creases."""
    bm = bmesh.new()
    bmesh.ops.create_cube(bm, size=1)
    bmesh.ops.scale(bm, vec=(sx, sy, sz), verts=bm.verts)
    bmesh.ops.subdivide_edges(bm, edges=bm.edges[:], cuts=26, use_grid_fill=True)
    r = random.Random(seed)
    ph = [r.uniform(0, 6.28) for _ in range(8)]
    corners = [(-sx / 2, -sy / 2), (sx / 2, -sy / 2), (-sx / 2, sy / 2), (sx / 2, sy / 2)]
    for v in bm.verts:
        x, y, z = v.co
        nx, ny = 2 * x / sx, 2 * y / sy
        pillow = max(0.0, (1 - nx ** 6)) * max(0.0, (1 - ny ** 6))
        top = z > 0
        if top: v.co.z += sz * .28 * pillow
        else: v.co.z -= sz * .08 * pillow
        # an uneven outline: folded cloth is never a ruler-straight rectangle
        v.co.x += .016 * math.sin(y * 3.1 + ph[0]) + .008 * math.sin(y * 7.3 + ph[1])
        v.co.y += .014 * math.sin(x * 2.3 + ph[2]) + .007 * math.sin(x * 6.1 + ph[3])
        # the folds bulge in the middle of each side and pinch in at the corners
        if y < -sy * .3: v.co.y -= .016 * (1 - nx * nx)
        if abs(x) > sx * .3: v.co.x += math.copysign(.012 * (1 - ny * ny), x)
        # pinch wrinkles fanning out from the corners
        for cx, cy in corners:
            dd = math.hypot(x - cx, y - cy)
            if dd < .2:
                w = (1 - dd / .2) ** 2
                ang = math.atan2(y - cy, x - cx)
                v.co.z += (1 if top else -1) * sz * .22 * w * math.sin(ang * 9 + ph[4])
        # long soft creases across the top
        if top:
            for (x0, y0, x1, y1, depth, width) in creases:
                v.co.z -= depth * groove(x, y, x0, y0, x1, y1, width)
    me = bpy.data.meshes.new(name); bm.to_mesh(me); bm.free()
    o = link(bpy.data.objects.new(name, me), robe)
    o.location = (dx, front, z0 + sz / 2)
    modifier(o, 'BEVEL', width=sz * .49, segments=8, limit_method='ANGLE', angle_limit=math.radians(50))
    modifier(o, 'SUBSURF', levels=1, render_levels=2)
    d1 = modifier(o, 'DISPLACE', texture=tex(name + 'soft', 'CLOUDS', .45), strength=soft, mid_level=.5)
    d1.texture_coords = 'LOCAL'
    mt = bpy.data.textures.new(name + 'creases', 'MARBLE'); mt.noise_scale = .1; mt.turbulence = 5; mt.marble_type = 'SHARPER'
    d2 = modifier(o, 'DISPLACE', texture=mt, strength=.006, mid_level=.5); d2.texture_coords = 'LOCAL'
    smooth(o, 70)
    assign(o, material)
    return o

L = [
    fold_layer('Fold1', 1.60, 1.10, .080, 0.000, WOOL, 0.0, .012, 1, .01),
    fold_layer('Fold2', 1.57, 1.08, .078, 0.080, WOOL, -.010, .012, 2, -.012),
    fold_layer('Fold3', 1.55, 1.07, .090, 0.158, WOOL, -.004, .014, 4, -.004,
               creases=[(-.7, .12, .7, .05, .010, .05), (-.2, .5, .1, -.4, .007, .04), (.35, .48, .55, -.1, .006, .035)]),
]
TOP = 0.158 + .090 + .022   # the top of the stack, at rest (with its soft middle)

def edge_line(layer, z_at, inset):
    """Points along the front of a layer at height z_at (in the layer's space), following its real outline."""
    deps = bpy.context.evaluated_depsgraph_get()
    ev = layer.evaluated_get(deps); me = ev.to_mesh()
    sx = layer.dimensions.x
    bins = {}
    for v in me.vertices:
        x, y, z = v.co
        if abs(z - z_at) < .007 and y < 0 and abs(x) < sx / 2 - inset:
            k = round(x / .03)
            bins[k] = min(bins.get(k, 9), y)
    ev.to_mesh_clear()
    pts = [(k * .03, bins[k]) for k in sorted(bins)]
    return [(x, sum(p[1] for p in pts[max(0, i - 1):i + 2]) / len(pts[max(0, i - 1):i + 2])) for i, (x, _) in enumerate(pts)]

def cord(name, layer, z_at, inset, radius, push, material, wobble=0.0):
    sm = edge_line(layer, z_at, inset)
    cu = bpy.data.curves.new(name, 'CURVE'); cu.dimensions = '3D'
    cu.bevel_depth = radius; cu.bevel_resolution = 4
    sp = cu.splines.new('NURBS'); sp.points.add(len(sm) - 1); sp.use_endpoint_u = True; sp.order_u = 3
    L0 = layer.location
    for i, (x, y) in enumerate(sm):
        w = wobble * math.sin(i * 1.3)
        sp.points[i].co = (L0.x + x, L0.y + y - push + w * .4, L0.z + z_at + w, 1)
    o = link(bpy.data.objects.new(name, cu), robe)
    return assign(o, material)

# the wine lining, showing as a soft rolled edge where the top fold meets the one below; gold piping above it
ROLL = cord('LiningRoll', L[2], -.090 * .34, .05, .02, .006, LINING, wobble=.0012)
PIPE = cord('Piping', L[2], .090 * .06, .09, .0058, .004, GILT)

# ---- a sleeve folded across the front of the top, with a turned-back wine cuff
def sleeve():
    seg, N = 28, 46
    path = [(.10, .12), (-.16, -.08), (-.40, -.30), (-.60, -.47)]       # from where it tucks in to the cuff, near the front-left corner
    def at(t):
        # a gentle curve through the points
        k = t * (len(path) - 1); i = min(int(k), len(path) - 2); f = k - i
        a, b = path[i], path[i + 1]
        return (a[0] + (b[0] - a[0]) * f, a[1] + (b[1] - a[1]) * f)
    verts, faces, mats = [], [], []
    for i in range(N + 1):
        t = i / N
        cx, cy = at(t)
        nx, ny = at(min(1, t + .01)); px, py = at(max(0, t - .01))
        tx, ty = nx - px, ny - py; tl = math.hypot(tx, ty); tx, ty = tx / tl, ty / tl
        sx, sy = -ty, tx                                  # sideways, flat on the robe
        cuff = t > .86
        w = .11 * (1 + .18 * t) + (.012 if cuff else 0)   # half-width: widens toward the cuff
        h = .022 + (.008 if cuff else 0)
        sink = -.03 * max(0.0, 1 - t / .12)               # the far end tucks into the fold
        for j in range(seg):
            a = 2 * math.pi * j / seg
            ca, sa = math.cos(a), math.sin(a)
            # compression wrinkles along the sleeve, stronger on top
            wr = 1 + .06 * math.sin(t * 38 + j * .4) * max(0, sa) + .03 * math.sin(t * 71 + j)
            ox, oz = w * ca * wr, h * sa * wr
            oz = oz if oz > 0 else oz * .35            # a flatter underside
            verts.append((cx + sx * ox, cy + sy * ox, TOP + h * .55 + oz + sink))
        if i < N:
            for j in range(seg):
                a0, b0 = i * seg + j, i * seg + (j + 1) % seg
                faces.append((a0, b0, b0 + seg, a0 + seg))
                mats.append(1 if cuff else 0)
    me = bpy.data.meshes.new('Sleeve'); me.from_pydata(verts, [], faces); me.update()
    for poly, mi in zip(me.polygons, mats): poly.material_index = mi
    o = link(bpy.data.objects.new('Sleeve', me), robe)
    o.data.materials.append(WOOL); o.data.materials.append(LINING)
    bpy.context.view_layer.objects.active = o
    o.select_set(True); bpy.ops.object.mode_set(mode='EDIT'); bpy.ops.mesh.select_all(action='SELECT')
    bpy.ops.mesh.normals_make_consistent(inside=False); bpy.ops.object.mode_set(mode='OBJECT'); o.select_set(False)
    # the inside of the sleeve (seen at the cuff opening) is the wine lining
    modifier(o, 'SOLIDIFY', thickness=.008, offset=-1, use_even_offset=True, material_offset=1, material_offset_rim=1)
    modifier(o, 'SUBSURF', levels=1, render_levels=2)
    d = modifier(o, 'DISPLACE', texture=tex('sleevesoft', 'CLOUDS', .2), strength=.006, mid_level=.5); d.texture_coords = 'LOCAL'
    smooth(o, 70)
    return o

SLEEVE = sleeve()

# ---- the collar, laid flat at the back of the top fold, its wine underside rolling over at the inner edge
def collar():
    seg, N = 20, 40
    C, R = (.36, .22), .30
    verts, faces, mats = [], [], []
    for i in range(N + 1):
        th = math.radians(200 - 220 * i / N)
        cx, cy = C[0] + R * math.cos(th), C[1] + R * math.sin(th) * .8
        rx, ry = math.cos(th), math.sin(th) * .8; rl = math.hypot(rx, ry); rx, ry = rx / rl, ry / rl
        for j in range(seg):
            a = 2 * math.pi * j / seg
            ca, sa = math.cos(a), math.sin(a)
            ox, oz = .10 * ca, .011 * sa
            oz = oz if oz > 0 else oz * .3
            ripple = .004 * math.sin(i * .9)
            verts.append((cx + rx * ox, cy + ry * ox, TOP + .012 + oz + ripple))
        if i < N:
            for j in range(seg):
                a0, b0 = i * seg + j, i * seg + (j + 1) % seg
                faces.append((a0, b0, b0 + seg, a0 + seg))
                # the inner half of the roll shows the lining
                mats.append(0)
    me = bpy.data.meshes.new('Collar'); me.from_pydata(verts, [], faces); me.update()
    for poly, mi in zip(me.polygons, mats): poly.material_index = mi
    o = link(bpy.data.objects.new('Collar', me), robe)
    o.data.materials.append(WOOL); o.data.materials.append(LINING)
    bpy.context.view_layer.objects.active = o
    o.select_set(True); bpy.ops.object.mode_set(mode='EDIT'); bpy.ops.mesh.select_all(action='SELECT')
    bpy.ops.mesh.normals_make_consistent(inside=False); bpy.ops.object.mode_set(mode='OBJECT'); o.select_set(False)
    modifier(o, 'SUBSURF', levels=1, render_levels=2)
    smooth(o, 70)
    return o

COLLAR = collar()

# ---- a crest pin on the top fold: a gilt shield, wine enamel, a raised E
def shield_pts(w, h):
    """A heraldic shield: a notched top, straight sides, curving to a point at the bottom."""
    right = [(w / 2, h * .2), (w / 2, -h * .08)]
    for i in range(1, 13):
        t = i / 12
        right.append((w / 2 * (1 - t * t), -h * .08 - h * .52 * t))
    left = [(-x, y) for (x, y) in reversed(right[:-1])]
    top = [(-w * .3, h * .26), (0, h * .2), (w * .3, h * .26)]
    return right + left + top

def flat_shape(name, pts, depth, bevel, parent):
    cu = bpy.data.curves.new(name, 'CURVE'); cu.dimensions = '2D'; cu.fill_mode = 'BOTH'
    cu.extrude = depth; cu.bevel_depth = bevel; cu.bevel_resolution = 2
    sp = cu.splines.new('POLY'); sp.points.add(len(pts) - 1)
    for i, (x, y) in enumerate(pts): sp.points[i].co = (x, y, 0, 1)
    sp.use_cyclic_u = True
    o = link(bpy.data.objects.new(name, cu), parent)
    return o

pin = empty('Pin', (.0, -.37, TOP + .02), robe)
pin.rotation_euler = (math.radians(13), 0, math.radians(-8))
p1 = flat_shape('PinBack', shield_pts(.15, .19), .006, .003, pin); assign(p1, GILT)
p2 = flat_shape('PinEnamel', shield_pts(.118, .158), .002, .001, pin); p2.location = (0, -.004, .007); assign(p2, ENAMEL)
pE = text_mesh('PinE', 'E', font='serif', size=.105, depth=.004, bevel=.0007)
pE.parent = pin; pE.location = (0, -.052, .011); assign(pE, GILT)
for o in (p1, p2):
    bpy.context.view_layer.objects.active = o
    for x in bpy.context.selected_objects: x.select_set(False)
    o.select_set(True); bpy.ops.object.convert(target='MESH'); o.select_set(False)

# ---- what the scarf lands on (it follows the robe): a block for the stack, and the sleeve and collar themselves
proxy_bm = bmesh.new(); bmesh.ops.create_cube(proxy_bm, size=1)
bmesh.ops.scale(proxy_bm, vec=(1.59, 1.12, TOP - .012), verts=proxy_bm.verts)      # reaches past the rolled lining at the front
bmesh.ops.translate(proxy_bm, vec=(0, -.035, (TOP - .012) / 2), verts=proxy_bm.verts)
pme = bpy.data.meshes.new('RobeProxy'); proxy_bm.to_mesh(pme); proxy_bm.free()
proxy = link(bpy.data.objects.new('RobeProxy', pme), robe)
modifier(proxy, 'BEVEL', width=.06, segments=4)
proxy.hide_render = True; proxy.display_type = 'WIRE'
for o in (proxy, SLEEVE, COLLAR, p1):
    o.modifiers.new('Collision', 'COLLISION')
    o.modifiers.move(len(o.modifiers) - 1, 0)       # collide with the simple single-walled shape, before thickening
    o.collision.thickness_outer = .008; o.collision.cloth_friction = 14

# the robe floats down from above and lands with a soft settle
robe.rotation_mode = 'XYZ'
key(robe, 1, loc=(.0, .12, 1.05), rot=(5, -4, -26))
key(robe, 22, loc=(0, .01, .10), rot=(1, -1, -10))
key(robe, 31, loc=(0, 0, 0), rot=(0, 0, -7))
key(robe, 35, loc=(0, 0, 0), rot=(0, 0, -7))
key(robe, 1, scale=1.0); key(robe, 31, scale=(1.01, 1.01, .955)); key(robe, 35, scale=1.0)
for o in L + [ROLL, PIPE, SLEEVE, COLLAR, p1, p2, pE]:
    appear(o, [(1, 0.0), (12, 1.0)])

# ================================================================ the ground (catches shadows only)

bpy.ops.mesh.primitive_plane_add(size=10, location=(0, 0, 0))
ground = bpy.context.object; ground.name = 'Ground'
ground.is_shadow_catcher = True
ground.modifiers.new('Collision', 'COLLISION'); ground.collision.thickness_outer = .005; ground.collision.cloth_friction = 20

# ================================================================ the hat

R_IN, H = .26, .98

def crown_radius(t):
    return R_IN * (1 - t) ** 1.12

def hat_mesh():
    seg = 80
    r_out = .58
    rings = []
    # brim, outer edge in to the crown, with a gentle wave
    for i in range(14):
        t = i / 13
        r = r_out + (R_IN - r_out) * t
        k = 1 - t
        ring = []
        for j in range(seg):
            a = 2 * math.pi * j / seg
            z = -.045 * k * k + .03 * k * k * math.sin(2 * a + .7) + .014 * k * math.sin(5 * a + 1.3) + .006 * k * math.sin(9 * a)
            ring.append((r * math.cos(a), r * math.sin(a), z))
        rings.append(ring)
    # the crown: slightly crumpled, two dents, and a soft bend near the tip
    dents = [(.36, math.radians(-60), .11, .07, .5), (.58, math.radians(150), .09, .06, .45)]
    N = 56
    for i in range(1, N):
        t = i / N
        r = crown_radius(t)
        b = max(0.0, (t - .5) / .5)
        cx, cy = -.26 * b * b, .10 * b * b
        z = H * t - .13 * b * b
        ring = []
        for j in range(seg):
            a = 2 * math.pi * j / seg
            rr = r * (1 + .03 * math.sin(3 * a + t * 7) * t + .015 * math.sin(7 * a - t * 4))
            for (tc, ac, depth, tw, aw) in dents:
                da = math.atan2(math.sin(a - ac), math.cos(a - ac))
                rr *= 1 - depth * math.exp(-((t - tc) / tw) ** 2) * math.exp(-(da / aw) ** 2)
            # a crumple ring where the tip starts to bend
            rr *= 1 - .05 * math.exp(-((t - .62) / .025) ** 2) * (.6 + .4 * math.sin(4 * a))
            ring.append((cx + rr * math.cos(a), cy + rr * math.sin(a), z))
        rings.append(ring)
    tip = (-.26, .10, H - .13 + .012)
    verts = [v for ring in rings for v in ring] + [tip]
    faces = []
    for i in range(len(rings) - 1):
        for j in range(seg):
            a, b = i * seg + j, i * seg + (j + 1) % seg
            faces.append((a, b, b + seg, a + seg))
    t_i = len(verts) - 1; last = (len(rings) - 1) * seg
    for j in range(seg):
        faces.append((last + j, last + (j + 1) % seg, t_i))
    o = mesh_from('Hat', verts, faces)
    bpy.context.view_layer.objects.active = o
    o.select_set(True); bpy.ops.object.mode_set(mode='EDIT'); bpy.ops.mesh.select_all(action='SELECT')
    bpy.ops.mesh.normals_make_consistent(inside=False); bpy.ops.object.mode_set(mode='OBJECT'); o.select_set(False)
    modifier(o, 'SOLIDIFY', thickness=.016, offset=-1, use_even_offset=True)
    modifier(o, 'SUBSURF', levels=1, render_levels=2)
    smooth(o, 80)
    return assign(o, FELT)

hat_root = empty('HatRoot')
hat = hat_mesh()
hat.parent = hat_root

def band():
    seg = 80; z0, z1 = .012, .11; rows = 7
    verts, faces = [], []
    for i in range(rows):
        z = z0 + (z1 - z0) * i / (rows - 1)
        r = crown_radius(z / H) * 1.05 + .011          # clear of the crown's crumples
        for j in range(seg):
            a = 2 * math.pi * j / seg
            verts.append((r * math.cos(a), r * math.sin(a), z))
    for i in range(rows - 1):
        for j in range(seg):
            a, b = i * seg + j, i * seg + (j + 1) % seg
            faces.append((a, a + seg, b + seg, b))
    o = mesh_from('Band', verts, faces)
    modifier(o, 'SOLIDIFY', thickness=.006, offset=1)
    modifier(o, 'SUBSURF', levels=1, render_levels=2)
    smooth(o, 80); assign(o, BAND); o.parent = hat_root
    return o

BANDO = band()

def buckle():
    w, h, bar, d = .115, .09, .016, .010
    bm = bmesh.new()
    for (cx, cz, sx, sz) in [(0, h / 2 - bar / 2, w, bar), (0, -h / 2 + bar / 2, w, bar),
                             (-w / 2 + bar / 2, 0, bar, h), (w / 2 - bar / 2, 0, bar, h), (0, 0, bar * .45, h * .92)]:
        r = bmesh.ops.create_cube(bm, size=1)
        bmesh.ops.scale(bm, vec=(sx, d if sx != bar * .45 else d * 1.4, sz), verts=r['verts'])
        bmesh.ops.translate(bm, vec=(cx, 0, cz), verts=r['verts'])
    bmesh.ops.remove_doubles(bm, verts=bm.verts, dist=.0005)
    me = bpy.data.meshes.new('Buckle'); bm.to_mesh(me); bm.free()
    o = link(bpy.data.objects.new('Buckle', me), hat_root)
    zc = .061; r = crown_radius(zc / H) * 1.05 + .011 + .009     # sits on the band
    slope = math.atan(R_IN * 1.12 / H)
    a = math.radians(-100)          # faces the camera once the hat has turned
    o.location = (r * math.cos(a), r * math.sin(a), zc)
    o.rotation_euler = (-slope, 0, a + math.pi / 2)
    modifier(o, 'BEVEL', width=.0035, segments=3)
    smooth(o, 30); assign(o, GILT)
    return o

BUCK = buckle()
for o in (hat, BANDO, BUCK):
    appear(o, [(60, 0.0), (68, 1.0)])
    # before it drops in, the hat is hidden (and far away)
    o.hide_render = True; o.keyframe_insert('hide_render', frame=1)
    o.hide_render = False; o.keyframe_insert('hide_render', frame=60)

HX, HY = -.34, .30
HZ = TOP + .03
hat_root.rotation_mode = 'XYZ'
key(hat_root, 59, loc=(HX, HY, HZ + 8), rot=(-6, 9, 40))
key(hat_root, 60, loc=(HX + .05, HY + .02, HZ + 1.05), rot=(-6, 9, 40))
key(hat_root, 74, loc=(HX + .01, HY, HZ + .16), rot=(-3, 4, 14))
key(hat_root, 79, loc=(HX, HY, HZ), rot=(4, -3, 6))
key(hat_root, 83, loc=(HX, HY, HZ + .045), rot=(-2, 2, 4))
key(hat_root, 88, loc=(HX, HY, HZ), rot=(1, -1, 3))
key(hat_root, 92, loc=(HX, HY, HZ), rot=(0, 0, 3))
key(hat_root, 105, loc=(HX, HY, HZ), rot=(0, 0, 3))
key(hat_root, 60, scale=1.0); key(hat_root, 79, scale=(1.02, 1.02, .95)); key(hat_root, 84, scale=1.0)

# ================================================================ the scarf (a cloth simulation)

def scarf_mesh(name, cols=14, rows=90):
    verts, faces, uvs = [], [], []
    for i in range(rows + 1):
        for j in range(cols + 1):
            verts.append(((j / cols - .5) * SW, (i / rows - .5) * SL, 0))
    for i in range(rows):
        for j in range(cols):
            a = i * (cols + 1) + j
            faces.append((a, a + 1, a + cols + 2, a + cols + 1))
            uvs.append([(j / cols, i / rows), ((j + 1) / cols, i / rows), ((j + 1) / cols, (i + 1) / rows), (j / cols, (i + 1) / rows)])
    me = bpy.data.meshes.new(name); me.from_pydata(verts, [], faces); me.update()
    uvl = me.uv_layers.new(name='UVMap')
    for poly, uv in zip(me.polygons, uvs):
        for li, (lu, lv) in zip(poly.loop_indices, uv):
            uvl.data[li].uv = (lu, lv)
    o = link(bpy.data.objects.new(name, me))
    # laid out above the robe, angled across it, with a loose S-shaped ripple so it lands in soft folds
    for vtx in o.data.vertices:
        x, y, _ = vtx.co
        vtx.co.z = .10 * math.sin(y * 2.6 + .4) + .05 * math.sin(y * 5.3) + .03 * x * math.sin(y * 3)
        vtx.co.x = x + .2 * math.sin(y * 1.7 + .3)
    o.location = (.30, -.22, TOP + .95)
    o.rotation_euler = (math.radians(3), math.radians(-4), math.radians(-25))
    return o

# the scarf is the cloth simulation itself, thickened and smoothed after it
sim = scarf = scarf_mesh('Scarf')
cl = sim.modifiers.new('Cloth', 'CLOTH')
st = cl.settings
st.quality = 12; st.mass = .14; st.air_damping = 2.2
st.tension_stiffness = 14; st.compression_stiffness = 14; st.shear_stiffness = 8; st.bending_stiffness = .4
st.tension_damping = 5; st.compression_damping = 5; st.bending_damping = .5
cs = cl.collision_settings
cs.distance_min = .012; cs.collision_quality = 3
cs.use_self_collision = False
cl.point_cache.frame_start = 25; cl.point_cache.frame_end = FRAMES[1]

modifier(scarf, 'SOLIDIFY', thickness=.016, offset=0, use_even_offset=False, use_quality_normals=True)   # 'even' thickness spikes where the cloth folds sharply
modifier(scarf, 'SUBSURF', levels=2, render_levels=2)   # the same in both, so the tassels' binding holds when rendering
smooth(scarf, 80); assign(scarf, KNIT)
appear(scarf, [(1, 0.0), (25, 0.0), (36, 1.0)])

def end_droop_signs():
    """For each end of the scarf, which way (in the scarf's own space) is down once it has settled."""
    for md in sim.modifiers[1:]: md.show_viewport = False     # just the cloth, so the vertex order is the original
    scene.frame_set(FRAMES[1])
    deps = bpy.context.evaluated_depsgraph_get()
    ev = sim.evaluated_get(deps); me = ev.to_mesh()
    cols = 14
    out = {}
    for end, row in ((-1, 0), (1, 90)):
        i0 = row * (cols + 1)
        a, b = me.vertices[i0].co, me.vertices[i0 + cols].co
        c = me.vertices[i0 + (cols + 1) * (-3 if row else 3)].co
        nrm = (sim.matrix_world.to_3x3() @ (b - a).cross(c - a)).normalized()
        out[end] = -1 if nrm.z * (1 if row == 0 else -1) > 0 else 1
    ev.to_mesh_clear()
    for md in sim.modifiers[1:]: md.show_viewport = True
    scene.frame_set(1)
    return out

def fringe_mesh(name, droop):
    """The fringe at both ends: plump strands of the scarf's own cream yarn, growing out of the knit (each starts
    inside the end of the scarf, so none floats free of it) and hanging down, in the scarf's rest space."""
    bm = bmesh.new()
    n, segs, length = 30, 7, .085
    rnd = random.Random(7)
    for end in (-1, 1):
        for k in range(n):
            x = ((k + .5 + rnd.uniform(-.3, .3)) / n - .5) * SW * .95
            ln = length * rnd.uniform(.8, 1.15)
            curl = rnd.uniform(-.012, .012)
            sag = rnd.uniform(.03, .055)
            ring = 5
            prev = None
            for s in range(segs + 1):
                t = s / segs
                cy = end * (SL / 2 - .022 + (ln + .022) * t)
                cz = droop[end] * sag * t ** 1.6
                cx = x + curl * t * t
                rad = .0046 * (1 - .4 * t)
                cur = [bm.verts.new((cx + rad * math.cos(2 * math.pi * q / ring), cy, cz + rad * math.sin(2 * math.pi * q / ring))) for q in range(ring)]
                if prev:
                    for q in range(ring):
                        f = bm.faces.new((prev[q], prev[(q + 1) % ring], cur[(q + 1) % ring], cur[q]) if end > 0 else
                                         (cur[q], cur[(q + 1) % ring], prev[(q + 1) % ring], prev[q]))
                prev = cur
    me = bpy.data.meshes.new(name); bm.to_mesh(me); bm.free()
    o = link(bpy.data.objects.new(name, me))
    o.data.materials.append(YARN_CREAM)
    return o

def bind(objs):
    scene.frame_set(1)
    for o in objs:
        for x in bpy.context.selected_objects: x.select_set(False)
        bpy.context.view_layer.objects.active = o; o.select_set(True)
        with bpy.context.temp_override(active_object=o, object=o):
            bpy.ops.object.surfacedeform_bind(modifier='Follow')
        o.select_set(False)
        print('BOUND', o.name, o.modifiers['Follow'].is_bound)

# ================================================================ camera and light

cam = camera((.05, -3.62, 2.42), (.06, .02, .50), lens=46)
cam.data.dof.use_dof = True; cam.data.dof.aperture_fstop = 6.3
studio(center=(0, 0, .45), scale=1.25, key=.85, rim=2.4, fill=.45)
# a soft top light so the black folds keep their shape
area_light('Top', (.6, -.6, 3.4), (0, 0, .3), 45, (1.0, .9, .78), size=2.5)

FRAME_ON = ['Fold1', 'Fold2', 'Fold3', 'Sleeve', 'Collar', 'Hat', 'Scarf', 'Fringe']

def frame_saved(path, width=.70, frame=FRAMES[1]):
    """Reopen the saved scene and zoom and shift the camera so the finished arrangement fills `width` of
    the picture, centred. (Done on the reopened file, where every object is evaluated at that frame.)"""
    from bpy_extras.object_utils import world_to_camera_view
    bpy.ops.wm.open_mainfile(filepath=path)
    sc = bpy.context.scene; cam = sc.camera
    sc.frame_set(frame)
    deps = bpy.context.evaluated_depsgraph_get()
    xs, ys = [], []
    for name in FRAME_ON:
        o = bpy.data.objects[name]
        ev = o.evaluated_get(deps); me = ev.to_mesh()
        for v in (list(me.vertices)[::3] if len(me.vertices) > 3000 else me.vertices):
            p = world_to_camera_view(sc, cam, o.matrix_world @ v.co)
            xs.append(p.x); ys.append(p.y)
        ev.to_mesh_clear()
    w, h = max(xs) - min(xs), max(ys) - min(ys)
    z = min(width / w, .80 / h)
    cx, cy = (max(xs) + min(xs)) / 2, (max(ys) + min(ys)) / 2
    cam.data.lens *= z
    cam.data.shift_x = (cx - .5) * z
    cam.data.shift_y = (cy - .5) * z
    sc.frame_set(1)
    bpy.ops.wm.save_as_mainfile(filepath=path, compress=True)
    print('FRAMED', round(w, 3), round(h, 3), 'zoom', round(z, 3), 'lens', round(cam.data.lens, 1), 'shift', round(cam.data.shift_x, 3), round(cam.data.shift_y, 3))

focus = empty('Focus', (0, -.05, .35)); cam.data.dof.focus_object = focus

# ================================================================ bake the scarf, add the tassels, frame, then save or preview

def bake():
    scene.frame_set(FRAMES[0])
    with bpy.context.temp_override(scene=scene, active_object=sim, object=sim):
        bpy.ops.ptcache.bake_all(bake=True)
    print('BAKED', cl.point_cache.is_baked)

simulate = not A.get('nosim') and (A.get('save') or A.get('preview'))
if simulate:
    bake()
    droop = end_droop_signs()
else:
    droop = {-1: -1, 1: -1}
fringe = fringe_mesh('Fringe', droop)
fringe.location, fringe.rotation_euler = sim.location.copy(), sim.rotation_euler.copy()
sdf = fringe.modifiers.new('Follow', 'SURFACE_DEFORM'); sdf.target = sim; sdf.falloff = 4
modifier(fringe, 'SUBSURF', levels=0, render_levels=1)
smooth(fringe, 80)
appear(fringe, [(1, 0.0), (25, 0.0), (36, 1.0)])
bind([fringe])
if not simulate:
    scarf.hide_render = fringe.hide_render = True

finish('uniform', FRAMES, SIZE, preview_frame=FRAMES[1])
if A.get('save'):
    frame_saved(A['save'] if isinstance(A['save'], str) else os.path.join(HERE, 'out', 'uniform.blend'))
