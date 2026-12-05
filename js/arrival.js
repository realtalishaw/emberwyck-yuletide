// The way in for a new student, after choosing how to play:
//   1. a letter flies down out of the snowy sky and hovers; you break the seal
//   2. a short letter writes itself on the parchment in glowing ink
//   3. you sign your name on it to accept your place
//   4. your school list: three spellbooks, a uniform and a wand appear one by one and are ticked off
// The flying envelope and the three school things are short films rendered in Blender (blender/ in the
// repository) and played over the live 3D castle with transparent backgrounds. If a film cannot be played,
// the scene carries on without it rather than stopping.
import { el, esc, save } from './core.js';
import { fx } from './fx.js';
import { world } from './world.js';
import { wand } from './tracker.js';
import { sfx, sound } from './sfx.js';
import { hudTitle, setBackdrop } from './ui.js';
import { MEDIA, still, film, play } from './films.js';

const SCHOOL = 'Emberwyck Academy';
const CRAFT = 'Magical Arts';     // the school's full name: Emberwyck Academy of Magical Arts
let shape = null;   // where the envelope is on screen, frame by frame (from Blender), for the sparkle trail
// the rendered parchment replaces the painted one once it has loaded
{ const paper = new Image(); paper.onload = () => document.body.classList.add('paper-ok'); paper.src = MEDIA + 'parchment.webp'; }
fetch(MEDIA + 'envelope.json').then(r => r.ok ? r.json() : null).then(j => { shape = j; }).catch(() => {});

// The film covers the window the way the CSS 'object-fit: cover' does; this maps a point in the film to the window.
function onScreen(v, x, y) {
  const w = (shape && shape.size[0]) || 1600, h = (shape && shape.size[1]) || 900;
  const r = v.getBoundingClientRect(), k = Math.max(r.width / w, r.height / h);
  return [r.left + (r.width - w * k) / 2 + x * w * k, r.top + (r.height - h * k) / 2 + y * h * k];
}

// ---------- magic ink ----------
// Wrap every word of an element in a span, keeping any markup inside it. Done as soon as the element
// is made, so nothing shows before the ink writes it; asking again returns the same words.
function words(root) {
  if (root.dataset.inked) return [...root.querySelectorAll('.w')];
  root.dataset.inked = '1';
  const out = [];
  const walk = node => {
    for (const n of [...node.childNodes]) {
      if (n.nodeType === 3) {
        const parts = n.textContent.split(/(\s+)/);
        const frag = document.createDocumentFragment();
        for (const p of parts) {
          if (!p) continue;
          if (/^\s+$/.test(p)) { frag.append(p); continue; }
          const s = el('span', { class: 'w', text: p });
          out.push(s); frag.append(s);
        }
        n.replaceWith(frag);
      } else if (n.nodeType === 1 && !n.classList.contains('no-ink')) walk(n);
    }
  };
  walk(root);
  return out;
}

// ---------- the score and the Headmaster's voice ----------
// Recorded once with ElevenLabs (audio/eleven.mjs in the repository) and kept in media/ as plain files.
// If one is missing or the browser will not play it, the letter goes on in silence, as before.
function fade(a, to, sec, then) {
  clearInterval(a._fade);
  const from = a.volume, t0 = performance.now();
  a._fade = setInterval(() => {
    const k = sec > 0 ? Math.min(1, (performance.now() - t0) / (sec * 1000)) : 1;
    a.volume = Math.max(0, Math.min(1, from + (to - from) * k * k * (3 - 2 * k)));
    if (k >= 1) { clearInterval(a._fade); then?.(); }
  }, 30);
}
// The music begins as the letter flies in, sinks under the voice, and carries on through the school list.
const LOUD = .55, SOFT = .3, UNDER = .12;
const score = {
  a: null,
  load() { this.stop(.5); this.a = sound.track(new Audio(MEDIA + 'yule-score.mp3')); this.a.preload = 'auto'; this.a.volume = 0; return this.a; },
  play() { const a = this.a; if (!a || !a.paused) return; a.play().then(() => fade(a, LOUD, 1.2)).catch(() => {}); },
  level(v, sec = .7) { if (this.a && !this.a.paused) fade(this.a, v, sec); },
  stop(sec = 2.5) { const a = this.a; if (!a) return; this.a = null; fade(a, 0, sec, () => { a.pause(); a.removeAttribute('src'); a.load(); }); },
};
// A line read aloud, with when each of its words is spoken (made by audio/eleven.mjs).
function spoken(name) {
  const a = sound.track(new Audio(MEDIA + name + '.mp3')); a.preload = 'auto';
  const v = { audio: a, words: null };
  fetch(MEDIA + name + '.json').then(r => r.ok ? r.json() : null).then(j => { v.words = j && j.words; }).catch(() => {});
  return v;
}

