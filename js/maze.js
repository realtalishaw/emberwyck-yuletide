// The Longest Night, part two: the frozen passages under the castle. You see your own figure from just behind it,
// and follow it through.
//
// With the mouse and keys: hold ↑ (or W) and you walk; let go and you stop. Down a corridor and round its bends
// you keep to the passage by yourself; where the way divides, ← / → (A / D) as you come up to it takes that way,
// and ↓ (S) turns you back. With a finger or a wand you keep walking on your own as before, and point to the left
// or right of the view to choose your way (the space bar stops and starts you). Your wand's light fades as you go:
// Candelume brings it back, a brazier lit with Hearthflare fills it. Hearthflare lights the cold torches on the
// walls too, and they burn on to show where you have been.
//
// Nothing tells you what to do (the Help button does, if asked). In the way: a wall of ice (Hearthflare melts it),
// a locked door (Ribbonundo), fallen beams (Driftaloft), a passage hidden in the stones (Lanternsight, or Candelume
// held close), and snow-knights walking their rounds, each with a cone of sight on the floor in front of it: step
// into a cone and it sees you, and you duel it. Keep out of the cones, or cast Glassveil (the first thing you find
// down here, on a scroll just past the stair) and walk past unseen; but the Rime Warden sees through any veil, and
// stands where there is no way round. Past the hidden passage a chasm: the cold rising out of it will freeze you in
// the air unless you have drunk the Phoenix Flame, a draught no class teaches (its recipe is on a scorched page at
// the far end of the knight's hall, and the old cauldron brews it just as the Potions class does), and your broom lies on the far ledge, frozen
// under a crust of ice and snow: melt it free from across the gap (Thawsplash), call it over (Hithercall, or as you
// learned in Flying), and fly across, under a roof of icicles that crack and fall as you pass.
// At the end, the Eternal Flame hides among six decoys: catch it with a single guess, carry it to the Great Lantern,
// and every flame in the castle comes back. Lose a duel, fall into the chasm or miss the Flame, and the passages
// start over, unless you found a Turnback Draught down a side passage: then you drink it, and only that stretch
// starts over (from just out of the knight's sight, the ledge, or the chamber's door). An old map scroll, found
// beyond the ice, draws the passages you have walked. Your potions stay in your satchel; for a duel, up to four
// are clipped to your belt.
//
// The run is kept in save.data.finale.run, so a player who leaves comes back where they were (with the checkpoint
// a Turnback Draught takes you back to in run.cp). At the end the totals go to save.data.finale.maze and the game
// goes on to the dawn (finale.js).
import * as THREE from 'three';
import { el, clamp, lerp, rand, save } from './core.js';
import { fx } from './fx.js';
import { wand } from './tracker.js';
import { world, tween } from './world.js';
import { sfx } from './sfx.js';
import { makeCaster, banner, floatText, flashVignette, hudTitle, setBackdrop, choice, helpButton } from './ui.js';
import { SPELLS, CHARMS, medallion } from './gestures.js';
import { runDuel, POTIONS } from './duel.js';
import { satchel, knownSpells, brew, RECIPES, SHELF, ING, stepHTML } from './scenes-class.js';
import * as SAT from './satchel.js';
import { figure, defaultLook } from './avatar.js';
import { givePoints } from './school.js';
import { openBook, holdWhileReading, brewsKnown, book, bookOpen } from './spellbook.js';
import { flaskImg } from './flasks.js';
import { DISCOVERIES } from './brews.js';
import { crossChasm } from './flight.js';
import { cameo } from './me.js';
import { CELL, EYE, DIRS, yawOf, key, flame, glow } from './maze-stage.js';

const V = (x, y, z) => new THREE.Vector3(x, y, z);
const wrap = a => Math.atan2(Math.sin(a), Math.cos(a));
const WALK = 3.6;                                    // metres a second, walking
const FADE = 1 / 150;                                // your light, lost a second
const VEIL = 16;                                     // seconds Glassveil hides you
const WARM = 80;                                     // seconds the Phoenix Flame keeps the cold off
const MZ_SPELLS = ['candelume', 'hearthflare', 'thawsplash', 'ribbonundo', 'driftaloft', 'lanternsight', 'glassveil', 'hithercall'];
const NOUN = { I: 'ice', D: 'door', B: 'beams', H: 'stones', R: 'brazier' };
const RUN_V = 3;                                     // the passages as laid out now (a run from an older layout starts afresh)

// The Phoenix Flame: a draught no class teaches, brewed at the old cauldron from the scorched page found in the
// passages, exactly as the Potions class brews (cauldron.js). Drunk on the ledge, it keeps the chasm's cold off.
export const PHOENIX = {
  id: 'phoenix', name: 'Phoenix Flame', color: 0xff6a1a, hex: '#ff7a2a',
  use: 'Drink it before you fly: the cold rising out of the chasm cannot touch you while it burns.',
  steps: [{ t: 'cast', spell: 'hearthflare' }, { t: 'add', ing: 'emberroot', n: 2 }, { t: 'stir', dir: 1, n: 2 }, { t: 'add', ing: 'sunpetal', n: 1 },
    { t: 'add', ing: 'glimmer', n: 1 }, { t: 'stir', dir: -1, n: 3 }],
};

// the snow-knights, by where they first stand. A snow-knight walks its rounds (patrol: the cells it keeps to) and
// sees along a cone in front of it; get past it unseen to where it never goes (past) and you have slipped by it.
// The Rime Warden does not move from the last door, and sees through Glassveil.
const row = (y, x0, x1) => Array.from({ length: x1 - x0 + 1 }, (_, i) => key(x0 + i, y));
const KNIGHTS = {
  '7,17': { name: 'Snow-knight', oppHP: 90, patrol: row(17, 2, 10), past: '4,14', phases: [{ below: 1, windup: 3.1, gap: [2.0, 3.1], attacks: { bolt: 3, fire: 2, freeze: 1 }, shieldChance: .15 }] },
  '4,2': { name: 'Snow-knight', oppHP: 110, patrol: [...row(2, 3, 10), '10,3'], past: '3,2', phases: [{ below: 1, windup: 2.9, gap: [1.8, 2.9], attacks: { bolt: 3, fire: 2, freeze: 2, rubble: 1 }, shieldChance: .22 }] },
  '3,1': {
    name: 'The Rime Warden', oppHP: 170, warden: true, phases: [
      { below: 1, windup: 2.8, gap: [1.7, 2.8], attacks: { bolt: 3, fire: 2, freeze: 2 }, shieldChance: .24 },
      { below: .5, windup: 2.4, gap: [1.3, 2.3], attacks: { bolt: 3, fire: 2, freeze: 2, rubble: 2, dark: 1 }, shieldChance: .3, taunt: 'The Warden roars, and the frost thickens!' },
    ],
  },
};
const stepText = s => s.t === 'add' ? `add ${s.n} ${ING[s.ing].name}` : s.t === 'stir' ? `stir ${s.dir > 0 ? 'clockwise' : 'anticlockwise'} ${s.n}` : s.spell === 'hearthflare' ? 'light the fire (Hearthflare)' : 'put out the fire (Thawsplash)';

