import presets from '../content/rooms.json';
import openings from '../content/openings.json';
import { ITEMS } from '../catalog/items';
import { isOpen, spaces, type Spaces } from '../model/outdoors';
import { contains, type DetectedRoom, interiorPoint, roomHas } from '../model/rooms';
import type { Building, Finish, Id, Level, Opening, PlacedObject, RoomFinish, Vec2, Wall, WallType } from '../model/types';
import { add, cross, dist, dot, leftOf, sub, unit } from '../model/walls';
import { blocked, carry, restOn, riders, turn } from './furnish';
import { addOpening, addRoom, addWall, editLevel, fitOpening, mergeStraight, numbered, project, prune, roomFinish, setWall, uid, wallUnder } from './plan';
import type { OpeningKind } from './state';
import { dressIn, restyle, styleOf } from './style';

/**
 * Whole rooms: picking one up with everything in it, setting it down somewhere
 * else, and ready-made ones to choose from. All on the document only.
 */
type Side = 'n' | 'e' | 's' | 'w';

/** One piece of a ready-made room: against a wall, or somewhere on the floor. */
export interface PresetItem {
  item: string;
  /** The wall behind it, and where along that wall: from the middle, the first end (-1) or the last (1). */
  on?: Side;
  at?: number;
  from?: -1 | 1;
  /** How far its middle stands from that wall, when it does not touch it. */
  out?: number;
  x?: number;
  z?: number;
  /** Degrees. Without one, pieces on a wall face the room. */
  turn?: number;
  y?: number;
  /** Belongs to the piece before it that stands alone, and moves over with it. */
  with?: boolean;
}
export interface Preset {
  id: string;
  name: string;
  shelf: string;
  /** What the room is called, when that is not the name on the shelf. */
  as?: string;
  /** Between the middles of its walls, east by south. */
  size: Vec2;
  style?: string;
  edge?: WallType;
  sky?: boolean;
  floor?: Finish;
  windows: [Side, string, number][];
  items: PresetItem[];
}
export const PRESETS = presets as unknown as Preset[];
export const SHELVES = [...new Set(PRESETS.map((p) => p.shelf))];

const FACE: Record<Side, { turn: number; n: Vec2 }> = { n: { turn: 0, n: [0, 1] }, s: { turn: Math.PI, n: [0, -1] }, w: { turn: Math.PI / 2, n: [1, 0] }, e: { turn: -Math.PI / 2, n: [-1, 0] } };
const wrap = (a: number) => Math.atan2(Math.sin(a), Math.cos(a));
const lit = (item: string) => (ITEMS[item]!.light ? { state: { on: 1 } } : {});
const round = (v: number) => Math.round(v * 1e4) / 1e4;

/* ——— Furnishing ——— */

/** Where a piece goes in a room `w` by `d` inside its walls, measured from the middle, before the room is turned. */
function spotOf(p: PresetItem, w: number, d: number, slide: number): { at: Vec2; rotation: number; side: Side | null } {
  const spec = ITEMS[p.item]!;
  if (!p.on) return { at: [p.x ?? 0, (p.z ?? 0) + slide], rotation: ((p.turn ?? 0) * Math.PI) / 180, side: null };
  const f = FACE[p.on];
  const long = p.on === 'n' || p.on === 's' ? w : d;
  const along = ((p.from ?? 0) * long) / 2 + (p.at ?? 0) + slide * (p.from === 1 ? -1 : 1);
  // `from` counts inward, so a piece at the far end has a negative offset.
  const [ox, oz] = (spec.offset ?? [0, 0]) as [number, number];
  const gap = spec.mount === 'wall' || spec.skirting === false ? 0.004 : 0.03;
  const out = p.out ?? (spec.mount === 'wall' ? gap : spec.size[2]! / 2 - oz + gap);
  const wall = (p.on === 'n' || p.on === 's' ? d : w) / 2;
  const face: Vec2 = p.on === 'n' || p.on === 's' ? [along, -f.n[1] * wall] : [-f.n[0] * wall, along];
  const rotation = f.turn + ((p.turn ?? 0) * Math.PI) / 180;
  const at = add(add(face, f.n, out), p.out === undefined ? turn([ox, 0], rotation) : [0, 0], -1);
  return { at, rotation, side: p.out === undefined ? p.on : null };
}

const boxOf = (r: Pick<DetectedRoom, 'polygon'>) => {
  const [xs, zs] = [r.polygon.map((p) => p[0]), r.polygon.map((p) => p[1])];
  const [x0, x1, z0, z1] = [Math.min(...xs), Math.max(...xs), Math.min(...zs), Math.max(...zs)];
  return { mid: [(x0 + x1) / 2, (z0 + z1) / 2] as Vec2, w: x1 - x0, d: z1 - z0 };
};

