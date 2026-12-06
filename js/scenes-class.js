// The three classes and the final examination.
import { el, save, clamp, gradeOf, doses } from './core.js';
import { fx } from './fx.js';
import { world, tween } from './world.js';
import { wand } from './tracker.js';
import { sfx, voice } from './sfx.js';
import { SPELLS, CHARMS, medallion, fitPath, densify } from './gestures.js';
import { hudTitle, setBackdrop, banner, choice, trace, makeCaster, floatText, castHelp, byMouse, voiceOver } from './ui.js';
import { line, LINES } from './quillby.js';
import { line as say } from './nettlewort.js';
import { runDuel, bow, flashShield, POTIONS } from './duel.js';
import { givePoints, classAward } from './school.js';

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
  if (!save.data.spells.includes(id)) { save.data.spells.push(id); save.store(); }
  sfx.success(); banner(`${sp.name} learned`, 1700);
  await ctx.wait(1.3);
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
export const ING = {
  moondew: { name: 'Moondew', color: 0x9fd8ff },
  emberroot: { name: 'Ember Cinnamon', color: 0xff7a2a },
  silverleaf: { name: 'Frostmint Leaf', color: 0xbfe8c8 },
  glimmer: { name: 'Sugarplum Dust', color: 0xe58aff },
  bognettle: { name: 'Pine Needle', color: 0x3f8a4a },
  sunpetal: { name: 'Winter Honey', color: 0xffd24a },
};
const SHELF = Object.keys(ING);  // the first-year shelf (Advanced Potions adds brewed tinctures to ING later)
const RECIPES = [
  {
    id: 'healing', name: 'Peppermint Cocoa', color: 0xe0344a, use: 'In a duel: restores your health.',
    steps: [{ t: 'cast', spell: 'hearthflare' }, { t: 'add', ing: 'moondew', n: 2 }, { t: 'stir', dir: 1, n: 3 }, { t: 'add', ing: 'sunpetal', n: 1 }, { t: 'stir', dir: -1, n: 2 }],
  },
  {
    id: 'focus', name: 'Gingerbread Tonic', color: 0x36d6c8, use: 'In a duel: slows your opponent.',
    steps: [{ t: 'add', ing: 'silverleaf', n: 1 }, { t: 'cast', spell: 'hearthflare' }, { t: 'add', ing: 'glimmer', n: 2 }, { t: 'stir', dir: -1, n: 3 }, { t: 'add', ing: 'moondew', n: 1 }, { t: 'stir', dir: 1, n: 2 }, { t: 'cast', spell: 'thawsplash' }],
  },
  {
    id: 'thunder', name: 'Thunderbrew', color: 0xffc23a, use: 'In a duel: doubles your spell power.',
    steps: [{ t: 'cast', spell: 'hearthflare' }, { t: 'add', ing: 'emberroot', n: 2 }, { t: 'stir', dir: 1, n: 4 }, { t: 'add', ing: 'bognettle', n: 1 }, { t: 'add', ing: 'glimmer', n: 1 }, { t: 'stir', dir: -1, n: 3 }, { t: 'cast', spell: 'thawsplash' }],
  },
];
const stepHTML = s => s.t === 'add' ? `Add <b>${s.n}</b> measure${s.n > 1 ? 's' : ''} of <b>${ING[s.ing].name}</b>`
  : s.t === 'stir' ? `Stir <b>${s.dir > 0 ? 'clockwise ↻' : 'anticlockwise ↺'}</b> ${s.n} time${s.n > 1 ? 's' : ''}`
    : s.spell === 'hearthflare' ? 'Light the fire — cast <b>Hearthflare</b>' : 'Put out the fire — cast <b>Thawsplash</b>';
const mix = (a, b, k) => new world.THREE.Color(a).lerp(new world.THREE.Color(b), k).getHex();

