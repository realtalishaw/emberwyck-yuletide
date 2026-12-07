// The three classes and the final examination.
import { ING } from './ingredients.js';
import { el, save, clamp, gradeOf } from './core.js';
import { fx } from './fx.js';
import { world, tween } from './world.js';
import { wand } from './tracker.js';
import { sfx, voice } from './sfx.js';
import { SPELLS, CHARMS, medallion, fitPath, densify } from './gestures.js';
import { hudTitle, setBackdrop, banner, choice, trace, makeCaster, floatText, castHelp, byMouse, voiceOver } from './ui.js';
import { line, LINES } from './quillby.js';
import { line as say } from './nettlewort.js';
import { line as iw } from './ironwood.js';
import { runDuel, bow, flashShield, POTIONS } from './duel.js';
import { givePoints, classAward } from './school.js';
import { belt, beltList, bottle, inv, learned, openSatchel, satchelOpen } from './satchel.js';

const V = world.V;

// ---------- shared: learning a spell ----------
function spellCard(ctx, id) {
  const sp = SPELLS[id];
  const pips = el('div', { class: 'pips' }, el('i'), el('i'), el('i'));
  const note = el('p', { class: 'card-note' });
  const card = el('aside', { class: 'spell-card panel parchment' },
    el('div', { class: 'medal-wrap', html: medallion(id, 124) }),
    el('h3', { text: sp.name }),
    el('p', { class: 'say', text: sp.words ? `say “${sp.words}” · ${sp.say}` : `say “${sp.say}”` }),
    el('p', { class: 'does', text: sp.does }),
    el('p', { class: 'hint', text: sp.hint }),
    pips, note);
  ctx.ui.append(card);
  return {
    rep(n) { [...pips.children].forEach((p, i) => p.classList.toggle('on', i < n)); },
    note(t) { note.textContent = t; },
    remove() { card.remove(); },
  };
}

// Trace the shape three times: bright chalk, fading chalk, then from memory.
// each(i): what happens after the i-th tracing, in place of effect (it may take its time: it is awaited).
export async function teach(ctx, id, effect, stats, { each } = {}) {
  const sp = SPELLS[id], card = spellCard(ctx, id);
  const guides = [1, .5, .08];
  const notes = [byMouse() ? 'Click the glowing dot, then follow the chalk line.' : 'Touch the glowing dot, then follow the chalk line.', 'Again — the chalk is fading.', 'Once more, from memory.'];
  for (let i = 0; i < 3; i++) {
    card.note(notes[i]);
    const r = await trace(ctx, id, { guide: guides[i], demo: i === 0 });
    if (stats) stats.slips += r.resets;
    card.rep(i + 1);
    if (voice.enabled) banner(r.spoke ? `✦ “${sp.name}!” — spoken with intent.` : `Say it aloud next time: “${sp.say}”`, 1700);
    if (each) await each(i); else if (effect) effect();
    await ctx.wait(1.15);
  }
  card.remove();
  const fresh = !save.data.spells.includes(id);
  if (fresh) { save.data.spells.push(id); save.store(); }
  sfx.success();
  if (fresh) await learned(ctx, { spell: id });          // the turning card, into your spellbook (js/satchel.js)
  else { banner(`${sp.name} learned`, 1700); await ctx.wait(1.3); }
}

