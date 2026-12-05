// The three moving pictures on the "How would you like to play?" screen: a pointing finger, a wand
// and the mouse pointer, each drawing the same glowing swish, so the choice explains itself.
// They are small SVG drawings that animate themselves; with "reduce motion" on they stand still.

// the swish every one of them draws, in a picture 220 wide and 170 tall
const SWISH = [[[52, 98], [62, 44], [118, 32], [122, 68]], [[122, 68], [125, 98], [84, 100], [90, 70]], [[90, 70], [97, 36], [150, 40], [172, 74]]];
const PATH = 'M52 98 ' + SWISH.map(s => `C${s[1]} ${s[2]} ${s[3]}`).join(' ').replace(/,/g, ' ');
const bez = ([a, b, c, d], t) => { const u = 1 - t; return [0, 1].map(i => u * u * u * a[i] + 3 * u * u * t * b[i] + 3 * u * t * t * c[i] + t * t * t * d[i]); };
// points all the way along it, evenly spaced, so a sparkle can be left wherever the tip has been
const ALONG = (() => {
  const pts = [];
  for (const s of SWISH) for (let i = 0; i < 80; i++) pts.push(bez(s, i / 80));
  pts.push(SWISH[2][3]);
  let run = 0; const far = pts.map((p, i) => (run += i ? Math.hypot(p[0] - pts[i - 1][0], p[1] - pts[i - 1][1]) : 0));
  return f => pts[far.findIndex(d => d >= f * run)] || pts[pts.length - 1];
})();

const DUR = 3.8, DRAW = .6, FADE = .82;                    // one loop, in seconds; when the swish is finished; when it has faded
// soft shading, so the hand, the wand and the mouse look lit from the upper left rather than cut out of paper
const glove = k => `fill="url(#${k}-glove)" stroke="#b9a885" stroke-width="1.2"`;
const SHADES = k => `<linearGradient id="${k}-glove" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="#fffdf5"/><stop offset=".55" stop-color="#f1e9d6"/><stop offset="1" stop-color="#cdbf9f"/></linearGradient>
<linearGradient id="${k}-sleeve" x1="0" y1="0" x2="1" y2="0"><stop offset="0" stop-color="#5f0b17"/><stop offset=".4" stop-color="#b8202f"/><stop offset="1" stop-color="#74101d"/></linearGradient>
<linearGradient id="${k}-gold" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#fbe9ae"/><stop offset=".5" stop-color="#e3b958"/><stop offset="1" stop-color="#a87529"/></linearGradient>
<linearGradient id="${k}-wood" gradientUnits="userSpaceOnUse" x1="7" y1="43.5" x2="17" y2="40.5"><stop offset="0" stop-color="#3d220e"/><stop offset=".45" stop-color="#8a5a34"/><stop offset=".7" stop-color="#c79563"/><stop offset="1" stop-color="#6b4020"/></linearGradient>
<linearGradient id="${k}-shell" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="#ffffff"/><stop offset=".5" stop-color="#ece7da"/><stop offset="1" stop-color="#b9b09a"/></linearGradient>
<radialGradient id="${k}-warm"><stop offset="0" stop-color="#ffdc8a" stop-opacity=".55"/><stop offset="1" stop-color="#ffdc8a" stop-opacity="0"/></radialGradient>
<filter id="${k}-shade" x="-40%" y="-40%" width="180%" height="180%"><feDropShadow dx="2" dy="4" stdDeviation="3.2" flood-color="#02050f" flood-opacity=".6"/></filter>`;
const FOLD = 'fill="none" stroke="#c9ba98" stroke-width="1.4" stroke-linecap="round"';
const STAR = 'M0-6 1.4-1.4 6 0 1.4 1.4 0 6-1.4 1.4-6 0-1.4-1.4Z';

