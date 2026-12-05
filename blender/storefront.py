"""Alderwick's Wands, from the street: a narrow, crooked, timber-framed shop on Lantern Row on a snowy
Yuletide night. Its green door swings open, warm light floods out over the snow, and we glide inside.

    blender -b --factory-startup -P blender/storefront.py -- --save            (writes out/storefront.blend and media/storefront.json)
    blender -b --factory-startup -P blender/storefront.py -- --preview p.png --frame 1 [--pct 50 --samples 48]

1600x900, 30 fps, opaque (a real night sky and street).
  frame    1      the hero still, held by the game until the player steps inside
  frames  10-45   the door swings inward and golden light pours out onto the snow
  frames  35-100  the camera glides up to the door and through it, into a warm cream-gold glow that the game
                  cross-fades into the shop's interior

An original design (no other shop's front is copied): one wide bow window of diamond leaded panes, a deep
bottle-green arched door with a holly wreath and a brass bell, an iron bracket sign, jettied upper storeys
leaning a little, a steep snow-laden gable, pale stone neighbours.
"""
import os, sys, random, json
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from lib import *

random.seed(11)
bpy.context.preferences.edit.keyframe_new_handle_type = 'AUTO_CLAMPED'
s = reset()
s.render.film_transparent = False
s.cycles.samples = 144
s.cycles.max_bounces = 6
s.cycles.transmission_bounces = 4
s.cycles.transparent_max_bounces = 4
s.cycles.sample_clamp_indirect = 6.0

DOOR_X0, DOOR_X1, DOOR_SPRING = .2, 1.3, 2.15       # the door opening: left, right, where the arch springs
DOOR_C, DOOR_R = (DOOR_X0 + DOOR_X1) / 2, (DOOR_X1 - DOOR_X0) / 2
BOW_CX, BOW_HW = -2.35, 1.75                         # the bow window's centre and half-width
FRONT = 4.3                                           # the shop runs from -FRONT to +FRONT
GABLE_Z, GABLE_H = 4.85, 2.3
CAM = (.45, -6.6, .55, 21.2, 0.0, 16.0)                 # frame 1: x, y, z, tilt up, turn, lens (mm)                          # where the gable starts, and how high it rises

# ---------- node helpers ----------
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
    A = [x for x in n.inputs if x.name == 'A' and x.type == 'RGBA'][0]
    B = [x for x in n.inputs if x.name == 'B' and x.type == 'RGBA'][0]
    if isinstance(fac, (int, float)): fa.default_value = fac
    else: L(m, fac, fa)
    for sock, v in ((A, a), (B, b)):
        if isinstance(v, tuple): sock.default_value = (*v, 1) if len(v) == 3 else v
        else: L(m, v, sock)
    return [x for x in n.outputs if x.type == 'RGBA'][0]

def ramp(m, v, stops):
    n = m.node_tree.nodes.new('ShaderNodeValToRGB')
    L(m, v, n.inputs['Fac'])
    els = n.color_ramp.elements
    while len(els) > len(stops): els.remove(els[-1])
    while len(els) < len(stops): els.new(0)
    for e, (pos, col) in zip(els, stops):
        e.position = pos; e.color = (*col, 1) if len(col) == 3 else col
    return n.outputs['Color']

def P(m): return m.node_tree.nodes['Principled BSDF']

def obj_coords(m):
    return N(m, 'ShaderNodeTexCoord').outputs['Object']

def bump_from(m, height, strength=.3, dist=.01):
    b = N(m, 'ShaderNodeBump'); b.inputs['Strength'].default_value = strength; b.inputs['Distance'].default_value = dist
    L(m, height, b.inputs['Height']); L(m, b.outputs['Normal'], P(m).inputs['Normal'])

# ---------- materials ----------
def oak(name='Dark oak', base=(.09, .05, .028)):
    m = mat(name, base, .55, specular_ior_level=.35, coat=.08, coat_roughness=.4)
    tc = N(m, 'ShaderNodeTexCoord')
    mp = N(m, 'ShaderNodeMapping'); mp.inputs['Scale'].default_value = (1, 1, 14)
    L(m, tc.outputs['Object'], mp.inputs['Vector'])
    w = N(m, 'ShaderNodeTexWave', Scale=6.0, Distortion=7.0, Detail=4.0); w.wave_type = 'BANDS'; w.bands_direction = 'Z'
    L(m, mp.outputs['Vector'], w.inputs['Vector'])
    nz = N(m, 'ShaderNodeTexNoise', Scale=30.0, Detail=8.0)
    L(m, tc.outputs['Object'], nz.inputs['Vector'])
    f = M(m, 'MULTIPLY', w.outputs['Fac'], .5); f = M(m, 'ADD', f, M(m, 'MULTIPLY', nz.outputs['Fac'], .5))
    L(m, mixc(m, f, tuple(c * .55 for c in base), tuple(c * 1.6 for c in base)), P(m).inputs['Base Color'])
    bump_from(m, f, .25, .004)
    return m

def plaster():
    m = mat('Plaster', (.74, .66, .52), .85)
    nz = N(m, 'ShaderNodeTexNoise', Scale=4.0, Detail=10.0, Roughness=.65)
    L(m, obj_coords(m), nz.inputs['Vector'])
    L(m, ramp(m, nz.outputs['Fac'], [(.35, (.56, .48, .37)), (.7, (.8, .73, .6))]), P(m).inputs['Base Color'])
    bump_from(m, nz.outputs['Fac'], .25, .02)
    return m

def stone(name, c1, c2, scale=2.2, row=.32, width=.7):
    m = mat(name, c1, .82)
    b = N(m, 'ShaderNodeTexBrick'); b.offset = .5
    b.inputs['Color1'].default_value = (*c1, 1); b.inputs['Color2'].default_value = (*c2, 1)
    b.inputs['Mortar'].default_value = (c1[0] * .7, c1[1] * .7, c1[2] * .7, 1)
    b.inputs['Scale'].default_value = scale; b.inputs['Mortar Size'].default_value = .012
    b.inputs['Brick Width'].default_value = width; b.inputs['Row Height'].default_value = row
    tc = N(m, 'ShaderNodeTexCoord'); mp = N(m, 'ShaderNodeMapping')
    mp.inputs['Rotation'].default_value = (math.radians(90), 0, 0)          # bricks in the x-z plane
    L(m, tc.outputs['Object'], mp.inputs['Vector']); L(m, mp.outputs['Vector'], b.inputs['Vector'])
    nz = N(m, 'ShaderNodeTexNoise', Scale=9.0, Detail=10.0)
    L(m, tc.outputs['Object'], nz.inputs['Vector'])
    col = mixc(m, M(m, 'MULTIPLY', nz.outputs['Fac'], .35), b.outputs['Color'], (c2[0] * .8, c2[1] * .8, c2[2] * .78))
    L(m, col, P(m).inputs['Base Color'])
    h = M(m, 'ADD', b.outputs['Fac'], M(m, 'MULTIPLY', nz.outputs['Fac'], .25))
    bump_from(m, h, .45, .02)
    return m

def snow():
    m = mat('Snow', (.86, .9, .98), .45, subsurface=.35, specular_ior_level=.6)
    P(m).inputs['Subsurface Radius'].default_value = (.5, .6, .9)
    try: P(m).inputs['Subsurface Scale'].default_value = .08
    except KeyError: pass
    nz = N(m, 'ShaderNodeTexNoise', Scale=60.0, Detail=6.0)
    L(m, obj_coords(m), nz.inputs['Vector'])
    vo = N(m, 'ShaderNodeTexVoronoi', Scale=900.0)                          # the glitter of crystals
    L(m, obj_coords(m), vo.inputs['Vector'])
    glint = M(m, 'LESS_THAN', vo.outputs['Distance'], .05)
    L(m, M(m, 'SUBTRACT', .5, M(m, 'MULTIPLY', glint, .45)), P(m).inputs['Roughness'])
    bump_from(m, nz.outputs['Fac'], .3, .01)
    return m

def paint(name, c, rough=.32):
    m = mat(name, c, rough, coat=.35, coat_roughness=.18)
    nz = N(m, 'ShaderNodeTexNoise', Scale=25.0, Detail=6.0)
    L(m, obj_coords(m), nz.inputs['Vector'])
    L(m, mixc(m, M(m, 'MULTIPLY', nz.outputs['Fac'], .4), c, tuple(x * .6 for x in c)), P(m).inputs['Base Color'])
    bump_from(m, nz.outputs['Fac'], .08, .003)
    return m

def iron():
    m = mat('Iron', (.035, .035, .04), .45, 1.0)
    nz = N(m, 'ShaderNodeTexNoise', Scale=40.0, Detail=8.0)
    L(m, obj_coords(m), nz.inputs['Vector'])
    L(m, map_r(m, nz.outputs['Fac'], .3, .7, .35, .7), P(m).inputs['Roughness'])
    return m

def map_r(m, v, f0, f1, t0, t1):
    n = m.node_tree.nodes.new('ShaderNodeMapRange'); L(m, v, n.inputs['Value'])
    n.inputs['From Min'].default_value = f0; n.inputs['From Max'].default_value = f1
    n.inputs['To Min'].default_value = t0; n.inputs['To Max'].default_value = t1
    return n.outputs['Result']

def brass():
    m = mat('Brass', (.95, .7, .36), .28, 1.0)
    nz = N(m, 'ShaderNodeTexNoise', Scale=30.0, Detail=6.0)
    L(m, obj_coords(m), nz.inputs['Vector'])
    L(m, map_r(m, nz.outputs['Fac'], .3, .7, .18, .45), P(m).inputs['Roughness'])
    return m