// Cast a sequence from memory. Returns true, or false if the sand ran out.
// `recall: false` (advanced classes) means a forgotten shape is never shown again, however many tries it takes.
// A charm does what it does even when it is the wrong one. While effects.busy() is true (a fire to put out,
// a feather being steered) the wand casts nothing and the sand stops.
export async function combo(ctx, seq, { hints = true, recall = true, time = 0, effects = {}, stats, title = 'Cast these in order' }) {
  const items = seq.map(id => el('div', { class: 'combo-item', html: (hints ? medallion(id, 82) : '<div class="medal-blank">?</div>') + `<span>${SPELLS[id].name}</span>` }));
  const sand = el('i');
  const help = el('p', { class: 'combo-help', text: castHelp() });
  const wrap = el('div', { class: 'combo-wrap' },
    el('p', { class: 'combo-title', text: title }), el('div', { class: 'combo' }, items),
    time ? el('div', { class: 'combo-timer' }, sand) : null,
    help);
  ctx.ui.append(wrap);
  let i = 0, left = time, miss = 0, result = null;
  items[0].classList.add('now');
  const reveal = () => { const m = recall && items[i].querySelector('.medal-blank'); if (m) m.outerHTML = medallion(seq[i], 82); };
  const caster = makeCaster(ctx, {
    allowed: () => save.data.spells,
    onCast(id) {
      if (result !== null) return;
      if (effects[id]) effects[id]();
      if (id === seq[i]) {
        items[i].classList.remove('now'); items[i].classList.add('done');
        sfx.chime(); i++; miss = 0;
        if (i >= seq.length) result = true; else items[i].classList.add('now');
      } else { if (stats) stats.slips++; miss++; banner(`That was ${SPELLS[id].name} — I asked for ${SPELLS[seq[i]].name}.`, 1900); if (miss >= 2) reveal(); }
    },
    onFizzle() { if (stats) stats.slips++; miss++; if (miss >= 2) reveal(); },
  });
  await new Promise(res => {
    const off = ctx.onUpdate(dt => {
      if (help.textContent !== castHelp()) help.textContent = castHelp();
      const busy = !!effects.busy?.();
      caster.active = !busy && result === null;
      wrap.classList.toggle('paused', busy);
      if (time && result === null && !busy) { left -= dt; sand.style.width = clamp(left / time, 0, 1) * 100 + '%'; if (left <= 0) result = false; }
      if (result !== null && !busy) { off(); res(); }
    });
  });
  caster.stop();
  await ctx.wait(.8);
  wrap.remove();
  return result;
}

// ---------- the Charms classroom: what each charm does there ----------
const Q = 'Professor Quillby';
// resolves once test() is true, or after `most` seconds
export const until = (ctx, test, most = 10) => new Promise(res => { let t = 0; const off = ctx.onUpdate(dt => { t += dt; if (test() || t > most) { off(); res(); } }); });
// one of Quillby's recordings, outside the dialogue box; resolves when it ends (or cannot play)
export function remark(ctx, key, ms = 4000) {
  return new Promise(res => {
    const stop = voiceOver(['quillby/' + key]);
    ctx.cleanups.push(stop);
    let done = false;
    const end = () => { if (!done) { done = true; res(); } };
    const a = new Audio('media/quillby/' + key + '.mp3');
    a.preload = 'metadata';
    a.onloadedmetadata = () => setTimeout(end, a.duration * 1000 + 150);
    a.onerror = end;
    setTimeout(end, ms);
  });
}

