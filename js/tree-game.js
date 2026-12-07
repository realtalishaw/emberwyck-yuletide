// Dressing the Great Tree: an optional game before the Yuletide Ball (the 'tree' seal on the grounds, open once
// Charms is done). The Great Hall's fir stands bare (rendered in Blender: blender/tree.py → media/tree-bare.webp,
// with media/tree.json saying where its hooks, its top and the basket are). Your own wand is in your hand
// (yule-wand.js). Point it at a glass ornament in the basket and hold it there to choose it, then draw Driftaloft
// (the game's own spell-drawing, as in Charms): the spell leaps from your wand, and the ornament hangs from its tip
// on a thread of light; bring it near a glowing hook and it clicks on. Eight of them (media/ornaments.webp,
// rendered in the same light), then the star the same way, carried to the top; then draw Candelume and the tree
// lights from the star down, in your house's colour (media/tree-glow.webp: what the lights add, tinted here).
// The same with a finger, a wand or the mouse.
// Marked on speed and neatness; the best mark is kept in save.data.yule.tree and paid in house points once.
import { el, esc, save, clamp, lerp, gradeOf } from './core.js';
import { fx } from './fx.js';
import { world } from './world.js';
import { wand } from './tracker.js';
import { sfx } from './sfx.js';
import { SPELLS, CHARMS, medallion } from './gestures.js';
import { hudTitle, setBackdrop, banner, byMouse, helpButton, makeCaster, castHelp } from './ui.js';
import { yuleWand } from './yule-wand.js';
import { picture, notes, still } from './films.js';
import { houseOf, classAward } from './school.js';

const W0 = 1920, H0 = 1080;
const ORN = 8;                                   // ornaments to hang; the ninth cell of the sheet is the star
const LIFT = 30;                                 // seconds a Driftaloft holds an ornament up
export const yule = () => { const d = save.data; if (!d.yule || typeof d.yule !== 'object') d.yule = {}; return d.yule; };

// a colour between two (#rrggbb), as #rrggbb
function mixHex(a, b, t) {
  const p = h => [1, 3, 5].map(i => parseInt(h.slice(i, i + 2), 16));
  const A = p(a), B = p(b);
  return '#' + A.map((v, i) => Math.round(v + (B[i] - v) * t).toString(16).padStart(2, '0')).join('');
}

// What you are asked to do, top centre, with the charm's medallion and how to do it (as in the classes).
// The spell's medallion shows its shape (start at the dot, end at the arrow): the guide for drawing it.
function taskPanel(ctx, id, text) {
  const t = el('p', { class: 'combo-title', text }), help = el('p', { class: 'combo-help', text: '' }), how = el('p', { class: 'combo-help yt-how', text: '' });
  const medal = el('div', { class: 'combo-item now', html: medallion(id, 104) + `<span>${SPELLS[id].name}</span>` });
  const wrap = el('div', { class: 'combo-wrap task-wrap yt-task' }, t, el('div', { class: 'combo' }, medal), help, how);
  ctx.ui.append(wrap);
  return {
    set(s) { t.textContent = s; }, help(s) { help.textContent = s ?? ''; },
    // drawing wanted now: the medallion glows, and the line on how to draw goes under it
    draw(on) { wrap.classList.toggle('yt-draw', !!on); how.textContent = on ? castHelp() : ''; },
    spell(sid) { medal.innerHTML = medallion(sid, 104) + `<span>${SPELLS[sid].name}</span>`; },
    remove() { wrap.remove(); },
  };
}

// A parchment card with buttons; resolves with the index of the one chosen.
export function card(ctx, { title, html, options, cls = '' }) {
  return new Promise(res => {
    const panel = el('div', { class: `panel parchment center-panel yule-card ${cls}` },
      el('h2', { text: title }), el('div', { class: 'panel-body', html }),
      el('div', { class: 'row' }, options.map((o, i) => el('button', {
        class: 'btn' + (i ? ' ghost' : ''), 'data-wand': true, text: o,
        onclick: () => { if (!ctx.alive) return; sfx.click(); panel.remove(); res(i); },
      }))));
    ctx.ui.append(panel);
  });
}

// A rendered still that covers the window (as 'object-fit: cover'), and the map from its pixels to the window.
export function stillView() {
  const v = { k: 1, ox: 0, oy: 0 };
  v.fit = () => { v.k = Math.max(innerWidth / W0, innerHeight / H0); v.ox = (innerWidth - W0 * v.k) / 2; v.oy = (innerHeight - H0 * v.k) / 2; };
  v.at = ([x, y]) => [v.ox + x * W0 * v.k, v.oy + y * H0 * v.k];
  v.fit();
  return v;
}

