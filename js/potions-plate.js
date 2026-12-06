// The Potions dungeon as rendered in Blender (blender/dungeon.py), with the live parts laid over it.
// From the back:
//   the still (media/dungeon.webp): the dungeon by moon and candlelight, the fire under the cauldron out
//   snow, falling beyond the high window and the little one in the left bay (clipped to the glass, from the notes)
//   the brew's own light (media/dungeon-glow.webp), rendered in white and tinted here to the potion's colour
//   the fire's light (media/dungeon-fire.webp), added on top ('screen') while the fire is lit
//   live flames (flame.js) licking up round the cauldron, steam, the candles' flicker
// The dungeon stage in world.js draws the bottles, the spoon and the brew itself in front of all of it, through a
// camera that sees exactly what the Blender camera saw (media/dungeon.json).
import { el, clamp, lerp } from './core.js';
import { FLAKES, sprite } from './flakes.js';
import { makeFlame } from './flame.js';

const M = 'media/';
const still = () => matchMedia('(prefers-reduced-motion: reduce)').matches;
const css = c => '#' + c.getHexString();

// zoom: 1 fills the window with the picture (cropping what does not fit); below 1 shows it that much smaller, in
// the middle of the dark, its edges feathered away (the finale's old cauldron, seen from further back)
export function potionsRoom({ zoom = 1 } = {}) {
  const node = el('div', { class: 'potions-plate' + (zoom !== 1 ? ' pulled' : ''), 'aria-hidden': 'true' });
  const img = (src, cls) => { const i = el('img', { class: cls, alt: '', draggable: 'false' }); i.src = M + src; return i; };
  const base = img('dungeon.webp', 'pp-base');
  const snow = el('canvas', { class: 'pp-snow' });
  const glowImg = img('dungeon-glow.webp', 'pp-pass');
  const tint = el('div', { class: 'pp-tintc' });
  const glow = el('div', { class: 'pp-glow' }, glowImg, tint);          // white light × the brew's colour, then 'screen'
  const fire = img('dungeon-fire.webp', 'pp-light');
  const candles = el('div', { class: 'pp-candles' });
  const steam = el('div', { class: 'pp-steamwrap' });
  const frame = el('div', { class: 'pp-frame' });                       // the feathered edge of a pulled-back picture
  node.append(base, snow, glow, fire, candles, steam);
  document.body.insertBefore(node, document.getElementById('world'));

  const flames = [0, 1, 2, 3, 4].map(i => { const f = makeFlame(i === 2 ? 130 : 110); if (f) { f.node.classList.add('pp-flame'); f.set({ color: '#ff7a24', power: 0 }); node.append(f.node); } return f; });
  if (zoom !== 1) node.append(frame);

  const loaded = new Promise(r => { if (base.complete && base.naturalWidth) r(true); base.onload = () => r(true); base.onerror = () => r(false); });
  const notes = fetch(M + 'dungeon.json').then(r => r.ok ? r.json() : null).catch(() => null);
  const st = {
    N: null, k: 1, ox: 0, oy: 0, t: 0, hot: false, heat: 0, glowK: .45, color: null,
    // true once the picture and its notes are here (false: the stage should fall back to its own 3D room)
    ready: Promise.all([notes, loaded]).then(([n, ok]) => { st.N = ok ? n : null; if (st.N) st.place(); else node.remove(); return !!st.N; }),
  };
  const P = (x, y) => [st.ox + x * 1920 * st.k, st.oy + y * 1080 * st.k];          // a point on the still → the window

  // ---------- snow beyond the glass ----------
  const g = snow.getContext('2d');
  let flakes = [], sprites = null, D = 1, wins = [];
  const flake = (w, anywhere) => {
    const near = Math.random() < .12, b = w.box;
    return { w, x: b[0] + Math.random() * (b[2] - b[0]), y: anywhere ? b[1] + Math.random() * (b[3] - b[1]) : b[1] - 10,
      r: near ? 0 : .45 + Math.random() * 1.2, size: near ? 4 + Math.random() * 4 : 0, art: Math.floor(Math.random() * FLAKES.length),
      v: near ? 30 : 10 + Math.random() * 18, sway: 4 + Math.random() * 9, ph: Math.random() * 6.3, rot: Math.random() * 6.3, spin: (Math.random() - .5) * 1.4,
      a: near ? .85 : .4 + Math.random() * .45 };
  };
  function layoutSnow() {
    D = Math.min(devicePixelRatio || 1, 2);
    snow.width = Math.round(innerWidth * D); snow.height = Math.round(innerHeight * D);
    wins = (st.N?.windows || []).map(poly => {
      const pts = poly.map(([x, y]) => P(x, y));
      const xs = pts.map(p => p[0]), ys = pts.map(p => p[1]);
      return { pts, box: [Math.min(...xs), Math.min(...ys), Math.max(...xs), Math.max(...ys)] };
    });
    flakes = [];
    for (const w of wins) { const n = Math.round((w.box[2] - w.box[0]) * (w.box[3] - w.box[1]) / 240); for (let i = 0; i < n; i++) flakes.push(flake(w, true)); }
    if (!sprites) sprites = FLAKES.map(d => sprite(d, 24, 1.6));
  }
  function drawSnow(dt) {
    g.setTransform(D, 0, 0, D, 0, 0); g.clearRect(0, 0, innerWidth, innerHeight);
    if (!wins.length) return;
    g.save(); g.beginPath();
    for (const w of wins) { w.pts.forEach((p, i) => g[i ? 'lineTo' : 'moveTo'](p[0], p[1])); g.closePath(); }
    g.clip();
    const wind = Math.sin(st.t * .3) * 7;
    for (let i = 0; i < flakes.length; i++) {
      const f = flakes[i];
      if (!still()) { f.ph += dt; f.rot += f.spin * dt; f.y += f.v * dt * st.k; f.x += (Math.sin(f.ph) * f.sway + wind) * dt * st.k; }
      if (f.y > f.w.box[3] + 12) { flakes[i] = flake(f.w, false); continue; }
      if (f.x < f.w.box[0] - 12) f.x = f.w.box[2] + 10; else if (f.x > f.w.box[2] + 12) f.x = f.w.box[0] - 10;
      g.globalAlpha = f.a;
      if (f.size) {
        const s = sprites[f.art], sz = f.size * st.k * s.grow;
        g.setTransform(Math.cos(f.rot) * D, Math.sin(f.rot) * D, -Math.sin(f.rot) * D, Math.cos(f.rot) * D, f.x * D, f.y * D);
        g.drawImage(s.img, -sz / 2, -sz / 2, sz, sz);
        g.setTransform(D, 0, 0, D, 0, 0);
      } else { g.fillStyle = '#eef4ff'; g.beginPath(); g.arc(f.x, f.y, f.r * Math.max(.7, st.k), 0, 6.283); g.fill(); }
    }
    g.restore(); g.globalAlpha = 1;
  }

  // ---------- placing everything on the picture ----------
  const flameAt = (f, x, y, h) => {                       // a flame standing at (x, y) on the still, h of it tall
    if (!f) return;
    const [px, py] = P(x, y), hh = Math.max(24, h * 1080 * st.k), w = Math.round(hh / 2);
    f.size(w); f.node.style.left = (px - w / 2) + 'px'; f.node.style.top = (py - hh * .93) + 'px';
  };
  let candleEls = [];
  st.place = () => {
    const W = innerWidth, H = innerHeight;
    st.k = Math.max(W / 1920, H / 1080) * zoom; st.ox = (W - 1920 * st.k) / 2; st.oy = (H - 1080 * st.k) / 2;
    if (zoom !== 1) {
      const box = { left: st.ox + 'px', top: st.oy + 'px', width: 1920 * st.k + 'px', height: 1080 * st.k + 'px' };
      for (const e of [base, glow, fire, frame]) Object.assign(e.style, box);
    }
    const N = st.N;
    if (!N) return;
    const tall = (N.fire[2][1] - N.fireTop[1]);             // from the coals up to just over the cauldron's belly
    N.fire.forEach((p, i) => flameAt(flames[i], p[0], p[1], tall * (i === 2 ? 1.05 : i % 2 ? .85 : .62)));
    if (candleEls.length !== (N.candles || []).length) {
      candles.textContent = '';
      candleEls = (N.candles || []).map(() => { const c = el('i', { class: 'pp-candle' }); candles.append(c); return { c, ph: Math.random() * 9, sp: 7 + Math.random() * 6 }; });
    }
    (N.candles || []).forEach((p, i) => { const [x, y] = P(p[0], p[1]); Object.assign(candleEls[i].c.style, { left: x + 'px', top: y + 'px', width: 70 * st.k + 'px', height: 70 * st.k + 'px' }); });
    layoutSnow();
  };
  addEventListener('resize', st.place);

  // ---------- what the brewing does to the room ----------
  st.setFire = on => { st.hot = !!on; };
  // the brew's colour (a THREE.Color, or anything CSS takes), which tints the light it throws round the rim
  st.setColor = c => {
    const s = typeof c === 'string' ? c : css(c);
    if (s !== st.color) { st.color = s; tint.style.background = s; }
  };
  let steamT = 0;
  function puff() {
    if (!st.N || still()) return;
    const [px, py] = P(st.N.steam[0], st.N.steam[1]), w = (st.N.brew[0][0] - st.N.brew[12][0]) * 1920 * st.k;
    const s = el('i', { class: 'pp-steam', style: `left:${px + (Math.random() - .5) * w * .7}px;top:${py}px;--s:${((.7 + Math.random() * .7) * st.k).toFixed(3)};--d:${((Math.random() - .5) * 90 * st.k).toFixed(1)}px;--h:${(-220 * st.k).toFixed(1)}px` });
    steam.append(s); setTimeout(() => s.remove(), 3400);
  }
  st.update = dt => {
    st.t += dt;
    st.heat += ((st.hot ? 1 : 0) - st.heat) * Math.min(1, dt * (st.hot ? 1.8 : 3));
    const fl = 1 + (Math.sin(st.t * 11) * .5 + Math.sin(st.t * 17.3) * .3 + Math.sin(st.t * 5.1) * .2) * .08;
    fire.style.opacity = clamp(st.heat * fl, 0, 1).toFixed(3);
    flames.forEach((f, i) => { if (f) { f.to({ power: st.hot ? .95 + (i === 2 ? .15 : 0) : 0, rate: st.hot ? 3 : 5, lean: Math.sin(st.t * .7 + i) * .15 }); f.tick(dt); } });
    // the brew glows a little always, more when it is on the boil
    const gk = lerp(.42, .85, st.heat) * (1 + Math.sin(st.t * 2.1) * .04);
    glow.style.opacity = gk.toFixed(3);
    // steam rises off it while it is hot
    if (st.heat > .5) { steamT -= dt; if (steamT <= 0) { steamT = .35 + Math.random() * .4; puff(); } }
    // candles breathe
    for (const c of candleEls) c.c.style.opacity = (.55 + .25 * Math.sin(st.t * c.sp + c.ph) * Math.sin(st.t * c.sp * .53 + c.ph * 2)).toFixed(3);
    drawSnow(dt);
  };
  st.dispose = () => { removeEventListener('resize', st.place); node.remove(); };
  st.node = node;
  return st;
}
