// The finale: the Yuletide Ball, and the Longest Night.
//
// Three films rendered in Blender (blender/ball.py and blender/flight.py), played back to back:
//   doors-ball  the great doors open on the Great Hall dressed for the ball
//   ball        the instruments play themselves to Winter Majesty; the clock strikes twelve and the lights go
//               out, stroke by stroke; the great window bursts in on a storm of snow; the Lantern's flame is
//               torn in four and the four flames fly out into the night, the camera chasing them
//   flight      out of the white-out, over the castle roofs and the pines, to where each flame comes to rest
// The sound is laid over them here, timed to the frame from Blender's notes (media/ball.json, flight.json):
// the music in step with the instruments, the twelve strokes, the snuffing, the burst, the storm, the rush of
// the flames. The clock, the breaking glass and the music after the dark are recordings (media/clock-strike.mp3,
// glass-break.mp3, finale-music.mp3). Then the dark.
//
// longnight  the Great Hall in the dark after the storm: light your wand (Candelume) and find Headmaster Marrowmere
//            frozen in ice by the fallen Lantern; thaw him (Hearthflare); he tells what has happened, and sends you
//            down to the frozen passages (the maze: maze.js)
// dawn       after the maze: the four flames come home through the broken window, the Lantern burns again, the
//            hall's lights come back; the Headmaster's awards and the graduation; then the score of the whole year
// Progress is kept in save.data.finale: { hall: true } after the dark hall, { maze: {...} } after the maze (maze.js
// writes it), { done: true } at the end. The grounds map (grounds.js) picks up at the right one.
import { el, esc, save, records, gradeOf, onBoard, graduated, postNote, gpa, gpaText } from './core.js';
import { world } from './world.js';
import { sfx, sound, recorded } from './sfx.js';
import { hudTitle, setBackdrop, banner, floatText, makeCaster, castHelp, helpButton } from './ui.js';
import { film, picture, notes, cover, still, score, LOUD, SOFT, MEDIA } from './films.js';
import { cameo } from './me.js';
import { HOUSES, givePoints, crestSVG } from './school.js';
import { SPELLS, CHARMS } from './gestures.js';
import { wand } from './tracker.js';
import { fx } from './fx.js';
import { makeFlame } from './flame.js';
import { line } from './marrowmere.js';
import { RECIPES } from './scenes-class.js';

// The clock is a recording of a run of slow strokes, about 1.7 s apart, and the film's come every 20 frames, so
// each of the twelve takes one of the recorded strokes in turn (these are where they fall in the file), cut
// just before the next one in the file would sound and left ringing under the next; the twelfth rings out.
const CLOCK = MEDIA + 'clock-strike.mp3', STROKES = [1.452, 3.193, 4.978, 6.654, 8.311], LAST = 10.002;
const GLASS = MEDIA + 'glass-break.mp3';

// The fade to black after the Ball's films: a curtain of true black over everything (outside the scene, so it
// holds while the next one loads), drawn slowly over the last frame of the flight with the music going down with
// it; it rises again only once the dark hall is there to be seen.
let curtainEl = null;
function curtain() {
  curtainEl?.remove();
  const c = curtainEl = el('div', { class: 'fin-black', 'aria-hidden': 'true' });
  document.body.append(c);
  void c.offsetWidth; c.classList.add('on');
  setTimeout(() => liftCurtain(), 15000);                     // (never left over everything, whatever happens)
  return c;
}
function liftCurtain() {
  const c = curtainEl;
  if (!c) return;
  curtainEl = null;
  c.classList.add('lift'); c.classList.remove('on');
  setTimeout(() => c.remove(), 2600);
}

function skipper(stage, text) {
  let go;
  const p = new Promise(r => { go = r; });
  const b = el('button', { class: 'title-link intro-skip', text, onclick: () => { sfx.click(); go(); b.remove(); } });
  stage.append(b);
  return { race: q => Promise.race([q, p]), remove: () => b.remove() };
}

// play a film, firing each timed event once as its frame is reached; resolves at the end
function run(ctx, v, fps, events) {
  return new Promise(res => {
    const left = [...events].sort((a, b) => a[0] - b[0]);
    const check = () => {
      const f = v.currentTime * fps + 1;
      while (left.length && f >= left[0][0]) left.shift()[1]();
    };
    ctx.onUpdate(check);
    v.addEventListener('timeupdate', check);
    v.addEventListener('ended', () => { check(); res(); }, { once: true });
    v.play().catch(res);
  });
}

