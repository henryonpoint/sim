import { BRIDGE, CIRCLE, CROSSINGS, EDGE, fromPond, fromRiver, inPark, PLOT, POND, QUAY, RIVER, RIVER_LINE, riverAt, roadAt, SITES, STREET, toLot, TRAILS } from '../model/city';
import type { Path } from '../model/path';
import type { Vec2 } from '../model/types';
import { block, COLORS, dice, lamp, Paint, planter, rgb, spans, WALK, type Tree, type V3 } from './streets';

/** Everything that is not a street or a lot: the river, the park, the woods and the hills. */
export interface Land { paint: Paint; hills: Paint; trees: Tree[]; posts: Vec2[]; lamps: Vec2[]; water: { position: number[]; across: number[] } }

const { plot } = STREET;
/** The hills lie in an oval around the whole city: its middle, and where they begin. */
const MID: Vec2 = [0, 275];
const OVAL: Vec2 = [322, 446];
const BAND = 170;
/** How large the grass under all of it has to be. */
export const GROUND: Vec2 = [2 * (OVAL[0] + BAND) - 30, 2 * (OVAL[1] + BAND) - 60];
export const GROUND_MID = MID;
/** The bandstand in the park. */
const STAND: Vec2 = [-6, 372.5];

/** Uneven patches from 0 to 1 over the land, `wide` meters across: where trees stand together and where it is open. */
export function patches(x: number, z: number, wide: number): number {
  const hash = (i: number, j: number) => { const v = Math.sin(i * 127.1 + j * 311.7) * 43758.5453; return v - Math.floor(v); };
  const [u, v] = [x / wide, z / wide];
  const [i, j] = [Math.floor(u), Math.floor(v)];
  const s = (k: number) => k * k * (3 - 2 * k);
  const [a, b] = [s(u - i), s(v - j)];
  return (hash(i, j) * (1 - a) + hash(i + 1, j) * a) * (1 - b) + (hash(i, j + 1) * (1 - a) + hash(i + 1, j + 1) * a) * b;
}
/** Whether something with room around it can grow here: no road, lot, trail or water in the way. */
export function free(x: number, z: number, room: number): boolean {
  if (SITES.some((s) => { const [u, v] = toLot({ x: s.at[0], z: s.at[1], yaw: s.yaw }, [x, z]); return Math.abs(u) < PLOT[0] / 2 + room && Math.abs(v) < PLOT[1] / 2 + room; })) return false;
  if (roadAt(x, z, plot + room)) return false;
  if (CROSSINGS.some((c) => Math.hypot(x - c.at[0], z - c.at[1]) < (c.round ? CIRCLE.road + 3.6 : plot) + room)) return false;
  if (TRAILS.some((t) => t.path.near(x, z, t.half + room) && t.path.project(x, z).far < t.half + room)) return false;
  return fromRiver(x, z) > RIVER + 1.4 + room && fromPond(x, z) > 1.2 + room && Math.hypot(x - STAND[0], z - STAND[1]) > 5 + room && Math.abs(x - BRIDGE) > 1.2 + room - (z > -20 ? -99 : 0);
}

const wall = (p: Paint, a: Vec2, b: Vec2, h: number, y = 0): void => { p.solid.push(a[0], y, a[1], b[0], y, b[1], b[0], y + h, b[1], a[0], y, a[1], b[0], y + h, b[1], a[0], y + h, a[1]); };

export function buildLand(wild: number): Land {
  const p = new Paint();
  const rnd = dice(77);
  const out: Land = { paint: p, hills: hills(), trees: [], posts: [], lamps: [], water: { position: [], across: [] } };
  river(p, out, rnd);
  bridge(p);
  promenade(p, out, rnd);
  park(p, out, rnd);
  woods(out, wild, rnd);
  return out;
}

