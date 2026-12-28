# differ.py: the screens in .out/a and .out/b that differ (how many pixels, and where)
import glob, os
from PIL import Image, ImageChops
for f in sorted(glob.glob('.out/a/*.png')):
    g = f.replace('/a/', '/b/')
    if not os.path.exists(g): print('missing', g); continue
    a, b = Image.open(f).convert('RGB'), Image.open(g).convert('RGB')
    if a.size != b.size: print(os.path.basename(f), a.size, b.size); continue
    d = ImageChops.difference(a, b).convert('L').point(lambda v: 255 if v > 24 else 0)
    n = d.histogram()[255]
    if n: print(os.path.basename(f), n, d.getbbox())
