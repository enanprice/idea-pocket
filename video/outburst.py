"""Audition angry takes of the lines marked "shout" in the script. Kokoro can't act anger; Chatterbox can, copying the same narrator.
Needs its own Python 3.11 environment:  uv venv -p 3.11 .cb && uv pip install -p .cb/bin/python "setuptools<81" chatterbox-tts
usage: .venv/bin/python outburst.py ref   then   .cb/bin/python outburst.py [seeds]   -> build/takes/<id>_<seed>.wav
Copy the one you like to episodes/<EP>/takes/<id>.wav. Episode 1 used seed 8 (written) and seed 3 (march)."""
import json, os, sys
import soundfile as sf
C = json.load(open('clayton.json'))['narrator']; O = C['outburst']; S = json.load(open(f"episodes/{os.environ.get('EP', '01')}/script.json")); os.makedirs('build/takes', exist_ok=True); ref = 'build/takes/ref.wav'
if sys.argv[1:] == ['ref']:
    from kokoro_onnx import Kokoro
    x, r = Kokoro('models/kokoro.onnx', 'models/voices.bin').create(O['reference'], voice=C['voice'], speed=1.05, lang=C['lang']); sf.write(ref, x, r); sys.exit()
import torch
from chatterbox.tts import ChatterboxTTS
m = ChatterboxTTS.from_pretrained('cpu')
for L in S['lines']:
    for seed in range(int(sys.argv[1]) if sys.argv[1:] else 8):
        if 'shout' in L:
            torch.manual_seed(seed); w = m.generate(L['shout'], audio_prompt_path=ref, **{k: O[k] for k in ('exaggeration', 'cfg_weight', 'temperature')})
            f = f"build/takes/{L['id']}_{seed}.wav"; sf.write(f, w[0].numpy(), m.sr); print(f, flush=True)