/** Sand, stones and moving water. */
function river(p: Paint, out: Land, rnd: () => number): void {
  const { water } = out;
  const step = 5;
  const line = RIVER_LINE;
  const over = line.project(BRIDGE, riverAt(BRIDGE)).s;
  const shore = (s: number) => 1.4 + 0.7 * Math.sin(s * 0.43) + 0.4 * Math.sin(s * 1.1);
  const at = (s: number, off: number, y: number): V3 => { const q = line.beside(s, off); return [q[0], y, q[1]]; };
  const begin = Math.floor(line.project(-430, riverAt(-180)).s);
  for (let s = begin; s < line.length - 250; s += step) {
    const e = s + step;
    p.flat([line.beside(s, RIVER + shore(s)), line.beside(e, RIVER + shore(e)), line.beside(e, -RIVER - shore(e + 40)), line.beside(s, -RIVER - shore(s + 40))], 0.03, COLORS.sand);
    for (const t of [[at(s, RIVER, 0.07), at(e, RIVER, 0.07), at(e, -RIVER, 0.07)], [at(s, RIVER, 0.07), at(e, -RIVER, 0.07), at(s, -RIVER, 0.07)]]) water.position.push(...t.flat());
    water.across.push(1, 1, -1, 1, -1, -1);
    // Nobody walks on water, except over the bridge.
    const mid = line.at(s);
    if (mid.x < EDGE.west - 10 || mid.z > EDGE.south + 10) continue;
    for (const off of [RIVER + 0.3, -RIVER - 0.3]) for (const [a, b] of spans(s, e, [[over - 1.15, over + 1.15]])) wall(p, line.beside(a, off), line.beside(b, off), 3);
  }
  const quay = [QUAY.at(0), QUAY.at(QUAY.length)].map((q) => line.project(q.x, q.z).s) as [number, number];
  for (let i = 0; i < 190; i++) {
    const s = over - 230 + rnd() * 1050;
    const side = rnd() < 0.7 ? 1 : -1;
    if (side > 0 && s > quay[0] - 1 && s < quay[1] + 1) continue;
    const v = line.beside(s, side * (RIVER + 0.1 + rnd() * 0.9));
    stone(p, v[0], v[1], 0.18 + rnd() * rnd() * 0.75, rnd);
  }
}

/** Slabs laid along a path, with thin joints, and an edge down to the grass. */
function slabs(p: Paint, path: Path, from: number, to: number, half: number, y: number, col: V3): void {
  p.ribbon(path, -half, half, from, to, y - 0.02, COLORS.seam);
  for (let s = from; s < to - 0.05; s += 1.7) { const e = Math.min(to, s + 1.66); p.ribbon(path, -half, -0.02, s, e, y, col); p.ribbon(path, 0.02, half, s, e, y, col); }
  p.rise(path, half, from, to, 0, y, COLORS.seam, 1);
  p.rise(path, -half, from, to, 0, y, COLORS.seam, -1);
}

