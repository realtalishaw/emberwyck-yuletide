// Alderwick's Wands, on Lantern Row: the shopfront in the snow, the door, the shop inside (shelves of wand
// boxes to the ceiling, the counter), a wand box opening on the counter for each wand you try, what happens
// when a wand is wrong (the lamps stutter, boxes and papers fly), and the blaze of light when one is right.
// All of it is rendered in Blender (blender/storefront.py, shopfloor.py, wandbox.py, mishap.py) and laid over
// the game; anything missing is skipped, and the fitting still works on the plain shop backdrop.
import { el } from './core.js';
import { fx } from './fx.js';
import { sfx } from './sfx.js';
import { film, play, picture, notes, cover, contain, still, skipper } from './films.js';

const NOTES = {};
for (const n of ['storefront', 'shopfloor', 'wandbox']) notes(n + '.json').then(j => { NOTES[n] = j; });
export const WOOD_FILE = { Hawthorn: 'hawthorn', 'Silver Birch': 'birch', Applewood: 'apple', Ebony: 'ebony' };

// ---------- outside: the shopfront, and in through the door ----------
// Resolves once the player has stepped inside (at once if the shopfront has not been rendered).
export async function storefront(ctx, stage) {
  const front = await picture('storefront-still.webp', 'film-full shop-front');
  if (!front || !ctx.alive) return;
  const walk = film('storefront', 'film film-full shop-front');          // loads while they look
  stage.append(front);
  const sign = el('p', { class: 'arrival-hint shop-sign', html: 'Lantern Row · <b>Alderwick’s Wands</b>' });
  const door = el('button', { class: 'door-hit', text: 'Step inside' });
  stage.append(sign, door);
  const place = () => {
    const [x, y] = NOTES.storefront?.door || [.5, .62];
    const [sx, sy] = cover(front, NOTES.storefront?.size || [1600, 900], x, y);
    door.style.left = sx + 'px'; door.style.top = sy + 'px';
  };
  place(); addEventListener('resize', place); ctx.cleanups.push(() => removeEventListener('resize', place));
  const twinkle = ctx.onUpdate((dt, t) => {
    if (Math.random() < dt * 4) { const b = door.getBoundingClientRect(); fx.sparkle(b.left + b.width / 2 + Math.cos(t * 2.3) * 70, b.top + b.height / 2 + Math.sin(t * 2.3) * 40, { n: 1, speed: 20, life: 1, size: 1.8, grav: -12 }); }
  });
  door.focus({ preventScroll: true });
  await new Promise(res => { door.onclick = res; front.onclick = res; });
  twinkle();
  if (!ctx.alive) return;
  sfx.unlock(); sfx.bell();
  door.remove(); sign.remove();
  const v = await walk;
  if (!ctx.alive) return;
  if (v && !still()) {
    stage.append(v);
    v.addEventListener('playing', () => front.remove(), { once: true });
    const skip = skipper(stage, 'Skip');
    await skip.race(play(v));
    skip.remove(); v.pause();
  }
  // the last of the doorway is a warm gold light: the inside of the shop fades up out of it
  const flash = el('div', { class: 'shop-flash' });
  stage.append(flash);
  await ctx.wait(.05);
  flash.classList.add('on');
  await ctx.wait(.5);
  front.remove(); v?.remove();
  return flash;               // the caller fades it out once the shop is in place
}

// ---------- inside: the shop, in three lights ----------
// { node, set('normal' | 'dim' | 'blaze'), flicker(seconds) }, or null if the shop has not been rendered.
export async function shopfloor(ctx, stage) {
  const [normal, dim, blaze] = await Promise.all(['shopfloor.webp', 'shopfloor-dim.webp', 'shopfloor-blaze.webp'].map(n => picture(n, 'film-full shop-plate')));
  if (!normal || !ctx.alive) return null;
  const node = el('div', { class: 'shop-floor' }, normal, dim || '', blaze || '');
  dim?.classList.add('dim'); blaze?.classList.add('blaze');
  stage.prepend(node);
  const shop = {
    node,
    set(state) { node.dataset.light = state; },
    // the lamps stutter: the dim picture shows through in uneven bursts
    flicker(sec = 1.6) {
      sfx.gutter(sec);
      if (!dim || still()) return;
      let t = 0, next = 0;
      const off = ctx.onUpdate(dt => {
        t += dt; next -= dt;
        if (t > sec) { off(); dim.style.opacity = ''; return; }
        if (next <= 0) { dim.style.opacity = Math.random() < .55 ? String(.55 + Math.random() * .45) : '0'; next = .04 + Math.random() * .12; }
      });
    },
  };
  shop.set('normal');
  return shop;
}

