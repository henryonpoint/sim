import { Matrix4, ShapeUtils, Vector2, Vector3 } from 'three/webgpu';
import type { Finish, Roof, Vec2 } from '../model/types';
import { contains, segmentDistance, signedArea } from '../model/rooms';
import type { MeshSink } from './sink';
import { skin } from './skin';
import { box } from './solids';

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
  return want !== 'flat' && !straighten(poly) ? 'flat' : want;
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

  const plane = (m: Matrix4, half: number, depth: number, limit: (side: number, d: number) => number) => {
    const eaves = free(m, half, depth);
    s.within(m, () => {
      const Z = depth + oh;
      const Y = (z: number) => HEEL + (depth - z) * pitch;
      const len = Z * run;
      const P = (x: number, d: number, up: number): V3 => { const z = Z - d / run; return [x, Y(z) + n[1] * (THICK + up), z + n[2] * (THICK + up)]; };
      const flatOut = (x: number, d: number): V3 => { const z = Z - d / run; return [x, Y(z), z]; };
      const rows: { a: number; c: number }[] = [];
      const edge = oh * run;
      for (let a = 0; a < len - 1e-4; a += COURSE) {
        const c = Math.min(len + (hip ? 0 : 0.02), a + COURSE);
        if (a < edge && c > edge) rows.push({ a, c: edge }, { a: edge, c }); else rows.push({ a, c });
      }
      for (const { a, c } of rows) {
        const spans: [number, number][] = a < edge - 1e-6 ? eaves : [[-1e3, 1e3]];
        for (const [u, v] of spans) {
          const l0 = Math.max(u, -limit(-1, a));
          const r0 = Math.min(v, limit(1, a));
          const l1 = Math.max(u, -limit(-1, c));
          const r1 = Math.min(v, limit(1, c));
          if (r0 - l0 < 1e-3) continue;
          const drip = a === 0 ? -0.015 : 0;
          const [L1, R1] = r1 >= l1 ? [l1, r1] : [(l1 + r1) / 2, (l1 + r1) / 2];
          s.quad(roof.finish, [P(l0, a + drip, 0.006), P(r0, a + drip, 0.006), P(R1, c, 0.001), P(L1, c, 0.001)], n, [[l0, a], [r0, a], [R1, c], [L1, c]]);
          s.quad(roof.finish, [P(l0, a + drip, 0), P(r0, a + drip, 0), P(r0, a + drip, 0.006), P(l0, a + drip, 0.006)], [0, -pitch / run, 1 / run], [[l0, a], [r0, a], [r0, a + 0.006], [l0, a + 0.006]]);
        }
      }
      for (const [u, v] of eaves) {
        const at = (d: number): [number, number] => [Math.max(u, -limit(-1, d)), Math.min(v, limit(1, d))];
        const [a0, b0] = at(0);
        const [a1, b1] = at(edge);
        s.quad(roof.soffit, [flatOut(a0, 0), flatOut(a1, edge), flatOut(b1, edge), flatOut(b0, 0)], [0, -n[1], -n[2]], [[a0, 0], [a1, edge], [b1, edge], [b0, 0]]);
        box(s, roof.trim, [(a0 + b0) / 2, Y(Z) - 0.035, Z + 0.011], [b0 - a0, 0.15, 0.022], 0.002, 0);
        // Exposed rafter tails.
        const [t0, t1] = [Math.max(u, -half + 0.03), Math.min(v, half - 0.03)];
        const tails = Math.max(1, Math.round((t1 - t0) / 0.6096));
        if (t1 > t0 && oh > 0.2) for (let i = 0; i <= tails; i++) {
          s.within(new Matrix4().makeRotationX(Math.atan(pitch)).setPosition(t0 + ((t1 - t0) * i) / tails, Y(depth + oh / 2), depth + oh / 2), () =>
            box(s, roof.trim, [0, -0.046, -0.05], [0.04, 0.09, oh * run + 0.1], 0.003, 2));
        }
      }
    });
  };

  s.within(center, () => {
    for (const side of [1, -1]) {
      const m = new Matrix4().makeRotationY(side > 0 ? 0 : Math.PI);
      const over = (k: number) => (ends[(k * side > 0 ? 0 : 1)]!.clear ? oh + 0.015 : 0);
      plane(m, L, W, hip ? (_, d) => L + oh - d / run : (k) => L + over(k));
      if (hip) plane(new Matrix4().makeRotationY((side * Math.PI) / 2), W, L, (_, d) => W + oh - d / run);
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
      box(s, roof.finish, [(a + b) / 2, ridgeY + THICK * run + 0.004, 0], [b - a, 0.012, 0.16], 0.004, 0);
    } else {
      const y = ridgeY + THICK * run + 0.004;
      if (L - W > 0.05) box(s, roof.finish, [0, y, 0], [2 * (L - W) + 0.1, 0.012, 0.16], 0.004, 0);
      for (const sx of [1, -1]) for (const sz of [1, -1]) {
        if (inside(plan(new Matrix4(), sx * (L + 0.1), sz * (W + 0.1))) || inside(plan(new Matrix4(), sx * (L + 0.1), sz * (W - 0.1))) || inside(plan(new Matrix4(), sx * (L - 0.1), sz * (W + 0.1)))) continue;
        const a = new Vector3(sx * (L - W), y, 0);
        const b = new Vector3(sx * (L + oh), y - (W + oh) * pitch, sz * (W + oh));
        const d = b.clone().sub(a);
        const len = d.length();
        d.normalize();
        const flatSide = new Vector3(-d.z, 0, d.x).normalize();
        s.within(new Matrix4().makeBasis(d, flatSide.clone().cross(d), flatSide).setPosition(a.add(b).multiplyScalar(0.5)), () => box(s, roof.finish, [0, 0, 0], [len, 0.012, 0.16], 0.004, 0));
      }
    }
  });
}