// What each charm does to the things on the classroom desk. Fire is the one to watch: every Hearthflare in
// a row feeds the brazier, and the fifth sets Quillby's marking alight (ctx and stats are needed for that).
export function charmEffects(st, ctx = null, stats = null) {
  const room = st.room, at = (n, dy) => room.at(n, dy);
  let streak = 0, saidFour = false, mishapOn = false;
  st.onFeather = (x, y, v) => fx.sparkle(x, y, { n: v > .6 ? 2 : 1, color: '#bfe3ff', speed: 30, life: .7, size: 2, grav: 20 });
  const run = id => { if (id === 'hearthflare') streak++; else { streak = 0; saidFour = false; } };

  // a jet of water from Quillby's wand (off to the lower left) onto the marking
  const jet = (to, dur = .5) => new Promise(res => {
    const from = [fx.W * .04, fx.H * .98];
    let t = 0;
    const off = ctx.onUpdate(dt => {
      t += dt;
      const u = Math.min(1, t / dur);
      for (let k = 0; k < 4; k++) {
        const s = Math.random() * u;
        fx.sparkle(from[0] + (to[0] - from[0]) * s, from[1] + (to[1] - from[1]) * s - Math.sin(s * Math.PI) * fx.H * .16, { n: 1, color: k % 2 ? '#bfeaff' : '#7fd0ff', speed: 30, life: .45, size: 2.6, grav: 120 });
      }
      if (t > dur + .05) { off(); fx.sparkle(to[0], to[1], { n: 34, color: '#bfeaff', speed: 260, grav: 380, life: .9 }); sfx.fizz(); res(); }
    });
    sfx.cast();
  });

  async function mishap() {
    mishapOn = true;
    const P = at('papers', -.03);
    st.act.blaze(true); sfx.flare(2.2); sfx.boom();
    for (let i = 0; i < 4; i++) setTimeout(() => fx.sparkle(P[0] + (Math.random() - .5) * 60, P[1], { n: 18, color: i % 2 ? '#ffb347' : '#ff7a2a', speed: 200, grav: -120, life: 1.2 }), i * 180);
    banner('The marking has caught fire!', 2400);
    await ctx.wait(1.1);
    let out = false;
    const putOut = () => {
      if (out) return; out = true;
      st.fire = 0; room.setFire(0); room.setBlaze(false);
      const B = room.N?.brazier || [.716, .677], Pp = room.N?.papers || [.835, .77];
      room.steam(Pp[0], Pp[1], 9); room.steam(B[0], B[1], 6); sfx.gutter(1.3);
    };
    await ctx.say(Q, [line('mishap-1'), line('mishap-2'), line('mishap-3'), line('mishap-4')], {
      onLine: async i => {
        if (i === 1) { for (let k = 0; k < 3 && !out; k++) { await jet(at('papers', -.03 - k * .015)); await ctx.wait(.35); } putOut(); }
        if (i >= 2) putOut();
      },
    });
    putOut();
    givePoints(-10, 'set the marking alight');
    if (stats) stats.slips += 3;
    streak = 0; saidFour = false; mishapOn = false;
  }

  return {
    busy: () => mishapOn || (st.flying && !byMouse()),
    candelume() { run('candelume'); st.act.candelume(); sfx.bell(); const p = at('orb'); fx.sparkle(p[0], p[1], { n: 40, color: '#fff1b8', speed: 320 }); },
    driftaloft(sec = 6) { run('driftaloft'); st.act.driftaloft(sec, true); const p = world.project(st.anchors.feather.position); fx.sparkle(p.x, p.y, { n: 24, color: '#bfe3ff' }); },
    ribbonundo() { run('ribbonundo'); st.act.ribbonundo(); const p = at('chest', -.08); fx.sparkle(p[0], p[1], { n: 30, color: '#ffd27a' }); sfx.plop(); },
    hearthflare() {
      run('hearthflare');
      if (streak >= 5 && ctx && !mishapOn) { mishap(); return; }
      st.act.hearthflare(); sfx.flare(.6 + st.fire * .3);
      const p = at('brazier', -.05); fx.sparkle(p[0], p[1], { n: 24 + st.fire * 8, color: '#ff9a4a', grav: -60, speed: 120 + st.fire * 40 });
      if (streak === 4 && !saidFour && ctx) { saidFour = true; banner(LINES.four, 2600); remark(ctx, 'four'); }
    },
    thawsplash() { run('thawsplash'); const lit = st.fire > 0; st.act.thawsplash(); const p = at('brazier', -.05); fx.sparkle(p[0], p[1], { n: 36, color: '#7fd0ff', grav: 160 }); if (lit) sfx.gutter(.8); else sfx.plop(); },
  };
}

