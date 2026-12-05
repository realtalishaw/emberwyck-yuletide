// The 2D overlay drawn on top of everything: wand cursor and trail, the stroke
// being cast, sparkles, and whatever the current scene wants to chalk up.
import { $ } from './core.js';

const cv = $('#fx');
const g = cv.getContext('2d');

// Round the corners off a line of points (Chaikin: each pass cuts every corner, twice the points);
// k, how fresh each point is, is blended along with it. The ends stay where they are.
function smoothen(p, passes = 3) {
  for (let s = 0; s < passes && p.length > 2; s++) {
    const q = [p[0]];
    for (let i = 0; i < p.length - 1; i++) {
      const a = p[i], b = p[i + 1];
      q.push({ x: a.x * .75 + b.x * .25, y: a.y * .75 + b.y * .25, k: a.k * .75 + b.k * .25 },
        { x: a.x * .25 + b.x * .75, y: a.y * .25 + b.y * .75, k: a.k * .25 + b.k * .75 });
    }
    q.push(p[p.length - 1]);
    p = q;
  }
  return p;
}
// A ribbon through the points, width(k) wide, filled as one shape so nothing overlaps and doubles up
// (overlapping round line ends are what made bright dots along the old trail). Round at the head.
function ribbon(p, width) {
  const L = [], R = [];
  for (let i = 0; i < p.length; i++) {
    const a = p[Math.max(0, i - 1)], b = p[Math.min(p.length - 1, i + 1)];
    let dx = b.x - a.x, dy = b.y - a.y;
    const d = Math.hypot(dx, dy) || 1, w = width(p[i].k) / 2;
    dx /= d; dy /= d;
    L.push(p[i].x - dy * w, p[i].y + dx * w); R.push(p[i].x + dy * w, p[i].y - dx * w);
  }
  const h = p[p.length - 1], hw = width(h.k) / 2;
  g.beginPath();
  g.moveTo(L[0], L[1]);
  for (let i = 2; i < L.length; i += 2) g.lineTo(L[i], L[i + 1]);
  const t = p[p.length - 2], ang = Math.atan2(h.y - t.y, h.x - t.x);
  g.arc(h.x, h.y, hw, ang + Math.PI / 2, ang - Math.PI / 2, true);
  for (let i = R.length - 2; i >= 0; i -= 2) g.lineTo(R[i], R[i + 1]);
  g.closePath(); g.fill();
}
const rgba = (hex, a) => {
  const n = /^#[0-9a-f]{6}/i.test(hex) ? parseInt(hex.slice(1, 7), 16) : 0xffe2a0;
  return `rgba(${n >> 16 & 255},${n >> 8 & 255},${n & 255},${a})`;
};

