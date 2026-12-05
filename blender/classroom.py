"""Professor Quillby's Charms classroom, high in the Charms Tower, on a snowy night in Yuletide.

A still that the game lays its live pieces over (the feather, the brazier's flame, the wand in your hand, the
chalk on the board), plus light passes it adds on top, and a short film of the chest on the desk opening.
Built from nothing in code, from the Great Hall's materials and kits (blender/hall.py, imported for its parts).

    classroom         1920 x 1080 still, opaque: the room as the player sees it, sitting at the desk. The brazier
                      is cold, the chest is shut, and the feather is left off the desk (the game draws it)
    classroom-fire    light pass: only the brazier's fire (the coals glowing and the light they throw). The game
                      adds it over the still ('screen'), brighter as the fire grows
    classroom-lumos   light pass: only the Candelume charm's light, a bright orb just above the desk
    classroom-blaze   light pass: only the fire when the pile of marking beside the brazier catches
    classroom-chest   a film, frames 1-100 at 30 fps, cropped to the chest: the lock springs, the lid opens on a
                      golden glow, holds, and shuts again. Same light as the still, so it sits on it seamlessly

    blender -b --factory-startup -P blender/classroom.py -- --piece classroom --save     (out/classroom.blend, media/classroom.json)
    blender -b --factory-startup -P blender/classroom.py -- --piece fire --save          (out/classroom-fire.blend)
    ...  --piece lumos | blaze | chest
    blender -b --factory-startup -P blender/classroom.py -- --piece classroom --preview p.png [--pct 50 --samples 48]

The camera is the game's: the classroom stage in js/world.js stands at (0, 1.6, 1.4) looking at (0, 1.38, -5)
(three.js, y up) with a 58 degree vertical field of view; here that is (0, -1.4, 1.6) looking at (0, 5, 1.38), z up.
So anything the game draws in its own 3D (the feather, the wand) lands exactly on the picture. --save writes where
the windows, the brazier, the marking and the chest are on screen to media/classroom.json.

Everything is original: no floating candles, no film's classroom copied. The layout is the game's own: the slate
board on the back wall, a tall window either side of it, the desk in front of you with the feather, the chest and the
brazier, the tree with presents on the right.
"""
import os, sys, math, random, json
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import hall as H
from hall import Kit, MAT, N, L, M, P, mixc, map_r, ramp, bare, emit, wood, metal, block, prism, arch_pts, arch_z, \
    lathe_geo, ball, TRS, put, point_light, rect_light, glass_mat, needles_mat, lin, obj_coords, bump_from, flame_mat
from lib import *
import bpy
from mathutils import Vector, Matrix, Euler

A = H.A
PIECE = A.get('piece', 'classroom')
if PIECE.startswith('classroom-'): PIECE = PIECE[len('classroom-'):]
if PIECE == 'classroom': PIECE = 'still'
STILL, CHEST, OWLF = PIECE == 'still', PIECE == 'chest', PIECE == 'owl'
PASS = PIECE if PIECE in ('fire', 'lumos', 'blaze', 'secret') else None
R = random.Random(1225)
S = bpy.context.scene
S.render.film_transparent = False
S.render.use_motion_blur = False
c = S.cycles
c.samples = int(A.get('scene_samples', 256 if PIECE in ('still', 'empty') else (96 if CHEST else 128 if PIECE in ('owl', 'items') else 160)))
c.adaptive_threshold = .015 if PIECE in ('still', 'empty') else .03
c.max_bounces = 6; c.diffuse_bounces = 3; c.glossy_bounces = 3; c.transmission_bounces = 4
c.sample_clamp_indirect = 6.0
S.render.use_persistent_data = CHEST or OWLF
S.view_settings.exposure = float(A.get('exposure', 0.35))

# ---------- the plan (metres, z up; y runs from the player toward the board) ----------
XW = 5.0                 # half the room's width
YB = 6.25                # the back wall's face
YF = -3.3                # the wall behind the player
CEIL = 5.4
BOARD = dict(x=2.95, z0=.52, z1=3.9, y=6.17)
WIN_X, WIN_W, WIN_RA, WIN_SILL, WIN_SPRING = 4.15, .62, .95, 1.0, 3.55
DESK = dict(y=.6, d=.8, w=3.0, top=.92)
CHEST_AT = Vector((0, .62, DESK['top']))
BRAZIER_AT = Vector((.85, .58, DESK['top']))
FEATHER_AT = Vector((-.85, .55, DESK['top']))
PAPERS_AT = Vector((1.27, .5, DESK['top']))
ORB_AT = Vector((0, -.2, 1.9))
TREE_AT = (4.4, 3.4)
CAM = dict(loc=(0, -1.4, 1.6), target=(0, 5, 1.38), fov=58.0)

# ---------- a registry of what glows, so a light pass can switch everything else off ----------
GLOW = []                # (socket, base value, pass name or None)
def glowing(sock, group=None):
    GLOW.append((sock, sock.default_value, group)); return sock
def lamp(o, group=None):
    o['grp'] = group or ''; return o

# ---------- materials of the room ----------
def planks():
    """Oak floorboards: long boards, each a shade different, a waxed shine."""
    m = mat('Floorboards', (.09, .05, .028), .35, coat=.25, coat_roughness=.25)
    b = N(m, 'ShaderNodeTexBrick'); b.offset = .43
    b.inputs['Color1'].default_value = (.1, .056, .03, 1); b.inputs['Color2'].default_value = (.07, .04, .022, 1)
    b.inputs['Mortar'].default_value = (.015, .009, .005, 1)
    b.inputs['Scale'].default_value = 1.0; b.inputs['Mortar Size'].default_value = .004
    b.inputs['Brick Width'].default_value = 2.2; b.inputs['Row Height'].default_value = .16
    tc = N(m, 'ShaderNodeTexCoord'); mp = N(m, 'ShaderNodeMapping'); mp.inputs['Rotation'].default_value = (0, 0, math.radians(90))
    L(m, tc.outputs['Object'], mp.inputs['Vector']); L(m, mp.outputs['Vector'], b.inputs['Vector'])
    gm = N(m, 'ShaderNodeMapping'); gm.inputs['Scale'].default_value = (14, 1, 14); L(m, tc.outputs['Object'], gm.inputs['Vector'])
    gr = N(m, 'ShaderNodeTexNoise', Scale=3.0, Detail=10.0, Roughness=.6); L(m, gm.outputs['Vector'], gr.inputs['Vector'])
    col = mixc(m, map_r(m, gr.outputs['Fac'], .35, .7, 0, .5), b.outputs['Color'], (.04, .022, .012))
    L(m, col, P(m).inputs['Base Color'])
    bump_from(m, M(m, 'ADD', M(m, 'MULTIPLY', b.outputs['Fac'], 1.0), M(m, 'MULTIPLY', gr.outputs['Fac'], .2)), .25, .004)
    return m

def slate():
    """The board: dark green-black slate, clouded with the ghosts of a thousand wiped-off charms."""
    m = mat('Slate', (.012, .017, .015), .7)
    tc = obj_coords(m)
    nz = N(m, 'ShaderNodeTexNoise', Scale=2.2, Detail=6.0, Roughness=.55); L(m, tc, nz.inputs['Vector'])
    sm = N(m, 'ShaderNodeMapping'); sm.inputs['Scale'].default_value = (1.0, 1.0, 6.0); L(m, tc, sm.inputs['Vector'])
    swipe = N(m, 'ShaderNodeTexNoise', Scale=1.6, Detail=3.0, Distortion=2.5); L(m, sm.outputs['Vector'], swipe.inputs['Vector'])
    k = M(m, 'MULTIPLY', map_r(m, nz.outputs['Fac'], .45, .75, 0, 1), map_r(m, swipe.outputs['Fac'], .4, .7, .2, 1))
    L(m, mixc(m, k, (.011, .016, .014), (.06, .07, .066)), P(m).inputs['Base Color'])
    fine = N(m, 'ShaderNodeTexNoise', Scale=160.0, Detail=4.0); L(m, tc, fine.inputs['Vector'])
    bump_from(m, fine.outputs['Fac'], .08, .002)
    return m

def parchment(name='Parchment', base=(.62, .5, .32)):
    m = mat(name, base, .75, sheen=.3, subsurface=.05)
    nz = N(m, 'ShaderNodeTexNoise', Scale=9.0, Detail=8.0); L(m, obj_coords(m), nz.inputs['Vector'])
    L(m, mixc(m, map_r(m, nz.outputs['Fac'], .4, .75, 0, .6), base, (base[0] * .62, base[1] * .5, base[2] * .35)), P(m).inputs['Base Color'])
    return m

def cloth(name, col, rough=.85, sheen=.8):
    m = mat(name, col, rough, sheen=sheen, sheen_roughness=.4)
    nz = N(m, 'ShaderNodeTexNoise', Scale=300.0, Detail=3.0); L(m, obj_coords(m), nz.inputs['Vector'])
    bump_from(m, nz.outputs['Fac'], .25, .003)
    return m

def rug():
    """A red wool rug with a gold border and a row of diamonds down the middle."""
    m = mat('Rug', (.2, .015, .02), .9, sheen=.25, sheen_roughness=.5, sheen_tint=(.6, .2, .15))
    tc = N(m, 'ShaderNodeTexCoord'); sep = N(m, 'ShaderNodeSeparateXYZ'); L(m, tc.outputs['UV'], sep.inputs[0])
    u, v = sep.outputs['X'], sep.outputs['Y']
    du = M(m, 'ABSOLUTE', M(m, 'SUBTRACT', u, .5)); dv = M(m, 'ABSOLUTE', M(m, 'SUBTRACT', v, .5))
    edge = M(m, 'MAXIMUM', M(m, 'GREATER_THAN', du, .43), M(m, 'GREATER_THAN', dv, .45))
    inner = M(m, 'MAXIMUM', M(m, 'GREATER_THAN', du, .39), M(m, 'GREATER_THAN', dv, .42))
    band = M(m, 'SUBTRACT', inner, edge)
    dia = M(m, 'LESS_THAN', M(m, 'ADD', M(m, 'MULTIPLY', du, 3.4), M(m, 'ABSOLUTE', M(m, 'SUBTRACT', M(m, 'FRACT', M(m, 'MULTIPLY', v, 4.0)), .5))), .42)
    col = mixc(m, band, (.2, .015, .02), (.55, .34, .08))
    col = mixc(m, edge, col, (.05, .01, .012))
    col = mixc(m, dia, col, (.42, .22, .05))
    L(m, col, P(m).inputs['Base Color'])
    nz = N(m, 'ShaderNodeTexNoise', Scale=400.0, Detail=2.0); L(m, tc.outputs['Object'], nz.inputs['Vector'])
    bump_from(m, nz.outputs['Fac'], .35, .003)
    return m

