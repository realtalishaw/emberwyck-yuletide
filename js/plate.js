// The Charms classroom as rendered in Blender (blender/classroom.py), with the live parts laid over it.
// From the back:
//   the still (media/classroom.webp), lit by the lanterns, the tree and the moon
//   snow, falling past the two windows and nowhere else (clipped to the glass, as the still's notes give it)
//   the chest film (media/classroom-chest.mp4), only while the chest opens and shuts
//   three light passes, added on top ('screen'): the brazier's fire, the Candelume orb, the marking ablaze
//   live flames (flame.js) on the coals and, if it comes to that, on the marking
// The 3D stage in world.js draws the feather and the wand in front of all of it, through a camera that sees
// exactly what the Blender camera saw (media/classroom.json).
import { el, clamp, lerp } from './core.js';
import { FLAKES, sprite } from './flakes.js';
import { makeFlame } from './flame.js';

const M = 'media/';
const notes = fetch(M + 'classroom.json').then(r => r.ok ? r.json() : null).catch(() => null);
const still = () => matchMedia('(prefers-reduced-motion: reduce)').matches;

// how far each level of fire burns: [light pass strength, flame power]
const FIRE = [[0, 0], [.7, .55], [1.0, .8], [1.3, 1.05], [1.65, 1.3]];

