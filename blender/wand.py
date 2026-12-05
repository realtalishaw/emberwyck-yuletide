"""The wand in its box, for the school list: the lid lifts away, the wand rises out of the velvet,
turns to face you and its tip kindles. 900×900, 30 fps, frames 1–105; the last frame is the one held.

    blender -b --factory-startup -P blender/wand.py -- --save
    blender -b --factory-startup -P blender/wand.py -- --preview /tmp/w.png --frame 105 --pct 50 --samples 40
"""
import sys, os
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from lib import *
import random

reset()
S = bpy.context.scene

# ---------- materials ----------
def leather():
    m = mat('Leather', (.12, .013, .022), .55, coat=.08, coat_roughness=.5)
    n, l, p = nodes(m)
    tc = n.new('ShaderNodeTexCoord')
    vor = n.new('ShaderNodeTexVoronoi'); vor.inputs['Scale'].default_value = 140
    nz = n.new('ShaderNodeTexNoise'); nz.inputs['Scale'].default_value = 6; nz.inputs['Detail'].default_value = 6
    bump = n.new('ShaderNodeBump'); bump.inputs['Strength'].default_value = .22; bump.inputs['Distance'].default_value = .0015
    ramp = n.new('ShaderNodeValToRGB')
    ramp.color_ramp.elements[0].color = (.045, .004, .009, 1); ramp.color_ramp.elements[1].color = (.12, .013, .022, 1)
    rough = n.new('ShaderNodeMapRange'); rough.inputs['To Min'].default_value = .5; rough.inputs['To Max'].default_value = .74
    l.new(tc.outputs['Object'], vor.inputs['Vector']); l.new(tc.outputs['Object'], nz.inputs['Vector'])
    l.new(vor.outputs['Distance'], bump.inputs['Height']); l.new(bump.outputs['Normal'], p.inputs['Normal'])
    l.new(nz.outputs['Fac'], ramp.inputs['Fac']); l.new(ramp.outputs['Color'], p.inputs['Base Color'])
    l.new(vor.outputs['Distance'], rough.inputs['Value']); l.new(rough.outputs['Result'], p.inputs['Roughness'])
    return m

def velvet():
    m = mat('Velvet', (.006, .012, .055), .85, sheen=1.0, sheen_roughness=.32, sheen_tint=(.38, .5, 1.0))
    noise_bump(m, scale=420, strength=.06, detail=4)
    return m

def wood():
    m = mat('Walnut', (.2, .09, .04), .4, coat=.45, coat_roughness=.12)
    n, l, p = nodes(m)
    tc = n.new('ShaderNodeTexCoord')
    mp = n.new('ShaderNodeMapping'); mp.inputs['Scale'].default_value = (.9, 16, 16)
    nz = n.new('ShaderNodeTexNoise'); nz.inputs['Scale'].default_value = 3.2; nz.inputs['Detail'].default_value = 12
    nz.inputs['Roughness'].default_value = .62; nz.inputs['Distortion'].default_value = 1.8
    wave = n.new('ShaderNodeTexWave'); wave.wave_type = 'BANDS'; wave.bands_direction = 'Y'
    wave.inputs['Scale'].default_value = 1.6; wave.inputs['Distortion'].default_value = 9; wave.inputs['Detail'].default_value = 6
    mix = n.new('ShaderNodeMix'); mix.data_type = 'FLOAT'; mix.inputs['Factor'].default_value = .45
    ramp = n.new('ShaderNodeValToRGB'); cr = ramp.color_ramp
    cr.elements[0].position = .28; cr.elements[0].color = (.045, .017, .007, 1)
    cr.elements[1].position = .78; cr.elements[1].color = (.34, .155, .065, 1)
    e = cr.elements.new(.55); e.color = (.17, .072, .03, 1)
    bump = n.new('ShaderNodeBump'); bump.inputs['Strength'].default_value = .06; bump.inputs['Distance'].default_value = .0008
    l.new(tc.outputs['Object'], mp.inputs['Vector'])
    l.new(mp.outputs['Vector'], nz.inputs['Vector']); l.new(mp.outputs['Vector'], wave.inputs['Vector'])
    l.new(nz.outputs['Fac'], mix.inputs['A']); l.new(wave.outputs['Fac'], mix.inputs['B'])
    l.new(mix.outputs['Result'], ramp.inputs['Fac']); l.new(ramp.outputs['Color'], p.inputs['Base Color'])
    l.new(mix.outputs['Result'], bump.inputs['Height']); l.new(bump.outputs['Normal'], p.inputs['Normal'])
    return m

