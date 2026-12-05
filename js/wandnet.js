// The learned wand finder.
//
// A small neural network (models/wandnet.onnx, trained on labelled pictures of
// a player holding wand-like things) looks at a shrunken camera frame and
// paints three maps: where the wand's TIP is, where the GRIP is (the point
// where the wand comes out of the hand), and where the wand's body lies.
// It needs no hand detection, so it keeps working when the hand is at the
// edge of the picture, in shadow, or blurred. It runs entirely in the browser.

const ORT = 'https://cdn.jsdelivr.net/npm/onnxruntime-web@1.17.3/dist/';
const STRIDE = 4;

let ort = null, session = null, small = null, sctx = null, input = null, inW = 0, inH = 0;

export async function loadWandNet(url = 'models/wandnet.onnx') {
  ort = await import(/* @vite-ignore */ `${ORT}esm/ort.min.js`);
  ort.env.wasm.wasmPaths = ORT;
  session = await ort.InferenceSession.create(url, { executionProviders: ['wasm'], graphOptimizationLevel: 'all' });
  return true;
}
export const wandNetReady = () => !!session;

// The likeliest spots in one map — its local peaks, best first, each placed to a fraction of a cell:
// { x, y } in network-input pixels and how sure (0..1).
function peaks(m, off, w, h, K, min) {
  const found = [];
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    const v = m[off + y * w + x];
    if (v < min) continue;
    let top = true;
    for (let dy = -1; dy <= 1 && top; dy++) for (let dx = -1; dx <= 1; dx++) {
      if (!dx && !dy) continue;
      const xx = x + dx, yy = y + dy;
      if (xx < 0 || yy < 0 || xx >= w || yy >= h) continue;
      const n = m[off + yy * w + xx];
      if (n > v || (n === v && (dy < 0 || (dy === 0 && dx < 0)))) { top = false; break; }
    }
    if (top) found.push({ x, y, v });
  }
  found.sort((a, b) => b.v - a.v);
  const out = [];
  for (const f of found) {
    if (out.length >= K) break;
    if (out.some(o => Math.abs(o.px - f.x) <= 3 && Math.abs(o.py - f.y) <= 3)) continue;
    let sx = 0, sy = 0, sum = 0;
    for (let y = Math.max(0, f.y - 2); y <= Math.min(h - 1, f.y + 2); y++) for (let x = Math.max(0, f.x - 2); x <= Math.min(w - 1, f.x + 2); x++) { const v = m[off + y * w + x]; sx += v * x; sy += v * y; sum += v; }
    out.push({ px: f.x, py: f.y, x: (sx / sum + .5) * STRIDE, y: (sy / sum + .5) * STRIDE, c: f.v });
  }
  return out;
}

// source: anything drawImage accepts (the <video>, or a canvas). mirror: flip left-right, as the game shows it.
// Returns, in the source's own pixel size (after mirroring):
//   tips, grips — candidate spots, best first: [{ p: [x, y], sure }]
//   link(a, b)  — how much "wand body" (0..1) the network sees along the line from point a to point b
//   tip, grip, tipSure, gripSure, body — the single best of each, for convenience (null / 0 if it saw nothing)
export async function findWand(source, sw, sh, { mirror = true, long = 320 } = {}) {
  if (!session) return null;
  const k = long / Math.max(sw, sh);
  const w = Math.max(32, Math.round(sw * k / 16) * 16), h = Math.max(32, Math.round(sh * k / 16) * 16);
  if (!small) { small = document.createElement('canvas'); sctx = small.getContext('2d', { willReadFrequently: true }); }
  if (w !== inW || h !== inH) { small.width = inW = w; small.height = inH = h; input = new Float32Array(3 * w * h); }
  if (mirror) sctx.setTransform(-1, 0, 0, 1, w, 0); else sctx.setTransform(1, 0, 0, 1, 0, 0);
  sctx.drawImage(source, 0, 0, w, h);
  const px = sctx.getImageData(0, 0, w, h).data, n = w * h;
  for (let i = 0, j = 0; i < n; i++, j += 4) { input[i] = px[j]; input[n + i] = px[j + 1]; input[2 * n + i] = px[j + 2]; }
  const res = await session.run({ image: new ort.Tensor('float32', input, [1, 3, h, w]) });
  const maps = res.maps.data, mw = res.maps.dims[3], mh = res.maps.dims[2], mn = mw * mh;
  const fx = sw / w, fy = sh / h;
  const link = (a, b) => {
    let body = 0, cnt = 0;
    for (let i = 1; i < 12; i++) {
      const x = Math.round((a[0] + (b[0] - a[0]) * i / 12) / fx / STRIDE - .5), y = Math.round((a[1] + (b[1] - a[1]) * i / 12) / fy / STRIDE - .5);
      if (x >= 0 && y >= 0 && x < mw && y < mh) { body += maps[2 * mn + y * mw + x]; cnt++; }
    }
    return cnt ? body / cnt : 0;
  };
  const list = (off, K, min) => peaks(maps, off, mw, mh, K, min).map(q => ({ p: [q.x * fx, q.y * fy], sure: q.c }));
  const tips = list(0, 4, .1), grips = list(mn, 3, .15);
  const t = tips[0], g = grips[0];
  return { tips, grips, link, tip: t ? t.p : null, grip: g ? g.p : null, tipSure: t ? t.sure : 0, gripSure: g ? g.sure : 0, body: t && g ? link(g.p, t.p) : 0, maps, mw, mh };
}
