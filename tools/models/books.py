"""A run of cloth-bound books, no titles and no brands. usage: books.py OUT count seed [stack]"""
import sys, os; sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from kit import *
out, count, seed = sys.argv[1], int(sys.argv[2]), int(sys.argv[3]); stack = len(sys.argv) > 4; reset(); random.seed(seed)
COLORS = ['#5b6b62', '#8b4f3c', '#c2b48f', '#2f3d49', '#9a8d78', '#6e3b35', '#d9cfba', '#40504a', '#a87d4b', '#77828a', '#3b3632', '#b9a894']
parts = []; x = 0
def book(h, d, w, c):
    ps = []; t = 0.0022; r = w*0.5
    for s in (-1, 1): ps.append(tint(block('cover', (t, d, h), (s*(w/2-t/2), 0, h/2), 'linen@#ffffff', 0.0007, 1), c))
    # Rounded spine at the front (-Y).
    n = 8; pts = [(-w/2+w*i/n, -d/2-0.18*w*math.sin(math.pi*i/n)) for i in range(n+1)]
    vs = [(px, py, z) for z in (0, h) for px, py in pts]+[(px, py+t, z) for z in (0, h) for px, py in pts]; m = n+1
    fs = [(i, i+1, m+i+1, m+i) for i in range(n)]+[(2*m+i+1, 2*m+i, 3*m+i, 3*m+i+1) for i in range(n)]+[(m+i, m+i+1, 3*m+i+1, 3*m+i) for i in range(n)]+[(i+1, i, 2*m+i, 2*m+i+1) for i in range(n)]
    me = bpy.data.meshes.new('spine'); me.from_pydata(vs, [], fs); sp = obj('spine', me, 'linen@#ffffff'); box_uv(sp); smooth(sp, 60); ps.append(tint(sp, c))
    if random.random() < .65:
        light = '#d8c08a' if c not in ('#c2b48f', '#d9cfba', '#b9a894') else '#5a4a3a'
        for z in ([0.12, 0.86] if random.random() < .5 else [0.8]):
            vs = [(px*1.004, py-0.0004, h*z+k) for k in (0, random.choice([0.0016, 0.012])) for px, py in pts]
            me = bpy.data.meshes.new('band'); me.from_pydata(vs, [], [(i, i+1, m+i+1, m+i) for i in range(n)]); bd = obj('band', me, 'linen@#ffffff'); box_uv(bd); smooth(bd, 60); ps.append(tint(bd, light))
    ps.append(tint(block('pages', (w-2*t-0.0004, d-0.006, h-0.007), (0, 0.001, h/2), 'linen@#ffffff', 0.0006, 1), '#e4d9c0', 0.05))
    return join('book', ps)
z = 0
for i in range(count):
    h, d, w = random.uniform(.185, .262), random.uniform(.135, .18), random.uniform(.016, .042); b = book(h, d, w, random.choice(COLORS))
    if stack:
        place(b, rot=(0, math.pi/2, 0)); place(b, (-h/2, 0, z+w/2), (0, 0, 0)); place(b, rot=(0, 0, random.uniform(-.25, .25))); z += w
    else:
        lean = 0.0
        if i == count-1: lean = -0.13
        place(b, (0, d/2-0.09+random.uniform(-.006, .006), 0), (0, 0, 0))
        if lean: place(b, (w/2, 0, 0)); place(b, rot=(0, lean, 0)); place(b, (x+0.002+h*math.sin(-lean)*0, 0, w*math.sin(-lean)))
        else: place(b, (x+w/2, 0, 0))
        x += w+random.uniform(.0003, .0012)
    parts.append(b)
o = join('books', parts); bake_shade(o, 0.12, 24); export(out)