def glow(name, color, strength):
    m = mat(name, (0, 0, 0), .5, emission=color, emission_strength=strength)
    return m

def halo(name, color, strength):
    """A soft round glow: bright where it faces the camera, fading to nothing at its rim."""
    m = bpy.data.materials.new(name); m.use_nodes = True
    n, l = m.node_tree.nodes, m.node_tree.links
    for x in list(n): n.remove(x)
    out = n.new('ShaderNodeOutputMaterial')
    lw = n.new('ShaderNodeLayerWeight'); lw.inputs['Blend'].default_value = .5
    pw = n.new('ShaderNodeMath'); pw.operation = 'POWER'; pw.inputs[1].default_value = 4.0
    inv = n.new('ShaderNodeMath'); inv.operation = 'SUBTRACT'; inv.inputs[0].default_value = 1.0
    em = n.new('ShaderNodeEmission'); em.inputs['Color'].default_value = (*color, 1); em.inputs['Strength'].default_value = strength
    tr = n.new('ShaderNodeBsdfTransparent')
    mx = n.new('ShaderNodeMixShader')
    l.new(lw.outputs['Facing'], inv.inputs[1]); l.new(inv.outputs[0], pw.inputs[0])
    sc = n.new('ShaderNodeMath'); sc.operation = 'MULTIPLY'; sc.inputs[1].default_value = .7
    l.new(pw.outputs[0], sc.inputs[0]); l.new(sc.outputs[0], mx.inputs['Fac']); l.new(tr.outputs[0], mx.inputs[1]); l.new(em.outputs[0], mx.inputs[2])
    l.new(mx.outputs[0], out.inputs['Surface'])
    return m, em

LEATHER, VELVET, WOOD, GOLD = leather(), velvet(), wood(), gold('Gold', .26)
GOLD_FOIL = gold('GoldFoil', .34)

# ---------- helpers ----------
def cube(name, size, loc, m=None):
    bpy.ops.mesh.primitive_cube_add(size=1, location=loc)
    o = bpy.context.object; o.name = name; o.scale = size
    bpy.ops.object.transform_apply(scale=True)
    if m: assign(o, m)
    return o

def finish_mods(o, bevel=.012, segs=3):
    modifier(o, 'BEVEL', width=bevel, segments=segs, limit_method='ANGLE', harden_normals=False)
    for poly in o.data.polygons: poly.use_smooth = True
    modifier(o, 'WEIGHTED_NORMAL', keep_sharp=True)
    return o

def hollow(o, cutter, m_inside):
    cutter.hide_render = True; cutter.display_type = 'WIRE'; cutter.hide_viewport = True
    assign(cutter, m_inside)
    b = modifier(o, 'BOOLEAN', operation='DIFFERENCE', object=cutter, solver='EXACT')
    try: b.material_mode = 'TRANSFER'
    except Exception: pass

def frame_mesh(name, w, h, line, z=0.0):
    """A thin flat rectangle outline (a foil rule), w×h outside, centred on the origin."""
    hw, hh, iw, ih = w / 2, h / 2, w / 2 - line, h / 2 - line
    v = [(-hw, -hh, z), (hw, -hh, z), (hw, hh, z), (-hw, hh, z), (-iw, -ih, z), (iw, -ih, z), (iw, ih, z), (-iw, ih, z)]
    f = [(0, 1, 5, 4), (1, 2, 6, 5), (2, 3, 7, 6), (3, 0, 4, 7)]
    return mesh_from(name, v, f)

