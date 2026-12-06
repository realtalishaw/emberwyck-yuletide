// The Duelling Club's computer opponent: a clockwork duellist that lives in the Netlify Server.
//
// It speaks the very same moves as a live rival (see versus.js and runDuel in duel.js), so to the
// player's game it is simply another student on the line. It has two halves:
//
//   reflexes  run here, twenty times a second: they see each spell the player sends, and (as well
//             as the level allows) shield it, answer it with the right counter, or sidestep it.
//   a mind    Claude, asked every few seconds what to do next. It is handed the state of the duel and
//             the club's rule book (SKILL, below), and answers with a short plan of its own: which
//             spells to throw, when to shield, when to drink a potion, and a line to say.
//
// Each level thinks with its own model (Easy and Medium: Claude Haiku 5.5, Hard: Claude Sonnet 5.5,
// Expert: Claude Opus 5.5) and has its own reflexes and satchel. The key is the school's own
// ANTHROPIC_API_KEY, set on the Netlify project. What the mind costs is counted, and once a day's
// spending reaches DAILY_USD (or with no key at all) the duellist plays on from its own playbook,
// so a duel never waits on it. Nothing about the player is sent: only the numbers of the duel.
import Anthropic from '@anthropic-ai/sdk';

export const LEVELS = {
  easy: { name: 'Tinwhistle', model: 'claude-haiku-5-5', react: .35, delay: [.6, 1.0], perfect: .05, dodge: .04, gap: [3.4, 4.8], sparkGap: [1.6, 2.6], think: 5.5, potions: {}, points: 3 },
  medium: { name: 'Copperkettle', model: 'claude-haiku-5-5', react: .55, delay: [.42, .75], perfect: .15, dodge: .1, gap: [2.4, 3.4], sparkGap: [1.0, 1.6], think: 4.5, potions: { healing: 1 }, points: 6 },
  hard: { name: 'Ironquill', model: 'claude-sonnet-5-5', react: .72, delay: [.3, .52], perfect: .3, dodge: .2, gap: [1.4, 2.2], sparkGap: [.55, .95], think: 3.5, potions: { healing: 1, thunder: 1 }, points: 10 },
  expert: { name: 'Grimfrost', model: 'claude-opus-5-5', react: .86, delay: [.22, .4], perfect: .45, dodge: .3, gap: [.8, 1.4], sparkGap: [.35, .7], think: 3, potions: { healing: 2, thunder: 1, focus: 1 }, points: 15 },
};
export const DAILY_USD = 16;                                     // the most the club's mind may spend in a day (UTC)
const PRICE = { 'claude-haiku-5-5': [.10, .50], 'claude-sonnet-5-5': [2, 10], 'claude-opus-5-5': [4, 20] };   // $ per million tokens in, out
const MAX_THOUGHTS = 60;                                         // per duel, whatever the clock says

// The duel's numbers, as in duel.js (VERSUS and COOL) and versus.js (RULES).
const CASTS = { snowbolt: 'bolt', hearthflare: 'fire', unmitten: 'disarm', thawsplash: 'dark', driftaloft: 'rubble', spark: 'spark' };
const WINDUP = { bolt: .85, fire: 1.0, dark: .95, rubble: 1.25, disarm: .35, spark: .05 };
const TRAVEL = { bolt: .45, fire: .5, dark: .25, rubble: .55, disarm: .3, spark: .3 };
const DMG = { bolt: 14, fire: 10, rubble: 20, spark: 4 };
const COOL = { snowbolt: .8, hearthflare: 2, thawsplash: 2.4, driftaloft: 3.2, unmitten: 2.2, spark: .32 };
const SHIELD = 2.2, STAGGER = 3, LIFT = 1.8;
const COUNTER = { fire: 'thawsplash', dark: 'candelume', rubble: 'driftaloft' };
const POTION_NAMES = { healing: 'Peppermint Cocoa', focus: 'Gingerbread Tonic', thunder: 'Thunderbrew' };

