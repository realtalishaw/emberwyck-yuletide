"""The Great Hall of Emberwyck Academy on the night of the Yuletide Ball, and the film of its great doors opening.

Two pieces from one scene, built from nothing in code:

    hall   a still, 1920 x 1080, opaque: the player stands at the foot of the hall looking straight down the
           central aisle. Rendered in two lights (the game cross-fades between them):
               normal  the feast hall, glowing warm
               hush    fires, candles and the tree turned low, the enchanted ceiling still bright: the moment
                       the lantern goes dark before a house is named
    doors  a film, 1600 x 900, 30 fps, frames 1-100, opaque: the camera faces the great doors from the entrance
           hall. A seam of gold light, then the doors swing open on their own (slow, heavy), and the camera glides
           through into the hall. Its last frame has exactly the hall still's camera, so the game can cross-fade
           from the film into the still.

    blender -b --factory-startup -P blender/hall.py -- --state normal --save     (out/hall-normal.blend, media/hall.json)
    blender -b --factory-startup -P blender/hall.py -- --state hush --save       (out/hall-hush.blend)
    blender -b --factory-startup -P blender/hall.py -- --piece doors --save      (out/doors.blend, media/doors.json)
    blender -b --factory-startup -P blender/hall.py -- --preview p.png [--state hush | --piece doors --frame 50]
                                                       [--pct 50 --samples 48]
    for trying looks: --exposure E, --haze F (mist-pass haze), --glare S, --air D (volume density; 0 = none),
                      --bowl W (fire-bowl light watts), --mute fire,candle,tree,fill,moon,door (light groups off),
                      --border x0,x1,y0,y1 (render a crop), --dump DIR (write the banner patterns as PNGs)

Render settings: the still 256 samples (adaptive .015) with a faint volume of warm air in the hall; the film
12 samples (adaptive .1), no motion blur, no air volume (the denoiser copes at 12; the air would blotch), so
100 frames come to about 5-6 L4 GPU-minutes. Fires are emissive volumes; the haze in both is also a mist pass.

What is in the hall (an original design; no film's hall is copied):
  - warm golden ashlar walls, tall pointed windows down both sides with frosted leaded glass, stone piers between them
  - a hammer-beam roof of dark oak whose ribs open onto an enchanted ceiling: a deep blue night with stars and a
    soft green-and-violet aurora (the very top of the picture is left dark and starry for the game's own snow)
  - four long oak tables with benches, set for the feast: pewter plates, gold goblets, three-branched candlesticks,
    fruit, puddings, pies, bread, a pine runner threaded with tiny lights
  - a raised dais with the high table, and behind it a great fir lit gold and warm white, gold baubles and a star,
    standing before a tall traceried window full of frost and the night
  - THE LANTERN: a big old brass-and-glass lantern on a long chain from the ridge, above the tree's star. Its glass
    is empty (the game draws the live flame there); --save writes where its flame sits on screen to media/hall.json
  - smaller dressed trees, garlands, wreaths, iron fire bowls on the piers, a great stone fireplace on the left
  - four house banners hung from the hammer beams: Emberhart (a stag), Quillmoor (a heron), Hearthwell (a hare),
    Duskthorn (a fox), gold on the house colours
"""
import os, sys, random, json
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from lib import *
import numpy as np

A = args()
PIECE = A.get('piece', 'hall')                  # hall | doors
STATE = A.get('state', 'normal') if PIECE == 'hall' else 'normal'
R = random.Random(23)
bpy.context.preferences.edit.keyframe_new_handle_type = 'AUTO_CLAMPED'
S = reset()
S.render.film_transparent = False
S.render.use_motion_blur = False     # the moves are slow; blur would make every film frame rebuild the scene (2-3x the cost)
c = S.cycles
c.samples = 256 if PIECE == 'hall' else 12          # the film leans on the denoiser to fit about 5 L4 GPU-minutes
c.adaptive_threshold = .015 if PIECE == 'hall' else .1
c.max_bounces = 6 if PIECE == 'hall' else 4
c.diffuse_bounces = 3 if PIECE == 'hall' else 2
c.glossy_bounces = 3 if PIECE == 'hall' else 2
c.transmission_bounces = 4
c.transparent_max_bounces = 8
c.sample_clamp_indirect = 6.0
S.render.use_persistent_data = PIECE == 'doors'
S.view_settings.exposure = 0.0      # the film reuses the scene between frames

# ---------- the plan of the hall (metres; y runs down the hall away from the entrance, z is up) ----------
HW = 7.5                      # half the width (inner face of the side walls)
YE = 26.0                     # the far wall's inner face (the entrance wall's inner face is y = 0)
WALL = 11.0                   # top of the side walls, where the roof timbers sit
APEX = 20.6                   # the ridge
PIERS = [1, 5, 9, 13, 17, 21]
BAYS = [3, 7, 11, 15, 19, 23] # a tall window in each bay (but the fireplace bay on the left)
SILL, SPRING, WIN_W, WIN_RA = 3.2, 8.0, .9, 1.5
DAIS_Y, DAIS_Z = 18.0, .55
TABLES = [-4.7, -2.2, 2.2, 4.7]
TABLE_Y = (3.0, 16.6)
TOP = .78                     # table top height
TREE = (0.0, 22.8)
TREE_H, TREE_R = 9.4, 2.5
FLAME = Vector((0.0, 22.8, 12.95))  # where the game draws the lantern's flame (the middle of the lantern's glass)
LANTERN_SCALE = 1.35
FLAME_H = .55                 # the flame's height in metres (about half the glass)
DOOR_W, DOOR_RA, DOOR_SPRING = 1.9, 2.8, 4.2
FAR_W, FAR_RA, FAR_SILL, FAR_SPRING = 3.4, 4.4, 2.0, 12.4
CAM_END = ((0.0, .6, 2.0), 14.0, 20.0)   # the hall still (and the film's last frame): place, tilt up (deg), lens (mm)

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

def mixc(m, fac, a, b, blend='MIX'):
    n = m.node_tree.nodes.new('ShaderNodeMix'); n.data_type = 'RGBA'; n.blend_type = blend
    fa = [x for x in n.inputs if x.name == 'Factor' and x.type == 'VALUE'][0]
    A_ = [x for x in n.inputs if x.name == 'A' and x.type == 'RGBA'][0]
    B_ = [x for x in n.inputs if x.name == 'B' and x.type == 'RGBA'][0]
    if isinstance(fac, (int, float)): fa.default_value = fac
    else: L(m, fac, fa)
    for sock, v in ((A_, a), (B_, b)):
        if isinstance(v, tuple): sock.default_value = (*v, 1) if len(v) == 3 else v
        else: L(m, v, sock)
    return [x for x in n.outputs if x.type == 'RGBA'][0]

def map_r(m, v, f0, f1, t0, t1, clamp=True):
    n = m.node_tree.nodes.new('ShaderNodeMapRange'); L(m, v, n.inputs['Value']); n.clamp = clamp
    n.inputs['From Min'].default_value = f0; n.inputs['From Max'].default_value = f1
    n.inputs['To Min'].default_value = t0; n.inputs['To Max'].default_value = t1
    return n.outputs['Result']

def ramp(m, v, stops):
    n = m.node_tree.nodes.new('ShaderNodeValToRGB'); L(m, v, n.inputs['Fac'])
    els = n.color_ramp.elements
    while len(els) > len(stops): els.remove(els[-1])
    while len(els) < len(stops): els.new(0)
    for e, (pos, col) in zip(els, stops):
        e.position = pos; e.color = (*col, 1) if len(col) == 3 else col
    return n.outputs['Color']

def P(m): return m.node_tree.nodes['Principled BSDF']
def obj_coords(m): return N(m, 'ShaderNodeTexCoord').outputs['Object']

def bump_from(m, height, strength=.3, dist=.01):
    b = N(m, 'ShaderNodeBump', Strength=strength, Distance=dist)
    L(m, height, b.inputs['Height']); L(m, b.outputs['Normal'], P(m).inputs['Normal'])

def lin(hexcol):
    """A web colour (#e2553f) as the linear RGB Blender wants."""
    h = hexcol.lstrip('#')
    out = []
    for i in (0, 2, 4):
        c_ = int(h[i:i + 2], 16) / 255
        out.append(c_ / 12.92 if c_ <= .04045 else ((c_ + .055) / 1.055) ** 2.4)
    return tuple(out)

def bare(name):
    m = bpy.data.materials.new(name); m.use_nodes = True
    m.node_tree.nodes.clear()
    return m, m.node_tree.nodes.new('ShaderNodeOutputMaterial')

# ---------- materials ----------
def stone(name, c1, c2, rot=(90, 0, 0), scale=1.0, width=.6, row=.36, rough=.8):
    """Golden ashlar: cut blocks with thin mortar, each block a little different, a soft grain over all."""
    m = mat(name, c1, rough)
    b = N(m, 'ShaderNodeTexBrick'); b.offset = .5
    b.inputs['Color1'].default_value = (*c1, 1); b.inputs['Color2'].default_value = (*c2, 1)
    b.inputs['Mortar'].default_value = (c1[0] * .45, c1[1] * .42, c1[2] * .4, 1)
    b.inputs['Scale'].default_value = scale; b.inputs['Mortar Size'].default_value = .012
    b.inputs['Brick Width'].default_value = width; b.inputs['Row Height'].default_value = row
    b.inputs['Bias'].default_value = 0.0
    tc = N(m, 'ShaderNodeTexCoord'); mp = N(m, 'ShaderNodeMapping')
    mp.inputs['Rotation'].default_value = tuple(math.radians(a) for a in rot)
    L(m, tc.outputs['Object'], mp.inputs['Vector']); L(m, mp.outputs['Vector'], b.inputs['Vector'])
    nz = N(m, 'ShaderNodeTexNoise', Scale=1.2, Detail=10.0, Roughness=.6); L(m, tc.outputs['Object'], nz.inputs['Vector'])
    fine = N(m, 'ShaderNodeTexNoise', Scale=24.0, Detail=8.0); L(m, tc.outputs['Object'], fine.inputs['Vector'])
    col = mixc(m, map_r(m, nz.outputs['Fac'], .3, .7, 0, .55), b.outputs['Color'], (c1[0] * .62, c1[1] * .6, c1[2] * .58))
    col = mixc(m, map_r(m, fine.outputs['Fac'], .4, .7, 0, .3), col, (c2[0] * 1.15, c2[1] * 1.12, c2[2] * 1.05))
    L(m, col, P(m).inputs['Base Color'])
    h = M(m, 'ADD', b.outputs['Fac'], M(m, 'MULTIPLY', fine.outputs['Fac'], .4))
    bump_from(m, h, .35, .02)
    return m

def flagstones():
    """The floor: big worn flagstones, polished by centuries of feet, so they shine a little with the firelight."""
    m = mat('Flagstones', (.16, .13, .1), .3)
    b = N(m, 'ShaderNodeTexBrick'); b.offset = .37
    b.inputs['Color1'].default_value = (.17, .135, .1, 1); b.inputs['Color2'].default_value = (.12, .1, .08, 1)
    b.inputs['Mortar'].default_value = (.03, .025, .02, 1)
    b.inputs['Scale'].default_value = .62; b.inputs['Mortar Size'].default_value = .01
    b.inputs['Brick Width'].default_value = .75; b.inputs['Row Height'].default_value = .5
    tc = N(m, 'ShaderNodeTexCoord'); L(m, tc.outputs['Object'], b.inputs['Vector'])
    nz = N(m, 'ShaderNodeTexNoise', Scale=2.0, Detail=10.0); L(m, tc.outputs['Object'], nz.inputs['Vector'])
    col = mixc(m, map_r(m, nz.outputs['Fac'], .35, .7, 0, .6), b.outputs['Color'], (.07, .055, .045))
    L(m, col, P(m).inputs['Base Color'])
    L(m, map_r(m, nz.outputs['Fac'], .3, .7, .16, .42), P(m).inputs['Roughness'])
    bump_from(m, M(m, 'ADD', b.outputs['Fac'], M(m, 'MULTIPLY', nz.outputs['Fac'], .2)), .3, .01)
    return m

def wood(name, base=(.09, .05, .028), axis='X', rough=.45, coat=.15, scale=3.0):
    """Oak: long grain streaks along one axis, darker pores, a waxed sheen."""
    m = mat(name, base, rough, coat=coat, coat_roughness=.3)
    tc = N(m, 'ShaderNodeTexCoord'); mp = N(m, 'ShaderNodeMapping')
    mp.inputs['Scale'].default_value = {'X': (1, 16, 16), 'Y': (16, 1, 16), 'Z': (16, 16, 1)}[axis]
    L(m, tc.outputs['Object'], mp.inputs['Vector'])
    nz = N(m, 'ShaderNodeTexNoise', Scale=scale, Detail=10.0, Roughness=.62); L(m, mp.outputs['Vector'], nz.inputs['Vector'])
    f = map_r(m, nz.outputs['Fac'], .35, .7, 0, 1)
    L(m, mixc(m, f, tuple(x * .45 for x in base), tuple(x * 1.5 for x in base)), P(m).inputs['Base Color'])
    bump_from(m, nz.outputs['Fac'], .2, .004)
    return m

def metal(name, col, rough=.3, var=.2, dark=None):
    m = mat(name, col, rough, 1.0)
    nz = N(m, 'ShaderNodeTexNoise', Scale=30.0, Detail=6.0); L(m, obj_coords(m), nz.inputs['Vector'])
    L(m, map_r(m, nz.outputs['Fac'], .3, .7, max(.05, rough - var), rough + var), P(m).inputs['Roughness'])
    if dark:
        L(m, mixc(m, map_r(m, nz.outputs['Fac'], .55, .8, 0, .7), col, dark), P(m).inputs['Base Color'])
    return m

def emit(name, col, strength):
    m, out = bare(name)
    e = m.node_tree.nodes.new('ShaderNodeEmission'); e.inputs['Color'].default_value = (*col, 1); e.inputs['Strength'].default_value = strength
    L(m, e.outputs[0], out.inputs[0])
    return m

def flame_mat(name, strength=22.0, graded=True):
    """A flame: white-gold at the root, orange, then red at the tips, fading at the edges (seen side-on).
    A candle flame (graded=False) is one warm gold all through."""
    m, out = bare(name)
    e = N(m, 'ShaderNodeEmission', Strength=strength)
    lw = N(m, 'ShaderNodeLayerWeight', Blend=.45)
    alpha = map_r(m, lw.outputs['Facing'], .15, .85, 1, 0)
    if graded:
        tc = N(m, 'ShaderNodeTexCoord'); sep = N(m, 'ShaderNodeSeparateXYZ'); L(m, tc.outputs['Generated'], sep.inputs[0])
        col = ramp(m, sep.outputs['Z'], [(0, (1, .62, .22)), (.35, (1, .36, .06)), (1, (.75, .1, .01))])
        L(m, col, e.inputs['Color'])
        nz = N(m, 'ShaderNodeTexNoise', Scale=9.0, Detail=4.0); L(m, tc.outputs['Object'], nz.inputs['Vector'])
        alpha = M(m, 'MULTIPLY', alpha, map_r(m, sep.outputs['Z'], .45, 1.0, 1, 0))      # tips thin away
        alpha = M(m, 'MULTIPLY', alpha, map_r(m, nz.outputs['Fac'], .35, .6, .2, 1))      # broken into tongues
    else:
        e.inputs['Color'].default_value = (1, .62, .26, 1)
    tr = N(m, 'ShaderNodeBsdfTransparent')
    mx = N(m, 'ShaderNodeMixShader')
    L(m, M(m, 'SUBTRACT', 1.0, alpha), mx.inputs['Fac'])
    L(m, e.outputs[0], mx.inputs[1]); L(m, tr.outputs[0], mx.inputs[2])
    L(m, mx.outputs[0], out.inputs[0])
    m['strength'] = strength
    return m