/** Tries a ready-made set of furniture in a room, turned `q` quarters. Pieces that do not fit are left out. */
function layOut(l: Level, r: DetectedRoom, p: Preset, q: number, below: Level | null): { objects: Record<Id, PlacedObject>; score: number; main: boolean; missed: string[] } {
  const box = boxOf(r);
  const [w, d] = q % 2 ? [box.d, box.w] : [box.w, box.d];
  const angle = (q * Math.PI) / 2;
  const trial: Level = { ...l, objects: { ...l.objects } };
  const objects: Record<Id, PlacedObject> = {};
  const missed: string[] = [];
  let slide = 0;
  let lead = true;
  let main = false;
  const put = (i: PresetItem, by: number): PlacedObject | null => {
    const spec = ITEMS[i.item]!;
    const s = spotOf(i, w, d, by);
    const at = add(box.mid, turn(s.at, angle));
    const rotation = wrap(s.rotation + angle);
    const mount = spec.mount ?? 'floor';
    if (!roomHas(r, mount === 'wall' ? add(at, turn([0, 1], rotation), 0.05) : at)) return null;
    // Nothing hangs on columns, and nothing hangs in the middle of an open side.
    if (mount === 'wall') { const back = add(at, turn([0, 1], rotation), -0.09); const u = wallUnder(l, back); if (!u || isOpen(l.walls[u.id]!)) return null; }
    let y = i.y ?? (mount === 'wall' ? spec.height ?? 1.5 : mount === 'ceiling' ? l.wallHeight : 0);
    if (mount === 'table' && i.y === undefined) { y = restOn(trial, at); if (y < 0.05 && !/basket|pillow/.test(i.item)) return null; }
    const o: PlacedObject = { item: i.item, position: [round(at[0]), round(y), round(at[1])], rotation, ...lit(i.item) };
    return blocked(trial, i.item, o, null, below) ? null : o;
  };
  p.items.forEach((i, n) => {
    if (i.with && !lead) { missed.push(i.item); return; }
    let o: PlacedObject | null = null;
    if (i.with) o = put(i, slide);
    else for (const by of [0, 0.15, -0.15, 0.3, -0.3, 0.45, -0.45, 0.6, -0.6, 0.8, -0.8, 1.05, -1.05]) {
      if (!(o = put(i, by))) continue;
      slide = by;
      break;
    }
    if (!i.with) lead = !!o;
    if (!o) { missed.push(i.item); return; }
    if (!n) main = true;
    const id = uid('i');
    objects[id] = trial.objects[id] = o;
  });
  return { objects, score: Object.keys(objects).length + (main ? 6 : 0), main, missed };
}

/** Furniture a room can be emptied of: everything the player could have put there. */
export const loot = (l: Level, r: DetectedRoom): Id[] => Object.entries(l.objects).filter(([, o]) => ITEMS[o.item]?.category && roomHas(r, inward(o))).map(([id]) => id);
/** A point of a piece that is surely in its room: wall pieces sit right on the face. */
const inward = (o: PlacedObject): Vec2 => { const at: Vec2 = [o.position[0], o.position[2]]; return ITEMS[o.item]?.mount === 'wall' ? add(at, turn([0, 1], o.rotation), 0.05) : at; };

/** Clears a room and furnishes it anew, turned whichever way suits it best. False when even the main piece has no room. */
export function furnish(l: Level, i: number, p: Preset, look: string | null = null, below: Level | null = null, only?: number): boolean {
  const r = spaces(l).rooms[i];
  if (!r) return false;
  const bare: Level = { ...l, objects: { ...l.objects } };
  for (const id of loot(l, r)) delete bare.objects[id];
  const best = (only === undefined ? [0, 1, 2, 3] : [only]).map((q) => layOut(bare, r, p, q, below)).sort((a, b) => b.score - a.score)[0]!;
  if (!best.main) return false;
  l.objects = { ...bare.objects, ...best.objects };
  const doc = l.rooms.find((f) => roomHas(r, f.anchor));
  // A name someone typed is theirs to keep.
  if (doc && AUTO.has(doc.name.replace(/ \d+$/, ''))) doc.name = numbered(p.as ?? p.name, l.rooms.filter((f) => f !== doc).map((f) => f.name));
  const s = styleOf(look ?? p.style);
  if (s) restyle(l, i, s);
  return true;
}
const AUTO = new Set([...PRESETS.flatMap((p) => [p.name, p.as ?? p.name]), 'Closet', 'Bathroom', 'Bedroom', 'Living room', 'Dining room', 'Family room', 'Room', 'Kitchen', 'Study', 'Hall', 'Porch', 'Terrace', 'Balcony', 'Patio']);
/** Which pieces of a ready-made room have no place at its own size. For the tests. */
export function shortfall(p: Preset): string[] { const b = scratch(2.7); const l = b.levels[0]!; frameOf(b, p); return layOut(l, spaces(l).rooms[0]!, p, 0, null).missed; }

/* ——— Picking up and setting down ——— */

interface Panel { a: Vec2; b: Vec2; side: 'left' | 'right'; wall: Pick<Wall, 'thickness' | 'type' | 'style' | 'height' | 'left' | 'right'> }
/** A room in the hand. Everything is measured from the middle of its walls. */
export interface Chunk {
  /** Corners along the middle of its walls, and the floor inside them. */
  line: Vec2[];
  inner: Vec2[];
  panels: Panel[];
  /** `shared` led to a neighbor and is only put back where there is one. */
  openings: { at: Vec2; along: Vec2; shared: boolean; opening: Opening }[];
  finish: RoomFinish;
  outdoor: boolean;
  objects: Record<Id, PlacedObject>;
  middle: Vec2;
}