async function maze(ctx) {
  setBackdrop(''); hudTitle('The Longest Night · The Frozen Passages');
  const st = world.set('maze');
  const M = st.map, T = st.things, view = st.view;
  // the passages are lit by many small lights: drawn a little less sharp on a sharp screen, and less again if the
  // frames come slowly, so walking stays smooth (back to full sharpness when you leave)
  {
    let px = 1.25, slow = 0, seen = 0;
    world.pixelRatio(px);
    ctx.onUpdate(dt => {
      if (document.hidden || dt > .25) return;
      seen += dt; slow += dt > 1 / 40 ? dt : 0;
      if (seen < 3) return;
      if (slow / seen > .35 && px > 1) { px = 1; world.pixelRatio(px); }
      seen = 0; slow = 0;
    });
    ctx.cleanups.push(() => world.pixelRatio(2));
  }
  const F = save.data.finale = save.data.finale || {};
  // the potions you bring down with you: what is in your satchel (satchel.js), the three duelling ones
  const carriedIn = () => {
    const s = SAT.inv ? SAT.inv() : satchel(true);
    return { healing: s.healing || 0, focus: s.focus || 0, thunder: s.thunder || 0 };
  };
  const fresh = () => ({ v: RUN_V, x: M.start.x, y: M.start.y, d: 0, solved: [], sneak: [], knights: 0, braziers: [], sconces: [], took: [], potions: carriedIn(), secs: 0, light: 1, used: [], points: 0, crossed: false, brewed: null, drank: 0,
    thawed: false, found: [], turnback: 0, map: false, recipe: false, walked: [], trail: [], cp: null, turnbacks: 0 });
  if (!F.run || F.run.over || F.run.v !== RUN_V) F.run = fresh();
  const run = F.run;
  // the three duelling potions are never counted twice: they live in your satchel, and run.potions only mirrors it
  const syncSat = () => Object.assign(run.potions, carriedIn());
  syncSat();
  // (a run saved before the finds and the frozen broom: the new fields, empty)
  for (const [k, v] of Object.entries({ found: [], walked: [], trail: [], turnback: 0, turnbacks: 0, map: false, thawed: false, cp: null })) if (run[k] === undefined) run[k] = Array.isArray(v) ? [] : v;
  const first = !run.secs;
  const known = save.data.spells || [];
  const can = id => CHARMS.includes(id) || known.includes(id) || (id === 'glassveil' && !!run.scroll);   // every player has the five charms by now
  const allowed = MZ_SPELLS.filter(can);
  const luck = !!save.data.luck;
  const award = (n, why) => { run.points += n; givePoints(n, why); };

  // ---------- the state of the maze, put back as it was ----------
  const isDone = k => run.solved.includes(k);
  const potionKeys = Object.keys(T).filter(k => T[k].c === 'P').sort();
  potionKeys.forEach((k, i) => {
    const id = ['thunder', 'focus', 'healing'][i % 3];          // the cocoa that matters down here, you brew yourself
    T[k].potion = id; T[k].setPotion(id, POTIONS[id].color);
  });
  for (const k of run.solved) settle(T[k], true);
  for (const k of run.braziers) st.kindle(T[k].brazier);
  for (const i of run.sconces) st.kindle(st.sconces[i]);
  for (const k of run.took) { T[k].done = true; T[k].flask.visible = false; }
  for (const k of run.found) if (T[k]) { T[k].done = true; T[k].flask.visible = false; }
  st.light = run.light;
  const ledge = Object.values(T).find(t => t.c === 'L'), farLedge = Object.values(T).find(t => t.c === 'Q');
  const cauldron = Object.values(T).find(t => t.c === 'C');
  if (run.brewed && cauldron) st.kindle(cauldron.cauldron);
  const landBroom = () => {                          // the broom, left lying on the far ledge after the crossing
    const b = st.broom; if (!b || !farLedge) return;
    const c = st.centre(farLedge.x, farLedge.y), d = (farLedge.toGap + 2) % 4;
    b.userData.home = V(c.x + DIRS[d][0] * .6 - 1.1, .12, c.z + DIRS[d][1] * .6);
    b.position.copy(b.userData.home); b.rotation.set(0, .9, 0); b.userData.held = false; b.userData.moving = false;
  };
  const unfreeze = () => { if (st.crust) st.crust.melt(1); if (st.broom) st.broom.userData.frozen = false; };
  if (run.thawed || run.crossed) unfreeze();
  if (run.crossed) landBroom();

  // ---------- the map, as it stands ----------
  const here = { x: run.x, y: run.y };
  let dir = run.d, busy = true, inChamber = false, flying = false;
  const hiddenH = (x, y) => M.at(x, y) === 'H' && !isDone(key(x, y));
  const isGap = (x, y) => M.at(x, y) === '~';
  const passable = (x, y) => M.open(x, y) && !hiddenH(x, y);
  // (a snow-knight walks its rounds, so it bars no cell; the Rime Warden never leaves the last door)
  const blocker = (x, y) => { const t = T[key(x, y)]; return t && 'IDBG'.includes(t.c) && !isDone(key(x, y)) ? t : null; };
  const barred = (x, y) => !!blocker(x, y) || isGap(x, y);
  const exits = (x, y) => [0, 1, 2, 3].filter(d => passable(x + DIRS[d][0], y + DIRS[d][1]));
  const at = (d, from = here) => ({ x: from.x + DIRS[d][0], y: from.y + DIRS[d][1] });
  const cellAt = () => ({ x: Math.round(view.x / CELL), y: Math.round(view.z / CELL) });
  // where to stand in a cell, facing d: back from a brazier, a flask or the cauldron, back from whatever bars the way,
  // and up to the edge of the chasm
  function spot(x, y, d) {
    const c = st.centre(x, y), n = at(d, { x, y });
    let k = 0;
    if ('RPC'.includes(M.at(x, y))) k = -1.5;
    else if (isGap(n.x, n.y)) k = 1.0;
    else if (blocker(n.x, n.y)) k = -1.2;
    c.x += DIRS[d][0] * k; c.z += DIRS[d][1] * k;
    return c;
  }
  { const p = spot(here.x, here.y, dir); view.x = p.x; view.z = p.z; view.yaw = yawOf(dir); }
  // the things beside you (and under your feet) that still want something of you, the one you face first
  function nearby() {
    const out = [];
    const ds = [dir, (dir + 1) % 4, (dir + 3) % 4, (dir + 2) % 4];
    const mine = T[key(here.x, here.y)];
    if (mine && want(mine)) out.push({ t: mine, d: null });
    for (const d of ds) { const p = at(d), t = T[key(p.x, p.y)]; if (t && want(t)) out.push({ t, d }); }
    return out;
  }
  const want = t => t.c === 'R' ? !t.brazier.lit : t.c === 'C' ? cauldronOpen() : 'PLQK'.includes(t.c) ? false : !isDone(key(t.x, t.y));
  // The Phoenix Flame (brewed at the old cauldron from the recipe found down here) is the only thing that keeps the
  // chasm's cold off. (Called hotCocoa from when it was hot Peppermint Cocoa: how many you carry.)
  const hotCocoa = () => run.potions.phoenix || 0;
  // the cauldron can be used until you are across the chasm, so long as you are not already carrying hot cocoa
  const cauldronOpen = () => !run.crossed;

  // ---------- the screen ----------
  const lightBar = el('b');
  const knightsEl = el('b', { text: '0' }), brazEl = el('b');
  const me = cameo({ cls: 'in-maze' });
  ctx.cleanups.push(() => me.dispose());
  const hud = el('div', { class: 'mz-hud' }, me.el,
    el('div', { class: 'mz-light', title: 'Your light' }, el('i', { class: 'mz-flame' }), el('div', { class: 'mz-bar' }, lightBar)),
    el('div', { class: 'mz-stats' }, el('span', {}, 'Knights ', knightsEl), el('span', {}, 'Braziers ', brazEl)));
  const hintMed = el('span', { class: 'mz-med' }), hintTx = el('p');
  const hintEl = el('div', { class: 'mz-hint', hidden: true }, hintMed, hintTx);
  // the way you lean: an arrow at each side of the view, lit while you point that way
  const leanL = el('div', { class: 'mz-lean mz-lean-l' }, el('i', { text: '‹' })), leanR = el('div', { class: 'mz-lean mz-lean-r' }, el('i', { text: '›' }));
  const backBtn = el('button', { class: 'mz-ctl', 'data-wand': true, onclick: () => turnBack() }, el('i', { text: '↓' }), el('span', { text: 'Turn back' }));
  const haltLab = el('span', { text: 'Halt' }), haltIcon = el('i', { text: '❚❚' });
  const haltBtn = el('button', { class: 'mz-ctl', 'data-wand': true, onclick: () => { if (!holdMode()) toggleHalt(); } }, haltIcon, haltLab);
  // with the mouse: press and hold the middle button to walk (as ↑ does), and the side ones to choose a turning
  const sideBtn = (s, text) => el('button', { class: 'mz-ctl mz-side', 'data-wand': true, 'aria-label': s < 0 ? 'Turn left' : 'Turn right' }, el('i', { text }));
  const leftBtn = sideBtn(-1, '←'), rightBtn = sideBtn(1, '→');
  const ctl = el('div', { class: 'mz-ctls' }, leftBtn, haltBtn, rightBtn, backBtn);
  for (const b of [backBtn, haltBtn, leftBtn, rightBtn]) b.addEventListener('mousedown', e => e.stopPropagation());
  {
    const hold = (b, on, off) => {
      b.addEventListener('pointerdown', e => { if (!holdMode()) return; e.preventDefault(); b.setPointerCapture?.(e.pointerId); on(); });
      for (const k of ['pointerup', 'pointercancel', 'lostpointercapture']) b.addEventListener(k, () => { if (holdMode()) off(); });
    };
    hold(haltBtn, () => press(true), () => press(false));
    hold(leftBtn, () => { keyLean = -1; leanHeld = 0; leanUsed = false; }, () => { if (keyLean < 0) keyLean = 0; });
    hold(rightBtn, () => { keyLean = 1; leanHeld = 0; leanUsed = false; }, () => { if (keyLean > 0) keyLean = 0; });
  }
  // Your potions stay in your satchel down here (I): up to four are clipped to your belt for a duel. The one thing
  // drunk in the passages is the Phoenix Flame, once you have brewed it: it shows here, by the satchel.
  const belt = el('div', { class: 'mz-belt' });
  const phN = el('em');
  const phBtn = el('button', { class: 'potion mz-phoenix', 'data-wand': true, hidden: true, title: PHOENIX.use, style: `--c:${PHOENIX.hex}`, onclick: () => drink('phoenix') },
    el('span', { class: 'flask flask-pic', html: flaskImg('phoenix', 30, { color: PHOENIX.hex }) }), el('span', { class: 'potion-name', text: PHOENIX.name }), phN, el('kbd', { text: '1' }));
  phBtn.addEventListener('mousedown', e => e.stopPropagation());
  belt.append(phBtn);
  // the satchel itself: open it to see everything you carry (the book, the potions, what you have found)
  const bagBtn = el('button', { class: 'mz-bag', 'data-wand': true, title: 'Your satchel (I)', 'aria-label': 'Open your satchel (I)', onclick: () => openSatchel() },
    el('span', { class: 'mz-bag-pic', html: BAG_SVG }), el('span', { class: 'potion-name', text: 'Satchel' }), el('kbd', { text: 'I' }));
  bagBtn.addEventListener('mousedown', e => e.stopPropagation());
  // the finds: Turnback Draughts (drunk by themselves when something goes wrong), and the map, once you have it
  const tbN = el('em');
  const tbEl = el('div', { class: 'potion mz-turnback', title: 'Turnback Draught: if a duel, the chasm or the Flame goes wrong, you drink it, and only that stretch of the night starts over', style: '--c:#c4a8ff', hidden: true },
    el('span', { class: 'flask' }), el('span', { class: 'potion-name', text: 'Turnback Draught' }), tbN);
  belt.prepend(tbEl);
  const mapCv = el('canvas', { class: 'mz-map', hidden: true, title: 'The passages you have walked' });
  hud.append(mapCv);
  const frost = el('div', { class: 'mz-frost' }), warmGlow = el('div', { class: 'mz-warm' });
  const veil = el('div', { class: 'mz-veil' });
  belt.append(bagBtn);
  ctx.ui.append(veil, frost, warmGlow, hud, hintEl, leanL, leanR, ctl, belt);
  document.body.classList.add('mz-on');
  ctx.cleanups.push(() => document.body.classList.remove('mz-on', 'mz-duelling', 'mz-veiled', 'mz-veil-ending', 'mz-flying', 'mz-tp'));
  const showHud = () => {
    knightsEl.textContent = `${run.knights + run.sneak.length}/3`;
    brazEl.textContent = `${run.braziers.length}/${Object.values(T).filter(t => t.c === 'R').length}`;
    const ph = hotCocoa();
    phBtn.hidden = !ph; phN.textContent = '×' + ph;
    tbEl.hidden = !run.turnback && !run.turnbacks; tbN.textContent = '×' + run.turnback; tbEl.classList.toggle('spent', !run.turnback);
    mapCv.hidden = !run.map;
    if (cauldron) cauldron.cueOn = cauldronOpen();
  };
  showHud();

  // the old map: the passages you have walked, the chasm once you have flown it, and you
  const MS = 7;
  mapCv.width = M.w * MS * 2; mapCv.height = M.h * MS * 2;
  mapCv.style.width = M.w * MS + 'px'; mapCv.style.height = M.h * MS + 'px';
  function drawMap() {
    if (!run.map) return;
    const g = mapCv.getContext('2d');
    g.setTransform(2, 0, 0, 2, 0, 0); g.clearRect(0, 0, M.w * MS, M.h * MS);
    g.fillStyle = 'rgba(120, 190, 255, .28)';
    if (run.crossed && ledge && farLedge) for (let y = Math.min(ledge.y, farLedge.y) + 1; y < Math.max(ledge.y, farLedge.y); y++) g.fillRect(ledge.x * MS + 2, y * MS + 1, MS - 4, MS - 2);
    g.fillStyle = 'rgba(240, 222, 178, .8)';
    for (const k of run.walked) { const [x, y] = k.split(',').map(Number); g.fillRect(x * MS, y * MS, MS, MS); }
    const px = clamp(view.x / CELL + .5, 0, M.w) * MS, py = clamp(view.z / CELL + .5, 0, M.h) * MS, a = -view.yaw;
    g.fillStyle = '#ffb347'; g.beginPath();
    g.moveTo(px + Math.sin(a) * 5, py - Math.cos(a) * 5);
    g.lineTo(px + Math.sin(a + 2.5) * 3.5, py - Math.cos(a + 2.5) * 3.5);
    g.lineTo(px + Math.sin(a - 2.5) * 3.5, py - Math.cos(a - 2.5) * 3.5);
    g.fill();
  }

  // the flame game's few words (the only ones the passages give unasked)
  let hintKey = null;
  function hint(text, spell = null, k = text) {
    if (!text) { hintEl.hidden = true; hintKey = null; return; }
    if (hintKey === k && !hintEl.hidden) return;
    hintKey = k; hintTx.textContent = text;
    hintMed.hidden = true;
    hintEl.hidden = false; hintEl.classList.remove('pop'); void hintEl.offsetWidth; hintEl.classList.add('pop');
  }

  // ---------- help, when asked for ----------
  const help = helpButton(ctx, { ask: helpText, onUse: () => { F.help = (F.help || 0) + 1; save.store(); } });
  function helpText() {
    if (inChamber) return onLantern ? { title: 'The Eternal Flame', text: 'Carry it to the Great Lantern on its pillar, and light the Lantern with Hearthflare.' } : null;
    if (flying) return { title: 'Across the chasm', text: 'Steer with your wand (or the mouse): your broom flies where it points. Fly through the gold hoops, a point or two each, and keep clear of the ice squalls: they knock you about.' };
    const c = cellAt();
    // a knight near
    for (const t of Object.values(T)) {
      if (!t.knight || isDone(key(t.x, t.y))) continue;
      const kc = t.w ? t.w.cell : t;
      if (Math.abs(kc.x - c.x) + Math.abs(kc.y - c.y) > 3) continue;
      if (t.c === 'G') return { title: 'The Rime Warden', text: 'It sees through any veil, and there is no way round it. Duel it, and do not fall: lose, and ' + (run.turnback ? 'your Turnback Draught will give you one more try.' : 'the night begins again.') };
      return { title: 'A snow-knight', text: 'It walks its rounds, and the pale cone on the floor in front of it is what it can see. Step into the cone and it sees you, and you must duel it; a lost duel ' + (run.turnback ? 'costs you your Turnback Draught. ' : 'ends the night. ') + 'Wait in a side passage for it to turn its back, and slip by. ' + (can('glassveil') ? 'Or cast Glassveil before you come near, and walk past it unseen.' : 'Keep your light high and your shield ready.') };
    }
    if (ledge && c.x === ledge.x && c.y === ledge.y && !run.crossed) {
      const call = can('hithercall') ? 'cast Advenio at it' : 'hold your wand over it and say “Up!”, as you learned in Flying';
      return { title: 'The chasm', text: (run.thawed ? 'Too wide to cross on foot, but your broom on the far ledge is free of the ice now. Call it over to you: ' + call + '.'
        : 'Too wide to cross on foot. Your broom lies on the far ledge, frozen under a crust of ice and snow. Melt it free with Thawsplash (cast it at the broom, across the gap), then call it over to you: ' + call + '.') + ' Over the chasm, fly through the gold hoops and keep clear of the ice squalls. The cold rising out of the dark will freeze you in the air: drink something hot first.' + (warmT > 0 ? ' The Phoenix Flame is burning in you: go now.' : hotCocoa() ? ' Drink your Phoenix Flame first (key 1, or from your satchel).' : run.recipe ? ' Brew the Phoenix Flame at the old cauldron back along the passages: the recipe you found is in your satchel (I).' : ' Somewhere in these passages is a recipe for something that burns hot enough: the Phoenix Flame.') };
    }
    const n = nearby();
    const ob = n.find(o => 'IDB'.includes(o.t.c));
    if (ob) return { title: { I: 'A wall of ice', D: 'A locked door', B: 'Fallen beams' }[ob.t.c], text: { I: 'Fire will melt it: cast Hearthflare at the ice.', D: 'Ribbonundo will open it.', B: 'Driftaloft will lift them out of the way.' }[ob.t.c] };
    const h = n.find(o => o.t.c === 'H') || (Object.values(T).find(t => t.c === 'H' && !t.done && Math.abs(t.x - c.x) + Math.abs(t.y - c.y) <= 1) ? { t: 1 } : null);
    if (h) return { title: 'A dead end?', text: 'There are faint marks in these stones. ' + (can('lanternsight') ? 'Lanternsight shows what is hidden.' : 'Hold your light up to them: Candelume.') + ' Look about you (point left or right, or ← / →).' };
    const r = n.find(o => o.t.c === 'R');
    if (r) return { title: 'A cold brazier', text: 'Light it with Hearthflare, and your wand will drink its light.' };
    if (n.find(o => o.t.c === 'C')) return { title: 'An old cauldron', text: run.recipe ? 'Cast Hearthflare at the cauldron and brew the Phoenix Flame, just as you brewed in Potions: the recipe you found has the steps.' : 'A shelf of bottles and a cold cauldron, but nothing to brew yet. Somewhere in these passages is a recipe worth brewing here.' };
    if (st.light < .32) return { title: 'Your light is failing', text: 'Cast Candelume, or find a brazier and light it.' };
    if (torchesNear().length) return { title: 'A cold torch', text: 'Light it with Hearthflare. Once lit it burns on, so you can see where you have been.' };
    return { title: 'The frozen passages', text: 'Find the Eternal Flame. ' + (holdMode() ? 'Hold ↑ (or W) to walk, and let go to stop. Hold ← or → (A / D) to turn, at a fork or anywhere, and ↓ (S) turns you right round. The buttons at the bottom do the same.' : 'You walk on by yourself. Point to the left or right of the view (or hold ← / →) to turn that way, and back to the middle to walk straight on. Where the way divides you stop and wait for you to point. ↓ turns you round; the space bar (or Halt) stops and starts you.') + ' Hearthflare lights the cold torches on the walls.' };
  }

  // ---------- walking ----------
  // As in the old grid-walking games: you keep to the middle of the passage, and you take a corner in an arc
  // rather than walking into it and turning on the spot. The way on is chosen as you come up to a turning (a lean
  // made in the last few steps still counts), so a turn is never late. You stop well short of a wall, and of
  // whatever bars the way.
  const ACC = 6, BRAKE = 7;                                  // m/s²: setting off, and slowing to a stop
  const ARC = 1.8;                                           // how wide a corner is taken at a walk (the passage is 4 m)
  const SWING = 2.6;                                         // rad/s: the fastest the view swings round a tight corner
  const WAIT = 2.4;                                          // where the way divides, you wait this far short of its middle:
                                                             // still in the passage, the ways to either side in view
  const SHORT = 1.4;                                         // at a dead end, this far short of the middle
  const ASIDE = 1.0;                                         // facing what bars a corner, this far back from the middle
  const LEAN_MEM = 1.2;                                      // a lean let go this recently still chooses the next turning
  let leg = null, auto = false, halted = false, turning = false, v = 0;
  let lean = 0, keyLean = 0, leanHeld = 0, leanUsed = false, lastLean = 0, leanAge = 9, byLean = false;
  const rev = d => (d + 2) % 4;
  const unit = d => ({ x: DIRS[d][0], z: DIRS[d][1] });
  const ease = q => q * q * (3 - 2 * q);
  const setYaw = y => { view.yaw += wrap(y - view.yaw); };
  // how far the middle of cell c lies ahead of you, going the way d
  const ahead = (c, d) => { const p = st.centre(c.x, c.y), u = unit(d); return (p.x - view.x) * u.x + (p.z - view.z) * u.z; };
  // With the mouse and keys you walk only while ↑ (W, or the middle button) is held: let go and you are halted, and
  // slow to a stop. With a finger or a wand you walk on by yourself, and the space bar halts you.
  const holdMode = () => wand.mode === 'mouse';
  let fwdHeld = false;
  function labelHalt() {
    if (holdMode()) { haltLab.textContent = 'Walk (hold)'; haltIcon.textContent = '↑'; }
    else { haltLab.textContent = halted ? 'Walk on' : 'Halt'; haltIcon.textContent = halted ? '▶' : '❚❚'; }
    for (const b of [leftBtn, rightBtn]) b.hidden = !holdMode();
  }
  function setHalt(on) { halted = on; labelHalt(); if (!on && !leg && !busy) go(); }
  function toggleHalt() { sfx.click(); setHalt(!halted); }
  function press(on) {
    if (on === fwdHeld) return;
    fwdHeld = on;
    if (!holdMode()) { if (on) go(); return; }
    // with the keys you walk freely (roam, below): ↑ held is all it takes, and nothing walks you on by itself
    if (!halted) setHalt(true);
  }
  async function turnTo(d) {
    if (d === dir && Math.abs(wrap(view.yaw - yawOf(d))) < .01) return;
    turning = true;
    const from = view.yaw, to = from + wrap(yawOf(d) - from);
    dir = d;
    await tween(Math.abs(to - from) > 2 ? .5 : .32, k => { view.yaw = lerp(from, to, k); });
    turning = false;
    run.d = dir;
  }
  // set off the way you face, if the way is open
  // (everyone walks freely now, in roam below: with the keys ↑ held walks you, and with a finger or a wand this sets
  // you walking on by yourself)
  function go() {
    if (busy || turning || flying || inChamber) return;
    if (holdMode()) { if (!halted) setHalt(true); return; }
    if (halted) setHalt(false);
  }
  // about turn, and back the way you came
  async function turnBack() {
    if (busy || turning || flying || inChamber) return;
    {                                                     // walking freely: an about turn, smoothly, where you stand
      sfx.click(); auto = false; leg = null; turnV = 0; bend = -1;
      turning = true;
      const from = view.yaw, to = yawOf(rev(axisDir()));
      await tween(.45, k => { view.yaw = from + wrap(to - from) * k; });
      turning = false; dir = axisDir(); run.d = dir;
      return;
    }
    sfx.click(); auto = false;
    const L = leg; leg = null; v = 0;
    let nd = rev(dir), into = null;
    if (L && L.arc) nd = rev(L.arc.d0);                                          // halfway round a corner
    else if (L && (L.x !== here.x || L.y !== here.y)) { nd = rev(L.d); into = { x: here.x, y: here.y }; }   // partway along a passage
    else if (!passable(at(nd).x, at(nd).y)) {                                    // standing where the way turned
      const ex = exits(here.x, here.y).filter(e => e !== dir);
      if (ex.length === 1) nd = ex[0];
    }
    await turnTo(nd);
    if (halted || busy || flying || inChamber) return;
    if (into) { leg = legFor(into, nd); auto = true; } else go();
  }
  // a stretch of the way: into cell n going the way d, and where (and how) to stop in it, if you do
  function legFor(n, d) {
    const B = st.centre(n.x, n.y), u = unit(d);
    const ex2 = exits(n.x, n.y).filter(e => e !== rev(d));
    const L = { x: n.x, y: n.y, d, to: B, stop: false };
    if (!ex2.length) {                                                           // a dead end
      L.stop = true;
      L.to = 'RPCE'.includes(M.at(n.x, n.y)) ? spot(n.x, n.y, d) : V(B.x - u.x * SHORT, 0, B.z - u.z * SHORT);
      return L;
    }
    const m = at(d, n), on = ex2.includes(d) && !barred(m.x, m.y);
    if (ex2.length === 1 && !on) {
      const e = ex2[0], m2 = at(e, n);
      if (e === d) { L.stop = true; L.to = spot(n.x, n.y, d); }                  // straight on, and barred
      else if (barred(m2.x, m2.y)) faceLeg(L, e);                                // round the corner, and barred
    } else if (!on) {                                                            // the way divides, with no straight on
      L.stop = true; L.wait = true;
      L.to = ex2.includes(d) ? spot(n.x, n.y, d) : V(B.x - u.x * WAIT, 0, B.z - u.z * WAIT);
    }
    return L;
  }
  // stop in the cell facing e, set back from what bars it
  function faceLeg(L, e) {
    const B = st.centre(L.x, L.y), w = unit(e);
    L.stop = true; L.wait = false; L.face = e; L.off = undefined;
    L.to = V(B.x - w.x * ASIDE, 0, B.z - w.z * ASIDE);
  }
  function legTo(d, from = here) {
    const n = at(d, from);
    if (!passable(n.x, n.y) || barred(n.x, n.y)) return null;
    return legFor(n, d);
  }
  // coming into cell n the way d: which way on (null: wait to be told)
  function choose(n, d) {
    byLean = false;
    const ex = exits(n.x, n.y).filter(e => e !== rev(d));
    if (!ex.length) return null;
    if (ex.length === 1) return ex[0];
    const s = lean && !leanUsed ? lean : leanAge < LEAN_MEM ? lastLean : 0, L = (d + 3) % 4, R = (d + 1) % 4;
    if (s < 0 && ex.includes(L)) { byLean = true; return L; }
    if (s > 0 && ex.includes(R)) { byLean = true; return R; }
    return ex.includes(d) ? d : null;
  }
  // round the corner the way nd, in an arc of radius r from where you stand, and on along the next stretch
  function arcLeg(nd, r) {
    const next = legTo(nd);
    if (!next) return null;
    const u = unit(dir), w = unit(nd);
    next.arc = { ox: view.x + w.x * r, oz: view.z + w.z * r, u, w, r, phi: 0, d0: dir, y0: yawOf(dir), off: wrap(view.yaw - yawOf(dir)) };
    if (byLean) { if (lean) leanUsed = true; lastLean = 0; byLean = false; }
    dir = nd; run.d = dir;
    return next;
  }
  // you have come into a cell (or the corner of one): note it
  function reach(x, y) {
    if (hintKey === 'cauldron' && (x !== here.x || y !== here.y)) hint(null);
    here.x = x; here.y = y;
    run.x = x; run.y = y; run.d = dir; run.light = st.light;
    note(x, y);
    save.store();
  }
  // at the middle of a cell, walking on, with nothing yet chosen: which way on
  function plan() {
    const nd = choose(here, dir);
    if (nd === null) return null;
    const n = at(nd);
    if (barred(n.x, n.y)) { if (nd !== dir) turnTo(nd); return null; }
    if (nd !== dir) {
      const r = ahead(here, dir);
      if (r > .5) return arcLeg(nd, r);
      turnTo(nd).then(() => { if (!halted) go(); });
      return null;
    }
    return legTo(nd);
  }
  // coming up to the cell you walk into: choose the way on, and if it turns, set off round the corner
  function decide() {
    if (leg.face !== undefined) return;
    const a = ahead(leg, leg.d);
    if (a > (leg.wait ? WAIT + .2 : ARC) || a < .6) return;
    const nd = choose(leg, leg.d);
    if (nd === null || nd === leg.d) return;
    const m = at(nd, leg);
    if (barred(m.x, m.y)) { faceLeg(leg, nd); return; }
    dir = leg.d; reach(leg.x, leg.y);
    const next = arcLeg(nd, a);
    if (next) leg = next;
  }
  function speed(top, dt) { v = v < top ? Math.min(top, v + ACC * dt) : Math.max(top, v - BRAKE * 1.6 * dt); }
  const stopping = dist => Math.min(WALK, Math.sqrt(2 * BRAKE * Math.max(0, dist)) + .2);
  function stepLeg(dt) {
    if (!leg.arc) decide();
    if (leg.arc) { stepArc(dt); return; }
    const L = leg, dx = L.to.x - view.x, dz = L.to.z - view.z, dist = Math.hypot(dx, dz);
    speed(halted ? 0 : L.stop ? stopping(dist) : WALK, dt);
    const s = Math.min(dist, v * dt);
    if (dist > 1e-4) { view.x += dx / dist * s; view.z += dz / dist * s; }
    // look the way you go; stopping to face what bars a corner, the view comes round to it as you slow
    let y = yawOf(L.d);
    if (L.face !== undefined) y += wrap(yawOf(L.face) - y) * ease(clamp(1 - (dist - s) / 2.4, 0, 1));
    if (L.off === undefined) L.off = wrap(view.yaw - y);
    L.off *= Math.exp(-dt * 9);
    setYaw(y + L.off);
    view.bob += s * 2.3;
    if (dist - s < 1e-3) arrive();
  }
  function stepArc(dt) {
    const A = leg.arc, ex = A.ox + A.u.x * A.r, ez = A.oz + A.u.z * A.r;
    let top = halted ? 0 : Math.min(WALK, Math.max(.9, A.r * SWING));
    if (leg.stop) top = Math.min(top, stopping(A.r * (Math.PI / 2 - A.phi) + Math.hypot(leg.to.x - ex, leg.to.z - ez)));
    speed(top, dt);
    A.phi = Math.min(Math.PI / 2, A.phi + v * dt / A.r);
    const c = Math.cos(A.phi), s = Math.sin(A.phi);
    const px = A.ox + A.r * (-A.w.x * c + A.u.x * s), pz = A.oz + A.r * (-A.w.z * c + A.u.z * s);
    view.bob += Math.hypot(px - view.x, pz - view.z) * 2.3;
    view.x = px; view.z = pz;
    A.off *= Math.exp(-dt * 9);
    const hx = A.u.x * c + A.w.x * s, hz = A.u.z * c + A.w.z * s;
    setYaw(A.y0 + wrap(Math.atan2(-hx, -hz) - A.y0) + A.off);
    if (A.phi >= Math.PI / 2) { leg.off = A.off; leg.arc = null; }
  }
  function arrive() {
    const L = leg; leg = null;
    dir = L.face !== undefined ? L.face : L.d;
    reach(L.x, L.y);
    if (M.at(here.x, here.y) === 'E') { auto = false; v = 0; chamber(); return; }
    const t = T[key(here.x, here.y)];
    if (t && t.c === 'P' && !t.done) take(t);
    if (t && 'TMWY'.includes(t.c) && !t.done) find(t);
    if (t && t.c === 'L' && !run.crossed) checkpoint('ledge');
    if (t && t.c === 'C' && cauldronOpen() && !t.cauldron.lit)
      hint(run.recipe ? 'An old cauldron, and a shelf of bottles. Cast Hearthflare at the cold hearth under it, and brew the Phoenix Flame from your scorched page.' : 'An old cauldron, and a shelf of bottles, but nothing worth brewing yet. Somewhere in these passages there must be a recipe.', null, 'cauldron');
    if (L.stop) { auto = false; v = 0; view.yaw = yawOf(dir); }
  }
  // where you have walked: for the map, and for finding your feet again after a lost duel
  function note(x, y) {
    const k = key(x, y);
    if (!run.walked.includes(k)) run.walked.push(k);
    const l = run.trail[run.trail.length - 1];
    if (!l || l.x !== x || l.y !== y) { run.trail.push({ x, y }); if (run.trail.length > 12) run.trail.shift(); }
    slipped(k);
  }
  // the cold torches in reach of your wand: on the walls of the cell you stand in, or an open one beside it
  function torchesNear() {
    const c = cellAt(), out = [];
    st.sconces.forEach((S, i) => {
      if (S.lit) return;
      const dx = S.x - c.x, dy = S.y - c.y;
      if (Math.abs(dx) + Math.abs(dy) > 1 || ((dx || dy) && !passable(S.x, S.y))) return;
      const p = S.pos();
      if (Math.hypot(p.x - view.x, p.z - view.z) < 6.5) out.push(i);
    });
    return out;
  }
  // Hearthflare at a torch: it catches with a little flare, and burns on to show where you have been
  function lightTorches(list) {
    list.forEach((i, n) => ctx.wait(n * .16).then(() => {
      const S = st.sconces[i];
      if (!ctx.alive || S.lit) return;
      st.kindle(S); st.flare(S); sfx.flare(.6);
      if (!run.sconces.includes(i)) run.sconces.push(i);
      const p = world.project(S.pos());
      fx.sparkle(p.x, p.y, { n: 24, color: '#ffb060', speed: 220 });
      save.store();
    }));
  }
  // which way you lean: the wand (or pointer) to one side of the view, or ← / → held
  function readLean(dt) {
    let l = keyLean;
    if (!l && !holdMode() && wand.visible && !caster.cap.drawing) {
      // a little give either side of the line, so a wand held near it does not flicker
      const lo = lean < 0 ? .32 : .27, hi = lean > 0 ? .68 : .73;
      l = wand.x < lo ? -1 : wand.x > hi ? 1 : 0;
    }
    if (l !== lean) {
      if (lean && !leanUsed) { lastLean = lean; leanAge = 0; } else if (lean) lastLean = 0;
      leanHeld = 0; leanUsed = false;
    }
    lean = l; leanHeld += dt; leanAge += dt;
    const still = !leg && !auto && !busy && !turning && !flying && !inChamber;
    // (let go of ↑ partway along, just past a turning: you have stopped where you are, and a turning there still counts)
    const stopped = !still && holdMode() && halted && leg && !leg.arc && v < .05 && !busy && !turning && !flying && !inChamber;
    // the arrows: lit for the way you lean (or have just leaned, coming up to a turning); where the way divides
    // ahead of you, or where you stand, the open sides glow
    let ex = [], d = dir;
    if (still) ex = exits(here.x, here.y);
    else if (stopped) { const c = cellAt(); ex = exits(c.x, c.y).filter(e => { const n = at(e, c); return !barred(n.x, n.y); }); }
    else if (leg && !leg.arc && !busy && leg.face === undefined) {
      const a = ahead(leg, leg.d), e2 = exits(leg.x, leg.y).filter(e => e !== rev(leg.d));
      if (a > .6 && a < ARC + 3 && e2.length > 1) { ex = e2; d = leg.d; }
    }
    const queued = !still && !lean && leanAge < LEAN_MEM ? lastLean : 0;
    leanL.classList.toggle('on', lean < 0 || queued < 0); leanR.classList.toggle('on', lean > 0 || queued > 0);
    leanL.classList.toggle('can', ex.includes((d + 3) % 4)); leanR.classList.toggle('can', ex.includes((d + 1) % 4));
    // standing still, a lean held a moment turns you that way (at once, towards an open way)
    const open = lean && ex.includes((dir + (lean < 0 ? 3 : 1)) % 4);
    const need = keyLean ? 0 : open ? .15 : .45;
    for (const [e, s] of [[leanL, -1], [leanR, 1]]) e.style.setProperty('--k', (still || stopped) && lean === s ? clamp(leanHeld / Math.max(need, .01), 0, 1) : 0);
    if ((still || stopped) && lean && !leanUsed && leanHeld >= need) {
      leanUsed = true;                                           // once per lean
      if (still) sideTurn(lean);
      else if (ex.includes((dir + (lean < 0 ? 3 : 1)) % 4)) turnHere((dir + (lean < 0 ? 3 : 1)) % 4);
    }
  }
  // stopped partway along with the turning you want just behind or ahead: a step back (or on) to the middle of
  // that cell, turning to face the way as you come to it; then ↑ takes you down it
  function turnHere(nd) {
    const c = cellAt(), L = { x: c.x, y: c.y, d: dir, to: st.centre(c.x, c.y), stop: true, face: nd };
    leg = L; auto = true; halted = false;
  }
  async function sideTurn(s) {
    const nd = (dir + (s < 0 ? 3 : 1)) % 4, n = at(nd), r = ahead(here, dir);
    // waiting where the way divides: round the corner in a short arc, and on
    if (!halted && r > .5 && passable(n.x, n.y)) {
      if (barred(n.x, n.y)) {                                    // that way is barred: go up and face it
        const L = { x: here.x, y: here.y, d: dir };
        faceLeg(L, nd); leg = L; auto = true; return;
      }
      const next = arcLeg(nd, r);
      if (next) { leg = next; auto = true; return; }
    }
    await turnTo(nd);
    if (!halted) go();
  }

  // ---------- walking freely, with the keys ----------
  // With the mouse and keys you are not walked along the passages: ↑ (W) held walks you forward, ← / → (A / D) held
  // turn you, smoothly, and the stone stops you. Walking nearly along a passage, the way straightens out and you
  // drift to its middle, so you never scrape the walls; at a fork you simply turn and walk on.
  const R_ME = .7, TURN_MAX = 2.4, WALK_FREE = 3.3;
  let turnV = 0;
  const axisDir = () => ((Math.round(-view.yaw / (Math.PI / 2)) % 4) + 4) % 4;
  const solid = (x, y) => !passable(x, y) || barred(x, y);
  const fired = new Set();                                   // finds already walked into, so each is taken once
  function collide() {
    for (let it = 0; it < 2; it++) {
      const gx = Math.round(view.x / CELL), gy = Math.round(view.z / CELL);
      for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) {
        const x = gx + dx, y = gy + dy, c = st.centre(x, y);
        if ((dx || dy) && solid(x, y)) {
          const h = CELL / 2, qx = clamp(view.x, c.x - h, c.x + h), qz = clamp(view.z, c.z - h, c.z + h);
          const ox = view.x - qx, oz = view.z - qz, d = Math.hypot(ox, oz);
          if (d < R_ME && d > 1e-5) { view.x += ox / d * (R_ME - d); view.z += oz / d * (R_ME - d); }
        } else if ('RC'.includes(M.at(x, y))) {               // a brazier or the old cauldron, in the middle of its cell
          const ox = view.x - c.x, oz = view.z - c.z, d = Math.hypot(ox, oz), r = R_ME + 1.0;
          if (d < r && d > 1e-5) { view.x += ox / d * (r - d); view.z += oz / d * (r - d); }
        }
      }
    }
  }
  // what happens as you step into a cell, and as you come up to what lies in it
  function entered(c) {
    const t = T[key(c.x, c.y)];
    if (M.at(c.x, c.y) === 'E') { v = 0; chamber(); return; }
    if (t && t.c === 'L' && !run.crossed) checkpoint('ledge');
    if (t && t.c === 'C' && cauldronOpen() && !t.cauldron.lit)
      hint(run.recipe ? 'An old cauldron, and a shelf of bottles. Cast Hearthflare at the cold hearth under it, and brew the Phoenix Flame from your scorched page.' : 'An old cauldron, and a shelf of bottles, but nothing worth brewing yet. Somewhere in these passages there must be a recipe.', null, 'cauldron');
  }
  // With a finger or a wand you walk on by yourself (the space bar or Halt stops you), and steer by pointing: to the
  // left or right of the view and you turn that way, smoothly, for as long as you point there; back to the middle and
  // you straighten up along the nearest passage. A bend with only one way on is taken by itself; where the way
  // divides, or ends, you stop and wait for you to point.
  const WALK_AUTO = 2.6, TURN_POINT = 1.9;
  let pLean = 0, bend = -1, waitSaid = false;
  function pointLean() {
    // the pointer to one side of the view, and not up among the lights or down among the buttons; a little give either
    // side of the line, so a wand held near it does not flicker
    if (!wand.visible || caster.cap.drawing || wand.y < .1 || wand.y > .8) return (pLean = 0);
    const lo = pLean < 0 ? .32 : .27, hi = pLean > 0 ? .68 : .73;
    return (pLean = wand.x < lo ? -1 : wand.x > hi ? 1 : 0);
  }
  function roam(dt) {
    const keys = holdMode();
    const steer = keyLean || (keys ? 0 : pointLean());
    // turning: eased in and out, so the view never jerks round
    turnV += (steer * (keys || keyLean ? TURN_MAX : TURN_POINT) - turnV) * Math.min(1, dt * (steer ? 7 : 11));
    if (Math.abs(turnV) < .002) turnV = 0;
    view.yaw -= turnV * dt;
    // walking on by yourself: what lies ahead
    let want = keys ? (fwdHeld ? WALK_FREE : 0) : halted ? 0 : WALK_AUTO;
    if (!keys) {
      const c = cellAt(), ad = axisDir(), f = at(ad, c);
      if (steer || halted) bend = -1;
      if (bend >= 0) {                                       // rounding a bend: on round it, a little slower
        const off = wrap(yawOf(bend) - view.yaw), r = TURN_POINT * 1.15 * dt;
        view.yaw += clamp(off, -r, r);
        if (Math.abs(off) < .02) { view.yaw += off; bend = -1; }
        want *= .6;
      } else if (!steer && solid(f.x, f.y) && Math.abs(wrap(view.yaw - yawOf(ad))) < .3) {
        const sides = [(ad + 3) % 4, (ad + 1) % 4].filter(e => { const n = at(e, c); return !solid(n.x, n.y); });
        const a = ahead(c, ad);
        if (sides.length === 1 && a < 1.3) bend = sides[0];  // only one way on: take it
        else if (a < .25) {                                  // the way divides, or ends: stop, and wait to be told
          want = 0;
          if (sides.length > 1 && !waitSaid && v < .3) { waitSaid = true; banner('The way divides. Point left or right to choose.', 2600); }
        }
      }
      want *= 1 - .45 * Math.min(1, Math.abs(turnV) / TURN_MAX);
    }
    // walking: speeding up and slowing down rather than starting and stopping dead
    v += clamp(want - v, -BRAKE * 1.3 * dt, ACC * dt);
    const x0 = view.x, z0 = view.z, fx = -Math.sin(view.yaw), fz = -Math.cos(view.yaw);
    if (v > 1e-3) {
      view.x += fx * v * dt; view.z += fz * v * dt;
      view.bob += v * dt * 2.3;
      if (!steer && bend < 0) {
        // nearly along a passage: straighten up, and drift to its middle if there is stone either side
        const ad = axisDir(), off = wrap(view.yaw - yawOf(ad));
        if (Math.abs(off) < (keys ? .62 : .8)) view.yaw -= off * Math.min(1, dt * 5 * Math.min(1, v / 1.2));   // (pointing, any way you were nearer to)
        const c = cellAt(), C = st.centre(c.x, c.y), l = at((ad + 3) % 4, c), r = at((ad + 1) % 4, c);
        if (solid(l.x, l.y) && solid(r.x, r.y)) {
          const k = Math.min(1, dt * 3 * v / WALK_FREE);
          if (ad % 2 === 0) view.x += (C.x - view.x) * k; else view.z += (C.z - view.z) * k;
        }
      }
    } else {
      v = 0;
      // standing, having let go of a turn: settle gently square to the nearest way
      if (!steer && bend < 0 && Math.abs(turnV) < .3) { const off = wrap(view.yaw - yawOf(axisDir())); if (Math.abs(off) < (keys ? .35 : .8)) view.yaw -= off * Math.min(1, dt * 3); }
    }
    collide();
    // up against stone, or a brazier: you are not getting anywhere, so you are not walking (no trudging on the spot)
    if (v > .4 && dt > 0) { const prog = ((view.x - x0) * fx + (view.z - z0) * fz) / dt; if (prog < v * .5) v = Math.max(0, prog); }
    dir = axisDir(); run.d = dir;
    const c = cellAt();
    if (!keys) {
      // the arrows at the sides: lit the way you point; where you have stopped, the open ways glow
      const stopped = v < .2 && !steer;
      leanL.classList.toggle('on', steer < 0); leanR.classList.toggle('on', steer > 0);
      for (const [e, s] of [[leanL, 3], [leanR, 1]]) { const n = at((dir + s) % 4, c); e.classList.toggle('can', stopped && !solid(n.x, n.y)); }
    }
    if (c.x !== here.x || c.y !== here.y) { reach(c.x, c.y); entered(c); if (inChamber || busy) return; }
    // walk up to a flask or a find, and it is yours
    const t = T[key(here.x, here.y)];
    if (t && !t.done && !fired.has(t) && ('P' === t.c || 'TMWY'.includes(t.c))) {
      const C = st.centre(here.x, here.y);
      if (Math.hypot(view.x - C.x, view.z - C.z) < 2.2) { fired.add(t); if (t.c === 'P') take(t); else find(t); }
    }
  }

  // ---------- the snow-knights on their rounds, and what they see ----------
  // Each snow-knight walks the cells of its rounds, stopping now and then to look about (down the side passages
  // too), and sees along a cone in front of it, drawn pale on the floor: as far as SIGHT, and never through stone or
  // a shut door. Step into a cone and it notices you (a ? over it, then a !): stay in sight a moment and it comes
  // for you, and you duel it. Bump into one and it knows you are there. Under Glassveil a snow-knight sees nothing,
  // and only stands aside, puzzled, if you brush past it. The Rime Warden stands at the last door, and sees
  // through any veil.
  let veilT = 0;
  const SIGHT = 8.5, HALF = .52, KNIGHT_WALK = 1.35, RAYS = 18;
  let graceT = 2.5;                                          // a moment to find your feet before anything can see you
  const yawTo = d => Math.atan2(DIRS[d][0], DIRS[d][1]);    // a knight's yaw, facing the way d
  const sightStop = (x, y) => { if (!passable(x, y) || isGap(x, y)) return true; const b = blocker(x, y); return !!b && b.c !== 'G'; };
  function sightLen(x, z, dx, dz, r) {
    for (let s = .3; s <= r; s += .25) if (sightStop(Math.round((x + dx * s) / CELL), Math.round((z + dz * s) / CELL))) return s;
    return r;
  }
  const knights = Object.values(T).filter(t => t.knight && !isDone(key(t.x, t.y)));
  for (const t of knights) {
    const K = KNIGHTS[key(t.x, t.y)] || {}, p = st.centre(t.x, t.y), warden = t.c === 'G', yaw = yawTo(t.from);
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.BufferAttribute(new Float32Array((RAYS + 2) * 3), 3));
    const idx = []; for (let i = 1; i <= RAYS; i++) idx.push(0, i, i + 1); geo.setIndex(idx);
    const cone = new THREE.Mesh(geo, new THREE.MeshBasicMaterial({ color: warden ? 0xff5a4a : 0x8fd8ff, transparent: true, opacity: .16, blending: THREE.AdditiveBlending, depthWrite: false, fog: false, side: THREE.DoubleSide }));
    cone.renderOrder = 3; cone.frustumCulled = false; st.root.add(cone);
    t.w = { x: p.x, z: p.z, yaw, aim: yaw, cell: { x: t.x, y: t.y }, to: null, prev: null, mode: warden ? 'guard' : 'look', back: null, timer: rand(.6, 2.2), sus: 0, cone,
      patrol: new Set(K.patrol || []), warden, range: warden ? 9.5 : SIGHT, half: warden ? .75 : HALF };
  }
  ctx.cleanups.push(() => { for (const t of knights) t.w.cone.removeFromParent(); });
  const turnYaw = (w, to, rate, dt) => { const d = wrap(to - w.yaw); w.yaw += clamp(d, -rate * dt, rate * dt); };
  // the ways on from a knight's cell: inside its rounds, and through nothing still shut
  const walks = w => [0, 1, 2, 3].map(d => ({ x: w.cell.x + DIRS[d][0], y: w.cell.y + DIRS[d][1] })).filter(n => w.patrol.has(key(n.x, n.y)) && passable(n.x, n.y) && !barred(n.x, n.y));
  // somewhere to look: down one of the open ways from where it stands, side passages too
  function lookAbout(w) {
    const ds = [0, 1, 2, 3].filter(d => passable(w.cell.x + DIRS[d][0], w.cell.y + DIRS[d][1]));
    w.mode = 'look'; w.timer = rand(1, 2.4);
    w.aim = ds.length ? yawTo(ds[Math.floor(Math.random() * ds.length)]) : w.yaw;
  }
  function nextCell(w) {
    const ex = walks(w);
    if (!ex.length) { lookAbout(w); return; }
    const on = ex.filter(n => !w.prev || n.x !== w.prev.x || n.y !== w.prev.y);
    const pick = on.length && Math.random() < .85 ? on : ex;            // on round its rounds, now and then back
    w.to = pick[Math.floor(Math.random() * pick.length)]; w.mode = 'walk';
  }
  function knightStep(t, dt) {
    const w = t.w, kn = t.knight;
    let moving = 0;
    if (w.mode === 'alert') turnYaw(w, w.aim, 1.4, dt);             // it has seen something: it stops, and turns to it
    else if (w.mode === 'aside') {                                    // brushed past under Glassveil: it looks at the wall
      turnYaw(w, w.aim, 3, dt);
      if ((w.timer -= dt) <= 0) { w.mode = w.back || 'look'; w.timer = rand(.6, 1.4); }
    } else if (w.mode === 'look') {
      turnYaw(w, w.aim, 2.2, dt);
      if ((w.timer -= dt) <= 0) { if (Math.random() < .35) lookAbout(w); else nextCell(w); }
    } else if (w.mode === 'walk') {
      const c = st.centre(w.to.x, w.to.y), dx = c.x - w.x, dz = c.z - w.z, d = Math.hypot(dx, dz);
      if (d > .02) {
        const want = Math.atan2(dx, dz);
        turnYaw(w, want, 3, dt);
        if (Math.abs(wrap(want - w.yaw)) < .35) { const s = Math.min(d, KNIGHT_WALK * dt); w.x += dx / d * s; w.z += dz / d * s; moving = 1; }
      } else {
        w.prev = w.cell; w.cell = w.to; w.to = null;
        if (Math.random() < .3) lookAbout(w); else nextCell(w);
      }
    }
    kn.moving += (moving - kn.moving) * Math.min(1, dt * 6);
    kn.g.position.set(w.x - t.g.position.x, 0, w.z - t.g.position.z);
    kn.g.rotation.y = w.yaw;
  }
  // whether it sees you now; true once it has seen you long enough to come for you
  function watch(t, dt) {
    const w = t.w, dx = view.x - w.x, dz = view.z - w.z, d = Math.hypot(dx, dz);
    const veiled = veilT > 0 && !w.warden;
    let sees = false;
    if (!veiled && graceT <= 0) {
      if (d < 1.8) sees = true;
      else if (d < w.range && Math.abs(wrap(Math.atan2(dx, dz) - w.yaw)) < w.half && sightLen(w.x, w.z, dx / d, dz / d, d) >= d - .05) sees = true;
    }
    if (veiled && d < 2 && !['aside', 'guard'].includes(w.mode)) {
      w.back = w.mode === 'walk' ? 'walk' : 'look'; w.mode = 'aside'; w.timer = 2.4; w.aim = w.yaw + (Math.random() < .5 ? 1.6 : -1.6);
      sfx.whoosh?.(.3, 0);
    }
    w.sus = sees ? Math.min(1, w.sus + dt * (d < 4.5 ? 2.4 : 1.4) * (w.warden ? 1.8 : 1)) : Math.max(0, w.sus - dt * .5);
    if (sees && !['guard', 'alert', 'aside'].includes(w.mode)) { w.back = w.mode === 'walk' ? 'walk' : 'look'; w.mode = 'alert'; sfx.tick?.(); }
    if (w.mode === 'alert') {
      w.aim = Math.atan2(dx, dz);
      if (!sees && w.sus <= 0) { w.mode = w.back || 'look'; w.timer = rand(.5, 1); }
    }
    return w.sus >= 1;
  }
  function drawCone(t) {
    const w = t.w, a = w.cone.geometry.attributes.position, y = .14;
    a.setXYZ(0, w.x, y, w.z);
    for (let i = 0; i <= RAYS; i++) {
      const ang = w.yaw - w.half + 2 * w.half * i / RAYS, dx = Math.sin(ang), dz = Math.cos(ang);
      const r = sightLen(w.x, w.z, dx, dz, w.range);
      a.setXYZ(i + 1, w.x + dx * r, y, w.z + dz * r);
    }
    a.needsUpdate = true;
    const veiled = veilT > 0 && !w.warden;
    w.cone.material.opacity = (veiled ? .1 : .3) + w.sus * .35 + (w.warden ? .05 : 0);
    w.cone.material.color.setHex(w.sus > .05 ? 0xffa040 : w.warden ? 0xff5a4a : 0x8fd8ff);
  }
  // the ? and then the ! over a knight that has noticed you
  ctx.onDraw(g => {
    for (const t of knights) {
      const w = t.w;
      if (t.done || w.sus <= .03 || document.body.classList.contains('mz-duelling')) continue;
      const v = V(w.x, t.c === 'G' ? 4.0 : 3.1, w.z).project(st.camera);
      if (v.z > 1 || v.z < -1) continue;
      const x = (v.x * .5 + .5) * innerWidth, y = (-v.y * .5 + .5) * innerHeight;
      g.save(); g.font = '700 40px Cinzel, Georgia, serif'; g.textAlign = 'center'; g.textBaseline = 'bottom';
      g.globalAlpha = Math.min(1, w.sus * 2.5); g.fillStyle = w.sus > .66 ? '#ff7a3a' : '#ffe08a'; g.shadowColor = 'rgba(0,0,0,.9)'; g.shadowBlur = 10;
      g.fillText(w.sus > .66 ? '!' : '?', x, y); g.restore();
    }
  });
  // got past a knight unseen, to where it never walks: you slipped by it
  function slipped(k) {
    for (const t of knights) {
      const id = key(t.x, t.y), K = KNIGHTS[id];
      if (!K || K.past !== k || t.done || run.sneak.includes(id)) continue;
      run.sneak.push(id);
      award(10, 'a snow-knight slipped past unseen');
      banner('You slipped past the snow-knight unseen.', 2400);
      showHud(); save.store();
    }
  }

  // ---------- your spells ----------
  const target = cs => {
    const n = nearby().filter(o => cs.includes(o.t.c));
    return n.find(o => o.d === dir) || n[0] || null;
  };
  // where a spell leaves from on screen: the wand in your figure's hand (seen from behind), or in yours
  const tip = () => (st.tp > .5 && st.avatarTip ? world.project(st.avatarTip.getWorldPosition(V(0, 0, 0)).add(V(0, .3, 0))) : world.wandTip()) || { x: innerWidth * .62, y: innerHeight * .68 };
  const used = id => { if (!run.used.includes(id)) run.used.push(id); };
  const caster = makeCaster(ctx, {
    allowed: () => inChamber ? ['hearthflare', 'candelume', ...(can('lanternsight') ? ['lanternsight'] : [])] : allowed,
    onCast: id => cast(id),
  });
  caster.active = false;
  async function cast(id) {
    me.react('cast');
    const p = tip(), sp = SPELLS[id];
    fx.sparkle(p.x, p.y, { n: 30, color: sp.color, speed: 260 });
    world.flickWand(1);
    const nothing = () => floatText(`${sp.name}… but nothing answers`, p.x, p.y - 60, '#c9b9a8', 20);
    if (inChamber) {
      if (id === 'hearthflare' && onLantern) onLantern();
      else if (id === 'candelume') brighten(.9);
      else if (id === 'lanternsight' && unveil) { used(id); unveil(); }
      return;
    }
    if (id === 'candelume') {
      used(id);
      brighten(.78);
      const h = target(['H']);
      if (h && !can('lanternsight')) reveal(h.t);
      return;
    }
    if (id === 'lanternsight') {
      used(id);
      const h = nearbyH(2);
      if (h) { reveal(h); return; }
      showWay(); brighten(.5); return;
    }
    if (id === 'glassveil') {
      used(id);
      veilT = run.scroll && known.includes('glassveil') ? VEIL * 2 : VEIL; sfx.shield();
      document.body.classList.add('mz-veiled'); document.body.classList.remove('mz-veil-ending');
      banner('You fade from sight.', 1600);
      return;
    }
    if (id === 'hithercall') {
      if (callBroom && onLedge()) { used(id); if (run.thawed) callBroom(); else heldFast(); return; }
      nothing(); return;
    }
    if (id === 'thawsplash' && onLedge() && !run.thawed && !busy) { used(id); thawBroom(); return; }
    if (busy || flying) { sfx.fizz(); return; }
    if (id === 'hearthflare') {
      const c = target(['C']);
      if (c) { used(id); lightCauldron(); return; }
      const ice = target(['I']);                                  // fire melts the wall of ice
      if (ice) { used(id); solve(ice.t); return; }
      const r = target(['R']), ts = torchesNear();
      if (!r && !ts.length) { nothing(); return; }
      used(id);
      if (r) light(r.t);
      if (ts.length) lightTorches(ts);
      return;
    }
    const wantC = { ribbonundo: 'D', driftaloft: 'B' }[id];
    const ob = target(['I', 'D', 'B']);
    if (ob && ob.t.c === 'I' && id === 'thawsplash') { sfx.misfire(); floatText('Water on ice only freezes thicker. Fire would melt it', innerWidth / 2, innerHeight * .4, '#bfe3ff', 22); return; }
    if (!ob || !wantC) { nothing(); return; }
    if (ob.t.c !== wantC) { sfx.misfire(); floatText(`The ${NOUN[ob.t.c]} will not answer to ${sp.name}`, innerWidth / 2, innerHeight * .4, '#c9b9a8', 22); return; }
    used(id); solve(ob.t);
  }
  function brighten(to) {
    const from = st.light;
    if (to <= from) return;
    sfx.sparkle();
    tween(.6, k => { st.light = lerp(from, to, k); });
  }
  const nearbyH = r => Object.values(T).find(t => t.c === 'H' && !isDone(key(t.x, t.y)) && Math.abs(t.x - here.x) <= r && Math.abs(t.y - here.y) <= r) || null;

  // Lanternsight with nothing hidden near: motes of light drift a few cells along the way to the flame
  function showWay() {
    const prev = {}, todo = [here], k0 = key(here.x, here.y);
    prev[k0] = null;
    let end = null;
    while (todo.length) {
      const c = todo.shift();
      if (M.at(c.x, c.y) === 'E') { end = c; break; }
      for (const d of [0, 1, 2, 3]) {
        const n = at(d, c), kk = key(n.x, n.y);
        if (prev[kk] !== undefined || !M.open(n.x, n.y)) continue;
        prev[kk] = c; todo.push(n);
      }
    }
    if (!end) return;
    const path = [];
    for (let c = end; c && key(c.x, c.y) !== k0; c = prev[key(c.x, c.y)]) path.unshift(c);
    const motes = path.slice(0, 4).map((c, i) => {
      const g = glow(0x9fe0ff, .7, 0); const p = st.centre(c.x, c.y); g.position.set(p.x, .4, p.z); st.root.add(g);
      return { g, i };
    });
    sfx.chime();
    tween(5, k => {
      for (const m of motes) {
        const kk = clamp(k * 5 - m.i * .35, 0, 1);
        m.g.material.opacity = Math.sin(kk * Math.PI) * .85;
        m.g.position.y = .4 + Math.sin(k * 20 + m.i) * .08;
      }
    }).then(() => motes.forEach(m => st.root.remove(m.g)));
  }

  // ---------- the puzzles ----------
  // put a thing in its finished state (now, or as it was when you left)
  function settle(t, instant) {
    if (!t) return;
    t.done = true;
    if (t.c === 'I') { t.g.visible = false; }
    else if (t.c === 'D') { (t.leaf || t.hinge).rotation.y = 1.75; if (t.lock) t.lock.visible = false; }
    else if (t.c === 'B') { t.beams.visible = false; t.rubble.visible = false; }
    else if (t.c === 'H') { for (const f of t.faces) f.f.visible = false; }
    else if (t.knight) { t.knight.fall(); if (instant) { t.knight.fade = 0; t.knight.g.visible = false; } }
  }
  // once a way is open, walk on through it (unless you stopped yourself)
  // on again, through what was just opened (turning to it first if it stood to one side)
  const onward = async (t = null) => {
    if (halted) return;
    const d = t ? [0, 1, 2, 3].find(k => { const p = at(k); return p.x === t.x && p.y === t.y; }) : undefined;
    if (d !== undefined && d !== dir) await turnTo(d);
    go();
  };
  async function solve(t) {
    busy = true; leg = null; auto = false;
    const k = key(t.x, t.y);
    if (t.c === 'I') {
      // Hearthflare: a gout of fire from the wand, and the ice slumps away in a hiss of steam
      sfx.flare(1.2); st.shake = .15;
      const mats = [];
      t.g.traverse(o => { if (o.material) { const m = o.material = o.material.clone(); m.transparent = true; mats.push([m, m.opacity]); if (m.emissive) m.emissive.setHex(0x6a2a08); } });
      const fire = flame(0xff7a2a, 3.2); fire.position.set(0, 1.4, 0); t.g.add(fire);
      setTimeout(() => sfx.bubble(), 500);
      await tween(2.2, q => {
        for (const [m, o] of mats) m.opacity = o * (1 - q);
        t.g.scale.y = 1 - q * .6; t.g.position.y = -q * .2;
        fire.tick(performance.now() / 1000); fire.scale.setScalar(1.2 - q);
        if (Math.random() < .5) { const p = world.project(t.g.getWorldPosition(V(0, 0, 0)).add(V((Math.random() - .5) * 3, 1 + Math.random() * 2, 0))); fx.sparkle(p.x, p.y, { n: 3, color: Math.random() < .6 ? '#ff9a3a' : '#e8f6ff', speed: 90, life: .7 }); }
      });
      t.g.remove(fire);
      t.g.visible = false;
    } else if (t.c === 'D') {
      sfx.block();
      if (t.lock) await tween(.5, q => { t.lock.position.y -= .02 * q; t.lock.rotation.z = q * .8; });
      if (t.lock) t.lock.visible = false;
      sfx.doors();
      const leaf = t.leaf || t.hinge;
      await tween(1.4, q => { leaf.rotation.y = 1.75 * q; });   // away from you, into the room beyond
    } else if (t.c === 'B') {
      sfx.whoosh();
      const b = t.beams, r = t.rubble, y0 = b.position.y;
      await tween(1.8, q => {
        b.position.y = y0 + q * 3.6; b.rotation.z = q * .5;
        r.position.y = q * 2.4; r.scale.setScalar(1 - q * .8);
      });
      b.visible = false; r.visible = false; sfx.plop();
    }
    run.solved.push(k); t.done = true;
    award(5, 'a way opened in the frozen passages');
    save.store();
    busy = false; onward(t);
  }
  async function reveal(t) {
    if (t.done || busy) return;
    busy = true; leg = null; auto = false;
    sfx.chime();
    await tween(.9, q => { for (const f of t.faces) f.runes.material.opacity = q; });
    sfx.doors(); st.shake = .5;
    await tween(1.8, q => { for (const f of t.faces) { f.f.position.y = -q * 4.6; f.runes.material.opacity = 1 - q; } });
    for (const f of t.faces) f.f.visible = false;
    run.solved.push(key(t.x, t.y)); t.done = true;
    award(5, 'a hidden passage found');
    save.store();
    busy = false; onward(t);
  }
  function light(t) {
    const S = t.brazier;
    st.kindle(S); sfx.flare(); sfx.success?.();
    run.braziers.push(key(t.x, t.y));
    const from = st.light;
    tween(1.2, q => { st.light = lerp(from, 1, q); });
    award(2, 'a brazier lit in the dark');
    const p = world.project(S.pos());
    fx.sparkle(p.x, p.y, { n: 50, color: '#ffb060', speed: 300 });
    showHud(); save.store();
  }
  function take(t) {
    t.done = true; run.took.push(key(t.x, t.y));
    if (SAT.addPotion && POTIONS[t.potion] && ['healing', 'focus', 'thunder'].includes(t.potion)) { SAT.addPotion(t.potion, 1); syncSat(); }   // into your satchel, to keep after tonight too
    else run.potions[t.potion] = (run.potions[t.potion] || 0) + 1;
    sfx.bubble();
    const p = world.project(t.flask.getWorldPosition(V(0, 0, 0)));
    fx.sparkle(p.x, p.y, { n: 30, color: POTIONS[t.potion].color, speed: 200 });
    tween(.6, q => { t.flask.scale.setScalar(1 - q); t.flask.position.y += .02; }).then(() => { t.flask.visible = false; });
    banner(`Found: ${POTIONS[t.potion].name}. Into your satchel.`, 2400); me.react('cheer');
    flyToBag(p);
    showHud(); save.store();
  }
  // a find going into the satchel: a little trail of light to it
  function flyToBag(p) {
    const r = bagBtn.getBoundingClientRect(), q = { x: r.left + r.width / 2, y: r.top + r.height / 2 };
    tween(.7, k => { if (Math.random() < .7) fx.sparkle(lerp(p.x, q.x, k), lerp(p.y, q.y, k) - Math.sin(k * Math.PI) * 80, { n: 2, color: '#ffe2a0', speed: 40, life: .5 }); })
      .then(() => { bagBtn.classList.remove('got'); void bagBtn.offsetWidth; bagBtn.classList.add('got'); });
  }
  // the finds down the side passages: first a spell, then a recipe, then the map, and a Turnback Draught or two
  function find(t) {
    t.done = true; run.found.push(key(t.x, t.y));
    const p = world.project(t.flask.getWorldPosition(V(0, 0, 0)));
    tween(.6, q => { t.flask.scale.setScalar(1 - q); t.flask.position.y += .02; }).then(() => { t.flask.visible = false; });
    if (t.c === 'T') {
      run.turnback++;
      sfx.bubble(); fx.sparkle(p.x, p.y, { n: 34, color: '#c4a8ff', speed: 200 });
      banner('Found: a Turnback Draught. If the night goes wrong, it will turn it back a little way.', 3400);
      flyToBag(p);
    } else if (t.c === 'W') {
      // a spell scroll: Glassveil, written out by someone who came this way before you
      const had = known.includes('glassveil');
      run.scroll = true;
      if (!allowed.includes('glassveil')) allowed.push('glassveil');
      sfx.chime(); fx.sparkle(p.x, p.y, { n: 40, color: '#9fd8ff', speed: 220 });
      if (had) banner('Found: a Glassveil scroll, the ink still fresh. Your Glassveil will hold twice as long down here.', 4200);
      else banner('Found: a spell scroll. Glassveil: draw it, and the snow-knights cannot see you.', 4200);
      if (SAT.learned) SAT.learned(ctx, { spell: 'glassveil' });
    } else if (t.c === 'Y') {
      run.recipe = true;
      sfx.chime(); fx.sparkle(p.x, p.y, { n: 40, color: PHOENIX.hex, speed: 220 });
      banner('Found: a scorched page. A recipe: the Phoenix Flame, hot enough to keep out any cold.', 4200);
      recipeCard();
      flyToBag(p);
    } else {
      run.map = true;
      sfx.chime(); fx.sparkle(p.x, p.y, { n: 30, color: '#ffe2a0', speed: 180 });
      banner('Found: an old map. It draws itself wherever you walk.', 3000);
    }
    showHud(); drawMap(); save.store(); me.react('cheer');
  }
  // the recipe, as found: a scorched page you can read (it stays in your satchel)
  function recipeCard() {
    const card = el('div', { class: 'mz-recipe panel parchment', role: 'status', title: 'Click to put it away' },
      el('p', { class: 'mz-recipe-kind', text: 'A scorched page' }),
      el('div', { class: 'mz-recipe-flask', html: flaskImg('phoenix', 70, { color: PHOENIX.hex }) }),
      el('h3', { text: PHOENIX.name }), el('p', { class: 'use', text: PHOENIX.use }),
      el('ol', { class: 'steps' }, PHOENIX.steps.map(s => el('li', { html: stepHTML(s) }))),
      el('p', { class: 'mz-recipe-into', text: 'Into your satchel · brew it at the old cauldron' }));
    ctx.ui.append(card);
    const away = () => { card.classList.add('away'); setTimeout(() => card.remove(), 600); };
    card.addEventListener('pointerdown', e => { e.stopPropagation(); away(); });
    ctx.wait(9).then(away);
  }
  // The old cauldron: cast Hearthflare at it and you brew the Phoenix Flame there, exactly as in the Potions class
  // (cauldron.js, in the mazebrew scene below): the recipe's steps on a card, the jars on the shelf, the spoon.
  // Without the recipe there is nothing worth brewing.
  async function lightCauldron() {
    if (!cauldronOpen()) { floatText('The cauldron has gone cold', innerWidth / 2, innerHeight * .4, '#c9b9a8', 22); return; }
    if (!run.recipe) {
      sfx.fizz();
      hint('A cold cauldron and a shelf of bottles, but nothing worth brewing yet. Somewhere in these passages there must be a recipe.', null, 'cauldron');
      return;
    }
    busy = true; leg = null; auto = false; hint(null);
    st.kindle(cauldron.cauldron); sfx.flare();
    await ctx.wait(.9);
    if (!ctx.alive) return;
    F.brew = 'phoenix'; run.light = st.light; save.store();
    ctx.go('mazebrew');
  }
  // the potions you can only find out for yourself, drunk from the satchel
  function drinkFound(id) {
    if (!(run.potions[id] > 0)) return;
    run.potions[id]--; me.react('drink');
    sfx.bubble(); setTimeout(() => sfx.sparkle(), 300);
    if (id === 'lantern') {
      let n = 0;
      st.sconces.forEach((S, i) => {
        if (S.lit) return;
        ctx.wait((n++) * .06).then(() => { if (!ctx.alive || S.lit) return; st.kindle(S); st.flare(S); if (!run.sconces.includes(i)) run.sconces.push(i); });
      });
      sfx.flare(1.2); flashVignette('heal');
      banner(n ? `Every torch in the passages catches at once (${n} of them).` : 'Every torch is already burning.', 3600);
    } else if (id === 'glowsap') {
      brighten(1); flashVignette('heal');
      banner('Your light burns bright again.', 2800);
    }
    showHud(); save.store();
  }
  // ---------- your satchel ----------
  let warmT = 0, cold = 0;
  // Down here you drink only the Phoenix Flame (key 1, its button, or from the satchel): the duelling potions stay
  // in the satchel until a duel clips them to your belt.
  function drink(id) {
    if (busy && !flying || inChamber || document.body.classList.contains('mz-duelling')) return;
    if (id !== 'phoenix') { if (POTIONS[id]) floatText(`${POTIONS[id].name}: for a duel. It goes on your belt when one starts`, innerWidth / 2, innerHeight * .4, '#c9b9a8', 22); return; }
    if (!hotCocoa()) { sfx.fizz(); floatText(run.recipe ? 'No Phoenix Flame yet: brew it at the old cauldron' : 'Nothing warm to drink', innerWidth / 2, innerHeight * .4, '#c9b9a8', 22); return; }
    run.potions.phoenix--; run.drank = (run.drank || 0) + 1; me.react('drink');
    sfx.bubble(); setTimeout(() => sfx.flare(.8), 300);
    warmT = WARM; const c0 = cold; tween(1.2, k => { cold = lerp(c0, 0, k); });
    brighten(Math.min(1, st.light + .25));
    flashVignette('heal');
    floatText('Fire runs through you', innerWidth / 2, innerHeight * .42, '#ffb070', 26);
    showHud(); save.store();
  }

  // ---------- the satchel, opened: a game's inventory ----------
  // A grid of slots, everything you carry in one, its count in the corner; choose one to read about it (and drink
  // it, read it or look at it) at the side. The passages stand still while it is open, as for the book.
  let satchelOpen = null;
  function carried() {
    const hot = hotCocoa(), out = [];
    out.push({ id: 'book', name: 'Book of Charms and Potions', pic: BOOK_SVG,
      text: 'Every spell you have learned and the four you keep to hand, and how to brew every potion you made in class. The recipes are under Potions.',
      act: 'Read it', go: () => openBook({}) });
    if (hot || warmT > 0) out.push({ id: 'phoenix', name: PHOENIX.name, count: hot, pic: flaskImg('phoenix', 76, { color: PHOENIX.hex }), tag: warmT > 0 ? 'burning' : null,
      text: PHOENIX.use + (warmT > 0 ? ' It is burning in you now.' : ' Drink one on the ledge above the chasm (key 1).'), act: hot && !(warmT > 0) ? 'Drink one' : null, go: () => drink('phoenix') });
    if (run.recipe) out.push({ id: 'recipe', name: 'A scorched page', pic: flaskImg('phoenix', 76, { color: PHOENIX.hex }),
      text: 'The recipe for the Phoenix Flame: ' + PHOENIX.steps.map(stepText).join(', then ') + '. Brew it at the old cauldron.', act: 'Read it', go: () => recipeCard() });
    if (run.scroll) out.push({ id: 'scroll', name: 'Glassveil scroll', pic: `<span class="bag-medal">${medallion('glassveil', 70)}</span>`,
      text: 'Draw this shape and the wandering snow-knights cannot see you for a while. Only the Rime Warden sees through it, so it must be duelled. Cast it before you step into a knight’s cone of sight.' });
    for (const id of ['healing', 'focus', 'thunder']) {
      const n = run.potions[id] || 0;
      if (!n) continue;
      const P = POTIONS[id];
      out.push({ id, name: P.name, count: n, pic: flaskImg(id, 76),
        text: `For a duel: ${P.does.toLowerCase()}. When a snow-knight sees you, up to four of your potions are clipped to your belt; drink one with its key (${P.key}) while you fight.` });
    }
    for (const [id, D] of Object.entries(DISCOVERIES)) {
      const n = run.potions[id] || 0;
      if (n) out.push({ id, name: D.name, count: n, pic: flaskImg(id, 76, { color: D.color }), text: D.does + ' You found it out yourself, at the old cauldron.', act: 'Drink one', go: () => drinkFound(id) });
    }
    if (run.turnback) out.push({ id: 'turnback', name: 'Turnback Draught', count: run.turnback, pic: flaskImg('turnback', 76, { color: '#c4a8ff' }),
      text: 'If a duel, the chasm or the Flame goes wrong, you drink it without thinking, and only that stretch of the night starts over.' });
    if (run.map) out.push({ id: 'map', name: 'An old map', pic: MAP_SVG, text: 'It draws itself wherever you walk. It hangs in the corner of your view: the gold arrow is you.' });
    return out;
  }
  function openSatchel(pick) {
    if (satchelOpen) { satchelOpen(); return; }
    if (document.body.classList.contains('mz-duelling') || bookOpen()) return;
    sfx.page ? sfx.page() : sfx.click();
    const items = carried(), SLOTS_N = Math.max(12, Math.ceil(items.length / 4) * 4);
    let sel = Math.max(0, items.findIndex(o => o.id === pick));
    const grid = el('div', { class: 'bag-grid', role: 'listbox', 'aria-label': 'What you carry' });
    const pic = el('div', { class: 'bag-big' }), name = el('h3'), text = el('p'), act = el('button', { class: 'btn small', 'data-wand': true });
    const side = el('div', { class: 'bag-side' }, pic, name, text, act);
    function draw() {
      grid.replaceChildren(...Array.from({ length: SLOTS_N }, (_, i) => {
        const o = items[i];
        if (!o) return el('div', { class: 'bag-slot empty' });
        return el('button', { class: 'bag-slot' + (i === sel ? ' sel' : ''), 'data-wand': true, role: 'option', 'aria-selected': String(i === sel), title: o.name, 'aria-label': o.name + (o.count ? `, ${o.count}` : ''),
          onclick: () => { sfx.click(); sel = i; draw(); } },
          el('span', { class: 'bag-pic', html: o.pic }), o.count ? el('em', { text: '×' + o.count }) : null, o.tag ? el('i', { class: 'bag-tag ' + (o.tag === 'cold' ? 'cold' : 'hot'), text: o.tag }) : null);
      }));
      const o = items[sel];
      pic.innerHTML = o.pic; name.textContent = o.name; text.textContent = o.text;
      act.hidden = !o.act; act.textContent = o.act || '';
      act.onclick = () => { const go = o.go; close(); go && go(); };
    }
    const panel = el('div', { class: 'bag-wrap', role: 'dialog', 'aria-modal': 'true', 'aria-label': 'Your satchel' },
      el('div', { class: 'panel parchment bag' },
        el('div', { class: 'bag-head' }, el('span', { class: 'bag-icon', html: BAG_SVG }), el('h2', { text: 'Your satchel' }),
          el('button', { class: 'btn ghost small bag-close', 'data-wand': true, text: 'Close', onclick: () => close() })),
        el('div', { class: 'bag-body' }, grid, side)));
    panel.addEventListener('mousedown', e => e.stopPropagation());
    const onKey = e => {
      if (e.key === 'Escape' || e.key === 'i' || e.key === 'I') { e.preventDefault(); e.stopPropagation(); close(); return; }
      const step = { ArrowLeft: -1, ArrowRight: 1, ArrowUp: -4, ArrowDown: 4 }[e.key];
      if (step) { e.preventDefault(); e.stopPropagation(); sel = clamp(sel + step, 0, items.length - 1); draw(); return; }
      e.stopPropagation();
    };
    function close() {
      if (!satchelOpen) return;
      satchelOpen = null; removeEventListener('keydown', onKey, true); panel.remove(); sfx.click();
      book.dispatchEvent(new Event('close'));
    }
    satchelOpen = close;
    addEventListener('keydown', onKey, true);
    ctx.cleanups.push(close);
    draw();
    document.body.append(panel);
    book.dispatchEvent(new Event('open'));
  }
  {
    const onI = e => { if ((e.key === 'i' || e.key === 'I') && !e.repeat && !satchelOpen && !/INPUT|TEXTAREA/.test(e.target.tagName)) { e.preventDefault(); openSatchel(); } };
    addEventListener('keydown', onI); ctx.cleanups.push(() => removeEventListener('keydown', onI));
  }

  // ---------- the chasm, and your broom ----------
  const onLedge = () => { const c = cellAt(); return ledge && c.x === ledge.x && c.y === ledge.y && !run.crossed && !flying; };
  let callBroom = null, heldFast = null, thawBroom = null;
  {
    // Hithercall calls it, once the ice has let go of it. Without Hithercall, call it as you learned in Flying:
    // hold the wand over the broom (or click it), and up it comes.
    let held = 0, calling = false, shook = 0;
    const byHand = () => !can('hithercall');
    const summon = () => {
      if (!run.thawed) { heldFast(); return; }
      if (tooCold()) return;
      const p = world.project(st.broom.getWorldPosition(V(0, 0, 0)));
      floatText('Up!', p.x, p.y - 50, '#ffe08a', 28);
      callBroom();
    };
    ctx.onUpdate(dt => {
      shook = Math.max(0, shook - dt);
      if (!st.broom || calling || run.crossed || !onLedge() || busy || turning || !byHand() || shook > 0) { held = 0; return; }
      const p = world.project(st.broom.getWorldPosition(V(0, 0, 0)));
      const over = wand.visible && Math.hypot(p.x - wand.x * innerWidth, p.y - wand.y * innerHeight) < Math.min(innerWidth, innerHeight) * .09;
      held = over && !caster.cap.drawing ? held + dt : Math.max(0, held - dt * 2);
      if (held >= 1.1) { held = 0; summon(); }
    });
    ctx.onDraw(g => {
      if (held <= 0 || !st.broom) return;
      const p = world.project(st.broom.getWorldPosition(V(0, 0, 0)));
      g.strokeStyle = 'rgba(255,236,180,.9)'; g.lineWidth = 3; g.lineCap = 'round';
      g.beginPath(); g.arc(p.x, p.y, 38, -Math.PI / 2, -Math.PI / 2 + Math.PI * 2 * clamp(held / 1.1, 0, 1)); g.stroke();
    });
    const onClick = e => {
      if (e.button !== 0 || !st.broom || calling || !onLedge() || busy || !byHand() || shook > 0) return;
      const p = world.project(st.broom.getWorldPosition(V(0, 0, 0)));
      if (Math.hypot(p.x - e.clientX, p.y - e.clientY) < Math.min(innerWidth, innerHeight) * .07) summon();
    };
    addEventListener('click', onClick); ctx.cleanups.push(() => removeEventListener('click', onClick));
    // still frozen: it strains at the ice, and the ice holds
    heldFast = () => {
      shook = 1.6; sfx.misfire?.(); st.shake = .12;
      const p = world.project(st.broom.getWorldPosition(V(0, 0, 0)));
      floatText('Held fast in the ice', p.x, p.y - 50, '#bfe3ff', 22);
      if (st.crust) tween(.6, q => st.crust.shake(Math.sin(q * 34) * (1 - q))).then(() => st.crust.shake(0));
    };
    // Thawsplash: the snow slumps away in a hiss of water, the ice thins to a skin, and the broom comes loose
    thawBroom = async () => {
      busy = true; leg = null; auto = false;
      const p = world.project(st.broom.getWorldPosition(V(0, 0, 0)));
      // thrown across the gap: a rope of water from the wand, arcing over the drop to the broom
      const w0 = wand.visible ? [wand.x * innerWidth, wand.y * innerHeight] : [innerWidth / 2, innerHeight * .8];
      sfx.whoosh?.(.6, 0);
      await tween(.9, k => {
        const x = lerp(w0[0], p.x, k), y = lerp(w0[1], p.y, k) - Math.sin(k * Math.PI) * innerHeight * .12;
        fx.sparkle(x, y, { n: 5, color: Math.random() < .5 ? SPELLS.thawsplash.color : '#e8f6ff', speed: 70, life: .5 });
      });
      if (!ctx.alive) return;
      sfx.bubble(); fx.sparkle(p.x, p.y, { n: 50, color: SPELLS.thawsplash.color, speed: 240 });
      if (st.crust) await tween(1.8, q => st.crust.melt(q));
      if (!ctx.alive) return;
      run.thawed = true; st.broom.userData.frozen = false;
      sfx.chime(); floatText('Free of the ice', p.x, p.y - 50, '#bfe3ff', 24);
      save.store();
      busy = false;
    };
    // not warmed through: the cold off the chasm would have you out of the air halfway over, so the broom stays
    // where it is until you have drunk something hot (it would otherwise be a fall, and the night over)
    const tooCold = () => {
      if (warmT > 0) return false;
      shook = 1.2;
      floatText('Too cold to fly. Drink something hot first', innerWidth / 2, innerHeight * .4, '#bfe3ff', 22);
      if (!hotCocoa()) banner(run.recipe ? 'Too cold to cross. Brew the Phoenix Flame at the old cauldron, and drink it here.' : 'Too cold to cross. Something hot enough to keep out this cold must be brewed somewhere in these passages.', 5200);
      return true;
    };
    callBroom = async () => {
      if (calling || run.crossed || tooCold()) return;
      calling = true; busy = true; leg = null; auto = false;
      st.broom.userData.frozen = false;
      const b = st.broom, a = b.position.clone();
      const c = st.centre(ledge.x, ledge.y), g = ledge.toGap;
      const to = V(c.x + DIRS[g][0] * 1.7 + .5, 1.05, c.z + DIRS[g][1] * 1.7);
      b.userData.moving = true; sfx.chime(); sfx.whoosh(.8, 0);
      const r0 = b.rotation.y, r1 = yawOf(g) + Math.PI / 2;
      await tween(3.2, q => {
        const e = q * q * (3 - 2 * q);
        b.position.lerpVectors(a, to, e); b.position.y += Math.sin(q * Math.PI) * 2.4;
        b.rotation.y = lerp(r0, r1, e); b.rotation.z = Math.sin(q * 9) * .12 * (1 - q);
      });
      if (!ctx.alive) return;
      await crossing();
      calling = false;
    };
  }
  // The way over: the same flying as in class (flight.js, crossChasm). Your own student on your broom, seen from
  // just behind, through gold hoops and round the ice squalls; nothing throws you off, so the far side is always
  // reached, and every hoop is worth a point or two.
  async function crossing() {
    const C = st.cavern, g = ledge.toGap, b = st.broom;
    flying = true; busy = true; document.body.classList.add('mz-flying');
    caster.active = false;
    b.userData.held = true; b.visible = false;
    st.tp = 0; st.camYaw = null;                                             // your walking figure gets on the broom (flight.js draws it)
    const c = st.centre(farLedge.x, farLedge.y);
    const endZ = c.z + DIRS[g][1] * -1.0;                                     // the far lip
    const r = await crossChasm(ctx, {
      scene: st.scene, view, cavern: C, eye: EYE, dir: DIRS[g], yaw: yawOf(g), endZ, land: c,
      from: V(view.x, .62, view.z),                                         // on you get, where you stand
      endCam: st.TP,                                                          // maze-stage's view from behind you (TP_BACK, TP_UP, …)
      shake: n => { st.shake = Math.max(st.shake, n); }, onHit: () => me.react('hit'),
    });
    if (!ctx.alive) return;
    view.x = c.x; view.z = c.z; view.y = 0; view.roll = 0; view.pitch = 0; view.yaw = yawOf(g);
    st.tp = 1; st.camYaw = view.yaw;                                         // straight back to walking, seen from behind
    b.visible = true; landBroom();
    run.crossed = true; flying = false; document.body.classList.remove('mz-flying');
    award(10 + r.rings * 2, `the chasm crossed on a broom (${r.rings} of ${r.total} hoops)`);
    banner(`Across! ${r.rings} of ${r.total} hoops${r.hits ? `, ${r.hits} ice squall${r.hits > 1 ? 's' : ''} hit` : ''}.`, 2600);
    here.x = farLedge.x; here.y = farLedge.y; dir = g; run.x = here.x; run.y = here.y; run.d = dir;
    note(here.x, here.y);
    save.store();
    caster.active = true; busy = false; onward();
  }

  // ---------- the snow-knights ----------
  // up to four of your potions, clipped from the satchel to your belt for the fight (the belt you set in the
  // satchel, if you set one; otherwise one of each, then seconds)
  function duelBelt() {
    const out = SAT.belt ? SAT.belt() : {};
    return { out, n: Object.values(out).reduce((a, b) => a + b, 0) };
  }
  async function duel(t) {
    const k = key(t.x, t.y), K = KNIGHTS[k] || KNIGHTS['7,17'];
    busy = true; leg = null; auto = false; v = 0; caster.active = false;
    checkpoint(t.c === 'G' ? 'warden' : 'knight', outOfSight(t));
    // a knight on its rounds is met where it is: it stops in the middle of its cell, and you stand in the open cell
    // beside it nearest to you, facing it
    let at = null;
    const w = t.w;
    if (w && !w.warden) {
      const kc = { x: Math.round(w.x / CELL), y: Math.round(w.z / CELL) };
      let bd = Infinity;
      for (const d of [0, 1, 2, 3]) {
        const m = { x: kc.x - DIRS[d][0], y: kc.y - DIRS[d][1] };
        if (!passable(m.x, m.y) || barred(m.x, m.y)) continue;
        const c = st.centre(m.x, m.y), dd = Math.hypot(c.x - view.x, c.z - view.z);
        if (dd < bd) { bd = dd; at = { x: kc.x, y: kc.y, d }; }
      }
      if (at) {
        const c = st.centre(kc.x, kc.y); w.x = c.x; w.z = c.z; w.cell = kc; w.to = null; w.mode = 'alert'; w.sus = 1;
        const me2 = { x: kc.x - DIRS[at.d][0], y: kc.y - DIRS[at.d][1] };
        if (me2.x !== here.x || me2.y !== here.y) reach(me2.x, me2.y);
      }
    }
    // seen partway into a cell (the Warden, from round the corner): you stand in that cell now, so after the
    // fight the way on is counted from there, not from the cell behind you
    const c = cellAt();
    if (!at && (c.x !== here.x || c.y !== here.y) && passable(c.x, c.y)) reach(c.x, c.y);
    // (a Glassveil still about you is only held off while you fight: win, and it is about you again)
    const veil0 = t.c === 'G' ? veilT : 0;
    veilT = 0; document.body.classList.remove('mz-veiled', 'mz-veil-ending');
    sfx.warn(); st.shake = .3;
    const belt0 = duelBelt();
    const clipped = belt0.n ? ` You clip ${belt0.n === 1 ? 'a potion' : belt0.n + ' potions'} from your satchel to your belt.` : '';
    banner((t.c === 'G' ? 'The Rime Warden rises, and draws a blade of ice as long as a man.' : 'The snow-knight sees you. It turns, and raises its blade.') + clipped, 2400);
    // face it
    await turnTo(at ? at.d : st.dirTo(t));
    await ctx.wait(1.4);
    if (!ctx.alive) return;
    document.body.classList.add('mz-duelling');
    const lit0 = st.light; st.light = Math.max(st.light, .85);
    st.startDuel(t, at);
    const r = ctx.mz.fake ? await ctx.mz.fake({ ...belt0.out }) : await runDuel(ctx, {
      oppName: K.name, oppHP: K.oppHP, phases: K.phases,
      spells: knownSpells(['frostguard', 'snowbolt']), hints: false, reflect: false, shieldDur: 2.1, staggerDur: 2.6,
      dmg: { bolt: 15, fire: 18, rubble: 22 }, potions: { ...belt0.out },
    });
    if (!ctx.alive) return;
    // what was drunk off the belt is gone from the satchel (duel.js takes it out of the one you keep, too)
    if (ctx.mz.fake) for (const id in belt0.out) for (let i = (r.stock || {})[id] || 0; i < belt0.out[id]; i++) SAT.usePotion?.(id);   // (a test duel: as duel.js would)
    syncSat();
    st.endDuel();
    st.light = Math.max(lit0, .6);
    document.body.classList.remove('mz-duelling');
    if (r.won) {
      t.knight.fall(); sfx.boom(); st.shake = .4;
      run.solved.push(k); run.knights++; t.done = true; run.sneak = run.sneak.filter(x => x !== k);
      award(t.c === 'G' ? 25 : 15, t.c === 'G' ? 'the Rime Warden defeated' : 'a snow-knight defeated');
      showHud(); save.store();
      if (veil0 > 0) { veilT = veil0; document.body.classList.add('mz-veiled'); }
      caster.active = true; busy = false; onward();
    } else {
      // beaten: the night is lost, and it begins again from the stair (or, with a Turnback Draught, from just
      // out of the knight's sight)
      fail('beaten by a snow-knight');
      flashVignette('hurt');
      await lose({ body: 'The knight’s cold struck you down, and the last of your light went out with you.' });
    }
  }

  // ---------- the Eternal Flame ----------
  let onLantern = null, unveil = null;
  async function chamber() {
    if (inChamber) return;
    inChamber = true; busy = true; leg = null; auto = false; caster.active = false; help.hide();
    ctl.hidden = true; leanL.hidden = true; leanR.hidden = true;     // no more walking: the chamber is watched and cast in
    checkpoint('chamber');
    const cc = st.chamberCentre, a = { x: view.x, z: view.z }, b = { x: cc.x, z: cc.z + 6.3 }, y0 = view.yaw;
    sfx.whoosh();
    await tween(2.4, q => { view.x = lerp(a.x, b.x, q); view.z = lerp(a.z, b.z, q); view.yaw = lerp(y0, y0 + wrap(0 - y0), q); view.pitch = -.1 * q; view.bob += .03; });
    if (!ctx.alive) return;
    st.light = Math.max(st.light, .7);
    banner('The chamber of the Eternal Flame', 2600);
    await ctx.wait(1.4);
    const res = await flameGame();
    if (!ctx.alive || !res) return;
    if (res.failed) { await lose({ tokens: res.tokens, body: 'The Eternal Flame slipped away, and the last light in the castle went with it.' }); return; }
    await carry(res);
  }

  // Seven flames on seven plinths; one of them is the Eternal Flame. Watch it, keep your eye on it while they
  // change places, then catch it. One guess (two, and a golden glint, with the Goldenhour Elixir): miss, and the
  // passages start again from the stair.
  async function flameGame() {
    st.root.updateMatrixWorld(true);
    const slots = st.plinths.map(P => P.f.getWorldPosition(V(0, 0, 0)));
    const tokens = slots.map((p, i) => {
      const g = flame(0xff8a2a, 2.1); g.position.copy(p).y += .3; g.visible = false; st.root.add(g);
      const tint = glow(luck ? 0xffd34a : 0xf4fbff, 2.4, 0); tint.position.y = .15; g.add(tint);
      const core = glow(0xffffff, .9, 0); core.position.y = .1; g.add(core); tint.userData.core = core;
      const S = { g, f: g, lit: false, k: 0, color: 0xff8a3a, slot: i, tint, alive: true, size: 1, pos: () => g.getWorldPosition(V(0, 0, 0)) };
      st.flames.push(S);
      return S;
    });
    const sizeT = ctx.onUpdate(dt => { for (const S of tokens) { S.tint.userData.core.material.opacity = S.tint.material.opacity; const s = S.g.scale.x; S.g.scale.setScalar(s + ((S.alive ? S.size : 0) - s) * Math.min(1, dt * 10)); } });
    ctx.cleanups.push(sizeT);
    const tries = luck ? 2 : 1;                              // one guess; the Goldenhour Elixir buys a second
    const glint = luck ? .3 : 0;
    let truth = null, won = 0, picks = 0;
    const setTint = (o, dur = .4) => { const T0 = truth, o0 = T0.tint.material.opacity; return tween(dur, q => { T0.tint.material.opacity = lerp(o0, o, q); }); };
    for (const S of tokens) { S.lit = true; S.g.visible = true; sfx.flare(); await ctx.wait(.16); }
    if (!ctx.alive) return null;
    truth = tokens[Math.floor(rand(0, 7))];
    ctx.mz.truth = truth;                                    // (for testing)
    // Lanternsight shows what is hidden, the Eternal Flame among its decoys too. Nothing in the game says so:
    // it is there for whoever thinks to try it.
    let unveilT = 0;
    unveil = () => {
      const T0 = truth, me = ++unveilT;
      sfx.sparkle();
      tween(.35, q => { T0.tint.material.opacity = Math.max(T0.tint.material.opacity, q * .85); })
        .then(() => ctx.wait(1.3))
        .then(() => { if (me === unveilT) return tween(.6, q => { T0.tint.material.opacity = lerp(.85, glint, q); }); });
    };
    ctx.cleanups.push(() => { unveil = null; });
    hint(luck ? 'One of these is the Eternal Flame: the white one. The Goldenhour Elixir will keep a glint of gold on it, and give you a second guess.'
      : 'One of these is the Eternal Flame: the white one. Watch it closely. You get one guess.', null, 'watch');
    await ctx.wait(1.2);
    for (let n = 0; n < tries && !won; n++) {
      for (const S of tokens) S.alive = true;
      caster.active = true;
      if (n) hint('The Goldenhour Elixir gives you one more chance. Watch the gold.', null, 'watch-luck');
      truth.size = 1.35; sfx.chime();
      await setTint(1, .6); await ctx.wait(1.5);
      truth.size = 1; await setTint(glint, .5);
      sfx.whoosh();
      // the shuffle: flames trade places two pairs at a time, and once a gust dims them all
      const swaps = 9, dur = .55, pairs = 2;
      const gustAt = Math.floor(rand(2, swaps - 2));
      for (let s = 0; s < swaps; s++) {
        const free = tokens.slice();
        const chosen = [];
        const withTruth = Math.random() < .65;
        for (let p = 0; p < pairs; p++) {
          let A = p === 0 && withTruth ? truth : free[Math.floor(rand(0, free.length))];
          free.splice(free.indexOf(A), 1);
          // a neighbour more often than not, so the eye can follow
          const near = free.filter(B => Math.abs(B.slot - A.slot) <= 2);
          const pool = near.length && Math.random() < .7 ? near : free;
          const B = pool[Math.floor(rand(0, pool.length))];
          free.splice(free.indexOf(B), 1);
          chosen.push([A, B]);
          if (free.length < 2) break;
        }
        const gust = s === gustAt;
        if (gust) { sfx.gutter(); for (const S of tokens) S.size = .3; if (luck) truth.tint.material.opacity = .45; }
        await swap(chosen, gust ? dur * 1.2 : dur);
        if (gust) { for (const S of tokens) S.size = 1; truth.tint.material.opacity = glint; }
      }
      const picked = await pick(tokens);
      caster.active = false;
      picks++;
      if (picked === truth) { won = n + 1; break; }
      // wrong: the decoy gutters out, and the true flame shows itself
      sfx.snuff(); picked.alive = false;
      if (n + 1 >= tries) fail('the Eternal Flame lost');                           // settled now, so leaving the game cannot undo it
      await ctx.wait(.5);
      truth.size = 1.35; await setTint(1, .3); sfx.chime();
      hint(n + 1 < tries ? 'A decoy. There, that was the Eternal Flame.' : rewound ? 'A decoy. The Eternal Flame slips away… but your Turnback Draught is warm in your hand.' : 'A decoy. And the Eternal Flame slips away into the dark…', null, 'miss' + n);
      await ctx.wait(1.8);
      truth.size = 1; await setTint(glint, .3);
    }
    unveil = null;
    if (!won) return { failed: true, tokens, picks };
    hint(null);
    // the decoys go out; the true flame blazes
    truth.size = 1.6; await setTint(1, .4);
    for (const S of tokens) if (S !== truth) { S.alive = false; await ctx.wait(.09); sfx.snuff(); }
    sfx.fanfare(); banner(won === 1 ? 'Caught, with a single guess!' : 'Caught, with a little luck!', 2400);
    award(won === 1 ? 30 : 15, 'the Eternal Flame caught');
    await ctx.wait(1.2);
    return { truth, tokens, tries: picks, caught: true };
  }

  // ---------- checkpoints, and the Turnback Draught ----------
  // Each stretch where the night can be lost begins at a checkpoint: the ledge above the chasm (saved each time you
  // step onto it), just out of sight of a knight (saved as it sees you), and the door of the Flame's chamber. It
  // holds the run as it stood then; the finds, the map and the time are not part of it.
  const SNAP = ['x', 'y', 'd', 'solved', 'sneak', 'knights', 'braziers', 'sconces', 'took', 'potions', 'light', 'used', 'points', 'crossed', 'brewed', 'drank', 'thawed', 'hot'];
  const WHERE = { ledge: 'on the ledge above the chasm', knight: 'just out of the snow-knight’s sight', warden: 'just out of the Rime Warden’s sight', chamber: 'at the door of the Eternal Flame’s chamber' };
  function checkpoint(at, from = null) {
    run.light = st.light;
    const snap = JSON.parse(JSON.stringify(Object.fromEntries(SNAP.map(k => [k, run[k]]))));
    if (from) { snap.x = from.x; snap.y = from.y; snap.d = from.d; }
    run.cp = { at, snap };
    save.store();
  }
  // whether knight t would see you standing in cell c (as seenBy, for a cell)
  function sees(t, c) {
    if (Math.abs(t.x - c.x) + Math.abs(t.y - c.y) <= 1) return true;
    for (let k = 1; k <= 2; k++) {
      const p = { x: t.x + DIRS[t.from][0] * k, y: t.y + DIRS[t.from][1] * k };
      if (!passable(p.x, p.y) || blocker(p.x, p.y)) break;
      if (p.x === c.x && p.y === c.y) return true;
    }
    return false;
  }
  // the last cell you walked through that the knight cannot see, facing the way you were going
  // (a knight on its rounds: three cells or more from where it was when it saw you)
  function outOfSight(t) {
    const tr = run.trail, kc = t.w && !t.w.warden ? { x: Math.round(t.w.x / CELL), y: Math.round(t.w.z / CELL) } : null;
    for (let i = tr.length - 1; i >= 0; i--) {
      const c = tr[i];
      if (kc ? Math.abs(c.x - kc.x) + Math.abs(c.y - kc.y) < 3 : sees(t, c) || (c.x === t.x && c.y === t.y)) continue;
      const nx = tr[i + 1];
      const d = nx ? [0, 1, 2, 3].find(k => c.x + DIRS[k][0] === nx.x && c.y + DIRS[k][1] === nx.y) : dir;
      return { x: c.x, y: c.y, d: d ?? dir };
    }
    return { x: here.x, y: here.y, d: dir };
  }
  // a stretch lost: with a Turnback Draught, back to its checkpoint; without one, the whole night (forfeit)
  let rewound = false;
  function fail(why) {
    if (run.turnback > 0 && run.cp) {
      const s = run.cp.snap;
      if (run.points !== s.points) award(s.points - run.points, 'the night turned back');
      Object.assign(run, JSON.parse(JSON.stringify(s)));
      run.turnback--; run.turnbacks = (run.turnbacks || 0) + 1; run.rewound = run.cp.at;
      F.turnbacks = (F.turnbacks || 0) + 1;
      rewound = true;
      save.store();
      return true;
    }
    forfeit(why);
    return false;
  }
  // what the passages gave you tonight, the night takes back; the Longest Night starts over from the stair
  // (the hall, with your wand lit and the Headmaster free, is kept: you start again at the top of the stair)
  function forfeit(why) {
    if (run.points) award(-run.points, why);
    F.fails = (F.fails || 0) + 1;
    delete F.run; delete F.maze;
    save.store();
  }
  // Lost: the flames go out, the night closes in, and the passages begin again from the stair.
  async function lose({ tokens = [], body }) {
    busy = true; leg = null; auto = false; hint(null); caster.active = false;
    for (const S of tokens) { S.alive = false; sfx.snuff(); await ctx.wait(.12); }
    for (const S of tokens) { S.lit = false; S.g.visible = false; }
    sfx.dark(); st.shake = .4;
    const l0 = st.light;
    await tween(1.6, q => { st.light = lerp(l0, .08, q); });
    if (!ctx.alive) return;
    await choice(ctx, rewound ? {
      title: 'The night turns back',
      html: `<p>${body}</p><p class="fine">You drink the Turnback Draught. The dark folds back on itself, and you are ${WHERE[run.cp.at] || 'back where you were'} again.</p>`,
      options: ['Try again'],
    } : {
      title: 'The night goes on',
      html: `<p>${body}</p><p class="fine">The Longest Night begins again, from the stair below the Great Hall.</p>`,
      options: ['Begin again'],
    });
    if (ctx.alive) ctx.go('maze');
  }
  // flames trade places along arcs, one over, one under
  function swap(pairs, dur) {
    const moves = pairs.map(([A, B]) => ({ A, B, a: A.g.position.clone(), b: B.g.position.clone() }));
    return tween(dur, q => {
      for (const m of moves) {
        const lift = Math.sin(q * Math.PI);
        m.A.g.position.lerpVectors(m.a, m.b, q).y += lift * 1.1;
        m.B.g.position.lerpVectors(m.b, m.a, q).y += lift * .25;
        m.B.g.position.x += (st.chamberCentre.x - m.B.g.position.x) * lift * .25;
      }
    }).then(() => { for (const m of moves) { const s = m.A.slot; m.A.slot = m.B.slot; m.B.slot = s; } });
  }
  // point at a flame and hold the tip there, or click it
  function pick(tokens) {
    return new Promise(res => {
      hint(wand.mode === 'mouse' ? 'Which is the Eternal Flame? Click it.' : 'Which is the Eternal Flame? Hold your wand on it.', null, 'pick');
      let hover = null, held = 0, over = false;
      const HOLD = 1;
      // with the mouse, a click picks (a press that moves is a spell being drawn)
      let down = null;
      const onDown = e => { if (e.button === 0 && !(e.target.closest && e.target.closest('button, #dialogue, #hud-right'))) down = { x: e.clientX, y: e.clientY }; };
      const onUp = e => {
        if (over || e.button !== 0 || !down) return;
        const moved = Math.hypot(e.clientX - down.x, e.clientY - down.y); down = null;
        if (moved < 12 && hover) { caster.active = false; done(hover); }
      };
      addEventListener('mousedown', onDown); addEventListener('mouseup', onUp);
      const offU = ctx.onUpdate(dt => {
        const px = wand.x * innerWidth, py = wand.y * innerHeight;
        let best = null, bd = Math.min(innerWidth, innerHeight) * .12;
        for (const S of tokens) {
          if (!S.alive) continue;
          const p = world.project(S.pos()), d = Math.hypot(p.x - px, p.y - py);
          if (d < bd) { bd = d; best = S; }
        }
        if (best !== hover) { if (hover) hover.size = 1; hover = best; held = 0; if (hover) { hover.size = 1.22; sfx.tick(); } }
        if (caster.cap.drawing) held = 0;                     // drawing a spell, not choosing
        else if (hover && wand.visible && wand.mode !== 'mouse') { held += dt; if (held >= HOLD) done(hover); }
      });
      const offD = ctx.onDraw(g => {
        if (!hover || wand.mode === 'mouse') return;
        const p = world.project(hover.pos());
        g.strokeStyle = 'rgba(255,236,180,.95)'; g.lineWidth = 4; g.lineCap = 'round';
        g.beginPath(); g.arc(p.x, p.y, 44, -Math.PI / 2, -Math.PI / 2 + Math.PI * 2 * clamp(held / HOLD, 0, 1)); g.stroke();
      });
      const stop = () => { over = true; offU(); offD(); removeEventListener('mousedown', onDown); removeEventListener('mouseup', onUp); };
      ctx.cleanups.push(stop);
      function done(S) { if (over) return; stop(); S.size = 1; sfx.click(); hint(null); res(S); }
    });
  }

  // carry the flame on your wand to the Great Lantern, and light it (with Hearthflare: nothing says so)
  async function carry({ truth, tries, caught }) {
    const pw = world.playerWand;
    const tipW = () => { pw.updateWorldMatrix(true, false); return V(0, 0, -pw.userData.len).applyMatrix4(pw.matrixWorld); };
    const a = truth.g.position.clone();
    sfx.whoosh();
    await tween(1.3, q => { truth.g.position.lerpVectors(a, tipW(), q); truth.size = lerp(1.6, .15, q); });
    truth.alive = false; truth.lit = false; truth.g.visible = false;
    const held = flame(0xfff0c0, .1); held.position.set(0, 0, -pw.userData.len - .02); pw.add(held);
    const offT = ctx.onUpdate((dt) => held.tick(performance.now() / 1000));
    ctx.cleanups.push(offT);
    caster.active = true;
    // (a way through for anyone whose Hearthflare will not take, long after)
    const btn = el('button', { class: 'btn mz-lantern', 'data-wand': true, hidden: true, text: 'Light the Lantern' });
    btn.addEventListener('mousedown', e => e.stopPropagation());
    ctx.ui.append(btn);
    const late = setTimeout(() => { btn.hidden = false; }, 60000);
    ctx.cleanups.push(() => clearTimeout(late));
    await new Promise(res => { onLantern = res; btn.onclick = () => res(); });
    onLantern = null; clearTimeout(late); btn.remove();
    caster.active = false; hint(null); used('hearthflare'); help.hide();
    // the flame leaps from your wand into the lantern
    offT(); pw.remove(held);
    const spark = flame(0xfff0c0, .5); st.scene.add(spark);
    const from = tipW(), to = st.eternal.pos();
    sfx.flare();
    await tween(1.1, q => { spark.position.lerpVectors(from, to, q); spark.position.y += Math.sin(q * Math.PI) * .6; spark.tick(performance.now() / 1000); });
    st.scene.remove(spark);
    st.kindle(st.eternal); sfx.boom(); st.shake = .5;
    const gm = st.lanternGlass.material;
    tween(1.2, q => { gm.emissive.setRGB(1 * q, .7 * q, .35 * q); gm.opacity = .28 + q * .3; });
    await ctx.wait(1.0);
    // and every flame in the castle comes back, out from the lantern
    const lp = st.eternal.pos();
    const rest = st.flames.filter(S => !S.lit && S !== truth).sort((p, q) => p.pos().distanceTo(lp) - q.pos().distanceTo(lp));
    const amb = new THREE.AmbientLight(0xffd8a0, 0); st.scene.add(amb);
    tween(4, q => { amb.intensity = q * .9; st.light = 1; });
    sfx.fanfare();
    for (let i = 0; i < rest.length; i++) {
      const S = rest[i];
      if (S.slot !== undefined) { S.alive = true; S.size = 1; }
      st.kindle(S);
      if (i % 4 === 0) sfx.flare();
      await ctx.wait(Math.max(.03, .18 - i * .006));
    }
    await ctx.wait(1.2);
    // the results, for the dawn to read out
    run.over = true;
    F.maze = {
      secs: Math.round(run.secs), knights: run.knights, sneaked: run.sneak.length, braziers: run.braziers.length,
      spells: run.used.length, flameTries: tries, fails: F.fails || 0, caught, luck, luckUsed: luck, points: run.points,
      brewed: run.brewed || null, crossed: !!run.crossed, help: F.help || 0, turnbacks: run.turnbacks || 0,
    };
    save.store();
    // a warm white floods everything; it lifts again on the far side, in the hall
    const white = el('div', { class: 'mz-white' }); document.body.append(white);
    void white.offsetWidth; white.classList.add('on'); sfx.chime();
    ctx.cleanups.push(() => setTimeout(() => { white.classList.remove('on'); setTimeout(() => white.remove(), 1600); }, 700));
    await ctx.wait(2.2);
    if (!ctx.alive) return;
    const next = window.__game?.scenes?.dawn ? 'dawn' : 'hub';
    ctx.go(next);
  }

  // ---------- you, seen from just behind ----------
  // your own student (avatar.js), as you made them in the fitting mirror, walking where your eyes would be. They
  // walk, cast, drink and cheer as you do, and go clear as glass under Glassveil.
  let fig = null, figLoop = null, figBusyT = 0, figVeiled = false;
  figure(save.data.look || defaultLook(), save.data.house || null).then(f => {
    if (!ctx.alive) { f.dispose(); return; }
    fig = f; f.root.scale.setScalar(.75); f.root.visible = false;
    // a soft lamp of your own over your shoulder (the wand's light is in front of you, so from behind you would be
    // only a shadow): short-ranged, so it lights you and not the passage
    // (one lamp only: every light costs something on every stone in the passages)
    const rim = new THREE.PointLight(0xffd9a8, 8, 3.4, 1.8); rim.position.set(.3, 3.0, -1.2); f.root.add(rim);
    st.scene.add(f.root); st.avatar = f.root; st.avatarTip = f.root.getObjectByName('1H_Wand') || null;
    ctx.cleanups.push(() => { st.avatar = null; st.avatarTip = null; f.dispose(); });
  }).catch(e => console.warn('figure', e));
  {
    const MOVES = { cast: 'Spellcast_Shoot', drink: 'Interact', cheer: 'Cheer', hit: 'Hit_A', block: 'Block' };
    const react0 = me.react.bind(me);
    me.react = k => {
      react0(k);
      if (fig && MOVES[k] && st.tp > .5) { fig.play(MOVES[k], { once: true, fade: .15, then: null }); figLoop = null; figBusyT = k === 'cheer' ? 1.5 : .9; }
    };
  }

  // ---------- every frame ----------
  ctx.onUpdate(dt => {
    if (!ctx.alive) { document.body.classList.remove('mz-tp'); return; }
    const duelling = document.body.classList.contains('mz-duelling');
    // seen from behind while you walk the passages; through your own eyes in a duel, on the broom, in the chamber
    st.tp = clamp(st.tp + (!inChamber && !flying && !duelling ? dt : -dt) * 1.6, 0, 1);
    if (!flying) st.noWand = st.tp > .5;
    document.body.classList.toggle('mz-tp', st.tp > .5);
    if (fig) {
      fig.update(dt);
      if (figBusyT > 0) figBusyT -= dt;
      else {
        const want = v > 2.2 ? 'Running_A' : v > .25 ? 'Walking_A' : 'Idle';
        if (want !== figLoop) { fig.play(want, { fade: .25 }); figLoop = want; }
      }
      const veiled = veilT > 0;
      if (veiled !== figVeiled) {
        figVeiled = veiled;
        fig.root.traverse(o => { if (o.material) { o.material.transparent = veiled; o.material.opacity = veiled ? .25 : 1; o.material.depthWrite = !veiled; o.material.needsUpdate = true; } });
      }
    }
    if (!inChamber && !duelling) {
      run.secs += dt;
      st.light = Math.max(.15, st.light - dt * FADE);
    }
    lightBar.style.width = Math.round(clamp(st.light, 0, 1) * 100) + '%';
    hud.classList.toggle('low', st.light < .32);
    // walking (and while you walk, your eyes are kept off the walls)
    st.margin = !inChamber && !flying && !duelling ? .95 : 0;
    const free = true;            // (every way of playing walks freely now; the old walk-along-the-passages is kept below)
    leanL.hidden = leanR.hidden = holdMode() || inChamber;
    if (!inChamber && !flying && !duelling && free) {
      if (!busy && !turning) roam(dt); else { v = 0; turnV = 0; }
    } else if (!inChamber && !flying && !duelling) {
      readLean(dt);
      // (halted, you slow to a stop where you are, rather than stopping dead)
      if (!busy && !turning && (!halted || v > 0)) {
        if (!leg && auto && !halted) { leg = plan(); if (!leg) { auto = false; v = 0; } }
        if (leg) stepLeg(dt); else v = 0;
        // through the middle of a cell without a pause: the next stretch set out at once
        if (!leg && auto && !halted && !busy && !turning) { leg = plan(); if (!leg) { auto = false; v = 0; } }
      }
    }
    // the veil, and whoever might see you
    if (veilT > 0) {
      veilT -= dt;
      document.body.classList.toggle('mz-veil-ending', veilT < 3);
      if (veilT <= 0) { document.body.classList.remove('mz-veiled', 'mz-veil-ending'); sfx.shield?.(); }
    }
    // the snow-knights walk their rounds, and watch
    const watching = !inChamber && !flying && !duelling;
    if (graceT > 0 && watching && !busy) graceT -= dt;
    for (const t of knights) {
      if (t.done) { t.w.cone.visible = false; continue; }
      t.w.cone.visible = watching;
      if (!watching) continue;
      knightStep(t, dt);
      if (!busy && watch(t, dt)) duel(t);
      drawCone(t);
    }
    // the cold off the chasm: it creeps in on the ledge, and drives you back if you stay too long unwarmed
    if (warmT > 0) warmT -= dt;
    if (!flying) {
      if (onLedge() && warmT <= 0) cold = Math.min(1, cold + dt / 24);
      else cold = Math.max(0, cold - dt / 10);
      if (cold >= 1 && !busy) driveBack();
    }
    drawMap();
    frost.style.opacity = (cold * cold).toFixed(3);
    warmGlow.style.opacity = warmT > 0 ? Math.min(1, warmT / 6) * .5 : 0;
    // a bright light close by catches the marks on the hidden stones
    for (const t of Object.values(T)) {
      if (t.c !== 'H' || t.done) continue;
      const d = Math.abs(t.x - here.x) + Math.abs(t.y - here.y);
      const o = d <= 1 && !busy ? .08 + st.light * .22 : 0;
      for (const f of t.faces) f.runes.material.opacity += (o - f.runes.material.opacity) * Math.min(1, dt * 3);
    }
  });
  async function driveBack() {
    busy = true; leg = null; auto = false;
    flashVignette('hurt'); sfx.freeze?.();
    floatText('The cold drives you back', innerWidth / 2, innerHeight * .4, '#bfe3ff', 24);
    if (!hotCocoa()) banner(run.recipe ? 'Too cold to cross. Brew the Phoenix Flame at the old cauldron, and drink it here.' : 'Too cold to cross. Something hot enough to keep out this cold must be brewed somewhere in these passages.', 5200);
    const back = (ledge.toGap + 2) % 4, n = at(back, ledge), c = st.centre(n.x, n.y), a = { x: view.x, z: view.z };
    await turnTo(back);
    await tween(1.2, k => { view.x = lerp(a.x, c.x, k); view.z = lerp(a.z, c.z, k); view.bob += .05; });
    here.x = n.x; here.y = n.y; run.x = n.x; run.y = n.y; run.d = dir; note(n.x, n.y); save.store();
    busy = false;
  }
  const onKey = e => {
    if (document.body.classList.contains('mz-duelling') || inChamber) return;
    if (e.key === '1' && !e.repeat) { drink('phoenix'); return; }
    if (flying) return;
    const k = e.key;
    if (k === 'ArrowLeft' || k === 'a' || k === 'A') { e.preventDefault(); if (!e.repeat) { keyLean = -1; leanHeld = 0; leanUsed = false; } return; }
    if (k === 'ArrowRight' || k === 'd' || k === 'D') { e.preventDefault(); if (!e.repeat) { keyLean = 1; leanHeld = 0; leanUsed = false; } return; }
    if (e.repeat) return;
    if (k === 'ArrowUp' || k === 'w' || k === 'W') { e.preventDefault(); press(true); }
    else if (k === 'ArrowDown' || k === 's' || k === 'S') { e.preventDefault(); turnBack(); }
    else if (k === ' ') { e.preventDefault(); if (!holdMode()) toggleHalt(); }
  };
  const onKeyUp = e => {
    if (['ArrowUp', 'w', 'W'].includes(e.key)) press(false);
    if (['ArrowLeft', 'a', 'A'].includes(e.key) && keyLean < 0) keyLean = 0;
    if (['ArrowRight', 'd', 'D'].includes(e.key) && keyLean > 0) keyLean = 0;
  };
  const onBlur = () => { press(false); keyLean = 0; };
  addEventListener('keydown', onKey); addEventListener('keyup', onKeyUp); addEventListener('blur', onBlur);
  ctx.cleanups.push(() => { removeEventListener('keydown', onKey); removeEventListener('keyup', onKeyUp); removeEventListener('blur', onBlur); }, () => { run.light = st.light; save.write(); });
  // the book: the passages stand still while it is read (a duel pauses itself); not on a broom, nor in the chamber
  holdWhileReading(ctx, () => !document.body.classList.contains('mz-duelling'));
  {
    const btn = document.getElementById('btn-book');
    ctx.onUpdate(() => { if (btn) btn.disabled = flying || inChamber; });
    ctx.cleanups.push(() => { if (btn) btn.disabled = false; });
  }
  // for testing on this computer
  ctx.mz = {
    st, run, here, cast, go, turnBack, drink, duel, drinkFound,
    get dir() { return dir; }, get busy() { return busy; }, get leg() { return leg; }, get auto() { return auto; },
    get cold() { return cold; }, get flying() { return flying; }, get veil() { return veilT; },
    lean(v) { keyLean = v; leanHeld = 0; leanUsed = false; }, callBroom: () => callBroom && callBroom(),
    thawBroom: () => thawBroom && thawBroom(), checkpoint, fail, drawMap,
    knights, press, find, get fig() { return fig; }, get halted() { return halted; }, get v() { return v; },
  };

  // ---------- in we go ----------
  await ctx.wait(.4);
  if (!ctx.alive) return;
  if (first) {
    sfx.dark();
    banner('The Frozen Passages', 2600);
    await ctx.wait(1.6);
  }
  caster.active = true; busy = false;
  labelHalt();
  note(here.x, here.y);
  if (M.at(here.x, here.y) === 'E') { delete run.rewound; chamber(); return; }
  if (run.rewound) {
    // back at a checkpoint, with a Turnback Draught drunk: stand still a moment, and walk on when you are ready
    delete run.rewound; save.store();
    setHalt(true);
    banner('The night turns back. Walk on when you are ready.', 3200);
    return;
  }
  if (first) {
    // how to walk, once (how to play, not what to do)
    banner(holdMode() ? 'Hold ↑ (or W) to walk, and let go to stop. Hold ← / → to turn, and ↓ turns you round.' : 'You walk on by yourself. Point to the left or right of the view to turn, and back to the middle to walk straight.', 5200);
  }
  if (holdMode()) setHalt(true); else go();
}

