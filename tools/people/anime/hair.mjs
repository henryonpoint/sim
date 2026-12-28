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
    return join(...span(...list).map((k) => { const p = all.find((q) => q.k === k); const uv = Float64Array.from(p.uv, (x, i) => (i % 2 ? x : x / wide)); return { v: Float64Array.from(p.v, (x, i) => x - h[i % 3] - off[i % 3]), n: Float64Array.from(p.n), uv, f: [...p.f] }; }));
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
  const F = (id, ...p) => { out.fringe[id] = [put(join(...p))]; }, B = (id, ...p) => { out.back[id] = p.map(put); };
  F('blunt', from('avatarsample_g', [[15, 24]]));
  F('soft', from('avatarsample_e', [[38, 48]]));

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
  /**
   * Hair falling from a parting: one smooth shape that parts into soft points at the ends, with a few loose strands over it.
   * `part` is where it is parted (sideways, in degrees), `front` and `back` how far below the ear it reaches,
   * `open` how far from the middle of the face it begins to hang, `jag` how uneven the ends are.
   */
  const comb = ({ part = 0, front = 0.1, back = 0.1, open = 66, vol = 0.011, wave = 0, waves = 2, inward = 0, behind = 0, flare = 0, jag = 0.14, clumps = 8, loose = 0 } = {}) => {
    const list = [], strands = [];
    const path = (s, q, l, long, lift) => {
      const k = min(1, q / 0.6), e = mix(46, 96, k), start = e < 88 ? dirOf(part * mix(1, 0.6, k) + s * 0.4, e) : dirOf(180, 178 - e), A = s * mix(open, 181, q ** 0.92), ear = dirOf(A, -6), off = vol * (1 - l * 0.5) + lift, p = [];
      for (let t = 0; t <= 9; t++) p.push(over(start, ear, t / 9, 0.004 - l * 0.002 + lift + off * ss(0, 0.5, t / 9) + 0.012 * (1 - behind) * Math.exp(-(((abs(A) - 97) / 26) ** 2)) * ss(0.55, 1, t / 9)));
      const L = mix(front, back, ss(0.05, 0.7, q)) * long, hang = p.at(-1), M = 16, B = ss(0.25, 0.55, q), ph = q * 1.6 + s, sa = sin((A * PI) / 180), ca = cos((A * PI) / 180);
      for (let t = 1; t <= M; t++) {
        const u = t / M, y = hang[1] - L * u, low = ss(-0.03, -0.12, y), end = ss(0.5, 1, u);
        let [x, z] = [hang[0] * (1 + flare * u - inward * end * 0.5 - 0.1 * low), hang[2] - (hang[2] + 0.02) * inward * end * 0.45];
        // Over the shoulder blades behind, in front of the shoulder before.
        z = mix(z, max(z, 0.07 + 0.02 * low + off * 1.4), low * B); if (!B) z = mix(z, min(z, -0.05), low * (1 - behind)); z += behind * (1 - B) * 0.05 * min(1, u * 2);
        const w = wave * ss(0, 0.35, u) * sin(u * waves * 2 * PI + ph); p.push([x + w * sa * 1.2 + w * 0.35, y, z - w * ca * 1.2]);
      }
      return p;
    };
    for (let l = 0; l < 2; l++) for (const s of [-1, 1]) {
      const m = clumps * 7, rows = [];
      for (let i = 0; i <= m; i++) {
        const c0 = (i / m) * clumps + l * 0.5, c = c0 + 0.34 * sin(c0 * 1.9 + s + l * 2), g = Math.floor(c), f = c - g, edge = abs(f - 0.5) * 2, own = 1 - jag * 0.5 * (0.5 + 0.5 * sin(g * 2.4 + l + s));
        // Toward the ends every lock closes on its own middle.
        const mid = max(0, min(1, (g + 0.5 - l * 0.5) / clumps)), q0 = i / m, P = path(s, q0, l, own * (1 - jag * edge ** 4), 0), Q = path(s, mid, l, own, 0), n = P.length;
        rows.push(even(P.map((x, k) => { const u = ss(0.62, 1, k / (n - 1)) * min(0.55, jag * 1.7) * edge ** 2 ; return x.map((y, a) => mix(y, a === 1 ? y : Q[k][a], u) + (a === 1 ? 0 : (x[a] - C[a]) * -0.03 * edge ** 3 * ss(0.4, 0.8, k / (n - 1)))); }), 21));
      }
      list.push(sheet(rows, clumps));
    }
    for (const s of [-1, 1]) for (let i = 0; i < loose; i++) { const q = i ? (i / loose) ** 0.8 * 0.96 : 0.015; strands.push(lock(even(path(s, q, 0, r(0.82, 1.06), 0.002), 9), r(0.006, 0.011), 0.4, { root: 0.25, tip: 0.04, steps: 14, sides: 4, u0: r(0, 0.5) })); }
    return calm(join(...list, ...strands), 0.5);
  };
  /** Locks from one place on the head to another, lifted in between: for everything short, and for bangs. */
  const sweep = (list, { wide = 0.034, tip = 0.3, deep = 0.35, lift = 0.012, off = 0.006, land = 1, root = 0.6, keep = 0.94 } = {}) => calm(join(...list.map(([a, b, x = 0, down = 0], i) => { const [p, q] = [dirOf(...a), dirOf(...b)], path = Array.from({ length: 7 }, (_, t) => { const u = t / 6, m = over(p, q, u, min(off, 0.003 + off * ss(0, 0.3, u)) * mix(1, land, u) + (lift + x) * sin(PI * min(1, u * 0.86 + 0.08))); m[1] -= down * u * u; return m; }); return lock(path, wide * r(0.8, 1.15), deep, { root, tip, steps: 10, sides: 5, u0: (i * 0.173) % 0.5 }); })), keep);
  const range = (n, f) => Array.from({ length: n }, (_, i) => f(n === 1 ? 0.5 : i / (n - 1), i));

  // Bangs, and the top of short cuts.
  const curtain = (long) => sweep([-1, 1].flatMap((s) => range(6, (t) => [[s * 2, mix(52, 44, t)], [s * mix(70, 50, t), mix(4, 22, t)], 0.0, long * mix(1, 0.35, t)])), { wide: 0.03, tip: 0.07, off: 0.015, lift: 0.006, deep: 0.2 });
  F('curtain', curtain(0.03)); F('longCurtain', curtain(0.075));
  const aside = (s) => sweep(range(11, (t) => [[s * 26, mix(62, 43, t)], [-s * mix(70, 30, t), mix(4, 12, t)], 0.0, mix(0.02, 0.0, t)]), { wide: 0.034, tip: 0.08, off: 0.015, lift: 0.006, deep: 0.2 });
  F('side', aside(1)); F('sideLeft', aside(-1));
  F('wispy', sweep([...range(11, (t) => [[mix(-30, 30, t), 62], [mix(-48, 48, t), 8 + abs(sin(t * 9)) * 5], 0, 0]), ...range(10, (t) => [[mix(-26, 26, t), 60], [mix(-42, 42, t), 3 + abs(sin(t * 7 + 1)) * 6], 0.001, 0])], { wide: 0.03, tip: 0.04, off: 0.011, lift: 0.006, deep: 0.16 }));
  F('quiff', sweep([...range(11, (t) => [[mix(-42, 42, t), 40 - abs(t - 0.5) * 8], [mix(-130, -230, t), 72], 0.024 - abs(t - 0.5) * 0.02]), ...range(9, (t) => [[mix(-36, 36, t), 54], [mix(-140, -220, t), 58], 0.016])], { wide: 0.032, tip: 0.35, off: 0.008 }));
  F('slick', sweep(range(17, (t) => [[mix(-66, 66, t), mix(30, 41, 1 - abs(t - 0.5) * 2)], [mix(-150, -210, t), 50], 0]), { wide: 0.03, tip: 0.5, lift: 0.006 }));
  F('combed', sweep([...range(12, (t) => [[34, mix(80, 40, t)], [mix(-100, -46, t), mix(28, 34, t)], 0.004 * t]), ...range(5, (t) => [[36, mix(80, 42, t)], [mix(100, 62, t), 24], -0.006])], { wide: 0.034, tip: 0.4, off: 0.009, lift: 0.006 }));
  F('crop', sweep([...range(13, (t, i) => [[mix(-110, 110, t), 78], [mix(-52, 52, t), 27 + abs(sin(i * 1.7)) * 5], 0.003]), ...range(12, (t, i) => [[mix(-70, 70, t), 68], [mix(-46, 46, t), 25 + abs(sin(i * 2.3 + 1)) * 6], 0.004])], { wide: 0.036, tip: 0.08, off: 0.008, lift: 0.004, deep: 0.16 }));

  /** Close at the sides, longer toward the top. */
  const cropped = (low, long, side = 0.003) => {
    const rows = [], M = 96;
    for (let i = 0; i <= M; i++) {
      const a = mix(-180, 180, i / M), f = abs(a), end = (f < 58 ? 44 : f < 78 ? mix(44, 20, ss(58, 78, f)) : f < 108 ? mix(20, 6, ss(78, 108, f)) : f < 130 ? mix(6, low, ss(108, 130, f)) : low) + sin(i * 2.3) * 1.6, start = dirOf(a, 88), to = dirOf(a, end);
      // Fullest above the ears, then closer and closer to the skin.
      rows.push(Array.from({ length: 15 }, (_, k) => { const t = k / 14, e = mix(88, end, t); return over(start, to, t, 0.0012 + (0.005 + long) * ss(0, 0.2, t) * ss(-4, 46, e) + side * ss(1, 0.7, t)); }));
    }
    return calm(sheet(rows, 16), 0.7);
  };
  B('crew', cropped(-30, 0.0035, 0.002)); B('classic', cropped(-36, 0.006, 0.003)); B('pixie', cropped(-40, 0.012, 0.006));
  B('frenchBob', comb({ front: 0.058, back: 0.05, inward: 0.3, jag: 0.09, vol: 0.013 }));
  B('bob', comb({ part: 22, front: 0.09, back: 0.078, inward: 0.2, jag: 0.08 }));
  B('lob', comb({ part: 14, front: 0.155, back: 0.14, inward: 0.1, jag: 0.12 }));
  B('long', comb({ front: 0.29, back: 0.31, jag: 0.12, vol: 0.01 }));
  B('layers', comb({ part: 18, front: 0.235, back: 0.29, vol: 0.013, wave: 0.005, waves: 1, jag: 0.24, flare: 0.05 }));
  B('waves', comb({ part: 16, front: 0.24, back: 0.27, vol: 0.014, wave: 0.011, waves: 2.1, jag: 0.18, flare: 0.12 }));
  B('wavyBob', comb({ part: 18, front: 0.105, back: 0.1, vol: 0.014, wave: 0.008, waves: 1.3, jag: 0.16, flare: 0.1 }));
  B('tucked', comb({ part: 20, front: 0.14, back: 0.165, open: 84, behind: 0.9, jag: 0.14 }));
  B('flow', comb({ front: 0.05, back: 0.085, open: 74, behind: 0.1, vol: 0.012, wave: 0.005, waves: 1, jag: 0.26 }));
  const band = (p, w) => lock(Array.from({ length: 9 }, (_, i) => { const a = (i / 8) * 2 * PI; return p.map((x, q) => x + [cos(a) * w, sin(a) * w * 0.55, sin(a) * w * 0.8][q]); }), 0.014, 0.9, { tip: 1, root: 1, steps: 16 });
  /** Everything combed back to one place, in one smooth surface, with short loose hairs at the temples. */
  const gathered = (up) => {
    const to = dirOf(180, up), rows = [], M = 84;
    for (let i = 0; i <= M; i++) { const a = mix(-180, 180, i / M), f = abs(a), line = f < 60 ? 43 : f < 95 ? mix(43, 16, ss(60, 95, f)) : f < 120 ? mix(16, -8, ss(95, 120, f)) : mix(-8, -30, ss(120, 160, f)), start = dirOf(a, line), wavy = sin(a * 0.55) * 0.0012; rows.push(Array.from({ length: 14 }, (_, k) => { const t = k / 13; return over(start, to, t * 0.985, 0.0015 + 0.007 * ss(0, 0.3, t) + wavy * sin(t * PI)); })); }
    const wisps = [-1, 1].flatMap((s) => [[70, 22, 0.075, 0.011], [76, 12, 0.05, 0.008]].map(([a, e, L, w]) => { const p = skull(s * a, e, 0.006); return lock([p, [p[0] * 1.06, p[1] - L * 0.4, p[2] - 0.004], [p[0] * 1.04, p[1] - L * 0.8, p[2]], [p[0] * 0.99, p[1] - L, p[2] + 0.004]], w, 0.3, { root: 0.3, tip: 0.05, steps: 9, sides: 4 }); }));
    return calm(join(sheet(rows, 14), ...wisps), 0.6);
  };
  const P1 = skull(180, 34, 0.008), P2 = skull(180, -16, 0.008), P3 = skull(180, 72, 0.006);
  /** A tail from where it is tied: out a little, over, and down. */
  const falls = (p, len, n, wide, wave = 0, out2 = 0.05) => calm(join(...Array.from({ length: n }, (_, i) => { const a = (i / n) * 2 * PI, k = i % 2 ? 1 : 0.5, c = cos(a) * k, d = sin(a) * k, L = len * r(0.86, 1), q = [p[0] + c * 0.006, p[1] + d * 0.006, p[2]]; return lock([q, [p[0] + c * 0.018, p[1] + 0.006 + d * 0.012, p[2] + out2 * 0.6], [p[0] + c * 0.03 + wave * sin(3), p[1] - L * 0.25, p[2] + out2 + d * 0.022], [p[0] + c * 0.032, p[1] - L * 0.6, p[2] + out2 * 0.8 + d * 0.022 + wave], [p[0] + c * 0.014, p[1] - L, p[2] + out2 * 0.6 + d * 0.008]], wide, 0.6, { root: 0.35, tip: 0.1, steps: 14, u0: (i * 0.21) % 0.5 }); })), 0.4);
  B('ponytail', gathered(34), falls(P1, 0.3, 14, 0.034, 0.006), tie(band(P1.map((x, i) => x + [0, 0, 0.012][i]), 0.02)));
  B('lowPony', gathered(-16), falls(P2, 0.2, 12, 0.03, 0.004, 0.022), tie(band(P2.map((x, i) => x + [0, 0, 0.01][i]), 0.017)));
  const bun = (p, R) => join(...Array.from({ length: 9 }, (_, i) => { const t = i / 9, tilt = t * PI, n = 10; return lock(Array.from({ length: n }, (_2, k) => { const a = (k / (n - 1)) * 2 * PI * 0.98 + i, x = cos(a) * R * 0.82, y = sin(a) * R * 0.82 * cos(tilt), z = sin(a) * R * 0.82 * sin(tilt); return [p[0] + x, p[1] + y, p[2] + z]; }), R * 0.95, 0.5, { root: 0.8, tip: 0.5, steps: 16, sides: 5, u0: (i * 0.17) % 0.5 }); }));
  B('halfUp', comb({ front: 0.21, back: 0.27, open: 80, behind: 0.7, vol: 0.008, wave: 0.004, waves: 1, jag: 0.16 }), sweep([-1, 1].flatMap((q) => range(8, (t) => [[q * mix(62, 6, t), mix(26, 44, t)], [180 - q * 5, 34], 0.002])), { wide: 0.034, tip: 0.4, off: 0.017, lift: 0.004 }), falls(skull(180, 34, 0.018), 0.17, 9, 0.028, 0.004, 0.02));
  B('topKnot', gathered(72), bun([P3[0], P3[1] + 0.026, P3[2] + 0.01], 0.036));
  B('bun', gathered(-8), bun(skull(180, -8, 0.022), 0.036));
  /** Three strands over and under one another. */
  const plait = (path, wide, turns = 7) => join(...[0, 1, 2].map((s) => lock(Array.from({ length: turns * 4 + 1 }, (_, i) => { const t = i / (turns * 4), k = t * (path.length - 1), j = min(path.length - 2, Math.floor(k)), p = path[j].map((x, q) => mix(x, path[j + 1][q], k - j)), a = t * turns * PI + (s * 2 * PI) / 3, w = wide * mix(1, 0.55, t); return [p[0] + sin(a) * w * 0.5, p[1], p[2] + sin(2 * a) * w * 0.28]; }), wide * 0.72, 0.7, { steps: turns * 6, tip: 0.3, root: 0.7, sides: 5 })));
  B('braid', gathered(-16), plait([P2, [0, -0.03, 0.118], [0, -0.16, 0.112], [0, -0.3, 0.1]], 0.05, 9));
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
  out.back.buzz = [];
  return out;
}
const sub = (a, b) => a.map((x, i) => x - b[i]), unit = (a) => { const l = hypot(...a) || 1; return a.map((x) => x / l); }, cross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
const tie = (p) => p;
