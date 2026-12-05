"""Alderwick's mishaps: what flies across the shop when the wrong wand misfires. Two short films with
transparent backgrounds, laid over the picture of the shop's interior.

    blender -b --factory-startup -P blender/mishap.py -- --kind boxes  --save    (blender/out/mishap-boxes.blend, frames 1-60)
    blender -b --factory-startup -P blender/mishap.py -- --kind papers --save    (blender/out/mishap-papers.blend, frames 1-75)
    blender -b --factory-startup -P blender/mishap.py -- --kind boxes --preview /tmp/m.png --frame 20

boxes:  a shelf's worth of wand boxes blasts out from the right in a puff of dust and tumbles across toward
        the camera; some lids pop off and their wands spin free.
papers: a gust: parchment sheets and order slips swirl from left to right, and a few old books flap
        their covers like birds.

1600 x 900, 30 frames a second, motion blur, no floor and no shadow catcher (they float over a picture).
The motion is simulated here in Python, frame by frame (gravity, air drag, spin), and stored as keyframes,
so the render machine needs no simulation cache.
"""
import sys, os, random
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from lib import *
from mathutils import Quaternion

KIND = args().get('kind', 'boxes')
rnd = random.Random(7 if KIND == 'boxes' else 11)
s = reset()
s.cycles.samples = 112
s.render.motion_blur_shutter = .5

CAM = camera((0, -11, 1.0), (0, 0, .7), lens=32)
# the frame at y = 0 is about 11 units wide and 6.2 tall
studio(center=(0, 0, .8), scale=3.2, key=1.15, rim=1.0, fill=1.1)

# ---------- materials ----------
def card(name, col, rough=.7):
    m = mat(name, col, rough)
    noise_bump(m, scale=60, strength=.12)
    return m

BOX_COLS = [(.10, .19, .30), (.20, .30, .17), (.62, .52, .34), (.30, .05, .04), (.50, .30, .06), (.08, .10, .16), (.32, .18, .10), (.16, .26, .30)]
BOX_MATS = [card(f'box{i}', c) for i, c in enumerate(BOX_COLS)]
LABEL = card('label', (.90, .84, .68), .8)
TRIM = gold('trim', .35)
WOODS = [mat(f'wood{i}', c, .45) for i, c in enumerate([(.30, .17, .09), (.55, .38, .22), (.12, .08, .07), (.68, .55, .38)])]
PAPER = card('paper', (.58, .44, .25), .8)
SLIP = card('slip', (.70, .62, .46), .85)
LEATHER = [mat(f'leather{i}', c, .55) for i, c in enumerate([(.30, .07, .06), (.10, .17, .12), (.20, .12, .07), (.12, .12, .24)])]
PAGES = card('pages', (.66, .56, .38), .9)

# ---------- motion: a tiny physics step, stored as keyframes ----------
G = Vector((0, 0, -9.8))

def fly(pos, vel, spin, frames, drag=.35, gravity=1.0, spin_drag=.4, extra=None):
    """Integrate a body through 'frames'; returns [(location, quaternion), ...] per frame."""
    p, v, q = Vector(pos), Vector(vel), Quaternion((1, 0, 0, 0))
    w = Vector(spin)
    out = []
    dt = 1 / FPS
    for i, f in enumerate(frames):
        out.append((p.copy(), q.copy()))
        for _ in range(4):                                   # sub-steps
            h = dt / 4
            acc = G * gravity - v * drag
            if extra: acc += extra(p, v, i * dt)
            v += acc * h; p += v * h
            w *= (1 - spin_drag * h)
            ang = w.length * h
            if ang > 0: q = Quaternion(w.normalized(), ang) @ q
    return out

def bake(o, track, frames):
    o.rotation_mode = 'QUATERNION'
    for (p, q), f in zip(track, frames):
        o.location = p; o.rotation_quaternion = q
        o.keyframe_insert('location', frame=f); o.keyframe_insert('rotation_quaternion', frame=f)
    linear(o)

def linear(o):
    ad = o.animation_data
    if not ad or not ad.action: return
    for fc in fcurves(ad.action):
        for k in fc.keyframe_points: k.interpolation = 'LINEAR'

def fcurves(action):
    """F-curves of an action (Blender 5 keeps them in layers / strips / channelbags)."""
    if hasattr(action, 'fcurves'):
        try: return list(action.fcurves)
        except Exception: pass
    out = []
    for layer in getattr(action, 'layers', []):
        for strip in layer.strips:
            for bag in getattr(strip, 'channelbags', []): out.extend(bag.fcurves)
    return out

