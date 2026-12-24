import { Path, rightOf } from './path';
import type { Vec2 } from './types';

/**
 * The plan of the whole city: crossings, the roads between them, and the lots along
 * the roads. X is east and Z south. Four streets run straight; everything else bends.
 * Roads always meet squarely at a crossing, so that every corner can be built the same
 * way whichever way it is turned. All roads share the cross-section in `STREET`.
 */
export type Zone = 'homes' | 'rows' | 'shops' | 'downtown';
/** A name people know. A street can be made of several roads, from crossing to crossing. */
export interface CityStreet { id: string; name: string;
  /** What stands along it. Null for a road without lots of its own. */
  zone: Zone | null }

export const PLOT: Vec2 = [40, 44];
/** Half the roadway, then the outer edges of the grass strip and the sidewalk, and where the lots begin. */
export const STREET = { road: 4, verge: 5.4, walk: 7.35, plot: 7.6 };
/** Middle of the sidewalk and of a traffic lane, measured from the middle of a road. */
export const SIDEWALK = (STREET.verge + STREET.walk) / 2;
export const LANE = STREET.road / 2;

/* ——— A place turned any way ——— */
/** A spot and how far things there are turned: 0 looks south, a quarter turn looks east. */
export interface Frame { x: number; z: number; yaw: number }
/** Sine and cosine, exact for half turns so that straight streets stay straight. */
const turned = (yaw: number): Vec2 => { const [s, c] = [Math.sin(yaw), Math.cos(yaw)]; return [Math.abs(s) < 1e-9 ? 0 : s, Math.abs(c) < 1e-9 ? 0 : c]; };
/** From a lot to the town, and back. */
export const toTown = (f: Frame, p: Vec2): Vec2 => { const [s, c] = turned(f.yaw); return [f.x + p[0] * c + p[1] * s, f.z - p[0] * s + p[1] * c]; };
export const toLot = (f: Frame, p: Vec2): Vec2 => { const [s, c] = turned(f.yaw); const [x, z] = [p[0] - f.x, p[1] - f.z]; return [x * c - z * s, x * s + z * c]; };

/* ——— Crossings and roads ——— */
export type Side = 'n' | 'e' | 's' | 'w';
export const OUT: Record<Side, Vec2> = { n: [0, -1], e: [1, 0], s: [0, 1], w: [-1, 0] };
export const SIDES = Object.keys(OUT) as Side[];
export interface Crossing { id: number; at: Vec2; yaw: number; /** Which ways a road leaves from it, in its own terms. */ legs: Side[]; /** The round end of a dead end street. */ round?: boolean }
export interface Road { id: string; street: CityStreet; path: Path; a: number; b: number;
  /** Which leg of the crossing it takes at either end. */
  legs: [Side, Side];
  /** Where the roadway proper begins and ends; the rest belongs to the crossings. */
  from: number; to: number }

export const STREETS: CityStreet[] = [
  { id: 'maple', name: 'Maple Street', zone: 'homes' },
  { id: 'elm', name: 'Elm Street', zone: 'rows' },
  { id: 'main', name: 'Main Street', zone: 'shops' },
  { id: 'broadway', name: 'Grand Street', zone: 'downtown' },
  { id: 'willow', name: 'Willow Lane', zone: 'homes' },
  { id: 'riverside', name: 'River Walk', zone: 'shops' },
  { id: 'crescent', name: 'Park Crescent', zone: 'rows' },
  { id: 'court', name: 'Acorn Court', zone: 'homes' },
  { id: 'west', name: 'West Avenue', zone: null },
  { id: 'east', name: 'East Avenue', zone: null },
];
export const streetOf = (id: string): CityStreet => STREETS.find((s) => s.id === id)!;

/** Two rows of lots stand back to back between two straight streets. */
export const BLOCK = 2 * (STREET.plot + PLOT[1]);
const CROSSINGS_AT: [Vec2, number?, boolean?][] = [
  // Down West Avenue, then down East Avenue.
  [[-113, 0]], [[-117, BLOCK]], [[-114, 2 * BLOCK]], [[-118, 3 * BLOCK]],
  [[113, 0]], [[116, BLOCK]], [[113, 2 * BLOCK]], [[117, 3 * BLOCK]],
  // Main Street at the river, the foot of the park, and the end of Acorn Court.
  [[205, 2 * BLOCK + 5]], [[-22, 488], -0.05], [[-44, 604], 0.16, true],
];
export const CROSSINGS: Crossing[] = CROSSINGS_AT.map(([at, yaw = 0, round = false], id) => ({ id, at, yaw, legs: [], ...(round ? { round } : {}) }));
const [W0, W1, W2, W3, E0, E1, E2, E3, R1, C1, A1] = CROSSINGS.map((c) => c.id) as [number, number, number, number, number, number, number, number, number, number, number];

