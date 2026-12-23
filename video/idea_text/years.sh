#!/bin/bash
# years.sh scale spp [states]: quick look at each year
cd "$(dirname "$0")"; P=../kettle/.venv/bin/python; declare -A U=([2022]=0.1 [2023]=4.5 [2024]=8 [2025]=11 [2026]=13.5 [tonight]=22.5); node ui/shot.js out/ui 0.1 4.5 8 11 13.5 22.5 >/dev/null || exit 1
for s in ${3:-2022 2023 2024 2025 2026 tonight}; do for try in 1 2; do $P layers.py $s out/ui/${U[$s]}.png $1 $2 2>&1 | grep -E "Error|assert" | grep -v CUEW; $P comp.py $s out/t$1 out/ui/${U[$s]}.png out/$s.png && break; done; done
