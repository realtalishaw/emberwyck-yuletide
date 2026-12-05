// The first-person 3D rooms: Charms classroom, Potions dungeon, duelling hall — and the flying pitch outdoors.
// Everything is built from simple shapes in code — no model files to load.
import * as THREE from 'three';
import { rand, lerp, clamp } from './core.js';
import { dress } from './winter.js';
import { buildCastle } from './castle3d.js';

const canvas = document.getElementById('world');
let renderer = null;
try {
  renderer = new THREE.WebGLRenderer({ canvas, antialias: true, alpha: true });
  renderer.setPixelRatio(Math.min(devicePixelRatio || 1, 2));
  renderer.outputColorSpace = THREE.SRGBColorSpace;
  renderer.toneMapping = THREE.ACESFilmicToneMapping;
  renderer.toneMappingExposure = 1.2;
  renderer.shadowMap.enabled = true; renderer.shadowMap.type = THREE.PCFSoftShadowMap;   // only the castle by night casts any
  document.body.dataset.gl = '1';
} catch (e) { console.warn('WebGL is not available — the rooms will not be drawn.', e); }

const V = (x, y, z) => new THREE.Vector3(x, y, z);
const std = (color, o = {}) => new THREE.MeshStandardMaterial({ color, roughness: .8, ...o });

// ---------- tiny tween helper ----------
const tweens = [];
const smooth = t => t * t * (3 - 2 * t);
export function tween(dur, fn, ease = smooth) {
  return new Promise(res => tweens.push({ t: 0, dur, fn, ease, res }));
}

// ---------- procedural textures ----------
function canvasTex(w, h, paint, rx = 1, ry = 1) {
  const c = document.createElement('canvas'); c.width = w; c.height = h;
  paint(c.getContext('2d'), w, h);
  const t = new THREE.CanvasTexture(c);
  t.wrapS = t.wrapT = THREE.RepeatWrapping; t.repeat.set(rx, ry); t.colorSpace = THREE.SRGBColorSpace;
  return t;
}
const stoneTex = (rx, ry, base = [86, 78, 84]) => canvasTex(256, 256, (g, w, h) => {
  g.fillStyle = '#17131a'; g.fillRect(0, 0, w, h);
  const rows = 4, bh = h / rows;
  for (let r = 0; r < rows; r++) for (let x = -64; x < w; x += 64) {
    const v = .72 + Math.random() * .45;
    g.fillStyle = `rgb(${base.map(c => Math.round(c * v)).join(',')})`;
    g.fillRect(x + (r % 2 ? 32 : 0) + 2, r * bh + 2, 60, bh - 4);
  }
  for (let i = 0; i < 1400; i++) { g.fillStyle = `rgba(0,0,0,${Math.random() * .14})`; g.fillRect(Math.random() * w, Math.random() * h, 2, 2); }
}, rx, ry);
const woodTex = (rx, ry, base = [96, 62, 38]) => canvasTex(256, 256, (g, w, h) => {
  for (let x = 0; x < w; x += 64) {
    const v = .75 + Math.random() * .4;
    g.fillStyle = `rgb(${base.map(c => Math.round(c * v)).join(',')})`; g.fillRect(x, 0, 62, h);
    g.fillStyle = 'rgba(0,0,0,.5)'; g.fillRect(x + 62, 0, 2, h);
    for (let i = 0; i < 22; i++) { g.fillStyle = `rgba(0,0,0,${Math.random() * .12})`; g.fillRect(x + Math.random() * 60, 0, 1, h); }
  }
}, rx, ry);
const carpetTex = () => canvasTex(128, 256, (g, w, h) => {
  g.fillStyle = '#5a1119'; g.fillRect(0, 0, w, h);
  g.fillStyle = '#d9b25c'; g.fillRect(8, 0, 5, h); g.fillRect(w - 13, 0, 5, h);
  g.fillStyle = '#7a1a24';
  for (let y = 0; y < h; y += 64) { g.beginPath(); g.moveTo(w / 2, y + 8); g.lineTo(w / 2 + 22, y + 32); g.lineTo(w / 2, y + 56); g.lineTo(w / 2 - 22, y + 32); g.fill(); }
}, 1, 8);
const windowTex = () => canvasTex(128, 256, (g, w, h) => {
  const gr = g.createLinearGradient(0, 0, 0, h);
  gr.addColorStop(0, '#b9c8ff'); gr.addColorStop(1, '#3c4a8f');
  g.fillStyle = '#0c0a12'; g.fillRect(0, 0, w, h);
  g.fillStyle = gr; g.beginPath(); g.moveTo(8, h); g.lineTo(8, 80); g.quadraticCurveTo(w / 2, -30, w - 8, 80); g.lineTo(w - 8, h); g.fill();
  g.strokeStyle = '#0c0a12'; g.lineWidth = 5;
  g.beginPath(); g.moveTo(w / 2, 0); g.lineTo(w / 2, h); g.moveTo(0, 120); g.lineTo(w, 120); g.moveTo(0, 190); g.lineTo(w, 190); g.stroke();
});
const glowTex = canvasTex(128, 128, g => {
  const gr = g.createRadialGradient(64, 64, 0, 64, 64, 64);
  gr.addColorStop(0, 'rgba(255,255,255,1)'); gr.addColorStop(.22, 'rgba(255,255,255,.6)'); gr.addColorStop(.55, 'rgba(255,255,255,.14)'); gr.addColorStop(1, 'rgba(255,255,255,0)');
  g.fillStyle = gr; g.fillRect(0, 0, 128, 128);
});

function glow(color, size, opacity = 1) {
  const s = new THREE.Sprite(new THREE.SpriteMaterial({ map: glowTex, color, transparent: true, opacity, blending: THREE.AdditiveBlending, depthWrite: false }));
  s.scale.setScalar(size);
  return s;
}
function add(parent, geo, mat, pos, rot) {
  const m = new THREE.Mesh(geo, mat);
  if (pos) m.position.set(pos[0], pos[1], pos[2]);
  if (rot) m.rotation.set(rot[0], rot[1], rot[2]);
  parent.add(m);
  return m;
}
function room(scene, { w, h, d, zc, wall, floor }) {
  const wm = (rx, ry) => std(0xffffff, { map: stoneTex(rx, ry, wall), roughness: .95 });
  add(scene, new THREE.PlaneGeometry(w, d), std(0xffffff, { map: floor, roughness: .85 }), [0, 0, zc], [-Math.PI / 2, 0, 0]);
  add(scene, new THREE.PlaneGeometry(w, d), std(0x0b080c, { roughness: 1 }), [0, h, zc], [Math.PI / 2, 0, 0]);
  add(scene, new THREE.PlaneGeometry(w, h), wm(w / 2.6, h / 2.6), [0, h / 2, zc - d / 2]);
  add(scene, new THREE.PlaneGeometry(d, h), wm(d / 2.6, h / 2.6), [-w / 2, h / 2, zc], [0, Math.PI / 2, 0]);
  add(scene, new THREE.PlaneGeometry(d, h), wm(d / 2.6, h / 2.6), [w / 2, h / 2, zc], [0, -Math.PI / 2, 0]);
}

