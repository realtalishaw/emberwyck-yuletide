"""Inside Alderwick's Wands, seen by a customer standing at the counter: the background of the wand fitting.

Floor-to-ceiling shelves crammed with thousands of narrow wand boxes, a rolling ladder on a brass rail,
a narrow gallery above with a turned railing, hanging oil lamps, candles, a little haze, and a heavy
old counter in front with an empty space in the middle (where the game sets each wand's box down).
Yuletide: a pine garland with tiny lights along the counter, a wreath on a shelf end.

One camera, three lights (the game cross-fades between them):
    normal  warm and cosy
    dim     the lamps all but out and cold moonlight from the window (a wand that does not suit you)
    blaze   every flame roaring gold and a glow from the counter (the wand that chooses you)

    blender -b --factory-startup -P blender/shopfloor.py -- --state dim --save blender/out/shopfloor-dim.blend
    blender -b --factory-startup -P blender/shopfloor.py -- --preview /tmp/s.png --pct 50 --samples 64

1920 x 1080, opaque, a still (frame 1). --save also writes media/shopfloor.json: where the empty middle of
the counter top is on screen (0..1 from the top left).
"""
import sys, os, random, json
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from lib import *

STATE = args().get('state', 'normal')
R = random.Random(7)
S = reset()
S.render.film_transparent = False
S.cycles.samples = 256
S.cycles.volume_step_rate = 4.0
S.cycles.volume_max_steps = 256
S.render.use_motion_blur = False
S.world.node_tree.nodes['Background'].inputs[0].default_value = (.004, .005, .01, 1)
S.world.node_tree.nodes['Background'].inputs[1].default_value = .3

W = 2.05            # the shelf wall behind the counter (y)
SHELF_D = .42       # how deep the shelves are
TOP = .98           # counter top height
GAL = 2.48          # gallery floor

# ---------- node helpers ----------
def nd(m, kind, **inputs):
    n = m.node_tree.nodes.new(kind)
    for k, v in inputs.items():
        if k.startswith('_'): setattr(n, k[1:], v)
        else: n.inputs[k].default_value = v
    return n

def ln(m, a, b): m.node_tree.links.new(a, b)
def bsdf(m): return m.node_tree.nodes['Principled BSDF']

def map_range(m, v, f0, f1, t0, t1):
    n = nd(m, 'ShaderNodeMapRange')
    ln(m, v, n.inputs['Value'])
    n.inputs['From Min'].default_value = f0; n.inputs['From Max'].default_value = f1
    n.inputs['To Min'].default_value = t0; n.inputs['To Max'].default_value = t1
    return n.outputs['Result']

def mix_rgb(m, fac, a, b, blend='MIX'):
    n = nd(m, 'ShaderNodeMix'); n.data_type = 'RGBA'; n.blend_type = blend
    ins = [s for s in n.inputs if s.type in ('RGBA', 'VALUE') and s.enabled]
    fa = [s for s in n.inputs if s.name == 'Factor' and s.type == 'VALUE'][0]
    A = [s for s in n.inputs if s.name == 'A' and s.type == 'RGBA'][0]
    B = [s for s in n.inputs if s.name == 'B' and s.type == 'RGBA'][0]
    if isinstance(fac, (int, float)): fa.default_value = fac
    else: ln(m, fac, fa)
    for sock, v in ((A, a), (B, b)):
        if isinstance(v, tuple): sock.default_value = (*v, 1) if len(v) == 3 else v
        else: ln(m, v, sock)
    return [s for s in n.outputs if s.type == 'RGBA'][0]

# ---------- materials ----------
def wood(name, base=(.16, .075, .035), dark=(.045, .02, .01), scale=3.0, rough=.42, coat=.25, axis='X'):
    """Old stained wood: long grain streaks, darker in the pores, a waxy coat that has worn in places."""
    m = mat(name, base, rough, coat=coat, coat_roughness=.25)
    p = bsdf(m)
    tc = nd(m, 'ShaderNodeTexCoord')
    mp = nd(m, 'ShaderNodeMapping')
    mp.inputs['Scale'].default_value = (1, 18, 18) if axis == 'X' else ((18, 1, 18) if axis == 'Y' else (18, 18, 1))
    ln(m, tc.outputs['Object'], mp.inputs['Vector'])
    nz = nd(m, 'ShaderNodeTexNoise', Scale=scale, Detail=10.0, Roughness=.62)
    ln(m, mp.outputs['Vector'], nz.inputs['Vector'])
    wv = nd(m, 'ShaderNodeTexWave', Scale=scale * .6, Distortion=6.0, Detail=4.0)
    wv.wave_type = 'BANDS'; wv.bands_direction = 'X' if axis == 'X' else ('Y' if axis == 'Y' else 'Z')
    ln(m, tc.outputs['Object'], wv.inputs['Vector'])
    fac = map_range(m, nz.outputs['Fac'], .35, .7, 0, 1)
    col = mix_rgb(m, fac, dark, base)
    col = mix_rgb(m, map_range(m, wv.outputs['Fac'], .2, .9, 0, .35), col, dark, 'MULTIPLY')
    ln(m, col, p.inputs['Base Color'])
    ln(m, map_range(m, nz.outputs['Fac'], .3, .7, rough + .15, rough - .1), p.inputs['Roughness'])
    bump = nd(m, 'ShaderNodeBump', Strength=.12, Distance=.002)
    ln(m, wv.outputs['Fac'], bump.inputs['Height']); ln(m, bump.outputs['Normal'], p.inputs['Normal'])
    return m

def brass(name='Brass', dull=False):
    m = mat(name, (.8, .53, .22), .3, 1.0)
    p = bsdf(m)
    tc = nd(m, 'ShaderNodeTexCoord')
    nz = nd(m, 'ShaderNodeTexNoise', Scale=30.0, Detail=6.0); ln(m, tc.outputs['Object'], nz.inputs['Vector'])
    ln(m, map_range(m, nz.outputs['Fac'], .3, .7, .2 if not dull else .35, .5), p.inputs['Roughness'])
    ln(m, mix_rgb(m, map_range(m, nz.outputs['Fac'], .55, .78, 0, .7), (.85, .58, .26), (.28, .19, .08)), p.inputs['Base Color'])
    return m

