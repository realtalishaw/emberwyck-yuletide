// The Duelling Club: a live duel against another player, wherever they are, or against the computer. The records office (the Netlify Server)
// pairs the two, by a room code or with whoever else is waiting, and carries each one's spells to
// the other. The duel itself is the one fought in class: see runDuel in duel.js.
import { el, save } from './core.js';
import { world } from './world.js';
import { wand } from './tracker.js';
import { sfx } from './sfx.js';
import { hudTitle, setBackdrop, banner, choice } from './ui.js';
import { runDuel, bow } from './duel.js';
import { satchel } from './scenes-class.js';
import { HOUSES, givePoints } from './school.js';

// Everyone duels with the same book, whatever they have learned so far: the shapes are drawn in it.
const BOOK = ['frostguard', 'snowbolt', 'hearthflare', 'thawsplash', 'candelume', 'driftaloft', 'unmitten'];
const RULES = { oppHP: 100, hints: true, reflect: false, shieldDur: 2.2, staggerDur: 3, dmg: { bolt: 14, fire: 10, rubble: 20 }, phases: [{ below: 1, gap: [0, 0] }] };
const WIN_POINTS = 15;

// The line to a rival. `state` goes opening → room | waiting → ready → gone.
//   send(move)      pass a move to the rival
//   onMove          set by the duel: called with each move the rival makes, and { k: 'gone' } if they leave
//   onState         called as the state changes: (state, why)
//   wait('go')      resolves true once the rival has said it too, false if they have gone
function openLine(query) {
  const waits = new Map();
  const qs = new URLSearchParams({ house: save.data.house || '', ...query });
  const ws = new WebSocket(`${location.protocol === 'https:' ? 'wss' : 'ws'}://${location.host}/api/duel?${qs}`);
  const line = {
    state: 'opening', why: '', code: null, rival: null, onMove: null, onState: null, seen: {},
    send(m) { if (ws.readyState === 1) ws.send(JSON.stringify(m)); },
    close() { gone(line.why || 'closed'); },
    wait(k) {
      if (line.seen[k]) { line.seen[k] = false; return Promise.resolve(true); }
      if (line.state === 'gone') return Promise.resolve(false);
      return new Promise(r => waits.set(k, r));
    },
  };
  const set = (state, why = '') => { line.state = state; line.why = why; if (line.onState) line.onState(state, why); };
  function gone(why) {
    if (line.state === 'gone') return;
    set('gone', why);
    for (const r of waits.values()) r(false);
    waits.clear();
    if (line.onMove) line.onMove({ k: 'gone' });
    try { ws.close(); } catch { /* already closed */ }
  }
  ws.onmessage = e => {
    let m;
    try { m = JSON.parse(e.data); } catch { return; }
    if (!m || typeof m !== 'object') return;
    switch (m.k) {
      case 'room': line.code = String(m.code || ''); set('room'); break;
      case 'waiting': set('waiting'); break;
      case 'ready': line.rival = m.rival || {}; set('ready'); break;
      case 'none': case 'full': case 'expired': gone(m.k); break;
      case 'gone': gone('left'); break;
      case 'go': case 'again':
        if (waits.has(m.k)) { waits.get(m.k)(true); waits.delete(m.k); } else line.seen[m.k] = true;
        break;
      default: if (line.onMove) line.onMove(m);
    }
  };
  ws.onerror = () => {};
  ws.onclose = () => gone(line.state === 'opening' ? 'unreachable' : 'closed');
  return line;
}

const WHY = {
  none: 'There is no room with that code. Check it with your rival.',
  full: 'Every duelling room is taken. Try again in a minute.',
  expired: 'Nobody came, so the room has closed.',
  left: 'Your rival has left the hall.',
  unreachable: 'The duelling hall could not be reached. Try again in a moment.',
  closed: 'The line to the duelling hall dropped. Try again.',
};

