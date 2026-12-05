"""The school books: three leather-bound books drift down out of the air and settle into a stack,
then the top one opens by itself and a few pages riffle over.

    blender -b --factory-startup -P blender/books.py -- --save            (writes blender/out/books.blend)
    blender -b --factory-startup -P blender/books.py -- --preview /tmp/b.png --frame 105

900 x 900, 30 frames a second, frames 1-105, transparent background. The last frame is the one the
game holds on, so it is the best-composed one.
"""
import sys, os
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from lib import *

# ---------- node helpers ----------
def nd(m, kind, **inputs):
    n = m.node_tree.nodes.new(kind)
    for k, v in inputs.items():
        if k.startswith('_'): setattr(n, k[1:], v)
        else: n.inputs[k].default_value = v
    return n

def ln(m, a, b):
    m.node_tree.links.new(a, b)

def math_node(m, op, a=None, b=None, clamp=False):
    n = m.node_tree.nodes.new('ShaderNodeMath'); n.operation = op; n.use_clamp = clamp
    for i, v in enumerate((a, b)):
        if v is None: continue
        if isinstance(v, (int, float)): n.inputs[i].default_value = v
        else: ln(m, v, n.inputs[i])
    return n.outputs[0]

def mix_rgb(m, fac, a, b, blend='MIX'):
    n = m.node_tree.nodes.new('ShaderNodeMix'); n.data_type = 'RGBA'; n.blend_type = blend
    fa = [s for s in n.inputs if s.name == 'Factor' and s.type == 'VALUE'][0]
    A = [s for s in n.inputs if s.name == 'A' and s.type == 'RGBA'][0]
    B = [s for s in n.inputs if s.name == 'B' and s.type == 'RGBA'][0]
    if isinstance(fac, (int, float)): fa.default_value = fac
    else: ln(m, fac, fa)
    for sock, v in ((A, a), (B, b)):
        if isinstance(v, tuple): sock.default_value = (*v, 1) if len(v) == 3 else v
        else: ln(m, v, sock)
    return [s for s in n.outputs if s.type == 'RGBA'][0]

def map_range(m, v, f0, f1, t0, t1):
    n = m.node_tree.nodes.new('ShaderNodeMapRange')
    ln(m, v, n.inputs['Value'])
    n.inputs['From Min'].default_value = f0; n.inputs['From Max'].default_value = f1
    n.inputs['To Min'].default_value = t0; n.inputs['To Max'].default_value = t1
    return n.outputs['Result']

def bsdf(m):
    return m.node_tree.nodes['Principled BSDF']

# ---------- materials ----------
def leather(name, base, dark, wear=None):
    """Leather: pebbled grain, a mottled colour, a sheen that comes and goes; boards get worn, lighter edges."""
    m = mat(name, base, .55, 0.0, coat=.05, coat_roughness=.5, specular_ior_level=.32)
    p = bsdf(m)
    tc = nd(m, 'ShaderNodeTexCoord')
    vor = nd(m, 'ShaderNodeTexVoronoi', Scale=160.0); ln(m, tc.outputs['Object'], vor.inputs['Vector'])
    fine = nd(m, 'ShaderNodeTexNoise', Scale=90.0, Detail=6.0); ln(m, tc.outputs['Object'], fine.inputs['Vector'])
    h = math_node(m, 'ADD', vor.outputs['Distance'], math_node(m, 'MULTIPLY', fine.outputs['Fac'], .5))
    bump = nd(m, 'ShaderNodeBump', Strength=.26, Distance=.0014); ln(m, h, bump.inputs['Height'])
    ln(m, bump.outputs['Normal'], p.inputs['Normal'])
    mott = nd(m, 'ShaderNodeTexNoise', Scale=3.0, Detail=3.0); ln(m, tc.outputs['Object'], mott.inputs['Vector'])
    col = mix_rgb(m, map_range(m, mott.outputs['Fac'], .3, .75, .62, 1), dark, base)
    rough = nd(m, 'ShaderNodeTexNoise', Scale=11.0, Detail=3.0); ln(m, tc.outputs['Object'], rough.inputs['Vector'])
    ln(m, map_range(m, rough.outputs['Fac'], .3, .7, .4, .62), p.inputs['Roughness'])
    if wear:
        W, D = wear
        g = nd(m, 'ShaderNodeSeparateXYZ'); ln(m, tc.outputs['Generated'], g.inputs[0])
        ex = math_node(m, 'MULTIPLY', math_node(m, 'MINIMUM', g.outputs['X'], math_node(m, 'SUBTRACT', 1.0, g.outputs['X'])), W)
        ey = math_node(m, 'MULTIPLY', math_node(m, 'MINIMUM', g.outputs['Y'], math_node(m, 'SUBTRACT', 1.0, g.outputs['Y'])), D)
        e = math_node(m, 'MINIMUM', ex, ey)
        brk = nd(m, 'ShaderNodeTexNoise', Scale=26.0, Detail=5.0); ln(m, tc.outputs['Object'], brk.inputs['Vector'])
        mask = math_node(m, 'MULTIPLY', map_range(m, e, 0, .05, 1, 0), map_range(m, brk.outputs['Fac'], .35, .65, .15, 1))
        worn = (base[0] * 1.35 + .03, base[1] * 1.35 + .016, base[2] * 1.25 + .006)   # rubbed toward brown, not pink
        col = mix_rgb(m, math_node(m, 'MULTIPLY', mask, .8), col, worn)
    ln(m, col, p.inputs['Base Color'])
    return m

