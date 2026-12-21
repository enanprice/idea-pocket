#!/bin/bash
# sheet.sh out.png width cols file...
o=$1; w=$2; c=$3; shift 3; in=(); for f in "$@"; do in+=(-i "$f"); done
n=$#; r=$(( (n+c-1)/c )); f=""; for ((k=0;k<n;k++)); do f+="[$k]scale=$w:-1,setsar=1[a$k];"; done; for ((k=0;k<n;k++)); do f+="[a$k]"; done
h=$((w*16/9)); l=""; for ((k=0;k<n;k++)); do l+="$((k%c*w))_$((k/c*h))|"; done
if ((n==1)); then ffmpeg -loglevel error -y "${in[@]}" -vf scale=$w:-1 "$o"; else ffmpeg -loglevel error -y "${in[@]}" -filter_complex "${f}xstack=inputs=$n:layout=${l%|}:fill=black" -frames:v 1 "$o"; fi