// A one-way switch that can be awaited: the Skip button turns it on.
function skipper() {
  let fire;
  const p = new Promise(r => { fire = r; });
  const s = { done: false, then: (f, g) => p.then(f, g), go() { if (!s.done) { s.done = true; fire(); } } };
  return s;
}

// Give each written word ({ w: span }) the moment the voice says it ('at') and how long it takes ('dur').
// The written and spoken words are lined up by what they say (longest common run), so a word that was
// added to the letter after the recording only makes the ink guess around it: words the voice does not
// say are spread evenly between the ones it does. Returns false if too few of them match to be useful.
function timeWords(queue, spokenWords) {
  const key = s => s.toLowerCase().replace(/[^\p{L}\p{N}]/gu, '');
  const real = queue.filter(q => key(q.w.textContent));
  const a = real.map(q => key(q.w.textContent)), b = spokenWords.map(x => key(x.w || ''));
  const n = a.length, m = b.length;
  const L = Array.from({ length: n + 1 }, () => new Int16Array(m + 1));
  for (let i = n - 1; i >= 0; i--) for (let j = m - 1; j >= 0; j--) L[i][j] = a[i] === b[j] ? L[i + 1][j + 1] + 1 : Math.max(L[i + 1][j], L[i][j + 1]);
  if (L[0][0] < n * .6) return false;
  for (let i = 0, j = 0; i < n && j < m;) {
    if (a[i] === b[j]) { real[i].at = spokenWords[j].s; real[i].dur = Math.max(.14, spokenWords[j].e - spokenWords[j].s); i++; j++; }
    else if (L[i + 1][j] >= L[i][j + 1]) i++; else j++;
  }
  // the unmatched words: evenly between the matched words either side
  for (let i = 0; i < n;) {
    if (real[i].at != null) { i++; continue; }
    let k = i; while (k < n && real[k].at == null) k++;
    const from = i ? real[i - 1].at + real[i - 1].dur : Math.max(0, (real[k]?.at ?? 0) - .4 * (k - i));
    const to = k < n ? real[k].at : from + .4 * (k - i);
    const step = Math.max(.05, (to - from) / (k - i + 1));
    for (let x = i; x < k; x++) { real[x].at = from + step * (x - i + 1) - step / 2; real[x].dur = Math.max(.14, step * .9); }
    i = k;
  }
  // marks such as a dash go with the word before them
  queue.forEach((q, i) => { if (q.at == null) { const p = queue[i - 1] || queue[i + 1]; q.at = p?.at ?? 0; q.dur = .14; } });
  return true;
}

