// The three classes and the final examination.
import { el, save, clamp, gradeOf, doses } from './core.js';
import { fx } from './fx.js';
import { world, tween } from './world.js';
import { wand } from './tracker.js';
import { sfx, voice } from './sfx.js';
import { SPELLS, CHARMS, medallion } from './gestures.js';
import { hudTitle, setBackdrop, banner, choice, trace, makeCaster, floatText, castHelp, byMouse } from './ui.js';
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
    el('p', { class: 'say', text: `say “${sp.say}”` }),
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
async function teach(ctx, id, effect, stats) {
  const sp = SPELLS[id], card = spellCard(ctx, id);
  const guides = [1, .5, .08];
  const notes = [byMouse() ? 'Click the glowing dot, then follow the chalk line.' : 'Touch the glowing dot, then follow the chalk line.', 'Again — the chalk is fading.', 'Once more, from memory.'];
  for (let i = 0; i < 3; i++) {
    card.note(notes[i]);
    const r = await trace(ctx, id, { guide: guides[i], demo: i === 0 });
    if (stats) stats.slips += r.resets;
    card.rep(i + 1);
    if (effect) effect();
    if (voice.enabled) banner(r.spoke ? `✦ “${sp.name}!” — spoken with intent.` : `Say it aloud next time: “${sp.say}”`, 1700);
    await ctx.wait(1.15);
  }
  card.remove();
  if (!save.data.spells.includes(id)) { save.data.spells.push(id); save.store(); }
  sfx.success(); banner(`${sp.name} learned`, 1700);
  await ctx.wait(1.3);
}

// Cast a sequence from memory. Returns true, or false if the sand ran out.
// `recall: false` (advanced classes) means a forgotten shape is never shown again, however many tries it takes.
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
      if (id === seq[i]) {
        items[i].classList.remove('now'); items[i].classList.add('done');
        if (effects[id]) effects[id]();
        sfx.chime(); i++; miss = 0;
        if (i >= seq.length) result = true; else items[i].classList.add('now');
      } else { if (stats) stats.slips++; miss++; banner(`That was ${SPELLS[id].name} — I asked for ${SPELLS[seq[i]].name}.`, 1900); if (miss >= 2) reveal(); }
    },
    onFizzle() { if (stats) stats.slips++; miss++; if (miss >= 2) reveal(); },
  });
  await new Promise(res => {
    const off = ctx.onUpdate(dt => {
      if (help.textContent !== castHelp()) help.textContent = castHelp();
      if (time && result === null) { left -= dt; sand.style.width = clamp(left / time, 0, 1) * 100 + '%'; if (left <= 0) result = false; }
      if (result !== null) { off(); res(); }
    });
  });
  caster.stop();
  await ctx.wait(.8);
  wrap.remove();
  return result;
}

// What each charm does to the things on the classroom desk.
export function charmEffects(st) {
  const at = name => world.project(st.anchors[name].position.clone().add(V(0, .15, 0)));
  return {
    candelume() { st.act.candelume(); fx.sparkle(fx.W / 2, fx.H * .4, { n: 40, color: '#fff1b8', speed: 320 }); },
    driftaloft() { st.act.driftaloft(); const p = at('feather'); fx.sparkle(p.x, p.y, { n: 24, color: '#bfe3ff' }); },
    ribbonundo() { st.act.ribbonundo(); const p = at('chest'); fx.sparkle(p.x, p.y, { n: 30, color: '#ffd27a' }); sfx.plop(); },
    hearthflare() { st.act.hearthflare(); const p = at('brazier'); fx.sparkle(p.x, p.y, { n: 30, color: '#ff9a4a', grav: -60 }); },
    thawsplash() { st.act.thawsplash(); const p = at('brazier'); fx.sparkle(p.x, p.y, { n: 36, color: '#7fd0ff', grav: 160 }); },
  };
}