// Quillby shows a charm: he chalks its shape on the board, says its word, and it happens.
// (What his own casting does is not the player's, so it never counts towards the fire.)
export async function demo(ctx, st, id, act = null) {
  const sp = SPELLS[id], room = st.room, b = room.N?.board;
  const box = b ? [room.ox + b[0][0] * 1920 * room.k, room.oy + b[0][1] * 1080 * room.k, room.ox + b[1][0] * 1920 * room.k, room.oy + b[1][1] * 1080 * room.k]
    : [fx.W * .3, fx.H * .18, fx.W * .7, fx.H * .58];
  const size = Math.min(box[2] - box[0], box[3] - box[1]) * .66;
  const pts = densify(fitPath(sp.path, (box[0] + box[2]) / 2, (box[1] + box[3]) / 2, size), 4);
  const DRAW = 1.4;
  let t = 0, fade = 0, dust = 0;
  const offD = ctx.onDraw(() => {
    const a = fade ? Math.max(0, 1 - fade / .9) : 1;
    const n = Math.max(2, Math.round(pts.length * Math.min(1, t / DRAW)));
    fx.path(pts.slice(0, n), { color: '#eeeadc', width: Math.max(4, size * .022), alpha: .82 * a });
    if (t > DRAW) fx.path(pts, { color: sp.color, width: Math.max(2, size * .01), glow: true, alpha: .75 * a * Math.min(1, (t - DRAW) * 3) });
  });
  const offU = ctx.onUpdate(dt => {
    t += dt; if (fade) fade += dt;
    if (t < DRAW && (dust += dt) > .05) { dust = 0; if (Math.random() < .35) sfx.stir(); const p = pts[Math.min(pts.length - 1, Math.round(pts.length * t / DRAW))]; fx.sparkle(p[0], p[1], { n: 2, color: '#f4f0e2', speed: 40, life: .5, size: 1.6, grav: 90 }); }
  });
  await ctx.wait(DRAW + .2);
  const end = pts[pts.length - 1];
  sfx.cast(); floatText(sp.name + '!', end[0], end[1] - 30, sp.color, 30);
  const said = remark(ctx, 'word-' + id, 3000);
  await ctx.wait(.35);
  const fxAt = (n, dy, o) => { const p = room.at(n, dy); fx.sparkle(p[0], p[1], o); };
  if (act) act();
  if (id === 'candelume') { st.act.candelume(); sfx.bell(); fxAt('orb', 0, { n: 40, color: '#fff1b8', speed: 320 }); }
  if (id === 'driftaloft') { st.act.driftaloft(3.5, false); const p = world.project(st.anchors.feather.position); fx.sparkle(p.x, p.y, { n: 24, color: '#bfe3ff' }); }
  if (id === 'ribbonundo') { st.act.ribbonundo(); sfx.plop(); fxAt('chest', -.08, { n: 30, color: '#ffd27a' }); }
  if (id === 'hearthflare') { if (st.fire < 1) st.act.hearthflare(); sfx.flare(.8); fxAt('brazier', -.05, { n: 30, color: '#ff9a4a', grav: -60 }); }
  if (id === 'thawsplash') {                               // he only damps it down: putting it out is the student's job
    const was = st.fire; st.fire = Math.max(was ? 1 : 0, was - 2); room.setFire(st.fire);
    fxAt('brazier', -.05, { n: 36, color: '#7fd0ff', grav: 160 }); if (was) { const B = room.N?.brazier || [.716, .677]; room.steam(B[0], B[1], 4); sfx.gutter(.6); }
  }
  await said;
  await ctx.wait(.5);
  fade = .001;
  await ctx.wait(.9);
  offD(); offU();
}

// One charm, start to finish: Quillby introduces it, shows it, and the student learns it.
let turnN = 0;
export async function lesson(ctx, st, id, intro, effects, stats, opts = {}) {
  await ctx.say(Q, intro);
  await demo(ctx, st, id, opts.act);
  const k = 'turn-' + (turnN++ % 3 + 1);
  banner(LINES[k], 1800); remark(ctx, k);
  await teach(ctx, id, effects[id], stats, opts);
}

// ====================================================================
// Charms
// ====================================================================
async function charms(ctx) {
  setBackdrop(''); hudTitle('Charms · Professor Quillby');
  const st = world.set('classroom');
  const stats = { slips: 0 };
  const effects = charmEffects(st, ctx, stats);
  turnN = 0;
  await Promise.race([st.ready, ctx.wait(4)]);

  await ctx.say(Q, [line('welcome'), line('twothings'), line(byMouse() ? 'show-mouse' : 'show-wand')]);
  await lesson(ctx, st, 'candelume', [line('candelume')], effects, stats);
  await lesson(ctx, st, 'driftaloft', [line('driftaloft')], effects, stats, {
    // twice it bobs up for a moment; the third time it is the student's to fly until the charm wears off
    each: async i => {
      if (i < 2) { effects.driftaloft(3); return; }
      effects.driftaloft(8);
      banner(LINES.steer, 5200); remark(ctx, 'steer');
      await until(ctx, () => !st.flying, 10);
      await until(ctx, () => st.landed, 6);
      await ctx.say(Q, [line('landed')]);
    },
  });

  await ctx.say(Q, [line(byMouse() ? 'test-mouse' : 'test-wand'), line('sputter')]);
  await combo(ctx, ['candelume', 'driftaloft'], { effects, stats });
  await lesson(ctx, st, 'ribbonundo', [line('chest')], effects, stats);
  await lesson(ctx, st, 'hearthflare', [line('fire')], effects, stats);
  await ctx.say(Q, [line('toasty'), line('longer')]);
  await combo(ctx, ['ribbonundo', 'hearthflare', 'candelume'], { effects, stats });
  await lesson(ctx, st, 'thawsplash', [line('water')], effects, stats);

  await ctx.say(Q, [line('final-1'), line('final-2')]);
  const rounds = [['candelume', 'hearthflare', 'thawsplash'], ['driftaloft', 'ribbonundo', 'candelume'], ['hearthflare', 'thawsplash', 'driftaloft']];
  for (let r = 0; r < rounds.length; r++) {
    for (;;) {
      const ok = await combo(ctx, rounds[r], { hints: false, time: 40, effects, stats, title: `Round ${r + 1} of 3` });
      if (ok) break;
      stats.slips += 2;
      givePoints(-5, 'the sand ran out');
      await ctx.say(Q, [line('sand')]);
    }
    if (r < rounds.length - 1) banner('Round passed', 1500);
  }
  const pct = clamp(100 - stats.slips * 3, 45, 100);
  save.data.grades.charms = Math.max(save.data.grades.charms || 0, pct);
  save.data.done.charms = true; save.store();
  sfx.fanfare();
  if (!classAward('charms', pct, { label: 'Charms' })) banner(`Charms: ${gradeOf(pct)}`, 3000);
  await ctx.say(Q, [line('passed')]);
  ctx.go('hub');
}

