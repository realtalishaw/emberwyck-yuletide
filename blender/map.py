"""The map of Emberwyck Academy's grounds on the night of the Yuletide Ball: one still, seen from high above.

A lit tabletop diorama of the whole school at night in deep winter: fresh snow, a frozen loch, dark pines, stone
buildings with warm windows, lantern-lit paths trodden through the snow between them, moonlight, and the green and
violet aurora (Emberwyck's motif) faintly in the ice and on the snow. The game lays a glowing pin over each place
and walks gold footsteps along the paths, so the picture is kept calm and every place reads clearly from above.

    blender -b --factory-startup -P blender/map.py -- --save            (out/map.blend, media/map.json)
    blender -b --factory-startup -P blender/map.py -- --preview p.png [--pct 50 --samples 48]
    blender -b --factory-startup -P blender/map.py -- --save --preview final.png --pct 100 --samples 384
    for trying looks: --exposure E, --glare S, --moon W (sun strength), --sky S (aurora strength), --probe (print
                      where each place's pin lands and how far apart they are), --border x0,x1,y0,y1 (a crop)

The still is 2560 x 1440, opaque, Cycles with denoising. The page shows it with object-fit: cover at any shape from
4:3 to 21:9, so every place is kept inside x .14-.86, y .16-.84; the top 12% is dark wooded hills (the header sits
there) and the bottom 10% plain snow and ice.

media/map.json (all picture coordinates 0..1, y from the top):
    size    [2560, 1440]
    places  {id: [x, y]}: the point just above each building where the game puts its pin
    paths   [{from, to, pts: [[x, y], ...]}]: the trodden paths, sampled every half metre, every place reachable from hall
    step    [[y, px], ...]: how long a 0.3 m footprint is on screen (pixels at the full width) at that height

The places (an original school; no film's or book's castle is copied, no lettering, no house names):
    hall        the Great Hall: the central keep, a steep snowy roof, a tall glowing window in its south gable
    cup         the Trophy Room: a wing on the keep's east side with a gold-lit bay window
    exam        the Clock Tower: tall and square at the keep's north-east corner, a lit clock face on each side
    duelclub    the Courtyard: an open cloister square before the keep, a fountain frozen over in the middle
    charms      the Charms Tower: slender and round with a tall pointed roof
    dada        the Defence Tower: square and sturdy with battlements
    potions     the Dungeons: a low vaulted stone entrance by the loch, green light rising through grates
    gate        the castle gates and the boathouse jetty on the loch, where the boats come in
    advDada     the old Watchtower: a broken round tower on a rocky rise, apart in the north-west
    advCharms   the Observatory: a round tower with a green copper dome and a brass telescope
    versus      the Duelling Hall: a long hall with a round window in its gable
    advPotions  the Glasshouses: three glowing glass houses full of plants
    flying      the broom shed beside the snowy flying field and its ring posts
    galehoop    the Galehoop pitch: an oval with three tall hoops at each end and small timber stands
"""
import os, sys, random, json
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from lib import *
import numpy as np
from mathutils import noise
from bpy_extras.object_utils import world_to_camera_view

A = args()
R = random.Random(11)
SIZE = (2560, 1440)
S = reset()
S.render.film_transparent = False
S.render.use_motion_blur = False
c = S.cycles
c.samples = 384
c.adaptive_threshold = .012
c.max_bounces = 6
c.diffuse_bounces = 3
c.glossy_bounces = 3
c.transmission_bounces = 4
c.transparent_max_bounces = 8
c.sample_clamp_indirect = 4.0
S.view_settings.exposure = float(A.get('exposure', 0.0))

# ---------- the camera: high above the south of the grounds, looking north ----------
CAM_TARGET = Vector((0.0, 13.5, 0.0))
CAM_PITCH = 54.0          # degrees below the horizon
CAM_DIST = 220.0
CAM_LENS = 50.0

# ---------- node helpers (as in hall.py) ----------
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

def bare(name):
    m = bpy.data.materials.new(name); m.use_nodes = True
    m.node_tree.nodes.clear()
    return m, m.node_tree.nodes.new('ShaderNodeOutputMaterial')

def smooth01(e0, e1, x):
    t = min(1.0, max(0.0, (x - e0) / (e1 - e0)))
    return t * t * (3 - 2 * t)

# ---------- materials ----------
SNOW_COL = (.78, .83, .93)

def snow_bsdf(m, col=SNOW_COL):
    s = N(m, 'ShaderNodeBsdfPrincipled')
    s.inputs['Base Color'].default_value = (*col, 1); s.inputs['Roughness'].default_value = .62
    s.inputs['Subsurface Weight'].default_value = .15; s.inputs['Subsurface Radius'].default_value = (.4, .6, 1.0)
    return s

def snowcap(m, lo=.55, hi=.75, patch=.25, scale=1.2):
    """Snow lying on every surface that faces up enough to hold it, broken a little at the edges."""
    geo = N(m, 'ShaderNodeNewGeometry'); sep = N(m, 'ShaderNodeSeparateXYZ'); L(m, geo.outputs['Normal'], sep.inputs[0])
    nz = N(m, 'ShaderNodeTexNoise', Scale=scale, Detail=6.0); L(m, geo.outputs['Position'], nz.inputs['Vector'])
    f = M(m, 'ADD', sep.outputs['Z'], M(m, 'MULTIPLY', M(m, 'SUBTRACT', nz.outputs['Fac'], .5), patch))
    f = map_r(m, f, lo, hi, 0, 1)
    out = m.node_tree.nodes['Material Output']
    old = out.inputs['Surface'].links[0].from_socket
    mx = N(m, 'ShaderNodeMixShader'); L(m, f, mx.inputs['Fac']); L(m, old, mx.inputs[1]); L(m, snow_bsdf(m).outputs[0], mx.inputs[2])
    L(m, mx.outputs[0], out.inputs['Surface'])
    return m

def stone(name, c1, c2, scale=1.4, rough=.82, snow=True):
    """Weathered ashlar: courses of blocks (brick texture run round the walls on x + y), grime, a soft grain."""
    m = mat(name, c1, rough)
    geo = N(m, 'ShaderNodeNewGeometry'); sep = N(m, 'ShaderNodeSeparateXYZ'); L(m, geo.outputs['Position'], sep.inputs[0])
    cv = N(m, 'ShaderNodeCombineXYZ'); L(m, M(m, 'ADD', sep.outputs['X'], sep.outputs['Y']), cv.inputs['X']); L(m, sep.outputs['Z'], cv.inputs['Y'])
    b = N(m, 'ShaderNodeTexBrick'); b.offset = .5
    b.inputs['Color1'].default_value = (*c1, 1); b.inputs['Color2'].default_value = (*c2, 1)
    b.inputs['Mortar'].default_value = (c1[0] * .5, c1[1] * .5, c1[2] * .5, 1)
    b.inputs['Scale'].default_value = scale; b.inputs['Mortar Size'].default_value = .02
    b.inputs['Brick Width'].default_value = .9; b.inputs['Row Height'].default_value = .45
    L(m, cv.outputs[0], b.inputs['Vector'])
    nz = N(m, 'ShaderNodeTexNoise', Scale=.15, Detail=8.0, Roughness=.6); L(m, geo.outputs['Position'], nz.inputs['Vector'])
    col = mixc(m, map_r(m, nz.outputs['Fac'], .35, .7, 0, .6), b.outputs['Color'], tuple(x * .55 for x in c1))
    # grime gathers low on the walls
    col = mixc(m, map_r(m, sep.outputs['Z'], 0, 3.0, .35, 0), col, tuple(x * .45 for x in c1))
    L(m, col, P(m).inputs['Base Color'])
    bump_from(m, b.outputs['Fac'], .25, .03)
    if snow: snowcap(m, .6, .8)
    return m

def slate(name, col=(.05, .055, .07), snow_lo=.5, snow_hi=.68):
    """Slate roof: rows of dark tiles, snow lying thick on everything but the steepest pitches."""
    m = mat(name, col, .55)
    geo = N(m, 'ShaderNodeNewGeometry'); sep = N(m, 'ShaderNodeSeparateXYZ'); L(m, geo.outputs['Position'], sep.inputs[0])
    cv = N(m, 'ShaderNodeCombineXYZ'); L(m, M(m, 'ADD', sep.outputs['X'], sep.outputs['Y']), cv.inputs['X']); L(m, sep.outputs['Z'], cv.inputs['Y'])
    b = N(m, 'ShaderNodeTexBrick'); b.offset = .5
    b.inputs['Color1'].default_value = (*col, 1); b.inputs['Color2'].default_value = (col[0] * 1.3, col[1] * 1.3, col[2] * 1.3, 1)
    b.inputs['Mortar'].default_value = (.01, .01, .015, 1); b.inputs['Scale'].default_value = 3.0
    b.inputs['Mortar Size'].default_value = .03; b.inputs['Brick Width'].default_value = .5; b.inputs['Row Height'].default_value = .25
    L(m, cv.outputs[0], b.inputs['Vector']); L(m, b.outputs['Color'], P(m).inputs['Base Color'])
    bump_from(m, b.outputs['Fac'], .3, .02)
    snowcap(m, snow_lo, snow_hi, .35, .5)
    return m

def wood(name, base=(.07, .042, .024), snow=True):
    m = mat(name, base, .7)
    nz = N(m, 'ShaderNodeTexNoise', Scale=2.0, Detail=8.0); L(m, obj_coords(m), nz.inputs['Vector'])
    L(m, mixc(m, map_r(m, nz.outputs['Fac'], .35, .7, 0, 1), tuple(x * .6 for x in base), tuple(x * 1.4 for x in base)), P(m).inputs['Base Color'])
    if snow: snowcap(m, .7, .85)
    return m

def metal(name, col, rough=.3):
    m = mat(name, col, rough, 1.0)
    return m

def emit(name, col, strength):
    m, out = bare(name)
    e = m.node_tree.nodes.new('ShaderNodeEmission'); e.inputs['Color'].default_value = (*col, 1); e.inputs['Strength'].default_value = strength
    L(m, e.outputs[0], out.inputs[0])
    return m

def window_mat(name, col, strength, bars=(4.0, 3.0)):
    """A lit window: warm light, brighter low down (the room's fire), crossed by dark glazing bars."""
    m, out = bare(name)
    uv = N(m, 'ShaderNodeUVMap'); sep = N(m, 'ShaderNodeSeparateXYZ'); L(m, uv.outputs['UV'], sep.inputs[0])
    e = N(m, 'ShaderNodeEmission'); e.inputs['Color'].default_value = (*col, 1)
    st = map_r(m, sep.outputs['Y'], 0, 1, strength * 1.25, strength * .6)
    bx = M(m, 'LESS_THAN', M(m, 'ABSOLUTE', M(m, 'SUBTRACT', M(m, 'FRACT', M(m, 'MULTIPLY', sep.outputs['X'], bars[0])), .5)), .42)
    by = M(m, 'LESS_THAN', M(m, 'ABSOLUTE', M(m, 'SUBTRACT', M(m, 'FRACT', M(m, 'MULTIPLY', sep.outputs['Y'], bars[1])), .5)), .42)
    L(m, M(m, 'MULTIPLY', st, M(m, 'ADD', .12, M(m, 'MULTIPLY', M(m, 'MULTIPLY', bx, by), .88))), e.inputs['Strength'])
    L(m, e.outputs[0], out.inputs[0])
    return m

def snow_ground():
    """Fresh snow over the whole grounds: soft drifts, a faint blue in the hollows, a few glints."""
    m = mat('Snow', SNOW_COL, .6, subsurface=.15)
    P(m).inputs['Subsurface Radius'].default_value = (.4, .6, 1.0)
    geo = N(m, 'ShaderNodeNewGeometry')
    big = N(m, 'ShaderNodeTexNoise', Scale=.05, Detail=6.0, Roughness=.55); L(m, geo.outputs['Position'], big.inputs['Vector'])
    fine = N(m, 'ShaderNodeTexNoise', Scale=1.6, Detail=8.0, Roughness=.6); L(m, geo.outputs['Position'], fine.inputs['Vector'])
    col = mixc(m, map_r(m, big.outputs['Fac'], .3, .7, 0, .5), SNOW_COL, (.6, .67, .82))
    L(m, col, P(m).inputs['Base Color'])
    # glints: a scatter of tiny flat crystals that catch the moon
    vo = N(m, 'ShaderNodeTexVoronoi'); vo.inputs['Scale'].default_value = 9.0; L(m, geo.outputs['Position'], vo.inputs['Vector'])
    gl = M(m, 'LESS_THAN', vo.outputs['Distance'], .05)
    L(m, map_r(m, gl, 0, 1, .62, .12), P(m).inputs['Roughness'])
    h = M(m, 'ADD', M(m, 'MULTIPLY', big.outputs['Fac'], 3.0), M(m, 'MULTIPLY', fine.outputs['Fac'], .25))
    bump_from(m, h, .35, .08)
    return m

