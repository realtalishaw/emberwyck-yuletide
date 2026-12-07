// Your satchel: it goes everywhere with you (the button in the bottom corner, or I). It holds every potion you
// have bottled, with how many of each, and your spellbook. Before a duel you clip up to four flasks to your belt:
// only what is on the belt comes into the duel, and a potion drunk in any duel (class, club, practice, the
// finale) is gone for good. More are brewed at the Potions bench once the Potions class is passed.
//
// save.data.satchel  { potionId: count }   save.data.belt  [potionId, ...] (null: fill it for me)
// A save from before the satchel had no counts: it is given what its brews were good for (doses()), once.
//
//   inv()               the counts (made on first use)
//   belt()              { id: n } for a duel: what is clipped, no more than you have
//   addPotion(id, n)    into the satchel (no card); bottle() is the same with the potion card
//   usePotion(id)       one drunk in a duel: gone from the satchel and from the belt
//   learned(ctx, what)  the turning card for something new, which then flies into the satchel or the spellbook:
//                       { spell: id }, { potion: id, q, n } or { found: id } (a potion of your own, js/brews.js)
//   openSatchel()       the satchel, opened
import { el, save, doses } from './core.js';
import { sfx } from './sfx.js';
import { SPELLS, medallion } from './gestures.js';
import { POTIONS } from './duel.js';
import { flaskImg } from './flasks.js';
import { openBook, book as bookBus, bookOpen } from './spellbook.js';
import { DISCOVERIES } from './brews.js';

export const BELT = 4;
// what each potion does in a duel, for the stat card (duel.js drink() is where it happens)
export const STATS = {
  healing: { does: 'Mends you in a duel and puts out a burn.', power: '+40 health', time: 'At once', pips: 3 },
  focus: { does: 'Slows your opponent down: their spells come at half speed.', power: 'Half speed', time: '10 seconds', pips: 2 },
  thunder: { does: 'Every spell you cast hits twice as hard.', power: 'Double damage', time: '12 seconds', pips: 3 },
};

export function inv() {
  const d = save.data;
  if (!d.satchel || typeof d.satchel !== 'object' || Array.isArray(d.satchel)) {
    d.satchel = {};
    for (const id of Object.keys(POTIONS)) { const n = doses(id, true); if (n) d.satchel[id] = n; }
    if (Object.keys(d.satchel).length) save.store(); else save.write();   // (nothing to tell the records office about)
  }
  if (d.belt !== null && d.belt !== undefined && !Array.isArray(d.belt)) d.belt = null;
  return d.satchel;
}
export const total = () => Object.values(inv()).reduce((a, b) => a + (b > 0 ? b : 0), 0);

// the belt as it will be in a duel. Never set: one of each, then seconds, up to four.
export function beltList() {
  const s = { ...inv() }, d = save.data, out = [];
  if (Array.isArray(d.belt)) {
    for (const id of d.belt) if (s[id] > 0 && out.length < BELT) { out.push(id); s[id]--; }
    return out;
  }
  for (let round = 0; out.length < BELT && round < BELT; round++)
    for (const id of Object.keys(POTIONS)) if (s[id] > 0 && out.length < BELT) { out.push(id); s[id]--; }
  return out;
}
export function belt() {
  const c = {};
  for (const id of beltList()) c[id] = (c[id] || 0) + 1;
  return c;
}

export function addPotion(id, n = 1) {
  const s = inv();
  s[id] = (s[id] || 0) + n;
  save.store(); badge();
}
export function usePotion(id) {
  const s = inv(), d = save.data;
  if (!(s[id] > 0)) return;
  s[id]--;
  if (Array.isArray(d.belt)) { const i = d.belt.indexOf(id); if (i >= 0) d.belt.splice(i, 1); }
  save.store(); badge();
}

