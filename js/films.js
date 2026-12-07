// The short films rendered in Blender (blender/ in the repository) and kept in media/: the flying letter,
// the school things, Alderwick's shop. Played over the live game, mostly with transparent backgrounds.
import { el } from './core.js';
import { sound, sfx } from './sfx.js';

export const MEDIA = 'media/';
// Safari plays transparent video only as HEVC; Chrome, Edge and Firefox only as VP9 WebM.
const SAFARI = /^((?!chrome|chromium|crios|fxios|edg|android).)*safari/i.test(navigator.userAgent);
export const still = () => matchMedia('(prefers-reduced-motion: reduce)').matches;

// A film, ready to play, or null if it is missing or cannot be played here (the scene then carries on without it).
export function film(name, cls = 'film') {
  return new Promise(res => {
    const v = el('video', { class: cls, muted: true, playsinline: true, preload: 'auto', poster: MEDIA + name + '.webp', 'aria-hidden': 'true' });
    v.muted = true;
    const src = SAFARI ? { src: MEDIA + name + '.mov', type: 'video/mp4; codecs="hvc1"' } : { src: MEDIA + name + '.webm', type: 'video/webm' };
    if (!v.canPlayType(src.type)) return res(null);
    let done = false;
    const end = ok => { if (done) return; done = true; clearTimeout(t); res(ok ? v : null); };
    const t = setTimeout(() => end(v.readyState >= 3), 6000);
    v.addEventListener('canplaythrough', () => end(true), { once: true });
    v.addEventListener('error', () => end(false), { once: true });
    v.src = src.src; v.load();
  });
}
// ---------- Skip ----------
// Every film and cutscene can be skipped: with its Skip button (bottom right), or with the Escape key, which
// presses whichever Skip button is showing (any scene's: they all share the .intro-skip / .list-skip look).
// skipper(stage, text) makes one: race anything against it; `done` says whether it was pressed.
export function skipper(stage, text = 'Skip') {
  let done = false, go;
  const p = new Promise(r => { go = r; });
  const b = el('button', { class: 'title-link intro-skip', text, 'aria-keyshortcuts': 'Escape', onclick: () => { if (done) return; done = true; sfx.click(); go(); b.remove(); } });
  stage.append(b);
  return { get done() { return done; }, race: q => Promise.race([q, p]), then: (f, g) => p.then(f, g), remove: () => b.remove() };
}
addEventListener('keydown', e => {
  if (e.key !== 'Escape' || e.repeat || e.defaultPrevented) return;
  const menu = document.getElementById('play-menu');
  if (menu && !menu.hidden) return;                                  // Escape closes that menu first
  const b = [...document.querySelectorAll('.intro-skip, .list-skip')].filter(n => n.offsetParent && !n.disabled).at(-1);
  if (b) { e.preventDefault(); b.click(); }
});

// Play a film to its end (or until it cannot play).
export const play = v => new Promise(res => {
  v.addEventListener('ended', res, { once: true });
  v.play().catch(res);
});
// A picture, once loaded, or null.
export const picture = (name, cls) => new Promise(res => {
  const i = el('img', { class: cls, alt: '', 'aria-hidden': 'true' });
  i.onload = () => res(i); i.onerror = () => res(null);
  i.src = MEDIA + name;
});
// The notes Blender wrote about a film (where things are on screen), or null.
export const notes = name => fetch(MEDIA + name).then(r => r.ok ? r.json() : null).catch(() => null);

// A film or picture covers its box the way CSS 'object-fit: cover' does; this maps a point in it (0..1) to the window.
export function cover(node, size, x, y) {
  const [w, h] = size || [1600, 900];
  const r = node.getBoundingClientRect(), k = Math.max(r.width / w, r.height / h);
  return [r.left + (r.width - w * k) / 2 + x * w * k, r.top + (r.height - h * k) / 2 + y * h * k];
}
// …and 'object-fit: contain' (the square films of things on the counter)
export function contain(node, size, x, y) {
  const [w, h] = size || [900, 900];
  const r = node.getBoundingClientRect(), k = Math.min(r.width / w, r.height / h);
  return [r.left + (r.width - w * k) / 2 + x * w * k, r.top + (r.height - h * k) / 2 + y * h * k];
}

// ---------- the music ----------
// Winter Majesty (the author's own track, made with ElevenLabs Music) plays as the letter flies in, sinks
// under the Headmaster's voice, and carries on through the school list; it comes back for the journey to
// the castle and plays into the Great Hall. A scene that hands over to the next leaves it playing.
export function fade(a, to, sec, then) {
  clearInterval(a._fade);
  const from = a.volume, t0 = performance.now();
  a._fade = setInterval(() => {
    const k = sec > 0 ? Math.min(1, (performance.now() - t0) / (sec * 1000)) : 1;
    a.volume = Math.max(0, Math.min(1, from + (to - from) * k * k * (3 - 2 * k)));
    if (k >= 1) { clearInterval(a._fade); then?.(); }
  }, 30);
}
export const LOUD = .55, SOFT = .3, UNDER = .12;
export const score = {
  a: null,
  load() { this.stop(.5); this.a = sound.track(new Audio(MEDIA + 'yule-score.mp3')); this.a.preload = 'auto'; this.a.volume = 0; return this.a; },
  play(to = LOUD, sec = 1.2) { const a = this.a; if (!a || !a.paused) return; a.play().then(() => fade(a, to, sec)).catch(() => {}); },
  level(v, sec = .7) { if (this.a && !this.a.paused) fade(this.a, v, sec); },
  stop(sec = 2.5) { const a = this.a; if (!a) return; this.a = null; fade(a, 0, sec, () => { a.pause(); a.removeAttribute('src'); a.load(); }); },
};
