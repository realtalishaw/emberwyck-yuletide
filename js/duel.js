// The duel. You never see your opponent — only their wand. It telegraphs each
// attack; you answer with the right shape, and strike back in the gaps.
import { $, el, clamp, rand, lerp, save } from './core.js';
import { fx } from './fx.js';
import { world, tween } from './world.js';
import { wand } from './tracker.js';
import { sfx } from './sfx.js';
import { SPELLS, medallion } from './gestures.js';
import { makeCaster, floatText, reach, flashVignette } from './ui.js';
import { loadout, openBook, book as bookBus, bookOpen } from './spellbook.js';
import { flaskImg } from './flasks.js';
import { usePotion } from './satchel.js';
import { cameo } from './me.js';

const V = world.V;

export const ATTACKS = {
  bolt: { name: 'Hex!', color: 0xff4a5a, counter: 'frostguard', tip: 'Block it — Frostguard' },
  fire: { name: 'Fire curse!', color: 0xff8a2a, counter: 'thawsplash', tip: 'Douse it — Thawsplash' },
  dark: { name: 'Shadow hex!', color: 0x8a6aff, counter: 'candelume', tip: 'Dispel it — Candelume' },
  lock: { name: 'Sealing jinx!', color: 0xd0d0e0, counter: 'ribbonundo', tip: 'Break it — Ribbonundo' },
  rubble: { name: 'Falling stone!', color: 0xc0a888, counter: 'driftaloft', tip: 'Catch it — Driftaloft' },
  freeze: { name: 'Rimebind!', color: 0xa8f0ff, counter: 'hearthflare', tip: 'Melt it — Hearthflare (a shield will not stop it)' },
  disarm: { name: 'Unmitten!', color: 0xffe08a, counter: null, tip: 'Hold on to your wand' },      // only a live rival casts this
  spark: { name: 'Spark!', color: 0xffe08a, counter: 'frostguard', tip: 'Block it — Frostguard, or dodge' },
};
// What a shield cannot stop: get out of the way (A / D), or answer it with the right spell.
const HEAVY = new Set(['rubble', 'freeze']);
// A live duel: what each of your spells becomes on your rival's side of the hall, and how long
// they get to answer it (seconds of wind-up before it flies).
export const VERSUS = {
  casts: { snowbolt: 'bolt', hearthflare: 'fire', unmitten: 'disarm', thawsplash: 'dark', driftaloft: 'rubble', spark: 'spark' },
  windup: { bolt: .85, fire: 1.0, dark: .95, rubble: 1.25, disarm: .35, spark: .05 },
  travel: { bolt: .45, fire: .5, dark: .25, rubble: .55, disarm: .3, spark: .3 },
  dmg: { bolt: 14, fire: 10, rubble: 20, spark: 4 },
};
// Seconds before a spell (or a move) can be used again. The spark is the quick jab you can always throw.
export const COOL = { snowbolt: .8, hearthflare: 2, thawsplash: 2.4, driftaloft: 3.2, unmitten: 2.2, spark: .32, guard: .9, dodge: 1.2 };
// The advanced duelling spells (Advanced Defence): seconds before each can be cast again.
const COOLDOWN = { stillstrike: 4, rimebind: 9, wrackthorn: 7 };
const LIFT = 1.8;                                          // how long Driftaloft holds a staggered rival in the air
const WRACK = { dmg: 14, cost: 6, grace: .8, slip: .3 };   // the curse: damage and your own health lost a second

export const POTIONS = {
  healing: { name: 'Peppermint Cocoa', color: '#e0344a', key: '1', does: 'Restores 40 health' },
  focus: { name: 'Gingerbread Tonic', color: '#36d6c8', key: '2', does: 'Slows your opponent for 10s' },
  thunder: { name: 'Thunderbrew', color: '#ffc23a', key: '3', does: 'Doubles your spell power for 12s' },
};

// A brief shield shimmer, used when Frostguard is cast (in class and in duels).
export function shieldDrawer(getAlpha) {
  return g => {
    const a = getAlpha();
    if (a <= 0) return;
    const { W, H } = fx, cx = W / 2, cy = H * .5, R = H * .46;
    g.save(); g.globalCompositeOperation = 'lighter';
    const gr = g.createRadialGradient(cx, cy, R * .55, cx, cy, R);
    gr.addColorStop(0, 'rgba(110,180,255,0)'); gr.addColorStop(.85, `rgba(110,180,255,${.22 * a})`); gr.addColorStop(1, 'rgba(160,210,255,0)');
    g.fillStyle = gr; g.beginPath(); g.arc(cx, cy, R, 0, 7); g.fill();
    g.strokeStyle = `rgba(190,225,255,${.7 * a})`; g.lineWidth = 3;
    g.beginPath(); g.arc(cx, cy, R * .93, 0, 7); g.stroke();
    g.lineWidth = 1; g.strokeStyle = `rgba(190,225,255,${.25 * a})`;
    for (let i = 0; i < 6; i++) { const t = i * Math.PI / 6 + fx.clock * .2; g.beginPath(); g.moveTo(cx + Math.cos(t) * R * .93, cy + Math.sin(t) * R * .93); g.lineTo(cx - Math.cos(t) * R * .93, cy - Math.sin(t) * R * .93); g.stroke(); }
    g.restore();
  };
}
export function flashShield(ctx, dur = 1.4) {
  let t = dur;
  sfx.shield();
  const offD = ctx.onDraw(shieldDrawer(() => clamp(t / .4, 0, 1)));
  const offU = ctx.onUpdate(dt => { t -= dt; if (t <= 0) { offD(); offU(); } });
}

// Duelling etiquette: salute, bow, then begin. `between` (a live duel) runs after the bows and
// before the count; if it resolves false the duel is off, and so does this.
// With `salute: false` (practice against the computer) it skips straight to the count.
export async function bow(ctx, between, { salute = true } = {}) {
  const st = world.stage, g = st.opp.group;
  if (salute) {
    st.opp.auto = false;
    tween(.6, k => { g.rotation.x = lerp(Math.PI * .62, Math.PI * .5, k); g.position.y = st.opp.base.y + k * .25; });
    await reach(ctx, .5, .2, { label: 'Raise your wand in salute', hold: .45 });
    tween(.7, k => { g.rotation.x = lerp(Math.PI * .5, Math.PI * .86, k); g.position.y = st.opp.base.y + .25 - k * .45; });
    await reach(ctx, .5, .8, { label: 'Now bow — lower your wand', hold: .45 });
    st.opp.auto = true;
  }
  if (between && (await between()) === false) return false;
  if (!ctx.alive) return false;
  const big = el('div', { class: 'countdown' });
  ctx.ui.append(big);
  for (const n of ['3', '2', '1', 'Duel!']) {
    big.textContent = n; big.classList.remove('pop'); void big.offsetWidth; big.classList.add('pop');
    n === 'Duel!' ? sfx.chime() : sfx.tick();
    await ctx.wait(n === 'Duel!' ? .7 : .75);
  }
  big.remove();
  return true;
}

function weighted(w) {
  const keys = Object.keys(w).filter(k => w[k] > 0);
  let r = Math.random() * keys.reduce((s, k) => s + w[k], 0);
  for (const k of keys) { r -= w[k]; if (r <= 0) return k; }
  return keys[0];
}

