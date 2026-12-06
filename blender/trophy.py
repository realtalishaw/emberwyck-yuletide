"""Emberwyck's trophy room at night: the glass-fronted case of house cups, and the honours board beside it.

A still that the game lays its live pieces over (the house points on the four blank plaques, the scores when the
player clicks the honours board). Built from nothing in code, with the Great Hall's materials and kits
(blender/hall.py, imported for its parts), in the manner of blender/dungeon.py.

    trophy   2560 x 1440 still, opaque. The case fills the left two-thirds; the honours board hangs on the
             panelled wall to the right, a wall lantern beside it. The top ~70 px are kept quiet for the title bar.

    blender -b --factory-startup -P blender/trophy.py -- --piece trophy --save      (out/trophy.blend, media/trophy.json)
    blender -b --factory-startup -P blender/trophy.py -- --preview /tmp/t.png --pct 50 --samples 32
    (in the cloud: uvx --python 3.12 modal run blender/cloud.py::build --script trophy.py --args "--piece trophy --save"
                   uvx --python 3.12 modal run blender/cloud.py::render --piece trophy --frames 1 --samples 32 --pct 50)
    for trying looks: --exposure E, --glare S

What is in it (an original design; no film's trophy room is copied, no real crest, name or logo):
  - a tall walnut museum case with a moulded cornice, a panelled cupboard below, two sliding glass fronts, a dark
    green velvet back, warm strip lights hidden under each shelf and down the front stiles, a little spot over each cup
  - middle shelf: the four house cups, left to right in the game's HOUSE_IDS order (js/school.js):
        Emberhart   a two-handled loving cup, gold       red enamel band
        Quillmoor   a tall goblet, silver                blue enamel band
        Hearthwell  a lidded urn cup, silver             gold-yellow enamel band
        Duskthorn   a wide bowl cup, gold                violet enamel band
    each on a black lacquered plinth with a little enamel shield (no device, just the colour), and under each, on
    the sloping label rail, a small blank brass plaque (the game writes the points over it)
  - top shelf: the House Cup (gold, lidded, tall handles, four enamel stones in the house colours) on a two-step
    plinth with its own blank plaque; a small silver cup, a medal on a stand, a crystal bowl, a silver salver and a
    small gold lidded cup
  - bottom shelf, dim: an old leather ball, books, a scroll, a box, a pewter tankard
  - the honours board: dark oak, a carved arched top with a gilt finial, its lines all thin gold bars (no letters)
  - a pine garland with little lights along the cornice, a wall lantern with a candle, a flagstone floor

--save writes where things are on screen to media/trophy.json (0..1 of the width and height, from the top left):
    cups.<house>.plaque   the middle of each blank plaque         cups.<house>.top   the top of each cup
    cup                   the middle of the House Cup's plaque    board              the honours board's box
"""
import os, sys, math, random, json
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import hall as H
from hall import Kit, MAT, N, L, M, P, mixc, map_r, ramp, bare, emit, wood, metal, block, prism, lathe_geo, ball, \
    TRS, point_light, rect_light, obj_coords, bump_from, lin, fix_normals
from lib import *
import bpy
from mathutils import Vector, Matrix, Euler

A = H.A
R = random.Random(1731)
S = bpy.context.scene
S.render.film_transparent = False
S.render.use_motion_blur = False
c = S.cycles
c.samples = int(A.get('scene_samples', 256))
c.adaptive_threshold = .015
c.max_bounces = 8; c.diffuse_bounces = 3; c.glossy_bounces = 4; c.transmission_bounces = 8; c.transparent_max_bounces = 12
c.sample_clamp_indirect = 6.0
S.view_settings.exposure = float(A.get('exposure', 0.0))

# ---------- the plan (metres, z up; the wall's face is y = 0, the camera stands at -y looking +y) ----------
HOUSE_IDS = ['emberhart', 'quillmoor', 'hearthwell', 'duskthorn']        # js/school.js, left to right
HOUSE_COL = {'emberhart': '#e2553f', 'quillmoor': '#5b93f0', 'hearthwell': '#e8b93e', 'duskthorn': '#a56be0'}
X0, X1 = -1.95, .95          # the case's outer sides
XI0, XI1 = X0 + .08, X1 - .08   # inside
XC = (X0 + X1) / 2
YF = -.5                     # the case's front face
YB = -.02                    # its back (against the wall)
YRAIL = -.455                # the front of the label rails
YG = (-.485, -.474)          # the two sliding glass fronts
BASE_TOP = .12               # the plinth the case stands on
WAIST = .54                  # the top of the cupboard; the glass starts above it
FLOOR_IN = .62               # the case's inside floor (the bottom shelf)
MID = 1.0                    # the middle shelf's top: the house cups
TOPS = 1.585                 # the top shelf's top: the House Cup
CEIL_IN = 2.25               # the case's inside ceiling
FRIEZE = (2.18, 2.36)
CROWN_TOP = 2.5
CUP_Y = -.24                 # where the cups stand, front to back
CUPS_X = [XI0 + (XI1 - XI0) * (i + .5) / 4 for i in range(4)]
BOARD = dict(x0=1.3, x1=2.14, z0=.82, z1=2.12, top=2.34)
LANTERN = Vector((2.5, -.24, 1.42))
CAM = dict(loc=(.22, -5.3, 1.32), target=(.22, 0, 1.32), lens=35.0)

# ---------- materials ----------
def walnut(name, axis='X', base=(.075, .04, .022)):
    return wood(name, base, axis, .32, .45, 2.6)

def velvet():
    m = mat('Case velvet', (.005, .014, .009), .9, sheen=.6, sheen_roughness=.45)
    nz = N(m, 'ShaderNodeTexNoise', Scale=60.0, Detail=6.0); L(m, obj_coords(m), nz.inputs['Vector'])
    bump_from(m, nz.outputs['Fac'], .15, .002)
    return m

def case_glass():
    """Thin clear glass: mostly see-through, a faint reflection that grows at a slant (no refraction, so the cups
    behind it stay crisp)."""
    m, out = bare('Case glass')
    tr = N(m, 'ShaderNodeBsdfTransparent'); tr.inputs['Color'].default_value = (.95, .95, .93, 1)
    gl = N(m, 'ShaderNodeBsdfGlossy'); gl.inputs['Roughness'].default_value = .02
    fr = N(m, 'ShaderNodeFresnel'); fr.inputs['IOR'].default_value = 1.52
    mx = N(m, 'ShaderNodeMixShader'); L(m, M(m, 'MULTIPLY', fr.outputs[0], float(A.get('glassref', 1.4))), mx.inputs['Fac'])
    L(m, tr.outputs[0], mx.inputs[1]); L(m, gl.outputs[0], mx.inputs[2])
    L(m, mx.outputs[0], out.inputs[0])
    return m