/** The room as something to carry, or why it can't be. */
export function lift(l: Level, i: number, below: Level | null = null): Chunk | string {
  const space = spaces(l);
  const r = space.rooms[i];
  if (!r) return 'There is no room here';
  if (r.holes.length) return 'This room has another one standing inside it';
  const over = (s: { position: Vec2 }) => roomHas(r, s.position);
  if (Object.values(l.stairs ?? {}).some(over) || Object.values(below?.stairs ?? {}).some(over)) return 'The stairs hold this room in place. Remove them first';
  const others = new Set(space.rooms.flatMap((o, k) => (k === i ? [] : [...o.edges, ...o.holeEdges.flat()].map((e) => e.wall))));
  const ends = r.edges.map((e) => { const w = l.walls[e.wall]!; const [a, b] = [l.nodes[w.a]!, l.nodes[w.b]!]; return { e, w, a, b, first: dot(sub(b, a), sub(e.to, e.from)) >= 0 ? a : b }; });
  const line0 = ends.map((x) => x.first);
  const box = boxOf({ polygon: line0 });
  const at = (p: Vec2): Vec2 => sub(p, box.mid);
  const doc = l.rooms.find((f) => roomHas(r, f.anchor)) ?? { anchor: r.center, ...roomFinish() };
  const objects: Record<Id, PlacedObject> = {};
  for (const [id, o] of Object.entries(l.objects)) if (roomHas(r, inward(o)) || (!ITEMS[o.item]?.category && nearFace(l, r, o))) objects[id] = { ...structuredClone(o), position: [o.position[0] - box.mid[0], o.position[1], o.position[2] - box.mid[1]] };
  return {
    line: line0.map(at), inner: r.polygon.map(at), middle: box.mid, outdoor: space.outdoor[i]!, objects,
    panels: ends.map(({ e, w, a, b }) => { const { thickness, type, style, height, left, right } = structuredClone(w); return { a: at(a), b: at(b), side: e.side, wall: { thickness, type, left, right, ...(style ? { style } : {}), ...(height ? { height } : {}) } }; }),
    openings: ends.flatMap(({ e, w, a, b }) => { const d = unit(sub(b, a)); return w.openings.map((o) => ({ at: at(add(a, d, o.offset + o.width / 2)), along: d, shared: others.has(e.wall), opening: structuredClone(o) })); }),
    finish: { ...structuredClone(doc), anchor: at(doc.anchor) },
  };
}
/** Outlets, switches and curtains hang a little proud of the wall. */
function nearFace(l: Level, r: DetectedRoom, o: PlacedObject): boolean {
  const p = add([o.position[0], o.position[2]], turn([0, 1], o.rotation), 0.12);
  return roomHas(r, p) && r.edges.some((e) => project(l, l.walls[e.wall]!, [o.position[0], o.position[2]]).off < 0.35);
}

/** Takes a room off a floor. Walls its neighbors use stay with them; their doors to it close up. */
export function takeAway(l: Level, i: number): void {
  const { rooms } = spaces(l);
  const r = rooms[i]!;
  const others = new Set(rooms.flatMap((o, k) => (k === i ? [] : [...o.edges, ...o.holeEdges.flat()].map((e) => e.wall))));
  for (const [id, o] of Object.entries(l.objects)) if (roomHas(r, inward(o)) || (!ITEMS[o.item]?.category && nearFace(l, r, o))) delete l.objects[id];
  l.rooms = l.rooms.filter((f) => !roomHas(r, f.anchor));
  for (const e of r.edges) { const w = l.walls[e.wall]; if (!w) continue; if (others.has(e.wall)) w.openings = []; else delete l.walls[e.wall]; }
  prune(l);
  mergeStraight(l);
}

const place = (p: Vec2, at: Vec2, q: number): Vec2 => add(at, turn(p, (q * Math.PI) / 2));

const crossing = (a: Vec2, b: Vec2, c: Vec2, d: Vec2): boolean => {
  const [r, s] = [sub(b, a), sub(d, c)];
  const den = cross(r, s);
  if (Math.abs(den) < 1e-9) return false;
  const [t, u] = [cross(sub(c, a), s) / den, cross(sub(c, a), r) / den];
  return t > 0 && t < 1 && u > 0 && u < 1;
};
const overlap = (a: Vec2[], b: Vec2[]): boolean => {
  const inA = (p: Vec2[]): Vec2 => { const c = p.reduce((s, v) => add(s, v), [0, 0] as Vec2).map((v) => v / p.length) as Vec2; return contains(p, c) ? c : interiorPoint({ polygon: p, holes: [], center: c }); };
  // Edges that line up never cross, so just inside each corner is looked at too.
  const corners = (p: Vec2[]) => p.flatMap((v) => ([[0.02, 0.02], [0.02, -0.02], [-0.02, 0.02], [-0.02, -0.02]] as Vec2[]).map((d) => add(v, d)).filter((q) => contains(p, q)));
  return corners(a).some((p) => contains(b, p)) || corners(b).some((p) => contains(a, p)) || a.some((p, i) => b.some((q, j) => crossing(p, a[(i + 1) % a.length]!, q, b[(j + 1) % b.length]!))) || contains(b, inA(a)) || contains(a, inA(b));
};

