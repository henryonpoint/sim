import { ShapeUtils, Vector2 } from 'three/webgpu';
import type { Finish, Vec2 } from '../model/types';
import type { MeshSink } from './sink';

type V3 = [number, number, number];

const FINE = 0.004;
/** Round things get as many sides as their size can show. */
export const sides = (radius: number, most: number) => Math.min(most, Math.max(6, Math.round(7 + radius * 100)));

/**
 * A box with softly rounded edges. Real edges catch light; perfectly sharp
 * ones are the quickest way to make a room look fake.
 * `grain` picks the axis the material's length runs along.
 */
export function box(
  s: MeshSink, f: Finish, center: V3, size: V3, r = 0.002, grain: 0 | 1 | 2 = longest(size), shift = 0,
): void {
  const h: V3 = [size[0] / 2, size[1] / 2, size[2] / 2];
  r = Math.min(r, h[0] * 0.9, h[1] * 0.9, h[2] * 0.9);
  // Edges this fine are thinner than a dot on the screen from two steps away, and take three quarters of the triangles.
  if (r <= FINE) r = 0;
  // A unique spot in the texture for every board, so no two look cut from the same plank.
  const seed = shift || center[0] * 7.31 + center[1] * 3.77 + center[2] * 5.13;
  const uv = (p: V3, axis: number): Vec2 => {
    const across = [0, 1, 2].filter((a) => a !== grain && a !== axis);
    if (axis === grain) return [p[across[0]!]! + seed, p[across[1]!]! + seed];
    return [p[grain]! + seed, p[across[0]!]! + seed * 0.61];
  };
  const at = (p: V3): V3 => [center[0] + p[0], center[1] + p[1], center[2] + p[2]];
  const unit = (axis: number, sign: number): V3 => {
    const n: V3 = [0, 0, 0];
    n[axis] = sign;
    return n;
  };
  const pt = (axis: number, sign: number, su: number, sv: number): V3 => {
    const u = (axis + 1) % 3;
    const v = (axis + 2) % 3;
    const p: V3 = [0, 0, 0];
    p[axis] = sign * h[axis]!;
    p[u] = su * (h[u]! - r);
    p[v] = sv * (h[v]! - r);
    return p;
  };
  for (let axis = 0; axis < 3; axis++) {
    for (const sign of [1, -1]) {
      const c = [[-1, -1], [1, -1], [1, 1], [-1, 1]] as const;
      const order = sign > 0 ? c : [...c].reverse();
      const p = order.map(([a, b]) => pt(axis, sign, a, b)) as [V3, V3, V3, V3];
      s.quad(f, p.map(at) as typeof p, unit(axis, sign), p.map((q) => uv(q, axis)) as [Vec2, Vec2, Vec2, Vec2]);
    }
  }
  if (r <= 0) return;
  // Twelve edges, shaded from one face normal to the next.
  for (let axis = 0; axis < 3; axis++) {
    const u = (axis + 1) % 3;
    const v = (axis + 2) % 3;
    for (const su of [1, -1]) {
      for (const sv of [1, -1]) {
        const mk = (face: number, t: number): V3 => {
          const p: V3 = [0, 0, 0];
          p[axis] = t * (h[axis]! - r);
          p[u] = su * (face === u ? h[u]! : h[u]! - r);
          p[v] = sv * (face === v ? h[v]! : h[v]! - r);
          return p;
        };
        const a = [mk(u, -1), mk(v, -1), mk(v, 1), mk(u, 1)] as [V3, V3, V3, V3];
        const n = [unit(u, su), unit(v, sv), unit(v, sv), unit(u, su)] as [V3, V3, V3, V3];
        if (su * sv > 0) { /* winding already faces out */ } else { a.reverse(); n.reverse(); }
        // axis x (u,v) right-handed: u to v to +axis is counter-clockwise from outside.
        s.quad(f, a.map(at) as typeof a, n, a.map((q) => uv(q, u)) as [Vec2, Vec2, Vec2, Vec2]);
      }
    }
  }
  for (const sx of [1, -1]) for (const sy of [1, -1]) for (const sz of [1, -1]) {
    const p: [V3, V3, V3] = [
      [sx * h[0], sy * (h[1] - r), sz * (h[2] - r)],
      [sx * (h[0] - r), sy * h[1], sz * (h[2] - r)],
      [sx * (h[0] - r), sy * (h[1] - r), sz * h[2]],
    ];
    const n: [V3, V3, V3] = [[sx, 0, 0], [0, sy, 0], [0, 0, sz]];
    if (sx * sy * sz < 0) { p.reverse(); n.reverse(); }
    s.tri(f, p.map(at) as typeof p, n, p.map((q) => uv(q, 0)) as [Vec2, Vec2, Vec2]);
  }
}

