import { Matrix4 } from 'three/webgpu';
import type { Finish, Opening, Vec2, Wall } from '../model/types';
import { above, curveOf, under } from './arch';
import type { MeshSink } from './sink';
import { box, lathe } from './solids';

type V3 = [number, number, number];
const SOLID: Finish = { material: 'collider' };
const GLASS: Finish = { material: 'glass' };
const STEEL: Finish = { material: 'steel' };

/** One open edge: columns, arches or a railing, along X from 0 to `length`, on a floor at y = 0. */
export interface Edge {
  wall: Wall;
  length: number;
  height: number;
  /** Ends where a column is wanted: free corners, and those no neighbor has drawn yet. */
  ends: [boolean, boolean];
}

/** Stretches of an edge between its gaps. */
export function runsOf(length: number, openings: Opening[]): [number, number][] {
  const out: [number, number][] = [];
  let from = 0;
  for (const o of [...openings].sort((p, q) => p.offset - q.offset)) { if (o.offset > from + 0.02) out.push([from, o.offset]); from = Math.max(from, o.offset + o.width); }
  if (length > from + 0.02) out.push([from, length]);
  return out;
}

/** Evenly placed supports, one on each side of every gap. */
export function posts(length: number, openings: Opening[], reach: number, r: number): number[] {
  const xs: number[] = [];
  const runs = runsOf(length, openings);
  runs.forEach(([a, b]) => {
    const [from, to] = [a > 0.02 ? a + r : a, b < length - 0.02 ? b - r : b];
    if (to < from) { xs.push((a + b) / 2); return; }
    const n = Math.max(1, Math.round((to - from) / reach));
    for (let i = 0; i <= n; i++) xs.push(from + ((to - from) * i) / n);
  });
  return xs.filter((x, i) => !i || x - xs[i - 1]! > 0.05);
}

/** A column from the floor to `h`, on its own square foot. Returns half its width for walking into. */
export function column(s: MeshSink, f: Finish, x: number, h: number, style: string): number {
  if (style === 'slim') { box(s, f, [x, h / 2, 0], [0.11, h, 0.11], 0.006, 1); box(s, f, [x, 0.008, 0], [0.2, 0.016, 0.2], 0.004, 0); return 0.06; }
  if (style === 'square') {
    const w = 0.26;
    box(s, f, [x, h / 2, 0], [w, h, w], 0.006, 1);
    box(s, f, [x, 0.09, 0], [w + 0.08, 0.18, w + 0.08], 0.008, 0);
    box(s, f, [x, 0.2, 0], [w + 0.045, 0.045, w + 0.045], 0.012, 0);
    box(s, f, [x, h - 0.035, 0], [w + 0.1, 0.07, w + 0.1], 0.008, 0);
    box(s, f, [x, h - 0.095, 0], [w + 0.05, 0.05, w + 0.05], 0.014, 0);
    box(s, f, [x, h - 0.22, 0], [w + 0.022, 0.026, w + 0.022], 0.008, 0);
    return 0.16;
  }
  // Tuscan: a square foot, a round base, a shaft that swells a little, and a plain capital.
  const r = Math.max(0.1, Math.min(0.24, h / 17));
  const q = r * 0.84;
  box(s, f, [x, r * 0.22, 0], [r * 2.75, r * 0.44, r * 2.75], 0.008, 0);
  const y0 = r * 0.44;
  const y1 = h - r * 0.42;
  const shaft: Vec2[] = Array.from({ length: 7 }, (_, i) => { const t = i / 6; return [r - (r - q) * Math.max(0, (t - 0.25) / 0.75) ** 1.6, y0 + r * 0.62 + (y1 - r * 0.62 - y0 - r * 0.62) * t]; });
  lathe(s, f, [
    [r * 1.32, y0], [r * 1.38, y0 + r * 0.12], [r * 1.38, y0 + r * 0.26], [r * 1.3, y0 + r * 0.38], [r * 1.12, y0 + r * 0.42], [r * 1.1, y0 + r * 0.5], ...shaft,
    [q * 1.12, y1 - r * 0.56], [q * 1.16, y1 - r * 0.48], [q * 1.12, y1 - r * 0.4], [q, y1 - r * 0.36], [q, y1 - r * 0.26], [q * 1.2, y1 - r * 0.14], [q * 1.42, y1],
  ], [x, 0, 0], 22);
  box(s, f, [x, h - r * 0.21, 0], [q * 3.05, r * 0.42, q * 3.05], 0.008, 0);
  return r * 1.2;
}

