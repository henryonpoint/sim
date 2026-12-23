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

JOINTS = ['hips', 'torso', 'chest', 'neck', 'head', 'arm0', 'fore0', 'hand0', 'arm1', 'fore1', 'hand1', 'thigh0', 'shin0', 'foot0', 'thigh1', 'shin1', 'foot1']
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
        m.v, m.t, m.w = v, t, w; m.c = np.full(len(v), slot) if np.isscalar(slot) else slot; m.s = np.ones(len(v)) if shade is None else shade; m.k = np.zeros(len(v))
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

SLOT = {n: i for i, n in enumerate(['skin', 'lips', 'top', 'legs', 'shoes', 'sole', 'hair', 'white', 'iris', 'pupil', 'glint', 'trim', 'blush'])}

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
    area = lambda *ts: np.clip(sum(np.linalg.norm(target(t), axis=1) for t in ts), 0, None)[:13380]
    # ---- skin color: lips, warmth in cheeks and nose, depth in the sockets
    lip = area('mouth/mouth-upperlip-volume-incr', 'mouth/mouth-lowerlip-volume-incr'); lip = lip / lip.max(); body.c = np.where(lip > 0.3, SLOT['lips'], SLOT['skin'])
    ch = area('cheek/l-cheek-volume-incr', 'cheek/r-cheek-volume-incr'); body.c = np.where((ch / ch.max() > 0.35) & (body.c == SLOT['skin']), SLOT['blush'], body.c)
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
    # ---- eyes: a ball with a colored iris, plus lashes
    face = []
    for side, grp in (('l', 'helper-l-eye'), ('r', 'helper-r-eye')):
        e = v[np.unique(np.array(F[grp]))]; c = (e.max(0) + e.min(0)) / 2; R = (e.max(0) - e.min(0)).max() / 2
        stops = [0, 0.13, 0.215, 0.23, 0.36, 0.455, 0.475, 0.5, 0.8, 1.2, 1.7]; slots = ['pupil', 'pupil', 'pupil', 'iris', 'iris', 'iris', 'pupil', 'white', 'white', 'white', 'white']; sh = [1, 1, 1, .8, 1.25, .85, 1, .88, 1, .95, .8]
        vv, ss, cc, tt_ = [], [], [], []
        for a, s_, q in zip(stops, slots, sh):
            for b in range(20): p = b / 20 * 2 * np.pi; vv.append(c + R * np.array([np.sin(a) * np.cos(p), np.sin(a) * np.sin(p), -np.cos(a)])); cc.append(SLOT[s_]); ss.append(q)
        for a in range(len(stops) - 1):
            for b in range(20): p, q = a * 20 + b, a * 20 + (b + 1) % 20; tt_ += [[p, p + 20, q], [q, p + 20, q + 20]]
        gl = c + R * 1.02 * np.array([-0.16, 0.17, -np.sqrt(1 - .16 ** 2 - .17 ** 2)]); k0 = len(vv); vv.append(gl); cc.append(SLOT['glint']); ss.append(1)
        for b in range(8): p = b / 8 * 2 * np.pi; vv.append(gl + R * 0.075 * np.array([np.cos(p), np.sin(p), 0.02])); cc.append(SLOT['glint']); ss.append(1)
        tt_ += [[k0, k0 + 1 + (b + 1) % 8, k0 + 1 + b] for b in range(8)]
        m = Mesh(np.array(vv), np.array(tt_), on('head', len(vv)), np.array(cc), np.array(ss)); 
        nn = np.cross(m.v[m.t[:, 1]] - m.v[m.t[:, 0]], m.v[m.t[:, 2]] - m.v[m.t[:, 0]]); flip = (nn * (m.v[m.t].mean(1) - c)).sum(1) < 0; m.t[flip] = m.t[flip][:, ::-1]
        face.append(m)
        for nr in '12':
            lt = tris(F[f'helper-{side}-eyelashes-{nr}']); u, inv = np.unique(lt, return_inverse=True); L_ = inv.reshape(-1, 3); lv = v[u]
            if nr == '2': face.append(Mesh(np.concatenate([lv, lv]), np.concatenate([L_, L_[:, ::-1] + len(lv)]), on('head', 2 * len(lv)), SLOT['pupil']))
        # Brows follow the bone above the eye.
        H = parts['head'].v; bx = np.linspace(-1, 1, 8); sg = np.sign(c[0]); path = []
        for q in bx:
            x = c[0] + sg * (q * 0.0245 + 0.001) * scale * spec['head']; y = c[1] + (0.0275 + spec['brow'][1] - 0.0065 * (q - 0.1) ** 2 - 0.0015 * q) * spec['head']
            d = np.hypot(H[:, 0] - x, H[:, 1] - y); near_ = d < 0.011; path.append([x, y, H[near_ & (H[:, 2] < c[2])][:, 2].min() + 0.0005])
        r = spec['brow'][0] * np.array([0.55, 0.95, 1, 1, 0.95, 0.8, 0.6, 0.3]); bv, btt = tubes([(np.array(path), r)], 0.0016, 0.002, 0.008); face.append(Mesh(bv, btt, on('head', len(bv)), SLOT['hair'], np.full(len(bv), 0.8)))
    parts['face'] = join(*face)
    # ---- hair: thick locks laid over the skull
    H = body.v[(body.w[:, J['head']] > 0.6)]; eye = v[np.unique(np.array(F['helper-l-eye']))].mean(0)[1]; crown = H[:, 1].max(); c = np.array([0, eye + (crown - eye) * 0.12, (H[H[:, 1] > eye][:, 2].min() + H[H[:, 1] > eye][:, 2].max()) / 2 + 0.004]); hd = H - c; hr = np.linalg.norm(hd, axis=1); hu = hd / hr[:, None]
    def skull(d):
        d = d / np.linalg.norm(d); q = hu @ d; i = np.argsort(-q)[:6]; w_ = np.exp((q[i] - q[i[0]]) * 60); r_ = (hr[i] * w_).sum() / w_.sum(); return c + d * r_, d
    # az 0 is the face, +-90 the ears, 180 the back; el up from the horizon
    dirn = lambda az, el: np.array([np.sin(np.radians(az)) * np.cos(np.radians(el)), np.sin(np.radians(el)), -np.cos(np.radians(az)) * np.cos(np.radians(el))])
    def lock(points, r0, lift, tip=0.35, drop=None):
        """A lock through (azimuth, elevation) points on the skull, then hanging along drop."""
        path = []
        for a in range(len(points) - 1):
            for q in np.linspace(0, 1, 5, endpoint=a == len(points) - 2):
                az, el = np.array(points[a]) * (1 - q) + np.array(points[a + 1]) * q; p, d = skull(dirn(az, el)); path.append(p + d * (lift + 0.004 * np.sin(np.pi * (a + q) / (len(points) - 1))))
        if drop is not None:
            for d in drop: path.append(path[-1] + np.array(d))
        k = np.linspace(0, 1, len(path)); return np.array(path), r0 * (0.62 + 0.38 * np.sin(np.pi * np.clip(k * 1.4, 0, 0.5))) * (1 - (1 - tip) * np.clip((k - 0.55) / 0.45, 0, 1) ** 1.4)
    line = lambda az: 37 if abs(az) < 35 else 37 - (abs(az) - 35) * 0.35 if abs(az) < 72 else 24 - (abs(az) - 72) * 2.0 if abs(az) < 86 else -14 - (abs(az) - 86) * 0.34  # hairline height around the head
    def shell(low, r=0.014, lift=0.0):
        out = []
        for az in range(-180, 180, 12):
            for el in np.arange(line(az) + 5 if line(az) + 5 > low else low, 88, 11): p, d = skull(dirn(az, el)); out.append((np.array([p + d * lift, p + d * lift + 1e-4]), np.array([r, r])))
        return out
    jit = lambda s: rng.uniform(-s, s)
    styles = {}
    s = shell(-50, 0.0125, 0.001)  # short, swept to one side
    for az in range(-170, 181, 17): s.append(lock([(az * 0.9 + 18, 82), (az + jit(4), 45 if abs(az) > 60 else 66), (az + jit(5), max(line(az) + 3, -38))], 0.0125, 0.006, 0.4))
    for k_, az in enumerate(np.linspace(38, -52, 8)): s.append(lock([(62 - k_ * 3, 64 + k_), (az + 24, 66), (az, 47 + jit(2)), (az - 12, 38 + jit(3))], 0.0165, 0.012 + 0.003 * np.sin(k_), 0.3))
    styles['swept'] = s
    s = shell(-46, 0.0125, 0.001)  # tight curls
    for k_ in range(150):
        h = 1 - 2 * (k_ + 0.5) / 190; az = (k_ * 137.508) % 360 - 180; el = np.degrees(np.arcsin(h))
        if el < line(az) + 4: continue
        p, d = skull(dirn(az, el)); q = p + d * (0.012 + jit(0.003)); s.append((np.array([q, q + 1e-4]), np.array([0.0155, 0.0155]) * (1 + jit(0.12))))
    styles['curly'] = s
    s = shell(-30, 0.0125, 0.0)  # long, parted on the side
    for az in list(range(48, 181, 11)) + list(range(-180, -47, 11)):
        sg = np.sign(az); back = abs(az) > 120; n_ = 7; reach = (0.215 if back else 0.235) * spec['height'] / 1.7; fwd = 0.002 if abs(az) > 85 else -0.0015
        el = -8 if abs(az) > 75 else 14; drop = [np.array([sg * (0.0035 if q < 3 else -0.002) + jit(0.0015), -reach / n_, (0.003 if q < 2 else -0.0005) + fwd]) for q in range(n_)]
        s.append(lock([(28 + az * 0.06, 74), (az * 0.72, 58), (az, 26 if abs(az) > 75 else 32), (az, el)], 0.0185 + jit(0.002), 0.013 + jit(0.003), 0.35, drop))
    for k_ in range(5): s.append(lock([(26, 66 + k_ * 3), (-8 - k_ * 5, 50 + k_ * 4), (-44 - k_ * 5, 36), (-64 - k_ * 3, 12)], 0.0165, 0.014, 0.5, [np.array([-0.002, -0.026, 0.003])] * 5))
    for k_ in range(3): s.append(lock([(28, 62 + k_ * 5), (42 + k_ * 4, 42), (62 + k_ * 5, 14)], 0.016, 0.014, 0.5, [np.array([0.002, -0.026, 0.003])] * 5))
    styles['long'] = s
    s = shell(-46, 0.0125, 0.001)  # pulled back into a bun
    knot, kd = skull(dirn(180, 34)); knot = knot + kd * 0.034
    for az in range(-168, 181, 12): lo_ = max(line(az) + 3, -40); s.append(lock([(az, lo_), (az + (180 * np.sign(az or 1) - az) * 0.45, lo_ * 0.45 + 34 * 0.55 + (28 if abs(az) < 60 else 6)), (180 * np.sign(az or 1), 36)], 0.0125, 0.004, 0.9))
    for k_ in range(9): a = k_ / 9 * 2 * np.pi; ux, uy = np.array([1.0, 0, 0]), np.cross(kd, [1.0, 0, 0]); path = np.array([knot + (ux * np.cos(a + q) + uy * np.sin(a + q)) * 0.026 * (1 - q * 0.22) + kd * (0.006 + 0.02 * np.sin(q)) for q in np.linspace(0, 2.4, 9)]); s.append((path, np.full(9, 0.0145)))
    styles['bun'] = s
    for st_, paths in styles.items():
        hv, ht = tubes(paths, 0.0052, 0.0055); hw = on('head', len(hv))
        if st_ == 'long': low = np.clip((pos['head'][1] - 0.02 - hv[:, 1]) / 0.12, 0, 1)[:, None]; hw = hw * (1 - low * 0.8) + on('chest', len(hv)) * low * 0.8
        hn = normals(hv, ht); m = Mesh(hv, ht, hw, SLOT['hair']); flat = smooth(hv, ht, 12); m.s = np.clip(1 + ((hv - flat) * hn).sum(1) / 0.0035 * 0.45, 0.5, 1.4); parts['hair:' + st_] = m
    # ---- write
    out = {'joints': {k: [round(float(x), 4) for x in q] for k, q in pos.items()}, 'height': spec['height'], 'parts': {}}
    for k, m in parts.items():
        i, w_ = m.cap(); u_, g_ = np.unique(np.column_stack([m.v.round(6), m.k == 2]), axis=0, return_inverse=True); u_ = u_[:, :3]; g_ = g_.ravel(); nn = normals(u_, g_[m.t])[g_] if not k.startswith(('shoes', 'face')) else normals(m.v, m.t); print(name, k, len(m.v), len(m.t)); out['parts'][k] = {'v': m.v.round(5).ravel().tolist(), 'n': nn.round(3).ravel().tolist(), 't': m.t.ravel().tolist(), 'j': i.ravel().tolist(), 'w': w_.round(3).ravel().tolist(), 'c': m.c.tolist(), 's': m.s.round(3).tolist(), 'k': m.k.astype(int).tolist()}
    return out

