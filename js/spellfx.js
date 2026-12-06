// The spells of the duelling hall, as things you can see: each one flies as its own lit 3D effect, lands with a
// burst, and the practice dummy (or a rival's wand) reacts to it. The hall stage in world.js makes one of these
// and hands its doors to the duel:
//
//   cast(spellId, from, to, dur)   the spell in flight, from → to over dur seconds. Returns a handle:
//                                  { done (a promise: true if it arrived, false if cancelled), cancel(), seek(k),
//                                    rate, aim(to) }. seek(k) lets the caller move it (k 0..1) on its own clock.
//                                  'wrackthorn' is a beam that stays until cancelled (aim(to) moves its far end);
//                                  'frostguard' raises your own shield for dur seconds; 'candelume' is a light.
//                                  A rival's spells come at you: 'rival:bolt', 'rival:fire', 'rival:freeze',
//                                  'rival:disarm', 'rival:spark', 'rival:dark'.
//   impact(spellId, result, at)    what it does when it lands. result: 'hit', 'shielded', 'stagger', 'frozen',
//                                  'stunned', 'disarmed', 'burning', 'levitated', 'slammed', 'knocked'.
//                                  With a 'rival:…' id it lands on you instead.
//   levitate(on, who)              lifts the dummy off the floor, turning slowly, until levitate(false).
//                                  who 'me' lifts you instead.
//   prop(opts)                     lifts something from the hall (a crate, a great bauble, a bench) with a glow;
//   hurl(to, dur)                  throws it. At the camera, it is a rival's, thrown at you.
//
// Nothing here knows the rules of a duel: it only draws. Everything is built from shapes, shaders and painted
// textures in code, so there are no files to load.
import * as THREE from 'three';
import { SPELLS } from './gestures.js';

const V = (x = 0, y = 0, z = 0) => new THREE.Vector3(x, y, z);
const C = h => new THREE.Color(h);
const clamp = (x, a, b) => Math.min(b, Math.max(a, x));
const lerp = (a, b, k) => a + (b - a) * k;
const rnd = (a = 1, b) => b === undefined ? Math.random() * a : a + Math.random() * (b - a);
const rs = (a = 1) => (Math.random() * 2 - 1) * a;
const ease = t => t * t * (3 - 2 * t);
const pick = a => a[Math.floor(Math.random() * a.length)];
const UP = V(0, 1, 0);

// ---------- shader pieces ----------
const NOISE2 = `
float hash(vec2 p){ return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
float noise(vec2 p){ vec2 i = floor(p), f = fract(p); f = f * f * (3. - 2. * f);
  return mix(mix(hash(i), hash(i + vec2(1., 0.)), f.x), mix(hash(i + vec2(0., 1.)), hash(i + vec2(1., 1.)), f.x), f.y); }
float fbm(vec2 p){ return noise(p) * .5 + noise(p * 2.1 + 7.3) * .3 + noise(p * 4.3 + 1.7) * .2; }`;
const NOISE3 = `
float h3(vec3 p){ return fract(sin(dot(p, vec3(127.1, 311.7, 74.7))) * 43758.5453); }
float n3(vec3 p){ vec3 i = floor(p), f = fract(p); f = f * f * (3. - 2. * f);
  return mix(mix(mix(h3(i), h3(i + vec3(1., 0., 0.)), f.x), mix(h3(i + vec3(0., 1., 0.)), h3(i + vec3(1., 1., 0.)), f.x), f.y),
             mix(mix(h3(i + vec3(0., 0., 1.)), h3(i + vec3(1., 0., 1.)), f.x), mix(h3(i + vec3(0., 1., 1.)), h3(i + vec3(1., 1., 1.)), f.x), f.y), f.z); }`;
const HEX = `
float hexDist(vec2 p){ p = abs(p); return max(dot(p, vec2(.5, .8660254)), p.x); }
float hexEdge(vec2 uv){ vec2 r = vec2(1., 1.7320508), h = r * .5; vec2 a = mod(uv, r) - h, b = mod(uv - h, r) - h;
  vec2 g = dot(a, a) < dot(b, b) ? a : b; return .5 - hexDist(g); }`;

// The dummy's cut-out, drawn so a spell can mark it: frost that creeps up from its feet, char and embers, the
// crawl of a stun, a white-hot flash when it is struck, and the light of whatever is flying at it.
export function dummyMaterial(map) {
  const img = map.image || {}, tw = img.naturalWidth || img.width || 256, th = img.naturalHeight || img.height || 256;
  const m = new THREE.ShaderMaterial({
    uniforms: {
      map: { value: map }, diffuse: { value: C(0xffffff) }, opacity: { value: 0 }, uTime: { value: 0 },
      uTexel: { value: new THREE.Vector2(3 / tw, 3 / th) },
      uFlash: { value: new THREE.Vector4(1, 1, 1, 0) }, uLight: { value: C(0x000000) },
      uBurn: { value: 0 }, uIce: { value: 0 }, uShock: { value: 0 }, uWrack: { value: 0 }, uLift: { value: 0 },
    },
    vertexShader: 'varying vec2 vUv; void main(){ vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.); }',
    fragmentShader: `
uniform sampler2D map; uniform vec3 diffuse, uLight; uniform float opacity, uTime, uBurn, uIce, uShock, uWrack, uLift;
uniform vec2 uTexel; uniform vec4 uFlash; varying vec2 vUv;
${NOISE2}
void main(){
  vec4 t = texture2D(map, vUv);
  if (t.a < .004) discard;
  vec3 c = t.rgb * diffuse;
  float an = (texture2D(map, vUv + vec2(uTexel.x, 0.)).a + texture2D(map, vUv - vec2(uTexel.x, 0.)).a
            + texture2D(map, vUv + vec2(0., uTexel.y)).a + texture2D(map, vUv - vec2(0., uTexel.y)).a) * .25;
  float rim = smoothstep(.05, .55, t.a * (1. - an));
  float lum = dot(t.rgb, vec3(.3, .59, .11));
  if (uBurn > .001) {                                   // charred, with embers glowing through and a hot edge
    float n = fbm(vUv * vec2(9., 14.) + vec2(0., -uTime * .2));
    c *= 1. - uBurn * (.3 + .45 * n) * .6;
    float h = fbm(vUv * vec2(13., 20.) + vec2(uTime * .05, -uTime * .22));
    float crack = (1. - smoothstep(0., .045, abs(h - .5))) * smoothstep(.2, .6, n);
    c += vec3(1., .38, .06) * crack * uBurn * (1.3 + .6 * sin(uTime * 8. + vUv.y * 40.));
    c += vec3(1., .5, .12) * rim * uBurn * 1.3;
  }
  if (uIce > .001) {                                    // ice creeping up from the feet, in facets that glint
    float n = fbm(vUv * vec2(7., 11.));
    float front = uIce * 1.4 - .12;
    float m = smoothstep(front, front - .2, vUv.y + (n - .5) * .3);
    vec2 g = vUv * vec2(9., 15.) + n * 1.6; float cell = hash(floor(g));
    vec2 gf = fract(g) - .5; float facet = .75 + .35 * (gf.x * (cell - .5) * 2. + gf.y * .6);
    vec3 ice = mix(vec3(.38, .66, .93), vec3(.88, .97, 1.), clamp(cell * .5 + lum * .8, 0., 1.)) * facet;
    float glint = pow(max(0., sin(cell * 40. + uTime * 2.2)), 30.);
    c = mix(c, ice * (.5 + lum * .9), m * .82) + vec3(.85, .97, 1.) * glint * m * .7;
    float edge = smoothstep(0., .1, m) * (1. - smoothstep(.1, .45, m));
    c += vec3(.75, .96, 1.) * edge * 1.3 * (1. - smoothstep(.9, 1., uIce));
    c += vec3(.5, .82, 1.) * rim * m;
  }
  if (uShock > .001) {                                  // forks of light crawling over it
    float n = fbm(vUv * vec2(6., 9.) + floor(uTime * 20.) * vec2(.37, .71));
    float v = (1. - smoothstep(0., .016, abs(n - .5))) * step(.35, hash(vec2(floor(uTime * 20.), floor(vUv.y * 5.))));
    c += vec3(1., .93, .45) * (v * 2.2 + rim * (.5 + .5 * sin(uTime * 43.))) * uShock;
  }
  if (uWrack > .001) {                                  // thorn-dark veins
    float n = fbm(vUv * vec2(8., 12.) + vec2(0., uTime * .6));
    float v = 1. - smoothstep(0., .04, abs(n - .5));
    c = mix(c, c * vec3(.75, .3, .42), uWrack * .5) + vec3(1., .2, .5) * (v + rim) * uWrack * .9;
  }
  c += vec3(.55, .8, 1.) * rim * uLift * (.8 + .3 * sin(uTime * 5.));     // held in the air: a pale outline
  c += (t.rgb * .9 + rim * .5) * uLight;
  c = mix(c, uFlash.rgb, uFlash.a * .5) + uFlash.rgb * uFlash.a * (.25 + rim * .6);
  gl_FragColor = vec4(c, t.a * opacity);
  #include <colorspace_fragment>
}`,
    transparent: true, depthWrite: false, toneMapped: false,
  });
  m.color = m.uniforms.diffuse.value;                      // (the stage tints it and fades it as it did the plain one)
  m.onBeforeRender = () => { m.uniforms.opacity.value = m.opacity; };
  return m;
}

// A shield of ice round the opponent: a dome of six-sided panes, bright at the rim, that rings where it is struck.
// (`material.opacity` fades it in and out, as before.)
export function shieldMaterial(color = 0x8fd0ff) {
  const m = new THREE.ShaderMaterial({
    uniforms: { uColor: { value: C(color) }, opacity: { value: 0 }, uTime: { value: 0 }, uHit: { value: V(0, 0, 1) }, uHitT: { value: 1 } },
    vertexShader: `varying vec3 vN, vV, vP; void main(){ vP = position; vec4 mv = modelViewMatrix * vec4(position, 1.);
      vN = normalize(normalMatrix * normal); vV = normalize(-mv.xyz); gl_Position = projectionMatrix * mv; }`,
    fragmentShader: `
uniform vec3 uColor, uHit; uniform float opacity, uTime, uHitT; varying vec3 vN, vV, vP;
${HEX}
void main(){
  vec3 p = normalize(vP);
  float fres = pow(1. - abs(dot(normalize(vN), normalize(vV))), 2.2);
  float line = smoothstep(.07, 0., hexEdge(vec2(atan(p.x, p.z) * 1.9, p.y * 2.4) * 2.6));
  float sweep = .55 + .45 * sin(uTime * 2.6 - p.y * 7.);
  float d = acos(clamp(dot(p, normalize(uHit)), -1., 1.));
  float rip = smoothstep(.22, 0., abs(d - uHitT * 2.8)) * (1. - uHitT);
  float glow = smoothstep(1.2, 0., d) * (1. - uHitT);
  float a = fres * 1.1 + line * (.22 + .5 * fres) * sweep + rip * (.9 + line) + glow * .6;
  gl_FragColor = vec4(uColor * (1. + fres) + vec3(1.) * (rip + glow * .5), a * opacity);
  #include <colorspace_fragment>
}`,
    transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, side: THREE.FrontSide,
  });
  m.onBeforeRender = () => { m.uniforms.opacity.value = m.opacity; };
  return m;
}

// ---------- which spell looks like what ----------
// head: the thing that flies; c: its light; trails: ribbons drawn behind it; arc: how high its path bows
const STYLES = {
  snowbolt: { head: 'shard', fam: 'ice', c: 0xa8dcff, arc: .1, trails: [{ w: .3, c0: 0xffffff, c1: 0x6fbcff, noise: .35 }] },
  hearthflare: { head: 'fire', fam: 'fire', c: 0xff8a2a, arc: .16, trails: [{ w: .5, c0: 0xffe7a0, c1: 0xff4a0c, noise: .95, n: 26 }] },
  thawsplash: { head: 'water', fam: 'water', c: 0x6fc4ff, arc: .28, wave: .16, trails: [{ w: .42, c0: 0xeaf8ff, c1: 0x2f9cff, noise: .55, n: 30, fade: .9 }] },
  driftaloft: { head: 'wisp', fam: 'lift', c: 0xbfe3ff, arc: .22, trails: [{ w: .1, c0: 0xffffff, c1: 0x9fd0ff, helix: [.16, 15, 0] }, { w: .1, c0: 0xffffff, c1: 0x9fd0ff, helix: [.16, 15, Math.PI] }] },
  unmitten: { head: 'whip', fam: 'pink', c: 0xff8ad6, arc: .04, trails: [{ w: .1, c0: 0xffffff, c1: 0xff5ac0, helix: [.13, 30, 0] }, { w: .1, c0: 0xffd0f0, c1: 0xff5ac0, helix: [.13, 30, Math.PI] }] },
  stillstrike: { head: 'bolt', fam: 'shock', c: 0xffe36a, arc: 0, trails: [{ w: .16, c0: 0xffffff, c1: 0xffd23a, n: 14 }] },
  rimebind: { head: 'frost', fam: 'frost', c: 0xa8f0ff, arc: .08, trails: [{ w: .46, c0: 0xf0fdff, c1: 0x58c8e8, noise: .6, n: 26 }] },
  wrackthorn: { head: 'beam', fam: 'thorn', c: 0xd0306a },
  frostguard: { head: 'shield', fam: 'ice', c: 0x9fd0ff },
  candelume: { head: 'light', fam: 'light', c: 0xfff1b8 },
  spark: { head: 'spark', fam: 'spark', c: 0xffe08a, arc: .03, trails: [{ w: .12, c0: 0xffffff, c1: 0xffc23a, n: 12 }] },
  hurl: { head: 'orb', fam: 'heavy', c: 0xbfe3ff },
  'rival:bolt': { head: 'hex', fam: 'hex', c: 0xff4a5a, arc: .1, trails: [{ w: .4, c0: 0xffd0d0, c1: 0xc0102a, noise: .7 }, { w: .07, c0: 0xffffff, c1: 0xff2a4a, helix: [.2, 22, 0] }] },
  'rival:fire': { head: 'fire', fam: 'fire', c: 0xff8a2a, arc: .18, size: 1.35, trails: [{ w: .62, c0: 0xffe7a0, c1: 0xff4a0c, noise: .95, n: 26 }] },
  'rival:freeze': { head: 'frost', fam: 'frost', c: 0xa8f0ff, arc: .1, size: 1.2, trails: [{ w: .5, c0: 0xf0fdff, c1: 0x58c8e8, noise: .6, n: 26 }] },
  'rival:disarm': { head: 'whip', fam: 'pink', c: 0xffe08a, arc: .04, trails: [{ w: .1, c0: 0xffffff, c1: 0xffc23a, helix: [.13, 30, 0] }, { w: .1, c0: 0xfff0c0, c1: 0xffb020, helix: [.13, 30, Math.PI] }] },
  'rival:spark': { head: 'spark', fam: 'spark', c: 0xffe08a, arc: .03, trails: [{ w: .12, c0: 0xffffff, c1: 0xffc23a, n: 12 }] },
  'rival:dark': { head: 'hex', fam: 'dark', c: 0x8a6aff, arc: .1, palette: [0xe0d0ff, 0x6a3aff, 0x12062a], trails: [{ w: .45, c0: 0xcfc0ff, c1: 0x3a1a9a, noise: .8 }] },
};
STYLES['rival:lock'] = { ...STYLES['rival:dark'], c: 0xd0d0e0, palette: [0xffffff, 0xb0b0d0, 0x20202a], trails: [{ w: .4, c0: 0xffffff, c1: 0x7070a0, noise: .5 }] };
const styleOf = id => {
  if (STYLES[id]) return STYLES[id];
  const col = SPELLS[id] ? C(SPELLS[id].color).getHex() : 0xcfc0ff;       // a spell with no look of its own: a plain bright bolt of its colour
  return { head: 'orb', fam: 'arcane', c: col, arc: .08, trails: [{ w: .3, c0: 0xffffff, c1: col, noise: .3 }] };
};
// the colour of the flash and the light a family of spell throws
const FAM = {
  ice: 0xbfe6ff, fire: 0xff8a2a, water: 0x7fd0ff, lift: 0xbfe3ff, pink: 0xff8ad6, shock: 0xffe36a, frost: 0xa8f0ff, thorn: 0xff3a7a,
  spark: 0xffe08a, heavy: 0xffe6c0, hex: 0xff4a5a, dark: 0x8a6aff, light: 0xfff1b8, arcane: 0xcfc0ff,
};

