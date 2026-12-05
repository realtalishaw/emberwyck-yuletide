// Title, how to play, the wand shop (quiz + camera fitting), the school
// timetable, and graduation.
import { $, el, esc, save, records, gradeOf, doses, clamp, pick } from './core.js';
import { fx } from './fx.js';
import { world } from './world.js';
import * as tracker from './tracker.js';
import { wand } from './tracker.js';
import { sfx } from './sfx.js';
import { hudTitle, setBackdrop, banner, choice, reach, voiceOver } from './ui.js';
import { storefront, shopfloor, wandBox, boxTip, glint, mishap, blaze } from './shop.js';
import { LINES, line, WOOD_KEY, CORE_KEY } from './alderwick.js';
import { playArt } from './play-art.js';
import { HOUSES, HOUSE_IDS, houseOf, crestSVG, classAward, CLASS_WORTH, ADVANCED_MARK, treeSVG, treeLights } from './school.js';

const SCHOOL = 'Emberwyck Academy';
const MAKER = 'Mr. Alderwick';

const WOODS = {
  B: { name: 'Hawthorn', hex: 0x7a4a2c, note: 'a wood that favours the bold of heart' },
  W: { name: 'Silver Birch', hex: 0xcfc4ad, note: 'a wood that favours the curious mind' },
  K: { name: 'Applewood', hex: 0xa46a38, note: 'a wood that favours the kind and steadfast' },
  C: { name: 'Ebony', hex: 0x2f272c, note: 'a wood that favours the sharp and resourceful' },
};
const CORES = {
  B: { name: 'hearthfire ember', spark: '#ffb070' },
  W: { name: 'midwinter starlight', spark: '#ffe08a' },
  K: { name: 'snow-owl feather', spark: '#d6ecff' },
  C: { name: 'nightjar feather', spark: '#d3b0ff' },
};
// The Lantern's questions at the Sorting. Each answer leans toward one house: B Emberhart, W Quillmoor, K Hearthwell, C Duskthorn.
const QUIZ = [
  { q: 'A locked door stands between you and a strange noise. You…', a: [['Shoulder it open and find out', 'B'], ['Listen first, and think', 'W'], ['Call out, in case someone needs help', 'K'], ['Look for where the key is hidden', 'C']] },
  { q: 'Which would you most like to find at the bottom of your trunk?', a: [['A map with unexplored corners', 'B'], ['A book that answers one question a day', 'W'], ['A letter from an old friend', 'K'], ['A coin that always finds its way back', 'C']] },
  { q: 'A classmate’s cauldron is about to boil over. You…', a: [['Leap in and grab the ladle', 'B'], ['Tell them exactly which step went wrong', 'W'], ['Help quietly, so nobody notices', 'K'], ['Swap cauldrons before the professor looks', 'C']] },
  { q: 'Pick the hour that suits you best.', a: [['Dawn', 'B'], ['Midnight', 'W'], ['Golden afternoon', 'K'], ['Dusk', 'C']] },
  { q: 'What is magic for?', a: [['Adventure', 'B'], ['Understanding', 'W'], ['Mending things', 'K'], ['Getting ahead', 'C']] },
];

export function applyWand() {
  const w = save.data.wand;
  if (!w) return;
  fx.color = w.spark; world.wandColor = w.hex; world.wandSpark = new world.THREE.Color(w.spark).getHex();
}
const hexCss = h => '#' + h.toString(16).padStart(6, '0');
function wandSVG(hex, w = 300) {
  const c = hexCss(hex);
  return `<svg class="wand-art" viewBox="0 0 300 40" width="${w}" aria-hidden="true">
<polygon points="6,16 92,13 294,19 294,21 92,27 6,24" fill="${c}"/><polygon points="6,16 92,13 92,27 6,24" fill="#000" opacity=".28"/>
<rect x="92" y="12" width="5" height="16" rx="2" fill="#d9b25c"/><rect x="40" y="13" width="4" height="14" rx="2" fill="#d9b25c" opacity=".8"/>
<circle cx="8" cy="20" r="7" fill="${c}"/><circle cx="8" cy="20" r="7" fill="#000" opacity=".3"/></svg>`;
}
const wandLabel = w => `${w.wood} and ${w.core}, ${w.length} inches`;

// ---------- getting ready to play ----------
// Three ways to play: with a finger or a wand (both through the webcam), or with the mouse (no camera).
const WAYS = [
  { id: 'finger', title: 'Finger', text: 'Point at your webcam', camera: true },
  { id: 'wand', title: 'Wand', text: 'Wave any stick or pencil', camera: true },
  { id: 'mouse', title: 'Mouse', text: 'Just move the pointer', camera: false },
];
const cameraOn = () => wand.mode === 'camera';
const fingerOn = () => cameraOn() && wand.style === 'finger';

export async function ensureCamera(ctx) {
  if (wand.mode !== 'none') return;
  if (wand.play === 'mouse') { tracker.startMouse(); return; }
  const fing = wand.play === 'finger';
  const status = el('p', { class: 'status' });
  const btn = el('button', { class: 'btn', text: 'Switch on my camera' });
  const skip = el('button', { class: 'btn ghost', text: 'Play with the mouse instead' });
  const panel = el('div', { class: 'panel parchment center-panel' },
    el('h2', { text: 'The Fitting Mirror' }),
    el('div', { class: 'panel-body', html: (fing
      ? `<p>You chose to play by pointing at your webcam. <b>Your pointing finger is your wand</b> — no props needed. Sit where the camera can see your hand when you hold it up in front of you.</p>`
      : `<p>You chose to play by waving a wand in front of your webcam. Have something wand-like to hand — <b>a stick, a pencil, a chopstick, a toy wand</b> — and sit where the camera can see your hand and the wand.</p>`)
      + `<p class="fine">Your browser will ask for permission. The picture is only used here, on this computer, to follow your ${fing ? 'hand' : 'wand'} — nothing is recorded or sent anywhere. You can switch to the mouse, and the camera off, at any time.</p>` }),
    el('div', { class: 'row' }, btn, skip), status);
  ctx.ui.append(panel);
  await new Promise(res => {
    skip.onclick = () => { sfx.unlock(); sfx.click(); tracker.setPlay('mouse'); res(); };
    btn.onclick = async () => {
      sfx.unlock(); btn.disabled = true;
      status.textContent = 'Waking the mirror… the first time takes a few seconds.';
      try { await tracker.setPlay(wand.play, $('#cam')); res(); }
      catch (e) {
        console.warn(e);
        status.textContent = cameraTrouble(e) + ' Or play with the mouse instead.';
        btn.disabled = false; btn.textContent = 'Try again';
      }
    };
  });
  panel.remove();
}

