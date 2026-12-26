"""Takes in the invented voices. vox.py who_file line_id seeds... -> out/vox/<id>_<voice>_<seed>.wav"""
import sys, os, json, time, torch, soundfile as sf, warnings; warnings.filterwarnings('ignore'); from voxcpm import VoxCPM
S = {L['id']: L for L in json.load(open('script.json'))['lines']}; os.makedirs('out/vox', exist_ok=True); torch.set_num_threads(int(os.environ.get('T', 4)))
m = VoxCPM.from_pretrained('weights/vox', load_denoiser=False, optimize=False, device='cpu') if 1 else 0
for job in sys.argv[1:]:                                        # voice:line:seed
    v, i, s = job.split(':'); f = f'out/vox/{i}_{v}_{s}.wav'
    if os.path.exists(f): continue
    L = S[i]; torch.manual_seed(int(s)); t = time.time(); w = m.generate(text=f"({L['act']}){L.get('say', L['text'])}", reference_wav_path=f'cast/{v}.wav', cfg_value=2.0, inference_timesteps=10, max_len=60, retry_badcase=False); sf.write(f, w, m.tts_model.sample_rate); print(f, round(len(w)/m.tts_model.sample_rate, 2), 's took', round(time.time()-t, 1), flush=True)
