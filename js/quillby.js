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

  // ---- Advanced Charms ----
  'adv-welcome': 'Ah, my advanced group! Today, three charms well worth knowing on the night of the Ball.',
  'adv-names': 'Each has a name, and a word you say aloud. The name is for the books. The word is for the wand.',
  glassveil: 'First, Glassveil. It makes a thing as clear as window glass, for a little while. Watch my tin of mince pies.',
  'word-glassveil': 'Vitra Vela!',
  'veil-task-1': 'Now. Wexley here guards my desk. He is only bronze, but he misses nothing that moves.',
  'veil-task-2': 'Cast Glassveil on yourself, slip past him, and fetch my tin before the charm wears off.',
  spotted: 'Spotted! Wexley never misses a thing. Cast it again, and be quicker.',
  'veil-done': 'Not a feather ruffled. You may keep one mince pie. One.',
  hithercall: 'Next, Hithercall. Point at a thing, and it comes to your hand. Observe: my bell.',
  'word-hithercall': 'Advenio!',
  'call-task': 'My shelf is a disgrace. Fetch down whatever I ask for. Cast first, then point.',
  'want-teapot': 'The teapot, if you would.',
  'want-snowglobe': 'My snow globe, please.',
  'want-bell': 'The brass bell.',
  'want-sweetjar': 'The jar of sweets.',
  'want-drum': 'The little drum.',
  'want-globe': 'The globe, please.',
  'call-wrong': 'Not that one! Back it goes.',
  'call-done': 'Splendid. My shelf has not been this tidy in years.',
  lanternsight: 'Last, Lanternsight. A sweep of light that shows what has been hidden. It never lasts, so look sharp.',
  'word-lanternsight': 'Aperilux!',
  'seek-task': 'Three things are hidden in this very room. Cast Lanternsight, and point at each one while the light holds.',
  'found-runes': 'Runes, carved into your desk!',
  'found-key': 'A key on my chalk ledge. So that is where it went.',
  'found-door': 'A little door! Forty years I have taught in this room.',
  'seek-done': 'All three. You have sharp eyes.',
  'adv-final': 'Now all three together, against the sand. I shall only name them.',
  'adv-passed': 'Well done. Remember these three. I have a feeling you will need them before the night is out.',
};

// A line for ctx.say: one key, or several keys read one after another as one line.
export function line(keys) {
  keys = [].concat(keys);
  return { text: keys.map(k => LINES[k]).join(' '), voice: keys.map(k => 'quillby/' + k) };
}
