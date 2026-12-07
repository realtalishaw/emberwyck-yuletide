"""Dressing the Great Tree (an optional game before the Yuletide Ball): the Great Hall's fir, still bare, seen
from the aisle, with a basket for the ornaments on the dais. Built on blender/hall.py (imported for its parts;
hall.py itself is not changed).

Pieces:
    tree        1920 x 1080 still, opaque, in two lights (the game adds the difference as the tree's lights):
                    --state bare   the fir with no lights, no baubles, no star; the hall lit as for the feast
                    --state lit    the same with a string of warm-white lights wound round it, and its inner glow
                --save on the bare one writes media/tree.json: where the hooks, the star, the basket are on screen
    ornaments   2304 x 384, transparent: nine ornaments in a row (eight to hang, then the star), lit like the hall,
                for the game to cut into sprites

    MODAL_PROFILE=kalosa-lookbench uvx --python 3.12 modal run blender/cloud.py::build --script tree.py --args "--piece tree --state bare --save"
    MODAL_PROFILE=kalosa-lookbench uvx --python 3.12 modal run blender/cloud.py::render --piece tree-bare --frames 1
"""
import os, sys, math, json, random
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import hall as H
from hall import *
import bpy
from mathutils import Vector

A = H.A
PIECE = A.get('piece', 'tree')
STATE = A.get('state', 'bare')
RT = random.Random(41)
S = bpy.context.scene

CAM = ((0.0, 10.6, 1.95), 12.5, 20.0)      # where the player stands in the aisle: place, tilt up (deg), lens (mm)
BASKET = (-2.55, 19.0)
def Rad(t): return H.TREE_R * max(0.0, 1 - t) ** .92 + .05
# the eight hooks: (height up the tree 0..1, turn from the front in degrees)
HOOKS = [(.14, -38), (.15, 36), (.31, -56), (.33, 2), (.30, 58), (.49, -30), (.5, 31), (.67, -2)]

def hook_point(t, deg):
    a = math.radians(-90 + deg)                 # -90: facing the camera (down the hall, -y)
    rr = Rad(t) * .93
    return Vector((H.TREE[0] + rr * math.cos(a), H.TREE[1] + rr * math.sin(a), H.DAIS_Z + .3 + t * H.TREE_H * .88))

def strip_tree():
    gone = ('Great tree lights and baubles', 'Great tree bead rope', 'Great tree star', 'Great tree star stem', 'Great tree star light', 'High')
    for o in list(bpy.data.objects):
        if o.name.startswith(gone): bpy.data.objects.remove(o, do_unlink=True)
    # the lantern hangs high over the tree, its glass empty: in this picture it is out of the way, so take it down
    for o in list(bpy.data.objects):
        if o.name in ('The Lantern', 'Lantern chain', 'Chain rose') or o.name.startswith('Lantern'):
            bpy.data.objects.remove(o, do_unlink=True)

def bulbs(on):
    """A string of lights wound round the tree, warm white (the game tints them with the player's house colour)."""
    m = emit('Tree string light', (1.0, .9, .78), 16.0 if on else 0.0)
    if not on:                                  # unlit: little glass bulbs that catch the hall's light
        m = mat('Tree bulb glass', (.5, .45, .38), .15, transmission=.6)
    k = Kit(); n = 460
    for i in range(n):
        u = i / n; t = 1 - math.sqrt(1 - u * .96)
        a = i * 2.39996 + RT.uniform(-.1, .1)
        rr = Rad(t) * RT.uniform(.88, 1.0)
        zz = H.DAIS_Z + .35 + t * H.TREE_H * .9
        k.lathe(ball(.034, 4), m, loc=(H.TREE[0] + rr * math.cos(a), H.TREE[1] + rr * math.sin(a), zz), n=6)
    o = k.build('Tree string lights'); o.visible_shadow = False
    for o in bpy.data.objects:
        if o.type == 'LIGHT' and o.name.startswith('Great tree inner light'):
            o.data.energy = o.data.energy * (1.0 if on else .1)
            o.data.color = (1, .82, .62) if on else o.data.color

