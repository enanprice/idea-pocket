"""Audition takes: every line acted from a written description, so no real voice is copied. takes.py first_seed last_seed [line ids] -> out/takes/<id>_<seed>.wav"""
import json, sys, os, time, torch, soundfile as sf; from qwen_tts import Qwen3TTSModel
S = json.load(open('script.json')); a, b, *ids = sys.argv[1:]; os.makedirs('out/takes', exist_ok=True); torch.set_num_threads(int(os.environ.get('T', 4)))
m = Qwen3TTSModel.from_pretrained('weights/design', device_map='cpu', dtype=getattr(torch, os.environ.get('DT', 'float32')))
for seed in range(int(a), int(b)):
    for L in S['lines']:
        f = f"out/takes/{L['id']}_{seed}.wav"
        if (ids and L['id'] not in ids) or os.path.exists(f): continue
        t = time.time(); torch.manual_seed(seed); w, r = m.generate_voice_design(text=L.get('say', L['text']), language='English', instruct=S['voices'][L['who']]+' '+L['act'], max_new_tokens=140); sf.write(f, w[0], r); print(f, round(len(w[0])/r, 2), 's, took', round(time.time()-t, 1), flush=True)