// Each of these is drawn with its tip at (0, 0), so that the tip is what follows the swish.
const HOLDS = k => { const GLOVE = glove(k); return {
  // a gloved hand, pointing
  finger: `<g transform="rotate(-10)">
<rect x="-17" y="88" width="50" height="160" rx="6" fill="url(#${k}-sleeve)"/>
<rect x="-19" y="76" width="54" height="16" rx="6" fill="url(#${k}-gold)" stroke="#8f6220" stroke-width="1.1"/>
<rect x="-26" y="40" width="15" height="30" rx="7.5" transform="rotate(-28 -18 62)" ${GLOVE}/>
<circle cx="14" cy="40" r="7.6" ${GLOVE}/><circle cx="25" cy="44" r="7" ${GLOVE}/>
<rect x="-13" y="35" width="45" height="46" rx="13" ${GLOVE}/>
<rect x="-7.5" y="0" width="15" height="54" rx="7.5" ${GLOVE}/>
<path d="M8.5 41v15M20 44v13" ${FOLD}/></g>`,
  // a wand in a gloved fist
  wand: `<polygon points="-1.9,.7 1.9,-.7 29,83.5 19,87" fill="url(#${k}-wood)"/>
<line x1="15.4" y1="56.5" x2="17" y2="62" stroke="#e8c36a" stroke-width="7.5"/><line x1="15.1" y1="55.4" x2="15.5" y2="56.8" stroke="#fbe9ae" stroke-width="7.5"/>
<g transform="rotate(-16 24 92)">
<rect x="7" y="116" width="36" height="160" rx="6" fill="url(#${k}-sleeve)"/>
<rect x="3" y="104" width="44" height="15" rx="6" fill="url(#${k}-gold)" stroke="#8f6220" stroke-width="1.1"/>
<rect x="5" y="76" width="40" height="32" rx="13" ${GLOVE}/>
<path d="M15.500 79v10M25 78v11M34.500 79v10" ${FOLD}/>
<rect x="0" y="86" width="27" height="14" rx="7" ${GLOVE}/></g>`,
  // the pointer on the screen
  mouse: `<path d="M0 0V31L8.200 23.800 13.800 36.200 19 33.900 13.400 21.800H23.800Z" fill="#fff" stroke="#16203c" stroke-width="2.2" stroke-linejoin="round"/>`,
}; };
// what sits behind the swish: for the mouse, the mouse itself
const BEHIND = k => ({
  mouse: `<g class="art-mouse" filter="url(#${k}-shade)"><rect x="79" y="114" width="62" height="96" rx="31" fill="url(#${k}-shell)" stroke="#a79c82" stroke-width="1.4"/>
<path d="M110 114v38M79 152h62" fill="none" stroke="#a79c82" stroke-width="1.4"/><rect x="105.500" y="127" width="9" height="17" rx="4.500" fill="#b81c2d"/></g>`,
});
const SKY = [[18, 22, 1], [40, 12, .7], [66, 28, .8], [96, 14, 1.1], [141, 20, .7], [168, 12, 1], [197, 30, .8], [206, 62, .7], [14, 60, .8], [184, 104, .7], [28, 118, .9], [152, 132, .6]];

export function playArt(id) {
  const still = matchMedia('(prefers-reduced-motion: reduce)').matches, k = `pa-${id}`;
  const loop = `dur="${DUR}s" repeatCount="indefinite"`;
  const draw = still ? '' : `<animate attributeName="stroke-dashoffset" values="100;0;0" keyTimes="0;${DRAW};1" ${loop}/><animate attributeName="opacity" values="1;1;0;0" keyTimes="0;${DRAW};${FADE};1" ${loop}/>`;
  const dash = still ? '' : 'stroke-dasharray="100" stroke-dashoffset="100"';
  const sparkles = [.14, .32, .5, .68, .86].map((f, i) => {
    const [x, y] = ALONG(f), at = f * DRAW, s = i % 2 ? .62 : 1, dx = (i % 2 ? 7 : -6), dy = (i % 3 ? -7 : 6);
    return `<path d="${STAR}" transform="translate(${(x + dx).toFixed(1)} ${(y + dy).toFixed(1)}) scale(${s})" fill="#fff8dc" opacity="${still ? .85 : 0}">${still ? '' : `<animate attributeName="opacity" values="0;0;1;.55;0" keyTimes="0;${at.toFixed(3)};${(at + .03).toFixed(3)};${FADE};1" ${loop}/>`}</path>`;
  }).join('');
  const end = SWISH[2][3];
  return `<svg class="play-art" viewBox="0 0 220 170" aria-hidden="true">
<defs><radialGradient id="${k}-sky" cx=".5" cy=".36" r=".8"><stop offset="0" stop-color="#24468a"/><stop offset=".55" stop-color="#0d1c44"/><stop offset="1" stop-color="#060d24"/></radialGradient>
<filter id="${k}-glow" x="-60%" y="-60%" width="220%" height="220%"><feGaussianBlur stdDeviation="2.6" result="b"/><feMerge><feMergeNode in="b"/><feMergeNode in="SourceGraphic"/></feMerge></filter>
${SHADES(k)}<path id="${k}-way" d="${PATH}"/></defs>
<rect width="220" height="170" fill="url(#${k}-sky)"/>
${SKY.map(([x, y, r]) => `<circle cx="${x}" cy="${y}" r="${r}" fill="#dfe9ff" opacity=".7"/>`).join('')}
${BEHIND(k)[id] || ''}
<g filter="url(#${k}-glow)" fill="none" stroke-linecap="round">
<path d="${PATH}" pathLength="100" stroke="#ffcf6b" stroke-width="7" opacity=".45" ${dash}>${draw.replace('values="1;1;0;0"', 'values=".45;.45;0;0"')}</path>
<path d="${PATH}" pathLength="100" stroke="#fff6d2" stroke-width="3" ${dash}>${draw}</path>
${sparkles}</g>
<g ${still ? `transform="translate(${end[0]} ${end[1]})"` : ''}>${still ? '' : `<animateMotion ${loop} calcMode="linear" keyPoints="0;1;1;0" keyTimes="0;${DRAW};${FADE};1"><mpath href="#${k}-way"/></animateMotion>`}
<g filter="url(#${k}-shade)">${HOLDS(k)[id]}</g><circle r="26" fill="url(#${k}-warm)"/>
<circle r="10" fill="#ffd77a" opacity=".6" filter="url(#${k}-glow)"/><circle r="3.200" fill="#fff"/></g>
</svg>`;
}