// Write the words of these elements one after another, a glowing quill-point running along the line.
// With 'voice', each word is written as the Headmaster says it; otherwise at a steady pace. If the voice
// cannot play, stops early or does not match the words on the page, the ink carries on at its own pace.
// Resolves when the writing is done; a click on 'skipOn' finishes it at once (and quiets the voice).
function inkWrite(ctx, els, { cps = 38, pause = .28, spark, skipOn, voice, skip } = {}) {
  const lines = els.map(e => words(e));
  const all = lines.flat();
  // the written words in order, each with a pause before it if it starts a new line
  const queue = lines.flatMap((l, i) => l.map((w, j) => ({ w, gap: i && !j ? pause : 0 })));
  // the times the voice says them; marks such as a dash are written with the word before
  let timed = !!(voice && voice.words && timeWords(queue, voice.words));
  if (voice && !timed) console.info('ink: voice timings missing or too different from the letter; writing at its own pace');
  if (skip?.done) { for (const w of all) w.classList.add('on', 'dry'); return Promise.resolve(); }
  const audio = voice && voice.audio;
  if (audio && !audio.error) {
    audio.currentTime = 0;
    audio.play().catch(() => { timed = false; });
  } else timed = false;
  if (still()) { for (const w of all) w.classList.add('on', 'dry'); return Promise.resolve(); }
  return new Promise(res => {
    let i = 0, wait = .15, skipping = false, finished = false, waited = 0;
    const finish = () => {
      if (finished) return; finished = true;
      for (const w of all) w.classList.add('on');
      if (spark) spark.classList.remove('lit');
      off(); skipOn?.removeEventListener('click', onSkip);
      res();
    };
    const onSkip = () => {
      skipping = true;
      if (audio && !audio.paused) fade(audio, 0, .35, () => audio.pause());
    };
    skipOn?.addEventListener('click', onSkip);
    skip?.then(onSkip);
    const write = (w, dur) => {
      w.style.setProperty('--dur', dur.toFixed(2) + 's');
      w.classList.add('on');
      if (spark) {
        const box = w.getBoundingClientRect(), host = spark.offsetParent.getBoundingClientRect();
        spark.classList.add('lit');
        spark.style.transition = 'none';
        spark.style.transform = `translate(${box.left - host.left}px, ${box.top - host.top + box.height * .62}px)`;
        void spark.offsetWidth;
        spark.style.transition = `transform ${dur}s linear`;
        spark.style.transform = `translate(${box.right - host.left}px, ${box.top - host.top + box.height * .62}px)`;
        if (Math.random() < .55) fx.sparkle(box.right, box.top + box.height * .6, { n: 3, speed: 50, life: .6, size: 1.8, grav: 30, color: '#ffe3a0' });
      }
      if (Math.random() < .3) sfx.sparkle();
    };
    const off = ctx.onUpdate(dt => {
      if (skipping) return finish();
      if (i >= queue.length) return finish();
      if (timed) {
        // follow the voice; if it has not begun within two seconds, or it stops before the end, write on alone
        if (audio.paused && !audio.ended && audio.currentTime === 0) { waited += dt; if (waited > 2) { timed = false; audio.pause(); } return; }
        if (audio.ended || audio.paused) { timed = false; wait = .1; return; }
        const t = audio.currentTime + .04;
        while (i < queue.length && queue[i].at <= t) { write(queue[i].w, queue[i].dur); i++; }
        return;
      }
      wait -= dt;
      if (wait > 0) return;
      const { w, gap } = queue[i];
      if (gap) { wait = gap; queue[i].gap = 0; return; }
      const dur = Math.max(.12, w.textContent.length / cps);
      write(w, dur);
      i++;
      wait = dur + .03;
    });
  });
}