// ---------- the satchel's pictures ----------
const BAG_SVG = `<svg viewBox="0 0 64 64" aria-hidden="true"><path d="M22 18 C22 8 42 8 42 18" fill="none" stroke="#5a3418" stroke-width="4"/><path d="M10 24 Q10 18 16 18 L48 18 Q54 18 54 24 L56 52 Q56 58 50 58 L14 58 Q8 58 8 52 Z" fill="#8a5a30" stroke="#3a2210" stroke-width="2.5"/><path d="M10 24 Q10 18 16 18 L48 18 Q54 18 54 24 L53 36 Q32 44 11 36 Z" fill="#a8703e" stroke="#3a2210" stroke-width="2.5"/><path d="M14 38 Q32 46 50 38" fill="none" stroke="#e8c36a" stroke-width="1.5" stroke-dasharray="3 3"/><rect x="27" y="34" width="10" height="9" rx="2" fill="#e8c36a" stroke="#7a5a1a" stroke-width="2"/><rect x="30.5" y="37" width="3" height="3" fill="#7a5a1a"/></svg>`;
const BOOK_SVG = `<svg viewBox="0 0 64 64" aria-hidden="true"><path d="M12 10 L48 8 Q54 8 54 14 L54 54 Q54 58 50 58 L14 58 Q10 58 10 54 L10 12 Z" fill="#6b1420" stroke="#2a080c" stroke-width="2.5"/><path d="M14 58 Q10 58 10 54 L10 12 Q10 10 12 10 L15 10 L15 58 Z" fill="#4a0e16"/><path d="M50 12 L52 12 L52 55 L50 55 Z" fill="#efe2c0"/><rect x="21" y="17" width="25" height="29" rx="3" fill="none" stroke="#e8c36a" stroke-width="2"/><path d="M33.5 22 L36 29 L43 31.5 L36 34 L33.5 41 L31 34 L24 31.5 L31 29 Z" fill="#e8c36a"/><path d="M52 30 L58 30 Q60 30 60 32 L60 37 Q60 39 58 39 L52 39" fill="#c9a24a" stroke="#7a5a1a" stroke-width="1.5"/></svg>`;
const MAP_SVG = `<svg viewBox="0 0 64 64" aria-hidden="true"><path d="M8 14 L22 9 L42 15 L56 10 L56 52 L42 57 L22 51 L8 56 Z" fill="#e9d6a8" stroke="#6b4a2a" stroke-width="2.5" stroke-linejoin="round"/><path d="M22 9 L22 51 M42 15 L42 57" stroke="#c9ad7a" stroke-width="1.5"/><path d="M14 46 Q20 40 26 42 T36 30 T48 22" fill="none" stroke="#8a2a20" stroke-width="2.2" stroke-dasharray="3.5 3"/><path d="M44 18 L52 26 M52 18 L44 26" stroke="#8a2a20" stroke-width="2.6" stroke-linecap="round"/></svg>`;

