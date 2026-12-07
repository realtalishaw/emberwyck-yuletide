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
import * as THREE from 'three';
import { clamp, lerp, el, save, rand } from './core.js';
import { fx } from './fx.js';
import { world, tween } from './world.js';
import { wand } from './tracker.js';
import { sfx } from './sfx.js';
import { floatText, flashVignette, banner } from './ui.js';
import { glow } from './maze-stage.js';

const V = world.V;
const OFF = V(0, -100, 0);   // where you count as being while you have fallen off

// The size of the lane at the broom's distance, which depends on the shape of the window.
export function lane(st) {
  const cam = st.aim || st.camera, dist = cam.position.z - st.PLANE;
  const halfH = Math.tan(cam.fov * Math.PI / 360) * dist, halfW = halfH * cam.aspect;
  return { cx: 0, cy: 4.2, w: Math.min(halfW * .74, 5.2), h: halfH * .6 };
}
export const place = (st, u, v) => { const L = lane(st); return [L.cx + u * L.w, L.cy + v * L.h]; };

// Keep the broom going where the wand points. Call every frame while a flight scene is on screen.
// From behind the broom (st.fp < .5) the broom simply sits under the wand: the view stays put, so a spot on the
// screen is a spot in the lane. From the saddle (first person) your eyes move with the broom, so instead the
// wand's tip is drawn on the screen (as in class) and the broom flies towards whatever is under it: put the tip
// on a ring and you fly into it. The further from the middle of the view you point, the harder it turns.
// Sideways speed for each unit of tan(angle) off the middle of the view, as a share of the speed down the pitch:
// at 1 the broom turns exactly enough to fly into whatever stays under the tip (so keep the tip on a ring).
const TURN = 1, TURN_MAX = 13;
const pov = new THREE.PerspectiveCamera();
export function steer(st, dt) {
  const L = lane(st), r = st.rider;
  const fp = (st.fp || 0) >= .5;
  fx.showCursor = fp && !!st.flying;
  if (!wand.visible) { st.vel && st.vel.set(0, 0, 0); r.rotation.z = lerp(r.rotation.z, 0, .1); r.rotation.x = lerp(r.rotation.x, 0, .1); r.position.z = st.PLANE; return; }
  const sink = st.power != null ? clamp(.3 - st.power, 0, .3) * 6 : 0;   // a broom running out of charge drops
  const X0 = L.cx - L.w * 1.25, X1 = L.cx + L.w * 1.25, Y0 = 1.2, Y1 = L.cy + L.h * 1.45;
  let nx, ny;
  if (fp) {
    // read the wand against a level view from where your eyes are (not the banking one, or a turn would feed itself)
    const cam = st.camera;
    pov.fov = cam.fov; pov.aspect = cam.aspect; pov.position.copy(cam.position); pov.rotation.set(-.1, 0, 0); pov.updateProjectionMatrix(); pov.updateMatrixWorld();
    const d = V(wand.x * 2 - 1, -(wand.y * 2 - 1), .5).unproject(pov).sub(pov.position).normalize();
    const tx = d.x / -d.z, ty = (d.y / -d.z) + Math.tan(.1);              // tan of the angle off straight ahead
    const dead = q => Math.sign(q) * Math.max(0, Math.abs(q) - .03);
    const slow = st.charging ? .35 : 1;                                   // both hands busy charging: slow to turn
    st.vel = st.vel || V();
    const k = 1 - Math.exp(-dt / .09);
    const fwd = Math.max(st.speed || 0, 10) * TURN * slow;
    st.vel.x += (clamp(dead(tx) * fwd, -TURN_MAX, TURN_MAX) - st.vel.x) * k;
    st.vel.y += (clamp(dead(ty) * fwd, -TURN_MAX * .7, TURN_MAX * .7) - sink * 2 - st.vel.y) * k;
    nx = clamp(r.position.x + st.vel.x * dt, X0, X1);
    ny = clamp(r.position.y + st.vel.y * dt, Y0, Y1);
  } else {
    const p = aimAt(st, wand.x, wand.y);
    const tx = clamp(p.x, X0, X1), ty = clamp(p.y - sink, Y0, Y1);
    const k = 1 - Math.pow(st.charging ? .25 : .0005, dt);
    nx = lerp(r.position.x, tx, k); ny = lerp(r.position.y, ty, k);
  }
  r.rotation.z = lerp(r.rotation.z, clamp(-(nx - r.position.x) / Math.max(dt, .001) * .05, -.6, .6), .15);
  r.rotation.x = lerp(r.rotation.x, clamp((ny - r.position.y) / Math.max(dt, .001) * .03, -.3, .3), .15);
  r.position.x = nx; r.position.y = ny;
  r.position.z = st.PLANE;
}

// Where in the broom's plane a point on the screen means, read against the fixed view from behind the broom.
function aimAt(st, nx, ny) {
  const cam = st.aim || st.camera;
  const p = V(nx * 2 - 1, -(ny * 2 - 1), .5).unproject(cam), dir = p.sub(cam.position).normalize();
  return cam.position.clone().addScaledVector(dir, (st.PLANE - cam.position.z) / dir.z);
}

// Steering runs for as long as the scene lasts, whenever st.flying is true (set it false while the
// broom is on the ground or being moved by the story).
export function startSteering(ctx, st) {
  st.flying = true;
  return ctx.onUpdate(dt => { if (st.flying) steer(st, dt); });
}

// Sparks carried together are worth more: three or more at once count double, six or more treble.
export const carryMult = n => n >= 6 ? 3 : n >= 3 ? 2 : 1;

