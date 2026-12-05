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
};

// A line for ctx.say: one key, or several keys read one after another as one line.
export function line(keys) {
  keys = [].concat(keys);
  return { text: keys.map(k => LINES[k]).join(' '), voice: keys.map(k => 'marrowmere/' + k) };
}
