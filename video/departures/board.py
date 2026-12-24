"""The board's measurements (metres), the lens, and the whole story as flap times. x right, y into the board, z up; the board face is y = 0."""
import numpy as np, math
from collections import defaultdict
FPS, LEN = 30, 27.; COLS, ROWS = 22, 10; CW, RH, GAP = .070, .140, .030; FW, FL, SLIT = .0625, .0605, .0010   # flap width, half height, half the hinge gap
TOP = 3.150; LEFT = -COLS*CW/2; cell_x = lambda c: LEFT+(c+.5)*CW; cell_z = lambda r: TOP-(r+.5)*RH-(r//2)*GAP; BOT = cell_z(ROWS-1)-RH/2
SIGN = (TOP+.022, TOP+.150)
# lens: 50 mm on a 24 mm wide frame. The canvas is what is rendered; the film is a slowly moving window on it (1 unit = 1 film pixel at zoom 1)
CWID, CHEI, S = 1240, 2240, 1.2; W, H = round(CWID*S), round(CHEI*S); CAM = np.array([-.30, -4.02, 1.62]); AIM = np.array([.020, 0, 2.285]); ROLL = math.radians(-.35); FPX = 1080*50/24
F_ = AIM-CAM; F_ /= np.linalg.norm(F_); R_ = np.cross(F_, [0, 0, 1]); R_ /= np.linalg.norm(R_); U_ = np.cross(R_, F_); RIGHT, UP = R_*math.cos(ROLL)+U_*math.sin(ROLL), U_*math.cos(ROLL)-R_*math.sin(ROLL)
def px(P): d = np.asarray(P, float)-CAM; k = FPX/(d@F_); return np.stack([CWID/2+d@RIGHT*k, CHEI/2-d@UP*k], -1)
# ---- story: every cell keeps a list of falling flaps (start, end, letter before, letter after)
DRUM = ' ABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789'; r = np.random.default_rng(12); flaps = defaultdict(list); now = [[' ']*COLS for _ in range(ROWS)]; HOLD = []; LANDS = []
pad = lambda s, mid=False: (' '*((COLS-len(s))//2 if mid else 0)+s).ljust(COLS)
for q, s in ((0, 'LEARN SPANISH'), (1, 'BOARDS EVERY JANUARY'), (2, 'START A PODCAST'), (4, 'THE GYM'), (6, 'WRITE A BOOK')): now[q] = list(pad(s))
FIRST = [''.join(x) for x in now]
def spin(q, c, land, new, n, dt):                               # n flaps, the last one lands at `land`
    i = DRUM.index(new); seq = [now[q][c]]+[DRUM[(i-n+1+k) % len(DRUM)] for k in range(n)]
    if n > 1 and seq[1] == seq[0]: seq[1] = DRUM[(i+3) % len(DRUM)]
    for k in range(n): flaps[q, c].append((land-(n-k)*dt, land-(n-k-1)*dt, seq[k], seq[k+1]))
    now[q][c] = new; LANDS.append((land, q, c))
def change(q, text, t0, t1, beat, n=(4, 7), dt=.062, mid=False, every=False, hold=1.):   # flaps start at t0, the last letter lands at t1; landings sit on the beat
    new = pad(text, mid); cs = [c for c in range(COLS) if every or now[q][c] != ' ' or new[c] != ' ']; first = t0+n[1]*dt; K = max(1, round((t1-first)/beat))
    for j, c in enumerate(cs):
        u = round(j/max(1, len(cs)-1)*K); land = t1-(K-u)*beat+(r.uniform(-.012, .0) if j < len(cs)-1 else 0); spin(q, c, land, new[c], int(r.integers(n[0], n[1]+1)), dt*r.uniform(.94, 1.0))
    HOLD.append((t1, hold, q, new))
change(1, 'CANCELLED EVERY MARCH', 2.60, 3.55, .104)
change(3, 'DELAYED 1 YEAR', 4.60, 5.42, .100); change(3, 'DELAYED 2 YEARS', 5.92, 6.42, .072, (3, 5), .055, hold=.3); change(3, 'DELAYED 3 YEARS', 6.76, 7.06, .045, (2, 3), .048)
HOLD[1] = (HOLD[1][0], .4, *HOLD[1][2:])
change(5, 'FINAL CALL', 8.40, 9.08, .092, (4, 6), .060); change(5, 'LAST SEEN AT THE CAFE', 10.30, 11.10, .080, (4, 6), .058)
change(7, 'GATE OPEN', 12.20, 12.72, .080, (3, 5), .055); change(7, 'STILL ON CHAPTER ONE', 13.74, 14.36, .062, (3, 5), .052)
for q in range(ROWS):
    for c in range(COLS): n = int(r.integers(8, 12)); spin(q, c, min(16.72, 16.0+.40*c/21+.10*q/9+abs(r.normal(0, .10))), ' ', n, .054)
HOLD.append((16.72, .65, 0, ' '*COLS))
change(4, 'THE ONE YOU KEEP', 17.40, 18.16, .066, (2, 4), .085, True); change(5, 'THINKING ABOUT', 17.98, 18.72, .070, (2, 4), .085, True); change(6, 'WAITING FOR YOU', 18.66, 19.38, .068, (2, 4), .085, True)
new = pad('NOW BOARDING', True); cs = [c for c in range(COLS) if now[6][c] != ' ' or new[c] != ' ']; CLICKS = [20.56+.118*j for j in range(len(cs))]
for c, t in zip(cs, CLICKS): spin(6, c, t, new[c], 2, .068)
HOLD.append((CLICKS[-1], 1., 6, new))
change(8, 'LEARN SPANISH', 24.20, 24.86, .066, (3, 5), .055, True); change(9, 'SEE YOU IN JANUARY', 24.62, 25.34, .062, (3, 5), .055, True)
for q in range(ROWS):
    for c in range(COLS):
        if now[q][c] != ' ' or FIRST[q][c] != ' ': spin(q, c, 26.72+.20*c/21+r.uniform(0, .045), FIRST[q][c], 4, .062)
def cell(q, c, t):                                              # -> (letter, letter, 1.) at rest, or (before, after, how far the flap has fallen)
    ch = FIRST[q][c]
    for a, b, x, y in flaps.get((q, c), ()):
        if t < a: break
        if t < b: return x, y, (t-a)/(b-a)
        ch = y
    return ch, ch, 1.
line = lambda q, t: ''.join(cell(q, c, t)[0] if cell(q, c, t)[2] == 1. else '#' for c in range(COLS))
def check():
    for f in flaps.values(): assert all(a[1] <= b[0]+1e-9 and a[3] == b[2] for a, b in zip(f, f[1:])), 'flaps overlap or skip a letter'
    for t, h, q, s in HOLD:
        for u in np.arange(t+.001, t+h, 1/60): assert line(q, u) == s, (t, q, s, u, line(q, u))
    assert [line(q, LEN-.001) for q in range(ROWS)] == FIRST and [line(q, 0) for q in range(ROWS)] == FIRST
    assert all(line(q, 17.) == ' '*COLS for q in range(ROWS))
if __name__ == '__main__':
    check(); print('flaps', sum(map(len, flaps.values())), 'letters land', len(LANDS))
    for t, h, q, s in HOLD: nxt = min([a for c in range(COLS) for a, *_ in flaps.get((q, c), ()) if a > t+1e-6], default=99); print(f'{t:5.2f} still for {nxt-t:4.2f}s  row {q}  {s}')
    for n, p in dict(sign=(0, 0, SIGN[0]), tl=(LEFT, 0, TOP), br=(-LEFT, 0, BOT), row5=(0, 0, cell_z(5))).items(): print(n, px(p).round()-[CWID/2-540, CHEI/2-960])
