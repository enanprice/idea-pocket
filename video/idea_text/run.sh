#!/bin/bash
# run.sh layers_dir frames_dir out.mp4 [encoder options]: every frame (finished ones are kept), then sound and film
cd "$(dirname "$0")"; P=../kettle/.venv/bin/python; $P film.py ui || exit 1; export OMP_NUM_THREADS=1
pids=(); for q in "0 180" "180 360" "360 540" "540 720"; do $P film.py $1 $2 $q & pids+=($!); done; for p in ${pids[@]}; do wait $p || exit 1; done
[ $(ls $2/????.png | wc -l) = 720 ] || { echo "frames missing"; exit 1; }; $P sound.py || exit 1
ffmpeg -y -loglevel error -framerate 30 -i $2/%04d.png -i out/mix.wav -vf "${VF:-null},scale=out_color_matrix=bt709:out_range=tv,format=yuv420p" -c:v libx264 -profile:v high ${@:4} -colorspace bt709 -color_primaries bt709 -color_trc bt709 -color_range tv -c:a aac -b:a 256k -ar 48000 -ac 2 -t 24 -movflags +faststart $3
