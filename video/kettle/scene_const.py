"""Numbers the picture and the steam must agree on."""
import numpy as np
OVER = 1.04; W, H = round(1080*OVER/2)*2, round(1920*OVER/2)*2            # a little oversize, so handheld drift can be added afterwards
CAM = np.array([0, -.995, .262]); AIM = np.array([0, 0, .158]); LENS, SENSOR = 50., 24.*OVER; FOC = LENS/SENSOR*W
f = (AIM-CAM)/np.linalg.norm(AIM-CAM); r = np.cross(f, [0, 0, 1.]); r /= np.linalg.norm(r); ROT = np.stack([r, np.cross(r, f), -f], 1)
WALL = .33; WIN = (-1.25, -.075, .085, 1.25); LAMP = (.62, -.02, .345)
def px(p): q = ROT.T@(np.array(p)-CAM); return q[0]/-q[2]*FOC+W/2, H/2-q[1]/-q[2]*FOC
