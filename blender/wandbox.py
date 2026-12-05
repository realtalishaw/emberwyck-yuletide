"""A wand box on Alderwick's counter: the lid lifts off and is set down beside it, the wand rises a little
from its velvet bed, and a glint runs down it to the tip. Four boxes, one for each of the game's woods.
900×900, transparent (the shop's counter is the picture behind), 30 fps, frames 1–75; the last frame is held.

    blender -b --factory-startup -P blender/wandbox.py -- --wood hawthorn --save
    blender -b --factory-startup -P blender/wandbox.py -- --wood ebony --preview /tmp/b.png --frame 75 --pct 50 --samples 40

Woods: hawthorn, birch, apple, ebony. Each saves blender/out/box-<wood>.blend, and writes media/wandbox.json
(where the wand's tip is on screen in the last frame, and from which second the wand is out of its bed;
the same for every box).
"""
import sys, os
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from lib import *

A = args()
WOOD_KIND = A.get('wood', 'hawthorn') if isinstance(A.get('wood'), str) else 'hawthorn'

def lin(hexv):
    """An sRGB hex colour as the linear values Blender's materials want."""
    c = [((hexv >> s) & 255) / 255 for s in (16, 8, 0)]
    return tuple(x / 12.92 if x <= .04045 else ((x + .055) / 1.055) ** 2.4 for x in c)

# each box: the wand's wood (as the game colours it), its box paper, its label and its metal
VARIANTS = {
    'hawthorn': dict(wood=0x7a4a2c, contrast=1.0, box=(.045, .075, .13), label=(.86, .80, .66), ink=(.10, .06, .04), metal='gold', carve='spiral', no='No. 214'),
    'birch':    dict(wood=0xcfc4ad, contrast=.55, box=(.05, .075, .045), label=(.88, .83, .69), ink=(.10, .07, .04), metal='gold', carve='rings', no='No. 87'),
    'apple':    dict(wood=0xa46a38, contrast=.7, box=(.075, .006, .01), label=(.87, .80, .65), ink=(.12, .05, .03), metal='gold', carve='twist', no='No. 352'),
    'ebony':    dict(wood=0x2f272c, contrast=.7, box=(.011, .011, .013), label=(.62, .63, .66), ink=(.03, .03, .035), metal='silver', carve='facets', no='No. 9'),
}
V = VARIANTS[WOOD_KIND]

reset()
S = bpy.context.scene
S.cycles.samples = 128

# ---------- materials ----------
def paper_board(name, color):
    """Paper-covered pasteboard: fine fibre, a slight mottle, and corners rubbed paler with handling."""
    m = mat(name, color, .72, sheen=.25, sheen_roughness=.5)
    n, l, p = nodes(m)
    tc = n.new('ShaderNodeTexCoord')
    nz = n.new('ShaderNodeTexNoise'); nz.inputs['Scale'].default_value = 7; nz.inputs['Detail'].default_value = 8
    mott = n.new('ShaderNodeValToRGB')
    mott.color_ramp.elements[0].color = (*[c * .78 for c in color], 1); mott.color_ramp.elements[1].color = (*[min(1, c * 1.15) for c in color], 1)
    geo = n.new('ShaderNodeNewGeometry')
    wear = n.new('ShaderNodeMapRange'); wear.inputs['From Min'].default_value = .52; wear.inputs['From Max'].default_value = .6
    mix = n.new('ShaderNodeMix'); mix.data_type = 'RGBA'
    mix.inputs['B'].default_value = (*[min(1, c * 1.9 + .05) for c in color], 1)
    fib = n.new('ShaderNodeTexNoise'); fib.inputs['Scale'].default_value = 900; fib.inputs['Detail'].default_value = 3
    bump = n.new('ShaderNodeBump'); bump.inputs['Strength'].default_value = .08; bump.inputs['Distance'].default_value = .0005
    l.new(tc.outputs['Object'], nz.inputs['Vector']); l.new(nz.outputs['Fac'], mott.inputs['Fac'])
    l.new(mott.outputs['Color'], mix.inputs['A']); l.new(geo.outputs['Pointiness'], wear.inputs['Value'])
    l.new(wear.outputs['Result'], mix.inputs['Factor']); l.new(mix.outputs['Result'], p.inputs['Base Color'])
    l.new(tc.outputs['Object'], fib.inputs['Vector']); l.new(fib.outputs['Fac'], bump.inputs['Height']); l.new(bump.outputs['Normal'], p.inputs['Normal'])
    return m

