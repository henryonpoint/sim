import { Matrix4, ShapeUtils, Vector2, Vector3 } from 'three/webgpu';
import materials from '../content/materials.json';
import type { Finish, Roof, Vec2 } from '../model/types';
import { contains, segmentDistance, signedArea } from '../model/rooms';
import type { MeshSink } from './sink';
import { skin } from './skin';
import { box, sweep } from './solids';

type V3 = [number, number, number];
const SOLID: Finish = { material: 'collider' };
const COURSE = 0.143;
const HEEL = 0.14;
const THICK = 0.045;

interface Rect { x0: number; x1: number; z0: number; z1: number }

/** Turns a plan so its walls run along the axes, or null when it has angles no turn can straighten. */
export function straighten(poly: Vec2[]): { angle: number; points: Vec2[] } | null {
  let long = 0;
  let angle = 0;
  poly.forEach((p, i) => {
    const q = poly[(i + 1) % poly.length]!;
    const l = Math.hypot(q[0] - p[0], q[1] - p[1]);
    if (l > long) { long = l; angle = Math.atan2(q[1] - p[1], q[0] - p[0]); }
  });
  angle -= Math.round(angle / (Math.PI / 2)) * (Math.PI / 2);
  const [c, s] = [Math.cos(-angle), Math.sin(-angle)];
  const points = poly.map((p): Vec2 => [p[0] * c - p[1] * s, p[0] * s + p[1] * c]);
  const ok = points.every((p, i) => { const q = points[(i + 1) % points.length]!; return Math.min(Math.abs(p[0] - q[0]), Math.abs(p[1] - q[1])) < 0.02; });
  return ok ? { angle, points } : null;
}

/** Every rectangle that fits in the plan and cannot grow. Together their roofs make one roof with proper valleys. */
export function largestRects(poly: Vec2[]): Rect[] {
  const uniq = (v: number[]) => v.sort((a, b) => a - b).filter((x, i, l) => i === 0 || x - l[i - 1]! > 0.05);
  const xs = uniq(poly.map((p) => p[0]));
  const zs = uniq(poly.map((p) => p[1]));
  const cell = zs.slice(1).map((_, j) => xs.slice(1).map((_, i) => contains(poly, [(xs[i]! + xs[i + 1]!) / 2, (zs[j]! + zs[j + 1]!) / 2])));
  const full = (i0: number, i1: number, j0: number, j1: number) => {
    if (i0 < 0 || j0 < 0 || i1 > xs.length - 1 || j1 > zs.length - 1) return false;
    for (let j = j0; j < j1; j++) for (let i = i0; i < i1; i++) if (!cell[j]![i]) return false;
    return true;
  };
  const out: Rect[] = [];
  for (let i0 = 0; i0 < xs.length - 1; i0++) for (let i1 = i0 + 1; i1 < xs.length; i1++) for (let j0 = 0; j0 < zs.length - 1; j0++) for (let j1 = j0 + 1; j1 < zs.length; j1++) {
    if (!full(i0, i1, j0, j1)) continue;
    if (full(i0 - 1, i1, j0, j1) || full(i0, i1 + 1, j0, j1) || full(i0, i1, j0 - 1, j1) || full(i0, i1, j0, j1 + 1)) continue;
    out.push({ x0: xs[i0]!, x1: xs[i1]!, z0: zs[j0]!, z1: zs[j1]! });
  }
  return out;
}

/** The kind of roof this plan can really have. */
export function roofFor(want: Roof['type'], poly: Vec2[]): Roof['type'] {
  return want !== 'flat' && want !== 'slab' && !straighten(poly) ? 'flat' : want;
}

/** How far a slope reaches to each side at a distance up from its eave: `at + by * distance`. */
interface Reach { left: [at: number, by: number]; right: [at: number, by: number] }
const LEVEL = (l: number, r = l): Reach => ({ left: [l, 0], right: [r, 0] });

