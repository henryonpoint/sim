import { Color } from 'three/webgpu';
import { ALONG, BLOCK, BRIDGE, CROSSINGS, CIRCLE, GATES, PLOT, rim, ROADS, STREET, STREETS, toTown, type CityStreet, type Crossing, type Frame, type Side, type Zone } from '../model/city';
import type { Path } from '../model/path';
import type { LotDoc, Vec2 } from '../model/types';

export type V3 = [number, number, number];
const c = new Color();
export const rgb = (hex: string): V3 => { c.set(hex); return [c.r, c.g, c.b]; };
export const COLORS = {
  road: rgb('#55575c'), line: rgb('#e9dfb8'), curb: rgb('#b9b5aa'), walk: rgb('#c6c0b2'), seam: rgb('#a39d90'), post: rgb('#2c3436'), lamp: rgb('#fff1cf'),
  sand: rgb('#cdb98c'), rock: rgb('#8d8a82'), box: rgb('#3f6f88'), flag: rgb('#c4553d'), wood: rgb('#8d6b4c'), bar: rgb('#dedacd'), soil: rgb('#5a4636'), bin: rgb('#3d5a4c'), hydrant: rgb('#c8452f'), planter: rgb('#8f8578'), path: rgb('#c9b78f'),
  grass: rgb('#4e8228'), brick: rgb('#bd9c84'), slab: rgb('#b7b6b1'), leaf: rgb('#4f7a34'), blooms: ['#d9607a', '#e8b54a', '#8f6fb5', '#f0ede2'].map(rgb),
};

