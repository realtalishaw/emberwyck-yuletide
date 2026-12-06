// Things every scene shares: the dialogue box, banners, wand-hover buttons,
// and the two ways of casting — tracing a chalk guide, and free casting.
import { $, el, clamp } from './core.js';
import { fx } from './fx.js';
import { wand } from './tracker.js';
import { sfx, voice, sound } from './sfx.js';
import { SPELLS, fitPath, densify, recognize, StrokeCapture, ACCEPT, MARGIN } from './gestures.js';
import { CASTLE } from './castle.js';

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
    say(who, lines, opts) { return say(this, who, lines, opts); },
  };
  return ctx;
}

// ---------- small bits ----------
export function hudTitle(t) { $('#hud-title').textContent = t || ''; }
export function setBackdrop(name) {
  const b = $('#backdrop');
  b.className = name || '';
  // by night the castle is drawn in 3D (castle3d.js); the flat picture is only for a computer that cannot
  b.innerHTML = name === 'night' && !document.body.dataset.gl ? '<img class="scene castle-plate" src="/media/art/castle-night.webp" alt="">' : '';     // without WebGL: the painted castle (CASTLE is the old drawing)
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

// The finale gives no hints of its own: a small Help button, for whoever wants one. ask() returns what to show
// right now, { title, text, spell? } (or null: nothing to say); onUse(n) hears each time it is opened.
// show(html) draws the help in your own card; without it a plain card is used. Returns { el, hide(), uses }.
export function helpButton(ctx, { ask, show = null, onUse = () => {} }) {
  const card = el('div', { class: 'help-card', role: 'status', 'aria-live': 'polite', hidden: true });
  const btn = el('button', { class: 'help-btn', 'data-wand': true, title: 'Help', 'aria-label': 'Help' }, el('i', { text: '?' }), el('span', { text: 'Help' }));
  btn.addEventListener('mousedown', e => e.stopPropagation());
  const api = { el: btn, uses: 0, hide() { card.hidden = true; clearTimeout(t); if (show) show(null); } };
  let t = 0;
  btn.onclick = () => {
    sfx.click();
    if (!card.hidden) { api.hide(); return; }
    const h = ask();
    if (!h) { banner('Nothing to help with just now.', 1600); return; }
    api.uses++; onUse(api.uses);
    if (show) { show(h); return; }
    card.replaceChildren(el('h4', { text: h.title || 'Help' }), el('p', { text: h.text }));
    card.hidden = false;
    clearTimeout(t); t = setTimeout(() => { card.hidden = true; }, 9000);
  };
  ctx.ui.append(btn, card);
  ctx.cleanups.push(() => clearTimeout(t));
  return api;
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
// Recordings (media/<name>.mp3) played one after another, outside the dialogue box (a remark made while
// the player is busy). Returns a function that stops them. Quiet if Sound is off or a file is missing.
export function voiceOver(names) {
  let a = null, stopped = false;
  const go = k => {
    if (stopped || k >= names.length) return;
    a = sound.track(new Audio('media/' + names[k] + '.mp3'));
    a.onended = a.onerror = () => go(k + 1);
    a.play().catch(() => {});
  };
  go(0);
  return () => { stopped = true; if (a) a.pause(); };
}

// A line is a string, or { text, voice: ['alderwick/hello', …] }: recordings in media/ played one after
// another while the line is on screen (see alderwick.js). Going on to the next line stops the voice.
// opts.onLine(i): called as line i comes up (so a scene can move in step with what is said).
function say(ctx, who, lines, opts = {}) {
  lines = [].concat(lines);
  return new Promise(res => {
    const sp = $('#dlg-speaker'), tx = $('#dlg-text'), nx = $('#dlg-next');
    let i = 0, shown = 0, full = '', clip = null, turn = 0, rate = 60;   // letters a second
    const hush = () => { turn++; if (clip) { clip.pause(); clip = null; } };
    const speak = names => {
      hush();
      const mine = turn;
      const play = k => {
        if (mine !== turn || k >= names.length || !ctx.alive) return;
        const a = sound.track(new Audio('media/' + names[k] + '.mp3'));
        clip = a;
        a.onended = () => play(k + 1);
        a.onerror = () => play(k + 1);
        a.play().catch(() => {});
      };
      play(0);
      // type the words at the pace they are spoken: the line's length over the recordings' total length
      Promise.all(names.map(n => new Promise(r => { const m = new Audio(); m.preload = 'metadata'; m.onloadedmetadata = () => r(m.duration); m.onerror = () => r(0); m.src = 'media/' + n + '.mp3'; })))
        .then(ds => { const t = ds.reduce((a, b) => a + b, 0); if (mine === turn && t > .5 && ds.every(Boolean)) rate = Math.max(8, full.length / (t * .92)); });
    };
    const set = () => {
      const l = lines[i];
      full = typeof l === 'string' ? l : l.text; shown = 0; rate = l && l.voice ? 16 : 60; sp.textContent = who; tx.textContent = ''; dlg.hidden = false;
      if (l && l.voice) speak(l.voice); else hush();
      opts.onLine?.(i);
    };
    const finish = () => { hush(); dlg.hidden = true; off(); removeEventListener('keydown', key); nx.onclick = null; res(); };
    ctx.cleanups.push(hush);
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
      if (shown < full.length) { shown = Math.min(full.length, shown + dt * rate); tx.textContent = full.slice(0, Math.floor(shown)); }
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
// Every movement while the button is down is kept as it happens (`trail`, in 0..1 of the window), not
// sampled once a frame: a quick stroke drawn while the scene is busy would otherwise lose its start.
const press = { downs: 0, ups: 0, held: false, trail: [], base: 0, downAt: 0 };   // base: how many points have been dropped off the front
const keep = (x, y) => { press.trail.push([x, y]); if (press.trail.length > 4000) { press.trail.splice(0, 2000); press.base += 2000; } };
addEventListener('mousedown', e => {
  if (e.button !== 0 || wand.mode !== 'mouse') return;
  if (e.target.closest && e.target.closest('button, a, input, select, textarea, label, #hud-right, #dialogue')) return;
  press.held = true; press.downs++;
  press.downAt = press.base + press.trail.length; keep(e.clientX / innerWidth, e.clientY / innerHeight);
  e.preventDefault();                       // no text selection or image-dragging while drawing a spell
});
addEventListener('mousemove', e => {
  if (wand.mode !== 'mouse') return;
  keep(e.clientX / innerWidth, e.clientY / innerHeight);
}, { passive: true });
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
  reset() { this.drawing = false; this.pts = []; this.len = 0; this.t0 = 0; this.latched = false; this.time = 0; this.lost = 0; this.downs = press.downs; this.ups = press.ups; this.read = press.base + press.trail.length; }
  // take in every point the mouse passed through since the last frame
  take() {
    for (this.read = Math.max(this.read, press.base); this.read < press.base + press.trail.length; this.read++) {
      const [u, v] = press.trail[this.read - press.base], x = u * fx.W, y = v * fx.H;
      const last = this.pts[this.pts.length - 1], dd = last ? Math.hypot(x - last[0], y - last[1]) : 99;
      if (!last) this.pts.push([x, y]); else if (dd > 3) { this.pts.push([x, y]); this.len += dd; }
    }
  }
  finish(H) {
    const out = { pts: this.pts, len: this.len, t0: this.t0, clicked: true };
    this.drawing = false; this.pts = []; this.latched = false;
    return out.len >= this.minLen * H && out.pts.length >= 6 ? out : null;
  }
  update(x, y, visible, dt, H) {
    const down = press.downs !== this.downs, up = press.ups !== this.ups;
    this.downs = press.downs; this.ups = press.ups;
    if (!this.drawing) {
      if (down && visible) {
        this.drawing = true; this.pts = []; this.len = 0; this.time = 0; this.lost = 0; this.latched = false; this.t0 = performance.now();
        this.read = press.downAt; this.take();                         // from where the button went down, every point since
        if (!this.pts.length) this.pts = [[x, y]];
        // a press and release within one frame is a click (latch) only if it did not move; a fast flick is a stroke
        if (up) { if (this.len < .03 * H) this.latched = true; else return this.finish(H); }
      } else this.read = press.base + press.trail.length;
      return null;
    }
    this.time += dt;
    this.lost = visible ? 0 : this.lost + dt;
    if (visible) this.take();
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
