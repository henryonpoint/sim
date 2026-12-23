"""Builds the game's people from the CC0 MakeHuman base mesh: bodies, clothes, shoes and hair as separate parts on one skeleton.
usage: python3 build.py MAKEHUMAN_DATA_FOLDER OUT.json   then: node pack.mjs OUT.json"""
import json, sys, os, numpy as np
D, OUT = sys.argv[1] + '/', sys.argv[2]
rng = np.random.default_rng(3)
g = None; V = []; F = {}
for l in open(D + '3dobjs/base.obj'):
    if l[:2] == 'v ': V.append([float(x) for x in l.split()[1:4]])
    elif l[:2] == 'g ': g = l.split()[1]; F.setdefault(g, [])
    elif l[:2] == 'f ': F[g].append([int(p.split('/')[0]) - 1 for p in l.split()[1:]])
BASE = np.array(V)
SKEL = json.load(open(D + 'rigs/default.mhskel'))
W = json.load(open(D + 'rigs/default_weights.mhw'))['weights']

def target(name):
    out = np.zeros_like(BASE)
    for l in open(D + 'targets/' + name + '.target'):
        if l[0] not in '#\n':
            p = l.split(); out[int(p[0])] = [float(x) for x in p[1:4]]
    return out

JOINTS = ['hips', 'torso', 'chest', 'neck', 'head', 'arm0', 'fore0', 'hand0', 'arm1', 'fore1', 'hand1', 'thigh0', 'shin0', 'foot0', 'thigh1', 'shin1', 'foot1', 'eyes', 'mouth']
J = {n: i for i, n in enumerate(JOINTS)}
def joint_of(b):
    s = '0' if b.endswith('.L') else '1'  # turned to face -Z, their left is at -x
    if b.startswith(('root', 'pelvis', 'spine05')): return 'hips'
    if b.startswith(('spine04', 'spine03')): return 'torso'
    if b.startswith(('spine', 'breast', 'clavicle', 'shoulder')): return 'chest'
    if b.startswith('neck'): return 'neck'
    if b.startswith('upperarm'): return 'arm' + s
    if b.startswith('lowerarm'): return 'fore' + s
    if b.startswith(('wrist', 'metacarpal', 'finger')): return 'hand' + s
    if b.startswith('upperleg'): return 'thigh' + s
    if b.startswith('lowerleg'): return 'shin' + s
    if b.startswith(('foot', 'toe')): return 'foot' + s
    return 'head'
WT = np.zeros((len(BASE), len(JOINTS)))
for b, ws in W.items():
    for i, w in ws: WT[i, J[joint_of(b)]] += w
WT[WT.sum(1) == 0, J['head']] = 1
WT /= WT.sum(1, keepdims=True)

# ---------- mesh helpers
def tris(faces): return np.array([t for f in faces for t in ([f[0], f[1], f[2]], [f[0], f[2], f[3]])[:len(f) - 2]])
def normals(v, t):
    n = np.zeros_like(v); c = np.cross(v[t[:, 1]] - v[t[:, 0]], v[t[:, 2]] - v[t[:, 0]])
    for k in range(3): np.add.at(n, t[:, k], c)
    return n / np.maximum(np.linalg.norm(n, axis=1, keepdims=True), 1e-12)
def edges(t):
    e = np.sort(np.concatenate([t[:, [0, 1]], t[:, [1, 2]], t[:, [2, 0]]]), axis=1); return np.unique(e, axis=0, return_counts=True)
def smooth(v, t, n, k=0.5, lock=None):
    e, _ = edges(t); deg = np.zeros(len(v)); np.add.at(deg, e.ravel(), 1); v = v.copy()
    for _ in range(n):
        s = np.zeros_like(v); np.add.at(s, e[:, 0], v[e[:, 1]]); np.add.at(s, e[:, 1], v[e[:, 0]])
        m = v + (s / np.maximum(deg, 1)[:, None] - v) * k
        v = m if lock is None else np.where(lock[:, None], v, m)
    return v
