// Snow over the night-time screens (the title, the letter, the Great Hall, the trophy room).
// Three depths drift down past the castle. The farthest flakes are pin-pricks; the nearer ones are
// the school's six snowflakes (flakes.js), turning and tumbling as they fall. It only draws while a
// night backdrop is showing.
import { FLAKES, sprite } from './flakes.js';

const cv = document.getElementById('snow');
const g = cv ? cv.getContext('2d') : null;
const still = matchMedia('(prefers-reduced-motion: reduce)').matches;
const TAU = Math.PI * 2;
let W = 0, H = 0, D = 1, flakes = [], last = 0, gust = 0;
let near = [], mid = [];                                 // each flake, drawn once: large, and small with bolder lines

function resize() {
  D = Math.min(devicePixelRatio || 1, 2);
  W = innerWidth; H = innerHeight;
  cv.width = Math.round(W * D); cv.height = Math.round(H * D);
  g.setTransform(D, 0, 0, D, 0, 0);
}
function flake(anywhere) {
  const depth = Math.random();                           // 0 far … 1 near
  const kind = depth < .52 ? 0 : depth < .9 ? 1 : 2;     // a pin-prick, a small flake, a near one
  return {
    x: Math.random() * W, y: anywhere ? Math.random() * H : -30, kind, depth,
    r: .6 + depth * 2.1,                                                       // pin-pricks
    size: kind === 1 ? 6 + (depth - .52) / .38 * 6.5 : 14 + (depth - .9) / .1 * 12,   // flakes, across
    v: 14 + depth * 46, sway: 8 + depth * 26,
    ph: Math.random() * TAU, sp: .4 + Math.random() * .9, tw: Math.random() < .08,
    a: kind === 0 ? .3 + depth * .75 : kind === 1 ? .5 + (depth - .52) * .9 : .9,
    art: Math.floor(Math.random() * FLAKES.length),
    rot: Math.random() * TAU, spin: (Math.random() - .5) * (kind === 2 ? 1.1 : 1.9),
    tum: Math.random() * TAU, tsp: Math.random() < .55 ? .5 + Math.random() * 1.1 : 0,   // about half tumble edge-on as they fall
  };
}
function draw(f, a) {
  if (f.kind === 0) {
    g.setTransform(D, 0, 0, D, 0, 0);
    g.globalAlpha = a; g.fillStyle = '#f0f6ff';
    g.beginPath(); g.arc(f.x, f.y, f.r, 0, TAU); g.fill();
    return;
  }
  const s = (f.kind === 2 ? near : mid)[f.art], size = f.size * s.grow;
  const c = Math.cos(f.rot) * D, n = Math.sin(f.rot) * D, sx = f.tsp ? .42 + .58 * Math.abs(Math.cos(f.tum)) : 1;
  g.setTransform(c * sx, n * sx, -n, c, f.x * D, f.y * D);
  g.globalAlpha = a;
  g.drawImage(s.img, -size / 2, -size / 2, size, size);
}
function frame(now) {
  requestAnimationFrame(frame);
  const on = document.getElementById('backdrop').classList.contains('night');
  const dt = Math.min(.05, (now - last) / 1000); last = now;
  if (!on) { if (cv.dataset.on) { g.setTransform(D, 0, 0, D, 0, 0); g.clearRect(0, 0, W, H); delete cv.dataset.on; } return; }   // unturned first, or the last flake drawn keeps its corner
  cv.dataset.on = '1';
  const want = Math.round(Math.min(260, W * H / 6200));
  while (flakes.length < want) flakes.push(flake(true));
  flakes.length = Math.min(flakes.length, want);
  gust += dt;
  const wind = Math.sin(gust * .23) * 14 + Math.sin(gust * .071) * 9;
  g.setTransform(D, 0, 0, D, 0, 0);
  g.clearRect(0, 0, W, H);
  for (let i = 0; i < flakes.length; i++) {
    const f = flakes[i];
    f.ph += f.sp * dt; f.rot += f.spin * dt; f.tum += f.tsp * dt;
    f.y += f.v * dt; f.x += (Math.sin(f.ph) * f.sway + wind * (.2 + f.depth * .95)) * dt;
    if (f.y > H + 30) { flakes[i] = flake(false); continue; }
    if (f.x < -30) f.x = W + 28; else if (f.x > W + 30) f.x = -28;
    draw(f, f.tw ? f.a * (.55 + .45 * Math.sin(f.ph * 5)) : f.a);
  }
  g.globalAlpha = 1;
}
if (g) {
  near = FLAKES.map(d => sprite(d, 72));
  mid = FLAKES.map(d => sprite(d, 36, 1.7));
  resize(); addEventListener('resize', resize);
  if (still) {                                           // no motion wanted: a single quiet scattering
    const paint = () => {
      g.setTransform(D, 0, 0, D, 0, 0); g.clearRect(0, 0, W, H);
      if (!document.getElementById('backdrop').classList.contains('night')) return;
      for (let i = 0; i < 120; i++) { const f = flake(true); f.tsp = 0; draw(f, f.a); }
      g.globalAlpha = 1;
    };
    new MutationObserver(paint).observe(document.getElementById('backdrop'), { attributes: true, attributeFilter: ['class'] });
    addEventListener('resize', paint); paint();
  } else requestAnimationFrame(t => { last = t; requestAnimationFrame(frame); });
}
