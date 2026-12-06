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
import { clamp, lerp, el } from './core.js';
import { fx } from './fx.js';
import { world } from './world.js';
import { wand } from './tracker.js';
import { sfx } from './sfx.js';
import { floatText, flashVignette, banner } from './ui.js';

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
    const LEAD = rival ? 2.5 + rival.skill * .7 : 0;     // where they settle: a little ahead, in view (further as the houses get better)
    const R = rival ? { x: 0, y: 4.2, vx: 0, d: LEAD, boostT: 0, carried: 0, took: 0, lost: 0, stolen: 0, cd: 0, o: st.make.flyer(rival.color), seen: new Set() } : null;
    const rivalZ = () => st.PLANE - R.d;
    const hex = rival ? '#' + [16, 8, 0].map(b => Math.round(((rival.color >> b) & 255) * .55 + 255 * .45).toString(16).padStart(2, '0')).join('') : '';   // their colour, lightened to read on snow

    const off = ctx.onUpdate(dt => {
      if (done) return;
      const K = st.boostK || 1;                           // a boost runs the whole course faster
      T += dt * K; st.speed = speed * K;
      const L = lane(st), me = st.offCourse ? OFF : st.rider.position;
      if (R) rivalFly(dt, K, L, me);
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
        if (R) { stats.rival = { carried: R.carried, took: R.took, lost: R.lost, stolen: R.stolen }; st.free(R.o); }
        st.dropAll = null; st.speed = speed;
        resolve(stats);
      }
    });
    ctx.cleanups.push(() => { done = true; st.dropAll = null; if (R) st.free(R.o); });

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
      R.o.position.set(R.x, R.y - .35 + Math.sin(T * 2.3) * .05, z);
      R.o.rotation.set(-.08 + (R.boostT ? -.12 : 0), 0, clamp(-R.vx * .12, -.5, .5));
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
    start() { on = true; wand.watchFree = true; fistUsed = true; }, stop() { on = false; held = false; st.charging = false; st.boost = 0; wand.watchFree = false; } };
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
      if (fallT <= 0) {
        fallT = 0; st.tumble = 0; st.power = .6; st.offCourse = false;
        const L = lane(st); st.rider.position.set(L.cx, L.cy, st.PLANE); st.rider.rotation.set(0, 0, 0);
        st.flying = true; banner('Back on your broom!', 1600); sfx.chime();
      }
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