const SKILL = `You are a clockwork duelling automaton in the Duelling Club of Emberwyck Academy, a wintry school of magic in an original family-friendly game. You duel one student. You see only numbers; you never learn who they are.

HOW A DUEL WORKS (both sides start on 100 health; first to 0 loses)
Your spells (each recharges for a moment after use):
- spark: a quick weak jab, 4 damage. Recharge 0.3s. Good for pressure and chip damage.
- snowbolt: a bolt, 14 damage. They block it with a shield; a shield raised at the last moment staggers YOU.
- hearthflare: fire, 10 damage plus burning. Their shield cuts it to 5. They can douse it (Thawsplash), which staggers you.
- thawsplash: puts their candles out, so they fight in the dark for 9 seconds. They can relight (Candelume), which staggers you.
- driftaloft: hurls a heavy crate at them, 20 damage; a shield only cuts it to 8. They can catch it and throw it back at you (22 damage) or sidestep. BUT if they are staggered, driftaloft instead lifts them helpless into the air, and your next spell slams them down for extra damage.
- unmitten: the disarm. Against a student who is NOT staggered it simply glances off. Against a staggered student it does 30 damage and sends their wand spinning.
- shield: raise a shield for 2.2 seconds (blocks snowbolt and spark, softens fire and crates).
Potions (only what is in your satchel): healing (+40 health), thunder (doubles your spell power for 12s), focus (sharper reflexes for 10s).
"Staggered" means stunned: a staggered duellist cannot act, and everything thrown at them hits 1.5x as hard. You stagger the student by blocking at the last moment or countering their spells (your reflexes do that by themselves; you do not plan it).

YOUR JOB
Every few seconds you are shown the state of the duel and you answer with your next short plan: 1 to 4 actions, carried out in order with a short pause between each, and optionally one short line to say aloud.
- Use only spells whose recharge is ready or nearly ready, and only potions you still have.
- When the student is staggered: that is the moment for unmitten, or driftaloft to lift them followed at once by snowbolt or hearthflare to slam them.
- Mix your attacks; a student who sees the same spell every time learns to answer it.
- Drink healing when you are low, thunder just before a burst of attacks.
- Your "say" line: under 70 characters, in character as a polite but proud clockwork duellist, wintry, playful, never unkind, never about the student's real life. Leave it empty most of the time (speak at most once every few plans).
Return only the JSON asked for.`;

const PLAN_SCHEMA = {
  type: 'object',
  additionalProperties: false,
  required: ['plan', 'say'],
  properties: {
    plan: {
      type: 'array',
      items: {
        type: 'object',
        additionalProperties: false,
        required: ['do', 'spell', 'potion'],
        properties: {
          do: { type: 'string', enum: ['cast', 'shield', 'drink', 'wait'] },
          spell: { type: 'string', enum: ['none', 'spark', 'snowbolt', 'hearthflare', 'thawsplash', 'driftaloft', 'unmitten'] },
          potion: { type: 'string', enum: ['none', 'healing', 'thunder', 'focus'] },
        },
      },
    },
    say: { type: 'string' },
  },
};

const PERSONA = {
  easy: 'You are Tinwhistle, the club\'s newest and clumsiest automaton (level: Easy). Play gently: mostly snowbolts and sparks, rarely combos, sometimes forget to follow up an opening. Be cheerful.',
  medium: 'You are Copperkettle, a steady automaton (level: Medium). Play sensibly: vary your spells, punish an opening now and then, drink your cocoa when low.',
  hard: 'You are Ironquill, a sharp automaton (level: Hard). Play well: keep up pressure with sparks between big spells, use every opening (unmitten, or driftaloft then a slam), use Thunderbrew before a burst.',
  expert: 'You are Grimfrost, the club champion (level: Expert). Play your very best: relentless pressure, feints with sparks, darken their candles before a big attack, never waste an opening, time every potion. Be gracious but formidable.',
};

