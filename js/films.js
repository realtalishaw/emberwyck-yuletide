// The short films rendered in Blender (blender/ in the repository) and kept in media/: the flying letter,
// the school things, Alderwick's shop. Played over the live game, mostly with transparent backgrounds.
import { el } from './core.js';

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
