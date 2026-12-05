// Make the acceptance letter's voice and music with ElevenLabs, once, and keep them as files in media/.
// The game only plays the files: it never talks to ElevenLabs, and no player's name or anything else
// about a player is ever sent there (the letter is the same for everyone).
//
//   node audio/eleven.mjs check                 your plan and how many credits are left (spends nothing)
//   node audio/eleven.mjs voices                deep, older male voices to choose the Headmaster from (spends nothing)
//   node audio/eleven.mjs audition <id> [<id>…] one sentence in each voice, to audio/audition-<id>.mp3
//   node audio/eleven.mjs voice <voice id>      the letter, read aloud, with word timings
//   node audio/eleven.mjs music [seconds]       the orchestral score that plays while the letter flies in
//
// The key comes from ELEVENLABS_API_KEY, or else from the file audio/.elevenlabs-key (one line; it is in
// .gitignore and is never copied to the site). This script never prints it.
//
// IMPORTANT: the words below must stay the same as the words on the letter in js/arrival.js. The game
// matches them up one word at a time to make the ink follow the voice; if they differ, the ink simply
// writes at its own pace instead.
import { readFileSync, writeFileSync, existsSync, mkdirSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const HERE = dirname(fileURLToPath(import.meta.url));
const MEDIA = join(HERE, '..', 'media');
const API = 'https://api.elevenlabs.io/v1';

// The words in [square brackets] are directions to the voice (Eleven v3 acts them; they are not spoken,
// and they are left out when the words are matched to the letter).
export const LETTER = [
  '[slowly, with grandeur] Emberwyck Academy of Magical Arts... [softly] The Yuletide Ball.',
  '[warmly, with a delighted chuckle] Congratulations!',
  '[with quiet wonder] You have been accepted to Emberwyck Academy — just in time for the Yuletide Ball.',
  '[warmly, painting the picture] The halls are hung with pine, and a place by the fire awaits you.',
  '[kindly, a twinkle in his voice] Term begins tonight. Your school list is enclosed.',
  '[proudly] Ambrose Marrowmere, Headmaster.',
].join('\n\n');
export const WELCOME = '[warmly] Welcome! [gently] Sign your name below to accept your place.';

const SCORE = [
  'An original, grand orchestral Christmas overture for a fantasy film, instrumental only.',
  'It opens with a shimmering celesta, a harp glissando and soft sleigh bells, then within a few seconds',
  'swells into the full orchestra: sweeping strings, warm French horns, timpani and a choir-like pad, as a',
  'magical letter flies down out of a snowy night sky. After about ten seconds it settles into a gentle,',
  'wondrous waltz for strings, celesta, harp and woodwinds, quiet enough to sit under a narrator reading',
  'aloud, and slowly builds again toward a warm, hopeful ending.',
  'Festive, magical, cinematic, full of wonder. An entirely new melody: do not quote or arrange any existing',
  'carol, song or film theme. No vocals, no lyrics.',
].join(' ');

function key() {
  if (process.env.ELEVENLABS_API_KEY) return process.env.ELEVENLABS_API_KEY.trim();
  const f = join(HERE, '.elevenlabs-key');
  if (existsSync(f)) return readFileSync(f, 'utf8').trim();
  console.error('No ElevenLabs key: set ELEVENLABS_API_KEY, or put the key in audio/.elevenlabs-key');
  process.exit(1);
}

async function call(path, { method = 'GET', body, raw = false } = {}) {
  const r = await fetch(API + path, {
    method,
    headers: { 'xi-api-key': key(), ...(body ? { 'content-type': 'application/json' } : {}) },
    body: body ? JSON.stringify(body) : undefined,
  });
  if (!r.ok) {
    const t = await r.text();
    throw new Error(`${method} ${path.split('?')[0]} → ${r.status}: ${t.slice(0, 600)}`);
  }
  return raw ? Buffer.from(await r.arrayBuffer()) : r.json();
}

async function check() {
  const s = await call('/user/subscription');
  console.log(`plan: ${s.tier} (${s.status})`);
  console.log(`credits: ${s.character_count} used of ${s.character_limit}, ${s.character_limit - s.character_count} left`);
  if (s.next_character_count_reset_unix) console.log(`resets: ${new Date(s.next_character_count_reset_unix * 1000).toDateString()}`);
  console.log(`letter + welcome: about ${LETTER.length + WELCOME.length} characters of speech`);
}

async function voices() {
  const mine = await call('/voices');
  console.log('In your account:');
  for (const v of mine.voices) {
    const l = v.labels || {};
    if (l.gender && l.gender !== 'male') continue;
    console.log(`  ${v.voice_id}  ${v.name}  [${[l.age, l.accent, l.description, l.use_case].filter(Boolean).join(', ')}]`);
  }
  for (const q of ['old wizard', 'wise old narrator', 'deep british storyteller']) {
    const lib = await call(`/shared-voices?page_size=8&gender=male&age=old&language=en&search=${encodeURIComponent(q)}`);
    console.log(`\nVoice Library, "${q}":`);
    for (const v of lib.voices || []) {
      console.log(`  ${v.voice_id}  ${v.name}  [${[v.accent, v.descriptive, v.use_case].filter(Boolean).join(', ')}]  used ${v.cloned_by_count}×`);
      console.log(`      ${(v.description || '').replace(/\s+/g, ' ').slice(0, 140)}`);
    }
  }
}

// Eleven v3 is the most expressive model and acts the [directions]; its stability is 0 (most expressive),
// 0.5 or 1. STABILITY=0 node audio/eleven.mjs … for a livelier read. If v3 is refused, the older
// multilingual model reads the same words without the directions.
const V3 = { model_id: 'eleven_v3', voice_settings: { stability: +(process.env.STABILITY ?? .5), similarity_boost: .8 } };
const V2 = { model_id: 'eleven_multilingual_v2', voice_settings: { stability: .35, similarity_boost: .8, style: .55, use_speaker_boost: true, speed: .92 } };

async function speak(voiceId, text) {
  const path = `/text-to-speech/${voiceId}/with-timestamps?output_format=mp3_44100_192`;
  let r;
  try { r = await call(path, { method: 'POST', body: { text, ...V3 } }); }
  catch (e) {
    console.warn(`Eleven v3 refused (${e.message.slice(0, 160)}); using the multilingual model instead`);
    r = await call(path, { method: 'POST', body: { text: text.replace(/\[[^\]]*\]\s*/g, ''), ...V2 } });
  }
  const a = r.alignment;
  // group the characters into words (runs without spaces), each with when it starts and ends,
  // leaving out the [directions]
  const words = [];
  let cur = null, inTag = false;
  a.characters.forEach((c, i) => {
    if (c === '[') { inTag = true; cur = null; return; }
    if (inTag) { if (c === ']') inTag = false; return; }
    if (/\s/.test(c)) { cur = null; return; }
    if (!cur) words.push(cur = { w: '', s: a.character_start_times_seconds[i], e: 0 });
    cur.w += c; cur.e = a.character_end_times_seconds[i];
  });
  const spoken = words.filter(w => /[\p{L}\p{N}]/u.test(w.w)).map(w => ({ w: w.w, s: +w.s.toFixed(3), e: +w.e.toFixed(3) }));
  return { audio: Buffer.from(r.audio_base64, 'base64'), words: spoken };
}

