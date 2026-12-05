// Snow over the night-time screens (the title, the letter, the Great Hall, the trophy room).
// Three depths of flakes drift down past the castle; the nearest are big, soft and quick, the
// farthest are pin-pricks. It only draws while a night backdrop is showing.
const cv = document.getElementById('snow');
const g = cv ? cv.getContext('2d') : null;
const still = matchMedia('(prefers-reduced-motion: reduce)').matches;
let W = 0, H = 0, flakes = [], last = 0, gust = 0;

function resize() {
  const d = Math.min(devicePixelRatio || 1, 2);
  W = innerWidth; H = innerHeight;
  cv.width = Math.round(W * d); cv.height = Math.round(H * d);
  g.setTransform(d, 0, 0, d, 0, 0);
}
function flake(anywhere) {
  const depth = Math.random();                         // 0 far … 1 near
  return {
    x: Math.random() * W, y: anywhere ? Math.random() * H : -12,
    r: .6 + depth * depth * 3.4, v: 16 + depth * 62, sway: 8 + depth * 26,
    ph: Math.random() * 6.283, sp: .4 + Math.random() * .9, a: .28 + depth * .6, tw: Math.random() < .08,
  };
}
function frame(now) {
  requestAnimationFrame(frame);
  const on = document.getElementById('backdrop').classList.contains('night');
  const dt = Math.min(.05, (now - last) / 1000); last = now;
  if (!on) { if (cv.dataset.on) { g.clearRect(0, 0, W, H); delete cv.dataset.on; } return; }
  cv.dataset.on = '1';
  const want = Math.round(Math.min(260, W * H / 6200));
  while (flakes.length < want) flakes.push(flake(true));
  flakes.length = Math.min(flakes.length, want);
  gust += dt;
  const wind = Math.sin(gust * .23) * 14 + Math.sin(gust * .071) * 9;
  g.clearRect(0, 0, W, H);
  for (let i = 0; i < flakes.length; i++) {
    const f = flakes[i];
    f.ph += f.sp * dt;
    f.y += f.v * dt; f.x += (Math.sin(f.ph) * f.sway + wind * (f.r / 3)) * dt;
    if (f.y > H + 12) flakes[i] = flake(false);
    if (f.x < -20) f.x = W + 18; else if (f.x > W + 20) f.x = -18;
    const a = f.tw ? f.a * (.55 + .45 * Math.sin(f.ph * 5)) : f.a;
    if (f.r > 2.4) {                                   // the near ones are soft
      const gr = g.createRadialGradient(f.x, f.y, 0, f.x, f.y, f.r * 1.9);
      gr.addColorStop(0, `rgba(255,255,255,${a})`); gr.addColorStop(1, 'rgba(255,255,255,0)');
      g.fillStyle = gr; g.beginPath(); g.arc(f.x, f.y, f.r * 1.9, 0, 6.283); g.fill();
    } else { g.fillStyle = `rgba(240,246,255,${a})`; g.beginPath(); g.arc(f.x, f.y, f.r, 0, 6.283); g.fill(); }
  }
}
if (g) {
  resize(); addEventListener('resize', resize);
  if (still) {                                         // no motion wanted: a single quiet scattering
    const paint = () => { g.clearRect(0, 0, W, H); if (!document.getElementById('backdrop').classList.contains('night')) return; for (let i = 0; i < 120; i++) { const f = flake(true); g.fillStyle = `rgba(240,246,255,${f.a})`; g.beginPath(); g.arc(f.x, f.y, f.r, 0, 6.283); g.fill(); } };
    new MutationObserver(paint).observe(document.getElementById('backdrop'), { attributes: true, attributeFilter: ['class'] }); paint();
  } else requestAnimationFrame(t => { last = t; requestAnimationFrame(frame); });
}
