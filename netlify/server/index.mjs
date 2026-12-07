// Emberwyck Academy's records office: a Netlify Server.
//
// One long-lived Node.js process that every player's game talks to. It keeps each student's
// standing (house, points and, once they choose to post it, their name and exam score) in memory,
// answers with the House Cup and the honours board, and holds a connection open to every game
// that is watching, so that the moment anyone wins or loses points the cup moves on every screen.
//
//   PUT /api/students/<id>   a student's standing: { house, points, [posted, name, score (GPA x100), grade] }
//   GET /api/board           { houses: [...], scores: [...] }
//   GET /api/live            the live feed: a WebSocket, or Server-Sent Events for plain requests.
//                            Each message is JSON: { board, here } on arrival, then
//                            { board, here, cheer: { house, n, by } } when points move,
//                            and { here } when players come and go.
//   PUT /api/saves/<id>      keep a student's whole saved game, for a student pass: { save: {...} }.
//                            Answers { pass, saved }: the pass is the code that picks the game up
//                            on another computer. Only sent by games whose player asked for a pass.
//   GET /api/saves/<id>      that saved game back: { save, saved }
//   GET /api/passes/<pass>   the saved game a pass leads to: { save, saved }
//   GET /api/duel            a live duel between two players (WebSocket only). ?house=<house>, and
//                            one of: nothing (open a room: { k: 'room', code }), ?room=<code> (join
//                            it), or ?quick=1 (duel whoever else is waiting). Once two are paired
//                            each is told { k: 'ready', rival: { house } }; from then on every move
//                            one makes is checked and passed to the other, and { k: 'gone' } says
//                            the rival has left.
//                            ?ai=easy|medium|hard|expert pairs the player with the Duelling Club's
//                            computer opponent instead (duelbot.mjs): Claude, thinking in this server.
//                            ?game=race is a live Galehoop race instead of a duel: paired only with
//                            other racers (rooms and quick alike), and both are told the same course
//                            ({ k: 'ready', rival: { house, seed } }); then each one's flight is passed on.
//
// Memory is the working copy; every change is also written to Netlify Blobs (store.mjs), because
// instances stop when the school is empty and a new one must pick up where the last left off.
import { createServer } from 'node:http';
import { createHash, randomInt } from 'node:crypto';
import { WebSocketServer } from 'ws';
import { onShutdown, onStart } from '@netlify/server';
import { openStore } from './store.mjs';
import { DuelBot, LEVELS, loadSpend } from './duelbot.mjs';

const HOUSES = ['emberhart', 'quillmoor', 'hearthwell', 'duskthorn'];
// Points the rest of the school has already earned, so the cup is a contest from the first lesson.
const REST_OF_SCHOOL = { emberhart: 120, quillmoor: 135, hearthwell: 110, duskthorn: 125 };
const STUDENT_URL = /^\/api\/students\/([a-f0-9-]{8,40})$/;
const SAVE_URL = /^\/api\/saves\/([a-f0-9-]{8,40})$/;
const PASS_URL = /^\/api\/passes\/([A-Za-z-]{8,14})$/;
const MAX_BODY = 4 * 1024, MAX_SAVE = 16 * 1024;
const MAX_STUDENTS = 20000;
const HOUR = 60 * 60 * 1000;
const WRITES_PER_STUDENT = 120, WRITES_PER_IP = 600;        // an hour
const SAVES_PER_STUDENT = 240, PASS_TRIES_PER_IP = 20;      // an hour
const MAX_SOCKETS = 180, MAX_STREAMS = 12;                   // an instance serves 32 requests at once; a stream holds one of them
const PING_EVERY = 25 * 1000;

// ---------- the records ----------
const students = new Map();                                 // id -> { house, points, posted, name, score, grade, t }
let store = null, ready = null, cached = null;

// Read the saved records once per instance. If that fails it is tried again on the next request,
// and nothing is written until it has worked, so a bad moment can never wipe the records.
function load() {
  if (!ready) {
    ready = (async () => {
      store = store || await openStore();
      const saved = await store.load();
      for (const [id, s] of Object.entries((saved && saved.students) || {})) {
        const ok = STUDENT_URL.test(`/api/students/${id}`) && clean(s);
        if (ok) students.set(id, { ...ok, t: Number(s.t) || 0 });
      }
      cached = null;
    })();
    ready.catch(e => { ready = null; console.error('The records could not be read:', e); });
  }
  return ready;
}

