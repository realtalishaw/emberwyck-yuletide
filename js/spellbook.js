// The spellbook: every spell the school teaches, and the four you keep to hand; and, on its second page, every
// potion taught in Potions, with its recipe.
// A spell you have learned shows its shape and what it does; one you have not shows only its name, locked.
// The four "to hand" ride along the bottom of every duel, shape and all, for quick reference.
// (Any spell you know can still be cast: the four are what you see at a glance.)
// A potion you have brewed in class shows what it does and its recipe, step by step, as Professor Nettlewort
// taught it; one you have not shows only its name, locked. It is the book you carry: it opens in the frozen
// passages too, where the old cauldron wants a recipe from it.
import { el, save } from './core.js';
import { SPELLS, medallion } from './gestures.js';
import { sfx } from './sfx.js';
import { POTIONS } from './duel.js';
import { RECIPES, stepHTML, ING } from './cauldron.js';
import { DISCOVERIES } from './brews.js';
import { flaskImg } from './flasks.js';

export const SLOTS = 4;
const LOCK = '<svg viewBox="0 0 24 24" width="30" height="30" aria-hidden="true"><path d="M7 10V7a5 5 0 0 1 10 0v3" fill="none" stroke="currentColor" stroke-width="2"/><rect x="4.5" y="10" width="15" height="11" rx="2" fill="currentColor"/></svg>';
// what goes to hand first, for a student who has never chosen
const PREFER = ['snowbolt', 'frostguard', 'hearthflare', 'driftaloft', 'unmitten', 'thawsplash', 'candelume', 'ribbonundo', 'stillstrike', 'rimebind', 'wrackthorn'];
const KIND = { charm: 'Charm', defence: 'Defence', duel: 'Duelling', advanced: 'Advanced charm' };

export const book = new EventTarget();          // 'open' and 'close', so a duel can pause while the book is read
let openNow = null;
export const bookOpen = () => !!openNow;

const known = () => new Set(save.data.spells || []);
// the potions you have brewed in class (a quality is kept for each)
export const brewsKnown = () => RECIPES.filter(r => (save.data.brews || {})[r.id] > 0).map(r => r.id);
// a line more on a potion, for what it is good for outside a duel
const MORE = { healing: 'Drunk hot, it keeps out the worst cold.' };
let lastTab = 'spells';

// The four spells to hand, among `allowed` (all you know, if not given). Gaps are filled from what you know.
export function loadout(allowed) {
  const ok = id => SPELLS[id] && known().has(id) && (!allowed || allowed.includes(id));
  const out = (Array.isArray(save.data.loadout) ? save.data.loadout : []).filter(ok).slice(0, SLOTS);
  for (const id of [...PREFER, ...Object.keys(SPELLS)]) { if (out.length >= SLOTS) break; if (ok(id) && !out.includes(id)) out.push(id); }
  if (allowed) for (const id of allowed) { if (out.length >= SLOTS) break; if (SPELLS[id] && !out.includes(id)) out.push(id); }
  return out;
}

