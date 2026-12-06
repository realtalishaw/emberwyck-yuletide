"""The duelling hall of Emberwyck Academy at night in Yuletide, and the practice dummy you duel in it.

A still that the game lays its live pieces over (the wand, the spells, the shield), light passes it adds on top, and
cut-outs of the duelling dummy in three poses that the game stands at the opponent's spot. Built from nothing in code,
with the Great Hall's materials and kits (blender/hall.py, imported for its parts). blender/hall.py is the Great Hall's
own script, so everything here is called duelhall.

    duelhall           1920 x 1080 still, opaque: the hall as the player sees it from the near end of the piste. The
                       braziers' fires are out (the game draws live flames and adds their light); no dummy, only the
                       shadow it casts standing at rest
    duelhall-fire      light pass: only the braziers (the coals and the light they throw). Added over the still
                       ('screen'), flickering
    duelhall-glow      light pass: only a white light where the opponent's wand is held (what it lights on the piste
                       and round about). The game tints it to the spell being wound up and adds it ('screen')
    duelhall-idle      the dummy alone on a transparent ground, lit by the hall, cropped to itself: at rest, wand up
    duelhall-windup    ... its wand arm raised
    duelhall-stagger   ... knocked back on its spring, arms flung out

    blender -b --factory-startup -P blender/duelhall.py -- --piece still --save     (out/duelhall.blend, media/duelhall.json)
    blender -b --factory-startup -P blender/duelhall.py -- --piece fire --save      (out/duelhall-fire.blend)
    blender -b --factory-startup -P blender/duelhall.py -- --piece glow --save      (out/duelhall-glow.blend)
    blender -b --factory-startup -P blender/duelhall.py -- --piece idle --save      (out/duelhall-idle.blend; windup, stagger)
    (in the cloud: uvx --python 3.12 modal run blender/cloud.py::build --script duelhall.py --args "--piece still --save",
     then cloud.py::render --piece duelhall --frames 1; render the dummies with --pct 200 for crisp cut-outs)

The camera is the game's: the hall stage in js/world.js stands at (0, 1.6, 0.6) looking at (0, 1.6, -10) (three.js,
y up) with a 60 degree vertical field of view; here that is (0, -0.6, 1.6) looking down +y, z up. A three.js point
(x, y, z) is (x, -z, y) here. The dummy stands on the piste with its root at DUMMY; the game puts each cut-out on a
camera-facing plane through that root, so it lands exactly where it was rendered. --save writes where everything is on
screen to media/duelhall.json (the crops of the cut-outs, the hand that holds the wand in each pose, the braziers).

Everything is original: a tall vaulted hall of cold grey stone, a raised piste of dark walnut with brass edging and
runes, iron braziers, the four house banners (Emberhart's stag, Quillmoor's heron, Hearthwell's hare, Duskthorn's fox),
a scoring board with the houses' shields, racks of practice wands, suits of armour and old dummies in the arcades and
the aisle alcoves, a great stained-glass window at the far end with the moon behind it; for Yuletide, pine garlands
with warm lights along the gallery and two dressed trees by the far doors. No snow inside, no floating candles.
"""
import os, sys, math, random, json
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import hall as H
from hall import Kit, MAT, N, L, M, P, mixc, map_r, ramp, bare, emit, wood, metal, block, prism, arch_pts, arch_z, \
    lathe_geo, ball, TRS, put, point_light, rect_light, obj_coords, bump_from, stone, lin, torus_geo
from lib import *
import bpy
from mathutils import Vector, Matrix, Euler

A = H.A
PIECE = A.get('piece', 'still')
if PIECE.startswith('duelhall-'): PIECE = PIECE[len('duelhall-'):]
if PIECE == 'duelhall': PIECE = 'still'
POSE_NAMES = ('idle', 'windup', 'stagger')
DUMMY_PIECE = PIECE if PIECE in POSE_NAMES else None
PASS = PIECE if PIECE in ('fire', 'glow') else None
STILL = PIECE == 'still'
R = random.Random(1707)
S = bpy.context.scene
S.render.film_transparent = bool(DUMMY_PIECE)
S.render.use_motion_blur = False
c = S.cycles
c.samples = int(A.get('scene_samples', 256 if STILL else (128 if DUMMY_PIECE else 160)))
c.adaptive_threshold = .015 if STILL or DUMMY_PIECE else .03
c.max_bounces = 6; c.diffuse_bounces = 3; c.glossy_bounces = 3; c.transmission_bounces = 6
c.sample_clamp_indirect = 6.0
S.view_settings.exposure = float(A.get('exposure', 0.0))

# ---------- the plan (metres, z up; y runs from the player down the hall) ----------
CAM = dict(loc=(0, -.6, 1.6), target=(0, 10, 1.6), fov=60.0)
PX, PW = 5.0, .55          # the piers' centre line (each side) and their half size
PIERS = [2.0, 7.0, 12.0, 17.0, 22.0]
YF = 25.0                  # the far wall's inner face
YB = -4.0                  # the wall behind the player
AX = 9.0                   # the aisles' outer walls
WT = .45                   # half the thickness of the nave walls (centred on PX)
ARC_W, ARC_RA, ARC_SPRING = 1.95, 2.2, 3.8      # the arcade's pointed arches
GAL = 6.4                  # the gallery floor (and the aisles' ceiling)
GAL_TOP = 9.5              # the gallery's roof
CLR = 13.0                 # where the vault springs
VAULT_W, VAULT_RA = PX - WT, 5.5
PISTE = dict(w=1.0, y0=-3.0, y1=19.0, top=.18)
DUMMY = Vector((0, 4.5, PISTE['top']))           # the dummy's root: the middle of its iron base, on the piste
WIN = dict(w=3.6, ra=4.6, sill=5.5, spring=10.5)  # the great window
DOOR = dict(w=1.4, ra=1.9, spring=2.8)
BRAZIERS = [(-2.9, 3.6), (2.9, 3.6), (-3.5, 9.5), (3.5, 9.5), (-3.5, 14.5), (3.5, 14.5)]
BOWL_Z = 1.05              # the top of a brazier's bowl

# ---------- a registry of what glows, so a light pass can switch everything else off ----------
GLOW = []                  # (socket, group or None)
def glowing(sock, group=None):
    GLOW.append((sock, group)); return sock
def lamp(o, group):
    o['grp'] = group; return o

# ---------- materials ----------
def gstone(name, rot=(90, 0, 0), scale=1.0, width=.6, row=.36, c1=(.07, .079, .098), c2=(.088, .096, .116)):
    """Cold grey limestone, a little blue, in big cut blocks."""
    return stone(name, c1, c2, rot=rot, scale=scale, width=width, row=row, rough=.78)

def slate_flags():
    """The floor: big dark slate flags, worn smooth and polished so the fires shine in them."""
    m = mat('Hall flags', (.04, .042, .048), .22)
    b = N(m, 'ShaderNodeTexBrick'); b.offset = .5
    b.inputs['Color1'].default_value = (.045, .047, .054, 1); b.inputs['Color2'].default_value = (.03, .032, .037, 1)
    b.inputs['Mortar'].default_value = (.01, .01, .012, 1)
    b.inputs['Scale'].default_value = .5; b.inputs['Mortar Size'].default_value = .008
    b.inputs['Brick Width'].default_value = 1.0; b.inputs['Row Height'].default_value = 1.0
    tc = N(m, 'ShaderNodeTexCoord'); L(m, tc.outputs['Object'], b.inputs['Vector'])
    nz = N(m, 'ShaderNodeTexNoise', Scale=1.6, Detail=10.0); L(m, tc.outputs['Object'], nz.inputs['Vector'])
    L(m, mixc(m, map_r(m, nz.outputs['Fac'], .35, .7, 0, .55), b.outputs['Color'], (.022, .023, .027)), P(m).inputs['Base Color'])
    L(m, map_r(m, nz.outputs['Fac'], .3, .7, .14, .38), P(m).inputs['Roughness'])
    bump_from(m, M(m, 'ADD', b.outputs['Fac'], M(m, 'MULTIPLY', nz.outputs['Fac'], .15)), .25, .01)
    return m

def coal_mat():
    m = mat('Brazier coals', (.008, .007, .006), .85)
    tc = obj_coords(m)
    vo = N(m, 'ShaderNodeTexVoronoi'); vo.feature = 'DISTANCE_TO_EDGE'; vo.inputs['Scale'].default_value = 40.0; L(m, tc, vo.inputs['Vector'])
    nz = N(m, 'ShaderNodeTexNoise', Scale=18.0, Detail=4.0); L(m, tc, nz.inputs['Vector'])
    cracks = M(m, 'MAXIMUM', map_r(m, vo.outputs['Distance'], .0, .04, 1, 0), map_r(m, nz.outputs['Fac'], .5, .7, 0, .7))
    L(m, ramp(m, cracks, [(0, (0, 0, 0)), (.35, (.3, .02, .002)), (.75, (1, .2, .02)), (1, (1, .5, .12))]), P(m).inputs['Emission Color'])
    glowing(P(m).inputs['Emission Strength'], 'fire').default_value = 0.0
    m['glow'] = 3.0
    return m

def rune_mat():
    """Brass runes let into the piste, with a faint warm glow in their cuts."""
    m = mat('Rune brass', (.86, .6, .28), .3, 1.0)
    P(m).inputs['Emission Color'].default_value = (1, .55, .2, 1)
    glowing(P(m).inputs['Emission Strength'], 'warm').default_value = .6
    return m

