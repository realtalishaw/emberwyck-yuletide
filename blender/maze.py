"""The finale's maze under the castle: the cold, frost-bound passages on the Longest Night, and what is in them.

Everything is made here in code and is original (no film's or game's castle, props or knight is copied; no floating
candles). The surfaces are painted with numpy as tiling height fields; the props are modelled in Blender, exported as
.glb, imported back and rendered in a dark corridor lit by a warm wand-light, so the previews show what three.js loads.

Built in the cloud with cloud.py like the other pieces (one build makes every piece, or a comma list of them):

    MODAL_PROFILE=kalosa-lookbench uvx --python 3.12 modal run blender/cloud.py::build --script maze.py --args "--piece all"
    MODAL_PROFILE=kalosa-lookbench uvx --python 3.12 modal run blender/cloud.py::render --piece maze-door --chunk 8 --samples 48
    python3 blender/maze.py --unpack            (on the Mac: plain Python, no Blender; see below)

  textures  the three tiling surfaces, 1024 square, seamless, normal maps OpenGL (green up):
              maze-wall   stone blocks with frost in the mortar; one tile = 4 m wide x 4.5 m tall (a whole corridor wall)
              maze-floor  worn flagstones dusted with snow; 4 x 4 m
              maze-vault  the ceiling: small stones between moulded ribs, a frost-star boss where they cross; 4 x 4 m
            preview out/maze-tex.blend: a corridor three cells long with a side turning, a torch on the wall
  sconce    maze-sconce.glb   iron wall torch, unlit. Origin where it meets the wall; sticks out along +Z
  brazier   maze-brazier.glb  three-legged iron brazier, 1.1 m, empty. Origin at the base centre
  door      maze-door.glb     iron-banded oak door in a stone arch filling a corridor end (4 x 4.5, 0.5 deep). Origin at
                              the floor centre of the opening, the player in front at +Z. Nodes: Frame, Door (pivot on its
                              hinge edge; rotation.y > 0 swings it away from the player), Lock (chain and padlock)
  ice       maze-ice.glb      a wall of thick cracked ice across the corridor, about 0.7 m thick. Material 'Ice'
  beam      maze-beam.glb     fallen timbers (node Beams) on rubble (node Rubble), 4 m wide, about 2.2 m high
  chamber   maze-chamber.glb  the Eternal Flame's round vaulted room: radius 7, dome 9 m, arched entrance at +Z,
                              seven plinths (tops at y = 1) in an arc of 4.2 m in front of the player,
                              the Great Lantern (node Lantern) on a pillar and dais at z = -5.4
  knight    snow-knight.glb   a knight of packed snow in rime-ice plates, 2.4 m, facing +Z. Top-level nodes Pose_idle,
                              Pose_windup, Pose_strike, Pose_stagger, Pose_fallen; emissive material 'Eyes'
            Each prop's preview is out/maze-<piece>.blend (the knight's is out/maze-knight.blend).

cloud.py only brings media/*.json home, so every file travels as base64 inside media/<file>.json (marked "maze": 1),
with the measured points beside it. `python3 blender/maze.py --unpack` writes the files into media/ (the PNG textures
become .webp with cwebp), gathers the measurements into blender/frames/maze-info.json and deletes the .json files.
`python3 blender/maze.py --swatch DIR` paints the textures on the Mac (numpy only) and writes PNGs and 2x2 tilings to DIR.

Coordinates: Blender is Z up; every prop's front (toward the player) is Blender -Y, which is glTF/three.js +Z.
A Blender point (x, y, z) is (x, z, -y) in three.js.
"""
import os, sys, math, json, base64, tempfile, subprocess, glob, time, traceback

HERE = os.path.dirname(os.path.abspath(__file__))
MEDIA = os.path.normpath(os.path.join(HERE, '..', 'media'))
import numpy as np


# =====================================================================================================
# TILING PAINT (numpy only)
# =====================================================================================================
def fade(t): return t * t * t * (t * (t * 6 - 15) + 10)

def lattice(g, u, v):
    gh, gw = g.shape
    iu = np.floor(u); iv = np.floor(v); fu = fade(u - iu); fv = fade(v - iv)
    iu = iu.astype(np.int64); iv = iv.astype(np.int64)
    u0, u1, v0, v1 = iu % gw, (iu + 1) % gw, iv % gh, (iv + 1) % gh
    a = g[v0, u0]; b = g[v0, u1]; c = g[v1, u0]; d = g[v1, u1]
    top = a + (b - a) * fu; bot = c + (d - c) * fu
    return top + (bot - top) * fv

def sstep(a, b, x):
    t = np.clip((x - a) / (b - a), 0, 1)
    return t * t * (3 - 2 * t)

def blur(h, s):
    """Gaussian blur of s pixels that wraps round (the texture tiles)."""
    H, W = h.shape[:2]
    fy = np.fft.fftfreq(H)[:, None]; fx = np.fft.fftfreq(W)[None, :]
    k = np.exp(-2 * (math.pi * s) ** 2 * (fx * fx + fy * fy))
    return np.real(np.fft.ifft2(np.fft.fft2(h) * k))

def nmap(h, MX, MY, k=1.0):
    """Tangent-space normal map (0..1, OpenGL green up; rows from the bottom) from heights in metres."""
    H, W = h.shape
    dx = (np.roll(h, -1, 1) - np.roll(h, 1, 1)) / (2 * MX / W) * k
    dy = (np.roll(h, -1, 0) - np.roll(h, 1, 0)) / (2 * MY / H) * k
    n = np.stack([-dx, -dy, np.ones_like(h)], -1)
    n /= np.linalg.norm(n, axis=-1, keepdims=True)
    return n * .5 + .5

def srgb(c):
    c = np.clip(c, 0, 1)
    return np.where(c <= .0031308, c * 12.92, 1.055 * np.power(c, 1 / 2.4) - .055)

