"""Packs the pictures from thumbs.js into public/assets/thumbs as small webp files.
What is see-through is worked out from the difference between the light and the black backdrop."""
import glob, os
from PIL import Image, ImageChops
os.makedirs('public/assets/thumbs', exist_ok=True)
total = 0
for f in glob.glob('shots/t-*.png'):
    light = Image.open(f).convert('RGB')
    black = Image.open(f.replace('/t-', '/k-')).convert('RGB')
    full = max(1, light.getpixel((2, 2))[1] - black.getpixel((2, 2))[1])
    gap = ImageChops.subtract(light, black).getchannel(1)
    alpha = gap.point(lambda v: max(0, min(255, round(255 * (1 - v / full)))))
    im = light.copy()
    im.putalpha(alpha)
    im = im.resize((208, 156), Image.LANCZOS)
    out = 'public/assets/thumbs/' + os.path.basename(f)[2:-4] + '.webp'
    im.save(out, quality=84, method=6)
    total += os.path.getsize(out)
print(round(total / 1024), 'KB')
