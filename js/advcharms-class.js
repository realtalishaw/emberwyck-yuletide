// Advanced Charms: Professor Quillby teaches three charms for the night of the Ball, in the same classroom.
//   Glassveil     go unseen, and fetch his tin of mince pies from under the watch-owl's nose
//   Hithercall    call down whatever he asks for from the high shelf (the wrong thing costs a mark)
//   Lanternsight  find the three things hidden in the room
// then all three together against the sand. What the charms do is in advanced-charms.js (the finale uses it
// too); the room's moving parts (the owl, the shelf, the hidden things) are in plate.js.
import { el, save, clamp, gradeOf } from './core.js';
import { fx } from './fx.js';
import { world } from './world.js';
import { wand } from './tracker.js';
import { sfx } from './sfx.js';
import { SPELLS, ADVANCED, medallion } from './gestures.js';
import { hudTitle, setBackdrop, banner, makeCaster, castHelp } from './ui.js';
import { combo, lesson, remark, until } from './scenes-class.js';
import { givePoints, classAward } from './school.js';
import { glassveil, veiled, hithercall, sendBack, lanternsight, handPoint } from './advanced-charms.js';
import { line, LINES } from './quillby.js';

const Q = 'Professor Quillby';
const shuffle = a => { a = a.slice(); for (let i = a.length - 1; i > 0; i--) { const j = Math.floor(Math.random() * (i + 1)); [a[i], a[j]] = [a[j], a[i]]; } return a; };
const ITEM = { teapot: 'the teapot', snowglobe: 'the snow globe', bell: 'the bell', sweetjar: 'the jar of sweets', drum: 'the drum', globe: 'the globe' };
const HIDDEN = { runes: 'Runes in the desk', key: 'A key', door: 'A hidden door' };

// a point of the still (0..1) on the screen
const onScreen = (room, [x, y]) => [room.ox + x * 1920 * room.k, room.oy + y * 1080 * room.k];
// say a line without stopping for a click: shown as a banner while the recording plays
const aside = (ctx, key, ms = 3200) => { banner(LINES[key], ms); return remark(ctx, key, ms + 800); };

// What you are asked to do, top centre, with the charm's medallion and how to cast.
function taskPanel(ctx, id, text) {
  const t = el('p', { class: 'combo-title', text }), help = el('p', { class: 'combo-help', text: castHelp() });
  const wrap = el('div', { class: 'combo-wrap task-wrap' }, t,
    el('div', { class: 'combo' }, el('div', { class: 'combo-item now', html: medallion(id, 82) + `<span>${SPELLS[id].name}</span>` })), help);
  ctx.ui.append(wrap);
  return { set(s) { t.textContent = s; }, help(s) { help.textContent = s ?? castHelp(); }, remove() { wrap.remove(); } };
}

// Wait for one charm to be cast (anything else fizzles). Resolves when it is.
function castOnce(ctx, id, stats) {
  return new Promise(res => {
    const c = makeCaster(ctx, {
      allowed: () => save.data.spells,
      onCast(got) {
        if (got === id) { c.stop(); res(); return; }
        if (stats) stats.slips++;
        banner(`That was ${SPELLS[got].name}. Cast ${SPELLS[id].name}.`, 1900);
      },
    });
  });
}

// Point the wand at one of `targets` ({ id, x, y, r } in px) and hold it there. Resolves with the id, or null if
// stop() comes true first. Draws a ring that fills as you hold.
function pointAt(ctx, targets, { hold = .45, stop = () => false, color = '#ffe2a0', glow = null } = {}) {
  return new Promise(res => {
    let on = null, h = 0, age = 0;
    const offD = ctx.onDraw(g => {
      for (const t of targets) {
        const hot = t === on;
        if (glow) glow(g, t, hot, age);
        if (!hot && !t.ring) continue;
        g.save(); g.strokeStyle = color; g.globalAlpha = hot ? .95 : .4; g.lineWidth = hot ? 4 : 2;
        g.beginPath(); g.arc(t.x, t.y, t.r * (1 + Math.sin(age * 5) * .04), -Math.PI / 2, -Math.PI / 2 + Math.PI * 2 * (hot ? clamp(h / hold, 0, 1) : 1)); g.stroke(); g.restore();
      }
    });
    const offU = ctx.onUpdate(dt => {
      age += dt;
      if (stop()) { offD(); offU(); res(null); return; }
      const x = wand.x * fx.W, y = wand.y * fx.H;
      const over = wand.visible ? targets.find(t => Math.hypot(x - t.x, y - t.y) < t.r) : null;
      if (over !== on) { on = over; h = 0; }
      if (on) { h += dt; if (h >= hold) { offD(); offU(); res(on.id); } }
    });
  });
}

