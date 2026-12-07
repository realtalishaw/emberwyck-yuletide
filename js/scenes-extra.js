// Beyond the first-year timetable: Flying, the broom sport (Galehoop), the three advanced classes,
// and the Duelling Club.
import { el, save, clamp, gradeOf, rand, pick } from './core.js';
import { fx } from './fx.js';
import { world, tween } from './world.js';
import { wand } from './tracker.js';
import { sfx } from './sfx.js';
import { hudTitle, setBackdrop, banner, choice, reach, voiceOver, floatText } from './ui.js';
import { runDuel, bow } from './duel.js';
import { combo, brew, ING, satchel, knownSpells, duelUntilWon, teach } from './scenes-class.js';
import { addPotion } from './satchel.js';
import { advCharms } from './advcharms-class.js';
import { line as say } from './nettlewort.js';
import { HOUSES, HOUSE_IDS, houseOf, givePoints, classAward } from './school.js';
import { fly, startSteering, ringCourse, squallsFor, lane, place, seatYou, broomPower, carryMult } from './flight.js';
import { randomLook } from './avatar.js';
import { openLine, askCode, WHY } from './versus.js';
import { line as gale } from './gale.js';
import { line as iw } from './ironwood.js';

const hexOf = css => parseInt(css.slice(1), 16);