/** Colored triangles, the same four numbers per corner as a facade. */
export class Paint {
  position: number[] = [];
  normal: number[] = [];
  color: number[] = [];
  solid: number[] = [];
  tri(a: V3, b: V3, d: V3, col: V3, glow = 0): void {
    const [ux, uy, uz, vx, vy, vz] = [b[0] - a[0], b[1] - a[1], b[2] - a[2], d[0] - a[0], d[1] - a[1], d[2] - a[2]];
    const n: V3 = [uy * vz - uz * vy, uz * vx - ux * vz, ux * vy - uy * vx];
    const l = Math.hypot(...n) || 1;
    for (const p of [a, b, d]) { this.position.push(...p); this.normal.push(n[0] / l, n[1] / l, n[2] / l); this.color.push(...col, glow); }
  }
  quad(a: V3, b: V3, d: V3, e: V3, col: V3, glow = 0): void { this.tri(a, b, d, col, glow); this.tri(a, d, e, col, glow); }
  /** Everything `fn` paints is placed and turned with the frame, as if painted around 0, 0. */
  within(f: Frame, fn: () => void): void {
    const [n, m] = [this.position.length, this.solid.length];
    fn();
    const turn = (list: number[], from: number, x: number, z: number) => { const o = { x, z, yaw: f.yaw }; for (let i = from; i < list.length; i += 3) { const q = toTown(o, [list[i]!, list[i + 2]!]); list[i] = q[0]; list[i + 2] = q[1]; } };
    turn(this.position, n, f.x, f.z);
    turn(this.normal, n, 0, 0);
    turn(this.solid, m, f.x, f.z);
  }
  /** A flat band along a path, between two distances to its right. */
  ribbon(path: Path, d0: number, d1: number, s0: number, s1: number, y: number, col: V3, step = 1.9): void {
    const n = Math.max(1, Math.ceil((s1 - s0) / (path.straight ? 8 : step) - 1e-6));
    let [a, b] = [path.beside(s0, d0), path.beside(s0, d1)];
    for (let i = 1; i <= n; i++) {
      const s = s0 + ((s1 - s0) * i) / n;
      const [c, d] = [path.beside(s, d0), path.beside(s, d1)];
      this.flat([a, b, d, c], y, col);
      [a, b] = [c, d];
    }
  }
  /** The upright side of such a band, seen from the path's right (1) or left (-1). */
  rise(path: Path, d: number, s0: number, s1: number, y0: number, y1: number, col: V3, seen: 1 | -1, step = 1.9): void {
    const n = Math.max(1, Math.ceil((s1 - s0) / (path.straight ? 8 : step) - 1e-6));
    let a = path.beside(s0, d);
    for (let i = 1; i <= n; i++) { const s = s0 + ((s1 - s0) * i) / n; const b = path.beside(s, d); this.edge(a, b, y0, y1, col, path.beside(s, d + seen * 9)); a = b; }
  }
  /** Four corners in a plane that leans, facing up whichever way round they come. */
  slope(a: V3, b: V3, d: V3, e: V3, col: V3): void { if ((b[2] - a[2]) * (d[0] - a[0]) - (b[0] - a[0]) * (d[2] - a[2]) > 0) this.quad(a, b, d, e, col); else this.quad(e, d, b, a, col); }
  /** Lies flat, facing up. */
  sheet(x0: number, z0: number, x1: number, z1: number, y: number, col: V3): void { this.quad([x0, y, z1], [x1, y, z1], [x1, y, z0], [x0, y, z0], col); }
  box(x: number, y: number, z: number, w: number, h: number, d: number, col: V3, glow = 0, solid = false): void {
    const [x0, x1, y0, y1, z0, z1] = [x - w / 2, x + w / 2, y, y + h, z - d / 2, z + d / 2];
    const from = this.position.length;
    this.quad([x0, y1, z1], [x1, y1, z1], [x1, y1, z0], [x0, y1, z0], col, glow);
    this.quad([x0, y0, z1], [x1, y0, z1], [x1, y1, z1], [x0, y1, z1], col, glow);
    this.quad([x1, y0, z0], [x0, y0, z0], [x0, y1, z0], [x1, y1, z0], col, glow);
    this.quad([x1, y0, z1], [x1, y0, z0], [x1, y1, z0], [x1, y1, z1], col, glow);
    this.quad([x0, y0, z0], [x0, y0, z1], [x0, y1, z1], [x0, y1, z0], col, glow);
    if (solid) this.solid.push(...this.position.slice(from));
  }
  /** A flat shape without dents, facing up whichever way round its corners come. */
  flat(o: Vec2[], y: number, col: V3): void {
    const turn = o.reduce((t, q, i) => { const r = o[(i + 1) % o.length]!; return t + q[0] * r[1] - r[0] * q[1]; }, 0);
    const q = turn > 0 ? [...o].reverse() : o;
    for (let i = 2; i < q.length; i++) this.tri([q[0]![0], y, q[0]![1]], [q[i - 1]![0], y, q[i - 1]![1]], [q[i]![0], y, q[i]![1]], col);
  }
  /** The upright side of a curb between two points, seen from `from`. */
  edge(a: Vec2, b: Vec2, y0: number, y1: number, col: V3, from: Vec2): void {
    const left = (b[0] - a[0]) * (from[1] - a[1]) - (b[1] - a[1]) * (from[0] - a[0]);
    const [p, q] = left > 0 ? [a, b] : [b, a];
    this.quad([p[0], y0, p[1]], [q[0], y0, q[1]], [q[0], y1, q[1]], [p[0], y1, p[1]], col);
  }
  /** A round post or knob. */
  tube(x: number, y: number, z: number, r: number, h: number, col: V3, n = 6, top = r): void {
    const at = (i: number, q: number, v: number): V3 => [x + Math.cos((i / n) * 6.28319) * q, v, z + Math.sin((i / n) * 6.28319) * q];
    for (let i = 0; i < n; i++) { this.quad(at(i + 1, r, y), at(i, r, y), at(i, top, y + h), at(i + 1, top, y + h), col); this.tri(at(i + 1, top, y + h), at(i, top, y + h), [x, y + h, z], col); }
  }
  /** A flat ring, or a disc when `r0` is 0, from one angle to another. */
  ring(x: number, z: number, r0: number, r1: number, y: number, col: V3, from = 0, to = Math.PI * 2, n = 40): void {
    for (let i = 0; i < n; i++) {
      const [a, b] = [from + ((to - from) * i) / n, from + ((to - from) * (i + 1)) / n];
      const at = (r: number, t: number): V3 => [x + Math.cos(t) * r, y, z + Math.sin(t) * r];
      this.quad(at(r0, a), at(r0, b), at(r1, b), at(r1, a), col);
    }
  }
}

