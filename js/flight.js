// Flying. You see your own broom from just behind; it goes wherever your wand (finger, pointer)
// points, and the pitch comes rushing toward you. Used by the Flying class and by Galehoop.
//
// A flight is a list of things that arrive at set times, each placed in the "lane" with u, v
// between -1 and 1 (left-right, down-up):
//   { t, type: 'ring',   u, v }           fly through it
//   { t, type: 'spark',  u, v }           fly into it to pick it up (Galehoop: something to score with)
//   { t, type: 'squall', u, v, sway }     keep out of it
//   { t, type: 'gate' }                   three hoops and a keeper: go through a hoop the keeper is not covering
//   { t, type: 'comet', dur }             flits about in front of you for `dur` seconds: stay on it to catch it
import { clamp, lerp } from './core.js';
import { fx } from './fx.js';
import { world } from './world.js';
import { wand } from './tracker.js';
import { sfx } from './sfx.js';
import { floatText, flashVignette } from './ui.js';

const V = world.V;

// The size of the lane at the broom's distance, which depends on the shape of the window.
export function lane(st) {
  const cam = st.camera, dist = cam.position.z - st.PLANE;
  const halfH = Math.tan(cam.fov * Math.PI / 360) * dist, halfW = halfH * cam.aspect;
  return { cx: 0, cy: 4.2, w: Math.min(halfW * .74, 5.2), h: halfH * .6 };
}
export const place = (st, u, v) => { const L = lane(st); return [L.cx + u * L.w, L.cy + v * L.h]; };

// Keep the broom under the wand. Call every frame while a flight scene is on screen.
export function steer(st, dt) {
  const L = lane(st), r = st.rider;
  if (wand.visible) {
    const p = world.pointOnPlaneZ(wand.x, wand.y, st.PLANE);
    const tx = clamp(p.x, L.cx - L.w * 1.25, L.cx + L.w * 1.25), ty = clamp(p.y, 1.2, L.cy + L.h * 1.45);
    const k = 1 - Math.pow(.0005, dt);
    const nx = lerp(r.position.x, tx, k), ny = lerp(r.position.y, ty, k);
    r.rotation.z = lerp(r.rotation.z, clamp(-(nx - r.position.x) / Math.max(dt, .001) * .05, -.6, .6), .15);
    r.rotation.x = lerp(r.rotation.x, clamp((ny - r.position.y) / Math.max(dt, .001) * .03, -.3, .3), .15);
    r.position.x = nx; r.position.y = ny;
  } else { r.rotation.z = lerp(r.rotation.z, 0, .1); r.rotation.x = lerp(r.rotation.x, 0, .1); }
  r.position.z = st.PLANE;
}

// Steering runs for as long as the scene lasts, whenever st.flying is true (set it false while the
// broom is on the ground or being moved by the story).
export function startSteering(ctx, st) {
  st.flying = true;
  return ctx.onUpdate(dt => { if (st.flying) steer(st, dt); });
}