def ember_mat():
    """Coals: black and ashy when cold; when the fire is lit, orange light breathes through the cracks."""
    m = mat('Coals', (.02, .017, .015), .9)
    tc = obj_coords(m)
    vo = N(m, 'ShaderNodeTexVoronoi'); vo.inputs['Scale'].default_value = 26.0; L(m, tc, vo.inputs['Vector'])
    cracks = map_r(m, vo.outputs['Distance'], .0, .22, 1, 0)
    L(m, ramp(m, cracks, [(0, (0, 0, 0)), (.5, (.9, .18, .02)), (1, (1, .55, .15))]), P(m).inputs['Emission Color'])
    glowing(P(m).inputs['Emission Strength'], 'fire').default_value = 0.0
    m['fire_glow'] = 9.0
    return m

def chalk_mat():
    return mat('Chalk', (.86, .84, .78), .9)

ROOM = dict(
    floor=planks(), slate=slate(), parch=parchment(), parch2=parchment('Old parchment', (.52, .4, .24)), rug=rug(),
    panel=wood('Panel oak', (.06, .034, .019), 'Z', .45, .2, 2.5),
    desk=wood('Desk oak', (.11, .06, .03), 'X', .32, .5, 2.0),
    deskv=wood('Desk oak (upright)', (.09, .05, .026), 'Z', .4, .3, 2.0),
    chestwood=wood('Chest walnut', (.06, .028, .014), 'X', .38, .4, 4.0),
    books=[mat(f'Binding {i}', col, .6, sheen=.3) for i, col in enumerate(
        [(.2, .02, .02), (.03, .07, .16), (.05, .11, .04), (.18, .1, .02), (.12, .03, .1), (.06, .05, .04), (.25, .16, .05)])],
    pages=mat('Pages', (.62, .55, .4), .8),
    coals=ember_mat(), chalk=chalk_mat(),
    wrap=[mat(f'Wrapping {i}', col, .45, coat=.3) for i, col in enumerate(
        [(.33, .01, .02), (.02, .12, .05), (.03, .06, .25), (.6, .55, .45), (.18, .03, .2)])],
    ribbon=[metal('Ribbon gold', (.95, .7, .3), .35, .1), mat('Ribbon red', (.45, .01, .02), .35, sheen=.6), mat('Ribbon white', (.8, .78, .72), .4, sheen=.6)],
    jar=None,
)
GLASS = glass_mat('Classroom glass', (3.6, 2.3), WIN_W, WIN_SPRING + .9 - WIN_SILL, .12, .75)
for nd in GLASS.node_tree.nodes:
    if nd.type == 'EMISSION': glowing(nd.inputs['Strength'], None)

# H's shared glowing materials: the little bulbs, gold star, candle flames
for key_ in ('bulb', 'bulb_gold', 'ember'):
    glowing(MAT[key_].node_tree.nodes['Emission'].inputs['Strength'])
glowing(P(MAT['star']).inputs['Emission Strength'])
glowing(MAT['candle_flame'].node_tree.nodes['Emission'].inputs['Strength'])

# ---------- the sky outside, and the world ----------
def world_sky():
    """A deep winter night: indigo at the horizon, near-black above, stars, a faint green-gold aurora low down.
    It shows to the camera (through the windows) at full strength but lends the room very little light."""
    w = S.world; nt = w.node_tree; nt.nodes.clear()
    out = nt.nodes.new('ShaderNodeOutputWorld'); bg = nt.nodes.new('ShaderNodeBackground')
    tc = nt.nodes.new('ShaderNodeTexCoord')
    def n(kind, **kw):
        x = nt.nodes.new(kind)
        for k, v in kw.items(): x.inputs[k].default_value = v
        return x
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
    els[0].position = 0; els[0].color = (.045, .06, .15, 1); els[1].position = .55; els[1].color = (.003, .006, .025, 1)
    e = els.new(.12); e.color = (.016, .028, .085, 1)
    col = rp.outputs['Color']
    stars = None
    for scale, thr, gain in ((220.0, .06, 7.0), (520.0, .09, 2.2)):
        vo = nt.nodes.new('ShaderNodeTexVoronoi'); vo.inputs['Scale'].default_value = scale; nt.links.new(tc.outputs['Generated'], vo.inputs['Vector'])
        dot = mth('LESS_THAN', vo.outputs['Distance'], thr)
        sc = nt.nodes.new('ShaderNodeSeparateColor'); nt.links.new(vo.outputs['Color'], sc.inputs[0])
        st = mth('MULTIPLY', mth('MULTIPLY', dot, mth('POWER', sc.outputs[0], 3.0)), gain)
        stars = st if stars is None else mth('ADD', stars, st)
    stars = mth('MULTIPLY', stars, mth('GREATER_THAN', elev, .03))
    mx = nt.nodes.new('ShaderNodeMix'); mx.data_type = 'RGBA'; mx.blend_type = 'ADD'
    fa = [x for x in mx.inputs if x.name == 'Factor' and x.type == 'VALUE'][0]; a_ = [x for x in mx.inputs if x.name == 'A' and x.type == 'RGBA'][0]
    b_ = [x for x in mx.inputs if x.name == 'B' and x.type == 'RGBA'][0]
    nt.links.new(stars, fa); nt.links.new(col, a_); b_.default_value = (.85, .9, 1, 1)
    col = [x for x in mx.outputs if x.type == 'RGBA'][0]
    # the aurora: a soft band low over the hills
    az = mth('ARCTAN2', sep.outputs['X'], sep.outputs['Y'])
    wn = nt.nodes.new('ShaderNodeTexNoise'); wn.noise_dimensions = '1D'; wn.inputs['Scale'].default_value = 1.4
    nt.links.new(az, wn.inputs['W'])
    band_c = mth('ADD', .12, mth('MULTIPLY', mth('SUBTRACT', wn.outputs['Fac'], .5), .18))
    d = mth('SUBTRACT', elev, band_c)
    band = mth('MULTIPLY', mth('ADD', 1.0, mth('MULTIPLY', d, 14.0)), mth('SUBTRACT', 1.0, mth('MULTIPLY', d, 4.0)))
    band = mth('MAXIMUM', 0.0, mth('MINIMUM', 1.0, band))
    rn = nt.nodes.new('ShaderNodeTexNoise'); rn.noise_dimensions = '1D'; rn.inputs['Scale'].default_value = 30.0
    nt.links.new(az, rn.inputs['W'])
    rays = mth('ADD', .25, mth('MULTIPLY', rn.outputs['Fac'], .9))
    amt = mth('MULTIPLY', mth('MULTIPLY', band, rays), .22)
    ma = nt.nodes.new('ShaderNodeMix'); ma.data_type = 'RGBA'; ma.blend_type = 'ADD'
    nt.links.new(amt, [x for x in ma.inputs if x.name == 'Factor' and x.type == 'VALUE'][0])
    nt.links.new(col, [x for x in ma.inputs if x.name == 'A' and x.type == 'RGBA'][0])
    [x for x in ma.inputs if x.name == 'B' and x.type == 'RGBA'][0].default_value = (.15, .9, .5, 1)
    col = [x for x in ma.outputs if x.type == 'RGBA'][0]
    nt.links.new(col, bg.inputs['Color'])
    lp = nt.nodes.new('ShaderNodeLightPath')
    strength = mth('ADD', .03, mth('MULTIPLY', lp.outputs['Is Camera Ray'], 1.0))
    nt.links.new(strength, bg.inputs['Strength'])
    nt.links.new(bg.outputs[0], out.inputs[0])
    glowing(bg.inputs['Strength'], None)      # (linked, so a pass mutes the world through the node below)
    w['mute_node'] = bg.name

def outside():
    """Seen from high in the Charms Tower: other towers of the school with lit windows and snowy cone roofs,
    snowfields far below, a ridge of hills, the moon."""
    sn = mat('Moonlit snow', (.05, .06, .1), .8, emission=(.12, .16, .3), emission_strength=.5)
    glowing(P(sn).inputs['Emission Strength'])
    mesh_from('Snowfield', [(-900, 60, -38), (900, 60, -38), (900, 1600, -38), (-900, 1600, -38)], [(0, 1, 2, 3)]).data.materials.append(sn)
    rr = random.Random(7)
    for k, (y, hmax, shade) in enumerate(((1300, 120.0, .2), (900, 70.0, .3))):
        pts = [(-1500, -60)]; x = -1500
        while x < 1500:
            x += rr.uniform(30, 90); pts.append((x, -38 + rr.uniform(.25, 1.0) * hmax))
        pts.append((1500, -60))
        mm = mat(f'Hills {k}', (.03, .035, .06), .9, emission=(.1 * shade, .13 * shade, .3 * shade), emission_strength=1.0)
        glowing(P(mm).inputs['Emission Strength'])
        prism(f'Hills {k}', pts, y, y + 5, mm)
    stone_o = mat('Tower stone (night)', (.05, .05, .07), .9)
    roof = mat('Snowy roof', (.55, .6, .75), .7, emission=(.05, .07, .14), emission_strength=1.0)
    glowing(P(roof).inputs['Emission Strength'])
    lit = emit('Lit window', (1.0, .62, .25), 6.0); glowing(lit.node_tree.nodes['Emission'].inputs['Strength'])
    for x, y, top, r in ((-26, 52, 2.0, 4.2), (31, 60, 9.0, 4.8), (-60, 120, 14.0, 7.0), (75, 150, 4.0, 8.0)):
        k = Kit()
        k.lathe([(0, -70), (r, -70), (r, top), (0, top)], stone_o, n=20)
        k.lathe([(r + .5, top), (0, top + r * 2.4)], roof, n=20)
        for j in range(6):
            a = math.radians(-90 + rr.uniform(-40, 40)); zz = top - 3 - j * rr.uniform(3, 5)
            k.box(-.5, .5, -.1, .1, -1.0, 1.0, lit, TRS((r * math.cos(a) * 1.01, r * math.sin(a) * 1.01, zz), (0, 0, a + math.pi / 2)))
        o = k.build(f'Tower {x}'); o.location = (x, y, 0)
    # the moon, low in the left-hand window
    d = (Vector((-WIN_X - .2, YB + .42, 3.75)) - Vector(CAM['loc'])).normalized()
    mo = emit('Moon', (1.0, .95, .85), 14.0); glowing(mo.node_tree.nodes['Emission'].inputs['Strength'])
    k = Kit(); k.lathe([(0, 0), (7.0, 0), (7.0, .1), (0, .1)], mo, n=48)
    o = k.build('Moon'); o.location = Vector(CAM['loc']) + d * 420
    o.rotation_euler = d.to_track_quat('Z', 'Y').to_euler()
    o.visible_shadow = False