// Change how the game is played, mid-game. Returns false (and says why) if the camera would not start.
export async function switchPlay(way) {
  if (way === wand.play && wand.mode !== 'none') return true;
  if (way === 'mouse') {
    await tracker.setPlay('mouse');
    banner('The pointer is your wand now. The camera is off.', 3200);
    return true;
  }
  const wasOff = !cameraOn();
  if (wasOff) banner('Waking the mirror… allow the camera if your browser asks.', 6000);
  else if (way === 'wand' && !wand.net && !tracker.wandNetMissing()) banner('Fetching the wand finder…', 2500);
  try { await tracker.setPlay(way, $('#cam')); }
  catch (e) { console.warn(e); banner(cameraTrouble(e), 6000); return false; }
  if (wasOff) tracker.setOffset(save.data.calib || null);
  banner(way === 'finger' ? 'Point with one finger — it is your wand now.' : 'Hold your wand, stick or pencil where the camera can see it.', 3200);
  return true;
}
export function cameraTrouble(e) {
  const denied = e && (e.name === 'NotAllowedError' || e.name === 'SecurityError');
  const none = e && (e.name === 'NotFoundError' || e.message === 'nocamera');
  return denied ? 'The camera was blocked. Allow camera access for this page (the camera icon in the address bar), then try again.'
    : none ? 'No webcam was found. Plug one in or switch it on, then try again.'
      : 'The mirror could not start (it needs an internet connection the first time). Check your connection and try again.';
}

// ---------- title ----------
async function title(ctx) {
  setBackdrop('night'); world.night('title'); hudTitle('');
  const d = save.data;
  // Begin: first how you would like to play (three moving pictures to choose from), then the letter (arrival.js).
  const startNew = () => {
    wrap.remove(); world.night('aside');
    const pick = async way => {
      if (wand.mode === 'none') tracker.prefer(way); else await switchPlay(way);
      for (const b of cards.children) b.setAttribute('aria-pressed', String(b.dataset.way === wand.play));
    };
    const cards = el('div', { class: 'choose-cards', role: 'group', 'aria-label': 'How would you like to play?' }, WAYS.map(w => el('button', {
      class: 'pick', 'data-way': w.id, 'aria-pressed': String(w.id === wand.play), 'aria-label': `${w.title}. ${w.text}. ${w.camera ? 'Uses your webcam.' : 'No camera.'}`,
      onclick: () => { sfx.unlock(); sfx.click(); pick(w.id); },
    },
      el('span', { class: 'pick-art', html: playArt(w.id) }),
      el('span', { class: 'pick-cam' + (w.camera ? '' : ' off'), html: `<svg viewBox="0 0 18 12" width="15" height="10" aria-hidden="true"><rect x="1" y="1.500" width="11" height="9" rx="2.200" fill="currentColor"/><path d="M12.500 5 17 2.200v7.600L12.500 7z" fill="currentColor"/></svg>${w.camera ? 'Webcam' : 'No camera'}` }),
      el('span', { class: 'pick-text' }, el('b', { text: w.title }), el('span', { text: w.text })))));
    const screen = el('div', { class: 'choose' },
      el('h2', { class: 'foil', text: 'How would you like to play?' }),
      cards,
      el('p', { class: 'choose-note' }, 'You can switch at any time. The camera picture never leaves your computer.',
        records.shared ? el('details', { class: 'privacy' },
          el('summary', { text: 'How your information is used' }),
          el('ul', {},
            el('li', { text: 'Your game is saved in this browser.' }),
            el('li', { text: 'If you ask for a student pass, the school keeps a copy too.' }),
            el('li', { text: 'Your house and points join the shared House Cup.' }),
            el('li', { text: 'Your name is shared only if you post your score.' }),
            el('li', { text: 'The camera picture never leaves your computer.' }))) : null),
      el('div', { class: 'row' },
        el('button', { class: 'btn', text: 'Continue', onclick: () => { sfx.unlock(); sfx.click(); ctx.go('letter'); } }),
        el('button', { class: 'btn ghost', text: 'Back', onclick: () => { sfx.click(); ctx.go('title'); } })));
    ctx.ui.append(screen);
  };
  // a student pass brings a game here from another computer
  const showPass = () => {
    const input = el('input', { class: 'code-input long', type: 'text', maxlength: '9', autocomplete: 'off', autocapitalize: 'characters', spellcheck: 'false', 'aria-label': 'Student pass', placeholder: '····-····' });
    const fetchBtn = el('button', { class: 'btn', text: 'Fetch my game', disabled: true });
    const said = el('p', { class: 'fine pass-said', role: 'status' });
    const letters = () => input.value.toUpperCase().replace(/[^A-Z]/g, '').slice(0, 8);
    input.oninput = () => { const v = letters(); input.value = v.length > 4 ? `${v.slice(0, 4)}-${v.slice(4)}` : v; fetchBtn.disabled = v.length !== 8; said.textContent = ''; };
    input.onkeydown = e => { e.stopPropagation(); if (e.key === 'Enter' && !fetchBtn.disabled) fetchBtn.click(); };
    fetchBtn.onclick = async () => {
      sfx.click(); fetchBtn.disabled = true; said.textContent = 'Asking the records office…';
      const r = await records.pass.use(letters());
      if (!ctx.alive) return;
      if (r === 'ok') { sfx.chime(); banner(`Welcome back, ${save.data.name || 'student'}.`, 3200); ctx.go('title'); return; }
      fetchBtn.disabled = false;
      said.textContent = r === 'none' ? 'The records office has no pass like that. Check the letters and try again.' : r === 'wait' ? 'Too many tries for now. Wait a while, then try again.' : 'The records office could not be reached. Try again in a moment.';
    };
    ctx.ui.append(el('div', { class: 'panel parchment center-panel versus-wait' },
      el('h2', { text: 'Your student pass' }),
      el('div', { class: 'panel-body' },
        el('p', { text: 'Type the eight letters of your pass, and your game will be fetched from the school’s records.' }),
        input,
        d.done.letter ? el('p', { class: 'fine', text: `This takes the place of ${d.name}’s game in this browser${d.pass ? ' (which has a pass of its own, so it is not lost).' : ', which has no pass of its own and will be gone.'}` }) : null,
        said),
      el('div', { class: 'row' }, fetchBtn, el('button', { class: 'btn ghost', text: 'Back', onclick: () => { sfx.click(); ctx.go('title'); } }))));
    input.focus();
  };
  const cont = async () => {
    sfx.unlock(); sfx.click(); wrap.remove(); world.night('aside');
    await ensureCamera(ctx);
    if (d.calib && cameraOn()) tracker.setOffset(d.calib);
    applyWand();
    // only a real wand needs measuring again; a finger or the pointer is where it is
    ctx.go(cameraOn() && wand.style === 'wand' && !d.calib ? 'wandshop' : 'hub', { recal: true });
  };
  // The welcome: the school's name, the Yuletide Ball, and a way in. Everything else waits until you begin.
  const wrap = el('div', { class: 'title-wrap' },
    el('div', { class: 'title-top' },
      el('h1', { class: 'foil title', text: SCHOOL }),
      el('p', { class: 'subtitle', text: 'The Yuletide Ball' })),
    el('div', { class: 'title-bottom' },
      el('div', { class: 'row' },
        d.done.letter
          ? el('button', { class: 'btn', text: `Continue as ${d.name}`, onclick: () => (d.done.wand ? cont() : (sfx.unlock(), ctx.go('wandshop'))) })
          : el('button', { class: 'btn', text: 'Begin', onclick: () => { sfx.unlock(); sfx.click(); startNew(); } }),
        el('button', { class: 'btn ghost', text: 'I have a student pass', onclick: () => { sfx.unlock(); sfx.click(); wrap.remove(); world.night('aside'); showPass(); } })),
      d.done.letter ? el('button', { class: 'title-link', text: 'Start a new student', onclick: () => { sfx.unlock(); sfx.click(); startNew(); } }) : null));
  ctx.ui.append(wrap);
}

