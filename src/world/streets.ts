import { Color } from 'three/webgpu';
import { AVENUES, SIDEWALK, STREETS, type CityStreet } from '../model/city';
import { ALONG, PLOT, RIVER, riverAt, STREET, toTown, type Frame } from '../model/town';
import type { LotDoc, Vec2 } from '../model/types';

type V3 = [number, number, number];
const c = new Color();
const rgb = (hex: string): V3 => { c.set(hex); return [c.r, c.g, c.b]; };
const COLORS = {
  road: rgb('#55575c'), line: rgb('#e9dfb8'), curb: rgb('#b9b5aa'), walk: rgb('#c6c0b2'), seam: rgb('#a39d90'), post: rgb('#2c3436'), lamp: rgb('#fff1cf'),
  sand: rgb('#cdb98c'), rock: rgb('#8d8a82'), box: rgb('#3f6f88'), flag: rgb('#c4553d'), wood: rgb('#8d6b4c'), bar: rgb('#dedacd'), soil: rgb('#5a4636'), bin: rgb('#3d5a4c'), hydrant: rgb('#c8452f'), planter: rgb('#8f8578'), path: rgb('#c9b78f'),
  brick: rgb('#bd9c84'), slab: rgb('#b7b6b1'), leaf: rgb('#4f7a34'), blooms: ['#d9607a', '#e8b54a', '#8f6fb5', '#f0ede2'].map(rgb),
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

export interface Lot { frame: Frame; lot: Pick<LotDoc, 'size' | 'paths'> | null }
export interface Tree { at: Vec2; scale: number; kind: 'round' | 'tall' | 'bush' }
/** Name plates on a post at a corner. `text` counts the streets first, then the avenues. */
export interface Plate { at: Vec2; y: number; along: 'x' | 'z'; text: number }
export interface Streets {
  /** What stands beside the road, and where cars cross the sidewalk. */
  posts: Vec2[]; drives: { street: string; x: number; south: boolean; width: number }[]; paint: Paint; /** Where street lamps stand. */ lamps: Vec2[]; trees: Tree[]; plates: Plate[] }
export interface Land { paint: Paint; hills: Paint; trees: Tree[]; water: { position: number[]; across: number[] } }

const ROAD = 0.05;
const WALK = 0.11;
/** Paint on the road lies high enough above it to stay whole when seen from a tower. */
const LINE = 0.02;
const { road, verge, walk, plot } = STREET;
const EAST = AVENUES[1]!.x;
/** Where the curb of a street gives way to the rounded corner of the block. */
const TURN = walk - road;
const ROUND = 3;
/** Streets run between the inner corners of the avenues. */
const REACH = EAST - walk;
/** The first and the last street end in a bend: their far side has no crossing. */
const bend = (s: CityStreet): number => (s === STREETS[0] ? -1 : s === STREETS[STREETS.length - 1] ? 1 : 0);
/** What is left of a stretch once pieces are cut out of it. */
export function spans(from: number, to: number, cuts: [number, number][]): [number, number][] {
  const out: [number, number][] = [];
  let x = from;
  for (const [a, b] of [...cuts].sort((p, q) => p[0] - q[0])) { if (a > x + 0.01) out.push([x, Math.min(a, to)]); x = Math.max(x, b); if (x >= to) break; }
  if (x < to - 0.01) out.push([x, to]);
  return out;
}
const dice = (seed: number) => () => ((seed = (seed * 16807) % 2147483647) - 1) / 2147483646;

function lamp(p: Paint, [x, z]: Vec2): void {
  p.box(x, 0, z, 0.26, 0.5, 0.26, COLORS.post, 0, true);
  p.box(x, 0.5, z, 0.11, 2.9, 0.11, COLORS.post, 0, true);
  p.box(x, 3.4, z, 0.3, 0.06, 0.3, COLORS.post);
  p.box(x, 3.46, z, 0.26, 0.42, 0.26, COLORS.lamp, 2.2);
  p.box(x, 3.88, z, 0.4, 0.06, 0.4, COLORS.post);
  p.box(x, 3.94, z, 0.22, 0.12, 0.22, COLORS.post);
}
function bin(p: Paint, x: number, z: number): void {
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
function planter(p: Paint, x: number, z: number, rnd: () => number): void {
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
function block(p: Paint, x: number, z: number, w: number, d = w): void {
  const c: Vec2[] = [[x - w, z - d], [x + w, z - d], [x + w, z + d], [x - w, z + d]];
  c.forEach((a, i) => { const b = c[(i + 1) % 4]!; p.solid.push(a[0], 0, a[1], b[0], 0, b[1], b[0], 1.2, b[1], a[0], 0, a[1], b[0], 1.2, b[1], a[0], 1.2, a[1]); });
}

/** One street between the avenues: roadway, sidewalks and everything that stands along them. */
export function buildStreet(st: CityStreet, lots: Lot[]): Streets {
  const p = new Paint();
  const rnd = dice(77 + STREETS.indexOf(st) * 131);
  // Ways that cross the strip between a lot and the road.
  const ways = lots.flatMap(({ frame, lot }) => (lot?.paths ?? []).flatMap((w) => w.points.filter((q) => q[1] > lot!.size[1] / 2 - 0.2).map((q) => ({ x: toTown(frame, q)[0], south: frame.turn === 1, width: w.width, drive: w.width > 2.8 }))));
  const paved = st.zone !== 'homes';
  const busy = st.zone === 'shops' || st.zone === 'downtown';
  const stone = st.zone === 'shops' ? COLORS.brick : st.zone === 'downtown' ? COLORS.slab : COLORS.walk;
  const Z = st.z;

  // Roadway in stretches, so no triangle is long enough to be clipped badly up close.
  const mouth = EAST - road;
  for (let x = -mouth; x < mouth - 0.01; x += 8) p.sheet(x, Z - road, Math.min(mouth, x + 8), Z + road, ROAD, COLORS.road);
  for (let x = -102; x < 100; x += 6) p.sheet(x, Z - 0.07, x + 2.6, Z + 0.07, ROAD + LINE, COLORS.line);
  for (const e of [-1, 1]) {
    // Crosswalk where the sidewalk of the avenue goes on, and a line to stop at. Traffic keeps to the right.
    for (let z = -3.5; z < 3.6; z += 1) p.sheet(Math.min(e * REACH, e * (EAST - verge)), Z + z - 0.25, Math.max(e * REACH, e * (EAST - verge)), Z + z + 0.25, ROAD + LINE, COLORS.bar);
    const [a, b] = [e * (REACH - 1.5), e * (REACH - 1.1)];
    p.sheet(Math.min(a, b), Z + (e > 0 ? 0.2 : -road + 0.2), Math.max(a, b), Z + (e > 0 ? road - 0.2 : -0.2), ROAD + LINE, COLORS.bar);
  }

  const lamps: Vec2[] = [];
  const trees: Tree[] = [];
  const posts: Vec2[] = [];
  for (const south of [false, true]) {
    const s = south ? 1 : -1;
    const strip = (a: number, b: number, y: number, col: V3, x0: number, x1: number) => p.sheet(x0, Z + Math.min(s * a, s * b), x1, Z + Math.max(s * a, s * b), y, col);
    const face = (at: number, x0: number, x1: number, y0: number, y1: number, col: V3, toRoad: boolean) => p.edge([x0, Z + s * at], [x1, Z + s * at], y0, y1, col, [x0, Z + s * (toRoad ? 0 : 50)]);
    const mine = ways.filter((w) => w.south === south);
    const drives = mine.filter((w) => w.drive).map((w): [number, number] => [w.x - w.width / 2, w.x + w.width / 2]);
    // On the outside of a bend the sidewalk runs on to where the ring around the corner begins.
    const reach = bend(st) === s ? EAST : REACH;
    const every = (x0: number, x1: number, step: number, fn: (a: number, b: number) => void) => { for (let x = x0; x < x1 - 0.01; x += step) fn(x, Math.min(x1, x + step)); };
    // Curb and sidewalk both dip at every driveway.
    for (const [a, b] of spans(-reach, reach, drives)) every(a, b, 8, (x0, x1) => { strip(road, road + 0.16, WALK, COLORS.curb, x0, x1); face(road, x0, x1, 0, WALK, COLORS.curb, true); });
    const DIP = ROAD + 0.03;
    const SLOPE = 0.45;
    const [inner, outer] = [paved ? road + 0.16 : verge, busy ? plot : walk];
    for (const [a, b] of spans(-reach, reach, drives.map(([x0, x1]) => [x0 - SLOPE, x1 + SLOPE]))) {
      every(a, b, 1.9, (x0, x1) => {
        strip(verge, walk, WALK, COLORS.walk, x0, Math.max(x0, x1 - 0.04));
        if (paved) strip(road + 0.16, verge - 0.04, WALK, stone, x0, Math.max(x0, x1 - 0.04));
        if (busy) strip(walk + 0.03, plot, WALK, stone, x0, Math.max(x0, x1 - 0.04));
      });
      every(a, b, 8, (x0, x1) => { strip(inner, outer, WALK - 0.02, COLORS.seam, x0, x1); if (!paved) face(verge, x0, x1, 0, WALK, COLORS.seam, true); face(outer, x0, x1, 0, WALK, COLORS.seam, false); });
    }
    for (const [x0, x1] of drives) {
      strip(road - 0.02, plot, DIP, COLORS.walk, x0, x1);
      for (const [lo, hi] of [[x0, x0 - SLOPE], [x1, x1 + SLOPE]] as const) {
        const [l, r, yl, yr] = lo < hi ? [lo, hi, DIP, WALK] : [hi, lo, WALK, DIP];
        const [n, f] = [Z + Math.min(s * inner, s * outer), Z + Math.max(s * inner, s * outer)];
        p.quad([l, yl, f], [r, yr, f], [r, yr, n], [l, yl, n], COLORS.walk);
      }
    }
    // The far end of the crosswalk at a bend.
    if (reach === EAST) for (const e of [-1, 1]) strip(road + 0.16, verge, WALK - 0.004, COLORS.walk, Math.min(e * REACH, e * (EAST - verge)), Math.max(e * REACH, e * (EAST - verge)));
    for (const w of mine) if (!w.drive) {
      const [a, b] = [w.x - w.width / 2, w.x + w.width / 2];
      if (!paved) strip(road + 0.16, verge, WALK - 0.03, COLORS.walk, a, b);
      if (!busy) strip(walk, plot, WALK - 0.03, COLORS.walk, a, b);
    }

    // What stands between the sidewalk and the road never blocks a way in, and never stands in something else.
    const taken: [number, number][] = mine.map((w) => [w.x - w.width / 2, w.x + w.width / 2]);
    const line = Z + s * (road + 0.75);
    for (const w of mine) posts.push([w.x, line]);
    const claim = (x: number, half: number, slack = 0): number | null => {
      for (let d = 0; d <= slack; d += 0.6) for (const q of d ? [x + d, x - d] : [x]) if (Math.abs(q) + half < REACH - 1 && !taken.some(([a, b]) => q + half > a && q - half < b)) { taken.push([q - half, q + half]); posts.push([q, line]); return q; }
      return null;
    };
    const step = busy ? 21 : 50;
    for (let x = -100 + (south ? step / 2 : 0) + (busy ? 5 : 0); x <= 101; x += step) { const q = claim(x, 0.5, 6); if (q !== null) { lamps.push([q, line]); lamp(p, [q, line]); } }
    // A mailbox beside every front walk.
    if (st.zone === 'homes') for (const w of mine) if (!w.drive && w.width < 2.1) {
      const q = claim(w.x + w.width / 2 + 0.6, 0.25, 3);
      if (q === null) continue;
      const z = Z + s * (road + 0.5);
      p.box(q, 0, z, 0.1, 1.02, 0.1, COLORS.wood, 0, true);
      p.box(q, 1.02, z, 0.22, 0.24, 0.46, COLORS.box);
      p.box(q + 0.125, 1.1, z, 0.03, 0.2, 0.05, COLORS.flag);
    }
    for (let x = -98 + (south ? 4 : 0); x <= 99; x += busy ? 14 : 13) {
      const q = claim(x, 1.3, paved ? 3 : 0);
      if (q === null) continue;
      trees.push({ at: [q, line], scale: (st.zone === 'downtown' ? 0.5 : 0.6) + rnd() * 0.12, kind: st.zone === 'downtown' ? 'tall' : 'round' });
      if (paved) p.sheet(q - 0.6, line - 0.52, q + 0.6, line + 0.52, WALK + 0.012, COLORS.soil);
    }
    const seats = st.zone === 'homes' ? [south ? -62 : 21] : st.zone === 'rows' ? [-63, 21] : [-84, -42, 0, 42, 84].map((x) => x + (south ? 9 : -9));
    // Benches come with the people who sit on them; see `src/life`.
    for (const x of seats) { const k = claim(x, 0.35, 8); if (k !== null) bin(p, k, line); }
    if (busy) for (let x = -95; x <= 95; x += 10.5) { const q = claim(x + (south ? 5 : 0), 1, 2); if (q !== null) planter(p, q, line, rnd); }
    const h = claim(south ? 66 : -34, 0.35, 8);
    if (h !== null) hydrant(p, h, Z + s * (road + 0.5));

    // Between neighbors: trees at the back where there are gardens, pavement where there are shop walls.
    const gaps = [...ALONG.map((x) => x - PLOT[0] / 2 - 1), ALONG[ALONG.length - 1]! + PLOT[0] / 2 + 1];
    for (const [i, x] of gaps.entries()) {
      if (busy) { every(plot, plot + PLOT[1], 6, (a, b) => strip(a, b, 0.03, stone, x - 1, x + 1)); continue; }
      // This gap is the way to the bridge.
      if (st.id === 'maple' && !south && x === BRIDGE) continue;
      if (st.zone === 'homes') for (const k of [34, 41, 48]) trees.push({ at: [x + (rnd() - 0.5), Z + s * (k + rnd() * 3)], scale: 0.62 + rnd() * 0.2, kind: rnd() < 0.5 ? 'tall' : 'round' });
      else if (i % 2) trees.push({ at: [x, Z + s * (47 + rnd() * 2)], scale: 0.5 + rnd() * 0.1, kind: 'tall' });
    }
  }
  return { paint: p, lamps, trees, plates: [], posts, drives: ways.filter((w) => w.drive).map((w) => ({ street: st.id, x: w.x, south: w.south, width: w.width })) };
}

/** The two avenues, every corner where they meet a street, and the bends at either end. */
export function buildAvenues(): Streets {
  const p = new Paint();
  const out: Streets = { paint: p, lamps: [], trees: [], plates: [], posts: [], drives: [] };
  const rnd = dice(911);
  const [first, last] = [STREETS[0]!.z, STREETS[STREETS.length - 1]!.z];
  AVENUES.forEach((av, n) => {
    const X = av.x;
    // Toward the blocks.
    const e = X > 0 ? -1 : 1;
    const strip = (a: number, b: number, y: number, col: V3, z0: number, z1: number) => p.sheet(X + Math.min(a, b), z0, X + Math.max(a, b), z1, y, col);
    for (let z = first; z < last - 0.01; z += 8) p.sheet(X - road, z, X + road, Math.min(last, z + 8), ROAD, COLORS.road);
    for (const s of [first, last]) {
      const o = s === first ? -1 : 1;
      // Roadway, curb, grass and sidewalk swing round the bend together.
      p.flat([[X, s], [X + e * road, s], [X + e * road, s + o * road], [X, s + o * road]], ROAD, COLORS.road);
      const from = Math.atan2(o, 0);
      const to = from + (Math.atan2(0, -e) - from > Math.PI ? Math.atan2(0, -e) - from - 2 * Math.PI : Math.atan2(0, -e) - from);
      const [lo, hi] = [Math.min(from, to), Math.max(from, to)];
      const at = (r: number, t: number): Vec2 => [X + Math.cos(t) * r, s + Math.sin(t) * r];
      const square = (t: number): Vec2 => at(walk / Math.max(Math.abs(Math.cos(t)), Math.abs(Math.sin(t))), t);
      const N = 12;
      for (let i = 0; i < N; i++) {
        const [a, b] = [lo + ((hi - lo) * i) / N, lo + ((hi - lo) * (i + 1)) / N];
        p.flat([[X, s], at(road, a), at(road, b)], ROAD, COLORS.road);
        p.flat([at(road, a), at(road + 0.16, a), at(road + 0.16, b), at(road, b)], WALK, COLORS.curb);
        // Paved out to a square corner, so that people can keep going straight.
        const [c, d] = [square(a), square(b)];
        p.flat([at(road + 0.16, a), c, d, at(road + 0.16, b)], WALK, COLORS.walk);
        p.edge(at(road, a), at(road, b), 0, WALK, COLORS.curb, [X, s]);
        p.edge(c, d, 0, WALK, COLORS.seam, at(50, (a + b) / 2));
      }
    }
    // Both sides of the avenue: the outer one without a break, the inner one from corner to corner.
    const blocks: [number, number][] = STREETS.slice(1).map((s, i) => [STREETS[i]!.z + walk, s.z - walk]);
    for (const side of [e, -e]) for (const [z0, z1] of side === e ? blocks : [[first, last] as [number, number]]) {
      const far: Vec2 = [X + side * 50, z0];
      for (let z = z0; z < z1 - 0.01; z += 8) {
        const q = Math.min(z1, z + 8);
        strip(side * road, side * (road + 0.16), WALK, COLORS.curb, z, q);
        strip(side * verge, side * walk, WALK - 0.02, COLORS.seam, z, q);
        p.edge([X + side * road, z], [X + side * road, q], 0, WALK, COLORS.curb, [X, z]);
        p.edge([X + side * verge, z], [X + side * verge, q], 0, WALK, COLORS.seam, [X, z]);
        p.edge([X + side * walk, z], [X + side * walk, q], 0, WALK, COLORS.seam, far);
      }
      for (let z = z0; z < z1 - 0.05; z += 1.9) strip(side * verge, side * walk, WALK, COLORS.walk, z, Math.min(z1, z + 1.86));
      const line = X + side * (road + 0.75);
      let k = side === e ? 0 : 1;
      for (let z = z0 + 9; z < z1 - 6; z += 12.5, k++) {
        // Corners stay clear, and so do both ends of every crosswalk.
        const near = STREETS.some((s) => (side === e ? Math.abs(s.z - z) < 11 : Math.abs(Math.abs(s.z - z) - SIDEWALK) < 2.6));
        if (k % 3 === 1 && !near) { out.lamps.push([line, z]); lamp(p, [line, z]); }
        else if (!near) out.trees.push({ at: [line, z], scale: 0.6 + rnd() * 0.14, kind: 'round' });
      }
    }
    STREETS.forEach((s, i) => {
      for (const d of [-1, 1]) {
        if (bend(s) === d) continue;
        const v = s.z + d * road;
        const u = X + e * road;
        /** From the point where the two curbs would meet, into the block. */
        const at = (a: number, b: number): Vec2 => [u + e * a, v + d * b];
        const arc = (r: number, n: number): Vec2[] => Array.from({ length: n + 1 }, (_, k): Vec2 => at(ROUND - r * Math.cos((k / n) * Math.PI / 2), ROUND - r * Math.sin((k / n) * Math.PI / 2)));
        p.flat([at(0, 0), at(ROUND, 0), at(ROUND, ROUND), at(0, ROUND)], ROAD - 0.004, COLORS.road);
        const [rim, top] = [arc(ROUND, 6), arc(ROUND - 0.16, 6)];
        p.flat([...top, at(TURN, 0.16), at(TURN, TURN), at(0.16, TURN)], WALK, COLORS.walk);
        for (let k = 0; k < 6; k++) { p.flat([rim[k]!, rim[k + 1]!, top[k + 1]!, top[k]!], WALK, COLORS.curb); p.edge(rim[k]!, rim[k + 1]!, 0, WALK, COLORS.curb, at(-9, -9)); }
        p.flat([at(ROUND, 0), at(TURN, 0), at(TURN, 0.16), at(ROUND, 0.16)], WALK, COLORS.curb);
        p.flat([at(0, ROUND), at(0, TURN), at(0.16, TURN), at(0.16, ROUND)], WALK, COLORS.curb);
        p.edge(at(ROUND, 0), at(TURN, 0), 0, WALK, COLORS.curb, at(ROUND, -9));
        p.edge(at(0, ROUND), at(0, TURN), 0, WALK, COLORS.curb, at(-9, ROUND));
        p.edge(at(TURN, 0), at(TURN, TURN), 0, WALK, COLORS.seam, at(50, 0));
        p.edge(at(0, TURN), at(TURN, TURN), 0, WALK, COLORS.seam, at(0, 50));
        // Crosswalk over the avenue in line with the sidewalk of the street.
        const [c0, c1] = [s.z + d * verge, s.z + d * walk].sort((a, b) => a - b) as [number, number];
        strip(-e * (road + 0.16), -e * verge, WALK - 0.004, COLORS.walk, c0, c1);
        for (let x = -3.5; x < 3.6; x += 1) strip(x - 0.25, x + 0.25, ROAD + LINE, COLORS.bar, c0, c1);
        // Whoever comes toward the street keeps right.
        const stop = s.z + d * (walk + 1.1);
        strip(d > 0 ? 0.2 : -road + 0.2, d > 0 ? road - 0.2 : -0.2, ROAD + LINE, COLORS.bar, Math.min(stop, stop + d * 0.4), Math.max(stop, stop + d * 0.4));
        // On one corner a sign, on the other a lamp.
        const post = at(TURN + 0.3, TURN + 0.3);
        if (d === (i ? -1 : 1)) {
          p.box(post[0], 0, post[1], 0.09, 3.2, 0.09, COLORS.post, 0, true);
          out.plates.push({ at: post, y: 2.72, along: 'x', text: i }, { at: post, y: 3.02, along: 'z', text: STREETS.length + n });
        } else { out.lamps.push(post); lamp(p, post); }
      }
    });
    for (let i = 1; i < STREETS.length; i++) for (let z = STREETS[i - 1]!.z + walk + 3; z < STREETS[i]!.z - walk - 4; z += 6) strip(-0.07, 0.07, ROAD + LINE, COLORS.line, z, z + 2.6);
    for (const at of [[X - e * (road + 0.5), STREETS[1]!.z + 14], [X + e * (road + 0.5), STREETS[3]!.z - 30]] as Vec2[]) { hydrant(p, ...at); out.posts.push(at); }
  });
  out.posts.push(...out.lamps, ...out.trees.map((q) => q.at));
  return out;
}

/** Where a footpath leads from Maple Street over the river. */
export const BRIDGE = -63;

/** The river and its bridge, the hills and the woods around the city. */
export function buildLand(wild: number): Land {
  const p = new Paint();
  const rnd = dice(77);
  // The river: sand, stones and moving water.
  const water: Land['water'] = { position: [], across: [] };
  const far = 420;
  const step = 5;
  const bank = (x: number, off: number): V3 => { const slope = (riverAt(x + 0.5) - riverAt(x - 0.5)); const l = Math.hypot(1, slope); return [x - (slope / l) * off, 0, riverAt(x) + off / l]; };
  for (let x = -far; x < far; x += step) {
    const at = (off: number, y: number, q: number): V3 => { const v = bank(q, off); return [v[0], y, v[2]]; };
    const edge = (q: number) => 1.4 + 0.7 * Math.sin(q * 0.43) + 0.4 * Math.sin(q * 1.1);
    const [n0, n1, m0, m1] = [RIVER + edge(x), RIVER + edge(x + step), RIVER + edge(x + 40), RIVER + edge(x + step + 40)];
    p.quad(at(n0, 0.03, x), at(n1, 0.03, x + step), at(-m1, 0.03, x + step), at(-m0, 0.03, x), COLORS.sand);
    for (const [a, b, d] of [[at(RIVER, 0.07, x), at(RIVER, 0.07, x + step), at(-RIVER, 0.07, x + step)], [at(RIVER, 0.07, x), at(-RIVER, 0.07, x + step), at(-RIVER, 0.07, x)]] as const) water.position.push(...a, ...b, ...d);
    water.across.push(1, 1, -1, 1, -1, -1);
    // Nobody walks on water, except over the bridge.
    for (const off of [RIVER + 0.3, -RIVER - 0.3]) for (const [q0, q1] of spans(x, x + step, [[BRIDGE - 1.15, BRIDGE + 1.15]])) {
      if (Math.abs(x) > 140) continue;
      const [u, v] = [at(off, 0, q0), at(off, 0, q1)];
      p.solid.push(u[0], 0, u[2], v[0], 0, v[2], v[0], 3, v[2], u[0], 0, u[2], v[0], 3, v[2], u[0], 3, u[2]);
    }
  }
  bridge(p);
  // Soft hills close the horizon.
  const hills = new Paint();
  const rise = (a: number, k: number): number => k * Math.max(5, 13 + 9 * Math.sin(a * 3 + 1.2) + 6 * Math.sin(a * 7) + 3 * Math.sin(a * 13 + 2));
  const MID = STREETS[STREETS.length - 1]!.z / 2;
  const RINGS = 14;
  const ringAt = (a: number, i: number): V3 => { const t = i / RINGS; return [Math.cos(a) * (215 + t * 170), Math.max(-0.5, rise(a + t * 0.25, Math.sin(t * Math.PI * 0.62) * Math.min(1, (1 - t) * 5)) * 1.4), MID + Math.sin(a) * (320 + t * 150)]; };
  // They begin in the color of the grass, and end in it, so there is no edge on the map.
  const low = rgb('#4e8228'); const high = rgb('#6f9f7c');
  for (let i = 0; i < 96; i++) for (let j = 0; j < RINGS; j++) {
    const [a, b] = [(i / 96) * 6.28319, ((i + 1) / 96) * 6.28319];
    const tone = low.map((v, k) => v + (high[k]! - v) * Math.min((j / (RINGS - 1)) ** 1.4 * 1.5, (RINGS - 1 - j) / 3, 1)) as V3;
    hills.quad(ringAt(a, j), ringAt(b, j), ringAt(b, j + 1), ringAt(a, j + 1), tone);
  }
  for (let i = 0; i < 110; i++) {
    const v = bank((rnd() - 0.5) * 300, (rnd() < 0.7 ? 1 : -1) * (RIVER + 0.1 + rnd() * 0.9));
    stone(p, v[0], v[2], 0.18 + rnd() * rnd() * 0.75, rnd);
  }

  const trees: Tree[] = [];
  const put = (x: number, z: number, scale: number, kind: Tree['kind']) => trees.push({ at: [x, z], scale, kind });
  const open = (x: number) => Math.abs(x - BRIDGE) > 5;
  // Woods all around: across the river, behind the last street, and outside both avenues.
  const south = STREETS[STREETS.length - 1]!.z + plot + PLOT[1];
  const wood = (n: number, spot: () => Vec2) => { for (let i = 0; i < n; i++) { const [x, z] = spot(); if (Math.abs(z - riverAt(x)) < RIVER + 3) continue; put(x, z, 0.95 + rnd() * 0.7, rnd() < 0.3 ? 'tall' : 'round'); } };
  wood(wild * 0.22, () => [(rnd() - 0.5) * 380, south + 9 + rnd() * rnd() * 60]);
  wood(wild * 0.24, () => { const x = (rnd() - 0.5) * 380; return [x, riverAt(x) - RIVER - (open(x) ? 4 : 16) - rnd() * rnd() * 60]; });
  wood(wild * 0.54, () => [(rnd() < 0.5 ? -1 : 1) * (EAST + 17 + rnd() * rnd() * 60), -60 + rnd() * (south + 80)]);
  for (let i = 0; i < wild * 0.24; i++) { const x = (rnd() - 0.5) * 290; if (open(x)) put(x, riverAt(x) + (rnd() < 0.75 ? 1 : -1) * (RIVER + 1.8 + rnd() * 2), 0.8 + rnd() * 1.1, 'bush'); }
  return { hills, paint: p, trees, water };
}

/** A plank bridge with a gentle rise, and the footpath that leads to it. */
function bridge(p: Paint): void {
  const mid = riverAt(BRIDGE);
  const [n, wide] = [20, 1.05];
  const half = RIVER + 3.4;
  const deck = (t: number) => 0.1 + 1.15 * (1 - (2 * t - 1) ** 2);
  const at = (t: number) => mid + half - 2 * half * t;
  for (let i = 0; i < n; i++) {
    const [a, b] = [i / n, (i + 1) / n];
    const [y0, y1, z0, z1] = [deck(a), deck(b), at(a), at(b) + 0.05];
    const [x0, x1] = [BRIDGE - wide, BRIDGE + wide];
    const tone = COLORS.wood.map((v) => v * (i % 2 ? 1 : 0.88)) as V3;
    p.quad([x0, y0, z0], [x1, y0, z0], [x1, y1, z1], [x0, y1, z1], tone);
    p.solid.push(...p.position.slice(-18));
    for (const s of [-1, 1]) {
      const x = BRIDGE + s * wide;
      const beam = (lo: number, hi: number, w: number, col: V3) => {
        for (const f of [-1, 1]) { const q = x + f * w; const [l, r] = f > 0 ? [[z0, y0], [z1, y1]] : [[z1, y1], [z0, y0]]; p.quad([q, l![1]! + lo, l![0]!], [q, r![1]! + lo, r![0]!], [q, r![1]! + hi, r![0]!], [q, l![1]! + hi, l![0]!], col); }
        p.quad([x - w, y0 + hi, z0], [x + w, y0 + hi, z0], [x + w, y1 + hi, z1], [x - w, y1 + hi, z1], col);
      };
      beam(-0.22, 0.03, 0.06, COLORS.post);
      beam(0.86, 0.95, 0.045, COLORS.wood);
      if (i % 4 === 2) p.box(x, y0 - 0.1, (z0 + z1) / 2, 0.09, 1.02, 0.09, COLORS.wood);
      p.solid.push(x, y0, z0, x, y1, z1, x, y1 + 1.2, z1, x, y0, z0, x, y1 + 1.2, z1, x, y0 + 1.2, z0);
    }
  }
  for (const [a, b] of [[at(0) + 0.2, -plot], [mid - half - 14, at(1) - 0.2]] as const) for (let z = a; z < b; z += 2.2) p.sheet(BRIDGE - 0.8 + Math.sin(z) * 0.06, z, BRIDGE + 0.8 + Math.sin(z * 1.7) * 0.06, Math.min(b, z + 2.12), 0.035, COLORS.path);
}

function stone(p: Paint, x: number, z: number, r: number, rnd: () => number): void {
  const n = 6;
  const tone = 0.8 + rnd() * 0.4;
  const col = COLORS.rock.map((v) => v * tone) as V3;
  const low = Array.from({ length: n }, (_, i): V3 => { const a = (i / n) * 6.2832; const k = r * (0.8 + rnd() * 0.4); return [x + Math.cos(a) * k, 0, z + Math.sin(a) * k]; });
  const high = low.map((v): V3 => [x + (v[0] - x) * 0.6, r * (0.45 + rnd() * 0.25), z + (v[2] - z) * 0.6]);
  const top: V3 = [x, r * 0.72, z];
  low.forEach((a, i) => { const j = (i + 1) % n; p.quad(low[j]!, a, high[i]!, high[j]!, col); p.tri(high[j]!, high[i]!, top, col); });
}