// Open the book (at { tab: 'spells' } or 'potions'; at the page last read, if not said). Resolves when it is closed.
export function openBook({ tab = lastTab } = {}) {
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
          el('span', { class: 'sb-lock', html: LOCK }),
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
    // keys are the book's while it is open: nothing behind it walks, turns or drinks
    const onKey = e => {
      e.stopPropagation();
      if (e.key === 'Escape' || e.key === 'b' || e.key === 'B') { e.preventDefault(); close(); return; }
      if ((e.key === 'ArrowLeft' || e.key === 'ArrowRight') && e.target?.classList?.contains('sb-tab')) {
        e.preventDefault(); const t = lastTab === 'spells' ? 'potions' : 'spells'; sfx.page(); show(t); tabs[t].focus();
      }
    };
    const learnedN = Object.keys(SPELLS).filter(id => have.has(id)).length;
    // ---------- the potions page ----------
    const brewed = new Set(brewsKnown());
    const potionPage = el('div', { class: 'sb-potions' },
      el('p', { class: 'fine', text: 'Every potion you have brewed in class, how it is made, and how many you carry. Brew more at the Potions bench.' }),
      el('div', { class: 'sb-pgrid' }, ...RECIPES.map(rec => {
        const p = POTIONS[rec.id] || {}, c = p.color || '#' + rec.color.toString(16).padStart(6, '0');
        if (!brewed.has(rec.id)) return el('div', { class: 'sb-pcard locked', 'aria-label': `${rec.name}, not yet learned` },
          el('span', { class: 'sb-lock', html: LOCK }),
          el('div', { class: 'sb-ptext' }, el('b', { text: rec.name }), el('small', { text: 'Not yet learned' })));
        return el('article', { class: 'sb-pcard', style: `--c:${c}`, 'aria-label': rec.name },
          el('span', { class: 'sb-flask', html: flaskImg(rec.id, 96) }),
          el('div', { class: 'sb-ptext' },
            el('b', { text: rec.name }),
            el('small', { class: 'sb-carry', text: `×${(save.data.satchel || {})[rec.id] || 0} in your satchel` }),
            el('span', { class: 'sb-does', text: [p.does ? p.does + ', in a duel.' : rec.use, MORE[rec.id]].filter(Boolean).join(' ') }),
            el('ol', { class: 'sb-steps' }, ...rec.steps.map(st => el('li', { html: stepHTML(st) })))));
      })),
      // what you have found out for yourself at the old cauldron in the frozen passages
      ...(() => {
        const found = (save.data.discovered || []).filter(id => DISCOVERIES[id]);
        if (!found.length) return [];
        return [el('h3', { class: 'sb-sub', text: 'Found out for yourself' }), el('div', { class: 'sb-pgrid' }, ...found.map(id => {
          const D = DISCOVERIES[id];
          return el('article', { class: 'sb-pcard', style: `--c:${D.color}`, 'aria-label': D.name },
            el('span', { class: 'sb-flask', html: flaskImg(id, 96, { color: D.color }) }),
            el('div', { class: 'sb-ptext' }, el('b', { text: D.name }), el('span', { class: 'sb-does', text: D.does }),
              el('ol', { class: 'sb-steps' }, ...Object.entries(D.mix).map(([ing, n]) => el('li', { html: `Add <b>${n}</b> measure${n > 1 ? 's' : ''} of <b>${ING[ing].name}</b>` })), el('li', { text: 'Stir, either way' }))));
        }))];
      })());
    // ---------- the spells page ----------
    const spellPage = el('div', { class: 'sb-spells' },
      el('h3', { class: 'sb-sub', text: 'To hand' }),
      slotRow,
      el('p', { class: 'fine', text: 'Choose a slot, then a spell. Your four ride along the bottom of every duel.' }),
      status,
      grid);
    const count = el('span', { class: 'sb-count' });
    const tabs = {};
    function show(t) {
      lastTab = t;
      spellPage.hidden = t !== 'spells'; potionPage.hidden = t !== 'potions';
      for (const k in tabs) { tabs[k].setAttribute('aria-selected', String(k === t)); tabs[k].tabIndex = k === t ? 0 : -1; }
      count.textContent = t === 'spells' ? `${learnedN} of ${Object.keys(SPELLS).length} learned` : `${brewed.size} of ${RECIPES.length} learned`;
    }
    for (const [k, label] of [['spells', 'Spells'], ['potions', 'Potions']]) {
      tabs[k] = el('button', { class: 'sb-tab', role: 'tab', 'data-wand': true, text: label, onclick: () => { if (lastTab !== k) sfx.page(); show(k); } });
    }
    const panel = el('div', { class: 'sb-wrap', role: 'dialog', 'aria-modal': 'true', 'aria-label': 'Spellbook' },
      el('div', { class: 'panel parchment sb' },
        el('div', { class: 'sb-head' },
          el('h2', { text: 'Spellbook' }),
          count,
          el('button', { class: 'btn ghost sb-close', 'data-wand': true, text: 'Close', onclick: close })),
        el('div', { class: 'sb-tabs', role: 'tablist', 'aria-label': 'Pages' }, tabs.spells, tabs.potions),
        spellPage,
        potionPage));
    // a click on the page is not the start of a spell drawn behind it
    panel.addEventListener('mousedown', e => e.stopPropagation());
    show(tab === 'potions' ? 'potions' : 'spells');
    addEventListener('keydown', onKey, true);
    draw();
    document.body.append(panel);
    book.dispatchEvent(new Event('open'));
    panel.querySelector('.sb-close').focus();
  });
  return openNow;
}

// While the book is open, a scene that is not a duel stands still: its clock stops (ctx.paused: nothing that runs
// on the game loop moves, the wand casts nothing) and starts again when the book is closed. `when` says whether
// it may stop just now (a duel pauses itself).
export function holdWhileReading(ctx, when = () => true) {
  let held = false;
  const on = () => { if (when()) { held = true; ctx.paused = true; } };
  const off = () => { if (held) { held = false; ctx.paused = false; } };
  book.addEventListener('open', on); book.addEventListener('close', off);
  ctx.cleanups.push(() => { book.removeEventListener('open', on); book.removeEventListener('close', off); off(); });
}