// (The acceptance letter and the school list are in arrival.js.)

// ---------- wand shop ----------
function runQuiz(ctx, who = 'The Lantern asks') {
  return new Promise(res => {
    const score = { B: 0, W: 0, K: 0, C: 0 };
    let i = 0;
    const panel = el('div', { class: 'panel parchment center-panel quiz' });
    ctx.ui.append(panel);
    const show = () => {
      const item = QUIZ[i];
      panel.replaceChildren(
        el('p', { class: 'quiz-count', text: `${who} · ${i + 1} of ${QUIZ.length}` }),
        el('h2', { text: item.q }),
        el('div', { class: 'quiz-answers' }, item.a.map(([text, k]) => el('button', {
          class: 'btn answer', 'data-wand': true, text, onclick: () => {
            sfx.click(); score[k] += 1 + i * .01;          // later answers break ties
            i++;
            if (i >= QUIZ.length) { panel.remove(); res(score); } else show();
          },
        }))));
    };
    show();
  });
}
// No questions at Alderwick's: the wand does the choosing.
function chooseWand(name) {
  const wood = pick(Object.values(WOODS)), core = pick(Object.values(CORES));
  const whole = 9 + Math.floor(Math.random() * 5), frac = pick(['', '¼', '½', '¾']);
  return { wood: wood.name, hex: wood.hex, note: wood.note, core: core.name, spark: core.spark, length: `${whole}${frac}` };
}

