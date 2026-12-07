// The school grounds. After the Sorting, what you see is a map of Emberwyck at night: the castle, the
// towers, the pitch and the loch, rendered once in Blender (blender/map.py → media/map.webp), with a
// glowing seal over every place you can go. Click a seal (or hold your wand over it) and a card says
// what is there, who teaches it and what you do; a place you cannot go yet still shows its card, with
// a padlock and what opens it. Gold footsteps wander the paths between the places, appearing and
// fading as they go: just for the magic of it, nobody's in particular.
import { $, el, esc, save, gradeOf } from './core.js';
import { world } from './world.js';
import { wand } from './tracker.js';
import { sfx } from './sfx.js';
import { hudTitle, setBackdrop } from './ui.js';
import { picture, notes, cover, still } from './films.js';
import { houseOf, crestSVG, ADVANCED_MARK } from './school.js';

const SCHOOL = 'Emberwyck Academy';

// ---------- the icons on the seals (24×24, drawn in one gold line) ----------
const ICON = {
  charms: '<path d="M4 20 15 9"/><path d="M15 9l2-2"/><path d="M18.5 2.5l.9 2.1 2.1.9-2.1.9-.9 2.1-.9-2.1-2.1-.9 2.1-.9z"/><path d="M10 4.5l.5 1 1 .5-1 .5-.5 1-.5-1-1-.5 1-.5z"/><path d="M19 12.5l.4.9.9.4-.9.4-.4.9-.4-.9-.9-.4.9-.4z"/>',
  potions: '<path d="M5 10h14"/><path d="M6 10c-1 6 2 10 6 10s7-4 6-10"/><path d="M8 20l-1 2M16 20l1 2"/><circle cx="10" cy="6" r="1.3"/><circle cx="14" cy="4" r="1"/><circle cx="12.5" cy="7.5" r=".7"/>',
  dada: '<path d="M12 2.5 4.5 5.5v6c0 4.6 3.2 8.3 7.5 10 4.3-1.7 7.5-5.4 7.5-10v-6z"/><path d="M12 7v9M8.5 11.5h7"/>',
  flying: '<path d="M3 21 15 9"/><path d="M15 9c1-2.5 3.5-4.5 6-5-.5 2.5-2.5 5-5 6"/><path d="M13.5 7.5c.6-.4 1.4-.3 2 .3M16.5 10.5c.4-.6.3-1.4-.3-2"/><path d="M16 10.2 21 15M15.6 11l3.6 6.4M14.8 11.6l1.6 7"/>',
  galehoop: '<circle cx="12" cy="7.5" r="4.5"/><path d="M12 12v10"/><path d="M8 22h8"/><circle cx="12" cy="7.5" r="1.4"/>',
  advCharms: '<path d="M3 17l11-6 2 3.5-11 6z"/><path d="M14 11l4-2.2 2 3.5-4 2.2"/><path d="M9 18.5l-1 3.5M11 17.5l2 4.5"/><path d="M18 2.5l.6 1.4 1.4.6-1.4.6-.6 1.4-.6-1.4-1.4-.6 1.4-.6z"/>',
  advPotions: '<path d="M9.5 2.5h5M10.5 2.5v5L5 18.5c-.6 1.6.5 3 2.2 3h9.6c1.7 0 2.8-1.4 2.2-3L13.5 7.5v-5"/><path d="M12 19c0-3 1-5 3.5-6-.3 3-1.6 4.8-3.5 6z"/><path d="M12 19c-.3-1.8-1.3-3-3-3.6.1 1.9 1.2 3.1 3 3.6z"/>',
  advDada: '<path d="M7 22V9l-2-2V3.5h2.5V5h2V3.5h5V5h2V3.5H19V7l-2 2v13z"/><path d="M10.5 22v-4a1.5 1.5 0 0 1 3 0v4"/><path d="M11 11.5h2"/>',
  exam: '<path d="M3 13c2.5-.5 4.5-2 5.5-4.5C10 5 13 3.5 16 4.5l3-1-1.5 2.5c.8 2.6-.2 5.5-2.5 7.5l2 6"/><path d="M15.5 13.5 14 20"/><path d="M8.5 15.5c2.5.3 5-.3 7-2"/><path d="M3 13l5.5 2.5"/><circle cx="15.5" cy="6.5" r=".6" fill="currentColor"/>',
  versus: '<path d="M3 21 11 13"/><path d="M21 21l-8-8"/><path d="M13.5 3.5 11 8.5h3L11.5 13"/><path d="M5 3.5l.5 1.2 1.2.5-1.2.5-.5 1.2-.5-1.2-1.2-.5 1.2-.5zM19 3.5l.5 1.2 1.2.5-1.2.5-.5 1.2-.5-1.2-1.2-.5 1.2-.5z"/>',
  duelclub: '<path d="M4 20 16 8"/><path d="M20 20 8 8"/><path d="M16 8l2.5-2.5M8 8 5.5 5.5"/><circle cx="12" cy="17.5" r="3"/><path d="M12 16v3M10.5 17.5h3"/>',
  cup: '<path d="M7.5 3.5h9v4.5a4.5 4.5 0 0 1-9 0z"/><path d="M7.5 5H4.5c0 3 1.3 4.5 3.4 4.8M16.5 5h3c0 3-1.3 4.5-3.4 4.8"/><path d="M12 12.5v4M8.5 21h7l-1-4.5h-5z"/>',
  hall: '<path d="M2 9.5 12 5l10 4.5L12 14z"/><path d="M6 11.3v4.7c2 2 10 2 12 0v-4.7"/><path d="M21 10v5.5"/><circle cx="21" cy="16.5" r="1"/>',
  tree: '<path d="M12 2.5l.9 1.9 2 .3-1.5 1.4.4 2-1.8-1-1.8 1 .4-2-1.5-1.4 2-.3z"/><path d="M12 9 7.5 14h2.7L6 19.5h12L13.8 14h2.7z"/><path d="M12 19.5V22"/><circle cx="10" cy="16.5" r=".6" fill="currentColor"/><circle cx="14" cy="13" r=".6" fill="currentColor"/>',
  bells: '<path d="M12 2.5v2"/><path d="M6.5 16.5c1.2-1.2 1.5-3 1.5-6.5a4 4 0 0 1 8 0c0 3.5.3 5.3 1.5 6.5z"/><path d="M5 16.5h14"/><circle cx="12" cy="19" r="1.5"/><path d="M3 9.5c.3-1.6 1-3 2-4M21 9.5c-.3-1.6-1-3-2-4"/>',
  gate: '<path d="M4 21V9a8 8 0 0 1 16 0v12"/><path d="M8 21v-9a4 4 0 0 1 8 0v9"/><path d="M2 21h20"/><path d="M12 8v13"/>',
};
const LOCK = '<svg viewBox="0 0 24 24" aria-hidden="true"><rect x="5" y="10.5" width="14" height="10.5" rx="2"/><path d="M8 10.5V7.5a4 4 0 0 1 8 0v3"/><circle cx="12" cy="15.3" r="1.4" fill="currentColor"/></svg>';
const TICK = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M5 12.5 10 17.5 19.5 7"/></svg>';
const icon = id => `<svg viewBox="0 0 24 24" aria-hidden="true">${ICON[id] || ICON.hall}</svg>`;