// ---------- the corner button ----------
const BAG = '<svg viewBox="0 0 64 64" aria-hidden="true"><path d="M23 19 C23 9 41 9 41 19" fill="none" stroke="#3b2210" stroke-width="4"/><path d="M10 25 Q10 19 16 19 L48 19 Q54 19 54 25 L56 52 Q56 58 50 58 L14 58 Q8 58 8 52 Z" fill="#8a5a30" stroke="#3b2210" stroke-width="2.5"/><path d="M9 25 Q32 40 55 25 L54 32 Q32 46 10 32 Z" fill="#6d4322" stroke="#3b2210" stroke-width="2"/><rect x="27" y="33" width="10" height="9" rx="2" fill="#e8c36a" stroke="#7a5a1c" stroke-width="1.5"/></svg>';
let btn = null, count = null;
// the scenes where it is not to hand: before you have it, and the frozen passages (which have a satchel of their own)
const AWAY = ['title', 'letter', 'schoollist', 'wardrobe', 'wandshop', 'journey', 'sorting', 'graduation', 'cup', 'pass', 'maze', 'mazebrew'];
export function satchelButton(scene) {
  if (!btn) {
    count = el('em', { class: 'sat-n' });
    btn = el('button', { id: 'btn-satchel', class: 'sat-btn', 'data-wand': true, title: 'Your satchel: your potions, your belt clip and your spellbook (I)', 'aria-label': 'Open your satchel (I)', onclick: () => openSatchel() },
      el('span', { class: 'sat-pic', html: BAG }), el('span', { class: 'sat-label', text: 'Satchel' }), count);
    document.body.append(btn);
    addEventListener('keydown', e => {
      if ((e.key !== 'i' && e.key !== 'I') || e.repeat || e.ctrlKey || e.metaKey || e.altKey || btn.hidden || openNow || bookOpen()) return;
      if (e.target?.closest?.('input, textarea, select, [contenteditable]')) return;
      e.preventDefault(); openSatchel();
    });
    inv();
  }
  if (openNow) openNow();
  btn.hidden = !save.data.house || AWAY.includes(scene) || document.body.classList.contains('replay') && scene === 'title';
  badge();
}
function badge() { if (count) { const n = total(); count.textContent = n ? String(n) : ''; count.hidden = !n; } }