def crystal():
    return mat('Crystal', (1, 1, 1), .0, transmission=1.0, ior=1.55)

def strip(name='LED strip', strength=3.0):
    return emit(name, (1.0, .66, .36), strength)

def enamel(hexcol, name):
    return mat(name, lin(hexcol), .12, coat=1.0, coat_roughness=.03)

def flags():
    """Old grey-brown flagstones, dark and worn, a little sheen."""
    m = mat('Trophy room flags', (.05, .044, .038), .4)
    b = N(m, 'ShaderNodeTexBrick'); b.offset = .37
    b.inputs['Color1'].default_value = (.055, .047, .04, 1); b.inputs['Color2'].default_value = (.04, .035, .03, 1)
    b.inputs['Mortar'].default_value = (.012, .01, .009, 1)
    b.inputs['Scale'].default_value = .62; b.inputs['Mortar Size'].default_value = .01
    b.inputs['Brick Width'].default_value = .75; b.inputs['Row Height'].default_value = .5
    tc = N(m, 'ShaderNodeTexCoord'); L(m, tc.outputs['Object'], b.inputs['Vector'])
    nz = N(m, 'ShaderNodeTexNoise', Scale=2.0, Detail=10.0); L(m, tc.outputs['Object'], nz.inputs['Vector'])
    L(m, mixc(m, map_r(m, nz.outputs['Fac'], .35, .7, 0, .6), b.outputs['Color'], (.025, .021, .018)), P(m).inputs['Base Color'])
    L(m, map_r(m, nz.outputs['Fac'], .3, .7, .25, .5), P(m).inputs['Roughness'])
    bump_from(m, M(m, 'ADD', b.outputs['Fac'], M(m, 'MULTIPLY', nz.outputs['Fac'], .2)), .3, .01)
    return m

def gilt_leaf():
    """The honours board's gold leaf: soft, so it catches the lantern instead of mirroring the dark room."""
    m = metal('Gold leaf', (1.0, .72, .32), .32, .08)
    P(m).inputs['Metallic'].default_value = .72
    return m

ROOM = dict(
    case=walnut('Case walnut'), casev=walnut('Case walnut (upright)', 'Z'),
    cased=walnut('Case walnut (dark)', 'X', (.04, .022, .012)),
    shelf=walnut('Shelf walnut', 'X', (.09, .05, .028)),
    wall=wood('Wall panelling', (.032, .019, .011), 'Z', .45, .25, 2.4),
    wallx=wood('Wall rails', (.032, .019, .011), 'X', .45, .25, 2.4),
    wallp=wood('Wall panels', (.042, .025, .014), 'Z', .42, .3, 2.0),
    velvet=velvet(), glass=case_glass(), crystal=crystal(),
    led=strip(), led_soft=strip('LED diffuser', 6.0),
    ebony=mat('Black lacquer', (.008, .007, .007), .22, coat=.8, coat_roughness=.05),
    silver=metal('Silver', (.94, .94, .96), .09, .04),
    salver=mat('Brushed silver', (.9, .9, .92), .2, 1.0),
    gold=metal('Cup gold', (1.0, .74, .36), .13, .05),
    plaque=metal('Plaque brass', (.92, .7, .38), .3, .05),
    plaque_edge=metal('Plaque brass edge', (.95, .74, .42), .16, .04),
    board=mat('Honours board', (.018, .011, .007), .35, coat=.6, coat_roughness=.12),
    leaf=gilt_leaf(),
    leather=mat('Old leather', (.14, .06, .025), .6, sheen=.3),
    seam=mat('Seam', (.3, .25, .18), .8),
    scroll=mat('Scroll', (.55, .45, .3), .75, sheen=.2),
    ribbon=mat('Medal ribbon', (.22, .02, .03), .45, sheen=.6),
    ribbon2=mat('Medal ribbon stripe', (.7, .55, .25), .45, sheen=.6),
    books=[mat(f'Binding {i}', col, .6, sheen=.3) for i, col in enumerate([(.16, .03, .02), (.03, .06, .04), (.08, .05, .02)])],
    pages=mat('Pages', (.3, .24, .15), .8),
    floor=flags(),
)
P(ROOM['plaque']).inputs['Metallic'].default_value = .78      # brushed: some of it reads as lit colour, not mirror
ENAMEL = {h: enamel(HOUSE_COL[h], f'Enamel {h}') for h in HOUSE_IDS}

# ---------- small geometry helpers ----------
def bez(p0, p1, p2, p3, n=24):
    out = []
    for i in range(n + 1):
        t = i / n; u = 1 - t
        out.append(tuple(u * u * u * a + 3 * u * u * t * b + 3 * u * t * t * c_ + t * t * t * d for a, b, c_, d in zip(p0, p1, p2, p3)))
    return out

def tube(k, pts2, r, m, mtx=Matrix.Identity(4), n=10):
    """A round bar along a curve drawn in the xz plane (pts are (x, z)): handles, arms."""
    pts = [Vector((x, 0, z)) for x, z in pts2]
    v, f = [], []
    yax = Vector((0, 1, 0))
    for i, p in enumerate(pts):
        t = (pts[min(i + 1, len(pts) - 1)] - pts[max(i - 1, 0)]).normalized()
        nv = t.cross(yax).normalized()
        for j in range(n):
            a = 2 * math.pi * j / n
            v.append(tuple(p + r * (math.cos(a) * nv + math.sin(a) * yax)))
    for i in range(len(pts) - 1):
        for j in range(n):
            a, b = i * n + j, i * n + (j + 1) % n
            f.append((a, b, b + n, a + n))
    k.add(v, f, m, mtx, True)

def r_at(profile, z):
    """The outside radius of a lathe profile at height z (searching from the top of the outside surface down)."""
    top = max(range(len(profile)), key=lambda i: profile[i][1])
    outer = profile[:top + 1]
    for i in range(len(outer) - 1, 0, -1):
        (r0, z0), (r1, z1) = outer[i - 1], outer[i]
        if min(z0, z1) <= z <= max(z0, z1) and z1 != z0:
            return r0 + (r1 - r0) * (z - z0) / (z1 - z0)
    return outer[-1][0]