// Where each seal sits until the Blender map's own notes (media/map.json) arrive: a fallback layout.
const SPOTS = {
  hall: [.5, .42], charms: [.38, .3], potions: [.33, .6], dada: [.62, .3], flying: [.78, .62], galehoop: [.7, .74],
  advCharms: [.47, .23], advPotions: [.22, .45], advDada: [.84, .38], exam: [.56, .52], versus: [.66, .45],
  duelclub: [.44, .55], cup: [.58, .37], gate: [.24, .72],
  tree: [.448, .612], bells: [.552, .612],          // (not in the map's notes: the two Yuletide games before the Ball, by the hall's door)
};

// ---------- what is where ----------
function places(d) {
  const g = id => d.grades[id] || 0, top = id => g(id) >= ADVANCED_MARK;
  const need = (base, name) => (d.done[base] ? `Earn ${gradeOf(ADVANCED_MARK)} in ${name} to open it. Retake ${name} to try again.` : `Earn ${gradeOf(ADVANCED_MARK)} in ${name} to open it.`);
  const CORE = [['charms', 'Charms'], ['potions', 'Potions'], ['dada', 'Defence'], ['flying', 'Flying']];
  const missing = CORE.filter(([id]) => !d.done[id]).map(([, n]) => n);
  const list = missing.length > 1 ? missing.slice(0, -1).join(', ') + ' and ' + missing.at(-1) : missing[0];
  const live = d.club || {};
  const yule = d.yule && typeof d.yule === 'object' ? d.yule : {};      // the games before the Ball (tree-game.js, bells-game.js)
  // the finale goes on where it was left: the ball's films, the dark hall, the frozen passages, the dawn
  const fin = d.finale && typeof d.finale === 'object' ? d.finale : {};
  const ball = !d.done.ball ? { go: 'yuleball', btn: 'Go to the ball' }
    : fin.done ? { go: 'dawn', params: { scoreOnly: true }, btn: 'See your graduation', stat: 'Graduated · the night is over' }
    : fin.maze ? { go: 'dawn', btn: 'Back to the hall', stat: 'The flames are home: the dawn is waiting' }
    : fin.hall ? { go: 'maze', btn: 'Down to the passages', stat: 'The frozen passages wait beneath the castle' }
    : { go: 'longnight', btn: 'Back to the hall', stat: 'The hall lies dark, and the Headmaster needs you' };
  return [
    { id: 'charms', where: 'The Charms Tower', title: 'Charms', prof: 'Professor Quillby', desc: 'Your first lesson. Learn five charms by the shape your wand draws and the word you say: light, lift, untangle, warm and thaw.', open: true, core: true },
    { id: 'potions', where: 'The Dungeons', title: 'Potions', prof: 'Professor Nettlewort', desc: 'Down by the loch, brew three winter potions, then keep them in your satchel for the duels to come.', open: d.done.charms, core: true, lock: 'Finish Charms to open it.', also: d.done.potions ? { btn: 'Brew more potions', go: 'brewbench' } : null },
    { id: 'dada', where: 'The Defence Tower', title: 'Defence', prof: 'Professor Ironwood', desc: 'Shield, stun and disarm. Win three duels against Professor Ironwood’s duelling dummy, his own wand in its hand.', open: d.done.potions, core: true, lock: 'Finish Potions to open it.' },
    { id: 'flying', where: 'The Broom Shed', title: 'Flying', prof: 'Coach Gale', desc: 'Take a broom up over the snowy field and fly it through the rings.', open: true, core: true },
    { id: 'advCharms', where: 'The Observatory', title: 'Advanced Charms', prof: 'Professor Quillby', desc: 'Three charms you will not find in first year: Glassveil to vanish from sight, Advenio to bring things flying to your hand, and Lanternsight to show what is hidden.', open: top('charms'), lock: need('charms', 'Charms'), adv: true },
    { id: 'advPotions', where: 'The Glasshouses', title: 'Advanced Potions', prof: 'Professor Nettlewort', desc: 'Master recipes from the high shelf, called down with Advenio and poured with Driftaloft, and two flasks of every brew for your satchel. Then, for extra credit, the Goldenhour Elixir.', open: top('potions') && (d.spells || []).includes('hithercall'), lock: !top('potions') ? need('potions', 'Potions') : 'The ingredients are on the high shelf. Learn Advenio in Advanced Charms to open it.', adv: true, stat: d.luck ? 'Goldenhour Elixir brewed' : null },
    { id: 'advDada', where: 'The Old Watchtower', title: 'Advanced Defence', prof: 'Professor Ironwood', desc: 'Three new spells: Stillstrike to stun, Rimebind to freeze, and Wrackthorn, a curse that costs you as much as it hurts them. No hints this time.', open: top('dada'), lock: need('dada', 'Defence'), adv: true },
    { id: 'galehoop', where: 'The Galehoop Pitch', title: 'Galehoop', prof: 'House match', desc: 'The broom sport of Emberwyck. Fly for your house and win it points.', open: d.done.flying, lock: 'Finish Flying to open it.', stat: live.matches ? `${live.matchWins} won of ${live.matches}` : null },
    { id: 'versus', where: 'The Duelling Hall', title: 'Duelling Club', prof: 'Live', desc: 'Duel another student, live, from wherever they are: find a rival, or open a room and give a friend the code.', open: true, live: true, stat: live.live ? `${live.liveWins || 0} won of ${live.live}` : null },
    { id: 'duelclub', where: 'The Courtyard', title: 'Practice Duels', prof: 'After lessons', desc: 'Practise against a classmate you choose, or a clockwork duellist that thinks for itself: four levels, Easy to Expert. Lose, and nothing is lost.', open: d.done.dada, lock: 'Finish Defence to open it.', stat: live.duels || live.bot ? `${(live.wins || 0) + (live.botWins || 0)} won of ${(live.duels || 0) + (live.bot || 0)}` : null },
    { id: 'cup', where: 'The Trophy Room', title: 'The House Cup', prof: 'Live', desc: 'See which house is winning the cup, live.', open: true, cup: true },
    { id: 'hall', where: 'The Great Hall', ...ball, done: 'ball', title: 'The Yuletide Ball', prof: 'The last night of term', desc: 'The hall is dressed for the ball, the great tree is lit and the instruments play themselves. Finish every class and you are invited, to the longest night of the year.', open: !missing.length, core: true, lock: `Finish every class first. Still to go: ${list}.` },
    { id: 'tree', where: 'The Great Hall', title: 'Dressing the Tree', prof: 'Before the Ball', desc: 'The great tree stands bare in the hall. Float eight glass ornaments onto its hooks with Driftaloft, send up the star, then light it with Candelume, in your house’s colours.', open: !!d.done.charms, lock: 'Finish Charms to open it: you will need Driftaloft and Candelume.', passed: !!yule.tree, stat: yule.tree ? `Dressed · best ${gradeOf(yule.tree.best)}, ${yule.tree.best}%` : d.done.charms ? 'Optional · for house points' : null, btn: yule.tree ? 'Dress it again' : 'Go in' },
    { id: 'bells', where: 'The Bell Tower', go: 'belltower', title: 'The Yuletide Bells', prof: 'Before the Ball', desc: 'Five great bells and a tune of the season. Ring each bell as its glowing snowflake reaches it, and the castle will know the Ball is near.', open: true, passed: !!yule.bells, stat: yule.bells ? `Rung · best ${gradeOf(yule.bells.best)}, ${yule.bells.best}%` : 'Optional · for house points', btn: yule.bells ? 'Ring them again' : 'Go in' },
    { id: 'gate', where: 'The Gatehouse', go: 'pass', title: 'Records Office', prof: 'Student passes', desc: 'Make a student pass: eight letters that pick up your game on another computer.', open: true, stat: d.pass ? 'You have a pass' : null },
  ];
}