// ---------- a wand box, opening on the counter ----------
// It sits on the empty middle of the counter in the shop picture (shopfloor.json), moved right of the
// fitting mirror if the mirror is in the way.
function placeBox(v, shop) {
  const n = NOTES.shopfloor, img = shop?.node.querySelector('img');
  if (!n || !img) return;
  const [x0, y0, x1, y1] = n.counter;
  const [ax, ay] = cover(img, n.size, x0, y0), [bx, by] = cover(img, n.size, x1, y1);
  const size = Math.min((bx - ax) * 1.25, innerHeight * .5);
  let cx = (ax + bx) / 2;
  const mirror = document.querySelector('.mirror-wrap:not(.bare) .mirror-frame')?.getBoundingClientRect();
  if (mirror && mirror.width && cx - size * .35 < mirror.right) cx = mirror.right + size * .35;
  v.style.left = (cx - size / 2) + 'px'; v.style.top = ((ay + by) / 2 - size * .52) + 'px';
  v.style.width = v.style.height = size + 'px'; v.style.right = v.style.bottom = 'auto';
}
export async function wandBox(ctx, stage, wood, old, shop) {
  const v = await film('box-' + (WOOD_FILE[wood] || 'hawthorn'), 'film shop-box');
  if (!ctx.alive || !v) { old?.remove(); return null; }
  if (old) { old.classList.add('gone'); setTimeout(() => old.remove(), 500); }
  stage.append(v);
  const place = () => placeBox(v, shop);
  place(); requestAnimationFrame(place);
  addEventListener('resize', place); ctx.cleanups.push(() => removeEventListener('resize', place));
  sfx.page();
  play(v);
  return v;
}
// where the tip of the wand in the box is on screen, or null
export function boxTip(v) {
  const n = NOTES.wandbox;
  return v && n ? contain(v, n.size, n.tip[0], n.tip[1]) : null;
}
// sparkle at the tip of the wand in the box (once it is out of the box)
export function glint(ctx, v, color) {
  const n = NOTES.wandbox;
  if (!v || !n) return () => {};
  return ctx.onUpdate(() => {
    if (!v.isConnected || v.currentTime < (n.from || 1.8) || Math.random() > .5) return;
    const [x, y] = contain(v, n.size, n.tip[0], n.tip[1]);
    fx.sparkle(x, y, { n: 1, speed: 30, life: .7, size: 1.8, grav: -8, color });
  });
}

// ---------- a wrong wand ----------
export async function mishap(ctx, stage, shop, kind) {
  const scene = stage.closest('.scene') || stage;
  shop?.flicker(kind === 'boxes' ? 1.3 : 2.2);
  if (!still()) { scene.classList.remove('shake'); void scene.offsetWidth; scene.classList.add('shake', 'shake-' + kind); setTimeout(() => scene.classList.remove('shake', 'shake-' + kind), 900); }
  // the din starts with the picture (or at once, if there is no film)
  let heard = false;
  const din = () => { if (!heard && ctx.alive) { heard = true; sfx[kind === 'boxes' ? 'boxBurst' : 'paperFlurry'](); } };
  const late = setTimeout(din, 400);
  const v = await film('mishap-' + kind, 'film film-full mishap');
  if (!v || !ctx.alive) { clearTimeout(late); din(); return; }
  stage.append(v);
  v.addEventListener('playing', () => { clearTimeout(late); din(); }, { once: true });
  await play(v);
  v.remove();
}

// ---------- the right wand ----------
// The light pours from the wand tip (follow() says where the tip is now, if the wand is moving), and you
// glow with it: warm light wells up around the edges of your view and motes of light rise around you.
export function blaze(ctx, stage, shop, from, color, follow = null) {
  shop?.set('blaze');
  const glow = el('div', { class: 'shop-blaze' }, el('div', { class: 'rays' }));
  const you = el('div', { class: 'you-glow' });
  you.style.setProperty('--c', color);
  stage.append(glow, you);
  requestAnimationFrame(() => { glow.classList.add('on'); you.classList.add('on'); });
  let [x, y] = from || [innerWidth / 2, innerHeight * .6];
  const aim = () => { glow.style.setProperty('--x', x + 'px'); glow.style.setProperty('--y', y + 'px'); };
  aim();
  for (let i = 0; i < 4; i++) setTimeout(() => fx.sparkle(x, y, { n: 60, speed: 260 + i * 120, life: 1.8, size: 2.6, grav: 10, color: i % 2 ? '#fff4c8' : color }), i * 220);
  // a slow rain of gold through the shop, and light rising around you for as long as the wand blazes
  let t = 0, lit = true;
  const off = ctx.onUpdate(dt => {
    t += dt;
    const p = follow && follow();
    if (p) { x += (p.x - x) * Math.min(1, dt * 8); y += (p.y - y) * Math.min(1, dt * 8); aim(); }
    if (lit && Math.random() < dt * 30) {
      const a = t * 3 + Math.random() * 6.28, rx = innerWidth * (.18 + Math.random() * .3);
      fx.sparkle(x + Math.cos(a) * rx, innerHeight + 6, { n: 1, speed: 20, life: 2.4, size: 2.2, grav: -150 - Math.random() * 90, color: Math.random() < .5 ? '#fff1c0' : color });
    }
    if (lit && Math.random() < dt * 14) fx.sparkle(x, y, { n: 1, speed: 70, life: 1, size: 2, grav: -30, color: '#fff8dc' });
    if (t < 4.5) for (let k = 0; k < 3; k++) fx.sparkle(Math.random() * innerWidth, -10, { n: 1, speed: 30, life: 2.6, size: 2, grav: 60, color: Math.random() < .5 ? '#ffe3a0' : color });
  });
  return () => {
    lit = false; off();
    for (const n of [glow, you]) { n.classList.remove('on'); setTimeout(() => n.remove(), 1400); }
    shop?.set('normal');
  };
}
