// Emberwyck by night: the picture behind the title, the letter, the Great Hall and the trophy room.
//
// The castle is made up, but its parts are borrowed from real ones in Scotland and Ireland:
//   · it stands on a sea-crag joined to the shore by a narrow neck, like Dunnottar;
//   · you reach it over an arched stone bridge across the loch, like Eilean Donan;
//   · the keep is a tall harled tower house, plain below and busy above, with corbelled
//     "pepper-pot" turrets and a crow-stepped gable, like Craigievar;
//   · beside it stands a slender round tower with a cone of stone for a cap, like the one on the
//     Rock of Cashel, next to a great hall with tall pointed windows;
//   · and the walls wear stepped "Irish" battlements, as tower houses all over Ireland do.
//
// It is drawn 1000 units tall, with the castle in the square 0…1000 and the land running on far
// to either side of that (X0…X1), so that however wide the window is, there is always more to see.
const f = n => Math.round(n * 10) / 10;
const P = a => a.map(p => `${f(p[0])},${f(p[1])}`).join(' ');
const poly = (a, fill, extra = '') => `<polygon points="${P(a)}" fill="${fill}"${extra}/>`;
const rect = (x, y, w, h, fill, extra = '') => `<rect x="${f(x)}" y="${f(y)}" width="${f(w)}" height="${f(h)}" fill="${fill}"${extra}/>`;
const line = (x1, y1, x2, y2, stroke, w = 1, extra = '') => `<line x1="${f(x1)}" y1="${f(y1)}" x2="${f(x2)}" y2="${f(y2)}" stroke="${stroke}" stroke-width="${w}"${extra}/>`;
const dot = (x, y, r, fill, extra = '') => `<circle cx="${f(x)}" cy="${f(y)}" r="${f(r)}" fill="${fill}"${extra}/>`;
function rng(seed) {
  return () => { seed = (seed + 0x6D2B79F5) | 0; let t = Math.imul(seed ^ seed >>> 15, 1 | seed); t = t + Math.imul(t ^ t >>> 7, 61 | t) ^ t; return ((t ^ t >>> 14) >>> 0) / 4294967296; };
}

const X0 = -3300, X1 = 2700;
const C = {
  wall: '#2a3663', near: '#1d2649', far: '#27386b', harl: '#3b305f', shade: '#050919', rim: '#a9bfee',
  roof: '#121a37', roofFar: '#1d2b57', snow: '#e8effc', snowDim: '#b7c8ec', snowShade: '#8fa6d8',
  rock: '#0c1330', rockLit: '#1e2b55', berry: '#c2202f',
};