async function yuleball(ctx) {
  const d = save.data;
  // what the student did before the Ball (tree-game.js, bells-game.js): the bells they rang peal as the doors open,
  // and the tree they dressed glows in their house's colour as the camera goes down the hall to it
  const yule = d.yule && typeof d.yule === 'object' ? d.yule : {};
  setBackdrop('night'); world.clear?.(); hudTitle('The Yuletide Ball');
  const stage = el('div', { class: 'finale' });
  ctx.ui.append(stage);
  const skip = skipper(stage, 'Skip the film');
  recorded.load(CLOCK); recorded.load(GLASS);
  const [B, F] = await Promise.all([notes('ball.json'), notes('flight.json')]);
  const fpsB = (B && B.fps) || 30, fpsF = (F && F.fps) || 30;
  const BEAT = 60 / ((B && B.bpm) || 76);                    // the instruments keep time from the ball's first frame

  if (!score.a || score.a.paused) score.load();
  let music = score.a;
  ctx.cleanups.push(() => { if (score.a === music) score.stop(2); });
  // after the dark the finale's own music takes over from the theme, and plays on to the end
  const drama = sound.track(new Audio(MEDIA + 'finale-music.mp3')); drama.preload = 'auto'; drama.volume = 0;
  const takeOver = (from, to, sec) => {
    if (score.a !== drama) { score.stop(.5); score.a = music = drama; }
    drama.volume = from; score.play(to, sec);
  };

  if (!still()) {
    const [doors, ball, flight] = await Promise.all([film('doors-ball', 'film film-full fin-film'), film('ball', 'film film-full fin-film'), film('flight', 'film film-full fin-film fin-hide')]);
    if (!ctx.alive) return;
    const films = (async () => {
      // the doors open; the music has already begun, so that the ball's first frame lands on a beat
      if (ball) stage.append(ball);
      if (flight) stage.append(flight);                         // waits, hidden, over the ball for the white-out
      if (doors) {
        stage.append(doors);
        const lead = doors.duration || 100 / fpsB;
        music.currentTime = Math.max(0, Math.ceil(lead / BEAT) * BEAT - lead);
        score.play(SOFT, 1.5); score.level(LOUD, lead);
        doors.addEventListener('playing', () => {
          sfx.doors();
          if (yule.bells) setTimeout(() => { if (ctx.alive) import('./bells-game.js').then(m => m.peal({ rounds: 1, gap: .3 })).catch(() => {}); }, 1400);
        }, { once: true });
        await run(ctx, doors, fpsB, []);
        if (!ctx.alive) return;
      } else { music.currentTime = 0; score.play(LOUD, 1.5); }
      if (!ball) return;
      // the ball: in step with the music, then midnight
      const chimes = (B && B.chimes) || [404, 424, 444, 464, 484, 504, 524, 544, 564, 584, 604, 624];
      const ev = [
        [1, () => { const want = Math.ceil(((doors && doors.duration) || 0) / BEAT) * BEAT; if (Math.abs(music.currentTime - want) > .08) music.currentTime = want; }],
        [(B && B.clockTwelve) || 390, () => sfx.tick()],
        ...chimes.map((f, i) => [f, () => {
          const last = i === chimes.length - 1, from = (last ? LAST : STROKES[i % STROKES.length]) - .01;
          if (!recorded.play(CLOCK, { from, dur: last ? 0 : 1.25, pan: i % 2 ? .12 : -.12 })) sfx.strike(i);
          if (i) sfx.snuff(3 + i);
        }]),
        [chimes[5], () => score.level(0, (chimes[11] - chimes[5]) / fpsB)],                 // the music dies away with the lights
        [(B && B.lightsOut) || 630, () => sfx.dark()],
        // the silence is broken: the window bursts, and the music crashes in with it, swelling through the storm
        [(B && B.burst) || 696, () => { sfx.burst(!recorded.play(GLASS)); sfx.storm(8); takeOver(SOFT, LOUD, 4); }],
        [(B && B.flamesTorn) || 806, () => sfx.whoosh(1.3)],
        [((B && B.flamesOut) || 906) - 30, () => { sfx.whoosh(1, -.5); sfx.whoosh(1, .5); }],
        [((B && B.whiteout) || 955) - 4, () => { if (flight) { flight.classList.remove('fin-hide'); flight.play().catch(() => {}); } }],
      ];
      if (doors) doors.remove();
      if (yule.tree) treeGlow(ctx, stage, ball, B, HOUSES[yule.tree.house] || HOUSES[d.house]);
      await run(ctx, ball, fpsB, ev);
      if (!ctx.alive || !flight) return;
      ball.remove();
      // the flight: out over the roofs and the pines; each flame comes to rest
      score.level(LOUD, 2);
      const rest = (F && F.rest) || 230, split = (F && F.split) || 150;
      if (flight.ended) return;
      await run(ctx, flight, fpsF, [
        [8, () => sfx.storm(3, .5)],
        [split, () => { sfx.whoosh(.8, -.6); sfx.whoosh(.8, .6); }],
        [rest - 40, () => sfx.chime()], [rest - 20, () => sfx.chime()], [rest, () => { sfx.chime(); score.level(SOFT, 3); }],
      ]);
    })();
    await skip.race(films);
    if (!ctx.alive) return;
    // after a skip, stop the films where they are and lay the last frame of the flight under what comes next
    stage.querySelectorAll('video').forEach(v => { v.pause(); if (v !== flight) v.remove(); });
    if (flight && !flight.ended) flight.remove();
  }
  skip.remove();
  d.done.ball = true; save.store();
  // the flight's last frame, as a picture; then it, and the music, fade into the dark of the hall
  const end = await picture('flight-end.webp', 'film-full fin-film fin-end');
  if (!ctx.alive) return;
  if (end) {
    stage.prepend(end);
    stage.querySelectorAll('video').forEach(v => v.remove());
  } else if (!stage.querySelector('video')) world.night?.();
  if (score.a) score.level(0, 3.4);
  await ctx.wait(.5);
  if (!ctx.alive) return;
  curtain();
  await ctx.wait(3.4);                                          // all the way to black, and a breath of it
  if (ctx.alive) ctx.go('longnight'); else liftCurtain();
}

// The great tree, dressed by the student before the Ball (tree-game.js), glows in their house's colour while the
// ball film's camera goes down the hall to it (frames 1-240, the tree in the middle of the picture), then fades as
// the camera lifts to the clock. Laid over the film as a soft coloured light; nothing in the film is changed.
function treeGlow(ctx, stage, v, B, house) {
  if (!house || !v) return;
  const size = (B && B.size) || [1600, 900];
  const box = el('div', { class: 'fin-treeglow', 'aria-hidden': 'true', style: `--h:${house.color}` });
  stage.append(box);
  // where the tree is in the film (fractions of the picture), at the frames between which it is eased
  const KEY = [[1, .5, .585, .055, .2], [120, .5, .52, .07, .24], [240, .5, .5, .125, .42], [262, .5, .46, .14, .46]];
  const off = ctx.onUpdate(() => {
    if (!box.isConnected) { off(); return; }
    const f = v.currentTime * ((B && B.fps) || 30) + 1;
    let i = 0; while (i < KEY.length - 2 && f > KEY[i + 1][0]) i++;
    const [f0, ...a] = KEY[i], [f1, ...b] = KEY[i + 1], t = Math.max(0, Math.min(1, (f - f0) / (f1 - f0)));
    const [x, y, rx, ry] = a.map((q, j) => q + (b[j] - q) * t);
    const k = Math.max(innerWidth / size[0], innerHeight / size[1]), w = size[0] * k, h = size[1] * k;
    const left = (innerWidth - w) / 2, top = (innerHeight - h) / 2;
    Object.assign(box.style, { left: left + (x - rx) * w + 'px', top: top + (y - ry) * h + 'px', width: rx * 2 * w + 'px', height: ry * 2 * h + 'px' });
    const o = f < 20 ? (f - 1) / 19 : f > 236 ? Math.max(0, 1 - (f - 236) / 26) : 1;
    box.style.opacity = String(Math.max(0, o));
    if (f > 270) { off(); box.remove(); }
  });
  ctx.cleanups.push(() => { off(); box.remove(); });
}

// ---------- the Longest Night: the Great Hall in the dark (after the films) ----------
// Four stills rendered in Blender from one camera (blender/longnight.py): the hall by moonlight with the Headmaster
// frozen in his pillar of ice (ln-ice-moon), the same as the player's own wand-light shows it (ln-ice-wand), the
// Headmaster thawed with his wand alight (ln-free), and the hall at dawn (ln-dawn). media/longnight.json says where
// things are on them. The player's light is a pool of ln-ice-wand, seen through a soft round hole that follows the
// wand tip, over ln-ice-moon held almost black.
const HM = 'Headmaster Marrowmere', GOLD = '#ffcf7a';
const LN = { size: [1920, 1080], lantern: [.31, .36], flame: .08, head: [.53, .55], tip: [.585, .44], ice: [.47, .37, .62, .89], window: [.49, .26], figure: [.47, .44, .59, .88] };
const finale = () => { const d = save.data; if (!d.finale || typeof d.finale !== 'object') d.finale = {}; return d.finale; };

