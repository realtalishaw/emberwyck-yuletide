// Emberwyck by night, in three dimensions: the scene behind the title and the other night screens.
//
// A castle on a crag in a frozen loch, reached by a long arched bridge, with mountains behind and a
// pinewood all round. It is all built in code. The moon casts real shadows across the snow, the
// windows and the fairy lights glow (a bloom pass), and the camera drifts very slowly so the whole
// thing has depth. The castle's parts are borrowed from real ones in Scotland and Ireland: see the
// notes in castle.js, which draws the flat picture used when a computer cannot do 3D.
import * as THREE from 'three';
import { EffectComposer } from 'three/addons/postprocessing/EffectComposer.js';
import { RenderPass } from 'three/addons/postprocessing/RenderPass.js';
import { UnrealBloomPass } from 'three/addons/postprocessing/UnrealBloomPass.js';
import { OutputPass } from 'three/addons/postprocessing/OutputPass.js';
import { ShaderPass } from 'three/addons/postprocessing/ShaderPass.js';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';

const TAU = Math.PI * 2;
const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
const smooth = t => t * t * (3 - 2 * t);
const step = (a, b, v) => smooth(clamp((v - a) / (b - a), 0, 1));
const lerp = (a, b, t) => a + (b - a) * t;
function rng(seed) {
  return () => { seed = (seed + 0x6D2B79F5) | 0; let t = Math.imul(seed ^ seed >>> 15, 1 | seed); t = t + Math.imul(t ^ t >>> 7, 61 | t) ^ t; return ((t ^ t >>> 14) >>> 0) / 4294967296; };
}
// Smooth noise in two dimensions, and two ways of piling it up: soft (fbm) and sharp-crested (ridged).
function makeNoise(R) {
  const p = new Uint8Array(512);
  for (let i = 0; i < 256; i++) p[i] = i;
  for (let i = 255; i > 0; i--) { const j = Math.floor(R() * (i + 1)); [p[i], p[j]] = [p[j], p[i]]; }
  for (let i = 0; i < 256; i++) p[i + 256] = p[i];
  const h = (x, y) => p[p[x & 255] + (y & 255)] / 255;
  const n2 = (x, y) => {
    const xi = Math.floor(x), yi = Math.floor(y), u = smooth(x - xi), v = smooth(y - yi);
    return lerp(lerp(h(xi, yi), h(xi + 1, yi), u), lerp(h(xi, yi + 1), h(xi + 1, yi + 1), u), v);
  };
  const fbm = (x, y, oct = 5) => { let a = .5, f = 1, s = 0, n = 0; for (let i = 0; i < oct; i++) { s += a * n2(x * f, y * f); n += a; a *= .5; f *= 2.03; } return s / n; };
  const ridged = (x, y, oct = 5) => { let a = .5, f = 1, s = 0, n = 0; for (let i = 0; i < oct; i++) { const v = 1 - Math.abs(n2(x * f, y * f) * 2 - 1); s += a * v * v; n += a; a *= .5; f *= 2.1; } return s / n; };
  return { n2, fbm, ridged };
}
function canvasTex(w, h, paint, { repeat = false, srgb = true } = {}) {
  const c = document.createElement('canvas'); c.width = w; c.height = h;
  paint(c.getContext('2d'), w, h);
  const t = new THREE.CanvasTexture(c);
  if (repeat) t.wrapS = t.wrapT = THREE.RepeatWrapping;
  if (srgb) t.colorSpace = THREE.SRGBColorSpace;
  t.anisotropy = 8;
  return t;
}
// A painted height-map (white high, black low) turned into a normal map, so a surface catches the light as
// if it were rough. (Three's own bump maps are not used anywhere here: on a wall seen exactly edge-on they
// can give a pixel that is not a number at all, and the glow pass then smears that one pixel into a black
// frame — a flicker.)
function normalTex(w, h, paint, steep = 2) {
  const c = document.createElement('canvas'); c.width = w; c.height = h;
  const g = c.getContext('2d'); paint(g, w, h);
  const src = g.getImageData(0, 0, w, h).data, out = g.createImageData(w, h), o = out.data;
  const at = (x, y) => src[(((y + h) % h) * w + (x + w) % w) * 4] / 255;
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    const dx = (at(x + 1, y) - at(x - 1, y)) * steep, dy = (at(x, y + 1) - at(x, y - 1)) * steep, l = Math.hypot(dx, dy, 1), k = (y * w + x) * 4;
    o[k] = (-dx / l * .5 + .5) * 255; o[k + 1] = (dy / l * .5 + .5) * 255; o[k + 2] = (1 / l * .5 + .5) * 255; o[k + 3] = 255;
  }
  g.putImageData(out, 0, 0);
  const t = new THREE.CanvasTexture(c); t.wrapS = t.wrapT = THREE.RepeatWrapping; t.anisotropy = 8;
  return t;
}
// where the pointer is, −1…1, so the view can lean a little toward it
const pointer = { x: 0, y: 0 };
addEventListener('pointermove', e => { pointer.x = e.clientX / innerWidth * 2 - 1; pointer.y = e.clientY / innerHeight * 2 - 1; });

const VIEWS = {
  title: { pos: [0, 13, 306], look: [0, 51, 0], exposure: 1, side: 0 },       // the castle, square on
  aside: { pos: [0, 17, 340], look: [0, 52, 0], exposure: .6, side: .75 },     // further off, dimmer, and to one side of a panel
  // arriving by train: first from far across the frozen loch, low over the ice…
  shore: { pos: [-34, 7, 560], look: [0, 44, 0], exposure: .78, side: 0 },
  // …then gliding slowly in, rising, until the castle towers overhead (rate: how quickly the camera gets there)
  arrive: { pos: [-6, 20, 236], look: [0, 60, 0], exposure: 1.08, side: 0, rate: .3 },
};