/** Columns with a beam across their heads. The beam goes with the roof, so the plan view looks past it. */
export function colonnade(s: MeshSink, over: MeshSink, collider: MeshSink, e: Edge): void {
  const { wall, length, height: h } = e;
  const style = wall.style ?? 'round';
  const f = wall.left;
  const slim = style === 'slim';
  const deep = slim ? 0.16 : Math.min(0.3, wall.thickness);
  const beam = slim ? 0.18 : Math.min(0.36, h * 0.11);
  const y = h - beam;
  over.within(new Matrix4(), () => {
    box(over, f, [length / 2, h - beam / 2 + 0.01, 0], [length + deep, beam + 0.02, deep], 0.004, 0);
    if (!slim) for (const z of [1, -1]) box(over, f, [length / 2, y + beam * 0.3, z * (deep / 2 + 0.008)], [length + deep + 0.03, 0.03, 0.018], 0.005, 0);
  });
  for (const x of posts(length, wall.openings, slim ? 3.6 : 2.7, 0.2)) {
    if ((x < 0.05 && !e.ends[0]) || (x > length - 0.05 && !e.ends[1])) continue;
    const r = column(s, f, x, y, style);
    box(collider, SOLID, [x, y / 2, 0], [2 * r, y, 2 * r], 0);
  }
}

/** A row of arches on piers or round columns, with solid wall above them. */
export function arcade(s: MeshSink, over: MeshSink, collider: MeshSink, e: Edge, half: number): void {
  const { wall, length, height: h } = e;
  const round = wall.style === 'round';
  const pier = round ? 0.34 : 0.46;
  const xs = posts(length, wall.openings, 2.75, pier / 2);
  const f = wall.left;
  const back = new Matrix4().makeRotationY(Math.PI).setPosition(length, 0, 0);
  const top = h + 0.02;
  const bays = xs.slice(1).map((x, i): [number, number] => [xs[i]! + pier / 2, x - pier / 2]).filter(([a, b]) => b - a > 0.3);
  const rise = Math.min(...bays.map(([a, b]) => (b - a) / 2), h * 0.36);
  const spring = h - 0.32 - rise;
  const faces = (z: number, fn: (flip: boolean) => void) => { void z; over.within(new Matrix4(), () => fn(false)); over.within(back, () => fn(true)); };
  // Solid wall over the piers and beyond the last ones.
  const solid: [number, number][] = [];
  let from = -half;
  for (const [a, b] of bays) { solid.push([from, a]); from = b; }
  solid.push([from, length + half]);
  faces(half, (flip) => {
    for (const [a, b] of solid) {
      const [u, v] = flip ? [length - b, length - a] : [a, b];
      over.quad(f, [[u, spring, half], [v, spring, half], [v, top, half], [u, top, half]], [0, 0, 1], [[u, spring], [v, spring], [v, top], [u, top]]);
    }
    for (const [a, b] of bays) {
      const w = b - a;
      above(over, f, curveOf(w, spring, rise), flip ? length - b : a, top, half);
      // A raised band around the curve catches the light.
      const [o, i] = [curveOf(w + 0.24, spring, rise + 0.12), curveOf(w, spring, rise, Math.max(12, Math.round((w + 0.24) * 9)))];
      const at = flip ? length - b : a;
      for (let k = 0; k + 1 < o.length; k++) {
        const [p, q, r, t] = [o[k]!, o[k + 1]!, i[k + 1]!, i[k]!];
        const P = (v: Vec2, d: number, z: number): V3 => [v[0] + at - d, v[1], half + z];
        over.quad(f, [P(p, 0.12, 0.022), P(q, 0.12, 0.022), P(r, 0, 0.022), P(t, 0, 0.022)], [0, 0, 1], [[k, 0], [k + 1, 0], [k + 1, 0.12], [k, 0.12]]);
        const n = (v: Vec2): V3 => { const d = [v[0] - (w + 0.24) / 2, v[1] - spring]; const l = Math.hypot(...d) || 1; return [d[0]! / l, d[1]! / l, 0]; };
        over.quad(f, [P(p, 0.12, 0), P(q, 0.12, 0), P(q, 0.12, 0.022), P(p, 0.12, 0.022)], [n(p), n(q), n(q), n(p)], [[k, 0], [k + 1, 0], [k + 1, 0.02], [k, 0.02]]);
      }
    }
  });
  for (const [a, b] of bays) under(over, f, curveOf(b - a, spring, rise), [(b - a) / 2, spring], a, -half - 0.022, half + 0.022);
  for (const x of xs) {
    if ((x < 0.05 && !e.ends[0]) || (x > length - 0.05 && !e.ends[1])) continue;
    if (round) { const r = column(s, f, x, spring, 'round'); box(collider, SOLID, [x, spring / 2, 0], [2 * r, spring, 2 * r], 0); continue; }
    const deep = 2 * half;
    box(s, f, [x, spring / 2, 0], [pier, spring, deep], 0.006, 1);
    box(s, f, [x, 0.1, 0], [pier + 0.06, 0.2, deep + 0.06], 0.008, 0);
    box(s, f, [x, spring - 0.045, 0], [pier + 0.07, 0.07, deep + 0.07], 0.01, 0);
    box(s, f, [x, spring - 0.1, 0], [pier + 0.03, 0.04, deep + 0.03], 0.008, 0);
    box(collider, SOLID, [x, spring / 2, 0], [pier, spring, deep], 0);
  }
}