// ---------- what the club's mind has spent today ----------
const spend = { day: '', usd: 0, saveT: 0, store: null };
const today = () => new Date().toISOString().slice(0, 10);
function spent() { if (spend.day !== today()) { spend.day = today(); spend.usd = 0; } return spend.usd; }
export async function loadSpend(store) {
  spend.store = store;
  try { const s = store && await store.get('ai-spend'); if (s && s.day === today() && Number.isFinite(s.usd)) { spend.day = s.day; spend.usd = Math.max(spend.usd, s.usd); } } catch { /* fine: count from here */ }
}
function addSpend(model, usage) {
  const [i, o] = PRICE[model] || [5, 25];
  const inTok = (usage.input_tokens || 0) + (usage.cache_creation_input_tokens || 0) * 1.25 + (usage.cache_read_input_tokens || 0) * .1;
  spent(); spend.usd += (inTok * i + (usage.output_tokens || 0) * o) / 1e6;
  clearTimeout(spend.saveT);
  spend.saveT = setTimeout(() => { if (spend.store) spend.store.set('ai-spend', { day: spend.day, usd: spend.usd }).catch(() => {}); }, 2000);
  spend.saveT.unref?.();
}
export const aiSpend = () => ({ day: spend.day || today(), usd: Math.round(spent() * 10000) / 10000, cap: DAILY_USD });

let client = null;
function mind() {
  if (!process.env.ANTHROPIC_API_KEY && !process.env.ANTHROPIC_AUTH_TOKEN) return null;
  if (!client) client = new Anthropic({ maxRetries: 0, timeout: 9000 });
  return client;
}

const rand = (a, b) => a + Math.random() * (b - a);
const now = () => performance.now() / 1000;
const HOUSES = ['emberhart', 'quillmoor', 'hearthwell', 'duskthorn'];

export class DuelBot {
  // send(move): passes a move to the player's game
  constructor(level, send) {
    this.L = LEVELS[level] || LEVELS.medium;
    this.level = LEVELS[level] ? level : 'medium';
    this.send = send;
    this.house = HOUSES[Math.floor(Math.random() * HOUSES.length)];
    this.thoughts = 0;
    this.timer = setInterval(() => this.tick(), 50);
    this.timer.unref?.();
    this.reset(false);
  }
  get rival() { return { house: this.house, ai: this.level, name: this.L.name }; }

  reset(on) {
    const t = now();
    Object.assign(this, {
      on, startAt: t + 3.6,                 // after the bows, the client counts 3, 2, 1
      hp: 100, sentHp: 100, sentAt: 0, shieldUntil: -9, shieldAt: -9, stun: -9, aloft: -9, dark: -9, strong: -9, focus: -9, burn: 0,
      cd: {}, stock: { ...this.L.potions }, incoming: [], plan: [], nextAct: t + 4.2, thinking: false, lastThink: 0, log: [],
      rivalHp: 100, rivalStun: -9, rivalShield: -9, said: 0, lastSaid: -99, done: false,
    });
  }
  stop() { clearInterval(this.timer); this.on = false; }
  note(text) { this.log.push(`${(now() - this.startAt).toFixed(1)}s ${text}`); if (this.log.length > 10) this.log.shift(); }

  // ----- what the player sends -----
  hear(m) {
    const t = now();
    switch (m.k) {
      case 'go': setTimeout(() => { this.reset(true); this.send({ k: 'go' }); }, rand(500, 1100)); break;
      case 'again': setTimeout(() => { this.reset(true); this.send({ k: 'again' }); }, rand(700, 1300)); break;
      case 'lost': this.on = false; this.done = true; break;
      case 'hp': this.rivalHp = m.hp; break;
      case 'shield': this.rivalShield = t + m.dur; this.note('student raised a shield'); break;
      case 'stagger': this.stun = Math.max(this.stun, t + m.dur); this.incoming.forEach(a => { a.answer = null; }); this.note('YOU were staggered'); break;
      case 'lift': this.stun = Math.max(this.stun, t + m.dur); this.aloft = t + m.dur; this.note('YOU were lifted into the air'); break;
      case 'dmg': this.hurt(m.n, 'your crate came back at you'); break;
      case 'potion': this.note(`student drank ${POTION_NAMES[m.id] || 'a potion'}`); break;
      case 'res':
        if (m.r === 'disarmed') { this.rivalStun = t + 1.7; this.note('you disarmed the student'); }
        else if (m.r === 'block') this.note('student blocked your spell');
        else if (m.r === 'dodged') this.note('student dodged your spell');
        else if (m.r === 'parried') this.note('your unmitten glanced off (student was not staggered)');
        else if (m.r === 'dark') this.note('student\'s candles are out');
        break;
      case 'atk': if (this.on && this.incoming.length < 4) this.arrive(m, t); break;
    }
  }

