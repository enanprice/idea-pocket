"""What happens when. Everything is a function of t in seconds and repeats every 12."""
import numpy as np
FPS, N, DUR = 24, 288, 12.
sm = lambda a, b, x: (lambda t: t*t*(3-2*t))(np.clip((x-a)/(b-a), 0, 1))
BOILS = [(-1.30, 2.2, .85), (4.0, 6.2, 1.), (8.0, 10.2, 1.3)]           # switch down, click off, violence
def boil(t):                                                    # steam leaving the spout; t in -1.5 .. 12
    v = 0.
    for a, b, k in BOILS: v += k*sm(a+.12, a+1.05, t)*(1-.94*sm(b-.02, b+.30, t))*(1-sm(b+.3, b+1.0, t))
    return v
def switch(t):                                                  # 1 = down (on)
    t = (t+1.5) % DUR-1.5; return float(sum(sm(a, a+.10, t)*(1-(t >= b-1e-6)) for a, b, _ in BOILS))
# sun: azimuth from the left of the window, elevation, strength, colour temperature
K = np.array([[-1.45, 70, 26, 0, 3200], [-1.0, 68, 29, .10, 3600], [0, 64, 35, .85, 4700], [2.2, 60, 37, 1, 5000], [2.9, 53, 34, 1., 4800], [3.6, 42, 24, .80, 4300], [4.2, 37, 17, .50, 3700], [6.2, 34, 14.2, .40, 3350], [6.9, 31, 10, .15, 2800], [7.3, 29, 7, 0, 2100], [10.55, 70, 26, 0, 3200]])
def sun(t): t = (t+1.45) % DUR-1.45; return [float(np.interp(t, K[:, 0], K[:, i])) for i in range(1, 5)]
# sky strength and tint, lamp
Q = np.array([[-1.5, .012, .30, .46, 1.], [-.9, .20, .62, .78, 1.12], [0, .80, .93, .98, 1.06], [2.2, 1, 1, 1, 1], [3.6, .75, 1, .93, .86], [4.2, .50, 1.04, .94, .86], [6.2, .38, 1.06, .92, .84], [6.9, .17, .82, .72, .92], [7.5, .040, .42, .58, 1.05], [8.2, .016, .30, .50, 1.], [10.5, .012, .30, .46, 1.]])
def sky(t): t = (t+1.5) % DUR-1.5; return np.interp(t, Q[:, 0], Q[:, 1])*np.array([np.interp(t, Q[:, 0], Q[:, i]) for i in (2, 3, 4)])
def lamp(t): return float(sm(7.25, 7.40, t)*(1-sm(10.75, 10.95, t)))