/** The cross-section of one course of a roof that runs straight up the slope, repeated side by side. */
const RUNS: Record<string, Vec2[]> = {
  barrel: Array.from({ length: 9 }, (_, i): Vec2 => [(0.24 * i) / 8, 0.062 * (0.5 - 0.5 * Math.cos((i / 8) * Math.PI * 2)) ** 0.75]),
  seam: [[0, 0], [0.004, 0.034], [0.024, 0.034], [0.028, 0], [0.42, 0]],
};
const kinds = materials as Record<string, { kind: string }>;
const runOf = (f: Finish): keyof typeof RUNS | null => { const k = kinds[f.material]?.kind; return k === 'barrel' ? 'barrel' : f.material === 'metal-roof' ? 'seam' : null; };

/** One slope, facing +Z in its frame, with its eave `roof.overhang` past `depth`. `half` is the wall under the eave. */
function slope(s: MeshSink, roof: Roof, m: Matrix4, eaves: [number, number][], half: [number, number], depth: number, reach: Reach, lip = 0): void {
  const { pitch, overhang: oh } = roof;
  const run = Math.hypot(1, pitch);
  const n: V3 = [0, 1 / run, pitch / run];
  const Z = depth + oh;
  const Y = (z: number) => HEEL + (depth - z) * pitch;
  const len = Z * run;
  const edge = oh * run;
  const left = (d: number) => -(reach.left[0] + reach.left[1] * d);
  const right = (d: number) => reach.right[0] + reach.right[1] * d;
  const P = (x: number, d: number, up: number): V3 => { const z = Z - d / run; return [x, Y(z) + n[1] * (THICK + up), z + n[2] * (THICK + up)]; };
  const flatOut = (x: number, d: number): V3 => { const z = Z - d / run; return [x, Y(z), z]; };
  const kind = runOf(roof.finish);
  s.within(m, () => {
    if (kind) {
      const shape = RUNS[kind]!;
      const wide = shape[shape.length - 1]![0];
      const bend = (i: number) => { const [p, q] = [shape[Math.max(0, i - 1)]!, shape[Math.min(shape.length - 1, i + 1)]!]; return i % (shape.length - 1) ? (q[1] - p[1]) / (q[0] - p[0]) : 0; };
      const lean = (k: number): V3 => { const l = Math.hypot(1, k); return [-k / l, n[1] / l, n[2] / l]; };
      const high = (x: number) => {
        let d = len;
        if (reach.right[1] < 0) d = Math.min(d, (reach.right[0] - x) / -reach.right[1]);
        if (reach.left[1] < 0) d = Math.min(d, (reach.left[0] + x) / -reach.left[1]);
        return d;
      };
      const [lo, hi] = [left(0), right(0)];
      for (let c = Math.floor(lo / wide); c * wide < hi; c++) for (let i = 0; i + 1 < shape.length; i++) {
        let [x0, x1] = [c * wide + shape[i]![0], c * wide + shape[i + 1]![0]];
        if (x1 <= lo || x0 >= hi) continue;
        [x0, x1] = [Math.max(x0, lo), Math.min(x1, hi)];
        const mid = (x0 + x1) / 2;
        const low = eaves.some(([u, v]) => mid > u && mid < v) ? 0 : edge;
        const [d0, d1] = [Math.max(low, high(x0)), Math.max(low, high(x1))];
        if (d0 + d1 - 2 * low < 1e-3) continue;
        const [h0, h1] = [shape[i]![1] + 0.004, shape[i + 1]![1] + 0.004];
        const k = (h1 - h0) / (shape[i + 1]![0] - shape[i]![0]);
        const [a, b] = kind === 'barrel' ? [lean(bend(i)), lean(bend(i + 1))] : [lean(k), lean(k)];
        s.quad(roof.finish, [P(x0, low, h0), P(x1, low, h1), P(x1, d1, h1), P(x0, d0, h0)], [a, b, b, a], [[x0, low], [x1, low], [x1, d1], [x0, d0]]);
        if (!low) s.quad(roof.finish, [P(x0, 0, -THICK), P(x1, 0, -THICK), P(x1, 0, h1), P(x0, 0, h0)], [0, -pitch / run, 1 / run], [[x0, 0], [x1, 0], [x1, 0.06], [x0, 0.06]]);
      }
    } else {
      const rows: { a: number; c: number }[] = [];
      for (let a = 0; a < len - 1e-4; a += COURSE) {
        const c = Math.min(len + lip, a + COURSE);
        if (a < edge && c > edge) rows.push({ a, c: edge }, { a: edge, c }); else rows.push({ a, c });
      }
      for (const { a, c } of rows) {
        const spans: [number, number][] = a < edge - 1e-6 ? eaves : [[-1e3, 1e3]];
        for (const [u, v] of spans) {
          const l0 = Math.max(u, left(a));
          const r0 = Math.min(v, right(a));
          const l1 = Math.max(u, left(c));
          const r1 = Math.min(v, right(c));
          if (r0 - l0 < 1e-3) continue;
          const drip = a === 0 ? -0.015 : 0;
          const [L1, R1] = r1 >= l1 ? [l1, r1] : [(l1 + r1) / 2, (l1 + r1) / 2];
          s.quad(roof.finish, [P(l0, a + drip, 0.006), P(r0, a + drip, 0.006), P(R1, c, 0.001), P(L1, c, 0.001)], n, [[l0, a], [r0, a], [R1, c], [L1, c]]);
          s.quad(roof.finish, [P(l0, a + drip, 0), P(r0, a + drip, 0), P(r0, a + drip, 0.006), P(l0, a + drip, 0.006)], [0, -pitch / run, 1 / run], [[l0, a], [r0, a], [r0, a + 0.006], [l0, a + 0.006]]);
        }
      }
    }
    for (const [u, v] of eaves) {
      const at = (d: number): [number, number] => [Math.max(u, left(d)), Math.min(v, right(d))];
      const [a0, b0] = at(0);
      const [a1, b1] = at(edge);
      if (b0 - a0 < 1e-3) continue;
      s.quad(roof.soffit, [flatOut(a0, 0), flatOut(a1, edge), flatOut(b1, edge), flatOut(b0, 0)], [0, -n[1], -n[2]], [[a0, 0], [a1, edge], [b1, edge], [b0, 0]]);
      box(s, roof.trim, [(a0 + b0) / 2, Y(Z) - 0.035, Z + 0.011], [b0 - a0, 0.15, 0.022], 0.002, 0);
      // Exposed rafter tails.
      const [t0, t1] = [Math.max(u, half[0] + 0.03), Math.min(v, half[1] - 0.03)];
      const tails = Math.max(1, Math.round((t1 - t0) / 0.6096));
      if (t1 > t0 && oh > 0.2) for (let i = 0; i <= tails; i++) {
        s.within(new Matrix4().makeRotationX(Math.atan(pitch)).setPosition(t0 + ((t1 - t0) * i) / tails, Y(depth + oh / 2), depth + oh / 2), () =>
          box(s, roof.trim, [0, -0.046, -0.05], [0.04, 0.09, oh * run + 0.1], 0.003, 2));
      }
    }
  });
}

