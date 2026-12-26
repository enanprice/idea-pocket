"""Same as vox.py but the actor carries on from a warm-up sentence, so voice, accent and mood hold. carry.py ref prompt.wav "prompt words" tag line:seed..."""
import sys, os, json, time, torch, soundfile as sf, warnings; warnings.filterwarnings('ignore'); from voxcpm import VoxCPM
ref, pw, pt, tag, *jobs = sys.argv[1:]; S = {L['id']: L for L in json.load(open('script.json'))['lines']}; torch.set_num_threads(int(os.environ.get('T', 4))); m = VoxCPM.from_pretrained('weights/vox', load_denoiser=False, optimize=False, device='cpu'); os.makedirs('out/vox', exist_ok=True)
for j in jobs:
    i, s, *txt = j.split(':'); f = f'out/vox/{i}_{tag}_{s}.wav'
    if os.path.exists(f): continue
    t = time.time(); torch.manual_seed(int(s)); k = dict(prompt_wav_path=pw, prompt_text=pt) if pw != '-' else {}; x = txt[0] if txt else S[i].get('say', S[i]['text']); w = m.generate(text=x, reference_wav_path=ref, cfg_value=float(os.environ.get('CFG', 2)), inference_timesteps=10, max_len=50, retry_badcase=False, **k); sf.write(f, w, m.tts_model.sample_rate); print(f, round(len(w)/m.tts_model.sample_rate, 2), round(time.time()-t, 1), flush=True)
