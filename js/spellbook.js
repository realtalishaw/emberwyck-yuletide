// The spellbook: every spell the school teaches, and the four you keep to hand.
// A spell you have learned shows its shape and what it does; one you have not shows only its name, locked.
// The four "to hand" ride along the bottom of every duel, shape and all, for quick reference.
// (Any spell you know can still be cast: the four are what you see at a glance.)
import { el, save } from './core.js';
import { SPELLS, medallion } from './gestures.js';
import { sfx } from './sfx.js';

export const SLOTS = 4;
// what goes to hand first, for a student who has never chosen
const PREFER = ['snowbolt', 'frostguard', 'hearthflare', 'driftaloft', 'unmitten', 'thawsplash', 'candelume', 'ribbonundo', 'stillstrike', 'rimebind', 'wrackthorn'];
const KIND = { charm: 'Charm', defence: 'Defence', duel: 'Duelling', advanced: 'Advanced charm' };

export const book = new EventTarget();          // 'open' and 'close', so a duel can pause while the book is read
let openNow = null;
export const bookOpen = () => !!openNow;

const known = () => new Set(save.data.spells || []);

// The four spells to hand, among `allowed` (all you know, if not given). Gaps are filled from what you know.
export function loadout(allowed) {
  const ok = id => SPELLS[id] && known().has(id) && (!allowed || allowed.includes(id));
  const out = (Array.isArray(save.data.loadout) ? save.data.loadout : []).filter(ok).slice(0, SLOTS);
  for (const id of [...PREFER, ...Object.keys(SPELLS)]) { if (out.length >= SLOTS) break; if (ok(id) && !out.includes(id)) out.push(id); }
  if (allowed) for (const id of allowed) { if (out.length >= SLOTS) break; if (SPELLS[id] && !out.includes(id)) out.push(id); }
  return out;
}

// Open the book. Resolves when it is closed.
export function openBook() {
  if (openNow) return openNow;
  openNow = new Promise(resolve => {
    const have = known();
    let slots = loadout();
    let sel = 0;
    const slotRow = el('div', { class: 'sb-slots', role: 'group', 'aria-label': 'Your four spells to hand' });
    const grid = el('div', { class: 'sb-grid' });
    const status = el('p', { class: 'sb-said', role: 'status' });
    function draw() {
      slotRow.replaceChildren(...Array.from({ length: SLOTS }, (_, i) => {
        const id = slots[i], sp = SPELLS[id];
        return el('button', {
          class: 'sb-slot' + (i === sel ? ' sel' : ''), 'aria-pressed': String(i === sel), 'data-wand': true,
          'aria-label': `Slot ${i + 1}: ${sp ? sp.name : 'empty'}${i === sel ? ', chosen' : ''}`,
          onclick: () => { sfx.click(); sel = i; draw(); status.textContent = `Now pick a spell for slot ${i + 1}.`; },
        }, el('span', { class: 'sb-num', text: String(i + 1) }), sp ? el('span', { class: 'sb-med', html: medallion(id, 58) }) : el('span', { class: 'sb-med empty' }), el('b', { text: sp ? sp.name : 'Empty' }));
      }));
      grid.replaceChildren(...Object.keys(SPELLS).map(id => {
        const sp = SPELLS[id], learned = have.has(id), on = slots.includes(id);
        if (!learned) return el('div', { class: 'sb-card locked', 'aria-label': `${sp.name}, not yet learned` },
          el('span', { class: 'sb-lock', html: '<svg viewBox="0 0 24 24" width="30" height="30" aria-hidden="true"><path d="M7 10V7a5 5 0 0 1 10 0v3" fill="none" stroke="currentColor" stroke-width="2"/><rect x="4.5" y="10" width="15" height="11" rx="2" fill="currentColor"/></svg>' }),
          el('b', { text: sp.name }), el('small', { text: 'Not yet learned' }));
        return el('button', {
          class: 'sb-card' + (on ? ' on' : ''), style: `--c:${sp.color}`, 'data-wand': true, 'aria-pressed': String(on),
          'aria-label': `${sp.name}. ${sp.does}${on ? ' To hand.' : ''}`,
          onclick: () => {
            sfx.click();
            const at = slots.indexOf(id);
            if (at >= 0 && at !== sel) slots[at] = slots[sel];          // swap places with what is there
            slots[sel] = id;
            slots = slots.filter(Boolean);
            save.data.loadout = slots.slice(0, SLOTS); save.store();
            status.textContent = `${sp.name} is in slot ${sel + 1}.`;
            sel = (sel + 1) % SLOTS;
            draw();
          },
        }, el('span', { class: 'sb-med', html: medallion(id, 64) }), el('b', { text: sp.name }), el('small', { text: KIND[sp.kind] || '' }), el('span', { class: 'sb-does', text: sp.does }));
      }));
    }
    const close = () => {
      sfx.click(); removeEventListener('keydown', onKey, true); panel.remove();
      openNow = null; book.dispatchEvent(new Event('close')); resolve();
    };
    const onKey = e => { if (e.key === 'Escape' || e.key === 'b' || e.key === 'B') { e.preventDefault(); e.stopPropagation(); close(); } };
    const learnedN = Object.keys(SPELLS).filter(id => have.has(id)).length;
    const panel = el('div', { class: 'sb-wrap', role: 'dialog', 'aria-modal': 'true', 'aria-label': 'Spellbook' },
      el('div', { class: 'panel parchment sb' },
        el('div', { class: 'sb-head' },
          el('h2', { text: 'Spellbook' }),
          el('span', { class: 'sb-count', text: `${learnedN} of ${Object.keys(SPELLS).length} learned` }),
          el('button', { class: 'btn ghost sb-close', 'data-wand': true, text: 'Close', onclick: close })),
        el('h3', { class: 'sb-sub', text: 'To hand' }),
        slotRow,
        el('p', { class: 'fine', text: 'Choose a slot, then a spell. Your four ride along the bottom of every duel.' }),
        status,
        grid));
    addEventListener('keydown', onKey, true);
    draw();
    document.body.append(panel);
    book.dispatchEvent(new Event('open'));
    panel.querySelector('.sb-close').focus();
  });
  return openNow;
}
