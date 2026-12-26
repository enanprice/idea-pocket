"""Chosen takes -> voices/<id>.wav (one clean file per line) and out/voices_only.wav with the script's pauses, plus out/times.json.
A recording at mine/<id>.wav (any format ffmpeg reads: .wav .m4a .mp3) replaces that line; nothing else changes."""
import json, os, glob, subprocess, numpy as np, soundfile as sf; from scipy.signal import butter, sosfiltfilt, fftconvolve
SR = 48000; S = json.load(open('script.json')); P = json.load(open('picks.json')); os.makedirs('voices', exist_ok=True); TAIL = 3.; LEAD = .9
# loudness of each delivery against the others: the detective gets quieter as she gets angrier, but a phone must still carry every line
LV = {'01': 0, '02': -2.5, '03': -1.5, '04': -1.5, '05': -2.5, '06': .5, '07': -3, '08': -1, '09': -2, '10': 2, '11': -2, '12': -1.5, '13': -2.5}
def load(f): y = np.frombuffer(subprocess.run(['ffmpeg', '-v', 'error', '-i', f, '-ac', '1', '-ar', str(SR), '-f', 'f32le', '-'], capture_output=True, check=True).stdout, 'f4').astype(float); return sosfiltfilt(butter(2, 75, 'high', fs=SR, output='sos'), y)
def trim(x, lo=.012): e = np.sqrt(np.convolve(x*x, np.ones(480)/480, 'same')); on = np.where(e > lo*e.max())[0]; a, b = max(0, on[0]-int(.05*SR)), min(len(x), on[-1]+int(.12*SR)); y = x[a:b].copy(); k = int(.012*SR); y[:k] *= np.linspace(0, 1, k); y[-4*k:] *= np.linspace(1, 0, 4*k); return y
def gaps(x, cuts):                                              # cuts: [(second in the take, silence to insert)]
    out, a = [], 0
    for t, s in cuts: b = int(t*SR); p = x[a:b].copy(); k = int(.01*SR); p[-k:] *= np.linspace(1, 0, k); out += [p, np.zeros(int(s*SR))]; a = b
    p = x[a:].copy(); p[:480] *= np.linspace(0, 1, 480); return np.concatenate(out+[p])
T, at, y = [], LEAD, np.zeros(SR*60)
for L in S['lines']:
    i = L['id']; mine = glob.glob(f'mine/{i}.*'); p = P[i]
    if mine: x = trim(load(mine[0]))
    else:
        x = load(p['take']); x = x[int(p.get('from', 0)*SR):int(p['to']*SR) if 'to' in p else None]; x = gaps(x, p.get('gaps', [])); x = trim(x)
        if 'cut_before' in L: k = int(.006*SR); x = x[:len(x)-int(.10*SR)]; x[-k:] *= np.linspace(1, 0, k)      # chopped, not faded
    v = np.abs(x) > .05*np.abs(x).max(); x *= 10**((-23+LV[i[:2]])/20)/np.sqrt((x[v]**2).mean()); sf.write(f'voices/{i}.wav', x*1.6, SR, subtype='PCM_24'); y[int(at*SR):int(at*SR)+len(x)] += x; T.append(dict(id=i, who=L['who'], start=round(at, 3), end=round(at+len(x)/SR, 3))); at += len(x)/SR+L['pause']
y = y[:int(at*SR)]; q = np.random.default_rng(1); n = int(.30*SR); ir = sosfiltfilt(butter(1, [250, 4500], 'band', fs=SR, output='sos'), q.standard_normal((n, 2)), axis=0)*np.exp(-np.arange(n)/n*7)[:, None]; ir /= np.sqrt((ir**2).sum(0)); out = y[:, None]+.13*np.stack([fftconvolve(y, ir[:, c])[:len(y)] for c in (0, 1)], 1)
json.dump(dict(lines=T, length=round(len(y)/SR, 3)), open('out/times.json', 'w'), indent=1); sf.write('out/voices_only.wav', out/np.abs(out).max()*.8, SR)
subprocess.run('ffmpeg -y -v error -i out/voices_only.wav -af loudnorm=I=-16:TP=-1.5:LRA=20 -ar 48000 -c:a aac -b:a 192k -movflags +faststart out/voices_only.m4a', shell=True, check=True)
for t in T: print(f"{t['start']:6.2f} {t['end']:6.2f}  {t['id']}")
print('length', round(len(y)/SR, 2))
