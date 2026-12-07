// Ringing the Yuletide Bells: an optional game before the Ball (the 'bells' seal on the grounds, open from the
// start). Five great bells hang in the tower (rendered in Blender: blender/belltower.py → media/belltower-plate.webp,
// the bells alone in media/belltower-bells.webp, and media/belltower.json saying where each bell's axle and mouth
// are). Glowing snowflakes drift down to the bells in time with a tune of the school's own (written for this game);
// ring each bell as its flake reaches it: click it (or press 1-5) with the mouse, or flick your finger or wand down
// over it, the way you pull a bell rope. Ring well and you hear the whole tune; at the end the tower rings out.
// The bells are synthesised here (Web Audio), through the game's Sound switch.
import { el, esc, save, clamp, lerp, gradeOf } from './core.js';
import { fx } from './fx.js';
import { world } from './world.js';
import { wand } from './tracker.js';
import { sfx, sound } from './sfx.js';
import { hudTitle, setBackdrop, banner, byMouse, helpButton } from './ui.js';
import { picture, notes, still } from './films.js';
import { FLAKES, sprite } from './flakes.js';
import { houseOf, classAward } from './school.js';
import { yule, card, stillView } from './tree-game.js';

// ---------- the bells' voices ----------
// D, E, F sharp, A and B: the great bell on the left is the deepest.
const PITCH = [293.66, 329.63, 369.99, 440.0, 493.88];
// a bell's partials: [ratio to its note, loudness, seconds to die away] (hum, prime, tierce, quint, nominal, and above)
const PARTIALS = [[.5, .5, 5.0], [1, .55, 3.4], [1.19, .32, 2.6], [1.5, .16, 2.0], [2, .42, 2.4], [2.51, .14, 1.3], [3.01, .1, 1.0], [4.17, .05, .7]];
const VOL = .55;
let tower = null;
function voice() {
  if (tower) { if (tower.ac.state === 'suspended') tower.ac.resume().catch(() => {}); return tower; }
  const AC = window.AudioContext || window.webkitAudioContext;
  if (!AC) return null;
  const ac = new AC(), out = ac.createGain(), dry = ac.createGain(), wet = ac.createGain(), verb = ac.createConvolver();
  out.gain.value = sound.on ? VOL : 0; out.connect(ac.destination);
  // the tower's echo: a short, dark, stony reverberation, made rather than recorded
  const len = Math.floor(ac.sampleRate * 2.6), ir = ac.createBuffer(2, len, ac.sampleRate);
  for (let c = 0; c < 2; c++) { const d = ir.getChannelData(c); for (let i = 0; i < len; i++) d[i] = (Math.random() * 2 - 1) * Math.pow(1 - i / len, 3.2) * (i < 40 ? i / 40 : 1); }
  verb.buffer = ir; dry.gain.value = .85; wet.gain.value = .34;
  dry.connect(out); verb.connect(wet); wet.connect(out);
  const bus = ac.createGain(); bus.connect(dry); bus.connect(verb);
  tower = { ac, out, bus };
  if (ac.state === 'suspended') ac.resume().catch(() => {});
  return tower;
}
// keep the bells in step with the game's Sound switch
function level() { if (tower) tower.out.gain.value = sound.on ? VOL : 0; }

