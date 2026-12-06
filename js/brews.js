// What comes out of the old cauldron in the frozen passages, from whatever went into it.
//
// The pot keeps count: how many measures of each ingredient, and how many turns of the spoon each way. When it is
// bottled, it is judged here, in this order:
//   1. the mishaps: some mixes blow up (Ember Cinnamon and Winter Honey together) or freeze solid (too much
//      Frostmint with no Ember Cinnamon to warm it);
//   2. the discoveries: mixes no class teaches, found only by trying (Sugarplum Dust with Moondew makes a
//      Lanternlight Draught, which lights every torch in the passages);
//   3. the recipes from class (the book has them): the right measures of the right things and the right turns of
//      the spoon, in any order; a measure or a turn out still brews, a little weaker;
//   4. anything else: a grey sludge.
import { RECIPES } from './scenes-class.js';

// the potions you can find out for yourself (each, once found, is written into your book)
export const DISCOVERIES = {
  lantern: {
    name: 'Lanternlight Draught', color: '#ffd76a', mix: { glimmer: 1, moondew: 1 },
    does: 'Drink it and every cold torch in the passages catches at once.',
  },
  glowsap: {
    name: 'Glowsap Cordial', color: '#8fdc6a', mix: { bognettle: 2, sunpetal: 2 },
    does: 'Drink it and your own light burns bright again.',
  },
};

// the measures and turns a class recipe asks for
const need = rec => {
  const adds = {}; let cw = 0, ccw = 0;
  for (const s of rec.steps) {
    if (s.t === 'add') adds[s.ing] = (adds[s.ing] || 0) + s.n;
    if (s.t === 'stir') { if (s.dir > 0) cw += s.n; else ccw += s.n; }
  }
  return { adds, cw, ccw };
};
const same = (a, b) => { const k = new Set([...Object.keys(a), ...Object.keys(b)]); return [...k].every(i => (a[i] || 0) === (b[i] || 0)); };

// pot: { adds: { ing: measures }, cw, ccw } → what it makes
export function judge(pot) {
  const m = pot.adds, total = Object.values(m).reduce((a, b) => a + b, 0), stirs = pot.cw + pot.ccw;
  if (!total) return { kind: 'empty' };
  if ((m.emberroot || 0) >= 3 && (m.sunpetal || 0) >= 1) return { kind: 'boom' };
  if ((m.silverleaf || 0) >= 3 && !m.emberroot) return { kind: 'ice' };
  if (total > 9) return { kind: 'over' };
  for (const [id, D] of Object.entries(DISCOVERIES)) if (same(m, D.mix) && stirs > 0) return { kind: 'found', id };
  let best = null;
  for (const rec of RECIPES) {
    const n = need(rec);
    const ings = new Set([...Object.keys(n.adds), ...Object.keys(m)]);
    let off = 0, wrong = false;
    for (const i of ings) {
      const d = Math.abs((n.adds[i] || 0) - (m[i] || 0));
      if (!n.adds[i] || !m[i] || d > 1) { wrong = true; break; }
      off += d;
    }
    if (wrong) continue;
    const q = Math.round(100 - off * 18 - (Math.abs(n.cw - pot.cw) + Math.abs(n.ccw - pot.ccw)) * 9);
    if (q >= 55 && (!best || q > best.q)) best = { kind: 'recipe', id: rec.id, q };
  }
  return best || { kind: 'sludge' };
}