/** The turning circle at the end of a dead end street: its size, the island in it, and how its curb widens out from the road. */
export const CIRCLE = { road: 12, island: 3.1, flare: 6 };
const flare = (road: number, round: number, side: number) => { const a = Math.asin((side + round) / (road + round)); return { back: Math.cos(a) * (road + round), a }; };
/** Its curb, from one side of the road round to the other, with the sidewalk to the right. */
export function rim(c: Crossing, d = 0): Path {
  const { back, a } = flare(CIRCLE.road, CIRCLE.flare, STREET.road);
  const [ox, oz] = OUT[c.legs[0]!];
  const [x, z] = [ox * back + oz * STREET.road, oz * back - ox * STREET.road];
  const dir = toTown({ x: 0, z: 0, yaw: c.yaw }, [-ox, -oz]);
  const p = Path.turns(toTown({ x: c.at[0], z: c.at[1], yaw: c.yaw }, [x, z]), dir, [{ radius: CIRCLE.flare, turn: Math.PI / 2 - a }, { radius: -CIRCLE.road, turn: 2 * Math.PI - 2 * a }, { radius: CIRCLE.flare, turn: Math.PI / 2 - a }], 0.75);
  return d ? p.offset(d) : p;
}
/** The way a car takes round it, from lane to lane. */
export function loop(from: Vec2, dir: Vec2): Path {
  const [ring, ease] = [7.7, 8];
  const { back, a } = flare(ring, ease, LANE);
  const go = ENDS.circle - back;
  return Path.turns(from, dir, [{ go }, { radius: ease, turn: Math.PI / 2 - a }, { radius: -ring, turn: 2 * Math.PI - 2 * a }, { radius: ease, turn: Math.PI / 2 - a }, { go }], 0.4);
}
/** How far from the middle of a crossing its roads begin. */
export const ENDS = { crossing: STREET.walk, circle: flare(CIRCLE.road, CIRCLE.flare, STREET.road).back };

/** A road leaves and arrives along the legs of its crossings. `by` are the points it bends through. */
export const ROADS: Road[] = [];
function road(id: string, a: number, la: Side, b: number, lb: Side, by: Vec2[] | null = null, street = id, lead = 9.5): void {
  const [p, q] = [CROSSINGS[a]!, CROSSINGS[b]!];
  p.legs.push(la); q.legs.push(lb);
  const dir = (c: Crossing, l: Side, k: number): Vec2 => { const [x, z] = toTown({ x: 0, z: 0, yaw: c.yaw }, OUT[l]); return [x * k, z * k]; };
  const path = by ? Path.through([p.at, ...by, q.at], dir(p, la, 1), dir(q, lb, -1), lead) : Path.line(p.at, q.at);
  const end = (c: Crossing) => (c.round ? ENDS.circle : ENDS.crossing);
  ROADS.push({ id, street: streetOf(street), path, a, b, legs: [la, lb], from: end(p), to: path.length - end(q) });
}
road('maple', W0, 'e', E0, 'w');
road('elm', W1, 'e', E1, 'w');
road('main', W2, 'e', E2, 'w');
road('broadway', W3, 'e', E3, 'w');
road('west-1', W0, 's', W1, 'n', [[-120.5, 53]], 'west');
road('west-2', W1, 's', W2, 'n', [[-122, 152]], 'west');
road('west-3', W2, 's', W3, 'n', [[-121.5, 259]], 'west');
road('east-1', E0, 's', E1, 'n', [[120, 50]], 'east');
road('east-2', E1, 's', E2, 'n', [[121, 157]], 'east');
road('east-3', E2, 's', E3, 'n', [[121, 256]], 'east');
road('willow', W0, 'w', W2, 'w', [[-160, -5], [-199, 16], [-215, 58], [-206, 102], [-211, 146], [-196, 188], [-156, 206]]);
road('riverside-1', E0, 'e', R1, 'n', [[152, 2], [187, 22], [203, 60], [201, 108], [207, 160]], 'riverside');
road('riverside-2', R1, 's', E3, 'e', [[201, 254], [180, 290], [148, 307]], 'riverside');
road('main-2', E2, 'e', R1, 'w', [[158, 204.5]], 'main');
road('crescent-1', W3, 's', C1, 'w', [[-114, 357], [-105, 406], [-78, 467]], 'crescent');
road('crescent-2', C1, 'e', E3, 's', [[36, 483], [87, 455], [117, 404], [122, 352]], 'crescent');
road('court', C1, 's', A1, 'n', [[-35, 543]], 'court', 16);

