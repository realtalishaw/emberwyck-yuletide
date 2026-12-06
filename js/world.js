// The first-person 3D rooms: Charms classroom, Potions dungeon, duelling hall — and the flying pitch outdoors.
// Everything is built from simple shapes in code — no model files to load.
import * as THREE from 'three';
import { rand, lerp, clamp } from './core.js';
import { dress } from './winter.js';
import { buildCastle } from './castle3d.js';
import { charmsRoom } from './plate.js';
import { potionsRoom } from './potions-plate.js';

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
// `style` makes it one of Mr. Alderwick's: the same profile, carving and metal as the wand in its box (blender/
// wandbox.py), so the wand in your hand is the one that chose you. Without it, a plain wand (a duelling rival's).
export const WAND_STYLE = {
  Hawthorn: { carve: 'spiral', metal: 'gold', contrast: 1.0 },
  'Silver Birch': { carve: 'rings', metal: 'gold', contrast: .55 },
  Applewood: { carve: 'twist', metal: 'gold', contrast: .7 },
  Ebony: { carve: 'facets', metal: 'silver', contrast: .7 },
};
// the box wand's profile: (distance from the pommel, radius), 3.2 long
const WAND_L = 3.2, WAND_KEYS = [[0, .098], [.06, .106], [.12, .097], [.16, .072], [.2, .07], [.235, .094], [.27, .094], [.3, .077],
  [.335, .084], [.56, .091], [.8, .086], [.835, .078], [.865, .095], [.9, .095], [.93, .074], [.98, .07], [1.08, .066], [WAND_L, .025]];