/** Why a room can't stand somewhere, or null when it can. */
export function misfit(l: Level, space: Spaces, c: Chunk, at: Vec2, q: number): string | null {
  const poly = c.inner.map((p) => place(p, at, q));
  if (space.rooms.some((r) => overlap(poly, r.polygon))) return 'Another room is in the way';
  const line = c.line.map((p) => place(p, at, q));
  for (const w of Object.values(l.walls)) {
    const [a, b] = [l.nodes[w.a]!, l.nodes[w.b]!];
    const [len, d] = [dist(a, b), unit(sub(b, a))];
    for (let s = 0.05; s < len; s += 0.15) if (contains(poly, add(a, d, s))) return 'A wall is in the way';
    // Two walls a hand apart would leave a useless slot between them.
    for (const [i, p] of line.entries()) {
      const n = line[(i + 1) % line.length]!;
      const off = Math.abs(cross(d, sub(p, a)));
      if (Math.abs(cross(d, unit(sub(n, p)))) > 0.02 || off < 0.02 || off > 0.25) continue;
      const [s, t] = [dot(d, sub(p, a)), dot(d, sub(n, a))];
      if (Math.min(len, Math.max(s, t)) - Math.max(0, Math.min(s, t)) > 0.1) return 'Too close to the next wall';
    }
  }
  for (const o of Object.values(l.objects)) if (ITEMS[o.item]?.dug) {
    const [w, , d] = ITEMS[o.item]!.size as [number, number, number];
    const pool = ([[-1, -1], [1, -1], [1, 1], [-1, 1]] as Vec2[]).map(([x, z]) => add([o.position[0], o.position[2]], turn([(x * w) / 2, (z * d) / 2], o.rotation)));
    if (overlap(poly, pool)) return 'The pool is in the way';
  }
  return null;
}

/** Pulls a room onto walls it nearly touches, so it shares them and lines up with their ends. */
export function dock(l: Level, c: Chunk, at: Vec2, q: number, reach: number, step: number): Vec2 {
  const out: Vec2 = [...at];
  const walls = Object.values(l.walls).map((w) => [l.nodes[w.a]!, l.nodes[w.b]!] as const);
  const held: [boolean, boolean] = [false, false];
  for (const k of [0, 1, 0] as const) {
    if (held[k]) continue;
    const line = c.line.map((p) => place(p, out, q));
    const o = (1 - k) as 0 | 1;
    let best: number | null = null;
    line.forEach((p, i) => {
      const n = line[(i + 1) % line.length]!;
      if (Math.abs(p[k] - n[k]) > 0.01) return;
      const [lo, hi] = [Math.min(p[o], n[o]), Math.max(p[o], n[o])];
      for (const [a, b] of walls) {
        if (Math.abs(a[k] - b[k]) > 0.01 || Math.min(hi, Math.max(a[o], b[o])) - Math.max(lo, Math.min(a[o], b[o])) < -reach) continue;
        const by = a[k] - p[k];
        if (Math.abs(by) < reach && (best === null || Math.abs(by) < Math.abs(best))) best = by;
      }
    });
    if (best !== null) { out[k] += best; held[k] = true; }
  }
  // Free of any neighbor, its corner keeps to the grid.
  const low = c.line.map((p) => place(p, out, q));
  for (const k of [0, 1] as const) if (!held[k]) { const m = Math.min(...low.map((p) => p[k])); out[k] += Math.round(m / step) * step - m; }
  return out;
}

/**
 * Sets a room down on a floor and joins it to what it touches. With `from`, that
 * room is the one being moved. Returns the new room's place in the list, or null.
 */
