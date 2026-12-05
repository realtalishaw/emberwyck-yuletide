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
// the flames. Then the four flames are marked where they came down, and what has to be done is told.
// (The four quests themselves come later.)
import { el, esc, save } from './core.js';
import { world } from './world.js';
import { sfx } from './sfx.js';
import { hudTitle, setBackdrop } from './ui.js';
import { film, picture, notes, cover, still, score, LOUD, SOFT, UNDER } from './films.js';
import { HOUSES } from './school.js';

// the four flames, each a house's, and where each came down (the colours are the houses')
const FLAMES = [
  { id: 'red', house: 'emberhart', skill: 'Charms', where: 'The old belfry in the pines', text: 'Frozen fast at the top of the tower. Free it with your charms.' },
  { id: 'blue', house: 'quillmoor', skill: 'Potions', where: 'The caves under the loch shore', text: 'Sunk deep where the cold is worst. Brew a Hearthfire Draught to carry it home.' },
  { id: 'gold', house: 'hearthwell', skill: 'Flying', where: 'High in the aurora', text: 'Racing the lights above the peaks. Catch it on your broom.' },
  { id: 'violet', house: 'duskthorn', skill: 'Defence', where: 'Out on the frozen loch', text: 'The storm has raised snow-knights from the ice to guard it. Duel your way through.' },
];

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
  setBackdrop('night'); world.clear?.(); hudTitle('The Yuletide Ball');
  const stage = el('div', { class: 'finale' });
  ctx.ui.append(stage);
  const skip = skipper(stage, 'Skip the film');
  const [B, F] = await Promise.all([notes('ball.json'), notes('flight.json')]);
  const fpsB = (B && B.fps) || 30, fpsF = (F && F.fps) || 30;
  const BEAT = 60 / ((B && B.bpm) || 76);                    // the instruments keep time from the ball's first frame

  if (!score.a || score.a.paused) score.load();
  const music = score.a;
  ctx.cleanups.push(() => { if (score.a === music) score.stop(2); });

  if (!still()) {
    const [doors, ball, flight] = await Promise.all([film('doors-ball', 'film film-full fin-film'), film('ball', 'film film-full fin-film'), film('flight', 'film film-full fin-film fin-hide')]);
    if (!ctx.alive) return;
    const films = (async () => {
      // the doors open; the music has already begun, so that the ball's first frame lands on a beat
      if (ball) stage.append(ball);
      if (doors) {
        stage.append(doors);
        const lead = doors.duration || 100 / fpsB;
        music.currentTime = Math.max(0, Math.ceil(lead / BEAT) * BEAT - lead);
        score.play(SOFT, 1.5); score.level(LOUD, lead);
        doors.addEventListener('playing', () => sfx.doors(), { once: true });
        await run(ctx, doors, fpsB, []);
        if (!ctx.alive) return;
      } else { music.currentTime = 0; score.play(LOUD, 1.5); }
      if (!ball) return;
      // the ball: in step with the music, then midnight
      const chimes = (B && B.chimes) || [404, 424, 444, 464, 484, 504, 524, 544, 564, 584, 604, 624];
      const ev = [
        [1, () => { const want = Math.ceil(((doors && doors.duration) || 0) / BEAT) * BEAT; if (Math.abs(music.currentTime - want) > .08) music.currentTime = want; }],
        [(B && B.clockTwelve) || 390, () => sfx.tick()],
        ...chimes.map((f, i) => [f, () => { sfx.strike(i); if (i) sfx.snuff(3 + i); }]),
        [chimes[5], () => score.level(0, (chimes[11] - chimes[5]) / fpsB)],                 // the music dies away with the lights
        [(B && B.lightsOut) || 630, () => sfx.dark()],
        [(B && B.burst) || 696, () => { sfx.burst(); sfx.storm(8); }],
        [((B && B.burst) || 696) + 45, () => { music.currentTime = 26; score.play(UNDER, .1); score.level(SOFT, 3); }],   // the theme, rising out of the storm
        [(B && B.flamesTorn) || 806, () => sfx.whoosh(1.3)],
        [((B && B.flamesOut) || 906) - 30, () => { sfx.whoosh(1, -.5); sfx.whoosh(1, .5); }],
        [((B && B.whiteout) || 955) - 4, () => { if (flight) { flight.classList.remove('fin-hide'); flight.play().catch(() => {}); } }],
      ];
      if (doors) doors.remove();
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
  if (!stage.querySelector('video')) {
    const end = await picture('flight-end.webp', 'film-full fin-film');
    if (!ctx.alive) return;
    if (end) stage.prepend(end); else world.night?.();
  }
  if (music.paused) { score.load(); score.play(SOFT, 3); } else score.level(SOFT, 2);
  d.done.ball = true; save.store();
  await told(ctx, stage, F);
}

// what happened, and what to do: the four flames marked where they came down
function told(ctx, stage, F) {
  const d = save.data, pos = (F && F.flames) || { red: [.15, .67], blue: [.83, .67], gold: [.21, .2], violet: [.7, .45] };
  const size = (F && F.size) || [1600, 900];
  const back = stage.querySelector('video, img');
  const mine = d.house;
  const marks = FLAMES.map((f, i) => {
    const H = HOUSES[f.house], own = f.house === mine;
    const dot = el('div', { class: 'fin-mark' + (own ? ' mine' : ''), style: `--c:${H.color}; --i:${i}` });
    const card = el('div', { class: 'fin-flame' + (own ? ' mine' : ''), style: `--c:${H.color}; --i:${i}` },
      el('p', { class: 'ff-house', text: own ? `${H.name}'s flame · yours` : `${H.name}'s flame` }),
      el('h3', { text: f.skill }),
      el('p', { class: 'ff-where', text: f.where }),
      el('p', { class: 'ff-text', text: f.text }));
    stage.append(dot, card);
    return { f, dot, card };
  });
  const panel = el('div', { class: 'fin-panel' },
    el('p', { class: 'fp-eyebrow', text: 'The Longest Night' }),
    el('h2', { text: 'The four flames are gone' }),
    el('p', { html: `At the twelfth stroke of midnight the storm tore the Lantern’s flame in four, one for each house, and flung them across the grounds. Until they burn together again, <b>the night will not end</b>. Bring all four home before dawn.` }),
    el('p', { class: 'fp-soon', text: 'The quests to bring them home open soon.' }),
    el('div', { class: 'fp-buttons' },
      el('button', { class: 'btn', 'data-wand': true, text: 'Back to the grounds', onclick: () => { sfx.click(); ctx.go('hub'); } }),
      d.done.exam ? el('button', { class: 'title-link', 'data-wand': true, text: 'Collect my certificate', onclick: () => { sfx.click(); ctx.go('graduation'); } }) : null));
  stage.append(panel);
  const place = () => {
    for (const { f, dot, card } of marks) {
      const [x, y] = back ? cover(back, size, ...pos[f.id]) : [pos[f.id][0] * innerWidth, pos[f.id][1] * innerHeight];
      dot.style.left = x + 'px'; dot.style.top = y + 'px';
      const w = card.offsetWidth, h = card.offsetHeight, right = f.id !== 'blue';
      let cx = right ? x + 34 : x - 34 - w, cy = y - h / 2;
      cx = Math.max(14, Math.min(innerWidth - w - 14, cx)); cy = Math.max(60, Math.min(innerHeight - h - 14, cy));
      card.style.left = cx + 'px'; card.style.top = cy + 'px';
    }
  };
  place();
  addEventListener('resize', place); ctx.cleanups.push(() => removeEventListener('resize', place));
  stage.classList.add('told');
  return new Promise(() => {});                                // stays until a button leaves
}

export const scenes = { yuleball };
