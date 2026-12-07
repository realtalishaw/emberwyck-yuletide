"""The Bell Tower (an optional game before the Yuletide Ball): five great bronze bells hung in an oak frame at the
top of Emberwyck's tower, five open arches behind them full of the snowy night. Built from nothing in code, with
hall.py's materials and parts (imported; hall.py itself is not changed).

Two passes from one camera, 1920 x 1080:
    --pass plate   everything but the bells (they still cast their shadows): opaque
    --pass bells   only the bells, their headstocks and axles, lit as they hang: transparent (the rest held out)
--save on the plate writes media/belltower.json: each bell's pivot (its axle), its box on screen and the middle of
its mouth, and the five arch openings (for the game's snow).

    MODAL_PROFILE=kalosa-lookbench uvx --python 3.12 modal run blender/cloud.py::build --script belltower.py --args "--pass plate --save"
    MODAL_PROFILE=kalosa-lookbench uvx --python 3.12 modal run blender/cloud.py::render --piece belltower-plate --frames 1
"""
import os, sys, math, json, random
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import hall as H
from hall import *
import bpy
from mathutils import Vector

A = H.A
PASS = A.get('pass', 'plate')
S = bpy.context.scene
S.render.film_transparent = PASS == 'bells'
RB = random.Random(9)

CAM = ((0.0, -5.0, 3.6), 4.0, 28.0)          # place, tilt (deg, down is negative), lens (mm)
WALL_Y = 5.0                                    # inner face of the arcaded wall
SIDE = 5.6                                      # inner faces of the side walls (x)
SILL, SPRING, AW, ARA = 1.2, 4.6, .75, 1.2      # the arches: sill, springing, half-width, radius of the pointed head
ARCH_X = [-4.4, -2.2, 0.0, 2.2, 4.4]
TOPZ = 9.0
BEAM_Z = (4.3, 4.58)                            # the frame's two long beams
BEAM_Y = (1.95, 3.05)
PIVOT_Y = 2.5
BELLS = [(-3.3, 1.12), (-1.65, .96), (0.0, .84), (1.55, .74), (2.95, .64)]   # x, mouth diameter (deep to high)
GROUP = []                                       # what swings with each bell

bronze = metal('Bell bronze', (.95, .64, .32), .2, .1, (.4, .26, .12))
patina = mat('Bell patina', (.12, .2, .15), .6)
snow_m = mat('Tower snow', (.78, .84, .95), .55, subsurface=.2)
ice = mat('Icicle', (.8, .9, 1.0), .05, transmission=.9)

def bell_profile(D):
    R_ = D / 2
    outer = [(0, .84 * D), (.22 * D, .83 * D), (.29 * D, .78 * D), (.31 * D, .68 * D), (.33 * D, .5 * D), (.37 * D, .32 * D),
             (.43 * D, .17 * D), (.49 * D, .06 * D), (R_ * 1.02, .015 * D), (R_ * 1.0, 0)]
    inner = [(R_ * .9, 0), (.42 * D, .07 * D), (.36 * D, .18 * D), (.31 * D, .34 * D), (.28 * D, .52 * D), (.26 * D, .68 * D), (.18 * D, .76 * D), (0, .77 * D)]
    return outer + inner

def bell(i, x, D):
    top = BEAM_Z[0] - .12                         # the crown sits just under the headstock
    k = Kit()
    k.lathe([(r, top - .84 * D + z) for r, z in bell_profile(D)], bronze, n=40)
    # mouldings: two raised bands at the waist and one near the lip, a crown of loops
    for zz, rr in ((.6, .325), (.56, .33), (.1, .47)):
        k.add(*torus_geo(rr * D, .008 * D + .004, 48, 6), bronze, TRS((0, 0, top - .84 * D + zz * D)))
    for a in range(6):
        k.add(*torus_geo(.05 * D, .016 * D, 10, 6), bronze, TRS((.07 * D * math.cos(a * 1.047), .07 * D * math.sin(a * 1.047), top + .02), (math.pi / 2, 0, a * 1.047)))
    o = k.build(f'Bell {i}'); o.location = (x, PIVOT_Y, 0); fix_normals(o); smooth(o, 50)
    # a dusting of green patina where the rain has run, from above
    # the clapper, just visible in the mouth
    ck = Kit(); ck.lathe([(0, 0), (.012 * D + .01, 0), (.012 * D + .01, -.6 * D), (0, -.6 * D)], H.MAT['iron'], n=8)
    ck.lathe(ball(.06 * D + .02, 6), H.MAT['iron'], loc=(0, 0, -.6 * D), n=10)
    c = ck.build(f'Bell {i} clapper'); c.location = (x, PIVOT_Y, top - .1 * D)
    # the oak headstock it hangs from, banded with iron, on an iron axle resting in the frame
    hk = Kit()
    hk.box(-.36 * D - .1, .36 * D + .1, -.6, .6, -.12, .2, H.MAT['oak'])
    for s_ in (-1, 1):
        hk.box(s_ * .22 * D - .03, s_ * .22 * D + .03, -.62, .62, -.14, .22, H.MAT['iron'])
    hk.lathe([(0, -.68), (.045, -.68), (.045, .68), (0, .68)], H.MAT['iron'], n=12, mtx=Matrix.Rotation(math.pi / 2, 4, 'X'))
    h = hk.build(f'Bell {i} headstock'); h.location = (x, PIVOT_Y, BEAM_Z[0] + .02)
    GROUP.append([o, c, h])
    return o