def basket():
    """A round wicker basket lined with crimson velvet, on the dais, for the ornaments."""
    x, y = BASKET; z = H.DAIS_Z
    wick = mat('Wicker', (.2, .12, .055), .7)
    n_, l_, p_ = nodes(wick)
    tc = n_.new('ShaderNodeTexCoord'); w = n_.new('ShaderNodeTexWave'); w.wave_type = 'BANDS'; w.bands_direction = 'Z'
    w.inputs['Scale'].default_value = 26.0; w.inputs['Distortion'].default_value = 2.0
    l_.new(tc.outputs['Object'], w.inputs['Vector'])
    ck = n_.new('ShaderNodeTexChecker'); ck.inputs['Scale'].default_value = 30.0
    ck.inputs['Color1'].default_value = (.24, .15, .07, 1); ck.inputs['Color2'].default_value = (.13, .075, .035, 1)
    l_.new(tc.outputs['Object'], ck.inputs['Vector']); l_.new(ck.outputs['Color'], p_.inputs['Base Color'])
    bp = n_.new('ShaderNodeBump'); bp.inputs['Strength'].default_value = .6
    l_.new(w.outputs['Fac'], bp.inputs['Height']); l_.new(bp.outputs['Normal'], p_.inputs['Normal'])
    k = Kit()
    k.lathe([(0, 0), (.36, 0), (.44, .1), (.5, .28), (.53, .3), (.5, .31), (.46, .29), (.42, .1), (0, .06)], wick, n=40)
    o = k.build('Ornament basket'); o.location = (x, y, z)
    cloth = Kit()
    cloth.lathe([(0, .14), (.3, .16), (.44, .24), (.5, .32), (.52, .36), (.5, .3)], MAT['velvet'], n=32)
    for i in range(6):                           # folds of the velvet spilling over the rim
        a = i * 1.05 + .3
        cloth.lathe(ball(.09, 5), MAT['velvet'], loc=(.48 * math.cos(a), .48 * math.sin(a), .31), n=8)
    c = cloth.build('Basket velvet'); c.location = (x, y, z)
    # a handle arching over it, side to side
    cu = bpy.data.curves.new('Basket handle', 'CURVE'); cu.dimensions = '3D'; cu.bevel_depth = .025; cu.bevel_resolution = 3
    sp = cu.splines.new('POLY'); pts = [(x + .5 * math.cos(math.pi * i / 24), y + .05, z + .3 + .42 * math.sin(math.pi * i / 24)) for i in range(25)]
    sp.points.add(len(pts) - 1)
    for p, q in zip(sp.points, pts): p.co = (*q, 1)
    ho = bpy.data.objects.new('Basket handle', cu); link(ho); cu.materials.append(wick)
    point_light('Basket glow', (x + .3, y - 1.2, z + 1.6), 25, (1, .75, .5), .4, 'fill')
    return (x, y, z + .32)

def screen(cam, p):
    from bpy_extras.object_utils import world_to_camera_view
    q = world_to_camera_view(S, cam, Vector(p)); return [round(q.x, 4), round(1 - q.y, 4)]

def notes(cam, top):
    bpy.context.view_layer.update()
    def px_size(p, metres):                     # how many pixels (of 1920) a length here comes to
        a = screen(cam, p); b = screen(cam, Vector(p) + Vector((metres, 0, 0)))
        return round(abs(b[0] - a[0]) * 1920, 1)
    hooks = [{'at': screen(cam, hook_point(t, d)), 'px': px_size(hook_point(t, d), .2)} for t, d in HOOKS]
    star = (H.TREE[0], H.TREE[1], H.DAIS_Z + H.TREE_H + .32)
    out = {'size': [1920, 1080], 'hooks': hooks, 'star': screen(cam, star), 'starPx': px_size(star, .9),
           'basket': screen(cam, top), 'basketPx': px_size(top, 1.0),
           'tree': {'top': screen(cam, (0, H.TREE[1], H.DAIS_Z + H.TREE_H + .8)), 'foot': screen(cam, (0, H.TREE[1] - H.TREE_R, H.DAIS_Z)),
                    'left': screen(cam, (-H.TREE_R, H.TREE[1] - H.TREE_R * .4, H.DAIS_Z + .6)), 'right': screen(cam, (H.TREE_R, H.TREE[1] - H.TREE_R * .4, H.DAIS_Z + .6))}}
    with open(os.path.join(H.HERE, '..', 'media', 'tree.json'), 'w') as f: json.dump(out, f)
    print('JSON', out)

