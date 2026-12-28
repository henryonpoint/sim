/**
 * Everyday hair, in two halves that go with one another: what lies over the forehead, and the rest.
 * It is combed here, lock by lock, from a parting down over the head. Only two bangs are taken from the drawn characters.
 * Everything is measured from the head joint, before the head is made its final size.
 */
import { KIND, SLOT, vrm, wear } from './bodies.mjs';
import { Ray, Vector3 } from 'three';
import { join, mix, smoothNormals, ss, surface } from './kit.mjs';

const { PI, sin, cos, hypot, max, min, abs } = Math;
const span = (...r) => r.flatMap((x) => (Array.isArray(x) ? Array.from({ length: x[1] - x[0] + 1 }, (_, i) => x[0] + i) : [x]));
const HIS = [0, -0.007, -0.006];

export function hairs(dir) {
  const from = (file, list) => {
    const o = vrm(dir, file), h = o.at.head, off = /male$|fumiriya/.test(file) && !/female/.test(file) ? HIS : [0, 0, 0];
    const all = o.pieces.filter((p) => /^Hair\d/.test(p.mesh)); let wide = 1; for (const p of all) for (let i = 0; i < p.uv.length; i += 2) wide = max(wide, p.uv[i]);
    return join(...(list ? span(...list).map((k) => all.find((q) => q.k === k)) : all).map((p) => { const uv = Float64Array.from(p.uv, (x, i) => (i % 2 ? x : x / wide)); return { v: Float64Array.from(p.v, (x, i) => x - h[i % 3] - off[i % 3]), n: Float64Array.from(p.n), uv, f: [...p.f] }; }));
  };
  const put = (p) => { const q = wear(p, SLOT.hair, SLOT.tips, KIND.hair); q.cell = 'hair'; return q; };
  const move = (p, fn) => { const q = join(p); for (let i = 0; i < q.v.length / 3; i++) { const r = fn([q.v[i * 3], q.v[i * 3 + 1], q.v[i * 3 + 2]], i); for (let a = 0; a < 3; a++) q.v[i * 3 + a] = r[a]; } return q; };

  /** One lock along a path: flat where it lies on the head, thick in the middle, pointed at the end. */
  const lock = (path, wide, deep = 0.35, { steps = 14, tip = 0.05, root = 0.5, u0 = 0.05, twist = 0, sides = 6 } = {}) => {
    const at = (t) => { const k = t * (path.length - 1), i = min(path.length - 2, Math.floor(k)), f = k - i, P = (j) => path[max(0, min(path.length - 1, j))], [a, b, c, d] = [P(i - 1), P(i), P(i + 1), P(i + 2)]; return [0, 1, 2].map((q) => 0.5 * (2 * b[q] + (c[q] - a[q]) * f + (2 * a[q] - 5 * b[q] + 4 * c[q] - d[q]) * f * f + (3 * b[q] - a[q] - 3 * c[q] + d[q]) * f ** 3)); };
    const v = [], uv = [], f = [];
    for (let s = 0; s <= steps; s++) {
      const t = s / steps, p = at(t), q = at(min(1, t + 0.02)), o = at(max(0, t - 0.02)), dir = unit(sub(q, o)), out = unit(sub(p, [0, 0.07, -0.02])), side = unit(cross(dir, out)), up = cross(side, dir);
      const w = wide * mix(root, 1, ss(0, 0.3, t)) * mix(1, tip, ss(0.55, 1, t) ** 1.3), a0 = twist * t;
      for (let k = 0; k <= sides; k++) { const a = a0 + (k / sides) * 2 * PI, x = cos(a) * w * 0.5, y = sin(a) * w * 0.5 * deep; v.push(...[0, 1, 2].map((i) => p[i] + side[i] * x + up[i] * y)); uv.push(u0 + (k / sides) * 0.4, mix(0.03, 0.98, t)); }
    }
    for (let s = 0; s < steps; s++) for (let k = 0; k < sides; k++) { const a = s * (sides + 1) + k, b = a + sides + 1; f.push(a, a + 1, b, a + 1, b + 1, b); }
    const m = smoothNormals({ v: Float64Array.from(v), n: new Float64Array(v.length), uv: Float64Array.from(uv), f });
    // Its outside is out: the inside of hair is drawn darker.
    let way = 0; for (let s = 1; s < steps; s++) { const p = at(s / steps); for (let k = 0; k <= sides; k++) { const i = (s * (sides + 1) + k) * 3; way += [0, 1, 2].reduce((q, a) => q + (v[i + a] - p[a]) * m.n[i + a], 0); } }
    if (way < 0) { for (let i = 0; i < m.n.length; i++) m.n[i] *= -1; for (let i = 0; i < f.length; i += 3) [f[i], f[i + 1]] = [f[i + 1], f[i]]; }
    return m;
  };
  let seed = 7; const rnd = () => { seed = (seed * 16807) % 2147483647; return seed / 2147483647; }, r = (a, b) => a + rnd() * (b - a);
  // The real head, measured from its middle in every direction, smoothed a little.
  const C = [0, 0.088, -0.012], NA = 72, NE = 36, reach = (() => {
    const o = vrm(dir, 'base_female'), h = o.at.head, all = surface(join(...o.pieces.filter((p) => /HairBack|Face_00_SKIN/.test(p.name)).map((p) => ({ v: Float64Array.from(p.v, (x, i) => x - h[i % 3]), n: Float64Array.from(p.n), f: [...p.f] })))), ray = new Ray(new Vector3(...C));
    let t = Float64Array.from({ length: NA * (NE + 1) }, (_, i) => { const a = ((i % NA) / NA) * 2 * PI, e = (Math.floor(i / NA) / NE - 0.5) * PI; ray.direction.set(sin(a) * cos(e), sin(e), -cos(a) * cos(e)); let far = 0; for (const x of all.bvh.raycast(ray, 2)) if (x.distance < 0.16) far = e < -0.08 ? (x.distance > 0.05 ? min(far || 1, x.distance) : far) : max(far, x.distance); return far || 0.1; });
    for (let k = 0; k < 2; k++) t = t.map((x, i) => { const e = Math.floor(i / NA), q = i % NA; let m = 0; for (const [d, f] of [[-1, 0], [1, 0], [0, -1], [0, 1]]) m += t[min(NE, max(0, e + f)) * NA + ((q + d + NA) % NA)]; return i < NA * NE * 0.46 ? (x + m / 4) / 2 : max(x, m / 4); });
    return ([x, y, z]) => { const a = ((Math.atan2(x, -z) / (2 * PI) + 1) % 1) * NA, e = (Math.asin(max(-1, min(1, y))) / PI + 0.5) * NE, i = Math.floor(a), j = min(NE - 1, Math.floor(e)), T = (u, v) => t[v * NA + (u % NA)]; return mix(mix(T(i, j), T(i + 1, j), a - i), mix(T(i, j + 1), T(i + 1, j + 1), a - i), e - j); };
  })();
  const dirOf = (around, up) => { const a = (around * PI) / 180, e = (up * PI) / 180; return [sin(a) * cos(e), sin(e), -cos(a) * cos(e)]; };
  /** A point on the head: around from the front, up from the ears, and how far out. */
  const skull = (around, up, out = 0) => { const d = dirOf(around, up), R = reach(d) + out; return d.map((x, i) => C[i] + x * R); };

  const out = { fringe: {}, back: {} };
  const F = (id, ...p) => { out.fringe[id] = [put(join(...p))]; }, B = (id, ...p) => { out.back[id] = p.map((x) => x && put(x)); };
  F('blunt', from('avatarsample_g', [[15, 24]]));

  /** A point over the scalp, the shortest way from one place to another. */
  const over = (a, b, t, off) => { const d = unit(a.map((x, i) => mix(x, b[i], t))), R = reach(d) + off; return d.map((x, i) => C[i] + x * R); };
  /** Combed hair takes the light as one shape, not lock by lock. */
  const calm = (p, k = 0.94) => { for (let i = 0; i < p.v.length; i += 3) { const y = p.v[i + 1], d = unit([p.v[i] / 0.1, max(0, y - 0.05) / 0.112, (p.v[i + 2] + 0.022) / 0.112]), n = [0, 1, 2].map((a) => p.n[i + a]); if (n[0] * d[0] + n[1] * d[1] + n[2] * d[2] < -0.2) continue; const m = unit(n.map((x, a) => mix(x, d[a], k))); for (let a = 0; a < 3; a++) p.n[i + a] = m[a]; } return p; };
  /** A smooth surface through neighboring paths, all of the same number of points. */
  const sheet = (paths, turns = 7) => {
    const R = paths[0].length, v = [], uv = [], f = [];
    paths.forEach((p, i) => { const q = (i / (paths.length - 1)) * turns, tri = abs((q % 1) - 0.5) * 2; p.forEach((x, k) => { v.push(...x); uv.push(0.06 + tri * 0.86, mix(0.04, 0.97, k / (R - 1))); }); });
    for (let i = 0; i < paths.length - 1; i++) for (let k = 0; k < R - 1; k++) { const c = i * R + k, d = c + R; f.push(c, d, c + 1, c + 1, d, d + 1); }
    const m = smoothNormals({ v: Float64Array.from(v), n: new Float64Array(v.length), uv: Float64Array.from(uv), f });
    let out2 = 0; for (let i = 0; i < v.length; i += 3) out2 += m.n[i] * v[i] + m.n[i + 2] * (v[i + 2] + 0.012) + m.n[i + 1] * max(0, v[i + 1] - 0.08);
    if (out2 < 0) { for (let i = 0; i < m.n.length; i++) m.n[i] *= -1; for (let i = 0; i < f.length; i += 3) [m.f[i], m.f[i + 1]] = [m.f[i + 1], m.f[i]]; }
    return m;
  };
  /** The same path with its points evenly apart. */
  const even = (p, n) => { const l = [0]; for (let i = 1; i < p.length; i++) l.push(l[i - 1] + hypot(...p[i].map((x, a) => x - p[i - 1][a]))); let j = 0; return Array.from({ length: n }, (_, k) => { const t = (k / (n - 1)) * l.at(-1); while (j < p.length - 2 && l[j + 1] < t) j++; const u = min(1, (t - l[j]) / (l[j + 1] - l[j] || 1)); return p[j].map((x, a) => mix(x, p[j + 1][a], u)); }); };
  const sweep = (list, { wide = 0.034, tip = 0.3, deep = 0.35, lift = 0.012, off = 0.006, land = 1, root = 0.6, keep = 0.94 } = {}) => calm(join(...list.map(([a, b, x = 0, down = 0], i) => { const [p, q] = [dirOf(...a), dirOf(...b)], path = Array.from({ length: 7 }, (_, t) => { const u = t / 6, m = over(p, q, u, min(off, 0.003 + off * ss(0, 0.3, u)) * mix(1, land, u) + (lift + x) * sin(PI * min(1, u * 0.86 + 0.08))); m[1] -= down * u * u; return m; }); return lock(path, wide * r(0.8, 1.15), deep, { root, tip, steps: 10, sides: 5, u0: (i * 0.173) % 0.5 }); })), keep);
  const range = (n, f) => Array.from({ length: n }, (_, i) => f(n === 1 ? 0.5 : i / (n - 1), i));

  // Bangs, and the top of short cuts.
  const band = (p, w) => lock(Array.from({ length: 9 }, (_, i) => { const a = (i / 8) * 2 * PI; return p.map((x, q) => x + [cos(a) * w, sin(a) * w * 0.55, sin(a) * w * 0.8][q]); }), 0.014, 0.9, { tip: 1, root: 1, steps: 16 });
  /** Everything combed back to one place, in one smooth surface, with short loose hairs at the temples. */
  const P1 = skull(180, 34, 0.008), P2 = skull(180, -16, 0.008), P3 = skull(180, 72, 0.006);
  /** A tail from where it is tied: out a little, over, and down. */
  const falls = (p, len, n, wide, wave = 0, out2 = 0.05) => calm(join(...Array.from({ length: n }, (_, i) => { const a = (i / n) * 2 * PI, k = i % 2 ? 1 : 0.5, c = cos(a) * k, d = sin(a) * k, L = len * r(0.86, 1), q = [p[0] + c * 0.006, p[1] + d * 0.006, p[2]]; return lock([q, [p[0] + c * 0.018, p[1] + 0.006 + d * 0.012, p[2] + out2 * 0.6], [p[0] + c * 0.03 + wave * sin(3), p[1] - L * 0.25, p[2] + out2 + d * 0.022], [p[0] + c * 0.032, p[1] - L * 0.6, p[2] + out2 * 0.8 + d * 0.022 + wave], [p[0] + c * 0.014, p[1] - L, p[2] + out2 * 0.6 + d * 0.008]], wide, 0.6, { root: 0.35, tip: 0.1, steps: 14, u0: (i * 0.21) % 0.5 }); })), 0.4);
  B('ponytail', null, falls(P1, 0.3, 14, 0.034, 0.006), tie(band(P1.map((x, i) => x + [0, 0, 0.012][i]), 0.02)));
  B('lowPony', null, falls(P2, 0.2, 12, 0.03, 0.004, 0.022), tie(band(P2.map((x, i) => x + [0, 0, 0.01][i]), 0.017)));
  const bun = (p, R) => join(...Array.from({ length: 9 }, (_, i) => { const t = i / 9, tilt = t * PI, n = 10; return lock(Array.from({ length: n }, (_2, k) => { const a = (k / (n - 1)) * 2 * PI * 0.98 + i, x = cos(a) * R * 0.82, y = sin(a) * R * 0.82 * cos(tilt), z = sin(a) * R * 0.82 * sin(tilt); return [p[0] + x, p[1] + y, p[2] + z]; }), R * 0.95, 0.5, { root: 0.8, tip: 0.5, steps: 16, sides: 5, u0: (i * 0.17) % 0.5 }); }));
  B('topKnot', null, bun([P3[0], P3[1] + 0.026, P3[2] + 0.01], 0.036));
  B('bun', null, bun(skull(180, -8, 0.022), 0.036));
  /** Three strands over and under one another. */
  const plait = (path, wide, turns = 7) => join(...[0, 1, 2].map((s) => lock(Array.from({ length: turns * 4 + 1 }, (_, i) => { const t = i / (turns * 4), k = t * (path.length - 1), j = min(path.length - 2, Math.floor(k)), p = path[j].map((x, q) => mix(x, path[j + 1][q], k - j)), a = t * turns * PI + (s * 2 * PI) / 3, w = wide * mix(1, 0.55, t); return [p[0] + sin(a) * w * 0.5, p[1], p[2] + sin(2 * a) * w * 0.28]; }), wide * 0.72, 0.7, { steps: turns * 6, tip: 0.3, root: 0.7, sides: 5 })));
  B('braid', null, plait([P2, [0, -0.03, 0.118], [0, -0.16, 0.112], [0, -0.3, 0.1]], 0.05, 9));
  /** Small ropes hanging from the scalp all around, for box braids and locs. */
  const ropes = (len, wide, rows, lift = 0.012) => { const list = []; rows.forEach(([up, n, a0], q) => { for (let i = 0; i < n; i++) { const a = mix(-a0, a0, n === 1 ? 0.5 : i / (n - 1)) + 180, s = skull(a, up, 0.004), o = skull(a, max(-4, up - 34), 0.012 + lift), d = skull(a, -10, 0.012 + lift * 1.3), L = len * r(0.84, 1.08); const path = up > 20 ? [s, o, d] : [s, d]; const e = path.at(-1); list.push(lock([...path, [e[0] * 1.02, e[1] - L * 0.5, e[2] * 1 + 0.004], [e[0] * 0.98, e[1] - L, e[2] * 0.96]], wide, 0.95, { root: 0.8, tip: 0.45, steps: 9, sides: 4, u0: ((i + q) * 0.13) % 0.5 })); } }); return join(...list); };
  B('boxBraids', ropes(0.27, 0.0145, [[68, 22, 128], [46, 30, 138], [22, 30, 118], [0, 22, 96]]));
  B('locs', ropes(0.085, 0.021, [[70, 16, 128], [46, 24, 146], [22, 24, 120], [0, 18, 98]], 0.014));
  /** Round curls standing off the head, tight or loose. */
  const curls = (n, size, out2, low, face = 34) => { const list = []; for (let i = 0; i < n; i++) { const y = 1 - (i / (n - 1)) * (1 - low), up = (Math.asin(y) * 180) / PI, a = (i * 137.508) % 360, front = abs(((a + 180) % 360) - 180); if (front < 78 && up < face) continue; if (front < 105 && up < 4) continue; const p = skull(a, up, out2 * r(0.75, 1.1)), c = [0, 0.085, -0.02], d = unit(sub(p, c)), s = unit(cross(d, [0.3, 1, 0.2])), t = cross(d, s), R = size * r(0.8, 1.15), w = r(0, 6); list.push(lock(Array.from({ length: 7 }, (_, k) => { const b = w + (k / 6) * 2 * PI * 0.95; return p.map((x, q) => x + (s[q] * cos(b) + t[q] * sin(b)) * R * 0.62 + d[q] * (0.35 * R * sin(k * 1.4))); }), R * 1.05, 0.72, { root: 0.7, tip: 0.5, steps: 10, sides: 5, u0: (i * 0.29) % 0.5 })); } return join(...list); };
  /** Dense round hair as one soft shape with small bumps all over. */
  const cloud = (out2, bump) => { const v = [], f = [], uv = [], M = 60, K = 30; for (let k = 0; k <= K; k++) for (let i = 0; i <= M; i++) { const a = mix(-180, 180, i / M), h = abs(a), lowest = h < 58 ? 38 : h < 92 ? mix(38, -2, ss(58, 92, h)) : mix(-2, -26, ss(92, 130, h)), e = mix(90, lowest, k / K), edge = ss(1, 0.72, k / K), d = dirOf(a, e), b = sin(d[0] * 34 + d[1] * 9) * sin(d[1] * 37 + 1) * sin(d[2] * 33 + d[0] * 11 + 2) + 0.6 * sin(d[0] * 71) * sin(d[1] * 67 + 2) * sin(d[2] * 73); v.push(...skull(a, e, 0.004 + out2 * (0.75 + 0.25 * d[1]) * (0.3 + 0.7 * edge) * edge ** 0.35 + b * bump * edge)); uv.push(0.2 + ((i * 7) % 11) / 40, 0.12 + (k % 5) * 0.03); } for (let k = 0; k < K; k++) for (let i = 0; i < M; i++) { const p = k * (M + 1) + i, q = p + M + 1; f.push(p, q, p + 1, p + 1, q, q + 1); } const m = smoothNormals({ v: Float64Array.from(v), n: new Float64Array(v.length), uv: Float64Array.from(uv), f }); let s2 = 0; for (let i = 0; i < v.length; i += 3) s2 += m.n[i] * v[i] + m.n[i + 1] * (v[i + 1] - 0.088) + m.n[i + 2] * v[i + 2]; if (s2 < 0) { for (let i = 0; i < m.n.length; i++) m.n[i] *= -1; for (let i = 0; i < f.length; i += 3) [m.f[i], m.f[i + 1]] = [m.f[i + 1], m.f[i]]; } return m; };
  B('curls', cloud(0.014, 0.004), calm(curls(125, 0.021, 0.02, -0.35), 0.5));
  B('afro', cloud(0.066, 0.007));
  B('curlyBob', cloud(0.02, 0.004), calm(curls(80, 0.025, 0.026, -0.1), 0.5), join(...Array.from({ length: 30 }, (_, i) => { const a = mix(75, 285, (i % 15) / 14), s = skull(a, i < 15 ? 8 : -8, 0.03), R = 0.013, L = r(0.1, 0.15); return lock(Array.from({ length: 13 }, (_2, k) => { const t = k / 12, b = t * 13 + i; return [s[0] * (1 + t * 0.18) + cos(b) * R, s[1] - t * L, s[2] * (1 + t * 0.1) + 0.004 + sin(b) * R]; }), 0.028, 0.6, { root: 0.8, tip: 0.35, steps: 22, sides: 5, u0: (i * 0.19) % 0.5 }); })));
  // ---- Cuts laid from the drawn locks, which lie over one another more softly than anything combed here.
  const locksOf = (file, ...list) => {
    const o = vrm(dir, file), h = o.at.head, off = /male$|fumiriya/.test(file) && !/female/.test(file) ? HIS : [0, 0, 0], all = o.pieces.filter((p) => /^Hair\d/.test(p.mesh));
    let wide = 1; for (const p of all) for (let k = 0; k < p.uv.length; k += 2) wide = max(wide, p.uv[k]);
    return span(...list).map((k) => { const p = all.find((q) => q.k === k), n = p.v.length / 3; let a = 9, b = -9; for (let q = 0; q < n; q++) { a = min(a, p.uv[q * 2 + 1]); b = max(b, p.uv[q * 2 + 1]); }
      return { v: Float64Array.from(p.v, (x, q) => x - h[q % 3] - off[q % 3]), n: Float64Array.from(p.n), uv: Float64Array.from(p.uv, (x, q) => (q % 2 ? x : x / wide)), f: [...p.f], u: Float64Array.from({ length: n }, (_, q) => (p.uv[q * 2 + 1] - a) / (b - a || 1)) }; });
  };
  const deg = 180 / PI, polar = (x, y, z) => { const d = [x - C[0], y - C[1], z - C[2]], R = hypot(...d); return [Math.atan2(d[0], -d[2]) * deg, Math.asin(d[1] / R) * deg, R]; };
  const place = (a, e, R) => dirOf(a, e).map((x, i) => C[i] + x * R);
  const along = (p, { from, to, lift = 0, off = 0.006, wide = 1 }) => {
    const [A, B] = [dirOf(...from), dirOf(...to)], way = (u) => over(A, B, u, off * ss(0, 0.15, u) + lift * sin(PI * min(1, u * 0.85 + 0.1)));
    const frame = (f, u) => { const m = f(u), t = unit(sub(f(min(1, u + 0.04)), f(max(0, u - 0.04)))), o = unit(sub(m, C)), side = unit(cross(t, o)); return [m, side, cross(side, t)]; };
    return (x, u) => { const [m, s, o] = frame(p.mid, u), d = sub(x, m), a = d.reduce((q, y, i) => q + y * s[i], 0) * wide, b = d.reduce((q, y, i) => q + y * o[i], 0), [M, S2, O] = frame(way, u); return M.map((y, i) => y + S2[i] * a + O[i] * b * 0.8); };
  };
  /** Moves every point of every lock; `fn` is given the point, how far along its lock it is, and which lock. */
  const bend = (list, fn, to) => list.map((p, i) => { const q = { ...p, v: Float64Array.from(p.v) }, go = to && along(p, to(i / max(1, list.length - 1), i)); for (let k = 0; k < p.u.length; k++) { const x = (go ?? fn)([p.v[k * 3], p.v[k * 3 + 1], p.v[k * 3 + 2]], p.u[k], i); for (let a = 0; a < 3; a++) q.v[k * 3 + a] = x[a]; } return smoothNormals(q); });
  const tipOf = (p, end) => { const m = [0, 0, 0]; let c = 0; for (let k = 0; k < p.u.length; k++) if (end ? p.u[k] > 0.9 : p.u[k] < 0.1) { c++; for (let a = 0; a < 3; a++) m[a] += p.v[k * 3 + a]; } return polar(...m.map((x) => x / c)); };
  /** Turns locks so that they start and end somewhere else on the head: around, up, and how far out. */
  const aim = (list, to, ramp = 0.75) => {
    const at = list.map((p, i) => { const A = tipOf(p, false), B = tipOf(p, true), t = to(i / max(1, list.length - 1), i, B); return { r: t.from ? [t.from[0] - A[0], t.from[1] - A[1]] : [0, 0], t: [t.to[0] - B[0], t.to[1] - B[1], t.out ?? 0] }; });
    return bend(list, (x, u, i) => { const [a, e, R] = polar(...x), k = ss(0, 1, u) ** ramp, { r: q, t } = at[i]; const g = [a + mix(q[0], t[0], k), min(89, e + mix(q[1], t[1], k))]; return place(...g, mix(reach(dirOf(...g)) + 0.012, R + t[2] * k, ss(0, 0.35, u))); });
  };
  /** Lays locks along other ways over the head, from one place to another, each keeping its own shape. */
  const tipsOf = (p) => { const G = Array.from({ length: 13 }, () => [0, 0, 0, 0]); for (let k = 0; k < p.u.length; k++) { const g = G[Math.round(p.u[k] * 12)]; g[3]++; for (let a = 0; a < 3; a++) g[a] += p.v[k * 3 + a]; } const full = G.map((g, i) => (g[3] ? [i / 12, g.slice(0, 3).map((x) => x / g[3])] : null)).filter(Boolean); return (u) => { let j = 0; while (j < full.length - 2 && full[j + 1][0] < u) j++; const [a, b] = [full[j], full[j + 1]], k = max(0, min(1, (u - a[0]) / (b[0] - a[0]))); return a[1].map((x, q) => mix(x, b[1][q], k)); }; };
  const relay = (list, to) => bend(list.map((p) => ({ ...p, mid: tipsOf(p) })), null, to);
  /** Everything below a height drawn together or let down longer. */
  const drop = (list, from, k, { inward = 0, wave = 0, waves = 2, back = 0 } = {}) => bend(list, ([x, y, z], u, i) => {
    const d = max(0, from - y), t = ss(0, 0.12, d), w = wave * ss(0, 0.06, d), ph = d * k * waves * 40 + i * 0.7;
    return [x * (1 - inward * t) + w * sin(ph), y < from ? from - d * k : y, z * (1 - inward * t) + back * t + w * cos(ph) * 0.8];
  });
  /** Wide locks laid closer to the head. */
  const close = (list, k, low = -90) => bend(list, (x) => { const [a, e, R] = polar(...x); if (e < low) return x; const base = reach(dirOf(a, e)) + 0.004; return R > base ? place(a, e, base + (R - base) * k) : x; });
  /** Every lock ends in a soft point. */
  const pointed = (list, from = 0.8) => list.map((p) => { const c = tipsOf(p), q = { ...p, v: Float64Array.from(p.v) }; for (let k = 0; k < p.u.length; k++) { const t = ss(from, 1, p.u[k]) * 0.8, m = c(p.u[k]); for (let a = 0; a < 3; a++) q.v[k * 3 + a] = mix(p.v[k * 3 + a], m[a], t); } return smoothNormals(q); });
  /** Hair lies over the ears. */
  const ears = (list) => bend(list, (x) => { const [a, e, R] = polar(...x), k = Math.exp(-(((abs(a) - 98) / 24) ** 2)) * ss(-52, -18, e) * ss(48, 20, e); return place(a, e, R + 0.011 * k); });
  const lay = (id, list, k = 0.35) => (out.back[id] = [put(calm(join(...list.map(({ u, mid, ...p }) => p)), k))]), top = (id, list, k = 0.35) => (out.fringe[id] = [put(calm(join(...list.map(({ u, mid, ...p }) => p)), k))]);
  const shino = () => ears(locksOf('sendagaya_shino', [12, 45])), gee = () => pointed(ears(locksOf('avatarsample_g', [0, 14], [25, 35]))), dee = () => ears(locksOf('avatarsample_d_0', [0, 23], [25, 30], [43, 45])), boy = () => locksOf('hairsample_male', [26, 113]).filter((p) => { const [a, e] = tipOf(p, true); return abs(a) > 66 || e < -8; });
  // Long hair falls behind the shoulders, or in front of them, not through them.
  const clear = (list) => bend(list, ([x, y, z], u, i) => { const k = ss(-0.02, -0.14, y); return [x * (1 - 0.16 * k), y, abs(tipOf(list[i], true)[0]) > 78 ? mix(z, max(z, 0.085), k) : mix(z, min(z, -0.075), k * 0.8)]; });
  lay('long', clear(shino())); lay('layers', clear(drop(gee(), 0.02, 1.75)), 0.55); lay('lob', drop(gee(), 0.02, 0.92, { inward: 0.1 }), 0.55);
  lay('waves', clear(drop(gee(), 0.05, 1.45, { wave: 0.009, waves: 1.5 })), 0.5); lay('wavyBob', drop(gee(), 0.05, 0.62, { wave: 0.007, waves: 1.8, inward: 0.06 }), 0.5);
  lay('bob', dee(), 0.5); lay('frenchBob', drop(dee(), 0.05, 0.76, { inward: 0.05 }), 0.5);
  lay('classic', close(boy(), 0.4)); lay('crew', close(boy(), 0.12), 0.6); lay('pixie', drop(close(boy(), 0.62), 0.04, 1.15)); lay('flow', drop(close(boy(), 0.85), 0.07, 1.5, { inward: -0.04 }));
  lay('tucked', bend(shino(), ([x, y, z]) => { const d = max(0, 0.12 - y), k = ss(0, 0.13, d) * ss(0.03, -0.09, z); return [x * (1 + k * 0.06), y < 0.02 ? 0.02 - (0.02 - y) * 0.62 : y, z + k * 0.058]; }));
  {
    // Half of it tied back over the rest.
    const back = clear(shino().filter((_, i) => i > 6)), over2 = relay([...locksOf('avatarsample_g', [0, 10]), ...locksOf('avatarsample_g', [0, 10])], (t, i) => { const s = i % 2 ? 1 : -1, q = Math.floor(i / 2) / 10; return { from: [s * mix(68, 4, q), mix(24, 62, q)], to: [180 - s * mix(6, 1, q), 26], lift: 0.004, off: 0.014, wide: 0.75 }; });
    out.back.halfUp = [put(calm(join(...back.map(({ u, mid, ...p }) => p), ...over2.map(({ u, mid, ...p }) => p)), 0.45)), put(falls(skull(180, 26, 0.02), 0.19, 9, 0.026, 0.004, 0.012))];
  }
  // Tied back: locks drawn from the hairline all around to where they are held.
  const pulled = (up2, n = 30) => {
    const src = locksOf('avatarsample_g', [0, 10]), one = (k, shift, off, wide) => relay(Array.from({ length: k }, (_, i) => src[(i * 4) % 11]), (t, i) => {
      const a = -180 + ((i + shift) / k) * 360, f = abs(a), line = f < 58 ? 38 : f < 92 ? mix(38, 19, ss(58, 92, f)) : f < 122 ? mix(21, -4, ss(92, 122, f)) : mix(-4, -27, ss(122, 158, f));
      return { from: [a, line + (i % 3) * 1.5], to: [180 + sin((a / 180) * PI) * 3, up2 + cos((a / 180) * PI) * 3], off, lift: 0.002, wide };
    });
    const wisps = [-1, 1].flatMap((q) => [[66, 24, 0.085, 0.009], [73, 15, 0.06, 0.007]].map(([a, e, L, w]) => { const g = skull(q * a, e, 0.005); return lock([g, [g[0] * 1.05, g[1] - L * 0.35, g[2] - 0.004], [g[0] * 1.03, g[1] - L * 0.75, g[2]], [g[0] * 0.96, g[1] - L, g[2] + 0.002]], w, 0.3, { root: 0.15, tip: 0.05, steps: 9, sides: 4 }); }));
    return calm(join(...[...one(n, 0, 0.007, 0.95), ...one(n - 4, 0.5, 0.011, 0.8)].map(({ u, mid, ...p }) => p), ...wisps), 0.45);
  };
  for (const [id, h] of [['ponytail', 34], ['lowPony', -16], ['topKnot', 72], ['bun', -8], ['braid', -16]]) out.back[id][0] = put(pulled(h));
  const bangs = () => pointed([...locksOf('sendagaya_shino', [0, 11]), ...locksOf('avatarsample_g', [15, 24])], 0.6), teen = () => locksOf('hairsample_male', [0, 22]);
  const parted = (lo, k) => aim(bangs(), (t, i, B) => { const s = B[0] < 0 ? -1 : 1, q = min(1, abs(B[0]) / 60); return { from: [s * 3, mix(84, 62, q)], to: [s * mix(60, 84, q), mix(lo + 18, lo, q)], out: 0.003 + (1 - q) * 0.008 }; });
  top('curtain', parted(-12)); top('longCurtain', parted(-34));
  const swept = (s) => aim(bangs(), (t, i, B) => { const q = max(0, min(1, (s * B[0] + 60) / 130)); return { from: [s * mix(8, 30, q), mix(88, 58, q)], to: [-s * mix(86, 26, q), mix(-22, 24, q ** 0.7) + (i % 3) * 3], out: 0.002 + q * 0.012 }; });
  top('side', swept(1)); top('sideLeft', swept(-1));
  const up = (list, d, k = 1) => aim(list, (t, i, B) => ({ to: [B[0] * k, max(B[1] + d, B[1] < 0 ? B[1] * 0.4 + d : 0)] }));
  top('wispy', up(locksOf('hairsample_female', [6, 13]), 5)); top('soft', up(locksOf('avatarsample_f', [22, 41]), 6)); top('crop', close(up(teen().filter((_, i) => ![6, 7, 9].includes(i)), 17, 0.86), 0.55));
  // Brushed up and back from the forehead, or over to one side.
  top('quiff', relay([...teen(), ...teen()], (t, i) => { const n = i % 23, r2 = i > 22, x = (n / 22) * 2 - 1, y = Math.asin(max(-1, min(1, x))) / 1.5708; return { from: [y * (r2 ? 40 : 52), (r2 ? 54 : 42) - abs(y) * 4], to: [y * 70 + (y < 0 ? -1 : 1) * 62, (r2 ? 52 : 74) - abs(y) * 14], lift: (r2 ? 0.014 : 0.024) * (1 - 0.6 * y * y), wide: 1.25 }; }));
  top('slick', relay([...teen(), ...teen()], (t, i) => { const n = i % 23, r2 = i > 22, y = (n / 22) * 2 - 1; return { from: [y * 66, (r2 ? 56 : 43) - abs(y) * 14], to: [180 - y * 40, r2 ? 38 : 58], lift: 0.005, wide: 1.3 }; }));
  top('combed', relay([...teen(), ...teen()], (t, i) => { const n = i % 23, r2 = i > 22, y = n / 22; return r2 ? { from: [34, mix(84, 48, y)], to: [mix(104, 72, y), mix(24, 20, y)], lift: 0.002, wide: 0.8 } : { from: [30, mix(86, 42, y)], to: [mix(-112, -62, y), mix(22, 26, y)], lift: mix(0.004, 0.012, y), wide: 0.95 }; }));
  out.back.buzz = [];
  return out;
}
const sub = (a, b) => a.map((x, i) => x - b[i]), unit = (a) => { const l = hypot(...a) || 1; return a.map((x) => x / l); }, cross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
const tie = (p) => p;
