// Things every scene shares: the dialogue box, banners, wand-hover buttons,
// and the two ways of casting — tracing a chalk guide, and free casting.
import { $, el, clamp } from './core.js';
import { fx } from './fx.js';
import { wand } from './tracker.js';
import { sfx, voice } from './sfx.js';
import { SPELLS, fitPath, densify, recognize, StrokeCapture, ACCEPT, MARGIN } from './gestures.js';

const dlg = $('#dialogue');

// ---------- scene context ----------
export function makeCtx(go) {
  const ui = el('div', { class: 'scene' });
  $('#ui').replaceChildren(ui);
  dlg.hidden = true;
  const ctx = {
    ui, go, alive: true, updaters: new Set(), drawers: new Set(), cleanups: [],
    onUpdate(f) { this.updaters.add(f); return () => this.updaters.delete(f); },
    onDraw(f) { this.drawers.add(f); return () => this.drawers.delete(f); },
    // Timers run off the game loop, so a scene that has been left simply stops.
    wait(sec) { return new Promise(res => { let t = 0; const off = this.onUpdate(dt => { t += dt; if (t >= sec) { off(); res(); } }); }); },
    say(who, lines) { return say(this, who, lines); },
  };
  return ctx;
}

// ---------- small bits ----------
export function hudTitle(t) { $('#hud-title').textContent = t || ''; }