def boxes_mat():
    """The wand boxes: each box's colour comes from the mesh (face attribute 'col'), faded and grimy."""
    m = mat('Wand boxes', (.5, .5, .5), .72, sheen=.25, sheen_roughness=.5)
    p = bsdf(m)
    at = nd(m, 'ShaderNodeAttribute'); at.attribute_name = 'col'; at.attribute_type = 'GEOMETRY'
    tc = nd(m, 'ShaderNodeTexCoord')
    nz = nd(m, 'ShaderNodeTexNoise', Scale=60.0, Detail=8.0)
    ln(m, tc.outputs['Object'], nz.inputs['Vector'])
    grime = map_range(m, nz.outputs['Fac'], .4, .75, 1.0, .62)
    mul = nd(m, 'ShaderNodeVectorMath'); mul.operation = 'SCALE'
    ln(m, at.outputs['Color'], mul.inputs[0]); ln(m, grime, mul.inputs['Scale'])
    ln(m, mul.outputs['Vector'], p.inputs['Base Color'])
    bump = nd(m, 'ShaderNodeBump', Strength=.1, Distance=.001); ln(m, nz.outputs['Fac'], bump.inputs['Height'])
    ln(m, bump.outputs['Normal'], p.inputs['Normal'])
    return m

def label_mat():
    """Paper labels: cream, foxed, with a few lines of faded 'handwriting' (noise streaks)."""
    m = mat('Labels', (.78, .68, .5), .8)
    p = bsdf(m)
    tc = nd(m, 'ShaderNodeTexCoord')
    nz = nd(m, 'ShaderNodeTexNoise', Scale=140.0, Detail=4.0)
    ln(m, tc.outputs['Object'], nz.inputs['Vector'])
    wv = nd(m, 'ShaderNodeTexWave', Scale=260.0, Distortion=14.0, Detail=3.0); wv.bands_direction = 'Z'
    ln(m, tc.outputs['Object'], wv.inputs['Vector'])
    ink = map_range(m, wv.outputs['Fac'], .82, .95, 0, .55)
    col = mix_rgb(m, map_range(m, nz.outputs['Fac'], .5, .8, 0, .5), (.5, .42, .29), (.3, .22, .12))
    col = mix_rgb(m, ink, col, (.12, .07, .05))
    ln(m, col, p.inputs['Base Color'])
    return m

def glow_mat(name, color, strength):
    m = bpy.data.materials.new(name); m.use_nodes = True
    nt = m.node_tree; nt.nodes.clear()
    out = nt.nodes.new('ShaderNodeOutputMaterial'); em = nt.nodes.new('ShaderNodeEmission')
    em.inputs['Color'].default_value = (*color, 1); em.inputs['Strength'].default_value = strength
    nt.links.new(em.outputs[0], out.inputs[0])
    return m

def lamp_glass(name, color, strength):
    """Frosted glass shade lit from inside: glows, lets light through, casts no shadow of its own."""
    m = bpy.data.materials.new(name); m.use_nodes = True
    nt = m.node_tree; nt.nodes.clear()
    out = nt.nodes.new('ShaderNodeOutputMaterial')
    em = nt.nodes.new('ShaderNodeEmission'); em.inputs['Color'].default_value = (*color, 1); em.inputs['Strength'].default_value = strength
    lw = nt.nodes.new('ShaderNodeLayerWeight'); lw.inputs['Blend'].default_value = .35
    mr = nt.nodes.new('ShaderNodeMapRange'); mr.inputs['To Min'].default_value = .25; mr.inputs['To Max'].default_value = 1.0
    mu = nt.nodes.new('ShaderNodeMath'); mu.operation = 'MULTIPLY'; mu.inputs[1].default_value = strength
    nt.links.new(lw.outputs['Facing'], mr.inputs['Value']); nt.links.new(mr.outputs['Result'], mu.inputs[0]); nt.links.new(mu.outputs[0], em.inputs['Strength'])
    em['base'] = strength
    nt.links.new(em.outputs[0], out.inputs[0])
    return m

M = {}
M['wood'] = wood('Shelf wood', (.11, .052, .026), (.03, .014, .008))
M['woodv'] = wood('Post wood', (.11, .052, .026), (.03, .014, .008), axis='Z')
M['counter'] = wood('Counter oak', (.2, .095, .042), (.05, .022, .01), scale=2.2, rough=.32, coat=.55)
M['counterv'] = wood('Counter oak (up)', (.2, .095, .042), (.05, .022, .01), scale=2.2, rough=.32, coat=.55, axis='Z')
M['brass'] = brass()
M['dbrass'] = brass('Old brass', dull=True)
M['boxes'] = boxes_mat()
M['label'] = label_mat()
M['label'].node_tree.nodes['Principled BSDF'].inputs['Roughness'].default_value = .9
M['wall'] = mat('Plaster', (.16, .1, .07), .9); noise_bump(M['wall'], 8, .25, 10, .01)
M['iron'] = mat('Iron', (.03, .03, .032), .45, .8)
M['pine'] = mat('Pine needles', (.02, .085, .035), .55, sheen=.3)
M['berry'] = mat('Berries', (.35, .008, .012), .2, coat=.8, coat_roughness=.05)
M['ribbon'] = mat('Velvet bow', (.22, .01, .02), .7, sheen=1.0, sheen_roughness=.3)
M['wax'] = mat('Candle wax', (.85, .76, .6), .45, subsurface=.4)
M['paper'] = mat('Ledger paper', (.75, .65, .48), .8)
M['leather'] = mat('Ledger leather', (.16, .04, .03), .5, coat=.2)
M['tape'] = mat('Tape', (.7, .58, .32), .7)
M['glass_window'] = mat('Window glass', (.8, .85, .9), .05, transmission=1.0, ior=1.45)