class Mesh:
    """v positions, t triangles, w joint weights, c slot, s shade"""
    def __init__(m, v, t, w, slot, shade=None):
        m.v, m.t, m.w = v, t, w; m.c = np.full(len(v), slot) if np.isscalar(slot) else slot; m.s = np.ones(len(v)) if shade is None else shade; m.k = np.zeros(len(v)); m.b = None
    def keep(m, k): m.k = k; return m
    def pick(m, keep):
        t = m.t[keep]; u, inv = np.unique(t, return_inverse=True); return Mesh(m.v[u], inv.reshape(-1, 3), m.w[u], m.c[u], m.s[u])
    def clip(m, f):
        """Keeps the side where f >= 0, cutting triangles cleanly."""
        v, w, c, s = [list(x) for x in (m.v, m.w, m.c, m.s)]; made = {}; out = []
        def cut(a, b):
            k = (min(a, b), max(a, b))
            if k not in made:
                q = f[a] / (f[a] - f[b]); made[k] = len(v); v.append(m.v[a] + (m.v[b] - m.v[a]) * q); w.append(m.w[a] + (m.w[b] - m.w[a]) * q); c.append(m.c[a]); s.append(m.s[a])
            return made[k]
        for tr in m.t:
            i = [f[x] >= 0 for x in tr]
            if all(i): out.append(tr); continue
            if not any(i): continue
            poly = []
            for k in range(3):
                a, b = tr[k], tr[(k + 1) % 3]
                if i[k]: poly.append(a)
                if i[k] != i[(k + 1) % 3]: poly.append(cut(a, b))
            for k in range(1, len(poly) - 1): out.append([poly[0], poly[k], poly[k + 1]])
        # Slivers left by the cut are pulled together, so the edge stays even.
        v = np.array(v); out = np.array(out); to = np.arange(len(v)); new = set(range(len(m.v), len(v)))
        for (a, b), k in made.items():
            for q in (a, b):
                if f[q] >= 0 and to[q] == q and np.linalg.norm(v[q] - v[k]) < 0.0035: to[q] = k; break
        out = to[to[out]]; ok = (out[:, 0] != out[:, 1]) & (out[:, 1] != out[:, 2]) & (out[:, 0] != out[:, 2])
        return Mesh(v, out[ok], np.array(w), np.array(c), np.array(s)).pick(np.ones(ok.sum(), bool))
    def weld(m):
        """Joins points that lie on each other; colors keep apart by triangle, so a seam keeps both of its colors."""
        key = {}; to = np.array([key.setdefault((tuple(np.round(p, 6)), int(c)), i) for i, (p, c) in enumerate(zip(m.v, m.c))]); return Mesh(m.v, to[m.t], m.w, m.c, m.s).pick(np.ones(len(m.t), bool))
    def split(m):
        e, _ = edges(m.t); at = {tuple(x): len(m.v) + i for i, x in enumerate(e)}; k = lambda a, b: at[(min(a, b), max(a, b))]
        mid = lambda x: np.concatenate([x, (x[e[:, 0]] + x[e[:, 1]]) / 2])
        t = [q for a, b, c in m.t for ab, bc, ca in [(k(a, b), k(b, c), k(c, a))] for q in ([a, ab, ca], [ab, b, bc], [ca, bc, c], [ab, bc, ca])]
        c = np.concatenate([m.c, m.c[e[:, 0]]]); return Mesh(mid(m.v), np.array(t), mid(m.w), c, mid(m.s))
    def hem(m, depth=0.006, up=0.012, dark=0.55):
        """Gives open edges a thickness by folding them inward."""
        d = {}
        for a, b in np.concatenate([m.t[:, [0, 1]], m.t[:, [1, 2]], m.t[:, [2, 0]]]): d[(a, b)] = 1
        P_ = [tuple(np.round(p, 6)) for p in m.v]; D_ = {(P_[a], P_[b]) for a, b in d}; rim = [(a, b) for a, b in d if (P_[b], P_[a]) not in D_]
        n = normals(m.v, m.t); ids = sorted({a for e in rim for a in e}); near = {i: [] for i in ids}
        for tr in m.t:
            for a in tr:
                if a in near: near[a].append(m.v[tr].mean(0))
        new = {}; old = {}; v = list(m.v); w = list(m.w); c = list(m.c); s = list(m.s)
        link = {i: [] for i in ids}
        for a, b in rim: link[a].append(b); link[b].append(a)
        inw = {i: np.mean(near[i], 0) - m.v[i] for i in ids}; inw = {i: q / (np.linalg.norm(q) + 1e-9) for i, q in inw.items()}
        for _ in range(8): inw = {i: (inw[i] + sum(inw[q] for q in link[i])) / (1 + len(link[i])) for i in ids}
        for i in ids:
            inward = inw[i] / (np.linalg.norm(inw[i]) + 1e-9)
            old[i] = len(v); v.append(m.v[i]); w.append(m.w[i]); c.append(m.c[i]); s.append(0.8)
            new[i] = len(v); v.append(m.v[i] - n[i] * depth + inward * up); w.append(m.w[i]); c.append(m.c[i]); s.append(dark)
        t = list(m.t)
        for a, b in rim: t += [[old[b], old[a], new[a]], [old[b], new[a], new[b]]]
        r = Mesh(np.array(v), np.array(t), np.array(w), np.array(c), np.array(s)); r.k = np.zeros(len(v)); r.k[ids] = 1; r.k[len(m.v):] = 2; return r
    def band(m, f, slot):
        """Colors the side where f >= 0, with a clean line between."""
        a, b = m.clip(-f), m.clip(f); b.c[:] = slot; return join(a, b)
    def cap(m, n=4):
        i = np.argsort(-m.w, 1)[:, :n]; w = np.take_along_axis(m.w, i, 1); return i, w / w.sum(1, keepdims=True)
def join(*ms):
    o = np.cumsum([0] + [len(m.v) for m in ms]); return Mesh(*[np.concatenate(x) for x in ([m.v for m in ms], [m.t + k for m, k in zip(ms, o)], [m.w for m in ms])], np.concatenate([m.c for m in ms]), np.concatenate([m.s for m in ms])).keep(np.concatenate([m.k for m in ms]))
def on(name, n): w = np.zeros((n, len(JOINTS))); w[:, J[name]] = 1; return w

SLOT = {n: i for i, n in enumerate(['skin', 'lips', 'top', 'legs', 'shoes', 'sole', 'hair', 'white', 'iris', 'pupil', 'glint', 'trim', 'mouth', 'tongue'])}

# ---------- implicit surfaces, for hair
def tubes(paths, cell, blend, pad=0.03, extra=None):
    """paths: list of (points Nx3, radii N). Returns the skin of their smooth union."""
    P = np.concatenate([p for p, _ in paths]); lo, hi = P.min(0) - pad, P.max(0) + pad; n = np.ceil((hi - lo) / cell).astype(int) + 1
    f = np.full(n, 0.05); ax = [lo[k] + np.arange(n[k]) * cell for k in range(3)]
    for p, r in paths:
        d = np.full(n, 0.05); R = r.max() + 0.02
        a, b = np.maximum(((p.min(0) - R - lo) / cell).astype(int), 0), np.minimum(((p.max(0) + R - lo) / cell).astype(int) + 2, n)
        sl = tuple(slice(a[k], b[k]) for k in range(3)); G = np.stack(np.meshgrid(*[ax[k][sl[k]] for k in range(3)], indexing='ij'), -1); q = np.full(G.shape[:3], 9.0)
        for i in range(len(p) - 1):
            e = p[i + 1] - p[i]; h = np.clip(((G - p[i]) @ e) / max(e @ e, 1e-12), 0, 1); q = np.minimum(q, np.linalg.norm(G - p[i] - h[..., None] * e, axis=-1) - (r[i] + (r[i + 1] - r[i]) * h))
        o = f[sl]; h = np.maximum(0, 1 - np.abs(q - o) / blend); f[sl] = np.minimum(q, o) - h * h * blend * 0.25
    if extra is not None: f = extra(f, np.stack(np.meshgrid(*ax, indexing='ij'), -1))
    return nets(f, lo, cell)
