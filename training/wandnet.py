# A small network that looks at a camera frame and says where the wand's tip and grip are.
import math, json, os, random, sys
import numpy as np, cv2, torch, torch.nn as nn, torch.nn.functional as F

STRIDE = 4
BASE = float(os.environ.get('BASE', 320))
SC_LO, SC_HI = float(os.environ.get('SC_LO', .65)), float(os.environ.get('SC_HI', 1.5))   # how much bigger/smaller than usual the training pictures get

def conv(i, o, k=3, s=1, d=1, g=1):
    return nn.Sequential(nn.Conv2d(i, o, k, s, (k // 2) * d, dilation=d, groups=g, bias=False), nn.BatchNorm2d(o), nn.ReLU6(inplace=True))

class Block(nn.Module):           # depthwise-separable residual block
    def __init__(s, c, d=1):
        super().__init__(); s.a = conv(c, c, 3, 1, d, g=c); s.b = nn.Sequential(nn.Conv2d(c, c, 1, bias=False), nn.BatchNorm2d(c))
    def forward(s, x): return F.relu6(x + s.b(s.a(x)))

class WandNet(nn.Module):
    def __init__(s, w=(24, 40, 72, 112)):
        super().__init__()
        s.s2 = nn.Sequential(conv(3, w[0], 3, 2), conv(w[0], w[0]))
        s.s4 = nn.Sequential(conv(w[0], w[1], 3, 2), Block(w[1]), Block(w[1]))
        s.s8 = nn.Sequential(conv(w[1], w[2], 3, 2), Block(w[2]), Block(w[2]), Block(w[2], 2))
        s.s16 = nn.Sequential(conv(w[2], w[3], 3, 2), Block(w[3]), Block(w[3], 2), Block(w[3], 3), Block(w[3], 2), Block(w[3]))
        s.u8 = conv(w[3] + w[2], w[2], 1); s.r8 = Block(w[2])
        s.u4 = conv(w[2] + w[1], w[1], 1); s.r4 = nn.Sequential(Block(w[1]), Block(w[1]))
        s.head = nn.Conv2d(w[1], 3, 1)          # tip, grip, wand body
        nn.init.constant_(s.head.bias, -3.0)
    def forward(s, x):
        a = s.s2(x); b = s.s4(a); c = s.s8(b); d = s.s16(c)
        c = s.r8(s.u8(torch.cat([F.interpolate(d, size=c.shape[-2:], mode='bilinear', align_corners=False), c], 1)))
        b = s.r4(s.u4(torch.cat([F.interpolate(c, size=b.shape[-2:], mode='bilinear', align_corners=False), b], 1)))
        return s.head(b)

class Deploy(nn.Module):          # what the game runs: 0-255 RGB in, 0-1 maps out
    def __init__(s, net): super().__init__(); s.net = net
    def forward(s, x): return torch.sigmoid(s.net(x / 255.0 - 0.5))

class HSwish(nn.Module):          # written out in plain operations so it runs everywhere (Apple GPU, browser)
    def forward(s, x): return x * F.relu6(x + 3) / 6
class HSig(nn.Module):
    def forward(s, x): return F.relu6(x + 3) / 6
def plain_acts(m):
    for n, c in m.named_children():
        if isinstance(c, nn.Hardswish): setattr(m, n, HSwish())
        elif isinstance(c, nn.Hardsigmoid): setattr(m, n, HSig())
        else: plain_acts(c)

class WandNetP(nn.Module):       # the same job, built on a MobileNetV3 that has already learned to see (ImageNet)
    own_norm = True
    def __init__(s, arch='small', weights=None):
        super().__init__()
        import torchvision
        if arch == 'small': m = torchvision.models.mobilenet_v3_small(); cuts, ch, d = (2, 4, 9, 12), (16, 24, 48, 96), 64
        else: m = torchvision.models.mobilenet_v3_large(); cuts, ch, d = (4, 7, 13, 16), (24, 40, 112, 160), 96
        if weights: m.load_state_dict(torch.load(weights, map_location='cpu', weights_only=True))
        plain_acts(m); f = m.features
        s.stages = nn.ModuleList([f[:cuts[0]], f[cuts[0]:cuts[1]], f[cuts[1]:cuts[2]], f[cuts[2]:cuts[3]]])
        s.lat = nn.ModuleList([nn.Conv2d(c, d, 1) for c in ch])
        s.smooth = nn.ModuleList([nn.Sequential(conv(d, d, 3, g=d), conv(d, d, 1)) for _ in ch[:-1]])
        s.head = nn.Sequential(conv(d, d, 3, g=d), conv(d, d, 1), nn.Conv2d(d, 3, 1)); nn.init.constant_(s.head[-1].bias, -3.0)
        s.register_buffer('mean', torch.tensor([0.485, 0.456, 0.406]).view(1, 3, 1, 1) * 255)
        s.register_buffer('std', torch.tensor([0.229, 0.224, 0.225]).view(1, 3, 1, 1) * 255)
    def forward(s, x):            # x: 0-255 RGB
        x = (x - s.mean) / s.std; feats = []
        for st in s.stages: x = st(x); feats.append(x)
        y = s.lat[3](feats[3])
        for i in (2, 1, 0): y = s.smooth[i](s.lat[i](feats[i]) + F.interpolate(y, size=feats[i].shape[-2:], mode='bilinear', align_corners=False))
        return s.head(y)

class DeployP(nn.Module):
    def __init__(s, net): super().__init__(); s.net = net
    def forward(s, x): return torch.sigmoid(s.net(x))

def prep(net, x255): return x255 if getattr(net, 'own_norm', False) else x255 / 255 - .5

def n_params(m): return sum(p.numel() for p in m.parameters())

# ---------- data ----------
def load_items(frames_dir, labels_path):
    labels = json.load(open(labels_path))
    items = []
    for name, L in sorted(labels.items()):
        p = os.path.join(frames_dir, name)
        if not os.path.exists(p): continue
        if L.get('blur'): continue                        # no usable answer
        items.append(dict(name=name, path=p, tip=L.get('tip'), base=L.get('base')))
    return items

def heat(h, w, x, y, sig):
    ys, xs = np.mgrid[0:h, 0:w].astype(np.float32)
    return np.exp(-((xs - x) ** 2 + (ys - y) ** 2) / (2 * sig * sig))

def seg(h, w, a, b, wid):
    ys, xs = np.mgrid[0:h, 0:w].astype(np.float32)
    vx, vy = b[0] - a[0], b[1] - a[1]; l2 = vx * vx + vy * vy + 1e-6
    t = np.clip(((xs - a[0]) * vx + (ys - a[1]) * vy) / l2, 0, 1)
    d = np.hypot(xs - a[0] - vx * t, ys - a[1] - vy * t)
    return np.exp(-(d ** 2) / (2 * wid * wid))

_cache = {}
def image(item):
    if item['path'] not in _cache: _cache[item['path']] = cv2.cvtColor(cv2.imread(item['path']), cv2.COLOR_BGR2RGB)
    return _cache[item['path']]

def sample(item, size, rng, train=True):
    img = image(item); H, W = img.shape[:2]
    base_scale = BASE / max(H, W)                          # the game works on a frame about 320 long
    if train:
        sc = base_scale * math.exp(rng.uniform(math.log(SC_LO), math.log(SC_HI))); ang = (rng.choice([90, -90]) if rng.random() < .12 else 0) + rng.uniform(-30, 30); flip = rng.random() < .5
        cx, cy = W / 2 + rng.uniform(-.22, .22) * W, H / 2 + rng.uniform(-.22, .22) * H
        if item['tip'] is not None and rng.random() < .5:  # often centre near the wand so it is rarely cropped away
            q = item['tip'] if rng.random() < .6 else item['base']; cx, cy = q[0] + rng.uniform(-90, 90), q[1] + rng.uniform(-90, 90)
    else:
        sc, ang, flip, cx, cy = base_scale, 0, False, W / 2, H / 2
    M = cv2.getRotationMatrix2D((cx, cy), ang, sc); M[0, 2] += size[0] / 2 - cx; M[1, 2] += size[1] / 2 - cy
    if flip: M = np.array([[-1, 0, size[0] - 1], [0, 1, 0]], np.float64) @ np.vstack([M, [0, 0, 1]])
    out = cv2.warpAffine(img, M[:2], size, flags=cv2.INTER_AREA if sc < .7 else cv2.INTER_LINEAR, borderMode=cv2.BORDER_REPLICATE if train and rng.random() < .5 else cv2.BORDER_CONSTANT, borderValue=[float(rng.uniform(0, 255)) for _ in range(3)] if train else 0).astype(np.float32)
    tf = lambda p: (M[0, 0] * p[0] + M[0, 1] * p[1] + M[0, 2], M[1, 0] * p[0] + M[1, 1] * p[1] + M[1, 2])
    if train:
        g = rng.uniform(.6, 1.6); out = 255 * (out / 255) ** g                                  # exposure curve
        out = (out - 128) * rng.uniform(.6, 1.3) + 128 + rng.uniform(-35, 35)                   # contrast, brightness
        out *= np.array([rng.uniform(.85, 1.15) for _ in range(3)], np.float32)                 # colour cast
        if rng.random() < .3: out = out * rng.uniform(.5, .9) + rng.uniform(40, 110)            # haze / glare
        if rng.random() < .25: gray = out.mean(2, keepdims=True); out = gray + (out - gray) * rng.uniform(.2, .8)
        if rng.random() < .35:
            k = rng.choice([3, 5, 7, 9]); ker = np.zeros((k, k), np.float32); a = rng.uniform(0, math.pi)
            for t in np.linspace(-(k // 2), k // 2, 2 * k): ker[int(round(k // 2 + t * math.sin(a))), int(round(k // 2 + t * math.cos(a)))] = 1
            out = cv2.filter2D(out, -1, ker / ker.sum())                                         # motion blur
        elif rng.random() < .3: out = cv2.GaussianBlur(out, (0, 0), rng.uniform(.5, 1.6))
        out += rng.normal(0, rng.uniform(1, 9), out.shape).astype(np.float32)                    # sensor noise
        out = np.clip(out, 0, 255)
    h, w = size[1] // STRIDE, size[0] // STRIDE
    tgt = np.zeros((3, h, w), np.float32); pts = np.full(4, -1, np.float32)
    if item['tip'] is not None:
        t, b = tf(item['tip']), tf(item['base']); t4, b4 = (t[0] / STRIDE, t[1] / STRIDE), (b[0] / STRIDE, b[1] / STRIDE)
        tgt[0] = heat(h, w, t4[0] - .5, t4[1] - .5, 1.6); tgt[1] = heat(h, w, b4[0] - .5, b4[1] - .5, 1.6)
        tgt[2] = seg(h, w, (b4[0] - .5, b4[1] - .5), (t4[0] - .5, t4[1] - .5), 1.1)
        pts[:] = [t[0], t[1], b[0], b[1]]
    return out.transpose(2, 0, 1), tgt, pts

def peak(hm):
    """sub-cell peak of one map -> (x, y in input pixels, confidence)"""
    h, w = hm.shape; i = int(hm.argmax()); y, x = divmod(i, w); c = float(hm[y, x])
    x0, x1, y0, y1 = max(0, x - 2), min(w, x + 3), max(0, y - 2), min(h, y + 3)
    win = hm[y0:y1, x0:x1]; ys, xs = np.mgrid[y0:y1, x0:x1]; s = win.sum() + 1e-9
    return ((win * xs).sum() / s + .5) * STRIDE, ((win * ys).sum() / s + .5) * STRIDE, c

class TrainSet(torch.utils.data.Dataset):
    def __init__(s, items, n, size=(256, 256)): s.items, s.n, s.size = items, n, size
    def __len__(s): return s.n
    def __getitem__(s, i):
        r = np.random.default_rng([int(torch.randint(0, 2 ** 31, (1,)).item()), i])
        x, y, _ = sample(s.items[int(r.integers(len(s.items)))], s.size, r, True)
        return torch.from_numpy(x), torch.from_numpy(y)