async function hallPlates(ctx, stage, names) {
  // the freed Headmaster is a living loop (breathing, beard and robe stirring, snow): a film where it can play,
  // the still picture where it cannot (or where the player asked for less motion). The scene never waits for it:
  // the still goes down first, and the loop is laid over it once it has come (see lateLoop)
  const calm = matchMedia('(prefers-reduced-motion: reduce)').matches;
  const plate = n => picture(`ln-${n}.webp`, `film-full ln-plate ln-${n}`);
  const [N, ...imgs] = await Promise.all([notes('longnight.json'), ...names.map(plate)]);
  const out = { N: { ...LN, ...(N || {}) } };
  names.forEach((n, i) => { out[n] = imgs[i]; });
  // a plate that is missing: the hall in its hush, darkened, stands in for it (the scene still plays through)
  for (const n of names) {
    if (out[n]) continue;
    const alt = await picture(n === 'dawn' ? 'hall.webp' : 'hall-hush.webp', `film-full ln-plate ln-${n} ln-stand-in`);
    if (alt) { out[n] = alt; out.N = { ...LN, size: [1920, 1080], lantern: [.5, .2855], flame: .0206, standIn: true }; }
  }
  if (!ctx.alive) return null;
  for (const n of names) if (out[n]) stage.append(out[n]);
  if (names.includes('free') && !calm && out.free && out.free.tagName === 'IMG' && !out.free.classList.contains('ln-stand-in')) lateLoop(ctx, out.free, 'film-full ln-plate ln-free');
  return out;
}
// the freed Headmaster's loop, fetched without a time limit (a slow connection, the ball's films still coming
// down, used to lose it after six seconds), laid just above the still once it can play through
function lateLoop(ctx, img, cls) {
  const safari = /^((?!chrome|chromium|crios|fxios|edg|android).)*safari/i.test(navigator.userAgent);
  const v = el('video', { class: cls, muted: true, playsinline: true, loop: true, preload: 'auto', 'aria-hidden': 'true' });
  v.muted = true; v.loop = true;
  const [src, type] = safari ? ['ln-free.mov', 'video/mp4; codecs="hvc1"'] : ['ln-free.webm', 'video/webm'];
  if (!v.canPlayType(type)) return;
  v.addEventListener('canplaythrough', () => {
    if (!ctx.alive || !img.isConnected) { v.removeAttribute('src'); v.load(); return; }
    img.after(v); v.play().catch(() => {});
  }, { once: true });
  v.src = MEDIA + src; v.load();
}

// where a point of the plates (0..1) is in the window
const onPlate = (P, x, y) => { const img = P.ice_moon || P['ice-moon'] || P.free || P.dawn; return img ? cover(img, P.N.size, x, y) : [x * innerWidth, y * innerHeight]; };

// the storm still blowing outside: gusts at the broken window, now and then
function wind(ctx, vol = .55) {
  let t = 99, on = true;
  ctx.onUpdate(dt => { t += dt; if (on && t > 6) { t = Math.random() * 1.5; sfx.storm(7.5, vol); } });
  return { set(v) { vol = v; }, stop() { on = false; } };
}

// a spell the player must think of for themselves: every spell they know can be cast, and only the right one does
// anything. No guide comes out (the Help button shows the shape, if asked). Resolves where on screen it was cast.
function cast(ctx, id) {
  return new Promise(res => {
    const known = [...new Set([...CHARMS, ...(save.data.spells || [])])].filter(s => SPELLS[s]);
    const c = makeCaster(ctx, {
      allowed: known.includes(id) ? known : [...known, id],
      onCast: (got, info) => {
        if (got === id) { c.stop(); res(info.end); return; }
        const [x, y] = info.end;
        setTimeout(() => ctx.alive && floatText('…nothing happens', x, y - 4, '#a9a0b8', 19), 380);
      },
    });
    ctx.cleanups.push(() => c.stop());
  });
}

// the little card that says what to do next, with the spell's shape drawn on it
function hintCard(stage) {
  const card = el('div', { class: 'ln-hint', role: 'status', 'aria-live': 'polite' });
  stage.append(card);
  return {
    show(eyebrow, title, text, id) {
      const sp = id && SPELLS[id];
      let svg = '';
      if (sp) {
        const xs = sp.path.map(p => p[0]), ys = sp.path.map(p => p[1]);
        const x0 = Math.min(...xs), y0 = Math.min(...ys), w = Math.max(...xs) - x0 || 1, h = Math.max(...ys) - y0 || 1, k = 40 / Math.max(w, h);
        const pts = sp.path.map(([x, y]) => `${(6 + (x - x0) * k + (40 - w * k) / 2).toFixed(1)},${(6 + (y - y0) * k + (40 - h * k) / 2).toFixed(1)}`);
        const [ex, ey] = pts[pts.length - 1].split(',').map(Number), [sx, sy] = pts[0].split(',').map(Number);
        svg = `<svg viewBox="0 0 52 52" aria-hidden="true"><polyline points="${pts.join(' ')}" fill="none" stroke="${sp.color}" stroke-width="3" stroke-linecap="round" stroke-linejoin="round"/><circle cx="${sx}" cy="${sy}" r="3.6" fill="#fff3c4"/><circle cx="${ex}" cy="${ey}" r="2.2" fill="${sp.color}"/></svg>`;
      }
      card.className = 'ln-hint on' + (sp ? ' spell' : '');
      card.innerHTML = `${svg ? `<div class="lh-shape">${svg}</div>` : ''}<div class="lh-words"><p class="lh-eyebrow">${esc(eyebrow)}</p><h3>${esc(title)}</h3><p>${esc(text)}</p>${sp ? `<p class="lh-how">${esc(castHelp())}</p>` : ''}</div>`;
    },
    hide() { card.classList.remove('on'); },
  };
}

// a soft warm glow on a spot (a wand tip burning), that flickers
function tipGlow(stage, cls = '') {
  const g = el('div', { class: 'ln-tip ' + cls });
  stage.append(g);
  return g;
}

// what the wand-light can fall on in the dark hall, and what you make of each (places on the plates, 0..1)
const GOAL = 'The Great Hall has gone dark and the Headmaster is frozen. Free the Headmaster to find out how to bring light back to the castle.';
const LOOK = [
  { at: 'lantern', title: 'The Lantern', text: 'Torn from its chain at the twelfth stroke. The glass is cold, and its flame is gone.' },
  { at: [.66, .17], title: 'The great window', text: 'Burst open by the storm. Snow is still blowing in over the Yule tree.' },
  { at: [.738, .39], title: 'The high table', text: 'Every candle snuffed at once. The wax is still soft.' },
  { at: [.12, .75], title: 'The feast', text: 'Left just as it was, mid-pudding. There is frost in the goblets.' },
  { at: [.207, .174], title: 'The house banners', text: 'Stiff with frost, and not one of them stirring.' },
  { at: [.952, .25], title: 'A fire-bowl', text: 'Burnt down to cold ash. Not a spark left in it.' },
];
const PAN = 1.12;                                               // the plates are shown a little larger, so the view can pan

