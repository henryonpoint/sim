import { Color } from 'three/webgpu';
import { ALONG, PLOT, RIVER, riverAt, STREET, toTown, type Frame } from '../model/town';
import type { LotDoc, Vec2 } from '../model/types';

type V3 = [number, number, number];
const c = new Color();
const rgb = (hex: string): V3 => { c.set(hex); return [c.r, c.g, c.b]; };
const COLORS = {
  road: rgb('#55575c'), line: rgb('#e9dfb8'), curb: rgb('#b9b5aa'), walk: rgb('#c6c0b2'), seam: rgb('#a39d90'), post: rgb('#2c3436'), lamp: rgb('#fff1cf'),
  sand: rgb('#cdb98c'), rock: rgb('#8d8a82'), box: rgb('#3f6f88'), flag: rgb('#c4553d'), wood: rgb('#8d6b4c'), island: rgb('#5b7d35'), stone: rgb('#cbbf9f'),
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
  /** A flat ring, or a disc when `r0` is 0, from one angle to another. */
  ring(x: number, z: number, r0: number, r1: number, y: number, col: V3, from = 0, to = Math.PI * 2, n = 40): void {
    for (let i = 0; i < n; i++) {
      const [a, b] = [from + ((to - from) * i) / n, from + ((to - from) * (i + 1)) / n];
      const at = (r: number, t: number): V3 => [x + Math.cos(t) * r, y, z + Math.sin(t) * r];
      this.quad(at(r0, a), at(r0, b), at(r1, b), at(r1, a), col);
    }
  }
}

export interface Streets { hills: Paint; paint: Paint; /** Where street lamps stand. */ lamps: Vec2[]; trees: { at: Vec2; scale: number; kind: 'round' | 'tall' | 'bush' }[]; water: { position: number[]; across: number[] } }

const ROAD = 0.05;
const WALK = 0.11;