// ====================================================================
// Flying
// ====================================================================
function openPitch(ctx, rivalId) {
  const h = houseOf() || HOUSES.emberhart;
  const st = world.set('pitch', { color: hexOf(h.color), rival: rivalId ? hexOf(HOUSES[rivalId].color) : 0x6f7fa8, stands: !!rivalId });
  fx.showCursor = false;                                   // behind the broom, the broom shows where you point; in the saddle, steer() shows the wand's tip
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

  // you stand on the snow, and your broom lies there in front of you: no rider yet, just the broom
  st.flying = false; st.speed = 0; st.fp = 0; st.riderless = true; st.stand = 1;
  const broom = st.make.broom(), LIE = [.1, .05, -4.6], LIE_TURN = Math.PI / 2 - .45;
  broom.position.set(...LIE); broom.rotation.set(0, LIE_TURN, 0);
  const shade = st.make.shadow(.5, 2.3);   // long along the shaft shade.position.set(LIE[0], .02, LIE[2]); shade.rotation.z = LIE_TURN;
  const shadeOn = ctx.onUpdate(() => { shade.position.x = broom.position.x; shade.position.z = broom.position.z; shade.rotation.z = broom.rotation.y; shade.material.opacity = .55 * clamp(1 - (broom.position.y - .05) / 1.4, 0, 1); });
  await ctx.say(G, [gale('welcome'), gale('up')]);
  const p0 = world.project(broom.position);
  await reach(ctx, p0.x / fx.W, clamp(p0.y / fx.H - .05, .1, .86), { label: 'Up!', hold: .7, color: '#ffe08a' });
  sfx.cast(); sfx.whoosh(.8, 0);
  // up it jumps, and swings round to float at hand height in front of you, tip towards the pitch
  const ease = k => k * k * (3 - 2 * k), REST = [.2, 1.0, -.9], REST_TURN = .5;
  await tween(1.4, k => {
    const e = ease(k);
    broom.position.set(LIE[0] + (REST[0] - LIE[0]) * e, LIE[1] + Math.sin(k * Math.PI) * .7 + (REST[1] - LIE[1]) * e, LIE[2] + (REST[2] - LIE[2]) * e);
    broom.rotation.set(Math.sin(k * 7) * .1 * (1 - k), LIE_TURN + (REST_TURN - LIE_TURN) * e, Math.sin(k * 9) * .16 * (1 - k));
  });
  let bob = 0;
  const hover = ctx.onUpdate(dt => { bob += dt; broom.position.y = REST[1] + Math.sin(bob * 2.2) * .03; broom.rotation.z = Math.sin(bob * 1.7) * .03; });
  await ctx.say(G, [gale('mount')]);
  // on you get: your own student, astride the broom where it hovers, and up you go, seen from just behind
  hover();
  const me = seatYou(ctx, st);
  await Promise.race([me.ready, ctx.wait(2.5)]);
  const from = broom.position.clone(), r0 = broom.rotation.y;
  st.rider.position.set(from.x, from.y + .3, from.z); st.rider.rotation.set(0, r0, 0);
  st.riderless = false; broom.visible = false;
  sfx.whoosh(1, 0);
  await tween(1.7, k => {
    const e = ease(k);
    st.stand = 1 - e;
    st.rider.position.set(from.x * (1 - e), from.y + .3 + (4.15 - from.y - .3) * e + Math.sin(k * Math.PI) * .5, from.z + (st.PLANE - from.z) * e);
    st.rider.rotation.y = r0 * (1 - e);
  });
  st.free(broom); shadeOn(); st.free(shade);
  st.rider.rotation.set(0, 0, 0); st.stand = 0; st.flying = true;
  await ctx.say(G, [gale('steer'), gale('hover')]);

  // 1. hover: keep the broom pointed through a drifting ring
  {
    const ring = st.make.ring(0xffd76a, 1.5); let inside = 0, t = 0;
    hud.set('Hover', 'Keep the ring in front of you');
    await new Promise(res => {
      const off = ctx.onUpdate(dt => {
        t += dt;
        const L = lane(st);
        ring.position.set(L.cx + Math.sin(t * .7) * L.w * .5, L.cy + Math.sin(t * 1.1) * L.h * .45, st.PLANE - 9);
        const ok = wand.visible && Math.hypot(st.rider.position.x - ring.position.x, st.rider.position.y - ring.position.y) < 1.4;
        inside = ok ? inside + dt : Math.max(0, inside - dt * .6);
        ring.userData.t.material.color.set(ok ? 0x8dff9a : 0xffd76a);
        hud.set('Hover', `Steady… ${Math.min(4, inside).toFixed(1)} of 4.0 seconds`);
        if (inside >= 4) { off(); res(); }
      });
    });
    st.free(ring); sfx.chime();
  }

  // 2. the charge: it runs down; hold the space bar (or hold up the free hand, open) to put it back
  const power = broomPower(ctx, st);
  power.onFall = () => { voiceOver(['gale/fell']); floatText('You fell off!', fx.W / 2, fx.H * .38, '#ff9a8a', 38); };
  st.power = .4;
  await ctx.say(G, [gale('charge-what'), gale('charge-how'), gale('charge-warn')]);
  st.power = Math.min(st.power, .35);
  power.start();
  hud.set('Charge your broom', wand.mode === 'camera' ? 'Hold up your free hand, open, until the runes burn bright' : 'Hold SPACE until the runes burn bright');
  await new Promise(res => {
    const off = ctx.onUpdate(() => { if (st.power >= .99 && st.charging) { off(); res(); } });
  });
  power.stop();
  await ctx.say(G, [gale('charge-good'), gale('move')]);

  const lap = async (title, items, opts) => {
    const total = items.filter(i => i.type === 'ring').length, falls0 = power.falls;
    const line = s => `Rings ${s.rings} of ${total}` + (s.hits ? ` · squalls hit ${s.hits}` : '') + (power.falls > falls0 ? ` · fell off ${power.falls - falls0}` : '');
    hud.set(title, line({ rings: 0 }));
    st.power = Math.max(st.power, .8); power.start();
    const r = await fly(ctx, st, items, { ...opts, onEvent: (kind, s) => hud.set(title, line(s)) });
    power.stop();
    r.falls = power.falls - falls0;
    st.speed = 6;
    return r;
  };
  // 3. a gentle first lap
  const first = await lap('First lap', ringCourse(8, { gap: 2.1, wild: .45 }), { speed: 12 });
  await ctx.say(G, [`${first.rings} of 8.`, gale(first.rings >= 6 ? 'first-good' : 'first-poor')]);
  // the squalls, brought out to be looked at while she tells you about them: three, drifting in the lane ahead
  {
    const show = [[-.55, .35], [.5, -.2], [.05, .8]].map(([u, v]) => { const o = st.make.squall(); const [x, y] = place(st, u, v); o.position.set(x, y, st.PLANE - 70); o.userData.x0 = x; return o; });
    let T = 0;
    const off = ctx.onUpdate(dt => {
      T += dt;
      show.forEach((o, i) => {
        o.position.z += (st.PLANE - 8 - i * 3 - o.position.z) * (1 - Math.exp(-dt * 1.4));
        o.position.x = o.userData.x0 + Math.sin(T * 1.2 + i * 2.1) * .6; o.rotation.z = Math.sin(T * 2 + i) * .2;
        const b = o.userData.bolt.material; b.opacity = Math.random() < .05 ? .9 : b.opacity * .8;
      });
    });
    sfx.whoosh(.6, 0);
    await ctx.say(G, [gale('squalls')]);
    off(); for (const o of show) st.free(o);
  }
  // 4. rings and squalls
  const c2 = ringCourse(10, { gap: 1.9, wild: .6 });
  await lap('Second lap', [...c2, ...squallsFor(c2, 3)], { speed: 15 });
  await ctx.say(G, [gale('test')]);
  // 5. the test
  let res;
  for (;;) {
    const c3 = ringCourse(14, { gap: 1.5, wild: .8 });
    res = await lap('Flying test', [...c3, ...squallsFor(c3, 3, .25)], { speed: 19 });
    if (res.rings / res.total >= .6) break;
    givePoints(-5, 'a failed flying test');
    await ctx.say(G, [`${res.rings} of ${res.total}.`, gale('retry')]);
  }
  hud.remove();
  const pct = clamp(Math.round(res.rings / res.total * 100) - res.hits * 4 - res.falls * 8, 45, 100);
  d.grades.flying = Math.max(d.grades.flying || 0, pct);
  d.done.flying = true; save.store();
  sfx.fanfare();
  classAward('flying', pct, { label: 'Flying' });
  await ctx.say(G, [`Flying: ${gradeOf(pct)}. ${res.rings} rings of ${res.total}.`, gale('passed')]);
  ctx.go('hub');
}

// ====================================================================
// Galehoop — the school's broom sport
// ====================================================================
// One "flight" down the pitch: gather sparks, dodge squalls, then carry what you hold through a hoop.
// (rnd: where the randomness comes from, so that both racers in a live race get the same course)
function gameRun(n, { comet = false, sway = .2, rnd = rand } = {}) {
  const items = [];
  let u = 0, v = 0, t = 2.6;
  for (let i = 0; i < n; i++) {
    u = clamp(u + rnd(-.8, .8), -1, 1); v = clamp(v + rnd(-.6, .6), -.9, 1);
    items.push({ t, type: 'spark', u, v });
    if (i % 2 === 1) items.push({ t: t + .65, type: 'squall', u: clamp(u + (u > 0 ? -.85 : .85), -1, 1), v, sway });
    t += 1.45;
  }
  if (comet) items.push({ t: 4, type: 'comet', dur: 7 });
  items.push({ t: t + 2.2, type: 'gate' });
  return items;
}

