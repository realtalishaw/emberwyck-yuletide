// Boot, the frame loop, and moving between scenes.
import { $, el, save, LOCAL, records, REPLAY, SAVE_KEY } from './core.js';
import { SPELLS } from './gestures.js';
import { openBook } from './spellbook.js';
import { satchelButton } from './satchel.js';
import { HOUSES } from './school.js';
import { fx } from './fx.js';
import { world } from './world.js';
import * as tracker from './tracker.js';
import { wand } from './tracker.js';
import { sfx, voice, sound } from './sfx.js';
import { makeCtx, dwellTick, dwell, banner } from './ui.js';
import { scenes as intro, applyWand, switchPlay } from './scenes-intro.js';
import { scenes as arrival } from './arrival.js';
import { scenes as sorting } from './sorting.js';
import { scenes as classes } from './scenes-class.js';
import { scenes as extra } from './scenes-extra.js';
import { scenes as live } from './versus.js';
import { scenes as grounds } from './grounds.js';
import { scenes as finale } from './finale.js';
import { scenes as mazeScenes } from './maze.js';
import { scenes as wardrobeScenes } from './wardrobe.js';
import { scenes as treeScenes } from './tree-game.js';
import { scenes as bellScenes } from './bells-game.js';
import { scenes as benchScenes } from './bench.js';

const scenes = { ...intro, ...arrival, ...sorting, ...classes, ...extra, ...live, ...grounds, ...finale, ...mazeScenes, ...wardrobeScenes, ...treeScenes, ...bellScenes, ...benchScenes };
const params = new URLSearchParams(location.search);
let ctx = null, last = performance.now(), shownPlay = null;

async function go(name, p = {}) {
  if (ctx) { ctx.alive = false; for (const f of ctx.cleanups) { try { f(); } catch (e) { console.warn(e); } } }
  const fade = $('#fade');
  fade.classList.add('on');
  await new Promise(r => setTimeout(r, 360));
  fx.stroke = null; fx.parts.length = 0; fx.showCursor = true;
  document.body.classList.remove('is-dark');
  $('#btn-leave').hidden = !['charms', 'potions', 'dada', 'exam', 'flying', 'galehoop', 'hooprace', 'advCharms', 'advPotions', 'advDada', 'duelclub', 'versus', 'longnight', 'maze', 'mazebrew', 'dawn', 'tree', 'belltower', 'brewbench'].includes(name);
  $('#btn-leave').textContent = ['longnight', 'maze', 'mazebrew', 'dawn'].includes(name) ? 'Leave for now' : ['versus', 'duelclub', 'tree', 'belltower', 'hooprace'].includes(name) ? 'Leave' : 'Leave class';
  ctx = makeCtx(go);
  document.body.dataset.scene = name;
  // the spellbook is to hand on the grounds, in every duel and down in the frozen passages, once there is a spell in it
  $('#btn-book').hidden = !(save.data.spells || []).length || !['hub', 'dada', 'exam', 'advDada', 'duelclub', 'versus', 'maze', 'mazebrew'].includes(name);
  $('#btn-book').disabled = false;
  satchelButton(name);                       // your satchel, to hand everywhere once you are sorted (js/satchel.js)
  fade.classList.remove('on');
  Promise.resolve().then(() => scenes[name](ctx, p)).catch(e => console.error(e));
}

function frame(now) {
  const dt = Math.min(.05, (now - last) / 1000);
  last = now;
  tracker.tick(now);
  voice.tick(now);
  dwellTick(dt);
  if (ctx && !ctx.paused) for (const f of [...ctx.updaters]) f(dt, now / 1000);      // paused: the book is open (spellbook.js)
  world.render(dt, now / 1000, wand);
  fx.frame(dt, wand, ctx ? ctx.drawers : []);
  // the little camera picture is only there while the camera is on
  const box = $('#cam-box'), camOn = wand.mode === 'camera';
  if (box.hidden === camOn) box.hidden = !camOn;
  if (camOn) {
    tracker.drawOverlay($('#cam-overlay'));
    box.classList.toggle('lost', !wand.visible);
    $('#cam-status').textContent = wand.visible ? '' : wand.style === 'finger' ? 'Hand not in view' : 'Wand not in view';
  }
  // the "Play with" chip appears once the game is under way, and always says how it is being played
  const now_ = wand.mode === 'none' ? null : wand.play;
  if (now_ !== shownPlay) {
    shownPlay = now_;
    $('#play-pick').hidden = !now_;
    if (now_) $('#btn-play').textContent = `Play with: ${now_}`;
    for (const b of $('#play-menu').children) b.setAttribute('aria-checked', String(b.dataset.way === now_));
    document.body.dataset.play = now_ || '';
  }
  requestAnimationFrame(frame);
}

