"""The Flying pitch's banner cloths: one per house and a neutral slate one, painted with numpy (no Blender).

    taskpolicy -b nice -n 20 python3 blender/fly_banners.py      # writes blender/frames/flying/fly-banner-*.png

Each is 512x832 RGBA, the cloth seen flat-on and evenly lit (the game's shader does the shading): a rich twill
with a faint damask diamond, a hem sleeve across the top with six brass grommets (they line up with the six rings
on fly-pole.glb's crossbar), a gold embroidered border, a swallowtail foot with a gold cord and fringe, and an
invented emblem in gold satin stitch: a flame (Emberhart), an eight-pointed star (Quillmoor), a key (Hearthwell),
a crescent moon with stars (Duskthorn), a diamond knot (neutral). fly-banner-normal.png is the shared relief
(weave, sleeve, border, cord) without the emblems.
"""
import os, math
import numpy as np
from PIL import Image

W, H = 512, 832
HERE = os.path.dirname(os.path.abspath(__file__))
OUT = os.path.join(HERE, 'frames', 'flying')
HOUSES = {'emberhart': '#e2553f', 'quillmoor': '#5b93f0', 'hearthwell': '#e8b93e', 'duskthorn': '#a56be0', 'neutral': '#6f7fa8'}
DARK = {'emberhart': '#5a1410', 'quillmoor': '#122a57', 'hearthwell': '#5a4108', 'duskthorn': '#2f1552', 'neutral': '#2c3452'}   # js/school.js's dark tones
SLEEVE = 56                                     # the hem sleeve's depth (px)
TAIL, NOTCH = 790, 662                          # the swallowtail: outer points and the notch between them
GROMMETS = [((k + .5) / 6 * W, 27.0) for k in range(6)]
Y, X = np.mgrid[0:H, 0:W].astype(np.float64) + .5
rng = np.random.default_rng(3)

def hexc(h): return np.array([int(h[i:i + 2], 16) for i in (1, 3, 5)], np.float64) / 255

def seg_dist(ax, ay, bx, by):
    dx, dy = bx - ax, by - ay; l2 = dx * dx + dy * dy
    t = np.clip(((X - ax) * dx + (Y - ay) * dy) / l2, 0, 1)
    return np.hypot(X - ax - t * dx, Y - ay - t * dy)

def poly_sdf(pts):
    """Signed distance to a polygon: negative inside."""
    d = np.full((H, W), 1e9); inside = np.zeros((H, W), bool)
    for (ax, ay), (bx, by) in zip(pts, pts[1:] + pts[:1]):
        d = np.minimum(d, seg_dist(ax, ay, bx, by))
        c = ((ay > Y) != (by > Y)) & (X < (bx - ax) * (Y - ay) / (by - ay + 1e-12) + ax)
        inside ^= c
    return np.where(inside, -d, d)

def circ(cx, cy, r): return np.hypot(X - cx, Y - cy) - r
def cover(sdf, soft=.7): return np.clip(.5 - sdf / soft, 0, 1)          # antialiased coverage of a shape

def vnoise(gh, gw, seed):
    g = np.random.default_rng(seed).random((gh + 1, gw + 1))
    y = Y / H * gh; x = X / W * gw; y0 = np.floor(y).astype(int); x0 = np.floor(x).astype(int)
    fy = y - y0; fx = x - x0; fy = fy * fy * (3 - 2 * fy); fx = fx * fx * (3 - 2 * fx)
    a, b, c, d = g[y0, x0], g[y0, x0 + 1], g[y0 + 1, x0], g[y0 + 1, x0 + 1]
    return (a + (b - a) * fx) + ((c + (d - c) * fx) - (a + (b - a) * fx)) * fy

def blur(a, r):
    k = np.exp(-np.arange(-3 * r, 3 * r + 1) ** 2 / (2 * r * r)); k /= k.sum()
    a = np.apply_along_axis(lambda m: np.convolve(m, k, 'same'), 0, np.pad(a, 3 * r, mode='edge'))
    a = np.apply_along_axis(lambda m: np.convolve(m, k, 'same'), 1, a)
    return a[3 * r:-3 * r, 3 * r:-3 * r]

GOLD = [(0.0, (.40, .26, .08)), (.45, (.78, .6, .26)), (.8, (.95, .82, .48)), (1.0, (1.0, .95, .78))]
def gold(t):
    t = np.clip(t, 0, 1); out = np.zeros(t.shape + (3,))
    for (t0, c0), (t1, c1) in zip(GOLD, GOLD[1:]):
        m = (t >= t0) & (t <= t1); f = ((t - t0) / (t1 - t0))[..., None]
        out = np.where(m[..., None], np.array(c0) + (np.array(c1) - np.array(c0)) * f, out)
    return out

