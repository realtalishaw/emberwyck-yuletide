// The fitting mirror: after the school list, the new student tries on the uniform and sees themself in the
// glass, and chooses how they look: skin, hair (its style and colour), eyes, which cut of the school uniform they
// wear (the robe over a jumper with a skirt, trousers or shorts), and whether the hat goes on. The robe and tie
// are charcoal and grey until the Sorting, when they take the house's colours.
// From the grounds, the Mirror button brings them back to change it.
//
// Laid out the way character creators in games are: the figure large in the glass; a row of picture tabs
// (skin, hair, eyes, clothes); under the open tab, one strip of pictures of you in each choice, scrolling
// sideways and never wrapping, and a strip of colours where the choice has them. Choosing the face, the glass
// moves in to your face; choosing clothes, it stands back to show all of you.
import { el, save } from './core.js';
import { fx } from './fx.js';
import { sfx } from './sfx.js';
import { setBackdrop, hudTitle } from './ui.js';
import { world } from './world.js';
import { HOUSES } from './school.js';
import { SKIN, HAIR, HAIR_NAMES, EYES, EYE_NAMES, STYLES, OUTFITS, defaultLook, randomLook, fixLook, mirror, preload, portrait } from './avatar.js';

const svg = (inner, vb = '0 0 48 48') => `<svg viewBox="${vb}" aria-hidden="true">${inner}</svg>`;
const ICON = {
  skin: svg('<circle cx="24" cy="25" r="15" fill="#f0c09a" stroke="currentColor" stroke-width="2.5"/><circle cx="18.5" cy="23" r="2" fill="currentColor"/><circle cx="29.5" cy="23" r="2" fill="currentColor"/><path d="M18 31 q6 5 12 0" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round"/>'),
  hair: svg('<circle cx="24" cy="27" r="13" fill="#f0c09a" stroke="currentColor" stroke-width="2.5"/><path d="M9 27 C8 12 20 7 26 8 C36 9 41 17 39 28 C35 21 30 18 22 19 C16 20 12 23 9 27 Z" fill="#7a4a2a" stroke="currentColor" stroke-width="2.5" stroke-linejoin="round"/>'),
  eyes: svg('<path d="M5 24 Q24 6 43 24 Q24 42 5 24 Z" fill="#fffaf0" stroke="currentColor" stroke-width="2.5"/><circle cx="24" cy="24" r="8" fill="#3f7a46"/><circle cx="24" cy="24" r="3.6" fill="#120a06"/><circle cx="21.2" cy="21.2" r="2" fill="#fff"/>'),
  clothes: svg('<path d="M17 7 L24 12 L31 7 L41 14 L37 22 L33 20 L35 42 L13 42 L15 20 L11 22 L7 14 Z" fill="#4a4a58" stroke="currentColor" stroke-width="2.5" stroke-linejoin="round"/><path d="M24 12 L24 42" stroke="#c9a24a" stroke-width="2"/>'),
};
const eyeSwatch = c => svg(`<path d="M3 20 Q30 -4 57 20 Q30 44 3 20 Z" fill="#fffaf0" stroke="#2a1a0e" stroke-width="2.5"/><circle cx="30" cy="20" r="11" fill="${c}"/><circle cx="30" cy="20" r="4.8" fill="#120a06"/><circle cx="26" cy="16" r="2.6" fill="#fff"/>`, '0 0 60 40');

