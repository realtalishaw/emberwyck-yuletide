// The 2D overlay drawn on top of everything: wand cursor and trail, the stroke
// being cast, sparkles, and whatever the current scene wants to chalk up.
import { $ } from './core.js';

const cv = $('#fx');
const g = cv.getContext('2d');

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
    const draw = (w, a) => {
      g.lineWidth = w; g.globalAlpha = a;
      g.beginPath(); g.moveTo(pts[0][0], pts[0][1]);
      for (let i = 1; i < pts.length; i++) g.lineTo(pts[i][0], pts[i][1]);
      g.stroke();
    };
    if (glow) { g.globalCompositeOperation = 'lighter'; draw(width * 3.4, alpha * .1); draw(width * 2, alpha * .22); }
    draw(width, alpha);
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
    if (wand.visible && this.showCursor) this.trail.push({ x: wand.x * W, y: wand.y * H, t: now });
    while (this.trail.length && now - this.trail[0].t > .32) this.trail.shift();
    if (this.trail.length > 1 && this.showCursor) {
      g.save(); g.globalCompositeOperation = 'lighter'; g.lineCap = 'round'; g.strokeStyle = this.color;
      for (let i = 1; i < this.trail.length; i++) {
        const a = this.trail[i - 1], b = this.trail[i], k = 1 - (now - b.t) / .32;
        g.globalAlpha = k * .5; g.lineWidth = 1 + k * 5;
        g.beginPath(); g.moveTo(a.x, a.y); g.lineTo(b.x, b.y); g.stroke();
      }
      g.restore();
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