export interface Lot { frame: Frame; lot: Pick<LotDoc, 'size' | 'paths'> | null; zone: Zone }
export interface Tree { at: Vec2; scale: number; kind: 'round' | 'tall' | 'bush' }
/** Name plates on a post at a corner. `text` counts the streets, `yaw` is the way it faces. */
export interface Plate { at: Vec2; y: number; yaw: number; text: number }
export interface Streets {
  /** What stands beside the road, and where cars cross the sidewalk. */
  posts: Vec2[]; drives: { x: number; z: number; dx: number; dz: number; width: number }[]; paint: Paint; /** Where street lamps stand. */ lamps: Vec2[]; trees: Tree[]; plates: Plate[] }

export const ROAD = 0.05;
export const WALK = 0.11;
/** Paint on the road lies high enough above it to stay whole when seen from a tower. */
const LINE = 0.02;
const { road, verge, walk, plot } = STREET;
/** Where the curb of a street gives way to the rounded corner of the block. */
const TURN = walk - road;
const ROUND = 3;
/** What is left of a stretch once pieces are cut out of it. */
export function spans(from: number, to: number, cuts: [number, number][]): [number, number][] {
  const out: [number, number][] = [];
  let x = from;
  for (const [a, b] of [...cuts].sort((p, q) => p[0] - q[0])) { if (a > x + 0.01) out.push([x, Math.min(a, to)]); x = Math.max(x, b); if (x >= to) break; }
  if (x < to - 0.01) out.push([x, to]);
  return out;
}
export const dice = (seed: number) => () => ((seed = (seed * 16807) % 2147483647) - 1) / 2147483646;

export function lamp(p: Paint, [x, z]: Vec2): void {
  p.box(x, 0, z, 0.26, 0.5, 0.26, COLORS.post, 0, true);
  p.box(x, 0.5, z, 0.11, 2.9, 0.11, COLORS.post, 0, true);
  p.box(x, 3.4, z, 0.3, 0.06, 0.3, COLORS.post);
  p.box(x, 3.46, z, 0.26, 0.42, 0.26, COLORS.lamp, 2.2);
  p.box(x, 3.88, z, 0.4, 0.06, 0.4, COLORS.post);
  p.box(x, 3.94, z, 0.22, 0.12, 0.22, COLORS.post);
}
export function bin(p: Paint, x: number, z: number): void {
  p.tube(x, WALK, z, 0.24, 0.78, COLORS.bin, 8, 0.27);
  p.tube(x, WALK + 0.78, z, 0.3, 0.07, COLORS.post, 8, 0.2);
  block(p, x, z, 0.24);
}
function hydrant(p: Paint, x: number, z: number): void {
  p.tube(x, 0, z, 0.17, 0.16, COLORS.hydrant, 8);
  p.tube(x, 0.16, z, 0.12, 0.46, COLORS.hydrant, 8);
  p.tube(x, 0.62, z, 0.15, 0.13, COLORS.hydrant, 8, 0.05);
  p.box(x, 0.42, z, 0.42, 0.12, 0.12, COLORS.hydrant);
  block(p, x, z, 0.16);
}
/** A stone trough with greenery and a few flowers. */
export function planter(p: Paint, x: number, z: number, rnd: () => number): void {
  p.box(x, 0, z, 1.7, 0.56, 0.62, COLORS.planter, 0, true);
  p.sheet(x - 0.76, z - 0.22, x + 0.76, z + 0.22, 0.575, COLORS.soil);
  const bloom = COLORS.blooms[Math.floor(rnd() * 4)]!;
  for (const dx of [-0.52, 0, 0.52]) {
    const r = 0.27 + rnd() * 0.06;
    p.tube(x + dx, 0.56, z, r * 0.8, r * 0.7, COLORS.leaf, 6, r);
    p.tube(x + dx, 0.56 + r * 0.7, z, r, r * 0.55, COLORS.leaf, 6, r * 0.45);
    for (let k = 0; k < 3; k++) p.box(x + dx + (rnd() - 0.5) * 0.34, 0.56 + r * 1.12, z + (rnd() - 0.5) * 0.3, 0.09, 0.08, 0.09, bloom);
  }
}
/** Something to bump into. */
export function block(p: Paint, x: number, z: number, w: number, d = w): void {
  const c: Vec2[] = [[x - w, z - d], [x + w, z - d], [x + w, z + d], [x - w, z + d]];
  c.forEach((a, i) => { const b = c[(i + 1) % 4]!; p.solid.push(a[0], 0, a[1], b[0], 0, b[1], b[0], 1.2, b[1], a[0], 0, a[1], b[0], 1.2, b[1], a[0], 1.2, a[1]); });
}