def trodden():
    """A trodden track: snow packed grey-blue by many feet, soft-edged, with scuffs and old prints."""
    m, out = bare('Trodden path')
    uv = N(m, 'ShaderNodeUVMap'); sep = N(m, 'ShaderNodeSeparateXYZ'); L(m, uv.outputs['UV'], sep.inputs[0])
    geo = N(m, 'ShaderNodeNewGeometry')
    p = N(m, 'ShaderNodeBsdfPrincipled'); p.inputs['Roughness'].default_value = .75
    nz = N(m, 'ShaderNodeTexNoise', Scale=1.5, Detail=8.0); L(m, geo.outputs['Position'], nz.inputs['Vector'])
    vo = N(m, 'ShaderNodeTexVoronoi'); vo.inputs['Scale'].default_value = 3.5; L(m, geo.outputs['Position'], vo.inputs['Vector'])
    col = mixc(m, map_r(m, nz.outputs['Fac'], .3, .7, 0, 1), (.27, .29, .38), (.37, .4, .5))
    L(m, col, p.inputs['Base Color'])
    across = M(m, 'ABSOLUTE', M(m, 'SUBTRACT', sep.outputs['Y'], .5))
    # sunk a little below the snow either side (soft banks that catch the light), pocked with old footprints
    berm = map_r(m, across, .08, .4, 0, 1)
    h = M(m, 'ADD', M(m, 'MULTIPLY', berm, 1.4), M(m, 'MULTIPLY', M(m, 'ADD', nz.outputs['Fac'], vo.outputs['Distance']), .25))
    b = N(m, 'ShaderNodeBump', Strength=.7, Distance=.12); L(m, h, b.inputs['Height'])
    L(m, b.outputs['Normal'], p.inputs['Normal'])
    edge = M(m, 'ADD', across, M(m, 'MULTIPLY', M(m, 'SUBTRACT', nz.outputs['Fac'], .5), .12))
    alpha = map_r(m, edge, .2, .38, 1, 0)
    sn = snow_bsdf(m)
    mx = N(m, 'ShaderNodeMixShader'); L(m, alpha, mx.inputs['Fac']); L(m, sn.outputs[0], mx.inputs[1]); L(m, p.outputs[0], mx.inputs[2])
    L(m, mx.outputs[0], out.inputs[0])
    return m

def ice():
    """Black ice on the loch: glassy where the wind has swept it (it mirrors the aurora), dusted with snow in
    drifts, crazed with pale cracks."""
    m, out = bare('Loch ice')
    geo = N(m, 'ShaderNodeNewGeometry')
    p = N(m, 'ShaderNodeBsdfPrincipled'); p.inputs['Base Color'].default_value = (.012, .028, .045, 1)
    nz = N(m, 'ShaderNodeTexNoise', Scale=.06, Detail=8.0, Roughness=.6); L(m, geo.outputs['Position'], nz.inputs['Vector'])
    fine = N(m, 'ShaderNodeTexNoise', Scale=.8, Detail=6.0); L(m, geo.outputs['Position'], fine.inputs['Vector'])
    L(m, map_r(m, fine.outputs['Fac'], .3, .7, .03, .16), p.inputs['Roughness'])
    p.inputs['Coat Weight'].default_value = .4; p.inputs['Coat Roughness'].default_value = .02
    vo = N(m, 'ShaderNodeTexVoronoi'); vo.feature = 'DISTANCE_TO_EDGE'; vo.inputs['Scale'].default_value = .18
    L(m, geo.outputs['Position'], vo.inputs['Vector'])
    vo2 = N(m, 'ShaderNodeTexVoronoi'); vo2.feature = 'DISTANCE_TO_EDGE'; vo2.inputs['Scale'].default_value = .7
    L(m, geo.outputs['Position'], vo2.inputs['Vector'])
    crack = M(m, 'MAXIMUM', map_r(m, vo.outputs['Distance'], 0, .02, 1, 0), map_r(m, vo2.outputs['Distance'], 0, .015, .6, 0))
    crack = M(m, 'MULTIPLY', crack, map_r(m, fine.outputs['Fac'], .45, .65, 0, .7))
    L(m, mixc(m, crack, (.012, .028, .045), (.14, .2, .28)), p.inputs['Base Color'])
    # snow drifts on the ice, thicker near the shore and in long streaks
    st = N(m, 'ShaderNodeTexNoise', Scale=1.0, Detail=6.0, Roughness=.6)
    mp = N(m, 'ShaderNodeMapping'); mp.inputs['Scale'].default_value = (.03, .1, .1); mp.inputs['Rotation'].default_value = (0, 0, math.radians(25))
    L(m, geo.outputs['Position'], mp.inputs['Vector']); L(m, mp.outputs['Vector'], st.inputs['Vector'])
    dust = map_r(m, M(m, 'ADD', st.outputs['Fac'], M(m, 'MULTIPLY', nz.outputs['Fac'], .5)), .78, .98, 0, 1)
    sn = snow_bsdf(m, (.62, .68, .8))
    mx = N(m, 'ShaderNodeMixShader'); L(m, dust, mx.inputs['Fac']); L(m, p.outputs[0], mx.inputs[1]); L(m, sn.outputs[0], mx.inputs[2])
    L(m, mx.outputs[0], out.inputs[0])
    return m

def needles():
    """Pine needles: near-black green, each tree a touch different, with snow caught on the tops of the boughs."""
    m = mat('Pine needles', (.02, .05, .035), .7, sheen=.3)
    oi = N(m, 'ShaderNodeObjectInfo')
    L(m, mixc(m, oi.outputs['Random'], (.014, .036, .026), (.03, .066, .042)), P(m).inputs['Base Color'])
    snowcap(m, .42, .7, .6, 3.0)
    return m

def glasshouse_glass():
    """Old glasshouse panes, lit from inside: a warm green-gold glow, the plants dark shapes through them."""
    m, out = bare('Glasshouse glass')
    tr = N(m, 'ShaderNodeBsdfTransparent'); tr.inputs['Color'].default_value = (.75, .85, .7, 1)
    gl = N(m, 'ShaderNodeBsdfGlossy'); gl.inputs['Roughness'].default_value = .08
    lw = N(m, 'ShaderNodeLayerWeight', Blend=.3)
    m1 = N(m, 'ShaderNodeMixShader'); L(m, lw.outputs['Fresnel'], m1.inputs['Fac']); L(m, tr.outputs[0], m1.inputs[1]); L(m, gl.outputs[0], m1.inputs[2])
    e = N(m, 'ShaderNodeEmission'); e.inputs['Color'].default_value = (.85, 1.0, .55, 1); e.inputs['Strength'].default_value = .5
    ad = N(m, 'ShaderNodeAddShader'); L(m, m1.outputs[0], ad.inputs[0]); L(m, e.outputs[0], ad.inputs[1])
    L(m, ad.outputs[0], out.inputs[0])
    return m

def grate_mat():
    """An iron grate over a green-lit cellar: green light between dark bars."""
    m, out = bare('Grate glow')
    uv = N(m, 'ShaderNodeUVMap'); sep = N(m, 'ShaderNodeSeparateXYZ'); L(m, uv.outputs['UV'], sep.inputs[0])
    bars = M(m, 'LESS_THAN', M(m, 'ABSOLUTE', M(m, 'SUBTRACT', M(m, 'FRACT', M(m, 'MULTIPLY', sep.outputs['X'], 6.0)), .5)), .3)
    e = N(m, 'ShaderNodeEmission'); e.inputs['Color'].default_value = (.25, 1.0, .42, 1)
    L(m, M(m, 'MULTIPLY', bars, 14.0), e.inputs['Strength'])
    L(m, e.outputs[0], out.inputs[0])
    return m

def pitch_mat():
    """The pitch: snow rolled smooth, in broad faint stripes from end to end."""
    m = mat('Rolled snow', (.66, .72, .84), .8)
    P(m).inputs['Specular IOR Level'].default_value = .2
    w = N(m, 'ShaderNodeTexWave', Scale=.09, Distortion=0.0); w.wave_type = 'BANDS'; w.bands_direction = 'X'
    L(m, obj_coords(m), w.inputs['Vector'])
    L(m, mixc(m, map_r(m, w.outputs['Fac'], .3, .7, 0, 1), (.7, .76, .88), (.78, .84, .95)), P(m).inputs['Base Color'])
    return m

MAT = dict(
    snow=snow_ground(), path=trodden(), ice=ice(), needles=needles(),
    stone=stone('Castle stone', (.19, .165, .135), (.23, .2, .165)),
    stone_dark=stone('Old stone', (.12, .115, .11), (.15, .14, .13), scale=1.0),
    trim=stone('Dressed stone', (.24, .21, .17), (.27, .235, .19), scale=2.5),
    slate=slate('Slate'), slate_steep=slate('Slate (steep)', (.045, .05, .065), .35, .55),
    wood=wood('Timber'), wood_dark=wood('Dark timber', (.04, .025, .015)),
    iron=metal('Iron', (.03, .03, .035), .5), brass=metal('Brass', (.85, .6, .28), .25),
    gold=metal('Gold', (1.0, .74, .34), .2),
    verdigris=snowcap(mat('Verdigris', (.1, .26, .22), .5), .55, .75),
    rock=snowcap(mat('Rock', (.075, .072, .07), .85), .45, .7, .5, 1.5),
    leaf=mat('Leaves', (.03, .16, .04), .6, subsurface=.2),
    bloom=mat('Blossom', (.7, .15, .3), .5), fruit=mat('Gourd', (.75, .35, .05), .5),
    glass=glasshouse_glass(), plank=wood('Jetty planks', (.11, .07, .04), snow=False),
    pitch=pitch_mat(),
    window=window_mat('Warm window', (1.0, .56, .22), 9.0),
    window_big=window_mat('Great window', (1.0, .6, .26), 14.0, (6.0, 8.0)),
    bay=window_mat('Gold bay window', (1.0, .6, .14), 24.0, (3.0, 4.0)),
    rose=emit('Round window', (1.0, .52, .2), 12.0),
    clock=emit('Clock face', (1.0, .86, .6), 7.0),
    grate=grate_mat(), green=emit('Cellar glow', (.25, 1.0, .42), 6.0),
    lamp=emit('Lantern glow', (1.0, .62, .26), 40.0),
    ember=emit('Brazier embers', (1.0, .35, .06), 18.0),
)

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

def torus_geo(R1, r, n=24, m_=6):
    v, f = [], []
    for i in range(n):
        a = 2 * math.pi * i / n
        for j in range(m_):
            b = 2 * math.pi * j / m_
            rr = R1 + r * math.cos(b)
            v.append((rr * math.cos(a), rr * math.sin(a), r * math.sin(b)))
    for i in range(n):
        for j in range(m_):
            f.append((i * m_ + j, ((i + 1) % n) * m_ + j, ((i + 1) % n) * m_ + (j + 1) % m_, i * m_ + (j + 1) % m_))
    return v, f

def TRS(loc=(0, 0, 0), rot=(0, 0, 0), scale=1.0):
    sc = Vector((scale,) * 3) if isinstance(scale, (int, float)) else Vector(scale)
    return Matrix.LocRotScale(Vector(loc), Euler(rot).to_quaternion(), sc)

class Kit:
    """Many parts gathered into one mesh (one object, several materials), with UVs for the parts that need them."""
    def __init__(self): self.v, self.f, self.mi, self.sm, self.uv, self.mats = [], [], [], [], [], []
    def add(self, verts, faces, m, mtx=None, smooth=False, uvs=None):
        if m not in self.mats: self.mats.append(m)
        mi = self.mats.index(m); b = len(self.v)
        self.v += [tuple(mtx @ Vector(p)) for p in verts] if mtx is not None else [tuple(p) for p in verts]
        for k, fa in enumerate(faces):
            self.f.append(tuple(b + i for i in fa)); self.mi.append(mi); self.sm.append(smooth)
            self.uv.append([uvs[i] for i in fa] if uvs else [(0, 0)] * len(fa))
    def lathe(self, profile, m, loc=(0, 0, 0), n=16, mtx=None, smooth=True):
        v, f = lathe_geo(profile, n)
        T = Matrix.Translation(Vector(loc))
        self.add(v, f, m, (mtx @ T) if mtx is not None else T, smooth)
    def box(self, x0, x1, y0, y1, z0, z1, m, mtx=None):
        v, f = box_geo(x0, x1, y0, y1, z0, z1); self.add(v, f, m, mtx)
    def merge(self, other, mtx):
        b = len(self.v)
        self.v += [tuple(mtx @ Vector(p)) for p in other.v]
        for fa, mi, sm, uv in zip(other.f, other.mi, other.sm, other.uv):
            m = other.mats[mi]
            if m not in self.mats: self.mats.append(m)
            self.f.append(tuple(b + i for i in fa)); self.mi.append(self.mats.index(m)); self.sm.append(sm); self.uv.append(uv)
    def build(self, name, put=True):
        me = bpy.data.meshes.new(name); me.from_pydata(self.v, [], self.f); me.update()
        for m in self.mats: me.materials.append(m)
        me.polygons.foreach_set('material_index', self.mi)
        me.polygons.foreach_set('use_smooth', self.sm)
        uvl = me.uv_layers.new(name='UVMap')
        flat = [c_ for fuv in self.uv for uv in fuv for c_ in uv]
        uvl.data.foreach_set('uv', flat)
        o = bpy.data.objects.new(name, me)
        if put: link(o)
        return o

def mesh_np(name, verts, quads, m):
    """A big mesh straight from numpy arrays (the ground, the ice)."""
    me = bpy.data.meshes.new(name)
    me.vertices.add(len(verts)); me.vertices.foreach_set('co', verts.astype(np.float32).ravel())
    nq = len(quads)
    me.loops.add(nq * 4); me.loops.foreach_set('vertex_index', quads.astype(np.int32).ravel())
    me.polygons.add(nq)
    me.polygons.foreach_set('loop_start', np.arange(0, nq * 4, 4, dtype=np.int32))
    me.polygons.foreach_set('use_smooth', np.ones(nq, dtype=bool))
    me.update(calc_edges=True); me.validate()
    me.materials.append(m)
    return link(bpy.data.objects.new(name, me))

