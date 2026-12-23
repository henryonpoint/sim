"""One gathered linen panel, 2.36 m drop, hung from rings. usage: curtain.py OUT width seed"""
import sys, os; sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from kit import *
out, width, seed = sys.argv[1], float(sys.argv[2]), int(sys.argv[3]); reset(); random.seed(seed)
H = 2.36; folds = round(width/0.092); nx, nz = folds*14, 46
ph = [random.uniform(-.5, .5) for _ in range(folds+2)]; amp = [random.uniform(.75, 1.2) for _ in range(folds+2)]
vs, uvs = [], []
for j in range(nz+1):
    t = j/nz; z = H*(1-t); L = 0; prev = None
    spread = 1+0.10*t*t; fall = min(1, t/0.12)
    for i in range(nx+1):
        u = i/nx*folds; k = int(u); f = u-k
        a = amp[k]*(1-f)+amp[k+1]*f; p = ph[k]*(1-f)+ph[k+1]*f
        w = 2*math.pi*(u+0.22*p*fall*math.sin(2.2*t+k))
        depth = (0.017+0.017*fall)*a*(1+0.35*noise.noise(Vector((u*.5, t*1.7, seed))))
        x = (i/nx-.5)*width*spread+0.010*math.sin(2*w)*a+0.03*t*noise.noise(Vector((u*.3, 3, seed)))
        y = depth*math.cos(w)+0.028*t*noise.noise(Vector((u*.25, t*1.2, seed+9)))
        zz = z-0.006*(1-math.cos(w))*(1-fall)+(0.004*noise.noise(Vector((u, 0, seed))) if j == nz else 0)
        q = Vector((x, y, zz)); L += (q-prev).length if prev else 0; prev = q; vs.append(q); uvs.append((L, H*(1-t)))
n = nx+1; fs = [(j*n+i, (j+1)*n+i, (j+1)*n+i+1, j*n+i+1) for j in range(nz) for i in range(nx)]
me = bpy.data.meshes.new('c'); me.from_pydata(vs, [], fs); uv = me.uv_layers.new(name='UVMap')
for p in me.polygons:
    for li in p.loop_indices: uv.data[li].uv = uvs[me.loops[li].vertex_index]
o = obj('curtain', me, 'curtain@#ece6d9'); smooth(o, 85); parts = [o]
# Rings sit on a rod whose center is 4 cm above the cloth.
for k in range(folds//2+1):
    x = -width/2+width*k/(folds//2)
    parts.append(tube('ring', [(x, 0.0205*math.cos(a), H+0.036+0.0205*math.sin(a)) for a in [2*math.pi*i/20 for i in range(20)]], 0.0018, 'brass@#8f7447', 6, True))
o = join('curtain', parts); bake_shade(o, 0.12, 32, floor=False); export(out)