/** The stone walk along the water, with a railing, lamps, and tables outside the cafes. */
function promenade(p: Paint, out: Land, rnd: () => number): void {
  const wide = 2.1;
  slabs(p, QUAY, 0, QUAY.length, wide, WALK, COLORS.slab);
  for (const t of TRAILS) if (t.paved && t.half < 1.5) slabs(p, t.path, 0.9, t.path.length - 0.9, t.half, WALK - 0.004, COLORS.slab);
  const post = (s: number) => QUAY.beside(s, -wide + 0.12);
  const n = Math.round(QUAY.length / 2.4);
  for (let i = 0; i <= n; i++) {
    const a = post((QUAY.length * i) / n);
    p.box(a[0], WALK, a[1], 0.09, 0.95, 0.09, COLORS.post);
    if (i === n) break;
    const b = post((QUAY.length * (i + 1)) / n);
    const l = Math.hypot(b[0] - a[0], b[1] - a[1]);
    p.within({ x: (a[0] + b[0]) / 2, z: (a[1] + b[1]) / 2, yaw: Math.atan2(b[0] - a[0], b[1] - a[1]) }, () => { p.box(0, WALK + 0.93, 0, 0.11, 0.07, l + 0.04, COLORS.wood); p.box(0, WALK + 0.45, 0, 0.04, 0.05, l, COLORS.post); });
    wall(p, a, b, 1.1);
  }
  for (let s = 9; s < QUAY.length - 4; s += 21 + rnd() * 4) { const at = QUAY.beside(s, wide - 0.35); out.lamps.push(at); out.posts.push(at); lamp(p, at); }
  // Terraces under bright parasols, across from the shops.
  const tones = ['#e0663f', '#f0c04a', '#2f8a96', '#d6678a'].map(rgb);
  const gate = TRAILS.filter((t) => t.paved && t.half < 1.5).map((t) => { const q = t.path.at(t.path.length); return QUAY.project(q.x, q.z).s; });
  const deep = 4.4;
  for (const [k, [a, b]] of ([[gate[0]! + 9, gate[0]! + 34], [gate[1]! - 30, gate[1]! - 10], [gate[1]! + 11, gate[1]! + 40]] as [number, number][]).entries()) {
    for (let s = a; s < b - 0.05; s += 1.25) for (let d = wide + 0.02; d < wide + deep - 0.05; d += deep / 4) p.ribbon(QUAY, d, d + deep / 4 - 0.03, s, Math.min(b, s + 1.22), WALK - 0.004, COLORS.brick);
    p.ribbon(QUAY, wide, wide + deep, a, b, WALK - 0.024, COLORS.seam);
    p.rise(QUAY, wide + deep, a, b, 0, WALK, COLORS.seam, 1);
    for (const e of [a, b]) p.edge(QUAY.beside(e, wide), QUAY.beside(e, wide + deep), 0, WALK, COLORS.seam, QUAY.beside(e + (e === a ? -9 : 9), wide + 2));
    let i = k;
    for (let s = a + 2.4; s < b - 1.6; s += 4.3 + rnd() * 0.8, i++) { const at = QUAY.beside(s, wide + 2.2 + (rnd() - 0.5) * 1.1); table(p, at, rnd() * 3, tones[i % 4]!); }
    for (const s of [a + 0.6, b - 0.6]) { const at = QUAY.beside(s, wide + deep - 1.1); const q = QUAY.at(s); p.within({ x: at[0], z: at[1], yaw: Math.atan2(q.dx, q.dz) + Math.PI / 2 }, () => planter(p, 0, 0, rnd)); }
  }
}
/** A round table, two or three chairs, and a parasol if it has a color. */
function table(p: Paint, [x, z]: Vec2, turn: number, tone: V3 | null): void {
  p.within({ x, z, yaw: turn }, () => {
    p.tube(0, WALK, 0, 0.06, 0.72, COLORS.post, 5);
    p.tube(0, WALK + 0.72, 0, 0.44, 0.05, COLORS.bar, 10);
    for (const a of tone ? [0.4, 2.6, 4.6] : [0, 3.14]) p.within({ x: Math.sin(a) * 0.86, z: Math.cos(a) * 0.86, yaw: a }, () => {
      p.box(0, WALK + 0.42, 0, 0.42, 0.05, 0.42, COLORS.wood);
      p.box(0, WALK + 0.47, 0.19, 0.42, 0.42, 0.04, COLORS.wood);
      for (const [u, v] of [[-1, -1], [1, -1], [1, 1], [-1, 1]] as const) p.box(u * 0.17, WALK, v * 0.17, 0.04, 0.42, 0.04, COLORS.post);
    });
    if (tone) {
      p.box(0, WALK + 0.77, 0, 0.06, 1.55, 0.06, COLORS.bar);
      const n = 8;
      for (let i = 0; i < n; i++) {
        const at = (k: number, r: number, y: number): V3 => [Math.cos((k / n) * 6.28319) * r, y, Math.sin((k / n) * 6.28319) * r];
        const c = i % 2 ? tone : COLORS.bar;
        p.tri(at(i + 1, 1.35, 2.1), at(i, 1.35, 2.1), [0, 2.62, 0], c);
        p.tri(at(i, 1.35, 2.1), at(i + 1, 1.35, 2.1), [0, 2.58, 0], c.map((v) => v * 0.6) as V3);
        p.quad(at(i + 1, 1.35, 1.95), at(i, 1.35, 1.95), at(i, 1.35, 2.1), at(i + 1, 1.35, 2.1), c);
      }
    }
    block(p, 0, 0, 0.75);
  });
}