export function setDown(b: Building, i: number, c: Chunk, at: Vec2, q: number, from: number | null = null): number | null {
  const angle = (q * Math.PI) / 2;
  const go = (p: Vec2) => place(p, at, q);
  const was = spaces(b.levels[i]!);
  const doors = doorsOf(b.levels[i]!);
  const had = from === null ? [] : was.rooms.flatMap((r, k) => (k !== from && r.edges.some((e) => was.rooms[from]!.edges.some((x) => x.wall === e.wall)) ? [b.levels[i]!.rooms.find((f) => roomHas(r, f.anchor))?.anchor ?? r.center] : []));
  editLevel(b, i, (l) => {
    if (from !== null) takeAway(l, from);
    // Garden things under the new room step out of it.
    const poly = c.line.map(go);
    for (const [id, o] of Object.entries(l.objects)) {
      const spec = ITEMS[o.item];
      if (!l.objects[id] || !spec || spec.mount === 'table') continue;
      const at: Vec2 = [o.position[0], o.position[2]];
      // Big garden pieces count as soon as one corner is under it.
      const corners = spec.mount || was.rooms.some((x) => contains(x.polygon, at)) ? [] : ([[-1, -1], [1, -1], [1, 1], [-1, 1]] as Vec2[]).map(([x, z]) => add(at, turn([(x * spec.size[0]!) / 2, (z * spec.size[2]!) / 2], o.rotation)));
      if (![at, ...corners].some((p) => contains(poly, p))) continue;
      const load = riders(l, id);
      // What hung on the outside wall there comes down.
      if (spec.mount) { for (const k of [id, ...load]) delete l.objects[k]; continue; }
      let to: Vec2 | null = null;
      for (let r = 0.4; r < 8 && !to; r += 0.4) for (let k = 0; k < 16 && !to; k++) {
        const p = add([o.position[0], o.position[2]], [Math.cos((k * Math.PI) / 8), Math.sin((k * Math.PI) / 8)], r);
        const reach = Math.max(ITEMS[o.item]?.size[0] ?? 0, ITEMS[o.item]?.size[2] ?? 0) / 2 + 0.2;
        if (contains(poly, p) || poly.some((a, n) => away(p, a, poly[(n + 1) % poly.length]!) < reach) || was.rooms.some((x) => contains(x.polygon, p)) || blocked(l, o.item, { position: [p[0], o.position[1], p[1]], rotation: o.rotation }, id)) continue;
        to = p;
      }
      if (to) carry(l, id, { position: [to[0], o.position[1], to[1]], rotation: o.rotation }); else for (const k of [id, ...load]) delete l.objects[k];
    }
    for (const p of c.panels) addWall(l, go(p.a), go(p.b), { ...p.wall, openings: [] });
  });
  let ok = false;
  const probe = go(c.finish.anchor);
  const find = (l: Level) => spaces(l).rooms.findIndex((r) => roomHas(r, probe));
  editLevel(b, i, (l) => {
    // A room with solid walls closes up a porch it is set against.
    for (const e of spaces(l).rooms[find(l)]?.edges ?? []) { const p = panelFor(c, e, go); if (p && !isOpen(p.wall) && isOpen(l.walls[e.wall]!)) setWall(l, e.wall, 'solid', i === 0); }
    const space = spaces(l);
    const k = space.rooms.findIndex((r) => roomHas(r, probe));
    const r = space.rooms[k];
    if (!r) return false;
    ok = true;
    const others = new Set(space.rooms.flatMap((o, n) => (n === k || space.outdoor[n] ? [] : o.edges.map((e) => e.wall))));
    const touching = new Set(space.rooms.flatMap((o, n) => (n === k ? [] : o.edges.map((e) => e.wall))));
    const doc = l.rooms.find((f) => roomHas(r, f.anchor));
    const rest = l.rooms.filter((f) => f !== doc).map((f) => f.name);
    const base = c.finish.name.replace(/ \d+$/, '');
    const fresh = { ...structuredClone(c.finish), anchor: probe, name: rest.includes(c.finish.name) ? numbered(base, rest) : c.finish.name };
    l.rooms = [...l.rooms.filter((f) => f !== doc), fresh];
    for (const e of r.edges) {
      const w = l.walls[e.wall]!;
      const p = panelFor(c, e, go);
      if (p && !isOpen(w) && !c.outdoor) w[e.side] = structuredClone(p.wall[p.side]);
      // Windows never look from one room into the next.
      if (others.has(e.wall) && !c.outdoor) w.openings = w.openings.filter((o) => o.kind !== 'window');
    }
    for (const o of c.openings) {
      const u = wallUnder(l, go(o.at));
      if (!u || o.shared !== touching.has(u.id) && (o.shared || (o.opening.kind === 'window' && others.has(u.id)))) continue;
      const w = l.walls[u.id]!;
      if (isOpen(w) !== (o.opening.style === 'gap')) continue;
      const fit = fitOpening(l, w, u.along, o.opening.width);
      if (fit === null || Math.abs(fit + o.opening.width / 2 - u.along) > 0.35) continue;
      const d = unit(sub(l.nodes[w.b]!, l.nodes[w.a]!));
      const flip = dot(d, turn(o.along, angle)) < 0;
      const { id: _id, offset: _offset, ...spec } = structuredClone(o.opening);
      if (flip && spec.hinge) spec.hinge = spec.hinge === 'start' ? 'end' : 'start';
      if (flip && spec.swing) spec.swing = spec.swing === 'left' ? 'right' : 'left';
      addOpening(l, u.id, u.along, spec);
    }
    for (const [id, o] of Object.entries(c.objects)) {
      const p = go([o.position[0], o.position[2]]);
      l.objects[from === null || l.objects[id] ? uid('i') : id] = { ...structuredClone(o), position: [p[0], o.position[1], p[1]], rotation: wrap(o.rotation + angle) };
    }
    // A door that would now open onto a wardrobe gives way to a better one.
    for (const e of r.edges) if (touching.has(e.wall)) { const w = l.walls[e.wall]!; w.openings = w.openings.filter((o) => o.kind === 'window' || !shut(l, e.wall, o.offset, o.width, b.levels[i - 1] ?? null)); }
    // A door nudged along because its wall was cut there asks small things to step aside, or gives way too.
    for (const [id, d] of doorsOf(l)) {
      const old = doors.get(id);
      if (!old || touching.has(d.wall) && r.edges.some((e) => e.wall === d.wall) || dist(old.at, d.at) < 0.02) continue;
      const w = l.walls[d.wall]!;
      const o = w.openings.find((x) => x.id === id)!;
      const give: Id[] = [];
      if (shut(l, d.wall, o.offset, o.width, b.levels[i - 1] ?? null, give) || !give.every((g) => shove(l, space.rooms, g, b.levels[i - 1] ?? null))) w.openings = w.openings.filter((x) => x !== o);
    }
    for (const [n, x] of space.rooms.entries()) if (n !== k && x.edges.some((e) => r.edges.some((y) => y.wall === e.wall))) had.push(interiorPoint(x));
    return true;
  });
  if (!ok) return null;
  editLevel(b, i, (l) => { for (const p of [probe, ...had]) joinUp(l, p, i === 0, b.levels[i - 1] ?? null, p === probe); });
  // Closing up a porch turns lawn into a room, which gets plain finishes; the ones it came with go back on.
  const l = b.levels[i]!;
  const r = spaces(l).rooms[find(l)];
  const doc = r && l.rooms.find((f) => roomHas(r, f.anchor));
  if (r && doc && !c.outdoor) {
    const { anchor: _anchor, name, ...finish } = structuredClone(c.finish);
    const rest = l.rooms.filter((f) => f !== doc).map((f) => f.name);
    Object.assign(doc, finish, { name: rest.includes(name) ? numbered(name.replace(/ \d+$/, ''), rest) : name });
    for (const e of r.edges) { const w = l.walls[e.wall]!; const p = panelFor(c, e, go); if (p && !isOpen(w)) w[e.side] = structuredClone(p.wall[p.side]); }
  }
  return find(b.levels[i]!);
}
/** Every way through on a floor and where its middle stands. */
const doorsOf = (l: Level): Map<Id, { wall: Id; at: Vec2 }> => new Map(Object.entries(l.walls).flatMap(([wall, w]) => w.openings.filter((o) => o.kind !== 'window').map((o) => { const a = l.nodes[w.a]!; return [o.id, { wall, at: add(a, unit(sub(l.nodes[w.b]!, a)), o.offset + o.width / 2) }] as const; })));
const away = (p: Vec2, a: Vec2, b: Vec2) => { const d = sub(b, a); const t = Math.max(0, Math.min(1, dot(sub(p, a), d) / (dot(d, d) || 1))); return dist(p, add(a, d, t)); };
const panelFor = (c: Chunk, e: { from: Vec2; to: Vec2 }, go: (p: Vec2) => Vec2): Panel | null => {
  const mid: Vec2 = [(e.from[0] + e.to[0]) / 2, (e.from[1] + e.to[1]) / 2];
  let best: { p: Panel; off: number } | null = null;
  for (const p of c.panels) { const [a, b] = [go(p.a), go(p.b)]; if (Math.abs(cross(unit(sub(b, a)), unit(sub(e.to, e.from)))) > 0.05) continue; const off = away(mid, a, b); if (!best || off < best.off) best = { p, off }; }
  return best && best.off < 0.4 ? best.p : null;
};