/** One edge of a road. Everything is measured from the curb outward: `out` meters from it, `s` meters along. */
interface Kerb { path: Path; side: 1 | -1; base: number; from: number; to: number; /** A spot beside it. */ at(s: number, out: number): Vec2; round: boolean }
const kerb = (path: Path, side: 1 | -1, base: number, from: number, to: number, round = false): Kerb => ({ path, side, base, from, to, round, at: (s, out) => path.beside(s, side * (base + out)) });
/** Distances from the curb. */
const [GRASS, INNER, OUTER, LOTS] = [0.16, verge - road, walk - road, plot - road];

/** What a street is paved with, and what grows along it. */
const styleOf = (st: CityStreet) => {
  const busy = st.zone === 'shops' || st.zone === 'downtown';
  return { busy: busy && st.id !== 'riverside', shops: busy, paved: st.zone !== null && st.zone !== 'homes', stone: st.zone === 'shops' ? COLORS.brick : st.zone === 'downtown' ? COLORS.slab : COLORS.walk };
};
/** A way from a lot over the sidewalk: where it meets the curb, and its two corners at the edge of the lot. */
interface Way { on: Kerb; s0: number; s1: number; mid: number; width: number; drive: boolean; corners: [Vec2, Vec2] }

/** One street with all its roads: roadway, sidewalks and everything that stands along them. */
export function buildStreet(st: CityStreet, lots: Lot[]): Streets {
  const p = new Paint();
  const rnd = dice(77 + STREETS.indexOf(st) * 131);
  const out: Streets = { paint: p, lamps: [], trees: [], plates: [], posts: [], drives: [] };
  const style = styleOf(st);
  const roads = ROADS.filter((r) => r.street === st);
  const kerbs = roads.flatMap((r) => ([1, -1] as const).map((side) => kerb(r.path, side, road, r.from, r.to)));
  for (const r of roads) for (const c of [CROSSINGS[r.a]!, CROSSINGS[r.b]!]) if (c.round) { const path = rim(c); kerbs.push(kerb(path, 1, 0, 0, path.length, true)); circle(p, c, path, out); }

  for (const { path, from, to } of roads) {
    // A hair wider than the curbs, so that no light shines through between them.
    p.ribbon(path, -road - 0.02, road + 0.02, from, to, ROAD, COLORS.road);
    const [a, b] = [from + 3, to - 3];
    const n = Math.max(1, Math.round((b - a - 2.6) / 6));
    for (let i = 0; i <= n; i++) { const s = a + ((b - a - 2.6) * i) / n; p.ribbon(path, -0.07, 0.07, s, s + 2.6, ROAD + LINE, COLORS.line, 1.3); }
  }

  // Ways that cross the strip between a lot and the road.
  const ways: Way[] = [];
  for (const { frame, lot, zone } of lots) if (lot) {
    const front = lot.size[1] / 2;
    const spot = toTown(frame, [0, front]);
    const near = kerbs.map((k) => { const q = k.path.project(...spot); return { k, off: Math.abs(q.d * k.side - k.base - LOTS) + (q.far > 40 ? 99 : 0) + (q.s < k.from - 3 || q.s > k.to + 3 ? 9 : 0) }; }).sort((x, y) => x.off - y.off)[0];
    if (!near) continue;
    const on = near.k;
    const along = (x: number) => { const v = toTown(frame, [x, front]); return { v, s: on.path.project(...v).s }; };
    for (const w of lot.paths) for (const q of w.points) if (q[1] > front - 0.2) {
      const [l, r] = [along(q[0] - w.width / 2), along(q[0] + w.width / 2)].sort((x, y) => x.s - y.s) as [ReturnType<typeof along>, ReturnType<typeof along>];
      ways.push({ on, s0: l.s, s1: r.s, mid: (l.s + r.s) / 2, width: w.width, drive: w.width > 2.8, corners: [l.v, r.v] });
    }
    // Shops and towers stand at the edge of the pavement: it runs on to their doorsteps.
    if ((zone === 'shops' || zone === 'downtown') && !style.busy) for (let x = -lot.size[0] / 2; x < lot.size[0] / 2 - 0.01; x += 2) {
      const [l, r] = [along(x), along(x + 2)];
      p.flat([l.v, r.v, on.at(r.s, OUTER - 0.01), on.at(l.s, OUTER - 0.01)], WALK - 0.012, style.stone);
    }
  }

  for (const [n, k] of kerbs.entries()) edgeOf(p, st, k, n, ways.filter((w) => w.on === k), rnd, out);
  between(p, st, rnd, out);
  return out;
}