function wandRadius(x, carve) {
  let r = WAND_KEYS[WAND_KEYS.length - 1][1];
  for (let i = 1; i < WAND_KEYS.length; i++) {
    const [x0, r0] = WAND_KEYS[i - 1], [x1, r1] = WAND_KEYS[i];
    if (x <= x1) { let t = (x - x0) / (x1 - x0); t = x1 === WAND_L ? Math.pow(t, 1.1) : smooth(t); r = r0 + (r1 - r0) * t; break; }
  }
  if (carve === 'rings') for (const c of [.42, .57, .72]) r += .008 * Math.exp(-(((x - c) / .009) ** 2));
  const c0 = .055, c1 = .03;
  if (x < c0) r *= Math.sqrt(Math.max(0, 1 - ((c0 - x) / c0) ** 2));
  if (x > WAND_L - c1) r *= Math.sqrt(Math.max(0, 1 - ((x - (WAND_L - c1)) / c1) ** 2));
  return r;
}
function wandCut(x, th, carve) {
  if (!(x > .345 && x < .79)) return 0;
  const win = Math.min(1, (x - .345) / .03, (.79 - x) / .03);
  if (carve === 'spiral') return .011 * win * Math.max(0, Math.cos(3 * th - x * 2 * Math.PI / .16)) ** 8;
  if (carve === 'twist') return .014 * win * (.5 + .5 * Math.cos(2 * th - x * 2 * Math.PI / .3)) ** 2;
  if (carve === 'facets') { const r = wandRadius(x), a = (th % (Math.PI / 4)) - Math.PI / 8; return win * r * (1 - Math.cos(Math.PI / 8) / Math.max(.5, Math.cos(a))); }
  return 0;
}
// swept along -Z: z = -x / WAND_L * len, radius scaled the same way
function wandGeometry(len, thick, carve, x0 = 0, x1 = WAND_L, radius = x => wandRadius(x, carve) - 0, cut = true) {
  const seg = carve === 'facets' ? 40 : 36, steps = 150, k = len / WAND_L, pos = [], uv = [], idx = [];
  for (let i = 0; i <= steps; i++) {
    const u = i / steps, x = x0 + (x1 - x0) * (x1 - x0 > 1 ? Math.pow(u, 1.6) : u);
    for (let j = 0; j <= seg; j++) {
      const th = j / seg * Math.PI * 2, r = Math.max(0, radius(x) - (cut ? wandCut(x, th, carve) : 0)) * k * thick;
      pos.push(r * Math.cos(th), r * Math.sin(th), -x * k); uv.push(j / seg, x / WAND_L);
    }
  }
  for (let i = 0; i < steps; i++) for (let j = 0; j < seg; j++) {
    const a = i * (seg + 1) + j, b = a + seg + 1;
    idx.push(a, a + 1, b, a + 1, b + 1, b);
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  g.setIndex(idx); g.computeVertexNormals();
  return g;
}
const grainTex = contrast => canvasTex(64, 512, (g, w, h) => {
  g.fillStyle = '#c8c8c8'; g.fillRect(0, 0, w, h);
  for (let i = 0; i < 70; i++) {
    const x = Math.random() * w, v = Math.random() < .5 ? 0 : 255;
    g.fillStyle = `rgba(${v},${v},${v},${(.05 + Math.random() * .14) * contrast})`;
    g.fillRect(x, 0, 1 + Math.random() * 3, h);
  }
  for (let i = 0; i < 26; i++) { g.fillStyle = `rgba(0,0,0,${.12 * contrast})`; g.fillRect(0, Math.random() * h, w, 1); }
});
export function makeWandMesh(len = .5, color = 0x6a4428, tip = 0xfff0b8, thick = 1, style = null) {
  const g = new THREE.Group();
  let shaft;
  if (style) {
    const sty = WAND_STYLE[style] || WAND_STYLE.Hawthorn;
    const woodM = new THREE.MeshPhysicalMaterial({ color, map: grainTex(sty.contrast), roughness: .42, clearcoat: .45, clearcoatRoughness: .2 });
    const metalM = std(sty.metal === 'silver' ? 0xc9ccd4 : 0xd9b25c, { metalness: .85, roughness: .28 });
    shaft = new THREE.Mesh(wandGeometry(len, thick, sty.carve), woodM); g.add(shaft);
    // the metal band at the head of the grip, and the cap on the pommel
    const band = x => .078 + .006 * Math.exp(-(((x - 1.012) / .006) ** 2)) + .006 * Math.exp(-(((x - 1.088) / .006) ** 2));
    g.add(new THREE.Mesh(wandGeometry(len, thick, sty.carve, 1.0, 1.1, band, false), metalM));
    g.add(new THREE.Mesh(wandGeometry(len, thick, sty.carve, -.006, .03, x => .06 * Math.sqrt(Math.max(0, 1 - ((.03 - x) / .036) ** 2)) + .004, false), metalM));
  } else {
    shaft = add(g, new THREE.CylinderGeometry(len * .012 * thick, len * .028 * thick, len, 10), std(color, { roughness: .5 }), [0, 0, -len / 2], [-Math.PI / 2, 0, 0]);
    const dark = new THREE.Color(color).multiplyScalar(.55);
    add(g, new THREE.CylinderGeometry(len * .034 * thick, len * .038 * thick, len * .26, 10), std(dark, { roughness: .45 }), [0, 0, -len * .13], [-Math.PI / 2, 0, 0]);
    add(g, new THREE.TorusGeometry(len * .037 * thick, len * .008 * thick, 6, 14), std(0xd9b25c, { metalness: .6, roughness: .35 }), [0, 0, -len * .27]);
    add(g, new THREE.SphereGeometry(len * .04 * thick, 10, 8), std(dark, { roughness: .45 }), [0, 0, 0]);
  }
  const spark = glow(tip, len * .28, .9); spark.position.set(0, 0, -len); g.add(spark);
  g.userData = { shaft, spark, len };
  return g;
}
// '11½' inches → metres of wand in your hand (an 11½-inch wand is drawn .5 long)
export function wandLen(inches) {
  if (!inches) return .5;
  const s = String(inches), n = parseFloat(s) || 11.5;
  const frac = s.includes('½') ? .5 : s.includes('¼') ? .25 : s.includes('¾') ? .75 : 0;
  return clamp(.5 * (n + frac) / 11.5, .4, .62);
}

// ====================================================================
// Charms classroom: rendered in Blender (plate.js lays the picture and its live parts behind the 3D), so this
// stage draws only what moves in front of it: the feather (which a Driftaloft charm lets you steer with your
// wand) and the wand in your hand. Its camera is the Blender camera's, fitted to however the picture is cropped.
// ====================================================================
const featherTex = () => canvasTex(96, 320, (g, w, h) => {
  const cx = w / 2;
  g.clearRect(0, 0, w, h);
  g.save();
  g.beginPath(); g.moveTo(cx, h * .985);
  g.bezierCurveTo(cx - w * .5, h * .78, cx - w * .4, h * .2, cx + 2, h * .015);
  g.bezierCurveTo(cx + w * .34, h * .26, cx + w * .46, h * .74, cx, h * .985); g.closePath(); g.clip();
  const gr = g.createLinearGradient(0, 0, 0, h); gr.addColorStop(0, '#fffdf8'); gr.addColorStop(.75, '#f1ece2'); gr.addColorStop(1, '#ddd5c8');
  g.fillStyle = gr; g.fillRect(0, 0, w, h);
  g.lineWidth = 1;
  for (let y = h * .03; y < h; y += 3.2) {
    g.strokeStyle = `rgba(140,128,112,${.16 + Math.random() * .2})`;
    g.beginPath(); g.moveTo(cx, y); g.quadraticCurveTo(cx - w * .18, y + 7, cx - w * .52, y + 26); g.moveTo(cx, y); g.quadraticCurveTo(cx + w * .18, y + 7, cx + w * .52, y + 26); g.stroke();
  }
  g.globalCompositeOperation = 'destination-out'; g.lineWidth = 2.2;
  for (const [y, sd] of [[.32, -1], [.55, 1], [.7, -1]]) { g.beginPath(); g.moveTo(cx + sd * 4, h * y); g.lineTo(cx + sd * w * .55, h * y + 30); g.stroke(); }
  g.restore();
  g.globalCompositeOperation = 'source-over';
  for (let i = 0; i < 60; i++) { const y = h * (.82 + Math.random() * .16); g.strokeStyle = 'rgba(250,247,240,.55)'; g.beginPath(); g.moveTo(cx, y); g.lineTo(cx + (Math.random() - .5) * w * .7, y - Math.random() * 18); g.stroke(); }
  g.strokeStyle = '#d7cdb9'; g.lineWidth = 2.6; g.beginPath(); g.moveTo(cx, h); g.quadraticCurveTo(cx + 1.5, h * .5, cx + 2, h * .03); g.stroke();
});
const blobTex = () => canvasTex(64, 64, g => {
  const gr = g.createRadialGradient(32, 32, 0, 32, 32, 32);
  gr.addColorStop(0, 'rgba(0,0,0,.55)'); gr.addColorStop(.6, 'rgba(0,0,0,.18)'); gr.addColorStop(1, 'rgba(0,0,0,0)');
  g.fillStyle = gr; g.fillRect(0, 0, 64, 64);
});

function classroom() {
  const scene = new THREE.Scene();                         // no background: the rendered room shows through
  const camera = new THREE.PerspectiveCamera(58, 1, .05, 80);
  camera.position.set(0, 1.6, 1.4); camera.lookAt(0, 1.38, -5); scene.add(camera);
  scene.add(new THREE.HemisphereLight(0xffdcb4, 0x3a2414, 1.25));
  const key = new THREE.DirectionalLight(0xffc890, .9); key.position.set(-2.5, 3.2, 1.6); scene.add(key);
  const fireLight = new THREE.PointLight(0xff8a3a, 0, 4); fireLight.position.set(.85, 1.35, -.58); scene.add(fireLight);
  const lum = new THREE.PointLight(0xfff2c8, 0, 8); lum.position.set(0, 1.9, .2); scene.add(lum);
  const room = charmsRoom();

  // the feather, and its soft shadow on the desk
  const REST = V(-.85, .935, -.55), DESK = .921;
  const feather = new THREE.Group(); feather.position.copy(REST); feather.rotation.set(0, .7, 0); scene.add(feather);
  const fg = new THREE.PlaneGeometry(.1, .34, 1, 10);
  { const p = fg.attributes.position; for (let i = 0; i < p.count; i++) p.setZ(i, .012 * Math.sin((p.getY(i) / .34 + .5) * Math.PI)); fg.computeVertexNormals(); }
  const fm = add(feather, fg, new THREE.MeshStandardMaterial({ map: featherTex(), transparent: true, alphaTest: .04, side: THREE.DoubleSide, roughness: .85, emissive: 0x2a241c }), [0, 0, 0], [-Math.PI / 2, 0, 0]);
  const shadow = add(scene, new THREE.PlaneGeometry(.2, .42), new THREE.MeshBasicMaterial({ map: blobTex(), transparent: true, depthWrite: false }), [REST.x, DESK + .001, REST.z], [-Math.PI / 2, 0, .7]);

  const F = { float: 0, steer: false, vel: V(0, 0, 0), spin: 0, trailT: 0 };
  const chest = new THREE.Object3D(); chest.position.set(0, .92, -.62); scene.add(chest);
  const brazier = new THREE.Object3D(); brazier.position.set(.85, .92, -.58); scene.add(brazier);

  const st = {
    scene, camera, room, ready: room.ready,
    anchors: { feather, chest, brazier },
    fire: 0,
    onFeather: null,                                       // (x, y) on screen, a few times a second while it flies
    get flying() { return F.float > 0; },
    get landed() { return F.float <= 0 && feather.position.distanceTo(REST) < .02; },
    resize(w, h) {
      // see exactly the part of the picture that 'cover' shows: the still is 1920 x 1080 at 58 degrees
      const k = Math.max(w / 1920, h / 1080);
      camera.fov = 2 * Math.atan(Math.tan(29 * Math.PI / 180) * (h / k) / 1080) * 180 / Math.PI;
      camera.aspect = w / h; camera.updateProjectionMatrix();
      room.place();
    },
    update(dt, t, w) {
      room.update(dt);
      fireLight.intensity = lerp(fireLight.intensity, [0, 2, 3, 4.2, 5.5][Math.round(room.fireShown)] || 0, .1) * (1 + Math.sin(t * 13) * .05);
      const p = feather.position;
      if (F.float > 0) {
        F.float -= dt;
        let target;
        if (F.steer && w && w.visible) {
          target = world.pointOnPlaneZ(w.x, w.y, -.55);
          target.x = clamp(target.x, -1.7, 1.7); target.y = clamp(target.y, 1.0, 2.5); target.z = -.55;
        } else target = V(REST.x + Math.sin(t * .9) * .35, 1.55 + Math.sin(t * 1.7) * .12, -.55);
        F.vel.add(target.clone().sub(p).multiplyScalar(16 * dt)).multiplyScalar(Math.exp(-5.5 * dt));
        p.addScaledVector(F.vel, dt);
        F.spin += dt * (1.2 + F.vel.length() * 3);
        feather.rotation.set(1.05 + Math.sin(t * 2.6) * .25 - F.vel.y * .4, .7 + Math.sin(F.spin) * .5, Math.sin(t * 3.4) * .3 - F.vel.x * .5);
        F.trailT += dt;
        if (st.onFeather && F.trailT > .06) { F.trailT = 0; const s = world.project(p); st.onFeather(s.x, s.y, F.vel.length()); }
      } else {
        // the charm has worn off: it sways down like a real feather, back to its place on the desk
        const d = REST.clone().sub(p), far = d.length();
        F.vel.multiplyScalar(Math.exp(-3 * dt));
        F.vel.x += (d.x * 2.2 + Math.sin(t * 2.4) * far * 1.6) * dt; F.vel.z += d.z * 2.2 * dt;
        F.vel.y = Math.max(-.45, Math.min(F.vel.y + d.y * 3 * dt, .2));
        p.addScaledVector(F.vel, dt);
        if (p.y < REST.y) { p.y = REST.y; F.vel.set(0, 0, 0); }
        if (far < .03) { p.lerp(REST, .2); F.vel.multiplyScalar(.5); }
        const k = clamp(far * 3, 0, 1);
        feather.rotation.x = lerp(0, 1.05 + Math.sin(t * 2.6) * .25, k);
        feather.rotation.y = lerp(feather.rotation.y, .7, .08);
        feather.rotation.z = lerp(0, Math.sin(t * 2.4) * .45, k);
      }
      const hgt = Math.max(0, p.y - REST.y);
      shadow.position.set(p.x + hgt * .1, DESK + .001, p.z);
      shadow.material.opacity = clamp(1 - hgt * 1.4, 0, 1);
      shadow.scale.setScalar(1 + hgt * 1.2);
      fm.material.emissiveIntensity = 1 + lum.intensity * .02;
    },
    act: {
      candelume() { room.flash(); tween(.35, k => { lum.intensity = 9 * k; }).then(() => tween(3.2, k => { lum.intensity = 9 * (1 - k); })); },
      // the feather rises and, while the charm holds, follows the wand (steer: false = it just drifts about)
      driftaloft(sec = 6, steer = true) { F.float = sec; F.steer = steer; F.vel.y += 1.2; },
      ribbonundo() { room.openChest(); },
      hearthflare() { st.fire = Math.min(4, st.fire + 1); room.setFire(st.fire); },
      thawsplash() { const was = st.fire; st.fire = 0; room.setFire(0); room.setBlaze(false); if (was) setTimeout(() => room.steam(room.N?.brazier[0] || .7, room.N?.brazier[1] || .66), 250); },
      blaze(on) { room.setBlaze(on); },
    },
    dispose() { room.dispose(); },
  };
  return st;
}

// ====================================================================
// Potions dungeon: rendered in Blender (potions-plate.js lays the picture and its live parts behind the 3D), so
// this stage draws only what the player handles: the ingredient bottles, the spoon, the brew in the cauldron and
// the drops that fall into it. Its camera is the Blender camera's, fitted to however the picture is cropped.
// If the picture cannot be had, the old room built here from simple shapes is shown instead (st.plated is false).
// ====================================================================
let potionEnv = null;                                     // reflections for the glass: candlelight one side, the moonlit window behind
function potionsEnv() {
  if (potionEnv || !renderer) return potionEnv;
  const sc = new THREE.Scene();
  sc.add(new THREE.Mesh(new THREE.SphereGeometry(10, 16, 12), new THREE.MeshBasicMaterial({ color: 0x0d0a08, side: THREE.BackSide })));
  const panel = (color, w, h, pos) => { const m = add(sc, new THREE.PlaneGeometry(w, h), new THREE.MeshBasicMaterial({ color, side: THREE.DoubleSide }), pos); m.lookAt(0, 0, 0); };
  panel(0x9fb8ff, 5, 1.6, [0, 3, -7]);                    // the high window
  panel(0xffb46a, 2.4, 2.4, [-6, 2, 3]);                  // candles, left
  panel(0xff9a50, 1.6, 1.6, [6, 1, 2]);                   // candles, right
  panel(0x3a2a1c, 12, 4, [0, -6, 0]);                     // the bench
  const pm = new THREE.PMREMGenerator(renderer);
  potionEnv = pm.fromScene(sc, .02).texture; pm.dispose();
  return potionEnv;
}
const labelTex = (color, i) => canvasTex(128, 96, (g, w, h) => {
  g.fillStyle = '#d9c39a'; g.fillRect(0, 0, w, h);
  for (let n = 0; n < 500; n++) { g.fillStyle = `rgba(90,60,30,${Math.random() * .08})`; g.fillRect(Math.random() * w, Math.random() * h, 2, 2); }
  g.strokeStyle = '#6b4a2a'; g.lineWidth = 3; g.strokeRect(6, 6, w - 12, h - 12);
  g.fillStyle = '#' + new THREE.Color(color).getHexString(); g.fillRect(6, h - 26, w - 12, 12);
  g.strokeStyle = 'rgba(40,26,14,.8)'; g.lineWidth = 2.2; g.lineCap = 'round';
  for (let r = 0; r < 2; r++) {                           // a line of handwriting, of a sort: loops and strokes
    g.beginPath(); let x = 18; const y = 30 + r * 20;
    g.moveTo(x, y);
    while (x < w - 22 - r * 26) { const s = 5 + Math.random() * 6; g.quadraticCurveTo(x + s / 2, y - 9 - Math.random() * 5, x + s, y + Math.random() * 2); x += s; }
    g.stroke();
  }
  g.fillStyle = '#6b4a2a'; g.beginPath(); g.arc(w - 20, 32, 5 + (i % 3), 0, 6.3); g.fill();
}, 1, 1);
// four shapes of bottle, each about .28 tall, standing on y = 0: a flask, an apothecary jar, a square bottle, a gourd
const BOTTLES = [
  { glass: [[0, 0], [.07, 0], [.088, .02], [.095, .08], [.085, .14], [.05, .175], [.03, .2], [.027, .245], [.034, .255], [0, .255]], fill: .125, neck: .245, label: [.09, .06, .097] },
  { glass: [[0, 0], [.068, 0], [.075, .015], [.075, .19], [.06, .21], [.045, .215], [.045, .235], [.055, .245], [0, .245]], fill: .16, neck: .235, label: [.1, .1, .078] },
  { glass: [[0, 0], [.072, 0], [.076, .01], [.076, .17], [.05, .2], [.028, .215], [.026, .26], [.033, .27], [0, .27]], fill: .15, neck: .26, label: [.09, .1, .056], sides: 4 },
  { glass: [[0, 0], [.06, 0], [.08, .04], [.078, .08], [.05, .11], [.06, .15], [.06, .18], [.035, .21], [.024, .24], [.03, .25], [0, .25]], fill: .14, neck: .24, label: [.165, .03, .063] },
];

function dungeon({ ingredients = [] } = {}) {
  const scene = new THREE.Scene();
  const camera = new THREE.PerspectiveCamera(55, 1, .05, 60);
  camera.position.set(0, 1.9, 1.0); camera.lookAt(0, 1.15, -1.2); scene.add(camera);
  const plate = renderer ? potionsRoom() : null;
  const live = new Set([camera]);                         // what is drawn over the picture; everything else is the old room
  const keep = o => { live.add(o); return o; };

  // ---------- the old room (shown only if the picture is missing) ----------
  const old = new THREE.Group(); scene.add(old);
  room(old, { w: 8, h: 4.2, d: 7, zc: -.4, wall: [62, 84, 76], floor: stoneTex(4, 4, [52, 58, 56]) });
  old.add(new THREE.HemisphereLight(0x8fd0bf, 0x1a120c, 1.0));
  const torchL = new THREE.PointLight(0x7fffd0, 16, 9); torchL.position.set(-2.6, 2.8, -1.6); old.add(torchL);
  const torchR = new THREE.PointLight(0xffc880, 16, 9); torchR.position.set(2.6, 2.8, -1.6); old.add(torchR);
  const oldKey = new THREE.PointLight(0xfff0d0, 14, 7); oldKey.position.set(0, 2.9, .4); old.add(oldKey);
  add(old, new THREE.BoxGeometry(3.8, .1, 2.0), std(0xffffff, { map: woodTex(4, 2, [84, 56, 36]) }), [0, .8, -.9]);
  add(old, new THREE.BoxGeometry(3.3, .06, .34), std(0xffffff, { map: woodTex(4, 1, [70, 46, 30]) }), [0, 1.69, -2.0]);
  for (const x of [-1.55, 1.55]) add(old, new THREE.BoxGeometry(.08, .86, .3), std(0x3a2618), [x, 1.26, -2.0]);
  add(old, new THREE.BoxGeometry(3.0, .06, .5), std(0xffffff, { map: woodTex(4, 1, [70, 46, 30]) }), [0, 2.07, -2.5]);   // the high shelf
  const C = V(0, .85, -.75);
  const profile = [[0, .06], [.2, .06], [.34, .16], [.4, .3], [.37, .43], [.33, .47], [.36, .5]].map(p => new THREE.Vector2(p[0], p[1]));
  const oldPot = new THREE.Group(); oldPot.position.copy(C); old.add(oldPot);
  const iron = std(0x1d1c22, { metalness: .65, roughness: .45, side: THREE.DoubleSide });
  add(oldPot, new THREE.LatheGeometry(profile, 28), iron);
  add(oldPot, new THREE.TorusGeometry(.355, .022, 8, 28), iron, [0, .5, 0], [Math.PI / 2, 0, 0]);
  for (let i = 0; i < 3; i++) { const a = i * 2.094 + .5; add(oldPot, new THREE.CylinderGeometry(.03, .02, .1, 6), iron, [Math.cos(a) * .22, .03, Math.sin(a) * .22]); }
  const oldFlames = [];
  for (let i = 0; i < 4; i++) { const a = i * 1.571 + .4; const f = glow(i % 2 ? 0xffc04a : 0xff7a2a, .01); f.position.set(Math.cos(a) * .2, .06, Math.sin(a) * .2 + .08); oldPot.add(f); oldFlames.push(f); }

  // ---------- light for the live things, matched to the picture: warm candlelight in front, the cold window behind ----------
  const lit = keep(new THREE.Group()); scene.add(lit);
  lit.add(new THREE.HemisphereLight(0xffc8a0, 0x140e0a, .55));
  const key = new THREE.DirectionalLight(0xffb27a, 1.5); key.position.set(-2.2, 3.2, 1.8); lit.add(key);
  const rim = new THREE.DirectionalLight(0x9db6ff, 2.2); rim.position.set(.4, 2.8, -5); lit.add(rim);
  for (const [x, y, z] of [[-1.6, 1.2, -1.62], [1.27, 1.15, -1.62]]) { const c = new THREE.PointLight(0xffa860, .9, 3, 2); c.position.set(x, y, z); lit.add(c); }

  // ---------- the cauldron: the picture's, with an invisible twin so it hides what goes down into it ----------
  const cauldron = keep(new THREE.Group()); cauldron.position.copy(C); scene.add(cauldron);
  const hider = add(cauldron, new THREE.LatheGeometry(profile.concat([new THREE.Vector2(.385, .53), new THREE.Vector2(.345, .54)]), 48), new THREE.MeshBasicMaterial({ colorWrite: false, side: THREE.DoubleSide }));
  hider.renderOrder = -1;
  // the brew: a disc that fits inside the rim, a slow swirl on it, bubbles when it is on the boil
  const swirl = canvasTex(256, 256, (g, w, h) => {
    const gr = g.createRadialGradient(w / 2, h / 2, 0, w / 2, h / 2, w / 2);
    gr.addColorStop(0, '#d6d6d6'); gr.addColorStop(.7, '#b4b4b4'); gr.addColorStop(.93, '#5e5e5e'); gr.addColorStop(1, '#202020');
    g.fillStyle = gr; g.fillRect(0, 0, w, h);
    g.translate(w / 2, h / 2); g.lineCap = 'round';
    for (let i = 0; i < 26; i++) {
      const r0 = 10 + Math.random() * 90, a0 = Math.random() * 6.3;
      g.strokeStyle = `rgba(255,255,255,${.12 + Math.random() * .2})`; g.lineWidth = 2 + Math.random() * 5;
      g.beginPath(); g.arc(0, 0, r0, a0, a0 + .6 + Math.random() * 1.6); g.stroke();
    }
  }, 1, 1);
  swirl.wrapS = swirl.wrapT = THREE.ClampToEdgeWrapping;
  const liquidMat = new THREE.MeshStandardMaterial({ color: 0x33403f, emissive: 0x33403f, emissiveIntensity: .55, emissiveMap: swirl, map: swirl, roughness: .18, metalness: 0 });
  const liquid = add(cauldron, new THREE.CircleGeometry(.362, 48), liquidMat, [0, .42, 0], [-Math.PI / 2, 0, 0]);
  const liquidGlow = new THREE.PointLight(0x33403f, 3, 3); liquidGlow.position.set(0, .7, 0); cauldron.add(liquidGlow);
  const target = new THREE.Color(0x33403f);
  const fireLight = new THREE.PointLight(0xff8a3a, 0, 5); fireLight.position.set(0, .1, .3); cauldron.add(fireLight);
  const bubbles = [];
  const bubbleMat = new THREE.MeshStandardMaterial({ color: 0x33403f, emissive: 0x33403f, emissiveIntensity: .8, roughness: .1, transparent: true, opacity: .85 });
  for (let i = 0; i < 14; i++) {
    const b = add(cauldron, new THREE.SphereGeometry(.02, 10, 8), bubbleMat, [0, .42, 0]);
    b.visible = false; bubbles.push({ b, t: Math.random(), a: Math.random() * 6.28, r: Math.random() * .29, s: rand(.6, 1.4) });
  }

  // ---------- the ingredient bottles: glass, the ingredient inside, a label, a cork or a red wax seal ----------
  const env = potionsEnv();
  const n = ingredients.length;
  const slotX = i => -1.25 + i * (2.5 / Math.max(1, n - 1));
  const highShelf = ingredients.map((_, i) => V(slotX(i), 2.1, -2.72));
  const blob = blobTex();
  const bottles = ingredients.map((ing, i) => {
    const g = keep(new THREE.Group());
    const home = V(slotX(i), 1.72, -2.0);
    g.position.copy(home);
    const B = BOTTLES[i % BOTTLES.length], sides = B.sides || 28;
    const pts = B.glass.map(p => new THREE.Vector2(p[0], p[1]));
    const glassM = new THREE.MeshPhysicalMaterial({ color: 0xe8f4ff, transparent: true, opacity: .26, roughness: .06, metalness: 0, clearcoat: 1, clearcoatRoughness: .05, envMap: env, envMapIntensity: 1.6, depthWrite: false, side: THREE.DoubleSide });
    const juice = new THREE.MeshPhysicalMaterial({ color: ing.color, emissive: ing.color, emissiveIntensity: .35, roughness: .25, clearcoat: .6, envMap: env, envMapIntensity: .6 });
    const shell = add(g, new THREE.LatheGeometry(pts, sides), glassM, [0, 0, 0], [0, sides === 4 ? Math.PI / 4 : 0, 0]); shell.renderOrder = 2;
    const inner = [];                                     // the glass's profile, a little inside it, up to the fill line
    for (let j = 0; j < pts.length; j++) {
      const p = pts[j];
      if (p.y <= B.fill) { inner.push(new THREE.Vector2(Math.max(0, p.x - .007), p.y + .005)); continue; }
      const q = pts[j - 1], u = (B.fill - q.y) / (p.y - q.y);
      inner.push(new THREE.Vector2(Math.max(0, lerp(q.x, p.x, u) - .007), B.fill), new THREE.Vector2(0, B.fill));
      break;
    }
    add(g, new THREE.LatheGeometry(inner, sides), juice, [0, 0, 0], [0, sides === 4 ? Math.PI / 4 : 0, 0]);
    const seal = i % 3 === 1;                             // every third one sealed in red wax, for Yuletide; the rest corked
    const top = new THREE.Group(); top.position.y = B.neck; g.add(top);
    if (seal) {
      add(top, new THREE.CylinderGeometry(.036, .034, .03, 16), std(0x7a0a10, { roughness: .35 }), [0, .01, 0]);
      add(top, new THREE.SphereGeometry(.026, 12, 8), std(0x8a0c14, { roughness: .3 }), [0, .03, 0]).scale.y = .5;
    } else {
      add(top, new THREE.CylinderGeometry(.03, .025, .05, 12), std(0x8a6238, { roughness: .85 }), [0, .012, 0]);
      add(top, new THREE.TorusGeometry(.03, .004, 6, 16), std(0xb89a6a, { roughness: .9 }), [0, -.006, 0], [Math.PI / 2, 0, 0]);
    }
    // the label, on the side facing the player
    const [ly, lh, lr] = B.label;
    const labelM = new THREE.MeshStandardMaterial({ map: labelTex(ing.color, i), roughness: .85, side: THREE.DoubleSide });
    if (sides === 4) add(g, new THREE.PlaneGeometry(lr * 1.5, lh), labelM, [0, ly, lr + .002]);
    else add(g, new THREE.CylinderGeometry(lr, lr, lh, 24, 1, true, -.75, 1.5), labelM, [0, ly, 0]);
    // a soft shadow where it stands
    const shadow = keep(add(scene, new THREE.PlaneGeometry(.26, .26), new THREE.MeshBasicMaterial({ map: blob, transparent: true, depthWrite: false, opacity: .8 }), [home.x, home.y + .002, home.z], [-Math.PI / 2, 0, 0]));
    scene.add(g);
    return { id: ing.id, color: ing.color, group: g, home, homeLow: home.clone(), scale: 1, shadow };
  });

  // ---------- the big spoon: pewter bowl, an oak handle with a brass ferrule and knob ----------
  const spoon = keep(new THREE.Group());
  const pewter = new THREE.MeshStandardMaterial({ color: 0xb8b2a6, metalness: .85, roughness: .3, envMap: env, envMapIntensity: 1.2 });
  const brass = new THREE.MeshStandardMaterial({ color: 0xc9a050, metalness: .9, roughness: .3, envMap: env, envMapIntensity: 1.2 });
  const oak = new THREE.MeshStandardMaterial({ color: 0xffffff, map: woodTex(1, 3, [92, 58, 34]), roughness: .55 });
  add(spoon, new THREE.SphereGeometry(.075, 20, 12, 0, Math.PI * 2, 0, Math.PI * .62), pewter, [0, .026, 0], [Math.PI, 0, 0]).scale.set(1, .5, 1.25);
  add(spoon, new THREE.CylinderGeometry(.012, .014, .14, 10), pewter, [0, .09, 0]);
  add(spoon, new THREE.CylinderGeometry(.019, .017, .05, 12), brass, [0, .17, 0]);
  add(spoon, new THREE.CylinderGeometry(.014, .019, .62, 12), oak, [0, .5, 0]);
  add(spoon, new THREE.SphereGeometry(.026, 12, 10), brass, [0, .83, 0]);
  const rest = V(.95, .9, -.5), restQ = new THREE.Quaternion().setFromEuler(new THREE.Euler(0, 0, Math.PI / 2 - .12, 'XYZ'));
  restQ.premultiply(new THREE.Quaternion().setFromAxisAngle(V(0, 1, 0), -.9));
  spoon.position.copy(rest); spoon.quaternion.copy(restQ); scene.add(spoon);

  // ---------- which room shows: the picture (with the live things over it), or the old one ----------
  let mode = plate ? 'wait' : 'old', swept = false;
  function show() {
    for (const o of scene.children) if (!live.has(o)) o.visible = mode === 'old';
    scene.background = mode === 'old' ? new THREE.Color(0x070c0b) : null;
    scene.fog = mode === 'old' ? new THREE.Fog(0x070c0b, 5, 14) : null;
    lit.visible = mode !== 'old';
    hider.visible = mode !== 'old';
    for (const b of bottles) b.shadow.visible = mode !== 'old';
  }
  const fit = (w = innerWidth, h = innerHeight) => {
    if (mode === 'old') { camera.fov = 55; }
    else { const k = Math.max(w / 1920, h / 1080); camera.fov = 2 * Math.atan(Math.tan(27.5 * Math.PI / 180) * (h / k) / 1080) * 180 / Math.PI; }
    camera.aspect = w / h; camera.updateProjectionMatrix();
  };
  if (plate) plate.ready.then(ok => { mode = ok ? 'plate' : 'old'; show(); fit(); });

  const drops = [];
  const st = {
    scene, camera, hot: false, room: plate,
    get plated() { return mode === 'plate'; },
    ready: plate ? plate.ready : Promise.resolve(false),
    cauldron: { pos: C, top: V(0, 1.33, -.75), radius: .36 },
    bottles, spoon: { group: spoon, rest, restQ, grip: rest.clone().add(V(0, 1, 0).applyQuaternion(restQ).multiplyScalar(.42)) },
    // the high shelf (the deep sill of the high window), out of reach: one spot per bottle, in the same order
    highShelf,
    lowShelf: bottles.map(b => b.homeLow.clone()),
    high: false,
    // every bottle's home to the high shelf (true) or back to the low one (false). The bottles go there too: at once
    // (instant), or carried up or down in a little arc. Resolves when they are there.
    toHigh(on = true, { instant = false } = {}) {
      st.high = !!on;
      return Promise.all(bottles.map((b, i) => {
        b.home.copy(on ? highShelf[i] : b.homeLow);
        const g = b.group, from = g.position.clone(), to = b.home.clone();
        if (instant) { g.position.copy(to); g.rotation.set(0, 0, 0); return Promise.resolve(); }
        return tween(.7 + i * .04, k => {
          g.position.lerpVectors(from, to, k); g.position.y += Math.sin(Math.PI * k) * .18;
          g.rotation.z = Math.sin(Math.PI * k) * .25 * (i % 2 ? 1 : -1);
        });
      }));
    },
    setColor(hex) { target.set(hex); },
    setFire(on) { st.hot = on; plate?.setFire(on); },
    reset() {
      target.set(0x33403f); liquidMat.color.set(0x33403f); liquidMat.emissive.set(0x33403f); st.setFire(false);
      spoon.position.copy(rest); spoon.quaternion.copy(restQ);
      for (const b of bottles) { b.group.position.copy(b.home); b.group.rotation.set(0, 0, 0); }
    },
    drip(from, color) {
      for (let i = 0; i < 5; i++) {
        const d = keep(add(scene, new THREE.SphereGeometry(.022, 8, 6), new THREE.MeshBasicMaterial({ color }), [from.x, from.y, from.z]));
        drops.push({ d, t: -i * .05, from: from.clone() });
      }
    },
    resize(w, h) { fit(w, h); plate?.place(); },
    update(dt, t) {
      if (!swept) { swept = true; show(); }                // (the Yuletide dressing is added after the stage is built)
      liquidMat.color.lerp(target, .04); liquidMat.emissive.copy(liquidMat.color); liquidGlow.color.copy(liquidMat.color);
      bubbleMat.color.copy(liquidMat.color); bubbleMat.emissive.copy(liquidMat.color);
      liquid.rotation.z += dt * (st.hot ? .5 : .08);
      liquidMat.emissiveIntensity = .42 + (st.hot ? .22 : 0) + Math.sin(t * 2.1) * .03;
      if (plate && mode !== 'old') { plate.setColor(liquidMat.color); plate.update(dt); }
      const k = st.hot ? 1 : 0;
      oldFlames.forEach((f, i) => f.scale.setScalar(lerp(f.scale.x, k * (.34 + Math.sin(t * 12 + i * 2) * .07), .12)));
      fireLight.intensity = lerp(fireLight.intensity, k * 7 * (1 + Math.sin(t * 13) * .08), .08);
      for (const o of bubbles) {
        o.b.visible = st.hot;
        if (!st.hot) continue;
        o.t += dt * o.s * .9;
        if (o.t > 1) { o.t = 0; o.a = Math.random() * 6.28; o.r = Math.random() * .29; }
        o.b.position.set(Math.cos(o.a) * o.r, .42 + o.t * .03, Math.sin(o.a) * o.r);
        o.b.scale.setScalar(.4 + o.t * 1.3);
      }
      for (let i = drops.length - 1; i >= 0; i--) {
        const o = drops[i]; o.t += dt * 2.6;
        if (o.t < 0) continue;
        o.d.position.set(lerp(o.from.x, C.x, o.t * .6), lerp(o.from.y, 1.27, o.t * o.t), o.from.z);
        if (o.t >= 1) { scene.remove(o.d); live.delete(o.d); o.d.geometry.dispose(); o.d.material.dispose(); drops.splice(i, 1); }
      }
      for (const b of bottles) {
        b.group.scale.setScalar(lerp(b.group.scale.x, b.scale, .2));
        // its shadow lies on whichever shelf it belongs to, and fades as the bottle is lifted away
        const p = b.group.position, s = b.shadow;
        s.position.set(p.x, b.home.y + .002, p.z);
        s.material.opacity = .8 * clamp(1 - Math.abs(p.y - b.home.y) * 7, 0, 1) * clamp(1 - Math.abs(p.z - b.home.z) * 5, 0, 1);
      }
    },
    dispose() { plate?.dispose(); },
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

const SKY_TURN = Math.PI / 2;   // turns the painted sky so its castle sits straight ahead, down -Z
function pitch({ color = 0xb5332e, rival = 0x3a5bbd } = {}) {
  const scene = new THREE.Scene();
  const SKY = 0x0b1736, HAZE = 0x243c72;                  // a clear, frosty night
  scene.background = new THREE.Color(SKY); scene.fog = new THREE.Fog(HAZE, 60, 230);
  const camera = new THREE.PerspectiveCamera(60, 1, .1, 320);
  const camBase = V(0, 4.6, 2);
  camera.position.copy(camBase); camera.lookAt(0, 4.1, -40); scene.add(camera);
  // Steering always reads the wand against this fixed view from behind the broom, whichever view is on screen,
  // so pointing at a spot on the screen always means the same place in the lane.
  const aim = camera.clone(); aim.updateMatrixWorld();
  let roll = 0;
  const chaseQ = camera.quaternion.clone(), eye = V(), lookQ = new THREE.Quaternion(), eul = new THREE.Euler(0, 0, 0, 'YXZ');
  scene.add(new THREE.HemisphereLight(0xc9d8ff, 0x8ea2d2, 1.55));
  const sun = new THREE.DirectionalLight(0xe4ecff, 1.35); sun.position.set(18, 40, -12); scene.add(sun);   // moonlight

  // fresh snow, scrolled underneath to give the feeling of speed
  const grassTex = canvasTex(64, 256, (g, w, h) => {
    for (let i = 0; i < 4; i++) { g.fillStyle = i % 2 ? '#b7c6e6' : '#c9d6f0'; g.fillRect(0, i * h / 4, w, h / 4); }
    for (let i = 0; i < 500; i++) { g.fillStyle = Math.random() < .5 ? `rgba(255,255,255,${Math.random() * .5})` : `rgba(70,90,150,${Math.random() * .16})`; g.fillRect(Math.random() * w, Math.random() * h, 2, 3); }
  }, 10, 10);
  add(scene, new THREE.PlaneGeometry(600, 400), std(0xffffff, { map: grassTex, roughness: 1 }), [0, 0, -150], [-Math.PI / 2, 0, 0]);
  const STRIDE = 400 / 10;                                  // metres of ground per repeat of the texture

  // far off: hills and the castle, which stay put (until the painted sky below arrives and takes their place)
  const far = new THREE.Group(); scene.add(far);
  for (const [x, r, c] of [[-120, 60, 0x9fb2dc], [-40, 80, 0xb4c4e8], [70, 70, 0x9fb2dc], [150, 55, 0xb4c4e8]]) add(far, new THREE.SphereGeometry(r, 18, 10), std(c, { roughness: 1 }), [x, -r * .55, -215]);
  const castle = new THREE.Group(); castle.position.set(-34, 0, -190); far.add(castle);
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
  // snow-laden pines behind the poles (shapes for now; pictures rendered in Blender replace them when they load)
  const pines = [];
  const pineM = [std(0x1d5a3e, { flatShading: true, roughness: 1 }), std(0xeef4ff, { flatShading: true, roughness: 1 })];
  for (let i = 0; i < 12; i++) for (const side of [-1, 1]) {
    const g = new THREE.Group(), hgt = rand(7, 13);
    add(g, new THREE.CylinderGeometry(.3, .4, hgt * .2, 6), std(0x4a3320, { roughness: 1 }), [0, hgt * .1, 0]);
    for (let k = 0; k < 4; k++) { const r = hgt * .3 * (1 - k * .2), y = hgt * (.28 + k * .2); add(g, new THREE.ConeGeometry(r, hgt * .36, 8), pineM[0], [0, y, 0]); add(g, new THREE.ConeGeometry(r * .7, hgt * .2, 8), pineM[1], [0, y + hgt * .1, 0]); }
    g.position.set(side * rand(20, 34), 0, -i * (SPAN / 12) - rand(0, 12)); scene.add(g); movers.push(g); pines.push([g, hgt]);
  }
  const clouds = [];
  for (let i = 0; i < 10; i++) {
    const c = glow(0x8ea4dc, rand(26, 46), .28); c.material.blending = THREE.NormalBlending;
    c.position.set(rand(-90, 90), rand(22, 44), -rand(20, 230)); scene.add(c); clouds.push(c);
  }

  // the painted sky: a night panorama all the way round (castle, mountains, aurora), rendered in Blender
  const loader = new THREE.TextureLoader();
  loader.load('media/fly-sky.webp', tex => {
    tex.colorSpace = THREE.SRGBColorSpace; tex.anisotropy = 4;
    tex.wrapS = THREE.RepeatWrapping; tex.repeat.x = -1;      // seen from inside, a sphere shows its picture mirrored: flip it back
    const sky = new THREE.Mesh(new THREE.SphereGeometry(300, 64, 32), new THREE.MeshBasicMaterial({ map: tex, side: THREE.BackSide, fog: false, depthWrite: false }));
    sky.rotation.y = SKY_TURN; sky.renderOrder = -1; scene.add(sky);
    far.visible = false; for (const c of clouds) c.visible = false;
  }, undefined, () => {});
  Promise.all([1, 2, 3, 4].map(n => loader.loadAsync(`media/fly-pine-${n}.webp`))).then(texs => {
    const mats = texs.map(t => { t.colorSpace = THREE.SRGBColorSpace; return new THREE.SpriteMaterial({ map: t, alphaTest: .45, transparent: false }); });
    pines.forEach(([g, hgt], i) => {
      g.children.slice().forEach(c => { g.remove(c); c.geometry && c.geometry.dispose(); });
      const sp = new THREE.Sprite(mats[i % 4]); sp.scale.set(hgt * .5 * 1.35, hgt * 1.35, 1); sp.position.y = hgt * 1.35 / 2; g.add(sp);   // the pictures are 1:2, standing on their bottom row
    });
  }).catch(() => {});

  const rider = makeRider(color); rider.position.set(0, 4, -3); scene.add(rider);
  const trail = glow(0xfff0b8, .9, .5); trail.position.set(0, -.38, 1.5); rider.add(trail);

  // snow blowing past: streaks that rush at you, faster the faster you fly
  const FLAKES = 700, flakeGeo = new THREE.BufferGeometry(), fpos = new Float32Array(FLAKES * 3);
  for (let i = 0; i < FLAKES; i++) { fpos[i * 3] = rand(-14, 14); fpos[i * 3 + 1] = rand(-1, 12); fpos[i * 3 + 2] = rand(-70, 4); }
  flakeGeo.setAttribute('position', new THREE.BufferAttribute(fpos, 3));
  const flakes = new THREE.Points(flakeGeo, new THREE.PointsMaterial({ color: 0xeef4ff, size: .09, transparent: true, opacity: .85, depthWrite: false }));
  scene.add(flakes);

  const free = o => { scene.remove(o); o.traverse(m => { if (m.geometry) m.geometry.dispose(); if (m.material && m.material.dispose) m.material.dispose(); }); };
  const st = {
    scene, camera, aim, noWand: true, speed: 0, rider, PLANE: -3, shake: 0,
    // the view: fp is 0 for the old view from just behind the broom, 1 for first person (your eyes, on the broom);
    // tumble runs 0 to 1 while you fall off
    fp: 0, tumble: 0,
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
      if (aim.aspect !== camera.aspect) { aim.aspect = camera.aspect; aim.updateProjectionMatrix(); }
      for (let i = 0; i < FLAKES; i++) {
        const k = i * 3; fpos[k + 2] += (st.speed + 3) * dt; fpos[k + 1] -= dt * .8;
        if (fpos[k + 2] > 4 || fpos[k + 1] < -1) { fpos[k] = rider.position.x + rand(-14, 14); fpos[k + 1] = rider.position.y + rand(-4, 8); fpos[k + 2] = -70 + rand(0, 6); }
      }
      flakeGeo.attributes.position.needsUpdate = true;
      flakes.material.size = .06 + clamp(st.speed / 20, 0, 1) * .07;
      const jx = (Math.random() - .5) * st.shake * .25, jy = (Math.random() - .5) * st.shake * .25;
      const lean = clamp(rider.position.x * .012, -.06, .06);
      // behind the broom
      const cx = camBase.x + rider.position.x * .12 + jx, cy = camBase.y + (rider.position.y - 4) * .1 + jy;
      rider.visible = st.fp < .5;
      if (st.fp <= 0) {
        camera.position.set(cx, cy, camBase.z);
        roll = lerp(roll, -lean, .1); camera.quaternion.copy(chaseQ); camera.rotation.z += roll;
        return;
      }
      // first person: your eyes, a little above the shaft; the view banks and pitches with the broom
      const r = rider.rotation, T = st.tumble;
      eye.set(rider.position.x + jx, rider.position.y + .42 + jy - T * T * 3.2, st.PLANE + .55);
      eul.set(-.1 + r.x * .7 - T * 1.1 + Math.sin(t * 2.1) * .006, -r.z * .25, r.z * 1.15 + T * 2.4 + Math.sin(t * 1.3) * .008);
      lookQ.setFromEuler(eul);
      const k = st.fp * st.fp * (3 - 2 * st.fp);
      camera.position.set(lerp(cx, eye.x, k), lerp(cy, eye.y, k), lerp(camBase.z, eye.z, k));
      camera.quaternion.copy(chaseQ).slerp(lookQ, k);
      const fov = lerp(60, 70 + clamp(st.speed / 20, 0, 1) * 6, k);
      if (Math.abs(camera.fov - fov) > .05) { camera.fov = fov; camera.updateProjectionMatrix(); }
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
  wandColor: 0x6a4428, wandSpark: 0xfff0b8, wandWood: null, wandLength: null, playerWand: null,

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
    this.holdWand(this.wandColor, this.wandSpark, this.wandWood, this.wandLength);
    canvas.style.opacity = 1;
    this.resize();
    return s;
  },
  // Put a wand of this wood and spark in your hand (the fitting hands you a different one each try). With the
  // wood's name (Hawthorn, Silver Birch, Applewood, Ebony) it is carved and banded like that wand in its box,
  // and its length ('11½') sets how long it is.
  holdWand(color, spark, wood = null, length = null) {
    const s = this.stage;
    if (!s) return;
    if (this.playerWand) s.camera.remove(this.playerWand);
    const w = this.playerWand = makeWandMesh(wood ? wandLen(length) : .5, color, spark, 1, wood);
    w.position.set(.23, -.26, -.46);
    // the glow that runs up the wand when it is the one
    const aura = glow(spark, .1, 0); aura.position.set(0, 0, -w.userData.len * .54); w.add(aura);
    const bloom = glow(spark, .2, 0); bloom.position.set(0, 0, -w.userData.len); w.add(bloom);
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
      if (this.stage.dispose) this.stage.dispose();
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
    s.update(dt, t, w);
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
