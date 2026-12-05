"""Train the wand finder (models/wandnet.onnx) from labelled pictures.

    cd training
    ARCH=large WEIGHTS=weights/mobilenet_v3_large-8738ca79.pth SC_LO=.38 SC_HI=1.4 \
      python3 train.py ../models/wandnet 40 none ../training-data/frames:../training-data/labels.json \
                                                 ../training-data/webcam:../training-data/webcam/labels.json

Arguments: where to save (no extension), how many rounds, "none" to train on everything or "block" to hold
some frames back and report accuracy on them, then one or more  pictures-folder:labels-file  pairs.
Needs PyTorch, torchvision, OpenCV and NumPy. Labels come from label.html (and capture.html for webcam snapshots).
"""
import sys, json, time, os, numpy as np, torch, cv2
from wandnet import *

def is_val(name, mode):
    if mode == 'none': return False
    parts = name.split('.')[0].split('_'); kind, num = parts[0], int(parts[-1])
    if kind == 'p': return num % 5 == 0
    return (num // 10) % 5 == 2            # whole ten-frame stretches of video held out, so neighbours cannot leak

def loss_fn(logit, tgt):                   # CenterNet-style focal loss on each map
    p = torch.sigmoid(logit).clamp(1e-4, 1 - 1e-4); pos = (tgt > .95).float()
    l = -(pos * (1 - p) ** 2 * torch.log(p) + (1 - pos) * (1 - tgt) ** 4 * p ** 2 * torch.log(1 - p))
    return l.sum() / (pos.sum() + logit.shape[0])

def evaluate(net, split, dev, detail=False, mult=1.0):
    net.eval(); errs, miss, fp, n_neg, rows = [], 0, 0, 0, []
    with torch.no_grad():
        for it in split:
            im0 = image(it); H, W = im0.shape[:2]; sc = BASE * mult / max(H, W); size = (int(round(W * sc / 16)) * 16, int(round(H * sc / 16)) * 16)
            img = cv2.resize(im0, size, interpolation=cv2.INTER_AREA).astype(np.float32).transpose(2, 0, 1)
            hm = torch.sigmoid(net(prep(net, torch.from_numpy(img[None]).to(dev))))[0].cpu().numpy()
            px, py, c = peak(hm[0]); fx, fy = W / size[0], H / size[1]
            if it['tip'] is None: n_neg += 1; fp += c > .3; rows.append((it['name'], None, round(c, 2))); continue
            e = float(np.hypot(px * fx - it['tip'][0], py * fy - it['tip'][1])); rows.append((it['name'], round(e), round(c, 2)))
            if c < .3: miss += 1; continue
            errs.append(e)
    net.train(); n = len(errs) + miss; errs = np.array(errs) if errs else np.array([999.])
    out = dict(n=len(split), found=round(len(errs) / max(1, n), 2), median=round(float(np.median(errs)), 1), within20=round(float((errs < 20).sum() / max(1, n)), 2), within40=round(float((errs < 40).sum() / max(1, n)), 2), false_alarms=f'{fp}/{n_neg}')
    return (out, rows) if detail else out

def main():
    out_prefix, EPOCHS, VAL = sys.argv[1], int(sys.argv[2]), sys.argv[3]
    dev = 'cuda' if torch.cuda.is_available() else 'mps' if torch.backends.mps.is_available() else 'cpu'
    items = [it for pair in sys.argv[4:] for it in load_items(*pair.rsplit(':', 1))]
    tr = [it for it in items if not is_val(it['name'], VAL)]; va = [it for it in items if is_val(it['name'], VAL)]
    print(f'{len(items)} labelled frames: {len(tr)} train, {len(va)} held out; with wand {sum(it["tip"] is not None for it in items)}', flush=True)
    ARCH = os.environ.get('ARCH', 'tiny')
    net = (WandNet() if ARCH == 'tiny' else WandNetP(ARCH, os.environ.get('WEIGHTS'))).to(dev); print(ARCH, 'params', n_params(net), dev, flush=True)
    STEPS, BS = int(os.environ.get('STEPS', 80)), int(os.environ.get('BATCH', 16))
    if ARCH == 'tiny':
        opt = torch.optim.AdamW(net.parameters(), 2e-3, weight_decay=1e-4); peak_lr = 3e-3
    else:                                   # the borrowed part learns more gently than the new part
        back = list(net.stages.parameters()); new = [p for n, p in net.named_parameters() if not n.startswith('stages.')]
        opt = torch.optim.AdamW([{'params': back}, {'params': new}], 1e-3, weight_decay=1e-4); peak_lr = [8e-4, 3e-3]
    sched = torch.optim.lr_scheduler.OneCycleLR(opt, peak_lr, total_steps=EPOCHS * STEPS, pct_start=.1)
    loader = torch.utils.data.DataLoader(TrainSet(tr, STEPS * BS), batch_size=BS, num_workers=int(os.environ.get('WORKERS', 8)), persistent_workers=True, drop_last=True)
    t0 = time.time(); net.train()
    for ep in range(EPOCHS):
        tot = 0
        for x, y in loader:
            x = prep(net, x.to(dev)); y = y.to(dev)
            l = loss_fn(net(x), y); opt.zero_grad(); l.backward(); opt.step(); sched.step(); tot += l.item()
        if ep % 5 == 4 or ep == EPOCHS - 1:
            print(f'ep {ep + 1} loss {tot / STEPS:.3f} {time.time() - t0:.0f}s', 'held-out', evaluate(net, va, dev) if va else '-', flush=True)
    print('train set', evaluate(net, tr, dev), flush=True)
    for label, pre in (('webcam snapshots', 'w_'), ('phone photos', 'p_'), ('phone videos', 'v')):
        part = [it for it in va if it['name'].startswith(pre)]
        if part: print('held-out,', label, 'only', evaluate(net, part, dev), flush=True)
    for m in (.75, .5, .35):
        if va: print('held-out at', m, 'size', evaluate(net, va, dev, mult=m), flush=True)
    if va:
        _, rows = evaluate(net, va, dev, True); print('held-out detail', rows, flush=True)
    torch.save(net.state_dict(), out_prefix + '.pt')
    net.eval().cpu(); d = Deploy(net) if ARCH == 'tiny' else DeployP(net)
    torch.onnx.export(d, torch.zeros(1, 3, 240, 320), out_prefix + '.onnx', input_names=['image'], output_names=['maps'], opset_version=13, dynamic_axes={'image': {2: 'h', 3: 'w'}, 'maps': {2: 'h4', 3: 'w4'}})
    print('saved', out_prefix + '.onnx', os.path.getsize(out_prefix + '.onnx'), 'bytes')

if __name__ == '__main__':
    main()
