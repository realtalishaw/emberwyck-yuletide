"""Professor Nettlewort's Potions dungeon, down by the loch, on a snowy night in Yuletide.

A still that the game lays its live pieces over (the bottles, the spoon, the liquid in the cauldron, the flames under
it, snow beyond the glass), plus light passes it adds on top. Built from nothing in code, with the Great Hall's
materials and kits (blender/hall.py, imported for its parts).

    dungeon        1920 x 1080 still, opaque: the room as the player sees it, standing at the brewing bench. The fire
                   under the cauldron is out; the ingredient bottles and the spoon are left off (the game draws them)
    dungeon-fire   light pass: only the fire under the cauldron (the coals glowing and the light they throw). The game
                   adds it over the still ('screen') when the fire is lit
    dungeon-glow   light pass: only the light of the brew itself, in plain white (its surface and what it lights round
                   the rim). The game tints it to the potion's colour and adds it ('screen')

    blender -b --factory-startup -P blender/dungeon.py -- --piece dungeon --save      (out/dungeon.blend, media/dungeon.json)
    blender -b --factory-startup -P blender/dungeon.py -- --piece fire --save         (out/dungeon-fire.blend)
    blender -b --factory-startup -P blender/dungeon.py -- --piece glow --save         (out/dungeon-glow.blend)
    (in the cloud: uvx --python 3.12 modal run blender/cloud.py::build --script dungeon.py --args "--piece dungeon --save")

The camera is the game's: the dungeon stage in js/world.js stands at (0, 1.9, 1.0) looking at (0, 1.15, -1.2)
(three.js, y up) with a 55 degree vertical field of view; here that is (0, -1.0, 1.9) looking at (0, 1.2, 1.15), z up.
A three.js point (x, y, z) is (x, -z, y) here. So the live bottles, the spoon and the brew land exactly on the picture:
    the bench top               z .85
    the cauldron                at (0, .75, .85), the same profile as the game's (its brew is at z 1.27, radius .35)
    the spoon rest              (.95, .5, .9)
    the low shelf               the top of the drawer cabinet, z 1.72, the bottles in a row at y 2.0, x -1.25 .. 1.25
    the high shelf              the deep stone sill of the long high window, z 2.1, slots at y 2.72, x -1.25 .. 1.25
--save writes where things are on screen to media/dungeon.json.

Everything is original: no floating candles, no film's dungeon copied. Low vaults of cold green-grey stone, the bench,
a cabinet of a hundred little drawers, the high window on the snow, Nettlewort's lectern and blackboard in the right-hand
bay, her dresser of jars and the herbs drying in the left; red candles in iron holders, holly, a garland of pine.
"""
import os, sys, math, random, json
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import hall as H
from hall import Kit, MAT, N, L, M, P, mixc, map_r, ramp, bare, emit, wood, metal, block, prism, arch_pts, \
    lathe_geo, ball, TRS, put, point_light, rect_light, glass_mat, obj_coords, bump_from, stone
from lib import *
import bpy
from mathutils import Vector, Matrix, Euler

A = H.A
PIECE = A.get('piece', 'dungeon')
if PIECE.startswith('dungeon-'): PIECE = PIECE[len('dungeon-'):]
if PIECE == 'dungeon': PIECE = 'still'
STILL = PIECE == 'still'
PASS = PIECE if PIECE in ('fire', 'glow') else None
R = random.Random(1912)
S = bpy.context.scene
S.render.film_transparent = False
S.render.use_motion_blur = False
c = S.cycles
c.samples = int(A.get('scene_samples', 256 if STILL else 160))
c.adaptive_threshold = .015 if STILL else .03
c.max_bounces = 6; c.diffuse_bounces = 3; c.glossy_bounces = 3; c.transmission_bounces = 6
c.sample_clamp_indirect = 6.0
S.view_settings.exposure = float(A.get('exposure', 0.0))

# ---------- the plan (metres, z up; y runs from the player toward the window) ----------
XW = 4.5                 # half the room's width
YB = 4.6                 # the far wall of the two bays
YF = -2.6                # the wall behind the player
CEIL = 3.4
BENCH = dict(x=1.9, y0=-.6, y1=1.78, top=.85)
CAUL = Vector((0, .75, .85))
PROFILE = [(0, .06), (.2, .06), (.34, .16), (.4, .3), (.37, .43), (.33, .47), (.36, .5)]   # the game's cauldron
BREW_Z = .42             # the brew's surface above the cauldron's foot
SPOON = Vector((.95, .5, .9))
CAB = dict(x=1.48, y0=1.82, y1=2.26, top=1.72)
WALL_Y0, WALL_Y1 = 2.3, 3.0                  # the middle wall, with the high window in it
SILL = 2.1
WIN = dict(x0=1.55, x1=1.35, glass=2.85, top=2.95)   # the embrasure is splayed: wide at the room, narrow at the glass
HIGH_Y = 2.72            # where things stand on the sill
BAY_X = 1.62             # the middle wall's ends
CAM = dict(loc=(0, -1.0, 1.9), target=(0, 1.2, 1.15), fov=55.0)
SIDE_WIN = dict(x=-2.62, w=.3, sill=1.92, spring=2.38, ra=.42)

# ---------- a registry of what glows, so a light pass can switch everything else off ----------
GLOW = []                # (socket, pass name or None)
def glowing(sock, group=None):
    GLOW.append((sock, group)); return sock
def lamp(o, group=None):
    o['grp'] = group or ''; o.visible_glossy = True; return o

# ---------- materials ----------
def dstone(name, rot=(90, 0, 0), scale=1.0, width=.55, row=.3):
    """Cold old stone: green-grey blocks, damp and mossy towards the floor, some blocks darker than others."""
    m = stone(name, (.06, .068, .062), (.085, .09, .082), rot=rot, scale=scale, width=width, row=row, rough=.85)
    # damp: darker and a little glossier low down
    tc = N(m, 'ShaderNodeTexCoord'); sep = N(m, 'ShaderNodeSeparateXYZ'); L(m, tc.outputs['Object'], sep.inputs[0])
    nz = N(m, 'ShaderNodeTexNoise', Scale=3.0, Detail=8.0); L(m, tc.outputs['Object'], nz.inputs['Vector'])
    damp = M(m, 'MULTIPLY', map_r(m, sep.outputs['Z'], .9, .0, 0, 1), map_r(m, nz.outputs['Fac'], .4, .65, .3, 1))
    base_link = P(m).inputs['Base Color'].links[0].from_socket
    L(m, mixc(m, M(m, 'MULTIPLY', damp, .55), base_link, (.018, .026, .02)), P(m).inputs['Base Color'])
    L(m, map_r(m, damp, 0, 1, .85, .45), P(m).inputs['Roughness'])
    return m

def dflags():
    """The floor: big grey flagstones, worn smooth, a little wet shine."""
    m = mat('Dungeon flags', (.05, .052, .05), .35)
    b = N(m, 'ShaderNodeTexBrick'); b.offset = .41
    b.inputs['Color1'].default_value = (.055, .058, .054, 1); b.inputs['Color2'].default_value = (.04, .043, .041, 1)
    b.inputs['Mortar'].default_value = (.012, .013, .012, 1)
    b.inputs['Scale'].default_value = .7; b.inputs['Mortar Size'].default_value = .012
    b.inputs['Brick Width'].default_value = .8; b.inputs['Row Height'].default_value = .55
    tc = N(m, 'ShaderNodeTexCoord'); L(m, tc.outputs['Object'], b.inputs['Vector'])
    nz = N(m, 'ShaderNodeTexNoise', Scale=2.5, Detail=10.0); L(m, tc.outputs['Object'], nz.inputs['Vector'])
    L(m, mixc(m, map_r(m, nz.outputs['Fac'], .35, .7, 0, .6), b.outputs['Color'], (.025, .027, .025)), P(m).inputs['Base Color'])
    L(m, map_r(m, nz.outputs['Fac'], .3, .7, .2, .5), P(m).inputs['Roughness'])
    bump_from(m, M(m, 'ADD', b.outputs['Fac'], M(m, 'MULTIPLY', nz.outputs['Fac'], .2)), .3, .01)
    return m

def bench_top():
    """The brewing bench: thick oak, scrubbed pale in the middle, ringed and scorched with a century of brews."""
    m = wood('Bench oak', (.085, .052, .032), 'X', .45, .15, 2.0)
    tc = obj_coords(m)
    rings = N(m, 'ShaderNodeTexVoronoi'); rings.inputs['Scale'].default_value = 3.0; L(m, tc, rings.inputs['Vector'])
    ring = M(m, 'MULTIPLY', map_r(m, M(m, 'ABSOLUTE', M(m, 'SUBTRACT', rings.outputs['Distance'], .22)), 0, .012, 1, 0),
             map_r(m, rings.outputs['Color'], .0, .3, 1, 0))
    st = N(m, 'ShaderNodeTexNoise', Scale=1.4, Detail=6.0); L(m, tc, st.inputs['Vector'])
    stain = map_r(m, st.outputs['Fac'], .55, .7, 0, .7)
    base = P(m).inputs['Base Color'].links[0].from_socket
    col = mixc(m, stain, base, (.05, .03, .02))
    col = mixc(m, M(m, 'MULTIPLY', ring, .6), col, (.04, .025, .015))
    L(m, col, P(m).inputs['Base Color'])
    return m

