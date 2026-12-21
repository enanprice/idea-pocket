#!/bin/bash
# finish.sh: build/frames + build/mix.wav -> build/clayton_<EP>.mp4 and cover, then checks the result
set -euo pipefail; EP=${EP:-01}; o=build/clayton_$EP.mp4
n=$(python3 -c "import json;T=json.load(open('build/timeline.json'));print(round(T['dur']*T['fps']))"); have=$(ls build/frames/*.png | wc -l)
[ "$n" = "$have" ] || { echo "need $n frames, have $have"; exit 1; }
# 12 poses a second, each held for two frames of 24
ffmpeg -loglevel error -y -framerate 12 -i build/frames/%04d.png -i build/mix.wav -vf "scale=out_color_matrix=bt709:out_range=tv,format=yuv420p" -r 24 -c:v libx264 -preset slow -crf 16 -profile:v high -colorspace bt709 -color_primaries bt709 -color_trc bt709 -c:a aac -b:a 256k -ar 48000 -t "$(python3 -c "print($n/12)")" -movflags +faststart "$o"
ffmpeg -loglevel error -y -i build/still/cover.png -q:v 1 build/cover_$EP.jpg
ffprobe -v error -show_entries stream=codec_name,width,height,r_frame_rate,pix_fmt,nb_frames,duration -show_entries format=size "$o" -of default=nw=1
ffmpeg -hide_banner -i "$o" -af ebur128=peak=true -f null - 2>&1 | grep -A20 Summary | grep -E "I:|Peak:"
# similarity to the first frame: the loop cut must differ no more than two ordinary neighbouring frames in a scene, bar the last word's caption
s() { ffmpeg -hide_banner -i "build/frames/$1.png" -i "build/frames/$2.png" -lavfi "[0]crop=1080:900:0:500[a];[1]crop=1080:900:0:500[b];[a][b]ssim" -f null - 2>&1 | grep -o 'All:[0-9.]*'; }
echo "last to first $(s "$(printf %04d $((n-1)))" 0000), ordinary neighbours $(s 0000 0001)"
.venv/bin/python hear.py "$o"