// A wand whose base sits at the origin and whose tip points down -Z.
export function makeWandMesh(len = .5, color = 0x6a4428, tip = 0xfff0b8, thick = 1) {
  const g = new THREE.Group();
  const shaft = add(g, new THREE.CylinderGeometry(len * .012 * thick, len * .028 * thick, len, 10), std(color, { roughness: .5 }), [0, 0, -len / 2], [-Math.PI / 2, 0, 0]);
  const dark = new THREE.Color(color).multiplyScalar(.55);
  add(g, new THREE.CylinderGeometry(len * .034 * thick, len * .038 * thick, len * .26, 10), std(dark, { roughness: .45 }), [0, 0, -len * .13], [-Math.PI / 2, 0, 0]);
  add(g, new THREE.TorusGeometry(len * .037 * thick, len * .008 * thick, 6, 14), std(0xd9b25c, { metalness: .6, roughness: .35 }), [0, 0, -len * .27]);
  add(g, new THREE.SphereGeometry(len * .04 * thick, 10, 8), std(dark, { roughness: .45 }), [0, 0, 0]);
  const spark = glow(tip, len * .28, .9); spark.position.set(0, 0, -len); g.add(spark);
  g.userData = { shaft, spark, len };
  return g;
}

// ====================================================================
// Charms classroom
// ====================================================================
function classroom() {
  const scene = new THREE.Scene();
  scene.background = new THREE.Color(0x0e0911); scene.fog = new THREE.Fog(0x0e0911, 9, 24);
  const camera = new THREE.PerspectiveCamera(58, 1, .05, 80);
  camera.position.set(0, 1.6, 1.4); camera.lookAt(0, 1.38, -5); scene.add(camera);
  scene.add(new THREE.HemisphereLight(0xa79ad6, 0x2c1b12, 1.25));
  room(scene, { w: 10, h: 5.4, d: 9.5, zc: -1.5, wall: [92, 82, 88], floor: woodTex(5, 4) });

  // slate board the chalk shapes appear on
  add(scene, new THREE.PlaneGeometry(6.1, 3.9), std(0x121816, { roughness: .92 }), [0, 2.0, -6.2]);
  const frameM = std(0x5a3a20, { roughness: .6 });
  add(scene, new THREE.BoxGeometry(6.4, .16, .12), frameM, [0, 4.0, -6.18]);
  add(scene, new THREE.BoxGeometry(6.4, .16, .12), frameM, [0, .02, -6.18]);
  add(scene, new THREE.BoxGeometry(.16, 4.1, .12), frameM, [-3.12, 2.0, -6.18]);
  add(scene, new THREE.BoxGeometry(.16, 4.1, .12), frameM, [3.12, 2.0, -6.18]);
  // moonlit windows either side
  for (const x of [-4.15, 4.15]) add(scene, new THREE.PlaneGeometry(1.3, 3.2), new THREE.MeshBasicMaterial({ map: windowTex() }), [x, 2.6, -6.22]);
  const moon = new THREE.DirectionalLight(0x9fb4ff, .9); moon.position.set(-3, 5, -6); scene.add(moon);

  // floating candles
  const candles = [];
  [[-2.6, 3.3, -2.2], [-1.2, 3.9, -3.6], [1.4, 3.7, -3.1], [2.8, 3.2, -2.0], [0.2, 4.3, -4.4], [-3.4, 3.8, -4.2], [3.5, 4.1, -4.6]].forEach((p, i) => {
    const c = new THREE.Group(); c.position.set(p[0], p[1], p[2]);
    add(c, new THREE.CylinderGeometry(.035, .035, .26, 8), std(0xf1e6cf, { emissive: 0x5a4020, emissiveIntensity: .5 }));
    const f = glow(0xffb866, .5); f.position.y = .2; c.add(f);
    scene.add(c); candles.push({ c, f, y: p[1], ph: i * 1.7 });
  });
  const warm1 = new THREE.PointLight(0xffb070, 26, 14); warm1.position.set(-2.4, 3.3, -2.4); scene.add(warm1);
  const warm2 = new THREE.PointLight(0xffb070, 26, 14); warm2.position.set(2.4, 3.4, -2.8); scene.add(warm2);
  const lum = new THREE.PointLight(0xfff2c8, 0, 16); lum.position.set(0, 1.9, .2); scene.add(lum);

  // desk with the things you practise on
  add(scene, new THREE.BoxGeometry(3.0, .08, .8), std(0xffffff, { map: woodTex(3, 1, [110, 72, 44]) }), [0, .88, -.6]);
  for (const x of [-1.4, 1.4]) add(scene, new THREE.BoxGeometry(.1, .88, .7), std(0x4a2f1c), [x, .44, -.6]);

  const sh = new THREE.Shape(); sh.moveTo(0, 0); sh.quadraticCurveTo(.08, .14, 0, .38); sh.quadraticCurveTo(-.08, .14, 0, 0);
  const feather = add(scene, new THREE.ShapeGeometry(sh), std(0xf6f1e8, { side: THREE.DoubleSide, emissive: 0x6a6258, emissiveIntensity: .35 }), [-.85, .93, -.55], [-Math.PI / 2 + .08, 0, .7]);

  const chest = new THREE.Group(); chest.position.set(0, .92, -.62); scene.add(chest);
  add(chest, new THREE.BoxGeometry(.4, .2, .26), std(0x5b3a22, { roughness: .6 }), [0, .1, 0]);
  const gold = std(0xd9b25c, { metalness: .7, roughness: .3 });
  for (const x of [-.13, .13]) add(chest, new THREE.BoxGeometry(.03, .21, .27), gold, [x, .1, 0]);
  const lid = new THREE.Group(); lid.position.set(0, .2, -.13); chest.add(lid);
  add(lid, new THREE.BoxGeometry(.41, .07, .27), std(0x6b4428, { roughness: .6 }), [0, .035, .135]);
  for (const x of [-.13, .13]) add(lid, new THREE.BoxGeometry(.03, .075, .275), gold, [x, .035, .135]);
  const lock = add(chest, new THREE.BoxGeometry(.06, .07, .02), gold, [0, .17, .14]);
  const treasure = glow(0xffd76a, .01, .95); treasure.position.set(0, .26, 0); chest.add(treasure);

  const brazier = new THREE.Group(); brazier.position.set(.85, .92, -.58); scene.add(brazier);
  add(brazier, new THREE.CylinderGeometry(.03, .08, .16, 10), std(0x2a2428, { metalness: .6, roughness: .5 }), [0, .08, 0]);
  add(brazier, new THREE.CylinderGeometry(.15, .07, .09, 14, 1, true), std(0x2a2428, { metalness: .6, roughness: .5, side: THREE.DoubleSide }), [0, .2, 0]);
  const flame = glow(0xff8a2a, .01); flame.position.y = .34; brazier.add(flame);
  const flame2 = glow(0xffe08a, .01); flame2.position.y = .3; brazier.add(flame2);
  const fireLight = new THREE.PointLight(0xff8a3a, 0, 6); fireLight.position.y = .4; brazier.add(fireLight);

  const state = { lit: false, float: 0, t: 0 };
  return {
    scene, camera,
    anchors: { feather, chest, brazier },
    update(dt, t) {
      state.t = t;
      for (const c of candles) { c.c.position.y = c.y + Math.sin(t * .8 + c.ph) * .07; c.f.scale.setScalar(.46 + Math.sin(t * 9 + c.ph) * .05); }
      const k = state.lit ? 1 : 0;
      flame.scale.setScalar(lerp(flame.scale.x, k * (.5 + Math.sin(t * 13) * .06), .15));
      flame2.scale.setScalar(lerp(flame2.scale.x, k * (.26 + Math.sin(t * 17) * .04), .15));
      fireLight.intensity = lerp(fireLight.intensity, k * 9, .1);
      if (state.float > 0) {
        state.float -= dt;
        feather.position.y = lerp(feather.position.y, 1.75 + Math.sin(t * 2) * .1, .04);
        feather.rotation.z += dt * 1.2; feather.rotation.x = -Math.PI / 2 + .5 + Math.sin(t * 1.5) * .3;
      } else {
        feather.position.y = lerp(feather.position.y, .93, .05);
        feather.rotation.x = lerp(feather.rotation.x, -Math.PI / 2 + .08, .06);
      }
    },
    act: {
      candelume() { tween(.35, k => { lum.intensity = 70 * k; }).then(() => tween(3.2, k => { lum.intensity = 70 * (1 - k); })); },
      driftaloft() { state.float = 4; },
      ribbonundo() {
        lock.visible = false;
        tween(.8, k => { lid.rotation.x = -1.9 * k; treasure.scale.setScalar(.01 + k * .7); })
          .then(() => tween(2.2, () => {}))
          .then(() => tween(.7, k => { lid.rotation.x = -1.9 * (1 - k); treasure.scale.setScalar(.01 + (1 - k) * .7); }))
          .then(() => { lock.visible = true; });
      },
      hearthflare() { state.lit = true; },
      thawsplash() { state.lit = false; },
    },
  };
}

