"""The acceptance letter: an envelope that flies down out of the night sky, then opens, and the letter rises out of it.

    blender -b --factory-startup -P blender/envelope.py -- --save            (writes out/envelope.blend and out/envelope.json)
    blender -b --factory-startup -P blender/envelope.py -- --preview p.png --frame 45 [--pct 50 --samples 40]

1600x900, 30 fps, transparent background (the game's castle shows through).
  frames   1-72   the envelope falls out of the sky like a leaf, tumbling and swinging, and comes to hover
                  a little above the middle, its back (flap, wax seal and holly) towards you. The game holds
                  frame 72 (bobbing it gently) until the player breaks the seal.
  frames  73-140  the seal glows, the flap swings open, the folded letter slides out and rises toward you,
                  unfolding as the envelope falls away. Frame 140 is the sheet flat and square to the camera,
                  which the game cross-fades into its own letter (written on media/parchment.png).
"""
import os, sys, random
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from lib import *
from paper import parchment, envelope_paper, lining

random.seed(7)
bpy.context.preferences.edit.keyframe_new_handle_type = 'AUTO_CLAMPED'
s = reset()

# ---------- sizes ----------
W, H = 2.2, 1.45                  # the envelope
TIP = -.06                        # where the flap's point reaches (envelope coordinates: x right, y up, z towards the viewer)
LW, LH = 1.425, 1.9               # the letter, unfolded (3:4, like media/parchment.png)
HOVER = Vector((0, 0, .35))       # where it comes to rest (world)
HOVER_ROT = (0, -4, 3)            # resting tilt, degrees
FINAL = Vector((0, -1.3, 0))      # the letter's last place: square to the camera, ~70% of the frame's height


def bulge(x, y):
    """How far the envelope puffs out (there is a letter inside)."""
    a = max(0.0, 1 - (abs(x) / (W / 2)) ** 4); b = max(0.0, 1 - (abs(y) / (H / 2)) ** 4)
    return a * b


def back_z(x, y):
    return .008 + .022 * bulge(x, y)


def front_z(x, y):
    return -.008 - .014 * bulge(x, y)


# ---------- the envelope's body: a puffed slab ----------
def slab(name, nx=44, ny=30):
    verts, faces = [], []
    def vid(side, i, j): return side * (nx + 1) * (ny + 1) + j * (nx + 1) + i
    for side in (0, 1):
        for j in range(ny + 1):
            for i in range(nx + 1):
                x = -W / 2 + W * i / nx; y = -H / 2 + H * j / ny
                verts.append((x, y, back_z(x, y) if side == 0 else front_z(x, y)))
    for j in range(ny):
        for i in range(nx):
            faces.append((vid(0, i, j), vid(0, i + 1, j), vid(0, i + 1, j + 1), vid(0, i, j + 1)))
            faces.append((vid(1, i, j + 1), vid(1, i + 1, j + 1), vid(1, i + 1, j), vid(1, i, j)))
    ring = [(i, 0) for i in range(nx)] + [(nx, j) for j in range(ny)] + [(i, ny) for i in range(nx, 0, -1)] + [(0, j) for j in range(ny, 0, -1)]
    for k in range(len(ring)):
        (i0, j0), (i1, j1) = ring[k], ring[(k + 1) % len(ring)]
        faces.append((vid(0, i1, j1), vid(0, i0, j0), vid(1, i0, j0), vid(1, i1, j1)))
    o = mesh_from(name, verts, faces)
    modifier(o, 'BEVEL', width=.004, segments=3, limit_method='ANGLE', angle_limit=math.radians(50))
    return smooth(o, 50)


def fan(name, outline, z_of, rings=10, thick=.0038, mats=None):
    """A thin, convex sheet with the given outline, built in rings so it can follow the envelope's puff."""
    if sum(outline[i - 1][0] * outline[i][1] - outline[i][0] * outline[i - 1][1] for i in range(len(outline))) < 0:
        outline = outline[::-1]                            # counter-clockwise, so the face looks towards the viewer (+z)
    cx = sum(p[0] for p in outline) / len(outline); cy = sum(p[1] for p in outline) / len(outline)
    verts = [(cx, cy, z_of(cx, cy))]; faces = []
    n = len(outline)
    for r in range(1, rings + 1):
        f = r / rings
        for (px, py) in outline:
            x = cx + (px - cx) * f; y = cy + (py - cy) * f
            verts.append((x, y, z_of(x, y)))
    for i in range(n):
        faces.append((0, 1 + i, 1 + (i + 1) % n))
    for r in range(1, rings):
        a = 1 + (r - 1) * n; b = 1 + r * n
        for i in range(n):
            faces.append((a + i, b + i, b + (i + 1) % n, a + (i + 1) % n))
    o = mesh_from(name, verts, faces)
    md = modifier(o, 'SOLIDIFY', thickness=thick, offset=-1)
    if mats:
        for m in mats: o.data.materials.append(m)
        md.material_offset = 1; md.material_offset_rim = 0
    modifier(o, 'BEVEL', width=.0012, segments=2, limit_method='ANGLE', angle_limit=math.radians(45))
    return smooth(o, 50)


