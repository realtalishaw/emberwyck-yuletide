// You, in a little gilt frame: the student you made in the fitting mirror, alive in the corner of a duel or the
// frozen passages. It casts when you cast, flinches when you are struck, raises a guard, drinks, and cheers
// (or falls) at the end.
import { el, save } from './core.js';
import { mirror, defaultLook } from './avatar.js';

const MOVES = {
  cast: { name: 'Spellcast_Shoot', once: true },
  raise: { name: 'Spellcast_Raise', once: true },
  block: { name: 'Block', once: true },
  hit: { name: 'Hit_A', once: true },
  drink: { name: 'Interact', once: true },
  cheer: { name: 'Cheer', once: true },
  win: { name: 'Cheer', once: true, then: 'Cheer' },
  lose: { name: 'Death_A', once: true, then: null },
};

// cameo({ cls }) → { el, react(kind), dispose() }; the frame shows at once and the figure fades in when it is ready
export function cameo({ cls = '' } = {}) {
  const canvas = el('canvas', { class: 'me-canvas', width: 240, height: 300 });
  const flash = el('i', { class: 'me-flash' });
  const root = el('div', { class: 'me-cameo ' + cls, 'aria-hidden': 'true' }, canvas, flash);
  let M = null, dead = false, lastCast = 0, down = false, waiting = null;
  mirror(canvas, save.data.look || defaultLook(), save.data.house || null, { turn: false, zoom: 1.45, plinth: false, yaw: .28 })
    .then(m => { if (dead) { m.dispose(); return; } M = m; root.classList.add('ready'); if (waiting) api.react(waiting); })
    .catch(e => console.warn('cameo', e));
  const api = {
    el: root,
    // a reaction asked for before the figure is ready: only the ones that last (a win, a fall) are kept for it
    react(kind) {
      if (dead) return;
      if (!M) { if (kind === 'win' || kind === 'lose') waiting = kind; return; }
      if (down && kind !== 'win') return;                 // once fallen, it stays down until the next fight
      const now = performance.now();
      if (kind === 'cast') { if (now - lastCast < 350) return; lastCast = now; }
      const m = MOVES[kind]; if (!m) return;
      if (kind === 'lose') down = true;
      M.fig.play(m.name, { once: m.once, fade: .12, then: 'then' in m ? m.then : 'Idle' });
      root.dataset.k = kind; flash.classList.remove('on'); void flash.offsetWidth; flash.classList.add('on');
    },
    reset() { down = false; M?.fig.play('Idle'); },
    dispose() { dead = true; M?.dispose(); root.remove(); },
  };
  return api;
}