// ====================================================================
// Potions
// ====================================================================
export { ING, SHELF, RECIPES, stepHTML, highShelf, brew } from './cauldron.js';
import { SHELF, RECIPES, brew } from './cauldron.js';

async function potions(ctx) {
  setBackdrop(''); hudTitle('Potions · Professor Nettlewort');
  const st = world.set('dungeon', { ingredients: SHELF.map(id => ({ id, color: ING[id].color })) });
  const N = 'Professor Nettlewort';
  await ctx.say(N, [say('sit'), say('patience'), say('bottles'), say('stir'), say('charms')]);
  let total = 0;
  for (const rec of RECIPES) {
    await ctx.say(N, [say('rec-' + rec.id)]);
    let q = 0;
    for (;;) {
      q = await brew(ctx, st, rec);
      if (q >= 60) break;
      givePoints(-5, 'a spoiled potion');
      await ctx.say(N, [`${q}%.`, say('soup')]);
    }
    inv();                                               // an old save gets its satchel before this brew is counted
    const first = !(save.data.brews[rec.id] > 0);
    save.data.brews[rec.id] = Math.max(save.data.brews[rec.id] || 0, q); save.store();
    total += q; sfx.success();
    if (q >= 85) banner('A fine brew: it fills two flasks.', 2600);
    await bottle(ctx, rec.id, q, { n: q >= 85 ? 2 : 1, first });   // the potion's card, then into your satchel
  }
  const pct = Math.round(total / RECIPES.length);
  save.data.grades.potions = Math.max(save.data.grades.potions || 0, pct);
  save.data.done.potions = true; save.store();
  sfx.fanfare();
  classAward('potions', pct, { label: 'Potions' });
  await ctx.say(N, [`Potions: ${gradeOf(pct)}.`, say('passed')]);
  await ctx.say(N, [say('bench')]);
  ctx.go('hub');
}

// ====================================================================
// Duelling and Defence
// ====================================================================
// what comes into a duel: the flasks clipped to your belt (js/satchel.js). Drunk is gone, so brew more.
export const satchel = () => belt();
// what a duel lets you cast: the spells you know, less the advanced charms (no use in a duel), plus `extra`
export const knownSpells = extra => [...new Set([...save.data.spells.filter(id => SPELLS[id]?.kind !== 'advanced'), ...extra])];

export async function duelUntilWon(ctx, who, cfg, lossLines) {
  let losses = 0;
  for (;;) {
    await bow(ctx);
    const r = await runDuel(ctx, { potions: satchel(false), ...cfg, lesson: losses ? null : cfg.lesson });   // a lesson is taught once
    if (r.won) return { ...r, losses };
    losses++;
    givePoints(-5, 'a lost duel');
    await ctx.say(who, lossLines);
  }
}