export function charmsRoom() {
  const node = el('div', { class: 'room-plate', 'aria-hidden': 'true' });
  const img = (src, cls) => { const i = el('img', { class: cls, alt: '', draggable: 'false' }); i.src = M + src; return i; };
  const base = img('classroom.webp', 'rp-base');
  const snow = el('canvas', { class: 'rp-snow' });
  const chest = el('video', { class: 'rp-chest', muted: true, playsinline: true, preload: 'auto' });
  chest.muted = true; chest.src = M + 'classroom-chest.mp4';
  const pass = { fire: img('classroom-fire.webp', 'rp-light'), lumos: img('classroom-lumos.webp', 'rp-light'), blaze: img('classroom-blaze.webp', 'rp-light') };
  const orb = el('div', { class: 'rp-orb' });
  node.append(base, snow, chest, pass.fire, pass.lumos, pass.blaze, orb);
  document.body.insertBefore(node, document.getElementById('world'));

  // the brazier's flame, and three on the marking (only if it catches)
  const flames = [makeFlame(200), makeFlame(200), makeFlame(160), makeFlame(150)].map(f => { if (f) { f.node.classList.add('rp-flame'); f.set({ color: '#ff8a2e', power: 0 }); node.append(f.node); } return f; });

  const st = {
    N: null, k: 1, ox: 0, oy: 0,
    fire: 0, fireShown: 0, lumos: 0, blaze: 0, blazeShown: 0, t: 0,
    ready: Promise.all([notes, new Promise(r => { if (base.complete) r(); base.onload = base.onerror = r; })]).then(([n]) => { st.N = n; st.place(); }),
  };
  const P = (x, y) => [st.ox + x * 1920 * st.k, st.oy + y * 1080 * st.k];          // a point on the still → the window

  // ---------- snow beyond the windows ----------
  const g = snow.getContext('2d');
  let flakes = [], sprites = null, D = 1;
  const flake = (w, anywhere) => {
    const near = Math.random() < .16;
    const b = w.box;
    return { w, x: b[0] + Math.random() * (b[2] - b[0]), y: anywhere ? b[1] + Math.random() * (b[3] - b[1]) : b[1] - 10,
      r: near ? 0 : .5 + Math.random() * 1.4, size: near ? 5 + Math.random() * 5 : 0, art: Math.floor(Math.random() * FLAKES.length),
      v: (near ? 34 : 12 + Math.random() * 20), sway: 4 + Math.random() * 10, ph: Math.random() * 6.3, rot: Math.random() * 6.3, spin: (Math.random() - .5) * 1.4,
      a: near ? .85 : .45 + Math.random() * .45 };
  };
  let wins = [];
  function layoutSnow() {
    D = Math.min(devicePixelRatio || 1, 2);
    snow.width = Math.round(innerWidth * D); snow.height = Math.round(innerHeight * D);
    wins = (st.N?.windows || []).map(poly => {
      const pts = poly.map(([x, y]) => P(x, y));
      const xs = pts.map(p => p[0]), ys = pts.map(p => p[1]);
      return { pts, box: [Math.min(...xs), Math.min(...ys), Math.max(...xs), Math.max(...ys)] };
    });
    flakes = [];
    for (const w of wins) { const n = Math.round((w.box[2] - w.box[0]) * (w.box[3] - w.box[1]) / 260); for (let i = 0; i < n; i++) flakes.push(flake(w, true)); }
    if (!sprites) sprites = FLAKES.map(d => sprite(d, 24, 1.6));
  }
  function drawSnow(dt) {
    g.setTransform(D, 0, 0, D, 0, 0); g.clearRect(0, 0, innerWidth, innerHeight);
    if (!wins.length) return;
    g.save(); g.beginPath();
    for (const w of wins) { w.pts.forEach((p, i) => g[i ? 'lineTo' : 'moveTo'](p[0], p[1])); g.closePath(); }
    g.clip();
    const wind = Math.sin(st.t * .3) * 6;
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
    const [px, py] = P(x, y), hh = Math.max(30, h * 1080 * st.k), w = Math.round(hh / 2);
    f.size(w); f.node.style.left = (px - w / 2) + 'px'; f.node.style.top = (py - hh * .95) + 'px';
  };
  st.place = () => {
    const W = innerWidth, H = innerHeight;
    st.k = Math.max(W / 1920, H / 1080); st.ox = (W - 1920 * st.k) / 2; st.oy = (H - 1080 * st.k) / 2;
    const N = st.N;
    if (!N) return;
    const c = N.chestFilm;
    Object.assign(chest.style, { left: st.ox + c[0] * st.k + 'px', top: st.oy + c[1] * st.k + 'px', width: (c[2] - c[0]) * st.k + 'px', height: (c[3] - c[1]) * st.k + 'px' });
    const tall = (N.brazier[1] - N.brazierTop[1]) * 2.5;     // room for the fire at its biggest
    flameAt(flames[0], N.brazier[0], N.brazier[1], tall);
    const pt = (N.papers[1] - N.papersTop[1]) * 2.2;
    flameAt(flames[1], N.papers[0] - .012, N.papers[1], pt);
    flameAt(flames[2], N.papers[0] + .02, N.papers[1] + .004, pt * .8);
    flameAt(flames[3], N.papers[0] - .035, N.papers[1] - .004, pt * .7);
    const [ox_, oy_] = P(...N.orb);
    Object.assign(orb.style, { left: ox_ + 'px', top: oy_ + 'px', width: 260 * st.k + 'px', height: 260 * st.k + 'px' });
    layoutSnow();
  };
  addEventListener('resize', st.place);

  // ---------- what the charms do to the room ----------
  st.setFire = level => { st.fire = clamp(level, 0, 4); };
  st.flash = () => { st.lumos = 1; st.lumosT = 0; };
  st.setBlaze = on => { st.blaze = on ? 1 : 0; };
  st.openChest = () => {
    if (!st.N || chest.readyState < 2) return false;
    chest.currentTime = 0; chest.classList.add('on');
    chest.play().catch(() => chest.classList.remove('on'));
    return true;
  };
  chest.addEventListener('ended', () => chest.classList.remove('on'));
  // a puff of steam where a fire was put out
  st.steam = (x, y, n = 7) => {
    if (!st.N) return;
    const [px, py] = P(x, y);
    for (let i = 0; i < n; i++) {
      const s = el('i', { class: 'rp-steam', style: `left:${px + (Math.random() - .5) * 60 * st.k}px;top:${py - 10 * st.k}px;--s:${(.6 + Math.random() * .8) * st.k};--d:${(Math.random() - .5) * 80}px;animation-delay:${i * .09}s` });
      node.append(s); setTimeout(() => s.remove(), 2600);
    }
  };
  st.at = (name, dy = 0) => st.N ? P(st.N[name][0], st.N[name][1] + dy) : [innerWidth / 2, innerHeight * .6];

  st.update = dt => {
    st.t += dt;
    // fire: the light pass brightens and the flame grows with each level; a flicker in both
    st.fireShown += (st.fire - st.fireShown) * Math.min(1, dt * 2.2);
    const lv = st.fireShown, i0 = Math.min(3, Math.floor(lv)), u = lv - i0;
    const fl = 1 + (Math.sin(st.t * 11) * .5 + Math.sin(st.t * 17.3) * .3 + Math.sin(st.t * 5.1) * .2) * .07;
    const lightK = lerp(FIRE[i0][0], FIRE[i0 + 1][0], u) * fl, power = lerp(FIRE[i0][1], FIRE[i0 + 1][1], u);
    pass.fire.style.opacity = Math.min(1, lightK).toFixed(3);
    pass.fire.style.filter = lightK > 1 ? `brightness(${lightK.toFixed(3)})` : '';
    if (flames[0]) { flames[0].to({ power, rate: 6 }); flames[0].tick(dt); }
    // the marking ablaze
    st.blazeShown += (st.blaze - st.blazeShown) * Math.min(1, dt * (st.blaze ? 1.6 : 3.5));
    const bk = st.blazeShown * (1 + Math.sin(st.t * 14) * .08 + Math.sin(st.t * 6.1) * .06);
    pass.blaze.style.opacity = Math.min(1, bk).toFixed(3);
    pass.blaze.style.filter = bk > 1 ? `brightness(${bk.toFixed(3)})` : '';
    for (let i = 1; i < 4; i++) if (flames[i]) { flames[i].to({ power: st.blaze ? 1.2 + i * .08 : 0, rate: st.blaze ? 2.2 : 5 }); flames[i].tick(dt); }
    // Candelume: up fast, a long glow, then away
    if (st.lumos > 0) {
      st.lumosT += dt;
      const t = st.lumosT, a = t < .35 ? t / .35 : t < 1.4 ? 1 : Math.max(0, 1 - (t - 1.4) / 2.4);
      if (t > 3.8) st.lumos = 0;
      pass.lumos.style.opacity = (a * (1 + Math.sin(t * 9) * .03)).toFixed(3);
      orb.style.opacity = a.toFixed(3); orb.style.transform = `translate(-50%,-50%) scale(${(.6 + a * .4 + Math.sin(t * 6) * .03).toFixed(3)})`;
    } else { pass.lumos.style.opacity = 0; orb.style.opacity = 0; }
    drawSnow(dt);
  };
  st.dispose = () => {
    removeEventListener('resize', st.place);
    chest.pause(); chest.removeAttribute('src'); chest.load();
    node.remove();
  };
  st.node = node;
  return st;
}