const BALUSTER: Vec2[] = [[0.045, 0.1], [0.045, 0.125], [0.028, 0.15], [0.026, 0.17], [0.05, 0.24], [0.058, 0.3], [0.052, 0.36], [0.03, 0.47], [0.022, 0.56], [0.024, 0.6], [0.036, 0.62], [0.036, 0.64], [0.026, 0.655], [0.045, 0.68], [0.045, 0.71]];

/** A railing around a terrace, a balcony or a porch. */
export function railing(s: MeshSink, glass: MeshSink, collider: MeshSink, e: Edge): void {
  const { wall, length } = e;
  const f = wall.left;
  const style = wall.style ?? 'stone';
  for (const [a, b] of runsOf(length, wall.openings)) {
    const w = b - a;
    const m = (a + b) / 2;
    box(collider, SOLID, [m, 0.5, 0], [w, 1, 0.08], 0);
    const free = [a > 0.02 || e.ends[0], b < length - 0.02 || e.ends[1]];
    if (style === 'stone') {
      box(s, f, [m, 0.05, 0], [w, 0.1, 0.2], 0.008, 0);
      box(s, f, [m, 0.76, 0], [w, 0.1, 0.22], 0.02, 0);
      const n = Math.max(1, Math.round(w / 2.6));
      for (let i = 0; i <= n; i++) {
        if ((i === 0 && !free[0]) || (i === n && !free[1])) continue;
        const x = i === 0 && a > 0.02 ? a + 0.13 : i === n && b < length - 0.02 ? b - 0.13 : a + (w * i) / n;
        box(s, f, [x, 0.42, 0], [0.26, 0.84, 0.26], 0.008, 1);
        box(s, f, [x, 0.86, 0], [0.34, 0.06, 0.34], 0.012, 0);
      }
      for (let i = 0; i < n; i++) {
        const [p, q] = [a + (w * i) / n + 0.16, a + (w * (i + 1)) / n - 0.16];
        const k = Math.max(1, Math.round((q - p) / 0.19));
        for (let j = 0; j < k; j++) lathe(s, f, BALUSTER, [p + ((q - p) * (j + 0.5)) / k, 0, 0], 8);
      }
    } else if (style === 'glass') {
      const n = Math.max(1, Math.round(w / 1.5));
      box(s, STEEL, [m, 1.0, 0], [w, 0.03, 0.05], 0.008, 0);
      box(s, f, [m, 0.03, 0], [w, 0.06, 0.08], 0.004, 0);
      for (let i = 0; i < n; i++) {
        const [p, q] = [a + (w * i) / n + 0.02, a + (w * (i + 1)) / n - 0.02];
        glass.quad(GLASS, [[p, 0.06, 0], [q, 0.06, 0], [q, 0.985, 0], [p, 0.985, 0]], [0, 0, 1], [[p, 0], [q, 0], [q, 1], [p, 1]]);
        if (i) box(s, STEEL, [a + (w * i) / n, 0.5, 0], [0.02, 0.98, 0.04], 0.004, 1);
      }
      free.forEach((on, i) => { if (on) box(s, STEEL, [i ? b - 0.025 : a + 0.025, 0.51, 0], [0.05, 1.02, 0.05], 0.006, 1); });
    } else {
      const wood = style === 'wood';
      const c = f;
      const t = wood ? 0.032 : 0.016;
      box(s, c, [m, 0.96, 0], [w, 0.045, wood ? 0.09 : 0.045], 0.01, 0);
      box(s, c, [m, 0.1, 0], [w, wood ? 0.05 : 0.025, wood ? 0.05 : 0.03], 0.004, 0);
      const n = Math.max(1, Math.round(w / 0.115));
      for (let i = 1; i < n; i++) box(s, c, [a + (w * i) / n, 0.53, 0], [t, 0.85, t], wood ? 0.004 : 0.002, 1);
      const p = Math.max(1, Math.round(w / 2.2));
      for (let i = 0; i <= p; i++) if ((i > 0 || free[0]) && (i < p || free[1])) {
        const d = wood ? 0.1 : 0.04;
        const x = i === 0 && a > 0.02 ? a + d / 2 : i === p && b < length - 0.02 ? b - d / 2 : a + (w * i) / p;
        box(s, c, [x, 0.52, 0], [d, 1.04, d], 0.005, 1);
        if (wood) box(s, c, [x, 1.055, 0], [0.135, 0.03, 0.135], 0.008, 0);
      }
    }
  }
}