// One write at a time; changes that arrive while one is under way go out together in the next.
let writing = null, unsaved = false;
function persist() {
  unsaved = true;
  if (!writing) {
    writing = (async () => {
      while (unsaved) {
        unsaved = false;
        try { await store.save({ v: 1, students: Object.fromEntries(students) }); }
        catch (e) { unsaved = true; throw e; }
      }
    })().finally(() => { writing = null; });
  }
  return writing;
}

const whole = (v, lo, hi) => Math.max(lo, Math.min(hi, Math.round(v)));
const text = (v, max) => (typeof v === 'string' ? v.replace(/[\u0000-\u001f\u007f]/g, ' ').trim().slice(0, max) : '');

// Checks a standing sent by a game and keeps only what belongs in it. null: not a standing.
function clean(b) {
  if (!b || typeof b !== 'object' || Array.isArray(b)) return null;
  if (!HOUSES.includes(b.house) || typeof b.points !== 'number' || !Number.isFinite(b.points)) return null;
  const s = { house: b.house, points: whole(b.points, -500, 5000), posted: false, name: '', score: null, grade: '' };
  if (b.posted === true) {
    const name = text(b.name, 24);
    if (!name || typeof b.score !== 'number' || !Number.isFinite(b.score)) return null;
    Object.assign(s, { posted: true, name, score: whole(b.score, 0, 400), grade: text(b.grade, 20) });   // a grade point average, x100
  }
  return s;
}
const same = (a, b) => a.house === b.house && a.points === b.points && a.posted === b.posted && a.name === b.name && a.score === b.score && a.grade === b.grade;

// A student's id is also the key to their record, so it is never shown to other players. What
// goes out instead is a fingerprint of it, which a game can match against its own.
const publicId = id => createHash('sha256').update(id).digest('hex').slice(0, 16);

function board() {
  if (cached) return cached;
  const all = [...students.entries()];
  const houses = HOUSES.map(h => {
    const mine = all.filter(([, s]) => s.house === h), players = mine.reduce((n, [, s]) => n + s.points, 0);
    return { house: h, players, school: REST_OF_SCHOOL[h], points: players + REST_OF_SCHOOL[h], students: mine.length };
  });
  const scores = all.filter(([, s]) => s.posted)
    .sort((a, b) => b[1].score - a[1].score || a[1].t - b[1].t).slice(0, 20)
    .map(([id, s]) => ({ id: publicId(id), name: s.name, house: s.house, score: s.score, grade: s.grade }));
  return (cached = { houses, scores });
}

// ---------- not too fast ----------
const counts = new Map();                                   // "ip 1.2.3.4" / "st <id>" -> { n, since }
function allow(key, max) {
  const now = Date.now(), c = counts.get(key);
  if (!c || now - c.since > HOUR) { counts.set(key, { n: 1, since: now }); return true; }
  return ++c.n <= max;
}
setInterval(() => { const now = Date.now(); for (const [k, c] of counts) if (now - c.since > HOUR) counts.delete(k); }, 10 * 60 * 1000).unref();

// ---------- the live feed ----------
const sockets = new WebSocketServer({ noServer: true, maxPayload: 1024 });
const streams = new Set();                                  // open Server-Sent Events responses
const here = () => sockets.clients.size + streams.size;

function send(message) {
  const json = JSON.stringify(message);
  for (const ws of sockets.clients) if (ws.readyState === ws.OPEN) ws.send(json);
  for (const res of streams) res.write(`data: ${json}\n\n`);
}
// Players coming and going: say so once things settle, not once per arrival.
let hereT = null, hereTold = -1;
function tellHere() {
  if (hereT) return;
  hereT = setTimeout(() => { hereT = null; if (here() !== hereTold) { hereTold = here(); send({ here: hereTold }); } }, 1000);
  hereT.unref();
}