def flap_outline(n_arc=14, r=.16):
    """The top flap: the whole top edge, two straight sides down to a rounded point."""
    A = Vector((W / 2, H / 2)); T = Vector((0, TIP)); B = Vector((-W / 2, H / 2))
    half = math.atan2(A.x - T.x, A.y - T.y)                # angle of a side from straight up
    C = Vector((0, TIP + r / math.sin(half)))              # centre of the rounding
    d = (A - T).normalized()
    tR = T + d * ((C - T).dot(d)); tL = Vector((-tR.x, tR.y))
    a0 = math.atan2(tR.y - C.y, tR.x - C.x); a1 = math.atan2(tL.y - C.y, tL.x - C.x)
    if a1 > a0: a1 -= 2 * math.pi
    pts = [B.to_tuple(), A.to_tuple()]
    for k in range(1, 6): pts.append((A + (tR - A) * (k / 6)).to_tuple())
    for k in range(n_arc + 1):
        a = a0 + (a1 - a0) * k / n_arc
        pts.append((C.x + r * math.cos(a), C.y + r * math.sin(a)))
    for k in range(1, 6): pts.append((tL + (B - tL) * (k / 6)).to_tuple())
    return pts


def inset(pts, d):
    """The same convex outline moved inward by d (for the gold border)."""
    if sum(pts[i - 1][0] * pts[i][1] - pts[i][0] * pts[i - 1][1] for i in range(len(pts))) < 0:
        pts = pts[::-1]
    n = len(pts); out = []
    for i in range(n):
        p0, p1, p2 = Vector(pts[i - 1]), Vector(pts[i]), Vector(pts[(i + 1) % n])
        e1 = (p1 - p0).normalized(); e2 = (p2 - p1).normalized()
        n1 = Vector((-e1.y, e1.x)); n2 = Vector((-e2.y, e2.x))      # inward, for a counter-clockwise outline
        out.append((p1 + (n1 + n2) * (d / (1 + n1.dot(n2)))).to_tuple())
    return out


def thread(name, pts, z_of, radius=.0045, closed=True, parent=None, material=None):
    """A raised gold-foil line along a path on the envelope."""
    cu = bpy.data.curves.new(name, 'CURVE'); cu.dimensions = '3D'
    cu.bevel_depth = radius; cu.bevel_resolution = 2
    sp = cu.splines.new('POLY')
    dense = []
    for i in range(len(pts) - (0 if closed else 1)):
        a = Vector(pts[i]); b = Vector(pts[(i + 1) % len(pts)])
        steps = max(1, int((b - a).length / .04))
        for k in range(steps): dense.append(a + (b - a) * (k / steps))
    if not closed: dense.append(Vector(pts[-1]))
    sp.points.add(len(dense) - 1)
    for p, v in zip(sp.points, dense): p.co = (v.x, v.y, z_of(v.x, v.y), 1)
    sp.use_cyclic_u = closed
    o = link(bpy.data.objects.new(name, cu), parent)
    if material: o.data.materials.append(material)
    return o