/** Covers the line where two slopes meet. */
function ridgeCap(s: MeshSink, roof: Roof, from: Vector3, to: Vector3): void {
  const d = to.clone().sub(from);
  const len = d.length();
  if (len < 0.05) return;
  d.normalize();
  const side = new Vector3(-d.z, 0, d.x).normalize();
  const m = new Matrix4().makeBasis(d, side.clone().cross(d), side).setPosition(from.clone().add(to).multiplyScalar(0.5));
  s.within(m, () => {
    if (runOf(roof.finish) !== 'barrel') return box(s, roof.finish, [0, 0, 0], [len, 0.012, 0.16], 0.004, 0);
    const n = 8;
    const r = 0.12;
    const at = (i: number): [number, number] => [Math.cos((i / n) * Math.PI), Math.sin((i / n) * Math.PI)];
    const y = 0.0;
    for (let i = 0; i < n; i++) {
      const [[c0, s0], [c1, s1]] = [at(i), at(i + 1)];
      s.quad(roof.finish, [[-len / 2, y + s0 * r, c0 * r], [len / 2, y + s0 * r, c0 * r], [len / 2, y + s1 * r, c1 * r], [-len / 2, y + s1 * r, c1 * r]], [[0, s0, c0], [0, s0, c0], [0, s1, c1], [0, s1, c1]], [[0.12, 0], [0.12, len], [0.13, len], [0.13, 0]]);
      for (const e of [-1, 1]) s.tri(roof.finish, e > 0 ? [[len / 2, y, 0], [len / 2, y + s1 * r, c1 * r], [len / 2, y + s0 * r, c0 * r]] : [[-len / 2, y, 0], [-len / 2, y + s0 * r, c0 * r], [-len / 2, y + s1 * r, c1 * r]], [e, 0, 0], [[0, 0], [0.1, 0], [0, 0.1]]);
    }
  });
}

