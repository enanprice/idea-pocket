"""Voices that belong to nobody: keep a region's accent, change the throat it comes from (pitch and mouth size). -> cast/<WHO>.wav"""
import json, numpy as np, soundfile as sf, pyworld as pw, os; from scipy.signal import resample_poly
CAST = dict(DETECTIVE=('northern_english_female/nof_05223', .74, .90), DETECTIVE2=('northern_english_female/nof_04310', .76, .91), DETECTIVE3=('northern_english_female/nof_06136', .74, .89), MAN=('southern_english_male/som_00610', 1.36, 1.08), MAN2=('southern_english_male/som_00712', 1.34, 1.08), OFFICER=('welsh_english_female/wef_05223', 1.32, 1.08), OFFICER2=('welsh_english_female/wef_04310', 1.24, 1.09))
os.makedirs('cast', exist_ok=True)
for who, (src, pit, form) in CAST.items():
    x, r = sf.read(f'weights/accents/{src}_1.wav'); x = resample_poly(x, 24000, r); x /= np.abs(x).max()*1.2; f0, t = pw.harvest(x, 24000, f0_floor=65, f0_ceil=420); f0 = pw.stonemask(x, f0, t, 24000); sp = pw.cheaptrick(x, f0, t, 24000); ap = pw.d4c(x, f0, t, 24000); f = np.arange(sp.shape[1])
    y = pw.synthesize(f0*pit, np.ascontiguousarray([np.interp(f/form, f, s) for s in sp]), ap, 24000); sf.write(f'cast/{who}.wav', y/np.abs(y).max()*.8, 24000)