def nets(f, lo, cell):
    s = f < 0; n = np.array(f.shape); C = [(i, j, k) for i in (0, 1) for j in (0, 1) for k in (0, 1)]
    c = np.stack([f[i:n[0] - 1 + i, j:n[1] - 1 + j, k:n[2] - 1 + k] for i, j, k in C], -1); ins = c < 0; act = ins.any(-1) & ~ins.all(-1)
    c = c[act]; idx = np.argwhere(act); acc = np.zeros((len(c), 3)); cnt = np.zeros(len(c))
    for a in range(8):
        for b in range(a + 1, 8):
            if sum(x != y for x, y in zip(C[a], C[b])) != 1: continue
            m = (c[:, a] < 0) != (c[:, b] < 0); q = c[m, a] / (c[m, a] - c[m, b]); acc[m] += np.array(C[a]) + (np.array(C[b]) - np.array(C[a])) * q[:, None]; cnt[m] += 1
    v = lo + (idx + acc / cnt[:, None]) * cell; at = np.full(act.shape, -1); at[act] = np.arange(len(v)); t = []
    for ax in range(3):
        u, w = (ax + 1) % 3, (ax + 2) % 3; a = np.moveaxis(s, ax, 0); chg = np.argwhere(np.moveaxis(a[:-1] != a[1:], 0, ax))
        for p in chg:
            if p[u] == 0 or p[w] == 0 or p[u] >= n[u] - 1 or p[w] >= n[w] - 1: continue
            q = [];
            for du, dw in ((1, 1), (0, 1), (0, 0), (1, 0)): z = p.copy(); z[u] -= du; z[w] -= dw; q.append(at[tuple(z)])
            if not s[tuple(p)]: q = q[::-1]
            t += [[q[0], q[1], q[2]], [q[0], q[2], q[3]]]
    return v, np.array(t)