// Runs one flight. Resolves { rings, missed, sparks, hits, goals, saved, wide, banked, comets, total }.
// opts: speed (metres a second), keeper (how fast the keeper flies, m/s), onEvent(kind, info), carry (start with this many sparks)
export function fly(ctx, st, items, { speed = 16, keeper = 2.2, onEvent = () => {} } = {}) {
  return new Promise(resolve => {
    const stats = { rings: 0, missed: 0, sparks: 0, hits: 0, goals: 0, saved: 0, wide: 0, banked: 0, comets: 0, carried: 0, total: items.filter(i => i.type === 'ring').length };
    const live = [], queue = [...items].sort((a, b) => a.t - b.t);
    const AHEAD = 150;                                     // metres away when a thing first appears
    const end = (queue.length ? Math.max(...queue.map(i => i.t + (i.dur || 0))) : 0) + 1.3;
    let T = 0, done = false;
    st.speed = speed;
    const screen = o => world.project(o.position);
    const pop = (o, text, color, size = 24) => { const p = screen(o); floatText(text, p.x, p.y - 30, color, size); fx.sparkle(p.x, p.y, { n: 18, color, speed: 220 }); };
    const drop = () => { const n = stats.carried; stats.carried = 0; return n; };

    const off = ctx.onUpdate(dt => {
      if (done) return;
      T += dt;
      const L = lane(st), me = st.rider.position;
      while (queue.length && (queue[0].t - T) * speed < AHEAD) {
        const it = queue.shift();
        let o;
        if (it.type === 'gate') { const xs = [-.72, 0, .72].map(u => L.cx + u * L.w); o = st.make.gate(xs, L.cy - L.h * .15); o.userData.kx = 0; }
        else {
          o = st.make[it.type]();
          const [x, y] = it.type === 'comet' ? [L.cx, L.cy] : place(st, it.u, it.v);
          o.position.set(x, y, 0); o.userData.x0 = x;
        }
        live.push({ it, o, state: 'coming', on: 0 });
      }
      for (let i = live.length - 1; i >= 0; i--) {
        const e = live[i], { it, o } = e;
        if (it.type === 'comet') {
          // it stays just ahead of the broom and darts from place to place
          const age = T - it.t;
          if (age < 0) { o.visible = false; continue; }
          o.visible = true;
          const k = Math.floor(age / .85), f = age / .85 - k;
          const spot = n => [L.cx + Math.sin(n * 2.4 + it.t) * L.w * .8, L.cy + Math.cos(n * 1.7 + it.t * 2) * L.h * .8];
          const a = spot(k), b = spot(k + 1), s = f * f * (3 - 2 * f);
          o.position.set(lerp(a[0], b[0], s), lerp(a[1], b[1], s), st.PLANE);
          o.userData.tail.scale.setScalar(2.2 + Math.sin(T * 20) * .5);
          const near = Math.hypot(me.x - o.position.x, me.y - o.position.y) < .95;
          e.on = near ? e.on + dt : Math.max(0, e.on - dt * .5);
          if (near && Math.random() < .5) { const p = screen(o); fx.sparkle(p.x, p.y, { n: 2, color: '#ffc23a', speed: 120 }); }
          if (e.on >= .5) { stats.comets++; pop(o, 'The comet!', '#ffc23a', 34); sfx.success(); onEvent('comet', stats); st.free(o); live.splice(i, 1); }
          else if (age > it.dur) { onEvent('cometGone', stats); st.free(o); live.splice(i, 1); }
          continue;
        }
        const z = st.PLANE - (it.t - T) * speed;
        o.position.z = z;
        if (it.type === 'squall') { o.position.x = o.userData.x0 + Math.sin(T * 1.6 + it.t) * (it.sway || 0) * L.w; o.userData.bolt.material.opacity = Math.random() < .06 ? .9 : o.userData.bolt.material.opacity * .8; o.rotation.z = Math.sin(T * 2 + it.t) * .2; }
        if (it.type === 'spark') o.scale.setScalar(1 + Math.sin(T * 9 + it.t) * .15);
        if (it.type === 'gate' && e.state === 'coming') {
          // the keeper chases the broom from side to side, but only so fast
          const kp = o.userData.keeper, xs = o.userData.hoops.map(h => h.x);
          const want = clamp(me.x, xs[0], xs[2]);
          o.userData.kx += clamp(want - o.userData.kx, -keeper * dt, keeper * dt);
          kp.position.x = o.userData.kx; kp.position.y = lerp(kp.position.y, o.userData.hoops[1].y - .3, .1);
        }
        if (e.state === 'coming' && z >= st.PLANE) {
          e.state = 'past';
          const d = Math.hypot(me.x - o.position.x, me.y - o.position.y);
          if (it.type === 'ring') {
            if (d < o.userData.r * .95) { stats.rings++; o.userData.t.material.color.set(0x8dff9a); pop(o, '✦', '#b8ffc0'); sfx.sparkle(); sfx.plop(); onEvent('ring', stats); }
            else { stats.missed++; o.userData.t.material.color.set(0xff6a5a); sfx.fizz(); onEvent('miss', stats); }
          } else if (it.type === 'spark') {
            if (d < 1.0) { stats.sparks++; stats.carried++; pop(o, '+1 spark', '#ffe08a', 20); sfx.sparkle(); o.visible = false; onEvent('spark', stats); }
          } else if (it.type === 'squall') {
            if (d < 1.1) { stats.hits++; const lost = drop(); st.shake = 1; flashVignette('hurt'); sfx.hurt(); pop(o, lost ? `Squall! ${lost} spark${lost > 1 ? 's' : ''} lost` : 'Squall!', '#c9a8ff'); onEvent('hit', stats); }
          } else if (it.type === 'gate') {
            const hoop = o.userData.hoops.find(h => Math.hypot(me.x - h.x, me.y - h.y) < h.r * .95);
            const n = drop();
            if (!hoop) { stats.wide++; floatText('Wide!', fx.W / 2, fx.H * .35, '#ff9a8a', 34); sfx.fizz(); onEvent('wide', stats, n); }
            else if (Math.abs(o.userData.kx - hoop.x) < 1.15) { stats.saved++; floatText('Saved by the keeper!', fx.W / 2, fx.H * .35, '#ff9a8a', 34); sfx.block(); onEvent('saved', stats, n); }
            else { stats.goals++; stats.banked += n; floatText(n ? `Through! ${n} spark${n > 1 ? 's' : ''} banked` : 'Through — but nothing to bank', fx.W / 2, fx.H * .35, '#b8ffc0', 34); sfx.success(); fx.sparkle(fx.W / 2, fx.H * .45, { n: 60, color: '#ffe08a', speed: 380 }); onEvent('goal', stats, n); }
          }
        }
        if (z > 6) { st.free(o); live.splice(i, 1); }
      }
      if (T >= end && !queue.length) {
        done = true; off();
        for (const e of live) st.free(e.o);
        resolve(stats);
      }
    });
    ctx.cleanups.push(() => { done = true; });
  });
}

// ---------- building courses ----------
// Rings in a wandering line, a beat apart. `wild` is how far each may be from the one before.
export function ringCourse(n, { start = 3, gap = 1.7, wild = .7 } = {}) {
  const out = [];
  let u = 0, v = 0;
  for (let i = 0; i < n; i++) {
    u = clamp(u + (Math.random() * 2 - 1) * wild, -1, 1); v = clamp(v + (Math.random() * 2 - 1) * wild * .8, -.9, 1);
    out.push({ t: start + i * gap, type: 'ring', u, v });
  }
  return out;
}
// Squalls dropped in between the rings of a course, away from the line you need to fly.
export function squallsFor(course, every = 3, sway = 0) {
  const out = [];
  for (let i = every - 1; i < course.length - 1; i += every) {
    const a = course[i], b = course[i + 1];
    const u = clamp((a.u + b.u) / 2 + (Math.random() < .5 ? -1 : 1) * .75, -1, 1);
    out.push({ t: (a.t + b.t) / 2, type: 'squall', u, v: (a.v + b.v) / 2, sway });
  }
  return out;
}
