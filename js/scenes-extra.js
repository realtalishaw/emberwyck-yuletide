// Beyond the first-year timetable: Flying, the broom sport (Galehoop), the three advanced classes,
// and the Duelling Club.
import { el, save, clamp, gradeOf, rand, pick } from './core.js';
import { fx } from './fx.js';
import { world, tween } from './world.js';
import { wand } from './tracker.js';
import { sfx } from './sfx.js';
import { CHARMS } from './gestures.js';
import { hudTitle, setBackdrop, banner, choice, reach } from './ui.js';
import { runDuel, bow } from './duel.js';
import { combo, brew, ING, charmEffects, satchel, knownSpells, duelUntilWon } from './scenes-class.js';
import { HOUSES, HOUSE_IDS, houseOf, givePoints, classAward } from './school.js';
import { fly, startSteering, ringCourse, squallsFor, lane } from './flight.js';

const hexOf = css => parseInt(css.slice(1), 16);

// ====================================================================
// Flying
// ====================================================================
function openPitch(ctx, rivalId) {
  const h = houseOf() || HOUSES.emberhart;
  const st = world.set('pitch', { color: hexOf(h.color), rival: rivalId ? hexOf(HOUSES[rivalId].color) : 0x6f7fa8 });
  fx.showCursor = false;                                   // the broom itself shows where you are pointing
  ctx.cleanups.push(() => { fx.showCursor = true; });
  startSteering(ctx, st);
  return st;
}
// A line of text at the top of the pitch.
function pitchHud(ctx) {
  const big = el('b'), small = el('span');
  const e = el('div', { class: 'fly-hud', hidden: true }, big, small);
  ctx.ui.append(e);
  return { set(a, b = '') { big.textContent = a; small.textContent = b; e.hidden = !a; }, remove() { e.remove(); } };
}