// The potion lesson, before the first duel: open the satchel, clip a Peppermint Cocoa to your belt. (The duel
// itself then starts you hurt, and waits for you to drink it: duel.js cfg.lesson.)
const poll = test => new Promise(res => { const t = setInterval(() => { if (test()) { clearInterval(t); res(); } }, 120); });
async function potionLesson(ctx, I) {
  if (!(inv().healing > 0)) {
    await ctx.say(I, [iw('belt-gift')]);
    await bottle(ctx, 'healing', null, { n: 1, label: 'From Professor Ironwood' });
  }
  await ctx.say(I, [iw('belt-satchel')]);
  const btn = document.getElementById('btn-satchel');
  for (let tries = 0; tries < 2 && (!tries || !beltList().includes('healing')); tries++) {   // always opened once: that is the lesson
    if (tries) await ctx.say(I, [iw('belt-again')]);
    btn?.classList.add('want');
    banner('Open your satchel: the button in the bottom corner, or press I', 4200);
    await poll(() => satchelOpen() || !ctx.alive);        // (not ctx.onUpdate: a scene may stand still while it is open)
    btn?.classList.remove('want');
    await poll(() => !satchelOpen() || !ctx.alive);
    if (!ctx.alive) return;
  }
  if (!beltList().includes('healing')) {                      // he clips one on for you
    const d = save.data; d.belt = [...beltList().slice(0, 3), 'healing']; save.store();
  }
  sfx.chime();
  await ctx.say(I, [iw('belt-drink')]);
}

// Professor Ironwood shows each Defence spell before you try it: he names it, says what it does, then casts it
// himself, from beside you, at his dummy (his own wand in its fist). Your practice casts do the same, so you see
// each one work: Frostguard's ice catches a hex from his wand, Snowbolt knocks the dummy back, and Unmitten
// knocks the wand clean out of the dummy's fist and sends it spinning away.
function defenceDemos(ctx, st) {
  const V = (x, y, z) => new world.THREE.Vector3(x, y, z);
  const myTip = () => st.camera.position.clone().add(V(.3, -.35, -.9));
  const myFace = () => st.camera.position.clone().add(V(0, -.1, -.5));
  const O = st.opp, g = O.group;
  let away = false;
  const land = (id, from, to, dur, then) => { const h = st.cast?.(id, from, to, dur); if (h && h.done) h.done.then(ok => ok && ctx.alive && then()); else setTimeout(() => ctx.alive && then(), dur * 1000); };
  // the wand, struck out of the fist: up and away, end over end, and (a moment later) floated back
  async function throwWand() {
    if (away) return; away = true;
    O.auto = false; O.state = 'away';
    const x0 = g.position.x, y0 = g.position.y, r0 = g.rotation.z;
    await tween(1.5, k => { g.position.x = x0 + k * 1.3; g.position.y = y0 + Math.sin(Math.min(1, k * 1.15) * Math.PI * .8) * 2.4; g.rotation.z = r0 + k * 19; }, k => 1 - (1 - k) * (1 - k));
    await ctx.wait(.5);
    const x1 = g.position.x, y1 = g.position.y, r1 = g.rotation.z;
    await tween(.9, k => { g.position.x = x1 + (x0 - x1) * k; g.position.y = y1 + (y0 - y1) * k; g.rotation.z = r1 + (r0 - (r1 % (Math.PI * 2))) * k; });
    O.state = 'idle'; O.auto = true; away = false;
  }
  const fx3 = {
    frostguard() {                     // your shield of ice, and a hex from his wand breaking on it
      if (st.cast) { st.cast('frostguard', null, null, 1.7); sfx.shield(); } else flashShield(ctx, 1.7);
      setTimeout(() => { if (!ctx.alive) return; sfx.cast(); land('rival:bolt', st.tipWorld(), myFace(), .45, () => { st.impact?.('rival:bolt', 'shielded'); sfx.hit(); }); }, 380);
    },
    snowbolt() {
      sfx.cast();
      land('snowbolt', myTip(), g.position.clone(), .45, () => { st.impact?.('snowbolt', 'hit'); sfx.hit(); });
    },
    unmitten() {                       // the dummy reels (off balance), then the wand flies out of its fist
      if (away) { sfx.cast(); land('unmitten', myTip(), g.position.clone(), .3, () => st.impact?.('unmitten', 'hit')); return; }
      O.auto = false; O.state = 'stagger'; O.stars && (O.stars.visible = true);
      setTimeout(() => {
        if (!ctx.alive) return;
        sfx.cast();
        land('unmitten', myTip(), g.position.clone(), .3, () => { O.stars && (O.stars.visible = false); st.impact?.('unmitten', 'disarmed'); sfx.success(); throwWand(); });
      }, 550);
    },
  };
  return {
    fx: fx3,
    // he names it, says what it does, and shows you
    async show(I, id) {
      await ctx.say(I, [iw('show-' + id)]);
      if (!ctx.alive) return;
      const said = voiceOver(iw('cast-' + id).voice);
      ctx.cleanups.push(said);
      floatText(`“${SPELLS[id].name}!”`, innerWidth / 2, innerHeight * .3, SPELLS[id].color, 34);
      fx3[id]();
      await ctx.wait(id === 'unmitten' ? 3.6 : 2.2);
    },
  };
}