// ====================================================================
// Potions dungeon
// ====================================================================
function dungeon({ ingredients = [] } = {}) {
  const scene = new THREE.Scene();
  scene.background = new THREE.Color(0x070c0b); scene.fog = new THREE.Fog(0x070c0b, 5, 14);
  const camera = new THREE.PerspectiveCamera(55, 1, .05, 60);
  camera.position.set(0, 1.9, 1.0); camera.lookAt(0, 1.15, -1.2); scene.add(camera);
  scene.add(new THREE.HemisphereLight(0x8fd0bf, 0x1a120c, 1.0));
  room(scene, { w: 8, h: 4.2, d: 7, zc: -.4, wall: [62, 84, 76], floor: stoneTex(4, 4, [52, 58, 56]) });
  const torchL = new THREE.PointLight(0x7fffd0, 16, 9); torchL.position.set(-2.6, 2.8, -1.6); scene.add(torchL);
  const torchR = new THREE.PointLight(0xffc880, 16, 9); torchR.position.set(2.6, 2.8, -1.6); scene.add(torchR);
  const key = new THREE.PointLight(0xfff0d0, 14, 7); key.position.set(0, 2.9, .4); scene.add(key);

  // workbench + shelf
  add(scene, new THREE.BoxGeometry(3.8, .1, 2.0), std(0xffffff, { map: woodTex(4, 2, [84, 56, 36]) }), [0, .8, -.9]);
  add(scene, new THREE.BoxGeometry(3.3, .06, .34), std(0xffffff, { map: woodTex(4, 1, [70, 46, 30]) }), [0, 1.69, -2.0]);
  for (const x of [-1.55, 1.55]) add(scene, new THREE.BoxGeometry(.08, .86, .3), std(0x3a2618), [x, 1.26, -2.0]);

  // cauldron
  const C = V(0, .85, -.75);
  const cauldron = new THREE.Group(); cauldron.position.copy(C); scene.add(cauldron);
  const iron = std(0x1d1c22, { metalness: .65, roughness: .45, side: THREE.DoubleSide });
  const profile = [[0, .06], [.2, .06], [.34, .16], [.4, .3], [.37, .43], [.33, .47], [.36, .5]].map(p => new THREE.Vector2(p[0], p[1]));
  add(cauldron, new THREE.LatheGeometry(profile, 28), iron);
  add(cauldron, new THREE.TorusGeometry(.355, .022, 8, 28), iron, [0, .5, 0], [Math.PI / 2, 0, 0]);
  for (let i = 0; i < 3; i++) { const a = i * 2.094 + .5; add(cauldron, new THREE.CylinderGeometry(.03, .02, .1, 6), iron, [Math.cos(a) * .22, .03, Math.sin(a) * .22]); }
  const liquidMat = new THREE.MeshStandardMaterial({ color: 0x33403f, emissive: 0x33403f, emissiveIntensity: .55, roughness: .25 });
  add(cauldron, new THREE.CircleGeometry(.345, 28), liquidMat, [0, .42, 0], [-Math.PI / 2, 0, 0]);
  const liquidGlow = new THREE.PointLight(0x33403f, 3, 3); liquidGlow.position.set(0, .7, 0); cauldron.add(liquidGlow);
  const target = new THREE.Color(0x33403f);

  const flames = [];
  for (let i = 0; i < 4; i++) { const a = i * 1.571 + .4; const f = glow(i % 2 ? 0xffc04a : 0xff7a2a, .01); f.position.set(Math.cos(a) * .2, .06, Math.sin(a) * .2 + .08); cauldron.add(f); flames.push(f); }
  const fireLight = new THREE.PointLight(0xff8a3a, 0, 5); fireLight.position.set(0, .1, .3); cauldron.add(fireLight);
  const bubbles = [];
  for (let i = 0; i < 12; i++) {
    const b = add(cauldron, new THREE.SphereGeometry(.022, 8, 6), liquidMat, [0, .42, 0]);
    b.visible = false; bubbles.push({ b, t: Math.random(), a: Math.random() * 6.28, r: Math.random() * .27, s: rand(.6, 1.4) });
  }

  // ingredient bottles on the shelf
  const bottles = ingredients.map((ing, i) => {
    const g = new THREE.Group();
    const home = V(-1.25 + i * (2.5 / Math.max(1, ingredients.length - 1)), 1.72, -2.0);
    g.position.copy(home);
    const glass = new THREE.MeshStandardMaterial({ color: 0xdff4ff, transparent: true, opacity: .28, roughness: .1, depthWrite: false });
    const juice = new THREE.MeshStandardMaterial({ color: ing.color, emissive: ing.color, emissiveIntensity: .6, roughness: .3 });
    if (i % 2) {
      add(g, new THREE.SphereGeometry(.105, 16, 12), glass, [0, .105, 0]);
      add(g, new THREE.SphereGeometry(.085, 14, 10), juice, [0, .098, 0]).scale.y = .82;
      add(g, new THREE.CylinderGeometry(.03, .034, .1, 10), glass, [0, .25, 0]);
    } else {
      add(g, new THREE.CylinderGeometry(.075, .088, .22, 14), glass, [0, .11, 0]);
      add(g, new THREE.CylinderGeometry(.062, .074, .15, 12), juice, [0, .085, 0]);
      add(g, new THREE.CylinderGeometry(.03, .04, .09, 10), glass, [0, .265, 0]);
    }
    add(g, new THREE.CylinderGeometry(.034, .03, .045, 8), std(0x8a6238), [0, .325, 0]);
    scene.add(g);
    return { id: ing.id, color: ing.color, group: g, home, scale: 1 };
  });

  // the big spoon
  const spoon = new THREE.Group();
  const silver = std(0xb9b4a8, { metalness: .75, roughness: .32 });
  add(spoon, new THREE.SphereGeometry(.075, 12, 8), silver).scale.set(1, .4, 1.25);
  add(spoon, new THREE.CylinderGeometry(.013, .017, .82, 8), silver, [0, .41, 0]);
  add(spoon, new THREE.SphereGeometry(.03, 8, 6), silver, [0, .83, 0]);
  const rest = V(.95, .9, -.5), restQ = new THREE.Quaternion().setFromEuler(new THREE.Euler(0, 0, Math.PI / 2 - .12, 'XYZ'));
  restQ.premultiply(new THREE.Quaternion().setFromAxisAngle(V(0, 1, 0), -.9));
  spoon.position.copy(rest); spoon.quaternion.copy(restQ); scene.add(spoon);

  const drops = [];
  const st = {
    scene, camera, hot: false,
    cauldron: { pos: C, top: V(0, 1.33, -.75), radius: .36 },
    bottles, spoon: { group: spoon, rest, restQ, grip: rest.clone().add(V(0, 1, 0).applyQuaternion(restQ).multiplyScalar(.42)) },
    setColor(hex) { target.set(hex); },
    setFire(on) { st.hot = on; },
    reset() { target.set(0x33403f); liquidMat.color.set(0x33403f); liquidMat.emissive.set(0x33403f); st.hot = false; spoon.position.copy(rest); spoon.quaternion.copy(restQ); for (const b of bottles) { b.group.position.copy(b.home); b.group.rotation.set(0, 0, 0); } },
    drip(from, color) {
      for (let i = 0; i < 5; i++) {
        const d = add(scene, new THREE.SphereGeometry(.022, 6, 5), new THREE.MeshBasicMaterial({ color }), [from.x, from.y, from.z]);
        drops.push({ d, t: -i * .05, from: from.clone() });
      }
    },
    update(dt, t) {
      liquidMat.color.lerp(target, .04); liquidMat.emissive.copy(liquidMat.color); liquidGlow.color.copy(liquidMat.color);
      const k = st.hot ? 1 : 0;
      flames.forEach((f, i) => f.scale.setScalar(lerp(f.scale.x, k * (.34 + Math.sin(t * 12 + i * 2) * .07), .12)));
      fireLight.intensity = lerp(fireLight.intensity, k * 7, .08);
      for (const o of bubbles) {
        o.b.visible = st.hot;
        if (!st.hot) continue;
        o.t += dt * o.s * .9;
        if (o.t > 1) { o.t = 0; o.a = Math.random() * 6.28; o.r = Math.random() * .27; }
        o.b.position.set(Math.cos(o.a) * o.r, .42 + o.t * .05, Math.sin(o.a) * o.r);
        o.b.scale.setScalar(.4 + o.t * 1.3);
      }
      for (let i = drops.length - 1; i >= 0; i--) {
        const o = drops[i]; o.t += dt * 2.6;
        if (o.t < 0) continue;
        o.d.position.set(lerp(o.from.x, C.x, o.t * .6), lerp(o.from.y, 1.27, o.t * o.t), o.from.z);
        if (o.t >= 1) { scene.remove(o.d); o.d.geometry.dispose(); drops.splice(i, 1); }
      }
      for (const b of bottles) b.group.scale.setScalar(lerp(b.group.scale.x, b.scale, .2));
    },
  };
  return st;
}