def gilt(name='Gilt edge'):
    """Gilded page edges: gold, with the fine lines of the pages showing through."""
    m = mat(name, (.95, .62, .2), .24, 1.0)
    p = bsdf(m)
    tc = nd(m, 'ShaderNodeTexCoord')
    w = nd(m, 'ShaderNodeTexWave', Scale=260.0, Distortion=1.5, Detail=2.0, _wave_type='BANDS', _bands_direction='Z')
    ln(m, tc.outputs['Object'], w.inputs['Vector'])
    bump = nd(m, 'ShaderNodeBump', Strength=.25, Distance=.0006); ln(m, w.outputs['Fac'], bump.inputs['Height'])
    ln(m, bump.outputs['Normal'], p.inputs['Normal'])
    nz = nd(m, 'ShaderNodeTexNoise', Scale=14.0, Detail=4.0); ln(m, tc.outputs['Object'], nz.inputs['Vector'])
    ln(m, map_range(m, nz.outputs['Fac'], .3, .7, .16, .32), p.inputs['Roughness'])
    ln(m, mix_rgb(m, map_range(m, w.outputs['Fac'], 0, 1, 0, .35), (.95, .64, .22), (.5, .28, .06)), p.inputs['Base Color'])
    return m

def paper(name='Paper', tint=(.8, .64, .4), printed=False):
    m = mat(name, tint, .72, 0.0, subsurface=.05, sheen=.15, specular_ior_level=.4)
    p = bsdf(m)
    tc = nd(m, 'ShaderNodeTexCoord')
    nz = nd(m, 'ShaderNodeTexNoise', Scale=7.0, Detail=6.0); ln(m, tc.outputs['Object'], nz.inputs['Vector'])
    col = mix_rgb(m, map_range(m, nz.outputs['Fac'], .3, .75, 0, 1), (tint[0] * .86, tint[1] * .8, tint[2] * .66), tint)
    if printed:
        # a block of printed lines, broken into words, inside the margins
        g = nd(m, 'ShaderNodeSeparateXYZ'); ln(m, tc.outputs['Generated'], g.inputs[0])
        w = nd(m, 'ShaderNodeTexWave', Scale=60.0, _wave_type='BANDS', _bands_direction='Y', _wave_profile='SAW')
        ln(m, tc.outputs['Generated'], w.inputs['Vector'])
        line = map_range(m, w.outputs['Fac'], .55, .62, 0, 1)
        words = nd(m, 'ShaderNodeTexNoise', Scale=38.0, Detail=1.0); ln(m, tc.outputs['Generated'], words.inputs['Vector'])
        line = math_node(m, 'MULTIPLY', line, map_range(m, words.outputs['Fac'], .38, .45, 0, 1))
        inx = math_node(m, 'MULTIPLY', map_range(m, g.outputs['X'], .14, .16, 0, 1), map_range(m, g.outputs['X'], .88, .9, 1, 0))
        iny = math_node(m, 'MULTIPLY', map_range(m, g.outputs['Y'], .08, .1, 0, 1), map_range(m, g.outputs['Y'], .9, .92, 1, 0))
        mask = math_node(m, 'MULTIPLY', math_node(m, 'MULTIPLY', inx, iny), math_node(m, 'MULTIPLY', line, .55))
        col = mix_rgb(m, mask, col, (.09, .06, .04))
    ln(m, col, p.inputs['Base Color'])
    f = nd(m, 'ShaderNodeTexNoise', Scale=300.0, Detail=4.0); ln(m, tc.outputs['Object'], f.inputs['Vector'])
    bump = nd(m, 'ShaderNodeBump', Strength=.08, Distance=.0005); ln(m, f.outputs['Fac'], bump.inputs['Height'])
    ln(m, bump.outputs['Normal'], p.inputs['Normal'])
    return m