  // A spell is on its way: decide now, as the level's reflexes allow, how (and whether) to answer it.
  arrive(m, t) {
    const L = this.L, focus = t < this.focus, dark = t < this.dark;
    const open = t < this.stun, aloft = t < this.aloft;
    const at = t + (open ? .35 : WINDUP[m.type]) + TRAVEL[m.type];
    const a = { type: m.type, pow: m.pow === 2 ? 2 : 1, open, aloft, at, answer: null, answerAt: 0 };
    this.note(`student cast ${m.type}${m.pow === 2 ? ' (thunder-charged)' : ''}`);
    let react = L.react + (focus ? .12 : 0) - (dark ? .25 : 0) - (m.type === 'spark' ? .15 : 0);
    if (!open && Math.random() < react) {
      const d = rand(...L.delay) * (focus ? .65 : 1);
      if (COUNTER[m.type] && Math.random() < .75) a.answer = COUNTER[m.type];
      else if (m.type === 'disarm') a.answer = null;
      else if (Math.random() < L.dodge) a.answer = 'dodge';
      else a.answer = 'shield';
      if (a.answer === 'shield') {
        // a last-moment shield staggers the student; an early one only blocks
        const perfect = Math.random() < L.perfect + (focus ? .1 : 0);
        a.answerAt = perfect ? Math.max(t + d, at - rand(.15, .6)) : t + d;
        if (perfect && a.answerAt > at - .1) a.answerAt = at - .12;
      } else a.answerAt = Math.min(t + d, at - .05);
      if (a.answerAt >= at) a.answer = null;
    }
    this.incoming.push(a);
  }

  hurt(n, why) {
    this.hp = Math.max(0, this.hp - n);
    if (why) this.note(`you took ${Math.round(n)} (${why})`);
  }

  // ----- twenty times a second -----
  tick() {
    const t = now();
    if (!this.on) return;
    if (this.burn > 0) { this.burn -= .05; this.hurt(2 * .05); }
    // answers and arrivals
    for (const a of [...this.incoming]) {
      if (a.answer && t >= a.answerAt) {
        if (t < this.stun) a.answer = null;                    // staggered since: too late to answer
        else if (a.answer === 'shield') { this.shieldUntil = t + SHIELD; this.shieldAt = t; this.send({ k: 'shield', dur: SHIELD }); a.answer = 'raised'; }
        else if (a.answer === 'dodge') a.answer = 'dodging';
        else if (a.answer !== 'raised' && a.answer !== 'dodging') { this.counter(a); this.incoming.splice(this.incoming.indexOf(a), 1); continue; }
      }
      if (t >= a.at) { this.incoming.splice(this.incoming.indexOf(a), 1); this.impact(a, t); }
    }
    // say how it is going, a few times a second
    const h = Math.round(this.hp);
    if (h !== this.sentHp && (t - this.sentAt > .15 || h === 0)) { this.sentHp = h; this.sentAt = t; this.send({ k: 'hp', hp: h }); }
    if (this.hp <= 0) { this.send({ k: 'lost' }); this.on = false; this.done = true; return; }
    if (t < this.startAt) return;
    // think ahead, and act
    if (!this.thinking && (this.plan.length < 2 || t - this.lastThink > this.L.think * 1.6) && t - this.lastThink > this.L.think) this.think();
    // an instinct, whatever the plan says: low on health with cocoa in the satchel, drink it
    if (this.hp < 30 && this.stock.healing && t >= this.stun && t - (this.lastGulp || -9) > 4) { this.lastGulp = t; this.plan.unshift({ do: 'drink', potion: 'healing' }); this.nextAct = Math.min(this.nextAct, t + rand(.2, .6)); }
    if (t >= this.nextAct && t >= this.stun) this.act(t);
  }

