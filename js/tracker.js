// Wand tracking.
//
// The cursor is where the player's "wand" points. There are three ways to play (wand.play):
//
//  'mouse' — no camera at all: the pointer is the wand.
//
// and two that use the webcam, which differ in what the camera follows (wand.style):
//
//  'finger' (the default) — the player's pointing finger IS the wand. MediaPipe finds the hand
//      and the cursor sits on the tip of the index finger. Steady, and needs no props.
//
//  'wand' — the player holds a real stick, pencil or toy wand, and a small neural network
//      (wandnet.js), trained on labelled pictures of this player, points at its tip. If the
//      network is unsure for more than a moment, an older method takes over: find the hand,
//      then look for a thin straight thing sticking out of it (wandfinder.js).
import { clamp } from './core.js';
import { findSticks, pickStick } from './wandfinder.js';
import { loadWandNet, findWand } from './wandnet.js';

const VISION = 'https://cdn.jsdelivr.net/npm/@mediapipe/tasks-vision@0.10.14';
const MODEL = 'https://storage.googleapis.com/mediapipe-models/hand_landmarker/hand_landmarker/float16/1/hand_landmarker.task';

// Which part of the camera picture maps onto the whole screen. A gain above 1
// means you never have to stretch to the edge of the camera's view.
const GAIN = 1.75, CENTER_X = .5, CENTER_Y = .45;

class OneEuro {
  constructor(minCut = 1.4, beta = 5, dCut = 1) { this.minCut = minCut; this.beta = beta; this.dCut = dCut; this.reset(); }
  reset() { this.x = null; this.dx = 0; }
  alpha(cut, dt) { const tau = 1 / (2 * Math.PI * cut); return 1 / (1 + tau / dt); }
  filter(v, dt) {
    if (this.x === null) { this.x = v; return v; }
    const dx = (v - this.x) / dt;
    this.dx += this.alpha(this.dCut, dt) * (dx - this.dx);
    this.x += this.alpha(this.minCut + this.beta * Math.abs(this.dx), dt) * (v - this.x);
    return this.x;
  }
}

export const wand = {
  mode: 'none',      // 'none' | 'camera' | 'mouse'
  x: .5, y: .5,      // wand tip on screen, 0..1
  visible: false,
  offset: null,      // { a, b, color, net } from the fitting: where the wand's end sits relative to the hand (or, with `net`, to the grip)
  hand: null,        // latest frame: { o, u, s, A, tip, seen, base, sticks, net } in mirrored camera space (x scaled by aspect)
  handSpeed: 9,
  seen: false,       // was the wand itself found in the latest frame (true), or are we coasting on the hand (false)?
  net: false,        // is the trained wand finder loaded?
  style: 'finger',   // 'finger' or 'wand': what the camera follows (see the top of this file)
  play: 'mouse',     // 'finger' | 'wand' | 'mouse': the way to play the player chose (the mouse and keys unless they choose otherwise)
  // The other hand, the one not steering: { pose, since, at }, pose 'open' (fingers spread), 'fist' or 'other';
  // since = when it took that pose, at = when it was last seen. The broom reads it (flight.js): an open hand
  // charges, a fist boosts. With the 'wand' style the hands are only looked for while watchFree is on.
  free: null,
  watchFree: false,
};
export const WAYS = ['finger', 'wand', 'mouse'];
try {
  const way = localStorage.getItem('emberwyck-play') || localStorage.getItem('emberwyck-track');
  if (WAYS.includes(way)) wand.play = way;
  if (way === 'wand') wand.style = 'wand';
} catch { /* no storage: keep the default */ }