// Runs one flight. Resolves { rings, missed, sparks, hits, goals, saved, wide, banked, comets, total, rival }.
// opts: speed (metres a second), keeper (how fast the keeper flies, m/s), onEvent(kind, info, n),
// rival: { color, skill 0..3 } puts a flyer from the other house on the course, racing you for the same sparks
// (see the rival, below); stats.rival then says what they took, lost, and were still carrying at the end.
// rival: { color, house, look, remote } is another player instead, flying the same course on their own computer
// (the live race): remote is kept up to date with where they are, { u, v (in the lane), t (how far down the
// course, in seconds), b (boosting) }, and their flyer is simply drawn there. st.courseT says how far you are.
export function fly(ctx, st, items, { speed = 16, keeper = 2.2, onEvent = () => {}, rival = null } = {}) {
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
    st.dropAll = drop;                                    // falling off your broom drops what you carry, too

    // ---- the rival: a flyer from the other house, a few metres ahead or behind (R.d, + is ahead of you), who
    // flies for whichever spark they can reach first. Whoever is further ahead gets the first go at a spark, so
    // boosting past them takes the course from them. Fly into them while boosting and you snatch one of their
    // sparks (and they will do the same to you). Squalls knock their sparks out of their hands just as yours.
    const LEAD = rival ? 2.5 + (rival.skill || 0) * .7 : 0;     // where they settle: a little ahead, in view (further as the houses get better)
    const R = rival ? { x: 0, y: 4.2, vx: 0, d: LEAD, boostT: 0, carried: 0, took: 0, lost: 0, stolen: 0, cd: 0, o: st.make.flyer(rival.color), seen: new Set() } : null;
    const rivalZ = () => st.PLANE - R.d;
    // drawn no nearer the camera than just behind you, so someone trailing never fills the screen; well behind, out of sight
    const drawRival = y => { R.o.position.set(R.x, y, st.PLANE - Math.max(R.d, -.5)); R.o.visible = R.d > -2.5; };
    // they are a student on a broom too (broomRider, below), their own look in their house's robes, once loaded
    if (R) {
      R.rider = broomRider(ctx, { look: rival.look || 'random', house: rival.house || null });
      R.rider.g.position.y = -.3; R.rider.g.visible = false; R.o.add(R.rider.g);
      R.rider.ready.then(f => { if (!f || done) return; for (const c of R.o.children) if (c !== R.rider.g) c.visible = false; R.rider.g.visible = true; });
    }
    const hex = rival ? '#' + [16, 8, 0].map(b => Math.round(((rival.color >> b) & 255) * .55 + 255 * .45).toString(16).padStart(2, '0')).join('') : '';   // their colour, lightened to read on snow

    const off = ctx.onUpdate(dt => {
      if (done) return;
      const K = st.boostK || 1;                           // a boost runs the whole course faster
      T += dt * K; st.speed = speed * K; st.courseT = T;
      const L = lane(st), me = st.offCourse ? OFF : st.rider.position;
      if (R) (rival.remote ? remoteFly : rivalFly)(dt, K, L, me);
      if (rival && rival.remote && rival.remote.gone) { queue.length = 0; T = Math.max(T, end); }   // they have left: the flight is over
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
            if (d < 1.0 && o.visible) {
              stats.sparks++; stats.carried++; const m = carryMult(stats.carried);
              pop(o, m > 1 && carryMult(stats.carried - 1) < m ? `×${m}!` : '+1 spark', m > 1 ? '#ffd24a' : '#ffe08a', m > 1 ? 30 : 20);
              sfx.sparkle(); if (m > carryMult(stats.carried - 1)) sfx.chime(); o.visible = false; onEvent('spark', stats);
            }
          } else if (it.type === 'squall') {
            if (d < 1.1) { stats.hits++; const lost = drop(); st.shake = 1; if (st.knock) st.knock(.3); flashVignette('hurt'); sfx.hurt(); pop(o, lost ? `Squall! ${lost} spark${lost > 1 ? 's' : ''} lost` : 'Squall!', '#c9a8ff'); onEvent('hit', stats); }
          } else if (it.type === 'gate') {
            const hoop = o.userData.hoops.find(h => Math.hypot(me.x - h.x, me.y - h.y) < h.r * .95);
            const n = drop();
            if (!hoop) { stats.wide++; floatText('Wide!', fx.W / 2, fx.H * .35, '#ff9a8a', 34); sfx.fizz(); onEvent('wide', stats, n); }
            else if (Math.abs(o.userData.kx - hoop.x) < 1.15) { stats.saved++; floatText('Saved by the keeper!', fx.W / 2, fx.H * .35, '#ff9a8a', 34); sfx.block(); onEvent('saved', stats, n); }
            else { stats.goals++; stats.banked += n; const m = carryMult(n); floatText(n ? `Through! ${n} spark${n > 1 ? 's' : ''}${m > 1 ? ` ×${m}` : ''} = ${n * 10 * m}` : 'Through — but nothing to bank', fx.W / 2, fx.H * .35, '#b8ffc0', 34); sfx.success(); fx.sparkle(fx.W / 2, fx.H * .45, { n: 60 + n * 10, color: '#ffe08a', speed: 380 + n * 20 }); onEvent('goal', stats, n); }
          }
        }
        if (z > 6) { st.free(o); live.splice(i, 1); }
      }
      if (T >= end && !queue.length) {
        done = true; off();
        for (const e of live) st.free(e.o);
        if (R) { stats.rival = rival.remote ? null : { carried: R.carried, took: R.took, lost: R.lost, stolen: R.stolen }; R.rider.dispose(); st.free(R.o); }
        st.dropAll = null; st.speed = speed;
        resolve(stats);
      }
    });
    ctx.cleanups.push(() => { if (done) return; done = true; st.dropAll = null; if (R) { R.rider.dispose(); st.free(R.o); } });

    // the other player: drawn where they say they are, a little smoothed, ahead or behind by how much further
    // down the course they are than you
    function remoteFly(dt, K, L) {
      const r = rival.remote, a = 1 - Math.exp(-dt / .12);
      const nx = lerp(R.x, L.cx + clamp(r.u || 0, -1.3, 1.3) * L.w, a), ny = lerp(R.y, L.cy + clamp(r.v || 0, -1.6, 1.6) * L.h, a);
      R.vx = lerp(R.vx, (nx - R.x) / Math.max(dt, 1e-3), .1); R.x = nx; R.y = ny;
      R.d = lerp(R.d, clamp(((r.t || 0) - T) * speed, -8, 14), 1 - Math.exp(-dt / .3));
      st.rivalLead = R.d;
      drawRival(R.y - .35 + Math.sin(T * 2.3) * .05);
      R.o.rotation.set(-.08 + (r.b ? -.12 : 0), 0, clamp(-R.vx * .12, -.5, .5)); R.rider.lean = r.b ? 1 : 0;
    }
    function rivalFly(dt, K, L, me) {
      const skill = rival.skill, fast = speed * K;
      // who is ahead: your boost eats into their lead; now and then they boost too; otherwise it settles
      R.boostT = Math.max(0, R.boostT - dt);
      if (!R.boostT && Math.random() < dt * (.1 + skill * .05)) R.boostT = .9;
      R.d += ((R.boostT ? 1.6 : 1) - K) * speed * dt * .55;
      R.d += (LEAD - R.d) * (1 - Math.exp(-dt / 7));
      R.d = clamp(R.d, -8, 14);
      st.rivalLead = R.d;
      const z = rivalZ();
      // where to go: the soonest spark still ahead of them that they can get to in time
      let goal = null;
      for (const e of live) {
        if (e.it.type !== 'spark' || !e.o.visible || e.o.position.z >= z - .3) continue;
        if (e.want === undefined) e.want = Math.random() < .68 + skill * .1;          // they do not go for every one
        const tLeft = (z - e.o.position.z) / fast, need = Math.hypot(e.o.position.x - R.x, e.o.position.y - R.y) / (1.9 + skill * .55);
        if (!e.want || tLeft > 1.6) continue;                                          // nor see it until it is close
        if (need <= tLeft * 1.15 && (!goal || e.o.position.z > goal.o.position.z)) goal = e;
      }
      let tx = goal ? goal.o.position.x : L.cx + Math.sin(T * .7) * L.w * .4, ty = goal ? goal.o.position.y : L.cy + Math.sin(T * .9) * L.h * .3;
      // and keep clear of squalls, more or less, depending how good they are
      for (const e of live) {
        if (e.it.type !== 'squall' || e.o.position.z >= z || z - e.o.position.z > fast * 1.1) continue;
        if (e.dodge === undefined) e.dodge = Math.random() < .45 + skill * .15;
        const dx = R.x - e.o.position.x;
        if (e.dodge && Math.abs(dx) < 1.6 && Math.abs(R.y - e.o.position.y) < 1.4) tx = e.o.position.x + (dx >= 0 ? 1.9 : -1.9);
      }
      tx = clamp(tx, L.cx - L.w * 1.2, L.cx + L.w * 1.2); ty = clamp(ty, 1.4, L.cy + L.h * 1.3);
      const v = 1.9 + skill * .55, nx = R.x + clamp(tx - R.x, -v * dt, v * dt), ny = R.y + clamp(ty - R.y, -v * dt, v * dt);
      R.vx = lerp(R.vx, (nx - R.x) / Math.max(dt, 1e-3), .1); R.x = nx; R.y = ny;
      drawRival(R.y - .35 + Math.sin(T * 2.3) * .05);
      R.o.rotation.set(-.08 + (R.boostT ? -.12 : 0), 0, clamp(-R.vx * .12, -.5, .5)); R.rider.lean = R.boostT ? 1 : 0;
      // sparks and squalls that reach them
      for (const e of live) {
        if (e.it.type !== 'spark' && e.it.type !== 'squall') continue;
        if (R.seen.has(e) || e.o.position.z < z) continue;
        R.seen.add(e);
        const near = Math.hypot(e.o.position.x - R.x, e.o.position.y - R.y);
        if (e.it.type === 'spark' && e.o.visible && near < 1.0) {
          e.o.visible = false; R.carried++; R.took++;
          if (z < st.PLANE + 2) { const p = world.project(R.o.position); floatText(R.d > 0 ? 'They got there first!' : 'They took it', p.x, p.y - 40, hex, 20); }
          sfx.fizz(); onEvent('rivalSpark', stats, R.carried);
        } else if (e.it.type === 'squall' && near < 1.1 && R.carried) {
          const n = R.carried; R.carried = 0; R.lost += n;
          const p = world.project(R.o.position); floatText(`Squall! They drop ${n}`, p.x, p.y - 40, '#c9a8ff', 22); sfx.plop(); onEvent('rivalHit', stats, n);
        }
      }
      // shoulder to shoulder: a boost takes a spark from whoever is not boosting
      R.cd = Math.max(0, R.cd - dt);
      if (!R.cd && Math.abs(R.d) < 1.8 && !st.offCourse && Math.hypot(me.x - R.x, me.y - R.y) < 1.25) {
        R.cd = 1.4; st.shake = .7; sfx.block();
        const mine = st.boost > 0, theirs = R.boostT > 0;
        if (mine && R.carried) { R.carried--; R.stolen++; stats.carried++; floatText('Snatched one!', fx.W / 2, fx.H * .4, '#ffe08a', 30); sfx.sparkle(); onEvent('steal', stats); }
        else if (theirs && !mine && stats.carried) { stats.carried--; R.carried++; floatText('They snatched one!', fx.W / 2, fx.H * .4, hex, 30); onEvent('stolen', stats); }
        else floatText('Bump!', fx.W / 2, fx.H * .4, '#fff3c4', 26);
        R.x += (R.x >= me.x ? 1 : -1) * .9;                // they bounce off
      }
    }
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

