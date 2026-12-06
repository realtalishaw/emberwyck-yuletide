// The three advanced charms, as things any scene can make happen: Advanced Charms teaches them, and the
// Yuletide Ball's finale uses them again. Their names, words and shapes live in gestures.js (SPELLS.glassveil,
// .hithercall, .lanternsight); what they do lives here. Each takes the scene's ctx, runs off the game loop
// (so leaving the scene stops it), and tidies up after itself.
//
//   glassveil(ctx, { seconds })            you go clear as glass: a shimmer over everything, your hand and wand
//                                          fade, a little clock counts down; at the end you flicker back.
//                                          Returns { active, left, end(), done }. `veiled()` says whether you are.
//   hithercall(ctx, { sprite | node | object, from, to }) a thing flies from where it is into your hand.
//                                          Returns a promise that resolves when it arrives.
//   sendBack(ctx, { sprite | node, from, to })  the same flight, reversed (a wrong thing goes home).
//   lanternsight(ctx, { layers, hold })    a sweep of lantern-light crosses the view and what was hidden shows
//                                          for a while, then fades. Returns { shown(x), done }.
import { el, clamp } from './core.js';
import { fx } from './fx.js';
import { world } from './world.js';
import { sfx } from './sfx.js';
import { SPELLS, ADVANCED } from './gestures.js';

export { ADVANCED };
export const charm = id => SPELLS[id];

const smooth = t => t * t * (3 - 2 * t);

// ---------- your wand and hand, see-through ----------
function wandOpacity(k) {
  const w = world.playerWand;
  if (!w) return;
  w.traverse(o => {
    if (!o.material) return;
    for (const m of [].concat(o.material)) {
      if (m.userData.op0 === undefined) m.userData.op0 = { opacity: m.opacity, transparent: m.transparent, depthWrite: m.depthWrite };
      const o0 = m.userData.op0;
      m.opacity = o0.opacity * k; m.transparent = k < .999 || o0.transparent; m.depthWrite = k > .5 ? o0.depthWrite : false;
      m.needsUpdate = true;
    }
  });
}

// ====================================================================
// Glassveil: unseen for `seconds`
// ====================================================================
let veilNow = null;
export const veiled = () => !!veilNow?.active;

export function glassveil(ctx, { seconds = 12, warn = 3 } = {}) {
  if (veilNow?.active) { veilNow.renew(seconds); return veilNow; }
  const ring = el('b'), num = el('span');
  const node = el('div', { class: 'glassveil', 'aria-hidden': 'true' }, el('i', { class: 'gv-sheen' }), el('i', { class: 'gv-edge' }),
    el('div', { class: 'gv-clock' }, ring, num));
  document.body.append(node);
  let left = seconds, total = seconds, t = 0, out = -1, done;
  const v = veilNow = {
    active: true, get left() { return Math.max(0, left); },
    renew(s) { left = total = s; node.classList.remove('thin'); },
    end() { if (out < 0) { out = 0; left = 0; } },
    done: new Promise(r => { done = r; }),
  };
  sfx.shield(); sfx.sparkle();
  for (let i = 0; i < 14; i++) fx.sparkle(fx.W * (.2 + Math.random() * .6), fx.H * (.3 + Math.random() * .5), { n: 3, color: '#dff3ff', speed: 60, life: 1, grav: -20 });
  const finish = () => {
    if (!v.active) return;
    v.active = false; off(); node.remove(); wandOpacity(1); if (veilNow === v) veilNow = null; done();
  };
  const off = ctx.onUpdate(dt => {
    t += dt;
    if (out < 0) {
      left -= dt;
      const fadeIn = smooth(clamp(t / .5, 0, 1));
      node.style.opacity = fadeIn.toFixed(3);
      wandOpacity(1 - .82 * fadeIn);
      ring.style.setProperty('--p', clamp(left / total, 0, 1).toFixed(4));
      num.textContent = Math.ceil(Math.max(0, left));
      node.classList.toggle('thin', left < warn);
      if (left < warn && Math.floor(left * 2) !== Math.floor((left + dt) * 2)) sfx.tick();
      if (left <= 0) { out = 0; sfx.fizz(); }
    } else {
      // flickering back into view
      out += dt;
      const on = Math.sin(out * 38) > (out / .7) * 2 - 1;
      node.style.opacity = on ? '.7' : '0';
      wandOpacity(on ? .25 : 1);
      if (out > .7) finish();
    }
  });
  ctx.cleanups.push(finish);
  return v;
}

