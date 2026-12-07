// The cauldron: the Potions-class brewing game, on its own so any scene can use it (the class, the Brew bench
// after you pass, the finale's cauldron). Same interaction everywhere: hover-hold a jar or the spoon to pick it up,
// pour over the cauldron, stir by circling it, cast Hearthflare / Thawsplash for the fire steps.
//
//   const st = world.set('dungeon', { ingredients: SHELF.map(id => ({ id, color: ING[id].color })) });
//   const q = await brew(ctx, st, RECIPES[0], opts);   // quality 0-100, or -1 if a shared clock ran out
//
//   opts: strict (card names charms, no shapes) · summon (jars on the high shelf: Hithercall / Driftaloft)
//         book {pages,at} (steps only in a book) · clock {left} (shared sand-glass) · blind (no card: from memory)
//   RECIPES   [{ id, name, color, use, steps:[{t:'cast',spell}|{t:'add',ing,n}|{t:'stir',dir:±1,n}] }]
//   SHELF     ingredient ids on the first-year shelf; ING their names and colours
//   stepHTML  one step as card HTML · highShelf(st, on) lifts the jars out of reach
//   bottle(id, q, {doses}) puts a finished potion in the satchel (shows the potion card) — see satchel.js
import { ING } from './ingredients.js';
import { el, clamp } from './core.js';
import { fx } from './fx.js';
import { world, tween } from './world.js';
import { wand } from './tracker.js';
import { sfx } from './sfx.js';
import { SPELLS, medallion } from './gestures.js';
import { banner, makeCaster, byMouse } from './ui.js';
import { POTIONS } from './duel.js';
import { flaskImg } from './flasks.js';
export { ING };
const V = world.V;

