// Your student: a little figure made from the KayKit Adventurers pack by Kay Lousberg (CC0, media/chars/, its
// licence beside the models). Every character in the pack is built on the same skeleton and split into parts
// (head, body, arms, legs, hat, cape), so a head from one and clothes from another go together on one skeleton,
// and all 17 moves kept in media/chars/mage.glb play on any of them.
//
// The colours: each character is painted from one 1024² picture laid out as a grid of 8 × 4 strips, each a soft
// gradient of one colour (skin in the first, hair in the second, eyes and brows in the third, the clothes after).
// A look is drawn by repainting those strips (keeping each strip's own light-to-dark) in the skin, hair and eye
// colours chosen, and the robe in the house colours once the Lantern has chosen (charcoal and grey before).
//
// A look is a small plain object, kept in save.data.look: { skin, hair, eyes, style, outfit, hat }.
import * as THREE from 'three';

const DIR = '/media/chars/';

export const SKIN = ['#fbe0cd', '#f6c09c', '#ecb184', '#dca06e', '#c98b5a', '#b07448', '#94603a', '#7a4c2e', '#613a22', '#4a2b19'];
export const HAIR = ['#1b191b', '#3d2618', '#6b4226', '#9b5a45', '#c4622d', '#d9a957', '#efdcae', '#a9a29a', '#34477e', '#b45a83'];
export const HAIR_NAMES = ['Black', 'Dark brown', 'Brown', 'Auburn', 'Ginger', 'Golden', 'Fair', 'Silver', 'Midnight', 'Rose'];
export const EYES = ['#4a2a16', '#7a5a2a', '#3f7a46', '#3a6fb0', '#6c7884', '#b07a1c'];
export const EYE_NAMES = ['Brown', 'Hazel', 'Green', 'Blue', 'Grey', 'Amber'];
// mouth: where the smile sits on each head (its height, half its width, how far its ends turn up, how thick)
const M_ = [1.37, .09, .03, .017];
export const STYLES = [
  { id: 'short', name: 'Short', file: 'mage', head: 'Mage_Head', mouth: M_ },
  { id: 'long', name: 'Long', file: 'rogue', head: 'Rogue_Head', mouth: M_ },
  { id: 'swept', name: 'Swept back', file: 'knight', head: 'Knight_Head', mouth: M_ },
  { id: 'hood', name: 'Hood up', file: 'rogue_hooded', head: 'Rogue_Head_Hooded', hood: ['11'], mouth: M_ },
];
// The school uniform, in three cuts. Each is the same robe (the mage's long coat, its sleeves and its back panel)
// in the house's colours, worn open over a grey jumper, a white shirt and a tie in the house's stripes; under
// it a pleated skirt, trousers, or shorts with knee socks. The robe is painted into the picture (main: the
// strips that take the house's colour, charcoal before the Sorting; accent: its brighter colour, here the hem);
// what shows down the open front, and the legs, are drawn over it where they sit on the body (see dress()).
const ROBE = { file: 'mage', parts: ['Mage_Body', 'Mage_ArmLeft', 'Mage_ArmRight', 'Mage_LegLeft', 'Mage_LegRight'], cape: 'Mage_Cape', main: ['01', '30', '11', '21'], accent: ['40', '12'], inner: ['71', '22'], leather: ['50'] };
export const OUTFITS = [
  { id: 'skirt', name: 'Robe, jumper and skirt', bottom: 0, ...ROBE },
  { id: 'trousers', name: 'Robe, jumper and trousers', bottom: 1, ...ROBE },
  { id: 'shorts', name: 'Robe, jumper and shorts', bottom: 2, ...ROBE },
];
// the clothes in saves from before the uniform, in its nearest cut
const OLD_OUTFIT = { robe: 'trousers', tunic: 'shorts', winter: 'trousers' };
export const fixLook = look => look && OLD_OUTFIT[look.outfit] ? { ...look, outfit: OLD_OUTFIT[look.outfit] } : look;
export const defaultLook = () => ({ skin: 1, hair: 2, eyes: 0, style: 'short', outfit: 'trousers', hat: true });
export const randomLook = () => ({
  skin: Math.floor(Math.random() * SKIN.length), hair: Math.floor(Math.random() * 8), eyes: Math.floor(Math.random() * EYES.length),
  style: STYLES[Math.floor(Math.random() * STYLES.length)].id, outfit: OUTFITS[Math.floor(Math.random() * OUTFITS.length)].id, hat: Math.random() < .5,
});
const styleOf = look => STYLES.find(s => s.id === look.style) || STYLES[0];
const outfitOf = look => OUTFITS.find(s => s.id === (OLD_OUTFIT[look.outfit] || look.outfit)) || OUTFITS[1];