async function dada(ctx) {
  setBackdrop(''); hudTitle('Duelling and Defence · Professor Ironwood');
  const st = world.set('hall');
  const I = 'Professor Ironwood', stats = { slips: 0 };
  const zap = id => () => {
    const p = world.project(st.opp.group.position);
    fx.sparkle(p.x, p.y, { n: 40, color: SPELLS[id].color, speed: 320 }); sfx.hit();
    const g = st.opp.group; st.opp.auto = false;
    tween(.5, k => { g.rotation.z = Math.sin(k * 12) * .5 * (1 - k); }).then(() => { st.opp.auto = true; });
  };
  const demo = st && st.opp ? defenceDemos(ctx, st) : null;
  await ctx.say(I, [iw('welcome'), iw('rule-one')]);
  if (demo) await demo.show(I, 'frostguard');
  await teach(ctx, 'frostguard', demo ? demo.fx.frostguard : () => flashShield(ctx), stats);
  await ctx.say(I, [iw('shield-timing'), iw('answer')]);
  if (demo) await demo.show(I, 'snowbolt');
  await teach(ctx, 'snowbolt', demo ? demo.fx.snowbolt : zap('snowbolt'), stats);
  await ctx.say(I, [iw('bow'), iw('glow')]);
  await potionLesson(ctx, I);
  const base = { spells: knownSpells(['frostguard', 'snowbolt']), hints: true, reflect: false, shieldDur: 2.3, staggerDur: 3.2, dmg: { bolt: 14, fire: 18, rubble: 22 } };
  const results = [];
  results.push(await duelUntilWon(ctx, I, { ...base, lesson: 'potion', oppName: 'Ironwood’s wand · first duel', oppHP: 60, phases: [{ below: 1, windup: 3.6, gap: [2.4, 3.6], attacks: { bolt: 1 }, shieldChance: 0 }] },
    [iw('lost-1')]));
  await ctx.say(I, [iw('stagger')]);
  if (demo) await demo.show(I, 'unmitten');
  await teach(ctx, 'unmitten', demo ? demo.fx.unmitten : zap('unmitten'), stats);
  await ctx.say(I, [iw('unmitten'), iw('fire'), iw('my-shield')]);
  base.spells = knownSpells(['frostguard', 'snowbolt', 'unmitten']);
  results.push(await duelUntilWon(ctx, I, { ...base, oppName: 'Ironwood’s wand · second duel', oppHP: 85, phases: [{ below: 1, windup: 3.3, gap: [2.1, 3.2], attacks: { bolt: 3, fire: 2 }, shieldChance: .2 }] },
    [iw('lost-2')]));
  await ctx.say(I, [iw('last'), iw('counters'), iw('hints')]);
  results.push(await duelUntilWon(ctx, I, { ...base, staggerDur: 2.9, oppName: 'Ironwood’s wand · third duel', oppHP: 110, phases: [{ below: 1, windup: 3.0, gap: [1.8, 2.9], attacks: { bolt: 4, fire: 2, dark: 2, lock: 1.5, rubble: 2 }, shieldChance: .22 }] },
    [iw('lost-3')]));

  const avgHp = results.reduce((s, r) => s + r.hp, 0) / results.length, losses = results.reduce((s, r) => s + r.losses, 0);
  const pct = clamp(Math.round(55 + avgHp * .5 - losses * 6 - stats.slips * 2), 45, 100);
  save.data.grades.dada = Math.max(save.data.grades.dada || 0, pct);
  save.data.done.dada = true; save.store();
  sfx.fanfare();
  classAward('dada', pct, { label: 'Defence' });
  await ctx.say(I, [iw('won'), `Duelling and Defence: ${gradeOf(pct)}.`, iw('passed')]);
  ctx.go('hub');
}