async function flying(ctx) {
  setBackdrop(''); hudTitle('Flying · Coach Gale');
  const st = openPitch(ctx), d = save.data, G = 'Coach Gale';
  const hud = pitchHud(ctx);
  const how = wand.mode === 'mouse' ? 'your pointer' : wand.style === 'finger' ? 'your finger' : 'your wand';

  // the broom starts on the grass
  st.flying = false; st.speed = 0;
  const GROUND = [0, .55, st.PLANE - 9];                   // a little way off, where the grass is in view
  st.rider.position.set(...GROUND);
  await ctx.say(G, [
    'Right, you lot — out on the snow, and mind the drifts. A broom is not a wand. It does not care how clever you are. It cares whether you mean it.',
    'Hold your hand over your broom, and say “UP!” as though there were no question of it staying down.',
  ]);
  const p0 = world.project(st.rider.position);
  await reach(ctx, p0.x / fx.W, clamp(p0.y / fx.H - .05, .1, .86), { label: 'Up!', hold: .7, color: '#ffe08a' });
  sfx.cast();
  await tween(1.6, k => { st.rider.position.set(0, GROUND[1] + k * 3.6, GROUND[2] + k * 9); st.rider.rotation.z = Math.sin(k * 9) * .12 * (1 - k); });
  st.flying = true;
  await ctx.say(G, [
    `There. Now: the broom goes where ${how} points. Nothing else to it — no pedals, no reins.`,
    'First, the hardest thing in flying, which is staying still. Keep your broom inside the ring until I say so.',
  ]);

  // 1. hover: stay inside a drifting ring
  {
    const ring = st.make.ring(0xffd76a, 1.5); let inside = 0, t = 0;
    hud.set('Hover', 'Stay inside the ring');
    await new Promise(res => {
      const off = ctx.onUpdate(dt => {
        t += dt;
        const L = lane(st);
        ring.position.set(L.cx + Math.sin(t * .7) * L.w * .5, L.cy + Math.sin(t * 1.1) * L.h * .45, st.PLANE);
        const ok = wand.visible && Math.hypot(st.rider.position.x - ring.position.x, st.rider.position.y - ring.position.y) < 1.4;
        inside = ok ? inside + dt : Math.max(0, inside - dt * .6);
        ring.userData.t.material.color.set(ok ? 0x8dff9a : 0xffd76a);
        hud.set('Hover', `Steady… ${Math.min(4, inside).toFixed(1)} of 4.0 seconds`);
        if (inside >= 4) { off(); res(); }
      });
    });
    st.free(ring); sfx.chime();
  }
  await ctx.say(G, ['Good hands. Now we move. The pitch will come to you — put your broom through each ring as it arrives. Miss one and nothing terrible happens, except to your marks.']);

  const lap = async (title, items, opts) => {
    const total = items.filter(i => i.type === 'ring').length;
    hud.set(title, `Rings 0 of ${total}`);
    const r = await fly(ctx, st, items, { ...opts, onEvent: (kind, s) => hud.set(title, `Rings ${s.rings} of ${total}` + (s.hits ? ` · squalls hit ${s.hits}` : '')) });
    st.speed = 6;
    return r;
  };
  // 2. a gentle first lap
  const first = await lap('First lap', ringCourse(8, { gap: 2.1, wild: .45 }), { speed: 12 });
  await ctx.say(G, [
    first.rings >= 6 ? `${first.rings} of 8. You have done this before, or you are a natural. Either will do.` : `${first.rings} of 8. Look where the ring will be, not where it is. It gets easier.`,
    'Now the weather. Those dark puffs are squalls — the groundskeeper’s idea of a joke. Fly into one and you will know about it. Go round.',
  ]);
  // 3. rings and squalls
  const c2 = ringCourse(10, { gap: 1.9, wild: .6 });
  await lap('Second lap', [...c2, ...squallsFor(c2, 3)], { speed: 15 });
  await ctx.say(G, ['Last one, and it counts. Faster, tighter, and the squalls will not sit still. Six rings in ten to pass.']);
  // 4. the test
  let res;
  for (;;) {
    const c3 = ringCourse(14, { gap: 1.5, wild: .8 });
    res = await lap('Flying test', [...c3, ...squallsFor(c3, 3, .25)], { speed: 19 });
    if (res.rings / res.total >= .6) break;
    givePoints(-5, 'a failed flying test');
    await ctx.say(G, [`${res.rings} of ${res.total}. Not enough. Shake it off, get back on. Again.`]);
  }
  hud.remove();
  const pct = clamp(Math.round(res.rings / res.total * 100) - res.hits * 4, 45, 100);
  d.grades.flying = Math.max(d.grades.flying || 0, pct);
  d.done.flying = true; save.store();
  sfx.fanfare();
  classAward('flying', pct, { label: 'Flying' });
  await ctx.say(G, [
    `Flying: passed — ${gradeOf(pct)}. ${res.rings} rings of ${res.total}.`,
    'You are cleared to fly for your house. Galehoop practice is on the timetable now — sparks, squalls, three hoops and a keeper. Come and find me when you want a match.',
  ]);
  ctx.go('hub');
}

// ====================================================================
// Galehoop — the school's broom sport
// ====================================================================
// One "flight" down the pitch: gather sparks, dodge squalls, then carry what you hold through a hoop.
function gameRun(n, { comet = false, sway = .2 } = {}) {
  const items = [];
  let u = 0, v = 0, t = 2.6;
  for (let i = 0; i < n; i++) {
    u = clamp(u + rand(-.8, .8), -1, 1); v = clamp(v + rand(-.6, .6), -.9, 1);
    items.push({ t, type: 'spark', u, v });
    if (i % 2 === 1) items.push({ t: t + .65, type: 'squall', u: clamp(u + (u > 0 ? -.85 : .85), -1, 1), v, sway });
    t += 1.45;
  }
  if (comet) items.push({ t: 4, type: 'comet', dur: 7 });
  items.push({ t: t + 2.2, type: 'gate' });
  return items;
}