def fire_mat(name='Fire', strength=14.0):
    """Fire as glowing air inside a teardrop: hot gold at the root, orange, red at the ragged tips, torn into tongues
    by noise (each fire different). Light-only: the fires' point lights do the lighting."""
    m, out = bare(name)
    tc = N(m, 'ShaderNodeTexCoord'); oi = N(m, 'ShaderNodeObjectInfo')
    g = N(m, 'ShaderNodeSeparateXYZ'); L(m, tc.outputs['Generated'], g.inputs[0])
    dx = M(m, 'MULTIPLY', M(m, 'SUBTRACT', g.outputs['X'], .5), 2.0); dy = M(m, 'MULTIPLY', M(m, 'SUBTRACT', g.outputs['Y'], .5), 2.0)
    r = M(m, 'SQRT', M(m, 'ADD', M(m, 'MULTIPLY', dx, dx), M(m, 'MULTIPLY', dy, dy)))
    h = g.outputs['Z']
    mp = N(m, 'ShaderNodeMapping'); mp.inputs['Scale'].default_value = (3.2, 3.2, 1.3)
    off = N(m, 'ShaderNodeVectorMath'); off.operation = 'ADD'
    cxyz = N(m, 'ShaderNodeCombineXYZ'); L(m, M(m, 'MULTIPLY', oi.outputs['Random'], 40.0), cxyz.inputs['X']); L(m, M(m, 'MULTIPLY', oi.outputs['Random'], -17.0), cxyz.inputs['Z'])
    L(m, tc.outputs['Generated'], off.inputs[0]); L(m, cxyz.outputs[0], off.inputs[1]); L(m, off.outputs[0], mp.inputs['Vector'])
    nz = N(m, 'ShaderNodeTexNoise', Scale=3.0, Detail=4.0, Roughness=.6, Distortion=1.2); L(m, mp.outputs['Vector'], nz.inputs['Vector'])
    body = M(m, 'SUBTRACT', M(m, 'MULTIPLY', M(m, 'SUBTRACT', 1.0, r), 1.35), M(m, 'MULTIPLY', h, 1.3))
    body = M(m, 'ADD', body, M(m, 'MULTIPLY', M(m, 'SUBTRACT', nz.outputs['Fac'], .5), 3.0))
    I = M(m, 'POWER', map_r(m, body, .08, .7, 0, 1), 1.6)
    col = ramp(m, M(m, 'ADD', M(m, 'MULTIPLY', h, .75), M(m, 'MULTIPLY', M(m, 'SUBTRACT', 1.0, I), .4)),
               [(0, (1, .62, .22)), (.22, (1, .36, .05)), (.55, (.9, .15, .02)), (1, (.35, .03, .0))])
    e = N(m, 'ShaderNodeEmission', Strength=strength)
    L(m, mixc(m, I, (0, 0, 0), col), e.inputs['Color'])
    L(m, e.outputs[0], out.inputs['Volume'])
    m['strength'] = strength
    return m

def fire(name, loc, r, h, squash=1.0):
    """One fire: a teardrop of glowing air standing at loc."""
    k = Kit()
    k.lathe([(0, 0), (r * .85, h * .1), (r, h * .28), (r * .75, h * .55), (r * .35, h * .82), (0, h)], MAT['flame'], n=16)
    o = k.build(name); o.location = loc; o.scale = (1, squash, 1)
    o.visible_shadow = False
    return o

def needles_mat(name='Fir needles', base=(.012, .05, .02)):
    """Fir needles: deep green, each branch a slightly different green, fine needle grain, a little light through."""
    m = mat(name, base, .55, sheen=.4, sheen_roughness=.4, subsurface=.08)
    oi = N(m, 'ShaderNodeObjectInfo')
    L(m, mixc(m, oi.outputs['Random'], tuple(x * .7 for x in base), (base[0] * 1.5, base[1] * 1.35, base[2] * 1.2)), P(m).inputs['Base Color'])
    nz = N(m, 'ShaderNodeTexNoise', Scale=220.0, Detail=4.0); L(m, obj_coords(m), nz.inputs['Vector'])
    bump_from(m, nz.outputs['Fac'], .7, .01)
    return m

def glass_mat(name, k=(4.5, 2.6), w=1.0, h=6.0, glow=.35, frost_amt=1.0):
    """Old leaded glass with a night outside, frost grown thick along the bottom and the sides of each window.
    The object's origin is the middle of the window's sill, so frost is placed by where you are in the window."""
    m, out = bare(name)
    tc = N(m, 'ShaderNodeTexCoord'); sep = N(m, 'ShaderNodeSeparateXYZ'); L(m, tc.outputs['Object'], sep.inputs[0])
    hz = M(m, 'ADD', M(m, 'ABSOLUTE', sep.outputs['X']), M(m, 'ABSOLUTE', sep.outputs['Y']))   # across the window
    z = sep.outputs['Z']
    # diamond quarries of lead
    x1 = M(m, 'MULTIPLY', hz, k[0]); z1 = M(m, 'MULTIPLY', z, k[1])
    a = M(m, 'FRACT', M(m, 'ADD', x1, z1)); b = M(m, 'FRACT', M(m, 'SUBTRACT', x1, z1))
    edge = lambda f: M(m, 'MINIMUM', f, M(m, 'SUBTRACT', 1.0, f))
    ed = M(m, 'MINIMUM', edge(a), edge(b))
    lead = M(m, 'LESS_THAN', ed, .035)
    # frost: along the sill and the jambs, feathery, and a little in the corner of every pane
    nz = N(m, 'ShaderNodeTexNoise', Scale=5.0, Detail=12.0, Roughness=.7); L(m, tc.outputs['Object'], nz.inputs['Vector'])
    side = map_r(m, M(m, 'DIVIDE', hz, w), .55, 1.0, 0, 1)
    bottom = map_r(m, M(m, 'DIVIDE', z, h), .32, 0, 0, 1)
    fr = M(m, 'ADD', M(m, 'MAXIMUM', side, bottom), M(m, 'MULTIPLY', M(m, 'SUBTRACT', nz.outputs['Fac'], .5), 1.4))
    fr = map_r(m, fr, .25, .6, 0, frost_amt)
    pane = M(m, 'MULTIPLY', map_r(m, ed, .04, .16, .7, 0), map_r(m, nz.outputs['Fac'], .4, .7, 0, 1))
    fr = M(m, 'MAXIMUM', fr, M(m, 'MULTIPLY', pane, frost_amt))
    clear = N(m, 'ShaderNodeBsdfTransparent'); clear.inputs['Color'].default_value = (.72, .8, .9, 1)
    gl = N(m, 'ShaderNodeBsdfGlossy'); gl.inputs['Roughness'].default_value = .05
    fres = N(m, 'ShaderNodeFresnel'); fres.inputs['IOR'].default_value = 1.5
    m1 = N(m, 'ShaderNodeMixShader'); L(m, fres.outputs[0], m1.inputs['Fac']); L(m, clear.outputs[0], m1.inputs[1]); L(m, gl.outputs[0], m1.inputs[2])
    dif = N(m, 'ShaderNodeBsdfDiffuse'); dif.inputs['Color'].default_value = (.78, .85, .95, 1)
    trl = N(m, 'ShaderNodeBsdfTranslucent'); trl.inputs['Color'].default_value = (.7, .8, 1.0, 1)
    m2 = N(m, 'ShaderNodeMixShader'); m2.inputs['Fac'].default_value = .55; L(m, dif.outputs[0], m2.inputs[1]); L(m, trl.outputs[0], m2.inputs[2])
    em = N(m, 'ShaderNodeEmission'); em.inputs['Color'].default_value = (.42, .58, 1.0, 1); em.inputs['Strength'].default_value = glow
    ad = N(m, 'ShaderNodeAddShader'); L(m, m2.outputs[0], ad.inputs[0]); L(m, em.outputs[0], ad.inputs[1])
    m3 = N(m, 'ShaderNodeMixShader'); L(m, fr, m3.inputs['Fac']); L(m, m1.outputs[0], m3.inputs[1]); L(m, ad.outputs[0], m3.inputs[2])
    came = N(m, 'ShaderNodeBsdfPrincipled'); came.inputs['Base Color'].default_value = (.025, .025, .03, 1)
    came.inputs['Metallic'].default_value = .7; came.inputs['Roughness'].default_value = .5
    m4 = N(m, 'ShaderNodeMixShader'); L(m, lead, m4.inputs['Fac']); L(m, m3.outputs[0], m4.inputs[1]); L(m, came.outputs[0], m4.inputs[2])
    L(m, m4.outputs[0], out.inputs[0])
    return m

def lantern_glass():
    """The lantern's panes: old, thin, a little smoky. Empty and dark: the game puts its own flame inside."""
    m, out = bare('Lantern glass')
    tr = N(m, 'ShaderNodeBsdfTransparent'); tr.inputs['Color'].default_value = (.36, .3, .22, 1)
    gl = N(m, 'ShaderNodeBsdfGlossy'); gl.inputs['Roughness'].default_value = .04; gl.inputs['Color'].default_value = (1, .92, .8, 1)
    lw = N(m, 'ShaderNodeLayerWeight', Blend=.25)
    mx = N(m, 'ShaderNodeMixShader'); L(m, map_r(m, lw.outputs['Fresnel'], 0, 1, .12, .9), mx.inputs['Fac'])
    L(m, tr.outputs[0], mx.inputs[1]); L(m, gl.outputs[0], mx.inputs[2])
    L(m, mx.outputs[0], out.inputs[0])
    return m

STONE = (.22, .155, .09), (.265, .185, .105)
MAT = dict(
    wall_x=stone('Golden stone (x)', *STONE, rot=(90, 0, 0)),
    wall_y=stone('Golden stone (y)', *STONE, rot=(90, 0, 90)),
    trim=stone('Dressed stone', (.25, .18, .11), (.28, .2, .12), rot=(90, 0, 0), scale=.5, width=1.0, row=1.0, rough=.7),
    floor=flagstones(),
    oak=wood('Dark oak', (.055, .03, .017), 'Z', .5, .1),
    oakx=wood('Dark oak (along)', (.055, .03, .017), 'X', .5, .1),
    table=wood('Table oak', (.13, .068, .033), 'Y', .3, .45, 2.2),
    bench=wood('Bench oak', (.1, .052, .026), 'Y', .4, .25),
    door=wood('Door oak', (.075, .04, .02), 'Z', .55, .12),
    brass=metal('Brass', (.86, .6, .28), .28, .12, (.32, .22, .1)),
    gold=metal('Gold', (1.0, .72, .32), .18, .08),
    gilt=metal('Gilt', (.95, .7, .34), .3, .1),
    pewter=metal('Pewter', (.55, .53, .5), .32, .1),
    iron=metal('Iron', (.035, .035, .04), .5, .15),
    wax=mat('Candle wax', (.86, .78, .62), .4, subsurface=.5),
    linen=mat('Linen', (.42, .36, .27), .8, sheen=.6),
    velvet=mat('Crimson velvet', (.22, .012, .02), .7, sheen=1.0, sheen_roughness=.35),
    pine=needles_mat('Pine', (.014, .055, .024)),
    needles=needles_mat(),
    berry=mat('Berry', (.4, .01, .015), .2, coat=.8, coat_roughness=.05),
    holly=mat('Holly', (.01, .06, .02), .25, coat=.5),
    apple=mat('Apple', (.32, .02, .015), .3, coat=.4), orange=mat('Orange', (.75, .24, .02), .5),
    pear=mat('Pear', (.32, .4, .06), .45), grape=mat('Grape', (.09, .02, .1), .2, coat=.6),
    pudding=mat('Pudding', (.07, .03, .012), .6), cream=mat('Cream', (.85, .78, .62), .4, subsurface=.3),
    crust=mat('Pie crust', (.5, .26, .08), .65), bread=mat('Bread', (.42, .2, .06), .7),
    soot=mat('Soot', (.015, .012, .01), .9),
    log=mat('Log', (.05, .03, .018), .85),
    snow=mat('Snow', (.8, .85, .95), .5),
    red_glass=mat('Red bauble', (.35, .01, .02), .08, coat=1.0),
    champagne=metal('Champagne gold', (.95, .82, .58), .3, .1),
    antique=metal('Antique gold', (.75, .5, .2), .45, .1),
)
MAT['flame'] = fire_mat('Fire', 9.0)
MAT['candle_flame'] = flame_mat('Candle flame', 12.0, graded=False)
MAT['bulb'] = emit('Warm white bulb', (1.0, .7, .38), 10.0)
MAT['bulb_gold'] = emit('Gold bulb', (1.0, .48, .12), 12.0)
MAT['ember'] = emit('Embers', (1.0, .3, .05), 6.0)
MAT['star'] = metal('Star gold', (1.0, .78, .36), .12, .05)
P(MAT['star']).inputs['Emission Color'].default_value = (1, .74, .36, 1); P(MAT['star']).inputs['Emission Strength'].default_value = 9.0
MAT['lantern_glass'] = lantern_glass()

LIGHTS = {'fire': [], 'candle': [], 'tree': [], 'fill': [], 'moon': [], 'door': []}
EMIT = {'flame': [MAT['flame']], 'candle': [MAT['candle_flame']], 'bulb': [MAT['bulb'], MAT['bulb_gold'], MAT['star']], 'ember': [MAT['ember']]}

# ---------- geometry helpers ----------
def lathe_geo(profile, n):
    v, f = [], []
    for r, z in profile:
        for i in range(n):
            a = 2 * math.pi * i / n
            v.append((r * math.cos(a), r * math.sin(a), z))
    for j in range(len(profile) - 1):
        for i in range(n):
            a, b = j * n + i, j * n + (i + 1) % n
            f.append((a, b, b + n, a + n))
    return v, f

def box_geo(x0, x1, y0, y1, z0, z1):
    v = [(x0, y0, z0), (x1, y0, z0), (x1, y1, z0), (x0, y1, z0), (x0, y0, z1), (x1, y0, z1), (x1, y1, z1), (x0, y1, z1)]
    return v, [(0, 3, 2, 1), (4, 5, 6, 7), (0, 1, 5, 4), (1, 2, 6, 5), (2, 3, 7, 6), (3, 0, 4, 7)]

def ball(r, k=6):
    return [(r * math.sin(math.pi * i / k), -r * math.cos(math.pi * i / k)) for i in range(k + 1)]

def torus_geo(R1, r, n=12, m_=6, stretch=1.0):
    v, f = [], []
    for i in range(n):
        a = 2 * math.pi * i / n
        for j in range(m_):
            b = 2 * math.pi * j / m_
            rr = R1 + r * math.cos(b)
            v.append((rr * math.cos(a) * stretch, rr * math.sin(a), r * math.sin(b)))
    for i in range(n):
        for j in range(m_):
            a0, a1 = i * m_ + j, ((i + 1) % n) * m_ + j
            f.append((a0, a1, ((i + 1) % n) * m_ + (j + 1) % m_, i * m_ + (j + 1) % m_))
    return v, f

def TRS(loc=(0, 0, 0), rot=(0, 0, 0), scale=1.0):
    sc = Vector((scale,) * 3) if isinstance(scale, (int, float)) else Vector(scale)
    return Matrix.LocRotScale(Vector(loc), Euler(rot).to_quaternion(), sc)

class Kit:
    """Many parts gathered into one mesh (one object, several materials): cheap to build, cheap to render."""
    def __init__(self): self.v, self.f, self.mi, self.sm, self.mats = [], [], [], [], []
    def add(self, verts, faces, m, mtx=None, smooth=False):
        if m not in self.mats: self.mats.append(m)
        mi = self.mats.index(m); b = len(self.v)
        self.v += [tuple(mtx @ Vector(p)) for p in verts] if mtx is not None else [tuple(p) for p in verts]
        for fa in faces: self.f.append(tuple(b + i for i in fa)); self.mi.append(mi); self.sm.append(smooth)
    def lathe(self, profile, m, loc=(0, 0, 0), n=16, mtx=None, smooth=True):
        v, f = lathe_geo(profile, n)
        T = Matrix.Translation(Vector(loc))
        self.add(v, f, m, (mtx @ T) if mtx is not None else T, smooth)
    def box(self, x0, x1, y0, y1, z0, z1, m, mtx=None):
        v, f = box_geo(x0, x1, y0, y1, z0, z1); self.add(v, f, m, mtx)
    def merge(self, other, mtx):
        b = len(self.v)
        self.v += [tuple(mtx @ Vector(p)) for p in other.v]
        for fa, mi, sm in zip(other.f, other.mi, other.sm):
            m = other.mats[mi]
            if m not in self.mats: self.mats.append(m)
            self.f.append(tuple(b + i for i in fa)); self.mi.append(self.mats.index(m)); self.sm.append(sm)
    def build(self, name, put=True):
        me = bpy.data.meshes.new(name); me.from_pydata(self.v, [], self.f); me.update()
        for m in self.mats: me.materials.append(m)
        mis = self.mi; sms = self.sm
        me.polygons.foreach_set('material_index', mis)
        me.polygons.foreach_set('use_smooth', sms)
        o = bpy.data.objects.new(name, me)
        if put: link(o)
        return o

