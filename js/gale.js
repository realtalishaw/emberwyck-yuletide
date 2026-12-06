// Everything Coach Gale says in the Flying class, written once. The game shows each line in the dialogue box and
// plays its recording, media/gale/<key>.mp3 (made once with ElevenLabs), if there is one; a line with no
// recording is simply shown. If you change a line, record it again. No line says anything about the player
// (not even a name or a score), so every recording is the same for everyone.
export const LINES = {
  welcome: 'Right, you lot. Out on the snow, and mind the drifts. A broom is not a wand. It does not care how clever you are. It cares whether you mean it.',
  up: 'Hold your hand over your broom, and say “Up!” as though there were no question of it staying down.',
  mount: 'Good. Now swing a leg over and take hold. Both hands, gloves on. Nobody ever fell off a broom because their hands were too warm.',
  steer: 'The broom goes where you point it. No pedals, no reins. Lean the way you want to go and it will follow.',
  hover: 'First, the hardest thing in flying, which is staying still. Keep your broom inside the ring until I say so.',
  'charge-what': 'Feel that, in the handle? A broom runs on what you put into it, and yours is running down already. Watch the runes along the shaft.',
  'charge-how': 'When they dim, hold the space bar and pour yourself back into it. It takes a moment, and while you do it the broom is slow to turn, so pick your moment.',
  'charge-warn': 'Let them go dark and you will be sitting in a snowdrift. Go on, then. Charge it now.',
  'charge-good': 'That is it. Feel it pick up? Never let it go dark.',
  move: 'Good hands. Now we move. The pitch will come to you. Put your broom through each ring as it arrives. Miss one and nothing terrible happens, except to your marks.',
  'first-good': 'You have done this before, or you are a natural. Either will do.',
  'first-poor': 'Look where the ring will be, not where it is. It gets easier.',
  squalls: 'Now the weather. Those dark puffs are squalls, the groundskeeper’s idea of a joke. Fly into one and it knocks the charge clean out of your broom. Go round.',
  test: 'Last one, and it counts. Faster, tighter, and the squalls will not sit still. Six rings in ten to pass.',
  fell: 'Off you come! Up you get, back on, and keep that charge up this time.',
  retry: 'Not enough. Shake it off, get back on. Again.',
  passed: 'You are cleared to fly for your house. Galehoop practice is on the timetable now: sparks, squalls, three hoops and a keeper. Come and find me when you want a match.',
};

// A line for ctx.say: one key, or several keys read one after another as one line.
export function line(keys) {
  keys = [].concat(keys);
  return { text: keys.map(k => LINES[k]).join(' '), voice: keys.map(k => 'gale/' + k) };
}