async function galehoop(ctx, p = {}) {
  const d = save.data, mine = houseOf() || HOUSES.emberhart;
  // after your first match: a house match against the computer, or a live race against another student
  if (!p.match && d.club.matches && 'WebSocket' in window) {
    setBackdrop(''); hudTitle('Galehoop'); world.set('pitch', { color: hexOf(mine.color) });
    const i = await choice(ctx, {
      title: 'Galehoop', cls: 'club-card',
      html: '<p>Fly a house match against another house\'s team, or race another student, live, from wherever they are.</p><p class="fine">A live race: the same course for both of you, three flights, most points wins. A win is 15 house points. Rivals see your house, never your name.</p>',
      options: ['House match', 'Live race: find a rival', 'Live race: open a room', 'Live race: join a room'],
    });
    if (!ctx.alive) return;
    if (i > 0) { ctx.go('hooprace', { mode: ['quick', 'room', 'join'][i - 1] }); return; }
  }
  const rivalId = pick(HOUSE_IDS.filter(id => id !== d.house)), rival = HOUSES[rivalId];
  setBackdrop(''); hudTitle(`Galehoop · ${mine.name} v ${rival.name}`);
  const st = openPitch(ctx, rivalId), G = 'Coach Gale';
  const hud = pitchHud(ctx);
  const level = Math.min(3, Math.floor(d.club.matchWins / 2));            // the other houses get better as you win

  // already on your broom, hovering over the snow in front of you; then up you go, seen from just behind
  st.flying = false; st.speed = 0; st.riderless = false; st.stand = 1; st.fp = 0;
  seatYou(ctx, st);
  const LOW = [0, 1.25, -1.8];
  st.rider.position.set(...LOW); st.rider.rotation.set(0, 0, 0);
  const rivalLook = randomLook();                                         // their flyer, the same all match
  if (!d.club.matches) await ctx.say(G, [gale('hoop-intro'), gale('hoop-carry'), gale('hoop-rival'), gale('hoop-boost'), gale('hoop-keeper')]);
  else await ctx.say(G, [`${mine.name} against ${rival.name}.`, gale('hoop-short')]);
  sfx.whoosh(1, 0);
  await tween(1.4, k => {
    const e = k * k * (3 - 2 * k);
    st.stand = 1 - e;
    st.rider.position.set(0, LOW[1] + (4.15 - LOW[1]) * e + Math.sin(k * Math.PI) * .4, LOW[2] + (st.PLANE - LOW[2]) * e);
  });
  st.stand = 0; st.flying = true; st.speed = 6;

  const power = broomPower(ctx, st, { boost: true, drain: 1 / 18 });
  power.onFall = () => { voiceOver(['gale/fell']); floatText('You fell off!', fx.W / 2, fx.H * .38, '#ff9a8a', 38); };
  let us = 0, them = 0, snatched = 0;
  const leadTag = el('div', { class: 'fly-lead', style: `--h:${mine.color}; --r:${rival.color}` }); ctx.ui.append(leadTag);
  const FLIGHTS = 3, score = () => `${mine.name} ${us}  ·  ${them} ${rival.name}`;
  const stars = n => '✦'.repeat(Math.min(8, n)) + (carryMult(n) > 1 ? ` ×${carryMult(n)}` : '');
  for (let f = 0; f < FLIGHTS; f++) {
    let theirs = 0;
    const show = s => hud.set(score(), `Flight ${f + 1} of ${FLIGHTS} · you carry ${s && s.carried ? stars(s.carried) : 'nothing'} · they carry ${theirs ? stars(theirs) : 'nothing'}`);
    // who is in front, kept up to date: in front, you get the first go at every spark
    let ahead = null;
    const lead = ctx.onUpdate(() => { const now = st.rivalLead == null ? null : st.rivalLead < -.3; if (now !== ahead) { ahead = now; if (now != null) leadTag.textContent = now ? 'You are in front' : 'Their flyer is in front'; leadTag.classList.toggle('mine', !!now); } });
    show(null);
    power.start();
    const r = await fly(ctx, st, gameRun(7 + f, { comet: f === 1 || (f === 2 && level >= 2), sway: .08 + level * .08 }), {
      speed: 16 + f * 1.5 + level * 1.5, keeper: 2.3 + level * .45,
      rival: { color: hexOf(rival.color), skill: level, house: rivalId, look: rivalLook },
      onEvent(kind, s, n) {
        if (kind === 'goal' && n) { us += n * 10 * carryMult(n); st.cheer('left', 2.5); }
        if (kind === 'comet') { us += 30; st.cheer('left', 2); }
        if (kind === 'rivalSpark') theirs = n;
        if (kind === 'rivalHit') theirs = 0;
        if (kind === 'steal') { theirs = Math.max(0, theirs - 1); snatched++; }
        if (kind === 'stolen') theirs++;
        show(s);
      },
    });
    power.stop(); st.speed = 6; lead(); st.rivalLead = null; leadTag.textContent = '';
    // their flyer takes what they carried to the hoops at the far end, where your own keeper is waiting
    const n = r.rival ? r.rival.carried : 0;
    if (n) {
      const saved = Math.random() < .22 - level * .03;
      const pts = saved ? 0 : n * 10 * carryMult(n);
      them += pts;
      if (pts) st.cheer('right', 2.5);
      banner(saved ? `Their flyer takes ${n} spark${n > 1 ? 's' : ''} to the far hoops. Saved by your keeper!` : `Their flyer takes ${n} spark${n > 1 ? 's' : ''} to the far hoops${carryMult(n) > 1 ? ` ×${carryMult(n)}` : ''}: ${pts} to ${rival.name}.`, 2600);
      if (saved) sfx.block(); else sfx.fizz();
    } else banner(`${rival.name}'s flyer reaches the far hoops with nothing.`, 2200);
    hud.set(score(), f < FLIGHTS - 1 ? 'Back to the start' : 'Full time');
    await ctx.wait(2.6);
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
    html: `<table class="score"><tr><td>${mine.name}</td><td>${us}</td></tr><tr><td>${rival.name}</td><td>${them}</td></tr></table><p class="fine">${won ? 'The stands are on their feet.' : drew ? 'Honours even. Coach Gale calls it “a moral victory for the grass”.' : 'Boost past their flyer to get the first go at the sparks, and feint late at the hoops.'}${snatched ? ` You snatched ${snatched} spark${snatched > 1 ? 's' : ''} off their flyer.` : ''}</p>`,
    options: ['Play another match', 'Race a student, live', 'Back to the grounds'],
  });
  ctx.go(...[['galehoop', { match: true }], ['hooprace', { mode: 'quick' }], ['hub']][again]);
}