/** Gravel paths around a pond, a bandstand, and flowers by the way in. */
function park(p: Paint, out: Land, rnd: () => number): void {
  const [cx, cz] = POND.at;
  const N = 44;
  const at = (i: number, more: number): Vec2 => { const a = (i / N) * Math.PI * 2; const r = POND.shore(a) + more; return [cx + Math.cos(a) * r, cz + Math.sin(a) * r]; };
  for (let i = 0; i < N; i++) {
    const [a, b] = [at(i, 0), at(i + 1, 0)];
    const lip = (k: number) => 1 + 0.4 * Math.sin(k * 0.9) + 0.3 * Math.sin(k * 0.45 + 1);
    p.flat([at(i, -0.5), at(i + 1, -0.5), at(i + 1, lip((i + 1) % N)), at(i, lip(i))], 0.035, COLORS.sand);
    out.water.position.push(cx, 0.07, cz, b[0], 0.07, b[1], a[0], 0.07, a[1]);
    out.water.across.push(0, 1, 1);
    wall(p, at(i, 0.15), at(i + 1, 0.15), 3);
    if (rnd() < 0.75) { const s = at(i + rnd(), 0.2 + rnd() * 0.7); stone(p, s[0], s[1], 0.16 + rnd() * rnd() * 0.5, rnd); }
    if (rnd() < 0.42) out.trees.push({ at: at(i + rnd(), 1 + rnd() * 1.3), scale: 0.5 + rnd() * 0.9, kind: 'bush' });
  }
  // Lily pads.
  for (let i = 0; i < 16; i++) { const a = 2.4 + rnd() * 1.5; const r = POND.shore(a) * (0.55 + rnd() * 0.36); p.ring(cx + Math.cos(a) * r, cz + Math.sin(a) * r, 0, 0.24 + rnd() * 0.24, 0.085, COLORS.leaf, 0.5, 6.4, 8); }
  for (const t of TRAILS) if (!t.paved) {
    // The edges wander a little, as gravel does.
    p.ribbon(t.path, -t.half - 0.12, t.half + 0.12, 0.8, t.path.length - (t.b.startsWith('pond') ? 0 : 0.8), 0.028, COLORS.seam);
    p.ribbon(t.path, -t.half, t.half, 0.8, t.path.length, 0.045, COLORS.path);
    for (let s = 13; s < t.path.length - 8; s += 24 + rnd() * 6) { const q = t.path.beside(s, (rnd() < 0.5 ? 1 : -1) * (t.half + 0.45)); out.lamps.push(q); out.posts.push(q); lamp(p, q); }
    if (t.a.startsWith('park')) for (const side of [-1, 1]) for (let k = 0; k < 9; k++) {
      const q = t.path.beside(3 + rnd() * 5, side * (t.half + 0.7 + rnd() * 1.6));
      if (roadAt(q[0], q[1], STREET.walk + 0.5)) continue;
      const r = 0.2 + rnd() * 0.14;
      p.tube(q[0], 0, q[1], r, r * 1.1, COLORS.leaf, 6, r * 0.9);
      p.tube(q[0], r * 1.1, q[1], r * 0.8, r * 0.5, COLORS.blooms[k % 4]!, 6, r * 0.4);
    }
  }
  // Where three paths meet the gravel widens into a small round square.
  for (const k of ['pond-west', 'pond-east', 'pond-south']) { const q = TRAILS.find((t) => t.a === k)!.path.at(0); p.ring(q.x, q.z, 0, 2.5, 0.05, COLORS.path, 0, 6.28319, 18); }
  bandstand(p);
  for (const q of [[-33, 377], [38, 367], [82, 414], [-70, 421], [44, 470]] as Vec2[]) table(p, q, rnd() * 3, null);
}
function bandstand(p: Paint): void {
  const [x, z] = STAND;
  const n = 8;
  const R = 3.7;
  const roof = rgb('#c4553d');
  const white = rgb('#efeadd');
  p.within({ x, z, yaw: Math.PI / 8 }, () => {
    p.tube(0, 0, 0, R + 0.2, 0.34, white, n);
    p.tube(0, 0.34, 0, R, 0.05, COLORS.wood, n);
    p.ring(0, 0, R + 0.2, R + 0.65, 0.17, COLORS.slab, 0, 6.28319, n);
    for (let i = 0; i < n; i++) {
      const at = (k: number, r: number, y: number): V3 => [Math.cos((k / n) * 6.28319) * r, y, Math.sin((k / n) * 6.28319) * r];
      const c = at(i, R - 0.25, 0);
      p.box(c[0], 0.39, c[2], 0.16, 2.6, 0.16, white, 0, true);
      p.quad(at(i + 1, R + 0.55, 2.95), at(i, R + 0.55, 2.95), at(i, 1, 4.35), at(i + 1, 1, 4.35), i % 2 ? roof : white);
      p.quad(at(i, R + 0.55, 2.95), at(i + 1, R + 0.55, 2.95), at(i + 1, 1, 4.3), at(i, 1, 4.3), COLORS.wood);
      p.quad(at(i + 1, R + 0.55, 2.78), at(i, R + 0.55, 2.78), at(i, R + 0.55, 2.95), at(i + 1, R + 0.55, 2.95), white);
      p.tri(at(i + 1, 1, 4.35), at(i, 1, 4.35), [0, 5.1, 0], roof);
      // Open toward the path, a low rail everywhere else.
      if (i === 1 || i === 0) continue;
      const d = at(i + 1, R - 0.25, 0);
      p.within({ x: (c[0] + d[0]) / 2, z: (c[2] + d[2]) / 2, yaw: Math.atan2(d[0] - c[0], d[2] - c[2]) }, () => { const l = Math.hypot(d[0] - c[0], d[2] - c[2]); p.box(0, 1.2, 0, 0.09, 0.08, l, white); p.box(0, 0.6, 0, 0.05, 0.05, l, white); });
      wall(p, [c[0], c[2]], [d[0], d[2]], 1.3, 0.3);
    }
    p.tube(0, 5.05, 0, 0.12, 0.4, COLORS.flag, 6, 0.04);
    // The floor can be stood on.
    for (let i = 0; i < n; i++) { const at = (k: number): Vec2 => [Math.cos((k / n) * 6.28319), Math.sin((k / n) * 6.28319)]; const [a, b] = [at(i), at(i + 1)]; p.solid.push(0, 0.39, 0, b[0] * R, 0.39, b[1] * R, a[0] * R, 0.39, a[1] * R); wallStep(p, a, b, R); }
  });
}
/** A step low enough to walk up. */
function wallStep(p: Paint, a: Vec2, b: Vec2, r: number): void {
  const [i, o] = [r + 0.2, r + 0.65];
  const y = 0.17;
  p.solid.push(a[0] * i, y, a[1] * i, b[0] * i, y, b[1] * i, b[0] * o, y, b[1] * o, a[0] * i, y, a[1] * i, b[0] * o, y, b[1] * o, a[0] * o, y, a[1] * o);
}