# lights: every one listed by its part, so the three states can each set them
LIGHTS = {'lamp': [], 'candle': [], 'garland': [], 'moon': [], 'fill': [], 'glow': []}
EMIT = {'lamp': [], 'flame': [], 'garland': [], 'window': []}

# ---------- geometry helpers ----------
def cube(name, x0, x1, y0, y1, z0, z1, m, bevel=.004, parent=None):
    v = [(x0, y0, z0), (x1, y0, z0), (x1, y1, z0), (x0, y1, z0), (x0, y0, z1), (x1, y0, z1), (x1, y1, z1), (x0, y1, z1)]
    f = [(0, 3, 2, 1), (4, 5, 6, 7), (0, 1, 5, 4), (1, 2, 6, 5), (2, 3, 7, 6), (3, 0, 4, 7)]
    o = mesh_from(name, v, f); o.data.materials.append(m)
    if bevel: modifier(o, 'BEVEL', width=bevel, segments=2, limit_method='ANGLE')
    if parent: o.parent = parent
    return o

def lathe(name, profile, m, loc=(0, 0, 0), n=24):
    """A turned shape: profile is [(radius, z)] from bottom to top, spun around the z axis."""
    verts, faces = [], []
    for r, z in profile:
        for i in range(n):
            a = 2 * math.pi * i / n
            verts.append((r * math.cos(a), r * math.sin(a), z))
    for j in range(len(profile) - 1):
        for i in range(n):
            a, b = j * n + i, j * n + (i + 1) % n
            faces.append((a, b, b + n, a + n))
    o = mesh_from(name, verts, faces); o.data.materials.append(m)
    o.location = loc
    smooth(o, 60)
    return o

def cyl(name, p0, p1, r, m, n=12):
    p0, p1 = Vector(p0), Vector(p1)
    d = p1 - p0
    o = lathe(name, [(r, 0), (r, d.length)], m, n=n)
    o.location = p0
    o.rotation_euler = d.to_track_quat('Z', 'Y').to_euler()
    return o

# ---------- the wand boxes ----------
PALETTE = [(.07, .11, .17), (.13, .17, .12), (.36, .31, .23), (.2, .035, .03), (.26, .16, .04), (.05, .06, .08),
           (.24, .22, .19), (.11, .05, .06), (.3, .24, .16), (.08, .12, .1), (.04, .035, .03), (.16, .1, .06)]

class BoxMesh:
    """Thousands of wand boxes in one mesh (fast to build and render), each box its own faded colour."""
    def __init__(self): self.v, self.f, self.col, self.mi = [], [], [], []
    def box(self, cx, cz, w, h, y_front, depth, color, rot=0.0, label=True):
        # a box lying with its end toward the room; rot tips it in the x-z plane
        c, s = math.cos(rot), math.sin(rot)
        def P(x, y, z): return (cx + x * c - z * s, y, cz + x * s + z * c)
        x0, x1, z0, z1 = -w / 2, w / 2, -h / 2, h / 2
        y0, y1 = y_front, y_front + depth
        b = len(self.v)
        self.v += [P(x0, y0, z0), P(x1, y0, z0), P(x1, y1, z0), P(x0, y1, z0), P(x0, y0, z1), P(x1, y0, z1), P(x1, y1, z1), P(x0, y1, z1)]
        for fa in [(0, 3, 2, 1), (4, 5, 6, 7), (0, 1, 5, 4), (1, 2, 6, 5), (2, 3, 7, 6), (3, 0, 4, 7)]:
            self.f.append(tuple(b + i for i in fa)); self.col.append(color); self.mi.append(0)
        # the lid's lip: a thin band a little darker round the end, makes each box read as a box
        if label and R.random() < .82:
            lw, lh = w * R.uniform(.55, .8), h * R.uniform(.3, .5)
            ox, oz = R.uniform(-.06, .06) * w, R.uniform(-.1, .12) * h
            b = len(self.v); yy = y0 - .0008
            self.v += [P(ox - lw / 2, yy, oz - lh / 2), P(ox + lw / 2, yy, oz - lh / 2), P(ox + lw / 2, yy, oz + lh / 2), P(ox - lw / 2, yy, oz + lh / 2)]
            self.f.append((b, b + 1, b + 2, b + 3)); self.col.append((1, 1, 1)); self.mi.append(1)
    def build(self, name):
        o = mesh_from(name, self.v, self.f)
        o.data.materials.append(M['boxes']); o.data.materials.append(M['label'])
        modifier(o, 'BEVEL', width=.0018, segments=1, limit_method='ANGLE')
        at = o.data.attributes.new('col', 'FLOAT_COLOR', 'FACE')
        for i, cc in enumerate(self.col): at.data[i].color = (*cc, 1)
        for i, poly in enumerate(o.data.polygons): poly.material_index = self.mi[i]
        return o

def fill_cubby(bm, x0, x1, z0, z1, y_back, facing=1):
    """Fill one shelf cubby (x0..x1 wide, z0..z1 tall) with rows of box ends, a few gaps, a few crooked."""
    z = z0 + .002
    while True:
        h = R.choice([.044, .048, .05, .052, .056, .06])
        if z + h > z1 - .004: break
        x = x0 + .004
        row_shift = R.uniform(-.004, .004)
        while True:
            w = R.choice([.056, .06, .064, .068, .072, .078])
            if x + w > x1 - .004: break
            r = R.random()
            if r < .035: x += w + .004; continue                    # a box missing
            col = PALETTE[R.randrange(len(PALETTE))]
            k = R.uniform(.7, 1.12); col = tuple(min(1, c * k) for c in col)
            out = R.uniform(0, .025) if R.random() < .7 else R.uniform(.03, .12)   # some jut out
            depth = .3
            bm.box(x + w / 2 + row_shift, z + h / 2, w - .002, h - .002, y_back - depth - out, depth, col,
                   rot=R.uniform(-.06, .06) if R.random() < .05 else 0)
            x += w + .003
        z += h + .002
    # now and then a box lies across the top of a stack
    if R.random() < .25:
        w = .05; L = (x1 - x0) * R.uniform(.35, .6)
        bm.box(R.uniform(x0 + L / 2, x1 - L / 2), z1 - .03, L, .045, y_back - .34, .07, PALETTE[R.randrange(len(PALETTE))], rot=R.uniform(-.05, .05), label=False)