async function wardrobe(ctx, p = {}) {
  const d = save.data;
  const back = p.back || 'wandshop';
  setBackdrop('night'); world.night(); hudTitle(back === 'hub' ? 'The Fitting Mirror' : 'Lantern Row · The Fitting Mirror');
  preload();
  const look = fixLook({ ...defaultLook(), ...(d.look || {}) });
  const house = d.house || null, H = house && HOUSES[house];

  const canvas = el('canvas', { class: 'mirror-canvas', 'aria-label': 'You, in the fitting mirror. Drag to turn round.' });
  const glass = el('div', { class: 'mirror-glass' }, canvas, el('div', { class: 'mirror-loading', text: 'The glass clears…' }));
  const frame = el('div', { class: 'mirror-frame' }, glass, el('p', { class: 'mirror-tip', text: 'Drag to turn round' }));

  // ---- a strip: one row that scrolls sideways, with arrows at its ends ----
  function strip(label, items, cls = '') {
    const track = el('div', { class: 'wd-track', role: 'radiogroup', 'aria-label': label }, items);
    const prev = el('button', { class: 'wd-arrow prev', 'data-wand': true, 'aria-label': 'Scroll back', html: '‹' });
    const next = el('button', { class: 'wd-arrow next', 'data-wand': true, 'aria-label': 'Scroll on', html: '›' });
    const box = el('div', { class: 'wd-strip ' + cls }, prev, track, next);
    const ends = () => {
      const max = track.scrollWidth - track.clientWidth;
      prev.classList.toggle('off', track.scrollLeft < 4); next.classList.toggle('off', track.scrollLeft > max - 4);
      box.classList.toggle('fits', max < 4);
    };
    prev.onclick = () => track.scrollBy({ left: -track.clientWidth * .75, behavior: 'smooth' });
    next.onclick = () => track.scrollBy({ left: track.clientWidth * .75, behavior: 'smooth' });
    track.addEventListener('scroll', ends, { passive: true });
    // a mouse wheel turned up and down scrolls the strip along
    track.addEventListener('wheel', e => { if (Math.abs(e.deltaY) > Math.abs(e.deltaX)) { track.scrollLeft += e.deltaY; e.preventDefault(); } }, { passive: false });
    box.ends = ends; box.track = track;
    return box;
  }
  // a picture of you in one choice
  const pic = (label, view, lookFor, pick, chosen) => {
    const img = el('img', { alt: '', draggable: 'false' });
    const b = el('button', { class: 'wd-pic ' + view, 'data-wand': true, role: 'radio', title: label, 'aria-label': label, onclick: () => pick() }, img);
    b.img = img; b.lookFor = lookFor; b.view = view; b.chosen = chosen;
    return b;
  };
  const dot = (label, html, style, pick, chosen) => {
    const b = el('button', { class: 'wd-dot', 'data-wand': true, role: 'radio', title: label, 'aria-label': label, style, html, onclick: () => pick() });
    b.chosen = chosen; return b;
  };

  // ---- the tabs and what each holds ----
  const TABS = [
    { id: 'skin', name: 'Skin', view: 'face', strips: () => [
      strip('Skin', SKIN.map((_, i) => pic(`Skin ${i + 1}`, 'face', () => ({ ...look, skin: i, hat: false }), () => set({ skin: i }), () => look.skin === i))),
    ] },
    { id: 'hair', name: 'Hair', view: 'face', strips: () => [
      strip('Hair', STYLES.map(s => pic(s.name, 'face', () => ({ ...look, style: s.id, hat: false }), () => set({ style: s.id, ...(s.id === 'hood' ? { hat: false } : {}) }), () => look.style === s.id))),
      strip('Hair colour', HAIR.map((c, i) => dot(HAIR_NAMES[i], '', `--c:${c}`, () => set({ hair: i }), () => look.hair === i)), 'colours'),
    ] },
    { id: 'eyes', name: 'Eyes', view: 'face', strips: () => [
      strip('Eyes', EYES.map((c, i) => dot(EYE_NAMES[i], eyeSwatch(c), '', () => set({ eyes: i }), () => look.eyes === i)), 'eyes'),
    ] },
    { id: 'clothes', name: 'Clothes', view: 'body', strips: () => [
      strip('Clothes', OUTFITS.map(o => pic(o.name, 'body', () => ({ ...look, outfit: o.id }), () => set({ outfit: o.id }), () => look.outfit === o.id))),
      strip('Hat', [true, false].map(on => pic(on ? 'Hat on' : 'No hat', 'face', () => ({ ...look, hat: on, style: look.style === 'hood' && on ? 'short' : look.style }),
        () => set(on && look.style === 'hood' ? { hat: true, style: 'short' } : { hat: on }), () => !!look.hat === on))),
    ] },
  ];
  let tab = TABS[0];
  const tabs = el('div', { class: 'wd-tabs', role: 'tablist', 'aria-label': 'What to change' },
    TABS.map(t => el('button', { class: 'wd-tab', 'data-wand': true, role: 'tab', 'data-id': t.id, title: t.name, 'aria-label': t.name, html: ICON[t.id], onclick: () => open(t) })));
  const tabName = el('h3', { class: 'wd-tabname' });
  const body = el('div', { class: 'wd-body' });
  const note = el('p', { class: 'wd-note' });
  const done = el('button', { class: 'btn', 'data-wand': true, text: back === 'hub' ? 'Done' : 'This is me' });
  const surprise = el('button', { class: 'btn ghost small wd-dice', 'data-wand': true, title: 'Surprise me', html: `${svg('<rect x="7" y="7" width="34" height="34" rx="7" fill="none" stroke="currentColor" stroke-width="3"/><circle cx="16" cy="16" r="3" fill="currentColor"/><circle cx="32" cy="16" r="3" fill="currentColor"/><circle cx="24" cy="24" r="3" fill="currentColor"/><circle cx="16" cy="32" r="3" fill="currentColor"/><circle cx="32" cy="32" r="3" fill="currentColor"/>')}`, 'aria-label': 'Surprise me' });
  const panel = el('div', { class: 'panel parchment wd-panel' },
    el('h2', { text: 'The Fitting Mirror' }),
    el('p', { class: 'wd-sub', text: back === 'hub' ? 'Change anything you like.' : 'Your uniform fits. Now, who is wearing it?' }),
    tabs, tabName, body, note,
    el('div', { class: 'row wd-buttons' }, surprise, done));
  const stage = el('div', { class: 'wardrobe' }, frame, panel);
  ctx.ui.append(stage);

  let strips = [];
  // the pictures in the open tab, retaken where the look they show has changed
  async function draw() {
    for (const s of strips) for (const b of s.track.children) {
      if (!b.lookFor) continue;
      const lk = b.lookFor(), k = JSON.stringify(lk);
      if (b.key === k) continue;
      b.key = k; b.classList.add('waiting');
      try {
        const url = await portrait(lk, house, b.view);
        if (!ctx.alive) return;
        if (b.key === k) { b.img.src = url; b.classList.remove('waiting'); }
      } catch (e) { console.warn('portrait', e); }
    }
  }
  function show() {
    tabs.querySelectorAll('.wd-tab').forEach(b => b.setAttribute('aria-selected', String(b.dataset.id === tab.id)));
    for (const s of strips) for (const b of s.track.children) if (b.chosen) b.setAttribute('aria-checked', String(b.chosen()));
    note.innerHTML = H ? `In <b style="color:${H.color}">${H.name}</b> colours.` : 'Charcoal for now: robe and tie take your house’s colours at the Sorting.';
    draw();
  }
  function open(t, quiet = false) {
    if (!quiet) sfx.click();
    tab = t; tabName.textContent = t.name;
    strips = t.strips(); body.replaceChildren(...strips); body.classList.toggle('one', strips.length === 1);
    show();
    requestAnimationFrame(() => strips.forEach(s => {
      s.ends();
      const on = [...s.track.children].find(b => b.getAttribute('aria-checked') === 'true');
      if (on) s.track.scrollLeft = on.offsetLeft - (s.track.clientWidth - on.offsetWidth) / 2;
    }));
    M && M.focus(t.view);
  }

  let M = null, busy = Promise.resolve();
  const set = change => {
    Object.assign(look, change); show(); sfx.click();
    busy = busy.then(async () => {
      if (!M || !ctx.alive) return;
      await M.fig.setLook({ ...look }, house);
      M.fig.play(Math.random() < .5 ? 'Cheer' : 'Interact', { once: true });
    });
  };
  surprise.onclick = () => set(randomLook());
  const finish = () => {
    d.look = { ...look }; save.store();
    sfx.success();
    M && M.focus('body');
    const r = canvas.getBoundingClientRect();
    fx.sparkle(r.left + r.width / 2, r.top + r.height * .45, { n: 50, speed: 240, life: 1.1, size: 2.4, grav: 30 });
    M && M.fig.play('Cheer', { once: true });
    setTimeout(() => ctx.alive && ctx.go(back), 900);
  };
  done.onclick = finish;
  open(TABS[0], true);
  const onResize = () => strips.forEach(s => s.ends());
  addEventListener('resize', onResize); ctx.cleanups.push(() => removeEventListener('resize', onResize));

  try {
    M = await mirror(canvas, { ...look }, house);
  } catch (e) {
    console.warn('mirror', e);
  }
  if (!ctx.alive) { M && M.dispose(); return; }
  glass.classList.add('ready');
  if (M) {
    ctx.cleanups.push(() => M.dispose());
    M.focus(tab.view);
    setTimeout(() => ctx.alive && M.fig.play('Spellcast_Raise', { once: true }), 500);
  }
}

export const scenes = { wardrobe };
