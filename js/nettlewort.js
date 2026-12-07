// Everything Professor Nettlewort says in Potions and Advanced Potions, written once. The game shows each line
// in the dialogue box and plays its recording, media/nettlewort/<key>.mp3 (made once with ElevenLabs), if there
// is one; a line with no recording is simply shown. If you change a line, record it again. No line says
// anything about the player (not even a name or a mark), so every recording is the same for everyone.
export const LINES = {
  // ---- Potions ----
  sit: 'Sit. Do not touch anything yet.',
  patience: 'Potion-making has no patience for flourishes. You will follow the recipe on the card, in order, or you will start again.',
  bottles: 'To pick up a bottle, hold your wand over it. Carry it above the cauldron and it pours one measure, then another, until you lift it away. Put it back on the shelf when you are done.',
  stir: 'To stir, pick up the spoon and circle your wand around the cauldron. The right way round, the right number of times.',
  charms: 'When the recipe calls for fire or water, you already know the charms.',
  'rec-healing': 'Peppermint Cocoa. In a duel, it restores your health. Begin.',
  'rec-focus': 'Gingerbread Tonic. In a duel, it slows your opponent. Begin.',
  'rec-thunder': 'Thunderbrew. In a duel, it doubles the power of your spells. Begin.',
  soup: 'That is not a potion. That is soup. Empty the cauldron and begin again.',
  passed: 'Potions: passed. Keep those bottles close. You will want them when someone starts throwing hexes at you.',
  bench: 'One more thing. A potion drunk in a duel is gone. When your satchel runs low, come back to my bench. The cauldron is yours: brew from your book, or try something of your own.',

  // ---- the Brew bench (after the class is passed) ----
  'bench-hello': 'Back again. The cauldron is lit, more or less. What are we making?',
  'bench-exp': 'An experiment. Put in what you like, stir how you like, and bottle it. If it blows up, it was educational.',
  'bench-found': 'Hm. That is in no book I ever wrote. Write it in yours.',
  'bench-sludge': 'Sludge. Empty it, and think harder.',
  'bench-boom': 'And that is why we keep the windows open.',

  // ---- Advanced Potions ----
  'adv-welcome': 'So. You can follow a recipe. Half the school can follow a recipe.',
  'adv-master': 'These are master recipes: longer, the fire lit and doused more than once, and far less forgiving. I will not bottle anything under seventy per cent.',
  'adv-shelf': 'And you will notice the ingredients are on the top shelf. That is not an accident.',
  'adv-call': 'Point your wand at the jar you want and call it down with Advenio. Then lift it with Driftaloft and pour while the charm holds. When it wears off, the jar goes home, and you call it again.',
  'adv-shapes': 'The card names the charms. It will not show you their shapes. You know them, or you would not be in this room.',
  'adv-begin': 'Begin.',
  'adv-again': 'I have scraped better off the bottom of a cauldron. Again, from the first step.',
  'adv-passed': 'Advanced Potions: passed. Acceptable. Do not let it go to your head.',

  // ---- the Goldenhour Elixir (extra credit) ----
  'luck-offer': 'One more thing. There is a potion I offer to perhaps one student in a year. The Goldenhour Elixir. Bottled luck, for one long night.',
  'luck-how': 'It is not on a card. It is in this book: two tinctures, a blend of the two, and then the elixir itself, each added to the next. And all of it before the sand runs out.',
  'luck-optional': 'Fail, and you have still passed my class. Succeed, and you will be glad of it on the longest night of the year.',
  'luck-start': 'Open the book. Turn the glass. Go.',
  'luck-tincture': 'Into a flask with it. It goes back on the shelf with the others. You will need it.',
  'luck-blend': 'Good. Now the blend goes into the elixir.',
  'luck-done': 'Gold. Clear, warm gold. In twenty years I have seen that colour a handful of times. Keep it close.',
  'luck-time': 'The sand is out. It has gone grey. No matter: you have passed my class, and that was never the elixir’s job.',
  'luck-spoiled': 'Grey. It has spoiled. No matter: you have passed my class, and that was never the elixir’s job.',
  'luck-declined': 'Very well. Another time, perhaps.',
};

// A line for ctx.say: one key, or several keys read one after another as one line.
export function line(keys) {
  keys = [].concat(keys);
  return { text: keys.map(k => LINES[k]).join(' '), voice: keys.map(k => 'nettlewort/' + k) };
}