# ---------- materials ----------
paper = envelope_paper()
inside = lining()
foil = gold('Foil', .3)
wax = mat('Wax', (.30, .008, .016), .3, coat=.35, subsurface=.12)
wax.node_tree.nodes['Principled BSDF'].inputs['Coat Roughness'].default_value = .2
wax.node_tree.nodes['Principled BSDF'].inputs['Subsurface Radius'].default_value = (.03, .004, .004)
noise_bump(wax, 22, .12, 6, .002)
sigil = wax.copy(); sigil.name = 'WaxSigil'           # the E and the stars, which glow gold when the seal wakes
sigil.node_tree.nodes['Principled BSDF'].inputs['Emission Color'].default_value = (1.0, .5, .1, 1)
leaf = mat('Holly', (.006, .06, .016), .28, coat=.9)
leaf.node_tree.nodes['Principled BSDF'].inputs['Coat Roughness'].default_value = .08
def _leaf_vein(m):
    n, l = m.node_tree.nodes, m.node_tree.links
    tc = n.new('ShaderNodeTexCoord'); sep = n.new('ShaderNodeSeparateXYZ'); l.new(tc.outputs['Object'], sep.inputs[0])
    ax = n.new('ShaderNodeMath'); ax.operation = 'ABSOLUTE'; l.new(sep.outputs['X'], ax.inputs[0])
    rib = n.new('ShaderNodeMapRange'); rib.inputs['From Min'].default_value = .006; rib.inputs['From Max'].default_value = .0015
    l.new(ax.outputs[0], rib.inputs['Value'])
    mx = n.new('ShaderNodeMix'); mx.data_type = 'RGBA'
    l.new(rib.outputs['Result'], mx.inputs[0]); mx.inputs[6].default_value = (.006, .06, .016, 1); mx.inputs[7].default_value = (.09, .2, .04, 1)
    l.new(mx.outputs[2], n['Principled BSDF'].inputs['Base Color'])
_leaf_vein(leaf)
noise_bump(leaf, 60, .05, 4, .001)
berry = mat('Berry', (.42, .004, .01), .12, coat=1.0, subsurface=.15)
ink = mat('Ink', (.03, .05, .09), .45)
letter_paper = parchment('LetterParchment', aspect=LW / LH)

# ---------- assembly ----------
fly = empty('Flyer')                                  # animated: the whole envelope's flight and fall
env = empty('Envelope', parent=fly); env.rotation_euler = (math.radians(90), 0, 0)   # envelope coords -> world (z towards camera)

body = slab('Body'); body.parent = env; assign(body, paper)

# the folded-in flaps on the back: two side flaps under a bottom flap
L = .0045
side_l = fan('SideFlapL', [(-W / 2 + .004, H / 2 - .004), (-W / 2 + .004, -H / 2 + .004), (-.22, -.02)], lambda x, y: back_z(x, y) + L)
side_r = fan('SideFlapR', [(W / 2 - .004, -H / 2 + .004), (W / 2 - .004, H / 2 - .004), (.22, -.02)], lambda x, y: back_z(x, y) + L)
bottom_pts = [(-W / 2 + .004, -H / 2 + .004), (W / 2 - .004, -H / 2 + .004), (W / 2 - .03, -H / 2 + .1)] + \
             [(x, -.13 - .16 * (abs(x) / (W / 2)) ** 1.6 * 2.2 + .0) for x in [.85, .6, .35, .12, 0, -.12, -.35, -.6, -.85]] + [(-W / 2 + .03, -H / 2 + .1)]
bottom = fan('BottomFlap', bottom_pts, lambda x, y: back_z(x, y) + 2 * L)
for o in (side_l, side_r, bottom): o.parent = env; assign(o, paper)

# the top flap, hinged along the top edge; its outside is paper, its inside the printed lining
outline = flap_outline()
hinge = empty('Hinge', (0, H / 2, back_z(0, H / 2) + 3 * L), env)
fz = lambda x, y: back_z(x, y) + 3 * L + .002 * (1 - (y - TIP) / (H / 2 - TIP)) - hinge.location.z
flap = fan('Flap', [(x, y - H / 2) for x, y in outline], lambda x, y: fz(x, y + H / 2) + .0, rings=12, thick=.0038, mats=[paper, inside])
flap.parent = hinge
thread('FlapFoil', [(x, y - H / 2) for x, y in inset(outline, .055)], lambda x, y: fz(x, y + H / 2) + .0015, parent=hinge, material=foil)
thread('BottomFoil', [(x, y) for x, y in bottom_pts[3:-1]], lambda x, y: back_z(x, y) + 2 * L + .0012, closed=False, parent=env, material=foil)
# the front: a gold border and an address in dark ink
fr = [(-W / 2 + .07, -H / 2 + .07), (W / 2 - .07, -H / 2 + .07), (W / 2 - .07, H / 2 - .07), (-W / 2 + .07, H / 2 - .07)]
thread('FrontFoil', fr, lambda x, y: front_z(x, y) - .0012, parent=env, material=foil)
thread('FrontFoil2', inset(fr, .025), lambda x, y: front_z(x, y) - .0010, radius=.0018, parent=env, material=foil)
for i, (txt, sz, yy, font) in enumerate([('To the New Student', .13, .12, 'serif'), ('The Chair by the Glowing Window', .075, -.06, 'serif'),
                                          ('Emberwyck Academy', .06, -H / 2 + .2, 'caps')]):
    t = text_mesh(f'Address{i}', txt, font=font, size=sz, depth=.0004, bevel=0)
    t.parent = env; t.location = (0, yy, front_z(0, yy) - .0006); t.rotation_euler = (0, math.radians(180), 0)
    t.location.x = 0
    assign(t, ink if i < 2 else foil)


