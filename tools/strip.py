import sys
from PIL import Image
out,h,W=sys.argv[1],int(sys.argv[2]),int(sys.argv[3])
R=[Image.open(n).convert('RGB') for n in sys.argv[4:]];R=[i.resize((i.width*h//i.height,h)) for i in R]
rows=[[]];w=0
for r in R:
  if w+r.width>W and rows[-1]: rows.append([]);w=0
  rows[-1].append(r);w+=r.width+6
o=Image.new('RGB',(max(sum(r.width+6 for r in x) for x in rows),(h+6)*len(rows)),'yellow')
for j,x in enumerate(rows):
  a=0
  for r in x:o.paste(r,(a,(h+6)*j));a+=r.width+6
o.save(out)