// ====================================================================
// Charms
// ====================================================================
async function charms(ctx) {
  setBackdrop(''); hudTitle('Charms · Professor Quillby');
  const st = world.set('classroom');
  const Q = 'Professor Quillby', stats = { slips: 0 };
  const effects = charmEffects(st);

  await ctx.say(Q, [
    'Welcome, welcome! Wands out, sleeves up.',
    'A charm is two things at once: a shape drawn with the wand, and a word spoken as if you mean it.',
    byMouse() ? 'I shall chalk each shape on the board. Click the glowing dot, follow the line, and say the incantation aloud. Three clean castings and the charm is yours.'
      : 'I shall chalk each shape on the board. Touch the glowing dot with the tip of your wand, follow the line, and say the incantation aloud. Three clean castings and the charm is yours.',
  ]);
  await teach(ctx, 'candelume', effects.candelume, stats);
  await ctx.say(Q, ['Lovely. Now something with a little lift to it. On the desk in front of you is a feather.']);
  await teach(ctx, 'driftaloft', effects.driftaloft, stats);

  await ctx.say(Q, [
    'Now a small test — without my chalk.',
    byMouse() ? 'Press the mouse button and hold it down. Draw the shape in one flowing motion. Then let go, and the spell is released.'
      : 'Hold your wand still for a moment. Draw the shape in one flowing motion. Then hold still again, and the spell is released.',
    'If the wand sputters, simply try again.',
  ]);
  await combo(ctx, ['candelume', 'driftaloft'], { effects, stats });
  await ctx.say(Q, ['Just so! Two more. That little chest on your desk is locked — let us fix that.']);
  await teach(ctx, 'ribbonundo', effects.ribbonundo, stats);
  await ctx.say(Q, ['And now, carefully: fire. Aim it at the brazier, not at me.']);
  await teach(ctx, 'hearthflare', effects.hearthflare, stats);
  await ctx.say(Q, ['A longer test. Three charms, one after another.']);
  await combo(ctx, ['ribbonundo', 'hearthflare', 'candelume'], { effects, stats });
  await ctx.say(Q, ['The brazier is still burning, I notice. Every student who learns fire must also learn water.']);
  await teach(ctx, 'thawsplash', effects.thawsplash, stats);

  await ctx.say(Q, [
    'Your end-of-term test. Three rounds of three charms.',
    'This time I shall only name them — and you will be racing my sand-timer. If you are truly stuck, the shape will come back to you after a couple of tries.',
  ]);
  const rounds = [['candelume', 'hearthflare', 'thawsplash'], ['driftaloft', 'ribbonundo', 'candelume'], ['hearthflare', 'thawsplash', 'driftaloft']];
  for (let r = 0; r < rounds.length; r++) {
    for (;;) {
      const ok = await combo(ctx, rounds[r], { hints: false, time: 40, effects, stats, title: `Round ${r + 1} of 3` });
      if (ok) break;
      stats.slips += 2;
      givePoints(-5, 'the sand ran out');
      await ctx.say(Q, ['The sand has run out! No matter — the same three again.']);
    }
    if (r < rounds.length - 1) banner('Round passed', 1500);
  }
  const pct = clamp(100 - stats.slips * 3, 45, 100);
  save.data.grades.charms = Math.max(save.data.grades.charms || 0, pct);
  save.data.done.charms = true; save.store();
  sfx.fanfare();
  classAward('charms', pct, { label: 'Charms' });
  await ctx.say(Q, [`Charms: passed — ${gradeOf(pct)}. Five charms to your name. Professor Nettlewort is expecting you in the dungeons.`]);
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

// One brew. Resolves with the quality (0-100).
export function brew(ctx, st, rec, { strict = false } = {}) {
  return new Promise(resolve => {
    const steps = rec.steps, BASE = 0x33403f;
    let si = 0, count = 0, quality = 100, finished = false;
    let held = null, hover = null, hoverT = 0, pourT = 0, left = false, acc = 0, prevAng = null, age = 0, justPut = null;
    st.reset();

    const lis = steps.map(s => el('li', { html: stepHTML(s) + (s.t === 'cast' && !strict ? `<span class="step-medal">${medallion(s.spell, 46)}</span>` : '') + '<em class="cnt"></em>' }));
    const qfill = el('i');
    const card = el('aside', { class: 'recipe panel parchment' },
      el('h3', { text: rec.name }), el('p', { class: 'use', text: rec.use }),
      el('ol', { class: 'steps' }, lis),
      el('div', { class: 'q-row' }, el('span', { text: 'Quality' }), el('div', { class: 'quality' }, qfill)));
    const labels = st.bottles.map(b => el('div', { class: 'ing-label', text: ING[b.id].name }));
    const spoonLabel = el('div', { class: 'ing-label spoon', text: 'Spoon' });
    const help = el('div', { class: 'brew-help' });
    const root = el('div', { class: 'brew' }, card, labels, spoonLabel, help);
    ctx.ui.append(root);

    const cur = () => steps[si];
    function refresh() {
      lis.forEach((li, i) => { li.classList.toggle('done', i < si); li.classList.toggle('now', i === si); });
      const s = cur();
      lis.forEach((li, i) => { li.querySelector('.cnt').textContent = i === si && s && s.t !== 'cast' && count ? ` ${count}/${s.n}` : ''; });
      qfill.style.width = quality + '%'; qfill.classList.toggle('poor', quality < 60);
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
      await ctx.wait(1.2);
      offU(); offD(); root.remove();
      resolve(quality);
    }

    const caster = makeCaster(ctx, {
      allowed: ['hearthflare', 'thawsplash'],
      onCast(id) {
        if (finished) return;
        const s = cur(), lit = id === 'hearthflare';
        st.setFire(lit);
        const p = world.project(st.cauldron.pos); fx.sparkle(p.x, p.y, { n: 24, color: SPELLS[id].color, grav: lit ? -60 : 120 });
        if (s.t === 'cast' && s.spell === id) advance();
        else mistake(lit ? 'Too soon for fire — the potion scorches.' : 'The recipe did not ask for water yet.');
      },
    });

    function pour(b) {
      const s = cur();
      st.drip(b.group.position, b.color); sfx.plop();
      st.setColor(mix(mix(BASE, rec.color, si / steps.length), b.color, .35));
      if (s.t === 'add' && s.ing === b.id) { count++; refresh(); if (count >= s.n) advance(); }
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
      st.bottles.forEach((b, i) => { const p = world.project(b.home.clone().add(V(0, -.07, 0))); labels[i].style.left = p.x + 'px'; labels[i].style.top = p.y + 'px'; });
      const sp = world.project(st.spoon.rest.clone().add(V(0, -.06, .16)));
      spoonLabel.style.left = sp.x + 'px'; spoonLabel.style.top = sp.y + 'px';
      if (finished) return;
      caster.active = !held && cur().t === 'cast';
      help.textContent = held ? (held.type === 'bottle' ? 'Carry it over the cauldron to pour · lift it back to the shelf to put it down' : 'Circle your wand around the cauldron to stir · touch the table by the spoon rest to let go')
        : cur().t === 'cast' && strict ? `Cast ${SPELLS[cur().spell].name}`
          : cur().t === 'cast' ? `Draw the shape for ${SPELLS[cur().spell].name} — ${byMouse() ? 'hold the mouse button down, draw, let go' : 'hold still, draw, hold still'}` : 'Hold your wand over a bottle or the spoon to pick it up';
      if (!wand.visible) return;

      if (!held) {
        let h = null;
        for (const b of st.bottles) { const p = world.project(b.home.clone().add(V(0, .16, 0))); if (Math.hypot(cx - p.x, cy - p.y) < H * .065) h = { type: 'bottle', b }; }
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
  const st = world.set('dungeon', { ingredients: Object.entries(ING).map(([id, v]) => ({ id, color: v.color })) });
  const N = 'Professor Nettlewort';
  await ctx.say(N, [
    'Sit. Do not touch anything yet.',
    'Potion-making has no patience for flourishes. You will follow the recipe on the card — in order — or you will start again.',
    'To pick up a bottle, hold your wand over it. Carry it above the cauldron and it pours one measure, then another, until you lift it away. Put it back on the shelf when you are done.',
    'To stir, pick up the spoon and circle your wand around the cauldron. The right way round, the right number of times.',
    'When the recipe calls for fire or water, you already know the charms.',
  ]);
  let total = 0;
  for (const rec of RECIPES) {
    await ctx.say(N, [`${rec.name}. ${rec.use} Begin.`]);
    let q = 0;
    for (;;) {
      q = await brew(ctx, st, rec);
      if (q >= 60) break;
      givePoints(-5, 'a spoiled potion');
      await ctx.say(N, [`${q}% — that is not a ${rec.name}, that is soup. Empty the cauldron and begin again.`]);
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
  await ctx.say(N, [`Potions: passed — ${gradeOf(pct)}. Keep those bottles close. You will want them when someone starts throwing hexes at you.`]);
  ctx.go('hub');
}

// ====================================================================
// Duelling and Defence
// ====================================================================
export const satchel = generous => ({ healing: doses('healing', generous), focus: doses('focus', generous), thunder: doses('thunder', generous) });
export const knownSpells = extra => [...new Set([...save.data.spells, ...extra])];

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
    'The hints will stay on for this duel. They will not be there in your examination.',
  ]);
  results.push(await duelUntilWon(ctx, I, { ...base, staggerDur: 2.9, oppName: 'Ironwood’s wand · third duel', oppHP: 110, phases: [{ below: 1, windup: 3.0, gap: [1.8, 2.9], attacks: { bolt: 4, fire: 2, dark: 2, lock: 1.5, rubble: 2 }, shieldChance: .22 }] },
    ['Read the glow, then answer it. Hex — shield. Fire — water. Shadow — light. Seal — unlock. Stone — lift. Again.']));

  const avgHp = results.reduce((s, r) => s + r.hp, 0) / results.length, losses = results.reduce((s, r) => s + r.losses, 0);
  const pct = clamp(Math.round(55 + avgHp * .5 - losses * 6 - stats.slips * 2), 45, 100);
  save.data.grades.dada = Math.max(save.data.grades.dada || 0, pct);
  save.data.done.dada = true; save.store();
  sfx.fanfare();
  classAward('dada', pct, { label: 'Defence' });
  await ctx.say(I, [`Three duels won. Duelling and Defence: passed — ${gradeOf(pct)}.`, 'You are ready to sit your C.R.O.W. Examiner Vane does not give hints, and does not go easy. Brew well, block early, and bow properly.']);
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
      const again = await choice(ctx, { title: 'Not this time', html: '<p>Examiner Vane lowers her wand. “You may resit — most do.”</p><p class="fine">Tip: block first, strike in the gaps, and save Unmitten for when her wand is staggered.</p>', options: ['Resit the exam', 'Back to the Great Hall'] });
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