// ====================================================================
// Duelling hall
// ====================================================================
function hall() {
  const scene = new THREE.Scene();
  scene.background = new THREE.Color(0x0b0810); scene.fog = new THREE.Fog(0x0b0810, 12, 36);
  const camera = new THREE.PerspectiveCamera(60, 1, .05, 90);
  const camBase = V(0, 1.6, .6);
  camera.position.copy(camBase); camera.lookAt(0, 1.6, -10); scene.add(camera);
  scene.add(new THREE.HemisphereLight(0x9d93d6, 0x2a1a14, 1.15));
  room(scene, { w: 9, h: 7.5, d: 24, zc: -9, wall: [80, 72, 84], floor: stoneTex(4, 10, [62, 58, 66]) });
  add(scene, new THREE.PlaneGeometry(2.6, 22), std(0xffffff, { map: carpetTex(), roughness: .95 }), [0, .012, -9], [-Math.PI / 2, 0, 0]);

  const torches = [];
  const pillarM = std(0xffffff, { map: stoneTex(1, 4, [96, 88, 100]) });
  for (const z of [-2, -6.5, -11, -15.5]) for (const x of [-3.95, 3.95]) {
    add(scene, new THREE.BoxGeometry(.75, 7.5, .75), pillarM, [x, 3.75, z]);
    const f = glow(0xffa652, .9); f.position.set(x - Math.sign(x) * .55, 3.0, z); scene.add(f); torches.push(f);
    add(scene, new THREE.PlaneGeometry(1.1, 3.4), std(z % 2 ? 0x5a1119 : 0x24305e, { roughness: .9, side: THREE.DoubleSide }), [x - Math.sign(x) * .02, 4.6, z + 2.2], [0, Math.sign(x) * -Math.PI / 2, 0]);
  }
  for (const p of [[-3, 3.2, -4], [3, 3.2, -9], [-3, 3.2, -14]]) { const l = new THREE.PointLight(0xffa860, 34, 17); l.position.set(p[0], p[1], p[2]); scene.add(l); }
  // rose window at the far end
  add(scene, new THREE.CircleGeometry(2.3, 40), new THREE.MeshBasicMaterial({ color: 0x8fa2ee }), [0, 4.6, -20.95]);
  add(scene, new THREE.RingGeometry(2.3, 2.55, 40), std(0x17131a), [0, 4.6, -20.9]);
  for (let i = 0; i < 6; i++) add(scene, new THREE.BoxGeometry(4.7, .09, .05), std(0x17131a), [0, 4.6, -20.9], [0, 0, i * Math.PI / 6]);
  const moon = new THREE.DirectionalLight(0x9fb0ff, 1.0); moon.position.set(0, 6, -20); scene.add(moon);

  // the opponent: just a wand, floating
  const base = V(0, 1.7, -4.3);
  const group = new THREE.Group(); group.position.copy(base); scene.add(group);
  const len = 1.25;
  const wandMesh = makeWandMesh(len, 0xd9cfbd, 0xffffff, 1.9); wandMesh.position.z = len / 2; group.add(wandMesh);
  const halo = glow(0x8a6aff, 2.4, .32); group.add(halo);                 // so the wand reads against the dark hall
  const oppLight = new THREE.PointLight(0xcfc0ff, 5, 5); oppLight.position.set(0, .3, 1); group.add(oppLight);
  group.rotation.x = Math.PI * .62;
  const tip = new THREE.Object3D(); tip.position.set(0, 0, -len / 2); group.add(tip);
  const aura = glow(0xff4a5a, .01); tip.add(aura);
  const auraLight = new THREE.PointLight(0xff4a5a, 0, 7); tip.add(auraLight);
  const shield = add(scene, new THREE.SphereGeometry(1.0, 24, 16), new THREE.MeshBasicMaterial({ color: 0x6fb8ff, transparent: true, opacity: 0, blending: THREE.AdditiveBlending, depthWrite: false, wireframe: true }), [base.x, base.y, base.z]);
  const stars = new THREE.Group(); scene.add(stars);
  for (let i = 0; i < 5; i++) { const s = glow(0xfff0a0, .22); s.position.set(Math.cos(i * 1.257) * .55, 0, Math.sin(i * 1.257) * .55); stars.add(s); }
  stars.visible = false;
  const rock = add(scene, new THREE.IcosahedronGeometry(.75, 1), std(0x7a7078, { flatShading: true, roughness: 1 }), [0, 5.2, -2.6]);
  rock.visible = false;

  const st = {
    scene, camera, shake: 0,
    opp: { group, tip, aura, auraLight, shield, stars, base, auto: true, wandMesh },
    rock,
    tipWorld() { return tip.getWorldPosition(V(0, 0, 0)); },
    makeBolt(color, size = .7) {
      const g = new THREE.Group();
      g.add(glow(color, size)); g.add(glow(0xffffff, size * .35));
      const l = new THREE.PointLight(color, 10, 6); g.add(l);
      scene.add(g);
      return g;
    },
    update(dt, t) {
      torches.forEach((f, i) => f.scale.setScalar(.85 + Math.sin(t * 10 + i * 1.3) * .1));
      if (st.opp.auto) {
        group.position.set(base.x + Math.sin(t * .7) * .25, base.y + Math.sin(t * 1.6) * .08, base.z);
        group.rotation.x = lerp(group.rotation.x, Math.PI * .62, .05);
        group.rotation.z = lerp(group.rotation.z, Math.sin(t * .9) * .12, .05);
        aura.scale.setScalar(lerp(aura.scale.x, .01, .1)); auraLight.intensity = 0;
        shield.material.opacity = lerp(shield.material.opacity, 0, .1); stars.visible = false; rock.visible = false;
      }
      shield.position.copy(group.position); shield.rotation.y = t * .8;
      stars.position.copy(group.position).add(V(0, .75, 0)); stars.rotation.y = t * 4;
      st.shake = Math.max(0, st.shake - dt * 1.6);
      camera.position.set(camBase.x + (Math.random() - .5) * st.shake * .12, camBase.y + (Math.random() - .5) * st.shake * .12, camBase.z);
    },
  };
  return st;
}