def shelf_wall(name, xs, z_levels, y_back, depth=SHELF_D, bm=None):
    """Shelving against a wall: posts at xs, boards at z_levels, boxes in each cubby."""
    parts = []
    for i, x in enumerate(xs):
        parts.append(cube(f'{name} post {i}', x - .03, x + .03, y_back - depth - .01, y_back, z_levels[0] - .02, z_levels[-1] + .04, M['woodv'], .006))
    for j, z in enumerate(z_levels):
        parts.append(cube(f'{name} board {j}', xs[0] - .03, xs[-1] + .03, y_back - depth, y_back, z - .025, z, M['wood'], .004))
        # a small moulded lip on the board front
        parts.append(cube(f'{name} lip {j}', xs[0] - .03, xs[-1] + .03, y_back - depth - .012, y_back - depth + .004, z - .03, z + .006, M['wood'], .003))
    parts.append(cube(f'{name} back', xs[0] - .03, xs[-1] + .03, y_back, y_back + .02, z_levels[0], z_levels[-1], M['wood'], 0))
    for i in range(len(xs) - 1):
        for j in range(len(z_levels) - 1):
            fill_cubby(bm, xs[i] + .03, xs[i + 1] - .03, z_levels[j], z_levels[j + 1] - .025, y_back - .01)
    return parts

# ---------- the room ----------
def build_room():
    bm = BoxMesh()
    xs = [-3.6 + .9 * i for i in range(9)]
    lower = [0.0] + [.18 + .3 * i for i in range(8)]           # floor to just under the gallery
    upper = [GAL + .12 + .3 * i for i in range(9)]
    shelf_wall('Lower shelves', xs, lower, W, bm=bm)
    shelf_wall('Upper shelves', xs, upper, W + .25, bm=bm)
    # side walls of shelves, running toward the counter (right) and a window wall (left)
    bmR = BoxMesh()
    side = shelf_wall('Right shelves', [-.2 + .9 * i for i in range(4)], [0.0] + [.18 + .3 * i for i in range(14)], 0.0, bm=bmR)
    for o in side:
        o.parent = None
    root = empty('Right wall', (3.75, W - SHELF_D - .05, 0)); root.rotation_euler = (0, 0, math.radians(-90))
    for o in side: o.parent = root
    rb = bmR.build('Right wand boxes'); rb.parent = root
    bm.build('Wand boxes')

    # walls, floor, ceiling beams
    cube('Back wall', -6, 6, W + .4, W + .5, 0, 7, M['wall'], 0)
    # the left wall, with an opening for the window (y -.6..0.9, z 1.4..3.6)
    cube('Left wall a', -3.85, -3.75, -2, -.6, 0, 7, M['wall'], 0)
    cube('Left wall b', -3.85, -3.75, .9, W + .4, 0, 7, M['wall'], 0)
    cube('Left wall c', -3.85, -3.75, -.6, .9, 0, 1.4, M['wall'], 0)
    cube('Left wall d', -3.85, -3.75, -.6, .9, 3.6, 7, M['wall'], 0)
    cube('Floor', -6, 6, -3, W + .5, -.05, 0, M['wood'], 0)
    cube('Ceiling', -6, 6, -3, W + .5, 5.7, 5.8, M['wood'], 0)
    for i, y in enumerate([-1.6, -.2, 1.2]):
        cube(f'Beam {i}', -6, 6, y - .12, y + .12, 5.4, 5.7, M['wood'], .01)

    # the gallery: a narrow walkway over the lower shelves, on brackets, with a turned railing
    gy0, gy1 = W - 1.0, W - SHELF_D + .02
    cube('Gallery floor', -3.7, 3.7, gy0, gy1 + .25, GAL - .1, GAL, M['wood'], .006)
    cube('Gallery fascia', -3.7, 3.7, gy0 - .03, gy0 + .02, GAL - .2, GAL + .02, M['wood'], .006)
    for i, x in enumerate(xs[::2]):
        cube(f'Gallery bracket {i}', x - .05, x + .05, gy0 + .05, gy1, GAL - .5, GAL - .1, M['woodv'], .01)
    cube('Rail top', -3.7, 3.7, gy0 - .02, gy0 + .07, GAL + .86, GAL + .92, M['wood'], .012)
    cube('Rail bottom', -3.7, 3.7, gy0 - .0, gy0 + .05, GAL + .06, GAL + .1, M['wood'], .008)
    baluster = [(.022, 0), (.028, .02), (.018, .07), (.016, .2), (.03, .34), (.034, .4), (.03, .46), (.014, .58), (.016, .7), (.026, .74), (.026, .78)]
    for i in range(int(7.4 / .14)):
        x = -3.68 + .14 * i
        lathe(f'Baluster {i}', baluster, M['woodv'], (x, gy0 + .025, GAL + .1), n=10)

    # the brass ladder rail under the gallery and a rolling library ladder on it
    rail_z = GAL - .62
    cyl('Ladder rail', (-3.6, W - SHELF_D - .14, rail_z), (3.6, W - SHELF_D - .14, rail_z), .016, M['brass'], n=14)
    for x in xs[1::2]:
        cyl(f'Rail bracket {x:.1f}', (x, W - SHELF_D - .14, rail_z), (x, W - SHELF_D, rail_z), .01, M['brass'], n=10)
    lx = 1.55
    top, foot = Vector((0, W - SHELF_D - .16, rail_z)), Vector((0, W - SHELF_D - .95, 0))
    for side_x in (-.24, .24):
        cyl(f'Ladder stile {side_x}', foot + Vector((lx + side_x, 0, 0)), top + Vector((lx + side_x, 0, .05)), .022, M['wood'], n=8)
        cyl(f'Ladder hook {side_x}', top + Vector((lx + side_x, 0, .05)), top + Vector((lx + side_x, .03, .1)), .012, M['brass'], n=8)
        lathe(f'Ladder wheel {side_x}', [(0, -.012), (.03, -.012), (.03, .012), (0, .012)], M['brass'], (lx + side_x, foot.y, .03), n=16).rotation_euler = (0, math.radians(90), 0)
    for k in range(1, 8):
        t = k / 8; p = foot.lerp(top, t)
        cyl(f'Rung {k}', p + Vector((lx - .24, 0, 0)), p + Vector((lx + .24, 0, 0)), .016, M['wood'], n=8)

    # the window on the left wall: tall, small leaded panes, snow and night behind it
    wx = -3.74
    for nm, a0, a1, b0, b1 in (('l', -.66, -.6, 1.34, 3.66), ('r', .9, .96, 1.34, 3.66), ('b', -.66, .96, 1.34, 1.42), ('t', -.66, .96, 3.58, 3.66)):
        cube(f'Window frame {nm}', wx - .02, wx + .06, a0, a1, b0, b1, M['wood'], .01)
    win_bg = mesh_from('Night outside', [(wx - .4, -1.5, .5), (wx - .4, 1.8, .5), (wx - .4, 1.8, 4.5), (wx - .4, -1.5, 4.5)], [(0, 1, 2, 3)])
    win_bg.data.materials.append(glow_mat('Night sky', (.25, .38, .8), .35)); EMIT['window'].append(win_bg.data.materials[0])
    win_bg.visible_shadow = False
    for i in range(7):
        y = -.55 + i * .233
        cube(f'Window mullion v{i}', wx, wx + .02, y - .008, y + .008, 1.45, 3.55, M['iron'], 0)
    for j in range(12):
        z = 1.45 + j * .19
        cube(f'Window mullion h{j}', wx, wx + .02, -.55, .85, z - .007, z + .007, M['iron'], 0)
    # moonlight through it
    mo = area_light('Moonlight', (wx - 1.4, .2, 4.2), (0, 1.2, .9), 260, (.55, .68, 1.0), size=1.2)
    mo.data.shape = 'RECTANGLE'; mo.data.size = 1.2; mo.data.size_y = 2.0
    LIGHTS['moon'].append(mo)

