// Decking the halls. Every 3D room gets its winter dressing here: pine garlands hung with
// lights, wreaths, a decorated tree, wrapped presents, and the school's enchanted snow, which
// falls indoors and melts away before it lands. Built from simple shapes, like everything else.
import * as THREE from 'three';

const V = (x, y, z) => new THREE.Vector3(x, y, z);
const mat = (color, o = {}) => new THREE.MeshStandardMaterial({ color, roughness: .85, ...o });
const LIGHTS = [0xff5a4a, 0xffd27a, 0x6fe39a, 0x7fb6ff, 0xff8ad6];
const PINE = [0x154a32, 0x1d5f41, 0x113d29, 0x24704c];

function softTexture() {
  const c = document.createElement('canvas'); c.width = c.height = 64;
  const g = c.getContext('2d'), gr = g.createRadialGradient(32, 32, 0, 32, 32, 32);
  gr.addColorStop(0, 'rgba(255,255,255,1)'); gr.addColorStop(.3, 'rgba(255,255,255,.55)'); gr.addColorStop(1, 'rgba(255,255,255,0)');
  g.fillStyle = gr; g.fillRect(0, 0, 64, 64);
  const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace;
  return t;
}

// One set of helpers per room, so everything shares that room's textures and its list of twinkling lights.
function kit(scene) {
  const tex = softTexture(), twinkles = [], flurries = [];
  const mesh = (parent, geo, m, p, r) => { const o = new THREE.Mesh(geo, m); if (p) o.position.set(p[0], p[1], p[2]); if (r) o.rotation.set(r[0], r[1], r[2]); parent.add(o); return o; };
  const glow = (color, size, opacity = 1) => {
    const s = new THREE.Sprite(new THREE.SpriteMaterial({ map: tex, color, transparent: true, opacity, blending: THREE.AdditiveBlending, depthWrite: false }));
    s.scale.setScalar(size); return s;
  };
  // a fairy light: a tiny bright bulb with a halo that breathes
  const bulb = (parent, p, color, size = .22) => {
    mesh(parent, new THREE.SphereGeometry(size * .16, 8, 6), new THREE.MeshBasicMaterial({ color }), p);
    const h = glow(color, size, .85); h.position.set(p[0], p[1], p[2]); parent.add(h);
    twinkles.push({ h, base: size, ph: Math.random() * 6.283, sp: 1.2 + Math.random() * 2.2 });
  };
  // tufts of pine needles: one instanced mesh of little faceted lumps
  const tufts = (parent, spots, size) => {
    const geo = new THREE.IcosahedronGeometry(1, 0);
    const im = new THREE.InstancedMesh(geo, mat(0xffffff, { flatShading: true, roughness: 1 }), spots.length);
    const m4 = new THREE.Matrix4(), q = new THREE.Quaternion(), e = new THREE.Euler(), c = new THREE.Color();
    spots.forEach((p, i) => {
      e.set(Math.random() * 3, Math.random() * 3, Math.random() * 3); q.setFromEuler(e);
      const s = size * (.75 + Math.random() * .6);
      m4.compose(p, q, V(s, s * (.7 + Math.random() * .5), s)); im.setMatrixAt(i, m4);
      im.setColorAt(i, c.setHex(PINE[Math.floor(Math.random() * PINE.length)]));
    });
    im.instanceMatrix.needsUpdate = true; if (im.instanceColor) im.instanceColor.needsUpdate = true;
    parent.add(im); return im;
  };

  const api = {
    scene, glow, mesh, bulb,

    // A swag of pine between two points, drooping in the middle, hung with lights and a red bow at each end.
    garland(a, b, { sag = .4, thick = .1, lights = 7, bows = true } = {}) {
      const A = V(...a), B = V(...b), n = Math.max(14, Math.round(A.distanceTo(B) * 9)), spots = [];
      const at = t => A.clone().lerp(B, t).add(V(0, -sag * 4 * t * (1 - t), 0));
      for (let i = 0; i <= n; i++) {
        const p = at(i / n);
        for (let k = 0; k < 5; k++) spots.push(p.clone().add(V((Math.random() - .5) * thick * 1.5, (Math.random() - .5) * thick * 1.5, (Math.random() - .5) * thick * 1.5)));
      }
      tufts(scene, spots, thick * .6);
      for (let i = 0; i < lights; i++) { const p = at((i + .5) / lights); bulb(scene, [p.x, p.y - thick * .7, p.z + thick * .6], LIGHTS[i % LIGHTS.length], thick * 2.6); }
      if (bows) for (const p of [A, B]) api.bow([p.x, p.y, p.z + thick * .9], thick * 2.2);
    },

    bow(p, s = .2) {
      const red = mat(0xc2202f, { roughness: .5 }), g = new THREE.Group(); g.position.set(p[0], p[1], p[2]);
      mesh(g, new THREE.SphereGeometry(s * .22, 8, 6), red);
      for (const d of [-1, 1]) {
        mesh(g, new THREE.ConeGeometry(s * .3, s * .7, 6), red, [d * s * .42, s * .04, 0], [0, 0, d * Math.PI / 2]);
        mesh(g, new THREE.BoxGeometry(s * .16, s * .7, s * .05), red, [d * s * .16, -s * .42, 0], [0, 0, d * .28]);
      }
      scene.add(g); return g;
    },

    // A wreath flat against a wall (it faces +z unless turned).
    wreath(p, R = .4, rotY = 0) {
      const g = new THREE.Group(); g.position.set(p[0], p[1], p[2]); g.rotation.y = rotY;
      const spots = [];
      for (let i = 0; i < 46; i++) { const a = i / 46 * 6.283; for (let k = 0; k < 2; k++) spots.push(V(Math.cos(a) * R * (.9 + Math.random() * .2), Math.sin(a) * R * (.9 + Math.random() * .2), (Math.random() - .3) * R * .22)); }
      tufts(g, spots, R * .2);
      for (let i = 0; i < 7; i++) { const a = i / 7 * 6.283 + .4; mesh(g, new THREE.SphereGeometry(R * .075, 8, 6), mat(0xd5283a, { roughness: .35 }), [Math.cos(a) * R, Math.sin(a) * R, R * .2]); }
      for (let i = 0; i < 5; i++) { const a = i / 5 * 6.283 + 1.1; bulb(g, [Math.cos(a) * R, Math.sin(a) * R, R * .26], 0xffd27a, R * .5); }
      scene.add(g);
      const bw = api.bow([0, -R, R * .28], R * .8); scene.remove(bw); g.add(bw);
      return g;
    },

    // A decorated tree: tiers of pine, baubles, lights, and a star that glows. `snowy` is for outdoors.
    tree(p, h = 3, { snowy = false, star = true, lights = 22, baubles = 16, tiers = 5 } = {}) {
      const g = new THREE.Group(); g.position.set(p[0], p[1], p[2]);
      mesh(g, new THREE.CylinderGeometry(h * .045, h * .06, h * .16, 8), mat(0x4a2f1c), [0, h * .08, 0]);
      const bot = h * .14, span = h - bot, shape = [];
      for (let i = 0; i < tiers; i++) {
        const k = i / tiers, r = h * .36 * (1 - k * .82), th = span / tiers * 1.75, y = bot + span * k + th / 2;
        mesh(g, new THREE.ConeGeometry(r, th, 12), mat(PINE[i % 2 ? 1 : 0], { flatShading: true, roughness: 1 }), [0, y, 0], [0, i * .5, 0]);
        if (snowy) mesh(g, new THREE.ConeGeometry(r * .62, th * .5, 12), mat(0xf1f6ff, { flatShading: true, roughness: 1 }), [0, y + th * .26, 0], [0, i * .5, 0]);
        shape.push({ r, y0: y - th / 2, th });
      }
      const onTree = (i, n) => { const t = shape[i % tiers], f = .12 + Math.random() * .5, a = (i / n) * 6.283 * 3.3 + Math.random(); const rr = t.r * (1 - f) * 1.02; return [Math.cos(a) * rr, t.y0 + t.th * f, Math.sin(a) * rr]; };
      const cols = [0xd5283a, 0xf1cf7c, 0x4f8fe0, 0xe9eef7, 0xb85ad6];
      for (let i = 0; i < baubles; i++) mesh(g, new THREE.SphereGeometry(h * .028, 10, 8), mat(cols[i % cols.length], { metalness: .55, roughness: .25 }), onTree(i, baubles));
      for (let i = 0; i < lights; i++) bulb(g, onTree(i + 3, lights), LIGHTS[i % LIGHTS.length], h * .09);
      if (star) {
        const s = mesh(g, new THREE.OctahedronGeometry(h * .055, 0), new THREE.MeshBasicMaterial({ color: 0xffe9a0 }), [0, h + h * .03, 0]);
        const halo = glow(0xffe08a, h * .5, .8); halo.position.set(0, h + h * .03, 0); g.add(halo);
        twinkles.push({ h: halo, base: h * .5, ph: 0, sp: 1.1, spin: s });
        const lamp = new THREE.PointLight(0xffc36a, h * 2.2, h * 2.4); lamp.position.set(0, h * .6, h * .3); g.add(lamp);
      }
      scene.add(g); return g;
    },

    // A little pile of wrapped presents.
    presents(p, n = 4, s = .3) {
      const g = new THREE.Group(); g.position.set(p[0], p[1], p[2]);
      const wraps = [[0xc2202f, 0xf1cf7c], [0x1f6a48, 0xe9eef7], [0x2c4f9e, 0xf1cf7c], [0xe9eef7, 0xc2202f], [0x7a3a9e, 0xf1cf7c]];
      for (let i = 0; i < n; i++) {
        const [c, r] = wraps[i % wraps.length], w = s * (.7 + Math.random() * .6), hh = s * (.5 + Math.random() * .5), d = s * (.7 + Math.random() * .5);
        const b = new THREE.Group(); b.position.set((i - (n - 1) / 2) * s * .95 + (Math.random() - .5) * s * .2, hh / 2, (Math.random() - .5) * s * .9 + (i % 2) * s * .5); b.rotation.y = (Math.random() - .5) * .9;
        mesh(b, new THREE.BoxGeometry(w, hh, d), mat(c, { roughness: .6 }));
        mesh(b, new THREE.BoxGeometry(w * 1.02, hh * 1.02, d * .16), mat(r, { roughness: .4, metalness: .3 }));
        mesh(b, new THREE.BoxGeometry(w * .16, hh * 1.02, d * 1.02), mat(r, { roughness: .4, metalness: .3 }));
        mesh(b, new THREE.SphereGeometry(w * .12, 8, 6), mat(r, { roughness: .4, metalness: .3 }), [0, hh / 2 + w * .06, 0]);
        g.add(b);
      }
      scene.add(g); return g;
    },

    // Snow falling inside a box. Indoors it is the school's enchantment: flakes fade out before they reach `floor`.
    // `rush` is a function giving metres a second toward the viewer (for flying through it).
    snow({ min, max, n = 220, size = .07, fall = .55, opacity = .8, rush = null }) {
      const pos = new Float32Array(n * 3), seed = new Float32Array(n);
      const W = max[0] - min[0], H = max[1] - min[1], D = max[2] - min[2];
      for (let i = 0; i < n; i++) { pos[i * 3] = min[0] + Math.random() * W; pos[i * 3 + 1] = min[1] + Math.random() * H; pos[i * 3 + 2] = min[2] + Math.random() * D; seed[i] = Math.random() * 6.283; }
      const geo = new THREE.BufferGeometry(); geo.setAttribute('position', new THREE.BufferAttribute(pos, 3));
      const pts = new THREE.Points(geo, new THREE.PointsMaterial({ map: tex, size, transparent: true, opacity, depthWrite: false, sizeAttenuation: true, color: 0xf2f6ff }));
      pts.frustumCulled = false; scene.add(pts);
      flurries.push({ pos, seed, geo, n, min, W, H, D, fall, rush });
      return pts;
    },

    update(dt, t) {
      for (const k of twinkles) {
        const b = .72 + .28 * Math.sin(t * k.sp + k.ph);
        k.h.scale.setScalar(k.base * (.8 + .3 * b)); k.h.material.opacity = .45 + .5 * b;
        if (k.spin) k.spin.rotation.y = t * .8;
      }
      for (const f of flurries) {
        const p = f.pos, dz = f.rush ? f.rush() * dt : 0;
        for (let i = 0; i < f.n; i++) {
          const j = i * 3;
          p[j + 1] -= f.fall * (.6 + (f.seed[i] % 1) * .8) * dt;
          p[j] += Math.sin(t * .7 + f.seed[i]) * .12 * dt;
          if (dz) { p[j + 2] += dz; if (p[j + 2] > f.min[2] + f.D) { p[j + 2] -= f.D; p[j] = f.min[0] + Math.random() * f.W; } }
          if (p[j + 1] < f.min[1]) { p[j + 1] += f.H; p[j] = f.min[0] + Math.random() * f.W; if (!dz) p[j + 2] = f.min[2] + Math.random() * f.D; }
        }
        f.geo.attributes.position.needsUpdate = true;
      }
    },
  };
  return api;
}