// ====================================================================
// Galehoop, live: a race against another student
// ====================================================================
// The records office pairs two racers (the Duelling Club's line, versus.js, with game=race) and gives them
// both the same course; each flies it on their own computer and sees the other's flyer where they really
// are, ahead or behind. Three flights, sparks banked through the hoops as in a house match: most points wins.
// Neither sees the other's name, and their flyer is a student of their house, not their own look.
const RACE_POINTS = 15;
const seeded = seed => {                                    // a small, good random number generator (mulberry32)
  let a = seed >>> 0;
  return (lo, hi) => {
    a = (a + 0x6D2B79F5) | 0; let t = Math.imul(a ^ (a >>> 15), 1 | a); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return lo + (hi - lo) * (((t ^ (t >>> 14)) >>> 0) / 4294967296);
  };
};
const RACE_WHY = { ...WHY, none: 'There is no race with that code. Check it with your rival.', full: 'Every race on the pitch is taken. Try again in a minute.', left: 'Your rival has left the pitch.',
  unreachable: 'The pitch could not be reached. Try again in a moment.', closed: 'The line to the pitch dropped. Try again.' };
// Waits on the pitch until a rival is found. Resolves the line, or null.
function raceMeet(ctx, query) {
  return new Promise(res => {
    const line = openLine({ game: 'race', ...query });
    const head = el('h2', { text: query.quick ? 'Finding you a rival…' : 'Opening a race…' }), body = el('div', { class: 'panel-body' });
    if (query.quick) body.replaceChildren(el('div', { class: 'seeking', 'aria-hidden': 'true' }, el('i'), el('i'), el('i')),
      el('p', { class: 'fine' }, el('i', { class: 'live-dot' }), 'Looking for another flyer on the pitch…'));
    const panel = el('div', { class: 'panel parchment center-panel versus-wait' }, head, body,
      el('div', { class: 'row' }, el('button', { class: 'btn ghost', 'data-wand': true, text: 'Cancel', onclick: () => { sfx.click(); done(null); } })));
    ctx.ui.append(panel);
    let over = false;
    function done(v) { if (over) return; over = true; panel.remove(); line.onState = null; if (!v) line.close(); res(v); }
    line.onState = (state, why) => {
      if (state === 'room') {
        head.textContent = 'Your race';
        body.replaceChildren(el('p', { html: 'Tell your rival this code. They open <b>Galehoop</b>, then <b>Live race: join a room</b>.' }),
          el('p', { class: 'room-code', 'aria-label': `Race code ${line.code.split('').join(' ')}`, text: line.code }),
          el('p', { class: 'fine', html: '<i class="live-dot"></i>Waiting for them to arrive…' }));
      } else if (state === 'ready') { sfx.chime(); done(line); }
      else if (state === 'gone') { banner(RACE_WHY[why] || RACE_WHY.closed, 3400); done(null); }
    };
    ctx.cleanups.push(() => done(null));
  });
}