def label_paper(name, color):
    m = mat(name, color, .8)
    noise_bump(m, scale=700, strength=.05, detail=3, distance=.0004)
    n, l, p = nodes(m)
    tc = n.new('ShaderNodeTexCoord')
    nz = n.new('ShaderNodeTexNoise'); nz.inputs['Scale'].default_value = 3.5; nz.inputs['Detail'].default_value = 6
    rmp = n.new('ShaderNodeValToRGB')
    rmp.color_ramp.elements[0].color = (*[c * .82 for c in color], 1); rmp.color_ramp.elements[1].color = (*color, 1)
    l.new(tc.outputs['Object'], nz.inputs['Vector']); l.new(nz.outputs['Fac'], rmp.inputs['Fac']); l.new(rmp.outputs['Color'], p.inputs['Base Color'])
    return m

def velvet():
    m = mat('Velvet', (.012, .008, .02), .85, sheen=1.0, sheen_roughness=.32, sheen_tint=(.75, .55, .9))
    noise_bump(m, scale=420, strength=.06, detail=4)
    return m

def wood(hexv, contrast):
    """Turned wood with a satin oil finish: long grain along the wand, flecks, a soft sheen."""
    base = lin(hexv)
    m = mat('WandWood', base, .36, coat=.3, coat_roughness=.22)
    n, l, p = nodes(m)
    tc = n.new('ShaderNodeTexCoord')
    mp = n.new('ShaderNodeMapping'); mp.inputs['Scale'].default_value = (.9, 16, 16)
    nz = n.new('ShaderNodeTexNoise'); nz.inputs['Scale'].default_value = 3.2; nz.inputs['Detail'].default_value = 12
    nz.inputs['Roughness'].default_value = .62; nz.inputs['Distortion'].default_value = 1.8
    wave = n.new('ShaderNodeTexWave'); wave.wave_type = 'BANDS'; wave.bands_direction = 'Y'
    wave.inputs['Scale'].default_value = 1.6; wave.inputs['Distortion'].default_value = 9; wave.inputs['Detail'].default_value = 6
    mix = n.new('ShaderNodeMix'); mix.data_type = 'FLOAT'; mix.inputs['Factor'].default_value = .45
    ramp = n.new('ShaderNodeValToRGB'); cr = ramp.color_ramp
    k = contrast
    dark = tuple(c * (1 - .62 * k) for c in base); mid = base; light = tuple(min(1, c * (1 + .5 * k)) for c in base)
    cr.elements[0].position = .28; cr.elements[0].color = (*dark, 1)
    cr.elements[1].position = .8; cr.elements[1].color = (*light, 1)
    e = cr.elements.new(.55); e.color = (*mid, 1)
    # fine pores and flecks, pressed into the surface
    pore = n.new('ShaderNodeTexNoise'); pore.inputs['Scale'].default_value = 260; pore.inputs['Detail'].default_value = 2
    pmp = n.new('ShaderNodeMapping'); pmp.inputs['Scale'].default_value = (.25, 4, 4)
    bump = n.new('ShaderNodeBump'); bump.inputs['Strength'].default_value = .07; bump.inputs['Distance'].default_value = .0008
    hmix = n.new('ShaderNodeMath'); hmix.operation = 'ADD'
    l.new(tc.outputs['Object'], mp.inputs['Vector'])
    l.new(mp.outputs['Vector'], nz.inputs['Vector']); l.new(mp.outputs['Vector'], wave.inputs['Vector'])
    l.new(nz.outputs['Fac'], mix.inputs['A']); l.new(wave.outputs['Fac'], mix.inputs['B'])
    l.new(mix.outputs['Result'], ramp.inputs['Fac']); l.new(ramp.outputs['Color'], p.inputs['Base Color'])
    l.new(tc.outputs['Object'], pmp.inputs['Vector']); l.new(pmp.outputs['Vector'], pore.inputs['Vector'])
    l.new(mix.outputs['Result'], hmix.inputs[0]); l.new(pore.outputs['Fac'], hmix.inputs[1])
    l.new(hmix.outputs[0], bump.inputs['Height']); l.new(bump.outputs['Normal'], p.inputs['Normal'])
    # the oil finish catches light a little more on the darker grain
    rr = n.new('ShaderNodeMapRange'); rr.inputs['To Min'].default_value = .3; rr.inputs['To Max'].default_value = .46
    l.new(mix.outputs['Result'], rr.inputs['Value']); l.new(rr.outputs['Result'], p.inputs['Roughness'])
    return m