def band(k, profile, z0, z1, m, mtx, out=.0025, n=56):
    """An enamel band that hugs the cup's outside between two heights."""
    zs = [z0 + (z1 - z0) * i / 6 for i in range(7)]
    prof = [(r_at(profile, z0) - .001, z0)] + [(r_at(profile, z) + out, z) for z in zs] + [(r_at(profile, z1) - .001, z1)]
    k.lathe(prof, m, n=n, mtx=mtx)

def shield_pts(w, h):
    return [(-w, h), (w, h), (w, h * .45), (w * .6, h * .12), (0, 0), (-w * .6, h * .12), (-w, h * .45)]

def prism_k(k, pts, a0, a1, m, axis='y', mtx=Matrix.Identity(4)):
    """prism() into a Kit: an outline (in the plane across axis) given thickness from a0 to a1."""
    n = len(pts)
    def Pt(u, w, a): return (u, a, w) if axis == 'y' else ((a, u, w) if axis == 'x' else (u, w, a))
    v = [Pt(u, w, a0) for u, w in pts] + [Pt(u, w, a1) for u, w in pts]
    f = [tuple(range(n))[::-1], tuple(range(n, 2 * n))] + [(i, (i + 1) % n, n + (i + 1) % n, n + i) for i in range(n)]
    k.add(v, f, m, mtx)

def kit_top(k):
    return max(p[2] for p in k.v)

# ---------- the cups ----------
LOVING = [(0, 0), (.078, 0), (.08, .006), (.074, .014), (.06, .022), (.04, .034), (.026, .05), (.022, .065), (.032, .074), (.034, .08),
          (.024, .088), (.02, .1), (.03, .112), (.06, .128), (.088, .152), (.104, .185), (.11, .22), (.112, .255), (.118, .275),
          (.121, .282), (.118, .287), (.11, .284), (.104, .255), (.1, .2), (.08, .16), (.04, .135), (0, .13)]
GOBLET = [(0, 0), (.072, 0), (.073, .005), (.065, .01), (.04, .02), (.018, .035), (.012, .06), (.022, .07), (.024, .076), (.012, .085),
          (.01, .13), (.02, .14), (.022, .146), (.011, .155), (.012, .175), (.03, .19), (.055, .215), (.07, .25), (.078, .29),
          (.082, .33), (.086, .355), (.089, .362), (.084, .363), (.078, .33), (.072, .29), (.05, .22), (0, .2)]
URN = [(0, 0), (.07, 0), (.072, .006), (.064, .012), (.05, .02), (.034, .03), (.024, .045), (.022, .06), (.03, .068), (.03, .074),
       (.026, .08), (.045, .09), (.075, .11), (.093, .14), (.098, .17), (.094, .2), (.082, .225), (.072, .24), (.07, .25),
       (.078, .255), (.079, .262), (.068, .268), (.055, .285), (.035, .3), (.018, .305), (.014, .312), (.022, .32), (.022, .328),
       (.016, .333), (.024, .345), (.022, .36), (.012, .372), (0, .378)]
BOWL = [(0, 0), (.085, 0), (.087, .007), (.08, .014), (.06, .024), (.035, .036), (.025, .055), (.024, .07), (.034, .078), (.036, .085),
        (.026, .092), (.024, .11), (.03, .13), (.06, .142), (.1, .158), (.13, .178), (.145, .203), (.152, .228), (.159, .244),
        (.156, .249), (.148, .236), (.14, .212), (.12, .185), (.08, .165), (0, .155)]
GRAND = [(0, 0), (.1, 0), (.102, .008), (.095, .016), (.08, .026), (.06, .04), (.04, .058), (.03, .075), (.028, .09), (.04, .1),
         (.044, .108), (.03, .118), (.026, .13), (.04, .142), (.07, .158), (.1, .18), (.12, .21), (.13, .245), (.134, .28),
         (.136, .3), (.142, .308), (.142, .316), (.13, .32), (.12, .33), (.1, .35), (.075, .37), (.045, .382), (.025, .386),
         (.02, .395), (.03, .405), (.03, .415), (.02, .42), (.03, .43), (.026, .445), (.012, .458), (0, .465)]

def plinth(k, w, h, m=None, step=True):
    """A square black lacquered plinth, stepped, with a thin moulded cap; returns its height."""
    m = m or ROOM['ebony']
    k.box(-w / 2, w / 2, -w / 2, w / 2, 0, h * .3, m)
    k.box(-w / 2 + .01, w / 2 - .01, -w / 2 + .01, w / 2 - .01, h * .3, h * .9, m)
    k.box(-w / 2 + .006, w / 2 - .006, -w / 2 + .006, w / 2 - .006, h * .9, h, m)
    return h

def house_cup(i, hid):
    """One house cup on its plinth, with its enamel band and a little enamel shield on the plinth."""
    x = CUPS_X[i]
    k = Kit(); ph = plinth(k, .16, .095)
    # the little shield on the plinth front: house colour in a gold rim (no device)
    yy = -.07
    prism_k(k, [(u * 1.28, w * 1.22 - .003) for u, w in shield_pts(.016, .04)], yy - .002, yy, ROOM['gold'], 'y', TRS((0, 0, .033)))
    prism_k(k, shield_pts(.016, .04), yy - .0035, yy - .002, ENAMEL[hid], 'y', TRS((0, 0, .035)))
    up = TRS((0, 0, ph))
    if hid == 'emberhart':
        prof, metal_, (b0, b1) = LOVING, ROOM['gold'], (.19, .214)
        k.lathe(prof, metal_, n=56, mtx=up)
        for sg in (1, -1):
            tube(k, bez((.104, .262), (.215, .285), (.215, .13), (.062, .128)), .0085, metal_, up @ Matrix.Rotation(0 if sg > 0 else math.pi, 4, 'Z'))
    elif hid == 'quillmoor':
        prof, metal_, (b0, b1) = GOBLET, ROOM['silver'], (.268, .29)
        k.lathe(prof, metal_, n=56, mtx=up)
    elif hid == 'hearthwell':
        prof, metal_, (b0, b1) = URN, ROOM['silver'], (.158, .182)
        k.lathe(prof, metal_, n=56, mtx=up)
        for sg in (1, -1):
            tube(k, bez((.08, .224), (.16, .25), (.165, .14), (.096, .135)), .0065, metal_, up @ Matrix.Rotation(0 if sg > 0 else math.pi, 4, 'Z'))
    else:
        prof, metal_, (b0, b1) = BOWL, ROOM['gold'], (.19, .214)
        k.lathe(prof, metal_, n=64, mtx=up)
    band(k, prof, b0, b1, ENAMEL[hid], up)
    o = k.build(f'Cup {hid}'); o.location = (x, CUP_Y, MID)
    top = MID + kit_top(k)
    spot(f'Spot {hid}', (x, -.42, MID + .5), (x, CUP_Y, MID + .2), float(A.get('spotw', 9.0)))
    return Vector((x, CUP_Y, top))