// Waits in the hall until a rival is found. Resolves the line, 'computer' (the player would rather
// duel the computer than wait), or null if the player gives up.
function meet(ctx, query) {
  return new Promise(res => {
    const line = openLine(query);
    const quick = !!query.quick, ai = query.ai;
    const head = el('h2', { text: ai ? 'Your opponent takes their place…' : quick ? 'Finding you a rival…' : 'Opening a room…' }), body = el('div', { class: 'panel-body' });
    const clock = el('span', { class: 'seek-clock', text: '0:00' });
    if (quick) body.replaceChildren(
      el('div', { class: 'seeking', 'aria-hidden': 'true' }, el('i'), el('i'), el('i')),
      el('p', { class: 'fine' }, el('i', { class: 'live-dot' }), 'Searching the school for another duellist · ', clock));
    const toBot = el('button', { class: 'btn', 'data-wand': true, text: 'Practise instead', onclick: () => { sfx.click(); done('computer'); } });
    const panel = el('div', { class: 'panel parchment center-panel versus-wait' }, head, body,
      el('div', { class: 'row' }, quick ? toBot : null, el('button', { class: 'btn ghost', 'data-wand': true, text: 'Cancel', onclick: () => { sfx.click(); done(null); } })));
    ctx.ui.append(panel);
    const t0 = performance.now();
    const tickT = quick ? setInterval(() => {
      const s = Math.floor((performance.now() - t0) / 1000);
      clock.textContent = `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`;
      if (s === 20) { head.textContent = 'Nobody free just now…'; toBot.classList.add('nudge'); }
    }, 500) : 0;
    let over = false;
    function done(v) {
      if (over) return;
      over = true;
      clearInterval(tickT);
      panel.remove(); line.onState = null;
      if (!v || v === 'computer') line.close();
      res(v);
    }
    line.onState = (state, why) => {
      if (state === 'room' && ai) {                 // an older records office that cannot field a clockwork duellist
        banner('Practice is not available on this server just now. Try again in a little while.', 3600); done(null);
      } else if (state === 'room') {
        head.textContent = 'Your duelling room';
        body.replaceChildren(
          el('p', { html: 'Tell your rival this code. They open the <b>Duelling Club</b>, then <b>Join a room</b>.' }),
          el('p', { class: 'room-code', 'aria-label': `Room code ${line.code.split('').join(' ')}`, text: line.code }),
          el('p', { class: 'fine', html: '<i class="live-dot"></i>Waiting for them to arrive…' }));
      } else if (state === 'ready') { sfx.chime(); done(line); }
      else if (state === 'gone') { banner(WHY[why] || WHY.closed, 3400); done(null); }
    };
    ctx.cleanups.push(() => done(null));
  });
}

// The four computer opponents: their names, and how hard they are.
const LEVELS = [
  { id: 'easy', pace: 2.3, name: 'Tinwhistle', label: 'Easy', text: 'Slow to answer, no potions.', points: 3 },
  { id: 'medium', pace: 1.7, name: 'Copperkettle', label: 'Medium', text: 'Steady, with a cocoa in its satchel.', points: 6 },
  { id: 'hard', pace: 1.25, name: 'Ironquill', label: 'Hard', text: 'Quick, punishes openings, two potions.', points: 10 },
  { id: 'expert', pace: 1, name: 'Grimfrost', label: 'Expert', text: 'The club champion. A full satchel.', points: 15 },
];
function pickLevel(ctx) {
  return new Promise(res => {
    const panel = el('div', { class: 'panel parchment center-panel versus-levels' },
      el('h2', { text: 'Practice' }),
      el('p', { class: 'fine', text: 'Duel a clockwork duellist that thinks for itself. Choose how hard, and you begin at once.' }),
      el('div', { class: 'level-grid' }, LEVELS.map(L => el('button', { class: `level-card lv-${L.id}`, 'data-wand': true, onclick: () => { sfx.click(); done(L); } },
        el('img', { class: 'lv-portrait', src: `/media/art/opponent-${L.id}.webp`, alt: '', decoding: 'async' }), el('span', { class: 'lv-tag', text: L.label }), el('b', { text: L.name }), el('span', { text: L.text }), el('small', { text: `Win: ${L.points} points` })))),
      el('div', { class: 'row' }, el('button', { class: 'btn ghost', 'data-wand': true, text: 'Back', onclick: () => { sfx.click(); done(null); } })));
    let over = false;
    function done(v) { if (over) return; over = true; panel.remove(); res(v); }
    ctx.ui.append(panel);
    ctx.cleanups.push(() => done(null));
  });
}

// Asks for a room code. Resolves it, or null.
function askCode(ctx) {
  return new Promise(res => {
    const input = el('input', { class: 'code-input', type: 'text', maxlength: 4, autocomplete: 'off', autocapitalize: 'characters', spellcheck: false, 'aria-label': 'Room code', placeholder: '····' });
    const join = el('button', { class: 'btn', 'data-wand': true, text: 'Join', disabled: true });
    const clean = () => { input.value = input.value.toUpperCase().replace(/[^A-Z]/g, '').slice(0, 4); join.disabled = input.value.length !== 4; };
    const panel = el('div', { class: 'panel parchment center-panel versus-wait' },
      el('h2', { text: 'Join a room' }),
      el('div', { class: 'panel-body' }, el('p', { text: 'Type the four letters your rival was given.' }), input),
      el('div', { class: 'row' }, join, el('button', { class: 'btn ghost', 'data-wand': true, text: 'Back', onclick: () => { sfx.click(); done(null); } })));
    let over = false;
    function done(v) { if (over) return; over = true; panel.remove(); res(v); }
    input.oninput = clean;
    input.onkeydown = e => { e.stopPropagation(); if (e.key === 'Enter' && !join.disabled) join.click(); };
    join.onclick = () => { sfx.click(); done(input.value); };
    ctx.ui.append(panel);
    ctx.cleanups.push(() => done(null));
    input.focus();
  });
}

function note(ctx, text) {
  const n = el('div', { class: 'versus-note', role: 'status', html: `<i class="live-dot"></i>${text}` });
  ctx.ui.append(n);
  return n;
}

