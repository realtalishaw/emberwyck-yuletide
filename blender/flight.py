"""The flight of the four flames: the second half of the finale's opening, on the night of the Yuletide Ball.

At midnight the great window burst open in a snowstorm and the four flames of the school's Lantern were torn out
into the night. The film before this one chases them out of the window into a white-out of snow; this one picks
up from there.

    blender -b --factory-startup -P blender/flight.py -- --save           (writes out/flight.blend and media/flight.json)
    blender -b --factory-startup -P blender/flight.py -- --preview p.png --frame 120 [--pct 50 --samples 32]

1600x900, 30 fps, opaque, frames 1-300 (10 s). The same night world as the train film (train.py lends it: the land,
the frozen loch, the mountains, the pines, the railway line, the falling snow and the aurora).
  frames   1-40   out of a swirling white-out, fast and low over the castle's snowy roofs and battlements
  frames  40-150  down the hill over the pines; the four flames streak ahead with glowing trails and sparks,
                  lighting the snow in their colours, and spiral once around each other
  frames 150-230  they split four ways: red down to a tower in the trees, blue to a low stone entrance on the
                  loch shore, gold up into the aurora and down onto a mountain peak, violet across the ice to a
                  rocky island. The camera slows and rises to take it all in.
  frames 230-300  the camera hangs over the grounds; the four flames rest far apart, burning and pulsing softly,
                  embers rising, each with a faint beam of its colour rising from it like a beacon. The middle
                  of the picture stays calm and dark (the game writes instructions over it).

media/flight.json: size, fps, the frame the flames split, the frame they have all come to rest, and where each
one rests in the last frame (0..1 from the top left), so the game can mark them.

Everything is made in code. The flames' trails are one tube each along the whole flight, lit only where the flame
has just been (a shader compares each part's 'born' frame with the current frame), so they cost almost nothing.
Each flame is a card that turns to face the camera with a procedural fire on it (teardrop, white-hot heart, torn
licking tip, animated noise), a faint glow round it, a point light that colours the snow, and sparks and embers.
"""
import os, sys, random, json
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import train as T                       # builds nothing when imported; lends its world and helpers
from lib import *
from mathutils import noise, kdtree

R = random.Random(41)
A = args()
s = T.s
s.cycles.samples = 64
s.cycles.adaptive_threshold = .035
FRAMES = (1, 300)
SPLIT, REST = 150, 230
sstep, N, L, M, map_r, P, coords, xyz, mixc, keys, MB = T.sstep, T.N, T.L, T.M, T.map_r, T.P, T.coords, T.xyz, T.mixc, T.keys, T.MB

FLAMES = {  # name: colour (the Lantern's four flames)
    'red': (0.761, 0.091, 0.050),        # #e2553f
    'blue': (0.107, 0.287, 0.871),       # #5b93f0
    'gold': (0.807, 0.485, 0.048),       # #e8b93e
    'violet': (0.376, 0.147, 0.745),     # #a56be0
}

# ---------- the castle's hilltop: flattened into a plateau (the shared terrain reads ground_z from train) ----------
CASTLE = Vector((420.0, -760.0))
_ground = T.ground_z
ZP = _ground(CASTLE.x, CASTLE.y)[0] + 2.0
PADS = []                               # small level pads for the places the flames go to: (x, y, radius)

def ground_z(x, y):
    z, m, E, d = _ground(x, y)
    r = math.hypot(x - CASTLE.x, y - CASTLE.y)
    z = z + (ZP - z) * (1 - sstep(75, 135, r))
    for px, py, pr, pz in PADS:
        k = 1 - sstep(pr, pr * 2.2, math.hypot(x - px, y - py))
        if k > 0: z = z + (pz - z) * k
    return z, m, E, d
T.ground_z = ground_z
T.CENTRE = (430.0, -380.0)              # crowd the terrain's vertices under this film's flight

def ground_at(x, y): return ground_z(x, y)[0]

# ---------- materials ----------
def stone(name='Castle stone', c1=(.19, .19, .2), c2=(.26, .25, .24)):
    """Grey-blue ashlar: blocks laid in courses on any wall (the pattern runs on x+y, so it wraps round towers)."""
    m = mat(name, c1, .82)
    x, y, z = xyz(m, coords(m))
    cv = N(m, 'ShaderNodeCombineXYZ'); L(m, M(m, 'ADD', x, y), cv.inputs[0]); L(m, z, cv.inputs[1])
    b = N(m, 'ShaderNodeTexBrick', Scale=1.0); b.offset = .5
    b.inputs['Color1'].default_value = (*c1, 1); b.inputs['Color2'].default_value = (*c2, 1)
    b.inputs['Mortar'].default_value = (c1[0] * .6, c1[1] * .6, c1[2] * .6, 1)
    b.inputs['Mortar Size'].default_value = .02; b.inputs['Brick Width'].default_value = .9; b.inputs['Row Height'].default_value = .42
    L(m, cv.outputs[0], b.inputs['Vector'])
    nz = N(m, 'ShaderNodeTexNoise', Scale=1.5, Detail=8.0); L(m, coords(m), nz.inputs['Vector'])
    # snow and frost lodged on the upper faces and in the joints
    geo = N(m, 'ShaderNodeNewGeometry'); _, _, nzz = xyz(m, geo.outputs['Normal'])
    frost = map_r(m, M(m, 'ADD', nzz, M(m, 'MULTIPLY', nz.outputs['Fac'], .4)), .55, .75, 0, 1, True)
    col = mixc(m, M(m, 'MULTIPLY', nz.outputs['Fac'], .5), b.outputs['Color'], (c1[0] * .7, c1[1] * .72, c1[2] * .8))
    L(m, mixc(m, frost, col, (.78, .83, .93)), P(m).inputs['Base Color'])
    T.bump_from(m, M(m, 'ADD', b.outputs['Fac'], M(m, 'MULTIPLY', nz.outputs['Fac'], .4)), .5, .03)
    return m

def roofing(name='Snowy roof'):
    """Slate under a thick coat of snow: white where the roof is gentle, dark slate showing at the steep and the
    edges, in streaks where snow has slid."""
    m = mat(name, (.8, .85, .95), .55)
    geo = N(m, 'ShaderNodeNewGeometry'); _, _, nzz = xyz(m, geo.outputs['Normal'])
    co = coords(m)
    x, y, z = xyz(m, co)
    # slate laid in courses: rows run round a turret's cone as well as along the hall's roof
    cv = N(m, 'ShaderNodeCombineXYZ'); L(m, M(m, 'ADD', x, y), cv.inputs[0]); L(m, z, cv.inputs[1])
    sh = N(m, 'ShaderNodeTexBrick', Scale=1.0); sh.offset = .5
    sh.inputs['Color1'].default_value = (.045, .05, .065, 1); sh.inputs['Color2'].default_value = (.075, .08, .1, 1)
    sh.inputs['Mortar'].default_value = (.015, .016, .02, 1)
    sh.inputs['Mortar Size'].default_value = .03; sh.inputs['Brick Width'].default_value = .55; sh.inputs['Row Height'].default_value = .32
    L(m, cv.outputs[0], sh.inputs['Vector'])
    mp = N(m, 'ShaderNodeMapping'); mp.inputs['Scale'].default_value = (3.0, 3.0, .4); L(m, co, mp.inputs['Vector'])
    streak = N(m, 'ShaderNodeTexNoise', Scale=1.2, Detail=6.0); L(m, mp.outputs['Vector'], streak.inputs['Vector'])
    fine = N(m, 'ShaderNodeTexNoise', Scale=6.0, Detail=8.0); L(m, co, fine.inputs['Vector'])
    # snow lies thick on gentle roofs and in streaks and along the slate courses on steep turret cones
    lie = M(m, 'ADD', nzz, M(m, 'MULTIPLY', M(m, 'SUBTRACT', streak.outputs['Fac'], .5), .9))
    lie = M(m, 'ADD', lie, M(m, 'MULTIPLY', M(m, 'SUBTRACT', fine.outputs['Fac'], .5), .35))
    lie = M(m, 'ADD', lie, M(m, 'MULTIPLY', sh.outputs['Fac'], .12))           # caught on each course's lip
    snow = map_r(m, lie, .5, .72, 0, 1, True)
    # the snow itself is never one flat white: drifted, a little blue in its hollows, the courses showing under it
    drift = N(m, 'ShaderNodeTexNoise', Scale=2.5, Detail=10.0); L(m, co, drift.inputs['Vector'])
    snowc = mixc(m, map_r(m, drift.outputs['Fac'], .3, .7, 0, 1), (.5, .56, .7), (.8, .84, .93))
    L(m, mixc(m, snow, sh.outputs['Color'], snowc), P(m).inputs['Base Color'])
    L(m, map_r(m, snow, 0, 1, .38, .7), P(m).inputs['Roughness'])
    T.bump_from(m, M(m, 'ADD', M(m, 'MULTIPLY', sh.outputs['Fac'], M(m, 'SUBTRACT', 1, M(m, 'MULTIPLY', snow, .55))),
                     M(m, 'ADD', M(m, 'MULTIPLY', streak.outputs['Fac'], .3), M(m, 'MULTIPLY', drift.outputs['Fac'], .5))), .5, .05)
    return m

