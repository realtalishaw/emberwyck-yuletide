// All sound is synthesised — no audio files. Also the optional "say the word"
// microphone listener, which only measures loudness and never records anything.
let ac = null, master = null;

function audio() {
  if (!ac) {
    ac = new (window.AudioContext || window.webkitAudioContext)();
    master = ac.createGain(); master.gain.value = .55; master.connect(ac.destination);
  }
  if (ac.state === 'suspended') ac.resume().catch(() => {});
  return ac;
}

function tone(f, dur = .3, { type = 'sine', vol = .1, at = 0, to = null } = {}) {
  try {
    const a = audio(), t = a.currentTime + at, o = a.createOscillator(), g = a.createGain();
    o.type = type; o.frequency.setValueAtTime(f, t);
    if (to) o.frequency.exponentialRampToValueAtTime(to, t + dur);
    g.gain.setValueAtTime(0.0001, t); g.gain.linearRampToValueAtTime(vol, t + .012); g.gain.exponentialRampToValueAtTime(.0001, t + dur);
    o.connect(g); g.connect(master); o.start(t); o.stop(t + dur + .05);
  } catch { /* audio not available */ }
}

function noise(dur = .4, { vol = .12, from = 800, to = 3000, q = 1, at = 0, type = 'bandpass' } = {}) {
  try {
    const a = audio(), t = a.currentTime + at, len = Math.ceil(a.sampleRate * dur);
    const buf = a.createBuffer(1, len, a.sampleRate), d = buf.getChannelData(0);
    for (let i = 0; i < len; i++) d[i] = Math.random() * 2 - 1;
    const s = a.createBufferSource(), f = a.createBiquadFilter(), g = a.createGain();
    s.buffer = buf; f.type = type; f.Q.value = q;
    f.frequency.setValueAtTime(from, t); f.frequency.exponentialRampToValueAtTime(to, t + dur);
    g.gain.setValueAtTime(vol, t); g.gain.exponentialRampToValueAtTime(.0001, t + dur);
    s.connect(f); f.connect(g); g.connect(master); s.start(t);
  } catch { /* audio not available */ }
}

export const sfx = {
  unlock() { audio(); },
  click() { tone(660, .08, { type: 'triangle', vol: .06 }); },
  page() { noise(.18, { vol: .05, from: 2500, to: 900, q: .6 }); },
  sparkle() { tone(1700 + Math.random() * 1600, .14, { vol: .035 }); },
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
  warn() { tone(740, .12, { type: 'square', vol: .035 }); tone(740, .12, { type: 'square', vol: .035, at: .16 }); },
  tick() { tone(980, .06, { type: 'square', vol: .03 }); },
  gulp() { tone(240, .12, { vol: .08, to: 420 }); tone(260, .12, { vol: .08, to: 460, at: .16 }); },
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
