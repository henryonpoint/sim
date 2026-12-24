import { AVENUES, LANE, SIDEWALK, STREETS, type Zone } from '../model/city';
import { STREET } from '../model/town';
import type { Vec2 } from '../model/types';

/**
 * Where people and cars may go, worked out from the plan of the city. Plain data:
 * sidewalks joined at the corners, crosswalks, one lane each way, and the turns
 * from lane to lane. Traffic keeps to the right. Everything is in town coordinates.
 */
export type Side = 'n' | 'e' | 's' | 'w';
const OUT: Record<Side, Vec2> = { n: [0, -1], e: [1, 0], s: [0, 1], w: [-1, 0] };
const SIDES = Object.keys(OUT) as Side[];

/** Somewhere two roads meet, and which ways a road leaves from it. */
export interface Crossing { id: number; at: Vec2; legs: Side[] }
/** A crosswalk over one leg of a crossing. */
export interface Zebra { id: number; crossing: number; leg: Side }
/** A straight stretch for people, between two corners. */
export interface Walk { id: number; a: number; b: number; from: Vec2; dir: Vec2; length: number; zebra: Zebra | null; zone: Zone | null; street: string | null }
export interface Lane { id: number; from: Vec2; dir: Vec2; length: number; street: string; speed: number; start: number; end: number; turns: Turn[];
  /** Cars standing at its curb, measured along the lane. */
  parked: number[];
  /** The same for the player's cars, which come and go: how far traffic has eased over for each, 0 to 1. */
  left: { s: number; k: number }[] }
export interface Turn { id: number; crossing: number; to: Lane; way: 'left' | 'right' | 'straight'; length: number; from: Vec2; dir: Vec2; speed: number; zebras: number[];
  /** Turns that may not be driven at the same moment. */
  clash: Set<number> }
export interface Spot { x: number; z: number; yaw: number }

/** Half the width of a sidewalk and of a crosswalk. */
export const HALF_WALK = (STREET.walk - STREET.verge) / 2;
export const HALF_ZEBRA = 1.15;
/** Turns begin and end this far from the middle of a crossing; cars wait with their nose at `STOP`, clear of the crosswalk. */
export const BOX = 6;
export const STOP = SIDEWALK + HALF_ZEBRA + 0.9;
/** On a crosswalk the road begins and ends here, measured from its corners. */
export const CURB = SIDEWALK - STREET.road;
/** A car at the curb stands this far from the middle of the road, and traffic eases over by `EASE` to pass it. */
export const PARK = 3.12;
const EASE = 0.82;

/** Something at `yaw` 0 faces north, like the people and the camera. */
export const yawOf = (dx: number, dz: number): number => Math.atan2(-dx, -dz);
export const facing = (yaw: number): Vec2 => [-Math.sin(yaw), -Math.cos(yaw)];
const right = (d: Vec2): Vec2 => [-d[1], d[0]];
const smooth = (t: number) => { const k = Math.min(1, Math.max(0, t)); return k * k * (3 - 2 * k); };

export interface Ways { crossings: Crossing[]; zebras: Zebra[]; corners: Vec2[]; walks: Walk[]; /** Walks that meet at each corner. */ at: Walk[][]; lanes: Lane[]; turns: Turn[] }

