# Kettle

A 12 second looping shot of a kitchen, path traced in Blender's Cycles from Python.

| File | What it does |
| --- | --- |
| `fetch.sh` | Downloads the scanned oak and the garden panorama (Poly Haven, CC0, commercial use allowed) |
| `wear.py` | Draws fingerprints, scratches, limescale and the tea ring |
| `scene.py` | The kitchen, kettle, mug and lights, in metres |
| `clock.py` | What happens when: boils, clicks, sun, sky, lamp |
| `steam.py` | Fluid simulation of the steam |
| `comp.py` | Blends the lights, adds steam, lens, grain and words |
| `still.py`, `stills.py` | Render and assemble the three approval stills |

Set up: `uv venv --python 3.13 .venv`, then `uv pip install --python .venv/bin/python bpy==5.3.1 pillow scipy numba OpenImageIO opencolorio fonttools brotli`, `./fetch.sh`, `.venv/bin/python wear.py`.

Font: EB Garamond SemiBold, SIL Open Font License 1.1. Everything else is made in code.