def emit(name, c, strength):
    m = bpy.data.materials.new(name); m.use_nodes = True
    nt = m.node_tree; nt.nodes.clear()
    e = nt.nodes.new('ShaderNodeEmission'); e.inputs['Color'].default_value = (*c, 1); e.inputs['Strength'].default_value = strength
    o = nt.nodes.new('ShaderNodeOutputMaterial'); nt.links.new(e.outputs[0], o.inputs[0])
    return m

def leaded(name, glow=(1.0, .62, .26), glow_strength=.18, k=(11.0, 7.5), opaque=None, thin=False):
    """Diamond leaded glass: lead cames on a lattice; between them old glass with a warm glow from inside.
    opaque: a colour for glass you cannot see through (a curtained upstairs window)."""
    m = bpy.data.materials.new(name); m.use_nodes = True
    nt = m.node_tree; nt.nodes.clear()
    out = nt.nodes.new('ShaderNodeOutputMaterial')
    tc = nt.nodes.new('ShaderNodeTexCoord'); sep = nt.nodes.new('ShaderNodeSeparateXYZ')
    nt.links.new(tc.outputs['Object'], sep.inputs[0])
    x = M(m, 'MULTIPLY', sep.outputs['X'], k[0]); z = M(m, 'MULTIPLY', sep.outputs['Z'], k[1])
    a = M(m, 'FRACT', M(m, 'ADD', x, z)); b = M(m, 'FRACT', M(m, 'SUBTRACT', x, z))
    edge = lambda f: M(m, 'MINIMUM', f, M(m, 'SUBTRACT', 1.0, f))
    lead = M(m, 'LESS_THAN', M(m, 'MINIMUM', edge(a), edge(b)), .045)
    glass = nt.nodes.new('ShaderNodeBsdfPrincipled')
    glass.inputs['Base Color'].default_value = (1, .86, .62, 1)
    glass.inputs['Roughness'].default_value = .02 if thin else .12
    nz = N(m, 'ShaderNodeTexNoise', Scale=7.0, Detail=4.0)                  # old glass: uneven, a little bubbled
    nt.links.new(tc.outputs['Object'], nz.inputs['Vector'])
    bmp = N(m, 'ShaderNodeBump', Strength=.12 if thin else .35, Distance=.01); nt.links.new(nz.outputs['Fac'], bmp.inputs['Height'])
    nt.links.new(bmp.outputs['Normal'], glass.inputs['Normal'])
    if opaque is None:
        glass.inputs['Transmission Weight'].default_value = 1.0
        glass.inputs['IOR'].default_value = 1.0 if thin else 1.2
    else:
        glass.inputs['Base Color'].default_value = (*opaque, 1)
    glass.inputs['Emission Color'].default_value = (*glow, 1)
    es = M(m, 'MULTIPLY', glow_strength, map_r(m, nz.outputs['Fac'], .3, .7, .6, 1.3))
    nt.links.new(es, glass.inputs['Emission Strength'])
    came = nt.nodes.new('ShaderNodeBsdfPrincipled')
    came.inputs['Base Color'].default_value = (.03, .03, .032, 1); came.inputs['Metallic'].default_value = .8; came.inputs['Roughness'].default_value = .5
    mix = nt.nodes.new('ShaderNodeMixShader')
    nt.links.new(lead, mix.inputs['Fac']); nt.links.new(glass.outputs[0], mix.inputs[1]); nt.links.new(came.outputs[0], mix.inputs[2])
    nt.links.new(mix.outputs[0], out.inputs[0])
    return m

def curtained(name, glow=(1.0, .42, .14), strength=.9):
    """A lamplit room seen through drawn curtains: deep red folds glowing from behind, leaded panes in front."""
    m = leaded(name, glow, strength, (6.0, 4.2), (.3, .07, .03))
    nt = m.node_tree
    glass = [n for n in nt.nodes if n.type == 'BSDF_PRINCIPLED' and n.inputs['Transmission Weight'].default_value == 0 and n.inputs['Roughness'].default_value < .2][0]
    tc = nt.nodes.new('ShaderNodeTexCoord')
    w = N(m, 'ShaderNodeTexWave', Scale=9.0, Distortion=1.5, Detail=2.0); w.wave_type = 'BANDS'; w.bands_direction = 'X'
    nt.links.new(tc.outputs['Object'], w.inputs['Vector'])
    folds = map_r(m, w.outputs['Fac'], 0, 1, .25, 1.0)
    es = M(m, 'MULTIPLY', folds, strength)
    nt.links.new(es, glass.inputs['Emission Strength'])
    return m

def cobbles():
    m = mat('Cobbles', (.05, .045, .04), .4, specular_ior_level=.6)
    tc = N(m, 'ShaderNodeTexCoord')
    vo = N(m, 'ShaderNodeTexVoronoi', Scale=5.5); vo.feature = 'DISTANCE_TO_EDGE'
    mp = N(m, 'ShaderNodeMapping'); mp.inputs['Scale'].default_value = (1.0, 1.35, 1.0)
    L(m, tc.outputs['Object'], mp.inputs['Vector']); L(m, mp.outputs['Vector'], vo.inputs['Vector'])
    gap = M(m, 'LESS_THAN', vo.outputs['Distance'], .06)
    vc = N(m, 'ShaderNodeTexVoronoi', Scale=5.5); L(m, mp.outputs['Vector'], vc.inputs['Vector'])
    stonecol = ramp(m, vc.outputs['Color'], [(.0, (.04, .038, .036)), (1.0, (.11, .095, .08))])
    wet = N(m, 'ShaderNodeTexNoise', Scale=.6, Detail=4.0); L(m, tc.outputs['Object'], wet.inputs['Vector'])
    puddle = map_r(m, wet.outputs['Fac'], .45, .62, 0, 1)
    # snow lying in the gaps and in drifts towards the walls
    sep = N(m, 'ShaderNodeSeparateXYZ'); L(m, tc.outputs['Object'], sep.inputs[0])
    nz = N(m, 'ShaderNodeTexNoise', Scale=1.6, Detail=8.0); L(m, tc.outputs['Object'], nz.inputs['Vector'])
    near_wall = map_r(m, sep.outputs['Y'], -4.5, -1.0, 0, 1)
    snowy = M(m, 'GREATER_THAN', M(m, 'ADD', M(m, 'MULTIPLY', near_wall, .3), M(m, 'MULTIPLY', nz.outputs['Fac'], .8)), .2)
    snowy = M(m, 'MAXIMUM', M(m, 'MULTIPLY', gap, M(m, 'GREATER_THAN', nz.outputs['Fac'], .44)), snowy)
    path = map_r(m, M(m, 'ADD', M(m, 'ABSOLUTE', M(m, 'SUBTRACT', sep.outputs['X'], DOOR_C)), M(m, 'MULTIPLY', nz.outputs['Fac'], .5)), .7, 1.05, 1, 0)
    snowy = M(m, 'MULTIPLY', snowy, M(m, 'SUBTRACT', 1.0, M(m, 'MULTIPLY', path, .9)))
    snowy = M(m, 'MULTIPLY', snowy, M(m, 'SUBTRACT', 1.0, M(m, 'MULTIPLY', puddle, .6)))
    col = mixc(m, gap, stonecol, (.02, .02, .02))
    col = mixc(m, snowy, col, (.78, .82, .9))
    L(m, col, P(m).inputs['Base Color'])
    rough = M(m, 'SUBTRACT', .42, M(m, 'MULTIPLY', puddle, .38))
    rough = M(m, 'ADD', rough, M(m, 'MULTIPLY', snowy, .15))
    L(m, rough, P(m).inputs['Roughness'])
    h = M(m, 'ADD', M(m, 'MULTIPLY', M(m, 'SUBTRACT', 1.0, gap), M(m, 'SUBTRACT', 1.0, puddle)), M(m, 'MULTIPLY', snowy, .6))
    bump_from(m, h, .5, .03)
    return m

def slates():
    m = mat('Slates', (.05, .05, .06), .55)
    b = N(m, 'ShaderNodeTexBrick'); b.offset = .5
    b.inputs['Color1'].default_value = (.05, .05, .06, 1); b.inputs['Color2'].default_value = (.08, .075, .085, 1)
    b.inputs['Mortar'].default_value = (.01, .01, .012, 1)
    b.inputs['Scale'].default_value = 4.0; b.inputs['Brick Width'].default_value = .4; b.inputs['Row Height'].default_value = .2
    L(m, obj_coords(m), b.inputs['Vector']); L(m, b.outputs['Color'], P(m).inputs['Base Color'])
    bump_from(m, b.outputs['Fac'], .4, .02)
    return m

MAT = dict(oak=oak(), oak2=oak('Weathered oak', (.13, .085, .05)), plaster=plaster(), snow=snow(),
           green=paint('Bottle green', (.012, .075, .035)), iron=iron(), brass=brass(),
           stoneL=stone('Pale stone', (.4, .385, .36), (.46, .44, .41)), stoneR=stone('Pale stone 2', (.43, .41, .38), (.37, .355, .33), 1.8, .28, .55),
           cobbles=cobbles(), slates=slates(),
           window=leaded('Bow window glass', glow_strength=.06, k=(8.5, 5.8), thin=True),
           fanlight=leaded('Door fanlight', (1.0, .6, .25), 2.4, (14.0, 9.0), (.95, .7, .4)), upstairs=curtained('Curtained window'), attic=curtained('Attic window', (1.0, .6, .28), 1.6),
           dark_window=leaded('Dark window', (.3, .4, .7), .02, (9.0, 6.0), (.02, .025, .04)),
           flame=emit('Lantern flame', (1.0, .62, .25), 18.0), bulb=emit('Garland bulb', (1.0, .72, .38), 30.0),
           holly=mat('Holly', (.01, .08, .025), .25, coat=.5), berry=mat('Berry', (.45, .01, .015), .2, coat=.6),
           ribbon=mat('Ribbon velvet', (.32, .01, .02), .7, sheen=.6), pine=mat('Pine', (.015, .07, .03), .7),
           sign=paint('Sign board', (.045, .1, .06), .4), gilt=mat('Gilt', (1.0, .78, .38), .25, 1.0),
           box1=mat('Box', (.16, .09, .05), .6), box2=mat('Box 2', (.2, .025, .025), .55), box3=mat('Box 3', (.025, .045, .11), .55),
           label=mat('Label', (.42, .34, .2), .7), wallin=plaster())