def marbled(name='Endpaper'):
    """Marbled endpapers, the kind old books open onto: swirled navy, cream, wine and a thread of gold."""
    m = mat(name, (.1, .1, .2), .55)
    p = bsdf(m)
    tc = nd(m, 'ShaderNodeTexCoord')
    nz = nd(m, 'ShaderNodeTexNoise', Scale=4.0, Detail=7.0, Distortion=5.5); ln(m, tc.outputs['Object'], nz.inputs['Vector'])
    w = nd(m, 'ShaderNodeTexWave', Scale=2.2, Distortion=7.0, Detail=3.0, _wave_type='BANDS')
    ln(m, nz.outputs['Color'], w.inputs['Vector'])
    ramp = m.node_tree.nodes.new('ShaderNodeValToRGB')
    cr = ramp.color_ramp
    stops = [(0, (.02, .04, .14)), (.2, (.04, .08, .24)), (.3, (.5, .42, .3)), (.33, (.85, .55, .16)), (.37, (.3, .02, .05)),
             (.52, (.03, .06, .2)), (.66, (.45, .06, .08)), (.7, (.55, .48, .36)), (.74, (.04, .08, .22)), (1, (.02, .04, .13))]
    cr.elements[0].position, cr.elements[0].color = stops[0][0], (*stops[0][1], 1)
    cr.elements[1].position, cr.elements[1].color = stops[-1][0], (*stops[-1][1], 1)
    for pos, c in stops[1:-1]:
        e = cr.elements.new(pos); e.color = (*c, 1)
    ln(m, w.outputs['Fac'], ramp.inputs['Fac'])
    ln(m, ramp.outputs['Color'], p.inputs['Base Color'])
    return m

def brass(name='Brass'):
    m = mat(name, (.8, .53, .22), .36, 1.0)
    p = bsdf(m)
    tc = nd(m, 'ShaderNodeTexCoord')
    nz = nd(m, 'ShaderNodeTexNoise', Scale=40.0, Detail=6.0); ln(m, tc.outputs['Object'], nz.inputs['Vector'])
    ln(m, map_range(m, nz.outputs['Fac'], .3, .7, .22, .55), p.inputs['Roughness'])
    ln(m, mix_rgb(m, map_range(m, nz.outputs['Fac'], .55, .75, 0, .6), (.82, .56, .24), (.35, .24, .1)), p.inputs['Base Color'])
    return m

GOLD = None
BEND_SIGN = -1.0            # the leaves' free ends curl back toward the open pages
INK = None

# ---------- geometry ----------
def box(name, x0, x1, y0, y1, z0, z1, mats, face_mat=None, parent=None, bevel=.005, segs=3):
    """A box; face_mat picks a material index for a face by its outward direction ('+z', '-z', ...)."""
    v = [(x0, y0, z0), (x1, y0, z0), (x1, y1, z0), (x0, y1, z0), (x0, y0, z1), (x1, y0, z1), (x1, y1, z1), (x0, y1, z1)]
    f = [(0, 3, 2, 1), (4, 5, 6, 7), (0, 1, 5, 4), (1, 2, 6, 5), (2, 3, 7, 6), (3, 0, 4, 7)]
    dirs = ['-z', '+z', '-y', '+x', '+y', '-x']
    o = mesh_from(name, v, f)
    for mm in mats: o.data.materials.append(mm)
    if face_mat:
        for i, poly in enumerate(o.data.polygons):
            poly.material_index = face_mat.get(dirs[i], 0)
    if bevel:
        modifier(o, 'BEVEL', width=bevel, segments=segs, limit_method='ANGLE', harden_normals=False)
    if parent: o.parent = parent
    smooth(o, 35)
    return o