def put(src, name, loc, rot=(0, 0, 0), scale=1.0):
    o = bpy.data.objects.new(name, src.data); link(o)
    o.location = loc; o.rotation_euler = rot
    o.scale = (scale,) * 3 if isinstance(scale, (int, float)) else scale
    return o

def point_light(name, loc, energy, color, radius=.15):
    l = bpy.data.lights.new(name, 'POINT'); l.energy = energy; l.color = color; l.shadow_soft_size = radius
    o = bpy.data.objects.new(name, l); link(o); o.location = loc
    o.visible_camera = o.visible_glossy = False
    return o

def area_out(name, loc, normal, sx, sy, energy, color):
    """A soft area light standing just off a wall, shining out and a little down: the glow of its windows on the snow."""
    l = bpy.data.lights.new(name, 'AREA'); l.shape = 'RECTANGLE'; l.size = sx; l.size_y = sy; l.energy = energy; l.color = color
    o = bpy.data.objects.new(name, l); link(o); o.location = loc
    d = Vector((normal[0], normal[1], -.55)).normalized()
    o.rotation_euler = d.to_track_quat('-Z', 'Y').to_euler()
    o.visible_camera = o.visible_glossy = False
    return o

# ---------- the land: snow, the loch, the rise, the wooded hills ----------
def nz(x, y, s, seed=0.0): return noise.noise(Vector((x / s, y / s, seed)))

LOCH = [(-72, -40, 50, 24), (-46, -28, 18, 8), (-50, -18, 10, 8), (-64, -10, 22, 15), (-92, 6, 22, 18)]
RISE = (-46.0, 26.0)          # the watchtower's rocky rise
FLATS = [(54, 34, 26), (52, -15, 14), (0, 8, 30)]   # pitch, flying field, the castle: kept smooth

def loch(x, y):
    v = -9.0
    for cx, cy, rx, ry in LOCH: v = max(v, 1 - math.hypot((x - cx) / rx, (y - cy) / ry))
    return v + .05 * nz(x, y, 7, 3.3)

def ground(x, y):
    r = math.hypot((x - 4) / 62, (y - 12) / 44)
    amp = .3 + 1.2 * smooth01(.85, 1.5, r)
    for fx, fy, fr in FLATS:
        amp *= .35 + .65 * smooth01(fr * .6, fr, math.hypot(x - fx, y - fy))
    h = amp * (nz(x, y, 28, 1) + .35 * nz(x, y, 8, 2) + 1.2) * .75     # never down to the ice outside the loch
    yn = y + 7 * nz(x, y, 30, 4)
    hill = smooth01(54, 108, yn) * (42 + 14 * nz(x, y, 40, 5)) + smooth01(52, 75, yn) * 4 * nz(x, y, 11, 6)
    side = 14 * smooth01(68, 105, abs(x)) * smooth01(-15, 15, y) * (.7 + .3 * nz(x, y, 20, 7))
    d = math.hypot(x - RISE[0], y - RISE[1])
    rise = 5.5 * math.exp(-d * d / (2 * 8.0 ** 2)) + 1.2 * math.exp(-d * d / (2 * 4 ** 2)) * nz(x, y, 3, 8)
    h += hill + side + rise
    l = loch(x, y)
    if l > -.12:
        sh = smooth01(-.08, .1, l)
        h = h * (1 - sh) - 2.2 * sh
    return h

ICE_Z = -.75

def terrain():
    xs = np.arange(-150, 150.01, .8); ys = np.arange(-70, 175.01, .8)
    nx, ny = len(xs), len(ys)
    V = np.zeros((ny, nx, 3))
    for j, y in enumerate(ys):
        for i, x in enumerate(xs):
            V[j, i] = (x, y, ground(x, y))
    idx = np.arange(nx * ny).reshape(ny, nx)
    Q = np.stack([idx[:-1, :-1], idx[:-1, 1:], idx[1:, 1:], idx[1:, :-1]], -1).reshape(-1, 4)
    mesh_np('Ground', V.reshape(-1, 3), Q, MAT['snow'])
    v = np.array([(-160, -80, ICE_Z), (25, -80, ICE_Z), (25, 45, ICE_Z), (-160, 45, ICE_Z)], float)
    o = mesh_np('Loch', v, np.array([[0, 1, 2, 3]]), MAT['ice'])

# ---------- a building: one mesh in its own frame, lights and pin in that frame too ----------
class Building:
    def __init__(self, name, x, y, rot=0.0, z=None):
        self.name = name; self.k = Kit(); self.lights = []
        self.loc = Vector((x, y, ground(x, y) if z is None else z)); self.rot = math.radians(rot)
        self.mtx = TRS(self.loc, (0, 0, self.rot))
    def W(self, p): return self.mtx @ Vector(p)
    def Wd(self, d): return self.mtx.to_3x3() @ Vector((d[0], d[1], 0))
    def finish(self):
        o = self.k.build(self.name); o.location = self.loc; o.rotation_euler = (0, 0, self.rot)
        for kind, args_ in self.lights:
            if kind == 'point':
                nm, p, e, col, rad = args_; point_light(nm, self.W(p), e, col, rad)
            else:
                nm, p, n, sx, sy, e, col = args_
                d = self.Wd(n); area_out(nm, self.W(p), (d.x, d.y), sx, sy, e, col)
        return o
    def point(self, p, e, col=(1, .6, .3), rad=.3): self.lights.append(('point', (f'{self.name} light', p, e, col, rad)))
    def glow(self, p, n, sx, sy, e, col=(1, .6, .3)): self.lights.append(('area', (f'{self.name} glow', p, n, sx, sy, e, col)))

# pieces, all in a building's own frame
def wall_box(k, x0, x1, y0, y1, z1, m=None, z0=-3.0): k.box(x0, x1, y0, y1, z0, z1, m or MAT['stone'])

def gable(k, x0, x1, y0, y1, ze, rh, ov=.6, m=None, wall=None, along='y'):
    """A pitched roof (ridge along y or x) over a block, with the gable ends walled up in stone."""
    m = m or MAT['slate']; wall = wall or MAT['stone']; t = .35
    if along == 'y':
        cx, w = (x0 + x1) / 2, (x1 - x0) / 2 + ov
        prof = [(cx - w, ze - t), (cx - w, ze), (cx, ze + rh + .05), (cx + w, ze), (cx + w, ze - t), (cx, ze + rh - t * 1.4)]
        v = [(u, y0 - ov, z) for u, z in prof] + [(u, y1 + ov, z) for u, z in prof]
        g = [(x0, y0, ze), (x1, y0, ze), (cx, y0, ze + rh)]; g2 = [(x0, y1, ze), (x1, y1, ze), (cx, y1, ze + rh)]
    else:
        cy, w = (y0 + y1) / 2, (y1 - y0) / 2 + ov
        prof = [(cy - w, ze - t), (cy - w, ze), (cy, ze + rh + .05), (cy + w, ze), (cy + w, ze - t), (cy, ze + rh - t * 1.4)]
        v = [(x0 - ov, u, z) for u, z in prof] + [(x1 + ov, u, z) for u, z in prof]
        g = [(x0, y0, ze), (x0, y1, ze), (x0, cy, ze + rh)]; g2 = [(x1, y0, ze), (x1, y1, ze), (x1, cy, ze + rh)]
    n = 6
    f = [tuple(range(n))[::-1], tuple(range(n, 2 * n))] + [(i, (i + 1) % n, n + (i + 1) % n, n + i) for i in range(n)]
    k.add(v, f, m)
    k.add(g + g2, [(0, 1, 2), (3, 5, 4), (0, 3, 4, 1), (1, 4, 5, 2), (2, 5, 3, 0)], wall)

def cyl(k, cx, cy, r, z0, z1, m=None, n=24, cap=True):
    m = m or MAT['stone']
    k.lathe([(r, z0), (r, z1)], m, loc=(cx, cy, 0), n=n, smooth=True)
    if cap:
        v = [(cx + r * math.cos(2 * math.pi * i / n), cy + r * math.sin(2 * math.pi * i / n), z1) for i in range(n)]
        k.add(v, [tuple(range(n))], m)

def cone(k, cx, cy, r, z0, h, m=None, n=24, flare=.0):
    m = m or MAT['slate_steep']
    prof = [(r * .98, z0 - .1), (r + .25, z0 - .25), (r * (1 - flare) + .1, z0 + h * .12), (r * .45, z0 + h * .55), (.04, z0 + h)]
    k.lathe(prof, m, loc=(cx, cy, 0), n=n, smooth=True)

def pyramid(k, x0, x1, y0, y1, z0, h, m=None, ov=.35):
    m = m or MAT['slate_steep']
    cx, cy = (x0 + x1) / 2, (y0 + y1) / 2
    v = [(x0 - ov, y0 - ov, z0), (x1 + ov, y0 - ov, z0), (x1 + ov, y1 + ov, z0), (x0 - ov, y1 + ov, z0), (cx, cy, z0 + h)]
    k.add(v, [(0, 1, 4), (1, 2, 4), (2, 3, 4), (3, 0, 4), (3, 2, 1, 0)], m)

def merlons(k, pts, z, closed=True, m=None, w=.8, gap=.7, h=.9, d=.55):
    """Battlements along a run of wall tops (pts in plan, in order)."""
    m = m or MAT['stone']
    segs = list(zip(pts, pts[1:] + pts[:1])) if closed else list(zip(pts, pts[1:]))
    for (ax, ay), (bx, by) in segs:
        L_ = math.hypot(bx - ax, by - ay); ux, uy = (bx - ax) / L_, (by - ay) / L_
        n_ = int((L_ + gap) / (w + gap)); s0 = (L_ - (n_ * w + (n_ - 1) * gap)) / 2
        ang = math.atan2(uy, ux)
        for i in range(n_):
            s = s0 + i * (w + gap) + w / 2
            k.box(-w / 2, w / 2, -d / 2, d / 2, z, z + h, m, TRS((ax + ux * s, ay + uy * s, 0), (0, 0, ang)))
    # the parapet walk under them
    for (ax, ay), (bx, by) in segs:
        L_ = math.hypot(bx - ax, by - ay); ang = math.atan2(by - ay, bx - ax)
        k.box(0, L_, -d / 2, d / 2, z - .6, z, m, TRS((ax, ay, 0), (0, 0, ang)))

def window(k, p, n, w, h, m=None, arch=True, out=.05):
    """A lit window on a wall: p is the middle of its sill on the wall face, n the wall's outward direction."""
    m = m or MAT['window']
    n = Vector((n[0], n[1], 0)).normalized(); t = Vector((-n.y, n.x, 0))
    base = Vector(p) + n * out
    if arch:
        ra = w * .85; cc = ra - w / 2; top = math.sqrt(ra * ra - cc * cc); hs = h - top
        pts = [(-w / 2, 0), (w / 2, 0)]
        # right arc (centre at -cc), then left arc (centre at +cc)
        for i in range(0, 7):
            a = math.atan2(top, cc) * i / 6
            pts.append((-cc + ra * math.cos(a), hs + ra * math.sin(a)))
        for i in range(1, 7):
            a = math.pi - math.atan2(top, cc) * (6 - i) / 6
            pts.append((cc + ra * math.cos(a), hs + ra * math.sin(a)))
    else:
        pts = [(-w / 2, 0), (w / 2, 0), (w / 2, h), (-w / 2, h)]
    v = [tuple(base + t * u + Vector((0, 0, z))) for u, z in pts]
    uvs = [((u + w / 2) / w, z / h) for u, z in pts]
    k.add(v, [tuple(range(len(v)))[::-1]], m, uvs=uvs)
    # a stone sill
    s0 = Vector(p) - t * (w / 2 + .12); s1 = Vector(p) + t * (w / 2 + .12)
    sv = [s0 + n * .0 + Vector((0, 0, -.15)), s1 + Vector((0, 0, -.15)), s1 + n * .22 + Vector((0, 0, -.15)), s0 + n * .22 + Vector((0, 0, -.15))]
    sv += [q + Vector((0, 0, .15)) for q in sv]
    k.add([tuple(q) for q in sv], box_geo(0, 1, 0, 1, 0, 1)[1], MAT['trim'])

def disk(k, p, n, r, m, out=.06, seg=28):
    n = Vector((n[0], n[1], n[2] if len(n) > 2 else 0)).normalized()
    t = Vector((-n.y, n.x, 0)).normalized(); u = n.cross(t)
    c0 = Vector(p) + n * out
    v = [tuple(c0 + (t * math.cos(2 * math.pi * i / seg) + u * math.sin(2 * math.pi * i / seg)) * r) for i in range(seg)]
    uvs = [(.5 + .5 * math.cos(2 * math.pi * i / seg), .5 + .5 * math.sin(2 * math.pi * i / seg)) for i in range(seg)]
    k.add(v, [tuple(range(seg))[::-1]], m, uvs=uvs)

def bar(k, p0, p1, w, m):
    """A thin square bar from p0 to p1 (glazing bars, clock hands, poles)."""
    p0, p1 = Vector(p0), Vector(p1); d = p1 - p0; L_ = d.length
    q = d.to_track_quat('Z', 'Y')
    k.add(*box_geo(-w / 2, w / 2, -w / 2, w / 2, 0, L_), m, Matrix.LocRotScale(p0, q, Vector((1, 1, 1))))

def ring(k, p, n, R1, r, m, seg=24):
    v, f = torus_geo(R1, r, seg, 6)
    q = Vector(n).normalized().to_track_quat('Z', 'Y')
    k.add(v, f, m, Matrix.LocRotScale(Vector(p), q, Vector((1, 1, 1))), smooth=True)