// ---------- the map ----------
async function hub(ctx) {
  const d = save.data;
  if (!d.house) { ctx.go('sorting'); return; }            // students from before the Sorting existed are sorted now
  setBackdrop('night'); hudTitle(`${SCHOOL} · The Grounds`);
  $('#btn-recal').hidden = false; $('#btn-look').hidden = false;
  ctx.cleanups.push(() => { $('#btn-recal').hidden = true; $('#btn-look').hidden = true; });

  const stage = el('div', { class: 'grounds' });
  ctx.ui.append(stage);
  const [img, N] = await Promise.all([picture('map.webp', 'film-full map-plate'), notes('map.json')]);
  if (!ctx.alive) return;
  const size = (N && N.size) || [2560, 1440];
  const spot = id => (N && N.places && N.places[id]) || SPOTS[id] || [.5, .5];
  // under the map, a soft blurred copy fills any part of the window the map itself leaves (narrow windows)
  let under = null;
  if (img) { world.clear(); under = img.cloneNode(); under.className = 'map-under'; stage.append(under, img); } else world.night();
  document.body.classList.add('on-grounds'); ctx.cleanups.push(() => document.body.classList.remove('on-grounds'));

  const P = places(d), next = P.find(p => p.core && p.open && !d.done[p.done || p.id]);

  // The map covers the window when every seal still shows that way. In a narrower or squarer window it is
  // drawn smaller instead (never cut off), so all the seals and their names stay on screen.
  const box = P.reduce((b, p) => { const [x, y] = spot(p.id); return [Math.min(b[0], x), Math.min(b[1], y), Math.max(b[2], x), Math.max(b[3], y)]; }, [1, 1, 0, 0]);
  let view = { k: 1, ox: 0, oy: 0 };
  function fit() {
    const W = innerWidth, H = innerHeight, [w, h] = size;
    const cov = Math.max(W / w, H / h);
    // what sits along the top: the title, your house and the buttons
    const top = Math.max(56, ...['#hud-right', '#hud-title', '.grounds-house'].map(q => { const n = q[0] === '#' ? $(q) : stage.querySelector(q); const r = n && n.getBoundingClientRect(); return r && r.height ? r.bottom : 0; }));
    const seal = 46 * Math.max(.78, Math.min(1.25, cov * w / 1700));
    const pad = { l: 64, r: 64, t: top + seal * 1.25 + 8, b: 64 + seal * .5 };   // a seal stands above its spot; its name hangs below
    const k = Math.min(cov, (W - pad.l - pad.r) / Math.max(1, (box[2] - box[0]) * w), (H - pad.t - pad.b) / Math.max(1, (box[3] - box[1]) * h));
    const axis = (len, span, lo, hi, a0, a1) => {                            // where the map's left (or top) edge goes
      let o = (len - span) / 2;
      const min = lo - a0 * span, max = len - hi - a1 * span;               // keep every seal inside the margins
      if (min <= max) o = Math.max(min, Math.min(max, o)); else o = (min + max) / 2;
      if (span >= len) o = Math.max(len - span, Math.min(0, o));            // and, when it can, leave no gap at the edge
      return o;
    };
    view = { k, ox: axis(W, w * k, pad.l, pad.r, box[0], box[2]), oy: axis(H, h * k, pad.t, pad.b, box[1], box[3]) };
    if (img) {
      Object.assign(img.style, { inset: 'auto', left: view.ox + 'px', top: view.oy + 'px', width: w * k + 'px', height: h * k + 'px', objectFit: 'fill' });
      img.classList.toggle('fitted', w * k < W - 1 || h * k < H - 1);
    }
  }
  // where a point of the map is on screen (with no map picture, the fallback layout fills the window)
  const at = (x, y) => img ? [view.ox + x * size[0] * view.k, view.oy + y * size[1] * view.k] : [x * innerWidth, y * innerHeight];
  const scale = () => img ? view.k : innerWidth / size[0];
  const h = houseOf(d);

  // your house, top centre: the only thing over the map besides the seals
  stage.append(el('div', { class: 'grounds-house', style: `--h:${h.color}` },
    el('span', { class: 'gh-crest', html: crestSVG(d.house, 40) }),
    el('span', { class: 'gh-text', html: `<b>${esc(h.name)}</b><i>${d.points} house point${d.points === 1 ? '' : 's'}</i>` })));

  // the seals
  const pins = P.map((p, i) => {
    const passed = p.passed ?? (d.done[p.done || p.id] || (d.grades[p.id] || 0) > 0);
    const b = el('button', {
      class: 'seal' + (p.open ? '' : ' locked') + (passed ? ' passed' : '') + (p === next ? ' next' : '') + (p.adv ? ' adv' : ''),
      'data-wand': true, 'data-id': p.id, style: `--i:${i}`, 'aria-label': `${p.where}: ${p.title}${p.open ? '' : ' (locked)'}`,
      onclick: e => { e.stopPropagation(); open(p, b); },
    },
      el('span', { class: 'seal-disc', html: icon(p.id) }),
      p.open ? (passed ? el('span', { class: 'seal-badge ok', html: TICK }) : null) : el('span', { class: 'seal-badge lock', html: LOCK }),
      el('span', { class: 'seal-name', text: p.title }),
      p === next ? el('span', { class: 'seal-next', text: 'Next' }) : null);
    stage.append(b);
    return [p, b];
  });

  // the card that a seal opens
  let card = null, cardFor = null;
  const close = () => { if (card) { card.classList.add('going'); const c = card; setTimeout(() => c.remove(), 220); } card = cardFor = null; pins.forEach(([, b]) => b.classList.remove('chosen')); };
  function open(p, b) {
    if (cardFor === p) { close(); return; }
    close();
    sfx.click(); if (!p.open) sfx.tick();
    const passed = p.passed ?? (d.done[p.done || p.id] || (d.grades[p.id] || 0) > 0);
    const grade = d.grades[p.id] || 0;
    const status = p.stat || (!p.open ? 'Locked' : passed ? `Passed · ${gradeOf(grade || 60)}` : p === next ? (p.id === 'hall' ? 'You are invited' : 'Your next lesson') : p.core || p.adv ? 'Open' : '');
    const go = () => { sfx.click(); ctx.go(p.go || p.id, p.params); };
    card = el('div', { class: 'place-card' + (p.open ? '' : ' locked'), role: 'dialog', 'aria-label': p.title, onclick: e => e.stopPropagation() },
      el('button', { class: 'pc-x', 'aria-label': 'Close', 'data-wand': true, text: '×', onclick: close }),
      el('div', { class: 'pc-top' },
        el('span', { class: 'pc-icon', html: icon(p.id) + (p.open ? '' : `<i class="pc-lock">${LOCK}</i>`) }),
        el('div', {}, el('p', { class: 'pc-where', text: p.where }), el('h2', { html: esc(p.title) + (p.live ? ' <i class="live-dot"></i>' : '') }), el('p', { class: 'pc-prof', text: p.prof }))),
      el('p', { class: 'pc-desc', text: p.desc }),
      status ? el('p', { class: 'pc-status' + (passed ? ' passed' : '') + (p.open ? '' : ' locked'), text: status }) : null,
      p.open
        ? el('button', { class: 'btn pc-go', 'data-wand': true, text: p.id === 'gate' ? 'Go in' : p.btn ? p.btn : p.cup ? 'Open the trophy room' : passed && (p.core || p.adv) ? 'Take it again' : 'Go in', onclick: go })
        : el('p', { class: 'pc-locknote', html: `${LOCK}<span>${esc(p.lock || 'Not open yet.')}</span>` }),
      p.open && p.also ? el('button', { class: 'btn ghost pc-go pc-also', 'data-wand': true, text: p.also.btn, onclick: () => { sfx.click(); ctx.go(p.also.go); } }) : null);   // e.g. the Potions bench (js/bench.js)
    stage.append(card);
    cardFor = p; b.classList.add('chosen');
    placeCard();
  }
  stage.addEventListener('click', close);
  const esc_ = e => { if (e.key === 'Escape') close(); };
  addEventListener('keydown', esc_); ctx.cleanups.push(() => removeEventListener('keydown', esc_));

  // ---------- placing it all on the map, at any window size ----------
  function placeCard() {
    if (!card || !cardFor) return;
    const b = pins.find(([p]) => p === cardFor)[1];
    const r = b.getBoundingClientRect(), w = card.offsetWidth, hh = card.offsetHeight;
    const right = r.left + r.width / 2 < innerWidth / 2;
    let x = right ? r.right + 18 : r.left - 18 - w, y = r.top + r.height / 2 - hh / 2;
    x = Math.max(14, Math.min(innerWidth - w - 14, x)); y = Math.max(64, Math.min(innerHeight - hh - 14, y));
    card.style.left = x + 'px'; card.style.top = y + 'px';
  }
  function place() {
    // your house moves under the title when the buttons on the right would run into it
    const house = stage.querySelector('.grounds-house');
    if (house) {
      house.classList.remove('low');
      const a = house.getBoundingClientRect(), b = $('#hud-right').getBoundingClientRect(), t = $('#hud-title').getBoundingClientRect();
      if (b.width && a.right + 12 > b.left || t.width && a.left - 12 < t.right) house.classList.add('low');
    }
    fit();
    const k = scale(), s = Math.max(.78, Math.min(1.25, k * size[0] / 1700));
    stage.style.setProperty('--seal', (46 * s).toFixed(1) + 'px');
    for (const [p, b] of pins) { const [x, y] = at(...spot(p.id)); b.style.left = x + 'px'; b.style.top = y + 'px'; }
    placeCard();
    steps.resize();
  }

  // ---------- the footsteps ----------
  const steps = footsteps(stage, N, at, scale);
  place();
  addEventListener('resize', place); ctx.cleanups.push(() => removeEventListener('resize', place));
  if (img && img.decode) img.decode().then(() => ctx.alive && place()).catch(() => {});
  ctx.onUpdate(dt => steps.tick(dt));

  // a hint along the bottom, once
  // ---------- a notice pinned up when an advanced class opens (or, after a pass, what it takes to open one) ----------
  const seen = d.advSeen && typeof d.advSeen === 'object' ? d.advSeen : (d.advSeen = {});
  const BASE = { advCharms: 'charms', advPotions: 'potions', advDada: 'dada' };
  const opened = P.filter(p => p.adv && p.open && seen[p.id] !== 'open');
  const waiting = opened.length ? null : P.find(p => p.adv && !p.open && d.done[BASE[p.id]] && !seen[p.id]);
  for (const p of opened) { const b = pins.find(([q]) => q === p)[1]; b.classList.add('fresh'); }
  if (opened.length || waiting) {
    for (const p of opened) seen[p.id] = 'open';
    if (waiting) seen[waiting.id] = 'told';
    save.store();
    const first = opened[0] || waiting;
    const names = opened.map(p => `<b>${esc(p.title)}</b>`);
    const what = opened.length
      ? `${names.length > 1 ? names.slice(0, -1).join(', ') + ' and ' + names.at(-1) : names[0]} ${names.length > 1 ? 'are' : 'is'} open to you now. ${esc(first.desc)}`
      : `You have passed ${esc(places(d).find(p => p.id === BASE[waiting.id]).title)}. There is more to learn: <b>${esc(waiting.title)}</b>. ${esc(waiting.lock)}`;
    const notice = el('div', { class: 'adv-notice', role: 'dialog', 'aria-label': opened.length ? 'An advanced class is open' : 'An advanced class is waiting', onclick: e => e.stopPropagation() },
      el('p', { class: 'an-kicker', text: opened.length ? 'Notice · from the Headmaster’s office' : 'Notice · for the ambitious' }),
      el('h2', { text: opened.length ? (opened.length > 1 ? 'Advanced classes unlocked' : 'Advanced class unlocked') : 'An advanced class awaits' }),
      el('p', { html: what }),
      el('div', { class: 'row' },
        el('button', { class: 'btn', 'data-wand': true, text: opened.length ? 'Take a look' : 'Show me on the map', onclick: () => { gone(); const b = pins.find(([q]) => q === first)[1]; open(first, b); } }),
        el('button', { class: 'btn ghost', 'data-wand': true, text: 'Later', onclick: () => { sfx.click(); gone(); } })));
    const gone = () => { notice.classList.add('going'); setTimeout(() => notice.remove(), 260); };
    const t = setTimeout(() => { if (ctx.alive) { stage.append(notice); sfx.chime(); } }, 1100);
    ctx.cleanups.push(() => clearTimeout(t));
  }

  const how = wand.mode === 'camera' ? 'Hold your wand over a seal' : 'Click a seal';
  stage.append(el('p', { class: 'grounds-tip', html: next ? `${how} to see what is there. ${next.id === 'hall' ? 'Tonight' : 'Your next lesson'}: <b>${esc(next.title)}</b>, in ${esc(next.where.replace(/^The /, 'the '))}.` : `${how} to see what is there.` }));
}