// frost creeping out over the floor from the foot of the ice: line segments on the plate (in its pixels),
// each with when it starts and stops growing (seconds after the light comes)
function frostLines(N) {
  const [w, h] = N.size, x0 = N.ice[0] * w, x1 = N.ice[2] * w, y = N.ice[3] * h - 6, out = [];
  let seed = 11;
  const rnd = () => (seed = seed * 16807 % 2147483647) / 2147483647;
  const grow = (x, y, a, len, depth, t0) => {
    const x2 = x + Math.cos(a) * len, y2 = y + Math.sin(a) * len * .4, t1 = t0 + len / 8;   // flattened: it lies on the floor
    out.push([x, y, x2, y2, t0, t1, depth]);
    if (depth >= 4) return;
    const n = depth < 2 ? 2 : 1 + (rnd() < .5);
    for (let i = 0; i < n; i++) grow(x2, y2, a + (rnd() - .5) * 1.4, len * (.5 + rnd() * .3), depth + 1, t1 + rnd() * 1.2);
  };
  for (let i = 0; i < 10; i++) {
    const u = i / 9;
    grow(x0 + (x1 - x0) * u, y + (rnd() - .5) * 10, (u < .5 ? Math.PI : 0) + (rnd() - .5) * .8 + (u - .5) * .5, 26 + rnd() * 30, 0, 1 + rnd() * 4);
  }
  return out;
}