// Duel after duel with the same rival (a student, or the computer), until one of them has had enough.
async function bouts(ctx, line) {
  const d = save.data, house = HOUSES[line.rival.house];
  const bot = LEVELS.find(L => L.id === line.rival.ai) || null;
  const who = bot ? bot.name : house ? `${house.name} rival` : 'rival';
  const points = bot ? bot.points : WIN_POINTS;
  if (!bot) banner(house ? `Your rival is from ${house.name}. Salute, bow — and begin.` : 'Your rival is here. Salute, bow — and begin.', 3200);
  for (;;) {
    const on = await bow(ctx, async () => {      // against the computer there is no salute: it just begins
      line.send({ k: 'go' });
      const n = note(ctx, bot ? `${bot.name} takes its place…` : 'Waiting for your rival to bow…');
      const there = await line.wait('go');
      n.remove();
      return there;
    }, { salute: !bot });
    if (!ctx.alive) return;
    if (!on) { banner(WHY.left, 3200); return; }
    const r = await runDuel(ctx, { ...RULES, oppName: bot ? `${bot.name} · ${bot.label}` : house ? `${house.name} rival` : 'Your rival', spells: BOOK, potions: satchel(true), net: line, rivalPace: bot ? bot.pace : 1 });
    if (!ctx.alive) return;
    if (r.won === null) return;                            // they left mid-duel, and the duel has said so
    if (bot) { d.club.bot = (d.club.bot || 0) + 1; if (r.won) d.club.botWins = (d.club.botWins || 0) + 1; }
    else { d.club.live++; if (r.won) d.club.liveWins++; }
    save.store();
    if (r.won) { sfx.fanfare(); givePoints(points, bot ? `beating ${bot.name} (${bot.label})` : 'winning a live duel'); }
    const i = await choice(ctx, {
      title: r.won ? 'Victory!' : 'Beaten — this time',
      html: `<p>${r.won ? `You out-duelled ${bot ? bot.name : `your ${who}`}. ${points} points to ${HOUSES[d.house].name}.` : `${bot ? bot.name : `Your ${who}`} had the better of that one. Nothing is lost but pride.`}</p>`,
      options: ['Rematch', 'Back to the club'],
    });
    if (!ctx.alive || i !== 0) return;
    line.send({ k: 'again' });
    const n = note(ctx, bot ? `${bot.name} winds itself up again…` : 'Asking your rival for another…');
    const again = await line.wait('again');
    n.remove();
    if (!ctx.alive) return;
    if (!again) { banner(WHY.left, 3200); return; }
  }
}

async function versus(ctx, p = {}) {
  setBackdrop(''); hudTitle(p.practice ? 'Practice Duels' : 'The Duelling Club');
  world.set('hall');
  let line = null;
  ctx.cleanups.push(() => { if (line) line.close(); });
  // Practice Duels sends you here for a clockwork duellist: choose how hard, duel, and back to the list
  if (p.practice) {
    for (;;) {
      const L = await pickLevel(ctx); if (!ctx.alive) return;
      if (!L) { ctx.go('duelclub'); return; }
      line = await meet(ctx, { ai: L.id }); if (!ctx.alive) return;
      if (!line || line === 'computer') { line = null; continue; }
      await bouts(ctx, line); if (!ctx.alive) return;
      line.close(); line = null;
    }
  }
  if (!('WebSocket' in window)) {
    await choice(ctx, { title: 'The club is shut', html: '<p>Duels need a browser that can hold a live connection, and this one cannot.</p>', options: ['Back to the grounds'] });
    ctx.go('hub'); return;
  }
  const d = save.data;
  for (;;) {
    const i = await choice(ctx, {
      title: 'Duelling Club',
      html: `<p>Duel another student, live, from wherever they are.</p>
${d.done.dada ? '<p class="fine">To practise against a classmate or a clockwork duellist, go to <b>Practice Duels</b> in the Courtyard.</p>' : '<p class="fine">New to duelling? Take <b>Defence</b> first.</p>'}
<p class="fine">A live win is ${WIN_POINTS} house points. Rivals see your house, never your name.</p>`,
      options: ['Find a duel', 'Open a room', 'Join a room'],
      cls: 'club-card',
    });
    if (!ctx.alive) return;
    let query = null;
    if (i === 2) { const code = await askCode(ctx); if (!ctx.alive) return; if (!code) continue; query = { room: code }; }
    else query = i === 0 ? { quick: 1 } : {};
    line = await meet(ctx, query);
    if (!ctx.alive) return;
    if (line === 'computer') {
      line = null;
      const L = await pickLevel(ctx); if (!ctx.alive) return; if (!L) continue;
      line = await meet(ctx, { ai: L.id });
      if (!ctx.alive) return;
    }
    if (!line) continue;
    await bouts(ctx, line);
    if (!ctx.alive) return;
    line.close(); line = null;
  }
}

export const scenes = { versus };
// the line to a rival, and asking for a room code, are shared with the live Galehoop race (scenes-extra.js)
export { openLine, askCode, WHY };