let video = null, landmarker = null, lastVideoTime = -1, lastSeen = 0, lastT = 0, prevO = null;
const fX = new OneEuro(), fY = new OneEuro();
let live = null;            // where the wand's end is relative to the hand right now, kept up to date from what the camera sees
let lastTipSeen = 0, lastTip = null, fresh = null;
let vel = [0, 0];           // how fast the wand's end is moving across the picture (units per ms)
let sRef = 0;               // the hand's usual size: a single frame's measurement can be well off
let lastCircle = null, lastO = null, lastU = [0, -1];   // the hand as it was when we last had a firm hold on the wand
let grab = null, gctx = null;
let fitted = null;          // the fitting's answer, if it was measured against the hand (not the trained finder's grip)
const cell = k => Math.round(k.x1 / 10) + ':' + Math.round(k.y1 / 10);
const still = new Map();    // things that stay put in the picture while the hand moves about are furniture, not a wand
// the trained finder's own memory
let busy = false, lastGrip = null, netVec = null, netVecT = 0, netFresh = null, prevWasNet = false;
const TIP_MIN = .3, TIP_WEAK = .15, GRIP_MIN = .3, JUMP = .3;   // how sure the network must be before we believe a spot; how far counts as a leap
const dist = (p, q) => Math.hypot(p[0] - q[0], p[1] - q[1]);
// MediaPipe refuses a timestamp that is not later than the last one it was given
let lastLmT = 0;
const detect = now => { const t = Math.max(now, lastLmT + 1); lastLmT = t; return landmarker.detectForVideo(video, t); };
// What a hand is doing: 'open' (all four fingers out), 'fist' (all curled in) or 'other'. lm = MediaPipe landmarks.
function handPose(lm, A) {
  const D = (a, b) => Math.hypot((lm[a].x - lm[b].x) * A, lm[a].y - lm[b].y);
  let out = 0, curled = 0;
  for (const [tip, pip] of [[8, 6], [12, 10], [16, 14], [20, 18]]) {
    const t = D(tip, 0), p = D(pip, 0);
    if (t > p * 1.12) out++;
    else if (t < p) curled++;
  }
  return out === 4 ? 'open' : curled >= 3 && out === 0 ? 'fist' : 'other';
}
function setFree(lm, A, now) {
  if (!lm) { if (wand.free && now - wand.free.at > 300) wand.free = null; return; }
  const pose = handPose(lm, A);
  if (!wand.free || wand.free.pose !== pose || now - wand.free.at > 300) wand.free = { pose, since: now, at: now };
  else wand.free.at = now;
}
const palmOf = (lm, A) => [0, 5, 9, 13, 17].reduce((q, i) => [q[0] + (1 - lm[i].x) * A / 5, q[1] + lm[i].y / 5], [0, 0]);
let lastFreeVideoTime = -1;
export const tuning = { long: 320 };   // how big a picture the network is shown (its longer side, in pixels)

// The current camera frame as pixels, mirrored, 480 rows high.
function grabFrame() {
  const vw = video.videoWidth || 640, vh = video.videoHeight || 480;
  const H = 480, W = Math.round(H * vw / vh);
  if (!grab) { grab = document.createElement('canvas'); gctx = grab.getContext('2d', { willReadFrequently: true }); }
  if (grab.width !== W || grab.height !== H) { grab.width = W; grab.height = H; }
  gctx.setTransform(-1, 0, 0, 1, W, 0);
  gctx.drawImage(video, 0, 0, W, H);
  return { data: gctx.getImageData(0, 0, W, H).data, w: W, h: H };
}

// The pointer's place is always remembered, so switching to the mouse mid-game picks up where it is.
let pointer = null, stream = null;
addEventListener('mousemove', e => {
  pointer = [e.clientX / innerWidth, e.clientY / innerHeight];
  if (wand.mode === 'mouse') { wand.x = pointer[0]; wand.y = pointer[1]; wand.visible = true; }
});
document.addEventListener('mouseleave', () => { if (wand.mode === 'mouse') wand.visible = false; });

export function startMouse() {
  stopCamera();
  wand.mode = 'mouse'; wand.play = 'mouse';
  wand.offset = { a: 0, b: 0 };
  if (pointer) { wand.x = pointer[0]; wand.y = pointer[1]; wand.visible = true; }
}

// Switch the webcam off completely (its light goes out).
export function stopCamera() {
  if (stream) { for (const t of stream.getTracks()) t.stop(); stream = null; }
  if (video) video.srcObject = null;
  wand.hand = null; wand.seen = false; wand.visible = false; lastVideoTime = -1;
  fX.reset(); fY.reset(); forget();
  if (wand.mode === 'camera') wand.mode = 'none';
}

let handsLoading = null;
function ensureHands() {
  if (!handsLoading) handsLoading = (async () => {
    const vision = await import(/* @vite-ignore */ `${VISION}/vision_bundle.mjs`);
    const files = await vision.FilesetResolver.forVisionTasks(`${VISION}/wasm`);
    const opts = delegate => ({
      baseOptions: { modelAssetPath: MODEL, delegate },
      runningMode: 'VIDEO', numHands: 2,
      minHandDetectionConfidence: .4, minHandPresenceConfidence: .4, minTrackingConfidence: .4,
    });
    try { landmarker = await vision.HandLandmarker.createFromOptions(files, opts('GPU')); }
    catch { landmarker = await vision.HandLandmarker.createFromOptions(files, opts('CPU')); }
  })().catch(e => { handsLoading = null; throw e; });
  return handsLoading;
}