def windows(name='Castle windows', col=(1.0, .5, .17), k=4.0):
    """Lamplit leaded windows: a little uneven from pane to pane."""
    m = mat(name, (.02, .015, .01), .1)
    co = coords(m)
    vo = N(m, 'ShaderNodeTexVoronoi', Scale=2.0); L(m, co, vo.inputs['Vector'])
    r, _, _ = xyz(m, vo.outputs['Color'])
    P(m).inputs['Emission Color'].default_value = (*col, 1)
    L(m, M(m, 'MULTIPLY', map_r(m, r, 0, 1, .4, 1.2), k), P(m).inputs['Emission Strength'])
    return m

MAT = dict(stone=stone(), stone2=stone('Old tower stone', (.22, .23, .25), (.3, .3, .31)), roof=roofing(),
           window=windows(), dark=mat('Dark doorway', (.004, .004, .006), .9), snow=T.MAT['snow'],
           rock=stone('Island rock', (.1, .1, .11), (.16, .16, .17)), iron=T.MAT['iron'], brass=T.MAT['brass'])

# ---------- castle pieces ----------
def round_tower(mb, cx, cy, z0, r, h, roof=True, roof_h=None, merlons=False, slits=4):
    mb.cyl((cx, cy, z0 + h / 2), 'z', r, h, MAT['stone'], 40)
    mb.cyl((cx, cy, z0 + h - .5), 'z', r + .5, 1.0, MAT['stone'], 40)                      # a corbelled band
    if roof:
        rh = roof_h or r * 2.6
        mb.cyl((cx, cy, z0 + h + rh / 2), 'z', r + .8, rh, MAT['roof'], 40, r2=.05)
        mb.cyl((cx, cy, z0 + h + rh + .6), 'z', .06, 1.4, MAT['iron'], 6)
    else:
        mb.cyl((cx, cy, z0 + h + .05), 'z', r + .3, .3, MAT['snow'], 40)
    if merlons:
        n = int(2 * math.pi * (r + .5) / 2.0)
        for k in range(n):
            a = 2 * math.pi * k / n
            mtx = Matrix.Translation((cx, cy, z0 + h)) @ Matrix.Rotation(a, 4, 'Z')
            mb.box(r - .2, r + .5, -.5, .5, 0, 1.5, MAT['stone'], mtx)
            mb.box(r - .22, r + .52, -.52, .52, 1.5, 1.72, MAT['snow'], mtx)
    for k in range(slits):                                                                  # lit arrow-slit windows
        for zz in (h * .35, h * .7):
            a = 2 * math.pi * (k + .5 * (zz > h / 2)) / slits + R.uniform(-.2, .2)
            if R.random() < .3: continue
            mtx = Matrix.Translation((cx, cy, z0 + zz)) @ Matrix.Rotation(a, 4, 'Z')
            mb.box(r - .05, r + .06, -.35, .35, -.9, .9, MAT['window'], mtx)

def wall(mb, x0, y0, x1, y1, z0, h, th=3.0):
    """A straight curtain wall with a wall-walk under snow and merlons along its outer edge."""
    dx, dy = x1 - x0, y1 - y0; ln = math.hypot(dx, dy); a = math.atan2(dy, dx)
    mtx = Matrix.Translation((x0, y0, z0)) @ Matrix.Rotation(a, 4, 'Z')
    mb.box(0, ln, -th / 2, th / 2, -6, h, MAT['stone'], mtx)
    mb.box(0, ln, -th / 2 - .02, th / 2 + .02, h, h + .35, MAT['snow'], mtx)
    n = int(ln / 2.3)
    for k in range(n):
        x = (k + .5) * ln / n
        mb.box(x - .6, x + .6, -th / 2 - .1, -th / 2 + .7, h, h + 1.6, MAT['stone'], mtx)       # on the outer side
        mb.box(x - .62, x + .62, -th / 2 - .12, -th / 2 + .72, h + 1.6, h + 1.85, MAT['snow'], mtx)

def castle():
    """Emberwyck's walls, hall and towers on their hilltop: simple masses, but stone, snow and lamplit windows."""
    cx, cy, z = CASTLE.x, CASTLE.y, ZP
    mb = MB()
    W, D = 46.0, 40.0                                                         # half-size of the walled court
    corners = [(-W, -D), (W, -D), (W, D), (-W, D)]
    for (ax, ay), (bx, by) in zip(corners, corners[1:] + corners[:1]):
        wall(mb, cx + ax, cy + ay, cx + bx, cy + by, z, 12.0)
    for i, (ax, ay) in enumerate(corners):
        round_tower(mb, cx + ax, cy + ay, z - 4, 6.0, 22.0, roof=(i % 2 == 0), merlons=(i % 2 == 1))
    # the gatehouse on the north wall, facing down the hill to the loch
    for sx in (-1, 1): round_tower(mb, cx + sx * 7, cy + D + 1, z - 4, 4.2, 20.0, roof=True, roof_h=9)
    mb.box(cx - 5, cx + 5, cy + D - 2, cy + D + 3, z + 10, z + 15, MAT['stone'])
    mb.box(cx - 5.1, cx + 5.1, cy + D - 2.1, cy + D + 3.1, z + 15, z + 15.4, MAT['snow'])
    # the great hall, long north-south, with a steep roof and tall lit windows; its great window is on the north gable
    hx, y0, y1, hh, rh = 9.0, cy - 32, cy + 8, 15.0, 11.0
    mb.box(cx - hx, cx + hx, y0, y1, z - 3, z + hh, MAT['stone'])
    v = [(cx - hx - .8, y0 - .8, z + hh), (cx + hx + .8, y0 - .8, z + hh), (cx, y0 - .8, z + hh + rh)]
    v2 = [(p[0], y1 + .8, p[2]) for p in v]
    mb.add(v + v2, [(0, 1, 2), (5, 4, 3), (0, 3, 4, 1), (1, 4, 5, 2), (2, 5, 3, 0)], MAT['roof'])
    for gy, sgn in ((y0, -1), (y1, 1)):                                        # gables
        mb.add([(cx - hx, gy, z + hh), (cx + hx, gy, z + hh), (cx, gy, z + hh + rh - .6)], [(0, 1, 2)[::sgn]], MAT['stone'])
    for k in range(7):
        yy = y0 + 4 + k * 5.2
        for sx in (-1, 1):
            mb.box(cx + sx * hx - .1, cx + sx * hx + .1, yy - .9, yy + .9, z + 4, z + 11, MAT['window'])
            mb.box(cx + sx * (hx + .1) - .4, cx + sx * (hx + .1) + .4, yy - 1.3, yy + 1.3, z + 11, z + 12.2, MAT['stone'])
    # the great window, its leads blown out: a tall glowing gap in the north gable
    mb.box(cx - 3.2, cx + 3.2, y1 - .1, y1 + .15, z + 5, z + 19, MAT['window'])
    # the keep: the tall tower at the court's north-east corner, the tower top the camera rushes past
    round_tower(mb, cx + 24, cy + 18, z - 2, 7.5, 38.0, roof=True, roof_h=20, slits=6)
    # lower ranges along the east and west walls
    for sx in (-1, 1):
        x0, x1 = sorted((cx + sx * (W - 1.5), cx + sx * (W - 10)))
        mb.box(x0, x1, cy - 30, cy + 26, z - 2, z + 8, MAT['stone'])
        v = [(x0 - .6, cy - 30.6, z + 8), (x1 + .6, cy - 30.6, z + 8), ((x0 + x1) / 2, cy - 30.6, z + 12.5)]
        mb.add(v + [(p[0], cy + 26.6, p[2]) for p in v], [(0, 1, 2), (5, 4, 3), (0, 3, 4, 1), (1, 4, 5, 2), (2, 5, 3, 0)], MAT['roof'])
        for k in range(9):
            yy = cy - 26 + k * 6
            xw = x1 + .1 if sx < 0 else x0 - .1
            mb.box(xw - .1, xw + .1, yy - .6, yy + .6, z + 2.5, z + 5.5, MAT['window'])
    mb.build('Castle', None, .03)
    # the court: deep snow, a few lamps
    T.roof_snow('Court snow', None, cx - W + 2, cx + W - 2, cy - D + 2, cy + D - 2, z - .1, .5)
    for i, (lx, ly) in enumerate(((0, 14), (-20, -5), (20, -5), (0, 30))):
        T.point_light(f'Court lamp {i}', (cx + lx, cy + ly, z + 3), 600, (1.0, .6, .3), .3)
    l = bpy.data.lights.new('Great window glow', 'AREA'); l.shape = 'RECTANGLE'; l.size = 6; l.size_y = 14
    l.energy = 9000; l.color = (1.0, .7, .45)
    o = link(bpy.data.objects.new(l.name, l)); o.location = (cx, y1 + .8, z + 12); aim(o, (cx, y1 + 30, z + 2))
    o.visible_camera = o.visible_glossy = False