def iron_cast(name='Cauldron iron'):
    """Cast iron: near black, pitted, a bloom of rust in places and soot towards the bottom."""
    m = mat(name, (.03, .03, .032), .5, 1.0)
    tc = obj_coords(m)
    nz = N(m, 'ShaderNodeTexNoise', Scale=14.0, Detail=10.0, Roughness=.65); L(m, tc, nz.inputs['Vector'])
    vo = N(m, 'ShaderNodeTexVoronoi'); vo.inputs['Scale'].default_value = 90.0; L(m, tc, vo.inputs['Vector'])
    rust = map_r(m, nz.outputs['Fac'], .58, .72, 0, 1)
    col = mixc(m, rust, (.03, .03, .032), (.12, .045, .02))
    sep = N(m, 'ShaderNodeSeparateXYZ'); L(m, tc, sep.inputs[0])
    col = mixc(m, map_r(m, sep.outputs['Z'], .25, .05, 0, .9), col, (.008, .007, .006))
    L(m, col, P(m).inputs['Base Color'])
    L(m, mixc(m, rust, (.55, .55, .55), (.85, .85, .85)), P(m).inputs['Roughness'])
    L(m, map_r(m, rust, 0, 1, .55, .15), P(m).inputs['Metallic'])
    bump_from(m, M(m, 'ADD', vo.outputs['Distance'], M(m, 'MULTIPLY', nz.outputs['Fac'], .5)), .3, .002)
    return m

def brew_mat():
    """The brew as it stands, cold: murky green-grey with an oily shine. (The game lays its own live brew over it.)"""
    m = mat('Brew', (.03, .045, .042), .08, coat=1.0, coat_roughness=.05)
    e = P(m).inputs['Emission Strength']; P(m).inputs['Emission Color'].default_value = (1, 1, 1, 1)
    glowing(e, 'glow').default_value = 0.0
    m['glow'] = 6.0
    return m

def coal_mat():
    m = mat('Coals', (.008, .007, .006), .85)
    tc = obj_coords(m)
    vo = N(m, 'ShaderNodeTexVoronoi'); vo.feature = 'DISTANCE_TO_EDGE'; vo.inputs['Scale'].default_value = 70.0; L(m, tc, vo.inputs['Vector'])
    nz = N(m, 'ShaderNodeTexNoise', Scale=30.0, Detail=4.0); L(m, tc, nz.inputs['Vector'])
    cracks = M(m, 'MAXIMUM', map_r(m, vo.outputs['Distance'], .0, .035, 1, 0), map_r(m, nz.outputs['Fac'], .55, .72, 0, .5))
    L(m, ramp(m, cracks, [(0, (0, 0, 0)), (.35, (.25, .015, .002)), (.75, (1, .14, .01)), (1, (1, .38, .06))]), P(m).inputs['Emission Color'])
    glowing(P(m).inputs['Emission Strength'], 'fire').default_value = 0.0
    m['glow'] = 1.1
    return m

def parchment(name='Parchment', base=(.6, .48, .3)):
    m = mat(name, base, .75, sheen=.3, subsurface=.05)
    nz = N(m, 'ShaderNodeTexNoise', Scale=9.0, Detail=8.0); L(m, obj_coords(m), nz.inputs['Vector'])
    L(m, mixc(m, map_r(m, nz.outputs['Fac'], .4, .75, 0, .6), base, (base[0] * .6, base[1] * .5, base[2] * .35)), P(m).inputs['Base Color'])
    return m

def glass(name, tint=(1, 1, 1), rough=.04):
    return mat(name, tint, rough, transmission=1.0, ior=1.47)

def chalk_board():
    m = mat('Blackboard', (.012, .016, .014), .75)
    nz = N(m, 'ShaderNodeTexNoise', Scale=2.0, Detail=6.0); L(m, obj_coords(m), nz.inputs['Vector'])
    L(m, mixc(m, map_r(m, nz.outputs['Fac'], .4, .7, 0, 1), (.01, .014, .012), (.05, .058, .054)), P(m).inputs['Base Color'])
    return m

ROOM = dict(
    wall_x=dstone('Dungeon stone (x)'), wall_y=dstone('Dungeon stone (y)', rot=(90, 0, 90)),
    vault=dstone('Dungeon stone (vault)', rot=(0, 0, 0)),
    trim=dstone('Dungeon dressed stone', scale=.5, width=1.0, row=1.0),
    floor=dflags(), bench=bench_top(),
    benchv=wood('Bench oak (upright)', (.09, .05, .027), 'Z', .5, .1, 2.0),
    cab=wood('Cabinet walnut', (.06, .032, .018), 'X', .4, .3, 3.0),
    cabv=wood('Cabinet walnut (upright)', (.055, .03, .017), 'Z', .42, .3, 3.0),
    caul=iron_cast(), brew=brew_mat(), coals=coal_mat(),
    slate=mat('Hearth slate', (.03, .032, .033), .55),
    ash=mat('Ash', (.014, .013, .012), .95),
    scorch=mat('Scorched oak', (.012, .008, .006), .8),
    parch=parchment(), parch2=parchment('Old parchment', (.5, .38, .22)),
    pages=mat('Pages', (.3, .24, .15), .8),
    books=[mat(f'Binding {i}', col, .6, sheen=.3) for i, col in enumerate(
        [(.2, .02, .02), (.03, .07, .05), (.05, .1, .04), (.16, .09, .02), (.1, .03, .08), (.05, .045, .035)])],
    clear=glass('Jar glass', (.92, .97, .95)),
    green_glass=glass('Green glass', (.3, .6, .35), .06),
    amber_glass=glass('Amber glass', (.75, .42, .12), .06),
    blue_glass=glass('Blue glass', (.2, .35, .75), .06),
    cork=mat('Cork', (.32, .2, .1), .85),
    wax_red=mat('Red wax', (.38, .012, .018), .42, subsurface=.25),
    sealwax=mat('Sealing wax', (.3, .01, .015), .3, coat=.5),
    twine=mat('Twine', (.35, .26, .15), .9),
    herbs=[mat(f'Dried herbs {i}', col, .8, sheen=.4) for i, col in enumerate(
        [(.09, .1, .03), (.12, .09, .04), (.06, .08, .03), (.15, .1, .05)])],
    root=mat('Root', (.3, .17, .07), .7),
    chalk=mat('Chalk', (.5, .5, .48), .9),
    board=chalk_board(),
    stoneware=mat('Stoneware', (.32, .28, .22), .6),
    marble=mat('Mortar marble', (.5, .48, .44), .35),
)
for nm in ('bulb', 'bulb_gold'):
    glowing(MAT[nm].node_tree.nodes['Emission'].inputs['Strength'])
glowing(MAT['candle_flame'].node_tree.nodes['Emission'].inputs['Strength'])
glowing(P(MAT['star']).inputs['Emission Strength']).default_value = 3.0
JAR_FILL = [mat(f'Jar contents {i}', col, .5, coat=.3) for i, col in enumerate(
    [(.3, .04, .03), (.08, .2, .06), (.5, .32, .08), (.06, .08, .22), (.25, .2, .14), (.4, .12, .2), (.6, .55, .45), (.12, .05, .02)])]