// ====================================================================
// The flying pitch (outdoors, seen from just behind your own broom)
// ====================================================================
// A rider on a broom, built around the middle of the body, facing away from the camera (down -Z).
function makeRider(color, hat = 0x241a2e) {
  const g = new THREE.Group();
  add(g, new THREE.CylinderGeometry(.035, .04, 2.0, 8), std(0x7a4a2c, { roughness: .6 }), [0, -.38, -.3], [Math.PI / 2, 0, 0]);
  add(g, new THREE.ConeGeometry(.2, .75, 10), std(0xc9a14a, { roughness: 1 }), [0, -.38, 1.0], [-Math.PI / 2, 0, 0]);
  const cloak = add(g, new THREE.ConeGeometry(.36, 1.0, 10), std(color, { roughness: .85 }), [0, .12, .22], [-.3, 0, 0]);
  add(g, new THREE.SphereGeometry(.16, 12, 10), std(0xe9c9a8, { roughness: .9 }), [0, .68, .02]);
  add(g, new THREE.ConeGeometry(.2, .42, 10), std(hat, { roughness: .9 }), [0, .96, .04], [-.15, 0, 0]);
  add(g, new THREE.CylinderGeometry(.27, .27, .03, 14), std(hat, { roughness: .9 }), [0, .78, .03], [-.15, 0, 0]);
  g.userData = { cloak };
  g.scale.setScalar(.78);
  return g;
}