// ---------- 1–3: the letter ----------
async function letter(ctx) {
  setBackdrop('night'); world.night(); hudTitle('');
  const stage = el('div', { class: 'arrival' });
  const hint = el('p', { class: 'arrival-hint', text: 'Something is falling through the snow…' });
  stage.append(hint);
  ctx.ui.append(stage);
  const music = score.load();
  const said = spoken('letter-voice');
  // Skip, at the bottom, at any point before signing: straight to the letter, written out, ready to sign.
  const skip = skipper();
  const skipBtn = el('button', { class: 'title-link intro-skip', text: 'Skip ›', 'aria-label': 'Skip to signing the letter' });
  skipBtn.onclick = () => { sfx.click(); skip.go(); skipBtn.remove(); };
  stage.append(skipBtn);
  ctx.cleanups.push(() => {
    said.audio.pause();
    // the music goes on into the school list, and fades if the player goes anywhere else
    setTimeout(() => { if (score.a === music && document.body.dataset.scene !== 'schoollist') score.stop(1.5); }, 700);
  });

  // The letter flies in, and the orchestra with it.
  const fly = await film('envelope-fly', 'film film-full');
  if (!ctx.alive) return;
  score.play();
  let env;
  if (fly) {
    stage.prepend(fly);
    const trail = ctx.onUpdate(() => {
      if (!shape || fly.paused) return;
      const f = Math.min(shape.path.length - 1, Math.floor(fly.currentTime * shape.fps));
      const [x, y] = shape.path[f] || [];
      if (x == null) return;
      const [sx, sy] = onScreen(fly, x, y);
      fx.sparkle(sx, sy, { n: 2, speed: 40, life: .9, size: 2.2, grav: 18, color: Math.random() < .5 ? '#ffe3a0' : '#fff6d8' });
    });
    sfx.cast();
    await Promise.race([play(fly), skip]);
    trail();
    env = fly;
  } else {
    env = el('div', { class: 'envelope fly' }, el('span', { class: 'env-flap' }), el('span', { class: 'env-seal', text: 'E' }));
    stage.prepend(env);
    sfx.cast();
    await Promise.race([ctx.wait(still() ? .2 : 2.2), skip]);
  }
  if (!ctx.alive) return;
  // It hovers until you break the seal.
  env.classList.add('hover');
  hint.textContent = 'Break the seal';
  hint.classList.add('call');
  const seal = el('button', { class: 'seal-hit', 'aria-label': 'Break the seal and open the letter' });
  if (fly && shape) {
    const [x, y] = shape.path[shape.path.length - 1];
    const place = () => { const [sx, sy] = onScreen(fly, x, y); seal.style.left = sx + 'px'; seal.style.top = sy + 'px'; };
    place(); addEventListener('resize', place); ctx.cleanups.push(() => removeEventListener('resize', place));
  }
  stage.append(seal);
  const glow = ctx.onUpdate((dt, t) => { if (Math.random() < dt * 5) { const b = seal.getBoundingClientRect(); fx.sparkle(b.left + b.width / 2 + Math.cos(t * 3) * 40, b.top + b.height / 2 + Math.sin(t * 3) * 26, { n: 1, speed: 25, life: .8, size: 1.8, grav: -10 }); } });
  if (!skip.done) await Promise.race([new Promise(res => { seal.onclick = res; env.onclick = res; seal.focus({ preventScroll: true }); }), skip]);
  glow();
  if (!ctx.alive) return;
  const sb = seal.getBoundingClientRect();
  sfx.unlock(); sfx.page(); seal.remove(); hint.classList.remove('call'); hint.textContent = '';
  if (!skip.done) { const b = sb; fx.sparkle(b.left + b.width / 2, b.top + b.height / 2, { n: 40, speed: 260, life: 1, size: 2.6, grav: 30 }); }

  // It opens, and the letter rises out of it.
  const open = skip.done ? null : await film('envelope-open', 'film film-full');
  if (!ctx.alive) return;
  if (skip.done) {
    if (fly) fly.pause();
    env.classList.remove('hover'); env.classList.add('gone');
    open?.remove();
  } else if (open) {
    env.after(open);                                     // on top of the hovering envelope; that goes once this has a picture
    open.addEventListener('playing', () => { env.classList.remove('hover'); env.classList.add('gone'); }, { once: true });
    sfx.chime();
    await Promise.race([play(open), skip]);
    if (skip.done) { open.pause(); open.remove(); env.classList.add('gone'); }
  } else {
    env.classList.add('open');
    sfx.chime();
    await ctx.wait(.6);
  }
  if (!ctx.alive) return;

  // The letter writes itself.
  const spark = el('span', { class: 'quill-spark', 'aria-hidden': 'true' });
  const lines = [
    el('p', { class: 'ink hello', text: 'Congratulations!' }),
    el('p', { class: 'ink', html: `You have been accepted to <b>${SCHOOL}</b> — just in time for the <b>Yuletide Ball</b>.` }),
    el('p', { class: 'ink', text: 'The halls are hung with pine, and a place by the fire awaits you.' }),
    el('p', { class: 'ink', text: 'Term begins tonight. Your school list is enclosed.' }),
  ];
  // (These words are also read aloud from media/letter-voice.mp3: if you change them, record it again
  //  with audio/eleven.mjs, whose words must match these.)
  const signed = [el('p', { class: 'ink sig-name', text: 'Ambrose Marrowmere' }), el('p', { class: 'ink sig-role', text: 'Headmaster' })];
  const welcome = el('p', { class: 'ink welcome', html: '<b>Welcome!</b> Sign your name below to accept your place.' });
  const input = el('input', { class: 'sign-input', type: 'text', maxlength: '24', autocomplete: 'off', spellcheck: 'false', 'aria-label': 'Your name', placeholder: 'Your name' });
  const accept = el('button', { class: 'btn', text: 'Accept my place', disabled: true });
  const signBox = el('div', { class: 'sign hidden' }, welcome, el('label', { class: 'sign-line' }, input), el('div', { class: 'row' }, accept));
  const paper = el('article', { class: 'scroll-letter', 'aria-live': 'polite' },
    el('header', {},
      el('div', { class: 'scroll-crest', 'aria-hidden': 'true', text: 'E' }),
      el('h2', { class: 'ink ink-title', text: SCHOOL }),
      el('p', { class: 'ink ink-of', text: `of ${CRAFT}` }),
      el('p', { class: 'ink ink-sub', text: 'The Yuletide Ball' })),
    ...lines,
    el('div', { class: 'sig-block' }, ...signed),
    signBox, spark);
  for (const e of paper.querySelectorAll('.ink')) words(e);
  stage.append(paper);
  if (open && open.isConnected && shape && shape.sheet && !still()) {
    // the letter on the page starts exactly where the film's sheet ended, then grows to its own size
    paper.classList.add('from-film');
    const [p0, , p2] = shape.sheet;
    const [x0, y0] = onScreen(open, p0[0], p0[1]), [x1, y1] = onScreen(open, p2[0], p2[1]);
    const r = paper.getBoundingClientRect();
    const dx = (x0 + x1) / 2 - (r.left + r.width / 2), dy = (y0 + y1) / 2 - (r.top + r.height / 2);
    paper.style.transform = `translate(calc(-50% + ${dx}px), calc(-50% + ${dy}px)) scale(${(x1 - x0) / r.width}, ${(y1 - y0) / r.height})`;
    paper.style.opacity = '0';
    void paper.offsetWidth;
    paper.style.transition = 'transform .85s cubic-bezier(.3, .7, .2, 1), opacity .3s';
    paper.style.transform = ''; paper.style.opacity = '';
  }
  if (open) { open.classList.add('fade-out'); setTimeout(() => open.remove(), 900); }
  if (!skip.done) await Promise.race([ctx.wait(.45), skip]);
  if (!ctx.alive) return;
  if (!said.audio.error && !skip.done) score.level(UNDER);
  await inkWrite(ctx, [...paper.querySelectorAll('header .ink'), ...lines, ...signed], { spark, skipOn: paper, voice: said, skip });
  if (!ctx.alive) return;
  await new Promise(r => { const a = said.audio; if (a.paused || a.ended) return r(); a.addEventListener('ended', r, { once: true }); a.addEventListener('pause', r, { once: true }); });
  if (!ctx.alive) return;

  // You sign it.
  skipBtn.remove();
  signBox.classList.remove('hidden');
  input.oninput = () => { accept.disabled = !input.value.trim(); if (Math.random() < .5) sfx.sparkle(); };
  accept.disabled = !input.value.trim();
  const signing = new Promise(res => {
    const go = () => { const v = input.value.trim(); if (v) res(v); else input.focus(); };
    accept.onclick = go;
    input.addEventListener('keydown', e => { e.stopPropagation(); if (e.key === 'Enter') go(); });
  });
  input.focus({ preventScroll: true });
  score.level(SOFT, 1.5);                                // the voice is done: the music comes back up while you sign
  await inkWrite(ctx, [welcome], { spark, cps: 48, skip: skip.done ? skip : null });
  if (!ctx.alive) return;
  const name = await signing;
  if (!ctx.alive) return;
  input.readOnly = true; accept.disabled = true;
  input.closest('.sign-line').classList.add('signed');
  sfx.success();
  { const b = input.getBoundingClientRect(); for (let i = 0; i <= 8; i++) fx.sparkle(b.left + b.width * (.15 + i * .0875), b.top + b.height * .55, { n: 6, speed: 120, life: 1.1, size: 2.4, grav: 20 }); }
  save.reset(); save.data.name = name; save.data.done.letter = true; save.store();
  await ctx.wait(1.6);
  if (ctx.alive) ctx.go('schoollist');
}