// the robe's two colours: the house's (darkened for the cloth, bright for the lining and trim), or the plain
// charcoal and grey of a student not yet sorted
const HOUSE_CLOTH = {
  emberhart: ['#8c2a20', '#e2553f'], quillmoor: ['#25407a', '#5b93f0'],
  hearthwell: ['#8a6614', '#e8b93e'], duskthorn: ['#4a2878', '#a56be0'],
};
const PLAIN = ['#34343e', '#8a8a96'];
const mixHex = (a, b, k) => '#' + hex(a).map((v, i) => Math.round(v + (hex(b)[i] - v) * k).toString(16).padStart(2, '0')).join('');
// mix: 0..1 of the way from plain to the house's colours (the Sorting turns them over a moment)
export const robeColours = (house, mix = 1) => HOUSE_CLOTH[house] ? PLAIN.map((c, i) => mixHex(c, HOUSE_CLOTH[house][i], mix)) : PLAIN;

// ---------- loading ----------
let loader = null;
const files = {};
const load = f => files[f] || (files[f] = (loader || (loader = import('three/addons/loaders/GLTFLoader.js').then(({ GLTFLoader }) => new GLTFLoader())))
  .then(L => L.loadAsync(DIR + f + '.glb')));
// everything a look needs, loading ahead (the creator calls this as soon as it opens)
export const preload = () => Promise.all(['mage', ...new Set([...STYLES, ...OUTFITS].map(s => s.file))].map(load)).catch(() => null);

// the original picture of each file, as pixels, once
const pixels = {};
// (lo: at half the size, for the little pictures, which repaint four times as fast)
function pixelsOf(f, gltf, lo = false) {
  const pk = f + (lo ? '.lo' : '');
  if (pixels[pk]) return pixels[pk];
  let img = null;
  gltf.scene.traverse(o => { if (!img && o.isMesh && o.material.map) img = o.material.map.image; });
  const sc = lo ? .5 : 1;
  const cv = document.createElement('canvas'); cv.width = img.width * sc; cv.height = img.height * sc;
  const g = cv.getContext('2d', { willReadFrequently: true }); g.drawImage(img, 0, 0, cv.width, cv.height);
  return (pixels[pk] = { w: cv.width, h: cv.height, data: g.getImageData(0, 0, cv.width, cv.height) });
}
const hex = h => { const n = parseInt(h.slice(1), 16); return [n >> 16 & 255, n >> 8 & 255, n & 255]; };
const lum = (r, g, b) => .2126 * r + .7152 * g + .0722 * b + 1;

