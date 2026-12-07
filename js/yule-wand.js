// Your own wand, in your hand at the foot of the screen, over a picture rendered in Blender: for the two games
// before the Ball (tree-game.js, bells-game.js). It is the wand the rest of the game puts in your hand (world.js's
// 'hand' stage: your wand's wood, length and spark), and it points wherever you point: with your finger, your wand
// or the mouse. Where it points, its light falls (a soft glow, and a thread of light from the tip); a spell sent
// from it streams from the tip to whatever it is aimed at.
import { clamp, lerp } from './core.js';
import { world } from './world.js';
import { wand } from './tracker.js';
import { fx } from './fx.js';

const rgba = (hex, a) => { const n = parseInt(hex.slice(1), 16); return `rgba(${n >> 16 & 255},${n >> 8 & 255},${n & 255},${a})`; };

export function yuleWand(ctx, plate, { light = '#ffe6a8', calm = false } = {}) {
  // the picture goes behind the 3D canvas, so the wand is drawn over it (and the cards and panels over both)
  plate.classList.add('yule-fixed');
  document.body.insertBefore(plate, document.getElementById('world'));
  world.set('hand');
  const gl = document.body.dataset.gl === '1';
  fx.showCursor = false;
  ctx.cleanups.push(() => { plate.remove(); if (world.name === 'hand') world.clear(); fx.showCursor = true; });

  const beams = [];                  // spells on their way: { from, to, t, dur, color, onArrive }
  let glowA = 0, shown = true;
  const me = {
    // where the wand is pointing (the pointer, in pixels), and where its tip is on screen
    aim: () => [wand.x * innerWidth, wand.y * innerHeight],
    visible: () => wand.visible,
    tip() {
      const p = gl && world.name === 'hand' ? world.wandTip() : null;
      if (p && shown) return [p.x, p.y];
      // no 3D on this computer (or the wand put away): a tip just below and right of where it points
      const [x, y] = me.aim(); return [lerp(x, innerWidth * .8, .35), lerp(y, innerHeight * 1.02, .35)];
    },
    show(on) { shown = on; world.showWand(on); },
    flick(amp = .5) { world.flickWand(amp); },
    // a spell streams from the tip to `to` (pixels; or a function giving them), arriving after `dur` seconds
    cast(to, { color = me.light, dur = calm ? .12 : .26, onArrive = null } = {}) {
      beams.push({ from: me.tip(), to, t: 0, dur, color, onArrive });
      world.flickWand(.35);
    },
    glow: 1,                         // how bright the light where it points is (0 hides it)
    light,                           // its colour
  };

  ctx.onUpdate(dt => {
    glowA += ((wand.visible && shown ? me.glow : 0) - glowA) * Math.min(1, dt * 8);
    for (let i = beams.length - 1; i >= 0; i--) {
      const b = beams[i]; b.t += dt;
      if (b.t >= b.dur && !b.done) {
        b.done = true;
        const to = typeof b.to === 'function' ? b.to() : b.to;
        fx.sparkle(to[0], to[1], { n: calm ? 6 : 16, color: b.color, speed: 120, life: .6 });
        b.onArrive?.();
      }
      if (b.t > b.dur + .35) beams.splice(i, 1);
    }
  });
  ctx.onDraw(g => {
    const [ax, ay] = me.aim(), [tx, ty] = me.tip();
    // no 3D: a plain wand drawn in 2D, from the hand at the corner of the screen to the tip
    if (!gl && shown && wand.visible) {
      const hx = lerp(tx, innerWidth * .86, .9), hy = lerp(ty, innerHeight * 1.1, .9);
      g.save(); g.lineCap = 'round'; g.strokeStyle = '#5a3a22'; g.lineWidth = 9; g.beginPath(); g.moveTo(hx, hy); g.lineTo(tx, ty); g.stroke();
      g.strokeStyle = '#8a5a34'; g.lineWidth = 4; g.beginPath(); g.moveTo(hx, hy); g.lineTo(tx, ty); g.stroke(); g.restore();
    }
    if (glowA > .02) {
      // a thread of light from the tip to where it points, and the light falling there
      g.save(); g.globalCompositeOperation = 'lighter';
      const lg = g.createLinearGradient(tx, ty, ax, ay);
      lg.addColorStop(0, rgba(me.light, .5 * glowA)); lg.addColorStop(1, rgba(me.light, .08 * glowA));
      g.strokeStyle = lg; g.lineWidth = 2.5; g.beginPath(); g.moveTo(tx, ty); g.lineTo(ax, ay); g.stroke();
      const R = 46, rg = g.createRadialGradient(ax, ay, 0, ax, ay, R);
      rg.addColorStop(0, rgba(me.light, .55 * glowA)); rg.addColorStop(.35, rgba(me.light, .2 * glowA)); rg.addColorStop(1, rgba(me.light, 0));
      g.fillStyle = rg; g.fillRect(ax - R, ay - R, 2 * R, 2 * R);
      g.fillStyle = rgba('#ffffff', .85 * glowA); g.beginPath(); g.arc(ax, ay, 3, 0, 6.283); g.fill();
      g.restore();
    }
    // spells on their way: a bright head with a tail of sparks
    for (const b of beams) {
      const to = typeof b.to === 'function' ? b.to() : b.to;
      const q = clamp(b.t / b.dur, 0, 1), e = 1 - (1 - q) ** 2;
      const mx = (b.from[0] + to[0]) / 2, my = Math.min(b.from[1], to[1]) - 40;           // a gentle arc
      const at = s => [(1 - s) ** 2 * b.from[0] + 2 * (1 - s) * s * mx + s * s * to[0], (1 - s) ** 2 * b.from[1] + 2 * (1 - s) * s * my + s * s * to[1]];
      const fade = b.t > b.dur ? Math.max(0, 1 - (b.t - b.dur) / .35) : 1;
      g.save(); g.globalCompositeOperation = 'lighter'; g.lineCap = 'round';
      const pts = []; for (let k = 0; k <= 14; k++) pts.push(at(Math.max(0, e - .45 + k / 14 * .45)));
      g.strokeStyle = rgba(b.color, .75 * fade); g.lineWidth = 4; g.shadowColor = b.color; g.shadowBlur = 14;
      g.beginPath(); pts.forEach((p, k) => g[k ? 'lineTo' : 'moveTo'](p[0], p[1])); g.stroke();
      const [hx, hy] = at(e);
      g.fillStyle = rgba('#ffffff', fade); g.beginPath(); g.arc(hx, hy, 5, 0, 6.283); g.fill();
      g.restore();
      if (!calm && b.t < b.dur && Math.random() < .6) fx.sparkle(hx, hy, { n: 1, color: b.color, speed: 40, life: .4, grav: 30 });
    }
  });
  return me;
}