def down(a, f):
    if f <= 1: return a
    H, W = a.shape[:2]
    return a.reshape(H // f, f, W // f, f, *a.shape[2:]).mean((1, 3))

def down_n(n, f):
    if f <= 1: return n
    v = down(n * 2 - 1, f); v /= np.linalg.norm(v, axis=-1, keepdims=True)
    return v * .5 + .5

def hsh(*a):
    s = sum(np.asarray(x, np.float64) * k for x, k in zip(a, (12.9898, 78.233, 37.719, 4.581)))
    return np.abs(np.modf(np.sin(s) * 43758.5453)[0])

def mixc(a, b, t):
    t = np.asarray(t)[..., None]
    return a * (1 - t) + np.asarray(b) * t

class Tex:
    """A square texture of N pixels covering MX by MY metres that tiles; x, y in metres, rows from the bottom."""
    def __init__(self, N, MX, MY, seed):
        self.N, self.MX, self.MY = N, MX, MY
        self.rng = np.random.default_rng(seed)
        j, i = np.meshgrid(np.arange(N), np.arange(N))
        self.x = (j + .5) / N * MX; self.y = (i + .5) / N * MY

    def noise(self, cx, cy=None, x=None, y=None):
        """Smooth value noise with cells about cx by cy metres (rounded so the tile holds whole cells)."""
        cy = cy or cx
        nx = max(1, round(self.MX / cx)); ny = max(1, round(self.MY / cy))
        g = self.rng.random((ny, nx))
        x = self.x if x is None else x; y = self.y if y is None else y
        return lattice(g, x / self.MX * nx, y / self.MY * ny)

    def fbm(self, cx, cy=None, octaves=4, gain=.5, x=None, y=None):
        cy = cy or cx; out = 0.0; amp = 1.0; tot = 0.0
        for o in range(octaves):
            out = out + amp * self.noise(cx / 2 ** o, cy / 2 ** o, x, y); tot += amp; amp *= gain
        return out / tot

    def cells(self, n, x=None, y=None, sy=1.0):
        """Worley cells from n points: F1, F2 (metres), the nearest point's index and the offset to it.
        sy > 1 stretches the cells along y."""
        x = self.x if x is None else x; y = self.y if y is None else y
        pts = self.rng.random((n, 2)) * (self.MX, self.MY)
        F1 = np.full(x.shape, 1e9); F2 = np.full(x.shape, 1e9)
        idx = np.zeros(x.shape, np.int64); ox = np.zeros(x.shape); oy = np.zeros(x.shape)
        for k, (px, py) in enumerate(pts):
            dx = (x - px + self.MX / 2) % self.MX - self.MX / 2
            dy = ((y - py + self.MY / 2) % self.MY - self.MY / 2) / sy
            d = np.sqrt(dx * dx + dy * dy)
            c = d < F1
            F2 = np.where(c, F1, np.minimum(F2, d)); F1 = np.where(c, d, F1)
            idx = np.where(c, k, idx); ox = np.where(c, dx, ox); oy = np.where(c, dy, oy)
        return F1, F2, idx, ox, oy

def ashlar(T, heights, lens, rng, warp=.04, split=0.0):
    """Courses of blocks across the tile: heights in metres summing to MY, block lengths from lens=(lo, hi), each
    course offset at random; some blocks split in two (split = chance). Per pixel: the distances to the block's four
    edges, its size and id."""
    MX, MY = T.MX, T.MY
    x = (T.x + (T.fbm(.7, .7, 3) - .5) * warp) % MX
    y = (T.y + (T.fbm(.7, .7, 3) - .5) * warp) % MY
    edges = np.concatenate([[0.0], np.cumsum(heights)]); edges[-1] = MY
    ci = np.clip(np.searchsorted(edges, y, 'right') - 1, 0, len(heights) - 1)
    out = {k: np.zeros(x.shape) for k in ('dl', 'dr', 'db', 'dt', 'w', 'h')}
    bid = np.zeros(x.shape, np.int64); nid = 0
    for c in range(len(heights)):
        m = ci == c
        L = []
        while sum(L) < MX - lens[1] * .5: L.append(rng.uniform(*lens))
        L = np.array(L) * MX / sum(L)
        r = np.concatenate([[0.0], np.cumsum(L)]); r[-1] = MX
        o = rng.uniform(0, MX)
        xr = (x[m] - o) % MX; ys = y[m]
        bi = np.clip(np.searchsorted(r, xr, 'right') - 1, 0, len(L) - 1)
        y0 = np.full(xr.shape, edges[c]); y1 = np.full(xr.shape, edges[c + 1])
        sp = np.where(rng.random(len(L)) < split, rng.uniform(.38, .62, len(L)), 0.0)
        s = sp[bi]; cut = y0 + s * (y1 - y0)
        upper = (s > 0) & (ys >= cut); lower = (s > 0) & (ys < cut)
        y0 = np.where(upper, cut, y0); y1 = np.where(lower, cut, y1)
        out['dl'][m] = xr - r[bi]; out['dr'][m] = r[bi + 1] - xr
        out['db'][m] = ys - y0; out['dt'][m] = y1 - ys
        out['w'][m] = r[bi + 1] - r[bi]; out['h'][m] = y1 - y0
        bid[m] = nid + bi * 2 + upper
        nid += 2 * len(L)
    out['id'] = bid; out['n'] = nid
    return out

def rdist(B, r):
    """Distance in from a block's edge, its corners rounded with radius r."""
    ex = np.minimum(B['dl'], B['dr']); ey = np.minimum(B['db'], B['dt'])
    c = (ex < r) & (ey < r)
    return np.where(c, r - np.hypot(r - ex, r - ey), np.minimum(ex, ey))

def frost_col(T, k=1.0):
    """Hoar frost: blue-white, grainy, with a few glints."""
    f = np.array((.55, .62, .73)) * (.72 + .4 * T.noise(.005) * T.noise(.02) + .1 * T.fbm(.1, .1, 2))[..., None]
    return f + .28 * k * sstep(.82, .92, T.noise(.0035))[..., None]

def hoar(T, amount, grain=.006):
    """Frost never lies flat like paint: break the amount up into crystals at its edges."""
    g = T.noise(grain) * .6 + T.noise(grain * 3) * .4
    return np.clip(amount * 1.25 - (1 - g) * .55 * (1 - amount), 0, 1)

def facets(T, n, slope, sy=1.0, x=None, y=None):
    """Split-stone facets: each Worley cell a little plane at its own tilt."""
    F1, F2, idx, ox, oy = T.cells(n, x=x, y=y, sy=sy)
    sl = T.rng.normal(0, slope, (n, 2))
    return sl[idx, 0] * ox + sl[idx, 1] * oy * sy, F2 - F1

def wcrack(T, n, width, warp=.04):
    """A few long wandering cracks."""
    wx = (T.fbm(.3, .3, 3) - .5) * warp; wy = (T.fbm(.3, .3, 3) - .5) * warp
    F1, F2, _, _, _ = T.cells(n, x=(T.x + wx) % T.MX, y=(T.y + wy) % T.MY)
    return 1 - sstep(0, width, F2 - F1)

def finish_tex(col, h, MX, MY, nk, extra=None):
    out = dict(col=col, h=h, alb=srgb(col), n=nmap(h, MX, MY, nk))
    if extra: out.update(extra)
    return out

# ---------- the corridor wall: 4 m wide, 4.5 m tall ----------
def tex_wall(N=1024):
    T = Tex(N, 4.0, 4.5, 11); rng = np.random.default_rng(12)
    hs = rng.uniform(.44, .66, 8); hs = hs / hs.sum() * 4.5
    B = ashlar(T, hs, (.65, 1.55), rng, .07, .05)
    R = rng.random((B['n'], 12)); I = B['id']
    d = rdist(B, .02 + .06 * R[I, 0])
    e = d - (.011 + .008 * T.fbm(.4, .4, 2))                  # in from the arris (the joint is outside, e < 0)
    bev = .03 + .035 * R[I, 1]
    q = np.clip(e / bev, 0, 1); arris = 1 - (1 - q) ** 2
    cx = B['dl'] / B['w'] - .5; cy = B['db'] / B['h'] - .5
    tilt = (R[I, 2] - .5) * .03 * cx + (R[I, 3] - .5) * .026 * cy
    bulge = .012 * sstep(0, .35, e) * (.4 + R[I, 4])
    fac, fedge = facets(T, 240, .045)                         # hand-dressed faces: broad shallow facets
    hewn = fac * .5 + (T.fbm(.4, .4, 4) - .5) * .012 + (T.fbm(.012, .012, 2) - .5) * .0012
    hewn = hewn - .0012 * (1 - sstep(0, .01, fedge))
    crack = wcrack(T, 40, .004) * (R[I, 5] < .16) * sstep(.03, .08, e)
    chip = sstep(.55, .66, T.fbm(.08, .08, 3)) * (1 - sstep(0, .11, e))
    pits = sstep(.72, .8, T.noise(.012))
    stone = .034 * arris + bulge + tilt + hewn * (.35 + .65 * q) - .03 * chip - .01 * crack - .0025 * pits
    mort = -.012 + (T.fbm(.03, .03, 3) - .5) * .008
    h = np.where(e > 0, np.maximum(stone, mort + .002), mort)
    # rime: patchy, in the joints and hollows, on the tops of the blocks, feathering out of the joints
    cav = np.clip((blur(h, 4) - h) * 60, 0, 1)
    joint = 1 - sstep(-.004, .004, e)
    top = (1 - sstep(0, .06, B['dt'])) * (e > 0)
    patch = sstep(.38, .7, T.fbm(.9, .9, 4))
    feather = sstep(.55, .78, T.fbm(.05, .05, 3)) * (1 - sstep(0, .08, e))
    frost = hoar(T, np.clip(.5 * joint + .45 * cav + .35 * top + .45 * feather, 0, 1) * patch * .9)
    h = h + frost * (.002 + .004 * T.noise(.006))
    # colour: one grey-blue stone, each block a little different
    pal = np.array([(.15, .165, .19), (.135, .152, .18), (.162, .166, .176), (.142, .157, .168), (.155, .165, .186),
                    (.125, .138, .158)])
    base = pal[(R[I, 6] * len(pal)).astype(int)] * (.84 + .3 * R[I, 7])[..., None]
    col = base * ((.74 + .52 * T.fbm(.5, .5, 5)) * (.88 + .24 * T.noise(.007)))[..., None]
    vein = (1 - sstep(0, .012, np.abs(T.fbm(.8, .8, 4) - .5))) * (R[I, 9] < .18)
    col = col + .07 * vein[..., None]
    col = col * (1 + .22 * (1 - arris) * (e > 0) + 2.5 * fac * (e > 0))[..., None]
    lich = sstep(.68, .82, T.fbm(.25, .25, 4)) * (R[I, 10] < .3)
    col = mixc(col, (.085, .095, .085), .45 * lich)
    mcol = np.array((.06, .062, .066)) * (.7 + .6 * T.fbm(.05, .05, 3))[..., None]
    col = np.where((e > 0)[..., None], col, mcol)
    col = col * (1 - .2 * sstep(.55, .8, T.fbm(.14, 1.3, 3)))[..., None]            # damp streaks
    col = col * np.where(crack > .4, .55, 1.0)[..., None]
    ao = np.clip(1 - (blur(h, 10) - h) * 22, .4, 1) * np.clip(1 - (blur(h, 40) - h) * 8, .6, 1)
    col = col * ao[..., None]
    col = mixc(col, frost_col(T), frost)
    return finish_tex(col, h, 4.0, 4.5, 1.3)

# ---------- the floor: 4 x 4 m of worn flags with snow ----------
def tex_floor(N=1024):
    T = Tex(N, 4.0, 4.0, 21); rng = np.random.default_rng(22)
    hs = rng.uniform(.75, 1.3, 4); hs = hs / hs.sum() * 4.0
    B = ashlar(T, hs, (.8, 1.7), rng, .09, .28)
    R = rng.random((B['n'], 12)); I = B['id']
    d = rdist(B, .03 + .1 * R[I, 0])
    e = d - (.009 + .009 * T.fbm(.3, .3, 3))
    bev = .05 + .06 * R[I, 1]
    q = np.clip(e / bev, 0, 1); arris = np.sin(q * math.pi / 2)
    cx = B['dl'] / B['w'] - .5; cy = B['db'] / B['h'] - .5
    tilt = (R[I, 2] - .5) * .04 * cx + (R[I, 3] - .5) * .04 * cy
    dish = -.008 * sstep(0, .5, e)
    fac, fedge = facets(T, 120, .02)
    wear = (T.fbm(.4, .4, 4) - .5) * .01 + fac * .3 + (T.fbm(.01, .01, 2) - .5) * .0008
    pits = sstep(.7, .8, T.noise(.016)) * .0035
    crack = wcrack(T, 30, .005) * (R[I, 4] < .35) * sstep(.04, .1, e)
    chip = sstep(.57, .68, T.fbm(.11, .11, 3)) * (1 - sstep(0, .15, e))
    stone = .032 * arris + tilt + dish + wear - pits - .012 * crack - .028 * chip
    grit = -.016 + (T.fbm(.02, .02, 3) - .5) * .008
    h = np.where(e > 0, np.maximum(stone, grit + .002), grit)
    # snow: drifted into some joints and hollows, a thin dusting in patches
    drift = sstep(.42, .66, T.fbm(.7, .7, 4))
    lvl = -.012 + .03 * drift
    fill = np.clip(lvl - h, 0, None)
    smask = hoar(T, sstep(0, .006, fill) * drift * .8, .008) * .85
    dust = hoar(T, sstep(.58, .8, T.fbm(.5, .5, 5)) * .65, .01)
    h2 = h + fill * smask + .002 * dust
    pal = np.array([(.115, .125, .142), (.104, .114, .132), (.128, .126, .128), (.108, .118, .124), (.12, .13, .146),
                    (.096, .104, .118)])
    base = pal[(R[I, 5] * len(pal)).astype(int)] * (.82 + .36 * R[I, 6])[..., None]
    col = base * ((.7 + .6 * T.fbm(.6, .6, 5)) * (.88 + .24 * T.noise(.006)))[..., None]
    col = col * (1 + .2 * (1 - arris) * (e > 0) + 2.0 * fac * (e > 0))[..., None]
    col = col * np.where(crack > .4, .5, 1.0)[..., None]
    icy = sstep(.62, .72, T.fbm(1.2, 1.2, 4))
    col = mixc(col * (1 - .3 * icy)[..., None], (.04, .06, .09), .25 * icy)
    gcol = np.array((.045, .048, .052)) * (.7 + .6 * T.fbm(.04, .04, 3))[..., None]
    col = np.where((e > 0)[..., None], col, gcol)
    ao = np.clip(1 - (blur(h, 8) - h) * 20, .45, 1) * np.clip(1 - (blur(h, 36) - h) * 7, .65, 1)
    col = col * ao[..., None]
    scol = np.array((.64, .69, .78)) * (.84 + .26 * T.noise(.003))[..., None] + .35 * sstep(.82, .92, T.noise(.0028))[..., None]
    col = mixc(col, scol, np.clip(.75 * smask + .65 * dust, 0, 1))
    rime = hoar(T, .5 * np.clip((blur(h, 3) - h) * 50, 0, 1) * sstep(.4, .7, T.fbm(.6, .6, 3)))
    col = mixc(col, frost_col(T, .6), rime * (1 - smask))
    return finish_tex(col, h2, 4.0, 4.0, 1.25)

# ---------- the vault: 4 x 4 m, ribs on the tile's edges and diagonals ----------
def rib_profile(d, w):
    """A moulded rib seen in section: a rounded roll with a fillet along its crest, falling to the web."""
    t = np.clip(d / w, 0, 1.5)
    roll = np.sqrt(np.clip(1 - t * t, 0, 1))
    fillet = sstep(.18, .08, t) * .1
    step = sstep(.8, .7, t) * .15
    return np.where(t < 1, .7 * roll + fillet + step, 0)

def tex_vault(N=1024):
    T = Tex(N, 4.0, 4.0, 31); rng = np.random.default_rng(32)
    u = T.x - 2 + (T.fbm(.6, .6, 3) - .5) * .02
    v = T.y - 2 + (T.fbm(.6, .6, 3) - .5) * .02
    au, av = np.abs(u), np.abs(v)
    # web: small stones in courses parallel to the rib each quarter springs from
    tb = av > au
    cc = np.where(tb, 2 - av, 2 - au)
    along = np.where(tb, u, v)
    quarter = np.where(tb, np.where(v > 0, 0, 1), np.where(u > 0, 2, 3))
    CH = .27
    k = np.floor(cc / CH)
    Lc = .4 + .3 * hsh(k, quarter, 1.0)
    a = (along + hsh(k, quarter, 2.0) * 2) / Lc
    bj = np.floor(a)
    da = np.minimum(a - bj, 1 - (a - bj)) * Lc
    fc = cc / CH - k
    dc = np.minimum(fc, 1 - fc) * CH
    rr = .015
    d = np.where((da < rr) & (dc < rr), rr - np.hypot(rr - da, rr - dc), np.minimum(da, dc))
    e = d - (.008 + .005 * T.fbm(.2, .2, 2))
    sid = hsh(k, bj, quarter)
    q = np.clip(e / .022, 0, 1)
    fac, _ = facets(T, 300, .03)
    web = (.013 * (1 - (1 - q) ** 2) + (hsh(k, bj, quarter, 3.0) - .5) * .008 + fac * .4
           + (T.fbm(.2, .2, 4) - .5) * .006 - .016 * sstep(.6, .7, T.fbm(.07, .07, 3)) * (1 - sstep(0, .05, e)))
    web = np.where(e > 0, web, -.01 + (T.fbm(.03, .03, 2) - .5) * .006)
    # ribs
    dD = np.minimum(np.abs(u - v), np.abs(u + v)) / math.sqrt(2)
    dT = np.minimum(np.abs(2 - au), np.abs(2 - av))
    rD = rib_profile(dD, .12) * .075; rT = rib_profile(dT, .18) * .09
    sD = np.hypot(u, v)
    jD = np.abs(((sD + .1) / .44) % 1 - .5) * .44
    sT = np.where(np.abs(2 - au) < np.abs(2 - av), v, u)
    jT = np.abs(((sT + 2) / .5) % 1 - .5) * .5
    rD = rD - .006 * sstep(.212, .22, jD) * (rD > 0)
    rT = rT - .006 * sstep(.242, .25, jT) * (rT > 0)
    rib = np.maximum(rD, rT) + (T.fbm(.2, .2, 4) - .5) * .004 * (np.maximum(rD, rT) > 0)
    # bosses: a frost-star where the diagonals cross, small four-point ones at the corners
    rc = np.hypot(u, v); ang = np.arctan2(v, u)
    boss = .1 * np.sqrt(np.clip(1 - (rc / .34) ** 2, 0, 1))
    star = (np.cos(8 * ang) * .5 + .5) ** 3 * sstep(.31, .2, rc) * sstep(.05, .1, rc) * .035
    boss = np.where(rc < .34, boss + star + .025 * sstep(.06, .0, rc), 0)
    rk = np.hypot(2 - au, 2 - av); ak = np.arctan2(2 - av, 2 - au)
    cboss = .095 * np.sqrt(np.clip(1 - (rk / .26) ** 2, 0, 1))
    cboss = np.where(rk < .26, cboss + (np.cos(4 * ak) * .5 + .5) ** 2 * sstep(.24, .15, rk) * .025, 0)
    h = np.maximum(np.maximum(web, rib), np.maximum(boss, cboss))
    isrib = (np.maximum(rib, np.maximum(boss, cboss)) > web + .001)
    # colour
    pal = np.array([(.12, .132, .155), (.108, .122, .145), (.135, .136, .142), (.115, .127, .134), (.104, .112, .128)])
    col = pal[(sid * len(pal)).astype(int) % len(pal)] * (.84 + .32 * hsh(bj, k, 5.0))[..., None]
    col = col * (1 + 2.5 * fac)[..., None]
    col = np.where((e > 0)[..., None], col, np.array((.055, .057, .062)))
    rcol = np.array((.18, .186, .196)) * (.85 + .3 * T.fbm(.3, .3, 4))[..., None]
    col = np.where(isrib[..., None], rcol, col)
    col = col * ((.74 + .52 * T.fbm(.4, .4, 5)) * (.88 + .24 * T.noise(.006)))[..., None]
    col = col * (1 - .38 * sstep(.55, .82, T.fbm(1.4, 1.4, 4)))[..., None]          # old torch soot
    ao = np.clip(1 - (blur(h, 6) - h) * 22, .35, 1) * np.clip(1 - (blur(h, 30) - h) * 7, .55, 1)
    col = col * ao[..., None]
    cav = np.clip((blur(h, 4) - h) * 55, 0, 1)
    patch = sstep(.35, .68, T.fbm(.8, .8, 4))
    feather = sstep(.55, .78, T.fbm(.05, .05, 3)) * (1 - sstep(0, .06, np.abs(e)))
    frost = hoar(T, np.clip(.6 * cav + .3 * (e < 0) * ~isrib + .45 * feather, 0, 1) * patch)
    h = h + frost * .003
    col = mixc(col, frost_col(T), frost)
    return finish_tex(col, h, 4.0, 4.0, 1.25)

# ---------- small surfaces for the props ----------
def tex_dressed(N=512):
    """Dressed stone for carved work (arches, plinths, ribs, rubble): no joints, broad tooled facets, frost in pores."""
    T = Tex(N, 1.0, 1.0, 41)
    fac, fe = facets(T, 60, .025)
    h = blur(fac * .5, 1.5) + (T.fbm(.3, .3, 4) - .5) * .005 + blur(T.noise(.012), 2) * .0012
    col = np.array((.16, .17, .19)) * ((.74 + .52 * T.fbm(.3, .3, 5)) * (.88 + .24 * T.noise(.004)))[..., None]
    col = col * (1 + 3 * fac)[..., None]
    col = mixc(col, (.19, .186, .182), .35 * sstep(.5, .8, T.fbm(.5, .5, 3)))
    cav = np.clip((blur(h, 3) - h) * 300, 0, 1)
    col = col * np.clip(1 - (blur(h, 6) - h) * 80, .5, 1)[..., None]
    frost = hoar(T, np.clip(.4 * cav + .4 * sstep(.55, .85, T.fbm(.18, .18, 4)), 0, 1) * .6, .004)
    col = mixc(col, frost_col(T), frost)
    return finish_tex(col, h + .0008 * frost, 1.0, 1.0, 1.4)

def tex_iron(N=512):
    """Blackened forged iron: hammer dimples, rust blooms, rime."""
    T = Tex(N, .5, .5, 51)
    F1, F2, idx, ox, oy = T.cells(90)
    h = .0012 * np.clip((F1 / .03) ** 2, 0, 1.4) + (T.fbm(.06, .06, 3) - .5) * .001
    h = blur(h, 1.2) - .0004 * sstep(.6, .7, T.fbm(.015, .015, 2))
    rust = sstep(.62, .76, T.fbm(.12, .12, 5)) * sstep(.3, .62, T.noise(.007))
    col = np.array((.045, .046, .052)) * (.7 + .6 * T.fbm(.08, .08, 4))[..., None]
    col = mixc(col, np.array((.075, .036, .02)) * (.7 + .6 * T.noise(.006))[..., None], rust * .85)
    frost = hoar(T, sstep(.55, .85, T.fbm(.1, .1, 4)) * .4, .004)
    col = mixc(col, frost_col(T, .5) * .85, frost)
    h = h + rust * .0004 * T.noise(.004) + frost * .0004
    return finish_tex(col, h, .5, .5, 1.2)

def wood_grain(T, x, y, spacing=.008):
    """Oak seen on the flat: wavering growth rings (their spacing changes) and fine fibres along y."""
    w = (T.fbm(.3, 1.0, 3, x=x, y=y) - .5) * .06 + (T.fbm(.06, .5, 2, x=x, y=y) - .5) * .012
    sp = spacing * (.6 + .8 * T.fbm(.4, 2.0, 2, x=x, y=y))
    ph = (x + w) / sp
    rings = (.5 + .5 * np.sin(ph * 2 * math.pi)) ** 2.5
    fib = T.fbm(.0025, .2, 2, x=x, y=y)
    return rings, fib

def tex_planks(N=1024):
    """Old oak planks, 0.3 m wide, running up the door; one tile = 1.2 m wide x 2.4 m tall."""
    T = Tex(N, 1.2, 2.4, 61); rng = np.random.default_rng(62)
    PW = .3
    k = np.floor(T.x / PW); px = T.x - k * PW
    seam = np.minimum(px, PW - px)
    R = rng.random((8, 6)); K = k.astype(int)
    rings, fib = wood_grain(T, T.x + R[K, 0] * 3, T.y)
    h = .0009 * rings + .0007 * fib - .005 * (1 - sstep(0, .007, seam)) - .0012 * (1 - sstep(.006, .02, seam))
    check = (1 - sstep(0, .0025, np.abs(T.fbm(.02, .7, 3) - .5))) * sstep(.62, .72, T.fbm(.5, 1.2, 2))
    h = h - .002 * check
    tone = np.array([(.105, .07, .045), (.092, .062, .04), (.115, .082, .056), (.098, .068, .048)])
    base = tone[(R[K, 1] * 4).astype(int)] * (.85 + .3 * R[K, 2])[..., None]
    col = base * (.78 + .3 * rings + .35 * (fib - .5))[..., None]
    col = col * (.85 + .3 * T.fbm(.2, .5, 4))[..., None]
    col = mixc(col, (.095, .095, .092), .28 * sstep(.4, .75, T.fbm(.3, .6, 4)))       # silvered with age
    col = col * (1 - .7 * check)[..., None]
    col = col * (1 - .65 * (1 - sstep(0, .012, seam)))[..., None]
    frost = hoar(T, sstep(.6, .88, T.fbm(.12, .25, 4)) * .32, .004)
    col = mixc(col, frost_col(T, .5), frost)
    return finish_tex(col, h, 1.2, 2.4, 1.1)

def tex_hewn(N=512):
    """Hewn oak for beams and torch handles: adze facets along the grain, checks; one tile 0.5 x 2 m."""
    T = Tex(N, .5, 2.0, 71)
    fac, fe = facets(T, 60, .04, sy=4.0)
    rings, fib = wood_grain(T, T.x, T.y, .01)
    check = (1 - sstep(0, .0035, np.abs(T.fbm(.03, .6, 3) - .5))) * sstep(.58, .7, T.fbm(.2, .8, 2))
    h = blur(fac * .4, 1.2) + .0008 * rings + .0009 * fib - .004 * check
    col = np.array((.082, .056, .037)) * (.78 + .3 * rings + .35 * (fib - .5) + 4 * fac)[..., None]
    col = col * (.8 + .4 * T.fbm(.15, .6, 4))[..., None]
    col = mixc(col, (.085, .084, .082), .3 * sstep(.4, .7, T.fbm(.3, .8, 3)))
    col = col * (1 - .7 * check)[..., None]
    col = mixc(col, frost_col(T, .5), hoar(T, sstep(.6, .88, T.fbm(.1, .3, 4)) * .32, .004))
    return finish_tex(col, h, .5, 2.0, 1.1)

def tex_snow(N=512):
    T = Tex(N, .8, .8, 81)
    F1, F2, _, _, _ = T.cells(160)
    h = (T.fbm(.3, .3, 5) - .5) * .02 + (T.fbm(.03, .03, 3) - .5) * .004 + .002 * sstep(0, .03, F2 - F1)
    col = np.array((.72, .77, .86)) * (.88 + .18 * T.fbm(.2, .2, 4))[..., None]
    cav = np.clip((blur(h, 5) - h) * 40, 0, 1)
    col = mixc(col, (.42, .52, .7), .5 * cav)
    col = col + .3 * sstep(.84, .93, T.noise(.004))[..., None]
    return finish_tex(col, h, .8, .8, 1.0)

def tex_ice(N=1024):
    """Thick old ice: broad crystal facets, a few deep cracks rimed white, fractures and bubbles inside; the deep
    cracks glow faintly (the emissive map)."""
    T = Tex(N, 1.0, 1.0, 91)
    fac, fe = facets(T, 34, .09)
    fine = 1 - sstep(0, .0025, fe)
    big = wcrack(T, 14, .004, .08)
    hair = wcrack(T, 60, .0015, .03) * sstep(.45, .65, T.fbm(.3, .3, 3))
    h = fac * .5 + (T.fbm(.25, .25, 4) - .5) * .014 - .002 * fine - .007 * big - .0015 * hair
    depth = T.fbm(.5, .5, 4)
    col = mixc(np.array((.04, .15, .3)) * np.ones(fac.shape + (3,)), (.3, .52, .7), sstep(.25, .78, depth))
    col = col * (1 + 3 * fac)[..., None]
    frac = sstep(.6, .85, T.fbm(.03, .4, 3)) * sstep(.45, .7, T.fbm(.4, .4, 3))     # streaky internal fractures
    col = mixc(col, (.55, .68, .8), .35 * frac)
    bub = sstep(.87, .94, T.noise(.005)) * sstep(.4, .6, T.fbm(.2, .2, 2))
    col = col + .22 * bub[..., None]
    col = mixc(col, (.78, .85, .92), np.clip(fine * .35 + big * .85 + hair * .5, 0, 1))
    glow = np.clip(big * 1.0 + hair * .25, 0, 1) * (.4 + .6 * T.fbm(.4, .4, 3))
    em = np.array((.16, .48, .95)) * glow[..., None]
    return finish_tex(col, h, 1.0, 1.0, 1.0, dict(emit=srgb(em)))

def tex_cloth(N=256):
    """The torch head: rags wound tight and soaked in pitch."""
    T = Tex(N, .3, .3, 101)
    yw = T.y + T.x * .25 + (T.fbm(.05, .05, 3) - .5) * .02
    band = .5 + .5 * np.sin(yw / .028 * 2 * math.pi)
    h = .003 * band ** 3 + (T.fbm(.02, .02, 3) - .5) * .0015
    col = np.array((.04, .028, .02)) * (.6 + .8 * band ** 2 + .3 * T.fbm(.04, .04, 3))[..., None]
    col = mixc(col, (.1, .075, .05), .35 * sstep(.6, .8, T.fbm(.03, .1, 3)))
    return finish_tex(col, h, .3, .3, 1.0)

def tex_rime(N=512):
    """Rime ice for the knight's plates: pale, milky blue, split into flat crystal facets, hoar in the seams."""
    T = Tex(N, .6, .6, 111)
    fac, fe = facets(T, 44, .05)
    fine = 1 - sstep(0, .0022, fe)
    h = fac * .3 + (T.fbm(.08, .08, 4) - .5) * .005 - .0012 * fine
    col = mixc(np.array((.3, .45, .62)) * np.ones(fac.shape + (3,)), (.66, .77, .88), sstep(.3, .8, T.fbm(.15, .15, 4)))
    col = col * (.88 + 2.5 * fac)[..., None]
    col = mixc(col, (.86, .91, .96), np.clip(fine * .55, 0, 1))
    col = mixc(col, frost_col(T, 1.0) * 1.25, hoar(T, sstep(.5, .8, T.fbm(.1, .1, 4)) * .5, .003))
    return finish_tex(col, h, .6, .6, 1.0)

TEXF = dict(rime=tex_rime, wall=tex_wall, floor=tex_floor, vault=tex_vault, dressed=tex_dressed, iron=tex_iron, planks=tex_planks,
            hewn=tex_hewn, snow=tex_snow, ice=tex_ice, cloth=tex_cloth)
_TX = {}
def TX(key):
    if key not in _TX:
        t0 = time.time(); _TX[key] = TEXF[key]()
        print('TEXTURE', key, round(time.time() - t0, 1), 's', flush=True)
    return _TX[key]


# =====================================================================================================
# ON THE MAC: unpack what the cloud sent, or paint swatches (no Blender)
# =====================================================================================================
def unpack(argv):
    keep = argv[argv.index('--keep') + 1] if '--keep' in argv else tempfile.mkdtemp(prefix='maze-png-')
    os.makedirs(keep, exist_ok=True)
    info_path = os.path.join(HERE, 'frames', 'maze-info.json')
    infos = json.load(open(info_path)) if os.path.exists(info_path) else {}
    for p in sorted(glob.glob(os.path.join(MEDIA, '*.json'))):
        try:
            d = json.load(open(p))
        except Exception:
            continue
        if not isinstance(d, dict) or d.get('maze') != 1: continue
        if 'b64' in d:
            name, data = d['file'], base64.b64decode(d['b64'])
            if name.endswith('.png'):
                src = os.path.join(keep, name); open(src, 'wb').write(data)
                out = os.path.join(MEDIA, name[:-4] + '.webp')
                q = ['-q', '92', '-sharp_yuv'] if name.endswith('-n.png') else ['-q', '88', '-sharp_yuv']
                subprocess.run(['cwebp', '-quiet', '-m', '6', *q, src, '-o', out], check=True)
                print(f'media/{os.path.basename(out)}  {os.path.getsize(out) / 1e3:.0f} KB')
            else:
                out = os.path.join(MEDIA, name); open(out, 'wb').write(data)
                print(f'media/{name}  {len(data) / 1e3:.0f} KB')
        if d.get('info') is not None: infos[d['file']] = d['info']
        os.remove(p)
    os.makedirs(os.path.dirname(info_path), exist_ok=True)
    json.dump(infos, open(info_path, 'w'), indent=1)
    print('PNGs kept in', keep, '; measurements in', info_path)

def swatch(argv):
    from PIL import Image
    out = argv[argv.index('--swatch') + 1]; os.makedirs(out, exist_ok=True)
    keys = argv[argv.index('--only') + 1].split(',') if '--only' in argv else list(TEXF)
    for k in keys:
        t = TX(k)
        for nm, arr in (('a', t['alb']), ('n', t['n'])) + ((('e', t['emit']),) if 'emit' in t else ()):
            img = (np.clip(arr[::-1], 0, 1) * 255 + .5).astype(np.uint8)
            Image.fromarray(img).save(os.path.join(out, f'{k}-{nm}.png'))
            Image.fromarray(np.tile(img, (2, 2, 1))).resize((img.shape[1], img.shape[0])).save(os.path.join(out, f'{k}-{nm}-2x2.png'))
        # a quick lit check: the colour shaded by a light from the upper left, through the normal map
        n = t['n'][::-1] * 2 - 1; L = np.array((-.5, .5, .7)); L /= np.linalg.norm(L)
        lit = t['alb'][::-1] * (.25 + .9 * np.clip((n * L).sum(-1), 0, 1))[..., None]
        Image.fromarray((np.clip(lit, 0, 1) * 255).astype(np.uint8)).save(os.path.join(out, f'{k}-lit.png'))
        print('swatch', k)


try:
    import bpy
except ImportError:
    bpy = None
if bpy is None:
    if '--unpack' in sys.argv: unpack(sys.argv)
    elif '--swatch' in sys.argv: swatch(sys.argv)
    else: print(__doc__)
    sys.exit(0)

# =====================================================================================================
# IN BLENDER
# =====================================================================================================
sys.path.insert(0, HERE)
from lib import *
import bmesh, random
from mathutils import Vector, Matrix, Quaternion, Euler, noise as mnoise

A = args()
PIECES = ['textures', 'sconce', 'brazier', 'door', 'ice', 'beam', 'chamber', 'knight']
WANT = PIECES if A.get('piece', 'all') in ('all', True) else str(A['piece']).split(',')
JPEG_Q = int(A.get('jpeg', 85))
X_, Y_, Z_ = Vector((1, 0, 0)), Vector((0, 1, 0)), Vector((0, 0, 1))
TMP = tempfile.gettempdir()
GLB_PATH = {}

def G3(v):
    """A Blender point as three.js/glTF (y up, the player's side +z)."""
    return [round(v[0], 3), round(v[2], 3), round(-v[1], 3)]

def ship(fname, data, info=None):
    os.makedirs(MEDIA, exist_ok=True)
    with open(os.path.join(MEDIA, fname + '.json'), 'w') as f:
        json.dump({'maze': 1, 'file': fname, 'b64': base64.b64encode(data).decode(), 'info': info}, f)

def note(fname, info):
    os.makedirs(MEDIA, exist_ok=True)
    with open(os.path.join(MEDIA, fname + '.json'), 'w') as f: json.dump({'maze': 1, 'file': fname, 'info': info}, f)

# ---------- images and materials ----------
_IMG = {}
def save_png(name, arr):
    h, w = arr.shape[:2]
    img = bpy.data.images.new(name + ' tmp', w, h, alpha=False)
    rgba = np.ones((h, w, 4), np.float32); rgba[..., :3] = np.clip(arr[..., :3], 0, 1)
    img.pixels.foreach_set(rgba.ravel()); img.update()
    path = os.path.join(TMP, name.replace(' ', '_') + '.png')
    img.filepath_raw = path; img.file_format = 'PNG'; img.save()
    bpy.data.images.remove(img)
    return path

def image(key, kind, f=1):
    """The texture `key`'s colour, normal or glow map as a packed image, shrunk by f; shared between materials."""
    k = (key, kind, f)
    if k not in _IMG:
        t = TX(key)
        arr = {'a': lambda: down(t['alb'], f), 'n': lambda: down_n(t['n'], f), 'e': lambda: down(t['emit'], f)}[kind]()
        name = f'{key}-{kind}{arr.shape[0]}'
        img = bpy.data.images.load(save_png(name, arr)); img.name = name
        if kind == 'n': img.colorspace_settings.name = 'Non-Color'
        img.pack(); _IMG[k] = img
    return _IMG[k]

def gmat(name, key=None, rough=.7, metal=0.0, nk=1.0, f=1, fn=None, col=(1, 1, 1), emit=None, ek=1.0):
    """A material laid out the way the glTF exporter reads it: colour and normal maps, plain roughness/metal."""
    m = bpy.data.materials.new(name); m.use_nodes = True
    nt = m.node_tree; p = nt.nodes['Principled BSDF']
    p.inputs['Base Color'].default_value = (*col, 1); p.inputs['Roughness'].default_value = rough
    p.inputs['Metallic'].default_value = metal
    if key:
        ti = nt.nodes.new('ShaderNodeTexImage'); ti.image = image(key, 'a', f)
        nt.links.new(ti.outputs['Color'], p.inputs['Base Color'])
        tn = nt.nodes.new('ShaderNodeTexImage'); tn.image = image(key, 'n', fn or f)
        nm = nt.nodes.new('ShaderNodeNormalMap'); nm.inputs['Strength'].default_value = nk
        nt.links.new(tn.outputs['Color'], nm.inputs['Color']); nt.links.new(nm.outputs['Normal'], p.inputs['Normal'])
        if emit == 'map':
            te = nt.nodes.new('ShaderNodeTexImage'); te.image = image(key, 'e', fn or f)
            nt.links.new(te.outputs['Color'], p.inputs['Emission Color'])
            p.inputs['Emission Strength'].default_value = ek
    if emit is not None and emit != 'map':
        p.inputs['Emission Color'].default_value = (*emit, 1); p.inputs['Emission Strength'].default_value = ek
    m.use_backface_culling = True
    return m

# ---------- geometry ----------
def TRS(loc=(0, 0, 0), rot=None, scale=1.0):
    sc = Vector((scale,) * 3) if isinstance(scale, (int, float)) else Vector(scale)
    if rot is None: q = Quaternion()
    elif isinstance(rot, Quaternion): q = rot
    else: q = Euler(rot).to_quaternion()
    return Matrix.LocRotScale(Vector(loc), q, sc)

def n3(p, f=1.0, seed=0.0, octaves=2):
    q = Vector(p) * f + Vector((seed * 7.13, seed * 3.31, seed * 5.77)); s = 0.0; a = 1.0; t = 0.0
    for i in range(octaves):
        s += a * mnoise.noise(q); t += a; a *= .5; q = q * 2.03
    return s / t

def ss(a, b, x):
    t = max(0.0, min(1.0, (x - a) / (b - a))); return t * t * (3 - 2 * t)

class Geo:
    """Vertices and faces from many parts, made into one object. Each part says which way its faces should look:
    None = a closed solid (normals recalculated), a vector or a function of the face centre = that way."""
    def __init__(self): self.V, self.F, self.MI, self.W = [], [], [], []
    def add(self, vf, mi=0, mtx=None, want=None):
        V, F = vf; b = len(self.V)
        self.V += [(mtx @ Vector(v)) if mtx is not None else Vector(v) for v in V]
        self.F += [tuple(i + b for i in f) for f in F]; self.MI += [mi] * len(F); self.W += [want] * len(F)
        return self
    def obj(self, name, mats, uv=None, sharp=40, put=True, smooth=True):
        used = sorted(set(self.MI)); remap = {m: i for i, m in enumerate(used)}
        me = bpy.data.meshes.new(name)
        me.from_pydata([tuple(v) for v in self.V], [], self.F); me.update()
        for m in used: me.materials.append(mats[m])
        me.polygons.foreach_set('material_index', [remap[m] for m in self.MI])
        bm = bmesh.new(); bm.from_mesh(me); bm.faces.ensure_lookup_table()
        solids = [f for f in bm.faces if self.W[f.index] is None]
        if solids: bmesh.ops.recalc_face_normals(bm, faces=solids)
        for f in bm.faces:
            w = self.W[f.index]
            if w is None: continue
            d = w(f.calc_center_median()) if callable(w) else Vector(w)
            if f.normal.dot(d) < 0: f.normal_flip()
        bm.to_mesh(me); bm.free(); me.update()
        me.polygons.foreach_set('use_smooth', [smooth] * len(me.polygons))
        o = bpy.data.objects.new(name, me)
        if put: link(o)
        if sharp: sharpen(me, sharp)
        set_uvs(me, uv or {})
        return o

def sharpen(me, deg=40):
    bm = bmesh.new(); bm.from_mesh(me)
    for e in bm.edges:
        if len(e.link_faces) != 2 or e.calc_face_angle(0) > math.radians(deg): e.smooth = False
    bm.to_mesh(me); bm.free(); me.update()

def boxuv(c, n, t):
    tu, tv = (t, t) if isinstance(t, (int, float)) else t
    ax, ay, az = abs(n.x), abs(n.y), abs(n.z)
    if az >= ax and az >= ay: return (c.x / tu, (c.y if n.z > 0 else -c.y) / tv)
    if ax >= ay: return ((-c.y if n.x > 0 else c.y) / tu, c.z / tv)
    return ((c.x if n.y < 0 else -c.x) / tu, c.z / tv)

def set_uvs(me, spec):
    """spec: {material name: tile size in metres (box projection), (u, v) sizes, or a function (co, normal, face
    centre) -> (u, v)}; '*' for the rest."""
    uvl = me.uv_layers[0] if me.uv_layers else me.uv_layers.new(name='UVMap')
    co = [v.co.copy() for v in me.vertices]
    names = [m.name if m else '' for m in me.materials]
    lv = [0] * len(me.loops); me.loops.foreach_get('vertex_index', lv)
    out = [0.0] * (2 * len(me.loops))
    for p in me.polygons:
        s = spec.get(names[p.material_index] if names else '', spec.get('*', 1.0))
        n = p.normal; fc = p.center
        for li in p.loop_indices:
            c = co[lv[li]]
            u, v = s(c, n, fc) if callable(s) else boxuv(c, n, s)
            out[2 * li] = u; out[2 * li + 1] = v
    uvl.data.foreach_set('uv', out)

def bm_geo(bm):
    bm.verts.index_update()
    V = [v.co.copy() for v in bm.verts]; F = [tuple(v.index for v in f.verts) for f in bm.faces]
    bm.free(); return V, F

def bevel_bm(bm, w, seg=2, ang=30):
    es = [e for e in bm.edges if len(e.link_faces) == 2 and e.calc_face_angle(0) > math.radians(ang)]
    if es: bmesh.ops.bevel(bm, geom=es, offset=w, segments=seg, profile=.5, affect='EDGES', clamp_overlap=True)

def box(c, s, rot=None, bev=0.0, seg=2):
    bm = bmesh.new(); bmesh.ops.create_cube(bm, size=1.0)
    for v in bm.verts: v.co = Vector((v.co.x * s[0], v.co.y * s[1], v.co.z * s[2]))
    if bev: bevel_bm(bm, bev, seg)
    V, F = bm_geo(bm)
    M = TRS(c, rot)
    return [M @ v for v in V], F

def prism(pts, a0, a1, axis='y', bev=0.0, seg=2, ang=30):
    """A flat outline given thickness: pts are (x, z) for axis y, (y, z) for axis x, (x, y) for axis z."""
    bm = bmesh.new()
    def P(u, w, a): return (u, a, w) if axis == 'y' else ((a, u, w) if axis == 'x' else (u, w, a))
    lo = [bm.verts.new(P(u, w, a0)) for u, w in pts]; hi = [bm.verts.new(P(u, w, a1)) for u, w in pts]
    bm.faces.new(lo); bm.faces.new(hi[::-1]); n = len(pts)
    for i in range(n):
        j = (i + 1) % n; bm.faces.new((lo[i], lo[j], hi[j], hi[i]))
    bmesh.ops.recalc_face_normals(bm, faces=bm.faces[:])
    if bev: bevel_bm(bm, bev, seg, ang)
    return bm_geo(bm)

def lathe(prof, n, phase=0.0, closed=False, rfun=None):
    """A turned part round z: prof [(r, z)]; r = 0 makes a pole. closed joins the last point back to the first."""
    V, F, rows = [], [], []
    for (r, z) in prof:
        if r < 1e-6:
            rows.append([len(V)]); V.append(Vector((0, 0, z)))
        else:
            row = []
            for i in range(n):
                a = phase + 2 * math.pi * i / n
                rr = rfun(r, z, a) if rfun else r
                row.append(len(V)); V.append(Vector((rr * math.cos(a), rr * math.sin(a), z)))
            rows.append(row)
    pairs = [(j, j + 1) for j in range(len(rows) - 1)] + ([(len(rows) - 1, 0)] if closed else [])
    for ja, jb in pairs:
        A_, B_ = rows[ja], rows[jb]
        for i in range(n):
            i1 = (i + 1) % n
            if len(A_) == 1 and len(B_) == 1: continue
            if len(A_) == 1: F.append((A_[0], B_[i1], B_[i]))
            elif len(B_) == 1: F.append((A_[i], A_[i1], B_[0]))
            else: F.append((A_[i], A_[i1], B_[i1], B_[i]))
    return V, F

def tube(rings, n=12, amp=0.0, freq=8.0, seed=0.0):
    """A closed lumpy body: rings (z, rx, ry[, cx, cy]) round z, capped at both ends."""
    V, F = [], []
    for (z, rx, ry, *c) in rings:
        cx, cy = (c + [0, 0])[:2]
        for i in range(n):
            a = 2 * math.pi * i / n; d = Vector((math.cos(a), math.sin(a), 0))
            p = Vector((cx + rx * d.x, cy + ry * d.y, z))
            V.append(p + d * amp * n3(p, freq, seed))
    nr = len(rings)
    for j in range(nr - 1):
        for i in range(n):
            i1 = (i + 1) % n; F.append((j * n + i, j * n + i1, (j + 1) * n + i1, (j + 1) * n + i))
    for j, z in ((0, rings[0][0]), (nr - 1, rings[-1][0])):
        c = len(V); V.append(Vector(((rings[j][3:4] or [0])[0], (rings[j][4:5] or [0])[0], z)))
        for i in range(n): F.append((j * n + i, j * n + (i + 1) % n, c))
    return V, F

def blob(c, r, nu=12, nv=8, amp=0.0, freq=6.0, seed=0.0, flat=None):
    """An ellipsoid, lumpy if amp > 0, its bottom cut flat at z = flat (local) if given."""
    c = Vector(c); V, F = [], []
    V.append(Vector((0, 0, r[2])))
    for j in range(1, nv):
        th = math.pi * j / nv
        for i in range(nu):
            ph = 2 * math.pi * i / nu
            V.append(Vector((r[0] * math.sin(th) * math.cos(ph), r[1] * math.sin(th) * math.sin(ph), r[2] * math.cos(th))))
    V.append(Vector((0, 0, -r[2])))
    bot = len(V) - 1
    for i in range(nu):
        i1 = (i + 1) % nu; F.append((0, 1 + i, 1 + i1))
    for j in range(nv - 2):
        for i in range(nu):
            i1 = (i + 1) % nu; a = 1 + j * nu
            F.append((a + i, a + nu + i, a + nu + i1, a + i1))
    a = 1 + (nv - 2) * nu
    for i in range(nu):
        i1 = (i + 1) % nu; F.append((a + i, bot, a + i1))
    out = []
    for v in V:
        nrm = Vector((v.x / r[0] ** 2, v.y / r[1] ** 2, v.z / r[2] ** 2)).normalized()
        p = v + nrm * amp * n3(v + c, freq, seed) if amp else v.copy()
        if flat is not None and p.z < flat: p.z = flat
        out.append(p + c)
    return out, F

def shell(rings, a0=-180, a1=180, n=20, t=.02, jit=0.0, seed=0.0):
    """An armour plate: rings (z, rx, ry[, cx, cy, ridge]) swept from angle a0 to a1 (degrees; 0 = the front, -y;
    90 = +x), t thick (inward). A ridge pushes the front forward along the middle."""
    full = (a1 - a0) >= 359.9
    na = n if full else n + 1
    def P(r, a, ins):
        z, rx, ry = r[0], r[1] - ins, r[2] - ins
        cx = r[3] if len(r) > 3 else 0.0; cy = r[4] if len(r) > 4 else 0.0; rid = r[5] if len(r) > 5 else 0.0
        ar = math.radians(a)
        p = Vector((cx + rx * math.sin(ar), cy - ry * math.cos(ar), z))
        if rid: p.y -= rid * math.exp(-(ar / .32) ** 2)
        if jit: p += Vector((math.sin(ar), -math.cos(ar), 0)) * jit * n3((r[0], a * .05, 0), 3, seed)
        return p
    V = []
    for ins in (0.0, t):
        for r in rings:
            for i in range(na): V.append(P(r, a0 + (a1 - a0) * i / n, ins))
    nr = len(rings); off = nr * na; F = []
    def nx(i): return (i + 1) % na if full else i + 1
    for j in range(nr - 1):
        for i in range(n):
            a, b, c, d = j * na + i, j * na + nx(i), (j + 1) * na + nx(i), (j + 1) * na + i
            F.append((a, b, c, d)); F.append((off + d, off + c, off + b, off + a))
    for j in (0, nr - 1):
        for i in range(n):
            a, b = j * na + i, j * na + nx(i); F.append((a, b, off + b, off + a))
    if not full:
        for i in (0, n):
            for j in range(nr - 1):
                a, d = j * na + i, (j + 1) * na + i; F.append((a, d, off + d, off + a))
    return V, F

def catmull(P, n):
    P = [Vector(p) for p in P]; out = []
    ext = [P[0] + (P[0] - P[1])] + P + [P[-1] + (P[-1] - P[-2])]
    for i in range(1, len(ext) - 2):
        p0, p1, p2, p3 = ext[i - 1:i + 3]
        for k in range(n):
            t = k / n; t2 = t * t; t3 = t2 * t
            out.append(.5 * ((2 * p1) + (-p0 + p2) * t + (2 * p0 - 5 * p1 + 4 * p2 - p3) * t2 + (-p0 + 3 * p1 - 3 * p2 + p3) * t3))
    out.append(P[-1])
    return out

def circ(r, n=8, sq=1.0):
    """A round cross-section (r a number or a function of s); sq squashes it along b."""
    def f(k, s):
        R = r(s) if callable(r) else r
        return [(R * math.cos(2 * math.pi * i / n), sq * R * math.sin(2 * math.pi * i / n)) for i in range(n)]
    return f

def sweep(path, prof, closed=False, caps=True, up=None):
    """A tube along path. prof(k, s) gives the cross-section's points (a, b) at step k (s = 0..1): a along the side,
    b along the frame's normal (which starts as `up` and is carried along the path without twisting)."""
    P = [Vector(p) for p in path]; n = len(P); T = []
    for k in range(n):
        t = (P[(k + 1) % n] - P[k - 1]) if closed else (P[min(k + 1, n - 1)] - P[max(k - 1, 0)])
        T.append(t.normalized())
    ref = Vector(up) if up is not None else (Z_ if abs(T[0].z) < .9 else X_)
    N = [(ref - T[0] * ref.dot(T[0])).normalized()]
    for k in range(1, n):
        v = N[-1] - T[k] * N[-1].dot(T[k])
        N.append(v.normalized() if v.length > 1e-6 else N[-1])
    V, F = [], []; m = 0
    for k in range(n):
        B = T[k].cross(N[k]); pts = prof(k, k / max(n - 1, 1)); m = len(pts)
        for (a, b) in pts: V.append(P[k] + B * a + N[k] * b)
    for k in range(n if closed else n - 1):
        k1 = (k + 1) % n
        for i in range(m):
            i1 = (i + 1) % m; F.append((k * m + i, k * m + i1, k1 * m + i1, k1 * m + i))
    if caps and not closed:
        for k in (0, n - 1):
            c = len(V); V.append(P[k].copy())
            for i in range(m): F.append((k * m + i, k * m + (i + 1) % m, c))
    return V, F

def cone(base, d, L, r, n=6, bend=None):
    """An icicle or spike: from base along d, L long, r wide at the base."""
    d = Vector(d).normalized(); u = d.orthogonal().normalized(); w = d.cross(u)
    V, F = [], []
    for k, (s, rr) in enumerate(((-.02, r), (.45, r * .55), (.75, r * .3))):
        c = Vector(base) + d * L * s + ((Vector(bend) * L * s * s) if bend else Vector())
        for i in range(n):
            a = 2 * math.pi * i / n; V.append(c + (u * math.cos(a) + w * math.sin(a)) * rr)
    tip = Vector(base) + d * L + ((Vector(bend) * L) if bend else Vector()); V.append(tip)
    for j in range(2):
        for i in range(n):
            i1 = (i + 1) % n; F.append((j * n + i, j * n + i1, (j + 1) * n + i1, (j + 1) * n + i))
    for i in range(n): F.append((2 * n + i, 2 * n + (i + 1) % n, 3 * n))
    c = len(V); V.append(Vector(base) - d * L * .02)
    for i in range(n): F.append(((i + 1) % n, i, c))
    return V, F

def crystal(base, d, L, r, n=6, phase=0.0):
    """A hexagonal ice crystal with a pointed end."""
    d = Vector(d).normalized(); u = d.orthogonal().normalized(); w = d.cross(u)
    V, F = [], []
    for s in (-.15, .72):
        c = Vector(base) + d * L * s
        for i in range(n):
            a = phase + 2 * math.pi * i / n; V.append(c + (u * math.cos(a) + w * math.sin(a)) * r)
    V.append(Vector(base) + d * L); V.append(Vector(base) - d * L * .15)
    for i in range(n):
        i1 = (i + 1) % n
        F.append((i, i1, n + i1, n + i)); F.append((n + i, n + i1, 2 * n)); F.append((i1, i, 2 * n + 1))
    return V, F

def keys(idb, path, frames, rows, interp='CONSTANT'):
    """Key a property at many frames. rows: one tuple per frame."""
    ad = idb.animation_data or idb.animation_data_create()
    if ad.action is None: ad.action = bpy.data.actions.new(idb.name + ' keys')
    for k in range(len(rows[0])):
        fc = ad.action.fcurve_ensure_for_datablock(idb, path, index=k)
        fc.keyframe_points.add(len(frames))
        fc.keyframe_points.foreach_set('co', [c_ for f, r in zip(frames, rows) for c_ in (f, r[k])])
        for kp in fc.keyframe_points: kp.interpolation = interp
        fc.update()

# ---------- scenes, export, previews ----------
def new_scene():
    reset(); _IMG.clear()
    s = bpy.context.scene
    s.render.film_transparent = False; s.render.use_motion_blur = False
    s.cycles.samples = 64
    s.world.node_tree.nodes['Background'].inputs[0].default_value = (.35, .45, .7, 1)
    s.world.node_tree.nodes['Background'].inputs[1].default_value = .004
    return s

def glb_json(data):
    import struct
    L_, _ = struct.unpack_from('<II', data, 12)
    return json.loads(data[20:20 + L_])

def export_glb(fname, roots, info):
    """Export roots (and their children) as media/<fname>, then swap them for the imported copy, which the preview
    renders. Returns the imported objects."""
    allo = []
    def walk(o):
        allo.append(o)
        for c in o.children: walk(c)
    for o in roots: walk(o)
    for o in bpy.context.scene.objects: o.select_set(False)
    for o in allo: o.select_set(True)
    bpy.context.view_layer.objects.active = allo[0]
    path = os.path.join(TMP, fname)
    want = dict(filepath=path, export_format='GLB', use_selection=True, export_apply=False, export_yup=True,
                export_image_format='JPEG', export_jpeg_quality=JPEG_Q, export_image_quality=JPEG_Q,
                export_animations=False, export_cameras=False, export_lights=False, export_extras=False,
                export_texcoords=True, export_normals=True, export_tangents=False, export_materials='EXPORT',
                export_skins=False, export_morph=False, export_draco_mesh_compression_enable=False)
    ok = {p.identifier for p in bpy.ops.export_scene.gltf.get_rna_type().properties}
    bpy.ops.export_scene.gltf(**{k: v for k, v in want.items() if k in ok})
    data = open(path, 'rb').read()
    js = glb_json(data)
    tri = 0
    for me in js.get('meshes', []):
        for pr in me['primitives']:
            acc = js['accessors'][pr['indices']] if 'indices' in pr else js['accessors'][pr['attributes']['POSITION']]
            tri += acc['count'] // 3
    info.update(bytes=len(data), triangles=tri, meshes=len(js.get('meshes', [])),
                roots=[js['nodes'][i].get('name') for i in js['scenes'][0]['nodes']],
                materials=[m.get('name') for m in js.get('materials', [])],
                images=[[im.get('name'), js['bufferViews'][im['bufferView']]['byteLength']] for im in js.get('images', [])])
    ship(fname, data, info)
    GLB_PATH[fname] = path
    print('GLB', fname, len(data), 'bytes', tri, 'triangles', info['roots'], flush=True)
    for o in allo: bpy.data.objects.remove(o, do_unlink=True)
    before = set(bpy.data.objects)
    bpy.ops.import_scene.gltf(filepath=path)
    return [o for o in bpy.data.objects if o not in before]

def bounds(objs):
    pts = [o.matrix_world @ v.co for o in objs if o.type == 'MESH' for v in o.data.vertices]
    mn = Vector((min(p.x for p in pts), min(p.y for p in pts), min(p.z for p in pts)))
    mx = Vector((max(p.x for p in pts), max(p.y for p in pts), max(p.z for p in pts)))
    return {'min': [round(mn.x, 3), round(mn.z, 3), round(-mx.y, 3)], 'max': [round(mx.x, 3), round(mx.z, 3), round(-mn.y, 3)]}

def save(name, n, size=(1280, 720)):
    s = bpy.context.scene
    s.frame_start, s.frame_end = 1, n
    s.render.resolution_x, s.render.resolution_y = size; s.render.resolution_percentage = 100
    path = os.path.join(HERE, 'out', name + '.blend'); os.makedirs(os.path.dirname(path), exist_ok=True)
    try: bpy.ops.file.pack_all()
    except Exception as ex: print('pack_all:', ex)
    bpy.ops.wm.save_as_mainfile(filepath=path, compress=True)
    print('SAVED', path, flush=True)

def env_mats():
    got = [bpy.data.materials.get(n) for n in ('Env wall', 'Env floor', 'Env vault')]
    if all(got): return got
    return [gmat('Env wall', 'wall', .85), gmat('Env floor', 'floor', .7), gmat('Env vault', 'vault', .9)]

def wall_uv(c, n, fc): return ((c.y if abs(n.x) > abs(n.y) else c.x) / 4.0, c.z / 4.5)
def flat_uv(c, n, fc): return (c.x / 4.0, c.y / 4.0)
ENV_UV = {'Env wall': wall_uv, 'Env floor': flat_uv, 'Env vault': flat_uv}

def rect(G, mi, p0, p1, p2, p3, want):
    G.add(([Vector(p0), Vector(p1), Vector(p2), Vector(p3)], [(0, 1, 2, 3)]), mi, want=want)

def corridor(y0=-8.0, y1=8.0, back=None, ceiling=True, walls=True, gap=None, W=2.0, H=4.5, floor_x=None):
    """A plain stretch of corridor along y for the previews (not exported), with the maze's own surfaces.
    gap=(ya, yb) leaves an opening in the right-hand (+x) wall."""
    m = env_mats(); G = Geo(); fx = floor_x or (-W, W)
    rect(G, 1, (fx[0], y0, 0), (fx[1], y0, 0), (fx[1], y1, 0), (fx[0], y1, 0), Z_)
    if ceiling: rect(G, 2, (-W, y0, H), (W, y0, H), (W, y1, H), (-W, y1, H), -Z_)
    if walls:
        rect(G, 0, (-W, y0, 0), (-W, y1, 0), (-W, y1, H), (-W, y0, H), X_)
        spans = [(y0, gap[0]), (gap[1], y1)] if gap else [(y0, y1)]
        for a, b in spans: rect(G, 0, (W, a, 0), (W, b, 0), (W, b, H), (W, a, H), -X_)
    if back is not None: rect(G, 0, (-W, back, 0), (W, back, 0), (W, back, H), (-W, back, H), -Y_)
    return G.obj('Corridor', m, ENV_UV, sharp=0, smooth=False)

def rig(shots, size=(1280, 720), wand=60.0):
    """A camera that jumps between shots (one a frame) and the player's wand-light riding just below and right of it:
    a warm point light, the only light in a game shot. shot: dict(cam, at, lens, fill (0 = game look), lights={name: W})."""
    s = bpy.context.scene
    cam = bpy.data.cameras.new('Preview'); cam.clip_start = .02; cam.clip_end = 300
    co = link(bpy.data.objects.new('Preview', cam)); s.camera = co
    wl = bpy.data.lights.new('Wand light', 'POINT'); wl.color = (1.0, .74, .48); wl.shadow_soft_size = .03
    wo = link(bpy.data.objects.new('Wand light', wl))
    kl = bpy.data.lights.new('Studio key', 'AREA'); kl.size = 3.0; kl.color = (1.0, .86, .7)
    ko = link(bpy.data.objects.new('Studio key', kl))
    fl = bpy.data.lights.new('Studio fill', 'AREA'); fl.size = 5.0; fl.color = (.7, .8, 1.0)
    fo = link(bpy.data.objects.new('Studio fill', fl))
    frames = list(range(1, len(shots) + 1))
    R = {k: [] for k in ('cl', 'cr', 'ln', 'wl', 'we', 'kl', 'kr', 'ke', 'fl', 'fr', 'fe')}
    for sh in shots:
        loc = Vector(sh['cam']); tgt = Vector(sh['at']); d = tgt - loc; q = d.to_track_quat('-Z', 'Y')
        right = q @ X_; up = q @ Y_; fwd = d.normalized(); dist = d.length
        R['cl'].append(tuple(loc)); R['cr'].append(tuple(q.to_euler())); R['ln'].append((sh.get('lens', 30),))
        R['wl'].append(tuple(loc + right * .28 - up * .25 + fwd * .3)); R['we'].append((sh.get('wand', wand),))
        kp = loc - right * dist * .6 + up * dist * .7 + fwd * dist * .2
        fp = loc + right * dist * .8 - up * dist * .1
        R['kl'].append(tuple(kp)); R['kr'].append(tuple((tgt - kp).to_track_quat('-Z', 'Y').to_euler()))
        R['fl'].append(tuple(fp)); R['fr'].append(tuple((tgt - fp).to_track_quat('-Z', 'Y').to_euler()))
        f = sh.get('fill', 0.0)
        R['ke'].append((f * 60 * dist * dist,)); R['fe'].append((f * 20 * dist * dist,))
    keys(co, 'location', frames, R['cl']); keys(co, 'rotation_euler', frames, R['cr']); keys(cam, 'lens', frames, R['ln'])
    keys(wo, 'location', frames, R['wl']); keys(wl, 'energy', frames, R['we'])
    keys(ko, 'location', frames, R['kl']); keys(ko, 'rotation_euler', frames, R['kr']); keys(kl, 'energy', frames, R['ke'])
    keys(fo, 'location', frames, R['fl']); keys(fo, 'rotation_euler', frames, R['fr']); keys(fl, 'energy', frames, R['fe'])
    names = sorted({k for sh in shots for k in sh.get('lights', {})})
    for nm in names:
        l = bpy.data.lights.get(nm)
        if l: keys(l, 'energy', frames, [(sh.get('lights', {}).get(nm, 0.0),) for sh in shots])
    return len(shots)

def point(name, loc, energy, color=(1.0, .55, .22), radius=.06):
    l = bpy.data.lights.new(name, 'POINT'); l.energy = energy; l.color = color; l.shadow_soft_size = radius
    o = link(bpy.data.objects.new(name, l)); o.location = loc
    return o

def hide_keys(objs, frames, flags):
    for o in objs:
        keys(o, 'hide_render', frames, [(float(f),) for f in flags])

# =====================================================================================================
# THE SURFACES
# =====================================================================================================
def piece_textures():
    for key, fname, tile in (('wall', 'maze-wall', [4, 4.5]), ('floor', 'maze-floor', [4, 4]), ('vault', 'maze-vault', [4, 4])):
        t = TX(key)
        ship(fname + '.png', open(save_png(fname, t['alb']), 'rb').read(), {'tile_m': tile, 'px': 1024})
        ship(fname + '-n.png', open(save_png(fname + '-n', t['n']), 'rb').read(), {'tile_m': tile, 'normal': 'OpenGL, green up'})
    new_scene()
    # three cells straight on, a turning off to the right in the third, a torch on the left wall there
    corridor(-4.0, 12.0, back=12.0, gap=(4.0, 8.0))
    m = env_mats(); G = Geo()
    rect(G, 1, (2, 4, 0), (10, 4, 0), (10, 8, 0), (2, 8, 0), Z_)
    rect(G, 2, (2, 4, 4.5), (10, 4, 4.5), (10, 8, 4.5), (2, 8, 4.5), -Z_)
    rect(G, 0, (2, 4, 0), (10, 4, 0), (10, 4, 4.5), (2, 4, 4.5), Y_)
    rect(G, 0, (2, 8, 0), (10, 8, 0), (10, 8, 4.5), (2, 8, 4.5), -Y_)
    rect(G, 0, (10, 4, 0), (10, 8, 0), (10, 8, 4.5), (10, 4, 4.5), -X_)
    G.obj('Turning', m, ENV_UV, sharp=0, smooth=False)
    point('Torch', (-1.7, 6.0, 2.45), 70, radius=.08)
    point('Far torch', (9.7, 6.0, 2.4), 40, radius=.08)
    n = rig([dict(cam=(0, -3.0, 1.65), at=(0, 8, 1.4), lens=22),
             dict(cam=(.4, 2.6, 1.65), at=(4, 6.2, 1.3), lens=22),
             dict(cam=(-.7, 5.1, 1.6), at=(-2, 5.7, 1.4), lens=35),
             dict(cam=(0, 1.0, 1.65), at=(0, 3.4, 0), lens=28),
             dict(cam=(0, 1.0, 1.55), at=(0, 4.6, 4.5), lens=20),
             dict(cam=(0, -3.0, 1.65), at=(0, 8, 1.4), lens=22, fill=.6)])
    save('maze-tex', n)

# =====================================================================================================
# THE WALL TORCH
# =====================================================================================================
def piece_sconce():
    new_scene()
    mats = [gmat('Iron', 'iron', .5, .35, f=2), gmat('Torch handle', 'hewn', .75, f=2), gmat('Torch head', 'cloth', .5)]
    G = Geo()
    half = [(0, .25), (.028, .2), (.05, .15), (.07, .1), (.05, .05), (.075, 0), (.05, -.05), (.07, -.1), (.05, -.15),
            (.028, -.2), (0, -.245)]
    plate = half + [(-x, z) for (x, z) in reversed(half[1:-1])]
    G.add(prism(plate, -.016, 0.0, 'y', bev=.004), 0)
    rivet = lathe([(0, 0), (.013, 0), (.012, .005), (.007, .009), (0, .011)], 10)
    for (x, z) in ((0, .17), (0, -.17), (.045, 0), (-.045, 0)):
        G.add(rivet, 0, mtx=TRS((x, -.016, z), (math.pi / 2, 0, 0)))
    C = Vector((0, -.33, .1)); ax = Vector((0, -.38, 1)).normalized()      # the collar; the torch leans out
    arm = catmull([(0, -.012, -.06), (0, -.1, -.072), (0, -.21, -.04), (0, -.29, .03), C - ax * .035], 6)
    G.add(sweep(arm, circ(lambda s: .014 - .004 * s, 8, .8), up=X_), 0)
    strut = catmull([(0, -.012, -.19), (0, -.08, -.17), (0, -.15, -.11), (0, -.2, -.05)], 6)
    G.add(sweep(strut, circ(.009, 8), up=X_), 0)
    cc = Vector((0, -.25, -.12))
    curl = [cc + Vector((0, (.05 - .0085 * t) * math.sin(t), (.05 - .0085 * t) * math.cos(t))) for t in np.linspace(0, 4.6, 26)]
    G.add(sweep(curl, circ(lambda s: .008 - .004 * s, 6), up=X_), 0)
    q = Z_.rotation_difference(ax)
    G.add(lathe([(.029, -.035), (.046, -.035), (.05, -.01), (.047, .03), (.03, .036)], 16, closed=True), 0, mtx=TRS(C, q))
    G.add(lathe([(.03, -.075), (.04, -.075), (.04, -.06), (.03, -.06)], 12, closed=True), 0, mtx=TRS(C, q))
    G.add(lathe([(0, -.26), (.019, -.26), (.022, -.1), (.026, .08), (.03, .2), (0, .2)], 12), 1, mtx=TRS(C, q))
    head = [(0, .17), (.034, .17), (.045, .2), (.05, .245), (.049, .29), (.04, .33), (.024, .355), (0, .36)]
    G.add(lathe(head, 14, rfun=lambda r, z, a: r * (1 + .06 * math.sin(z * 210 + a * .5))), 2, mtx=TRS(C, q))
    flame = C + ax * .37
    o = G.obj('Sconce', mats, {'Iron': .5, 'Torch handle': (.5, 2.0), 'Torch head': .3}, sharp=45)
    info = {'origin': 'the back of the wall plate, at its middle (on the wall)', 'out': '+z',
            'flame_point': G3(flame), 'torch_axis': [round(x, 3) for x in G3(ax)]}
    got = export_glb('maze-sconce.glb', [o], info)
    info['bounds'] = bounds(got)
    # preview: on a wall 1.9 m up, as the maze will hang it
    for g in got:
        if g.parent is None: g.location.z += 1.9
    corridor(-5, 0.0, back=0.002, ceiling=True, walls=True)
    fl = point('Flame', flame + Vector((0, 0, 1.9)), 0, radius=.05)
    n = rig([dict(cam=(.55, -1.25, 2.05), at=(0, -.22, 2.05), lens=35),
             dict(cam=(.55, -1.25, 2.05), at=(0, -.22, 2.05), lens=35, lights={'Flame': 45}),
             dict(cam=(1.1, -.45, 2.0), at=(0, -.2, 2.0), lens=40, fill=.7),
             dict(cam=(0, -3.6, 1.65), at=(0, 0, 1.9), lens=30, lights={'Flame': 45})])
    save('maze-sconce', n)

# =====================================================================================================
# THE BRAZIER
# =====================================================================================================
def piece_brazier():
    new_scene()
    mats = [gmat('Iron', 'iron', .5, .35)]
    G = Geo()
    bowl = [(0, .8), (.1, .808), (.2, .84), (.28, .9), (.33, .97), (.355, 1.035), (.362, 1.055), (.347, 1.062),
            (.326, 1.0), (.272, .932), (.182, .882), (.08, .864), (0, .86)]
    G.add(lathe(bowl, 36), 0)
    G.add(sweep([Vector((.36 * math.cos(a), .36 * math.sin(a), 1.058)) for a in np.linspace(0, 2 * math.pi, 49)[:-1]],
                circ(.013, 8), closed=True, up=Z_), 0)
    for k in range(12):                                 # a crown of little frost-points round the rim
        a = 2 * math.pi * (k + .5) / 12; u = Vector((math.cos(a), math.sin(a), 0))
        G.add(cone(u * .36 + Vector((0, 0, 1.06)), u * .35 + Z_, .055, .014, 4), 0)
    G.add(lathe([(0, .69), (.05, .69), (.068, .73), (.05, .77), (.075, .805), (0, .805)], 14), 0)
    path_rz = [(.25, .93), (.29, .86), (.26, .7), (.205, .52), (.2, .36), (.25, .2), (.33, .07), (.4, .03), (.45, .035),
               (.47, .075), (.445, .1), (.42, .08)]
    legs_r_at = None
    for k in range(3):
        a = math.pi / 2 + 2 * math.pi * k / 3; u = Vector((math.cos(a), math.sin(a), 0))
        pts = catmull([u * r + Vector((0, 0, z)) for r, z in path_rz], 5)
        G.add(sweep(pts, circ(lambda s: .021 - .01 * s, 8), up=Vector((-u.y, u.x, 0))), 0)
        G.add(blob(u * .4 + Vector((0, 0, .012)), (.05, .05, .014), 10, 5), 0)
    G.add(sweep([Vector((.203 * math.cos(a), .203 * math.sin(a), .45)) for a in np.linspace(0, 2 * math.pi, 37)[:-1]],
                circ(.012, 8), closed=True, up=Z_), 0)
    o = G.obj('Brazier', mats, {'Iron': .5}, sharp=45)
    info = {'origin': 'base centre, on the floor', 'height': 1.11, 'bowl_top_centre': G3((0, 0, 1.055)),
            'bowl_inner_floor': G3((0, 0, .86)), 'bowl_rim_radius': .36, 'feet_radius': .47}
    got = export_glb('maze-brazier.glb', [o], info)
    info['bounds'] = bounds(got)
    corridor(-5, 3, back=2.6)
    point('Fire', (0, 0, 1.2), 0, radius=.15)
    n = rig([dict(cam=(0, -2.7, 1.65), at=(0, 0, .75), lens=35),
             dict(cam=(0, -2.7, 1.65), at=(0, 0, .75), lens=35, lights={'Fire': 160}),
             dict(cam=(1.5, -1.5, 1.35), at=(0, 0, .6), lens=35, fill=.8),
             dict(cam=(.25, -.7, 2.1), at=(0, 0, .9), lens=30, fill=.5)])
    save('maze-brazier', n)

# =====================================================================================================
# THE LOCKED DOOR
# =====================================================================================================
DW, DZS, DZA = 1.3, 2.75, 3.9          # the opening: half-width, where the arch springs, its apex
EW, EZA = 1.68, 4.32                   # the stone surround's outer edge
def arch(w, zs, za, t):
    """A pointed arch of half-width w springing at zs to an apex at za: t from -1 (left foot) through 0 (apex) to 1."""
    h = za - zs; R = (w * w + h * h) / (2 * w); c = w - R
    th = (1 - abs(t)) * math.atan2(h, R - w)
    return (math.copysign(c + R * math.cos(th), t) if t != 0 else 0.0, zs + R * math.sin(th))

def arch_z(w, zs, za, x):
    h = za - zs; R = (w * w + h * h) / (2 * w); c = w - R
    x = min(abs(x), w)
    return zs + math.sqrt(max(R * R - (x - c) ** 2, 0))

def piece_door():
    new_scene()
    mats = [gmat('Wall', 'wall', .85, fn=2), gmat('Stone', 'dressed', .8), gmat('Oak', 'planks', .7, fn=2),
            gmat('Iron', 'iron', .45, .4, f=2), gmat('Keyhole', None, .9, col=(.005, .005, .005))]
    WALL, STONE, OAK, IRON, HOLE = range(5)
    rng = random.Random(4)
    # --- the frame: the wall that closes the corridor, a surround of dressed stones round a pointed arch
    F = Geo()
    def zbot(x): return 0.0 if abs(x) >= EW else arch_z(EW, DZS, EZA, x)
    xs = sorted(set([-2.0, 2.0, -EW, EW] + [float(x) for x in np.linspace(-EW, EW, 29)]))
    for xa, xb in zip(xs[:-1], xs[1:]):
        za, zb = zbot(xa), zbot(xb)
        rect(F, WALL, (xa, -.2, za), (xb, -.2, zb), (xb, -.2, 4.5), (xa, -.2, 4.5), -Y_)
        rect(F, WALL, (xa, .25, za), (xb, .25, zb), (xb, .25, 4.5), (xa, .25, 4.5), Y_)
        rect(F, WALL, (xa, -.2, 4.5), (xb, -.2, 4.5), (xb, .25, 4.5), (xa, .25, 4.5), Z_)
    for sx in (-1, 1):
        rect(F, WALL, (sx * 2, -.2, 0), (sx * 2, .25, 0), (sx * 2, .25, 4.5), (sx * 2, -.2, 4.5), X_ * sx)
    NV = 15
    for i in range(NV):
        t0, t1 = -1 + 2 * i / NV, -1 + 2 * (i + 1) / NV
        key = i == NV // 2
        za_out = EZA + (.1 if key else 0)
        inner = [arch(DW, DZS, DZA, t) for t in np.linspace(t0, t1, 4)]
        outer = [arch(EW + (.04 if key else 0), DZS, za_out, t) for t in np.linspace(t1, t0, 4)]
        F.add(prism(inner + outer, -.25 - (.04 if key else 0), .25, 'y', bev=.014), STONE)
    z = 0.0
    for k, hq in enumerate((.56, .5, .58, .52, .59)):
        for sx in (-1, 1):
            w = (.42, .56)[(k + (sx > 0)) % 2] + rng.uniform(-.02, .02)
            x0, x1 = sorted((sx * DW, sx * (DW + w)))
            F.add(box(((x0 + x1) / 2, 0, z + hq / 2), (x1 - x0, .5, hq)), STONE)
        z += hq
    # the quoins were made as plain boxes; bevel them like the arch stones
    frame = F.obj('Frame', mats, {'Wall': lambda c, n, fc: (((c.x + 2) if n.y <= 0 else (2 - c.x)) / 4.0, c.z / 4.5), 'Stone': 1.0},
                  sharp=40)
    # --- the leaf: eight oak planks hung from the left jamb, recessed to the back of the frame
    pivot = Vector((-DW, .25, 0))
    D = Geo()
    def top(x): return arch_z(DW, DZS, DZA, x) - .025
    edges = np.linspace(-1.28, 1.28, 9)
    for xa, xb in zip(edges[:-1], edges[1:]):
        out = [(xa, .02), (xb, .02)] + [(x, top(x)) for x in np.linspace(xb, xa, 5)]
        D.add(prism(out, .13, .25, 'y', bev=.007, ang=25), OAK)
    for zc in (.5, 1.6, 2.5):                                          # ledges on the back, and braces between them
        D.add(box((0, .275, zc), (2.4, .05, .16), bev=.008), OAK)
    for za, zb in ((.5, 1.6), (1.6, 2.5)):
        p0, p1 = Vector((1.05, .275, za + .08)), Vector((-1.05, .275, zb - .08))
        D.add(box((p0 + p1) / 2, ((p1 - p0).length, .045, .13), rot=(0, -math.atan2(p1.z - p0.z, p1.x - p0.x), 0), bev=.006), OAK)
    XE = .78
    for zk in (.5, 1.6, 2.5):
        D.add(box(((-1.29 + XE) / 2, .121, zk), (XE + 1.29, .018, .085), bev=.004), IRON)
        for sgn in (1, -1):
            cc = Vector((XE, .112, zk + sgn * .085))
            sp = [cc + Vector(((.085 - .014 * t) * math.sin(t), 0, -sgn * (.085 - .014 * t) * math.cos(t))) for t in np.linspace(0, 4.9, 30)]
            D.add(sweep(sp, lambda k, s: [(-.02 + .012 * s, -.006), (.02 - .012 * s, -.006), (.02 - .012 * s, .006), (-.02 + .012 * s, .006)], up=Y_), IRON)
        for x in np.arange(-1.18, XE - .05, .17):
            D.add(blob((x, .11, zk), (.016, .012, .016), 8, 5), IRON)
        D.add(lathe([(0, -.08), (.032, -.08), (.034, .08), (0, .08)], 10), IRON, mtx=TRS((-DW + .015, .2, zk)))
    D.add(lathe([(0, 0), (.055, 0), (.05, .02), (.03, .03), (0, .034)], 14), IRON, mtx=TRS((.95, .13, 1.15), (math.pi / 2, 0, 0)))
    ring = [Vector((.95 + .085 * math.sin(a), .1 - .02 * (1 - math.cos(a)), 1.15 - .085 * (1 - math.cos(a)) - .0)) for a in np.linspace(0, 2 * math.pi, 25)[:-1]]
    D.add(sweep(ring, circ(.013, 8), closed=True, up=Y_), IRON)
    esc = [(0, .1), (.045, .04), (.035, -.06), (0, -.1), (-.035, -.06), (-.045, .04)]
    D.add(prism([(.95 + x, 1.45 + z) for x, z in esc], .118, .13, 'y', bev=.003), IRON)
    D.add(box((.95, .116, 1.44), (.014, .01, .045)), HOLE)
    D.V = [v - pivot for v in D.V]
    door = D.obj('Door', mats, {'Oak': (1.2, 2.4), 'Iron': .5, 'Keyhole': 1.0}, sharp=40)
    door.location = pivot
    # --- the lock: two staples on the jambs, a chain across the door, a padlock where the ends meet
    K = Geo(); Ych = -.12
    for sx in (-1, 1):
        K.add(box((sx * (DW - .006), Ych, 1.25), (.012, .07, .17), bev=.003), IRON)
        st = catmull([(sx * DW, Ych, 1.205), (sx * (DW - .07), Ych, 1.2), (sx * (DW - .09), Ych, 1.25), (sx * (DW - .07), Ych, 1.3), (sx * DW, Ych, 1.295)], 4)
        K.add(sweep(st, circ(.011, 8)), IRON)
    shackle_top = Vector((0, Ych, 1.065))
    def chain(a, b, sag, phase):
        a, b = Vector(a), Vector(b)
        pts = [a.lerp(b, s) - Vector((0, 0, sag * 4 * s * (1 - s))) for s in np.linspace(0, 1, 60)]
        L = sum((pts[i + 1] - pts[i]).length for i in range(59)); pitch = .082
        cum = [0.0]
        for i in range(59): cum.append(cum[-1] + (pts[i + 1] - pts[i]).length)
        for k in range(int(L / pitch)):
            s = (k + .5) * pitch; i = min(np.searchsorted(cum, s) - 1, 58); i = max(i, 0)
            f = (s - cum[i]) / max(cum[i + 1] - cum[i], 1e-9); c = pts[i].lerp(pts[i + 1], f)
            t = (pts[i + 1] - pts[i]).normalized()
            side = Y_ if (k + phase) % 2 == 0 else t.cross(Y_).normalized()
            side = (side - t * side.dot(t)).normalized()
            loop = []
            for j in range(16):
                ang = 2 * math.pi * j / 16
                loop.append(c + t * (.028 * math.cos(ang) + math.copysign(.02, math.cos(ang))) + side * .022 * math.sin(ang))
            K.add(sweep(loop, circ(.0085, 6), closed=True, up=side.cross(t)), IRON)
    chain((-DW + .08, Ych, 1.25), shackle_top, .1, 0)
    chain((DW - .08, Ych, 1.25), shackle_top, .1, 1)
    K.add(box((0, Ych, .9), (.17, .07, .19), bev=.022, seg=3), IRON)
    K.add(sweep([Vector((.055 * math.cos(a), Ych, .985 + .06 * math.sin(a))) for a in np.linspace(0, math.pi, 14)], circ(.013, 8)), IRON)
    K.add(box((0, Ych - .036, .875), (.012, .006, .04)), HOLE)
    for x in (-.06, .06):
        K.add(blob((x, Ych - .036, .97), (.01, .006, .01), 6, 4), IRON)
    lock = K.obj('Lock', mats, {'Iron': .5, 'Keyhole': 1.0}, sharp=40)
    info = {'origin': 'floor centre of the opening; the player in front at +z',
            'frame': {'width': 4.0, 'height': 4.5, 'depth': [-0.25, 0.25]},
            'opening': {'half_width': DW, 'spring_y': DZS, 'apex_y': DZA, 'leaf_back_z': -0.25, 'leaf_front_z': -0.13},
            'door_hinge': G3(pivot), 'hinge_axis': 'vertical (three.js y); rotation.y = +angle swings the leaf away from the player (toward -z)',
            'lock_centre': G3((0, Ych, 1.1)), 'nodes': ['Frame', 'Door', 'Lock']}
    got = export_glb('maze-door.glb', [frame, door, lock], info)
    info['bounds'] = bounds(got)
    corridor(-6, 6)
    dobj = next(o for o in got if o.name.startswith('Door')); lobj = [o for o in got if o.name.startswith('Lock')]
    dobj.rotation_mode = 'XYZ'
    shots = [dict(cam=(0, -4.5, 1.65), at=(0, 0, 1.9), lens=30),
             dict(cam=(1.4, -2.2, 1.5), at=(-.2, 0, 1.6), lens=30),
             dict(cam=(.15, -1.15, 1.25), at=(0, -.1, 1.02), lens=35),
             dict(cam=(-.6, -4.2, 1.9), at=(0, 1, 1.6), lens=28, fill=.5),
             dict(cam=(0, 4.3, 1.7), at=(0, 0, 1.8), lens=30, fill=.6)]
    fr = list(range(1, len(shots) + 1))
    keys(dobj, 'rotation_euler', fr, [(0, 0, math.radians(72) if i == 3 else 0) for i in range(len(shots))])
    hide_keys(lobj, fr, [i == 3 for i in range(len(shots))])
    n = rig(shots)
    save('maze-door', n)

# =====================================================================================================
# THE ICE WALL
# =====================================================================================================
def slab(front, back, nx, nz, x0, x1, z0, z1, jit=0.0, seed=1):
    """A closed slab over x0..x1, z0..z1: front(x, z) and back(x, z) give its y. Jittered vertices, split into
    triangles both ways at random, so flat shading reads as facets."""
    rnd = random.Random(seed); V, F = [], []
    def grid(fy):
        b = len(V)
        for j in range(nz + 1):
            for i in range(nx + 1):
                x = x0 + (x1 - x0) * i / nx; z = z0 + (z1 - z0) * j / nz
                if 0 < i < nx: x += rnd.uniform(-jit, jit) * (x1 - x0) / nx
                if 0 < j < nz: z += rnd.uniform(-jit, jit) * (z1 - z0) / nz
                V.append(Vector((x, fy(x, z), z)))
        return b
    a, b = grid(front), grid(back)
    I = lambda base, i, j: base + j * (nx + 1) + i
    for base in (a, b):
        for j in range(nz):
            for i in range(nx):
                p, q, r, s = I(base, i, j), I(base, i + 1, j), I(base, i + 1, j + 1), I(base, i, j + 1)
                if rnd.random() < .5: F += [(p, q, r), (p, r, s)]
                else: F += [(p, q, s), (q, r, s)]
    ring = [(i, 0) for i in range(nx)] + [(nx, j) for j in range(nz)] + [(i, nz) for i in range(nx, 0, -1)] + [(0, j) for j in range(nz, 0, -1)]
    for k in range(len(ring)):
        (i, j), (i1, j1) = ring[k], ring[(k + 1) % len(ring)]
        F.append((I(a, i, j), I(a, i1, j1), I(b, i1, j1), I(b, i, j)))
    return V, F

def piece_ice():
    new_scene()
    mats = [gmat('Ice', 'ice', .12, emit='map', ek=1.0, f=1, fn=2)]
    m = mats[0]; p = m.node_tree.nodes['Principled BSDF']
    p.inputs['Specular IOR Level'].default_value = .6
    G = Geo()
    def edge(x, z): return ss(0, .45, 2 - abs(x)) * ss(0, .4, 4.5 - z) * ss(0, .15, z + .1)
    def front(x, z):
        e = edge(x, z)
        bulge = .16 * math.exp(-((x + .3) / 1.6) ** 2 - ((z - 1.7) / 2.2) ** 2)
        return -.33 - e * (bulge + .09 * n3((x, 0, z), .9, 3) + .035 * n3((x, 0, z), 3.1, 5))
    def back(x, z):
        e = edge(x, z); return .33 + e * (.06 * n3((x, 1, z), .8, 9))
    G.add(slab(front, back, 30, 34, -2.0, 2.0, 0.0, 4.5, jit=.35, seed=11), 0)
    rnd = random.Random(12)
    for k in range(9):                                           # crystals pushing out at the foot and the sides
        x = rnd.choice([-1, 1]) * rnd.uniform(.9, 1.9) if k % 3 else rnd.uniform(-1.2, 1.2)
        z = rnd.uniform(0, .5) if k % 3 == 0 else rnd.uniform(.0, 3.6)
        if abs(x) < 1.5 and z > .6: z = rnd.uniform(0, .4)
        base = Vector((x, front(x, z) + .08, z))
        d = Vector((rnd.uniform(-.5, .5) - x * .15, -1.0, rnd.uniform(.1, .9))).normalized()
        for c in range(rnd.randint(2, 4)):
            dd = (d + Vector((rnd.uniform(-.35, .35), 0, rnd.uniform(-.25, .4)))).normalized()
            G.add(crystal(base, dd, rnd.uniform(.25, .6), rnd.uniform(.04, .08), 6, rnd.random()), 0)
    for k in range(22):                                          # icicles hanging off the front at the top
        x = -1.9 + 3.8 * (k + rnd.random()) / 22
        G.add(cone((x, front(x, 4.45) + .05, 4.5), (rnd.uniform(-.05, .05), -.05, -1), rnd.uniform(.15, .6), rnd.uniform(.03, .06), 6), 0)
    o = G.obj('Ice', mats, {'Ice': 2.25}, sharp=0, smooth=False)
    info = {'origin': 'floor centre; fills x -2..2, y 0..4.5', 'thickness': [-0.33, 0.33], 'front_bulges_to_z': .62,
            'material': 'Ice (emissive map: faint blue glow in the deep cracks; set emissiveIntensity to taste)'}
    got = export_glb('maze-ice.glb', [o], info)
    info['bounds'] = bounds(got)
    corridor(-6, 3, back=2.9)
    point('Flare', (.3, -1.2, 1.4), 0, color=(1.0, .45, .15), radius=.2)
    n = rig([dict(cam=(0, -5.5, 1.65), at=(0, 0, 1.9), lens=28),
             dict(cam=(.4, -2.4, 1.6), at=(0, 0, 1.5), lens=30),
             dict(cam=(1.3, -1.6, 1.5), at=(-.3, -.3, 1.2), lens=35, fill=.5),
             dict(cam=(0, -4.0, 1.65), at=(0, 0, 1.7), lens=30, lights={'Flare': 300}),
             dict(cam=(.2, -1.1, .9), at=(0, -.3, .4), lens=30)])
    save('maze-ice', n)

# =====================================================================================================
# THE FALLEN BEAMS
# =====================================================================================================
def timber(L, w, d, seed, snap=(True, True)):
    """A hewn beam along +x from 0 to L, w wide (y) and d deep (z), chamfered; a snapped end is splintered."""
    rnd = random.Random(seed); c = .035
    prof = [(-w / 2 + c, -d / 2), (w / 2 - c, -d / 2), (w / 2, -d / 2 + c), (w / 2, d / 2 - c), (w / 2 - c, d / 2),
            (-w / 2 + c, d / 2), (-w / 2, d / 2 - c), (-w / 2, -d / 2 + c)]
    nseg = max(4, int(L / .25)); V, F = [], []
    for k in range(nseg + 1):
        x = L * k / nseg
        for (y, z) in prof:
            V.append(Vector((x, y + .008 * n3((x, y, z), 3, seed), z + .008 * n3((x, z, y), 3, seed + 1))))
    m = len(prof)
    for k in range(nseg):
        for i in range(m):
            i1 = (i + 1) % m; F.append((k * m + i, k * m + i1, (k + 1) * m + i1, (k + 1) * m + i))
    parts = [(V, F)]
    for end, (x, sgn) in enumerate(((0.0, -1), (L, 1))):
        k = 0 if end == 0 else nseg
        cidx = len(V); V.append(Vector((x + sgn * (rnd.uniform(.05, .15) if snap[end] else 0), 0, 0)))
        if snap[end]:
            for i in range(m): V[k * m + i].x += sgn * rnd.uniform(-.06, .12)
        for i in range(m):
            i1 = (i + 1) % m
            F.append((k * m + i1, k * m + i, cidx) if end == 0 else (k * m + i, k * m + i1, cidx))
        if snap[end]:
            for s in range(rnd.randint(5, 8)):
                base = Vector((x - sgn * .02, rnd.uniform(-w / 2.6, w / 2.6), rnd.uniform(-d / 2.6, d / 2.6)))
                parts.append(cone(base, (sgn, rnd.uniform(-.25, .25), rnd.uniform(-.25, .25)), rnd.uniform(.08, .26),
                                  rnd.uniform(.015, .035), 4))
    return parts

def beam_uv(c, n, fc):
    if abs(n.x) > max(abs(n.y), abs(n.z)): return (c.y / .5, c.z / .5)
    return ((c.y if abs(n.z) > abs(n.y) else c.z) / .5, c.x / 2.0)

def piece_beam():
    new_scene()
    mats = [gmat('Timber', 'hewn', .8), gmat('Iron', 'iron', .45, .4, f=2), gmat('Stone', 'dressed', .8),
            gmat('Snow', 'snow', .85)]
    TIM, IRON, STONE, SNOW = range(4)
    beams = bpy.data.objects.new('Beams', None); link(beams)
    spec = [((-1.75, -.3, .2), (1.95, .2, 2.0), .3, .27, 1), ((1.85, -.8, .22), (-1.95, -.45, 1.45), .26, .24, 2),
            ((-1.9, .55, .42), (1.7, .75, .75), .32, .28, 3)]
    tops = []
    for k, (a, b, w, d, seed) in enumerate(spec):
        a, b = Vector(a), Vector(b); L = (b - a).length; ax = (b - a).normalized()
        G = Geo()
        for part in timber(L, w, d, seed): G.add(part, TIM)
        for t in (.22, L - .3):                                                 # iron bands and their bolts
            G.add(box((t, 0, 0), (.07, w + .02, d + .02), bev=.008), IRON)
            for (y, z) in ((0, d / 2 + .012), (0, -d / 2 - .012)):
                G.add(blob((t, y, z), (.02, .02, .012), 8, 4), IRON)
        o = G.obj(f'Timber {k + 1}', mats, {'Timber': beam_uv, 'Iron': .5}, sharp=35)
        q = X_.rotation_difference(ax)
        side = q @ Y_; want_side = ax.cross(Z_).normalized()
        roll = math.atan2((q @ Y_).cross(want_side).dot(ax), (q @ Y_).dot(want_side))
        q = Quaternion(ax, roll + random.Random(seed).uniform(-.3, .3)) @ q
        o.matrix_world = Matrix.LocRotScale(a, q, Vector((1, 1, 1))); o.parent = beams
        tops.append(max((a + ax * L * s).z for s in (0, 1)) + d / 2)
    R = Geo(); rnd = random.Random(21)
    for k in range(15):                                                   # fallen vault stones, some still square
        c = Vector((rnd.uniform(-1.8, 1.8), rnd.uniform(-1.0, .9), 0))
        s = (rnd.uniform(.35, .6), rnd.uniform(.28, .45), rnd.uniform(.22, .36))
        rot = (rnd.uniform(-.35, .35), rnd.uniform(-.35, .35), rnd.uniform(0, 3.14))
        c.z = s[2] * .42 + (rnd.uniform(.0, .25) if k > 9 else 0)
        R.add(box(c, s, rot, bev=.03), STONE)
    for k in range(40):                                                   # broken chunks and grit
        c = Vector((rnd.uniform(-1.9, 1.9), rnd.uniform(-1.15, 1.0), 0)); r = rnd.uniform(.06, .2)
        c.z = r * .5
        R.add(blob(c, (r, r * rnd.uniform(.7, 1.1), r * .7), 7, 5, amp=r * .35, freq=4 / r, seed=k, flat=-r * .4), STONE)
    for k, (cx, cy, rx, ry, h) in enumerate(((-.9, -.5, 1.3, .8, .14), (.8, -.7, 1.1, .7, .11), (0, .3, 1.9, 1.0, .2),
                                            (1.55, .2, .7, .8, .14), (-1.6, .1, .6, .8, .16))):
        R.add(blob((cx, cy, -h * .35), (rx, ry, h * 1.35), 20, 8, amp=.05, freq=2.2, seed=30 + k, flat=0.0), SNOW)
    rubble = R.obj('Rubble', mats, {'Stone': 1.0, 'Snow': .8}, sharp=40)
    info = {'origin': 'floor centre; fills x -2..2', 'height': round(max(tops), 2), 'depth_z': [-1.0, 1.2],
            'nodes': ['Beams (three timbers as children)', 'Rubble']}
    got = export_glb('maze-beam.glb', [beams, rubble], info)
    info['bounds'] = bounds(got)
    corridor(-6, 4, back=3.9)
    n = rig([dict(cam=(0, -5.0, 1.65), at=(0, 0, 1.0), lens=28),
             dict(cam=(.5, -2.6, 1.6), at=(0, 0, .9), lens=30),
             dict(cam=(-1.2, -2.0, 1.2), at=(.4, 0, .9), lens=35, fill=.5),
             dict(cam=(0, -5.0, 1.65), at=(0, 0, 1.0), lens=28, fill=.35)])
    save('maze-beam', n)

# =====================================================================================================
# THE CHAMBER OF THE ETERNAL FLAME
# =====================================================================================================
CR, CW, CORN, DOME = 7.0, 5.0, 5.25, 3.75            # radius, wall top, where the dome springs, its rise
AW, AS, AA = 2.0, 3.0, 4.5                            # entrance arch: half-width, spring, apex
PLINTH_ANGLES, PR = [-90, -60, -30, 0, 30, 60, 90], 4.2
def ring_dir(psi):
    """psi in degrees from the far side (Blender +y, three.js -z) toward +x."""
    a = math.radians(psi); return Vector((math.sin(a), math.cos(a), 0))

def piece_chamber():
    new_scene()
    mats = [gmat('Wall', 'wall', .85, f=2), gmat('Floor', 'floor', .75, f=2), gmat('Dome', 'wall', .88, f=2),
            gmat('Stone', 'dressed', .8), gmat('Iron', 'iron', .45, .4, f=2), gmat('Snow', 'snow', .85, f=2),
            gmat('Icicles', None, .1, col=(.55, .72, .88))]
    WALL, FLOOR, DOMEM, STONE, IRON, SNOW, ICE = range(7)
    G = Geo(); rnd = random.Random(7)
    inward = lambda c: Vector((-c.x, -c.y, 0))
    # --- the round wall, its entrance cut as an arch (worked in x across the opening)
    half = math.degrees(math.asin(2.4 / CR))
    NA = 96
    def wpt(psi, z, r=CR): return ring_dir(psi) * r + Vector((0, 0, z))
    ps = [p_ - 360 if p_ > 180 else p_ for p_ in [180 + half + (360 - 2 * half) * i / NA for i in range(NA + 1)]]
    zs = [0, 1.25, 2.5, 3.75, CW]
    for i in range(NA):
        for j in range(len(zs) - 1):
            rect(G, WALL, wpt(ps[i], zs[j]), wpt(ps[i + 1], zs[j]), wpt(ps[i + 1], zs[j + 1]), wpt(ps[i], zs[j + 1]), inward)
    xs = list(np.linspace(-2.4, -AW, 3)) + list(np.linspace(-AW, AW, 21))[1:-1] + list(np.linspace(AW, 2.4, 3))
    def wy(x, r=CR): return -math.sqrt(r * r - x * x)
    def abot(x): return 0.0 if abs(x) >= AW - 1e-6 else arch_z(AW, AS, AA, x)
    for xa, xb in zip(xs[:-1], xs[1:]):
        za, zb = abot(xa), abot(xb)
        rect(G, WALL, (xa, wy(xa), za), (xb, wy(xb), zb), (xb, wy(xb), CW), (xa, wy(xa), CW), inward)
    # the passage through the wall to the facade where the corridor arrives (three.js z 6.6 .. 8)
    YF = -8.0
    for sx in (-1, 1):
        rect(G, WALL, (sx * AW, YF, 0), (sx * AW, wy(AW), 0), (sx * AW, wy(AW), AS), (sx * AW, YF, AS), Vector((-sx, 0, 0)))
    ts = np.linspace(-1, 1, 21)
    for ta, tb in zip(ts[:-1], ts[1:]):
        (xa, za), (xb, zb) = arch(AW, AS, AA, ta), arch(AW, AS, AA, tb)
        rect(G, WALL, (xa, YF, za), (xb, YF, zb), (xb, wy(xb), zb), (xa, wy(xa), za), lambda c: Vector((-c.x, 0, AS - c.z)))
    fx = sorted(set([-4.0, 4.0] + [float(x) for x in np.linspace(-AW, AW, 21)]))
    for xa, xb in zip(fx[:-1], fx[1:]):
        rect(G, WALL, (xa, YF, abot(xa)), (xb, YF, abot(xb)), (xb, YF, 6.0), (xa, YF, 6.0), -Y_)
    rect(G, FLOOR, (-AW, YF, 0), (AW, YF, 0), (AW, wy(AW), 0), (-AW, wy(AW), 0), Z_)
    for yb, stones in ((wy(AW) + .02, (-.48, .05)), (YF, (-.1, .38))):                 # voussoirs, room side and facade
        for i in range(13):
            t0, t1 = -1 + 2 * i / 13, -1 + 2 * (i + 1) / 13; key = i == 6
            inner = [arch(AW, AS, AA, t) for t in np.linspace(t0, t1, 3)]
            outer = [arch(AW + .36 + (.05 if key else 0), AS, AA + .38 + (.1 if key else 0), t) for t in np.linspace(t1, t0, 3)]
            G.add(prism(inner + outer, yb + stones[0] - (.04 if key else 0), yb + stones[1], 'y', bev=.012), STONE)
        for sx in (-1, 1):
            z = 0.0
            for k, hq in enumerate((.62, .55, .63, .6, .6)):
                w = (.36, .5)[k % 2]
                G.add(box((sx * (AW + w / 2), yb + sum(stones) / 2, z + hq / 2), (w, stones[1] - stones[0], hq), bev=.012), STONE)
                z += hq
    # --- pilasters, the cornice, the dome and its ribs, a pendant boss at the crown
    for psi in (20, -20, 60, -60, 100, -100, 140, -140):
        d = ring_dir(psi); q = (-Y_).rotation_difference(-d)
        c = d * (CR - .09)
        G.add(box(c + Vector((0, 0, .16)), (.78, .3, .32), q, bev=.02), STONE)
        G.add(box(c + Vector((0, 0, 2.55)), (.56, .2, 4.4), q, bev=.015), STONE)
        G.add(box(c + Vector((0, 0, 4.82)), (.74, .3, .26), q, bev=.02), STONE)
    G.add(lathe([(CR, 4.95), (CR - .12, 4.97), (CR - .14, 5.05), (CR - .26, 5.12), (CR - .3, 5.22), (CR, 5.27)], 120, closed=True), STONE)
    NPH = 16
    rings = [(CR * math.cos(math.radians(90 * k / NPH * .985)), CORN + DOME * math.sin(math.radians(90 * k / NPH * .985))) for k in range(NPH + 1)]
    G.add(lathe([(CR, CW)] + rings + [(0, CORN + DOME)], 96), DOMEM, want=lambda c: Vector((0, 0, 6.5)) - c)
    for psi in (20, -20, 60, -60, 100, -100, 140, -140, 180):
        d = ring_dir(psi)
        path = [d * (CR * math.cos(math.radians(ph))) + Vector((0, 0, CORN + DOME * math.sin(math.radians(ph)))) for ph in np.linspace(0, 84, 24)]
        rib = [(-.17, -.02), (.17, -.02), (.17, .1), (.1, .22), (-.1, .22), (-.17, .1)]
        G.add(sweep(path, lambda k, s: rib, up=-d), STONE)
    boss = [(.01, CORN + DOME - .75), (.18, CORN + DOME - .7), (.42, CORN + DOME - .5), (.62, CORN + DOME - .3),
            (.85, CORN + DOME - .1), (.95, CORN + DOME + .05), (0, CORN + DOME + .05)]
    G.add(lathe(boss, 32, rfun=lambda r, z, a: r * (1 + .12 * math.cos(8 * a))), STONE)
    G.add(cone((0, 0, CORN + DOME - .74), (0, 0, -1), .35, .07, 8), ICE)
    # --- the floor: a ring of dressed stone under the arc of plinths, a medallion at the centre
    G.add(lathe([(0, 0), (.9, 0)], 48), FLOOR, want=Z_)
    for r0, r1 in ((.9, 1.1), (3.75, 4.65)):
        G.add(lathe([(r0, 0), (r0, .012), (r1, .012), (r1, 0)], 96), STONE,
              want=lambda c, rm=(r0 + r1) / 2: Z_ if c.z > .009 else Vector((c.x, c.y, 0)) * (1 if math.hypot(c.x, c.y) > rm else -1))
    G.add(lathe([(1.1, 0), (3.75, 0)], 96), FLOOR, want=Z_)
    G.add(lathe([(4.65, 0), (CR, 0)], 96), FLOOR, want=Z_)
    # the Great Lantern's dais and pillar against the far wall; the dais is cut straight in front so the middle
    # plinth stands clear of it
    LY, CUT = 5.4, 4.78
    for r, z0, z1 in ((1.45, 0, .15), (1.3, .15, .3)):
        pts = []
        for k in range(48):
            a = 2 * math.pi * k / 48; q_ = (r * math.cos(a), max(LY + r * math.sin(a), CUT))
            if not pts or (abs(pts[-1][0] - q_[0]) > 1e-4 or abs(pts[-1][1] - q_[1]) > 1e-4): pts.append(q_)
        G.add(prism(pts, z0, z1, 'z', bev=.015), STONE)
    G.add(lathe([(.62, .3), (.62, .42), (.56, .5), (.55, 1.6), (.62, 1.67), (.7, 1.72), (.7, 1.8), (0, 1.8)], 32), STONE,
          mtx=TRS((0, LY, 0)))
    # seven plinths in an arc in front of the player
    plin = lathe([(.55, 0), (.55, .12), (.47, .16), (.42, .22), (.42, .82), (.47, .86), (.55, .9), (.55, 1.0), (0, 1.0)], 8, phase=math.pi / 8)
    tops = {}
    for th in PLINTH_ANGLES:
        c = ring_dir(th) * PR
        G.add(plin, STONE, mtx=TRS((c.x, c.y, .012), (0, 0, -math.radians(th))))
        tops[str(th)] = G3((c.x, c.y, 1.012))
    # snow blown in along the wall foot, icicles under the cornice
    NP_, NT_ = 140, 7; DV, DF = [], []
    for side in (-1, 1):
        b = len(DV)
        for i in range(NP_ + 1):
            psi = side * (17 + (158 - 17) * i / NP_); d = ring_dir(psi)
            end = ss(0, .12, i / NP_) * ss(0, .1, 1 - i / NP_)
            H = end * (.18 + .3 * max(0, n3((psi * .05, 0, 0), 1.0, 3) + .3))
            W = .55 + .5 * max(0, n3((psi * .04, 1, 0), 1.0, 5) + .4)
            for j in range(NT_ + 1):
                t = j / NT_; r = CR - .02 - W * t
                z = H * (1 - t) ** 1.7 * (1 + .25 * n3((psi * .2, t * 3, 0), 1.0, 7)) + .004
                DV.append(d * r + Vector((0, 0, z)))
        for i in range(NP_):
            for j in range(NT_):
                a_ = b + i * (NT_ + 1) + j; DF.append((a_, a_ + 1, a_ + NT_ + 2, a_ + NT_ + 1))
    G.add((DV, DF), SNOW, want=Z_)
    for k in range(70):
        psi = -158 + 316 * (k + rnd.random()) / 70; d = ring_dir(psi)
        G.add(cone(d * (CR - .2 - rnd.uniform(0, .08)) + Vector((0, 0, 4.97)), (0, 0, -1), rnd.uniform(.12, .55), rnd.uniform(.025, .05), 5), ICE)
    def wall_uvf(c, n, fc):
        psi = math.atan2(fc.x, fc.y); a = math.atan2(c.x, c.y)
        if a - psi > math.pi: a -= 2 * math.pi
        if psi - a > math.pi: a += 2 * math.pi
        if abs(n.z) > .7 or abs(math.hypot(fc.x, fc.y) - CR) > .15: return boxuv(c, n, (4, 4.5))
        return (a * 11 / (2 * math.pi), c.z / 4.5)
    def dome_uvf(c, n, fc):
        psi = math.atan2(fc.x, fc.y); a = math.atan2(c.x, c.y)
        if a - psi > math.pi: a -= 2 * math.pi
        if psi - a > math.pi: a += 2 * math.pi
        r = math.hypot(c.x, c.y)
        ph = math.asin(max(-1, min(1, (c.z - CORN) / DOME))) if c.z > CORN else 0.0
        return (a * r / 4.0, (ph * 5.4 + (c.z - CW) * (c.z < CORN)) / 4.5)
    room = G.obj('Chamber', mats, {'Wall': wall_uvf, 'Floor': lambda c, n, fc: (c.x / 4, c.y / 4), 'Dome': dome_uvf,
                                    'Stone': 1.0, 'Iron': .5, 'Snow': .8, 'Icicles': 1.0}, sharp=40)
    # the Great Lantern: an iron hexagonal frame with glass, 1.5 m, origin at its base on the pillar top
    glass = gmat('Glass', None, .04, col=(.82, .9, .95))
    gp = glass.node_tree.nodes['Principled BSDF']; gp.inputs['Transmission Weight'].default_value = 1.0
    gp.inputs['IOR'].default_value = 1.45
    lmats = mats + [glass]; GLASS = len(mats)
    Lg = Geo(); HR = .3
    hexp = lambda r, z, k: Vector((r * math.cos(math.pi / 6 + k * math.pi / 3), r * math.sin(math.pi / 6 + k * math.pi / 3), z))
    Lg.add(lathe([(.36, 0), (.36, .06), (.33, .09), (.33, .14), (0, .14)], 6, phase=math.pi / 6), IRON)
    for k in range(6):
        Lg.add(sweep([hexp(HR, .14, k), hexp(HR, 1.05, k)], circ(.018, 6)), IRON)
        a, b = hexp(HR - .005, .16, k), hexp(HR - .005, .16, k + 1); c_, d_ = hexp(HR - .005, 1.03, k + 1), hexp(HR - .005, 1.03, k)
        Lg.add(([a, b, c_, d_], [(0, 1, 2, 3)]), GLASS, want=lambda c: Vector((c.x, c.y, 0)))
        Lg.add(([d_, c_, b, a], [(0, 1, 2, 3)]), GLASS, want=lambda c: Vector((-c.x, -c.y, 0)))
        Lg.add(sweep([hexp(HR, .6, k), hexp(HR, .6, k + 1)], circ(.008, 4)), IRON)
    for z in (.15, 1.04):
        Lg.add(sweep([hexp(HR + .005, z, k) for k in range(6)], circ(.016, 6), closed=True), IRON)
    Lg.add(lathe([(.4, 1.05), (.4, 1.09), (.26, 1.22), (.1, 1.33), (.06, 1.36), (0, 1.36)], 6, phase=math.pi / 6), IRON)
    Lg.add(sweep([Vector((0, .07 * math.cos(a), 1.43 + .07 * math.sin(a))) for a in np.linspace(0, 2 * math.pi, 17)[:-1]], circ(.012, 6), closed=True), IRON)
    Lg.add(lathe([(0, .14), (.04, .14), (.025, .3), (.07, .44), (.065, .47), (0, .46)], 12), IRON)
    lantern = Lg.obj('Lantern', lmats, {'Iron': .5, 'Glass': 1.0}, sharp=40)
    lantern.location = (0, LY, 1.8)
    info = {'origin': 'floor centre of the room', 'inner_radius': CR, 'wall_top': CW, 'dome_apex_y': CORN + DOME,
            'entrance': {'facing': '+z', 'half_width': AW, 'spring_y': AS, 'apex_y': AA, 'passage_z': [round(-wy(AW), 2), 8.0],
                         'facade': 'x -4..4, y 0..6 at z = 8 (the corridor meets the chamber there)'},
            'plinth_tops': tops, 'plinth_angles': 'degrees: x = sin(a)*4.2, z = -cos(a)*4.2', 'plinth_top_radius': .55,
            'lantern_dais': {'centre': G3((0, LY, 0)), 'radius': [1.3, 1.45], 'height': .3, 'front_cut_z': -CUT},
            'lantern_pillar': {'radius': [.55, .7], 'top_y': 1.8},
            'lantern': {'node': 'Lantern', 'base': G3((0, LY, 1.8)), 'flame_point': G3((0, LY, 2.3)), 'height': 1.5,
                        'materials': 'Iron, Glass (transmission)'},
            'centre_medallion': 'stone ring r 0.9-1.1, flush with the floor'}
    got = export_glb('maze-chamber.glb', [room, lantern], info)
    info['bounds'] = bounds(got)
    lit = 0
    if 'maze-brazier.glb' in GLB_PATH:
        before = set(bpy.data.objects); bpy.ops.import_scene.gltf(filepath=GLB_PATH['maze-brazier.glb'])
        br = [o for o in bpy.data.objects if o not in before and o.type == 'MESH'][0]
        for i, th in enumerate(PLINTH_ANGLES):
            c = ring_dir(th) * PR; o = br if i == 0 else link(br.copy())
            o.location = (c.x, c.y, 1.012); o.rotation_mode = 'XYZ'; o.rotation_euler = (0, 0, math.radians(th))
            point(f'Brazier fire {i}', (c.x, c.y, 1.012 + 1.2), 0, radius=.15); lit += 1
    point('Flame', (0, LY, 2.3), 0, color=(1.0, .72, .35), radius=.08)
    fires = {f'Brazier fire {i}': 90 for i in range(lit)}
    eye = (0, -6.3, 1.62)
    n = rig([dict(cam=eye, at=(0, 4, 1.2), lens=18, fill=.45, lights=dict(fires, Flame=150)),
             dict(cam=eye, at=(0, 4, 1.2), lens=18, wand=90),
             dict(cam=eye, at=(0, 4, 1.2), lens=18, lights=dict(fires, Flame=150)),
             dict(cam=(0, -3.0, 1.5), at=(0, 1.5, 6.5), lens=14, lights=dict(fires, Flame=150)),
             dict(cam=(.8, 2.4, 2.0), at=(0, LY, 1.8), lens=30, fill=.6),
             dict(cam=(2.0, .5, 1.7), at=(ring_dir(60).x * PR, ring_dir(60).y * PR, 1.0), lens=30, lights=fires),
             dict(cam=(0, -6.2, 6.0), at=(0, 1.0, 1.0), lens=16, fill=.5, lights=dict(fires, Flame=150))])
    save('maze-chamber', n)

# =====================================================================================================
# THE SNOW KNIGHT
# =====================================================================================================
ARM, LEG = (.44, .42), (.52, .5)
SNOW_, RIME, EYES, SHADOW, BLADE = range(5)

def frame(z, face, p):
    """A matrix whose local +Z runs along z and whose local -Y looks toward face, placed at p."""
    Z = Vector(z).normalized(); f = Vector(face); f = f - Z * f.dot(Z)
    if f.length < 1e-5: f = Z.orthogonal()
    Y = -f.normalized(); X = Y.cross(Z)
    M = Matrix((X, Y, Z)).transposed().to_4x4(); M.translation = Vector(p)
    return M

def ik(S, T, a, b, hint):
    S, T = Vector(S), Vector(T); d = T - S; L = min(d.length, (a + b) * .995); u = d.normalized()
    ca = (a * a + L * L - b * b) / (2 * a * L); ca = max(-1, min(1, ca))
    h = Vector(hint) - u * Vector(hint).dot(u)
    if h.length < 1e-6: h = u.orthogonal()
    J = S + u * a * ca + h.normalized() * a * math.sqrt(1 - ca * ca)
    return J, S + u * L

def helm_rings():
    return [(.03, .15, .16), (.12, .158, .172), (.19, .158, .168), (.225, .158, .168), (.28, .152, .162),
            (.33, .125, .135), (.37, .075, .08), (.392, .01, .01)]

def helm_pt(a, z, out=.004):
    R = helm_rings()
    for (z0, rx0, ry0), (z1, rx1, ry1) in zip(R[:-1], R[1:]):
        if z0 <= z <= z1:
            t = (z - z0) / (z1 - z0); rx, ry = rx0 + (rx1 - rx0) * t, ry0 + (ry1 - ry0) * t; break
    else: rx, ry = R[-1][1], R[-1][2]
    ar = math.radians(a)
    return Vector(((rx + out) * math.sin(ar), -(ry + out) * math.cos(ar), z))

def knight_parts():
    """Each part's geometry in its own frame (a Geo per part)."""
    P = {}; rnd = random.Random(5)
    g = Geo()                                                       # pelvis: origin at its centre, z up
    g.add(tube([(-.13, .19, .14), (-.03, .24, .17), (.08, .25, .175), (.16, .23, .165)], 16, .012, 7, 1), SNOW_)
    g.add(shell([(.12, .27, .2), (.02, .285, .21), (-.08, .3, .225)], -180, 180, 24, .025, .01, 2), RIME)
    for sx in (-1, 1):
        g.add(shell([(-.06, .31, .23), (-.2, .33, .25), (-.31, .34, .265)], sx * 12, sx * 68, 6, .022, .008, 3 + sx), RIME)
    P['pelvis'] = g
    g = Geo()                                                       # torso: origin at the waist, z up to the neck
    g.add(tube([(-.04, .22, .16), (.12, .26, .18), (.3, .31, .21), (.45, .36, .225), (.58, .37, .215), (.66, .3, .18),
                (.72, .16, .13), (.77, .1, .1)], 18, .014, 6, 4), SNOW_)
    g.add(shell([(.1, .29, .205), (.3, .335, .235, 0, 0, .03), (.45, .385, .255, 0, 0, .045), (.58, .395, .245, 0, 0, .03),
                 (.64, .33, .21)], -78, 78, 16, .03, .006, 5), RIME)
    g.add(shell([(.2, .325, .225), (.45, .385, .245), (.6, .39, .235)], 112, 248, 12, .026, .006, 6), RIME)
    g.add(shell([(.62, .22, .17), (.7, .2, .16), (.76, .14, .125)], -180, 180, 16, .02, 0, 7), RIME)
    P['torso'] = g
    for nm, eyes in (('head', True), ('head_dead', False)):         # head: origin at the neck
        g = Geo()
        g.add(tube([(-.02, .09, .09), (.08, .1, .1)], 10), SNOW_)
        R = helm_rings()
        g.add(shell(R[:3], -180, 180, 28, .026, 0, 8), RIME)
        g.add(shell(R[3:], -180, 180, 28, .026, 0, 9), RIME)
        g.add(shell([(R[2][0] - .01,) + R[2][1:], (R[3][0] + .01,) + R[3][1:]], 62, 298, 18, .026, 0, 10), RIME)
        g.add(shell([(.0, .13, .135), (.05, .165, .18), (.17, .165, .18, 0, 0, .025)], -40, 40, 6, .02, 0, 11), RIME)
        g.add(blob((0, .0, .2), (.13, .13, .13), 12, 8), SHADOW)
        for k in range(7):                                          # a crest of ice shards along the top
            t = (k - 3) / 3.5; z = .37 - .07 * abs(t) ** 1.6
            base = Vector((0, -.1 * t, z))
            g.add(crystal(base, (rnd.uniform(-.1, .1), .35 * t, 1), .1 + .12 * (1 - abs(t)), .022, 6, rnd.random()), RIME)
        if eyes:
            for sx in (-1, 1):
                g.add(blob((sx * .052, -.138, .207), (.024, .012, .011), 10, 6), EYES)
            for (a0, z0, steps) in ((-35, .3, 7), (48, .14, 6), (-95, .1, 5), (120, .3, 6)):   # glowing cracks
                pts, a, z = [], a0, z0
                for s in range(steps):
                    pts.append(helm_pt(a, z, .002)); a += rnd.uniform(-9, 9) + (4 if a0 > 0 else -4); z += rnd.uniform(-.035, .035)
                    z = min(max(z, .04), .36)
                g.add(sweep(pts, circ(lambda s: .0045 * (1 - s) + .0015, 4)), EYES)
        P[nm] = g
    g = Geo()
    g.add(tube([(0, .11, .1), (.15, .1, .095), (.3, .09, .085), (.44, .085, .08)], 12, .01, 8, 12), SNOW_)
    g.add(shell([(.08, .125, .115), (.22, .118, .11), (.34, .108, .1)], -130, 130, 14, .02, .006, 13), RIME)
    P['upper'] = g
    g = Geo()
    g.add(tube([(0, .085, .08), (.12, .095, .09), (.3, .075, .07), (.42, .06, .056)], 12, .008, 9, 14), SNOW_)
    g.add(shell([(.12, .115, .11), (.26, .1, .095), (.4, .085, .08)], -180, 180, 16, .02, .006, 15), RIME)
    g.add(blob((0, -.05, .0), (.085, .06, .085), 10, 6, amp=.01, freq=20, seed=16), RIME)
    g.add(crystal((0, -.09, .0), (0, -1, -.3), .12, .022, 5), RIME)
    P['fore'] = g
    g = Geo()
    g.add(blob((0, 0, .07), (.068, .06, .085), 10, 6, amp=.008, freq=20, seed=17), RIME)
    P['hand'] = g
    g = Geo()
    g.add(tube([(0, .15, .14), (.2, .14, .13), (.4, .115, .11), (.52, .1, .095)], 14, .012, 8, 18), SNOW_)
    g.add(shell([(.05, .17, .16), (.22, .16, .15), (.42, .13, .12)], -85, 85, 12, .022, .006, 19), RIME)
    P['thigh'] = g
    g = Geo()
    g.add(tube([(0, .1, .095), (.15, .11, .105), (.35, .085, .08), (.5, .072, .068)], 12, .01, 9, 20), SNOW_)
    g.add(shell([(.08, .13, .125), (.26, .12, .115), (.45, .095, .09)], -180, 180, 16, .02, .006, 21), RIME)
    g.add(blob((0, -.07, .0), (.095, .065, .095), 10, 6, amp=.01, freq=20, seed=22), RIME)
    g.add(crystal((0, -.11, .02), (0, -1, .35), .1, .022, 5), RIME)
    P['shin'] = g
    g = Geo()                                                       # foot: origin at the ankle, z up, toes to -y
    g.add(blob((0, -.05, -.04), (.1, .19, .07), 12, 6, amp=.01, freq=12, seed=23, flat=-.1), SNOW_)
    g.add(blob((0, -.08, -.025), (.095, .16, .06), 12, 6, flat=-.09), RIME)
    P['foot'] = g
    for nm, sx in (('pauldron_r', 1), ('pauldron_l', -1)):          # origin at the shoulder joint, z up
        g = Geo()
        for k, (z0, dz) in enumerate(((.0, 0), (-.08, .0))):
            rings = [(.13 + z0, .05, .05, sx * .03), (.1 + z0, .13, .12, sx * .03), (.04 + z0, .18, .16, sx * .035),
                     (-.04 + z0, .2, .18, sx * .04), (-.1 + z0, .21, .19, sx * .045)] if k == 0 else \
                    [(-.08, .215, .195, sx * .06), (-.16, .225, .2, sx * .07), (-.22, .225, .2, sx * .075)]
            g.add(shell(rings, (0 if sx > 0 else -180) - 0, (180 if sx > 0 else 0) + 0, 14, .022, .008, 24 + k) if k else
                  shell(rings, -180, 180, 20, .024, .008, 24), RIME)
        for k in range(3):
            g.add(crystal((sx * (.06 + .06 * k), .02 - .03 * k, .14 - .04 * k), (sx * (.5 + .3 * k), .1, 1), .12 - .025 * k, .022, 6, k), RIME)
        P[nm] = g
    g = Geo()                                                       # the icicle greatsword: grip at the origin, blade +z
    g.add(lathe([(0, -.24), (.024, -.24), (.022, -.1), (.024, .05), (.03, .08), (0, .08)], 10), SHADOW)
    g.add(crystal((0, 0, -.22), (0, 0, -1), .1, .04, 6), BLADE)
    for sx in (-1, 1):
        g.add(crystal((0, 0, .1), (sx, 0, .28), .27, .035, 6, .3), BLADE)
        g.add(crystal((sx * .05, 0, .12), (sx * .6, 0, 1), .14, .02, 6, .7), BLADE)
    def blade(k, s):
        w = .075 * (1 - s) ** .55 + .004 + .006 * n3((s * 5, 0, 0), 2, 30); t = .022 * (1 - s) ** .5 + .003
        return [(-w, 0), (-w * .5, t * .8), (0, t), (w * .5, t * .8), (w, 0), (w * .5, -t * .8), (0, -t), (-w * .5, -t * .8)]
    g.add(sweep([Vector((.004 * math.sin(z * 7), 0, z)) for z in np.linspace(.08, 1.25, 30)], blade, up=Y_), BLADE)
    for k in range(5):
        z = .2 + .17 * k; sx = (-1, 1)[k % 2]
        g.add(crystal((sx * .05, 0, z), (sx, rnd.uniform(-.3, .3), .9), .09 - .01 * k, .014, 6, k), BLADE)
    P['sword'] = g
    return P

def knight_mats():
    m = [gmat('Snow', 'snow', .85, f=2), gmat('Rime ice', 'rime', .32),
         gmat('Eyes', None, .4, col=(.55, .82, 1.0), emit=(.55, .82, 1.0), ek=12.0),
         gmat('Shadow', None, .9, col=(.006, .008, .012)), gmat('Ice blade', 'ice', .1, emit='map', ek=.8, f=2)]
    return m

POSES = {
    'idle': dict(pel=(0, 0, 1.1), pyaw=0, lean=6, roll=0, cyaw=0, head=(4, 0), feet=((-.21, .04, 0), (.21, .06, 0)),
                 fyaw=(-8, 8), rh=(.0, -.4, 1.28), bd=(0, -.08, -1), lh=None, eh=((1, .6, -.2), (-1, .6, -.2))),
    'windup': dict(pel=(0, .05, 1.03), pyaw=18, lean=-6, roll=-4, cyaw=32, head=(6, -20), feet=((-.22, -.38, 0), (.27, .32, 0)),
                   fyaw=(-5, 30), rh=(.3, .12, 2.02), bd=(-.2, .6, .78), lh=None, eh=((1, .2, -.7), (-.8, -.6, -.6))),
    'strike': dict(pel=(0, -.14, .96), pyaw=-12, lean=24, roll=3, cyaw=-18, head=(-10, 10), feet=((-.24, -.62, 0), (.26, .42, 0)),
                   fyaw=(-10, 25), rh=(.02, -.78, 1.16), bd=(-.12, -.82, -.55), lh=None, eh=((.9, .3, -.6), (-.9, .3, -.6))),
    'stagger': dict(pel=(0, .2, 1.04), pyaw=10, lean=-18, roll=9, cyaw=14, head=(-22, 15), feet=((-.26, .08, 0), (.3, .38, 0)),
                    fyaw=(-25, 20), rh=(.76, .16, 1.12), bd=(.45, -.3, -.84), lh=(-.56, -.24, 1.32), eh=((.5, .8, -.4), (-.4, .9, -.3))),
}

def pose_mats(spec):
    """Every part's world matrix for one pose."""
    M = {}; deg = math.radians
    pel = TRS(spec['pel'], (0, 0, deg(spec['pyaw']))); M['pelvis'] = pel
    waist = pel @ Vector((0, 0, .12))
    chest = TRS(waist, Euler((deg(spec['lean']), deg(spec['roll']), deg(spec['cyaw'])), 'XYZ').to_quaternion()); M['torso'] = chest
    cq = chest.to_quaternion(); fwd = cq @ -Y_
    neck = chest @ Vector((0, 0, .74))
    hp, hy = spec['head']
    M['head'] = TRS(neck, cq @ Euler((deg(hp), 0, deg(hy)), 'XYZ').to_quaternion())
    bd = Vector(spec['bd']).normalized(); rh = Vector(spec['rh'])
    lh = Vector(spec['lh']) if spec['lh'] else rh - bd * .17
    for side, sx, hand, eh in (('r', 1, rh, spec['eh'][0]), ('l', -1, lh, spec['eh'][1])):
        S = chest @ Vector((sx * .36, .02, .63))
        E, W = ik(S, hand, ARM[0], ARM[1], Vector(eh))
        bend = E - (S + W) / 2; face = bend if bend.length > .01 else Vector(eh)
        M['upper_' + side] = frame(E - S, face, S)
        M['fore_' + side] = frame(W - E, face, E)
        M['hand_' + side] = frame(W - E, face, W)
        arm_local = cq.inverted() @ (E - S).normalized()
        qp = Quaternion().slerp(Vector((0, 0, -1)).rotation_difference(arm_local), .4)
        M['pauldron_' + side] = TRS(S, cq @ qp)
    pq = pel.to_quaternion()
    for side, sx, ft, fy in (('l', -1, spec['feet'][0], spec['fyaw'][0]), ('r', 1, spec['feet'][1], spec['fyaw'][1])):
        H = pel @ Vector((sx * .16, 0, -.03)); A = Vector(ft) + Vector((0, 0, .1))
        fdir = Quaternion(Z_, deg(fy)) @ -Y_
        K, A2 = ik(H, A, LEG[0], LEG[1], fdir + Vector((sx * .15, 0, 0)))
        bend = K - (H + A2) / 2; face = bend if bend.length > .01 else fdir
        M['thigh_' + side] = frame(K - H, face, H)
        M['shin_' + side] = frame(A2 - K, face, K)
        M['foot_' + side] = frame(Z_, fdir, A2)
    M['sword'] = frame(bd, fwd if abs(bd.dot(fwd)) < .9 else Z_, rh)
    return M

PART_MESH = {'pelvis': 'pelvis', 'torso': 'torso', 'head': 'head', 'sword': 'sword'}
for _s in 'lr':
    PART_MESH.update({f'upper_{_s}': 'upper', f'fore_{_s}': 'fore', f'hand_{_s}': 'hand', f'thigh_{_s}': 'thigh',
                      f'shin_{_s}': 'shin', f'foot_{_s}': 'foot', f'pauldron_{_s}': 'pauldron_' + _s})

def piece_knight():
    new_scene()
    mats = knight_mats()
    UV = {'Snow': .8, 'Rime ice': .6, 'Ice blade': (.5, 1.0), 'Eyes': 1.0, 'Shadow': 1.0}
    meshes = {}
    for nm, g in knight_parts().items():
        o = g.obj('k_' + nm, mats, UV, sharp=50, put=False); meshes[nm] = o.data; o.data.name = nm
        bpy.data.objects.remove(o)
    roots = []
    for pname, spec in POSES.items():
        root = link(bpy.data.objects.new('Pose_' + pname, None)); roots.append(root)
        for part, mw in pose_mats(spec).items():
            o = link(bpy.data.objects.new(f'{pname}_{part}', meshes[PART_MESH[part]]))
            o.matrix_world = mw; o.parent = root
    # fallen: crumbled to a heap of snow, the helm on its side, plates strewn, the sword stood in the drift
    root = link(bpy.data.objects.new('Pose_fallen', None)); roots.append(root)
    H = Geo(); rnd = random.Random(40)
    for k, (c, r) in enumerate((((0, 0, 0), (.62, .5, .36)), ((.35, .25, 0), (.42, .36, .26)), ((-.42, -.1, 0), (.4, .38, .22)),
                                ((.1, -.45, 0), (.34, .3, .18)), ((-.2, .42, 0), (.36, .3, .2)))):
        H.add(blob(c, r, 16, 8, amp=r[2] * .25, freq=3.5, seed=41 + k, flat=0.0), SNOW_)
    for k in range(18):
        c = Vector((rnd.uniform(-1.0, 1.0), rnd.uniform(-.9, .9), 0)); r = rnd.uniform(.05, .13)
        H.add(blob(c, (r, r * .8, r * .55), 7, 5, amp=r * .3, freq=8, seed=60 + k, flat=0.0), SNOW_)
    for k in range(7):
        a = rnd.uniform(0, 2 * math.pi); d = rnd.uniform(.4, .95); c = Vector((math.cos(a) * d, math.sin(a) * d, .03))
        H.add(shell([(.04, .13, .1), (-.04, .14, .11)], -70, 70, 6, .02, .01, 70 + k), RIME,
              mtx=TRS(c, (rnd.uniform(1.2, 1.9), rnd.uniform(-.4, .4), rnd.uniform(0, 6.3))))
    hm = H.obj('heap', mats, UV, sharp=50, put=False); heap = hm.data; heap.name = 'heap'; bpy.data.objects.remove(hm)
    for nm, me, mw in (('heap', heap, Matrix()),
                       ('helm', meshes['head_dead'], TRS((.62, -.55, .2), (0, math.radians(84), math.radians(-35))) @ TRS((0, 0, -.2))),
                       ('pauldron', meshes['pauldron_r'], TRS((-.75, -.35, .12), (math.radians(160), .3, 1.1))),
                       ('pauldron_2', meshes['pauldron_l'], TRS((.2, .75, .2), (math.radians(-35), .5, -.6))),
                       ('sword', meshes['sword'], frame((.08, .1, -1), -Y_, (-.25, .12, 1.0)))):
        o = link(bpy.data.objects.new(f'fallen_{nm}', me)); o.matrix_world = mw; o.parent = root
    pts = {}
    for pname, spec in POSES.items():
        M = pose_mats(spec)
        pts[pname] = {'eyes': G3(M['head'] @ Vector((0, -.15, .207))), 'sword_tip': G3(M['sword'] @ Vector((0, 0, 1.25))),
                      'sword_grip': G3(M['sword'].translation)}
    info = {'origin': 'between the feet, on the floor; faces +z', 'height': 2.42, 'poses': ['Pose_' + p for p in list(POSES) + ['fallen']],
            'how': 'show one Pose_* node at a time; meshes are shared between the poses',
            'eyes_material': 'Eyes (emissive, strength 12 in Blender; glTF KHR_materials_emissive_strength)', 'points': pts}
    got = export_glb('snow-knight.glb', roots, info)
    info['bounds'] = bounds(got)
    groot = {o.name.split('.')[0]: o for o in got if o.name.startswith('Pose_')}
    # the preview: frame 1 all five in a row; then each alone in the corridor; then two game-look shots
    floor = Geo(); m = env_mats()
    rect(floor, 1, (-12, -12, 0), (12, -12, 0), (12, 6, 0), (-12, 6, 0), Z_)
    rect(floor, 0, (-12, 3.5, 0), (12, 3.5, 0), (12, 3.5, 6), (-12, 3.5, 6), -Y_)
    floor.obj('Stage', m, ENV_UV, sharp=0, smooth=False)
    order = ['idle', 'windup', 'strike', 'stagger', 'fallen']
    shots = [dict(cam=(0, -12.5, 2.0), at=(0, 0, 1.1), lens=32, fill=.45)]
    place = [[(-5.6 + 2.8 * i, 0, 0) for i in range(5)]]
    for i, p_ in enumerate(order):
        shots.append(dict(cam=(1.5, -4.6, 1.7), at=(0, 0, 1.15 if p_ != 'fallen' else .4), lens=35, fill=.3))
        place.append([(0, 0, 0) if j == i else (0, 0, -60) for j in range(5)])
    shots.append(dict(cam=(.35, -1.4, 2.2), at=(0, 0, 2.08), lens=40, fill=.12)); place.append([(0, 0, 0)] + [(0, 0, -60)] * 4)
    shots.append(dict(cam=(.3, -7.0, 1.65), at=(0, 0, 1.4), lens=30)); place.append([(0, 0, 0)] + [(0, 0, -60)] * 4)
    shots.append(dict(cam=(.3, -3.6, 1.6), at=(0, 0, 1.4), lens=28)); place.append([(0, 0, 0), (0, 0, -60), (0, 0, -60), (0, 0, -60), (0, 0, -60)])
    fr = list(range(1, len(shots) + 1))
    for j, p_ in enumerate(order):
        keys(groot['Pose_' + p_], 'location', fr, [tuple(pl[j]) for pl in place])
    n = rig(shots, size=(1600, 900))
    save('maze-knight', n, size=(1600, 900))

# =====================================================================================================
RESULTS = {}
for _p in WANT:
    _t = time.time()
    try:
        globals()['piece_' + _p]()
        RESULTS[_p] = 'ok %.0f s' % (time.time() - _t)
    except Exception:
        RESULTS[_p] = traceback.format_exc(); print('FAILED', _p, RESULTS[_p], flush=True)
note('maze-build', RESULTS)
print('RESULTS', json.dumps({k: (v if v.startswith('ok') else v.splitlines()[-1]) for k, v in RESULTS.items()}), flush=True)