def grand_cup():
    """The House Cup: tall, gold, lidded, with high handles and four enamel stones in the house colours."""
    x = XC
    k = Kit()
    k.box(-.15, .15, -.12, .12, 0, .035, ROOM['ebony'])
    k.box(-.15, .15, -.122, -.12, .03, .035, ROOM['gold'])
    k.box(-.125, .125, -.1, .1, .035, .085, ROOM['ebony'])
    k.box(-.127, .127, -.102, .102, .078, .085, ROOM['gold'])
    ph = .085; up = TRS((0, 0, ph))
    k.lathe(GRAND, ROOM['gold'], n=64, mtx=up)
    for sg in (1, -1):
        tube(k, bez((.074, .16), (.27, .15), (.28, .38), (.138, .312)), .011, ROOM['gold'], up @ Matrix.Rotation(0 if sg > 0 else math.pi, 4, 'Z'))
    for j, hid in enumerate(HOUSE_IDS):
        th = math.radians([-150, -114, -66, -30][j])
        rr = r_at(GRAND, .232) + .004
        k.lathe(ball(.014, 6), ENAMEL[hid], n=14, mtx=up @ TRS((rr * math.cos(th), rr * math.sin(th), .232), (0, math.radians(90), th), (1, 1, .45)))
        k.lathe([(0, -.002), (.017, -.002), (.017, .002), (0, .002)], ROOM['gold'], n=16, mtx=up @ TRS((rr * math.cos(th) * .985, rr * math.sin(th) * .985, .232), (0, math.radians(90), th)))
    o = k.build('House Cup'); o.location = (x, CUP_Y + .02, TOPS)
    spot('Spot House Cup', (x, -.42, TOPS + .6), (x, CUP_Y, TOPS + .25), float(A.get('spotw', 9.0)) * 1.6)
    return Vector((x, CUP_Y, TOPS + kit_top(k)))

def top_shelf_pieces():
    # a small silver loving cup
    k = Kit(); ph = plinth(k, .12, .07); up = TRS((0, 0, ph)) @ Matrix.Diagonal(Vector((.72, .72, .72, 1)))
    k.lathe(LOVING, ROOM['silver'], n=48, mtx=up)
    for sg in (1, -1):
        tube(k, bez((.104, .262), (.215, .285), (.215, .13), (.062, .128)), .0085, ROOM['silver'], up @ Matrix.Rotation(0 if sg > 0 else math.pi, 4, 'Z'))
    k.build('Small silver cup').location = (-1.55, CUP_Y, TOPS)
    # a medal on a little stand: a gold disc hung on a ribbon from a walnut upright
    k = Kit()
    k.box(-.07, .07, -.045, .045, 0, .02, ROOM['case'])
    k.box(-.008, .008, -.008, .008, .02, .28, ROOM['casev'])
    k.box(-.05, .05, -.012, .012, .27, .285, ROOM['casev'])
    for sg in (-1, 1):
        prism_k(k, [(sg * .045, .27), (sg * .012, .27), (sg * .002, .16), (sg * .03, .17)], -.017, -.014, ROOM['ribbon'], 'y')
        prism_k(k, [(sg * .033, .27), (sg * .024, .27), (sg * .009, .164), (sg * .02, .167)], -.0185, -.017, ROOM['ribbon2'], 'y')
    k.lathe([(0, -.004), (.05, -.004), (.052, 0), (.05, .004), (.044, .005), (.04, .003), (0, .003)], ROOM['gold'], n=40,
            mtx=TRS((0, -.02, .125), (math.radians(90), 0, 0)))
    k.lathe([(0, .003), (.018, .003), (.022, .0045), (0, .0045)], ROOM['gold'], n=5, mtx=TRS((0, -.02, .125), (math.radians(90), 0, math.radians(18))))
    k.build('Medal').location = (-1.06, CUP_Y + .04, TOPS)
    # a crystal bowl, cut in facets, on a low black stand
    k = Kit()
    k.lathe([(0, 0), (.07, 0), (.07, .02), (0, .02)], ROOM['ebony'], n=32)
    o = k.build('Crystal stand'); o.location = (.04, CUP_Y, TOPS)
    k = Kit()
    k.lathe([(0, 0), (.05, 0), (.05, .01), (.025, .02), (.022, .04), (.05, .055), (.1, .085), (.13, .13), (.135, .14), (.126, .14),
             (.12, .13), (.09, .09), (.04, .066), (0, .06)], ROOM['crystal'], n=14, smooth=False)
    o = k.build('Crystal bowl'); o.location = (.04, CUP_Y, TOPS + .02); fix_normals(o)
    # a silver salver standing at the back
    k = Kit()
    k.lathe([(0, 0), (.13, .004), (.155, .018), (.16, .022), (.152, .02), (.13, .01), (0, .006)], ROOM['salver'], n=64,
            mtx=TRS((0, 0, 0), (math.radians(80), 0, 0)))
    k.box(-.05, .05, .01, .04, -.16, -.15, ROOM['casev'])
    o = k.build('Salver'); o.location = (.32, -.1, TOPS + .165)
    # a small gold lidded cup
    k = Kit(); ph = plinth(k, .11, .065); up = TRS((0, 0, ph)) @ Matrix.Diagonal(Vector((.7, .7, .7, 1)))
    k.lathe(URN, ROOM['gold'], n=48, mtx=up)
    k.build('Small gold cup').location = (.6, CUP_Y, TOPS)

