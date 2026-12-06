// The Longest Night, part two: the frozen passages under the castle, played through your own eyes.
//
// You walk from crossing to crossing (the arrows, the arrow keys or WASD; with a wand or a finger, hold the tip
// over an arrow). Your wand's light fades as you go: Candelume brings it back, a brazier lit with Hearthflare
// fills it. In the way are walls of ice (Thawsplash), a locked door (Ribbonundo), fallen beams (Driftaloft), a
// passage hidden in the stones (Lanternsight, or Candelume held close) and snow-knights to duel (or, all but the
// last, to slip past under Glassveil). At the end, the Eternal Flame hides among six decoys: catch it with a single guess
// (lose it, or lose a duel, and the passages start over from the stair), carry it to
// the Great Lantern, and every flame in the castle comes back.
//
// The run is kept in save.data.finale.run, so a player who leaves comes back where they were. At the end the
// totals go to save.data.finale.maze and the game goes on to the dawn (finale.js).
import * as THREE from 'three';
import { el, clamp, lerp, rand, save } from './core.js';
import { fx } from './fx.js';
import { wand } from './tracker.js';
import { world, tween } from './world.js';
import { sfx } from './sfx.js';
import { makeCaster, banner, floatText, flashVignette, hudTitle, setBackdrop, choice } from './ui.js';
import { SPELLS, CHARMS, medallion } from './gestures.js';
import { runDuel, POTIONS } from './duel.js';
import { satchel, knownSpells } from './scenes-class.js';
import { givePoints } from './school.js';
import { DIRS, yawOf, key, flame, glow } from './maze-stage.js';

const V = (x, y, z) => new THREE.Vector3(x, y, z);
const wrap = a => Math.atan2(Math.sin(a), Math.cos(a));
const SPEED = 5.2;                                   // metres a second, down a corridor
const FADE = 1 / 150;                                // your light, lost a second
const MZ_SPELLS = ['candelume', 'hearthflare', 'thawsplash', 'ribbonundo', 'driftaloft', 'lanternsight', 'glassveil'];
const NEED = { I: 'thawsplash', D: 'ribbonundo', B: 'driftaloft', R: 'hearthflare', K: 'glassveil' };
const NOUN = { I: 'ice', D: 'door', B: 'beams', H: 'stones', R: 'brazier' };

// the snow-knights, by where they stand
const KNIGHTS = {
  '7,7': { name: 'Snow-knight', oppHP: 80, phases: [{ below: 1, windup: 3.4, gap: [2.2, 3.4], attacks: { bolt: 3, fire: 2 }, shieldChance: .1 }] },
  '5,2': { name: 'Snow-knight', oppHP: 100, phases: [{ below: 1, windup: 3.1, gap: [2.0, 3.1], attacks: { bolt: 3, fire: 2, freeze: 2, rubble: 1 }, shieldChance: .18 }] },
  '3,1': {
    name: 'The Rime Warden', oppHP: 150, phases: [
      { below: 1, windup: 3.0, gap: [1.9, 3.0], attacks: { bolt: 3, fire: 2, freeze: 2 }, shieldChance: .2 },
      { below: .5, windup: 2.7, gap: [1.5, 2.6], attacks: { bolt: 3, fire: 2, freeze: 2, rubble: 2, dark: 1 }, shieldChance: .26, taunt: 'The Warden roars, and the frost thickens!' },
    ],
  },
};

