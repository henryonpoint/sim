"""Hand-woven wool rug, 2.6 x 1.75 m, with a border stripe, slight waves and a knotted fringe."""
import sys, os; sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from kit import *
out = sys.argv[1]; reset(); random.seed(2)
W, D, T = 2.6, 1.75, 0.011
xs = [i/70 for i in range(71)]; ys = [i/48 for i in range(49)]
# Exact lines where the stripes begin and end.
stripe = [0.16, 0.185, 0.225, 0.25]
X = sorted(set([-W/2+W*x for x in xs]+[s*(W/2-k) for k in stripe for s in (-1, 1)])); Y = sorted([-D/2+D*y for y in ys])
def height(x, y):
    e = min(W/2-abs(x), D/2-abs(y)); edge = min(1, max(0, e/0.012)); return T*math.sqrt(1-(1-edge)**2)+0.0022*edge*(noise.noise(Vector((x*2.2, y*2.2, 0)))+0.4*noise.noise(Vector((x*9, y*9, 4))))+0.0005
E_ = [k*s for k in (0.0, 0.002, 0.006, 0.012) for s in (1,)]
X = sorted(set(X+[s*(W/2-e) for e in E_ for s in (-1, 1)])); Y = sorted(set(Y+[s*(D/2-e) for e in E_ for s in (-1, 1)]))
me = bpy.data.meshes.new('rug'); vs = [(x, y, height(x, y)) for y in Y for x in X]; n = len(X)
fs = [(j*n+i, j*n+i+1, (j+1)*n+i+1, (j+1)*n+i) for j in range(len(Y)-1) for i in range(n-1)]
me.from_pydata(vs, [], fs); o = obj('rug', me, 'rug@#d3c8b3'); me.materials.append(mat('rug@#7d8579')); me.materials.append(mat('rug@#a8765a'))
for p in me.polygons:
    k = W/2-abs(p.center.x); p.material_index = 1 if (0.16 < k < 0.185 or 0.225 < k < 0.25) else 0
box_uv(o); smooth(o, 80); parts = [o]
for s in (-1, 1):
    y = -D/2+0.012
    while y < D/2-0.008:
        l = random.uniform(0.042, 0.058); a = random.uniform(-0.35, 0.35); x0 = s*(W/2-0.003)
        pts = [(x0, y, 0.006), (x0+s*l*.3, y+math.sin(a)*l*.2, 0.0055), (x0+s*l*.7, y+math.sin(a)*l*.6, 0.0035), (x0+s*l, y+math.sin(a)*l, 0.003)]
        parts.append(tube('f', pts, 0.0021, 'rug@#d3c8b3', 5)); y += 0.0135
o = join('rug', parts); bake_shade(o, 0.05, 16, floor=False); export(out)