# ---------- the box ----------
BX, BY, BZ = 3.9, 1.0, .42           # base, outside
base = cube('BoxBase', (BX, BY, BZ), (0, 0, BZ / 2), LEATHER)
cut = cube('BaseCut', (BX - .2, BY - .2, BZ), (0, 0, BZ / 2 + .07))
hollow(base, cut, VELVET)
finish_mods(base, .012)

# a gold rule running round the base just under the rim (hidden by the lid until it lifts)
for i, (sx, sy, lx, ly) in enumerate([(BX + .004, .004, 0, -BY / 2), (BX + .004, .004, 0, BY / 2), (.004, BY + .004, -BX / 2, 0), (.004, BY + .004, BX / 2, 0)]):
    o = cube(f'BaseRule{i}', (sx, sy, .014), (lx, ly, BZ - .05), GOLD_FOIL)

# a small gold lock plate on the front, with its keyhole
DARK = mat('Keyhole', (.004, .003, .003), .6)
plate = cube('LockPlate', (.2, .016, .13), (0, -BY / 2 - .006, .16), GOLD); finish_mods(plate, .02, 4)
bpy.ops.mesh.primitive_cylinder_add(radius=.017, depth=.01, vertices=32, location=(0, -BY / 2 - .0145, .175), rotation=(math.pi / 2, 0, 0))
assign(bpy.context.object, DARK)
kh = cube('KeySlot', (.014, .01, .045), (0, -BY / 2 - .0145, .145), DARK)
for sx in (-1, 1):
    bpy.ops.mesh.primitive_uv_sphere_add(radius=.008, segments=16, ring_count=8, location=(sx * .075, -BY / 2 - .014, .16))
    smooth(assign(bpy.context.object, GOLD))

# the cushion: a padded velvet bed with a groove the wand lies in
CZ = .345
def cushion():
    nx, ny = 240, 64
    w, h = BX - .2, BY - .2
    verts, faces = [], []
    for j in range(ny + 1):
        for i in range(nx + 1):
            x = -w / 2 + w * i / nx; y = -h / 2 + h * j / ny
            edge = min(w / 2 - abs(x), h / 2 - abs(y))
            pillow = 1 - (1 - min(1, edge / .09)) ** 2
            along = min(1, max(0, (1.72 - abs(x)) / .12))
            groove = .052 * math.exp(-(y / .07) ** 2) * (along ** .6)
            quilt = .006 * math.cos(x * 7.5) * math.cos(y * 6)
            verts.append((x, y, .07 + (CZ - .07) * pillow - groove * pillow + quilt * pillow))
    for j in range(ny):
        for i in range(nx):
            a = j * (nx + 1) + i
            faces.append((a, a + 1, a + nx + 2, a + nx + 1))
    o = mesh_from('Cushion', verts, faces)
    for poly in o.data.polygons: poly.use_smooth = True
    return assign(o, VELVET)
cushion()

# the lid: a telescoping cover, open underneath, with a foil frame and the school's crest
LX, LY, LZ = BX + .08, BY + .08, .25
lid = empty('Lid', (0, 0, BZ - .17))
lid_shell = cube('LidShell', (LX, LY, LZ), (0, 0, LZ / 2), LEATHER)
lcut = cube('LidCut', (LX - .06, LY - .06, LZ), (0, 0, LZ / 2 - .03))
hollow(lid_shell, lcut, VELVET)
finish_mods(lid_shell, .014)
lid_shell.parent = lid; lcut.parent = lid
for i, (w, h, line) in enumerate([(LX - .14, LY - .14, .016), (LX - .2, LY - .2, .006)]):
    fr = frame_mesh(f'LidFoil{i}', w, h, line, LZ + .0012); assign(fr, GOLD_FOIL); fr.parent = lid
    modifier(fr, 'SOLIDIFY', thickness=.0016, offset=1)
