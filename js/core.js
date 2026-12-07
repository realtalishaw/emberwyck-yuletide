// Small shared helpers + the save file.
export const $ = (s, r = document) => r.querySelector(s);

export function el(tag, props = {}, ...kids) {
  const e = document.createElement(tag);
  for (const [k, v] of Object.entries(props || {})) {
    if (v === false || v == null) continue;
    if (k === 'class') e.className = v;
    else if (k === 'html') e.innerHTML = v;
    else if (k === 'text') e.textContent = v;
    else if (k === 'style') e.style.cssText = v;
    else if (k.startsWith('on')) e.addEventListener(k.slice(2), v);
    else e.setAttribute(k, v === true ? '' : v);
  }
  for (const k of kids.flat()) if (k != null && k !== false) e.append(k);
  return e;
}

export const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
export const lerp = (a, b, t) => a + (b - a) * t;
export const rand = (a, b) => a + Math.random() * (b - a);
export const pick = arr => arr[Math.floor(Math.random() * arr.length)];
export const esc = s => String(s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

// The finale replay (?replay=finale, or the code YULEBALL typed as a student pass): a finished term,
// played from its own copy in this browser, that never reaches the records office.
export const REPLAY = new URLSearchParams(location.search).get('replay') === 'finale';
export const SAVE_KEY = 'emberwyck-save-v1';
const KEY = REPLAY ? 'emberwyck-replay-v1' : SAVE_KEY;
const newId = () => (crypto.randomUUID ? crypto.randomUUID() : Array.from(crypto.getRandomValues(new Uint8Array(16)), b => b.toString(16).padStart(2, '0')).join(''));
const fresh = () => ({
  id: newId(),         // which student this is, in the school's records (the database)
  name: '',
  wand: null,          // { wood, core, length, hex, spark, note }
  calib: null,         // { a, b, color } where the wand's end sits relative to the hand, and the wand's colour
  done: { letter: false, wand: false, charms: false, potions: false, dada: false, flying: false, exam: false },
  house: null,         // 'emberhart' | 'quillmoor' | 'hearthwell' | 'duskthorn', once sorted
  points: 0,           // house points this student has earned (it can go down)
  awards: {},          // class id -> the points already given for its best mark, so a retake only pays the difference
  log: [],             // the latest few changes to the points: { n, why }
  spells: [],
  brews: {},           // potion id -> best quality (0-100)
  master: {},          // potion id -> true once its advanced recipe has been brewed (an extra dose)
  grades: {},          // class id -> percentage
  club: { duels: 0, wins: 0, matches: 0, matchWins: 0, best: 0, live: 0, liveWins: 0 },
  exam: null,          // { score, grade, ... }
  posted: false,       // has the C.R.O.W. score been put on the leaderboard?
  pass: null,          // this student's pass ('KQTM-RVBD'), once they have asked for one
  saved: 0,            // when this game was last changed (ms), to tell which of two copies is newer
});

// Where is the game running? Published, it lives on Netlify; while it is being worked on it is run
// with `node dev-server.mjs` on this computer. Either way the same server stands behind it
// (netlify/server/index.mjs): the school's records office.
const HOST = location.hostname;
export const LOCAL = HOST === 'localhost' || HOST === '127.0.0.1' || HOST === '[::1]';

// ---------- the school's records ----------
// Every player's saved game is kept in their own browser. What goes to the records office is a
// student's "standing": their house and points and, once they graduate (unless they take it down),
// their name and that score. A player who asks for a student pass also has a copy of their whole
// game kept there, so that it can be picked up on another computer (see `records.pass`). The office adds everyone's up into the House Cup and the honours
// board, and tells every game that is watching the moment anything changes.
const HOUSE_IDS = ['emberhart', 'quillmoor', 'hearthwell', 'duskthorn'];
const SENT_KEY = 'emberwyck-sent-v2';
const whole = (v, lo, hi) => Math.max(lo, Math.min(hi, Math.round(+v || 0)));
const getJSON = path => fetch(path, { cache: 'no-store' }).then(r => (r.ok ? r.json() : null), () => null);

// A graduate (the C.R.O.W. passed, or the Longest Night seen through) goes up on the honours board by itself,
// unless they took themselves down: their grade point average over every mark of the year (see gpa, below).
export const graduated = d => !!(d && (d.exam || (d.finale && d.finale.done)));
export const onBoard = d => !!(graduated(d) && !d.unposted && d.name && String(d.name).trim());
// The year's marks: every class taken (and the C.R.O.W., for an old save that sat it), as percentages.
function yearMarks(d) {
  const marks = Object.values(d.grades || {}).map(Number).filter(n => n > 0);
  if (d.exam && +d.exam.pct > 0) marks.push(+d.exam.pct);
  return marks;
}
// The honours board ranks graduates by grade point average, on a 4.0 scale (100% is 4.0); the top is valedictorian.
export function gpa(d) {
  const m = yearMarks(d);
  return m.length ? Math.round(m.reduce((a, b) => a + b, 0) / m.length * 4) / 100 : 0;
}
export const gpaText = n => (Math.round(n * 100) / 100).toFixed(2);
export function yearGrade(d) {
  const m = yearMarks(d);
  return m.length ? gradeOf(m.reduce((a, b) => a + b, 0) / m.length) : 'Graduate';
}
export function postNote(d, click = () => {}) {
  const p = el('p', { class: 'fine noprint post-note' });
  const draw = () => {
    const up = onBoard(d);
    p.replaceChildren(
      document.createTextNode(up ? 'Your name, house and grade point average are on the honours board, where everyone who plays can see them. ' : 'You are not on the honours board. '),
      el('button', { class: 'linkish', 'data-wand': true, text: up ? 'Take me off the board' : 'Put me back on it', onclick: () => {
        click(); if (up) d.unposted = true; else delete d.unposted; save.store(); records.flush(); draw();
      } }));
  };
  draw();
  return p;
}
function standing(d) {
  const s = { house: d.house, points: whole(d.points, -500, 5000) };
  if (onBoard(d)) Object.assign(s, { posted: true, name: String(d.name).trim().slice(0, 24), score: whole(gpa(d) * 100, 0, 400), grade: String(yearGrade(d)).slice(0, 20) });
  return s;
}
async function push(d) {
  if (REPLAY || !HOUSE_IDS.includes(d.house)) return true;   // not sorted yet (or a replay): nothing for the cup
  const body = JSON.stringify(standing(d)), mark = `${d.id} ${body}`;
  let sent = null;
  try { sent = localStorage.getItem(SENT_KEY); } catch { /* fine */ }
  if (sent === mark) return true;                            // the records already say this
  const ok = await fetch(`/api/students/${d.id}`, { method: 'PUT', body, headers: { 'Content-Type': 'application/json' }, keepalive: true }).then(r => r.ok, () => false);
  if (ok) { try { localStorage.setItem(SENT_KEY, mark); } catch { /* fine */ } }
  return ok;
}

// A student's id is the key to their record, so the office never shows it to other players: it
// shows a fingerprint of it instead. This works out our own fingerprint, to spot ourselves.
const prints = new Map(), known = new Map();
function fingerprint(id) {
  if (!prints.has(id)) {
    const p = (crypto.subtle ? crypto.subtle.digest('SHA-256', new TextEncoder().encode(id)) : Promise.reject(new Error('no crypto')))
      .then(buf => Array.from(new Uint8Array(buf), b => b.toString(16).padStart(2, '0')).join('').slice(0, 16), () => null);
    prints.set(id, p);
    p.then(v => known.set(id, v));
  }
  return prints.get(id);
}
const isBoard = b => !!b && Array.isArray(b.houses) && Array.isArray(b.scores);
// In a board from the office, put our own id back on our own line, so the game can mark it.
const own = (b, print) => (print ? { ...b, scores: b.scores.map(s => (s.id === print ? { ...s, id: save.data.id } : s)) } : b);

// ----- the live feed: one connection, shared by everything on screen that is watching
const feed = { subs: new Set(), ws: null, es: null, pollT: 0, retryT: 0, hideT: 0, lingerT: 0, mode: 'ws', fails: 0, tries: 0, polls: 0, board: null, here: 0, watching: false };
function hear(m) {
  if (!m || typeof m !== 'object') return;
  const print = known.get(save.data.id) || null;
  if (isBoard(m.board)) feed.board = own(m.board, print);
  if (Number.isFinite(m.here)) feed.here = m.here;
  const c = m.cheer;
  const cheer = c && HOUSE_IDS.includes(c.house) && Number.isFinite(c.n) && Math.round(c.n) ? { house: c.house, n: Math.round(c.n), mine: !!print && c.by === print } : null;
  if (!feed.board) return;
  for (const fn of [...feed.subs]) { try { fn({ board: feed.board, cheer, here: feed.here }); } catch (e) { console.warn(e); } }
}
const hearText = t => { try { hear(JSON.parse(t)); } catch { /* not for us */ } };
function hangUp() {
  clearTimeout(feed.retryT); clearInterval(feed.pollT); feed.retryT = feed.pollT = 0;
  const { ws, es } = feed;
  feed.ws = feed.es = null;
  if (ws) { try { ws.close(); } catch { /* fine */ } }
  if (es) es.close();
}
function again(now) {
  clearTimeout(feed.retryT);
  feed.retryT = setTimeout(connect, now ? 0 : Math.min(15000, 1000 * 2 ** Math.min(feed.tries++, 4)) * (.7 + Math.random() * .6));
}
// A WebSocket if it can be had; if not, Server-Sent Events; if not even that, ask every half minute.
function connect() {
  hangUp();
  if ((!feed.subs.size && !feed.lingerT) || (document.hidden && !feed.hideT)) return;
  fingerprint(save.data.id);
  if (feed.mode === 'ws' && 'WebSocket' in window) {
    let opened = false;
    const ws = feed.ws = new WebSocket(`${location.protocol === 'https:' ? 'wss' : 'ws'}://${location.host}/api/live`);
    ws.onopen = () => { opened = true; feed.fails = feed.tries = 0; };
    ws.onmessage = e => { if (feed.ws === ws && typeof e.data === 'string') hearText(e.data); };
    ws.onclose = e => {
      if (feed.ws !== ws) return;
      feed.ws = null;
      if (!opened && ++feed.fails >= 2) { feed.mode = 'sse'; feed.fails = 0; again(true); } else again(e.code === 1012);   // 1012: the server is restarting
    };
  } else if (feed.mode !== 'poll' && 'EventSource' in window) {
    let opened = false;
    const es = feed.es = new EventSource('/api/live');
    es.onopen = () => { opened = true; feed.fails = feed.tries = 0; };
    es.onmessage = e => { if (feed.es === es) hearText(e.data); };
    es.onerror = () => {                                     // (once open, the browser reconnects by itself)
      if (feed.es !== es || (opened && es.readyState !== 2)) return;
      if (++feed.fails >= 2 || es.readyState === 2) { feed.mode = 'poll'; feed.fails = 0; connect(); }
    };
  } else {
    const ask = async () => {
      const b = await getJSON('/api/board');
      if (isBoard(b)) hear({ board: b });
      if (++feed.polls >= 10) { feed.polls = 0; feed.mode = 'ws'; connect(); }   // every so often, try for a live line again
    };
    feed.pollT = setInterval(ask, 30000);
    ask();
  }
}
// A game left in a background tab lets go of its connection after a minute, and picks it up again
// when it is looked at, so an idle tab does not keep the records office awake.
function watchTab() {
  if (feed.watching) return;
  feed.watching = true;
  document.addEventListener('visibilitychange', () => {
    clearTimeout(feed.hideT); feed.hideT = 0;
    if (document.hidden) feed.hideT = setTimeout(() => { feed.hideT = 0; hangUp(); }, 60000);
    else if (feed.subs.size && !feed.ws && !feed.es && !feed.pollT) { feed.tries = 0; connect(); }
  });
}

// ----- the student pass
// What travels with a pass is the game, not this computer's set-up: where the wand sits in the
// hand (calib) is measured again wherever the game is picked up.
const portable = d => { const { calib, ...game } = d; return game; };
let keepT = 0, keeping = Promise.resolve(true);
async function keep(d) {
  if (REPLAY) return false;
  const r = await fetch(`/api/saves/${d.id}`, { method: 'PUT', body: JSON.stringify({ save: portable(d) }), headers: { 'Content-Type': 'application/json' }, keepalive: true })
    .then(res => (res.ok ? res.json() : null), () => null);
  if (!r || typeof r.pass !== 'string') return false;
  if (save.data.id === d.id && save.data.pass !== r.pass) { save.data.pass = r.pass; save.write(); }
  return true;
}
const keepSoon = () => { clearTimeout(keepT); keepT = setTimeout(keepNow, 1500); };
function keepNow() {
  clearTimeout(keepT); keepT = 0;
  const d = save.data;
  keeping = keeping.then(() => keep(d));
  return keeping;
}
// Take a copy from the records office as this browser's game.
function takeCopy(r) {
  save.adopt({ ...r.save, pass: r.pass || r.save.pass || null, calib: save.data.calib });
  save.write();
}
addEventListener('pagehide', () => { if (keepT) keepNow(); });

// The copy of the save in this browser is what the game plays from; every change to the student's
// standing is also sent on to the records office.
let syncT = 0, syncing = Promise.resolve();
export const records = {
  shared: true,        // the records are shared by everyone who plays
  ok: null,            // did the last save reach the records? (null: nothing sent yet)
  // Send any waiting save now, and wait until it has landed.
  // (always: what was last sent is remembered, so nothing goes twice, and a send that failed is tried again)
  flush() {
    clearTimeout(syncT); syncT = 0;
    const d = save.data;
    if (d.name) syncing = syncing.then(() => push(d)).then(ok => { records.ok = ok; });
    return syncing;
  },
  // Saved games stay in each player's own browser, so there are none to list or pick up here.
  students() { return Promise.resolve(null); },
  student() { return Promise.resolve(null); },
  // { houses: [{ house, players, school, points, students }], scores: [{ id, name, house, score, grade }] }, or null
  async board() {
    const [b, print] = await Promise.all([getJSON('/api/board'), fingerprint(save.data.id)]);
    return isBoard(b) ? own(b, print) : null;
  },
  // Watch the House Cup as it happens. fn({ board, cheer, here }) is called with the standings as
  // they are now, then again whenever they change: `cheer` is { house, n, mine } when a student
  // has just won (or lost) n points, `mine` being true if it was this player; `here` is how many
  // players are in the school right now. Returns a function that stops the watching.
  // The student pass: a short code that picks this game up on another computer.
  pass: {
    get code() { return save.data.pass || null; },
    // Ask for a pass. From then on the records office keeps a copy of the game, brought up to date
    // as it is played. Resolves the pass, or null if the office could not be reached.
    async make() {
      save.data.saved = save.data.saved || Date.now();
      return (await keepNow()) ? save.data.pass : null;
    },
    // Pick up the game a pass leads to, in place of the one in this browser.
    // Resolves 'ok', 'none' (no such pass), 'wait' (too many tries) or 'down' (no answer).
    async use(typed) {
      const pass = String(typed).toUpperCase().replace(/[^A-Z]/g, '');
      if (pass.length !== 8) return 'none';
      if (pass === 'YULEBALL') { location.href = '/?replay=finale'; return new Promise(() => {}); }   // the finale replay
      const res = await fetch(`/api/passes/${pass}`, { cache: 'no-store' }).catch(() => null);
      if (!res) return 'down';
      if (res.status === 404) return 'none';
      if (res.status === 429) return 'wait';
      const r = res.ok ? await res.json().catch(() => null) : null;
      if (!r || !r.save || typeof r.save !== 'object') return 'down';
      clearTimeout(keepT); keepT = 0;
      takeCopy(r);
      return 'ok';
    },
    // If this game has a pass and it has been played somewhere else since, fetch that newer copy.
    // Resolves true if the game in this browser was replaced.
    async refresh() {
      const d = save.data;
      if (REPLAY || !d.pass || keepT) return false;
      const r = await getJSON(`/api/saves/${d.id}`);
      if (!r || !r.save || save.data.id !== d.id || !((r.save.saved || 0) > (save.data.saved || 0))) return false;
      takeCopy(r);
      return true;
    },
  },
  live(fn) {
    feed.subs.add(fn);
    watchTab();
    clearTimeout(feed.lingerT); feed.lingerT = 0;
    if (!feed.ws && !feed.es && !feed.pollT && !feed.retryT) { feed.tries = 0; connect(); }
    else if (feed.board) queueMicrotask(() => { if (feed.subs.has(fn)) fn({ board: feed.board, cheer: null, here: feed.here }); });
    // (the line is kept a few seconds after the last watcher leaves, so walking from one room to
    // the next does not mean hanging up and ringing again)
    return () => {
      feed.subs.delete(fn);
      if (!feed.subs.size && !feed.lingerT) feed.lingerT = setTimeout(() => { feed.lingerT = 0; if (!feed.subs.size) hangUp(); }, 5000);
    };
  },
};

export const save = {
  data: fresh(),
  adopt(d) {
    const f = fresh();
    this.data = Object.assign(f, d);
    this.data.done = Object.assign(fresh().done, d.done || {});
    this.data.club = Object.assign(fresh().club, d.club || {});
    for (const k of ['awards', 'brews', 'master', 'grades']) if (!this.data[k] || typeof this.data[k] !== 'object') this.data[k] = {};
    if (!Array.isArray(this.data.log)) this.data.log = [];
    if (!Array.isArray(this.data.spells)) this.data.spells = [];
    if (!/^[a-f0-9-]{8,40}$/.test(this.data.id || '')) this.data.id = f.id;
    if (!/^[A-Z]{4}-[A-Z]{4}$/.test(this.data.pass || '')) this.data.pass = null;
    this.data.saved = +this.data.saved || 0;
    this.data.points = Math.round(+this.data.points || 0);
    return this.data;
  },
  load() {
    try {
      const d = JSON.parse(localStorage.getItem(KEY));
      if (d) { const had = d.id; this.adopt(d); if (!had) this.store(); }
    } catch { /* fresh save */ }
    return this.data;
  },
  // Write the game to this browser, as it is.
  write() { try { localStorage.setItem(KEY, JSON.stringify(this.data)); } catch { /* private mode */ } },
  // The game has changed: write it, and send word to the records office.
  store() {
    this.data.saved = Date.now();
    this.write();
    if (this.data.pass) keepSoon();
    if (!this.data.name) return;
    clearTimeout(syncT);
    syncT = setTimeout(() => records.flush(), 500);
  },
  reset() { this.data = fresh(); this.store(); },
};

export const GRADES = [[90, 'Luminous'], [75, 'Exemplary'], [55, 'Able'], [0, 'Passable']];
export const gradeOf = pct => GRADES.find(g => pct >= g[0])[1];

// How many doses of a potion the player carries, based on how well it was brewed.
export const doses = (id, generous = true) => {
  const q = save.data.brews[id] || 0;
  if (!q) return 0;
  return (generous && q >= 85 ? 2 : 1) + (save.data.master && save.data.master[id] ? 1 : 0);
};