def lamp(name, loc, drop=.7):
    """A hanging brass oil lamp: chain, a brass font, a frosted glass globe lit by the flame inside."""
    x, y, z = loc
    for k in range(int(drop / .05)):
        lathe(f'{name} link {k}', [(.006, 0), (.009, .015), (.009, .035), (.006, .05)], M['dbrass'], (x, y, z + drop - (k + 1) * .05), n=6)
    lathe(f'{name} font', [(.0, -.06), (.03, -.06), (.06, -.03), (.065, 0), (.05, .02), (.02, .03)], M['brass'], (x, y, z - .12), n=24)
    cyl(f'{name} gallery', (x, y, z - .09), (x, y, z - .085), .045, M['brass'], n=24)
    g = lathe(f'{name} globe', [(.02, 0), (.055, .03), (.075, .09), (.07, .15), (.045, .19), (.03, .2)], lamp_glass(f'{name} glass', (1, .36, .08), 2.0), (x, y, z - .09), n=28)
    g.visible_shadow = False
    EMIT['lamp'].append(g.data.materials[0])
    cyl(f'{name} smoke bell', (x, y, z + .14), (x, y, z + .16), .05, M['brass'], n=20)
    cyl(f'{name} hanger', (x, y, z + .16), (x, y, z + drop), .004, M['dbrass'], n=6)
    l = bpy.data.lights.new(f'{name} flame', 'POINT'); l.energy = 75; l.color = (1, .62, .3); l.shadow_soft_size = .05
    lo = bpy.data.objects.new(f'{name} flame', l); link(lo); lo.location = (x, y, z)
    LIGHTS['lamp'].append(lo)

def candle(name, loc, h=.16, holder=True):
    x, y, z = loc
    if holder:
        lathe(f'{name} holder', [(0, 0), (.05, 0), (.055, .008), (.02, .02), (.015, .06), (.03, .07), (.022, .08)], M['brass'], (x, y, z), n=20)
        z += .08
    w = lathe(f'{name} wax', [(0, 0), (.014, 0), (.014, h), (.012, h + .006), (0, h + .002)], M['wax'], (x, y, z), n=14)
    cyl(f'{name} wick', (x, y, z + h), (x, y, z + h + .012), .0012, M['iron'], n=5)
    f = lathe(f'{name} flame', [(0, 0), (.006, .006), (.0065, .014), (.003, .026), (0, .034)], glow_mat(f'{name} fire', (1, .55, .18), 30), (x, y, z + h + .01), n=10)
    f.visible_shadow = False
    EMIT['flame'].append(f.data.materials[0])
    l = bpy.data.lights.new(f'{name} light', 'POINT'); l.energy = 9; l.color = (1, .58, .26); l.shadow_soft_size = .01
    lo = bpy.data.objects.new(f'{name} light', l); link(lo); lo.location = (x, y, z + h + .03)
    LIGHTS['candle'].append(lo)

def sprig(name):
    """One pine sprig (a twig with needles), shared by every copy along the garland and wreath."""
    verts, faces = [], []
    def needle(p, d, L=.045, r=.0016):
        d = Vector(d).normalized(); side = d.orthogonal().normalized() * r; up = d.cross(side).normalized() * r
        b = len(verts)
        verts.extend([tuple(p + side), tuple(p + up), tuple(p - side), tuple(p - up), tuple(p + d * L)])
        faces.extend([(b, b + 1, b + 4), (b + 1, b + 2, b + 4), (b + 2, b + 3, b + 4), (b + 3, b, b + 4)])
    for i in range(36):
        t = i / 36; p = Vector((t * .16, 0, 0))
        a = R.uniform(0, 2 * math.pi)
        needle(p, (.5, math.cos(a), math.sin(a)), L=.04 + .02 * (1 - abs(t - .5) * 2))
    o = mesh_from(name, verts, faces); o.data.materials.append(M['pine'])
    return o