/** Soft hills close the horizon. They begin in the color of the grass, and end in it, so there is no edge on the map. */
function hills(): Paint {
  const p = new Paint();
  const rise = (a: number, k: number): number => k * Math.max(5, 13 + 9 * Math.sin(a * 3 + 1.2) + 6 * Math.sin(a * 7) + 3 * Math.sin(a * 13 + 2));
  const RINGS = 14;
  const N = 120;
  const at = (a: number, i: number): V3 => { const t = i / RINGS; return [MID[0] + Math.cos(a) * (OVAL[0] + t * BAND), Math.max(-0.5, rise(a + t * 0.25, Math.sin(t * Math.PI * 0.62) * Math.min(1, (1 - t) * 5)) * 1.4), MID[1] + Math.sin(a) * (OVAL[1] + t * BAND)]; };
  const low = rgb('#4e8228'); const high = rgb('#6f9f7c');
  for (let i = 0; i < N; i++) for (let j = 0; j < RINGS; j++) {
    const [a, b] = [(i / N) * 6.28319, ((i + 1) / N) * 6.28319];
    const tone = (q: number) => low.map((v, k) => v + (high[k]! - v) * Math.min((q / RINGS) ** 1.4 * 1.5, (RINGS - q) / 4, 1)) as V3;
    const [near, far] = [tone(j), tone(j + 1)];
    const from = p.color.length;
    p.quad(at(a, j), at(b, j), at(b, j + 1), at(a, j + 1), near);
    const wide = (p.color.length - from) / 6;
    // One color flows into the next, corner by corner.
    [near, near, far, near, far, far].forEach((c, k) => c.forEach((v, n) => { p.color[from + k * wide + n] = v; }));
  }
  return p;
}