// strike bell i (0-4) at audio time `at` (0: now)
function ring(i, { at = 0, vol = 1, dull = false } = {}) {
  const T = voice();
  if (!T || !sound.on) return;
  const { ac, bus } = T, t = Math.max(ac.currentTime, at || ac.currentTime), f = PITCH[i] / (dull ? 1 : 1);
  const pan = ac.createStereoPanner ? ac.createStereoPanner() : null;
  const g0 = ac.createGain(); g0.gain.value = vol * .16;
  if (pan) { pan.pan.value = (i - 2) * .28; g0.connect(pan); pan.connect(bus); } else g0.connect(bus);
  for (const [r, a, dec] of PARTIALS) {
    if (dull && r > 2.2) continue;
    const o = ac.createOscillator(), g = ac.createGain();
    o.frequency.value = f * r * (1 + (Math.random() - .5) * .002);
    const d = dec * (1.25 - i * .07) * (dull ? .45 : 1);
    g.gain.setValueAtTime(0, t); g.gain.linearRampToValueAtTime(a, t + .005); g.gain.exponentialRampToValueAtTime(.0001, t + d);
    o.connect(g); g.connect(g0); o.start(t); o.stop(t + d + .05);
  }
  // the clapper's strike: a bright tick of metal
  const n = ac.createBufferSource(), nb = ac.createBuffer(1, Math.floor(ac.sampleRate * .05), ac.sampleRate), nd = nb.getChannelData(0);
  for (let k = 0; k < nd.length; k++) nd[k] = (Math.random() * 2 - 1) * (1 - k / nd.length) ** 3;
  const bp = ac.createBiquadFilter(), ng = ac.createGain();
  bp.type = 'bandpass'; bp.frequency.value = f * 4; bp.Q.value = 2; ng.gain.value = dull ? .15 : .35;
  n.buffer = nb; n.connect(bp); bp.connect(ng); ng.connect(g0); n.start(t);
}
// a soft held chord under the tune (the tower's own hum), and the sleigh bells that keep the beat
function pad(freqs, at, dur, vol = 1) {
  const T = voice(); if (!T || !sound.on) return;
  const { ac, bus } = T;
  for (const f of freqs) {
    const o = ac.createOscillator(), g = ac.createGain();
    o.type = f < 150 ? 'sine' : 'triangle'; o.frequency.value = f;
    g.gain.setValueAtTime(0, at); g.gain.linearRampToValueAtTime(.022 * vol, at + .35); g.gain.setValueAtTime(.022 * vol, at + dur - .25); g.gain.linearRampToValueAtTime(0, at + dur + .2);
    o.connect(g); g.connect(bus); o.start(at); o.stop(at + dur + .3);
  }
}
function jingle(at, vol = 1) {
  const T = voice(); if (!T || !sound.on) return;
  const { ac, bus } = T;
  for (let j = 0; j < 3; j++) {
    const n = ac.createBufferSource(), nb = ac.createBuffer(1, Math.floor(ac.sampleRate * .09), ac.sampleRate), nd = nb.getChannelData(0);
    for (let k = 0; k < nd.length; k++) nd[k] = (Math.random() * 2 - 1) * (1 - k / nd.length) ** 2;
    const hp = ac.createBiquadFilter(), g = ac.createGain();
    hp.type = 'highpass'; hp.frequency.value = 6500 + j * 900; g.gain.value = .05 * vol;
    n.buffer = nb; n.connect(hp); hp.connect(g); g.connect(bus); n.start(at + j * .018);
  }
}

// A peal: the five bells rung down from the highest, twice round, then all together. The Yuletide Ball rings one as
// its doors open, for a student who rang the bells (finale.js). Quiet if the Sound is off.
export function peal({ rounds = 2, gap = .26, at = 0 } = {}) {
  const T = voice(); if (!T || !sound.on) return 0;
  level();
  let t = Math.max(T.ac.currentTime + .05, at);
  for (let r = 0; r < rounds; r++) for (let i = 4; i >= 0; i--) { ring(i, { at: t, vol: .8 }); t += gap; }
  t += gap;
  for (let i = 0; i < 5; i++) ring(i, { at: t + i * .02, vol: .7 });
  return t - T.ac.currentTime + 2;
}

// ---------- the tune ----------
// "The Bells of Emberwyck", written for this game: a tune of five notes (D E F# A B), four phrases of four bars.
// Each note is degree:beats (1 2 3 5 6 of the scale; r is a rest).
const TUNE = [
  '3:1 2:.5 3:.5 5:1 6:1 | 5:1.5 3:.5 2:2 | 3:1 5:.5 6:.5 5:1 3:1 | 2:1 1:1 2:2',
  '3:1 2:.5 3:.5 5:1 6:1 | 6:1.5 5:.5 3:2 | 2:1 3:.5 5:.5 3:1 2:1 | 1:4',
  '5:.5 6:.5 5:.5 3:.5 5:1 6:1 | 5:1 3:1 2:2 | 1:.5 2:.5 3:.5 5:.5 6:1 5:1 | 3:3 r:1',
  '3:1 2:.5 3:.5 5:1 6:1 | 5:1.5 3:.5 2:1 3:1 | 5:1 3:.5 2:.5 1:1 2:1 | 1:4',
].join(' | ');
const BELL_OF = { 1: 0, 2: 1, 3: 2, 5: 3, 6: 4 };
const CHORDS = ['D', 'A', 'Bm', 'Em', 'D', 'Bm', 'A', 'D', 'D', 'A', 'G', 'A', 'D', 'Bm', 'A', 'D'];
const CHORD = { D: [73.42, 146.83, 185.0, 220.0], A: [110.0, 164.81, 220.0, 277.18], Bm: [123.47, 185.0, 246.94, 293.66], Em: [82.41, 164.81, 196.0, 246.94], G: [98.0, 146.83, 196.0, 246.94] };
const BPM = 92, BEAT = 60 / BPM, COUNT_IN = 4;
function chart() {
  const out = []; let b = 0;
  for (const tok of TUNE.split(/\s+/)) {
    if (tok === '|') continue;
    const [deg, len] = tok.split(':');
    if (deg !== 'r') out.push({ beat: b, bell: BELL_OF[deg], len: +len });
    b += +len;
  }
  return { notes: out, beats: b };
}