# ---------- the sky outside, and the world ----------
def world_sky():
    """A deep winter night, near-black above and indigo low down, with stars. Seen through the windows at full
    strength; it lends the room almost no light (the moon's area lights do that)."""
    w = S.world; nt = w.node_tree; nt.nodes.clear()
    out = nt.nodes.new('ShaderNodeOutputWorld'); bg = nt.nodes.new('ShaderNodeBackground')
    tc = nt.nodes.new('ShaderNodeTexCoord')
    def mth(op, a, b=None):
        x = nt.nodes.new('ShaderNodeMath'); x.operation = op
        for i, v in enumerate((a, b)):
            if v is None: continue
            if isinstance(v, (int, float)): x.inputs[i].default_value = v
            else: nt.links.new(v, x.inputs[i])
        return x.outputs[0]
    sep = nt.nodes.new('ShaderNodeSeparateXYZ'); nt.links.new(tc.outputs['Generated'], sep.inputs[0])
    elev = mth('ARCSINE', sep.outputs['Z'])
    rp = nt.nodes.new('ShaderNodeValToRGB'); nt.links.new(mth('MULTIPLY', elev, 1.6), rp.inputs['Fac'])
    els = rp.color_ramp.elements
    els[0].position = 0; els[0].color = (.05, .07, .17, 1); els[1].position = .5; els[1].color = (.004, .007, .028, 1)
    e = els.new(.12); e.color = (.02, .032, .095, 1)
    col = rp.outputs['Color']
    stars = None
    for scale, thr, gain in ((240.0, .06, 8.0), (560.0, .09, 2.4)):
        vo = nt.nodes.new('ShaderNodeTexVoronoi'); vo.inputs['Scale'].default_value = scale; nt.links.new(tc.outputs['Generated'], vo.inputs['Vector'])
        dot = mth('LESS_THAN', vo.outputs['Distance'], thr)
        sc = nt.nodes.new('ShaderNodeSeparateColor'); nt.links.new(vo.outputs['Color'], sc.inputs[0])
        st = mth('MULTIPLY', mth('MULTIPLY', dot, mth('POWER', sc.outputs[0], 3.0)), gain)
        stars = st if stars is None else mth('ADD', stars, st)
    mx = nt.nodes.new('ShaderNodeMix'); mx.data_type = 'RGBA'; mx.blend_type = 'ADD'
    nt.links.new(stars, [x for x in mx.inputs if x.name == 'Factor' and x.type == 'VALUE'][0])
    nt.links.new(col, [x for x in mx.inputs if x.name == 'A' and x.type == 'RGBA'][0])
    [x for x in mx.inputs if x.name == 'B' and x.type == 'RGBA'][0].default_value = (.85, .9, 1, 1)
    nt.links.new([x for x in mx.outputs if x.type == 'RGBA'][0], bg.inputs['Color'])
    lp = nt.nodes.new('ShaderNodeLightPath')
    nt.links.new(mth('ADD', .02, mth('MULTIPLY', lp.outputs['Is Camera Ray'], 1.0)), bg.inputs['Strength'])
    nt.links.new(bg.outputs[0], out.inputs[0])

def outside():
    """Beyond the high window, at the level of the ground: snow heaped against the glass, snowy bushes and a few young
    firs close by, the far shore of the loch under the hills, the moon."""
    snow = mat('Moonlit snow', (.55, .62, .8), .7, emission=(.16, .2, .36), emission_strength=.6)
    glowing(P(snow).inputs['Emission Strength'])
    nz = N(snow, 'ShaderNodeTexNoise', Scale=6.0, Detail=6.0); L(snow, obj_coords(snow), nz.inputs['Vector'])
    bump_from(snow, nz.outputs['Fac'], .4, .02)
    # the ground outside, a little above the sill, and drifts against the panes
    mesh_from('Ground outside', [(-BAY_X, WALL_Y1, SILL + .12), (BAY_X, WALL_Y1, SILL + .12), (BAY_X, YB + .7, SILL + .12), (-BAY_X, YB + .7, SILL + .12)], [(0, 1, 2, 3)]).data.materials.append(snow)
    mesh_from('Land outside', [(-60, YB + .7, SIDE_WIN['sill'] + .02), (60, YB + .7, SIDE_WIN['sill'] + .02), (60, 300, SIDE_WIN['sill'] + .02), (-60, 300, SIDE_WIN['sill'] + .02)], [(0, 1, 2, 3)]).data.materials.append(snow)
    k = Kit()
    for i in range(16):
        x = -1.6 + i * .21 + R.uniform(-.05, .05)
        k.lathe(ball(R.uniform(.16, .26), 6), snow, n=14, mtx=TRS((x, WIN['glass'] + .12 + R.uniform(0, .1), SILL + .06), (0, 0, 0), (1.3, .8, R.uniform(.45, .8))))
    for sg in (-1, 1):
        k.lathe(ball(.5, 6), snow, n=14, mtx=TRS((sg * SIDE_WIN['x'] * 0 + SIDE_WIN['x'] + sg * .1 + (0 if sg < 0 else .2), YB + .75, SIDE_WIN['sill'] + .05), (0, 0, 0), (1.4, .7, .5)))
    k.build('Drifts')
    # bushes and young firs, heavy with snow, near the window
    needles = MAT['needles']
    k = Kit()
    for x, y, h in ((-1.1, 4.2, .9), (.4, 4.9, 1.4), (1.2, 4.0, .7), (-.3, 7.5, 2.2), (2.2, 8.0, 2.6), (-2.4, 6.5, 1.8), (-3.1, 7.0, 2.0)):
        for j in range(4):
            t = j / 4; r = (1 - t) * h * .32 + .05
            k.lathe([(0, 0), (r, .02), (r * .2, h * .32), (0, h * .34)], needles, n=10, mtx=TRS((x, y, SILL + .1 + t * h * .6)))
            k.lathe([(0, 0), (r * .9, .03), (r * .15, h * .22), (0, h * .24)], snow, n=10, mtx=TRS((x, y, SILL + .14 + t * h * .6 + .03)))
    k.build('Snowy firs')
    # far shore and hills
    rr = random.Random(5)
    for kk, (y, hmax, shade) in enumerate(((900, 90.0, .25), (500, 40.0, .35))):
        pts = [(-1400, -60)]; x = -1400
        while x < 1400:
            x += rr.uniform(30, 80); pts.append((x, SILL + rr.uniform(.2, 1.0) * hmax))
        pts.append((1400, -60))
        mm = mat(f'Hills {kk}', (.03, .035, .06), .9, emission=(.1 * shade, .13 * shade, .3 * shade), emission_strength=1.0)
        glowing(P(mm).inputs['Emission Strength'])
        prism(f'Hills {kk}', pts, y, y + 5, mm)
    # the moon, low, in the right-hand light of the window
    cam = Vector(CAM['loc'])
    d = (Vector((.75, WIN['glass'], 2.38)) - cam).normalized()
    mo = emit('Moon', (1.0, .95, .85), 14.0); glowing(mo.node_tree.nodes['Emission'].inputs['Strength'])
    k = Kit(); k.lathe([(0, 0), (9.0, 0), (9.0, .1), (0, .1)], mo, n=48)
    o = k.build('Moon'); o.location = cam + d * 600
    o.rotation_euler = d.to_track_quat('Z', 'Y').to_euler(); o.visible_shadow = False

# ---------- the room ----------
def shell():
    block('Floor', -XW, XW, YF, YB + .1, -.1, 0, ROOM['floor'])
    for sg in (-1, 1):
        block(f'Ceiling {sg}', *sorted((sg * BAY_X, sg * (XW + 1))), YF, YB + 1, CEIL, CEIL + .3, ROOM['vault'])
    block('Ceiling middle', -BAY_X, BAY_X, YF, WALL_Y1, CEIL, CEIL + .3, ROOM['vault'])
    for sg in (-1, 1):                         # behind the middle wall is open air: the bays' inner walls close them off
        block(f'Bay inner wall {sg}', *sorted((sg * (BAY_X - .3), sg * BAY_X)), WALL_Y1, YB + .7, 0, CEIL, ROOM['wall_y'])
    for sg in (-1, 1):
        x0, x1 = sorted((sg * XW, sg * (XW + .6)))
        block(f'Side wall {sg}', x0, x1, YF, YB + .6, 0, CEIL, ROOM['wall_y'])
    block('Front wall', -XW - .6, XW + .6, YF - .6, YF, 0, CEIL, ROOM['wall_x'])
    # the far wall of the bays, with the little window in the left-hand one
    sw = SIDE_WIN; xc = sw['x']; a, b = xc - sw['w'], xc + sw['w']
    block('Far wall left bit', -XW - .6, a, YB, YB + .7, 0, CEIL, ROOM['wall_x'])
    block('Far wall mid left', b, -BAY_X + .3, YB, YB + .7, 0, CEIL, ROOM['wall_x'])
    block('Far wall right', BAY_X - .3, XW + .6, YB, YB + .7, 0, CEIL, ROOM['wall_x'])
    block('Far wall under window', a, b, YB, YB + .7, 0, sw['sill'], ROOM['wall_x'])
    ar = [(xc + u, z) for u, z in arch_pts(sw['w'], sw['ra'], sw['spring'])]
    prism('Far wall over window', [(a, sw['spring']), (a, CEIL), (b, CEIL), (b, sw['spring'])] + ar[::-1][1:-1], YB, YB + .7, ROOM['wall_x'], 'y')
    gp = [(-sw['w'], 0), (sw['w'], 0)] + [(u, z - sw['sill']) for u, z in arch_pts(sw['w'], sw['ra'], sw['spring'])][::-1]
    g = mesh_from('Side window', [(u, 0, z) for u, z in gp], [tuple(range(len(gp)))]); g.location = (xc, YB + .5, sw['sill']); assign(g, GLASS_SIDE)
    block('Side window mullion', xc - .02, xc + .02, YB + .46, YB + .54, sw['sill'], 2.75, ROOM['trim'], .006)
    block('Side window ledge', a - .06, b + .06, YB - .1, YB + .5, sw['sill'] - .06, sw['sill'], ROOM['trim'], .01)
    block('Side window snow', a, b, YB + .52, YB + .7, sw['sill'], sw['sill'] + .08, MAT['snow'], .03)
    lamp(rect_light('Moon in side window', (xc + .3, YB + 2.0, 3.1), (-60, 0, 15), 1.0, 1.4, 90, (.55, .68, 1.0)), 'moon')