export function buildWays(): Ways {
  const w: Ways = { crossings: [], zebras: [], corners: [], walks: [], at: [], lanes: [], turns: [] };
  const [rows, cols] = [STREETS.length, AVENUES.length];
  const no = (i: number, j: number) => i * cols + j;
  STREETS.forEach((s, i) => AVENUES.forEach((a, j) => w.crossings.push({
    id: no(i, j), at: [a.x, s.z],
    legs: SIDES.filter((d) => (d === 'n' ? i > 0 : d === 's' ? i < rows - 1 : d === 'e' ? j < cols - 1 : j > 0)),
  })));

  // Four corners around every crossing: north-west, north-east, south-east, south-west.
  for (const c of w.crossings) for (const [x, z] of [[-1, -1], [1, -1], [1, 1], [-1, 1]] as const) { w.corners.push([c.at[0] + x * SIDEWALK, c.at[1] + z * SIDEWALK]); w.at.push([]); }
  const walk = (a: number, b: number, zebra: Zebra | null, zone: Zone | null, street: string | null) => {
    const [p, q] = [w.corners[a]!, w.corners[b]!];
    const length = Math.hypot(q[0] - p[0], q[1] - p[1]);
    const k: Walk = { id: w.walks.length, a, b, from: p, dir: [(q[0] - p[0]) / length, (q[1] - p[1]) / length], length, zebra, zone, street };
    w.walks.push(k);
    w.at[a]!.push(k);
    w.at[b]!.push(k);
  };
  // Around a crossing the way leads over the road where there is one, and on along the sidewalk where there is none.
  for (const c of w.crossings) SIDES.forEach((leg, k) => {
    const zebra = c.legs.includes(leg) ? { id: w.zebras.length, crossing: c.id, leg } : null;
    if (zebra) w.zebras.push(zebra);
    walk(c.id * 4 + k, c.id * 4 + ((k + 1) % 4), zebra, null, null);
  });
  STREETS.forEach((s, i) => { for (let j = 0; j + 1 < cols; j++) for (const [a, b] of [[1, 0], [2, 3]] as const) walk(no(i, j) * 4 + a, no(i, j + 1) * 4 + b, null, s.zone, s.id); });
  AVENUES.forEach((_, j) => { for (let i = 0; i + 1 < rows; i++) for (const [a, b] of [[3, 0], [2, 1]] as const) walk(no(i, j) * 4 + a, no(i + 1, j) * 4 + b, null, null, null); });

  const lane = (from: Crossing, to: Crossing, street: string, speed: number) => {
    const span = Math.hypot(to.at[0] - from.at[0], to.at[1] - from.at[1]);
    const dir: Vec2 = [(to.at[0] - from.at[0]) / span, (to.at[1] - from.at[1]) / span];
    const r = right(dir);
    w.lanes.push({ id: w.lanes.length, from: [from.at[0] + dir[0] * BOX + r[0] * LANE, from.at[1] + dir[1] * BOX + r[1] * LANE], dir, length: span - 2 * BOX, street, speed, start: from.id, end: to.id, turns: [], parked: [], left: [] });
  };
  const both = (a: Crossing, b: Crossing, street: string, speed: number) => { lane(a, b, street, speed); lane(b, a, street, speed); };
  STREETS.forEach((s, i) => { for (let j = 0; j + 1 < cols; j++) both(w.crossings[no(i, j)]!, w.crossings[no(i, j + 1)]!, s.id, s.zone === 'homes' ? 7 : 8); });
  AVENUES.forEach((a, j) => { for (let i = 0; i + 1 < rows; i++) both(w.crossings[no(i, j)]!, w.crossings[no(i + 1, j)]!, a.id, 9); });

  const legOf = (d: Vec2): Side => SIDES.find((s) => OUT[s][0] === Math.round(d[0]) && OUT[s][1] === Math.round(d[1]))!;
  for (const a of w.lanes) for (const b of w.lanes) {
    if (a.end !== b.start || (a.dir[0] === -b.dir[0] && a.dir[1] === -b.dir[1])) continue;
    const side = a.dir[0] * b.dir[1] - a.dir[1] * b.dir[0];
    const way = side > 0.5 ? 'right' : side < -0.5 ? 'left' : 'straight';
    const radius = way === 'right' ? BOX - LANE : BOX + LANE;
    const zebra = (leg: Side) => w.zebras.find((z) => z.crossing === a.end && z.leg === leg)!.id;
    const t: Turn = {
      id: w.turns.length, crossing: a.end, to: b, way, dir: a.dir, from: [a.from[0] + a.dir[0] * a.length, a.from[1] + a.dir[1] * a.length],
      length: way === 'straight' ? 2 * BOX : (radius * Math.PI) / 2, speed: way === 'straight' ? 6.5 : way === 'left' ? 4.2 : 3.2,
      zebras: [zebra(legOf([-a.dir[0], -a.dir[1]])), zebra(legOf(b.dir))], clash: new Set(),
    };
    w.turns.push(t);
    a.turns.push(t);
  }
  for (const a of w.turns) for (const b of w.turns) if (a.crossing === b.crossing) {
    let near = Infinity;
    for (let i = 0; i <= 12; i++) for (let j = 0; j <= 12; j++) { const [p, q] = [onTurn(a, (i / 12) * a.length), onTurn(b, (j / 12) * b.length)]; near = Math.min(near, Math.hypot(p.x - q.x, p.z - q.z)); }
    if (near < 2.9) a.clash.add(b.id);
  }
  return w;
}