// repaint one file's picture for a look: returns a canvas
function paint(f, gltf, look, house, mix = 1, lo = false) {
  const P = pixelsOf(f, gltf, lo), W = P.w, H = P.h, cw = W / 8, ch = H / 4, src = P.data.data;
  const cv = document.createElement('canvas'); cv.width = W; cv.height = H;
  const g = cv.getContext('2d'); const out = new ImageData(new Uint8ClampedArray(src), W, H), d = out.data;
  const refOf = (cx, cy) => { const i = ((Math.floor(cy * ch + ch / 2)) * W + Math.floor(cx * cw + cw * .3)) * 4; return [src[i], src[i + 1], src[i + 2]]; };
  // repaint part of a strip (rows y0..y1 of it, 0..1) in a colour, keeping its light and shade
  // (flat: an even colour with a soft shade top to bottom, for the eyes, whose strip carries a highlight)
  const fill = (cx, cy, colour, y0 = 0, y1 = 1, flat = false) => {
    const ref = refOf(cx, cy), L = lum(...ref), t = hex(colour), ya = Math.floor(cy * ch + y0 * ch), yb = Math.floor(cy * ch + y1 * ch);
    for (let y = ya; y < yb; y++) {
      for (let x = cx * cw; x < (cx + 1) * cw; x++) {
        const i = (y * W + x) * 4, k = flat ? 1.12 - .4 * (y - ya) / (yb - ya) : Math.min(1.7, Math.max(.45, lum(src[i], src[i + 1], src[i + 2]) / L));
        d[i] = t[0] * k; d[i + 1] = t[1] * k; d[i + 2] = t[2] * k;
      }
    }
  };
  const cell = s => [+s[0], +s[1]];
  // skin: every strip painted the same as the face (the hands, here and there, use another)
  const skin0 = refOf(0, 0);
  for (let cy = 0; cy < 4; cy++) for (let cx = 0; cx < 8; cx++) {
    const r = refOf(cx, cy);
    if (Math.abs(r[0] - skin0[0]) + Math.abs(r[1] - skin0[1]) + Math.abs(r[2] - skin0[2]) < 14) fill(cx, cy, SKIN[look.skin] || SKIN[1]);
  }
  const hair = HAIR[look.hair] || HAIR[2];
  const st = styleOf(look), of = outfitOf(look), [cloth, trim] = robeColours(house, mix);
  if (f === st.file) {
    fill(1, 0, hair);
    // the third strip: the brows (in the hair's colour, a shade darker), and at its foot the eyes, which
    // eyesApart() points there
    const brow = hex(hair).map(v => Math.round(v * .7)), browHex = '#' + brow.map(v => v.toString(16).padStart(2, '0')).join('');
    fill(2, 0, browHex, 0, EYE_BAND[0]);
    fill(2, 0, EYES[look.eyes] || EYES[0], EYE_BAND[0], 1, true);
    for (const s of st.hood || []) fill(...cell(s), trim);
  }
  if (f === of.file) {
    for (const s of of.main) fill(...cell(s), cloth);
    for (const s of of.accent) fill(...cell(s), trim);
    for (const s of of.inner || []) fill(...cell(s), UNI.jumper);
    for (const s of of.leather || []) fill(...cell(s), UNI.leather);
  }
  g.putImageData(out, 0, 0);
  // how light each strip is where its colour was taken (in linear light), so that what dress() draws over a
  // strip keeps the strip's own light and shade
  cv.refs = new Float32Array(32);
  for (let cy = 0; cy < 4; cy++) for (let cx = 0; cx < 8; cx++) {
    const i = ((Math.floor(cy * ch + ch / 2)) * W + Math.floor(cx * cw + cw * .3)) * 4;
    const c = new THREE.Color().setRGB(d[i] / 255, d[i + 1] / 255, d[i + 2] / 255, THREE.SRGBColorSpace);
    cv.refs[cy * 8 + cx] = .2126 * c.r + .7152 * c.g + .0722 * c.b;
  }
  return cv;
}

// ---------- the uniform, and the mouth ----------
// What shows down the robe's open front and on the legs is drawn in the shader, by where each point sits on the
// figure as it was modelled (its place before any move bends it), so it moves with the figure in every pose:
//   body: a band down the front between the robe's edges (piped in the house's bright colour): the white shirt
//         and striped tie in the V of a grey jumper, and below the belt the skirt, trousers or shorts;
//   legs: the boots become black school shoes, with trousers, or knee socks under bare knees;
//   head: the mouth, a small smile under the nose, on the skin of the face;
//   skirt: the pleated skirt of the first cut (its own little mesh, hung from the hips), in a grey plaid.
const UNI = { shirt: '#efeadf', jumper: '#55565f', trousers: '#2c2c34', skirt: '#4b4c56', sock: '#5d5e68', shoe: '#1c1a1d', leather: '#4a3326' };
const DRESS_CELLS = { head: ['00'], body: ['01', '30', '71', '40'], legs: ['32', '71'] };
const SHADER_HEAD = `
  // the smile: a short arc, curving up at its ends
  if (vBindN.z > .25 && abs(vBind.x) < uMouth.y) {
    float cy = uMouth.x + uMouth.z * vBind.x * vBind.x / (uMouth.y * uMouth.y);
    float d = abs(vBind.y - cy), t = uMouth.w * (1. - .45 * pow(abs(vBind.x) / uMouth.y, 2.));
    if (d < t) col = uMouthC;
  }`;
const SHADER_BODY = `
  if (vBindN.z > .2 && vBind.z > .12) {
    float y = vBind.y, ax = abs(vBind.x);
    float w = .085 + max(0., 1.02 - y) * .09;                       // the robe's edges, a little wider at the foot
    if (ax < w) {
      if (y > uBelt.y) {                                             // above the belt: jumper, shirt and tie
        float v = (y - uBelt.z) * .62;                               // the jumper's V
        if (ax < v - .02) {
          col = uShirt;
          if (ax < .022 + (uBelt.w - y) * .05 && y < uBelt.w) col = fract((y - vBind.x * .6) * 22.) < .5 ? uCloth : uTrim;
        } else if (ax < v) col = uTrim;
        else col = uJumper;
      } else if (y < uBelt.x) col = uBottomK < .5 ? plaid(vBind) : uTrousers;
      else col = uJumper;
    } else if (ax < w + .024) col = uTrim;                            // the robe's piping
  }`;
