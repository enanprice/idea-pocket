#!/bin/bash
# look.sh layers_dir scale samples frame...: render what is missing, then a few finished frames into out/t
cd "$(dirname "$0")"; P=../kettle/.venv/bin/python; $P hall.py $1 $2 $3 full still flaps > out/log.txt 2>&1 || { tail -5 out/log.txt; exit 1; }
rm -rf out/t; pids=(); for f in ${@:4}; do $P film.py $1 out/t $f $((f+1)) & pids+=($!); done; for p in ${pids[@]}; do wait $p || exit 1; done; $P sheet.py out/s.jpg 640 3 out/t/*.png