sockets.on('connection', ws => {
  ws.alive = true;
  ws.on('pong', () => { ws.alive = true; });
  ws.on('error', () => {});
  ws.on('close', tellHere);
  ws.send(JSON.stringify({ board: board(), here: here() }));
  tellHere();
});
// Keep quiet connections open, and let go of ones whose player has gone.
setInterval(() => {
  for (const ws of sockets.clients) { if (!ws.alive) { ws.terminate(); continue; } ws.alive = false; ws.ping(); }
  for (const res of streams) res.write(': still here\n\n');
}, PING_EVERY).unref();

function openStream(req, res) {
  if (streams.size >= MAX_STREAMS) { res.writeHead(503, { 'Retry-After': '30', 'Cache-Control': 'no-store' }); res.end(); return; }
  res.writeHead(200, { 'Content-Type': 'text/event-stream; charset=utf-8', 'Cache-Control': 'no-store', 'X-Accel-Buffering': 'no' });
  res.write(`retry: 3000\n\ndata: ${JSON.stringify({ board: board(), here: here() + 1 })}\n\n`);
  streams.add(res);
  req.on('close', () => { streams.delete(res); tellHere(); });
  tellHere();
}

// ---------- live duels ----------
// Two players and one room. The server pairs them, by a room code or with whoever else is waiting,
// and then carries each one's moves to the other. Nothing about a duel is kept: when either leaves,
// the room is gone.
const duels = new WebSocketServer({ noServer: true, maxPayload: 512 });
const rooms = new Map();                                    // room code -> the player waiting in it
const waiting = { duel: null, race: null };                // the player waiting for anyone, for each game
const MAX_DUELLISTS = 60, MAX_ROOMS = 24, MOVES_A_SECOND = 40, ROOM_WAIT = 10 * 60 * 1000;
const CODE_LETTERS = 'BCDFGHJKLMNPQRSTVWXZ';                // no vowels, so a code never spells anything
const ATTACKS = ['bolt', 'fire', 'rubble', 'dark', 'disarm', 'spark'];
const OUTCOMES = ['block', 'parried', 'disarmed', 'dark', 'dodged'];
const POTIONS = ['healing', 'focus', 'thunder'];
const MAX_AI = 24;                                          // computer duels at once
let bots = 0, spendLoaded = false;
const within = (v, lo, hi) => (typeof v === 'number' && Number.isFinite(v) ? Math.max(lo, Math.min(hi, v)) : null);
const tell = (ws, m) => { if (ws && ws.readyState === ws.OPEN) ws.send(JSON.stringify(m)); };

// A move sent by one duellist, reduced to what a move may hold. null: not a move.
function move(m, a = {}) {
  if (!m || typeof m !== 'object' || Array.isArray(m)) return null;
  switch (m.k) {
    case 'go': case 'again': case 'lost': return { k: m.k };
    case 'atk': return ATTACKS.includes(m.type) ? { k: 'atk', type: m.type, pow: m.pow === 2 ? 2 : 1 } : null;
    case 'res': return OUTCOMES.includes(m.r) ? { k: 'res', r: m.r } : null;
    case 'shield': case 'stagger': case 'lift': { const dur = within(m.dur, 0, m.k === 'lift' ? 2.5 : 5); return dur === null ? null : { k: m.k, dur }; }
    case 'potion': return POTIONS.includes(m.id) ? { k: 'potion', id: m.id } : null;
    case 'hp': { const hp = within(m.hp, 0, 100); return hp === null ? null : { k: 'hp', hp: Math.round(hp) }; }
    case 'dmg': { const n = within(m.n, 0, 60); return n === null ? null : { k: 'dmg', n: Math.round(n) }; }
    default: return a.game === 'race' ? raceMove(m) : null;
  }
}
// A Galehoop race: where each flyer is and how far down the course, what they carry, and their score.
function raceMove(m) {
  switch (m.k) {
    case 'fly': { const x = within(m.x, -12, 12), y = within(m.y, -2, 14), t = within(m.t, 0, 120), b = m.b ? 1 : 0;
      return x === null || y === null || t === null ? null : { k: 'fly', x: +x.toFixed(2), y: +y.toFixed(2), t: +t.toFixed(2), b }; }
    case 'carry': case 'score': case 'done': { const n = within(m.n, 0, 5000); return n === null ? null : { k: m.k, n: Math.round(n) }; }
    default: return null;
  }
}
function pair(a, b) {
  a.rival = b; b.rival = a;
  const seed = a.game === 'race' ? randomInt(1, 2 ** 31 - 1) : undefined;   // the same course for both racers
  tell(a, { k: 'ready', rival: { house: b.house, seed } });
  tell(b, { k: 'ready', rival: { house: a.house, seed } });
}
function newCode() {
  for (;;) {
    let c = '';
    for (let i = 0; i < 4; i++) c += CODE_LETTERS[Math.floor(Math.random() * CODE_LETTERS.length)];
    if (!rooms.has(c)) return c;
  }
}
const turnAway = (ws, why) => { tell(ws, { k: why }); ws.close(1000, why); };