const SHADER_LEGS = `
  { float y = vBind.y;
    if (y < uLeg.x) col = uShoe;
    else if (uBottomK > .5 && uBottomK < 1.5) col = uTrousers;
    else if (uBottomK > 1.5 && y > uLeg.z) col = uTrousers;
    else if (y > uLeg.y) col = uSkin;
    else col = y > uLeg.y - .035 ? uTrim : uSock; }`;
const SHADER_SKIRT = `col = plaid(vBind);`;
const PLAID = `
  vec3 plaid(vec3 p) {
    float u = fract(atan(p.x, p.z) / 3.14159 * 4.), v = fract(p.y * 7. + .2);
    vec3 c = uSkirt;
    if (abs(u - .5) < .06 || abs(v - .5) < .05) c = mix(c, uTrim, .45);
    if (abs(u - .5) < .016 || abs(v - .5) < .014) c = mix(c, uCloth, .7);
    return c;
  }`;
// a copy of a file's material for one part, drawing what that part needs over the picture
function dressed(base, role, refs) {
  const m = base.clone();
  const cells = new Float32Array(32);
  for (const s of DRESS_CELLS[role] || []) cells[+s[1] * 8 + +s[0]] = 1;
  const u = m.userData.u = {
    uKind: { value: cells }, uRef: { value: refs }, uMouth: { value: new THREE.Vector4() }, uBelt: { value: new THREE.Vector4(.56, .77, .9, 1.2) },
    uLeg: { value: new THREE.Vector3(.1, .26, .3) }, uBottomK: { value: 1 },
  };
  for (const k of ['Shirt', 'Jumper', 'Trousers', 'Skirt', 'Sock', 'Shoe', 'Skin', 'Cloth', 'Trim', 'MouthC']) u['u' + k] = { value: new THREE.Color() };
  const code = { head: SHADER_HEAD, body: SHADER_BODY, legs: SHADER_LEGS, skirt: SHADER_SKIRT }[role];
  m.onBeforeCompile = sh => {
    Object.assign(sh.uniforms, u);
    sh.vertexShader = 'varying vec3 vBind;\nvarying vec3 vBindN;\n' + sh.vertexShader.replace('#include <begin_vertex>', '#include <begin_vertex>\nvBind = position; vBindN = normal;');
    sh.fragmentShader = `varying vec3 vBind;\nvarying vec3 vBindN;\nuniform float uKind[32];\nuniform float uRef[32];\nuniform vec4 uMouth;\nuniform vec4 uBelt;\nuniform vec3 uLeg;\nuniform float uBottomK;\n`
      + ['Shirt', 'Jumper', 'Trousers', 'Skirt', 'Sock', 'Shoe', 'Skin', 'Cloth', 'Trim', 'MouthC'].map(k => `uniform vec3 u${k};\n`).join('') + PLAID + '\n'
      + sh.fragmentShader.replace('#include <map_fragment>', role === 'skirt' ? `#include <map_fragment>
  { vec3 col = vec3(-1.); ${code} diffuseColor.rgb = col; }` : `#include <map_fragment>
  { int id = int(floor(vMapUv.y * 4.)) * 8 + int(floor(vMapUv.x * 8.));
    if (uKind[id] > .5) {
      float sh = dot(diffuseColor.rgb, vec3(.2126, .7152, .0722)) / max(uRef[id], .002);
      vec3 col = vec3(-1.);
      ${code}
      if (col.x >= 0.) diffuseColor.rgb = col * clamp(sh, .15, 3.);
    } }`);
  };
  m.customProgramCacheKey = () => 'dress-' + role;
  return m;
}
// the mouth: on lighter skin the skin's own colour, much darker and a little redder; on the darkest skins, where a
// darker line would hardly show, a soft rosy brown a little lighter than the skin
const mouthOf = look => {
  const c = hex(SKIN[look.skin] || SKIN[1]), dark = lum(...c) < 95;
  const m = dark ? c.map((v, i) => v + ([150, 70, 62][i] - v) * .55) : [c[0] * .4 + 22, c[1] * .36, c[2] * .36];
  return '#' + m.map(v => Math.round(v).toString(16).padStart(2, '0')).join('');
};
// set a dressed material's colours for a look
function dress(m, look, house, mix, refs, st) {
  const u = m.userData.u; if (!u) return;
  const [cloth, trim] = robeColours(house, mix), of = outfitOf(look);
  if (refs) u.uRef.value = refs;
  u.uShirt.value.set(UNI.shirt); u.uJumper.value.set(UNI.jumper); u.uTrousers.value.set(UNI.trousers); u.uSkirt.value.set(UNI.skirt);
  u.uSock.value.set(UNI.sock); u.uShoe.value.set(UNI.shoe); u.uSkin.value.set(SKIN[look.skin] || SKIN[1]); u.uMouthC.value.set(mouthOf(look));
  u.uCloth.value.set(cloth); u.uTrim.value.set(trim);
  u.uBottomK.value = of.bottom;
  if (st && st.mouth) u.uMouth.value.set(...st.mouth);
}

