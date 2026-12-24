"""Checks the finished film itself: format, every status, flicker, loop, loudness. Pictures go to out/words.jpg and out/loop.jpg"""
import subprocess, numpy as np, board as B, film, re, cv2; from PIL import Image
F = 'out/departures.mp4'; run = lambda c: subprocess.run(c, shell=True, capture_output=True, text=True)
print(run(f'ffprobe -v error -show_entries stream=codec_name,profile,pix_fmt,width,height,r_frame_rate,nb_frames,sample_rate,channels,bit_rate,duration -of compact {F}').stdout)
h = open(F, 'rb').read(400000); print('faststart', 0 < h.find(b'moov') < h.find(b'mdat'))
p = subprocess.Popen(f'ffmpeg -v error -i {F} -vf scale=360:640 -f rawvideo -pix_fmt rgb24 -', shell=True, stdout=subprocess.PIPE); V = np.frombuffer(p.stdout.read(), 'u1').reshape(-1, 640, 360, 3); print('frames', len(V)); assert len(V) == 810
# words: a full-size cut of every status half-way through its hold
tiles = []; T = [(1.3, 1, B.FIRST[1])]+[(t+(h if h < 1 else 1.)/2, q, s) for t, h, q, s in B.HOLD]
for t, q, s in T:
    i = round(t*30); im = np.asarray(Image.open(f'out/frames/{i:04d}.png')); y = film.view(i/30)@np.r_[B.px((0, 0, B.cell_z(q)))*B.S, 1]; assert B.line(q, i/30) == s; tiles.append(im[int(y[1])-95:int(y[1])+55, 60:1040])
k = (len(tiles)+1)//2; tiles += [np.zeros_like(tiles[0])]*(2*k-len(tiles)); Image.fromarray(np.hstack([np.vstack(tiles[:k]), np.vstack(tiles[k:])])).save('out/words.jpg', quality=92)
# flicker: brightness of the hall and frame, frame to frame, outside the board
L = V[:, 480:].mean((1, 2, 3)); d = np.abs(np.diff(np.r_[L, L[0]])); print('background step max %.2f of 255 at %.2fs' % (d.max(), d.argmax()/30)); L2 = V[:, 150:460, 40:320].mean((1, 2, 3)); d2 = np.abs(np.diff(np.r_[L2, L2[0]])); print('board step max %.2f at %.2fs' % (d2.max(), d2.argmax()/30)); print('second difference max %.2f' % np.abs(np.diff(L, 2)).max())
D = lambda a, b: np.abs(V[a].astype(int)-V[b]).mean(); print('loop: last to first %.2f, neighbours' % D(809, 0), [round(D(i, i+1), 2) for i in (0, 1, 2, 806, 807, 808)])
Image.fromarray(np.hstack([np.asarray(Image.open(f'out/frames/{i:04d}.png').resize((360, 640), 3)) for i in (800, 804, 807, 809, 0)])).save('out/loop.jpg', quality=90)
s = run(f'ffmpeg -hide_banner -i {F} -af ebur128=peak=true -vn -f null -').stderr.split('Summary')[1]; print('LUFS', re.search(r'I:\s+(\S+)', s)[1], 'peak', re.search(r'Peak:\s+(\S+)', s)[1])
a = np.frombuffer(subprocess.run(f'ffmpeg -v error -i {F} -f f32le -ac 1 -ar 48000 -', shell=True, capture_output=True).stdout, 'f4')[:48000*27]; j = np.r_[a[-4800:], a[:4800]]; print('sound at the join: step %.4f, usual biggest step nearby %.4f' % (abs(a[0]-a[-1]), np.abs(np.diff(j)).max()))