def put(src, name, loc, rot=(0, 0, 0), scale=1.0):
    """A copy of src that shares its mesh (Cycles renders it as an instance)."""
    o = bpy.data.objects.new(name, src.data); link(o)
    o.location = loc; o.rotation_euler = rot
    o.scale = (scale,) * 3 if isinstance(scale, (int, float)) else scale
    return o

def block(name, x0, x1, y0, y1, z0, z1, m, bevel=0.0, parent=None):
    v, f = box_geo(x0, x1, y0, y1, z0, z1)
    o = mesh_from(name, v, f); assign(o, m)
    if bevel: modifier(o, 'BEVEL', width=bevel, segments=2, limit_method='ANGLE')
    if parent: o.parent = parent
    return o

def fix_normals(o):
    bm = bmesh.new(); bm.from_mesh(o.data)
    bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
    bm.to_mesh(o.data); bm.free()

def prism(name, pts, a0, a1, m, axis='y', bevel=0.0, parent=None):
    """A flat outline given thickness: pts are (x, z) for axis y, (y, z) for axis x, (x, y) for axis z."""
    n = len(pts)
    def Pt(u, w, a):
        return (u, a, w) if axis == 'y' else ((a, u, w) if axis == 'x' else (u, w, a))
    v = [Pt(u, w, a0) for u, w in pts] + [Pt(u, w, a1) for u, w in pts]
    f = [tuple(range(n))[::-1], tuple(range(n, 2 * n))] + [(i, (i + 1) % n, n + (i + 1) % n, n + i) for i in range(n)]
    o = mesh_from(name, v, f); assign(o, m); fix_normals(o)
    if bevel: modifier(o, 'BEVEL', width=bevel, segments=1, limit_method='ANGLE')
    if parent: o.parent = parent
    return o

def arch_pts(w, ra, zs, n=14):
    """A pointed arch from (-w, zs) up to its point and down to (w, zs): two arcs of radius ra."""
    cc = ra - w; top = math.sqrt(ra * ra - cc * cc)
    pts = []
    aL = math.atan2(top, -cc)
    for i in range(n + 1):
        a = math.pi + (aL - math.pi) * i / n
        pts.append((cc + ra * math.cos(a), zs + ra * math.sin(a)))
    aR = math.atan2(top, cc)
    for i in range(1, n + 1):
        a = aR * (1 - i / n)
        pts.append((-cc + ra * math.cos(a), zs + ra * math.sin(a)))
    return pts

def arch_z(x, w, ra, zs):
    cc = ra - w
    return zs + math.sqrt(max(0, ra * ra - (x - cc) ** 2)) if x <= 0 else zs + math.sqrt(max(0, ra * ra - (x + cc) ** 2))

def band_pts(cx, cz, r0, r1, a0, a1, n=16):
    """An arc-shaped band (a curved timber): outer edge one way, inner edge back."""
    o = [(cx + r1 * math.cos(a0 + (a1 - a0) * i / n), cz + r1 * math.sin(a0 + (a1 - a0) * i / n)) for i in range(n + 1)]
    i_ = [(cx + r0 * math.cos(a1 - (a1 - a0) * i / n), cz + r0 * math.sin(a1 - (a1 - a0) * i / n)) for i in range(n + 1)]
    return o + i_

def beam_pts(p0, p1, w):
    """A straight timber in a plane, from p0 to p1, w thick."""
    dx, dz = p1[0] - p0[0], p1[1] - p0[1]; l = math.hypot(dx, dz); nx, nz = -dz / l * w / 2, dx / l * w / 2
    return [(p0[0] - nx, p0[1] - nz), (p1[0] - nx, p1[1] - nz), (p1[0] + nx, p1[1] + nz), (p0[0] + nx, p0[1] + nz)]

def point_light(name, loc, energy, color, radius=.1, group=None):
    l = bpy.data.lights.new(name, 'POINT'); l.energy = energy; l.color = color; l.shadow_soft_size = radius
    o = bpy.data.objects.new(name, l); link(o); o.location = loc
    o.visible_camera = o.visible_glossy = o.visible_transmission = False
    o['base'] = energy
    if group: LIGHTS[group].append(o)
    return o

def rect_light(name, loc, rot, sx, sy, energy, color, group=None):
    l = bpy.data.lights.new(name, 'AREA'); l.shape = 'RECTANGLE'; l.size = sx; l.size_y = sy; l.energy = energy; l.color = color
    o = bpy.data.objects.new(name, l); link(o); o.location = loc; o.rotation_euler = [math.radians(a) for a in rot]
    o.visible_camera = o.visible_glossy = o.visible_transmission = False
    o['base'] = energy
    if group: LIGHTS[group].append(o)
    return o

# ---------- shared little meshes: a pine sprig, a fir frond ----------
def sprig_kit(length=.3, needles=40):
    """A sprig of pine for garlands, wreaths and the table runners."""
    k = Kit()
    for i in range(needles):
        t = i / needles; p = Vector((t * length, 0, 0))
        a = R.uniform(0, 2 * math.pi); d = Vector((.5, math.cos(a), math.sin(a))).normalized()
        Lg = length * (.22 + .14 * (1 - abs(t - .5) * 2))
        side = d.orthogonal().normalized() * .004; up = d.cross(side).normalized() * .004
        verts = [p + side, p + up, p - side, p - up, p + d * Lg]
        k.add([tuple(x) for x in verts], [(0, 1, 4), (1, 2, 4), (2, 3, 4), (3, 0, 4)], MAT['pine'])
    return k

TUFT = lathe_geo([(0, -.5), (.3, -.32), (.36, 0), (.26, .3), (0, .5)], 5)

def frond_kit(Lf, m):
    """One fir branch, Lf long along +x: a drooping stem with side twigs, all of it tufted with needles."""
    k = Kit()
    def stem(s): return Vector((s, 0, -.1 * Lf * (s / Lf) ** 1.8 + .1 * Lf * max(0, s / Lf - .72) ** 2))
    def tuft(p, d, size=1.0):
        d = d.normalized()
        q = Vector((0, 0, 1)).rotation_difference(d)
        mtx = Matrix.Translation(p) @ q.to_matrix().to_4x4() @ Matrix.Rotation(R.uniform(0, 6.28), 4, 'Z') @ \
              Matrix.Diagonal(Vector((.075 * size, .075 * size * R.uniform(.7, 1.0), .1 * size, 1)))
        k.add(TUFT[0], TUFT[1], m, mtx, True)
        for j in range(3):     # a few loose needles poking out, so the edges are spiky not smooth
            a = R.uniform(0, 6.28)
            side = Vector((math.cos(a), math.sin(a), R.uniform(-.3, .3)))
            tip = (q @ side).normalized() * .065 * size
            base = p + d * R.uniform(-.03, .03) * size
            o1 = d.orthogonal().normalized() * .005
            k.add([tuple(base + o1), tuple(base - o1), tuple(base + tip)], [(0, 1, 2)], m)
    s = 0.0
    while s < Lf:
        p = stem(s); d = stem(s + .01) - p
        tuft(p, d)
        s += .06
    s = .12 * Lf; i = 0
    while s < .96 * Lf:
        p = stem(s); d = (stem(s + .01) - p).normalized()
        lt = .1 + .42 * (1 - s / Lf) * min(1.0, Lf / 1.4)
        for side in (-1, 1):
            tw = Matrix.Rotation(side * math.radians(R.uniform(45, 62)), 3, 'Z') @ d
            tw.z += R.uniform(-.25, .18); tw.normalize()
            t = .04
            while t < lt:
                tuft(p + tw * t + Vector((0, 0, -.06 * (t / lt) ** 2)), tw, 1.0 - .25 * t / lt)
                t += .055
        s += .085; i += 1
    return k

# ---------- the sky: an enchanted ceiling of stars and aurora, seen through the roof and the windows ----------
def sky_dome():
    """A great dome over everything that glows like the night sky: deep blue, stars, a soft green-violet aurora low
    over the far end, and dark and starry overhead (the game drifts its own snow there). The camera sees it at full
    strength; what it lends to the hall's light is kept small (it would wash out the fire)."""
    prof = [(80 * math.cos(math.pi / 2 * i / 24), 80 * math.sin(math.pi / 2 * i / 24) - 8) for i in range(25)]
    prof = [(80.0, -30.0)] + prof
    v, f = lathe_geo(prof, 96)
    o = mesh_from('Sky dome', v, f); o.location = (0, 13, 0)
    o.visible_shadow = False
    m, out = bare('Enchanted sky')
    tc = N(m, 'ShaderNodeTexCoord')
    off = N(m, 'ShaderNodeVectorMath'); off.operation = 'ADD'; off.inputs[1].default_value = (0, 13 - CAM_END[0][1], -CAM_END[0][2])   # look from where the player stands
    L(m, tc.outputs['Object'], off.inputs[0])
    nrm = N(m, 'ShaderNodeVectorMath'); nrm.operation = 'NORMALIZE'; L(m, off.outputs[0], nrm.inputs[0])
    d = nrm.outputs['Vector']
    sep = N(m, 'ShaderNodeSeparateXYZ'); L(m, d, sep.inputs[0])
    elev = M(m, 'ARCSINE', sep.outputs['Z'])
    az = M(m, 'ARCTAN2', sep.outputs['X'], sep.outputs['Y'])
    base = ramp(m, elev, [(0, (.03, .05, .13)), (.12, (.012, .026, .085)), (.45, (.004, .009, .04)), (.9, (.002, .004, .022))])
    # stars: two layers, a few bright, many faint
    stars = None
    for scale, thr, gain in ((180.0, .06, 9.0), (480.0, .08, 2.5)):
        vo = N(m, 'ShaderNodeTexVoronoi'); vo.inputs['Scale'].default_value = scale; L(m, d, vo.inputs['Vector'])
        dot = M(m, 'LESS_THAN', vo.outputs['Distance'], thr)
        sepc = N(m, 'ShaderNodeSeparateColor'); L(m, vo.outputs['Color'], sepc.inputs[0])
        br = M(m, 'POWER', sepc.outputs[0], 3.0)
        st = M(m, 'MULTIPLY', M(m, 'MULTIPLY', dot, br), gain)
        stars = st if stars is None else M(m, 'ADD', stars, st)
    stars = M(m, 'MULTIPLY', stars, map_r(m, elev, .03, .15, 0, 1))
    col = mixc(m, stars, base, (.85, .9, 1.0), 'ADD')
    # the aurora: curtains whose bottoms wander along the sky, sharp below and fading up, with fine upright rays
    aurora = N(m, 'ShaderNodeValue'); aurora.name = 'Aurora'; aurora.outputs[0].default_value = 1.0   # the ball film dims it
    def curtain(e0, wander, up, gain, c_low, c_high, seed):
        wn = N(m, 'ShaderNodeTexNoise', Scale=1.0, Detail=3.0); wn.noise_dimensions = '2D'
        cv = N(m, 'ShaderNodeCombineXYZ'); L(m, M(m, 'MULTIPLY', az, 1.3), cv.inputs['X']); cv.inputs['Y'].default_value = seed
        L(m, cv.outputs[0], wn.inputs['Vector'])
        ec = M(m, 'ADD', e0, M(m, 'MULTIPLY', M(m, 'SUBTRACT', wn.outputs['Fac'], .5), wander))
        s_ = M(m, 'SUBTRACT', elev, ec)
        lo = M(m, 'ADD', 1.0, M(m, 'MULTIPLY', s_, 16.0), clamp=True)
        hi = M(m, 'SUBTRACT', 1.0, M(m, 'MULTIPLY', s_, up), clamp=True)
        band = M(m, 'MULTIPLY', lo, hi)
        rn = N(m, 'ShaderNodeTexNoise', Scale=1.0, Detail=2.0); rn.noise_dimensions = '2D'
        cr = N(m, 'ShaderNodeCombineXYZ'); L(m, M(m, 'MULTIPLY', az, 34.0), cr.inputs['X']); L(m, M(m, 'MULTIPLY', elev, 1.5), cr.inputs['Y'])
        L(m, cr.outputs[0], rn.inputs['Vector'])
        rays = map_r(m, rn.outputs['Fac'], .3, .72, .15, 1.0)
        vn = N(m, 'ShaderNodeTexNoise', Scale=1.0, Detail=1.0); vn.noise_dimensions = '2D'
        cw = N(m, 'ShaderNodeCombineXYZ'); L(m, M(m, 'MULTIPLY', az, 3.0), cw.inputs['X']); cw.inputs['Y'].default_value = seed + 3.7
        L(m, cw.outputs[0], vn.inputs['Vector'])
        folds = map_r(m, vn.outputs['Fac'], .35, .65, .2, 1.0)
        amt = M(m, 'MULTIPLY', M(m, 'MULTIPLY', band, rays), M(m, 'MULTIPLY', folds, gain))
        amt = M(m, 'MULTIPLY', amt, aurora.outputs[0])
        hue = mixc(m, map_r(m, s_, 0, .22, 0, 1), c_low, c_high)
        return amt, hue
    a1, h1 = curtain(.36, .16, 3.6, .5, (.12, 1.0, .42), (.5, .18, 1.0), 1.3)
    a2, h2 = curtain(.52, .12, 4.5, .18, (.2, .85, .6), (.62, .22, 1.0), 7.9)
    col = mixc(m, a1, col, h1, 'ADD')
    col = mixc(m, a2, col, h2, 'ADD')
    # dark and starry at the very top of the picture
    e = N(m, 'ShaderNodeEmission'); L(m, col, e.inputs['Color'])
    lp = N(m, 'ShaderNodeLightPath')
    strength = M(m, 'ADD', .05, M(m, 'MULTIPLY', lp.outputs['Is Camera Ray'], 1.0))
    L(m, strength, e.inputs['Strength'])
    L(m, e.outputs[0], out.inputs[0])
    assign(o, m)
    m['sky'] = 1
    return o

def outside():
    """Beyond the far window: snowy ground and a ridge of mountains, faintly moonlit."""
    sn = mat('Moonlit snow', (.05, .06, .1), .8, emission=(.14, .18, .32), emission_strength=.35)
    mesh_from('Snowfield', [(-90, 28.5, -.2), (90, 28.5, -.2), (90, 95, -.2), (-90, 95, -.2)], [(0, 1, 2, 3)]).data.materials.append(sn)
    rr = random.Random(5)
    for k, (y, hmax, shade) in enumerate(((78, 14.0, .22), (62, 8.0, .32))):
        pts = [(-95, -1)]; x = -95
        while x < 95:
            x += rr.uniform(3, 9); pts.append((x, rr.uniform(.25, 1.0) * hmax + (2 if k == 0 else 0)))
        pts.append((95, -1))
        mm = mat(f'Mountains {k}', (.03, .035, .06), .9, emission=(.1 * shade, .13 * shade, .3 * shade), emission_strength=1.0)
        prism(f'Mountains {k}', pts, y, y + 1, mm)

