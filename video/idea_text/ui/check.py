import sys; from PIL import Image
T=sys.argv[2:]; m=Image.new('RGB',(5*400,-(-len(T)//5)*880),'gray')
for i,t in enumerate(T): m.paste(Image.open(f'out/ui/{t}.png').convert('RGB').resize((390,864)),(i%5*400,i//5*880))
m.save(sys.argv[1])