// The heads paint their brows and their eyes from the same stretch of the third strip (and on some heads an eye
// and its brow are one piece), so to give the eyes a colour of their own they are pointed at the foot of that
// strip (EYE_BAND, which nothing else uses). In a copy of the head where no two triangles share a corner, the
// triangles painted from that strip are split at the widest gap in where they sit in it: the eyes sit lower.
const EYE_BAND = [.8, 1];
const heads = new Map();

// The pack's files keep a hard edge at nearly every fold (each facet of the hat's cone, the cheeks, the robe),
// which in a browser reads as rough, cut-out planes. Its own pictures are drawn smooth, so we are too: corners
// gentler than CREASE are smoothed over, and only the true creases (a hat's brim, a belt, a boot) stay sharp.
const CREASE = 65 * Math.PI / 180;
let creaser = null;
const smoothed = new Map();
const smooth = geo => {
  if (!smoothed.has(geo)) { const g = creaser(geo, CREASE); g.computeBoundingSphere(); smoothed.set(geo, g); }
  return smoothed.get(geo);
};
// soft studio light all round (as the pack's own pictures are lit), with a warm key and a cool rim over it
const envs = new WeakMap();
async function studio(renderer, scene, { key = 1.5, shadow = false } = {}) {
  const { RoomEnvironment } = await import('three/addons/environments/RoomEnvironment.js');
  if (!envs.has(renderer)) { const pm = new THREE.PMREMGenerator(renderer); envs.set(renderer, pm.fromScene(new RoomEnvironment(), .04).texture); pm.dispose(); }
  scene.environment = envs.get(renderer);
  scene.add(new THREE.HemisphereLight(0xfff1dc, 0x2a2440, .45));
  const k = new THREE.DirectionalLight(0xffe6c4, key); k.position.set(2.2, 4.5, 4.5); scene.add(k);
  if (shadow) { k.castShadow = true; k.shadow.mapSize.set(1024, 1024); k.shadow.radius = 4; Object.assign(k.shadow.camera, { left: -2, right: 2, top: 3, bottom: -1, near: .5, far: 15 }); }
  const rim = new THREE.DirectionalLight(0x9fb8ff, 1.1); rim.position.set(-3, 3, -4); scene.add(rim);
  return k;
}
function eyesApart(geo) {
  if (heads.has(geo)) return heads.get(geo);
  const g = geo.index ? geo.toNonIndexed() : geo.clone(), uv = g.attributes.uv, pos = g.attributes.position;
  const inStrip = i => uv.getX(i) >= .25 && uv.getX(i) < .375 && uv.getY(i) < .25;
  const tris = [];
  for (let t = 0; t < uv.count; t += 3) if (inStrip(t) && inStrip(t + 1) && inStrip(t + 2)) tris.push({ t, y: (uv.getY(t) + uv.getY(t + 1) + uv.getY(t + 2)) / 3 });
  if (tris.length > 3) {
    const ys = tris.map(o => o.y).sort((a, b) => a - b);
    let gap = 0, split = ys[0];
    for (let i = 1; i < ys.length; i++) if (ys[i] - ys[i - 1] > gap) { gap = ys[i] - ys[i - 1]; split = (ys[i] + ys[i - 1]) / 2; }
    const eyes = tris.filter(o => o.y > split).flatMap(o => [o.t, o.t + 1, o.t + 2]);
    const y0 = Math.min(...eyes.map(v => pos.getY(v))), y1 = Math.max(...eyes.map(v => pos.getY(v)));
    for (const v of eyes) {
      const k = y1 > y0 ? (y1 - pos.getY(v)) / (y1 - y0) : .5;       // 0 at the top of the eye, 1 at the foot
      uv.setXY(v, .3125, (EYE_BAND[0] + .03 + k * (EYE_BAND[1] - EYE_BAND[0] - .06)) / 4);
    }
    uv.needsUpdate = true;
  }
  g.computeBoundingSphere();
  heads.set(geo, g);
  return g;
}