def red_tower(x, y):
    """An old round watch-tower in the pines with an open belfry at the top, where the red flame comes to rest."""
    z = ground_at(x, y)
    mb = MB(); st = MAT['stone2']
    mb.cyl((x, y, z + 9), 'z', 3.4, 20, st, 32)
    mb.cyl((x, y, z + 19.3), 'z', 3.9, .6, st, 32)
    for k in range(4):                                                         # the belfry's four piers
        a = math.pi / 4 + k * math.pi / 2
        mb.box(x + 2.9 * math.cos(a) - .55, x + 2.9 * math.cos(a) + .55, y + 2.9 * math.sin(a) - .55, y + 2.9 * math.sin(a) + .55, z + 19.6, z + 23.6, st)
    mb.cyl((x, y, z + 23.9), 'z', 3.9, .6, st, 32)
    mb.cyl((x, y, z + 28), 'z', 4.3, 7.6, MAT['roof'], 32, r2=.05)
    for k in range(3):
        a = k * 2.1 + .4
        mtx = Matrix.Translation((x, y, z + 6 + k * 4)) @ Matrix.Rotation(a, 4, 'Z')
        mb.box(3.35, 3.45, -.3, .3, -.8, .8, MAT['dark'], mtx)
    mb.build('Red tower', None, .02)
    return Vector((x, y, z + 38.5))                                         # burning just above the spire

def shore_entrance(x, y, face):
    """A low stone entrance in the loch bank: a squat arched portal with a dark way in, steps down to the ice."""
    z = ground_at(x, y)
    root = empty('Shore entrance', (x, y, z)); root.rotation_euler = (0, 0, face)
    mb = MB(); st = MAT['stone2']
    mb.box(-5, 5, -1, 5, -3, 4.2, st)                                          # the portal block, sunk into the bank
    arch = [(-1.6, 0)] + [(1.6 * math.cos(math.pi - math.pi * i / 12), 2.4 + 1.6 * math.sin(math.pi - math.pi * i / 12)) for i in range(13)] + [(1.6, 0)]
    mb.add([(px, -1.05, pz) for px, pz in arch], [tuple(range(len(arch)))[::-1]], MAT['dark'])
    for i in range(13):                                                        # voussoirs round the arch
        a = math.pi - math.pi * i / 12
        mtx = Matrix.Translation((1.8 * math.cos(a), -1.2, 2.4 + 1.8 * math.sin(a))) @ Matrix.Rotation(-a + math.pi / 2, 4, 'Y')
        mb.box(-.28, .28, -.15, .15, -.35, .35, st, mtx)
    for k in range(4):                                                         # steps down towards the water
        mb.box(-2.2, 2.2, -1.2 - k * .9, -.3 - k * .9, -.5 - k * .35, -.25 - k * .35, st)
    mb.box(-5.2, 5.2, -1.2, 5.2, 4.2, 4.7, MAT['snow'])
    o = mb.build('Shore entrance stone', root, .02)
    return Vector((x, y, z)) + Matrix.Rotation(face, 3, 'Z') @ Vector((0, -12.0, 13.0))   # over the steps, clear of the pines

def island(x, y):
    """A lone rocky island far out on the ice: a heap of dark rock under snow, a few pines, a standing stone."""
    bpy.ops.mesh.primitive_ico_sphere_add(subdivisions=5, radius=1.0)
    o = bpy.context.active_object; o.name = 'Island rock'
    me = o.data
    for v in me.vertices:
        p = v.co.copy()
        n = noise.fractal((p.x * 1.6 + 7, p.y * 1.6, p.z * 1.6), 1.0, 2.0, 6)
        rr = 1 + .28 * n
        v.co = Vector((p.x * 36 * rr, p.y * 26 * rr, max(-.4, p.z) * 11 * rr))
    o.location = (x, y, T.ICE_Z - 1.2)
    for p in me.polygons: p.use_smooth = True
    assign(o, MAT['rock'])
    top = T.ICE_Z - 1.2 + 11
    mb = MB()
    mb.box(x - .9, x + .9, y - .6, y + .6, top - 2, top + 6.5, MAT['rock'])
    mb.box(x - .95, x + .95, y - .65, y + .65, top + 6.5, top + 6.8, MAT['snow'])
    mb.build('Standing stone', None, .15)
    return Vector((x, y, top + 8.2))