function pitch({ color = 0xb5332e, rival = 0x3a5bbd } = {}) {
  const scene = new THREE.Scene();
  const SKY = 0x0b1736, HAZE = 0x243c72;                  // a clear, frosty night
  scene.background = new THREE.Color(SKY); scene.fog = new THREE.Fog(HAZE, 60, 230);
  const camera = new THREE.PerspectiveCamera(60, 1, .1, 320);
  const camBase = V(0, 4.6, 2);
  camera.position.copy(camBase); camera.lookAt(0, 4.1, -40); scene.add(camera);
  scene.add(new THREE.HemisphereLight(0xc9d8ff, 0x8ea2d2, 1.55));
  const sun = new THREE.DirectionalLight(0xe4ecff, 1.35); sun.position.set(18, 40, -12); scene.add(sun);   // moonlight

  // fresh snow, scrolled underneath to give the feeling of speed
  const grassTex = canvasTex(64, 256, (g, w, h) => {
    for (let i = 0; i < 4; i++) { g.fillStyle = i % 2 ? '#b7c6e6' : '#c9d6f0'; g.fillRect(0, i * h / 4, w, h / 4); }
    for (let i = 0; i < 500; i++) { g.fillStyle = Math.random() < .5 ? `rgba(255,255,255,${Math.random() * .5})` : `rgba(70,90,150,${Math.random() * .16})`; g.fillRect(Math.random() * w, Math.random() * h, 2, 3); }
  }, 10, 10);
  add(scene, new THREE.PlaneGeometry(600, 400), std(0xffffff, { map: grassTex, roughness: 1 }), [0, 0, -150], [-Math.PI / 2, 0, 0]);
  const STRIDE = 400 / 10;                                  // metres of ground per repeat of the texture

  // far off: hills and the castle, which stay put
  for (const [x, r, c] of [[-120, 60, 0x9fb2dc], [-40, 80, 0xb4c4e8], [70, 70, 0x9fb2dc], [150, 55, 0xb4c4e8]]) add(scene, new THREE.SphereGeometry(r, 18, 10), std(c, { roughness: 1 }), [x, -r * .55, -215]);
  const castle = new THREE.Group(); castle.position.set(-34, 0, -190); scene.add(castle);
  const stone = std(0x3a4064, { roughness: 1 });
  add(castle, new THREE.BoxGeometry(34, 20, 14), stone, [0, 14, 0]);
  for (const [x, hgt] of [[-19, 40], [0, 50], [17, 34], [28, 24]]) { add(castle, new THREE.CylinderGeometry(4, 4.4, hgt, 10), stone, [x, hgt / 2 + 4, 0]); add(castle, new THREE.ConeGeometry(5.2, 12, 10), std(0xdfe8f8, { roughness: 1 }), [x, hgt + 10, 0]); }
  for (const [x, y] of [[-19, 30], [-19, 18], [0, 40], [0, 26], [17, 26], [28, 18], [-8, 16], [8, 12], [-2, 9]]) { const w = glow(0xffc76a, 8, 1); w.material.fog = false; w.position.set(x, y, 7.6); castle.add(w); }   // lit windows

  // things that go past: banner poles along both sides, and clouds
  const movers = [];
  const SPAN = 240;
  for (let i = 0; i < 8; i++) for (const side of [-1, 1]) {
    const g = new THREE.Group();
    add(g, new THREE.CylinderGeometry(.18, .26, 13, 8), std(0x8a6a48, { roughness: .9 }), [0, 6.5, 0]);
    add(g, new THREE.PlaneGeometry(2.6, 4.2), std((i + (side > 0 ? 1 : 0)) % 2 ? color : rival, { roughness: .9, side: THREE.DoubleSide }), [-side * 1.4, 10.2, 0]);
    add(g, new THREE.SphereGeometry(.34, 10, 8), std(0xe8c36a, { metalness: .5, roughness: .4 }), [0, 13.2, 0]);
    g.position.set(side * 13.5, 0, -i * (SPAN / 8)); scene.add(g); movers.push(g);
  }
  // snow-laden pines behind the poles
  const pineM = [std(0x1d5a3e, { flatShading: true, roughness: 1 }), std(0xeef4ff, { flatShading: true, roughness: 1 })];
  for (let i = 0; i < 12; i++) for (const side of [-1, 1]) {
    const g = new THREE.Group(), hgt = rand(7, 13);
    add(g, new THREE.CylinderGeometry(.3, .4, hgt * .2, 6), std(0x4a3320, { roughness: 1 }), [0, hgt * .1, 0]);
    for (let k = 0; k < 4; k++) { const r = hgt * .3 * (1 - k * .2), y = hgt * (.28 + k * .2); add(g, new THREE.ConeGeometry(r, hgt * .36, 8), pineM[0], [0, y, 0]); add(g, new THREE.ConeGeometry(r * .7, hgt * .2, 8), pineM[1], [0, y + hgt * .1, 0]); }
    g.position.set(side * rand(20, 34), 0, -i * (SPAN / 12) - rand(0, 12)); scene.add(g); movers.push(g);
  }
  const clouds = [];
  for (let i = 0; i < 10; i++) {
    const c = glow(0x8ea4dc, rand(26, 46), .28); c.material.blending = THREE.NormalBlending;
    c.position.set(rand(-90, 90), rand(22, 44), -rand(20, 230)); scene.add(c); clouds.push(c);
  }

  const rider = makeRider(color); rider.position.set(0, 4, -3); scene.add(rider);
  const trail = glow(0xfff0b8, .9, .5); trail.position.set(0, -.38, 1.5); rider.add(trail);

  const free = o => { scene.remove(o); o.traverse(m => { if (m.geometry) m.geometry.dispose(); if (m.material && m.material.dispose) m.material.dispose(); }); };
  const st = {
    scene, camera, noWand: true, speed: 0, rider, PLANE: -3, shake: 0,
    free,
    make: {
      ring(col = 0xffd76a, r = 1.15) {
        const g = new THREE.Group();
        const t = add(g, new THREE.TorusGeometry(r, .08, 8, 32), new THREE.MeshBasicMaterial({ color: col }));
        const halo = glow(col, r * 3.2, .22); g.add(halo);
        g.userData = { r, t, halo }; scene.add(g); return g;
      },
      spark() {
        const g = new THREE.Group();
        g.add(glow(0xffe08a, 1.3, .9)); g.add(glow(0xffffff, .5, 1));
        g.userData = { spark: true }; scene.add(g); return g;
      },
      squall() {
        const g = new THREE.Group(), m = std(0x3b3850, { flatShading: true, roughness: 1 });
        for (const [x, y, r] of [[0, 0, .7], [.6, .1, .5], [-.6, -.05, .55], [.15, .4, .5]]) add(g, new THREE.IcosahedronGeometry(r, 1), m, [x, y, 0]);
        g.add(glow(0xb48cff, 2.6, .45));
        const bolt = glow(0xffffff, 1.2, 0); bolt.position.set(0, -.5, .3); g.add(bolt);
        g.userData = { bolt }; scene.add(g); return g;
      },
      comet() {
        const g = new THREE.Group();
        g.add(glow(0xffc23a, 1.5, 1)); g.add(glow(0xffffff, .55, 1));
        const tail = glow(0xffc23a, 2.6, .35); g.add(tail);
        g.userData = { tail }; scene.add(g); return g;
      },
      // three hoops on poles, and the other side's keeper flying across them
      gate(xs, y, r = 1.1) {
        const g = new THREE.Group(), gold = new THREE.MeshBasicMaterial({ color: 0xffd76a });
        const hoops = xs.map((x, i) => {
          const hy = y + (i === 1 ? .7 : 0);
          add(g, new THREE.CylinderGeometry(.07, .09, hy - r, 8), std(0xd9b25c, { metalness: .4, roughness: .5 }), [x, (hy - r) / 2, 0]);
          add(g, new THREE.TorusGeometry(r, .09, 8, 32), gold, [x, hy, 0]);
          return { x, y: hy, r };
        });
        const keeper = makeRider(rival, 0x1a1a22); keeper.rotation.y = Math.PI; keeper.position.set(0, y, .6); g.add(keeper);
        g.userData = { hoops, keeper }; scene.add(g); return g;
      },
    },
    update(dt, t) {
      grassTex.offset.y += st.speed * dt / STRIDE;
      for (const m of movers) { m.position.z += st.speed * dt; if (m.position.z > 12) m.position.z -= SPAN; }
      for (const c of clouds) { c.position.z += st.speed * dt * .25; if (c.position.z > 10) { c.position.z -= 240; c.position.x = rand(-90, 90); } }
      rider.userData.cloak.rotation.z = Math.sin(t * 9) * .06;
      trail.material.opacity = clamp(st.speed / 40, .08, .6);
      st.shake = Math.max(0, st.shake - dt * 1.8);
      const lean = clamp(rider.position.x * .012, -.06, .06);
      camera.position.set(camBase.x + rider.position.x * .12 + (Math.random() - .5) * st.shake * .25, camBase.y + (rider.position.y - 4) * .1 + (Math.random() - .5) * st.shake * .25, camBase.z);
      camera.rotation.z = lerp(camera.rotation.z, -lean, .1);
    },
  };
  return st;
}