// ---------- 4: the school list ----------
const ITEMS = [
  { id: 'books', text: 'Three spellbooks', note: 'Charms, Potions and the Defensive Arts' },
  { id: 'uniform', text: 'One school uniform', note: 'robe, scarf and hat' },
  // glint: where in the film (0..1 from the top left) the game adds live sparkle, and from which second
  { id: 'wand', text: 'One wand', note: 'fitted at Alderwick’s, on Lantern Row', glint: { at: [.85, .27], from: 2.35 } },
];

async function schoollist(ctx) {
  setBackdrop('night'); world.night(); hudTitle('');
  score.level(SOFT, 1);                                  // the letter's music plays on under the list, then fades
  ctx.cleanups.push(() => score.stop(2.5));
  const name = save.data.name || 'New Student';
  const rows = ITEMS.map(it => el('li', { class: 'list-item', 'data-item': it.id },
    el('span', { class: 'list-thumb', 'aria-hidden': 'true' }),
    el('span', { class: 'list-words' }, el('b', { class: 'ink', text: it.text }), el('span', { class: 'ink list-note', text: it.note })),
    el('span', { class: 'list-tick', 'aria-hidden': 'true', text: '✓' })));
  const spark = el('span', { class: 'quill-spark', 'aria-hidden': 'true' });
  const head = [el('h2', { class: 'ink ink-title', text: 'Your School List' }), el('p', { class: 'ink ink-sub', html: `for <b>${esc(name)}</b>, first year` })];
  const list = el('article', { class: 'scroll-letter school-list' }, el('header', {}, ...head), el('ol', { class: 'list' }, rows), spark);
  for (const e of list.querySelectorAll('.ink')) words(e);
  const pedestal = el('div', { class: 'pedestal' });
  const caption = el('p', { class: 'pedestal-caption' });
  const next = el('button', { class: 'btn', text: 'Off to Alderwick’s', hidden: true });
  const skip = el('button', { class: 'title-link list-skip', text: 'Skip' });
  const stage = el('div', { class: 'list-stage' }, list, el('div', { class: 'pedestal-wrap' }, pedestal, caption, el('div', { class: 'row' }, next)));
  ctx.ui.append(el('div', { class: 'arrival' }, stage, skip));
  skip.onclick = () => { sfx.click(); ctx.go('wandshop'); };
  next.onclick = () => { sfx.click(); ctx.go('wandshop'); };

  // start loading all three films while the list writes itself
  const films = Object.fromEntries(ITEMS.map(it => [it.id, film('item-' + it.id, 'film film-item')]));
  await inkWrite(ctx, [...head, ...rows.flatMap(r => [...r.querySelectorAll('.ink')])], { spark, cps: 60, pause: .18, skipOn: list });
  if (!ctx.alive) return;

  for (const [i, it] of ITEMS.entries()) {
    const row = rows[i];
    row.classList.add('now');
    caption.textContent = it.text;
    const v = await films[it.id];
    if (!ctx.alive) return;
    pedestal.replaceChildren();
    pedestal.classList.add('lit');
    if (v) {
      pedestal.append(v);
      sfx.cast();
      const sparkle = it.glint && ctx.onUpdate(dt => {
        if (v.currentTime < it.glint.from || Math.random() > dt * 40) return;
        const r = v.getBoundingClientRect();
        fx.sparkle(r.left + it.glint.at[0] * r.width, r.top + it.glint.at[1] * r.height, { n: 2, speed: 70, life: .9, size: 2.2, grav: -8, color: '#ffe3a0' });
      });
      await play(v);
      if (sparkle) sparkle();
    } else {
      await ctx.wait(.8);
    }
    if (!ctx.alive) return;
    await ctx.wait(.35);
    // the thing flies into its place on the list, and is ticked off
    const thumb = row.querySelector('.list-thumb');
    const pic = el('img', { src: MEDIA + 'item-' + it.id + '.webp', alt: '' });
    pic.onerror = () => pic.remove();
    thumb.append(pic);
    if (v && !still()) {
      const a = v.getBoundingClientRect(), b = thumb.getBoundingClientRect();
      const ghost = el('img', { class: 'list-ghost', src: pic.src, alt: '', style: `left:${a.left}px;top:${a.top}px;width:${a.width}px;height:${a.height}px` });
      document.body.append(ghost);
      v.style.visibility = 'hidden';
      await new Promise(r => requestAnimationFrame(r));
      ghost.style.transform = `translate(${b.left - a.left}px, ${b.top - a.top}px) scale(${b.width / a.width})`;
      ghost.style.opacity = '.4';
      await ctx.wait(.62);
      ghost.remove();
    }
    if (!ctx.alive) return;
    row.classList.remove('now'); row.classList.add('done');
    const t = row.querySelector('.list-tick').getBoundingClientRect();
    fx.sparkle(t.left + t.width / 2, t.top + t.height / 2, { n: 18, speed: 160, life: .9, size: 2.4 });
    sfx.chime();
    await ctx.wait(.3);
  }
  if (!ctx.alive) return;
  // everything together, ready for term
  pedestal.replaceChildren(el('div', { class: 'haul' }, ITEMS.map((it, i) => {
    const img = el('img', { class: 'haul-' + it.id, src: MEDIA + 'item-' + it.id + '.webp', alt: '', style: `animation-delay:${i * .14}s` });
    img.onerror = () => img.remove();
    return img;
  })));
  { const r = pedestal.getBoundingClientRect(); fx.sparkle(r.left + r.width / 2, r.top + r.height * .55, { n: 46, speed: 240, life: 1.1, size: 2.4, grav: 30 }); }
  sfx.success();
  caption.textContent = wand.play === 'finger' ? 'All packed. Your wand hand will do the rest.' : 'All packed. Your wand is waiting.';
  skip.remove();
  next.hidden = false; next.focus();
}

export const scenes = { letter, schoollist };
