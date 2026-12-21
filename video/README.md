# Clayton

A vertical claymation series made entirely in code.

| Part | Where |
| --- | --- |
| Clayton, his bedroom, the idea, the plant's leaves | `clayton.js` |
| Narrator: gloves, pencil, field notebook (never his face) | `narrator.js` |
| Narrator's exact voice, speed, volume per mood, and the mix | `clayton.json` |
| An episode's words, label, number, notebook, cover text | `episodes/<EP>/script.json` |
| An episode's staging and lettering | `film.js` |

## Make the video

Set up once: `npm ci`, and a `.venv` with kokoro-onnx, pyworld, faster-whisper, scipy, soundfile and `setuptools<81`. Then:

    .venv/bin/python voice.py      # narration, line by line
    .venv/bin/python sound.py      # timing, music, effects, mix
    node render.js stills          # one still per scene; look before going on
    node render.js frames 4        # every frame; delete build/frames first if anything changed
    ./finish.sh                    # video, cover, checks

Another episode: copy `episodes/01`, change `number` and the words, and set `EP=02` for the Python and finish steps. `render.js` always opens episode 01 for now, and `film.js` and `sound.py` stage episode 1's scenes, so new scenes need new staging there.

## Use your own voice

Save a recording as `episodes/01/voice/<line id>.wav` (ids are in `script.json`; for example `crack1` and `crack2`), then run everything again. Only the lines you record are replaced, and the pictures retime themselves.