def stained_glass():
    """The great window: cathedral glass in irregular leaded panes, mostly deep blues and violets with a little gold and
    ruby, lit from outside by the moon. Part of it is clear to light, so the moon throws coloured light into the hall."""
    m, out = bare('Stained glass')
    tc = N(m, 'ShaderNodeTexCoord')
    mp = N(m, 'ShaderNodeMapping'); mp.inputs['Scale'].default_value = (1.9, 1.9, 1.15)
    L(m, tc.outputs['Object'], mp.inputs['Vector'])
    vo = N(m, 'ShaderNodeTexVoronoi'); vo.inputs['Scale'].default_value = 1.0; L(m, mp.outputs['Vector'], vo.inputs['Vector'])
    ve = N(m, 'ShaderNodeTexVoronoi'); ve.feature = 'DISTANCE_TO_EDGE'; ve.inputs['Scale'].default_value = 1.0; L(m, mp.outputs['Vector'], ve.inputs['Vector'])
    sc = N(m, 'ShaderNodeSeparateColor'); L(m, vo.outputs['Color'], sc.inputs[0])
    pal = N(m, 'ShaderNodeValToRGB'); L(m, sc.outputs[0], pal.inputs['Fac'])
    pal.color_ramp.interpolation = 'CONSTANT'
    stops = [(0, (.012, .03, .3)), (.3, (.04, .11, .55)), (.5, (.16, .04, .4)), (.64, (.02, .2, .32)), (.76, (.25, .38, .7)),
             (.86, (.75, .42, .04)), (.93, (.55, .03, .04)), (.97, (.55, .62, .85))]
    els = pal.color_ramp.elements
    while len(els) < len(stops): els.new(0)
    for e, (pos, col) in zip(els, stops): e.position = pos; e.color = (*col, 1)
    # the moon outside: brighter up the middle and at the top
    sep = N(m, 'ShaderNodeSeparateXYZ'); L(m, tc.outputs['Object'], sep.inputs[0])
    lit = M(m, 'ADD', map_r(m, M(m, 'ABSOLUTE', sep.outputs['X']), 0, 3.6, 1.0, .55), map_r(m, sep.outputs['Z'], 0, 9.5, -.15, .25))
    nz = N(m, 'ShaderNodeTexNoise', Scale=1.5, Detail=3.0); L(m, tc.outputs['Object'], nz.inputs['Vector'])
    lit = M(m, 'MULTIPLY', lit, map_r(m, nz.outputs['Fac'], .3, .7, .75, 1.2))
    lead = map_r(m, ve.outputs['Distance'], .025, .05, 0, 1)                 # 0 on the leads, 1 in the panes
    col = mixc(m, lead, (0, 0, 0), pal.outputs['Color'])
    em = N(m, 'ShaderNodeEmission'); L(m, col, em.inputs['Color'])
    s = M(m, 'MULTIPLY', lit, 1.0); L(m, s, em.inputs['Strength'])
    glowing(s.node.inputs[1], 'moon').default_value = float(A.get('glass', 2.4))
    tr = N(m, 'ShaderNodeBsdfTransparent'); L(m, mixc(m, .45, col, (1, 1, 1)), tr.inputs['Color'])
    mx = N(m, 'ShaderNodeMixShader'); mx.inputs['Fac'].default_value = .5
    L(m, tr.outputs[0], mx.inputs[1]); L(m, em.outputs[0], mx.inputs[2])
    L(m, mx.outputs[0], out.inputs[0])
    return m

def frosted(name, glow=.5):
    """Small leaded windows of frosted glass, faintly moonlit; opaque to light (only the great window lets the moon in)."""
    m = mat(name, (.05, .06, .09), .6)
    tc = obj_coords(m)
    mp = N(m, 'ShaderNodeMapping'); mp.inputs['Rotation'].default_value = (0, 0, 0); mp.inputs['Scale'].default_value = (6, 6, 4)
    L(m, tc, mp.inputs['Vector'])
    sep = N(m, 'ShaderNodeSeparateXYZ'); L(m, mp.outputs['Vector'], sep.inputs[0])
    u = M(m, 'ADD', sep.outputs['X'], sep.outputs['Y'])
    a = M(m, 'FRACT', M(m, 'ADD', u, sep.outputs['Z'])); b = M(m, 'FRACT', M(m, 'SUBTRACT', u, sep.outputs['Z']))
    edge = lambda f: M(m, 'MINIMUM', f, M(m, 'SUBTRACT', 1.0, f))
    lead = map_r(m, M(m, 'MINIMUM', edge(a), edge(b)), .03, .07, 0, 1)
    L(m, mixc(m, lead, (0, 0, 0), (.45, .6, 1.0)), P(m).inputs['Emission Color'])
    glowing(P(m).inputs['Emission Strength'], 'moon').default_value = glow
    return m

def canvas_torso():
    """The dummy's padded body: stout canvas, the target stitched on its chest in rings of red leather."""
    m = mat('Dummy canvas', (.42, .34, .23), .85, sheen=.6, sheen_roughness=.5)
    tc = N(m, 'ShaderNodeTexCoord'); sep = N(m, 'ShaderNodeSeparateXYZ'); L(m, tc.outputs['Object'], sep.inputs[0])
    dz = M(m, 'SUBTRACT', sep.outputs['Z'], .3)
    r = M(m, 'SQRT', M(m, 'ADD', M(m, 'MULTIPLY', sep.outputs['X'], sep.outputs['X']), M(m, 'MULTIPLY', dz, dz)))
    front = map_r(m, sep.outputs['Y'], -.04, -.1, 0, 1)
    q = M(m, 'DIVIDE', r, .058)
    band = M(m, 'MODULO', M(m, 'FLOOR', q), 2.0)
    inside = M(m, 'LESS_THAN', r, .235)
    ring = M(m, 'MULTIPLY', M(m, 'MULTIPLY', M(m, 'SUBTRACT', 1.0, band), inside), front)
    fq = M(m, 'FRACT', q)
    near = M(m, 'LESS_THAN', M(m, 'MINIMUM', fq, M(m, 'SUBTRACT', 1.0, fq)), .09)
    ang = M(m, 'ARCTAN2', dz, sep.outputs['X'])
    dash = M(m, 'LESS_THAN', M(m, 'FRACT', M(m, 'MULTIPLY', ang, 7.0)), .55)
    stitch = M(m, 'MULTIPLY', M(m, 'MULTIPLY', near, dash), M(m, 'MULTIPLY', front, M(m, 'LESS_THAN', r, .26)))
    nz = N(m, 'ShaderNodeTexNoise', Scale=60.0, Detail=6.0); L(m, tc.outputs['Object'], nz.inputs['Vector'])
    canvas = mixc(m, map_r(m, nz.outputs['Fac'], .35, .7, 0, .5), (.42, .34, .23), (.3, .23, .15))
    sw = N(m, 'ShaderNodeTexNoise', Scale=4.0, Detail=4.0); L(m, tc.outputs['Object'], sw.inputs['Vector'])
    canvas = mixc(m, map_r(m, sw.outputs['Fac'], .5, .7, 0, .4), canvas, (.2, .15, .1))            # sweat and scuffs
    col = mixc(m, ring, canvas, (.3, .035, .025))
    col = mixc(m, stitch, col, (.75, .68, .5))
    L(m, col, P(m).inputs['Base Color'])
    L(m, map_r(m, ring, 0, 1, .85, .5), P(m).inputs['Roughness'])
    wv = N(m, 'ShaderNodeTexWave'); wv.inputs['Scale'].default_value = 220.0; L(m, tc.outputs['Object'], wv.inputs['Vector'])
    bump_from(m, M(m, 'ADD', M(m, 'MULTIPLY', wv.outputs['Fac'], .3), M(m, 'MULTIPLY', stitch, .6)), .3, .002)
    return m

def scarf_mat():
    """A knitted school scarf: deep crimson and cream stripes, soft."""
    m = mat('Scarf wool', (.25, .02, .03), .95, sheen=1.0, sheen_roughness=.6)
    tc = N(m, 'ShaderNodeTexCoord'); sep = N(m, 'ShaderNodeSeparateXYZ'); L(m, tc.outputs['Object'], sep.inputs[0])
    st = M(m, 'LESS_THAN', M(m, 'FRACT', M(m, 'MULTIPLY', sep.outputs['Z'], 11.0)), .3)
    L(m, mixc(m, st, (.24, .015, .025), (.62, .54, .4)), P(m).inputs['Base Color'])
    nz = N(m, 'ShaderNodeTexWave'); nz.inputs['Scale'].default_value = 160.0; L(m, tc.outputs['Object'], nz.inputs['Vector'])
    bump_from(m, nz.outputs['Fac'], .5, .003)
    return m

ROOM = dict(
    wall_x=gstone('Hall stone (x)'), wall_y=gstone('Hall stone (y)', rot=(90, 0, 90)),
    vault=gstone('Hall stone (vault)', rot=(0, 0, 0), c1=(.06, .066, .082), c2=(.072, .078, .094)),
    trim=gstone('Hall dressed stone', scale=.5, width=1.0, row=1.0, c1=(.095, .103, .122), c2=(.11, .118, .136)),
    floor=slate_flags(),
    piste=wood('Piste walnut', (.06, .033, .018), 'Y', .28, .55, 2.0),
    pistev=wood('Piste walnut (upright)', (.05, .028, .016), 'Z', .4, .3, 2.0),
    oak=wood('Hall oak', (.07, .04, .022), 'Z', .45, .2),
    oakx=wood('Hall oak (along)', (.07, .04, .022), 'X', .45, .2),
    dark=wood('Door oak', (.03, .018, .01), 'Z', .55, .1),
    coals=coal_mat(), runes=rune_mat(), glass=stained_glass(), frost=frosted('Frosted windows', .35),
    frost_dim=frosted('Gallery windows', .18),
    steel=metal('Armour steel', (.56, .58, .62), .22, .1, (.2, .2, .22)),
    slate=mat('Board slate', (.018, .02, .022), .6),
    shadow=mat('Shadowed recess', (.01, .01, .012), .9),
    beech=wood('Carved beech', (.32, .2, .1), 'Z', .45, .15, 2.5),
    doak=wood('Dummy oak', (.14, .08, .04), 'Z', .42, .25, 3.0),
    leather=mat('Dark leather', (.09, .035, .018), .55, sheen=.3),
    canvas=canvas_torso(), scarf=scarf_mat(),
    tally=mat('Chalk', (.55, .55, .52), .9),
)
for nm in ('bulb', 'bulb_gold'):
    glowing(MAT[nm].node_tree.nodes['Emission'].inputs['Strength'], 'warm')
glowing(MAT['candle_flame'].node_tree.nodes['Emission'].inputs['Strength'], 'warm')
glowing(P(MAT['star']).inputs['Emission Strength'], 'warm').default_value = 3.0
HOUSE_MATS = {}

# ---------- small geometry helpers ----------
def seg(k, p, q, r, m, n=12, r2=None):
    """A round rod from p to q."""
    p, q = Vector(p), Vector(q); d = q - p
    mtx = Matrix.Translation(p) @ Vector((0, 0, 1)).rotation_difference(d).to_matrix().to_4x4()
    k.lathe([(0, 0), (r, 0), (r2 if r2 is not None else r, d.length), (0, d.length)], m, n=n, mtx=mtx)