export async function startCamera(videoEl) {
  if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia) throw new Error('nocamera');
  const s = await navigator.mediaDevices.getUserMedia({ video: { width: { ideal: 640 }, height: { ideal: 480 }, facingMode: 'user' }, audio: false });
  try {
    videoEl.srcObject = s;
    await videoEl.play();
    const [h] = await Promise.allSettled([ensureHands(), wand.style === 'wand' ? ensureNet() : null]);
    if (h.status === 'rejected' && !(wand.style === 'wand' && wand.net)) throw h.reason;
  } catch (e) {
    for (const t of s.getTracks()) t.stop();
    videoEl.srcObject = null;
    throw e;
  }
  video = videoEl; stream = s; lastVideoTime = -1;
  wand.mode = 'camera';
}

// The trained wand finder is only fetched if the player chooses to hold a real wand.
let netLoading = null, netMissing = false;
const NET_MODEL = 'models/wandnet.onnx';
export const wandNetMissing = () => netMissing;
function ensureNet() {
  // (The published game does not carry the trained finder — it only knows the pictures it was
  // trained on — so there the wand is found by following the hand that holds it.)
  if (!netLoading) netLoading = fetch(NET_MODEL, { method: 'HEAD' }).then(r => r.ok, () => false)
    .then(there => (there ? loadWandNet(NET_MODEL).then(() => { wand.net = true; }) : (netMissing = true, undefined)))
    .catch(e => { netLoading = null; console.warn('The trained wand finder could not start; following the hand instead.', e); });
  return netLoading;
}

function forget() {
  lastTip = null; lastGrip = null; netVec = null; netFresh = null; fresh = null; vel = [0, 0]; prevO = null; wand.handSpeed = 9; still.clear();
}

// Choose the way to play: 'finger', 'wand' or 'mouse'. Switches the camera on or off as needed, and
// remembers the choice for next time. If the camera cannot start it throws, and nothing changes.
export async function setPlay(way, videoEl) {
  if (!WAYS.includes(way)) way = 'finger';
  if (way === 'mouse') startMouse();
  else {
    const before = wand.style;
    wand.style = way; forget();
    try {
      if (wand.mode !== 'camera') await startCamera(videoEl || video);
      else if (way === 'wand') await ensureNet();
    } catch (e) { wand.style = before; throw e; }
    wand.play = way;
  }
  try { localStorage.setItem('emberwyck-play', way); } catch { /* fine */ }
}

// Note which way the player would like to play, before anything is switched on.
export function prefer(way) {
  if (!WAYS.includes(way)) return;
  wand.play = way;
  if (way !== 'mouse') wand.style = way;
  try { localStorage.setItem('emberwyck-play', way); } catch { /* fine */ }
}

export function setOffset(o) {
  wand.offset = o ? { a: o.a, b: o.b, color: o.color || null, net: !!o.net } : null;
  fitted = o && !o.net ? wand.offset : null;
  live = fitted ? { a: o.a, b: o.b } : null;
  fresh = null; lastTip = null; lastCircle = null; vel = [0, 0]; still.clear();
  lastGrip = null; netVec = null; netFresh = null;
}

// Where is the wand tip, in hand space, if it is currently touching the point
// (nx, ny) of the mirrored camera picture?
export function sampleOffset(nx, ny) {
  if (wand.mode === 'mouse') return { a: 0, b: 0 };
  const h = wand.hand;
  if (!h) return null;
  const dx = nx * h.A - h.o[0], dy = ny - h.o[1];
  return { a: (dx * h.u[0] + dy * h.u[1]) / h.s, b: (-dx * h.u[1] + dy * h.u[0]) / h.s, net: !!h.net };
}

export function tick(now) {
  if (wand.mode !== 'camera' || !video || video.readyState < 2) return;
  if (video.currentTime === lastVideoTime) {
    if (now - lastSeen > 320) wand.visible = false;
    return;
  }
  if (wand.style === 'finger' && landmarker) { lastVideoTime = video.currentTime; fingerTick(now); return; }
  if (!wand.net) { lastVideoTime = video.currentTime; if (landmarker) handTick(now); return; }
  if (wand.watchFree && landmarker && video.currentTime !== lastFreeVideoTime) freeTick(now);
  if (busy) return;                                        // still thinking about the previous frame
  lastVideoTime = video.currentTime; busy = true;
  const vw = video.videoWidth || 640, vh = video.videoHeight || 480;
  findWand(video, vw, vh, { long: tuning.long }).then(r => { busy = false; netTick(r, now, vw, vh); }, e => { busy = false; console.warn(e); });
}