  counter(a) {
    if (a.answer === 'driftaloft') {
      this.note('you caught the crate and threw it back');
      setTimeout(() => { if (!this.on) return; this.send({ k: 'dmg', n: 22 * (now() < this.strong ? 2 : 1) }); this.send({ k: 'stagger', dur: STAGGER }); this.rivalStun = now() + STAGGER; }, 550);
    } else { this.note(`you countered ${a.type} with ${a.answer}: student staggered`); this.send({ k: 'stagger', dur: STAGGER }); this.rivalStun = now() + STAGGER; }
  }

  impact(a, t) {
    if (a.answer === 'dodging') { this.send({ k: 'res', r: 'dodged' }); this.note(`you dodged ${a.type}`); return; }
    const shielded = t < this.shieldUntil, perfect = shielded && t - this.shieldAt < .95;
    const k = a.pow * (a.open ? 1.5 : 1) * (a.aloft ? 1.35 : 1);
    if (a.aloft) this.aloft = -9;
    switch (a.type) {
      case 'spark': if (shielded) this.send({ k: 'res', r: 'block' }); else this.hurt(DMG.spark * k, 'spark'); break;
      case 'bolt':
        if (shielded && perfect) { this.send({ k: 'stagger', dur: STAGGER }); this.rivalStun = t + STAGGER; this.note('your last-moment shield staggered the student'); }
        else if (shielded) this.send({ k: 'res', r: 'block' });
        else this.hurt(DMG.bolt * k, 'snowbolt');
        break;
      case 'fire': if (shielded) this.hurt(5, 'fire through your shield'); else { this.hurt(DMG.fire * k, 'fire'); this.burn = 3; } break;
      case 'rubble': this.hurt(shielded ? 8 : DMG.rubble * k, 'a crate'); break;
      case 'dark': this.dark = t + 9; this.send({ k: 'res', r: 'dark' }); this.note('your candles went out: you are slower for 9s'); break;
      case 'disarm':
        if (a.open) { this.hurt(30 * a.pow, 'disarmed'); this.stun = Math.max(this.stun, t + 1.7); this.send({ k: 'res', r: 'disarmed' }); }
        else this.send({ k: 'res', r: 'parried' });
        break;
    }
  }

  // ----- carrying out the plan -----
  act(t) {
    const L = this.L;
    let step = this.plan.shift() || this.playbook(t);
    const gap = () => rand(...L.gap) * (t < this.dark ? 1.3 : 1);
    if (step.do === 'wait') { this.nextAct = t + Math.min(2, gap() * .6); return; }
    if (step.do === 'shield') { this.shieldUntil = t + SHIELD; this.shieldAt = t; this.send({ k: 'shield', dur: SHIELD }); this.nextAct = t + gap() * .7; return; }
    if (step.do === 'drink') {
      const id = step.potion;
      if (!this.stock[id]) { this.nextAct = t + .1; return; }
      this.stock[id]--;
      if (id === 'healing') this.hp = Math.min(100, this.hp + 40);
      if (id === 'thunder') this.strong = t + 12;
      if (id === 'focus') this.focus = t + 10;
      this.send({ k: 'potion', id }); this.note(`you drank ${POTION_NAMES[id]}`);
      this.nextAct = t + .8; return;
    }
    let s = step.spell;
    if (!CASTS[s] || t < (this.cd[s] || -9)) { s = t >= (this.cd.spark || -9) ? 'spark' : null; }
    if (!s) { this.nextAct = t + .25; return; }
    this.cd[s] = t + COOL[s];
    const pow = t < this.strong ? 2 : 1;
    if (s === 'driftaloft' && t < this.rivalStun) { this.send({ k: 'lift', dur: LIFT }); this.rivalStun = t + LIFT; this.note('you lifted the staggered student into the air'); }
    else { this.send({ k: 'atk', type: CASTS[s], pow }); this.note(`you cast ${s}`); }
    this.nextAct = t + (s === 'spark' ? rand(...this.L.sparkGap) : gap());
  }

