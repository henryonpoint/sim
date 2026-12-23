import materials from '../content/materials.json';
import type { Finish } from '../model/types';
import type { MeshSink } from './sink';
import { around } from './solids';

type V3 = [number, number, number];
type Hole = [number, number, number, number];
const EXPOSURE = 0.127;
const kinds = materials as Record<string, { kind: string }>;
export const isLap = (f: Finish) => kinds[f.material]?.kind === 'siding';

/** Lap siding as real overlapping boards, so it throws real shadow lines. */
function siding(s: MeshSink, f: Finish, z: number, u0: number, u1: number, y0: number, y1: number, holes: Hole[], slope?: (y: number) => [number, number]): void {
  const lap = 0.011;
  const count = Math.ceil((y1 - y0) / EXPOSURE);
  for (let i = 0; i < count; i++) {
    const lo = y0 + i * EXPOSURE;
    const hi = Math.min(y1, lo + EXPOSURE);
    const depth = (y: number) => z + 0.004 + lap * (1 - (y - lo) / EXPOSURE);
    const n: V3 = [0, 0.0862, 0.9963];
    const seed = (i * 0.731) % 1;
    for (const [a, b, c, d] of around(u0, u1, lo, hi, holes)) {
      let [a0, b0, a1, b1] = [a, b, a, b];
      if (slope) {
        const [l0, r0] = slope(c);
        const [l1, r1] = slope(d);
        [a0, b0, a1, b1] = [Math.max(a, l0), Math.min(b, r0), Math.max(a, l1), Math.min(b, r1)];
        if (b0 - a0 < 0.001) continue;
        if (b1 < a1) a1 = b1 = (a1 + b1) / 2;
      }
      s.quad(f, [[a0, c, depth(c)], [b0, c, depth(c)], [b1, d, depth(d)], [a1, d, depth(d)]], n,
        [[a0 + seed * 9, c], [b0 + seed * 9, c], [b1 + seed * 9, d], [a1 + seed * 9, d]]);
      if (c === lo) s.quad(f, [[a0, c, z + 0.003], [b0, c, z + 0.003], [b0, c, depth(c)], [a0, c, depth(c)]], [0, -1, 0], [[a0, 0], [b0, 0], [b0, 0.012], [a0, 0.012]]);
    }
  }
}

/** The outside of a wall in whatever it is clad with. */
export function skin(s: MeshSink, f: Finish, z: number, u0: number, u1: number, y0: number, y1: number, holes: Hole[], slope?: (y: number) => [number, number]): void {
  if (isLap(f)) return siding(s, f, z, u0, u1, y0, y1, holes, slope);
  for (const [a, b, c, d] of around(u0, u1, y0, y1, holes)) {
    if (!slope) { s.quad(f, [[a, c, z], [b, c, z], [b, d, z], [a, d, z]], [0, 0, 1], [[a, c], [b, c], [b, d], [a, d]]); continue; }
    const [l0, r0] = slope(c);
    const [l1, r1] = slope(d);
    if (r0 - l0 < 0.001) continue;
    s.quad(f, [[l0, c, z], [r0, c, z], [Math.max(l1, r1), d, z], [Math.min(l1, r1), d, z]], [0, 0, 1], [[l0, c], [r0, c], [Math.max(l1, r1), d], [Math.min(l1, r1), d]]);
  }
}
