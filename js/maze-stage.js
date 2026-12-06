// The frozen passages under the castle, on the Longest Night: the finale's maze, seen through your own eyes.
//
// Built here from a map of 4 m cells (MAP below): stone walls, flagstones and a vaulted ceiling, dark but for the
// light at the tip of your wand, the torches you pass (which catch from it and stay lit, so you can see where you
// have been) and the braziers you light. In the way: walls of ice, locked doors, fallen beams, a passage hidden
// behind the stones, and snow-knights. At the far end, the round chamber where the Eternal Flame burns.
//
// The art is rendered in Blender (blender/maze.py): media/maze-wall|floor|vault(-n).webp, maze-sconce|brazier|door|
// ice|beam|chamber.glb and snow-knight.glb. Until each one loads (or if it cannot) a plainer piece made here
// stands in for it.
//
// For a duel the whole maze is moved so that you stand where the duelling hall's camera stands, facing down -Z,
// with the knight in front of you: duel.js then runs exactly as it does in the hall (st.opp, st.rock, st.makeBolt).
import * as THREE from 'three';

const V = (x, y, z) => new THREE.Vector3(x, y, z);
const std = (color, o = {}) => new THREE.MeshStandardMaterial({ color, roughness: .85, ...o });
const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
const lerp = (a, b, t) => a + (b - a) * t;

export const CELL = 4, HIGH = 4.5, EYE = 1.62;
// The way through: S the stair down from the hall; then a locked door (D), a snow-knight (K), a wall of ice (I),
// a dead end whose far wall is not a wall (H), another knight, fallen beams (B), the great knight (G) and the
// chamber's arch (E). Braziers (R) and potions (P) wait down the side passages.
export const MAP = [
  '###E#########',
  '#P#G#########',
  '#.#.BK.....##',
  '#.#####H##.##',
  '#.......##R##',
  '####I######P#',
  '####.######.#',
  '#......K....#',
  '#.########.##',
  '#R########.##',
  '##R......D.##',
  '######.######',
  '######S######',
];
export const DIRS = [[0, -1], [1, 0], [0, 1], [-1, 0]];    // north (-Z), east, south, west
export const yawOf = d => [0, -Math.PI / 2, Math.PI, Math.PI / 2][d];      // the camera's yaw, looking that way
export const faceTo = d => yawOf((d + 2) % 4);                                 // turns a thing's +Z to point that way
export const key = (x, y) => x + ',' + y;

export function parseMap(rows = MAP) {
  const h = rows.length, w = rows[0].length, at = (x, y) => (rows[y] && rows[y][x]) || '#';
  const things = [];
  let start = null, goal = null;
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    const c = at(x, y);
    if (c === 'S') start = { x, y };
    else if (c === 'E') goal = { x, y };
    else if ('IDBHKGRP'.includes(c)) things.push({ x, y, c });
  }
  // how many cells each is from the stair (through everything but solid wall): what faces you, faces that way
  const dist = {};
  const todo = [start]; dist[start.x + ',' + start.y] = 0;
  while (todo.length) {
    const c = todo.shift(), d0 = dist[c.x + ',' + c.y];
    for (const [dx, dy] of DIRS) { const x = c.x + dx, y = c.y + dy, k = x + ',' + y; if (at(x, y) !== '#' && dist[k] === undefined) { dist[k] = d0 + 1; todo.push({ x, y }); } }
  }
  return { rows, w, h, at, start, goal, things, dist, open: (x, y) => at(x, y) !== '#' };
}

// ---------- textures made here, until the rendered ones arrive ----------
function canvasTex(w, h, paint) {
  const c = document.createElement('canvas'); c.width = w; c.height = h;
  paint(c.getContext('2d'), w, h);
  const t = new THREE.CanvasTexture(c); t.wrapS = t.wrapT = THREE.RepeatWrapping; t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 4;
  return t;
}
const blocks = (rows, cols, base, frost) => canvasTex(512, 512, (g, w, h) => {
  g.fillStyle = '#0e1016'; g.fillRect(0, 0, w, h);
  const bh = h / rows, bw = w / cols;
  for (let r = 0; r < rows; r++) for (let c = -1; c < cols + 1; c++) {
    const v = .7 + Math.random() * .45, x = c * bw + (r % 2 ? bw / 2 : 0);
    g.fillStyle = `rgb(${base.map(k => Math.round(k * v)).join(',')})`;
    g.fillRect(x + 3, r * bh + 3, bw - 6, bh - 6);
    if (frost) { g.fillStyle = 'rgba(200,225,255,.16)'; g.fillRect(x + 3, r * bh + 3, bw - 6, 5); }
  }
  for (let i = 0; i < 5000; i++) { g.fillStyle = `rgba(${Math.random() < .5 ? '0,0,0' : '190,210,255'},${Math.random() * .08})`; g.fillRect(Math.random() * w, Math.random() * h, 2, 2); }
});
let glowTex = null;
export function glow(color, size, opacity = 1) {
  glowTex = glowTex || canvasTex(128, 128, g => {
    const gr = g.createRadialGradient(64, 64, 0, 64, 64, 64);
    gr.addColorStop(0, 'rgba(255,255,255,1)'); gr.addColorStop(.22, 'rgba(255,255,255,.6)'); gr.addColorStop(.55, 'rgba(255,255,255,.14)'); gr.addColorStop(1, 'rgba(255,255,255,0)');
    g.fillStyle = gr; g.fillRect(0, 0, 128, 128);
  });
  const s = new THREE.Sprite(new THREE.SpriteMaterial({ map: glowTex, color, transparent: true, opacity, blending: THREE.AdditiveBlending, depthWrite: false, fog: false }));
  s.scale.setScalar(size);
  return s;
}
function add(parent, geo, mat, pos, rot) {
  const m = new THREE.Mesh(geo, mat);
  if (pos) m.position.set(...pos);
  if (rot) m.rotation.set(...rot);
  parent.add(m); return m;
}
// a flame: a few additive glows that flicker (call .tick(t) each frame)
export function flame(color = 0xffa040, size = 1) {
  const g = new THREE.Group();
  const outer = glow(color, .9 * size, .75), core = glow(0xfff1c0, .38 * size, .95), up = glow(color, .55 * size, .6);
  up.position.y = .28 * size; g.add(outer, up, core);
  const seed = Math.random() * 10;
  g.tick = t => {
    const f = .85 + Math.sin(t * 11 + seed) * .08 + Math.sin(t * 23 + seed * 2) * .06;
    outer.scale.setScalar(.9 * size * f); up.scale.set(.5 * size * f, .7 * size * (2 - f), 1); core.scale.setScalar(.38 * size * (2 - f) * .5 + .19 * size);
    up.position.y = .28 * size + Math.sin(t * 7 + seed) * .03 * size;
  };
  return g;
}