def garland(name, p0, p1, sag, swags, base_sprig):
    """Swags of pine along the counter's front edge, with tiny warm lights and a few red berries."""
    pts = []
    for s in range(swags):
        a, b = p0.lerp(p1, s / swags), p0.lerp(p1, (s + 1) / swags)
        for k in range(40):
            t = k / 40
            p = a.lerp(b, t); p.z -= sag * 4 * t * (1 - t)
            pts.append(p)
    pts.append(p1)
    bulb = glow_mat('Fairy light', (1, .7, .35), 22); EMIT['garland'].append(bulb)
    for i, p in enumerate(pts[:-1]):
        d = (pts[i + 1] - p)
        for k in range(3):
            o = bpy.data.objects.new(f'{name} sprig {i}.{k}', base_sprig.data); link(o)
            o.location = p + Vector((R.uniform(-.02, .02), R.uniform(-.03, .01), R.uniform(-.02, .02)))
            o.rotation_euler = (R.uniform(0, 6.3), R.uniform(-.5, .5), math.atan2(d.y, d.x) + R.uniform(-1.2, 1.2) + (math.pi if k == 1 else 0))
            o.scale = (R.uniform(.8, 1.2),) * 3
        if i % 5 == 2:
            b = lathe(f'{name} bulb {i}', [(0, 0), (.006, .003), (.007, .009), (.004, .015), (0, .016)], bulb, tuple(p + Vector((0, -.04, -.01))), n=8)
            b.visible_shadow = False
        if i % 9 == 4:
            for k in range(3):
                lathe(f'{name} berry {i}.{k}', [(0, 0), (.007, .004), (.008, .008), (.006, .013), (0, .015)], M['berry'], tuple(p + Vector((R.uniform(-.02, .02), -.045, R.uniform(-.015, .01)))), n=8)
    # a few small lights to carry the bulbs' glow onto the wood
    for i in range(0, len(pts) - 1, 20):
        l = bpy.data.lights.new(f'{name} glow {i}', 'POINT'); l.energy = 1.2; l.color = (1, .66, .32); l.shadow_soft_size = .05
        lo = bpy.data.objects.new(f'{name} glow {i}', l); link(lo); lo.location = pts[i] + Vector((0, -.08, 0))
        LIGHTS['garland'].append(lo)

def wreath(name, loc, base_sprig, r=.16):
    root = empty(name, loc); root.rotation_euler = (math.radians(90), 0, 0)
    for i in range(70):
        a = 2 * math.pi * i / 70
        o = bpy.data.objects.new(f'{name} sprig {i}', base_sprig.data); link(o, root)
        o.location = (r * math.cos(a), r * math.sin(a), R.uniform(-.02, .02))
        o.rotation_euler = (R.uniform(-.5, .5), R.uniform(-.4, .4), a + math.pi / 2 + R.uniform(-.5, .5))
    for i in range(14):
        a = R.uniform(0, 6.3)
        lathe(f'{name} berry {i}', [(0, 0), (.008, .004), (.009, .009), (.007, .014), (0, .016)], M['berry'], (0, 0, 0), n=8)
        b = bpy.data.objects[f'{name} berry {i}']; b.parent = root; b.location = (r * 1.05 * math.cos(a), r * 1.05 * math.sin(a), .03)
    bow = cube(f'{name} bow knot', -.03, .03, -.02, .02, -.02, .02, M['ribbon'], .012, root); bow.location = (0, -r - .01, .04)
    for s in (-1, 1):
        lp = cube(f'{name} bow loop {s}', -.05, .05, -.01, .01, -.03, .03, M['ribbon'], .02, root); lp.location = (s * .06, -r, .04); lp.rotation_euler = (0, 0, s * .4)
        tl = cube(f'{name} bow tail {s}', -.012, .012, -.005, .005, -.09, 0, M['ribbon'], .004, root); tl.location = (s * .025, -r - .03, .03); tl.rotation_euler = (0, s * .3, 0)