def frame():
    for y0, y1 in ((BEAM_Y[0] - .2, BEAM_Y[0]), (BEAM_Y[1], BEAM_Y[1] + .2)):
        block(f'Frame beam {y0:.1f}', -4.6, 4.2, y0, y1, BEAM_Z[0] - .2, BEAM_Z[0] + .08, H.MAT['oakx'], .015)
    for x in (-4.4, 3.95):
        for y in (BEAM_Y[0] - .1, BEAM_Y[1] + .1):
            block(f'Frame post {x} {y}', x - .14, x + .14, y - .12, y + .12, 0, BEAM_Z[0] + .08, H.MAT['oak'], .015)
        # diagonal braces
        for sg in (-1, 1):
            p0, p1 = Vector((x, 0, 2.6)), Vector((x + sg * .9, 0, BEAM_Z[0] - .2))
            d = p1 - p0; L_ = d.length
            o = block(f'Frame brace {x} {sg}', -.07, .07, BEAM_Y[0] - .22, BEAM_Y[0] - .02, 0, L_, H.MAT['oak'], .01)
            o.location = (p0.x, 0, p0.z); o.rotation_euler = (0, math.atan2(d.x, d.z), 0)
    block('Frame sill', -4.6, 4.2, BEAM_Y[0] - .25, BEAM_Y[1] + .25, 0, .25, H.MAT['oakx'], .015)
    # bell ropes, each with a striped woollen grip, down through the floor
    red = mat('Sally red', (.4, .02, .03), .9, sheen=1.0); cream = mat('Sally cream', (.6, .52, .38), .9, sheen=1.0)
    rope = mat('Rope', (.33, .24, .14), .85)
    for i, (x, D) in enumerate(BELLS):
        rx = x + .36 * D + .16
        k = Kit(); k.lathe([(0, 0), (.018, 0), (.018, BEAM_Z[0] - .1), (0, BEAM_Z[0] - .1)], rope, n=8)
        for j in range(9):
            z0 = 1.15 + j * .1
            k.lathe([(0, z0), (.045, z0), (.05, z0 + .05), (.045, z0 + .1), (0, z0 + .1)], red if j % 3 else cream, n=12)
        o = k.build(f'Rope {i}'); o.location = (rx, PIVOT_Y - .7, 0)