def shell(name, a_out, R, zc, y0, y1, thk, mats, parent=None, n=28, bevel=.003):
    """A rounded spine: half an ellipse in x/z, run along y, hollow (thk thick)."""
    vs, fs = [], []
    ts = [-math.pi / 2 + math.pi * i / n for i in range(n + 1)]
    a_in, R_in = max(a_out - thk, .004), R - thk
    for y in (y0, y1):
        for t in ts:
            vs.append((-a_out * math.cos(t), y, zc + R * math.sin(t)))
        for t in ts:
            vs.append((-a_in * math.cos(t), y, zc + R_in * math.sin(t)))
    N = n + 1
    O0, I0, O1, I1 = 0, N, 2 * N, 3 * N
    for i in range(n):
        fs.append((O0 + i, O0 + i + 1, O1 + i + 1, O1 + i))           # outside
        fs.append((I0 + i, I1 + i, I1 + i + 1, I0 + i + 1))           # inside
        fs.append((O0 + i, I0 + i, I0 + i + 1, O0 + i + 1))           # end y0
        fs.append((O1 + i, O1 + i + 1, I1 + i + 1, I1 + i))           # end y1
    fs.append((O0, O1, I1, I0)); fs.append((O0 + n, I0 + n, I1 + n, O1 + n))
    o = mesh_from(name, vs, fs)
    for mm in mats: o.data.materials.append(mm)
    if bevel: modifier(o, 'BEVEL', width=bevel, segments=2, limit_method='ANGLE')
    if parent: o.parent = parent
    smooth(o, 50)
    return o

def corner(name, x, y, sx, sy, z0, z1, c, m, parent):
    """A brass corner cap: a little triangular prism wrapped over a board's corner."""
    e = .004
    pts = [(x + sx * e, y + sy * e), (x - sx * c, y + sy * e), (x + sx * e, y - sy * c)]
    v = [(px, py, z0 - e) for px, py in pts] + [(px, py, z1 + e) for px, py in pts]
    f = [(0, 2, 1) if sx * sy > 0 else (0, 1, 2), (3, 4, 5) if sx * sy > 0 else (3, 5, 4), (0, 1, 4, 3), (1, 2, 5, 4), (2, 0, 3, 5)]
    o = mesh_from(name, v, f)
    # make normals consistent whichever corner it is
    bm = bmesh.new(); bm.from_mesh(o.data); bmesh.ops.recalc_face_normals(bm, faces=bm.faces); bm.to_mesh(o.data); bm.free()
    o.data.materials.append(m)
    modifier(o, 'BEVEL', width=.0025, segments=2, limit_method='ANGLE')
    o.parent = parent
    smooth(o, 30)
    return o

def orient(o, X, Z, loc, parent=None):
    X = Vector(X).normalized(); Z = Vector(Z).normalized(); Y = Z.cross(X)
    mtx = Matrix((X, Y, Z)).transposed().to_4x4(); mtx.translation = Vector(loc)
    if parent: o.parent = parent
    o.matrix_basis = mtx
    return o

def stamp(name, body, size, X, Z, loc, parent, m, font='caps', fit=None, depth=.0016):
    t = text_mesh(name, body, font=font, size=size, depth=depth, bevel=.0003)
    if fit and t.dimensions.x > fit:
        s = fit / t.dimensions.x
        t.data.transform(Matrix.Scale(s, 4))
    assign(t, m)
    return orient(t, X, Z, loc, parent)