// ====================================================================
// The C.R.O.W. examination
// ====================================================================
async function exam(ctx) {
  setBackdrop(''); hudTitle('C.R.O.W. Examination · Examiner Vane');
  world.set('hall');
  const X = 'Examiner Vane';
  await ctx.say(X, [
    `${save.data.name || 'Candidate'}. This is your Certified Rank of Ordinary Wizardry examination.`,
    'One duel. I will use every kind of attack you have met, I will not tell you how to answer them, and I will get faster as I tire.',
    'If you strike my shield with a stunner, expect it back. You are marked on your health at the end, your counters and perfect blocks, the range of magic you use, and your speed.',
    'Whatever potions you have clipped to your belt, you may use. Salute when you are ready.',
  ]);
  const cfg = {
    oppName: 'Examiner Vane’s wand', oppHP: 170, spells: knownSpells([]), hints: false, reflect: true, shieldDur: 2.0, staggerDur: 2.6,
    dmg: { bolt: 16, fire: 18, rubble: 24 },
    phases: [
      { below: 1, windup: 3.0, gap: [1.8, 2.8], attacks: { bolt: 5, fire: 3 }, shieldChance: .2 },
      { below: .66, windup: 2.75, gap: [1.5, 2.5], attacks: { bolt: 4, fire: 3, dark: 2, lock: 2 }, shieldChance: .25, taunt: 'The examiner presses harder!' },
      { below: .33, windup: 2.5, gap: [1.2, 2.2], attacks: { bolt: 4, fire: 3, dark: 2, lock: 2, rubble: 3 }, shieldChance: .3, taunt: 'Final test — everything at once!' },
    ],
  };
  for (;;) {
    await bow(ctx);
    const kit = satchel(), brought = Object.values(kit || {}).reduce((n, v) => n + (+v || 0), 0);
    const r = await runDuel(ctx, { ...cfg, potions: kit });
    if (!r.won) {
      givePoints(-10, 'a failed examination');
      const again = await choice(ctx, { title: 'Not this time', html: '<p>Examiner Vane lowers her wand. “You may resit — most do.”</p><p class="fine">Tip: block first, strike in the gaps, and save Unmitten for when her wand is staggered.</p>', options: ['Resit the exam', 'Back to the grounds'] });
      if (again === 1) { ctx.go('hub'); return; }
      continue;
    }
    const parts = [
      ['Victory', 400],
      ['Health remaining', r.hp * 3],
      ['Perfect blocks & counters', (r.stats.perfect + r.stats.counters) * 40],
      ['Range of spells used', r.stats.used.size * 20],
      // potions you did not have to bring cost you nothing: an empty belt is marked as if they were used well
      brought ? ['Potions used wisely', Math.min(3, r.stats.potions + Math.max(0, 3 - brought)) * 15] : ['Fought without potions', 45],
      ['Speed', Math.max(0, Math.round(200 - r.time * 1.2))],
    ];
    const score = parts.reduce((s, p) => s + p[1], 0);
    const pct = clamp(Math.round(score / 11), 0, 100), grade = gradeOf(pct);
    const best = save.data.exam && save.data.exam.score > score ? save.data.exam : { score, grade, pct };
    save.data.exam = best; save.data.done.exam = true; save.store();
    sfx.fanfare();
    classAward('exam', best.pct == null ? pct : best.pct, { max: 80, label: 'the C.R.O.W.' });
    await choice(ctx, {
      title: `C.R.O.W. — ${grade}`,
      html: `<table class="score">${parts.map(p => `<tr><td>${p[0]}</td><td>${p[1]}</td></tr>`).join('')}<tr class="total"><td>Total</td><td>${score}</td></tr></table>`,
      options: ['To graduation'],
    });
    ctx.go('graduation');
    return;
  }
}

export const scenes = { charms, potions, dada, exam };