/** How far over a car on this lane drives to pass those at the curb. */
export function ease(lane: Lane, s: number): number {
  let most = 0;
  for (const p of lane.parked) { const d = Math.abs(s - p); if (d < 13) most = Math.max(most, 1 - smooth((d - 5.5) / 7.5)); }
  for (const p of lane.left) { const d = Math.abs(s - p.s); if (d < 13) most = Math.max(most, smooth(p.k) * (1 - smooth((d - 5.5) / 7.5))); }
  return most * EASE;
}
export function onLane(l: Lane, s: number): Spot {
  const [r, e] = [right(l.dir), l.parked.length || l.left.length ? ease(l, s) : 0];
  const slope = l.parked.length || l.left.length ? (ease(l, s + 0.3) - ease(l, s - 0.3)) / 0.6 : 0;
  return { x: l.from[0] + l.dir[0] * s - r[0] * e, z: l.from[1] + l.dir[1] * s - r[1] * e, yaw: yawOf(l.dir[0] - r[0] * slope, l.dir[1] - r[1] * slope) };
}
export function onTurn(t: Turn, s: number): Spot {
  if (t.way === 'straight') return { x: t.from[0] + t.dir[0] * s, z: t.from[1] + t.dir[1] * s, yaw: yawOf(t.dir[0], t.dir[1]) };
  const radius = (t.length * 2) / Math.PI;
  const a = s / radius;
  const k = t.way === 'right' ? 1 : -1;
  const r = right(t.dir);
  const [ahead, aside] = [Math.sin(a) * radius, (1 - Math.cos(a)) * radius * k];
  const [c, d] = [Math.cos(a), Math.sin(a) * k];
  return { x: t.from[0] + t.dir[0] * ahead + r[0] * aside, z: t.from[1] + t.dir[1] * ahead + r[1] * aside, yaw: yawOf(t.dir[0] * c + r[0] * d, t.dir[1] * c + r[1] * d) };
}
/** Along a lane and on through the turn after it. */
export function along(l: Lane, t: Turn, s: number): Spot { return s <= l.length ? onLane(l, s) : s <= l.length + t.length ? onTurn(t, s - l.length) : onLane(t.to, s - l.length - t.length); }

/** A place to leave a car. */
export interface Bay extends Spot { lane: Lane; s: number }
/** The ways cars cross the sidewalk to a lot: where along the street, and on which side of it. */
export interface Drive { street: string; x: number; south: boolean; width: number }
/** Picks curbs where a parked car is in nobody's way, and tells the lanes about them. */
export function layBays(w: Ways, drives: Drive[], rnd: () => number, most = 64, share = 0.26): Bay[] {
  const out: Bay[] = [];
  for (const l of w.lanes) {
    l.parked = [];
    const [r, side] = [right(l.dir), PARK - LANE];
    const from = STOP + 7;
    for (let s = from; s < l.length - from; s += 10.5) {
      const keep = rnd() < share;
      const x = l.from[0] + l.dir[0] * s;
      const blocks = drives.some((d) => d.street === l.street && d.south === l.dir[0] > 0 && Math.abs(d.x - x) < d.width / 2 + 3.6);
      if (!keep || blocks || out.length >= most) continue;
      l.parked.push(s);
      out.push({ lane: l, s, x: x + r[0] * side, z: l.from[1] + l.dir[1] * s + r[1] * side, yaw: yawOf(l.dir[0], l.dir[1]) });
    }
  }
  return out;
}

/** Height of the ground people walk on: a step down where a crosswalk meets the road. */
export function footing(walk: Walk, s: number): number {
  if (!walk.zebra) return 0.11;
  const d = Math.min(s, walk.length - s);
  return 0.05 + 0.06 * (1 - smooth((d - CURB + 0.25) / 0.4));
}
/** The one crosswalk that covers a spot on the road, if any. */
export function zebraAt(w: Ways, x: number, z: number): Zebra | null {
  for (const k of w.walks) {
    if (!k.zebra) continue;
    const [dx, dz] = [x - k.from[0], z - k.from[1]];
    const s = dx * k.dir[0] + dz * k.dir[1];
    if (s > CURB - 0.2 && s < k.length - CURB + 0.2 && Math.abs(dx * k.dir[1] - dz * k.dir[0]) < HALF_ZEBRA + 0.2) return k.zebra;
  }
  return null;
}
/** Whether a spot belongs to people: a sidewalk, a corner or a crosswalk. */
export function onFoot(w: Ways, x: number, z: number, slack = 0): boolean {
  return w.walks.some((k) => {
    const [dx, dz] = [x - k.from[0], z - k.from[1]];
    const s = dx * k.dir[0] + dz * k.dir[1];
    return s > -HALF_WALK - slack && s < k.length + HALF_WALK + slack && Math.abs(dx * k.dir[1] - dz * k.dir[0]) < (k.zebra ? HALF_ZEBRA : HALF_WALK) + slack;
  });
}
export const seeded = (seed: number) => () => ((seed = (seed * 16807) % 2147483647) - 1) / 2147483646;