// ====================================================================
export function makeSpellFx({ scene, camera, keep = o => o, anchors, shake = () => {}, viewHeight = () => innerHeight, floorY = 0 }) {
  const root = keep(new THREE.Group()); scene.add(root);
  const hud = new THREE.Group(); camera.add(hud);          // what belongs to you: your shield, what hits you
  const owned = [];                                        // textures to free at the end
  let time = 0, stop = 0;

  // ---------- painted textures ----------
  const paint = (size, fn) => {
    const c = document.createElement('canvas'); c.width = c.height = size; fn(c.getContext('2d'), size);
    const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; owned.push(t); return t;
  };
  const T = {
    glow: paint(128, (g, s) => {
      const gr = g.createRadialGradient(s / 2, s / 2, 0, s / 2, s / 2, s / 2);
      gr.addColorStop(0, 'rgba(255,255,255,1)'); gr.addColorStop(.2, 'rgba(255,255,255,.62)'); gr.addColorStop(.5, 'rgba(255,255,255,.15)'); gr.addColorStop(1, 'rgba(255,255,255,0)');
      g.fillStyle = gr; g.fillRect(0, 0, s, s);
    }),
    dot: paint(64, (g, s) => {
      const gr = g.createRadialGradient(s / 2, s / 2, 0, s / 2, s / 2, s / 2);
      gr.addColorStop(0, 'rgba(255,255,255,1)'); gr.addColorStop(.2, 'rgba(255,255,255,.92)'); gr.addColorStop(.45, 'rgba(255,255,255,.32)'); gr.addColorStop(.75, 'rgba(255,255,255,.07)'); gr.addColorStop(1, 'rgba(255,255,255,0)');
      g.fillStyle = gr; g.fillRect(0, 0, s, s);
    }),
    puff: paint(128, (g, s) => {
      for (let i = 0; i < 9; i++) {
        const x = s / 2 + rs(s * .2), y = s / 2 + rs(s * .2), r = rnd(s * .16, s * .3);
        const gr = g.createRadialGradient(x, y, 0, x, y, r);
        gr.addColorStop(0, 'rgba(255,255,255,.5)'); gr.addColorStop(1, 'rgba(255,255,255,0)');
        g.fillStyle = gr; g.fillRect(0, 0, s, s);
      }
    }),
    ring: paint(256, (g, s) => {
      g.strokeStyle = '#fff'; g.shadowColor = '#fff';
      for (const [w, b, a] of [[10, 26, .35], [5, 10, .7], [2, 0, 1]]) { g.globalAlpha = a; g.lineWidth = w; g.shadowBlur = b; g.beginPath(); g.arc(s / 2, s / 2, s * .4, 0, 7); g.stroke(); }
    }),
    star: paint(256, (g, s) => {
      g.translate(s / 2, s / 2); g.globalCompositeOperation = 'lighter';
      for (let i = 0; i < 4; i++) {
        g.rotate(Math.PI / 4);
        const len = i % 2 ? s * .3 : s * .5, gr = g.createLinearGradient(-len, 0, len, 0);
        gr.addColorStop(0, 'rgba(255,255,255,0)'); gr.addColorStop(.5, 'rgba(255,255,255,.95)'); gr.addColorStop(1, 'rgba(255,255,255,0)');
        g.fillStyle = gr; g.beginPath(); g.moveTo(-len, 0); g.quadraticCurveTo(0, -s * .028, len, 0); g.quadraticCurveTo(0, s * .028, -len, 0); g.fill();
      }
      const gr = g.createRadialGradient(0, 0, 0, 0, 0, s * .2);
      gr.addColorStop(0, 'rgba(255,255,255,1)'); gr.addColorStop(1, 'rgba(255,255,255,0)'); g.fillStyle = gr; g.fillRect(-s / 2, -s / 2, s, s);
    }),
    flake: paint(128, (g, s) => {
      g.translate(s / 2, s / 2); g.strokeStyle = '#fff'; g.lineCap = 'round'; g.shadowColor = '#fff'; g.shadowBlur = 6;
      for (let i = 0; i < 6; i++) {
        g.rotate(Math.PI / 3); g.lineWidth = 5; g.beginPath(); g.moveTo(0, 0); g.lineTo(0, -s * .42); g.stroke();
        g.lineWidth = 3.5;
        for (const d of [.2, .31]) { g.beginPath(); g.moveTo(-s * .09, -s * (d + .08)); g.lineTo(0, -s * d); g.lineTo(s * .09, -s * (d + .08)); g.stroke(); }
      }
    }),
    wood: paint(256, (g, s) => {
      for (let i = 0; i < 4; i++) {
        const v = .78 + Math.random() * .3;
        g.fillStyle = `rgb(${Math.round(128 * v)},${Math.round(84 * v)},${Math.round(48 * v)})`; g.fillRect(0, i * s / 4, s, s / 4 - 3);
        g.fillStyle = 'rgba(20,10,4,.9)'; g.fillRect(0, (i + 1) * s / 4 - 3, s, 3);
        for (let k = 0; k < 26; k++) { g.fillStyle = `rgba(30,14,4,${Math.random() * .22})`; g.fillRect(0, i * s / 4 + Math.random() * (s / 4 - 4), s, 1 + Math.random() * 1.5); }
        for (const x of [14, s - 14]) { g.fillStyle = 'rgba(30,26,24,.9)'; g.beginPath(); g.arc(x, i * s / 4 + s / 8, 3.2, 0, 7); g.fill(); }
      }
      g.fillStyle = 'rgba(70,40,18,.92)'; g.fillRect(0, 0, 22, s); g.fillRect(s - 22, 0, 22, s); g.fillRect(0, 0, s, 22); g.fillRect(0, s - 22, s, 22);
      g.strokeStyle = 'rgba(20,10,4,.7)'; g.lineWidth = 2; g.strokeRect(22, 22, s - 44, s - 44);
    }),
  };

  // ---------- two clouds of particles: bright ones that add their light, and smoke that hides what is behind ----------
  function cloud(max, map, blending, order) {
    const P = new Float32Array(max * 3), K = new Float32Array(max * 4), S = new Float32Array(max);
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.BufferAttribute(P, 3)); geo.setAttribute('pcolor', new THREE.BufferAttribute(K, 4)); geo.setAttribute('psize', new THREE.BufferAttribute(S, 1));
    const mat = new THREE.ShaderMaterial({
      uniforms: { map: { value: map }, uScale: { value: 600 }, uMax: { value: 200 } },
      vertexShader: `attribute vec4 pcolor; attribute float psize; uniform float uScale, uMax; varying vec4 vC;
        void main(){ vC = pcolor; vec4 mv = modelViewMatrix * vec4(position, 1.); gl_PointSize = min(uMax, psize * uScale / max(.08, -mv.z)); gl_Position = projectionMatrix * mv; }`,
      fragmentShader: 'uniform sampler2D map; varying vec4 vC; void main(){ vec4 t = texture2D(map, gl_PointCoord); gl_FragColor = vec4(vC.rgb, t.a * vC.a);\n#include <colorspace_fragment>\n}',
      transparent: true, depthWrite: false, blending,
    });
    const pts = new THREE.Points(geo, mat); pts.frustumCulled = false; pts.renderOrder = order; root.add(pts);
    const items = new Array(max).fill(null); let next = 0;
    return {
      mat,
      // o: x y z, vx vy vz, life, s0 → s1 (size), c0 → c1 (colour), a (alpha), g (gravity), drag, fin (fade-in), pow, floor
      emit(o) { o.t = 0; items[next] = o; next = (next + 1) % max; },
      update(dt) {
        for (let i = 0; i < max; i++) {
          const o = items[i];
          if (!o) { S[i] = 0; continue; }
          o.t += dt;
          const k = o.t / o.life;
          if (k >= 1) { items[i] = null; S[i] = 0; continue; }
          const d = Math.exp(-o.drag * dt);
          o.vx *= d; o.vy = o.vy * d - o.g * dt; o.vz *= d;
          o.x += o.vx * dt; o.y += o.vy * dt; o.z += o.vz * dt;
          if (o.floor !== undefined && o.y < o.floor) { o.y = o.floor; o.vy *= -.3; o.vx *= .55; o.vz *= .55; }
          P[i * 3] = o.x; P[i * 3 + 1] = o.y; P[i * 3 + 2] = o.z;
          S[i] = lerp(o.s0, o.s1, k);
          const c0 = o.c0, c1 = o.c1 || c0;
          K[i * 4] = lerp(c0.r, c1.r, k); K[i * 4 + 1] = lerp(c0.g, c1.g, k); K[i * 4 + 2] = lerp(c0.b, c1.b, k);
          K[i * 4 + 3] = o.a * Math.min(1, o.t / o.fin) * (o.pow === 1 ? 1 - k : Math.pow(1 - k, o.pow));
        }
        geo.attributes.position.needsUpdate = geo.attributes.pcolor.needsUpdate = geo.attributes.psize.needsUpdate = true;
      },
    };
  }
  const smoke = cloud(420, T.puff, THREE.NormalBlending, 1);
  const sparks = cloud(1800, T.dot, THREE.AdditiveBlending, 2);
  const fire = cloud(500, T.puff, THREE.AdditiveBlending, 2);                // soft tongues of flame and glows
  const WHITE = C(0xffffff), SOOT = C(0x3a2c26), ASH = C(0x8a7c72), SNOW = C(0xeef6ff), DUST = C(0x8a7a66), STEAM = C(0xd8e8f0);

  // one particle: where, how fast, and anything that is not the usual
  const mote = (sys, p, v, o) => sys.emit({ x: p.x, y: p.y, z: p.z, vx: v.x, vy: v.y, vz: v.z, life: .6, s0: .08, s1: 0, c0: WHITE, c1: null, a: 1, g: 0, drag: 1.2, fin: .001, pow: 1, ...o });
  const tmp = V(), tmp2 = V();
  // n of them thrown out from `at`: all ways round, or within a cone of `dir` (cone 0 = dead along it, 1 = wide)
  function burst(sys, at, n, { speed = [1, 3], dir = null, cone = 1, life = [.4, .9], size = [.05, .12], end = 0, spread = 0, up = 0, ...o } = {}) {
    for (let i = 0; i < n; i++) {
      tmp.set(rs(), rs(), rs()); if (tmp.lengthSq() < .001) tmp.set(0, 1, 0); tmp.normalize();
      if (dir) tmp.multiplyScalar(cone).add(dir).normalize();
      tmp.multiplyScalar(rnd(speed[0], speed[1])); tmp.y += up;
      tmp2.set(at.x + rs(spread), at.y + rs(spread), at.z + rs(spread));
      const s = rnd(size[0], size[1]);
      mote(sys, tmp2, tmp, { life: rnd(life[0], life[1]), s0: s, s1: typeof end === 'function' ? end(s) : s * end, ...o });
    }
  }

  // ---------- flashes, rings and borrowed lights ----------
  const flashes = [];
  function flash(at, color, size, dur = .25, { map = T.glow, a = 1, grow = 1.5, parent = root, spin = 0, order = 3 } = {}) {
    const s = new THREE.Sprite(new THREE.SpriteMaterial({ map, color, transparent: true, opacity: a, blending: THREE.AdditiveBlending, depthWrite: false, depthTest: parent === root }));
    s.position.copy(at); s.scale.setScalar(size); s.renderOrder = order; parent.add(s);
    flashes.push({ o: s, t: 0, dur, s0: size, s1: size * grow, a, spin });
    return s;
  }
  const ring = (at, color, s0, s1, dur = .35, a = .9, parent = root) => flash(at, color, s0, dur, { map: T.ring, a, grow: s1 / s0, parent });
  const flatGeo = new THREE.PlaneGeometry(1, 1).rotateX(-Math.PI / 2);
  function floorRing(at, color, s0, s1, dur = .5, { a = .8, map = T.ring, blending = THREE.AdditiveBlending } = {}) {
    const m = new THREE.Mesh(flatGeo, new THREE.MeshBasicMaterial({ map, color, transparent: true, opacity: a, blending, depthWrite: false }));
    m.position.set(at.x, floorY + .02, at.z); m.scale.setScalar(s0); m.renderOrder = 1; root.add(m);
    flashes.push({ o: m, t: 0, dur, s0, s1, a, spin: 0 });
    return m;
  }
  const lights = [0, 1, 2, 3].map(() => { const l = new THREE.PointLight(0xffffff, 0, 7); root.add(l); return { l, t: 0, dur: 0, i: 0, held: false }; });
  let lightIx = 0;
  function borrowLight() { for (let n = 0; n < lights.length; n++) { const L = lights[(lightIx + n) % lights.length]; if (!L.held) { lightIx = (lightIx + n + 1) % lights.length; return L; } } return lights[0]; }
  function lightFlash(at, color, intensity, dur = .3) { const L = borrowLight(); L.l.position.copy(at); L.l.color.set(color); L.i = intensity; L.t = 0; L.dur = dur; L.l.intensity = intensity; }

  // ---------- lumps that fly: shards of ice, planks, chips of stone, thorns, splinters of glass ----------
  const G = {
    oct: new THREE.OctahedronGeometry(1, 0), ico: new THREE.IcosahedronGeometry(1, 0), ball: new THREE.SphereGeometry(1, 36, 26), sph: new THREE.SphereGeometry(1, 18, 12),
    box: new THREE.BoxGeometry(1, 1, 1), cone: new THREE.ConeGeometry(1, 1, 5), tet: new THREE.TetrahedronGeometry(1, 0), torus: new THREE.TorusGeometry(1, .09, 8, 30),
  };
  const M = {
    ice: new THREE.MeshStandardMaterial({ color: 0xcfeeff, emissive: 0x3f9ae0, emissiveIntensity: .75, roughness: .1, metalness: .25, flatShading: true, transparent: true, opacity: .92 }),
    rime: new THREE.MeshStandardMaterial({ color: 0xd8fbff, emissive: 0x38c0e0, emissiveIntensity: .95, roughness: .08, metalness: .3, flatShading: true, transparent: true, opacity: .9 }),
    water: new THREE.MeshStandardMaterial({ color: 0x6fc0ff, emissive: 0x1a6ad8, emissiveIntensity: .8, roughness: .04, metalness: .35, transparent: true, opacity: .86 }),
    wood: new THREE.MeshStandardMaterial({ color: 0xffffff, map: T.wood, roughness: .8, emissive: 0x4a3626, emissiveMap: T.wood, emissiveIntensity: .7 }),
    woodDark: new THREE.MeshStandardMaterial({ color: 0x6a4424, roughness: .85, emissive: 0x24160c }),
    stone: new THREE.MeshStandardMaterial({ color: 0x6c6470, roughness: 1, flatShading: true }),
    thorn: new THREE.MeshStandardMaterial({ color: 0x3a0a1e, emissive: 0xc01a5a, emissiveIntensity: .7, roughness: .5, flatShading: true }),
    glass: new THREE.MeshStandardMaterial({ color: 0xb3202e, emissive: 0x4a060c, emissiveIntensity: .6, roughness: .2, metalness: .35, flatShading: true }),
    gold: new THREE.MeshStandardMaterial({ color: 0xe0b85a, emissive: 0x3a2804, roughness: .3, metalness: .7 }),
    spike: new THREE.MeshStandardMaterial({ color: 0xd8fbff, emissive: 0x2aa8d8, emissiveIntensity: .8, roughness: .08, metalness: .3, flatShading: true, transparent: true, opacity: .74 }),
    snow: new THREE.MeshStandardMaterial({ color: 0xf4f8ff, emissive: 0x56607a, emissiveIntensity: .5, roughness: 1 }),
  };
  const chunks = [];
  // kind: [geometry, material, the shape it is stretched to]
  const CHUNK = {
    shard: () => [G.oct, M.ice, [rnd(.025, .05), rnd(.07, .16), rnd(.025, .05)]],
    rime: () => [G.oct, M.rime, [rnd(.02, .045), rnd(.06, .14), rnd(.02, .045)]],
    plank: () => [G.box, pick([M.wood, M.wood, M.woodDark]), [rnd(.12, .3), rnd(.04, .07), rnd(.012, .02)]],
    chip: () => [G.ico, M.stone, [rnd(.025, .06), rnd(.02, .05), rnd(.025, .06)]],
    thorn: () => [G.cone, M.thorn, [.018, rnd(.08, .14), .018]],
    glass: () => [G.tet, M.glass, [rnd(.03, .07), rnd(.03, .07), rnd(.012, .02)]],
    blob: () => { const s = rnd(.03, .06); return [G.sph, M.water, [s, s * 1.3, s]]; },
  };
  function debris(kind, at, n, { speed = [1.5, 4], dir = null, cone = 1, up = 1.5, life = [.9, 1.5], g = 9, spread = .1, scale = 1 } = {}) {
    for (let i = 0; i < n; i++) {
      const [geo, mat, s] = CHUNK[kind]();
      const m = new THREE.Mesh(geo, mat);
      m.scale.set(s[0] * scale, s[1] * scale, s[2] * scale); m.position.set(at.x + rs(spread), at.y + rs(spread), at.z + rs(spread));
      m.rotation.set(rnd(6), rnd(6), rnd(6));
      const v = V(rs(), rs(), rs()).normalize(); if (dir) v.multiplyScalar(cone).add(dir).normalize();
      v.multiplyScalar(rnd(speed[0], speed[1])); v.y += up;
      root.add(m);
      chunks.push({ m, v, w: V(rs(9), rs(9), rs(9)), g, t: 0, life: rnd(life[0], life[1]), s: m.scale.clone() });
    }
  }

  // ---------- ribbons: a trail drawn behind something moving, or a fork of lightning between two points ----------
  const ribbons = [];
  function ribbon({ n = 16, w = .3, c0 = 0xffffff, c1 = 0xffffff, noise = 0, fade = 1.3, alpha = 1, step = 1 / 70, flat = false, nose = false } = {}) {
    const pos = new Float32Array(n * 6), uv = new Float32Array(n * 4), idx = [];
    for (let i = 0; i < n; i++) { uv[i * 4] = uv[i * 4 + 2] = i / (n - 1); uv[i * 4 + 1] = 0; uv[i * 4 + 3] = 1; if (i < n - 1) idx.push(i * 2, i * 2 + 1, i * 2 + 2, i * 2 + 1, i * 2 + 3, i * 2 + 2); }
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.BufferAttribute(pos, 3)); geo.setAttribute('uv', new THREE.BufferAttribute(uv, 2)); geo.setIndex(idx);
    const mat = new THREE.ShaderMaterial({
      uniforms: { c0: { value: C(c0) }, c1: { value: C(c1) }, uTime: { value: 0 }, uNoise: { value: noise }, uFade: { value: flat ? 0 : fade }, uAlpha: { value: alpha }, uSeed: { value: rnd(50) } },
      vertexShader: 'varying vec2 vUv; void main(){ vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.); }',
      fragmentShader: `uniform vec3 c0, c1; uniform float uTime, uNoise, uFade, uAlpha, uSeed; varying vec2 vUv;
${NOISE2}
void main(){
  float v = abs(vUv.y - .5) * 2.;
  float n = mix(1., smoothstep(.22, .72, fbm(vec2(vUv.x * 6. - uTime * 5. + uSeed, vUv.y * 3. + uSeed))) * 1.9, uNoise);
  float prof = pow(max(0., 1. - v), 1.4 + uNoise);
  float a = prof * (uFade > 0. ? pow(max(0., 1. - vUv.x), uFade) : 1.) * n * uAlpha;
  vec3 c = mix(c0, c1, smoothstep(0., .6, vUv.x + v * .35)) * 1.5 + vec3(1.) * pow(max(0., 1. - v), 6.) * (1. - vUv.x);
  gl_FragColor = vec4(c, a);
  #include <colorspace_fragment>
}`,
      transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, side: THREE.DoubleSide,
    });
    const mesh = new THREE.Mesh(geo, mat); mesh.frustumCulled = false; mesh.renderOrder = 2; root.add(mesh);
    const pts = Array.from({ length: n }, () => V());
    const side = V(), tan = V(), eye = V(), last = V(0, 1, 0);
    const r = {
      mesh, mat, pts, n, w, flat, acc: 0, left: -1, dead: false, alpha, laid: flat ? n : 1,
      reset(p) { for (const q of pts) q.copy(p); r.laid = 1; },
      // the head has moved to p: the rest follows, a step at a time
      follow(p, dt) {
        r.acc += dt;
        while (r.acc >= step) { r.acc -= step; for (let i = n - 1; i > 0; i--) pts[i].copy(pts[i - 1]); if (r.laid < n) r.laid++; }
        pts[0].copy(p);
      },
      // a jagged line from a to b (lightning), re-drawn whenever it is called
      jag(a, b, amp) {
        r.laid = n;
        for (let i = 0; i < n; i++) { const k = i / (n - 1), j = Math.sin(k * Math.PI) * amp; pts[i].lerpVectors(a, b, k); if (i && i < n - 1) pts[i].add(tmp.set(rs(j), rs(j), rs(j))); }
      },
      // let go of it: it fades where it lies, and is then taken away
      release(dur = .3) { if (r.left < 0) { r.left = r.total = dur; } },
      draw() {
        camera.getWorldPosition(eye);
        for (let i = 0; i < n; i++) {
          const a = pts[Math.max(0, i - 1)], b = pts[Math.min(n - 1, i + 1)];
          tan.subVectors(a, b); side.subVectors(eye, pts[i]).cross(tan);
          if (side.lengthSq() < 1e-10) side.copy(last); else { side.normalize(); last.copy(side); }
          const k = Math.min(1, i / Math.max(1, r.laid - 1)), wk = r.w * .5 * (nose ? Math.min(1, .12 + i / (n - 1) * 5) : r.flat ? 1 : Math.min(1, .3 + k * 6) * Math.pow(1 - k, .7));
          uv[i * 4] = uv[i * 4 + 2] = r.flat ? i / (n - 1) : k;
          pos[i * 6] = pts[i].x + side.x * wk; pos[i * 6 + 1] = pts[i].y + side.y * wk; pos[i * 6 + 2] = pts[i].z + side.z * wk;
          pos[i * 6 + 3] = pts[i].x - side.x * wk; pos[i * 6 + 4] = pts[i].y - side.y * wk; pos[i * 6 + 5] = pts[i].z - side.z * wk;
        }
        geo.attributes.position.needsUpdate = geo.attributes.uv.needsUpdate = true;
      },
      kill() { if (r.dead) return; r.dead = true; root.remove(mesh); geo.dispose(); mat.dispose(); },
    };
    ribbons.push(r);
    return r;
  }
  // a fork of lightning that flickers between two points for a moment
  const forks = [];
  function fork(a, b, { w = .07, amp = .22, dur = .22, c0 = 0xffffff, c1 = 0xffe36a, n = 9 } = {}) {
    const r = ribbon({ n, w, c0, c1, flat: true });
    forks.push({ r, a: a.clone(), b: b.clone(), amp, t: 0, dur, next: 0 });
  }

  // ---------- the fireball's body (and a hex's, in other colours): a ball of boiling light ----------
  function boil(palette = [0xfff2b0, 0xff6a10, 0x7a0e00], amp = .55) {
    return new THREE.ShaderMaterial({
      uniforms: { uTime: { value: rnd(20) }, uAmp: { value: amp }, uAlpha: { value: 1 }, cA: { value: C(palette[0]) }, cB: { value: C(palette[1]) }, cC: { value: C(palette[2]) } },
      vertexShader: `uniform float uTime, uAmp; varying float vD; varying vec3 vN, vV;
${NOISE3}
void main(){ float d = n3(position * 2.6 + vec3(0., 0., uTime * 3.2)) * .65 + n3(position * 6. - vec3(0., uTime * 2., 0.)) * .35; vD = d;
  vec3 p = position * (1. + (d - .45) * uAmp);
  vec4 mv = modelViewMatrix * vec4(p, 1.); vN = normalize(normalMatrix * normal); vV = normalize(-mv.xyz); gl_Position = projectionMatrix * mv; }`,
      fragmentShader: `uniform vec3 cA, cB, cC; uniform float uAlpha; varying float vD; varying vec3 vN, vV;
void main(){ float f = clamp(dot(normalize(vN), normalize(vV)), 0., 1.);
  float heat = clamp(f * .85 + (vD - .5) * 1.5, 0., 1.);
  vec3 c = mix(cC, cB, smoothstep(.1, .5, heat)); c = mix(c, cA, smoothstep(.62, .98, heat));
  gl_FragColor = vec4(c * 1.2, smoothstep(.02, .3, heat) * smoothstep(0., .4, f) * uAlpha);
  #include <colorspace_fragment>
}`,
      transparent: true, depthWrite: false,
    });
  }
  const shells = [];                                       // fireballs let go: they swell and thin out
  function shell(at, palette, s0, s1, dur) {
    const m = new THREE.Mesh(G.ball, boil(palette, .9)); m.position.copy(at); m.scale.setScalar(s0); m.renderOrder = 2; root.add(m);
    shells.push({ m, t: 0, dur, s0, s1 });
  }
  const glowSprite = (color, size, a = 1, map = T.glow) => { const s = new THREE.Sprite(new THREE.SpriteMaterial({ map, color, transparent: true, opacity: a, blending: THREE.AdditiveBlending, depthWrite: false })); s.scale.setScalar(size); s.renderOrder = 3; return s; };
  const lump = (geo, mat, sx, sy, sz, p) => { const m = new THREE.Mesh(geo, mat); m.scale.set(sx, sy, sz); if (p) m.position.copy(p); return m; };

  // ---------- the thing that flies: one builder for each kind. It points down its own +Z, the way it is going ----------
  // each returns tick(dt, P): P is the projectile (pos, dir, k, emit: how many particles this frame at a rate)
  const HEADS = {
    shard(g, st) {
      const spin = new THREE.Group(); g.add(spin);
      spin.add(lump(G.oct, M.ice, .085, .085, .34));
      for (let i = 0; i < 3; i++) { const a = i * 2.094; spin.add(lump(G.oct, M.ice, .035, .035, .15, V(Math.cos(a) * .15, Math.sin(a) * .15, -.1))); }
      g.add(glowSprite(0x9fd8ff, .95, .8), glowSprite(0xffffff, .3, .9));
      const heart = glowSprite(0xff7a7a, .22, .7); heart.position.z = .05; g.add(heart);
      const c1 = C(0x9fd8ff);
      return (dt, P) => {
        spin.rotation.z += dt * 17;
        for (let i = P.emit(110); i > 0; i--) mote(sparks, P.jit(.07), tmp.copy(P.dir).multiplyScalar(-rnd(.4, 1.6)).add(tmp2.set(rs(.5), rs(.5), rs(.5))), { life: rnd(.4, .9), s0: rnd(.03, .08), s1: 0, c0: WHITE, c1, g: 2.2, drag: 1.5 });
        for (let i = P.emit(14); i > 0; i--) mote(smoke, P.jit(.05), tmp.set(rs(.2), rs(.2), rs(.2)), { life: rnd(.5, .8), s0: .12, s1: .4, c0: SNOW, a: .22, fin: .08, drag: 1 });
      };
    },
    fire(g, st) {
      const s = .19 * (st.size || 1);
      const ball = new THREE.Mesh(G.ball, boil()); ball.scale.set(s, s, s * 1.25); ball.renderOrder = 2; g.add(ball);
      const halo = glowSprite(0xff7a1a, 1.5 * (st.size || 1), .75); g.add(halo, glowSprite(0xffe9a0, .5 * (st.size || 1), .9));
      const c0 = C(0xffe08a), c1 = C(0xff2a00);
      return (dt, P) => {
        ball.material.uniforms.uTime.value += dt; ball.rotation.z += dt * 3;
        halo.material.opacity = .65 + Math.sin(time * 37) * .12;
        for (let i = P.emit(120); i > 0; i--) mote(sparks, P.jit(s * .6), tmp.copy(P.dir).multiplyScalar(-rnd(.5, 2.6)).add(tmp2.set(rs(.8), rs(.8) + .5, rs(.8))), { life: rnd(.35, .8), s0: rnd(.04, .11), s1: 0, c0, c1, g: -1.4, drag: 1.4 });
        for (let i = P.emit(70); i > 0; i--) mote(fire, P.jit(s * .5), tmp.copy(P.dir).multiplyScalar(-rnd(.3, 1.2)).add(tmp2.set(rs(.3), rnd(.2, .7), rs(.3))), { life: rnd(.2, .42), s0: rnd(.3, .5) * (st.size || 1), s1: .05, c0, c1, a: .6, fin: .03 });
        for (let i = P.emit(26); i > 0; i--) mote(smoke, P.jit(s * .5), tmp.copy(P.dir).multiplyScalar(-.6).add(tmp2.set(rs(.25), .45, rs(.25))), { life: rnd(.6, 1.1), s0: .14, s1: .55, c0: SOOT, c1: ASH, a: .4, fin: .1, drag: .8 });
      };
    },
    water(g, st) {
      const blobs = [0, 1, 2, 3].map(i => { const s = .13 - i * .024, m = lump(G.sph, M.water, s, s, s * 1.5, V(0, 0, -i * .16)); g.add(m); return m; });
      g.add(glowSprite(0x4fb0ff, .9, .55));
      const c1 = C(0x3f9cff);
      return (dt, P) => {
        blobs.forEach((m, i) => { const w = 1 + Math.sin(time * 22 + i * 1.7) * .16, s = .13 - i * .024; m.scale.set(s * w, s / w, s * 1.5); m.position.y = Math.sin(time * 18 + i * 1.3) * .03; });
        for (let i = P.emit(130); i > 0; i--) mote(sparks, P.jit(.09), tmp.copy(P.dir).multiplyScalar(-rnd(.2, 1.2)).add(tmp2.set(rs(.7), rs(.7), rs(.7))), { life: rnd(.35, .7), s0: rnd(.03, .07), s1: .01, c0: WHITE, c1, g: 6, drag: .6, a: .9 });
        for (let i = P.emit(10); i > 0; i--) mote(smoke, P.jit(.05), tmp.set(rs(.2), rs(.2), rs(.2)), { life: .5, s0: .1, s1: .3, c0: STEAM, a: .14, fin: .06 });
      };
    },
    wisp(g, st) {
      const fl = glowSprite(0xffffff, .34, .95, T.flake); g.add(fl, glowSprite(0xbfe3ff, .8, .5));
      const c1 = C(0x9fd0ff);
      return (dt, P) => {
        fl.material.rotation += dt * 5;
        for (let i = P.emit(70); i > 0; i--) mote(sparks, P.jit(.16), tmp.set(rs(.3), rnd(.2, .9), rs(.3)), { life: rnd(.5, 1), s0: rnd(.03, .06), s1: 0, c0: WHITE, c1, g: -.6 });
      };
    },
    whip(g, st) {
      const mat = new THREE.MeshBasicMaterial({ color: st.c, transparent: true, opacity: .95, blending: THREE.AdditiveBlending, depthWrite: false });
      const hoop = new THREE.Mesh(G.torus, mat), hoop2 = new THREE.Mesh(G.torus, mat); hoop2.position.z = -.14; g.add(hoop, hoop2);
      g.add(glowSprite(st.c, .7, .7), glowSprite(0xffffff, .22, 1));
      const c1 = C(st.c);
      return (dt, P) => {
        const s = .13 + Math.sin(time * 34) * .035; hoop.scale.setScalar(s); hoop2.scale.setScalar(s * .6);
        for (let i = P.emit(80); i > 0; i--) mote(sparks, P.jit(.1), tmp.set(rs(1.2), rs(1.2), rs(1.2)), { life: rnd(.2, .45), s0: rnd(.03, .06), s1: 0, c0: WHITE, c1 });
      };
    },
    bolt(g, st, P0) {
      const star = glowSprite(0xfff6c0, .9, 1, T.star); g.add(star, glowSprite(0xffe36a, .9, .7), glowSprite(0xffffff, .26, 1));
      const forksR = [ribbon({ n: 13, w: .1, c0: 0xffffff, c1: 0xffe36a, flat: true }), ribbon({ n: 13, w: .05, c0: 0xffffff, c1: 0xfff0a0, flat: true })];
      P0.ribbons.push(...forksR);
      let next = 0; const c1 = C(0xffd23a), back = V();
      return (dt, P) => {
        star.material.rotation += dt * 9; star.scale.setScalar(.8 + Math.random() * .35);
        next -= dt;
        if (next <= 0) {                                   // the lightning jumps to a new path many times a second
          next = .035;
          const far = P.pos.distanceTo(P.from) > 2 ? back.copy(P.pos).addScaledVector(P.dir, -2) : P.from;
          forksR[0].jag(P.pos, far, .16); forksR[1].jag(P.pos, far, .3);
        }
        for (let i = P.emit(120); i > 0; i--) mote(sparks, P.jit(.06), tmp.set(rs(3), rs(3), rs(3)), { life: rnd(.1, .3), s0: rnd(.025, .06), s1: 0, c0: WHITE, c1, drag: 3 });
      };
    },
    frost(g, st) {
      const k = st.size || 1, spin = new THREE.Group(); g.add(spin);
      for (let i = 0; i < 6; i++) { const a = i * Math.PI / 3, m = lump(G.oct, M.rime, .04 * k, .15 * k, .04 * k, V(Math.cos(a) * .15 * k, Math.sin(a) * .15 * k, 0)); m.rotation.z = a - Math.PI / 2; spin.add(m); }
      spin.add(lump(G.oct, M.rime, .07 * k, .07 * k, .2 * k));
      const fl = glowSprite(0xe8fdff, .7 * k, .8, T.flake); g.add(fl, glowSprite(0x7fe0ff, 1.2 * k, .7), glowSprite(0xffffff, .3, .9));
      const c1 = C(0x7fd8f0), mist = C(0xcff4ff);
      return (dt, P) => {
        spin.rotation.z += dt * 6; fl.material.rotation -= dt * 3;
        for (let i = P.emit(90); i > 0; i--) mote(sparks, P.jit(.16 * k), tmp.copy(P.dir).multiplyScalar(-rnd(.3, 1.4)).add(tmp2.set(rs(.5), rs(.5), rs(.5))), { life: rnd(.5, 1.1), s0: rnd(.03, .07), s1: 0, c0: WHITE, c1, g: 1.6, drag: 1.5 });
        for (let i = P.emit(30); i > 0; i--) mote(smoke, P.jit(.1 * k), tmp.set(rs(.25), rs(.2) - .1, rs(.25)), { life: rnd(.6, 1.1), s0: .16 * k, s1: .6 * k, c0: mist, a: .2, fin: .1, drag: 1 });
      };
    },
    hex(g, st) {
      const pal = st.palette || [0xffe0e0, 0xff2038, 0x4a0014];
      const ball = new THREE.Mesh(G.ball, boil(pal, .7)); ball.scale.setScalar(.17); ball.renderOrder = 2; g.add(ball);
      const star = glowSprite(st.c, 1.0, .5, T.star); g.add(star, glowSprite(st.c, 1.3, .7), glowSprite(0xffffff, .2, .8));
      const c1 = C(pal[1]), dark = C(pal[2]);
      return (dt, P) => {
        ball.material.uniforms.uTime.value += dt * 1.4; star.material.rotation += dt * 4; star.scale.setScalar(.9 + Math.sin(time * 30) * .2);
        for (let i = P.emit(100); i > 0; i--) mote(sparks, P.jit(.1), tmp.copy(P.dir).multiplyScalar(-rnd(.3, 2)).add(tmp2.set(rs(.9), rs(.9), rs(.9))), { life: rnd(.25, .6), s0: rnd(.03, .08), s1: 0, c0: WHITE, c1, drag: 1.6 });
        for (let i = P.emit(16); i > 0; i--) mote(smoke, P.jit(.06), tmp.set(rs(.2), rs(.2), rs(.2)), { life: .6, s0: .12, s1: .4, c0: dark, a: .3, fin: .08 });
      };
    },
    spark(g, st) {
      const star = glowSprite(0xfff6c0, .5, 1, T.star); g.add(star, glowSprite(st.c, .5, .7));
      const c1 = C(0xffb020);
      return (dt, P) => {
        star.material.rotation += dt * 14; star.scale.setScalar(.4 + Math.random() * .2);
        for (let i = P.emit(60); i > 0; i--) mote(sparks, P.jit(.03), tmp.set(rs(1.3), rs(1.3), rs(1.3)), { life: rnd(.12, .3), s0: rnd(.02, .045), s1: 0, c0: WHITE, c1, drag: 2 });
      };
    },
    orb(g, st) {
      g.add(glowSprite(st.c, .9, .9), glowSprite(0xffffff, .32, 1));
      const c1 = C(st.c);
      return (dt, P) => { for (let i = P.emit(80); i > 0; i--) mote(sparks, P.jit(.06), tmp.set(rs(.8), rs(.8), rs(.8)), { life: rnd(.25, .6), s0: rnd(.03, .07), s1: 0, c0: WHITE, c1 }); };
    },
  };

  // ---------- spells in flight ----------
  const flying = [];
  const handle = (o = {}) => { let res; const h = { done: new Promise(r => { res = r; }), cancel() {}, seek() {}, aim() {}, rate: 1, ...o }; h.finish = v => { if (res) { res(v); res = null; } }; return h; };
  function cast(id, from, to, dur = .4) {
    const st = styleOf(id);
    if (st.head === 'beam') return beam(from, to, dur);
    if (st.head === 'shield') return guard(dur);
    if (st.head === 'light') return candle(from, to, dur);
    from = (from || anchors.wand()).clone(); to = (to || anchors.chest()).clone();
    const g = new THREE.Group(); g.position.copy(from); root.add(g);
    const L = borrowLight(); L.held = true; L.l.color.set(st.c); L.l.intensity = 9; L.l.position.copy(from);
    const side = V().subVectors(to, from).cross(UP).normalize(); if (!side.lengthSq()) side.set(1, 0, 0);
    const P = {
      id, st, g, L, from, to, k: 0, dur: Math.max(.05, dur), ext: false, pos: from.clone(), dir: V().subVectors(to, from).normalize(), dt: 0, ribbons: [], trails: [], dead: false,
      emit(rate) { const x = rate * P.dt + Math.random(); return x | 0; },
      jit(r) { return tmp2.set(P.pos.x + rs(r), P.pos.y + rs(r), P.pos.z + rs(r)).clone(); },
    };
    P.at = k => {
      const p = V().lerpVectors(from, to, k);
      p.y += Math.sin(k * Math.PI) * (st.arc || 0) * Math.min(1, from.distanceTo(to) / 4);
      if (st.wave) p.addScaledVector(side, Math.sin(k * Math.PI * 3) * st.wave * (1 - k));
      return p;
    };
    P.tick = HEADS[st.head](g, st, P);
    for (const t of st.trails || []) { const r = ribbon(t); r.reset(from); r.helix = t.helix || null; P.ribbons.push(r); P.trails.push(r); }
    const h = handle({
      spell: id, position: P.pos,
      cancel() { if (!P.dead) end(P, P.ext && P.k >= 1); },      // one its caller has already brought home has arrived, not fizzled
      seek(k) { P.ext = true; P.k = clamp(k, 0, 1); },
    });
    P.h = h;
    flying.push(P);
    return h;
  }
  function end(P, arrived) {
    if (P.dead) return;
    P.dead = true; root.remove(P.g); P.L.held = false; P.L.i = P.L.l.intensity; P.L.t = 0; P.L.dur = .12;
    P.g.traverse(o => { if (o.material && !Object.values(M).includes(o.material)) o.material.dispose(); });
    for (const r of P.ribbons) r.release(r.flat ? .08 : .28);
    if (!arrived) {                                        // snuffed out in the air: a puff, and it is gone
      burst(sparks, P.pos, 26, { speed: [.5, 2.2], life: [.25, .55], size: [.03, .08], c0: WHITE, c1: C(P.st.c) });
      burst(smoke, P.pos, 6, { speed: [.1, .5], life: [.5, .9], size: [.15, .25], end: 2.4, c0: P.st.fam === 'fire' ? STEAM : ASH, a: .3, fin: .08 });
      flash(P.pos, P.st.c, .7, .2);
    }
    P.h.finish(arrived);
  }
  const hx = V(), hy = V();
  function flyTick(P, dt) {
    if (!P.ext) P.k += dt * P.h.rate / P.dur;
    const k = clamp(P.k, 0, 1), p = P.at(k), ahead = P.at(Math.min(1, k + .02));
    if (k < .98) P.dir.subVectors(ahead, p).normalize();
    P.pos.copy(p); P.g.position.copy(p); P.g.lookAt(tmp.copy(p).add(P.dir));
    P.g.scale.setScalar(Math.min(1, .2 + k * 5) * clamp(p.distanceTo(camera.getWorldPosition(eyeP)) / 2.4, .28, 1));
    P.L.l.position.copy(p); P.L.l.intensity = 8 + Math.sin(time * 40) * 2;
    P.dt = dt;
    P.tick(dt, P);
    // the trails: straight behind it, or wound round its path
    hx.crossVectors(P.dir, UP).normalize(); hy.crossVectors(hx, P.dir);
    for (const r of P.trails) {
      if (r.helix) { const [rad, w, ph] = r.helix, a = time * w + ph; r.follow(tmp.copy(p).addScaledVector(hx, Math.cos(a) * rad).addScaledVector(hy, Math.sin(a) * rad), dt); }
      else r.follow(p, dt);
    }
    if (P.k >= 1) end(P, true);
  }

  // ---------- Wrackthorn: a beam of thorns, held on them until it is let go ----------
  function beam(from, to, dur = 99) {
    const a = (from || anchors.wand()).clone(), b = (to || anchors.chest()).clone(), cur = a.clone();
    const core = ribbon({ n: 22, w: .14, c0: 0xffe0ee, c1: 0xd0306a, noise: .5, flat: true, nose: true }), dark = ribbon({ n: 22, w: .32, c0: 0xc01a5a, c1: 0x4a0420, noise: .9, flat: true, alpha: .6, nose: true });
    const vine = [ribbon({ n: 30, w: .05, c0: 0xff9ac0, c1: 0xff3a7a, flat: true }), ribbon({ n: 30, w: .05, c0: 0xff9ac0, c1: 0xff3a7a, flat: true })];
    const N = 22, thorns = new THREE.InstancedMesh(G.cone, M.thorn, N); thorns.frustumCulled = false; root.add(thorns);
    const eye = glowSprite(0xff3a7a, .8, .8, T.star); root.add(eye);
    const L = borrowLight(); L.held = true; L.l.color.set(0xff2a6a);
    const dummy = new THREE.Object3D(), ax = V(), u = V(), w = V(), q = V(), c1 = C(0xff2a6a);
    let grow = 0, t = 0, alive = true, fadeT = -1;
    const B = {
      tick(dt) {
        t += dt;
        if (fadeT >= 0) { fadeT += dt; if (fadeT > .25) { B.dead = true; root.remove(thorns, eye); thorns.dispose(); eye.material.dispose(); for (const r of [core, dark, ...vine]) r.kill(); L.held = false; L.l.intensity = 0; return; } }
        else grow = Math.min(1, grow + dt * 7);
        const reach = fadeT >= 0 ? 1 - fadeT / .25 : 1;
        cur.lerpVectors(a, b, ease(grow));
        ax.subVectors(cur, a); const len = ax.length(); ax.normalize();
        u.crossVectors(ax, UP).normalize(); w.crossVectors(u, ax);
        const at = (k, wob) => q.lerpVectors(a, cur, k).addScaledVector(u, Math.sin(k * 9 - t * 7) * wob * Math.sin(k * Math.PI)).addScaledVector(w, Math.cos(k * 7 + t * 5) * wob * Math.sin(k * Math.PI) - Math.sin(k * Math.PI) * .08);
        for (let i = 0; i < 22; i++) { core.pts[i].copy(at(i / 21, .035)).add(tmp.set(rs(.012), rs(.012), rs(.012))); dark.pts[i].copy(core.pts[i]); }
        for (let v = 0; v < 2; v++) for (let i = 0; i < 30; i++) { const k = i / 29, ang = k * len * 5 - t * 6 + v * Math.PI; vine[v].pts[i].copy(at(k, .035)).addScaledVector(u, Math.cos(ang) * .06).addScaledVector(w, Math.sin(ang) * .06); }
        for (const r of [core, dark, ...vine]) r.mat.uniforms.uAlpha.value = r.alpha * reach;
        // the thorns ride the beam toward them, each sticking out a different way
        for (let i = 0; i < N; i++) {
          const k = ((i / N + t * .55) % 1), ang = i * 2.4 + t * 1.5, s = Math.sin(k * Math.PI) * reach * (grow >= 1 ? 1 : .3);
          dummy.position.copy(at(k, .035)); tmp.copy(u).multiplyScalar(Math.cos(ang)).addScaledVector(w, Math.sin(ang)).addScaledVector(ax, .55).normalize();
          dummy.position.addScaledVector(tmp, .05 * s); dummy.quaternion.setFromUnitVectors(UP, tmp); dummy.scale.set(.02 * s, .13 * s, .02 * s); dummy.updateMatrix();
          thorns.setMatrixAt(i, dummy.matrix);
        }
        thorns.instanceMatrix.needsUpdate = true;
        eye.position.copy(cur); eye.material.rotation += dt * 6; eye.scale.setScalar((.55 + Math.random() * .3) * reach); eye.material.opacity = .8 * reach;
        L.l.position.copy(cur); L.l.intensity = (6 + Math.random() * 3) * reach;
        if (fadeT < 0 && grow >= 1) for (let i = (70 * dt + Math.random()) | 0; i > 0; i--) mote(sparks, cur, tmp.set(rs(1.6), rs(1.6), rs(1.6)), { life: rnd(.2, .5), s0: rnd(.03, .07), s1: 0, c0: WHITE, c1, g: 1 });
        dur -= dt; if (dur <= 0 && alive) h.cancel();
      },
    };
    const h = handle({
      spell: 'wrackthorn', position: cur,
      aim(p, f) { b.copy(p); if (f) a.copy(f); },
      cancel() { if (alive) { alive = false; fadeT = 0; h.finish(false); } },
    });
    B.h = h; beams.push(B);
    return h;
  }
  const beams = [];

  // ---------- Frostguard: your own shield, a wall of six-sided panes of ice between you and them ----------
  const guardMat = new THREE.ShaderMaterial({
    uniforms: { uColor: { value: C(0x8fd0ff) }, uA: { value: 0 }, uTime: { value: 0 }, uForm: { value: 0 }, uHitT: { value: 1 }, uAspect: { value: 1.6 } },
    vertexShader: 'varying vec2 vUv; void main(){ vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.); }',
    fragmentShader: `uniform vec3 uColor; uniform float uA, uTime, uForm, uHitT, uAspect; varying vec2 vUv;
${HEX}
void main(){
  vec2 p = (vUv - .5) * 2.; p.x *= uAspect;
  float r = length(p) / (.94 * mix(.25, 1., uForm));
  if (r > 1.1) discard;
  vec2 q = p * (1. + .5 * r * r) * 4.2;
  float line = smoothstep(.06, 0., hexEdge(q));
  float inside = smoothstep(1.03, .99, r), band = smoothstep(.35, 1., r);
  float rim = smoothstep(.04, 0., abs(r - 1.));
  float sweep = .6 + .4 * sin(uTime * 3. + q.y * .9 - q.x * .4);
  float rip = smoothstep(.16, 0., abs(r - uHitT * 1.5)) * (1. - uHitT);
  float a = (line * (.1 + .55 * band * band) * sweep + band * band * band * .2) * inside + rim * .95 + rip * (.5 + line) + (1. - uHitT) * (1. - r) * .25 * inside;
  gl_FragColor = vec4(uColor + vec3(.55) * (rim + rip), a * uA);
  #include <colorspace_fragment>
}`,
    transparent: true, depthWrite: false, depthTest: false, blending: THREE.AdditiveBlending,
  });
  const guardMesh = new THREE.Mesh(new THREE.PlaneGeometry(1, 1), guardMat); guardMesh.position.z = -.9; guardMesh.renderOrder = 6; guardMesh.visible = false; hud.add(guardMesh);
  const GU = { left: 0, a: 0, form: 0, h: null };
  function guard(dur = 2) {
    if (GU.h) GU.h.finish(false);
    if (GU.left <= 0) GU.form = 0;
    GU.left = dur;
    const h = handle({ spell: 'frostguard', cancel() { if (GU.h === h) { GU.left = 0; GU.h = null; } h.finish(false); } });
    GU.h = h;
    const at = hudPoint(0, 0, -1.2);
    burst(sparks, at, 30, { speed: [.6, 2], life: [.3, .7], size: [.02, .05], c0: WHITE, c1: C(0x8fd0ff), spread: .4 });
    return h;
  }
  const hudPoint = (x, y, z) => camera.localToWorld(V(x, y, z));

  // ---------- Candelume: a light that rises from your wand and opens ----------
  const candles = [];
  function candle(from, to, dur = .5) {
    from = (from || anchors.wand()).clone(); to = to ? to.clone() : from.clone().add(camera.getWorldDirection(V()).multiplyScalar(1.4)).add(V(0, .55, 0));
    const g = new THREE.Group(); g.position.copy(from); root.add(g);
    const core = glowSprite(0xfff6d0, .3, 1), halo = glowSprite(0xffd98a, 1.1, .7), rays = glowSprite(0xfff1b8, .6, .9, T.star); g.add(halo, rays, core);
    const r = ribbon({ w: .14, c0: 0xffffff, c1: 0xffd98a, n: 16 }); r.reset(from);
    const o = { g, r, t: 0, dur: Math.max(.1, dur), from, to, core, halo, rays, h: handle({ spell: 'candelume', cancel() { o.t = Math.max(o.t, o.dur + 1.1); } }) };
    candles.push(o);
    return o.h;
  }

  // ---------- what the dummy does about it. The stage reads R every frame and moves the dummy by it ----------
  const R = {
    lean: 0, leanV: 0, back: 0, backV: 0, push: 0, pushV: 0, squash: 0, squashV: 0,     // springs: struck, it rocks on its post
    flinch: 0, flash: new THREE.Vector4(1, 1, 1, 0), light: C(0x000000), glow: C(0xcfc0ff), glowK: 0,
    burn: 0, ice: 0, shock: 0, wrack: 0, lift: 0, roll: 0, liftGlow: 0, shieldHit: V(0, 0, 1), shieldT: 1, me: { lift: 0, sway: 0 },
  };
  const S = { ice: false, iceHold: 0, shockHold: 0, stun: false, wrack: false, burnT: 0, arcT: 0, smokeT: 0, shardsUp: [] };
  const LV = { on: false, mode: 'rest', h: 0, v: 0, t: 0, me: false, meH: 0 };
  function kick(power = 1, sideways = rs()) {
    R.leanV += (sideways >= 0 ? 1 : -1) * rnd(1.4, 2.6) * power; R.backV += 5.2 * power; R.pushV += 2.4 * power; R.squashV += 1.2 * power;
  }
  function struck(color, a = 1) { const c = C(color); R.flash.set(c.r, c.g, c.b, Math.max(R.flash.w, a)); }
  function lightUp(color, k) { if (k >= R.glowK) { R.glow.set(color); R.glowK = k; } }
  const hitstop = s => { stop = Math.max(stop, s); };

  // ---------- what a spell leaves when it lands: one burst for each family ----------
  const toCam = at => tmp.subVectors(camera.getWorldPosition(V()), at).normalize().clone();
  const BURST = {
    ice(p, k) {
      const back = toCam(p);
      flash(p, 0xdff2ff, 2.2 * k, .22); flash(p, 0xffffff, 1.2 * k, .3, { map: T.star, spin: 2 }); ring(p, 0xbfe6ff, .4, 2.8 * k, .35);
      debris('shard', p, Math.round(12 * k), { speed: [1.5, 4.5], dir: back, cone: 1.6, up: 1.6, spread: .15 });
      burst(sparks, p, 60, { speed: [.8, 4], life: [.4, 1], size: [.03, .09], c0: WHITE, c1: C(0x8fd0ff), g: 2.5, drag: 1.4 });
      burst(smoke, p, 14, { speed: [.3, 1.4], life: [.6, 1.2], size: [.2, .34], end: 2.6, c0: SNOW, a: .4, fin: .06, drag: 1.6, up: .3 });
    },
    fire(p, k) {
      flash(p, 0xff8a2a, 3 * k, .3); flash(p, 0xfff0c0, 1.3 * k, .16); ring(p, 0xffa04a, .4, 3 * k, .4);
      shell(p, [0xfff2b0, 0xff6a10, 0x7a0e00], .2, .85 * k, .38);
      burst(sparks, p, 90, { speed: [1, 5.5], life: [.5, 1.3], size: [.035, .1], c0: C(0xffe08a), c1: C(0xff2a00), g: 3.4, drag: 1.1, up: 1.2, floor: floorY + .02 });
      burst(fire, p, 26, { speed: [.4, 1.6], life: [.3, .6], size: [.4, .7], end: .3, c0: C(0xffb040), c1: C(0xff3a00), a: .7, g: -1.5, spread: .25 });
      burst(smoke, p, 16, { speed: [.2, .9], life: [.9, 1.8], size: [.22, .36], end: 3, c0: SOOT, c1: ASH, a: .5, fin: .12, g: -1.1, drag: .9, spread: .2 });
    },
    water(p, k) {
      const back = toCam(p);
      flash(p, 0x9fd8ff, 1.8 * k, .22); ring(p, 0xbfe6ff, .3, 2.4 * k, .4);
      debris('blob', p, Math.round(12 * k), { speed: [1.5, 4], dir: back, cone: 1.8, up: 2, life: [.7, 1.1] });
      burst(sparks, p, 90, { speed: [1, 4.5], life: [.5, 1], size: [.03, .075], end: .3, c0: WHITE, c1: C(0x3f9cff), g: 8, drag: .5, up: 1.6, floor: floorY + .02 });
      burst(smoke, p, 10, { speed: [.3, 1], life: [.6, 1.1], size: [.2, .3], end: 2.6, c0: STEAM, a: .25, fin: .08 });
      const f = anchors.foot(); floorRing(f, 0xbfe6ff, .3, 2.2, .7, { a: .5 });
    },
    lift(p, k) {
      ring(p, 0xbfe3ff, .5, 2.4 * k, .5, .7); flash(p, 0xbfe3ff, 1.6 * k, .35);
      burst(sparks, p, 50, { speed: [.3, 1.4], life: [.6, 1.4], size: [.03, .07], c0: WHITE, c1: C(0x9fd0ff), g: -1.6, drag: 1, spread: .5 });
    },
    pink(p, k) {
      flash(p, 0xffb0e4, 1.4 * k, .2, { map: T.star, spin: 6 }); ring(p, 0xff8ad6, .2, 2.2 * k, .28); ring(p, 0xffffff, .1, 1.2 * k, .2, .7);
      burst(sparks, p, 44, { speed: [1.5, 5], life: [.2, .55], size: [.03, .07], c0: WHITE, c1: C(0xff5ac0), drag: 2.4 });
    },
    shock(p, k) {
      flash(p, 0xfff0a0, 2.6 * k, .16); flash(p, 0xffffff, 1.5 * k, .26, { map: T.star, spin: 8 }); ring(p, 0xffe36a, .3, 2.6 * k, .3);
      for (let i = 0; i < 6; i++) fork(p, V(p.x + rs(1.1), p.y + rs(1.1), p.z + rs(.4)), { amp: .25, dur: rnd(.18, .34) });
      burst(sparks, p, 70, { speed: [2, 7], life: [.15, .45], size: [.025, .06], c0: WHITE, c1: C(0xffd23a), drag: 3 });
    },
    frost(p, k) {
      flash(p, 0xa8f0ff, 2.6 * k, .3); flash(p, 0xffffff, 1.2 * k, .4, { map: T.flake, spin: 1.5 }); ring(p, 0xa8f0ff, .4, 3 * k, .45);
      debris('rime', p, Math.round(8 * k), { speed: [1, 3], up: 1.2, spread: .2 });
      burst(sparks, p, 70, { speed: [.5, 3], life: [.6, 1.4], size: [.03, .08], c0: WHITE, c1: C(0x7fd8f0), g: 1.8, drag: 1.5, spread: .3 });
      burst(smoke, p, 20, { speed: [.3, 1.6], life: [.8, 1.6], size: [.25, .4], end: 2.6, c0: C(0xcff4ff), a: .3, fin: .1, drag: 1.4, spread: .3 });
      floorRing(anchors.foot(), 0xa8f0ff, .4, 3.2, .9, { a: .55 });
    },
    thorn(p, k) {
      flash(p, 0xff3a7a, .9 * k, .16);
      burst(sparks, p, 12, { speed: [1, 3], life: [.2, .45], size: [.03, .06], c0: WHITE, c1: C(0xff2a6a), spread: .25 });
      debris('thorn', p, 2, { speed: [1, 2.5], up: 1, spread: .25, life: [.5, .8] });
    },
    spark(p, k) {
      flash(p, 0xfff0b0, .9 * k, .14, { map: T.star, spin: 9 }); ring(p, 0xffe08a, .15, 1.1 * k, .2, .7);
      burst(sparks, p, 16, { speed: [1.5, 4], life: [.12, .3], size: [.025, .05], c0: WHITE, c1: C(0xffb020), drag: 3 });
    },
    heavy(p, k) {
      flash(p, 0xfff0d8, 2.2 * k, .16); ring(p, 0xffe6c0, .4, 3.2 * k, .35);
      burst(smoke, p, 14, { speed: [.5, 2.2], life: [.7, 1.4], size: [.22, .36], end: 2.6, c0: DUST, a: .45, fin: .06, drag: 1.6 });
      burst(sparks, p, 30, { speed: [1.5, 5], life: [.2, .5], size: [.03, .06], c0: WHITE, c1: C(0xffc070), drag: 2.5 });
    },
    arcane(p, k, col = 0xcfc0ff) {
      flash(p, col, 2 * k, .22); ring(p, col, .3, 2.4 * k, .32);
      burst(sparks, p, 44, { speed: [1, 4.5], life: [.25, .7], size: [.03, .08], c0: WHITE, c1: C(col), drag: 1.8 });
    },
  };
  BURST.hex = (p, k) => BURST.arcane(p, k, 0xff4a5a); BURST.dark = (p, k) => BURST.arcane(p, k, 0x8a6aff); BURST.light = (p, k) => BURST.arcane(p, k, 0xfff1b8);
  // how hard each family knocks the dummy
  const WEIGHT = { ice: 1.25, fire: 1, water: .8, lift: .3, pink: .7, shock: .9, frost: .5, thorn: .25, spark: .4, heavy: 1.9, arcane: 1, hex: 1, dark: 1, light: .3 };

  function impact(id, result = 'hit', at) {
    const sid = String(id || '');
    if (sid.startsWith('rival:')) return hitMe(sid, result);
    const st = styleOf(sid), fam = st.fam, col = FAM[fam] || st.c;
    const p = at ? at.clone() : anchors.chest();
    if (result === 'shielded') {                           // it breaks on their shield: the dome rings, the spell scatters
      const c = anchors.shield(), n = toCam(c);
      const hit = c.clone().addScaledVector(n, 1.1);
      R.shieldHit.copy(n).add(V(rs(.3), rs(.3), 0)).normalize(); R.shieldT = 0;
      flash(hit, 0xbfe0ff, 1.6, .2); ring(hit, 0xffffff, .3, 2.4, .3);
      burst(sparks, hit, 50, { speed: [1.5, 5], dir: n, cone: 1.4, life: [.25, .6], size: [.03, .07], c0: WHITE, c1: C(col), drag: 2 });
      burst(sparks, hit, 24, { speed: [.5, 2], life: [.3, .7], size: [.03, .06], c0: WHITE, c1: C(0x8fd0ff) });
      lightFlash(hit, 0x9fd0ff, 10, .25); lightUp(0x9fd0ff, .6);
      return;
    }
    if (result === 'levitated') { levitate(true); BURST.lift(p, 1); lightUp(0xbfe3ff, .5); return; }
    if (result === 'slammed') { slam(); if (fam !== 'lift') (BURST[fam] || BURST.arcane)(p, .7, st.c); return; }
    (BURST[fam] || BURST.arcane)(p, result === 'knocked' ? 1.25 : 1, st.c);
    lightFlash(p, col, 16, .35); lightUp(col, 1);
    const w = WEIGHT[fam] || 1;
    switch (result) {
      case 'stagger':
        kick(1.7); R.flinch = .5; struck(0xfff6d8, 1); hitstop(.08); shake(.15);
        flash(anchors.head(), 0xfff0a0, 1.6, .4, { map: T.star, spin: 5 }); ring(p, 0xffe9a0, .4, 3.4, .4);
        break;
      case 'frozen': kick(.45 * w + .2); struck(0xdffaff, .9); S.iceHold = Math.max(S.iceHold, 1.6); hitstop(.05); break;
      case 'stunned': kick(.9); struck(0xfff6c0, 1); S.shockHold = Math.max(S.shockHold, 1.4); R.flinch = .3; hitstop(.07); shake(.12); break;
      case 'disarmed': {
        const hnd = anchors.hand();
        kick(.9); struck(col, .8); R.flinch = .5; hitstop(.06);
        flash(hnd, 0xffffff, 1.4, .25, { map: T.star, spin: 7 }); ring(hnd, col, .2, 2.2, .3);
        burst(sparks, hnd, 40, { speed: [1.5, 4.5], life: [.3, .7], size: [.03, .07], c0: WHITE, c1: C(col), up: 1.5, drag: 1.6 });
        wandTrail = 1.5;
        break;
      }
      case 'knocked':
        kick(2.5); R.pushV += 5; R.flinch = .7; struck(col, 1); hitstop(.09); shake(.3);
        dust(anchors.foot(), 1);
        break;
      case 'burning': case 'hit': default:
        kick(w); R.flinch = Math.max(R.flinch, .22 + w * .1); struck(col, .95); hitstop(.03 + w * .025); shake(.06 + w * .07);
    }
    if (fam === 'fire' && result !== 'frozen') { S.burnT = Math.max(S.burnT, 4); if (S.ice || S.iceHold > 0) thaw(); }
    if (result === 'burning') S.burnT = Math.max(S.burnT, 4);
    if (fam === 'water' && S.burnT > 0) quench();
  }
  function dust(f, k = 1) {
    floorRing(f, 0xb0a08a, .5, 3.6 * k, .6, { a: .5, map: T.ring, blending: THREE.NormalBlending });
    for (let i = 0; i < 22 * k; i++) { const a = rnd(6.283), s = rnd(1.2, 3.4) * k; mote(smoke, V(f.x + Math.cos(a) * .25, floorY + .08, f.z + Math.sin(a) * .2), V(Math.cos(a) * s, rnd(.2, .9), Math.sin(a) * s * .6), { life: rnd(.7, 1.4), s0: rnd(.2, .34), s1: rnd(.6, 1), c0: DUST, a: .42, fin: .05, drag: 2.4 }); }
    debris('chip', V(f.x, floorY + .1, f.z), Math.round(9 * k), { speed: [1, 3.2], up: 2.4, spread: .25 });
  }
  function quench() {
    const p = anchors.chest(); S.burnT = 0;
    burst(smoke, p, 18, { speed: [.2, .8], life: [1, 2], size: [.22, .36], end: 3, c0: STEAM, a: .4, fin: .12, g: -1.2, drag: .8, spread: .3 });
  }

  // ---------- Rimebind's ice: crystals that grow up round the dummy, and burst when it thaws ----------
  function freeze() {
    const f = anchors.foot(), c = anchors.chest();
    for (let i = 0; i < 15; i++) {
      const x = lerp(-.62, .62, i / 14) + rs(.03), edge = Math.abs(x) / .62, tall = lerp(.3, 1.25, edge * edge) * rnd(.8, 1.2) * (i % 4 === 1 ? 1.3 : 1);
      const m = lump(G.cone, M.spike, rnd(.07, .12), tall, rnd(.07, .12), V(f.x + x, floorY, f.z + .12 + (1 - edge) * .2 + rs(.05)));
      m.rotation.set(rs(.12), rnd(6), -x * .45 + rs(.1)); m.userData = { tall, s: m.scale.clone(), d: (1 - edge) * .25 + rnd(.1), k: 0 }; m.scale.setScalar(.001);
      root.add(m); S.shardsUp.push(m);
    }
    lightUp(0xa8f0ff, .9); lightFlash(c, 0xa8f0ff, 12, .5);
  }
  function thaw() {
    S.iceHold = 0;
    if (!S.shardsUp.length) return;
    const c = anchors.chest(), back = toCam(c);
    for (const m of S.shardsUp) { root.remove(m); debris('rime', V(m.position.x, m.position.y + m.userData.tall * .5, m.position.z), 2, { speed: [1.5, 4], dir: back, cone: 2, up: 1.5, spread: .15, scale: 1.3 }); }
    S.shardsUp.length = 0;
    flash(c, 0xdffaff, 2, .2); ring(c, 0xa8f0ff, .4, 3, .35);
    burst(sparks, c, 70, { speed: [1, 4.5], life: [.4, 1], size: [.03, .08], c0: WHITE, c1: C(0x7fd8f0), g: 3, drag: 1.2, spread: .3 });
    burst(smoke, c, 10, { speed: [.3, 1.2], life: [.6, 1.2], size: [.22, .34], end: 2.4, c0: C(0xcff4ff), a: .3, fin: .08, spread: .3 });
    kick(.6);
  }

  // ---------- held in the air ----------
  const ringGlow = new THREE.Mesh(flatGeo, new THREE.MeshBasicMaterial({ map: T.ring, color: 0xbfe3ff, transparent: true, opacity: 0, blending: THREE.AdditiveBlending, depthWrite: false })); ringGlow.renderOrder = 1; root.add(ringGlow);
  const shadow = new THREE.Mesh(flatGeo, new THREE.MeshBasicMaterial({ map: T.glow, color: 0x000000, transparent: true, opacity: 0, depthWrite: false })); shadow.renderOrder = 0; root.add(shadow);
  function levitate(on = true, who) {
    if (who === 'me') { LV.me = !!on; return; }
    if (on) {
      if (LV.mode !== 'up') { LV.mode = 'up'; LV.t = 0; LV.v = 0; }
    } else if (LV.mode === 'up' || LV.mode === 'rise') { LV.mode = 'drop'; LV.v = 0; }
    LV.on = !!on;
  }
  // brought down hard: it drops like a stone, and the floor answers
  function slam() {
    if (LV.h > .08) { LV.mode = 'slam'; LV.v = -3; LV.on = false; }
    else landed(true);
  }
  function landed(hard) {
    LV.mode = 'rest'; LV.h = 0; LV.v = 0;
    const f = anchors.foot();
    if (hard) {
      dust(f, 1.25); R.squashV += 9; kick(1.6); R.flinch = .6; struck(0xfff0d8, .7); shake(.75); hitstop(.09);
      flash(V(f.x, floorY + .2, f.z), 0xffe6c0, 2.4, .2); lightUp(0xffe6c0, .7);
    } else { dust(f, .45); R.squashV += 3.5; kick(.5); shake(.12); }
  }

  // ---------- things from the hall, lifted and thrown ----------
  const KINDS = ['crate', 'bauble', 'bench'];
  const BUILD = {
    crate() {
      const g = new THREE.Group(), s = .46;
      g.add(lump(G.box, M.wood, s, s, s));
      for (const [x, y] of [[-1, -1], [1, -1], [-1, 1], [1, 1]]) {      // the frame round its edges
        g.add(lump(G.box, M.woodDark, .05, .05, s + .03, V(x * s / 2, y * s / 2, 0)), lump(G.box, M.woodDark, .05, s + .03, .05, V(x * s / 2, 0, y * s / 2)), lump(G.box, M.woodDark, s + .03, .05, .05, V(0, x * s / 2, y * s / 2)));
      }
      g.add(lump(G.sph, M.snow, s * .52, .07, s * .5, V(0, s / 2 + .02, 0)), lump(G.sph, M.snow, .14, .07, .12, V(.08, s / 2 + .06, -.05)));
      return g;
    },
    bauble() {
      const g = new THREE.Group(), r = .3;
      g.add(lump(G.sph, M.glass, r, r, r), lump(G.torus, M.gold, r * 1.005, r * 1.005, .25), lump(new THREE.CylinderGeometry(1, 1, 1, 12), M.gold, .075, .09, .075, V(0, r + .03, 0)));
      const band = lump(G.torus, M.gold, r * 1.005, r * 1.005, .25); band.rotation.x = Math.PI / 2; g.add(band);
      const loop = lump(G.torus, M.gold, .04, .04, .04, V(0, r + .1, 0)); g.add(loop);
      g.add(lump(new THREE.SphereGeometry(1, 16, 8, 0, 6.283, 0, 1.0), M.snow, r * 1.04, r * 1.05, r * 1.04));
      return g;
    },
    bench() {
      const g = new THREE.Group();
      g.add(lump(G.box, M.wood, 1.05, .06, .28, V(0, .2, 0)), lump(G.box, M.woodDark, .92, .05, .05, V(0, -.02, 0)), lump(G.box, M.snow, .7, .03, .2, V(.05, .245, 0)));
      for (const x of [-.44, .44]) for (const z of [-.1, .1]) g.add(lump(G.box, M.woodDark, .06, .42, .06, V(x, -.02, z)));
      return g;
    },
  };
  const PR = { cur: null, n: 0, flying: [], lastKind: 'crate' };
  function prop(opts = {}) {
    if (PR.cur) return PR.cur.h;
    const rival = opts.from === 'rival', kind = opts.kind || KINDS[PR.n % KINDS.length], side = opts.side || (PR.n % 2 ? -1 : 1); PR.n++;
    const g = BUILD[kind](); root.add(g);
    const floor = rival ? V(side * 1.55, floorY + .28, -4.2) : V(side * 1.15, floorY + .2, -1.5), hold = rival ? V(side * 1.35, 1.95, -4.3) : V(side * 1.05, 1.28, -2.3);
    g.position.copy(floor); g.rotation.set(0, rnd(6), 0);
    const aura = glowSprite(0xbfe3ff, 1.5, 0); root.add(aura);
    const PL = borrowLight(); PL.held = true; PL.l.color.set(0xcfe6ff); PL.l.intensity = 0;
    const o = { g, kind, rival, floor, hold, aura, PL, t: 0, mode: 'rise', pos: g.position, r: null, h: null, spin: V(rs(1), rs(1.4), rs(1)) };
    o.h = handle({ kind, object: g, position: g.position, cancel() { if (PR.cur === o) PR.cur = null; drop(o); } });
    o.h.lifted = new Promise(r => { o.lifted = r; });
    PR.cur = o;
    ring(floor, 0xbfe3ff, .3, 1.8, .45, .7); lightFlash(hold, 0xbfe3ff, 8, .5);
    if (rival) floorRing(floor, 0xbfe3ff, .3, 2, .5, { a: .6 });
    return o.h;
  }
  function drop(o) { o.PL.held = false; o.PL.l.intensity = 0; root.remove(o.g, o.aura); o.aura.material.dispose(); if (o.r) o.r.release(.2); o.dead = true; o.h.finish(false); }
  function hurl(to, dur = .6, opts = {}) {
    to = (to || anchors.chest()).clone();
    const atMe = to.distanceTo(camera.getWorldPosition(V())) < 2.2;
    if (!PR.cur) { prop({ ...opts, from: opts.from || (atMe ? 'rival' : 'me') }); PR.cur.t = .36; PR.cur.g.position.copy(PR.cur.hold); PR.cur.mode = 'hold'; }
    const o = PR.cur; PR.cur = null;
    o.mode = 'fly'; o.t = 0; o.dur = Math.max(.1, dur); o.from = o.g.position.clone(); o.to = to; o.atMe = atMe; o.lifted();
    o.mid = V().lerpVectors(o.from, to, .5); o.mid.y = Math.max(o.from.y, to.y) + .5 + o.from.distanceTo(to) * .09;
    o.r = ribbon({ w: atMe ? .2 : .5, c0: 0xffffff, c1: 0x7fb8ff, noise: .4, n: 18, alpha: atMe ? .35 : .7 }); o.r.reset(o.from);     // seen end-on, a wide trail is only a white blot
    o.spin.set(rs(4) + 7, rs(5), rs(4));
    PR.flying.push(o); PR.lastKind = o.kind;
    flash(o.from, 0xbfe3ff, 1.6, .2); ring(o.from, 0xffffff, .3, 2, .25, .6);
    const h = o.h; h.cancel = () => { if (!o.dead) { PR.flying.splice(PR.flying.indexOf(o), 1); drop(o); } };
    return h;
  }
  // it arrives, and breaks into what it was made of
  function smash(o) {
    const p = o.g.position.clone(), back = o.atMe ? V(rs(.4), .3, -1).normalize() : toCam(p);
    o.PL.held = false; o.PL.i = 14; o.PL.t = 0; o.PL.dur = .3; root.remove(o.g, o.aura); o.aura.material.dispose(); o.r.release(.25); o.dead = true;
    const wood = o.kind !== 'bauble';
    debris(wood ? 'plank' : 'glass', p, wood ? 14 : 18, { speed: [1.5, 5], dir: back, cone: 2, up: 2, spread: .2, life: [1, 1.7] });
    debris('chip', p, 4, { speed: [1, 3], up: 1.5, spread: .2 });
    burst(smoke, p, 14, { speed: [.4, 2], life: [.6, 1.3], size: [.22, .36], end: 2.6, c0: SNOW, a: .5, fin: .05, drag: 1.8, spread: .2 });
    burst(sparks, p, 40, { speed: [1, 4.5], life: [.3, .8], size: [.03, .07], c0: WHITE, c1: wood ? C(0xffc070) : C(0xff5a5a), g: 4, drag: 1.2, floor: floorY + .02 });
    flash(p, wood ? 0xffe6c0 : 0xffb0b0, o.atMe ? 3 : 2, .16);
    if (o.atMe) { shake(.6); hitstop(.06); }
    o.h.finish(true);
  }

  // ---------- a rival's spell landing on you ----------
  let screenFlash = null, flames = 0, wandTrail = 0, wandRibbon = null;
  function hitMe(sid, result) {
    const st = styleOf(sid), col = FAM[st.fam] || st.c, at = hudPoint(0, -.08, -1.1), out = camera.getWorldDirection(V());
    if (result === 'shielded') {                           // it breaks on your shield
      guardMat.uniforms.uHitT.value = 0; if (GU.left < .25) { GU.left = .25; }
      burst(sparks, at, 60, { speed: [1.5, 5], dir: out, cone: 3, life: [.25, .6], size: [.02, .05], c0: WHITE, c1: C(col), drag: 2 });
      flash(V(0, 0, -1), 0x9fd0ff, 1.6, .22, { parent: hud, a: .5 });
      shake(.12);
      return;
    }
    if (result === 'levitated') { levitate(true, 'me'); return; }
    if (result === 'slammed') { LV.me = false; LV.meH = Math.min(LV.meH, .05); shake(.8); dust(V(camera.position.x, floorY, camera.position.z - 1.2), .8); return; }
    // the blow itself: a flash across your eyes, and the spell bursting past you
    if (screenFlash) { hud.remove(screenFlash.o); screenFlash.o.material.dispose(); flashes.splice(flashes.indexOf(screenFlash), 1); }
    flash(V(0, 0, -.5), col, 2.2, .38, { parent: hud, a: .55, grow: 1.4 }); screenFlash = flashes[flashes.length - 1];
    burst(sparks, at, 70, { speed: [1.5, 5], life: [.3, .8], size: [.02, .06], c0: WHITE, c1: C(col), drag: 1.6 });
    shake(.25); hitstop(.05);
    if (st.fam === 'fire' || result === 'burning') { flames = result === 'burning' || st.fam === 'fire' ? 2.6 : 0; burst(smoke, at, 10, { speed: [.3, 1.2], life: [.6, 1.2], size: [.1, .2], end: 3, c0: SOOT, a: .4, fin: .08, g: -1 }); }
    if (st.fam === 'frost' || result === 'frozen') {
      debris('rime', at, 12, { speed: [1, 3.5], up: .8, spread: .3, life: [.6, 1.1], scale: .7 });
      burst(smoke, at, 12, { speed: [.3, 1.2], life: [.6, 1.2], size: [.12, .22], end: 3, c0: C(0xcff4ff), a: .3, fin: .08, spread: .4 });
    }
    if (result === 'disarmed') ring(hudPoint(.25, -.3, -.8), col, .1, 1.2, .3);
    if (result === 'stunned' || st.fam === 'shock') for (let i = 0; i < 5; i++) fork(hudPoint(rs(.6), rs(.4), -1), hudPoint(rs(.6), rs(.4), -1), { amp: .12, w: .03 });
  }

  // ---------- every frame ----------
  const eyeP = V(), cA = C(0xffb040), cB = C(0xff3a00), boost = C(0x000000);
  function update(rawDt, o = {}) {
    let dt = Math.min(rawDt, .05);
    if (stop > 0) { stop -= rawDt; dt *= .06; }            // hit-stop: for a few frames the blow hangs in the air
    time += dt;
    const fov = camera.fov * Math.PI / 360, scale = viewHeight() / (2 * Math.tan(fov));
    sparks.mat.uniforms.uScale.value = smoke.mat.uniforms.uScale.value = fire.mat.uniforms.uScale.value = scale;
    sparks.mat.uniforms.uMax.value = viewHeight() * .1; smoke.mat.uniforms.uMax.value = viewHeight() * .3; fire.mat.uniforms.uMax.value = viewHeight() * .14;

    // --- the dummy's state, as the duel has it (frozen, stunned, under the curse) ---
    const iceNow = !!o.ice || S.iceHold > 0;
    S.iceHold = Math.max(0, S.iceHold - dt); S.shockHold = Math.max(0, S.shockHold - dt);
    if (iceNow && !S.ice) freeze();
    if (!iceNow && S.ice) thaw();
    S.ice = iceNow;
    const shockNow = !!o.stun || S.shockHold > 0;
    R.ice += ((iceNow ? 1 : 0) - R.ice) * Math.min(1, dt * (iceNow ? 2.2 : 7));
    R.shock += ((shockNow ? 1 : 0) - R.shock) * Math.min(1, dt * 8);
    R.wrack += ((o.wrack ? 1 : 0) - R.wrack) * Math.min(1, dt * 6);
    for (const m of S.shardsUp) { const u = m.userData; u.k = Math.min(1, u.k + dt / .5); const k = clamp((u.k * (1 + u.d * 2)) - u.d * 2, 0, 1), e = 1 - Math.pow(1 - k, 3); m.scale.set(u.s.x * e, u.s.y * e, u.s.z * e); m.position.y = floorY + u.tall * e * .5; }
    if (shockNow && o.plated !== false) {                   // forks of light keep jumping over it
      S.arcT -= dt;
      if (S.arcT <= 0) { S.arcT = rnd(.07, .16); const c = anchors.chest(), h = anchors.head(); fork(V(c.x + rs(.4), lerp(c.y - .7, h.y + .2, Math.random()), c.z + .1), V(c.x + rs(.45), lerp(c.y - .7, h.y + .2, Math.random()), c.z + .1), { amp: .14, w: .04, dur: .14 }); }
    }
    // burning: it smoulders for a few seconds, flames licking up it, smoke rising
    S.burnT = Math.max(0, S.burnT - dt);
    R.burn += ((S.burnT > 0 ? Math.min(1, S.burnT / 1.2) : 0) - R.burn) * Math.min(1, dt * 5);
    if (S.burnT > 0) {
      const c = anchors.chest(), k = Math.min(1, S.burnT / 1.5);
      for (let i = (110 * k * dt + Math.random()) | 0; i > 0; i--) mote(fire, V(c.x + rs(.3), c.y + rnd(-.75, .5), c.z + .08), V(rs(.15), rnd(.5, 1.3), rs(.1)), { life: rnd(.3, .65), s0: rnd(.3, .5), s1: .06, c0: cA, c1: cB, a: 1, g: -2.4, fin: .06 });
      for (let i = (14 * k * dt + Math.random()) | 0; i > 0; i--) mote(sparks, V(c.x + rs(.3), c.y + rnd(-.3, .6), c.z + .08), V(rs(.5), rnd(.8, 2), rs(.3)), { life: rnd(.5, 1.1), s0: rnd(.025, .05), s1: 0, c0: cA, c1: cB, g: -.5 });
      for (let i = (12 * dt + Math.random()) | 0; i > 0; i--) mote(smoke, V(c.x + rs(.25), c.y + rnd(.2, .8), c.z + .05), V(rs(.15), rnd(.6, 1.1), rs(.1)), { life: rnd(1.2, 2.2), s0: .2, s1: rnd(.7, 1), c0: SOOT, c1: ASH, a: .5, fin: .2, drag: .3 });
      lightUp(0xff8a2a, .35 * k + Math.sin(time * 23) * .06);
    }
    if (o.wrack && Math.random() < dt * 9) { const c = anchors.chest(); BURST.thorn(V(c.x + rs(.3), c.y + rs(.5), c.z + .1), .7); }

    // --- the springs it rocks on ---
    const spring = (x, v, w, z) => { const a = -w * w * R[x] - 2 * z * w * R[v]; R[v] += a * dt; R[x] += R[v] * dt; };
    spring('lean', 'leanV', 19, .14); spring('back', 'backV', 17, .2); spring('push', 'pushV', 11, .42); spring('squash', 'squashV', 24, .22);
    R.lean = clamp(R.lean, -.5, .5); R.back = clamp(R.back, -.5, .7); R.squash = clamp(R.squash, -.25, .4);
    R.flinch = Math.max(0, R.flinch - dt);
    R.flash.w = Math.max(0, R.flash.w - dt * 7);
    R.glowK = Math.max(0, R.glowK - dt * 2.4);
    R.shieldT = Math.min(1, R.shieldT + dt * 2.2);
    // the light of anything flying near it falls on it
    boost.multiplyScalar(Math.exp(-dt * 1.3)); R.light.copy(boost);
    const ch = anchors.chest();
    for (const P of flying) { const d = P.pos.distanceTo(ch), k = clamp(1 - d / 3.2, 0, 1); if (k > 0) { const c = C(P.st.c); R.light.r += c.r * k * k * .9; R.light.g += c.g * k * k * .9; R.light.b += c.b * k * k * .9; if (k * .7 > R.glowK) lightUp(P.st.c, k * .7); } }

    // --- held in the air ---
    if (LV.mode === 'up') { LV.t += dt; LV.h += (1.25 - LV.h) * Math.min(1, dt * 4.5); R.roll += dt * (.3 + Math.min(1, LV.t) * .45); }
    else if (LV.mode === 'drop') { LV.v -= 9 * dt; LV.h += LV.v * dt; if (LV.h <= 0) landed(false); }
    else if (LV.mode === 'slam') { LV.v -= 70 * dt; LV.h += LV.v * dt; if (LV.h <= 0) landed(true); }
    if (LV.mode !== 'up') { const full = Math.round(R.roll / 6.2832) * 6.2832; R.roll += (full - R.roll) * Math.min(1, dt * (LV.mode === 'rest' ? 14 : 9)); }
    const bob = LV.mode === 'up' ? Math.sin(time * 2.3) * .06 : 0;
    R.lift = Math.max(0, LV.h + bob * Math.min(1, LV.h));
    R.liftGlow += ((LV.mode === 'up' ? 1 : 0) - R.liftGlow) * Math.min(1, dt * 6);
    const f = anchors.foot();
    ringGlow.material.opacity = R.liftGlow * (.45 + Math.sin(time * 4) * .12); ringGlow.position.set(f.x, floorY + .03, f.z); ringGlow.scale.setScalar(1.5 + Math.sin(time * 2.1) * .15); ringGlow.rotation.y = time * .8;
    shadow.material.opacity = clamp(R.lift * 1.4, 0, .5); shadow.position.set(f.x, floorY + .025, f.z); shadow.scale.setScalar(1.3 - Math.min(.5, R.lift * .3));
    if (LV.mode === 'up') {
      for (let i = (38 * dt + Math.random()) | 0; i > 0; i--) { const a = rnd(6.283), r = rnd(.35, .6); mote(sparks, V(f.x + Math.cos(a) * r, floorY + rnd(.05, .3), f.z + Math.sin(a) * r * .5), V(-Math.sin(a) * .7, rnd(.7, 1.7), Math.cos(a) * .35), { life: rnd(.7, 1.3), s0: rnd(.03, .06), s1: 0, c0: WHITE, c1: C(0x9fd0ff), g: -.3, drag: .4 }); }
      lightUp(0xbfe3ff, .4);
    }
    LV.meH += ((LV.me ? .42 : 0) - LV.meH) * Math.min(1, dt * (LV.me ? 3 : 9));
    R.me.lift = LV.meH + (LV.me ? Math.sin(time * 2.1) * .03 : 0); R.me.sway = LV.meH * Math.sin(time * 1.3) * .12;

    // --- spells in flight, beams, lights ---
    for (let i = flying.length - 1; i >= 0; i--) { const P = flying[i]; if (!P.dead) flyTick(P, dt); if (P.dead) flying.splice(i, 1); }
    for (let i = beams.length - 1; i >= 0; i--) { beams[i].tick(dt); if (beams[i].dead) beams.splice(i, 1); }
    for (let i = candles.length - 1; i >= 0; i--) {
      const c = candles[i]; c.t += dt;
      const k = clamp(c.t / c.dur, 0, 1), open = clamp((c.t - c.dur) / .9, 0, 1);
      c.g.position.lerpVectors(c.from, c.to, 1 - Math.pow(1 - k, 2)); c.r.follow(c.g.position, dt);
      c.rays.material.rotation += dt * 1.6; c.rays.scale.setScalar(.6 + ease(Math.min(1, open * 3)) * 3.2); c.rays.material.opacity = .9 * (1 - open);
      c.halo.scale.setScalar(1.1 + ease(Math.min(1, open * 2.5)) * 5); c.halo.material.opacity = .7 * (1 - open * open); c.core.material.opacity = 1 - open;
      if (k >= 1 && !c.burst) {
        c.burst = true; ring(c.g.position, 0xfff1b8, .3, 5, .7, .8); flash(c.g.position, 0xfff6d0, 3, .35);
        burst(sparks, c.g.position, 70, { speed: [.3, 2.2], life: [.8, 2], size: [.03, .07], c0: WHITE, c1: C(0xffd98a), g: -.25, drag: 1.6 });
        lightFlash(c.g.position, 0xffe6a8, 22, 1); lightUp(0xfff1b8, 1); c.r.release(.3); c.h.finish(true);
        boost.setRGB(.6, .52, .34);
      }
      if (k < 1) for (let n = (50 * dt + Math.random()) | 0; n > 0; n--) mote(sparks, c.g.position, tmp.set(rs(.4), rs(.4), rs(.4)), { life: rnd(.3, .7), s0: rnd(.02, .05), s1: 0, c0: WHITE, c1: C(0xffd98a) });
      if (open >= 1) { root.remove(c.g); c.g.traverse(q => q.material && q.material.dispose()); c.r.release(.1); c.h.finish(true); candles.splice(i, 1); }
    }
    for (const L of lights) if (!L.held) { L.t += dt; L.l.intensity = L.dur > 0 ? L.i * Math.max(0, 1 - L.t / L.dur) : 0; }

    // --- things lifted and thrown ---
    const pc = PR.cur;
    if (pc) {
      pc.t += dt;
      const k = clamp(pc.t / .36, 0, 1), e = 1 - Math.pow(1 - k, 3);
      if (pc.mode === 'rise') { pc.g.position.lerpVectors(pc.floor, pc.hold, e); if (pc.rival) pc.g.scale.setScalar(Math.min(1, pc.t / .15)); if (k >= 1) { pc.mode = 'hold'; pc.lifted(); } }
      else pc.g.position.set(pc.hold.x, pc.hold.y + Math.sin(pc.t * 2.6) * .05, pc.hold.z);
      pc.g.rotation.x += dt * pc.spin.x * .5; pc.g.rotation.y += dt * pc.spin.y; pc.g.rotation.z += dt * pc.spin.z * .4;
      pc.PL.l.position.set(pc.g.position.x * .7, pc.g.position.y + .35, pc.g.position.z + .9); pc.PL.l.intensity = 7 * e;
      pc.aura.position.copy(pc.g.position); pc.aura.material.opacity = (.45 + Math.sin(time * 6) * .1) * e; pc.aura.scale.setScalar(1.5 + Math.sin(time * 4.3) * .12);
      for (let i = (26 * dt + Math.random()) | 0; i > 0; i--) { const a = rnd(6.283); mote(sparks, V(pc.g.position.x + Math.cos(a) * .4, pc.g.position.y - rnd(.2, .5), pc.g.position.z + Math.sin(a) * .3), V(-Math.sin(a) * .6, rnd(.5, 1.3), Math.cos(a) * .4), { life: rnd(.5, .9), s0: rnd(.025, .05), s1: 0, c0: WHITE, c1: C(0x9fd0ff), drag: .5 }); }
    }
    for (let i = PR.flying.length - 1; i >= 0; i--) {
      const q = PR.flying[i]; q.t += dt;
      const k = clamp(q.t / q.dur, 0, 1), a = (1 - k) * (1 - k), b = 2 * k * (1 - k), c = k * k;
      q.g.position.set(q.from.x * a + q.mid.x * b + q.to.x * c, q.from.y * a + q.mid.y * b + q.to.y * c, q.from.z * a + q.mid.z * b + q.to.z * c);
      q.g.rotation.x += dt * q.spin.x; q.g.rotation.y += dt * q.spin.y; q.g.rotation.z += dt * q.spin.z;
      q.PL.l.position.set(q.g.position.x * .7, q.g.position.y + .35, q.g.position.z + .9); q.PL.l.intensity = 7;
      q.aura.position.copy(q.g.position); q.aura.material.opacity = q.atMe ? .35 * (1 - k) : .35; q.r.follow(q.g.position, dt);
      for (let n = ((q.atMe ? 10 : 40) * dt + Math.random()) | 0; n > 0; n--) mote(smoke, q.g.position, tmp.set(rs(.3), rs(.3), rs(.3)), { life: rnd(.4, .7), s0: .1, s1: q.atMe ? .18 : .3, c0: SNOW, a: q.atMe ? .14 : .3, fin: .04 });
      if (k >= 1) { PR.flying.splice(i, 1); smash(q); }
    }

    // --- your own shield; flames when you are burning; the wand knocked out of its fist ---
    if (GU.left > 0 || GU.a > .004) {
      GU.left -= dt; const on = GU.left > 0;
      GU.a += ((on ? 1 : 0) - GU.a) * Math.min(1, dt * (on ? 14 : 5)); GU.form = Math.min(1, GU.form + dt * 6);
      if (!on && GU.h) { GU.h.finish(true); GU.h = null; }
      const u = guardMat.uniforms, hh = 2 * Math.tan(fov) * .9;
      u.uA.value = GU.a; u.uForm.value = 1 - Math.pow(1 - GU.form, 3); u.uTime.value = time; u.uAspect.value = camera.aspect; u.uHitT.value = Math.min(1, u.uHitT.value + dt * 2.4);
      guardMesh.scale.set(hh * camera.aspect, hh, 1); guardMesh.visible = true;
    } else guardMesh.visible = false;
    if (flames > 0) {
      flames -= dt; const k = Math.min(1, flames / .8);
      for (let i = (90 * k * dt + Math.random()) | 0; i > 0; i--) { const x = rs(1.2); mote(fire, hudPoint(x, -.62 + Math.abs(x) * .12, -1.1), V(rs(.2), rnd(.5, 1.3), rs(.2)), { life: rnd(.3, .6), s0: rnd(.3, .5), s1: .06, c0: cA, c1: cB, a: .7, g: -1.4, fin: .05 }); }
      for (let i = (16 * k * dt + Math.random()) | 0; i > 0; i--) mote(sparks, hudPoint(rs(1.2), -.6, -1.1), V(rs(.4), rnd(1, 2.4), rs(.3)), { life: rnd(.5, 1), s0: rnd(.02, .04), s1: 0, c0: cA, c1: cB });
    }
    if (wandTrail > 0) {
      wandTrail -= dt;
      if (!wandRibbon) { wandRibbon = ribbon({ w: .12, c0: 0xffffff, c1: 0xff8ad6, n: 26 }); wandRibbon.reset(anchors.wandTip()); }
      const p = anchors.wandTip(); wandRibbon.follow(p, dt);
      for (let i = (50 * dt + Math.random()) | 0; i > 0; i--) mote(sparks, p, tmp.set(rs(.6), rs(.6), rs(.6)), { life: rnd(.3, .6), s0: rnd(.02, .05), s1: 0, c0: WHITE, c1: C(0xff8ad6), g: 1.5 });
      if (wandTrail <= 0) { wandRibbon.release(.3); wandRibbon = null; }
    }

    // --- everything that only has to move and fade ---
    smoke.update(dt); sparks.update(dt); fire.update(dt);
    for (let i = chunks.length - 1; i >= 0; i--) {
      const c = chunks[i]; c.t += dt;
      c.v.y -= c.g * dt; c.m.position.addScaledVector(c.v, dt);
      if (c.m.position.y < floorY + .03 && c.v.y < 0) { c.m.position.y = floorY + .03; c.v.y *= -.38; c.v.x *= .6; c.v.z *= .6; c.w.multiplyScalar(.5); }
      c.m.rotation.x += c.w.x * dt; c.m.rotation.y += c.w.y * dt; c.m.rotation.z += c.w.z * dt;
      const k = c.t / c.life, s = k > .75 ? Math.max(.001, 1 - (k - .75) / .25) : 1;
      c.m.scale.set(c.s.x * s, c.s.y * s, c.s.z * s);
      if (k >= 1) { root.remove(c.m); chunks.splice(i, 1); }
    }
    for (let i = flashes.length - 1; i >= 0; i--) {
      const fl = flashes[i]; fl.t += dt;
      const k = clamp(fl.t / fl.dur, 0, 1), e = 1 - Math.pow(1 - k, 2);
      fl.o.scale.setScalar(lerp(fl.s0, fl.s1, e)); fl.o.material.opacity = fl.a * (1 - k) * (1 - k);
      if (fl.spin) fl.o.material.rotation += fl.spin * dt;
      if (k >= 1) { fl.o.parent && fl.o.parent.remove(fl.o); fl.o.material.dispose(); flashes.splice(i, 1); if (fl === screenFlash) screenFlash = null; }
    }
    for (let i = shells.length - 1; i >= 0; i--) {
      const s = shells[i]; s.t += dt;
      const k = clamp(s.t / s.dur, 0, 1); s.m.scale.setScalar(lerp(s.s0, s.s1, 1 - Math.pow(1 - k, 3))); s.m.material.uniforms.uAlpha.value = (1 - k) * (1 - k); s.m.material.uniforms.uTime.value += dt * 2;
      if (k >= 1) { root.remove(s.m); s.m.material.dispose(); shells.splice(i, 1); }
    }
    for (let i = forks.length - 1; i >= 0; i--) {
      const fk = forks[i]; fk.t += dt; fk.next -= dt;
      if (fk.next <= 0) { fk.next = .04; fk.r.jag(fk.a, fk.b, fk.amp); }
      fk.r.mat.uniforms.uAlpha.value = 1 - fk.t / fk.dur;
      if (fk.t >= fk.dur) { fk.r.kill(); forks.splice(i, 1); }
    }
    camera.getWorldPosition(eyeP);
    for (let i = ribbons.length - 1; i >= 0; i--) {
      const r = ribbons[i];
      if (r.dead) { ribbons.splice(i, 1); continue; }
      if (r.left >= 0) { r.left -= dt; if (!r.flat) r.follow(r.pts[0], dt); r.mat.uniforms.uAlpha.value = r.alpha * Math.max(0, r.left / r.total); if (r.left <= 0) { r.kill(); ribbons.splice(i, 1); continue; } }
      r.mat.uniforms.uTime.value = time; r.draw();
    }
    return dt;
  }

  // sweep the hall clean (a duel has ended): anything still in the air goes out, the dummy comes to rest
  function reset() {
    for (const P of [...flying]) end(P, false);
    for (const b of beams) b.h.cancel();
    if (PR.cur) PR.cur.h.cancel();
    for (const q of [...PR.flying]) q.h.cancel();
    S.iceHold = S.shockHold = S.burnT = 0; flames = 0; GU.left = 0; LV.me = false;
    if (LV.mode === 'up') levitate(false);
  }

  return {
    cast, impact, levitate, prop, hurl, update, reset, R,
    kick, hitstop, go() { stop = 0; }, _dbg: { S, LV, get stop() { return stop; }, get time() { return time; } }, burst: (fam, at, k = 1) => (BURST[fam] || BURST.arcane)(at, k),
    get busy() { return flying.length + beams.length + PR.flying.length + (PR.cur ? 1 : 0); },
    dispose() {
      scene.remove(root); camera.remove(hud);
      root.traverse(o => { if (o.geometry) o.geometry.dispose(); if (o.material && o.material.dispose) o.material.dispose(); });
      for (const k in G) G[k].dispose(); for (const k in M) M[k].dispose();
      flatGeo.dispose(); guardMesh.geometry.dispose(); guardMat.dispose();
      for (const t of owned) t.dispose();
    },
  };
}
