#!/bin/bash
# Full film: layers -> frames -> sound -> the four files to hand over. Every step skips what is already done.
set -e; cd "$(dirname "$0")"; P=.venv/bin/python; O=../build; mkdir -p $O; export OMP_NUM_THREADS=1 OPENBLAS_NUM_THREADS=1
for k in 0 72 144 216; do $P film.py 100 out/f100 $k $((k+72)) & done; wait
[ "$(ls out/f100/words | wc -l)" = 288 ] || { echo "frames missing"; exit 1; }
$P sound.py > out/sound.log
for v in words plain; do
  n=$O/kettle.mp4; [ $v = plain ] && n=$O/kettle_no_words.mp4
  ffmpeg -loglevel error -y -framerate 24 -i out/f100/$v/%04d.png -i out/mix.wav -map 0:v -map 1:a -vf "scale=out_color_matrix=bt709:out_range=tv,format=yuv420p" -c:v libx264 -preset slow -crf 15 -maxrate 24M -bufsize 48M -profile:v high -colorspace bt709 -color_primaries bt709 -color_trc bt709 -c:a aac -b:a 256k -t 12 -movflags +faststart $n
done
$P -c "from PIL import Image; Image.open('out/f100/words/0000.png').save('$O/kettle_cover.jpg', quality=95, subsampling=0)"
echo "Start it, later or drop it?" > $O/kettle_caption.txt
