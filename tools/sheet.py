"""Lays catalog pictures side by side for a look: python3 tools/sheet.py out.png id id ..."""
import sys
from PIL import Image
ids=sys.argv[2:];c=3
o=Image.new('RGB',(416*c,312*((len(ids)+c-1)//c)))
for i,n in enumerate(ids): o.paste(Image.open(f'shots/t-{n}.png').convert('RGB'),(416*(i%c),312*(i//c)))
o.save(sys.argv[1])