def strip(name, p0, p1, w, h, z, m, parent):
    """A thin raised gold rule from p0 to p1 (x, y) at height z."""
    (x0, y0), (x1, y1) = p0, p1
    d = Vector((x1 - x0, y1 - y0, 0)); L = d.length; d.normalize(); s = Vector((-d.y, d.x, 0)) * (w / 2)
    a, b = Vector((x0, y0, z)) - d * (w / 2), Vector((x1, y1, z)) + d * (w / 2)
    v = [a - s, b - s, b + s, a + s]
    v = v + [p + Vector((0, 0, h)) for p in v]
    f = [(0, 3, 2, 1), (4, 5, 6, 7), (0, 1, 5, 4), (1, 2, 6, 5), (2, 3, 7, 6), (3, 0, 4, 7)]
    o = mesh_from(name, [tuple(p) for p in v], f)
    o.data.materials.append(m); o.parent = parent
    return o

def star(name, r1, r2, pts, h, loc, m, parent):
    """A small faceted star (for the cover and the title page), raised in the middle like a stamped boss."""
    v = [(0, 0, h)]
    for i in range(pts * 2):
        a = math.pi * i / pts + math.pi / 2
        r = r1 if i % 2 == 0 else r2
        v.append((r * math.cos(a), r * math.sin(a), 0))
    f = [(0, 1 + i, 1 + (i + 1) % (pts * 2)) for i in range(pts * 2)]
    o = mesh_from(name, v, f)
    o.data.materials.append(m); o.parent = parent; o.location = loc
    return o

# ---------- a book ----------
B = .022            # board thickness
SQ = .028           # how far the boards stand proud of the pages

def make_book(name, W, D, T, base, dark, spine_title, cover=None, openable=False):
    root = empty(name)
    board_m = leather(name + ' board', base, dark, wear=(W + .02, D))
    spine_m = leather(name + ' spine', base, dark)
    endp = marbled(name + ' endpaper')
    pages = paper(name + ' page top')
    parts = {'root': root}
    # the bottom board
    box(name + ' back board', 0, W, -D / 2, D / 2, 0, B, [board_m, endp], {'+z': 1}, root)
    # the top board, hinged at the spine so it can open
    hinge = empty(name + ' hinge', (0, 0, T - B / 2), root)
    top = box(name + ' front board', 0, W, -D / 2, D / 2, -B / 2, B / 2, [board_m, endp], {'-z': 1}, hinge)
    parts['hinge'] = hinge
    # the page block: gilt on the three outer edges, paper on top
    box(name + ' pages', .012, W - SQ, -D / 2 + SQ, D / 2 - SQ, B, T - B - .007, [gilt(name + ' gilt'), pages], {'+z': 1}, root, bevel=.002, segs=2)
    # the rounded spine with raised bands and gold fillets
    a, R, zc = .075, T / 2, T / 2
    shell(name + ' spine', a, R, zc, -D / 2, D / 2, .02, [spine_m], root)
    bands = [D / 2 - .13, D / 2 - .33, -(D / 2 - .33), -(D / 2 - .13)]
    for i, y in enumerate(bands):
        shell(f'{name} band {i}', a + .012, R + .006, zc, y - .022, y + .022, .03, [spine_m], root, n=24, bevel=.008)
        for s in (-1, 1):
            shell(f'{name} fillet {i}{s}', a + .0025, R + .0015, zc, y + s * .042 - .0025, y + s * .042 + .0025, .01, [GOLD], root, n=24, bevel=0)
    # little gold stars between the end bands
    for i, y in enumerate((D / 2 - .23, -(D / 2 - .23))):
        st = star(f'{name} spine star {i}', .028, .011, 4, .006, (0, 0, 0), GOLD, root)
        orient(st, (0, -1, 0), (-1, 0, 0), (-a - .001, y, zc), root)
    stamp(name + ' spine title', spine_title, .056, (0, -1, 0), (-1, 0, 0), (-a - .0015, 0, zc), root, GOLD, fit=(D / 2 - .4) * 2)
    # brass corners on the fore-edge
    bm = brass(name + ' brass')
    for sy in (-1, 1):
        corner(f'{name} corner b{sy}', W, sy * D / 2, 1, sy, 0, B, .13, bm, root)
        corner(f'{name} corner t{sy}', W, sy * D / 2, 1, sy, -B / 2, B / 2, .13, bm, top)
    if cover:
        cover(name, W, D, top)
    parts['top'] = top
    if openable:
        parts['pages_z'] = T - B - .007
    return parts