// ---------- the satchel, opened ----------
let openNow = null;
export const satchelOpen = () => !!openNow;
export function openSatchel() {
  if (openNow) { openNow(); return Promise.resolve(); }
  return new Promise(resolve => {
    const d = save.data, duelling = !!document.querySelector('#ui .duel');
    if (!duelling && !Array.isArray(d.belt)) d.belt = beltList();      // from now on the belt is yours to set
    const body = el('div', { class: 'sat-body' });
    const panel = el('div', { class: 'sat-wrap', role: 'dialog', 'aria-modal': 'true', 'aria-label': 'Your satchel' },
      el('div', { class: 'sat-panel panel parchment' },
        el('div', { class: 'sat-head' }, el('span', { class: 'sat-icon', html: BAG }), el('h2', { text: 'Your satchel' }),
          el('button', { class: 'btn ghost small sat-close', 'data-wand': true, text: 'Close (I)', onclick: () => close() })),
        body));
    function draw() {
      const s = inv(), on = beltList(), left = { ...s };
      for (const id of on) left[id]--;
      const have = Object.keys(POTIONS).filter(id => s[id] > 0);
      const slots = [];
      for (let i = 0; i < BELT; i++) {
        const id = on[i];
        slots.push(id ? el('button', { class: 'sat-slot full', 'data-wand': true, disabled: duelling, title: duelling ? POTIONS[id].name : `Unclip the ${POTIONS[id].name}`, style: `--c:${POTIONS[id].color}`, onclick: () => { d.belt.splice(d.belt.indexOf(id), 1); save.store(); sfx.click(); draw(); } },
          el('span', { class: 'sat-flask', html: flaskImg(id, 44) }), el('span', { class: 'potion-name', text: POTIONS[id].name }))
          : el('div', { class: 'sat-slot empty', text: 'empty' }));
      }
      const cards = have.length ? have.map(id => {
        const st = STATS[id] || {}, can = !duelling && left[id] > 0 && on.length < BELT;
        return el('div', { class: 'sat-potion', style: `--c:${POTIONS[id].color}` },
          el('span', { class: 'sat-flask', html: flaskImg(id, 64) }),
          el('div', { class: 'sat-txt' },
            el('h3', {}, el('span', { text: POTIONS[id].name }), el('b', { class: 'sat-count', text: '×' + s[id] })),
            el('p', { text: st.does || POTIONS[id].does }),
            el('p', { class: 'fine', text: `${st.power || ''}${st.time ? ' · ' + st.time : ''} · key ${POTIONS[id].key} in a duel` })),
          duelling ? null : el('button', { class: 'btn small', 'data-wand': true, disabled: !can, text: left[id] > 0 ? 'Clip to belt' : 'All on the belt', onclick: () => { d.belt.push(id); save.store(); sfx.click(); draw(); } }));
      }) : [el('p', { class: 'sat-none', text: d.done?.potions ? 'No potions left. Brew more at the Potions bench (the Potions seal on the grounds).' : 'No potions yet. Professor Nettlewort’s class, down in the dungeons, will fill it.' })];
      const own = Object.keys(DISCOVERIES).filter(id => s[id] > 0).map(id => el('div', { class: 'sat-potion own', style: `--c:${DISCOVERIES[id].color}` },
        el('span', { class: 'sat-flask', html: flaskImg(id, 64, { color: DISCOVERIES[id].color }) }),
        el('div', { class: 'sat-txt' }, el('h3', {}, el('span', { text: DISCOVERIES[id].name }), el('b', { class: 'sat-count', text: '×' + s[id] })),
          el('p', { text: DISCOVERIES[id].does }), el('p', { class: 'fine', text: 'Your own discovery · no use in a duel' }))));
      body.replaceChildren(
        el('h4', { text: 'Potions' }), el('div', { class: 'sat-list' }, cards, own),
        el('h4', { text: 'Belt clip' }),
        el('p', { class: 'fine', text: duelling ? 'Mid-duel: what is on your belt is what you have. Keys 1, 2 and 3 drink.' : 'Only what is clipped to your belt comes into a duel, and a potion you drink there is gone. Brew more at the Potions bench.' }),
        el('div', { class: 'sat-belt' }, slots),
        (d.spells || []).length ? el('div', { class: 'sat-foot' }, el('button', { class: 'btn ghost small', 'data-wand': true, text: 'Your spellbook (B)', onclick: () => { close(); openBook(); } })) : null);
    }
    const onKey = e => {
      if (bookOpen()) return;
      if (e.key === 'Escape' || ((e.key === 'i' || e.key === 'I') && !e.repeat)) { e.preventDefault(); close(); }
      e.stopPropagation();
    };
    function close() {
      if (!openNow) return;
      openNow = null; removeEventListener('keydown', onKey, true); panel.remove(); sfx.click();
      bookBus.dispatchEvent(new Event('close'));        // the duel (or the scene) that stood still for it carries on
      btn?.classList.remove('open'); badge(); resolve();
    }
    openNow = close;
    draw();
    document.body.append(panel);
    addEventListener('keydown', onKey, true);
    btn?.classList.add('open'); sfx.page();
    bookBus.dispatchEvent(new Event('open'));
  });
}