def build_tree():
    cam, hinges = H.build()
    for h in hinges: h.rotation_euler = (0, 0, math.radians(97 if h.location.x < 0 else -97))
    strip_tree()
    top = basket()
    bulbs(STATE == 'lit')
    H.haze_volume(.006)
    (x, y, z), pitch, lens = CAM
    cam.location = (x, y, z); H.aim_cam(cam, pitch); cam.data.lens = lens
    H.post()
    S.cycles.samples = 256
    notes(cam, top)
    finish(f'tree-{STATE}', (1, 1), (1920, 1080), preview_frame=1)

# ---------- the ornaments, for the game to hang ----------
def build_ornaments():
    S.render.film_transparent = True
    S.cycles.samples = 160
    # a warm room for the glass to reflect: soft glowing panels round about, darkness behind
    S.world.node_tree.nodes['Background'].inputs[0].default_value = (.16, .1, .055, 1)
    for i, (loc, col, e) in enumerate((((-6, -4, 5), (1, .7, .4), 900), ((6, -3, 2), (.6, .7, 1), 300), ((0, 6, 4), (1, .6, .3), 500), ((0, -8, -2), (1, .8, .6), 120))):
        area_light(f'Panel {i}', loc, (0, 0, 0), e, col, size=4.0)
    def glass(name, col, rough=.05, frost=0.0):
        m = mat(name, col, rough + frost * .35, coat=1.0, coat_roughness=.02 + frost * .2)
        return m
    gilt = H.MAT['gilt']; gold = H.MAT['gold']
    mats = {
        'crimson': glass('Crimson glass', (.42, .012, .02)),
        'emerald': glass('Emerald frost', (.02, .22, .08), frost=.6),
        'midnight': glass('Midnight glass', (.02, .03, .18)),
        'goldrib': gold,
        'silver': metal('Mirror silver', (.92, .93, .96), .2, .06),
        'violet': glass('Violet glass', (.2, .03, .3)),
        'ice': mat('Ice glass', (.72, .84, .97), .18, coat=1.0, coat_roughness=.03, subsurface=.25),
        'rose': glass('Rose gold glass', (.7, .32, .22), .12),
    }
    W = 1.0
    def cap(k, top):
        k.lathe([(0, top), (.07, top), (.075, top + .06), (.06, top + .08), (0, top + .08)], gilt, n=16)
        k.add(*torus_geo(.035, .009, 12, 6), gilt, TRS((0, 0, top + .115), (math.pi / 2, 0, 0)))
        return top + .15
    def put_row(i, k, name):
        o = k.build(name); o.location = ((i - 4) * W, 0, 0)
        return o
    tops = []
    # 1 crimson ball with a gold band
    k = Kit(); k.lathe(ball(.3, 18), mats['crimson'], loc=(0, 0, 0), n=32); k.add(*torus_geo(.3, .018, 40, 6), gold, TRS((0, 0, 0)))
    tops.append(cap(k, .29)); put_row(0, k, 'Orn crimson')
    # 2 frosted emerald ball with gold dots
    k = Kit(); k.lathe(ball(.29, 18), mats['emerald'], n=32)
    for j in range(14):
        a = j * 2.4; e = (j % 5 - 2) * .25
        k.lathe(ball(.025, 4), gold, loc=(.29 * math.cos(e) * math.cos(a), .29 * math.cos(e) * math.sin(a), .29 * math.sin(e)), n=6)
    tops.append(cap(k, .28)); put_row(1, k, 'Orn emerald')
    # 3 a gold teardrop finial, ribbed
    prof = [(0, -.55)] + [(.26 * math.sin(math.pi * (j / 20)) ** 1.3 * (1 - .25 * (j / 20)), -.55 + .8 * j / 20) for j in range(1, 21)] + [(0, .25)]
    k = Kit(); k.lathe(prof, mats['goldrib'], n=12, smooth=False); tops.append(cap(k, .22)); put_row(2, k, 'Orn finial')
    # 4 midnight blue ball with a silver star band
    k = Kit(); k.lathe(ball(.3, 18), mats['midnight'], n=32)
    for j in range(8):
        a = j * math.pi / 4
        k.lathe(ball(.03, 4), mats['silver'], loc=(.3 * math.cos(a), .3 * math.sin(a), 0), n=6)
    k.add(*torus_geo(.296, .01, 40, 6), mats['silver'], TRS((0, 0, .1))); k.add(*torus_geo(.296, .01, 40, 6), mats['silver'], TRS((0, 0, -.1)))
    tops.append(cap(k, .29)); put_row(3, k, 'Orn midnight')
    # 5 a silver bell
    prof = [(0, -.28), (.3, -.28), (.31, -.24), (.24, -.16), (.17, 0), (.15, .12), (.12, .2), (0, .22)]
    k = Kit(); k.lathe(prof, mats['silver'], n=28); k.lathe(ball(.05, 6), gold, loc=(0, 0, -.3), n=10); tops.append(cap(k, .2)); put_row(4, k, 'Orn bell')
    # 6 violet glass onion
    prof = [(0, -.4), (.05, -.36), (.2, -.2), (.29, -.02), (.25, .12), (.12, .22), (.06, .28), (0, .3)]
    k = Kit(); k.lathe(prof, mats['violet'], n=28); k.add(*torus_geo(.27, .012, 36, 6), gold, TRS((0, 0, -.06))); tops.append(cap(k, .28)); put_row(5, k, 'Orn onion')
    # 7 a long icicle of clear glass
    prof = [(0, -.7)] + [(.11 * (j / 16) ** .8, -.7 + .9 * j / 16) for j in range(1, 17)] + [(0, .2)]
    k = Kit(); k.lathe(prof, mats['ice'], n=8, smooth=False); tops.append(cap(k, .18)); put_row(6, k, 'Orn icicle')
    # 8 rose-gold ball, ridged
    k = Kit(); k.lathe([(.3 * math.sin(math.pi * j / 18) * (1 + .03 * math.cos(j * 2)), -.3 * math.cos(math.pi * j / 18)) for j in range(19)], mats['rose'], n=24, smooth=False)
    tops.append(cap(k, .29)); put_row(7, k, 'Orn rose')
    # 9 the star: a deep five-pointed star of gold, lit from within
    star_m = metal('Tree star gold', (1.0, .78, .36), .14, .05)
    H.P(star_m).inputs['Emission Color'].default_value = (1, .74, .36, 1); H.P(star_m).inputs['Emission Strength'].default_value = .35
    pts = []
    for j in range(10):
        a = math.pi / 2 + j * math.pi / 5; rr = .44 if j % 2 == 0 else .19
        pts.append((rr * math.cos(a), rr * math.sin(a)))
    st = prism('Orn star', pts, -.07, .07, star_m, 'y', .03); st.location = (4 * W, 0, .02)
    tops.append(.5)
    cam = camera((0, -12, 0), (0, 0, 0), name='Row camera')
    cam.data.type = 'ORTHO'; cam.data.ortho_scale = 9 * W
    S.render.resolution_x, S.render.resolution_y = 2304, 384      # (before the notes: the picture's shape decides where things fall)
    bpy.context.view_layer.update()
    cells = []
    for i, tp in enumerate(tops):
        cells.append({'top': screen(cam, ((i - 4) * W, 0, tp))})
    with open(os.path.join(H.HERE, '..', 'media', 'ornaments.json'), 'w') as f: json.dump({'size': [2304, 384], 'cells': cells}, f)
    finish('ornaments', (1, 1), (2304, 384), preview_frame=1)

if __name__ == '__main__':
    if PIECE == 'ornaments': build_ornaments()
    else: build_tree()