def bottom_shelf():
    """Odds and ends, kept in the dim: an old leather ball, books, a scroll, a box, a pewter tankard."""
    k = Kit()
    k.lathe(ball(.085, 12), ROOM['leather'], n=24)
    for a in (0, math.pi / 2):
        k.lathe([(.0855, -.003), (.0875, 0), (.0855, .003)], ROOM['seam'], n=32, mtx=TRS((0, 0, 0), (math.radians(90), 0, a)))
    o = k.build('Old ball'); o.location = (-1.5, -.24, FLOOR_IN + .085)
    k = Kit(); zz = 0
    for i, (w_, h_) in enumerate(((.26, .05), (.23, .045), (.2, .04))):
        mtx = TRS((0, 0, zz), (0, 0, R.uniform(-.15, .15)))
        k.box(-w_ / 2, w_ / 2, -.09, .09, 0, h_, ROOM['books'][i], mtx)
        k.box(-w_ / 2 + .006, w_ / 2 + .002, -.085, .085, .004, h_ - .004, ROOM['pages'], mtx)
        zz += h_
    k.build('Books').location = (-.95, -.22, FLOOR_IN)
    k = Kit()
    k.lathe([(0, -.16), (.03, -.16), (.03, .16), (0, .16)], ROOM['scroll'], n=20, mtx=TRS((0, 0, 0), (0, math.radians(90), 0)))
    k.lathe([(.031, -.012), (.033, -.012), (.033, .012), (.031, .012)], ROOM['ribbon'], n=20, mtx=TRS((0, 0, 0), (0, math.radians(90), 0)))
    o = k.build('Scroll'); o.location = (-.35, -.22, FLOOR_IN + .03); o.rotation_euler = (0, 0, .2)
    k = Kit()
    k.box(-.11, .11, -.08, .08, 0, .1, ROOM['cased']); k.box(-.115, .115, -.085, .085, .1, .125, ROOM['case'])
    k.box(-.015, .015, -.086, -.08, .07, .1, MAT['brass'])
    k.build('Box').location = (.15, -.2, FLOOR_IN)
    k = Kit()
    k.lathe([(0, 0), (.06, 0), (.062, .01), (.055, .02), (.052, .15), (.056, .16), (.05, .165), (.046, .16), (.046, .02), (0, .02)], MAT['pewter'], n=32)
    tube(k, bez((.052, .14), (.11, .14), (.11, .04), (.053, .04)), .008, MAT['pewter'])
    k.build('Tankard').location = (.6, -.22, FLOOR_IN)

# ---------- lights ----------
def lamp(o, glossy=True):
    o.visible_glossy = glossy; return o

def spot(name, loc, target, energy, size=45.0):
    l = bpy.data.lights.new(name, 'SPOT'); l.energy = energy; l.color = (1, .8, .58)
    l.spot_size = math.radians(size); l.spot_blend = .7; l.shadow_soft_size = .012
    o = bpy.data.objects.new(name, l); link(o); o.location = loc; aim(o, target)
    o.visible_camera = False
    return o

def case_lights():
    """Warm light inside the case: a hidden strip and a soft area light under each shelf and the ceiling, strips down
    the front stiles. The bottom shelf gets a little only."""
    w = XI1 - XI0
    for name, z, watts, soft in (('Top section', CEIL_IN, 45, 'led_soft'), ('Middle section', TOPS - .035, 42, 'led_soft'),
                                 ('Bottom section', MID - .035, 9, None)):
        if soft:
            block(f'{name} diffuser', XI0, XI1, -.42, -.33, z - .006, z - .001, ROOM[soft])
        lamp(rect_light(f'{name} light', (XC, -.36, z - .02), (0, 0, 0), w - .05, .1, watts * float(A.get('casew', 1.0)), (1, .78, .55)))
    for x in (XI0 + .006, XI1 - .006):
        block(f'Stile strip {x:.2f}', x - .004, x + .004, -.452, -.444, FLOOR_IN + .02, FRIEZE[0] - .02, ROOM['led'])

def room_lights():
    # the honours board, washed from a lamp out of the picture above and in front
    lamp(rect_light('Board wash', (BOARD['x0'] + .42, -1.6, 2.95), (52, 0, 0), .8, .5, float(A.get('boardw', 85)), (1, .74, .48)), False)
    # a soft warm fill from the room behind the camera, and a cool moonlight from a window off to the left
    lamp(rect_light('Room fill', (.3, -5.0, 2.6), (70, 0, 0), 4.0, 1.5, float(A.get('fillw', 60)), (1, .66, .42)), False)
    lamp(rect_light('Moon', (-4.2, -2.2, 2.6), (60, 0, -60), 1.4, 2.2, float(A.get('moonw', 110)), (.5, .64, 1.0)), False)
    # the front of the label rails, so the plaques read as lit brass
    lamp(rect_light('Plaque wash', (XC, -2.0, 2.35), (48, 0, 0), 2.8, .25, float(A.get('plaquew', 75)), (1, .8, .58)), False)
    # a reflection for the glass: a tall moonlit window behind the camera, seen only in reflections
    m = emit('Window reflection', (.5, .62, 1.0), 1.0)
    e = m.node_tree.nodes['Emission']; tc = N(m, 'ShaderNodeTexCoord'); sp = N(m, 'ShaderNodeSeparateXYZ'); L(m, tc.outputs['Generated'], sp.inputs[0])
    fade = M(m, 'MULTIPLY', M(m, 'MULTIPLY', map_r(m, sp.outputs['Z'], 0, .35, 0, 1), map_r(m, sp.outputs['Z'], 1, .6, 0, 1)), M(m, 'MULTIPLY', map_r(m, sp.outputs['X'], 0, .45, 0, 1), map_r(m, sp.outputs['X'], 1, .55, 0, 1)))
    L(m, M(m, 'MULTIPLY', fade, float(A.get('winref', 1.7))), e.inputs['Strength'])
    g = mesh_from('Reflected window', [(-.45, 0, 0), (.45, 0, 0), (.45, 0, 2.4), (-.45, 0, 2.4)], [(0, 1, 2, 3)])
    assign(g, m); g.location = (-3.3, -7.8, .4)
    for attr in ('visible_camera', 'visible_diffuse', 'visible_shadow', 'visible_transmission', 'visible_volume_scatter'):
        setattr(g, attr, False)
    for i in (1, 2, 3):
        b = mesh_from(f'Reflected mullion {i}', [(-.45, -.01, .6 * i), (.45, -.01, .6 * i), (.45, -.01, .6 * i + .04), (-.45, -.01, .6 * i + .04)], [(0, 1, 2, 3)])
        assign(b, ROOM['ebony']); b.location = g.location
        for attr in ('visible_camera', 'visible_diffuse', 'visible_shadow', 'visible_transmission', 'visible_volume_scatter'):
            setattr(b, attr, False)