# lower edge rule
for i, (sx, sy, lx, ly) in enumerate([(LX + .004, .004, 0, -LY / 2), (LX + .004, .004, 0, LY / 2), (.004, LY + .004, -LX / 2, 0), (.004, LY + .004, LX / 2, 0)]):
    o = cube(f'LidRule{i}', (sx, sy, .012), (lx, ly, .035), GOLD_FOIL); o.parent = lid
# crest: a gold ring around a gold E, with two small stars either side
bpy.ops.mesh.primitive_torus_add(major_radius=.22, minor_radius=.013, major_segments=96, minor_segments=12, location=(0, 0, LZ + .004))
ring = bpy.context.object; ring.name = 'CrestRing'; ring.scale.z = .45; assign(ring, GOLD); ring.parent = lid; smooth(ring)
bpy.ops.mesh.primitive_torus_add(major_radius=.18, minor_radius=.005, major_segments=96, minor_segments=8, location=(0, 0, LZ + .002))
r2 = bpy.context.object; r2.name = 'CrestRing2'; r2.scale.z = .45; assign(r2, GOLD); r2.parent = lid; smooth(r2)
E = text_mesh('CrestE', 'E', font='didot', size=.27, depth=.006, bevel=.0008)
E.location = (0, -.002, LZ + .001); assign(E, GOLD); E.parent = lid
for sx in (-1, 1):
    pts = []
    for k in range(8):
        a = k * math.pi / 4; r = .06 if k % 2 == 0 else .014
        pts.append((r * math.cos(a), r * math.sin(a), 0))
    st = mesh_from(f'CrestStar{sx}', pts + [(0, 0, 0)], [(8, k, (k + 1) % 8) for k in range(8)])
    modifier(st, 'SOLIDIFY', thickness=.003, offset=1)
    st.location = (sx * .42, 0, LZ + .001); assign(st, GOLD); st.parent = lid
word = text_mesh('LidWord', 'EMBERWYCK', font='caps', size=.095, depth=.003, bevel=.0003)
word.location = (0, -.335, LZ + .001); assign(word, GOLD_FOIL); word.parent = lid
for n_ in ('ALDERWICK & DAUGHTERS · LANTERN ROW',):
    w2 = text_mesh('LidMaker', n_, font='caps', size=.05, depth=.002, bevel=.0002)
    w2.location = (0, .335, LZ + .001); assign(w2, GOLD_FOIL); w2.parent = lid

# ---------- the wand ----------
L = 3.2
KEYS = [(0, .098), (.06, .106), (.12, .097), (.16, .072), (.2, .07), (.235, .094), (.27, .094), (.3, .077),
        (.335, .084), (.56, .091), (.8, .086), (.835, .078), (.865, .095), (.9, .095), (.93, .074), (.98, .07), (1.08, .066), (L, .025)]
def profile(x):
    for (x0, r0), (x1, r1) in zip(KEYS, KEYS[1:]):
        if x <= x1:
            t = (x - x0) / (x1 - x0)
            t = t ** 1.1 if x1 == L else t * t * (3 - 2 * t)
            r = r0 + (r1 - r0) * t; break
    else:
        r = KEYS[-1][1]
    c0, c1 = .055, .03
    if x < c0: r *= math.sqrt(max(0, 1 - ((c0 - x) / c0) ** 2))
    if x > L - c1: r *= math.sqrt(max(0, 1 - ((x - (L - c1)) / c1) ** 2))
    return r

def groove(x, th):
    if not .345 < x < .79: return 0
    win = min(1, (x - .345) / .03, (.79 - x) / .03)
    ph = 3 * th - x * 2 * math.pi / .16
    return .011 * win * max(0, math.cos(ph)) ** 8