def glow(name, color, strength):
    return mat(name, (0, 0, 0), .5, emission=color, emission_strength=strength)

def halo(name, color, strength):
    """A soft round glow: bright where it faces the camera, fading to nothing at its rim."""
    m = bpy.data.materials.new(name); m.use_nodes = True
    n, l = m.node_tree.nodes, m.node_tree.links
    for x in list(n): n.remove(x)
    out = n.new('ShaderNodeOutputMaterial')
    lw = n.new('ShaderNodeLayerWeight'); lw.inputs['Blend'].default_value = .5
    inv = n.new('ShaderNodeMath'); inv.operation = 'SUBTRACT'; inv.inputs[0].default_value = 1.0
    pw = n.new('ShaderNodeMath'); pw.operation = 'POWER'; pw.inputs[1].default_value = 4.0
    sc = n.new('ShaderNodeMath'); sc.operation = 'MULTIPLY'; sc.inputs[1].default_value = .7
    em = n.new('ShaderNodeEmission'); em.inputs['Color'].default_value = (*color, 1); em.inputs['Strength'].default_value = strength
    tr = n.new('ShaderNodeBsdfTransparent'); mx = n.new('ShaderNodeMixShader')
    l.new(lw.outputs['Facing'], inv.inputs[1]); l.new(inv.outputs[0], pw.inputs[0]); l.new(pw.outputs[0], sc.inputs[0])
    l.new(sc.outputs[0], mx.inputs['Fac']); l.new(tr.outputs[0], mx.inputs[1]); l.new(em.outputs[0], mx.inputs[2])
    l.new(mx.outputs[0], out.inputs['Surface'])
    return m, em

BOARD = paper_board('Board', V['box'])
LABEL = label_paper('Label', V['label'])
INK = mat('Ink', V['ink'], .55) if V['metal'] == 'gold' else mat('SilverInk', (.75, .76, .8), .28, 1.0)
VELVET, WOOD = velvet(), wood(V['wood'], V['contrast'])
METAL = gold('Gold', .24) if V['metal'] == 'gold' else mat('Silver', (.86, .87, .9), .2, 1.0)
TISSUE = mat('Tissue', (.42, .38, .31), .9, sheen=.3, transmission=.1)
noise_bump(TISSUE, scale=18, strength=.35, detail=6, distance=.004)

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
    hw, hh, iw, ih = w / 2, h / 2, w / 2 - line, h / 2 - line
    v = [(-hw, -hh, z), (hw, -hh, z), (hw, hh, z), (-hw, hh, z), (-iw, -ih, z), (iw, -ih, z), (iw, ih, z), (-iw, ih, z)]
    return mesh_from(name, v, [(0, 1, 5, 4), (1, 2, 6, 5), (2, 3, 7, 6), (3, 0, 4, 7)])

# Everything that makes up the box hangs from one root, turned so the box lies across the frame.
root = empty('Root')

# ---------- the box ----------
BX, BY, BZ = 3.9, .82, .34
base = cube('BoxBase', (BX, BY, BZ), (0, 0, BZ / 2), BOARD)
cut = cube('BaseCut', (BX - .12, BY - .12, BZ), (0, 0, BZ / 2 + .05))
hollow(base, cut, VELVET)
finish_mods(base, .008)