duels.on('connection', (ws, req) => {
  const q = new URL(req.url, 'http://school').searchParams;
  Object.assign(ws, { alive: true, house: HOUSES.includes(q.get('house')) ? q.get('house') : null, game: q.get('game') === 'race' ? 'race' : 'duel', rival: null, room: null, opened: Date.now(), moves: 0, second: 0 });
  ws.on('pong', () => { ws.alive = true; });
  ws.on('error', () => {});
  ws.on('close', () => {
    if (waiting[ws.game] === ws) waiting[ws.game] = null;
    if (ws.room) rooms.delete(ws.room);
    if (ws.bot) { ws.bot.stop(); ws.bot = null; bots--; }
    const r = ws.rival;
    if (r) { ws.rival = r.rival = null; tell(r, { k: 'gone' }); }
  });
  ws.on('message', data => {
    const now = Date.now();
    if (now - ws.second >= 1000) { ws.second = now; ws.moves = 0; }
    if (++ws.moves > MOVES_A_SECOND || (!ws.rival && !ws.bot)) return;
    let m;
    try { m = move(JSON.parse(data.toString('utf8')), ws); } catch { return; }
    if (!m) return;
    if (ws.bot) ws.bot.hear(m); else tell(ws.rival, m);
  });

  // the Duelling Club's computer opponent: ready at once
  const level = ws.game === 'duel' ? q.get('ai') : null;
  if (level !== null) {
    if (!LEVELS[level]) return turnAway(ws, 'none');
    if (bots >= MAX_AI) return turnAway(ws, 'full');
    if (!spendLoaded) { spendLoaded = true; load().then(() => loadSpend(store)).catch(() => {}); }
    bots++;
    ws.bot = new DuelBot(level, m => tell(ws, m));
    tell(ws, { k: 'ready', rival: ws.bot.rival });
    return;
  }

  const code = (q.get('room') || '').toUpperCase().replace(/[^A-Z]/g, '').slice(0, 4);
  if (q.has('quick')) {
    const first = waiting[ws.game];
    if (first && first.readyState === first.OPEN) { waiting[ws.game] = null; pair(first, ws); }
    else { waiting[ws.game] = ws; tell(ws, { k: 'waiting' }); }
  } else if (q.has('room')) {
    const host = rooms.get(code);
    if (!host || host.readyState !== host.OPEN || host.game !== ws.game) return turnAway(ws, 'none');
    rooms.delete(code); host.room = null;
    pair(host, ws);
  } else {
    if (rooms.size >= MAX_ROOMS) return turnAway(ws, 'full');
    ws.room = newCode();
    rooms.set(ws.room, ws);
    tell(ws, { k: 'room', code: ws.room });
  }
});
// Keep duellists' connections open too, and close a room nobody has come to.
setInterval(() => {
  const now = Date.now();
  for (const ws of duels.clients) {
    if (!ws.alive) { ws.terminate(); continue; }
    if (!ws.rival && !ws.bot && now - ws.opened > ROOM_WAIT) { turnAway(ws, 'expired'); continue; }
    ws.alive = false; ws.ping();
  }
}, PING_EVERY).unref();