def lathe(name, L, prof, cut=None, steps=1100, seg=72, x0=0.0):
    verts, faces = [], []
    verts.append((x0 - L / 2, 0, 0))
    rings = []
    for i in range(1, steps):
        x = L * i / steps
        ring = []
        for j in range(seg):
            th = 2 * math.pi * j / seg
            r = prof(x) - (cut(x, th) if cut else 0)
            ring.append(len(verts)); verts.append((x0 + x - L / 2, r * math.cos(th), r * math.sin(th)))
        rings.append(ring)
    verts.append((x0 + L / 2, 0, 0)); last = len(verts) - 1
    for j in range(seg):
        faces.append((0, rings[0][(j + 1) % seg], rings[0][j]))
        faces.append((last, rings[-1][j], rings[-1][(j + 1) % seg]))
    for a, b in zip(rings, rings[1:]):
        for j in range(seg):
            k = (j + 1) % seg
            faces.append((a[j], a[k], b[k], b[j]))
    o = mesh_from(name, verts, faces)
    for poly in o.data.polygons: poly.use_smooth = True
    return o

wand = empty('Wand', (0, 0, CZ - .052 + .082)); wand.scale = (1, 1.15, 1.15)
shaft = lathe('WandWood', L, profile, groove); assign(shaft, WOOD); shaft.parent = wand
# the gold band where handle meets shaft, with two fine raised beads
def band_prof(x):
    r = .078 + .006 * math.exp(-((x - .012) / .006) ** 2) + .006 * math.exp(-((x - .088) / .006) ** 2)
    return r * math.sqrt(max(0, min(1, x / .004, (.1 - x) / .004)))
band = lathe('WandBand', .1, band_prof, None, steps=120, seg=72, x0=-L / 2 + 1.0)
assign(band, GOLD); band.parent = wand
# a small gold cap on the pommel
def cap_prof(x):
    return .062 * math.sqrt(max(0, 1 - (x / .03) ** 2)) if x < .03 else 0.001
cap = lathe('WandCap', .03, lambda x: .06 * math.sqrt(max(0, 1 - ((.03 - x) / .03) ** 2)) * min(1, (.03 - x) / .004 + .2), None, steps=40, seg=72, x0=-L / 2 - .006)
assign(cap, GOLD); cap.parent = wand

TIP = Vector((L / 2 + .004, 0, 0))
ember_m = glow('Ember', (1.0, .5, .15), 0.0)
bpy.ops.mesh.primitive_uv_sphere_add(radius=.024, segments=24, ring_count=12, location=TIP)
ember = bpy.context.object; ember.name = 'Ember'; assign(ember, ember_m); ember.parent = wand; smooth(ember)
halo_m, halo_em = halo('Halo', (1.0, .52, .16), 0.0)
bpy.ops.mesh.primitive_uv_sphere_add(radius=.13, segments=48, ring_count=24, location=TIP)
hl = bpy.context.object; hl.name = 'TipHalo'; assign(hl, halo_m); hl.parent = wand; smooth(hl)
for attr in ('visible_shadow', 'visible_diffuse', 'visible_glossy', 'visible_transmission', 'visible_volume_scatter'):
    if hasattr(hl, attr): setattr(hl, attr, False)
tl = bpy.data.lights.new('TipLight', 'POINT'); tl.energy = 0; tl.color = (1.0, .7, .35); tl.shadow_soft_size = .05
tip_light = link(bpy.data.objects.new('TipLight', tl), wand); tip_light.location = TIP + Vector((.05, 0, 0))

# ---------- the shadow it casts ----------
bpy.ops.mesh.primitive_plane_add(size=30, location=(0, 0, 0))
ground = bpy.context.object; ground.name = 'ShadowCatcher'; ground.is_shadow_catcher = True