# ---------- the forest for this film: thick under the flight, thinner elsewhere ----------
def forest(avoid):
    T.MAT['needles'] = T.needles(); T.MAT['bark'] = mat('Bark', (.05, .035, .025), .9)
    coll = bpy.data.collections.new('Pines')
    for i, (seed, sl) in enumerate(((3, 1.0), (8, .85), (13, 1.12), (21, .75))):
        coll.objects.link(T.pine(f'Pine {i}', seed, sl))
    pts, var, sca, rot = [], [], [], []
    for _ in range(520000):
        x, y = R.uniform(-900, 1500), R.uniform(-1200, 2400)
        s_, d = T.near_line(x, y)
        if abs(d) < 7.5: continue
        z, m, E, _ = ground_z(x, y)
        if m > -7: continue
        if math.hypot(x - CASTLE.x, y - CASTLE.y) < 105: continue
        if any(math.hypot(x - ax, y - ay) < ar for ax, ay, ar in avoid): continue
        corridor = 150 < x < 760 and -1150 < y < -20
        p = 1 / 18 if corridor else (1 / 40 if abs(d) < 320 or E < 1.7 else 1 / 200)
        p *= 20 * sstep(-.4, .15, T.fbm(x * .012, y * .012, 5))
        if R.random() > p: continue
        pts.append((x, y, z - .15)); var.append(R.randrange(4)); sca.append(R.uniform(.7, 1.7)); rot.append(R.uniform(0, 6.28))
    me = bpy.data.meshes.new('Forest points'); me.from_pydata(pts, [], []); me.update()
    for nm, kind, vals in (('variant', 'INT', var), ('scale', 'FLOAT', sca), ('rot', 'FLOAT', rot)):
        at = me.attributes.new(nm, kind, 'POINT'); at.data.foreach_set('value', vals)
    o = link(bpy.data.objects.new('Forest', me))
    t = bpy.data.node_groups.new('Forest instances', 'GeometryNodeTree')
    t.interface.new_socket('Geometry', in_out='INPUT', socket_type='NodeSocketGeometry')
    t.interface.new_socket('Geometry', in_out='OUTPUT', socket_type='NodeSocketGeometry')
    gi = t.nodes.new('NodeGroupInput'); go = t.nodes.new('NodeGroupOutput')
    ci = t.nodes.new('GeometryNodeCollectionInfo'); ci.inputs['Collection'].default_value = coll
    ci.inputs['Separate Children'].default_value = True; ci.inputs['Reset Children'].default_value = True
    iop = t.nodes.new('GeometryNodeInstanceOnPoints'); iop.inputs['Pick Instance'].default_value = True
    def named(nm, dt):
        n = t.nodes.new('GeometryNodeInputNamedAttribute'); n.data_type = dt; n.inputs['Name'].default_value = nm
        return n.outputs['Attribute']
    cx = t.nodes.new('ShaderNodeCombineXYZ'); t.links.new(named('rot', 'FLOAT'), cx.inputs['Z'])
    t.links.new(gi.outputs[0], iop.inputs['Points']); t.links.new(ci.outputs[0], iop.inputs['Instance'])
    t.links.new(named('variant', 'INT'), iop.inputs['Instance Index'])
    t.links.new(cx.outputs[0], iop.inputs['Rotation']); t.links.new(named('scale', 'FLOAT'), iop.inputs['Scale'])
    t.links.new(iop.outputs[0], go.inputs[0])
    modifier(o, 'NODES').node_group = t
    print('TREES', len(pts))

def loch_ice():
    """As in train.py, reaching further south (this film looks down on the loch's south end)."""
    step = 8.0
    x0, x1, y0, y1 = -480.0, 1260.0, -160.0, 1900.0
    nx, ny = int((x1 - x0) / step) + 1, int((y1 - y0) / step) + 1
    v, sh = [], []
    for j in range(ny):
        for i in range(nx):
            x, y = x0 + i * step, y0 + j * step
            s_, d = T.near_line(x, y)
            m, _ = T.into_loch(x, y, s_, d)
            v.append((x, y, T.ICE_Z)); sh.append(m)
    f = [(j * nx + i, j * nx + i + 1, (j + 1) * nx + i + 1, (j + 1) * nx + i) for j in range(ny - 1) for i in range(nx - 1)]
    o = mesh_from('Loch ice', v, f)
    at = o.data.attributes.new('shore', 'FLOAT', 'POINT'); at.data.foreach_set('value', sh)
    assign(o, T.ice())

# ---------- the camera ----------
# Key points: frame, location, where it looks. Out of the white-out over the hall roof, past the keep, over the north
# wall, down the hill over the pines, then slowing and climbing to hang over the grounds.
def cam_keys():
    cx, cy, z = CASTLE.x, CASTLE.y, ZP
    END, AIM = Vector((492.0, -470.0, 172.0)), Vector((470.0, 620.0, 10.0))
    def over(x, y, h): return Vector((x, y, ground_at(x, y) + h))
    return [
        (1,   Vector((cx + 1, cy - 62, z + 32)), Vector((cx + 1, cy + 40, z + 20))),
        (16,  Vector((cx + 1, cy - 24, z + 31)), Vector((cx + 4, cy + 80, z + 12))),
        (30,  Vector((cx + 5, cy + 18, z + 30)), Vector((cx + 10, cy + 130, z + 2))),
        (44,  Vector((cx + 9, cy + 60, z + 24)), Vector((cx + 22, cy + 170, z - 12))),
        (80,  over(cx + 26, cy + 140, 30), over(cx + 40, cy + 250, 10)),
        (118, over(cx + 46, cy + 215, 31), over(cx + 60, cy + 340, 6)),
        (150, over(cx + 62, cy + 270, 36), over(cx + 70, cy + 430, 2)),
        (190, Vector((488.0, -478.0, 150.0)), Vector((478.0, 300.0, 0.0))),
        (235, END, AIM),
        (300, END + Vector((1.5, 4.0, 1.0)), AIM + Vector((0, 0, 4.0))),
    ]

def camera_rig():
    ks = cam_keys()
    cam = camera(tuple(ks[0][1]), tuple(ks[0][2]), lens=24)
    cam.data.sensor_fit = 'HORIZONTAL'; cam.data.sensor_width = 36
    cam.data.clip_start = .1; cam.data.clip_end = 12000
    target = empty('Camera aim', tuple(ks[0][2]))
    for f, loc, aim_ in ks:
        cam.location = loc; cam.keyframe_insert('location', frame=f)
        target.location = aim_; target.keyframe_insert('location', frame=f)
    for f, ln in ((1, 22), (44, 22), (150, 24), (235, 21), (300, 21)):
        cam.data.lens = ln; cam.data.keyframe_insert('lens', frame=f)
    c_ = cam.constraints.new('TRACK_TO'); c_.target = target; c_.track_axis = 'TRACK_NEGATIVE_Z'; c_.up_axis = 'UP_Y'
    # a little buffeting while it flies fast and low
    act = cam.animation_data.action
    for idx in range(3):
        fc = act.fcurve_ensure_for_datablock(cam, 'location', index=idx)
        md = fc.modifiers.new('NOISE'); md.scale = 9; md.strength = .5; md.phase = R.uniform(0, 50)
        md.use_restricted_range = True; md.frame_start = 1; md.frame_end = 175; md.blend_in = 2; md.blend_out = 40
    return cam, target

def cam_frames(cam):
    """The camera's position and its right/up/forward vectors at every frame (for placing the flames)."""
    out = {}
    for f in range(-10, FRAMES[1] + 6):
        s.frame_set(f)
        mw = cam.matrix_world
        out[f] = (mw.translation.copy(), mw.to_3x3() @ Vector((1, 0, 0)), mw.to_3x3() @ Vector((0, 1, 0)), -(mw.to_3x3() @ Vector((0, 0, 1))))
    s.frame_set(1)
    return out

def ray_ground(o, d, far=6000.0):
    """March a ray over the land and ice; the first point where it goes under."""
    t = 2.0
    while t < far:
        p = o + d * t
        if p.z < max(ground_at(p.x, p.y), T.ICE_Z): return p
        t += max(1.0, t * .004)
    return None

def screen_ray(cf, frame, sx, sy, lens):
    loc, rt, up, fw = cf[frame]
    k = 18.0 / lens
    return loc, (fw + rt * ((sx - .5) * 2 * k) + up * ((.5 - sy) * 2 * k * 9 / 16)).normalized()

def pick_places(cf):
    """Choose where the four flames come to rest by where they will be in the last frame: far apart in the four
    corners of interest, and nothing in the calm middle. Each place is then built where its ray meets the land."""
    lens = 21.0
    best = {}
    def scan(name, xs, ys, want, test):
        for sx in xs:
            for sy in ys:
                o, d = screen_ray(cf, FRAMES[1], sx, sy, lens)
                p = ray_ground(o, d)
                if p is None: continue
                s_, dd = T.near_line(p.x, p.y)
                m, E = T.into_loch(p.x, p.y, s_, dd)
                if not test(m, dd, p): continue
                score = (sx - want[0]) ** 2 + (sy - want[1]) ** 2
                if name not in best or score < best[name][0]: best[name] = (score, p, m, (sx, sy))
    g = [i / 100 for i in range(4, 97)]
    scan('red', g[:30], [i / 100 for i in range(55, 92)], (.17, .74), lambda m, dd, p: m < -35 and abs(dd) > 25 and math.hypot(p.x - CASTLE.x, p.y - CASTLE.y) > 200)
    scan('blue', g[60:], [i / 100 for i in range(52, 92)], (.84, .72), lambda m, dd, p: -14 < m < -6)
    scan('violet', g[55:85], [i / 100 for i in range(34, 52)], (.73, .41), lambda m, dd, p: m > 140)
    for k, v in best.items(): print('PLACE', k, [round(c, 1) for c in v[1]], 'loch', round(v[2], 1), 'screen', v[3])
    return best['red'][1], best['blue'][1], best['violet'][1]

