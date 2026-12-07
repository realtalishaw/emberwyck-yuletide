// To the castle, and the Sorting.
//
// After Alderwick's: the Winter Line carries the new student through the snow (a film rendered in Blender,
// blender/train.py), the castle rises across the frozen loch (the same 3D castle as the title, the camera
// gliding in) while Winter Majesty plays, and the great doors open on their own (blender/doors.py) onto the
// Great Hall, decked for Christmas (blender/hall.py). Above the great tree hangs the Lantern of Four Flames.
// The Headmaster names the four houses, the Lantern asks its questions, and then it goes dark, flickers
// through all four colours, and settles on one.
//
// Anything not yet rendered is skipped: without the hall the Sorting happens in front of the night castle.
import { el, save } from './core.js';
import { fx } from './fx.js';
import { world } from './world.js';
import { sfx } from './sfx.js';
import { hudTitle, setBackdrop, choice, voiceOver } from './ui.js';
import { film, play, picture, notes, cover, still, score, skipper, LOUD, SOFT, UNDER } from './films.js';
import { makeFlame } from './flame.js';
import { line, LINES } from './marrowmere.js';
import { HOUSES, HOUSE_IDS, crestSVG, classAward, CLASS_WORTH } from './school.js';

const SCHOOL = 'Emberwyck Academy', HM = 'Headmaster Marrowmere', GOLD = '#ffcf7a';
const KEY_HOUSE = Object.fromEntries(HOUSE_IDS.map(id => [HOUSES[id].key, id]));
const shuffled = list => list.map(v => [Math.random(), v]).sort((a, b) => a[0] - b[0]).map(p => p[1]);

// What the Great Hall needs, fetched while the castle is still on screen, so the doors can open the moment
// the journey ends (no gap, no hall flashing up before them): the plates, their notes and the doors' film.
let ahead = null;
function fetchHall() {
  return ahead || (ahead = {
    plates: Promise.all([picture('hall.webp', 'film-full hall-plate'), picture('hall-hush.webp', 'film-full hall-plate hush'), notes('hall.json')]),
    doors: film('doors', 'film film-full hall-doors'),
  });
}

// ---------- the journey ----------
async function journey(ctx) {
  setBackdrop('night'); world.night('shore'); world.stage?.place?.('shore');
  hudTitle('The Winter Line · to Emberwyck');
  const stage = el('div', { class: 'arrival journey' });
  const black = el('div', { class: 'journey-black' });
  stage.append(black);
  ctx.ui.append(stage);
  const skip = skipper(stage, 'Skip to the Great Hall');

  // the music: Winter Majesty again, up full for the ride
  if (!score.a || score.a.paused) score.load();
  const music = score.a;
  score.play(LOUD, 2.5); score.level(LOUD, 2.5);
  ctx.cleanups.push(() => setTimeout(() => { if (score.a === music && document.body.dataset.scene !== 'sorting') score.stop(2); }, 700));

  // the train, through the snow and out along the loch shore
  const train = await skip.race(film('train', 'film film-full'));
  if (!ctx.alive) return;
  if (train && !skip.done && !still()) {
    stage.insertBefore(train, black.nextSibling);
    train.addEventListener('playing', () => black.classList.add('gone'), { once: true });
    train.addEventListener('timeupdate', () => { if (train.duration - train.currentTime < 1.4) train.classList.add('fade-out', 'slow'); });
    await skip.race(play(train));
  }
  black.classList.add('gone');
  if (!ctx.alive) return;

  // the castle, rising across the frozen loch (and the hall's pictures and doors loading behind it)
  if (!skip.done) {
    fetchHall();
    world.stage?.view?.('arrive');
    const name = el('p', { class: 'castle-name', html: `<b>${SCHOOL}</b><span>The Yuletide Ball</span>` });
    stage.append(name);
    await skip.race(ctx.wait(1.2));
    name.classList.add('on');
    await skip.race(ctx.wait(still() ? 3.5 : 8.5));
    name.classList.remove('on');
    await skip.race(ctx.wait(.8));
  }
  if (!ctx.alive) return;
  // into the dark of the entrance hall: the screen dims slowly, and the great doors come up out of it
  const doors = !skip.done;
  if (doors) { stage.append(black); requestAnimationFrame(() => black.classList.remove('gone')); await ctx.wait(1.5); }
  if (!ctx.alive) return;
  ctx.go('sorting', { doors });
}