def hide_until(o, f0, f1=None):
    """Not rendered before frame f0 (and after f1)."""
    o.hide_render = True; o.keyframe_insert('hide_render', frame=1)
    if f0 > 1:
        o.hide_render = True; o.keyframe_insert('hide_render', frame=f0 - 1)
    o.hide_render = False; o.keyframe_insert('hide_render', frame=f0)
    if f1:
        o.hide_render = True; o.keyframe_insert('hide_render', frame=f1)

def cube(name, size, m, bevel=.008):
    bpy.ops.mesh.primitive_cube_add(size=1)
    o = bpy.context.active_object; o.name = name
    o.scale = size; bpy.ops.object.transform_apply(scale=True)
    if bevel: modifier(o, 'BEVEL', width=bevel, segments=2)
    assign(o, m)
    return o

def join(objs, name):
    for x in bpy.context.selected_objects: x.select_set(False)
    for o in objs: o.select_set(True)
    bpy.context.view_layer.objects.active = objs[0]
    bpy.ops.object.join()
    o = bpy.context.active_object; o.name = name
    return o

# ================= boxes =================
def wand_mesh(name, length, m):
    bpy.ops.mesh.primitive_cone_add(vertices=12, radius1=.022, radius2=.011, depth=length)
    o = bpy.context.active_object; o.name = name
    o.rotation_euler = (0, math.radians(90), 0); bpy.ops.object.transform_apply(rotation=True)
    bpy.ops.mesh.primitive_cylinder_add(vertices=12, radius=.027, depth=length * .28, location=(-length * .36, 0, 0))
    h = bpy.context.active_object
    h.rotation_euler = (0, math.radians(90), 0); bpy.ops.object.transform_apply(rotation=True)
    o = join([o, h], name); smooth(o); assign(o, m)
    return o

def boxes():
    frames = list(range(1, 61))
    n = 34
    for i in range(n):
        L, W, H = rnd.uniform(1.25, 1.5), rnd.uniform(.24, .3), rnd.uniform(.18, .22)
        bm = rnd.choice(BOX_MATS)
        tray = cube(f'tray{i}', (L, W, H * .72), bm)
        tray.location = (0, 0, -H * .14); bpy.ops.object.transform_apply(location=True)
        lab = cube(f'lab{i}', (L * .34, .004, H * .36), LABEL, 0)
        lab.location = (rnd.uniform(-.15, .15), -W / 2 - .002, -H * .12); bpy.ops.object.transform_apply(location=True)
        lid = cube(f'lid{i}', (L * 1.015, W * 1.03, H * .38), bm)
        band = cube(f'band{i}', (.035, W * 1.05, H * .39), TRIM, 0)
        band.location = (L * .32, 0, 0); bpy.ops.object.transform_apply(location=True)
        lid = join([lid, band], f'lid{i}')
        body = join([tray, lab], f'box{i}')
        # the burst: from the right edge, a little above the middle; fanning left, up and toward the camera
        start = Vector((rnd.uniform(5.0, 6.8), rnd.uniform(-.5, 2.5), rnd.uniform(-.6, 2.4)))
        f0 = 1 + int(rnd.random() ** 1.8 * 11)            # most leave at once, a few stragglers
        near = rnd.random() < .3                           # some come right at the camera
        vel = Vector((-rnd.uniform(8, 15), -(rnd.uniform(5, 9) if near else rnd.uniform(-.5, 3)), rnd.uniform(-2.5, 7.5)))
        spin = Vector([rnd.uniform(-1, 1) for _ in range(3)]).normalized() * rnd.uniform(3, 10)
        grav = rnd.uniform(.8, 1.25)
        fr = frames[f0 - 1:]
        track = fly(start, vel, spin, fr, drag=.3, gravity=grav)
        # hold it at its start until it goes (hidden), then fly
        bake(body, [track[0]] * (f0 - 1) + track, frames)
        hide_until(body, f0)
        pop = rnd.random() < .35
        if pop:
            k = rnd.randint(5, 14)                         # frames after launch the lid comes off
            p, q = track[k]
            # carry the lid with the box up to then
            lid_off = Vector((0, 0, H * .42))
            lidtrack = [(pp + qq @ lid_off, qq) for pp, qq in track[:k]]
            v_box = (track[k][0] - track[k - 1][0]) * FPS
            up = q @ Vector((0, 0, 1))
            lt = fly(p + q @ lid_off, v_box + up * rnd.uniform(2.5, 4.5), spin * 1.6 + Vector((rnd.uniform(-8, 8), 0, 0)), fr[k:], drag=.45, gravity=1.2)
            bake(lid, [lidtrack[0]] * (f0 - 1) + lidtrack + lt, frames)
            hide_until(lid, f0)
            # the wand spins out
            wm = wand_mesh(f'wand{i}', L * .82, rnd.choice(WOODS))
            wt_in = [(pp, qq) for pp, qq in track[:k]]
            wt = fly(p + up * .05, v_box * 1.05 + up * rnd.uniform(1.5, 3), Vector((0, rnd.choice([-1, 1]) * rnd.uniform(14, 22), rnd.uniform(-3, 3))), fr[k:], drag=.2, gravity=1.15, spin_drag=.1)
            bake(wm, [wt_in[0]] * (f0 - 1) + wt_in + wt, frames)
            hide_until(wm, f0 + k)                       # inside the shut box until the lid goes
        else:
            lid_off = Vector((0, 0, H * .42))
            bake(lid, [(track[0][0] + track[0][1] @ lid_off, track[0][1])] * (f0 - 1) + [(pp + qq @ lid_off, qq) for pp, qq in track], frames)
            hide_until(lid, f0)
    dust()