const CASTLE = `<svg viewBox="0 0 1200 400" preserveAspectRatio="xMidYMax slice" aria-hidden="true">
<defs><linearGradient id="snowA" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#8ea6d6"/><stop offset=".35" stop-color="#4c6296"/><stop offset="1" stop-color="#1f2a52"/></linearGradient>
<linearGradient id="snowB" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#c6d6f2"/><stop offset=".3" stop-color="#6f86ba"/><stop offset="1" stop-color="#2a376a"/></linearGradient>
<radialGradient id="win" cx=".5" cy=".5" r=".5"><stop offset="0" stop-color="#ffd98a" stop-opacity=".55"/><stop offset="1" stop-color="#ffd98a" stop-opacity="0"/></radialGradient></defs>
<path fill="#1a2750" opacity=".9" d="M0 400V250L90 196l70 44 110-92 96 80 60-40 120 96h320l90-84 84 60 96-92 110 104 74-44V400Z"/>
<path fill="#c9d8f4" opacity=".5" d="M270 148l34 28-22-6-16 14-10-12-26 10zM990 136l30 28-18-8-14 12-10-12-20 6z"/>
<path fill="url(#snowA)" d="M0 400V318Q150 280 300 304T600 284T900 312T1200 290V400Z"/>
<g fill="#0c1430"><rect x="470" y="170" width="260" height="150"/><rect x="440" y="120" width="50" height="200"/><polygon points="430,122 465,48 500,122"/>
<rect x="710" y="100" width="56" height="220"/><polygon points="700,102 738,18 776,102"/><rect x="570" y="92" width="60" height="100"/><polygon points="558,94 600,8 642,94"/>
<rect x="380" y="205" width="70" height="115"/><polygon points="370,207 415,150 460,207"/><rect x="790" y="215" width="84" height="105"/>
<path d="M790 215v-14h14v14h14v-14h14v14h14v-14h14v14h14v-14h0z"/><rect x="520" y="150" width="14" height="22"/><rect x="666" y="150" width="14" height="22"/></g>
<g fill="#e4edfb"><path d="M465,48 L482,85 Q474,79 465,86 Q456,79 448,85 Z"/><path d="M738,18 L757,60 Q748,53 738,62 Q728,53 719,60 Z"/><path d="M600,8 L621,51 Q610,44 600,53 Q590,44 579,51 Z"/><path d="M415,150 L438,178 Q426,174 415,180 Q404,174 392,178 Z"/><path d="M470 170h260v5q-65 7-130 3t-130 1z"/><path d="M790 201h14v3h-14zM818 201h14v3h-14zM846 201h14v3h-14zM520 150h14v3h-14zM666 150h14v3h-14z"/></g>
<path fill="none" stroke="#0a1024" stroke-width="1" d="M470 168Q600 190 730 168"/><circle cx="482" cy="171" r="2.6" fill="#ff6a5a" class="bulb b0"/><circle cx="505" cy="176" r="2.6" fill="#ffd98a" class="bulb b1"/><circle cx="528" cy="179" r="2.6" fill="#7fe0a0" class="bulb b2"/><circle cx="551" cy="180" r="2.6" fill="#ff6a5a" class="bulb b0"/><circle cx="574" cy="179" r="2.6" fill="#ffd98a" class="bulb b1"/><circle cx="626" cy="179" r="2.6" fill="#7fe0a0" class="bulb b2"/><circle cx="649" cy="180" r="2.6" fill="#ff6a5a" class="bulb b0"/><circle cx="672" cy="179" r="2.6" fill="#ffd98a" class="bulb b1"/><circle cx="695" cy="176" r="2.6" fill="#7fe0a0" class="bulb b2"/><circle cx="718" cy="171" r="2.6" fill="#ff6a5a" class="bulb b0"/>
<g fill="url(#win)"><circle cx="461" cy="156" r="16"/><circle cx="738" cy="137" r="18"/><circle cx="738" cy="187" r="18"/><circle cx="600" cy="125" r="18"/><circle cx="512" cy="217" r="18"/><circle cx="564" cy="243" r="18"/><circle cx="644" cy="221" r="18"/><circle cx="694" cy="257" r="18"/><circle cx="412" cy="242" r="16"/><circle cx="830" cy="256" r="16"/><circle cx="600" cy="290" r="30"/></g>
<g fill="#ffd98a"><rect x="458" y="150" width="7" height="12"/><rect x="734" y="130" width="8" height="14"/><rect x="734" y="180" width="8" height="14"/><rect x="596" y="118" width="8" height="14"/>
<rect x="508" y="210" width="8" height="14"/><rect x="560" y="236" width="8" height="14"/><rect x="640" y="214" width="8" height="14"/><rect x="690" y="250" width="8" height="14"/><rect x="408" y="236" width="8" height="12"/><rect x="826" y="250" width="8" height="12"/>
<path d="M590 320v-34q10-14 20 0v34z"/></g>
<g transform="translate(60 330)"><polygon fill="#0b1a2b" points="0,-95 28,-52 13,-52 36,-19 19,-19 44,0 -44,0 -19,-19 -36,-19 -13,-52 -28,-52"/><path fill="#dfe9fb" opacity=".85" d="M0,-95 l15,23 q-8,-5 -15,0 q-8,5 -15,0 z"/><path fill="#dfe9fb" opacity=".6" d="M-28,-52 q28,-11 57,0 q-28,-4 -57,0z M-36,-19 q36,-11 72,0 q-36,-4 -72,0z"/></g><g transform="translate(130 340)"><polygon fill="#0b1a2b" points="0,-70 21,-38 10,-38 27,-14 14,-14 32,0 -32,0 -14,-14 -27,-14 -10,-38 -21,-38"/><path fill="#dfe9fb" opacity=".85" d="M0,-70 l11,17 q-6,-4 -11,0 q-6,4 -11,0 z"/><path fill="#dfe9fb" opacity=".6" d="M-21,-38 q21,-8 42,0 q-21,-3 -42,0z M-27,-14 q27,-8 53,0 q-27,-3 -53,0z"/></g><g transform="translate(215 345)"><polygon fill="#0b1a2b" points="0,-110 33,-61 15,-61 42,-22 22,-22 51,0 -51,0 -22,-22 -42,-22 -15,-61 -33,-61"/><path fill="#dfe9fb" opacity=".85" d="M0,-110 l18,26 q-9,-6 -18,0 q-9,6 -18,0 z"/><path fill="#dfe9fb" opacity=".6" d="M-33,-61 q33,-13 66,0 q-33,-4 -66,0z M-42,-22 q42,-13 84,0 q-42,-4 -84,0z"/></g><g transform="translate(300 338)"><polygon fill="#0b1a2b" points="0,-62 19,-34 9,-34 24,-12 12,-12 29,0 -29,0 -12,-12 -24,-12 -9,-34 -19,-34"/><path fill="#dfe9fb" opacity=".85" d="M0,-62 l10,15 q-5,-3 -10,0 q-5,3 -10,0 z"/><path fill="#dfe9fb" opacity=".6" d="M-19,-34 q19,-7 37,0 q-19,-2 -37,0z M-24,-12 q24,-7 47,0 q-24,-2 -47,0z"/></g><g transform="translate(905 338)"><polygon fill="#0b1a2b" points="0,-80 24,-44 11,-44 30,-16 16,-16 37,0 -37,0 -16,-16 -30,-16 -11,-44 -24,-44"/><path fill="#dfe9fb" opacity=".85" d="M0,-80 l13,19 q-6,-4 -13,0 q-6,4 -13,0 z"/><path fill="#dfe9fb" opacity=".6" d="M-24,-44 q24,-10 48,0 q-24,-3 -48,0z M-30,-16 q30,-10 61,0 q-30,-3 -61,0z"/></g><g transform="translate(985 345)"><polygon fill="#0b1a2b" points="0,-118 35,-65 17,-65 45,-24 24,-24 54,0 -54,0 -24,-24 -45,-24 -17,-65 -35,-65"/><path fill="#dfe9fb" opacity=".85" d="M0,-118 l19,28 q-9,-6 -19,0 q-9,6 -19,0 z"/><path fill="#dfe9fb" opacity=".6" d="M-35,-65 q35,-14 71,0 q-35,-5 -71,0z M-45,-24 q45,-14 90,0 q-45,-5 -90,0z"/></g><g transform="translate(1070 334)"><polygon fill="#0b1a2b" points="0,-72 22,-40 10,-40 27,-14 14,-14 33,0 -33,0 -14,-14 -27,-14 -10,-40 -22,-40"/><path fill="#dfe9fb" opacity=".85" d="M0,-72 l12,17 q-6,-4 -12,0 q-6,4 -12,0 z"/><path fill="#dfe9fb" opacity=".6" d="M-22,-40 q22,-9 43,0 q-22,-3 -43,0z M-27,-14 q27,-9 55,0 q-27,-3 -55,0z"/></g><g transform="translate(1150 340)"><polygon fill="#0b1a2b" points="0,-100 30,-55 14,-55 38,-20 20,-20 46,0 -46,0 -20,-20 -38,-20 -14,-55 -30,-55"/><path fill="#dfe9fb" opacity=".85" d="M0,-100 l16,24 q-8,-5 -16,0 q-8,5 -16,0 z"/><path fill="#dfe9fb" opacity=".6" d="M-30,-55 q30,-12 60,0 q-30,-4 -60,0z M-38,-20 q38,-12 76,0 q-38,-4 -76,0z"/></g>
<path fill="url(#snowB)" d="M0 400V352Q120 322 260 340T560 330T860 348T1200 326V400Z"/>
<path fill="#eef4ff" opacity=".35" d="M0 352Q120 322 260 340T560 330T860 348T1200 326v6Q1040 338 860 356T560 338T260 348T0 362Z"/></svg>`;
export function setBackdrop(name) {
  const b = $('#backdrop');
  b.className = name || '';
  b.innerHTML = name === 'night' ? CASTLE : '';
}