// ====================================================================
// Glassveil: past the watch-owl to the tin of mince pies
// ====================================================================
async function veilTask(ctx, room, stats) {
  const owl = room.owl;
  owl.set('watch');
  let scan = 0, heard = 0;
  const offScan = ctx.onUpdate(dt => { scan += dt; if (heard > 0) heard -= dt; else owl.look(Math.sin(scan * .75) * 50); });
  await ctx.say(Q, [line('veil-task-1'), line('veil-task-2')]);
  const tin = room.where('tin');
  const route = () => [...(room.N?.sneak || []).map(p => onScreen(room, p)), [tin.x, tin.y]];
  const panel = taskPanel(ctx, 'glassveil', 'Cast Glassveil, then slip past the owl to the tin');
  for (;;) {
    panel.help();
    await castOnce(ctx, 'glassveil', stats);
    const v = glassveil(ctx, { seconds: 12 });
    panel.help('Unseen! Hold your wand on each glowing step, then on the tin');
    let caught = false;
    const steps = route();
    for (let i = 0; i < steps.length && !caught; i++) {
      const [x, y] = steps[i], last = i === steps.length - 1;
      const got = await pointAt(ctx, [{ id: i, x, y, r: last ? Math.max(tin.w, tin.h) * .9 + 18 : fx.H * .045, ring: true }],
        { hold: last ? .6 : .4, stop: () => !veiled(), color: '#dff3ff' });
      if (got === null) { caught = true; break; }
      // a soft step, a shimmer where nobody is, and the owl turns towards it
      sfx.stir(); fx.sparkle(x, y, { n: 18, color: '#dff3ff', speed: 70, life: .9, grav: -30 });
      owl.lookAt(x, y); heard = 1.8;
      if (!last) banner(i ? 'The owl’s head swivels. It sees nothing.' : 'A creak. The owl turns… and sees nothing.', 1600);
    }
    if (!caught && veiled()) {
      room.take('tin');
      const s = room.sprite('tin');
      await hithercall(ctx, { sprite: s, from: [tin.x, tin.y], size: [tin.w, tin.h], to: handPoint(), color: '#dff3ff' });
      v.end(); await v.done;
      break;
    }
    // the veil wore off on the way: the owl sees you
    v.end();
    owl.set('alarm'); owl.look(0); heard = 2.5; sfx.misfire(1.2); sfx.warn();
    banner('Spotted!', 1600);
    await ctx.wait(.8);
    await ctx.say(Q, [line('spotted')]);
    stats.slips++;
    owl.set('watch');
  }
  panel.remove();
  offScan(); owl.look(0);
  await ctx.say(Q, [line('veil-done')]);
  owl.set('idle');
  room.putBack('tin');
}