// ---------- requests ----------
function json(res, status, body) {
  const out = body === undefined ? '' : JSON.stringify(body);
  res.writeHead(status, { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store', 'Content-Length': Buffer.byteLength(out) });
  res.end(out);
}
function readBody(req, max = MAX_BODY) {
  return new Promise((resolve, reject) => {
    if (Number(req.headers['content-length']) > max) { reject(Object.assign(new Error('too big'), { status: 413 })); return; }
    const parts = [];
    let size = 0;
    req.on('data', c => { size += c.length; if (size > max) { reject(Object.assign(new Error('too big'), { status: 413 })); req.destroy(); } else parts.push(c); });
    req.on('end', () => resolve(Buffer.concat(parts).toString('utf8')));
    req.on('error', reject);
  });
}
const ipOf = req => req.socket.remoteAddress || 'unknown';

async function saveStanding(req, res, id) {
  if (!allow(`ip ${ipOf(req)}`, WRITES_PER_IP) || !allow(`st ${id}`, WRITES_PER_STUDENT)) return json(res, 429, { error: 'Too many saves. Try again in a while.' });
  let s;
  try { s = clean(JSON.parse(await readBody(req))); }
  catch (e) { return json(res, e.status || 400, { error: e.status === 413 ? 'That is too much to save.' : 'That is not a standing.' }); }
  if (!s) return json(res, 400, { error: 'That is not a standing.' });
  const had = students.get(id);
  if (had && same(had, s)) return json(res, 204);
  if (!had && students.size >= MAX_STUDENTS) return json(res, 503, { error: 'The register is full.' });
  students.set(id, { ...s, t: had && had.posted === s.posted && had.score === s.score ? had.t : Date.now() });
  cached = null;
  let kept = true;
  try { await persist(); } catch (e) { kept = false; console.error('The records could not be written:', e); }
  // the points this student just won or lost (all of them, the first time they are heard of)
  const n = s.points - (had && had.house === s.house ? had.points : 0);
  send({ board: board(), here: here(), ...(n ? { cheer: { house: s.house, n, by: publicId(id) } } : {}) });
  // not safely written: say so, and the game will send it again with its next save
  return kept ? json(res, 204) : json(res, 503, { error: 'The records could not be written just now.' });
}

// ---------- student passes ----------
// A player who asks for a student pass has their whole saved game kept here, under their id, and
// is given a pass: eight letters that lead to it. Typed into the game on another computer, the
// pass brings the game (and the id) across, and from then on both keep the one copy up to date.
// Each saved game and each pass is its own small record in the store.
const PASS_LETTERS = 'BCDFGHJKLMNPQRSTVWXZ';                // as for room codes: nothing that spells a word
const passOf = new Map();                                   // id -> pass, for students seen by this instance
const written = pass => `${pass.slice(0, 4)}-${pass.slice(4)}`;
async function newPass(id) {
  for (;;) {
    let pass = '';
    for (let i = 0; i < 8; i++) pass += PASS_LETTERS[randomInt(PASS_LETTERS.length)];
    if (await store.get(`pass/${pass}`)) continue;
    await store.set(`pass/${pass}`, { id });
    return pass;
  }
}
async function keepSave(req, res, id) {
  if (!allow(`ip ${ipOf(req)}`, WRITES_PER_IP) || !allow(`sv ${id}`, SAVES_PER_STUDENT)) return json(res, 429, { error: 'Too many saves. Try again in a while.' });
  let game;
  try { game = JSON.parse(await readBody(req, MAX_SAVE)).save; }
  catch (e) { return json(res, e.status || 400, { error: e.status === 413 ? 'That is too much to save.' : 'That is not a saved game.' }); }
  if (!game || typeof game !== 'object' || Array.isArray(game) || game.id !== id) return json(res, 400, { error: 'That is not a saved game.' });
  try {
    let pass = passOf.get(id);
    if (!pass) { const had = await store.get(`save/${id}`); pass = (had && had.pass) || await newPass(id); }
    const saved = Date.now();
    await store.set(`save/${id}`, { pass, saved, save: game });
    if (passOf.size > 5000) passOf.clear();
    passOf.set(id, pass);
    return json(res, 200, { pass: written(pass), saved });
  } catch (e) { console.error('A saved game could not be kept:', e); return json(res, 503, { error: 'The records could not be written just now.' }); }
}
async function giveSave(res, id) {
  try {
    const had = id && await store.get(`save/${id}`);
    return had && had.save ? json(res, 200, { save: had.save, saved: had.saved, pass: written(had.pass) }) : json(res, 404, { error: 'No saved game here.' });
  } catch (e) { console.error('A saved game could not be read:', e); return json(res, 503, { error: 'The records could not be read just now.' }); }
}
async function usePass(req, res, typed) {
  if (!allow(`pass ${ipOf(req)}`, PASS_TRIES_PER_IP)) return json(res, 429, { error: 'Too many tries. Wait a while, then check the pass and try again.' });
  const pass = typed.toUpperCase().replace(/[^A-Z]/g, '');
  if (pass.length !== 8) return json(res, 404, { error: 'No saved game here.' });
  let led = null;
  try { led = await store.get(`pass/${pass}`); } catch (e) { console.error('A pass could not be read:', e); return json(res, 503, { error: 'The records could not be read just now.' }); }
  return giveSave(res, led && STUDENT_URL.test(`/api/students/${led.id}`) ? led.id : null);
}

async function handle(req, res) {
  const { pathname } = new URL(req.url, 'http://school');
  if (!pathname.startsWith('/api/')) return json(res, 404, { error: 'Not found' });
  try { await load(); } catch { return json(res, 503, { error: 'The records office is not open yet. Try again in a moment.' }); }
  const student = STUDENT_URL.exec(pathname);
  if (req.method === 'GET' && pathname === '/api/board') return json(res, 200, board());
  if (req.method === 'GET' && pathname === '/api/live') return openStream(req, res);
  if (req.method === 'PUT' && student) return saveStanding(req, res, student[1]);
  const game = SAVE_URL.exec(pathname), pass = PASS_URL.exec(pathname);
  if (req.method === 'PUT' && game) return keepSave(req, res, game[1]);
  if (req.method === 'GET' && game) return giveSave(res, game[1]);
  if (req.method === 'GET' && pass) return usePass(req, res, pass[1]);
  if (req.method === 'GET' && pathname === '/api/duel') return json(res, 426, { error: 'Live duels need a WebSocket.' });
  return json(res, student || pathname === '/api/board' || pathname === '/api/live' ? 405 : 404, { error: 'Not found' });
}

const server = createServer((req, res) => {
  handle(req, res).catch(e => { console.error(e); if (!res.headersSent) json(res, 500, { error: 'Something went wrong.' }); else res.end(); });
});

server.on('upgrade', (req, socket, head) => {
  const { pathname } = new URL(req.url, 'http://school');
  const refuse = status => { socket.write(`HTTP/1.1 ${status}\r\nConnection: close\r\n\r\n`); socket.destroy(); };
  if (pathname === '/api/duel') {
    if (duels.clients.size >= MAX_DUELLISTS) return refuse('503 Service Unavailable');
    return duels.handleUpgrade(req, socket, head, ws => duels.emit('connection', ws, req));
  }
  if (pathname !== '/api/live') return refuse('404 Not Found');
  if (sockets.clients.size >= MAX_SOCKETS) return refuse('503 Service Unavailable');
  load().then(() => sockets.handleUpgrade(req, socket, head, ws => sockets.emit('connection', ws, req)), () => refuse('503 Service Unavailable'));
});

// On Netlify: read the records before the instance takes any traffic...
onStart(() => load());
// ...and when it is being replaced, send everyone to the next instance at once rather than
// holding them here (1012 = "the server is restarting"; the game reconnects straight away).
onShutdown(async ({ drained }) => {
  for (const ws of [...sockets.clients, ...duels.clients]) ws.close(1012, 'Server restarting');
  for (const res of streams) res.end();
  await drained;
  if (writing) await writing.catch(() => {});
});

// Netlify sends requests (and WebSocket upgrades) to the server this file exports; it must not
// call listen() itself. dev-server.mjs does the same on your own computer.
export default server;

// One instance holds every connection, so everybody sees the same cup. (The free plan runs one
// anyway; this keeps it so on plans that could run more.)
export const config = {
  path: '/api/*',
  scale: { max: 1 },
};
