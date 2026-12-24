"""Models the game's people: cartoon characters drawn with soft shapes, made entirely here.
Bodies, clothes, shoes, faces and hair are separate parts on one skeleton (see src/live/body.ts).
usage: python3 toon.py OUT.json   then: node pack.mjs OUT.json      needs numpy and scikit-image"""
import json, sys, numpy as np
from skimage.measure import marching_cubes
from scipy.interpolate import CubicSpline, PchipInterpolator

JOINTS = 'hips torso chest neck head arm0 fore0 hand0 arm1 fore1 hand1 thigh0 shin0 foot0 thigh1 shin1 foot1 eyes mouth'.split()
J = {n: i for i, n in enumerate(JOINTS)}
SLOT = {n: i for i, n in enumerate('skin lips top legs shoes sole hair white iris pupil glint trim mouth tongue cuff brow lash'.split())}
DRAFT = float(__import__('os').environ.get('DRAFT', 1))
A = lambda *x: np.array(x, float)
sm = lambda a, b, x: (lambda t: t * t * (3 - 2 * t))(np.clip((x - a) / (b - a), 0, 1))
mix = lambda a, b, k: a + (b - a) * k
unit = lambda v: v / np.maximum(1e-9, np.linalg.norm(v, axis=-1, keepdims=True))

# ---------- soft shapes: each is a function from points (N,3) to a distance
def ball(c, r): c = A(*c); return lambda p: np.linalg.norm(p - c, axis=1) - r
def egg(c, r, rot=None):
    c, r = A(*c), A(*r)
    def f(p):
        q = p - c
        if rot is not None: q = q @ rot
        k = np.linalg.norm(q / r, axis=1); g = np.linalg.norm(q / (r * r), axis=1)
        return k * (k - 1) / np.maximum(g, 1e-9)
    return f
def cone(a, b, ra, rb, flat=None):
    """A limb from a to b. `flat` (axis, k) squeezes it along an axis."""
    a, b = A(*a), A(*b); d = b - a; l2 = d @ d
    def f(p):
        q = p - a; t = np.clip(q @ d / l2, 0, 1); o = q - t[:, None] * d
        if flat: ax = flat[0]; s = o @ ax; o = o + np.outer(s * (1 / flat[1] - 1), ax)
        return np.linalg.norm(o, axis=1) - (ra + (rb - ra) * sm(0, 1, t))
    return f
def chain(pts, rs, flat=None): return either(*[cone(pts[i], pts[i + 1], rs[i], rs[i + 1], flat) for i in range(len(pts) - 1)], k=0.004)
def column(ys, rx, rz, cz=0, n=2.3, wave=None, cx=0):
    """Round a middle line, with its own width and depth at every height."""
    X, Z = PchipInterpolator(ys, rx), PchipInterpolator(ys, rz); C = PchipInterpolator(ys, cz if np.ndim(cz) else [cz] * len(ys))
    def f(p):
        y = np.clip(p[:, 1], ys[0], ys[-1]); a, b = X(y), Z(y); x, z = p[:, 0] - cx, p[:, 2] - C(y)
        k = (np.abs(x / a) ** n + np.abs(z / b) ** n) ** (1 / n)
        d = (k - 1) * np.minimum(a, b)
        return d - wave(p, np.arctan2(x / a, -z / b)) if wave else d
    return f
def either(*fs, k=0.0):
    def f(p):
        d = fs[0](p)
        for g in fs[1:]:
            e = g(p)
            if k: h = np.maximum(k - np.abs(d - e), 0) / k; d = np.minimum(d, e) - h * h * k / 4
            else: d = np.minimum(d, e)
        return d
    return f
def both(*fs, k=0.0):
    def f(p):
        d = fs[0](p)
        for g in fs[1:]:
            e = g(p)
            if k: h = np.maximum(k - np.abs(d - e), 0) / k; d = np.maximum(d, e) + h * h * k / 4
            else: d = np.maximum(d, e)
        return d
    return f
def without(f, g, k=0.0): return both(f, lambda p: -g(p), k=k)
def grow(f, r): return lambda p: f(p) - r
def plane(c, n): c, n = A(*c), unit(A(*n)); return lambda p: (p - c) @ n
def twin(f): return lambda p: f(np.column_stack([np.abs(p[:, 0]), p[:, 1:]]))
def slab(a, b): return lambda p: np.maximum(a - p[:, 1], p[:, 1] - b)
def torus(c, R, r, tilt=0, sq=(1, 1), sy=1):
    c = A(*c); s, k = np.sin(tilt), np.cos(tilt)
    def f(p):
        q = p - c; y, z = q[:, 1] * k - q[:, 2] * s, q[:, 1] * s + q[:, 2] * k
        l = np.hypot(q[:, 0] / sq[0], z / sq[1]) - R
        return np.hypot(l, y / sy) - r
    return f
def at(f, c, s=1.0, rot=None):
    """The same shape elsewhere, bigger, turned."""
    c = A(*c)
    return lambda p: f(((p - c) if rot is None else (p - c) @ rot) / s) * s
def ry(a): s, c = np.sin(a), np.cos(a); return np.array([[c, 0, s], [0, 1, 0], [-s, 0, c]])
def rx(a): s, c = np.sin(a), np.cos(a); return np.array([[1, 0, 0], [0, c, -s], [0, s, c]])
def rz(a): s, c = np.sin(a), np.cos(a); return np.array([[c, -s, 0], [s, c, 0], [0, 0, 1]])
def grad(f, p, e=6e-4): return np.column_stack([f(p + d) - f(p - d) for d in np.eye(3) * e]) / (2 * e)

class Mesh:
    def __init__(s, v, t, n, c, sh=None, b=None, w=None):
        s.v, s.t, s.n = v, t, n; s.c = np.full(len(v), SLOT[c]) if isinstance(c, str) else c
        s.s = np.ones(len(v)) if sh is None else sh; s.b = np.zeros(len(v)) if b is None else b; s.w = w; s.k = np.zeros(len(v), int)
def join(*ms):
    o = 0; ts = []
    for m in ms: ts.append(m.t + o); o += len(m.v)
    out = Mesh(np.vstack([m.v for m in ms]), np.vstack(ts), np.vstack([m.n for m in ms]), np.concatenate([m.c for m in ms]), np.concatenate([m.s for m in ms]), np.concatenate([m.b for m in ms]), np.vstack([m.w for m in ms])); out.k = np.concatenate([np.full(len(m.v), i) for i, m in enumerate(ms)]); return out