def middle_wall():
    """The thick wall in front of you, behind the cabinet, and the long high window in it: three lights between stone
    mullions, set deep, with a sill wide enough to stand bottles on (the high shelf)."""
    y0, y1 = WALL_Y0, WALL_Y1
    x0, xg, top = WIN['x0'], WIN['x1'], WIN['top']
    yg = WIN['glass']
    # the wall in pieces round the opening
    block('Middle wall left', -BAY_X, -x0, y0, y1, 0, CEIL, ROOM['wall_x'])
    block('Middle wall right', x0, BAY_X, y0, y1, 0, CEIL, ROOM['wall_x'])
    block('Middle wall under', -x0, x0, y0, y1, 0, SILL, ROOM['wall_x'])
    block('Middle wall over', -x0, x0, y0, y1, top + .12, CEIL, ROOM['wall_x'])
    # the splayed reveals (from the room face to the glass)
    for sg in (-1, 1):
        pts = [(sg * x0, y0), (sg * xg, yg), (sg * BAY_X, yg), (sg * BAY_X, y0)]
        prism(f'Window reveal {sg}', pts, SILL, top + .12, ROOM['trim'], 'z')
    prism('Window head', [(-x0, y0), (x0, y0), (xg, yg), (-xg, yg)], top, top + .12, ROOM['trim'], 'z')
    # the sill: a deep stone ledge with a moulded nose, the high shelf
    prism('High sill', [(-x0 - .04, y0 - .06), (x0 + .04, y0 - .06), (xg, yg), (-xg, yg)], SILL - .09, SILL, ROOM['trim'], 'z', .01)
    block('High sill nose', -x0 - .06, x0 + .06, y0 - .09, y0 - .02, SILL - .13, SILL - .06, ROOM['trim'], .012)
    # glass in three lights, iron bars, stone mullions
    lights = []
    n = 3; w = 2 * xg / n
    for i in range(n):
        a = -xg + i * w; b = a + w
        g = mesh_from(f'High window {i}', [(a + .03 - (a + b) / 2, 0, 0), (b - .03 - (a + b) / 2, 0, 0), (b - .03 - (a + b) / 2, 0, top - SILL), (a + .03 - (a + b) / 2, 0, top - SILL)], [(0, 1, 2, 3)])
        g.location = ((a + b) / 2, yg, SILL); assign(g, GLASS)
        lights.append((a + .03, b - .03))
        for bx in (a + w * .5,):
            block(f'High window bar {i}', bx - .008, bx + .008, yg - .04, yg - .02, SILL, top, MAT['iron'])
        block(f'High window rail {i}', a, b, yg - .045, yg - .025, SILL + .38, SILL + .4, MAT['iron'])
    for i in range(1, n):
        x = -xg + i * w
        block(f'High mullion {i}', x - .05, x + .05, yg - .08, yg + .08, SILL, top, ROOM['trim'], .01)
    lamp(rect_light('Moon through high window', (.4, yg + 1.6, 3.4), (-64, 0, 10), 2.6, .9, 650, (.5, .64, 1.0)), 'moon')
    lamp(rect_light('Moon sill wash', (0, yg - .05, top - .05), (90 + 40, 0, 180), 2.4, .3, 20, (.55, .68, 1.0)), 'moon')
    # the arches over the two bays, springing from the middle wall's ends
    for sg in (-1, 1):
        span = XW - BAY_X; r_ = span / 2; cx = sg * (BAY_X + r_); spring = 1.85
        pts = [(cx + r_ * math.cos(math.pi * i / 24), spring + r_ * math.sin(math.pi * i / 24) * .9) for i in range(25)]
        poly = (pts if sg > 0 else pts[::-1]) + [(sg * BAY_X, CEIL), (sg * XW, CEIL)]
        prism(f'Bay arch {sg}', poly, y0 - .02, y0 + .45, ROOM['wall_x'], 'y')
        # the arch's dressed stone ring
        ring = [(cx + (r_ + .12) * math.cos(math.pi * i / 24), spring + (r_ + .12) * math.sin(math.pi * i / 24) * .9) for i in range(25)] + \
               [(cx + r_ * math.cos(math.pi * i / 24), spring + r_ * math.sin(math.pi * i / 24) * .9) for i in range(24, -1, -1)]
        prism(f'Bay arch ring {sg}', ring, y0 - .07, y0, ROOM['trim'], 'y', .01)
    return lights

def bench():
    b = BENCH; hw = b['x']; top = b['top']
    k = Kit()
    k.box(-hw, hw, b['y0'], b['y1'], top - .09, top, ROOM['bench'])
    for i in range(1, 9):                                  # the joins between the planks
        yy = b['y0'] + i * (b['y1'] - b['y0']) / 9
        k.box(-hw, hw, yy - .003, yy + .003, top - .002, top + .0004, ROOM['benchv'])
    for sx in (-1, 1):
        for yy in (b['y0'] + .1, b['y1'] - .1):
            k.box(sx * (hw - .12) - .07, sx * (hw - .12) + .07, yy - .07, yy + .07, 0, top - .09, ROOM['benchv'])
    k.box(-hw + .05, hw - .05, b['y1'] - .14, b['y1'] - .08, .12, top - .09, ROOM['benchv'])
    k.build('Bench')
    # the hearth: a slab of slate set into the bench, an iron fire-ring, coals, an iron trivet the cauldron stands on
    k = Kit()
    k.lathe([(0, top + .001), (.5, top + .001), (.5, top + .004), (0, top + .004)], ROOM['ash'], n=48, mtx=Matrix.Translation((CAUL.x, CAUL.y, 0)))
    k.lathe([(.5, top), (.66, top), (.67, top + .002), (.5, top + .002)], ROOM['scorch'], n=48, mtx=Matrix.Translation((CAUL.x, CAUL.y, 0)))
    k.lathe([(.47, top), (.55, top), (.56, top + .03), (.54, top + .045), (.5, top + .045), (.48, top + .02), (.47, top + .01)],
            MAT['iron'], n=48, mtx=Matrix.Translation((CAUL.x, CAUL.y, 0)))
    k.build('Hearth')
    k = Kit()
    for i in range(70):
        a = R.uniform(0, 2 * math.pi); r = math.sqrt(R.uniform(.02, 1)) * .47
        s = R.uniform(.025, .045)
        k.lathe(ball(s, 4), ROOM['coals'], n=6, mtx=TRS((math.cos(a) * r, math.sin(a) * r, s * .4 + R.uniform(0, .012)), (R.uniform(0, 3), R.uniform(0, 3), 0), (1, R.uniform(.7, 1.1), R.uniform(.5, .75))))
    for i in range(3):
        a = i * 2 * math.pi / 3 + .3
        k.lathe([(0, 0), (.025, 0), (.025, .05), (0, .05)], MAT['log'], n=8, mtx=TRS((math.cos(a) * .3, math.sin(a) * .3, .02), (math.radians(90), 0, a), (1, 1, 6)))
    o = k.build('Coals'); o.location = CAUL + Vector((0, 0, -.01))
    for i in range(7):                                    # the flames' light: low, all round the foot of the cauldron
        a = -math.pi / 2 + (i - 3) * .5
        lamp(point_light(f'Fire {i}', CAUL + Vector((math.cos(a) * .44, math.sin(a) * .44, .1)), 9, (1, .36, .07), .06), 'fire')
    lamp(point_light('Fire wash', CAUL + Vector((0, -1.0, .3)), 40, (1, .42, .12), .5), 'fire')

def cauldron():
    """The big iron cauldron, the game's own shape: a rolled lip, two ring handles, three stubby feet."""
    pr = PROFILE
    k = Kit()
    outer = [(r, z) for r, z in pr[1:]]
    k.lathe([(0, .06)] + outer + [(.375, .51), (.385, .53), (.37, .545), (.345, .54)], ROOM['caul'], n=64)
    inner = [(.335, .53), (.34, .47), (.36, .43), (.38, .32), (.33, .18), (.2, .09), (0, .09)]
    k.lathe(inner, ROOM['caul'], n=64)
    for sx in (-1, 1):
        k.add(*H.torus_geo(.06, .012, 20, 8), ROOM['caul'], TRS((sx * .405, 0, .38), (0, math.radians(90), 0)))
        k.lathe(ball(.03, 5), ROOM['caul'], n=12, mtx=TRS((sx * .385, 0, .44), (0, 0, 0), (1, 1, .7)))
    for i in range(3):
        a = i * 2 * math.pi / 3 + .5
        k.lathe([(0, -.005), (.035, -.005), (.04, .03), (.03, .08), (0, .08)], ROOM['caul'], n=10, mtx=TRS((math.cos(a) * .21, math.sin(a) * .21, 0)))
    o = k.build('Cauldron'); o.location = CAUL
    # the brew, cold, as it stands
    k = Kit(); k.lathe([(0, BREW_Z), (.365, BREW_Z)], ROOM['brew'], n=64)
    b = k.build('Brew'); b.location = CAUL
    # its own light, for the glow pass
    lamp(point_light('Brew light', CAUL + Vector((0, 0, BREW_Z + .12)), 0, (1, 1, 1), .25), 'glow')
    lamp(point_light('Brew light high', CAUL + Vector((0, -.1, BREW_Z + .45)), 0, (1, 1, 1), .3), 'glow')