# ---------- the four flames ----------
def clock(m):
    """A Value node keyed to the current frame (drivers aren't needed: two linear keys)."""
    v = N(m, 'ShaderNodeValue'); v.name = 'Frame'
    keys(m.node_tree, 'nodes["Frame"].outputs[0].default_value', [-20, 400], [(-20.0,), (400.0,)])
    return v.outputs[0]

def additive(m, strength, color):
    em = N(m, 'ShaderNodeEmission')
    if isinstance(color, tuple): em.inputs['Color'].default_value = (*color, 1)
    else: L(m, color, em.inputs['Color'])
    L(m, strength, em.inputs['Strength'])
    tr = N(m, 'ShaderNodeBsdfTransparent'); ad = N(m, 'ShaderNodeAddShader')
    L(m, tr.outputs[0], ad.inputs[0]); L(m, em.outputs[0], ad.inputs[1])
    out = m.node_tree.nodes.new('ShaderNodeOutputMaterial'); L(m, ad.outputs[0], out.inputs[0])

GAIN = {'blue': .62}               # blue burns dimmer so it stays a clear blue, not white (as in ball.py)

def saturate(c, k):
    l = .2126 * c[0] + .7152 * c[1] + .0722 * c[2]
    return tuple(max(0.0, l + (x - l) * k) for x in c)

def fire_material(name, col, seed):
    """A living flame drawn on a card that always faces the camera (the same drawing as ball.py's, so the two films
    cut together): a teardrop whose round foot sits at the card's origin, its colour pushed hard toward the edges
    with only a small white-hot heart, brighter and darker tongues churning inside, a soft glowing edge, and the
    upper half pushed about by rising noise so the tip licks, tears and flickers. The object's colour (red
    channel) scales its brightness."""
    m = bpy.data.materials.new(f'{name} flame fire'); m.node_tree.nodes.clear()
    t = clock(m)
    x, _, z = xyz(m, coords(m))
    v = map_r(m, z, -.6, 1.4, 0, 1)                                    # 0 at the foot, 1 at the tip
    def nz(sx, sz, speed, wsp, scale, detail):
        cv = N(m, 'ShaderNodeCombineXYZ')
        L(m, M(m, 'MULTIPLY', x, sx), cv.inputs[0])
        L(m, M(m, 'SUBTRACT', M(m, 'MULTIPLY', z, sz), M(m, 'MULTIPLY', t, speed)), cv.inputs[1])
        cv.inputs[2].default_value = seed
        n = N(m, 'ShaderNodeTexNoise', Scale=scale, Detail=detail, Roughness=.55, _noise_dimensions='4D')
        L(m, cv.outputs[0], n.inputs['Vector']); L(m, M(m, 'MULTIPLY', t, wsp), n.inputs['W'])
        return n.outputs['Fac']
    n1 = nz(1.0, .8, .16, .045, 1.6, 2.0)                              # slow sway
    n2 = nz(2.6, 1.8, .42, .1, 2.8, 4.0)                               # quick licks
    vv = M(m, 'POWER', v, 1.4)
    xd = M(m, 'ADD', x, M(m, 'MULTIPLY', M(m, 'SUBTRACT', n1, .5), M(m, 'MULTIPLY', vv, 1.3)))
    zd = M(m, 'ADD', z, M(m, 'MULTIPLY', M(m, 'SUBTRACT', n2, .5), M(m, 'MULTIPLY', v, .5)))
    up_ = M(m, 'DIVIDE', M(m, 'MAXIMUM', zd, 0), 1.3)                   # 0 at the foot's centre, 1 at the tip
    dn_ = M(m, 'DIVIDE', M(m, 'MAXIMUM', M(m, 'MULTIPLY', zd, -1), 0), .5)
    pinch = M(m, 'MAXIMUM', M(m, 'POWER', M(m, 'MAXIMUM', M(m, 'SUBTRACT', 1, up_), 0), 1.15), .02)
    dx = M(m, 'DIVIDE', xd, M(m, 'MULTIPLY', pinch, .52))
    ud = M(m, 'ADD', up_, dn_)
    d = M(m, 'SQRT', M(m, 'ADD', M(m, 'MULTIPLY', dx, dx), M(m, 'MULTIPLY', ud, ud)))
    i0 = M(m, 'SUBTRACT', 1, d)
    rag = M(m, 'MULTIPLY', M(m, 'SUBTRACT', n2, .36), M(m, 'ADD', M(m, 'MULTIPLY', M(m, 'POWER', up_, 1.1), 2.3), .2))   # a torn tip, a flickering edge
    I = M(m, 'MAXIMUM', M(m, 'SUBTRACT', i0, rag), 0)
    mask = map_r(m, I, 0, .22, 0, 1, True)                              # a soft glowing edge
    oi = N(m, 'ShaderNodeObjectInfo'); gain, _, _ = xyz(m, oi.outputs['Color'])
    body = saturate(col, 1.5)
    hotc = tuple(min(1.0, c * .3 + .75) for c in col)
    heart = map_r(m, I, .86, .98, 0, 1, True)                           # a small white-hot heart only
    colr = mixc(m, heart, body, hotc)
    churn = map_r(m, n2, .3, .7, .55, 1.35)                             # brighter and darker tongues inside
    body_k = M(m, 'MULTIPLY', M(m, 'ADD', .55, M(m, 'MULTIPLY', M(m, 'POWER', I, 1.6), 3.4)), churn)
    k = M(m, 'MULTIPLY', M(m, 'MULTIPLY', mask, M(m, 'ADD', body_k, M(m, 'MULTIPLY', heart, 6.0))), gain)
    additive(m, k, colr)
    return m

def glow_material(name, col):
    """A faint coloured glow round each flame (light in the snowy air), scaled by the object's colour. Kept weak
    (as in ball.py): a strong halo turns the flames back into blobs."""
    m = bpy.data.materials.new(f'{name} flame halo'); m.node_tree.nodes.clear()
    lw = N(m, 'ShaderNodeLayerWeight'); lw.inputs['Blend'].default_value = .5
    soft = M(m, 'POWER', M(m, 'SUBTRACT', 1, lw.outputs['Facing']), 5.0)
    oi = N(m, 'ShaderNodeObjectInfo'); gain, _, _ = xyz(m, oi.outputs['Color'])
    additive(m, M(m, 'MULTIPLY', M(m, 'MULTIPLY', soft, .22), gain), saturate(col, 1.3))
    return m

def spark_material(name, col, strength):
    """Sparks and embers: bright points that fade out right at the lens."""
    m = bpy.data.materials.new(name); m.node_tree.nodes.clear()
    cd = N(m, 'ShaderNodeCameraData')
    additive(m, M(m, 'MULTIPLY', map_r(m, cd.outputs['View Distance'], 3, 10, 0, 1, True), strength), col)
    return m