// ---------- a student on a broom ----------
// The student you made in the fitting mirror (avatar.js: save.data.look, in your house's robes), or anyone else's,
// sat astride the broom rendered in Blender (media/fly-broom.glb). Built in the broom's own frame, like the riders
// in world.js: the origin on the shaft at its balance point, the tip down -Z, the rider facing the tip, so it is
// seen from behind. broomRider(ctx, { look, house, size }) → { g, ready, tumble, wobble, lean, dispose() }:
// g (a Group) is there at once, with the broom in it as soon as that loads; ready resolves with the figure (or
// null) once it is sat on. Set tumble (0..1, falling off), wobble (a broom running dry), lean (a boost) and
// charge (0..1, or null): the runes on the binding, glowing as brightly as the broom is charged.
const glbs = {};
const loadGLB = f => glbs[f] || (glbs[f] = import('three/addons/loaders/GLTFLoader.js').then(({ GLTFLoader }) => new GLTFLoader().loadAsync('media/' + f)));
const HIPS = [0, .48, -.4];       // where the figure's hips are in its seated pose (Sit_Chair_Idle), facing +Z
export function broomRider(ctx, { look = null, house = null, size = .64 } = {}) {
  const g = new THREE.Group(), body = new THREE.Group(), seat = new THREE.Group();
  g.add(body); body.add(seat);
  seat.position.set(0, .06, .14);  // the hips, on the shaft a little behind its middle
  seat.rotation.x = -.22;          // leaning into the flight
  let dead = false, t = Math.random() * 9;
  const api = { g, fig: null, tumble: 0, wobble: 0, lean: 0, charge: null, charging: false, dispose };
  const runes = glow(0x9fd8ff, .55, 0); runes.position.set(0, .02, .78); body.add(runes);
  loadGLB('fly-broom.glb').then(gl => { if (dead) return; const b = gl.scene.clone(true); b.position.z = .32; body.add(b); }).catch(() => {});
  api.ready = import('./avatar.js').then(A => A.figure(look === 'random' ? A.randomLook() : look || save.data.look || A.defaultLook(), house ?? save.data.house ?? null)).then(f => {
    if (dead) { f.dispose(); return null; }
    api.fig = f;
    // both hands on the shaft, so no wand; and the uniform's skirt, a stiff mesh hung from the hips, would stand
    // straight down through the broom with the legs sat forward, so it is left off (the robe covers the seat)
    f.root.traverse(o => { if (o.name === '1H_Wand' || o.name === 'Uniform_Skirt') o.visible = false; });
    f.play('Sit_Chair_Idle', { fade: 0 }); f.update(.4);
    f.root.rotation.y = Math.PI; f.root.scale.setScalar(size);
    f.root.position.set(0, -HIPS[1] * size, HIPS[2] * size);                 // its hips on the seat (turned round: -z)
    seat.add(f.root);
    return f;
  }).catch(e => { console.warn('broomRider', e); return null; });
  const off = ctx.onUpdate(dt => {
    t += dt;
    if (api.fig) api.fig.update(dt);
    const T = api.tumble;
    body.position.y = Math.sin(t * 2.2) * .03 - T * T * 3.2;
    body.rotation.set(-T * 1.1 + api.lean * -.12, 0, T * 2.4 + api.wobble * 2);
    seat.rotation.x = -.22 - api.lean * .18;
    const p = api.charge;
    runes.material.opacity = p == null ? 0 : api.charging ? .6 + .4 * Math.abs(Math.sin(t * 9)) : p < .25 ? p * 3 * (.5 + .5 * Math.sin(t * 14)) : .2 + p * .6;
    runes.scale.setScalar(.35 + (p || 0) * .35);
  });
  function dispose() { dead = true; off(); g.removeFromParent(); if (api.fig) api.fig.dispose(); }
  return api;
}
// On the pitch: your own student takes the place of the plain rider (world.js) once the figure has loaded.
export function seatYou(ctx, st) {
  const R = broomRider(ctx);
  R.g.position.y = -.3; R.g.visible = false; st.rider.add(R.g);              // where the plain rider's broom is
  R.ready.then(f => { if (!f || !ctx.alive) return; for (const c of st.rider.children) if (c !== R.g && !c.isSprite) c.visible = false; R.g.visible = true; });
  ctx.onUpdate(() => { R.tumble = st.tumble || 0; R.wobble = st.wobble || 0; R.lean = clamp(((st.boostK || 1) - 1) / (BOOST - 1), 0, 1); R.charge = st.power ?? null; R.charging = !!st.charging; });
  return R;
}