def cabinet():
    """Behind the bench, a walnut apothecary cabinet of little drawers, each with a brass pull and a label card;
    its top is the low shelf, where the ingredient bottles stand (the game draws them)."""
    c_ = CAB; x, y0, y1, top = c_['x'], c_['y0'], c_['y1'], c_['top']
    k = Kit()
    k.box(-x, x, y0 + .02, y1, 0, top - .05, ROOM['cabv'])
    k.box(-x - .04, x + .04, y0 - .03, y1 + .02, top - .055, top, ROOM['cab'])                   # the shelf top
    k.box(-x - .05, x + .05, y0 - .045, y0 - .015, top - .075, top - .045, ROOM['cab'])           # its moulded edge
    rows, cols = 4, 10
    zb, zt = .55, top - .09
    dw, dh = 2 * x / cols, (zt - zb) / rows
    labels = Kit()
    for i in range(rows):
        for j in range(cols):
            xa = -x + j * dw + .012; xb = xa + dw - .024
            za = zb + i * dh + .012; zb_ = za + dh - .024
            k.box(xa, xb, y0 - .012, y0 + .02, za, zb_, ROOM['cab'])
            xm, zm = (xa + xb) / 2, (za + zb_) / 2
            k.lathe([(0, 0), (.014, 0), (.016, .012), (.008, .02), (0, .022)], MAT['brass'], n=10, mtx=TRS((xm, y0 - .012, zm - .025), (math.radians(90), 0, 0)))
            labels.box(xm - .045, xm + .045, y0 - .0135, y0 - .012, zm + .005, zm + .033, ROOM['parch'] if (i + j) % 3 else ROOM['parch2'])
            labels.box(xm - .05, xm + .05, y0 - .016, y0 - .012, zm + .002, zm + .006, MAT['brass'])
    for j in range(cols + 1):
        xx = -x + j * dw
        k.box(xx - .006, xx + .006, y0 - .006, y0 + .02, zb, zt, ROOM['cabv'])
    k.build('Cabinet'); labels.build('Cabinet labels')
    # a sprig of holly at each end of the shelf
    holly((-x + .06, y0 + .1, top), .3); holly((x - .06, y0 + .12, top), 2.5)

def sill_dressing():
    """On the high sill: a red candle in an iron holder at each end and a runner of pine with holly berries.
    The slots between are left bare: the game stands bottles there."""
    for sg in (-1, 1):
        x = sg * 1.46
        red_candle(f'Sill candle {sg}', (x, WALL_Y0 + .1, SILL), .2 if sg < 0 else .15)
    H.garland([Vector((-1.62, WALL_Y0 - .1, SILL - .1)), Vector((0, WALL_Y0 - .11, SILL - .12)), Vector((1.62, WALL_Y0 - .1, SILL - .1))], .08, 4, r=.06, name='Sill garland')
    # icicles of frost on the window bars are in the glass; snow on the outside sill
    block('Outer sill snow', -WIN['x1'], WIN['x1'], WIN['glass'] + .02, WALL_Y1 + .1, SILL, SILL + .1, MAT['snow'], .04)

def red_candle(name, loc, h=.18, holder=True):
    """A red candle in a wrought-iron holder with a drip tray and a ring handle."""
    k = Kit()
    if holder:
        k.lathe([(0, 0), (.055, 0), (.06, .008), (.05, .016), (.012, .02), (.01, .07), (.032, .075), (.036, .09), (.024, .092), (0, .092)], MAT['iron'], n=16)
        k.add(*H.torus_geo(.025, .005, 14, 6), MAT['iron'], TRS((.075, 0, .012), (math.radians(90), 0, 0)))
        z0 = .09
    else: z0 = 0
    k.lathe([(0, z0), (.02, z0), (.02, z0 + h - .01), (.016, z0 + h), (0, z0 + h - .004)], ROOM['wax_red'], n=14)
    for a in (.4, 2.2):
        k.lathe(ball(.006, 4), ROOM['wax_red'], n=6, mtx=TRS((math.cos(a) * .02, math.sin(a) * .02, z0 + h - .03), (0, 0, 0), (1, 1, 3)))
    k.lathe([(0, 0), (.0085, .009), (.0085, .022), (.0035, .042), (0, .052)], MAT['candle_flame'], loc=(0, 0, z0 + h + .004), n=8)
    o = k.build(name); o.location = loc
    lamp(point_light(name + ' light', Vector(loc) + Vector((0, -.02, z0 + h + .08)), 6, (1, .56, .24), .02), 'warm')
    CANDLES.append(Vector(loc) + Vector((0, 0, z0 + h + .03)))
    return o
CANDLES = []