# ---------- the wax seal: poured edge, a groove, a rim and a raised E ----------
def seal_mesh(name, R=.2, rings=26, segs=96):
    harm = [(random.uniform(.02, .05), k, random.uniform(0, 6.28)) for k in (3, 5, 7, 11)]
    def edge(a): return R * (1 + sum(amp * math.sin(k * a + ph) for amp, k, ph in harm))
    def h(rho):
        z = .028 if rho < .6 else 0
        if rho >= .6: z = .028 * max(0.0, math.cos(min(1.0, (rho - .6) / .4) * math.pi / 2)) ** .7
        z -= .007 * math.exp(-((rho - .66) / .025) ** 2)     # the groove
        z += .005 * math.exp(-((rho - .74) / .03) ** 2)      # the rim inside the poured edge
        return z + .0015
    verts = [(0, 0, h(0))]; faces = []
    for r in range(1, rings + 1):
        rho = r / rings
        for j in range(segs):
            a = 2 * math.pi * j / segs; e = edge(a)
            wob = .0012 * math.sin(a * 23 + r) * rho
            verts.append((math.cos(a) * e * rho, math.sin(a) * e * rho, h(rho) + wob))
    for j in range(segs): faces.append((0, 1 + j, 1 + (j + 1) % segs))
    for r in range(1, rings):
        a = 1 + (r - 1) * segs; b = 1 + r * segs
        for j in range(segs): faces.append((a + j, b + j, b + (j + 1) % segs, a + (j + 1) % segs))
    base = len(verts)
    last = 1 + (rings - 1) * segs
    verts += [(verts[last + j][0], verts[last + j][1], 0) for j in range(segs)]
    for j in range(segs): faces.append((last + j, base + j, base + (j + 1) % segs, last + (j + 1) % segs))
    faces.append(tuple(base + j for j in range(segs - 1, -1, -1)))
    o = mesh_from(name, verts, faces)
    return smooth(o, 70)


SEAL_AT = (0, TIP + .09)
seal = seal_mesh('Seal'); seal.parent = hinge
seal.location = (SEAL_AT[0], SEAL_AT[1] - H / 2, fz(*SEAL_AT) + .0005)
seal.rotation_euler = (0, 0, math.radians(8))
assign(seal, wax)
E = text_mesh('SealE', 'E', font='didot', size=.18, depth=.008, bevel=.0018)
E.parent = seal; E.location = (0, -.004, .03); assign(E, sigil)
for k in range(8):                                     # a ring of small stars pressed into the seal
    a = k * math.pi / 4 + math.pi / 8
    pts = [(math.cos(q * math.pi / 4) * (.016 if q % 2 == 0 else .005), math.sin(q * math.pi / 4) * (.016 if q % 2 == 0 else .005)) for q in range(8)]
    st = mesh_from(f'SealStar{k}', [(x, y, 0) for x, y in pts] + [(x, y, .003) for x, y in pts] + [(0, 0, .004)],
                   [tuple(range(7, -1, -1))] + [(q, (q + 1) % 8, 8 + (q + 1) % 8, 8 + q) for q in range(8)] + [(8 + q, 8 + (q + 1) % 8, 16) for q in range(8)])
    st.parent = seal; st.location = (math.cos(a) * .102, math.sin(a) * .102, .0255); assign(st, sigil)


# ---------- the holly sprig ----------
def holly_leaf(name, length=.32, width=.1, spikes=5):
    stations = spikes * 2 + 1
    verts, faces = [], []
    for i in range(stations + 1):
        t = i / stations
        y = t * length
        w = width * math.sin(math.pi * min(1, t * 1.05)) ** .75 * (1 if t < .97 else .2)
        spike = (i % 2 == 1) and 0 < i < stations
        ww = w * (1.28 if spike else .86)
        yy = y + (.012 if spike else 0)
        curl = .02 * math.sin(math.pi * t)
        verts += [(-ww, yy, .018 + curl), (0, y, curl - .006), (ww, yy, .018 + curl)]
    for i in range(stations):
        a = i * 3; b = a + 3
        faces += [(a, a + 1, b + 1, b), (a + 1, a + 2, b + 2, b + 1)]
    o = mesh_from(name, verts, faces)
    modifier(o, 'SOLIDIFY', thickness=.004, offset=-1)
    return smooth(o, 35)