let bannerT = 0;
export function banner(text, ms = 2200) {
  const b = $('#banner');
  b.textContent = text; b.classList.add('on');
  clearTimeout(bannerT);
  bannerT = setTimeout(() => b.classList.remove('on'), ms);
}

export function floatText(text, x, y, color = '#f6e3a1', size = 26) {
  const e = el('div', { class: 'float-text', text, style: `left:${x}px;top:${y}px;color:${color};font-size:${size}px` });
  document.body.append(e);
  setTimeout(() => e.remove(), 1500);
}

export function flashVignette(kind = 'hurt') {
  const v = $('#vignette');
  v.className = '';
  void v.offsetWidth;
  v.className = kind;
}

// A parchment panel with buttons; resolves with the index of the one chosen.
export function choice(ctx, { title, html, options, cls = '' }) {
  return new Promise(res => {
    const panel = el('div', { class: `panel parchment center-panel ${cls}` },
      title ? el('h2', { text: title }) : null,
      html ? el('div', { class: 'panel-body', html }) : null,
      el('div', { class: 'row' }, options.map((o, i) => el('button', {
        class: 'btn' + (i ? ' ghost' : ''), 'data-wand': true, text: o,
        onclick: () => { if (!ctx.alive) return; sfx.click(); panel.remove(); res(i); },
      }))));
    ctx.ui.append(panel);
  });
}