def bench_dressing():
    top = BENCH['top']
    # an open recipe book on the left, its pages fanned
    k = Kit()
    k.box(-.26, .26, -.18, .18, 0, .025, ROOM['books'][0])
    for sg in (-1, 1):
        for i in range(6):
            k.box(*sorted((sg * .005, sg * (.245 - i * .002))), -.17, .17, .025 + i * .004, .029 + i * .004, ROOM['pages'], TRS((0, 0, 0), (0, sg * -.03 * (i + 1) / 6, 0)))
    o = k.build('Recipe book'); o.location = (-1.2, .55, top); o.rotation_euler = (0, 0, .25); o.scale = (.85, .85, .85)
    # ink lines on its pages (strokes, no letters), a ribbon marker
    k = Kit()
    ink = mat('Ink', (.02, .015, .012), .5)
    for sg in (-1, 1):
        for i in range(11):
            ln = R.uniform(.12, .19)
            k.box(sg * .03 if sg > 0 else -.03 - ln, (sg * .03 + ln) if sg > 0 else -.03, -.13 + i * .024, -.126 + i * .024, 0, .0005, ink)
    k.box(.07, .13, -.03, .03, 0, .0006, mat('Diagram ink', (.25, .03, .02), .5))
    o2 = k.build('Recipe ink'); o2.location = (-1.2, .55, top + .043); o2.rotation_euler = (0, 0, .25); o2.scale = (.85, .85, .85)
    # mortar and pestle
    k = Kit()
    k.lathe([(0, 0), (.08, 0), (.095, .02), (.1, .08), (.085, .1), (.07, .09), (.06, .04), (0, .035)], ROOM['marble'], n=28)
    k.lathe([(0, 0), (.022, .01), (.018, .2), (.012, .22), (0, .225)], ROOM['marble'], n=14, mtx=TRS((.02, .01, .05), (math.radians(-18), math.radians(22), 0)))
    k.build('Mortar').location = (-.72, 1.25, top)
    # brass scales
    k = Kit()
    k.lathe([(0, 0), (.08, 0), (.08, .02), (.012, .03), (.01, .38), (0, .38)], MAT['brass'], n=20)
    k.box(-.2, .2, -.006, .006, .36, .372, MAT['brass'])
    for sx in (-1, 1):
        for a in range(3):
            ang = a * 2 * math.pi / 3
            p0 = Vector((sx * .2, 0, .36)); p1 = Vector((sx * .2 + math.cos(ang) * .06, math.sin(ang) * .06, .14))
            d = p1 - p0
            k.lathe([(0, 0), (.0015, 0), (.0015, d.length), (0, d.length)], MAT['brass'], n=4, mtx=Matrix.Translation(p0) @ d.to_track_quat('Z', 'Y').to_matrix().to_4x4())
        k.lathe([(0, .12), (.07, .13), (.075, .14), (0, .135)], MAT['brass'], n=20, mtx=TRS((sx * .2, 0, 0)))
    o = k.build('Scales'); o.location = (-1.42, 1.25, top); o.rotation_euler = (0, 0, .3)
    # a rack of small corked vials
    k = Kit()
    k.box(-.16, .16, -.04, .04, 0, .03, ROOM['benchv']); k.box(-.16, .16, -.04, .04, .09, .105, ROOM['benchv'])
    fills = [JAR_FILL[0], JAR_FILL[1], JAR_FILL[3], JAR_FILL[5], JAR_FILL[2]]
    for i in range(5):
        x = -.12 + i * .06
        k.lathe([(0, .01), (.014, .01), (.014, .15), (.01, .16), (0, .16)], ROOM['clear'], n=12, mtx=TRS((x, 0, 0)))
        k.lathe([(0, .012), (.012, .012), (.012, .07 + i % 3 * .02), (0, .07 + i % 3 * .02)], fills[i], n=10, mtx=TRS((x, 0, 0)))
        k.lathe([(0, .15), (.011, .15), (.012, .18), (0, .18)], ROOM['cork'], n=8, mtx=TRS((x, 0, 0)))
    k.build('Vial rack').location = (-.55, 1.58, top)
    # holly sprigs and a sprig of pine on the bench
    holly((-.7, .45, top), 0.4); holly((1.35, .25, top), 2.1); holly((-1.55, 1.0, top), 1.2)
    # a chopping board with roots and a little knife on the right
    k = Kit()
    k.box(-.2, .2, -.13, .13, 0, .025, ROOM['benchv'])
    for i in range(6):
        k.lathe([(0, 0), (.018, 0), (.018, .006), (0, .006)], ROOM['root'], n=10, mtx=TRS((-.1 + i * .035, R.uniform(-.05, .05), .025), (0, 0, 0), (1, 1, 1)))
    k.lathe([(0, 0), (.02, .02), (.016, .18), (0, .2)], ROOM['root'], n=8, mtx=TRS((.08, .02, .04), (math.radians(90), 0, .9)))
    k.box(-.005, .005, -.005, .1, 0, .004, MAT['pewter'], TRS((-.05, -.02, .027), (0, 0, -.6)))
    k.box(-.009, .009, -.1, -.005, -.004, .012, MAT['oak'], TRS((-.05, -.02, .027), (0, 0, -.6)))
    k.build('Chopping board').location = (1.38, .95, top)
    # a stack of books on the right, and two red candles in holders at the back corners of the bench
    k = Kit(); zz = 0
    for i in range(4):
        w_, h_ = R.uniform(.2, .26), R.uniform(.035, .055)
        mtx = TRS((0, 0, zz), (0, 0, R.uniform(-.2, .2)))
        k.box(-w_ / 2, w_ / 2, -.14, .14, 0, h_, ROOM['books'][(i + 2) % 6], mtx)
        k.box(-w_ / 2 + .008, w_ / 2 + .002, -.135, .135, .004, h_ - .004, ROOM['pages'], mtx)
        zz += h_
    k.build('Book stack').location = (1.55, 1.48, top)
    # a copper measuring scoop, a leather pouch of salts, a pinecone on a sprig of pine
    copper = metal('Copper', (.8, .38, .2), .3, .1, (.25, .12, .06))
    k = Kit()
    k.lathe([(0, 0), (.05, .004), (.06, .03), (.058, .05), (.052, .05), (.05, .034), (0, .008)], copper, n=20)
    k.lathe([(0, 0), (.008, 0), (.008, .16), (0, .16)], ROOM['benchv'], n=8, mtx=TRS((.05, 0, .035), (0, math.radians(80), 0)))
    o = k.build('Scoop'); o.location = (1.45, .3, top); o.rotation_euler = (0, 0, 2.6)
    k = Kit()
    k.lathe([(0, 0), (.07, .01), (.085, .05), (.07, .1), (.03, .12), (.035, .15), (.05, .17), (0, .16)], mat('Leather', (.12, .06, .03), .6, sheen=.4), n=16, mtx=TRS((0, 0, 0), (0, 0, 0), (1, .85, 1)))
    k.lathe([(.032, .115), (.036, .115), (.036, .125), (.032, .125)], ROOM['twine'], n=12)
    k.build('Pouch').location = (1.62, .62, top)
    k = Kit()
    for i in range(30):
        t = i / 30; a = i * 2.4; rr = .03 * math.sin(math.pi * (t * .9 + .05))
        k.lathe(ball(.012, 3), mat('Pinecone', (.12, .06, .03), .7) if i == 0 else bpy.data.materials['Pinecone'], n=6, mtx=TRS((math.cos(a) * rr, math.sin(a) * rr, t * .09), (.6 * math.cos(a), .6 * math.sin(a), 0), (1, 1, .6)))
    o = k.build('Pinecone'); o.location = (-.45, .3, top + .03); o.rotation_euler = (math.radians(90), 0, .7)
    red_candle('Bench candle left', (-1.6, 1.62, top), .22)
    red_candle('Bench candle right', (1.22, 1.6, top), .19)
    red_candle('Bench candle right 2', (1.33, 1.66, top), .13)
    # a little slate under the spoon's bowl
    # a bundle of cinnamon sticks tied with red ribbon
    k = Kit()
    for i in range(7):
        a = i * 2 * math.pi / 7
        k.lathe([(0, 0), (.009, 0), (.009, .2), (0, .2)], ROOM['root'], n=6, mtx=TRS((math.cos(a) * .012, math.sin(a) * .012, 0)))
    k.lathe([(.024, .09), (.026, .09), (.026, .11), (.024, .11)], ROOM['wax_red'], n=12)
    o = k.build('Cinnamon'); o.location = (-.95, 1.0, top + .012); o.rotation_euler = (0, math.radians(90), .4)

def holly(loc, rot=0.0):
    k = Kit()
    for j in range(5):
        a = rot + j * 1.25
        k.add([(0, -.012, 0), (.04, -.022, .003), (.065, -.01, .0), (.085, 0, .004), (.065, .01, 0), (.04, .022, .003), (0, .012, 0)], [(0, 1, 2, 3, 4, 5, 6)], MAT['holly'], TRS((math.cos(a) * .015, math.sin(a) * .015, .006 + j * .002), (R.uniform(-.25, .25), R.uniform(-.25, .25), a)))
    for j in range(4):
        k.lathe(ball(.011, 4), MAT['berry'], n=8, mtx=TRS((R.uniform(-.015, .015), R.uniform(-.015, .015), .016)))
    k.build('Holly').location = loc

def jar(k, x, y, z, h, r, glass_, fill, lid='cork', fill_k=.7):
    k.lathe([(0, 0), (r, 0), (r + .004, .01), (r + .004, h * .82), (r * .7, h * .9), (r * .62, h), (0, h)], glass_, n=18, mtx=TRS((x, y, z)))
    k.lathe([(0, .006), (r - .006, .006), (r - .006, h * fill_k), (0, h * fill_k)], fill, n=14, mtx=TRS((x, y, z)))
    lm = ROOM['cork'] if lid == 'cork' else (ROOM['sealwax'] if lid == 'wax' else MAT['pewter'])
    k.lathe([(0, h - .005), (r * .66, h - .005), (r * .66, h + .025), (r * .5, h + .03), (0, h + .03)], lm, n=12, mtx=TRS((x, y, z)))
    if R.random() < .6:
        k.box(-r * .7, r * .7, -.001, .001, h * .3, h * .55, ROOM['parch'], TRS((x, y - r - .004, z)))