# ---------- camera and light ----------
cam = camera((0, -7.4, 4.5), (0, .05, 1.12), lens=54)
# the camera starts on the closed box and tilts up with the wand as it rises
for f_, loc_, tgt in [(1, (0, -7.5, 4.35), (0, 0, .58)), (26, (0, -7.45, 4.4), (0, 0, .62)), (76, (0, -7.4, 4.5), (0, .05, 1.12)), (105, (0, -7.32, 4.52), (0, .05, 1.14))]:
    cam.location = loc_; aim(cam, tgt)
    cam.keyframe_insert('location', frame=f_); cam.keyframe_insert('rotation_euler', frame=f_)
studio(center=(0, 0, .6), scale=1.7, key=.45, rim=1.1, fill=.6)

# ---------- animation ----------
def ease(o):
    if o.animation_data and o.animation_data.action:
        try:
            for fc in o.animation_data.action.fcurves:
                for kp in fc.keyframe_points: kp.interpolation = 'BEZIER'; kp.handle_left_type = kp.handle_right_type = 'AUTO_CLAMPED'
        except AttributeError:
            pass

z0 = lid.location.z
key(lid, 1, (0, 0, z0), (0, 0, 0))
key(lid, 6, (0, 0, z0 + .03), (0, 0, 0))
key(lid, 14, (-.15, .25, z0 + .62), (-9, 3, -2))
key(lid, 30, (-1.4, 4.2, 4.6), (-38, 10, -9))

w0 = wand.location.copy()
key(wand, 1, w0, (0, 0, 0))
key(wand, 30, w0, (0, 0, 0))
key(wand, 38, w0 + Vector((0, 0, .1)), (12, -1, 0))
key(wand, 58, (0, -.6, 1.45), (150, -18, -9))
key(wand, 72, (.05, -1.1, 2.0), (196, -27, -14))
key(wand, 95, (.05, -1.15, 2.08), (205, -28, -15))
key(wand, 105, (.05, -1.15, 2.12), (208, -28.5, -15.5))
ease(wand); ease(lid)

def keyval(sock, pts):
    for f, v in pts:
        sock.default_value = v; sock.keyframe_insert('default_value', frame=f)
emb = ember_m.node_tree.nodes['Principled BSDF'].inputs['Emission Strength']
keyval(emb, [(1, 0), (70, 0), (80, 16), (90, 9), (105, 10)])
keyval(halo_em.inputs['Strength'], [(1, 0), (70, 0), (80, 3.4), (90, 2.2), (105, 2.4)])
for f, v in [(1, 0), (70, 0), (80, 30), (90, 18), (105, 19)]:
    tl.energy = v; tl.keyframe_insert('energy', frame=f)
for f, v in [(1, .2), (70, .2), (80, 1.5), (90, 1.0), (105, 1.06)]:
    hl.scale = (v,) * 3; hl.keyframe_insert('scale', frame=f)

# sparks: a few gold motes that spill from the tip as it kindles and drift up
random.seed(7)
S.frame_set(80)
tip_world = wand.matrix_world @ TIP
mote_m = glow('Mote', (1.0, .5, .12), 2.6)
for i in range(16):
    bpy.ops.mesh.primitive_ico_sphere_add(radius=random.uniform(.011, .022), subdivisions=2, location=tip_world)
    m_ = bpy.context.object; m_.name = f'Mote{i}'; assign(m_, mote_m)
    for attr in ('visible_shadow',):
        if hasattr(m_, attr): setattr(m_, attr, False)
    born = 74 + i * 1.6
    d = Vector((random.uniform(-1, 1), random.uniform(-.8, .5), random.uniform(-.2, 1.0))).normalized()
    far = random.uniform(.16, .42)
    life = random.uniform(22, 34)
    key(m_, 1, tip_world, scale=0)
    key(m_, int(born), tip_world, scale=0)
    key(m_, int(born) + 3, tip_world + d * far * .25, scale=1)
    end = min(105, int(born + life))
    fade = .15 if end == 105 else 0
    key(m_, end, tip_world + d * far + Vector((0, 0, .15)), scale=fade)
S.frame_set(1)

finish('wand', (1, 105), (900, 900), preview_frame=105)