# the velvet bed with a groove for the wand, and a fold of tissue paper tucked along one side
CZ = .27
def bed():
    nx, ny = 240, 56
    w, h = BX - .12, BY - .12
    verts, faces = [], []
    for j in range(ny + 1):
        for i in range(nx + 1):
            x = -w / 2 + w * i / nx; y = -h / 2 + h * j / ny
            edge = min(w / 2 - abs(x), h / 2 - abs(y))
            pillow = 1 - (1 - min(1, edge / .07)) ** 2
            along = min(1, max(0, (1.74 - abs(x)) / .12))
            groove = .05 * math.exp(-(y / .065) ** 2) * (along ** .6)
            verts.append((x, y, .05 + (CZ - .05) * pillow - groove * pillow))
    for j in range(ny):
        for i in range(nx):
            a = j * (nx + 1) + i
            faces.append((a, a + 1, a + nx + 2, a + nx + 1))
    o = mesh_from('Bed', verts, faces)
    for poly in o.data.polygons: poly.use_smooth = True
    return assign(o, VELVET)
bed()

def tissue():
    """A crumpled fold of tissue paper lying along the back wall of the box and over its rim."""
    nx, ny = 160, 20
    verts, faces = [], []
    for j in range(ny + 1):
        for i in range(nx + 1):
            u, v = i / nx, j / ny
            x = -BX / 2 + .1 + (BX - .2) * u
            y = BY / 2 - .07 - .12 * v + .015 * math.sin(u * 37 + v * 3)
            z = CZ - .01 + .05 * math.sin(v * math.pi) + .01 * math.sin(u * 61) * math.sin(v * 9 + u * 13)
            if v < .2: z += (.2 - v) * .25            # rising up the back wall
            verts.append((x, y, z))
    for j in range(ny):
        for i in range(nx):
            a = j * (nx + 1) + i
            faces.append((a, a + 1, a + nx + 2, a + nx + 1))
    o = mesh_from('Tissue', verts, faces)
    modifier(o, 'SOLIDIFY', thickness=.003)
    for poly in o.data.polygons: poly.use_smooth = True
    return assign(o, TISSUE)
tissue()

# the lid: a telescoping cover, open underneath, with a paper label and a printed rule
LX, LY, LZ = BX + .06, BY + .06, .2
lid = empty('Lid', (0, 0, BZ - .12))
lid_shell = cube('LidShell', (LX, LY, LZ), (0, 0, LZ / 2), BOARD)
lcut = cube('LidCut', (LX - .04, LY - .04, LZ), (0, 0, LZ / 2 - .022))
hollow(lid_shell, lcut, BOARD)
finish_mods(lid_shell, .01)
lid_shell.parent = lid; lcut.parent = lid
# the label, pasted on a little off centre toward the handle end, the way a shop would
lab = cube('Label', (1.55, .5, .004), (-.55, 0, LZ + .002), LABEL); lab.parent = lid
for i, (w, h, line) in enumerate([(1.47, .42, .008), (1.41, .36, .003)]):
    fr = frame_mesh(f'LabelRule{i}', w, h, line, LZ + .0045); assign(fr, INK); fr.parent = lid
    fr.location.x = -.55
    modifier(fr, 'SOLIDIFY', thickness=.0008, offset=1)
t1 = text_mesh('LabelName', "ALDERWICK'S", font='caps', size=.17, depth=.0012, bevel=.0001)
t1.location = (-.55, .045, LZ + .0045); assign(t1, INK); t1.parent = lid
t2 = text_mesh('LabelLine', 'WANDWRIGHTS  ·  LANTERN ROW', font='caps', size=.055, depth=.001, bevel=.00008)
t2.location = (-.55, -.085, LZ + .0045); assign(t2, INK); t2.parent = lid
t3 = text_mesh('LabelNo', V['no'], font='serif', size=.1, depth=.001, bevel=.00008)
t3.location = (.7, 0, LZ + .0015); assign(t3, METAL); t3.parent = lid
# a thin printed band at each end of the lid
for sx in (-1, 1):
    b = cube(f'LidBand{sx}', (.025, LY + .004, LZ + .004), (sx * (LX / 2 - .16), 0, LZ / 2 + .001), METAL); b.parent = lid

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
    if V['carve'] == 'rings':              # three raised beads along the grip
        for c in (.42, .57, .72): r += .008 * math.exp(-((x - c) / .009) ** 2)
    c0, c1 = .055, .03
    if x < c0: r *= math.sqrt(max(0, 1 - ((c0 - x) / c0) ** 2))
    if x > L - c1: r *= math.sqrt(max(0, 1 - ((x - (L - c1)) / c1) ** 2))
    return r