# ---------- the room ----------
def shell():
    block('Floor', -XW, XW, YF, YB + .1, -.1, 0, ROOM['floor'])
    block('Ceiling', -XW - 1, XW + 1, YF, YB + 1, CEIL, CEIL + .2, MAT['oak'])
    for i, y in enumerate((5.6, 3.6, 1.6)):
        block(f'Ceiling beam {i}', -XW, XW, y - .16, y + .16, CEIL - .32, CEIL, MAT['oakx'], .01)
    # back wall in pieces, around two pointed windows
    y0, y1 = YB, YB + .6
    xs = []
    for sg in (-1, 1):
        a, b = sorted((sg * (WIN_X - WIN_W), sg * (WIN_X + WIN_W)))
        xs.append((a, b))
    (la, lb), (ra_, rb) = xs
    block('Back wall left', -XW - .6, la, y0, y1, 0, CEIL, MAT['wall_x'])
    block('Back wall middle', lb, ra_, y0, y1, 0, CEIL, MAT['wall_x'])
    block('Back wall right', rb, XW + .6, y0, y1, 0, CEIL, MAT['wall_x'])
    for i, (a, b) in enumerate(xs):
        xc = (a + b) / 2
        block(f'Window sill wall {i}', a, b, y0, y1, 0, WIN_SILL, MAT['wall_x'])
        ar = [(xc + u, z) for u, z in arch_pts(WIN_W, WIN_RA, WIN_SPRING)]
        poly = [(a, WIN_SPRING), (a, CEIL), (b, CEIL), (b, WIN_SPRING)] + ar[::-1][1:-1]
        prism(f'Window head {i}', poly, y0, y1, MAT['wall_x'], 'y')
        # the glass, deep in the wall, and a carved stone surround on the room side
        gp = [(-WIN_W, 0), (WIN_W, 0)] + [(u, z - WIN_SILL) for u, z in arch_pts(WIN_W, WIN_RA, WIN_SPRING)][::-1]
        g = mesh_from(f'Window {i}', [(u, 0, z) for u, z in gp], [tuple(range(len(gp)))])
        g.location = (xc, y0 + .42, WIN_SILL); assign(g, GLASS)
        outer = arch_pts(WIN_W + .16, WIN_RA + .16, WIN_SPRING); inner = arch_pts(WIN_W, WIN_RA, WIN_SPRING)
        ring = [(xc - WIN_W - .16, WIN_SILL - .12)] + [(xc + u, z) for u, z in outer] + [(xc + WIN_W + .16, WIN_SILL - .12), (xc + WIN_W, WIN_SILL - .12)] + \
               [(xc + u, z) for u, z in inner[::-1]] + [(xc - WIN_W, WIN_SILL - .12)]
        prism(f'Window surround {i}', ring, y0 - .08, y0 + .02, MAT['trim'], 'y', .015)
        block(f'Window mullion {i}', xc - .035, xc + .035, y0 + .38, y0 + .46, WIN_SILL, arch_z(0, WIN_W, WIN_RA, WIN_SPRING), MAT['trim'], .008)
        block(f'Window transom {i}', a, b, y0 + .38, y0 + .46, 2.55, 2.62, MAT['trim'], .008)
        block(f'Window ledge {i}', a - .1, b + .1, y0 - .16, y0 + .42, WIN_SILL - .1, WIN_SILL, MAT['trim'], .01)
        block(f'Window snow {i}', a, b, y0 + .44, y0 + .62, WIN_SILL - .02, WIN_SILL + .09, MAT['snow'], .03)
        lamp(rect_light(f'Moon in window {i}', (xc, y0 + 2.2, 4.2), (-62, 0, 0), 1.4, 3.0, 170, (.55, .68, 1.0)), 'moon')
    for sg in (-1, 1):
        x0, x1 = sorted((sg * XW, sg * (XW + .6)))
        block(f'Side wall {sg}', x0, x1, YF, YB + .6, 0, CEIL, MAT['wall_y'])
    block('Front wall', -XW - .6, XW + .6, YF - .6, YF, 0, CEIL, MAT['wall_x'])
    # oak wainscot round the room, and a stone cornice under the ceiling
    k = Kit()
    k.box(-XW, XW, YB - .05, YB, 0, 1.05, ROOM['panel'])
    k.box(-XW, XW, YB - .09, YB, 1.02, 1.08, ROOM['panel'])
    for sg in (-1, 1):
        x0, x1 = sorted((sg * XW, sg * (XW - .05)))
        k.box(x0, x1, YF, YB, 0, 1.05, ROOM['panel'])
        x0, x1 = sorted((sg * XW, sg * (XW - .09)))
        k.box(x0, x1, YF, YB, 1.02, 1.08, ROOM['panel'])
    for i in range(14):                               # panel mouldings along the back wall
        x = -XW + .35 + i * (2 * XW - .7) / 13
        k.box(x - .03, x + .03, YB - .08, YB - .05, .08, .98, ROOM['panel'])
    o = k.build('Wainscot')
    block('Cornice', -XW, XW, YB - .2, YB, CEIL - .3, CEIL, MAT['trim'], .01)
    block('Rug', -2.1, 2.1, 3.7, 5.9, 0, .012, ROOM['rug'])
    rg = bpy.data.objects['Rug']
    rg.data.uv_layers.new(name='UVMap')
    for poly in rg.data.polygons:
        for li in poly.loop_indices:
            v = rg.data.vertices[rg.data.loops[li].vertex_index].co
            rg.data.uv_layers[0].data[li].uv = ((v.x + 2.1) / 4.2, (v.y - 3.7) / 2.2)

def board():
    x, z0, z1, y = BOARD['x'], BOARD['z0'], BOARD['z1'], BOARD['y']
    mesh_from('Slate', [(-x, y, z0), (x, y, z0), (x, y, z1), (-x, y, z1)], [(0, 1, 2, 3)]).data.materials.append(ROOM['slate'])
    k = Kit()
    f = .11
    k.box(-x - f, x + f, y - .06, y + .05, z1, z1 + f, ROOM['deskv'])
    k.box(-x - f, x + f, y - .06, y + .05, z0 - f, z0, ROOM['deskv'])
    for sg in (-1, 1): k.box(*sorted((sg * x, sg * (x + f))), y - .06, y + .05, z0 - f, z1 + f, ROOM['deskv'])
    k.box(-x - f - .04, x + f + .04, y - .19, y + .05, z0 - f - .05, z0 - f, ROOM['deskv'])      # the chalk ledge
    k.box(-x - .2, x + .2, y - .08, y + .05, z1 + f, z1 + f + .06, ROOM['deskv'])               # a cap moulding
    o = k.build('Board frame')
    # chalk and a felt rubber on the ledge
    k = Kit()
    for i, (cx, ln) in enumerate(((-2.1, .09), (-1.98, .07), (1.4, .1), (2.3, .06))):
        k.lathe([(0, 0), (.011, 0), (.011, ln), (0, ln)], ROOM['chalk'], n=8, mtx=TRS((cx, y - .12, z0 - f - .05 + .011), (0, math.radians(90), R.uniform(-.3, .3))))
    k.box(-.12, .12, -.035, .035, 0, .05, ROOM['books'][5], TRS((-1.55, y - .12, z0 - f - .05)))
    k.box(-.12, .12, -.033, .033, .05, .065, cloth('Felt', (.3, .27, .22)), TRS((-1.55, y - .12, z0 - f - .05)))
    k.build('Chalk and rubber')
    # pine over the board, with a bow at each end and in the middle
    gz = z1 + f + .12
    H.garland([Vector((-x - .1, y - .14, gz)), Vector((0, y - .14, gz - .05)), Vector((x + .1, y - .14, gz))], .32, 2, r=.1, name='Board garland')
    for bx, bz in ((-x - .1, gz), (0, gz - .05), (x + .1, gz)): bow((bx, y - .22, bz), .9)

def bow(p, s=1.0):
    k = Kit(); v = MAT['velvet']
    k.box(-.05, .05, -.04, .04, -.05, .05, v)
    for sg in (-1, 1):
        k.box(-.11, .11, -.035, .035, -.06, .06, v, TRS((sg * .11, 0, .01), (0, sg * .35, 0)))
        k.box(-.025, .025, -.03, .03, -.24, 0, v, TRS((sg * .05, 0, -.04), (0, sg * .28, 0)))
    o = k.build('Bow'); o.location = p; o.scale = (s, s, s)
    return o

def windows_dressing():
    wk = H.wreath_kit(.34)
    src = wk.build('Wreath mesh', False)
    for i, sg in enumerate((-1, 1)):
        put(src, f'Window wreath {i}', (sg * WIN_X, YB - .02, 2.95))
        # candles in glass jars on the inner ledge, and a sprig of holly
        for j, dx in enumerate((-.32, .3)):
            x = sg * WIN_X + dx; h = .14 + .07 * j
            k = Kit()
            k.lathe([(0, 0), (.055, 0), (.06, .02), (.06, h + .06), (.055, h + .07)], H.lantern_glass(), n=14)
            k.lathe([(0, 0), (.045, 0), (.045, h), (0, h)], MAT['wax'], n=12)
            k.lathe([(0, 0), (.009, .01), (.009, .025), (.004, .045), (0, .055)], MAT['candle_flame'], loc=(0, 0, h), n=8)
            o = k.build(f'Jar candle {i}.{j}'); o.location = (x, YB - .05, WIN_SILL)
            lamp(point_light(f'Jar candle light {i}.{j}', (x, YB - .1, WIN_SILL + h + .1), 9, (1, .58, .26), .03), 'warm')