# ---------- the hall's shell ----------
def side_walls():
    for sgn in (-1, 1):
        x0, x1 = sorted((sgn * HW, sgn * (HW + 1.0)))
        mw = MAT['wall_y']
        wins = [yc for yc in BAYS if not (sgn < 0 and yc == 11)]
        y = -1.0
        for yc in wins:
            a, b = yc - WIN_W, yc + WIN_W
            block(f'Wall {sgn} {y:.0f}', x0, x1, y, a, 0, WALL + .6, mw)
            block(f'Wall sill {sgn} {yc}', x0, x1, a, b, 0, SILL, mw)
            ar = [(yc + u, z) for u, z in arch_pts(WIN_W, WIN_RA, SPRING)]
            poly = [(a, SPRING), (a, WALL + .6), (b, WALL + .6), (b, SPRING)] + ar[::-1][1:-1]
            prism(f'Wall head {sgn} {yc}', poly, x0, x1, mw, 'x')
            # the glass, set deep in the wall
            gx = sgn * (HW + .65)
            gp = [(-WIN_W, 0), (WIN_W, 0)] + [(u, z - SILL) for u, z in arch_pts(WIN_W, WIN_RA, SPRING)][::-1]
            g = mesh_from(f'Window {sgn} {yc}', [(0, u, z) for u, z in gp], [tuple(range(len(gp)))])
            g.location = (gx, yc, SILL); assign(g, SIDE_GLASS)
            # a little stone sill inside
            block(f'Window ledge {sgn} {yc}', *sorted((sgn * (HW - .12), sgn * (HW + .65))), a - .05, b + .05, SILL - .12, SILL, MAT['trim'])
            y = b
        block(f'Wall {sgn} end', x0, x1, y, YE + 1, 0, WALL + .6, mw)
        # piers: stone pilasters standing out from the wall, a plinth, a string course, a cornice
        for yp in PIERS:
            block(f'Pier {sgn} {yp}', *sorted((sgn * HW, sgn * (HW - .45))), yp - .5, yp + .5, 0, WALL, MAT['trim'], .02)
            block(f'Pier base {sgn} {yp}', *sorted((sgn * HW, sgn * (HW - .55))), yp - .6, yp + .6, 0, .5, MAT['trim'], .02)
            block(f'Corbel {sgn} {yp}', *sorted((sgn * (HW - .45), sgn * (HW - .75))), yp - .3, yp + .3, 7.3, 7.7, MAT['trim'], .02)
        block(f'Plinth {sgn}', *sorted((sgn * HW, sgn * (HW - .15))), -1, YE, 0, .4, MAT['trim'], .01)
        block(f'String course {sgn}', *sorted((sgn * HW, sgn * (HW - .12))), -1, YE, SILL - .12, SILL, MAT['trim'], .01)
        block(f'Cornice {sgn}', *sorted((sgn * (HW + .2), sgn * (HW - .35))), -1, YE + .5, WALL - .3, WALL, MAT['trim'], .02)

def end_walls():
    def gz(x): return WALL + .6 + (HW + 1 - abs(x)) / (HW + 1) * (APEX + .6 - WALL - .6)
    for name, y0, y1, w, ra, sill, spring in (('Far wall', YE, YE + 1, FAR_W, FAR_RA, FAR_SILL, FAR_SPRING),
                                               ('Entrance wall', -1, 0, DOOR_W, DOOR_RA, 0.0, DOOR_SPRING)):
        X = HW + 1
        prism(f'{name} L', [(-X, 0), (-w, 0), (-w, gz(-w)), (-X, gz(-X))], y0, y1, MAT['wall_x'])
        prism(f'{name} R', [(w, 0), (X, 0), (X, gz(X)), (w, gz(w))], y0, y1, MAT['wall_x'])
        ar = arch_pts(w, ra, spring, 20)
        prism(f'{name} head', [(-w, spring), (-w, gz(-w)), (0, gz(0)), (w, gz(w)), (w, spring)] + ar[::-1][1:-1], y0, y1, MAT['wall_x'])
        if sill > 0: block(f'{name} sill', -w, w, y0, y1, 0, sill, MAT['wall_x'])
        # a moulded surround of dressed stone round the opening, on the hall side and the far side
        for face, (a0, a1) in (('in', (y0 - .12, y0 + .02) if name == 'Far wall' else (y1 - .02, y1 + .12)),
                               ('out', (y1 - .02, y1 + .12) if name == 'Far wall' else (y0 - .12, y0 + .02))):
            outer = arch_pts(w + .38, ra + .38, spring, 20); inner = arch_pts(w, ra, spring, 20)
            ring = [(-w - .38, sill)] + outer + [(w + .38, sill), (w, sill)] + inner[::-1] + [(-w, sill)]
            prism(f'{name} surround {face}', ring, a0, a1, MAT['trim'], bevel=.02)
    block('Plinth far', -HW, HW, YE - .15, YE, 0, .4, MAT['trim'], .01)
    for s_ in (-1, 1):
        block(f'Cornice far {s_}', *sorted((s_ * (HW + .2), s_ * (FAR_W + .4))), YE - .35, YE + .1, WALL - .3, WALL, MAT['trim'], .02)

def far_window():
    gp = [(-FAR_W, 0), (FAR_W, 0)] + [(u, z - FAR_SILL) for u, z in arch_pts(FAR_W, FAR_RA, FAR_SPRING, 24)][::-1]
    g = mesh_from('Great window', [(u, 0, z) for u, z in gp], [tuple(range(len(gp)))])
    g.location = (0, YE + .55, FAR_SILL); assign(g, FAR_GLASS)
    # stone tracery: two tall mullions running up into the arch (three lights), and a transom low behind the tree;
    # the middle light is left clear so the lantern hangs against the night
    yy = (YE + .4, YE + .7)
    for x in (-1.15, 1.15):
        block(f'Mullion {x}', x - .09, x + .09, yy[0] - .1, yy[1], FAR_SILL, arch_z(x, FAR_W, FAR_RA, FAR_SPRING), MAT['trim'], .015)
    block('Transom', -FAR_W, FAR_W, yy[0] - .1, yy[1], 6.52, 6.68, MAT['trim'], .015)
    # the deep sill outside the glass carries a cushion of snow
    block('Window snow', -FAR_W, FAR_W, YE + .62, YE + 1.1, FAR_SILL - .05, FAR_SILL + .12, MAT['snow'], .04)

def floor_and_dais():
    block('Floor', -HW - 1, HW + 1, -1.2, YE + 1, -.1, 0, MAT['floor'])
    block('Dais', -HW, HW, DAIS_Y, YE, 0, DAIS_Z, MAT['floor'])
    block('Dais edge', -HW, HW, DAIS_Y - .04, DAIS_Y + .1, DAIS_Z - .08, DAIS_Z + .005, MAT['trim'], .01)
    block('Dais step', -HW, HW, DAIS_Y - .5, DAIS_Y, 0, DAIS_Z / 2, MAT['trim'], .01)
    block('Dais riser', -HW, HW, DAIS_Y - .02, DAIS_Y, DAIS_Z / 2, DAIS_Z - .08, MAT['trim'])

def roof():
    """A hammer-beam roof: on every pier a timber frame that steps out from the wall in two tiers and meets in a great
    arch, rafters up to the ridge, long purlins between them, and between the timbers the enchanted sky."""
    T = .36
    for k, y in enumerate(PIERS):
        y0, y1 = y - T / 2, y + T / 2
        for sgn in (-1, 1):
            def X(u): return sgn * u
            def pts(lst): return [(X(u), z) for u, z in lst]
            prism(f'Wall post {k}{sgn}', pts([(HW - .75, 7.7), (HW - .45, 7.7), (HW - .45, WALL), (HW - .75, WALL)]), y0, y1, MAT['oak'], 'y', .015)
            prism(f'Hammer beam {k}{sgn}', pts([(HW + .3, WALL), (5.2, WALL), (5.2, WALL + .42), (HW + .3, WALL + .42)]), y0 - .02, y1 + .02, MAT['oakx'], 'y', .015)
            br = band_pts(5.3, 9.3, 1.28, 1.6, 0, math.pi / 2, 14)
            prism(f'Hammer brace {k}{sgn}', pts(br), y0 + .04, y1 - .04, MAT['oak'], 'y', .01)
            prism(f'Hammer post {k}{sgn}', pts([(5.2, WALL + .42), (5.55, WALL + .42), (5.55, 14.4), (5.2, 14.4)]), y0, y1, MAT['oak'], 'y', .015)
            rafter = beam_pts((HW + .4, WALL + .5), (0, APEX), .42)
            prism(f'Rafter {k}{sgn}', pts(rafter), y0, y1, MAT['oak'], 'y', .015)
            # the great arch, from the hammer post up to the collar
            prism(f'Arch rib {k}{sgn}', pts(band_pts(0, 12.0, 4.95, 5.3, 0, math.pi / 2, 24)), y0 + .03, y1 - .03, MAT['oak'], 'y', .01)
            # a gilded pendant hanging under each hammer beam's end
            pd = Kit(); pd.lathe([(0, -.55), (.05, -.5), (.1, -.38), (.07, -.25), (.12, -.12), (.09, -.04), (.16, 0), (0, 0)], MAT['gilt'], n=12)
            o = pd.build(f'Pendant {k}{sgn}'); o.location = (X(5.4), y, WALL)
            # a carved boss where the brace meets the post
            bo = Kit(); bo.lathe(ball(.13, 6), MAT['gilt'], n=10)
            o = bo.build(f'Boss {k}{sgn}'); o.location = (X(5.38), y - T / 2 - .02, WALL + .2)
        prism(f'Collar {k}', [(-2.8, 16.95), (2.8, 16.95), (2.8, 17.35), (-2.8, 17.35)], y0, y1, MAT['oakx'], 'y', .015)
        prism(f'King post {k}', [(-.14, 17.35), (.14, 17.35), (.14, APEX - .2), (-.14, APEX - .2)], y0, y1, MAT['oak'], 'y', .015)
    # purlins and the ridge, all down the hall
    for sgn in (-1, 1):
        for u in (5.0, 2.55):
            z = WALL + .5 + (HW + .4 - u) / (HW + .4) * (APEX - WALL - .5)
            block(f'Purlin {sgn} {u}', sgn * u - .17, sgn * u + .17, -1, YE + .3, z - .05, z + .32, MAT['oakx'], .015)
        block(f'Wall plate {sgn}', *sorted((sgn * (HW - .4), sgn * (HW + .3))), -1, YE + .3, WALL - .05, WALL + .4, MAT['oakx'], .015)
    block('Ridge', -.2, .2, -1, YE + .3, APEX - .3, APEX + .05, MAT['oakx'], .015)

# ---------- the fireplace ----------
def fireplace():
    """A great stone fireplace on the left wall, in the bay with no window: a hood up to the string course, a fire of
    logs, a mantel dressed with pine and candles."""
    x0, x1 = -HW, -HW + .95
    yc = 11.0; ya, yb = 9.65, 12.35
    block('Fire jamb a', x0, x1, ya, 10.25, 0, 2.1, MAT['trim'], .02)
    block('Fire jamb b', x0, x1, 11.75, yb, 0, 2.1, MAT['trim'], .02)
    block('Fire lintel', x0, x1, ya, yb, 2.1, 2.6, MAT['trim'], .02)
    block('Mantel', x0, x1 + .18, ya - .15, yb + .15, 2.6, 2.75, MAT['oakx'], .015)
    block('Hood', x0, x1 - .12, ya + .1, yb - .1, 2.75, SILL + 3.8, MAT['wall_y'])
    block('Hood cap', x0, x1 - .05, ya + .05, yb - .05, SILL + 3.8, SILL + 4.0, MAT['trim'], .02)
    block('Hearth', x0, x1 + .7, ya - .1, yb + .1, 0, .06, MAT['trim'], .01)
    block('Firebox back', x0, x0 + .1, 10.25, 11.75, 0, 2.1, MAT['soot'])
    block('Firebox roof', x0, x1 - .1, 10.25, 11.75, 1.95, 2.1, MAT['soot'])
    # logs and the fire
    k = Kit()
    for i, (a, b, h) in enumerate((((-7.2, 10.45), (-6.85, 11.6), .12), ((-7.25, 11.55), (-6.9, 10.4), .14), ((-7.05, 10.6), (-7.1, 11.4), .3))):
        p0, p1 = Vector((a[0], a[1], h)), Vector((b[0], b[1], h + .03))
        d = p1 - p0
        mtx = Matrix.Translation(p0) @ Vector((0, 0, 1)).rotation_difference(d).to_matrix().to_4x4()
        k.lathe([(0, 0), (.1, 0), (.11, d.length * .5), (.1, d.length), (0, d.length)], MAT['log'], n=10, mtx=mtx)
    k.lathe([(0, 0), (.55, 0), (.5, .08), (0, .1)], MAT['ember'], loc=(-7.05, 11.0, .06), n=16)
    k.build('Logs')
    for i, (yy, rr, hh) in enumerate(((10.75, .3, 1.0), (11.25, .28, .85), (11.0, .36, 1.15))):
        fire(f'Hearth fire {i}', (-7.05, yy, .16), rr, hh, 1.3)
    # soot lining the firebox, so only the fire glows in there
    block('Firebox soot a', x0, x1 - .02, 10.25, 10.3, 0, 2.0, MAT['soot'])
    block('Firebox soot b', x0, x1 - .02, 11.7, 11.75, 0, 2.0, MAT['soot'])
    rect_light('Fireplace glow', (-6.45, 11.0, .8), (0, -90, 0), 1.3, 1.0, 420, (1, .42, .12), 'fire')
    point_light('Fireplace fire', (-7.0, 11.0, .8), 40, (1, .45, .14), .3, 'fire')
    # the mantel's garland and candles
    garland([Vector((x1 + .12, ya - .1, 2.78)), Vector((x1 + .12, yb + .1, 2.78))], .35, 2, .07, sideways=1)
    for yy in (ya + .1, yb - .1):
        candle_stick(f'Mantel candle {yy:.1f}', (x1 - .05, yy, 2.75))

def candle_stick(name, loc, h=.32):
    k = Kit()
    k.lathe([(0, 0), (.07, 0), (.07, .015), (.03, .04), (.02, .2), (.045, .22), (.03, .24), (0, .24)], MAT['brass'])
    k.lathe([(0, .24), (.022, .24), (.022, .24 + h), (0, .24 + h)], MAT['wax'], n=10)
    k.lathe([(0, 0), (.009, .01), (.009, .025), (.004, .045), (0, .055)], MAT['candle_flame'], loc=(0, 0, .25 + h), n=8)
    o = k.build(name); o.location = loc
    point_light(name + ' light', (loc[0], loc[1], loc[2] + .3 + h), 14, (1, .6, .28), .02, 'candle')

# ---------- greenery ----------
SPRIG = None
def garland(pts, sag, swags, r=.09, sideways=0, bulbs=True, name='Garland'):
    """Swags of pine between points, with warm little lights; a velvet bow where the swags meet."""
    path = []
    for i in range(len(pts) - 1):
        a, b = pts[i], pts[i + 1]
        for s in range(swags):
            p0, p1 = a.lerp(b, s / swags), a.lerp(b, (s + 1) / swags)
            for j in range(16):
                t = j / 16; p = p0.lerp(p1, t); p.z -= sag * 4 * t * (1 - t); path.append(p)
    path.append(pts[-1])
    k = Kit(); kb = Kit()
    for i in range(len(path) - 1):
        p = path[i]; d = path[i + 1] - p
        for n_ in range(3):
            mtx = TRS(p + Vector((R.uniform(-r, r) * .5, R.uniform(-r, r) * .5, R.uniform(-r, r) * .5)),
                      (R.uniform(0, 6.3), R.uniform(-.6, .6), math.atan2(d.y, d.x) + R.uniform(-1.4, 1.4) + (math.pi if n_ == 1 else 0)), R.uniform(.9, 1.3) * r / .09)
            k.merge(SPRIG, mtx)
        if bulbs and i % 3 == 1:
            kb.lathe(ball(.016, 4), MAT['bulb'] if i % 2 else MAT['bulb_gold'], loc=tuple(p + Vector((0, 0, -.04))), n=6)
        if i % 7 == 3:
            kb.lathe(ball(.022, 4), MAT['berry'], loc=tuple(p + Vector((R.uniform(-.04, .04), R.uniform(-.04, .04), .03))), n=6)
    o = k.build(name); kb.build(name + ' lights')
    return o

