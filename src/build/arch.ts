import type { Finish, Opening, Vec2 } from '../model/types';
import type { MeshSink } from './sink';

type V3 = [number, number, number];

/** How much of an opening's height its round head takes up. */
export const riseOf = (o: Pick<Opening, 'top' | 'width' | 'height'>): number => (o.top === 'round' ? Math.min(o.width / 2, o.height * 0.45, 1.3) : 0);

/** The curve of a head from right to left: half as wide as `w`, `rise` tall, springing at `y`. */
export function curveOf(w: number, y: number, rise: number, n = Math.max(12, Math.round(w * 9))): Vec2[] {
  return Array.from({ length: n + 1 }, (_, i): Vec2 => { const t = (i / n) * Math.PI; return [w / 2 + (w / 2) * Math.cos(t), y + rise * Math.sin(t)]; });
}

/** Wall between a curve and a level line above it, facing +Z. */
export function above(s: MeshSink, f: Finish, pts: Vec2[], x: number, top: number, z: number): void {
  for (let i = 0; i + 1 < pts.length; i++) {
    const [r, l] = [pts[i]!, pts[i + 1]!];
    if (r[0] - l[0] < 1e-6 || top - Math.min(r[1], l[1]) < 1e-5) continue;
    const q: [V3, V3, V3, V3] = [[l[0] + x, l[1], z], [r[0] + x, r[1], z], [r[0] + x, top, z], [l[0] + x, top, z]];
    s.quad(f, q, [0, 0, 1], q.map((p): Vec2 => [p[0], p[1]]) as [Vec2, Vec2, Vec2, Vec2]);
  }
}

/** The underside of a curve, from depth `z0` to `z1`. */
export function under(s: MeshSink, f: Finish, pts: Vec2[], c: Vec2, x: number, z0: number, z1: number): void {
  let run = 0;
  const n = (p: Vec2): V3 => { const d = [c[0] - p[0], c[1] - p[1]] as Vec2; const l = Math.hypot(...d) || 1; return [d[0] / l, d[1] / l, 0]; };
  for (let i = 0; i + 1 < pts.length; i++) {
    const [r, l] = [pts[i]!, pts[i + 1]!];
    const to = run + Math.hypot(r[0] - l[0], r[1] - l[1]);
    s.quad(f, [[r[0] + x, r[1], z0], [l[0] + x, l[1], z0], [l[0] + x, l[1], z1], [r[0] + x, r[1], z1]].reverse() as [V3, V3, V3, V3], [n(r), n(l), n(l), n(r)].reverse() as [V3, V3, V3, V3], [[run, z0], [to, z0], [to, z1], [run, z1]].reverse() as [Vec2, Vec2, Vec2, Vec2]);
    run = to;
  }
}

/** A flat band following a curve, `wide` toward its middle, seen from both sides. */
export function band(s: MeshSink, f: Finish, w: number, y: number, rise: number, wide: number, z: number, t: number): void {
  const [out, inn] = [curveOf(w, y, rise), curveOf(w - 2 * wide, y, Math.max(0.01, rise - wide), Math.max(12, Math.round(w * 9))).map((p): Vec2 => [p[0] + wide, p[1]])];
  for (let i = 0; i + 1 < out.length; i++) {
    const [a, b, c, d] = [out[i]!, out[i + 1]!, inn[i + 1]!, inn[i]!];
    const uv: [Vec2, Vec2, Vec2, Vec2] = [[i * 0.1, 0], [i * 0.1 + 0.1, 0], [i * 0.1 + 0.1, wide], [i * 0.1, wide]];
    s.quad(f, [[a[0], a[1], z + t / 2], [b[0], b[1], z + t / 2], [c[0], c[1], z + t / 2], [d[0], d[1], z + t / 2]], [0, 0, 1], uv);
    s.quad(f, [[d[0], d[1], z - t / 2], [c[0], c[1], z - t / 2], [b[0], b[1], z - t / 2], [a[0], a[1], z - t / 2]], [0, 0, -1], uv);
  }
  under(s, f, inn, [w / 2, y], 0, z - t / 2, z + t / 2);
}
