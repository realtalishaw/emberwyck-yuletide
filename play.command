#!/bin/bash
# Double-click to play Emberwyck Academy. Starts a tiny local web server and opens the game.
cd "$(dirname "$0")"
PORT=8742
python3 server.py "$PORT" >/dev/null 2>&1 &
SERVER=$!
trap 'kill $SERVER 2>/dev/null' EXIT
sleep 1
open "http://localhost:$PORT"
echo "Emberwyck Academy is running at http://localhost:$PORT"
echo "Leave this window open while you play. Close it (or press Ctrl+C) to stop."
wait $SERVER