def satin(angle, period=3.6, phase=0.0):
    """Satin stitch: fine parallel threads at an angle, each catching the light along its middle."""
    a = np.asarray(angle)
    p = (X * np.cos(a) + Y * np.sin(a)) / period + phase
    return .5 + .5 * np.cos(2 * math.pi * p)

def stitch_fill(mask, angle, tone=.62, period=3.4, light=-2.3):
    """Gold thread over a shape: satin texture, a raised edge, a soft highlight from the upper left."""
    s = satin(angle, period)
    h = blur(mask, 3)
    gy, gx = np.gradient(h)
    lit = np.clip(-(gx * math.cos(light) + gy * math.sin(light)) * 6, -1, 1)
    a = np.asarray(angle) + np.zeros_like(X)
    facet = .1 * np.cos(a - light)                               # each stitch direction catches the light its own way
    t = tone + .22 * (s - .5) + .18 * lit + facet + .05 * (vnoise(60, 40, 9) - .5)
    inner = np.clip((blur(mask, 2) - .7) * 6, 0, 1)
    t = t * (1 - .4 * np.clip(mask - inner, 0, 1))                # a darker rim where the stitches tuck under
    return gold(t), mask

# ---------- the cloth's outline ----------
OUTLINE = [(1.5, 1.5), (W - 1.5, 1.5), (W - 1.5, TAIL), (W / 2, NOTCH), (1.5, TAIL)]
d_cloth = poly_sdf(OUTLINE)
BODY = [(0, SLEEVE + 6), (W, SLEEVE + 6), (W, TAIL), (W / 2, NOTCH), (0, TAIL)]
d_body = -poly_sdf(BODY)                         # positive inside, distance from the body's edge
holes = np.zeros((H, W)); rims = np.zeros((H, W))
for gx_, gy_ in GROMMETS:
    holes = np.maximum(holes, cover(circ(gx_, gy_, 5.0)))
    rims = np.maximum(rims, cover(circ(gx_, gy_, 10.0)) * (1 - cover(circ(gx_, gy_, 5.0))))
alpha_cloth = cover(d_cloth) * (1 - holes)

# the fringe: gold threads hanging from the two slanted edges of the tail
fringe = np.zeros((H, W)); fr_t = np.zeros((H, W))
for (ax, ay), (bx, by) in (((0, TAIL), (W / 2, NOTCH)), ((W / 2, NOTCH), (W, TAIL))):
    n = int(math.hypot(bx - ax, by - ay) / 4.2)
    for k in range(n):
        t = (k + .5) / n; x0 = ax + (bx - ax) * t; y0 = ay + (by - ay) * t - 2
        ln = rng.uniform(24, 34); wob = rng.uniform(-1.5, 1.5); shade = rng.uniform(.45, .85)
        y1 = min(H - 2.0, y0 + ln)
        x1 = x0 + wob
        d = seg_dist(x0, y0, x1, y1)
        c = np.clip(1.25 - d, 0, 1) * (Y > y0)
        fr_t = np.where(c > fringe, shade + .25 * np.cos((Y - y0) * .9), fr_t)
        fringe = np.maximum(fringe, c)

# ---------- the shared relief: weave, sleeve, border, cord ----------
twill = ((X + Y) % 6 < 3).astype(np.float64)
weft = .5 + .5 * np.sin(Y * math.pi / 1.5)
thread_noise = vnoise(208, 128, 4)
border = ((d_body > 12) & (d_body < 32)).astype(np.float64)
border = cover(12 - d_body) * cover(d_body - 32)
inner = cover(38 - d_body) * cover(d_body - 41)
d_tailedge = np.minimum(seg_dist(0, TAIL, W / 2, NOTCH), seg_dist(W / 2, NOTCH, W, TAIL))
cord = cover(d_tailedge - 4.5) * (Y > NOTCH - 10)
sleeve = (Y < SLEEVE).astype(np.float64)
height = .25 * twill + .15 * weft + .2 * thread_noise + .9 * blur(border, 2) + .5 * blur(inner, 1) + .8 * blur(cord, 1) \
         + .6 * blur(sleeve, 3) - .8 * blur(cover(np.abs(Y - SLEEVE) - 1.2), 1)