/** Curb, grass strip and sidewalk on one side of a road, with all that stands there. */
function edgeOf(p: Paint, st: CityStreet, k: Kerb, n: number, mine: Way[], rnd: () => number, out: Streets): void {
  const { path, side, base, from, to, at } = k;
  const { busy, stone } = styleOf(st);
  const paved = styleOf(st).paved || k.round;
  const avenue = !st.zone;
  const strip = (a: number, b: number, y: number, col: V3, s0: number, s1: number) => p.ribbon(path, side * (base + a), side * (base + b), s0, s1, y, col);
  const face = (a: number, s0: number, s1: number, col: V3, toRoad: boolean) => p.rise(path, side * (base + a), s0, s1, 0, WALK, col, (toRoad ? -side : side) as 1 | -1);
  const drives = mine.filter((w) => w.drive);
  // Curb and sidewalk both dip at every driveway.
  for (const [a, b] of spans(from, to, drives.map((w) => [w.s0, w.s1]))) { strip(0, GRASS, WALK, COLORS.curb, a, b); face(0, a, b, COLORS.curb, true); }
  const DIP = ROAD + 0.03;
  const SLOPE = 0.45;
  const [inner, outer] = [paved ? GRASS : INNER, busy ? LOTS : OUTER];
  for (const [a, b] of spans(from, to, drives.map((w) => [w.s0 - SLOPE, w.s1 + SLOPE]))) {
    for (let s = a; s < b - 0.05; s += 1.9) {
      const e = Math.min(b, s + 1.86);
      strip(INNER, OUTER, WALK, COLORS.walk, s, e);
      if (paved) strip(GRASS, INNER - 0.04, WALK, stone, s, e);
      if (busy) strip(OUTER + 0.03, LOTS, WALK, stone, s, e);
    }
    strip(inner, outer, WALK - 0.02, COLORS.seam, a, b);
    if (!paved) face(INNER, a, b, COLORS.seam, true);
    face(outer, a, b, COLORS.seam, false);
  }
  for (const w of drives) {
    strip(-0.02, OUTER + 0.02, DIP, COLORS.walk, w.s0, w.s1);
    for (const [lo, hi] of [[w.s0, w.s0 - SLOPE], [w.s1, w.s1 + SLOPE]] as const) {
      const v = (s: number, o: number, y: number): V3 => { const q = at(s, o); return [q[0], y, q[1]]; };
      const [c, d, e, f] = [v(lo, inner, DIP), v(hi, inner, WALK), v(hi, outer, WALK), v(lo, outer, DIP)];
      p.slope(c, d, e, f, COLORS.walk);
    }
    const [c, d] = [at(w.mid, 0), path.at(w.mid)];
    out.drives.push({ x: c[0], z: c[1], dx: d.dx, dz: d.dz, width: w.s1 - w.s0 });
  }
  // From the sidewalk to the lot, which may stand a little askew where the road bends.
  for (const w of mine) {
    if (!busy || w.drive) p.flat([w.corners[0], w.corners[1], at(w.s1, OUTER), at(w.s0, OUTER)], w.drive ? DIP : WALK - 0.03, COLORS.walk);
    if (!paved && !w.drive) strip(GRASS, INNER, WALK - 0.03, COLORS.walk, w.s0, w.s1);
  }

  // What stands between the sidewalk and the road never blocks a way in, and never stands in something else.
  const taken: [number, number][] = mine.map((w) => [w.s0, w.s1]);
  const LINE_AT = 0.75;
  for (const [id, sd, s] of Object.values(GATES)) if (!k.round && sd === side && ROADS.find((r) => r.id === id)!.path === path) taken.push([s - 1.8, s + 1.8]);
  for (const w of mine) out.posts.push(at(w.mid, LINE_AT));
  const claim = (s: number, half: number, slack = 0): number | null => {
    for (let d = 0; d <= slack; d += 0.6) for (const q of d ? [s + d, s - d] : [s]) if (q - half > from + 1.5 && q + half < to - 1.5 && !taken.some(([a, b]) => q + half > a && q - half < b)) { taken.push([q - half, q + half]); out.posts.push(at(q, LINE_AT)); return q; }
    return null;
  };
  /** Paints something at the roadside with x along the road and z away from it. */
  const stand = (s: number, o: number, fn: () => void) => { const [x, z] = at(s, o); const t = path.at(s); p.within({ x, z, yaw: Math.atan2(-t.dz * side, t.dx * side) }, fn); };
  const [length, other] = [to - from, n % 2];
  const step = busy ? 21 : avenue ? 36 : k.round ? 30 : 44;
  for (let s = from + step * (other ? 0.75 : 0.25); s < to; s += step) { const q = claim(s, 0.5, 6); if (q !== null) { out.lamps.push(at(q, LINE_AT)); stand(q, LINE_AT, () => lamp(p, [0, 0])); } }
  // A mailbox beside every front walk.
  if (st.zone === 'homes') for (const w of mine) if (!w.drive && w.width < 2.1) {
    const q = claim(w.s1 + 0.6, 0.25, 3);
    if (q !== null) stand(q, 0.5, () => {
      p.box(0, 0, 0, 0.1, 1.02, 0.1, COLORS.wood, 0, true);
      p.box(0, 1.02, 0, 0.22, 0.24, 0.46, COLORS.box);
      p.box(0.125, 1.1, 0, 0.03, 0.2, 0.05, COLORS.flag);
    });
  }
  // Trees keep a loose rhythm: no two gaps and no two crowns are quite the same.
  const sway = busy ? 1 : 4;
  for (let s = from + 5 + other * 4; s < to - 3; s += (busy ? 13 : 10.5) + rnd() * sway) {
    const q = claim(s, 1.3, paved ? 3 : 0);
    if (q === null || (!busy && rnd() < 0.12)) continue;
    const big = rnd();
    out.trees.push({ at: at(q, LINE_AT), scale: st.zone === 'downtown' ? 0.48 + big * 0.14 : 0.52 + big * big * 0.34, kind: st.zone === 'downtown' ? 'tall' : big < 0.16 ? 'tall' : 'round' });
    if (paved) stand(q, LINE_AT, () => p.sheet(-0.6, -0.52, 0.6, 0.52, WALK + 0.012, COLORS.soil));
  }
  // Benches come with the people who sit on them; see `src/life`.
  const bins = busy ? 42 : avenue ? 0 : 95;
  if (bins) for (let s = from + bins * 0.4 + other * 9; s < to; s += bins) { const q = claim(s, 0.35, 8); if (q !== null) { const [x, z] = at(q, LINE_AT); bin(p, x, z); } }
  if (busy || st.id === 'riverside') for (let s = from + 8 + other * 5; s < to; s += busy ? 10.5 : 24) { const q = claim(s, 1, 2); if (q !== null) stand(q, LINE_AT, () => planter(p, 0, 0, rnd)); }
  const h = length > 60 ? claim(from + length * (other ? 0.72 : 0.33), 0.35, 8) : null;
  if (h !== null) stand(h, 0.5, () => hydrant(p, 0, 0));
}