# ---------- one person
def person(name, spec):
    v = BASE.copy()
    for n, k in spec['targets'].items(): v += target(n) * k
    LV = {}  # joints
    def turn(p): return np.stack([-p[..., 0], p[..., 1], -p[..., 2]], -1) * 0.1
    v = turn(v)
    joint = lambda b, end='head': v[SKEL['joints'][SKEL['bones'][b][end]]].mean(0)
    bt = tris(F['body']); ground = v[np.unique(bt)][:, 1].min(); v[:, 1] -= ground
    # Fingers: together and gently curled, instead of spread like a mannequin's.
    for e in '.L', '.R':
        wrist = joint('wrist' + e); kn = [joint(f'finger{f}-1{e}') for f in (2, 3, 4, 5)]; across = kn[0] - kn[3]; across /= np.linalg.norm(across); reach_ = kn[1] - wrist; reach_ /= np.linalg.norm(reach_)
        palm = np.cross(reach_, across); palm /= np.linalg.norm(palm)
        thumb = joint('finger1-2' + e) - wrist
        if palm @ thumb < 0: palm = -palm
        axis = np.cross(reach_, palm)
        def rot(ax, a):
            K = np.array([[0, -ax[2], ax[1]], [ax[2], 0, -ax[0]], [-ax[1], ax[0], 0]]); return np.eye(3) + np.sin(a) * K + (1 - np.cos(a)) * K @ K
        moved = np.zeros_like(v); total = np.zeros(len(v))
        for f in (1, 2, 3, 4, 5):
            A = [(np.eye(3), np.zeros(3))]; prev = (np.eye(3), np.zeros(3))
            for sgm in (1, 2, 3):
                b = f'finger{f}-{sgm}{e}'; o = joint(b)
                if f == 1: R = rot(axis, 0.16) if sgm == 2 else np.eye(3)
                else:
                    R = rot(axis, (0.30, 0.42, 0.28)[sgm - 1] * (0.8 + 0.12 * f))
                    if sgm == 1:
                        d = joint(b, 'tail') - o; d -= palm * (d @ palm); d /= np.linalg.norm(d); ang = np.arctan2(np.cross(d, reach_) @ palm, d @ reach_); R = R @ rot(palm, ang * 0.75)
                M_ = prev[0] @ R; t_ = prev[0] @ (o - R @ o) + prev[1]; prev = (M_, t_)
                w_ = np.zeros(len(v))
                for i, q in W[b]: w_[i] = q
                moved += w_[:, None] * ((v @ M_.T) + t_ - v)
        v = v + moved; LV['palm' + e] = palm
    # A game's proportions: the head and hands a touch larger than life.
    neck = joint('neck03'); k = WT[:, J['head']] + WT[:, J['neck']] * np.clip((v[:, 1] - neck[1]) / 0.08, 0, 1); big = 1 + (spec['head'] - 1) * k
    v = np.where(k[:, None] > 0, neck + (v - neck) * big[:, None], v)
    scale = spec['height'] / v[np.unique(bt)][:, 1].max(); v *= scale
    mirror = lambda b: joint(b)
    S = {'0': '.L', '1': '.R'}
    hip = (joint('upperleg01.L') + joint('upperleg01.R')) / 2
    pos = {'hips': np.array([0, hip[1] + 0.03, joint('root')[2]]), 'torso': joint('spine04'), 'chest': joint('spine02'), 'neck': joint('neck01'), 'head': joint('head')}
    for i, e in S.items():
        pos.update({'arm' + i: joint('upperarm01' + e), 'fore' + i: joint('lowerarm01' + e), 'hand' + i: joint('wrist' + e), 'thigh' + i: joint('upperleg01' + e), 'shin' + i: joint('lowerleg01' + e), 'foot' + i: joint('foot' + e)})
        pos['tip' + i] = joint('finger3-1' + e); pos['palm' + i] = pos['hand' + i] + LV['palm' + e] * 0.1
    n = normals(v, bt); body = Mesh(v[:13380], bt, WT[:13380], SLOT['skin'])
    # ---- cut the body into what clothes leave bare
    along = lambda p, a, b: ((p - a) @ (b - a)) / ((b - a) @ (b - a))
    crotch = pos['thigh0'][1]; parts = {}; slope = lambda z: np.where(z < 0, z * 0.5, z * 0.12)
    is_ = lambda m, *js: m.w[:, [J[j] for j in js]].sum(1)
    P = body.v
    arm = np.zeros(len(P)); leg = np.zeros(len(P))
    for i in '01':
        side = (P[:, 0] * np.sign(pos['arm' + i][0]) > 0)
        a = along(P, pos['arm' + i], pos['fore' + i]); far = is_(body, 'fore' + i, 'hand' + i); arm = np.where(side & (is_(body, 'arm' + i, 'fore' + i, 'hand' + i) > 0.5), np.where(far > 0.5, 1 + along(P, pos['fore' + i], pos['hand' + i]), a), arm)
    parts['head'] = body.clip(np.where(arm > 0.02, -1.0, np.minimum(0.1 * scale - np.abs(P[:, 0]), P[:, 1] - (pos['neck'][1] - 0.022 + slope(P[:, 2] - pos['neck'][2])))))
    parts['arms'] = body.clip(arm - 0.525)
    parts['hands'] = body.clip(arm - 1.78)
    parts['legs'] = body.clip(np.where(arm > 0, -1.0, pos['thigh0'][1] - 0.16 - P[:, 1])).clip.__self__
    lg = parts['legs'] = parts['legs'].clip(parts['legs'].v[:, 1] - 0.05)
    parts['legs'] = lg.clip(pos['shin0'][1] + 0.095 - lg.v[:, 1])
    parts['shins'] = lg.clip(pos['shin0'][1] + 0.05 - lg.v[:, 1])
    # ---- clothes, from the fitted layer that comes with the body
    a0 = np.maximum(arm, 0); whole = is_(body, 'head', 'hand0', 'hand1') ; cloth = body.clip(np.where(arm > 1.97, -1.0, 1.0) * np.where(P[:, 1] > pos['neck'][1] + 0.05 * scale, -1.0, 1.0) * np.where(P[:, 1] < 0.06, -1.0, 1.0) * np.where((arm > 1.97) & (P[:, 1] < 0.06), -1.0, 1.0)); cloth.c[:] = SLOT['top']
    body_trunk = (arm <= 0) & (P[:, 1] > pos['thigh0'][1] + 0.02) & (P[:, 1] < pos['neck'][1] - 0.05); SOFT = smooth(smooth(P, bt, 10), bt, 70, 0.5, ~body_trunk); SN = normals(SOFT, bt)
    def dress(m, off, rounds, fold, seed):
        q = smooth(m.v, m.t, rounds); trunk = frac(m) < 0.0; trunk &= (m.v[:, 1] > pos['thigh0'][1] - 0.02) & (m.v[:, 1] < pos['neck'][1] - 0.06); near = lambda x: np.array([np.argmin(((SOFT - y) ** 2).sum(1)) for y in x])
        # Cloth spans hollows instead of following every curve: pulled tight, then held clear of the body, again and again.
        for turn_ in range(5): q = smooth(q, m.t, 14, 0.5, ~trunk) if turn_ else q; idx = near(q); gap = ((q - SOFT[idx]) * SN[idx]).sum(1); q = q + SN[idx] * np.maximum(0, off - gap)[:, None]; q = smooth(q, m.t, 2, 0.4)
        if m.c[0] == SLOT['top']:
            # Fabric hangs from the widest places; the body's finer shapes do not print through it.
            armY = pos['arm0'][1]; ax_ = pos['chest'][2] - 0.01; T = (frac(m) < 0) & (q[:, 1] < armY); th = np.arctan2(q[:, 0], q[:, 2] - ax_); ra = np.hypot(q[:, 0], q[:, 2] - ax_); y0 = crotch - 0.02; ny, nt = int((armY - y0) / 0.01) + 1, 72
            gi, gj = ((q[:, 1] - y0) / 0.01).astype(int).clip(0, ny - 1), ((th + np.pi) / (2 * np.pi) * nt).astype(int) % nt; S_, N_ = np.zeros((ny, nt)), np.zeros((ny, nt)); np.add.at(S_, (gi[T], gj[T]), ra[T]); np.add.at(N_, (gi[T], gj[T]), 1.0)
            def blur(g, sy, st):
                ky = np.exp(-0.5 * (np.arange(-3 * sy, 3 * sy + 1) / sy) ** 2); kt = np.exp(-0.5 * (np.arange(-3 * st, 3 * st + 1) / st) ** 2); g = np.pad(g, ((3 * sy, 3 * sy), (0, 0)), mode='edge'); g = np.apply_along_axis(lambda c_: np.convolve(c_, ky, 'valid'), 0, g); g = np.concatenate([g[:, -3 * st:], g, g[:, :3 * st]], 1); return np.apply_along_axis(lambda c_: np.convolve(c_, kt, 'valid'), 1, g)
            mean = blur(S_, 4, 4) / np.maximum(blur(N_, 4, 4), 1e-9); fine = blur(S_, 1, 1) / np.maximum(blur(N_, 1, 1), 1e-9); fall_ = mean.copy()
            for a_ in range(ny - 2, -1, -1): fall_[a_] = np.maximum(fall_[a_], fall_[a_ + 1] - spec['taper']) if y0 + a_ * 0.01 < armY - spec['from'] else fall_[a_]  # hangs down from above
            fall_ = np.minimum(blur(fall_, 3, 3), mean + np.where(y0 + np.arange(ny)[:, None] * 0.01 < armY - spec['from'] - 0.04, spec['drape'], min(spec['drape'], 0.02) if spec['from'] == 0 else 0.0)) + 0.003
            u_ = (q[:, 1] - y0) / 0.01 - 0.5; w_ = (th + np.pi) / (2 * np.pi) * nt - 0.5; ui, wi = np.floor(u_).astype(int), np.floor(w_).astype(int); fu, fw = u_ - ui, w_ - wi; at_ = lambda a_, b_: fall_[np.clip(a_, 0, ny - 1), b_ % nt]
            goal = (at_(ui, wi) * (1 - fu) + at_(ui + 1, wi) * fu) * (1 - fw) + (at_(ui, wi + 1) * (1 - fu) + at_(ui + 1, wi + 1) * fu) * fw
            b = np.clip((armY - 0.05 - q[:, 1]) / 0.07, 0, 1) * T; b = b * b * (3 - 2 * b); b = smooth(np.repeat(b[:, None], 3, 1), m.t, 3)[:, 0] * T
            k_ = 1 + (goal / np.maximum(ra, 1e-6) - 1) * b; q = np.stack([q[:, 0] * k_, q[:, 1], ax_ + (q[:, 2] - ax_) * k_], 1); q = smooth(q, m.t, 3, 0.4)
        nn = normals(q, m.t)
        x = q * np.array([1, 1.0, 1]); ph = seed
        wave = np.sin(x[:, 1] * 95 + np.sin(x[:, 0] * 31 + ph) * 2.1 + x[:, 2] * 24) * np.sin(x[:, 0] * 27 + x[:, 1] * 19 + ph * 2)
        q = q + nn * (wave * fold)[:, None]; return Mesh(q, m.t, m.w, m.c, 1 + np.clip(wave * fold / 0.004, -1, 1) * 0.10)
    def frac(m):
        a = np.full(len(m.v), -1.0)
        for i in '01':
            side = m.v[:, 0] * np.sign(pos['arm' + i][0]) > 0; far = m.w[:, J['fore' + i]] + m.w[:, J['hand' + i]]; on_ = side & (m.w[:, [J['arm' + i], J['fore' + i], J['hand' + i]]].sum(1) > 0.5)
            a = np.where(on_, np.where(far > 0.5, 1 + along(m.v, pos['fore' + i], pos['hand' + i]), along(m.v, pos['arm' + i], pos['fore' + i])), a)
        return a
    waist = crotch + 0.078 * scale
    bend = lambda m: sum(np.exp(-((m.v - pos[k]) ** 2).sum(1) / 0.007) for k in ('fore0', 'fore1', 'shin0', 'shin1'))
    # Neckline: a tilted ring round the base of the neck.
    ring = lambda m, drop: pos['neck'][1] + 0.016 - drop + slope(m.v[:, 2] - pos['neck'][2]) - m.v[:, 1]
    def top(kind):
        m = cloth; loose = {'tee': 0.012, 'sweater': 0.017, 'shirt': 0.012}[kind]; fall = np.clip((pos['chest'][1] - m.v[:, 1]) / 0.25, 0, 1)
        q = dress(m, loose + 0.015 * fall, 9 if kind != 'tee' else 7, 0.0016 + 0.0022 * bend(m) + 0.0008 * fall, {'tee': 1.0, 'sweater': 4.0, 'shirt': 2.5}[kind]); a = frac(m)
        q = q.clip(np.where(a > 0.05, 1.0, q.v[:, 1] - (crotch + (0.045 if kind != 'tee' else 0.035))))
        q = q.clip(ring(q, {'tee': 0.004, 'sweater': -0.004, 'shirt': 0.012}[kind])); a = frac(q)
        q = q.clip(({'tee': 0.56, 'sweater': 1.93, 'shirt': 1.9}[kind]) - a)
        # Ribbing at neck, cuffs and hem.
        drop = {'tee': 0.004, 'sweater': -0.004, 'shirt': 0.012}[kind]; q = q.band({'tee': 0.016, 'sweater': 0.026, 'shirt': 0.026}[kind] - ring(q, drop), SLOT['trim'])
        if kind == 'sweater': q = q.band(frac(q) - 1.72, SLOT['trim']); q = q.band(np.where(frac(q) > 0.05, -1.0, crotch + 0.088 - q.v[:, 1]), SLOT['trim'])
        return q.weld().hem(0.007, 0.034)
    def bottom(kind):
        m = Mesh(cloth.v, cloth.t, cloth.w, np.full(len(cloth.v), SLOT['legs'])); low = np.clip((crotch - m.v[:, 1]) / 0.5, 0, 1)
        q = dress(m, {'jeans': 0.006, 'shorts': 0.007}[kind] + 0.012 * low * spec.get('loose', 1), 6, 0.0012 + 0.003 * bend(m) + 0.0022 * np.clip((0.22 - m.v[:, 1]) / 0.12, 0, 1), 3.0)
        a = frac(m); q = q.clip(np.where(a > 0.0, -1.0, waist - q.v[:, 1])); q = q.clip(q.v[:, 1] - {'jeans': 0.075, 'shorts': pos['shin0'][1] + 0.07}[kind]); return q.hem(0.007, 0.014)
    for k in ('tee', 'sweater'): parts['top:' + k] = top(k)
    for k in ('jeans', 'shorts'): parts['legs:' + k] = bottom(k)
    # A skirt from the body's own skirt layer, joined to hips and thighs.
    st = tris(F['helper-skirt']); u, inv = np.unique(st, return_inverse=True); sk = Mesh(v[u], inv.reshape(-1, 3), WT[u], SLOT['legs']); y = np.clip((crotch - sk.v[:, 1]) / (crotch - pos['shin0'][1]), 0, 1); sk.w = on('hips', len(sk.v)) * (1 - y * 0.75)[:, None]
    sidew = np.clip(sk.v[:, 0] / 0.16 * np.sign(pos['thigh1'][0]) * 0.5 + 0.5, 0, 1); sk.w += on('thigh1', len(sk.v)) * (y * 0.75 * sidew)[:, None] + on('thigh0', len(sk.v)) * (y * 0.75 * (1 - sidew))[:, None]
    sk = sk.split(); sk.v = smooth(sk.v, sk.t, 3); c0 = np.array([0, 0, pos['hips'][2]]); ang = np.arctan2(sk.v[:, 0], sk.v[:, 2] - c0[2]); y = np.clip((waist - sk.v[:, 1]) / 0.45, 0, 1); out = sk.v - c0; out[:, 1] = 0; out /= np.linalg.norm(out, axis=1, keepdims=True); pleat = np.sin(ang * 11); sk.v += out * (0.001 + y * (0.04 + 0.014 * pleat))[:, None]; sk.s = 1 + 0.13 * pleat * y
    snug = np.clip(1 - y / 0.35, 0, 1)[:, None]; idx = np.array([np.argmin(((SOFT - q) ** 2).sum(1)) for q in sk.v]); sk.v = sk.v * (1 - snug) + (SOFT[idx] + SN[idx] * 0.007) * snug; sk.v = smooth(sk.v, sk.t, 2)
    sk = sk.clip(waist - 0.012 - sk.v[:, 1]); parts['legs:skirt'] = sk.clip(sk.v[:, 1] - (pos['shin0'][1] - 0.03)).hem(0.007, 0.014)
    # ---- shoes: the foot smoothed until it is a shoe, on a sole
    shoe = []
    for i in '01':
        f = body.clip(np.where(P[:, 0] * np.sign(pos['foot' + i][0]) > 0, 0.105 * scale - P[:, 1] + (P[:, 2] - pos['foot' + i][2]) * 0.12, -1.0)); f = f.pick(np.ones(len(f.t), bool)); q = smooth(f.v, f.t, 26, 0.6); nn = normals(q, f.t); toe = np.clip((pos['foot' + i][2] - 0.02 - q[:, 2]) / 0.1, 0, 1)
        q = q + nn * (0.0125 + 0.004 * toe)[:, None]; q[:, 1] = np.maximum(q[:, 1] + 0.012, 0.018); up = Mesh(q, f.t, f.w, SLOT['shoes'])
        up = up.clip(np.where(q[:, 1] > 0.0181, 1.0, 1.0)); up.w = up.w * 0 + on('foot' + i, len(up.v)); hi = np.clip((up.v[:, 1] - 0.075) / 0.05, 0, 1)[:, None]; up.w = up.w * (1 - hi * 0.4) + on('shin' + i, len(up.v)) * hi * 0.4
        pts = up.v[up.v[:, 1] < 0.045][:, [0, 2]]; mid = (pts.min(0) + pts.max(0)) / 2; A = np.linspace(0, 2 * np.pi, 40, endpoint=False); dirs = np.stack([np.cos(A), np.sin(A)], 1); L = (pts.max(0) - pts.min(0))[1]
        rad = []
        for d in dirs:
            rel = pts - mid; al = rel @ d; off = np.abs(rel @ np.array([-d[1], d[0]])); rad.append((al[off < 0.012]).max() if (off < 0.012).any() else al.max())
        rad = np.array(rad)
        for _ in range(3): rad = (np.roll(rad, 1) + rad * 2 + np.roll(rad, -1)) / 4
        rings = []
        for r, h in ((rad - 0.006, 0.0), (rad + 0.0015, 0.004), (rad + 0.0035, 0.022), (rad - 0.004, 0.03)): rings.append(np.stack([mid[0] + dirs[:, 0] * r, np.full(40, h), mid[1] + dirs[:, 1] * r], 1))
        sv = np.concatenate(rings + [[[mid[0], 0, mid[1]]]]); stt = []
        for a in range(3):
            for b in range(40): p, q_ = a * 40 + b, a * 40 + (b + 1) % 40; stt += [[p, p + 40, q_], [q_, p + 40, q_ + 40]]
        for b in range(40): stt.append([160, b, (b + 1) % 40])
        shoe += [up.hem(0.006, 0.012), Mesh(sv, np.array(stt), on('foot' + i, len(sv)), SLOT['sole'])]
    parts['shoes'] = join(*shoe)
    # ---- a drawn head, not a measured one: a round skull, full cheeks, a button nose
    k = spec['headsize']; C = pos['head'] + np.array([0, 0.082, -0.022]) * k; at = lambda x, y, z: C + np.array([x, y, z]) * k
    def egg(p, c_, r_): q = (p - c_) / r_; a_ = np.linalg.norm(q, axis=-1); b_ = np.linalg.norm(q / r_, axis=-1); return a_ * (a_ - 1) / np.maximum(b_, 1e-9)
    def melt(a_, b_, w_): h = np.maximum(0, 1 - np.abs(a_ - b_) / w_); return np.minimum(a_, b_) - h * h * w_ * 0.25
    jw, jy = spec['jaw']
    def skull_(p):
        d = egg(p, at(0, 0.022, 0.012), np.array([0.119, 0.112, 0.122]) * k); d = melt(d, egg(p, at(0, -0.045, -0.014), np.array([jw, jy, 0.099]) * k), 0.07 * k); return melt(d, egg(p, at(0, -0.098, -0.052), np.array([jw * 0.42, 0.026, 0.034]) * k), 0.045 * k)
    def headsdf(p):
        q = np.stack([np.abs(p[..., 0]), p[..., 1], p[..., 2]], -1); d = melt(skull_(p), egg(q, at(0.121, -0.016, 0.014), np.array([0.017, 0.03, 0.022]) * k), 0.012 * k)
        return melt(d, egg(p, at(0, -0.034, -0.119), np.array([spec['nose'], spec['nose'] * 0.86, 0.017]) * k), 0.016 * k)
    def grid(f, lo, hi, cell): n_ = np.ceil((hi - lo) / cell).astype(int) + 1; return nets(f(np.stack(np.meshgrid(*[lo[a_] + np.arange(n_[a_]) * cell for a_ in range(3)], indexing='ij'), -1)), lo, cell)
    hv, ht = grid(headsdf, at(-0.15, -0.14, -0.15), at(0.15, 0.15, 0.15), 0.0055); headmesh = Mesh(hv, ht, on('head', len(hv)), SLOT['skin']); rel = (hv - C) / k
    headmesh.b = np.exp(-(((np.abs(rel[:, 0]) - 0.066) / 0.026) ** 2 + ((rel[:, 1] + 0.05) / 0.02) ** 2)) * (rel[:, 2] < 0) * spec['blush'] + 0.35 * np.exp(-(((rel) - [0, -0.034, -0.13]) ** 2).sum(1) / 0.0004)
    neck_ = parts['head'].clip(C[1] - 0.05 * k - parts['head'].v[:, 1]); parts['head'] = join(neck_, headmesh); parts['head'].b = np.concatenate([np.zeros(len(neck_.v)), headmesh.b])
    def front(x, y, f=headsdf):
        """The surface point straight behind (x, y) on the face, in head units."""
        z = np.linspace(-0.16, 0, 400); q = np.stack([np.full(400, x), np.full(400, y), z], 1) * k + C; return at(x, y, z[np.argmax(f(q) < 0)])
    face = []
    def dome(cx, cy, rx, ry, bulge, slot, base=skull_, tilt=0.0, lift=0.0, joint_='eyes', n_=28, half=False, shade=1.0):
        """A soft disc lying on the face."""
        ex = []; tt_ = []
        for a_ in range(7):
            q = a_ / 6
            for b_ in range(n_):
                p_ = b_ / n_ * 2 * np.pi; x, y = np.cos(p_) * rx * q, np.sin(p_) * ry * q
                if half: y = min(y, ry * 0.12 * (1 - (x / rx) ** 2))
                x, y = x * np.cos(tilt) - y * np.sin(tilt), x * np.sin(tilt) + y * np.cos(tilt); ex.append(front(cx + x, cy + y, base) + np.array([0, 0, -(bulge * np.sqrt(max(0, 1 - q * q)) + lift)]) * k)
        for a_ in range(6):
            for b_ in range(n_): i_, j_ = a_ * n_ + b_, a_ * n_ + (b_ + 1) % n_; tt_ += [[i_, i_ + n_, j_], [j_, i_ + n_, j_ + n_]]
        m = Mesh(np.array(ex), np.array(tt_), on(joint_, len(ex)), SLOT[slot], np.full(len(ex), shade)); nn = np.cross(m.v[m.t[:, 1]] - m.v[m.t[:, 0]], m.v[m.t[:, 2]] - m.v[m.t[:, 0]]); fl = nn[:, 2] > 0; m.t[fl] = m.t[fl][:, ::-1]; return m
    def stroke(pts, r_, slot, joint_, lift=0.0, base=skull_, shade=1.0):
        path = np.array([front(x, y, base) + np.array([0, 0, -lift * k]) for x, y in pts]); bv, bt_ = tubes([(path, np.array(r_) * k)], 0.0017 * k, 0.002, 0.008); return Mesh(bv, bt_, on(joint_, len(bv)), SLOT[slot], np.full(len(bv), shade))
    ex_, ey_ = 0.0445, -0.003; er, eh = spec['eye']; pos['eyes'] = at(0, ey_, -0.11); pos['mouth'] = at(0, -0.072, -0.11)
    for sg in (-1, 1):
        cx = sg * ex_; look = cx - sg * 0.0035
        face += [dome(cx, ey_, er, eh, 0.0065, 'white', tilt=-sg * 0.06), dome(look, ey_ - 0.001, er * 0.72, er * 0.8, 0.0035, 'iris', lift=0.0052), dome(look, ey_ - 0.001, er * 0.43, er * 0.5, 0.002, 'pupil', lift=0.0082, n_=20),
                 dome(look - 0.006, ey_ + 0.0085, er * 0.2, er * 0.23, 0.001, 'glint', lift=0.0104, n_=14), dome(look + 0.0055, ey_ - 0.0085, er * 0.1, er * 0.11, 0.0008, 'glint', lift=0.0100, n_=10)]
        # The upper lid, a soft dark line; with a flick at the outer corner for lashes.
        A = np.linspace(0.12, np.pi - 0.12, 12); lid = [(cx + sg * np.cos(a_) * er * 1.04, ey_ + np.sin(a_) * eh * 1.03) for a_ in A]
        if spec['lashes']: lid = [(cx + sg * (er * 1.04 + 0.0075), ey_ + eh * 0.42)] + lid; face.append(stroke([(cx + sg * er * 0.86, ey_ + eh * 0.62), (cx + sg * (er + 0.0075), ey_ + eh * 0.86)], [0.0021, 0.0008], 'pupil', 'eyes', 0.003))
        face.append(stroke(lid, np.linspace(0.0012 if spec['lashes'] else 0.002, 0.0016, len(lid)) + 0.0016 * np.sin(np.linspace(0, np.pi, len(lid))), 'pupil', 'eyes', 0.003))
        t_ = np.linspace(-1, 1, 9); bw, bh = spec['brow']; face.append(stroke([(cx + sg * (q * 0.0235 + 0.002), ey_ + eh + 0.0165 + bh - 0.0065 * (q - 0.05) ** 2) for q in t_], bw * np.array([0.7, 0.95, 1, 1, 1, 0.92, 0.8, 0.62, 0.42]), 'hair', 'head', 0.0015, shade=0.82))
    # The smile, and an open mouth that only shows when they talk.
    w_, t_ = spec['smile'], np.linspace(-1, 1, 15); face.append(stroke([(q * w_, -0.0775 + 0.0165 * q * q) for q in t_], spec['lipsize'] * (0.42 + 0.58 * np.cos(t_ * np.pi / 2)), 'lips', 'head', 0.0002))
    for sg in (-1, 1): face.append(stroke([(sg * (w_ + 0.0012), -0.064), (sg * (w_ + 0.0038), -0.0565)], [0.0013, 0.0008], 'lips', 'head', 0.0, shade=0.9))
    face += [dome(0, -0.073, w_ * 0.8, 0.021, 0.001, 'mouth', joint_='mouth', half=True, lift=0.0035), dome(0, -0.0855, w_ * 0.42, 0.0075, 0.001, 'tongue', joint_='mouth', lift=0.0045, n_=16), dome(0, -0.0735, w_ * 0.6, 0.0042, 0.001, 'white', joint_='mouth', lift=0.0048, n_=16)]
    parts['face'] = join(*face)
    # ---- hair: a smooth cap with big, simple locks on it
    dirn = lambda az, el: np.array([np.sin(np.radians(az)) * np.cos(np.radians(el)), np.sin(np.radians(el)), -np.cos(np.radians(az)) * np.cos(np.radians(el))])
    T_ = np.linspace(0.05, 0.2, 300)[:, None]
    def skull(d): d = d / np.linalg.norm(d); return C + d * T_[np.argmax(skull_(C + d * T_ * k) > 0)] * k, d
    def lock(points, r0, lift, tip=0.35, drop=None):
        """A lock through (azimuth, elevation) points on the skull, then hanging along drop."""
        path = []
        for a in range(len(points) - 1):
            for q in np.linspace(0, 1, 5, endpoint=a == len(points) - 2):
                az, el = np.array(points[a]) * (1 - q) + np.array(points[a + 1]) * q; p, d = skull(dirn(az, el)); path.append(p + d * lift * k)
        if drop is not None:
            for d in drop: path.append(path[-1] + np.array(d) * k)
        u = np.linspace(0, 1, len(path)); return np.array(path), k * r0 * (0.7 + 0.3 * np.sin(np.pi * np.clip(u * 1.4, 0, 0.5))) * (1 - (1 - tip) * np.clip((u - 0.6) / 0.4, 0, 1) ** 1.5)
    # Where the hair begins, by angle from the face: forehead, temples, round the ears, nape.
    HA, HE = np.array([0, 28, 52, 68, 80, 96, 112, 180]), np.array([42, 40, 31, 12, -2, 4, -26, -44])
    def cap(thick, low=-90):
        def f(g_, X):
            q = X - C; az = np.degrees(np.arctan2(np.abs(q[..., 0]), -q[..., 2])); R = np.linalg.norm(q, axis=-1); el = np.degrees(np.arcsin(np.clip(q[..., 1] / np.maximum(R, 1e-9), -1, 1))); edge = np.radians(np.maximum(np.interp(az, HA, HE), low) - el) * R
            a_ = skull_(X) - thick * k; b_ = edge; h = np.maximum(0, 1 - np.abs(a_ - b_) / (0.02 * k)); c_ = np.maximum(a_, b_) + h * h * 0.02 * k * 0.25; return melt(g_, c_, 0.01 * k)
        return f
    full = [(np.array([at(-.2, -.17, -.2)] * 2), np.array([1e-4, 1e-4])), (np.array([at(.2, .26, .22)] * 2), np.array([1e-4, 1e-4]))]
    styles = {}
    s = [lock([(74 - q * 5, 50 + q * 3), (40 - q * 9, 62 + q), (6 - q * 13, 54 - q), (-24 - q * 9, 42 + q)], 0.029, 0.017 + 0.004 * (q == 1), 0.4) for q in range(4)]  # a big swept fringe
    s += [lock([(sg * 60, 62), (sg * 78, 34), (sg * 84, 8)], 0.017, 0.006, 0.6) for sg in (-1, 1)]
    styles['swept'] = (s, cap(0.0155), 0.007)
    s = []  # a cloud of big curls
    for q in range(74):
        h = 1 - 2 * (q + 0.5) / 96; az = (q * 137.508) % 360 - 180; el = np.degrees(np.arcsin(h))
        if el < np.interp(abs(az), HA, HE) - 1: continue
        p, d = skull(dirn(az, el)); z = p + d * 0.02 * k; s.append((np.array([z, z + 1e-4]), np.array([0.031, 0.031]) * k * (1 + 0.1 * np.sin(q * 5.1))))
    styles['curly'] = (s, cap(0.021), 0.008)
    s = []  # long and full, parted to one side
    for sg in (-1, 1):
        for az in (62, 80, 97, 114, 132, 150, 171):
            n_ = 6; ln = (0.2 if az > 95 else 0.175) + 0.012 * np.sin(az * 7.3 + sg); s.append(lock([(20 + sg * az * 0.1, 80), (sg * az * 0.8, 56), (sg * az, 24), (sg * az, -6)], 0.036, 0.013, 0.3, [np.array([sg * (0.006 if q < 2 else -0.006), -ln / n_, 0.004 if q < 2 else -0.002]) for q in range(n_)]))
    s += [lock([(24, 72 - q * 4), (-6 - q * 7, 57 - q * 2), (-40 - q * 6, 40), (-62 - q * 3, 12), (-70 - q * 2, -14)], 0.0255, 0.017, 0.5, [np.array([-0.001, -0.02, 0.002])] * 3) for q in range(3)]
    s += [lock([(24, 72 - q * 4), (40 + q * 5, 50), (62 + q * 4, 18), (70 + q * 3, -12)], 0.0235, 0.015, 0.5, [np.array([0.001, -0.02, 0.002])] * 3) for q in range(2)]
    styles['long'] = (s, cap(0.013), 0.02)
    s = []  # pulled up into a bun, with a soft fringe
    knot, kd = skull(dirn(180, 62)); knot = knot + kd * 0.042 * k; s.append((np.array([knot, knot + 1e-4]), np.array([0.05, 0.05]) * k)); s.append((np.array([knot - kd * 0.04 * k, knot - kd * 0.03 * k]), np.array([0.036, 0.034]) * k))
    s += [lock([(-30 + q * 5, 68), (0 + q * 11, 56), (28 + q * 11, 45), (50 + q * 7, 30 - q * 4)], 0.023, 0.013, 0.4) for q in range(3)]
    s += [lock([(-34, 66), (-48, 48), (-64, 28), (-74, 2)], 0.02, 0.011, 0.4)]
    styles['bun'] = (s, cap(0.0145), 0.007)
    for st_, (paths, extra, soft_) in styles.items():
        hv, ht = tubes(full + paths, 0.0058, soft_ * k, extra=extra); hw = on('head', len(hv))
        if st_ == 'long': low = np.clip((C[1] - 0.09 * k - hv[:, 1]) / 0.12, 0, 1)[:, None]; hw = hw * (1 - low * 0.75) + on('chest', len(hv)) * low * 0.75
        hn = normals(hv, ht); m = Mesh(hv, ht, hw, SLOT['hair']); flat = smooth(hv, ht, 14); m.s = np.clip(1 + ((hv - flat) * hn).sum(1) / 0.005 * 0.4, 0.62, 1.3); parts['hair:' + st_] = m
    # ---- write
    out = {'joints': {k: [round(float(x), 4) for x in q] for k, q in pos.items()}, 'height': spec['height'], 'parts': {}}
    for k, m in parts.items():
        i, w_ = m.cap(); u_, g_ = np.unique(np.column_stack([m.v.round(6), m.k == 2]), axis=0, return_inverse=True); u_ = u_[:, :3]; g_ = g_.ravel(); nn = normals(u_, g_[m.t])[g_] if not k.startswith(('shoes', 'face')) else normals(m.v, m.t); print(name, k, len(m.v), len(m.t)); out['parts'][k] = {'v': m.v.round(5).ravel().tolist(), 'n': nn.round(3).ravel().tolist(), 't': m.t.ravel().tolist(), 'j': i.ravel().tolist(), 'w': w_.round(3).ravel().tolist(), 'c': m.c.tolist(), 's': m.s.round(3).tolist(), 'k': m.k.astype(int).tolist(), 'b': (np.zeros(len(m.v)) if m.b is None else m.b).round(3).tolist()}
    return out

M = 'macrodetails/'
people = {
    'man': dict(height=1.62, head=1.0, headsize=1.2, jaw=(0.108, 0.082), nose=0.0215, eye=(0.0225, 0.0285), brow=(0.0058, 0.0), smile=0.037, lipsize=0.0034, blush=0.55, drape=0.014, taper=0.0014, **{'from': 0.17}, lashes=False, targets={M + 'caucasian-male-young': 1, M + 'universal-male-young-averagemuscle-averageweight': 1, 'torso/torso-muscle-pectoral-decr': 0.9, 'torso/torso-scale-depth-decr': 0.25}),
    'woman': dict(height=1.54, head=1.0, headsize=1.18, jaw=(0.101, 0.08), nose=0.0165, eye=(0.0245, 0.031), brow=(0.0042, 0.002), smile=0.032, lipsize=0.0042, blush=0.85, drape=0.02, taper=0.0034, **{'from': 0.0}, lashes=True, targets={M + 'caucasian-female-young': 1, M + 'universal-female-young-averagemuscle-averageweight': 1}),
}
json.dump({'slots': SLOT, 'jointNames': JOINTS, 'people': {k: person(k, s) for k, s in people.items()}}, open(OUT, 'w'))