// ---------- the Lantern's questions ----------
// Six of these, in a different order each time, their answers shuffled. B Emberhart (bold), W Quillmoor
// (curious), K Hearthwell (kind), C Duskthorn (sharp).
const QUIZ = [
  { q: 'A snowball fight breaks out in the courtyard. You…', a: [['Charge the biggest snow fort, yelling', 'B'], ['Work out which snow packs best, then build the perfect snowball', 'W'], ['Make sure the smallest first-years have a fort too', 'K'], ['Enchant your snowballs to curve round corners', 'C']] },
  { q: 'Choose one treat from the Yuletide table.', a: [['A firecracker toffee that fizzes on your tongue', 'B'], ['A mince pie with a riddle baked inside', 'W'], ['A jug of spiced cocoa, enough to share', 'K'], ['The last golden truffle, before anyone else spots it', 'C']] },
  { q: 'A frost sprite has stolen your scarf and is flying off with it. You…', a: [['Chase it across the rooftops', 'B'], ['Follow it, to find out what a frost sprite wants with a scarf', 'W'], ['Let it keep the scarf. It looked cold', 'K'], ['Leave out a shinier scarf as bait', 'C']] },
  { q: 'You find a sealed letter addressed to nobody. You…', a: [['Open it on the spot', 'B'], ['Hold it up to a candle and read it through the envelope', 'W'], ['Pin it up where whoever lost it will see it', 'K'], ['Keep it. A letter to nobody might be worth something', 'C']] },
  { q: 'Pick a winter sky.', a: [['A storm, lightning over the snow', 'B'], ['A clear night, full of stars to name', 'W'], ['Soft snow at dusk, windows lighting up', 'K'], ['Fog, and the moon slipping in and out of it', 'C']] },
  { q: 'The Yuletide Ball is tonight and you have nothing to wear. You…', a: [['Wear your oldest robe, with total confidence', 'B'], ['Look up a charm that changes a robe’s colour', 'W'], ['Help your friends get ready first', 'K'], ['Trade favours for the finest cloak in the dormitory', 'C']] },
  { q: 'Halfway across the frozen loch, the ice creaks under your feet. You…', a: [['Run for the far shore', 'B'], ['Lie flat to spread your weight, the way you once read', 'W'], ['Shout a warning to the others behind you', 'K'], ['Freeze a path ahead of you with your wand', 'C']] },
  { q: 'Which creature would you want beside you on a long walk through the snow?', a: [['A stag with antlers like winter branches', 'B'], ['A grey heron that knows every path', 'W'], ['A white hare that keeps your hands warm', 'K'], ['A fox with a frost-tipped tail', 'C']] },
  { q: 'A locked door stands between you and a strange noise. You…', a: [['Shoulder it open and find out', 'B'], ['Listen first, and think', 'W'], ['Call out, in case someone needs help', 'K'], ['Find where the key is hidden', 'C']] },
  { q: 'What would you most like to find at the bottom of your trunk?', a: [['A map with unexplored corners', 'B'], ['A book that answers one question a day', 'W'], ['A letter from an old friend', 'K'], ['A coin that always finds its way back to you', 'C']] },
  { q: 'A classmate’s cauldron is about to boil over. You…', a: [['Leap in and grab the ladle', 'B'], ['Tell them exactly which step went wrong', 'W'], ['Help quietly, so nobody notices', 'K'], ['Swap cauldrons before the professor looks', 'C']] },
  { q: 'What is magic for?', a: [['Adventure', 'B'], ['Understanding', 'W'], ['Mending things', 'K'], ['Getting ahead', 'C']] },
];
const QUIPS = ['The flame leans closer…', 'The Lantern hums to itself.', 'A spark jumps from the glass.', 'The flame crackles, thinking.', 'Hm. Interesting.', 'The light flickers, as if amused.', 'The flame bends low, listening.'];

