// Everything Professor Quillby says in the Charms class, written once. The game shows each line in the
// dialogue box and plays its recording, media/quillby/<key>.mp3 (made once with ElevenLabs). If you change
// a line, record it again; a line with no recording is simply shown. No line says anything about the
// player (not even a name), so every recording is the same for everyone.
export const LINES = {
  welcome: 'Welcome, welcome! Wands out, sleeves up, and do mind the tinsel.',
  twothings: 'A charm is two things at once: a shape drawn with the wand, and a word spoken as if you mean it.',
  'show-mouse': 'I shall show you each charm first, and chalk its shape on the board. Then click the glowing dot and follow the line. Three clean castings, and the charm is yours.',
  'show-wand': 'I shall show you each charm first, and chalk its shape on the board. Then touch the glowing dot with the tip of your wand and follow the line. Three clean castings, and the charm is yours.',

  candelume: 'First, a little light, for the darkest nights of the year. Watch my wand.',
  'word-candelume': 'Candelume!',
  'turn-1': 'Now you. Just as I did.',
  'turn-2': 'Your turn!',
  'turn-3': 'Off you go, then.',

  driftaloft: 'Lovely. Now something with a little lift to it. There is a feather on the desk in front of you. Watch.',
  'word-driftaloft': 'Driftaloft!',
  steer: 'Oh, splendid! While the charm holds, the feather goes wherever your wand points. Take it for a spin!',
  landed: 'And down she floats. Beautifully done.',

  'test-mouse': 'Now a small test, without my chalk. Press the mouse button and hold it down. Draw the shape in one flowing motion, then let go, and the spell is released.',
  'test-wand': 'Now a small test, without my chalk. Hold your wand still for a moment. Draw the shape in one flowing motion, then hold still again, and the spell is released.',
  sputter: 'If the wand sputters, simply try again.',

  chest: 'Just so! Two more. That little chest on your desk is locked. Let us fix that.',
  'word-ribbonundo': 'Ribbonundo!',

  fire: 'And now, carefully: fire. Aim it at the brazier, not at me.',
  'word-hearthflare': 'Hearthflare!',
  toasty: 'Lovely and toasty. Every casting feeds the fire, you see. Four is plenty. Five, and I shall not be held responsible.',
  four: 'Four! That is quite enough fire, thank you.',
  longer: 'A longer test. Three charms, one after another.',

  'mishap-1': 'Oh! Oh dear. Oh dear, oh dear. My marking!',
  'mishap-2': 'Thawsplash! Thawsplash! Thaw-SPLASH!',
  'mishap-3': 'There. Out. A little damp, a touch crispy, but out.',
  'mishap-4': 'I am afraid that costs your house ten points. Fire is a friend only while you keep it small.',

  water: 'The brazier is still burning, I notice. Every student who learns fire must also learn water.',
  'word-thawsplash': 'Thawsplash!',

  'final-1': 'Your end-of-term test. Three rounds of three charms.',
  'final-2': 'This time I shall only name them, and you will be racing my sand-timer. If you are truly stuck, the shape will come back to you after a couple of tries.',
  sand: 'The sand has run out! No matter. The same three again.',
  passed: 'Passed! Five charms to your name. Professor Nettlewort is expecting you in the dungeons.',
};

// A line for ctx.say: one key, or several keys read one after another as one line.
export function line(keys) {
  keys = [].concat(keys);
  return { text: keys.map(k => LINES[k]).join(' '), voice: keys.map(k => 'quillby/' + k) };
}