// ---------- dialogue ----------
function say(ctx, who, lines) {
  lines = [].concat(lines);
  return new Promise(res => {
    const sp = $('#dlg-speaker'), tx = $('#dlg-text'), nx = $('#dlg-next');
    let i = 0, shown = 0, full = '';
    const set = () => { full = lines[i]; shown = 0; sp.textContent = who; tx.textContent = ''; dlg.hidden = false; };
    const finish = () => { dlg.hidden = true; off(); removeEventListener('keydown', key); nx.onclick = null; res(); };
    const next = () => {
      if (!ctx.alive) return;
      nx.blur();
      if (shown < full.length) { shown = full.length; tx.textContent = full; return; }
      i++;
      if (i >= lines.length) finish(); else { set(); sfx.page(); }
    };
    const key = e => {
      if ((e.code === 'Space' || e.code === 'Enter') && !/INPUT|TEXTAREA/.test(document.activeElement.tagName)) { e.preventDefault(); next(); }
    };
    const off = ctx.onUpdate(dt => {
      if (shown < full.length) { shown = Math.min(full.length, shown + dt * 60); tx.textContent = full.slice(0, Math.floor(shown)); }
    });
    addEventListener('keydown', key);
    ctx.cleanups.push(() => removeEventListener('keydown', key));
    nx.onclick = next;
    set();
  });
}

// ---------- wand-hover "dwell" buttons ----------
// Anything marked data-wand can be pressed by holding the wand over it.
const DWELL = .9;
let dEl = null, dT = 0, mustLeave = false;
export const dwell = { force: false };
export function dwellTick(dt) {
  let t = null;
  if ((wand.mode === 'camera' || dwell.force) && wand.visible) {
    const e = document.elementFromPoint(wand.x * innerWidth, wand.y * innerHeight);
    t = e && e.closest ? e.closest('[data-wand]') : null;
    if (t && (t.disabled || t.hidden)) t = null;
  }
  if (!t) mustLeave = false;
  if (t !== dEl) {
    if (dEl) { dEl.style.removeProperty('--dwell'); dEl.classList.remove('dwelling'); }
    dEl = t; dT = 0;
  }
  if (!t || mustLeave) return;
  dT += dt;
  t.classList.add('dwelling');
  t.style.setProperty('--dwell', clamp(dT / DWELL, 0, 1));
  if (dT >= DWELL) {
    dT = 0; mustLeave = true;            // move away before the next press, so nothing double-fires
    t.style.removeProperty('--dwell'); t.classList.remove('dwelling');
    sfx.click(); t.click();
  }
}

// ---------- "bring your wand here" target ----------
export function reach(ctx, nx, ny, { label = '', hold = .45, r = .075, color = '#ffe2a0' } = {}) {
  return new Promise(res => {
    let h = 0, age = 0;
    const offD = ctx.onDraw(g => {
      const x = nx * fx.W, y = ny * fx.H, R = r * fx.H;
      g.save();
      g.strokeStyle = color; g.lineWidth = 2; g.globalAlpha = .55;
      g.beginPath(); g.arc(x, y, R * (.92 + Math.sin(age * 4) * .08), 0, 7); g.stroke();
      g.globalAlpha = 1; g.lineWidth = 5;
      g.beginPath(); g.arc(x, y, R * 1.12, -Math.PI / 2, -Math.PI / 2 + Math.PI * 2 * clamp(h / hold, 0, 1)); g.stroke();
      g.restore();
      fx.star(x, y, R * .5, color, .9, age);
      if (label) fx.text(label, x, y + R + 26, { size: 19 });
    });
    const offU = ctx.onUpdate(dt => {
      age += dt;
      const x = nx * fx.W, y = ny * fx.H;
      const inside = wand.visible && Math.hypot(wand.x * fx.W - x, wand.y * fx.H - y) < r * fx.H * 1.1;
      h = inside ? h + dt : Math.max(0, h - dt * 2);
      if (h >= hold) { offD(); offU(); fx.sparkle(x, y, { n: 30, speed: 260, color }); sfx.chime(); res(); }
    });
  });
}

// ---------- the mouse button (mouse play only) ----------
// With the mouse, nothing is drawn until the player presses the button: otherwise every movement of
// the pointer would count as wand-work. Presses on buttons and the like are left alone.
const press = { downs: 0, ups: 0, held: false };
addEventListener('mousedown', e => {
  if (e.button !== 0 || wand.mode !== 'mouse') return;
  if (e.target.closest && e.target.closest('button, a, input, select, textarea, label, #hud-right, #dialogue')) return;
  press.held = true; press.downs++;
  e.preventDefault();                       // no text selection or image-dragging while drawing a spell
});
const letGo = () => { if (press.held) { press.held = false; press.ups++; } };
addEventListener('mouseup', e => { if (e.button === 0) letGo(); });
addEventListener('blur', letGo);
export const byMouse = () => wand.mode === 'mouse';
// One line on how to cast from memory, for whichever way the game is being played.
export const castHelp = () => byMouse()
  ? 'Hold the mouse button down · draw the shape in one flowing motion · let go to release it'
  : 'Hold still · draw the shape in one flowing motion · hold still again to release it';