async function maze(ctx) {
  setBackdrop(''); hudTitle('The Longest Night · The Frozen Passages');
  const st = world.set('maze');
  const M = st.map, T = st.things, view = st.view;
  const F = save.data.finale = save.data.finale || {};
  const fresh = () => ({ x: M.start.x, y: M.start.y, d: 0, solved: [], sneak: [], knights: 0, braziers: [], sconces: [], took: [], potions: satchel(true), secs: 0, light: 1, used: [], points: 0 });
  if (!F.run || F.run.over) F.run = fresh();
  const run = F.run;
  const first = !run.secs;
  const known = save.data.spells || [];
  const can = id => CHARMS.includes(id) || known.includes(id);      // every player has the five charms by now
  const allowed = MZ_SPELLS.filter(can);
  const luck = !!save.data.luck;
  const award = (n, why) => { run.points += n; givePoints(n, why); };

  // ---------- the state of the maze, put back as it was ----------
  const isDone = k => run.solved.includes(k);
  const potionKeys = Object.keys(T).filter(k => T[k].c === 'P').sort();
  potionKeys.forEach((k, i) => {
    const id = ['healing', 'thunder', 'focus'][i % 3], c = new THREE.Color(POTIONS[id].color);
    T[k].potion = id; T[k].liquid.material.color.copy(c); T[k].liquid.material.emissive.copy(c); T[k].halo.material.color.copy(c);
  });
  for (const k of run.solved) settle(T[k], true);
  for (const k of run.braziers) st.kindle(T[k].brazier);
  for (const i of run.sconces) st.kindle(st.sconces[i]);
  for (const k of run.took) { T[k].done = true; T[k].flask.visible = false; }
  st.light = run.light;
  const sconceAt = {};
  st.sconces.forEach((S, i) => { (sconceAt[key(S.x, S.y)] = sconceAt[key(S.x, S.y)] || []).push(i); });

  // ---------- where you are ----------
  const here = { x: run.x, y: run.y };
  let dir = run.d, busy = true, moving = false, inChamber = false;
  const spot = (x, y, d) => {
    const c = st.centre(x, y);
    if ('RP'.includes(M.at(x, y))) { c.x -= DIRS[d][0] * 1.5; c.z -= DIRS[d][1] * 1.5; }   // stand back from a brazier or a flask
    else if (blocker(x + DIRS[d][0], y + DIRS[d][1]) || hiddenH(x + DIRS[d][0], y + DIRS[d][1])) { c.x -= DIRS[d][0] * 1.2; c.z -= DIRS[d][1] * 1.2; }   // and from whatever bars the way
    return c;
  };

  const hiddenH = (x, y) => M.at(x, y) === 'H' && !isDone(key(x, y));
  const passable = (x, y) => M.open(x, y) && !hiddenH(x, y);
  const blocker = (x, y) => { const t = T[key(x, y)]; return t && 'IDBKG'.includes(t.c) && !isDone(key(x, y)) ? t : null; };
  const exits = (x, y) => [0, 1, 2, 3].filter(d => passable(x + DIRS[d][0], y + DIRS[d][1]));
  const at = (d, from = here) => ({ x: from.x + DIRS[d][0], y: from.y + DIRS[d][1] });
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
  const want = t => t.c === 'R' ? !t.brazier.lit : t.c === 'P' ? false : !isDone(key(t.x, t.y));

  // ---------- the screen ----------
  const lightBar = el('b');
  const knightsEl = el('b', { text: '0' }), brazEl = el('b');
  const hud = el('div', { class: 'mz-hud' },
    el('div', { class: 'mz-light', title: 'Your light' }, el('i', { class: 'mz-flame' }), el('div', { class: 'mz-bar' }, lightBar)),
    el('div', { class: 'mz-stats' }, el('span', {}, 'Knights ', knightsEl), el('span', {}, 'Braziers ', brazEl)));
  const hintMed = el('span', { class: 'mz-med' }), hintTx = el('p');
  const hintEl = el('div', { class: 'mz-hint', hidden: true }, hintMed, hintTx);
  const go = {};
  const nav = el('div', { class: 'mz-nav' });
  for (const [rel, cls, label, glyph] of [[0, 'fwd', 'Onward', '▲'], [3, 'left', 'Left', '◀'], [1, 'right', 'Right', '▶'], [2, 'back', 'Back', '▼']]) {
    const lab = el('span', { text: label });
    const b = el('button', { class: `mz-go mz-${cls}`, 'data-wand': true, hidden: true, onclick: () => choose((dir + rel) % 4) }, el('i', { text: glyph }), lab);
    b.addEventListener('mousedown', e => e.stopPropagation());
    go[rel] = { b, lab, label }; nav.append(b);
  }
  const veil = el('div', { class: 'mz-veil' });
  ctx.ui.append(veil, hud, hintEl, nav);
  document.body.classList.add('mz-on');
  ctx.cleanups.push(() => document.body.classList.remove('mz-on', 'mz-duelling', 'mz-veiled'));
  const showHud = () => {
    knightsEl.textContent = `${run.knights + run.sneak.length}/3`;
    brazEl.textContent = `${run.braziers.length}/${Object.values(T).filter(t => t.c === 'R').length}`;
  };
  showHud();

  let hintKey = null;
  function hint(text, spell = null, k = text) {
    if (!text) { hintEl.hidden = true; hintKey = null; return; }
    if (hintKey === k && !hintEl.hidden) return;
    hintKey = k; hintTx.textContent = text;
    hintMed.innerHTML = spell ? medallion(spell, 66) : '';
    hintMed.hidden = !spell;
    if (spell) hintMed.dataset.name = SPELLS[spell].name;
    hintEl.hidden = false; hintEl.classList.remove('pop'); void hintEl.offsetWidth; hintEl.classList.add('pop');
  }
  function setNav(on) {
    for (const rel of [0, 1, 2, 3]) {
      const g = go[rel], d = (dir + rel) % 4, p = at(d);
      let show = on && (passable(p.x, p.y) || (rel === 0 && M.at(here.x, here.y) === 'E'));
      const bl = show && blocker(p.x, p.y);
      g.lab.textContent = bl && (bl.c === 'K' || bl.c === 'G') ? 'Duel' : g.label;
      g.b.classList.toggle('blocked', !!bl && !'KG'.includes(bl.c));
      g.b.hidden = !show;
    }
  }

  // ---------- moving ----------
  async function turn(d) {
    if (d === dir && Math.abs(wrap(view.yaw - yawOf(d))) < .01) return;
    const from = view.yaw, to = from + wrap(yawOf(d) - from);
    dir = d;
    await tween(Math.abs(to - from) > 2 ? .5 : .3, k => { view.yaw = lerp(from, to, k); });
  }
  // the cells you pass through going that way: on down a corridor and round its bends, stopping where the way
  // divides, at anything in it, or in front of whatever is in the way
  function route(d) {
    const cells = [];
    let x = here.x, y = here.y;
    for (let n = 0; n < 60; n++) {
      const nx = x + DIRS[d][0], ny = y + DIRS[d][1];
      if (!passable(nx, ny) || blocker(nx, ny)) break;
      x = nx; y = ny; cells.push({ x, y, d });
      const c = M.at(x, y);
      if ('RPE'.includes(c)) break;
      const ex = exits(x, y).filter(e => e !== (d + 2) % 4);
      if (ex.length !== 1) break;
      const ahead = at(ex[0], { x, y });
      if (blocker(ahead.x, ahead.y) || hiddenH(ahead.x, ahead.y)) { cells.face = ex[0]; break; }   // round the bend, face what is there
      d = ex[0];
    }
    return cells;
  }
  function travel(cells) {
    return new Promise(res => {
      const pts = [{ x: view.x, z: view.z }, ...cells.map(c => spot(c.x, c.y, c.d))];
      const seg = [];
      let L = 0;
      for (let i = 1; i < pts.length; i++) { const l = Math.hypot(pts[i].x - pts[i - 1].x, pts[i].z - pts[i - 1].z); seg.push(l); L += l; }
      let s = 0, v = 0, lastCell = null;
      moving = true;
      const off = ctx.onUpdate(dt => {
        v = Math.min(SPEED, v + dt * 10, Math.sqrt(2 * 8 * Math.max(L - s, 0)) + .5);
        s = Math.min(L, s + v * dt);
        let a = s, i = 0;
        while (i < seg.length - 1 && a > seg[i]) { a -= seg[i]; i++; }
        const k = seg[i] ? clamp(a / seg[i], 0, 1) : 1;
        view.x = lerp(pts[i].x, pts[i + 1].x, k); view.z = lerp(pts[i].z, pts[i + 1].z, k);
        view.yaw += wrap(yawOf(cells[i].d) - view.yaw) * Math.min(1, dt * 9);
        view.bob += v * dt * 2.3;
        // the torches catch from your wand as you go by
        const c = k > .45 ? cells[i] : cells[i - 1] || null;
        if (c && c !== lastCell) { lastCell = c; enter(c.x, c.y); }
        if (s >= L - 1e-4) { off(); moving = false; view.yaw = yawOf(cells[cells.length - 1].d); res(); }
      });
    });
  }
  function enter(x, y) {
    for (const i of sconceAt[key(x, y)] || []) {
      const S = st.sconces[i];
      if (S.lit) continue;
      st.kindle(S); run.sconces.push(i); sfx.flare();
    }
  }
  async function choose(d) {
    if (busy) return;
    const p = at(d);
    if (M.at(here.x, here.y) === 'E' && d === 0) return chamber();
    if (!passable(p.x, p.y)) return;
    busy = true; setNav(false); sfx.click();
    await turn(d);
    const b = blocker(p.x, p.y);
    if (b) {
      if (b.c === 'K' || b.c === 'G') return duel(b);
      sfx.misfire(); st.shake = .25;
      busy = false; arrive(); return;
    }
    const cells = route(d);
    if (!cells.length) { busy = false; arrive(); return; }
    await travel(cells);
    const last = cells[cells.length - 1];
    here.x = last.x; here.y = last.y; dir = last.d;
    if (cells.face !== undefined) await turn(cells.face);
    busy = false; arrive();
  }
  function arrive() {
    if (!ctx.alive) return;
    run.x = here.x; run.y = here.y; run.d = dir; run.light = st.light;
    save.store();
    if (M.at(here.x, here.y) === 'E') { chamber(); return; }
    const t = T[key(here.x, here.y)];
    if (t && t.c === 'P' && !t.done) take(t);
    setNav(true); think();
  }
  // what to tell you, where you stand
  function think() {
    if (busy || inChamber) return;
    const n = nearby();
    const kn = n.find(o => o.t.c === 'K' || o.t.c === 'G');
    if (kn) {
      if (kn.t.c === 'G') return hint('The Rime Warden guards the last arch. There is no slipping past this one. Duel it, and do not fall: lose, and the night begins again.', null, 'G');
      return can('glassveil')
        ? hint('A snow-knight bars the way. Duel it, or cast Glassveil and slip past unseen. Lose a duel, and the night begins again.', 'glassveil', 'K')
        : hint('A snow-knight bars the way. Step up and duel it. Lose, and the night begins again.', null, 'K');
    }
    const ob = n.find(o => 'IDB'.includes(o.t.c));
    if (ob) {
      const line = { I: 'A wall of ice seals the passage. Thawsplash will melt it.', D: 'A door bound in iron, and locked. Ribbonundo will open it.', B: 'The roof has come down: fallen beams block the way. Driftaloft will lift them.' }[ob.t.c];
      return hint(line, NEED[ob.t.c], ob.t.c);
    }
    const h = n.find(o => o.t.c === 'H');
    if (h) {
      // a dead end: turn to the wall with the marks on it
      if (h.d !== null && h.d !== dir && exits(here.x, here.y).length <= 1) { busy = true; turn(h.d).then(() => { busy = false; setNav(true); }); }
      return can('lanternsight')
        ? hint('A dead end… yet there are faint marks in these stones. Lanternsight shows what is hidden.', 'lanternsight', 'H')
        : hint('A dead end… yet there are faint marks in these stones. Hold your light up to them: Candelume.', 'candelume', 'H');
    }
    const r = n.find(o => o.t.c === 'R');
    if (r) return hint('A cold brazier. Light it with Hearthflare and your wand will drink the light.', 'hearthflare', 'R');
    if (st.light < .32) return hint('Your light is failing. Cast Candelume, or find a brazier.', 'candelume', 'dark');
    hint(null);
  }

  // ---------- your spells ----------
  const target = cs => {
    const n = nearby().filter(o => cs.includes(o.t.c));
    return n.find(o => o.d === dir) || n[0] || null;
  };
  const tip = () => world.wandTip() || { x: innerWidth * .62, y: innerHeight * .68 };
  const used = id => { if (!run.used.includes(id)) run.used.push(id); };
  const caster = makeCaster(ctx, {
    allowed: () => inChamber ? ['hearthflare', 'candelume', ...(can('lanternsight') ? ['lanternsight'] : [])] : allowed,
    onCast: id => cast(id),
  });
  caster.active = false;
  async function cast(id) {
    const p = tip(), sp = SPELLS[id];
    fx.sparkle(p.x, p.y, { n: 30, color: sp.color, speed: 260 });
    world.flickWand(1);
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
      if (h && !can('lanternsight')) { reveal(h.t); return; }
      think(); return;
    }
    if (id === 'lanternsight') {
      used(id);
      const h = nearbyH(2);
      if (h) { reveal(h); return; }
      showWay(); brighten(.5); return;
    }
    if (moving || busy) { sfx.fizz(); return; }
    if (id === 'hearthflare') {
      const r = target(['R']);
      if (!r) { floatText('Nothing here to kindle', p.x, p.y - 60, '#c9b9a8', 20); return; }
      used(id); light(r.t); return;
    }
    if (id === 'glassveil') {
      const k = target(['K', 'G']);
      if (!k) { brighten(st.light); floatText('You fade… but no one is watching', p.x, p.y - 60, '#c9b9a8', 20); return; }
      if (k.t.c === 'G') { sfx.misfire(); banner('The Rime Warden’s cold eyes see straight through the veil.', 2400); return; }
      used(id); sneak(k.t); return;
    }
    const want = { thawsplash: 'I', ribbonundo: 'D', driftaloft: 'B' }[id];
    const ob = target(['I', 'D', 'B']);
    if (!ob) { floatText(`${sp.name}… but nothing answers`, p.x, p.y - 60, '#c9b9a8', 20); return; }
    if (ob.t.c !== want) { sfx.misfire(); floatText(`The ${NOUN[ob.t.c]} will not answer to ${sp.name}`, innerWidth / 2, innerHeight * .4, '#c9b9a8', 22); return; }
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
    else if (t.knight) {
      if (run.sneak.includes(key(t.x, t.y))) aside(t, 1);
      else { t.knight.fall(); if (instant) { t.knight.fade = 0; t.knight.g.visible = false; } }
    }
  }
  async function solve(t) {
    busy = true; setNav(false); hint(null);
    const k = key(t.x, t.y);
    if (t.c === 'I') {
      sfx.bubble(); st.shake = .15;
      const mats = [];
      t.g.traverse(o => { if (o.material) { const m = o.material = o.material.clone(); m.transparent = true; mats.push([m, m.opacity]); } });
      await tween(1.8, q => {
        for (const [m, o] of mats) m.opacity = o * (1 - q);
        t.g.scale.y = 1 - q * .6; t.g.position.y = -q * .2;
      });
      t.g.visible = false;
      banner('The ice runs away into the cracks of the floor.', 2000);
    } else if (t.c === 'D') {
      sfx.block();
      if (t.lock) await tween(.5, q => { t.lock.position.y -= .02 * q; t.lock.rotation.z = q * .8; });
      if (t.lock) t.lock.visible = false;
      sfx.doors();
      const leaf = t.leaf || t.hinge;
      await tween(1.4, q => { leaf.rotation.y = 1.75 * q; });   // away from you, into the room beyond
      banner('The lock springs open, and the door swings wide.', 2000);
    } else if (t.c === 'B') {
      sfx.whoosh();
      const b = t.beams, r = t.rubble, y0 = b.position.y;
      await tween(1.8, q => {
        b.position.y = y0 + q * 3.6; b.rotation.z = q * .5;
        r.position.y = q * 2.4; r.scale.setScalar(1 - q * .8);
      });
      b.visible = false; r.visible = false; sfx.plop();
      banner('The beams float up and away into the dark of the vault.', 2000);
    }
    run.solved.push(k); t.done = true;
    award(5, 'a way opened in the frozen passages');
    save.store();
    busy = false; setNav(true); think();
  }
  async function reveal(t) {
    if (t.done || busy) return;
    busy = true; setNav(false); hint(null);
    sfx.chime();
    await tween(.9, q => { for (const f of t.faces) f.runes.material.opacity = q; });
    sfx.doors(); st.shake = .5;
    await tween(1.8, q => { for (const f of t.faces) { f.f.position.y = -q * 4.6; f.runes.material.opacity = 1 - q; } });
    for (const f of t.faces) f.f.visible = false;
    run.solved.push(key(t.x, t.y)); t.done = true;
    award(5, 'a hidden passage found');
    banner('The stones sink into the floor. A passage!', 2200);
    save.store();
    busy = false; setNav(true); think();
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
    showHud(); save.store(); think();
  }
  function take(t) {
    t.done = true; run.took.push(key(t.x, t.y));
    run.potions[t.potion] = (run.potions[t.potion] || 0) + 1;
    sfx.bubble();
    const p = world.project(t.flask.getWorldPosition(V(0, 0, 0)));
    fx.sparkle(p.x, p.y, { n: 30, color: POTIONS[t.potion].color, speed: 200 });
    tween(.6, q => { t.flask.scale.setScalar(1 - q); t.flask.position.y += .02; }).then(() => { t.flask.visible = false; });
    banner(`Found: ${POTIONS[t.potion].name}. Into your satchel for the duels ahead.`, 2600);
    save.store();
  }
  // a knight you slipped past stands aside, puzzled, looking at the wall
  function aside(t, q) {
    const [dx, dy] = DIRS[t.from], g = t.knight.g;
    g.position.set(-dy * 1.45 * q, 0, dx * 1.45 * q);
    g.rotation.y = (g.userData.y0 ??= g.rotation.y) + q * Math.PI / 2;
  }
  async function sneak(t) {
    busy = true; setNav(false); hint(null);
    document.body.classList.add('mz-veiled'); sfx.shield();
    banner('You fade from sight. The knight blinks, and steps aside.', 2400);
    await tween(1.6, q => aside(t, q));
    run.sneak.push(key(t.x, t.y)); run.solved.push(key(t.x, t.y)); t.done = true;
    award(10, 'a snow-knight slipped past unseen');
    showHud(); save.store();
    await ctx.wait(.8);
    document.body.classList.remove('mz-veiled');
    busy = false; setNav(true); think();
  }

  // ---------- the snow-knights ----------
  async function duel(t) {
    const k = key(t.x, t.y), K = KNIGHTS[k] || KNIGHTS['7,7'];
    busy = true; setNav(false); hint(null); caster.active = false;
    sfx.warn(); st.shake = .3;
    banner(t.c === 'G' ? 'The Rime Warden rises, and draws a blade of ice as long as a man.' : 'The snow-knight turns its cold eyes on you, and raises its blade.', 1500);
    await ctx.wait(1.6);
    if (!ctx.alive) return;
    document.body.classList.add('mz-duelling');
    const lit0 = st.light; st.light = Math.max(st.light, .85);
    st.startDuel(t);
    const r = ctx.mz.fake ? await ctx.mz.fake(run.potions) : await runDuel(ctx, {
      oppName: K.name, oppHP: K.oppHP, phases: K.phases,
      spells: knownSpells(['frostguard', 'snowbolt']), hints: true, reflect: false, shieldDur: 2.3, staggerDur: 3.0,
      dmg: { bolt: 13, fire: 16, rubble: 20 }, potions: { ...run.potions },
    });
    if (!ctx.alive) return;
    run.potions = { ...r.stock };
    st.endDuel();
    st.light = Math.max(lit0, .6);
    document.body.classList.remove('mz-duelling');
    if (r.won) {
      t.knight.fall(); sfx.boom(); st.shake = .4;
      run.solved.push(k); run.knights++; t.done = true;
      award(t.c === 'G' ? 25 : 15, t.c === 'G' ? 'the Rime Warden defeated' : 'a snow-knight defeated');
      banner(t.c === 'G' ? 'The Warden crumbles into a drift of snow. The arch is open.' : 'The knight slumps into a heap of snow.', 2400);
      showHud(); save.store();
      caster.active = true; busy = false; setNav(true); think();
    } else {
      // beaten: the night is lost, and it begins again from the stair
      forfeit('beaten by a snow-knight');
      flashVignette('hurt');
      await lose({ body: 'The knight’s cold struck you down, and the last of your light went out with you.' });
    }
  }

  // ---------- the Eternal Flame ----------
  let onLantern = null, unveil = null;
  async function chamber() {
    if (inChamber) return;
    inChamber = true; busy = true; setNav(false); hint(null); caster.active = false;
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
      const swaps = 8, dur = .6, pairs = 2;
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
      if (n + 1 >= tries) forfeit('the Eternal Flame lost');                        // settled now, so leaving the game cannot undo it
      await ctx.wait(.5);
      truth.size = 1.35; await setTint(1, .3); sfx.chime();
      hint(n + 1 < tries ? 'A decoy. There, that was the Eternal Flame.' : 'A decoy. And the Eternal Flame slips away into the dark…', null, 'miss' + n);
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

  // what the passages gave you tonight, the night takes back; the Longest Night starts over from the hall
  // (the hall, with your wand lit and the Headmaster free, is kept: you start again at the top of the stair)
  function forfeit(why) {
    if (run.points) award(-run.points, why);
    F.fails = (F.fails || 0) + 1;
    delete F.run; delete F.maze;
    save.store();
  }
  // Lost: the flames go out, the night closes in, and the passages begin again from the stair.
  async function lose({ tokens = [], body }) {
    busy = true; setNav(false); hint(null); caster.active = false;
    for (const S of tokens) { S.alive = false; sfx.snuff(); await ctx.wait(.12); }
    for (const S of tokens) { S.lit = false; S.g.visible = false; }
    sfx.dark(); st.shake = .4;
    const l0 = st.light;
    await tween(1.6, q => { st.light = lerp(l0, .08, q); });
    if (!ctx.alive) return;
    await choice(ctx, {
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

  // carry the flame on your wand to the Great Lantern, and light it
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
    hint('Now light the Great Lantern with it: cast Hearthflare.', 'hearthflare', 'lantern');
    caster.active = true;
    const btn = el('button', { class: 'btn mz-lantern', 'data-wand': true, hidden: true, text: 'Light the Lantern' });
    btn.addEventListener('mousedown', e => e.stopPropagation());
    ctx.ui.append(btn);
    const late = setTimeout(() => { btn.hidden = false; }, 14000);
    ctx.cleanups.push(() => clearTimeout(late));
    await new Promise(res => { onLantern = res; btn.onclick = () => res(); });
    onLantern = null; clearTimeout(late); btn.remove();
    caster.active = false; hint(null); used('hearthflare');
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

  // ---------- every frame ----------
  ctx.onUpdate(dt => {
    if (!inChamber && !document.body.classList.contains('mz-duelling')) {
      run.secs += dt;
      st.light = Math.max(.15, st.light - dt * FADE);
      if (!busy && st.light < .32 && hintKey === null) think();
    }
    lightBar.style.width = Math.round(clamp(st.light, 0, 1) * 100) + '%';
    hud.classList.toggle('low', st.light < .32);
    // a bright light close by catches the marks on the hidden stones
    for (const t of Object.values(T)) {
      if (t.c !== 'H' || t.done) continue;
      const d = Math.abs(t.x - here.x) + Math.abs(t.y - here.y);
      const o = d <= 1 && !busy ? .08 + st.light * .22 : 0;
      for (const f of t.faces) f.runes.material.opacity += (o - f.runes.material.opacity) * Math.min(1, dt * 3);
    }
  });
  const onKey = e => {
    if (busy || e.repeat) return;
    const rel = { ArrowUp: 0, w: 0, W: 0, ArrowRight: 1, d: 1, D: 1, ArrowDown: 2, s: 2, S: 2, ArrowLeft: 3, a: 3, A: 3 }[e.key];
    if (rel === undefined) return;
    e.preventDefault();
    const b = go[rel].b;
    if (!b.hidden) choose((dir + rel) % 4);
  };
  addEventListener('keydown', onKey);
  ctx.cleanups.push(() => removeEventListener('keydown', onKey), () => { run.light = st.light; save.write(); });
  // for testing on this computer
  ctx.mz = { st, run, here, choose, cast, get dir() { return dir; }, get busy() { return busy; } };

  // ---------- in we go ----------
  await ctx.wait(.4);
  if (!ctx.alive) return;
  if (first) {
    sfx.dark();
    banner('The Frozen Passages', 2600);
    await ctx.wait(1.2);
    hint('Find the Eternal Flame. Your light will fade as you go: Candelume brings it back. Choose your way with the arrows' + (wand.mode === 'mouse' ? ' or the arrow keys.' : ', holding your wand over one.'), 'candelume', 'intro');
  }
  caster.active = true; busy = false;
  if (M.at(here.x, here.y) === 'E') { chamber(); return; }
  setNav(true);
  if (!first) think();
  else setTimeout(() => { if (ctx.alive && hintKey === 'intro') think(); }, 9000);
}

export const scenes = { maze };
