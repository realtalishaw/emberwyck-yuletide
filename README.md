# Emberwyck Academy: The Yuletide Term

A holiday game for the browser, played on a desktop or laptop. The castle is under snow, the
halls are hung with pine, and each of the four houses has put up a tree. Get your wand, be
sorted into a house, learn winter charms, brew Peppermint Cocoa, duel with snow bolts, fly a
broom over the drifts, and sit the C.R.O.W. exam.

Every point anyone wins lights their house's tree a little more **on every player's screen, the
moment it is won**. The house with the brightest tree takes the House Cup.

Three ways to play: point with a **finger** in front of your webcam, wave a **wand** (a stick or
a pencil), or use the **mouse**. The camera picture never leaves your computer.

## How it uses Netlify Server

The live House Cup is run by a [Netlify Server](https://docs.netlify.com/build/server/):
one long-lived Node.js process, in [netlify/server/index.mjs](netlify/server/index.mjs), that every
player's game talks to.

- It keeps every student's standing in memory, so the cup is one shared tally and not a query.
- It holds a connection open to each game that is watching (a WebSocket, with Server-Sent Events
  and plain polling as fallbacks) and tells all of them when points move. That is what lights
  the trees, re-sorts the trophy room and puts "25 points to Quillmoor" on everyone's screen.
- It counts who is in the castle right now.
- Every change is also written to Netlify Blobs ([store.mjs](netlify/server/store.mjs)), so the
  records are still there when a new instance starts.

| | |
|---|---|
| `PUT /api/students/<id>` | a student's standing: house and points, and their name and exam score only once they choose to post it |
| `GET /api/board` | the House Cup and the honours board |
| `GET /api/live` | the live feed |

The pages themselves (`index.html`, `css/`, `js/`) are static and served from Netlify's CDN.

## What the game stores

Progress is saved in the player's own browser. The server is sent a random id made by that
browser, the player's house and their points. A name, exam score and rank are sent only if the
player presses "post my score". Ids are never sent on to other players. Nothing from the camera
is sent anywhere.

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

## Put it on Netlify

Netlify Server is in Early Access and needs Node.js 24, which [netlify.toml](netlify.toml) asks
for. Import this repository as a new Netlify project; the build settings come from
`netlify.toml`, and there is nothing to configure by hand.

## What is where

| | |
|---|---|
| `index.html`, `css/`, `js/` | the game (plain JavaScript modules, Three.js, MediaPipe hand tracking) |
| `js/winter.js`, `js/snow.js` | the decorations: garlands, wreaths, trees, presents and the snow |
| `netlify/server/` | the records office and the live House Cup |
| `dev-server.mjs` | runs the pages and the records office together on your own computer |

This is the holiday edition of [Emberwyck Academy](https://github.com/realtalishaw/emberwyck-academy).
The optional trained wand finder is not in this repository; without it, wand play follows the
hand that holds the wand.