def solid(f, lo, hi, cell, slot, w, ao=None, hide=None, dark=1.0):
    """The skin of a shape. `ao` darkens folds between it and its neighbors; what `hide` covers is dropped."""
    lo, hi = A(*lo), A(*hi); cell = cell * DRAFT; n = np.ceil((hi - lo) / cell).astype(int) + 1
    g = np.stack(np.meshgrid(*[lo[i] + np.arange(n[i]) * cell for i in range(3)], indexing='ij'), -1).reshape(-1, 3)
    d = np.concatenate([f(q) for q in np.array_split(g, max(1, len(g) // 400000))]).reshape(n)
    v, t, _, _ = marching_cubes(np.pad(d, 1, constant_values=1), 0)
    v = lo + (v - 1) * cell; t = t[:, ::-1].astype(int)
    for _ in range(2):
        q = grad(f, v); l = np.maximum((q * q).sum(1), 0.05); v = v - q * np.clip(f(v) / l, -cell, cell)[:, None]
    nn = unit(grad(f, v, 1.2e-3))
    x = np.cross(v[t[:, 1]] - v[t[:, 0]], v[t[:, 2]] - v[t[:, 0]])
    if ((x * nn[t[:, 0]]).sum(1) > 0).mean() < 0.5: t = t[:, ::-1]
    if hide is not None:
        k = hide(v) < -0.006; t = t[~k[t].all(1)]; u, i = np.unique(t, return_inverse=True); t = i.reshape(-1, 3); v, nn = v[u], nn[u]
    a = ao or f; s = np.zeros(len(v))
    for h in (0.01, 0.025, 0.05): s += np.clip(1 - np.minimum(a(v + nn * h), f(v + nn * h)) / h, 0, 1) * 0.16
    return Mesh(v, t, nn, slot, np.clip(1 - s, 0.5, 1) * dark, None, w(v))
def sheet(P, slot, w, shade=None, flip=False):
    """A surface from a grid of points."""
    a, b = P.shape[:2]; v = P.reshape(-1, 3); i = np.arange(a * b).reshape(a, b)
    q = np.stack([i[:-1, :-1], i[1:, :-1], i[1:, 1:], i[:-1, 1:]], -1).reshape(-1, 4); t = np.vstack([q[:, [0, 1, 2]], q[:, [0, 2, 3]]])
    if flip: t = t[:, ::-1]
    x = np.cross(v[t[:, 1]] - v[t[:, 0]], v[t[:, 2]] - v[t[:, 0]]); t = t[np.linalg.norm(x, axis=1) > 1e-12]
    x = np.cross(v[t[:, 1]] - v[t[:, 0]], v[t[:, 2]] - v[t[:, 0]]); n = np.zeros_like(v)
    for k in range(3): np.add.at(n, t[:, k], x)
    return Mesh(v, t, unit(n), slot, None if shade is None else shade.reshape(-1), None, w(v))
def spline(pts, n):
    p = np.array(pts, float); s = np.r_[0, np.cumsum(np.linalg.norm(np.diff(p, axis=0), axis=1))]
    return CubicSpline(s / s[-1], p)(np.linspace(0, 1, n))
def tube(path, r, slot, w, up=None, flat=1.0, sides=10, shade=None):
    """A ribbon or cord along a path; `r` per point."""
    p = np.array(path); d = unit(np.gradient(p, axis=0)); u = np.broadcast_to(A(0, 0, -1) if up is None else up, p.shape)
    a = unit(np.cross(d, u)); b = np.cross(a, d); th = np.linspace(0, 2 * np.pi, sides + 1); r = np.broadcast_to(r, len(p))
    ring = p[:, None] + r[:, None, None] * (np.cos(th)[None, :, None] * a[:, None] + np.sin(th)[None, :, None] * b[:, None] * flat)
    ring = np.concatenate([np.repeat(p[None, :1], sides + 1, 1), ring, np.repeat(p[None, -1:], sides + 1, 1)])
    m = sheet(ring, slot, w, None if shade is None else np.full(ring.shape[:2], shade)); c = np.concatenate([p[:1], p, p[-1:]]).repeat(sides + 1, 0)
    if ((m.v - c) * m.n).sum() < 0: m.t = m.t[:, ::-1]; m.n = -m.n
    return m
def on(name): 
    def w(p): q = np.zeros((len(p), len(JOINTS))); q[:, J[name]] = 1; return q
    return w

# ---------- one person
def person(name, S):
    man = name == 'man'; hs, ey = S['head'], S['eyes']; H = A(0, ey, S['headz']); wd = on('head')
    head_at = lambda f: at(f, H, hs)
    pt = lambda x, y, z: H + A(x, y, z) * hs
    lo = lambda x, y, z: H + A(-x, y, z) * hs
    box = lambda a, b: (H + A(*a) * hs, H + A(*b) * hs)
    jo = {'hips': A(0, S['hip'] + 0.03, 0.01), 'torso': A(0, S['hip'] + 0.09, 0.01), 'chest': A(0, mix(S['hip'], S['sh'], 0.55), 0.01), 'neck': A(0, S['sh'] + 0.06, 0.008), 'head': A(0, S['sh'] + 0.135, 0.0)}
    dr = A(np.sin(S['pose']), -np.cos(S['pose']), 0.0); df = unit(dr + A(0, 0, -0.10))
    for i, s in ((0, -1), (1, 1)):
        m = A(s, 1, 1); a = A(S['shx'], S['sh'] - 0.034, 0.008); e = a + dr * S['upper']; h = e + df * S['fore']
        jo.update({f'arm{i}': a * m, f'fore{i}': e * m, f'hand{i}': h * m, f'tip{i}': (h + df * 0.1) * m, f'palm{i}': (h + unit(A(-np.cos(S['pose']), -np.sin(S['pose']), 0.3)) * 0.05) * m})
        jo.update({f'thigh{i}': A(S['legx'], S['hip'] - 0.035, 0.005) * m, f'shin{i}': A(S['kneex'], S['knee'], 0.0) * m, f'foot{i}': A(S['footx'], 0.075, 0.012) * m})
    a1, e1, h1 = jo['arm1'], jo['fore1'], jo['hand1']
    ys, bx, bz, cz = [np.array(q) for q in zip(*S['torso'])]
    trunk = column(ys, bx, bz, cz); sleeve_ = either(cone(a1, e1, 0.062, 0.062), cone(e1, h1 + df * 0.2, 0.06, 0.06))

    # ---- which joints carry what
    def w_top(p):
        q = np.zeros((len(p), len(JOINTS))); y = p[:, 1]; x = np.abs(p[:, 0]); side = p[:, 0] > 0; m = np.column_stack([x, p[:, 1:]])
        t0, c0, n0 = jo['torso'][1], jo['chest'][1], jo['neck'][1]
        t = sm(t0 - 0.05, t0 + 0.05, y); c = sm(c0 - 0.07, c0 + 0.05, y); n = sm(n0 - 0.035, n0 + 0.03, y) * 0.8
        along = (m - a1) @ dr; arm = sm(-0.012, 0.035, trunk(m) - np.maximum(sleeve_(m), 0) * 2) * sm(-0.045, 0.05, along)
        f = sm(-0.032, 0.032, (m - e1) @ unit(dr + df)); h = sm(-0.022, 0.018, (m - h1) @ df)
        for k, v in (('hips', 1 - t), ('torso', t * (1 - c)), ('chest', t * c * (1 - n)), ('neck', t * c * n)): q[:, J[k]] = v * (1 - arm)
        for i in (0, 1):
            on_ = arm * (side == bool(i))
            q[:, J[f'arm{i}']] = on_ * (1 - f); q[:, J[f'fore{i}']] = on_ * f * (1 - h); q[:, J[f'hand{i}']] = on_ * f * h
        return q
    def w_legs(p, most=1.0, soft=0.018, shin=True):
        q = np.zeros((len(p), len(JOINTS))); y = p[:, 1]; hp = S['hip']
        th = sm(hp + 0.035, hp - 0.085, y) if most == 1 else sm(hp + 0.03, hp - 0.2, y) * most
        sh = sm(S['knee'] + 0.045, S['knee'] - 0.045, y) if shin else 0 * y
        r = sm(-soft, soft, p[:, 0])
        q[:, J['hips']] = 1 - th
        for i, k in ((0, 1 - r), (1, r)): q[:, J[f'thigh{i}']] = th * k * (1 - sh); q[:, J[f'shin{i}']] = th * k * sh
        return q
    def w_neck(p):
        q = np.zeros((len(p), len(JOINTS))); n = sm(jo['neck'][1] - 0.02, jo['neck'][1] + 0.02, p[:, 1]); h = sm(jo['head'][1] - 0.035, jo['head'][1] + 0.012, p[:, 1] + (-p[:, 2]).clip(0) * 0.5)
        q[:, J['chest']] = 1 - n; q[:, J['neck']] = n * (1 - h); q[:, J['head']] = n * h; return q
    def w_foot(p): q = np.zeros((len(p), len(JOINTS))); q[:, J['foot0']] = p[:, 0] <= 0; q[:, J['foot1']] = p[:, 0] > 0; return q
    parts = {}

    # ---- the head: a tall round skull, full cheeks, a clear jaw
    jw, jh, chn = S['jaw']
    skull = either(egg((0, 0.042, 0.010), (0.122, 0.120, 0.124)), egg((0, -0.046, -0.016), (jw, jh, 0.100)), k=0.07)
    skull = either(skull, egg((0, -0.046 - jh * 0.86, -0.068), (chn, 0.018, 0.024)), k=0.045)
    nz = S['nose']
    nose = egg((0, -0.040, -0.1165 - nz * 0.35), (nz * 1.12, nz * 0.9, nz))
    ear = lambda r: egg((0.121, -0.022, 0.016), r, ry(0.42) @ rx(0.12))
    ears = without(ear((0.0135, 0.029, 0.0225)), egg((0.133, -0.020, 0.010), (0.009, 0.0175, 0.0125), ry(0.42)), k=0.008)
    face0 = either(skull, nose, k=0.008)
    bare = either(face0, twin(ears), k=0.012)
    neck = cone(A(0, S['sh'] + 0.02, 0.016), A(0, ey - 0.08 * hs, 0.012), S['neck'] * 1.12, S['neck'])
    chest_ = both(grow(trunk, -0.010), slab(S['sh'] + 0.012, S['sh'] + 0.075), k=0.01); whole = either(head_at(bare), either(neck, chest_, k=0.012), k=0.03)
    m = solid(whole, (-0.18, S['sh'] - 0.03, -0.22), (0.17, ey + 0.2, 0.18), 0.0046, 'skin', w_neck, ao=whole)
    q = (m.v - H) / hs; x = np.abs(q[:, 0])
    rosy = np.exp(-((x - 0.074) / 0.020) ** 2 - ((q[:, 1] + 0.056) / 0.014) ** 2) * (q[:, 2] < -0.03) * S['blush']
    rosy = np.maximum(rosy, np.exp(-(np.linalg.norm(q - A(0, -0.040, -0.128), axis=1) / 0.014) ** 2) * 0.35)
    m.b = np.maximum(rosy, 0.45 * sm(0.112, 0.124, x) * (np.abs(q[:, 1]) < 0.06)); parts['head'] = m
    def front(x, y):
        """Where a ray from ahead meets the face."""
        x, y = np.broadcast_arrays(np.asarray(x, float), np.asarray(y, float)); z = np.full(x.size, -0.2)
        for _ in range(70): z = z + np.maximum(face0(np.column_stack([x.ravel(), y.ravel(), z])), 0) * 0.8
        return np.column_stack([x.ravel(), y.ravel(), z]).reshape(*x.shape, 3)
    P = lambda q: H + np.asarray(q) * hs

    # ---- eyes with lids, so that they look at you instead of staring
    E = S['eye']; ex, ez = 0.0465, 0.020; ec = A(ex, -0.012, front(ex, -0.012)[2] + ez - 0.0045); er = A(E[0], E[1], ez); EY = ry(-0.30); we = on('eyes'); face = []
    up, down, slant = S['lids']
    def ballpt(th, ph, k=1.0): return ec + (er * k * np.stack([np.sin(th) * np.cos(ph), np.sin(ph), -np.cos(th) * np.cos(ph)], -1)) @ EY.T
    T = np.linspace(-1.42, 1.42, 25)
    top_ = lambda t: up * np.cos(t * 0.98) ** 0.8 + slant * np.sin(t); low_ = lambda t: -down * np.cos(t * 0.98) ** 0.9 + slant * np.sin(t)
    toe = 0.10  # both eyes look a little inward, at whoever stands before them
    ms = []
    th, ph = np.meshgrid(np.linspace(-1.5, 1.5, 22), np.linspace(-1.5, 1.5, 18), indexing='ij')
    ms.append(sheet(P(ballpt(th, ph)), 'white', we, 1 - 0.30 * sm(up - 0.5, up + 0.02, ph)))
    def disc(r0, r1, k, slot, shade=None, ox=0, oy=0, rings=5, seg=28):
        a = np.linspace(0, 2 * np.pi, seg + 1); r = np.linspace(r0, r1, rings); R_, A_ = np.meshgrid(r, a, indexing='ij')
        x, y = -toe * er[0] + ox + R_ * np.cos(A_), oy + R_ * np.sin(A_); z = -np.sqrt(np.clip(1 - (x / er[0]) ** 2 - (y / er[1]) ** 2, 0.02, 1)) * er[2]
        g = ec + np.stack([x, y, z - k], -1) @ EY.T; return sheet(P(g), slot, we, None if shade is None else shade(R_, A_))
    ir = E[2]
    ms.append(disc(ir * 0.86, ir, 0.0009, 'iris', lambda r, a: 0 * r + 0.42))
    ms.append(disc(ir * 0.4, ir * 0.88, 0.0010, 'iris', lambda r, a: 1.12 - 0.62 * sm(-0.3, 0.9, np.sin(a)) + 0.25 * sm(0.2, 1, -np.sin(a))))
    ms.append(disc(0, ir * 0.56, 0.0013, 'pupil', rings=3))
    gl = lambda q: [disc(0, ir * 0.30, 0.0020, 'glint', ox=-ir * 0.34 * q, oy=ir * 0.42, rings=2, seg=16), disc(0, ir * 0.14, 0.0020, 'glint', ox=ir * 0.36 * q, oy=-ir * 0.40, rings=2, seg=10)]
    glints = {1: gl(1), -1: gl(-1)}; ms += glints[1]  # the light comes from one side for both eyes
    for m in ms:
        if (m.n * (m.v - P(ec))).sum() < 0: m.t = m.t[:, ::-1]; m.n = -m.n
    for m in glints[-1]:
        if (m.n * (m.v - P(ec))).sum() < 0: m.t = m.t[:, ::-1]; m.n = -m.n
    for sgn, edge in ((1, top_), (-1, low_)):
        u = np.linspace(0, 1, 9)[:, None]; e = edge(T)[None]; ph = e + (sgn * 1.5 - e) * u; tt = np.broadcast_to(T[None], ph.shape)
        outer = ballpt(tt, ph, 1.055 if sgn > 0 else 1.05); inner = ballpt(T, edge(T), 0.99)[None]
        ms.append(sheet(P(np.concatenate([inner, outer])), 'skin', we, np.concatenate([np.full((1, len(T)), 0.62), np.repeat((0.86 if sgn > 0 else 0.95) + 0.14 * u, len(T), 1)]), flip=sgn < 0))
    L = S['lash']; tl = np.linspace(-1.36, 1.44 if man else 1.5, 24); lp = ballpt(tl, top_(tl), 1.055); k = np.linspace(0, 1, 24)
    if not man: lp = np.vstack([lp, lp[-1] + A(0.0035, 0.0028, 0.002), lp[-1] + A(0.007, 0.0065, 0.005)]); k = np.linspace(0, 1, 26)
    ms.append(tube(P(lp), hs * L * (0.35 + 0.75 * np.sin(np.pi * np.clip(k * 0.86 + 0.02, 0, 1)) ** 0.7) * np.r_[np.ones(len(k) - 1), 0.25], 'lash', we, sides=8))
    if not man:
        for a, l in ((0.75, 0.0065), (1.12, 0.0075)):
            b = ballpt(a, top_(a), 1.06); ms.append(tube(P(np.array([b, b + A(0.35, 0.55, -0.3) * l, b + A(0.8, 1.2, -0.25) * l])), hs * L * A(0.8, 0.6, 0.15), 'lash', we, sides=6))
    # Brows: soft strokes with a lift in them.
    bw = S['brow']; kb = np.linspace(0, 1, 14); xb = 0.0215 + kb * bw[2]; yb = bw[1] + 0.0025 + bw[3] * 0.85 * np.sin(0.45 + kb * 2.0) - 0.005 * kb ** 3
    g = front(xb, yb); g[:, 2] -= 0.0012; ms.append(tube(P(g), hs * bw[0] * (np.sin(np.pi * (0.16 + 0.8 * kb)) ** 0.75), 'brow', wd, flat=0.55, sides=8))
    ms = [m for m in ms if not any(m is q for q in glints[1])]
    for m in ms + glints[1] + glints[-1]:
        for s in ((1,) if any(m is q for q in glints[1]) else (-1,) if any(m is q for q in glints[-1]) else (1, -1)):
            v = m.v * A(s, 1, 1); n = m.n * A(s, 1, 1)
            face.append(Mesh(v, m.t[:, ::-1] if s < 0 else m.t, n, m.c, m.s, m.b, m.w))

    # ---- the mouth: a closed smile, and an open one for words
    mw, my, ml, mu = S['mouth']; u = np.linspace(-1, 1, 25); curve = lambda u: my + mu * np.abs(u) ** 2.1
    seam = front(u * mw, curve(u)); fall = (1 - np.abs(u) ** 2.4).clip(0.0)
    lowl = seam + np.column_stack([0 * u, -ml * 0.85 * fall, 0 * u]); lowl = front(lowl[:, 0], lowl[:, 1]); lowl[:, 2] += 0.0006
    upl = seam + np.column_stack([0 * u, ml * 0.5 * fall * (1 - 0.35 * np.exp(-(u / 0.13) ** 2)), 0 * u]); upl = front(upl[:, 0], upl[:, 1]); upl[:, 2] += 0.0008
    face.append(tube(P(lowl), hs * (ml * 0.95 * fall + 0.0003), 'lips', wd, flat=0.7, sides=10, shade=1.06)); face.append(tube(P(upl), hs * (ml * 0.68 * fall + 0.0003), 'lips', wd, flat=0.65, sides=10, shade=0.9))
    sl = front(u * mw * 1.06, curve(u * 1.03)); sl[:, 2] -= 0.0006 + ml * 0.35 * fall; face.append(tube(P(sl), hs * (0.0008 + 0.0009 * fall + 0.0007 * np.abs(u) ** 6), 'mouth', wd, sides=6))
    wm = on('mouth'); r = np.linspace(0, 1, 9)[:, None]
    def grin(a, b, lift, slot, shade=None, k=1.0):
        t = u[None] * k; ytop = curve(t) + 0.003; ybot = ytop - 0.027 * (1 - np.abs(t) ** 2.2) ** 0.6
        y = ytop + (ybot - ytop) * mix(a, b, r); g = front(np.broadcast_to(t * mw * 0.96, y.shape), y); g[..., 2] -= lift + ml * 0.75; return sheet(P(g), slot, wm, shade, flip=True)
    face += [grin(-0.04, 1.06, 0.0012, 'mouth'), grin(0.0, 0.3, 0.0022, 'white', k=0.9), grin(0.62, 0.99, 0.0020, 'tongue', k=0.62)]
    for m in face:
        d = (m.n * (m.v - A(0, ey, 0.0))).sum(1)
    parts['face'] = join(*face)
    jo['eyes'] = P(A(0, ec[1], ec[2] - 0.02)); jo['mouth'] = P(A(0, my - 0.004, front(0.0, my)[..., 2].item()))

    # ---- arms and hands
    r = S['arm']
    armf = either(cone(a1, e1, r[0], r[1]), cone(e1, mix(e1, h1, 0.35), r[1], r[2]), cone(mix(e1, h1, 0.35), h1 + df * 0.012, r[2], r[3]), k=0.02)
    hk = S['hand']; n_ = unit(A(-np.cos(S['pose']), -np.sin(S['pose']), 0.0)); zz = A(0, 0, 1.0); hp = lambda a, b, c: h1 + (df * a + n_ * b + zz * c) * hk
    R = np.column_stack([df, n_, np.cross(df, n_)])
    fingers = []
    for c, l, r0 in ((-0.026, 0.044, 0.0150), (0.0, 0.050, 0.0155), (0.026, 0.042, 0.0145)):
        fingers.append(chain([hp(0.074, 0, c), hp(0.074 + l * 0.52, 0.006, c * 1.04), hp(0.074 + l * 0.98, 0.021, c * 1.02)], A(r0, r0 * 1.02, r0 * 0.98) * hk))
    palm = either(egg(hp(0.05, 0.001, 0), A(0.046, 0.0225, 0.0420) * hk, R), cone(h1, hp(0.045, 0, 0), r[3] * 0.98, 0.021 * hk), k=0.02)
    thumb = chain([hp(0.022, 0.006, -0.024), hp(0.052, 0.013, -0.046), hp(0.079, 0.017, -0.050)], A(0.0170, 0.0155, 0.0140) * hk)
    hand = either(either(palm, either(*fingers, k=0.0045), k=0.012), thumb, k=0.012)
    arm_all = twin(either(armf, hand, k=0.02)); reach = h1 + df * 0.17
    blo, bhi = (-reach[0] - 0.05, reach[1] - 0.05, -0.16), (reach[0] + 0.05, S['sh'] + 0.08, 0.1)

    # ---- tops. Loose and simple, with bands and seams for detail
    base, hem = ys[0], S['hem']
    def sleeve(to, r0, r1, r2): 
        """A sleeve down to `to`: 0 at the shoulder, 1 at the elbow, 2 at the wrist."""
        end = mix(a1, e1, to) if to <= 1 else mix(e1, h1, to - 1); d = dr if to <= 1 else df
        f = cone(a1 - dr * 0.02, end + d * 0.05, r0, r1) if to <= 1 else either(cone(a1 - dr * 0.02, e1, r0, r1), cone(e1, end + d * 0.05, r1, r2), k=0.03)
        return both(f, plane(end, d), k=0.008), end, d
    def band(f, end, d, w_, out, k=0.005): return both(grow(f, out), plane(end + d * 0.004, d), plane(end - d * w_, -d), k=k)
    def top_part(slv, extra=(), under=None, puff=0.0, fold=0.0, open_=False, sw=0.021, collar=True):
        s, end, d = slv
        ripple = (lambda p, a: 0.0035 * fold * np.sin(p[:, 1] * 95 + np.sin(a * 2.2) * 2) * sm(hem + 0.17, hem + 0.05, p[:, 1])) if fold else None
        body = column(ys, bx + puff, bz + puff, cz, wave=ripple); body = both(body, slab(hem, 9), k=0.012); body = both(body, plane((0, S['sh'] + 0.050, 0.0), (0, 1, 0.30)), k=0.01)
        f = either(body, twin(s), k=0.035)
        L_ = [(f, 'top'), (both(grow(column(ys, bx + puff, bz + puff, cz), 0.0035), slab(hem - 0.002, hem + sw), k=0.005), 'trim'), (twin(band(s, end, d, sw, 0.0035)), 'trim')]
        if collar: L_.append((torus((0, S['sh'] + 0.043, 0.010), S['neck'] * 1.40, 0.0095, tilt=-0.30, sq=(1.10, 1.0), sy=1.25), 'trim'))
        L_ += list(extra); allf = either(*[q for q, _ in L_])
        return [solid(q, blo[:1] + (hem - 0.04, -0.2), (bhi[0], S['sh'] + 0.13, 0.2), 0.0062 if slot == 'top' else 0.0046, slot, w_top, ao=allf, hide=(f if q is not f else under)) for q, slot in L_], allf
    t_s = S['tee']; tee, teef = top_part(sleeve(0.62, *t_s, 0), sw=0.016)
    parts['top:tee'] = join(*tee)
    parts['arms'] = solid(arm_all, blo, bhi, 0.0050, 'skin', w_top, ao=either(arm_all, teef), hide=twin(sleeve(0.62, *t_s, 0)[0]))
    l_s = S['long']; sl_ = sleeve(1.93, *l_s); knit, knitf = top_part(sl_, puff=0.004, sw=0.03)
    parts['top:sweater'] = join(*knit)
    hand_all = twin(either(hand, both(armf, plane(mix(e1, h1, 0.8), -df)), k=0.02))
    parts['hands'] = solid(hand_all, blo, (bhi[0], h1[1] + 0.06, 0.1), 0.0046, 'skin', w_top, ao=either(hand_all, knitf))
    # A hoodie: hood at the back, pocket, cords.
    hoodring = either(torus((0, S['sh'] + 0.066, 0.022), S['neck'] * 1.45, 0.021, tilt=-0.34, sq=(1.12, 1.12), sy=1.0), egg((0, S['sh'] + 0.03, 0.088), (0.082, 0.062, 0.032), rx(-0.35)), k=0.03)
    puffy = column(ys, bx + 0.010, bz + 0.010, cz); py = hem + 0.05
    pocket = both(grow(puffy, 0.006), slab(py, py + 0.08), lambda p: np.abs(p[:, 0]) - (0.092 if man else 0.078) + (p[:, 1] - py).clip(0) * 0.36, lambda p: p[:, 2], k=0.006)
    cords = twin(lambda p: chain([(0.022, S['sh'] + 0.036, -0.085), (0.026, S['sh'] - 0.03, -0.122), (0.027, S['sh'] - 0.085, -0.13)], (0.0036, 0.0036, 0.0048))(np.column_stack([p[:, :2], np.maximum(p[:, 2], -9)]))) 
    def cord(p):  # lies on the chest, whatever the build
        q = p.copy(); return q
    hood, hoodf = top_part(sleeve(1.93, l_s[0] + 0.004, l_s[1] + 0.005, l_s[2] + 0.004), extra=[(hoodring, 'top'), (pocket, 'top')], under=grow(pocket, -0.004), puff=0.010, sw=0.032, collar=False)
    cx = np.linspace(0, 1, 10); cy = S['sh'] + 0.035 - 0.115 * cx
    fr = PchipInterpolator(ys, -(bz + 0.010) + cz); cp = np.column_stack([0.026 + 0.004 * cx, cy, fr(cy) - 0.003 + 0.002 * cx])
    for s in (1, -1): hood.append(tube(cp * A(s, 1, 1), np.r_[np.full(8, 0.0034), 0.0052, 0.0052], 'white', w_top))
    parts['top:hoodie'] = join(*hood)
    # A jacket worn open over a white shirt.
    out = column(ys, bx + 0.016, bz + 0.016, cz); wide = lambda p: np.abs(p[:, 0]) - (0.034 + 0.03 * sm(hem + 0.12, S['sh'], p[:, 1]) + 0.012 * sm(hem + 0.12, hem, p[:, 1])); gap = lambda p: np.maximum(wide(p), p[:, 2])
    js, jend, jd = sleeve(1.9, l_s[0] + 0.006, l_s[1] + 0.004, l_s[2] + 0.004); jh = hem - 0.012
    shell = either(both(out, slab(jh, 9), plane((0, S['sh'] + 0.055, 0), (0, 1, 0.1)), k=0.012), twin(js), k=0.035); shell = without(shell, gap, k=0.006)
    shirt = both(column(ys, bx - 0.001, bz - 0.001, cz), slab(hem + 0.004, 9), plane((0, S['sh'] + 0.048, 0), (0, 1, 0.30)), k=0.008)
    cuffs = twin(band(js, jend, jd, 0.032, 0.0035)); jhem = without(both(grow(out, 0.004), slab(jh - 0.002, jh + 0.034), k=0.006), gap, k=0.005)
    col = without(torus((0, S['sh'] + 0.056, 0.008), S['neck'] * 1.42, 0.0165, tilt=-0.24, sq=(1.06, 1.1), sy=1.35), lambda p: np.maximum(np.abs(p[:, 0]) - 0.04, p[:, 2]), k=0.01)
    jf = either(shell, shirt, col); bb = (blo[:1] + (hem - 0.05, -0.2), (bhi[0], S['sh'] + 0.13, 0.2))
    jk = [solid(shell, *bb, 0.0062, 'top', w_top, ao=jf), solid(both(shirt, lambda p: wide(p) - 0.014, lambda p: p[:, 2] + 0.02), *bb, 0.0062, 'white', w_top, ao=jf), solid(cuffs, *bb, 0.0050, 'trim', w_top, ao=jf, hide=shell), solid(jhem, *bb, 0.0050, 'trim', w_top, ao=jf, hide=shell), solid(col, *bb, 0.0050, 'trim', w_top, ao=jf, hide=shell)]
    jk.append(solid(torus((0, S['sh'] + 0.041, 0.009), S['neck'] * 1.38, 0.0085, tilt=-0.30, sq=(1.10, 1.0)), *bb, 0.0050, 'white', w_top, ao=jf, dark=0.93))
    parts['top:jacket'] = join(*jk)

    # ---- below the belt
    hip, knee, lg = S['hip'], S['knee'], S['leg']; belt = hem + 0.03
    tz = 0.006; K = lambda y: np.interp(y, [0.0, knee, hip], [S['footx'], S['kneex'], S['legx']])
    hy, hx, hz_ = [np.array(q) for q in zip(*S['seat'])]; seat = both(column(hy, hx, hz_, S['seatz']), slab(hy[0], belt), k=0.01)
    def trousers(r0, r1, r2, end):
        pts = [(K(hip - 0.045), hip - 0.045, tz), (K(knee), knee, tz - 0.003), (K(0.0), 0.0, tz + 0.006)]
        f = either(cone(pts[0], pts[1], r0, r1), cone(pts[1], pts[2], r1, r2), k=0.02); return both(f, slab(end, 9), k=0.006)
    def pants(rs, end, cuff_h, cuff_out):
        one = trousers(*rs, end); f = either(seat, twin(one), k=0.024)
        cu = twin(both(grow(trousers(*rs, -9), cuff_out), slab(end - 0.003, end + cuff_h), k=0.006))
        waist = both(grow(column(hy, hx, hz_, S['seatz']), 0.003), slab(belt - 0.028, belt), k=0.004); allf = either(f, cu)
        q = [solid(f, (-0.25, end - 0.03, -0.18), (0.25, belt + 0.03, 0.19), 0.0060, 'legs', w_legs, ao=allf), solid(cu, (-0.25, end - 0.03, -0.18), (0.25, end + cuff_h + 0.04, 0.19), 0.0048, 'cuff', w_legs, ao=allf, hide=f)]
        return join(*q), allf
    parts['legs:jeans'], _ = pants(lg['jeans'], S['ankle'], 0.036, 0.0055)
    parts['legs:shorts'], shortf = pants(lg['shorts'], knee + 0.055, 0.022, 0.004)
    sy = [knee + 0.06, hip - 0.1, hip, belt]; sk = S['skirt']
    pleat = lambda p, a: 0.0075 * (np.abs(((a * 11 / np.pi) % 2) - 1) - 0.5) * 2 * sm(belt - 0.02, knee + 0.09, p[:, 1])
    skirt = both(column(sy, [sk[0], sk[1], sk[2], sk[3]], [sk[0] * 0.86, sk[1] * 0.85, sk[2] * 0.83, sk[3] * 0.8], S['seatz'], n=2.1, wave=pleat), slab(sy[0], belt), k=0.006)
    ws = lambda p: w_legs(p, 0.92, 0.1, False)
    parts['legs:skirt'] = join(solid(skirt, (-0.3, sy[0] - 0.03, -0.27), (0.3, belt + 0.03, 0.28), 0.0060, 'legs', ws), solid(both(grow(skirt, 0.003), slab(belt - 0.03, belt - 0.002), k=0.004), (-0.3, belt - 0.05, -0.27), (0.3, belt + 0.03, 0.28), 0.0050, 'cuff', ws, hide=skirt))
    q = lg['skin']; calf = mix(knee, 0.08, 0.32)
    limb = either(cone((K(hip - 0.05), hip - 0.05, tz), (K(knee), knee, tz - 0.004), q[0], q[1]), cone((K(knee), knee, tz - 0.004), (K(calf), calf, tz + 0.010), q[1], q[2]), cone((K(calf), calf, tz + 0.010), (K(0.05), 0.05, tz + 0.008), q[2], q[3]), k=0.022)
    sock = both(grow(limb, 0.0045), slab(0.05, S['sock']), k=0.005)
    def shank(to, over): return join(solid(twin(both(limb, slab(0.1, to))), (-0.2, 0.05, -0.12), (0.2, to + 0.03, 0.14), 0.0056, 'skin', w_legs, ao=over), solid(twin(sock), (-0.2, 0.03, -0.12), (0.2, S['sock'] + 0.03, 0.14), 0.0056, 'white', w_legs))
    parts['legs'] = shank(knee + 0.12, either(twin(limb), shortf)); parts['shins'] = shank(knee + 0.12, either(twin(limb), skirt))

    # ---- sneakers with thick soles
    fk = S['foot']
    def foot(p): return ((p - A(S['footx'], 0, 0.012)) @ ry(0.12)) / fk
    def oval(p, r): t = np.clip((p[:, 2] - 0.045) / -0.16, 0, 1); return np.hypot(p[:, 0] - 0.004 * np.sin(np.pi * t), p[:, 2] - (0.045 - 0.16 * t)) - (0.041 + 0.012 * sm(0, 1, t)) - r
    solef = lambda p: both(lambda q: oval(q, 0.006), lambda q: 0.004 * sm(-0.06, -0.17, q[:, 2]) - q[:, 1] + 0.001, lambda q: q[:, 1] - 0.034 - 0.006 * sm(-0.09, -0.16, q[:, 2]), k=0.012)(foot(p)) * fk
    upper = either(cone((0, 0.058, 0.040), (0.003, 0.046, -0.108), 0.0425, 0.0455), cone((0, 0.06, 0.028), (0, 0.112, 0.026), 0.045, 0.047), k=0.045)
    upper = both(upper, lambda q: q[:, 1] - 0.123 + 0.012 * sm(0.03, -0.03, q[:, 2]), lambda q: 0.02 - q[:, 1], k=0.012); up_ = lambda p: upper(foot(p)) * fk
    capf = lambda p: both(grow(upper, 0.003), lambda q: q[:, 2] + 0.103 - 0.6 * (q[:, 0] - 0.003) ** 2 * 10, k=0.006)(foot(p)) * fk
    tongue = lambda p: both(grow(cone((0, 0.075, -0.03), (0, 0.132, 0.004), 0.024, 0.026, (A(0, 0.5, -0.86), 0.45)), 0.002), lambda q: q[:, 1] - 0.137, k=0.008)(foot(p)) * fk
    def lace(p):
        q = foot(p); d = np.full(len(p), 9.0)
        for z, y, w_ in ((-0.075, 0.0885, 0.021), (-0.052, 0.0965, 0.0225), (-0.030, 0.1060, 0.024)): d = np.minimum(d, chain([(-w_, y - 0.011, z + 0.004), (0, y + 0.0005, z), (w_, y - 0.011, z + 0.004)], (0.0046, 0.0052, 0.0046))(q))
        return d * fk
    heel = lambda p: both(grow(upper, 0.0035), lambda q: 0.062 - q[:, 2], lambda q: 0.05 - q[:, 1], lambda q: np.abs(q[:, 0]) - 0.017, k=0.005)(foot(p)) * fk
    sf = either(solef, up_); b0, b1 = (-S['footx'] - 0.09, -0.01, -0.21), (S['footx'] + 0.09, 0.17, 0.12)
    parts['shoes'] = join(*[solid(twin(f), b0, b1, c, slot, w_foot, ao=twin(sf), hide=h) for f, c, slot, h in ((solef, 0.0052, 'sole', None), (up_, 0.0052, 'shoes', twin(solef)), (capf, 0.0046, 'sole', twin(solef)), (tongue, 0.0046, 'shoes', twin(up_)), (lace, 0.0036, 'white', None), (heel, 0.0046, 'sole', twin(up_)))])

    # ---- hair: big, clean locks that sweep somewhere
    cap = either(egg((0, 0.042, 0.010), (0.122, 0.120, 0.124)), egg((0, -0.03, 0.028), (0.112, 0.092, 0.100)), k=0.05)
    def lock(pts, r, flat=None, n=11, tip=0.12, root=0.55, fat=0.4):
        p = spline(pts, n); t = np.linspace(0, 1, n); w_ = np.where(t < fat, mix(root, 1, sm(0, fat, t)), mix(1, tip, sm(fat, 1, t) ** 1.1)); return p, r * w_, flat
    def locks(ls, k=0.007):
        fs = [(p.min(0) - r.max() - 0.03, p.max(0) + r.max() + 0.03, chain(list(p), list(r), fl)) for p, r, fl in ls]
        def f(p):
            d = np.full(len(p), 0.05)
            for lo_, hi_, g in fs:
                i = np.nonzero(((p > lo_) & (p < hi_)).all(1))[0]
                if not len(i): continue
                e = g(p[i]); c = d[i]; h = np.maximum(k - np.abs(c - e), 0) / k; d[i] = np.minimum(c, e) - h * h * k / 4
            return d
        return f
    def line(p, brow, temple, nape, soft=0.012):
        """The hairline: hair grows where this is negative."""
        a = np.abs(np.arctan2(p[:, 0], -(p[:, 2] - 0.012))); y = np.interp(a, [0, 0.55, 1.0, 1.25, 1.42, 1.62, 1.95, 2.3, np.pi], [brow, brow - 0.003, temple, temple - 0.03, -0.022, 0.022, 0.0, nape + 0.02, nape]); return y - p[:, 1]
    def hair(key, f, box_=((-0.2, -0.36, -0.2), (0.2, 0.33, 0.24)), cell=0.0052, extra=None):
        g = head_at(f); m = solid(g, H + A(*box_[0]) * hs, H + A(*box_[1]) * hs, cell, 'hair', wd, ao=either(g, head_at(skull)), hide=head_at(grow(skull, 0.004)))
        q = (m.v - H) / hs; m.s = np.clip(m.s ** 1.25 * mix(0.82, 1.16, sm(-0.12, 0.17, q[:, 1])), 0.3, 1.4); parts['hair:' + key] = join(m, extra) if extra is not None else m
    side = lambda t, y=0.0, z=0.0: (0, 0, 0)
    out_ = lambda a, y, k=1.0: A(np.sin(a) * 0.119 * k * np.sqrt(max(0.02, 1 - ((y - 0.047) / 0.121) ** 2)), y, 0.012 - np.cos(a) * 0.129 * k * np.sqrt(max(0.02, 1 - ((y - 0.047) / 0.121) ** 2)))  # on the skull: angle from the face, height
    angle = lambda p: np.arctan2(p[:, 0], -(p[:, 2] - 0.012))
    def combed(f, n, deep, to=0.0):
        """Broad, soft grooves running down from the crown (`to` turns them)."""
        return lambda p: f(p) + deep * (0.5 + 0.5 * np.cos(n * angle(p) + to * p[:, 1])) ** 3 * sm(0.155, 0.10, p[:, 1])
    short = both(grow(cap, 0.011), lambda p: line(p, 0.084, 0.046, -0.080), k=0.010)
    # Swept: one big wave over the forehead, short sides.
    ls = [lock([(x0 * 0.9, 0.070, 0.128), (x0 * 1.15, 0.140, 0.075), (x1 * 1.12, 0.168 - abs(x0) * 0.35, -0.010), (x1, 0.172 - abs(x0) * 0.25, -0.085), (x2, 0.146, -0.136), (x3, 0.104, -0.120)], q, fat=0.68, tip=0.30, root=0.62, n=17) for x0, x1, x2, x3, q in ((-0.078, -0.072, -0.046, 0.006, 0.032), (-0.028, -0.024, 0.004, 0.044, 0.036), (0.026, 0.026, 0.048, 0.078, 0.036), (0.074, 0.068, 0.076, 0.084, 0.032))]
    hair('swept', either(combed(both(grow(cap, 0.015), lambda p: line(p, 0.084, 0.046, -0.084), k=0.012), 11, 0.005), locks(ls, 0.012), k=0.022))
    # Crop: neat and short, thicker on top, combed forward to one side.
    lid = combed(both(grow(cap, 0.021), lambda p: mix(0.078 + 0.16 * p[:, 0], 0.02, sm(-0.03, 0.09, p[:, 2])) - p[:, 1], k=0.045), 9, 0.006, 8)
    tuft = locks([lock([(0.01, 0.150, 0.06), (0.0, 0.184, 0.035), (-0.012, 0.200, 0.005)], 0.020, fat=0.35, tip=0.2), lock([(0.02, 0.150, 0.06), (0.028, 0.180, 0.045), (0.040, 0.192, 0.022)], 0.017, fat=0.35, tip=0.2)], 0.008)
    hair('crop', either(short, lid, tuft, k=0.016))
    # Curly: a cloud of big round curls.
    big = []
    for i in range(46):
        y = 1 - 1.60 * (i + 0.5) / 46; a = i * 2.399963; ab = abs((a + np.pi) % (2 * np.pi) - np.pi); r_ = np.sqrt(max(0, 1 - y * y))
        c = A(0, 0.050, 0.018) + A(np.sin(a) * r_ * 0.130, y * 0.130, -np.cos(a) * r_ * 0.136); limit = np.interp(ab, [0, 0.6, 1.05, 1.4, 1.9, np.pi], [0.122, 0.112, 0.066, 0.026, -0.02, -0.055])
        if c[1] >= limit: big.append((np.array([c, c * 1.001]), np.full(2, 0.041 + 0.005 * np.sin(i * 7.3)), None))
    hair('curly', either(both(grow(cap, 0.018), lambda p: line(p, 0.092, 0.052, -0.080), k=0.012), locks(big, 0.012), k=0.012))
    # A side parting: two smooth sweeps of hair that frame the face.
    def sweeps(px, low, r0=0.036): return [lock([(px, 0.140, 0.04), (px + s * 0.012, 0.158, -0.055), (px + s * w1, 0.128, -0.112), (s * 0.112, 0.052, -0.078), (s * 0.134, -0.045, -0.024), (s * 0.132, low, 0.022)], r0 * 1.1, fat=0.62, tip=0.45, n=19) for s, w1 in ((-1, 0.050), (1, 0.082))]
    def mane(ys_, w_, d_, z_, n=2.4): return both(column(ys_, w_, d_, z_, n=n), slab(ys_[0], ys_[-1]), k=0.035)
    top = lambda t: both(grow(cap, t), lambda p: line(p, 0.094, 0.050, -0.20), k=0.012)
    # Long: smooth and full, turned in at the ends, resting on the shoulders.
    m0 = mane([-0.215, -0.17, -0.08, 0.02, 0.09], [0.128, 0.142, 0.142, 0.138, 0.120], [0.050, 0.060, 0.068, 0.085, 0.090], [0.062, 0.060, 0.050, 0.036, 0.024])
    hair('long', either(combed(either(top(0.020), m0, k=0.03), 9, 0.007), locks(sweeps(-0.034, -0.165), 0.012), k=0.016), box_=((-0.2, -0.26, -0.2), (0.2, 0.23, 0.2)), cell=0.0056)
    # Bob: a round shape to the jaw, with a full fringe.
    m1 = mane([-0.108, -0.07, 0.0, 0.07, 0.12], [0.126, 0.150, 0.150, 0.140, 0.115], [0.078, 0.092, 0.098, 0.100, 0.09], [0.034, 0.034, 0.030, 0.024, 0.02])
    fringe = both(both(grow(cap, 0.020), lambda p: 0.052 + 0.9 * np.abs(p[:, 0]) ** 1.7 * -0.9 - p[:, 1], k=0.016), lambda p: p[:, 2] + 0.0, k=0.01)
    hair('bob', either(combed(either(top(0.020), m1, k=0.03), 10, 0.006), combed(fringe, 11, 0.006), k=0.012), box_=((-0.2, -0.15, -0.2), (0.2, 0.23, 0.2)))
    # Combed back, for a bun and a ponytail, with a soft lock at each temple.
    sleek = combed(both(grow(cap, 0.013), lambda p: line(p, 0.090, 0.054, -0.085), k=0.012), 13, 0.004)
    sleek = either(sleek, locks([lock([(-0.03, 0.140, -0.05), (0.02, 0.130, -0.104), (0.075, 0.086, -0.098), (0.112, 0.020, -0.058)], 0.026, fat=0.55, tip=0.35, n=12), lock([(-0.03, 0.140, -0.05), (-0.062, 0.120, -0.092), (-0.108, 0.045, -0.066)], 0.024, fat=0.55, tip=0.35, n=10)], 0.01), k=0.014)
    ringw = lambda c, R_, r_, tilt: solid(head_at(torus(c, R_, r_, tilt=tilt)), H + (A(*c) - 0.07) * hs, H + (A(*c) + 0.07) * hs, 0.0046, 'trim', wd)
    bc = A(0, 0.196, 0.070)
    hair('bun', either(sleek, lambda p: egg(bc, (0.058, 0.050, 0.058))(p) + 0.004 * (0.5 + 0.5 * np.cos(3 * np.arctan2(p[:, 0], p[:, 2] - 0.07) + 45 * (p[:, 1] - 0.19))) ** 2, k=0.004), box_=((-0.2, -0.2, -0.2), (0.2, 0.28, 0.24)), extra=ringw((0, 0.157, 0.058), 0.038, 0.010, 0.35))
    tail = locks([lock([(0, 0.105, 0.120), (0, 0.128, 0.180), (0, 0.055, 0.226), (0, -0.045, 0.208), (0.004, -0.125, 0.205)], 0.050, fat=0.5, tip=0.16, n=15)], 0.02)
    hair('pony', either(sleek, tail, k=0.004), box_=((-0.2, -0.2, -0.2), (0.2, 0.22, 0.3)), extra=ringw((0, 0.112, 0.134), 0.027, 0.011, 1.25))

    # ---- write
    out = {'joints': {k: [round(float(x), 4) for x in q] for k, q in jo.items()}, 'height': round(float(ey + 0.165 * hs), 3), 'parts': {}}
    for k, m in parts.items():
        i = np.argsort(-m.w, axis=1)[:, :4]; w_ = np.take_along_axis(m.w, i, 1); w_ = w_ / w_.sum(1, keepdims=True); i = np.where(w_ > 0, i, 0)
        out['parts'][k] = {'v': m.v.round(5).ravel().tolist(), 'n': m.n.round(3).ravel().tolist(), 't': m.t.ravel().tolist(), 'j': i.ravel().tolist(), 'w': w_.round(3).ravel().tolist(), 'c': m.c.tolist(), 's': m.s.round(3).tolist(), 'b': m.b.round(3).tolist(), 'k': m.k.tolist()}
        print(name, k, len(m.v), len(m.t), flush=True)
    return out

people = {
    'man': dict(head=1.42, headz=0.0, eyes=1.425, neck=0.050, sh=1.140, shx=0.136, hip=0.700, knee=0.385, legx=0.076, kneex=0.086, footx=0.094, upper=0.200, fore=0.180, pose=0.46, hem=0.715, ankle=0.085, sock=0.165,
        torso=[(0.69, .158, .127, .008), (0.78, .154, .123, .006), (0.90, .149, .118, .004), (1.00, .149, .113, .003), (1.075, .143, .100, .006), (1.125, .116, .080, .010), (1.175, .078, .062, .012), (1.24, .054, .053, .010)],
        seat=[(0.63, .146, .112), (0.71, .146, .112), (0.79, .136, .104)], seatz=0.008, skirt=(0.20, 0.18, 0.15, 0.138),
        jaw=(0.112, 0.082, 0.050), nose=0.0150, blush=0.55, eye=(0.0315, 0.0390, 0.0262), lids=(0.84, 0.92, 0.03), lash=0.0024, brow=(0.0080, 0.0520, 0.040, 0.0080), mouth=(0.0330, -0.0800, 0.0024, 0.0130),
        arm=(0.044, 0.0385, 0.0385, 0.0310), hand=1.14, tee=(0.055, 0.066), long=(0.054, 0.052, 0.048), foot=1.18,
        leg=dict(jeans=(0.074, 0.068, 0.068), shorts=(0.076, 0.086, 0.092), skin=(0.066, 0.0510, 0.0530, 0.040))),
    'woman': dict(head=1.40, headz=0.0, eyes=1.368, neck=0.042, sh=1.090, shx=0.110, hip=0.685, knee=0.378, legx=0.069, kneex=0.074, footx=0.080, upper=0.190, fore=0.170, pose=0.45, hem=0.705, ankle=0.090, sock=0.150,
        torso=[(0.68, .142, .118, .010), (0.75, .131, .107, .008), (0.84, .113, .094, .004), (0.93, .114, .095, .000), (1.00, .116, .093, .000), (1.045, .107, .080, .006), (1.080, .090, .066, .010), (1.125, .060, .052, .011), (1.18, .046, .046, .010)],
        seat=[(0.62, .134, .108), (0.69, .132, .107), (0.77, .113, .092)], seatz=0.010, skirt=(0.215, 0.180, 0.140, 0.116),
        jaw=(0.106, 0.080, 0.038), nose=0.0120, blush=0.85, eye=(0.0335, 0.0420, 0.0285), lids=(0.90, 0.94, 0.06), lash=0.0032, brow=(0.0054, 0.0580, 0.036, 0.0090), mouth=(0.0270, -0.0790, 0.0032, 0.0115),
        arm=(0.036, 0.0320, 0.0320, 0.0265), hand=1.02, tee=(0.046, 0.055), long=(0.045, 0.045, 0.042), foot=1.04,
        leg=dict(jeans=(0.069, 0.058, 0.057), shorts=(0.071, 0.080, 0.085), skin=(0.061, 0.0450, 0.0480, 0.0345))),
}
if __name__ == '__main__':
    from concurrent.futures import ProcessPoolExecutor
    with ProcessPoolExecutor(2) as pool: done = dict(zip(people, pool.map(person, people, people.values())))
    json.dump({'slots': SLOT, 'jointNames': JOINTS, 'people': done}, open(sys.argv[1], 'w'))