// 'finger' style: the cursor is the tip of the index finger.
function fingerTick(now) {
  let res;
  try { res = detect(now); } catch { return; }
  const hands = (res && res.landmarks) || [];
  const A = (video.videoWidth || 640) / (video.videoHeight || 480);
  const age = now - lastTipSeen, recent = !!lastTip && age < 400;
  if (!hands.length) {
    setFree(null, A, now);
    if (recent && age < 250) return;                       // a blink: stay put
    return lost(now);
  }
  const carried = recent ? [lastTip[0] + vel[0] * age, lastTip[1] + vel[1] * age] : null;
  // Measure each hand: its fingertip, how big it is, and how far the index finger is stretched out.
  const seenHands = hands.map(lm => {
    const P = i => [(1 - lm[i].x) * A, lm[i].y];           // mirrored, isotropic units
    const w = P(0), i5 = P(5), m = P(9), p13 = P(13), p17 = P(17), d7 = P(7), d8 = P(8);
    const s = Math.max(dist(m, w), 1.15 * dist(i5, p17), 1e-3);
    const tip = [d8[0] + (d8[0] - d7[0]) * .25, d8[1] + (d8[1] - d7[1]) * .25];   // the landmark sits on the finger pad; nudge it to the very end
    const palm = [(w[0] + i5[0] + m[0] + p13[0] + p17[0]) / 5, (w[1] + i5[1] + m[1] + p13[1] + p17[1]) / 5];
    return { lm, tip, knuckle: i5, palm, s, point: dist(d8, i5) / s, d: recent ? Math.min(dist(tip, lastTip), dist(tip, carried)) : 0 };
  });
  // With two hands in view: stay with the one we were following; to begin with, take the one that is pointing most.
  let H = seenHands[0];
  for (const h of seenHands) if (recent ? h.d < H.d : h.point > H.point) H = h;
  // and the other one, if there is one, is the free hand
  let F = null;
  for (const h of seenHands) if (h !== H && (!F || dist(h.palm, H.palm) > dist(F.palm, H.palm))) F = h;
  setFree(F && F.lm, A, now);
  // A fingertip turning up right across the picture (the other hand, or a mistake) must show up twice running.
  if (recent && H.d > .35) {
    if (fresh && dist(fresh.p, H.tip) < .15) fresh = null;
    else { fresh = { p: H.tip, n: 1 }; if (age < 250) return; return lost(now); }
  } else fresh = null;
  const d = recent ? dist(H.tip, lastTip) : 1, f = clamp(d / .012, .4, 1);   // lightly steadied when it is barely moving
  const tip = recent && f < 1 ? [lastTip[0] + (H.tip[0] - lastTip[0]) * f, lastTip[1] + (H.tip[1] - lastTip[1]) * f] : H.tip;
  if (recent && age > 0 && H.d <= .35) vel = [vel[0] + ((tip[0] - lastTip[0]) / age - vel[0]) * .5, vel[1] + ((tip[1] - lastTip[1]) / age - vel[1]) * .5];
  else vel = [0, 0];
  lastTip = tip; lastTipSeen = now;
  const dt = clamp((now - lastT) / 1000, .001, .2);
  lastT = now;
  if (prevO) {
    const sp = dist(H.palm, prevO) / dt;
    wand.handSpeed += (sp - wand.handSpeed) * Math.min(1, dt * 10);
  }
  prevO = H.palm; prevWasNet = true;
  const o = H.knuckle, len = Math.max(.05, dist(tip, o));
  const cut = tip[0] < .02 * A || tip[0] > .98 * A || tip[1] < .02 || tip[1] > .98;
  // `net: true` here means "the tip is seen directly" (as with the trained wand finder), not worked out from the hand's pose
  wand.hand = { o, u: [(tip[0] - o[0]) / len, (tip[1] - o[1]) / len], s: len, A, tip, seen: true, base: o, sticks: [{ tip, base: o, len: 1, color: null, cut, score: 1, picked: true }], net: true, finger: true };
  wand.seen = true;
  const sx = (tip[0] / A - CENTER_X) * GAIN + .5, sy = (tip[1] - CENTER_Y) * GAIN + .5;
  wand.x = clamp(fX.filter(sx, dt), 0, 1);
  wand.y = clamp(fY.filter(sy, dt), 0, 1);
  wand.visible = true;
  lastSeen = now;
}