async function galehoop(ctx) {
  const d = save.data, mine = houseOf() || HOUSES.emberhart;
  const rivalId = pick(HOUSE_IDS.filter(id => id !== d.house)), rival = HOUSES[rivalId];
  setBackdrop(''); hudTitle(`Galehoop · ${mine.name} v ${rival.name}`);
  const st = openPitch(ctx, rivalId), G = 'Coach Gale';
  const hud = pitchHud(ctx);
  const level = Math.min(3, Math.floor(d.club.matchWins / 2));            // the other houses get better as you win
  st.speed = 6;
  if (!d.club.matches) {
    await ctx.say(G, [
      'Galehoop. Listen, because I only explain it once a year.',
      'Sparks are let loose over the pitch. Fly into one and it is yours to carry. Carry them down the pitch and through any of the three hoops, and each one is ten points for your house’s side.',
      'Between you and the hoops is the other side’s keeper, who will go wherever you look like going. So do not look like going there until the last moment.',
      'Squalls knock every spark out of your hands. And once or twice a match the comet comes out — stay on it for a moment and it is thirty points on the spot.',
      'Three flights down the pitch. Most points wins.',
    ]);
  } else await ctx.say(G, [`${mine.name} against ${rival.name}. Three flights. Sparks through the hoops, mind the keeper, catch the comet if it shows.`]);

  let us = 0, them = 0;
  const FLIGHTS = 3;
  for (let f = 0; f < FLIGHTS; f++) {
    const show = s => hud.set(`${mine.name} ${us}  ·  ${them} ${rival.name}`, `Flight ${f + 1} of ${FLIGHTS} · carrying ${'✦'.repeat(Math.min(8, s ? s.carried : 0)) || 'nothing'}`);
    show(null);
    const r = await fly(ctx, st, gameRun(6 + f, { comet: f === 1 || (f === 2 && level >= 2), sway: .08 + level * .08 }), {
      speed: 16 + f * 1.5 + level * 1.5, keeper: 2.3 + level * .45,
      onEvent(kind, s, n) {
        if (kind === 'goal') us += n * 10;
        if (kind === 'comet') us += 30;
        show(s);
      },
    });
    st.speed = 6;
    // meanwhile, at the other end of the pitch…
    const theirs = 10 * Math.floor(rand(1, 3.2 + level * 1.1)) + (Math.random() < .12 + level * .05 ? 30 : 0);
    them += theirs;
    hud.set(`${mine.name} ${us}  ·  ${them} ${rival.name}`, f < FLIGHTS - 1 ? `${rival.name} put ${theirs} on the board at the other end` : 'Full time');
    banner(`${rival.name} score ${theirs} at the other end.`, 2200);
    void r;
    await ctx.wait(2.4);
  }
  d.club.matches++; d.club.best = Math.max(d.club.best || 0, us);
  const won = us > them, drew = us === them;
  if (won) d.club.matchWins++;
  save.store();
  if (won) { sfx.fanfare(); fx.sparkle(fx.W / 2, fx.H * .4, { n: 140, color: mine.color, speed: 460, life: 1.8 }); givePoints(us - them >= 40 ? 20 : 15, `a Galehoop win over ${rival.name}`); }
  else if (drew) givePoints(5, `a Galehoop draw with ${rival.name}`);
  else givePoints(-5, `a Galehoop loss to ${rival.name}`);
  hud.remove();
  const again = await choice(ctx, {
    title: won ? `${mine.name} win!` : drew ? 'A draw' : `${rival.name} win`, cls: 'small',
    html: `<table class="score"><tr><td>${mine.name}</td><td>${us}</td></tr><tr><td>${rival.name}</td><td>${them}</td></tr></table><p class="fine">${won ? 'The stands are on their feet.' : drew ? 'Honours even. Coach Gale calls it “a moral victory for the grass”.' : 'Feint late: point at one hoop, then dart to another just before you reach them.'}</p>`,
    options: ['Play another match', 'Back to the grounds'],
  });
  ctx.go(again === 0 ? 'galehoop' : 'hub');
}