# ---------- the counter ----------
def build_counter():
    x0, x1 = -2.45, 2.45
    # body with raised panels on the front
    cube('Counter body', x0 + .06, x1 - .06, .04, .86, 0, TOP - .07, M['counterv'], .01)
    cube('Counter plinth', x0 + .02, x1 - .02, .0, .88, 0, .1, M['counter'], .01)
    cube('Counter top', x0, x1, -.04, .9, TOP - .07, TOP, M['counter'], .012)
    cube('Counter top nosing', x0 - .01, x1 + .01, -.06, -.02, TOP - .085, TOP - .045, M['counter'], .015)
    n = 5; pw = (x1 - x0 - .2) / n
    for i in range(n):
        a = x0 + .1 + i * pw
        cube(f'Panel {i}', a + .05, a + pw - .05, .0, .045, .2, TOP - .17, M['counterv'], .02)
        cube(f'Panel frame {i}t', a + .02, a + pw - .02, -.005, .04, TOP - .17, TOP - .14, M['counter'], .006)
        cube(f'Panel frame {i}b', a + .02, a + pw - .02, -.005, .04, .17, .2, M['counter'], .006)
    # props, kept to the ends so the middle stays clear for the wand box
    T = TOP
    # brass bell
    lathe('Bell', [(0, 0), (.055, 0), (.055, .006), (.05, .01), (.045, .03), (.03, .055), (.012, .068), (.004, .075), (.007, .082), (0, .088)], M['brass'], (-1.55, .3, T), n=32)
    # the ledger, open, with a quill and inkwell
    led = cube('Ledger cover', -.21, .21, -.15, .15, 0, .012, M['leather'], .004); led.location = (-1.05, .35, T); led.rotation_euler = (0, 0, .12)
    for s in (-1, 1):
        pg = cube(f'Ledger page {s}', 0, .195, -.14, .14, 0, .012, M['paper'], .006, led); pg.location = (.0 if s > 0 else -.195, 0, .012); pg.rotation_euler = (0, s * -.06, 0)
    lathe('Inkwell', [(0, 0), (.035, 0), (.04, .02), (.035, .045), (.015, .05), (.016, .065), (0, .065)], M['iron'], (-1.33, .62, T), n=20)
    q = cyl('Quill', (-1.33, .62, T + .05), (-1.27, .5, T + .3), .002, M['paper'], n=5)
    vane = mesh_from('Quill vane', [(-1.325, .6, T + .12), (-1.27, .5, T + .3), (-1.29, .53, T + .3), (-1.335, .58, T + .2)], [(0, 1, 2, 3)])
    vane.data.materials.append(mat('Feather', (.82, .78, .7), .6, sheen=.5))
    # measuring tape, coiled, its end trailing over the edge
    lathe('Tape coil', [(0, 0), (.045, 0), (.045, .016), (0, .016)], M['tape'], (1.22, .3, T), n=28)
    cyl('Tape case', (1.22, .3, T + .016), (1.22, .3, T + .022), .03, M['brass'], n=20)
    trail = mesh_from('Tape end', [(1.25, .26, T + .002), (1.27, .27, T + .002), (1.08, -.04, T + .002), (1.06, -.05, T + .002),
                                    (1.06, -.05, T - .2), (1.08, -.05, T - .2)], [(0, 1, 2, 3), (3, 2, 5, 4)])
    trail.data.materials.append(M['tape'])
    # stray wand boxes, one open with its wand
    bm = BoxMesh()
    stack = [(1.72, .38, 0, .08), (1.7, .4, .052, -.1), (1.74, .37, .104, .05)]
    for bx, by, bz, ang in stack:
        col = PALETTE[R.randrange(len(PALETTE))]
        b2 = BoxMesh(); b2.box(0, 0, .065, .05, -.17, .34, col)
        o = b2.build(f'Stray box {bz}'); o.location = (bx, by, T + .027 + bz); o.rotation_euler = (0, 0, math.radians(90) + ang)
    ob = BoxMesh(); ob.box(0, 0, .075, .04, -.17, .34, (.12, .19, .3), label=False)
    o = ob.build('Open box'); o.location = (2.05, .5, T + .02); o.rotation_euler = (0, 0, math.radians(80))
    lid = BoxMesh(); lid.box(0, 0, .079, .012, -.17, .34, (.12, .19, .3))
    o = lid.build('Open box lid'); o.location = (2.17, .42, T + .006); o.rotation_euler = (0, 0, math.radians(70))
    w = cyl('Spare wand', (2.03, .34, T + .045), (2.08, .66, T + .045), .006, wood('Spare wand wood', (.32, .2, .1), (.12, .07, .03)), n=10)
    # candles at both ends of the counter, and one on a shelf
    candle('Candle L', (-2.15, .55, T), .2)
    candle('Candle R', (2.25, .6, T), .14)
    candle('Shelf candle', (.45, W - SHELF_D - .015, .18 + .3 * 6), .1, holder=True)
    candle('Shelf candle 2', (-1.0, W - SHELF_D - .015, .18 + .3 * 3), .08, holder=True)
    candle('Gallery candle', (2.0, W - .7, GAL), .12, holder=True)

def build_haze():
    v = cube('Haze', -3.74, 3.7, -1.2, W + .3, 0, 5.4, mat('Haze', (1, 1, 1), 1), 0)
    m = bpy.data.materials.new('Haze volume'); m.use_nodes = True
    nt = m.node_tree; nt.nodes.clear()
    out = nt.nodes.new('ShaderNodeOutputMaterial'); pv = nt.nodes.new('ShaderNodeVolumePrincipled')
    pv.inputs['Density'].default_value = .02; pv.inputs['Anisotropy'].default_value = .45
    pv.inputs['Color'].default_value = (1, .9, .78, 1)
    nt.links.new(pv.outputs[0], out.inputs['Volume'])
    v.data.materials.clear(); v.data.materials.append(m)
    v.visible_shadow = False
    # dust: a few hundred specks that catch the light
    dust = mat('Dust', (1, .9, .7), .5, emission=(1, .8, .55), emission_strength=.6)
    for i in range(260):
        p = (R.uniform(-3, 3), R.uniform(-.4, W - .5), R.uniform(1.2, 4.2))
        o = lathe(f'Dust {i}', [(0, 0), (.0025, .0012), (0, .0025)], dust, p, n=4)
        o.visible_shadow = False
    return pv

def build_lighting():
    lamp('Lamp L', (-1.95, W - SHELF_D - .55, GAL - .62), .5)
    lamp('Lamp R', (1.05, W - SHELF_D - .6, GAL - .58), .46)
    lamp('Lamp gallery L', (-2.9, W - .3, GAL + 1.35), 1.4)
    lamp('Lamp gallery R', (2.6, W - .2, GAL + 1.4), 1.4)
    lamp('Lamp front', (.0, -.55, 2.75), 2.6)
    # a soft warm bounce from the customer's side, and a cool one from high up
    f1 = area_light('Fill', (0, -3.2, 1.9), (0, 1.5, 1.4), 30, (1, .78, .55), size=3.0); LIGHTS['fill'].append(f1)
    f2 = area_light('Sky fill', (0, .6, 5.3), (0, 1.2, 1), 12, (.6, .7, 1.0), size=4.0); LIGHTS['fill'].append(f2)
    # a warm shaft of light raking across the shelves from high on the left, through the haze
    sp = bpy.data.lights.new('Shaft', 'SPOT'); sp.energy = 1400; sp.color = (1, .72, .42)
    sp.spot_size = math.radians(22); sp.spot_blend = .55; sp.shadow_soft_size = .15
    so = bpy.data.objects.new('Shaft', sp); link(so); so.location = (-3.4, -.6, 5.2); aim(so, (.9, W - .3, 1.3))
    LIGHTS['shaft'] = [so]
    g = bpy.data.lights.new('Counter glow', 'POINT'); g.energy = 0; g.color = (1, .78, .35); g.shadow_soft_size = .25
    go = bpy.data.objects.new('Counter glow', g); link(go); go.location = (0, .4, TOP + .22)
    LIGHTS['glow'].append(go)