// Advanced Potions keeps the ingredients on the high shelf, out of reach: the stage moves them up there if it
// can, and if it cannot, they go up here
export function highShelf(st, on) {
  if (st.toHigh) { st.toHigh(on); return; }
  for (const b of st.bottles) {
    if (!b.homeLow) b.homeLow = b.home.clone();
    b.home.copy(on ? b.homeLow.clone().add(V(0, .5, -.12)) : b.homeLow);
    b.group.position.copy(b.home);
  }
}
const LAND = V(-.8, .86, -.42);             // where a jar called down with Hithercall lands, on the bench by the cauldron
const FLOAT = 7;                            // how long Driftaloft holds a jar up, in seconds
const mmss = s => `${Math.floor(s / 60)}:${String(Math.floor(s % 60)).padStart(2, '0')}`;

// One brew. Resolves with the quality (0-100), or -1 if the sand ran out first.
//   strict   the card names the charms but does not show their shapes
//   summon   the ingredients are on the high shelf: call one down with Hithercall, lift it with Driftaloft to pour
//   book     { pages: [{ name, use, steps }], at }: the steps are not on the card but in a book you open and leaf through
//   clock    { left: seconds }: a sand-glass shared by several brews; it runs only while brewing
export function brew(ctx, st, rec, { strict = false, summon = false, book = null, clock = null } = {}) {
  return new Promise(resolve => {
    const steps = rec.steps, BASE = 0x33403f;
    let si = 0, count = 0, quality = 100, finished = false;
    let held = null, hover = null, hoverT = 0, pourT = 0, left = false, acc = 0, prevAng = null, age = 0, justPut = null;
    let landed = null, bookOpen = false, timedOut = false;
    st.reset();
    if (summon) highShelf(st, true);

    const lis = steps.map(s => el('li', { html: stepHTML(s) + (s.t === 'cast' && !strict ? `<span class="step-medal">${medallion(s.spell, 46)}</span>` : '') + '<em class="cnt"></em>' }));
    const qfill = el('i');
    const stepNo = el('p', { class: 'step-no' }), sand = el('p', { class: 'sand' });
    const bookBtn = book ? el('button', { class: 'btn small book-btn', 'data-wand': true, text: 'Open the book', onclick: () => toggleBook() }) : null;
    const card = el('aside', { class: 'recipe panel parchment' + (book ? ' in-book' : '') },
      el('h3', { text: rec.name }), el('p', { class: 'use', text: book ? 'The recipe is in your potions book.' : rec.use }),
      book ? stepNo : el('ol', { class: 'steps' }, lis),
      clock ? sand : null,
      bookBtn,
      el('div', { class: 'q-row' }, el('span', { text: 'Quality' }), el('div', { class: 'quality' }, qfill)));
    const labels = st.bottles.map(b => el('div', { class: 'ing-label', text: ING[b.id].name }));
    const spoonLabel = el('div', { class: 'ing-label spoon', text: 'Spoon' });
    const help = el('div', { class: 'brew-help' });
    // the potions book: every page of the recipe, this brew's page open, its steps ticked off as you go
    const bookEl = book ? el('div', { class: 'potion-book', hidden: true }) : null;
    let page = book ? book.at : 0;
    function drawBook() {
      if (!bookEl) return;
      const p = book.pages[page], mine = page === book.at;
      bookEl.replaceChildren(el('div', { class: 'pb-page panel parchment' },
        el('p', { class: 'pb-no', text: `Page ${page + 1} of ${book.pages.length}` }),
        el('h3', { text: p.name }), el('p', { class: 'use', text: p.use }),
        mine ? el('ol', { class: 'steps' }, lis) : el('ol', { class: 'steps' }, p.steps.map(s => el('li', { html: stepHTML(s) }))),
        el('div', { class: 'pb-nav' },
          el('button', { class: 'title-link', 'data-wand': true, text: '‹ Back a page', disabled: page === 0, onclick: () => { page--; sfx.page(); drawBook(); } }),
          el('button', { class: 'btn small', 'data-wand': true, text: 'Close the book', onclick: () => toggleBook(false) }),
          el('button', { class: 'title-link', 'data-wand': true, text: 'Next page ›', disabled: page >= book.pages.length - 1, onclick: () => { page++; sfx.page(); drawBook(); } }))));
    }
    function toggleBook(on = !bookOpen) {
      if (!bookEl || finished) return;
      bookOpen = on; bookEl.hidden = !on; sfx.page();
      if (on) { page = book.at; drawBook(); release(); }
    }
    const keys = e => { if (book && (e.key === 'b' || e.key === 'B')) toggleBook(); };
    addEventListener('keydown', keys);
    const root = el('div', { class: 'brew' }, card, labels, spoonLabel, help, bookEl);
    ctx.ui.append(root);

    const cur = () => steps[si];
    function refresh() {
      lis.forEach((li, i) => { li.classList.toggle('done', i < si); li.classList.toggle('now', i === si); });
      const s = cur();
      lis.forEach((li, i) => { li.querySelector('.cnt').textContent = i === si && s && s.t !== 'cast' && count ? ` ${count}/${s.n}` : ''; });
      qfill.style.width = quality + '%'; qfill.classList.toggle('poor', quality < 60);
      stepNo.textContent = si < steps.length ? `Step ${si + 1} of ${steps.length}` : 'Done';
    }
    function sendHome(b) {
      const from = b.group.position.clone();
      tween(.55, k => { b.group.position.lerpVectors(from, b.home, k); b.group.position.y += Math.sin(k * Math.PI) * .12; b.group.rotation.z *= 1 - k; });
    }
    // Hithercall: the jar nearest where the stroke began comes down to the bench
    function call(pts) {
      const p0 = pts[0];
      let best = null, bd = Infinity;
      for (const b of st.bottles) {
        if (b === landed) continue;
        const p = world.project(b.home.clone().add(V(0, .16, 0))), dd = Math.hypot(p0[0] - p.x, p0[1] - p.y);
        if (dd < bd) { bd = dd; best = b; }
      }
      if (!best || bd > fx.H * .15) { banner('Begin the Hithercall on the jar you want.', 2000); sfx.fizz(); return; }
      if (landed) sendHome(landed);
      landed = best;
      const b = best, from = b.group.position.clone();
      tween(.6, k => { b.group.position.lerpVectors(from, LAND, k); b.group.position.y += Math.sin(k * Math.PI) * .3; });
      const p = world.project(from); fx.sparkle(p.x, p.y, { n: 22, color: SPELLS.hithercall.color, speed: 120 }); sfx.chime();
    }
    // Driftaloft: the jar on the bench floats up and follows the wand while the charm holds
    function lift() {
      if (!landed) { banner('Nothing to lift. Call a jar down with Hithercall first.', 2200); sfx.fizz(); return; }
      held = { type: 'bottle', b: landed, float: FLOAT }; landed = null; left = true; pourT = 0;
      const p = world.project(held.b.group.position); fx.sparkle(p.x, p.y, { n: 22, color: SPELLS.driftaloft.color, grav: -60 }); sfx.chime();
    }
    function cauldronXY() { return world.project(st.cauldron.top); }
    function mistake(text) {
      quality = Math.max(0, quality - (strict ? 16 : 12));
      banner(text, 2000); sfx.fizz();
      const p = cauldronXY(); fx.sparkle(p.x, p.y, { n: 30, color: '#6a6a6a', grav: -80, speed: 120, life: 1.2 });
      refresh();
    }
    function advance() {
      si++; count = 0; sfx.chime();
      st.setColor(mix(BASE, rec.color, si / steps.length));
      const p = cauldronXY(); fx.sparkle(p.x, p.y, { n: 26, color: '#' + rec.color.toString(16).padStart(6, '0'), grav: -40 });
      refresh();
      if (si >= steps.length) finish();
    }
    function release() {
      if (!held) return;
      if (held.type === 'bottle') { const b = held.b; b.scale = 1; tween(.3, k => { b.group.position.lerp(b.home, k); b.group.rotation.z *= 1 - k; }); }
      else { const g = st.spoon.group; tween(.35, k => { g.position.lerp(st.spoon.rest, k); g.quaternion.slerp(st.spoon.restQ, k); }); }
      justPut = held;                                 // don't snatch it straight back up
      held = null; hover = null; hoverT = 0; prevAng = null; acc = 0;
    }
    async function finish() {
      finished = true; release(); caster.stop();
      if (landed) { sendHome(landed); landed = null; }
      if (bookEl) bookEl.hidden = true;
      removeEventListener('keydown', keys);
      await ctx.wait(timedOut ? .4 : 1.2);
      offU(); offD(); root.remove();
      resolve(timedOut ? -1 : quality);
    }

    const casting = {
      allowed: summon ? ['hearthflare', 'thawsplash', 'hithercall', 'driftaloft'] : ['hearthflare', 'thawsplash'],
      onCast(id, info) {
        if (finished) return;
        if (id === 'hithercall') return call(info.pts);
        if (id === 'driftaloft') return lift();
        const s = cur(), lit = id === 'hearthflare';
        st.setFire(lit);
        const p = world.project(st.cauldron.pos); fx.sparkle(p.x, p.y, { n: 24, color: SPELLS[id].color, grav: lit ? -60 : 120 });
        if (s.t === 'cast' && s.spell === id) advance();
        else mistake(lit ? 'Too soon for fire — the potion scorches.' : 'The recipe did not ask for water yet.');
      },
    };
    const caster = makeCaster(ctx, casting);

    if (location.hostname === 'localhost') window.__brew = { cast: (id, pts) => casting.onCast(id, { pts: pts || [[0, 0]] }), st, get landed() { return landed; }, get held() { return held; }, get si() { return si; }, get quality() { return quality; }, pour: b => pour(b), toggleBook };
    function pour(b) {
      const s = cur();
      st.drip(b.group.position, b.color); sfx.plop();
      st.setColor(mix(mix(BASE, rec.color, si / steps.length), b.color, .35));
      if (s.t === 'add' && s.ing === b.id) { count++; refresh(); if (count >= s.n) { advance(); if (held && held.float != null) release(); } }   // a floated jar goes home once it has poured enough
      else if (si > 0 && steps[si - 1].t === 'add' && steps[si - 1].ing === b.id) mistake(`Too much ${ING[b.id].name}! Lift the bottle away sooner.`);
      else mistake(`Not ${ING[b.id].name} — read the recipe again.`);
    }
    function stirred(dir) {
      const s = cur();
      sfx.stir();
      if (s.t === 'stir' && s.dir === dir) { count++; refresh(); if (count >= s.n) { advance(); if (!finished) release(); } }
      else if (s.t === 'stir') mistake('Wrong way round! The potion shudders.');
      else mistake('The recipe did not ask for stirring yet.');
    }

    const offD = ctx.onDraw(g => {
      if (held && held.type === 'spoon') {             // ring showing how far round the current stir is
        const c = cauldronXY(), R = fx.H * .13;
        g.save(); g.strokeStyle = 'rgba(246,227,161,.25)'; g.lineWidth = 3;
        g.beginPath(); g.arc(c.x, c.y, R, 0, 7); g.stroke();
        g.strokeStyle = '#f6e3a1'; g.lineWidth = 5; g.lineCap = 'round';
        const a0 = -Math.PI / 2;
        g.beginPath(); g.arc(c.x, c.y, R, a0, a0 + acc, acc < 0); g.stroke();
        g.restore();
      }
      if (hover && !held) {
        const p = hover.type === 'bottle' ? world.project(hover.b.home.clone().add(V(0, .16, 0))) : world.project(st.spoon.grip);
        g.save(); g.strokeStyle = '#f6e3a1'; g.lineWidth = 4;
        g.beginPath(); g.arc(p.x, p.y, fx.H * .06, -Math.PI / 2, -Math.PI / 2 + 6.283 * clamp(hoverT / .55, 0, 1)); g.stroke(); g.restore();
      }
    });

    const offU = ctx.onUpdate(dt => {
      age += dt;
      const H = fx.H, cx = wand.x * fx.W, cy = wand.y * H;
      // labels under the jars; when the jars stand close together (the high shelf), they wrap to the gap between
      // neighbours and alternate between two rows so no name is cut short
      const pts = st.bottles.map(b => world.project(b.home.clone().add(V(0, -.07, 0))));
      const gap = pts.length > 1 ? Math.min(...pts.slice(1).map((p, i) => Math.abs(p.x - pts[i].x))) : 999, tight = gap < 120;
      pts.forEach((p, i) => { const l = labels[i]; l.classList.toggle('tight', tight); l.style.maxWidth = tight ? Math.max(70, gap * 2 - 10) + 'px' : ''; l.style.left = p.x + 'px'; l.style.top = p.y + (tight && i % 2 ? 26 : 0) + 'px'; });
      const sp = world.project(st.spoon.rest.clone().add(V(0, -.06, .16)));
      spoonLabel.style.left = sp.x + 'px'; spoonLabel.style.top = sp.y + 'px';
      if (finished) return;
      if (clock) {
        clock.left -= dt;
        sand.textContent = `Sand left: ${mmss(Math.max(0, clock.left))}`; sand.classList.toggle('low', clock.left < 45);
        if (clock.left <= 0) { timedOut = true; finish(); return; }
      }
      caster.active = !held && !bookOpen && (summon || cur().t === 'cast');
      const s0 = cur();
      help.textContent = bookOpen ? 'Close the book to carry on brewing (B)'
        : held && held.float != null ? `Driftaloft holds for ${Math.ceil(held.float)} more second${Math.ceil(held.float) === 1 ? '' : 's'} · float the jar over the cauldron to pour`
        : held ? (held.type === 'bottle' ? 'Carry it over the cauldron to pour · lift it back to the shelf to put it down' : 'Circle your wand around the cauldron to stir · touch the table by the spoon rest to let go')
        : s0.t === 'cast' && strict ? `Cast ${SPELLS[s0.spell].name}`
          : s0.t === 'cast' ? `Draw the shape for ${SPELLS[s0.spell].name} — ${byMouse() ? 'hold the mouse button down, draw, let go' : 'hold still, draw, hold still'}`
          : summon && landed ? `Cast Driftaloft to lift the ${ING[landed.id].name}${book ? ' · B opens the book' : ''}`
          : summon ? `Begin a Hithercall on a jar on the high shelf to call it down · or take the spoon${book ? ' · B opens the book' : ''}`
          : 'Hold your wand over a bottle or the spoon to pick it up';
      if (bookOpen || !wand.visible) return;

      if (!held) {
        let h = null;
        if (!summon) for (const b of st.bottles) { const p = world.project(b.home.clone().add(V(0, .16, 0))); if (Math.hypot(cx - p.x, cy - p.y) < H * .065) h = { type: 'bottle', b }; }
        const gp = world.project(st.spoon.grip);
        if (Math.hypot(cx - gp.x, cy - gp.y) < H * .085) h = { type: 'spoon' };
        if (justPut) {
          if (h && h.type === justPut.type && h.b === justPut.b) { h = null; justPut.away = 0; }
          else { justPut.away = (justPut.away || 0) + dt; if (justPut.away > .6) justPut = null; }
        }
        const same = h && hover && h.type === hover.type && h.b === hover.b;
        if (!same) { if (hover && hover.b) hover.b.scale = 1; hover = h; hoverT = 0; }
        if (hover) {
          if (hover.b) hover.b.scale = 1.15;
          hoverT += dt;
          if (hoverT >= .55) { held = hover; hover = null; left = false; pourT = 0; acc = 0; prevAng = null; sfx.click(); if (held.b) held.b.scale = .8; }
        }
        return;
      }
      if (held.type === 'bottle') {
        const b = held.b, t = world.pointOnPlaneZ(wand.x, wand.y, -.75);
        t.x = clamp(t.x, -1.7, 1.7); t.y = clamp(t.y, 1.62, 2.3);
        b.group.position.lerp(t, .25);
        const hp = world.project(b.home.clone().add(V(0, .16, 0)));
        const over = Math.abs(t.x) < .27 && cy > hp.y + H * .1;   // above the cauldron, and clear of the shelf
        pourT = over ? pourT + dt : Math.min(0, pourT + dt);
        b.group.rotation.z = world.THREE.MathUtils.lerp(b.group.rotation.z, over ? (b.group.position.x >= 0 ? 1.9 : -1.9) * clamp(pourT / .5 + .3, .3, 1) : 0, .2);
        if (over && pourT >= .55) { pour(b); pourT = -.75; }
        if (held && held.float != null) {               // floated by Driftaloft: it goes home when the charm wears off
          held.float -= dt;
          b.group.position.y += Math.sin(age * 3) * .002;
          if (held.float <= 0) { const p = world.project(b.group.position); fx.sparkle(p.x, p.y, { n: 14, color: SPELLS.driftaloft.color, grav: 60 }); release(); }
          return;
        }
        if (cy > hp.y + H * .13) left = true;          // it has been carried down off the shelf
        if (left && !over && cy < hp.y + H * .05) release();
      } else {
        const c = cauldronXY(), ang = Math.atan2(cy - c.y, cx - c.x), far = Math.hypot(cx - c.x, cy - c.y);
        if (prevAng !== null && far > H * .04) { let d = ang - prevAng; if (d > Math.PI) d -= 6.283; if (d < -Math.PI) d += 6.283; acc += d; }
        prevAng = ang;
        const g = st.spoon.group, C = st.cauldron.pos;
        g.position.lerp(V(C.x + Math.cos(ang) * .17, C.y + .4, C.z + Math.sin(ang) * .17), .3);
        g.quaternion.slerp(new world.THREE.Quaternion().setFromUnitVectors(V(0, 1, 0), V(Math.cos(ang) * .5, 1, Math.sin(ang) * .5).normalize()), .3);
        if (acc >= 6.283) { acc -= 6.283; stirred(1); } else if (acc <= -6.283) { acc += 6.283; stirred(-1); }
        if (held) {
          const rp = world.project(st.spoon.rest);
          if (far < H * .2) left = true;                 // it has reached the cauldron
          if (left && Math.hypot(cx - rp.x, cy - rp.y) < H * .09) release();
        }
      }
    });
    refresh();
  });
}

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
    save.data.brews[rec.id] = Math.max(save.data.brews[rec.id] || 0, q); save.store();
    total += q; sfx.success();
    const n = doses(rec.id);
    await choice(ctx, {
      title: `${rec.name} — bottled`, cls: 'small',
      html: `<div class="vial" style="--c:#${rec.color.toString(16).padStart(6, '0')}"></div><p>Quality <b>${q}%</b> · ${n} dose${n > 1 ? 's' : ''} for your satchel${q >= 85 ? ' (a fine brew earns a second dose)' : ''}.</p><p class="fine">${rec.use}</p>`,
      options: ['Continue'],
    });
  }
  const pct = Math.round(total / RECIPES.length);
  save.data.grades.potions = Math.max(save.data.grades.potions || 0, pct);
  save.data.done.potions = true; save.store();
  sfx.fanfare();
  classAward('potions', pct, { label: 'Potions' });
  await ctx.say(N, [`Potions: ${gradeOf(pct)}.`, say('passed')]);
  ctx.go('hub');
}