def flat_shapes(k, shapes, m, mtx, s=1.0):
    """Emblem silhouettes (hall.emblem's lists) as flat faces in the x-z plane, facing -y."""
    for sh in shapes:
        if sh[0] == 'poly':
            pts = [(x * s, 0, z * s) for x, z in sh[1]]
            k.add(pts, [tuple(range(len(pts)))[::-1]], m, mtx)
        elif sh[0] == 'stroke':
            w = sh[2] * s / 2
            for (x1, z1), (x2, z2) in zip(sh[1], sh[1][1:]):
                x1, z1, x2, z2 = x1 * s, z1 * s, x2 * s, z2 * s
                l = math.hypot(x2 - x1, z2 - z1) or 1e-6; nx, nz = -(z2 - z1) / l * w, (x2 - x1) / l * w
                k.add([(x1 - nx, 0, z1 - nz), (x2 - nx, 0, z2 - nz), (x2 + nx, 0, z2 + nz), (x1 + nx, 0, z1 + nz)], [(3, 2, 1, 0)], m, mtx)
                k.lathe([(0, 0), (w, 0)], m, n=10, mtx=mtx @ TRS((x2, 0, z2), (math.radians(90), 0, 0)))
        else:
            _, cx, cz, rx, rz, rot = sh
            pts = []
            for i in range(24):
                a = 2 * math.pi * i / 24; u, v = rx * s * math.cos(a), rz * s * math.sin(a)
                pts.append((cx * s + u * math.cos(rot) - v * math.sin(rot), 0, cz * s + u * math.sin(rot) + v * math.cos(rot)))
            k.add(pts, [tuple(range(24))[::-1]], m, mtx)

# ---------- the world: a dark night outside ----------
def world_dark():
    w = S.world; nt = w.node_tree
    bg = nt.nodes['Background']; bg.inputs[0].default_value = (.004, .006, .014, 1); bg.inputs[1].default_value = 1.0
    glowing(bg.inputs[1], 'moon')

# ---------- the shell ----------
def floor_and_piste():
    block('Floor', -AX - .6, AX + .6, YB - .5, YF + .6, -.1, 0, ROOM['floor'])
    p = PISTE; w = p['w']; top = p['top']
    k = Kit()
    k.box(-w, w, p['y0'], p['y1'], top - .05, top, ROOM['piste'])
    for i in range(1, 8):                                  # the joins between the boards
        x = -w + i * 2 * w / 8
        k.box(x - .003, x + .003, p['y0'], p['y1'], top - .001, top + .0004, ROOM['pistev'])
    k.build('Piste boards')
    # the kerb of dressed stone it sits on, and its end steps
    block('Piste kerb', -w - .14, w + .14, p['y0'], p['y1'] + .14, 0, top - .05, ROOM['trim'], .015)
    block('Piste step', -w - .14, w + .14, p['y1'] + .14, p['y1'] + .5, 0, top / 2, ROOM['trim'], .012)
    # brass: an edging strip down each side, a fine line down the middle, and a band across every two metres
    k = Kit()
    for sx in (-1, 1):
        k.box(sx * w - .02, sx * w + .02, p['y0'], p['y1'], top - .02, top + .004, MAT['brass'])
        k.box(sx * (w - .2) - .012, sx * (w - .2) + .012, p['y0'], p['y1'], top - .002, top + .002, MAT['brass'])
    k.box(-.008, .008, p['y0'], p['y1'], top - .002, top + .0015, MAT['brass'])
    y = p['y0'] + 1.0
    while y < p['y1']:
        k.box(-w, w, y - .01, y + .01, top - .002, top + .002, MAT['brass'])
        y += 2.0
    k.build('Piste brass')
    # runes between the edging and the fine line: angular strokes of brass, each one different
    k = Kit()
    y = p['y0'] + .5
    while y < p['y1'] - .3:
        for sx in (-1, 1):
            cx = sx * (w - .1)
            strokes = [((0, -.06), (0, .06))] if R.random() < .7 else [((-.03, -.06), (-.03, .06))]
            for _ in range(R.randint(2, 3)):
                a = (R.choice((-.04, 0, .04)), R.choice((-.06, -.02, .02, .06)))
                b = (R.choice((-.04, 0, .04)), R.choice((-.06, -.02, .02, .06)))
                if a != b: strokes.append((a, b))
            for (x1, y1), (x2, y2) in strokes:
                d = Vector((x2 - x1, y2 - y1, 0)); ln = d.length
                if ln < .01: continue
                mtx = TRS((cx + x1, y + y1, top + .0008), (0, 0, math.atan2(d.y, d.x)))
                k.box(0, ln, -.005, .005, -.001, .0005, ROOM['runes'], mtx)
        y += .5
    k.build('Piste runes')

def piers():
    """Clustered piers: a square core with a round shaft on each face, a moulded base, a capital where the arcade
    springs; the nave-side shaft runs on up to the vault."""
    for sgn in (-1, 1):
        for y in PIERS:
            x = sgn * PX
            k = Kit()
            k.box(x - PW, x + PW, y - PW, y + PW, 0, CLR, ROOM['trim'])
            for dx, dy in ((PW, 0), (-PW, 0), (0, PW), (0, -PW)):
                top = CLR if dx == -sgn * PW else ARC_SPRING
                k.lathe([(0, .5), (.17, .5), (.17, top), (0, top)], ROOM['trim'], loc=(x + dx, y + dy, 0), n=14)
                k.lathe([(0, ARC_SPRING - .3), (.2, ARC_SPRING - .3), (.27, ARC_SPRING - .05), (.27, ARC_SPRING + .05), (0, ARC_SPRING + .05)],
                        ROOM['trim'], loc=(x + dx, y + dy, 0), n=14)
            k.box(x - PW - .28, x + PW + .28, y - PW - .28, y + PW + .28, 0, .42, ROOM['trim'])
            k.box(x - PW - .2, x + PW + .2, y - PW - .2, y + PW + .2, .42, .56, ROOM['trim'])
            k.box(x - PW - .2, x + PW + .2, y - PW - .2, y + PW + .2, ARC_SPRING - .12, ARC_SPRING + .12, ROOM['trim'])
            k.lathe([(.22, CLR - .4), (.3, CLR - .1), (.3, CLR + .05), (0, CLR + .05)], ROOM['trim'], loc=(x - sgn * PW, y, 0), n=14)
            o = k.build(f'Pier {sgn} {y}')

def nave_walls():
    """The arcade between the piers, the gallery over it (a stone rail on corbels, and the triforium's openings), the
    clerestory with its tall frosted windows, and the vault."""
    for sgn in (-1, 1):
        x0, x1 = sorted((sgn * (PX - WT), sgn * (PX + WT)))
        ys = [YB] + PIERS + [YF]
        for i in range(len(ys) - 1):
            a = ys[i] + (PW if i else 0); b = ys[i + 1] - (PW if ys[i + 1] in PIERS else 0)
            if b - a < .1: continue
            mid = (a + b) / 2; hw = (b - a) / 2
            if ys[i] in PIERS and ys[i + 1] in PIERS:
                ar = [(mid + u, z) for u, z in arch_pts(hw, max(hw, ARC_RA), ARC_SPRING, 16)]
                prism(f'Arcade head {sgn} {i}', [(a, ARC_SPRING), (a, GAL), (b, GAL), (b, ARC_SPRING)] + ar[::-1][1:-1], x0, x1, ROOM['wall_y'], 'x')
                # the arch's moulded ring, nave side
                out = [(mid + u, z) for u, z in arch_pts(hw + .18, max(hw, ARC_RA) + .18, ARC_SPRING, 16)]
                inn = [(mid + u, z) for u, z in arch_pts(hw, max(hw, ARC_RA), ARC_SPRING, 16)]
                fx0, fx1 = sorted((sgn * (PX - WT - .08), sgn * (PX - WT)))
                prism(f'Arcade ring {sgn} {i}', out + inn[::-1], fx0, fx1, ROOM['trim'], 'x', .01)
            else:
                block(f'Arcade end {sgn} {i}', x0, x1, a, b, 0, GAL, ROOM['wall_y'])
            # the triforium: two dark openings a bay
            if ys[i] in PIERS and ys[i + 1] in PIERS:
                block(f'Triforium {sgn} {i}', x0, x1, a, b, GAL, GAL_TOP, ROOM['wall_y'])
                fx = sgn * (PX - WT - .005)
                for j in (-1, 1):
                    cx = mid + j * hw * .48; ow = hw * .36
                    gp = [(cx - ow, GAL + 1.1), (cx + ow, GAL + 1.1)] + [(cx + u, z) for u, z in arch_pts(ow, ow * 1.3, GAL + 2.3, 8)][::-1]
                    g = mesh_from(f'Triforium opening {sgn} {i} {j}', [(fx, u, z) for u, z in gp], [tuple(range(len(gp)))]); assign(g, ROOM['shadow'])
                # the clerestory: one tall lancet a bay
                cw, cs = .7, 11.4
                ar = [(mid + u, z) for u, z in arch_pts(cw, cw * 1.4, cs, 10)]
                block(f'Clerestory sill {sgn} {i}', x0, x1, a, b, GAL_TOP, 9.9, ROOM['wall_y'])
                block(f'Clerestory L {sgn} {i}', x0, x1, a, mid - cw, 9.9, CLR, ROOM['wall_y'])
                block(f'Clerestory R {sgn} {i}', x0, x1, mid + cw, b, 9.9, CLR, ROOM['wall_y'])
                prism(f'Clerestory head {sgn} {i}', [(mid - cw, cs), (mid - cw, CLR), (mid + cw, CLR), (mid + cw, cs)] + ar[::-1][1:-1], x0, x1, ROOM['wall_y'], 'x')
                gp = [(mid - cw, 9.9), (mid + cw, 9.9)] + ar[::-1]
                g = mesh_from(f'Clerestory glass {sgn} {i}', [(sgn * PX, u, z) for u, z in gp], [tuple(range(len(gp)))]); assign(g, ROOM['frost'])
            else:
                block(f'Upper wall end {sgn} {i}', x0, x1, a, b, GAL, CLR, ROOM['wall_y'])
        # the gallery rail: a stone parapet on corbels, the length of the hall, with a coping
        rx0, rx1 = sorted((sgn * (PX - WT - .32), sgn * (PX - WT)))
        block(f'Gallery rail {sgn}', rx0, rx1, YB, YF, GAL, GAL + .95, ROOM['trim'], .015)
        cx0, cx1 = sorted((sgn * (PX - WT - .42), sgn * (PX - WT + .02)))
        block(f'Gallery coping {sgn}', cx0, cx1, YB, YF, GAL + .95, GAL + 1.08, ROOM['trim'], .015)
        block(f'Gallery string {sgn}', cx0, cx1, YB, YF, GAL - .22, GAL, ROOM['trim'], .015)
        for y in [p + .0 for p in PIERS] + [(PIERS[i] + PIERS[i + 1]) / 2 for i in range(len(PIERS) - 1)]:
            prism(f'Corbel {sgn} {y}', [(sgn * (PX - WT), GAL - .9), (sgn * (PX - WT), GAL - .22), (sgn * (PX - WT - .38), GAL - .22)] if sgn > 0 else
                  [(sgn * (PX - WT), GAL - .9), (sgn * (PX - WT - .38), GAL - .22), (sgn * (PX - WT), GAL - .22)], y - .16, y + .16, ROOM['trim'], 'y')
        # a band of quatrefoil-ish panels sunk into the rail (dark recesses)
        for i in range(len(PIERS) - 1):
            for j in range(4):
                yc = PIERS[i] + .9 + j * .95
                k = Kit(); k.lathe([(0, 0), (.22, 0)], ROOM['shadow'], n=4, mtx=TRS((sgn * (PX - WT - .325), yc, GAL + .48), (0, math.radians(90), math.pi / 4)))
                k.build(f'Rail panel {sgn} {i} {j}')