/** Roof deck with a low wall around it. `above` is what stands on it, where no wall is needed. */
export function flatRoof(s: MeshSink, collider: MeshSink, poly: Vec2[], y: number, outside: Finish, trim: Finish, above: Vec2[][]): void {
  const deck = y + 0.12;
  const pts = poly.map((p) => new Vector2(...p));
  const up = 0.34;
  for (const t of ShapeUtils.triangulateShape(pts, [])) {
    const o = signedArea(poly) > 0 ? [t[0]!, t[2]!, t[1]!] : [t[0]!, t[1]!, t[2]!];
    const p = o.map((i): V3 => [pts[i]!.x, deck, pts[i]!.y]) as [V3, V3, V3];
    // Earcut may hand back either winding; face it up whatever it gives.
    const cross = (p[1][2] - p[0][2]) * (p[2][0] - p[0][0]) - (p[1][0] - p[0][0]) * (p[2][2] - p[0][2]);
    const q = (cross > 0 ? p : [p[0], p[2], p[1]]) as [V3, V3, V3];
    for (const to of [s, collider]) to.tri(to === s ? { material: 'membrane' } : SOLID, q, [0, 1, 0], q.map((v): Vec2 => [v[0], v[2]]) as [Vec2, Vec2, Vec2]);
  }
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

export function buildRoof(s: MeshSink, collider: MeshSink, roof: Roof, poly: Vec2[], top: number, outside: Finish): void {
  const plan = roof.type === 'flat' ? null : straighten(poly);
  if (!plan) return flatRoof(s, collider, poly, top, outside, roof.trim, []);
  const m = new Matrix4().makeRotationY(-plan.angle);
  const inside = (p: Vec2) => contains(plan.points, p);
  s.within(m, () => {
    for (const r of largestRects(plan.points)) pitched(s, roof, r, top, outside, inside, plan.points);
  });
  collider.within(m, () => { for (const r of largestRects(plan.points)) box(collider, SOLID, [(r.x0 + r.x1) / 2, top + 0.15, (r.z0 + r.z1) / 2], [r.x1 - r.x0, 0.1, r.z1 - r.z0], 0); });
}
