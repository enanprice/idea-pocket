"""sheet2.py dir out w h cols frame,frame,...  -> contact sheet"""
import sys
from PIL import Image
d,o,w,h,c,fs=sys.argv[1],sys.argv[2],*map(int,sys.argv[3:6]),[int(x) for x in sys.argv[6].split(',')]
m=Image.new('RGB',(c*w,-(-len(fs)//c)*h))
for q,i in enumerate(fs): m.paste(Image.open(f'{d}/{i:04d}.png').resize((w,h),3),(q%c*w,q//c*h))
m.save(o,quality=90)