sprig = empty('Holly', parent=seal)
for i, (ang, rot) in enumerate([(128, -6), (163, 10)]):
    lf = holly_leaf(f'Leaf{i}'); lf.parent = sprig; assign(lf, leaf)
    a = math.radians(ang)
    lf.location = (math.cos(a) * .1, math.sin(a) * .1, .004)
    lf.rotation_euler = (math.radians(rot), 0, a - math.pi / 2)
for i, (ang, d) in enumerate([(140, .19), (152, .215), (128, .215)]):
    a = math.radians(ang)
    bpy.ops.mesh.primitive_uv_sphere_add(radius=.036, segments=24, ring_count=14, location=(0, 0, 0))
    b = bpy.context.object; b.name = f'Berry{i}'; b.parent = sprig
    b.location = (math.cos(a) * d, math.sin(a) * d, .026); smooth(b); assign(b, berry)

# a warm light that wakes when the seal glows
glow = bpy.data.lights.new('SealGlow', 'POINT'); glow.color = (1.0, .6, .25); glow.shadow_soft_size = .08; glow.energy = 0
glow_o = link(bpy.data.objects.new('SealGlow', glow), seal); glow_o.location = (0, 0, .45)


# ---------- the letter, folded in three, which rises out ----------
def panel(name, y0, y1, parent):
    """One third of the letter, built relative to its hinge, with UVs into the whole sheet."""
    me = bpy.data.meshes.new(name)
    nx, ny = 12, 6
    verts, faces, uvs = [], [], []
    for j in range(ny + 1):
        for i in range(nx + 1):
            x = -LW / 2 + LW * i / nx; y = y0 + (y1 - y0) * j / ny
            verts.append((x, y, 0))
    for j in range(ny):
        for i in range(nx):
            faces.append((j * (nx + 1) + i, j * (nx + 1) + i + 1, (j + 1) * (nx + 1) + i + 1, (j + 1) * (nx + 1) + i))
    me.from_pydata(verts, [], faces); me.update()
    uv = me.uv_layers.new(name='UVMap')
    for poly in me.polygons:
        for li in poly.loop_indices:
            v = verts[me.loops[li].vertex_index]
            uv.data[li].uv = ((v[0] + LW / 2) / LW, (v[1] + hinge_y[name] + LH / 2) / LH)
    o = link(bpy.data.objects.new(name, me), parent)
    modifier(o, 'SOLIDIFY', thickness=.0015, offset=0)
    assign(o, letter_paper)
    return o


rig = empty('LetterRig', HOVER)                        # rests where the envelope rests, then carries the letter forward
rig.rotation_euler = [math.radians(a) for a in HOVER_ROT]
letter = empty('Letter', parent=rig); letter.rotation_euler = (math.radians(90), 0, 0)
hinge_y = {'LetterMid': 0, 'LetterTop': LH / 6, 'LetterBottom': -LH / 6}
mid = panel('LetterMid', -LH / 6, LH / 6, letter)
top_h = empty('TopFold', (0, LH / 6, 0), letter)
bot_h = empty('BottomFold', (0, -LH / 6, 0), letter)
top = panel('LetterTop', 0, LH / 3, top_h)
bot = panel('LetterBottom', -LH / 3, 0, bot_h)


# ---------- lights and camera ----------
cam = camera((0, -8, 0), (0, 0, 0), 50)
studio(center=(0, 0, .3), scale=2.2, key=float(args().get('key', .8)), rim=float(args().get('rim', 1.5)), fill=float(args().get('fill', .1)))
front = area_light('Front', (0, -6.5, .6), (0, 0, .1), 0, (1.0, .93, .84), size=3.0)   # keeps the letter's face evenly lit at the end
for f, e in [(108, 0), (136, float(args().get('front', 140)))]:
    front.data.energy = e; front.data.keyframe_insert('energy', frame=f)