// ====================================================================
// Hithercall: fetch down what Quillby asks for
// ====================================================================
async function callTask(ctx, room, stats) {
  await ctx.say(Q, [line('call-task')]);
  const wants = shuffle(['teapot', 'snowglobe', 'sweetjar', 'drum', 'globe']).slice(0, 3);
  const panel = taskPanel(ctx, 'hithercall', '');
  for (const want of wants) {
    aside(ctx, 'want-' + want);
    panel.set(`Call down ${ITEM[want]}`);
    for (;;) {
      panel.help();
      await castOnce(ctx, 'hithercall', stats);
      panel.help('Now point at it, and hold');
      let left = 7;
      const offT = ctx.onUpdate(dt => { left -= dt; });
      const targets = Object.keys(ITEM).filter(n => !room.isGone(n)).map(n => { const w = room.where(n); return { id: n, x: w.x, y: w.y, r: Math.max(w.w, w.h) * .62 + 6, w }; });
      const glow = (g, t, hot, age) => {
        if (!hot) return;
        g.save(); g.shadowColor = '#ffcf8a'; g.shadowBlur = 24; g.strokeStyle = 'rgba(255,220,150,.9)'; g.lineWidth = 2;
        g.beginPath(); g.ellipse(t.x, t.y, t.w.w * .62, t.w.h * .6, 0, 0, 6.283); g.stroke(); g.restore();
      };
      const got = await pointAt(ctx, targets, { hold: .45, stop: () => left <= 0, glow });
      offT();
      if (!got) { banner('The charm faded before you chose. Cast it again.', 2000); sfx.fizz(); continue; }
      const w = room.where(got), s = room.sprite(got), to = handPoint();
      room.take(got);
      await hithercall(ctx, { sprite: s, from: [w.x, w.y], size: [w.w, w.h], to });
      if (got === want) { banner(`✦ ${ITEM[got][0].toUpperCase() + ITEM[got].slice(1)}. Thank you!`, 1500); await ctx.wait(.6); break; }
      stats.slips++;
      aside(ctx, 'call-wrong', 2000);
      await ctx.wait(.5);
      await sendBack(ctx, { sprite: s, from: [w.x, w.y], size: [w.w, w.h], to });
      room.putBack(got);
    }
  }
  panel.remove();
  await ctx.say(Q, [line('call-done')]);
  for (const n of Object.keys(ITEM)) if (room.isGone(n)) { const w = room.where(n); fx.sparkle(w.x, w.y, { n: 14, color: '#ffcf8a', speed: 90 }); room.putBack(n); }
  sfx.sparkle();
}

// ====================================================================
// Lanternsight: three hidden things
// ====================================================================
async function seekTask(ctx, room, stats) {
  await ctx.say(Q, [line('seek-task')]);
  const found = new Set(), marks = [];
  const panel = taskPanel(ctx, 'lanternsight', 'Find the three hidden things  ·  0 of 3');
  while (found.size < 3) {
    panel.help();
    await castOnce(ctx, 'lanternsight', stats);
    panel.help('Point at anything the light shows, and hold');
    const L = lanternsight(ctx, { layers: [room.secretLayer], sweep: 1.4, hold: 5.5 });
    while (L.on && found.size < 3) {
      const targets = Object.keys(HIDDEN).filter(n => !found.has(n)).map(n => { const w = room.where(n); return { id: n, x: w.x, y: w.y, r: Math.max(w.w, w.h) * .55 + fx.H * .03, w }; });
      const got = await pointAt(ctx, targets.map(t => ({ ...t, r0: t.r, get r() { return L.shown(this.x) > .5 ? this.r0 : 0; } })), { hold: .5, stop: () => !L.on });
      if (!got) break;
      found.add(got);
      const w = room.where(got), d = Math.max(w.w, w.h) * 1.15 + 30;
      const m = el('div', { class: 'found-mark', style: `left:${w.x}px;top:${w.y}px;width:${d}px;height:${d}px` }, el('span', { text: HIDDEN[got] }));
      document.body.append(m); marks.push(m); ctx.cleanups.push(() => m.remove());
      sfx.success(); fx.sparkle(w.x, w.y, { n: 30, color: '#ffe7a8', speed: 200 });
      aside(ctx, 'found-' + got, 2600);
      panel.set(`Find the three hidden things  ·  ${found.size} of 3`);
    }
    await L.done;
    if (found.size < 3) banner('The light has faded. Cast Lanternsight again.', 2000);
  }
  panel.remove();
  await ctx.wait(.6);
  await ctx.say(Q, [line('seek-done')]);
  marks.forEach(m => m.remove());
}