// ---------- the chasm in the frozen passages ----------
// The same flying as in class, over the chasm: your student on your broom, seen from just behind, flying where the
// wand points; gold hoops to fly through, and squalls that down here are ice, whirling shards of it, to keep clear
// of. Nothing down here throws you off: an ice squall knocks you about and costs you the hoop, and the broom flies
// on, so the far side is always reached. Works in the maze stage (maze-stage.js): its camera is wherever `view` says
// your eyes are, so the view is drawn back behind the rider for the flight and brought down onto the far ledge after.
// opts: { scene, view, cavern, eye (EYE), dir ([dx, dz] across), yaw, endZ (the far lip, along z), land ({x, z}: the
// far ledge, where you end up standing), from (where you get on), endCam (see the landing), shake(n), onHit() }.
// Resolves { rings, total, hits }.
export async function crossChasm(ctx, { scene, view, cavern: C, eye, dir, yaw, endZ, land, from = null, endCam = null, shake = () => {}, onHit = () => {} }) {
  const s = dir[1];                                   // which way along z is across (the chasm runs along z)
  const mid = (C.X0 + C.X1) / 2, HALF = Math.min(4.6, (C.X1 - C.X0) / 2 - 1.3), CY = 2.3, HY = 2.4;
  const BACK = 5.2, RISE = 1.05, SPEED = 4.3, LOOK = -.08;
  const stand = { x: view.x, z: view.z };
  // with endCam, the passages were seen from behind you until now: carry on from that same view
  if (endCam) Object.assign(view, { y: endCam.up - eye, z: stand.z - s * endCam.back, pitch: Math.atan2(endCam.look - endCam.up, endCam.back + endCam.ahead), roll: 0, yaw });
  const P = V(from ? from.x : stand.x + .4, from ? from.y : 1.1, from ? from.z : stand.z + s * 1.3);
  const R = broomRider(ctx);
  R.g.rotation.y = yaw; R.g.position.copy(P); scene.add(R.g);
  await Promise.race([R.ready, ctx.wait(2.5)]);
  if (!ctx.alive) { R.dispose(); return { rings: 0, total: 0, hits: 0 }; }
  // the course: hoops along the way over, a beat apart, and ice squalls in between, off the line
  const z0 = stand.z + s * 1.2, L = (endZ - z0) * s, items = [];
  const ice = new THREE.MeshStandardMaterial({ color: 0xd8f0ff, roughness: .08, metalness: .2, emissive: 0x3a7ac8, emissiveIntensity: .55, transparent: true, opacity: .88, flatShading: true });
  const gold = new THREE.MeshBasicMaterial({ color: 0xffd76a });
  let u = 0, v = 0;
  const n = Math.max(4, Math.floor((L - 9) / 3.6));
  for (let i = 0; i < n; i++) {
    u = clamp(u + rand(-.75, .75), -.85, .85); v = clamp(v + rand(-.6, .6), -.75, .8);
    const a = 6 + i * (L - 10) / (n - 1);
    const g = new THREE.Group(), r = 1.05;
    g.add(new THREE.Mesh(new THREE.TorusGeometry(r, .075, 8, 32), gold.clone()));
    g.add(glow(0xffd76a, r * 3, .2));
    g.position.set(mid + u * HALF, CY + v * HY, z0 + s * a); g.rotation.y = yaw;
    g.userData.hoop = true; scene.add(g); items.push({ type: 'ring', a, o: g, r });
    if (i % 2 === 1 && i < n - 1) {
      // an ice squall: shards of ice whirling about a cold heart, between this hoop and the next, off the line
      const q = new THREE.Group(), spin = new THREE.Group(); q.add(spin);
      for (let k = 0; k < 7; k++) {
        const m = new THREE.Mesh(new THREE.OctahedronGeometry(.16 + Math.random() * .16, 0), ice);
        const an = k / 7 * Math.PI * 2, rr = .35 + Math.random() * .35;
        m.position.set(Math.cos(an) * rr, (Math.random() - .5) * .7, Math.sin(an) * rr); m.scale.y = 1.8 + Math.random();
        m.rotation.set(Math.random() * 3, Math.random() * 3, Math.random() * 3); spin.add(m);
      }
      q.add(glow(0x9fd8ff, 2.6, .5)); q.add(glow(0xffffff, .7, .7));
      const qu = clamp(u + (u > 0 ? -1 : 1) * rand(.7, 1), -1, 1), qv = clamp(v + rand(-.3, .3), -.8, .8);
      q.position.set(mid + qu * HALF, CY + qv * HY, z0 + s * (a + (L - 10) / (n - 1) / 2));
      q.userData.iceSquall = true; scene.add(q); items.push({ type: 'squall', a: (q.position.z - z0) * s, o: q, spin, x0: q.position.x, ph: Math.random() * 6 });
    }
  }
  const total = items.filter(i => i.type === 'ring').length;
  const stats = { rings: 0, total, hits: 0 };
  // on you get: the view draws back behind you as you rise off the ledge
  const v0 = { x: view.x, y: view.y, z: view.z, pitch: view.pitch, roll: view.roll };
  const P1 = V(mid + (P.x - mid) * .3, CY, z0 + s * 1.0);
  // the view: behind and a little above, and kept under the roof of the passage while it is still in one
  const camFor = p => {
    const z = p.z - s * BACK, inCave = (z - C.Z0) * (C.Z1 - z) > 0;
    return { x: mid + (p.x - mid) * (inCave ? .6 : .25), y: Math.min(p.y + RISE, inCave ? 7.5 : 3.9) - eye, z };
  };
  sfx.whoosh(1, 0);
  await tween(1.5, k => {
    const e = k * k * (3 - 2 * k);
    R.g.position.lerpVectors(P, P1, e); R.g.position.y += Math.sin(k * Math.PI) * .5;
    const c = camFor(R.g.position);
    view.x = lerp(v0.x, c.x, e); view.y = lerp(v0.y, c.y, e); view.z = lerp(v0.z, c.z, e);
    view.pitch = lerp(v0.pitch, LOOK, e); view.roll = lerp(v0.roll, 0, e); view.yaw = yaw;
  });
  if (!ctx.alive) { R.dispose(); for (const it of items) scene.remove(it.o); return stats; }
  // the flight
  const pos = R.g.position, vel = V();
  let along = (pos.z - z0) * s, T = 0, knock = 0;
  const pop = (o, text, color) => { const p = world.project(o.position); floatText(text, p.x, p.y - 30, color, 24); fx.sparkle(p.x, p.y, { n: 18, color, speed: 220 }); };
  await new Promise(resolve => {
    const off = ctx.onUpdate(dt => {
      T += dt;
      const was = along;
      along += SPEED * dt;
      // steering: the broom goes where the wand points, across the width of the chasm and up and down it
      let tx = pos.x, ty = pos.y;
      if (wand.visible) { tx = mid + clamp((wand.x - .5) * 2.3, -1, 1) * HALF; ty = CY - clamp((wand.y - .5) * 2.3, -1, 1) * HY; }
      // near either end, keep low enough for the doorways
      const ends = Math.min(along, L - along);
      if (ends < 3) ty = Math.min(ty, 2.6);
      const k = 1 - Math.exp(-dt / .16), nx = lerp(pos.x, tx, k) + knock * dt, ny = lerp(pos.y, ty, k);
      knock *= Math.exp(-dt * 4);
      vel.set((nx - pos.x) / Math.max(dt, 1e-3), (ny - pos.y) / Math.max(dt, 1e-3), 0);
      pos.set(clamp(nx, C.X0 + .8, C.X1 - .8), clamp(ny, -1.2, 5.6), z0 + s * along);
      R.g.rotation.set(clamp(vel.y * .03, -.3, .3), yaw, clamp(-vel.x * .05, -.6, .6), 'YXZ');
      // the view, from just behind and above, following
      const c = camFor(pos);
      view.x += (c.x - view.x) * Math.min(1, dt * 6); view.y += (c.y - view.y) * Math.min(1, dt * 6); view.z = c.z;
      view.roll += (-vel.x * .012 - view.roll) * Math.min(1, dt * 5); view.pitch = LOOK; view.yaw = yaw;
      // the hoops and the squalls, as you reach them
      for (const it of items) {
        if (it.type === 'squall') {
          it.spin.rotation.y += dt * 2.6; it.spin.rotation.x = Math.sin(T * 1.3 + it.ph) * .4;
          it.o.position.x = it.x0 + Math.sin(T * 1.4 + it.ph) * .7;
          if (Math.random() < dt * 3) { const p = world.project(it.o.position); fx.sparkle(p.x, p.y, { n: 2, color: '#dff4ff', speed: 90, life: .5 }); }
        }
        // once behind you, each one dwindles away before it can fill the view (the view is close behind you here)
        const past = along - it.a;
        if (past > 1) { const k = clamp(1 - (past - 1) / 1.4, 0, 1); it.o.scale.setScalar(Math.max(.001, k)); it.o.visible = k > 0; }
        if (it.done || !(was < it.a && along >= it.a)) continue;
        it.done = true;
        const d = Math.hypot(pos.x - it.o.position.x, pos.y - it.o.position.y);
        if (it.type === 'ring') {
          if (d < it.r * .95) { stats.rings++; it.o.children[0].material.color.set(0x8dff9a); pop(it.o, '✦', '#b8ffc0'); sfx.sparkle(); sfx.plop(); }
          else { it.o.children[0].material.color.set(0xff6a5a); sfx.fizz(); }
        } else if (d < 1.15) {
          stats.hits++; shake(.8); flashVignette('hurt'); sfx.hurt(); onHit();
          knock = (pos.x < it.o.position.x ? -1 : 1) * 9;
          pop(it.o, 'Ice squall!', '#bfe3ff');
        }
      }
      if (along >= L) { off(); resolve(); }
    });
    ctx.cleanups.push(off);
  });
  if (!ctx.alive) { R.dispose(); return stats; }
  // down onto the far ledge, and off the broom. With endCam ({ back, up, look, ahead }: where the passages' own
  // view from behind you sits, maze-stage.js) the view settles exactly there, so the walk on carries straight on
  // from it; without, it comes down to your own eyes.
  const a = { x: pos.x, y: pos.y, z: pos.z }, va = { x: view.x, y: view.y, z: view.z, roll: view.roll, pitch: view.pitch };
  const down = V(land.x, .62, land.z + (endCam ? 0 : s * .7));
  const camTo = endCam ? { y: endCam.up - eye, z: land.z - s * endCam.back, pitch: Math.atan2(endCam.look - endCam.up, endCam.back + endCam.ahead) }
    : { y: .35, z: land.z - s * 2.1, pitch: -.1 };
  await tween(1.6, k => {
    const e = k * k * (3 - 2 * k);
    pos.set(lerp(a.x, down.x, e), lerp(a.y, down.y, e) + Math.sin(k * Math.PI) * .4, lerp(a.z, down.z, e));
    R.g.rotation.set(-.15 * Math.sin(k * Math.PI), yaw, 0, 'YXZ');
    view.x = lerp(va.x, land.x, e); view.z = lerp(va.z, camTo.z, e); view.y = lerp(va.y, camTo.y, e);
    view.roll = lerp(va.roll, 0, e); view.pitch = lerp(va.pitch, camTo.pitch, e); view.yaw = yaw;
  });
  // off you get: in a puff of frost you are back on your own two feet, the broom laid down beside you
  { const p = world.project(pos); fx.sparkle(p.x, p.y, { n: 40, color: '#e8f6ff', speed: 200 }); }
  sfx.chime(); R.dispose();
  if (endCam) { view.z = land.z; view.y = 0; view.pitch = 0; }
  else await tween(.6, k => { const e = k * k * (3 - 2 * k); view.z = lerp(camTo.z, land.z, e); view.y = lerp(.35, 0, e); view.pitch = lerp(-.1, 0, e); });
  for (const it of items) { scene.remove(it.o); it.o.traverse(m => { if (m.geometry) m.geometry.dispose(); }); }
  return stats;
}