def beam_material(name, col):
    """The beacon: a faint shaft of the flame's colour rising from where it rests, brightest at the foot, fading
    upward, with a slow shimmer climbing it. Faded in by the object's colour."""
    m = bpy.data.materials.new(f'{name} beacon beam'); m.node_tree.nodes.clear()
    t = clock(m)
    gc = N(m, 'ShaderNodeTexCoord'); _, _, h = xyz(m, gc.outputs['Generated'])
    lw = N(m, 'ShaderNodeLayerWeight'); lw.inputs['Blend'].default_value = .5
    prof = M(m, 'POWER', M(m, 'SUBTRACT', 1, lw.outputs['Facing']), 3.0)
    fall = M(m, 'MULTIPLY', M(m, 'POWER', M(m, 'SUBTRACT', 1, h), 2.2), map_r(m, h, 0, .03, 0, 1, True))
    cv = N(m, 'ShaderNodeCombineXYZ'); L(m, M(m, 'SUBTRACT', M(m, 'MULTIPLY', h, 6.0), M(m, 'MULTIPLY', t, .05)), cv.inputs[2])
    sh = N(m, 'ShaderNodeTexNoise', Scale=1.0, Detail=1.0); L(m, cv.outputs[0], sh.inputs['Vector'])
    oi = N(m, 'ShaderNodeObjectInfo'); gain, _, _ = xyz(m, oi.outputs['Color'])
    k = M(m, 'MULTIPLY', M(m, 'MULTIPLY', M(m, 'MULTIPLY', prof, fall), map_r(m, sh.outputs['Fac'], .3, .7, .55, 1.25)), M(m, 'MULTIPLY', gain, .6))
    additive(m, k, col)
    return m

def trail_material(name, col, arrive):
    """Lit only where the flame has just been: 'born' (the frame the flame passed each ring of the tube) against the
    current frame, fading over 26 frames, brightest along the tube's core."""
    m = bpy.data.materials.new(f'{name} trail')
    nt = m.node_tree; nt.nodes.clear()
    out = nt.nodes.new('ShaderNodeOutputMaterial')
    born = N(m, 'ShaderNodeAttribute', _attribute_name='born', _attribute_type='GEOMETRY')
    age = M(m, 'SUBTRACT', clock(m), born.outputs['Fac'])
    fade = M(m, 'MULTIPLY', M(m, 'GREATER_THAN', age, -.5), M(m, 'POWER', map_r(m, age, 0, 18, 1, 0), 2.2))
    fade = M(m, 'MULTIPLY', fade, M(m, 'LESS_THAN', born.outputs['Fac'], arrive + 1))   # no new trail once at rest
    cd = N(m, 'ShaderNodeCameraData')                                           # never a beam across the lens
    fade = M(m, 'MULTIPLY', fade, map_r(m, cd.outputs['View Distance'], 4, 16, 0, 1, True))
    lw = N(m, 'ShaderNodeLayerWeight'); lw.inputs['Blend'].default_value = .5
    core = M(m, 'POWER', M(m, 'SUBTRACT', 1, lw.outputs['Facing']), 2.0)
    flick = N(m, 'ShaderNodeTexNoise', Scale=.8, Detail=2.0); L(m, coords(m), flick.inputs['Vector'])
    k = M(m, 'MULTIPLY', M(m, 'MULTIPLY', fade, core), M(m, 'MULTIPLY', map_r(m, flick.outputs['Fac'], .3, .7, .5, 1.4), 6.0))
    em = N(m, 'ShaderNodeEmission'); em.inputs['Color'].default_value = (*col, 1); L(m, k, em.inputs['Strength'])
    tr = N(m, 'ShaderNodeBsdfTransparent'); ad = N(m, 'ShaderNodeAddShader')
    L(m, tr.outputs[0], ad.inputs[0]); L(m, em.outputs[0], ad.inputs[1]); L(m, ad.outputs[0], out.inputs[0])
    return m

def bez(p0, p1, p2, p3, u):
    a = 1 - u
    return p0 * a ** 3 + p1 * 3 * a * a * u + p2 * 3 * a * u * u + p3 * u ** 3

def flame_paths(cf, places):
    """Every flame's position at every frame. Before the split: a tight group ahead of the camera, spiralling once
    round the line of flight from frame 40 to 150. After: a curve from where it was, going the way it was going,
    to its own place (red swooping down, blue diving low over the shore, gold rising, violet skimming the ice)."""
    red, blue, violet, gold = places
    names = list(FLAMES)
    paths = {n: {} for n in names}
    for f in range(-10, SPLIT + 1):
        loc, rt, up, fw = cf[f]
        lead = 13 + 9 * sstep(1, 60, f)
        centre = loc + fw * lead - up * (1.5 + 3.0 * sstep(20, 70, f))
        spin = 2 * math.pi * sstep(40, 150, f)
        rad = 2.6 + 1.2 * math.sin(f * .07)
        for i, n in enumerate(names):
            a = spin + i * math.pi / 2 + .25
            wob = Vector((math.sin(f * .23 + i * 2), math.cos(f * .19 + i), math.sin(f * .17 + i * 3))) * .5
            paths[n][f] = centre + (rt * math.cos(a) + up * math.sin(a)) * rad + fw * (1.5 * math.sin(a * 2 + i)) + wob
    arrive = {'red': 206, 'blue': 214, 'violet': 224, 'gold': 230}
    ends = {'red': red, 'blue': blue, 'violet': violet, 'gold': gold}
    for n in names:
        D = ends[n]; P0 = paths[n][SPLIT]; V = paths[n][SPLIT] - paths[n][SPLIT - 1]
        Tn = arrive[n] - SPLIT
        e = 2.4                                                                  # fast away, gentle arrival
        B1 = P0 + V * (Tn / (3 * e))
        far = (D - P0).length
        if n == 'red': B2 = D + Vector((0, 0, far * .45))
        elif n == 'blue': B2 = D + ((P0 - D) * Vector((1, 1, 0))).normalized() * far * .35 + Vector((0, 0, 6))
        elif n == 'gold': B2 = D + (P0 - D) * Vector((.25, .25, 0)) + Vector((0, 0, (D.z - P0.z) * .9))   # up into the aurora, then down onto its peak
        else: B2 = D + ((P0 - D) * Vector((1, 1, 0))).normalized() * far * .4 + Vector((0, 0, 10))
        for f in range(SPLIT + 1, FRAMES[1] + 6):
            t = min(1.0, (f - SPLIT) / Tn)
            u = 1 - (1 - t) ** e
            p = bez(P0, B1, B2, D, u)
            if f > arrive[n]:                                                    # at rest: a slow bob
                p = D + Vector((0, 0, .5 * math.sin((f - arrive[n]) * .09 + len(n))))
            paths[n][f] = p
    return paths, arrive