// ====================================================================
// Hithercall: a thing flies into your hand
// ====================================================================
// Where "your hand" is: just below the wand's tip, or the lower right if there is no wand.
export function handPoint() {
  const tip = world.wandTip?.();
  return tip && isFinite(tip.x) ? [clamp(tip.x + 30, 0, fx.W), clamp(tip.y + 70, 0, fx.H)] : [fx.W * .8, fx.H * .9];
}

// what flies: a cut-out from a picture (sprite: { img, sx, sy, sw, sh }), or any element (node), drawn at size
// `size` [w, h] px where it starts; `from` and `to` are screen points [x, y].
function flier({ sprite, node, size }) {
  const [w, h] = size;
  if (node) { const d = el('div', { class: 'hc-fly' }, node); Object.assign(d.style, { width: w + 'px', height: h + 'px' }); return d; }
  const D = Math.min(2, devicePixelRatio || 1), grow = 3;
  const c = el('canvas', { class: 'hc-fly' });
  c.width = Math.round(w * D * grow); c.height = Math.round(h * D * grow);
  Object.assign(c.style, { width: w + 'px', height: h + 'px' });
  const g = c.getContext('2d');
  const draw = () => { g.clearRect(0, 0, c.width, c.height); g.drawImage(sprite.img, sprite.sx, sprite.sy, sprite.sw, sprite.sh, 0, 0, c.width, c.height); };
  if (sprite.img.complete) draw(); else sprite.img.addEventListener('load', draw, { once: true });
  return c;
}

function fly(ctx, { from, to, size, grow = 2.6, dur = .9, arc = .22, spin = .5, color = '#ffcf8a', back = false }, d) {
  document.body.append(d);
  return new Promise(res => {
    let t = 0;
    const [x0, y0] = from, [x1, y1] = to;
    // it rises on its way, but never off the top of the screen (things on a high shelf come more or less straight down)
    const lift = Math.max(0, Math.min(fx.H * arc, Math.min(y0, y1) - size[1] * grow * .6 - fx.H * .04));
    const place = u => {
      const e = back ? 1 - smooth(1 - u) : smooth(u);
      const x = x0 + (x1 - x0) * e, y = y0 + (y1 - y0) * e - Math.sin(Math.PI * e) * lift * (back ? -.4 : 1);
      const s = back ? grow + (1 - grow) * e : 1 + (grow - 1) * e;
      const r = Math.sin(Math.PI * e) * spin;
      d.style.transform = `translate(${x - size[0] / 2}px, ${y - size[1] / 2}px) scale(${s.toFixed(3)}) rotate(${r.toFixed(3)}rad)`;
      return [x, y, s];
    };
    place(0);
    const off = ctx.onUpdate(dt => {
      t += dt;
      const u = Math.min(1, t / dur), [x, y, s] = place(u);
      if (Math.random() < .8) fx.sparkle(x, y, { n: 2, color, speed: 50, life: .6, size: 2 + s * .4, grav: 10 });
      if (u >= 1) { off(); d.remove(); res(); }
    });
    ctx.cleanups.push(() => { off(); d.remove(); });
  });
}

export async function hithercall(ctx, { sprite, node, from, size, to = handPoint(), dur = .95, color = '#ffcf8a' }) {
  sfx.cast(); sfx.sparkle();
  fx.sparkle(from[0], from[1], { n: 26, color, speed: 160 });
  await fly(ctx, { from, to, size, dur, color }, flier({ sprite, node, size }));
  fx.sparkle(to[0], to[1], { n: 30, color, speed: 220 }); sfx.plop(); sfx.chime();
}