// 'wand' style. The trained finder has looked at a frame: r = where it thinks the tip and the grip are, and how sure it is.
function netTick(r, now, vw, vh) {
  if (!r || wand.mode !== 'camera' || wand.style !== 'wand') return;
  const A = vw / vh, U = p => [p[0] / vh, p[1] / vh];
  const age = now - lastTipSeen, recent = !!lastTip && age < 400;
  const carried = recent ? [lastTip[0] + vel[0] * age, lastTip[1] + vel[1] * age] : null;
  // The network offers a few candidate tips and grips. A real wand is a tip AND a grip with wand between
  // them, and it is usually close to where the wand was a moment ago — so score each candidate on all three.
  const tips = r.tips.map(c => ({ p: U(c.p), raw: c.p, sure: c.sure })), grips = r.grips.map(c => ({ p: U(c.p), raw: c.p, sure: c.sure }));
  let best = null;
  for (const t of tips) {
    let G = null, link = 0, pair = .2;                     // a tip with no grip to go with it counts for little
    for (const g of grips) {
      if (dist(t.p, g.p) < .04) continue;                  // tip and grip on the same spot: not a wand
      const b = r.link(g.raw, t.raw), v = (.2 + b) * Math.sqrt(g.sure);
      if (v > pair) { pair = v; G = g; link = b; }
    }
    const d = recent ? Math.min(dist(t.p, lastTip), dist(t.p, carried)) : 0;
    const score = t.sure * pair * (.35 + .65 * Math.exp(-((d / .22) ** 2)));
    if (!best || score > best.score) best = { t, G, link, d, score };
  }
  let T = null, G = null;
  if (best && (best.t.sure >= TIP_MIN || (best.t.sure >= TIP_WEAK && best.G && best.link >= .45 && best.G.sure >= GRIP_MIN))) {
    T = best.t; G = best.G && best.G.sure >= GRIP_MIN ? best.G : null;
    // A leap right across the picture has to show up twice running before we believe it (unless it is very sure).
    if (recent && best.d > JUMP && !(T.sure >= .8 && best.link >= .5)) {
      if (netFresh && dist(netFresh, T.p) < .15) netFresh = null;
      else { netFresh = T.p; T = null; G = null; }
    } else netFresh = null;
  }
  if (!G) {                                                // no wand made out: is there at least a grip, near where the grip was?
    for (const g of grips) if (g.sure >= GRIP_MIN && (!lastGrip || !recent || dist(g.p, lastGrip) < .25)) { G = g; break; }
  }
  let tip = null, seen = false;
  if (T) {
    // The cursor IS the end of the wand as the camera sees it (lightly steadied when it is barely moving).
    const d = recent ? dist(T.p, lastTip) : 1, f = clamp(d / .012, .4, 1);
    tip = recent && f < 1 ? [lastTip[0] + (T.p[0] - lastTip[0]) * f, lastTip[1] + (T.p[1] - lastTip[1]) * f] : T.p;
    if (recent && age > 0) vel = [vel[0] + ((tip[0] - lastTip[0]) / age - vel[0]) * .5, vel[1] + ((tip[1] - lastTip[1]) / age - vel[1]) * .5];
    else vel = [0, 0];
    lastTip = tip; lastTipSeen = now; seen = true;
    if (G) {
      const v = [tip[0] - G.p[0], tip[1] - G.p[1]];
      netVec = netVec && now - netVecT < 600 ? [netVec[0] + (v[0] - netVec[0]) * .6, netVec[1] + (v[1] - netVec[1]) * .6] : v;
      netVecT = now;
    }
  } else if (G && netVec && now - netVecT < 800) {
    tip = [G.p[0] + netVec[0], G.p[1] + netVec[1]];        // tip smeared or hidden: carry on from the grip
  } else if (recent && age < 250) {
    tip = lastTip;                                         // a blink: stay put
  } else {
    if (landmarker) { prevWasNet = false; return handTick(now); }   // really lost it: fall back on the hand
    return lost(now);
  }
  if (G) lastGrip = G.p;
  const dt = clamp((now - lastT) / 1000, .001, .2);
  lastT = now;
  const o = G ? G.p : netVec ? [tip[0] - netVec[0], tip[1] - netVec[1]] : tip;
  const s = Math.max(.05, dist(tip, o));
  const u = dist(tip, o) > 1e-4 ? [(tip[0] - o[0]) / dist(tip, o), (tip[1] - o[1]) / dist(tip, o)] : [0, -1];
  if (!prevWasNet) { prevO = null; wand.handSpeed = 9; }
  if (prevO) {
    const sp = dist(o, prevO) / dt;
    wand.handSpeed += (sp - wand.handSpeed) * Math.min(1, dt * 10);
  }
  prevO = o; prevWasNet = true;
  const cut = tip[0] < .02 * A || tip[0] > .98 * A || tip[1] < .02 || tip[1] > .98;   // at the very edge: the wand may run off the picture
  wand.hand = { o, u, s, A, tip, seen, base: seen ? o : null, sticks: seen ? [{ tip, base: o, len: 1, color: null, cut, score: T.sure, picked: true }] : [], net: true };
  wand.seen = seen;
  const sx = (tip[0] / A - CENTER_X) * GAIN + .5, sy = (tip[1] - CENTER_Y) * GAIN + .5;
  wand.x = clamp(fX.filter(sx, dt), 0, 1);
  wand.y = clamp(fY.filter(sy, dt), 0, 1);
  wand.visible = true;
  lastSeen = now;
}