// ====================================================================
// Just your hand: no room, a clear background, only the wand you are holding, drawn over a picture
// (Alderwick's shop). The light is the shop's: warm lamps from above, a cooler fill from the window.
// ====================================================================
function hand() {
  const scene = new THREE.Scene();
  const camera = new THREE.PerspectiveCamera(50, 1, .02, 20);
  scene.add(camera);
  scene.add(new THREE.HemisphereLight(0xffe2b0, 0x2a1a10, 1.6));
  const lamp = new THREE.DirectionalLight(0xffd59a, 1.6); lamp.position.set(-1, 3, 1); scene.add(lamp);
  const fill = new THREE.DirectionalLight(0x9fb8ff, .5); fill.position.set(2, 0, 2); scene.add(fill);
  return { scene, camera, update() {} };
}

const STAGES = { classroom, dungeon, hall, pitch, hand };

// How the wand in your hand is moving, on top of following the pointer: a flick when you test it, and
// held straight up, glowing, when it is the one.
const pose = { shown: 1, showTo: 1, flickT: 9, flickAmp: 1, raise: 0, raiseTo: 0, fizzT: 9 };
const flickAngle = t => {          // radians, tip up is positive: a wind-up, a snap down, a settle
  if (t < .09) return .42 * smooth(t / .09);
  if (t < .19) return .42 - .9 * smooth((t - .09) / .1);
  if (t < .6) return -.48 * (1 - smooth((t - .19) / .41)) * Math.cos((t - .19) * 22) * Math.exp(-(t - .19) * 3);
  return 0;
};