def wreath_kit(r=.45):
    k = Kit()
    for i in range(80):
        a = 2 * math.pi * i / 80
        mtx = Matrix.Rotation(math.radians(90), 4, 'X') @ TRS((r * math.cos(a), r * math.sin(a), R.uniform(-.06, .06)),
                                                                (R.uniform(-.5, .5), R.uniform(-.5, .5), a + math.pi / 2 + R.uniform(-.6, .6)), 1.5 * r / .45)
        k.merge(SPRIG, mtx)
    for i in range(16):
        a = R.uniform(0, 6.3)
        k.lathe(ball(.03, 4), MAT['berry'], loc=(r * 1.05 * math.cos(a), -.1, r * 1.05 * math.sin(a)), n=6)
    for i in range(10):
        a = 2 * math.pi * i / 10 + .2
        k.lathe(ball(.022, 4), MAT['bulb_gold'], loc=(r * .95 * math.cos(a), -.12, r * .95 * math.sin(a)), n=6)
    # a velvet bow at the bottom
    k.box(-.07, .07, -.18, -.08, -.07, .07, MAT['velvet'], TRS((0, 0, -r - .02)))
    for s in (-1, 1):
        k.box(-.14, .14, -.16, -.1, -.08, .08, MAT['velvet'], TRS((s * .15, 0, -r), (0, s * .35, 0)))
        k.box(-.03, .03, -.16, -.12, -.3, 0, MAT['velvet'], TRS((s * .07, 0, -r - .06), (0, s * .25, 0)))
    return k