def walls():
    w = H.MAT['wall_x']; wy = H.MAT['wall_y']
    # the arcaded wall
    xs = [-SIDE - 1] + [v for x in ARCH_X for v in (x - AW, x + AW)] + [SIDE + 1]
    for j in range(0, len(xs), 2):
        block(f'Pier {j}', xs[j], xs[j + 1], WALL_Y, WALL_Y + .9, 0, TOPZ, w)
    for x in ARCH_X:
        block(f'Arch sill {x}', x - AW, x + AW, WALL_Y, WALL_Y + .9, 0, SILL, w)
        ar = [(x + u, z) for u, z in arch_pts(AW, ARA, SPRING, 16)]
        poly = [(x - AW, SPRING), (x - AW, TOPZ), (x + AW, TOPZ), (x + AW, SPRING)] + ar[::-1][1:-1]
        prism(f'Arch head {x}', poly, WALL_Y, WALL_Y + .9, w, 'y')
        # a moulded surround and a cushion of snow on the deep sill, icicles hanging from the head outside
        outer = arch_pts(AW + .16, ARA + .16, SPRING, 16); inner = arch_pts(AW, ARA, SPRING, 16)
        ring = [(x - AW - .16, SILL)] + [(x + u, z) for u, z in outer] + [(x + AW + .16, SILL), (x + AW, SILL)] + [(x + u, z) for u, z in inner][::-1] + [(x - AW, SILL)]
        prism(f'Arch surround {x}', ring, WALL_Y - .1, WALL_Y + .02, H.MAT['trim'], bevel=.015)
        block(f'Sill snow {x}', x - AW + .02, x + AW - .02, WALL_Y - .05, WALL_Y + .95, SILL, SILL + .1, snow_m, .045)
        for k_ in range(3):
            sx = x + RB.uniform(-AW * .5, AW * .5); sy = WALL_Y + RB.uniform(.1, .8)
            o = block(f'Snow lump {x} {k_}', -.18, .18, -.12, .12, 0, .1, snow_m, .06); o.location = (sx, sy, SILL + .07); o.rotation_euler = (0, 0, RB.uniform(0, 3))
        k = Kit()
        for k_ in range(7):
            u = RB.uniform(-.8, .8) * AW; zz = arch_z(u, AW, ARA, SPRING) - .01; L_ = RB.uniform(.08, .34)
            k.lathe([(0, 0), (.025, 0), (0, -L_)], ice, loc=(x + u, WALL_Y + .82, zz), n=6)
        k.build(f'Icicles {x}')
    # side walls, a string course, the floor and the timber ceiling
    for s_ in (-1, 1):
        block(f'Side wall {s_}', *sorted((s_ * SIDE, s_ * (SIDE + .8))), -8, WALL_Y + .9, 0, TOPZ, wy)
    block('Cornice', -SIDE, SIDE, WALL_Y - .2, WALL_Y, 7.0, 7.3, H.MAT['trim'], .02)
    block('String course', -SIDE, SIDE, WALL_Y - .1, WALL_Y, SILL - .14, SILL - .02, H.MAT['trim'], .01)
    planks = H.wood('Floor planks', (.07, .042, .024), 'Y', .55, .05)
    block('Floor', -SIDE, SIDE, -8, WALL_Y + .1, -.12, 0, planks)
    block('Ceiling', -SIDE - .8, SIDE + .8, -8, WALL_Y + .9, TOPZ, TOPZ + .2, H.MAT['oak'])
    for y in (-2, 1, 4):
        block(f'Ceiling beam {y}', -SIDE, SIDE, y - .2, y + .2, TOPZ - .4, TOPZ, H.MAT['oakx'], .02)
    # snow blown in across the boards under the arches
    for x in ARCH_X:
        for k_ in range(3):
            o = block(f'Drift {x} {k_}', -.35, .35, -.25, .25, -.04, .05, snow_m, .08)
            o.location = (x + RB.uniform(-.6, .6), WALL_Y - RB.uniform(.2, 1.2), 0); o.rotation_euler = (0, 0, RB.uniform(0, 3))

def dressing():
    """Pine swags with crimson bows along the front of the frame, and a wreath on every pier."""
    H.SPRIG = H.sprig_kit()
    y = BEAM_Y[0] - .24
    pts = [Vector((x, y, BEAM_Z[0] - .02)) for x in (-4.5, -2.475, -.825, .775, 2.25, 4.1)]
    H.garland(pts, .28, 1, r=.08, name='Frame garland')
    k = Kit()
    for p in pts:
        k.lathe(ball(.035, 5), H.MAT['velvet'], loc=tuple(p + Vector((0, -.08, -.04))), n=8)
        for s_ in (-1, 1):
            k.lathe(ball(.05, 5), H.MAT['velvet'], loc=tuple(p + Vector((s_ * .07, -.07, -.02))), n=8, mtx=None)
            k.box(-.018, .018, -.015, .015, -.16, 0, H.MAT['velvet'], TRS(tuple(p + Vector((s_ * .04, -.08, -.06))), (0, s_ * .25, 0)))
    k.build('Garland bows')
    wr = H.wreath_kit(.3).build('Wreath mesh', False)
    for j, x in enumerate((-3.3, -1.1, 1.1, 3.3)):
        put(wr, f'Wreath {j}', (x, WALL_Y - .12, 6.0), (0, 0, 0))
    # an iron lantern hanging from each front post, burning
    for j, x in enumerate((-4.4, 3.95)):
        lk = Kit()
        lk.lathe([(0, 0), (.13, 0), (.15, .04), (0, .04)], H.MAT['iron'], n=4, smooth=False)
        lk.lathe([(.15, .04), (.15, .36)], H.MAT['lantern_glass'], n=4, smooth=False)
        lk.lathe([(0, .36), (.18, .36), (.18, .4), (.08, .52), (.02, .6), (0, .6)], H.MAT['iron'], n=4, smooth=False)
        for q in range(4):
            a = math.pi / 4 + q * math.pi / 2
            lk.box(-.012, .012, -.012, .012, .04, .36, H.MAT['iron'], TRS((.15 * math.cos(a), .15 * math.sin(a), 0)))
        o = lk.build(f'Lantern cage {j}'); o.location = (x, BEAM_Y[0] - .45, 3.0)
        fk = Kit(); fk.lathe([(0, 0), (.04, .03), (.05, .08), (.03, .14), (0, .2)], H.MAT['candle_flame'], n=10)
        f = fk.build(f'Lantern flame {j}'); f.location = (x, BEAM_Y[0] - .45, 3.12); f.visible_shadow = False
        point_light(f'Lantern light {j}', (x, BEAM_Y[0] - .45, 3.22), 520, (1, .6, .3), .12, 'candle')
        block(f'Lantern bracket {j}', x - .03, x + .03, BEAM_Y[0] - .5, BEAM_Y[0] - .1, 3.6, 3.66, H.MAT['iron'])