// ---------- riding it yourself ----------
// The first-person view: your gloved hands on the shaft (a picture rendered in Blender, one per house), with the
// runes carved between them glowing as brightly as the broom is charged. Leans and bobs with the broom.
export function broomView(ctx, st, house = 'emberhart') {
  const hands = el('img', { class: 'fly-hands', src: `media/fly-hands-${house}.webp`, alt: '' });
  const runes = el('img', { class: 'fly-runes', src: 'media/fly-runes.webp', alt: '' });
  for (const i of [hands, runes]) i.onerror = () => { i.hidden = true; };
  // the sleeves carry on below the picture (its last row, drawn tall), so lifting the hands never shows their cut ends
  // (softened, and fading into shadow, so they read as arms reaching up out of the dark rather than stripes)
  const sleeves = el('canvas', { class: 'fly-sleeves', width: 480, height: 64 });
  const extend = () => { try {
    const g = sleeves.getContext('2d');
    g.filter = 'blur(6px) brightness(.7)';
    g.drawImage(hands, 0, hands.naturalHeight - 1, hands.naturalWidth, 1, 0, -16, 480, 96);
    g.filter = 'none'; g.globalCompositeOperation = 'destination-in';
    const fade = g.createLinearGradient(0, 0, 0, 64); fade.addColorStop(0, '#000'); fade.addColorStop(.25, 'rgba(0,0,0,.9)'); fade.addColorStop(1, 'rgba(0,0,0,0)');
    g.fillStyle = fade; g.fillRect(0, 0, 480, 64);
  } catch (e) {} };
  if (hands.complete && hands.naturalWidth) extend(); else hands.addEventListener('load', extend);
  const pov = el('div', { class: 'fly-pov' }, sleeves, hands, runes);   // the runes' glow lies over the shaft
  ctx.ui.prepend(pov);
  // The shaft points wherever the wand does, so its end sits right on the wand's sparkle, the way the nose of a
  // mouse-flown craft sits on the aiming mark: swing the hands a little about a point on the shaft's line below the
  // frame, draw them a little nearer or further, and carry them the rest of the way, as a hand follows a wand.
  const TIP = [1083, 440], PIVOT = [913, 1200], PIC = [1920, 1080];   // in the picture: the shaft's end, and the pivot
  let t = 0, cx = null, cy = null;
  const off = ctx.onUpdate(dt => {
    t += dt;
    const k = st.fp * st.fp * (3 - 2 * st.fp), T = st.tumble;
    const shake = st.shake * 8 * (Math.random() - .5);
    pov.style.opacity = k * (1 - T);
    const par = pov.offsetParent || document.body, PW = par.clientWidth, PH = par.clientHeight;
    const bw = pov.offsetWidth, bh = pov.offsetHeight, c = Math.max(bw / PIC[0], bh / PIC[1]);
    const ox = (bw - PIC[0] * c) / 2, oy = bh - PIC[1] * c;          // object-fit: cover, pinned to the bottom
    const tx = ox + TIP[0] * c, ty = oy + TIP[1] * c, px = ox + PIVOT[0] * c, py = oy + PIVOT[1] * c;
    if (wand.visible) { cx = wand.x * PW - pov.offsetLeft; cy = wand.y * PH - pov.offsetTop; }
    else if (cx == null) { cx = tx; cy = ty; }
    const ux = tx - px, uy = ty - py, vx = cx - px, vy = cy - py;
    sleeves.style.cssText = `left:${ox}px;top:${oy + PIC[1] * c - 1}px;width:${PIC[0] * c}px;height:${bh * .5}px`;
    const ang = clamp(Math.atan2(vy, vx) - Math.atan2(uy, ux), -.6, .6);
    const reach = Math.hypot(vx, vy) / Math.hypot(ux, uy);           // > 1: pointing further up than the shaft rests
    const s = reach >= 1 ? 1 - Math.min(.32, (reach - 1) * .7) : clamp(reach, .85, 1);   // reaching out, the hands go further off
    const ca = Math.cos(ang), sa = Math.sin(ang);
    const ex = px + (ux * ca - uy * sa) * s, ey = py + (ux * sa + uy * ca) * s;   // where the end lands before any shift
    const dx = (cx - ex) * k + shake, dy = (cy - ey) * k + (1 - k) * 60 + T * 300;
    pov.style.transformOrigin = `${px}px ${py}px`;
    pov.style.transform = `translate(${dx}px, ${dy}px) rotate(${ang * k + T * 1.2}rad) scale(${1 + (s - 1) * k})`;
    const p = st.power == null ? 1 : st.power;
    runes.style.opacity = st.charging ? .55 + .45 * Math.abs(Math.sin(t * 9)) : (p < .25 ? p * 3 * (.5 + .5 * Math.sin(t * 14)) : .25 + p * .75);
  });
  ctx.cleanups.push(() => { off(); pov.remove(); });
  return pov;
}

