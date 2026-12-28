# python tools/sheet.py out.png w h a.png b.png ... : contact sheet, two columns
import sys
from PIL import Image
o,w,h=sys.argv[1],int(sys.argv[2]),int(sys.argv[3]); f=sys.argv[4:]
s=Image.new('RGB',(w*2,h*((len(f)+1)//2)))
for i,p in enumerate(f): s.paste(Image.open(p).convert('RGB').resize((w,h)),((i%2)*w,(i//2)*h))
s.save(o)
