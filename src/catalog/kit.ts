import { Matrix4, Vector3 } from 'three/webgpu';
import { MeshSink } from '../build/sink';
import { box, lathe, sides } from '../build/solids';
import type { Finish, Vec2 } from '../model/types';

type V3 = [number, number, number];

/** A plain block standing in for a part when light is bounced around a room. */
export interface Stand { matrix: Matrix4; size: V3; finish: Finish }

/** Joinery and upholstery for furniture made in code. Everything also leaves a rough block behind for light. */
export class Kit {
  readonly sink = new MeshSink();
  readonly stands: Stand[] = [];
  /** What is written on it, for signs and boards. */
  text = '';
  private frame = new Matrix4();

  within(m: Matrix4, fn: () => void): void {
    const saved = this.frame;
    this.frame = saved.clone().multiply(m);
    this.sink.within(m, fn);
    this.frame = saved;
  }
  at(p: V3, turn: number, fn: () => void): void { this.within(new Matrix4().makeRotationY(turn).setPosition(...p), fn); }

  private stand(finish: Finish, c: V3, size: V3): void {
    const [a, b] = [...size].sort((p, q) => q - p) as V3;
    if (a > 0.3 && b > 0.12) this.stands.push({ matrix: this.frame.clone().multiply(new Matrix4().makeTranslation(...c)), size, finish });
  }

  box(f: Finish, c: V3, size: V3, r = 0.003, grain?: 0 | 1 | 2): void {
    box(this.sink, f, c, size, r, grain);
    this.stand(f, c, size);
  }

  /** A stuffed shape: rounded all over, swelling in the middle, with a few gentle creases. */
  soft(f: Finish, c: V3, size: V3, r: number, puff = 0, crease = 0, seed = 0): void {
    const h: V3 = [size[0] / 2, size[1] / 2, size[2] / 2];
    r = Math.min(r, h[0], h[1], h[2]);
    const thin = h.indexOf(Math.min(...h));
    const [a, b] = [0, 1, 2].filter((k) => k !== thin) as [number, number];
    const surf = (q: Vector3): Vector3 => {
      const p = q.toArray() as V3;
      const core = p.map((v, k) => Math.max(-(h[k]! - r), Math.min(h[k]! - r, v))) as V3;
      const d = new Vector3(p[0] - core[0], p[1] - core[1], p[2] - core[2]);
      if (d.lengthSq() < 1e-12) d.setComponent(thin, 1);
      d.normalize();
      const out = new Vector3(...core).addScaledVector(d, r);
      const lift = Math.max(0, 1 - (p[a]! / h[a]!) ** 2) * Math.max(0, 1 - (p[b]! / h[b]!) ** 2);
      const fold = crease * (Math.sin(p[a]! * 11 + p[b]! * 4 + seed) * Math.sin(p[b]! * 9 - p[a]! * 5 + seed * 2.3) + 0.5 * Math.sin(p[a]! * 23 - p[b]! * 17 + seed * 5));
      out.setComponent(thin, out.getComponent(thin) + d.getComponent(thin) * (puff * Math.sqrt(lift) * lift ** 0.25 + fold));
      return out;
    };
    const steps = (half: number): number[] => {
      const edge = half - r;
      const round = (r < 0.04 ? [0, 0.5, 1] : [0, 0.36, 0.72, 1]).map((k) => edge + r * k);
      const n = Math.max(2, Math.min(crease ? 18 : 7, Math.ceil((2 * edge) / (crease ? 0.09 : 0.14))));
      const mid = edge > 1e-4 ? Array.from({ length: n - 1 }, (_, i) => -edge + (2 * edge * (i + 1)) / n) : [];
      return [...[...round].reverse().map((v) => -v), ...mid, ...(edge > 1e-4 ? round : round.slice(1))];
    };
    for (let axis = 0; axis < 3; axis++) {
      const [u, v] = [(axis + 1) % 3, (axis + 2) % 3];
      const [us, vs] = [steps(h[u]!), steps(h[v]!)];
      for (const sign of [1, -1]) {
        const point = (s: number, t: number) => { const q = new Vector3(); q.setComponent(axis, sign * h[axis]!); q.setComponent(u, s); q.setComponent(v, t); return q; };
        const cells = us.map((s) => vs.map((t) => {
          const e = 0.002;
          const p = surf(point(s, t));
          const n = surf(point(s + e, t)).sub(surf(point(s - e, t))).cross(surf(point(s, t + e)).sub(surf(point(s, t - e)))).multiplyScalar(sign).normalize();
          return { p: [p.x + c[0], p.y + c[1], p.z + c[2]] as V3, n: n.toArray() as V3, uv: [s + seed, t + seed * 0.7] as Vec2 };
        }));
        for (let i = 0; i + 1 < us.length; i++) for (let j = 0; j + 1 < vs.length; j++) {
          let k = [cells[i]![j]!, cells[i + 1]![j]!, cells[i + 1]![j + 1]!, cells[i]![j + 1]!];
          if (sign < 0) k = k.reverse();
          this.sink.quad(f, k.map((x) => x.p) as [V3, V3, V3, V3], k.map((x) => x.n) as [V3, V3, V3, V3], k.map((x) => x.uv) as [Vec2, Vec2, Vec2, Vec2]);
        }
      }
    }
    this.stand(f, c, size);
  }

