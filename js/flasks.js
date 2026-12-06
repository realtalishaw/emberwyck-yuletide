// The potion flasks: one drawing of each, used everywhere a potion is shown (the book, the satchel on your belt,
// the cauldron, a bottle just brewed, and the flask waiting in the frozen passages).
//
// Each flask is drawn here as a small picture: a round glass belly, a neck with a lip, a cork tied with twine,
// the potion inside in its own colour and glowing, a bubble or two, and the light catching the glass.
// When the painted flasks arrive (media/potion-healing.webp, potion-focus.webp, potion-thunder.webp), add each
// one's id to PAINTED and every flask in the game becomes the painting. Nothing else needs to change.
const PAINTED = new Set([]);                  // e.g. new Set(['healing', 'focus', 'thunder'])

// the colour of each potion (the same as POTIONS in duel.js and RECIPES in scenes-class.js)
const COLOR = { healing: '#e0344a', focus: '#36d6c8', thunder: '#ffc23a' };
const hex = c => typeof c === 'number' ? '#' + c.toString(16).padStart(6, '0') : c;
// a colour made lighter (k > 0, towards white) or darker (k < 0, towards black)
function shade(c, k) {
  const n = parseInt(hex(c).slice(1), 16), t = k > 0 ? 255 : 0, a = Math.abs(k);
  const ch = s => Math.round(((n >> s) & 255) * (1 - a) + t * a);
  return '#' + ((ch(16) << 16) | (ch(8) << 8) | ch(0)).toString(16).padStart(6, '0');
}

// The drawing, as SVG (100 × 140, the flask standing on the bottom edge). `color` overrides the potion's own.
export function flaskSVG(id, color) {
  const c = hex(color || COLOR[id] || '#c9b9a8'), hi = shade(c, .55), lo = shade(c, -.45);
  return `<svg xmlns="http://www.w3.org/2000/svg" width="100" height="140" viewBox="0 0 100 140">
<defs>
  <radialGradient id="glow" cx="50" cy="92" r="50" gradientUnits="userSpaceOnUse"><stop offset="0" stop-color="${c}" stop-opacity=".55"/><stop offset=".6" stop-color="${c}" stop-opacity=".16"/><stop offset="1" stop-color="${c}" stop-opacity="0"/></radialGradient>
  <radialGradient id="liq" cx="44" cy="96" r="38" gradientUnits="userSpaceOnUse"><stop offset="0" stop-color="${hi}"/><stop offset=".45" stop-color="${c}"/><stop offset="1" stop-color="${lo}"/></radialGradient>
  <linearGradient id="glass" x1="0" y1="0" x2="1" y2="0"><stop offset="0" stop-color="#fff" stop-opacity=".30"/><stop offset=".35" stop-color="#fff" stop-opacity=".06"/><stop offset=".8" stop-color="#fff" stop-opacity=".04"/><stop offset="1" stop-color="#fff" stop-opacity=".24"/></linearGradient>
  <linearGradient id="cork" x1="0" y1="0" x2="1" y2="0"><stop offset="0" stop-color="#7a5230"/><stop offset=".4" stop-color="#b0824e"/><stop offset="1" stop-color="#5e3d22"/></linearGradient>
  <clipPath id="belly"><circle cx="50" cy="94" r="35.5"/></clipPath>
</defs>
<circle cx="50" cy="92" r="50" fill="url(#glow)"/>
<ellipse cx="50" cy="133" rx="30" ry="4.5" fill="#000" opacity=".35"/>
<g clip-path="url(#belly)">
  <rect x="10" y="74" width="80" height="60" fill="url(#liq)"/>
  <ellipse cx="50" cy="74" rx="33" ry="5" fill="${hi}" opacity=".85"/>
  <circle cx="60" cy="104" r="3.2" fill="#fff" opacity=".5"/><circle cx="41" cy="113" r="2.2" fill="#fff" opacity=".45"/><circle cx="54" cy="88" r="1.8" fill="#fff" opacity=".55"/>
</g>
<path d="M41.5 31 V55.5 A39 39 0 1 0 58.5 55.5 V31" fill="url(#glass)" stroke="#eef6ff" stroke-opacity=".75" stroke-width="2.6" stroke-linejoin="round"/>
<rect x="38" y="27" width="24" height="6" rx="3" fill="#eef6ff" fill-opacity=".35" stroke="#eef6ff" stroke-opacity=".8" stroke-width="2"/>
<path d="M40 8.5 Q50 5 60 8.5 L58.5 29 Q50 31 41.5 29 Z" fill="url(#cork)" stroke="#3e2714" stroke-width="1.4"/>
<path d="M44 14 h3 M52 12 h3 M47 21 h4 M54 24 h2" stroke="#4a2f18" stroke-width="1.3" stroke-linecap="round" opacity=".7"/>
<path d="M40.5 33 Q50 36.5 59.5 33" fill="none" stroke="#c8a46a" stroke-width="2.2"/>
<path d="M58 34.5 q6 3 3.5 9" fill="none" stroke="#c8a46a" stroke-width="1.8" stroke-linecap="round"/>
<path d="M24 82 A30 30 0 0 1 38 63" fill="none" stroke="#fff" stroke-opacity=".85" stroke-width="5" stroke-linecap="round"/>
<circle cx="25" cy="92" r="2.4" fill="#fff" opacity=".7"/>
<path d="M45 36 V52" stroke="#fff" stroke-opacity=".55" stroke-width="2.4" stroke-linecap="round"/>
<path d="M76 104 A28 28 0 0 1 66 121" fill="none" stroke="#fff" stroke-opacity=".25" stroke-width="2.4" stroke-linecap="round"/>
</svg>`;
}

// Where the picture of a flask is: the painting if there is one, else the drawing above.
export function flaskSrc(id, color) {
  return PAINTED.has(id) && !color ? `media/potion-${id}.webp` : 'data:image/svg+xml,' + encodeURIComponent(flaskSVG(id, color));
}
// The flask as HTML (an <img>, so each one keeps its own gradients), `h` pixels tall.
export function flaskImg(id, h = 64, { color, cls = '' } = {}) {
  return `<img class="flask-art ${cls}" src="${flaskSrc(id, color)}" width="${Math.round(h * 100 / 140)}" height="${h}" alt="" draggable="false">`;
}
// The flask as a texture for the 3D world (a canvas, 200 × 280), filled in once the picture has loaded.
export function flaskCanvas(id, color, onReady) {
  const cv = document.createElement('canvas'); cv.width = 200; cv.height = 280;
  const im = new Image();
  im.onload = () => { cv.getContext('2d').drawImage(im, 0, 0, cv.width, cv.height); onReady?.(cv); };
  im.src = flaskSrc(id, color);
  return cv;
}