def charms_cover(name, W, D, top):
    """The top book's cover: a double gold rule, corner stars, a stamped star and the title."""
    z = B / 2
    for inset, w in ((.07, .007), (.088, .0035)):
        x0, x1, y0, y1 = inset, W - inset, -D / 2 + inset, D / 2 - inset
        for i, (p, q) in enumerate((((x0, y0), (x1, y0)), ((x1, y0), (x1, y1)), ((x1, y1), (x0, y1)), ((x0, y1), (x0, y0)))):
            strip(f'{name} rule {inset} {i}', p, q, w, .0016, z, GOLD, top)
    for cx in (.07, W - .07):
        for cy in (-D / 2 + .07, D / 2 - .07):
            star(f'{name} corner star {cx}{cy}', .034, .012, 4, .007, (cx, cy, z), GOLD, top)
    cx = W / 2 + .02
    star(name + ' boss', .1, .042, 8, .007, (cx, -.02, z), GOLD, top)
    stamp(name + ' cover 1', 'A FIRST BOOK', .085, (1, 0, 0), (0, 0, 1), (cx, .44, z + .001), top, GOLD, fit=W - .3)
    stamp(name + ' cover 2', 'OF CHARMS', .085, (1, 0, 0), (0, 0, 1), (cx, .3, z + .001), top, GOLD, fit=W - .3)
    stamp(name + ' cover 3', 'EMBERWYCK ACADEMY', .038, (1, 0, 0), (0, 0, 1), (cx, -.47, z + .001), top, GOLD, fit=W - .34)

def title_page(name, W, z, root):
    """What the open book shows: its title page, printed in brown-black ink."""
    cx = .012 + (W - SQ - .012) / 2 + .01
    stamp(name + ' tp 1', 'A FIRST BOOK', .07, (1, 0, 0), (0, 0, 1), (cx, .36, z), root, INK, fit=W - .34, depth=.0004)
    stamp(name + ' tp 2', 'OF CHARMS', .07, (1, 0, 0), (0, 0, 1), (cx, .24, z), root, INK, fit=W - .34, depth=.0004)
    strip(name + ' tp rule', (cx - .16, .14), (cx + .16, .14), .003, .0004, z - .0002, INK, root)
    stamp(name + ' tp 3', 'being the wand-work every first year', .034, (1, 0, 0), (0, 0, 1), (cx, .06, z), root, INK, font='serif', fit=W - .32, depth=.0004)
    stamp(name + ' tp 4', 'should know by the Midwinter Feast', .034, (1, 0, 0), (0, 0, 1), (cx, .005, z), root, INK, font='serif', fit=W - .32, depth=.0004)
    star(name + ' tp star', .05, .018, 6, .0008, (cx, -.17, z - .0002), INK, root)
    stamp(name + ' tp 5', 'Professor Isolde Marrowmere', .036, (1, 0, 0), (0, 0, 1), (cx, -.34, z), root, INK, font='serif', fit=W - .34, depth=.0004)
    stamp(name + ' tp 6', 'EMBERWYCK  ·  LANTERN ROW PRESS', .026, (1, 0, 0), (0, 0, 1), (cx, -.52, z), root, INK, fit=W - .36, depth=.0004)

def page_leaf(name, W, D, z, root, paper_m, x0=.02):
    hinge = empty(name + ' hinge', (x0, 0, z), root)
    L = W - SQ - x0 - .004
    nx, ny = 24, 2
    vs = [(L * i / nx, -D / 2 + SQ + .006 + (D - 2 * SQ - .012) * j / ny, 0) for j in range(ny + 1) for i in range(nx + 1)]
    fs = [(j * (nx + 1) + i, j * (nx + 1) + i + 1, (j + 1) * (nx + 1) + i + 1, (j + 1) * (nx + 1) + i) for j in range(ny) for i in range(nx)]
    o = mesh_from(name, vs, fs)
    o.data.materials.append(paper_m)
    o.parent = hinge
    modifier(o, 'SOLIDIFY', thickness=.0012, offset=0)
    # bend along the page's width (x), about an axis running down the spine (y): the modifier bends about
    # its origin's z, so the origin is an empty turned a quarter so its z lies along the spine
    axis = empty(name + ' bend axis', (0, 0, 0), o); axis.rotation_euler = (math.radians(90), 0, 0)
    bend = modifier(o, 'SIMPLE_DEFORM', deform_method='BEND', deform_axis='Z', angle=0.0, origin=axis)
    smooth(o, 60)
    return hinge, o, bend