// The fitting: touch the wand tip to three stars in the mirror. Each touch tells
// us where the tip is relative to the hand, which is all the tracking needs.
async function fitting(ctx, tries, hooks = null) {
  const cv = el('canvas', { class: 'mirror', width: 640, height: 480 });
  const head = el('h3'), said = el('p', { class: 'said' }), body = el('p'), tip = el('p', { class: 'fine' });
  const wandArt = el('div', { class: 'wand-art-wrap' });
  const side = el('div', { class: 'panel parchment mirror-side' }, head, said, wandArt, body, tip);
  const wrap = el('div', { class: 'mirror-wrap' + (hooks ? ' in-shop' : '') }, el('div', { class: 'mirror-frame' }, cv), side);
  const card = { said, body, tip };
  ctx.ui.append(wrap);
  const g = cv.getContext('2d'), video = $('#cam');
  const targets = [[.5, .3], [.32, .42], [.68, .42]];
  const HOLD = 1.1;
  let cur = 0, hold = 0, paused = true, step = null, age = 0, glowT = 0, glowColor = '#fff';
  const samples = [];
  let acc = { a: 0, b: 0, c: [0, 0, 0], n: 0 }, sawWand = 0;       // the wand's end as the camera saw it while it sat on the star
  fx.showCursor = false;
  ctx.cleanups.push(() => { fx.showCursor = true; });

  let told = null, toldFor = null;                                  // the instructions, rewritten if the player switches how they play mid-fitting
  const off = ctx.onUpdate(dt => {
    age += dt;
    if (told && toldFor !== wand.play) { told(); hold = 0; acc = { a: 0, b: 0, c: [0, 0, 0], n: 0 }; }
    // in the shop without a camera there is no mirror: the stars hang in the air over the counter
    const bare = !!hooks && wand.mode !== 'camera';
    if (wrap.classList.contains('bare') !== bare) wrap.classList.toggle('bare', bare);
    g.save();
    if (wand.mode === 'camera' && video.readyState >= 2) { g.translate(640, 0); g.scale(-1, 1); g.drawImage(video, 0, 0, 640, 480); }
    else if (bare) g.clearRect(0, 0, 640, 480);
    else { const gr = g.createLinearGradient(0, 0, 640, 480); gr.addColorStop(0, '#2a2433'); gr.addColorStop(1, '#0e0b14'); g.fillStyle = gr; g.fillRect(0, 0, 640, 480); }
    g.restore();
    if (!bare) { g.fillStyle = 'rgba(24,8,12,.22)'; g.fillRect(0, 0, 640, 480); }
    if (glowT > 0) { glowT -= dt; if (!bare) { g.fillStyle = glowColor; g.globalAlpha = clamp(glowT, 0, 1) * .45; g.fillRect(0, 0, 640, 480); g.globalAlpha = 1; } }

    const h = wand.hand;
    let mx = 0, my = 0;
    if (wand.mode === 'camera') {
      if (h) tracker.drawWand(g, h, 640, 480, 1.5);
      const fing = wand.style === 'finger';
      const note = !h ? (fing ? 'Hold your hand up where the mirror can see it' : 'Show the mirror your hand and your wand') : h.seen ? (fing ? '✦ The mirror sees your wand hand' : '✦ The mirror sees your wand') : 'Looking for your wand…';
      g.font = '600 15px Cinzel, serif'; g.textAlign = 'center';
      g.fillStyle = 'rgba(20,6,10,.6)'; g.fillRect(170, 446, 300, 26);
      g.fillStyle = h && h.seen ? '#ffe08a' : '#e9d9c0'; g.fillText(note, 320, 464);
    } else if (wand.mode === 'mouse') {
      const r = cv.getBoundingClientRect();
      mx = (wand.x * innerWidth - r.left) / r.width * 640; my = (wand.y * innerHeight - r.top) / r.height * 480;
      g.fillStyle = '#fff3c4'; g.beginPath(); g.arc(mx, my, 6, 0, 7); g.fill();
    }
    if (paused || cur >= targets.length) return;
    const [tx, ty] = targets[cur], X = tx * 640, Y = ty * 480;
    let ok = false;
    let rate = 0, near = null;
    if (wand.mode === 'camera') {
      // Best: the camera can see the end of the wand resting on the star.
      if (h) for (const k of h.sticks) {
        if (k.cut) continue;
        const d = Math.hypot(k.tip[0] - tx * h.A, k.tip[1] - ty);
        if (d < (h.net ? .08 : Math.max(.07, .55 * h.s)) && (!near || d < near.d)) near = { k, d };
      }
      if (near && wand.handSpeed < .3) {
        rate = 1;
        const q = tracker.sampleOffset(near.k.tip[0] / h.A, near.k.tip[1]);
        acc.a += q.a; acc.b += q.b; acc.n++; acc.net = !!q.net; if (near.k.color) { acc.cn = (acc.cn || 0) + 1; for (let c = 0; c < 3; c++) acc.c[c] += near.k.color[c]; }
      }
      // Otherwise, if the wand can't be made out, take the player's word that its end is on the star (slower).
      else if (h && !(h.net && h.seen) && wand.handSpeed < .16 && Math.hypot(h.o[0] - tx * h.A, h.o[1] - ty) < (h.net ? .7 : h.s * 6)) rate = .4;
    } else if (Math.hypot(mx - X, my - Y) < 34) rate = 1;
    ok = rate > 0;
    hold = ok ? hold + dt * rate : Math.max(0, hold - dt * 2);
    if (hold === 0) acc = { a: 0, b: 0, c: [0, 0, 0], n: 0 };
    // the star to touch
    g.save(); g.translate(X, Y);
    g.strokeStyle = '#ffe2a0'; g.lineWidth = 2; g.globalAlpha = .7;
    g.beginPath(); g.arc(0, 0, 26 + Math.sin(age * 5) * 3, 0, 7); g.stroke();
    g.globalAlpha = 1; g.lineWidth = 6;
    g.beginPath(); g.arc(0, 0, 34, -Math.PI / 2, -Math.PI / 2 + 6.283 * clamp(hold / HOLD, 0, 1)); g.stroke();
    g.fillStyle = '#fff3c4'; g.rotate(age);
    g.beginPath(); for (let i = 0; i < 8; i++) { const rr = i % 2 ? 4 : 14, a = i * Math.PI / 4; g.lineTo(Math.cos(a) * rr, Math.sin(a) * rr); } g.fill();
    g.restore();
    if (hold >= HOLD) {
      let s = tracker.sampleOffset(tx, ty);
      if (acc.n >= 4) { s = { a: acc.a / acc.n, b: acc.b / acc.n, color: acc.cn ? acc.c.map(v => Math.round(v / acc.cn)) : null, net: acc.net }; sawWand++; }
      hold = 0; acc = { a: 0, b: 0, c: [0, 0, 0], n: 0 };
      if (s) { samples.push(s); if (samples.length === 1) tracker.setOffset(s); paused = true; cur++; step && step(); }
    }
  });

  const react = [
    { text: 'A whole shelf of wand boxes bursts across the shop.', color: '#ff5a4a', sound: 'boom' },
    { text: 'The lamps stutter, and every order slip in the shop takes flight.', color: '#7fb0ff', sound: 'fizz' },
    { text: 'Warm light pours from the tip, and every lamp in the shop blazes up.', color: '#ffe08a', sound: 'success' },
  ];
  for (let i = 0; i < 3; i++) {
    const w = tries[i];
    head.textContent = `Wand ${i + 1} of 3`;
    said.textContent = '';
    const boxed = hooks ? await hooks.onTry(i, w, card) : false;      // its box opens on the counter
    if (!ctx.alive) return null;
    wandArt.innerHTML = boxed ? '' : wandSVG(w.hex, 240);
    told = () => {
      body.innerHTML = `<b>${esc(w.wood)}</b> and ${esc(w.core)}.<br>Touch ${fingerOn() ? 'your <b>fingertip</b>' : cameraOn() ? 'the <b>tip of your wand</b>' : 'the <b>pointer</b>'} to the glowing star in the mirror, and hold it perfectly still until the ring closes.`;
      tip.textContent = fingerOn() ? 'Point with one finger, as if it were the wand, and keep your whole hand in the picture. The gold line is the finger the mirror is following.'
        : cameraOn() ? 'Hold your wand by one end so plenty of it shows, and keep your hand and the whole wand in the picture. The gold line is what the mirror takes to be your wand.'
          : 'Rest the pointer on the star. No camera is needed.';
      toldFor = wand.play;
    };
    told();
    paused = false;
    await new Promise(r => { step = r; });
    told = null;
    if (!hooks || i === 2) sfx[react[i].sound]();             // in the shop, a wrong wand's sounds come with its mishap
    glowT = 1; glowColor = react[i].color;
    body.textContent = react[i].text; tip.textContent = '';
    if (hooks) { await hooks.onReact(i, w, card); continue; }
    if (i === 2) { const r = cv.getBoundingClientRect(); fx.sparkle(r.left + r.width / 2, r.top + r.height * .4, { n: 80, speed: 380, life: 1.6, color: w.spark }); }
    await ctx.wait(i === 2 ? 2.6 : 2.2);
  }
  off(); wrap.remove(); fx.showCursor = true;
  // average the three touches; report how much they disagreed
  const a = samples.reduce((s, o) => s + o.a, 0) / samples.length, b = samples.reduce((s, o) => s + o.b, 0) / samples.length;
  const spread = Math.max(...samples.map(o => Math.hypot(o.a - a, o.b - b)));
  const cols = samples.filter(o => o.color);
  const color = cols.length ? [0, 1, 2].map(c => Math.round(cols.reduce((t, o) => t + o.color[c], 0) / cols.length)) : null;
  return { offset: { a, b, color, net: samples.some(o => o.net) }, spread, seen: sawWand };
}