/** Trees in groves with clearings between them: thick around the city, loose inside it. */
function woods(out: Land, wild: number, rnd: () => number): void {
  const { trees } = out;
  const inside = (x: number, z: number) => x > -262 && x < 224 && z > -52 && z < 650;
  const near = new Map<string, Tree[]>();
  const cell = (x: number, z: number) => `${Math.floor(x / 8)},${Math.floor(z / 8)}`;
  const grow = (x: number, z: number, scale: number, kind: Tree['kind'], apart: number) => {
    for (let i = -1; i <= 1; i++) for (let j = -1; j <= 1; j++) if (near.get(cell(x + i * 8, z + j * 8))?.some((q) => Math.hypot(q.at[0] - x, q.at[1] - z) < apart * (scale + q.scale))) return false;
    const t: Tree = { at: [x, z], scale, kind };
    const k = cell(x, z);
    near.set(k, [...(near.get(k) ?? []), t]);
    trees.push(t);
    return true;
  };
  let [far, town, park] = [Math.round(wild * 0.6), Math.round(wild * 0.4), Math.round(wild * 0.16)];
  for (let i = 0; i < 40000 && (far > 0 || town > 0 || park > 0); i++) {
    const [x, z] = [MID[0] + (rnd() * 2 - 1) * (OVAL[0] + 20), MID[1] + (rnd() * 2 - 1) * (OVAL[1] + 10)];
    if (((x - MID[0]) / (OVAL[0] + 26)) ** 2 + ((z - MID[1]) / (OVAL[1] + 26)) ** 2 > 1) continue;
    const home = inside(x, z);
    const green = home && inPark(x, z);
    if ((green ? park : home ? town : far) <= 0) continue;
    const thick = patches(x, z, home ? 26 : 44);
    if (thick < (home ? 0.44 : 0.4) || rnd() > (thick - 0.25) * 2.2) continue;
    // Small trees gather around large ones.
    const big = rnd() ** (home ? 1.8 : 1.2);
    const scale = home ? 0.55 + big * 0.85 : 0.75 + big * 1.05;
    if (!free(x, z, home ? 0.8 + scale : 2 + scale * 1.6)) continue;
    if (grow(x, z, scale, rnd() < 0.28 ? 'tall' : 'round', 1.25)) { if (green) park--; else if (home) town--; else far--; }
  }
  // Brush along the water and at the edges of the groves.
  let bushes = Math.round(wild * 0.34);
  for (let i = 0; i < 12000 && bushes > 0; i++) {
    let [x, z] = [0, 0];
    if (rnd() < 0.45) [x, z] = RIVER_LINE.beside(500 + rnd() * 1500, (rnd() < 0.6 ? 1 : -1) * (RIVER + 1.8 + rnd() * 2.4));
    else { const t = trees[Math.floor(rnd() * trees.length)]!; if (t.kind === 'bush') continue; const a = rnd() * 6.3; const r = 1.4 + rnd() * 3.2; [x, z] = [t.at[0] + Math.cos(a) * r, t.at[1] + Math.sin(a) * r]; }
    if (x < EDGE.west - 20 || x > EDGE.east + 20 || z > EDGE.south + 10 || !free(x, z, rnd() < 0.5 ? 0.2 : 0.7)) continue;
    if (grow(x, z, 0.7 + rnd() * 1.1, 'bush', 0.4)) bushes--;
  }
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