def ribbon(name, pts, w, m, parent):
    """A satin ribbon bookmark along a path (book-local), cut into a swallowtail at the end."""
    vs, fs = [], []
    side = Vector((1, 0, 0)) * (w / 2)
    for i, p in enumerate(pts):
        p = Vector(p)
        vs += [tuple(p - side), tuple(p + side)]
        if i: fs.append((2 * i - 2, 2 * i - 1, 2 * i + 1, 2 * i))
    end = Vector(pts[-1]); prev = Vector(pts[-2]); d = (prev - end).normalized()
    notch = end + d * .03
    vs.append(tuple(notch)); k = len(vs) - 1
    n = len(pts) - 1
    # swallowtail: replace the last quad with two triangles meeting at the notch
    fs[-1] = (2 * n - 2, 2 * n - 1, k)
    fs.append((2 * n - 1, 2 * n + 1, k)); fs.append((2 * n, 2 * n - 2, k))
    o = mesh_from(name, vs, fs)
    o.data.materials.append(m)
    modifier(o, 'SOLIDIFY', thickness=.0018, offset=0)
    modifier(o, 'SUBSURF', levels=1, render_levels=2)
    o.parent = parent
    smooth(o, 80)
    return o

# ---------- the scene ----------
def build():
    global GOLD, INK
    reset()
    GOLD = mat('Gold leaf', (1.0, .74, .34), .24, 1.0)
    INK = mat('Ink', (.045, .03, .022), .55)

    # bottom: midnight blue, middle: forest green, top: oxblood (the one that opens)
    W1, D1, T1 = 1.34, 1.86, .32
    W2, D2, T2 = 1.24, 1.74, .27
    W3, D3, T3 = 1.12, 1.52, .25
    blue = make_book('Defence', W1, D1, T1, (.012, .026, .11), (.006, .012, .05), 'THE DEFENSIVE ARTS')
    green = make_book('Potions', W2, D2, T2, (.012, .075, .03), (.006, .03, .014), 'POTIONS FOR THE PATIENT')
    red = make_book('Charms', W3, D3, T3, (.17, .012, .016), (.07, .005, .008), 'A FIRST BOOK OF CHARMS', cover=charms_cover, openable=True)

    # the open book's pages: the title page under four leaves that riffle over
    pz = red['pages_z']
    title_page('Charms', W3, pz + .0003, red['root'])
    leaf_m = paper('Leaf', (.82, .67, .43), printed=True)
    leaves = []
    for i in range(4):
        h, o, bend = page_leaf(f'Charms leaf {i}', W3, D3, pz + .0016 + (3 - i) * .0014, red['root'], leaf_m, x0=.018)
        leaves.append((h, bend))
    satin = mat('Satin ribbon', (.36, .008, .022), .3, 0.0, sheen=.6, specular_ior_level=.6)
    rp = [(.78, -.25, pz - .004), (.78, -D3 / 2 + .05, pz - .003), (.785, -D3 / 2 + .005, pz - .012), (.79, -D3 / 2 - .012, pz - .05),
          (.795, -D3 / 2 - .02, pz - .13), (.8, -D3 / 2 - .016, pz - .22), (.81, -D3 / 2 - .004, pz - .29)]
    ribbon('Charms ribbon', rp, .042, satin, red['root'])

    # where each book comes to rest: the lower two turned so their spines face us; the top one square on, spine left
    rest = {
        'blue': ((.02, -W1 / 2 + .02, 0), (0, 0, 90 + 3.5)),
        'green': ((-.05, -W2 / 2 + .05, T1), (0, 0, 90 - 4.0)),
        'red': ((-W3 / 2 + .06, .12, T1 + T2), (0, 0, -6.0)),
    }
    books = {'blue': blue, 'green': green, 'red': red}
    timing = {'blue': (2, 26), 'green': (15, 39), 'red': (28, 54)}
    drift = {'blue': (-.35, .25, 1.15, 14, -10, 40), 'green': (.4, .1, 1.0, -12, 8, -35), 'red': (-.2, -.3, 1.05, 10, 14, -30)}
    for k, b in books.items():
        r = b['root']; (loc, rot) = rest[k]; t0, t1 = timing[k]; dx, dy, dz, rx, ry, rz = drift[k]
        loc = Vector(loc)
        key(r, 1, loc=loc + Vector((dx, dy, dz)), rot=(rx, ry, rot[2] + rz), scale=.001)
        key(r, t0, loc=loc + Vector((dx, dy, dz)), rot=(rx, ry, rot[2] + rz), scale=.001)
        key(r, t0 + 9, loc=loc + Vector((dx * .45, dy * .45, dz * .5)), rot=(rx * .6, ry * .6, rot[2] + rz * .45), scale=1.0)
        key(r, t1 - 4, loc=loc + Vector((0, 0, .05)), rot=(rx * .12, -ry * .1, rot[2] + rz * .05))
        key(r, t1, loc=loc, rot=rot)
        key(r, t1 + 3, loc=loc + Vector((0, 0, .012)), rot=(-rx * .03, ry * .03, rot[2]))
        key(r, t1 + 7, loc=loc, rot=rot, scale=1.0)
        # ease the appearance: the swell in should be quick, then a long soft fall
        for fc in r.animation_data.action.fcurves if hasattr(r.animation_data.action, 'fcurves') else []:
            for kp in fc.keyframe_points:
                kp.interpolation = 'BEZIER'

    # the cover opens by itself (a little overshoot, then rest), then the leaves riffle over after it
    h = red['hinge']
    key(h, 60, rot=(0, 0, 0))
    key(h, 63, rot=(0, -4, 0))
    key(h, 79, rot=(0, -124, 0))
    key(h, 86, rot=(0, -118, 0))
    land = [-109, -97, -85, -73]
    for i, (lh, bend) in enumerate(leaves):
        s = 66 + i * 4
        key(lh, 1, rot=(0, 0, 0)); key(lh, s, rot=(0, 0, 0))
        key(lh, s + 7, rot=(0, (land[i]) * .55, 0))
        key(lh, s + 14, rot=(0, land[i] - 2.5, 0))
        key(lh, s + 18, rot=(0, land[i], 0))
        bend.angle = 0; bend.keyframe_insert('angle', frame=s)
        sg = BEND_SIGN
        bend.angle = math.radians(-75 * sg); bend.keyframe_insert('angle', frame=s + 5)
        bend.angle = math.radians(-40 * sg); bend.keyframe_insert('angle', frame=s + 11)
        bend.angle = math.radians(58 * sg); bend.keyframe_insert('angle', frame=s + 15)
        bend.angle = math.radians((40 + 9 * i) * sg); bend.keyframe_insert('angle', frame=s + 19)

    # a warm light inside the open book, as if the pages glow with what is written on them
    gl = bpy.data.lights.new('Page glow', 'POINT'); gl.color = (1.0, .72, .38); gl.shadow_soft_size = .25
    glow = link(bpy.data.objects.new('Page glow', gl), red['root']); glow.location = (W3 * .62, 0, pz + .32)
    gl.energy = 0; gl.keyframe_insert('energy', frame=62)
    gl.energy = 20; gl.keyframe_insert('energy', frame=84)
    gl.energy = 15; gl.keyframe_insert('energy', frame=100)

    # a floor only shadows land on, so the stack sits on whatever the game shows behind it
    bpy.ops.mesh.primitive_plane_add(size=14, location=(0, 0, 0))
    floor = bpy.context.object; floor.name = 'Shadow floor'; floor.is_shadow_catcher = True

    camera((-.1, -4.55, 3.12), (-.13, .05, .74), lens=50)
    studio(center=(0, 0, .55), scale=1.35, key=.62, rim=.6, fill=.9)
    # a warm glint low on the left so the gilt edges and the gold lettering catch
    bpy.data.objects['Rim'].data.use_shadow = False
    bpy.data.objects['Fill'].data.use_shadow = False
    area_light('Glint', (-2.4, -2.2, .7), (0, 0, .4), 80, (1.0, .78, .5), size=.9)

build()
finish('books', (1, 105), (900, 900), preview_frame=105)