function runQuiz(ctx, { onAnswer } = {}) {
  return new Promise(res => {
    const score_ = { B: 0, W: 0, K: 0, C: 0 }, asks = shuffled(QUIZ).slice(0, 6), quips = shuffled(QUIPS);
    let i = 0, busy = false;
    const panel = el('div', { class: 'panel parchment quiz hall-quiz' });
    ctx.ui.append(panel);
    const show = () => {
      const item = asks[i];
      const quip = el('p', { class: 'quiz-quip' });
      panel.replaceChildren(
        el('p', { class: 'quiz-count', text: `The Lantern asks · ${i + 1} of ${asks.length}` }),
        el('h2', { text: item.q }),
        el('div', { class: 'quiz-answers' }, shuffled(item.a).map(([text, k]) => el('button', {
          class: 'btn answer', 'data-wand': true, text, onclick: async e => {
            if (busy) return;
            busy = true;
            sfx.click(); score_[k] += 1 + i * .01;          // later answers break ties
            e.currentTarget.classList.add('picked');
            quip.textContent = quips[i % quips.length]; quip.classList.add('on');
            await onAnswer?.(k);
            i++; busy = false;
            if (!ctx.alive) return;
            if (i >= asks.length) { panel.remove(); res(score_); } else show();
          },
        }))), quip);
      panel.classList.remove('turn'); void panel.offsetWidth; panel.classList.add('turn');
    };
    ctx.cleanups.push(() => panel.remove());
    show();
  });
}

// ---------- the Sorting, in the Great Hall ----------
// a flame without WebGL: the old drawn lantern, driven the same way
function cssFlame(i) {
  const now = { color: GOLD, power: 1 };
  return {
    get color() { return now.color; }, get power() { return now.power; },
    to({ color, power } = {}) { if (color) now.color = color; if (power !== undefined) now.power = power; i.style.setProperty('--f', now.color); i.style.opacity = Math.min(1, now.power); i.style.transform = `scale(${.4 + now.power * .7})`; },
    set(o) { this.to(o); }, tick() {},
  };
}

// The four house banners hanging from the hammer beams, laid over the plate exactly where Blender hung them
// (hall.json: each one's outline and the disc its emblem sits in). Three layers of shapes over each:
//   shade  darkens it, so it hangs unseen in the shadows until its house is named
//   glow   its house colour, screened over it, flaring as it lights and settling to a warm sheen
//   dress  a colour wash in YOUR house's colour, once you are sorted (it keeps the cloth's folds and light)
// and on each disc a crest that blazes up as it lights (and, dressed, shows your house's crest).
//   dim()        all four fall into shadow
//   light(id)    that house's banner lights, crest and all (no id: any still dark light together)
//   dress(id)    every banner turns to that house
const SVGNS = 'http://www.w3.org/2000/svg';
function hallBanners(ctx, hall, plate, N) {
  const ids = HOUSE_IDS.filter(id => N.banners[id]);
  const layer = cls => { const s = document.createElementNS(SVGNS, 'svg'); s.setAttribute('class', 'hall-banners ' + cls); s.setAttribute('aria-hidden', 'true'); hall.append(s); return s; };
  const dressL = layer('hb-dress'), shadeL = layer('hb-shade'), glowL = layer('hb-glow');
  const B = Object.fromEntries(ids.map(id => {
    const mk = (L, fill) => { const g = document.createElementNS(SVGNS, 'polygon'); g.setAttribute('fill', fill); L.append(g); return g; };
    const crest = el('div', { class: 'hb-crest', html: crestSVG(id, 120) });
    hall.append(crest);
    return [id, { dress: mk(dressL, HOUSES[id].color), shade: mk(shadeL, '#05040a'), glow: mk(glowL, HOUSES[id].color), crest, lit: true }];
  }));
  const place = () => {
    const r = hall.getBoundingClientRect();
    for (const L of [dressL, shadeL, glowL]) { L.setAttribute('width', r.width); L.setAttribute('height', r.height); L.setAttribute('viewBox', `0 0 ${r.width} ${r.height}`); }
    for (const id of ids) {
      const b = N.banners[id], o = B[id];
      const pts = b.poly.map(([x, y]) => { const [sx, sy] = cover(plate, N.size, x, y); return `${(sx - r.left).toFixed(1)},${(sy - r.top).toFixed(1)}`; }).join(' ');
      for (const g of [o.dress, o.shade, o.glow]) g.setAttribute('points', pts);
      const [cx, cy] = cover(plate, N.size, b.disc[0], b.disc[1]), [ex] = cover(plate, N.size, b.disc[0] + b.disc[2], b.disc[1]);
      const w = Math.max(16, (ex - cx) * 2 * 1.05);
      Object.assign(o.crest.style, { left: (cx - r.left - w / 2) + 'px', top: (cy - r.top - w * 1.105 / 2) + 'px', width: w + 'px' });
      o.at = [cx, cy]; o.size = w;
    }
  };
  place(); requestAnimationFrame(place);
  addEventListener('resize', place); ctx.cleanups.push(() => removeEventListener('resize', place));
  const light = id => {
    for (const k of id ? [id] : ids.filter(k => !B[k].lit)) {
      const o = B[k]; if (!o) continue;
      o.lit = true;
      o.shade.classList.remove('on');
      o.glow.classList.remove('flare'); void o.glow.getBoundingClientRect(); o.glow.classList.add('flare');
      o.crest.classList.remove('blaze'); void o.crest.offsetWidth; o.crest.classList.add('blaze');
      if (o.at) for (let i = 0; i < 3; i++) setTimeout(() => ctx.alive && fx.sparkle(o.at[0], o.at[1], { n: 22, speed: 120 + i * 70, life: 1.2, size: 2.2, grav: 30, color: i % 2 ? '#fff1c8' : HOUSES[k].color }), i * 120);
    }
  };
  return {
    dim() { for (const id of ids) { B[id].lit = false; B[id].shade.classList.add('on'); } },
    light,
    dress(own) {
      const h = HOUSES[own];
      ids.forEach((id, i) => setTimeout(() => {
        if (!ctx.alive) return;
        const o = B[id];
        o.shade.classList.remove('on');
        o.dress.setAttribute('fill', h.color); o.dress.classList.add('on');
        o.glow.setAttribute('fill', h.color); o.glow.classList.remove('flare'); void o.glow.getBoundingClientRect(); o.glow.classList.add('flare');
        o.crest.innerHTML = crestSVG(own, 120);
        o.crest.classList.remove('blaze'); void o.crest.offsetWidth; o.crest.classList.add('blaze', 'stay');
        if (o.at) fx.sparkle(o.at[0], o.at[1], { n: 30, speed: 200, life: 1.4, size: 2.4, grav: 30, color: h.color });
      }, 350 + i * 260));
    },
  };
}