/** Between the lots of the straight streets: gardens grow together at the back, and between shop walls there is pavement. */
function between(p: Paint, st: CityStreet, rnd: () => number, out: Streets): void {
  const row = STREETS.indexOf(st);
  if (row > 3) return;
  const { busy, stone } = styleOf(st);
  for (const s of [-1, 1]) for (const [i, x] of [...ALONG.map((v) => v - PLOT[0] / 2 - 1), ALONG[ALONG.length - 1]! + PLOT[0] / 2 + 1].entries()) {
    const Z = row * BLOCK;
    if (busy) { for (let a = plot; a < plot + PLOT[1] - 0.01; a += 6) p.sheet(x - 1, Z + Math.min(s * a, s * (a + 6)), x + 1, Z + Math.max(s * a, s * Math.min(a + 6, plot + PLOT[1])), 0.03, stone); continue; }
    // This gap is the way to the bridge.
    if (row === 0 && s < 0 && x === BRIDGE) continue;
    const kind = rnd();
    // A loose hedge, a few trees that lean together, or both.
    if (kind < 0.55) for (let a = 13 + rnd() * 5; a < 30 + rnd() * 14; a += 1.25 + rnd() * 0.7) out.trees.push({ at: [x + (rnd() - 0.5) * 0.4, Z + s * a], scale: 0.85 + rnd() * 0.45, kind: 'bush' });
    if (st.zone === 'homes' || i % 2) for (let a = 33 + rnd() * 6; a < 51; a += 3 + rnd() * 5.5) out.trees.push({ at: [x + (rnd() - 0.5) * 1.2, Z + s * a], scale: 0.48 + rnd() * rnd() * 0.5, kind: rnd() < 0.45 ? 'tall' : 'round' });
  }
}