export const SHELF = Object.keys(ING);  // the first-year shelf (Advanced Potions adds brewed tinctures to ING later)
export const RECIPES = [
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
export const stepHTML = s => s.t === 'add' ? `Add <b>${s.n}</b> measure${s.n > 1 ? 's' : ''} of <b>${ING[s.ing].name}</b>`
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
//   blind    no card of steps at all: the brew is made from memory (the finale's cauldron)
//   free     an experiment: no recipe, nothing is a mistake. The card keeps count of what has gone in, and it
//            resolves with the pot, { adds: { ing: measures }, cw, ccw, fire }, when it is bottled (brews.js judge()
//            says what it is), or null if it is tipped out. rec only needs a name (and a colour) here.
export function brew(ctx, st, rec, { strict = false, summon = false, book = null, clock = null, blind = false, free = false } = {}) {
  return new Promise(resolve => {
    const steps = free ? [] : rec.steps, BASE = 0x33403f;
    let si = 0, count = 0, quality = 100, finished = false;
    const pot = { adds: {}, cw: 0, ccw: 0, fire: 0 }; let tipped = false, potColor = BASE;   // free: what has gone in
    let held = null, hover = null, hoverT = 0, pourT = 0, left = false, acc = 0, prevAng = null, age = 0, justPut = null;
    let landed = null, bookOpen = false, timedOut = false;
    st.reset();
    if (summon) highShelf(st, true);

    const lis = steps.map(s => el('li', { html: stepHTML(s) + (s.t === 'cast' && !strict ? `<span class="step-medal">${medallion(s.spell, 46)}</span>` : '') + '<em class="cnt"></em>' }));
    const qfill = el('i');
    const stepNo = el('p', { class: 'step-no' }), sand = el('p', { class: 'sand' });
    const bookBtn = book ? el('button', { class: 'btn small book-btn', 'data-wand': true, text: 'Open the book', onclick: () => toggleBook() }) : null;
    const tally = el('ul', { class: 'steps pot-tally' });
    const freeBar = free ? el('div', { class: 'pot-bar' },
      el('button', { class: 'btn small', 'data-wand': true, text: 'Bottle it', onclick: () => { if (!finished && Object.keys(pot.adds).length) finish(); else banner('Nothing in the pot yet: pour something in first.', 2000); } }),
      el('button', { class: 'btn ghost small', 'data-wand': true, text: 'Tip it out', onclick: () => { if (!finished) { tipped = true; finish(); } } })) : null;
    const card = free ? el('aside', { class: 'recipe panel parchment free' },
      el('h3', { class: 'rc-title' }, el('span', { text: rec.name })),
      el('p', { class: 'use', text: rec.use || 'No recipe: anything you like, in any order. Bottle it when you think it is ready.' }),
      tally, freeBar)
      : el('aside', { class: 'recipe panel parchment' + (book ? ' in-book' : '') },
      el('h3', { class: 'rc-title', html: (POTIONS[rec.id] ? flaskImg(rec.id, 40, { cls: 'rc-flask' }) : '') }, el('span', { text: rec.name })),
      el('p', { class: 'use', text: blind ? 'From memory, or from your book (B).' : book ? 'The recipe is in your potions book.' : rec.use }),
      book || blind ? stepNo : el('ol', { class: 'steps' }, lis),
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
      if (free) {
        const rows = Object.entries(pot.adds).map(([i, n]) => el('li', { html: `<b>${n}</b> measure${n > 1 ? 's' : ''} of <b>${ING[i].name}</b>` }));
        if (pot.cw) rows.push(el('li', { html: `Stirred <b>clockwise ↻</b> ${pot.cw} time${pot.cw > 1 ? 's' : ''}` }));
        if (pot.ccw) rows.push(el('li', { html: `Stirred <b>anticlockwise ↺</b> ${pot.ccw} time${pot.ccw > 1 ? 's' : ''}` }));
        if (pot.fire) rows.push(el('li', { html: 'The fire is <b>lit</b>' }));
        tally.replaceChildren(...(rows.length ? rows : [el('li', { class: 'none', text: 'The pot is empty.' })]));
        return;
      }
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
      if (!best || bd > fx.H * .15) { banner('Begin the Advenio on the jar you want.', 2000); sfx.fizz(); return; }
      if (landed) sendHome(landed);
      landed = best;
      const b = best, from = b.group.position.clone();
      tween(.6, k => { b.group.position.lerpVectors(from, LAND, k); b.group.position.y += Math.sin(k * Math.PI) * .3; });
      const p = world.project(from); fx.sparkle(p.x, p.y, { n: 22, color: SPELLS.hithercall.color, speed: 120 }); sfx.chime();
    }
    // Driftaloft: the jar on the bench floats up and follows the wand while the charm holds
    function lift() {
      if (!landed) { banner('Nothing to lift. Call a jar down with Advenio first.', 2200); sfx.fizz(); return; }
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
      resolve(free ? (tipped ? null : pot) : timedOut ? -1 : quality);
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
        if (free) { pot.fire = lit ? 1 : 0; sfx.chime(); refresh(); return; }
        if (s.t === 'cast' && s.spell === id) advance();
        else mistake(lit ? 'Too soon for fire — the potion scorches.' : 'The recipe did not ask for water yet.');
      },
    };
    const caster = makeCaster(ctx, casting);

    if (location.hostname === 'localhost') window.__brew = { cast: (id, pts) => casting.onCast(id, { pts: pts || [[0, 0]] }), st, get landed() { return landed; }, get held() { return held; }, get si() { return si; }, get quality() { return quality; }, pour: b => pour(b), stir: d => stirred(d), get pot() { return pot; }, toggleBook };
    function pour(b) {
      if (free) {
        st.drip(b.group.position, b.color); sfx.plop();
        pot.adds[b.id] = (pot.adds[b.id] || 0) + 1;
        potColor = mix(potColor, b.color, .4); st.setColor(potColor);
        refresh(); return;
      }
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
      if (free) { if (dir > 0) pot.cw++; else pot.ccw++; const p = cauldronXY(); fx.sparkle(p.x, p.y, { n: 10, color: '#' + potColor.toString(16).padStart(6, '0'), grav: -40 }); refresh(); return; }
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
      caster.active = !held && !bookOpen && (free || summon || cur().t === 'cast');
      const s0 = free ? { t: 'free' } : cur();
      help.textContent = bookOpen ? 'Close the book to carry on brewing (B)'
        : held && held.float != null ? `Driftaloft holds for ${Math.ceil(held.float)} more second${Math.ceil(held.float) === 1 ? '' : 's'} · float the jar over the cauldron to pour`
        : held ? (held.type === 'bottle' ? 'Carry it over the cauldron to pour · lift it back to the shelf to put it down' : 'Circle your wand around the cauldron to stir · touch the table by the spoon rest to let go')
        : s0.t === 'cast' && strict ? `Cast ${SPELLS[s0.spell].name}`
          : s0.t === 'cast' ? `Draw the shape for ${SPELLS[s0.spell].name} — ${byMouse() ? 'hold the mouse button down, draw, let go' : 'hold still, draw, hold still'}`
          : summon && landed ? `Cast Driftaloft to lift the ${ING[landed.id].name}${book ? ' · B opens the book' : ''}`
          : summon ? `Begin an Advenio on a jar on the high shelf to call it down · or take the spoon${book ? ' · B opens the book' : ''}`
          : free ? `Hold your wand over a jar or the spoon to pick it up · draw Hearthflare or Thawsplash for the fire`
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