/** The road closest to a spot, if one is within reach, and where along it that is. */
export function roadAt(x: number, z: number, reach: number): { road: Road; s: number; d: number; far: number } | null {
  let best: { road: Road; s: number; d: number; far: number } | null = null;
  for (const r of ROADS) if (r.path.near(x, z, reach)) { const p = r.path.project(x, z); if (p.far < (best?.far ?? reach)) best = { road: r, ...p }; }
  return best;
}
/** Whether a spot lies on the roadway. */
export function onRoadway(x: number, z: number): boolean {
  if (roadAt(x, z, STREET.road)) return true;
  return CROSSINGS.some((c) => c.round && Math.hypot(x - c.at[0], z - c.at[1]) < CIRCLE.road);
}

/* ——— Lots ——— */
/** Every lot of the city. Those of Maple Street keep the ids they always had. */
export interface Site { id: string; at: Vec2; yaw: number; street: string; zone: Zone;
  /** The number an untouched lot is first drawn from, so that neighbors differ. */
  seed: number }
export const ALONG = [-2, -1, 0, 1, 2].map((k) => k * 42);
const round = (v: number) => Math.round(v * 100) / 100;
/** A lot `s` meters along a road, on its right (1) or left (-1), a little further back where the road bends round it. */
export function siteBeside(r: Road, side: 1 | -1, s: number, back = 0): Pick<Site, 'at' | 'yaw'> {
  const p = r.path.at(s);
  const [nx, nz] = rightOf([p.dx, p.dz]).map((v) => v * side) as Vec2;
  const yaw = Math.atan2(-nx, -nz);
  let out = STREET.plot + back;
  for (let k = 0; k < 4; k++) {
    let least = Infinity;
    for (let u = -20; u <= 20; u += 2.5) least = Math.min(least, r.path.project(p.x + nx * out + p.dx * u, p.z + nz * out + p.dz * u).far);
    out += Math.max(0, STREET.plot + back - least);
  }
  return { at: [round(p.x + nx * (out + PLOT[1] / 2)), round(p.z + nz * (out + PLOT[1] / 2))], yaw: Math.round(yaw * 1e4) / 1e4 };
}

/* ——— Water and green ——— */
const wave = (x: number): Vec2 => [x, -70 + 5.5 * Math.sin(x / 31 + 0.6) + 2.2 * Math.sin(x / 13)];
/** Middle line of the river: behind Maple Street, then south along River Walk. */
export const RIVER_LINE = Path.through([
  [-900, -40], [-620, -96], [-400, -52], [-260, -88], ...Array.from({ length: 31 }, (_, i) => wave(-180 + i * 10)),
  [165, -80], [203, -70], [231, -36], [239, 4], [234, 50], [230, 106], [237, 158], [236, 206], [237, 252], [244, 300], [232, 362], [226, 430], [246, 500], [238, 580], [262, 680], [240, 800], [290, 1080],
], [1, 0.1], [0.2, 1]);
/** Half its width. */
export const RIVER = 6.2;
/** Where the river runs behind Maple Street. */
export const riverAt = (x: number): number => wave(x)[1];
/** How far a spot is from the middle of the river. */
export const fromRiver = (x: number, z: number): number => RIVER_LINE.project(x, z).far;
/** Where a footpath leads from Maple Street over the river. */
export const BRIDGE = -63;