def flames(cf, paths, arrive):
    roots = {}
    for i, (n, col) in enumerate(FLAMES.items()):
        root = empty(f'Flame {n}', (0, 0, 0))
        frames = list(range(-10, FRAMES[1] + 6))
        keys(root, 'location', frames, [tuple(paths[n][f]) for f in frames])
        # the fire: a card that turns to face the camera, staying upright
        card = mesh_from(f'Flame {n} fire', [(-1, 0, -.6), (1, 0, -.6), (1, 0, 1.4), (-1, 0, 1.4)], [(0, 1, 2, 3)])
        assign(card, fire_material(n, col, 3.7 * i + 1.3)); card.parent = root
        card.visible_shadow = card.visible_diffuse = False
        c_ = card.constraints.new('TRACK_TO'); c_.target = s.camera; c_.track_axis = 'TRACK_NEGATIVE_Y'; c_.up_axis = 'UP_Z'
        bpy.ops.mesh.primitive_uv_sphere_add(segments=32, ring_count=16, radius=.5)
        halo = bpy.context.active_object; halo.name = f'Flame {n} halo'; assign(halo, glow_material(n, col)); halo.parent = root
        halo.visible_shadow = halo.visible_diffuse = False
        for p in halo.data.polygons: p.use_smooth = True
        # far off, the flame keeps a steady size on screen; it flickers in flight and, at rest, brightens and pulses
        rows, hrows, gains, hgains, en = [], [], [], [], []
        for f in frames:
            r_h = .5 * grow_at(cf, paths[n], f)
            if f <= arrive[n]:
                k = .88 + .2 * noise.noise((f * .35, len(n) * 3.0, 0)); g = 1.0; hg = 1.0
                e = (350 + 4450 * sstep(38, 82, f)) * k                        # gentle on the castle stone
            else:
                t = sstep(0, 24, f - arrive[n]); k = .9 + .1 * math.sin((f - arrive[n]) * .16 + len(n))
                g = (1 + .15 * t) * k; hg = k
                e = (4800 + 4200 * t) * k
            rows.append((r_h * (1.85 + .1 * max(0.0, 1 - (r_h / .5 - 1) / 2)),) * 3); hrows.append((r_h * 2.6,) * 3)
            g *= GAIN.get(n, 1.0); hg *= GAIN.get(n, 1.0)
            gains.append((g, g, g, 1.0)); hgains.append((hg, hg, hg, 1.0)); en.append((e,))
        keys(card, 'scale', frames, rows); keys(card, 'color', frames, gains)
        keys(halo, 'scale', frames, hrows); keys(halo, 'color', frames, hgains)
        l = bpy.data.lights.new(f'Flame {n} light', 'POINT'); l.color = col; l.shadow_soft_size = .35; l.energy = 4000
        link(bpy.data.objects.new(l.name, l), root)
        keys(l, 'energy', frames, en)
        # the trail: a tube along the whole flight, its rings stamped with the frame the flame passed them
        v, f_, born = [], [], []
        ring = 8
        samples = [(fr + k / 3) for fr in range(-10, FRAMES[1] + 5) for k in range(3)]
        def at(t):
            a = math.floor(t); b = a + 1; w = t - a
            return paths[n][int(a)].lerp(paths[n][min(int(b), FRAMES[1] + 5)], w)
        prev_side = Vector((0, 0, 1))
        for j, t in enumerate(samples):
            p = at(t); q = at(min(t + .34, FRAMES[1] + 5))
            tan = (q - p); tan = tan.normalized() if tan.length > 1e-4 else Vector((0, 1, 0))
            side = tan.cross(prev_side); side = side.normalized() if side.length > 1e-4 else Vector((1, 0, 0))
            up2 = side.cross(tan).normalized(); prev_side = up2
            fr_ = min(max(int(t), -10), FRAMES[1] + 5)                          # thin, but never thinner than a line
            rad = max(.05, (p - cf[fr_][0]).length * .0013)
            for k in range(ring):
                a = 2 * math.pi * k / ring
                v.append(tuple(p + (side * math.cos(a) + up2 * math.sin(a)) * rad)); born.append(t)
        for j in range(len(samples) - 1):
            for k in range(ring):
                a = j * ring + k; b = j * ring + (k + 1) % ring
                f_.append((a, b, b + ring, a + ring))
        tr = mesh_from(f'Flame {n} trail', v, f_)
        at_ = tr.data.attributes.new('born', 'FLOAT', 'POINT'); at_.data.foreach_set('value', born)
        assign(tr, trail_material(n, col, arrive[n]))
        for p in tr.data.polygons: p.use_smooth = True
        tr.visible_shadow = tr.visible_diffuse = False
        sparks(n, col, paths[n], arrive[n], cf)
        beacon(n, col, paths[n][arrive[n]], arrive[n], cf)
        roots[n] = root
    return roots

def grow_at(cf, path, f):
    """How much a flame is scaled up at frame f so that, far off, it keeps a steady size on screen."""
    f = min(max(f, -10), FRAMES[1] + 5)
    return max(1.0, (path[f] - cf[f][0]).length * .017 / .5)

def particle_mesh(m):
    bpy.ops.mesh.primitive_ico_sphere_add(subdivisions=1, radius=.05)
    proto = bpy.context.active_object; me = proto.data; bpy.data.objects.remove(proto)
    me.materials.append(m)
    return me

def sparks(n, col, path, arrive, cf):
    """In flight: a wake of quick bright sparks and slower embers that drift, flicker and burn out. At rest: a few
    embers rising off the flame. Sizes and speeds follow the flame's own scale, so they read however far off."""
    spark_me = particle_mesh(spark_material(f'{n} spark', tuple(min(1.0, c * .6 + .4) for c in col), 40.0))
    ember_me = particle_mesh(spark_material(f'{n} ember spark', tuple(min(1.0, c * 1.15 + .05) for c in col), 22.0))
    jobs = [('flight', R.randint(-6, arrive - 1)) for _ in range(215)] + [('rest', R.randint(arrive - 3, FRAMES[1])) for _ in range(40)]
    for k, (kind, b) in enumerate(jobs):
        g = grow_at(cf, path, b); r_h = .5 * g
        vel = path[b] - path[b - 1]
        rnd = Vector((R.uniform(-1, 1), R.uniform(-1, 1), R.uniform(-.6, 1.2))).normalized()
        if kind == 'rest':
            me, life = ember_me, R.randint(30, 60)
            p0 = path[b] + Vector((R.uniform(-.3, .3), R.uniform(-.3, .3), R.uniform(.3, .8))) * r_h
            v = Vector((R.uniform(-.01, .01), R.uniform(-.01, .01), R.uniform(.022, .045))) * r_h
            grav, size = 0.0, R.uniform(.05, .09) * r_h / .05
        elif R.random() < .55:
            me, life = spark_me, R.randint(8, 20)
            p0 = path[b].copy()
            v = vel * R.uniform(.05, .35) + rnd * R.uniform(.08, .35) * g
            grav, size = -.004 * g, R.uniform(.6, 1.3) * g
        else:
            me, life = ember_me, R.randint(22, 45)
            p0 = path[b] + rnd * R.uniform(0, .3) * g
            v = vel * R.uniform(0, .12) + rnd * R.uniform(.02, .07) * g + Vector((0, 0, .02 * g))
            grav, size = 0.0, R.uniform(1.0, 1.9) * g
        o = link(bpy.data.objects.new(f'Spark {n} {k}', me)); o.visible_shadow = o.visible_diffuse = False
        ph = R.uniform(0, 6.3)
        fr, loc, sc = [], [], []
        for a in sorted(set(list(range(0, life + 1, 2)) + [life])):
            t = a / life
            p = p0 + v * a * (1 - .3 * t) + Vector((0, 0, grav * a * a))
            if me is ember_me: p += Vector((math.sin(a * .3 + ph), math.cos(a * .23 + ph), 0)) * .15 * r_h * t
            flick = .75 + .25 * math.sin(a * 1.3 + ph) if me is ember_me else 1.0
            fr.append(b + a); loc.append(tuple(p)); sc.append(((1 - t) ** 1.3 * size * flick,) * 3)
        keys(o, 'location', fr, loc); keys(o, 'scale', fr, sc)
        keys(o, 'hide_render', [b - 2, b - 1, b + life, b + life + 1], [(1,), (0,), (0,), (1,)], 'CONSTANT')

def beacon(n, col, D, arrive, cf):
    """A faint shaft of the flame's colour rising from where it lands: it marks the place to go."""
    d = (D - cf[FRAMES[1]][0]).length
    r, h = d * .006, d * .3
    bpy.ops.mesh.primitive_cylinder_add(vertices=24, radius=1.0, depth=1.0, end_fill_type='NOTHING')
    o = bpy.context.active_object; o.name = f'Flame {n} beacon'
    o.location = D + Vector((0, 0, h / 2 - .2 * .5 * d * .017 / .5)); o.scale = (r, r, h)
    for p in o.data.polygons: p.use_smooth = True
    assign(o, beam_material(n, col)); o.visible_shadow = o.visible_diffuse = False
    fr = list(range(arrive - 2, FRAMES[1] + 6))
    keys(o, 'color', fr, [((sstep(0, 30, f - arrive) * (.85 + .15 * math.sin(f * .11 + len(n))),) * 3 + (1.0,)) for f in fr])
    keys(o, 'hide_render', [arrive - 3, arrive - 2], [(1,), (0,)], 'CONSTANT')