def aisles():
    """The side aisles behind the arcade: a timbered ceiling under the gallery, the outer walls with alcoves and little
    frosted windows, and the gallery's own floor and roof above."""
    for sgn in (-1, 1):
        x0, x1 = sorted((sgn * (PX + WT), sgn * AX))
        block(f'Aisle ceiling {sgn}', x0, x1, YB, YF, GAL, GAL + .2, ROOM['oakx'])
        for y in PIERS + [(PIERS[i] + PIERS[i + 1]) / 2 for i in range(len(PIERS) - 1)]:
            block(f'Aisle beam {sgn} {y}', x0, x1, y - .12, y + .12, GAL - .3, GAL, ROOM['oakx'], .01)
        block(f'Gallery roof {sgn}', x0, x1 + (.6 if sgn > 0 else -.6) * 0, YB, YF, GAL_TOP, GAL_TOP + .3, ROOM['vault'])
        ox0, ox1 = sorted((sgn * AX, sgn * (AX + .6)))
        block(f'Aisle wall {sgn}', ox0, ox1, YB, YF, 0, GAL_TOP + .3, ROOM['wall_y'])
        block(f'Aisle plinth {sgn}', *sorted((sgn * (AX - .15), sgn * AX)), YB, YF, 0, .4, ROOM['trim'], .01)
        for i in range(len(PIERS) - 1):
            yc = (PIERS[i] + PIERS[i + 1]) / 2
            # an alcove: a deep pointed niche framed in dressed stone, dark inside
            fx = sgn * (AX - .02)
            ar = arch_pts(.75, 1.0, 2.6, 10)
            ring_o = arch_pts(.95, 1.2, 2.6, 10)
            prism(f'Alcove frame {sgn} {i}', [(yc - .95, 0), (yc - .75, 0)] + [(yc + u, z) for u, z in ar] + [(yc + .75, 0), (yc + .95, 0)] +
                  [(yc + u, z) for u, z in ring_o][::-1], *sorted((fx, fx - sgn * .18)), ROOM['trim'], 'x', .01)
            gp = [(yc - .75, 0), (yc + .75, 0)] + [(yc + u, z) for u, z in ar][::-1]
            g = mesh_from(f'Alcove back {sgn} {i}', [(sgn * (AX - .01), u, z) for u, z in gp], [tuple(range(len(gp)))]); assign(g, ROOM['shadow'])
            # a little frosted window over it
            wa = arch_pts(.32, .45, 5.4, 8)
            gp = [(yc - .32, 4.2), (yc + .32, 4.2)] + [(yc + u, z) for u, z in wa][::-1]
            g = mesh_from(f'Aisle window {sgn} {i}', [(sgn * (AX - .01), u, z) for u, z in gp], [tuple(range(len(gp)))]); assign(g, ROOM['frost'])
            prism(f'Aisle window frame {sgn} {i}', [(yc - .45, 4.1), (yc + .45, 4.1), (yc + .45, 4.2), (yc - .45, 4.2)], *sorted((fx, fx - sgn * .15)), ROOM['trim'], 'x')

def vault():
    """A pointed barrel vault of stone with a rib over every pier and a ridge rib, the gallery's dark roof behind."""
    w, ra = VAULT_W, VAULT_RA
    inner = arch_pts(w, ra, CLR, 20); outer = arch_pts(w + .4, ra + .4, CLR, 20)
    prism('Vault', [(-w - .4, CLR - .01)] + outer + [(w + .4, CLR - .01)] + inner[::-1], YB, YF + .5, ROOM['vault'], 'y')
    for y in PIERS:
        rib_o = inner; rib_i = arch_pts(w - .25, ra - .25, CLR, 20)
        prism(f'Vault rib {y}', rib_o + rib_i[::-1], y - .18, y + .18, ROOM['trim'], 'y', .01)
    apex = arch_z(0, w, ra, CLR)
    block('Ridge rib', -.15, .15, YB, YF, apex - .22, apex + .01, ROOM['trim'], .01)
    for sgn in (-1, 1):
        block(f'Vault springer {sgn}', *sorted((sgn * (w - .3), sgn * w)), YB, YF, CLR - .25, CLR + .05, ROOM['trim'], .01)

def far_end():
    """The far wall: the great window high up, double doors of dark oak below, a moulded surround round each."""
    w, ra, sill, spring = WIN['w'], WIN['ra'], WIN['sill'], WIN['spring']
    X = AX + .6; top = arch_z(0, VAULT_W, VAULT_RA, CLR) + 1.0
    y0, y1 = YF, YF + .8
    d = DOOR
    dar = arch_pts(d['w'], d['ra'], d['spring'], 14)
    door_top = arch_z(0, d['w'], d['ra'], d['spring'])
    prism('Far wall L', [(-X, 0), (-d['w'], 0), (-d['w'], sill), (-w, sill), (-w, top), (-X, top)], y0, y1, ROOM['wall_x'])
    prism('Far wall R', [(d['w'], 0), (X, 0), (X, top), (w, top), (w, sill), (d['w'], sill)], y0, y1, ROOM['wall_x'])
    prism('Over the doors', [(-d['w'], d['spring']), (-d['w'], sill), (d['w'], sill), (d['w'], d['spring'])] + dar[::-1][1:-1], y0, y1, ROOM['wall_x'])
    war = arch_pts(w, ra, spring, 24)
    prism('Window head', [(-w, spring), (-w, top), (w, top), (w, spring)] + war[::-1][1:-1], y0, y1, ROOM['wall_x'])
    # surrounds
    for name, (ww, rr, sp, z0) in (('window', (w, ra, spring, sill)), ('doors', (d['w'], d['ra'], d['spring'], 0))):
        outer = arch_pts(ww + .35, rr + .35, sp, 20); inner = arch_pts(ww, rr, sp, 20)
        ring = [(-ww - .35, z0)] + outer + [(ww + .35, z0), (ww, z0)] + inner[::-1] + [(-ww, z0)]
        prism(f'{name} surround', ring, y0 - .12, y0 + .02, ROOM['trim'], 'y', .02)
    block('Window sill ledge', -w - .4, w + .4, y0 - .3, y0 + .1, sill - .18, sill, ROOM['trim'], .015)
    # the glass, set back in the wall, and its stone tracery: three lights, a transom, a ring of eight in the head
    gp = [(-w, 0), (w, 0)] + [(u, z - sill) for u, z in war][::-1]
    g = mesh_from('Great window', [(u, 0, z) for u, z in gp], [tuple(range(len(gp)))]); g.location = (0, y0 + .5, sill); assign(g, ROOM['glass'])
    yy = (y0 + .35, y0 + .62)
    for x in (-1.2, 1.2):
        block(f'Mullion {x}', x - .1, x + .1, *yy, sill, arch_z(x, w, ra, spring) if abs(x) > 2 else spring + .4, ROOM['trim'], .015)
    block('Transom', -w, w, *yy, 8.0, 8.16, ROOM['trim'], .015)
    rc = Vector((0, 0, spring + 1.9)); rr = 1.45
    k = Kit()
    k.add(*torus_geo(rr, .1, 40, 8), ROOM['trim'], Matrix.Translation((0, yy[0] + .12, rc.z)) @ Matrix.Rotation(math.radians(90), 4, 'X'))
    k.add(*torus_geo(.42, .08, 24, 8), ROOM['trim'], Matrix.Translation((0, yy[0] + .12, rc.z)) @ Matrix.Rotation(math.radians(90), 4, 'X'))
    for i in range(8):
        a = i * math.pi / 4
        p0 = Vector((math.cos(a) * .42, 0, math.sin(a) * .42)); p1 = Vector((math.cos(a) * rr, 0, math.sin(a) * rr))
        seg(k, Vector((0, yy[0] + .12, rc.z)) + p0, Vector((0, yy[0] + .12, rc.z)) + p1, .07, ROOM['trim'], 8)
    for x in (-1.2, 1.2):                                   # the mullions run up to meet the ring
        zt = rc.z - math.sqrt(max(0, rr * rr - x * x))
        block(f'Mullion head {x}', x - .1, x + .1, *yy, spring + .4, zt + .05, ROOM['trim'], .015)
    k.build('Window tracery')
    # iron bars across the lights
    k = Kit()
    for z in [sill + .7 * i for i in range(1, 7)]:
        if abs(z - 8.08) < .3: continue
        k.box(-w, w, y0 + .44, y0 + .47, z - .012, z + .012, MAT['iron'])
    k.build('Window bars')
    # the doors: two leaves of dark oak, planked, iron strap hinges and ring handles, in a deep reveal
    for sg in (-1, 1):
        if sg > 0: pts = [(0, 0), (d['w'], 0)] + [p for p in dar if p[0] >= -1e-6][::-1] + [(0, door_top)]
        else: pts = [(0, 0), (-d['w'], 0)] + [p for p in dar if p[0] <= 1e-6]
        o = prism(f'Door {sg}', pts, y0 + .3, y0 + .42, ROOM['dark'], 'y', .006)
        k = Kit()
        for z in (.6, 1.6, 2.6):
            k.box(*sorted((sg * .08, sg * (d['w'] - .1))), y0 + .28, y0 + .3, z - .05, z + .05, MAT['iron'])
        k.add(*torus_geo(.09, .015, 16, 6), MAT['iron'], Matrix.Translation((sg * .28, y0 + .26, 1.25)) @ Matrix.Rotation(math.radians(90), 4, 'X'))
        k.build(f'Door iron {sg}')
    block('Door reveal', -d['w'], d['w'], y0, y0 + .3, -0.01, .005, ROOM['trim'])
    for sg in (-1, 1):
        block(f'Door jamb {sg}', *sorted((sg * d['w'], sg * (d['w'] + .02))), y0, y0 + .42, 0, d['spring'], ROOM['trim'])
    # a wreath on the doors, high in the arch
    wk = H.wreath_kit(.42); src = wk.build('Door wreath mesh', False)
    put(src, 'Door wreath', (0, y0 + .2, 3.65))
    lamp(point_light('Wreath glow', (0, y0 - .3, 3.7), 4, (1, .6, .3), .2), 'warm')

