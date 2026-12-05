#!/bin/bash
# Puts together the copy of the game that goes on the web, in web/site/.
# Only the game itself is copied: the page, its styles and its scripts, plus the list of shared
# records the web host should keep (the House Cup and the leaderboard). Nothing else in this
# folder — photos, videos, the training tools, the trained wand finder, the local database —
# is ever copied.
set -euo pipefail
ROOT="$(cd "$(dirname "$0")/.." && pwd)"
OUT="$ROOT/web/site"
rm -rf "$OUT"
mkdir -p "$OUT/css" "$OUT/js" "$OUT/.herenow"
cp "$ROOT/index.html" "$OUT/index.html"
cp "$ROOT/css/style.css" "$OUT/css/style.css"
cp "$ROOT"/js/*.js "$OUT/js/"
cp "$ROOT/web/data.json" "$OUT/.herenow/data.json"
echo "Built $(find "$OUT" -type f | wc -l | tr -d ' ') files in web/site"
