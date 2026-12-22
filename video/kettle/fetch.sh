#!/bin/bash
# Scanned assets, all CC0 (Poly Haven, commercial use allowed, no credit required)
set -e; mkdir -p assets; cd assets; P=https://dl.polyhaven.org/file/ph-assets
curl -fsSL -A Mozilla/5.0 $P/HDRIs/hdr/4k/killesberg_park_4k.hdr -o garden.hdr                        # Killesberg Park, Andreas Mischok
for m in diff rough nor_gl; do curl -fsSL -A Mozilla/5.0 $P/Textures/jpg/4k/oak_wood_planks/oak_wood_planks_${m}_4k.jpg -o oak_${m%_gl}.jpg; done   # Oak Wood Planks, Dimitrios Savva