# ---------- emblems ----------
def flame():
    def tongue(cx, cy, R, tip_h, lean, w=1.0):
        circle = cover(circ(cx, cy, R))
        tt = np.clip((Y - (cy - tip_h)) / tip_h, 0, 1)          # 0 at the tip, 1 at the circle's centre
        xc = cx + lean * (1 - tt) ** 2 * tip_h
        hw = R * w * tt ** 1.05
        upper = cover(np.abs(X - xc) - hw) * (Y > cy - tip_h) * (Y < cy)
        return np.maximum(circle, upper)
    big = tongue(256, 430, 82, 250, -.1)
    left = tongue(206, 462, 50, 150, -.12)
    right = tongue(310, 456, 54, 175, .14)
    outer = np.maximum(big, np.maximum(left, right))
    core = tongue(258, 456, 34, 120, .1, .85)
    m = outer * (1 - core)                                        # the inner flame shows the cloth, outlined in gold
    angle = np.where(X < 256, .9, 2.2)
    ang = np.where(left > .5, .5, np.where(right > .5, 2.6, angle))
    return m, ang, np.clip(blur(core, 1) * (1 - core) * 6, 0, 1) * outer

def star():
    cx, cy = 256, 380; pts = []
    for k in range(16):
        a = -math.pi / 2 + k * math.pi / 8
        r = (150 if k % 4 == 0 else 96) if k % 2 == 0 else 34
        pts.append((cx + r * math.cos(a), cy + r * math.sin(a)))
    m = cover(poly_sdf(pts)) * (1 - cover(circ(cx, cy, 15)))
    th = np.arctan2(Y - cy, X - cx)
    k = np.floor((th + math.pi / 2) / (math.pi / 8) + 16) % 16       # which half-point: each is stitched its own way
    ray = -math.pi / 2 + (k + k % 2) * math.pi / 8
    ang = ray + math.pi / 2 + (k % 2) * .35
    ring = cover(np.abs(circ(cx, cy, 15)) - 2.5)
    return np.maximum(m, ring), ang, np.zeros((H, W))

def key():
    cx = 256
    bow = cover(circ(cx, 250, 58)) * (1 - cover(circ(cx, 250, 27)))
    lobes = np.zeros((H, W))
    for a in (-math.pi / 2, math.pi / 2 + .9, math.pi / 2 - .9):
        lx, ly = cx + 62 * math.cos(a), 250 + 62 * math.sin(a)
        if ly < 300: lobes = np.maximum(lobes, cover(circ(lx, ly, 18)) * (1 - cover(circ(lx, ly, 7))))
    shaft = cover(np.abs(X - cx) - 12) * cover(300 - Y) * cover(Y - 520)
    collar = cover(np.abs(X - cx) - 22) * cover(np.abs(Y - 330) - 8)
    tipb = cover(circ(cx, 520, 12))
    bit = np.maximum(cover(np.maximum(np.abs(X - (cx + 34)) - 24, np.abs(Y - 478) - 30)),
                     cover(np.maximum(np.abs(X - (cx + 50)) - 10, np.abs(Y - 444) - 6)))
    bit = bit * (1 - cover(np.maximum(np.abs(X - (cx + 46)) - 8, np.abs(Y - 480) - 7)))
    m = np.clip(bow + lobes + shaft + collar + tipb + bit, 0, 1)
    th = np.arctan2(Y - 250, X - cx)
    ang = np.where(Y < 310, th, np.where(bit > .5, math.pi / 2, 0.0))
    return m, ang, np.zeros((H, W))

def crescent():
    cx, cy = 256, 380
    m = cover(circ(cx, cy, 128)) * (1 - cover(circ(cx + 52, cy - 34, 112)))
    def star4(sx, sy, r):
        pts = []
        for k in range(8):
            a = -math.pi / 2 + k * math.pi / 4; rr = r if k % 2 == 0 else r * .3
            pts.append((sx + rr * math.cos(a), sy + rr * math.sin(a)))
        return cover(poly_sdf(pts))
    stars = np.maximum(star4(318, 402, 44), np.maximum(star4(372, 318, 22), star4(300, 300, 14)))
    th = np.arctan2(Y - cy, X - cx)
    ang = np.where(stars > .5, .8, th)
    return np.maximum(m, stars), ang, np.zeros((H, W))

def knot():
    cx, cy = 256, 380
    def rhomb(r): return cover((np.abs(X - cx) + np.abs(Y - cy) * .82) - r)
    m = rhomb(150) * (1 - rhomb(124)) + rhomb(70) * (1 - rhomb(40))
    for dx, dy in ((0, -96), (0, 96), (-78, 0), (78, 0)): m = np.maximum(m, cover(circ(cx + dx * 1.0, cy + dy * 1.0, 10)))
    m = np.clip(m + cover(circ(cx, cy, 13)), 0, 1)
    ang = np.where(np.abs(X - cx) > np.abs(Y - cy) * .82, .75, 2.35)
    return m, ang, np.zeros((H, W))

EMBLEMS = {'emberhart': flame, 'quillmoor': star, 'hearthwell': key, 'duskthorn': crescent, 'neutral': knot}