async function longnight(ctx) {
  const d = save.data, F = finale();
  setBackdrop('night'); world.clear?.(); hudTitle('The Longest Night');
  const stage = el('div', { class: 'finale ln', style: `--moon:0; --lit:0; --ps:${PAN}` });
  ctx.ui.append(stage);
  if (score.a) score.stop(2);
  // what you are here to do: said once, plainly, then kept small in the corner
  const intro = el('p', { class: 'ln-intro', role: 'status', text: GOAL });
  const stepEl = el('span');
  const goal = el('div', { class: 'ln-goal', 'aria-live': 'polite' }, el('b', { text: 'Free the Headmaster' }), stepEl);
  const note = el('div', { class: 'ln-note', role: 'status', 'aria-live': 'polite' });
  stage.append(intro, goal, note);
  const step = t => { stepEl.textContent = t; };
  const settle = () => { intro.classList.remove('on'); goal.classList.add('on'); };
  step('Light your wand');
  ctx.wait(.6).then(() => { if (ctx.alive) intro.classList.add('on'); });     // (even before the hall's pictures are in)
  ctx.wait(8.1).then(() => { if (ctx.alive) settle(); });
  const storm = wind(ctx, .5);
  const P = await hallPlates(ctx, stage, ['ice-moon', 'ice-wand', 'free']);
  ctx.wait(.3).then(liftCurtain);                               // the black after the Ball lifts on the dark hall
  ctx.cleanups.push(liftCurtain);
  if (!P) return;
  const N = P.N, lit = P['ice-wand'], calm = still();
  const cl = (v, a, b) => Math.max(a, Math.min(b, v));
  if (lit) lit.classList.add('ln-lit');
  // the Headmaster's head, a second time over the lit plate, so that it can shift a hair now and then
  const twitch = lit && !N.standIn && !calm ? lit.cloneNode() : null;
  if (twitch) { twitch.classList.add('ln-twitch'); lit.after(twitch); }
  // the life still in the ice: a light that flickers in it, and the faint breath of mist at his lips
  const iceGlow = el('div', { class: 'ln-icelight' }), breath = el('div', { class: 'ln-breath' }, el('i'));
  stage.append(el('div', { class: 'ln-life' }, iceGlow, breath));
  const glow = tipGlow(stage, 'ln-mine'), his = tipGlow(stage, 'ln-his');
  // the spell's shape comes from the Help button, if you ask it
  const card = hintCard(stage);
  let now = null;
  const hint = { show(...a) { now = a; }, hide() { now = null; help.hide(); } };
  const help = helpButton(ctx, {
    ask: () => now && { title: now[1], text: now[2] },
    show: h => { if (h && now) card.show(...now); else card.hide(); },
    onUse: () => { F.help = (F.help || 0) + 1; save.store(); },
  });
  const at = (x, y) => onPlate(P, x, y);
  const iceBox = () => [...at(N.ice[0], N.ice[1]), ...at(N.ice[2], N.ice[3])];

  // things to look at: a glint where your light finds one; click it, or hold the light on it, to look closer
  let looking = false, noteFor = null, noteT = 0;
  const look = s => {
    if (noteFor === s && noteT > 0) return;
    noteFor = s; noteT = 5.5;
    note.replaceChildren(el('b', { text: s.title }), el('span', { text: s.text }));
    note.classList.add('on');
    if (s.b) s.b.classList.add('seen');
    const [x, y] = at(...s.p);
    sfx.sparkle(); fx.sparkle(x, y, { n: 10, color: '#fff1b8', speed: 80, life: .7 });
  };
  const spots = LOOK.map(s => {
    const p = s.at === 'lantern' ? [N.lantern[0], N.lantern[1] - .04] : s.at;
    const o = { ...s, p, t: 0 };
    o.b = el('button', { class: 'ln-spot', 'aria-label': s.title, onclick: () => { if (looking) look(o); } });
    stage.append(o.b);
    return o;
  });
  const him = { title: HM, text: 'Sealed in a pillar of ice, his wand still raised. His eyes are open.', p: [(N.ice[0] + N.ice[2]) / 2, N.ice[1] + .03] };

  // the pool of light: it follows the wand tip, a little behind, and breathes like a candle. Near an edge of the
  // window the view drifts that way, as far as the plates go.
  let light = false, lx = innerWidth / 2, ly = innerHeight / 2, R = 0, age = 0, frozen = true, freed = false;
  let nearS = 0, spike = 0, frostT = 0, frostA = 0, twT = 3, twP = -1;
  const view = { s: PAN, x: 0, y: 0 };
  const edge = (v, m) => v < m ? -(1 - v / m) : v > 1 - m ? (v - 1 + m) / m : 0;
  const frost = N.standIn ? [] : frostLines(N);
  let map = { k: 1, ox: 0, oy: 0 };
  ctx.onUpdate(dt => {
    age += dt;
    const W = innerWidth, H = innerHeight;
    if (wand.visible) { const k = 1 - Math.exp(-dt * 9); lx += (wand.x * W - lx) * k; ly += (wand.y * H - ly) * k; }
    if (light && frozen && wand.visible) {
      view.x = cl(view.x + edge(wand.x, .13) * dt * .8, -1, 1);
      view.y = cl(view.y + edge(wand.y, .12) * dt * .6, -1, 1);
    }
    if (freed) view.s += (1 - view.s) * (1 - Math.exp(-dt * 1.2));
    const s = view.s, tx = -(s - 1) * W * (1 + view.x) / 2, ty = -(s - 1) * H * (1 + view.y) / 2;
    stage.style.setProperty('--px', tx.toFixed(1) + 'px'); stage.style.setProperty('--py', ty.toFixed(1) + 'px'); stage.style.setProperty('--ps', s.toFixed(4));
    const want = light ? Math.max(150, H * .24) : 0;
    R += (want - R) * (1 - Math.exp(-dt * 2.2));
    const r = R * (1 + .035 * Math.sin(age * 7.1) + .02 * Math.sin(age * 12.7));
    // the light's mask is drawn on the plate itself, so in the plate's own (unpanned) pixels
    stage.style.setProperty('--mx', ((lx - tx) / s).toFixed(1) + 'px'); stage.style.setProperty('--my', ((ly - ty) / s).toFixed(1) + 'px');
    stage.style.setProperty('--mr', (r / s).toFixed(1) + 'px');
    glow.style.left = lx + 'px'; glow.style.top = ly + 'px'; glow.style.opacity = Math.min(1, R / 120).toFixed(2);
    const [hx, hy] = at(...N.tip); his.style.left = hx + 'px'; his.style.top = hy + 'px';

    // the things to look at
    for (const o of spots) {
      const [x, y] = at(...o.p);
      o.b.style.left = x.toFixed(1) + 'px'; o.b.style.top = y.toFixed(1) + 'px';
      const dd = Math.hypot(lx - x, ly - y), vis = looking ? cl(1.3 - dd / (R * .9), 0, 1) : 0;
      o.b.style.opacity = vis.toFixed(2); o.b.classList.toggle('on', vis > .25);
      if (looking && dd < Math.max(30, R * .2)) { o.t += dt; if (o.t > .9) { o.t = -1e9; look(o); } } else o.t = 0;
    }
    if (noteT > 0) {
      noteT -= dt;
      if (noteT <= 0) note.classList.remove('on');
      const [x, y] = at(...noteFor.p);
      note.style.left = cl(x, 190, W - 190).toFixed(1) + 'px'; note.style.top = y.toFixed(1) + 'px';
      note.classList.toggle('below', y < 190);
    }

    // the ice: it catches your light, flickers, glints; frost creeps from its foot; his breath mists it
    const [a, b, c, e] = iceBox(), iw = c - a, ih = e - b;
    const dd = Math.hypot(lx - cl(lx, a, c), ly - cl(ly, b, e));
    nearS += ((light ? cl(1.1 - dd / R, 0, 1) : 0) - nearS) * (1 - Math.exp(-dt * 4));
    if (!frozen) return;
    const moon = light ? 1 : 0;
    spike *= Math.exp(-dt * 5);
    if (Math.random() < dt * .3) spike = .35 + Math.random() * .4;
    const flick = .8 + .12 * Math.sin(age * 2.3) + .08 * Math.sin(age * 5.9 + 1.3) + spike;
    iceGlow.style.cssText = `left:${a.toFixed(1)}px;top:${b.toFixed(1)}px;width:${iw.toFixed(1)}px;height:${ih.toFixed(1)}px;opacity:${((.07 * moon + .45 * nearS) * flick).toFixed(3)}`;
    if (moon && Math.random() < dt * (.25 + 2 * nearS)) fx.sparkle(a + Math.random() * iw, b + Math.random() * ih * .85, { n: 1, color: '#e9f7ff', speed: 5, life: 1.1, size: 1.7, grav: -3 });
    const [bx, by] = at(N.head[0], N.head[1] + .035);
    breath.style.cssText = `left:${bx.toFixed(1)}px;top:${by.toFixed(1)}px;--w:${(iw * .4).toFixed(1)}px;opacity:${(.12 * moon + .8 * nearS).toFixed(3)}`;
    if (light) frostT += dt;
    frostA = .1 * moon + .55 * nearS;
    const img = P['ice-moon'] || lit;
    if (img) {
      const rr = img.getBoundingClientRect(), k = Math.max(rr.width / N.size[0], rr.height / N.size[1]);
      map = { k, ox: rr.left + (rr.width - N.size[0] * k) / 2, oy: rr.top + (rr.height - N.size[1] * k) / 2 };
    }
    // now and then, while you are looking at him, he shifts a hair, as if trying to turn his head
    if (twitch) {
      const k0 = Math.max(W / N.size[0], H / N.size[1]), ox = (W - N.size[0] * k0) / 2, oy = (H - N.size[1] * k0) / 2;
      stage.style.setProperty('--hx', (ox + N.head[0] * N.size[0] * k0).toFixed(1) + 'px'); stage.style.setProperty('--hy', (oy + (N.head[1] + .03) * N.size[1] * k0).toFixed(1) + 'px');
      stage.style.setProperty('--hrx', (.05 * N.size[0] * k0).toFixed(1) + 'px'); stage.style.setProperty('--hry', (.09 * N.size[1] * k0).toFixed(1) + 'px');
      twT -= dt;
      if (twP < 0 && twT <= 0 && nearS > .4) { twP = 0; spike = .6; }
      if (twP >= 0) {
        twP += dt / 1.3;
        const u = Math.sin(Math.min(1, twP) * Math.PI);
        stage.style.setProperty('--tx', (1.8 * u).toFixed(2) + 'px'); stage.style.setProperty('--ty', (-.7 * u).toFixed(2) + 'px');
        twitch.style.opacity = u.toFixed(3);
        if (twP >= 1) { twP = -1; twT = 4 + Math.random() * 4; twitch.style.opacity = 0; }
      }
    }
  });
  ctx.onDraw(g => {
    if (!frost.length || frostA < .01) return;
    g.save(); g.lineCap = 'round'; g.strokeStyle = '#d8ecff';
    for (const [x1, y1, x2, y2, t0, t1, dep] of frost) {
      if (frostT <= t0) continue;
      const k = Math.min(1, (frostT - t0) / (t1 - t0));
      g.globalAlpha = frostA * (1 - dep * .14);
      g.lineWidth = Math.max(.6, (1.7 - dep * .3) * map.k);
      g.beginPath();
      g.moveTo(map.ox + x1 * map.k, map.oy + y1 * map.k);
      g.lineTo(map.ox + (x1 + (x2 - x1) * k) * map.k, map.oy + (y1 + (y2 - y1) * k) * map.k);
      g.stroke();
    }
    g.restore();
  });

  // 1. pitch dark: light your wand
  await ctx.wait(1.4);
  if (!ctx.alive) return;
  hint.show('It is pitch dark', 'Light your wand', 'Cast Candelume, the light spell: up to a peak, then down again, like a candle flame.', 'candelume');
  await cast(ctx, 'candelume');
  if (!ctx.alive) return;
  help.hide(); settle();
  light = true; looking = true; sfx.bell();
  fx.sparkle(lx, ly, { n: 40, color: '#fff1b8', speed: 260 });
  stage.style.setProperty('--lit', '1');
  stage.classList.add('ln-seeing');
  setTimeout(() => stage.style.setProperty('--moon', '.16'), 900);       // your eyes start to find the moonlight

  // 2. look about the hall until the light falls on the ice (and at anything else on the way)
  step('Find him in the dark');
  hint.show('The Great Hall', 'Look around', 'Move your wand to cast its light about the hall. Something is glinting at the foot of the dais.');
  await new Promise(res => {
    // (not at once: the light is still swelling, and the wand may well have come to rest in the middle of the hall)
    // and only once the light has been carried about the hall a little (he stands in the middle, where the wand
    // tends to rest, so he is found by looking, not by waiting)
    let on = 0, t = 0, swept = 0, px = lx, py = ly;
    const off = ctx.onUpdate(dt => {
      t += dt;
      swept += Math.hypot(lx - px, ly - py); px = lx; py = ly;
      const [x0, y0, x1, y1] = iceBox();
      const cx = Math.max(x0, Math.min(x1, lx)), cy = Math.max(y0, Math.min(y1, ly));
      const near = t > 2.5 && swept > Math.min(innerWidth, 1400) * .9 && Math.hypot(lx - cx, ly - cy) < R * .35;
      on = near ? on + dt : Math.max(0, on - dt * .5);
      if (on > 1.2) { off(); res(); }
    });
  });
  if (!ctx.alive) return;
  sfx.freeze(); help.hide();
  { const [x0, y0, x1, y1] = iceBox(); fx.sparkle((x0 + x1) / 2, (y0 + y1) / 2, { n: 30, color: '#bfe3ff', speed: 200 }); }
  look(him); spike = .8;
  step('Thaw the ice');
  hint.show('Frozen fast', 'It is Headmaster Marrowmere', 'He is sealed in a pillar of ice. Cast Hearthflare, the fire spell, to thaw him: up, down, and close the triangle.', 'hearthflare');

  // 3. thaw him
  const from = await cast(ctx, 'hearthflare');
  if (!ctx.alive) return;
  hint.hide();
  looking = false; noteT = 0; note.classList.remove('on');
  const [ix0, iy0, ix1, iy1] = iceBox();
  const to = [(ix0 + ix1) / 2, iy0 + (iy1 - iy0) * .55];
  const start = from || [lx, ly];
  sfx.flare(1.6);
  await new Promise(res => {                                   // a stream of fire from the wand to the ice
    let t = 0;
    const off = ctx.onUpdate(dt => {
      t += dt;
      const k = Math.min(1, t / .9), x = start[0] + (to[0] - start[0]) * k, y = start[1] + (to[1] - start[1]) * k - Math.sin(k * Math.PI) * 60;
      fx.sparkle(x, y, { n: 6, color: Math.random() < .5 ? '#ff9a4a' : '#ffd27a', speed: 90, life: .6, grav: -40 });
      if (t > 1.1) { off(); res(); }
    });
  });
  sfx.flare(1.2); sfx.fizz();
  stage.classList.add('ln-thaw');                               // the ice melts away: the thawed still fades up
  frozen = false; frostA = 0; freed = true;
  if (twitch) twitch.remove();
  stage.querySelectorAll('video.ln-free').forEach(v => v.play().catch(() => {}));   // the living loop, in case it was held back unseen
  let steam = 0;
  const offSteam = ctx.onUpdate(dt => {
    steam += dt;
    if (steam < 3.2 && Math.random() < dt * 30) fx.sparkle(ix0 + Math.random() * (ix1 - ix0), iy0 + Math.random() * (iy1 - iy0), { n: 2, color: '#e8f2ff', speed: 40, life: 1.4, grav: -70 });
    if (steam < 2.8 && Math.random() < dt * 22) fx.sparkle(to[0] + (Math.random() - .5) * (ix1 - ix0), to[1] + Math.random() * (iy1 - to[1]), { n: 2, color: '#ffb066', speed: 70, life: .5, grav: -50 });
  });
  for (let i = 0; i < 6; i++) setTimeout(() => ctx.alive && sfx.plop(), 900 + i * 380 + Math.random() * 200);
  await ctx.wait(3.4);
  offSteam();
  if (!ctx.alive) return;
  light = false;                                                // his own wand is lit now; yours can rest
  stage.classList.add('ln-free');
  storm.set(.3);

  // 4. what happened, and where to go
  const lines = [line('ln-thanks'), line('ln-storm'), line('ln-night'), line('ln-flame'), line(d.luck ? ['ln-send', 'ln-luck'] : 'ln-send')];
  await ctx.say(HM, lines);
  if (!ctx.alive) return;
  F.hall = true; save.store();
  storm.stop();
  stage.classList.add('fin-out');
  await ctx.wait(1.4);
  if (ctx.alive) ctx.go('maze');
}