# ---------- the case ----------
def case():
    k = Kit(); kv = Kit()
    cd, cs, cv = ROOM['cased'], ROOM['case'], ROOM['casev']
    # the plinth it stands on, with a toe moulding
    k.box(X0 - .03, X1 + .03, YF - .03, YB, 0, BASE_TOP - .02, cd)
    k.box(X0 - .04, X1 + .04, YF - .04, YB, 0, .03, cd)
    k.box(X0 - .02, X1 + .02, YF - .02, YB, BASE_TOP - .02, BASE_TOP, cs)
    # the cupboard: three raised panels with brass knobs
    k.box(X0, X1, YF, YB, BASE_TOP, WAIST, cs)
    pw = (X1 - X0 - .12) / 3
    for j in range(3):
        a = X0 + .06 + j * pw + .02; b = a + pw - .04
        kv.box(a, b, YF - .012, YF, BASE_TOP + .05, WAIST - .06, cv)
        kv.box(a + .05, b - .05, YF - .02, YF - .012, BASE_TOP + .1, WAIST - .11, cv)
        kv.lathe([(0, 0), (.014, 0), (.018, .012), (.01, .022), (0, .025)], MAT['brass'], n=14,
                 mtx=TRS(((a + b) / 2, YF - .02, (BASE_TOP + WAIST) / 2 + .02), (math.radians(90), 0, 0)))
    # the waist moulding and the glass section's bottom rail
    k.box(X0 - .025, X1 + .025, YF - .03, YB, WAIST - .02, WAIST + .02, cs)
    k.box(X0, X1, YF, YB, WAIST + .02, FLOOR_IN, cs)
    # the stiles (front corners, full depth: the sides are solid walnut)
    for a, b in ((X0, XI0), (XI1, X1)):
        kv.box(a, b, YF, YB, WAIST + .02, FRIEZE[1], cv)
        kv.box(a + .015, b - .015, YF - .008, YF, WAIST + .06, FRIEZE[0] - .04, cv)        # a flat bead down each
    # the inside: velvet back, floor, ceiling
    k.box(XI0, XI1, YB - .02, YB, FLOOR_IN, CEIL_IN, ROOM['velvet'])
    k.box(XI0, XI1, YF + .03, YB - .02, FLOOR_IN - .01, FLOOR_IN, ROOM['shelf'])
    k.box(XI0, XI1, YF + .03, YB - .02, CEIL_IN, CEIL_IN + .03, cs)
    # the frieze and top of the case
    k.box(X0, X1, YF, YB, CEIL_IN + .03, FRIEZE[1], cs)
    k.box(X0, X1, YF, YF + .06, FRIEZE[0], FRIEZE[1], cs)
    k.box(X0 + .1, X1 - .1, YF - .006, YF, FRIEZE[0] + .035, FRIEZE[1] - .035, cv)       # a long flat panel on it
    # the crown moulding: a cove and an ovolo, run across the front and returned down the sides
    prof = [(0, 0), (-.012, 0), (-.012, .01), (-.025, .018), (-.045, .035), (-.062, .06), (-.075, .075), (-.09, .082), (-.095, .09),
            (-.095, .1), (-.105, .105), (-.11, .115), (-.11, .14), (-.115, .14), (0, .14)]
    prism_k(k, [(YF + y, FRIEZE[1] + z) for y, z in prof], X0 - .115, X1 + .115, cs, 'x')
    for sg, xx in ((-1, X0), (1, X1)):
        prism_k(k, [(xx - sg * y, FRIEZE[1] + z) for y, z in prof], YF - .11, YB, cs, 'y')
    # shelves, each with a sloping label rail on its front edge
    for z in (MID, TOPS):
        k.box(XI0, XI1, -.43, YB - .02, z - .035, z, ROOM['shelf'])
        prism_k(k, [(-.40, z - .1), (YRAIL, z - .1), (YRAIL + .025, z), (-.40, z)], XI0, XI1, cs, 'x')
    k.build('Case'); kv.build('Case uprights')
    # the glass: two sliding fronts that overlap a little in the middle
    xm = XC
    for i, (a, b) in enumerate(((XI0, xm + .03), (xm - .03, XI1))):
        g = mesh_from(f'Case glass {i}', [(a, YG[i], FLOOR_IN), (b, YG[i], FLOOR_IN), (b, YG[i], FRIEZE[0]), (a, YG[i], FRIEZE[0])], [(0, 1, 2, 3)])
        assign(g, ROOM['glass'])
    # a small brass lock where they meet
    k = Kit(); k.box(xm - .025, xm + .025, YF - .006, YF, FLOOR_IN - .055, FLOOR_IN - .02, MAT['brass'])
    k.lathe([(0, 0), (.004, 0), (.004, .002), (0, .002)], ROOM['ebony'], n=10, mtx=TRS((xm, YF - .006, FLOOR_IN - .038), (math.radians(90), 0, 0)))
    k.build('Lock')

def plaque(name, x, z_rail):
    """A small blank brass plaque on the sloping label rail of the shelf whose top is at z_rail. Returns its middle."""
    zb, zt = z_rail - .1, z_rail
    tilt = math.atan2(.025, .1)
    yc, zc = YRAIL + .0125, (zb + zt) / 2
    nrm = Vector((0, -math.cos(tilt), math.sin(tilt)))
    mtx = TRS((x, yc, zc), (-tilt, 0, 0))
    w, h = .1, .031
    k = Kit()
    k.box(-w, w, -.003, 0, -h, h, ROOM['plaque'], mtx)
    for a, b, c_, d in ((-w, w, h - .004, h), (-w, w, -h, -h + .004), (-w, -w + .004, -h, h), (w - .004, w, -h, h)):
        k.box(a, b, -.0042, -.002, c_, d, ROOM['plaque_edge'], mtx)
    k.build(name)
    return Vector((x, yc, zc)) + nrm * .003

# ---------- the room ----------
def room():
    block('Floor', -5, 5, -8, 0, -.1, 0, ROOM['floor'])
    k = Kit(); kp = Kit()
    xa, xb = -3.2, 3.8
    k.box(xa, xb, 0, .05, 0, 3.2, ROOM['wall'])
    k.box(xa, xb, -.03, 0, 0, .18, ROOM['wallx'])                     # skirting
    k.box(xa, xb, -.036, 0, .17, .19, ROOM['wallx'])
    k.box(xa, xb, -.04, 0, .92, .97, ROOM['wallx'])                   # dado rail
    k.box(xa, xb, -.03, 0, .97, 1.0, ROOM['wallx'])
    k.box(xa, xb, -.05, 0, 2.86, 2.92, ROOM['wallx'])                 # cornice
    k.box(xa, xb, -.07, 0, 2.92, 3.2, ROOM['wallx'])
    pw = .62
    x = xa
    while x < xb:
        k.box(x - .035, x + .035, -.024, 0, .19, .92, ROOM['wall'])
        k.box(x - .04, x + .04, -.026, 0, 1.0, 2.86, ROOM['wall'])
        for z0, z1 in ((.25, .86), (1.06, 2.8)):
            kp.box(x + .07, x + pw - .07, -.014, 0, z0, z1, ROOM['wallp'])
            kp.box(x + .11, x + pw - .11, -.02, -.014, z0 + .04, z1 - .04, ROOM['wallp'])
        x += pw
    for z0, z1 in ((.19, .25), (.86, .92), (1.0, 1.06), (2.8, 2.86)):
        k.box(xa, xb, -.021, 0, z0 + .0005, z1 - .0005, ROOM['wallx'])
    k.build('Wall panelling'); kp.build('Wall panels')