/** A pitched roof over one rectangle. `inside` says where the rest of the house is, so eaves stop there. */
function pitched(s: MeshSink, roof: Roof, r: Rect, top: number, outside: Finish, inside: (p: Vec2) => boolean, corners: Vec2[]): void {
  const hip = roof.type === 'hip';
  const wide = r.x1 - r.x0 >= r.z1 - r.z0;
  const alongX = hip ? wide : roof.ridge === 'auto' ? wide : roof.ridge === 'x' ? true : false;
  const turn = alongX ? 0 : Math.PI / 2;
  const center = new Matrix4().makeRotationY(turn).setPosition((r.x0 + r.x1) / 2, top, (r.z0 + r.z1) / 2);
  const L = (alongX ? r.x1 - r.x0 : r.z1 - r.z0) / 2;
  const W = (alongX ? r.z1 - r.z0 : r.x1 - r.x0) / 2;
  const { pitch, overhang: oh } = roof;
  const run = Math.hypot(1, pitch);
  const ridgeY = W * pitch + HEEL;
  const n: V3 = [0, 1 / run, pitch / run];

  const plan = (m: Matrix4, x: number, z: number): Vec2 => { const v = new Vector3(x, 0, z).applyMatrix4(center.clone().multiply(m)); return [v.x, v.z]; };
  /** Pieces of an edge of half-length `half` at distance `at` that have open air beyond them. */
  const free = (m: Matrix4, half: number, at: number): [number, number][] => {
    const back = center.clone().multiply(m).invert();
    const cuts = [-half - oh, half + oh, ...corners.map((c) => new Vector3(c[0], 0, c[1]).applyMatrix4(back).x)].filter((v) => v >= -half - oh && v <= half + oh).sort((a, b) => a - b);
    const out: [number, number][] = [];
    for (let i = 0; i + 1 < cuts.length; i++) {
      if (cuts[i + 1]! - cuts[i]! < 1e-4) continue;
      const mid = Math.max(-half + 0.01, Math.min(half - 0.01, (cuts[i]! + cuts[i + 1]!) / 2));
      if (inside(plan(m, mid, at + 0.1))) continue;
      const last = out[out.length - 1];
      if (last && Math.abs(last[1] - cuts[i]!) < 1e-4) last[1] = cuts[i + 1]!;
      else out.push([cuts[i]!, cuts[i + 1]!]);
    }
    return out;
  };

  // Gable ends keep their overhang only when nothing of the house continues past them.
  const ends = [1, -1].map((k) => {
    const m = new Matrix4().makeRotationY((k * Math.PI) / 2);
    const f = free(m, W, L);
    return { open: f.length > 0, clear: f.reduce((t, [a, b]) => t + b - a, 0) > 2 * W + 2 * oh - 0.02 };
  });

  const lift = runOf(roof.finish) === 'barrel' ? 0.03 : 0.004;
  const plane = (m: Matrix4, half: number, depth: number, reach: Reach) => slope(s, roof, m, free(m, half, depth), [-half, half], depth, reach, hip ? 0 : 0.02);
  const hipped = (at: number): Reach => ({ left: [at + oh, -1 / run], right: [at + oh, -1 / run] });

  s.within(center, () => {
    for (const side of [1, -1]) {
      const m = new Matrix4().makeRotationY(side > 0 ? 0 : Math.PI);
      const over = (k: number) => (ends[(k * side > 0 ? 0 : 1)]!.clear ? oh + 0.015 : 0);
      plane(m, L, W, hip ? hipped(L) : LEVEL(L + over(-1), L + over(1)));
      if (hip) plane(new Matrix4().makeRotationY((side * Math.PI) / 2), W, L, hipped(W));
    }
    if (!hip) {
      ends.forEach((e, i) => {
        if (!e.open) return;
        s.within(new Matrix4().makeRotationY(((i ? -1 : 1) * Math.PI) / 2), () => {
          skin(s, outside, L, -W, W, 0.02, ridgeY, [], (y) => { const q = Math.min(W, (ridgeY - y) / pitch); return [-q, q]; });
          // A louvered attic vent high in a gable tall enough to want one.
          const lift = ridgeY - 0.95;
          if (lift > 0.5 && W > 1.8) {
            const y = lift + 0.12;
            for (const x of [-0.24, 0.24]) box(s, roof.trim, [x, y, L + 0.022], [0.07, 0.66, 0.036], 0.003, 1);
            for (const k of [-0.33, 0.33]) box(s, roof.trim, [0, y + k, L + 0.024], [0.6, 0.07, 0.04], 0.003, 0);
            for (let k = 0; k < 7; k++) s.within(new Matrix4().makeRotationX(0.7).setPosition(0, y - 0.255 + k * 0.085, L + 0.014), () => box(s, roof.trim, [0, 0, 0], [0.42, 0.07, 0.01], 0.001, 0));
          }
          if (!e.clear) return;
          for (const side of [1, -1]) {
            // The underside of the roof beyond the gable wall.
            const q: V3[] = [[0, ridgeY, L], [side * (W + oh), ridgeY - (W + oh) * pitch, L], [side * (W + oh), ridgeY - (W + oh) * pitch, L + oh], [0, ridgeY, L + oh]];
            const p = (side > 0 ? q : [q[3], q[2], q[1], q[0]]) as [V3, V3, V3, V3];
            s.quad(roof.soffit, p, [-side * n[2], -n[1], 0], p.map((v): Vec2 => [v[0], v[2]]) as [Vec2, Vec2, Vec2, Vec2]);
            const len = (W + oh) * run;
            s.within(new Matrix4().makeRotationZ(-side * Math.atan(pitch)).setPosition((side * (W + oh)) / 2, ridgeY - ((W + oh) * pitch) / 2, L + oh + 0.011), () =>
              box(s, roof.trim, [0, -0.028, 0], [len + 0.02, 0.15, 0.022], 0.002, 0));
          }
        });
      });
      const [a, b] = [-L - (ends[1]!.clear ? oh + 0.015 : 0), L + (ends[0]!.clear ? oh + 0.015 : 0)];
      const y = ridgeY + THICK * run + lift;
      ridgeCap(s, roof, new Vector3(a, y, 0), new Vector3(b, y, 0));
    } else {
      const y = ridgeY + THICK * run + lift;
      if (L - W > 0.05) ridgeCap(s, roof, new Vector3(W - L - 0.05, y, 0), new Vector3(L - W + 0.05, y, 0));
      for (const sx of [1, -1]) for (const sz of [1, -1]) {
        if (inside(plan(new Matrix4(), sx * (L + 0.1), sz * (W + 0.1))) || inside(plan(new Matrix4(), sx * (L + 0.1), sz * (W - 0.1))) || inside(plan(new Matrix4(), sx * (L - 0.1), sz * (W + 0.1)))) continue;
        ridgeCap(s, roof, new Vector3(sx * (L - W), y, 0), new Vector3(sx * (L + oh), y - (W + oh) * pitch, sz * (W + oh)));
      }
    }
  });
}

