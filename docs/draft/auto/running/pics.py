from PIL import Image, ImageChops; import glob,os
n=0
for f in sorted(glob.glob('before/*.png')):
  a=Image.open(f).convert('RGB'); b=Image.open('after/'+os.path.basename(f)).convert('RGB'); d=ImageChops.difference(a,b).convert('L').point(lambda v:255 if v>8 else 0); n+=1
  if d.getbbox(): print(os.path.basename(f), round(100*d.histogram()[255]/(a.size[0]*a.size[1]),3),'%', d.getbbox())
print(n,'compared')