def banner(house, col_hex):
    base = hexc(col_hex) ** 2.2                                   # work in linear light
    deep = base * .55
    dye = .5 + .5 * vnoise(5, 3, 21)
    cloth = deep + (base * .92 - deep) * (.55 + .45 * dye)[..., None]
    # damask: a faint diamond lattice woven in, a touch glossier
    u = (X - W / 2) / 64; v = (Y - 40) / 80
    dam = np.clip(1 - (np.abs(u - np.round(u)) + np.abs(v - np.round(v))) * 2.2, 0, 1)
    dam = (dam > .35) * (dam < .62)
    cloth = cloth * (1 + .07 * dam)[..., None]
    cloth = cloth * (1 + .05 * (twill - .5) + .03 * (weft - .5) + .06 * (thread_noise - .5))[..., None]
    # the sleeve: the cloth folded over itself at the top, a shade darker, sewn along its foot
    cloth = np.where((Y < SLEEVE)[..., None], cloth * .82, cloth)
    fold = cover(np.abs(Y - SLEEVE) - 1.4)
    cloth = cloth * (1 - .35 * fold)[..., None]
    stitch_line = cover(np.abs(Y - (SLEEVE + 5)) - 1.0) * ((X % 9) < 5)
    rgb = srgb_from(cloth)
    # side hems
    hem = cover(np.minimum(X, W - X) - 3) * (Y > SLEEVE)
    rgb = rgb * (1 - .25 * hem)[..., None]
    # gold: sleeve stitching, the border, its inner line, the cord along the tail, the grommets
    braid = .5 + .5 * np.sin((X - Y) * math.pi / 5)                                 # the border's woven braid
    g_border = gold(.45 + .3 * braid + .25 * (blur(border, 2) - .5) + .05 * (thread_noise - .5))
    for m_, g_ in ((border, g_border), (inner, gold(np.full((H, W), .7))), (stitch_line, gold(np.full((H, W), .65))),
                   (cord, gold(.5 + .35 * np.sin((X + Y * .5) * math.pi / 3.5)))):
        rgb = rgb * (1 - m_[..., None]) + g_ * m_[..., None]
    brass = gold(.55 + .35 * np.clip((Y - np.array([g[1] for g in GROMMETS]).mean()) * -.08, -1, 1))
    rgb = rgb * (1 - rims[..., None]) + brass * rims[..., None]
    # the emblem
    m, ang, outline = EMBLEMS[house]()
    g_em, _ = stitch_fill(m, ang, .6, 3.4)
    rgb = rgb * (1 - m[..., None]) + g_em * m[..., None]
    if outline.any(): rgb = rgb * (1 - outline[..., None]) + gold(np.full((H, W), .55)) * outline[..., None]
    # a couched outline in the house's dark thread round the emblem and along the border
    dark = srgb_from(hexc(DARK[house]) ** 2.2)
    for mm in (m, border):
        ring = np.clip((blur(mm, 2) * 3.2 - 0.0) * (1 - mm), 0, 1)
        rgb = rgb * (1 - .9 * ring[..., None]) + dark * (.9 * ring[..., None])
    # the fringe
    a = np.maximum(alpha_cloth, fringe * (d_cloth > -1))
    fr = gold(np.clip(fr_t, 0, 1))
    rgb = np.where((fringe > alpha_cloth)[..., None], fr, rgb)
    return rgb, a

def srgb_from(lin):
    lin = np.clip(lin, 0, 1)
    return np.where(lin <= .0031308, lin * 12.92, 1.055 * np.power(lin, 1 / 2.4) - .055)

def save_rgba(path, rgb, a):
    arr = np.dstack([np.clip(rgb, 0, 1), np.clip(a, 0, 1)[..., None]])
    Image.fromarray((arr * 255 + .5).astype(np.uint8), 'RGBA').save(path)

if __name__ == '__main__':
    os.makedirs(OUT, exist_ok=True)
    for house, col in HOUSES.items():
        rgb, a = banner(house, col)
        save_rgba(os.path.join(OUT, f'fly-banner-{house}.png'), rgb, a)
        print('banner', house)
    gy, gx = np.gradient(blur(height, 1))
    n = np.dstack([-gx * 2.5, -gy * 2.5, np.ones((H, W))]); n /= np.linalg.norm(n, axis=-1, keepdims=True)
    # (green up: rows run down the image, so flip the y slope for the usual OpenGL convention three.js uses)
    n[..., 1] *= -1
    Image.fromarray(((n * .5 + .5) * 255 + .5).astype(np.uint8), 'RGB').save(os.path.join(OUT, 'fly-banner-normal.png'))
    print('normal')