// ---------- something new: the turning card ----------
// It turns in, shows its face (a spell's shape, or a potion's stat card), then flies into where it is kept.
export function learned(ctx, what) {
  return new Promise(resolve => {
    const spell = what.spell && SPELLS[what.spell], pid = what.potion, P = pid && POTIONS[pid];
    const D = what.found && DISCOVERIES[what.found];
    if (!spell && !P && !D) return resolve();
    const st = STATS[pid] || {};
    const face = D
      ? el('div', { class: 'lc-face', style: `--c:${D.color}` },
        el('p', { class: 'lc-kind', text: what.first ? 'A potion of your own' : 'Bottled' }),
        el('div', { class: 'lc-flask', html: flaskImg(what.found, 112, { color: D.color }) }),
        el('h3', { text: D.name }),
        el('p', { class: 'lc-does', text: D.does }),
        el('p', { class: 'lc-say', text: what.first ? 'Found by you, and written into your book.' : '' }),
        el('p', { class: 'lc-into', text: '+1 into your satchel' }))
      : spell
      ? el('div', { class: 'lc-face' },
        el('p', { class: 'lc-kind', text: 'New charm' }),
        el('div', { class: 'lc-medal', html: medallion(what.spell, 118) }),
        el('h3', { text: spell.name }),
        el('p', { class: 'lc-does', text: spell.does || '' }),
        el('p', { class: 'lc-say', text: spell.say ? `say “${spell.say}”` : '' }),
        el('p', { class: 'lc-say', text: spell.hint || '' }),
        el('p', { class: 'lc-into', text: 'Into your spellbook' }))
      : el('div', { class: 'lc-face', style: `--c:${P.color}` },
        el('p', { class: 'lc-kind', text: what.label || (what.first === false ? 'Bottled' : 'New potion') }),
        el('div', { class: 'lc-flask', html: flaskImg(pid, 112) }),
        el('h3', { text: P.name }),
        el('p', { class: 'lc-does', text: st.does || P.does }),
        el('dl', { class: 'lc-stats' },
          el('dt', { text: 'Strength' }), el('dd', {}, el('span', { text: st.power || '' }), el('i', { class: 'lc-pips', html: '<b></b>'.repeat(st.pips || 2) })),
          el('dt', { text: 'Lasts' }), el('dd', { text: st.time || '' }),
          what.q != null ? el('dt', { text: 'Quality' }) : null, what.q != null ? el('dd', { text: what.q + '%' }) : null,
          el('dt', { text: 'In a duel' }), el('dd', { text: `Clip it to your belt · key ${P.key}` })),
        el('p', { class: 'lc-into', text: `+${what.n || 1} into your satchel` }));
    const card = el('div', { class: 'lc-card' + (spell ? ' spell' : ' potion'), style: D ? `--c:${D.color}` : P ? `--c:${P.color}` : '' }, el('div', { class: 'lc-back' }), face);
    const wrap = el('div', { class: 'lc-wrap', role: 'status', 'aria-live': 'polite', title: 'Click to put it away' }, card);
    document.body.append(wrap);
    sfx.chime();
    let gone = false;
    const away = () => {
      if (gone) return; gone = true;
      // into the spellbook button if it is showing, else the satchel (which carries the book)
      const bk = document.getElementById('btn-book'), sat = document.getElementById('btn-satchel');
      const to = spell && bk && !bk.hidden ? bk : sat && !sat.hidden ? sat : null;
      const r = card.getBoundingClientRect();
      if (to) {
        const t = to.getBoundingClientRect();
        const dx = t.left + t.width / 2 - (r.left + r.width / 2), dy = t.top + t.height / 2 - (r.top + r.height / 2);
        card.style.setProperty('--dx', dx + 'px'); card.style.setProperty('--dy', dy + 'px');
      }
      card.classList.remove('shown'); card.classList.add('away'); wrap.classList.add('away');
      setTimeout(() => {
        wrap.remove(); sfx.plop?.();
        if (to) { to.classList.remove('got'); void to.offsetWidth; to.classList.add('got'); setTimeout(() => to.classList.remove('got'), 900); }
        badge(); resolve();
      }, 720);
    };
    wrap.addEventListener('pointerdown', () => { if (card.classList.contains('shown')) away(); });
    setTimeout(() => card.classList.add('shown'), 950);
    setTimeout(away, what.hold ?? 3600);
    if (ctx) ctx.cleanups.push(() => { if (!gone) { gone = true; wrap.remove(); resolve(); } });
  });
}

// a finished brew: into the satchel, with its card
export async function bottle(ctx, id, q, { n = 1, first, label } = {}) {
  addPotion(id, n);
  await learned(ctx, { potion: id, q, n, first, label });
}