// ====================================================================
// Advanced Charms — longer chains, no chalk, less sand
// ====================================================================
function chain(n) {
  const out = [];
  while (out.length < n) { const id = pick(CHARMS); if (id !== out[out.length - 1]) out.push(id); }
  return out;
}
async function advCharms(ctx) {
  setBackdrop(''); hudTitle('Advanced Charms · Professor Quillby');
  const st = world.set('classroom'), Q = 'Professor Quillby', stats = { slips: 0 }, effects = charmEffects(st, ctx, stats);
  await ctx.say(Q, [
    'Ah, my advanced group! Which is to say: the ones who did not set fire to the feather.',
    'No new shapes today. Instead, what separates a charm-caster from somebody waving a stick: fluency. Long chains, one charm straight into the next, against the sand.',
    'Four rounds. They get longer. I shall name each charm and nothing more — no chalk, and no reminders if a shape escapes you.',
  ]);
  const rounds = [[4, 44], [5, 48], [5, 40], [6, 44]];
  for (let r = 0; r < rounds.length; r++) {
    for (;;) {
      const ok = await combo(ctx, chain(rounds[r][0]), { hints: false, recall: false, time: rounds[r][1], effects, stats, title: `Advanced round ${r + 1} of ${rounds.length}` });
      if (ok) break;
      stats.slips += 3;
      givePoints(-5, 'the sand ran out');
      await ctx.say(Q, ['Sand’s out! A fresh chain, then — do keep up.']);
    }
    if (r < rounds.length - 1) banner('Round passed', 1500);
  }
  const pct = clamp(100 - stats.slips * 3, 40, 100);
  save.data.grades.advCharms = Math.max(save.data.grades.advCharms || 0, pct); save.store();
  sfx.fanfare();
  classAward('advCharms', pct, { max: 60, label: 'Advanced Charms' });
  await ctx.say(Q, [`Advanced Charms: ${gradeOf(pct)}. Twenty charms without a pause for breath — you will find duelling a good deal easier for it.`]);
  ctx.go('hub');
}

// ====================================================================
// Advanced Potions — master recipes; each one earns an extra dose
// ====================================================================
const MASTER = [
  {
    id: 'healing', name: 'Greater Peppermint Cocoa', color: 0xff5a78, use: 'Master recipe: one more dose of Healing in your satchel.',
    steps: [{ t: 'cast', spell: 'hearthflare' }, { t: 'add', ing: 'moondew', n: 3 }, { t: 'stir', dir: 1, n: 4 }, { t: 'add', ing: 'sunpetal', n: 2 }, { t: 'stir', dir: -1, n: 3 },
      { t: 'cast', spell: 'thawsplash' }, { t: 'add', ing: 'silverleaf', n: 1 }, { t: 'cast', spell: 'hearthflare' }, { t: 'stir', dir: 1, n: 2 }, { t: 'cast', spell: 'thawsplash' }],
  },
  {
    id: 'focus', name: 'Clearwater Gingerbread Tonic', color: 0x5af0e0, use: 'Master recipe: one more dose of Focus in your satchel.',
    steps: [{ t: 'cast', spell: 'hearthflare' }, { t: 'add', ing: 'silverleaf', n: 2 }, { t: 'add', ing: 'glimmer', n: 1 }, { t: 'stir', dir: 1, n: 3 }, { t: 'cast', spell: 'thawsplash' },
      { t: 'add', ing: 'moondew', n: 2 }, { t: 'stir', dir: -1, n: 4 }, { t: 'cast', spell: 'hearthflare' }, { t: 'add', ing: 'sunpetal', n: 1 }, { t: 'stir', dir: 1, n: 2 }, { t: 'cast', spell: 'thawsplash' }],
  },
  {
    id: 'thunder', name: 'Stormglass Thunderbrew', color: 0xffd65a, use: 'Master recipe: one more dose of Thunderbrew in your satchel.',
    steps: [{ t: 'add', ing: 'emberroot', n: 1 }, { t: 'cast', spell: 'hearthflare' }, { t: 'add', ing: 'bognettle', n: 2 }, { t: 'stir', dir: -1, n: 4 }, { t: 'add', ing: 'glimmer', n: 2 },
      { t: 'stir', dir: 1, n: 3 }, { t: 'add', ing: 'emberroot', n: 2 }, { t: 'cast', spell: 'thawsplash' }, { t: 'add', ing: 'moondew', n: 1 }, { t: 'stir', dir: -1, n: 2 }],
  },
];
async function advPotions(ctx) {
  setBackdrop(''); hudTitle('Advanced Potions · Professor Nettlewort');
  const st = world.set('dungeon', { ingredients: Object.entries(ING).map(([id, v]) => ({ id, color: v.color })) });
  const N = 'Professor Nettlewort', d = save.data;
  await ctx.say(N, [
    'So. You can follow a recipe. Half the school can follow a recipe.',
    'These are master recipes: twice the steps, fire lit and doused more than once, and far less forgiving. A mistake costs you more, and I will not bottle anything under seventy per cent.',
    'The card will tell you when to light the fire and when to put it out. It will not show you how. You know those charms, or you would not be in this room.',
    'Each one you brew properly is an extra dose in your satchel, for as long as you are at this school.',
  ]);
  let total = 0;
  for (const rec of MASTER) {
    await ctx.say(N, [`${rec.name}. ${rec.steps.length} steps. Begin.`]);
    let q = 0;
    for (;;) {
      q = await brew(ctx, st, rec, { strict: true });
      if (q >= 70) break;
      givePoints(-5, 'a spoiled master potion');
      await ctx.say(N, [`${q}%. I have scraped better off the bottom of a cauldron. Again, from the first step.`]);
    }
    d.master[rec.id] = true; d.brews[rec.id] = Math.max(d.brews[rec.id] || 0, q); save.store();
    total += q; sfx.success();
    await choice(ctx, {
      title: `${rec.name} — bottled`, cls: 'small',
      html: `<div class="vial" style="--c:#${rec.color.toString(16).padStart(6, '0')}"></div><p>Quality <b>${q}%</b>. One more dose for your satchel in every duel from now on.</p>`,
      options: ['Continue'],
    });
  }
  const pct = Math.round(total / MASTER.length);
  d.grades.advPotions = Math.max(d.grades.advPotions || 0, pct); save.store();
  sfx.fanfare();
  classAward('advPotions', pct, { max: 60, label: 'Advanced Potions' });
  await ctx.say(N, [`Advanced Potions: ${gradeOf(pct)}. Acceptable. Do not let it go to your head.`]);
  ctx.go('hub');
}