/** A footpath away from the roads, from one place in `SPOT_AT` to another. */
export interface Trail { a: string; b: string; path: Path; half: number; /** The stone walk by the river, or gravel. */ paved: boolean }
/** Where the trails leave a sidewalk: road, side, meters along it. */
export const GATES: Record<string, [string, 1 | -1, number]> = {
  'park-west': ['crescent-1', -1, 78], 'park-foot': ['crescent-1', -1, 176], 'park-south': ['crescent-2', -1, 72], 'park-east': ['crescent-2', -1, 196],
  'river-north': ['riverside-1', -1, 112], 'river-mid': ['riverside-1', -1, 188], 'river-south': ['riverside-2', -1, 44],
};
/** Middle of the walk along the water, measured from the middle of the river. */
export const PROMENADE = RIVER + 3.1;
const byRiver = (z: number): Vec2 => { let s = 0; for (let k = 0, least = Infinity; k < RIVER_LINE.length; k += 0.5) { const p = RIVER_LINE.at(k); if (p.x > 150 && Math.abs(p.z - z) < least) { least = Math.abs(p.z - z); s = k; } } return [s, 0]; };
const [QUAY_FROM, QUAY_MID, QUAY_TO] = [byRiver(92)[0], byRiver(176)[0], byRiver(262)[0]];
export const QUAY = RIVER_LINE.offset(PROMENADE, QUAY_FROM - 6, QUAY_TO + 6);
const PLACES: Record<string, Vec2> = { 'pond-west': [-52, 402], 'pond-east': [62, 398], 'pond-south': [22, 457] };
const spotAt = (k: string): Vec2 => {
  const g = GATES[k];
  if (g) return ROADS.find((r) => r.id === g[0])!.path.beside(g[2], g[1] * SIDEWALK);
  return PLACES[k]!;
};
const way = (a: string, b: string, ...by: Vec2[]): Trail => {
  const p = [spotAt(a), ...by, spotAt(b)];
  const [u, v, y, z] = [p[0]!, p[1]!, p[p.length - 2]!, p[p.length - 1]!];
  return { a, b, path: Path.through(p, [v[0] - u[0], v[1] - u[1]], [z[0] - y[0], z[1] - y[1]]), half: 1.15, paved: false };
};
const quay = (a: string, b: string, s0: number, s1: number): Trail => { const path = RIVER_LINE.offset(PROMENADE, s0, s1); PLACES[a] = path.beside(0, 0); PLACES[b] = path.beside(path.length, 0); return { a, b, path, half: 1.6, paved: true }; };
const quays = [quay('quay-1', 'quay-2', QUAY_FROM, QUAY_MID), quay('quay-2', 'quay-3', QUAY_MID, QUAY_TO)];
export const TRAILS: Trail[] = [
  way('park-west', 'pond-west', [-82, 388], [-68, 400]), way('park-foot', 'pond-west', [-62, 440], [-49, 424]), way('park-south', 'pond-south', [32, 469]), way('park-east', 'pond-east', [98, 384], [80, 398]),
  way('pond-west', 'pond-east', [-28, 390], [4, 386], [36, 379]), way('pond-east', 'pond-south', [62, 424], [47, 445]), way('pond-south', 'pond-west', [-4, 455], [-30, 436], [-38, 416]),
  ...quays,
  ...(['river-north', 'river-mid', 'river-south'] as const).map((g, i) => ({ ...way(g, `quay-${i + 1}`, [(spotAt(g)[0] + PLACES[`quay-${i + 1}`]![0]) / 2, spotAt(g)[1] * 0.4 + PLACES[`quay-${i + 1}`]![1] * 0.6]), paved: true })),
];
/** The pond in the park: how far its shore is from `at`, all the way round. */
export const POND = { at: [8, 419] as Vec2, shore: (a: number): number => { const [c, s] = [Math.cos(a), Math.sin(a)]; return 1 / Math.hypot(c / 29, s / 18.5) * (1 + 0.1 * Math.sin(2 * a + 0.7) + 0.07 * Math.sin(3 * a + 2)); } };
export const fromPond = (x: number, z: number): number => { const [dx, dz] = [x - POND.at[0], z - POND.at[1]]; return Math.hypot(dx, dz) - POND.shore(Math.atan2(dz, dx)); };
/** Whether a spot is inside the ring of Park Crescent, south of the lots of Grand Street. */
export function inPark(x: number, z: number): boolean {
  if (z < 3 * BLOCK + STREET.plot + PLOT[1] || z > 490) return false;
  for (const r of ROADS) if (r.street.id === 'crescent') { const p = r.path.project(x, z); if (-p.d < STREET.walk && p.s > 1 && p.s < r.path.length - 1) return false; }
  return true;
}