/** The street, its sidewalks and lamps, the river, and every tree that belongs to nobody. */
export function buildStreets(lots: { frame: Frame; lot: LotDoc | null }[], wild: number): Streets {
  const p = new Paint();
  const { road, verge, walk, end, circle } = STREET;
  // Ways that cross the grass between a lot and the road.
  const ways = lots.flatMap(({ frame, lot }) => (lot?.paths ?? []).flatMap((w) => w.points.filter((q) => q[1] > lot!.size[1] / 2 - 0.2).map((q) => ({ x: toTown(frame, q)[0], south: frame.turn === 1, width: w.width, drive: w.width > 2.8 }))));
  const mouth = Math.sqrt(circle ** 2 - road ** 2);
  const last = end - mouth;

  // Roadway in stretches, so no triangle is long enough to be clipped badly up close.
  for (let x = -last; x < last - 0.01; x += 8) p.sheet(x, -road, Math.min(last, x + 8), road, ROAD, COLORS.road);
  for (let x = -last + 4; x < last - 4; x += 6) p.sheet(x, -0.07, x + 2.6, 0.07, ROAD + 0.012, COLORS.line);
  for (const s of [-1, 1]) {
    p.ring(s * end, 0, 0, circle, ROAD, COLORS.road, 0, Math.PI * 2, 48);
    // The green in the middle of the turning circle.
    p.ring(s * end, 0, 3.6, 3.9, ROAD + 0.14, COLORS.curb);
    p.ring(s * end, 0, 0, 3.6, ROAD + 0.13, COLORS.island);
    for (let i = 0; i < 24; i++) { const [a, b] = [(i / 24) * 6.2832, ((i + 1) / 24) * 6.2832]; p.quad([s * end + Math.cos(b) * 3.9, 0, Math.sin(b) * 3.9], [s * end + Math.cos(a) * 3.9, 0, Math.sin(a) * 3.9], [s * end + Math.cos(a) * 3.9, ROAD + 0.14, Math.sin(a) * 3.9], [s * end + Math.cos(b) * 3.9, ROAD + 0.14, Math.sin(b) * 3.9], COLORS.curb); }
    // Curb and sidewalk around it, joining those of the street.
    const open = (r: number, h: number) => Math.asin(h / r);
    const [f0, f1] = s > 0 ? [-Math.PI, Math.PI] : [0, Math.PI * 2];
    const around = (r0: number, r1: number, h: number, y: number, col: V3) => p.ring(s * end, 0, r0, r1, y, col, f0 + open(r1, h), f1 - open(r1, h), 44);
    around(circle, circle + 0.16, road, WALK, COLORS.curb);
    around(circle + verge - road, circle + walk - road, verge, WALK, COLORS.walk);
  }
  for (const south of [false, true]) {
    const s = south ? 1 : -1;
    const strip = (a: number, b: number, y: number, col: V3, x0: number, x1: number) => p.sheet(x0, Math.min(s * a, s * b), x1, Math.max(s * a, s * b), y, col);
    const drives = ways.filter((w) => w.south === south && w.drive).sort((a, b) => a.x - b.x);
    const reach = end - Math.sqrt((circle + walk - road) ** 2 - walk ** 2) + 0.4;
    // Curb, with a dip at every driveway.
    let x = -last;
    for (const w of [...drives, { x: last + 9, width: 18 }]) {
      const to = Math.min(last, w.x - w.width / 2);
      for (; x < to - 0.01; x = Math.min(to, x + 8)) {
        const e = Math.min(to, x + 8);
        strip(road, road + 0.16, WALK, COLORS.curb, x, e);
        const z = s * road;
        const [l, r] = south ? [e, x] : [x, e];
        p.quad([l, 0, z], [r, 0, z], [r, WALK, z], [l, WALK, z], COLORS.curb);
      }
      x = Math.max(x, w.x + w.width / 2);
    }
    // Sidewalk slabs with a joint between them.
    for (let q = -reach; q < reach; q += 1.9) strip(verge, walk, WALK, COLORS.walk, q, Math.min(reach, q + 1.86));
    strip(verge, walk, WALK - 0.02, COLORS.seam, -reach, reach);
    for (const e of [verge, walk]) for (let q = -reach; q < reach; q += 8) { const z = s * e; const t = Math.min(reach, q + 8); const face = (e === walk) === south; const [l, r] = face ? [q, t] : [t, q]; p.quad([l, 0, z], [r, 0, z], [r, WALK, z], [l, WALK, z], COLORS.seam); }
    for (const w of ways.filter((v) => v.south === south)) {
      const [a, b] = [w.x - w.width / 2, w.x + w.width / 2];
      strip(w.drive ? road - 0.02 : road + 0.16, verge, w.drive ? ROAD + 0.03 : WALK - 0.03, COLORS.walk, a, b);
      strip(walk, STREET.plot, WALK - 0.03, COLORS.walk, a, b);
    }
  }

  // Lamps on alternating sides, clear of driveways and walks.
  const lamps: Vec2[] = [];
  for (let i = -4; i <= 4; i++) {
    const s = i % 2 ? 1 : -1;
    let x = i * 25 + 6;
    while (ways.some((w) => w.south === s > 0 && Math.abs(w.x - x) < w.width / 2 + 0.7)) x += 0.6;
    lamps.push([x, s * (road + 0.65)]);
  }
  for (const s of [-1, 1]) lamps.push([s * end, 0]);
  for (const [x, z] of lamps) {
    p.box(x, 0, z, 0.26, 0.5, 0.26, COLORS.post, 0, true);
    p.box(x, 0.5, z, 0.11, 2.9, 0.11, COLORS.post, 0, true);
    p.box(x, 3.4, z, 0.3, 0.06, 0.3, COLORS.post);
    p.box(x, 3.46, z, 0.26, 0.42, 0.26, COLORS.lamp, 2.2);
    p.box(x, 3.88, z, 0.4, 0.06, 0.4, COLORS.post);
    p.box(x, 3.94, z, 0.22, 0.12, 0.22, COLORS.post);
  }
  // A mailbox beside every front walk.
  for (const w of ways.filter((v) => !v.drive && v.width < 2.1)) {
    const z = (w.south ? 1 : -1) * (road + 0.5);
    const x = w.x + w.width / 2 + 0.6;
    p.box(x, 0, z, 0.1, 1.02, 0.1, COLORS.wood, 0, true);
    p.box(x, 1.02, z, 0.22, 0.24, 0.46, COLORS.box);
    p.box(x + 0.125, 1.1, z, 0.03, 0.2, 0.05, COLORS.flag);
  }

  // The river: sand, stones and moving water.
  const water: Streets['water'] = { position: [], across: [] };
  const far = 240;
  const step = 5;
  const bank = (x: number, off: number): V3 => { const slope = (riverAt(x + 0.5) - riverAt(x - 0.5)); const l = Math.hypot(1, slope); return [x - (slope / l) * off, 0, riverAt(x) + off / l]; };
  for (let x = -far; x < far; x += step) {
    const at = (off: number, y: number, q: number): V3 => { const v = bank(q, off); return [v[0], y, v[2]]; };
    const edge = (q: number) => 1.4 + 0.7 * Math.sin(q * 0.43) + 0.4 * Math.sin(q * 1.1);
    const [n0, n1, m0, m1] = [RIVER + edge(x), RIVER + edge(x + step), RIVER + edge(x + 40), RIVER + edge(x + step + 40)];
    p.quad(at(n0, 0.03, x), at(n1, 0.03, x + step), at(-m1, 0.03, x + step), at(-m0, 0.03, x), COLORS.sand);
    for (const [a, b, d] of [[at(RIVER, 0.07, x), at(RIVER, 0.07, x + step), at(-RIVER, 0.07, x + step)], [at(RIVER, 0.07, x), at(-RIVER, 0.07, x + step), at(-RIVER, 0.07, x)]] as const) water.position.push(...a, ...b, ...d);
    water.across.push(1, 1, -1, 1, -1, -1);
    // Nobody walks on water.
    const [u, v] = [at(RIVER + 0.3, 0, x), at(RIVER + 0.3, 0, x + step)];
    p.solid.push(u[0], 0, u[2], v[0], 0, v[2], v[0], 3, v[2], u[0], 0, u[2], v[0], 3, v[2], u[0], 3, u[2]);
  }
  // Soft hills close the horizon.
  const hills = new Paint();
  const rise = (a: number, k: number): number => k * (13 + 9 * Math.sin(a * 3 + 1.2) + 6 * Math.sin(a * 7.3) + 3 * Math.sin(a * 13.1 + 2));
  const ringAt = (a: number, i: number): V3 => { const t = i / 6; const out = 175 + t * 150; return [Math.cos(a) * out * 1.15, Math.max(-0.5, rise(a + t * 0.25, Math.sin(t * Math.PI * 0.62)) * 1.25), Math.sin(a) * out]; };
  const low = rgb('#7ea64c'); const high = rgb('#6f9f7c');
  for (let i = 0; i < 96; i++) for (let j = 0; j < 6; j++) {
    const [a, b] = [(i / 96) * 6.28319, ((i + 1) / 96) * 6.28319];
    const tone = low.map((v, k) => v + (high[k]! - v) * (j / 5)) as V3;
    hills.quad(ringAt(a, j), ringAt(b, j), ringAt(b, j + 1), ringAt(a, j + 1), tone);
  }
  let seed = 77;
  const rnd = () => ((seed = (seed * 16807) % 2147483647) - 1) / 2147483646;
  for (let i = 0; i < 110; i++) {
    const v = bank((rnd() - 0.5) * 300, (rnd() < 0.7 ? 1 : -1) * (RIVER + 0.1 + rnd() * 0.9));
    stone(p, v[0], v[2], 0.18 + rnd() * rnd() * 0.75, rnd);
  }

  const trees: Streets['trees'] = [];
  const put = (x: number, z: number, scale: number, kind: 'round' | 'tall' | 'bush') => trees.push({ at: [x, z], scale, kind });
  // Along the street.
  for (const s of [-1, 1]) for (let x = -104; x <= 104; x += 13) {
    const z = s * (road + 0.75);
    if (ways.some((w) => w.south === s > 0 && Math.abs(w.x - x) < w.width / 2 + 1.5) || lamps.some((l) => Math.abs(l[0] - x) < 3 && Math.sign(l[1]) === s)) continue;
    put(x, z, 0.6 + rnd() * 0.14, 'round');
  }
  for (const s of [-1, 1]) for (const [dx, dz] of [[1.6, 1.2], [-1.5, 1.4], [0.2, -2]]) put(s * end + dx!, dz!, 1 + rnd() * 0.4, 'bush');
  // Hedges of trees between neighbors at the back, where they leave the front yards open.
  for (const s of [-1, 1]) for (const x of [...ALONG.map((a) => a - PLOT[0] / 2 - 1), ALONG[4]! + PLOT[0] / 2 + 1]) for (const k of [34, 41, 48]) put(x + (rnd() - 0.5), s * (k + rnd() * 3), 0.62 + rnd() * 0.2, rnd() < 0.5 ? 'tall' : 'round');
  // Woods all around: thick behind the south side and across the river, and at both ends.
  const wood = (n: number, spot: () => Vec2, small: number) => { for (let i = 0; i < n; i++) { const [x, z] = spot(); if (Math.abs(z - riverAt(x)) < RIVER + 3) continue; put(x, z, small + rnd() * 0.7, rnd() < 0.3 ? 'tall' : 'round'); } };
  wood(wild * 0.34, () => [(rnd() - 0.5) * 300, 58 + rnd() * rnd() * 50], 0.95);
  wood(wild * 0.34, () => { const x = (rnd() - 0.5) * 300; return [x, riverAt(x) - RIVER - 4 - rnd() * rnd() * 50]; }, 0.95);
  wood(wild * 0.32, () => [(rnd() < 0.5 ? -1 : 1) * (138 + rnd() * rnd() * 45), (rnd() - 0.5) * 130], 0.95);
  for (let i = 0; i < wild * 0.5; i++) { const x = (rnd() - 0.5) * 250; put(x, riverAt(x) + (rnd() < 0.75 ? 1 : -1) * (RIVER + 1.8 + rnd() * 2), 0.8 + rnd() * 1.1, 'bush'); }
  return { hills, paint: p, lamps, trees, water };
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