// cfg: { oppName, oppHP, spells[], potions{} (the belt; consume:false keeps the satchel whole), hints, shapes, reflect, shieldDur, staggerDur, dmg{}, phases[] }
// `shapes: false` (advanced classes) lists the spells by name only, without drawing how to cast them.
// Resolves { won, hp, time, stats }.
//
// With `cfg.net` the opponent is another player. Their spells arrive down the line and are wound
// up, telegraphed and answered here exactly as a practice partner's are; yours are sent to them.
// Each side keeps its own health and tells the other what it is, so `won` is true when the rival
// says they are beaten, false when you are, and null if they leave the hall.
// net: { send(move), onMove } — onMove is set here and called with each move the rival makes.
export function runDuel(ctx, cfg) {
  return new Promise(resolve => {
    const st = world.stage, O3 = st.opp;
    O3.auto = false;
    const net = cfg.net || null, incoming = [];
    const tell = m => { if (net && !over) net.send(m); };
    let sentHp = 100, sentAt = 0;
    const P = { hp: 100, max: 100, shieldUntil: -9, shieldAt: -9, lock: -9, dark: -9, strong: -9, focus: -9, burn: 0, stun: -9, frozen: -9, dodge: -9, aloft: -9, cd: {} };
    // The pace: practice partners wind up in about half the time they once did. Played with a camera, where a
    // shape takes longer to draw, everything coming at you is given longer.
    const PACE = cfg.pace ?? .55, SLOW = wand.mode === 'camera' ? 1.45 : 1;
    let paused = false, hurling = null, crate = null;
    let W = null;                                          // Wrackthorn, while you are holding it
    const O = { hp: cfg.oppHP, max: cfg.oppHP, state: 'idle', timer: 2.4 * PACE, aloft: 0, strong: -9, shield: -9, lastShield: -9, stagger: 0, burn: 0, away: 0, A: null, last: null, flash: 0, look: null };
    const stats = { perfect: 0, counters: 0, used: new Set(), potions: 0, hits: 0 };
    const stock = { ...cfg.potions };
    let lessonWait = false, lessonEl = null;              // cfg.lesson 'potion': the Defence class's potion lesson (below)
    const bolts = [];
    const canDisarm = cfg.spells.includes('unmitten');
    let T = 0, over = false, phaseIx = 0, msgT = 0, rockFly = null;
    const phase = () => cfg.phases[phaseIx];

    // ----- interface -----
    const bar = (cls, name) => { const fill = el('i'); const e = el('div', { class: `bar ${cls}` }, el('span', { class: 'bar-name', text: name }), el('div', { class: 'bar-track' }, fill)); return { e, fill }; };
    const oppBar = bar('opp', cfg.oppName), meBar = bar('me', save.data.name || 'You');
    const teleName = el('b'), teleTip = el('span'), teleRing = el('div', { class: 'tele-ring' });
    const tele = el('div', { class: 'telegraph', hidden: true }, teleRing, el('div', { class: 'tele-txt' }, teleName, teleTip));
    const msgEl = el('div', { class: 'duel-msg' });
    const statusEl = el('div', { class: 'duel-status' });
    if (net) cfg = { ...cfg, spells: cfg.spells.filter(id => !COOLDOWN[id]) };
    // the four spells to hand (chosen in the spellbook), each with its shape and a ring that shows it recharging
    const slot = id => el('div', { class: 'book-item slot' + (cfg.shapes === false ? ' named' : ''), 'data-id': id, style: `--c:${SPELLS[id].color}; --cd:0` },
      cfg.shapes === false ? el('span', { class: 'slot-name', text: SPELLS[id].name }) : el('span', { class: 'slot-med', html: medallion(id, 66) }),
      el('i', { class: 'cd' }), cfg.shapes === false ? null : el('em', { text: SPELLS[id].name }));
    const book = el('div', { class: 'spellbook slots' }, loadout(cfg.spells).map(slot),
      el('button', { class: 'book-open', 'data-wand': true, title: 'Open your spellbook (B)', 'aria-label': 'Open your spellbook', onclick: () => openBook(), html: '<svg viewBox="0 0 24 24" width="22" height="22" aria-hidden="true"><path d="M4 5.5C4 4.7 4.7 4 5.5 4H11v15H5.5c-.8 0-1.5.5-1.5 1.2zM20 5.5c0-.8-.7-1.5-1.5-1.5H13v15h5.5c.8 0 1.5.5 1.5 1.2z" fill="currentColor"/></svg><span>Book</span>' }));
    const keys = el('div', { class: 'duel-keys', 'aria-hidden': 'true', html: '<span><kbd>Space</kbd> Spark</span><span><kbd>Shift</kbd> Shield</span><span><kbd>A</kbd><kbd>D</kbd> Dodge</span>' });
    const sayEl = el('div', { class: 'duel-say', role: 'status' });
    let sayT = 0;
    const belt = el('div', { class: 'belt' });
    const potionBtns = {};
    for (const id of Object.keys(POTIONS)) {
      if (!stock[id]) continue;
      const p = POTIONS[id], count = el('em', { text: '×' + stock[id] });
      const b = el('button', { class: 'potion', 'data-wand': true, title: p.does, style: `--c:${p.color}`, onclick: () => drink(id) },
        el('span', { class: 'flask flask-pic', html: flaskImg(id, 34) }), el('span', { class: 'potion-name', text: p.name }), count, el('kbd', { text: p.key }));
      potionBtns[id] = { b, count }; belt.append(b);
    }
    const root = el('div', { class: 'duel' }, oppBar.e, sayEl, tele, msgEl, statusEl, meBar.e, belt, book, keys);
    ctx.ui.append(root);
    // you, in the corner of your own bar
    const me = cameo({ cls: 'in-duel' }); root.append(me.el);
    ctx.cleanups.push(() => me.dispose());

    const msg = (text, dur = 1.8) => { msgEl.textContent = text; msgEl.classList.remove('on'); void msgEl.offsetWidth; msgEl.classList.add('on'); msgT = dur; };
    const oppScreen = () => world.project(O3.group.position);
    // the hall's own spell effects (js/spellfx.js, on world.stage): each is a no-op on a stage without them
    const stageFx = (name, ...a) => { const f = st[name]; if (typeof f !== 'function') return null; try { return f.apply(st, a); } catch (e) { console.warn(e); return null; } };
    const sparkle = (...a) => { if (!st.fx) fx.sparkle(...a); };      // the old 2D sparkles, only where the stage has no effects of its own
    const glowBook = id => { me.react(id === 'frostguard' ? 'block' : 'cast'); const e = book.querySelector(`[data-id="${id}"]`); if (e) { e.classList.remove('cast'); void e.offsetWidth; e.classList.add('cast'); } };

    // ----- potions -----
    function drink(id) {
      if (over || !stock[id]) return;
      if (lessonWait && id !== 'healing') { msg('Not that one: the Peppermint Cocoa mends you.'); sfx.fizz(); return; }
      if (lessonWait) { lessonWait = false; lessonEl?.remove(); potionBtns.healing.b.classList.remove('want'); caster.active = !W; setTimeout(() => !over && msg('Good. Now: duel.'), 1900); }
      stock[id]--; stats.potions++;
      if (cfg.consume !== false) usePotion(id);      // drunk is gone: out of your satchel and off your belt (js/satchel.js)
      potionBtns[id].count.textContent = '×' + stock[id];
      if (!stock[id]) potionBtns[id].b.disabled = true;
      sfx.gulp(); tell({ k: 'potion', id }); me.react('drink');
      const r = potionBtns[id].b.getBoundingClientRect();
      fx.sparkle(r.left + r.width / 2, r.top, { n: 26, color: POTIONS[id].color, speed: 220 });
      if (id === 'healing') { P.hp = Math.min(P.max, P.hp + 40); P.burn = 0; msg('Peppermint Cocoa — you feel mended.'); flashVignette('heal'); }
      if (id === 'focus') { P.focus = T + 10; msg('Gingerbread Tonic — the world slows down.'); }
      if (id === 'thunder') { P.strong = T + 12; msg('Thunderbrew — your wand crackles!'); }
    }
    const onKey = e => {
      if (e.repeat || bookOpen() || (e.target && e.target.closest && e.target.closest('input, textarea'))) return;
      const k = e.key, id = Object.keys(POTIONS).find(p => POTIONS[p].key === k);
      if (id) drink(id);
      else if (k === ' ') { e.preventDefault(); spark(); }
      else if (k === 'Shift' || k === 'q' || k === 'Q') quickGuard();
      else if (k === 'a' || k === 'A' || k === 'ArrowLeft') { e.preventDefault(); dodge(-1); }
      else if (k === 'd' || k === 'D' || k === 'ArrowRight') { e.preventDefault(); dodge(1); }
      else if (k === 'b' || k === 'B') { e.preventDefault(); openBook(); }
    };
    addEventListener('keydown', onKey);
    // a duel with a practice partner waits while the spellbook is open; a live one does not
    const onBook = () => { if (!net) paused = true; caster.active = false; };
    const offBook = () => {
      paused = false; caster.active = !W && !lessonWait;
      book.querySelectorAll('.slot').forEach(e => e.remove());            // the four to hand may have changed
      book.prepend(...loadout(cfg.spells).map(slot));
    };
    bookBus.addEventListener('open', onBook); bookBus.addEventListener('close', offBook);
    const unhook = () => { bookBus.removeEventListener('open', onBook); bookBus.removeEventListener('close', offBook); };
    ctx.cleanups.push(() => { removeEventListener('keydown', onKey); unhook(); dropCrate(); document.body.classList.remove('is-dark', 'is-frozen', 'is-wracking', 'is-aloft', 'dodging'); });

    // ----- damage -----
    function hurtPlayer(d, why) {
      P.hp -= d; stats.hits++; st.shake = Math.min(1, st.shake + .6); me.react('hit');
      sfx.hurt(); flashVignette('hurt');
      if (why) msg(why);
    }
    function hurtOpp(d, quiet) {
      O.hp -= d;
      if (quiet) return;
      O.flash = .25; sfx.hit();
      const p = oppScreen();
      floatText('−' + Math.round(d), p.x + rand(-30, 30), p.y - 40, '#ffd27a', 30);
      sparkle(p.x, p.y, { n: 18, color: '#ffb070', speed: 260 });
      while (phaseIx + 1 < cfg.phases.length && O.hp / O.max <= cfg.phases[phaseIx + 1].below) { phaseIx++; if (phase().taunt && O.hp > 0) msg(phase().taunt, 2.4); }
    }
    // `look`: 'ice' (Rimebind), 'stun' (Stillstrike) or none, for how the opponent shows it
    function stagger(text, { dur = cfg.staggerDur, look = null, quiet = false } = {}) {
      if (O.A && O.A.bolt) killBolt(O.A.bolt);
      O.stagger = Math.max(O.state === 'stagger' ? O.stagger : 0, dur); O.state = 'stagger'; O.A = null; O.look = look;
      msg(text + (canDisarm ? ' Now — Unmitten!' : ' Strike now!'), 2.2);
      if (!look) stageFx('impact', 'frostguard', 'stagger');
      if (!quiet) sfx.block();
      tell({ k: 'stagger', dur });
    }

    // ----- bolts -----
    function shoot(from, to, color, dur, slowable, done, size, id) {
      const h = id ? stageFx('cast', id, from, to, dur) : null;       // the spell's own effect, moved on this duel's clock
      const b = { g: h ? null : st.makeBolt(color, size), fx: h, from, to, t: 0, dur, slowable, done };
      if (b.g) b.g.position.copy(from);
      bolts.push(b);
      return b;
    }
    function killBolt(b) { if (!b || b.dead) return; b.dead = true; if (b.g) st.scene.remove(b.g); if (b.fx) b.fx.cancel(); }
    const myWandTip = () => st.camera.position.clone().add(V(.3, -.35, -.9));
    const myFace = () => st.camera.position.clone().add(V(0, -.1, -.5));

    // ----- opponent -----
    function choose() {
      const ph = phase();
      if (T - O.lastShield > 6 && Math.random() < ph.shieldChance) { O.shield = T + 2.4; O.lastShield = T; O.timer = 2.6 * PACE; sfx.shield(); return; }
      // between its big spells, a quick spark or two to keep you honest
      if (cfg.sparks !== false && O.last !== 'spark' && Math.random() < (ph.sparks ?? .3)) {
        O.last = 'spark';
        O.A = { type: 'spark', t: 0, windup: .22 * SLOW, launched: false, fly: 0, travel: .32, resolved: false, bolt: null };
        O.state = 'windup'; return;
      }
      const w = { ...ph.attacks };
      if (T < P.dark) delete w.dark;
      if (T < P.lock) delete w.lock;
      if (O.last && O.last !== 'bolt' && w[O.last]) w[O.last] *= .25;
      const type = weighted(w);
      O.last = type;
      O.A = { type, t: 0, windup: ph.windup * PACE * SLOW * (type === 'rubble' ? 1.3 : type === 'bolt' ? 1 : type === 'freeze' ? 1.18 : 1.12), launched: false, fly: 0, travel: type === 'dark' || type === 'lock' ? .25 : .5, resolved: false, bolt: null };
      O.state = 'windup'; sfx.warn();
    }
    function launch(A) {
      A.launched = true;
      if (A.type === 'bolt' || A.type === 'fire' || A.type === 'disarm' || A.type === 'freeze' || A.type === 'spark') { A.type === 'freeze' ? sfx.freeze() : sfx.cast(); A.bolt = shoot(st.tipWorld(), myFace(), ATTACKS[A.type].color, A.travel, true, null, A.type === 'fire' || A.type === 'freeze' ? 1.1 : A.type === 'spark' ? .45 : .8, 'rival:' + A.type); }
      else if (A.type === 'rubble') sfx.boom();
    }
    function settle() { O.A = null; if (O.state === 'windup') { O.state = 'idle'; const g = phase().gap; O.timer = rand(g[0], g[1]) * PACE * 1.15 * (T < P.dark ? .7 : 1); } }
    function impact(A) {
      if (A.resolved) return;
      A.resolved = true;
      if (T < P.dodge && A.type !== 'dark' && A.type !== 'lock') {        // you stepped out of its way
        if (A.type === 'rubble') st.rock.visible = false;
        if (A.bolt) killBolt(A.bolt);
        msg('Dodged!', .9); sfx.click(); tell({ k: 'res', r: 'dodged' }); settle(); return;
      }
      const shielded = T < P.shieldUntil, perfect = shielded && T - P.shieldAt < .95;
      stageFx('impact', 'rival:' + A.type, A.type === 'disarm' ? (A.open ? 'disarmed' : 'shielded') : A.type === 'freeze' ? 'frozen' : shielded ? 'shielded' : A.type === 'fire' ? 'burning' : 'hit');
      // a live rival's spell may be doubled by Thunderbrew, hits harder if it caught you staggered, and
      // hardest of all while Driftaloft has you in the air (it slams you down)
      const aloft = T < P.aloft;
      const k = (A.pow || 1) * (A.open ? 1.5 : 1) * (aloft ? 1.35 : 1);
      if (aloft && A.type !== 'dark' && A.type !== 'lock') { P.aloft = -9; P.stun = Math.min(P.stun, T + .4); st.shake = Math.min(1, st.shake + .8); stageFx('levitate', false, 'me'); }
      const dmg = { bolt: cfg.dmg.bolt * k, fire: cfg.dmg.fire * k, rubble: cfg.dmg.rubble * k, spark: (cfg.dmg.spark ?? 4) * k };
      if (A.type === 'spark') {
        if (shielded) { sfx.block(); tell({ k: 'res', r: 'block' }); }
        else hurtPlayer(dmg.spark, aloft ? 'Slammed back down!' : null);
        settle(); return;
      }
      if (A.type === 'disarm') {
        if (A.open) { hurtPlayer(30 * (A.pow || 1), 'Disarmed! Your wand spins out of your mittens.'); P.stun = Math.max(P.stun, T + 1.7); tell({ k: 'res', r: 'disarmed' }); }
        else { msg('Unmitten glances off — you were ready for it.', 1.4); sfx.block(); tell({ k: 'res', r: 'parried' }); }
      } else if (A.type === 'bolt') {
        if (shielded) {
          const c = { x: fx.W / 2, y: fx.H / 2 };
          sparkle(c.x, c.y, { n: 40, color: '#9fd0ff', speed: 420 });
          if (perfect && !A.reflected) { stats.perfect++; stagger('Perfect block!'); return; }
          sfx.block(); msg('Blocked.'); tell({ k: 'res', r: 'block' });
        } else hurtPlayer(dmg.bolt, 'The hex strikes you!');
      } else if (A.type === 'fire') {
        if (shielded) hurtPlayer(5, 'Your shield holds, but the heat gets through.');
        else { hurtPlayer(dmg.fire, 'You are scorched! Thawsplash douses fire.'); P.burn = 3; }
      } else if (A.type === 'rubble') {
        st.rock.visible = false;
        if (shielded) hurtPlayer(8, 'Your shield buckles under the stone.');
        else hurtPlayer(dmg.rubble, 'The stone crashes down on you!');
        sfx.boom();
      } else if (A.type === 'freeze') {
        P.frozen = T + 3.2; sfx.freeze();
        hurtPlayer(6, shielded ? 'The frost creeps round your shield. Frozen! Only Hearthflare will thaw you.' : 'Frozen solid! Only Hearthflare will thaw you.');
      } else if (A.type === 'dark') { P.dark = T + 9; sfx.dark(); msg('Darkness! Cast Candelume.', 2.4); tell({ k: 'res', r: 'dark' }); }
      else if (A.type === 'lock') { P.lock = T + 10; sfx.dark(); msg('Your attacks are sealed! Cast Ribbonundo.', 2.4); }
      settle();
    }
    function counter(A, text) {
      A.resolved = true; stats.counters++;
      killBolt(A.bolt);
      stagger(text);
    }

    // ----- your spells -----
    // a spell that has to recharge: false (and a fizz) if it is not ready yet
    function ready(id) {
      if (!COOL[id]) return true;
      if (T < (P.cd[id] || -9)) { sfx.fizz(); msg(`${SPELLS[id] ? SPELLS[id].name : 'That'} is recharging…`, .7); return false; }
      P.cd[id] = T + COOL[id];
      return true;
    }
    function strike(id) {
      if (T < P.lock) { sfx.fizz(); msg('Your wand is sealed — Ribbonundo first!'); return; }
      if (!ready(id)) return;
      if (net) { attack(id); return; }
      shoot(myWandTip(), O3.group.position.clone(), new world.THREE.Color(SPELLS[id].color).getHex(), .42, false, () => land(id), .7, id);
    }
    // Against a live rival a spell is not settled here: it is sent across, where they see it coming
    // and get their chance to answer. One spell in the air at a time (Unmitten keeps its own count,
    // so an opening can always be taken).
    function attack(id) {
      const type = VERSUS.casts[id], quick = type === 'disarm';
      const air = VERSUS.windup[type] + VERSUS.travel[type];
      tell({ k: 'atk', type, pow: T < P.strong ? 2 : 1 });
      const hex = new world.THREE.Color(SPELLS[id].color).getHex();
      if (type === 'rubble') { sfx.boom(); msg('Up comes a crate — and over it goes!', 1.6); }
      else if (type === 'dark') msg('You send a gust at their candles…', 1.6);
      else shoot(myWandTip(), O3.group.position.clone(), hex, quick ? .5 : air * .92, false, null, type === 'fire' ? 1 : .7, id);
    }
    // ----- a live rival's moves -----
    function begin(m) {
      // a computer opponent's spells come slower the easier it is (cfg.rivalPace): Easy gives as long a warning as class does
      const rp = cfg.rivalPace || 1, wind = m.type === 'spark' ? .05 + .25 * (rp - 1) : VERSUS.windup[m.type] * rp;
      O.A = { type: m.type, t: 0, windup: m.open ? .35 * rp : wind, launched: false, fly: 0, travel: VERSUS.travel[m.type] * (1 + (rp - 1) * .4), resolved: false, bolt: null, pow: m.pow, open: m.open };
      O.state = 'windup'; sfx.warn();
    }
    function heard(m) {
      if (over) return;
      const p = oppScreen();
      switch (m.k) {
        case 'atk': if (incoming.length < 3) incoming.push({ type: m.type, pow: m.pow === 2 ? 2 : 1, open: T < P.stun }); break;
        case 'shield': O.shield = T + m.dur; O.lastShield = T; sfx.shield(); break;
        case 'hp': {
          const drop = O.hp - m.hp;
          O.hp = m.hp;
          if (drop >= 1) O.flash = .25;
          if (drop >= 3 && O.state === 'aloft') {        // a hit while you hold them in the air slams them down, as in practice
            O.state = 'stagger'; O.stagger = 1.1; O.aloft = 0; O.look = null;
            stageFx('levitate', false); stageFx('impact', null, 'slammed');
            st.shake = Math.min(1, st.shake + .9); sfx.boom(); msg('Slammed!', 1.4);
            floatText('−' + Math.round(drop), p.x + rand(-30, 30), p.y - 40, '#ffd27a', 30);
          } else if (drop >= 3) { sfx.hit(); floatText('−' + Math.round(drop), p.x + rand(-30, 30), p.y - 40, '#ffd27a', 30); sparkle(p.x, p.y, { n: 18, color: '#ffb070', speed: 260 }); stageFx('impact', null, 'hit'); }
          break;
        }
        case 'stagger': P.stun = T + m.dur; st.shake = Math.min(1, st.shake + .5); sfx.block(); msg('They turned your spell aside — you are staggered!', 2.2); break;
        case 'dmg': sfx.boom(); hurtPlayer(m.n, 'Your own stone comes flying back at you!'); break;
        case 'res':
          if (m.r === 'block') { sfx.block(); sparkle(p.x, p.y, { n: 24, color: '#9fd0ff', speed: 300 }); stageFx('impact', null, 'shielded'); msg('They blocked it.', 1.4); }
          else if (m.r === 'parried') msg('Unmitten glances off — it needs an opening.', 1.8);
          else if (m.r === 'disarmed') { stageFx('impact', 'unmitten', 'disarmed'); O.state = 'away'; O.away = 1.7; O.stagger = 0; O.A = null; sfx.success(); msg('Disarmed! Their wand spins away.', 1.8); }
          else if (m.r === 'dark') msg('Their candles are out!', 1.6);
          else if (m.r === 'dodged') msg('They dodged it.', 1.1);
          break;
        case 'potion': {
          const pn = POTIONS[m.id];
          if (!pn) break;
          sfx.gulp(); msg(`Your rival drinks ${pn.name}!`, 1.8);
          if (m.id === 'thunder') O.strong = T + 12;
          fx.sparkle(p.x, p.y, { n: 30, color: pn.color, speed: 240 });
          break;
        }
        case 'say': { const t = String(m.text || '').slice(0, 90); if (t) { sayEl.textContent = t; sayEl.classList.add('on'); sayT = 3.2; } break; }
        case 'lift': {
          const d = clamp(+m.dur || LIFT, .5, 2.5);
          P.stun = Math.max(P.stun, T + d); P.aloft = T + d; st.shake = Math.min(1, st.shake + .4); stageFx('levitate', true, 'me');
          msg('Driftaloft! You are lifted off your feet!', 1.8); sfx.warn();
          break;
        }
        case 'lost': O.hp = 0; end(true); break;
        case 'gone': end(null); break;
      }
    }
    if (net) { net.onMove = heard; ctx.cleanups.push(() => { if (net.onMove === heard) net.onMove = null; }); }

    // ----- the quick moves: a spark, a snap shield, a sidestep -----
    function canMove() { return !over && !paused && !lessonWait && !W && T >= P.stun && T >= P.frozen; }
    function spark() {
      if (!canMove()) { if (!over && !paused) sfx.fizz(); return; }
      if (T < P.lock) { sfx.fizz(); msg('Your wand is sealed — Ribbonundo first!', 1.1); return; }
      if (T < (P.cd.spark || -9)) return;
      P.cd.spark = T + COOL.spark; stats.used.add('spark'); sfx.cast(); me.react('cast');
      if (net) { tell({ k: 'atk', type: 'spark', pow: T < P.strong ? 2 : 1 }); shoot(myWandTip(), O3.group.position.clone(), 0xffe08a, .3, false, null, .4, 'spark'); return; }
      shoot(myWandTip(), O3.group.position.clone(), 0xffe08a, .26, false, () => land('spark'), .4, 'spark');
    }
    function quickGuard() {
      if (!canMove() || T < (P.cd.guard || -9)) return;
      P.cd.guard = T + COOL.guard;
      cast('frostguard');
    }
    function dodge(dir) {
      if (!canMove() || T < (P.cd.dodge || -9)) return;
      P.cd.dodge = T + COOL.dodge; P.dodge = T + .6; stats.dodges = (stats.dodges || 0) + 1;
      sfx.click();
      document.body.style.setProperty('--dodge', dir);
      document.body.classList.remove('dodging'); void document.body.offsetWidth; document.body.classList.add('dodging');
      setTimeout(() => document.body.classList.remove('dodging'), 460);
    }
    // ----- Driftaloft: catch what is thrown at you, lift a staggered rival, or throw something at them -----
    function lift() {
      if (!ready('driftaloft')) return;
      sfx.cast(); msg('Lifted off their feet — strike now!', 1.6);
      if (net) tell({ k: 'lift', dur: LIFT });
      if (O.A && O.A.bolt) killBolt(O.A.bolt);
      O.state = 'aloft'; O.aloft = LIFT; O.stagger = 0; O.A = null;
      stageFx('levitate', true); stageFx('impact', 'driftaloft', 'levitated');
    }
    function makeCrate() {
      if (crate) return crate;
      const T3 = world.THREE, g = new T3.Group();
      const wood = new T3.MeshStandardMaterial({ color: 0x8a5a32, roughness: .85 }), band = new T3.MeshStandardMaterial({ color: 0x3a2a1e, roughness: .6, metalness: .3 });
      g.add(new T3.Mesh(new T3.BoxGeometry(.62, .62, .62), wood));
      for (const y of [-.22, .22]) { const b = new T3.Mesh(new T3.BoxGeometry(.66, .07, .66), band); b.position.y = y; g.add(b); }
      const l = new T3.PointLight(0xbfe3ff, 6, 4); g.add(l);
      st.scene.add(g); g.visible = false;
      return (crate = g);
    }
    function dropCrate() { if (crate) { st.scene.remove(crate); crate = null; } hurling = null; }
    function hurl() {
      if (!ready('driftaloft')) return;
      if (net) { attack('driftaloft'); return; }
      sfx.cast(); msg('Up comes a crate — and away!', 1.2);
      const fromFx = stageFx('prop');
      const c = makeCrate(), from = myWandTip().add(V(0, -.7, -.4));
      c.position.copy(from); c.visible = true;
      hurling = { t: 0, from, to: O3.group.position.clone(), dur: .6, viaStage: !!fromFx };
      if (fromFx) { c.visible = false; stageFx('hurl', O3.group.position.clone(), .6); }
    }
    function land(id) {
      if (over) return;
      if (O.state === 'away') return;
      if (O.state === 'aloft') {                        // anything that lands while they are in the air slams them down
        const k = T < P.strong ? 2 : 1, d = ({ spark: 6, snowbolt: 18, hearthflare: 14, unmitten: 16, stillstrike: 12, hurl: 22 }[id] || 10) * 1.6 * k;
        O.state = 'stagger'; O.stagger = 1.1; O.aloft = 0; O.look = null;
        stageFx('levitate', false); stageFx('impact', id, 'slammed');
        st.shake = Math.min(1, st.shake + .9); sfx.boom(); msg('Slammed!', 1.4);
        hurtOpp(d);
        return;
      }
      if (id === 'spark' || id === 'hurl') {
        const k = T < P.strong ? 2 : 1;
        if (T < O.shield && id === 'spark') { sfx.block(); const p = oppScreen(); sparkle(p.x, p.y, { n: 10, color: '#9fd0ff', speed: 200 }); stageFx('impact', id, 'shielded'); return; }
        if (id === 'hurl') { st.shake = Math.min(1, st.shake + .5); sfx.boom(); }
        const d = (id === 'spark' ? 4 : T < O.shield ? 8 : 18) * k * (O.state === 'stagger' ? 1.5 : 1);
        if (id === 'hurl' && T < O.shield) msg('Their shield buckles under the crate.', 1.4);
        stageFx('impact', id, id === 'hurl' ? 'knocked' : 'hit');
        hurtOpp(d);
        return;
      }
      if (id === 'rimebind') {                         // no shield stops it
        if (T < O.shield) msg('Rimebind slips straight past the shield!', 1.6);
        sfx.freeze(); hurtOpp(4 * (T < P.strong ? 2 : 1));
        const p = oppScreen(); sparkle(p.x, p.y, { n: 50, color: '#bff6ff', speed: 300, grav: 40 }); stageFx('impact', id, 'frozen');
        if (O.hp > 0) stagger('Frozen in their tracks!', { dur: 3.6, look: 'ice', quiet: true });
        return;
      }
      if (T < O.shield) {
        sfx.block();
        const p = oppScreen(); sparkle(p.x, p.y, { n: 24, color: '#9fd0ff', speed: 300 }); stageFx('impact', id, 'shielded');
        if (cfg.reflect && (id === 'snowbolt' || id === 'stillstrike') && O.state === 'idle') {
          msg('Reflected — block it!', 1.6);
          O.A = { type: 'bolt', t: 0, windup: 0, launched: true, fly: 0, travel: .9, resolved: false, reflected: true };
          O.A.bolt = shoot(O3.group.position.clone(), myFace(), 0xff6a6a, .9, true, null, .8, 'rival:bolt');
          O.state = 'windup';
        } else msg('Their shield soaks it up — wait for it to drop.', 1.6);
        return;
      }
      const strong = T < P.strong ? 2 : 1;
      let dmg = { snowbolt: 12, hearthflare: 7, unmitten: 5, stillstrike: 6 }[id] * strong;
      if (id === 'stillstrike') {                      // stuns, and breaks off whatever they were winding up
        sfx.stun(); hurtOpp(dmg); stageFx('impact', id, 'stunned');
        if (O.hp > 0) stagger(O.A && !O.A.launched ? 'Stunned mid-spell!' : 'Stunned!', { dur: cfg.staggerDur + .8, look: 'stun', quiet: true });
        return;
      }
      if (O.state === 'stagger') {
        if (id === 'unmitten') {
          dmg = 30 * strong; O.state = 'away'; O.away = 1.7; O.stagger = 0;
          msg('Disarmed! Their wand spins away.', 1.8); sfx.success();
        } else dmg *= 1.5;
      } else if (id === 'unmitten') msg('Parried. Unmitten needs an opening — block or counter first.', 2.2);
      if (id === 'hearthflare') O.burn = 4;
      stageFx('impact', id, O.state === 'away' ? 'disarmed' : id === 'hearthflare' ? 'burning' : 'hit');
      hurtOpp(dmg);
    }
    function cast(id) {
      if (over || W) return;
      if (T < P.stun) { sfx.fizz(); msg('Staggered — your wand will not answer yet.', 1.1); return; }
      if (T < P.frozen && id !== 'hearthflare') { sfx.fizz(); msg('Frozen! Only Hearthflare will thaw you.', 1.3); return; }
      if (COOLDOWN[id] && T < (P.cd[id] || -9)) { sfx.fizz(); msg(`${SPELLS[id].name} is not ready yet (${Math.ceil(P.cd[id] - T)}s).`, 1.2); return; }
      stats.used.add(id); glowBook(id);
      const A = O.A && !O.A.resolved ? O.A : null;
      switch (id) {
        case 'hearthflare':
          if (A && A.type === 'freeze') { counter(A, 'The frost melts away!'); sparkle(fx.W / 2, fx.H * .45, { n: 50, color: '#ffb066', speed: 380 }); }
          else if (T < P.frozen) { P.frozen = -9; sfx.flare ? sfx.flare() : sfx.cast(); msg('You thaw out.', 1.2); flashVignette('heal'); }
          else strike(id);
          break;
        case 'stillstrike': case 'rimebind':
          if (T < P.lock) { sfx.fizz(); msg('Your wand is sealed — Ribbonundo first!'); return; }
          P.cd[id] = T + COOLDOWN[id]; strike(id); break;
        case 'wrackthorn':
          if (T < P.lock) { sfx.fizz(); msg('Your wand is sealed — Ribbonundo first!'); return; }
          W = { t: 0, off: 0, tick: 0, dealt: 0, seed: rand(0, 6), x: 0, y: 0, r: 0 };
          W.fx = stageFx('cast', 'wrackthorn', myWandTip(), O3.group.position.clone(), 99);
          caster.active = false; sfx.wrack();
          msg('Wrackthorn! Hold your wand on them!', 1.6);
          break;
        case 'frostguard': P.shieldUntil = T + cfg.shieldDur; P.shieldAt = T; sfx.shield(); tell({ k: 'shield', dur: cfg.shieldDur }); stageFx('cast', id, null, null, cfg.shieldDur); break;
        case 'snowbolt': case 'unmitten': strike(id); break;
        case 'thawsplash':
          if (A && A.type === 'fire') { counter(A, 'Doused!'); sparkle(fx.W / 2, fx.H * .45, { n: 50, color: '#7fd0ff', speed: 380 }); }
          else if (P.burn > 0) { P.burn = 0; msg('The flames on your robes go out.'); }
          else if (net) { if (ready(id)) attack(id); }
          else { msg('Water splashes across the flagstones.', 1.2); const to = O3.group.position.clone().setY(.05).add(V(0, 0, 1.2)); stageFx('cast', id, myWandTip(), to, .45)?.done.then(ok => ok && !over && st.fx.burst('water', to, .8)); }
          break;
        case 'candelume':
          if (A && A.type === 'dark') counter(A, 'The shadow burns away!');
          else if (T < P.dark) { P.dark = -9; msg('Light returns.'); }
          flashVignette('light'); stageFx('cast', id, myWandTip(), null, .5);
          break;
        case 'ribbonundo':
          if (A && A.type === 'lock') counter(A, 'The seal shatters!');
          else if (T < P.lock) { P.lock = -9; msg('Your wand is free.'); }
          else msg('Nothing here is locked.', 1.2);
          break;
        case 'driftaloft':
          if (A && A.type === 'rubble') {
            A.resolved = true; stats.counters++;
            rockFly = { t: 0, from: st.rock.position.clone() };
            msg('Caught — and thrown back!', 1.8);
          } else if (O.state === 'stagger' || O.state === 'aloft') lift();
          else hurl();
          break;
      }
    }
    const caster = makeCaster(ctx, { allowed: () => cfg.spells, onCast: cast, hold: .26 });
    // The potion lesson (Defence class): you start the duel hurt, the dummy holds still, and the Peppermint Cocoa
    // on your belt glows until you drink it. Drunk, it mends you, it is gone from your satchel, and the duel begins.
    if (cfg.lesson === 'potion' && potionBtns.healing) {
      lessonWait = true; caster.active = false;
      P.hp = 38; meBar.fill.style.width = '38%';
      potionBtns.healing.b.classList.add('want');
      lessonEl = el('div', { class: 'duel-teach', role: 'status', html: `<b>You are hurt.</b> Drink the Peppermint Cocoa on your belt: ${wand.mode === 'camera' ? 'hold your wand over it' : 'click it, or press <kbd>1</kbd>'}.` });
      root.append(lessonEl);
    }
    if (location.hostname === 'localhost') window.__duel = { cast, spark, dodge, quickGuard, O, P, get W() { return W; }, get T() { return T; }, caster };   // for testing
    const offShield = ctx.onDraw(shieldDrawer(() => (st.fx ? 0 : clamp((P.shieldUntil - T) / .35, 0, 1))));     // the stage draws your shield itself
    function endWrack(text) {
      if (!W) return;
      if (W.dealt >= 1) { const p = oppScreen(); floatText('−' + Math.round(W.dealt), p.x + rand(-30, 30), p.y - 40, '#ff6a9a', 30); }
      if (W.fx) W.fx.cancel();
      W = null; P.cd.wrackthorn = T + COOLDOWN.wrackthorn; caster.active = true; O.look = O.state === 'stagger' ? O.look : null;
      if (text) msg(text, 1.6);
    }
    // the curse: a thorned beam from your wand to a mark that wanders over them, faster the longer you hold it
    const offWrack = ctx.onDraw(g => {
      if (!W) return;
      const a = 1 - clamp(W.off / WRACK.slip, 0, 1) * .6, x0 = fx.W * .62, y0 = fx.H * 1.02;
      g.save(); g.globalCompositeOperation = 'lighter';
      if (!W.fx) for (const [w, col] of [[14, `rgba(208,48,106,${.18 * a})`], [5, `rgba(255,90,150,${.55 * a})`], [2, `rgba(255,220,235,${.9 * a})`]]) {
        g.strokeStyle = col; g.lineWidth = w; g.beginPath(); g.moveTo(x0, y0);
        const n = 18;
        for (let i = 1; i <= n; i++) { const k = i / n, j = i < n ? (Math.random() - .5) * 26 * Math.sin(k * Math.PI) : 0; g.lineTo(lerp(x0, W.x, k) + j, lerp(y0, W.y, k) + j * .6); }
        g.stroke();
      }
      g.strokeStyle = `rgba(255,120,170,${.85 * a})`; g.lineWidth = 2.5;
      g.beginPath(); g.arc(W.x, W.y, W.r, 0, 7); g.stroke();
      for (let i = 0; i < 8; i++) { const t = i * Math.PI / 4 + W.t * 2.5; g.beginPath(); g.moveTo(W.x + Math.cos(t) * W.r, W.y + Math.sin(t) * W.r); g.lineTo(W.x + Math.cos(t) * (W.r + 11), W.y + Math.sin(t) * (W.r + 11)); g.stroke(); }
      g.restore();
    });

    // ----- main loop -----
    const offU = ctx.onUpdate(dt => {
      if (over || paused || lessonWait) return;
      T += dt;
      const ds = dt * (T < P.focus ? .5 : 1);
      if (O.burn > 0) { O.burn -= dt; hurtOpp(3 * dt, true); }
      if (W) {
        W.t += dt;
        const c = oppScreen(), H = fx.H, amp = H * (.03 + .014 * W.t);
        W.x = c.x + Math.sin(W.t * 2.3 + W.seed) * amp + Math.sin(W.t * 5.3) * amp * .35;
        W.y = c.y - H * .04 + Math.cos(W.t * 1.9 + W.seed) * amp * .8;
        W.r = H * Math.max(.05, .1 - .006 * W.t);
        if (W.fx) W.fx.aim(world.pointOnPlaneZ(W.x / fx.W, W.y / H, O3.base.z), myWandTip());
        const on = wand.visible && Math.hypot(wand.x * fx.W - W.x, wand.y * H - W.y) < W.r;
        W.off = on || W.t < WRACK.grace ? 0 : W.off + dt;
        const k = T < P.strong ? 2 : 1, d = WRACK.dmg * k * dt;
        hurtOpp(d, true); W.dealt += d; O.flash = .08; O.look = 'wrack';
        P.hp -= WRACK.cost * dt;                     // it bleeds you too
        W.tick -= dt; if (W.tick <= 0) { W.tick = .34; sfx.wrack(); const p = oppScreen(); sparkle(p.x, p.y, { n: 6, color: '#ff4a8a', speed: 160 }); }
        if (W.dealt >= 10) { floatText('−' + Math.round(W.dealt), c.x + rand(-30, 30), c.y - 40, '#ff6a9a', 26); W.dealt = 0; }
        if (O.A && !O.A.launched) O.A.t = Math.max(0, O.A.t - dt * .6);     // too disoriented to finish a spell
        if (O.state === 'idle') O.timer += dt;
        if (W.off > WRACK.slip) endWrack('The curse slips from your grasp.');
        else if (P.hp <= 0 || O.hp <= 0) endWrack();
      }
      if (P.burn > 0) { P.burn -= dt; P.hp -= 2 * dt; }

      if (O.state === 'idle') {
        if (net) { if (incoming.length) begin(incoming.shift()); }
        else { O.timer -= ds; if (O.timer <= 0) choose(); }
      }
      else if (O.state === 'windup') {
        const A = O.A;
        if (!A) settle();
        else if (!A.launched) { A.t += ds; if (A.t >= A.windup) launch(A); }
        else { A.fly += ds; if (A.fly >= A.travel) impact(A); }
        if (A && A.resolved && O.state === 'windup') settle();
      } else if (O.state === 'stagger') { O.stagger -= dt; if (O.stagger <= 0) { O.state = 'idle'; O.timer = rand(.8, 1.5); } }
      else if (O.state === 'away') { O.away -= dt; if (O.away <= 0) { O.state = 'idle'; O.timer = rand(.9, 1.6) * PACE * 1.4; } }
      else if (O.state === 'aloft') { O.aloft -= dt; if (O.aloft <= 0) { O.state = 'stagger'; O.stagger = .5; stageFx('levitate', false); sfx.boom(); st.shake = Math.min(1, st.shake + .4); } }

      // a crate on its way across the hall
      if (hurling) {
        hurling.t += dt / hurling.dur;
        const k = clamp(hurling.t, 0, 1);
        if (crate && !hurling.viaStage) { crate.position.lerpVectors(hurling.from, hurling.to, k); crate.position.y += Math.sin(k * Math.PI) * 1.1; crate.rotation.x += dt * 9; crate.rotation.y += dt * 5; }
        if (hurling.t >= 1) { hurling = null; if (crate) crate.visible = false; land('hurl'); }
      }

      // opponent wand pose
      const g = O3.group, A = O.A, col = A ? ATTACKS[A.type].color : 0xff4a5a;
      let rx = Math.PI * .62, rz = Math.sin(T * .9) * .12, px = O3.base.x + Math.sin(T * .7) * .3, py = O3.base.y + Math.sin(T * 1.6) * .08, aura = .01;
      if (O.state === 'windup' && A) {
        const k = A.launched ? 1 : clamp(A.t / A.windup, 0, 1);
        rx = lerp(Math.PI * .62, Math.PI * .94, k); rz = Math.sin(T * 14) * .05 * k;
        aura = A.launched ? .3 : .25 + k * 1.5 + Math.sin(T * 20) * .06;
      } else if (O.state === 'aloft') { rx = Math.PI * .5 + Math.sin(T * 2.2) * .3; rz = Math.sin(T * 3) * .7; py += 1.35 + Math.sin(T * 4) * .08; aura = .5; }
      else if (O.state === 'stagger' && O.look === 'ice') { rx = Math.PI * .5; rz = 0; py -= .1; px = g.position.x; aura = .4; }
      else if (O.state === 'stagger') { rx = Math.PI * .3; rz = Math.sin(T * 6) * .6; py -= .35; }
      else if (O.state === 'away') { py += 2.6; rz = T * 14; }
      if (W) { rz += Math.sin(T * 31) * .22; px += Math.sin(T * 23) * .08; }
      O3.state = O.state === 'aloft' ? 'stagger' : O.state; O3.aloft = O.state === 'aloft'; O3.look = W ? 'wrack' : O.state === 'stagger' ? O.look : null; O3.windup = O.state === 'windup' && A ? (A.launched ? 1 : clamp(A.t / A.windup, 0, 1)) : 0;
      g.rotation.x = lerp(g.rotation.x, rx, .12); g.rotation.z = O.state === 'away' ? rz : lerp(g.rotation.z, rz, .2);
      g.position.set(lerp(g.position.x, px, .1), lerp(g.position.y, py, .1), O3.base.z);
      const auraCol = O3.look === 'ice' ? 0xa8f0ff : O3.look === 'wrack' ? 0xd0306a : col;
      O3.aura.material.color.setHex(auraCol); O3.auraLight.color.setHex(auraCol);
      O3.aura.scale.setScalar(lerp(O3.aura.scale.x, aura, .25)); O3.auraLight.intensity = aura * 6;
      O3.shield.material.opacity = lerp(O3.shield.material.opacity, T < O.shield ? .55 : 0, .15);
      O3.stars.visible = O.state === 'stagger' && O.look !== 'ice';
      O.flash = Math.max(0, O.flash - dt);
      O3.wandMesh.userData.shaft.material.emissive.setHex(O3.look === 'ice' ? 0x3a8aa0 : O3.look === 'wrack' ? 0x6a0a2a : O.flash > 0 ? 0xff5030 : O.burn > 0 ? 0x7a2a00 : 0x000000);

      // falling stone
      if (A && A.type === 'rubble' && !A.resolved) {
        st.rock.visible = true;
        const k = clamp(A.t / A.windup, 0, 1);
        st.rock.scale.setScalar(.3 + k * .8);
        st.rock.position.set(Math.sin(T * 30) * .04 * (1 - A.fly), A.launched ? lerp(5.2, 2.0, A.fly / A.travel) : 5.2, -2.6);
        st.rock.rotation.x += dt; st.rock.rotation.y += dt * .7;
      } else if (rockFly) {
        rockFly.t += dt / .55;
        st.rock.position.lerpVectors(rockFly.from, O3.group.position, clamp(rockFly.t, 0, 1));
        st.rock.rotation.x += dt * 8;
        if (rockFly.t >= 1) {
          rockFly = null; st.rock.visible = false; sfx.boom(); stageFx('impact', 'hurl', 'knocked');
          if (net) { tell({ k: 'dmg', n: 22 * (T < P.strong ? 2 : 1) }); stagger('Direct hit!'); }
          else { hurtOpp(22 * (T < P.strong ? 2 : 1)); if (O.hp > 0) stagger('Direct hit!'); }
        }
      } else st.rock.visible = false;

      // bolts in flight
      for (let i = bolts.length - 1; i >= 0; i--) {
        const b = bolts[i];
        if (b.dead) { bolts.splice(i, 1); continue; }
        b.t += (b.slowable ? ds : dt) / b.dur;
        if (b.fx) b.fx.seek(b.t); else b.g.position.lerpVectors(b.from, b.to, clamp(b.t, 0, 1));
        if (b.t >= 1) { killBolt(b); bolts.splice(i, 1); if (b.done) b.done(); }
      }

      // interface
      oppBar.fill.style.width = clamp(O.hp / O.max, 0, 1) * 100 + '%';
      meBar.fill.style.width = clamp(P.hp / P.max, 0, 1) * 100 + '%';
      meBar.e.classList.toggle('low', P.hp < 30);
      const showTele = O.state === 'windup' && A && !A.resolved && !A.reflected;
      tele.hidden = !showTele;
      if (showTele) tele.classList.toggle('heavy', HEAVY.has(A.type) || (A.type === 'disarm' && !!A.open));
      if (showTele) {
        const p = world.project(st.tipWorld());
        tele.style.left = p.x + 'px'; tele.style.top = (p.y - fx.H * .13) + 'px';
        tele.style.setProperty('--c', '#' + ATTACKS[A.type].color.toString(16).padStart(6, '0'));
        teleRing.style.setProperty('--p', A.launched ? 1 : clamp(A.t / A.windup, 0, 1));
        teleName.textContent = ATTACKS[A.type].name;
        teleTip.textContent = cfg.hints ? ATTACKS[A.type].tip : '';
        book.querySelectorAll('.want').forEach(e => e.classList.remove('want'));
        if (cfg.hints) { const e = book.querySelector(`[data-id="${ATTACKS[A.type].counter}"]`); if (e) e.classList.add('want'); }
      } else book.querySelectorAll('.want').forEach(e => e.classList.remove('want'));
      const chips = [];
      if (T < P.dark) chips.push(['Darkness — cast Candelume', 'bad']);
      if (T < P.lock) chips.push(['Attacks sealed — cast Ribbonundo', 'bad']);
      if (P.burn > 0) chips.push(['Burning — cast Thawsplash', 'bad']);
      if (T < P.frozen) chips.push(['Frozen — cast Hearthflare', 'bad']);
      if (W) chips.push(['Wrackthorn: hold it on them', 'good']);
      for (const id of Object.keys(COOLDOWN)) if (cfg.spells.includes(id) && T < (P.cd[id] || -9)) chips.push([`${SPELLS[id].name} ${Math.ceil(P.cd[id] - T)}s`, '']);
      if (T < P.strong) chips.push([`Thunderbrew ${Math.ceil(P.strong - T)}s`, 'good']);
      if (T < P.focus) chips.push([`Focus ${Math.ceil(P.focus - T)}s`, 'good']);
      if (T < O.shield) chips.push(['Opponent is shielded', '']);
      if (O.state === 'stagger') chips.push([O.look === 'ice' ? 'Frozen! Strike now' : canDisarm ? 'Opening! Unmitten' : 'Opening! Strike now', 'good']);
      if (T < P.stun) chips.push(['Staggered', 'bad']);
      if (O.state === 'aloft') chips.push(['In the air! Strike now', 'good']);
      if (T < P.aloft) chips.push(['Lifted off your feet', 'bad']);
      if (T < O.strong) chips.push(['Rival has Thunderbrew', 'bad']);
      // the recharge rings on the four spells to hand
      for (const e of book.children) {
        const id = e.dataset.id;
        if (!id) continue;
        const full = COOL[id] || COOLDOWN[id] || 0, left = full ? Math.max(0, (P.cd[id] || -9) - T) : 0;
        const v = full ? (left / full).toFixed(2) : '0';
        if (e.dataset.cd !== v) { e.dataset.cd = v; e.style.setProperty('--cd', v); e.classList.toggle('cooling', left > 0); }
      }
      if (sayT > 0) { sayT -= dt; if (sayT <= 0) sayEl.classList.remove('on'); }
      document.body.classList.toggle('is-aloft', T < P.aloft);
      if (P.aloft > -9 && T >= P.aloft) { P.aloft = -9; stageFx('levitate', false, 'me'); }     // set down again
      const key = chips.map(c => c[0]).join('|');
      if (statusEl.dataset.k !== key) { statusEl.dataset.k = key; statusEl.replaceChildren(...chips.map(c => el('span', { class: 'chip ' + c[1], text: c[0] }))); }
      book.classList.toggle('sealed', T < P.lock);
      document.body.classList.toggle('is-dark', T < P.dark);
      document.body.classList.toggle('is-frozen', T < P.frozen);
      document.body.classList.toggle('is-wracking', !!W);
      const dk = $('#dark'); dk.style.setProperty('--mx', wand.x * 100 + '%'); dk.style.setProperty('--my', wand.y * 100 + '%');
      if (msgT > 0) { msgT -= dt; if (msgT <= 0) msgEl.classList.remove('on'); }

      if (net) {
        // each side is the judge of its own health, and says so a few times a second
        const h = Math.max(0, Math.round(P.hp));
        if (h !== sentHp && (T - sentAt > .15 || h === 0)) { sentHp = h; sentAt = T; tell({ k: 'hp', hp: h }); }
        if (P.hp <= 0) { tell({ k: 'lost' }); end(false); }
      } else if (O.hp <= 0) end(true); else if (P.hp <= 0) end(false);
    });

    async function end(won) {
      if (over) return;
      over = true;
      if (net && net.onMove === heard) net.onMove = null;
      if (W && W.fx) W.fx.cancel();
      W = null; caster.stop(); offShield(); offWrack(); removeEventListener('keydown', onKey); unhook(); dropCrate(); stageFx('levitate', false); stageFx('levitate', false, 'me');
      document.body.classList.remove('is-dark', 'is-frozen', 'is-wracking', 'is-aloft', 'dodging'); O3.look = null; O3.state = 'idle';
      for (const b of bolts) killBolt(b);
      st.rock.visible = false; tele.hidden = true; statusEl.replaceChildren();
      const g = O3.group;
      O3.shield.material.opacity = 0; O3.stars.visible = false; O3.aura.scale.setScalar(.01); O3.auraLight.intensity = 0;
      me.react(won ? 'win' : won === false ? 'lose' : 'raise');
      if (won) {
        sfx.success(); msgEl.textContent = 'Victory!'; msgEl.classList.add('on', 'big');
        const p = oppScreen(); fx.sparkle(p.x, p.y, { n: 90, speed: 480, life: 1.6 });
        const y0 = g.position.y, r0 = g.rotation.z;
        tween(1.1, k => { g.position.y = lerp(y0, .2, k * k); g.rotation.z = r0 + k * 5; g.rotation.x = lerp(g.rotation.x, Math.PI / 2, k); });
      } else if (won === null) { sfx.fizz(); msgEl.textContent = 'Your rival has left the hall.'; msgEl.classList.add('on', 'big'); }
      else { sfx.dark(); msgEl.textContent = 'You are stunned…'; msgEl.classList.add('on', 'big'); flashVignette('hurt'); }
      await ctx.wait(2.3);
      offU(); me.dispose(); root.remove();
      g.position.copy(O3.base); g.rotation.set(Math.PI * .62, 0, 0);
      O3.auto = true;
      resolve({ won, hp: Math.max(0, Math.round(P.hp)), time: T, stats, stock });   // stock: the potions left
    }
  });
}
