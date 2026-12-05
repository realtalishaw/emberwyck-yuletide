"""Paper materials shared by the envelope (envelope.py) and the parchment still (parchment.py), so the letter that
rises out of the envelope and the parchment behind the game's letter text are the same sheet."""
import bpy
from lib import mat, nodes


def _sock(node, name, kind=None, out=False):
    socks = node.outputs if out else node.inputs
    for s in socks:
        if s.name == name and (kind is None or s.type == kind) and s.enabled:
            return s
    for s in socks:
        if s.name == name and (kind is None or s.type == kind):
            return s
    raise KeyError(name)


def _mix(n, l, blend, fac, a, b):
    m = n.new('ShaderNodeMix'); m.data_type = 'RGBA'; m.blend_type = blend
    if isinstance(fac, (int, float)): _sock(m, 'Factor', 'VALUE').default_value = fac
    else: l.new(fac, _sock(m, 'Factor', 'VALUE'))
    for s, v in (('A', a), ('B', b)):
        if isinstance(v, tuple): _sock(m, s, 'RGBA').default_value = (*v, 1)
        else: l.new(v, _sock(m, s, 'RGBA'))
    return _sock(m, 'Result', 'RGBA', out=True)


def _math(n, l, op, a, b=None, clamp=False):
    m = n.new('ShaderNodeMath'); m.operation = op; m.use_clamp = clamp
    for i, v in enumerate((a, b)):
        if v is None: continue
        if isinstance(v, (int, float)): m.inputs[i].default_value = v
        else: l.new(v, m.inputs[i])
    return m.outputs[0]


def _noise(n, l, vec, scale, detail=6.0, rough=.55, dims='3D'):
    t = n.new('ShaderNodeTexNoise'); t.noise_dimensions = dims
    t.inputs['Scale'].default_value = scale; t.inputs['Detail'].default_value = detail; t.inputs['Roughness'].default_value = rough
    l.new(vec, t.inputs['Vector'])
    return t.outputs['Fac']


def _smooth(n, l, x, lo, hi):
    r = n.new('ShaderNodeMapRange'); r.interpolation_type = 'SMOOTHSTEP'
    r.inputs['From Min'].default_value = lo; r.inputs['From Max'].default_value = hi
    l.new(x, r.inputs['Value'])
    return r.outputs['Result']


def parchment(name='Parchment', aspect=.75, light=(.96, .75, .41), mid=(.87, .57, .26), edge=(.42, .2, .05), deckle=True):
    """Aged parchment on a UV 0..1 sheet. aspect = width / height of the sheet.
    Soft mottling and fibres, a few faint stains, darker toasted edges, and (with deckle) a slightly torn edge cut
    out with transparency. The middle stays calm and light so dark ink reads on it."""
    m = mat(name, mid, .82)
    n, l, p = nodes(m)
    p.inputs['Specular IOR Level'].default_value = .25
    uv = n.new('ShaderNodeUVMap')
    sep = n.new('ShaderNodeSeparateXYZ'); l.new(uv.outputs['UV'], sep.inputs[0])
    u, v = sep.outputs['X'], sep.outputs['Y']
    # coordinates in units of the sheet's height, so the texture is not stretched on a tall sheet
    com = n.new('ShaderNodeCombineXYZ')
    l.new(_math(n, l, 'MULTIPLY', u, aspect), com.inputs['X']); l.new(v, com.inputs['Y'])
    P = com.outputs['Vector']

    # colour: broad soft mottling, finer cloudiness, faint fibres, a few pale stains
    broad = _noise(n, l, P, 2.2, 5, .55)
    cloud = _noise(n, l, P, 9.0, 8, .6)
    col = _mix(n, l, 'MIX', _smooth(n, l, broad, .32, .72), light, mid)
    col = _mix(n, l, 'MULTIPLY', _math(n, l, 'MULTIPLY', _smooth(n, l, cloud, .4, .75), .3), col, (.86, .7, .48))
    fib_v = n.new('ShaderNodeMapping'); fib_v.inputs['Scale'].default_value = (1.0, 12.0, 1.0); fib_v.inputs['Rotation'].default_value = (0, 0, .35)
    l.new(P, fib_v.inputs['Vector'])
    fib = _noise(n, l, fib_v.outputs['Vector'], 30.0, 4, .55)
    col = _mix(n, l, 'MULTIPLY', _math(n, l, 'MULTIPLY', _smooth(n, l, fib, .55, .78), .2), col, (.8, .66, .46))
    fib_w = n.new('ShaderNodeMapping'); fib_w.inputs['Scale'].default_value = (1.0, 12.0, 1.0); fib_w.inputs['Rotation'].default_value = (0, 0, 1.9)
    l.new(P, fib_w.inputs['Vector'])
    fib2 = _noise(n, l, fib_w.outputs['Vector'], 34.0, 4, .55)
    col = _mix(n, l, 'MULTIPLY', _math(n, l, 'MULTIPLY', _smooth(n, l, fib2, .58, .8), .16), col, (.8, .66, .46))
    speck = _noise(n, l, P, 320.0, 2, .5)
    col = _mix(n, l, 'MULTIPLY', _math(n, l, 'MULTIPLY', _smooth(n, l, speck, .5, .8), .1), col, (.75, .62, .45))
    stain = _noise(n, l, P, 4.5, 3, .5)
    col = _mix(n, l, 'MULTIPLY', _math(n, l, 'MULTIPLY', _smooth(n, l, stain, .63, .74), .22), col, (.86, .66, .4))

    # distance to the nearest edge, in sheet heights, roughened so the edge is not ruler-straight
    e = _math(n, l, 'MINIMUM', _math(n, l, 'MULTIPLY', u, aspect), _math(n, l, 'MULTIPLY', _math(n, l, 'SUBTRACT', 1.0, u), aspect))
    e = _math(n, l, 'MINIMUM', e, _math(n, l, 'MINIMUM', v, _math(n, l, 'SUBTRACT', 1.0, v)))
    wob = _math(n, l, 'ADD', _math(n, l, 'MULTIPLY', _math(n, l, 'SUBTRACT', _noise(n, l, P, 7.0, 4, .6), .5), .05),
                _math(n, l, 'MULTIPLY', _math(n, l, 'SUBTRACT', _noise(n, l, P, 45.0, 3, .6), .5), .012))
    er = _math(n, l, 'ADD', e, wob)
    burn = _math(n, l, 'SUBTRACT', 1.0, _smooth(n, l, er, .0, .085))
    col = _mix(n, l, 'MIX', _math(n, l, 'MULTIPLY', burn, .75), col, edge)
    l.new(col, p.inputs['Base Color'])

    # surface: fine fibre grain and a little cockling
    bump = n.new('ShaderNodeBump'); bump.inputs['Strength'].default_value = .4; bump.inputs['Distance'].default_value = .0015
    grain = _math(n, l, 'ADD', _noise(n, l, P, 90.0, 8, .65), _math(n, l, 'MULTIPLY', fib, .6))
    grain = _math(n, l, 'ADD', grain, _math(n, l, 'MULTIPLY', _noise(n, l, P, 3.0, 2, .5), 2.5))
    l.new(grain, bump.inputs['Height']); l.new(bump.outputs['Normal'], p.inputs['Normal'])

    if deckle:
        # a torn, uneven edge: transparent where the roughened edge distance drops below a hair
        ragged = _math(n, l, 'ADD', e, _math(n, l, 'MULTIPLY', _math(n, l, 'SUBTRACT', _noise(n, l, P, 38.0, 6, .7), .5), .016))
        keep = _math(n, l, 'GREATER_THAN', ragged, .006)
        out = n['Material Output']
        tr = n.new('ShaderNodeBsdfTransparent')
        mix = n.new('ShaderNodeMixShader')
        l.new(keep, mix.inputs['Fac']); l.new(tr.outputs[0], mix.inputs[1]); l.new(p.outputs[0], mix.inputs[2])
        l.new(mix.outputs[0], out.inputs['Surface'])
    return m