async function hooprace(ctx, p = {}) {
  const d = save.data, mine = houseOf() || HOUSES.emberhart;
  setBackdrop(''); hudTitle('Galehoop · a live race');
  world.set('pitch', { color: hexOf(mine.color) });
  let line = null;
  ctx.cleanups.push(() => { if (line) line.close(); });
  let query = p.mode === 'room' ? {} : { quick: 1 };
  if (p.mode === 'join') { const code = await askCode(ctx); if (!ctx.alive) return; if (!code) { ctx.go('galehoop'); return; } query = { room: code }; }
  line = await raceMeet(ctx, query);
  if (!ctx.alive) return;
  if (!line) { ctx.go('galehoop'); return; }
  const rivalId = HOUSES[line.rival.house] ? line.rival.house : pick(HOUSE_IDS.filter(id => id !== d.house)), rh = HOUSES[rivalId];
  const who = HOUSES[line.rival.house] ? `${rh.name} rival` : 'Your rival';
  hudTitle(`Galehoop · live against a ${who.replace(/^Your /, '')}`);
  const st = openPitch(ctx, rivalId), hud = pitchHud(ctx);
  // what we hear of them: where they are, what they carry, their score, how many flights they have finished
  const remote = { u: 0, v: 0, t: 0, b: 0 }, look = randomLook();
  let theirs = { score: 0, carry: 0, done: 0 }, left = false, racing = false, show = () => {};
  line.onMove = m => {
    if (m.k === 'fly') Object.assign(remote, { u: m.x, v: m.y, t: m.t, b: m.b });
    else if (m.k === 'carry') theirs.carry = m.n;
    else if (m.k === 'score') theirs.score = m.n;
    else if (m.k === 'done') theirs.done = Math.max(theirs.done, m.n);
    else if (m.k === 'gone') { if (!left && racing) banner(RACE_WHY.left, 2600); left = true; remote.gone = true; }
    show();
  };
  const until = ok => new Promise(r => { if (ok()) return r(); const off = ctx.onUpdate(() => { if (ok()) { off(); r(); } }); });
  // up you go, as in a house match
  st.flying = false; st.speed = 0; st.riderless = false; st.stand = 1; st.fp = 0;
  seatYou(ctx, st);
  const LOW = [0, 1.25, -1.8];
  st.rider.position.set(...LOW); st.rider.rotation.set(0, 0, 0);
  banner(HOUSES[line.rival.house] ? `Your rival flies for ${rh.name}. Same course, three flights: most points wins.` : 'Your rival is here. Same course, three flights: most points wins.', 3400);
  sfx.whoosh(1, 0);
  await tween(1.4, k => {
    const e = k * k * (3 - 2 * k);
    st.stand = 1 - e;
    st.rider.position.set(0, LOW[1] + (4.15 - LOW[1]) * e + Math.sin(k * Math.PI) * .4, LOW[2] + (st.PLANE - LOW[2]) * e);
  });
  st.stand = 0; st.flying = true; st.speed = 6;
  const power = broomPower(ctx, st, { boost: true, drain: 1 / 18 });
  power.onFall = () => { voiceOver(['gale/fell']); floatText('You fell off!', fx.W / 2, fx.H * .38, '#ff9a8a', 38); };
  // where you are, a dozen times a second while you fly (in the lane, so it reads the same on any screen)
  let sendT = 0;
  ctx.onUpdate(dt => {
    if (!racing || (sendT -= dt) > 0) return;
    sendT = 1 / 12;
    const L = lane(st), r = st.rider.position;
    line.send({ k: 'fly', x: (r.x - L.cx) / L.w, y: st.offCourse ? -1.6 : (r.y - L.cy) / L.h, t: st.courseT || 0, b: st.boost > 0 ? 1 : 0 });
  });
  const leadTag = el('div', { class: 'fly-lead', style: `--h:${mine.color}; --r:${rh.color}` }); ctx.ui.append(leadTag);
  const stars = n => '✦'.repeat(Math.min(8, n)) + (carryMult(n) > 1 ? ` ×${carryMult(n)}` : '');
  for (let round = 0; ; round++) {
    let us = 0, carried = 0, f = 0;
    theirs = { score: 0, carry: 0, done: 0 };
    const rnd = seeded(line.rival.seed + round * 7919 || 1 + round);
    const score = () => `You ${us}  ·  ${theirs.score} ${who.replace(/^Your /, '').replace(/^./, c => c.toUpperCase())}`;
    show = (s = null) => { if (s) carried = s.carried; if (racing) hud.set(score(), `Flight ${f + 1} of 3 · you carry ${carried ? stars(carried) : 'nothing'} · they carry ${theirs.carry ? stars(theirs.carry) : 'nothing'}`); };
    for (; f < 3; f++) {
      hud.set(score(), `Flight ${f + 1} of 3 · waiting for your rival…`);
      line.send({ k: 'go' });
      const there = await line.wait('go');
      if (!ctx.alive) return;
      if (!there || left) break;
      remote.t = 0; carried = 0; racing = true; power.start(); show();
      let ahead = null;
      const lead = ctx.onUpdate(() => { const now = st.rivalLead == null ? null : st.rivalLead < -.3; if (now !== ahead) { ahead = now; if (now != null) leadTag.textContent = now ? 'You are in front' : 'Your rival is in front'; leadTag.classList.toggle('mine', !!now); } });
      await fly(ctx, st, gameRun(7 + f, { comet: f === 1, sway: .16, rnd }), {
        speed: 17 + f * 1.5, keeper: 2.8,
        rival: { color: hexOf(rh.color), house: rivalId, look, remote },
        onEvent(kind, s, n) {
          if (kind === 'goal' && n) { us += n * 10 * carryMult(n); st.cheer('left', 2.5); line.send({ k: 'score', n: us }); }
          if (kind === 'comet') { us += 30; st.cheer('left', 2); line.send({ k: 'score', n: us }); }
          if (s.carried !== carried) line.send({ k: 'carry', n: s.carried });
          show(s);
        },
      });
      if (!ctx.alive) return;
      racing = false; power.stop(); st.speed = 6; lead(); st.rivalLead = null; leadTag.textContent = '';
      line.send({ k: 'carry', n: 0 }); line.send({ k: 'done', n: f + 1 });
      if (theirs.done < f + 1 && !left) hud.set(score(), 'Waiting for your rival to finish the flight…');
      await until(() => theirs.done >= f + 1 || left || !ctx.alive);
      if (!ctx.alive) return;
      if (left) break;
      hud.set(score(), f < 2 ? 'Back to the start' : 'Full time');
      await ctx.wait(1.6);
      if (!ctx.alive) return;
    }
    hud.set('', '');
    if (left) {
      await choice(ctx, { title: 'Your rival has gone', cls: 'small', html: `<p>${RACE_WHY.left} The race is off, and nothing is lost.</p>`, options: ['Back to the grounds'] });
      break;
    }
    const won = us > theirs.score, drew = us === theirs.score;
    d.club.liveRaces = (d.club.liveRaces || 0) + 1; if (won) d.club.liveRaceWins = (d.club.liveRaceWins || 0) + 1;
    save.store();
    if (won) { sfx.fanfare(); fx.sparkle(fx.W / 2, fx.H * .4, { n: 140, color: mine.color, speed: 460, life: 1.8 }); givePoints(RACE_POINTS, 'winning a live Galehoop race'); }
    const i = await choice(ctx, {
      title: won ? 'You win the race!' : drew ? 'A dead heat' : 'Beaten to the hoops', cls: 'small',
      html: `<table class="score"><tr><td>You</td><td>${us}</td></tr><tr><td>${who.replace(/^Your /, '').replace(/^./, c => c.toUpperCase())}</td><td>${theirs.score}</td></tr></table><p class="fine">${won ? `${RACE_POINTS} points to ${mine.name}.` : drew ? 'Not a spark between you.' : 'Carry more at once: three sparks count double, six treble.'}</p>`,
      options: ['Race again', 'Back to the grounds'],
    });
    if (!ctx.alive) return;
    if (i !== 0) break;
    line.send({ k: 'again' });
    hud.set('', 'Asking your rival for another race…');
    const again = await line.wait('again');
    if (!ctx.alive) return;
    if (!again || left) { banner(RACE_WHY.left, 3200); break; }
  }
  line.close(); line = null;
  ctx.go('hub');
}