function longest(s: V3): 0 | 1 | 2 {
  return s[0] >= s[1] && s[0] >= s[2] ? 0 : s[1] >= s[2] ? 1 : 2;
}

/** Profile points: how far out from the path, and how far up off the surface. */
export type Profile = Vec2[];

const CREASE = Math.cos((38 * Math.PI) / 180);

/**
 * Runs a molding profile along a flat path with true mitered corners.
 * `up` is the surface normal the path lies on. Profile "out" is to the right of travel seen from above `up`.
 */
export function sweep(s: MeshSink, f: Finish, profile: Profile, line: V3[], up: V3, closed = false, caps = true): void {
  // The same point twice has no direction.
  const apart = (a: V3, b: V3) => Math.hypot(a[0] - b[0], a[1] - b[1], a[2] - b[2]) > 1e-6;
  const path = line.filter((p, i) => (i ? apart(p, line[i - 1]!) : !closed || line.length < 2 || apart(p, line[line.length - 1]!)));
  const n = path.length;
  if (n < 2) return;
  const dirs: V3[] = [];
  const lens = [0];
  const segs = closed ? n : n - 1;
  for (let i = 0; i < segs; i++) {
    const p = path[i]!;
    const q = path[(i + 1) % n]!;
    const d: V3 = [q[0] - p[0], q[1] - p[1], q[2] - p[2]];
    const l = Math.hypot(...d);
    dirs.push([d[0] / l, d[1] / l, d[2] / l]);
    lens.push(lens[i]! + l);
  }
  const cr = (a: V3, b: V3): V3 => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
  const outs = dirs.map((d) => cr(d, up));
  const miter = (i: number): V3 => {
    const prev = closed ? outs[(i + segs - 1) % segs]! : outs[Math.max(0, i - 1)]!;
    const next = closed ? outs[i % segs]! : outs[Math.min(segs - 1, i)]!;
    const m: V3 = [prev[0] + next[0], prev[1] + next[1], prev[2] + next[2]];
    // Where the path doubles back a true miter would never end.
    const k = 2 / Math.max(0.1, m[0] ** 2 + m[1] ** 2 + m[2] ** 2);
    return [m[0] * k, m[1] * k, m[2] * k];
  };
  const place = (i: number, [o, u]: Vec2): V3 => {
    const p = path[i % n]!;
    const m = miter(i);
    return [p[0] + m[0] * o + up[0] * u, p[1] + m[1] * o + up[1] * u, p[2] + m[2] * o + up[2] * u];
  };
  // Per-segment profile normals, smoothed across gentle curves only.
  const flat = profile.slice(1).map((q, i): Vec2 => {
    const p = profile[i]!;
    const d: Vec2 = [q[0] - p[0], q[1] - p[1]];
    const l = Math.hypot(...d) || 1;
    return [d[1] / l, -d[0] / l];
  });
  const smooth = (i: number, j: number): Vec2 => {
    const a = flat[i]!;
    const b = flat[j];
    if (!b || a[0] * b[0] + a[1] * b[1] < CREASE) return a;
    const l = Math.hypot(a[0] + b[0], a[1] + b[1]);
    return [(a[0] + b[0]) / l, (a[1] + b[1]) / l];
  };
  const arc = [0];
  profile.slice(1).forEach((q, i) => arc.push(arc[i]! + Math.hypot(q[0] - profile[i]![0], q[1] - profile[i]![1])));
  const seed = path[0]![0] * 3.1 + path[0]![2] * 1.7;

  for (let i = 0; i < segs; i++) {
    const out = outs[i]!;
    const world = ([o, u]: Vec2): V3 => [out[0] * o + up[0] * u, out[1] * o + up[1] * u, out[2] * o + up[2] * u];
    for (let k = 0; k < profile.length - 1; k++) {
      const n0 = world(smooth(k, k - 1));
      const n1 = world(smooth(k, k + 1));
      const a = place(i, profile[k]!);
      const b = place(i + 1, profile[k]!);
      const c = place(i + 1, profile[k + 1]!);
      const d = place(i, profile[k + 1]!);
      const u0 = lens[i]! + seed;
      const u1 = lens[i + 1]! + seed;
      s.quad(f, [a, b, c, d], [n0, n0, n1, n1], [[u0, arc[k]!], [u1, arc[k]!], [u1, arc[k + 1]!], [u0, arc[k + 1]!]]);
    }
  }
  if (!closed && caps) {
    for (const end of [0, n - 1]) {
      const d = dirs[end === 0 ? 0 : segs - 1]!;
      const nn: V3 = end === 0 ? [-d[0], -d[1], -d[2]] : d;
      const pts = profile.map((p) => place(end, p));
      for (const [i, j, k] of ShapeUtils.triangulateShape(profile.map((p) => new Vector2(...p)), []) as [number, number, number][]) {
        const [a, b, c] = [profile[i]!, profile[j]!, profile[k]!];
        const ccw = (b[0] - a[0]) * (c[1] - a[1]) - (b[1] - a[1]) * (c[0] - a[0]) > 0;
        const t = (ccw === (end === 0) ? [pts[i]!, pts[j]!, pts[k]!] : [pts[i]!, pts[k]!, pts[j]!]) as [V3, V3, V3];
        s.tri(f, t, nn, t.map((q) => [q[0] + q[2], q[1]] as Vec2) as [Vec2, Vec2, Vec2]);
      }
    }
  }
}