def desk():
    d = DESK; y, hw, hd, top = d['y'], d['w'] / 2, d['d'] / 2, d['top']
    k = Kit()
    k.box(-hw, hw, y - hd, y + hd, top - .06, top, ROOM['desk'])
    k.box(-hw - .02, hw + .02, y - hd - .02, y - hd + .015, top - .085, top - .005, ROOM['desk'])      # a moulded front edge
    k.box(-hw + .05, hw - .05, y - hd + .03, y - hd + .07, 0, top - .06, ROOM['deskv'])               # the front panel
    for sg in (-1, 1):
        k.box(*sorted((sg * (hw - .05), sg * (hw - .14))), y - hd + .02, y + hd - .02, 0, top - .06, ROOM['deskv'])
    for i in range(3):                                                                               # carved panels on the front
        cx = -hw + .5 + i * (2 * hw - 1.0) / 2
        k.box(cx - .38, cx + .38, y - hd + .015, y - hd + .03, .12, top - .2, ROOM['panel'])
    k.build('Desk')
    # an inkwell and a quill (but no feather on the desk: the game puts the charm's feather there)
    k = Kit()
    k.lathe([(0, 0), (.045, 0), (.05, .03), (.035, .055), (.02, .06), (.02, .075), (0, .075)], H.lantern_glass(), n=14)
    k.lathe([(0, .005), (.04, .005), (.04, .03), (0, .03)], mat('Ink', (.005, .005, .012), .05, coat=1.0), n=12)
    o = k.build('Inkwell'); o.location = (-1.25, .78, top)
    # a sprig of holly and a red candle near the left end
    k = Kit()
    k.lathe([(0, 0), (.04, 0), (.04, .015), (.022, .02), (0, .02)], MAT['brass'], n=14)
    k.lathe([(0, .02), (.02, .02), (.02, .16), (0, .16)], mat('Red wax', (.35, .015, .02), .45, subsurface=.3), n=12)
    k.lathe([(0, 0), (.008, .009), (.008, .022), (.0035, .04), (0, .05)], MAT['candle_flame'], loc=(0, 0, .165), n=8)
    o = k.build('Desk candle'); o.location = (-1.32, .5, top)
    lamp(point_light('Desk candle light', (-1.32, .5, top + .26), 8, (1, .58, .26), .02), 'warm')
    for j in range(5):
        hk = Kit(); hk.add([(0, -.012, 0), (.05, -.02, .002), (.09, 0, 0), (.05, .02, .002), (0, .012, 0)], [(0, 1, 2, 3, 4)], MAT['holly'])
        o = hk.build(f'Holly leaf {j}'); o.location = (-1.12 + j * .012, .52 + (j % 2) * .02, top + .004)
        o.rotation_euler = (R.uniform(-.2, .2), R.uniform(-.2, .2), j * 1.3)
    for j in range(4):
        bk = Kit(); bk.lathe(ball(.011, 4), MAT['berry'], n=6); o = bk.build(f'Holly berry {j}'); o.location = (-1.1 + R.uniform(-.02, .02), .53 + R.uniform(-.02, .02), top + .012)

LID = None
LOCK = None
TREASURE = []
def chest():
    """A little walnut chest bound in brass, with a hasp and lock. The lid is hinged at the back (an empty at the
    hinge), so the film can open it."""
    global LID, LOCK
    p = CHEST_AT; w, d, h = .4, .26, .2
    k = Kit()
    k.box(-w / 2, w / 2, -d / 2, d / 2, 0, h, ROOM['chestwood'])
    k.box(-w / 2 + .015, w / 2 - .015, -d / 2 + .015, d / 2 - .015, h - .005, h + .001, mat('Chest lining', (.22, .015, .02), .8, sheen=1.0))
    for x in (-.13, .13):
        k.box(x - .016, x + .016, -d / 2 - .004, d / 2 + .004, -.001, h + .002, MAT['brass'])
    for sx in (-1, 1):
        for sy in (-1, 1):
            k.box(*sorted((sx * w / 2, sx * (w / 2 - .035))), *sorted((sy * d / 2, sy * (d / 2 - .035))), -.002, .035, MAT['brass'])
    k.lathe([(0, 0), (.012, 0), (.012, .01), (0, .012)], MAT['brass'], n=10, mtx=TRS((-w / 2 + .03, -d / 2 + .03, -.012)))
    o = k.build('Chest'); o.location = p
    hinge = empty('Chest hinge', (p.x, p.y + d / 2, p.z + h))
    k = Kit()
    k.box(-w / 2 - .005, w / 2 + .005, -d - .005, 0, 0, .05, ROOM['chestwood'])
    k.lathe([(0, 0), (.05, 0), (.05, w + .01), (0, w + .01)], ROOM['chestwood'], n=20, mtx=TRS((-w / 2 - .005, -d / 2 - .0025, .05), (0, math.radians(90), 0), (1, 2.55, 1)) @ Matrix.Diagonal(Vector((.9, 1, 1, 1))))
    for x in (-.13, .13):
        k.box(x - .017, x + .017, -d - .008, .003, -.001, .053, MAT['brass'])
        k.lathe([(0, 0), (.054, 0), (.054, .034), (0, .034)], MAT['brass'], n=20, mtx=TRS((x - .017, -d / 2 - .0025, .05), (0, math.radians(90), 0), (1, 2.6, 1)))
    k.box(-.02, .02, -d - .012, -d - .004, -.06, .03, MAT['brass'])      # the hasp
    LID = k.build('Chest lid'); LID.parent = hinge; LID.location = (0, 0, 0)
    LID['hinge'] = hinge.name
    lk = Kit()
    lk.box(-.028, .028, -.012, 0, -.045, .01, MAT['gold'])
    lk.lathe([(0, 0), (.02, 0), (.02, .006), (0, .006)], MAT['gold'], n=16, mtx=TRS((0, -.012, .012), (math.radians(90), 0, 0)) @ Matrix.Diagonal(Vector((1, 1, 1, 1))))
    lk.add(*torus_ring(.016, .004), MAT['gold'], TRS((0, -.006, .018), (0, 0, 0)))
    LOCK = lk.build('Chest lock'); LOCK.location = (p.x, p.y - d / 2 - .002, p.z + h - .02)
    # inside: gold coins and a glowing star bauble (seen only in the film, when the lid is up)
    k = Kit()
    for i in range(30):
        cx, cy = R.uniform(-w / 2 + .04, w / 2 - .04), R.uniform(-d / 2 + .04, d / 2 - .04)
        k.lathe([(0, 0), (.014, 0), (.014, .003), (0, .003)], MAT['gold'], n=12, mtx=TRS((cx, cy, h - .02 + R.uniform(0, .012)), (R.uniform(-.4, .4), R.uniform(-.4, .4), 0)))
    o = k.build('Chest coins'); o.location = p
    gm = emit('Treasure glow', (1.0, .72, .3), 0.0); glowing(gm.node_tree.nodes['Emission'].inputs['Strength'], 'chest')
    k = Kit(); k.lathe(ball(.035, 8), gm, n=16)
    st = k.build('Treasure star'); st.location = (p.x, p.y, p.z + h + .02)
    st.visible_shadow = False
    tl = lamp(point_light('Treasure light', (p.x, p.y - .02, p.z + h + .04), 0, (1, .68, .3), .05), 'chest')
    TREASURE.extend([gm, st, tl])

def torus_ring(R1, r):
    return H.torus_geo(R1, r, 16, 6)

def brazier():
    """A small iron brazier on three legs, a bowl of coals. Cold in the still; the game draws the flame."""
    p = BRAZIER_AT
    k = Kit()
    for i in range(3):
        a = i * 2 * math.pi / 3 + .4
        k.lathe([(0, 0), (.011, 0), (.009, .14), (0, .14)], MAT['iron'], n=8, mtx=TRS((math.cos(a) * .085, math.sin(a) * .085, 0), (math.sin(a) * .35, -math.cos(a) * .35, 0)))
        k.lathe(ball(.016, 4), MAT['iron'], n=8, mtx=TRS((math.cos(a) * .088, math.sin(a) * .088, .012)))
    k.lathe([(0, .12), (.07, .12), (.13, .17), (.155, .22), (.165, .235), (.15, .235), (.14, .225), (.12, .19), (.06, .145), (0, .145)], MAT['iron'], n=28)
    for i in range(10):
        a = i * 2 * math.pi / 10
        k.box(-.006, .006, -.003, .003, 0, .035, MAT['iron'], TRS((math.cos(a) * .158, math.sin(a) * .158, .225), (0, 0, a)))
    o = k.build('Brazier'); o.location = p
    k = Kit()
    for i in range(22):
        a, r = R.uniform(0, 6.3), R.uniform(0, .1)
        s = R.uniform(.022, .04)
        k.lathe(ball(s, 4), ROOM['coals'], n=6, mtx=TRS((math.cos(a) * r, math.sin(a) * r, .2 + (.1 - r) * .25 + R.uniform(0, .02)), (R.uniform(0, 3), R.uniform(0, 3), 0), (1, R.uniform(.7, 1.1), R.uniform(.55, .8))))
    o = k.build('Coals'); o.location = p
    lamp(point_light('Brazier fire', (p.x, p.y - .03, p.z + .42), 70, (1, .46, .14), .09), 'fire')
    lamp(point_light('Brazier coals', (p.x, p.y, p.z + .27), 10, (1, .35, .08), .1), 'fire')

def papers():
    """Professor Quillby's marking, put down on the desk beside the brazier while he teaches: a pile of essays,
    two rolled scrolls tied with red ribbon, a quill. (If the fire grows too big, this is what catches.)"""
    p = PAPERS_AT
    k = Kit()
    for i in range(16):
        k.box(-.105, .105, -.15, .15, 0, .0025, ROOM['parch'] if i % 3 else ROOM['parch2'],
              TRS((R.uniform(-.012, .012), R.uniform(-.012, .012), i * .0035), (R.uniform(-.015, .015), R.uniform(-.015, .015), R.uniform(-.12, .12))))
    for j, (dx, dy, rot) in enumerate(((-.04, .2, .3), (.07, .23, -.2))):
        mt = TRS((dx, dy, .028), (0, math.radians(90), rot))
        k.lathe([(0, 0), (.026, 0), (.026, .3), (0, .3)], ROOM['parch2'], n=16, mtx=mt @ Matrix.Translation((0, 0, -.15)))
        k.lathe([(.0265, .13), (.029, .13), (.029, .155), (.0265, .155)], ROOM['ribbon'][1], n=16, mtx=mt @ Matrix.Translation((0, 0, -.15)))
    k.build('Marking').location = p
    q = Kit()
    q.add([(0, -.003, 0), (.06, -.016, .002), (.26, -.004, .004), (.29, 0, .005), (.26, .004, .004), (.06, .016, .002), (0, .003, 0)], [(0, 1, 2, 3, 4, 5, 6)], mat('Quill', (.75, .72, .66), .6, sheen=.6))
    o = q.build('Quill'); o.location = (p.x - .06, p.y - .1, p.z + .06); o.rotation_euler = (0, -.15, 2.6)
    lamp(point_light('Blaze', (p.x, p.y - .05, p.z + .4), 260, (1, .42, .12), .2), 'blaze')
    lamp(point_light('Blaze high', (p.x - .1, p.y, p.z + .9), 120, (1, .5, .18), .35), 'blaze')
    lamp(point_light('Blaze brazier', (BRAZIER_AT.x, BRAZIER_AT.y - .03, BRAZIER_AT.z + .5), 90, (1, .46, .14), .12), 'blaze')

