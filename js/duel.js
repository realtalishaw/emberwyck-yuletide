// The duel. You never see your opponent — only their wand. It telegraphs each
// attack; you answer with the right shape, and strike back in the gaps.
import { $, el, clamp, rand, lerp, save } from './core.js';
import { fx } from './fx.js';
import { world, tween } from './world.js';
import { wand } from './tracker.js';
import { sfx } from './sfx.js';
import { SPELLS, medallion } from './gestures.js';
import { makeCaster, floatText, reach, flashVignette } from './ui.js';

const V = world.V;

export const ATTACKS = {
  bolt: { name: 'Hex!', color: 0xff4a5a, counter: 'frostguard', tip: 'Block it — Frostguard' },
  fire: { name: 'Fire curse!', color: 0xff8a2a, counter: 'thawsplash', tip: 'Douse it — Thawsplash' },
  dark: { name: 'Shadow hex!', color: 0x8a6aff, counter: 'candelume', tip: 'Dispel it — Candelume' },
  lock: { name: 'Sealing jinx!', color: 0xd0d0e0, counter: 'ribbonundo', tip: 'Break it — Ribbonundo' },
  rubble: { name: 'Falling stone!', color: 0xc0a888, counter: 'driftaloft', tip: 'Catch it — Driftaloft' },
};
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

// Duelling etiquette: salute, bow, then begin.
export async function bow(ctx) {
  const st = world.stage, g = st.opp.group;
  st.opp.auto = false;
  tween(.6, k => { g.rotation.x = lerp(Math.PI * .62, Math.PI * .5, k); g.position.y = st.opp.base.y + k * .25; });
  await reach(ctx, .5, .2, { label: 'Raise your wand in salute', hold: .45 });
  tween(.7, k => { g.rotation.x = lerp(Math.PI * .5, Math.PI * .86, k); g.position.y = st.opp.base.y + .25 - k * .45; });
  await reach(ctx, .5, .8, { label: 'Now bow — lower your wand', hold: .45 });
  st.opp.auto = true;
  const big = el('div', { class: 'countdown' });
  ctx.ui.append(big);
  for (const n of ['3', '2', '1', 'Duel!']) {
    big.textContent = n; big.classList.remove('pop'); void big.offsetWidth; big.classList.add('pop');
    n === 'Duel!' ? sfx.chime() : sfx.tick();
    await ctx.wait(n === 'Duel!' ? .7 : .75);
  }
  big.remove();
}

function weighted(w) {
  const keys = Object.keys(w).filter(k => w[k] > 0);
  let r = Math.random() * keys.reduce((s, k) => s + w[k], 0);
  for (const k of keys) { r -= w[k]; if (r <= 0) return k; }
  return keys[0];
}

