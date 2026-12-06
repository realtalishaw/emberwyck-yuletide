// Spell shapes, the shape recogniser, and the "stroke" detector that decides
// when a wand movement starts and ends (there is no pen-down in mid-air, so a
// stroke is whatever happens between two moments of holding still).

const PI = Math.PI;
const arc = (cx, cy, r, a0, a1, n = 36) => Array.from({ length: n + 1 }, (_, i) => {
  const a = a0 + (a1 - a0) * i / n;
  return [cx + r * Math.cos(a), cy + r * Math.sin(a)];
});
const wave = Array.from({ length: 41 }, (_, i) => { const t = i / 40; return [t * 1.8, .5 - .3 * Math.sin(t * PI * 3)]; });

// Paths are drawn in a loose unit box, y pointing down, in the direction the wand travels.
export const SPELLS = {
  candelume: {
    name: 'Candelume', say: 'CAN-deh-loom', kind: 'charm', color: '#fff1b8',
    does: 'Lights the tip of your wand like a candle.', hint: 'Up to a peak, then down again — like a candle flame.',
    path: [[0, 1], [.5, 0], [1, 1]],
  },
  driftaloft: {
    name: 'Driftaloft', say: 'DRIFT-ah-loft', kind: 'charm', color: '#bfe3ff',
    does: 'Makes objects float, light as a snowflake.', hint: 'Swish down, then flick up and away.',
    path: [[0, .25], [.38, 1], [1.05, 0]],
  },
  ribbonundo: {
    name: 'Ribbonundo', say: 'RIB-on-UN-doh', kind: 'charm', color: '#ffd27a',
    does: 'Unties ribbons and opens locks.', hint: 'A full circle, then straight down through it — a bauble on its ribbon.',
    path: [...arc(.5, .5, .5, -PI / 2, 1.5 * PI), [.5, 1.5]],
  },
  hearthflare: {
    name: 'Hearthflare', say: 'HARTH-flair', kind: 'charm', color: '#ff9a4a',
    does: 'Conjures a warm fire.', hint: 'Draw a flame: up, down, and close the triangle.',
    path: [[0, 1], [.5, 0], [1, 1], [0, 1]],
  },
  thawsplash: {
    name: 'Thawsplash', say: 'THAW-splash', kind: 'charm', color: '#7fd0ff',
    does: 'Melts snow into a jet of water.', hint: 'A rolling wave, from left to right.',
    path: wave,
  },
  frostguard: {
    name: 'Frostguard', say: 'FROST-gard', kind: 'defence', color: '#9fd0ff',
    does: 'Raises a shield of ice.', hint: 'One firm slash, straight down.',
    path: [[.5, 0], [.5, 1]],
  },
  snowbolt: {
    name: 'Snowbolt', say: 'SNOW-bolt', kind: 'defence', color: '#ff6a6a',
    does: 'Knocks your opponent back with a bolt of snow.', hint: 'Slash down to the left, then strike across to the right.',
    path: [[1, 0], [0, 1], [1.1, 1]],
  },
  unmitten: {
    name: 'Unmitten', say: 'un-MIT-en', kind: 'defence', color: '#ff8ad6',
    does: 'Knocks the wand from a staggered opponent’s mittens.', hint: 'Across, then sharply down.',
    path: [[0, 0], [1, 0], [1, 1]],
  },
  // ---- advanced duelling (Advanced Defence). Not for live duels: they have no answer on the other side yet.
  stillstrike: {
    name: 'Stillstrike', say: 'STILL-strike', kind: 'duel', color: '#ffe36a',
    does: 'Stuns your opponent where they stand, and breaks off whatever they were casting. A shield stops it.', hint: 'Thrust straight up, then a barb back down to the left.',
    path: [[.5, 1], [.5, 0], [0, .4]],
  },
  rimebind: {
    name: 'Rimebind', say: 'RIME-bind', kind: 'duel', color: '#a8f0ff',
    does: 'Freezes your opponent in their tracks. A shield will not stop it; only fire melts it.', hint: 'An hourglass: down across, straight up, and down across again.',
    path: [[0, 0], [1, 1], [1, 0], [0, 1]],
  },
  wrackthorn: {
    name: 'Wrackthorn', say: 'RACK-thorn', kind: 'duel', color: '#d0306a',
    does: 'A curse of thorns: pain and confusion for as long as you can hold it on them, and it bleeds you too. No shield stops it.', hint: 'A row of thorns: down, up, down, up, down.',
    path: [[0, 0], [.25, 1], [.5, 0], [.75, 1], [1, 0]],
  },
  // ---- advanced charms (Advanced Charms, and the Yuletide Ball's finale). `words` is what you say aloud;
  // the name is what the books call it. Rename a charm here and everything follows.
  glassveil: {
    name: 'Glassveil', words: 'Vitra Vela', say: 'VIT-ra VAY-la', kind: 'advanced', color: '#cfe9ff',
    does: 'Makes you clear as window glass, unseen, until it wears off.', hint: 'A windowpane: across the top, down, back along the bottom, and up to close it.',
    path: [[0, 0], [1, 0], [1, 1], [0, 1], [0, 0]],
  },
  hithercall: {
    name: 'Hithercall', words: 'Advenio', say: 'ad-VEN-ee-oh', kind: 'advanced', color: '#ffcf8a',
    does: 'Calls the thing you point at into your hand.', hint: 'A spiral, winding inward, the way you reel in a line.',
    path: Array.from({ length: 71 }, (_, i) => { const t = i / 70, a = -t * PI * 2.6, r = .5 * (1 - t * .8); return [.5 + r * Math.cos(a), .5 + r * Math.sin(a)]; }),
  },
  lanternsight: {
    name: 'Lanternsight', words: 'Aperilux', say: 'ah-PERR-ih-lux', kind: 'advanced', color: '#ffe7a8',
    does: 'A sweep of light that shows what has been hidden, for a few seconds.', hint: 'An eye: over the top from left to right, then back underneath.',
    path: [...Array.from({ length: 21 }, (_, i) => { const t = i / 20; return [t, .5 - .32 * Math.sin(t * PI)]; }), ...Array.from({ length: 20 }, (_, i) => { const t = 1 - (i + 1) / 20; return [t, .5 + .32 * Math.sin(t * PI)]; })],
  },
};
for (const [id, s] of Object.entries(SPELLS)) s.id = id;
export const CHARMS = ['candelume', 'driftaloft', 'ribbonundo', 'hearthflare', 'thawsplash'];
export const DEFENCE = ['frostguard', 'snowbolt', 'unmitten'];
export const ADVANCED = ['glassveil', 'hithercall', 'lanternsight'];
export const DUELLING = ['stillstrike', 'rimebind', 'wrackthorn'];

