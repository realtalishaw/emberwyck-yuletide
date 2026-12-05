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

const KEY = 'emberwyck-save-v1';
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
  club: { duels: 0, wins: 0, matches: 0, matchWins: 0, best: 0 },
  exam: null,          // { score, grade, ... }
  posted: false,       // has the C.R.O.W. score been put on the leaderboard?
});

// Where is the game running? On this computer it is served by its own little server (server.py),
// which keeps the school's records in a database file. Published on the web there is no server of
// ours: the host keeps a shared list of records instead (see .herenow/data.json), and every
// player's saved game stays in their own browser.
const HOST = location.hostname;
export const LOCAL = (HOST === 'localhost' || HOST === '127.0.0.1' || HOST === '[::1]') && !new URLSearchParams(location.search).has('web');

const getJSON = path => fetch(path).then(r => (r.ok ? r.json() : null), () => null);

// ----- on the web: one shared list, "standings". Nothing in it is ever changed: each time a
// student's points move, a new line is added, and the newest line for each student is the one
// that counts. A student's name is only sent once they choose to post their score.
const STANDINGS = './.herenow/data/standings';
const SENT_KEY = 'emberwyck-sent-v1';
const HOUSE_IDS = ['emberhart', 'quillmoor', 'hearthwell', 'duskthorn'];
// Points the rest of the school has already earned, so the cup is a contest from the first lesson.
const REST_OF_SCHOOL = { emberhart: 120, quillmoor: 135, hearthwell: 110, duskthorn: 125 };
const whole = (v, lo, hi) => Math.max(lo, Math.min(hi, Math.round(+v || 0)));
function standing(d) {
  const s = { student: d.id, house: d.house, points: whole(d.points, -500, 5000) };
  if (d.posted && d.exam && d.name) Object.assign(s, { posted: true, name: String(d.name).slice(0, 24), score: whole(d.exam.score, 0, 5000), grade: String(d.exam.grade || '').slice(0, 20) });
  return s;
}
async function pushWeb(d) {
  if (!HOUSE_IDS.includes(d.house)) return true;             // not sorted yet: nothing for the cup
  const body = JSON.stringify(standing(d));
  let sent = null;
  try { sent = localStorage.getItem(SENT_KEY); } catch { /* fine */ }
  if (sent === body) return true;                            // the records already say this
  const ok = await fetch(STANDINGS, { method: 'POST', body, headers: { 'Content-Type': 'application/json', 'Idempotency-Key': newId() }, keepalive: true }).then(r => r.ok, () => false);
  if (ok) { try { localStorage.setItem(SENT_KEY, body); } catch { /* fine */ } }
  return ok;
}
async function boardWeb() {
  const latest = new Map();
  let cursor = '';
  for (let page = 0; page < 30; page++) {                    // newest first, a hundred at a time
    const r = await getJSON(`${STANDINGS}?limit=100${cursor ? `&cursor=${encodeURIComponent(cursor)}` : ''}`);
    if (!r || !Array.isArray(r.records)) { if (!page) return null; break; }
    for (const rec of r.records) {
      const s = rec && rec.data;
      if (s && typeof s.student === 'string' && HOUSE_IDS.includes(s.house) && !latest.has(s.student)) latest.set(s.student, s);
    }
    cursor = r.nextCursor;
    if (!cursor) break;
  }
  const all = [...latest.values()];
  const houses = HOUSE_IDS.map(h => {
    const mine = all.filter(s => s.house === h), players = mine.reduce((n, s) => n + whole(s.points, -500, 5000), 0);
    return { house: h, players, school: REST_OF_SCHOOL[h], points: players + REST_OF_SCHOOL[h], students: mine.length };
  });
  const scores = all.filter(s => s.posted === true && typeof s.name === 'string' && s.name.trim() && Number.isFinite(s.score))
    .map(s => ({ id: s.student, name: s.name.trim().slice(0, 24), house: s.house, score: whole(s.score, 0, 5000), grade: typeof s.grade === 'string' ? s.grade.slice(0, 20) : '' }))
    .sort((a, b) => b.score - a.score).slice(0, 20);
  return { houses, scores };
}

// ----- on this computer: the game's own server and its database
const pushLocal = d => fetch(`/api/students/${d.id}`, { method: 'PUT', body: JSON.stringify(d), headers: { 'Content-Type': 'application/json' }, keepalive: true })
  .then(r => r.ok, () => false);

// The copy of the save in this browser is what the game plays from; every change is also sent on
// to the school's records.
let syncT = 0, syncing = Promise.resolve();
const push = d => (LOCAL ? pushLocal(d) : pushWeb(d));
export const records = {
  shared: !LOCAL,      // are these records shared with everyone who plays (the published game)?
  ok: null,            // did the last save reach the records? (null: nothing sent yet)
  // Send any waiting save now, and wait until it has landed.
  flush() {
    if (syncT) { clearTimeout(syncT); syncT = 0; const d = save.data; if (d.name) syncing = syncing.then(() => push(d)).then(ok => { records.ok = ok; }); }
    return syncing;
  },
  // Saved students can only be listed and picked up again on this computer's own server.
  students() { return LOCAL ? getJSON('/api/students') : Promise.resolve(null); },
  student(id) { return LOCAL && /^[a-f0-9-]{8,40}$/.test(id) ? getJSON(`/api/students/${id}`) : Promise.resolve(null); },
  board() { return LOCAL ? getJSON('/api/board') : boardWeb(); },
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
  store() {
    try { localStorage.setItem(KEY, JSON.stringify(this.data)); } catch { /* private mode */ }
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