eyes = lambda k: {f'eyes/{s}-eye-scale-incr': k for s in 'lr'}
M = 'macrodetails/'
people = {
    'man': dict(height=1.8, drape=0.045, taper=0.0009, **{'from': 0.17}, head=1.09, brow=(0.0047, -0.0025), lashes=False, targets={M + 'caucasian-male-young': 0.5, M + 'african-male-young': 0.25, M + 'asian-male-young': 0.25, M + 'universal-male-young-averagemuscle-averageweight': 1, **eyes(0.55), 'chin/chin-width-incr': 0.5, 'chin/chin-prominent-incr': 0.3, 'mouth/mouth-angles-up': 0.7, 'mouth/mouth-scale-horiz-incr': 0.4, 'mouth/mouth-upperlip-volume-decr': 0.3, 'nose/nose-scale-horiz-decr': 0.3, 'nose/nose-volume-decr': 0.25, 'head/head-age-decr': 0.1, 'head/head-rectangular': 0.3, 'neck/neck-scale-horiz-incr': 0.3, 'torso/torso-muscle-pectoral-decr': 0.9, 'torso/torso-scale-depth-decr': 0.25}),
    'woman': dict(height=1.69, drape=0.02, taper=0.0034, **{'from': 0.0}, head=1.1, brow=(0.0026, 0.0015), lashes=True, targets={M + 'caucasian-female-young': 0.5, M + 'african-female-young': 0.25, M + 'asian-female-young': 0.25, M + 'universal-female-young-averagemuscle-averageweight': 1, **eyes(1.25), 'mouth/mouth-angles-up': 0.85, 'mouth/mouth-scale-horiz-incr': 0.2, 'mouth/mouth-upperlip-volume-incr': 0.4, 'mouth/mouth-lowerlip-volume-incr': 0.4, 'nose/nose-scale-horiz-decr': 0.4, 'nose/nose-volume-decr': 0.4, 'nose/nose-scale-vert-decr': 0.2, 'head/head-age-decr': 0.4, 'head/head-oval': 0.5}),
}
json.dump({'slots': SLOT, 'jointNames': JOINTS, 'people': {k: person(k, s) for k, s in people.items()}}, open(OUT, 'w'))
