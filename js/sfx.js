// The sound effects are synthesised here, all but a few recorded ones ('recorded', below). The music and the
// spoken lines are files (media/*.mp3) played by the scenes; 'sound' turns all of it on or off together.
let ac = null, master = null;
const VOL = .55, KEY = 'emberwyck.sound';

export const sound = {
  on: (() => { try { return localStorage.getItem(KEY) !== 'off'; } catch { return true; } })(),
  media: [],                                   // the <audio> elements playing music or speech (held weakly)
  set(on) {
    this.on = on;
    try { localStorage.setItem(KEY, on ? 'on' : 'off'); } catch { /* private mode */ }
    if (master) master.gain.value = on ? VOL : 0;
    this.media = this.media.filter(r => { const a = r.deref(); if (a) a.muted = !on; return !!a; });
  },
  // a music or speech file to keep in step with the switch; returns it
  track(a) { a.muted = !this.on; this.media.push(new WeakRef(a)); return a; },
};

function audio() {
  if (!ac) {
    ac = new (window.AudioContext || window.webkitAudioContext)();
    master = ac.createGain(); master.gain.value = sound.on ? VOL : 0; master.connect(ac.destination);
  }
  if (ac.state === 'suspended') ac.resume().catch(() => {});
  return ac;
}

// out to the speakers, placed left (-1) to right (1)
function out(a, node, pan) {
  if (!pan || !a.createStereoPanner) { node.connect(master); return; }
  const p = a.createStereoPanner(); p.pan.value = Math.max(-1, Math.min(1, pan)); node.connect(p); p.connect(master);
}

function tone(f, dur = .3, { type = 'sine', vol = .1, at = 0, to = null, pan = 0 } = {}) {
  try {
    const a = audio(), t = a.currentTime + at, o = a.createOscillator(), g = a.createGain();
    o.type = type; o.frequency.setValueAtTime(f, t);
    if (to) o.frequency.exponentialRampToValueAtTime(to, t + dur);
    g.gain.setValueAtTime(0.0001, t); g.gain.linearRampToValueAtTime(vol, t + .012); g.gain.exponentialRampToValueAtTime(.0001, t + dur);
    o.connect(g); out(a, g, pan); o.start(t); o.stop(t + dur + .05);
  } catch { /* audio not available */ }
}

function noise(dur = .4, { vol = .12, from = 800, to = 3000, q = 1, at = 0, type = 'bandpass', attack = 0, pan = 0 } = {}) {
  try {
    const a = audio(), t = a.currentTime + at, len = Math.ceil(a.sampleRate * dur);
    const buf = a.createBuffer(1, len, a.sampleRate), d = buf.getChannelData(0);
    for (let i = 0; i < len; i++) d[i] = Math.random() * 2 - 1;
    const s = a.createBufferSource(), f = a.createBiquadFilter(), g = a.createGain();
    s.buffer = buf; f.type = type; f.Q.value = q;
    f.frequency.setValueAtTime(from, t); f.frequency.exponentialRampToValueAtTime(to, t + dur);
    if (attack) { g.gain.setValueAtTime(.0001, t); g.gain.exponentialRampToValueAtTime(vol, t + attack); } else g.gain.setValueAtTime(vol, t);
    g.gain.exponentialRampToValueAtTime(.0001, t + dur);
    s.connect(f); f.connect(g); out(a, g, pan); s.start(t);
  } catch { /* audio not available */ }
}

// A few sound effects are recordings (media/*.mp3): fetched and decoded once, then played through the same
// switch and level as the synthesised ones, as many at once as wanted.
const clips = new Map();
export const recorded = {
  load(url) {
    if (!clips.has(url)) {
      const c = { buf: null };
      c.ready = fetch(url).then(r => r.ok ? r.arrayBuffer() : Promise.reject(r.status))
        .then(b => audio().decodeAudioData(b)).then(buf => { c.buf = buf; return true; }).catch(() => false);
      clips.set(url, c);
    }
    return clips.get(url).ready;
  },
  // play it now, from 'from' seconds in, for 'dur' seconds (then a short fade), or to its end; false if not loaded
  play(url, { vol = 1, pan = 0, from = 0, dur = 0, fade = .4 } = {}) {
    const c = clips.get(url);
    if (!c || !c.buf) return false;
    try {
      const a = audio(), t = a.currentTime, s = a.createBufferSource(), g = a.createGain();
      s.buffer = c.buf; g.gain.setValueAtTime(vol, t);
      s.connect(g); out(a, g, pan); s.start(t, from);
      if (dur) { g.gain.setValueAtTime(vol, t + dur); g.gain.exponentialRampToValueAtTime(.0001, t + dur + fade); s.stop(t + dur + fade + .02); }
      return true;
    } catch { return false; }
  },
};