/* ——— Doors that make themselves ——— */

const kind = (id: string) => [...(openings.doors as OpeningKind[]), ...(openings.windows as OpeningKind[])].find((d) => d.id === id)!;
/** Rooms that like to be open to each other. */
const OPEN = /^(Living|Family|Dining|Kitchen|Island|Hall|Entrance|Cozy|Room|Sunroom)/;
const PRIVATE = /^(Bath|Big bath|Closet|Laundry)/;

function specFor(l: Level, id: string, color?: string): Omit<Opening, 'id' | 'offset'> {
  const k = kind(id);
  const near = Object.values(l.walls).flatMap((w) => w.openings).find((o) => o.finishes.frame)?.finishes.frame;
  const frame: Finish = near ?? { material: 'trim-paint', color: '#efece4' };
  const leaf = color ?? k.leaf;
  return { kind: k.kind, style: k.style, width: k.width, height: Math.min(k.height, l.wallHeight - 0.12 - k.sill), sill: k.sill, finishes: { frame: { ...frame }, ...(leaf ? { leaf: { material: 'door-paint', color: leaf } } : {}) }, ...(k.grid ? { grid: [...k.grid] as [number, number] } : {}), ...(k.kind === 'door' ? { hinge: 'start' as const, swing: 'right' as const } : {}) };
}