/** Splits a rectangle around rectangular holes. Returns [u0, u1, v0, v1] tiles. */
export function around(
  u0: number, u1: number, v0: number, v1: number, holes: [number, number, number, number][],
): [number, number, number, number][] {
  const out: [number, number, number, number][] = [];
  const cuts = [...new Set([v0, v1, ...holes.flatMap((h) => [h[2], h[3]])])]
    .filter((v) => v >= v0 && v <= v1).sort((a, b) => a - b);
  for (let i = 0; i < cuts.length - 1; i++) {
    const lo = cuts[i]!;
    const hi = cuts[i + 1]!;
    if (hi - lo < 1e-6) continue;
    const mid = (lo + hi) / 2;
    let u = u0;
    for (const h of holes.filter((q) => q[2] < mid && q[3] > mid).sort((p, q) => p[0] - q[0])) {
      if (h[0] > u + 1e-6) out.push([u, Math.min(h[0], u1), lo, hi]);
      u = Math.max(u, h[1]);
    }
    if (u < u1 - 1e-6) out.push([u, u1, lo, hi]);
  }
  return out;
}

/** Turns a silhouette (radius, height) into a round solid, for knobs, lamps and pots. */
export function lathe(s: MeshSink, f: Finish, profile: Vec2[], at: V3, segments = 32): void {
  segments = sides(Math.max(...profile.map((p) => p[0])), segments);
  const flat = profile.slice(1).map((q, i): Vec2 => {
    const p = profile[i]!;
    const l = Math.hypot(q[0] - p[0], q[1] - p[1]) || 1;
    return [(q[1] - p[1]) / l, -(q[0] - p[0]) / l];
  });
  const soft = (i: number, j: number): Vec2 => {
    const a = flat[i]!;
    const b = flat[j];
    if (!b || a[0] * b[0] + a[1] * b[1] < CREASE) return a;
    const l = Math.hypot(a[0] + b[0], a[1] + b[1]);
    return [(a[0] + b[0]) / l, (a[1] + b[1]) / l];
  };
  let v = 0;
  for (let k = 0; k < profile.length - 1; k++) {
    const p = profile[k]!;
    const q = profile[k + 1]!;
    const n0 = soft(k, k - 1);
    const n1 = soft(k, k + 1);
    const v1 = v + Math.hypot(q[0] - p[0], q[1] - p[1]);
    for (let i = 0; i < segments; i++) {
      const a = (i / segments) * Math.PI * 2;
      const b = ((i + 1) / segments) * Math.PI * 2;
      const P = (r: Vec2, t: number): V3 => [at[0] + Math.cos(t) * r[0], at[1] + r[1], at[2] - Math.sin(t) * r[0]];
      const N = (r: Vec2, t: number): V3 => [Math.cos(t) * r[0], r[1], -Math.sin(t) * r[0]];
      const R = Math.max(p[0], q[0]);
      const corners = [P(p, a), P(p, b), P(q, b), P(q, a)] as [V3, V3, V3, V3];
      const lie = Math.abs(flat[k]![1]) > 0.9;
      // Flat tops take the pattern straight across instead of wrapped into rings.
      s.quad(f, corners, [N(n0, a), N(n0, b), N(n1, b), N(n1, a)], lie ? corners.map((c): Vec2 => [c[0] + 3.7, c[2] + 2.9]) as [Vec2, Vec2, Vec2, Vec2] :
        [[a * R, v], [b * R, v], [b * R, v1], [a * R, v1]]);
    }
    v = v1;
  }
}