def windows_along(k, x0, y0, x1, y1, n, z, w, h, m=None, arch=True, every=None):
    """A row of windows along a wall face from (x0, y0) to (x1, y1); n is the outward direction."""
    L_ = math.hypot(x1 - x0, y1 - y0); cnt = every or max(1, int(L_ / 3.2))
    for i in range(cnt):
        t = (i + .5) / cnt
        window(k, (x0 + (x1 - x0) * t, y0 + (y1 - y0) * t, z), n, w, h, m, arch)

PINS, DOORS, EXTRA_CLEAR = {}, {}, []
LANTERN = None      # the lantern-on-a-post mesh, made once the materials exist

# ---------- the places ----------
def great_hall():
    """The keep: a great hall with a steep roof, buttresses, two round stair turrets at the front, and one tall
    glowing window in the south gable."""
    b = Building('Great Hall', 0, 11)
    k = b.k; X, Y0, Y1, WH, RH = 7.0, -12.0, 12.0, 11.0, 8.5
    wall_box(k, -X, X, Y0, Y1, WH)
    gable(k, -X, X, Y0, Y1, WH, RH)
    for y in np.arange(Y0 + 3, Y1 - 1, 4.0):      # buttresses down both sides
        for sx in (-1, 1):
            x0, x1 = (-X - .8, -X) if sx < 0 else (X, X + .8)
            k.box(x0, x1, y - .45, y + .45, -3, WH - 1.5, MAT['stone'])
            k.box(x0 + .2 * (sx > 0), x1 - .2 * (sx < 0), y - .4, y + .4, WH - 1.5, WH - .6, MAT['trim'])
    for y in np.arange(Y0 + 5, Y1 - 1, 4.0):      # tall side windows
        window(k, (-X, y, 4.0), (-1, 0), 1.3, 5.0); window(k, (X, y, 4.0), (1, 0), 1.3, 5.0)
    window(k, (0, Y0, 2.5), (0, -1), 3.6, 10.5, MAT['window_big'])     # the great south window
    window(k, (0, Y1, 3.0), (0, 1), 2.4, 6.5, MAT['window_big'])
    k.box(-1.3, 1.3, Y0 - .3, Y0, -1, 2.2, MAT['wood_dark'])          # the doors below it (in shadow)
    for sx in (-1, 1):                                                 # stair turrets at the front corners
        cyl(k, sx * X, Y0, 2.0, -3, WH + 3.0)
        cone(k, sx * X, Y0, 2.0, WH + 3.0, 6.5)
        for z in (3.5, 8.0, 12.0): window(k, (sx * X + sx * 1.4, Y0 - 1.4, z), (sx, -1), .55, 1.2)
    k.box(-1.2, 1.2, Y1 - 2, Y1 + .6, WH + RH - 1.5, WH + RH + 2.2, MAT['stone'])    # a bell-cote on the far gable
    for sx in (-1, 1):                                                 # lit dormers along both slopes of the roof
        for y in (-6.0, 0.0, 6.0):
            xf = sx * 4.2; zr = WH + RH * (1 - 4.2 / (X + .6))
            k.box(min(sx * 1.8, xf), max(sx * 1.8, xf), y - .85, y + .85, zr - 1.0, zr + 1.7, MAT['stone'])
            gable(k, min(sx * 1.6, xf + sx * .25), max(sx * 1.6, xf + sx * .25), y - .85, y + .85, zr + 1.7, 1.0, .2, along='x')
            window(k, (xf, y, zr - .1), (sx, 0), .8, 1.5)
    b.glow((0, Y0 - .6, 5.0), (0, -1), 4.0, 6.0, 900, (1, .58, .26))
    for sx in (-1, 1): b.glow((sx * (X + .5), 0, 5.0), (sx, 0), 20.0, 3.0, 900, (1, .58, .26))
    PINS['hall'] = b.W((0, -1.0, WH + RH + 3.0))
    DOORS['hall_s'] = b.W((0, Y0 - 1.0, 0)); DOORS['hall_w1'] = b.W((-X - 1.0, -7.0, 0)); DOORS['hall_w2'] = b.W((-X - 1.0, 5.0, 0))
    DOORS['hall_e'] = b.W((X + 1.0, 8.5, 0))
    for sx in (-1, 1): window(k, (sx * X, -9.5, .1), (sx, 0), 1.4, 2.4, MAT['window'], True)   # side doors, lit
    window(k, (X, 8.5, .1), (1, 0), 1.4, 2.4, MAT['window'], True)
    b.finish()

def trophy_wing():
    """The Trophy Room: a wing on the keep's east side, its south face a gold-lit bay window."""
    b = Building('Trophy Room', 13.0, 6.0)
    k = b.k; X0, X1, Y0, Y1, WH = -6.0, 6.0, -5.0, 5.0, 8.0
    wall_box(k, X0, X1, Y0, Y1, WH)
    gable(k, X0, X1, Y0, Y1, WH, 4.5, along='x')
    # the bay: three faces of gold glass standing out from the south wall, under a little lead roof
    bw, bd = 2.8, 1.9
    pts = [(-bw - .8, Y0), (-bw * .55, Y0 - bd), (bw * .55, Y0 - bd), (bw + .8, Y0)]
    for (ax, ay), (bx, by) in zip(pts, pts[1:]):
        L_ = math.hypot(bx - ax, by - ay); ang = math.atan2(by - ay, bx - ax)
        k.box(0, L_, 0, .35, -2, 6.6, MAT['trim'], TRS((ax, ay, 0), (0, 0, ang)))
        nx, ny = math.sin(ang), -math.cos(ang)
        window(k, ((ax + bx) / 2 + nx * .02, (ay + by) / 2 + ny * .02, .9), (nx, ny), L_ * .78, 5.0, MAT['bay'], arch=False)
    k.add([(p[0], p[1], 6.6) for p in pts] + [(0, Y0, 8.0)], [(0, 1, 4), (1, 2, 4), (2, 3, 4)], MAT['slate'])
    windows_along(k, X1, Y0 + 1, X1, Y1 - 1, (1, 0), 2.5, 1.0, 2.6)
    windows_along(k, X0 + 1, Y1, X1 - 1, Y1, (0, 1), 2.5, 1.0, 2.6)
    for x in (-4.8, 4.8): window(k, (x, Y0, 2.6), (0, -1), .9, 2.4)
    b.glow((0, Y0 - 2.6, 3.5), (0, -1), 4.0, 4.0, 700, (1, .6, .2))
    b.glow((X1 + .4, 0, 3.0), (1, 0), 8.0, 2.0, 200, (1, .58, .26))
    PINS['cup'] = b.W((0, 0, WH + 4.5 + 2.6))
    DOORS['cup'] = b.W((3.6, Y0 - 1.0, 0))
    window(k, (3.6, Y0, .1), (0, -1), 1.2, 2.3)
    b.finish()

def clock_tower():
    """The Clock Tower: tall and square, a lit clock face on each side, a slender spire."""
    b = Building('Clock Tower', 10.8, 26.6)
    k = b.k; h = 3.1; TOP = 18.0
    wall_box(k, -h, h, -h, h, TOP)
    k.box(-h - .3, h + .3, -h - .3, h + .3, TOP - 4.8, TOP - 4.3, MAT['trim'])
    k.box(-h - .3, h + .3, -h - .3, h + .3, TOP, TOP + .4, MAT['trim'])
    for n, (px, py) in (((0, -1), (0, -h)), ((1, 0), (h, 0)), ((0, 1), (0, h)), ((-1, 0), (-h, 0))):
        c0 = (px, py, TOP - 2.3)
        disk(k, c0, (*n, 0), 1.7, MAT['trim'], out=.05)
        disk(k, c0, (*n, 0), 1.45, MAT['clock'], out=.1)
        nn = Vector((*n, 0)); t = Vector((-n[1], n[0], 0)); cc = Vector(c0) + nn * .16
        bar(k, cc, cc + Vector((0, 0, 1.15)), .14, MAT['iron'])                    # ten past ten, near enough
        bar(k, cc, cc + t * .7 + Vector((0, 0, .45)), .18, MAT['iron'])
        for z in (5.0, 9.5): window(k, (px, py, z), n, .8, 1.9)
    for x in (-h, h):                                       # little corner pinnacles, then the spire
        for y in (-h, h): k.box(x - .35, x + .35, y - .35, y + .35, TOP, TOP + 2.0, MAT['trim']); cone(k, x, y, .45, TOP + 2.0, 1.4, n=8)
    pyramid(k, -h + .3, h - .3, -h + .3, h - .3, TOP + .4, 7.5)
    b.glow((0, -h - .5, TOP - 2.3), (0, -1), 2.5, 2.5, 120, (1, .85, .6))
    PINS['exam'] = b.W((0, 0, TOP + 7.9 + 1.5))
    DOORS['exam'] = b.W((0, -h - 1.0, 0)); DOORS['exam_e'] = b.W((h + 1.0, 0, 0))
    window(k, (0, -h, .1), (0, -1), 1.2, 2.4)
    b.finish()

def courtyard():
    """The Courtyard: an open cloister before the keep, a covered walk on three sides on slender columns, a round
    fountain frozen over in the middle."""
    b = Building('Courtyard', -1.0, -14.5)
    k = b.k; X, Y, D, WH = 9.0, 7.5, 3.0, 4.0
    def walk(x0, x1, y0, y1, outer, gaps=()):
        """One side of the cloister walk: an outer wall, a lean-to roof, columns along the inner edge."""
        horiz = outer[1] != 0
        k.box(x0, x1, y0, y1, -1, .15, MAT['trim'])
        if horiz:
            yo = y0 if outer[1] < 0 else y1; yi = y1 if outer[1] < 0 else y0
            segs = [(x0, x1)]
            for g0, g1 in gaps: segs = [s for seg in segs for s in ((seg[0], g0), (g1, seg[1])) if s[1] > s[0]]
            for s0, s1 in segs:
                k.box(s0, s1, yo - .25 * outer[1] - .25, yo - .25 * outer[1] + .25, -2, WH, MAT['stone'])
                a0 = s0 - (.3 if s0 == x0 else 0); a1 = s1 + (.3 if s1 == x1 else 0)
                v = [(a0, yo + outer[1] * .3, WH + .3), (a1, yo + outer[1] * .3, WH + .3), (a1, yi, WH - .9), (a0, yi, WH - .9)]
                k.add(v + [(q[0], q[1], q[2] - .25) for q in v], box_geo(0, 1, 0, 1, 0, 1)[1], MAT['slate'])
            for x in np.arange(x0 + 1.0, x1 - .5, 2.2):
                if any(g0 - .5 < x < g1 + .5 for g0, g1 in gaps): continue
                cyl(k, x, yi - outer[1] * .3, .22, 0, WH - 1.0, MAT['trim'], 10)
        else:
            xo = x0 if outer[0] < 0 else x1; xi = x1 if outer[0] < 0 else x0
            segs = [(y0, y1)]
            for g0, g1 in gaps: segs = [s for seg in segs for s in ((seg[0], g0), (g1, seg[1])) if s[1] > s[0]]
            for s0, s1 in segs:
                k.box(xo - .25 * outer[0] - .25, xo - .25 * outer[0] + .25, s0, s1, -2, WH, MAT['stone'])
                a0 = s0 - (.3 if s0 == y0 else 0); a1 = s1 + (.3 if s1 == y1 else 0)
                v = [(xo + outer[0] * .3, a0, WH + .3), (xo + outer[0] * .3, a1, WH + .3), (xi, a1, WH - .9), (xi, a0, WH - .9)]
                k.add(v + [(q[0], q[1], q[2] - .25) for q in v], box_geo(0, 1, 0, 1, 0, 1)[1], MAT['slate'])
            for y in np.arange(y0 + 1.0, y1 - .5, 2.2):
                if any(g0 - .5 < y < g1 + .5 for g0, g1 in gaps): continue
                cyl(k, xi - outer[0] * .3, y, .22, 0, WH - 1.0, MAT['trim'], 10)
    walk(-X, -X + D, -Y, Y, (-1, 0), gaps=((-1.6, 1.6),))
    walk(X - D, X, -Y, Y, (1, 0), gaps=((-1.6, 1.6),))
    walk(-X + D, X - D, -Y, -Y + D, (0, -1), gaps=((-1.6, 1.6),))
    walk(-X + D, X - D, Y - D, Y, (0, 1), gaps=((-1.6, 1.6),))
    # the fountain: a round basin, its water frozen, a tiered pillar crusted with ice
    k.lathe([(2.9, -.5), (3.0, .55), (2.75, .65), (2.6, .2), (0, .2)], MAT['trim'], n=40)
    k.lathe([(2.62, .38), (0, .38)], MAT['ice'], n=40)
    k.lathe([(.5, .3), (.42, 1.4), (1.2, 1.55), (1.25, 1.75), (.35, 1.85), (.3, 2.8), (.7, 2.9), (.6, 3.05), (.15, 3.6), (0, 3.7)], MAT['trim'], n=20)
    rr = random.Random(4)
    for i in range(26):                                     # icicles hanging from the bowls
        a = 2 * math.pi * i / 26; rad = 1.18 if i % 2 else .66; z = 1.55 if i % 2 else 2.85
        k.lathe([(.06, z), (0, z - rr.uniform(.4, 1.0))], MAT['ice'], loc=(rad * math.cos(a), rad * math.sin(a), 0), n=5)
    for (x, y) in ((-X + 1.5, -Y + 1.5), (X - 1.5, -Y + 1.5), (-X + 1.5, Y - 1.5), (X - 1.5, Y - 1.5), (0, -Y + 1.5), (-X + 1.5, 0), (X - 1.5, 0), (0, Y - 1.5)):
        b.point((x, y, WH - 1.4), 120, (1, .6, .28), .2)                      # lamps under the cloister roof
        k.box(x - .12, x + .12, y - .12, y + .12, WH - 1.6, WH - 1.3, MAT['lamp'])
    b.point((0, 0, 4.5), 60, (.75, .82, 1.0), .5)        # a little cold light on the ice
    PINS['duelclub'] = b.W((0, 0, 5.5))
    DOORS['court_n'] = b.W((0, Y + .5, 0)); DOORS['court_s'] = b.W((0, -Y - .5, 0)); DOORS['court_e'] = b.W((X + .5, 0, 0)); DOORS['court_w'] = b.W((-X - .5, 0, 0))
    DOORS['fountain'] = b.W((0, 3.4, 0))
    b.finish()