let loader = null;
const glb = name => (loader || (loader = import('three/addons/loaders/GLTFLoader.js').then(({ GLTFLoader }) => new GLTFLoader())))
  .then(l => l.loadAsync('media/' + name)).then(g => g.scene);
const cache = {};
const glbOnce = name => cache[name] || (cache[name] = glb(name).catch(() => null));
const texOnce = (name, srgb) => cache[name] || (cache[name] = new THREE.TextureLoader().loadAsync('media/' + name).then(t => {
  t.wrapS = t.wrapT = THREE.RepeatWrapping; t.anisotropy = 8; if (srgb) t.colorSpace = THREE.SRGBColorSpace; return t;
}).catch(() => null));

// ====================================================================
export function maze({ map = MAP } = {}) {
  const M = parseMap(map);
  const scene = new THREE.Scene();
  scene.background = new THREE.Color(0x010204);
  scene.fog = new THREE.FogExp2(0x010204, .09);
  const camera = new THREE.PerspectiveCamera(68, 1, .05, 120);
  scene.add(camera);
  const root = new THREE.Group(); scene.add(root);           // everything in the maze (moved as one for a duel)
  const cx = x => x * CELL, cz = y => y * CELL;
  const centre = (x, y) => V(cx(x), 0, cz(y));

  scene.add(new THREE.HemisphereLight(0x3a4a7a, 0x0a0806, .35));
  // the light at the tip of your wand, and a dim fill so the nearest walls never go quite black
  const wandLight = new THREE.PointLight(0xffe2b0, 14, 16, 1); wandLight.position.set(.22, -.12, -.7); camera.add(wandLight);
  const near = new THREE.PointLight(0x9fb4ff, 1.2, 5, 2); camera.add(near);
  // a pool of lights, handed each frame to the nearest lit torches and braziers (a fixed number, so nothing recompiles)
  const POOL = 6, pool = [];
  for (let i = 0; i < POOL; i++) { const l = new THREE.PointLight(0xff9a48, 0, 11, 1.6); root.add(l); pool.push(l); }

  // ---------- walls, floor and vault, as instanced panels ----------
  const wallM = std(0xffffff, { map: blocks(6, 4, [70, 78, 96], true), roughness: .92 });
  const floorM = std(0xffffff, { map: blocks(4, 4, [58, 60, 70], false), roughness: .95 });
  const vaultM = std(0xffffff, { map: blocks(3, 3, [44, 48, 62], false), roughness: 1 });
  const walls = [], floors = [];
  const open = (x, y) => M.open(x, y);
  for (let y = 0; y < M.h; y++) for (let x = 0; x < M.w; x++) {
    if (!open(x, y)) continue;
    floors.push([x, y]);
    DIRS.forEach(([dx, dy], d) => {
      if (open(x + dx, y + dy)) return;
      if (M.at(x, y) === 'E' && d === 0) return;             // the chamber opens beyond the arch
      walls.push([x, y, d]);
    });
  }
  const wallGeo = new THREE.PlaneGeometry(CELL, HIGH); wallGeo.translate(0, HIGH / 2, 0);
  const wallIM = new THREE.InstancedMesh(wallGeo, wallM, walls.length);
  const m4 = new THREE.Matrix4(), q = new THREE.Quaternion(), e = new THREE.Euler(), one = V(1, 1, 1);
  walls.forEach(([x, y, d], i) => {
    const [dx, dy] = DIRS[d];
    m4.compose(V(cx(x) + dx * CELL / 2, 0, cz(y) + dy * CELL / 2), q.setFromEuler(e.set(0, faceTo((d + 2) % 4), 0)), one);
    // (a panel faces +Z; turned to face back into its cell)
    wallIM.setMatrixAt(i, m4);
  });
  root.add(wallIM);
  const flatGeo = new THREE.PlaneGeometry(CELL, CELL);
  const floorIM = new THREE.InstancedMesh(flatGeo, floorM, floors.length), vaultIM = new THREE.InstancedMesh(flatGeo, vaultM, floors.length);
  floors.forEach(([x, y], i) => {
    m4.compose(V(cx(x), 0, cz(y)), q.setFromEuler(e.set(-Math.PI / 2, 0, 0)), one); floorIM.setMatrixAt(i, m4);
    m4.compose(V(cx(x), HIGH, cz(y)), q.setFromEuler(e.set(Math.PI / 2, 0, 0)), one); vaultIM.setMatrixAt(i, m4);
  });
  root.add(floorIM, vaultIM);
  // rib arches across the vault every cell, for depth
  const ribM = std(0x3a3f50, { roughness: .9 });
  for (const [x, y] of floors) {
    const ns = open(x, y - 1) || open(x, y + 1), ew = open(x - 1, y) || open(x + 1, y);
    if (ns && !ew) add(root, new THREE.BoxGeometry(CELL, .28, .4), ribM, [cx(x), HIGH - .14, cz(y) - CELL / 2]);
    else if (ew && !ns) add(root, new THREE.BoxGeometry(.4, .28, CELL), ribM, [cx(x) - CELL / 2, HIGH - .14, cz(y)]);
  }
  // the rendered stone, when it comes
  Promise.all(['maze-wall.webp', 'maze-wall-n.webp', 'maze-floor.webp', 'maze-floor-n.webp', 'maze-vault.webp', 'maze-vault-n.webp'].map((f, i) => texOnce(f, i % 2 === 0)))
    .then(([w, wn, f, fn, v, vn]) => {
      const set = (m, t, n) => { if (t) { m.map = t; m.needsUpdate = true; } if (n) { m.normalMap = n; m.needsUpdate = true; } };
      set(wallM, w, wn); set(floorM, f, fn); set(vaultM, v, vn);
      if (w) ribM.color.set(0x55596a);
    });

  // ---------- torches: one on a wall at every turn and crossing; they catch from your wand as you pass ----------
  const flames = [];                                          // everything lit: { pos (in root), f (flame), lit, k (light 0..1), color }
  const sconces = [];
  const sconceSpots = [];
  for (const [x, y] of floors) {
    const ex = DIRS.filter(([dx, dy]) => open(x + dx, y + dy)).length;
    const straight = ex === 2 && ((open(x, y - 1) && open(x, y + 1)) || (open(x - 1, y) && open(x + 1, y)));
    if (straight || 'SE'.includes(M.at(x, y))) continue;
    const wd = [0, 1, 2, 3].find(d => !open(x + DIRS[d][0], y + DIRS[d][1]));
    if (wd !== undefined) sconceSpots.push([x, y, wd]);
  }
  for (const [x, y, d] of sconceSpots) {
    const [dx, dy] = DIRS[d];
    const g = new THREE.Group(); g.position.set(cx(x) + dx * (CELL / 2 - .02), 2.2, cz(y) + dy * (CELL / 2 - .02)); g.rotation.y = faceTo((d + 2) % 4); root.add(g);
    const made = new THREE.Group(); g.add(made);
    add(made, new THREE.BoxGeometry(.16, .5, .06), std(0x1c1c22, { metalness: .6, roughness: .5 }), [0, 0, .03]);
    add(made, new THREE.CylinderGeometry(.06, .035, .5, 8), std(0x2a2a30, { metalness: .6, roughness: .5 }), [0, .12, .26], [.5, 0, 0]);
    const f = flame(0xff9a3a, .8); f.position.set(0, .446, .461); f.visible = false; g.add(f);
    const S = { x, y, g, f, lit: false, k: 0, color: 0xff9a48, pos: null };
    S.pos = () => f.getWorldPosition(V(0, 0, 0));
    sconces.push(S); flames.push(S);
  }
  glbOnce('maze-sconce.glb').then(s => { if (!s) return; for (const S of sconces) { S.g.children[0].visible = false; S.g.add(s.clone()); } });

  // ---------- the things in the way, and along the way ----------
  const things = {};                                          // key -> { c, x, y, g, ... }
  const iceM = new THREE.MeshPhysicalMaterial({ color: 0x9fd6ff, roughness: .18, metalness: 0, transmission: .35, thickness: .7, transparent: true, opacity: .82, emissive: 0x1a3a5a, emissiveIntensity: .5 });
  const planks = canvasTex(512, 512, (g, w, h) => {
    const n = 7, pw = w / n;
    for (let i = 0; i < n; i++) {
      const v = .75 + Math.random() * .35;
      g.fillStyle = `rgb(${Math.round(96 * v)},${Math.round(62 * v)},${Math.round(36 * v)})`; g.fillRect(i * pw, 0, pw, h);
      for (let k = 0; k < 40; k++) { g.strokeStyle = `rgba(30,16,8,${.1 + Math.random() * .2})`; g.lineWidth = 1 + Math.random() * 2; const x = i * pw + Math.random() * pw; g.beginPath(); g.moveTo(x, 0); g.bezierCurveTo(x + 6, h * .3, x - 6, h * .6, x + 3, h); g.stroke(); }
      g.fillStyle = 'rgba(10,5,2,.85)'; g.fillRect(i * pw, 0, 3, h);
    }
  });
  const oak = std(0xffffff, { map: planks, roughness: .8 }), iron = std(0x24252c, { metalness: .7, roughness: .45 });
  for (const T of M.things) {
    const { x, y, c } = T, k = key(x, y), p = centre(x, y);
    const g = new THREE.Group(); g.position.copy(p); root.add(g);
    // obstacles stand on the boundary you meet them at: facing whichever open neighbour lies towards the start
    let from = 2, best = Infinity;
    DIRS.forEach(([dx, dy], d) => { const v = M.dist[key(x + dx, y + dy)]; if (open(x + dx, y + dy) && v !== undefined && v < best) { best = v; from = d; } });
    const t = things[k] = { c, x, y, g, from, done: false };
    if (c === 'I') {
      const made = add(g, new THREE.BoxGeometry(CELL - .05, HIGH - .05, .7, 6, 6, 1), iceM.clone(), [0, HIGH / 2, 0]);
      const pos = made.geometry.attributes.position;
      for (let i = 0; i < pos.count; i++) if (Math.abs(pos.getZ(i)) > .3) pos.setZ(i, pos.getZ(i) + (Math.random() - .5) * .25);
      made.geometry.computeVertexNormals();
      g.rotation.y = faceTo(from); t.made = made;
      const inner = glow(0x7fc8ff, 3.2, .25); inner.position.y = 1.8; g.add(inner); t.inner = inner;
      glbOnce('maze-ice.glb').then(s => { if (!s || t.done) return; made.visible = false; const c2 = s.clone(); g.add(c2); t.model = c2; });
    } else if (c === 'D') {
      // the door: its leaf swings on a hinge at the left edge
      g.rotation.y = faceTo(from);
      const hinge = new THREE.Group(); hinge.position.set(-1.6, 0, 1.9); g.add(hinge);
      const leaf = add(hinge, new THREE.BoxGeometry(3.2, 3.6, .16), oak, [1.6, 1.8, 0]);
      for (const yy of [.6, 1.8, 3.0]) add(leaf, new THREE.BoxGeometry(3.24, .14, .2), iron, [0, yy - 1.8, 0]);
      const lock = add(g, new THREE.BoxGeometry(.32, .4, .18), std(0xc9a256, { metalness: .85, roughness: .3 }), [1.1, 1.5, 2.05]);
      const lintel = add(g, new THREE.BoxGeometry(CELL, HIGH - 3.6, .5), wallM, [0, 3.6 + (HIGH - 3.6) / 2, 1.9]);
      for (const sx of [-1, 1]) add(g, new THREE.BoxGeometry(.4, 3.6, .5), wallM, [sx * 1.8, 1.8, 1.9]);
      t.hinge = hinge; t.lock = lock; t.made = [leaf, lock, lintel];
      glbOnce('maze-door.glb').then(s => {
        if (!s) return;
        const c2 = s.clone(); c2.position.z = 2; g.add(c2);
        const D = c2.getObjectByName('Door'), L = c2.getObjectByName('Lock');
        if (!D) { g.remove(c2); return; }
        hinge.visible = false; lock.visible = false; lintel.visible = false; g.children.filter(o => o.geometry && o.geometry.parameters?.width === .4).forEach(o => o.visible = false);
        t.leaf = D; t.lock = L || null;
        if (t.done) { D.rotation.y = 1.75; if (L) L.visible = false; }
      });
    } else if (c === 'B') {
      g.rotation.y = faceTo(from);
      const beams = new THREE.Group(); g.add(beams);
      const wood = std(0x4a3020, { roughness: .9 });
      add(beams, new THREE.BoxGeometry(4.6, .45, .45), wood, [0, 1.3, .4], [0, .2, .5]);
      add(beams, new THREE.BoxGeometry(4.4, .4, .4), wood, [.2, .6, -.2], [0, -.25, -.3]);
      add(beams, new THREE.BoxGeometry(.4, .4, 3.4), wood, [-.8, .9, 0], [.3, .4, 0]);
      const rubble = new THREE.Group(); g.add(rubble);
      for (let i = 0; i < 14; i++) add(rubble, new THREE.DodecahedronGeometry(.2 + Math.random() * .3, 0), std(0x50525e, { flatShading: true }), [(Math.random() - .5) * 3.6, .15, (Math.random() - .5) * 1.6], [Math.random() * 3, Math.random() * 3, 0]);
      t.beams = beams; t.rubble = rubble;
      glbOnce('maze-beam.glb').then(s => {
        if (!s) return;
        const c2 = s.clone(); g.add(c2);
        const B2 = c2.getObjectByName('Beams'); if (!B2) { g.remove(c2); return; }
        beams.visible = false; rubble.visible = false; t.beams = B2;
        if (t.done) B2.visible = false;
      });
    } else if (c === 'H') {
      // the hidden way: a wall like any other on each open side, with the runes that give it away
      t.faces = [];
      DIRS.forEach(([dx, dy], d) => {
        if (!open(x + dx, y + dy)) return;
        const f = new THREE.Group(); f.position.set(dx * CELL / 2, 0, dy * CELL / 2); f.rotation.y = faceTo(d); g.add(f);
        // (seen from the neighbour's side: the panel faces away from the hidden cell)
        const wall = add(f, wallGeo, wallM);
        const runes = add(f, new THREE.PlaneGeometry(3.2, 3.2), new THREE.MeshBasicMaterial({ map: runeTex(), transparent: true, opacity: 0, blending: THREE.AdditiveBlending, depthWrite: false }), [0, 2.2, .03]);
        t.faces.push({ f, wall, runes });
      });
    } else if (c === 'K' || c === 'G') {
      const big = c === 'G';
      const kn = makeKnight(big);
      kn.g.rotation.y = faceTo(from);                         // it faces the way you come from
      g.add(kn.g); t.knight = kn;
    } else if (c === 'R') {
      const b = new THREE.Group(); g.add(b);
      const made = new THREE.Group(); b.add(made);
      for (let i = 0; i < 3; i++) { const a = i * 2.094; add(made, new THREE.CylinderGeometry(.035, .035, 1.05, 6), iron, [Math.cos(a) * .28, .5, Math.sin(a) * .28], [Math.sin(a) * .25, 0, -Math.cos(a) * .25]); }
      add(made, new THREE.CylinderGeometry(.42, .22, .26, 16, 1, true), std(0x2a2a30, { metalness: .7, roughness: .4, side: THREE.DoubleSide }), [0, 1.02, 0]);
      add(made, new THREE.CylinderGeometry(.36, .36, .05, 16), std(0x1a1210, { roughness: 1 }), [0, .96, 0]);
      const f = flame(0xff8a2a, 1.7); f.position.set(0, 1.25, 0); f.visible = false; b.add(f);
      const embers = glow(0xff5a1a, .9, .35); embers.position.y = 1.0; b.add(embers);
      const S = { x, y, g: b, f, lit: false, k: 0, color: 0xff8a3a, brazier: true, embers };
      S.pos = () => f.getWorldPosition(V(0, 0, 0));
      t.brazier = S; flames.push(S);
      glbOnce('maze-brazier.glb').then(s => { if (!s) return; made.visible = false; b.add(s.clone()); });
    } else if (c === 'P') {
      const flask = new THREE.Group(); flask.position.y = .9; g.add(flask);
      add(flask, new THREE.SphereGeometry(.16, 14, 10), new THREE.MeshPhysicalMaterial({ color: 0xffffff, roughness: .05, transmission: .6, thickness: .2, transparent: true, opacity: .7 }), [0, 0, 0]);
      add(flask, new THREE.CylinderGeometry(.05, .06, .16, 10), new THREE.MeshPhysicalMaterial({ color: 0xffffff, roughness: .05, transmission: .6, transparent: true, opacity: .7 }), [0, .19, 0]);
      const liquid = add(flask, new THREE.SphereGeometry(.13, 12, 8), std(0xff4060, { emissive: 0xff4060, emissiveIntensity: .8 }), [0, -.02, 0]);
      const halo = glow(0xff6080, 1.1, .5); flask.add(halo);
      t.flask = flask; t.liquid = liquid; t.halo = halo;
    }
  }

  // ---------- the Eternal Flame's chamber, beyond the arch ----------
  const E = M.goal, chamber = new THREE.Group();
  const R = 7, PR = 4.2, LZ = 5.4, cc = V(cx(E.x), 0, cz(E.y) - CELL / 2 - R + .3);
  chamber.position.copy(cc); root.add(chamber);
  const chamberMade = new THREE.Group(); chamber.add(chamberMade);
  {
    const wallT = blocks(6, 18, [70, 78, 96], true);
    wallT.repeat.set(1, 1);
    const gap = 2 * Math.asin(2.05 / R);                    // the arch you come in by, at +Z
    const ring = new THREE.CylinderGeometry(R, R, 6, 48, 1, true, gap / 2, Math.PI * 2 - gap);
    add(chamberMade, ring, std(0xffffff, { map: wallT, side: THREE.BackSide, roughness: .9 }), [0, 3, 0]);
    add(chamberMade, new THREE.SphereGeometry(R, 48, 16, 0, Math.PI * 2, 0, Math.PI / 2), std(0x1c2030, { side: THREE.BackSide, roughness: 1 }), [0, 6, 0], [0, 0, 0]).scale.y = .5;
    add(chamberMade, new THREE.CircleGeometry(R, 48), floorM, [0, .01, 0], [-Math.PI / 2, 0, 0]);
    add(chamberMade, new THREE.RingGeometry(1.4, 1.6, 48), std(0x6a5a3a, { metalness: .6, roughness: .4, emissive: 0x3a2a10, emissiveIntensity: .4 }), [0, .02, 0], [-Math.PI / 2, 0, 0]);
    add(chamberMade, new THREE.CylinderGeometry(.55, .7, 1.8, 20), std(0x5a5e6e, { roughness: .8 }), [0, .9, -LZ]);
    add(chamberMade, new THREE.CylinderGeometry(1.3, 1.45, .3, 24), std(0x4a4e5c, { roughness: .85 }), [0, .15, -LZ]);
  }
  // seven plinths in an arc before you as you come in (angle 0 is straight ahead), the Lantern on its dais beyond
  const ANG = [-90, -60, -30, 0, 30, 60, 90].map(a => a * Math.PI / 180);
  const plinths = ANG.map(a => {
    const p = V(Math.sin(a) * PR, 0, -Math.cos(a) * PR);
    const g = new THREE.Group(); g.position.copy(p); chamber.add(g);
    const made = add(g, new THREE.CylinderGeometry(.45, .55, 1, 14), std(0x5a5e6e, { roughness: .8 }), [0, .5, 0]);
    const bz = new THREE.Group(); bz.position.y = 1; g.add(bz);
    add(bz, new THREE.CylinderGeometry(.42, .22, .26, 16, 1, true), std(0x2a2a30, { metalness: .7, roughness: .4, side: THREE.DoubleSide }), [0, .13, 0]);
    const f = flame(0xff8a2a, 1.5); f.position.y = .4; f.visible = false; bz.add(f);
    const S = { g, f, lit: false, k: 0, color: 0xff8a3a, a, made, bz };
    S.pos = () => f.getWorldPosition(V(0, 0, 0));
    flames.push(S);
    return S;
  });
  // the Great Lantern on its pillar: iron posts and cap round a glass that has stood dark all night
  const cradle = new THREE.Group(); cradle.position.set(0, 1.8, -LZ); chamber.add(cradle);
  const lantern = new THREE.Group(); cradle.add(lantern);
  const lanternIron = std(0x2a2620, { metalness: .8, roughness: .35 });
  add(lantern, new THREE.CylinderGeometry(.5, .56, .1, 6), lanternIron, [0, .05, 0]);
  for (let i = 0; i < 6; i++) { const a = i * Math.PI / 3; add(lantern, new THREE.CylinderGeometry(.025, .025, 1.0, 6), lanternIron, [Math.cos(a) * .44, .58, Math.sin(a) * .44]); }
  add(lantern, new THREE.CylinderGeometry(.18, .52, .34, 6), lanternIron, [0, 1.24, 0]);
  add(lantern, new THREE.TorusGeometry(.12, .025, 6, 16), lanternIron, [0, 1.5, 0]);
  const lanternGlass = add(lantern, new THREE.CylinderGeometry(.42, .42, .98, 6, 1, true), new THREE.MeshPhysicalMaterial({ color: 0xcfe4ff, roughness: .1, transmission: .5, transparent: true, opacity: .28, emissive: 0x000000, side: THREE.DoubleSide, depthWrite: false }), [0, .58, 0]);
  const eternal = flame(0xfff0c0, 1.9); eternal.visible = false; eternal.position.y = .5; cradle.add(eternal);
  const halo = glow(0xffd890, 4.5, .55); halo.position.y = .2; eternal.add(halo);
  // the flame burns inside the Lantern's glass: draw it over the glass and frame, so the glass never hides it
  eternal.traverse(o => { if (o.material) { o.material.depthTest = false; o.renderOrder = 20; } });
  const eternalS = { g: cradle, f: eternal, lit: false, k: 0, color: 0xffe0a0, pos: () => eternal.getWorldPosition(V(0, 0, 0)) };
  flames.push(eternalS);
  glbOnce('maze-chamber.glb').then(s => {
    if (!s) return;
    chamberMade.visible = false; const c2 = s.clone(); chamber.add(c2);
    for (const P of plinths) P.made.visible = false;
    // the rendered chamber brings its own Lantern: use its glass for the moment it lights
    const L = c2.getObjectByName('Lantern');
    if (L) {
      lantern.visible = false;
      let glass = null;
      L.traverse(o => { if (!glass && o.isMesh && o.material && (o.material.transmission > 0 || o.material.transparent)) glass = o.material; });
      if (glass) {
        // plain see-through glass draws far cheaper than transmission
        glass.transmission = 0; glass.transparent = true; glass.opacity = Math.min(glass.opacity ?? 1, .35); glass.depthWrite = false;
        if (!glass.emissive) glass.emissive = new THREE.Color(0);
        st.lanternGlass = { material: glass };
      }
    }
  });
  glbOnce('maze-brazier.glb').then(s => { if (!s) return; for (const P of plinths) { P.bz.children.filter(o => o.isMesh).forEach(o => o.visible = false); const b = s.clone(); b.position.y = -1; P.bz.add(b); } });

  // ---------- the duel's props (as the duelling hall has them) ----------
  const rock = add(scene, new THREE.IcosahedronGeometry(.75, 1), std(0xbfd8f0, { flatShading: true, roughness: .4, metalness: .1, emissive: 0x1a2a3a }), [0, 5.2, -2.6]);
  rock.visible = false;
  const stars = new THREE.Group(); scene.add(stars); stars.visible = false;
  for (let i = 0; i < 5; i++) { const s = glow(0xbfe8ff, .22); s.position.set(Math.cos(i * 1.257) * .55, 0, Math.sin(i * 1.257) * .55); stars.add(s); }
  const shield = add(scene, new THREE.SphereGeometry(1.2, 24, 16), new THREE.MeshBasicMaterial({ color: 0x6fb8ff, transparent: true, opacity: 0, blending: THREE.AdditiveBlending, depthWrite: false, wireframe: true }), [0, 0, 0]);
  const fakeShaft = { material: { emissive: new THREE.Color() } };

  // ---------- camera ----------
  const view = { x: 0, z: 0, yaw: 0, bob: 0, pitch: 0 };
  let duel = null;                                            // { t, knight, opp } while a duel is on
  const st = {
    scene, camera, root, map: M, things, flames, sconces, plinths, eternal: eternalS, chamber, chamberCentre: cc, lantern, lanternGlass,
    view, light: 1, shake: 0, veil: 0, noWand: false,
    centre, CELL, rock,
    opp: null,
    // light a flame (torch, brazier, plinth or the Eternal Flame itself)
    kindle(S, on = true) { S.lit = on; S.f.visible = on; if (S.embers) S.embers.visible = !on; },
    // the duel: move the maze so you stand where the duelling hall's camera does, the knight 4 m in front
    startDuel(t) {
      const kn = t.knight, p = centre(t.x, t.y), d = dirTo(t), yaw0 = view.yaw;
      // your cell is one back from the knight's; face the knight
      const me = V(p.x - DIRS[d][0] * CELL, 0, p.z - DIRS[d][1] * CELL);
      root.position.set(0, 0, 0); root.rotation.set(0, 0, 0); root.updateMatrixWorld();
      const yaw = yawOf(d);
      root.rotation.y = -yaw;
      const m = me.clone().applyAxisAngle(V(0, 1, 0), -yaw);
      root.position.set(-m.x, 0, .6 - m.z);
      root.updateMatrixWorld(true);
      const chest = kn.chest.getWorldPosition(V(0, 0, 0));
      const group = new THREE.Object3D(); group.position.copy(chest); scene.add(group);
      const tip = kn.tip;
      const aura = glow(0xa8f0ff, .01); tip.add(aura);
      const auraLight = new THREE.PointLight(0xa8f0ff, 0, 7); tip.add(auraLight);
      duel = { t, kn, group, aura, auraLight, yaw0 };
      st.opp = { group, tip, aura, auraLight, shield, stars, base: chest.clone(), auto: false, wandMesh: { userData: { shaft: fakeShaft } }, state: 'idle', look: null, windup: 0 };
      view.x = 0; view.z = .6; view.yaw = 0;
      return st.opp;
    },
    endDuel() {
      if (!duel) return;
      const { kn, group, aura, auraLight } = duel;
      kn.tip.remove(aura); kn.tip.remove(auraLight); scene.remove(group);
      // put the maze back where it was, and your eyes with it
      const back = (v) => v.clone().applyMatrix4(root.matrixWorld.clone().invert());
      const eye = back(V(view.x, 0, view.z));
      root.position.set(0, 0, 0); root.rotation.set(0, 0, 0); root.updateMatrixWorld(true);
      view.x = eye.x; view.z = eye.z; view.yaw = duel.yaw0;
      duel = null; st.opp = null; shield.material.opacity = 0; stars.visible = false; rock.visible = false;
    },
    tipWorld() { return duel ? duel.kn.tip.getWorldPosition(V(0, 0, 0)) : V(0, 2, -3); },
    makeBolt(color, size = .7) {
      const g = new THREE.Group();
      g.add(glow(color, size)); g.add(glow(0xffffff, size * .35));
      const l = new THREE.PointLight(color, 10, 6); g.add(l);
      scene.add(g); return g;
    },
    resize() {},
    update(dt, t) {
      // the camera: where the maze scene says your eyes are, with a little bob as you walk
      const sx = (Math.random() - .5) * st.shake * .12, sy = (Math.random() - .5) * st.shake * .12;
      st.shake = Math.max(0, st.shake - dt * 1.6);
      camera.position.set(view.x + sx, EYE + Math.sin(view.bob) * .045 + sy, view.z);
      camera.rotation.set(view.pitch, view.yaw, Math.sin(view.bob * .5) * .006, 'YXZ');
      // your light: brighter and further the more there is of it
      const L = clamp(st.light, 0, 1);
      wandLight.intensity = (2.2 + L * 9) * (1 + Math.sin(t * 9) * .03);
      wandLight.distance = 6 + L * 18;
      near.intensity = .8 + L * 1.2;
      scene.fog.density = lerp(.2, .055, L);
      // flames: flicker, and the pool of real lights goes to the nearest lit ones
      const eyeW = camera.position.clone();
      const lit = [];
      for (const S of flames) {
        if (!S.lit) continue;
        S.f.tick(t);
        S.k = Math.min(1, S.k + dt * 1.5);
        lit.push({ S, d: S.pos().distanceToSquared(eyeW) });
      }
      lit.sort((a, b) => a.d - b.d);
      root.updateMatrixWorld();
      const inv = root.matrixWorld.clone().invert();
      for (let i = 0; i < POOL; i++) {
        const l = pool[i], it = lit[i];
        if (!it) { l.intensity = 0; continue; }
        l.position.copy(it.S.pos()).applyMatrix4(inv); l.position.y -= .1;
        l.color.setHex(it.S.color);
        const big = it.S === eternalS ? 2.4 : it.S.brazier ? 1.6 : 1;
        l.intensity = (9 + Math.sin(t * 13 + i) * .8) * it.S.k * big; l.distance = 10 * big;
      }
      // pick-ups bob and glow
      for (const k in things) {
        const T = things[k];
        if (T.flask && !T.done) { T.flask.position.y = .9 + Math.sin(t * 2 + T.x) * .08; T.flask.rotation.y = t; }
        if (T.inner) T.inner.material.opacity = .18 + Math.sin(t * 1.3 + T.x) * .06;
        if (T.knight) T.knight.update(dt, t, duel && duel.t === T ? st.opp : null);
      }
      if (duel) {
        // the duel's shield and stars sit on the knight
        const kn = duel.kn;
        shield.position.copy(kn.chest.getWorldPosition(V(0, 0, 0))); shield.scale.setScalar(kn.big ? 1.6 : 1.25);
        stars.position.copy(kn.head.getWorldPosition(V(0, 0, 0))).add(V(0, .45, 0));
        shield.rotation.y = t * .8; stars.rotation.y = t * 4;
      }
    },
  };
  // which way you face a thing from (towards it)
  const dirTo = T => (T.from + 2) % 4;
  st.dirTo = dirTo;
  return st;
}

