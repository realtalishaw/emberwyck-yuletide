// The flame in the Lantern of Four Flames, drawn live on a little WebGL canvas so it can burn like a real
// one (rising turbulence, a white-hot core, a blue root, a ragged flickering tip) and still do what a
// lantern that sorts students must: turn any colour, flare up, lean, sputter and go out.
//
//   const f = makeFlame();            // null if this computer cannot do WebGL (the caller draws a plain one)
//   f.node                            // the canvas: place it over the lantern, twice as tall as wide
//   f.to({ color: '#e2553f', power: 1.3, rate: 4 })   // where to go, and how fast (per second)
//   f.tick(dt)                        // once a frame
//   f.color, f.power                  // where it is now (for lighting the hall to match)
const VERT = `attribute vec2 p; varying vec2 uv; void main(){ uv = p * .5 + .5; gl_Position = vec4(p, 0., 1.); }`;
const FRAG = `precision highp float;
varying vec2 uv;
uniform float t, power, lean, seed;
uniform vec3 col;
float hash(vec2 p){ p = fract(p * vec2(123.34, 456.21)); p += dot(p, p + 45.32); return fract(p.x * p.y); }
float noise(vec2 p){ vec2 i = floor(p), f = fract(p); f = f * f * (3. - 2. * f);
  return mix(mix(hash(i), hash(i + vec2(1., 0.)), f.x), mix(hash(i + vec2(0., 1.)), hash(i + vec2(1., 1.)), f.x), f.y); }
float fbm(vec2 p){ float s = 0., a = .5; for (int i = 0; i < 5; i++){ s += a * noise(p); p *= 2.03; a *= .5; } return s; }
void main(){
  float pw = max(power, .001);
  float H = .66 * clamp(pw, 0., 1.45);                 // how tall the flame stands in the canvas
  float y = uv.y / max(H, .02);
  float x = (uv.x - .5) * 2. / (.75 + .25 * min(pw, 1.4));
  float n = fbm(vec2(x * 2.2 + seed, uv.y * 3.4 - t * 3.3));          // big slow licks
  float n2 = fbm(vec2(x * 5.1 - seed, uv.y * 7. - t * 6.1));          // small fast flicker
  float bend = lean * y * y + (n - .5) * .5 * y + sin(t * 2.3 + seed) * .05 * y;
  float xx = x - bend;
  float base = .1;
  float h = clamp((y - base) / (1. - base), 0., 1.);
  float w = .5 * pow(sin(3.14159 * pow(h, .5)), .85) * (1. - .3 * h) + .02;
  float body = 1. - smoothstep(w * .5, w, abs(xx) + (n2 - .5) * .14 * h);
  body *= smoothstep(base - .03, base + .07, y);
  body *= 1. - smoothstep(.7, 1.05, y + (n - .5) * .4);
  float core = (1. - smoothstep(0., w * .42, abs(xx))) * (1. - smoothstep(.12, .62, h)) * smoothstep(base, base + .12, y);
  vec3 c = mix(col, vec3(1., .97, .9), core * .92);
  c = mix(c, vec3(.32, .48, 1.), (1. - smoothstep(base, base + .13, y)) * .55);   // the blue root of a real flame
  c *= mix(1.3, .62, h);                                                          // hot at the root, deeper at the tip
  float a = body * clamp(pw * 1.2, 0., 1.);
  float glow = exp(-length(vec2(xx * 1.3, (y - .42) * .9)) * 2.6) * .4 * clamp(pw, 0., 1.4);
  vec2 e = abs(uv - .5) * 2.;                                                    // the glow fades out before the canvas edge,
  glow *= (1. - smoothstep(.55, .98, e.x)) * (1. - smoothstep(.6, .98, e.y));    // so no box shows round the flame
  vec3 o = c * a + col * glow * (1. - a);
  gl_FragColor = vec4(o, clamp(max(a, glow), 0., 1.));
}`;

const hex = s => { const n = parseInt((s || '#ffd27a').slice(1, 7), 16); return [(n >> 16 & 255) / 255, (n >> 8 & 255) / 255, (n & 255) / 255]; };