async function wandshop(ctx, params = {}) {
  setBackdrop('shop'); world.clear(); hudTitle('Lantern Row · Alderwick’s Wands');
  const d = save.data;
  const stage = el('div', { class: 'arrival shop' });
  ctx.ui.append(stage);
  let hush = () => {};                                      // Mr. Alderwick's remarks during the fitting
  ctx.cleanups.push(() => hush());
  const say = (k, show) => { hush(); hush = voiceOver(line(k).voice); if (show) show.textContent = LINES[k]; };

  // Outside on Lantern Row, then in through the door (not when you come back to have it fitted again).
  const flash = params.recal ? null : await storefront(ctx, stage);
  if (!ctx.alive) return;
  const shop = await shopfloor(ctx, stage);                 // the inside of the shop (null if it has not been rendered)
  if (!ctx.alive) return;
  if (flash) { flash.classList.remove('on'); setTimeout(() => flash.remove(), 700); }

  if (!params.recal) {
    d.wand = chooseWand(d.name || 'x'); save.store();
    await ctx.say(MAKER, [line('hello'), line('noQuestions'), line('three')]);
    if (wand.play === 'finger') await ctx.say(MAKER, [line('finger')]);
  } else if (!d.wand) d.wand = chooseWand(d.name || 'x');
  await ensureCamera(ctx);

  // the two wrong wands: any two of the other woods and cores, so they differ from one fitting to the next
  const shuffled = list => list.map(v => [Math.random(), v]).sort((a, b) => a[0] - b[0]).map(p => p[1]);
  const decoys = shuffled(Object.values(WOODS).filter(w => w.name !== d.wand.wood));
  const cores = shuffled(Object.values(CORES).filter(c => c.name !== d.wand.core));
  const tries = [
    { wood: decoys[0].name, hex: decoys[0].hex, core: cores[0].name, spark: cores[0].spark },
    { wood: decoys[1].name, hex: decoys[1].hex, core: cores[1].name, spark: cores[1].spark },
    d.wand,
  ];
  // In the shop, each wand comes out of its own box on the counter and into your hand (drawn in 3D over
  // the shop, as in class). You test it with a flick: the wrong ones sputter and make a mess of the place;
  // the right one rises straight up in your hand, blazing, and lights the whole shop.
  let box = null, sparkle = () => {}, unblaze = () => {};
  if (shop) {
    world.set('hand'); world.showWand(false, 0);
    ctx.cleanups.push(() => { if (world.name === 'hand') world.clear(); });
  }
  const hex = c => new world.THREE.Color(c).getHex();
  const hooks = shop && {
    async onTry(i, w, card) {
      unblaze(); unblaze = () => {};
      world.raiseWand(false); world.showWand(false);                 // the last one goes back in its box
      say('try' + (i + 1), card.said);
      sparkle(); box = await wandBox(ctx, stage, w.wood, box, shop); sparkle = glint(ctx, box, w.spark);
      // it floats up out of its box… and into your hand
      if (box) await ctx.wait(2.1);
      if (!ctx.alive) return false;
      const from = box ? box.getBoundingClientRect() : null;
      sparkle(); sparkle = () => {};
      world.holdWand(w.hex, hex(w.spark)); world.showWand(true, 0);
      if (from) {
        const n = boxTip(box) || [from.left + from.width / 2, from.top + from.height * .4], to = [innerWidth * .78, innerHeight * .82];
        for (let k = 0; k <= 8; k++) setTimeout(() => fx.sparkle(n[0] + (to[0] - n[0]) * k / 8, n[1] + (to[1] - n[1]) * k / 8, { n: 6, speed: 50, life: .8, size: 2, color: w.spark }), k * 30);
        box.classList.add('gone');
      }
      sfx.chime();
      await ctx.wait(.4);
      return !!box;
    },
    async onReact(i, w, card) {
      // the test: a flick of the wrist
      world.flickWand(i < 2 ? 1 : 1.2, i < 2);
      if (i < 2) setTimeout(() => sfx.misfire(i ? .7 : 1), 160); else sfx.cast();
      await ctx.wait(i < 2 ? .5 : .22);                              // a wrong one sputters for a beat… then the shop goes
      const tip = world.wandTip();
      if (tip) fx.sparkle(tip.x, tip.y, i < 2 ? { n: 14, speed: 160, life: .6, size: 2, grav: 200, color: i ? '#7fb0ff' : '#ff6a4a' } : { n: 40, speed: 300, life: 1.2, color: w.spark });
      say(['no1', 'no2', 'yes'][i], card.said);
      if (i < 2) { await Promise.all([mishap(ctx, stage, shop, i ? 'papers' : 'boxes'), ctx.wait(2.4)]); return; }
      // the one: up it goes, and the light pours out of it
      world.raiseWand(true);
      await ctx.wait(.45);
      const top = world.wandTip() || { x: innerWidth / 2, y: innerHeight * .4 };
      const undo = blaze(ctx, stage, shop, [top.x, top.y], w.spark, () => world.wandTip());
      unblaze = () => { undo(); world.raiseWand(false); };
      sfx.fanfare();
      await ctx.wait(3.4);
    },
  };
  ctx.cleanups.push(() => { sparkle(); unblaze(); });

  for (let attempt = 0; ; attempt++) {
    tracker.setOffset(null);
    const fit = await fitting(ctx, tries, hooks);
    if (!ctx.alive || !fit) return;
    if (fit.spread > 1.1 && attempt < 1 && wand.mode === 'camera') {
      await ctx.say(MAKER, [line('wobble')]);
      continue;
    }
    tracker.setOffset(fit.offset); applyWand();
    if (cameraOn()) { d.calib = fit.offset; save.store(); }           // a fitting done with the mouse measures nothing about the camera
    if (wand.mode === 'camera' && wand.style === 'wand' && !fit.seen) await ctx.say(MAKER, [line('unseen1'), line('unseen2')]);
    // the wand that chose you, read out: its wood, its core, and the verdict
    const named = WOOD_KEY[d.wand.wood] && CORE_KEY[d.wand.core]
      ? line([WOOD_KEY[d.wand.wood], CORE_KEY[d.wand.core], 'chosen'])
      : `${d.wand.wood} and ${d.wand.core} — ${d.wand.note}. The wand has chosen you.`;
    await ctx.say(MAKER, [named, line('wave')]);
    unblaze(); unblaze = () => {};
    const again = el('button', { class: 'btn ghost small corner-btn', 'data-wand': true, text: 'It feels off — fit it again' });
    ctx.ui.append(again);
    let redo = false;
    const lights = (async () => { for (const [x, y] of [[.22, .3], [.78, .3], [.72, .72], [.28, .72]]) { await reach(ctx, x, y, { hold: .25, color: d.wand.spark }); if (redo) return; } })();
    await Promise.race([lights, new Promise(r => { again.onclick = () => { redo = true; r(); }; })]);
    again.remove();
    if (!redo) break;
    ctx.drawers.clear();          // drop any light still waiting to be caught
    for (const u of [...ctx.updaters]) ctx.updaters.delete(u);
  }
  d.done.wand = true; save.store();
  sfx.success();
  if (!params.recal) await ctx.say(MAKER, [line(cameraOn() ? 'byeCamera' : 'byeMouse')]);
  ctx.go(d.house ? 'hub' : 'sorting');
}