// runes that glow on the hidden wall when Lanternsight (or a close light) finds it
function runeTex() {
  return canvasTex(256, 256, (g, w, h) => {
    g.strokeStyle = 'rgba(170,220,255,1)'; g.lineWidth = 5; g.lineCap = 'round'; g.shadowColor = '#9fd8ff'; g.shadowBlur = 14;
    g.beginPath(); g.arc(w / 2, h / 2, w * .36, 0, Math.PI * 2); g.stroke();
    g.beginPath(); g.arc(w / 2, h / 2, w * .28, 0, Math.PI * 2); g.stroke();
    for (let i = 0; i < 8; i++) {
      const a = i * Math.PI / 4, r1 = w * .29, r2 = w * .35;
      g.beginPath(); g.moveTo(w / 2 + Math.cos(a) * r1, h / 2 + Math.sin(a) * r1); g.lineTo(w / 2 + Math.cos(a + .2) * r2, h / 2 + Math.sin(a + .2) * r2); g.stroke();
    }
    g.beginPath(); g.moveTo(w / 2, h * .3); g.lineTo(w / 2, h * .7); g.moveTo(w * .38, h * .42); g.lineTo(w / 2, h * .3); g.lineTo(w * .62, h * .42); g.stroke();
  });
}

// ====================================================================
// A snow-knight: packed snow, plates of rime-ice, a cracked helm with cold eyes, an icicle greatsword. Made here
// from simple shapes, until media/snow-knight.glb (one node per pose) arrives. Faces +Z (towards you).
// update(dt, t, opp): with opp (a duel is on) it takes up the duel's pose: wound up, staggered, frozen.
function makeKnight(big = false) {
  const g = new THREE.Group();
  const s = big ? 1.4 : 1;
  const body = new THREE.Group(); body.scale.setScalar(s); g.add(body);
  const snow = std(0xe8f0ff, { roughness: .95 }), ice = new THREE.MeshPhysicalMaterial({ color: 0xa8d8ff, roughness: .15, metalness: .1, transmission: .25, thickness: .3, emissive: 0x10283a, emissiveIntensity: .6 });
  const made = new THREE.Group(); body.add(made);
  for (const sx of [-.2, .2]) add(made, new THREE.CylinderGeometry(.16, .2, .95, 10), snow, [sx, .48, 0]);
  add(made, new THREE.SphereGeometry(.42, 16, 12), snow, [0, 1.25, 0]).scale.set(1, 1.25, .8);
  add(made, new THREE.BoxGeometry(.7, .55, .12), ice, [0, 1.32, .3], [-.1, 0, 0]);
  for (const sx of [-.48, .48]) add(made, new THREE.SphereGeometry(.2, 10, 8), ice, [sx, 1.62, 0]);
  const head = new THREE.Group(); head.position.set(0, 1.98, 0); made.add(head);
  add(head, new THREE.SphereGeometry(.25, 14, 10), snow, [0, 0, 0]);
  add(head, new THREE.CylinderGeometry(.27, .29, .36, 12, 1, true), ice, [0, .04, 0]);
  add(head, new THREE.ConeGeometry(.08, .35, 6), ice, [0, .33, 0]);
  const eyeM = new THREE.MeshBasicMaterial({ color: 0xbfefff });
  for (const sx of [-.09, .09]) { add(head, new THREE.SphereGeometry(.035, 8, 6), eyeM, [sx, .02, .24]); const gl = glow(0x9fe8ff, .32, .9); gl.position.set(sx, .02, .27); head.add(gl); }
  // the sword arm: a pivot at the shoulder; the blade's tip is where its spells come from
  const arm = new THREE.Group(); arm.position.set(.45, 1.6, .05); made.add(arm);
  add(arm, new THREE.CylinderGeometry(.09, .11, .7, 8), snow, [0, -.3, 0]);
  const blade = new THREE.Group(); blade.position.set(0, -.62, .1); arm.add(blade);
  add(blade, new THREE.CylinderGeometry(.04, .04, .3, 6), std(0x2a2a34, { metalness: .6 }), [0, 0, 0], [Math.PI / 2, 0, 0]);
  add(blade, new THREE.ConeGeometry(.07, 1.5, 6), ice, [0, 0, .85], [Math.PI / 2, 0, 0]);
  const tip = new THREE.Object3D(); tip.position.set(0, 0, 1.6); blade.add(tip);
  const off = new THREE.Group(); off.position.set(-.45, 1.6, .05); made.add(off);
  add(off, new THREE.CylinderGeometry(.09, .11, .7, 8), snow, [0, -.3, 0]);
  const chest = new THREE.Object3D(); chest.position.set(0, 1.3, .2); body.add(chest);
  const headRef = new THREE.Object3D(); head.add(headRef);
  const aura = glow(0x7fc8ff, 2.6 * s, .18); aura.position.y = 1.3 * s; g.add(aura);
  let poses = null;                                           // from the rendered knight: Pose_idle, Pose_windup, …
  glbOnce('snow-knight.glb').then(sc => {
    if (!sc) return;
    const c2 = sc.clone(); const P = {};
    for (const n of ['idle', 'windup', 'strike', 'stagger', 'fallen']) { const o = c2.getObjectByName('Pose_' + n); if (o) { P[n] = o; o.visible = n === 'idle'; } }
    if (!P.idle) return;
    made.visible = false; body.add(c2); poses = P;
  });
  const K = {
    g, big, chest, head: headRef, tip, fallen: false, fade: 1,
    pose: 'idle', wind: 0, lean: 0,
    update(dt, t, opp) {
      if (K.fallen) {
        K.fade = Math.max(0, K.fade - dt * .5);
        body.scale.y = s * Math.max(.05, K.fade); body.position.y = 0; aura.material.opacity = .18 * K.fade;
        if (poses) { for (const n in poses) poses[n].visible = n === (poses.fallen ? 'fallen' : 'stagger'); }
        if (K.fade <= 0) g.visible = false;
        return;
      }
      const state = opp ? opp.state : 'idle', look = opp ? opp.look : null;
      const w = opp ? opp.windup : 0;
      K.wind += (w - K.wind) * Math.min(1, dt * 8);
      const stag = state === 'stagger' ? 1 : 0;
      K.lean += (stag - K.lean) * Math.min(1, dt * 6);
      // made-here pose: the sword raised by the wind-up, rocked back when staggered, still when frozen
      const frozen = look === 'ice';
      if (!frozen) {
        arm.rotation.x = lerp(-.25, -2.6, K.wind) - K.lean * .4;
        off.rotation.x = -.15 - K.lean * .6;
        body.rotation.x = -K.lean * .22 + Math.sin(t * 1.1) * .015;
        body.position.x = opp ? clamp((opp.group.position.x - opp.base.x) * .4, -.2, .2) : Math.sin(t * .5) * .03;
      }
      ice.emissive.setHex(frozen ? 0x2a6a8a : look === 'wrack' ? 0x5a0a2a : 0x10283a);
      aura.material.opacity = .14 + K.wind * .25 + Math.sin(t * 2) * .03;
      if (poses) {
        const want = state === 'stagger' ? 'stagger' : K.wind > .85 && poses.strike ? 'strike' : K.wind > .15 ? 'windup' : 'idle';
        for (const n in poses) poses[n].visible = n === want;
      }
    },
    fall() { K.fallen = true; },
  };
  return K;
}
