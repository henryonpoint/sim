import { CROSSINGS, ENDS, GATES, LANE, loop, OUT, rim, ROADS, roadAt, SIDES, SIDEWALK, STREET, toTown, TRAILS, type Crossing, type Road, type Side, type Zone } from '../model/city';
import { Path } from '../model/path';
import type { Vec2 } from '../model/types';

export type { Crossing, Side };

/**
 * Where people and cars may go, worked out from the plan of the city. Plain data:
 * sidewalks joined at the corners, crosswalks, one lane each way, and the turns
 * from lane to lane. Traffic keeps to the right. Everything is in town coordinates.
 */
/** A crosswalk over one leg of a crossing. */
export interface Zebra { id: number; crossing: number; leg: Side }
/** A stretch for people, between two corners. It may bend. */
export interface Walk { id: number; a: number; b: number; path: Path; length: number; zebra: Zebra | null; zone: Zone | null; street: string | null;
  /** Which side of it the road lies on: 1 is right, 0 is a trail away from the roads. */
  road: 1 | -1 | 0;
  /** How far from its middle people may walk, and how high it lies. */
  half: number; y: number; /** Whether a trail comes up to a sidewalk at either end. */ up: [boolean, boolean] }
/** One direction of a road. `side` is 1 for the way the road was drawn, -1 for the other. */
export interface Lane { id: number; path: Path; length: number; road: Road; side: 1 | -1; street: string; speed: number; start: number; end: number; turns: Turn[];
  /** Cars standing at its curb, measured along the lane. */
  parked: number[];
  /** The same for the player's cars, which come and go: how far traffic has eased over for each, 0 to 1. */
  left: { s: number; k: number }[] }