MAT['wallin'].name = 'Inner plaster'

# ---------- geometry helpers ----------
def block(name, x0, x1, y0, y1, z0, z1, m, bevel=.01, parent=None):
    v = [(x0, y0, z0), (x1, y0, z0), (x1, y1, z0), (x0, y1, z0), (x0, y0, z1), (x1, y0, z1), (x1, y1, z1), (x0, y1, z1)]
    f = [(0, 3, 2, 1), (4, 5, 6, 7), (0, 1, 5, 4), (1, 2, 6, 5), (2, 3, 7, 6), (3, 0, 4, 7)]
    o = mesh_from(name, v, f); assign(o, m)
    if bevel: modifier(o, 'BEVEL', width=bevel, segments=2, limit_method='ANGLE')
    if parent: o.parent = parent
    return o

def prism(name, pts, y0, y1, m, bevel=.008, parent=None):
    """A flat shape drawn in x-z (pts), given thickness from y0 to y1."""
    n = len(pts)
    v = [(x, y0, z) for x, z in pts] + [(x, y1, z) for x, z in pts]
    f = [tuple(range(n))[::-1], tuple(range(n, 2 * n))] + [(i, (i + 1) % n, n + (i + 1) % n, n + i) for i in range(n)]
    o = mesh_from(name, v, f); assign(o, m)
    if bevel: modifier(o, 'BEVEL', width=bevel, segments=2, limit_method='ANGLE')
    if parent: o.parent = parent
    return o

def quad(name, p0, p1, p2, p3, m, parent=None):
    o = mesh_from(name, [p0, p1, p2, p3], [(0, 1, 2, 3)]); assign(o, m)
    if parent: o.parent = parent
    return o

def arc(cx, cz, r, a0, a1, n=24):
    return [(cx + r * math.cos(a0 + (a1 - a0) * i / n), cz + r * math.sin(a0 + (a1 - a0) * i / n)) for i in range(n + 1)]

def snowcap(name, x0, x1, y0, y1, z, h=.06, m=None, parent=None, droop=True):
    """A soft cushion of snow lying on a ledge."""
    bpy.ops.mesh.primitive_cube_add(size=1)
    o = bpy.context.active_object; o.name = name
    o.scale = ((x1 - x0) / 2 + .015, (y1 - y0) / 2 + .02, h / 2)
    o.location = ((x0 + x1) / 2, (y0 + y1) / 2, z + h / 2 - .005)
    bpy.ops.object.transform_apply(scale=True)
    modifier(o, 'SUBSURF', levels=2, render_levels=3)
    tex = bpy.data.textures.new(name + ' lumps', 'CLOUDS'); tex.noise_scale = .12
    d = modifier(o, 'DISPLACE', strength=h * .45, texture=tex)
    smooth(o); assign(o, m or MAT['snow'])
    if parent: o.parent = parent
    return o

def cyl(name, r, h, loc, m, rot=(0, 0, 0), verts=24, r2=None):
    if r2 is None:
        bpy.ops.mesh.primitive_cylinder_add(radius=r, depth=h, vertices=verts, location=loc, rotation=[math.radians(a) for a in rot])
    else:
        bpy.ops.mesh.primitive_cone_add(radius1=r, radius2=r2, depth=h, vertices=verts, location=loc, rotation=[math.radians(a) for a in rot])
    o = bpy.context.active_object; o.name = name; smooth(o); assign(o, m)
    return o