// Each flame holds a WebGL context, and the browser keeps only about sixteen: when one gets too many it drops the
// oldest, which can be the hall's own 3D. So a flame whose canvas has left the page gives its context back.
const live = new Set();
const sweep = () => { for (const f of live) if (f.shown && !f.node.isConnected) f.dispose(); };

export function makeFlame(w = 120) {
  sweep();
  const cv = document.createElement('canvas');
  cv.className = 'flame';
  const gl = cv.getContext('webgl', { premultipliedAlpha: true, alpha: true, antialias: false });
  if (!gl) return null;
  const sh = (type, src) => { const s = gl.createShader(type); gl.shaderSource(s, src); gl.compileShader(s); return gl.getShaderParameter(s, gl.COMPILE_STATUS) ? s : null; };
  const vs = sh(gl.VERTEX_SHADER, VERT), fs = sh(gl.FRAGMENT_SHADER, FRAG);
  if (!vs || !fs) return null;
  const pr = gl.createProgram(); gl.attachShader(pr, vs); gl.attachShader(pr, fs); gl.linkProgram(pr);
  if (!gl.getProgramParameter(pr, gl.LINK_STATUS)) return null;
  gl.useProgram(pr);
  const buf = gl.createBuffer(); gl.bindBuffer(gl.ARRAY_BUFFER, buf);
  gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 1, -1, -1, 1, 1, 1]), gl.STATIC_DRAW);
  const loc = gl.getAttribLocation(pr, 'p'); gl.enableVertexAttribArray(loc); gl.vertexAttribPointer(loc, 2, gl.FLOAT, false, 0, 0);
  const U = {}; for (const n of ['t', 'power', 'lean', 'seed', 'col']) U[n] = gl.getUniformLocation(pr, n);
  gl.uniform1f(U.seed, Math.random() * 50);

  const now = { col: hex('#ffd27a'), power: 0, lean: 0 }, goal = { col: hex('#ffd27a'), power: 1, lean: 0, rate: 2 };
  let t = 0, flick = 0;
  const f = {
    node: cv,
    get color() { return '#' + now.col.map(v => Math.round(Math.min(1, v) * 255).toString(16).padStart(2, '0')).join(''); },
    get power() { return now.power * (1 + flick); },
    size(px) { const d = Math.min(devicePixelRatio || 1, 2); cv.width = Math.round(px * d); cv.height = Math.round(px * 2 * d); cv.style.width = px + 'px'; cv.style.height = px * 2 + 'px'; gl.viewport(0, 0, cv.width, cv.height); },
    to({ color, power, lean, rate } = {}) {
      if (color) goal.col = hex(color);
      if (power !== undefined) goal.power = power;
      if (lean !== undefined) goal.lean = lean;
      goal.rate = rate || 2;
    },
    // jump there at once (a colour change that should not blend through the ones between)
    set({ color, power }) { if (color) now.col = goal.col = hex(color); if (power !== undefined) now.power = goal.power = power; },
    shown: false,
    dispose() { live.delete(f); gl.getExtension('WEBGL_lose_context')?.loseContext(); },
    tick(dt) {
      if (gl.isContextLost()) return;
      if (cv.isConnected) f.shown = true;
      t += dt;
      const k = 1 - Math.exp(-dt * goal.rate), kc = 1 - Math.exp(-dt * Math.max(goal.rate, 3));
      now.power += (goal.power - now.power) * k; now.lean += (goal.lean - now.lean) * k;
      for (let i = 0; i < 3; i++) now.col[i] += (goal.col[i] - now.col[i]) * kc;
      flick = (Math.sin(t * 13.1) * .5 + Math.sin(t * 23.7) * .3 + Math.sin(t * 7.3) * .2) * .05;
      gl.clearColor(0, 0, 0, 0); gl.clear(gl.COLOR_BUFFER_BIT);
      gl.uniform1f(U.t, t); gl.uniform1f(U.power, Math.max(0, now.power * (1 + flick))); gl.uniform1f(U.lean, now.lean);
      gl.uniform3fv(U.col, now.col);
      gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);
    },
  };
  f.size(w);
  live.add(f);
  return f;
}