// ====================================================================
// Advanced Defence — no hints, and stunners come back off a shield
// ====================================================================
async function advDada(ctx) {
  setBackdrop(''); hudTitle('Advanced Defence · Professor Ironwood');
  world.set('hall');
  const I = 'Professor Ironwood';
  await ctx.say(I, [
    'Advanced Defence. I asked for you by name, so do not make me regret it.',
    'Two duels. No hints: you read the glow yourself, and your spell book stays shut — names only, no shapes. From the second duel, strike my shield with a stunner and you will get it straight back.',
    'You may bring your whole satchel.',
  ]);
  const base = { spells: knownSpells([]), hints: false, shapes: false, shieldDur: 2.1, staggerDur: 2.8, dmg: { bolt: 16, fire: 18, rubble: 24 } };
  const results = [];
  results.push(await duelUntilWon(ctx, I, {
    ...base, reflect: false, oppName: 'Ironwood’s wand · no hints', oppHP: 125,
    phases: [{ below: 1, windup: 2.9, gap: [1.7, 2.7], attacks: { bolt: 4, fire: 3, dark: 2, lock: 1.5 }, shieldChance: .2 }, { below: .5, windup: 2.7, gap: [1.5, 2.4], attacks: { bolt: 4, fire: 3, dark: 2, lock: 2, rubble: 2 }, shieldChance: .25, taunt: 'Ironwood stops holding back!' }],
  }, ['You are waiting to be told. Nobody is going to tell you. Red glow, shield. Orange, water. Again.']));
  await ctx.say(I, ['Better. Now properly — and mind my shield.']);
  results.push(await duelUntilWon(ctx, I, {
    ...base, reflect: true, staggerDur: 2.5, oppName: 'Ironwood’s wand · in earnest', oppHP: 155,
    phases: [{ below: 1, windup: 2.7, gap: [1.5, 2.4], attacks: { bolt: 5, fire: 3, dark: 2, lock: 2 }, shieldChance: .3 }, { below: .5, windup: 2.4, gap: [1.2, 2.1], attacks: { bolt: 4, fire: 3, dark: 2, lock: 2, rubble: 3 }, shieldChance: .32, taunt: 'Everything at once!' }],
  }, ['If my shield is up, do not feed it stunners. Wait, block, then strike. Again.']));
  const avgHp = results.reduce((s, r) => s + r.hp, 0) / results.length, losses = results.reduce((s, r) => s + r.losses, 0);
  const pct = clamp(Math.round(52 + avgHp * .55 - losses * 7), 40, 100);
  save.data.grades.advDada = Math.max(save.data.grades.advDada || 0, pct); save.store();
  sfx.fanfare();
  classAward('advDada', pct, { max: 60, label: 'Advanced Defence' });
  await ctx.say(I, [`Advanced Defence: ${gradeOf(pct)}. Examiner Vane will find you harder work than she expects. Good.`]);
  ctx.go('hub');
}

