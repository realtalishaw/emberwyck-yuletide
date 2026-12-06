// Everything Headmaster Marrowmere says at the Sorting, written once. The game shows each line in the
// dialogue box and plays its recording, media/marrowmere/<key>.mp3 (made once with ElevenLabs, in the
// same voice that reads the letter). If you change a line, record it again; a line with no recording is
// simply shown. No line says anything about the player (not even a name), so every recording is the
// same for everyone.
export const LINES = {
  welcome: 'Welcome, all of you, to Emberwyck Academy, and to the Great Hall, on the coldest, brightest night of the year.',
  belong: 'Before you take your seats, the school must know where you belong. Every student here belongs to one of four houses.',
  emberhart: 'Emberhart, for the bold of heart: first through the door, whatever waits behind it.',
  quillmoor: 'Quillmoor, for the curious of mind, who always ask the next question.',
  hearthwell: 'Hearthwell, for the kind and steadfast, who leave nobody out in the cold.',
  duskthorn: 'And Duskthorn, for the sharp and resourceful, who know there is always a way.',
  lantern: 'Above the great tree hangs the Lantern of Four Flames. It has sorted every student who ever walked through those doors.',
  answer: 'It will ask you a few questions. Answer as yourself, not as who you think you ought to be. It can tell.',
  chosen: 'The Lantern has chosen…',
  'name-emberhart': 'Emberhart!',
  'name-quillmoor': 'Quillmoor!',
  'name-hearthwell': 'Hearthwell!',
  'name-duskthorn': 'Duskthorn!',
  feast: 'Welcome to your house. Now, take your seat, and let the feast begin!',

  // ---- the Longest Night: thawed out of the ice in the dark hall (finale.js, longnight)
  'ln-thanks': 'Ah… warmth. Thank you. I was beginning to think I would stand in that ice until spring.',
  'ln-storm': 'At the twelfth stroke the storm broke in, tore the Lantern’s flame into four, one for each house, and flung them out into the night.',
  'ln-night': 'Until all four burn together again, this night will not end. No dawn will come. Only the dark, and the cold, growing deeper.',
  'ln-flame': 'There is one hope. Deep in the frozen passages beneath the castle burns the Eternal Flame. Only it can call the four flames home and light the Lantern again.',
  'ln-send': 'The way down is dark, and the storm has set guards in it. Go carefully, and go with my blessing.',
  'ln-luck': 'And you carry the Goldenhour Elixir, I see. Good. Tonight, luck will walk beside you.',

  // ---- dawn: the flames come home, and the graduation (finale.js, dawn)
  'dawn-home': 'Look! They are coming home!',
  'dawn-over': 'The Longest Night is over, and the morning has come at last. Because of you.',
  'dawn-bravery': 'For bravery, going down alone into the dark: fifty points.',
  'dawn-courage': 'For courage, standing your ground against the storm’s own knights: fifty points.',
  'dawn-skill': 'And for skill, with a wand that would make every professor in this school proud: fifty points more.',
  'dawn-graduate': 'And so, by the light of the Lantern of Four Flames, I declare you, officially, a graduate of Emberwyck Academy.',
  'dawn-end': 'Now, the hall is warm, the music is playing, and I am told there is breakfast. Well done.',
};

// A line for ctx.say: one key, or several keys read one after another as one line.
export function line(keys) {
  keys = [].concat(keys);
  return { text: keys.map(k => LINES[k]).join(' '), voice: keys.map(k => 'marrowmere/' + k) };
}