# ---------- animation ----------
# the fall: in from the upper right, swinging left and back like a leaf, tumbling once, slowing to a hover
path = [
    (1, (4.4, 3.2, 3.6), (30, 30, 150)),
    (12, (2.4, 2.0, 1.75), (-22, -26, 196)),        # spun round: its front (the address) flashes past
    (24, (.4, 1.5, 1.55), (26, 32, 284)),
    (36, (-1.25, .85, .95), (-16, -20, 338)),
    (48, (.55, .35, .58), (8, 12, 357)),
    (60, (.1, .08, .40), (-3, -7, 362)),
    (72, tuple(HOVER), (HOVER_ROT[0], HOVER_ROT[1], 360 + HOVER_ROT[2])),
]
for f, loc, rot in path: key(fly, f, loc=loc, rot=rot)
key(fly, 106, loc=tuple(HOVER), rot=(HOVER_ROT[0], HOVER_ROT[1], 360 + HOVER_ROT[2]))
key(fly, 130, loc=(.35, -.4, -3.4), rot=(-42, -16, 374))      # falls away once the letter is out

# the seal wakes: it glows and lights the paper around it
pw = sigil.node_tree.nodes['Principled BSDF'].inputs['Emission Strength']
for f, v, e in [(72, 0, 0), (80, 2.5, 8), (86, 5, 18), (96, 1.8, 6), (104, 0, 0)]:
    pw.default_value = v; pw.keyframe_insert('default_value', frame=f)
    glow.energy = e; glow.keyframe_insert('energy', frame=f)

# the flap swings open on its hinge (up and over the top edge)
key(hinge, 84, rot=(0, 0, 0)); key(hinge, 100, rot=(-168, 0, 0))

# the letter: hidden inside until the flap is open, then slides up out of the envelope
LZ = -.005
for o in (mid, top, bot):
    o.hide_render = True; o.keyframe_insert('hide_render', frame=1)
    o.hide_render = False; o.keyframe_insert('hide_render', frame=95)
# (the letter's place is given in the rig's axes: envelope (x, y, z) is rig (x, -z, y))
key(letter, 95, loc=(0, -LZ, 0)); key(letter, 111, loc=(0, -LZ, .74)); key(letter, 138, loc=(0, 0, 0))
# folded: the bottom third up over the middle, the top third down over both; they open out as it rises
key(bot_h, 95, rot=(-179.5, 0, 0)); key(bot_h, 112, rot=(-179.5, 0, 0)); key(bot_h, 134, rot=(0, 0, 0))
key(top_h, 95, loc=(0, LH / 6, .0075), rot=(179.6, 0, 0)); key(top_h, 108, loc=(0, LH / 6, .0075), rot=(179.6, 0, 0))
key(top_h, 128, loc=(0, LH / 6, 0), rot=(0, 0, 0))
# the rig carries the letter forward to the middle of the screen, square to the camera
key(rig, 106, loc=tuple(HOVER), rot=HOVER_ROT)
key(rig, 138, loc=tuple(FINAL), rot=(0, 0, 0))
key(rig, 140, loc=tuple(FINAL), rot=(0, 0, 0))


# ---------- where things are on screen, for the game ----------
def write_json():
    sp = screen_path(fly, range(1, 73))
    from bpy_extras.object_utils import world_to_camera_view
    s.frame_set(140)
    corners = []
    for x, y in [(-LW / 2, LH / 2), (LW / 2, LH / 2), (LW / 2, -LH / 2), (-LW / 2, -LH / 2)]:
        w = letter.matrix_world @ Vector((x, y, 0))
        p = world_to_camera_view(s, s.camera, w)
        corners.append([round(p.x, 4), round(1 - p.y, 4)])
    out = {'fps': FPS, 'size': [1600, 900], 'fly': [1, 72], 'open': [73, 140], 'path': sp, 'sheet': corners}
    os.makedirs(os.path.join(HERE, 'out'), exist_ok=True)
    with open(os.path.join(HERE, 'out', 'envelope.json'), 'w') as f: json.dump(out, f)
    print('JSON', corners)


s.frame_start, s.frame_end = 1, 140
s.render.resolution_x, s.render.resolution_y = 1600, 900
if args().get('save'): write_json()
if args().get('border'):                               # preview a region only: --border x0,y0,x1,y1 (0..1, from bottom left)
    b = [float(v) for v in args()['border'].split(',')]
    s.render.use_border = True; s.render.use_crop_to_border = True
    s.render.border_min_x, s.render.border_min_y, s.render.border_max_x, s.render.border_max_y = b
finish('envelope', (1, 140), (1600, 900), preview_frame=72)