// cfg: { oppName, oppHP, spells[], potions{}, hints, shapes, reflect, shieldDur, staggerDur, dmg{}, phases[] }
// `shapes: false` (advanced classes) lists the spells by name only, without drawing how to cast them.
// Resolves { won, hp, time, stats }.
export function runDuel(ctx, cfg) {
  return new Promise(resolve => {
    const st = world.stage, O3 = st.opp;
    O3.auto = false;
    const P = { hp: 100, max: 100, shieldUntil: -9, shieldAt: -9, lock: -9, dark: -9, strong: -9, focus: -9, burn: 0 };
    const O = { hp: cfg.oppHP, max: cfg.oppHP, state: 'idle', timer: 2.4, shield: -9, lastShield: -9, stagger: 0, burn: 0, away: 0, A: null, last: null, flash: 0 };
    const stats = { perfect: 0, counters: 0, used: new Set(), potions: 0, hits: 0 };
    const stock = { ...cfg.potions };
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
    const book = el('div', { class: 'spellbook' }, cfg.spells.map(id => cfg.shapes === false
      ? el('div', { class: 'book-item named', 'data-id': id, text: SPELLS[id].name, style: `--c:${SPELLS[id].color}` })
      : el('div', { class: 'book-item', 'data-id': id, html: medallion(id, 70) })));
    const belt = el('div', { class: 'belt' });
    const potionBtns = {};
    for (const id of Object.keys(POTIONS)) {
      if (!stock[id]) continue;
      const p = POTIONS[id], count = el('em', { text: '×' + stock[id] });
      const b = el('button', { class: 'potion', 'data-wand': true, title: p.does, style: `--c:${p.color}`, onclick: () => drink(id) },
        el('span', { class: 'flask' }), el('span', { class: 'potion-name', text: p.name }), count, el('kbd', { text: p.key }));
      potionBtns[id] = { b, count }; belt.append(b);
    }
    const root = el('div', { class: 'duel' }, oppBar.e, tele, msgEl, statusEl, meBar.e, belt, book);
    ctx.ui.append(root);

    const msg = (text, dur = 1.8) => { msgEl.textContent = text; msgEl.classList.remove('on'); void msgEl.offsetWidth; msgEl.classList.add('on'); msgT = dur; };
    const oppScreen = () => world.project(O3.group.position);
    const glowBook = id => { const e = book.querySelector(`[data-id="${id}"]`); if (e) { e.classList.remove('cast'); void e.offsetWidth; e.classList.add('cast'); } };

    // ----- potions -----
    function drink(id) {
      if (over || !stock[id]) return;
      stock[id]--; stats.potions++;
      potionBtns[id].count.textContent = '×' + stock[id];
      if (!stock[id]) potionBtns[id].b.disabled = true;
      sfx.gulp();
      const r = potionBtns[id].b.getBoundingClientRect();
      fx.sparkle(r.left + r.width / 2, r.top, { n: 26, color: POTIONS[id].color, speed: 220 });
      if (id === 'healing') { P.hp = Math.min(P.max, P.hp + 40); P.burn = 0; msg('Peppermint Cocoa — you feel mended.'); flashVignette('heal'); }
      if (id === 'focus') { P.focus = T + 10; msg('Gingerbread Tonic — the world slows down.'); }
      if (id === 'thunder') { P.strong = T + 12; msg('Thunderbrew — your wand crackles!'); }
    }
    const onKey = e => { const id = Object.keys(POTIONS).find(k => POTIONS[k].key === e.key); if (id) drink(id); };
    addEventListener('keydown', onKey);
    ctx.cleanups.push(() => { removeEventListener('keydown', onKey); document.body.classList.remove('is-dark'); });

    // ----- damage -----
    function hurtPlayer(d, why) {
      P.hp -= d; stats.hits++; st.shake = Math.min(1, st.shake + .6);
      sfx.hurt(); flashVignette('hurt');
      if (why) msg(why);
    }
    function hurtOpp(d, quiet) {
      O.hp -= d;
      if (quiet) return;
      O.flash = .25; sfx.hit();
      const p = oppScreen();
      floatText('−' + Math.round(d), p.x + rand(-30, 30), p.y - 40, '#ffd27a', 30);
      fx.sparkle(p.x, p.y, { n: 18, color: '#ffb070', speed: 260 });
      while (phaseIx + 1 < cfg.phases.length && O.hp / O.max <= cfg.phases[phaseIx + 1].below) { phaseIx++; if (phase().taunt && O.hp > 0) msg(phase().taunt, 2.4); }
    }
    function stagger(text) {
      O.state = 'stagger'; O.stagger = cfg.staggerDur; O.A = null;
      msg(text + (canDisarm ? ' Now — Unmitten!' : ' Strike now!'), 2.2);
      sfx.block();
    }

    // ----- bolts -----
    function shoot(from, to, color, dur, slowable, done, size) {
      const b = { g: st.makeBolt(color, size), from, to, t: 0, dur, slowable, done };
      b.g.position.copy(from); bolts.push(b);
      return b;
    }
    function killBolt(b) { if (!b || b.dead) return; b.dead = true; st.scene.remove(b.g); }
    const myWandTip = () => st.camera.position.clone().add(V(.3, -.35, -.9));
    const myFace = () => st.camera.position.clone().add(V(0, -.1, -.5));

    // ----- opponent -----
    function choose() {
      const ph = phase();
      if (T - O.lastShield > 6 && Math.random() < ph.shieldChance) { O.shield = T + 2.4; O.lastShield = T; O.timer = 2.6; sfx.shield(); return; }
      const w = { ...ph.attacks };
      if (T < P.dark) delete w.dark;
      if (T < P.lock) delete w.lock;
      if (O.last && O.last !== 'bolt' && w[O.last]) w[O.last] *= .25;
      const type = weighted(w);
      O.last = type;
      O.A = { type, t: 0, windup: ph.windup * (type === 'rubble' ? 1.3 : type === 'bolt' ? 1 : 1.12), launched: false, fly: 0, travel: type === 'dark' || type === 'lock' ? .3 : .85, resolved: false, bolt: null };
      O.state = 'windup'; sfx.warn();
    }
    function launch(A) {
      A.launched = true;
      if (A.type === 'bolt' || A.type === 'fire') { sfx.cast(); A.bolt = shoot(st.tipWorld(), myFace(), ATTACKS[A.type].color, A.travel, true, null, A.type === 'fire' ? 1.1 : .8); }
      else if (A.type === 'rubble') sfx.boom();
    }
    function settle() { O.A = null; if (O.state === 'windup') { O.state = 'idle'; const g = phase().gap; O.timer = rand(g[0], g[1]) * (T < P.dark ? .7 : 1); } }
    function impact(A) {
      if (A.resolved) return;
      A.resolved = true;
      const shielded = T < P.shieldUntil, perfect = shielded && T - P.shieldAt < .95;
      const dmg = cfg.dmg;
      if (A.type === 'bolt') {
        if (shielded) {
          const c = { x: fx.W / 2, y: fx.H / 2 };
          fx.sparkle(c.x, c.y, { n: 40, color: '#9fd0ff', speed: 420 });
          if (perfect && !A.reflected) { stats.perfect++; stagger('Perfect block!'); return; }
          sfx.block(); msg('Blocked.');
        } else hurtPlayer(dmg.bolt, 'The hex strikes you!');
      } else if (A.type === 'fire') {
        if (shielded) hurtPlayer(5, 'Your shield holds, but the heat gets through.');
        else { hurtPlayer(dmg.fire, 'You are scorched! Thawsplash douses fire.'); P.burn = 3; }
      } else if (A.type === 'rubble') {
        st.rock.visible = false;
        if (shielded) hurtPlayer(8, 'Your shield buckles under the stone.');
        else hurtPlayer(dmg.rubble, 'The stone crashes down on you!');
        sfx.boom();
      } else if (A.type === 'dark') { P.dark = T + 9; sfx.dark(); msg('Darkness! Cast Candelume.', 2.4); }
      else if (A.type === 'lock') { P.lock = T + 10; sfx.dark(); msg('Your attacks are sealed! Cast Ribbonundo.', 2.4); }
      settle();
    }
    function counter(A, text) {
      A.resolved = true; stats.counters++;
      killBolt(A.bolt);
      stagger(text);
    }

    // ----- your spells -----
    function strike(id) {
      if (T < P.lock) { sfx.fizz(); msg('Your wand is sealed — Ribbonundo first!'); return; }
      shoot(myWandTip(), O3.group.position.clone(), new world.THREE.Color(SPELLS[id].color).getHex(), .42, false, () => land(id), .7);
    }
    function land(id) {
      if (over) return;
      if (O.state === 'away') return;
      if (T < O.shield) {
        sfx.block();
        const p = oppScreen(); fx.sparkle(p.x, p.y, { n: 24, color: '#9fd0ff', speed: 300 });
        if (cfg.reflect && id === 'snowbolt' && O.state === 'idle') {
          msg('Reflected — block it!', 1.6);
          O.A = { type: 'bolt', t: 0, windup: 0, launched: true, fly: 0, travel: .9, resolved: false, reflected: true };
          O.A.bolt = shoot(O3.group.position.clone(), myFace(), 0xff6a6a, .9, true, null, .8);
          O.state = 'windup';
        } else msg('Their shield soaks it up — wait for it to drop.', 1.6);
        return;
      }
      const strong = T < P.strong ? 2 : 1;
      let dmg = { snowbolt: 12, hearthflare: 7, unmitten: 5 }[id] * strong;
      if (O.state === 'stagger') {
        if (id === 'unmitten') {
          dmg = 30 * strong; O.state = 'away'; O.away = 1.7; O.stagger = 0;
          msg('Disarmed! Their wand spins away.', 1.8); sfx.success();
        } else dmg *= 1.5;
      } else if (id === 'unmitten') msg('Parried. Unmitten needs an opening — block or counter first.', 2.2);
      if (id === 'hearthflare') O.burn = 4;
      hurtOpp(dmg);
    }
    function cast(id) {
      if (over) return;
      stats.used.add(id); glowBook(id);
      const A = O.A && !O.A.resolved ? O.A : null;
      switch (id) {
        case 'frostguard': P.shieldUntil = T + cfg.shieldDur; P.shieldAt = T; sfx.shield(); break;
        case 'snowbolt': case 'hearthflare': case 'unmitten': strike(id); break;
        case 'thawsplash':
          if (A && A.type === 'fire') { counter(A, 'Doused!'); fx.sparkle(fx.W / 2, fx.H * .45, { n: 50, color: '#7fd0ff', speed: 380 }); }
          else if (P.burn > 0) { P.burn = 0; msg('The flames on your robes go out.'); }
          else msg('Water splashes across the flagstones.', 1.2);
          break;
        case 'candelume':
          if (A && A.type === 'dark') counter(A, 'The shadow burns away!');
          else if (T < P.dark) { P.dark = -9; msg('Light returns.'); }
          flashVignette('light');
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
          } else msg('Nothing to lift.', 1.2);
          break;
      }
    }
    const caster = makeCaster(ctx, { allowed: () => cfg.spells, onCast: cast, hold: .26 });
    const offShield = ctx.onDraw(shieldDrawer(() => clamp((P.shieldUntil - T) / .35, 0, 1)));

    // ----- main loop -----
    const offU = ctx.onUpdate(dt => {
      if (over) return;
      T += dt;
      const ds = dt * (T < P.focus ? .5 : 1);
      if (O.burn > 0) { O.burn -= dt; hurtOpp(3 * dt, true); }
      if (P.burn > 0) { P.burn -= dt; P.hp -= 2 * dt; }

      if (O.state === 'idle') { O.timer -= ds; if (O.timer <= 0) choose(); }
      else if (O.state === 'windup') {
        const A = O.A;
        if (!A) settle();
        else if (!A.launched) { A.t += ds; if (A.t >= A.windup) launch(A); }
        else { A.fly += ds; if (A.fly >= A.travel) impact(A); }
        if (A && A.resolved && O.state === 'windup') settle();
      } else if (O.state === 'stagger') { O.stagger -= dt; if (O.stagger <= 0) { O.state = 'idle'; O.timer = rand(.8, 1.5); } }
      else if (O.state === 'away') { O.away -= dt; if (O.away <= 0) { O.state = 'idle'; O.timer = rand(.9, 1.6); } }

      // opponent wand pose
      const g = O3.group, A = O.A, col = A ? ATTACKS[A.type].color : 0xff4a5a;
      let rx = Math.PI * .62, rz = Math.sin(T * .9) * .12, px = O3.base.x + Math.sin(T * .7) * .3, py = O3.base.y + Math.sin(T * 1.6) * .08, aura = .01;
      if (O.state === 'windup' && A) {
        const k = A.launched ? 1 : clamp(A.t / A.windup, 0, 1);
        rx = lerp(Math.PI * .62, Math.PI * .94, k); rz = Math.sin(T * 14) * .05 * k;
        aura = A.launched ? .3 : .25 + k * 1.5 + Math.sin(T * 20) * .06;
      } else if (O.state === 'stagger') { rx = Math.PI * .3; rz = Math.sin(T * 6) * .6; py -= .35; }
      else if (O.state === 'away') { py += 2.6; rz = T * 14; }
      g.rotation.x = lerp(g.rotation.x, rx, .12); g.rotation.z = O.state === 'away' ? rz : lerp(g.rotation.z, rz, .2);
      g.position.set(lerp(g.position.x, px, .1), lerp(g.position.y, py, .1), O3.base.z);
      O3.aura.material.color.setHex(col); O3.auraLight.color.setHex(col);
      O3.aura.scale.setScalar(lerp(O3.aura.scale.x, aura, .25)); O3.auraLight.intensity = aura * 6;
      O3.shield.material.opacity = lerp(O3.shield.material.opacity, T < O.shield ? .55 : 0, .15);
      O3.stars.visible = O.state === 'stagger';
      O.flash = Math.max(0, O.flash - dt);
      O3.wandMesh.userData.shaft.material.emissive.setHex(O.flash > 0 ? 0xff5030 : O.burn > 0 ? 0x7a2a00 : 0x000000);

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
        if (rockFly.t >= 1) { rockFly = null; st.rock.visible = false; sfx.boom(); hurtOpp(22 * (T < P.strong ? 2 : 1)); if (O.hp > 0) stagger('Direct hit!'); }
      } else st.rock.visible = false;

      // bolts in flight
      for (let i = bolts.length - 1; i >= 0; i--) {
        const b = bolts[i];
        if (b.dead) { bolts.splice(i, 1); continue; }
        b.t += (b.slowable ? ds : dt) / b.dur;
        b.g.position.lerpVectors(b.from, b.to, clamp(b.t, 0, 1));
        if (b.t >= 1) { killBolt(b); bolts.splice(i, 1); if (b.done) b.done(); }
      }

      // interface
      oppBar.fill.style.width = clamp(O.hp / O.max, 0, 1) * 100 + '%';
      meBar.fill.style.width = clamp(P.hp / P.max, 0, 1) * 100 + '%';
      meBar.e.classList.toggle('low', P.hp < 30);
      const showTele = O.state === 'windup' && A && !A.resolved && !A.reflected;
      tele.hidden = !showTele;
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
      if (T < P.strong) chips.push([`Thunderbrew ${Math.ceil(P.strong - T)}s`, 'good']);
      if (T < P.focus) chips.push([`Focus ${Math.ceil(P.focus - T)}s`, 'good']);
      if (T < O.shield) chips.push(['Opponent is shielded', '']);
      if (O.state === 'stagger') chips.push([canDisarm ? 'Opening! Unmitten' : 'Opening! Strike now', 'good']);
      const key = chips.map(c => c[0]).join('|');
      if (statusEl.dataset.k !== key) { statusEl.dataset.k = key; statusEl.replaceChildren(...chips.map(c => el('span', { class: 'chip ' + c[1], text: c[0] }))); }
      book.classList.toggle('sealed', T < P.lock);
      document.body.classList.toggle('is-dark', T < P.dark);
      const dk = $('#dark'); dk.style.setProperty('--mx', wand.x * 100 + '%'); dk.style.setProperty('--my', wand.y * 100 + '%');
      if (msgT > 0) { msgT -= dt; if (msgT <= 0) msgEl.classList.remove('on'); }

      if (O.hp <= 0) end(true); else if (P.hp <= 0) end(false);
    });

    async function end(won) {
      over = true;
      caster.stop(); offShield(); removeEventListener('keydown', onKey);
      document.body.classList.remove('is-dark');
      for (const b of bolts) killBolt(b);
      st.rock.visible = false; tele.hidden = true; statusEl.replaceChildren();
      const g = O3.group;
      O3.shield.material.opacity = 0; O3.stars.visible = false; O3.aura.scale.setScalar(.01); O3.auraLight.intensity = 0;
      if (won) {
        sfx.success(); msgEl.textContent = 'Victory!'; msgEl.classList.add('on', 'big');
        const p = oppScreen(); fx.sparkle(p.x, p.y, { n: 90, speed: 480, life: 1.6 });
        const y0 = g.position.y, r0 = g.rotation.z;
        tween(1.1, k => { g.position.y = lerp(y0, .2, k * k); g.rotation.z = r0 + k * 5; g.rotation.x = lerp(g.rotation.x, Math.PI / 2, k); });
      } else { sfx.dark(); msgEl.textContent = 'You are stunned…'; msgEl.classList.add('on', 'big'); flashVignette('hurt'); }
      await ctx.wait(2.3);
      offU(); root.remove();
      g.position.copy(O3.base); g.rotation.set(Math.PI * .62, 0, 0);
      O3.auto = true;
      resolve({ won, hp: Math.max(0, Math.round(P.hp)), time: T, stats });
    }
  });
}