/** Roof deck with a low wall around it. `above` is what stands on it, where no wall is needed. */
export function flatRoof(s: MeshSink, collider: MeshSink, poly: Vec2[], y: number, outside: Finish, trim: Finish, above: Vec2[][], lay = sheet): void {
  const deck = y + 0.12;
  const up = 0.34;
  lay(s, { material: 'membrane' }, poly, deck, true);
  lay(collider, SOLID, poly, deck, true);
  const flip = signedArea(poly) < 0;
  poly.forEach((p, i) => {
    const q = poly[(i + 1) % poly.length]!;
    const len = Math.hypot(q[0] - p[0], q[1] - p[1]);
    if (len < 0.01) return;
    const n = Math.max(1, Math.round(len / 0.1));
    const covered = (k: number) => { const t = (k + 0.5) / n; const m: Vec2 = [p[0] + (q[0] - p[0]) * t, p[1] + (q[1] - p[1]) * t]; return above.some((a) => contains(a, m) || a.some((c, j) => segmentDistance(m, c, a[(j + 1) % a.length]!) < 0.06)); };
    for (let k = 0; k < n;) {
      if (covered(k)) { k++; continue; }
      const from = k;
      while (k < n && !covered(k)) k++;
      const [a, b] = [(from / n) * len, (k / n) * len];
      // Along the edge with the outside on +Z.
      const angle = Math.atan2(q[1] - p[1], q[0] - p[0]);
      const m = new Matrix4().makeRotationY(-angle).setPosition(p[0], y, p[1]);
      if (!flip) m.multiply(new Matrix4().makeRotationY(Math.PI));
      const [u0, u1] = flip ? [a, b] : [-b, -a];
      s.within(m, () => {
        skin(s, outside, 0, u0, u1, 0, 0.12 + up, []);
        s.quad(trim, [[u1, 0.12, -0.16], [u0, 0.12, -0.16], [u0, 0.12 + up, -0.16], [u1, 0.12 + up, -0.16]], [0, 0, -1], [[u1, 0], [u0, 0], [u0, up], [u1, up]]);
        box(s, trim, [(u0 + u1) / 2, 0.12 + up + 0.015, -0.08], [u1 - u0 + 0.06, 0.03, 0.23], 0.006, 0);
      });
      collider.within(m, () => box(collider, SOLID, [(u0 + u1) / 2, (0.12 + up) / 2, -0.08], [u1 - u0, 0.12 + up, 0.16], 0));
    }
  });
}

