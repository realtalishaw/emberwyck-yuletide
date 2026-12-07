# Emberwyck Academy: The Yuletide Ball

**Play it: https://emberwyck-yuletide.netlify.app**

A holiday game for the browser, played on a desktop or laptop. The castle is under snow, the
halls are hung with pine and the great tree is waiting to be dressed. Get your wand, be
sorted into a house, learn winter charms, brew Peppermint Cocoa, duel with snow bolts, fly a
broom over the drifts, dance at the Yuletide Ball, and see the Longest Night through, down in the
frozen passages under the castle.

Every point anyone wins is announced **on every player's screen, the moment it is won**, and
counts up on that house's plaque in the trophy room. The house with the most points takes the
House Cup.

And in the duelling hall, two players anywhere can **duel each other live**: open a room, send a
friend the four-letter code (or ask to duel anyone), bow, and cast. Each spell you draw is wound
up and telegraphed on your rival's screen, and they have a moment to answer it with the right one.
The same rooms run live Galehoop broom races, and the Duelling Club's computer opponent is Claude,
thinking inside the server.

Every graduate goes up on the **honours board**, ranked by grade point average: the top of the
year is Valedictorian.

Three ways to play: point with a **finger** in front of your webcam, wave a **wand** (a stick or
a pencil), or use the **mouse**. The camera picture never leaves your computer.

## How it uses Netlify Server

![How the game uses Netlify Server: every player's game talks to one long-lived Netlify Server, the school's records office, which runs the live House Cup, live duels and broom races, a Claude duellist, the honours board and student passes, and writes every change through to Netlify Blobs](docs/how-it-uses-netlify-server.png)

![What the server does, live: the House Cup moves on every screen; duel and race your friends; a duellist that thinks; the honours board](docs/what-the-server-does.jpg)


The live House Cup and the live duels are run by a [Netlify Server](https://docs.netlify.com/build/server/):
one long-lived Node.js process, in [netlify/server/index.mjs](netlify/server/index.mjs), that every
player's game talks to. Both need what a server has and a function does not: memory that lasts
between requests, and connections that stay open in both directions.

- It keeps every student's standing in memory, so the cup is one shared tally and not a query.
- It holds a connection open to each game that is watching (a WebSocket, with Server-Sent Events
  and plain polling as fallbacks) and tells all of them when points move. That is what counts
  up the plaques in the trophy room, moves the glow to the leading house's cup and puts
  "25 points to Quillmoor" on everyone's screen.
- It counts who is in the castle right now.
- It keeps the duelling rooms. It pairs two players, by a room code or with whoever else is
  waiting, and carries each one's moves to the other over a WebSocket, checking every move on the
  way through. Nothing about a duel is stored.
- Every change is also written to Netlify Blobs ([store.mjs](netlify/server/store.mjs)), so the
  records are still there when a new instance starts.

| | |
|---|---|
| `PUT /api/students/<id>` | a student's standing: house and points, and, once they graduate, their name, grade and grade point average |
| `GET /api/board` | the House Cup and the honours board |
| `GET /api/live` | the live feed |
| `PUT /api/saves/<id>` | keep a copy of a student's whole game, for a student pass; answers with the pass |
| `GET /api/saves/<id>`, `GET /api/passes/<pass>` | that game back, by its id or by its pass |
| `GET /api/duel` | a live duel (WebSocket): open a room, join one with `?room=<code>`, or `?quick=1` to duel anyone; `?game=race` for a Galehoop race, `?ai=<level>` for the computer opponent |

The pages themselves (`index.html`, `css/`, `js/`) are static and served from Netlify's CDN.

## What the game stores

Progress is saved in the player's own browser. The server is sent a random id made by that
browser, the player's house and their points. Once a player graduates, their name, grade and grade
point average are sent too, for the honours board; the end-of-year card says so and has a link to
take them down. Ids are never sent on to other players. Nothing from the camera
is sent anywhere. In a live duel your rival is told your house, never your name.

**The student pass.** A player who wants to carry on from another computer can ask, in the Great
Hall, for a student pass. Only then is a copy of their game (name, wand, house, marks and points)
kept by the server, in Netlify Blobs, and they are given eight letters that lead to it. Typing
those on another computer's title screen brings the game across, and from then on both keep the
one copy up to date. There are no accounts, emails or passwords. A pass is the key to the game it
leads to, so the server allows only a few tries an hour from one address.

## Run it on your own computer

Needs Node.js 22 or later.

```bash
npm install
```

```bash
node dev-server.mjs 8742
```

Then open http://localhost:8742. The local server runs the same records office and keeps its
records in `.data/records.json`.

To try a live duel by yourself, open the game in two windows side by side (not two tabs of one
window: a tab you cannot see stops playing). Open a room in one and join it from the other.

## Put it on Netlify

Netlify Server is in Early Access and needs Node.js 24, which [netlify.toml](netlify.toml) asks
for. Import this repository as a new Netlify project; the build settings come from
`netlify.toml`, and there is nothing to configure by hand. Or deploy from your own computer with
the Netlify CLI (27.17 or later, run with Node.js 24 or later): `netlify deploy --prod`.

## What is where

| | |
|---|---|
| `index.html`, `css/`, `js/` | the game (plain JavaScript modules, Three.js, MediaPipe hand tracking) |
| `js/winter.js`, `js/snow.js` | the decorations: garlands, wreaths, trees, presents and the snow |
| `js/versus.js`, `js/duel.js` | the live duel: finding a rival, and the duel itself |
| `js/arrival.js` | the flying letter, read aloud by the Headmaster, signing your name, and the school list |
| `js/shop.js`, `js/alderwick.js` | Alderwick's wand shop: the street, the door, the shop, the wand boxes, mishaps and the blaze; and everything Mr. Alderwick says |
| `js/films.js` | plays the rendered films over the game |
| `blender/` | the Blender scripts that build the letter, the school things and Alderwick's shop, and render them on rented GPUs (`render_modal.py`, then `encode.sh`) |
| `audio/` | the script that recorded the Headmaster's letter with ElevenLabs (the music is the author's own track, *Winter Majesty*, made with ElevenLabs Music) |
| `media/` | the rendered films (transparent WebM for Chrome and Firefox, HEVC for Safari), the parchment, the music and the recorded voices |
| `netlify/server/` | the records office, the live House Cup and the duelling rooms |
| `dev-server.mjs` | runs the pages and the records office together on your own computer |

This is the holiday edition of [Emberwyck Academy](https://github.com/realtalishaw/emberwyck-academy).
The optional trained wand finder is not in this repository; without it, wand play follows the
hand that holds the wand.

## License

The code is under the [MIT License](LICENSE). The music (*Winter Majesty*), the recorded voices, and the
rendered films and pictures in `media/` are the author's own and are not covered by it: all rights
reserved. The student models are from the KayKit Adventurers pack by Kay Lousberg (CC0).