def dust():
    """A puff of dust at the right edge as the shelf gives way."""
    bpy.ops.mesh.primitive_ico_sphere_add(subdivisions=4, radius=1, location=(5.2, .4, .9))
    o = bpy.context.active_object; o.name = 'dust'
    m = bpy.data.materials.new('dust'); m.use_nodes = True
    nt = m.node_tree; nt.nodes.clear()
    out = nt.nodes.new('ShaderNodeOutputMaterial')
    vol = nt.nodes.new('ShaderNodeVolumePrincipled')
    vol.inputs['Color'].default_value = (.75, .65, .5, 1)
    tc = nt.nodes.new('ShaderNodeTexCoord')
    nz = nt.nodes.new('ShaderNodeTexNoise'); nz.inputs['Scale'].default_value = 2.2; nz.inputs['Detail'].default_value = 6
    grad = nt.nodes.new('ShaderNodeTexGradient'); grad.gradient_type = 'SPHERICAL'
    mul = nt.nodes.new('ShaderNodeMath'); mul.operation = 'MULTIPLY'
    ramp = nt.nodes.new('ShaderNodeValToRGB')
    ramp.color_ramp.elements[0].position = .45; ramp.color_ramp.elements[1].position = .75
    dens = nt.nodes.new('ShaderNodeMath'); dens.operation = 'MULTIPLY'; dens.name = 'density'
    nt.links.new(tc.outputs['Object'], nz.inputs['Vector']); nt.links.new(tc.outputs['Object'], grad.inputs['Vector'])
    nt.links.new(nz.outputs['Fac'], ramp.inputs['Fac'])
    nt.links.new(ramp.outputs['Color'], mul.inputs[0]); nt.links.new(grad.outputs['Fac'], mul.inputs[1])
    nt.links.new(mul.outputs[0], dens.inputs[0])
    nt.links.new(dens.outputs[0], vol.inputs['Density'])
    nt.links.new(vol.outputs['Volume'], out.inputs['Volume'])
    o.data.materials.append(m)
    # it billows out and thins away over the first second
    for f, sc, d in ((1, .3, 0.0), (3, 1.1, 2.6), (10, 2.0, 1.6), (22, 2.8, .5), (36, 3.3, 0.0)):
        o.scale = (sc * 1.3, sc, sc * .8); o.keyframe_insert('scale', frame=f)
        o.location = (5.2 - sc * .9, .4 - sc * .3, .9 + sc * .15); o.keyframe_insert('location', frame=f)
        dens.inputs[1].default_value = d; dens.inputs[1].keyframe_insert('default_value', frame=f)
    s.cycles.volume_bounces = 0

# ================= papers =================
def sheet(name, w, h, m):
    bpy.ops.mesh.primitive_plane_add(size=1)
    o = bpy.context.active_object; o.name = name
    o.scale = (w, h, 1); bpy.ops.object.transform_apply(scale=True)
    bpy.ops.object.mode_set(mode='EDIT'); bpy.ops.mesh.subdivide(number_cuts=10); bpy.ops.object.mode_set(mode='OBJECT')
    assign(o, m)
    modifier(o, 'SOLIDIFY', thickness=.004)
    return o

def gust(p, v, t):
    """The wind: a swirling gust that blows left to right, with an updraft and eddies."""
    wind = Vector((14.0, .6 * math.sin(t * 3 + p.x), 1.0 + 2.0 * math.sin(p.x * .7 + t * 4)))
    eddy = Vector((math.sin(p.z * 2.1 + t * 5), math.cos(p.x * 1.7 + t * 3) * .8, math.cos(p.x * 1.3 + t * 6) * 2.2))
    return (wind - v) * 1.6 + eddy * 3.0