def lights():
    H.rect_light('Warm fill from the stair', (0, -4.0, 1.2), (98, 0, 0), 6.0, 2.0, 420, (1, .62, .34), 'fill')
    H.rect_light('Moon through the arches', (3, WALL_Y + 14, 12), (-65, 0, 0), 8.0, 8.0, 1400, (.55, .68, 1.0), 'moon')
    H.rect_light('Sky fill', (0, WALL_Y + 4, 4), (-90, 0, 0), 12.0, 5.0, 120, (.45, .58, 1.0), 'moon')
    H.rect_light('Bell key', (-2.5, -2.0, 6.5), (53, 0, -29), 3.0, 3.0, 420, (1, .74, .48), 'fill')

def outdoors():
    H.sky_dome()
    H.outside()
    for o in bpy.data.objects:            # the tower stands high: the snowfield and the mountains lie far below
        if o.name == 'Snowfield': o.location.z = -40
        if o.name.startswith('Mountains'): o.location.z = -14

def screen(cam, p):
    from bpy_extras.object_utils import world_to_camera_view
    q = world_to_camera_view(S, cam, Vector(p)); return [round(q.x, 4), round(1 - q.y, 4)]

def notes(cam):
    bpy.context.view_layer.update()
    out = {'size': [1920, 1080], 'bells': [], 'arches': []}
    for i, ((x, D), parts) in enumerate(zip(BELLS, GROUP)):
        pts = []
        for o in parts:
            for c in o.bound_box: pts.append(screen(cam, o.matrix_world @ Vector(c)))
        xs = [p[0] for p in pts]; ys = [p[1] for p in pts]
        top = BEAM_Z[0] - .12
        out['bells'].append({'pivot': screen(cam, (x, PIVOT_Y, BEAM_Z[0] + .02)), 'box': [min(xs), min(ys), max(xs), max(ys)],
                             'mouth': screen(cam, (x, PIVOT_Y - .3 * D, top - .62 * D)), 'lip': screen(cam, (x, PIVOT_Y - .5 * D, top - .84 * D)), 'd': D})
    for x in ARCH_X:
        poly = [(x - AW, SILL), *[(x + u, z) for u, z in arch_pts(AW, ARA, SPRING, 16)], (x + AW, SILL)]
        out['arches'].append([screen(cam, (px, WALL_Y + .5, pz)) for px, pz in poly])
    with open(os.path.join(H.HERE, '..', 'media', 'belltower.json'), 'w') as f: json.dump(out, f)
    print('JSON', out)

def main():
    S.world.node_tree.nodes['Background'].inputs[0].default_value = (.003, .004, .01, 1)
    outdoors(); walls(); frame()
    for i, (x, D) in enumerate(BELLS): bell(i, x, D)
    dressing(); lights()
    (x, y, z), pitch, lens = CAM
    cam = camera((x, y, z), (x, y + 10, z), lens=lens)
    cam.data.sensor_fit = 'HORIZONTAL'; cam.data.sensor_width = 36; cam.data.clip_end = 400
    H.aim_cam(cam, pitch)
    ring = {o for g in GROUP for o in g}
    if PASS == 'bells':
        for o in bpy.data.objects:
            if o.type == 'MESH' and o not in ring: o.is_holdout = True
            if o.type == 'CURVE': o.is_holdout = True
    else:
        for o in ring: o.visible_camera = False
    H.post()
    S.cycles.samples = 256
    if A.get('save') and PASS == 'plate': notes(cam)
    finish(f'belltower-{PASS}', (1, 1), (1920, 1080), preview_frame=1)

if __name__ == '__main__':
    main()
