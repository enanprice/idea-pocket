"""Shared geometry, in metres. The phone lies at the origin, screen up; +y points away from the bed. Canvas pixels are the oversize picture."""
import numpy as np, math
OVER = 1.04; W, H = 1124, 1996                                  # 4% spare for the hand-held drift
PW, PL, PT = .0724, .1552, .0082; SW, SL = .0674, .0674*864/390; YAW = math.radians(1.6)
PITCH = math.radians(55); DIST = .255; AIM = np.array([.0052, .0020, PT]); ROLL = math.radians(.7)
CAM = AIM+DIST*np.array([.012, -math.cos(PITCH), math.sin(PITCH)]); LENS, SENS = 50., 24*OVER
f_ = AIM-CAM; f_ /= np.linalg.norm(f_); r_ = np.cross(f_, [0, 0, 1]); r_ /= np.linalg.norm(r_); u_ = np.cross(r_, f_)
RIGHT, UP, FWD = r_*math.cos(ROLL)+u_*math.sin(ROLL), u_*math.cos(ROLL)-r_*math.sin(ROLL), f_
def px(P):                                                      # world -> canvas pixels
    d = np.asarray(P, float)-CAM; z = d@FWD; k = LENS/SENS*W/z; return np.stack([W/2+d@RIGHT*k, H/2-d@UP*k], -1)
def on_phone(x, y, z=PT): c, s = math.cos(YAW), math.sin(YAW); return np.array([x*c-y*s, x*s+y*c, z])
SCREEN = np.array([px(on_phone(a*SW/2, b*SL/2)) for a, b in ((-1, 1), (1, 1), (1, -1), (-1, -1))])   # tl tr br bl
if __name__ == '__main__':
    o = np.array([(W-1080)/2, (H-1920)/2]); print('screen corners in the 1080x1920 frame', (SCREEN-o).round())
    for n, p in dict(phone_top=(0, PL/2, PT), phone_bottom=(0, -PL/2, PT)).items(): print(n, (px(p)-o).round())
    for y in (-.09, 0, .1, .15, .2, .25, .3): print('table y', y, 'left/right edge x at frame sides', [round(x, 3) for x in np.linspace(-.2, .2, 401) if abs(px((x, y, 0))[0]-o[0]) < 3 or abs(px((x, y, 0))[0]-o[0]-1080) < 3][::4], 'row', round((px((0, y, 0))-o)[1]))