/** A flat outline facing up or down. */
function sheet(s: MeshSink, f: Finish, poly: Vec2[], y: number, up: boolean): void {
  const pts = poly.map((p) => new Vector2(...p));
  for (const t of ShapeUtils.triangulateShape(pts, [])) {
    const p = t.map((i): V3 => [pts[i]!.x, y, pts[i]!.y]) as [V3, V3, V3];
    const cross = (p[1][2] - p[0][2]) * (p[2][0] - p[0][0]) - (p[1][0] - p[0][0]) * (p[2][2] - p[0][2]);
    const q = (cross > 0 === up ? p : [p[0], p[2], p[1]]) as [V3, V3, V3];
    s.tri(f, q, [0, up ? 1 : -1, 0], q.map((v): Vec2 => [v[0], v[2]]) as [Vec2, Vec2, Vec2]);
  }
}

/** The outline moved outward by `by`, corners kept square. */
export function grow(poly: Vec2[], by: number): Vec2[] {
  const sign = signedArea(poly) > 0 ? 1 : -1;
  return poly.map((p, i) => {
    const [a, b] = [poly[(i + poly.length - 1) % poly.length]!, poly[(i + 1) % poly.length]!];
    const n = (u: Vec2, v: Vec2): Vec2 => { const l = Math.hypot(v[0] - u[0], v[1] - u[1]) || 1; return [((v[1] - u[1]) / l) * sign, (-(v[0] - u[0]) / l) * sign]; };
    const [m, k] = [n(a, p), n(p, b)];
    const d = Math.max(0.35, 1 + m[0] * k[0] + m[1] * k[1]);
    return [p[0] + ((m[0] + k[0]) / d) * by, p[1] + ((m[1] + k[1]) / d) * by];
  });
}

/** A thin plate reaching past the walls, the way modern houses wear their roofs. `lay` leaves room for stairs. */
export function slabRoof(s: MeshSink, collider: MeshSink, roof: Roof, poly: Vec2[], y: number, lay = sheet): void {
  const out = grow(poly, roof.overhang);
  const [lo, hi] = [y + 0.012, y + 0.25];
  lay(s, roof.soffit, out, lo, false);
  lay(s, { material: 'membrane' }, out, hi - 0.035, true);
  lay(collider, SOLID, out, hi - 0.035, true);
  const ccw = signedArea(out) > 0;
  const path = (ccw ? out : [...out].reverse()).map((p): V3 => [p[0], lo, p[1]]);
  // A crisp edge with a shadow line under its cap.
  sweep(s, roof.trim, [[-0.05, 0], [0, 0], [0, hi - lo - 0.05], [0.02, hi - lo - 0.05], [0.02, hi - lo], [-0.12, hi - lo], [-0.12, hi - lo - 0.04]], path.reverse(), [0, 1, 0], true);
}