def sphere(name, r, loc, m, seg=16):
    bpy.ops.mesh.primitive_uv_sphere_add(radius=r, location=loc, segments=seg, ring_count=seg // 2)
    o = bpy.context.active_object; o.name = name; smooth(o); assign(o, m)
    return o

def point_light(name, loc, energy, color, radius=.05):
    l = bpy.data.lights.new(name, 'POINT'); l.energy = energy; l.color = color; l.shadow_soft_size = radius
    o = bpy.data.objects.new(name, l); bpy.context.scene.collection.objects.link(o); o.location = loc
    o.visible_camera = o.visible_transmission = False                       # light the scene, never show as a blob
    return o

# ---------- the world: a cold, starry night ----------
def night_sky():
    w = s.world; nt = w.node_tree; nt.nodes.clear()
    out = nt.nodes.new('ShaderNodeOutputWorld'); bg = nt.nodes.new('ShaderNodeBackground')
    tc = nt.nodes.new('ShaderNodeTexCoord'); sep = nt.nodes.new('ShaderNodeSeparateXYZ')
    nt.links.new(tc.outputs['Generated'], sep.inputs[0])
    rp = nt.nodes.new('ShaderNodeValToRGB'); nt.links.new(sep.outputs['Z'], rp.inputs['Fac'])
    e = rp.color_ramp.elements
    e[0].position = .0; e[0].color = (.035, .07, .19, 1)
    e[1].position = .5; e[1].color = (.004, .012, .07, 1)
    vo = nt.nodes.new('ShaderNodeTexVoronoi'); vo.inputs['Scale'].default_value = 260.0
    nt.links.new(tc.outputs['Generated'], vo.inputs['Vector'])
    lt = nt.nodes.new('ShaderNodeMath'); lt.operation = 'LESS_THAN'; lt.inputs[1].default_value = .035
    nt.links.new(vo.outputs['Distance'], lt.inputs[0])
    bright = nt.nodes.new('ShaderNodeMath'); bright.operation = 'MULTIPLY'; bright.inputs[1].default_value = 3.0
    nt.links.new(lt.outputs[0], bright.inputs[0])
    gate = nt.nodes.new('ShaderNodeMath'); gate.operation = 'GREATER_THAN'; gate.inputs[1].default_value = .12
    nt.links.new(sep.outputs['Z'], gate.inputs[0])
    st = nt.nodes.new('ShaderNodeMath'); st.operation = 'MULTIPLY'
    nt.links.new(bright.outputs[0], st.inputs[0]); nt.links.new(gate.outputs[0], st.inputs[1])
    add = nt.nodes.new('ShaderNodeMix'); add.data_type = 'RGBA'; add.blend_type = 'ADD'
    fa = [x for x in add.inputs if x.name == 'Factor' and x.type == 'VALUE'][0]; nt.links.new(st.outputs[0], fa)
    A = [x for x in add.inputs if x.name == 'A' and x.type == 'RGBA'][0]; B = [x for x in add.inputs if x.name == 'B' and x.type == 'RGBA'][0]
    nt.links.new(rp.outputs['Color'], A); B.default_value = (.8, .85, 1.0, 1)
    nt.links.new([x for x in add.outputs if x.type == 'RGBA'][0], bg.inputs['Color'])
    bg.inputs['Strength'].default_value = 1.0
    nt.links.new(bg.outputs[0], out.inputs[0])
    # the moon, behind and to the left, out of the picture: cool light on the snow and the roofs
    sun = bpy.data.lights.new('Moon', 'SUN'); sun.energy = 1.3; sun.color = (.62, .75, 1.0); sun.angle = math.radians(1.5)
    o = bpy.data.objects.new('Moon', sun); s.collection.objects.link(o)
    o.rotation_euler = (math.radians(-38), 0, math.radians(-18))           # high behind the roofs: rims the snow
    f = bpy.data.lights.new('Moon fill', 'SUN'); f.energy = .12; f.color = (.55, .68, 1.0); f.angle = math.radians(8)
    o = bpy.data.objects.new('Moon fill', f); s.collection.objects.link(o)
    o.rotation_euler = (math.radians(55), 0, math.radians(-160))

# ---------- the street ----------
def street():
    cob = quad('Street', (-16, -24, 0), (16, -24, 0), (16, 8, 0), (-16, 8, 0), MAT['cobbles'])
    modifier(cob, 'SUBSURF', levels=0, render_levels=0)
    # a stone pavement along the shops, a kerb, snow
    pave = stone('Pavement', (.2, .19, .18), (.24, .23, .21), 1.2, .5, .5)
    block('Pavement', -16, 16, -1.7, .6, 0, .12, pave, .01)
    block('Kerb', -16, 16, -1.82, -1.7, 0, .13, MAT['stoneL'], .015)
    for i, (x0, x1) in enumerate(((-16, DOOR_C - .62), (DOOR_C + .62, 16))):
        for j in range(4):                                                  # in pieces, so the lumps stay small
            a = x0 + (x1 - x0) * j / 4; b = x0 + (x1 - x0) * (j + 1) / 4
            snowcap(f'Pavement snow {i}{j}', a - .02, b + .02, -1.78, -.2, .12, .07)
    for i in range(7):                                                      # a few clumps kicked onto the path
        x = DOOR_C + random.uniform(-.55, .55); y = random.uniform(-1.7, -.6)
        snowcap(f'Path clump {i}', x - .08, x + .08, y - .06, y + .06, .12, .03)
    # drifts against the walls
    for x0, x1 in ((-15, -FRONT - .4), (FRONT + .45, 15), (-FRONT, -FRONT + .12), (DOOR_X1 + .25, FRONT)):
        snowcap(f'Wall drift {x0}', x0, x1, -.25, .05, .12, .16)

# ---------- the neighbours: pale stone ----------
def neighbour(side):
    sgn = -1 if side == 'L' else 1
    m = MAT['stoneL'] if side == 'L' else MAT['stoneR']
    x0, x1 = (-15, -FRONT - .02) if side == 'L' else (FRONT + .02, 15)
    y = .35 if side == 'L' else .25
    top = 5.55 if side == 'L' else 5.85
    block(f'{side} house', x0, x1, y, y + 6, 0, top, m, .02)
    block(f'{side} cornice', x0, x1, y - .18, y + .2, top - .25, top - .05, m, .02)
    snowcap(f'{side} cornice snow', x0, x1, y - .2, y + .4, top - .05, .14)
    rf = [(y + .1, top - .05), (y + 3.0, top + 2.2), (y + 3.0, top + 2.4), (y - .1, top + .15)]
    o = mesh_from(f'{side} roof', [(x, a, b) for x in (x0, x1) for a, b in rf], [(0, 1, 2, 3), (4, 7, 6, 5), (0, 4, 5, 1), (1, 5, 6, 2), (2, 6, 7, 3), (3, 7, 4, 0)])
    assign(o, MAT['snow']); modifier(o, 'SUBSURF', levels=1, render_levels=2)
    block(f'{side} plinth', x0, x1, y - .08, y + .1, 0, .55, m, .02)
    xs = [x for x in [x0 + 1.2 + i * 2.1 for i in range(8)] if (side == 'L' and x < x1 - 1.2) or (side == 'R' and x < x1 - .6 and x > x0 + .9)]
    for j, x in enumerate(xs):
        for k, (z0, z1) in enumerate(((1.0, 2.6), (3.5, 4.9)) if side == 'L' else ((1.0, 2.6), (3.6, 5.1))):
            if random.random() < .15: continue
            lit = (side == 'R' and j == 0 and k == 1) or (side == 'L' and j == 2 and k == 0) or (side == 'R' and j == 3 and k == 0)
            block(f'{side} reveal {j}{k}', x - .5, x + .5, y - .02, y + .02, z0 - .05, z1 + .05, MAT['oak'], 0)
            quad(f'{side} glass {j}{k}', (x - .44, y - .04, z0), (x + .44, y - .04, z0), (x + .44, y - .04, z1), (x - .44, y - .04, z1),
                 MAT['upstairs'] if lit else MAT['dark_window'])
            block(f'{side} sill {j}{k}', x - .58, x + .58, y - .2, y + .02, z0 - .14, z0 - .04, m, .01)
            snowcap(f'{side} sill snow {j}{k}', x - .58, x + .58, y - .2, y, z0 - .04, .07)
            block(f'{side} lintel {j}{k}', x - .6, x + .6, y - .06, y + .02, z1 + .05, z1 + .25, m, .01)
            snowcap(f'{side} lintel snow {j}{k}', x - .6, x + .6, y - .06, y, z1 + .25, .04)
            if lit: point_light(f'{side} room light {j}{k}', (x, y + .8, (z0 + z1) / 2), 60, (1, .6, .3), .3)

# ---------- the shop ----------
def bow_window():
    cx, hw, depth = BOW_CX, BOW_HW, .62
    pts = [(cx - hw * math.cos(math.pi * i / 5), -depth * math.sin(math.pi * i / 5)) for i in range(6)]
    z_sill, z_glass0, z_glass1, z_top = .82, .9, 2.55, 2.82
    for i in range(5):
        (ax, ay), (bx, by) = pts[i], pts[i + 1]
        # the panelled stall-riser under the glass
        nx, ny = by - ay, -(bx - ax); ln = math.hypot(nx, ny); nx, ny = nx / ln * .06, ny / ln * .06
        o = mesh_from(f'Stall riser {i}', [(ax, ay, 0), (bx, by, 0), (bx, by, z_sill), (ax, ay, z_sill),
                                           (ax - nx, ay - ny, 0), (bx - nx, by - ny, 0), (bx - nx, by - ny, z_sill), (ax - nx, ay - ny, z_sill)],
                      [(0, 1, 2, 3), (4, 7, 6, 5), (0, 4, 5, 1), (3, 2, 6, 7)])
        assign(o, MAT['green'])
        # leaded glass
        g = mesh_from(f'Bow pane {i}', [(ax, ay + .02, z_glass0), (bx, by + .02, z_glass0), (bx, by + .02, z_glass1), (ax, ay + .02, z_glass1)], [(0, 1, 2, 3)])
        assign(g, MAT['window'])
    # sill, head and the little lead roof on top of the bow, following its curve
    def ring(z0, z1, grow, name, m):
        outer = [(cx - (hw + grow) * math.cos(math.pi * i / 16), -(depth + grow) * math.sin(math.pi * i / 16)) for i in range(17)]
        n = len(outer)
        v = [(x, y, z0) for x, y in outer] + [(x, y, z1) for x, y in outer]
        v += [(cx + hw + .1, .05, z0), (cx - hw - .1, .05, z0), (cx + hw + .1, .05, z1), (cx - hw - .1, .05, z1)]
        b0, b1, t0, t1 = 2 * n, 2 * n + 1, 2 * n + 2, 2 * n + 3
        bottom = list(range(n)) + [b0, b1]
        top = list(range(n, 2 * n)) + [t0, t1]
        faces = [tuple(bottom[::-1]), tuple(top)] + [(i, i + 1, n + i + 1, n + i) for i in range(n - 1)]
        o = mesh_from(name, v, faces); assign(o, m)
        modifier(o, 'BEVEL', width=.01, segments=2, limit_method='ANGLE')
        return o
    ring(z_sill - .06, z_glass0, .06, 'Bow sill', MAT['oak'])
    ring(z_glass1, z_top, .08, 'Bow head', MAT['oak'])
    ring(z_top, z_top + .08, .16, 'Bow cornice', MAT['oak2'])
    # snow on the bow's roof
    cap = ring(z_top + .08, z_top + .2, .14, 'Bow snow', MAT['snow'])
    modifier(cap, 'SUBSURF', levels=1, render_levels=2)
    # mullions at each corner of the bow, and a transom
    for i, (x, y) in enumerate(pts):
        block(f'Mullion {i}', x - .035, x + .035, y - .02, y + .06, z_glass0, z_glass1, MAT['oak'], .006)
    for i in range(5):
        (ax, ay), (bx, by) = pts[i], pts[i + 1]
        o = mesh_from(f'Transom {i}', [(ax, ay - .015, 2.12), (bx, by - .015, 2.12), (bx, by - .015, 2.18), (ax, ay - .015, 2.18)], [(0, 1, 2, 3)])
        assign(o, MAT['oak'])
    # behind the glass: a little lamplit room full of wand boxes
    room_y0, room_y1 = .08, 2.4
    rx0, rx1 = cx - hw - .1, -.12
    block('Window room floor', rx0, rx1, room_y0, room_y1, -.02, .0, MAT['oak2'], 0)
    block('Window room back', rx0, rx1, room_y1, room_y1 + .1, 0, 3.0, MAT['wallin'], 0)
    block('Window room ceiling', rx0, rx1, room_y0, room_y1, 3.0, 3.1, MAT['oak2'], 0)
    block('Window room left', rx0 - .1, rx0, room_y0, room_y1, 0, 3.0, MAT['wallin'], 0)
    block('Window room right', -.12, -.02, room_y0, room_y1, 0, 3.0, MAT['wallin'], 0)
    boxes = [MAT['box1'], MAT['box2'], MAT['box3']]
    def labelled(name, x, y, z, w, h, d, rot=0, m=None):
        """A wand box lying on its side, long way across, with a cream label on the end that faces the street."""
        root = empty(name, (x, y, z)); root.rotation_euler = (0, 0, math.radians(rot))
        block(name + ' box', -w / 2, w / 2, -d / 2, d / 2, 0, h, m or random.choice(boxes), .003, parent=root)
        lw = min(.11, w * .35)
        block(name + ' label', -lw / 2, lw / 2, -d / 2 - .004, -d / 2, h * .2, h * .8, MAT['label'], 0, parent=root)
        return root
    # shelves of boxes on the back wall, ends out, each with its label
    many = [[], [], [], []]
    for r, z in enumerate((.45, .9, 1.35, 1.8, 2.25, 2.7)):
        block(f'Shelf {r}', rx0 + .05, -.2, room_y1 - .38, room_y1, z - .03, z, MAT['oak'], .004)
        x = rx0 + .08
        while x < -.35:
            w = random.uniform(.075, .1); h = random.uniform(.075, .095)
            n = random.randint(2, 4) if random.random() < .85 else 0     # little stacks, the way a wandwright keeps them
            for k in range(n):
                many[random.randrange(3)].append((x, x + w, room_y1 - .36, room_y1 - .02, z + k * h, z + (k + 1) * h - .004))
                many[3].append((x + .015, x + w - .015, room_y1 - .365, room_y1 - .36, z + k * h + .02, z + (k + 1) * h - .025))
            x += w + random.uniform(.004, .02)
    for i, m in enumerate(boxes + [MAT['label']]):                         # one mesh per material: hundreds of boxes stay cheap
        v, f = [], []
        for x0, x1, y0, y1, z0, z1 in many[i]:
            b = len(v)
            v += [(x0, y0, z0), (x1, y0, z0), (x1, y1, z0), (x0, y1, z0), (x0, y0, z1), (x1, y0, z1), (x1, y1, z1), (x0, y1, z1)]
            f += [tuple(b + j for j in q) for q in ((0, 3, 2, 1), (4, 5, 6, 7), (0, 1, 5, 4), (1, 2, 6, 5), (2, 3, 7, 6), (3, 0, 4, 7))]
        o = mesh_from(f'Back boxes {i}', v, f); assign(o, m)
        if i < 3: modifier(o, 'BEVEL', width=.003, segments=2, limit_method='ANGLE')
    # a display stand in the window: two tall stacks of boxes, a fan of open boxes, and an oil lamp
    ST = 1.0
    block('Display stand', cx - hw + .3, cx + hw - .25, .2, .95, 0, ST - .02, MAT['green'], .01)
    block('Display cloth', cx - hw + .28, cx + hw - .23, .18, .97, ST - .02, ST, MAT['ribbon'], .008)
    for sx, n, seed in ((cx - hw + .6, 8, 1), (cx + hw - .55, 10, 2), (cx + hw - .98, 5, 3)):
        for i in range(n):
            labelled(f'Stack {seed} {i}', sx + random.uniform(-.02, .02), .45 + random.uniform(-.02, .02), ST + i * .085,
                     .42, .08, .11, random.uniform(-7, 7))
    for i in range(5):                                                      # open boxes fanned on the cloth
        x = cx - .7 + i * .22
        r = labelled(f'Display box {i}', x, .38 + (i % 2) * .1, ST, .34, .06, .09, random.uniform(-25, 25))
        w = block(f'Display wand {i}', -.15, .15, -.007, .007, .06, .074, MAT['oak2'], .003, parent=r)
    # the oil lamp: brass foot and font, a glass chimney with the flame in it, a green glass shade
    lx, ly = cx - .42, .62
    cyl('Lamp foot', .14, .06, (lx, ly, ST + .03), MAT['brass'])
    cyl('Lamp stem', .04, .34, (lx, ly, ST + .23), MAT['brass'])
    cyl('Lamp font', .13, .16, (lx, ly, ST + .47), MAT['brass'], r2=.08)
    cyl('Lamp chimney', .065, .3, (lx, ly, ST + .7), emit('Lamp glow', (1.0, .7, .36), 4.0), r2=.045)
    shade = cyl('Lamp shade', .3, .2, (lx, ly, ST + .8), mat('Lamp shade glass', (.05, .3, .12), .2, emission=(.15, .7, .3), emission_strength=1.2), r2=.07)
    modifier(shade, 'SOLIDIFY', thickness=.01)
    point_light('Window lamp', (lx, ly - .25, ST + .62), 140, (1.0, .66, .34), .06)
    l = bpy.data.lights.new('Window room light', 'AREA'); l.shape = 'RECTANGLE'; l.size = 3.2; l.size_y = 1.8
    l.energy = 480; l.color = (1.0, .6, .28)
    o = bpy.data.objects.new('Window room light', l); s.collection.objects.link(o); o.location = (cx, 1.1, 2.95)
    o.visible_camera = o.visible_glossy = o.visible_transmission = False
    # the warm spill from the bow onto the snow outside (a light the camera cannot see or see reflected)
    l = bpy.data.lights.new('Bow spill', 'AREA'); l.shape = 'RECTANGLE'; l.size = 3.0; l.size_y = .9
    l.energy = 1100; l.color = (1.0, .58, .25)
    o = bpy.data.objects.new('Bow spill', l); s.collection.objects.link(o)
    o.location = (cx, -1.0, 2.1); o.rotation_euler = (math.radians(-42), 0, 0)
    o.visible_camera = o.visible_glossy = o.visible_transmission = False

def door_and_front():
    # pilaster between the window and the door, the right-hand panelling, fascia
    block('Pilaster L', -FRONT, BOW_CX - BOW_HW - .05, -.08, .1, 0, 2.95, MAT['oak'], .01)
    block('Pilaster mid', BOW_CX + BOW_HW - .05, DOOR_X0 - .14, -.1, .1, 0, 2.95, MAT['oak'], .01)
    block('Pilaster R', FRONT - .12, FRONT, -.1, .1, 0, 2.95, MAT['oak'], .01)
    # the arched door surround
    out_r = DOOR_R + .14
    outer = [(DOOR_X0 - .14, 0)] + arc(DOOR_C, DOOR_SPRING, out_r, math.pi, 0) + [(DOOR_X1 + .14, 0), (DOOR_X1, 0)] + arc(DOOR_C, DOOR_SPRING, DOOR_R, 0, math.pi) + [(DOOR_X0, 0)]
    prism('Door surround', outer, -.12, .12, MAT['oak2'], .012)
    # the wall around the arch, up to the fascia
    spandrel = [(DOOR_X0 - .14, DOOR_SPRING), (DOOR_X0 - .14, 2.95), (DOOR_X1 + .14, 2.95), (DOOR_X1 + .14, DOOR_SPRING)] + arc(DOOR_C, DOOR_SPRING, out_r, 0, math.pi)[1:-1]
    prism('Spandrel', spandrel, -.06, .06, MAT['plaster'], .005)
    # keystone
    prism('Keystone', [(DOOR_C - .09, DOOR_SPRING + out_r - .16), (DOOR_C + .09, DOOR_SPRING + out_r - .16), (DOOR_C + .13, DOOR_SPRING + out_r + .06), (DOOR_C - .13, DOOR_SPRING + out_r + .06)], -.16, .1, MAT['oak2'])
    # right of the door: panelling below, plaster above, a small round window
    xr0 = DOOR_X1 + .14
    block('Right panelling', xr0, FRONT - .12, -.04, .1, 0, 1.0, MAT['green'], .01)
    for i in range(3):
        a = xr0 + .1 + i * (FRONT - .22 - xr0) / 3
        block(f'Panel mould {i}', a, a + (FRONT - .22 - xr0) / 3 - .1, -.07, -.04, .15, .85, MAT['green'], .012)
    block('Right plaster', xr0, FRONT - .12, -.02, .1, 1.0, 2.95, MAT['plaster'], 0)
    RX = (DOOR_X1 + FRONT) / 2 + .15
    ring_pts = arc(RX, 1.95, .4, 0, 2 * math.pi, 32)[:-1]
    prism('Round window frame', ring_pts, -.1, -.02, MAT['oak'], .01)
    o = mesh_from('Round window glass', [(x, -.105, z) for x, z in arc(RX, 1.95, .32, 0, 2 * math.pi, 32)[:-1]], [tuple(range(32))])
    assign(o, MAT['upstairs'])
    snowcap('Round window snow', RX - .32, RX + .32, -.14, -.02, 2.34, .06)
    block('Fascia', -FRONT - .05, FRONT + .05, -.2, .1, 2.95, 3.2, MAT['oak'], .015)
    block('Fascia mould', -FRONT - .08, FRONT + .08, -.26, .1, 3.2, 3.27, MAT['oak2'], .01)
    snowcap('Fascia snow', -FRONT - .08, FRONT + .08, -.26, -.05, 3.27, .09)
    # the step
    block('Door step', DOOR_X0 - .25, DOOR_X1 + .25, -.38, .1, 0, .16, MAT['stoneL'], .015)
    snowcap('Step snow L', DOOR_X0 - .25, DOOR_X0 + .05, -.38, -.05, .16, .05)
    snowcap('Step snow R', DOOR_X1 - .02, DOOR_X1 + .25, -.38, -.05, .16, .05)

    # the door: bottle green, panelled, arched, hinged on the left, opens inward
    hinge = empty('Door hinge', (DOOR_X0 + .01, .02, .16))
    shape = [(0, 0), (DOOR_X1 - DOOR_X0 - .02, 0)] + [(x - DOOR_X0 - .01, z - .16) for x, z in arc(DOOR_C, DOOR_SPRING, DOOR_R - .01, 0, math.pi)][1:-1] + [(0, DOOR_SPRING - .16)]
    leaf = prism('Door', shape, 0, .07, MAT['green'], .006, parent=hinge)
    dw = DOOR_X1 - DOOR_X0 - .02
    for i, (z0, z1) in enumerate(((.15, .85), (1.0, 1.75))):
        for j in range(2):
            x0 = .1 + j * (dw / 2 - .02)
            block(f'Door panel {i}{j}', x0, x0 + dw / 2 - .18, -.025, 0, z0, z1, MAT['green'], .012, parent=hinge)
    # a little arched window in the top of the door, leaded
    win = [(x - DOOR_X0 - .01, z - .16) for x, z in arc(DOOR_C, DOOR_SPRING, DOOR_R - .16, 0, math.pi, 16)]
    o = mesh_from('Door light', [(x, -.012, z) for x, z in win], [tuple(range(len(win)))]); assign(o, MAT['fanlight']); o.parent = hinge
    b = block('Door light bar', dw / 2 - .02, dw / 2 + .02, -.02, 0, DOOR_SPRING - .16, DOOR_SPRING - .16 + DOOR_R - .16, MAT['brass'], .003, parent=hinge)
    # brass: knob, letter plate, kick plate
    k = sphere('Door knob', .045, (dw - .12, -.06, 1.05 - .16 + .0), MAT['brass']); k.parent = hinge; k.location = (dw - .12, -.06, .9)
    block('Letter plate', dw / 2 - .16, dw / 2 + .16, -.03, -.0, .9, .96, MAT['brass'], .004, parent=hinge)
    block('Kick plate', .04, dw - .04, -.012, 0, .0, .1, MAT['brass'], .003, parent=hinge)
    # the holly wreath
    bpy.ops.mesh.primitive_torus_add(major_radius=.2, minor_radius=.05, location=(0, 0, 0))
    wr = bpy.context.active_object; wr.name = 'Wreath'; assign(wr, MAT['pine'])
    wr.rotation_euler = (math.radians(90), 0, 0); wr.parent = hinge; wr.location = (dw / 2, -.09, 1.38)
    for i in range(46):
        a = i / 46 * 2 * math.pi + random.uniform(-.05, .05)
        rr = .2 + random.uniform(-.04, .05)
        lf = sphere(f'Holly {i}', .045, (0, 0, 0), MAT['holly'], 8)
        lf.scale = (1.0, .42, .12)
        lf.rotation_euler = (random.uniform(-.6, .6), random.uniform(-.6, .6), a + random.uniform(-.8, .8))
        lf.parent = hinge; lf.location = (dw / 2 + rr * math.cos(a), -.11 - random.uniform(0, .04), 1.38 + rr * math.sin(a))
    for i in range(14):
        a = random.uniform(0, 2 * math.pi); rr = .2 + random.uniform(-.03, .03)
        be = sphere(f'Berry {i}', .017, (0, 0, 0), MAT['berry'], 10); be.parent = hinge
        be.location = (dw / 2 + rr * math.cos(a), -.15, 1.38 + rr * math.sin(a))
    bow = block('Wreath bow', dw / 2 - .07, dw / 2 + .07, -.17, -.1, 1.13, 1.21, MAT['ribbon'], .02, parent=hinge)
    # the brass bell on a curled bracket at the top of the door frame, inside
    block('Bell bracket', DOOR_X1 - .25, DOOR_X1 - .05, .12, .16, 2.42, 2.45, MAT['iron'], .004)
    cyl('Bell', .055, .08, (DOOR_X1 - .22, .14, 2.36), MAT['brass'], r2=.025)
    # the door swings open, frames 10-45
    key(hinge, 1, rot=(0, 0, 0)); key(hinge, 12, rot=(0, 0, 0)); key(hinge, 45, rot=(0, 0, 102))
    return hinge

def lantern(name, x, z, y=-.22):
    root = empty(name, (x, y, z))
    block(name + ' arm', -.02, .02, 0, .22, .3, .34, MAT['iron'], .004, parent=root)
    cyl(name + ' cap', .13, .12, (0, 0, .3), MAT['iron'], r2=.02).parent = root
    for i, (dx, dy) in enumerate(((-.09, -.09), (.09, -.09), (.09, .09), (-.09, .09))):
        block(f'{name} post {i}', dx - .012, dx + .012, dy - .012, dy + .012, -.02, .24, MAT['iron'], .003, parent=root)
    g = mesh_from(name + ' glass', [(-.09, -.09, 0), (.09, -.09, 0), (.09, -.09, .22), (-.09, -.09, .22)], [(0, 1, 2, 3)])
    gm = mat(name + ' glass m', (1, .9, .8), .05, transmission=1.0); g.data.materials.append(gm); g.parent = root
    block(name + ' base', -.11, .11, -.11, .11, -.06, 0, MAT['iron'], .006, parent=root)
    f = sphere(name + ' flame', .035, (0, 0, .1), MAT['flame']); f.scale = (1, 1, 1.7); f.parent = root
    point_light(name + ' light', (x, y - .03, z + .1), 70, (1.0, .6, .28), .06)
    snowcap(name + ' snow', x - .1, x + .1, y - .1, y + .1, z + .35, .05)
    return root

def bracket_sign():
    root = empty('Sign root', (FRONT - .45, -.32, 4.05))
    root.rotation_euler = (0, 0, math.radians(25))                    # angled towards the street so it can be read
    root.scale = (1.45, 1.45, 1.45)
    block('Sign arm', -.02, .02, -1.35, 0, -.03, .03, MAT['iron'], .005, parent=root)
    # a scroll of iron under the arm
    for i in range(18):
        a = i / 18 * math.pi * 1.6
        c = sphere(f'Sign scroll {i}', .016, (0, 0, 0), MAT['iron'], 8); c.parent = root
        c.location = (0, -.25 - .22 * math.cos(a) * (1 - i / 30), -.2 + .2 * math.sin(a) * (1 - i / 30))
    block('Sign brace', -.015, .015, -.9, -.05, -.32, -.29, MAT['iron'], .004, parent=root)
    board = empty('Sign board root', (0, -.85, -.52), root)
    pts = arc(0, 0, 1, 0, 2 * math.pi, 40)[:-1]
    ov = [(x * .58, z * .36) for x, z in pts]
    b = prism('Sign board', [(x, z) for x, z in ov], -.04, .04, MAT['sign'], .01, parent=board)
    rim = prism('Sign rim', [(x * 1.05, z * 1.08) for x, z in ov], -.03, .03, MAT['gilt'], .006, parent=board)
    b.rotation_euler = rim.rotation_euler = (0, 0, math.radians(90))
    for i, sgn in enumerate((-1, 1)):
        t = text_mesh(f'Sign name {i}', "ALDERWICK'S", 'caps', .15, .006)
        assign(t, MAT['gilt']); t.parent = board
        t.rotation_euler = (math.radians(90), 0, math.radians(90 * sgn)); t.location = (sgn * .045, 0, .07)
        u = text_mesh(f'Sign trade {i}', 'Wandwrights', 'serif', .1, .004)
        assign(u, MAT['gilt']); u.parent = board
        u.rotation_euler = (math.radians(90), 0, math.radians(90 * sgn)); u.location = (sgn * .045, 0, -.1)
        # a carved wand under a crescent moon
        w = block(f'Sign wand {i}', -.004, .004, -.17, .17, -.004, .004, MAT['gilt'], .002, parent=board)
        w.location = (sgn * .046, 0, -.22); w.rotation_euler = (math.radians(-12), 0, 0)
        moon_pts = arc(0, 0, .05, -2.2, 2.2, 14) + [(x * .7 + .018, z * .8) for x, z in arc(0, 0, .05, 2.2, -2.2, 14)]
        mo = prism(f'Sign moon {i}', moon_pts, -.006, .006, MAT['gilt'], .002, parent=board)
        mo.rotation_euler = (0, 0, math.radians(90)); mo.location = (sgn * .046, .14, -.17)
    for sx in (-.35, .35):
        block(f'Sign chain {sx}', -.006, .006, sx - .006, sx + .006, .3, .55, MAT['iron'], .002, parent=board)
    snowcap('Sign snow', -.55, .55, -.05, .05, .36, .05, parent=board).rotation_euler = (0, 0, math.radians(90))
    snowcap('Sign arm snow', -.04, .04, -1.3, -.05, .03, .03, parent=root)
    # the board swings very slightly in the wind
    key(board, 1, rot=(2, 0, 0)); key(board, 50, rot=(-2, 0, 0)); key(board, 100, rot=(2, 0, 0))

def garland():
    """Pine swags across the fascia, threaded with warm little lights."""
    pts = []
    xs = [-FRONT, BOW_CX - .1, -.35, DOOR_X1 + .25, (DOOR_X1 + FRONT) / 2 + .4, FRONT]
    for a, b in zip(xs, xs[1:]):
        for i in range(12):
            t = i / 12; x = a + (b - a) * t
            pts.append((x, -.3, 3.08 - .28 * math.sin(math.pi * t)))
    pts.append((xs[-1], -.3, 3.08))
    cu = bpy.data.curves.new('Garland', 'CURVE'); cu.dimensions = '3D'; cu.bevel_depth = .07; cu.bevel_resolution = 4
    sp = cu.splines.new('POLY'); sp.points.add(len(pts) - 1)
    for p, (x, y, z) in zip(sp.points, pts): p.co = (x, y, z, 1)
    o = bpy.data.objects.new('Garland', cu); s.collection.objects.link(o)
    gm = mat('Garland pine', (.012, .06, .025), .75)
    nz = N(gm, 'ShaderNodeTexNoise', Scale=90.0, Detail=10.0); L(gm, obj_coords(gm), nz.inputs['Vector'])
    L(gm, mixc(gm, nz.outputs['Fac'], (.004, .025, .012), (.03, .11, .045)), P(gm).inputs['Base Color'])
    bump_from(gm, nz.outputs['Fac'], 1.0, .03)
    o.data.materials.append(gm)
    for i, (x, y, z) in enumerate(pts[::2]):
        sphere(f'Garland light {i}', .016, (x + random.uniform(-.03, .03), y - .07, z - .02), MAT['bulb'], 8)
    for i, (x, y, z) in enumerate(pts[1::4]):
        sphere(f'Garland berry {i}', .03, (x, y - .08, z + .03), MAT['berry'], 10)

def upper_floors():
    tw = MAT['oak']
    # first floor, jettied out over the shopfront
    f1 = empty('First floor', (0, 0, 0))
    y = -.32
    block('Jetty beam', -FRONT - .05, FRONT + .05, y - .04, .1, 3.27, 3.45, tw, .012, parent=f1)
    for x in (-4.1, -2.75, -1.4, 0, 1.4, 2.75, 4.1):
        bk = block(f'Corbel {x}', x - .06, x + .06, y, .0, 2.98, 3.27, tw, .01, parent=f1)
    block('First plaster', -FRONT, FRONT, y + .04, y + .2, 3.45, 5.35, MAT['plaster'], 0, parent=f1)
    for x in (-FRONT, -1.62, -.02, 1.58, FRONT - .14):
        block(f'Post 1 {x}', x, x + .14, y, y + .05, 3.45, 5.35, tw, .008, parent=f1)
    block('Rail 1', -FRONT, FRONT, y, y + .05, 4.35, 4.45, tw, .006, parent=f1)
    block('Head 1', -FRONT - .05, FRONT + .05, y - .04, y + .05, 5.3, 5.5, tw, .01, parent=f1)
    for x0, x1, flip in ((-FRONT + .14, -1.62, 1), (1.72, FRONT - .14, -1)):   # braces in the outer bays
        a, b = (x0, 3.45), (x1, 4.35)
        if flip < 0: a, b = (x0, 4.35), (x1, 3.45)
        dx, dz = b[0] - a[0], b[1] - a[1]; l = math.hypot(dx, dz); nx, nz = -dz / l * .06, dx / l * .06
        o = mesh_from(f'Brace {x0}', [(a[0] - nx, y - .01, a[1] - nz), (b[0] - nx, y - .01, b[1] - nz), (b[0] + nx, y - .01, b[1] + nz), (a[0] + nx, y - .01, a[1] + nz)], [(0, 1, 2, 3)])
        modifier(o, 'SOLIDIFY', thickness=.05); assign(o, tw); o.parent = f1
    for i, (x0, x1, lit) in enumerate(((-1.42, -.2, True), (.18, 1.4, False))):
        block(f'Window frame 1{i}', x0 - .08, x1 + .08, y - .06, y + .05, 3.75, 4.95, tw, .01, parent=f1)
        g = mesh_from(f'Window 1{i}', [(x0, y - .065, 3.82), (x1, y - .065, 3.82), (x1, y - .065, 4.88), (x0, y - .065, 4.88)], [(0, 1, 2, 3)])
        assign(g, MAT['upstairs'] if lit else MAT['dark_window']); g.parent = f1
        block(f'Window mullion 1{i}', (x0 + x1) / 2 - .025, (x0 + x1) / 2 + .025, y - .08, y - .05, 3.82, 4.88, tw, .004, parent=f1)
        block(f'Window sill 1{i}', x0 - .14, x1 + .14, y - .2, y + .05, 3.66, 3.76, tw, .01, parent=f1)
        snowcap(f'Window sill snow 1{i}', x0 - .14, x1 + .14, y - .2, y - .05, 3.76, .07, parent=f1)
        if lit: point_light('First floor lamp', ((x0 + x1) / 2, .8, 4.2), 110, (1, .55, .28), .3)
    snowcap('Jetty snow', -FRONT - .05, FRONT + .05, y - .05, y + .05, 5.5, .08, parent=f1)
    sq = (GABLE_Z - 3.45) / (5.5 - 3.45)                                   # squash the storey so the gable sits lower
    f1.scale = (1, 1, sq); f1.location = (0, 0, 3.45 * (1 - sq))

    # the gable, steep, leaning, snow-laden
    gb = empty('Gable', (0, 0, GABLE_Z)); gb.rotation_euler = (math.radians(-1.0), math.radians(1.4), 0)   # leaning, as old houses do
    y = -.48
    apex = (.15, GABLE_H)
    block('Gable jetty', -FRONT - .12, FRONT + .12, y - .06, .1, -.05, .14, tw, .012, parent=gb)
    tri = [(-FRONT - .05, 0), (FRONT + .05, 0), apex]
    prism('Gable plaster', tri, y + .04, y + .2, MAT['plaster'], 0, parent=gb)
    block('Gable sill beam', -FRONT - .12, FRONT + .12, y - .04, y + .05, -.04, .12, tw, .01, parent=gb)
    block('Gable king post', apex[0] - .07, apex[0] + .07, y, y + .05, .12, apex[1] - .05, tw, .006, parent=gb)
    o = mesh_from('Gable window', [(x, y - .065, z) for x, z in arc(apex[0], 1.0, .42, 0, 2 * math.pi, 32)[:-1]], [tuple(range(32))])
    assign(o, MAT['attic']); o.parent = gb
    ring = arc(apex[0], 1.0, .52, 0, 2 * math.pi, 32)[:-1] + arc(apex[0], 1.0, .41, 2 * math.pi, 0, 32)[1:]
    prism('Gable window frame', ring, y - .07, y + .03, tw, .01, parent=gb)
    for k in range(4):                                                    # spokes, like a wheel window
        a = k * math.pi / 4
        o = block(f'Gable spoke {k}', -.42, .42, y - .08, y - .05, -.018, .018, tw, .003, parent=gb)
        o.location = (apex[0], 0, 1.0); o.rotation_euler = (0, a, 0)
    snowcap('Gable window snow', apex[0] - .36, apex[0] + .36, y - .14, y - .04, 1.5, .06, parent=gb)
    # two braces in the gable either side of the window
    for k in (-1, 1):
        o = mesh_from(f'Gable brace {k}', [(k * (FRONT - .45), y - .01, .2), (k * (FRONT - .6), y - .01, .2), (k * .62 + apex[0], y - .01, GABLE_H * .66), (k * .77 + apex[0], y - .01, GABLE_H * .66)], [(0, 1, 2, 3)])
        modifier(o, 'SOLIDIFY', thickness=.04); assign(o, tw); o.parent = gb
    point_light('Attic lamp', (apex[0], .7, GABLE_Z + 1.0), 80, (1, .55, .25), .3)
    # roof slopes (slate), barge boards, and a thick cushion of snow on each
    for side, (ex, ez) in enumerate(((-FRONT - .35, -.75), (FRONT + .35, -.75))):   # deep eaves: a steep roof
        dx, dz = apex[0] - ex, apex[1] - ez; l = math.hypot(dx, dz)
        nx, nz = -dz / l, dx / l
        if side == 1: nx, nz = -nx, -nz
        if nz < 0: nx, nz = -nx, -nz
        roof = [(ex, ez), (apex[0], apex[1]), (apex[0] + nx * .18, apex[1] + nz * .18), (ex + nx * .18, ez + nz * .18)]
        prism(f'Roof {side}', roof, y - .3, 6.0, MAT['slates'], .01, parent=gb)
        prism(f'Barge board {side}', [(ex, ez), (apex[0], apex[1]), (apex[0] - nx * .2, apex[1] - nz * .2), (ex - nx * .2, ez - nz * .2)], y - .34, y - .26, tw, .008, parent=gb)
        sn = [(ex + nx * .1, ez + nz * .1), (apex[0] + nx * .1, apex[1] + nz * .1), (apex[0] + nx * .62, apex[1] + nz * .62), (ex + nx * .55, ez + nz * .55)]
        sno = prism(f'Roof snow {side}', sn, y - .5, 6.0, MAT['snow'], .08, parent=gb)
        modifier(sno, 'SUBSURF', levels=1, render_levels=2)
        tex = bpy.data.textures.new(f'Roof snow lumps {side}', 'CLOUDS'); tex.noise_scale = .25
        modifier(sno, 'DISPLACE', strength=.07, texture=tex)
        # icicles hanging from the eaves end of the barge boards
        for i in range(11):
            t = .03 + i * .06
            x, z = ex + dx * t, ez + dz * t
            ic = cyl(f'Icicle {side}{i}', .018, random.uniform(.1, .28), (0, 0, 0), mat('Ice', (.8, .9, 1.0), .05, transmission=1.0), r2=.001)
            ic.parent = gb; ic.rotation_euler = (math.radians(180), 0, 0)
            ic.location = (x - nx * .2, y - .3, z - nz * .2 - .1)
    ridge = cyl('Ridge snow', .46, 6.5, (apex[0], y + 2.38, apex[1] + .4), MAT['snow'], rot=(90, 0, 0), verts=24)
    ridge.scale = (1.0, .85, 1.0); ridge.parent = gb
    modifier(ridge, 'SUBSURF', levels=1, render_levels=2)
    tex = bpy.data.textures.new('Ridge lumps', 'CLOUDS'); tex.noise_scale = .2
    modifier(ridge, 'DISPLACE', strength=.08, texture=tex)
    # a chimney behind, smoking would cost too much; a capped stack with snow
    block('Chimney', 1.5, 2.05, 1.0, 1.6, .9, GABLE_H * .92, MAT['stoneL'], .02, parent=gb)
    snowcap('Chimney snow', 1.45, 2.1, .95, 1.65, GABLE_H * .92, .12, parent=gb)

def lamp_post():
    x, y = -FRONT - 1.8, -2.2
    cyl('Lamp post', .06, 3.6, (x, y, 1.8), MAT['iron'], verts=16)
    cyl('Lamp post foot', .14, .4, (x, y, .2), MAT['iron'], verts=16, r2=.08)
    lantern('Street lantern', x, 3.65, y)
    snowcap('Lamp post cap snow', x - .15, x + .15, y - .15, y + .15, 4.05, .07)

def fir_tree(x, y, h=2.6):
    """A little fir in a tub, laden with snow and wound with warm lights."""
    tub = cyl('Tub', .42, .55, (x, y, .4), MAT['green'], r2=.36)
    block('Tub band', x - .44, x + .44, y - .44, y + .44, .58, .62, MAT['brass'], 0)
    needles = mat('Fir needles', (.01, .055, .025), .8)
    nz = N(needles, 'ShaderNodeTexNoise', Scale=60.0, Detail=10.0); L(needles, obj_coords(needles), nz.inputs['Vector'])
    bump_from(needles, nz.outputs['Fac'], 1.0, .04)
    for i in range(11):
        t = i / 11; r = (1 - t) ** 1.1 * .95 + .1; z = .7 + t * h * .86
        tier = cyl(f'Fir tier {i}', r, h * .2, (x, y, z + h * .08), needles, r2=.03, verts=28)
        tier.rotation_euler = (0, 0, random.uniform(0, 6.28))
        modifier(tier, 'SUBSURF', levels=1, render_levels=2)
        tex = bpy.data.textures.new(f'Fir jag {i}', 'CLOUDS'); tex.noise_scale = .07; tex.noise_depth = 2
        modifier(tier, 'DISPLACE', strength=.16, texture=tex)
        if i % 2 == 0:
            cap = cyl(f'Fir snow {i}', r * .7, h * .06, (x + .04, y - .02, z + h * .15), MAT['snow'], r2=r * .25, verts=20)
            modifier(cap, 'SUBSURF', levels=1, render_levels=2)
            tex2 = bpy.data.textures.new(f'Fir snow lumps {i}', 'CLOUDS'); tex2.noise_scale = .1
            modifier(cap, 'DISPLACE', strength=.08, texture=tex2)
    for i in range(70):                                                     # a spiral of warm lights
        t = i / 70; a = t * 2 * math.pi * 5.5
        r = (1 - t) * .95 + .1; z = .75 + t * h * .95
        sphere(f'Fir light {i}', .018, (x + r * math.cos(a), y + r * math.sin(a), z), MAT['bulb'], 8)
    star = sphere('Fir star', .06, (x, y, .75 + h + .05), emit('Star', (1.0, .8, .45), 25.0), 10)
    point_light('Fir glow', (x, y - .6, 1.6), 25, (1.0, .65, .3), .6)

def interior_glow():
    """Through the door: a short hall full of warm light, ending in a glowing wall. In the last frames the camera
    is inside it and the picture is nearly a cream-gold fill."""
    y0, y1 = .12, 4.0
    hall = mat('Hall walls', (.8, .5, .22), .7, emission=(1.0, .55, .2), emission_strength=.25)
    hx0, hx1 = .0, DOOR_X1 + .6
    block('Hall floor', hx0, hx1, y0, y1, -.02, .0, hall, 0)
    block('Hall left', hx0, hx0 + .08, y0, y1, 0, 3.0, hall, 0)
    block('Hall right', hx1, hx1 + .1, y0, y1, 0, 3.0, hall, 0)
    block('Hall ceiling', hx0, hx1 + .1, y0, y1, 2.95, 3.05, hall, 0)
    glow = emit('Hall glow', (1.0, .6, .26), 2.0)
    back = block('Hall glow wall', hx0, hx1 + .1, y1, y1 + .1, 0, 3.1, glow, 0)
    em = glow.node_tree.nodes['Emission'].inputs['Strength']
    em.default_value = 1.2; em.keyframe_insert('default_value', frame=55)
    em.default_value = 2.7; em.keyframe_insert('default_value', frame=100)
    # the light that floods out of the door onto the snow
    l = bpy.data.lights.new('Doorway flood', 'AREA'); l.shape = 'RECTANGLE'; l.size = 1.0; l.size_y = 2.2
    l.color = (1.0, .68, .36); l.energy = 900
    o = bpy.data.objects.new('Doorway flood', l); s.collection.objects.link(o)
    o.location = (DOOR_C, 1.2, 1.4); o.rotation_euler = (math.radians(-90), 0, 0)       # facing out of the door (-y)
    o.visible_camera = o.visible_transmission = False
    point_light('Hall lamp', (DOOR_C, 2.2, 2.6), 90, (1.0, .62, .3), .4)
    # motes of golden dust drifting out through the open door
    mote = emit('Mote', (1.0, .85, .55), 40.0)
    for i in range(60):
        m = sphere(f'Mote {i}', random.uniform(.006, .012), (0, 0, 0), mote, 6)
        x, z = DOOR_C + random.uniform(-.45, .45), random.uniform(.4, 2.4)
        start = random.randint(18, 60)
        key(m, 1, loc=(x, 2.5, z), scale=0.0); key(m, start, loc=(x, 1.2, z), scale=0.0)
        key(m, start + 6, scale=1.0); key(m, start + 45, loc=(x + random.uniform(-.8, .8), -2.2, z + random.uniform(-.2, .6)), scale=.2)

def snowfall():
    bpy.context.preferences.edit.keyframe_new_interpolation_type = 'LINEAR'
    flake = mat('Flake', (.95, .97, 1.0), .5, emission=(.8, .85, 1.0), emission_strength=.25)
    for i in range(420):
        r = random.uniform(.008, .022)
        bpy.ops.mesh.primitive_ico_sphere_add(subdivisions=1, radius=r)
        o = bpy.context.active_object; o.name = f'Flake {i}'; o.data.materials.append(flake)
        x, y, z = random.uniform(-8, 8), random.uniform(-5.0, -.6), random.uniform(.2, 10)
        drift = random.uniform(.2, .7); fall = random.uniform(2.4, 3.6)
        o.location = (x, y, z); o.keyframe_insert('location', frame=-10)
        o.location = (x + drift, y, z - fall); o.keyframe_insert('location', frame=110)
    bpy.context.preferences.edit.keyframe_new_interpolation_type = 'BEZIER'

def camera_move():
    """Frame 1: low and close, a wide lens tilted up so the whole crooked front fills the picture. Then a slow
    drift while the door opens, the tilt eases level, and we glide in through the door."""
    x, y, z, pitch, yaw, lens = CAM
    if args().get('cam'): x, y, z, pitch, yaw, lens = [float(v) for v in args()['cam'].split(',')]
    cam = camera((x, y, z), (x, 0, z), lens=lens)
    cam.data.sensor_fit = 'HORIZONTAL'
    def look(f, p, w, ln):
        cam.rotation_euler = (math.radians(90 + p), 0, math.radians(w)); cam.keyframe_insert('rotation_euler', frame=f)
        cam.data.lens = ln; cam.data.keyframe_insert('lens', frame=f)
    look(1, pitch, yaw, lens)
    look(30, pitch - 1.5, yaw * .8, lens + .6)
    look(74, 0, 0, 24)
    look(100, 0, 0, 24)
    cam.data.dof.use_dof = True; cam.data.dof.aperture_fstop = 5.6
    def at(f, loc, focus):
        cam.location = loc; cam.keyframe_insert('location', frame=f)
        cam.data.dof.focus_distance = focus; cam.data.dof.keyframe_insert('focus_distance', frame=f)
    at(1, (x, y, z), -y)
    at(30, (x + .08, y + .35, z + .04), -y - .35)                  # a slow drift while the door opens
    at(70, (DOOR_C, -2.6, 1.45), 2.6)
    at(86, (DOOR_C, -.3, 1.45), 1.2)
    at(100, (DOOR_C + .15, 3.35, 1.45), .6)
    # the picture washes to warm gold as we go through the door
    vs = s.view_settings
    vs.exposure = 0.3; vs.keyframe_insert('exposure', frame=78)
    vs.exposure = .9; vs.keyframe_insert('exposure', frame=100)
    return cam

def build():
    night_sky()
    street()
    neighbour('L'); neighbour('R')
    bow_window()
    door_and_front()
    lantern('Lantern left', -.2, 2.0)
    lantern('Lantern right', DOOR_X1 + .32, 2.0)
    bracket_sign()
    garland()
    upper_floors()
    lamp_post()
    fir_tree(FRONT + 1.05, -1.6, 2.2)
    interior_glow()
    snowfall()
    cam = camera_move()
    door_mark = empty('Door centre', (DOOR_C, -.1, 1.35))
    return door_mark

door_mark = build()
use_gpu()

def glow_pass():
    try:
        tree = bpy.data.node_groups.new('Glow', 'CompositorNodeTree')
        s.compositing_node_group = tree
        rl = tree.nodes.new('CompositorNodeRLayers')
        gl = tree.nodes.new('CompositorNodeGlare')
        out = tree.interface.new_socket('Image', in_out='OUTPUT', socket_type='NodeSocketColor')
        go = tree.nodes.new('NodeGroupOutput')
        gl.inputs['Type'].default_value = 'Fog Glow'
        gl.inputs['Quality'].default_value = 'High'
        for name, v in (('Threshold', .75), ('Strength', .8), ('Size', .8), ('Saturation', 1.0)):
            if name in gl.inputs: gl.inputs[name].default_value = v
        tree.links.new(rl.outputs['Image'], gl.inputs['Image'])
        tree.links.new(gl.outputs[0], go.inputs[0])
        print('GLOW ok (5.x)')
    except Exception as e:
        print('GLOW skipped', e)
glow_pass()

def write_json():
    sp = screen_path(door_mark, [1])
    out = {'size': [1600, 900], 'fps': FPS, 'door': [sp[0][0], sp[0][1]]}
    path = os.path.join(HERE, '..', 'media', 'storefront.json')
    with open(path, 'w') as f: json.dump(out, f)
    print('JSON', out)
    bpy.context.scene.frame_set(1)

def probe():
    """Where the main parts of the front land in frame 1 (0..1 from the top left), for framing by numbers."""
    from bpy_extras.object_utils import world_to_camera_view
    from mathutils import Vector
    s.frame_set(1); dg = bpy.context.evaluated_depsgraph_get()
    for nm in ('Pilaster L', 'Pilaster R', 'Jetty beam', 'Roof snow 0', 'Roof snow 1', 'Sign board', 'Sign rim', 'Ridge snow', 'Door step', 'Tub', 'Fir star', 'Lamp post', 'Bow sill'):
        o = bpy.data.objects.get(nm)
        if not o: continue
        oe = o.evaluated_get(dg)
        ps = [world_to_camera_view(s, s.camera, oe.matrix_world @ Vector(c)) for c in oe.bound_box]
        print(f'PROBE {nm:12s} x {min(p.x for p in ps):.3f}..{max(p.x for p in ps):.3f}  y {1 - max(p.y for p in ps):.3f}..{1 - min(p.y for p in ps):.3f}')
    print('PROBE door', screen_path(door_mark, [1]))

if args().get('probe'): probe()
if args().get('save'): write_json()
finish('storefront', (1, 100), (1600, 900), preview_frame=1)