// The broom's charge. It runs down as you fly; hold the space bar (or, playing with the camera, hold up your free
// hand, open: tracker.js wand.free) to pour yourself back into it, but while you
// do, the broom is slow to turn. A squall knocks charge out of it. Let it run out and you fall off: the course
// carries on without you (every ring you miss is missed) until you are back on, a few seconds later.
// With { boost: true } (Galehoop) a quick tap of the space bar, or a fist with the free hand, spends a little charge
// on a burst of speed instead:
// st.boostK runs up to BOOST for a moment, and fly() runs the course that much faster.
// Returns { start(), stop(), falls, boosts, onFall(fn), onCharge(fn), onBoost(fn) }.
const FALL = 3.6;   // seconds from falling off to being back on
export const BOOST = 1.75, TAP = .18;
export function broomPower(ctx, st, { drain = 1 / 16, refill = .55, boost = false, boostCost = .16, boostTime = 1.1 } = {}) {
  let on = false, held = false, heldT = 0, fallT = 0, lowT = 0, fullDing = false, fistUsed = true;
  const api = { falls: 0, charges: 0, boosts: 0, onFall: () => {}, onCharge: () => {}, onBoost: () => {},
    start() { on = true; wand.watchFree = true; fistUsed = true; }, stop() { on = false; held = false; st.charging = false; st.boost = 0; wand.watchFree = false; if (fallT > 0) backOn(); } };
  st.boost = 0; st.boostK = 1;
  st.power = 1; st.charging = false; st.knock = n => { st.power = Math.max(.02, st.power - n); };
  const fill = el('i'), label = el('span', { text: 'Broom charge' }), hint = el('em', { text: wand.mode === 'camera'
    ? (boost ? 'Free hand open to charge · make a fist to boost' : 'Hold up your free hand, open, to charge')
    : (boost ? 'Hold SPACE to charge · tap it to boost' : 'Hold SPACE to charge') });
  const gauge = el('div', { class: 'fly-charge', hidden: true }, label, el('div', { class: 'fc-bar' }, fill), hint);
  ctx.ui.append(gauge);
  // only while the charge is running, so the space bar still does its usual job in the dialogue
  const down = e => { if (e.code !== 'Space' || !on) return; e.preventDefault(); if (!e.repeat) { held = true; heldT = 0; } };
  const doBoost = () => {
    if (st.power > boostCost + .04) { st.power -= boostCost; st.boost = boostTime; api.boosts++; sfx.whoosh(1.7, 0); api.onBoost(); }
    else { sfx.fizz(); banner('Not enough charge to boost', 1100); }
  };
  const up = e => {
    if (e.code !== 'Space') return;
    if (on) e.preventDefault();
    if (on && held && boost && heldT < TAP && st.flying && fallT <= 0) doBoost();   // a tap: boost
    held = false;
  };
  // the free hand: held open (a moment, so a hand passing through "open" does not count) charges; each fist boosts once
  const freeHand = () => {
    const f = wand.mode === 'camera' && wand.free, now = performance.now();
    if (!f || now - f.at > 300) return { open: false, fist: false };
    return { open: f.pose === 'open' && now - f.since > 150, fist: f.pose === 'fist' && now - f.since > 90 };
  };
  // back on: also at once if the flight ends while you are still down, so you are not left lying in the snow
  function backOn() {
    fallT = 0; st.tumble = 0; st.power = Math.max(st.power, .6); st.offCourse = false;
    const L = lane(st); st.rider.position.set(L.cx, L.cy, st.PLANE); st.rider.rotation.set(0, 0, 0);
    st.flying = true;
  }
  const blur = () => { held = false; };
  addEventListener('keydown', down); addEventListener('keyup', up); addEventListener('blur', blur);
  const off = ctx.onUpdate(dt => {
    gauge.hidden = !on;
    if (!on) return;
    if (fallT > 0) {                                     // falling, then climbing back on
      fallT -= dt;
      const e = FALL - fallT;
      st.tumble = e < 1.1 ? e / 1.1 : fallT > .6 ? 1 : fallT / .6;
      st.offCourse = e > .3;                             // off the broom: everything on the course misses you
      if (fallT <= 0) { backOn(); banner('Back on your broom!', 1600); sfx.chime(); }
      fill.style.width = st.power * 100 + '%';
      return;
    }
    const was = st.charging, g = freeHand();
    if (held) heldT += dt;
    if (boost && g.fist && !fistUsed && st.flying) doBoost();
    fistUsed = g.fist;
    st.charging = st.flying && ((held && (!boost || heldT >= TAP)) || g.open);   // with boosting on, only a real hold of the bar charges
    st.boost = Math.max(0, st.boost - dt);
    st.boostK += ((st.boost > 0 ? BOOST : 1) - st.boostK) * (1 - Math.exp(-dt / (st.boost > 0 ? .12 : .35)));
    document.body.classList.toggle('is-boosting', st.boost > 0);
    if (st.charging) {
      st.power = Math.min(1, st.power + refill * dt);
      if (!was) { api.charges++; sfx.cast(); }
      if (st.power >= 1 && !fullDing) { fullDing = true; sfx.chime(); api.onCharge(); }
    } else {
      st.power = Math.max(0, st.power - drain * dt * (st.speed > 0 ? 1 : .6));
      if (st.power < .98) fullDing = false;
    }
    if (st.power < .25 && !st.charging) {
      lowT += dt; if (lowT > .6) { lowT = 0; sfx.warn(); }
      st.wobble = Math.sin(performance.now() / 90) * .05 * (1 - st.power * 4);   // a broom running dry shudders
    } else st.wobble = 0;
    if (st.power <= 0) {
      api.falls++; fallT = FALL; st.flying = false; st.charging = false; held = false; st.boost = 0;
      if (st.dropAll) { const n = st.dropAll(); if (n) floatText(`${n} spark${n > 1 ? 's' : ''} dropped`, fx.W / 2, fx.H * .46, '#ff9a8a', 26); }
      st.shake = 1; flashVignette('hurt'); sfx.hurt(); sfx.whoosh(1.3, 0); api.onFall();
    }
    fill.style.width = st.power * 100 + '%';
    gauge.classList.toggle('low', st.power < .25);
    gauge.classList.toggle('charging', st.charging);
  });
  ctx.cleanups.push(() => { off(); removeEventListener('keydown', down); removeEventListener('keyup', up); removeEventListener('blur', blur); gauge.remove(); st.power = null; st.charging = false; st.knock = null; st.tumble = 0; st.offCourse = false; st.boost = 0; st.boostK = 1; document.body.classList.remove('is-boosting'); });
  return api;
}
