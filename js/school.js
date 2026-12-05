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

// A little shield in the house's colours, with its initial.
export function crestSVG(id, size = 54) {
  const h = HOUSES[id];
  if (!h) return '';
  return `<svg class="crest-svg" viewBox="0 0 100 110" width="${size}" aria-label="${h.name}"><path d="M50 4 92 18v38c0 26-18 42-42 50C26 98 8 82 8 56V18Z" fill="${h.dark}" stroke="${h.color}" stroke-width="5"/><path d="M50 14 82 25v31c0 20-13 33-32 40Z" fill="${h.color}" opacity=".28"/><text x="50" y="72" text-anchor="middle" font-family="Cinzel Decorative, Cinzel, serif" font-weight="700" font-size="50" fill="${h.color}">${h.name[0]}</text></svg>`;
}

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