// Advanced Charms is its own file now (advcharms-class.js): Glassveil, Hithercall and Lanternsight.

// ====================================================================
// Advanced Potions — master recipes; each one earns an extra dose
// ====================================================================
const MASTER = [
  {
    id: 'healing', name: 'Greater Peppermint Cocoa', color: 0xff5a78, use: 'Master recipe: two flasks of Healing for your satchel.',
    steps: [{ t: 'cast', spell: 'hearthflare' }, { t: 'add', ing: 'moondew', n: 3 }, { t: 'stir', dir: 1, n: 4 }, { t: 'add', ing: 'sunpetal', n: 2 }, { t: 'stir', dir: -1, n: 3 },
      { t: 'cast', spell: 'thawsplash' }, { t: 'add', ing: 'silverleaf', n: 1 }, { t: 'cast', spell: 'hearthflare' }, { t: 'stir', dir: 1, n: 2 }, { t: 'cast', spell: 'thawsplash' }],
  },
  {
    id: 'focus', name: 'Clearwater Gingerbread Tonic', color: 0x5af0e0, use: 'Master recipe: two flasks of Focus for your satchel.',
    steps: [{ t: 'cast', spell: 'hearthflare' }, { t: 'add', ing: 'silverleaf', n: 2 }, { t: 'add', ing: 'glimmer', n: 1 }, { t: 'stir', dir: 1, n: 3 }, { t: 'cast', spell: 'thawsplash' },
      { t: 'add', ing: 'moondew', n: 2 }, { t: 'stir', dir: -1, n: 4 }, { t: 'cast', spell: 'hearthflare' }, { t: 'add', ing: 'sunpetal', n: 1 }, { t: 'stir', dir: 1, n: 2 }, { t: 'cast', spell: 'thawsplash' }],
  },
  {
    id: 'thunder', name: 'Stormglass Thunderbrew', color: 0xffd65a, use: 'Master recipe: two flasks of Thunderbrew for your satchel.',
    steps: [{ t: 'add', ing: 'emberroot', n: 1 }, { t: 'cast', spell: 'hearthflare' }, { t: 'add', ing: 'bognettle', n: 2 }, { t: 'stir', dir: -1, n: 4 }, { t: 'add', ing: 'glimmer', n: 2 },
      { t: 'stir', dir: 1, n: 3 }, { t: 'add', ing: 'emberroot', n: 2 }, { t: 'cast', spell: 'thawsplash' }, { t: 'add', ing: 'moondew', n: 1 }, { t: 'stir', dir: -1, n: 2 }],
  },
];
// The Goldenhour Elixir: extra credit at the end of Advanced Potions. Two tinctures, a blend of the two, then the
// elixir itself, each brewed into a flask that goes up on the shelf to be called down for the next; the recipe is
// only in the book, and the whole thing runs against one glass of sand. Brewed, it helps on the longest night
// (save.data.luck); failed, the class is still passed.
const TINCTURES = {
  dawnlight: { name: 'Dawnlight Tincture', color: 0xffa94d },
  starfall: { name: 'Starfall Tincture', color: 0x8fb4ff },
  twilight: { name: 'Twilight Blend', color: 0xd38cff },
};
Object.assign(ING, TINCTURES);
const FIRST = ['moondew', 'emberroot', 'silverleaf', 'glimmer', 'bognettle', 'sunpetal'];
export const LUCK = [
  { id: 'dawnlight', name: 'Dawnlight Tincture', color: 0xffa94d, use: 'The first tincture: the warmth of the morning.',
    steps: [{ t: 'cast', spell: 'hearthflare' }, { t: 'add', ing: 'sunpetal', n: 2 }, { t: 'stir', dir: 1, n: 3 }, { t: 'add', ing: 'emberroot', n: 1 }, { t: 'cast', spell: 'thawsplash' }] },
  { id: 'starfall', name: 'Starfall Tincture', color: 0x8fb4ff, use: 'The second tincture: the clearness of a winter night.',
    steps: [{ t: 'add', ing: 'moondew', n: 1 }, { t: 'add', ing: 'glimmer', n: 1 }, { t: 'cast', spell: 'hearthflare' }, { t: 'stir', dir: -1, n: 2 }, { t: 'add', ing: 'silverleaf', n: 1 }, { t: 'cast', spell: 'thawsplash' }] },
  { id: 'twilight', name: 'Twilight Blend', color: 0xd38cff, use: 'The two tinctures together. A blend is never heated.',
    steps: [{ t: 'add', ing: 'dawnlight', n: 1 }, { t: 'add', ing: 'starfall', n: 1 }, { t: 'stir', dir: 1, n: 2 }, { t: 'stir', dir: -1, n: 1 }] },
  { id: 'goldenhour', name: 'Goldenhour Elixir', color: 0xffd54a, use: 'Bottled luck, for one long night.',
    steps: [{ t: 'cast', spell: 'hearthflare' }, { t: 'add', ing: 'silverleaf', n: 1 }, { t: 'add', ing: 'twilight', n: 1 }, { t: 'stir', dir: 1, n: 3 }, { t: 'add', ing: 'sunpetal', n: 1 }, { t: 'stir', dir: -1, n: 2 }, { t: 'add', ing: 'emberroot', n: 1 }, { t: 'cast', spell: 'thawsplash' }] },
];
const LUCK_SAND = 6 * 60;                    // seconds of sand for all four brews

