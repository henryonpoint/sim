"""All catalog pictures on one sheet, for a look: shots/all.png"""
import glob
from PIL import Image
f = sorted(glob.glob('public/assets/thumbs/*.webp')); c = 9
o = Image.new('RGB', (139 * c, 104 * ((len(f) + c - 1) // c)), (232, 228, 218))
for i, n in enumerate(f):
    m = Image.open(n).convert('RGBA').resize((139, 104)); o.paste(m, (139 * (i % c), 104 * (i // c)), m)
o.save('shots/all.png')