export async function tree(ctx) {
  const d = save.data, house = houseOf(d);
  setBackdrop(''); world.clear(); hudTitle('The Great Hall · Dressing the Tree');
  const calm = still();

  // ---------- the hall ----------
  const stage = el('div', { class: 'yule-plate yt-plate', 'aria-hidden': 'true' });
  // your wand, in your hand over the hall (the hall goes behind it)
  const Wd = yuleWand(ctx, stage, { light: SPELLS.driftaloft.color, calm });
  const sheet = new Image(); sheet.src = 'media/ornaments.webp';
  const [base, glowImg, N, O] = await Promise.all([picture('tree-bare.webp', 'yp-base'), picture('tree-glow.webp', 'yp-glow-src'), notes('tree.json'), notes('ornaments.json'),
    new Promise(r => { sheet.onload = sheet.onerror = r; })]);
  if (!ctx.alive) return;
  if (!base || !N) { banner('The Great Hall could not be reached just now.', 2600); await ctx.wait(2.4); if (ctx.alive) ctx.go('hub'); return; }
  stage.append(base);
  const V = stillView();
  // the lights: what they add to the hall, tinted with the house colour, drawn over it ('screen') and revealed by a mask
  const tint = mixHex(house ? house.color : '#ffd27a', '#fff1d6', .22);
  let glow = null;
  if (glowImg) {
    glow = el('canvas', { class: 'yp-glow' });
    glow.width = glowImg.naturalWidth; glow.height = glowImg.naturalHeight;
    const g = glow.getContext('2d');
    g.drawImage(glowImg, 0, 0);
    g.globalCompositeOperation = 'multiply'; g.fillStyle = tint; g.fillRect(0, 0, glow.width, glow.height);
    g.globalCompositeOperation = 'lighter'; g.globalAlpha = .35; g.drawImage(glow, 0, 0);       // a little brighter, as house colours are darker than white
    stage.append(glow);
  }
  const sheetOK = sheet.complete && sheet.naturalWidth > 0;

  // ---------- where everything is, at this window size ----------
  const L = { hooks: [], star: [0, 0], basket: [0, 0], bpx: 100, ball: 40, starW: 80 };
  const layout = () => {
    V.fit();
    L.hooks = N.hooks.map(h => ({ p: V.at(h.at), r: Math.max(17, h.px * 1.25 * V.k) }));
    L.ball = Math.max(26, N.hooks.reduce((s, h) => s + h.px, 0) / N.hooks.length * 2.7 * V.k);   // an ornament's ball, across
    L.star = V.at(N.star); L.starW = Math.max(46, N.starPx * 1.35 * V.k);
    L.basket = V.at(N.basket); L.bpx = N.basketPx * V.k;
  };
  layout();
  addEventListener('resize', layout); ctx.cleanups.push(() => removeEventListener('resize', layout));

  // ---------- the ornaments ----------
  const cells = (O && O.cells) || [];
  const SH = O ? O.size : [2304, 384], CW = SH[0] / 9;
  const IN_BASKET = [[-.27, -.03], [-.09, -.08], [.1, -.07], [.28, -.02], [-.18, .05], [.01, .03], [.19, .05], [.04, -.16]];
  const orns = Array.from({ length: ORN }, (_, i) => ({ i, state: 'basket', hook: -1, x: 0, y: 0, size: 1, sway: Math.random() * 6, rot: (Math.random() - .5) * .5 }));
  const basketAt = o => { const [dx, dy] = IN_BASKET[o.i]; return [L.basket[0] + dx * L.bpx, L.basket[1] + dy * L.bpx - L.ball * .55]; };
  const FALLBACK = ['#b3122a', '#1d7a46', '#d9a63a', '#1e2f7a', '#cfd6e6', '#6a2a8a', '#cfe8ff', '#c9806a'];
  // one ornament, hung by its loop at (x, y), its ball `ball` px across
  function drawOrn(g, i, x, y, ball, { alpha = 1, rot = 0, glowC = null } = {}) {
    g.save(); g.translate(x, y); g.rotate(rot); g.globalAlpha = alpha;
    if (glowC) { g.shadowColor = glowC; g.shadowBlur = ball * .6; }
    if (sheetOK && cells[i]) {
      const s = ball / (CW * .6), ax = cells[i].top[0] * SH[0] - i * CW, ay = cells[i].top[1] * SH[1];
      g.drawImage(sheet, i * CW, 0, CW, SH[1], -ax * s, -ay * s, CW * s, SH[1] * s);
    } else {                                           // no sheet: a plain glass ball on its cap
      const r = ball / 2, gr = g.createRadialGradient(-r * .35, r * 1.15 - r * .35, r * .1, 0, r * 1.15, r);
      gr.addColorStop(0, '#fff'); gr.addColorStop(.25, FALLBACK[i]); gr.addColorStop(1, '#100');
      g.fillStyle = gr; g.beginPath(); g.arc(0, r * 1.15, r, 0, 6.283); g.fill();
      g.fillStyle = '#d9b45a'; g.fillRect(-r * .2, 0, r * .4, r * .25);
    }
    g.restore();
  }
  function drawStar(g, x, y, w, alpha = 1, shine = 0) {
    g.save(); g.globalAlpha = alpha;
    if (shine > 0) {                                   // its own glow, once it shines
      const gr = g.createRadialGradient(x, y, 0, x, y, w * 1.6);
      gr.addColorStop(0, `rgba(255,236,170,${.55 * shine})`); gr.addColorStop(1, 'rgba(255,200,90,0)');
      g.globalCompositeOperation = 'lighter'; g.fillStyle = gr; g.fillRect(x - w * 2, y - w * 2, w * 4, w * 4); g.globalCompositeOperation = 'source-over';
    }
    if (sheetOK && cells[8]) {
      const s = w / (CW * .9), cy = SH[1] * .46;
      g.drawImage(sheet, 8 * CW, 0, CW, SH[1], x - CW / 2 * s, y - cy * s, CW * s, SH[1] * s);
    } else fx.star(x, y, w / 2, '#ffd56a', alpha, -Math.PI / 2);
    g.restore();
  }

  // ---------- state ----------
  const free = new Set(L.hooks.map((_, i) => i));
  let phase = 'intro', chosen = null, hover = null, hoverT = 0, held = null, age = 0, hung = 0;
  const COLOUR = { emberhart: 'red', quillmoor: 'blue', hearthwell: 'gold', duskthorn: 'violet' };
  let star = { state: 'basket', shine: 0 }, lightsT = -1;
  const stats = { slips: 0, drops: 0, neat: [], t0: 0, t1: 0 };
  const starBase = () => [L.basket[0] + .62 * L.bpx, L.basket[1] + .02 * L.bpx];

  // ---------- drawing (on a canvas of its own in the hall, so the cards stay on top) ----------
  const layer = el('canvas', { class: 'yp-orn' });
  stage.append(layer);
  const lg = layer.getContext('2d');
  ctx.onDraw(() => {
    const dpr = Math.min(2, devicePixelRatio || 1), cw = Math.round(innerWidth * dpr), ch = Math.round(innerHeight * dpr);
    if (layer.width !== cw || layer.height !== ch) { layer.width = cw; layer.height = ch; }
    const g = lg;
    g.setTransform(1, 0, 0, 1, 0, 0); g.clearRect(0, 0, cw, ch); g.setTransform(dpr, 0, 0, dpr, 0, 0);
    const holdR = HOOK_HOLD();
    // the hooks still free: a soft gold ring each, brighter (and filling) when an ornament is brought near
    if (phase === 'hang' && held) for (const h of free) {
      const { p, r } = L.hooks[h], near = held && held.near === h;
      const pulse = calm ? .8 : .65 + Math.sin(age * 3 + h) * .2;
      g.save(); g.strokeStyle = '#ffe2a0'; g.lineWidth = near ? 3.5 : 2; g.globalAlpha = near ? .95 : .5 * pulse;
      g.shadowColor = '#ffcf7a'; g.shadowBlur = 12;
      g.beginPath(); g.arc(p[0], p[1], r * (near ? 1.05 : .9), 0, 6.283); g.stroke();
      if (near) { g.lineWidth = 5; g.globalAlpha = 1; g.beginPath(); g.arc(p[0], p[1], r * 1.25, -Math.PI / 2, -Math.PI / 2 + 6.283 * clamp(held.hold / holdR, 0, 1)); g.stroke(); }
      g.restore();
      fx.star(p[0], p[1], 4, '#fff3c4', .9 * pulse, age);
    }
    // hung ornaments, swaying a little on their hooks
    for (const o of orns) if (o.state === 'hung') {
      const { p } = L.hooks[o.hook];
      const sw = calm ? 0 : Math.sin(age * 1.6 + o.sway) * .05 * Math.exp(-Math.max(0, age - o.at) * .25) + Math.sin(age * .7 + o.sway) * .015;
      const pop = o.at ? clamp((age - o.at) / .25, 0, 1) : 1;
      drawOrn(g, o.i, p[0], p[1], L.ball * lerp(1.25, 1, pop), { rot: sw });
    }
    // the basket's ornaments (the chosen one lifted a little, glowing)
    for (const o of orns) if (o.state === 'basket') {
      const [x, y] = basketAt(o), on = chosen === o, hv = hover === o && !chosen;
      const lift = on ? (calm ? 6 : 6 + Math.sin(age * 4) * 2) : 0;
      drawOrn(g, o.i, x, y - lift, L.ball * .86, { rot: o.rot, glowC: on ? SPELLS.driftaloft.color : hv ? '#fff1c0' : null });
    }
    // the star, waiting by the basket (glowing once chosen), then crowning the tree
    if (star.state === 'basket') {
      const [x, y] = starBase(), on = chosen === 'star';
      if (on) { g.save(); g.shadowColor = SPELLS.driftaloft.color; g.shadowBlur = 24; }
      drawStar(g, x, y - (on ? (calm ? 6 : 6 + Math.sin(age * 4) * 2) : 0), L.starW * .7, 1, on ? .5 : 0);
      if (on) g.restore();
    }
    if (star.state === 'top') drawStar(g, L.star[0], L.star[1], L.starW, 1, star.shine);
    // the top of the tree, waiting for the star: a ring like the hooks'
    if (held && held.star) {
      const near = held.near !== null, p = L.star, r = L.starW * .75, pulse = calm ? .8 : .65 + Math.sin(age * 3) * .2;
      g.save(); g.strokeStyle = '#ffe2a0'; g.lineWidth = near ? 3.5 : 2.5; g.globalAlpha = near ? .95 : .6 * pulse; g.shadowColor = '#ffcf7a'; g.shadowBlur = 14;
      g.beginPath(); g.arc(p[0], p[1], r, 0, 6.283); g.stroke();
      if (near) { g.lineWidth = 5; g.globalAlpha = 1; g.beginPath(); g.arc(p[0], p[1], r * 1.2, -Math.PI / 2, -Math.PI / 2 + 6.283 * clamp(held.hold / holdR, 0, 1)); g.stroke(); }
      g.restore();
    }
    // what is in the air, hanging from your wand
    if (held) {
      if (held.star) drawStar(g, held.x, held.y, L.starW * .85, 1, .6);
      else drawOrn(g, held.o.i, held.x, held.y, L.ball * 1.2, { rot: calm ? 0 : Math.sin(age * 2.2) * .08, glowC: SPELLS.driftaloft.color });
      if (held.left < 4) {                             // the charm wearing off
        const cy = held.star ? held.y : held.y + L.ball * .7, rr = held.star ? L.starW * .7 : L.ball * .95;
        g.save(); g.strokeStyle = SPELLS.driftaloft.color; g.globalAlpha = .7; g.lineWidth = 3;
        g.beginPath(); g.arc(held.x, cy, rr, -Math.PI / 2, -Math.PI / 2 + 6.283 * held.left / 4); g.stroke(); g.restore();
      }
    }
  });

  // ---------- what to do next, on the effects canvas over everything ----------
  ctx.onDraw(g => {
    const pulse = calm ? .8 : .6 + Math.sin(age * 4) * .25;
    // what pointing at would do: a ring that fills as you hold your wand there
    const tg = aiming() && aim.on;
    if (tg) {
      const q = clamp(aim.t / CHARGE(), 0, 1), [x, y] = tg.at;
      g.save(); g.strokeStyle = '#fff4cc'; g.shadowColor = '#ffe2a0'; g.shadowBlur = 14; g.lineCap = 'round';
      g.globalAlpha = .35; g.lineWidth = 3; g.beginPath(); g.arc(x, y, tg.r, 0, 6.283); g.stroke();
      g.globalAlpha = 1; g.lineWidth = 5; g.beginPath(); g.arc(x, y, tg.r, -Math.PI / 2, -Math.PI / 2 + 6.283 * q); g.stroke();
      g.restore();
    } else if (!busy && !(held && !held.star)) {
      // the next thing: what to point at (pulsing, with a little arrow), or, once chosen, a reminder to draw the spell
      const casting = !held && (chosen || phase === 'light');
      const spot = held ? [...L.star, L.starW * .95]
        : phase === 'hang' ? (chosen ? [...basketAt(chosen).map((v, i) => v + (i ? L.ball * .5 : 0)), L.ball * .9] : [L.basket[0], L.basket[1] - L.ball * .3, L.bpx * .62])
        : phase === 'star' ? [...starBase(), L.starW * .9] : phase === 'light' ? [...L.star, L.starW * .95] : null;
      if (spot) {
        const [x, y, r] = spot;
        g.save(); g.strokeStyle = casting ? SPELLS[phase === 'light' ? 'candelume' : 'driftaloft'].color : '#fff1c0';
        g.globalAlpha = .6 * pulse; g.lineWidth = 3; g.shadowColor = '#ffe2a0'; g.shadowBlur = 12;
        g.setLineDash([10, 8]); g.lineDashOffset = -age * 20;
        g.beginPath(); g.arc(x, y, r * (1 + (calm ? 0 : Math.sin(age * 4) * .06)), 0, 6.283); g.stroke(); g.restore();
        const up = phase === 'light' || !!held;   // the top of the tree: the arrow points up at it, from below
        if (casting && !fx.stroke) {
          const sp = SPELLS[phase === 'light' ? 'candelume' : 'driftaloft'];
          fx.text(`now draw ${sp.name}`, x, up ? y + r + 34 : y - r - 22, { size: 20, color: '#fff1c0', alpha: .75 + pulse * .25 });
        } else if (!casting) fx.text(up ? '↑' : '↓', x, up ? y + r + 34 + (calm ? 0 : Math.sin(age * 4) * 6) : y - r - 14 - (calm ? 0 : Math.sin(age * 4) * 6), { size: 32, color: '#ffe9a8', alpha: .9 });
      }
    }
    // the ornament on its thread of light from the tip of your wand
    if (held) {
      const [tx, ty] = Wd.tip();
      g.save(); g.globalCompositeOperation = 'lighter'; g.strokeStyle = SPELLS.driftaloft.color; g.globalAlpha = .55; g.lineWidth = 2.5;
      g.shadowColor = SPELLS.driftaloft.color; g.shadowBlur = 12;
      g.beginPath(); g.moveTo(tx, ty); g.quadraticCurveTo((tx + held.x) / 2, Math.max(ty, held.y) + 30, held.x, held.y + (held.star ? L.starW * .3 : L.ball * .3)); g.stroke(); g.restore();
    }
  });

  // ---------- the lights: a wave from the star down ----------
  const setMask = y => {
    if (!glow) return;
    const m = `linear-gradient(to bottom, #000 ${Math.round(y - 60)}px, transparent ${Math.round(y + 30)}px)`;
    glow.style.maskImage = glow.style.webkitMaskImage = m;
  };
  setMask(-200);

  // ---------- the game loop ----------
  ctx.onUpdate((dt, t) => {
    age += dt;
    // pointing your wand at an ornament (or the star) and holding it there chooses it; then the spell is drawn
    const target = aiming();
    if (target && target === aim.on) aim.t += dt; else { aim.on = target; aim.t = 0; if (target) sfx.tick(); }
    hover = phase === 'hang' && target ? target.o : null;
    if (target && aim.t >= CHARGE()) { target.fire(); aim.t = 0; aim.on = null; }
    caster.active = !busy && !held && ((phase === 'hang' || phase === 'star') && !!chosen || phase === 'light');
    if (caster.active !== drawing) { drawing = caster.active; panel.current?.draw(drawing); }
    // what is in the air follows the wand; bring it near a free hook (the star: the top of the tree) and it is drawn on
    if (held) {
      held.left -= dt;
      const [wx, wy] = Wd.aim();
      const spots = held.star ? [[-1, L.star, L.starW * .75]] : [...free].map(h => [h, L.hooks[h].p, L.hooks[h].r]);
      let near = null, nd = Infinity, np = null, nr = 1;
      for (const [h, p, r] of spots) { const dd = Math.hypot(wx - p[0], wy - p[1]); if (dd < r * CATCH && dd < nd) { nd = dd; near = h; np = p; nr = r; } }
      if (wand.visible) {
        // near a hook, the hook pulls it the rest of the way
        const [tx, ty] = near !== null ? [lerp(wx, np[0], .75), lerp(wy, np[1], .75)] : [wx, wy];
        const k = 1 - Math.exp(-dt * (byMouse() ? 14 : 9));
        held.x += (tx - held.x) * k; held.y += (ty - held.y) * k;
      }
      if (!calm && Math.random() < dt * 14) fx.sparkle(held.x + (Math.random() - .5) * L.ball * .6, held.y + L.ball * .6, { n: 1, color: SPELLS.driftaloft.color, speed: 30, grav: -20, life: .7 });
      if (near !== held.near) { held.near = near; held.hold = 0; held.dist = []; }
      if (near !== null) {
        held.hold += dt; held.dist.push(nd / (nr * CATCH));
        if (held.hold >= HOOK_HOLD()) { if (held.star) starOn(); else hangOn(near); }
      }
      if (held && held.left <= 0) dropBack();
    }
    if (star.state === 'top' && star.shine < 1 && lightsT >= 0) star.shine = Math.min(1, star.shine + dt * 1.5);
    // the lights coming on, from the star down
    if (lightsT >= 0 && lightsT < 1) {
      const dur = calm ? .7 : 2.8;
      const before = lightsT;
      lightsT = Math.min(1, lightsT + dt / dur);
      const top = L.star[1] - 40, foot = V.at([0, Math.min(1, N.tree.foot[1] + .06)])[1];
      const y = calm ? (lightsT < 1 ? -200 : innerHeight + 200) : lerp(top, foot, lightsT);
      if (calm && glow) glow.style.opacity = String(lightsT);
      if (!calm) setMask(y);
      // a run of little bell notes as the wave goes down, and sparks along its edge
      if (Math.floor(before * 18) !== Math.floor(lightsT * 18)) {
        sfx.sparkle();
        if (!calm) { const w = (y - top) / Math.max(1, foot - top) * (N.tree.right[0] - N.tree.left[0]) * W0 * V.k * .5; fx.sparkle(L.star[0] + (Math.random() - .5) * 2 * w, y, { n: 6, color: tint, speed: 120, life: .9 }); }
      }
      if (lightsT >= 1) { setMask(innerHeight * 3); if (glow) { glow.style.opacity = ''; glow.classList.add('on'); } lightsDone(); }
    }
    // after: now and then a light winks
    if (lightsT >= 1 && !calm && Math.random() < dt * 3) {
      const h = L.hooks[Math.floor(Math.random() * L.hooks.length)].p;
      fx.star(h[0] + (Math.random() - .5) * L.ball * 2.4, h[1] + (Math.random() - .5) * L.ball * 2, 3 + Math.random() * 3, '#fff6dc', .8, t);
    }
  });

  // ---------- what the spells do ----------
  const panel = { current: null };
  let resolveStar = null, resolveLights = null, busy = false;
  const aim = { on: null, t: 0 };
  const CHARGE = () => byMouse() ? .35 : .6;                  // seconds of pointing that chooses an ornament (or the star)
  const HOOK_HOLD = () => byMouse() ? .22 : .4;                // seconds near a hook that hang an ornament on it
  const CATCH = 2.3;                                           // how near a hook (in its ring's radius) it catches
  let drawing = false, firstDraw = true;
  // what pointing at would choose just now: { at (pixels), r, o?, fire() }
  function aiming() {
    if (busy || held || chosen || !wand.visible) return null;
    const [x, y] = Wd.aim();
    if (phase === 'hang') {
      // an ornament in the basket (or anywhere over the basket: the nearest)
      const inBasket = Math.hypot(x - L.basket[0], y - (L.basket[1] - L.ball * .3)) < L.bpx * .75;
      let best = null, bd = inBasket ? Infinity : L.ball * 1.1;
      for (const o of orns) if (o.state === 'basket') { const [ox, oy] = basketAt(o); const dd = Math.hypot(x - ox, y - (oy + L.ball * .5)); if (dd < bd) { bd = dd; best = o; } }
      if (!best) return null;
      // (one target, the basket, whichever ornament is nearest: a trembling hand does not start the count again)
      const [ox, oy] = basketAt(best), at = [ox, oy + L.ball * .5];
      return reuse({ key: 'basket', o: best, at, r: L.ball * .85, fire: () => choose(best, at) });
    }
    if (phase === 'star') {
      const at = starBase();
      if (Math.hypot(x - at[0], y - at[1]) > Math.max(L.starW * 1.3, L.bpx * .6) && Math.hypot(x - L.basket[0], y - L.basket[1]) > L.bpx * .75) return null;
      return reuse({ key: 'star', at, r: L.starW * .8, fire: () => choose('star', at) });
    }
    return null;
  }
  // chosen: it glows and lifts a little, waiting for the spell
  function choose(o, at) {
    chosen = o; hover = null;
    sfx.sparkle(); fx.sparkle(at[0], at[1], { n: calm ? 6 : 14, color: '#fff1c0', speed: 90 });
    const what = o === 'star' ? 'the star' : 'it';
    panel.current.help(`Now draw Driftaloft to lift ${what}: the shape is on its medallion, from the dot to the arrow`);
    if (firstDraw) { firstDraw = false; banner(`Chosen! Now draw Driftaloft to lift ${what}.`, 2400); }
  }
  // the spells, drawn (ui.js's caster: the same drawing as in the classes)
  const need = () => phase === 'light' ? 'candelume' : 'driftaloft';
  const caster = makeCaster(ctx, {
    allowed: CHARMS,
    onCast(id) {
      if (id !== need()) {
        stats.slips++; sfx.fizz();
        banner(`That was ${SPELLS[id].name}! ${phase === 'light' ? 'The lights need Candelume' : chosen === 'star' ? 'The star needs Driftaloft' : 'The ornament needs Driftaloft'}: have another go.`, 2800);
        return;
      }
      busy = true;
      if (phase === 'light') {
        Wd.cast(L.star, { color: SPELLS.candelume.color, dur: calm ? .12 : .4, onArrive: () => {
          phase = 'lighting'; lightsT = 0; sfx.bell(); Wd.glow = 0; panel.current.help('The lights are coming on…');
          if (calm && glow) { setMask(innerHeight * 3); glow.style.opacity = '0'; }
        } });
      } else if (chosen === 'star') {
        const at = starBase();
        Wd.cast(at, { color: SPELLS.driftaloft.color, onArrive: () => liftStar() });
      } else {
        const o = chosen, [ox, oy] = basketAt(o);
        Wd.cast([ox, oy + L.ball * .5], { color: SPELLS.driftaloft.color, onArrive: () => lift(o) });
      }
    },
    onFizzle() {
      stats.slips++;
      banner(`Not quite: that shape didn't make ${SPELLS[need()].name}. Follow the medallion, from the dot to the arrow, in one smooth stroke, and try again.`, 3200);
    },
  });
  ctx.cleanups.push(() => caster.stop());
  // the same target from frame to frame is the same object (so the pointing time adds up)
  const targets = new Map();
  function reuse(t) { const old = targets.get(t.key); if (old) { Object.assign(old, t); return old; } targets.set(t.key, t); return t; }

  function lift(o) {
    if (!o || o.state !== 'basket') o = orns.find(x => x.state === 'basket');
    busy = false;
    if (!o) return;
    if (!stats.t0) stats.t0 = performance.now();
    const [x, y] = basketAt(o);
    o.state = 'air'; chosen = null;
    held = { o, x, y, left: LIFT, near: null, hold: 0, dist: [] }; busy = false;
    sfx.shield(); fx.sparkle(x, y + L.ball * .5, { n: calm ? 10 : 26, color: SPELLS.driftaloft.color, speed: 160, grav: -40 });
    panel.current.help(`It follows your ${tool()}: bring it to a glowing ring on the tree`);
  }
  function hangOn(h) {
    const o = held.o;
    const dist = held.dist.length ? held.dist.reduce((a, b) => a + b, 0) / held.dist.length : .5;
    stats.neat.push(clamp(1.15 - dist, 0, 1));
    o.state = 'hung'; o.hook = h; o.at = age; free.delete(h);
    held = null; hung++;
    const { p } = L.hooks[h];
    sfx.click(); setTimeout(() => sfx.sparkle(), 40); sfx.chime();
    fx.sparkle(p[0], p[1] + L.ball * .5, { n: calm ? 10 : 24, color: '#ffe8b0', speed: 150 });
    panel.current.set(`Ornaments  ·  ${hung} of ${ORN}`);
    if (hung >= ORN) { stats.t1 = performance.now(); allHung(); return; }
    panel.current.help(pointHelp());
  }
  function liftStar() {
    busy = false; chosen = null;
    const [x, y] = starBase();
    star.state = 'air';
    held = { star: true, x, y, left: LIFT, near: null, hold: 0, dist: [] };
    sfx.shield(); fx.sparkle(x, y, { n: calm ? 10 : 26, color: SPELLS.driftaloft.color, speed: 160, grav: -40 });
    panel.current.help(`It follows your ${tool()}: carry it up to the glowing ring at the top of the tree`);
  }
  function starOn() {
    held = null; star.state = 'top';
    sfx.chime(); fx.sparkle(L.star[0], L.star[1], { n: calm ? 14 : 46, color: '#ffe08a', speed: 220 });
    starDone();
  }
  function dropBack() {
    fx.sparkle(held.x, held.y + L.ball * .5, { n: 14, color: SPELLS.driftaloft.color, speed: 90, grav: 80 });
    sfx.fizz(); stats.drops++;
    if (held.star) {
      star.state = 'basket'; held = null;
      banner('The charm wore off, and the star drifted back down. Choose it and draw Driftaloft again.', 2800);
      panel.current.help(`Point your ${tool()} at the star by the basket, and hold it there`);
      return;
    }
    held.o.state = 'basket'; held = null;
    banner('The charm wore off, and the ornament drifted back to the basket. Choose it and draw Driftaloft again.', 2800);
    panel.current.help(pointHelp());
  }
  const tool = () => byMouse() ? 'wand' : wand.play === 'finger' ? 'finger' : 'wand';
  const pointHelp = () => `Point your ${tool()} at an ornament in the basket, and hold it there to choose it`;
  function allHung() {
    phase = 'star';
    panel.current.set('Send up the star');
    panel.current.help(`Point your ${tool()} at the star by the basket, and hold it there`);
    banner('All eight are on. Now the star!', 2200);
  }
  function starDone() { resolveStar?.(); }
  function lightsDone() { resolveLights?.(); }

  // ---------- help ----------
  helpButton(ctx, {
    ask: () => held
      ? { title: 'Steering it', text: `It hangs from your ${tool()} on a thread of light. Bring it near ${held.star ? 'the glowing ring at the top of the tree' : 'any glowing ring on the tree'}: the ring catches it and it clicks on. The charm lasts about ${LIFT} seconds.` }
      : phase === 'hang' || phase === 'star' ? (chosen
        ? { title: 'Drawing Driftaloft', text: `Draw Driftaloft's shape, as on its medallion: start at the dot and finish at the arrow. ${castHelp()}. If it fizzles, nothing is lost: just draw it again.` }
        : { title: phase === 'star' ? 'The star' : 'Lifting an ornament', text: `${phase === 'star' ? `Point your ${tool()} at the star by the basket` : pointHelp()}. A ring fills round it and it glows: chosen. Then draw Driftaloft to lift it.` })
      : phase === 'light' ? { title: 'The lights', text: `Draw Candelume, the charm for light, as on its medallion: start at the dot and finish at the arrow. ${castHelp()}.` }
      : null,
  });

  // ---------- the game ----------
  const h = house ? `<b style="color:${house.color}">${esc(house.name)}</b>` : 'your house';
  await card(ctx, {
    title: 'Dressing the Great Tree',
    html: `<p>The great fir came in from the forest this morning, and it stands in the hall as bare as a broom. The Ball is tonight.</p>
<p>Point your ${tool()} at a glass ornament in the basket and hold it there to choose it, then draw <b>Driftaloft</b>: it rises and hangs from your wand on a thread of light. Bring it to a glowing ring on the tree and it clicks on. Eight of them, then the star the same way, carried to the top; then draw <b>Candelume</b> and the tree lights up in ${h} colours.</p>
<p class="yule-note">The spell's shape is on its medallion, on the left. ${esc(castHelp())}. Quick and neat earns house points; nothing is lost if you leave.</p>`,
    options: ['Begin'],
  });
  if (!ctx.alive) return;
  panel.current = taskPanel(ctx, 'driftaloft', `Ornaments  ·  0 of ${ORN}`);
  panel.current.help(pointHelp());
  phase = 'hang';
  await new Promise(r => { resolveStar = r; });
  if (!ctx.alive) return;
  // the star is on: now the lights
  await ctx.wait(.5);
  phase = 'light'; busy = false; chosen = null;
  panel.current.spell('candelume');
  panel.current.set('Light the tree');
  panel.current.help('Now draw Candelume: the shape is on its medallion, from the dot to the arrow');
  banner('The star is on! Now draw Candelume to light the tree.', 2600);
  Wd.light = SPELLS.candelume.color;
  await new Promise(r => { resolveLights = r; });
  if (!ctx.alive) return;
  panel.current.remove();
  sfx.success();
  await ctx.wait(calm ? 1.6 : 3.2);                // a moment to look at it, lit, before the mark
  if (!ctx.alive) return;

  // ---------- the mark ----------
  const secs = (stats.t1 - stats.t0) / 1000;
  const par = byMouse() ? [60, 170] : [90, 240];             // seconds for full marks, and for none, for speed
  const speed = clamp((par[1] - secs) / (par[1] - par[0]), 0, 1);
  const neat = stats.neat.length ? stats.neat.reduce((a, b) => a + b, 0) / stats.neat.length : .5;
  const tidy = clamp(neat * 1.25, 0, 1);
  const pct = Math.round(clamp(20 + speed * 40 + tidy * 40 - stats.drops * 4 - stats.slips * 2, 30, 100));
  const Y = yule(), had = Y.tree || null;
  Y.tree = { best: Math.max(pct, had?.best || 0), secs: Math.round(Math.min(secs, had?.secs || Infinity)), house: d.house, at: Date.now() };
  save.store();
  sfx.fanfare();
  const got = classAward('tree', pct, { max: 30, label: 'Dressing the Great Tree' });
  const fmt = s => `${Math.floor(s / 60)}:${String(Math.round(s % 60)).padStart(2, '0')}`;
  const again = await card(ctx, {
    title: 'The tree is dressed',
    cls: 'yule-result',
    html: `<p>It glows ${house ? `${esc(house.name)} ${COLOUR[d.house] || 'gold'}` : 'gold'} from the star to the floor. The whole hall will see it at the Ball.</p>
<ul class="yule-stats"><li><span>Time</span><b>${fmt(secs)}</b></li><li><span>Neatness</span><b>${Math.round(neat * 100)}%</b></li><li><span>Fizzles</span><b>${stats.slips}</b></li><li><span>Dropped</span><b>${stats.drops}</b></li><li><span>Mark</span><b>${gradeOf(pct)} · ${pct}%</b></li></ul>
<p class="yule-note">${got > 0 ? `${got} points to ${esc(house.name)}.` : had && had.best >= pct ? `Your best is still ${had.best}%.` : 'House points are paid for your best mark.'}</p>`,
    options: ['Back to the grounds', 'Dress it again'],
  });
  if (ctx.alive) ctx.go(again ? 'tree' : 'hub');
}

export const scenes = { tree };
