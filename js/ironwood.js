// Everything Professor Ironwood says in Defence and Advanced Defence, written once. The game shows each line in
// the dialogue box and plays its recording, media/ironwood/<key>.mp3 (made once with ElevenLabs), if there is
// one; a line with no recording is simply shown. If you change a line, record it again. No line says anything
// about the player (not even a name or a mark), so every recording is the same for everyone.
export const LINES = {
  // ---- Defence ----
  welcome: 'Welcome to the duelling hall. You will not be duelling me. You will be duelling my dummy, with my wand in its hand. Watch the wand, not the dummy. In a duel, the wand is what you watch.',
  'rule-one': 'Rule one: before you learn to hit anything, you learn not to be hit.',
  'shield-timing': 'A shield lasts only a moment, so timing is everything. Raise it just before a hex lands and you will knock your opponent off balance.',
  answer: 'Now, your answer.',
  bow: 'The proper way to duel: salute, bow, and only then begin. Anyone who skips the bow is a brawler, not a duellist.',
  glow: 'My wand will glow before it strikes, and the ring above it shows how long you have. Block with Frostguard. Strike back with Snowbolt between my attacks.',
  'potions-wand': 'Your potions are on your belt, bottom left. Hold your wand over one to drink it.',
  'potions-click': 'Your potions are on your belt, bottom left. Click one to drink it.',
  // the potion lesson (W3): the satchel, the belt clip, and drinking mid-duel
  'belt-satchel': 'Potions. Your satchel is in the corner. Open it, and clip a Peppermint Cocoa to your belt. Only what is on your belt comes into a duel.',
  'belt-gift': 'No cocoa? Take one of mine. Next time, brew your own.',
  'belt-again': 'On your belt, not in the bag. Open the satchel again and clip it on.',
  'belt-drink': 'In this first duel you start hurt. Drink the cocoa before anything else. And remember: drunk is gone. When your belt runs dry, the Potions bench will brew you more.',
  // he names each spell, says what it does, then shows you (casting it himself, from beside you), before you try it
  'show-frostguard': 'Frostguard. A shield of ice, raised in a heartbeat, and it stops a hex dead. I will raise one before you, and strike it. Watch.',
  'cast-frostguard': 'Frostguard!',
  'show-snowbolt': 'Snowbolt. A bolt of packed snow that knocks your opponent back. Your first strike, and your most faithful. Watch.',
  'cast-snowbolt': 'Snowbolt!',
  'show-unmitten': 'Unmitten. It strikes the wand clean out of your opponent’s mittens, but only while they are off balance. Watch what it does to mine.',
  'cast-unmitten': 'Unmitten!',
  'lost-1': 'On your feet. Watch the ring above my wand, and slash straight down for Frostguard before it closes. Again.',
  stagger: 'Good. One down. When you block perfectly, or turn my own spell against me, my wand staggers. That is your opening, and this is what you do with it.',
  unmitten: 'Unmitten only bites when your opponent is off balance. Use Snowbolt the rest of the time.',
  fire: 'This time I will also throw fire. A shield only half stops it, but you know a charm for putting fires out, and countering a spell staggers me just as well as a perfect block.',
  'my-shield': 'I may raise a shield of my own, too. Do not waste spells on it.',
  'lost-2': 'Fire wants water: the rolling wave. And remember your potions. Again.',
  last: 'Last one, and I will not be gentle. Everything Professor Quillby taught you has a use in here.',
  counters: 'Darkness: light your wand. A sealing jinx on your attacks: unlock it. A stone dropped from the ceiling: catch it, and it goes straight back at me.',
  hints: 'The hints will stay on for this duel. Out there, nobody will be whispering them to you.',
  'lost-3': 'Read the glow, then answer it. Hex: shield. Fire: water. Shadow: light. Seal: unlock. Stone: lift. Again.',
  won: 'Three duels won.',
  passed: 'Finish every class and the Great Hall opens for the Yuletide Ball. Keep your wand close that night. The longest night of the year is not always a quiet one.',

  // ---- Advanced Defence ----
  'adv-welcome': 'Advanced Defence. I asked for you myself, so do not make me regret it.',
  'adv-rules': 'No hints in here. You read the glow yourself, and your spell book shows names only, no shapes. And from today, strike my shield with a stunner and you will get it straight back.',
  'adv-three': 'I will teach you three spells. Two you will use often. The third, I hope, you will use rarely.',
  'adv-still': 'Stillstrike. It stuns, and it breaks off whatever your opponent is winding up. Catch a spell half cast and it simply never happens. A shield stops it, so pick your moment.',
  'adv-still-duel': 'Use it. When my wand begins to glow, stop it before it finishes.',
  'adv-satchel': 'You may bring your whole satchel.',
  'adv-lost-1': 'You are waiting to be told. Nobody is going to tell you. Red glow, shield. Orange, water. Again.',
  'adv-rime': 'Rimebind. It freezes your opponent where they stand, and no shield will save them. Nor you. I will be throwing it at you too.',
  'adv-rime-answer': 'Pale blue glow: a shield does nothing. Only fire melts it, so answer it with Hearthflare. And if it catches you, Hearthflare thaws you out.',
  'adv-lost-2': 'Pale blue, fire. Not a shield: fire. Again.',
  'adv-wrack': 'The last one is a curse. Wrackthorn. It is not forbidden, but it is not kind. Hold it on your opponent and it fills them with thorns: pain, and confusion so thick they cannot finish a spell.',
  'adv-wrack-cost': 'It has a price. Every moment you hold it, it bleeds you too, and it fights to slip away. Keep your wand on them, and let go before it costs you more than it takes. No shield in the world will stop it.',
  'adv-last': 'Now properly. Everything you have, and mind my shield.',
  'adv-lost-3': 'If my shield is up, do not feed it stunners. Wait, block, then strike. And never hold the curse longer than you can afford. Again.',
  'adv-passed': 'Whatever is waiting on the longest night will find you harder work than it expects. Good.',
};

// A line for ctx.say: one key, or several keys read one after another as one line.
export function line(keys) {
  keys = [].concat(keys);
  return { text: keys.map(k => LINES[k]).join(' '), voice: keys.map(k => 'ironwood/' + k) };
}