def lights():
    # the moon, high behind the great window; only the window lets it in (it is the only clear-to-light glass)
    sun = bpy.data.lights.new('Moon', 'SUN'); sun.energy = float(A.get('moon', 30.0)); sun.color = (.6, .72, 1.0); sun.angle = math.radians(1.5)
    o = bpy.data.objects.new('Moon', sun); link(o)
    o.rotation_euler = Vector((0, -1.0, -2.0)).to_track_quat('-Z', 'Y').to_euler()
    lamp(o, 'moon')
    # the moon's light on the window's glass, from outside (so the glass glows evenly), and cold light from the
    # clerestory down into the nave
    lamp(rect_light('Cold vault fill', (0, 12, CLR - .4), (0, 0, 0), 7.0, 24.0, float(A.get('cold', 750)), (.5, .62, 1.0)), 'moon')
    lamp(rect_light('Far window spill', (0, YF - .4, 9.0), (-70, 0, 0), 6.0, 7.0, 260, (.45, .58, 1.0)), 'moon')
    for sgn in (-1, 1):
        lamp(rect_light(f'Aisle cold {sgn}', (sgn * (AX - .4), 12, 5.0), (0, sgn * 70, 0), 2.0, 22.0, 160, (.5, .62, 1.0)), 'moon')
    # a low warm wash from behind the player, so the near piste is not black
    lamp(rect_light('Near warm', (0, -2.5, 3.6), (64, 0, 0), 5.0, 2.0, float(A.get('near', 60)), (1, .6, .34)), 'warm')

def haze(density):
    o = block('Hall air', -PX + WT + .05, PX - WT - .05, 5.0, YF - .1, .02, CLR - .2, mat('Air', (1, 1, 1), 1))
    m, out = bare('Hall air')
    pv = N(m, 'ShaderNodeVolumePrincipled'); pv.inputs['Density'].default_value = density
    pv.inputs['Anisotropy'].default_value = .6; pv.inputs['Color'].default_value = (.78, .86, 1, 1)
    L(m, pv.outputs[0], out.inputs['Volume'])
    assign(o, m); o.visible_shadow = False
    return o

# ---------- dressing ----------
FIRES = []                 # where the game stands each brazier's flame: (bowl centre, its radius)
def brazier(i, x, y):
    """A tall iron brazier: three scrolled legs, a ring, a wide shallow bowl heaped with coals."""
    k = Kit(); iron = MAT['iron']
    for j in range(3):
        a = j * 2 * math.pi / 3 + .4
        foot = Vector((math.cos(a) * .42, math.sin(a) * .42, 0)); knee = Vector((math.cos(a) * .2, math.sin(a) * .2, .55))
        top = Vector((math.cos(a) * .3, math.sin(a) * .3, BOWL_Z - .2))
        seg(k, foot, knee, .025, iron, 8); seg(k, knee, top, .022, iron, 8)
        k.add(*torus_geo(.05, .012, 12, 6), iron, TRS(foot + Vector((0, 0, .05)), (math.radians(90), 0, a)))
        k.lathe(ball(.04, 4), iron, loc=tuple(foot), n=8)
    k.add(*torus_geo(.21, .018, 24, 6), iron, Matrix.Translation((0, 0, .55)))
    k.lathe([(0, BOWL_Z - .26), (.12, BOWL_Z - .26), (.36, BOWL_Z - .1), (.46, BOWL_Z - .02), (.5, BOWL_Z), (.48, BOWL_Z + .015), (.44, BOWL_Z - .01), (.34, BOWL_Z - .09), (.1, BOWL_Z - .2), (0, BOWL_Z - .2)], iron, n=36)
    for j in range(12):
        a = j * math.pi / 6
        k.lathe(ball(.018, 3), MAT['brass'], loc=(math.cos(a) * .49, math.sin(a) * .49, BOWL_Z - .005), n=6)
    o = k.build(f'Brazier {i}'); o.location = (x, y, 0)
    ck = Kit()
    for j in range(46):
        a = R.uniform(0, 2 * math.pi); r = math.sqrt(R.uniform(0, 1)) * .4; s = R.uniform(.04, .07)
        ck.lathe(ball(s, 4), ROOM['coals'], n=6, mtx=TRS((math.cos(a) * r, math.sin(a) * r, BOWL_Z - .12 + (.4 - r) * .25 + R.uniform(0, .03)), (R.uniform(0, 3), R.uniform(0, 3), 0), (1, R.uniform(.7, 1.1), R.uniform(.5, .8))))
    co = ck.build(f'Brazier coals {i}'); co.location = (x, y, 0)
    # the fire's light: one high (as the flames throw it), one low in the bowl
    lamp(point_light(f'Brazier fire {i}', (x, y, BOWL_Z + .55), float(A.get('fire', 210)), (1, .46, .16), .3), 'fire')
    lamp(point_light(f'Brazier coals light {i}', (x, y, BOWL_Z + .12), 35, (1, .38, .1), .3), 'fire')
    FIRES.append((Vector((x, y, BOWL_Z + .02)), .4))

def banner(name, main, dark, kind, x, y, top, pole_from):
    """A house banner as hall.py makes them (gold on the house colour, a forked tail), hung from an iron pole that
    stands out from the pier."""
    BW, BH = H.BW, H.BH
    img = H.banner_image(f'{name} banner pattern', kind)
    m = mat(f'{name} banner', tuple(v * .55 for v in lin(main)), .62, sheen=.8, sheen_roughness=.35)
    tx = N(m, 'ShaderNodeTexImage'); tx.image = img; tx.interpolation = 'Cubic'
    uv = N(m, 'ShaderNodeUVMap'); L(m, uv.outputs[0], tx.inputs['Vector'])
    sp = N(m, 'ShaderNodeSeparateColor'); L(m, tx.outputs['Color'], sp.inputs[0])
    nz = N(m, 'ShaderNodeTexNoise', Scale=90.0, Detail=6.0); L(m, obj_coords(m), nz.inputs['Vector'])
    field = mixc(m, map_r(m, nz.outputs['Fac'], .3, .7, 0, .25), tuple(v * .55 for v in lin(main)), tuple(v * .4 for v in lin(main)))
    L(m, mixc(m, sp.outputs['Green'], field, lin(dark)), P(m).inputs['Base Color'])
    gb = N(m, 'ShaderNodeBsdfPrincipled'); gb.inputs['Base Color'].default_value = (1.0, .72, .33, 1)
    gb.inputs['Metallic'].default_value = 1.0; gb.inputs['Roughness'].default_value = .32
    mx = N(m, 'ShaderNodeMixShader'); out = m.node_tree.nodes['Material Output']
    L(m, sp.outputs['Red'], mx.inputs['Fac']); L(m, P(m).outputs[0], mx.inputs[1]); L(m, gb.outputs[0], mx.inputs[2])
    L(m, mx.outputs[0], out.inputs['Surface'])
    bump_from(m, nz.outputs['Fac'], .15, .005)
    nx, ny = 28, 48; verts, faces, uvs = [], [], []
    ph = R.uniform(0, 6.3)
    for j in range(ny + 1):
        for i in range(nx + 1):
            u = i / nx; zb = H.TAIL * (1 - abs(2 * u - 1))
            z = zb + (BH - zb) * j / ny
            amp = .05 * (.3 + .7 * (1 - z / BH))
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
    o.location = (x, y, top - BH)
    HOUSE_MATS[name] = (main, dark)
    # the pole from the pier, a gilt rod across, finials, cords and tassels
    k = Kit()
    seg(k, (pole_from, y + .02, top + .12), (x - (BW / 2 + .25) * (1 if pole_from > x else -1), y + .02, top + .12), .025, MAT['iron'], 8)
    k.lathe([(0, -BW / 2 - .1), (.028, -BW / 2 - .1), (.028, BW / 2 + .1), (0, BW / 2 + .1)], MAT['gilt'], mtx=TRS((x, y, top + .03), (0, math.pi / 2, 0)), n=10)
    for s in (-1, 1):
        k.lathe(ball(.05, 4), MAT['gilt'], loc=(x + s * (BW / 2 + .13), y, top + .03), n=10)
        seg(k, (x + s * BW * .35, y, top + .03), (x + s * BW * .05, y + .01, top + .12), .006, MAT['gilt'], 4)
        k.lathe([(0, .18), (.02, .16), (.032, .05), (.036, 0), (0, -.01)], MAT['gilt'], loc=(x + s * BW / 2, y + .02, top - BH - .18), n=10)
    k.add(*torus_geo(.05, .015, 12, 6), MAT['iron'], TRS((pole_from, y + .02, top + .12), (0, math.radians(90), 0)))
    k.build(f'{name} rod')
    return o