// ---------- parts ----------
// A tower: `w` across at the foot, `w2` at the top. The moon is behind and to the left, so the
// left edge catches a line of light and the right-hand side falls into shadow.
function tower(cx, base, top, w, { w2 = w, fill = C.wall, shade = .36, rim = .5 } = {}) {
  let s = poly([[cx - w / 2, base], [cx - w2 / 2, top], [cx + w2 / 2, top], [cx + w / 2, base]], fill);
  if (shade) s += poly([[cx + w * .14, base], [cx + w2 * .14, top], [cx + w2 / 2, top], [cx + w / 2, base]], C.shade, ` opacity="${shade}"`);
  if (rim) s += line(cx - w / 2 + 1, base, cx - w2 / 2 + 1, top, C.rim, 1.6, ` opacity="${rim}"`);
  return s;
}
// A cone of a roof with snow lying on it, thick at the tip and hanging in soft lobes lower down.
function cone(cx, y, w, h, { fill = C.roof, snow = .8, snowFill = C.snow, finial = true, shade = .34 } = {}) {
  const A = [cx, y - h], at = (side, k) => [cx + side * w / 2 * k, y - h + h * k];
  let s = poly([[cx - w / 2, y], A, [cx + w / 2, y]], fill);
  if (shade) s += poly([A, [cx + w / 2, y], [cx + w * .12, y]], C.shade, ` opacity="${shade}"`);
  if (snow) {
    const l = at(-1, snow), r = at(1, snow * .86), n = Math.max(2, Math.round(w / 16));
    let d = `M${f(A[0])} ${f(A[1])}L${f(l[0])} ${f(l[1])}`;
    for (let i = 1; i <= n; i++) {
      const a = [l[0] + (r[0] - l[0]) * (i - 1) / n, l[1] + (r[1] - l[1]) * (i - 1) / n], b = [l[0] + (r[0] - l[0]) * i / n, l[1] + (r[1] - l[1]) * i / n];
      d += `Q${f((a[0] + b[0]) / 2)} ${f((a[1] + b[1]) / 2 + w * .1)} ${f(b[0])} ${f(b[1])}`;
    }
    s += `<path d="${d}Z" fill="${snowFill}"/>`;
    s += poly([A, r, [cx + w * .06, y - h + h * snow * .93]], C.snowShade, ' opacity=".7"');
  }
  if (finial) s += line(cx, y - h + 1, cx, y - h - 9, '#c9a85a', 1.4) + dot(cx, y - h - 10, 1.9, '#f1cf7c');
  return s;
}
// A crow-stepped gable: the stair-shaped end wall of a steep Scottish roof, snow on every tread.
function crowGable(x1, x2, eave, apex, n = 5, fill = C.wall) {
  const sx = (x2 - x1) / (2 * (n - 1) + 1.3), dy = (eave - apex) / n, a = [[x1, eave]];
  let snow = '';
  for (let i = 0; i < n; i++) {
    const x = x1 + i * sx, y = eave - (i + 1) * dy;
    a.push([x, y]);
    if (i < n - 1) { a.push([x + sx, y]); snow += rect(x - 1, y - 2.2, sx + 1.5, 2.8, C.snow, ' rx="1.4"'); }
  }
  const capL = x1 + (n - 1) * sx, capR = x2 - (n - 1) * sx;
  a.push([capR, apex]);
  snow += rect(capL - 1, apex - 2.4, capR - capL + 2, 3, C.snow, ' rx="1.5"');
  for (let i = n - 1; i >= 1; i--) {
    const y = eave - i * dy;
    a.push([x2 - i * sx, y], [x2 - (i - 1) * sx, y]);
    snow += rect(x2 - i * sx - .5, y - 2.2, sx + 1.5, 2.8, C.snowDim, ' rx="1.4"');
  }
  a.push([x2, eave]);
  return poly(a, fill) + snow;
}
// Battlements. The Irish kind are stepped: every merlon is a little stair up and down again.
function crenels(x1, x2, y, { m = 13, h = 11, fill = C.wall, irish = true } = {}) {
  const n = Math.max(1, Math.round((x2 - x1 + m * .7) / (m * 1.7))), gap = n > 1 ? (x2 - x1 - n * m) / (n - 1) : 0;
  let d = '', s = '';
  for (let i = 0; i < n; i++) {
    const x = x1 + i * (m + gap);
    d += irish ? `M${f(x)} ${f(y)}v${f(-h * .5)}h${f(m * .27)}v${f(-h * .5)}h${f(m * .46)}v${f(h * .5)}h${f(m * .27)}v${f(h * .5)}z` : `M${f(x)} ${f(y)}v${f(-h)}h${f(m)}v${f(h)}z`;
    s += rect(x + (irish ? m * .27 : 0) - .6, y - h - 1.8, (irish ? m * .46 : m) + 1.2, 2.6, C.snow, ' rx="1.3"');
  }
  return `<path d="${d}" fill="${fill}"/>${s}`;
}
// A pointed window. Lit ones glow, and some of the glows waver like candlelight.
let lit = 0;
function lancet(cx, top, w, h, on = true, big = false) {
  const x1 = cx - w / 2, x2 = cx + w / 2, sh = top + w * .85;
  const d = `M${f(x1)} ${f(top + h)}V${f(sh)}Q${f(x1)} ${f(top + w * .15)} ${f(cx)} ${f(top)}Q${f(x2)} ${f(top + w * .15)} ${f(x2)} ${f(sh)}V${f(top + h)}Z`;
  if (!on) return `<path d="${d}" fill="#060a1c" opacity=".7"/>`;
  let s = dot(cx, top + h / 2, Math.max(w, h) * (big ? 1.25 : 1.7), 'url(#cs-glow)', ` class="fl${lit++ % 4}"`) + `<path d="${d}" fill="url(#cs-win)"/>`;
  if (big) s += line(cx, top + 2, cx, top + h, '#7a5220', 1.2, ' opacity=".7"') + line(x1, top + h * .56, x2, top + h * .56, '#7a5220', 1, ' opacity=".6"');
  return s;
}
const win = (cx, top, on = true, w = 6, h = 11) => lancet(cx, top, w, h, on);
// A string of coloured lights, hanging in a shallow curve between two points.
function lights(x1, y1, x2, y2, sag, n) {
  const mx = (x1 + x2) / 2, my = (y1 + y2) / 2 + sag * 2, cols = ['#ff6a5a', '#ffd98a', '#7fe0a0'];
  let s = `<path d="M${f(x1)} ${f(y1)}Q${f(mx)} ${f(my)} ${f(x2)} ${f(y2)}" fill="none" stroke="#050917" stroke-width=".8"/>`;
  for (let i = 1; i < n; i++) {
    const t = i / n, u = 1 - t;
    s += dot(u * u * x1 + 2 * u * t * mx + t * t * x2, u * u * y1 + 2 * u * t * my + t * t * y2 + 1.2, 2.3, cols[i % 3], ` class="bulb b${i % 3}"`);
  }
  return s;
}
// A snow-laden pine, `h` tall, standing at (x, y).
function pine(x, y, h, fill = '#0a1728') {
  return `<g transform="translate(${f(x)} ${f(y)}) scale(${f(h / 95 * 100) / 100})"><polygon fill="${fill}" points="0,-95 28,-52 13,-52 36,-19 19,-19 44,0 -44,0 -19,-19 -36,-19 -13,-52 -28,-52"/><path fill="#dfe9fb" opacity=".88" d="M0,-95 l15,23 q-8,-5 -15,0 q-8,5 -15,0 z"/><path fill="#dfe9fb" opacity=".62" d="M-28,-52 q28,-11 57,0 q-28,-4 -57,0z M-36,-19 q36,-11 72,0 q-36,-4 -72,0z"/></g>`;
}
// A mountain: a moonlit face, a shaded face the far side of a wandering spur, and snow above a ragged line.
function mountain(x, base, w, h, rnd, tone) {
  const peak = [x + (rnd() - .5) * w * .16, base - h], L = [x - w / 2, base], R = [x + w / 2, base];
  const spur = [peak];
  for (let i = 1, sx = peak[0]; i <= 4; i++) { sx += (rnd() - .28) * w * .09; spur.push([sx, peak[1] + h * i / 4]); }
  const k = .3 + rnd() * .14, at = (to, t) => [peak[0] + (to[0] - peak[0]) * t, peak[1] + (to[1] - peak[1]) * t];
  const a = at(L, k), b = at(R, k * .86), zig = [a], n = 6;
  for (let i = 1; i < n; i++) zig.push([a[0] + (b[0] - a[0]) * i / n, a[1] + (b[1] - a[1]) * i / n + (i % 2 ? h * .075 : -h * .015)]);
  zig.push(b);
  const mid = [spur[1][0] + (spur[2][0] - spur[1][0]) * .3, peak[1] + h * k * 1.12];
  return poly([L, peak, R], tone.lit) + poly([...spur, R], tone.shade) + poly([peak, ...zig], tone.snow) + poly([peak, mid, zig[4], zig[5], b], tone.snowShade);
}
// A range of them between x0 and x1, the biggest drawn first so the smaller stand in front.
function range(x0, x1, base, w, h, gap, rnd, tone) {
  const all = [];
  for (let x = x0; x < x1; x += gap * (.6 + rnd() * .8)) all.push([x, w[0] + rnd() * (w[1] - w[0]), h[0] + rnd() * (h[1] - h[0])]);
  return all.sort((p, q) => q[2] - p[2]).map(([x, mw, mh]) => mountain(x, base, mw, mh, rnd, tone)).join('');
}
// A lump of snow lying on a ledge.
const lump = (x, y, w, h = 7, fill = C.snow) => `<path d="M${f(x)} ${f(y)}c${f(w * .18)} ${f(-h * 1.5)} ${f(w * .82)} ${f(-h * 1.5)} ${f(w)} 0c${f(-w * .3)} ${f(h * .45)} ${f(-w * .7)} ${f(h * .45)} ${f(-w)} 0z" fill="${fill}"/>`;
// Stonework: a scatter of short courses, some catching the light and some in shadow.
function stones(x, y, w, h, n, rnd) {
  let s = '';
  for (let i = 0; i < n; i++) s += rect(x + rnd() * (w - 9), y + rnd() * h, 5 + rnd() * 5, 1.5, rnd() < .5 ? '#ffffff' : '#000000', ` opacity="${rnd() < .5 ? '.07' : '.13'}"`);
  return s;
}
const smoke = (x, y) => [0, 1, 2].map(i => `<ellipse cx="${x}" cy="${y}" rx="7" ry="5" fill="#c9d6f2" opacity="0" class="smoke s${i}"/>`).join('');