export interface Turn { id: number; crossing: number; to: Lane; way: 'left' | 'right' | 'straight' | 'round'; path: Path; length: number; speed: number; zebras: number[];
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
const smooth = (t: number) => { const k = Math.min(1, Math.max(0, t)); return k * k * (3 - 2 * k); };

export interface Ways { crossings: Crossing[]; zebras: Zebra[]; corners: Vec2[]; walks: Walk[]; /** Walks that meet at each corner. */ at: Walk[][]; lanes: Lane[]; turns: Turn[] }

/** Where people step from one walk to the next: this height on a sidewalk, on a trail, and on the stone walk by the river. */
export const PAVED = 0.11;
export const GRAVEL = 0.045;

export function buildWays(): Ways {
  const w: Ways = { crossings: CROSSINGS, zebras: [], corners: [], walks: [], at: [], lanes: [], turns: [] };
  /** The corner at a spot, a new one if there is none yet. */
  const corner = (p: Vec2): number => {
    const i = w.corners.findIndex((q) => Math.hypot(q[0] - p[0], q[1] - p[1]) < 0.3);
    if (i >= 0) return i;
    w.at.push([]);
    return w.corners.push(p) - 1;
  };
  const walk = (path: Path, o: Partial<Walk> = {}) => {
    const [p, q] = [path.at(0), path.at(path.length)];
    const [a, b] = [corner([p.x, p.z]), corner([q.x, q.z])];
    const k: Walk = { id: w.walks.length, a, b, path, length: path.length, zebra: null, zone: null, street: null, road: 1, half: HALF_WALK, y: PAVED, up: [false, false], ...o };
    w.walks.push(k);
    w.at[a]!.push(k);
    w.at[b]!.push(k);
  };
  // Around a crossing the way leads over the road where there is one, and on along the sidewalk where there is none.
  for (const c of CROSSINGS) {
    if (c.round) { walk(rim(c, SIDEWALK - STREET.road), { zone: 'homes', street: ROADS.find((r) => r.b === c.id)!.street.id, road: -1 }); continue; }
    const at = ([x, z]: Vec2) => toTown({ x: c.at[0], z: c.at[1], yaw: c.yaw }, [x * SIDEWALK, z * SIDEWALK]);
    // North-west, north-east, south-east, south-west.
    const four = ([[-1, -1], [1, -1], [1, 1], [-1, 1]] as Vec2[]).map(at);
    SIDES.forEach((leg, k) => {
      const zebra = c.legs.includes(leg) ? { id: w.zebras.length, crossing: c.id, leg } : null;
      if (zebra) w.zebras.push(zebra);
      walk(Path.line(four[k]!, four[(k + 1) % 4]!), { zebra });
    });
  }
  for (const r of ROADS) {
    const { path } = r;
    const [s0, s1] = [CROSSINGS[r.a]!.round ? ENDS.circle : SIDEWALK, path.length - (CROSSINGS[r.b]!.round ? ENDS.circle : SIDEWALK)];
    for (const side of [1, -1] as const) {
      // A sidewalk goes from crossing to crossing, or to where a trail leaves it.
      const cuts = [s0, ...Object.values(GATES).filter((g) => g[0] === r.id && g[1] === side).map((g) => g[2]).sort((a, b) => a - b), s1];
      for (let i = 1; i < cuts.length; i++) walk(path.offset(side * SIDEWALK, cuts[i - 1], cuts[i]), { zone: r.street.zone, street: r.street.zone ? r.street.id : null, road: side === 1 ? -1 : 1 });
    }
    const speed = r.street.zone === null ? 9 : r.street.id === 'court' ? 5.5 : r.street.zone === 'homes' || !path.straight ? 7 : 8;
    const [l0, l1] = [CROSSINGS[r.a]!.round ? ENDS.circle : BOX, path.length - (CROSSINGS[r.b]!.round ? ENDS.circle : BOX)];
    for (const side of [1, -1] as const) {
      const p = path.offset(side * LANE, l0, l1);
      w.lanes.push({ id: w.lanes.length, path: side === 1 ? p : p.back(), length: p.length, road: r, side, street: r.street.id, speed, start: side === 1 ? r.a : r.b, end: side === 1 ? r.b : r.a, turns: [], parked: [], left: [] });
    }
  }
  for (const t of TRAILS) walk(t.path, { road: 0, half: t.half, y: t.paved ? PAVED : GRAVEL });
  for (const k of w.walks) if (k.road === 0) k.up = [k.a, k.b].map((n) => w.at[n]!.some((q) => q.y === PAVED)) as [boolean, boolean];

  /** Which leg of its last crossing a lane arrives by, and which of its first one it leaves by. */
  const by = (l: Lane): Side => l.road.legs[l.side === 1 ? 1 : 0];
  const from = (l: Lane): Side => l.road.legs[l.side === 1 ? 0 : 1];
  for (const a of w.lanes) for (const b of w.lanes) {
    if (a.end !== b.start) continue;
    const round = !!CROSSINGS[a.end]!.round;
    if (a.road === b.road && !round) continue;
    const p = a.path.at(a.length);
    const dir: Vec2 = [p.dx, p.dz];
    const [u, v] = [OUT[by(a)], OUT[from(b)]];
    const side = -u[0] * v[1] + u[1] * v[0];
    const way = round ? 'round' : side > 0.5 ? 'right' : side < -0.5 ? 'left' : 'straight';
    const path = way === 'round' ? loop([p.x, p.z], dir) : Path.turns([p.x, p.z], dir, [way === 'straight' ? { go: 2 * BOX } : { radius: way === 'right' ? BOX - LANE : -BOX - LANE, turn: Math.PI / 2 }], 0.4);
    const zebra = (leg: Side) => w.zebras.find((z) => z.crossing === a.end && z.leg === leg)!.id;
    const t: Turn = {
      id: w.turns.length, crossing: a.end, to: b, way, path, length: path.length, speed: { straight: 6.5, left: 4.2, right: 3.2, round: 3.6 }[way],
      zebras: round ? [] : [zebra(by(a)), zebra(from(b))], clash: new Set(),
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
  const p = l.path.at(s);
  if (!l.parked.length && !l.left.length) return { x: p.x, z: p.z, yaw: yawOf(p.dx, p.dz) };
  const [e, slope] = [ease(l, s), (ease(l, s + 0.3) - ease(l, s - 0.3)) / 0.6];
  return { x: p.x + p.dz * e, z: p.z - p.dx * e, yaw: yawOf(p.dx + p.dz * slope, p.dz - p.dx * slope) };
}
export function onTurn(t: Turn, s: number): Spot { const p = t.path.at(s); return { x: p.x, z: p.z, yaw: yawOf(p.dx, p.dz) }; }
/** Along a lane and on through the turn after it. */
export function along(l: Lane, t: Turn, s: number): Spot { return s <= l.length ? onLane(l, s) : s <= l.length + t.length ? onTurn(t, s - l.length) : onLane(t.to, s - l.length - t.length); }

/** A place to leave a car. */
export interface Bay extends Spot { lane: Lane; s: number }
/** A way cars cross the sidewalk to a lot: where it meets the curb, the way the road runs there, and how wide it is. */
export interface Drive { x: number; z: number; dx: number; dz: number; width: number }
/** Whether something at the roadside, `half` long to either side, would stand in the way of a driveway. */
export const blocked = (drives: Drive[], x: number, z: number, half: number): boolean => drives.some((d) => { const [u, v] = [x - d.x, z - d.z]; return Math.abs(u * d.dx + v * d.dz) < d.width / 2 + half && Math.abs(u * d.dz - v * d.dx) < 3.5; });
/** Picks curbs where a parked car is in nobody's way, and tells the lanes about them. */
export function layBays(w: Ways, drives: Drive[], rnd: () => number, most = 110, share = 0.26): Bay[] {
  const out: Bay[] = [];
  for (const l of w.lanes) {
    l.parked = [];
    const from = STOP + 7;
    for (let s = from; s < l.length - from; s += 10.5) {
      const keep = rnd() < share;
      const p = l.path.at(s);
      const [x, z] = l.path.beside(s, PARK - LANE);
      if (!keep || out.length >= most || blocked(drives, x, z, 3.6)) continue;
      // Not where the road bends most: a straight car would stand out of line there.
      if (Math.abs(l.path.bend(s)) > 1 / 38) continue;
      l.parked.push(s);
      out.push({ lane: l, s, x, z, yaw: yawOf(p.dx, p.dz) });
    }
  }
  return out;
}

/** Height of the ground people walk on: a step down where a crosswalk meets the road. */
export function footing(walk: Walk, s: number): number {
  if (!walk.zebra) return walk.y + (PAVED - walk.y) * (1 - smooth(Math.min(walk.up[0] ? s : 9, walk.up[1] ? walk.length - s : 9) - 1));
  const d = Math.min(s, walk.length - s);
  return 0.05 + 0.06 * (1 - smooth((d - CURB + 0.25) / 0.4));
}
/** Where a spot lies on a walk: how far along, also a little before and past its ends, and how far to the right. */
export function onWalk(k: Walk, x: number, z: number): { s: number; d: number } {
  const p = k.path.project(x, z);
  if (p.s > 1e-6 && p.s < k.length - 1e-6) return p;
  const e = k.path.at(p.s);
  const [u, v] = [x - e.x, z - e.z];
  return { s: p.s + u * e.dx + v * e.dz, d: v * e.dx - u * e.dz };
}
/** The one crosswalk that covers a spot on the road, if any. */
export function zebraAt(w: Ways, x: number, z: number): Zebra | null {
  for (const k of w.walks) {
    if (!k.zebra || !k.path.near(x, z, 2)) continue;
    const { s, d } = onWalk(k, x, z);
    if (s > CURB - 0.2 && s < k.length - CURB + 0.2 && Math.abs(d) < HALF_ZEBRA + 0.2) return k.zebra;
  }
  return null;
}
/** Whether a spot belongs to people: a sidewalk, a corner, a crosswalk or a trail. */
export function onFoot(w: Ways, x: number, z: number, slack = 0): boolean {
  return w.walks.some((k) => {
    if (!k.path.near(x, z, 3 + slack)) return false;
    const { s, d } = onWalk(k, x, z);
    return s > -HALF_WALK - slack && s < k.length + HALF_WALK + slack && Math.abs(d) < (k.zebra ? HALF_ZEBRA : k.half) + slack;
  });
}
/** The road a walk belongs to, for what people say there. */
export const roadBy = (x: number, z: number): Road | null => roadAt(x, z, STREET.plot + 2)?.road ?? null;
export const seeded = (seed: number) => () => ((seed = (seed * 16807) % 2147483647) - 1) / 2147483646;