def scoring_board(x, y):
    """The scoring board on the pier: a slate in a carved oak frame with a pointed crest, the four houses' shields
    along the top, each with its emblem in gold, and chalked tallies under them."""
    W, H_, z0 = 2.1, 2.5, 1.7
    k = Kit()
    k.box(x - W / 2, x + W / 2, y - .06, y, z0, z0 + H_, ROOM['slate'])
    f = .1
    for (a, b, c_, d_) in ((x - W / 2 - f, x + W / 2 + f, z0 - f, z0), (x - W / 2 - f, x + W / 2 + f, z0 + H_, z0 + H_ + f),
                           (x - W / 2 - f, x - W / 2, z0, z0 + H_), (x + W / 2, x + W / 2 + f, z0, z0 + H_)):
        k.box(a, b, y - .12, y, c_, d_, ROOM['oak'])
    k.box(x - W / 2 - f - .05, x + W / 2 + f + .05, y - .2, y, z0 - f - .08, z0 - f, ROOM['oak'])   # the chalk ledge
    crest = [(x - W / 2 - f, z0 + H_ + f), (x + W / 2 + f, z0 + H_ + f), (x + .3, z0 + H_ + .55), (x, z0 + H_ + .7), (x - .3, z0 + H_ + .55)]
    k.add([(u, y - .1, z) for u, z in crest], [tuple(range(5))[::-1]], ROOM['oak'])
    k.add([(u, y, z) for u, z in crest], [tuple(range(5))], ROOM['oak'])
    for i in range(5):
        (u0, z0_), (u1, z1_) = crest[i], crest[(i + 1) % 5]
        k.add([(u0, y - .1, z0_), (u1, y - .1, z1_), (u1, y, z1_), (u0, y, z0_)], [(0, 1, 2, 3)], ROOM['oak'])
    k.lathe(ball(.09, 5), MAT['brass'], loc=(x, y - .1, z0 + H_ + .48), n=12)
    # brass rule under the shields
    k.box(x - W / 2 + .08, x + W / 2 - .08, y - .07, y - .06, z0 + H_ - .78, z0 + H_ - .76, MAT['brass'])
    k.build('Scoring board')
    # the shields and tallies
    houses = [('Emberhart', 'stag'), ('Quillmoor', 'heron'), ('Hearthwell', 'hare'), ('Duskthorn', 'fox')]
    tallies = [7, 5, 6, 4]
    for i, (hn, kind) in enumerate(houses):
        main, dark = [(h[1], h[2]) for h in H.HOUSES if h[0] == hn][0]
        cx = x - W / 2 + W * (i + .5) / 4; cz = z0 + H_ - .38
        hm = mat(f'{hn} shield', lin(main), .45, coat=.4)
        sh = [(-.2, .2), (.2, .2), (.2, .02), (.17, -.1), (.1, -.2), (0, -.26), (-.1, -.2), (-.17, -.1), (-.2, .02)]
        k = Kit()
        k.add([(cx + u * 1.12, y - .075, cz + z * 1.12) for u, z in sh], [tuple(range(len(sh)))[::-1]], MAT['gilt'])
        k.add([(cx + u, y - .085, cz + z) for u, z in sh], [tuple(range(len(sh)))[::-1]], hm)
        flat_shapes(k, H.emblem(kind), MAT['gold'], Matrix.Translation((cx, y - .09, cz - .02)), .32)
        # chalk tallies: strokes in fives with a slash
        for t in range(tallies[i]):
            g5, j = divmod(t, 5)
            tx = cx - .16 + g5 * .2 + j * .035; tz = z0 + H_ - 1.05 - g5 * 0
            if j < 4: k.box(tx - .006, tx + .006, y - .065, y - .06, tz - .14, tz + .14, ROOM['tally'])
            else: k.box(-.006, .006, 0, .001, -.17, .17, ROOM['tally'], TRS((cx - .16 + g5 * .2 + .05, y - .066, tz), (0, math.radians(-55), 0)))
        k.build(f'{hn} shield')
    lamp(point_light('Board glow', (x + .2, y - 1.4, z0 + H_ + .6), 18, (1, .62, .32), .3), 'warm')

def wand_rack(name, x, y, rot=0.0, n=10):
    """A standing rack of practice wands: an oak frame, a rail with holes at the top, a trough at the foot, the wands
    leaning in it, each with a brass band, one or two lying across the top."""
    k = Kit(); W = .55
    for s in (-1, 1):
        k.box(s * W - .03, s * W + .03, -.03, .03, 0, 1.15, ROOM['oak'])
        k.box(s * W - .05, s * W + .05, -.16, .16, 0, .05, ROOM['oak'])
    k.box(-W, W, -.06, .06, .08, .2, ROOM['oak'])
    k.box(-W, W, -.05, .05, .95, 1.0, ROOM['oak'])
    k.lathe(ball(.04, 4), MAT['brass'], loc=(-W, 0, 1.18), n=8); k.lathe(ball(.04, 4), MAT['brass'], loc=(W, 0, 1.18), n=8)
    woods = [mat(f'Wand wood {i}', col, .45, coat=.3) for i, col in enumerate([(.2, .12, .06), (.06, .035, .02), (.32, .24, .15), (.12, .05, .03)])]
    for i in range(n):
        xx = -W + .07 + i * (2 * W - .14) / (n - 1)
        lean = R.uniform(-.06, .06)
        p0 = Vector((xx + R.uniform(-.01, .01), 0, .12)); p1 = Vector((xx + lean * 4, -.02, .12 + R.uniform(.88, .98)))
        wm = woods[i % 4]
        seg(k, p0, p1, .011, wm, 6, .006)
        d = (p1 - p0).normalized()
        seg(k, p0 + d * .2, p0 + d * .23, .014, MAT['brass'], 6)
    o = k.build(name); o.location = (x, y, 0); o.rotation_euler = (0, 0, rot)

def armour(name, x, y, rot=0.0):
    """A suit of plate on a stone plinth, a halberd in its hand."""
    st = ROOM['steel']
    k = Kit()
    k.box(-.35, .35, -.3, .3, 0, .4, ROOM['trim'])
    z = .4
    for s in (-1, 1):
        k.lathe([(0, 0), (.09, 0), (.1, .1), (.06, .14), (0, .14)], st, loc=(s * .12, -.03, z), n=12, mtx=Matrix.Diagonal((1, 1.5, 1, 1)))
        k.lathe([(.055, .14), (.07, .4), (.06, .48), (.075, .55), (.08, .85), (.07, .92), (0, .92)], st, loc=(s * .12, 0, z), n=14)
    k.lathe([(0, .9), (.2, .9), (.22, 1.0), (.18, 1.1), (.2, 1.32), (.21, 1.45), (.14, 1.52), (0, 1.53)], st, loc=(0, 0, z), n=20, mtx=Matrix.Diagonal((1, .72, 1, 1)))
    for s in (-1, 1):
        k.lathe(ball(.12, 6)[3:] + [(0, .0)], st, loc=(s * .24, 0, z + 1.45), n=14)
        k.lathe([(0, 1.45), (.065, 1.4), (.06, 1.2), (.055, 1.15), (.05, .92), (0, .9)], st, loc=(s * .27, 0, z), n=12)
        k.lathe(ball(.05, 4), st, loc=(s * .27, -.02, z + .86), n=10)
    k.lathe([(0, 1.53), (.05, 1.53), (.05, 1.6), (.12, 1.62), (.13, 1.75), (.11, 1.85), (.05, 1.9), (0, 1.91)], st, loc=(0, 0, z), n=18)
    k.box(-.09, .09, -.135, -.115, z + 1.73, z + 1.745, ROOM['shadow'])
    k.lathe([(0, 1.9), (.012, 1.9), (.012, 2.05), (0, 2.08)], MAT['brass'], loc=(0, 0, z), n=6)
    seg(k, (.27, -.05, z - .3 + .4), (.27, -.05, z + 2.3), .016, ROOM['oak'], 6)
    k.add([(.27, -.05, z + 2.2), (.47, -.05, z + 2.05), (.47, -.05, z + 1.85), (.27, -.05, z + 1.95)], [(0, 1, 2, 3)], st)
    k.add([(.27, -.05, z + 2.3), (.3, -.05, z + 2.5), (.24, -.05, z + 2.3)], [(0, 1, 2)], st)
    o = k.build(name); o.location = (x, y, 0); o.rotation_euler = (0, 0, rot)

def presents(x, y, n=4, s=.34):
    wraps = [((.35, .02, .03), MAT['gold']), ((.02, .12, .06), MAT['gilt']), ((.05, .08, .3), MAT['gold']), ((.5, .44, .32), MAT['velvet'])]
    for i in range(n):
        col, rib = wraps[i % len(wraps)]
        w_, h_, d_ = s * R.uniform(.7, 1.2), s * R.uniform(.5, .9), s * R.uniform(.7, 1.1)
        k = Kit(); m_ = mat(f'Wrapping {x} {i}', col, .5)
        k.box(-w_ / 2, w_ / 2, -d_ / 2, d_ / 2, 0, h_, m_)
        k.box(-w_ / 2 - .003, w_ / 2 + .003, -.025, .025, -.003, h_ + .003, rib)
        k.box(-.025, .025, -d_ / 2 - .003, d_ / 2 + .003, -.003, h_ + .003, rib)
        o = k.build(f'Present {x} {i}'); o.location = (x + (i - n / 2) * s * .8 + R.uniform(-.05, .05), y + R.uniform(-.25, .25), 0); o.rotation_euler = (0, 0, R.uniform(-.5, .5))

def dressing():
    for i, (x, y) in enumerate(BRAZIERS): brazier(i, x, y)
    # the banners: Emberhart and Quillmoor on the near piers, Hearthwell and Duskthorn on the far ones
    for (hn, main, dark, kind, _, _), (x, y, top) in zip(H.HOUSES, ((-3.85, 7 - .72, 5.75), (3.85, 7 - .72, 5.75), (-3.85, 17 - .72, 5.75), (3.85, 17 - .72, 5.75))):
        banner(hn, main, dark, kind, x, y, top, math.copysign(PX - PW, x))
    scoring_board(-4.15, 11.15)
    wand_rack('Wand rack L', -3.25, 5.6, .0)
    wand_rack('Wand rack R', 3.25, 5.6, .0)
    wand_rack('Wand rack far', 4.1, 10.9, .0, 8)
    for sgn in (-1, 1):
        armour(f'Armour {sgn} 14.5', sgn * PX, 14.5, math.radians(-90 * sgn))
        armour(f'Armour {sgn} 19.5', sgn * PX, 19.5, math.radians(-90 * sgn))
    # old dummies in the aisle alcoves, worn and scarfless
    for sgn in (-1, 1):
        for yc in (9.5,):
            build_dummy(f'Old dummy {sgn} {yc}', POSES['rest'], TRS((sgn * (AX - .55), yc, 0), (0, 0, math.radians(-90 * sgn))), scarf=False, for_game=False)
    # Yuletide: pine along the gallery rail, warm lights in it; two trees by the far doors, a few presents
    for sgn in (-1, 1):
        x = sgn * (PX - WT - .38)
        for i in range(len(PIERS) - 1):
            H.garland([Vector((x, PIERS[i], GAL + .98)), Vector((x, PIERS[i + 1], GAL + .98))], .55, 2, .1, name=f'Gallery garland {sgn} {i}')
            lamp(point_light(f'Garland glow {sgn} {i}', (x * .92, (PIERS[i] + PIERS[i + 1]) / 2, GAL + .5), 16, (1, .62, .3), .4), 'warm')
    H.garland([Vector((-DOOR['w'] - .5, YF - .15, 4.95)), Vector((DOOR['w'] + .5, YF - .15, 4.95))], .35, 2, .09, name='Door garland')
    for sgn in (-1, 1):
        H.tree(f'Hall tree {sgn}', sgn * 3.2, 22.6, 0, 5.0, 1.5, 150, 46, star=True, light=22)
        presents(sgn * 3.0, 21.3, 3)