// Gold footprints wandering the paths between the places, a pair of feet at a time: each print
// glows in, lingers, and fades, the way ink does on an enchanted map. Several walkers at once, each
// choosing a new path at every place it reaches. With no paths (no map notes) or reduced motion, none.
function footsteps(stage, N, at, scale) {
  const cv = el('canvas', { class: 'footsteps', 'aria-hidden': 'true' });
  const g = cv.getContext('2d');
  const paths = (N && N.paths || []).filter(p => p.pts && p.pts.length > 1);
  const off = { resize() {}, tick() {} };
  if (!paths.length || still() || !g) return off;
  stage.append(cv);
  let dpr = 1;
  const resize = () => { dpr = Math.min(devicePixelRatio || 1, 2); cv.width = innerWidth * dpr; cv.height = innerHeight * dpr; };
  resize();
  // a path as a list of points with distances along it (in map units, x and y both 0..1 of the width)
  const asp = (N.size[1] / N.size[0]);
  const edges = [];
  for (const p of paths) {
    const mk = pts => { const d = [0]; for (let i = 1; i < pts.length; i++) d.push(d[i - 1] + Math.hypot(pts[i][0] - pts[i - 1][0], (pts[i][1] - pts[i - 1][1]) * asp)); return { pts, d, len: d.at(-1) }; };
    edges.push({ from: p.from, to: p.to, ...mk(p.pts) }, { from: p.to, to: p.from, ...mk([...p.pts].reverse()) });
  }
  const fromHere = id => edges.filter(e => e.from === id);
  const STEP = N.step && N.step.length ? N.step : [[0, 9], [1, 16]];
  const BIG = 7.5;      // the map is at life size, where a foot is a few pixels: enchanted footprints are larger than life
  const footPx = y => BIG * footLen(y);
  const footLen = y => { // the length of a real foot at this height of the map, in map pixels
    for (let i = 1; i < STEP.length; i++) if (y <= STEP[i][0]) { const [y0, a] = STEP[i - 1], [y1, b] = STEP[i]; return a + (b - a) * (y - y0) / Math.max(1e-6, y1 - y0); }
    return STEP.at(-1)[1];
  };
  const sample = (e, s) => {
    let i = 1; while (i < e.d.length - 1 && e.d[i] < s) i++;
    const t = Math.max(0, Math.min(1, (s - e.d[i - 1]) / Math.max(1e-9, e.d[i] - e.d[i - 1]))), a = e.pts[i - 1], b = e.pts[i];
    return { x: a[0] + (b[0] - a[0]) * t, y: a[1] + (b[1] - a[1]) * t, dx: b[0] - a[0], dy: (b[1] - a[1]) };
  };
  const prints = [];
  const walker = () => {
    const e = edges[Math.floor(Math.random() * edges.length)];
    return { e, s: Math.random() * e.len * .6, foot: 0, t: Math.random() * 2, wait: Math.random() * 3, pace: .5 + Math.random() * .12 };
  };
  const walkers = [walker(), walker(), walker()];
  const LIFE = 4.2;
  return {
    resize,
    tick(dt) {
      const k = scale();
      for (const w of walkers) {
        if (w.wait > 0) { w.wait -= dt; continue; }
        w.t += dt;
        if (w.t < w.pace) continue;
        w.t = 0;
        const fp = footPx(sample(w.e, w.s).y);                  // stride ≈ 2.4 foot lengths, in map units
        w.s += fp * 2.4 / 2 / N.size[0];
        if (w.s >= w.e.len) {                                    // reached a place: pause, then choose a new way
          const on = fromHere(w.e.to).filter(e => e.to !== w.e.from);
          const pick = on.length ? on : fromHere(w.e.to);
          w.e = pick[Math.floor(Math.random() * pick.length)] || edges[0]; w.s = 0; w.wait = 1 + Math.random() * 2.5;
          continue;
        }
        const p = sample(w.e, w.s);
        w.foot ^= 1;
        prints.push({ x: p.x, y: p.y, a: Math.atan2(p.dy * N.size[1] / .62, p.dx * N.size[0]), side: w.foot ? 1 : -1, len: footPx(p.y), age: 0 });
      }
      g.setTransform(1, 0, 0, 1, 0, 0);
      g.clearRect(0, 0, cv.width, cv.height);
      for (let i = prints.length - 1; i >= 0; i--) {
        const f = prints[i];
        f.age += dt;
        if (f.age > LIFE) { prints.splice(i, 1); continue; }
        const o = f.age < .35 ? f.age / .35 : f.age > LIFE - 1.6 ? (LIFE - f.age) / 1.6 : 1;
        const [sx, sy] = at(f.x, f.y), L = Math.max(14, f.len * k);
        g.setTransform(dpr, 0, 0, dpr, 0, 0);
        g.translate(sx, sy);
        g.scale(1, .62);                                         // the ground is seen at a slant
        g.rotate(f.a + Math.PI / 2);
        g.translate(f.side * L * .22, 0);
        g.globalAlpha = o;
        const foot = () => { g.beginPath(); g.ellipse(0, -L * .16, L * .2, L * .3, 0, 0, Math.PI * 2); g.ellipse(0, L * .32, L * .14, L * .17, 0, 0, Math.PI * 2); };
        g.shadowColor = 'rgba(255, 170, 40, .95)'; g.shadowBlur = L * .9;                       // the glow round the ink
        g.fillStyle = '#e09a1c'; foot(); g.fill();
        g.shadowBlur = 0;
        g.lineWidth = Math.max(1, L * .07); g.strokeStyle = 'rgba(92, 46, 6, .85)'; g.stroke();   // a dark edge, so it shows on bright snow
        g.fillStyle = '#ffd772'; g.save(); g.scale(.62, .62); foot(); g.fill(); g.restore();      // a bright core
      }
      g.globalAlpha = 1;
    },
  };
}

export const scenes = { hub };
