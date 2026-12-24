"""crop.py out.png: close-ups of the three stills, for checking"""
from PIL import Image; import glob, sys
f = sorted(glob.glob('out/t/*.png')); m = Image.new('RGB', (1800, 1800))
for i, (n, b) in enumerate([(0, (90, 440, 540, 740)), (0, (560, 1200, 1010, 1500)), (1, (520, 560, 970, 860)), (1, (150, 130, 600, 430)), (2, (200, 740, 650, 1040)), (2, (0, 1280, 450, 1580))]): m.paste(Image.open(f[n]).crop(b).resize((900, 600), 3), (i%2*900, i//2*600))
m.save(sys.argv[1])