async function sorting(ctx, p = {}) {
  setBackdrop('night'); hudTitle(`${SCHOOL} · The Great Hall`);
  const d = save.data;
  const stage = el('div', { class: 'arrival hall' });
  ctx.ui.append(stage);
  // coming in through the doors, the screen stays dark (as the journey left it) until they are ready to open
  const black = p.doors ? el('div', { class: 'journey-black hall-black' }) : null;
  if (black) stage.append(black);
  const got = fetchHall(); ahead = null;

  // the hall, in two lights: the feast, and the hush before a house is named
  const [normal, hush, n] = await got.plates;
  if (!ctx.alive) return;
  const hall = normal ? el('div', { class: 'hall-floor', 'data-light': 'normal' }, normal, hush || '') : null;
  const light = s => { if (hall) hall.dataset.light = s; };
  if (hall) { world.clear(); stage.prepend(hall); document.body.classList.add('in-hall'); ctx.cleanups.push(() => document.body.classList.remove('in-hall')); }
  else world.night('aside');
  const banners = hall && n && n.banners ? hallBanners(ctx, hall, normal, n) : null;

  // the Lantern of Four Flames, and the light it throws across the hall
  const glow = el('div', { class: 'hall-glow' }), halo = el('div', { class: 'flame-halo' });
  stage.append(glow, halo);
  let flame = makeFlame(110), at = [innerWidth / 2, innerHeight * .2];
  if (hall && flame) {
    stage.append(flame.node);
    const place = () => {
      const N = n || { size: [1920, 1080], lantern: [.5, .2], flame: .06 };
      const r = normal.getBoundingClientRect(), k = Math.max(r.width / N.size[0], r.height / N.size[1]);
      at = cover(normal, N.size, N.lantern[0], N.lantern[1]);
      const fh = Math.max(24, (N.flame || .06) * N.size[1] * k), w = Math.round(fh / .62 / 2);
      flame.size(w);
      flame.node.style.left = (at[0] - w / 2) + 'px'; flame.node.style.top = (at[1] - (1 - .36) * w * 2) + 'px';
      stage.style.setProperty('--x', at[0] + 'px'); stage.style.setProperty('--y', at[1] + 'px'); stage.style.setProperty('--r', (fh * 2.2) + 'px');
    };
    place(); addEventListener('resize', place); ctx.cleanups.push(() => removeEventListener('resize', place));
  } else {
    const i = el('i');
    const lantern = el('div', { class: 'lantern' }, el('span', { class: 'lantern-top' }), el('div', { class: 'lantern-glass' }, i), el('span', { class: 'lantern-foot' }));
    stage.append(lantern);
    flame = cssFlame(i);
    requestAnimationFrame(() => { const r = lantern.getBoundingClientRect(); at = [r.left + r.width / 2, r.top + r.height / 2]; stage.style.setProperty('--x', at[0] + 'px'); stage.style.setProperty('--y', at[1] + 'px'); stage.style.setProperty('--r', '90px'); });
  }
  flame.set({ color: GOLD, power: p.doors ? 1 : 0 });
  flame.to({ color: GOLD, power: 1, rate: 1.2 });
  ctx.onUpdate(dt => {
    flame.tick(dt);
    stage.style.setProperty('--fc', flame.color); stage.style.setProperty('--fp', Math.max(0, flame.power).toFixed(3));
  });
  const burst = (color, o = {}) => fx.sparkle(at[0], at[1], { n: 24, speed: 160, life: 1.1, size: 2, grav: -20, color, ...o });

  // the music plays on from the journey (or starts, softly, for a student sorted later)
  if (!score.a || score.a.paused) { score.load(); score.play(SOFT, 3); }
  ctx.cleanups.push(() => score.stop(3));

  // in through the great doors, which open on their own, up out of the dark the journey left
  if (p.doors) {
    const doors = await got.doors;
    if (!ctx.alive) return;
    if (doors && !still()) {
      const skip = skipper(stage, 'Skip');
      stage.insertBefore(doors, black);
      doors.addEventListener('playing', () => { sfx.doors(); black.classList.add('gone'); }, { once: true });
      score.level(SOFT, 4);
      await skip.race(play(doors));
      skip.remove(); if (skip.done) doors.pause();
      black.classList.add('gone');
      doors.classList.add('fade-out', 'slow'); setTimeout(() => doors.remove(), 1600);
      if (!skip.done) await ctx.wait(1);
    } else black.classList.add('gone');
    setTimeout(() => black.remove(), 1600);
  }
  if (!ctx.alive) return;

  // the Headmaster names the four houses; the flame takes each one's colour in turn
  const ORDER = ['emberhart', 'quillmoor', 'hearthwell', 'duskthorn'];
  score.level(UNDER, 1.5);
  banners?.dim();                                   // the banners fall into shadow as he rises to speak…
  await ctx.say(HM, [line('welcome'), line('belong'), ...ORDER.map(h => line(h)), line('lantern'), line('answer')], {
    onLine: i => {
      const h = ORDER[i - 2];
      if (h) { flame.to({ color: HOUSES[h].color, power: 1.3, rate: 3 }); burst(HOUSES[h].color); sfx.sparkle(); banners?.light(h); }   // …and each lights as he names it
      else if (i === 6) banners?.light();
      else flame.to({ color: GOLD, power: i === 6 ? 1.2 : 1, rate: 2 });
    },
  });
  if (!ctx.alive) return;

  // the Lantern's questions: the flame flares in the colour of each answer, then settles
  score.level(SOFT * .75, 2);
  const tally = await runQuiz(ctx, {
    async onAnswer(k) {
      const c = HOUSES[KEY_HOUSE[k]].color;
      flame.to({ color: c, power: 1.4, lean: (Math.random() - .5) * .6, rate: 6 }); burst(c, { n: 14 });
      sfx.chime();
      await ctx.wait(.95);
      flame.to({ color: GOLD, power: 1, lean: 0, rate: 2.5 });
    },
  });
  if (!ctx.alive) return;
  const key = Object.keys(tally).sort((x, y) => tally[y] - tally[x])[0];
  const id = KEY_HOUSE[key], h = HOUSES[id];

  // The hall holds its breath. The flame shrinks… and goes out.
  score.level(.03, 1.6);
  light('hush'); sfx.dark();
  flame.to({ power: 0, lean: 0, rate: 1.8 });
  await ctx.wait(1.7);
  for (let s = 0; s < 6; s++) setTimeout(() => fx.sparkle(at[0], at[1] - 8, { n: 2, speed: 14, life: 1.8, size: 1.6, grav: -28, color: '#8a8a96' }), s * 140);   // a thread of smoke
  await ctx.wait(1.1);
  // "The Lantern has chosen…" — and it sputters back through all four colours
  const cap = el('p', { class: 'hall-caption', text: LINES.chosen });
  stage.append(cap); requestAnimationFrame(() => cap.classList.add('on'));
  const hushVoice = voiceOver(line('chosen').voice);
  ctx.cleanups.push(hushVoice);
  for (let i = 0; i < 13 && ctx.alive; i++) {
    const c = HOUSES[HOUSE_IDS[(i + 1) % 4]].color;
    flame.set({ color: c }); flame.to({ power: .45 + Math.random() * .5, rate: 16 }); sfx.flare(.6 + i * .03);
    await ctx.wait(.08 + Math.abs(6 - i) * .025);
    flame.to({ power: .06, rate: 12 });
    await ctx.wait(.07 + Math.abs(6 - i) * .03);
  }
  if (!ctx.alive) return;
  // …and blazes up in yours
  flame.set({ color: h.color }); flame.to({ power: 1.45, rate: 7 });
  light('normal'); score.level(LOUD, 1.2);
  sfx.flare(1.4); sfx.fanfare();
  for (let i = 0; i < 4; i++) setTimeout(() => burst(i % 2 ? '#fff4d6' : h.color, { n: 70, speed: 260 + i * 110, life: 1.8, size: 2.6, grav: 30 }), i * 180);
  hushVoice(); voiceOver(line('name-' + id).voice);
  cap.textContent = `${h.name}!`; cap.style.setProperty('--h', h.color); cap.classList.add('named');
  banners?.dress(id);                               // every banner in the hall turns to your house
  d.house = id; save.store();
  await ctx.wait(2.6);
  flame.to({ power: 1.15, rate: 1.2 });
  cap.classList.remove('on');

  // marks earned before the Sorting still count for the house
  let earlier = 0;
  for (const [cls, w] of Object.entries(CLASS_WORTH)) {
    const pct = cls === 'exam' ? (d.exam && d.exam.pct) : d.grades[cls];
    if (pct) earlier += classAward(cls, pct, { max: w.max, quiet: true });
  }
  // beside the crest, the new student, whose charcoal robe takes the house's colours as you watch
  const asked = choice(ctx, {
    title: `${h.name}!`, cls: 'small sorted',
    html: `<div class="sorted-pair"><div class="sorted-crest">${crestSVG(id, 96)}</div><canvas class="sorted-figure" aria-label="You, in ${h.name} colours"></canvas></div><p>The flame burns ${h.name} ${id === 'emberhart' ? 'red' : id === 'quillmoor' ? 'blue' : id === 'hearthwell' ? 'gold' : 'violet'}. The house of <b>${h.trait}</b>, under the sign of ${h.beast}.</p><p class="fine">“${h.motto}”</p>`
      + `<p>From now on, everything you do in class earns points for ${h.name}, or loses them.${earlier ? ` Your marks so far have already earned <b>${earlier} points</b>.` : ''}</p>`,
    options: ['Take my seat'],
  });
  let M = null, closed = false;
  const cv = ctx.ui.querySelector('canvas.sorted-figure');
  if (cv) (async () => {
    try {
      const { mirror, defaultLook } = await import('./avatar.js');
      const m = await mirror(cv, d.look || defaultLook(), null, { turn: false });
      if (closed || !ctx.alive) { m.dispose(); return; }
      M = m; M.face(); cv.classList.add('ready');
      await ctx.wait(.5);
      const r = cv.getBoundingClientRect();
      sfx.flare(1.1); fx.sparkle(r.left + r.width / 2, r.top + r.height * .55, { n: 40, speed: 160, life: 1.2, size: 2.2, grav: 20, color: h.color });
      M.fig.play('Spellcast_Raise', { once: true });
      for (let k = 1; k <= 10 && !closed && ctx.alive; k++) { M.fig.tint(id, k / 10); await ctx.wait(.12); }
      if (!closed && ctx.alive) M.fig.play('Cheer', { once: true });
    } catch (e) { console.warn('sorted figure', e); cv.remove(); }
  })();
  const done = () => { closed = true; if (M) { M.dispose(); M = null; } };
  ctx.cleanups.push(done);
  await asked;
  done();
  if (!ctx.alive) return;
  score.level(UNDER, 1);
  await ctx.say(HM, [line('feast')]);
  ctx.go('hub');
}

export const scenes = { journey, sorting };
