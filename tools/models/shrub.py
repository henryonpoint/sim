"""A clipped but living evergreen shrub, about 0.9 m. usage: shrub.py OUT.glb SEED"""
import sys, os; sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from kit import *
import numpy as np
out, seed = sys.argv[1], int(sys.argv[2]); reset(); rng = np.random.default_rng(seed); random.seed(seed)
vs, fs, uvs, cols, nor = [], [], [], [], []; R = np.array([.5, .5, .46]); c0 = np.array([0, 0, .42])
for i in range(620):
    d = rng.normal(size=3); d /= np.linalg.norm(d)
    if d[2] < -.75: continue
    k = rng.uniform(.62, 1)**.5; lump = 1+.16*noise.noise(Vector(d*2.2+seed)); p = c0+d*R*k*lump
    if p[2] < .03: continue
    v = d*.8+np.array([0, 0, .55])+rng.normal(size=3)*.5; v /= np.linalg.norm(v); s = random.uniform(.17, .27)
    up = d+rng.normal(size=3)*.55; side = np.cross(up, v); side /= np.linalg.norm(side); face = np.cross(v, side); o0 = p-v*s*.6; b = len(vs); hue = random.uniform(.85, 1.15); sh = .3+.7*((k-.62**.5)/(1-.62**.5))*min(1, .45+p[2])
    for a, bend in ((0, 0), (.5, .06), (1, -.04)):
        for q in (-.5, .5):
            vs.append(o0+v*s*a+side*s*q+face*s*bend); uvs.append((a, q+.5)); m = d*.8+face*.3+np.array([0, 0, .2]); nor.append(m/np.linalg.norm(m)); cols.append((hue, hue, hue, sh))
    fs += [(b, b+2, b+3, b+1), (b+2, b+4, b+5, b+3)]
me = bpy.data.meshes.new('leaves'); me.from_pydata([tuple(v) for v in vs], [], fs); u = me.uv_layers.new(name='UVMap'); li = np.empty(len(me.loops), int); me.loops.foreach_get('vertex_index', li); u.data.foreach_set('uv', np.array(uvs)[li].ravel())
ca = me.color_attributes.new('Color', 'FLOAT_COLOR', 'POINT'); ca.data.foreach_set('color', np.array(cols, dtype=float).ravel()); me.color_attributes.active_color = ca; me.polygons.foreach_set('use_smooth', [True]*len(me.polygons)); o = obj('leaves', me, 'leaves-holly'); me.normals_split_custom_set_from_vertices([tuple(q) for q in nor])
export(out)
