#!/bin/sh
# Turn rendered frames (blender/frames/<piece>/0001.png …, with transparency) into the game's videos:
#   media/<piece>.webm  VP9 with transparency, for Chrome, Edge and Firefox
#   media/<piece>.mov   HEVC with transparency, for Safari (made with this Mac's own video encoder)
#   media/<piece>.webp  the last frame, shown while the video loads and kept on screen once it ends
# A piece can be cut into parts by frame range: ./encode.sh envelope fly 1 72
#
#   cd yuletide && sh blender/encode.sh wand
set -e
cd "$(dirname "$0")/.."
piece=$1; name=${2:-$1}; first=${3:-1}; last=${4:-}
src=blender/frames/$piece
[ -d "$src" ] || { echo "no frames in $src"; exit 1; }
[ -n "$last" ] || last=$(ls "$src" | sed 's/\.png$//' | sort -n | tail -1 | sed 's/^0*//')
count=$((last - first + 1))
mkdir -p media
in="-framerate 30 -start_number $first -i $src/%04d.png -frames:v $count"
ffmpeg -v error -y $in -c:v libvpx-vp9 -pix_fmt yuva420p -b:v 0 -crf 30 -row-mt 1 -deadline good -cpu-used 2 -auto-alt-ref 0 "media/$name.webm"
ffmpeg -v error -y $in -c:v hevc_videotoolbox -allow_sw 1 -alpha_quality .9 -q:v 62 -tag:v hvc1 -pix_fmt bgra "media/$name.mov"
ffmpeg -v error -y -i "$src/$(printf %04d "$last").png" -c:v libwebp -quality 88 "media/$name.webp"
ls -la "media/$name".*