// ---------- the picture ----------
function build() {
  const rnd = rng(11);
  const landY = x => 806 + 20 * Math.sin(x * .0043 + 1) + 10 * Math.sin(x * .0117);        // the near shore, left of the loch
  const driftY = x => 962 + 11 * Math.sin(x * .0061) + 7 * Math.sin(x * .0173 + 2);        // the snow at our feet
  const deckY = x => 756 + (296 - x) * .13;                                                 // the bridge's roadway
  let s = `<defs>
<radialGradient id="cs-halo"><stop offset=".24" stop-color="#cfdcff" stop-opacity=".34"/><stop offset=".5" stop-color="#9db6f5" stop-opacity=".1"/><stop offset="1" stop-color="#9db6f5" stop-opacity="0"/></radialGradient>
<radialGradient id="cs-moon" cx=".42" cy=".4" r=".7"><stop offset="0" stop-color="#fffef6"/><stop offset=".7" stop-color="#f6f0d6"/><stop offset="1" stop-color="#d9d6c4"/></radialGradient>
<radialGradient id="cs-glow"><stop offset="0" stop-color="#ffbe55" stop-opacity=".62"/><stop offset=".45" stop-color="#ff9d3a" stop-opacity=".2"/><stop offset="1" stop-color="#ff9d3a" stop-opacity="0"/></radialGradient>
<linearGradient id="cs-win" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#fff4c8"/><stop offset=".55" stop-color="#ffcf70"/><stop offset="1" stop-color="#f29a3c"/></linearGradient>
<linearGradient id="cs-haze" gradientUnits="userSpaceOnUse" x1="0" y1="700" x2="0" y2="890"><stop offset="0" stop-color="#2c4079" stop-opacity="0"/><stop offset="1" stop-color="#2c4079" stop-opacity=".78"/></linearGradient>
<linearGradient id="cs-mist" gradientUnits="userSpaceOnUse" x1="0" y1="850" x2="0" y2="975"><stop offset="0" stop-color="#b9cbf3" stop-opacity="0"/><stop offset=".55" stop-color="#b9cbf3" stop-opacity=".3"/><stop offset="1" stop-color="#b9cbf3" stop-opacity="0"/></linearGradient>
<linearGradient id="cs-foot" gradientUnits="userSpaceOnUse" x1="0" y1="800" x2="0" y2="960"><stop offset="0" stop-color="#0b1230" stop-opacity="0"/><stop offset="1" stop-color="#0b1230" stop-opacity=".8"/></linearGradient>
<linearGradient id="cs-flank" gradientUnits="userSpaceOnUse" x1="200" y1="760" x2="380" y2="930"><stop offset="0" stop-color="#3d4f8c"/><stop offset="1" stop-color="#1b2650"/></linearGradient>
<linearGradient id="cs-loch" gradientUnits="userSpaceOnUse" x1="0" y1="872" x2="0" y2="1000"><stop offset="0" stop-color="#22386f"/><stop offset=".5" stop-color="#34508f"/><stop offset="1" stop-color="#4563a5"/></linearGradient>
<linearGradient id="cs-shore" gradientUnits="userSpaceOnUse" x1="0" y1="780" x2="0" y2="1000"><stop offset="0" stop-color="#9db3e0"/><stop offset=".3" stop-color="#52689d"/><stop offset="1" stop-color="#1f2a52"/></linearGradient>
<linearGradient id="cs-drift" gradientUnits="userSpaceOnUse" x1="0" y1="940" x2="0" y2="1010"><stop offset="0" stop-color="#d3e0f7"/><stop offset=".35" stop-color="#7c93c6"/><stop offset="1" stop-color="#2a376a"/></linearGradient>
<linearGradient id="cs-rock" gradientUnits="userSpaceOnUse" x1="0" y1="650" x2="0" y2="930"><stop offset="0" stop-color="#1a2550"/><stop offset="1" stop-color="${C.rock}"/></linearGradient>
<linearGradient id="cs-bridge" gradientUnits="userSpaceOnUse" x1="0" y1="750" x2="0" y2="905"><stop offset="0" stop-color="#27335f"/><stop offset="1" stop-color="#121a3a"/></linearGradient>
</defs>`;

  // the moon, behind the round tower
  s += dot(452, 246, 350, 'url(#cs-halo)') + dot(452, 246, 90, 'url(#cs-moon)');
  s += `<g fill="#cfc9ac" opacity=".34">${dot(420, 222, 15, '#cfc9ac')}${dot(486, 268, 21, '#cfc9ac')}${dot(470, 204, 9, '#cfc9ac')}${dot(428, 290, 11, '#cfc9ac')}${dot(506, 226, 6, '#cfc9ac')}</g>`;

  // the stars, a few of them twinkling, and now and then a falling one
  for (let i = 0; i < 260; i++) {
    const tw = rnd() < .16;
    s += dot(X0 + rnd() * (X1 - X0), rnd() * 620, .5 + rnd() * rnd() * 1.3, rnd() < .2 ? '#cfe0ff' : '#ffffff', tw ? ` class="star" style="animation-delay:-${f(rnd() * 5)}s"` : ` opacity="${f(.35 + rnd() * .6)}"`);
  }
  s += `<line x1="-60" y1="150" x2="-14" y2="127" stroke="#fff" stroke-width="1.5" stroke-linecap="round" class="shoot"/>`;

  // two ranges of mountains, hazed with distance where they meet the loch
  s += range(X0, X1, 884, [420, 680], [170, 330], 300, rnd, { lit: '#1d2d5e', shade: '#152149', snow: '#aebfe6', snowShade: '#7389bd' });
  s += range(X0, X1, 884, [260, 420], [70, 150], 210, rnd, { lit: '#17244e', shade: '#101a3d', snow: '#8fa4d2', snowShade: '#6076ab' });
  s += rect(X0, 700, X1 - X0, 190, 'url(#cs-haze)');

  // the far shore's pinewood, then the frozen loch
  let wood = 'M-340 890V876';
  for (let x = -340; x < X1;) { const w = 7 + rnd() * 8, h = 8 + rnd() * 17; wood += `l${f(w / 2)} ${f(-h)}l${f(w / 2)} ${f(h)}`; x += w; }
  s += `<path d="${wood}V890Z" fill="#0b1532"/>` + rect(-340, 876, X1 + 340, 130, 'url(#cs-loch)');
  for (let i = 0; i < 26; i++) { const x = -330 + rnd() * 520, y = 884 + rnd() * 70; s += rect(x, y, 30 + rnd() * 90, 1.2, '#dfe9fb', ` opacity="${f(.06 + rnd() * .16)}"`); }

  // the bridge: six arches from the near shore to the gate, a lantern on every pier
  let br = `M-334 ${f(deckY(-334))}L300 ${f(deckY(300))}V905H-334Z`;
  for (let k = 0; k < 6; k++) { const x = -306 + k * 90, top = deckY(x + 33) + 20; br += `M${x} 905V${f(top + 33)}A33 33 0 0 1 ${x + 66} ${f(top + 33)}V905Z`; }
  s += `<path d="${br}" fill="url(#cs-bridge)" fill-rule="evenodd"/>`;
  s += poly([[-334, deckY(-334) - 8], [300, deckY(300) - 8], [300, deckY(300)], [-334, deckY(-334)]], '#2d3a69');
  s += line(-334, deckY(-334) - 8.6, 300, deckY(300) - 8.6, C.snow, 2.8, ' stroke-linecap="round"');
  for (let k = 0; k < 7; k++) {
    const x = -318 + k * 90, y = deckY(x) - 9;
    s += rect(x - 1.2, y - 13, 2.4, 13, '#0a1024') + dot(x, y - 16, 15, 'url(#cs-glow)', ` class="fl${k % 4}"`) + dot(x, y - 16, 3, '#ffe2a0');
    s += rect(x - 1.4, 906, 2.8, 46, '#ffcf70', ' opacity=".2"');                           // its light on the ice
    if (k < 6) s += lights(x, y - 11, x + 90, deckY(x + 90) - 20, 4, 7);
  }

  // the near shore, with a village on it
  const shore = [[X0, 1010]];
  for (let x = X0; x < -330; x += 90) shore.push([x, landY(x)]);
  shore.push([-334, deckY(-334) - 2], [-316, 852], [-300, 880], [-286, 910], [-286, 1010]);
  s += poly(shore, 'url(#cs-shore)');
  for (const [x, w, h, kirk] of [[-470, 26, 16], [-520, 30, 19], [-585, 24, 15], [-640, 34, 30, 1], [-705, 28, 17], [-760, 24, 15], [-835, 30, 18], [-930, 26, 16], [-1010, 28, 17]]) {
    const y = landY(x) + 3;
    if (kirk) s += rect(x - 6, y - h - 22, 12, 24, '#101a3c') + cone(x, y - h - 22, 16, 30, { finial: false });
    s += rect(x - w / 2, y - h, w, h, '#101a3c') + poly([[x - w / 2 - 3, y - h], [x, y - h - w * .42], [x + w / 2 + 3, y - h]], C.snowDim);
    s += dot(x - w * .2, y - h * .45, 9, 'url(#cs-glow)') + rect(x - w * .2 - 2, y - h * .45 - 2.5, 4, 5, '#ffd98a');
    if (w > 27) s += rect(x + w * .2 - 2, y - h * .45 - 2.5, 4, 5, '#ffd98a');
  }
  s += smoke(-513, landY(-520) - 30);
  for (let x = X0 + 60; x < -420;) { const h = 34 + rnd() * 40; s += pine(x, landY(x) + 14 + rnd() * 30, h, '#0b1730'); x += 55 + rnd() * 150; }

  // ----- the crag -----
  // Buttresses of rock from the wall's foot down to the loch: the ones that face the moon are lit,
  // the clefts between them are dark, and where a buttress kinks there is a shelf with snow on it.
  const LIT = '#32427a', MID = '#222e5e', DARK = '#0d1432';
  s += poly([[150, 1010], [196, 930], [222, 884], [240, 868], [250, 834], [270, 816], [278, 786], [294, 772], [300, 760], [372, 760], [376, 730], [372, 702], [382, 674], [374, 662], [424, 656], [424, 652], [905, 652], [914, 672], [930, 682], [940, 706], [986, 712], [1000, 742], [1012, 790], [1042, 832], [1062, 930], [1096, 1010]], MID);
  s += poly([[300, 760], [372, 760], [382, 800], [362, 868], [372, 1010], [150, 1010], [196, 930], [222, 884], [240, 868], [250, 834], [270, 816], [278, 786], [294, 772]], 'url(#cs-flank)');
  s += poly([[300, 762], [334, 762], [322, 838], [286, 902], [264, 858], [280, 800]], '#4a5d9c', ' opacity=".7"');
  s += poly([[372, 702], [382, 674], [374, 662], [424, 656], [428, 742], [410, 860], [400, 1010], [372, 1010], [362, 868], [382, 800], [376, 730]], LIT);
  const edges = [[[424, 656], [428, 742], [410, 860], [400, 1010]], [[502, 656], [514, 722], [498, 824], [506, 1010]], [[550, 656], [542, 762], [560, 852], [548, 1010]], [[628, 656], [642, 732], [624, 842], [634, 1010]],
    [[692, 656], [686, 762], [704, 852], [694, 1010]], [[772, 656], [792, 742], [776, 852], [786, 1010]], [[828, 656], [822, 762], [838, 852], [828, 1010]], [[905, 652], [914, 672], [930, 682], [940, 706], [932, 782], [906, 862], [912, 1010]]];
  [MID, DARK, LIT, DARK, MID, DARK, MID].forEach((fill, i) => { s += poly([...edges[i], ...[...edges[i + 1]].reverse()], fill); });
  s += poly([[940, 706], [986, 712], [1000, 742], [1012, 790], [1042, 832], [1062, 930], [1096, 1010], [912, 1010], [906, 862], [932, 782]], DARK);
  for (const i of [0, 2, 4, 6]) s += `<polyline points="${P(edges[i].slice(0, 3))}" fill="none" stroke="#8ba0da" stroke-width="1.5" opacity=".55"/>`;
  s += rect(140, 800, 970, 215, 'url(#cs-foot)');
  for (const [x, y, w, h] of [[218, 886, 30, 8], [246, 836, 26, 7], [272, 788, 24, 7], [370, 664, 54, 8], [938, 708, 50, 8], [1002, 792, 34, 8], [1036, 834, 30, 8],
    [500, 724, 30, 7], [628, 734, 30, 7], [776, 744, 32, 7], [530, 764, 26, 6], [674, 764, 26, 6], [812, 764, 24, 6], [416, 744, 26, 6], [918, 784, 28, 6]]) s += lump(x, y, w, h);
  s += `<path d="M424 652H906v5${'q-8 6 -16.07 0'.repeat(30)}Z" fill="${C.snow}"/>`;
  s += pine(258, 868, 40, '#081424') + pine(232, 888, 26, '#081424') + pine(1000, 716, 44, '#081424') + pine(516, 724, 30, '#081424') + pine(790, 744, 34, '#081424');

  // ----- the castle -----
  // far towers, pale with distance
  const hazy = { fill: C.far, shade: .2, rim: .28 }, hazyRoof = { fill: C.roofFar, snowFill: C.snowDim, shade: .2 };
  s += tower(474, 640, 372, 30, hazy) + cone(474, 372, 40, 82, hazyRoof) + win(474, 392, true, 5, 9);
  s += tower(552, 640, 292, 42, hazy) + cone(552, 292, 54, 118, hazyRoof) + win(552, 320, true, 5, 9) + win(552, 380, false, 5, 9);
  s += tower(828, 640, 336, 36, hazy) + cone(828, 336, 46, 96, hazyRoof) + win(828, 360, true, 5, 9);

  // the round tower
  s += tower(398, 704, 322, 52, { w2: 40 }) + stones(378, 340, 40, 330, 26, rnd) + cone(398, 322, 48, 64);
  s += win(398, 336, true, 6, 11) + win(398, 430, false, 6, 11) + win(398, 520, true, 6, 11) + lancet(398, 600, 10, 18, false);

  // the great hall
  s += rect(430, 520, 184, 124, C.wall) + rect(570, 520, 44, 124, C.shade, ' opacity=".28"') + stones(432, 524, 180, 90, 22, rnd);
  s += poly([[424, 522], [438, 462], [606, 462], [618, 522]], C.roof);
  s += `<path d="M439 463H605L615 510${'q-11.75 9 -23.5 0'.repeat(8)}Z" fill="${C.snow}"/>` + poly([[566, 463], [605, 463], [615, 510], [580, 510]], C.snowShade, ' opacity=".6"');
  s += rect(516, 442, 10, 22, C.wall) + cone(521, 444, 17, 48);
  for (let i = 0; i < 5; i++) { const x = 446 + i * 38; s += rect(x - 4, 530, 8, 114, '#1f2a54') + rect(x - 5, 528, 10, 3, C.snow, ' rx="1.5"'); }
  for (let i = 0; i < 4; i++) s += lancet(465 + i * 38, 540, 18, 62, true, true);

  // the range between the keep and the east tower
  s += rect(754, 474, 50, 170, C.wall) + poly([[750, 476], [760, 444], [800, 444], [808, 476]], C.roof) + `<path d="M761 445H799L805 470q-7.3 6 -14.6 0q-7.3 6 -14.6 0q-7.3 6 -14.6 0Z" fill="${C.snow}"/>` + win(784, 500) + win(784, 560, false);

  // the keep: a tower house, plain below, corbelled out above
  s += rect(612, 352, 150, 292, C.harl) + rect(716, 352, 46, 292, C.shade, ' opacity=".3"') + line(613, 352, 613, 644, C.rim, 1.6, ' opacity=".45"') + stones(616, 360, 142, 250, 46, rnd);
  for (let i = 0; i < 3; i++) s += rect(610 - i * 2, 352 - (i + 1) * 4, 154 + i * 4, 4.2, i % 2 ? '#2b2450' : '#4a3d74');
  s += rect(604, 300, 166, 40, C.harl) + rect(724, 300, 46, 40, C.shade, ' opacity=".3"');
  s += rect(660, 202, 12, 26, C.harl) + rect(658, 199, 16, 3.6, C.snow, ' rx="1.8"') + smoke(666, 194);
  s += crowGable(618, 702, 300, 226, 5, C.harl) + lancet(660, 250, 10, 20);
  s += tower(730, 352, 236, 48, { fill: C.harl }) + cone(730, 236, 60, 112, { finial: false });
  s += line(730, 126, 730, 88, '#c9a85a', 1.4) + `<path d="M730 89q14 -4 27 2q-13 4 -27 10z" fill="${C.berry}" class="pennant"/>`;
  s += poly([[604, 360], [620, 360], [632, 342], [592, 342]], '#2b2450') + tower(612, 342, 290, 36, { fill: C.harl }) + cone(612, 290, 46, 66) + win(612, 308, true, 5, 10);
  s += poly([[760, 360], [776, 360], [785, 344], [751, 344]], '#2b2450') + tower(768, 344, 302, 30, { fill: C.harl }) + cone(768, 302, 40, 56) + win(768, 318, false, 5, 10);
  for (const [x, y, on] of [[640, 392, 1], [680, 392, 0], [640, 446, 0], [680, 446, 1], [640, 500, 1], [680, 500, 1], [640, 560, 0], [680, 560, 1], [636, 312, 1], [690, 312, 1], [730, 262, 1], [730, 316, 0], [730, 420, 1], [730, 500, 0]]) s += win(x, y, !!on, 7, 12);

  // the east tower: an Irish tower house, with its caphouse and a turret on the corner
  s += rect(826, 376, 36, 32, C.wall) + cone(844, 378, 48, 28, { finial: false });
  s += rect(800, 412, 86, 232, C.wall) + rect(858, 412, 28, 232, C.shade, ' opacity=".32"') + line(801, 412, 801, 644, C.rim, 1.6, ' opacity=".45"') + stones(803, 420, 80, 200, 28, rnd);
  s += rect(796, 403, 94, 10, '#1c2549') + crenels(796, 890, 403, { m: 14, h: 13 });
  s += poly([[878, 428], [892, 428], [898, 412], [872, 412]], '#1c2549') + tower(885, 412, 364, 24) + cone(885, 364, 32, 46);
  s += lancet(843, 446, 14, 30, true, true) + win(822, 512) + win(862, 540, false) + win(843, 584);

  // the wall stepping down to the bastion at the cliff's edge
  for (let i = 0; i < 3; i++) { const x = 886 + i * 16, top = 620 + i * 12; s += rect(x, top, 16.5, 60, C.near) + crenels(x + 3, x + 13, top, { m: 9, h: 8, fill: C.near }); }
  s += tower(954, 736, 644, 56) + rect(924, 640, 60, 7, '#1c2549') + cone(954, 642, 68, 62) + win(954, 666) + win(954, 700, false);

  // the curtain wall along the top of the crag, hung with lights
  s += rect(424, 614, 462, 46, C.near) + stones(426, 618, 458, 34, 40, rnd) + line(424, 615, 886, 615, '#3a4879', 1.5) + crenels(424, 886, 614, { m: 13, h: 11, fill: C.near });
  for (let x = 470; x < 880; x += 82) s += rect(x, 630, 2.4, 12, '#060a1c', ' opacity=".7"');
  for (let x = 432; x < 870; x += 90) s += lights(x, 622, Math.min(x + 90, 882), 622, 4.5, 8);

  // the way up from the gate, the gatehouse, and the gate itself
  for (let i = 0; i < 4; i++) { const x = 372 + i * 13, top = 700 - i * 20; s += rect(x, top, 13.5, 764 - top, C.near) + crenels(x + 2.5, x + 10.5, top, { m: 8, h: 8, fill: C.near }); }
  s += rect(318, 692, 34, 70, C.near) + crenels(319, 351, 692, { m: 8, h: 7, fill: C.near });
  s += tower(306, 762, 678, 34) + cone(306, 678, 44, 52) + win(306, 702) + tower(364, 762, 678, 34) + cone(364, 678, 44, 52) + win(364, 702);
  s += dot(335, 742, 44, 'url(#cs-glow)') + lancet(335, 716, 22, 46) + [329, 335, 341].map(x => line(x, 722, x, 762, '#7a5220', 1, ' opacity=".55"')).join('');
  s += `<circle cx="335" cy="705" r="5.5" fill="none" stroke="#2f8a57" stroke-width="3.2"/>` + dot(335, 710.5, 1.7, C.berry) + dot(332, 700.6, 1.1, C.berry) + dot(338.6, 702, 1.1, C.berry);
  s += rect(296, 757, 80, 5, C.snow, ' rx="2.5" opacity=".9"');

  s += rect(X0, 850, X1 - X0, 125, 'url(#cs-mist)');

  // ----- the snow at our feet, and the pines that frame it all -----
  let drift = `M${X0} 1010`;
  for (let x = X0; x <= X1; x += 40) drift += `L${x} ${f(driftY(x))}`;
  const pines = [[1016, 250], [918, 120], [128, 150], [-40, 96]];
  for (let x = -220; x > X0;) { pines.push([x, 110 + rnd() * 150]); x -= 150 + rnd() * 300; }
  for (let x = 1180; x < X1;) { pines.push([x, 110 + rnd() * 150]); x += 150 + rnd() * 300; }
  for (const [x, h] of pines) s += pine(x, driftY(x) + 16, h);
  s += `<path d="${drift}L${X1} 1010Z" fill="url(#cs-drift)"/>`;
  return `<svg class="scene" viewBox="0 0 1000 1000" preserveAspectRatio="xMaxYMax meet" aria-hidden="true">${s}</svg>`;
}

export const CASTLE = build();
