// Everything Mr. Alderwick says, written once. The game shows each line in the dialogue box and plays its
// recording, media/alderwick/<key>.mp3 (made once with ElevenLabs). If you change a line, record it again;
// a line with no recording is simply shown. No line says anything about the player (not even a name), so
// every recording is the same for everyone.
export const LINES = {
  hello: 'Ah, a new student! Come in, come in, out of the snow. I had a feeling about today.',
  noQuestions: 'I shan’t ask you a single question. A wand chooses its owner, and it has usually made up its mind before the shop bell stops ringing.',
  three: 'I have three in mind. Let us see which of them agrees with you.',
  finger: 'An Alderwick wand answers to the hand, not the grip. Point one finger as though you already held it. Where your finger points, the wand will follow.',
  try1: 'Try this one. Give it a little flick.',
  try2: 'Hmm. Then perhaps this one.',
  try3: 'And this one. Yes… I have a feeling about this one.',
  no1: 'No, no, no! Definitely not!',
  no2: 'Closer… but it isn’t sure about you.',
  yes: 'Ah. There we are.',
  // the wand that chose you is read in three parts: its wood, its core, then the verdict
  'wood-hawthorn': 'Hawthorn, a wood that favours the bold of heart,',
  'wood-birch': 'Silver Birch, a wood that favours the curious mind,',
  'wood-apple': 'Applewood, a wood that favours the kind and steadfast,',
  'wood-ebony': 'Ebony, a wood that favours the sharp and resourceful,',
  'core-ember': 'with a core of hearthfire ember.',
  'core-starlight': 'with a core of midwinter starlight.',
  'core-owl': 'with a core of snow-owl feather.',
  'core-nightjar': 'with a core of nightjar feather.',
  chosen: 'The wand has chosen you.',
  wave: 'Now give it a wave. Catch the four lights with the tip of your wand.',
  wobble: 'It wobbled a good deal between tries. Hold it the same way each time. Once more, from the top.',
  unseen1: 'I could feel the wand in your hand, but the mirror could not pick it out from what is behind you. It will follow your hand for now, and take up the wand itself whenever it can see it.',
  unseen2: 'A wand that stands out, lighter or darker than the wall behind you, or a plainer background, will serve you better. You can have it fitted again whenever you like.',
  byeCamera: 'Splendid. One last thing: you can press any button in this game by holding your wand over it. Off to school with you!',
  byeMouse: 'Splendid. One last thing: your pointer is the wand now. Click any button to press it. Off to school with you!',
};
export const WOOD_KEY = { Hawthorn: 'wood-hawthorn', 'Silver Birch': 'wood-birch', Applewood: 'wood-apple', Ebony: 'wood-ebony' };
export const CORE_KEY = { 'hearthfire ember': 'core-ember', 'midwinter starlight': 'core-starlight', 'snow-owl feather': 'core-owl', 'nightjar feather': 'core-nightjar' };

// A line for ctx.say: one key, or several keys read one after another as one line.
export function line(keys) {
  keys = [].concat(keys);
  return { text: keys.map(k => LINES[k]).join(' '), voice: keys.map(k => 'alderwick/' + k) };
}
