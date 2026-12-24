import type { Vec2 } from './types';

/** A spot on a path and the way it runs there. */
export interface Along { x: number; z: number; dx: number; dz: number }

/** To the right of a direction, with x east and z south. */
export const rightOf = (d: Vec2): Vec2 => [-d[1], d[0]];
const unit = (x: number, z: number): Vec2 => { const l = Math.hypot(x, z) || 1; return [x / l, z / l]; };

/**
 * A smooth line through the town: the middle of a road, a traffic lane, a sidewalk
 * or the river. It is measured in meters from its start and kept as evenly spaced
 * points, so looking up a spot costs the same however long and winding it is.
 */
export class Path {
  readonly length: number;
  private readonly step: number;
  private readonly n: number;
  /** x, z and direction of every point. */
  private readonly data: Float64Array;
  /** The ground it covers. */
  readonly box: [number, number, number, number];

  /** `dense` holds points much closer together than any bend is wide. */
  private constructor(dense: Along[], every: number) {
    const at = [0];
    for (let i = 1; i < dense.length; i++) at.push(at[i - 1]! + Math.hypot(dense[i]!.x - dense[i - 1]!.x, dense[i]!.z - dense[i - 1]!.z));
    this.length = at[at.length - 1]!;
    const straight = dense.every((p) => Math.abs(p.dx * dense[0]!.dz - p.dz * dense[0]!.dx) < 1e-9 && p.dx * dense[0]!.dx + p.dz * dense[0]!.dz > 0);
    this.n = straight ? 1 : Math.max(1, Math.round(this.length / every));
    this.step = this.length / this.n;
    this.data = new Float64Array((this.n + 1) * 4);
    let k = 0;
    for (let i = 0; i <= this.n; i++) {
      const s = i * this.step;
      while (k < dense.length - 2 && at[k + 1]! < s) k++;
      const [a, b] = [dense[k]!, dense[k + 1]!];
      const t = i === this.n ? 1 : (s - at[k]!) / (at[k + 1]! - at[k]! || 1);
      const [dx, dz] = unit(a.dx + (b.dx - a.dx) * t, a.dz + (b.dz - a.dz) * t);
      this.data.set([a.x + (b.x - a.x) * t, a.z + (b.z - a.z) * t, dx, dz], i * 4);
    }
    this.box = [Infinity, Infinity, -Infinity, -Infinity];
    for (let i = 0; i <= this.n; i++) {
      const [x, z] = [this.data[i * 4]!, this.data[i * 4 + 1]!];
      this.box = [Math.min(this.box[0], x), Math.min(this.box[1], z), Math.max(this.box[2], x), Math.max(this.box[3], z)];
    }
  }

  static line(a: Vec2, b: Vec2): Path {
    const [dx, dz] = unit(b[0] - a[0], b[1] - a[1]);
    return new Path([{ x: a[0], z: a[1], dx, dz }, { x: b[0], z: b[1], dx, dz }], 1);
  }
  /**
   * A gentle curve through all points. It leaves the first in direction `out` and arrives
   * at the last in direction `into`, straight for `lead` meters at either end, so that
   * roads meet squarely at a crossing.
   */
  static through(points: Vec2[], out: Vec2, into: Vec2, lead = 0): Path {
    const [a, b] = [unit(...out), unit(...into)];
    const [first, last] = [points[0]!, points[points.length - 1]!];
    const p: Vec2[] = [[first[0] + a[0] * lead, first[1] + a[1] * lead], ...points.slice(1, -1), [last[0] - b[0] * lead, last[1] - b[1] * lead]];
    // A cubic spline: direction and bend change without a jump from one point to the next.
    const n = p.length - 1;
    const h = Array.from({ length: n }, (_, i) => Math.hypot(p[i + 1]![0] - p[i]![0], p[i + 1]![1] - p[i]![1]));
    const slopes = ([0, 1] as const).map((k) => {
      const m = new Array<number>(n + 1).fill(0);
      const c = new Array<number>(n + 1).fill(0);
      m[0] = a[k]; m[n] = b[k];
      for (let i = 1; i < n; i++) {
        const [l, r] = [h[i]!, h[i - 1]!];
        const want = 3 * ((l * (p[i]![k] - p[i - 1]![k])) / h[i - 1]! + (r * (p[i + 1]![k] - p[i]![k])) / h[i]!);
        const pivot = 2 * (l + r) - l * c[i - 1]!;
        c[i] = r / pivot;
        m[i] = (want - l * m[i - 1]!) / pivot;
      }
      for (let i = n - 1; i > 0; i--) m[i] = m[i]! - c[i]! * m[i + 1]!;
      return m;
    });
    const dense: Along[] = [];
    if (lead) dense.push({ x: first[0], z: first[1], dx: a[0], dz: a[1] });
    for (let i = 0; i < n; i++) {
      const parts = Math.max(4, Math.ceil(h[i]! / 0.25));
      for (let j = i ? 1 : 0; j <= parts; j++) {
        const t = j / parts;
        const at = (k: 0 | 1) => { const [u, v, mu, mv] = [p[i]![k], p[i + 1]![k], slopes[k]![i]! * h[i]!, slopes[k]![i + 1]! * h[i]!]; return [u + t * (mu + t * (3 * (v - u) - 2 * mu - mv + t * (2 * (u - v) + mu + mv))), mu + t * (2 * (3 * (v - u) - 2 * mu - mv) + 3 * t * (2 * (u - v) + mu + mv))] as const; };
        const [[x, vx], [z, vz]] = [at(0), at(1)];
        const [dx, dz] = unit(vx, vz);
        dense.push({ x, z, dx, dz });
      }
    }
    if (lead) dense.push({ x: last[0], z: last[1], dx: b[0], dz: b[1] });
    return new Path(dense, 1);
  }
  /** Straight pieces and arcs, one after the other. An arc bends right for a positive `radius` and left for a negative one. */
  static turns(from: Vec2, dir: Vec2, pieces: ({ go: number } | { radius: number; turn: number })[], every = 0.5): Path {
    let [x, z] = from;
    let yaw = Math.atan2(dir[1], dir[0]);
    const dense: Along[] = [{ x, z, dx: Math.cos(yaw), dz: Math.sin(yaw) }];
    for (const q of pieces) {
      if ('go' in q) { x += Math.cos(yaw) * q.go; z += Math.sin(yaw) * q.go; dense.push({ x, z, dx: Math.cos(yaw), dz: Math.sin(yaw) }); continue; }
      const side = Math.sign(q.radius);
      const [cx, cz] = [x - Math.sin(yaw) * q.radius, z + Math.cos(yaw) * q.radius];
      const parts = Math.max(6, Math.ceil(q.turn / 0.02));
      const was = yaw;
      for (let i = 1; i <= parts; i++) {
        yaw = was + (side * q.turn * i) / parts;
        x = cx + Math.sin(yaw) * q.radius; z = cz - Math.cos(yaw) * q.radius;
        dense.push({ x, z, dx: Math.cos(yaw), dz: Math.sin(yaw) });
      }
    }
    return new Path(dense, every);
  }