// ---------- a figure ----------
// figure(look, house) → { root, play(name, opts), setLook(look, house), update(dt), dispose() }
// root stands on the ground at its feet, about 2.4 units tall, facing +Z.
export async function figure(look = defaultLook(), house = null, { lo = false } = {}) {
  const { clone } = await import('three/addons/utils/SkeletonUtils.js');
  if (!creaser) creaser = (await import('three/addons/utils/BufferGeometryUtils.js')).toCreasedNormals;
  const base = await load('mage');
  const root = clone(base.scene);
  let skinned = null;
  root.traverse(o => { if (o.isMesh) { o.visible = false; o.castShadow = true; } if (o.isSkinnedMesh && !skinned) skinned = o; });
  const skeleton = skinned.skeleton, holder = skinned.parent;
  const bones = {}; root.traverse(o => { if (o.isBone) bones[o.name] = o; });
  const mixer = new THREE.AnimationMixer(root);
  const clips = base.animations;
  let parts = [], mats = {}, current = null, files_ = {}, worn = [];
  // the skirt hangs from the hips: a frame there in which it sits where it was cut on the figure as modelled
  const hipsAt = skeleton.bones.indexOf(bones.hips);
  const hips = new THREE.Group(); hips.matrixAutoUpdate = false;
  if (hipsAt >= 0) { hips.matrix.copy(skeleton.boneInverses[hipsAt]); bones.hips.add(hips); }

  async function setLook(lk, hs, mix = 1) {
    look = lk; house = hs;
    const st = styleOf(lk), of = outfitOf(lk);
    const need = [...new Set(['mage', st.file, of.file])];
    const got = Object.fromEntries(await Promise.all(need.map(async f => [f, await load(f)])));
    files_ = got;
    // the pictures, repainted
    const old = mats, oldWorn = worn; mats = {}; worn = [];
    for (const f of need) {
      const cv = paint(f, got[f], lk, hs, mix, lo), tex = new THREE.CanvasTexture(cv);
      tex.flipY = false; tex.colorSpace = THREE.SRGBColorSpace; tex.anisotropy = 4;
      mats[f] = new THREE.MeshStandardMaterial({ map: tex, roughness: .62, metalness: 0, envMapIntensity: .7 });
      mats[f].userData.refs = cv.refs;
    }
    for (const m of Object.values(old)) { m.map.dispose(); m.dispose(); }
    for (const m of oldWorn) m.dispose();
    // a part's own copy of its file's material, where it has the uniform or the mouth drawn on it
    const wear = (f, role) => {
      const m = dressed(mats[f], role, mats[f].userData.refs);
      m.userData.file = f; dress(m, lk, hs, mix, null, st); worn.push(m); return m;
    };
    const roleOf = name => name === st.head ? 'head' : /_Body$/.test(name) ? 'body' : /_Leg(Left|Right)$/.test(name) ? 'legs' : null;
    // the parts: off with the old, on with the new, each bound to this figure's one skeleton
    for (const p of parts) { p.parent && p.parent.remove(p); }
    parts = [];
    const take = (f, name) => {
      const src = got[f].scene.getObjectByName(name);
      if (!src) return;
      if (src.isSkinnedMesh) {
        const role = roleOf(name), mat = role && (role === 'head' || f === of.file) ? wear(f, role) : mats[f];
        const m = new THREE.SkinnedMesh(name === styleOf(look).head ? eyesApart(smooth(src.geometry)) : smooth(src.geometry), mat);
        m.name = name; m.position.copy(src.position); m.quaternion.copy(src.quaternion); m.scale.copy(src.scale);
        holder.add(m); m.bind(skeleton, src.bindMatrix); m.castShadow = true;
        parts.push(m);
      } else if (src.isMesh) {
        // a cape or a hat: hung from the bone of the same name on this skeleton
        const bone = bones[src.parent && src.parent.name];
        if (!bone) return;
        const m = new THREE.Mesh(smooth(src.geometry), mats[f]);
        m.name = name; m.position.copy(src.position); m.quaternion.copy(src.quaternion); m.scale.copy(src.scale);
        bone.add(m); parts.push(m);
      }
    };
    take(st.file, st.head);
    for (const p of of.parts) take(of.file, p);
    if (of.cape) take(of.file, of.cape);
    if (lk.hat && st.id !== 'hood') take('mage', 'Mage_Hat');
    take('mage', '1H_Wand');
    if (of.bottom === 0) {
      const m = new THREE.Mesh(skirtGeometry(), wearSkirt());
      m.name = 'Uniform_Skirt'; m.castShadow = true; hips.add(m); parts.push(m);
    }
    function wearSkirt() {
      const m = dressed(new THREE.MeshStandardMaterial({ roughness: .8, metalness: 0, envMapIntensity: .7 }), 'skirt', null);
      dress(m, lk, hs, mix, null, st); worn.push(m); return m;
    }
  }
  await setLook(look, house);

  function play(name, { once = false, fade = .3, then = 'Idle' } = {}) {
    const clip = THREE.AnimationClip.findByName(clips, name);
    if (!clip) return;
    const a = mixer.clipAction(clip);
    a.reset(); a.setLoop(once ? THREE.LoopOnce : THREE.LoopRepeat); a.clampWhenFinished = once;
    if (current && current !== a) a.crossFadeFrom(current, fade, false);
    a.play(); current = a;
    if (once && then) {
      const done = e => { if (e.action !== a) return; mixer.removeEventListener('finished', done); if (current === a) play(then, { fade: .4 }); };
      mixer.addEventListener('finished', done);
    }
  }
  play('Idle');
  // repaint the same parts in the house's colours, mix of the way there (for the Sorting)
  function tint(hs, mix = 1) {
    house = hs;
    for (const [f, m] of Object.entries(mats)) {
      const cv = paint(f, files_[f], look, hs, mix, lo), img = m.map.image;
      img.getContext('2d').drawImage(cv, 0, 0); m.map.needsUpdate = true; m.userData.refs = cv.refs;
    }
    for (const m of worn) dress(m, look, hs, mix, m.userData.file && mats[m.userData.file].userData.refs, styleOf(look));
  }
  return {
    root, play, setLook, tint, get look() { return look; },
    update: dt => mixer.update(dt),
    dispose() { mixer.stopAllAction(); for (const m of Object.values(mats)) { m.map.dispose(); m.dispose(); } for (const m of worn) m.dispose(); root.removeFromParent(); },
  };
}