export const fx = {
  W: innerWidth, H: innerHeight, g,
  color: '#ffe2a0',
  parts: [], trail: [], stroke: null, showCursor: true, clock: 0,

  resize() {
    const d = Math.min(devicePixelRatio || 1, 2);
    this.W = innerWidth; this.H = innerHeight;
    cv.width = Math.round(this.W * d); cv.height = Math.round(this.H * d);
    g.setTransform(d, 0, 0, d, 0, 0);
  },

  sparkle(x, y, { n = 8, color, speed = 140, life = .8, size = 2.4, grav = 40 } = {}) {
    for (let i = 0; i < n; i++) {
      const a = Math.random() * 6.283, v = speed * (.25 + Math.random());
      this.parts.push({ x, y, vx: Math.cos(a) * v, vy: Math.sin(a) * v, life: life * (.6 + Math.random() * .7), age: 0, size: size * (.6 + Math.random()), color: color || this.color, grav, rot: Math.random() * 3 });
    }
    if (this.parts.length > 900) this.parts.splice(0, this.parts.length - 900);
  },

  star(x, y, r, color, alpha = 1, rot = 0) {
    g.globalAlpha = alpha; g.fillStyle = color;
    g.beginPath();
    for (let i = 0; i < 8; i++) {
      const rr = i % 2 ? r * .3 : r, a = rot + i * Math.PI / 4;
      g.lineTo(x + Math.cos(a) * rr, y + Math.sin(a) * rr);
    }
    g.closePath(); g.fill(); g.globalAlpha = 1;
  },

  path(pts, { color = '#f6e3a1', width = 6, alpha = 1, dash = null, glow = false } = {}) {
    if (!pts || pts.length < 2) return;
    g.save();
    g.lineCap = 'round'; g.lineJoin = 'round'; g.strokeStyle = color;
    g.setLineDash(dash || []);
    // a glowing line is smoothed into curves and softened with a blur, so it flows like light
    if (glow) pts = smoothen(pts.map(([x, y]) => ({ x, y, k: 1 })), 2).map(p => [p.x, p.y]);
    const draw = (w, a, blur = 0) => {
      g.lineWidth = w; g.globalAlpha = a; g.shadowBlur = blur; g.shadowColor = color;
      g.beginPath(); g.moveTo(pts[0][0], pts[0][1]);
      for (let i = 1; i < pts.length; i++) g.lineTo(pts[i][0], pts[i][1]);
      g.stroke();
    };
    if (glow) { g.globalCompositeOperation = 'lighter'; draw(width * 2.6, alpha * .22, 24); draw(width, alpha * .9, 8); g.strokeStyle = '#fff'; draw(width * .35, alpha * .7); }
    else draw(width, alpha);
    g.restore();
  },

  text(str, x, y, { size = 18, color = '#f6e3a1', alpha = 1, weight = 600 } = {}) {
    g.save();
    g.font = `${weight} ${size}px Cinzel, Georgia, serif`; g.textAlign = 'center'; g.textBaseline = 'middle';
    g.globalAlpha = alpha; g.shadowColor = 'rgba(0,0,0,.85)'; g.shadowBlur = 8;
    g.fillStyle = color; g.fillText(str, x, y);
    g.restore();
  },

  frame(dt, wand, drawers) {
    const { W, H } = this;
    this.clock += dt;
    g.clearRect(0, 0, W, H);
    for (const d of drawers) d(g, W, H);

    if (this.stroke && this.stroke.length > 1) this.path(this.stroke, { color: this.color, width: 5, glow: true });

    g.globalCompositeOperation = 'lighter';
    const ps = this.parts;
    for (let i = ps.length - 1; i >= 0; i--) {
      const p = ps[i];
      p.age += dt;
      if (p.age >= p.life) { ps.splice(i, 1); continue; }
      p.vy += p.grav * dt; p.vx *= .985; p.x += p.vx * dt; p.y += p.vy * dt;
      const k = 1 - p.age / p.life;
      this.star(p.x, p.y, p.size * (1 + k) * 1.3, p.color, k, p.rot + p.age * 3);
    }
    g.globalCompositeOperation = 'source-over';

    const now = this.clock;
    // the stream of light behind the wand tip: one smooth ribbon, thinning and fading to nothing at its
    // tail, with a soft glow around a white-hot core, shedding the odd mote of light when it moves fast
    const LIFE = .5, tr = this.trail;
    if (wand.visible && this.showCursor) tr.push({ x: wand.x * W, y: wand.y * H, t: now });
    while (tr.length && now - tr[0].t > LIFE) tr.shift();
    if (tr.length > 2 && this.showCursor) {
      const pts = smoothen(tr.map(p => ({ x: p.x, y: p.y, k: Math.max(0, 1 - (now - p.t) / LIFE) })));
      const head = pts[pts.length - 1], tail = pts[0];
      if (Math.hypot(head.x - tail.x, head.y - tail.y) > 3) {
        const fade = (hex, a) => { const gr = g.createLinearGradient(tail.x, tail.y, head.x, head.y); gr.addColorStop(0, rgba(hex, 0)); gr.addColorStop(.55, rgba(hex, a * .55)); gr.addColorStop(1, rgba(hex, a)); return gr; };
        g.save(); g.globalCompositeOperation = 'lighter'; g.shadowColor = this.color;
        g.shadowBlur = 34; g.fillStyle = fade(this.color, .26); ribbon(pts, k => 3 + k * 26);
        g.shadowBlur = 14; g.fillStyle = fade(this.color, .5); ribbon(pts, k => 1 + k * 11);
        g.shadowBlur = 4; g.fillStyle = fade('#ffffff', .8); ribbon(pts, k => k * 3.6);
        g.restore();
        const a = tr[tr.length - 2], b = tr[tr.length - 1], speed = Math.hypot(b.x - a.x, b.y - a.y) / Math.max(dt, .001);
        if (speed > 300 && Math.random() < dt * speed / 90) this.sparkle(b.x, b.y, { n: 1, speed: 25, life: .7, size: 1.5, grav: -15 });
      }
    }
    if (wand.visible && this.showCursor) {
      const x = wand.x * W, y = wand.y * H;
      const halo = g.createRadialGradient(x, y, 0, x, y, 26);
      halo.addColorStop(0, 'rgba(255,255,255,.55)'); halo.addColorStop(.3, this.color + '55'); halo.addColorStop(1, 'rgba(255,255,255,0)');
      g.globalCompositeOperation = 'lighter';
      g.fillStyle = halo; g.beginPath(); g.arc(x, y, 26, 0, 7); g.fill();
      this.star(x, y, 11 + Math.sin(now * 6) * 1.5, '#ffffff', .95, now * 1.5);
      g.globalCompositeOperation = 'source-over';
    }
  },
};