// The finale replay: this student (name, house and wand, from the game in this browser if there is one),
// with every class finished and every spell and potion to hand, standing at the door of the Yuletide Ball.
// It is made afresh each time the replay is opened, and nothing in it is sent to the records office.
function replay() {
  let real = null;
  try { real = JSON.parse(localStorage.getItem(SAVE_KEY)); } catch { /* none */ }
  const r = real && typeof real === 'object' ? real : {};
  save.reset();
  const d = save.data;
  Object.assign(d, {
    name: r.name || 'Apprentice', house: r.house || 'emberhart', calib: r.calib || null,
    wand: r.wand || { wood: 'Hawthorn', hex: 0x7a4a2c, note: 'a wood that favours the bold of heart', core: 'midwinter starlight', spark: '#ffe08a', length: '11½' },
    spells: Object.keys(SPELLS), brews: { healing: 95, focus: 90, thunder: 95 }, master: { healing: true, focus: true, thunder: true },
    grades: { charms: 92, potions: 90, dada: 91, flying: 88, exam: 90, advCharms: 90, advPotions: 90, advDada: 90 },
    points: r.points || 0, finale: {},
  });
  for (const k of Object.keys(d.done)) d.done[k] = true;
  d.done.ball = false;
  save.write();
  document.body.classList.add('replay');
  $('#hud-right').prepend(el('a', { class: 'chip-btn replay-chip', href: '/', title: 'Leave the replay and go back to your own game', text: 'Finale replay · Exit' }));
}

