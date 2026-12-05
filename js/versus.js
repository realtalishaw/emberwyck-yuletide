// A live duel against another player, wherever they are. The records office (the Netlify Server)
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

// Waits in the hall until a rival is found. Resolves the line, or null if the player gives up.
function meet(ctx, query) {
  return new Promise(res => {
    const line = openLine(query);
    const head = el('h2', { text: 'Opening the duelling hall…' }), body = el('div', { class: 'panel-body' });
    const panel = el('div', { class: 'panel parchment center-panel versus-wait' }, head, body,
      el('div', { class: 'row' }, el('button', { class: 'btn ghost', 'data-wand': true, text: 'Cancel', onclick: () => { sfx.click(); done(null); } })));
    ctx.ui.append(panel);
    let over = false;
    function done(v) {
      if (over) return;
      over = true;
      panel.remove(); line.onState = null;
      if (!v) line.close();
      res(v);
    }
    line.onState = (state, why) => {
      if (state === 'room') {
        head.textContent = 'Your duelling room';
        body.replaceChildren(
          el('p', { html: 'Tell your rival this code. They choose <b>Live Duel</b>, then <b>Join a room</b>, in their own Great Hall.' }),
          el('p', { class: 'room-code', 'aria-label': `Room code ${line.code.split('').join(' ')}`, text: line.code }),
          el('p', { class: 'fine', html: '<i class="live-dot"></i>Waiting for them to arrive…' }));
      } else if (state === 'waiting') {
        head.textContent = 'Looking for a rival…';
        body.replaceChildren(
          el('p', { text: 'You are the first one here. The next student who asks to duel anyone will be matched with you.' }),
          el('p', { class: 'fine', html: '<i class="live-dot"></i>Nobody about? Open a room instead, and send a friend the code.' }));
      } else if (state === 'ready') { sfx.chime(); done(line); }
      else if (state === 'gone') { banner(WHY[why] || WHY.closed, 3400); done(null); }
    };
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

// Duel after duel with the same rival, until one of them has had enough.
async function bouts(ctx, line) {
  const d = save.data, house = HOUSES[line.rival.house];
  const who = house ? `${house.name} rival` : 'rival';
  banner(house ? `Your rival is from ${house.name}. Salute, bow — and begin.` : 'Your rival is here. Salute, bow — and begin.', 3200);
  for (;;) {
    const on = await bow(ctx, async () => {
      line.send({ k: 'go' });
      const n = note(ctx, 'Waiting for your rival to bow…');
      const there = await line.wait('go');
      n.remove();
      return there;
    });
    if (!ctx.alive) return;
    if (!on) { banner(WHY.left, 3200); return; }
    const r = await runDuel(ctx, { ...RULES, oppName: house ? `${house.name} rival` : 'Your rival', spells: BOOK, potions: satchel(true), net: line });
    if (!ctx.alive) return;
    if (r.won === null) return;                            // they left mid-duel, and the duel has said so
    d.club.live++; if (r.won) d.club.liveWins++;
    save.store();
    if (r.won) { sfx.fanfare(); givePoints(WIN_POINTS, 'winning a live duel'); }
    const i = await choice(ctx, {
      title: r.won ? 'Victory!' : 'Beaten — this time',
      html: `<p>${r.won ? `You out-duelled your ${who}. ${WIN_POINTS} points to ${HOUSES[d.house].name}.` : `Your ${who} had the better of that one. Nothing is lost in a live duel but pride.`}</p><p class="fine">Live duels so far: ${d.club.liveWins} won of ${d.club.live}</p>`,
      options: ['Rematch', 'Leave the hall'],
    });
    if (!ctx.alive || i !== 0) return;
    line.send({ k: 'again' });
    const n = note(ctx, 'Asking your rival for another…');
    const again = await line.wait('again');
    n.remove();
    if (!ctx.alive) return;
    if (!again) { banner(WHY.left, 3200); return; }
  }
}

async function versus(ctx) {
  setBackdrop(''); hudTitle('Duelling Hall · Live');
  world.set('hall');
  let line = null;
  ctx.cleanups.push(() => { if (line) line.close(); });
  if (!('WebSocket' in window)) {
    await choice(ctx, { title: 'The hall is shut', html: '<p>Live duels need a browser that can hold a live connection, and this one cannot.</p>', options: ['Back to the Great Hall'] });
    ctx.go('hub'); return;
  }
  const how = wand.mode === 'camera' ? 'Draw a spell’s shape in the air and hold still to cast it.' : 'Hold the mouse button, draw a spell’s shape, and let go to cast it.';
  for (;;) {
    const i = await choice(ctx, {
      title: 'A live duel',
      html: `<p>Duel another student, wherever they are. ${how} The shapes are in the book along the bottom.</p>
<ul class="partners versus-rules">
<li><b>Snowbolt</b> — a bolt of snow. <i>They block it with Frostguard.</i></li>
<li><b>Hearthflare</b> — fire. <i>They douse it with Thawsplash.</i></li>
<li><b>Thawsplash</b> — puts their candles out. <i>They relight them with Candelume.</i></li>
<li><b>Driftaloft</b> — drops a stone on them. <i>They catch it with Driftaloft, and throw it back.</i></li>
<li>Block at the last moment, or answer with the right spell, and your rival is staggered. <b>Unmitten</b> then hits hardest of all.</li>
</ul>
<p class="fine">A win is ${WIN_POINTS} house points; a loss costs nothing. Your rival sees your house, never your name.</p>`,
      options: ['Duel anyone', 'Open a room', 'Join a room', 'Leave'],
      cls: 'wide',
    });
    if (!ctx.alive) return;
    if (i === 3) { ctx.go('hub'); return; }
    let code = null;
    if (i === 2) { code = await askCode(ctx); if (!ctx.alive) return; if (!code) continue; }
    line = await meet(ctx, i === 0 ? { quick: 1 } : i === 2 ? { room: code } : {});
    if (!ctx.alive) return;
    if (!line) continue;
    await bouts(ctx, line);
    if (!ctx.alive) return;
    line.close(); line = null;
  }
}

export const scenes = { versus };