  // The duellist's own instincts, for when its mind is elsewhere (or not to be had)
  playbook(t) {
    const open = t < this.rivalStun;
    if (this.hp < 40 && this.stock.healing && Math.random() < .6) return { do: 'drink', potion: 'healing' };
    if (open && this.level !== 'easy') return { do: 'cast', spell: Math.random() < .5 ? 'unmitten' : 'driftaloft' };
    if (this.stock.thunder && Math.random() < .12) return { do: 'drink', potion: 'thunder' };
    const w = this.level === 'easy' ? ['snowbolt', 'snowbolt', 'spark', 'hearthflare'] : ['snowbolt', 'hearthflare', 'spark', 'spark', 'driftaloft', 'thawsplash'];
    return { do: 'cast', spell: w[Math.floor(Math.random() * w.length)] };
  }

  // ----- asking Claude what to do next -----
  async think() {
    const c = mind();
    this.lastThink = now();
    if (!c || this.thoughts >= MAX_THOUGHTS || spent() >= DAILY_USD) return;
    this.thinking = true; this.thoughts++;
    const t = now(), left = id => Math.max(0, (this.cd[id] || 0) - t).toFixed(1);
    const state = {
      you: { health: Math.round(this.hp), staggered: t < this.stun, candles_out: t < this.dark, thunder_active: t < this.strong, shield_up: t < this.shieldUntil, potions: this.stock,
        recharge_seconds: { spark: left('spark'), snowbolt: left('snowbolt'), hearthflare: left('hearthflare'), thawsplash: left('thawsplash'), driftaloft: left('driftaloft'), unmitten: left('unmitten') } },
      student: { health: Math.round(this.rivalHp), staggered_for_seconds: Math.max(0, this.rivalStun - t).toFixed(1), shield_up: t < this.rivalShield },
      seconds_into_duel: Math.max(0, t - this.startAt).toFixed(0),
      recent: this.log.slice(-8),
      may_speak: t - this.lastSaid > 12,
    };
    try {
      const r = await c.messages.create({
        model: this.L.model,
        max_tokens: 1500,
        system: [{ type: 'text', text: SKILL }, { type: 'text', text: PERSONA[this.level] }],
        output_config: { effort: 'low', format: { type: 'json_schema', schema: PLAN_SCHEMA } },
        messages: [{ role: 'user', content: `The duel right now:\n${JSON.stringify(state)}\n\nYour next plan?` }],
      });
      addSpend(this.L.model, r.usage || {});
      if (!this.on || r.stop_reason !== 'end_turn') return;
      const text = r.content.filter(b => b.type === 'text').map(b => b.text).join('');
      const out = JSON.parse(text);
      const plan = (Array.isArray(out.plan) ? out.plan : []).slice(0, 4).map(p => ({
        do: ['cast', 'shield', 'drink', 'wait'].includes(p.do) ? p.do : 'wait',
        spell: CASTS[p.spell] ? p.spell : 'spark', potion: POTION_NAMES[p.potion] ? p.potion : 'none',
      })).filter(p => p.do !== 'drink' || this.stock[p.potion]);
      if (plan.length) this.plan = plan;
      const say = String(out.say || '').replace(/[<>{}\u0000-\u001f]/g, '').trim().slice(0, 80);
      if (say && now() - this.lastSaid > 8) { this.lastSaid = now(); this.send({ k: 'say', text: say }); }
    } catch (e) {
      if (e instanceof Anthropic.RateLimitError) this.lastThink = now() + 10;        // back off; the playbook carries on
      else if (!(e instanceof SyntaxError)) console.warn('duel mind:', e && e.status ? `${e.status} ${e.message}` : String(e));
    } finally {
      this.thinking = false;
    }
  }
}