async function boot() {
  save.load();
  if (REPLAY) replay();
  // a game with a student pass: pick up where it was left, wherever that was (but do not wait long)
  if (save.data.pass) await Promise.race([records.pass.refresh(), new Promise(r => setTimeout(r, 2500))]);
  records.flush();       // anything the records office has not heard yet (a graduate's score, say) goes now
  applyWand();
  fx.resize(); world.resize();
  addEventListener('resize', () => { fx.resize(); world.resize(); });

  const small = () => innerWidth < 900 || innerHeight < 540 || matchMedia('(hover: none) and (pointer: coarse)').matches;
  const gate = () => { $('#desktop-only').hidden = !small(); };
  gate(); addEventListener('resize', gate);

  // ?mouse starts straight in mouse play, whatever was chosen last time (handy when tinkering)
  if (params.has('mouse')) { tracker.startMouse(); dwell.force = params.has('dwell'); }

  $('#btn-leave').onclick = () => go('hub');
  $('#btn-recal').onclick = () => go('wandshop', { recal: true });
  $('#btn-pass').onclick = () => go('pass');
  $('#btn-look').onclick = () => go('wardrobe', { back: 'hub' });
  const bookAt = () => document.body.dataset.scene === 'mazebrew' ? { tab: 'potions' } : undefined;   // at the cauldron: the recipes
  $('#btn-book').onclick = () => openBook(bookAt());
  // B opens it wherever the button is to hand (a duel listens for B itself, and the book closes on B)
  addEventListener('keydown', e => {
    if (e.key !== 'b' && e.key !== 'B' || e.repeat || e.ctrlKey || e.metaKey || e.altKey) return;
    const b = $('#btn-book');
    if (b.hidden || b.disabled || document.body.classList.contains('mz-duelling') || e.target?.closest?.('input, textarea, select, [contenteditable]')) return;
    e.preventDefault(); openBook(bookAt());
  });
  // a game with a student pass may have been played on another computer since this tab was last
  // looked at: between lessons, fetch the newer copy
  document.addEventListener('visibilitychange', async () => {
    const at = document.body.dataset.scene;
    if (document.hidden || !['hub', 'title'].includes(at)) return;
    if (await records.pass.refresh() && document.body.dataset.scene === at) go(at);
  });
  // three ways to play — finger, wand or mouse — switchable at any time from the top bar
  const menu = $('#play-menu'), playBtn = $('#btn-play');
  const openMenu = open => { menu.hidden = !open; playBtn.setAttribute('aria-expanded', String(open)); };
  playBtn.onclick = e => { e.stopPropagation(); openMenu(menu.hidden); };
  addEventListener('pointerdown', e => { if (!menu.hidden && !e.target.closest('#play-pick')) openMenu(false); });
  addEventListener('keydown', e => { if (e.key === 'Escape' && !menu.hidden) { openMenu(false); playBtn.focus(); } });
  let switching = false;
  for (const b of menu.children) b.onclick = async () => {
    openMenu(false);
    if (switching || b.dataset.way === wand.play) return;
    switching = true;
    const ok = await switchPlay(b.dataset.way);
    switching = false;
    if (ok && document.body.dataset.scene === 'hub') go('hub');      // its hints depend on how you play
  };
  // Sound on or off: the music, the spoken lines and every sound effect (remembered on this computer)
  const soundBtn = $('#btn-sound');
  const showSound = () => { soundBtn.textContent = sound.on ? 'Sound: on' : 'Sound: off'; soundBtn.classList.toggle('on', sound.on); soundBtn.setAttribute('aria-pressed', String(!sound.on)); };
  soundBtn.onclick = () => { sound.set(!sound.on); showSound(); };
  showSound();
  addEventListener('pointerdown', () => sfx.unlock(), { once: true });

  // The House Cup is live: when another student, anywhere, wins or loses points, the whole school hears of it.
  const cheerBox = $('#cheer'), waiting = [];
  let showing = false;
  const nextCheer = () => {
    const c = waiting.shift();
    if (!c) { showing = false; return; }
    showing = true;
    const h = HOUSES[c.house];
    cheerBox.style.setProperty('--h', h.color);
    cheerBox.textContent = c.n > 0 ? `✦ ${c.n} points to ${h.name}` : `${-c.n} points from ${h.name}`;
    cheerBox.classList.add('on');
    setTimeout(() => { cheerBox.classList.remove('on'); setTimeout(nextCheer, 450); }, 2600);
  };
  records.live(({ cheer }) => {
    if (!cheer || cheer.mine || !HOUSES[cheer.house]) return;
    if (waiting.length < 4) waiting.push(cheer);
    if (!showing) nextCheer();
  });

  // Wand cores were renamed to the school's own (December 2026); wands made before keep working.
  { const w = save.data.wand, was = { 'dragon heartstring': 'hearthfire ember', 'phoenix feather': 'midwinter starlight', 'unicorn hair': 'snow-owl feather' };
    if (w && was[w.core]) { w.core = was[w.core]; save.store(); } }

  // ?scene=charms jumps straight to a scene (handy when tinkering; only on this computer)
  const jump = LOCAL && params.get('scene');
  if (jump && scenes[jump]) {
    const d = save.data;
    if (!d.name) d.name = 'Apprentice';
    if (!d.wand) d.wand = { wood: 'Hawthorn', hex: 0x7a4a2c, note: 'a wood that favours the bold of heart', core: 'midwinter starlight', spark: '#ffe08a', length: '11½' };
    if (!d.house && !['journey', 'sorting', 'title', 'letter', 'schoollist', 'wardrobe', 'wandshop'].includes(jump)) d.house = 'emberhart';
    if (params.has('all')) { d.grades = { charms: 90, potions: 90, dada: 90, flying: 90, ...d.grades }; d.spells = ['candelume', 'driftaloft', 'ribbonundo', 'hearthflare', 'thawsplash', 'frostguard', 'snowbolt', 'unmitten']; d.brews = { healing: 90, focus: 80, thunder: 90 }; Object.keys(d.done).forEach(k => { if (k !== 'exam') d.done[k] = true; }); }
    applyWand();
    go(jump);
  } else go('title');

  window.__game = { go, save, wand, world, fx, scenes, get ctx() { return ctx; } };
  requestAnimationFrame(frame);
}
boot();