// ---------- the Sorting ----------
// At school, not in the shop: the Lantern of Four Flames asks five questions and names a house.
async function sorting(ctx) {
  setBackdrop('night'); world.night(); hudTitle(`${SCHOOL} · The Sorting`);
  const d = save.data, HM = 'Headmaster Marrowmere';
  const flame = el('i');
  const lantern = el('div', { class: 'lantern' }, el('span', { class: 'lantern-top' }), el('div', { class: 'lantern-glass' }, flame), el('span', { class: 'lantern-foot' }));
  ctx.ui.append(lantern);
  await ctx.say(HM, [
    `${d.name || 'New student'} — welcome to ${SCHOOL}. Before you take a seat in the Great Hall, the school must know where you belong.`,
    'This is the Lantern of Four Flames. It has sorted every student who ever walked through these doors: Emberhart, Quillmoor, Hearthwell, Duskthorn.',
    'It will ask you five questions. Answer as yourself, not as who you think you ought to be. It can tell.',
  ]);
  const score = await runQuiz(ctx, 'The Lantern asks');
  const key = Object.keys(score).sort((x, y) => score[y] - score[x])[0];
  const id = HOUSE_IDS.find(h => HOUSES[h].key === key), h = HOUSES[id];
  // the flame runs through all four colours, then settles
  lantern.classList.add('deciding'); sfx.dark();
  for (let i = 0; i < 9; i++) { flame.style.setProperty('--f', HOUSES[HOUSE_IDS[i % 4]].color); sfx.tick(); await ctx.wait(.16 + i * .035); }
  if (!ctx.alive) return;
  flame.style.setProperty('--f', h.color); lantern.classList.remove('deciding'); lantern.classList.add('decided');
  sfx.fanfare(); fx.sparkle(fx.W / 2, fx.H * .2, { n: 120, speed: 420, life: 1.8, color: h.color });
  d.house = id; save.store();
  // marks earned before the Sorting still count for the house
  let earlier = 0;
  for (const [cls, w] of Object.entries(CLASS_WORTH)) {
    const pct = cls === 'exam' ? (d.exam && d.exam.pct) : d.grades[cls];
    if (pct) earlier += classAward(cls, pct, { max: w.max, quiet: true });
  }
  await choice(ctx, {
    title: `${h.name}!`, cls: 'small sorted',
    html: `<div class="sorted-crest">${crestSVG(id, 96)}</div><p>The flame burns ${h.name} ${id === 'emberhart' ? 'red' : id === 'quillmoor' ? 'blue' : id === 'hearthwell' ? 'gold' : 'violet'}. The house of <b>${h.trait}</b>, under the sign of ${h.beast}.</p><p class="fine">“${h.motto}”</p>`
      + `<p>From now on, everything you do in class earns points for ${h.name} — or loses them.${earlier ? ` Your marks so far have already earned <b>${earlier} points</b>.` : ''}</p>`,
    options: ['Take my seat'],
  });
  ctx.go('hub');
}

// ---------- the school timetable ----------
async function hub(ctx) {
  const d = save.data;
  if (!d.house) { ctx.go('sorting'); return; }            // students from before the Sorting existed are sorted now
  setBackdrop('night'); world.night(); hudTitle(`${SCHOOL} · Great Hall`);
  $('#btn-recal').hidden = false; $('#btn-pass').hidden = false;
  ctx.cleanups.push(() => { $('#btn-recal').hidden = true; $('#btn-pass').hidden = true; });
  const h = houseOf(d), g = id => d.grades[id] || 0, top = id => g(id) >= ADVANCED_MARK;
  const need = (base, name) => (d.done[base] ? `Needs ${gradeOf(ADVANCED_MARK)} in ${name} — retake it` : `Needs ${gradeOf(ADVANCED_MARK)} in ${name}`);
  const rows = [
    ['First-year classes', [
      { id: 'charms', title: 'Charms', prof: 'Professor Quillby', desc: 'Five charms, by wand-shape and word.', open: true, core: true },
      { id: 'potions', title: 'Potions', prof: 'Professor Nettlewort', desc: 'Brew three potions for your satchel.', open: d.done.charms, core: true, lock: 'After Charms' },
      { id: 'dada', title: 'Defence', prof: 'Professor Ironwood', desc: 'Shield, stun, disarm — win three duels.', open: d.done.potions, core: true, lock: 'After Potions' },
      { id: 'flying', title: 'Flying', prof: 'Coach Gale', desc: 'Up on a broom, and through the rings.', open: true },
    ]],
    ['Advanced classes', [
      { id: 'advCharms', title: 'Advanced Charms', prof: 'Professor Quillby', desc: 'Longer chains, no chalk, less sand.', open: top('charms'), lock: need('charms', 'Charms') },
      { id: 'advPotions', title: 'Advanced Potions', prof: 'Professor Nettlewort', desc: 'Master recipes. An extra dose each.', open: top('potions'), lock: need('potions', 'Potions') },
      { id: 'advDada', title: 'Advanced Defence', prof: 'Professor Ironwood', desc: 'No hints, and your spells come back.', open: top('dada'), lock: need('dada', 'Defence') },
      { id: 'exam', title: 'The C.R.O.W.', prof: 'Examiner Vane', desc: 'One duel. All you have learned.', open: d.done.dada, core: true, lock: 'After Defence' },
    ]],
    ['Clubs and the cup', [
      { id: 'versus', title: 'Live Duel', prof: 'Duelling hall', desc: 'Duel another player, live.', open: true, live: true, stat: d.club.live ? `${d.club.liveWins} won of ${d.club.live}` : 'Open to all' },
      { id: 'duelclub', title: 'Duelling Club', prof: 'Extracurricular', desc: 'Practise against a partner you choose.', open: d.done.dada, lock: 'After Defence', stat: d.club.duels ? `${d.club.wins} won of ${d.club.duels}` : null },
      { id: 'galehoop', title: 'Galehoop', prof: 'Extracurricular', desc: 'The broom sport. Play for your house.', open: d.done.flying, lock: 'After Flying', stat: d.club.matches ? `${d.club.matchWins} won of ${d.club.matches}` : null },
      { id: 'cup', title: 'The House Cup', prof: 'Trophy room', desc: 'The four house trees, lit live.', open: true, stat: `${d.points} points earned` },
      d.done.exam ? { id: 'graduation', title: 'Graduation', prof: 'Great Hall', desc: 'Your certificate, and the leaderboard.', open: true, stat: 'Open' } : null,
    ]],
  ];
  const next = rows.flatMap(r => r[1]).find(c => c && c.core && !d.done[c.id]);
  const card = c => {
    const passed = d.done[c.id] || g(c.id) > 0;
    const status = c.stat || (passed ? `Passed · ${gradeOf(g(c.id) || (c.id === 'exam' && d.exam ? d.exam.pct : 60))}` : c.open ? (c === next ? 'Next lesson' : 'Open') : c.lock || 'Locked');
    return el('button', {
      class: 'card' + (passed ? ' passed' : '') + (c.open ? '' : ' locked') + (c === next && c.open ? ' next' : ''),
      'data-wand': c.open, disabled: !c.open, 'data-id': c.id,
      onclick: () => { sfx.click(); ctx.go(c.id); },
    }, el('h3', { html: esc(c.title) + (c.live ? ' <i class="live-dot"></i>' : '') }), el('p', { class: 'card-prof', text: c.prof }), el('p', { class: 'card-desc', text: c.desc }), el('span', { class: 'card-status', text: status }));
  };
  // the four house trees, lit by everyone's points as they are won (the House Cup, live)
  const strip = el('button', { class: 'cup-strip', 'data-wand': true, 'aria-label': 'The House Cup: open the trophy room', onclick: () => { sfx.click(); ctx.go('cup'); } },
    el('span', { class: 'cup-strip-wait', text: 'Lighting the house trees…' }));
  ctx.cleanups.push(records.live(({ board, here }) => {
    if (!ctx.alive) return;
    const T = treeLights(board);
    strip.replaceChildren(
      el('div', { class: 'cup-strip-trees' }, HOUSE_IDS.map(id => el('div', { class: 'cup-strip-tree' + (id === d.house ? ' mine' : ''), style: `--h:${HOUSES[id].color}`, html: `${treeSVG(id, T[id].lit, { size: 46, star: T[id].star })}<b>${T[id].points}</b><span>${HOUSES[id].name}</span>` }))),
      el('p', { class: 'cup-strip-note', html: `<i class="live-dot"></i>The House Cup, live${here > 1 ? ` · ${here} students in the castle` : ''}` }));
  }));
  const satchel = ['healing', 'focus', 'thunder'].filter(id => d.brews[id]).map(id => ({ healing: 'Peppermint Cocoa', focus: 'Gingerbread Tonic', thunder: 'Thunderbrew' }[id] + ' ×' + doses(id)));
  ctx.ui.append(el('div', { class: 'hub' },
    el('header', { class: 'hub-head' },
      el('div', { class: 'hub-house', style: `--h:${h.color}`, html: `${crestSVG(d.house, 58)}<div><b>${h.name}</b><span>${d.points} house point${d.points === 1 ? '' : 's'} earned</span></div>` }),
      el('div', { class: 'hub-who' },
        el('h1', { class: 'foil', text: `${d.name || 'Student'}’s Timetable` }),
        d.wand ? el('p', { class: 'hub-wand', html: `${wandSVG(d.wand.hex, 120)}<span>${esc(wandLabel(d.wand))}</span>` }) : null,
        el('p', { class: 'hub-meta', text: [d.spells.length ? `${d.spells.length} spells learned` : 'No spells yet', satchel.length ? `Satchel: ${satchel.join(', ')}` : null].filter(Boolean).join('  ·  ') })),
      strip),
    rows.map(([label, cs]) => el('section', { class: 'hub-row' }, el('h2', { text: label }), el('div', { class: 'cards' + (cs.filter(Boolean).length > 4 ? ' five' : '') }, cs.filter(Boolean).map(card)))),
    el('p', { class: 'hub-tip', text: wand.mode === 'camera' ? 'Hold your wand over a card to walk in.' : 'Click a card to walk in.' })));
}

