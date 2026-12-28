import sys
from PIL import Image, ImageDraw
# sheet.py out.png scale files...
out,scale,fs=sys.argv[1],float(sys.argv[2]),sys.argv[3:]
ims=[Image.open(f).convert('RGB') for f in fs]
ims=[i.resize((int(i.width*scale),int(i.height*scale))) for i in ims]
W=sum(i.width+10 for i in ims); H=max(i.height for i in ims)+16
c=Image.new('RGB',(W,H),(255,0,255)); d=ImageDraw.Draw(c); x=0
for f,i in zip(fs,ims): c.paste(i,(x,16)); d.text((x+2,2),f.split('/')[-2]+' '+f.split('/')[-1],fill=(255,255,255)); x+=i.width+10
c.save(out)