const ROOMS = {
  // Charms: the slate board wears a garland, each window a wreath, and a tree stands by the wall.
  classroom(k) {
    k.garland([-3.25, 4.28, -6.02], [0, 4.2, -6.02], { sag: .34, thick: .11, lights: 7 });
    k.garland([0, 4.2, -6.02], [3.25, 4.28, -6.02], { sag: .34, thick: .11, lights: 7 });
    for (const x of [-4.15, 4.15]) k.wreath([x, 3.15, -6.1], .44);
    k.tree([4.35, 0, -4.1], 3.1);
    k.presents([3.6, 0, -3.5], 4, .32);
    k.snow({ min: [-4.6, 2.5, -6], max: [4.6, 5.3, .5], n: 170, size: .06, fall: .32, opacity: .6 });
  },
  // Potions: a swag of pine along the back wall, and a small wreath.
  dungeon(k) {
    for (const [a, b] of [[-3.7, -1.25], [-1.25, 1.25], [1.25, 3.7]]) k.garland([a, 2.75, -3.78], [b, 2.75, -3.78], { sag: .3, thick: .09, lights: 5 });
    k.snow({ min: [-3.6, 2.3, -3.6], max: [3.6, 4.1, 1], n: 90, size: .05, fall: .25, opacity: .5 });
  },
  // The duelling hall: garlands from pillar to pillar and across the vault, two great trees at the far end.
  hall(k) {
    const zs = [-2, -6.5, -11, -15.5];
    for (const x of [-3.5, 3.5]) for (let i = 0; i < zs.length - 1; i++) k.garland([x, 5.3, zs[i]], [x, 5.3, zs[i + 1]], { sag: .75, thick: .13, lights: 6 });
    for (const z of [-4.25, -8.75, -13.25]) k.garland([-3.5, 6.7, z], [3.5, 6.7, z], { sag: 1.15, thick: .12, lights: 9, bows: false });
    for (const x of [-3.05, 3.05]) { k.tree([x, 0, -19.2], 5.8, { lights: 34, baubles: 26, tiers: 6 }); k.presents([x * .72, 0, -18.4], 5, .42); }
    k.snow({ min: [-4.2, 3.2, -20], max: [4.2, 7.4, 0], n: 300, size: .08, fall: .4, opacity: .6 });
  },
  // The pitch, on a clear frosty night: the moon, stars, and snow streaming past as you fly.
  pitch(k, stage) {
    const moon = k.glow(0xfff6dc, 60, 1); moon.material.blending = THREE.NormalBlending; moon.material.fog = false; moon.position.set(70, 78, -260); k.scene.add(moon);
    const halo = k.glow(0xbfd0ff, 150, .35); halo.material.fog = false; halo.position.set(70, 78, -261); k.scene.add(halo);
    const n = 260, pos = new Float32Array(n * 3);
    for (let i = 0; i < n; i++) { pos[i * 3] = (Math.random() - .5) * 560; pos[i * 3 + 1] = 30 + Math.random() * 130; pos[i * 3 + 2] = -270 - Math.random() * 20; }
    const geo = new THREE.BufferGeometry(); geo.setAttribute('position', new THREE.BufferAttribute(pos, 3));
    k.scene.add(new THREE.Points(geo, new THREE.PointsMaterial({ color: 0xffffff, size: 1.5, sizeAttenuation: false, fog: false, transparent: true, opacity: .9 })));
    k.snow({ min: [-34, 0, -110], max: [34, 26, 4], n: 900, size: .22, fall: 1.6, opacity: .85, rush: () => stage.speed * .9 + 1.5 });
  },
};

// Dress a freshly built room. Returns a function to call every frame (or null).
export function dress(name, stage) {
  if (!ROOMS[name]) return null;
  const k = kit(stage.scene);
  ROOMS[name](k, stage);
  return (dt, t) => k.update(dt, t);
}