// ---------- graduation ----------
async function graduation(ctx) {
  setBackdrop('night'); world.night(); hudTitle(`${SCHOOL} · Graduation`);
  const d = save.data, ex = d.exam || { score: 0, grade: 'Passable' };
  sfx.fanfare();
  const rows = [['Charms', d.grades.charms], ['Potions', d.grades.potions], ['Duelling and Defence', d.grades.dada]]
    .map(([n, g]) => `<tr><td>${n}</td><td>${gradeOf(g || 60)}</td></tr>`).join('');
  ctx.ui.append(el('article', { class: 'panel parchment diploma' },
    el('div', { class: 'letter-crest', text: 'E' }),
    el('p', { class: 'sub', text: `${SCHOOL} of Magical Arts` }),
    el('h1', { text: 'Certificate of Graduation' }),
    el('p', { class: 'dip-line', text: 'This is to certify that' }),
    el('h2', { class: 'dip-name', text: d.name || 'Student' }),
    el('p', { class: 'dip-line', html: `bearer of a wand of ${esc(d.wand ? wandLabel(d.wand) : 'unknown make')},<br>has completed the first-year course and earned the rank of` }),
    el('h3', { class: 'dip-rank', text: `C.R.O.W. — ${ex.grade}` }),
    el('table', { class: 'dip-table', html: rows + `<tr><td>Examination score</td><td>${ex.score}</td></tr>` }),
    el('p', { class: 'sig', text: 'Ambrose Marrowmere' }), el('p', { class: 'fine', text: 'Headmaster' }),
    el('p', { class: 'dip-line noprint', html: d.house ? `${crestSVG(d.house, 26)} <b>${HOUSES[d.house].name}</b> · ${d.points} house points earned` : '' }),
    el('div', { class: 'row noprint' },
      el('button', { class: 'btn', 'data-wand': true, text: d.posted ? 'See the leaderboard' : 'Post my score on the leaderboard', onclick: async () => { sfx.click(); d.posted = true; save.store(); await records.flush(); ctx.go('cup', { from: 'graduation' }); } }),
      el('button', { class: 'btn ghost', 'data-wand': true, text: 'Great Hall', onclick: () => ctx.go('hub') }),
      el('button', { class: 'btn ghost', text: 'Print', onclick: () => window.print() })),
    records.shared && !d.posted ? el('p', { class: 'fine noprint', text: 'Posting puts your name, house and score on a board that everyone who plays can see.' }) : null));
  let t = 0;
  ctx.onUpdate(dt => {
    t += dt;
    if (t > .12) { t = 0; fx.sparkle(Math.random() * fx.W, Math.random() * fx.H * .5, { n: 6, speed: 160, life: 1.6, grav: 90, color: ['#ffe08a', '#ff8ad6', '#9fd0ff', '#fff'][Math.floor(Math.random() * 4)] }); }
  });
  banner('Congratulations, graduate!', 3500);
}