def charms_tower():
    """The Charms Tower: slender and round, windows climbing it, a balcony, a tall pointed roof."""
    b = Building('Charms Tower', -18.5, 16.0)
    k = b.k; r = 2.5; TOP = 22.0
    cyl(k, 0, 0, r + .8, -3, 2.5, MAT['stone'], 28)
    cyl(k, 0, 0, r, 2.5, TOP, MAT['stone'], 28)
    k.lathe([(r + .7, TOP - 3.2), (r + .7, TOP - 2.9), (r, TOP - 2.9)], MAT['trim'], n=28)
    for i in range(7):
        a = -math.pi / 2 + (i - 3) * .55; z = 4 + i * 2.4
        window(k, (r * math.cos(a), r * math.sin(a), z), (math.cos(a), math.sin(a)), .55, 1.5)
    for a in np.linspace(0, 2 * math.pi, 12, endpoint=False): window(k, (r * math.cos(a), r * math.sin(a), TOP - 2.4), (math.cos(a), math.sin(a)), .5, 1.3)
    cone(k, 0, 0, r + .25, TOP, 11.0, n=28)
    bar(k, (0, 0, TOP + 10.8), (0, 0, TOP + 12.4), .1, MAT['gold'])
    b.glow((0, -r - .6, 6), (0, -1), 1.5, 6, 160, (1, .58, .26))
    PINS['charms'] = b.W((0, 0, TOP + 12.4 + 1.6))
    DOORS['charms'] = b.W((1.8, -r - 1.6, 0))
    window(k, (r * .7 + .6, -r * .7 - .6, .1), (.7, -.7), 1.0, 2.1)
    b.finish()

def defence_tower():
    """The Defence Tower: a broad square tower with battlements and a lean turret, all business."""
    b = Building('Defence Tower', -32.0, 1.0)
    k = b.k; h = 4.6; TOP = 16.0
    k.box(-h - .5, h + .5, -h - .5, h + .5, -3, 1.5, MAT['stone_dark'])
    wall_box(k, -h, h, -h, h, TOP, MAT['stone_dark'])
    k.box(-h - .25, h + .25, -h - .25, h + .25, TOP - .3, TOP + .2, MAT['trim'])
    merlons(k, [(-h, -h), (h, -h), (h, h), (-h, h)], TOP + .6)
    cyl(k, h - 1.2, h - 1.2, 1.3, TOP, TOP + 3.0, MAT['stone_dark'], 16)          # the stair turret
    merlons(k, [(h - 1.2 + 1.3 * math.cos(a), h - 1.2 + 1.3 * math.sin(a)) for a in np.linspace(0, 2 * math.pi, 9)[:-1]], TOP + 3.6, w=.45, gap=.4, h=.6, d=.35)
    for n, (px, py) in (((0, -1), (0, -h)), ((1, 0), (h, 0)), ((-1, 0), (-h, 0))):
        t = (-n[1], n[0])
        for z in (5.0, 10.0):
            for s in (-1.8, 1.8): window(k, (px + t[0] * s, py + t[1] * s, z), n, .45, 1.8)
    bar(k, (-h + 1, -h + 1, TOP), (-h + 1, -h + 1, TOP + 4.5), .12, MAT['iron'])   # a bare flagpole
    b.point((0, 0, TOP + 1.5), 80, (1, .55, .25), .3)                       # a watch fire on the roof
    k.lathe([(.5, TOP), (.6, TOP + .6), (0, TOP + .6)], MAT['iron'], n=10); k.lathe([(.45, TOP + .6), (0, TOP + .9)], MAT['ember'], n=10)
    b.glow((h + .6, 0, 4), (1, 0), 6, 4, 220, (1, .58, .26))
    PINS['dada'] = b.W((0, 0, TOP + 4.5 + 1.0))
    DOORS['dada'] = b.W((h + 1.2, 0, 0)); DOORS['dada_n'] = b.W((0, h + 1.2, 0))
    window(k, (h, 0, .1), (1, 0), 1.3, 2.5); window(k, (0, h, .1), (0, 1), 1.2, 2.3)
    b.finish()

def dungeons():
    """The Dungeons: a low stone vault running into the bank by the loch, its arch glowing green, green light
    rising through iron grates in the snow."""
    b = Building('Dungeons', -38.5, -11.5, rot=-30)
    k = b.k; r = 2.6; Ln = 7.0
    prof = [(r * math.cos(a), r * math.sin(a)) for a in np.linspace(0, math.pi, 13)]
    outer = [(x * 1.25, z * 1.25) for x, z in prof]
    v = [(x, 0, z) for x, z in outer] + [(x, Ln, z) for x, z in outer]
    n = len(outer)
    k.add(v, [(i, i + 1, n + i + 1, n + i) for i in range(n - 1)], MAT['stone'], smooth=True)
    k.add([(x, 0, z) for x, z in outer], [tuple(range(n))], MAT['stone'])
    # the entrance: a dark arch with green light deep inside, a step down
    k.add([(x * .8, -.05, z * .8) for x, z in prof], [tuple(range(len(prof)))], MAT['green'])
    k.box(-r * 1.6, -r * 1.25, -1.5, 0, -1, 2.0, MAT['stone']); k.box(r * 1.25, r * 1.6, -1.5, 0, -1, 2.0, MAT['stone'])
    k.box(-r * 1.6, r * 1.6, -.3, 0, r * 1.25, r * 1.25 + .6, MAT['trim'])
    # a mound of snow-covered earth over the vault's back
    k.lathe([(5.2, -1.0), (4.2, 1.6), (2.6, 3.4), (0, 3.8)], MAT['rock'], loc=(0, Ln + 2.5, 0), n=20)
    # grates in the snow before it
    for gx, gy in ((-3.6, -3.4), (3.4, -3.0), (0, -6.0)):
        k.add([(gx - .9, gy - .6, .12), (gx + .9, gy - .6, .12), (gx + .9, gy + .6, .12), (gx - .9, gy + .6, .12)], [(0, 1, 2, 3)], MAT['grate'],
              uvs=[(0, 0), (1, 0), (1, 1), (0, 1)])
        k.box(gx - 1.05, gx + 1.05, gy - .75, gy + .75, -.4, .08, MAT['stone'])
        b.point((gx, gy, .9), 90, (.3, 1.0, .45), .5)
    b.point((0, .8, 1.2), 160, (.3, 1.0, .45), .6)
    PINS['potions'] = b.W((0, 1.5, 7.0))
    DOORS['potions'] = b.W((0, -2.0, 0))
    b.finish()

def gates_and_jetty():
    """The castle gates (two squat towers and an iron gate in an arch) and, on the shore below, the boathouse and
    the jetty where the boats come in across the loch."""
    b = Building('Castle Gates', -22.0, -19.0, rot=8)
    k = b.k
    for sx in (-1, 1):
        x = sx * 4.2
        wall_box(k, x - 1.9, x + 1.9, -1.9, 1.9, 8.0)
        merlons(k, [(x - 1.9, -1.9), (x + 1.9, -1.9), (x + 1.9, 1.9), (x - 1.9, 1.9)], 8.6, w=.6, gap=.55, h=.7, d=.45)
        window(k, (x, -1.9, 4.5), (0, -1), .5, 1.4)
        k.box(x - .18, x + .18, -2.3, -2.0, 3.2, 3.5, MAT['iron']); k.box(x - .16, x + .16, -2.4, -2.1, 2.8, 3.2, MAT['lamp'])
        b.point((x, -2.6, 3.2), 140, (1, .6, .28), .15)
        # wall running off each side
        k.box(6.1, 9.5, -.6, .6, -2, 4.2, MAT['stone']) if sx > 0 else k.box(-9.5, -6.1, -.6, .6, -2, 4.2, MAT['stone'])
    k.box(-2.3, 2.3, -1.2, 1.2, 4.5, 6.5, MAT['stone'])                # the arch over the gate
    for i in range(9):                                                   # the iron gate, standing open
        for sx in (-1, 1):
            a = math.radians(70) * sx; x0 = sx * 2.3
            px = x0 - sx * (i / 8) * 2.2 * math.cos(math.radians(70)); py = -(i / 8) * 2.2 * math.sin(math.radians(70)) * 1.0
            bar(k, (px, py, 0), (px, py, 4.2), .07, MAT['iron'])
    PINS['gate'] = b.W((0, 0, 9.8))
    DOORS['gate'] = b.W((0, 2.5, 0)); DOORS['gate_out'] = b.W((-1.5, -3.0, 0))
    b.finish()
    # the boathouse and jetty
    j = Building('Boathouse and jetty', -36.0, -21.0, rot=-78, z=0.0)
    k = j.k; zj = ICE_Z + .9
    k.box(-1.0, 1.0, -11, .5, zj - .15, zj, MAT['plank'])                # the deck
    for y in np.arange(-10.8, .5, .45): k.box(-1.0, 1.0, y, y + .05, zj, zj + .01, MAT['wood_dark'])
    for y in np.arange(-11, .1, 2.0):
        for x in (-1.1, 1.1): k.box(x - .12, x + .12, y - .12, y + .12, ICE_Z - .5, zj + .9, MAT['wood_dark'])
    for y in (-10.6, -5.5, -1.0):
        k.box(-1.0, -.9, y - .06, y + .06, zj, zj + 1.5, MAT['iron'])
        k.box(-1.1, -.8, y - .15, y + .15, zj + 1.5, zj + 1.9, MAT['lamp']); j.point((-.95, y, zj + 1.9), 70, (1, .6, .28), .15)
    # the boathouse: a timber house standing on piles out over the ice beside the jetty, its water door lit
    k.box(-6.8, -2.6, -9.0, -3.0, ICE_Z - .3, ICE_Z + 3.4, MAT['wood_dark'])
    gable(k, -6.8, -2.6, -9.0, -3.0, ICE_Z + 3.4, 2.2, .45, MAT['slate'], MAT['wood_dark'])
    window(k, (-4.7, -9.0, ICE_Z + .05), (0, -1), 2.4, 2.2, MAT['window'], arch=False)
    window(k, (-2.6, -6.0, ICE_Z + 1.4), (1, 0), .8, 1.0, MAT['window'], arch=False)
    j.glow((-4.7, -9.6, ICE_Z + 1.2), (0, -1), 2.5, 2, 160, (1, .6, .28))
    # three little boats frozen in by the jetty, a lantern on the first
    boat = Kit()
    hull = [(-.0, 1.9), (.55, 1.3), (.75, 0), (.6, -1.4), (0, -1.8)]
    bv = [(x, y, 0) for x, y in hull] + [(-x, y, 0) for x, y in hull[1:-1]][::-1]
    nb = len(bv)
    top = [(x * 1.0, y, .45) for x, y, _ in bv]; bot = [(x * .55, y * .85, -.05) for x, y, _ in bv]
    boat.add(top + bot, [(i, (i + 1) % nb, nb + (i + 1) % nb, nb + i) for i in range(nb)] + [tuple(range(nb, 2 * nb))[::-1]], MAT['wood'])
    for i, (x, y, a) in enumerate(((2.6, -8.0, .3), (-4.4, -11.8, -.15), (2.8, -3.5, .1))):
        k.merge(boat, TRS((x, y, ICE_Z + .05), (0, 0, a)))
    k.box(2.55, 2.65, -8.1, -8.0, ICE_Z + .4, ICE_Z + 1.4, MAT['iron']); k.box(2.45, 2.75, -8.2, -7.9, ICE_Z + 1.4, ICE_Z + 1.7, MAT['lamp'])
    j.point((2.6, -8.05, ICE_Z + 1.9), 40, (1, .6, .28), .1)
    DOORS['jetty'] = j.W((0, .5, 0))
    j.finish()