// ---------- the game ----------
const JUDGE = { mouse: { perfect: .075, good: .16, late: 0 }, camera: { perfect: .12, good: .25, late: .11 } };   // seconds either side; camera input arrives late
const TRAVEL = 2.1;                                   // seconds a flake takes to fall to its bell

export async function belltower(ctx) {
  const d = save.data, house = houseOf(d), calm = still();
  setBackdrop(''); world.clear(); hudTitle('The Bell Tower · The Yuletide Bells');

  const stage = el('div', { class: 'yule-plate bt-plate', 'aria-hidden': 'true' });
  ctx.ui.append(stage);
  const [base, bellsImg, N] = await Promise.all([picture('belltower-plate.webp', 'yp-base'), picture('belltower-bells.webp', 'bt-src'), notes('belltower.json')]);
  if (!ctx.alive) return;
  if (!base || !N) { banner('The tower door is stuck fast just now.', 2600); await ctx.wait(2.4); if (ctx.alive) ctx.go('hub'); return; }
  const V = stillView();
  // snow falling past the arches, behind the bells
  const snow = el('canvas', { class: 'bt-snow' });
  stage.append(base, snow);
  // each bell: a window onto the picture of the bells, cut to its own box, turning about its axle
  const B = N.bells.map((b, i) => {
    const node = el('div', { class: 'bt-bell' });
    const img = bellsImg ? bellsImg.cloneNode() : null;
    if (img) { img.className = 'bt-bell-img'; node.append(img); }
    stage.append(node);
    return { ...b, i, node, img, a: 0, v: 0, flash: 0 };
  });
  const layout = () => {
    V.fit();
    const w = 1920 * V.k, h = 1080 * V.k;
    for (const b of B) {
      const pad = .012, x0 = b.box[0] - pad, y0 = b.box[1] - pad, x1 = b.box[2] + pad, y1 = b.box[3] + pad * 2;
      const [px, py] = V.at([x0, y0]), [qx, qy] = V.at([x1, y1]), [cx, cy] = V.at(b.pivot);
      Object.assign(b.node.style, { left: px + 'px', top: py + 'px', width: qx - px + 'px', height: qy - py + 'px', transformOrigin: `${cx - px}px ${cy - py}px` });
      if (b.img) Object.assign(b.img.style, { left: V.ox - px + 'px', top: V.oy - py + 'px', width: w + 'px', height: h + 'px' });
      b.mouthAt = V.at(b.mouth); b.pivotAt = [cx, cy]; b.r = Math.max(22, (qx - px) * .42);
    }
    // the lanes: from halfway to one neighbour to halfway to the other
    B.forEach((b, i) => { b.lane = [i ? (B[i - 1].mouthAt[0] + b.mouthAt[0]) / 2 : 0, i < 4 ? (b.mouthAt[0] + B[i + 1].mouthAt[0]) / 2 : innerWidth]; });
    layoutSnow();
  };

  // ---------- snow beyond the arches ----------
  const sg = snow.getContext('2d');
  let flakesBg = [], D = 1, arches = [];
  const bgSprites = FLAKES.map(f => sprite(f, 18, 1.6));
  function layoutSnow() {
    D = Math.min(devicePixelRatio || 1, 2);
    snow.width = Math.round(innerWidth * D); snow.height = Math.round(innerHeight * D);
    arches = (N.arches || []).map(poly => poly.map(p => V.at(p)));
    const xs = arches.flat().map(p => p[0]), ys = arches.flat().map(p => p[1]);
    const box = xs.length ? [Math.min(...xs), Math.min(...ys), Math.max(...xs), Math.max(...ys)] : [0, 0, innerWidth, innerHeight];
    flakesBg = Array.from({ length: calm ? 0 : 90 }, () => ({ box, x: box[0] + Math.random() * (box[2] - box[0]), y: box[1] + Math.random() * (box[3] - box[1]), r: .6 + Math.random() * 1.6, v: 14 + Math.random() * 26, ph: Math.random() * 6, big: Math.random() < .12, art: Math.floor(Math.random() * FLAKES.length) }));
  }
  function drawSnow(dt) {
    sg.setTransform(D, 0, 0, D, 0, 0); sg.clearRect(0, 0, innerWidth, innerHeight);
    if (!arches.length || !flakesBg.length) return;
    sg.save(); sg.beginPath();
    for (const a of arches) { a.forEach((p, i) => sg[i ? 'lineTo' : 'moveTo'](p[0], p[1])); sg.closePath(); }
    sg.clip();
    for (const f of flakesBg) {
      f.y += f.v * dt; f.ph += dt; f.x += Math.sin(f.ph) * 6 * dt;
      if (f.y > f.box[3] + 10) { f.y = f.box[1] - 10; f.x = f.box[0] + Math.random() * (f.box[2] - f.box[0]); }
      if (f.big) { const s = bgSprites[f.art]; sg.globalAlpha = .8; sg.drawImage(s.img, f.x - 9 * s.grow / 2, f.y - 9 * s.grow / 2, 9 * s.grow, 9 * s.grow); }
      else { sg.globalAlpha = .7; sg.fillStyle = '#e8f0ff'; sg.beginPath(); sg.arc(f.x, f.y, f.r, 0, 6.283); sg.fill(); }
    }
    sg.restore();
  }
  layout();
  addEventListener('resize', layout); ctx.cleanups.push(() => removeEventListener('resize', layout));

  // ---------- the bells move ----------
  const swing = (b, k = 1) => {
    b.flash = 1;
    if (!calm) b.v += (b.i % 2 ? -1 : 1) * (34 - b.i * 3) * k;
  };
  ctx.onUpdate(dt => {
    level();
    drawSnow(dt);
    for (const b of B) {
      if (!calm) { b.v += (-26 * b.a - 1.6 * b.v) * dt; b.a += b.v * dt; }
      b.flash = Math.max(0, b.flash - dt * 2.2);
      b.node.style.transform = b.a ? `rotate(${b.a.toFixed(2)}deg)` : '';
      b.node.style.filter = b.flash > .01 ? `brightness(${(1 + b.flash * .45).toFixed(2)}) drop-shadow(0 0 ${Math.round(18 * b.flash)}px rgba(255,214,140,${(.8 * b.flash).toFixed(2)}))` : '';
    }
  });

  // ---------- strikes: the mouse, the keys, a flick of the wand ----------
  const strikes = [];                                  // [bell, how, when (performance.now())] waiting to be judged
  const laneAt = x => { const b = B.find(b => x >= b.lane[0] && x < b.lane[1]); return b ? b.i : -1; };
  const onDown = e => {
    if (!byMouse() || e.button !== 0 || e.target.closest('button, a, input, #hud-right, #dialogue, .yule-card')) return;
    const i = laneAt(e.clientX);
    if (i >= 0 && e.clientY > innerHeight * .12) strikes.push([i, 'mouse', performance.now()]);
  };
  const KEYS = { 1: 0, 2: 1, 3: 2, 4: 3, 5: 4, a: 0, s: 1, d: 2, f: 3, g: 4 };
  const onKey = e => {
    if (e.repeat || e.ctrlKey || e.metaKey || e.altKey || e.target.closest?.('input, textarea')) return;
    const i = KEYS[e.key.toLowerCase()];
    if (i !== undefined) { strikes.push([i, 'key', performance.now()]); e.preventDefault(); }
  };
  addEventListener('mousedown', onDown); addEventListener('keydown', onKey);
  ctx.cleanups.push(() => { removeEventListener('mousedown', onDown); removeEventListener('keydown', onKey); });
  // with a finger or a wand: a quick flick downward, over the bell (like pulling its rope)
  let prev = null, vy = 0, vx = 0, rest = 0, flickFrom = null;
  ctx.onUpdate(dt => {
    rest = Math.max(0, rest - dt);
    if (byMouse() || !wand.visible) { prev = null; vy = vx = 0; return; }
    const x = wand.x * innerWidth, y = wand.y * innerHeight;
    if (prev) {
      const k = Math.min(1, dt * 18);
      vx += ((x - prev[0]) / dt / innerHeight - vx) * k; vy += ((y - prev[1]) / dt / innerHeight - vy) * k;
      if (vy < .3) flickFrom = [x, y];
      if (!rest && vy > 1.3 && vy > Math.abs(vx) * 1.3) {
        const i = laneAt((flickFrom || [x])[0]);
        if (i >= 0) { strikes.push([i, 'camera', performance.now()]); rest = .2; }
      }
    }
    prev = [x, y];
  });

  // ---------- help ----------
  const howTo = () => byMouse()
    ? 'Click a bell (or press 1 to 5) just as its snowflake reaches it.'
    : 'Hold your hand over a bell, and flick it down, like pulling a bell rope, just as its snowflake reaches it.';
  helpButton(ctx, { ask: () => ({ title: 'Ringing the bells', text: `${howTo()} The rings at the bells' mouths show where. Perfect timing rings loudest; a missed flake leaves a gap in the tune.` }) });

  // ---------- the start ----------
  const again = await card(ctx, {
    title: 'The Yuletide Bells',
    html: `<p>The tower’s five great bells have rung in the Ball for three hundred winters. Tonight they are yours to ring.</p>
<p>Glowing snowflakes drift down to the bells in time with the tune. ${howTo()}</p>
<p class="yule-note">${byMouse() ? 'Keys: 1 2 3 4 5 (or A S D F G), the deepest bell on the left.' : 'Ornamental notes ring by themselves; you ring the rest.'} About forty seconds.</p>`,
    options: ['Ring the bells', 'Listen first'],
  });
  if (!ctx.alive) return;
  const T = voice();
  if (again === 1) {                                    // the tune, played by the tower on its own
    banner('The Bells of Emberwyck', 2400);
    await play({ demo: true });
    if (!ctx.alive) return;
    await card(ctx, { title: 'Your turn', html: `<p>${howTo()}</p>`, options: ['Ring the bells'] });
    if (!ctx.alive) return;
  }
  const res = await play({ demo: false });
  if (!ctx.alive || !res) return;

  // ---------- the mark ----------
  const pct = Math.round(res.score / Math.max(1, res.n) * 100);
  if (pct >= 60) {                                     // the tower rings out over the grounds
    banner('The bells ring out across Emberwyck!', 3000);
    const secs = peal({ rounds: 3, gap: .22 });
    for (let r = 0; r < 3 * 5 + 1; r++) setTimeout(() => { if (ctx.alive) { const b = B[r < 15 ? 4 - (r % 5) : 2]; if (r >= 15) B.forEach(x => swing(x, .8)); else swing(b, .9); } }, r * 220 + 50);
    sfx.fanfare();
    await ctx.wait(Math.max(3, secs));
  } else await ctx.wait(1);
  if (!ctx.alive) return;
  const Y = yule(), had = Y.bells || null;
  Y.bells = { best: Math.max(pct, had?.best || 0), grade: gradeOf(Math.max(pct, had?.best || 0)), perfect: res.perfect, good: res.good, miss: res.miss, n: res.n, at: Date.now() };
  save.store();
  const got = classAward('bells', pct, { max: 30, label: 'The Yuletide Bells' });
  const choice = await card(ctx, {
    title: pct >= 90 ? 'A perfect peal' : pct >= 60 ? 'The bells are rung' : 'A few bells astray',
    cls: 'yule-result',
    html: `<p>${pct >= 60 ? 'The whole castle heard you. The Ball will begin to your bells.' : 'The tune came out in pieces, but the castle knows the Ball is near.'}</p>
<ul class="yule-stats"><li><span>Perfect</span><b>${res.perfect}</b></li><li><span>Good</span><b>${res.good}</b></li><li><span>Missed</span><b>${res.miss}</b></li><li><span>Best run</span><b>${res.best}</b></li><li><span>Mark</span><b>${gradeOf(pct)} · ${pct}%</b></li></ul>
<p class="yule-note">${got > 0 ? `${got} points to ${esc(house.name)}.` : had && had.best >= pct ? `Your best is still ${had.best}%.` : 'House points are paid for your best mark.'}</p>`,
    options: ['Back to the grounds', 'Ring them again'],
  });
  if (ctx.alive) ctx.go(choice ? 'belltower' : 'hub');

  // ---------- one performance of the tune (demo: the tower rings it alone) ----------
  function play({ demo }) {
    return new Promise(done => {
      const gentle = !byMouse();
      const { notes: all, beats } = chart();
      const ns = all.map(n => ({ ...n, auto: demo || (gentle && n.beat % 1 !== 0), judged: null }));
      const playable = ns.filter(n => !n.auto);
      const mode = byMouse() ? 'mouse' : 'camera';
      // the clock is the page's, always (the sound may start, or stop, part-way through);
      // a note is handed to the tower's sound at the matching moment of its own clock, a little ahead
      const ac = T && T.ac;
      const now = () => performance.now() / 1000;
      const live = () => !!ac && ac.state === 'running' && sound.on;
      const toAudio = tt => ac.currentTime + Math.max(0, tt - now());
      const t0 = now() + .6 + COUNT_IN * BEAT;           // when beat 0 of the tune falls
      const tOf = beat => t0 + beat * BEAT;
      let scheduled = -COUNT_IN - 1, combo = 0, best = 0, score = 0, perfect = 0, good = 0, miss = 0, finished = false;
      const show = el('div', { class: 'bt-hud' }, el('p', { class: 'bt-title', text: demo ? 'Listen' : 'Ring the bells' }), el('p', { class: 'bt-combo' }));
      ctx.ui.append(show);
      const comboEl = show.querySelector('.bt-combo');
      const shown = [];                                  // judgements floating up from the bells
      strikes.length = 0;
      const judge = (n, kind, b) => {
        n.judged = kind;
        if (kind === 'miss') { miss++; combo = 0; return; }
        const k = kind === 'perfect' ? 1 : .6;
        score += k; combo++; best = Math.max(best, combo);
        if (kind === 'perfect') perfect++; else good++;
        ring(n.bell, { vol: kind === 'perfect' ? 1 : .8 }); swing(B[n.bell], k);
        fx.sparkle(b.mouthAt[0], b.mouthAt[1], { n: calm ? 8 : kind === 'perfect' ? 26 : 14, color: kind === 'perfect' ? '#fff2c0' : '#cfe6ff', speed: 160, life: .8 });
      };
      const flakeArt = FLAKES.map(f => sprite(f, 44, 1.4));
      const offD = ctx.onDraw(g => {
        const tn = now();
        // the rings at the bells' mouths, brighter as a flake comes near
        for (const b of B) {
          const soon = ns.some(n => n.bell === b.i && !n.judged && !n.auto && tOf(n.beat) - tn < .5 && tOf(n.beat) - tn > -.2);
          g.save(); g.strokeStyle = house ? house.color : '#ffd27a'; g.globalAlpha = soon ? .9 : .35; g.lineWidth = soon ? 3.5 : 2;
          g.shadowColor = '#ffe2a0'; g.shadowBlur = soon ? 16 : 6;
          g.beginPath(); g.ellipse(b.mouthAt[0], b.mouthAt[1], b.r, b.r * .42, 0, 0, 6.283); g.stroke(); g.restore();
        }
        // the flakes, falling to their bells
        for (const n of ns) {
          const dt = tOf(n.beat) - tn;
          if (dt > TRAVEL || (n.judged && n.judged !== 'miss') || dt < -.6) continue;
          const b = B[n.bell], u = 1 - dt / TRAVEL;
          const y = lerp(-30, b.mouthAt[1], u), x = b.mouthAt[0] + (calm ? 0 : Math.sin(n.beat * 2.1 + u * 5) * 10 * (1 - u));
          const s = (n.auto ? 22 : 40) * (.7 + .3 * u) * Math.max(.75, Math.min(1.3, V.k * 1.2));
          const a = n.judged === 'miss' ? Math.max(0, 1 + dt / .6) * .5 : n.auto ? .45 : 1;
          const sp = flakeArt[(n.beat * 2 + n.bell) % flakeArt.length | 0];
          g.save(); g.globalAlpha = a; g.translate(x, y); if (!calm) g.rotate(u * 2 + n.bell);
          if (!n.auto) { const gr = g.createRadialGradient(0, 0, 0, 0, 0, s); gr.addColorStop(0, 'rgba(255,236,190,.55)'); gr.addColorStop(1, 'rgba(255,236,190,0)'); g.fillStyle = gr; g.fillRect(-s, -s, 2 * s, 2 * s); }
          g.drawImage(sp.img, -s * sp.grow / 2, -s * sp.grow / 2, s * sp.grow, s * sp.grow);
          g.restore();
        }
        for (let i = shown.length - 1; i >= 0; i--) {
          const s = shown[i]; s.t += 1 / 60;
          if (s.t > 1) { shown.splice(i, 1); continue; }
          fx.text(s.text, s.x, s.y - s.t * 40, { size: s.big ? 22 : 17, color: s.c, alpha: 1 - s.t });
        }
        // the count-in
        const beatNow = (tn - t0) / BEAT;
        if (beatNow < 0 && beatNow > -COUNT_IN) fx.text(String(Math.ceil(-beatNow)), innerWidth / 2, innerHeight * .3, { size: 54, alpha: .85 });
      });
      const offU = ctx.onUpdate(() => {
        if (finished) return;
        const tn = now();
        // schedule the accompaniment and the tower's own notes a little ahead
        const ahead = (tn - t0) / BEAT + .6;
        while (scheduled + 1 <= ahead && scheduled + 1 <= beats) {
          scheduled++;
          const on = live(), at = on ? toAudio(tOf(scheduled)) : 0;
          if (on && scheduled < beats) jingle(at, scheduled % 1 === 0 && scheduled % 2 === 0 ? 1 : .6);
          if (on && scheduled >= 0 && scheduled % 4 === 0 && scheduled < beats) pad(CHORD[CHORDS[scheduled / 4]], at, BEAT * 4, demo ? 1.2 : 1);
          if (on && scheduled < 0) ring(2, { at, vol: .25, dull: true });            // the count-in: a little tap on a bell
          // notes on the half-beat are scheduled with the next whole beat
          for (const n of ns) if (n.auto && n.beat >= scheduled && n.beat < scheduled + 1 && !n.sched) {
            n.sched = true;
            if (on) ring(n.bell, { at: toAudio(tOf(n.beat)), vol: demo ? .95 : .6 });
            setTimeout(() => { if (ctx.alive) swing(B[n.bell], demo ? 1 : .5); }, Math.max(0, (tOf(n.beat) - tn) * 1000));
          }
        }
        // the player's strikes
        const J = JUDGE[mode];
        while (strikes.length) {
          const [i, how, when] = strikes.shift();
          if (demo) continue;
          // judged by when it happened (the page's clock, the same as the tune's), not by when this frame came round
          // to it: a slow frame, however slow, is not the player's fault
          const ts = when / 1000 - (how === 'camera' ? J.late : 0);
          let hit = null, hd = Infinity;
          for (const n of playable) if (!n.judged && n.bell === i) { const dd = Math.abs(tOf(n.beat) - ts); if (dd < hd) { hd = dd; hit = n; } }
          const b = B[i];
          if (hit && hd <= J.good) {
            const kind = hd <= J.perfect ? 'perfect' : 'good';
            judge(hit, kind, b);
            shown.push({ text: kind === 'perfect' ? 'Perfect' : 'Good', x: b.mouthAt[0], y: b.mouthAt[1] - b.r - 10, t: 0, c: kind === 'perfect' ? '#ffe9a8' : '#cfe6ff', big: kind === 'perfect' });
          } else {                                       // a bell rung out of turn: a dull clang, and the run is broken
            ring(i, { vol: .45, dull: true }); swing(b, .35); combo = 0;
          }
        }
        // flakes that passed their bell unrung
        for (const n of playable) if (!n.judged && tn - tOf(n.beat) > JUDGE[mode].good) {
          judge(n, 'miss', B[n.bell]);
          shown.push({ text: 'Miss', x: B[n.bell].mouthAt[0], y: B[n.bell].mouthAt[1] - B[n.bell].r - 10, t: 0, c: '#b9a9a0' });
        }
        comboEl.textContent = demo ? '' : combo >= 4 ? `${combo} in a row` : '';
        if (tn > tOf(beats) + .4) {
          finished = true; offD(); offU(); show.remove();
          done({ score, n: playable.length, perfect, good, miss, best });
        }
      });
      ctx.cleanups.push(() => { finished = true; });
    });
  }
}

export const scenes = { belltower };