  /** The spot `s` meters along. Before the start and past the end it goes on straight. */
  at(s: number): Along {
    const { data, n, step } = this;
    if (s <= 0 || s >= this.length || n === 1) {
      const i = s <= 0 ? 0 : s >= this.length ? n * 4 : 0;
      const over = s <= 0 || n === 1 ? s : s - this.length;
      const from = n === 1 ? 0 : i;
      const [dx, dz] = [data[from + 2]!, data[from + 3]!];
      return { x: data[from]! + dx * over, z: data[from + 1]! + dz * over, dx, dz };
    }
    const k = Math.min(n - 1, Math.floor(s / step));
    const t = s / step - k;
    const [i, j] = [k * 4, k * 4 + 4];
    const [dx, dz] = [data[i + 2]! + (data[j + 2]! - data[i + 2]!) * t, data[i + 3]! + (data[j + 3]! - data[i + 3]!) * t];
    const l = Math.hypot(dx, dz) || 1;
    return { x: data[i]! + (data[j]! - data[i]!) * t, z: data[i + 1]! + (data[j + 1]! - data[i + 1]!) * t, dx: dx / l, dz: dz / l };
  }
  /** `d` meters to the right of a spot on the path. */
  beside(s: number, d: number): Vec2 { const p = this.at(s); return [p.x - p.dz * d, p.z + p.dx * d]; }

  /** Where along the path somebody stands, how far to its right, and how far from it at all. */
  project(x: number, z: number): { s: number; d: number; far: number } {
    const { data, n, step } = this;
    let best = 0;
    let least = Infinity;
    if (n > 1) for (let i = 0; i <= n; i++) { const e = (data[i * 4]! - x) ** 2 + (data[i * 4 + 1]! - z) ** 2; if (e < least) { least = e; best = i; } }
    let out = { s: 0, d: 0, far: Infinity };
    for (const i of n === 1 ? [0] : [best - 1, best]) {
      if (i < 0 || i >= n) continue;
      const [ax, az, bx, bz] = [data[i * 4]!, data[i * 4 + 1]!, data[i * 4 + 4]!, data[i * 4 + 5]!];
      const l = Math.hypot(bx - ax, bz - az) || 1;
      const [ux, uz] = [(bx - ax) / l, (bz - az) / l];
      const t = Math.max(0, Math.min(l, (x - ax) * ux + (z - az) * uz));
      const far = Math.hypot(x - ax - ux * t, z - az - uz * t);
      if (far < out.far) out = { s: i * step + (t / l) * step, d: (z - az) * ux - (x - ax) * uz, far };
    }
    return out;
  }
  /** Whether a spot can be within `reach` at all: a quick no for most. */
  near(x: number, z: number, reach: number): boolean { const b = this.box; return x > b[0] - reach && x < b[2] + reach && z > b[1] - reach && z < b[3] + reach; }

  private *samples(s0 = 0, s1 = this.length): Generator<Along> {
    yield this.at(s0);
    if (this.n > 1) for (let i = Math.floor(s0 / this.step) + 1; i * this.step < s1 - 1e-6; i++) if (i * this.step > s0 + 1e-6) yield this.at(i * this.step);
    yield this.at(s1);
  }
  /** The line that runs `d` meters to the right, from `s0` to `s1` of this one. */
  offset(d: number, s0 = 0, s1 = this.length): Path { return new Path([...this.samples(s0, s1)].map((p) => ({ ...p, x: p.x - p.dz * d, z: p.z + p.dx * d })), this.step > 1 || this.n === 1 ? 1 : this.step); }
  /** The same line the other way round. */
  back(): Path { return new Path([...this.samples()].reverse().map((p) => ({ x: p.x, z: p.z, dx: -p.dx, dz: -p.dz })), Math.min(1, this.step)); }
  /** How sharply it bends at a spot: 1 / radius, to the right when positive. */
  bend(s: number): number { const [a, b] = [this.at(s - 1.5), this.at(s + 1.5)]; return (a.dx * b.dz - a.dz * b.dx) / 3; }
  get straight(): boolean { return this.n === 1; }
}
