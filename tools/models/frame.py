"""Picture frame with a mat board; the print sits on material 'art'. usage: frame.py OUT width height"""
import sys, os; sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from kit import *
out, W, H = sys.argv[1], float(sys.argv[2]), float(sys.argv[3]); reset(); parts = []
f, dp = 0.018, 0.026; M = 0.075; m = 'oak-solid@#d9bd94'
# Mitered moldings: each side is a prism cut at 45 degrees. Wall is at y = 0, front faces -Y.
def side(a, b, inn_a, inn_b, along):
    vs = [Vector((p[0], y, p[1])) for y in (-0.002, -dp) for p in (a, b, inn_b, inn_a)]
    me = bpy.data.meshes.new('s'); me.from_pydata(vs, [], [(0,1,2,3), (7,6,5,4), (0,4,5,1), (1,5,6,2), (2,6,7,3), (3,7,4,0)]); o = obj('s', me, m)
    bm = bmesh.new(); bm.from_mesh(me); bmesh.ops.recalc_face_normals(bm, faces=bm.faces); bmesh.ops.bevel(bm, geom=bm.edges[:], offset=0.0013, segments=2, affect='EDGES'); bm.to_mesh(me); bm.free(); box_uv(o, along); smooth(o); parts.append(o)
w, h = W/2, H/2; o4 = [(-w,-h), (w,-h), (w,h), (-w,h)]; i4 = [(-w+f,-h+f), (w-f,-h+f), (w-f,h-f), (-w+f,h-f)]
for k in range(4): side(o4[k], o4[(k+1)%4], i4[k], i4[(k+1)%4], 0 if k%2 == 0 else 2)
def sheet(x, z, y, name, uv01):
    me = bpy.data.meshes.new(name); me.from_pydata([(-x,y,-z), (x,y,-z), (x,y,z), (-x,y,z)], [], [(0,1,2,3)]); u = me.uv_layers.new(name='UVMap')
    for i, c in enumerate([(0,0), (1,0), (1,1), (0,1)]): u.data[i].uv = c if uv01 else (c[0]*2*x, c[1]*2*z)
    parts.append(obj(name, me, name))
# Mat board with a beveled window.
x0, z0, x1, z1 = w-f, h-f, w-f-M, h-f-M*1.15; y = -0.012
def ring(xa, za, ya, xb, zb, yb):
    A = [(-xa,ya,-za), (xa,ya,-za), (xa,ya,za), (-xa,ya,za)]; B = [(-xb,yb,-zb), (xb,yb,-zb), (xb,yb,zb), (-xb,yb,zb)]
    me = bpy.data.meshes.new('mat'); me.from_pydata(A+B, [], [(k, (k+1)%4, 4+(k+1)%4, 4+k) for k in range(4)]); o = obj('mat', me, 'plastic@#f1ede3'); o.data.uv_layers.new(name='UVMap'); parts.append(o)
ring(x0, z0, y, x1, z1, y); ring(x1, z1, y, x1-0.0014, z1-0.0014, y+0.0014); sheet(x1-0.0014, z1-0.0014, y+0.0015, 'art', True)
o = join('frame', parts); bake_shade(o, 0.05, 24, floor=False); export(out)