def quillby_corner():
    """The left-hand corner: Professor Quillby's own desk, a bookcase to the ceiling, a globe, the great sand-timer."""
    x0, y0 = -3.35, 4.7
    k = Kit()
    k.box(-.75, .75, -.38, .38, .72, .78, ROOM['desk'])
    for sx in (-1, 1):
        k.box(*sorted((sx * .7, sx * .62)), -.34, .34, 0, .72, ROOM['deskv'])
    k.box(-.62, .62, .26, .32, .1, .72, ROOM['deskv'])
    o = k.build("Quillby's desk"); o.location = (x0, y0, 0)
    # books, stacked and leaning
    k = Kit()
    zz = .78
    for i in range(6):
        w_, h_ = R.uniform(.17, .24), R.uniform(.03, .055)
        mtx = TRS((-.45 + R.uniform(-.02, .02), -.05, zz), (0, 0, R.uniform(-.25, .25)))
        k.box(-w_ / 2, w_ / 2, -.12, .12, 0, h_, ROOM['books'][i % 7], mtx)
        k.box(-w_ / 2 + .01, w_ / 2 + .002, -.115, .115, .004, h_ - .004, ROOM['pages'], mtx)
        zz += h_
    o = k.build("Quillby's books"); o.location = (x0, y0, 0)
    # the sand-timer: brass frame, two glass bulbs, the sand running
    k = Kit()
    k.lathe([(0, 0), (.1, 0), (.1, .025), (0, .025)], MAT['brass'], n=24)
    k.lathe([(0, .5), (.1, .5), (.1, .525), (0, .525)], MAT['brass'], n=24)
    for i in range(3):
        a = i * 2 * math.pi / 3
        k.lathe([(0, .025), (.009, .025), (.009, .5), (0, .5)], MAT['brass'], n=8, mtx=TRS((math.cos(a) * .085, math.sin(a) * .085, 0)))
    k.lathe([(0, .03), (.06, .04), (.075, .12), (.05, .22), (.008, .262), (.05, .3), (.075, .4), (.06, .485), (0, .495)], H.lantern_glass(), n=24)
    sand = mat('Sand', (.62, .42, .18), .9)
    k.lathe([(0, .035), (.058, .045), (.068, .1), (.03, .1), (0, .14)], sand, n=20)
    k.lathe([(0, .33), (.03, .36), (.055, .4), (.06, .44), (0, .44)], sand, n=20)
    k.lathe([(0, .14), (.002, .14), (.002, .33), (0, .33)], sand, n=6)
    o = k.build('Sand-timer'); o.location = (x0 + .1, y0 - .05, .78)
    # (the globe that stood here went up to the high shelf; the watch-owl has its place)
    # a lamp: a brass candle lamp with a glass chimney
    k = Kit()
    k.lathe([(0, 0), (.06, 0), (.06, .015), (.015, .04), (.012, .22), (.04, .23), (0, .24)], MAT['brass'], n=16)
    k.lathe([(0, .24), (.018, .24), (.018, .34), (0, .34)], MAT['wax'], n=10)
    k.lathe([(0, 0), (.009, .01), (.009, .025), (.004, .045), (0, .055)], MAT['candle_flame'], loc=(0, 0, .345), n=8)
    k.lathe([(.05, .3), (.06, .36), (.045, .45), (.04, .5)], H.lantern_glass(), n=16)
    o = k.build("Quillby's lamp"); o.location = (x0 - .2, y0 + .15, .78)
    lamp(point_light("Quillby's lamp light", (x0 - .2, y0 + .1, 1.18), 22, (1, .58, .26), .04), 'warm')
    # the bookcase against the left wall
    bx0, bx1, by0, by1 = -XW, -XW + .42, 3.9, 5.9
    k = Kit()
    k.box(bx0, bx1, by0, by0 + .05, 0, 3.6, ROOM['deskv']); k.box(bx0, bx1, by1 - .05, by1, 0, 3.6, ROOM['deskv'])
    k.box(bx0, bx0 + .04, by0, by1, 0, 3.6, ROOM['deskv']); k.box(bx0, bx1 + .04, by0 - .03, by1 + .03, 3.6, 3.7, ROOM['deskv'])
    for s in range(7):
        z = .12 + s * .5
        k.box(bx0, bx1, by0, by1, z - .03, z, ROOM['deskv'])
        y = by0 + .07
        while y < by1 - .1:
            th = R.uniform(.025, .06); hh = R.uniform(.26, .42); lean = R.uniform(-.06, .06) if R.random() < .2 else 0
            k.box(bx0 + .06, bx0 + .06 + R.uniform(.22, .3), -th / 2, th / 2, 0, hh, ROOM['books'][R.randrange(7)], TRS((0, y + th / 2, z), (lean, 0, 0)))
            y += th + R.uniform(.002, .012)
            if R.random() < .05: y += R.uniform(.06, .14)
    k.build('Bookcase')
    H.garland([Vector((bx1 + .05, by0, 3.65)), Vector((bx1 + .05, by1, 3.65))], .25, 2, r=.08, name='Bookcase garland')

# ====================================================================
# Advanced Charms: the watch-owl, the high shelf of curios, the tin of mince pies, and what Lanternsight finds
# ====================================================================
OWL_AT = Vector((-2.8, 4.6, .78))
OWL_SIZE = 1.6      # on Quillby's desk, where the globe used to stand (it went up to the shelf)
TIN_AT = Vector((-3.5, 4.47, .78))       # Quillby's tin of mince pies, the thing to fetch from under the owl's nose
OWL_FRAMES, OWL_YAW0, OWL_STEP = 33, -80, 5
SHELF = dict(x=2.55, z=4.48, y0=YB - .3, y1=YB)
CALLABLE = ['teapot', 'snowglobe', 'bell', 'sweetjar', 'drum', 'globe']
SHELF_X = dict(teapot=-2.0, snowglobe=-1.2, bell=-.4, sweetjar=.4, drum=1.2, globe=2.0)
SECRET = {}                               # name -> list of objects (hidden from all but the 'secret' pass)
REMOVABLE = {}                            # item -> list of objects (the shelf's curios and the tin)
OWL = {}
RUNES_AT = Vector((-.5, .42, DESK['top']))
KEY_AT = Vector((1.9, BOARD['y'] - .1, BOARD['z0'] - .11 + .004))
DOOR_AT = Vector((4.35, YB - .056, 0))
SNEAK = [Vector((-.7, 5.3, 0)), Vector((-1.75, 4.55, 0))]   # where the invisible student steps on the way to the tin

def tag(objs, store, key_):
    store.setdefault(key_, []).extend(objs); return objs

def owl():
    """A bronze owl on a little stone plinth: the classroom's watch-owl. Its head turns (an empty at the neck)."""
    bronze = metal('Owl bronze', (.42, .27, .13), .36, .12, (.1, .16, .1))
    vo = N(bronze, 'ShaderNodeTexVoronoi'); vo.inputs['Scale'].default_value = 55.0; L(bronze, obj_coords(bronze), vo.inputs['Vector'])
    bump_from(bronze, vo.outputs['Distance'], .35, .003)
    face = metal('Owl face', (.7, .5, .26), .25, .08)
    eye = emit('Owl eyes', (1.0, .62, .18), 2.2); glowing(eye.node_tree.nodes['Emission'].inputs['Strength'])
    pupil = mat('Owl pupil', (.01, .008, .006), .1, coat=1.0)
    yaw0 = math.atan2(-OWL_AT.x, OWL_AT.y + 1.4)          # turned to face the student's seat
    k = Kit()
    k.box(-.12, .12, -.1, .1, 0, .07, MAT['trim'])
    k.box(-.13, .13, -.11, .11, .07, .085, MAT['trim'])
    k.lathe([(0, .085), (.09, .09), (.125, .14), (.135, .22), (.12, .3), (.085, .35), (0, .37)], bronze, n=28, mtx=Matrix.Diagonal(Vector((1, .86, 1, 1))))
    for sx in (-1, 1):                                    # folded wings
        k.lathe(ball(.1, 8), bronze, n=16, mtx=TRS((sx * .1, .02, .22), (math.radians(-12), sx * math.radians(10), 0), (.32, .62, 1.45)))
        for t in (-.03, 0, .03):                          # talons on the plinth
            k.lathe(ball(.014, 4), face, n=8, mtx=TRS((sx * .045 + t, -.1, .095), (0, 0, 0), (1, 1.6, .7)))
    body = k.build('Watch-owl'); body.location = OWL_AT; body.rotation_euler = (0, 0, yaw0); body.scale = (OWL_SIZE,) * 3
    pivot = empty('Watch-owl neck', (0, 0, .36)); pivot.parent = body
    k = Kit()
    k.lathe(ball(.115, 10), bronze, n=28, mtx=TRS((0, 0, .1), (0, 0, 0), (1.1, .95, .88)))
    for sx in (-1, 1):
        k.lathe(ball(.062, 8), face, n=20, mtx=TRS((sx * .048, -.072, .105), (math.radians(90), 0, 0), (1, 1, .38)))
        k.lathe([(0, 0), (.03, 0), (0, .075)], bronze, n=10, mtx=TRS((sx * .068, -.01, .175), (math.radians(-10), sx * math.radians(28), 0)))
    k.lathe([(0, 0), (.019, 0), (0, .05)], MAT['antique'], n=10, mtx=TRS((0, -.112, .085), (math.radians(160), 0, 0)))
    head = k.build('Watch-owl head'); head.parent = pivot
    ek = Kit()
    for sx in (-1, 1):
        ek.lathe(ball(.029, 8), eye, n=16, mtx=TRS((sx * .048, -.098, .108)))
        ek.lathe(ball(.013, 6), pupil, n=12, mtx=TRS((sx * .048, -.124, .108)))
    eyes = ek.build('Watch-owl eyes'); eyes.parent = pivot
    for sx in (-1, 1):
        e = empty(f'Watch-owl eye {sx}', (sx * .048, -.13, .108)); e.parent = pivot; OWL.setdefault('eyes', []).append(e)
    OWL.update(body=body, pivot=pivot)
    lamp(point_light('Owl eye light', (OWL_AT.x, OWL_AT.y - .3, OWL_AT.z + .48 * OWL_SIZE), .6, (1, .6, .2), .05), 'warm')

def tin():
    k = Kit()
    red = mat('Tin red', (.62, .03, .03), .3, 1.0, coat=.6)
    k.lathe([(0, 0), (.1, 0), (.1, .075), (0, .075)], red, n=32)
    k.lathe([(0, .07), (.104, .07), (.104, .095), (.09, .1), (0, .1)], red, n=32)
    k.lathe([(.1, .03), (.1015, .03), (.1015, .045), (.1, .045)], MAT['gold'], n=32)
    k.lathe([(.104, .074), (.106, .074), (.106, .09), (.104, .09)], MAT['gold'], n=32)
    k.lathe(ball(.025, 5), MAT['gold'], n=12, mtx=TRS((0, 0, .1), (0, 0, 0), (1, 1, .35)))
    o = k.build('Mince pie tin'); o.location = TIN_AT; o.scale = (1.4,) * 3
    tag([o], REMOVABLE, 'tin')

