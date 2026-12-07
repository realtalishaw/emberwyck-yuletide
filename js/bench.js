// The Potions bench: once the Potions class is passed, Professor Nettlewort's cauldron is yours (the Potions seal
// on the grounds, "Brew more potions"). A potion drunk in a duel is gone, so this is where more are made.
// The game is the class's own (js/cauldron.js): brew a recipe from your book, with its card, or experiment, with no
// card at all: anything in, in any order, judged when it is bottled (js/brews.js). A class recipe found by
// experiment still bottles; a potion no class teaches is written into your book. Everything goes into your satchel.
import { save } from './core.js';
import { world } from './world.js';
import { fx } from './fx.js';
import { sfx } from './sfx.js';
import { hudTitle, setBackdrop, banner, choice, flashVignette } from './ui.js';
import { line as say } from './nettlewort.js';
import { brew, RECIPES, SHELF, ING } from './cauldron.js';
import { judge, DISCOVERIES } from './brews.js';
import { holdWhileReading } from './spellbook.js';
import { inv, bottle, addPotion, learned } from './satchel.js';
import { givePoints } from './school.js';
import { flaskImg } from './flasks.js';

const N = 'Professor Nettlewort';
const EXPERIMENT = { id: 'experiment', name: 'Your own brew', color: 0x8a7fb0 };

async function brewbench(ctx) {
  setBackdrop(''); hudTitle('Potions · The Brew Bench');
  const d = save.data;
  if (!d.done.potions) { ctx.go('potions'); return; }
  const st = world.set('dungeon', { ingredients: SHELF.map(id => ({ id, color: ING[id].color })) });
  holdWhileReading(ctx);
  inv();
  await ctx.say(N, [say('bench-hello')]);
  let explained = false;
  while (ctx.alive) {
    const s = inv(), known = RECIPES.filter(r => (d.brews[r.id] || 0) > 0);
    const opts = [...known.map(r => r.name), 'Experiment', 'Back to the grounds'];
    const i = await choice(ctx, {
      title: 'What will you brew?', cls: 'bench-pick',
      html: `<div class="bench-recipes">${known.map(r => `<div class="bench-rec">${flaskImg(r.id, 54)}<b>${r.name}</b><span>×${s[r.id] || 0} in your satchel</span></div>`).join('')}</div>`
        + '<p class="fine">A recipe from your book: the card shows the steps, as in class. Or experiment: no card, anything you like. A fine brew (85% or more) fills two flasks.</p>',
      options: opts,
    });
    if (!ctx.alive || i === opts.length - 1) break;
    if (i < known.length) {                     // from the book
      const rec = known[i];
      const q = await brew(ctx, st, rec);
      if (!ctx.alive) return;
      if (q < 60) { sfx.fizz(); await ctx.say(N, [`${Math.max(0, q)}%.`, say('soup')]); continue; }
      d.brews[rec.id] = Math.max(d.brews[rec.id] || 0, q); save.store();
      sfx.success();
      await bottle(ctx, rec.id, q, { n: q >= 85 ? 2 : 1, first: false });
      continue;
    }
    // an experiment
    if (!explained) { explained = true; await ctx.say(N, [say('bench-exp')]); }
    const pot = await brew(ctx, st, EXPERIMENT, { free: true });
    if (!ctx.alive) return;
    if (!pot) { banner('You tip the pot out. Clean, and ready for another go.', 2200); continue; }
    const r = judge(pot), c = world.project(st.cauldron.top);
    st.setFire(false); st.reset();
    if (r.kind === 'boom') {
      sfx.boom?.(); flashVignette('hurt');
      for (let k = 0; k < 3; k++) setTimeout(() => fx.sparkle(c.x, c.y, { n: 90, color: k % 2 ? '#ffd24a' : '#ff6a2a', speed: 520 + k * 120, life: 1.2, size: 3 }), k * 90);
      banner('BOOM! Ember Cinnamon and Winter Honey do not go in one pot.', 3600);
      await ctx.say(N, [say('bench-boom')]);
    } else if (r.kind === 'ice') {
      sfx.freeze?.(); fx.sparkle(c.x, c.y, { n: 70, color: '#cfeaff', speed: 300, life: 1.4 });
      banner('Too much Frostmint, and nothing to warm it: the whole pot freezes solid.', 3600);
      await ctx.wait(1.6);
    } else if (r.kind === 'found') {
      const D = DISCOVERIES[r.id], list = d.discovered = Array.isArray(d.discovered) ? d.discovered : [];
      const first = !list.includes(r.id);
      if (first) { list.push(r.id); givePoints(10, 'a potion of your own'); }
      addPotion(r.id, 1);
      sfx.success(); fx.sparkle(c.x, c.y, { n: 70, color: D.color, speed: 300 });
      if (first) await ctx.say(N, [say('bench-found')]);
      await learned(ctx, { found: r.id, first });
    } else if (r.kind === 'recipe') {
      const rec = RECIPES.find(x => x.id === r.id);
      sfx.success(); fx.sparkle(c.x, c.y, { n: 60, color: '#' + rec.color.toString(16).padStart(6, '0'), speed: 260 });
      banner(`${rec.name}, made without the card${r.q < 100 ? ` (${r.q}%: a measure or a stir out)` : ''}.`, 3200);
      await bottle(ctx, rec.id, r.q, { n: 1, first: false });
    } else {
      sfx.fizz(); fx.sparkle(c.x, c.y, { n: 24, color: '#8a8a7a', speed: 120, grav: 80 });
      banner(r.kind === 'empty' ? 'Nothing went in.' : r.kind === 'over' ? 'Too much in the pot: it boils over into a grey sludge.' : 'A grey sludge. Not a potion anyone knows.', 3200);
      await ctx.say(N, [say('bench-sludge')]);
    }
  }
  if (ctx.alive) ctx.go('hub');
}

export const scenes = { brewbench };