// ---------- the House Cup and the honours board ----------
// Read from the school's records (the database): every student's house points, and posted C.R.O.W. scores.
async function cup(ctx, params = {}) {
  setBackdrop('night'); world.night(); hudTitle(`${SCHOOL} · Trophy Room`);
  const d = save.data;
  await records.flush();
  const b = await records.board();
  if (!ctx.alive) return;
  const back = el('button', { class: 'btn', 'data-wand': true, text: params.from === 'graduation' ? 'Back to my certificate' : 'Back to the Great Hall', onclick: () => ctx.go(params.from === 'graduation' ? 'graduation' : 'hub') });
  if (!b) {
    ctx.ui.append(el('div', { class: 'panel parchment center-panel' },
      el('h2', { text: 'The trophy room is locked' }),
      el('div', { class: 'panel-body', html: `<p>The school’s records could not be reached, so the House Cup and the leaderboard cannot be shown. Try again in a little while.</p>${d.house ? `<p>Your own tally is safe: <b>${d.points} points</b> for ${HOUSES[d.house].name}.</p>` : ''}` }),
      el('div', { class: 'row' }, back)));
    return;
  }
  let shown = null;
  const draw = (b, here = 0) => {
    const key = JSON.stringify(b) + here;
    if (key === shown) return;
    const v = view(b, here);
    if (shown) v.classList.add('steady');          // a live update: no entrance, just the new numbers
    shown = key;
    ctx.ui.replaceChildren(v);
  };
  draw(b);
  ctx.cleanups.push(records.live(ev => { if (ctx.alive) draw(ev.board, ev.here); }));

  function view(b, here) {
    const T = treeLights(b);
    const houses = [...b.houses].sort((x, y) => y.points - x.points), max = Math.max(1, ...houses.map(x => x.points));
    const lead = houses[0], tie = houses[1] && houses[1].points === lead.points;
    const bars = houses.map((x, i) => {
      const h = HOUSES[x.house];
      return el('li', { class: x.house === d.house ? 'mine' : '', style: `--h:${h.color}` },
        el('span', { class: 'cup-rank', text: String(i + 1) }),
        el('span', { class: 'cup-crest', html: treeSVG(x.house, T[x.house].lit, { size: 44, star: T[x.house].star }) }),
        el('div', { class: 'cup-bar' },
          el('b', { text: h.name + (x.house === d.house ? ' — your house' : '') }),
          el('div', { class: 'cup-track' }, el('i', { style: `width:${Math.max(2, x.points / max * 100)}%` })),
          el('small', { text: `${x.students} ${records.shared ? 'player' : 'student'}${x.students === 1 ? '' : 's'} ${records.shared ? '' : 'here '}earned ${x.players} · rest of the school ${x.school}` })),
        el('span', { class: 'cup-pts', text: String(x.points) }));
    });
    const rowsHTML = b.scores.length
      ? b.scores.slice(0, 10).map((r, i) => `<tr class="${r.id === d.id ? 'mine' : ''}"><td>${i + 1}</td><td>${esc(r.name)}</td><td>${HOUSES[r.house] ? `<i style="background:${HOUSES[r.house].color}"></i>${HOUSES[r.house].name}` : '—'}</td><td>${esc(r.grade || '')}</td><td>${r.score}</td></tr>`).join('')
      : '<tr><td colspan="5" class="empty">No scores posted yet. Pass the C.R.O.W. and post yours from your graduation certificate.</td></tr>';
    return el('div', { class: 'cup' },
      el('section', { class: 'panel parchment cup-houses' },
        el('h2', { html: 'The House Cup <span class="live-tag"><i class="live-dot"></i>live</span>' }),
        el('p', { class: 'cup-lead', html: tie ? 'It is neck and neck at the top.' : `<b style="color:${HOUSES[lead.house].dark}">${HOUSES[lead.house].name}</b> is winning the cup.` }),
        el('ol', { class: 'cup-list' }, bars),
        d.house ? el('p', { class: 'fine', text: `You have earned ${d.points} points for ${HOUSES[d.house].name}.${here > 1 ? ` ${here} students are in the castle right now.` : ''} Every point lights a house’s tree a little more, for everyone, the moment it is won.` }) : null),
      el('section', { class: 'panel parchment cup-scores' },
        el('h2', { text: 'C.R.O.W. Honours Board' }),
        el('table', { class: 'board', html: `<thead><tr><th></th><th>Student</th><th>House</th><th>Rank</th><th>Score</th></tr></thead><tbody>${rowsHTML}</tbody>` }),
        d.exam && !d.posted ? el('p', { class: 'fine', text: `Your best score, ${d.exam.score}, is not on the board yet — post it from your graduation certificate.` }) : null),
      el('div', { class: 'row cup-back' }, back));
  }
}

// ---------- the student pass ----------
// A short code that picks this game up on another computer. Asking for one is what sends the game
// to the school's records; until then it lives only in this browser.
async function pass(ctx) {
  setBackdrop('night'); world.night(); hudTitle(`${SCHOOL} · Records Office`);
  const d = save.data;
  const back = () => el('button', { class: 'btn ghost', 'data-wand': true, text: 'Back to the Great Hall', onclick: () => { sfx.click(); ctx.go('hub'); } });
  const show = () => {
    const has = !!d.pass;
    const said = el('p', { class: 'fine pass-said', role: 'status' });
    const make = el('button', { class: 'btn', 'data-wand': true, text: 'Make my pass' });
    make.onclick = async () => {
      sfx.click(); make.disabled = true; said.textContent = 'The quill is scratching…';
      const code = await records.pass.make();
      if (!ctx.alive) return;
      if (code) { sfx.chime(); panel.remove(); show(); return; }
      make.disabled = false; said.textContent = 'The records office could not be reached. Try again in a moment.';
    };
    const copy = el('button', { class: 'btn', 'data-wand': true, text: 'Copy it' });
    copy.onclick = async () => {
      sfx.click();
      try { await navigator.clipboard.writeText(d.pass); said.textContent = 'Copied.'; } catch { said.textContent = 'It could not be copied from here. Write it down instead.'; }
    };
    const panel = el('div', { class: 'panel parchment center-panel pass-panel' },
      el('h2', { text: has ? `${d.name}’s student pass` : 'A student pass' }),
      el('div', { class: 'panel-body' }, has ? [
        el('p', { class: 'room-code pass-code', 'aria-label': `Your pass is ${d.pass.split('').join(' ')}`, text: d.pass }),
        el('p', { html: 'Write it down, or copy it somewhere safe. On another computer, open the game and choose <b>I have a student pass</b>: your wand, your house, your marks and your points will be waiting.' }),
        el('p', { class: 'fine', text: 'From now on the school keeps your game up to date as you play. Anyone who has this pass can play as you, so keep it to yourself.' }),
      ] : [
        el('p', { text: 'A student pass is eight letters that pick your game up on another computer — or bring it back if this browser ever forgets it.' }),
        el('p', { html: 'To make one, the school’s records office keeps a copy of your game: <b>your name, wand, house, marks and points</b>. No email, no password, and nothing from your camera.' }),
        el('p', { class: 'fine', text: 'Without a pass, your game stays in this browser and nowhere else.' }),
      ], said),
      el('div', { class: 'row' }, has ? copy : make, back()));
    ctx.ui.append(panel);
  };
  show();
}

export const scenes = { title, wandshop, sorting, hub, graduation, cup, pass };