// ---------- geometry ----------
const d2 = (a, b) => Math.hypot(a[0] - b[0], a[1] - b[1]);
export function pathLen(p) { let l = 0; for (let i = 1; i < p.length; i++) l += d2(p[i - 1], p[i]); return l; }

export function resample(pts, n) {
  const I = pathLen(pts) / (n - 1);
  if (!(I > 0)) return Array.from({ length: n }, () => pts[0].slice());
  const src = pts.map(p => p.slice());
  const out = [src[0].slice()];
  let D = 0;
  for (let i = 1; i < src.length; i++) {
    const d = d2(src[i - 1], src[i]);
    if (d > 0 && D + d >= I) {
      const t = (I - D) / d;
      const q = [src[i - 1][0] + t * (src[i][0] - src[i - 1][0]), src[i - 1][1] + t * (src[i][1] - src[i - 1][1])];
      out.push(q); src.splice(i, 0, q); D = 0;
    } else D += d;
  }
  while (out.length < n) out.push(src[src.length - 1].slice());
  return out.slice(0, n);
}

function bbox(pts) {
  let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
  for (const [x, y] of pts) { if (x < x0) x0 = x; if (x > x1) x1 = x; if (y < y0) y0 = y; if (y > y1) y1 = y; }
  return { x0, y0, x1, y1, w: x1 - x0, h: y1 - y0 };
}

// Scale a path to fit a box of `size` px (longest side) centred on cx, cy.
export function fitPath(path, cx, cy, size) {
  const b = bbox(path), s = size / Math.max(b.w, b.h, 1e-6);
  const ox = (b.x0 + b.x1) / 2, oy = (b.y0 + b.y1) / 2;
  return path.map(([x, y]) => [cx + (x - ox) * s, cy + (y - oy) * s]);
}
export const densify = (pts, step) => resample(pts, Math.max(2, Math.round(pathLen(pts) / step) + 1));

function normalize(pts) {
  let cx = 0, cy = 0;
  for (const p of pts) { cx += p[0]; cy += p[1]; }
  cx /= pts.length; cy /= pts.length;
  const b = bbox(pts), s = Math.max(b.w, b.h, 1e-6);
  return pts.map(p => [(p[0] - cx) / s, (p[1] - cy) / s]);
}
const rotate = (pts, a) => { const c = Math.cos(a), s = Math.sin(a); return pts.map(([x, y]) => [x * c - y * s, x * s + y * c]); };
function trimStart(pts, len) {
  let acc = 0;
  for (let i = 1; i < pts.length; i++) { acc += d2(pts[i - 1], pts[i]); if (acc >= len) return pts.slice(i - 1); }
  return pts;
}
function meanDist(a, b) { let d = 0; for (let i = 0; i < a.length; i++) d += d2(a[i], b[i]); return d / a.length; }

// ---------- recogniser ----------
const N = 48;
const ANGLES = [-.3, -.15, 0, .15, .3];
const TPL = {};
for (const [id, s] of Object.entries(SPELLS)) TPL[id] = normalize(resample(s.path, N));

export const ACCEPT = .56;
export const MARGIN = .04;