def honours_board():
    """A tall dark oak honours board with a carved arched top and a gilt finial; its lines are thin gold bars."""
    b = BOARD; x0, x1, z0, z1 = b['x0'], b['x1'], b['z0'], b['z1']
    xm = (x0 + x1) / 2; hw = (x1 - x0) / 2
    k = Kit(); kg = Kit()
    oak = walnut('Board frame', 'Z', (.06, .033, .018))
    k.box(x0, x1, -.05, 0, z0, z1, ROOM['board'])
    # the moulded frame
    for a, bb, c_, d in ((x0, x1, z1 - .06, z1), (x0, x1, z0, z0 + .07), (x0, x0 + .06, z0, z1), (x1 - .06, x1, z0, z1)):
        k.box(a, bb, -.075, -.04, c_, d, oak)
    for a, bb, c_, d in ((x0 + .06, x1 - .06, z1 - .066, z1 - .06), (x0 + .06, x1 - .06, z0 + .07, z0 + .076),
                         (x0 + .06, x0 + .066, z0 + .07, z1 - .06), (x1 - .066, x1 - .06, z0 + .07, z1 - .06)):
        kg.box(a, bb, -.062, -.05, c_, d, ROOM['leaf'])                                  # a gilt slip inside the frame
    # the cornice ledge and the arched top
    k.box(x0 - .03, x1 + .03, -.095, 0, z1, z1 + .035, oak)
    k.box(x0 - .02, x1 + .02, -.085, 0, z1 + .035, z1 + .05, oak)
    arc = [(xm + hw * math.cos(math.pi * i / 24), z1 + .05 + (b['top'] - z1 - .05) * math.sin(math.pi * i / 24)) for i in range(25)]
    prism_k(k, arc[::-1], -.06, 0, oak, 'y')
    inner = [(xm + (hw - .07) * math.cos(math.pi * i / 24), z1 + .07 + (b['top'] - z1 - .14) * math.sin(math.pi * i / 24)) for i in range(25)]
    prism_k(k, inner[::-1], -.07, -.06, ROOM['board'], 'y')
    for i in range(24):                                                                  # a gilt bead round the arch
        p0, p1 = inner[i], inner[i + 1]
        d = Vector((p1[0] - p0[0], 0, p1[1] - p0[1])); ln = d.length
        kg.box(-ln / 2 - .001, ln / 2 + .001, -.075, -.07, -.004, .004, ROOM['leaf'],
               TRS(((p0[0] + p1[0]) / 2, 0, (p0[1] + p1[1]) / 2), (0, -math.atan2(d.z, d.x), 0)))
    # carved scrolls at the arch's feet and a gilt urn finial on top
    for sg in (-1, 1):
        kg.lathe(ball(.028, 6), oak, n=16, mtx=TRS((xm + sg * (hw + .005), -.06, z1 + .075), (math.radians(90), 0, 0), (1, 1, .9)))
        kg.lathe([(0, -.005), (.018, -.005), (.018, .005), (0, .005)], ROOM['leaf'], n=16, mtx=TRS((xm + sg * (hw + .005), -.088, z1 + .075), (math.radians(90), 0, 0)))
    kg.lathe([(0, 0), (.03, 0), (.03, .01), (.016, .02), (.03, .045), (.026, .07), (.01, .08), (.014, .09), (0, .11)], ROOM['leaf'], n=20,
             mtx=TRS((xm, -.035, b['top'] - .01)))
    # a gilt star in the arch (an invented device: no real school's crest)
    star = []
    for i in range(10):
        r_ = .055 if i % 2 == 0 else .022; a = math.pi / 2 + i * math.pi / 5
        star.append((xm + r_ * math.cos(a), z1 + .16 + r_ * math.sin(a)))
    prism_k(kg, star, -.076, -.07, ROOM['leaf'], 'y')
    # a carved apron under it
    apr = [(x0 + .04, z0), (x1 - .04, z0)] + [(xm + (hw - .04) * math.cos(math.pi * i / 16), z0 - .07 * math.sin(math.pi * i / 16)) for i in range(1, 16)]
    prism_k(k, apr, -.06, 0, oak, 'y')
    # the gold-leaf lines: a title bar, a rule with a diamond, then rows of a year and a name (bars only, no letters)
    iz1 = z1 - .066; ix0, ix1 = x0 + .066, x1 - .066
    kg.box(xm - .2, xm + .2, -.052, -.05, iz1 - .07, iz1 - .04, ROOM['leaf'])
    kg.box(xm - .27, xm + .27, -.052, -.05, iz1 - .093, iz1 - .089, ROOM['leaf'])
    kg.box(-.012, .012, -.053, -.05, -.012, .012, ROOM['leaf'], TRS((xm, 0, iz1 - .091), (0, math.radians(45), 0)))
    rows = 15; top_row, bot_row = iz1 - .13, z0 + .12
    for i in range(rows):
        zz = top_row - i * (top_row - bot_row) / (rows - 1)
        kg.box(ix0 + .045, ix0 + .135, -.052, -.05, zz - .007, zz + .007, ROOM['leaf'])
        ln = R.uniform(.24, .44)
        kg.box(ix0 + .175, ix0 + .175 + ln, -.052, -.05, zz - .007, zz + .007, ROOM['leaf'])
    k.build('Honours board'); kg.build('Honours board gilt')
    return [Vector((x0 - .03, -.09, z0 - .07)), Vector((x1 + .03, -.09, b['top'] + .1))]