// ====================================================================
export const world = {
  THREE, V, stage: null, name: null, castle: null,
  wandColor: 0x6a4428, wandSpark: 0xfff0b8, playerWand: null,

  // The castle by night, behind the title and every other night screen. It is built once and kept;
  // `view` says where the camera should be ('title' square on, 'aside' further off behind a panel).
  night(view = 'aside') {
    if (!renderer) { this.clear(); return; }               // no 3D on this computer: ui.js shows the flat picture instead
    if (this.name === 'castle') { this.stage.view(view); return; }
    this.clear();
    const s = this.castle || (this.castle = buildCastle(renderer, { view }));
    s.enter(view);
    this.stage = s; this.name = 'castle';
    canvas.style.opacity = 1;
    this.resize();
  },
  set(name, opts) {
    this.clear();
    const s = STAGES[name](opts);
    // deck the room for the Yuletide Ball (garlands, trees, snow), and keep its lights twinkling
    const festive = dress(name, s);
    if (festive) { const own = s.update.bind(s); s.update = (dt, t) => { own(dt, t); festive(dt, t); }; }
    this.stage = s; this.name = name;
    this.holdWand(this.wandColor, this.wandSpark);
    canvas.style.opacity = 1;
    this.resize();
    return s;
  },
  // Put a wand of this wood and spark in your hand (the fitting hands you a different one each try).
  holdWand(color, spark) {
    const s = this.stage;
    if (!s) return;
    if (this.playerWand) s.camera.remove(this.playerWand);
    const w = this.playerWand = makeWandMesh(.5, color, spark);
    w.position.set(.23, -.26, -.46);
    // the glow that runs up the wand when it is the one
    const aura = glow(spark, .1, 0); aura.position.set(0, 0, -.27); w.add(aura);
    const bloom = glow(spark, .2, 0); bloom.position.set(0, 0, -.5); w.add(bloom);
    w.userData.aura = aura; w.userData.bloom = bloom;
    w.userData.shaft.material.emissive = new THREE.Color(spark);
    w.userData.shaft.material.emissiveIntensity = 0;
    s.camera.add(w);
    Object.assign(pose, { shown: 1, showTo: 1, flickT: 9, fizzT: 9, raise: 0, raiseTo: 0 });
  },
  // The wand comes into your hand from below the screen (show) or is put down (hide).
  showWand(on = true, at = null) { pose.showTo = on ? 1 : 0; if (at !== null) pose.shown = at; },
  // A quick flick of the wrist; fizz: the tip sputters, as a wrong wand does.
  flickWand(amp = 1, fizz = false) { pose.flickT = 0; pose.flickAmp = amp; if (fizz) pose.fizzT = 0; },
  // Held straight up, glowing (the wand that chose you), or back to pointing.
  raiseWand(on = true) { pose.raiseTo = on ? 1 : 0; },
  // where the tip of the wand in your hand is on screen
  wandTip() {
    const w = this.playerWand;
    if (!w || !this.stage) return null;
    w.updateWorldMatrix(true, false);
    return this.project(V(0, 0, -w.userData.len).applyMatrix4(w.matrixWorld));
  },
  clear() {
    tweens.length = 0;
    if (this.stage && this.stage === this.castle) this.stage.leave();
    else if (this.stage) {
      this.stage.scene.traverse(o => {
        if (o.geometry) o.geometry.dispose();
        const m = o.material;
        if (m && m.map && m.map !== glowTex) m.map.dispose();
        if (m && m.dispose) m.dispose();
      });
    }
    this.stage = null; this.name = null; this.playerWand = null;
    canvas.style.opacity = 0;
    if (renderer) renderer.clear();
  },
  resize() {
    if (renderer) renderer.setSize(innerWidth, innerHeight, false);
    if (this.stage) { this.stage.camera.aspect = innerWidth / innerHeight; this.stage.camera.updateProjectionMatrix(); if (this.stage.resize) this.stage.resize(innerWidth, innerHeight); }
  },
  // world position -> screen pixels
  project(v) {
    if (!this.stage) return { x: innerWidth / 2, y: innerHeight / 2 };
    const p = v.clone().project(this.stage.camera);
    return { x: (p.x * .5 + .5) * innerWidth, y: (-p.y * .5 + .5) * innerHeight };
  },
  // screen (0..1) -> where that ray crosses the vertical plane z = planeZ
  pointOnPlaneZ(nx, ny, planeZ) {
    const cam = this.stage.camera;
    const p = V(nx * 2 - 1, -(ny * 2 - 1), .5).unproject(cam);
    const dir = p.sub(cam.position).normalize();
    const k = (planeZ - cam.position.z) / dir.z;
    return cam.position.clone().add(dir.multiplyScalar(k));
  },
  render(dt, t, w) {
    for (let i = tweens.length - 1; i >= 0; i--) {
      const tw = tweens[i]; tw.t += dt;
      const k = clamp(tw.t / tw.dur, 0, 1);
      tw.fn(tw.ease(k));
      if (k >= 1) { tweens.splice(i, 1); tw.res(); }
    }
    const s = this.stage;
    if (!s) return;
    s.update(dt, t);
    if (this.playerWand) {
      // aim the wand in your hand at wherever the tip is pointing on screen
      const cam = s.camera, half = Math.tan(cam.fov * Math.PI / 360);
      const aim = V((w.x * 2 - 1) * half * cam.aspect * 4, -(w.y * 2 - 1) * half * 4, -4).sub(this.playerWand.position).normalize();
      const q = new THREE.Quaternion().setFromUnitVectors(V(0, 0, -1), aim);
      const pw = this.playerWand, u = pw.userData;
      // straight up, glowing, trembling a little with what is pouring through it
      pose.raise += (pose.raiseTo - pose.raise) * Math.min(1, dt * 3.2);
      pose.shown += (pose.showTo - pose.shown) * Math.min(1, dt * 5);
      const r = smooth(clamp(pose.raise, 0, 1));
      if (r > .001) {
        const up = new THREE.Quaternion().setFromUnitVectors(V(0, 0, -1), V(-.08 + Math.sin(t * 9) * .012, 1, -.55 + Math.cos(t * 11) * .012).normalize());
        q.slerp(up, r);
      }
      pose.flickT += dt;
      if (pose.flickT < .6) q.multiply(new THREE.Quaternion().setFromAxisAngle(V(1, 0, 0), flickAngle(pose.flickT) * pose.flickAmp));
      pw.quaternion.slerp(q, pose.flickT < .6 ? .6 : .3);
      pw.position.set(lerp(.23, .13, r), lerp(-.26, -.36, r) - (1 - pose.shown) * .5, lerp(-.46, -.62, r));
      pw.visible = w.visible && !s.noWand && pose.shown > .02;
      // the tip: a steady twinkle; a sputter for a wrong wand; a blaze for the right one
      pose.fizzT += dt;
      const fizz = pose.fizzT < 1.1 ? (Math.random() < .5 ? .3 : .02) * (1 - pose.fizzT / 1.1) : 0;
      u.spark.scale.setScalar(.13 + Math.sin(t * 7) * .015 + fizz + r * (.1 + Math.sin(t * 13) * .025));
      if (u.aura) {
        u.aura.material.opacity = r * (.5 + Math.sin(t * 5) * .1); u.aura.scale.set(.07 + Math.sin(t * 6) * .008, .58, 1);
        u.bloom.material.opacity = r * .7; u.bloom.scale.setScalar(.24 + Math.sin(t * 3) * .03);
        u.shaft.material.emissiveIntensity = r * .22;
      }
    }
    if (s.draw) s.draw(); else if (renderer) renderer.render(s.scene, s.camera);
  },
};