// the pleated skirt: a short flared tube, cut where it peeps from under the robe and falls to the knee
let skirtGeo = null;
function skirtGeometry() {
  if (skirtGeo) return skirtGeo;
  const N = 96, top = .62, foot = .27;
  const g = new THREE.CylinderGeometry(1, 1, top - foot, N, 4, true);
  const p = g.attributes.position;
  for (let i = 0; i < p.count; i++) {
    const k = (p.getY(i) + (top - foot) / 2) / (top - foot);       // 0 at the hem, 1 at the waist
    const a = Math.atan2(p.getX(i), p.getZ(i));
    const pleat = 1 + .045 * Math.abs(Math.sin(a * 9)) * (1 - k * .7);
    const rx = (.37 + (1 - k) * .13) * pleat, rz = (.31 + (1 - k) * .13) * pleat;
    p.setXYZ(i, Math.sin(a) * rx, foot + k * (top - foot), Math.cos(a) * rz + .01);
  }
  g.computeVertexNormals();
  return (skirtGeo = g);
}

// ---------- a little stage of its own ----------
// mirror(canvas, look, house): the figure on a lit plinth in its own canvas, facing you and swaying a little.
export async function mirror(canvas, look, house, { turn = true, zoom = 1, plinth: stand = true, yaw: yaw0 = 0 } = {}) {
  const renderer = new THREE.WebGLRenderer({ canvas, antialias: true, alpha: true });
  renderer.setPixelRatio(Math.min(2, devicePixelRatio)); renderer.outputColorSpace = THREE.SRGBColorSpace;
  renderer.toneMapping = THREE.ACESFilmicToneMapping; renderer.toneMappingExposure = 1;
  renderer.shadowMap.enabled = true; renderer.shadowMap.type = THREE.PCFSoftShadowMap;
  const scene = new THREE.Scene();
  const cam = new THREE.PerspectiveCamera(26, 1, .1, 50);
  await studio(renderer, scene, { shadow: true });
  const plinth = new THREE.Mesh(new THREE.CylinderGeometry(1.05, 1.15, .16, 48), new THREE.MeshStandardMaterial({ color: 0x3a2a22, roughness: .6 }));
  plinth.position.y = -.08; plinth.receiveShadow = true; if (stand) scene.add(plinth);
  const ring = new THREE.Mesh(new THREE.TorusGeometry(1.08, .025, 8, 64), new THREE.MeshStandardMaterial({ color: 0xe8c36a, metalness: .8, roughness: .3, emissive: 0x3a2a08 }));
  ring.rotation.x = Math.PI / 2; ring.position.y = .005; if (stand) scene.add(ring);
  const fig = await figure(look, house);
  scene.add(fig.root);
  // it faces you and sways a little, as you would in a mirror; drag to turn it round, and it comes back to face you
  let yaw = yaw0, sway = turn, drag = null, alive = true, t = 0, back = null, z = zoom, zTo = zoom;
  const frame = () => {
    const w = canvas.clientWidth || 300, h = canvas.clientHeight || 400;
    if (canvas.width !== Math.round(w * renderer.getPixelRatio())) { renderer.setSize(w, h, false); cam.aspect = w / h; cam.updateProjectionMatrix(); }
    const dist = 7.8 / z; cam.position.set(0, 1.75 + (z - 1) * .2, dist); cam.lookAt(0, 1.3 + (z - 1) * .8, 0);
  };
  canvas.addEventListener('pointerdown', e => { drag = e.clientX; clearTimeout(back); canvas.setPointerCapture(e.pointerId); });
  canvas.addEventListener('pointermove', e => { if (drag === null) return; yaw += (e.clientX - drag) * .012; drag = e.clientX; });
  const up = () => {
    if (drag === null) return;
    drag = null; yaw = Math.atan2(Math.sin(yaw), Math.cos(yaw));
    if (sway) { sway = false; back = setTimeout(() => { sway = true; }, 2500); }
  };
  canvas.addEventListener('pointerup', up); canvas.addEventListener('pointercancel', up);
  let last = performance.now();
  const loop = now => {
    if (!alive) return;
    const dt = Math.min(.05, (now - last) / 1000); last = now; t += dt;
    z += (zTo - z) * Math.min(1, dt * 3.2);
    if (sway && drag === null) yaw += (.42 * Math.sin(t * .45) - yaw) * Math.min(1, dt * 1.6);
    fig.root.rotation.y = yaw; fig.update(dt);
    frame(); renderer.render(scene, cam);
    requestAnimationFrame(loop);
  };
  requestAnimationFrame(loop);
  return {
    fig,
    face() { yaw = yaw0; sway = false; },
    turn(on) { sway = on; },
    // the glass moves in to the face (for the skin, hair and eyes) or back to the whole figure (for the clothes)
    focus(on) { zTo = on === 'face' ? 1.7 : zoom; },
    dispose() { alive = false; clearTimeout(back); fig.dispose(); renderer.dispose(); renderer.forceContextLoss?.(); },
  };
}

