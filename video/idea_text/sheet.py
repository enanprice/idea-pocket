import sys; from PIL import Image
f=sys.argv[4:]; w,c=int(sys.argv[2]),int(sys.argv[3]); h=w*16//9; m=Image.new('RGB',(c*w,-(-len(f)//c)*h))
for i,n in enumerate(f): m.paste(Image.open(n).convert('RGB').resize((w,h),3),(i%c*w,i//c*h))
m.save(sys.argv[1],quality=92)