async function voice(voiceId) {
  if (!voiceId) { console.error('Which voice? node audio/eleven.mjs voice <voice id>'); process.exit(1); }
  mkdirSync(MEDIA, { recursive: true });
  for (const [name, text] of [['letter-voice', LETTER]]) {   // (the welcome line under it is not read aloud)
    const { audio, words } = await speak(voiceId, text);
    writeFileSync(join(MEDIA, name + '.mp3'), audio);
    writeFileSync(join(MEDIA, name + '.json'), JSON.stringify({ voice: voiceId, words }));
    console.log(`media/${name}.mp3  ${(audio.length / 1024).toFixed(0)} KB, ${words.length} words, ${words.at(-1)?.e.toFixed(1)} s`);
  }
}

async function audition(ids) {
  const line = '[warmly, with a delighted chuckle] Congratulations! [with quiet wonder] You have been accepted to Emberwyck Academy — just in time for the Yuletide Ball.';
  for (const id of ids) {
    const { audio } = await speak(id, line);
    const f = join(HERE, `audition-${id}.mp3`);
    writeFileSync(f, audio);
    console.log(`audio/audition-${id}.mp3`);
  }
}

async function music(seconds = 70) {
  mkdirSync(MEDIA, { recursive: true });
  const body = { prompt: SCORE, music_length_ms: Math.round(seconds * 1000), force_instrumental: true };
  const audio = await call('/music?output_format=mp3_44100_128', { method: 'POST', body, raw: true });
  writeFileSync(join(MEDIA, 'yule-score.mp3'), audio);
  console.log(`media/yule-score.mp3  ${(audio.length / 1024).toFixed(0)} KB, about ${seconds} s`);
}

const [cmd, ...rest] = process.argv.slice(2);
const jobs = { check, voices, voice: () => voice(rest[0]), audition: () => audition(rest), music: () => music(+rest[0] || 70) };
if (!jobs[cmd]) { console.log(readFileSync(fileURLToPath(import.meta.url), 'utf8').split('\n').slice(0, 16).join('\n')); process.exit(cmd ? 1 : 0); }
jobs[cmd]().catch(e => { console.error(String(e.message || e)); process.exit(1); });