/** The round end of a street: a circle to turn in, with a planted island. The sidewalk is laid like any other. */
function circle(p: Paint, c: Crossing, path: Path, out: Streets): void {
  const mid: Vec2 = c.at;
  const n = Math.ceil(path.length / 1.9);
  const around = Array.from({ length: n + 1 }, (_, i) => path.beside((path.length * i) / n, 0.02));
  around.push(around[0]!);
  for (let i = 0; i <= n; i++) p.flat([mid, around[i]!, around[i + 1]!], ROAD, COLORS.road);
  const r = CIRCLE.island;
  p.ring(...mid, r - 0.2, r, WALK, COLORS.curb, 0, Math.PI * 2, 26);
  p.tube(mid[0], 0, mid[1], r, WALK - 0.004, COLORS.curb, 26);
  p.ring(...mid, 0, r - 0.2, WALK + 0.004, COLORS.grass, 0, Math.PI * 2, 26);
  block(p, mid[0], mid[1], r * 0.72);
  out.trees.push({ at: mid, scale: 0.86, kind: 'round' });
  for (let i = 0; i < 7; i++) out.trees.push({ at: [mid[0] + Math.cos(i * 0.9 + 0.3) * 1.9, mid[1] + Math.sin(i * 0.9 + 0.3) * 1.9], scale: 0.62 + (i % 3) * 0.14, kind: 'bush' });
  for (const a of [0.9, 2.6, 4.7]) { const at: Vec2 = [mid[0] + Math.cos(a) * 2.5, mid[1] + Math.sin(a) * 2.5]; p.tube(at[0], WALK, at[1], 0.3, 0.24, COLORS.blooms[Math.floor(a) % 4]!, 7, 0.2); }
}