const dungeonWith = extra => world.set('dungeon', { ingredients: [...FIRST, ...extra].map(id => ({ id, color: ING[id].color })) });
const vial = (c, label) => `<div class="vial" style="--c:#${c.toString(16).padStart(6, '0')}"></div>${label}`;

async function advPotions(ctx) {
  setBackdrop(''); hudTitle('Advanced Potions · Professor Nettlewort');
  let st = dungeonWith([]);
  const N = 'Professor Nettlewort', d = save.data;
  await ctx.say(N, [say('adv-welcome'), say('adv-master'), say('adv-shelf'), say('adv-call'), say('adv-shapes')]);
  let total = 0;
  for (const rec of MASTER) {
    await ctx.say(N, [`${rec.name}. ${rec.steps.length} steps.`, say('adv-begin')]);
    let q = 0;
    for (;;) {
      q = await brew(ctx, st, rec, { strict: true, summon: true });
      if (q >= 70) break;
      givePoints(-5, 'a spoiled master potion');
      await ctx.say(N, [`${q}%.`, say('adv-again')]);
    }
    d.master[rec.id] = true; d.brews[rec.id] = Math.max(d.brews[rec.id] || 0, q); save.store();
    addPotion(rec.id, 2);                                  // a master brew fills two flasks (js/satchel.js)
    total += q; sfx.success();
    await choice(ctx, {
      title: `${rec.name} — bottled`, cls: 'small',
      html: vial(rec.color, `<p>Quality <b>${q}%</b>. Two flasks of it, into your satchel. Clip them to your belt before a duel.</p>`),
      options: ['Continue'],
    });
  }
  const pct = Math.round(total / MASTER.length);
  d.grades.advPotions = Math.max(d.grades.advPotions || 0, pct); save.store();
  sfx.fanfare();
  classAward('advPotions', pct, { max: 60, label: 'Advanced Potions' });
  await ctx.say(N, [`Advanced Potions: ${gradeOf(pct)}.`, say('adv-passed')]);
  if (!d.luck) await goldenhour(ctx, N);
  ctx.go('hub');
}

export async function goldenhour(ctx, N = 'Professor Nettlewort') {
  const d = save.data;
  await ctx.say(N, [say('luck-offer'), say('luck-how'), say('luck-optional')]);
  const pick_ = await choice(ctx, {
    title: 'The Goldenhour Elixir', cls: 'small',
    html: vial(0xffd54a, `<p><b>Extra credit.</b> Two tinctures, a blend of the two, and the elixir: four brews from the potions book, against ${LUCK_SAND / 60} minutes of sand.</p><p class="fine">Brew it, and it will help you on the longest night. Fail, and you have still passed the class.</p>`),
    options: ['Brew it', 'Not today'],
  });
  if (pick_ !== 0) { await ctx.say(N, [say('luck-declined')]); return; }
  await ctx.say(N, [say('luck-start')]);
  const clock = { left: LUCK_SAND }, made = [], pages = LUCK.map(r => ({ name: r.name, use: r.use, steps: r.steps }));
  for (let i = 0; i < LUCK.length; i++) {
    const rec = LUCK[i], st = dungeonWith(made);     // the flasks brewed so far wait on the shelf with the rest
    const q = await brew(ctx, st, rec, { strict: true, summon: true, book: { pages, at: i }, clock });
    if (q < 0) { sfx.dark(); await ctx.say(N, [say('luck-time')]); return; }
    if (q < 60) { sfx.fizz(); await ctx.say(N, [`${q}%.`, say('luck-spoiled')]); return; }
    sfx.success();
    if (i < LUCK.length - 1) { made.push(rec.id); await ctx.say(N, [say(i < 2 ? 'luck-tincture' : 'luck-blend')]); }
  }
  d.luck = true; save.store();
  sfx.fanfare(); givePoints(20, 'the Goldenhour Elixir');
  await ctx.say(N, [say('luck-done')]);
  await choice(ctx, {
    title: 'Goldenhour Elixir — bottled', cls: 'small',
    html: vial(0xffd54a, `<p>Bottled luck, for one long night. It goes in your satchel, and on the longest night of the year it will be on your side.</p>`),
    options: ['Continue'],
  });
}

