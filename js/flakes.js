// The school's snowflakes. There are six, and each is drawn the way a real one grows: one arm,
// turned six times round. An arm runs from the middle (0, 0) out to the tip (0, 1).
const TAU = Math.PI * 2;
const line = (g, x1, y1, x2, y2) => { g.moveTo(x1, y1); g.lineTo(x2, y2); };
const dot = (g, x, y, r) => { g.moveTo(x + r, y); g.arc(x, y, r, 0, TAU); };
// a pair of side branches leaving the arm at `y`, each `len` long; `lean` is their angle from the arm
function twigs(g, y, len, lean = 1.05) {
  const dx = Math.sin(lean) * len, dy = Math.cos(lean) * len;
  line(g, 0, y, dx, y + dy); line(g, 0, y, -dx, y + dy);
}
// a six-sided ring whose corners sit on the arms
function hex(g, r) {
  for (let i = 0; i < 6; i++) { const a = TAU / 4 + i * TAU / 6; g[i ? 'lineTo' : 'moveTo'](Math.cos(a) * r, Math.sin(a) * r); }
  g.closePath();
}

// `w` is how thick the lines are; `arm` draws one arm; `core` draws the middle, once.
export const FLAKES = [
  { name: 'star', w: .085,                               // the classic: three pairs of branches
    arm(g) { g.beginPath(); line(g, 0, 0, 0, .98); twigs(g, .34, .3); twigs(g, .58, .23); twigs(g, .8, .13); g.stroke(); } },

  { name: 'fern', w: .058,                               // feathery: a row of barbs, shorter toward the tip
    arm(g) { g.beginPath(); line(g, 0, 0, 0, .98); for (let k = 0; k < 6; k++) twigs(g, .15 + .14 * k, .3 - .042 * k, .95); g.stroke(); } },

  { name: 'plate', w: .072,                              // a six-sided plate with a jewel on each point
    arm(g) {
      g.beginPath(); line(g, 0, .36, 0, .78); twigs(g, .55, .14); g.stroke();
      g.beginPath(); g.moveTo(0, .72); g.lineTo(.095, .855); g.lineTo(0, .99); g.lineTo(-.095, .855); g.closePath(); g.fill();
    },
    core(g) {
      g.beginPath(); hex(g, .36); g.save(); g.globalAlpha = .34; g.fill(); g.restore(); g.stroke();
      g.beginPath(); hex(g, .17); g.stroke();
    } },

  { name: 'petal', w: .05,                               // six soft petals, each with a rib cut down it
    arm(g) {
      g.beginPath(); g.moveTo(0, .1); g.quadraticCurveTo(.3, .52, 0, .98); g.quadraticCurveTo(-.3, .52, 0, .1); g.closePath();
      g.save(); g.globalAlpha = .82; g.fill(); g.restore();
      g.save(); g.shadowColor = 'transparent'; g.globalCompositeOperation = 'destination-out';
      g.beginPath(); line(g, 0, .3, 0, .76); g.stroke(); g.restore();
    },
    core(g) { g.beginPath(); dot(g, 0, 0, .085); g.fill(); } },

  { name: 'needles', w: .068,                            // twelve needles, long and short, each tipped with a bead
    arm(g) {
      g.beginPath(); line(g, 0, 0, 0, .88); g.stroke();
      g.beginPath(); dot(g, 0, .92, .078); g.fill();
      g.save(); g.rotate(TAU / 12);
      g.beginPath(); line(g, 0, 0, 0, .5); g.stroke();
      g.beginPath(); dot(g, 0, .53, .05); g.fill();
      g.restore();
    } },

  { name: 'arrow', w: .078,                              // a ring in the middle, and arrowheads pointing home
    arm(g) { g.beginPath(); line(g, 0, .24, 0, .98); line(g, .2, .5, 0, .68); line(g, -.2, .5, 0, .68); line(g, -.1, .87, .1, .87); g.stroke(); },
    core(g) { g.beginPath(); hex(g, .24); g.stroke(); } },
];

// One flake drawn `px` across (plus room for its glow) on a canvas of its own, ready to be stamped
// wherever it is needed. `bold` thickens the lines, for flakes that will be shown very small.
// Returns { img, grow }: stamp `img` at `grow` times the size you want the flake to look.
export function sprite(d, px, bold = 1) {
  const pad = Math.ceil(px * .2) + 2, S = px + pad * 2, R = px / 2;
  const img = document.createElement('canvas');
  img.width = img.height = S;
  const g = img.getContext('2d');
  g.translate(S / 2, S / 2); g.scale(R, R);
  g.lineCap = g.lineJoin = 'round'; g.strokeStyle = g.fillStyle = '#fff';
  g.shadowColor = 'rgba(160,200,255,.95)'; g.shadowBlur = px * .14;
  g.lineWidth = d.w * bold;
  for (let i = 0; i < 6; i++) { d.arm(g); g.rotate(TAU / 6); }
  if (d.core) d.core(g);
  return { img, grow: S / px };
}
