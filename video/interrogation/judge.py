"""I can't listen, so measure: words heard, accent, voice identity, pitch, pace, mood. judge.py files... -> out/judge.json and a table"""
import sys, json, re, os, numpy as np, torch, soundfile as sf, parselmouth as pm, warnings; warnings.filterwarnings('ignore'); torch.set_num_threads(int(os.environ.get('T', 2)))
from scipy.signal import resample_poly; from faster_whisper import WhisperModel; from transformers import Wav2Vec2Config, Wav2Vec2Model, Wav2Vec2ForSequenceClassification; from speechbrain.inference.speaker import EncoderClassifier
S = {L['id']: L for L in json.load(open('script.json'))['lines']}; W = WhisperModel('small.en', device='cpu', compute_type='int8', cpu_threads=2, download_root='../models')
LAB = 'us england australia indian canada bermuda scotland african ireland newzealand wales malaysia philippines singapore hongkong southatlantic'.split()
c = Wav2Vec2Config.from_pretrained('facebook/wav2vec2-large-xlsr-53'); A = Wav2Vec2Model(c).eval(); sd = torch.load('weights/accent/wav2vec2.ckpt', map_location='cpu', weights_only=True); miss = A.load_state_dict({k.replace('model.', '', 1): v for k, v in sd.items()}, strict=False); assert len(miss.missing_keys) < 4, miss.missing_keys[:5]
M = [v for v in torch.load('weights/accent/model.ckpt', map_location='cpu', weights_only=True).values()][0]
E = EncoderClassifier.from_hparams('speechbrain/spkrec-ecapa-voxceleb', savedir='weights/spk'); R = Wav2Vec2ForSequenceClassification.from_pretrained('superb/wav2vec2-base-superb-er').eval()
words = lambda s: re.sub(r'[^a-z ]', '', s.lower().replace('-', ' ').replace('oh', 'ooh') if 'ooh' in s.lower() else re.sub(r'[^a-z ]', '', s.lower())).split()
def look(f):
    x, r = sf.read(f); x = x if x.ndim == 1 else x.mean(1); y = resample_poly(x, 16000, r).astype('f4'); on = np.where(np.convolve(np.abs(y), np.ones(320)/320, 'same') > .02*np.abs(y).max())[0]; y = y[on[0]:on[-1]+1]; t = torch.tensor(y)[None]
    with torch.no_grad():
        h = A((t-t.mean())/(t.std()+1e-6)).last_hidden_state; h = torch.nn.functional.layer_norm(h, h.shape); p = torch.softmax(h.mean(1)@M.T, -1)[0].numpy(); e = E.encode_batch(t)[0, 0].numpy(); m = torch.softmax(R((t-t.mean())/(t.std()+1e-6)).logits, -1)[0].numpy()
    f0 = pm.Sound(y.astype('f8'), 16000).to_pitch_ac(pitch_floor=60, pitch_ceiling=600).selected_array['frequency']; v = f0[f0 > 0]; v = v if len(v) else np.array([1.]); hnr = pm.Sound(y.astype('f8'), 16000).to_harmonicity().values; hnr = hnr[hnr > -100]
    return dict(file=f, heard=' '.join(s.text.strip() for s in W.transcribe(np.r_[np.zeros(4000, 'f4'), y, np.zeros(8000, 'f4')], beam_size=5)[0]), secs=round(len(y)/16000, 2), f0=round(float(np.median(v))), range=round(float(12*np.log2(np.percentile(v, 95)/np.percentile(v, 5))), 1), voiced=round(float((f0 > 0).mean()), 2), hnr=round(float(hnr.mean()) if len(hnr) else 0, 1), accent={LAB[i]: round(float(p[i]), 2) for i in np.argsort(-p)[:3]}, mood=dict(zip(('neu', 'hap', 'ang', 'sad'), [round(float(k), 2) for k in m])), id=(e/np.linalg.norm(e)).round(4).tolist())
if __name__ == '__main__':
    J = json.load(open('out/judge.json')) if os.path.exists('out/judge.json') else {}
    for f in sys.argv[1:]:
        if f not in J: J[f] = look(f); json.dump(J, open('out/judge.json', 'w'))
        k = J[f]; print(f"{os.path.basename(f):22} {k['secs']:5}s f0 {k['f0']:3} rng {k['range']:4} voi {k['voiced']:.2f} hnr {k['hnr']:4} {k['accent']} {k['mood']} | {k['heard']}", flush=True)
