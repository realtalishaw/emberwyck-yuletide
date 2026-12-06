// The duelling hall as rendered in Blender (blender/duelhall.py), with the live parts laid over it.
// From the back:
//   the still (media/duelhall.webp): the hall by moonlight, the braziers' fires out
//   the fire's light (media/duelhall-fire.webp), added on top ('screen'), flickering
//   the light of the opponent's wand (media/duelhall-glow.webp), rendered in white and tinted here to the spell it is
//   winding up, brighter as it builds
//   live flames (flame.js) in the six braziers
// The hall stage in world.js draws the duelling dummy (cut-outs rendered from the same camera: media/duelhall-<pose>.webp,
// loaded here), the wand in its hand, the spells and the shield in front of all of it, through a camera that sees
// exactly what the Blender camera saw (media/duelhall.json).
import { el, clamp } from './core.js';
import { makeFlame } from './flame.js';

const M = 'media/';
const css = c => '#' + c.getHexString();
export const DUMMY_POSES = ['idle', 'windup', 'stagger'];

const loaded = i => new Promise(r => { if (i.complete && i.naturalWidth) r(true); else { i.onload = () => r(true); i.onerror = () => r(false); } });

export function duelHall() {
  const node = el('div', { class: 'duelhall-plate', 'aria-hidden': 'true' });
  const img = (src, cls) => { const i = el('img', { class: cls, alt: '', draggable: 'false' }); i.src = M + src; return i; };
  const base = img('duelhall.webp', 'dh-base');
  const fire = img('duelhall-fire.webp', 'dh-light');
  const glowImg = img('duelhall-glow.webp', 'dh-pass');
  const tint = el('div', { class: 'dh-tintc' });
  const glow = el('div', { class: 'dh-glow' }, glowImg, tint);          // white light × the spell's colour, then 'screen'
  const layer = el('div', { class: 'dh-layer' }, base, fire, glow);     // all of it shakes together when you are hit
  node.append(layer);
  document.body.insertBefore(node, document.getElementById('world'));

  // the dummy's cut-outs: not shown here, but handed to the stage as textures
  const poses = {};
  for (const p of DUMMY_POSES) { const i = new Image(); i.decoding = 'async'; i.src = M + `duelhall-${p}.webp`; poses[p] = i; }

  const flames = [0, 1, 2, 3, 4, 5].map(i => { const f = makeFlame(i < 2 ? 150 : 100); if (f) { f.node.classList.add('dh-flame'); f.set({ color: '#ff7a24', power: 0 }); layer.append(f.node); } return f; });

  const notes = fetch(M + 'duelhall.json').then(r => r.ok ? r.json() : null).catch(() => null);
  const st = {
    N: null, k: 1, ox: 0, oy: 0, t: 0, poses, lit: 0,
    aura: 0, auraTo: 0, color: null,
    // true once the picture, its fire, the dummy and the notes are all here (false: the stage keeps its own 3D room)
    ready: Promise.all([notes, loaded(base), loaded(fire), ...DUMMY_POSES.map(p => loaded(poses[p]))])
      .then(([n, ...ok]) => { st.N = ok.every(Boolean) ? n : null; if (st.N) st.place(); else node.remove(); return !!st.N; }),
  };
  loaded(glowImg).then(ok => { if (!ok) glow.remove(); });
  const P = (x, y) => [st.ox + x * 1920 * st.k, st.oy + y * 1080 * st.k];          // a point on the still → the window

  const flameAt = (f, x, y, h) => {                       // a flame standing at (x, y) on the still, h of it tall
    if (!f) return;
    const [px, py] = P(x, y), hh = Math.max(24, h * 1080 * st.k), w = Math.round(hh / 2);
    f.size(w); f.node.style.left = (px - w / 2) + 'px'; f.node.style.top = (py - hh * .93) + 'px';
  };
  st.place = () => {
    const W = innerWidth, H = innerHeight;
    st.k = Math.max(W / 1920, H / 1080); st.ox = (W - 1920 * st.k) / 2; st.oy = (H - 1080 * st.k) / 2;
    if (!st.N) return;
    (st.N.fires || []).forEach((p, i) => flameAt(flames[i], p[0], p[1], (p[1] - p[2]) * 1.15));
  };
  addEventListener('resize', st.place);

  // the opponent's wand lights the piste: a colour (a THREE.Color or CSS) and how strongly (0..1)
  st.setAura = (c, k) => {
    const s = typeof c === 'string' ? c : css(c);
    if (s !== st.color) { st.color = s; tint.style.background = s; }
    st.auraTo = clamp(k, 0, 1);
  };
  // the picture shaken by (dx, dy) pixels, as the camera is when a spell hits you
  st.shake = (dx, dy) => {
    const s = 1 + Math.min(.03, (Math.abs(dx) + Math.abs(dy)) / Math.max(1, innerHeight) * 2.2);
    layer.style.transform = dx || dy ? `translate(${dx.toFixed(1)}px, ${dy.toFixed(1)}px) scale(${s.toFixed(4)})` : '';
  };
  st.update = dt => {
    st.t += dt;
    st.lit = Math.min(1, st.lit + dt * 1.5);              // the braziers catch as you come in
    const t = st.t;
    const fl = 1 + (Math.sin(t * 9.3) * .5 + Math.sin(t * 15.7) * .3 + Math.sin(t * 4.1) * .2) * .07;
    fire.style.opacity = clamp(st.lit * .94 * fl, 0, 1).toFixed(3);
    flames.forEach((f, i) => { if (f) { f.to({ power: st.lit * (i < 2 ? 1.05 : .95), rate: 2, lean: Math.sin(t * .6 + i * 1.7) * .14 }); f.tick(dt); } });
    st.aura += (st.auraTo - st.aura) * Math.min(1, dt * 8);
    glow.style.opacity = st.aura.toFixed(3);
  };
  st.dispose = () => { removeEventListener('resize', st.place); node.remove(); };
  st.node = node;
  return st;
}