// ====================================================================
// Duelling and Defence
// ====================================================================
export const satchel = generous => ({ healing: doses('healing', generous), focus: doses('focus', generous), thunder: doses('thunder', generous) });
// what a duel lets you cast: the spells you know, less the advanced charms (no use in a duel), plus `extra`
export const knownSpells = extra => [...new Set([...save.data.spells.filter(id => SPELLS[id]?.kind !== 'advanced'), ...extra])];

export async function duelUntilWon(ctx, who, cfg, lossLines) {
  let losses = 0;
  for (;;) {
    await bow(ctx);
    const r = await runDuel(ctx, { ...cfg, potions: satchel(false) });
    if (r.won) return { ...r, losses };
    losses++;
    givePoints(-5, 'a lost duel');
    await ctx.say(who, lossLines);
  }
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
  await ctx.say(I, [
    'Welcome to the duelling hall. You will not see me in here — only my wand. In a duel, the wand is what you watch.',
    'Rule one: before you learn to hit anything, you learn not to be hit.',
  ]);
  await teach(ctx, 'frostguard', () => flashShield(ctx), stats);
  await ctx.say(I, ['A shield lasts only a moment, so timing is everything. Raise it just before a hex lands and you will knock your opponent off balance.', 'Now, your answer.']);
  await teach(ctx, 'snowbolt', zap('snowbolt'), stats);
  await ctx.say(I, [
    'The proper way to duel: salute, bow, and only then begin. Anyone who skips the bow is a brawler, not a duellist.',
    'My wand will glow before it strikes, and the ring above it shows how long you have. Block with Frostguard. Strike back with Snowbolt between my attacks.',
    wand.mode === 'camera' ? 'Your potions are on your belt, bottom left — hold your wand over one to drink it.' : 'Your potions are on your belt, bottom left — click one to drink it.',
  ]);
  const base = { spells: knownSpells(['frostguard', 'snowbolt']), hints: true, reflect: false, shieldDur: 2.3, staggerDur: 3.2, dmg: { bolt: 14, fire: 18, rubble: 22 } };
  const results = [];
  results.push(await duelUntilWon(ctx, I, { ...base, oppName: 'Ironwood’s wand · first duel', oppHP: 60, phases: [{ below: 1, windup: 3.6, gap: [2.4, 3.6], attacks: { bolt: 1 }, shieldChance: 0 }] },
    ['On your feet. Watch the ring above my wand, and slash straight down for Frostguard before it closes. Again.']));
  await ctx.say(I, ['Good. One down. When you block perfectly, or turn my own spell against me, my wand staggers. That is your opening — and this is what you do with it.']);
  await teach(ctx, 'unmitten', zap('unmitten'), stats);
  await ctx.say(I, [
    'Unmitten only bites when your opponent is off balance. Use Snowbolt the rest of the time.',
    'This time I will also throw fire. A shield only half stops it — but you know a charm for putting fires out, and countering a spell staggers me just as well as a perfect block.',
    'I may raise a shield of my own, too. Do not waste spells on it.',
  ]);
  base.spells = knownSpells(['frostguard', 'snowbolt', 'unmitten']);
  results.push(await duelUntilWon(ctx, I, { ...base, oppName: 'Ironwood’s wand · second duel', oppHP: 85, phases: [{ below: 1, windup: 3.3, gap: [2.1, 3.2], attacks: { bolt: 3, fire: 2 }, shieldChance: .2 }] },
    ['Fire wants water — the rolling wave. And remember your potions. Again.']));
  await ctx.say(I, [
    'Last one, and I will not be gentle. Everything Professor Quillby taught you has a use in here.',
    'Darkness — light your wand. A sealing jinx on your attacks — unlock it. A stone dropped from the ceiling — catch it, and it goes straight back at me.',
    'The hints will stay on for this duel. Out there, nobody will be whispering them to you.',
  ]);
  results.push(await duelUntilWon(ctx, I, { ...base, staggerDur: 2.9, oppName: 'Ironwood’s wand · third duel', oppHP: 110, phases: [{ below: 1, windup: 3.0, gap: [1.8, 2.9], attacks: { bolt: 4, fire: 2, dark: 2, lock: 1.5, rubble: 2 }, shieldChance: .22 }] },
    ['Read the glow, then answer it. Hex — shield. Fire — water. Shadow — light. Seal — unlock. Stone — lift. Again.']));

  const avgHp = results.reduce((s, r) => s + r.hp, 0) / results.length, losses = results.reduce((s, r) => s + r.losses, 0);
  const pct = clamp(Math.round(55 + avgHp * .5 - losses * 6 - stats.slips * 2), 45, 100);
  save.data.grades.dada = Math.max(save.data.grades.dada || 0, pct);
  save.data.done.dada = true; save.store();
  sfx.fanfare();
  classAward('dada', pct, { label: 'Defence' });
  await ctx.say(I, [`Three duels won. Duelling and Defence: passed — ${gradeOf(pct)}.`, 'Finish every class and the Great Hall opens for the Yuletide Ball. Keep your wand close that night: the longest night of the year is not always a quiet one.']);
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
    'Your full satchel of potions is on your belt. Salute when you are ready.',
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
    const r = await runDuel(ctx, { ...cfg, potions: satchel(true) });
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
      ['Potions used wisely', Math.min(3, r.stats.potions) * 15],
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