export function buildCastle(renderer, { view = 'title' } = {}) {
  const R = rng(20261207), noise = makeNoise(R);
  const scene = new THREE.Scene();
  scene.fog = new THREE.FogExp2(0x1b2b5e, .00128);
  const camera = new THREE.PerspectiveCamera(30, 1, 2, 6000);   // a long lens: the castle fills the frame and the hills crowd in behind
  scene.add(camera);
  const shadowed = m => { m.castShadow = true; m.receiveShadow = true; return m; };
  const put = (parent, geo, mat, x = 0, y = 0, z = 0) => { const m = shadowed(new THREE.Mesh(geo, mat)); m.position.set(x, y, z); parent.add(m); return m; };

  // ---------- textures ----------
  const dotTex = canvasTex(64, 64, g => {
    const gr = g.createRadialGradient(32, 32, 0, 32, 32, 32);
    gr.addColorStop(0, 'rgba(255,255,255,1)'); gr.addColorStop(.25, 'rgba(255,255,255,.65)'); gr.addColorStop(.6, 'rgba(255,255,255,.13)'); gr.addColorStop(1, 'rgba(255,255,255,0)');
    g.fillStyle = gr; g.fillRect(0, 0, 64, 64);
  });
  const glow = (color, size, opacity = 1) => {
    const s = new THREE.Sprite(new THREE.SpriteMaterial({ map: dotTex, color, transparent: true, opacity, blending: THREE.AdditiveBlending, depthWrite: false, fog: false }));
    s.scale.setScalar(size); return s;
  };
  // Small lights: stars, lamps, fairy lights, far-off snow. A light only a pixel or two across flickers as
  // the view drifts (it pops from one pixel to the next, and the glow makes it worse), so each of these is
  // drawn as a soft round point that is never smaller than `min` pixels, and dimmed to make up for it when
  // it has had to be drawn bigger than it is. `list` holds [x, y, z, r, g, b, size, twinkle]: size is in
  // metres, or in pixels (on a window 900 tall) when `flat`; twinkle runs 0 (steady) to 1.
  const eye = { px: { value: 1700 }, k: { value: 1 }, t: { value: 0 }, lively: { value: matchMedia('(prefers-reduced-motion: reduce)').matches ? 0 : 1 } };
  const sparks = (parent, list, { flat = false, min = 6 } = {}) => {
    const n = list.length, pos = new Float32Array(n * 3), tint = new Float32Array(n * 3), aux = new Float32Array(n * 4);
    list.forEach(([x, y, z, r, g, b, size, tw = 0], i) => { pos.set([x, y, z], i * 3); tint.set([r, g, b], i * 3); aux.set([size, R() * TAU, 1.1 + R() * 2.6, tw], i * 4); });
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.BufferAttribute(pos, 3)); geo.setAttribute('tint', new THREE.BufferAttribute(tint, 3)); geo.setAttribute('aux', new THREE.BufferAttribute(aux, 4));
    const pts = new THREE.Points(geo, new THREE.ShaderMaterial({
      transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, fog: false,
      uniforms: { px: eye.px, k: eye.k, t: eye.t, lively: eye.lively, inPixels: { value: flat ? 1 : 0 }, least: { value: min } },
      vertexShader: `attribute vec3 tint; attribute vec4 aux; uniform float px, k, t, lively, inPixels, least; varying vec3 c;
void main(){
  vec4 mv = modelViewMatrix * vec4(position, 1.); gl_Position = projectionMatrix * mv;
  float want = inPixels > .5 ? aux.x * k : aux.x * px / max(1., -mv.z), size = max(want, least * k);
  float twinkle = 1. - lively * aux.w * (.5 + .5 * sin(t * aux.z + aux.y));
  c = tint * twinkle * (want * want) / (size * size);
  gl_PointSize = size;
}`,
      fragmentShader: `varying vec3 c; void main(){ vec2 q = gl_PointCoord - .5; float a = exp(-dot(q, q) * 20.) - .0067; if (a <= 0.) discard; gl_FragColor = vec4(c * a, 1.); }`,
    }));
    pts.frustumCulled = false; parent.add(pts); return pts;
  };
  // coursed stone: rows of blocks, no two quite the same shade
  const paintStone = (g, w, h, bump) => {
    const P = rng(4242);                                   // the same courses in the picture and in its relief
    g.fillStyle = bump ? '#3a3a3a' : '#5d6076'; g.fillRect(0, 0, w, h);
    const rows = 12, bh = h / rows;
    for (let r = 0; r < rows; r++) for (let x = -80; x < w;) {
      const bw = 44 + P() * 44, v = 150 + P() * 90, t = .78 + P() * .34;
      g.fillStyle = bump ? `rgb(${v},${v},${v})` : `rgb(${Math.round(132 * t)},${Math.round(136 * t)},${Math.round(160 * t)})`;
      g.fillRect(x + (r % 2 ? 22 : 0) + 1.5, r * bh + 1.5, bw - 3, bh - 3);
      x += bw;
    }
    for (let i = 0; i < 5200; i++) { g.fillStyle = `rgba(${P() < .5 ? '0,0,0' : '255,255,255'},${P() * .09})`; g.fillRect(P() * w, P() * h, 2, 2); }
  };
  const stoneMap = canvasTex(512, 512, (g, w, h) => paintStone(g, w, h, false), { repeat: true });
  const stoneRelief = normalTex(512, 512, (g, w, h) => paintStone(g, w, h, true), 1.6), relief = (x = 1) => new THREE.Vector2(x, x);
  const iceMap = canvasTex(512, 512, (g, w, h) => {
    g.fillStyle = '#20355f'; g.fillRect(0, 0, w, h);
    for (let i = 0; i < 260; i++) {                        // drifts of blown snow lying on the ice
      const x = R() * w, y = R() * h, rx = 14 + R() * 70, gr = g.createRadialGradient(x, y, 0, x, y, rx);
      gr.addColorStop(0, `rgba(196,212,246,${.1 + R() * .28})`); gr.addColorStop(1, 'rgba(196,212,246,0)');
      g.fillStyle = gr; g.save(); g.translate(x, y); g.scale(1, .34); g.translate(-x, -y); g.fillRect(x - rx, y - rx, rx * 2, rx * 2); g.restore();
    }
    g.strokeStyle = 'rgba(210,225,255,.16)'; g.lineWidth = 1;
    for (let i = 0; i < 26; i++) { let x = R() * w, y = R() * h; g.beginPath(); g.moveTo(x, y); for (let k = 0; k < 5; k++) { x += (R() - .5) * 90; y += (R() - .5) * 90; g.lineTo(x, y); } g.stroke(); }
  }, { repeat: true });
  iceMap.repeat.set(7, 7);

  // ---------- materials ----------
  // Any surface whose facing is worked out pixel by pixel (relief, or flat facets) can come out with no
  // facing at all on a face seen exactly edge-on, and that pixel then lights up as "not a number". `safe`
  // gives such a pixel a plain facing instead.
  const safe = m => {
    m.onBeforeCompile = sh => { sh.fragmentShader = sh.fragmentShader.replace('#include <normal_fragment_maps>', '#include <normal_fragment_maps>\n{ float nn = dot(normal, normal); if (!(nn > .25 && nn < 4.)) normal = vec3(0., 0., 1.); }'); };
    return m;
  };
  const stoneM = safe(new THREE.MeshStandardMaterial({ map: stoneMap, normalMap: stoneRelief, normalScale: relief(1), color: 0xa9adc6, roughness: .96 }));
  const harlM = safe(new THREE.MeshStandardMaterial({ map: stoneMap, normalMap: stoneRelief, normalScale: relief(.75), color: 0xcdb2bd, roughness: .96 }));   // the keep, rose-harled like Craigievar
  const darkStoneM = safe(new THREE.MeshStandardMaterial({ map: stoneMap, normalMap: stoneRelief, normalScale: relief(1), color: 0x6b6f8a, roughness: .98 }));
  const slateM = new THREE.MeshStandardMaterial({ color: 0x222a44, roughness: .72 });
  const snowM = new THREE.MeshStandardMaterial({ color: 0xf1f5ff, roughness: .86, emissive: 0x16224a, emissiveIntensity: .35 });
  const woodM = new THREE.MeshStandardMaterial({ color: 0x2c2018, roughness: 1 });
  const giltM = new THREE.MeshStandardMaterial({ color: 0xd9b25c, roughness: .35, metalness: .7, emissive: 0x5a4212 });
  const hot = (r, g, b) => { const m = new THREE.MeshBasicMaterial({ fog: false }); m.color.setRGB(r, g, b); m.toneMapped = false; return m; };
  const litM = hot(2.6, 1.55, .62), lit2M = hot(2.1, 1.1, .4), dimM = new THREE.MeshBasicMaterial({ color: 0x0a0f24 });
  // stone textures repeat about every `tile` metres, whatever the size of the piece
  const tiled = (geo, su, sv) => { const uv = geo.attributes.uv; for (let i = 0; i < uv.count; i++) uv.setXY(i, uv.getX(i) * su, uv.getY(i) * sv); return geo; };
  const TILE = 13;

  // ---------- the sky ----------
  const sky = new THREE.Mesh(new THREE.SphereGeometry(4200, 40, 20), new THREE.ShaderMaterial({
    side: THREE.BackSide, depthWrite: false, fog: false,
    uniforms: { top: { value: new THREE.Color(0x02040f) }, mid: { value: new THREE.Color(0x0a1638) }, low: { value: new THREE.Color(0x27407e) } },
    vertexShader: 'varying vec3 d; void main(){ d = normalize(position); gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.); }',
    fragmentShader: 'uniform vec3 top, mid, low; varying vec3 d; void main(){ float h = clamp(d.y, 0., 1.); vec3 c = mix(low, mid, smoothstep(0., .2, h)); c = mix(c, top, smoothstep(.16, .7, h)); gl_FragColor = vec4(c, 1.); }',
  }));
  scene.add(sky);
  {
    const stars = [];
    for (let i = 0; i < 1500; i++) {
      const a = R() * TAU, e = Math.asin(.03 + R() * .97), r = 3900, b = .5 + R() * R() * 2.4, warm = R() < .2;
      stars.push([Math.cos(a) * Math.cos(e) * r, Math.sin(e) * r, Math.sin(a) * Math.cos(e) * r, b * (warm ? 1 : .86), b * .93, b * (warm ? .8 : 1), 3 + R() * R() * 4.5, R() < .5 ? .45 : .15]);
    }
    sparks(scene, stars, { flat: true, min: 6.5 });
  }
  // the northern lights: a ribbon of light that folds and wanders along an arc of the sky
  const aurora = new THREE.Mesh(new THREE.CylinderGeometry(3300, 3300, 1500, 120, 1, true, Math.PI * .5, Math.PI), new THREE.ShaderMaterial({
    side: THREE.DoubleSide, transparent: true, depthWrite: false, fog: false, blending: THREE.AdditiveBlending, toneMapped: false,
    uniforms: { t: { value: 0 }, power: { value: .55 } },
    vertexShader: 'varying vec2 u; void main(){ u = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.); }',
    fragmentShader: `uniform float t, power; varying vec2 u;
float hash(vec2 p){ return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
float noise(vec2 p){ vec2 i = floor(p), f = fract(p); f = f * f * (3. - 2. * f); return mix(mix(hash(i), hash(i + vec2(1, 0)), f.x), mix(hash(i + vec2(0, 1)), hash(i + vec2(1, 1)), f.x), f.y); }
float fbm(vec2 p){ float a = .5, s = 0.; for (int i = 0; i < 4; i++) { s += a * noise(p); p *= 2.02; a *= .5; } return s; }
void main(){
  float x = u.x, y = u.y;
  float c = .3 + .3 * (fbm(vec2(x * 4. + t * .012, t * .02)) - .5) * 2.;
  float edge = smoothstep(c - .1, c, y) * (1. - smoothstep(c, c + .55, y));
  float rays = .45 + .55 * noise(vec2(x * 150. + fbm(vec2(x * 9., t * .05)) * 7., t * .1));
  float fold = smoothstep(.25, .75, fbm(vec2(x * 6. - t * .02, y * 1.2 + t * .008)));
  float a = edge * rays * fold * smoothstep(0., .1, x) * smoothstep(1., .9, x);
  vec3 col = mix(vec3(.12, 1., .5), vec3(.5, .28, 1.), smoothstep(c + .02, c + .4, y));
  gl_FragColor = vec4(col * a * power, a);
}`,
  }));
  aurora.position.y = 1150; scene.add(aurora);
  // the moon, low over the hills to the left of the castle
  const MOON = new THREE.Vector3(-250, 372, -1270);
  const moonTex = canvasTex(256, 256, (g, w) => {
    const gr = g.createRadialGradient(w * .42, w * .4, 0, w / 2, w / 2, w / 2);
    gr.addColorStop(0, '#fffef4'); gr.addColorStop(.8, '#f4eed6'); gr.addColorStop(.97, '#d8d2ba'); gr.addColorStop(1, 'rgba(216,210,186,0)');
    g.fillStyle = gr; g.beginPath(); g.arc(w / 2, w / 2, w / 2, 0, TAU); g.fill();
    for (const [x, y, r] of [[.36, .4, .09], [.6, .58, .13], [.56, .3, .055], [.4, .68, .07], [.7, .4, .04], [.3, .55, .035]]) { g.fillStyle = 'rgba(120,116,104,.42)'; g.beginPath(); g.arc(x * w, y * w, r * w, 0, TAU); g.fill(); }
  });
  const moonM = new THREE.MeshBasicMaterial({ map: moonTex, transparent: true, fog: false, depthWrite: false }); moonM.toneMapped = false; moonM.color.setRGB(1.08, 1.06, .98);
  const moon = new THREE.Mesh(new THREE.CircleGeometry(62, 48), moonM); moon.position.copy(MOON); scene.add(moon);
  const halo = glow(0x9db8ff, 560, .3); halo.position.copy(MOON); scene.add(halo);

  // ---------- light ----------
  scene.add(new THREE.HemisphereLight(0x8ea6ff, 0x1c2550, .7));
  const moonLight = new THREE.DirectionalLight(0xc3d2ff, 2.5);
  const LDIR = new THREE.Vector3(-.9, .4, .1).normalize();   // raking in from the left, so every shadow runs out across the snow
  moonLight.target.position.set(0, 0, 70); moonLight.position.copy(moonLight.target.position).addScaledVector(LDIR, 640);
  moonLight.castShadow = true;
  Object.assign(moonLight.shadow.camera, { left: -330, right: 330, top: 330, bottom: -330, near: 10, far: 1500 });
  moonLight.shadow.mapSize.set(4096, 4096); moonLight.shadow.bias = -.0004; moonLight.shadow.normalBias = .7;
  scene.add(moonLight, moonLight.target);
  const fill = new THREE.DirectionalLight(0x7f98f0, .95); fill.position.set(-120, 190, 420); scene.add(fill);   // the snow throwing moonlight back at the walls that face us

  // ---------- the land ----------
  // Inside the loch the ground is under the ice; round it the land rolls, and beyond it the mountains rise.
  const lochD = (x, z) => Math.hypot((x - 10) / 340, (z + 6) / 136) + (noise.fbm(x * .011 + 3, z * .011 + 9) - .5) * .3;
  const H = (x, z) => {
    const shore = step(1, 1.24, lochD(x, z)), n = noise.fbm(x * .0065 + 7, z * .0065 + 3);
    let h = -3 + shore * (6 + n * (z > 70 ? 9 : 18));
    const far = step(190, 470, -z), side = step(430, 760, Math.abs(x)) * step(-120, 110, -z);
    const m = Math.max(far, side * .85);
    if (m > 0) {
      const gap = 1 - .55 * Math.exp(-(((x + 210) / 150) ** 2));           // a saddle in the hills where the moon sits
      h += m * gap * (34 + 250 * noise.ridged(x * .0027 + 11, z * .0027 + 5));
    }
    if (z > 205) h = lerp(h, 6.5, step(205, 268, z));                      // level ground where we stand
    return h;
  };
  {
    const S = 2400, N = 300, geo = new THREE.PlaneGeometry(S, S, N, N); geo.rotateX(-Math.PI / 2); geo.translate(0, 0, -260);
    const pos = geo.attributes.position;
    for (let i = 0; i < pos.count; i++) pos.setY(i, H(pos.getX(i), pos.getZ(i)));
    geo.computeVertexNormals();
    const nor = geo.attributes.normal, col = new Float32Array(pos.count * 3);
    for (let i = 0; i < pos.count; i++) {
      // snow wherever it can lie; bare rock on the steep faces of the mountains
      const s = step(.58, .8, nor.getY(i) + (noise.n2(pos.getX(i) * .05, pos.getZ(i) * .05) - .5) * .16);
      col.set([lerp(.2, .9, s), lerp(.22, .93, s), lerp(.31, 1, s)], i * 3);
    }
    geo.setAttribute('color', new THREE.BufferAttribute(col, 3));
    const grain = normalTex(256, 256, (g, w, h) => {      // wind-ripples and soft hummocks, so the moonlight has something to catch
      g.fillStyle = '#808080'; g.fillRect(0, 0, w, h);
      for (let i = 0; i < 900; i++) {
        const x = R() * w, y = R() * h, r = 5 + R() * 26, v = R() < .5 ? 255 : 0, gr = g.createRadialGradient(x, y, 0, x, y, r);
        gr.addColorStop(0, `rgba(${v},${v},${v},${.05 + R() * .1})`); gr.addColorStop(1, `rgba(${v},${v},${v},0)`);
        g.fillStyle = gr;
        for (const ox of [-w, 0, w]) for (const oy of [-h, 0, h]) { g.save(); g.translate(x + ox, y + oy); g.scale(1.9, 1); g.fillRect(-r, -r, r * 2, r * 2); g.restore(); }
      }
    }, 3);
    grain.repeat.set(70, 70);
    const land = new THREE.Mesh(geo, safe(new THREE.MeshStandardMaterial({ vertexColors: true, roughness: .9, emissive: 0x10193a, emissiveIntensity: .4, normalMap: grain, normalScale: new THREE.Vector2(.8, .8) })));
    land.receiveShadow = true; scene.add(land);
  }
  const ice = new THREE.Mesh(new THREE.PlaneGeometry(1500, 900), new THREE.MeshStandardMaterial({ map: iceMap, roughnessMap: iceMap, roughness: .5, metalness: .25, color: 0xb9c8ee }));
  ice.rotation.x = -Math.PI / 2; ice.position.set(10, 0, -6); ice.receiveShadow = true; scene.add(ice);
  // light lying on the ice: the castle's windows, and the moon's long glitter
  const streaks = (w, h, n, colour, wide) => canvasTex(w, h, g => {
    for (let i = 0; i < n; i++) {
      const x = w / 2 + (R() + R() + R() - 1.5) * w * wide, y = R() * h * .85, len = 18 + R() * 90, gr = g.createLinearGradient(0, y, 0, y + len);
      gr.addColorStop(0, `rgba(${colour},${.2 + R() * .5})`); gr.addColorStop(1, `rgba(${colour},0)`);
      g.fillStyle = gr; g.fillRect(x, y, 1.5 + R() * 3.5, len);
    }
    const fade = g.createLinearGradient(0, 0, 0, h); fade.addColorStop(0, 'rgba(0,0,0,0)'); fade.addColorStop(1, 'rgba(0,0,0,1)');
    g.globalCompositeOperation = 'destination-out'; g.fillStyle = fade; g.fillRect(0, 0, w, h);
  });
  const lie = (tex, w, d, x, z, ry, opacity) => {
    const m = new THREE.Mesh(new THREE.PlaneGeometry(w, d), new THREE.MeshBasicMaterial({ map: tex, transparent: true, opacity, blending: THREE.AdditiveBlending, depthWrite: false }));
    m.rotation.set(-Math.PI / 2, 0, ry); m.position.set(x, .12, z); scene.add(m); return m;
  };
  lie(streaks(256, 256, 220, '255,190,110', .3), 130, 80, -4, 88, 0, .95);
  lie(streaks(128, 512, 260, '200,220,255', .16), 60, 420, -44, 60, .16, .5);

  // ---------- the crag ----------
  const TOP = 21;                                           // the height of the plateau the castle stands on
  {
    // Cliffs and ledges: the rock climbs in four broken steps, sheer for most of each and shelving in at
    // the top of it, so the snow has somewhere to lie.
    let geo = new THREE.CylinderGeometry(31, 50, TOP + 4, 110, 34, false); geo.translate(0, (TOP - 4) / 2, 0);
    const pos = geo.attributes.position, STEPS = 4;
    for (let i = 0; i < pos.count; i++) {
      const x = pos.getX(i), y = pos.getY(i), z = pos.getZ(i), r = Math.hypot(x, z);
      if (r < .5) continue;
      const nx = x / r, nz = z / r, top = step(TOP - 2.5, TOP, y);                      // leave the rim of the plateau true
      let u = clamp((y + 4) / (TOP + 4) + (noise.fbm(nx * 2.6 + 9, nz * 2.6 + 4) - .5) * .34, 0, 1);
      u = lerp(u, 1, top) * STEPS;
      const stepped = (Math.floor(u) + step(.7, 1, u - Math.floor(u))) / STEPS;
      const bulge = (1 - top) * ((noise.fbm(nx * 3.4 + 20 + y * .05, nz * 3.4 + y * .08) - .45) * .34 + (noise.n2(nx * 15 + y * .2, nz * 15 + y * .4) - .5) * .09);
      const rr = lerp(52, 31, Math.min(1, stepped)) * (1 + bulge);
      pos.setXYZ(i, nx * rr, y, nz * rr);
    }
    geo.computeVertexNormals();
    const nor = geo.attributes.normal, col = new Float32Array(pos.count * 3);
    for (let i = 0; i < pos.count; i++) {
      // snow by the lie of the land at each point (so it runs along the ledges), rock in bands like strata
      const x = pos.getX(i), y = pos.getY(i), z = pos.getZ(i);
      const sn = step(.5, .7, nor.getY(i) + (noise.n2(x * .4, z * .4 + y) - .5) * .2), v = (.86 + .28 * noise.n2(y * .6 + x * .03, z * .03 + 3)) * (.9 + R() * .2);
      col.set([lerp(.2 * v, .9, sn), lerp(.215 * v, .93, sn), lerp(.3 * v, 1, sn)], i * 3);
    }
    geo.setAttribute('color', new THREE.BufferAttribute(col, 3));
    const crag = shadowed(new THREE.Mesh(geo, safe(new THREE.MeshStandardMaterial({ vertexColors: true, flatShading: true, roughness: .95 })))); scene.add(crag);
    put(scene, new THREE.CylinderGeometry(31.4, 31.8, .9, 72), snowM, 0, TOP - .1, 0);        // snow on the plateau
  }

  // ---------- the castle ----------
  const castle = new THREE.Group(); castle.position.y = TOP; scene.add(castle);
  const blocks = { stone: [], snow: [], dark: [] };          // every small box (merlons, corbels, snow caps), drawn in three batches
  const M4 = new THREE.Matrix4(), Q = new THREE.Quaternion(), UP = new THREE.Vector3(0, 1, 0);
  const block = (kind, x, y, z, w, h, d, ry = 0) => blocks[kind].push(new THREE.Matrix4().compose(new THREE.Vector3(x, y, z), Q.clone().setFromAxisAngle(UP, ry), new THREE.Vector3(w, h, d)));
  const lancetGeo = (() => { const s = new THREE.Shape(); s.moveTo(-.5, -.5); s.lineTo(-.5, .12); s.quadraticCurveTo(-.5, .42, 0, .5); s.quadraticCurveTo(.5, .42, .5, .12); s.lineTo(.5, -.5); s.closePath(); return new THREE.ShapeGeometry(s, 6); })();
  // a window at (x, y, z) on a wall facing `ry`
  const windowAt = (x, y, z, w, h, ry = 0, on = true, big = false) => {
    const m = new THREE.Mesh(lancetGeo, on ? (big ? litM : lit2M) : dimM); m.scale.set(w, h, 1); m.position.set(x, y, z); m.rotation.y = ry; castle.add(m);
    if (on && big) { const g = glow(0xffb45a, h * 2.6, .32); g.position.set(x + Math.sin(ry) * .6, y, z + Math.cos(ry) * .6); castle.add(g); }
  };
  const box = (x, z, w, h, d, y0 = 0, mat = stoneM) => put(castle, tiled(new THREE.BoxGeometry(w, h, d), Math.max(w, d) / TILE, h / TILE), mat, x, y0 + h / 2, z);
  // a round tower from y0 up `h`, `r` across at the top and a little stouter at the foot
  const drum = (x, z, r, h, y0 = 0, mat = stoneM, foot = 1.05) => put(castle, tiled(new THREE.CylinderGeometry(r, r * foot, h, 28), TAU * r / TILE, h / TILE), mat, x, y0 + h / 2, z);
  // a cone of a roof with its eaves at `y`, snow lying on the top of it
  const spire = (x, z, r, h, y, snow = .8) => {
    put(castle, new THREE.ConeGeometry(r, h, 28), slateM, x, y + h / 2, z);
    put(castle, new THREE.CylinderGeometry(r * 1.02, r * .96, .35, 28), slateM, x, y + .1, z);
    put(castle, new THREE.ConeGeometry(r * snow * 1.08, h * snow, 28), snowM, x, y + h - h * snow / 2 + .12, z);
    put(castle, new THREE.SphereGeometry(.28, 8, 6), giltM, x, y + h + .25, z);
  };
  const turret = (x, z, r, h, roof, y0 = 0, mat = stoneM) => { drum(x, z, r, h, y0, mat); spire(x, z, r * 1.24, roof, y0 + h); };
  // windows up the side of a round tower that faces us
  const drumWindows = (x, z, r, ys, w = .75, h = 1.5) => ys.forEach((y, i) => { const a = (i % 3 - 1) * .5 + .1; windowAt(x + Math.sin(a) * (r + .12), y, z + Math.cos(a) * (r + .12), w, h, a, R() < .72); });
  const prism = (w, h, d) => { const s = new THREE.Shape(); s.moveTo(-w / 2, 0); s.lineTo(w / 2, 0); s.lineTo(0, h); s.closePath(); const g = new THREE.ExtrudeGeometry(s, { depth: d, bevelEnabled: false }); g.translate(0, 0, -d / 2); return g; };
  // a steep roof with crow-stepped gables at both ends; `ry` turns its ridge
  const gabled = (x, z, w, d, h, y, ry = 0, mat = stoneM) => {
    const g = new THREE.Group(); g.position.set(x, y, z); g.rotation.y = ry; castle.add(g);
    put(g, prism(w, h, d), slateM);
    const sn = put(g, prism(w * .86, h * .9, d * .97), snowM, 0, h * .13, 0); sn.scale.set(1.04, 1.03, 1);
    const n = 5, cap = w * .13, sx = (w * 1.06 / 2 - cap / 2) / (n - 1), dy = h * 1.1 / n, left = [];
    for (let i = 0; i < n; i++) { const px = -w * 1.06 / 2 + i * sx; left.push([px, (i + 1) * dy]); if (i < n - 1) left.push([px + sx, (i + 1) * dy]); }
    const s = new THREE.Shape(); s.moveTo(-w * 1.06 / 2, 0);
    for (const [px, py] of left) s.lineTo(px, py);
    for (const [px, py] of [...left].reverse()) s.lineTo(-px, py);
    s.lineTo(w * 1.06 / 2, 0); s.closePath();
    const slab = tiled(new THREE.ExtrudeGeometry(s, { depth: 1, bevelEnabled: false }), 1 / TILE, 1 / TILE);
    for (const side of [-1, 1]) {
      put(g, slab, mat, 0, 0, side * d / 2 - .5);
      for (let i = 0; i < n; i++) for (const m of [-1, 1]) put(g, new THREE.BoxGeometry(i < n - 1 ? sx : cap, .28, 1.2), snowM, m * (w * 1.06 / 2 - i * sx - (i < n - 1 ? sx : cap) / 2) * (i < n - 1 ? 1 : 0), (i + 1) * dy + .12, side * d / 2);
    }
    return g;
  };
  // Irish battlements along a straight run: each merlon a small stair, with snow on its top step
  const battlement = (x1, z1, x2, z2, y, thick = 1.7) => {
    const len = Math.hypot(x2 - x1, z2 - z1), n = Math.max(1, Math.round(len / 2.5)), ry = Math.atan2(-(z2 - z1), x2 - x1);
    for (let i = 0; i < n; i++) {
      const t = (i + .5) / n, x = lerp(x1, x2, t), z = lerp(z1, z2, t);
      block('stone', x, y + .4, z, 1.5, .8, thick, ry); block('stone', x, y + 1.15, z, .78, .8, thick, ry); block('snow', x, y + 1.63, z, .92, .2, thick + .14, ry);
    }
  };
  const ringBattlement = (x, z, r, y, n) => { for (let i = 0; i < n; i++) { const a = i / n * TAU, px = x + Math.cos(a) * r, pz = z + Math.sin(a) * r; block('stone', px, y + .45, pz, 1.1, .9, .9, -a + Math.PI / 2); block('snow', px, y + .98, pz, 1.2, .18, 1, -a + Math.PI / 2); } };

  // the towers at the back, tallest of all
  turret(-5, -19, 3.8, 60, 19); drumWindows(-5, -19, 3.8, [52, 44, 34]);
  turret(15, -18, 3.2, 47, 14); drumWindows(15, -18, 3.2, [40, 31]);
  turret(-15, -17, 3, 41, 13); drumWindows(-15, -17, 3, [35, 26]);

  // the round tower, slender and tapering, with its cap of stone
  put(castle, tiled(new THREE.CylinderGeometry(2.7, 3.7, 52, 28), TAU * 3 / TILE, 52 / TILE), stoneM, -23, 26, -3);
  spire(-23, -3, 3.3, 8.5, 52, .86); drumWindows(-23, -3, 2.9, [48.5, 48.5, 48.5, 34, 20], .7, 1.4);

  // the keep: a tower house, plain below and corbelled out above
  const K = { x: 6, z: -4, w: 21, d: 17, h: 37 };
  box(K.x, K.z, K.w, K.h, K.d, 0, harlM);
  for (let i = 0; i < 3; i++) box(K.x, K.z, K.w + .5 + i * .55, .5, K.d + .5 + i * .55, K.h + i * .5, i % 2 ? harlM : darkStoneM);
  box(K.x, K.z, K.w + 1.6, 6.5, K.d + 1.6, K.h + 1.5, harlM);
  gabled(K.x, K.z, K.w + 1.6, K.d + 1.6, 13.5, K.h + 8, 0, harlM);
  box(K.x - 4, K.z - 3, 2.2, 7, 2.2, K.h + 14, harlM); block('snow', K.x - 4, K.h + 21.1, K.z - 3, 2.6, .3, 2.6);
  for (const [sx, sz] of [[-1, 1], [1, 1], [-1, -1], [1, -1]]) {                             // a pepper-pot turret on every corner
    const x = K.x + sx * (K.w / 2 + .5), z = K.z + sz * (K.d / 2 + .5);
    const corbel = put(castle, new THREE.ConeGeometry(2.5, 4, 20), darkStoneM, x, K.h - 1.4, z); corbel.rotation.x = Math.PI;
    turret(x, z, 2.5, 9, 7.5, K.h + .6, harlM);
    if (sz > 0) windowAt(x, K.h + 5.6, z + 2.6, .7, 1.4, 0, true);
  }
  for (let r = 0; r < 5; r++) for (let c = 0; c < 3; c++) windowAt(K.x - 6 + c * 6, 6.5 + r * 6.6, K.z + K.d / 2 + .1, 1.05, 2, 0, R() < .66);
  windowAt(K.x - 4.5, K.h + 4.6, K.z + K.d / 2 + .92, 1, 1.9, 0, true); windowAt(K.x + 4.5, K.h + 4.6, K.z + K.d / 2 + .92, 1, 1.9, 0, true);
  windowAt(K.x, K.h + 12.6, K.z + K.d / 2 + 1.36, 1.3, 2.6, 0, true, true);
  // its stair tower, with the school's pennant flying from the top
  turret(K.x + 11.5, K.z + 9.5, 4.3, 56, 17, 0, harlM); drumWindows(K.x + 11.5, K.z + 9.5, 4.3, [50, 41, 32, 23, 14], .8, 1.7);
  put(castle, new THREE.CylinderGeometry(.09, .09, 7, 6), woodM, K.x + 11.5, 76, K.z + 9.5);
  const flag = new THREE.Mesh(new THREE.PlaneGeometry(4.6, 2.3, 8, 1), new THREE.MeshStandardMaterial({ color: 0xc2202f, side: THREE.DoubleSide, roughness: .8, emissive: 0x4a0a12 }));
  flag.geometry.translate(2.3, 0, 0); flag.position.set(K.x + 11.5, 78.2, K.z + 9.5); castle.add(flag);

  // the great hall: a long roof, and tall pointed windows full of candlelight
  const HALL = { x: -11, z: 11, w: 27, d: 11, h: 16 };
  box(HALL.x, HALL.z, HALL.w, HALL.h, HALL.d);
  gabled(HALL.x, HALL.z, HALL.d + .8, HALL.w, 9, HALL.h, Math.PI / 2);
  for (let i = 0; i < 6; i++) { const x = HALL.x - HALL.w / 2 + 1 + i * 5; box(x, HALL.z + HALL.d / 2 + .6, 1.3, 14.6, 1.4, 0, darkStoneM); block('snow', x, 14.8, HALL.z + HALL.d / 2 + .6, 1.5, .3, 1.6); }
  for (let i = 0; i < 5; i++) windowAt(HALL.x - HALL.w / 2 + 3.5 + i * 5, 10.6, HALL.z + HALL.d / 2 + .12, 2, 7.2, 0, true, true);
  drum(HALL.x, HALL.z, .8, 3, HALL.h + 8.4); spire(HALL.x, HALL.z, 1.3, 6.5, HALL.h + 11.4);

  // the east tower: an Irish tower house, with a caphouse and a turret on its corner
  const E = { x: 23.5, z: -2, w: 11.5, h: 33 };
  box(E.x, E.z, E.w, E.h, E.w);
  box(E.x, E.z, E.w + 1.5, 1.3, E.w + 1.5, E.h, darkStoneM);
  for (const [a, b, c, d2] of [[-1, 1, 1, 1], [1, 1, 1, -1], [1, -1, -1, -1], [-1, -1, -1, 1]]) battlement(E.x + a * (E.w / 2 + .3), E.z + b * (E.w / 2 + .3), E.x + c * (E.w / 2 + .3), E.z + d2 * (E.w / 2 + .3), E.h + 1.3);
  box(E.x - 1, E.z - 1, 6, 4.5, 6, E.h + 1.3); gabled(E.x - 1, E.z - 1, 6.6, 6.6, 4.6, E.h + 5.8);
  turret(E.x + E.w / 2, E.z + E.w / 2, 1.9, 9, 6, E.h - 1.5);
  windowAt(E.x - 1, 25, E.z + E.w / 2 + .1, 1.7, 3.6, 0, true, true);
  for (const [dx, y, on] of [[-3, 17, 1], [2.5, 12, 0], [-1, 7, 1], [3, 22, 1]]) windowAt(E.x + dx, y, E.z + E.w / 2 + .1, 1, 1.9, 0, !!on);

  // the curtain wall round the edge of the crag, with a turret where it turns
  const GATE = Math.atan2(-.62, .78), ring = [];
  for (let i = 0; i < 16; i++) { const a = GATE + (i + .5) / 16 * TAU, r = 28.2 + (R() - .5) * 1.6; ring.push([Math.sin(a) * r, Math.cos(a) * r]); }
  ring.forEach(([x1, z1], i) => {
    const [x2, z2] = ring[(i + 1) % ring.length], len = Math.hypot(x2 - x1, z2 - z1), ry = Math.atan2(-(z2 - z1), x2 - x1);
    if (i === ring.length - 1) return;                                                       // the gap is the gatehouse
    const w = put(castle, tiled(new THREE.BoxGeometry(len + .4, 5.6, 1.7), len / TILE, 5.6 / TILE), stoneM, (x1 + x2) / 2, 2, (z1 + z2) / 2); w.rotation.y = ry;
    battlement(x1, z1, x2, z2, 4.8);
    if (i % 4 === 2) { turret(x2, z2, 2.4, 9.5, 5.6, -.6); windowAt(x2 + Math.sin(Math.atan2(x2, z2)) * 2.5, 6.2, z2 + Math.cos(Math.atan2(x2, z2)) * 2.5, .7, 1.4, Math.atan2(x2, z2), true); }
  });

  // the gatehouse, where the bridge comes in
  const BR = { ax: Math.sin(GATE) * 31, az: Math.cos(GATE) * 31, bx: -196, bz: 126, ay: TOP + .6, by: 6 };
  BR.len = Math.hypot(BR.bx - BR.ax, BR.bz - BR.az); BR.ry = Math.atan2(-(BR.bz - BR.az), BR.bx - BR.ax);
  {
    const g = new THREE.Group(); g.position.set(Math.sin(GATE) * 28.4, 0, Math.cos(GATE) * 28.4); g.rotation.y = BR.ry + Math.PI / 2; castle.add(g);
    put(g, tiled(new THREE.BoxGeometry(9, 11, 4.4), 9 / TILE, 11 / TILE), stoneM, 0, 5.5, 0);
    for (const s of [-1, 1]) {
      put(g, tiled(new THREE.CylinderGeometry(3.1, 3.3, 15, 24), TAU * 3 / TILE, 15 / TILE), stoneM, s * 5.6, 7.5, .6);
      put(g, new THREE.ConeGeometry(3.9, 7.5, 24), slateM, s * 5.6, 18.75, .6); put(g, new THREE.ConeGeometry(3.9 * .86, 6, 24), snowM, s * 5.6, 19.6, .6);
      const w = new THREE.Mesh(lancetGeo, lit2M); w.scale.set(.8, 1.6, 1); w.position.set(s * 5.6, 10.5, 3.95); g.add(w);
      const lamp = glow(0xffb45a, 7, .55); lamp.position.set(s * 2.9, 5.6, 2.9); g.add(lamp); sparks(g, [[s * 2.9, 5.6, 2.6, 2.6, 1.55, .62, 1.3]]);
    }
    for (let i = 0; i < 4; i++) { put(g, new THREE.BoxGeometry(1.3, 1.5, 4.6), stoneM, -3.4 + i * 2.27, 11.7, 0); put(g, new THREE.BoxGeometry(1.45, .2, 4.8), snowM, -3.4 + i * 2.27, 12.55, 0); }
    const arch = new THREE.Mesh(lancetGeo, litM); arch.scale.set(4.2, 7, 1); arch.position.set(0, 3.5, 2.25); g.add(arch);
    const wash = glow(0xffa64a, 26, .5); wash.position.set(0, 4, 4); g.add(wash);
    const wreath = put(g, new THREE.TorusGeometry(1.15, .34, 8, 20), new THREE.MeshStandardMaterial({ color: 0x1f6a3e, roughness: .9, emissive: 0x0c2a18 }), 0, 9, 2.4);
    wreath.castShadow = false;
    for (let i = 0; i < 6; i++) put(g, new THREE.SphereGeometry(.2, 6, 5), hot(1.9, .22, .2), Math.cos(i / 6 * TAU) * 1.15, 9 + Math.sin(i / 6 * TAU) * 1.15, 2.75);
    const l = new THREE.PointLight(0xffa850, 320, 70, 2); l.position.set(0, 4, 7); g.add(l);
  }

  // ---------- the bridge ----------
  {
    const { len, ay, by } = BR, top = u => lerp(ay, by, u / len), s = new THREE.Shape();
    s.moveTo(0, -4); s.lineTo(len, -4); s.lineTo(len, top(len)); s.lineTo(0, top(0)); s.closePath();
    const SPAN = 17, PIER = 5.5, n = Math.floor((len - 10) / (SPAN + PIER));
    for (let i = 0; i < n; i++) {
      const u0 = 9 + i * (SPAN + PIER), spring = top(u0 + SPAN / 2) - 2.6 - SPAN / 2;
      if (spring < -2) continue;
      const hole = new THREE.Path(); hole.moveTo(u0, -3.5); hole.lineTo(u0, spring); hole.absarc(u0 + SPAN / 2, spring, SPAN / 2, Math.PI, 0, true); hole.lineTo(u0 + SPAN, -3.5); hole.closePath();
      s.holes.push(hole);
    }
    const geo = tiled(new THREE.ExtrudeGeometry(s, { depth: 5.4, bevelEnabled: false, curveSegments: 14 }), 1 / TILE, 1 / TILE); geo.translate(0, 0, -2.7);
    const g = new THREE.Group(); g.position.set(BR.ax, 0, BR.az); g.rotation.y = BR.ry; scene.add(g);
    put(g, geo, stoneM);
    const slope = Math.atan2(by - ay, len);
    for (const side of [-1, 1]) {
      const wall = put(g, tiled(new THREE.BoxGeometry(len, 1.3, .6), len / TILE, .2), stoneM, len / 2, (ay + by) / 2 + .6, side * 2.5); wall.rotation.z = slope;
      const cap = put(g, new THREE.BoxGeometry(len, .22, .8), snowM, len / 2, (ay + by) / 2 + 1.36, side * 2.5); cap.rotation.z = slope;
    }
    const road = put(g, new THREE.BoxGeometry(len, .3, 4.4), snowM, len / 2, (ay + by) / 2 + .12, 0); road.rotation.z = slope;
    // a lantern on every pier, and a string of coloured lights between them
    const cols = [[2.4, .35, .3], [2.3, 1.6, .5], [.4, 2, .8], [.5, .9, 2.4]], lit = [];
    for (let i = 0; i <= n; i++) {
      const u = 6.2 + i * (SPAN + PIER), y = top(u);
      for (const side of [-1, 1]) {
        put(g, new THREE.CylinderGeometry(.09, .12, 3.2, 6), woodM, u, y + 2.7, side * 2.5);
        lit.push([u, y + 4.4, side * 2.5, 2.6, 1.55, .62, 1.5]);
        if (side > 0) { const gl = glow(0xffb45a, 8.5, .6); gl.position.set(u, y + 4.4, side * 2.5); g.add(gl); }
        if (i < n) for (let k = 1; k < 9; k++) { const t = k / 9, c = cols[(k + i) % 4]; lit.push([u + t * (SPAN + PIER), lerp(y, top(u + SPAN + PIER), t) + 4.1 - Math.sin(t * Math.PI) * 1.3, side * 2.5, c[0], c[1], c[2], .8, .35]); }
      }
    }
    sparks(g, lit);
  }

  // ---------- trees ----------
  // One pine, a metre tall: seven shaggy tiers, green at the fringe and loaded with snow above.
  const pineGeo = (() => {
    const parts = [], green = [.03, .105, .068], white = [.9, .94, 1];
    const TIERS = 9, SEG = 14;
    for (let k = 0; k < TIERS; k++) {
      const r = .34 * (1 - k / (TIERS + .9)) ** .92, hgt = .225, y0 = .1 + k * .0885;
      let c = new THREE.ConeGeometry(r, hgt, SEG, 3, true); c.translate(0, y0 + hgt / 2, 0);
      const p = c.attributes.position, tips = Array.from({ length: SEG + 1 }, (_, i) => (i % 2 ? .74 : 1.14) + (R() - .5) * .22);
      tips[SEG] = tips[0];                                                                      // the seam
      for (let i = 0; i < p.count; i++) {
        const t = (p.getY(i) - y0) / hgt;
        if (t > .7) continue;
        const a = Math.atan2(p.getX(i), p.getZ(i)), j = lerp(1, tips[Math.round(((a / TAU) % 1 + 1) % 1 * SEG)], 1 - t / .7);
        p.setXYZ(i, p.getX(i) * j, p.getY(i) - (t < .02 ? (j - .9) * .05 : 0), p.getZ(i) * j);   // the long boughs droop at the tip
      }
      c.rotateY(k * .7 + R());
      c = c.toNonIndexed(); c.computeVertexNormals(); c.deleteAttribute('uv');
      const q = c.attributes.position, col = new Float32Array(q.count * 3);
      for (let i = 0; i < q.count; i += 3) {
        const t = ((q.getY(i) + q.getY(i + 1) + q.getY(i + 2)) / 3 - y0) / hgt, s = step(.22, .5, t + (R() - .5) * .3);
        for (let v = 0; v < 3; v++) col.set([lerp(green[0], white[0], s), lerp(green[1], white[1], s), lerp(green[2], white[2], s)], (i + v) * 3);
      }
      c.setAttribute('color', new THREE.BufferAttribute(col, 3)); parts.push(c);
    }
    const trunk = new THREE.CylinderGeometry(.028, .045, .16, 6).toNonIndexed(); trunk.translate(0, .08, 0); trunk.computeVertexNormals(); trunk.deleteAttribute('uv');
    const tc = new Float32Array(trunk.attributes.position.count * 3); for (let i = 0; i < tc.length; i += 3) tc.set([.13, .09, .07], i);
    trunk.setAttribute('color', new THREE.BufferAttribute(tc, 3)); parts.push(trunk);
    return mergeGeometries(parts);
  })();
  const pineM = safe(new THREE.MeshStandardMaterial({ vertexColors: true, flatShading: true, roughness: .92, side: THREE.DoubleSide }));
  {
    const spots = [[-42, 204, 31], [-22, 263, 19], [53, 204, 30], [27, 268, 16], [78, 186, 27], [-104, 178, 24], [108, 176, 25]];   // the ones that frame the view
    for (let i = 0; i < 9000 && spots.length < 950; i++) {
      const x = (R() - .5) * 1500, z = -420 + R() * 700, h = H(x, z);
      if (h < 1.6 || h > 105) continue;
      if (z > 108 && x > -150 - (z - 108) * .3 && x < 47 + (z - 108) * .12) continue;              // keep the view of the castle and the bridge open
      if (Math.hypot(x - BR.bx, z - BR.bz) < 16) continue;                                       // and the end of the bridge
      const wood = noise.fbm(x * .009 + 40, z * .009 + 2), edge = lochD(x, z);
      if (wood < (edge < 1.5 ? .4 : .5) && R() > .06) continue;
      spots.push([x, z, 9 + R() * 12 + (z > 100 ? 4 : 0)]);
    }
    const im = new THREE.InstancedMesh(pineGeo, pineM, spots.length), s = new THREE.Vector3(), e = new THREE.Euler();
    spots.forEach(([x, z, h], i) => { e.set((R() - .5) * .05, R() * TAU, (R() - .5) * .05); s.set(h * (.85 + R() * .3), h, h * (.85 + R() * .3)); im.setMatrixAt(i, M4.compose(new THREE.Vector3(x, H(x, z) - .4, z), Q.setFromEuler(e), s)); });
    im.castShadow = true; im.receiveShadow = true; scene.add(im);
  }
  // A tree dressed for Christmas: a big pine wound with coloured lights that twinkle, a star on top.
  const twinklers = [];
  const dressed = (parent, x, y, z, h, n) => {
    const t = shadowed(new THREE.Mesh(pineGeo, pineM)); t.scale.set(h * 1.05, h, h * 1.05); t.position.set(x, y, z); parent.add(t);
    const palette = [[1.9, .16, .13], [1.8, 1.1, .22], [.16, 1.5, .45], [.22, .55, 2], [1.5, 1.4, 1.2]];
    const lit = [];
    for (let i = 0; i < n; i++) {
      const u = (i + .5) / n, a = i * 2.39996, py = h * (.13 + .8 * u), r = h * 1.05 * .34 * (1 - u * .93) * (.93 + R() * .1), c = palette[i % 5];
      lit.push([x + Math.cos(a) * r, y + py, z + Math.sin(a) * r, c[0] * 1.5, c[1] * 1.5, c[2] * 1.5, h * .046, .7]);
    }
    sparks(parent, lit);
    const star = new THREE.Mesh(new THREE.OctahedronGeometry(h * .045, 0), hot(2.4, 1.9, .7)); star.position.set(x, y + h * 1.03, z); parent.add(star);
    const sg = glow(0xffd98a, h * .5, .6); sg.position.copy(star.position); parent.add(sg);
    twinklers.push({ star, sg });
  };
  dressed(castle, 9, 0, 19, 17, 150);                                                            // in the courtyard, tall enough to show over the wall
  const yard = new THREE.PointLight(0xffb060, 170, 90, 2); yard.position.set(7, 12, 23); castle.add(yard);
  const FT = { x: 34, z: 190, h: 26 };                                                          // and one close by, on our side of the loch
  dressed(scene, FT.x, H(FT.x, FT.z) - .4, FT.z, FT.h, 240);
  const near = new THREE.PointLight(0xffb060, 700, 80, 2); near.position.set(FT.x - 4, H(FT.x, FT.z) + 9, FT.z + 12); scene.add(near);
  {                                                                                              // presents under it
    const wraps = [0xb81c2d, 0x1f6a48, 0xd9b25c, 0x2c4c9a, 0xb81c2d, 0xf1f5ff];
    for (let i = 0; i < 7; i++) {
      const a = .3 + i * .42, d = FT.h * .2 + R() * 2, s = 1.1 + R() * 1.3, px = FT.x + Math.cos(a) * d, pz = FT.z + Math.sin(a) * d + 3;
      const p = put(scene, new THREE.BoxGeometry(s, s * (.6 + R() * .5), s), new THREE.MeshStandardMaterial({ color: wraps[i % 6], roughness: .6 }), px, H(px, pz) + s * .3, pz); p.rotation.y = R() * 3;
      put(scene, new THREE.BoxGeometry(s * 1.03, s * .14, s * 1.03), new THREE.MeshStandardMaterial({ color: 0xf1cf7c, roughness: .4, metalness: .5 }), px, p.position.y, pz).rotation.y = p.rotation.y;
    }
  }

  // ---------- the village on the far shore ----------
  for (let i = 0, made = 0; i < 400 && made < 26; i++) {
    const x = (R() < .5 ? -1 : 1) * (70 + R() * 330), z = -110 - R() * 120, h = H(x, z);
    if (h < 2 || h > 15) continue;
    made++;
    const g = new THREE.Group(), w = 7 + R() * 4, d = 6 + R() * 3, hh = 4 + R() * 2; g.position.set(x, h - .6, z); g.rotation.y = (R() - .5) * 1.2; scene.add(g);
    put(g, new THREE.BoxGeometry(w, hh, d), darkStoneM, 0, hh / 2, 0); put(g, prism(d + 1, d * .55, w + .8), snowM, 0, hh, 0).rotation.y = Math.PI / 2;
    for (const wx of [-w * .24, w * .24]) { const m = new THREE.Mesh(new THREE.PlaneGeometry(1.1, 1.3), lit2M); m.position.set(wx, hh * .55, d / 2 + .06); g.add(m); }
    const gl = glow(0xffb45a, 13, .4); gl.position.set(0, hh * .55, d / 2 + 1); g.add(gl);
    if (made === 6) { put(g, new THREE.BoxGeometry(3.4, 13, 3.4), darkStoneM, w / 2 + 2, 6.5, 0); put(g, new THREE.ConeGeometry(2.9, 9, 4), snowM, w / 2 + 2, 17.5, 0).rotation.y = Math.PI / 4; }   // the kirk
  }

  // ---------- batches ----------
  for (const [kind, mat] of [['stone', stoneM], ['dark', darkStoneM], ['snow', snowM]]) {
    if (!blocks[kind].length) continue;
    const im = new THREE.InstancedMesh(new THREE.BoxGeometry(1, 1, 1), mat, blocks[kind].length);
    blocks[kind].forEach((m, i) => im.setMatrixAt(i, m)); im.castShadow = im.receiveShadow = true; castle.add(im);
  }

  // ---------- falling snow, fine and far (the big flakes are drawn over the top: see snow.js) ----------
  const SN = 2600, snowPos = new Float32Array(SN * 3), snowSeed = new Float32Array(SN);
  const BOX = { x: 520, y: 150, z: 340, z0: -110 };
  for (let i = 0; i < SN; i++) { snowPos.set([(R() - .5) * BOX.x, R() * BOX.y, BOX.z0 + R() * BOX.z], i * 3); snowSeed[i] = R() * TAU; }
  const flurry = sparks(scene, Array.from({ length: SN }, () => [0, 0, 0, .5, .55, .66, .55]), { min: 4 });
  flurry.geometry.setAttribute('position', new THREE.BufferAttribute(snowPos, 3));
  const snowGeo = flurry.geometry;

  // ---------- drawing it ----------
  let composer = null, bloom = null;
  const before = renderer ? { exposure: renderer.toneMappingExposure } : null;
  if (renderer) {
    const size = renderer.getDrawingBufferSize(new THREE.Vector2());
    composer = new EffectComposer(renderer, new THREE.WebGLRenderTarget(size.x, size.y, { type: THREE.HalfFloatType, samples: 4 }));
    composer.setPixelRatio(1);
    composer.addPass(new RenderPass(scene, camera));
    // A guard before the glow. One pixel that is infinite, or not a number, would be smeared by the glow
    // across the whole frame; any such pixel is given the colour of its sound neighbours instead.
    composer.addPass(new ShaderPass({
      uniforms: { tDiffuse: { value: null } },
      vertexShader: 'varying vec2 vUv; void main(){ vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.); }',
      fragmentShader: `uniform sampler2D tDiffuse; varying vec2 vUv;
bool sound(vec3 c){ return c.r >= 0. && c.r < 6e4 && c.g >= 0. && c.g < 6e4 && c.b >= 0. && c.b < 6e4; }
void main(){
  vec3 c = texture2D(tDiffuse, vUv).rgb;
  if (!sound(c)) {
    vec2 px = 1. / vec2(textureSize(tDiffuse, 0)); vec3 sum = vec3(0.); float n = 0.;
    for (int i = 0; i < 4; i++) { vec2 o = i == 0 ? vec2(1, 0) : i == 1 ? vec2(-1, 0) : i == 2 ? vec2(0, 1) : vec2(0, -1); vec3 s = texture2D(tDiffuse, vUv + o * px).rgb; if (sound(s)) { sum += s; n += 1.; } }
    c = n > 0. ? sum / n : vec3(0.);
  }
  gl_FragColor = vec4(min(c, vec3(64.)), 1.);
}`,
    }));
    bloom = new UnrealBloomPass(new THREE.Vector2(size.x / 2, size.y / 2), .62, .75, .82); composer.addPass(bloom);
    composer.addPass(new OutputPass());
  }
  const cam = { pos: new THREE.Vector3(), look: new THREE.Vector3(), exposure: 1, side: 0 }, goal = { ...VIEWS[view] || VIEWS.title };
  cam.pos.fromArray(goal.pos); cam.look.fromArray(goal.look); cam.exposure = goal.exposure; cam.side = goal.side;
  const still = matchMedia('(prefers-reduced-motion: reduce)').matches, tmp = new THREE.Vector3();
  const size = { w: innerWidth, h: innerHeight }, pace = { n: 0, sum: 0 };
  let sharp = 1.5;                                          // how many pixels are drawn for each one of the window's

  const st = {
    scene, camera, noWand: true,
    view(name) { Object.assign(goal, { rate: 1.6 }, VIEWS[name] || VIEWS.title); },
    // cut straight to a view, with no glide
    place(name) { st.view(name); cam.pos.fromArray(goal.pos); cam.look.fromArray(goal.look); cam.exposure = goal.exposure; cam.side = goal.side; },
    update(dt, t) {
      // If the frames are coming slowly, draw fewer pixels (it softens the picture a little, no more).
      if (sharp > .75 && document.visibilityState === 'visible' && dt > 0 && dt < .1) {
        pace.sum += dt;
        if (++pace.n === 90) { if (pace.sum / 90 > 1 / 38) { sharp -= .375; st.resize(size.w, size.h); } pace.n = pace.sum = 0; }
      }
      // glide to wherever this screen wants the camera, then drift and lean with the pointer
      const k = 1 - Math.exp(-dt * (goal.rate || 1.6));
      cam.pos.lerp(tmp.fromArray(goal.pos), k); cam.look.lerp(tmp.fromArray(goal.look), k); cam.exposure = lerp(cam.exposure, goal.exposure, k); cam.side = lerp(cam.side, goal.side, k);
      // `side` slides the whole view left, so the castle stands that far toward the right-hand edge of the window
      const off = -cam.side * Math.tan(camera.fov * Math.PI / 360) * camera.aspect * cam.pos.z, sway = still ? 0 : 1;
      camera.position.set(cam.pos.x + off + sway * (Math.sin(t * .045) * 9 + pointer.x * 5), cam.pos.y + sway * (Math.sin(t * .06) * 1.2 - pointer.y * 1.6), cam.pos.z + sway * Math.cos(t * .038) * 6);
      camera.lookAt(tmp.copy(cam.look).setX(cam.look.x + off));
      moon.lookAt(camera.position);
      if (renderer) renderer.toneMappingExposure = cam.exposure;
      aurora.material.uniforms.t.value = t;
      eye.t.value = t;
      if (!still) {
        const p = flag.geometry.attributes.position;                                             // the pennant, flying
        for (let i = 0; i < p.count; i++) p.setZ(i, Math.sin(p.getX(i) * 1.7 - t * 5) * .1 * p.getX(i));
        p.needsUpdate = true;
        for (let i = 0; i < SN; i++) {
          const j = i * 3;
          snowPos[j + 1] -= (5 + (snowSeed[i] % 1) * 5) * dt; snowPos[j] += Math.sin(t * .6 + snowSeed[i]) * 1.4 * dt + 1.2 * dt;
          if (snowPos[j + 1] < 0) { snowPos[j + 1] += BOX.y; snowPos[j] = (Math.random() - .5) * BOX.x; }
        }
        snowGeo.attributes.position.needsUpdate = true;
      }
      for (const tw of twinklers) { tw.star.rotation.y = t * .6; tw.sg.material.opacity = still ? .55 : .5 + .12 * Math.sin(t * 1.3); }
    },
    draw() { if (composer) composer.render(); },
    resize(w, h) {
      if (!composer) return;
      size.w = w; size.h = h;
      const pr = Math.min(renderer.getPixelRatio(), sharp);
      composer.setSize(Math.round(w * pr), Math.round(h * pr));
      eye.px.value = h * pr / (2 * Math.tan(camera.fov * Math.PI / 360)); eye.k.value = h * pr / 900;   // for the soft points
    },
    // The scene is kept between visits: `enter` when a night screen shows it, `leave` when a room takes over.
    enter(name) {
      st.view(name);
      if (renderer) { renderer.shadowMap.autoUpdate = false; renderer.shadowMap.needsUpdate = true; }   // nothing that casts a shadow ever moves
    },
    leave() { if (renderer) { renderer.toneMappingExposure = before.exposure; renderer.shadowMap.autoUpdate = true; } },
  };
  return st;
}