/** The part of the world people can stand in. */
export const EDGE = { west: -292, east: 292, north: -104, south: 684 };
/** A lot at the end of a dead end street, looking at the circle from `angle` around it: 0 is straight ahead for whoever drives in. */
function siteRound(c: Crossing, angle: number, back = 0): Pick<Site, 'at' | 'yaw'> {
  const [ox, oz] = OUT[c.legs[0]!];
  const yaw = c.yaw + Math.atan2(ox, oz) + angle;
  const out = CIRCLE.road + STREET.plot - STREET.road + 0.05 + back + PLOT[1] / 2;
  return { at: [round(c.at[0] - Math.sin(yaw) * out), round(c.at[1] - Math.cos(yaw) * out)], yaw: Math.round(yaw * 1e4) / 1e4 };
}
/** Homes numbered from here on are the ready-made villa and modern house. */
export const ESTATE = 1_000_000_000;
/**
 * The lots along the roads that bend: road, side, meters along it, how much further
 * back than the sidewalk, the number each is first drawn from, and what stands there
 * if not what the street is known for. The order gives them their ids, so new ones
 * go at the end.
 */
const SPOTS: Record<string, [string, 1 | -1, number, number, number, Zone?][]> = {
  willow: [
    ['willow', 1, 63, 0.4, 12], ['willow', 1, 100, 1.4, 17], ['willow', 1, 136.4, 0.3, ESTATE], ['willow', 1, 175.6, 1.2, 14], ['willow', 1, 229.4, 0.5, 19], ['willow', 1, 266, 1.6, 21], ['willow', 1, 302, 0.4, 16],
    ['willow', -1, 28, 0.6, 23], ['willow', -1, 165, 0.5, 18], ['willow', -1, 202.4, 1.3, ESTATE + 1], ['willow', -1, 312.6, 0.4, 13],
  ],
  riverside: [
    ['riverside-1', -1, 28, 0.5, ESTATE + 1, 'homes'], ['riverside-1', -1, 65.4, 0.8, 26, 'homes'], ['riverside-1', 1, 66, 0.4, 11, 'rows'], ['riverside-1', 1, 156, 0.3, 14], ['riverside-1', 1, 196.4, 0.5, 11], ['riverside-2', 1, 30, 0.4, 17], ['riverside-2', -1, 82, 0.4, 12], ['riverside-2', -1, 120, 0.4, 16, 'rows'],
  ],
  crescent: [
    ['crescent-1', 1, 28, 0.3, 12], ['crescent-1', 1, 69.6, 1.3, 25, 'homes'], ['crescent-1', 1, 110.6, 0.4, 14], ['crescent-1', 1, 150, 1, 15], ['crescent-1', 1, 185.5, 0.3, 28, 'homes'],
    ['crescent-2', 1, 28, 0.3, 17], ['crescent-2', 1, 67.6, 1.2, 30, 'homes'], ['crescent-2', 1, 107, 0.4, 19], ['crescent-2', 1, 146.4, 1.2, 20], ['crescent-2', 1, 186, 0.3, 31, 'homes'],
  ],
  court: [['court', 1, 81, 0.4, 34], ['court', -1, 71, 0.4, 37]],
};
/** Around the circle of Acorn Court: angle, setback, number. */
const ROUND: [number, number, number][] = [[-0.9, 1.4, 32], [0.9, 1.4, ESTATE]];

const straight = STREETS.slice(0, 4).flatMap((s, row) => ([0, 1] as const).flatMap((south) => ALONG.map((x, i): Site => ({
  id: `${s.id === 'maple' ? '' : `${s.id}-`}${south ? 's' : 'n'}${i + 1}`,
  at: [x, row * BLOCK + (south ? 1 : -1) * (STREET.plot + PLOT[1] / 2)], yaw: south * Math.PI, street: s.id, zone: s.zone!, seed: south * 5 + i,
}))));
const bent = Object.entries(SPOTS).flatMap(([street, list]) => list.map(([on, side, s, back, seed, zone], i): Site => ({
  id: `${street}-${i + 1}`, ...siteBeside(ROADS.find((r) => r.id === on)!, side, s, back), street, zone: zone ?? streetOf(street).zone!, seed,
})));
const ringed = ROUND.map(([angle, back, seed], i): Site => ({ id: `court-${SPOTS.court!.length + i + 1}`, ...siteRound(CROSSINGS[A1]!, angle, back), street: 'court', zone: 'homes', seed }));
export const SITES: Site[] = [...straight, ...bent, ...ringed];