// The older way: find the hand, then look for a thin straight thing sticking out of it.
// 'wand' style with the trained finder: look for hands too, only to find the free one (the hand far from the wand).
function freeTick(now) {
  lastFreeVideoTime = video.currentTime;
  let res;
  try { res = detect(now); } catch { return; }
  const hands = (res && res.landmarks) || [];
  const A = (video.videoWidth || 640) / (video.videoHeight || 480);
  const near = [lastGrip, lastTip].filter(Boolean);
  let F = null, far = 0;
  for (const lm of hands) {
    const s = Math.max(Math.hypot((lm[9].x - lm[0].x) * A, lm[9].y - lm[0].y), 1e-3);
    const d = near.length ? Math.min(...near.map(q => dist(palmOf(lm, A), q))) / s : 0;
    if (near.length && d > 2.2 && d > far) { far = d; F = lm; }
  }
  setFree(F, A, now);
}

function handTick(now) {
  if (!landmarker) return lost(now);
  let res;
  try { res = detect(now); } catch { return; }
  const dt = clamp((now - lastT) / 1000, .001, .2);
  lastT = now;
  const hands = (res && res.landmarks) || [];
  const A = (video.videoWidth || 640) / (video.videoHeight || 480);
  const age = now - lastTipSeen, recent = !!lastTip && age < 400;
  if (!hands.length && !recent) return lost(now);
  let frame = null;
  try { frame = grabFrame(); } catch { /* camera frame not readable this instant: coast */ }
  const px = frame ? frame.h : 480;
  const tickNo = (tick.n = (tick.n || 0) + 1);
  if (tickNo % 30 === 0) for (const [key, m] of still) if (tickNo - m.last > (m.bg ? 150 : 8)) still.delete(key);
  const notFurniture = k => { const m = still.get(cell(k)); return !(m && m.bg); };
  const asStick = (k, scale) => ({ tip: [k.x1 / px, k.y1 / px], base: [k.x0 / px, k.y0 / px], len: k.len / px / scale, color: k.color, cut: k.cut, score: k.score || 0, picked: false });
  // Where the wand's end should be if it simply carried on from where it just was in the picture.
  const carried = recent ? [lastTip[0] + vel[0] * age, lastTip[1] + vel[1] * age] : null;

  // Measure a hand, and look for a wand sticking out of it.
  const look = lm => {
    const P = i => [(1 - lm[i].x) * A, lm[i].y];           // mirrored, isotropic units
    const w = P(0), m = P(9), i5 = P(5), p13 = P(13), p17 = P(17);
    const o = [(w[0] + i5[0] + m[0] + p13[0] + p17[0]) / 5, (w[1] + i5[1] + m[1] + p13[1] + p17[1]) / 5];
    let ux = m[0] - w[0], uy = m[1] - w[1];
    const l = Math.hypot(ux, uy) || 1e-6;
    ux /= l; uy /= l;
    const s = Math.max(l, 1.15 * Math.hypot(i5[0] - p17[0], i5[1] - p17[1]));
    const h = { o, ux, uy, s, finger: P(8), sticks: [], pick: null, score: 0, found: [] };
    h.fromHand = q => [o[0] + s * (q.a * ux - q.b * uy), o[1] + s * (q.a * uy + q.b * ux)];
    if (!frame) return h;
    let cx = 0, cy = 0, R = 0;
    const pts = lm.map((_, i) => P(i));
    for (const p of pts) { cx += p[0] / 21; cy += p[1] / 21; }
    for (const p of pts) R = Math.max(R, Math.hypot(p[0] - cx, p[1] - cy));
    h.circle = { cx, cy, R: R + .2 * s, s };
    h.found = findSticks(frame, { cx: cx * px, cy: cy * px, R: (R + .2 * s) * px, s: s * px });
    const usable = h.found.filter(notFurniture);
    // Where should the wand's end be? First of all: carrying on from where it just was in the picture.
    // Then: where the hand says it should be (less reliable — the hand measurement wobbles).
    const expect = [];
    if (recent) expect.push(carried.map(v => v * px), lastTip.map(v => v * px));
    if (live) expect.push(h.fromHand(live).map(v => v * px));
    if (fitted) expect.push(h.fromHand(fitted).map(v => v * px));
    // until the wand has been fitted, where we last saw "a wand" is only a hint
    const pick = pickStick(usable, { s: (sRef || s) * px, expect, trust: fitted ? 1 : .4, color: fitted && fitted.color, centre: [cx * px, cy * px], arm: [w[0] - cx, w[1] - cy] });
    h.sticks = usable.map(k => asStick(k, sRef || s));
    if (pick) { h.pick = h.sticks[usable.indexOf(pick.stick)]; h.pick.picked = true; h.score = pick.score; }
    return h;
  };
  // With two hands in view, the wand hand is the one with a wand in it; failing that, the one we were already following.
  const looked = hands.map(look);
  let H = looked[0] || null;
  if (looked.length > 1) {
    const d = h => prevO ? Math.hypot(h.o[0] - prevO[0], h.o[1] - prevO[1]) / h.s : 0;
    const rank = h => h.score * (d(h) < .8 ? 1.5 : 1) - (h.score ? 0 : d(h) * .01);
    for (const h of looked) if (rank(h) > rank(H)) H = h;
  }
  { const i = looked.findIndex(h => h !== H); setFree(i >= 0 && looked.length > 1 ? hands[i] : null, A, now); }
  if (H && !sRef) sRef = H.s;
  // Is this frame's hand measurement believable (about the usual size, and not teleported)?
  const sane = !!H && Math.abs(H.s / sRef - 1) < .35 && (!prevO || Math.hypot(H.o[0] - prevO[0], H.o[1] - prevO[1]) < 1.5 * sRef);
  if (H && prevO && Math.hypot(H.o[0] - prevO[0], H.o[1] - prevO[1]) > 1.5 * sRef) { wand.handSpeed = 9; prevO = null; still.clear(); }   // changed hands, or lost it for a moment

  // The hand finder has hiccups (above all in a fast swish). If it has lost the hand or the wand,
  // look for the wand where it was a moment ago, carried along by its own movement — no hand needed.
  let pick = H ? H.pick : null, sticks = H ? H.sticks : [];
  if (frame && recent && lastCircle && (!pick || !sane)) {
    const c = lastCircle, mx = vel[0] * age, my = vel[1] * age;
    const again = findSticks(frame, { cx: (c.cx + mx) * px, cy: (c.cy + my) * px, R: c.R * px, s: c.s * px }).filter(notFurniture);
    const p2 = pickStick(again, { s: sRef * px, expect: [carried.map(v => v * px), lastTip.map(v => v * px)], color: fitted && fitted.color });
    if (p2 && (!pick || p2.score > pick.score)) {
      sticks = again.map(k => asStick(k, sRef));
      pick = sticks[again.indexOf(p2.stick)]; pick.picked = true;
    }
  }
  if (!H && !pick) return lost(now);
  if (!H) {                                                // no hand this frame, but we still have the wand: stand-in hand
    const o = lastO ? [lastO[0] + vel[0] * age, lastO[1] + vel[1] * age] : pick.base;
    H = { o, ux: lastU[0], uy: lastU[1], s: sRef, finger: pick.tip, found: [], fromHand: null };
  }
  const { o, ux, uy, s } = H;
  const toHand = p => { const dx = p[0] - o[0], dy = p[1] - o[1]; return { a: (dx * ux + dy * uy) / s, b: (-dx * uy + dy * ux) / s }; };
  const fromHand = q => [o[0] + s * (q.a * ux - q.b * uy), o[1] + s * (q.a * uy + q.b * ux)];
  // Anything that sits in exactly the same spot of the picture while the hand moves well away from
  // where it was is part of the room (a shelf edge, a picture frame), not a wand: remember to ignore it.
  for (const k of H.found) {
    const key = cell(k), m = still.get(key);
    if (!m) still.set(key, { o: [o[0], o[1]], n: 1, last: tickNo, bg: false });
    else { m.n++; m.last = tickNo; if (m.n >= 4 && Math.hypot(o[0] - m.o[0], o[1] - m.o[1]) > .4 * s) m.bg = true; }
  }
  if (sane) sRef += (clamp(s, sRef * .7, sRef * 1.4) - sRef) * .08;

  let seen = false, base = null, tip = null;
  if (pick) {
    const k = pick;
    // How far is this from where the wand's end ought to be? Something turning up well away from
    // everywhere we expect it has to show up a few frames running before we believe it.
    const D = p => Math.hypot(k.tip[0] - p[0], k.tip[1] - p[1]) / sRef;
    let jump = live || recent ? Infinity : 0;
    if (recent) jump = Math.min(jump, D(lastTip), D(carried));
    if (live && sane) jump = Math.min(jump, D(fromHand(live)));
    if (jump > 1.1) {
      if (fresh && D(fresh.p) < .7) fresh.n++; else fresh = { n: 1 };
      fresh.p = k.tip;
    } else fresh = null;
    if (jump <= 1.1 || fresh.n >= 3) {
      // The cursor IS the end of the wand as the camera sees it (lightly steadied when it is barely moving).
      const d = recent ? Math.hypot(k.tip[0] - lastTip[0], k.tip[1] - lastTip[1]) : 1;
      const f = clamp(d / .012, .4, 1);
      tip = recent && f < 1 ? [lastTip[0] + (k.tip[0] - lastTip[0]) * f, lastTip[1] + (k.tip[1] - lastTip[1]) * f] : k.tip;
      if (recent && age > 0 && jump <= 1.1) vel = [vel[0] + ((tip[0] - lastTip[0]) / age - vel[0]) * .5, vel[1] + ((tip[1] - lastTip[1]) / age - vel[1]) * .5];
      else vel = [0, 0];
      if (sane) { live = toHand(tip); if (H.circle) lastCircle = H.circle; }   // remembered, so we can coast if it vanishes
      else if (lastCircle) lastCircle = { ...lastCircle, cx: lastCircle.cx + (tip[0] - lastTip[0]), cy: lastCircle.cy + (tip[1] - lastTip[1]) };
      lastTip = tip; seen = true; base = k.base; lastTipSeen = now; fresh = null;
    }
  } else fresh = null;
  // not seen for a while: drift back to how the wand sat at the fitting
  if (!seen && live && fitted && now - lastTipSeen > 2000) {
    const f = Math.min(1, dt * 1.5);
    live = { a: live.a + (fitted.a - live.a) * f, b: live.b + (fitted.b - live.b) * f };
  }
  if (!tip) {
    // Coasting. Go by the hand if its measurement is believable; if not, stay put for a moment rather than leap about.
    if (live && (sane || !recent)) tip = fromHand(live);
    else if (recent) tip = lastTip;
    else tip = H.finger;                                   // no wand seen at all yet: the index fingertip
  }
  if (prevO) {
    const sp = Math.hypot(o[0] - prevO[0], o[1] - prevO[1]) / dt;
    wand.handSpeed += (sp - wand.handSpeed) * Math.min(1, dt * 10);
  }
  prevO = o; lastO = o; lastU = [ux, uy]; prevWasNet = false;
  wand.hand = { o, u: [ux, uy], s, A, tip, seen, base, sticks };
  wand.seen = seen;
  const sx = (tip[0] / A - CENTER_X) * GAIN + .5, sy = (tip[1] - CENTER_Y) * GAIN + .5;
  wand.x = clamp(fX.filter(sx, dt), 0, 1);
  wand.y = clamp(fY.filter(sy, dt), 0, 1);
  wand.visible = true;
  lastSeen = now;
}