def carve(x, th):
    if not .345 < x < .79: return 0
    win = min(1, (x - .345) / .03, (.79 - x) / .03)
    kind = V['carve']
    if kind == 'spiral':                   # three fine spiral grooves
        return .011 * win * max(0, math.cos(3 * th - x * 2 * math.pi / .16)) ** 8
    if kind == 'twist':                    # a slow two-strand rope twist
        return .014 * win * (.5 + .5 * math.cos(2 * th - x * 2 * math.pi / .3)) ** 2
    if kind == 'facets':                   # an eight-sided grip
        r = profile(x); a = (th % (math.pi / 4)) - math.pi / 8
        return win * r * (1 - math.cos(math.pi / 8) / max(.5, math.cos(a)))
    return 0

def lathe(name, L, prof, cut=None, steps=1100, seg=72, x0=0.0):
    verts, faces = [(x0 - L / 2, 0, 0)], []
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

wand = empty('Wand', (0, 0, CZ - .05 + .078))
shaft = lathe('WandWood', L, profile, carve, seg=96 if V['carve'] == 'facets' else 72); assign(shaft, WOOD); shaft.parent = wand
def band_prof(x):
    r = .078 + .006 * math.exp(-((x - .012) / .006) ** 2) + .006 * math.exp(-((x - .088) / .006) ** 2)
    return r * math.sqrt(max(0, min(1, x / .004, (.1 - x) / .004)))
band = lathe('WandBand', .1, band_prof, None, steps=120, seg=72, x0=-L / 2 + 1.0); assign(band, METAL); band.parent = wand
cap = lathe('WandCap', .03, lambda x: .06 * math.sqrt(max(0, 1 - ((.03 - x) / .03) ** 2)) * min(1, (.03 - x) / .004 + .2), None, steps=40, seg=72, x0=-L / 2 - .006)
assign(cap, METAL); cap.parent = wand

TIP = Vector((L / 2 + .004, 0, 0))
tip_mark = empty('TipMark', TIP, wand)

# the glint: a small bright point that runs from the band to the tip, and the light it throws
glint_m, glint_em = halo('Glint', (1.0, .86, .6), 0.0)
bpy.ops.mesh.primitive_uv_sphere_add(radius=.07, segments=32, ring_count=16, location=(0, 0, 0))
glint = bpy.context.object; glint.name = 'Glint'; assign(glint, glint_m); smooth(glint); glint.parent = wand
for attr in ('visible_shadow', 'visible_diffuse', 'visible_glossy', 'visible_transmission', 'visible_volume_scatter'):
    if hasattr(glint, attr): setattr(glint, attr, False)
gl = bpy.data.lights.new('GlintLight', 'POINT'); gl.energy = 0; gl.color = (1.0, .85, .6); gl.shadow_soft_size = .02
glint_light = link(bpy.data.objects.new('GlintLight', gl), wand)
ember_m, ember_em = halo('TipGlow', (1.0, .7, .35), 0.0)
bpy.ops.mesh.primitive_uv_sphere_add(radius=.065, segments=32, ring_count=16, location=TIP)
ember = bpy.context.object; ember.name = 'TipGlow'; assign(ember, ember_m); smooth(ember); ember.parent = wand
for attr in ('visible_shadow', 'visible_diffuse', 'visible_glossy', 'visible_transmission', 'visible_volume_scatter'):
    if hasattr(ember, attr): setattr(ember, attr, False)