def set_state(state, haze):
    k = {'normal': dict(lamp=1, candle=1, garland=1, moon=.25, fill=1, glow=0, emit=1, haze=.012, win=.35, shaft=1),
         'dim':    dict(lamp=.04, candle=.12, garland=.15, moon=6.0, fill=.22, glow=0, emit=.05, haze=.022, win=.9, shaft=0),
         'blaze':  dict(lamp=2.2, candle=2.0, garland=2.0, moon=.1, fill=.9, glow=1, emit=2.2, haze=.014, win=.25, shaft=1.5)}[state]
    for o in LIGHTS['lamp']: o.data.energy = 75 * k['lamp']
    for o in LIGHTS['candle']: o.data.energy = 9 * k['candle']
    for o in LIGHTS['shaft']: o.data.energy = 1400 * k['shaft']
    for o in LIGHTS['garland']: o.data.energy = 1.2 * k['garland']
    for o in LIGHTS['moon']: o.data.energy = 260 * k['moon']
    for o, e in zip(LIGHTS['fill'], (30, 12)): o.data.energy = e * k['fill']
    for o in LIGHTS['glow']: o.data.energy = 260 * k['glow']
    for m in EMIT['lamp']: [n for n in m.node_tree.nodes if n.type == 'MATH'][0].inputs[1].default_value = 2.0 * k['emit']
    for m in EMIT['flame']: m.node_tree.nodes['Emission'].inputs['Strength'].default_value = 30 * max(k['emit'], .3)
    for m in EMIT['garland']: m.node_tree.nodes['Emission'].inputs['Strength'].default_value = 22 * max(k['emit'], .15)
    for m in EMIT['window']: m.node_tree.nodes['Emission'].inputs['Strength'].default_value = k['win']
    haze.inputs['Density'].default_value = k['haze']
    if state == 'blaze':
        # the golden heart of it: a soft ball of glowing air just above the middle of the counter
        # (thicker haze around the counter's light, so the light itself makes the glow)
        o = lathe('Blaze halo', [(0, -.55)] + [(.55 * math.sin(math.pi * i / 12), -.55 * math.cos(math.pi * i / 12)) for i in range(1, 12)] + [(0, .55)],
                  mat('Halo', (1, 1, 1), 1), (0, .42, TOP + .25), n=24)
        m = bpy.data.materials.new('Halo volume'); m.use_nodes = True
        nt = m.node_tree; nt.nodes.clear()
        out = nt.nodes.new('ShaderNodeOutputMaterial'); pv = nt.nodes.new('ShaderNodeVolumePrincipled')
        pv.inputs['Density'].default_value = .35; pv.inputs['Anisotropy'].default_value = .2
        pv.inputs['Color'].default_value = (1, .8, .45, 1)
        # thinning out toward the edge of the ball
        tc = nt.nodes.new('ShaderNodeTexCoord'); gr = nt.nodes.new('ShaderNodeTexGradient'); gr.gradient_type = 'QUADRATIC_SPHERE'
        sc = nt.nodes.new('ShaderNodeMapping'); sc.inputs['Scale'].default_value = (1.8, 1.8, 1.8)
        mu = nt.nodes.new('ShaderNodeMath'); mu.operation = 'MULTIPLY'; mu.inputs[1].default_value = .5
        nt.links.new(tc.outputs['Object'], sc.inputs['Vector']); nt.links.new(sc.outputs['Vector'], gr.inputs['Vector'])
        nt.links.new(gr.outputs['Fac'], mu.inputs[0]); nt.links.new(mu.outputs[0], pv.inputs['Density'])
        nt.links.new(pv.outputs[0], out.inputs['Volume'])
        o.data.materials.clear(); o.data.materials.append(m)
        o.visible_shadow = False

# ---------- camera ----------
def build_camera():
    cam = camera((0, -1.5, 1.75), (0, W, 1.75), lens=15)
    cam.data.shift_y = -.07
    cam.data.sensor_fit = 'HORIZONTAL'; cam.data.sensor_width = 36
    cam.data.dof.use_dof = True; cam.data.dof.focus_distance = 3.0; cam.data.dof.aperture_fstop = 5.6
    return cam

def counter_area(cam):
    from bpy_extras.object_utils import world_to_camera_view
    bpy.context.view_layer.update()
    pts = [Vector((x, y, TOP)) for x in (-.6, .6) for y in (.12, .8)]
    sc = [world_to_camera_view(S, cam, p) for p in pts]
    xs = [p.x for p in sc]; ys = [1 - p.y for p in sc]
    return [round(min(xs), 4), round(min(ys), 4), round(max(xs), 4), round(max(ys), 4)]

build_room()
base = sprig('Pine sprig'); base.location = (0, 0, -50)
build_counter()
garland('Garland', Vector((-2.45, -.08, TOP - .02)), Vector((2.45, -.08, TOP - .02)), .12, 6, base)
wreath('Wreath', (0, W - 1.0 - .09, GAL - .05), base, r=.2)
haze = build_haze()
build_lighting()
cam = build_camera()
set_state(STATE, haze)
S.render.resolution_x, S.render.resolution_y, S.render.resolution_percentage = 1920, 1080, 100
area = counter_area(cam)
print('COUNTER', area, STATE)
a = args()
if a.get('save'):
    with open(os.path.join(HERE, '..', 'media', 'shopfloor.json'), 'w') as f:
        json.dump({'size': [1920, 1080], 'counter': area}, f)
finish('shopfloor' if STATE == 'normal' else f'shopfloor-{STATE}', (1, 1), (1920, 1080), preview_frame=1)