  /** A round leg or bar between two points, narrowing if asked. */
  bar(f: Finish, a: V3, b: V3, r0: number, r1 = r0, segments = 14): void {
    const d = new Vector3(b[0] - a[0], b[1] - a[1], b[2] - a[2]);
    const l = d.length();
    d.normalize();
    const side = Math.abs(d.y) > 0.9 ? new Vector3(1, 0, 0) : new Vector3(0, 1, 0);
    const x = side.clone().cross(d).normalize();
    const m = new Matrix4().makeBasis(x, d, x.clone().cross(d)).setPosition(...a);
    const e = Math.min(0.003, r0 * 0.4, r1 * 0.4);
    this.sink.within(m, () => lathe(this.sink, f, [[0.0001, 0], [r0 - e, 0], [r0, e], [r1, l - e], [r1 - e, l], [0.0001, l]], [0, 0, 0], segments));
  }

  turned(f: Finish, profile: Vec2[], at: V3, segments = 32): void {
    lathe(this.sink, f, profile, at, segments);
    const r = Math.max(...profile.map((p) => p[0]));
    const ys = profile.map((p) => p[1]);
    const [lo, hi] = [Math.min(...ys), Math.max(...ys)];
    this.stand(f, [at[0], at[1] + (lo + hi) / 2, at[2]], [r * 1.6, hi - lo, r * 1.6]);
  }

  /** A bent tube through points, for taps and frames. */
  pipe(f: Finish, path: V3[], r: number, segments = 12): void {
    segments = sides(r, segments);
    const pts = path.map((p) => new Vector3(...p)).filter((p, i, l) => !i || p.distanceTo(l[i - 1]!) > 1e-5);
    const dirs = pts.map((p, i) => (pts[i + 1] ?? p).clone().sub(pts[i - 1] ?? p).normalize());
    let x = Math.abs(dirs[0]!.y) > 0.9 ? new Vector3(1, 0, 0) : new Vector3(0, 1, 0);
    let run = 0;
    const rings = pts.map((p, i) => {
      const d = dirs[i]!;
      x = x.clone().addScaledVector(d, -x.dot(d)).normalize();
      const y = d.clone().cross(x);
      if (i) run += p.distanceTo(pts[i - 1]!);
      return Array.from({ length: segments + 1 }, (_, k) => {
        const t = (k / segments) * Math.PI * 2;
        const n = x.clone().multiplyScalar(Math.cos(t)).addScaledVector(y, Math.sin(t));
        return { p: p.clone().addScaledVector(n, r).toArray() as V3, n: n.toArray() as V3, uv: [t * r, run] as Vec2 };
      });
    });
    for (let i = 0; i + 1 < rings.length; i++) for (let k = 0; k < segments; k++) {
      const q = [rings[i]![k]!, rings[i]![k + 1]!, rings[i + 1]![k + 1]!, rings[i + 1]![k]!];
      this.sink.quad(f, q.map((v) => v.p) as [V3, V3, V3, V3], q.map((v) => v.n) as [V3, V3, V3, V3], q.map((v) => v.uv) as [Vec2, Vec2, Vec2, Vec2]);
    }
    for (const [ring, d] of [[rings[0]!, dirs[0]!.clone().negate()], [rings[rings.length - 1]!, dirs[dirs.length - 1]!]] as const) {
      const c = new Vector3();
      ring.slice(1).forEach((v) => c.add(new Vector3(...v.p)));
      c.divideScalar(segments);
      const n = d.toArray() as V3;
      for (let k = 0; k < segments; k++) {
        const [a, b] = ring === rings[0] ? [ring[k + 1]!, ring[k]!] : [ring[k]!, ring[k + 1]!];
        this.sink.tri(f, [c.toArray() as V3, a.p, b.p], n, [[0, 0], [r, 0], [0, r]]);
      }
    }
  }