/** Whether a way through here would open onto furniture or stairs. `give` collects small things that could step aside instead. */
function shut(l: Level, wall: Id, offset: number, width: number, below: Level | null, give?: Id[], big = false): boolean {
  const w = l.walls[wall]!;
  const d = unit(sub(l.nodes[w.b]!, l.nodes[w.a]!));
  const mid = add(l.nodes[w.a]!, d, offset + width / 2);
  const bare: Level = { ...l, objects: {}, stairs: {}, walls: { [wall]: { ...w, openings: [{ id: 'try', kind: 'door', style: 'panel', offset, width, height: 2.05, sill: 0, finishes: {} }] } } };
  for (const [id, o] of Object.entries(l.objects)) {
    const spec = ITEMS[o.item];
    if (!spec?.category || dist([o.position[0], o.position[2]], mid) > 3 || !/doorway/.test(blocked(bare, o.item, o) ?? '')) continue;
    if (give && (big ? !/^(kitchen-|range|fridge|toilet|bathtub|vanity|shower)/.test(o.item) : !spec.mount && Math.max(spec.size[0]!, spec.size[2]!) < 0.7)) give.push(id); else return true;
  }
  const flights = [...Object.values(l.stairs ?? {}), ...Object.values(below?.stairs ?? {})];
  return [0.45, -0.45].some((k) => { const p = add(mid, leftOf(d), k); return flights.some((s) => { const v = turn(sub(p, s.position), -s.rotation); return Math.abs(v[0]) < s.width / 2 + 0.3 && Math.abs(v[1]) < s.run / 2 + 0.3; }); });
}

/** Gives a room a way in when it has none: from a neighbor if it touches one, else from outside. */
export function joinUp(l: Level, p: Vec2, ground: boolean, below: Level | null, eager: boolean): boolean {
  const s = spaces(l);
  const k = s.rooms.findIndex((r) => roomHas(r, p));
  const r = s.rooms[k];
  if (!r) return false;
  const passable = (id: Id) => l.walls[id]!.openings.some((o) => o.sill < 0.1 && o.kind !== 'window');
  const roomsOn = new Map<Id, number>();
  s.rooms.forEach((o, n) => { if (n !== k) for (const e of o.edges) roomsOn.set(e.wall, n); });
  const mine = [...new Set(r.edges.map((e) => e.wall))];
  const name = (n: number) => l.rooms.find((f) => roomHas(s.rooms[n]!, f.anchor))?.name ?? '';
  const out = s.outdoor[k]!;
  // A room set down is meant to belong; one that merely lost a neighbor only needs some way in.
  const joined = mine.some((id) => passable(id) && (!eager || roomsOn.has(id)));
  if (joined) return false;
  interface Try { wall: Id; rank: number; spec: Omit<Opening, 'id' | 'offset'> }
  const tries: Try[] = [];
  for (const id of mine) {
    const n = roomsOn.get(id);
    const w = l.walls[id]!;
    if (n === undefined) {
      if (!ground || out || isOpen(w) || mine.some(passable)) continue;
      tries.push({ wall: id, rank: 20 - (r.edges.some((e) => e.wall === id && e.from[1] > r.center[1] && Math.abs(e.from[1] - e.to[1]) < 0.1) ? 3 : 0), spec: specFor(l, 'craftsman') });
      continue;
    }
    const both = OPEN.test(name(k)) && OPEN.test(name(n)) && !out && !s.outdoor[n];
    if (isOpen(w)) { if (ground || s.outdoor[n] === out) tries.push({ wall: id, rank: 12, spec: { kind: 'arch', style: 'gap', width: 1.1, height: 2.1, sill: 0, finishes: {} } }); continue; }
    const garden = out !== s.outdoor[n];
    tries.push({ wall: id, rank: garden ? (out ? 0 : 10) : PRIVATE.test(name(n)) ? 8 : /^Bed|^Master|^Kid|^Guest/.test(name(n)) ? 4 : 0, spec: specFor(l, garden ? 'french' : both ? 'opening' : 'panel') });
    if (garden) tries.push({ wall: id, rank: 11, spec: specFor(l, 'glass') });
    if (both) tries.push({ wall: id, rank: 6, spec: specFor(l, 'panel') });
  }
  tries.sort((a, b) => a.rank - b.rank || project(l, l.walls[b.wall]!, p).length - project(l, l.walls[a.wall]!, p).length);
  // First where nothing has to give way, then where a window does, then where a plant or a lamp can step aside, last where a sofa can slide along.
  // All of that is tried toward the neighbors before any door to the outside.
  for (const far of [false, true]) for (const pass of [0, 1, 2, 3]) for (const t of tries) {
    if (roomsOn.has(t.wall) === far) continue;
    const w = l.walls[t.wall]!;
    const len = dist(l.nodes[w.a]!, l.nodes[w.b]!);
    for (let by = 0; by < len / 2; by += 0.1) for (const at of by ? [len / 2 + by, len / 2 - by] : [len / 2]) {
      const off = fitOpening(l, pass ? { ...w, openings: w.openings.filter((o) => o.kind !== 'window') } : w, at, t.spec.width);
      const give: Id[] = [];
      if (off === null || Math.abs(off + t.spec.width / 2 - at) > 0.01 || shut(l, t.wall, off, t.spec.width, below, pass > 1 ? give : undefined, pass === 3)) continue;
      const kept = structuredClone(w.openings);
      const stood = Object.entries(l.objects).map(([g, o]) => [g, [...o.position] as PlacedObject['position']] as const);
      const id = addOpening(l, t.wall, at, t.spec);
      if (!id) continue;
      if (give.every((g) => (pass === 3 && slide(l, s.rooms, g, below)) || (small(l.objects[g]!) && shove(l, s.rooms, g, below)))) return true;
      l.walls[t.wall]!.openings = kept;
      for (const [g, was] of stood) l.objects[g]!.position = was;
    }
  }
  return false;
}
const small = (o: PlacedObject) => { const s = ITEMS[o.item]!; return !s.mount && Math.max(s.size[0], s.size[2]) < 0.7; };
/** Slides a big piece sideways along its wall, together with what stands on it and hangs above it. */
function slide(l: Level, rooms: DetectedRoom[], id: Id, below: Level | null): boolean {
  const o = l.objects[id]!;
  if (!blocked(l, o.item, o, id, below)) return true;
  const x = turn([1, 0], o.rotation);
  const rel = (q: PlacedObject): Vec2 => { const v: Vec2 = [q.position[0] - o.position[0], q.position[2] - o.position[2]]; return [dot(v, x), Math.abs(cross(x, v))]; };
  const wide = ITEMS[o.item]!.size[0] / 2;
  const mounted = (q: PlacedObject) => ITEMS[q.item]?.mount === 'wall';
  const mates = Object.entries(l.objects).filter(([k, q]) => {
    if (k === id || Math.cos(q.rotation - o.rotation) < 0.99 || mounted(q) === mounted(o) || !(mounted(q) || ITEMS[q.item]?.back)) return false;
    const [a, b] = rel(q);
    return b < 0.6 && Math.abs(a) < Math.max(wide, ITEMS[q.item]!.size[0] / 2) * 0.6;
  }).map(([k]) => k);
  const all = [...new Set([id, ...mates])];
  const home = rooms.find((r) => roomHas(r, [o.position[0], o.position[2]]));
  const others: Level = { ...l, objects: Object.fromEntries(Object.entries(l.objects).filter(([k]) => !all.includes(k))) };
  for (let r = 0.1; home && r < 2; r += 0.1) for (const by of [r, -r]) {
    const to = (k: Id): PlacedObject['position'] => { const p = l.objects[k]!.position; return [round(p[0] + x[0] * by), p[1], round(p[2] + x[1] * by)]; };
    if (!all.every((k) => { const p = to(k); return roomHas(home, [p[0], p[2]]) && !blocked(others, l.objects[k]!.item, { position: p, rotation: l.objects[k]!.rotation }, k, below); })) continue;
    for (const k of all) carry(l, k, { position: to(k), rotation: l.objects[k]!.rotation });
    return true;
  }
  return false;
}
/** Moves a small thing to the nearest free spot of its room. */
function shove(l: Level, rooms: DetectedRoom[], id: Id, below: Level | null): boolean {
  const o = l.objects[id]!;
  const at: Vec2 = [o.position[0], o.position[2]];
  const home = rooms.find((r) => roomHas(r, at));
  for (let r = 0.1; home && r < 3; r += 0.1) for (let k = 0; k < 16; k++) {
    const p = add(at, [Math.cos((k * Math.PI) / 8), Math.sin((k * Math.PI) / 8)], r);
    const to: PlacedObject['position'] = [round(p[0]), o.position[1], round(p[1])];
    if (!roomHas(home, p) || blocked(l, o.item, { position: to, rotation: o.rotation }, id, below)) continue;
    carry(l, id, { position: to, rotation: o.rotation });
    return true;
  }
  return false;
}