// ---------- little pictures of the figure, for the fitting mirror's choices ----------
// One hidden stage, one figure, posed once: each picture repaints it in a look and photographs it, one at a time.
let shooter = null, queue = Promise.resolve();
const shot = {};
export function portrait(look, house = null, view = 'face') {
  const k = JSON.stringify([look, house, view]);
  if (shot[k]) return shot[k];
  shot[k] = queue = queue.then(async () => {
    if (!shooter) {
      const canvas = document.createElement('canvas'); canvas.width = 200; canvas.height = 240;
      const r = new THREE.WebGLRenderer({ canvas, antialias: true, alpha: true, preserveDrawingBuffer: true });
      r.outputColorSpace = THREE.SRGBColorSpace; r.toneMapping = THREE.ACESFilmicToneMapping; r.toneMappingExposure = 1.1;
      const scene = new THREE.Scene();
      await studio(r, scene, { key: 1.4 });
      const cam = new THREE.PerspectiveCamera(24, 200 / 240, .1, 50);
      const fig = await figure(look, house, { lo: true });
      scene.add(fig.root); fig.update(.9);
      shooter = { r, scene, cam, fig, canvas };
    }
    const S = shooter;
    await S.fig.setLook({ ...look }, house);
    S.fig.root.rotation.y = view === 'face' ? .32 : .42;
    if (view === 'face' && look.hat && look.style !== 'hood') { S.cam.position.set(.1, 2.35, 5.1); S.cam.lookAt(0, 2.12, 0); }
    else if (view === 'face') { S.cam.position.set(.08, 2.02, 3.7); S.cam.lookAt(0, 1.84, 0); }
    else { S.cam.position.set(0, 1.5, 7.1); S.cam.lookAt(0, 1.3, 0); }
    S.r.render(S.scene, S.cam);
    return S.canvas.toDataURL('image/png');
  }).catch(e => { delete shot[k]; throw e; });
  return shot[k];
}