// Mouse play's stroke: press to begin, draw, let go to finish. A quick click also begins one, and the
// next click finishes it, for anyone who would rather not drag (a trackpad, say).
class MouseStroke {
  constructor({ minLen = .16 } = {}) { this.minLen = minLen; this.reset(); }
  reset() { this.drawing = false; this.pts = []; this.len = 0; this.t0 = 0; this.latched = false; this.time = 0; this.lost = 0; this.downs = press.downs; this.ups = press.ups; }
  finish(H) {
    const out = { pts: this.pts, len: this.len, t0: this.t0, clicked: true };
    this.drawing = false; this.pts = []; this.latched = false;
    return out.len >= this.minLen * H && out.pts.length >= 6 ? out : null;
  }
  update(x, y, visible, dt, H) {
    const down = press.downs !== this.downs, up = press.ups !== this.ups;
    this.downs = press.downs; this.ups = press.ups;
    if (!this.drawing) {
      if (down && visible) { this.drawing = true; this.pts = [[x, y]]; this.len = 0; this.time = 0; this.lost = 0; this.latched = false; this.t0 = performance.now(); if (up) this.latched = true; }
      return null;
    }
    this.time += dt;
    this.lost = visible ? 0 : this.lost + dt;
    if (visible) {
      const last = this.pts[this.pts.length - 1], dd = Math.hypot(x - last[0], y - last[1]);
      if (dd > 3) { this.pts.push([x, y]); this.len += dd; }
    }
    if (this.latched) { if (down) return this.finish(H); }
    else if (up) {
      if (this.len < .03 * H && this.time < .4) this.latched = true;      // that was a click, not a drag: keep drawing until the next click
      else return this.finish(H);
    }
    if (this.time > 9 || this.lost > .6) return this.finish(H);
    return null;
  }
}

// ---------- guided casting: follow the chalk line ----------
// guide: 1 = bright chalk line, lower = fainter. Resolves { spoke, resets }.
export function trace(ctx, id, { guide = 1, demo = true } = {}) {
  return new Promise(res => {
    const sp = SPELLS[id];
    const { W, H } = fx;
    const pts = densify(fitPath(sp.path, W / 2, H * .43, H * .4), H * .03);
    const R = H * .062;
    const t0 = performance.now();
    let k = -1, off = 0, age = 0, done = 0, resets = 0, g0 = guide, downs = press.downs;
    const near = (x, y, i) => Math.hypot(x - pts[i][0], y - pts[i][1]);

    const offD = ctx.onDraw(g => {
      if (done) { fx.path(pts, { color: sp.color, width: 8, glow: true, alpha: Math.max(0, 1 - done * 1.4) }); return; }
      if (g0 > .02) fx.path(pts, { color: '#f6e3a1', width: 5, alpha: .55 * g0, dash: [2, 15] });
      if (g0 > .3) {                                           // arrowhead showing which way to go
        const a = pts[pts.length - 1], b = pts[pts.length - 3] || pts[0], ang = Math.atan2(a[1] - b[1], a[0] - b[0]);
        fx.path([[a[0] + 20 * Math.cos(ang + 2.6), a[1] + 20 * Math.sin(ang + 2.6)], a, [a[0] + 20 * Math.cos(ang - 2.6), a[1] + 20 * Math.sin(ang - 2.6)]], { color: '#f6e3a1', width: 5, alpha: .55 * g0 });
      }
      if (k > 0) fx.path(pts.slice(0, k + 1), { color: sp.color, width: 7, glow: true });
      const s = pts[0];
      if (k < 0) {
        g.save(); g.strokeStyle = '#fff3c4'; g.lineWidth = 3; g.globalAlpha = .6 + Math.sin(age * 5) * .3;
        g.beginPath(); g.arc(s[0], s[1], R * (.45 + Math.sin(age * 5) * .06), 0, 7); g.stroke(); g.restore();
        fx.star(s[0], s[1], 10, '#fff3c4', 1, age * 2);
        fx.text(byMouse() ? 'click here to start' : 'start here', s[0], s[1] + R * .5 + 20, { size: 15, alpha: .9 });
        if (demo) {                                            // a spark that shows the movement
          const f = (age * .42) % 1.3;
          if (f <= 1) {
            const fi = f * (pts.length - 1), i0 = Math.floor(fi), i1 = Math.min(pts.length - 1, i0 + 1), u = fi - i0;
            fx.star(pts[i0][0] + (pts[i1][0] - pts[i0][0]) * u, pts[i0][1] + (pts[i1][1] - pts[i0][1]) * u, 9, sp.color, .95, age * 4);
          }
        }
      }
    });

    const offU = ctx.onUpdate(dt => {
      age += dt;
      if (done) { done += dt; if (done > .75) { offD(); offU(); res({ spoke: voice.spokeSince(t0), resets }); } return; }
      const clicked = press.downs !== downs; downs = press.downs;
      if (!wand.visible) return;
      const x = wand.x * W, y = wand.y * H;
      if (k < 0) {
        // with the mouse the shape only begins on a click, so passing over the dot does nothing
        if (byMouse() ? clicked && near(x, y, 0) < R * 1.3 : near(x, y, 0) < R * .8) { k = 0; sfx.sparkle(); fx.sparkle(pts[0][0], pts[0][1], { n: 10, color: sp.color }); }
        return;
      }
      let moved = true;
      while (moved && k < pts.length - 1) {
        moved = false;
        if (near(x, y, k + 1) < R) { k++; moved = true; }
        else if (k + 2 < pts.length && near(x, y, k + 2) < R * .75) { k += 2; moved = true; }
        if (moved) { fx.sparkle(pts[k][0], pts[k][1], { n: 5, color: sp.color, speed: 90 }); if (k % 3 === 0) sfx.sparkle(); }
      }
      if (k >= pts.length - 1) {
        done = .001; sfx.chime();
        for (let i = 0; i < pts.length; i++) fx.sparkle(pts[i][0], pts[i][1], { n: 5, color: sp.color, speed: 170, life: 1.1 });
        return;
      }
      let dmin = Infinity;
      for (let i = k; i <= Math.min(pts.length - 1, k + 3); i++) dmin = Math.min(dmin, near(x, y, i));
      if (dmin > R * 3) {
        off += dt;
        if (off > .55) {
          k = -1; off = 0; resets++; sfx.fizz();
          if (resets >= 2) g0 = Math.max(g0, .6);              // struggling? bring the chalk line back
          banner('The shape slipped — start again from the glowing dot.', 1800);
        }
      } else off = 0;
    });
  });
}