/* ——— Ready-made rooms ——— */

const scratch = (height: number): Building => ({ id: 'b', name: '', style: '', origin: [0, 0.45, 0], rotation: 0, roofs: [], foundation: { material: 'stone' }, levels: [{ id: 'l', elevation: 0, wallHeight: height, slabThickness: 0.3, nodes: {}, walls: {}, rooms: [], objects: {} }] });
function frameOf(b: Building, p: Preset): void {
  const [w, d] = p.size;
  editLevel(b, 0, (l) => addRoom(l, [-w / 2, -d / 2], [w / 2, d / 2]));
  if (p.edge) for (const at of [[0, -d / 2], [0, d / 2], [-w / 2, 0], [w / 2, 0]] as Vec2[]) editLevel(b, 0, (l) => { setWall(l, wallUnder(l, at)!.id, p.edge!, true); });
  editLevel(b, 0, (l) => {
    if (p.edge) for (const x of Object.values(l.walls)) x.openings = [];
    for (const [side, id, off] of p.windows) {
      const f = FACE[side];
      const u = wallUnder(l, f.n[1] ? [off, (-f.n[1] * d) / 2] : [(-f.n[0] * w) / 2, off])!;
      const { hinge: _h, swing: _s, ...spec } = specFor(l, id);
      addOpening(l, u.id, u.along, spec);
    }
    const r = l.rooms[0]!;
    if (p.floor) r.floor = { ...p.floor };
    if (p.sky) r.sky = true;
  });
}
/** A ready-made room to carry, for a floor with ceilings this high. */
export function chunkOf(p: Preset, height: number, look: string | null = null): Chunk {
  const b = scratch(height);
  frameOf(b, p);
  editLevel(b, 0, (l) => {
    l.objects = layOut(l, spaces(l).rooms[0]!, p, 0, null).objects;
    l.rooms[0]!.name = p.as ?? p.name;
    const s = styleOf(look ?? p.style);
    if (s) restyle(l, 0, s);
  });
  return lift(b.levels[0]!, 0) as Chunk;
}
export { dressIn };