// ---------- dawn: the four flames come home, and the graduation ----------
const HOUSE_FLAMES = ['emberhart', 'quillmoor', 'hearthwell', 'duskthorn'];
const AWARDS = [['bravery', 'Bravery in the dark'], ['courage', 'Courage against the storm'], ['skill', 'Skill with a wand']];

async function dawn(ctx, p = {}) {
  const d = save.data, F = finale();
  setBackdrop('night'); world.clear?.(); hudTitle('Dawn');
  const stage = el('div', { class: 'finale ln ln-dawnscene' + (p.scoreOnly ? ' ln-day' : '') });
  ctx.ui.append(stage);
  if (score.a) score.stop(1.5);
  const P = await hallPlates(ctx, stage, ['free', 'dawn']);
  if (!P) return;
  const N = P.N;
  const at = (x, y) => onPlate(P, x, y);
  const his = tipGlow(stage, 'ln-his');

  // the Lantern's flame, drawn live in its glass (as in the Sorting)
  let flame = makeFlame(80), lat = at(...N.lantern);
  if (flame) {
    flame.node.classList.add('ln-flame'); stage.append(flame.node);
    flame.set({ color: GOLD, power: p.scoreOnly ? 1.1 : 0 });
  }
  const halo = el('div', { class: 'ln-halo' }); stage.append(halo);
  const place = () => {
    lat = at(...N.lantern);
    const img = P.dawn || P.free, r = img.getBoundingClientRect(), k = Math.max(r.width / N.size[0], r.height / N.size[1]);
    const fh = Math.max(24, (N.flame || .06) * N.size[1] * k), w = Math.round(fh / .62 / 2);
    if (flame) { flame.size(w); flame.node.style.left = (lat[0] - w / 2) + 'px'; flame.node.style.top = (lat[1] - (1 - .36) * w * 2) + 'px'; }
    halo.style.left = lat[0] + 'px'; halo.style.top = lat[1] + 'px'; halo.style.setProperty('--r', fh * 3 + 'px');
    const [hx, hy] = at(...N.tip); his.style.left = hx + 'px'; his.style.top = hy + 'px';
  };
  place(); addEventListener('resize', place); ctx.cleanups.push(() => removeEventListener('resize', place));
  ctx.onUpdate(dt => { if (flame) { flame.tick(dt); halo.style.opacity = Math.min(1, Math.max(0, flame.power)).toFixed(3); } });

  // the music: the Yuletide theme, bright again
  score.load();
  const music = score.a;
  ctx.cleanups.push(() => { if (score.a === music) score.stop(2); });

  if (p.scoreOnly) {
    score.play(SOFT, 2);
    return scoreCard(ctx, stage);
  }
  // the graduation film (blender/longnight.py --film grad): the four flames come home, the Lantern flares, every
  // light in the hall comes back, the feast rises onto the tables and confetti falls; its music and sounds are one
  // recording (media/graduation.mp3). Without it (or with reduced motion) the hall does the same live, below.
  const G = still() ? null : await film('graduation', 'film film-full fin-film grad-film');
  if (!ctx.alive) return;
  if (G) {
    const skip = skipper(stage, 'Skip the film');
    stage.append(G);
    const snd = sound.track(new Audio(MEDIA + 'graduation.mp3')); snd.volume = .95;
    ctx.cleanups.push(() => { snd.pause(); });
    G.addEventListener('playing', () => { snd.currentTime = G.currentTime; snd.play().catch(() => {}); }, { once: true });
    const talk = ctx.say(HM, [line('dawn-home')]);
    await skip.race(run(ctx, G, 30, []));
    skip.remove();
    if (!ctx.alive) return;
    // the hall as the film leaves it, and the Lantern burning gold: the film dissolves into the live hall
    if (flame) flame.set({ color: GOLD, power: 1.2 });
    stage.classList.add('ln-day');
    score.play(SOFT, 3);
    const v0 = snd.volume, t0 = performance.now();
    const off = ctx.onUpdate(() => { const k = Math.min(1, (performance.now() - t0) / 2500); snd.volume = v0 * (1 - k); if (k >= 1) { snd.pause(); off(); } });
    G.classList.add('grad-out');
    setTimeout(() => G.remove(), 1800);
    await talk;
    if (!ctx.alive) return;
    await ctx.wait(1.4);
  } else {
  const storm = wind(ctx, .25);
  await ctx.wait(1.2);
  if (!ctx.alive) return;

  // 1. the four flames sweep back in through the broken window and into the Lantern
  const talk = ctx.say(HM, [line('dawn-home')]);
  const [wx, wy] = at(...N.window);
  await Promise.all(HOUSE_FLAMES.map((h, i) => new Promise(res => {
    const col = HOUSES[h].color, orb = el('div', { class: 'ln-orb', style: `--c:${col}` });
    stage.append(orb);
    const sx = wx + (i - 1.5) * 90, sy = wy - 40 + (i % 2) * 30;
    const cx = (sx + lat[0]) / 2 + (i - 1.5) * 160, cy = Math.min(sy, lat[1]) - 120 - i * 25;
    let t = -i * .55, played = false;
    const off = ctx.onUpdate(dt => {
      t += dt;
      if (t < 0) return;
      if (!played) { played = true; sfx.whoosh(.9, (i - 1.5) / 2); }
      const k = Math.min(1, t / 2.6), e = k * k * (3 - 2 * k), u = 1 - e;
      const x = u * u * sx + 2 * u * e * cx + e * e * lat[0], y = u * u * sy + 2 * u * e * cy + e * e * lat[1];
      orb.style.left = x + 'px'; orb.style.top = y + 'px'; orb.style.opacity = Math.min(1, t * 3).toFixed(2);
      fx.sparkle(x, y, { n: 2, color: col, speed: 50, life: .7, grav: -10 });
      if (k >= 1) {
        off(); orb.remove(); sfx.chime();
        fx.sparkle(lat[0], lat[1], { n: 26, color: col, speed: 200 });
        if (flame) flame.to({ color: col, power: .35 + i * .2, rate: 4 });
        res();
      }
    });
  })));
  if (!ctx.alive) return;
  // 2. all four together: the Lantern burns gold, the hall's lights come back, the music
  if (flame) flame.to({ color: GOLD, power: 1.2, rate: 1.4 });
  sfx.bell(); sfx.flare(1.4);
  fx.sparkle(lat[0], lat[1], { n: 60, color: '#ffe08a', speed: 320, life: 1.4 });
  stage.classList.add('ln-day');
  storm.stop();
  score.play(LOUD, 4);
  await talk;
  if (!ctx.alive) return;
  await ctx.wait(1.5);
  }

  // 3. the awards, and the graduation
  F.awards = F.awards || {};
  const award = i => {
    const a = AWARDS[i - 1];
    if (!a || F.awards[a[0]]) return;
    F.awards[a[0]] = true;
    givePoints(50, a[1]);
  };
  score.level(SOFT, 1.5);
  await ctx.say(HM, [line('dawn-over'), line('dawn-bravery'), line('dawn-courage'), line('dawn-skill'), line('dawn-graduate'), line('dawn-end')], {
    onLine: i => {
      if (i >= 1 && i <= 3) award(i);
      if (i === 4) {
        sfx.fanfare(); F.done = true; save.store();
        let t = 0;
        const off = ctx.onUpdate(dt => { t += dt; if (t > 4) return off(); if (Math.random() < dt * 14) fx.sparkle(Math.random() * fx.W, Math.random() * fx.H * .5, { n: 6, speed: 160, life: 1.6, grav: 90, color: ['#ffe08a', '#ff8ad6', '#9fd0ff', '#fff'][Math.floor(Math.random() * 4)] }); });
      }
    },
  });
  if (!ctx.alive) return;
  F.done = true; save.store();
  score.level(LOUD, 2);
  await scoreCard(ctx, stage);
}