def wall_lantern():
    """An iron wall lantern with a candle, on a bracket to the right of the board."""
    p = LANTERN
    k = Kit()
    k.box(-.04, .04, -.015, 0, .12, .34, MAT['iron'], TRS((p.x, 0, p.z)))                          # the wall plate
    arm = [(0, .3), (-.06, .3), (-.14, .33), (-.22, .36), (-.24, .39)]
    for i in range(len(arm) - 1):
        a, b = Vector((0, arm[i][0], arm[i][1])), Vector((0, arm[i + 1][0], arm[i + 1][1]))
        d = b - a
        k.lathe([(0, 0), (.009, 0), (.009, d.length), (0, d.length)], MAT['iron'], n=8,
                mtx=TRS((p.x, 0, p.z)) @ Matrix.Translation(a) @ d.to_track_quat('Z', 'Y').to_matrix().to_4x4())
    lg = H.lantern_glass()
    q = TRS((p.x, p.y, p.z - .02), (0, 0, math.radians(45)))
    k.lathe([(0, 0), (.08, 0), (.09, .02), (.07, .03), (0, .03)], MAT['iron'], n=4, mtx=q)
    k.lathe([(.075, .03), (.075, .26)], lg, n=4, mtx=q)
    for j in range(4):
        a = j * math.pi / 2 + math.pi / 4
        k.box(-.008, .008, -.008, .008, .02, .27, MAT['iron'], q @ TRS((math.cos(a) * .105, math.sin(a) * .105, 0)))
    k.lathe([(0, .26), (.1, .26), (.05, .34), (0, .36)], MAT['iron'], n=4, mtx=q)
    k.lathe([(.012, .36), (.018, .37), (.012, .41)], MAT['iron'], n=8, mtx=q)
    k.lathe([(0, .03), (.025, .03), (.025, .12), (0, .12)], MAT['wax'], n=10, mtx=q)
    k.lathe([(0, 0), (.01, .011), (.01, .026), (.004, .05), (0, .06)], MAT['candle_flame'], n=8, mtx=q @ TRS((0, 0, .125)))
    k.build('Wall lantern')
    lamp(point_light('Lantern light', (p.x, p.y, p.z + .17), float(A.get('lanternw', 22)), (1, .58, .26), .03), True)

def garland():
    H.SPRIG = H.sprig_kit()
    y = YF - .05; z = FRIEZE[0] + .14
    H.garland([Vector((X0 + .02, y, z)), Vector((XC, y, z)), Vector((X1 - .02, y, z))], .07, 3, r=.055, name='Case garland')

# ---------- finishing ----------
def post():
    nt = bpy.data.node_groups.new('Glow', 'CompositorNodeTree')
    S.compositing_node_group = nt
    rl = nt.nodes.new('CompositorNodeRLayers')
    nt.interface.new_socket('Image', in_out='OUTPUT', socket_type='NodeSocketColor')
    go = nt.nodes.new('NodeGroupOutput')
    gl = nt.nodes.new('CompositorNodeGlare')
    gl.inputs['Type'].default_value = 'Fog Glow'
    gl.inputs['Quality'].default_value = 'High'
    for name, v in (('Threshold', 1.0), ('Strength', float(A.get('glare', .45))), ('Size', .6), ('Saturation', 1.0)):
        if name in gl.inputs: gl.inputs[name].default_value = v
    nt.links.new(rl.outputs['Image'], gl.inputs['Image'])
    last = gl.outputs['Image']
    el = nt.nodes.new('CompositorNodeEllipseMask')
    el.inputs['Size'].default_value = (1.35, 1.25); el.inputs['Position'].default_value = (.47, .5)
    bl = nt.nodes.new('CompositorNodeBlur'); bl.inputs['Size'].default_value = (300, 300)
    nt.links.new(el.outputs['Mask'], bl.inputs['Image'])
    vm = nt.nodes.new('ShaderNodeMapRange'); vm.inputs['To Min'].default_value = .66
    nt.links.new(bl.outputs['Image'], vm.inputs['Value'])
    mv = nt.nodes.new('ShaderNodeMix'); mv.data_type = 'RGBA'; mv.blend_type = 'MULTIPLY'
    [x for x in mv.inputs if x.name == 'Factor' and x.type == 'VALUE'][0].default_value = 1.0
    nt.links.new(last, [x for x in mv.inputs if x.name == 'A' and x.type == 'RGBA'][0])
    nt.links.new(vm.outputs['Result'], [x for x in mv.inputs if x.name == 'B' and x.type == 'RGBA'][0])
    last = [x for x in mv.outputs if x.type == 'RGBA'][0]
    nt.links.new(last, go.inputs[0])

def world():
    w = S.world; bg = w.node_tree.nodes['Background']
    bg.inputs[0].default_value = (.012, .016, .03, 1); bg.inputs[1].default_value = .6

def build_camera():
    cam = camera(CAM['loc'], CAM['target'], CAM['lens'])
    cam.data.sensor_fit = 'HORIZONTAL'; cam.data.sensor_width = 36.0
    cam.data.clip_start = .05; cam.data.clip_end = 100
    S.camera = cam
    return cam

def screen(cam, p):
    from bpy_extras.object_utils import world_to_camera_view
    q = world_to_camera_view(S, cam, Vector(p)); return [round(q.x, 4), round(1 - q.y, 4)]

def main():
    world(); room(); case(); case_lights(); room_lights()
    plaques, tops = {}, {}
    for i, hid in enumerate(HOUSE_IDS):
        tops[hid] = house_cup(i, hid)
        plaques[hid] = plaque(f'Plaque {hid}', CUPS_X[i], MID)
    grand_top = grand_cup()
    grand_plaque = plaque('Plaque House Cup', XC, TOPS)
    top_shelf_pieces(); bottom_shelf()
    board_box = honours_board(); wall_lantern(); garland()
    cam = build_camera()
    post()
    S.render.resolution_x, S.render.resolution_y = 2560, 1440
    bpy.context.view_layer.update()
    b0, b1 = board_box
    corners = [screen(cam, (x, y, z)) for x in (b0.x, b1.x) for y in (b0.y, b1.y) for z in (b0.z, b1.z)]
    info = {
        'size': [2560, 1440],
        'cups': {h: {'plaque': screen(cam, plaques[h]), 'top': screen(cam, tops[h])} for h in HOUSE_IDS},
        'cup': screen(cam, grand_plaque),
        'board': [min(p[0] for p in corners), min(p[1] for p in corners), max(p[0] for p in corners), max(p[1] for p in corners)],
    }
    print('NOTES', json.dumps(info))
    print('CHECK crown top', screen(cam, (XC, YF - .115, FRIEZE[1] + .14)), 'case', screen(cam, (X0, YF, 0)), screen(cam, (X1, YF, 0)),
          'House Cup top', screen(cam, grand_top), 'garland', screen(cam, (XC, YF - .05, FRIEZE[0] + .17)))
    if A.get('save'):
        with open(os.path.join(HERE, '..', 'media', 'trophy.json'), 'w') as f: json.dump(info, f)
    finish('trophy', (1, 1), (2560, 1440), preview_frame=1)

main()