/** Every crossing: roadway, rounded corners, crosswalks, signs and lamps. */
export function buildCrossings(): Streets {
  const p = new Paint();
  const out: Streets = { paint: p, lamps: [], trees: [], plates: [], posts: [], drives: [] };
  const named = new Set<string>();
  for (const c of CROSSINGS) if (!c.round) {
    const frame: Frame = { x: c.at[0], z: c.at[1], yaw: c.yaw };
    const has = (s: Side) => c.legs.includes(s);
    /** The street that leaves a crossing by this leg. */
    const by = (s: Side) => ROADS.find((r) => (r.a === c.id && r.legs[0] === s) || (r.b === c.id && r.legs[1] === s))!.street;
    p.within(frame, () => {
      p.sheet(-road - 0.02, -road - 0.02, road + 0.02, road + 0.02, ROAD, COLORS.road);
      for (const leg of ['n', 'e', 's', 'w'] as Side[]) {
        // Every leg is painted as if it went south, and turned into place.
        p.within({ x: 0, z: 0, yaw: { s: 0, e: Math.PI / 2, n: Math.PI, w: -Math.PI / 2 }[leg] }, () => {
          if (has(leg)) {
            p.sheet(-road - 0.02, road + 0.02, road + 0.02, walk, ROAD, COLORS.road);
            for (let x = -3.5; x < 3.6; x += 1) p.sheet(x - 0.25, verge, x + 0.25, walk, ROAD + LINE, COLORS.bar);
            // Whoever comes in keeps right, and stops here.
            p.sheet(0.2, walk + 1.1, road - 0.2, walk + 1.5, ROAD + LINE, COLORS.bar);
            return;
          }
          // No road this way: the sidewalk goes straight on, and is wide enough for both crosswalks to end on it.
          p.sheet(-walk, road, walk, road + 0.16, WALK, COLORS.curb);
          p.edge([-walk, road], [walk, road], 0, WALK, COLORS.curb, [0, 0]);
          p.sheet(-walk, road + 0.16, walk, walk, WALK - 0.02, COLORS.seam);
          for (let x = -walk; x < walk - 0.01; x += (2 * walk) / 8) { p.sheet(x + 0.02, verge, x + (2 * walk) / 8 - 0.02, walk, WALK, COLORS.walk); p.sheet(x + 0.02, road + 0.16, x + (2 * walk) / 8 - 0.02, verge - 0.04, WALK, COLORS.walk); }
          p.edge([-walk, walk], [walk, walk], 0, WALK, COLORS.seam, [0, 50]);
          for (const e of [-1, 1]) p.edge([e * walk, road + 0.16], [e * walk, verge], 0, WALK, COLORS.seam, [e * 50, road]);
        });
      }
      for (const [e, d] of [[-1, -1], [1, -1], [1, 1], [-1, 1]] as const) {
        const [across, down] = [e > 0 ? 'e' : 'w', d > 0 ? 's' : 'n'] as [Side, Side];
        if (!has(across) || !has(down)) continue;
        /** From the point where the two curbs would meet, into the block. */
        const at = (a: number, b: number): Vec2 => [e * (road + a), d * (road + b)];
        const arc = (r: number, n: number): Vec2[] => Array.from({ length: n + 1 }, (_, k): Vec2 => at(ROUND - r * Math.cos((k / n) * Math.PI / 2), ROUND - r * Math.sin((k / n) * Math.PI / 2)));
        p.flat([at(0, 0), at(ROUND, 0), at(ROUND, ROUND), at(0, ROUND)], ROAD - 0.004, COLORS.road);
        const [edge, top] = [arc(ROUND, 6), arc(ROUND - 0.16, 6)];
        p.flat([...top, at(TURN, 0.16), at(TURN, TURN), at(0.16, TURN)], WALK, COLORS.walk);
        for (let k = 0; k < 6; k++) { p.flat([edge[k]!, edge[k + 1]!, top[k + 1]!, top[k]!], WALK, COLORS.curb); p.edge(edge[k]!, edge[k + 1]!, 0, WALK, COLORS.curb, at(-9, -9)); }
        p.flat([at(ROUND, 0), at(TURN, 0), at(TURN, 0.16), at(ROUND, 0.16)], WALK, COLORS.curb);
        p.flat([at(0, ROUND), at(0, TURN), at(0.16, TURN), at(0.16, ROUND)], WALK, COLORS.curb);
        p.edge(at(ROUND, 0), at(TURN, 0), 0, WALK, COLORS.curb, at(ROUND, -9));
        p.edge(at(0, ROUND), at(0, TURN), 0, WALK, COLORS.curb, at(-9, ROUND));
        p.edge(at(TURN, 0), at(TURN, TURN), 0, WALK, COLORS.seam, at(50, 0));
        p.edge(at(0, TURN), at(TURN, TURN), 0, WALK, COLORS.seam, at(0, 50));
        // The names go on the first corner between two streets, lamps on the others.
        const post = at(TURN + 0.3, TURN + 0.3);
        const spot = toTown(frame, post);
        const [a, b] = [by(across), by(down)];
        const key = `${c.id} ${a.id} ${b.id}`;
        if (!named.has(key) && [...named].filter((q) => q.startsWith(`${c.id} `)).length < 2) {
          named.add(key);
          p.box(post[0], 0, post[1], 0.09, 3.2, 0.09, COLORS.post, 0, true);
          out.plates.push({ at: spot, y: 2.72, yaw: c.yaw, text: STREETS.indexOf(a) }, { at: spot, y: 3.02, yaw: c.yaw + Math.PI / 2, text: STREETS.indexOf(b) });
        } else { out.lamps.push(spot); lamp(p, post); }
      }
    });
  }
  out.posts.push(...out.lamps);
  return out;
}