def left_bay():
    """Nettlewort's dresser of jars against the far wall, the little window over it, herbs drying from a beam, a candle
    stand of red candles, a small fir in a tub with red bows, a barrel and sacks."""
    x0, x1 = -4.2, -1.95; y = YB - .45
    k = Kit()
    k.box(x0, x1, y, YB, 0, .85, ROOM['cabv'])
    k.box(x0 - .03, x1 + .03, y - .04, YB, .85, .9, ROOM['cab'])
    for s, z in enumerate((1.25, 1.62)):
        k.box(x0, x1, YB - .3, YB, z - .03, z, ROOM['cab'])
    for xx in (x0, x1, (x0 + x1) / 2):
        k.box(xx - .025, xx + .025, YB - .3, YB, .9, 1.65, ROOM['cabv'])
    for j in range(3):
        xa = x0 + .05 + j * (x1 - x0 - .1) / 3
        k.box(xa + .02, xa + (x1 - x0 - .1) / 3 - .02, y - .015, y, .1, .78, ROOM['cab'])
        k.lathe([(0, 0), (.015, 0), (.015, .012), (0, .016)], MAT['brass'], n=8, mtx=TRS((xa + (x1 - x0 - .1) / 6, y - .015, .55), (math.radians(90), 0, 0)))
    k.build('Dresser')
    jk = Kit()
    glasses = [ROOM['clear'], ROOM['green_glass'], ROOM['amber_glass'], ROOM['blue_glass']]
    for z in (.9, 1.25, 1.62):
        x = x0 + .1
        while x < x1 - .12:
            h = R.uniform(.12, .26); r = R.uniform(.045, .075)
            if z > 1 and abs(x - (x0 + x1) / 2) < .08: x += .1; continue
            jar(jk, x + r, YB - .16, z, h, r, R.choice(glasses), R.choice(JAR_FILL), R.choice(('cork', 'wax', 'pewter')))
            x += 2 * r + R.uniform(.02, .07)
    jk.build('Dresser jars')
    # the beam with herbs drying
    block('Herb beam', x0, -1.7, YB - 1.3, YB - 1.18, 2.42, 2.54, MAT['oakx'])
    hk = Kit()
    for i in range(9):
        x = x0 + .2 + i * .26 + R.uniform(-.04, .04); ln = R.uniform(.28, .45)
        hm = R.choice(ROOM['herbs'])
        hk.lathe([(0, 0), (.012, 0), (.012, .04), (0, .04)], ROOM['twine'], n=6, mtx=TRS((x, YB - 1.24, 2.38)))
        for j in range(9):
            a = j * 2 * math.pi / 9
            hk.lathe([(0, 0), (.02, .05), (.012, ln * .7), (0, ln)], hm, n=5, mtx=TRS((x + math.cos(a) * .02, YB - 1.24 + math.sin(a) * .02, 2.4), (math.radians(180 + R.uniform(-12, 12)), math.radians(R.uniform(-12, 12)), 0)))
    hk.build('Drying herbs')
    # candle stand: a tall wrought-iron stand with five red candles
    k = Kit()
    k.lathe([(0, 0), (.18, 0), (.18, .03), (.04, .06), (.02, .1), (.018, 1.35), (0, 1.35)], MAT['iron'], n=16)
    p0 = Vector((-2.25, 3.25, 0))
    tips = []
    for i in range(5):
        a = i * 2 * math.pi / 5 + .3; rr = .22 if i else 0
        cx, cy = math.cos(a) * rr, math.sin(a) * rr
        zz = 1.35 + (.1 if i == 0 else 0)
        if i:
            k.box(-.008, rr, -.008, .008, -.008, .008, MAT['iron'], TRS((0, 0, 1.3), (0, 0, a)))
            k.lathe([(0, 1.3), (.008, 1.3), (.008, zz), (0, zz)], MAT['iron'], n=6, mtx=TRS((cx, cy, 0)))
        k.lathe([(0, zz), (.04, zz), (.04, zz + .012), (0, zz + .012)], MAT['iron'], n=12, mtx=TRS((cx, cy, 0)))
        tips.append((cx, cy, zz + .012))
    o = k.build('Candle stand'); o.location = p0
    for i, (cx, cy, zz) in enumerate(tips):
        red_candle(f'Stand candle {i}', (p0.x + cx, p0.y + cy, zz), R.uniform(.14, .24), holder=False)
    # a small fir in a tub, red bows and gold baubles
    H.LIGHTS['tree'] = []
    H.tree('Bay tree', -3.55, 3.55, .38, 1.5, .55, 30, 12, star=True, light=18)
    for o_ in H.LIGHTS['tree']:
        lamp(o_, 'warm'); o_.data.energy *= .4
    tub = Kit(); tub.lathe([(0, 0), (.3, 0), (.34, .38), (0, .38)], MAT['oak'], n=20); tub.lathe([(.31, .06), (.33, .06), (.345, .33), (.36, .36), (.33, .36)], MAT['iron'], n=20)
    tub.build('Tree tub').location = (-3.55, 3.55, 0)
    # a barrel and a couple of sacks
    k = Kit()
    k.lathe([(0, 0), (.3, 0), (.34, .2), (.36, .45), (.34, .7), (.3, .9), (0, .9)], MAT['oak'], n=24)
    for z in (.1, .32, .58, .8):
        rr = .3 + .06 * math.sin(math.pi * z / .9)
        k.lathe([(rr, z), (rr + .006, z), (rr + .006, z + .04), (rr, z + .04)], MAT['iron'], n=24)
    k.build('Barrel').location = (-2.55, 2.55, 0)
    k = Kit()
    for i, (x, y_, s) in enumerate(((-3.0, 2.75, 1.0), (-2.85, 2.35, .8))):
        k.lathe([(0, 0), (.22, .02), (.26, .2), (.22, .42), (.08, .5), (.05, .58), (0, .6)], mat('Sacking', (.28, .22, .14), .95, sheen=.5), n=14, mtx=TRS((x, y_, 0), (0, 0, i), (s, s * .85, s)))
    k.build('Sacks')
    lamp(point_light('Left bay glow', (-2.5, 3.0, 1.5), 12, (1, .55, .25), .3), 'warm')

def right_bay():
    """Professor Nettlewort's corner: a blackboard on the far wall with today's recipe in chalk, her lectern, a hanging
    iron lantern, a shelf of cauldrons, a wreath."""
    x0, x1, z0, z1 = 2.0, 3.7, .95, 2.08
    y = YB - .04
    mesh_from('Blackboard', [(x0, y, z0), (x1, y, z0), (x1, y, z1), (x0, y, z1)], [(3, 2, 1, 0)]).data.materials.append(ROOM['board'])
    k = Kit(); f = .06
    k.box(x0 - f, x1 + f, y - .04, y, z1, z1 + f, ROOM['cabv']); k.box(x0 - f, x1 + f, y - .04, y, z0 - f, z0, ROOM['cabv'])
    k.box(x0 - f, x0, y - .04, y, z0, z1, ROOM['cabv']); k.box(x1, x1 + f, y - .04, y, z0, z1, ROOM['cabv'])
    k.box(x0 - f - .03, x1 + f + .03, y - .14, y, z0 - f - .03, z0 - f, ROOM['cabv'])
    k.build('Blackboard frame')
    # chalk: a recipe drawn as diagrams (a cauldron, arrows round it, a column of strokes for the steps), no words
    ck = Kit(); cm = ROOM['chalk']
    def stroke(p0, p1, w=.006):
        d = Vector(p1) - Vector(p0); ln = d.length; ang = math.atan2(d.y, d.x)
        ck.box(0, ln, -w / 2, w / 2, 0, .001, cm, Matrix.Translation((x0 + p0[0], y - .002, z0 + p0[1])) @ Matrix.Rotation(math.radians(-90), 4, 'X').inverted() @ Matrix.Rotation(ang, 4, 'Z'))
    def circle(cx, cz, r, a0=0, a1=2 * math.pi, n=24):
        pts = [(cx + r * math.cos(a0 + (a1 - a0) * i / n), cz + r * math.sin(a0 + (a1 - a0) * i / n)) for i in range(n + 1)]
        for p, q in zip(pts, pts[1:]): stroke(p, q)
    circle(.35, .55, .2, math.pi, 2 * math.pi); stroke((.15, .55), (.55, .55))
    circle(.35, .55, .3, .3, 2.6, 16)
    stroke((.62, .72), (.68, .78)); stroke((.62, .72), (.7, .7))
    for i in range(6):
        zz = .95 - i * .14
        stroke((.85, zz), (.85 + R.uniform(.35, .7), zz + R.uniform(-.01, .01)))
        circle(.8, zz, .018)
    stroke((.1, 1.0), (.6, 1.02)); stroke((.12, .93), (.45, .93))
    ck.build('Chalk recipe')
    # the wreath over the blackboard
    H.SPRIG = H.SPRIG or H.sprig_kit()
    wk = H.wreath_kit(.2); src = wk.build('Wreath mesh', False)
    put(src, 'Board wreath', ((x0 + x1) / 2, y - .08, z1 + .3))
    # the lectern, turned a little toward the room, a big book open on it
    k = Kit()
    k.lathe([(0, 0), (.25, 0), (.25, .05), (.06, .08), (.05, 1.0), (.08, 1.04), (0, 1.04)], ROOM['cabv'], n=16)
    k.box(-.3, .3, -.22, .22, 1.04, 1.09, ROOM['cab'], TRS((0, 0, 0), (math.radians(-22), 0, 0)))
    k.box(-.28, .28, -.2, .2, 1.1, 1.13, ROOM['pages'], TRS((0, 0, 0), (math.radians(-22), 0, 0)))
    k.box(-.005, .005, -.2, .2, 1.1, 1.135, ROOM['books'][1], TRS((0, 0, 0), (math.radians(-22), 0, 0)))
    o = k.build('Lectern'); o.location = (2.55, 3.55, 0); o.rotation_euler = (0, 0, math.radians(200))
    # a hanging lantern
    k = Kit()
    lg = H.lantern_glass()
    k.lathe([(0, 0), (.08, 0), (.09, .02), (.07, .03), (0, .03)], MAT['iron'], n=4)
    k.lathe([(.075, .03), (.075, .26)], lg, n=4)
    for j in range(4):
        a = j * math.pi / 2 + math.pi / 4
        k.box(-.008, .008, -.008, .008, .02, .27, MAT['iron'], TRS((math.cos(a) * .105, math.sin(a) * .105, 0)))
    k.lathe([(0, .26), (.1, .26), (.05, .34), (0, .36)], MAT['iron'], n=4)
    k.lathe([(0, .03), (.025, .03), (.025, .12), (0, .12)], MAT['wax'], n=10)
    k.lathe([(0, 0), (.01, .011), (.01, .026), (.004, .05), (0, .06)], MAT['candle_flame'], loc=(0, 0, .125), n=8)
    k.lathe([(0, .36), (.004, .36), (.004, CEIL - 2.05), (0, CEIL - 2.05)], MAT['iron'], n=4)
    o = k.build('Bay lantern'); o.location = (2.35, 3.25, 2.05)
    CANDLES.append(Vector((2.35, 3.25, 2.05 + .15)))
    lamp(point_light('Bay lantern light', (2.35, 3.25, 2.22), 35, (1, .58, .26), .05), 'warm')
    # spare cauldrons on a low shelf by the side wall, and a crate
    k = Kit()
    k.box(3.5, 4.45, 2.4, 3.6, .55, .6, ROOM['cab'])
    for sx in (3.55, 4.4):
        k.box(sx - .03, sx + .03, 2.4, 3.6, 0, .55, ROOM['cabv'])
    k.build('Low shelf')
    for i, (yy, s) in enumerate(((2.7, .55), (3.3, .45))):
        ck_ = Kit(); ck_.lathe([(0, .06)] + PROFILE[1:] + [(.33, .5)], ROOM['caul'], n=24)
        o = ck_.build(f'Spare cauldron {i}'); o.location = (4.0, yy, .6); o.scale = (s, s, s)
    k = Kit(); k.box(-.3, .3, -.25, .25, 0, .45, ROOM['benchv'])
    for z in (.05, .38): k.box(-.305, .305, -.255, .255, z, z + .04, ROOM['bench'])
    o = k.build('Crate'); o.location = (3.3, 2.0, 0); o.rotation_euler = (0, 0, .3)
    lamp(point_light('Right bay glow', (2.7, 3.7, 1.45), 40, (1, .6, .3), .3), 'warm')

