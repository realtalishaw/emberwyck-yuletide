// Finds the wand itself in a camera frame.
//
// Whatever the player is holding — a stick, a pencil, a chopstick, a toy wand —
// looks the same to a camera: a thin, straight, evenly coloured bar poking out
// of a hand. So we look for exactly that. We walk a circle just outside the
// hand looking for a thin bar crossing it, then follow each bar outward, pixel
// by pixel, until it stops. Where it stops is the end of the wand.
//
// "Thin bar" test at a point: the pixel differs from the pixels a little way
// off on BOTH sides, and those two sides look alike. That rejects plain edges
// (a doorframe, the outline of an arm) and anything wide (the forearm, a face).

const clamp = (v, a, b) => v < a ? a : v > b ? b : v;

// frame: { data: RGBA bytes, w, h }.  hand: { cx, cy, R, s } in pixels —
// centre of the hand, a radius that contains all of it, and its size (wrist to knuckle).
// Returns the bars found, longest first: { x0, y0, x1, y1, len, resp, density, color, dx, dy, through }
// where (x1, y1) is the far end, and `through` marks a line that also carries on behind the hand.
export function findSticks(frame, hand, opt = {}) {
  const { data, w: W, h: H } = frame;
  const { cx, cy, R, s } = hand;
  const thr = opt.thr ?? 11;
  const sides = [clamp(.13 * s, 4, 14), clamp(.27 * s, 8, 30)];
  const C = [0, 0, 0], L = [0, 0, 0], Rt = [0, 0, 0];

  const inside = (x, y) => x >= 1 && y >= 1 && x < W - 1 && y < H - 1;
  function avg(out, x, y, dx, dy, span, n) {
    let r = 0, g = 0, b = 0;
    for (let k = 0; k < n; k++) {
      const t = n === 1 ? 0 : (k / (n - 1) * 2 - 1) * span;
      const xi = clamp(Math.round(x + dx * t), 0, W - 1), yi = clamp(Math.round(y + dy * t), 0, H - 1);
      const i = (yi * W + xi) * 4;
      r += data[i]; g += data[i + 1]; b += data[i + 2];
    }
    out[0] = r / n; out[1] = g / n; out[2] = b / n;
  }
  const d3 = (a, b) => (Math.abs(a[0] - b[0]) + Math.abs(a[1] - b[1]) + Math.abs(a[2] - b[2])) / 3;

  // How bar-like is the picture at (x, y), for a bar running along (dx, dy)? Leaves the bar's colour in C.
  function ridge(x, y, dx, dy, span = 4) {
    if (!inside(x, y)) return -1;
    avg(C, x, y, dx, dy, span, span > 1 ? 5 : 3);
    let best = -1e9;
    for (const w of sides) {
      avg(L, x - dy * w, y + dx * w, dx, dy, span, 3);
      avg(Rt, x + dy * w, y - dx * w, dx, dy, span, 3);
      const r = Math.min(d3(C, L), d3(C, Rt)) - .6 * d3(L, Rt);
      if (r > best) best = r;
    }
    return best;
  }

  // 1. Seeds: thin bars crossing a circle around the hand.
  function seeds(r) {
    const n = Math.max(48, Math.round(2 * Math.PI * r / 1.5));
    const resp = new Float32Array(n);
    for (let i = 0; i < n; i++) {
      const a = i / n * 2 * Math.PI, dx = Math.cos(a), dy = Math.sin(a);
      resp[i] = ridge(cx + dx * r, cy + dy * r, dx, dy);
    }
    const win = Math.max(3, Math.round(.14 * s / 1.5)), out = [];
    for (let i = 0; i < n; i++) {
      if (resp[i] < thr) continue;
      let top = true;
      for (let k = -win; k <= win && top; k++) { const v = resp[(i + k + n) % n]; if (v > resp[i] || (v === resp[i] && k < 0)) top = false; }
      if (top) { const a = i / n * 2 * Math.PI; out.push({ a, x: cx + Math.cos(a) * r, y: cy + Math.sin(a) * r, r: resp[i], ring: r }); }
    }
    return out.sort((p, q) => q.r - p.r).slice(0, 8);
  }

  // 2. Follow a bar outward from a seed until it ends.
  function follow(seed) {
    const x0 = seed.x, y0 = seed.y;
    // which way does it run? (roughly away from the hand, but the wand need not point straight out)
    let bestA = seed.a, bestS = -1e9;
    for (let k = -5; k <= 5; k++) {
      const a = seed.a + k * .16, dx = Math.cos(a), dy = Math.sin(a);
      let sum = 0;
      for (const t of [.16 * s, .32 * s, .48 * s]) {
        let m = -5;
        for (const o of [-2, 0, 2]) m = Math.max(m, ridge(x0 + dx * t - dy * o, y0 + dy * t + dx * o, dx, dy));
        sum += Math.min(m, 40);
      }
      sum -= Math.abs(k) * .6;
      if (sum > bestS) { bestS = sum; bestA = a; }
    }
    let dx = Math.cos(bestA), dy = Math.sin(bestA);
    const step = 2, maxLen = 7 * s;
    // A short break is fine (the wand crossing a busy bit of background). After a longer one we only
    // carry on if what lies beyond is clearly more of the same bar, dead in line — otherwise that was the end.
    const smallGap = Math.max(3, Math.round(.12 * s / step)), bigGap = Math.round(.3 * s / step), prove = Math.round(.22 * s / step);
    let lx = x0, ly = y0, hits = 0, tried = 0, miss = 0, sumR = 0, len = 0, solid = null, since = 0;
    const col = [0, 0, 0], here = [0, 0, 0], trail = [];
    while (len < maxLen) {
      const qx = lx + dx * step * (miss + 1), qy = ly + dy * step * (miss + 1);
      if (!inside(qx, qy)) break;
      const jumping = miss > smallGap || solid;
      let best = -1e9, bo = 0;
      for (const o of jumping ? [-1.5, 0, 1.5] : [-3, -1.5, 0, 1.5, 3]) {
        const r = ridge(qx - dy * o, qy + dx * o, dx, dy) - Math.abs(o) * .4;
        if (r > best) { best = r; bo = o; here[0] = C[0]; here[1] = C[1]; here[2] = C[2]; }
      }
      const sameStuff = hits < 6 || d3(here, col) < (jumping ? 40 : 75);
      if (best >= thr && sameStuff) {
        if (miss > smallGap && !solid) { solid = { lx, ly, hits, tried, sumR, n: trail.length }; since = 0; }
        lx = qx - dy * bo; ly = qy + dx * bo;
        tried += miss + 1; miss = 0; hits++; sumR += best;
        if (solid && ++since >= prove) solid = null;                    // proved itself: it really is the same bar
        for (let c = 0; c < 3; c++) col[c] += (here[c] - col[c]) / hits;
        len = Math.hypot(lx - x0, ly - y0);
        if (len > .3 * s && !solid) { dx = (lx - x0) / len; dy = (ly - y0) / len; }
        if (hits % 4 === 0) trail.push(lx, ly);
      } else if (++miss > (solid ? smallGap : bigGap)) break;
    }
    if (solid) { ({ lx, ly, hits, tried, sumR } = solid); trail.length = solid.n; }
    if (hits < 5) return null;
    const mean = sumR / hits;
    // sharpen the end: back up a little, then creep forward in half-pixel steps while it still looks like the bar
    let ex = lx - dx * 8, ey = ly - dy * 8, gap = 0;
    for (let t = -8; t <= 8 && gap < 4; t += .5) {
      const r = ridge(lx + dx * t, ly + dy * t, dx, dy, 1);
      if (r >= Math.max(thr * .7, mean * .5) && d3(C, col) < 75) { ex = lx + dx * t; ey = ly + dy * t; gap = 0; } else gap++;
    }
    len = Math.hypot(ex - x0, ey - y0);
    // must be straight
    let dev = 0;
    for (let i = 0; i < trail.length; i += 2) dev = Math.max(dev, Math.abs((trail[i] - x0) * dy - (trail[i + 1] - y0) * dx));
    if (dev > Math.max(3.5, .07 * len)) return null;
    // a wand is held IN the hand, so its line has to run through the hand, not just past it
    if (Math.abs((cx - x0) * dy - (cy - y0) * dx) > .65 * R) return null;
    const cut = ex < 10 || ey < 10 || ex > W - 11 || ey > H - 11;      // runs off the picture: we cannot see its end
    return { cut, x0, y0, x1: ex, y1: ey, len: len + (seed.ring - ring1), resp: mean, density: hits / Math.max(1, tried), color: col.map(Math.round), dx, dy };
  }

  const ring1 = R + .1 * s, ring2 = ring1 + .4 * s;
  const found = [];
  for (const seed of [...seeds(ring1), ...seeds(ring2)]) {
    const k = follow(seed);
    if (k && k.len >= .25 * s && k.density >= .6) found.push(k);
  }
  found.sort((a, b) => b.len - a.len);
  const out = [];
  for (const k of found) if (!out.some(o => Math.hypot(o.x1 - k.x1, o.y1 - k.y1) < .22 * s)) out.push(k);
  // A line that carries on out of the far side of the hand as well is something in the room
  // (a shelf, a cable) that the hand happens to be in front of — a wand is held by one end.
  for (const a of out) for (const b of out) {
    if (a === b || a.dx * b.dx + a.dy * b.dy > -.94) continue;
    const apart = Math.abs((b.x0 - a.x0) * a.dy - (b.y0 - a.y0) * a.dx);
    if (apart < .22 * s && Math.min(a.len, b.len) > .8 * s) a.through = b.through = true;
  }
  return out;
}