// ====================================================================
// the class
// ====================================================================
export async function advCharms(ctx) {
  setBackdrop(''); hudTitle('Advanced Charms · Professor Quillby');
  const st = world.set('classroom'), room = st.room, stats = { slips: 0 };
  await Promise.race([st.ready, ctx.wait(4)]);
  // the shelf runs along the top of the room, so this class's panels sit just under it
  const place = () => requestAnimationFrame(() => document.body.style.setProperty('--below-shelf', Math.round(room.oy + .128 * 1080 * room.k) + 'px'));
  place(); addEventListener('resize', place); document.body.classList.add('adv-charms');
  ctx.cleanups.push(() => { removeEventListener('resize', place); document.body.classList.remove('adv-charms'); });

  // what his own castings do (shown once each), and the little echo of each of the student's practice castings
  const shimmerTin = async () => {
    const t = room.where('tin'); if (!t) return;
    sfx.shield(); fx.sparkle(t.x, t.y, { n: 24, color: '#dff3ff', speed: 90, life: 1.1 });
    room.take('tin');
    await ctx.wait(2.6);
    for (let i = 0; i < 4; i++) { room.putBack('tin'); await ctx.wait(.07); room.take('tin'); await ctx.wait(.07); }
    room.putBack('tin'); fx.sparkle(t.x, t.y, { n: 16, color: '#dff3ff', speed: 70 });
  };
  const callBell = async () => {
    const w = room.where('bell'), s = room.sprite('bell'); if (!w) return;
    const his = [-fx.W * .05, fx.H * .95];                       // Professor Quillby, just out of sight on your left
    room.take('bell');
    await hithercall(ctx, { sprite: s, from: [w.x, w.y], size: [w.w, w.h], to: his });
    sfx.bell(); await ctx.wait(.9);
    await sendBack(ctx, { sprite: s, from: [w.x, w.y], size: [w.w, w.h], to: his });
    room.putBack('bell');
  };
  const effects = {
    glassveil: () => glassveil(ctx, { seconds: 1.6 }),
    hithercall: () => { const p = handPoint(); fx.sparkle(p[0], p[1] - 40, { n: 26, color: '#ffcf8a', speed: 160 }); sfx.chime(); },
    lanternsight: () => lanternsight(ctx, { sweep: 1, hold: .4, fade: .6 }),
  };

  await ctx.say(Q, [line('adv-welcome'), line('adv-names')]);
  await lesson(ctx, st, 'glassveil', [line('glassveil')], effects, stats, { act: () => { shimmerTin(); } });
  await veilTask(ctx, room, stats);
  await lesson(ctx, st, 'hithercall', [line('hithercall')], effects, stats, { act: () => { callBell(); } });
  await callTask(ctx, room, stats);
  await lesson(ctx, st, 'lanternsight', [line('lanternsight')], effects, stats, { act: () => { lanternsight(ctx, { sweep: 1.2, hold: .6 }); } });
  await seekTask(ctx, room, stats);

  // the closing round: all three, named only, against the sand
  await ctx.say(Q, [line('adv-final')]);
  let busy = false;
  const roundFx = {
    glassveil: () => glassveil(ctx, { seconds: 4 }),
    hithercall: async () => {
      const n = shuffle(Object.keys(ITEM)).find(k => !room.isGone(k)); if (!n || busy) return;
      busy = true;
      const w = room.where(n), s = room.sprite(n), to = handPoint();
      room.take(n);
      await hithercall(ctx, { sprite: s, from: [w.x, w.y], size: [w.w, w.h], to, dur: .7 });
      await sendBack(ctx, { sprite: s, from: [w.x, w.y], size: [w.w, w.h], to, dur: .6 });
      room.putBack(n); busy = false;
    },
    lanternsight: () => lanternsight(ctx, { layers: [room.secretLayer], sweep: 1, hold: 1.2, fade: .8 }),
    busy: () => busy,
  };
  for (let r = 0; r < 3; r++) {
    const seq = shuffle(ADVANCED);
    for (;;) {
      const ok = await combo(ctx, seq, { hints: false, time: 36, effects: roundFx, stats, title: `Round ${r + 1} of 3` });
      if (ok) break;
      stats.slips += 2;
      givePoints(-5, 'the sand ran out');
      await ctx.say(Q, [line('sand')]);
    }
    if (r < 2) banner('Round passed', 1500);
  }

  const pct = clamp(100 - stats.slips * 3, 40, 100);
  save.data.grades.advCharms = Math.max(save.data.grades.advCharms || 0, pct); save.store();
  sfx.fanfare();
  if (!classAward('advCharms', pct, { max: 60, label: 'Advanced Charms' })) banner(`Advanced Charms: ${gradeOf(pct)}`, 3000);
  await ctx.say(Q, [line('adv-passed')]);
  ctx.go('hub');
}