  /** An oval dish: rim, inside bowl and outside wall. `cut` is the wall thickness at the rim. */
  basin(f: Finish, c: V3, rx: number, rz: number, deep: number, cut: number, outside: Vec2[] | null, power = 2.4): void {
    const n = 30;
    const ring = (k: number, y: number) => Array.from({ length: n + 1 }, (_, i) => {
      const t = (i / n) * Math.PI * 2;
      const [cs, sn] = [Math.cos(t), Math.sin(t)];
      const e = 2 / power;
      return new Vector3(c[0] + Math.sign(cs) * Math.abs(cs) ** e * rx * k, c[1] + y, c[2] - Math.sign(sn) * Math.abs(sn) ** e * rz * k);
    });
    const inner = 1 - cut / Math.min(rx, rz);
    const profile: Vec2[] = [
      ...(outside ?? [[1, -0.004]]), [0.992, 0.0], [inner + 0.012, 0.0], [inner, -0.005],
      ...[0.12, 0.3, 0.5, 0.7, 0.85, 0.95, 1].map((t): Vec2 => [inner * (1 - 0.32 * t ** 2.6) * Math.cos((Math.max(0, t - 0.7) / 0.3) * 1.15), -0.005 - deep * Math.sin((t * Math.PI) / 2)]), [0.001, -0.005 - deep],
    ];
    const rings = profile.map(([k, y]) => ring(k, y));
    const normal = (i: number, j: number) => {
      const a = rings[Math.max(0, i - 1)]![j]!; const b = rings[Math.min(rings.length - 1, i + 1)]![j]!;
      const p = rings[i]![(j + n - 1) % n]!; const q = rings[i]![(j + 1) % n]!;
      return q.clone().sub(p).cross(b.clone().sub(a)).normalize();
    };
    for (let i = 0; i + 1 < rings.length; i++) for (let j = 0; j < n; j++) {
      const q = [[i, j], [i, j + 1], [i + 1, j + 1], [i + 1, j]] as const;
      this.sink.quad(f, q.map(([a, b]) => rings[a]![b]!.toArray()) as [V3, V3, V3, V3], q.map(([a, b]) => normal(a, b % n).toArray()) as [V3, V3, V3, V3], q.map(([a, b]) => { const v = rings[a]![b]!; return [v.x, v.z + v.y]; }) as [Vec2, Vec2, Vec2, Vec2]);
    }
  }

  /** A drawer or door front facing +Z, plain or with a framed panel, and its handle. */
  front(f: Finish, c: V3, w: number, h: number, metal: Finish, handle: 'pull' | 'upright' | 'knob' | 'none', framed = false, side = 0): void {
    const [x, y, z] = c;
    const T = 0.019;
    const grain = h > w * 1.2 ? 1 : 0;
    if (framed && h > 0.2) {
      const s = 0.058;
      this.box(f, [x, y, z + 0.005], [w - s, h - s, 0.01], 0.001, grain);
      for (const k of [-1, 1]) {
        this.box(f, [x + (k * (w - s)) / 2, y, z + T / 2], [s, h, T], 0.002, 1);
        this.box(f, [x, y + (k * (h - s)) / 2, z + T / 2], [w - 2 * s, s, T], 0.002, 0);
      }
    } else this.box(f, [x, y, z + T / 2], [w, h, T], 0.0022, grain);
    const o = z + T;
    if (handle === 'pull' || handle === 'upright') {
      const l = handle === 'pull' ? Math.min(0.16, w * 0.4) : 0.16;
      const [px, py] = handle === 'pull' ? [x, h > 0.3 ? y + h / 2 - 0.06 : y] : [x + side * (w / 2 - 0.032), y + (side ? 0 : 0)];
      const e: V3 = handle === 'pull' ? [l / 2, 0, 0] : [0, l / 2, 0];
      this.bar(metal, [px - e[0], py - e[1], o + 0.028], [px + e[0], py + e[1], o + 0.028], 0.0052);
      for (const k of [-0.78, 0.78]) this.bar(metal, [px + e[0] * k, py + e[1] * k, o - 0.001], [px + e[0] * k, py + e[1] * k, o + 0.028], 0.0042);
    } else if (handle === 'knob') {
      this.within(new Matrix4().makeRotationX(Math.PI / 2).setPosition(x + side * (w / 2 - 0.035), y, o), () => this.turned(metal, [[0.0001, 0.026], [0.009, 0.0255], [0.0135, 0.021], [0.0125, 0.015], [0.006, 0.011], [0.005, 0.002], [0.009, 0]].reverse() as Vec2[], [0, 0, 0], 18));
    }
  }
}

/** Points along an arc in the plane of `u` and `v`. Degrees. */
export function curve(c: V3, u: V3, v: V3, r: number, from: number, to: number, n = 10): V3[] {
  return Array.from({ length: n + 1 }, (_, i) => {
    const t = ((from + ((to - from) * i) / n) * Math.PI) / 180;
    return [0, 1, 2].map((k) => c[k]! + (u[k]! * Math.cos(t) + v[k]! * Math.sin(t)) * r) as V3;
  });
}
