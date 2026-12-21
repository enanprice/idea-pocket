"""Transcribe a finished file (audio or video) and compare with the script. usage: hear.py file [model]"""
import json, os, re, subprocess, sys
import numpy as np
from faster_whisper import WhisperModel
raw = subprocess.run(['ffmpeg','-loglevel','error','-i',sys.argv[1],'-ac','1','-ar','16000','-f','f32le','-'],capture_output=True,check=True).stdout
x = np.frombuffer(raw,'f4'); x = np.r_[x, x[:16000*4]]      # play it round the loop
W = WhisperModel(sys.argv[2] if len(sys.argv) > 2 else 'small.en', device='cpu', compute_type='int8', cpu_threads=4, download_root='models')
got = ' '.join(s.text.strip() for s in W.transcribe(x, beam_size=5, condition_on_previous_text=True)[0])
print('HEARD:', got)
n = lambda s: re.sub(r'\bthree a ?m\b|\b3 ?am\b|\b300\b','3am', re.sub(r'[^a-z0-9 ]+','',re.sub(r'[-…]',' ',s.lower()).replace('.',''))).split()
want = n(' '.join(L['text'] for L in json.load(open(f"episodes/{os.environ.get('EP','01')}/script.json"))['lines'])+' three am something stirs'); g = n(got)
import difflib
bad = [(want[i:j], g[k:l]) for op,i,j,k,l in difflib.SequenceMatcher(None,want,g).get_opcodes() if op!='equal']
print('MISMATCHES (script, heard):', bad or 'none')