// ====================================================================
// Advanced Defence — no hints, and stunners come back off a shield
// ====================================================================
async function advDada(ctx) {
  setBackdrop(''); hudTitle('Advanced Defence · Professor Ironwood');
  const st = world.set('hall');
  const I = 'Professor Ironwood', stats = { slips: 0 };
  // what each new spell does to the dummy while you learn it
  const show = (id, color) => () => {
    const p = world.project(st.opp.group.position);
    fx.sparkle(p.x, p.y, { n: 44, color, speed: 300, grav: id === 'rimebind' ? 40 : 0 });
    id === 'rimebind' ? sfx.freeze() : id === 'wrackthorn' ? sfx.wrack() : sfx.stun();
    const g = st.opp.group; st.opp.auto = false;
    tween(.6, k => { g.rotation.z = Math.sin(k * (id === 'wrackthorn' ? 30 : 12)) * .45 * (1 - k); }).then(() => { st.opp.auto = true; });
  };
  await ctx.say(I, [iw('adv-welcome'), iw('adv-rules'), iw('adv-three')]);
  const base = { hints: false, shapes: false, shieldDur: 2.1, staggerDur: 2.8, dmg: { bolt: 16, fire: 18, rubble: 24 }, potions: satchel(true) };
  const results = [];

  // 1. Stillstrike: stun, and break off a spell half cast
  await ctx.say(I, [iw('adv-still')]);
  await teach(ctx, 'stillstrike', show('stillstrike', '#ffe36a'), stats);
  await ctx.say(I, [iw('adv-still-duel'), iw('adv-satchel')]);
  results.push(await duelUntilWon(ctx, I, {
    ...base, spells: knownSpells(['stillstrike']), reflect: false, oppName: 'Ironwood’s dummy · Stillstrike', oppHP: 115,
    phases: [{ below: 1, windup: 3.0, gap: [1.8, 2.8], attacks: { bolt: 4, fire: 3, dark: 2, lock: 1.5 }, shieldChance: .18 }],
  }, [iw('adv-lost-1')]));

  // 2. Rimebind: freezes, through any shield; only fire answers it
  await ctx.say(I, [iw('adv-rime'), iw('adv-rime-answer')]);
  await teach(ctx, 'rimebind', show('rimebind', '#bff6ff'), stats);
  results.push(await duelUntilWon(ctx, I, {
    ...base, spells: knownSpells(['stillstrike', 'rimebind']), reflect: true, oppName: 'Ironwood’s dummy · Rimebind', oppHP: 140,
    phases: [{ below: 1, windup: 2.9, gap: [1.7, 2.7], attacks: { bolt: 4, fire: 2, freeze: 3, dark: 1.5, lock: 1 }, shieldChance: .22 },
      { below: .5, windup: 2.7, gap: [1.5, 2.4], attacks: { bolt: 4, fire: 2, freeze: 3, dark: 2, lock: 1.5, rubble: 2 }, shieldChance: .25, taunt: 'Ironwood stops holding back!' }],
  }, [iw('adv-lost-2')]));

  // 3. Wrackthorn: the curse
  await ctx.say(I, [iw('adv-wrack'), iw('adv-wrack-cost')]);
  await teach(ctx, 'wrackthorn', show('wrackthorn', '#ff4a8a'), stats);
  await ctx.say(I, [iw('adv-last')]);
  results.push(await duelUntilWon(ctx, I, {
    ...base, spells: knownSpells(['stillstrike', 'rimebind', 'wrackthorn']), reflect: true, staggerDur: 2.5, oppName: 'Ironwood’s dummy · in earnest', oppHP: 185,
    phases: [{ below: 1, windup: 2.7, gap: [1.5, 2.4], attacks: { bolt: 5, fire: 3, freeze: 2.5, dark: 2, lock: 2 }, shieldChance: .28 },
      { below: .5, windup: 2.4, gap: [1.2, 2.1], attacks: { bolt: 4, fire: 3, freeze: 3, dark: 2, lock: 2, rubble: 3 }, shieldChance: .32, taunt: 'Everything at once!' }],
  }, [iw('adv-lost-3')]));

  const avgHp = results.reduce((s, r) => s + r.hp, 0) / results.length, losses = results.reduce((s, r) => s + r.losses, 0);
  const pct = clamp(Math.round(52 + avgHp * .55 - losses * 6 - stats.slips * 2), 40, 100);
  save.data.grades.advDada = Math.max(save.data.grades.advDada || 0, pct); save.store();
  sfx.fanfare();
  classAward('advDada', pct, { max: 60, label: 'Advanced Defence' });
  await ctx.say(I, [`Advanced Defence: ${gradeOf(pct)}.`, iw('adv-passed')]);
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
  setBackdrop(''); hudTitle('Practice Duels');
  world.set('hall');
  const d = save.data;
  if (!d.club.duels) await ctx.say('Odalys Crane', [
    'New face! Welcome to the practice courtyard. I’m Odalys — I keep the list.',
    'It is practice in here: lose and nobody takes a single point off you. Win, and your house gets a few. Pick a partner.',
  ]);
  for (;;) {
    const i = await choice(ctx, {
      title: 'Choose your partner',
      html: `<ul class="partners">${PARTNERS.map(p => `<li><b>${p.name}</b> — ${p.about}. <i>${p.points} house points for a win.</i></li>`).join('')}<li><b>A clockwork duellist</b> — it thinks for itself, four levels from Easy to Expert. <i>3 to 15 house points for a win.</i></li></ul><p class="fine">Bouts so far: ${d.club.duels} · won ${d.club.wins}</p>`,
      options: [...PARTNERS.map(p => p.name.split(' ')[0] === 'Captain' ? 'Thorne' : p.name.split(' ')[0]), 'Clockwork', 'Leave'],
      cls: 'wide',
    });
    if (i === PARTNERS.length && ctx.alive) { ctx.go('versus', { practice: true }); return; }
    if (i >= PARTNERS.length || !ctx.alive) { ctx.go('hub'); return; }
    const p = PARTNERS[i];
    await bow(ctx);
    const r = await runDuel(ctx, { ...p.cfg, oppName: `${p.name}’s wand`, spells: knownSpells([]), potions: satchel(true) });
    d.club.duels++; if (r.won) d.club.wins++;
    save.store();
    if (r.won) { sfx.fanfare(); givePoints(p.points, `beating ${p.name} in a practice duel`); }
    await ctx.say(p.name, [r.won ? pick(['Good bout! I did not see that last one coming.', 'Well fought. Same time next week?', 'Hm. Again some time — I want that back.']) : pick(['Got you! Watch the glow a little earlier next time.', 'Close. Raise the shield just before it lands, not after.', 'Mine, I think. No points lost in here, remember.'])]);
  }
}

export const scenes = { flying, galehoop, hooprace, advCharms, advPotions, advDada, duelclub };