def shelf():
    """A long oak shelf above the board, crowded with Quillby's curios: what Hithercall calls down."""
    x, z, y0, y1 = SHELF['x'], SHELF['z'], SHELF['y0'], SHELF['y1']
    k = Kit()
    k.box(-x, x, y0, y1, z - .05, z, ROOM['deskv'])
    k.box(-x - .02, x + .02, y0 - .02, y0 + .01, z - .07, z + .005, ROOM['deskv'])
    for bx in (-2.2, -.8, .8, 2.2):                       # brackets
        k.box(bx - .025, bx + .025, y1 - .05, y1, z - .45, z - .05, MAT['iron'])
        k.add([(bx - .02, y1 - .05, z - .43), (bx - .02, y0 + .04, z - .06), (bx + .02, y0 + .04, z - .06), (bx + .02, y1 - .05, z - .43)], [(0, 1, 2, 3)], MAT['iron'])
    k.build('High shelf')
    yc = (y0 + y1) / 2
    def item(name, k_, dx=0.0):
        o = k_.build(f'Shelf {name}'); o.location = (SHELF_X[name] + dx, yc, z); o.scale = (1.35,) * 3; tag([o], REMOVABLE, name); return o
    clear = mat('Clear glass', (1, 1, 1), .03, transmission=1.0, ior=1.45)
    copper = metal('Copper', (.8, .38, .2), .3, .1, (.25, .12, .06))
    # a big copper teapot
    k = Kit()
    k.lathe([(0, 0), (.13, 0), (.19, .07), (.2, .16), (.17, .25), (.09, .29), (.08, .31), (0, .31)], copper, n=32)
    k.lathe([(0, .31), (.085, .31), (.07, .33), (.02, .34), (.03, .37), (0, .38)], copper, n=24)
    k.lathe([(0, 0), (.035, 0), (.012, .22), (0, .22)], copper, n=12, mtx=TRS((.17, 0, .08), (0, math.radians(48), 0)))
    k.add(*H.torus_geo(.1, .016, 24, 8), copper, TRS((-.2, 0, .17), (math.radians(90), 0, 0), (1, 1, 1.15)))
    item('teapot', k)
    # a snow globe on a turned base
    k = Kit()
    k.lathe([(0, 0), (.12, 0), (.12, .02), (.105, .03), (.1, .08), (.08, .09), (0, .09)], ROOM['deskv'], n=28)
    k.lathe([(.104, .045), (.107, .045), (.107, .06), (.104, .06)], MAT['gold'], n=28)
    k.lathe(ball(.13, 12), clear, n=32, mtx=TRS((0, 0, .2)))
    k.lathe([(0, .09), (.09, .09), (.08, .11), (0, .11)], MAT['snow'], n=20)
    k.lathe([(0, .11), (.045, .12), (0, .25)], MAT['needles'], n=12)
    k.lathe([(0, .25), (.008, .25), (0, .265)], MAT['star'], n=6)
    item('snowglobe', k)
    # a brass hand bell
    k = Kit()
    k.lathe([(0, .02), (.13, .0), (.125, .03), (.09, .1), (.07, .19), (.045, .23), (0, .24)], MAT['brass'], n=32)
    k.lathe([(0, .24), (.025, .24), (.019, .38), (.032, .4), (.03, .43), (0, .44)], ROOM['deskv'], n=16)
    item('bell', k)
    # a jar of sweets
    k = Kit()
    sweets = [mat('Sweet red', (.5, .02, .03), .2, coat=1.0), mat('Sweet green', (.04, .3, .06), .2, coat=1.0), mat('Sweet white', (.85, .82, .78), .25, coat=1.0), MAT['gold']]
    k.lathe([(0, 0), (.1, 0), (.11, .02), (.11, .28), (.09, .3), (.09, .32), (0, .32)], clear, n=32)
    k.lathe([(0, .32), (.1, .32), (.1, .35), (.06, .37), (0, .38)], MAT['gilt'], n=24)
    for i in range(34):
        a, r = R.uniform(0, 6.3), R.uniform(0, .075)
        k.lathe(ball(.022, 4), sweets[i % 4], n=8, mtx=TRS((math.cos(a) * r, math.sin(a) * r, .03 + (i // 7) * .04 + R.uniform(0, .02))))
    item('sweetjar', k)
    # a toy drum with its sticks
    k = Kit()
    k.lathe([(0, 0), (.15, 0), (.15, .17), (0, .17)], ROOM['wrap'][0], n=32)
    for zz in (0, .155):
        k.lathe([(.148, zz), (.158, zz), (.158, zz + .02), (.148, zz + .02)], MAT['gold'], n=32)
    k.lathe([(0, .17), (.149, .17), (.149, .172), (0, .172)], ROOM['pages'], n=32)
    for i in range(8):
        a = i * math.pi / 4
        k.box(-.004, .004, -.002, .002, .02, .155, MAT['gold'], TRS((math.cos(a) * .152, math.sin(a) * .152, 0), (0, math.radians(30), a)))
    for sx in (-1, 1):
        k.lathe([(0, 0), (.008, 0), (.008, .3), (0, .3)], ROOM['deskv'], n=8, mtx=TRS((sx * .05, -.06, .19), (math.radians(88), 0, sx * .4)))
    item('drum', k)
    # the celestial globe (it lived on Quillby's desk)
    k = Kit()
    k.lathe([(0, 0), (.11, 0), (.11, .025), (.025, .05), (.02, .2), (0, .2)], MAT['brass'], n=16)
    sky = mat('Celestial globe', (.02, .04, .14), .35, coat=.6)
    nz = N(sky, 'ShaderNodeTexVoronoi'); nz.inputs['Scale'].default_value = 60.0; L(sky, obj_coords(sky), nz.inputs['Vector'])
    L(sky, mixc(sky, M(sky, 'LESS_THAN', nz.outputs['Distance'], .1), (.02, .04, .14), (.9, .7, .3)), P(sky).inputs['Base Color'])
    k.lathe(ball(.17, 12), sky, n=28, loc=(0, 0, .38))
    k.add(*H.torus_geo(.19, .008, 36, 6), MAT['brass'], TRS((0, 0, .38), (math.radians(90), 0, math.radians(20))))
    item('globe', k)
    # clutter that stays put: books on end and lying down, a pewter candlestick
    k = Kit()
    for bx in (-2.42, -1.62, -.8, -.03, .8, 1.6, 2.4):
        for j in range(R.randint(1, 3)):
            th, hh = R.uniform(.04, .07), R.uniform(.22, .34)
            k.box(-th / 2, th / 2, -.11, .11, 0, hh, ROOM['books'][R.randrange(7)], TRS((bx + j * .065 - .06, yc, z), (0, R.uniform(-.08, .08) if j else .0, 0)))
    for bx in (-1.6, .8):
        for j in range(2):
            k.box(-.12, .12, -.09, .09, j * .045, j * .045 + .04, ROOM['books'][(j + 3) % 7], TRS((bx + .25, yc, z), (0, 0, R.uniform(-.2, .2))))
    k.build('Shelf books')
    lamp(rect_light('Shelf wash', (0, YB - 1.3, z + .8), (42, 0, 0), 5.4, .3, 130, (1, .7, .45)), 'warm')

def hidden_things():
    """What Lanternsight shows: runes in the desk's wood, a key on the chalk ledge, a little door in the panelling.
    Not in the still at all; the 'secret' pass is them alone, glowing, for the game to sweep in."""
    g = (1.0, .82, .5)
    rm = emit('Rune glow', g, 6.0); glowing(rm.node_tree.nodes['Emission'].inputs['Strength'], 'secret')
    k = Kit()
    k.add(*H.torus_geo(.12, .003, 64, 4), rm)
    k.add(*H.torus_geo(.095, .002, 64, 4), rm)
    rr = random.Random(7)
    for i in range(9):                                    # nine glyphs round the ring, original sigils of straight strokes
        a = i * 2 * math.pi / 9
        cx, cy = math.cos(a) * .107, math.sin(a) * .107
        for s in range(rr.randint(2, 3)):
            ang, ln = rr.uniform(0, math.pi), rr.uniform(.008, .014)
            k.box(-ln, ln, -.0012, .0012, 0, .0008, rm, TRS((cx + rr.uniform(-.004, .004), cy + rr.uniform(-.004, .004), 0), (0, 0, ang)))
    for i in range(3):                                    # an eye in the middle
        a = i * 2 * math.pi / 3 + math.pi / 2
        k.box(-.04, .04, -.0015, .0015, 0, .0008, rm, TRS((math.cos(a) * .023, math.sin(a) * .023, 0), (0, 0, a + math.pi / 2)))
    o = k.build('Hidden runes'); o.location = RUNES_AT + Vector((0, 0, .0006)); o.visible_shadow = False
    tag([o], SECRET, 'runes')
    tag([lamp(point_light('Rune light', RUNES_AT + Vector((0, 0, .06)), 2.5, g, .1), 'secret')], SECRET, 'runes')
    km = emit('Key glow', (1.0, .78, .45), 4.0); glowing(km.node_tree.nodes['Emission'].inputs['Strength'], 'secret')
    k = Kit()
    k.add(*H.torus_geo(.022, .005, 20, 6), km, TRS((-.05, 0, .005)))
    k.lathe([(0, 0), (.004, 0), (.004, .09), (0, .09)], km, n=8, mtx=TRS((-.028, 0, .005), (0, math.radians(90), 0)))
    k.box(.03, .042, -.004, .004, -.002, .012, km, TRS((0, 0, .002)))
    k.box(.046, .058, -.004, .004, -.002, .008, km, TRS((0, 0, .002)))
    o = k.build('Hidden key'); o.location = KEY_AT; o.rotation_euler = (0, 0, .25); o.scale = (2.2,) * 3; o.visible_shadow = False
    tag([o], SECRET, 'key')
    tag([lamp(point_light('Key light', KEY_AT + Vector((0, -.06, .05)), 2.0, (1, .78, .45), .05), 'secret')], SECRET, 'key')
    dm = emit('Door glow', (1.0, .8, .5), 5.0); glowing(dm.node_tree.nodes['Emission'].inputs['Strength'], 'secret')
    w, hgt, t = .32, .86, .012
    pts = [(-w, 0), (-w, hgt - w)] + [(w * math.cos(a), hgt - w + w * .9 * math.sin(a)) for a in [math.pi - i * math.pi / 18 for i in range(19)]] + [(w, 0)]
    k = Kit()
    for (x0_, z0_), (x1_, z1_) in zip(pts, pts[1:]):
        ln = math.hypot(x1_ - x0_, z1_ - z0_); ang = math.atan2(z1_ - z0_, x1_ - x0_)
        k.box(0, ln, -.002, .002, -t / 2, t / 2, dm, TRS((x0_, 0, z0_), (0, -ang, 0)))
    k.lathe(ball(.014, 4), dm, n=10, mtx=TRS((w * .55, -.003, .42)))
    k.box(-.004, .004, -.002, .002, -.028, 0, dm, TRS((w * .55, 0, .42)))
    o = k.build('Hidden door'); o.location = DOOR_AT; o.visible_shadow = False
    tag([o], SECRET, 'door')
    tag([lamp(rect_light('Door light', (DOOR_AT.x, DOOR_AT.y - .05, .45), (90, 0, 0), .6, .85, 6, (1, .78, .45)), 'secret')], SECRET, 'door')
    if PIECE != 'secret':
        for objs in SECRET.values():
            for o in objs:
                if o.type != 'LIGHT': o.hide_render = True
                else: o.data.energy = 0

def owl_film():
    pv = OWL['pivot']
    for i in range(OWL_FRAMES):
        pv.rotation_euler = (0, 0, math.radians(OWL_YAW0 + i * OWL_STEP)); pv.keyframe_insert('rotation_euler', frame=i + 1)
    for fc in pv.animation_data.action.fcurves if hasattr(pv.animation_data.action, 'fcurves') else []:
        for kp in fc.keyframe_points: kp.interpolation = 'CONSTANT'

def owl_notes(cam):
    """Where the eyes are on screen at every frame of the owl's film (worked out, not played, so the still stays put)."""
    body, pv = OWL['body'], OWL['pivot']
    bpy.context.view_layer.update()
    eyes = []
    for i in range(OWL_FRAMES):
        R_ = Matrix.Rotation(math.radians(OWL_YAW0 + i * OWL_STEP), 4, 'Z')
        M_ = body.matrix_world @ Matrix.Translation(pv.location) @ R_
        eyes.append([screen(cam, M_ @ e.location) for e in OWL['eyes']])
    p = OWL_AT
    z_ = OWL_SIZE
    pts = [screen(cam, (p.x + dx * z_, p.y + dy * z_, p.z + dz * z_)) for dx in (-.24, .24) for dy in (-.24, .24) for dz in (.0, .68)]
    return eyes, crop_px(pts)

def crop_px(pts, pad=0):
    xs, ys = [q[0] for q in pts], [q[1] for q in pts]
    X0, X1 = math.floor(max(0, min(xs)) * 1920 / 2) * 2 - pad, math.ceil(min(1, max(xs)) * 1920 / 2) * 2 + pad
    Y0, Y1 = math.floor(max(0, min(ys)) * 1080 / 2) * 2 - pad, math.ceil(min(1, max(ys)) * 1080 / 2) * 2 + pad
    return [max(0, X0), max(0, Y0), min(1920, X1), min(1080, Y1)]

def bbox_screen(cam, objs):
    pts = []
    for o in objs:
        if o.type == 'LIGHT': continue
        for c in o.bound_box: pts.append(screen(cam, o.matrix_world @ Vector(c)))
    xs, ys = [q[0] for q in pts], [q[1] for q in pts]
    return [round(min(xs), 4), round(min(ys), 4), round(max(xs), 4), round(max(ys), 4)]

def adv_notes(cam):
    bpy.context.view_layer.update()
    eyes, crop = owl_notes(cam)
    def box_at(objs):
        b = bbox_screen(cam, objs); return {'box': b, 'at': [round((b[0] + b[2]) / 2, 4), round((b[1] + b[3]) / 2, 4)]}
    return {
        'owl': {'crop': crop, 'frames': OWL_FRAMES, 'yaw0': OWL_YAW0, 'step': OWL_STEP, 'eyes': eyes, 'at': screen(cam, OWL_AT + Vector((0, 0, .46 * OWL_SIZE)))},
        'tin': box_at(REMOVABLE['tin']),
        'shelf': {name: box_at(REMOVABLE[name]) for name in CALLABLE},
        'secret': {name: box_at(objs) for name, objs in SECRET.items()},
        'sneak': [screen(cam, p) for p in SNEAK],
    }

def lanterns():
    """Two brass lanterns hung on chains from the beams, each with a fat candle burning inside."""
    lg = H.lantern_glass()
    for i, (x, y, z) in enumerate(((-2.55, 2.6, 3.05), (2.55, 2.9, 3.1))):
        k = Kit()
        k.lathe([(0, 0), (.1, 0), (.12, .03), (.12, .05), (.08, .06), (0, .06)], MAT['brass'], n=6)
        k.lathe([(.11, .06), (.11, .36)], lg, n=6)
        for j in range(6):
            a = j * math.pi / 3
            k.box(-.008, .008, -.008, .008, .05, .37, MAT['brass'], TRS((math.cos(a) * .115, math.sin(a) * .115, 0)))
        k.lathe([(0, .36), (.13, .36), (.13, .38), (.06, .48), (.02, .52), (0, .53)], MAT['brass'], n=6)
        k.add(*H.torus_geo(.04, .007, 16, 6), MAT['brass'], TRS((0, 0, .57), (math.radians(90), 0, 0)))
        k.lathe([(0, .06), (.04, .06), (.04, .2), (0, .2)], MAT['wax'], n=12)
        k.lathe([(0, 0), (.012, .013), (.012, .032), (.005, .06), (0, .072)], MAT['candle_flame'], loc=(0, 0, .205), n=8)
        # the chain, link by link, up to the beam
        for j in range(int((CEIL - z - .6) / .05)):
            k.add(*H.torus_geo(.02, .004, 10, 4, 1.6), MAT['iron'], TRS((0, 0, .62 + j * .05), (math.radians(90), 0, (j % 2) * math.pi / 2)))
        o = k.build(f'Lantern {i}'); o.location = (x, y, z)
        lamp(point_light(f'Lantern light {i}', (x, y, z + .28), 80, (1, .6, .28), .05), 'warm')
        # a sprig of mistletoe tied under one of them
        if i == 0:
            mk = Kit()
            for j in range(9):
                a = j * 2 * math.pi / 9
                mk.add([(0, 0, 0), (.06, -.015, -.02), (.1, 0, -.03), (.06, .015, -.02)], [(0, 1, 2, 3)], MAT['holly'], TRS((0, 0, 0), (0, R.uniform(.3, .8), a)))
            for j in range(6): mk.lathe(ball(.01, 4), MAT['cream'], n=6, loc=(R.uniform(-.04, .04), R.uniform(-.04, .04), -.035))
            o = mk.build('Mistletoe'); o.location = (x, y, z - .06)

def hanging_stars():
    """Gold paper stars hung on threads near the ceiling, turning a little."""
    for i, (x, y, z) in enumerate(((-1.5, 4.8, 3.72), (-2.1, 5.2, 3.5), (1.4, 4.9, 3.78), (1.95, 5.3, 3.48), (-2.6, 5.4, 3.86), (2.9, 4.6, 3.7), (-1.3, 3.9, 3.3))):
        pts = []
        for j in range(10):
            a = math.pi / 2 + j * math.pi / 5; rr = .1 if j % 2 == 0 else .042
            pts.append((rr * math.cos(a), rr * math.sin(a)))
        st = prism(f'Paper star {i}', pts, -.006, .006, MAT['star'], 'y', .002)
        st.location = (x, y, z); st.rotation_euler = (0, 0, R.uniform(-.7, .7))
        thread = mesh_from(f'Thread {i}', [(x - .001, y, z + .1), (x + .001, y, z + .1), (x + .001, y, CEIL), (x - .001, y, CEIL)], [(0, 1, 2, 3)])
        assign(thread, MAT['linen'])

def tree_and_presents():
    x, y = TREE_AT
    H.LIGHTS['tree'] = []
    H.tree('Classroom tree', x, y, .3, 3.0, .95, 110, 28, star=True, light=40)
    for o in H.LIGHTS['tree']: lamp(o, 'warm')
    tub = Kit(); tub.lathe([(0, 0), (.36, 0), (.42, .32), (0, .32)], MAT['oak'], n=20); tub.lathe([(.37, .06), (.4, .06), (.42, .27), (.44, .3), (.4, .3)], MAT['brass'], n=20)
    o = tub.build('Tree tub'); o.location = (x, y, 0)
    # presents round its foot and in front of it
    k = Kit()
    for i, (px, py, w_, d_, h_, rot) in enumerate(((3.55, 2.95, .34, .3, .26, .3), (3.9, 2.6, .26, .26, .2, -.2), (3.25, 3.4, .22, .2, .34, .1),
                                                  (4.0, 3.05, .4, .3, .14, .5), (3.45, 2.6, .18, .18, .16, -.5), (3.62, 3.0, .2, .2, .14, .9))):
        wr = ROOM['wrap'][i % 5]; rb = ROOM['ribbon'][i % 3]
        z0 = .26 if i == 5 else 0
        mt = TRS((px, py, z0), (0, 0, rot))
        k.box(-w_ / 2, w_ / 2, -d_ / 2, d_ / 2, 0, h_, wr, mt)
        k.box(-w_ / 2 - .003, w_ / 2 + .003, -.02, .02, -.002, h_ + .003, rb, mt)
        k.box(-.02, .02, -d_ / 2 - .003, d_ / 2 + .003, -.002, h_ + .003, rb, mt)
        for sg in (-1, 1):
            k.box(-.05, .05, -.012, .012, -.025, .025, rb, mt @ TRS((sg * .045, 0, h_ + .025), (0, sg * .5, 0)))
    k.build('Presents')

def lights():
    lamp(rect_light('Room fill', (0, -2.8, 3.6), (68, 0, 0), 6.0, 2.0, 210, (1, .66, .4)), 'warm')
    lamp(rect_light('Board wash', (0, 4.6, CEIL - .35), (28, 0, 0), 5.0, .3, 70, (1, .7, .45)), 'warm')
    lamp(rect_light('Desk glow', (0, .2, 2.6), (8, 0, 0), 2.6, 1.0, 40, (1, .66, .42)), 'warm')
    lamp(point_light('Bookcase glow', (-4.2, 3.2, 2.6), 45, (1, .6, .3), .2), 'warm')
    lamp(point_light('Lumos', ORB_AT, 380, (1, .93, .78), .12), 'lumos')

def haze(density=.0035):
    o = block('Room air', -XW + .02, XW - .02, YF + .02, YB - .1, .02, CEIL - .35, mat('Air', (1, 1, 1), 1))
    m, out = bare('Room air')
    pv = N(m, 'ShaderNodeVolumePrincipled'); pv.inputs['Density'].default_value = density
    pv.inputs['Anisotropy'].default_value = .5; pv.inputs['Color'].default_value = (1, .92, .82, 1)
    L(m, pv.outputs[0], out.inputs['Volume'])
    assign(o, m); o.visible_shadow = False

# ---------- light passes ----------
def only(group):
    """Everything dark but one group of lights (and what glows with it)."""
    for o in bpy.data.objects:
        if o.type == 'LIGHT' and o.get('grp', '') != group: o.data.energy = 0
    for sock, base, g in GLOW:
        if g != group: sock.default_value = 0 if not sock.is_linked else sock.default_value
    w = S.world.node_tree
    for nd in w.nodes:
        if nd.type == 'BACKGROUND':
            for l_ in list(w.links):
                if l_.to_socket == nd.inputs['Strength']: w.links.remove(l_)
            nd.inputs['Strength'].default_value = 0
    if group == 'fire':
        ROOM['coals'].node_tree.nodes['Principled BSDF'].inputs['Emission Strength'].default_value = ROOM['coals']['fire_glow']
    if group == 'blaze':
        ROOM['coals'].node_tree.nodes['Principled BSDF'].inputs['Emission Strength'].default_value = ROOM['coals']['fire_glow'] * 1.6

def base_state():
    """The still and the film: every light of the room, the moon, the sky; the brazier cold, the chest shut."""
    for o in bpy.data.objects:
        if o.type == 'LIGHT' and o.get('grp', '') in ('fire', 'lumos', 'blaze', 'chest'): o.data.energy = 0

# ---------- the chest film ----------
def chest_film():
    hinge = bpy.data.objects[LID['hinge']]
    gm, st, tl = TREASURE
    es = gm.node_tree.nodes['Emission'].inputs['Strength']
    def kr(f, deg):
        hinge.rotation_euler = (math.radians(deg), 0, 0); hinge.keyframe_insert('rotation_euler', frame=f)
    for f, dg in ((1, 0), (14, 0), (17, -4), (20, -1), (36, -104), (40, -99), (72, -99), (90, 0), (93, -2), (95, 0)):
        kr(f, dg)
    # the lock: a click, it drops open, and shuts again at the end
    LOCK.rotation_euler = (0, 0, 0); LOCK.keyframe_insert('rotation_euler', frame=6)
    LOCK.rotation_euler = (math.radians(-80), 0, 0); LOCK.keyframe_insert('rotation_euler', frame=12)
    LOCK.keyframe_insert('rotation_euler', frame=90)
    LOCK.rotation_euler = (0, 0, 0); LOCK.keyframe_insert('rotation_euler', frame=96)
    for f, v in ((1, 0), (18, 0), (34, 18), (44, 12), (60, 14), (80, 6), (90, 0)):
        es.default_value = v; es.keyframe_insert('default_value', frame=f)
    for f, v in ((1, 0), (18, 0), (34, 22), (44, 14), (60, 16), (80, 6), (90, 0)):
        tl.data.energy = v; tl.data.keyframe_insert('energy', frame=f)
    # gold motes rising out of the open chest
    mote = emit('Chest mote', (1.0, .72, .3), 10.0)
    mk = Kit(); mk.lathe(ball(.004, 3), mote, n=6); src = mk.build('Chest mote mesh', False)
    p = CHEST_AT
    for i in range(26):
        f0 = R.randint(24, 62)
        x, y = p.x + R.uniform(-.14, .14), p.y + R.uniform(-.08, .08)
        o = put(src, f'Chest mote {i}', (x, y, p.z + .2)); o.visible_shadow = False
        key(o, 1, loc=(x, y, p.z + .2), scale=0.0); key(o, f0, loc=(x, y, p.z + .2), scale=0.0)
        key(o, f0 + 4, scale=R.uniform(.8, 1.5))
        key(o, f0 + 34, loc=(x + R.uniform(-.06, .06), y + R.uniform(-.04, .04), p.z + .2 + R.uniform(.25, .5)), scale=0.0)

# ---------- finishing ----------
def post(vignette=True):
    tree_ = bpy.data.node_groups.new('Glow', 'CompositorNodeTree')
    S.compositing_node_group = tree_
    nt = tree_
    rl = nt.nodes.new('CompositorNodeRLayers')
    nt.interface.new_socket('Image', in_out='OUTPUT', socket_type='NodeSocketColor')
    go = nt.nodes.new('NodeGroupOutput')
    gl = nt.nodes.new('CompositorNodeGlare')
    gl.inputs['Type'].default_value = 'Fog Glow'
    gl.inputs['Quality'].default_value = 'High'
    for name, v in (('Threshold', 1.0), ('Strength', float(A.get('glare', .7))), ('Size', .8), ('Saturation', 1.0)):
        if name in gl.inputs: gl.inputs[name].default_value = v
    nt.links.new(rl.outputs['Image'], gl.inputs['Image'])
    last = gl.outputs['Image']
    if vignette:
        el = nt.nodes.new('CompositorNodeEllipseMask')
        el.inputs['Size'].default_value = (1.3, 1.2); el.inputs['Position'].default_value = (.5, .5)
        bl = nt.nodes.new('CompositorNodeBlur'); bl.inputs['Size'].default_value = (300, 300)
        nt.links.new(el.outputs['Mask'], bl.inputs['Image'])
        vm = nt.nodes.new('ShaderNodeMapRange'); vm.inputs['To Min'].default_value = .7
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
    return cam

def screen(cam, p):
    from bpy_extras.object_utils import world_to_camera_view
    q = world_to_camera_view(S, cam, Vector(p)); return [round(q.x, 4), round(1 - q.y, 4)]

def notes(cam):
    S.render.resolution_x, S.render.resolution_y = 1920, 1080
    bpy.context.view_layer.update()
    wins = []
    for sg in (-1, 1):
        xc = sg * WIN_X
        gp = [(-WIN_W, WIN_SILL), (WIN_W, WIN_SILL)] + arch_pts(WIN_W, WIN_RA, WIN_SPRING)[::-1]
        wins.append([screen(cam, (xc + u, YB + .42, z)) for u, z in gp])
    b = BRAZIER_AT
    return {
        'size': [1920, 1080], 'fov': CAM['fov'],
        'windows': wins,
        'brazier': screen(cam, (b.x, b.y, b.z + .22)),                       # the top of the coals: the flame's root
        'brazierTop': screen(cam, (b.x, b.y, b.z + .62)),
        'papers': screen(cam, (PAPERS_AT.x, PAPERS_AT.y, PAPERS_AT.z + .04)),
        'papersTop': screen(cam, (PAPERS_AT.x, PAPERS_AT.y, PAPERS_AT.z + .5)),
        'chest': screen(cam, (CHEST_AT.x, CHEST_AT.y, CHEST_AT.z + .12)),
        'orb': screen(cam, ORB_AT),
        'board': [screen(cam, (-BOARD['x'], BOARD['y'], BOARD['z1'])), screen(cam, (BOARD['x'], BOARD['y'], BOARD['z0']))],
        'chestFilm': chest_crop(cam), 'fps': FPS, 'chestFrames': 100,
    }

def chest_crop(cam):
    p = CHEST_AT
    pts = [screen(cam, (p.x + dx, p.y + dy, p.z + dz)) for dx in (-.27, .27) for dy in (-.2, .4) for dz in (-.03, .62)]
    xs, ys = [q[0] for q in pts], [q[1] for q in pts]
    x0, x1 = max(0, min(xs)), min(1, max(xs)); y0, y1 = max(0, min(ys)), min(1, max(ys))
    # round to whole pixels so the film sits exactly on the still
    X0, X1 = math.floor(x0 * 1920 / 2) * 2, math.ceil(x1 * 1920 / 2) * 2
    Y0, Y1 = math.floor(y0 * 1080 / 2) * 2, math.ceil(y1 * 1080 / 2) * 2
    return [X0, Y0, X1, Y1]

def build():
    H.SPRIG = H.sprig_kit()
    for Lf in (.4, .7, 1.0):
        H.FRONDS[Lf] = H.frond_kit(Lf, MAT['needles']).build(f'Fir frond {Lf}', False)
    world_sky(); outside()
    shell(); board(); windows_dressing(); desk(); chest(); brazier(); papers()
    quillby_corner(); lanterns(); hanging_stars(); tree_and_presents(); lights()
    owl(); tin(); shelf(); hidden_things()
    if float(A.get('air', .0035)) > 0: haze(float(A.get('air', .0035)))
    return build_camera()

def main():
    cam = build()
    if PASS: only(PASS)
    else: base_state()
    if CHEST: chest_film()
    if OWLF: owl_film()
    if PIECE == 'empty':                                  # the room with the curios and the tin taken away
        for objs in REMOVABLE.values():
            for o in objs: o.hide_render = True
    if PIECE == 'items':                                  # only the curios and the tin, cut out (everything else holds out)
        S.render.film_transparent = True
        keep = {o.name for objs in REMOVABLE.values() for o in objs}
        for o in bpy.data.objects:
            if o.type == 'MESH' and o.name not in keep: o.is_holdout = True
        if 'Room air' in bpy.data.objects: bpy.data.objects['Room air'].hide_render = True
    post(vignette=not PASS)
    if A.get('mute'):
        for grp in A['mute'].split(','):
            for o in bpy.data.objects:
                if o.type == 'LIGHT' and o.get('grp', '') == grp: o.data.energy = 0
    info = notes(cam)
    adv = adv_notes(cam); info.update(adv)
    print('ADV', json.dumps({k: v for k, v in adv.items() if k != 'owl'}), json.dumps({k: v for k, v in adv['owl'].items() if k != 'eyes'}), adv['owl']['eyes'][16])
    if A.get('save') and STILL:
        with open(os.path.join(HERE, '..', 'media', 'classroom.json'), 'w') as f: json.dump(info, f)
    name = 'classroom' if STILL else f'classroom-{PIECE}'
    if CHEST:
        X0, Y0, X1, Y1 = info['chestFilm']
        S.render.use_border = S.render.use_crop_to_border = True
        S.render.border_min_x, S.render.border_max_x = X0 / 1920, X1 / 1920
        S.render.border_min_y, S.render.border_max_y = 1 - Y1 / 1080, 1 - Y0 / 1080
        finish(name, (1, 100), (1920, 1080), preview_frame=40)
    elif OWLF:
        X0, Y0, X1, Y1 = info['owl']['crop']
        S.render.use_border = S.render.use_crop_to_border = True
        S.render.border_min_x, S.render.border_max_x = X0 / 1920, X1 / 1920
        S.render.border_min_y, S.render.border_max_y = 1 - Y1 / 1080, 1 - Y0 / 1080
        finish(name, (1, OWL_FRAMES), (1920, 1080), preview_frame=17)
    else:
        finish(name, (1, 1), (1920, 1080), preview_frame=1)

main()