def watchtower():
    """The old Watchtower: a broken round tower on a rocky rise, its top fallen in, a brazier still kept in it."""
    x, y = RISE[0], RISE[1] - 1.0
    b = Building('Watchtower', x, y, z=ground(x, y) - .3)
    k = b.k; r0, r1 = 3.6, 2.7; n = 36
    rr = random.Random(9)
    tops = []
    for i in range(n):
        a = 2 * math.pi * i / n
        t = 11.0 + 3.0 * math.cos(a - 2.2) + rr.uniform(-1.6, 1.6)
        if 0.2 < a < 1.3: t = rr.uniform(4.5, 6.0)                   # a great bite fallen out of it
        tops.append(t)
    v, f = [], []
    for i in range(n):
        a = 2 * math.pi * i / n; ca, sa = math.cos(a), math.sin(a)
        v += [(r0 * ca, r0 * sa, -3), (r0 * ca, r0 * sa, tops[i]), (r1 * ca, r1 * sa, tops[i]), (r1 * ca, r1 * sa, -3)]
    for i in range(n):
        a_, b_ = 4 * i, 4 * ((i + 1) % n)
        f += [(a_, b_, b_ + 1, a_ + 1), (a_ + 1, b_ + 1, b_ + 2, a_ + 2), (a_ + 2, b_ + 2, b_ + 3, a_ + 3)]
    k.add(v, f, MAT['stone_dark'])
    k.lathe([(r1, .5), (0, .5)], MAT['rock'], n=24)
    for a in (-1.2, 2.5, 3.6): window(k, (r0 * math.cos(a), r0 * math.sin(a), 6.0), (math.cos(a), math.sin(a)), .45, 1.4, MAT['window'])
    k.lathe([(.45, .5), (.55, 1.1), (0, 1.1)], MAT['iron'], n=10); k.lathe([(.48, 1.1), (0, 1.35)], MAT['ember'], n=10)
    b.point((0, 0, 2.2), 260, (1, .5, .2), .4)
    # fallen blocks and rocks round its foot
    for i in range(14):
        a = rr.uniform(0, 2 * math.pi); d = rr.uniform(4.2, 8.5)
        s = rr.uniform(.4, .9)
        k.box(-s, s, -s * .7, s * .7, -s * .6, s * .6, MAT['stone_dark'], TRS((d * math.cos(a), d * math.sin(a), ground(x + d * math.cos(a), y + d * math.sin(a)) - b.loc.z), (rr.uniform(0, 1), rr.uniform(0, 1), rr.uniform(0, 3))))
    PINS['advDada'] = b.W((0, 0, 14.5 + 2.0))
    DOORS['watch'] = b.W((0, -r0 - 1.0, 0))
    b.finish()

def observatory():
    """The Observatory: a round tower, a gallery, a green copper dome split open, a brass telescope looking out."""
    b = Building('Observatory', 31.0, 29.5)
    k = b.k; r = 4.2; TOP = 12.0
    cyl(k, 0, 0, r + .6, -3, 2.0, MAT['stone'], 32)
    cyl(k, 0, 0, r, 2.0, TOP, MAT['stone'], 32)
    k.lathe([(r + 1.0, TOP), (r + 1.0, TOP + .35), (r - .2, TOP + .35)], MAT['trim'], n=32)
    for a in np.linspace(0, 2 * math.pi, 20, endpoint=False):            # the gallery rail
        bar(k, ((r + .9) * math.cos(a), (r + .9) * math.sin(a), TOP + .35), ((r + .9) * math.cos(a), (r + .9) * math.sin(a), TOP + 1.3), .08, MAT['iron'])
    k.lathe([(r + .95, TOP + 1.3), (r + .85, TOP + 1.3)], MAT['iron'], n=32)
    # the dome, with its shutter slit open towards the north-west sky
    dome = [(r * .9 * math.cos(t), TOP + .35 + r * .9 * math.sin(t)) for t in np.linspace(0, math.pi / 2, 10)]
    k.lathe(dome, MAT['verdigris'], n=40)
    slit = math.radians(125)
    sv = []
    for t in np.linspace(.1, math.pi / 2, 9):
        for s in (-.16, .16):
            a = slit + s; rr_ = r * .905 * math.cos(t); sv.append((rr_ * math.cos(a), rr_ * math.sin(a), TOP + .35 + r * .905 * math.sin(t)))
    k.add(sv, [(2 * i, 2 * i + 1, 2 * i + 3, 2 * i + 2) for i in range(8)], MAT['iron'])
    # the telescope: a long brass tube on a mount, pointing up out of the slit
    d = Vector((math.cos(slit), math.sin(slit), 0)) * .62 + Vector((0, 0, .78)); d.normalize()
    base = Vector((0, 0, TOP + 2.8))
    k.lathe([(.5, 0), (.5, 5.5), (.62, 5.6), (.62, 6.2), (0, 6.2)], MAT['brass'], mtx=Matrix.LocRotScale(base - d * 1.6, d.to_track_quat('Z', 'Y'), Vector((1, 1, 1))), n=16)
    k.lathe([(.32, 0), (.32, 1.4), (0, 1.4)], MAT['brass'], mtx=Matrix.LocRotScale(base - d * 2.2, d.to_track_quat('Z', 'Y'), Vector((1, 1, 1))), n=12)
    for a in np.linspace(0, 2 * math.pi, 8, endpoint=False):
        window(k, (r * math.cos(a), r * math.sin(a), 7.5), (math.cos(a), math.sin(a)), .6, 1.6)
    window(k, (0, -r, 3.2), (0, -1), .7, 1.8)
    b.point((0, 0, TOP + 2.2), 120, (1, .7, .4), .6)                     # lamplight inside the dome, out through the slit
    b.glow((0, -r - .7, 5), (0, -1), 3, 6, 160, (1, .58, .26))
    PINS['advCharms'] = b.W((0, 0, TOP + r + 2.6))
    DOORS['observatory'] = b.W((0, -r - 1.6, 0))
    window(k, (0, -r - .6, .1), (0, -1), 1.1, 2.2)
    b.finish()

def duelling_hall():
    """The Duelling Hall: long and plain, buttressed, a big round window glowing in its south gable."""
    b = Building('Duelling Hall', 35.5, 12.0, rot=-8)
    k = b.k; X, Y0, Y1, WH, RH = 5.0, -11.0, 11.0, 8.0, 5.5
    wall_box(k, -X, X, Y0, Y1, WH)
    gable(k, -X, X, Y0, Y1, WH, RH)
    for y in np.arange(Y0 + 2.5, Y1, 3.7):
        for sx in (-1, 1): k.box(sx * X - .6 if sx < 0 else X, sx * X if sx < 0 else X + .6, y - .4, y + .4, -3, WH - 1.0, MAT['stone'])
    for y in np.arange(Y0 + 4.35, Y1 - 1, 3.7):
        window(k, (-X, y, 3.0), (-1, 0), .9, 3.4); window(k, (X, y, 3.0), (1, 0), .9, 3.4)
    c0 = (0, Y0, WH - .6)
    disk(k, c0, (0, -1, 0), 2.6, MAT['trim'], out=.06)
    disk(k, c0, (0, -1, 0), 2.2, MAT['rose'], out=.12)
    for i in range(8):                                                    # the round window's tracery
        a = math.pi * i / 4
        bar(k, (0, Y0 - .2, WH - .6), (2.2 * math.cos(a), Y0 - .2, WH - .6 + 2.2 * math.sin(a)), .13, MAT['trim'])
    ring(k, (0, Y0 - .2, WH - .6), (0, 1, 0), 1.0, .08, MAT['trim'])
    k.box(-1.0, 1.0, Y0 - .3, Y0, -1, 2.4, MAT['wood_dark'])
    window(k, (0, Y0, .1), (0, -1), 1.6, 2.5)
    b.glow((0, Y0 - .6, 4.0), (0, -1), 4, 4, 420, (1, .55, .22))
    for sx in (-1, 1): b.glow((sx * (X + .5), 0, 3.5), (sx, 0), 18, 2.5, 380, (1, .58, .26))
    PINS['versus'] = b.W((0, -1.0, WH + RH + 2.8))
    DOORS['duel_s'] = b.W((0, Y0 - 1.0, 0)); DOORS['duel_e'] = b.W((X + 1.0, 5.0, 0))
    window(k, (X, 5.0, .1), (1, 0), 1.2, 2.3)
    b.finish()

def glasshouses():
    """The Glasshouses: three long glass houses with arched roofs on low brick walls, lush and lit inside."""
    b = Building('Glasshouses', 24.5, -15.5, rot=4)
    k = b.k; rr = random.Random(3)
    for gx in (-7.0, 0.0, 7.0):
        w, L0, L1, wh = 2.6, -6.5, 6.5, 2.0
        k.box(gx - w - .2, gx + w + .2, L0 - .2, L1 + .2, -1.5, .7, MAT['stone'])
        prof = [(w, .7), (w, wh)] + [(w * math.cos(t), wh + w * .8 * math.sin(t)) for t in np.linspace(0, math.pi, 13)[1:]] + [(-w, .7)]
        v = [(gx + x, L0, z) for x, z in prof] + [(gx + x, L1, z) for x, z in prof]
        n = len(prof)
        k.add(v, [(i, i + 1, n + i + 1, n + i) for i in range(n - 1)] + [tuple(range(n))[::-1], tuple(range(n, 2 * n))], MAT['glass'], smooth=True)
        for y in np.arange(L0, L1 + .1, 1.3):                            # iron ribs
            pts = [(gx + x, y, z) for x, z in prof]
            for p0, p1 in zip(pts, pts[1:]): bar(k, p0, p1, .07, MAT['iron'])
        bar(k, (gx, L0, wh + w * .8), (gx, L1, wh + w * .8), .1, MAT['iron'])
        for i in range(34):                                              # plants: green mounds, some in flower
            px, py = rr.uniform(-w + .6, w - .6), rr.uniform(L0 + .6, L1 - .6); s = rr.uniform(.35, .9)
            k.lathe([(s, 0), (s * 1.1, s * .5), (s * .7, s * 1.1), (0, s * 1.3)], MAT['leaf'], loc=(gx + px, py, .7), n=8)
            if rr.random() < .3: k.lathe([(.18, 0), (0, .3)], MAT['bloom' if rr.random() < .6 else 'fruit'], loc=(gx + px + .1, py, .7 + s * 1.2), n=6)
        for y in (-3.5, 3.0): b.point((gx, y, 2.8), 140, (1.0, .82, .5), .4)
    PINS['advPotions'] = b.W((0, 0, 7.6))
    DOORS['glass_s'] = b.W((0, -7.6, 0)); DOORS['glass_n'] = b.W((7.0, 7.6, 0)); DOORS['glass_nw'] = b.W((-7.0, 7.6, 0))
    b.finish()

def broom_shed_and_field():
    """The broom shed: a timber shed, its doors open on a lit room of brooms, beside the flying field and its ring posts."""
    b = Building('Broom shed', 46.5, -3.5, rot=-12)
    k = b.k
    k.box(-3.5, 3.5, -2.5, 2.5, -1.5, 3.0, MAT['wood_dark'])
    gable(k, -3.5, 3.5, -2.5, 2.5, 3.0, 2.2, .5, MAT['slate'], MAT['wood_dark'], along='x')
    window(k, (0, -2.5, .05), (0, -1), 2.6, 2.4, MAT['window'], arch=False)
    for x in (-2.6, 2.6): window(k, (x, -2.5, 1.3), (0, -1), .7, .8, MAT['window'], arch=False)
    for i in range(6):                                                    # brooms leaning on the wall
        x = 3.7; y = -1.8 + i * .6
        bar(k, (x, y, 0), (x + .35, y + .1, 2.0), .07, MAT['wood'])
        k.lathe([(.18, 0), (.05, .55)], MAT['wood'], loc=(x, y, 0), n=6)
    b.glow((0, -3.3, 1.0), (0, -1), 3, 2, 260, (1, .6, .28))
    PINS['flying'] = b.W((0, 0, 9.0))
    DOORS['shed'] = b.W((0, -3.6, 0)); DOORS['shed_w'] = b.W((-4.5, 0, 0))
    b.finish()
    # ring posts on the field
    f = Building('Flying field', 0, 0, z=0.0)
    for (x, y, h, r) in ((51, -13, 5.0, 1.3), (57, -19, 6.5, 1.5), (61, -9, 4.2, 1.2), (47, -21, 4.0, 1.2)):
        z0 = ground(x, y)
        bar(f.k, (x, y, z0 - .5), (x, y, z0 + h), .26, MAT['wood_dark'])
        ring(f.k, (x, y, z0 + h + r), (.35, 1, 0), r, .2, MAT['gold'])
        EXTRA_CLEAR.append((x, y, 3.0))
    f.finish()

