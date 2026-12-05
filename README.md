# Emberwyck Academy

A first-year adventure at a school of magic, played in the browser on a desktop or laptop. Get
your wand, be sorted into a house, learn charms, potions, duelling and flying, sit the C.R.O.W.
exam, and win points for the House Cup.

Three ways to play: point with a **finger** in front of your webcam, wave a **wand** (a stick or
pencil), or use the **mouse**. The camera picture never leaves your computer.

An unofficial, fan-made game.

## Play

- On the web: https://oaken-echo-4vnw.here.now/
- On your own computer: double-click `play.command` (or run `python3 server.py` and open
  http://localhost:8742). This keeps saved games, the House Cup and the leaderboard in a small
  database file, `data/emberwyck.db`.

## What is where

| | |
|---|---|
| `index.html`, `css/`, `js/` | the game itself (plain JavaScript modules, Three.js, MediaPipe hand tracking) |
| `server.py`, `play.command` | the little local server and its database |
| `web/` | `build.sh` assembles the copy that is published on the web; `data.json` describes the shared leaderboard records |
| `capture.html`, `label.html`, `training/` | tools used to teach the optional wand finder |

Not in this repository: the photos and videos used for training, the trained wand finder, and
the local database. Without the trained finder, wand play follows the hand that holds the wand.