def lights():
    lamp(rect_light('Room fill', (0, -2.2, 3.2), (66, 0, 0), 5.0, 1.6, 45, (1, .6, .34)), 'warm')
    lamp(rect_light('Bench key', (-1.3, .0, 2.9), (14, -26, 0), 1.2, .8, 40, (1, .62, .34)), 'warm')
    lamp(rect_light('Shelf wash', (0, 1.0, 3.0), (-30, 0, 0), 3.2, .3, 14, (1, .62, .36)), 'warm')
    lamp(rect_light('Cold fill', (0, 1.0, 3.3), (0, 0, 0), 6.0, 3.0, 10, (.45, .58, 1.0)), 'moon')

def haze(density=.004):
    o = block('Room air', -XW + .02, XW - .02, YF + .02, WALL_Y0 - .05, .02, CEIL - .1, mat('Air', (1, 1, 1), 1))
    m, out = bare('Room air')
    pv = N(m, 'ShaderNodeVolumePrincipled'); pv.inputs['Density'].default_value = density
    pv.inputs['Anisotropy'].default_value = .5; pv.inputs['Color'].default_value = (.9, .95, 1, 1)
    L(m, pv.outputs[0], out.inputs['Volume'])
    assign(o, m); o.visible_shadow = False

# ---------- light passes ----------
def only(group):
    """Everything dark but one group of lights (and what glows with it)."""
    for o in bpy.data.objects:
        if o.type == 'LIGHT' and o.get('grp', '') != group: o.data.energy = 0
    for sock, g in GLOW:
        if g != group and not sock.is_linked: sock.default_value = 0
    w = S.world.node_tree
    for nd in w.nodes:
        if nd.type == 'BACKGROUND':
            for l_ in list(w.links):
                if l_.to_socket == nd.inputs['Strength']: w.links.remove(l_)
            nd.inputs['Strength'].default_value = 0
    if group == 'fire':
        P(ROOM['coals']).inputs['Emission Strength'].default_value = ROOM['coals']['glow']
    if group == 'glow':
        P(ROOM['brew']).inputs['Emission Strength'].default_value = ROOM['brew']['glow']
        for o in bpy.data.objects:
            if o.get('grp') == 'glow': o.data.energy = 14 if 'high' not in o.name else 30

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
    for name, v in (('Threshold', 1.0), ('Strength', float(A.get('glare', .6))), ('Size', .7), ('Saturation', 1.0)):
        if name in gl.inputs: gl.inputs[name].default_value = v
    nt.links.new(rl.outputs['Image'], gl.inputs['Image'])
    last = gl.outputs['Image']
    if vignette:
        el = nt.nodes.new('CompositorNodeEllipseMask')
        el.inputs['Size'].default_value = (1.3, 1.2); el.inputs['Position'].default_value = (.5, .5)
        bl = nt.nodes.new('CompositorNodeBlur'); bl.inputs['Size'].default_value = (300, 300)
        nt.links.new(el.outputs['Mask'], bl.inputs['Image'])
        vm = nt.nodes.new('ShaderNodeMapRange'); vm.inputs['To Min'].default_value = .62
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
    cam.data.clip_start = .05; cam.data.clip_end = 3000
    S.camera = cam
    return cam

def screen(cam, p):
    from bpy_extras.object_utils import world_to_camera_view
    q = world_to_camera_view(S, cam, Vector(p)); return [round(q.x, 4), round(1 - q.y, 4)]

def notes(cam, lights_):
    S.render.resolution_x, S.render.resolution_y = 1920, 1080
    bpy.context.view_layer.update()
    yg = WIN['glass']
    wins = [[screen(cam, (a, yg, SILL)), screen(cam, (b, yg, SILL)), screen(cam, (b, yg, WIN['top'])), screen(cam, (a, yg, WIN['top']))] for a, b in lights_]
    sw = SIDE_WIN
    gp = [(-sw['w'], sw['sill']), (sw['w'], sw['sill'])] + arch_pts(sw['w'], sw['ra'], sw['spring'])[::-1]
    wins.append([screen(cam, (sw['x'] + u, YB + .5, z)) for u, z in gp])
    bz = CAUL.z + BREW_Z
    fire = [screen(cam, CAUL + Vector((math.sin(a) * .47, -math.cos(a) * .47, .03))) for a in (-.85, -.42, 0, .42, .85)]
    return {
        'size': [1920, 1080], 'fov': CAM['fov'],
        'windows': wins,
        'cauldron': screen(cam, CAUL + Vector((0, 0, .5))),
        'brew': [screen(cam, CAUL + Vector((math.cos(a) * .35, math.sin(a) * .35, BREW_Z))) for a in [i * math.pi / 12 for i in range(24)]],
        'fire': fire,
        'fireTop': screen(cam, CAUL + Vector((0, -.47, .45))),
        'steam': screen(cam, CAUL + Vector((0, 0, .62))),
        'candles': [screen(cam, p) for p in CANDLES],
        'lowShelf': [screen(cam, (-1.25, 2.0, CAB['top'])), screen(cam, (1.25, 2.0, CAB['top']))],
        'highShelf': [screen(cam, (-1.25, HIGH_Y, SILL)), screen(cam, (1.25, HIGH_Y, SILL))],
        'spoon': screen(cam, SPOON),
    }

def build():
    H.SPRIG = H.sprig_kit()
    for Lf in (.4, .7, 1.0):
        H.FRONDS[Lf] = H.frond_kit(Lf, MAT['needles']).build(f'Fir frond {Lf}', False)
    world_sky(); outside()
    shell(); lights_ = middle_wall()
    bench(); cauldron(); cabinet(); sill_dressing(); bench_dressing()
    left_bay(); right_bay(); lights()
    if float(A.get('air', .006)) > 0: haze(float(A.get('air', .006)))
    return build_camera(), lights_

GLASS = glass_mat('High window glass', (5.0, 3.0), 1.35, WIN['top'] - SILL, .1, .6)
GLASS_SIDE = glass_mat('Side window glass', (5.0, 3.0), SIDE_WIN['w'], 1.0, .1, .7)
for g_ in (GLASS, GLASS_SIDE):
    for nd in g_.node_tree.nodes:
        if nd.type == 'EMISSION': glowing(nd.inputs['Strength'], None)

def main():
    cam, lights_ = build()
    if PASS: only(PASS)
    else: base_state()
    post(vignette=not PASS)
    if A.get('mute'):
        for grp in A['mute'].split(','):
            for o in bpy.data.objects:
                if o.type == 'LIGHT' and o.get('grp', '') == grp: o.data.energy = 0
    if A.get('probe'):                                     # --probe x,y;x,y: what the camera sees at those points of the picture
        dg = bpy.context.evaluated_depsgraph_get()
        fr = [cam.matrix_world @ v for v in cam.data.view_frame(scene=S)]     # tr, br, bl, tl
        for pt in A['probe'].split(';'):
            px, py = [float(v) for v in pt.split(',')]
            top = fr[3].lerp(fr[0], px); bot = fr[2].lerp(fr[1], px); tgt = top.lerp(bot, py)
            o_ = cam.matrix_world.translation; d = (tgt - o_).normalized()
            for _k in range(4):
                hit, loc, nrm, idx, ob, _ = S.ray_cast(dg, o_, d)
                if not hit or ob.name != 'Room air': break
                o_ = loc + d * .001
            print('PROBE', pt, ob.name if hit else None, tuple(round(v, 2) for v in loc) if hit else '')
    info = notes(cam, lights_)
    print('NOTES', json.dumps(info))
    if A.get('save') and STILL:
        with open(os.path.join(HERE, '..', 'media', 'dungeon.json'), 'w') as f: json.dump(info, f)
    finish('dungeon' if STILL else f'dungeon-{PIECE}', (1, 1), (1920, 1080), preview_frame=1)

main()