def galehoop_pitch():
    """The Galehoop pitch: a level oval of snow with a trodden edge, low timber stands on the long sides, and three
    tall hoops at each end (the middle one tallest)."""
    cx, cy = 54.0, 34.0
    b = Building('Galehoop pitch', cx, cy)
    k = b.k; a, bb = 10.0, 18.0
    # the oval's edge: a low board fence
    n = 64
    for i in range(n):
        t0, t1 = 2 * math.pi * i / n, 2 * math.pi * (i + 1) / n
        p0 = (a * math.cos(t0), bb * math.sin(t0)); p1 = (a * math.cos(t1), bb * math.sin(t1))
        L_ = math.hypot(p1[0] - p0[0], p1[1] - p0[1]); ang = math.atan2(p1[1] - p0[1], p1[0] - p0[0])
        z0 = ground(cx + p0[0], cy + p0[1]) - b.loc.z
        k.box(0, L_ + .02, -.14, .14, z0 - .4, z0 + .75, MAT['wood'], TRS((p0[0], p0[1], 0), (0, 0, ang)))
    for t in (.62, 2.52, 3.76, 5.66):                                    # tall lamp posts light the pitch for evening play
        x, y = (a + 1.0) * math.cos(t), (bb + 1.0) * math.sin(t)
        z0 = ground(cx + x, cy + y) - b.loc.z
        bar(k, (x, y, z0 - .5), (x, y, z0 + 6.5), .2, MAT['iron'])
        k.box(x - .3, x + .3, y - .3, y + .3, z0 + 6.5, z0 + 7.1, MAT['lamp'])
        k.add([(x - .4, y - .4, z0 + 7.1), (x + .4, y - .4, z0 + 7.1), (x + .4, y + .4, z0 + 7.1), (x - .4, y + .4, z0 + 7.1), (x, y, z0 + 7.5)],
              [(0, 1, 4), (1, 2, 4), (2, 3, 4), (3, 0, 4)], MAT['iron'])
        b.point((x * .96, y * .96, z0 + 6.8), 900, (1, .64, .32), .3)
    # centre circle, trodden
    for sy in (-1, 1):
        for i, (x, h) in enumerate(((-4.0, 8.0), (0, 11.0), (4.0, 8.0))):
            y = sy * (bb - 3.0)
            bar(k, (x, y, -1.0), (x, y, h), .34, MAT['wood_dark'])
            rr_ = 1.9 if x == 0 else 1.6
            ring(k, (x, y, h + rr_), (0, 1, 0), rr_, .24, MAT['gold'])
            b.point((x, y + sy * .3, h + rr_), 18, (1, .7, .35), .3)
    # stands: small tiered timber stands, roofed, two on each long side
    for sx in (-1, 1):
        for y in (-7.0, 7.0):
            x0 = sx * (a + 1.2)
            for t in range(3):
                xx = x0 + sx * t * 1.0
                k.box(min(xx, xx + sx * 1.0), max(xx, xx + sx * 1.0), y - 3.5, y + 3.5, -1.0, .6 + t * .7, MAT['wood'])
            xb = x0 + sx * 3.0
            k.box(min(xb, xb + sx * .3), max(xb, xb + sx * .3), y - 3.5, y + 3.5, -1, 4.2, MAT['wood_dark'])
            v = [(xb + sx * .3, y - 3.8, 4.3), (xb + sx * .3, y + 3.8, 4.3), (x0 - sx * .3, y + 3.8, 3.5), (x0 - sx * .3, y - 3.8, 3.5)]
            k.add(v + [(q[0], q[1], q[2] - .2) for q in v], box_geo(0, 1, 0, 1, 0, 1)[1], MAT['slate'])
            for yy in (y - 3.2, y + 3.2): bar(k, (x0 - sx * .2, yy, -1), (x0 - sx * .2, yy, 3.5), .15, MAT['wood_dark'])
            b.point((x0 + sx * 1.2, y, 3.0), 90, (1, .6, .28), .3)
            k.box(x0 - .1, x0 + .1, y - .1, y + .1, 3.1, 3.35, MAT['lamp'])
    # the pitch itself: snow rolled flat and smooth, in faint stripes, a trodden ring at the centre
    n = 72; v = [(0, 0, .1)] + [(a * .98 * math.cos(2 * math.pi * i / n), bb * .98 * math.sin(2 * math.pi * i / n), .1) for i in range(n)]
    for i in range(len(v)): v[i] = (v[i][0], v[i][1], ground(cx + v[i][0], cy + v[i][1]) - b.loc.z + .05)
    k.add(v, [(0, 1 + i, 1 + (i + 1) % n) for i in range(n)], MAT['pitch'], smooth=True)
    ring(k, (0, 0, ground(cx, cy) - b.loc.z + .02), (0, 0, 1), 3.2, .25, MAT['path'])
    PINS['galehoop'] = b.W((0, 0, 5.0))
    DOORS['pitch'] = b.W((0, -bb - 1.0, 0))
    b.finish()
    # the trodden oval of the pitch's edge and the centre, as path ribbons (not footpaths for the game)
    oval = [(cx + (a - 1.3) * math.cos(t), cy + (bb - 1.3) * math.sin(t)) for t in np.linspace(0, 2 * math.pi, 120)]
    return oval

# ---------- paths: trodden tracks between the places, lanterns along them ----------
def catmull(pts, step=.5):
    """A smooth curve through the waypoints, sampled every `step` metres along its length."""
    P_ = [Vector((p[0], p[1])) for p in pts]
    P_ = [P_[0] * 2 - P_[1]] + P_ + [P_[-1] * 2 - P_[-2]]
    dense = []
    for i in range(1, len(P_) - 2):
        p0, p1, p2, p3 = P_[i - 1], P_[i], P_[i + 1], P_[i + 2]
        for s in range(20):
            t = s / 20
            dense.append(.5 * ((2 * p1) + (-p0 + p2) * t + (2 * p0 - 5 * p1 + 4 * p2 - p3) * t * t + (-p0 + 3 * p1 - 3 * p2 + p3) * t ** 3))
    dense.append(P_[-2])
    out = [dense[0]]; acc = 0.0
    for a, b_ in zip(dense, dense[1:]):
        seg = (b_ - a).length
        while acc + seg >= step:
            t = (step - acc) / seg; a = a + (b_ - a) * t; seg = (b_ - a).length; acc = 0.0
            out.append(a.copy())
        acc += seg
    if (out[-1] - dense[-1]).length > .15: out.append(dense[-1])
    return out

def ribbon(k, pts, width, m, lift=.07):
    n = len(pts); v, uv = [], []
    s = 0.0
    for i, p in enumerate(pts):
        d = (pts[min(i + 1, n - 1)] - pts[max(i - 1, 0)]).normalized(); nn = Vector((-d.y, d.x))
        if i: s += (p - pts[i - 1]).length
        for side in (-1, 1):
            q = p + nn * side * width / 2
            v.append((q.x, q.y, ground(q.x, q.y) + lift)); uv.append((s / width, (side + 1) / 2))
    f = [(2 * i, 2 * i + 2, 2 * i + 3, 2 * i + 1) for i in range(n - 1)]
    base = len(k.v)
    k.add(v, f, m, uvs=uv, smooth=True)

def lantern_kit():
    k = Kit()
    k.box(-.07, .07, -.07, .07, -.3, 1.75, MAT['iron'])
    k.box(-.17, .17, -.17, .17, 1.75, 1.8, MAT['iron'])
    k.box(-.14, .14, -.14, .14, 1.8, 2.15, MAT['lamp'])
    k.add([(-.2, -.2, 2.15), (.2, -.2, 2.15), (.2, .2, 2.15), (-.2, .2, 2.15), (0, 0, 2.42)], [(0, 1, 4), (1, 2, 4), (2, 3, 4), (3, 0, 4)], MAT['iron'])
    return k

PATHS = [   # (from, to, waypoints from door to door)
    ('hall', 'duelclub', ['hall_s', 'court_n', 'fountain']),
    ('hall', 'cup', ['hall_s', (4.5, -4.3), (10.0, -3.6), (14.0, -1.8), 'cup']),
    ('hall', 'exam', ['hall_e', (9.4, 21.0), 'exam']),
    ('hall', 'charms', ['hall_w2', (-11.5, 14.0), 'charms']),
    ('hall', 'dada', ['hall_w1', (-12.0, 2.5), (-20.0, 1.0), 'dada']),
    ('dada', 'advDada', ['dada_n', (-33.5, 11.0), (-39.0, 16.5), 'watch']),
    ('exam', 'advCharms', ['exam_e', (20.0, 24.0), (26.5, 23.4), 'observatory']),
    ('cup', 'versus', ['cup', (22.0, -.8), (29.5, -.8), 'duel_s']),
    ('versus', 'galehoop', ['duel_e', (47.0, 14.0), 'pitch']),
    ('duelclub', 'gate', ['court_w', (-16.0, -15.4), 'gate']),
    ('gate', 'potions', ['gate', (-27.5, -14.6), (-34.0, -12.6), 'potions']),
    ('duelclub', 'advPotions', ['court_e', (12.5, -11.8), 'glass_nw']),
    ('advPotions', 'flying', ['glass_n', (37.0, -6.0), 'shed']),
]

def paths_and_lanterns():
    k = Kit(); lk = lantern_kit(); out = []; lamps = []
    for fr, to, wps in PATHS:
        pts = [DOORS[w].to_2d() if isinstance(w, str) else Vector(w) for w in wps]
        samp = catmull(pts, .5)
        ribbon(k, samp, 2.3, MAT['path'])
        out.append((fr, to, samp))
        # lanterns every 9 m or so, alternating sides, not too close to one already standing
        acc = 4.0; side = 1
        for i in range(1, len(samp) - 4):
            acc += .5
            if acc < 6.0: continue
            p = samp[i]; d = (samp[i + 1] - samp[i - 1]).normalized(); nn = Vector((-d.y, d.x))
            q = p + nn * side * 1.35
            if any((q - l_).length < 4.0 for l_ in lamps): continue
            lamps.append(q); acc = 0.0; side = -side
    for q in lamps:
        z = ground(q.x, q.y)
        k.merge(lk, TRS((q.x, q.y, z)))
        point_light('Path lantern', (q.x, q.y, z + 2.0), 85, (1, .6, .28), .12)
    k.build('Paths and lanterns')
    return out, lamps

# ---------- the woods: pines everywhere but the places and the paths ----------
def pine_kit(seed):
    rr = random.Random(seed); k = Kit()
    h = rr.uniform(9, 13); r = h * rr.uniform(.27, .33); tiers = 6
    k.lathe([(.25, -.5), (.18, h * .3)], MAT['wood_dark'], n=6)
    for i in range(tiers):
        t = i / (tiers - 1)
        zb = h * (.15 + .66 * t); top = zb + h * (.3 - .1 * t); rad = r * (1 - .78 * t) * rr.uniform(.9, 1.1)
        n = 14; v = [(0, 0, top)]
        for j in range(n):
            a = 2 * math.pi * j / n + rr.uniform(-.1, .1) + i
            rj = rad * (1.0 if j % 2 == 0 else .68)
            v.append((rj * math.cos(a), rj * math.sin(a), zb - (.35 if j % 2 == 0 else .05) * rad * .5))
        v.append((0, 0, zb + .25 * (top - zb)))
        f = [(0, 1 + j, 1 + (j + 1) % n) for j in range(n)] + [(n + 1, 1 + (j + 1) % n, 1 + j) for j in range(n)]
        k.add(v, f, MAT['needles'], smooth=False)
    k.lathe([(.08, h * .97), (0, h * 1.08)], MAT['needles'], n=5)
    return k

def woods(paths, lamps):
    kinds = [pine_kit(s).build(f'Pine {s}', put=False) for s in range(6)]
    pathpts = np.array([[p.x, p.y] for _, _, s in paths for p in s[::4]])
    clear = [(p.x, p.y, r) for p, r in ((PINS['hall'], 22), (PINS['cup'], 10), (PINS['exam'], 7), (PINS['duelclub'], 13), (PINS['charms'], 6),
                                         (PINS['dada'], 8), (PINS['potions'], 9), (PINS['gate'], 9), (PINS['advDada'], 8), (PINS['advCharms'], 8),
                                         (PINS['versus'], 14), (PINS['advPotions'], 13), (PINS['flying'], 7))]
    clear += [(-36, -21, 9), (54, 34, 24), (54, 16, 6), (53, -16, 12)] + EXTRA_CLEAR
    rr = random.Random(21); placed = []
    cam = S.camera; bpy.context.view_layer.update()
    for _ in range(26000):
        x, y = rr.uniform(-150, 150), rr.uniform(-55, 170)
        q = world_to_camera_view(S, cam, Vector((x, y, ground(x, y) + 5)))
        if not (-.08 < q.x < 1.08 and -.15 < q.y < 1.1): continue
        if world_to_camera_view(S, cam, Vector((x, y, ground(x, y)))).y < .13: continue     # the bottom edge stays plain snow
        if loch(x, y) > -.08: continue
        # density: thin within the grounds, thick on the hills and at the edges, in clumps
        rr_ = math.hypot((x - 6) / 64, (y - 10) / 44)
        dens = .02 + .8 * smooth01(.85, 1.4, rr_)
        dens *= .45 + .8 * smooth01(-.15, .35, nz(x, y, 22, 11))
        if y > 50: dens = max(dens, .5 + .4 * smooth01(-.2, .3, nz(x, y, 18, 12)))
        if rr.random() > dens: continue
        if any(math.hypot(x - cx_, y - cy_) < r_ for cx_, cy_, r_ in clear): continue
        if len(pathpts) and np.min(np.hypot(pathpts[:, 0] - x, pathpts[:, 1] - y)) < 4.5: continue
        if any(math.hypot(x - px, y - py) < 2.2 for px, py in placed[-60:]): continue
        placed.append((x, y))
    for i, (x, y) in enumerate(placed):
        s = rr.uniform(.6, 1.15) * (1.15 if y > 50 else 1.0)
        o = put(kinds[i % len(kinds)], f'Pine', (x, y, ground(x, y) - .2), (0, 0, rr.uniform(0, 6.28)), s)
    # rocks on the watchtower's rise and along the loch shore
    rk = Kit()
    for i in range(70):
        if i < 30:
            a = rr.uniform(0, 6.28); d = rr.uniform(5, 14); x, y = RISE[0] + d * math.cos(a), RISE[1] + d * math.sin(a)
        else:
            x, y = rr.uniform(-110, -20), rr.uniform(-60, 20)
            if not (-.1 < loch(x, y) < .02): continue
            if world_to_camera_view(S, S.camera, Vector((x, y, 0))).y < .14: continue
        if any(math.hypot(x - px, y - py) < 3.5 for px, py in [(p.x, p.y) for _, _, s_ in paths for p in s_[::6]]): continue
        bm = bmesh.new(); bmesh.ops.create_icosphere(bm, subdivisions=2, radius=1.0)
        s = rr.uniform(.7, 2.2); sq = rr.uniform(.45, .8)
        vs = [(v.co.x * s * (1 + .3 * noise.noise(v.co * 1.7 + Vector((i, 0, 0)))), v.co.y * s * (1 + .3 * noise.noise(v.co * 1.7 + Vector((0, i, 0)))), v.co.z * s * sq) for v in bm.verts]
        fs = [tuple(v.index for v in f.verts) for f in bm.faces]; bm.free()
        rk.add(vs, fs, MAT['rock'], TRS((x, y, ground(x, y) - .2), (0, 0, rr.uniform(0, 6))), smooth=True)
    rk.build('Rocks')
    return len(placed)

