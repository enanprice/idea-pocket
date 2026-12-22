"""Linear light in, filmic picture out (Blender's own AgX, the same transform Cycles uses)."""
import os, glob, numpy as np, PyOpenColorIO as OC, OpenImageIO as OI, bpy
C = OC.Config.CreateFromFile(bpy.utils.system_resource('DATAFILES')+'/colormanagement/config.ocio')
def view(look='AgX - Medium High Contrast'):
    t = OC.DisplayViewTransform(src='Linear Rec.709', display='sRGB', view='AgX'); g = OC.GroupTransform([OC.LookTransform(src='Linear Rec.709', dst='Linear Rec.709', looks=look), t]) if look else t; return C.getProcessor(g).getDefaultCPUProcessor()
def tone(x, p): y = np.ascontiguousarray(x, 'f4').copy(); p.applyRGB(y); return np.clip(y, 0, 1)
def read(f): b = OI.ImageBuf(f); return np.asarray(b.get_pixels(OI.FLOAT))[..., :3]
def bb(T):                                                     # blackbody colour, green = 1
    x = np.array([.0, 0, 0]); l = np.arange(400, 701, 10)*1e-9; B = 1/l**5/(np.exp(.014388/(l*T))-1); g = lambda m, a, b: np.exp(-.5*((l*1e9-m)/np.where(l*1e9 < m, a, b))**2)
    X = (1.056*g(599.8, 37.9, 31)+.362*g(442, 16, 26.7)-.065*g(501.1, 20.4, 26.2))@B; Y = (.821*g(568.8, 46.9, 40.5)+.286*g(530.9, 16.3, 31.1))@B; Z = (1.217*g(437, 11.8, 36)+.681*g(459, 26, 13.8))@B
    c = np.array([[3.2406, -1.5372, -.4986], [-.9689, 1.8758, .0415], [.0557, -.2040, 1.0570]])@[X, Y, Z]; return np.maximum(c, 0)/c[1]