export async function sendBack(ctx, { sprite, node, from, size, to, dur = .8, color = '#ffcf8a' }) {
  await fly(ctx, { from: to, to: from, size, dur, color, back: true }, flier({ sprite, node, size }));
  fx.sparkle(from[0], from[1], { n: 16, color, speed: 100 }); sfx.plop();
}

// A THREE.Object3D of the current stage flies to just in front of the camera, and shrinks into your hand.
export function hithercallObject(ctx, obj, { dur = 1 } = {}) {
  const cam = world.stage?.camera;
  if (!cam) return Promise.resolve();
  const V = world.V, a = obj.getWorldPosition(V()), s0 = obj.scale.clone();
  const b = cam.localToWorld(V(.16, -.2, -.6));
  const parent = obj.parent;
  sfx.cast();
  return new Promise(res => {
    let t = 0;
    const off = ctx.onUpdate(dt => {
      t += dt; const u = Math.min(1, t / dur), e = smooth(u);
      const p = a.clone().lerp(b, e); p.y += Math.sin(Math.PI * e) * .5;
      parent.worldToLocal(p); obj.position.copy(p);
      obj.rotation.y += dt * 4;
      obj.scale.copy(s0).multiplyScalar(1 - .6 * e);
      if (u >= 1) { off(); sfx.plop(); res(); }
    });
  });
}

// ====================================================================
// Lanternsight: a sweep of light, and what was hidden shows
// ====================================================================
// layers: elements to reveal (each masked by the sweep's edge, then faded); sweep: seconds to cross the screen;
// hold: seconds it stays revealed after the sweep; fade: seconds to fade away.
export function lanternsight(ctx, { layers = [], sweep = 1.4, hold = 5, fade = 1.4 } = {}) {
  const band = el('div', { class: 'lantern-sweep', 'aria-hidden': 'true' });
  const wash = el('div', { class: 'lantern-wash', 'aria-hidden': 'true' });
  document.body.append(wash, band);
  sfx.shield(); sfx.bell();
  let t = 0, done;
  const total = sweep + hold + fade;
  const edge = () => clamp(t / sweep, 0, 1) * 1.3 - .15;              // where the light's edge is, 0..1 across
  const level = () => t < sweep + hold ? 1 : clamp(1 - (t - sweep - hold) / fade, 0, 1);
  const res = { done: new Promise(r => { done = r; }),
    // how clearly you can see a hidden thing at screen x (0..1)
    shown: x => t < sweep ? clamp((edge() - x / fx.W) / .12 + .5, 0, 1) : level(),
    get on() { return t < total; } };
  const setMask = (l, pct, lv) => {
    const m = `linear-gradient(90deg, #000 ${(pct - 8).toFixed(1)}%, transparent ${(pct + 8).toFixed(1)}%)`;
    l.style.webkitMaskImage = l.style.maskImage = pct >= 120 ? 'none' : m;
    l.style.opacity = lv.toFixed(3);
  };
  const finish = () => { off(); band.remove(); wash.remove(); layers.forEach(l => { l.style.opacity = 0; l.style.webkitMaskImage = l.style.maskImage = 'none'; }); done(); };
  const off = ctx.onUpdate(dt => {
    t += dt;
    const e = edge(), lv = level();
    band.style.transform = `translateX(${(e * 100).toFixed(2)}vw)`;
    band.style.opacity = t < sweep ? 1 : clamp(1 - (t - sweep) / .4, 0, 1).toFixed(3);
    wash.style.opacity = (Math.min(1, t / .3) * lv * .55).toFixed(3);
    for (const l of layers) setMask(l, t < sweep ? e * 100 : 200, lv * (1 + Math.sin(t * 5) * .06));
    if (t >= total) finish();
  });
  ctx.cleanups.push(() => { if (t < total) { t = total; finish(); } });
  return res;
}