// ---------- the score: everything the year has added up to ----------
const fmtTime = s => { s = Math.max(0, Math.round(+s || 0)); return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`; };
const ordinal = n => n + (['th', 'st', 'nd', 'rd'][(n % 100 - 20) % 10] || ['th', 'st', 'nd', 'rd'][n % 100] || 'th');

async function scoreCard(ctx, stage) {
  const d = save.data, F = finale(), H = HOUSES[d.house];
  const CLASSES = [['charms', 'Charms'], ['potions', 'Potions'], ['dada', 'Defence'], ['flying', 'Flying'], ['advCharms', 'Advanced Charms'], ['advPotions', 'Advanced Potions'], ['advDada', 'Advanced Defence']];
  const marks = CLASSES.filter(([id]) => d.grades[id]).map(([id, n]) => `<li><span>${n}</span><b>${gradeOf(d.grades[id])}</b><i>${Math.round(d.grades[id])}%</i></li>`).join('');
  const exam = d.exam ? `<li class="sc-exam"><span>The C.R.O.W.</span><b>${esc(d.exam.grade || gradeOf(d.exam.score || 0))}</b><i>${Math.round(d.exam.score || 0)}</i></li>` : '';
  const m = F.maze || {}, club = d.club || {};
  const night = [
    ['Time in the frozen passages', m.secs != null ? fmtTime(m.secs) : '—'],
    ['Snow-knights defeated', m.knights ?? '—'],
    m.sneaked != null ? ['Knights slipped past unseen', m.sneaked] : null,
    m.crossed ? ['The chasm', 'crossed on your broom'] : null,
    m.brewed ? ['Brewed in the dark', m.brewed === 'phoenix' ? 'the Phoenix Flame' : (RECIPES.find(r => r.id === m.brewed) || {}).name || 'a potion'] : null,
    ['Spells cast below', m.spells ?? '—'],
    ['Guesses at the Eternal Flame', m.flameTries ?? '—'],
    ['Goldenhour Elixir', m.luckUsed ? 'drunk, and lucky' : d.luck ? 'kept in your satchel' : 'not brewed'],
    // a wrong last guess at the Flame loses the whole night, and it begins again in the dark hall (maze.js)
    (m.fails ?? F.fails) > 0 ? ['Nights begun again', m.fails ?? F.fails] : null,
    ['Help asked for', (m.help ?? F.help) ? `${m.help ?? F.help} time${(m.help ?? F.help) === 1 ? '' : 's'}` : 'never'],
  ].filter(Boolean).map(([k, v]) => `<li><span>${k}</span><b>${esc(String(v))}</b></li>`).join('');
  const honours = [
    ...AWARDS.filter(([k]) => (F.awards || {})[k]).map(([, n]) => `${n} <em>+50</em>`),
    d.luck ? 'Brewed the Goldenhour Elixir' : null,
    club.matchWins ? `Galehoop: ${club.matchWins} won of ${club.matches}` : null,
    club.wins ? `Practice duels: ${club.wins} won of ${club.duels}` : null,
    club.liveWins ? `Live duels: ${club.liveWins} won of ${club.live}` : null,
    onBoard(d) ? 'On the Honours Board' : null,
  ].filter(Boolean).map(t => `<li>${t}</li>`).join('');
  const card = el('section', { class: 'ln-score', role: 'dialog', 'aria-label': 'Your year at Emberwyck' },
    el('div', { class: 'sc-head' },
      el('div', { class: 'sc-crest', html: d.house ? crestSVG(d.house, 58) : '' }),
      el('div', {},
        el('p', { class: 'sc-eyebrow', text: 'The Longest Night is over' }),
        el('h2', { text: 'Graduate of Emberwyck Academy' }),
        el('p', { class: 'sc-name', text: (d.name || 'Student') + (H ? ` · ${H.name}` : '') })),
      el('div', { class: 'sc-total' }, el('b', { text: String(d.points) }), el('span', { text: H ? `points won for ${H.name}` : 'house points' }))),
    el('div', { class: 'sc-grid' },
      el('div', { class: 'sc-col' }, el('h3', { text: 'Your marks' }), el('ul', { class: 'sc-list', html: (marks + exam) ? marks + exam + `<li class="sc-exam sc-gpa"><span>Grade point average</span><b>${gpaText(gpa(d))}</b><i>of 4.00</i></li>` : '<li><span>No marks yet</span></li>' })),
      el('div', { class: 'sc-col' }, el('h3', { text: 'The Longest Night' }), el('ul', { class: 'sc-list', html: night })),
      el('div', { class: 'sc-col' }, el('h3', { text: 'Honours' }), el('ul', { class: 'sc-list sc-honours', html: honours || '<li>Every one of them still to win</li>' }))),
    el('div', { class: 'sc-cup' }, el('h3', { text: 'The House Cup' }), el('div', { class: 'sc-houses', html: '<p class="sc-wait">Asking the trophy room…</p>' })),
    el('details', { class: 'sc-credits' }, el('summary', { text: 'Credits' }),
      el('div', { html: '<p><b>Emberwyck Academy: The Yuletide Ball</b>, an original game made for Netlify Unwrapped 2026.</p>'
        + '<p>Every hall and film built in code and rendered in Blender. The castle, the maze, the duels and the flying drawn live with Three.js. '
        + 'The students are from the KayKit Adventurers pack by Kay Lousberg (CC0), dressed for Emberwyck. '
        + 'Music, voices and sounds made with ElevenLabs. Spells drawn with your mouse, finger or wand, and read in your own browser. '
        + 'The House Cup, the live duels and the live Galehoop races run on a Netlify Server.</p><p>Thank you for playing.</p>' })),
    el('div', { class: 'sc-buttons' },
      el('button', { class: 'btn', 'data-wand': true, text: 'Back to the grounds', onclick: () => { sfx.click(); ctx.go('hub'); } }),
      el('button', { class: 'btn ghost', 'data-wand': true, text: 'The trophy room', onclick: () => { sfx.click(); ctx.go('cup', { board: true }); } })),
    records.shared && graduated(d) ? postNote(d, () => sfx.click()) : null);
  records.flush();       // a graduate goes up on the honours board by itself: now, rather than in a moment
  stage.append(card);
  // you, in your house's robes, cheering beside the crest
  const me = cameo({ cls: 'in-score' }); card.querySelector('.sc-head').prepend(me.el);
  ctx.cleanups.push(() => me.dispose());
  me.react('win');
  // the House Cup, live from the school's records
  const box = card.querySelector('.sc-houses');
  const show = b => {
    if (!b || !Array.isArray(b.houses)) return;
    const order = [...b.houses].sort((x, y) => y.points - x.points);
    const rank = order.findIndex(x => x.house === d.house) + 1;
    box.innerHTML = order.map((x, i) => { const h = HOUSES[x.house]; return h ? `<div class="sc-house${x.house === d.house ? ' mine' : ''}" style="--h:${h.color}"><i>${i + 1}</i><span>${h.name}</span><b>${x.points}</b></div>` : ''; }).join('')
      + (rank ? `<p class="sc-rank">${HOUSES[d.house].name} stands <b>${ordinal(rank)}</b>${rank === 1 ? ', and holds the cup' : ''}.</p>` : '');
  };
  await records.flush();
  if (!ctx.alive) return;
  const b = await records.board();
  if (!ctx.alive) return;
  if (b) show(b); else box.innerHTML = '<p class="sc-wait">The trophy room could not be reached just now.</p>';
  ctx.cleanups.push(records.live(({ board }) => show(board)));
  return new Promise(() => {});                                // stays until a button leaves
}

export const scenes = { yuleball, longnight, dawn };