# ---------- the dummy ----------
# Poses: lean (back, sideways) in degrees at the spring; twist of the body; head (nod back, tilt, turn); each hand's
# place in the body's frame (x to the dummy's left as you see it, y away from you, z up from the hips) with the way
# its elbow points.
POSES = {
    'idle':    dict(lean=(0, 0), twist=0, head=(-2, 0, 0), R=((-.17, -.36, .42), (-1, .2, -.8)), L=((.31, -.1, .02), (1, .5, -.2))),
    'windup':  dict(lean=(6, 2), twist=-14, head=(10, -3, -6), R=((-.34, .04, .9), (-1, .4, .1)), L=((.36, -.34, .26), (1, -.2, -1))),
    'stagger': dict(lean=(16, -6), twist=12, head=(20, 13, 9), R=((-.6, .14, .5), (-.3, .6, -1)), L=((.56, .12, .62), (.3, .6, -1))),
    'rest':    dict(lean=(0, 0), twist=0, head=(8, 6, 0), R=((-.3, -.04, .02), (-1, .5, 0)), L=((.3, -.04, .02), (1, .5, 0))),
}
HIP = .82                  # the hips above the root
SPRING_TOP = .3
UPPER, FORE = .29, .27

def build_dummy(name, pose, root, scarf=True, for_game=True):
    """Build the practice dummy in a pose. Returns its objects and the points the game needs (in the world)."""
    oak, iron, brass = ROOM['doak'], MAT['iron'], MAT['brass']
    objs = []
    k = Kit()
    # the base: a heavy iron dome with a rolled rim and rivets, a spring on it, the post's socket
    k.lathe([(0, 0), (.34, 0), (.35, .025), (.32, .05), (.2, .085), (.1, .11), (.07, .125), (0, .125)], iron, n=40, mtx=root)
    for j in range(10):
        a = j * math.pi / 5
        k.lathe(ball(.014, 3), brass, n=6, mtx=root @ TRS((math.cos(a) * .3, math.sin(a) * .3, .045)))
    turns, z0s, z1s = 5, .12, SPRING_TOP
    pts = [Vector((math.cos(t * 2 * math.pi * turns / 60) * .065, math.sin(t * 2 * math.pi * turns / 60) * .065, z0s + (z1s - z0s) * t / 60)) for t in range(61)]
    for p, q in zip(pts, pts[1:]): seg(k, root @ p, root @ q, .011, iron, 6)
    pb, pr = POSE_LEAN(pose)
    U = root @ Matrix.Translation((0, 0, SPRING_TOP)) @ Matrix.Rotation(math.radians(-pb), 4, 'X') @ Matrix.Rotation(math.radians(pr), 4, 'Y')
    k.lathe([(0, -.02), (.08, -.02), (.08, .06), (.06, .08), (0, .08)], brass, n=18, mtx=U)
    k.lathe([(0, 0), (.05, 0), (.05, HIP - SPRING_TOP), (0, HIP - SPRING_TOP)], oak, n=12, mtx=U)
    T = U @ Matrix.Translation((0, 0, HIP - SPRING_TOP)) @ Matrix.Rotation(math.radians(pose['twist']), 4, 'Z')
    k.lathe([(0, -.04), (.075, -.04), (.075, .03), (0, .03)], iron, n=16, mtx=T)
    # the shoulder yoke, through the top of the body, brass balls at each end
    seg(k, T @ Vector((-.28, 0, .5)), T @ Vector((.28, 0, .5)), .035, oak, 10)
    pts_ = {}
    for side, sx in (('R', -1), ('L', 1)):
        sh = T @ Vector((sx * .31, 0, .5))
        k.lathe(ball(.062, 5), brass, n=12, mtx=Matrix.Translation(sh))
        tgt = T @ Vector(pose[side][0]); pole = (T.to_3x3() @ Vector(pose[side][1])).normalized()
        d = tgt - sh; dist = min(d.length, (UPPER + FORE) * .985); dn = d.normalized()
        ca = (UPPER ** 2 + dist ** 2 - FORE ** 2) / (2 * UPPER * dist); sa = math.sqrt(max(0, 1 - ca * ca))
        nrm = (pole - dn * pole.dot(dn)).normalized()
        el = sh + dn * UPPER * ca + nrm * UPPER * sa
        hand = sh + dn * dist
        seg(k, sh, el, .052, oak, 10, .045)
        k.lathe(ball(.055, 5), brass, n=12, mtx=Matrix.Translation(el))
        k.add(*torus_geo(.04, .009, 14, 6), iron, Matrix.Translation(el) @ (hand - el).to_track_quat('Z', 'Y').to_matrix().to_4x4())
        seg(k, el, hand, .045, oak, 10, .038)
        fd = (hand - el).normalized()
        # the fist: a carved mitt round the grip, a brass ferrule where the wand goes through
        fm = Matrix.Translation(hand) @ fd.to_track_quat('Z', 'Y').to_matrix().to_4x4()
        k.lathe([(0, -.02), (.035, -.015), (.052, .02), (.055, .06), (.045, .1), (.02, .12), (0, .122)], oak, n=14, mtx=fm @ Matrix.Diagonal((1.25, 1.0, 1.15, 1)))
        k.add(*torus_geo(.03, .008, 14, 6), brass, fm @ Matrix.Translation((0, -.035, .055)) @ Matrix.Rotation(math.radians(90), 4, 'X'))
        k.lathe([(0, 0), (.018, 0)], brass, n=10, mtx=fm @ Matrix.Translation((0, .0, .122)))
        pts_[side] = hand + fd * .06
    # the head: carved beech on an iron neck, brass rivets for eyes, a carved nose and mouth, bolt-heads for ears
    Hm = T @ Matrix.Translation((0, 0, .6)) @ Matrix.Rotation(math.radians(-pose['head'][0]), 4, 'X') @ \
         Matrix.Rotation(math.radians(pose['head'][1]), 4, 'Y') @ Matrix.Rotation(math.radians(pose['head'][2]), 4, 'Z')
    k.lathe([(0, 0), (.035, 0), (.035, .09), (0, .09)], iron, n=10, mtx=Hm)
    hk = Kit()
    hk.lathe([(0, .07), (.07, .075), (.11, .11), (.128, .17), (.126, .235), (.106, .29), (.064, .325), (0, .336)], ROOM['beech'], n=28, mtx=Hm @ Matrix.Diagonal((1, .92, 1, 1)))
    for s in (-1, 1):
        hk.lathe([(0, 0), (.019, 0), (.016, .008), (.008, .013), (0, .014)], brass, n=12, mtx=Hm @ TRS((s * .045, -.098, .2), (math.radians(90), 0, 0)))
        hk.lathe([(0, 0), (.026, 0), (.02, .008), (0, .01)], brass, n=12, mtx=Hm @ TRS((s * .118, 0, .19), (0, math.radians(90 * s), 0)))
        hk.box(-.03, .03, -.006, .006, -.004, .004, ROOM['beech'], Hm @ TRS((s * .045, -.1, .235), (0, math.radians(-12 * s), 0)))
    hk.add([(-.014, -.106, .2), (.014, -.106, .2), (0, -.135, .15), ], [(0, 1, 2)], ROOM['beech'], Hm)
    hk.add([(-.014, -.106, .2), (0, -.135, .15), (0, -.112, .14)], [(0, 1, 2)], ROOM['beech'], Hm)
    hk.add([(.014, -.106, .2), (0, -.112, .14), (0, -.135, .15)], [(0, 1, 2)], ROOM['beech'], Hm)
    hk.box(-.035, .035, -.004, .002, -.004, .004, ROOM['shadow'], Hm @ TRS((0, -.098, .115)))
    ho = hk.build(name + ' head'); objs.append(ho)
    body = k.build(name + ' frame'); objs.append(body)
    # the padded body, its own object so the target sits on its chest
    prof = [(0, -.02), (.17, -.02), (.215, .05), (.245, .2), (.255, .33), (.245, .45), (.205, .55), (.13, .61), (0, .625)]
    v, f = lathe_geo(prof, 32)
    v = [(x_, y_ * .76, z_) for x_, y_, z_ in v]
    me = bpy.data.meshes.new(name + ' body'); me.from_pydata(v, [], f); me.update()
    for poly in me.polygons: poly.use_smooth = True
    me.materials.append(ROOM['canvas'])
    to = bpy.data.objects.new(name + ' body', me); link(to); to.matrix_world = T; objs.append(to)
    # leather straps round the waist and over the shoulders
    sk = Kit()
    sk.lathe([(.246, .12), (.254, .12), (.257, .17), (.25, .17)], ROOM['leather'], n=32, mtx=T @ Matrix.Diagonal((1, .78, 1, 1)))
    for s in (-1, 1):
        sk.lathe(ball(.012, 3), brass, n=6, mtx=T @ TRS((s * .1, -.19, .145)))
    if scarf:
        # the scarf: a wrap round the neck, two striped tails down the chest, fringes; a sprig of holly at the knot
        sm = ROOM['scarf']
        sk.add(*torus_geo(.1, .04, 24, 8, 1.15), sm, T @ TRS((0, -.01, .6), (math.radians(-8), 0, 0)))
        for tx, ang, ln in ((.07, .12, .34), (-.01, -.05, .4)):
            zs = [.58 - ln * i / 6 for i in range(7)]
            def front(z): return -.76 * max(.13, min(.25, .13 + (.61 - z) * 1.1 if z > .45 else .25)) - .022
            for i in range(6):
                za, zb = zs[i], zs[i + 1]
                xa, xb = tx + ang * (.58 - za), tx + ang * (.58 - zb)
                ya, yb = front(za), front(zb)
                sk.add([(xa - .045, ya, za), (xa + .045, ya, za), (xb + .045, yb, zb), (xb - .045, yb, zb),
                        (xa - .045, ya + .018, za), (xa + .045, ya + .018, za), (xb + .045, yb + .018, zb), (xb - .045, yb + .018, zb)],
                       [(0, 1, 2, 3), (7, 6, 5, 4), (0, 3, 7, 4), (1, 5, 6, 2)], sm, T)
            zb = zs[-1]; xb = tx + ang * (.58 - zb); yb = front(zb)
            for j in range(7):
                fxp = xb - .04 + j * .0133
                seg(sk, T @ Vector((fxp, yb, zb)), T @ Vector((fxp + R.uniform(-.005, .005), yb - .003, zb - .05)), .005, sm, 4)
        for j, (a, tl) in enumerate(((.6, .3), (2.3, -.4), (-.9, .9))):
            leaf = [(0, -.012, 0), (.03, -.02, .002), (.05, -.01, 0), (.065, 0, .003), (.05, .01, 0), (.03, .02, .002), (0, .012, 0)]
            sk.add(leaf, [tuple(range(7))], MAT['holly'], T @ TRS((.02, -.21, .56), (math.radians(90) + tl, 0, a)))
        for j in range(3):
            sk.lathe(ball(.012, 4), MAT['berry'], n=8, mtx=T @ TRS((.02 + (j - 1) * .014, -.225, .565 + (j % 2) * .01)))
    so = sk.build(name + ' straps'); objs.append(so)
    pts_['chest'] = T @ Vector((0, -.19, .3))
    pts_['head'] = Hm @ Vector((0, 0, .33))
    pts_['root'] = root.to_translation()
    return objs, pts_