function lost(now) {
  wand.hand = null; prevO = null; wand.handSpeed = 9; wand.seen = false;
  if (now - lastSeen > 320) { wand.visible = false; fX.reset(); fY.reset(); }
}

// Little picture-in-picture overlay: the wand the game has found, and its end.
// A solid gold line means it can see the wand right now; a faint dashed one means it is coasting.
export function drawOverlay(cv) {
  const g = cv.getContext('2d');
  g.clearRect(0, 0, cv.width, cv.height);
  const h = wand.hand;
  if (!h) return;
  drawWand(g, h, cv.width, cv.height, 1);
}

export function drawWand(g, h, W, H, k = 1) {
  const X = p => p[0] / h.A * W, Y = p => p[1] * H;
  g.save();
  g.lineCap = 'round';
  if (h.seen && h.base) {
    g.strokeStyle = 'rgba(255,214,110,.95)'; g.lineWidth = 3 * k; g.shadowColor = '#ffd66e'; g.shadowBlur = 8 * k;
    g.beginPath(); g.moveTo(X(h.base), Y(h.base)); g.lineTo(X(h.tip), Y(h.tip)); g.stroke();
    g.fillStyle = '#fff8dc'; g.beginPath(); g.arc(X(h.tip), Y(h.tip), 5 * k, 0, 7); g.fill();
  } else {
    g.strokeStyle = 'rgba(246,227,161,.5)'; g.lineWidth = 2 * k; g.setLineDash([5 * k, 5 * k]);
    g.beginPath(); g.moveTo(X(h.o), Y(h.o)); g.lineTo(X(h.tip), Y(h.tip)); g.stroke();
    g.setLineDash([]);
    g.beginPath(); g.arc(X(h.tip), Y(h.tip), 5 * k, 0, 7); g.stroke();
  }
  g.restore();
}