def gold_place(cf):
    """Gold rests just above a mountain peak in the upper left of the last frame, well below the aurora: the
    highest local summit of the range's outline between 17% and 33% across."""
    loc, rt, up, fw = cf[FRAMES[1]]
    k = 18.0 / 21.0
    mo = bpy.data.objects['Mountains']; mw = mo.matrix_world
    top = {}
    for v in mo.data.vertices:
        w = mw @ v.co; dd = w - loc; zf = dd.dot(fw)
        if zf <= 0: continue
        sx = .5 + dd.dot(rt) / zf / (2 * k)
        if not .08 < sx < .42: continue
        sy = .5 - dd.dot(up) / zf / (2 * k * 9 / 16)
        b = int(sx * 200)
        if b not in top or sy < top[b][0]: top[b] = (sy, w, zf)
    peaks = [b for b in top if 34 <= b <= 66 and all(top[b][0] <= top[c][0] for c in range(b - 7, b + 8) if c in top)]
    b = min(peaks, key=lambda b: top[b][0] + abs(b / 200 - .25) * .3)
    sy, w, zf = top[b]
    print('PEAK gold', [round(c) for c in w], 'screen', (round(b / 200, 3), round(sy, 3)), 'dist', round(zf))
    return w + Vector((0, 0, .036 * zf * 2 * k * 9 / 16))

# ---------- the white-out ----------
def whiteout(start):
    """The swirl of snow the camera bursts out of: a ball of bright, churning snow-fog round the start, thinning to
    nothing at its edge, gone by frame 30."""
    bpy.ops.mesh.primitive_ico_sphere_add(subdivisions=3, radius=1.0)
    o = bpy.context.active_object; o.name = 'White-out'
    o.location = start + Vector((0, 4, 0)); o.scale = (34, 40, 26)
    m = bpy.data.materials.new('White-out snow')
    nt = m.node_tree; nt.nodes.clear()
    out = nt.nodes.new('ShaderNodeOutputMaterial'); pv = nt.nodes.new('ShaderNodeVolumePrincipled')
    co = coords(m)
    nz = N(m, 'ShaderNodeTexNoise', Scale=2.6, Detail=6.0, Roughness=.62, Distortion=.8, _noise_dimensions='4D'); L(m, co, nz.inputs['Vector'])
    keys(nt, f'nodes["{nz.name}"].inputs[1].default_value', [1, 40], [(0.0,), (2.4,)])
    vl = N(m, 'ShaderNodeVectorMath', _operation='LENGTH'); L(m, co, vl.inputs[0])
    fall = map_r(m, M(m, 'ADD', vl.outputs['Value'], M(m, 'MULTIPLY', M(m, 'SUBTRACT', nz.outputs['Fac'], .5), .6)), .35, 1.0, 1, 0, True)
    dens = M(m, 'MULTIPLY', fall, M(m, 'POWER', map_r(m, nz.outputs['Fac'], .38, .68, .0, 1.0, True), 1.6))   # swirls with gaps
    L(m, M(m, 'MULTIPLY', dens, .14), pv.inputs['Density'])
    pv.inputs['Color'].default_value = (.9, .93, 1.0, 1)
    pv.inputs['Emission Color'].default_value = (.85, .9, 1.0, 1)
    L(m, M(m, 'MULTIPLY', dens, .3), pv.inputs['Emission Strength'])
    nt.links.new(pv.outputs[0], out.inputs['Volume'])
    o.data.materials.append(m)
    o.visible_shadow = False
    keys(o, 'rotation_euler', [1, 40], [(0, 0, 0), (0, .3, 1.4)])
    keys(o, 'hide_render', [34, 35], [(0,), (1,)], 'CONSTANT')

# ---------- snow that stays flakes ----------
def steady_snow(cam, cf):
    """Motion blur smears the falling snow by the camera's own movement during the shutter, and as the camera
    climbs that reads as rain. So within each frame's shutter the flakes are carried along with the camera (by its
    movement since the frame's centre: an anchor keyed to the camera, held constant across each frame), which
    cancels that smear; at the frame itself every flake is exactly where it was. Half the smear is kept while
    flying fast over the forest (it reads as speed), none from the climb on."""
    anchor = empty('Snow anchor', tuple(cf[1][0]))
    fr = list(range(-10, FRAMES[1] + 6))
    keys(anchor, 'location', [f - .5 for f in fr], [tuple(cf[f][0]) for f in fr], 'CONSTANT')
    keys(anchor, 'scale', [1, 140, 156], [(.5,) * 3, (.5,) * 3, (1.0,) * 3])
    t = bpy.data.node_groups['Snowfall']
    pts = next(n for n in t.nodes if n.bl_idname == 'GeometryNodePoints')
    src = pts.inputs['Position'].links[0].from_socket
    oc = t.nodes.new('GeometryNodeObjectInfo'); oc.inputs['Object'].default_value = cam
    oa = t.nodes.new('GeometryNodeObjectInfo'); oa.inputs['Object'].default_value = anchor
    sub = t.nodes.new('ShaderNodeVectorMath'); sub.operation = 'SUBTRACT'
    t.links.new(oc.outputs['Location'], sub.inputs[0]); t.links.new(oa.outputs['Location'], sub.inputs[1])
    mul = t.nodes.new('ShaderNodeVectorMath'); mul.operation = 'MULTIPLY'
    t.links.new(sub.outputs[0], mul.inputs[0]); t.links.new(oa.outputs['Scale'], mul.inputs[1])
    add = t.nodes.new('ShaderNodeVectorMath'); add.operation = 'ADD'
    t.links.new(src, add.inputs[0]); t.links.new(mul.outputs[0], add.inputs[1])
    t.links.new(add.outputs[0], pts.inputs['Position'])
    sn = bpy.data.objects['Snowfall']; sn.cycles.use_motion_blur = True; sn.cycles.use_deform_motion = True

# ---------- build ----------
def build():
    T.sky()
    cam, target = camera_rig()
    cf = cam_frames(cam)
    red, blue, violet = pick_places(cf)
    PADS.append((red.x, red.y, 7, ground_at(red.x, red.y)))
    to_loch = (Vector((T.LC[0], T.LC[1], 0)) - blue) * Vector((1, 1, 0))         # the shore entrance faces the water
    tl = to_loch.normalized()
    rest_red = red_tower(red.x, red.y)
    rest_blue = shore_entrance(blue.x - tl.x * 4, blue.y - tl.y * 4, math.atan2(tl.x, -tl.y))
    rest_violet = island(violet.x, violet.y)
    castle()
    glow = empty('No rail glow', (0, 0, -9000))
    T.the_line(glow)
    T.terrain(); loch_ice(); T.mountains()
    forest([(red.x, red.y, 7), (blue.x, blue.y, 18)])
    places = (rest_red, rest_blue, rest_violet, gold_place(cf))
    paths, arrive = flame_paths(cf, places)
    roots = flames(cf, paths, arrive)
    whiteout(cf[1][0])
    T.snowfall(cam)
    steady_snow(cam, cf)
    for nd in bpy.data.node_groups['Snowfall'].nodes:                          # no big flakes right at the lens
        if nd.bl_idname == 'ShaderNodeMapRange' and abs(nd.inputs['From Min'].default_value - .35) < 1e-4:
            nd.inputs['From Min'].default_value = 2.5; nd.inputs['From Max'].default_value = 7.0; print('SNOW near fade set')
    for m in bpy.data.materials:
        if m.node_tree and not any(w in m.name for w in ('trail', 'halo', 'flame', 'spark', 'beacon', 'White-out', 'Steam')): T.add_haze(m)
    return cam, roots, arrive

cam, roots, arrive = build()
use_gpu()
T.glow_pass()
s.view_settings.exposure = float(A.get('exposure', 0.0))

def write_json():
    from bpy_extras.object_utils import world_to_camera_view
    s.frame_set(FRAMES[1])
    pos = {}
    for n, r in roots.items():
        p = world_to_camera_view(s, s.camera, r.matrix_world.translation)
        pos[n] = [round(p.x, 4), round(1 - p.y, 4)]
    out = {'size': [1600, 900], 'fps': FPS, 'split': SPLIT, 'rest': max(arrive.values()), 'flames': pos}
    with open(os.path.join(HERE, '..', 'media', 'flight.json'), 'w') as f: json.dump(out, f)
    print('JSON', out)
    s.frame_set(1)

if A.get('save') or A.get('probe'): write_json()
finish('flight', FRAMES, (1600, 900), preview_frame=120)