def envelope_paper(name='EnvelopePaper'):
    """Heavy cream laid paper: finer and paler than the parchment, with a soft pillowy sheen."""
    m = mat(name, (.86, .72, .48), .7, sheen=.15, subsurface=.06)
    n, l, p = nodes(m)
    p.inputs['Subsurface Radius'].default_value = (.02, .012, .006)
    tc = n.new('ShaderNodeTexCoord')
    P = tc.outputs['Object']
    cloud = _noise(n, l, P, 6.0, 6, .55)
    col = _mix(n, l, 'MIX', _smooth(n, l, cloud, .35, .75), (.93, .75, .45), (.85, .66, .37))
    l.new(col, p.inputs['Base Color'])
    # laid lines (the faint ribbing of good writing paper) and fibre grain
    lines = n.new('ShaderNodeTexWave'); lines.wave_type = 'BANDS'; lines.bands_direction = 'Y'
    lines.inputs['Scale'].default_value = 60.0; lines.inputs['Distortion'].default_value = .6; lines.inputs['Detail Scale'].default_value = .5
    l.new(P, lines.inputs['Vector'])
    grain = _math(n, l, 'ADD', _noise(n, l, P, 160.0, 8, .6), _math(n, l, 'MULTIPLY', lines.outputs['Fac'], .35))
    bump = n.new('ShaderNodeBump'); bump.inputs['Strength'].default_value = .18; bump.inputs['Distance'].default_value = .001
    l.new(grain, bump.inputs['Height']); l.new(bump.outputs['Normal'], p.inputs['Normal'])
    return m


def lining(name='Lining'):
    """The printed lining inside the flap: deep holly red with small gold stars."""
    m = mat(name, (.42, .02, .04), .5, sheen=.3)
    n, l, p = nodes(m)
    tc = n.new('ShaderNodeTexCoord')
    vor = n.new('ShaderNodeTexVoronoi'); vor.inputs['Scale'].default_value = 16.0; vor.inputs['Randomness'].default_value = .85
    l.new(tc.outputs['Object'], vor.inputs['Vector'])
    dot = _math(n, l, 'LESS_THAN', vor.outputs['Distance'], .14)
    l.new(_mix(n, l, 'MIX', dot, (.42, .02, .04), (1.0, .72, .3)), p.inputs['Base Color'])
    l.new(dot, p.inputs['Metallic'])
    l.new(_mix(n, l, 'MIX', dot, (.55, .55, .55), (.25, .25, .25)), p.inputs['Roughness'])
    return m