// ---------- the old cauldron: the Phoenix Flame, brewed as the Potions class brews ----------
// The same game as the class (cauldron.js): the recipe's steps on its card (from the scorched page you found), the
// jars on the shelf, pour, stir round the pot, Hearthflare for the fire. Bottled well, one dose goes into your
// satchel; spoiled, light the fire again for another go.
async function mazebrew(ctx) {
  setBackdrop(''); hudTitle('The Longest Night · An Old Cauldron');
  const F = save.data.finale = save.data.finale || {}, run = F.run;
  const rec = F.brew === 'phoenix' || !F.brew ? PHOENIX : RECIPES.find(r => r.id === F.brew) || PHOENIX;
  const pic = h => flaskImg(rec.id, h, rec.hex ? { color: rec.hex } : {});
  // pulled back from the bench, so the cauldron, the fire under it and the jars on the shelf all show
  const st = world.set('dungeon', { ingredients: SHELF.map(id => ({ id, color: ING[id].color })), zoom: .8 });
  // not the warm classroom: a cold corner far under the school, lit only by the fire under the pot
  ctx.ui.prepend(el('div', { class: 'mz-cellar' }, el('i')));
  helpButton(ctx, {
    ask: () => ({ title: rec.name, text: rec.steps.map(stepText).join(', then ') + '.' }),
    onUse: () => { F.help = (F.help || 0) + 1; save.store(); },
  });
  holdWhileReading(ctx);
  const q = await brew(ctx, st, rec, {});
  if (!ctx.alive) return;
  delete F.brew;
  const good = q >= 60;
  if (run && !run.over) {
    if (good || !run.brewed) run.brewed = rec.id;              // what was brewed, for the night's record
    if (good) {
      run.potions[rec.id] = (run.potions[rec.id] || 0) + 1;
      if (!run.brewPts) { run.brewPts = true; givePoints(5, 'a potion brewed in the dark'); run.points = (run.points || 0) + 5; }
    }
  }
  save.store();
  if (good) sfx.success(); else sfx.fizz();
  await choice(ctx, {
    title: good ? `${rec.name}, bottled` : 'Spoiled', cls: 'small',
    html: good ? `<div class="flask-show">${pic(120)}</div><p>Quality <b>${q}%</b>. One dose, into your satchel.${rec.id === 'phoenix' ? ' Drink it on the ledge above the chasm (key 1), and the cold cannot touch you while you fly.' : ''}</p>`
      : `<p>Quality <b>${Math.max(0, q)}%</b>. It curdles into a grey sludge. Cast Hearthflare at the cauldron again for another go: the recipe is in your satchel.</p>`,
    options: ['Back to the passages'],
  });
  if (ctx.alive) ctx.go('maze');
}

export const scenes = { maze, mazebrew };