# ---------- trees ----------
FRONDS = {}
def tree(name, x, y, z0, H, Rb, n_bulbs, n_baubles, star=True, light=150.0):
    """A fir dressed for Yuletide: whorls of drooping branches, warm white and gold lights wound through it,
    gold baubles, a few crimson ones, a rope of gold beads, and a star."""
    def Rad(t): return Rb * max(0.0, 1 - t) ** .92 + .05
    root = empty(name, (x, y, z0))
    tk = Kit(); tk.lathe([(0, 0), (.16 * Rb / 2.3, 0), (.04, H * .95), (0, H * .95)], MAT['log'], n=10)
    tk.lathe([(Rad(0) * .62, .3), (Rad(.5) * .62, H * .5), (.05, H * .92), (0, H * .93), (0, .3)], MAT['needles'], n=24, smooth=True)
    o = tk.build(name + ' trunk'); o.parent = root
    z = .25; w = 0
    while z < H * .94:
        t = z / H; Rt = Rad(t)
        n = max(4, int(4 + 10 * (1 - t) * min(1, Rb / 1.6) + (2 if Rb > 2 else 0)))
        for i in range(n):
            yaw = w * 2.4 + i * 2 * math.pi / n + R.uniform(-.2, .2)
            Lb = Rt * R.uniform(.98, 1.1)
            key_ = min(FRONDS, key=lambda kk: abs(kk - Lb))
            droop = math.radians(R.uniform(2, 12) + 12 * (1 - t) - 18 * t * t)
            o = put(FRONDS[key_], f'{name} branch {w}.{i}', (0, 0, z + R.uniform(-.05, .05)), (R.uniform(-.5, .5), droop, yaw), Lb / key_)
            o.parent = root
        z += .26 if Rb > 2 else .22; w += 1
    o = put(FRONDS[min(FRONDS)], f'{name} leader', (0, 0, H * .9), (0, math.radians(-82), 0), .9); o.parent = root
    # lights wound round, and baubles nestled among the branches
    kb = Kit()
    for i in range(n_bulbs):
        u = i / n_bulbs; t = 1 - math.sqrt(1 - u * .995)       # (to .93 of the way up: the lights reach the top now)
        a = i * 2.39996 + R.uniform(-.1, .1)
        rr = Rad(t) * R.uniform(.86, 1.0)
        zz = .35 + t * H * .95
        kb.lathe(ball(.032 * (Rb / 2.3) ** .4, 4), MAT['bulb'] if i % 3 else MAT['bulb_gold'], loc=(rr * math.cos(a), rr * math.sin(a), zz), n=6)
    for i in range(max(8, n_bulbs // 24)):                     # and a last little crown of them round the tip, up to the star
        t = .9 + .08 * i / max(8, n_bulbs // 24); a = i * 2.39996 + .7
        rr = Rad(t) * .95; zz = t * H * .985
        kb.lathe(ball(.03 * (Rb / 2.3) ** .4, 4), MAT['bulb'] if i % 2 else MAT['bulb_gold'], loc=(rr * math.cos(a), rr * math.sin(a), zz), n=6)
    for i in range(n_baubles):
        u = (i + .5) / n_baubles; t = 1 - math.sqrt(1 - u * .93)
        a = i * 2.39996 + 1.1 + R.uniform(-.2, .2)
        rr = Rad(t) * R.uniform(.82, .95)
        zz = .3 + t * H * .88
        m = [MAT['gold'], MAT['gold'], MAT['champagne'], MAT['antique'], MAT['red_glass']][i % 5]
        s = R.uniform(.07, .12) * (Rb / 2.3) ** .5
        kb.lathe(ball(s, 8), m, loc=(rr * math.cos(a), rr * math.sin(a), zz - s), n=14)
        kb.lathe([(0, 0), (s * .25, 0), (s * .25, s * .3), (0, s * .3)], MAT['gilt'], loc=(rr * math.cos(a), rr * math.sin(a), zz - .005), n=6)
    o = kb.build(name + ' lights and baubles'); o.parent = root
    # a rope of gold beads spiralling down
    cu = bpy.data.curves.new(name + ' bead rope', 'CURVE'); cu.dimensions = '3D'; cu.bevel_depth = .02 * (Rb / 2.3) ** .5; cu.bevel_resolution = 2
    for strand in range(2):
        sp = cu.splines.new('POLY'); pts = []
        turns = 4.5; N_ = 240
        for i in range(N_ + 1):
            t = .08 + .8 * i / N_; a = strand * math.pi + t * turns * 2 * math.pi
            rr = Rad(t) * .97; zz = .3 + t * H * .9 - .12 * abs(math.sin(a * 3))
            pts.append((rr * math.cos(a), rr * math.sin(a), zz))
        sp.points.add(len(pts) - 1)
        for p_, q in zip(sp.points, pts): p_.co = (*q, 1)
    o = bpy.data.objects.new(name + ' bead rope', cu); link(o, root); cu.materials.append(MAT['gold'])
    if star:
        pts = []
        for i in range(10):
            a = math.pi / 2 + i * math.pi / 5; rr = (.48 if i % 2 == 0 else .2) * (Rb / 2.3) ** .6
            pts.append((rr * math.cos(a), rr * math.sin(a)))
        st = prism(name + ' star', pts, -.06, .06, MAT['star'], 'y', .02)
        st.location = (x, y, z0 + H + .32)
        lathe_o = Kit(); lathe_o.lathe([(0, -.4), (.05, -.38), (.03, -.2), (0, -.18)], MAT['gilt'], n=8)
        so = lathe_o.build(name + ' star stem'); so.location = (x, y, z0 + H + .32)
        point_light(name + ' star light', (x, y - .45, z0 + H + .32), 60, (1, .72, .38), .3, 'tree')
    for j, f in enumerate((.12, .3, .5, .7, .86)):
        point_light(f'{name} inner light {j}', (x, y - Rad(f) * .3, z0 + f * H), light * (1.3 - f), (1, .66, .32), Rad(f) * .5, 'tree')
    return root

# ---------- the long tables ----------
def setting_kit():
    k = Kit()
    k.lathe([(0, 0), (.1, 0), (.135, .012), (.14, .02), (.12, .016), (0, .01)], MAT['pewter'], n=24)
    k.lathe([(0, 0), (.04, 0), (.035, .01), (.008, .02), (.007, .09), (.02, .1), (.042, .14), (.045, .19), (.04, .19), (.038, .145), (0, .12)],
            MAT['gold'], loc=(-.17, .15, 0), n=16)
    k.box(-.1, .1, .175, .187, 0, .006, MAT['pewter'])          # knife and fork either side of the plate
    k.box(-.1, .1, -.187, -.175, 0, .006, MAT['pewter'])
    return k

def candelabra_kit():
    k = Kit()
    k.lathe([(0, 0), (.1, 0), (.1, .02), (.06, .04), (.03, .08), (.02, .3), (.04, .32), (.02, .34), (.018, .42), (0, .42)], MAT['brass'])
    for s in (-1, 1):
        k.box(-.008, .008, *sorted((0, .16 * s)), -.008, .008, MAT['brass'], TRS((0, 0, .36)))
        k.box(-.008, .008, -.008, .008, 0, .06, MAT['brass'], TRS((0, .16 * s, .36)))
    for yy in (-.16, 0, .16):
        zb = .42 if yy == 0 else .42
        k.lathe([(0, 0), (.03, 0), (.03, .015), (.02, .02), (0, .02)], MAT['brass'], loc=(0, yy, zb), n=12)
        h = .2 if yy == 0 else .16
        k.lathe([(0, 0), (.015, 0), (.015, h), (0, h)], MAT['wax'], loc=(0, yy, zb + .015), n=10)
        k.lathe([(0, 0), (.008, .01), (.0085, .022), (.004, .04), (0, .05)], MAT['candle_flame'], loc=(0, yy, zb + .02 + h), n=8)
    return k

def fruit_kit():
    k = Kit()
    k.lathe([(0, 0), (.06, 0), (.05, .02), (.03, .04), (.16, .1), (.17, .11), (.15, .105), (.03, .05), (0, .05)], MAT['gold'], n=20)
    for i in range(11):
        a = i * 2.39996; rr = .09 * math.sqrt((i + .5) / 11); s = R.uniform(.04, .05)
        m = [MAT['apple'], MAT['orange'], MAT['pear'], MAT['apple'], MAT['orange']][i % 5]
        k.lathe(ball(s, 6), m, loc=(rr * math.cos(a), rr * math.sin(a), .1 + s * .8 + (.04 if i < 3 else 0)), n=10)
    for i in range(12):
        k.lathe(ball(.016, 3), MAT['grape'], loc=(.1 + R.uniform(-.03, .03), R.uniform(-.03, .03), .12 - i * .006), n=6)
    return k

def pudding_kit():
    k = Kit()
    k.lathe([(0, 0), (.15, 0), (.16, .015), (0, .012)], MAT['pewter'], n=20)
    k.lathe([(0, .012), (.11, .012)] + [(.11 * math.cos(a), .012 + .11 * math.sin(a)) for a in [math.pi / 2 * i / 6 for i in range(1, 7)]], MAT['pudding'], n=18)
    k.lathe([(0, .125), (.06, .11), (.075, .09), (.068, .085), (.05, .1), (0, .115)], MAT['cream'], n=18)
    for s in (-1, 1):
        k.box(-.05, .05, -.02, .02, -.003, .003, MAT['holly'], TRS((s * .03, 0, .13), (0, s * .3, s * .4)))
    for i in range(3):
        k.lathe(ball(.012, 3), MAT['berry'], loc=(R.uniform(-.012, .012), R.uniform(-.012, .012), .135), n=6)
    return k

def pie_kit():
    k = Kit()
    k.lathe([(0, 0), (.15, 0), (.16, .015), (0, .012)], MAT['pewter'], n=20)
    k.lathe([(0, .012), (.12, .012), (.13, .04), (.125, .055), (.1, .06), (0, .065)], MAT['crust'], n=24)
    return k

def bread_kit():
    k = Kit()
    k.box(-.18, .18, -.1, .1, 0, .025, MAT['bench'])
    for i, (xx, yy) in enumerate(((-.08, -.02), (.06, .03), (.0, -.04))):
        k.lathe(ball(.06, 5), MAT['bread'], mtx=TRS((xx, yy, .05), (0, 0, R.uniform(0, 3)), (1.6, 1.0, .75)), n=10)
    return k

def pitcher_kit():
    k = Kit()
    k.lathe([(0, 0), (.06, 0), (.07, .05), (.065, .14), (.045, .2), (.05, .24), (.045, .245), (0, .2)], MAT['pewter'], n=16)
    k.box(-.008, .008, .06, .1, .08, .2, MAT['pewter'])
    return k

def bench_kit(length):
    k = Kit()
    k.box(-.18, .18, 0, length, .4, .46, MAT['bench'])
    for yy in (.3, length / 2, length - .3):
        k.box(-.14, .14, yy - .04, yy + .04, 0, .4, MAT['bench'])
    k.box(-.03, .03, .3, length - .3, .12, .18, MAT['bench'])
    return k

def table_kit(length):
    k = Kit()
    k.box(-.5, .5, 0, length, TOP - .07, TOP, MAT['table'])
    k.box(-.44, .44, .05, length - .05, TOP - .16, TOP - .07, MAT['table'])
    for yy in (.6, length * .35, length * .65, length - .6):
        k.box(-.06, .06, yy - .06, yy + .06, 0, TOP - .16, MAT['bench'])
        k.box(-.38, .38, yy - .07, yy + .07, 0, .08, MAT['bench'])
    k.box(-.04, .04, .6, length - .6, .2, .28, MAT['bench'])
    return k

def tables():
    L_ = TABLE_Y[1] - TABLE_Y[0]
    tk = table_kit(L_).build('Table mesh', False)
    bk = bench_kit(L_).build('Bench mesh', False)
    st = setting_kit().build('Setting mesh', False)
    cd = candelabra_kit().build('Candelabra mesh', False)
    dishes = [fruit_kit().build('Fruit mesh', False), pudding_kit().build('Pudding mesh', False), pie_kit().build('Pie mesh', False),
              bread_kit().build('Bread mesh', False), pitcher_kit().build('Pitcher mesh', False)]
    for ti, tx in enumerate(TABLES):
        put(tk, f'Table {ti}', (tx, TABLE_Y[0], 0))
        for s in (-1, 1):
            put(bk, f'Bench {ti}{s}', (tx + s * .92, TABLE_Y[0], 0))
            y = TABLE_Y[0] + .45
            while y < TABLE_Y[1] - .3:
                put(st, f'Place {ti}{s} {y:.1f}', (tx + s * .3, y + R.uniform(-.02, .02), TOP), (0, 0, math.pi / 2 * (1 - s) + R.uniform(-.1, .1)))
                y += .62
        # down the middle: candlesticks every three metres, dishes between them, on a runner of pine with tiny lights
        for j, y in enumerate([TABLE_Y[0] + .9 + 3.0 * i for i in range(5)]):
            put(cd, f'Candelabra {ti} {j}', (tx, y, TOP), (0, 0, R.uniform(-.2, .2)))
            point_light(f'Candles {ti} {j}', (tx, y, TOP + .72), 22, (1, .52, .2), .08, 'candle')
            for dk in range(3):
                yy = y + .75 * (dk + 1)
                if yy > TABLE_Y[1] - .4: break
                put(dishes[(ti + j * 3 + dk) % len(dishes)], f'Dish {ti} {j} {dk}', (tx + R.uniform(-.06, .06), yy, TOP), (0, 0, R.uniform(0, 6.3)))
        runner = Kit(); rl = Kit()
        y = TABLE_Y[0] + .2
        while y < TABLE_Y[1] - .2:
            for n_ in range(2):
                a = R.uniform(-1.3, 1.3) + (math.pi if n_ else 0) + math.pi / 2
                runner.merge(SPRIG, TRS((tx + R.uniform(-.12, .12), y, TOP + .015), (R.uniform(-.3, .3), R.uniform(-.2, .2), a), R.uniform(.9, 1.2)))
            if R.random() < .3:
                rl.lathe(ball(.012, 3), MAT['bulb'] if R.random() < .6 else MAT['bulb_gold'], loc=(tx + R.uniform(-.16, .16), y, TOP + .03), n=6)
            if R.random() < .12:
                rl.lathe(ball(.018, 4), MAT['berry'], loc=(tx + R.uniform(-.12, .12), y, TOP + .04), n=6)
            y += .09
        runner.build(f'Table runner {ti}'); rl.build(f'Table runner lights {ti}')

def high_table():
    zt = DAIS_Z + TOP
    y0, y1 = DAIS_Y + .6, DAIS_Y + 1.6
    k = Kit()
    k.box(-5.3, 5.3, y0, y1, zt - .07, zt, MAT['table'])
    k.box(-5.36, 5.36, y0 - .06, y1 + .06, zt, zt + .008, MAT['linen'])
    k.box(-5.36, 5.36, y0 - .065, y0 - .055, DAIS_Z + .12, zt + .008, MAT['linen'])        # the cloth hangs down at the front
    k.box(-5.4, 5.4, y0 - .075, y0 - .065, zt - .32, zt + .006, MAT['velvet'])          # a velvet runner along the front
    k.box(-5.4, 5.4, y0 - .08, y0 - .07, zt - .34, zt - .31, MAT['gilt'])
    for xx in (-5.0, -2.5, 0, 2.5, 5.0):
        k.box(xx - .08, xx + .08, y0 + .3, y0 + .5, DAIS_Z, zt - .07, MAT['bench'])
    k.build('High table')
    st = setting_kit().build('High setting mesh', False)
    cd = candelabra_kit().build('High candelabra mesh', False)
    fr = fruit_kit().build('High fruit mesh', False)
    chair = Kit()
    chair.box(-.26, .26, -.24, .24, .45, .52, MAT['oak'])
    chair.box(-.26, .26, -.2, -.17, .52, .58, MAT['velvet'])
    chair.box(-.27, .27, .2, .27, 0, 1.65, MAT['oak'])
    chair.box(-.2, .2, .18, .2, .62, 1.45, MAT['velvet'])
    for sx in (-.22, .22):
        chair.box(sx - .03, sx + .03, -.22, -.16, 0, .45, MAT['oak'])
        chair.lathe(ball(.05, 4), MAT['gilt'], loc=(sx, .235, 1.7), n=8)
    ch = chair.build('Chair mesh', False)
    big = Kit(); big.merge(chair, TRS(scale=(1.15, 1.0, 1.3))); bc = big.build('Great chair mesh', False)
    for i, xx in enumerate([-4.6 + 1.15 * j for j in range(9)]):
        put(bc if abs(xx) < .1 else ch, f'High chair {i}', (xx, y1 + .4, DAIS_Z))
        put(st, f'High place {i}', (xx, y1 - .3, zt + .008), (0, 0, math.pi))
    for j, xx in enumerate((-4.0, -1.7, 1.7, 4.0)):
        put(cd, f'High candelabra {j}', (xx, y0 + .45, zt + .008), (0, 0, math.pi / 2))
        point_light(f'High candles {j}', (xx, y0 + .45, zt + .74), 30, (1, .6, .28), .08, 'candle')
    put(fr, 'High fruit', (0, y0 + .45, zt + .008), scale=1.4)
    garland([Vector((-5.4, y0 - .1, zt + .02)), Vector((5.4, y0 - .1, zt + .02))], .22, 6, .08, name='High table garland')

# ---------- fire bowls, wreaths, garlands on the walls ----------
def wall_dressing():
    bowl = Kit()
    bowl.box(-.06, .06, -.06, .06, -.6, .02, MAT['iron'], TRS((.3, 0, 0), (0, math.radians(-35), 0)))
    bowl.box(0, .62, -.05, .05, -.05, .05, MAT['iron'], TRS((0, 0, -.12)))
    bowl.lathe([(0, -.22), (.08, -.2), (.06, -.14), (.1, -.1), (.32, .02), (.36, .1), (.33, .1), (.29, .03), (0, -.04)], MAT['iron'], loc=(.68, 0, 0), n=20)
    bowl.lathe([(0, 0), (.3, 0), (.2, .07), (0, .09)], MAT['ember'], loc=(.68, 0, .0), n=14)
    bm = bowl.build('Fire bowl mesh', False)
    wr = wreath_kit(.5).build('Wreath mesh', False)
    for sgn in (-1, 1):
        for yp in PIERS[1:]:
            xf = sgn * (HW - .45)
            zb = 3.7 + (DAIS_Z if yp > DAIS_Y else 0)
            put(bm, f'Fire bowl {sgn} {yp}', (xf, yp, zb), (0, 0, 0 if sgn < 0 else math.pi))
            fx = sgn * (HW - .45 - .68)
            fire(f'Fire {sgn} {yp}', (fx, yp, zb + .01), .3, 1.0)
            point_light(f'Fire bowl light {sgn} {yp}', (fx, yp, zb + .45), float(A.get('bowl', 70)), (1, .42, .12), .25, 'fire')
            put(wr, f'Wreath {sgn} {yp}', (sgn * (HW - .5), yp, 6.3 + (DAIS_Z if yp > DAIS_Y else 0)), (0, 0, -math.pi / 2 * sgn))
        # garland swags along the string course, pier to pier
        pts = [Vector((sgn * (HW - .2), yp, SILL + .05)) for yp in PIERS]
        garland(pts, .55, 1, .1, name=f'Wall garland {sgn}')

def far_wall_dressing():
    """The far wall either side of the great window: a big wreath on each side, pine along the cornice, and tall
    iron candle-stands on the dais flanking the tree."""
    wr = bpy.data.objects['Wreath mesh']
    for s_ in (-1, 1):
        put(wr, f'Far wreath {s_}', (s_ * 5.4, YE - .2, 7.4), (0, 0, 0), 2.1)
        # a tall pricket stand: a tripod foot, a long stem, a ring of seven candles
        x, y = s_ * 3.7, TREE[1] - 1.2
        k = Kit()
        k.lathe([(0, 0), (.35, 0), (.3, .06), (.08, .2), (.05, .4), (.035, 2.3), (.06, 2.36), (.04, 2.42), (0, 2.42)], MAT['iron'], n=12)
        k.lathe([(.2, 2.4), (.42, 2.44), (.44, 2.48), (.2, 2.46)], MAT['iron'], n=20)
        for i in range(7):
            a = 2 * math.pi * i / 7
            cx, cy = .32 * math.cos(a), .32 * math.sin(a)
            h = .26 if i % 2 else .34
            k.lathe([(0, 0), (.022, 0), (.022, h), (0, h)], MAT['wax'], loc=(cx, cy, 2.47), n=10)
            k.lathe([(0, 0), (.011, .012), (.012, .03), (.005, .055), (0, .068)], MAT['candle_flame'], loc=(cx, cy, 2.48 + h), n=8)
        k.lathe([(0, 2.48), (.04, 2.48), (.03, 2.9), (0, 2.95)], MAT['wax'], n=10)
        k.lathe([(0, 0), (.012, .012), (.013, .032), (.006, .06), (0, .075)], MAT['candle_flame'], loc=(0, 0, 2.96), n=8)
        o = k.build(f'Candle stand {s_}'); o.location = (x, y, DAIS_Z)
        point_light(f'Candle stand light {s_}', (x, y - .2, DAIS_Z + 3.0), 45, (1, .52, .2), .3, 'candle')
    for s_ in (-1, 1):
        garland([Vector((s_ * (HW - .4), YE - .3, WALL - .4)), Vector((s_ * (FAR_W + .5), YE - .3, WALL - .4))], .45, 2, .1, name=f'Far garland {s_}')

# ---------- the banners ----------
HOUSES = [('Emberhart', '#e2553f', '#5a1410', 'stag', -1, 13), ('Quillmoor', '#5b93f0', '#122a57', 'heron', 1, 13),
          ('Hearthwell', '#e8b93e', '#5a4108', 'hare', -1, 17), ('Duskthorn', '#a56be0', '#2f1552', 'fox', 1, 17)]
BW, BH, TAIL = 1.5, 4.4, .55

def emblem(kind):
    """Plain silhouettes in emblem space (about -0.45..0.45 each way): lists of ('poly', pts), ('stroke', pts, w),
    ('ell', cx, cz, rx, rz, rot)."""
    if kind == 'stag':
        head = [(0, -.42), (.07, -.4), (.1, -.3), (.12, -.12), (.16, .02), (.14, .1), (.08, .14), (0, .15)]
        head = head + [(-x, z) for x, z in head[::-1]][1:-1]
        out = [('poly', head)]
        for s in (1, -1):
            out += [('poly', [(s * .13, .05), (s * .36, .15), (s * .38, .1), (s * .18, -.02)]),
                    ('stroke', [(s * .06, .13), (s * .14, .26), (s * .2, .36), (s * .22, .47)], .04),
                    ('stroke', [(s * .12, .22), (s * .27, .24)], .032), ('stroke', [(s * .17, .32), (s * .33, .39)], .032),
                    ('stroke', [(s * .2, .41), (s * .12, .48)], .03)]
        return out
    if kind == 'heron':
        return [('ell', .08, -.02, .2, .1, -.35), ('poly', [(.22, -.06), (.4, -.22), (.18, -.12)]),
                ('stroke', [(-.06, .04), (-.13, .14), (-.07, .24), (-.05, .3), (-.11, .36)], .055),
                ('ell', -.12, .37, .055, .038, 0), ('poly', [(-.16, .39), (-.4, .345), (-.16, .355)]),
                ('stroke', [(-.09, .39), (.05, .44)], .016),
                ('stroke', [(.04, -.1), (.03, -.45)], .022), ('stroke', [(.1, -.1), (.16, -.27), (.12, -.45)], .022),
                ('stroke', [(.03, -.45), (-.06, -.46)], .018), ('stroke', [(.12, -.45), (.03, -.46)], .018)]
    if kind == 'hare':
        return [('ell', -.05, -.15, .24, .2, 0), ('ell', -.12, -.24, .2, .14, 0), ('ell', .1, -.06, .12, .15, 0),
                ('ell', .18, .1, .12, .085, .3), ('stroke', [(.12, .15), (.06, .32), (.01, .46)], .06),
                ('stroke', [(.18, .16), (.18, .33), (.22, .46)], .06), ('ell', -.31, -.11, .06, .06, 0),
                ('stroke', [(.14, -.12), (.17, -.38)], .05), ('ell', -.06, -.37, .2, .045, 0), ('ell', .21, -.38, .06, .03, 0)]
    tail = []
    for i in range(25):                          # the brush: a crescent round the feet, thick in the middle
        t = i / 24; a = math.radians(25 - 205 * t); r = .4
        tail.append((.02 + r * math.cos(a), -.1 + r * math.sin(a) * .8))
    for i in range(24, -1, -1):
        t = i / 24; a = math.radians(25 - 205 * t); r = .4 - .17 * math.sin(math.pi * (.08 + .92 * t)) - .01
        tail.append((.02 + r * math.cos(a), -.1 + r * math.sin(a) * .8))
    return [('ell', .07, -.12, .15, .24, .12), ('ell', -.05, .07, .1, .15, -.35),
            ('poly', [(-.38, .22), (-.22, .16), (-.07, .15), (.02, .22), (.04, .32), (.08, .47), (-.02, .38), (-.07, .38), (-.14, .48),
                      (-.15, .33), (-.25, .27)]),
            ('poly', tail), ('stroke', [(-.06, -.05), (-.1, -.38)], .045), ('stroke', [(.01, -.08), (-.03, -.38)], .045)]

def shape_mask(X, Z, shapes):
    m_ = np.zeros(X.shape, bool)
    for sh in shapes:
        if sh[0] == 'poly':
            pts = sh[1]; ins = np.zeros(X.shape, bool); n = len(pts)
            for i in range(n):
                (x1, z1), (x2, z2) = pts[i], pts[(i + 1) % n]
                cond = (z1 > Z) != (z2 > Z)
                xint = (x2 - x1) * (Z - z1) / ((z2 - z1) if z2 != z1 else 1e-9) + x1
                ins ^= cond & (X < xint)
            m_ |= ins
        elif sh[0] == 'stroke':
            pts, w = sh[1], sh[2]
            for (x1, z1), (x2, z2) in zip(pts, pts[1:]):
                dx, dz = x2 - x1, z2 - z1; l2 = dx * dx + dz * dz
                t = np.clip(((X - x1) * dx + (Z - z1) * dz) / l2, 0, 1)
                m_ |= (X - x1 - t * dx) ** 2 + (Z - z1 - t * dz) ** 2 < (w / 2) ** 2
        else:
            _, cx, cz, rx, rz, rot = sh
            ca, sa = math.cos(rot), math.sin(rot)
            u = (X - cx) * ca + (Z - cz) * sa; v = -(X - cx) * sa + (Z - cz) * ca
            m_ |= (u / rx) ** 2 + (v / rz) ** 2 < 1
    return m_

def banner_image(name, kind):
    """The banner's pattern as a picture: red channel = gold, green channel = the dark house colour."""
    Wp, Hp, ss = 340, 1000, 2
    u = (np.arange(Wp * ss) + .5) / (Wp * ss); v = (np.arange(Hp * ss) + .5) / (Hp * ss)
    U, V = np.meshgrid(u, v)
    X = (U - .5) * BW; Z = V * BH
    notch = TAIL * (1 - np.abs(2 * U - 1))
    edge = np.minimum(np.minimum(BW / 2 - np.abs(X), BH - Z), (Z - notch) * .93)
    gold = (edge < .075) | ((edge > .115) & (edge < .135))
    dark = (edge >= .075) & (edge <= .115)
    Zc = BH * .64
    rr = np.sqrt(X ** 2 + (Z - Zc) ** 2)
    gold |= (rr > .55) & (rr < .61)
    disc = rr <= .55
    dark |= disc
    em = shape_mask(X / 1.05, (Z - Zc) / 1.05, emblem(kind))
    gold |= disc & em
    dark &= ~gold
    # a small gold lozenge above the notch, and three dots
    lz = (np.abs(X) / .14 + np.abs(Z - (TAIL + .55)) / .2) < 1
    gold |= lz
    for dx in (-.25, 0, .25):
        gold |= (X - dx) ** 2 + (Z - (TAIL + 1.05)) ** 2 < .035 ** 2
    def down(a): return a.reshape(Hp, ss, Wp, ss).mean(axis=(1, 3))
    g, d = down(gold.astype(np.float32)), down(dark.astype(np.float32))
    img = bpy.data.images.new(name, Wp, Hp, alpha=False)
    img.colorspace_settings.name = 'Non-Color'          # before the pixels: changing it afterwards clears them
    px = np.zeros((Hp, Wp, 4), np.float32); px[..., 0] = g; px[..., 1] = d; px[..., 3] = 1
    img.pixels.foreach_set(px.ravel())
    img.update()
    if A.get('dump'):                            # --dump DIR: save the patterns to look at
        img.filepath_raw = os.path.join(A['dump'], name + '.png'); img.file_format = 'PNG'; img.save()
    img.pack()
    return img

def banners():
    for name, main, dark, kind, sgn, yb in HOUSES:
        img = banner_image(f'{name} banner pattern', kind)
        m = mat(f'{name} banner', lin(main), .62, sheen=.8, sheen_roughness=.35)
        tx = N(m, 'ShaderNodeTexImage'); tx.image = img; tx.interpolation = 'Cubic'
        uv = N(m, 'ShaderNodeUVMap'); L(m, uv.outputs[0], tx.inputs['Vector'])
        sp = N(m, 'ShaderNodeSeparateColor'); L(m, tx.outputs['Color'], sp.inputs[0])
        nz = N(m, 'ShaderNodeTexNoise', Scale=90.0, Detail=6.0); L(m, obj_coords(m), nz.inputs['Vector'])
        field = mixc(m, map_r(m, nz.outputs['Fac'], .3, .7, 0, .25), lin(main), tuple(x * .7 for x in lin(main)))
        L(m, mixc(m, sp.outputs['Green'], field, lin(dark)), P(m).inputs['Base Color'])
        gm = P(MAT['gilt'])
        gb = N(m, 'ShaderNodeBsdfPrincipled'); gb.inputs['Base Color'].default_value = (1.0, .72, .33, 1)
        gb.inputs['Metallic'].default_value = 1.0; gb.inputs['Roughness'].default_value = .32
        mx = N(m, 'ShaderNodeMixShader'); out = m.node_tree.nodes['Material Output']
        L(m, sp.outputs['Red'], mx.inputs['Fac']); L(m, P(m).outputs[0], mx.inputs[1]); L(m, gb.outputs[0], mx.inputs[2])
        L(m, mx.outputs[0], out.inputs['Surface'])
        bump_from(m, nz.outputs['Fac'], .15, .005)
        # the cloth: a grid hanging in soft folds, cut into two tails at the bottom
        nx, ny = 28, 48; verts, faces, uvs = [], [], []
        ph = R.uniform(0, 6.3)
        for j in range(ny + 1):
            for i in range(nx + 1):
                u = i / nx; zb = TAIL * (1 - abs(2 * u - 1))
                z = zb + (BH - zb) * j / ny
                amp = .045 * (.3 + .7 * (1 - z / BH))
                verts.append(((u - .5) * BW, amp * math.sin(u * 2 * math.pi * 2.2 + ph), z))
                uvs.append((u, z / BH))
        for j in range(ny):
            for i in range(nx):
                a = j * (nx + 1) + i
                faces.append((a, a + 1, a + nx + 2, a + nx + 1))
        o = mesh_from(f'{name} banner', verts, faces); assign(o, m)
        uvl = o.data.uv_layers.new(name='UVMap')
        for poly in o.data.polygons:
            for li in poly.loop_indices:
                uvl.data[li].uv = uvs[o.data.loops[li].vertex_index]
        for poly in o.data.polygons: poly.use_smooth = True
        bx = sgn * 5.35; by = yb - .32; top = WALL - .35
        o.location = (bx, by, top - BH)
        # a gilt rod with knobs, hung by cords from the hammer beam, and a tassel on each tail
        k = Kit()
        k.lathe([(0, -BW / 2 - .12), (.03, -BW / 2 - .12), (.03, BW / 2 + .12), (0, BW / 2 + .12)], MAT['gilt'], mtx=TRS((bx, by, top + .02), (0, math.pi / 2, 0)), n=10)
        for s in (-1, 1):
            k.lathe(ball(.06, 4), MAT['gilt'], loc=(bx + s * (BW / 2 + .15), by, top + .02), n=10)
            k.box(-.008, .008, -.008, .008, 0, .36, MAT['gilt'], TRS((bx + s * BW / 2 * .8, by + .1, top + .02), (math.radians(-17), 0, 0)))
            k.lathe([(0, .2), (.02, .18), (.035, .05), (.04, 0), (0, -.01)], MAT['gilt'], loc=(bx + s * BW / 2, by + .03, top - BH - .2), n=10)
        k.build(f'{name} rod')

# ---------- the lantern ----------
def lantern():
    """A big old lantern of brass and glass on a long chain: six-sided, a pierced crown and a dome on top, a long
    drop below. The glass is empty; the game draws the flame at FLAME. Built around its flame point, then scaled up
    by LANTERN_SCALE (it is big: about 2.5 m from finial to ring)."""
    x, y, zf = 0.0, 0.0, 0.0
    zb, zt = zf - .4, zf + .5            # bottom and top of the glass
    k = Kit()
    # the drop below: a faceted pendant ending in a finial
    k.lathe([(0, zb - .95), (.05, zb - .9), (.03, zb - .82), (.08, zb - .72), (.06, zb - .62), (.14, zb - .5), (.26, zb - .34), (.42, zb - .2),
             (.53, zb - .1), (.55, zb - .04), (.5, zb), (0, zb)], MAT['brass'], loc=(x, y, 0), n=6, smooth=False)
    k.lathe([(.56, zb - .06), (.6, zb - .02), (.6, zb + .02), (.56, zb + .05), (.5, zb + .05)], MAT['gilt'], loc=(x, y, 0), n=6, smooth=False)
    # an empty brass burner cup inside, waiting
    k.lathe([(0, zb), (.09, zb), (.1, zb + .08), (.07, zb + .1), (0, zb + .09)], MAT['brass'], loc=(x, y, 0), n=12)
    # the glass: six panes
    k.lathe([(.5, zb + .02), (.5, zt)], MAT['lantern_glass'], loc=(x, y, 0), n=6, smooth=False)
    # brass posts on the six corners, a band round the middle, and scrolls on each post
    for i in range(6):
        a = i * math.pi / 3
        cx, cy = x + .52 * math.cos(a), y + .52 * math.sin(a)
        mt = TRS((cx, cy, 0), (0, 0, a))
        k.box(-.035, .035, -.035, .035, zb - .02, zt + .04, MAT['brass'], mt)
        k.lathe(ball(.045, 4), MAT['gilt'], loc=(cx, cy, zt + .1), n=8)
        # a scroll: a little ring standing out from each post
        rv, rf = torus_geo(.09, .016, 12, 5)
        k.add(rv, rf, MAT['brass'], TRS((x + .64 * math.cos(a), y + .64 * math.sin(a), zf + .05), (math.pi / 2, 0, a + math.pi / 2)), True)
        # glazing bars across each pane
        a2 = a + math.pi / 6
        mx_, my_ = x + .45 * math.cos(a2), y + .45 * math.sin(a2)
        k.box(-.012, .012, -.25, .25, -.012, .012, MAT['brass'], TRS((x + .44 * math.cos(a2), y + .44 * math.sin(a2), zf + .05), (0, 0, a2)))
        k.box(-.012, .012, -.012, .012, zb, zt, MAT['brass'], TRS((x + .44 * math.cos(a2), y + .44 * math.sin(a2), 0), (0, 0, a2)))
    # the crown: a gallery, pierced cusps, a dome, a finial and the ring the chain hangs from
    k.lathe([(.5, zt), (.6, zt + .02), (.62, zt + .08), (.55, zt + .1), (.5, zt + .1)], MAT['gilt'], loc=(x, y, 0), n=6, smooth=False)
    for i in range(12):
        a = i * math.pi / 6
        k.lathe([(0, 0), (.05, 0), (.03, .1), (0, .2)], MAT['gilt'], loc=(x + .54 * math.cos(a), y + .54 * math.sin(a), zt + .1), n=6)
    k.lathe([(.5, zt + .1), (.48, zt + .2), (.4, zt + .32), (.28, zt + .42), (.16, zt + .48), (.1, zt + .52), (.06, zt + .6), (.09, zt + .66),
             (.05, zt + .72), (.04, zt + .82), (0, zt + .82)], MAT['brass'], loc=(x, y, 0), n=12)
    rv, rf = torus_geo(.1, .022, 16, 6)
    k.add(rv, rf, MAT['brass'], TRS((x, y, zt + .93), (math.pi / 2, 0, 0)), True)
    o = k.build('The Lantern'); o.location = FLAME; o.scale = (LANTERN_SCALE,) * 3
    # the chain, link by link, up to the ridge
    x, y = FLAME.x, FLAME.y
    ch = Kit(); z = FLAME.z + LANTERN_SCALE * (zt + 1.02); i = 0
    rv, rf = torus_geo(.07, .018, 10, 5, 1.0)
    while z < APEX - .4:
        ch.add(rv, rf, MAT['iron'], TRS((x, y, z), (math.pi / 2, 0, (i % 2) * math.pi / 2), (1, 1.7, 1)), True)
        z += .19; i += 1
    ch.build('Lantern chain')
    k2 = Kit(); k2.lathe([(0, 0), (.25, 0), (.2, .12), (0, .14)], MAT['iron'], loc=(x, y, APEX - .45), n=10); k2.build('Chain rose')

# ---------- the entrance hall and the great doors (seen in the film) ----------
def vestibule():
    """The entrance hall outside the great doors: stone walls, a barrel vault with ribs, a red runner, torches
    either side of the doors, two dressed trees, pine over the arch."""
    y0, y1, w, zs = -13.0, -1.0, 4.2, 6.5
    block('Vestibule floor', -w, w, y0, y1, -.1, 0, MAT['floor'])
    for sgn in (-1, 1):
        x0, x1 = sorted((sgn * w, sgn * (w + .8)))
        block(f'Vestibule wall {sgn} a', x0, x1, y0, -7.2, 0, zs, MAT['wall_y'])
        block(f'Vestibule wall {sgn} b', x0, x1, -4.8, y1, 0, zs, MAT['wall_y'])
        block(f'Vestibule wall {sgn} c', x0, x1, -7.2, -4.8, 0, 2.2, MAT['wall_y'])
        block(f'Vestibule wall {sgn} d', x0, x1, -7.2, -4.8, 5.4, zs, MAT['wall_y'])
        g = mesh_from(f'Vestibule window {sgn}', [(0, -1.2, 0), (0, 1.2, 0), (0, 1.2, 3.2), (0, -1.2, 3.2)], [(0, 1, 2, 3)])
        g.location = (sgn * (w + .6), -6.0, 2.2); assign(g, SIDE_GLASS)
        rect_light(f'Vestibule moon {sgn}', (sgn * (w + 1.6), -6.0, 4.5), (0, sgn * 60, 0), 2.0, 3.0, 160, (.55, .68, 1.0), 'moon')
        block(f'Vestibule string {sgn}', *sorted((sgn * w, sgn * (w - .12))), y0, y1, zs - .2, zs, MAT['trim'], .01)
    vk = Kit()
    n = 24
    for i in range(n):
        a0, a1 = math.pi * i / n, math.pi * (i + 1) / n
        p = [(w * math.cos(a0), zs + w * math.sin(a0)), (w * math.cos(a1), zs + w * math.sin(a1))]
        vk.add([(p[0][0], y0, p[0][1]), (p[1][0], y0, p[1][1]), (p[1][0], y1, p[1][1]), (p[0][0], y1, p[0][1])], [(0, 1, 2, 3)], MAT['wall_x'])
    vk.build('Vestibule vault')
    for yr in (-10.5, -7.0, -3.5):
        prism(f'Vault rib {yr}', band_pts(0, zs, w - .25, w, 0, math.pi, 24), yr - .18, yr + .18, MAT['trim'], 'y')
    block('Vestibule back', -w, w, y0 - .5, y0, 0, 11, MAT['wall_x'])
    # a long red runner up to the doors
    rug = mat('Runner', (.2, .015, .02), .85, sheen=.8)
    tc = N(rug, 'ShaderNodeTexCoord'); sep = N(rug, 'ShaderNodeSeparateXYZ'); L(rug, tc.outputs['Object'], sep.inputs[0])
    border = M(rug, 'GREATER_THAN', M(rug, 'ABSOLUTE', sep.outputs['X']), .78)
    L(rug, mixc(rug, border, (.2, .015, .02), (.55, .36, .1)), P(rug).inputs['Base Color'])
    block('Runner', -.95, .95, y0 + .5, y1 - .3, 0, .012, rug)
    # torches either side of the doors
    for sgn in (-1, 1):
        tx = sgn * 3.1
        k = Kit()
        k.box(-.06, .06, -.02, .3, -.06, .06, MAT['iron'], TRS((tx, y1 - .3, 3.0)))
        k.lathe([(0, -.3), (.04, -.3), (.09, 0), (.12, .08), (.1, .1), (0, .05)], MAT['iron'], loc=(tx, y1 - .35, 3.3), n=12)
        k.build(f'Torch {sgn}')
        fire(f'Torch fire {sgn}', (tx, y1 - .35, 3.36), .13, .55)
        point_light(f'Torch light {sgn}', (tx, y1 - .6, 3.75), 80, (1, .45, .15), .15, 'fire')
        tree(f'Door tree {sgn}', sgn * 3.15, -4.4, 0.55, 3.0, .95, 110, 28, star=False, light=40)
        tub = Kit(); tub.lathe([(0, 0), (.5, 0), (.6, .55), (0, .55)], MAT['oak'], n=20); tub.lathe([(.52, .1), (.56, .1), (.6, .45), (.62, .5), (.58, .5)], MAT['brass'], n=20)
        o = tub.build(f'Door tree tub {sgn}'); o.location = (sgn * 3.15, -4.4, 0)
    # pine over the arch, and a wreath above the keystone
    pts = [Vector((u, y1 - .22, z + .45)) for u, z in arch_pts(DOOR_W + .38, DOOR_RA + .38, DOOR_SPRING, 6)]
    garland(pts, .12, 1, .1, name='Arch garland')
    put(bpy.data.objects['Wreath mesh'], 'Door wreath', (0, y1 - .3, 7.9), (0, 0, 0), 1.0) if 'Wreath mesh' in bpy.data.objects else None
    rect_light('Vestibule fill', (0, -12.0, 5.5), (75, 0, 0), 6.0, 3.0, 75, (1, .7, .45), 'door')

def door_leaf(sgn):
    """One leaf of the great doors: oak planks, iron straps with studs, a ring handle, a wreath. sgn -1 is the left
    leaf (hinged at x = -DOOR_W), +1 the right. Hinged at the hall-side face of the wall; opens into the hall."""
    hinge = empty(f'Door hinge {sgn}', (sgn * DOOR_W, 0, 0))
    gap = .012
    xs = [-DOOR_W + i * (DOOR_W - gap) / 10 for i in range(11)] if sgn < 0 else [gap + i * (DOOR_W - gap) / 10 for i in range(11)]
    outline = [(-DOOR_W, 0), (-gap, 0)] if sgn < 0 else [(gap, 0), (DOOR_W, 0)]
    half = arch_pts(DOOR_W, DOOR_RA, DOOR_SPRING, 24)
    if sgn < 0:
        arc_ = [p for p in half if p[0] <= -gap]
        outline = [(-DOOR_W, 0), (-gap, 0), (-gap, arch_z(-gap, DOOR_W, DOOR_RA, DOOR_SPRING))] + arc_[::-1]
    else:
        arc_ = [p for p in half if p[0] >= gap]
        outline = [(gap, 0), (DOOR_W, 0)] + arc_[::-1] + [(gap, arch_z(gap, DOOR_W, DOOR_RA, DOOR_SPRING))]
    loc = [(x - sgn * DOOR_W, z) for x, z in outline]
    leaf = prism(f'Door leaf {sgn}', loc, -.16, 0, MAT['door'], 'y', .01, parent=hinge)
    # planks: shallow grooves on the outer face
    k = Kit()
    for x in xs[1:-1]:
        lx = x - sgn * DOOR_W
        k.box(lx - .006, lx + .006, -.168, -.158, .02, arch_z(x, DOOR_W, DOOR_RA, DOOR_SPRING) - .05, MAT['soot'])
    # iron straps across, with round studs, and a curl at each end
    for z in (.7, 2.4, 4.0):
        zz = min(z, arch_z(-gap * sgn, DOOR_W, DOOR_RA, DOOR_SPRING) - .2)
        x0, x1 = sorted((0, -sgn * (DOOR_W - gap - .05)))
        k.box(x0, x1, -.19, -.16, zz - .06, zz + .06, MAT['iron'])
        xx = x0 + .1
        while xx < x1 - .05:
            k.lathe(ball(.022, 3), MAT['iron'], mtx=TRS((xx, -.19, zz), (math.pi / 2, 0, 0)), n=6)
            xx += .22
        rv, rf = torus_geo(.11, .025, 14, 5)
        k.add(rv, rf, MAT['iron'], TRS((-sgn * (DOOR_W - .15), -.185, zz + .11), (math.pi / 2, 0, 0)))
    # studs in a grid between the straps
    for z in (1.5, 3.2):
        xx = .2
        while xx < DOOR_W - .15:
            k.lathe(ball(.018, 3), MAT['iron'], mtx=TRS((-sgn * xx, -.17, z), (math.pi / 2, 0, 0)), n=6)
            xx += .3
    # a great iron ring handle near the middle
    k.lathe([(0, 0), (.09, 0), (.09, .03), (0, .03)], MAT['iron'], mtx=TRS((-sgn * (DOOR_W - .3), -.16, 1.6), (math.pi / 2, 0, 0)), n=12)
    rv, rf = torus_geo(.17, .022, 18, 6)
    k.add(rv, rf, MAT['iron'], TRS((-sgn * (DOOR_W - .3), -.21, 1.43), (math.pi / 2 - .15, 0, 0)), True)
    o = k.build(f'Door ironwork {sgn}'); o.parent = hinge
    if 'Wreath mesh' in bpy.data.objects:
        w = put(bpy.data.objects['Wreath mesh'], f'Door leaf wreath {sgn}', (-sgn * DOOR_W * .5, -.24, 3.3), (0, 0, 0), .9)
        w.parent = hinge
    return hinge

def doors():
    hinges = [door_leaf(-1), door_leaf(1)]
    return hinges

# ---------- the air: a faint warm haze that catches the light ----------
def haze_volume(density):
    o = block('Hall air', -HW, HW, .05, YE, 0, 10.5, mat('Air', (1, 1, 1), 1))     # up to the roof: the sky stays clear
    m, out = bare('Hall air')
    pv = N(m, 'ShaderNodeVolumePrincipled'); pv.inputs['Density'].default_value = density
    pv.inputs['Anisotropy'].default_value = .55; pv.inputs['Color'].default_value = (1, .92, .82, 1)
    L(m, pv.outputs[0], out.inputs['Volume'])
    assign(o, m); o.visible_shadow = False
    return o

# ---------- lights for the whole hall ----------
def hall_lights():
    rect_light('Hall fill', (0, .3, 5.0), (80, 0, 0), 12.0, 4.0, 30, (1, .62, .36), 'fill')
    rect_light('Moon through the great window', (0, YE + 7, 9), (-70, 0, 0), 7.0, 10.0, 600, (.55, .68, 1.0), 'moon')
    rect_light('Ceiling sky light', (0, 13, APEX + 3), (0, 0, 0), 14.0, 26.0, 90, (.5, .62, 1.0), 'moon')
    rect_light('Tree front glow', (0, TREE[1] - 3.0, 4.0), (95, 0, 0), 4.0, 6.0, 110, (1, .7, .4), 'fill')

def set_state(state):
    k = {'normal': dict(fire=1.0, candle=1.0, tree=1.0, fill=1.0, flame=1.0, bulb=1.0, ember=1.0),
         'hush':   dict(fire=.08, candle=.12, tree=.06, fill=.22, flame=.12, bulb=.1, ember=.25)}[state]
    for grp in ('fire', 'candle', 'tree', 'fill'):
        for o in LIGHTS[grp]: o.data.energy = o['base'] * k[grp]
    for m in EMIT['flame'] + EMIT['candle']:
        m.node_tree.nodes['Emission'].inputs['Strength'].default_value = m['strength'] * k['flame']
    for m in EMIT['bulb'][:2]:
        m.node_tree.nodes['Emission'].inputs['Strength'].default_value *= k['bulb']
    P(MAT['star']).inputs['Emission Strength'].default_value *= k['bulb']
    MAT['ember'].node_tree.nodes['Emission'].inputs['Strength'].default_value *= k['ember']

# ---------- the camera ----------
def aim_cam(cam, pitch, yaw=0.0):
    cam.rotation_euler = (math.radians(90 + pitch), 0, math.radians(yaw))

def build_camera():
    (x, y, z), pitch, lens = CAM_END
    cam = camera((x, y, z), (x, y + 10, z), lens=lens)
    cam.data.sensor_fit = 'HORIZONTAL'; cam.data.sensor_width = 36
    cam.data.clip_end = 400
    aim_cam(cam, pitch)
    return cam

def doors_animation(cam, hinges):
    """The film: hold on the closed doors while a seam of gold light grows between them; then they swing open on
    their own, heavy and slow; the camera glides up the runner and through, ending on the hall still's framing."""
    (xe, ye, ze), pe, le = CAM_END
    def at(f, loc, pitch, lens):
        cam.location = loc; cam.keyframe_insert('location', frame=f)
        aim_cam(cam, pitch); cam.keyframe_insert('rotation_euler', frame=f)
        cam.data.lens = lens; cam.data.keyframe_insert('lens', frame=f)
    at(1, (0, -8.0, 1.95), 9.0, le)
    at(26, (0, -7.75, 1.95), 9.3, le)          # holding, barely creeping, while the seam of light grows
    at(100, (xe, ye, ze), pe, le)
    for h in hinges:
        sg = -1 if h.location.x < 0 else 1       # left leaf turns +z, right leaf -z, both into the hall
        h.rotation_euler = (0, 0, 0); h.keyframe_insert('rotation_euler', frame=1); h.keyframe_insert('rotation_euler', frame=18)
        h.rotation_euler = (0, 0, math.radians(-sg * 5)); h.keyframe_insert('rotation_euler', frame=30)
        h.rotation_euler = (0, 0, math.radians(-sg * 97)); h.keyframe_insert('rotation_euler', frame=78)
    # the seam of light: a thin glowing strip in the gap (and along the threshold), and the light it throws
    seam = emit('Door seam', (1.0, .58, .2), 0.0)
    zt = arch_z(0, DOOR_W, DOOR_RA, DOOR_SPRING)
    s1 = mesh_from('Door seam', [(-.011, -.09, .01), (.011, -.09, .01), (.011, -.09, zt - .02), (-.011, -.09, zt - .02)], [(0, 1, 2, 3)])
    s2 = mesh_from('Threshold seam', [(-DOOR_W, -.09, .0), (DOOR_W, -.09, .0), (DOOR_W, -.09, .012), (-DOOR_W, -.09, .012)], [(0, 1, 2, 3)])
    for o in (s1, s2): assign(o, seam); o.visible_shadow = False
    st = seam.node_tree.nodes['Emission'].inputs['Strength']
    for f, v in ((1, .0), (4, .4), (12, 4.0), (20, 12.0), (27, 14.0), (32, 5.0), (36, 0.0)):
        st.default_value = v; st.keyframe_insert('default_value', frame=f)
    for o in (s1, s2):
        o.scale = (1, 1, 1); o.keyframe_insert('scale', frame=35)
        o.scale = (0, 0, 0); o.keyframe_insert('scale', frame=37)
    sl = rect_light('Seam light', (0, -1.25, zt / 2), (-90, 0, 0), .05, zt, 0, (1, .6, .25), 'door')
    for f, v in ((1, 0), (12, 60), (22, 220), (30, 260), (42, 0)):
        sl.data.energy = v; sl.data.keyframe_insert('energy', frame=f)
    fl = rect_light('Doorway flood', (0, -1.3, 3.0), (-90, 0, 0), 3.6, 5.5, 0, (1, .6, .3), 'door')
    for f, v in ((24, 0), (45, 260), (70, 500), (80, 400), (90, 0)):
        fl.data.energy = v; fl.data.keyframe_insert('energy', frame=f)
    # golden motes slipping out through the seam, then the opening, drifting toward us
    mote = emit('Mote', (1.0, .62, .25), 9.0)
    mk = Kit(); mk.lathe(ball(.008, 3), mote, n=6); src = mk.build('Mote mesh', False)
    for i in range(45):
        f0 = R.randint(8, 60)
        x, z = R.uniform(-.05, .05) if f0 < 26 else R.uniform(-1.4, 1.4), R.uniform(.3, 5.5)
        o = put(src, f'Mote {i}', (x, .2, z)); o.visible_shadow = False
        key(o, 1, loc=(x, .2, z), scale=0.0); key(o, f0, loc=(x, -.1, z), scale=0.0)
        key(o, f0 + 5, scale=R.uniform(.7, 1.4))
        key(o, min(f0 + 50, 100), loc=(x * 1.6 + R.uniform(-1, 1), -.1 - R.uniform(2.5, 5.5), z + R.uniform(-.3, 1.0)), scale=.2)

# ---------- finishing: haze from the mist pass, and a soft glow round every flame ----------
def post():
    vl = S.view_layers[0]; vl.use_pass_mist = True
    ms = S.world.mist_settings; ms.start = 3.0; ms.depth = 42.0; ms.falloff = 'LINEAR'
    tree_ = bpy.data.node_groups.new('Haze and glow', 'CompositorNodeTree')
    S.compositing_node_group = tree_
    nt = tree_
    rl = nt.nodes.new('CompositorNodeRLayers')
    out = nt.interface.new_socket('Image', in_out='OUTPUT', socket_type='NodeSocketColor')
    go = nt.nodes.new('NodeGroupOutput')
    # haze thickens with distance, but stops at the hall's walls: the sky and the mountains stay clean
    far = nt.nodes.new('ShaderNodeMath'); far.operation = 'LESS_THAN'; far.inputs[1].default_value = .985
    nt.links.new(rl.outputs['Mist'], far.inputs[0])
    mu0 = nt.nodes.new('ShaderNodeMath'); mu0.operation = 'MULTIPLY'
    nt.links.new(rl.outputs['Mist'], mu0.inputs[0]); nt.links.new(far.outputs[0], mu0.inputs[1])
    mu = nt.nodes.new('ShaderNodeMath'); mu.operation = 'MULTIPLY'; mu.inputs[1].default_value = float(A.get('haze', .2))
    nt.links.new(mu0.outputs[0], mu.inputs[0])
    mx = nt.nodes.new('ShaderNodeMix'); mx.data_type = 'RGBA'; mx.blend_type = 'ADD'
    fa = [x for x in mx.inputs if x.name == 'Factor' and x.type == 'VALUE'][0]
    A_ = [x for x in mx.inputs if x.name == 'A' and x.type == 'RGBA'][0]; B_ = [x for x in mx.inputs if x.name == 'B' and x.type == 'RGBA'][0]
    nt.links.new(mu.outputs[0], fa); nt.links.new(rl.outputs['Image'], A_)
    hz = (.16, .085, .035) if STATE == 'normal' else (.03, .03, .05)
    B_.default_value = (*hz, 1)
    gl = nt.nodes.new('CompositorNodeGlare')
    gl.inputs['Type'].default_value = 'Fog Glow'
    gl.inputs['Quality'].default_value = 'High'
    for name, v in (('Threshold', 1.0), ('Strength', float(A.get('glare', .9))), ('Size', .85), ('Saturation', 1.0)):
        if name in gl.inputs: gl.inputs[name].default_value = v
    nt.links.new([x for x in mx.outputs if x.type == 'RGBA'][0], gl.inputs['Image'])
    # a soft vignette, so the eye goes down the aisle to the tree
    el = nt.nodes.new('CompositorNodeEllipseMask')
    el.inputs['Size'].default_value = (1.25, 1.15)
    el.inputs['Position'].default_value = (.5, .45)
    bl = nt.nodes.new('CompositorNodeBlur'); bl.inputs['Size'].default_value = (260, 260)
    nt.links.new(el.outputs['Mask'], bl.inputs['Image'])
    vm = nt.nodes.new('ShaderNodeMapRange'); vm.inputs['To Min'].default_value = .62
    nt.links.new(bl.outputs['Image'], vm.inputs['Value'])
    mv = nt.nodes.new('ShaderNodeMix'); mv.data_type = 'RGBA'; mv.blend_type = 'MULTIPLY'
    [x for x in mv.inputs if x.name == 'Factor' and x.type == 'VALUE'][0].default_value = 1.0
    nt.links.new(gl.outputs['Image'], [x for x in mv.inputs if x.name == 'A' and x.type == 'RGBA'][0])
    nt.links.new(vm.outputs['Result'], [x for x in mv.inputs if x.name == 'B' and x.type == 'RGBA'][0])
    nt.links.new([x for x in mv.outputs if x.type == 'RGBA'][0], go.inputs[0])

def probe(cam):
    from bpy_extras.object_utils import world_to_camera_view
    bpy.context.view_layer.update()
    def sp(p):
        q = world_to_camera_view(S, cam, Vector(p)); return round(q.x, 3), round(1 - q.y, 3)
    for nm, p in (('flame', FLAME), ('flame top', FLAME + Vector((0, 0, FLAME_H / 2))), ('star', (0, TREE[1], DAIS_Z + TREE_H + .32)),
                  ('tree foot', (0, TREE[1] - TREE_R, DAIS_Z)), ('tree left', (-TREE_R, TREE[1] - TREE_R, DAIS_Z + 1)),
                  ('window apex', (0, YE, arch_z(0, FAR_W, FAR_RA, FAR_SPRING))), ('ridge far', (0, YE, APEX)),
                  ('table near', (2.2, TABLE_Y[0], TOP)), ('high table', (0, 20.55, DAIS_Z + TOP)), ('fireplace', (-6.6, 11, 1.0))):
        print('PROBE', nm, sp(p))

def lantern_json(cam):
    from bpy_extras.object_utils import world_to_camera_view
    bpy.context.view_layer.update()
    c0 = world_to_camera_view(S, cam, FLAME)
    a = world_to_camera_view(S, cam, FLAME + Vector((0, 0, FLAME_H / 2)))
    b = world_to_camera_view(S, cam, FLAME - Vector((0, 0, FLAME_H / 2)))
    # where each house banner hangs on screen (its outline, two tails and all, and the disc its emblem sits in),
    # so the game can light them one by one as the Headmaster names the houses, and dress them all in yours
    ban = {}
    for name, main, dark, kind, sgn, yb in HOUSES:
        bx = sgn * 5.35; by = yb - .32; z0 = WALL - .35 - BH
        def at(x, z): p = world_to_camera_view(S, cam, Vector((bx + x, by, z0 + z))); return [round(p.x, 4), round(1 - p.y, 4)]
        poly = [at(-BW / 2, BH), at(BW / 2, BH), at(BW / 2, 0), at(0, TAIL), at(-BW / 2, 0)]
        c, e = at(0, BH * .64), at(.61, BH * .64)
        ban[name.lower()] = {'poly': poly, 'disc': [c[0], c[1], round(abs(e[0] - c[0]), 4)]}
    return {'size': [1920, 1080], 'lantern': [round(c0.x, 4), round(1 - c0.y, 4)], 'flame': round(a.y - b.y, 4), 'banners': ban}

# ---------- build ----------
SIDE_GLASS = glass_mat('Side window glass', (3.2, 2.2), WIN_W, SPRING + 1.4 - SILL, .22, .8)
FAR_GLASS = glass_mat('Great window glass', (2.6, 1.6), FAR_W, 14.7, .05, .55)

def build():
    global SPRIG
    SPRIG = sprig_kit()
    for Lf in (.7, 1.3, 2.3):
        FRONDS[Lf] = frond_kit(Lf, MAT['needles']).build(f'Fir frond {Lf}', False)
    S.world.node_tree.nodes['Background'].inputs[0].default_value = (.003, .004, .01, 1)
    sky_dome(); outside()
    side_walls(); end_walls(); far_window(); floor_and_dais(); roof()
    wall_dressing()          # makes the wreath mesh the doors use
    fireplace()
    tables(); high_table()
    tree('Great tree', TREE[0], TREE[1], DAIS_Z, TREE_H, TREE_R, 520, 150)
    for i, (x, y) in enumerate(((-6.3, 23.0), (6.3, 23.0), (6.45, 11.0))):
        z0 = DAIS_Z if y > DAIS_Y else 0
        tree(f'Small tree {i}', x, y, z0 + .55, 3.3, 1.0, 120, 30, star=True, light=50)
        tub = Kit(); tub.lathe([(0, 0), (.5, 0), (.6, .55), (0, .55)], MAT['oak'], n=20); tub.lathe([(.52, .1), (.56, .1), (.6, .45), (.62, .5), (.58, .5)], MAT['brass'], n=20)
        o = tub.build(f'Small tree tub {i}'); o.location = (x, y, z0)
    banners()
    far_wall_dressing()
    lantern()
    vestibule()
    hinges = doors()
    hall_lights()
    cam = build_camera()
    return cam, hinges

def main():
    global cam, hinges
    cam, hinges = build()
    # the still has a faint volume of warm air; the film leaves it out (at the film's few samples it turns to blotches
    # and costs a third more) and the game's cross-fade into the still lets the haze settle in
    if float(A.get('air', .006 if PIECE == 'hall' else 0)) > 0: haze_volume(float(A.get('air', .006)))
    if PIECE == 'hall':
        for h in hinges:                            # the doors stand open behind the player, as the film leaves them
            h.rotation_euler = (0, 0, math.radians(97 if h.location.x < 0 else -97))
        set_state(STATE)
    else:
        doors_animation(cam, hinges)
    post()
    if A.get('exposure'): S.view_settings.exposure = float(A['exposure'])          # for trying looks
    if A.get('border'):                                                              # --border x0,x1,y0,y1 (0..1 from bottom left): render a crop
        S.render.use_border = S.render.use_crop_to_border = True
        S.render.border_min_x, S.render.border_max_x, S.render.border_min_y, S.render.border_max_y = [float(v) for v in A['border'].split(',')]
    for grp in (A.get('mute') or '').split(','):                                     # --mute fire,moon: light groups off
        for o in LIGHTS.get(grp, []): o.data.energy = 0
    probe(cam)
    if A.get('save'):
        if PIECE == 'hall' and STATE == 'normal':
            info = lantern_json(cam)
            with open(os.path.join(HERE, '..', 'media', 'hall.json'), 'w') as f: json.dump(info, f)
            print('JSON', info)
        if PIECE == 'doors':
            with open(os.path.join(HERE, '..', 'media', 'doors.json'), 'w') as f: json.dump({'size': [1600, 900], 'fps': FPS}, f)
    if PIECE == 'hall':
        finish(f'hall-{STATE}', (1, 1), (1920, 1080), preview_frame=1)
    else:
        finish('doors', (1, 100), (1600, 900), preview_frame=1)

if __name__ == '__main__':      # blender/ball.py imports this file for its parts
    main()