/**
 * Lean-to roofs over the parts of a lower floor that nothing stands on: porches,
 * loggias and wings. Each slopes away from the wall it rests against, and turns
 * the corner with a hip where its end is free.
 */
export function leanRoof(s: MeshSink, collider: MeshSink, roof: Roof, poly: Vec2[], above: Vec2[][], top: number, outside: Finish): void {
  const plan = straighten(poly);
  if (!plan) return flatRoof(s, collider, poly, top, outside, roof.trim, above);
  const [c, sn] = [Math.cos(-plan.angle), Math.sin(-plan.angle)];
  const up = above.map((a) => a.map((p): Vec2 => [p[0] * c - p[1] * sn, p[0] * sn + p[1] * c]));
  const uniq = (v: number[]) => v.sort((a, b) => a - b).filter((x, i, l) => i === 0 || x - l[i - 1]! > 0.3);
  const xs = uniq([plan.points, ...up].flat().map((p) => p[0]));
  const zs = uniq([plan.points, ...up].flat().map((p) => p[1]));
  type Kind = 'out' | 'house' | 'open';
  const kind = (p: Vec2): Kind => (up.some((a) => contains(a, p)) ? 'house' : contains(plan.points, p) ? 'open' : 'out');
  const cell = zs.slice(1).map((_, j) => xs.slice(1).map((_, i): Kind => kind([(xs[i]! + xs[i + 1]!) / 2, (zs[j]! + zs[j + 1]!) / 2])));
  const taken = cell.map((r) => r.map((k) => k !== 'open'));
  const rects: Rect[] = [];
  for (;;) {
    let best: { a: number; i0: number; i1: number; j0: number; j1: number } | null = null;
    for (let i0 = 0; i0 + 1 < xs.length; i0++) for (let j0 = 0; j0 + 1 < zs.length; j0++) for (let i1 = i0 + 1; i1 < xs.length; i1++) for (let j1 = j0 + 1; j1 < zs.length; j1++) {
      let ok = true;
      for (let j = j0; j < j1 && ok; j++) for (let i = i0; i < i1 && ok; i++) ok = !taken[j]![i];
      // Long runs along a wall win over deep blocks.
      const [w, d] = [xs[i1]! - xs[i0]!, zs[j1]! - zs[j0]!];
      const a = Math.max(w, d);
      if (ok && (!best || a > best.a + 1e-6)) best = { a, i0, i1, j0, j1 };
    }
    if (!best) break;
    for (let j = best.j0; j < best.j1; j++) for (let i = best.i0; i < best.i1; i++) taken[j]![i] = true;
    if (Math.min(xs[best.i1]! - xs[best.i0]!, zs[best.j1]! - zs[best.j0]!) > 0.35) rects.push({ x0: xs[best.i0]!, x1: xs[best.i1]!, z0: zs[best.j0]!, z1: zs[best.j1]! });
  }
  const frame = new Matrix4().makeRotationY(-plan.angle);
  s.within(frame, () => collider.within(frame, () => { for (const r of rects) {
    const [cx, cz] = [(r.x0 + r.x1) / 2, (r.z0 + r.z1) / 2];
    const [w, d] = [r.x1 - r.x0, r.z1 - r.z0];
    // Four sides: outward direction, length, and how much of it is house.
    const sides = ([[0, 1], [1, 0], [0, -1], [-1, 0]] as Vec2[]).map((n) => {
      const [len, deep] = n[0] ? [d, w] : [w, d];
      const seen = Array.from({ length: 12 }, (_, i) => { const t = ((i + 0.5) / 12 - 0.5) * len; return kind([cx + n[0] * (deep / 2 + 0.12) + (n[0] ? 0 : t), cz + n[1] * (deep / 2 + 0.12) + (n[1] ? 0 : t)]); });
      const share = (k: Kind) => seen.filter((x) => x === k).length / 12;
      return { n, len, deep, house: share('house') * len, open: share('open'), out: share('out') };
    });
    const high = [...sides].sort((p, q) => q.house - p.house)[0]!;
    if (high.house < 0.3) { pitched(s, { ...roof, type: 'hip' }, r, top, outside, (p) => contains(plan.points, p), plan.points); continue; }
    const [L, D] = [high.len / 2, high.deep];
    const { pitch, overhang: oh } = roof;
    const run = Math.hypot(1, pitch);
    // Local frame: the wall is at z = 0 and the slope falls toward +Z.
    const turn = Math.atan2(-high.n[0], -high.n[1]);
    const m = new Matrix4().makeRotationY(turn).setPosition(cx + (high.n[0] * D) / 2, top, cz + (high.n[1] * D) / 2);
    const sideAt = (k: 1 | -1) => { const v = new Vector3(k, 0, 0).applyMatrix4(new Matrix4().makeRotationY(turn)); return sides.find((q) => Math.abs(q.n[0] - v.x) + Math.abs(q.n[1] - v.z) < 0.01)!; };
    const front = sides.find((q) => q.n[0] === -high.n[0] && q.n[1] === -high.n[1])!;
    const ends = ([-1, 1] as const).map((k) => ({ k, free: sideAt(k).out > 0.6 }));
    const hips = ends.filter((e) => e.free).length * (D + 0.05) < 2 * L;
    const cut = (k: number): [number, number] => { const e = ends.find((q) => q.k === k)!; return e.free ? (hips ? [L + oh, -1 / run] : [L + oh, 0]) : [L, 0]; };
    s.within(m, () => {
      const open: [number, number][] = front.out > 0.5 ? [[-L - oh, L + oh]] : [];
      slope(s, roof, new Matrix4(), open, [-L, L], D, { left: cut(-1), right: cut(1) }, 0);
      const wall = HEEL + D * pitch;
      for (const { k, free } of ends) {
        if (free && hips) {
          // The end turns the corner. In its own frame the house is on one side.
          const e = new Matrix4().makeRotationY((k * Math.PI) / 2);
          const reach: Reach = k > 0 ? { left: [D + oh, -1 / run], right: [0, 0] } : { left: [0, 0], right: [D + oh, -1 / run] };
          slope(s, roof, e, [k > 0 ? [-D - oh, 0] : [0, D + oh]], k > 0 ? [-D, 0] : [0, D], L, reach, 0);
          const y = wall + THICK * run + 0.02;
          ridgeCap(s, roof, new Vector3(k * (L - D), y, 0), new Vector3(k * (L + oh), y - (D + oh) * pitch, D + oh));
        } else {
          // A plain end is closed with a triangle of wall.
          s.within(new Matrix4().makeRotationY((k * Math.PI) / 2), () => skin(s, outside, L - 0.002, k > 0 ? -D : 0, k > 0 ? 0 : D, 0.0, wall, [], (y) => { const q = Math.min(D, (wall - y) / pitch); return k > 0 ? [-q, 0] : [0, q]; }));
        }
      }
      // Flashing where the roof meets the wall.
      const inner = (k: number) => (ends.find((q) => q.k === k)!.free && hips ? L - D : L);
      if (inner(1) + inner(-1) > 0.1) box(s, roof.trim, [(inner(1) - inner(-1)) / 2, wall + THICK * run + 0.05, 0.02], [inner(1) + inner(-1), 0.1, 0.04], 0.004, 0);
    });
    collider.within(m, () => box(collider, SOLID, [0, 0.15, D / 2], [2 * L, 0.1, D], 0));
  } }));
}

export function buildRoof(s: MeshSink, collider: MeshSink, roof: Roof, poly: Vec2[], top: number, outside: Finish): void {
  if (roof.type === 'slab') return slabRoof(s, collider, roof, poly, top);
  const plan = roof.type === 'flat' ? null : straighten(poly);
  if (!plan) return flatRoof(s, collider, poly, top, outside, roof.trim, []);
  const m = new Matrix4().makeRotationY(-plan.angle);
  const inside = (p: Vec2) => contains(plan.points, p);
  s.within(m, () => {
    for (const r of largestRects(plan.points)) pitched(s, roof, r, top, outside, inside, plan.points);
  });
  collider.within(m, () => { for (const r of largestRects(plan.points)) box(collider, SOLID, [(r.x0 + r.x1) / 2, top + 0.15, (r.z0 + r.z1) / 2], [r.x1 - r.x0, 0.1, r.z1 - r.z0], 0); });
}
