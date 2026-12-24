#!/bin/bash
# run.sh layers_dir frames_dir: every frame (finished ones are kept), then sound, film and cover
cd "$(dirname "$0")"; P=../kettle/.venv/bin/python; $P board.py && $P film.py safe || exit 1; export OMP_NUM_THREADS=1
pids=(); for q in "0 810 4" "1 810 4" "2 810 4" "3 810 4"; do $P film.py $1 $2 $q & pids+=($!); done; for p in ${pids[@]}; do wait $p || exit 1; done
[ $(ls $2/????.png | wc -l) = 810 ] || { echo "frames missing"; exit 1; }; $P sound.py || exit 1
ffmpeg -y -loglevel error -framerate 30 -i $2/%04d.png -i out/mix.wav -vf scale=out_color_matrix=bt709:out_range=tv,format=yuv420p -c:v libx264 -profile:v high -preset slow -b:v 17.5M -maxrate 20M -bufsize 20M -colorspace bt709 -color_primaries bt709 -color_trc bt709 -color_range tv -c:a aac -b:a 256k -ar 48000 -ac 2 -t 27 -movflags +faststart out/departures.mp4 && cp $2/0000.png out/departures_cover.png && echo finished