// ====================================================================
// The Duelling Club — practice bouts against a partner you choose
// ====================================================================
const PARTNERS = [
  { name: 'Pip Fernsby', about: 'a first-year, and nervous with it', points: 5,
    cfg: { oppHP: 70, hints: true, reflect: false, shieldDur: 2.3, staggerDur: 3.2, dmg: { bolt: 12, fire: 15, rubble: 18 }, phases: [{ below: 1, windup: 3.5, gap: [2.3, 3.4], attacks: { bolt: 4, fire: 1 }, shieldChance: .08 }] } },
  { name: 'Odalys Crane', about: 'a fifth-year prefect who does not lose often', points: 10,
    cfg: { oppHP: 115, hints: true, reflect: false, shieldDur: 2.2, staggerDur: 2.9, dmg: { bolt: 14, fire: 18, rubble: 22 }, phases: [{ below: 1, windup: 3.0, gap: [1.8, 2.8], attacks: { bolt: 4, fire: 2, dark: 2, lock: 1.5, rubble: 2 }, shieldChance: .22 }] } },
  { name: 'Captain Thorne', about: 'the club champion — no hints, and your stunners come back', points: 15,
    cfg: { oppHP: 150, hints: false, reflect: true, shieldDur: 2.0, staggerDur: 2.6, dmg: { bolt: 16, fire: 18, rubble: 24 }, phases: [{ below: 1, windup: 2.7, gap: [1.5, 2.4], attacks: { bolt: 5, fire: 3, dark: 2, lock: 2 }, shieldChance: .28 }, { below: .45, windup: 2.4, gap: [1.2, 2.1], attacks: { bolt: 4, fire: 3, dark: 2, lock: 2, rubble: 3 }, shieldChance: .3, taunt: 'The champion finds another gear!' }] } },
];
async function duelclub(ctx) {
  setBackdrop(''); hudTitle('Duelling Club');
  world.set('hall');
  const d = save.data;
  if (!d.club.duels) await ctx.say('Odalys Crane', [
    'New face! Welcome to Duelling Club. I’m Odalys — I keep the list.',
    'It is practice in here: lose and nobody takes a single point off you. Win, and your house gets a few. Pick a partner.',
  ]);
  for (;;) {
    const i = await choice(ctx, {
      title: 'Choose your partner',
      html: `<ul class="partners">${PARTNERS.map(p => `<li><b>${p.name}</b> — ${p.about}. <i>${p.points} house points for a win.</i></li>`).join('')}</ul><p class="fine">Bouts so far: ${d.club.duels} · won ${d.club.wins}</p>`,
      options: [...PARTNERS.map(p => p.name.split(' ')[0] === 'Captain' ? 'Thorne' : p.name.split(' ')[0]), 'Leave'],
      cls: 'wide',
    });
    if (i >= PARTNERS.length || !ctx.alive) { ctx.go('hub'); return; }
    const p = PARTNERS[i];
    await bow(ctx);
    const r = await runDuel(ctx, { ...p.cfg, oppName: `${p.name}’s wand`, spells: knownSpells([]), potions: satchel(true) });
    d.club.duels++; if (r.won) d.club.wins++;
    save.store();
    if (r.won) { sfx.fanfare(); givePoints(p.points, `beating ${p.name} at Duelling Club`); }
    await ctx.say(p.name, [r.won ? pick(['Good bout! I did not see that last one coming.', 'Well fought. Same time next week?', 'Hm. Again some time — I want that back.']) : pick(['Got you! Watch the glow a little earlier next time.', 'Close. Raise the shield just before it lands, not after.', 'Mine, I think. No points lost in here, remember.'])]);
  }
}

export const scenes = { flying, galehoop, advCharms, advPotions, advDada, duelclub };