def papers():
    frames = list(range(1, 76))
    n = 50
    for i in range(n):
        slip = rnd.random() < .4
        w, h = (rnd.uniform(.28, .4), rnd.uniform(.14, .2)) if slip else (rnd.uniform(.42, .56), rnd.uniform(.58, .74))
        o = sheet(f'sheet{i}', w, h, SLIP if slip else PAPER)
        # it curls and flutters: a bend that keeps changing, and a ripple running across it
        bend = modifier(o, 'SIMPLE_DEFORM', deform_method='BEND', deform_axis='Y')
        ph, sp = rnd.uniform(0, 6.3), rnd.uniform(.35, .7)
        for f in range(1, 77, 3):
            bend.angle = math.radians(65 * math.sin(f * sp + ph)); o.keyframe_insert(f'modifiers["{bend.name}"].angle', frame=f)
        wave = modifier(o, 'WAVE', height=.03, width=.25, speed=rnd.uniform(.12, .25), use_normal=False)
        wave.time_offset = rnd.uniform(-20, 0)
        start = Vector((rnd.uniform(-8.5, -6.0), rnd.uniform(-4.0, 3.5), rnd.uniform(-2.6, 3.6)))
        f0 = 1 + int(rnd.random() * 24)
        vel = Vector((rnd.uniform(7, 12), rnd.uniform(-1, 1), rnd.uniform(-1, 2.5)))
        spin = Vector([rnd.uniform(-1, 1) for _ in range(3)]).normalized() * rnd.uniform(4, 11)
        fr = frames[f0 - 1:]
        tr = fly(start, vel, spin, fr, drag=.6, gravity=.35, spin_drag=.05, extra=gust)
        # paper tumbles: let the spin wobble as it catches the air
        bake(o, [tr[0]] * (f0 - 1) + tr, frames)
        hide_until(o, f0)
    for b in range(4):
        book(b)

def book(i):
    """An old book flapping its covers like wings, flying left to right in a bobbing arc."""
    W, H, T = rnd.uniform(.72, .85), rnd.uniform(.95, 1.1), rnd.uniform(.12, .17)
    root = empty(f'book{i}')
    lm = LEATHER[i % len(LEATHER)]
    spine = cube(f'spine{i}', (.02, T, H), lm, .004); spine.parent = root
    covers = []
    for side in (-1, 1):
        hinge = empty(f'hinge{i}{side}', parent=root)
        c = cube(f'cover{i}{side}', (W, .012, H), lm, .004)
        c.location = (W / 2, 0, 0); c.parent = hinge
        p = cube(f'pages{i}{side}', (W * .96, T * .42, H * .95), PAGES, .003)
        p.location = (W * .49, -side * T * .23, 0); p.parent = hinge
        hinge.location = (0, side * T / 2, 0)
        covers.append((hinge, side))
    frames = list(range(1, 76))
    rate, ph = rnd.uniform(.42, .6), rnd.uniform(0, 3)
    for f in frames:
        open_ = .5 + .5 * math.sin(f * rate + ph)               # 0 shut .. 1 wide
        for hinge, side in covers:
            hinge.rotation_euler = (0, 0, side * math.radians(12 + 62 * open_))
            hinge.keyframe_insert('rotation_euler', frame=f)
    for hinge, _ in covers: linear(hinge)
    # the flight: in from the left at different heights and depths, bobbing with each beat
    y0, z0 = [(-2.5, 2.4), (1.5, .2), (-1.0, -1.4), (3.0, 3.0)][i]
    f0 = 1 + [0, 6, 12, 18][i]
    sp = rnd.uniform(.32, .36)
    # spine pointing away from the camera (turned a little), covers beating up and down in a V like wings
    base = Matrix(((0, .819, .574), (0, -.574, .819), (1, 0, 0))).to_quaternion()
    root.rotation_mode = 'QUATERNION'
    for f in frames:
        t = max(0, f - f0)
        x = -8.5 + t * sp * (1 + .12 * math.sin(t * .1))
        z = z0 + .45 * math.sin(t * .08 + i) - .16 * math.sin(f * rate + ph)  # it lifts with each beat
        root.location = (x, y0 - t * .02, z)
        roll = Quaternion((0, 1, 0), math.radians(-10 + 9 * math.sin(t * .15 + i)))       # banking as it flies
        pitch = Quaternion((1, 0, 0), math.radians(-15 + 8 * math.sin(t * .11 + i)))
        root.rotation_quaternion = roll @ pitch @ base
        root.keyframe_insert('location', frame=f); root.keyframe_insert('rotation_quaternion', frame=f)
    linear(root)

if KIND == 'boxes':
    boxes()
    finish('mishap-boxes', (1, 60), (1600, 900), preview_frame=14)
else:
    papers()
    finish('mishap-papers', (1, 75), (1600, 900), preview_frame=35)