# ---------- the sky: night, stars, the aurora (seen only in the ice and in its light on the snow) ----------
def sky():
    w = S.world; nt = w.node_tree; nt.nodes.clear()
    out = nt.nodes.new('ShaderNodeOutputWorld')
    class Wm:   # let the material node helpers work on the world
        node_tree = nt
    m = Wm
    tc = N(m, 'ShaderNodeTexCoord'); d = tc.outputs['Generated']
    nrm = N(m, 'ShaderNodeVectorMath'); nrm.operation = 'NORMALIZE'; L(m, d, nrm.inputs[0]); d = nrm.outputs['Vector']
    sep = N(m, 'ShaderNodeSeparateXYZ'); L(m, d, sep.inputs[0])
    elev = M(m, 'ARCSINE', sep.outputs['Z']); az = M(m, 'ARCTAN2', sep.outputs['X'], sep.outputs['Y'])   # az 0 = north
    base = ramp(m, elev, [(0, (.02, .03, .07)), (.15, (.006, .012, .04)), (.6, (.002, .004, .016))])
    vo = N(m, 'ShaderNodeTexVoronoi'); vo.inputs['Scale'].default_value = 260.0; L(m, d, vo.inputs['Vector'])
    stars = M(m, 'MULTIPLY', M(m, 'LESS_THAN', vo.outputs['Distance'], .05), 1.5)
    col = mixc(m, stars, base, (.8, .85, 1.0), 'ADD')
    # the aurora: folded curtains over the northern sky, green low, violet higher, fine upright rays
    def curtain(e0, wander, up, gain, c_low, c_high, seed, spread):
        wn = N(m, 'ShaderNodeTexNoise', Scale=1.0, Detail=3.0); wn.noise_dimensions = '2D'
        cv = N(m, 'ShaderNodeCombineXYZ'); L(m, M(m, 'MULTIPLY', az, 1.6), cv.inputs['X']); cv.inputs['Y'].default_value = seed
        L(m, cv.outputs[0], wn.inputs['Vector'])
        ec = M(m, 'ADD', e0, M(m, 'MULTIPLY', M(m, 'SUBTRACT', wn.outputs['Fac'], .5), wander))
        s_ = M(m, 'SUBTRACT', elev, ec)
        lo = M(m, 'ADD', 1.0, M(m, 'MULTIPLY', s_, 10.0), clamp=True)
        hi = M(m, 'SUBTRACT', 1.0, M(m, 'MULTIPLY', s_, up), clamp=True)
        band = M(m, 'MULTIPLY', lo, hi)
        rn = N(m, 'ShaderNodeTexNoise', Scale=1.0, Detail=2.0); rn.noise_dimensions = '2D'
        cr = N(m, 'ShaderNodeCombineXYZ'); L(m, M(m, 'MULTIPLY', az, 30.0), cr.inputs['X']); L(m, M(m, 'MULTIPLY', elev, 1.5), cr.inputs['Y'])
        L(m, cr.outputs[0], rn.inputs['Vector'])
        rays = map_r(m, rn.outputs['Fac'], .32, .7, .05, 1.0)
        fn = N(m, 'ShaderNodeTexNoise', Scale=1.0, Detail=1.0); fn.noise_dimensions = '2D'
        cf = N(m, 'ShaderNodeCombineXYZ'); L(m, M(m, 'MULTIPLY', az, 4.0), cf.inputs['X']); cf.inputs['Y'].default_value = seed + 3.7
        L(m, cf.outputs[0], fn.inputs['Vector'])
        rays = M(m, 'MULTIPLY', rays, map_r(m, fn.outputs['Fac'], .38, .62, .1, 1.0))
        north = map_r(m, M(m, 'ABSOLUTE', az), 0, spread, 1, 0)
        amt = M(m, 'MULTIPLY', M(m, 'MULTIPLY', band, rays), M(m, 'MULTIPLY', north, gain))
        hue = mixc(m, map_r(m, s_, 0, .3, 0, 1), c_low, c_high)
        return amt, hue
    g = float(A.get('sky', 1.0))
    a1, h1 = curtain(.7, .3, 2.6, .9 * g, (.08, 1.0, .35), (.55, .14, 1.0), 1.3, 1.9)
    a2, h2 = curtain(1.0, .25, 3.0, .6 * g, (.15, .95, .45), (.6, .18, 1.0), 7.9, 1.6)
    col = mixc(m, a1, col, h1, 'ADD'); col = mixc(m, a2, col, h2, 'ADD')
    bg = nt.nodes.new('ShaderNodeBackground'); L(m, col, bg.inputs['Color'])
    # the sky lights the snow only faintly, but the glassy ice mirrors it clearly
    lp = N(m, 'ShaderNodeLightPath')
    L(m, M(m, 'ADD', .8, M(m, 'MULTIPLY', lp.outputs['Is Glossy Ray'], float(A.get('mirror', 2.2)))), bg.inputs['Strength'])
    L(m, bg.outputs[0], out.inputs[0])

def moon():
    l = bpy.data.lights.new('Moon', 'SUN'); l.energy = float(A.get('moon', .6)); l.color = (.6, .72, 1.0); l.angle = math.radians(1.2)
    o = bpy.data.objects.new('Moon', l); link(o)
    o.rotation_euler = Euler((math.radians(90 - 38), 0, math.radians(-65)))    # from the west-south-west, 38 degrees up
    return o

# ---------- the camera, the compositor ----------
def build_camera():
    p = Math_cam()
    cam = camera(tuple(p), tuple(CAM_TARGET), CAM_LENS)
    cam.data.sensor_width = 36.0; cam.data.sensor_fit = 'HORIZONTAL'; cam.data.clip_end = 1000
    return cam

def Math_cam():
    pr = math.radians(CAM_PITCH)
    return CAM_TARGET + Vector((0, -CAM_DIST * math.cos(pr), CAM_DIST * math.sin(pr)))

def post(pct):
    vl = S.view_layers[0]; vl.use_pass_mist = True
    ms = S.world.mist_settings; ms.start = 200.0; ms.depth = 160.0; ms.falloff = 'QUADRATIC'
    nt = bpy.data.node_groups.new('Map finish', 'CompositorNodeTree')
    S.compositing_node_group = nt
    rl = nt.nodes.new('CompositorNodeRLayers')
    nt.interface.new_socket('Image', in_out='OUTPUT', socket_type='NodeSocketColor')
    go = nt.nodes.new('NodeGroupOutput')
    def mix(fac, a, b, blend='MIX'):
        mx = nt.nodes.new('ShaderNodeMix'); mx.data_type = 'RGBA'; mx.blend_type = blend
        fa = [x for x in mx.inputs if x.name == 'Factor' and x.type == 'VALUE'][0]
        A_ = [x for x in mx.inputs if x.name == 'A' and x.type == 'RGBA'][0]; B_ = [x for x in mx.inputs if x.name == 'B' and x.type == 'RGBA'][0]
        for sock, v in ((fa, fac), (A_, a), (B_, b)):
            if isinstance(v, (int, float)): sock.default_value = v
            elif isinstance(v, tuple): sock.default_value = v
            else: nt.links.new(v, sock)
        return [x for x in mx.outputs if x.type == 'RGBA'][0]
    def math_(op, a, b):
        n = nt.nodes.new('ShaderNodeMath'); n.operation = op
        for i, v in enumerate((a, b)):
            if isinstance(v, (int, float)): n.inputs[i].default_value = v
            else: nt.links.new(v, n.inputs[i])
        return n.outputs[0]
    # cold night air thickening with distance over the far hills
    haze = mix(math_('MULTIPLY', rl.outputs['Mist'], .55), rl.outputs['Image'], (.03, .045, .085, 1))
    gl = nt.nodes.new('CompositorNodeGlare')
    gl.inputs['Type'].default_value = 'Fog Glow'; gl.inputs['Quality'].default_value = 'High'
    for name, v in (('Threshold', .9), ('Strength', float(A.get('glare', .7))), ('Size', .7), ('Saturation', 1.0)):
        gl.inputs[name].default_value = v
    nt.links.new(haze, gl.inputs['Image'])
    img = gl.outputs['Image']
    # tilt-shift: a light blur at the very top and bottom edges
    bl = nt.nodes.new('CompositorNodeBlur'); bl.inputs['Size'].default_value = (7 * pct / 100, 7 * pct / 100)
    nt.links.new(img, bl.inputs['Image'])
    bx = nt.nodes.new('CompositorNodeBoxMask'); bx.inputs['Size'].default_value = (2.0, .66); bx.inputs['Position'].default_value = (.5, .5)
    bb = nt.nodes.new('CompositorNodeBlur'); bb.inputs['Size'].default_value = (120 * pct / 100, 120 * pct / 100)
    nt.links.new(bx.outputs['Mask'], bb.inputs['Image'])
    tilt = math_('SUBTRACT', 1.0, bb.outputs['Image'])
    img = mix(tilt, img, bl.outputs['Image'])
    # a gentle vignette
    el = nt.nodes.new('CompositorNodeEllipseMask'); el.inputs['Size'].default_value = (1.3, 1.2); el.inputs['Position'].default_value = (.5, .5)
    eb = nt.nodes.new('CompositorNodeBlur'); eb.inputs['Size'].default_value = (300 * pct / 100, 300 * pct / 100)
    nt.links.new(el.outputs['Mask'], eb.inputs['Image'])
    vm = nt.nodes.new('ShaderNodeMapRange'); vm.inputs['To Min'].default_value = .6
    nt.links.new(eb.outputs['Image'], vm.inputs['Value'])
    img = mix(1.0, img, vm.outputs['Result'], 'MULTIPLY')
    nt.links.new(img, go.inputs[0])

# ---------- the picture's coordinates for the game ----------
def screen(p, digits=4):
    q = world_to_camera_view(S, S.camera, Vector(p)); return [round(q.x, digits), round(1 - q.y, digits)]

def map_json(paths):
    bpy.context.view_layer.update()
    places = {k: screen(v) for k, v in PINS.items()}
    ps = []
    for fr, to, samp in paths:
        ps.append({'from': fr, 'to': to, 'pts': [screen((p.x, p.y, ground(p.x, p.y))) for p in samp]})
    # the length on screen of a 0.3 m footprint, across the picture, at five heights
    cam = S.camera; cp = cam.matrix_world.translation; fwd = cam.matrix_world.to_3x3() @ Vector((0, 0, -1))
    up = cam.matrix_world.to_3x3() @ Vector((0, 1, 0)); rt = cam.matrix_world.to_3x3() @ Vector((1, 0, 0))
    step = []
    for v in (.1, .3, .5, .7, .9):
        y = (.5 - v) * 36.0 * SIZE[1] / SIZE[0]
        d = (fwd * CAM_LENS + up * y).normalized()
        # march to the ground
        t = 0.0
        for _ in range(4000):
            t += .5; q = cp + d * t
            if q.z <= ground(q.x, q.y): break
        a, b_ = screen(q - rt * .15, 9), screen(q + rt * .15, 9)
        step.append([v, round(math.hypot(b_[0] - a[0], (b_[1] - a[1]) * SIZE[1] / SIZE[0]) * SIZE[0], 2)])
    return {'size': list(SIZE), 'places': places, 'paths': ps, 'step': step}

def probe(info):
    pl = info['places']; ks = list(pl)
    for k_ in ks:
        x, y = pl[k_]; ok = .14 <= x <= .86 and .16 <= y <= .84
        print('PLACE %-11s %.3f %.3f %s' % (k_, x, y, '' if ok else 'OUTSIDE'))
    for i in range(len(ks)):
        for j in range(i + 1, len(ks)):
            a, b_ = pl[ks[i]], pl[ks[j]]; d = math.hypot(a[0] - b_[0], (a[1] - b_[1]) * SIZE[1] / SIZE[0])
            if d < .08: print('CLOSE', ks[i], ks[j], round(d, 3))
    print('STEP', info['step'])

# ---------- build ----------
def build():
    global LANTERN
    LANTERN = lantern_kit()
    cam = build_camera()
    sky(); moon()
    terrain()
    great_hall(); trophy_wing(); clock_tower(); courtyard(); charms_tower(); defence_tower(); dungeons()
    gates_and_jetty(); watchtower(); observatory(); duelling_hall(); glasshouses(); broom_shed_and_field()
    oval = galehoop_pitch()
    paths, lamps = paths_and_lanterns()
    n = woods(paths, lamps)
    print('PINES', n, 'LANTERNS', len(lamps))
    return cam, paths

cam, paths = build()
pct = int(A.get('pct', 50)) if A.get('preview') else 100
post(pct)
if A.get('border'):
    S.render.use_border = S.render.use_crop_to_border = True
    S.render.border_min_x, S.render.border_max_x, S.render.border_min_y, S.render.border_max_y = [float(v) for v in A['border'].split(',')]
S.render.resolution_x, S.render.resolution_y = SIZE
info = map_json(paths)
probe(info)
if A.get('save'):
    with open(os.path.join(HERE, '..', 'media', 'map.json'), 'w') as f: json.dump(info, f, separators=(',', ':'))
    print('JSON written', len(info['paths']), 'paths')
finish('map', (1, 1), SIZE, preview_frame=1)
