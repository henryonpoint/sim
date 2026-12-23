"""Grows a tree toward the light (space colonization), then hangs leaf sprays on its twigs.
usage: tree.py OUT.glb oak|myrtle SEED [far]   'far' makes the light version for distance."""
import sys, os; sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from kit import *
import numpy as np
out, kind, seed = sys.argv[1], sys.argv[2], int(sys.argv[3]); far = len(sys.argv) > 4; reset(); rng = np.random.default_rng(seed); random.seed(seed)
S = {'oak': dict(trunk=2.1, R=(5.2, 5.0, 3.0), cz=5.1, pts=1500, step=.24, infl=1.9, kill=.55, tip=.011, exp=2.35, stems=1, card=.44, per=4.2, droop=.25, lean=.35),
     'myrtle': dict(trunk=1.0, R=(1.7, 1.7, 1.75), cz=3.35, pts=700, step=.14, infl=1.0, kill=.3, tip=.007, exp=2.3, stems=4, card=.36, per=2.0, droop=.05, lean=.12)}[kind]
# Attraction points fill the crown, denser near its skin where leaves live; lumps keep it from being a ball.
pts = []
while len(pts) < S['pts']:
    p = rng.normal(size=3); p /= np.linalg.norm(p); r = rng.uniform(.25, 1)**(1/2.2)
    lump = 1+.32*noise.noise(Vector(p*1.7+seed))+.14*noise.noise(Vector(p*4.1+seed*2)); q = p*r*lump*np.array(S['R'])
    if q[2] < -S['R'][2]*.52: continue
    q[2] += S['cz']; pts.append(q)
pts = np.array(pts); nodes, parent = [], []
for k in range(S['stems']):
    a = 2*math.pi*k/S['stems']+.4; base = np.array([.13*math.cos(a), .13*math.sin(a), -0.05])*(1 if S['stems'] > 1 else 0)+np.array([0, 0, -.08]); d = np.array([math.cos(a)*S['lean']*.8, math.sin(a)*S['lean']*.8, 1.0]) if S['stems'] > 1 else np.array([S['lean']*.25, .05, 1.0]); d /= np.linalg.norm(d); prev = -1; p = base
    for i in range(int(S['trunk']/S['step'])+1): nodes.append(p.copy()); parent.append(prev); prev = len(nodes)-1; w = np.array([noise.noise(Vector((i*.35, seed, k*3))), noise.noise(Vector((i*.35, seed+7, k*3))), 0])*.25; q = d+w; p = p+q/np.linalg.norm(q)*S['step']
alive = np.ones(len(pts), bool)
for it in range(260):
    N = np.array(nodes); A = pts[alive]
    if not len(A): break
    D = np.linalg.norm(A[:, None]-N[None], axis=2); near = D.argmin(1); dn = D[np.arange(len(A)), near]; ok = dn < (S['infl'] if it > 12 else 9)
    if not ok.any(): break
    grown = False
    for n in np.unique(near[ok]):
        v = A[ok & (near == n)]-N[n]; v = (v/np.linalg.norm(v, axis=1)[:, None]).sum(0); v /= np.linalg.norm(v)+1e-9
        v += rng.normal(size=3)*.18; pr = parent[n]
        if pr >= 0: t = N[n]-N[pr]; v = v+.55*t/np.linalg.norm(t)
        v[2] -= S['droop']*.25*max(0, np.hypot(*N[n][:2])/S['R'][0]-.4); v /= np.linalg.norm(v); q = N[n]+v*S['step']
        if np.min(np.linalg.norm(N-q, axis=1)) > S['step']*.45: nodes.append(q); parent.append(int(n)); grown = True
    N = np.array(nodes); idx = np.where(alive)[0]; D = np.linalg.norm(pts[idx][:, None]-N[None], axis=2).min(1); alive[idx[D < S['kill']]] = False
    if not grown: break
N = np.array(nodes); n = len(N); kids = [[] for _ in range(n)]
for i, p in enumerate(parent):
    if p >= 0: kids[p].append(i)
rad = np.zeros(n)
for i in reversed(range(n)): rad[i] = S['tip'] if not kids[i] else sum(rad[k]**S['exp'] for k in kids[i])**(1/S['exp'])
# Smooth the path a little, then flare the base into roots.
for _ in range(2):
    M = N.copy()
    for i in range(n):
        if parent[i] >= 0 and kids[i]: k = max(kids[i], key=lambda q: rad[q]); M[i] = .5*N[i]+.25*N[parent[i]]+.25*N[k]
    N = M
heads = [i for i in range(n) if parent[i] < 0]; chains = []
def walk(start, lead):
    c = ([lead] if lead is not None else [])+[start]
    while kids[c[-1]]:
        ks = sorted(kids[c[-1]], key=lambda q: -rad[q])
        for o in ks[1:]: stack.append((o, c[-1]))
        c.append(ks[0])
    chains.append(c)