export const sfx = {
  unlock() { audio(); },
  click() { tone(660, .08, { type: 'triangle', vol: .06 }); },
  page() { noise(.18, { vol: .05, from: 2500, to: 900, q: .6 }); },
  sparkle() { tone(1700 + Math.random() * 1600, .14, { vol: .035 }); },
  // the little brass bell over a shop door: two strikes, ringing on
  bell() { [0, .16].forEach((at, k) => [2093, 2637, 3520].forEach((f, i) => tone(f * (k ? 1.003 : 1), 1.6 - i * .3, { vol: .05 / (i + 1), at }))); },
  chime() { [880, 1108, 1318, 1760].forEach((f, i) => tone(f, .55, { vol: .06, at: i * .06 })); },
  success() { [523, 659, 784, 1046, 1318].forEach((f, i) => tone(f, .7, { type: 'triangle', vol: .07, at: i * .09 })); },
  fanfare() { [392, 523, 659, 784, 659, 784, 1046].forEach((f, i) => tone(f, i === 6 ? 1.4 : .32, { type: 'triangle', vol: .09, at: i * .17 })); },
  cast() { noise(.35, { vol: .09, from: 600, to: 5000, q: 1.5 }); tone(520, .3, { vol: .05, to: 1400 }); },
  fizz() { noise(.25, { vol: .06, from: 3000, to: 500, q: .8 }); },
  hit() { noise(.22, { vol: .16, from: 1800, to: 200, q: .7 }); tone(180, .25, { type: 'square', vol: .05, to: 70 }); },
  hurt() { noise(.3, { vol: .2, from: 500, to: 90, q: .6, type: 'lowpass' }); tone(140, .35, { type: 'sawtooth', vol: .07, to: 55 }); },
  block() { tone(1200, .25, { type: 'triangle', vol: .09, to: 500 }); noise(.15, { vol: .07, from: 4000, to: 2000 }); },
  shield() { tone(300, .4, { vol: .06, to: 700 }); tone(450, .4, { vol: .04, to: 1050 }); },
  plop() { tone(520, .16, { vol: .09, to: 180 }); },
  bubble() { tone(300 + Math.random() * 300, .09, { vol: .03, to: 800 }); },
  stir() { noise(.25, { vol: .04, from: 500, to: 1100, q: 2 }); },
  boom() { noise(.6, { vol: .22, from: 300, to: 50, q: .5, type: 'lowpass' }); },
  dark() { tone(220, .9, { type: 'sawtooth', vol: .05, to: 55 }); },
  // the advanced duelling spells
  freeze() { noise(.6, { vol: .09, from: 5200, to: 1800, q: 3 }); tone(1480, .5, { vol: .03, to: 2400 }); tone(1975, .4, { vol: .02, at: .08 }); },
  stun() { tone(880, .18, { type: 'square', vol: .04, to: 440 }); noise(.25, { vol: .1, from: 2600, to: 600, q: 1.2 }); },
  wrack() { noise(.34, { vol: .05, from: 700, to: 180, q: 2.2 }); tone(82, .34, { type: 'sawtooth', vol: .035, to: 64 }); },
  warn() { tone(740, .12, { type: 'square', vol: .035 }); tone(740, .12, { type: 'square', vol: .035, at: .16 }); },
  tick() { tone(980, .06, { type: 'square', vol: .03 }); },
  gulp() { tone(240, .12, { vol: .08, to: 420 }); tone(260, .12, { vol: .08, to: 460, at: .16 }); },

  // ---- the Great Hall ----
  // the great doors, opening on their own: a long low groan of old oak and iron, a shimmer of magic,
  // and the warm roar of the hall beyond
  doors() {
    noise(2.6, { vol: .06, from: 240, to: 150, q: 9, attack: .4 });
    noise(2.2, { vol: .04, from: 420, to: 260, q: 12, at: .5, attack: .3, pan: .3 });
    tone(52, 2.4, { type: 'sawtooth', vol: .018, to: 44, at: .2 });
    [1318, 1568, 1976, 2637].forEach((f, i) => tone(f, 1.6, { vol: .018, at: .3 + i * .14, pan: i % 2 ? .4 : -.4 }));
    noise(2.6, { vol: .05, from: 500, to: 900, q: .5, at: 1.6, attack: .9 });
    noise(.7, { vol: .12, from: 160, to: 50, q: .6, type: 'lowpass', at: 2.9 });
  },
  // a flame catching: a soft whoomph, brighter the bigger the flare
  flare(k = 1) {
    noise(.35 + k * .15, { vol: .05 * k, from: 180, to: 900, q: .7, type: 'lowpass', attack: .03 });
    noise(.18, { vol: .02 * k, from: 3000, to: 1500, q: 1, at: .02 });
  },

  // ---- the Yuletide Ball, at midnight ----
  // one stroke of the great clock: a deep bronze bell, its hum ringing on under the strike
  strike(k = 0) {
    const f = 98, pan = (k % 2 ? .12 : -.12);
    tone(f, 3.2, { vol: .13, pan }); tone(f * 2.01, 2.4, { vol: .06, pan }); tone(f * 2.76, 1.6, { vol: .04, pan });
    tone(f * 4.07, .9, { vol: .025, pan }); tone(f * 5.4, .5, { type: 'triangle', vol: .02, pan });
    noise(.08, { vol: .08, from: 1800, to: 600, q: .8, pan });                        // the hammer
  },
  // the lights going out along the hall: candles snuffed in a soft run of puffs
  snuff(n = 6) {
    for (let i = 0; i < n; i++) noise(.14, { vol: .035, from: 900, to: 220, q: .6, type: 'lowpass', at: i * .05 + Math.random() * .04, pan: Math.random() * 1.6 - .8 });
  },
  // the great window bursts in: a boom, glass and ice shattering everywhere, and a roar of wind
  // (glass = false leaves the shattering out, for when a recording of it plays over the top)
  burst(glass = true) {
    noise(1.2, { vol: .32, from: 260, to: 35, q: .5, type: 'lowpass' });
    tone(70, .9, { vol: .14, to: 30 });
    for (let i = 0; glass && i < 46; i++) {
      const at = Math.pow(Math.random(), 1.8) * 1.6, p = Math.random() * 2 - 1;
      noise(.03 + Math.random() * .08, { vol: .09 * (1 - at / 2), from: 4000 + Math.random() * 4000, to: 2500, q: 2.2, at, pan: p });
      if (Math.random() < .4) tone(2600 + Math.random() * 3000, .18, { vol: .02, at, pan: p });
    }
    noise(3, { vol: .14, from: 300, to: 1400, q: .45, attack: .15 });
  },
  // the storm pouring in: gusts and a howl, for 'sec' seconds
  storm(sec = 8, vol = 1) {
    for (let t = 0; t < sec; t += .6 + Math.random() * .7) {
      noise(1.6 + Math.random(), { vol: (.05 + Math.random() * .05) * vol, from: 250 + Math.random() * 300, to: 600 + Math.random() * 900, q: .5, at: t, attack: .5, pan: Math.random() * 1.6 - .8 });
    }
    tone(420, sec, { vol: .012 * vol, to: 300 }); tone(610, sec * .8, { vol: .008 * vol, to: 450, at: .5 });
  },
  // a flame torn out and flung away: a rising rush
  whoosh(k = 1, pan = 0) {
    noise(.7, { vol: .08 * k, from: 300, to: 3200, q: .9, attack: .25, pan });
    tone(300, .6, { vol: .02 * k, to: 900, pan });
  },

  // ---- Alderwick's: what a wrong wand does to the shop ----
  // the tip sputters: a run of little cracks and pops, and a sour falling whistle
  misfire(sour = 1) {
    for (let i = 0; i < 14; i++) noise(.025 + Math.random() * .03, { vol: .05 + Math.random() * .07, from: 2500 + Math.random() * 3500, to: 1500, q: 1.2, type: 'bandpass', at: Math.pow(Math.random(), 1.6) * .55, pan: Math.random() * .4 - .2 });
    tone(880, .5, { type: 'sawtooth', vol: .025 * sour, to: 300, at: .06 }); tone(932, .5, { type: 'sawtooth', vol: .02 * sour, to: 290, at: .06 });
    noise(.3, { vol: .05, from: 600, to: 120, q: .7, type: 'lowpass', at: .02 });
  },
  // the lamps gutter: soft puffs of flame catching and dropping, with the odd crackle, for 'sec' seconds
  gutter(sec = 1.6) {
    for (let t = 0; t < sec; t += .05 + Math.random() * .16) {
      noise(.12 + Math.random() * .1, { vol: .05 + Math.random() * .05, from: 260 + Math.random() * 200, to: 120, q: .8, type: 'lowpass', at: t, attack: .02, pan: Math.random() * 1.2 - .6 });
      if (Math.random() < .35) noise(.02, { vol: .05, from: 4200, to: 3000, q: 2, at: t + .03, pan: Math.random() * 1.6 - .8 });
    }
  },
  // a whole shelf of wand boxes bursts across the shop: a deep whump, a rush of air, boxes knocking and
  // tumbling, lids popping, wands clattering, and the dust settling
  boxBurst() {
    noise(.9, { vol: .3, from: 220, to: 40, q: .5, type: 'lowpass' });
    tone(95, .45, { vol: .12, to: 38 });
    noise(1.1, { vol: .09, from: 500, to: 2600, q: .6, at: .02, attack: .08, pan: .5 });
    for (let i = 0; i < 26; i++) {                           // cardboard and wood knocking, thinning out
      const at = .04 + Math.pow(Math.random(), 1.4) * 1.7, p = .8 - Math.random() * 1.6, v = .16 * (1 - at / 2);
      noise(.05 + Math.random() * .05, { vol: v, from: 340 + Math.random() * 500, to: 150, q: 1.4, type: 'bandpass', at, pan: p });
      if (Math.random() < .45) tone(170 + Math.random() * 120, .08, { type: 'triangle', vol: v * .35, to: 90, at, pan: p });
    }
    for (let i = 0; i < 9; i++) noise(.018, { vol: .09, from: 3200, to: 2200, q: 2.5, at: .15 + Math.random() * .7, pan: Math.random() * 1.6 - .8 });   // lids
    for (let i = 0; i < 12; i++) {                           // wands rattling on the boards
      const at = .45 + Math.random() * 1.3;
      tone(1300 + Math.random() * 1400, .05, { type: 'triangle', vol: .035, to: 900, at, pan: Math.random() * 1.6 - .8 });
    }
    noise(1.4, { vol: .035, from: 900, to: 300, q: .5, type: 'lowpass', at: .9, attack: .3 });    // dust
  },
  // every order slip in the shop takes flight: a gust, a storm of rustling paper, and the old ledgers
  // flapping past like startled birds
  paperFlurry() {
    noise(2.4, { vol: .08, from: 400, to: 1800, q: .5, at: 0, attack: .25, pan: -.3 });          // the gust
    for (let i = 0; i < 70; i++) {                           // paper, rustling and snapping
      const at = Math.random() * 2.3, v = .05 * Math.sin(Math.PI * Math.min(1, at / 2.3)) + .012;
      noise(.03 + Math.random() * .07, { vol: v, from: 2600 + Math.random() * 4000, to: 1800 + Math.random() * 1500, q: .9, at, pan: Math.random() * 1.8 - .9 });
    }
    for (let b = 0; b < 3; b++) {                            // books flapping across, left to right
      const start = .2 + b * .45, rate = .19 + b * .03;
      for (let k = 0; k < 7; k++) {
        const at = start + k * rate;
        noise(.09, { vol: .1 - k * .008, from: 900, to: 380, q: 1.1, at, attack: .015, pan: -.9 + (k / 6) * 1.8 });
      }
    }
    for (let i = 0; i < 3; i++) for (let k = 0; k < 8; k++)   // pages riffling
      noise(.012, { vol: .04, from: 5200, to: 4000, q: 1.5, at: .5 + i * .6 + k * .022, pan: i - 1 });
  },
};

let analyser = null, buf = null;
export const voice = {
  enabled: false, level: 0, floor: .01, lastLoud: 0,
  async enable() {
    const stream = await navigator.mediaDevices.getUserMedia({ audio: { echoCancellation: true, noiseSuppression: true }, video: false });
    const a = audio();
    analyser = a.createAnalyser(); analyser.fftSize = 512;
    a.createMediaStreamSource(stream).connect(analyser);
    buf = new Uint8Array(analyser.fftSize);
    this.enabled = true;
  },
  tick(now) {
    if (!this.enabled) return;
    analyser.getByteTimeDomainData(buf);
    let s = 0;
    for (let i = 0; i < buf.length; i++) { const v = (buf[i] - 128) / 128; s += v * v; }
    this.level = Math.sqrt(s / buf.length);
    this.floor += (Math.min(this.level, .05) - this.floor) * .01;
    if (this.level > Math.max(.035, this.floor * 3.5)) this.lastLoud = now;
  },
  // Did the player speak at some point since `t` (a performance.now() stamp)?
  spokeSince(t) { return this.enabled && this.lastLoud >= t; },
};