def POSE_LEAN(pose): return pose['lean']

# ---------- light passes ----------
def only(group):
    for o in bpy.data.objects:
        if o.type == 'LIGHT' and o.get('grp', '') != group: o.data.energy = 0
    for sock, g in GLOW:
        if g != group and not sock.is_linked: sock.default_value = 0
    if group == 'fire':
        P(ROOM['coals']).inputs['Emission Strength'].default_value = ROOM['coals']['glow']
    if group == 'glow':
        for o in bpy.data.objects:
            if o.get('grp') == 'glow': o.data.energy = o['base']

def base_state():
    for o in bpy.data.objects:
        if o.type == 'LIGHT' and o.get('grp', '') in ('fire', 'glow'): o.data.energy = 0

# ---------- finishing ----------
def post(vignette=True):
    nt = bpy.data.node_groups.new('Glow', 'CompositorNodeTree')
    S.compositing_node_group = nt
    rl = nt.nodes.new('CompositorNodeRLayers')
    nt.interface.new_socket('Image', in_out='OUTPUT', socket_type='NodeSocketColor')
    go = nt.nodes.new('NodeGroupOutput')
    gl = nt.nodes.new('CompositorNodeGlare')
    gl.inputs['Type'].default_value = 'Fog Glow'
    gl.inputs['Quality'].default_value = 'High'
    for name, v in (('Threshold', 1.0), ('Strength', float(A.get('glare', .55))), ('Size', .75), ('Saturation', 1.0)):
        if name in gl.inputs: gl.inputs[name].default_value = v
    nt.links.new(rl.outputs['Image'], gl.inputs['Image'])
    last = gl.outputs['Image']
    if vignette:
        el = nt.nodes.new('CompositorNodeEllipseMask')
        el.inputs['Size'].default_value = (1.3, 1.2); el.inputs['Position'].default_value = (.5, .5)
        bl = nt.nodes.new('CompositorNodeBlur'); bl.inputs['Size'].default_value = (300, 300)
        nt.links.new(el.outputs['Mask'], bl.inputs['Image'])
        vm = nt.nodes.new('ShaderNodeMapRange'); vm.inputs['To Min'].default_value = .6
        nt.links.new(bl.outputs['Image'], vm.inputs['Value'])
        mv = nt.nodes.new('ShaderNodeMix'); mv.data_type = 'RGBA'; mv.blend_type = 'MULTIPLY'
        [x for x in mv.inputs if x.name == 'Factor' and x.type == 'VALUE'][0].default_value = 1.0
        nt.links.new(last, [x for x in mv.inputs if x.name == 'A' and x.type == 'RGBA'][0])
        nt.links.new(vm.outputs['Result'], [x for x in mv.inputs if x.name == 'B' and x.type == 'RGBA'][0])
        last = [x for x in mv.outputs if x.type == 'RGBA'][0]
    nt.links.new(last, go.inputs[0])

def build_camera():
    cam = camera(CAM['loc'], CAM['target'])
    cam.data.sensor_fit = 'VERTICAL'; cam.data.sensor_height = 24.0
    cam.data.lens = 12.0 / math.tan(math.radians(CAM['fov'] / 2))
    cam.data.clip_start = .05; cam.data.clip_end = 500
    S.camera = cam
    return cam

def screen(cam, p):
    from bpy_extras.object_utils import world_to_camera_view
    q = world_to_camera_view(S, cam, Vector(p)); return [round(q.x, 5), round(1 - q.y, 5)]

def crop_of(cam, objs, pad=.012):
    """The pixel box (of the 1920 x 1080 frame) that holds everything in these objects, padded."""
    from bpy_extras.object_utils import world_to_camera_view
    dg = bpy.context.evaluated_depsgraph_get()
    us, vs = [], []
    for o in objs:
        ev = o.evaluated_get(dg); mw = o.matrix_world
        for i, v in enumerate(ev.data.vertices):
            if i % 3: continue
            q = world_to_camera_view(S, cam, mw @ v.co); us.append(q.x); vs.append(1 - q.y)
    W, Hh = 1920, 1080
    x0 = max(0, int(math.floor((min(us) - pad) * W))); x1 = min(W, int(math.ceil((max(us) + pad) * W)))
    y0 = max(0, int(math.floor((min(vs) - pad) * Hh))); y1 = min(Hh, int(math.ceil((max(vs) + pad) * Hh)))
    x0 -= x0 % 4; y0 -= y0 % 4; x1 += (-x1) % 4; y1 += (-y1) % 4
    return [x0, y0, min(W, x1), min(Hh, y1)]

def build():
    H.SPRIG = H.sprig_kit()
    for Lf in (.6, 1.0, 1.5):
        H.FRONDS[Lf] = H.frond_kit(Lf, MAT['needles']).build(f'Fir frond {Lf}', False)
    world_dark()
    floor_and_piste(); piers(); nave_walls(); aisles(); vault(); far_end()
    dressing(); lights()
    for o in H.LIGHTS['tree']:
        lamp(o, 'warm')
    for o in bpy.data.objects:
        if o.type == 'LIGHT' and not o.get('grp'): lamp(o, 'warm')
    # where the opponent's wand is held: a white light for the glow pass (off in every other picture)
    gl = point_light('Wand glow', (-.15, DUMMY.y - .3, 1.75), 200, (1, 1, 1), .12); lamp(gl, 'glow')
    gl2 = point_light('Wand glow low', (-.15, DUMMY.y - 1.0, .9), 70, (1, 1, 1), .3); lamp(gl2, 'glow')
    if float(A.get('air', .009)) > 0 and not DUMMY_PIECE: haze(float(A.get('air', .009)))
    return build_camera()

def main():
    S.render.resolution_x, S.render.resolution_y = 1920, 1080; S.render.resolution_percentage = 100
    cam = build()
    hall_objs = [o for o in bpy.data.objects if o.type != 'CAMERA']
    # the three poses of the game's dummy, all in the same place; only one is ever seen
    dummies, notes_p = {}, {}
    for pn in POSE_NAMES:
        objs, pts = build_dummy(f'Dummy {pn}', POSES[pn], Matrix.Translation(DUMMY))
        dummies[pn] = objs; notes_p[pn] = pts
    bpy.context.view_layer.update()
    crops = {pn: crop_of(cam, dummies[pn]) for pn in POSE_NAMES}
    if DUMMY_PIECE:
        for o in hall_objs:
            if o.type != 'LIGHT': o.visible_camera = False
        for pn, objs in dummies.items():
            for o in objs: o.hide_render = pn != DUMMY_PIECE
        x0, y0, x1, y1 = crops[DUMMY_PIECE]
        S.render.use_border = S.render.use_crop_to_border = True
        S.render.border_min_x, S.render.border_max_x = x0 / 1920, x1 / 1920
        S.render.border_min_y, S.render.border_max_y = 1 - y1 / 1080, 1 - y0 / 1080
        for o in bpy.data.objects:
            if o.type == 'LIGHT' and o.get('grp', '') == 'glow': o.data.energy = 0
    else:
        # the still and its passes: the dummy at rest casts its shadow but is not seen (the game stands its own there)
        for pn, objs in dummies.items():
            for o in objs:
                if pn != 'idle': o.hide_render = True
                else: o.visible_camera = o.visible_glossy = o.visible_transmission = False
        if PASS: only(PASS)
        else: base_state()
        post(vignette=not PASS)
    if A.get('mute'):
        for grp in A['mute'].split(','):
            for o in bpy.data.objects:
                if o.type == 'LIGHT' and o.get('grp', '') == grp: o.data.energy = 0
    S.render.resolution_x, S.render.resolution_y = 1920, 1080
    bpy.context.view_layer.update()
    d = DUMMY.y - CAM['loc'][1]
    info = {
        'size': [1920, 1080], 'fov': CAM['fov'], 'camera': [0, 1.6, .6],
        'dummy': {'depth': round(d, 4), 'root': screen(cam, DUMMY), 'chest': screen(cam, notes_p['idle']['chest']),
                  'head': screen(cam, notes_p['idle']['head']),
                  'poses': {pn: {'crop': crops[pn], 'hand': screen(cam, notes_p[pn]['R']), 'off': screen(cam, notes_p[pn]['L']),
                                 'head': screen(cam, notes_p[pn]['head'])} for pn in POSE_NAMES}},
        'fires': [screen(cam, p) + [round(screen(cam, p + Vector((0, 0, .8)))[1], 5)] for p, r in FIRES],
        'aura': screen(cam, (-.15, DUMMY.y - .3, 1.75)),
        'window': screen(cam, (0, YF, WIN['sill'] + 4)),
    }
    print('NOTES', json.dumps(info))
    if A.get('save') and STILL:
        with open(os.path.join(HERE, '..', 'media', 'duelhall.json'), 'w') as f: json.dump(info, f)
    finish('duelhall' if STILL else f'duelhall-{PIECE}', (1, 1), (1920, 1080), preview_frame=1)

main()