stack = [(h, None) for h in heads]
while stack: walk(*stack.pop())
vs, fs, uvs, cols = [], [], [], []
for c in chains:
    rs = [rad[i] for i in c]
    if c[0] in c[1:2]: continue
    if parent[c[1] if len(c) > 1 else c[0]] == c[0] and c[0] not in heads: rs[0] = min(rs[0], rs[1]*1.25)
    if far and max(rs) < .035: continue
    seg = max(5, min(14, int(6+rs[0]*36))) if not far else 5; b0 = len(vs); L = 0; nrm = None
    for j, i in enumerate(c):
        p = Vector(N[i]); a = Vector(N[c[max(0, j-1)]]); z = Vector(N[c[min(len(c)-1, j+1)]]); d = (z-a).normalized() if (z-a).length > 1e-6 else Vector((0, 0, 1))
        nrm = (Vector((1, 0, 0)) if nrm is None else nrm); nrm = (nrm-d*nrm.dot(d)).normalized(); bi = d.cross(nrm)
        if j: L += (p-Vector(N[c[j-1]])).length
        for k in range(seg+1):
            t = 2*math.pi*k/seg; r = rs[j]
            if c[0] in heads and p.z < .8: r *= 1+(.55*math.exp(-max(p.z, 0)*4.2))*(1+.45*math.sin(t*4+seed)); 
            r *= 1+.07*noise.noise(Vector((math.cos(t)*1.5, math.sin(t)*1.5, L*1.4)))
            vs.append(p+(nrm*math.cos(t)+bi*math.sin(t))*r); uvs.append((k/seg*max(1, round(2*math.pi*rs[0]/.6))*.6, L)); cols.append((1, 1, 1, .55+.45*min(1, max(0, p.z)/.5)))
    for j in range(len(c)-1):
        for k in range(seg): q = b0+j*(seg+1)+k; fs.append((q, q+1, q+seg+2, q+seg+1))
def mesh(name, vs, fs, uvs, cols, m, normals=None):
    me = bpy.data.meshes.new(name); me.from_pydata([tuple(v) for v in vs], [], fs); u = me.uv_layers.new(name='UVMap')
    li = np.empty(len(me.loops), int); me.loops.foreach_get('vertex_index', li); u.data.foreach_set('uv', np.array(uvs)[li].ravel())
    ca = me.color_attributes.new('Color', 'FLOAT_COLOR', 'POINT'); ca.data.foreach_set('color', np.array(cols, dtype=float).ravel()); me.color_attributes.active_color = ca
    me.polygons.foreach_set('use_smooth', [True]*len(me.polygons)); o = obj(name, me, m)
    if normals is not None: me.normals_split_custom_set_from_vertices([tuple(q) for q in normals])
    return o
mesh('wood', vs, fs, uvs, cols, 'bark')
# Leaf sprays on thin wood, facing up and out, shaded as one soft crown instead of thousands of flat cards.
thin = [i for i in range(n) if rad[i] < S['tip']*2.1 and N[i][2] > 1.2]; ctr = np.array([0, 0, S['cz']-S['R'][2]*.35]); vs, fs, uvs, cols, nor = [], [], [], [], []
per = S['per']*(0.5 if far else 1); size = S['card']*(1.35 if far else 1)
for i in thin:
    for _ in range(int(per)+(random.random() < per % 1)):
        d = N[i]-N[parent[i]]; d /= np.linalg.norm(d)+1e-9; v = d*.7+rng.normal(size=3)*.55; v[2] += .1-S['droop']*.3; v /= np.linalg.norm(v); outw = N[i]-ctr; outw /= np.linalg.norm(outw)
        up = np.array([0, 0, 1.0])*.8+outw*.6+rng.normal(size=3)*.45; side = np.cross(up, v); side /= np.linalg.norm(side)+1e-9; face = np.cross(v, side); s = size*random.uniform(.75, 1.2); o0 = N[i]-v*s*.08; b = len(vs)
        depth = min(1, np.linalg.norm((N[i]-np.array([0, 0, S['cz']]))/np.array(S['R']))); shade = .42+.58*depth**1.6; hue = random.uniform(.84, 1.14)
        for a, bend in ((0, 0), (.5, .06), (1, -.05)):
            for c in (-.5, .5):
                p = o0+v*s*a+side*s*c+face*s*bend; vs.append(p); uvs.append((a, c+.5)); m = p-ctr; m /= np.linalg.norm(m); q = m*.75+face*.35+np.array([0, 0, .25]); nor.append(q/np.linalg.norm(q)); cols.append((hue, hue, hue*random.uniform(.9, 1.05), shade))
        fs += [(b, b+2, b+3, b+1), (b+2, b+4, b+5, b+3)]
mesh('leaves', vs, fs, uvs, cols, 'leaves-'+kind, nor)
print('TREE', kind, n, 'nodes', len(thin), 'twigs', 'height', round(float(N[:, 2].max()), 1)); export(out)