// Which of the bars is the wand? Longer, crisper bars score higher. Once the
// wand has been fitted we also know roughly where its end sits relative to the
// hand (`expect`: one or more likely positions, in the same pixel units) and
// what colour it is, and both count heavily (`trust` says how far to believe `expect`). `centre` and `arm` say where the hand is and which way
// the forearm leaves it. Returns { stick, score } or null.
export function pickStick(sticks, { s, expect = [], trust = 1, color = null, minLen = .35, centre = null, arm = null } = {}) {
  let best = null, top = 0;
  for (const k of sticks) {
    if (k.cut || k.len < minLen * s) continue;
    let sc = Math.min(k.len / s, 4) * Math.sqrt(Math.min(1, k.resp / 28)) * k.density;
    if (k.through) sc *= .25;
    // Things on the forearm side of the hand are cuffs, watch straps and sleeve seams far more often than wands.
    if (centre && arm) {
      const vx = k.x0 - centre[0], vy = k.y0 - centre[1];
      const cos = (vx * arm[0] + vy * arm[1]) / ((Math.hypot(vx, vy) || 1) * (Math.hypot(arm[0], arm[1]) || 1));
      if (cos > .75) sc *= .3;
    }
    if (expect.length) {
      let d = Infinity;
      for (const e of expect) d = Math.min(d, Math.hypot(k.x1 - e[0], k.y1 - e[1]) / s);
      sc *= 1 - .85 * trust * (1 - Math.exp(-((d / 1.1) ** 2)));
    }
    if (color) {
      const dc = (Math.abs(k.color[0] - color[0]) + Math.abs(k.color[1] - color[1]) + Math.abs(k.color[2] - color[2])) / 3;
      sc *= .4 + .6 * Math.exp(-((dc / 50) ** 2));
    }
    k.score = sc;
    if (sc > top) { top = sc; best = k; }
  }
  return best && top >= .3 ? { stick: best, score: top } : null;
}
