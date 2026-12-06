// The four houses, and house points.
import { save, gradeOf } from './core.js';
import { banner } from './ui.js';
import { sfx } from './sfx.js';

export const HOUSES = {
  emberhart: { name: 'Emberhart', key: 'B', color: '#e2553f', dark: '#5a1410', beast: 'the fire-stag', trait: 'the bold of heart', motto: 'First through the door.' },
  quillmoor: { name: 'Quillmoor', key: 'W', color: '#5b93f0', dark: '#122a57', beast: 'the night-heron', trait: 'the curious of mind', motto: 'Ask the next question.' },
  hearthwell: { name: 'Hearthwell', key: 'K', color: '#e8b93e', dark: '#5a4108', beast: 'the hearth-hare', trait: 'the kind and steadfast', motto: 'Nobody left in the cold.' },
  duskthorn: { name: 'Duskthorn', key: 'C', color: '#a56be0', dark: '#2f1552', beast: 'the dusk-fox', trait: 'the sharp and resourceful', motto: 'There is always a way.' },
};
export const HOUSE_IDS = Object.keys(HOUSES);
export const houseOf = (d = save.data) => HOUSES[d.house] || null;

// The house's painted crest (media/art/crest-<house>.webp), `size` px wide.
export function crestSVG(id, size = 54) {
  const h = HOUSES[id];
  if (!h) return '';
  return `<img class="crest-svg crest-img" src="/media/art/crest-${id}.webp" width="${size}" height="${Math.round(size * 420 / 380)}" alt="${h.name} crest" decoding="async">`;
}
// The school's own crest, and its wax seal.
export const academyCrest = (size = 54) => `<img class="crest-img" src="/media/art/crest-academy.webp" width="${size}" height="${Math.round(size * 420 / 376)}" alt="Emberwyck Academy crest" decoding="async">`;
export const academySeal = (size = 60) => `<img class="seal-img" src="/media/art/seal-academy.webp" width="${size}" height="${size}" alt="" decoding="async">`;

// Give (or, with a negative number, take away) house points, and say so.
export function givePoints(n, why) {
  const d = save.data, h = houseOf(d);
  n = Math.round(n);
  if (!h || !n) return 0;
  d.points += n;
  d.log.unshift({ n, why });
  d.log.length = Math.min(d.log.length, 12);
  save.store();
  banner(n > 0 ? `✦ ${n} points to ${h.name} — ${why}` : `${-n} points from ${h.name} — ${why}`, 3200);
  if (n > 0) sfx.chime(); else sfx.fizz();
  return n;
}

// The points a mark is worth. A class only ever pays for the student's best mark in it, so sitting
// it again earns the difference and no more.
export function markPoints(pct, max = 50) {
  const share = pct >= 90 ? 1 : pct >= 75 ? .7 : pct >= 55 ? .4 : .2;
  return Math.round(max * share / 5) * 5;
}
export function classAward(id, pct, { max = 50, label = id, quiet = false } = {}) {
  const d = save.data;
  if (!houseOf(d)) return 0;
  const worth = markPoints(pct, max), had = d.awards[id] || 0;
  if (worth <= had) return 0;
  d.awards[id] = worth;
  if (quiet) { d.points += worth - had; save.store(); return worth - had; }
  return givePoints(worth - had, `${label}: ${gradeOf(pct)}`);
}

// What is each class called, and what is it worth? (Used when a student is sorted after already
// passing some classes, so earlier marks still count for the house.)
export const CLASS_WORTH = {
  charms: { label: 'Charms', max: 50 }, potions: { label: 'Potions', max: 50 }, dada: { label: 'Defence', max: 50 }, flying: { label: 'Flying', max: 50 },
  advCharms: { label: 'Advanced Charms', max: 60 }, advPotions: { label: 'Advanced Potions', max: 60 }, advDada: { label: 'Advanced Defence', max: 60 },
  exam: { label: 'the C.R.O.W.', max: 80 },
};
// Advanced classes open to students who earned this mark or better in the first-year class.
export const ADVANCED_MARK = 75;

// ---------- the four house trees ----------
// In the Great Hall each house has a tree, and every point a house wins lights it a little more.
// `lit` is 0..1 (how much of the tree is lit); the leading house's tree wears the gold star.
const TREE_LIGHTS = [[30, 22], [24, 31], [36, 33], [30, 41], [19, 46], [41, 47], [27, 54], [35, 60], [13, 64], [47, 65], [22, 67], [39, 69]];
export function treeSVG(id, lit = 0, { size = 54, star = false } = {}) {
  const h = HOUSES[id];
  if (!h) return '';
  const n = Math.max(0, Math.min(TREE_LIGHTS.length, Math.round(lit * TREE_LIGHTS.length)));
  const order = [0, 3, 6, 1, 7, 4, 2, 10, 5, 8, 11, 9];          // the order the lights come on
  const on = new Set(order.slice(0, n));
  const bulbs = TREE_LIGHTS.map(([x, y], i) => (on.has(i)
    ? `<circle cx="${x}" cy="${y}" r="5" fill="${h.color}" opacity=".28"/><circle class="bulb b${i % 3}" cx="${x}" cy="${y}" r="2.3" fill="${i % 4 === 3 ? '#fff3c4' : h.color}"/>`
    : `<circle cx="${x}" cy="${y}" r="1.6" fill="#ffffff" opacity=".14"/>`)).join('');
  return `<svg class="tree-svg" viewBox="0 0 60 84" width="${size}" aria-hidden="true">
<rect x="26.5" y="70" width="7" height="10" rx="1" fill="#5a3a22"/>
<path d="M30 34 57 72H3Z" fill="#134733"/><path d="M30 20 50 51H10Z" fill="#185a40"/><path d="M30 6 43 32H17Z" fill="#1f6d4c"/>
<path d="M30 6 36 18q-3-2-6 0t-6 0zM13 46q4-3 8 0t9 0 9 0 8 0l3 5H10zM7 66q5-3 9 0t9 0 10 0 9 0 9 0l4 6H3z" fill="#eef4ff" opacity=".9"/>
${bulbs}
<path d="M30 0l2 4.3 4.7.5-3.5 3.2 1 4.7L30 10.300l-4.200 2.400 1-4.700-3.500-3.200 4.700-.5z" fill="${star ? '#ffe08a' : 'none'}" stroke="${star ? '#fff6cf' : 'rgba(255,255,255,.35)'}" stroke-width=".8"${star ? ' class="tree-star"' : ''}/>
</svg>`;
}
// How lit each house's tree should be, from a board ({ houses: [{ house, points }] }): the leader's is fully lit.
export function treeLights(board) {
  const top = Math.max(1, ...board.houses.map(x => x.points));
  const lead = [...board.houses].sort((a, b) => b.points - a.points)[0];
  return Object.fromEntries(board.houses.map(x => [x.house, { lit: Math.max(.1, x.points / top), star: x.house === lead.house, points: x.points }]));
}