// ---------- free casting: draw a shape from memory ----------
// With a finger or a wand: hold still, draw the shape in one motion, hold still again to release it.
// With the mouse: hold the button down, draw, let go.
export function makeCaster(ctx, { allowed, onCast, onFizzle, hold = .3 }) {
  const still = new StrokeCapture({ hold }), drag = new MouseStroke();
  let cap = byMouse() ? drag : still;
  const c = {
    active: true, get cap() { return cap; },
    stop() { off(); fx.stroke = null; },
  };
  const off = ctx.onUpdate(dt => {
    const want = byMouse() ? drag : still;
    if (want !== cap) { cap.reset(); cap = want; cap.reset(); }       // the player switched how they play
    if (!c.active) { if (cap.drawing || cap.prev || cap === drag) cap.reset(); fx.stroke = null; return; }
    const s = cap.update(wand.x * fx.W, wand.y * fx.H, wand.visible, dt, fx.H);
    fx.stroke = cap.drawing ? cap.pts : null;
    if (!s) return;
    const ids = typeof allowed === 'function' ? allowed() : allowed;
    const r = recognize(s.pts, ids);
    const end = s.pts[s.pts.length - 1];
    if (r.length && r[0].score >= ACCEPT && (r.length < 2 || r[0].score - r[1].score >= MARGIN)) {
      const sp = SPELLS[r[0].id];
      for (let i = 0; i < s.pts.length; i += 2) fx.sparkle(s.pts[i][0], s.pts[i][1], { n: 2, color: sp.color, speed: 70 });
      sfx.cast();
      floatText(sp.name, end[0], end[1] - 34, sp.color);
      onCast(r[0].id, { spoke: voice.spokeSince(s.t0), pts: s.pts, end });
    } else {
      // A nearly straight stroke is just the wand being moved somewhere — not a failed spell.
      // (With the mouse the stroke was begun on purpose, so it always gets an answer.)
      const a = s.pts[0];
      if (!s.clicked && Math.hypot(end[0] - a[0], end[1] - a[1]) > s.len * .88) return;
      sfx.fizz();
      floatText('fizzle…', end[0], end[1] - 34, '#b9a9a0', 20);
      if (onFizzle) onFizzle(r[0] || null);
    }
  });
  return c;
}