// Returns [{id, score}] best first. Direction matters; size and position do not.
export function recognize(pts, allowed) {
  if (!pts || pts.length < 4) return [];
  const total = pathLen(pts);
  // The stroke may include a little lead-in before the real shape, so also try it with the start trimmed.
  const variants = [pts, trimStart(pts, total * .12), trimStart(pts, total * .24)].map(v => resample(v, N));
  const rotated = variants.map(v => ANGLES.map(a => normalize(a ? rotate(v, a) : v)));
  const out = [];
  for (const id of allowed) {
    if (!TPL[id]) continue;
    let best = Infinity;
    rotated.forEach((set, vi) => { for (const c of set) { const d = meanDist(c, TPL[id]) + vi * .012; if (d < best) best = d; } });
    out.push({ id, score: 1 - best / .45 });
  }
  return out.sort((a, b) => b.score - a.score);
}
export function bestMatch(pts, allowed) {
  const r = recognize(pts, allowed);
  if (r.length && r[0].score >= ACCEPT && (r.length < 2 || r[0].score - r[1].score >= MARGIN)) return r[0].id;
  return null;
}

// ---------- stroke detector ----------
export class StrokeCapture {
  constructor({ hold = .3, minLen = .16, startSpeed = .32, stopSpeed = .11 } = {}) {
    Object.assign(this, { hold, minLen, startSpeed, stopSpeed });
    this.reset();
  }
  reset() { this.drawing = false; this.pts = []; this.prev = null; this.anchor = null; this.speed = 0; this.still = 0; this.len = 0; this.time = 0; this.lost = 0; this.t0 = 0; }
  finish(H) {
    const out = { pts: this.pts, len: this.len, t0: this.t0 };
    this.drawing = false; this.pts = []; this.still = 0; this.speed = 0;
    return out.len >= this.minLen * H && out.pts.length >= 6 ? out : null;
  }
  // x, y in px; H = screen height in px. Returns a finished stroke or null.
  update(x, y, visible, dt, H) {
    if (!visible) {
      this.lost += dt; this.prev = null;
      if (this.drawing && this.lost > .45) return this.finish(H);
      return null;
    }
    this.lost = 0;
    if (!this.prev) { this.prev = [x, y]; this.anchor = [x, y]; return null; }
    const inst = Math.hypot(x - this.prev[0], y - this.prev[1]) / Math.max(dt, .001) / H;
    this.speed += (Math.min(inst, 4) - this.speed) * Math.min(1, dt * 20);
    this.prev = [x, y];
    if (!this.drawing) {
      if (this.speed < this.stopSpeed) this.anchor = [x, y];
      if (this.speed > this.startSpeed) {
        this.drawing = true; this.pts = [this.anchor || [x, y], [x, y]];
        this.len = d2(this.pts[0], this.pts[1]); this.still = 0; this.time = 0; this.t0 = performance.now();
      }
      return null;
    }
    this.time += dt;
    const last = this.pts[this.pts.length - 1], dd = Math.hypot(x - last[0], y - last[1]);
    if (dd > 3) { this.pts.push([x, y]); this.len += dd; }
    this.still = this.speed < this.stopSpeed ? this.still + dt : 0;
    if (this.still >= this.hold || this.time > 7) { this.anchor = [x, y]; return this.finish(H); }
    return null;
  }
}

// ---------- medallion (the little gold-ringed spell badge) ----------
export function medallion(id, size = 92) {
  const sp = SPELLS[id];
  const p = fitPath(sp.path, 50, 57, 38);
  const d = p.map((q, i) => (i ? 'L' : 'M') + q[0].toFixed(1) + ' ' + q[1].toFixed(1)).join(' ');
  const a = p[p.length - 1];
  let b = p[p.length - 2];
  for (let i = p.length - 2; i >= 0; i--) { b = p[i]; if (d2(a, b) > 4) break; }
  const ang = Math.atan2(a[1] - b[1], a[0] - b[0]);
  const wing = s => [a[0] + 7 * Math.cos(ang + s * 2.6), a[1] + 7 * Math.sin(ang + s * 2.6)].map(v => v.toFixed(1)).join(' ');
  const label = sp.name.toUpperCase(), fs = label.length > 12 ? 6.3 : 8.4;
  return `<svg class="medal" viewBox="0 0 100 100" width="${size}" height="${size}" aria-label="${sp.name}">
<defs><path id="arc-${id}" d="M 13 50 A 37 37 0 0 1 87 50"/></defs>
<circle cx="50" cy="50" r="48" fill="#4a0e14" stroke="#e8c36a" stroke-width="2"/>
<circle cx="50" cy="50" r="43.5" fill="none" stroke="#e8c36a" stroke-width=".7" opacity=".65"/>
<text font-family="Cinzel, serif" font-weight="600" font-size="${fs}" letter-spacing=".6" fill="#f6e3a1" text-anchor="middle"><textPath href="#arc-${id}" startOffset="50%">${label}</textPath></text>
<path d="${d}" fill="none" stroke="#f1cf7c" stroke-width="2.6" stroke-linecap="round" stroke-linejoin="round"/>
<path d="M ${wing(1)} L ${a[0].toFixed(1)} ${a[1].toFixed(1)} L ${wing(-1)}" fill="none" stroke="#f1cf7c" stroke-width="2.6" stroke-linecap="round" stroke-linejoin="round"/>
<circle cx="${p[0][0].toFixed(1)}" cy="${p[0][1].toFixed(1)}" r="3" fill="#fff3c4"/>
</svg>`;
}