# ---------- turn it all across the frame ----------
for o in list(S.collection.objects):
    if o is not root and o.parent is None and o.type != 'CAMERA' and o.type != 'LIGHT':
        o.parent = root
root.rotation_euler = (0, 0, math.radians(24))

# ---------- the counter's shadow catcher, camera and light ----------
bpy.ops.mesh.primitive_plane_add(size=30, location=(0, 0, 0))
ground = bpy.context.object; ground.name = 'ShadowCatcher'; ground.is_shadow_catcher = True

ELEV = math.radians(40)
D = 6.8
tgt = Vector((-.12, .45, .2))
cam = camera(tgt + Vector((0, -math.cos(ELEV), math.sin(ELEV))) * D, tgt, lens=50)
studio(center=(0, 0, .3), scale=1.7, key=.22, rim=.7, fill=.25)
# a warm lamp above the counter, as in the shop
area_light('Lamp', (-.8, -.9, 4.0), (0, .2, 0), 150, (1.0, .74, .45), size=1.4)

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
key(lid, 7, (0, 0, z0), (0, 0, 0))
key(lid, 11, (0, 0, z0 + .04), (0, 0, 0))
key(lid, 20, (0, .25, z0 + .5), (-6, 1, 0))
key(lid, 30, (.25, 1.25, .45), (-3, 0, 7))
key(lid, 36, (.3, 1.3, .015), (0, 0, 9))           # set down on the counter beside the box, a little askew
key(lid, 75, (.3, 1.3, .015), (0, 0, 9))

w0 = wand.location.copy()
key(wand, 1, w0, (0, 0, 0))
key(wand, 30, w0, (0, 0, 0))
key(wand, 44, w0 + Vector((0, 0, .2)), (0, -3.5, 0))
key(wand, 56, w0 + Vector((0, -.03, .26)), (6, -4.5, 0))
key(wand, 75, w0 + Vector((0, -.03, .28)), (6.5, -4.8, 0))
ease(wand); ease(lid)

def keyval(sock, pts):
    for f, v in pts:
        sock.default_value = v; sock.keyframe_insert('default_value', frame=f)
# the glint travels from just past the band to the tip, along the top of the wand
x_from, x_to = -L / 2 + 1.12, L / 2 - .02
for f, x in [(1, x_from), (50, x_from), (66, x_to), (75, x_to)]:
    r = profile(x + L / 2) + .006
    glint.location = (x, 0, r); glint.keyframe_insert('location', frame=f)
    glint_light.location = (x, -.05, r + .09); glint_light.keyframe_insert('location', frame=f)
for o in (glint, glint_light):
    if o.animation_data and o.animation_data.action:
        try:
            for fc in o.animation_data.action.fcurves:
                for kp in fc.keyframe_points: kp.interpolation = 'LINEAR'
        except AttributeError:
            pass
keyval(glint_em.inputs['Strength'], [(1, 0), (49, 0), (53, 5.5), (64, 5.5), (69, 0), (75, 0)])
for f, v in [(1, 0), (49, 0), (53, 3), (64, 3), (69, 0)]:
    gl.energy = v; gl.keyframe_insert('energy', frame=f)
keyval(ember_em.inputs['Strength'], [(1, 0), (64, 0), (68, 4.0), (75, 2.2)])

# ---------- where the tip is, for the game's sparkles ----------
if A.get('save'):
    S.frame_start, S.frame_end = 1, 75
    S.render.resolution_x = S.render.resolution_y = 900
    S.frame_set(75)
    from bpy_extras.object_utils import world_to_camera_view
    p = world_to_camera_view(S, S.camera, tip_mark.matrix_world.translation)
    info = {'size': [900, 900], 'fps': 30, 'tip': [round(p.x, 4), round(1 - p.y, 4)], 'from': round(50 / 30, 2)}
    with open(os.path.join(HERE, '..', 'media', 'wandbox.json'), 'w') as f: json.dump(info, f)
    print('WANDBOX', info)
    S.frame_set(1)

finish('box-' + WOOD_KIND, (1, 75), (900, 900), preview_frame=75)
