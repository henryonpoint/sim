import { follow } from './furnish';
import { tidyOpenings } from '../model/openings';
import type { Building, Finish, Id, Level, Opening, RoomFinish, Vec2, Wall } from '../model/types';
import { contains, detectRooms, interiorPoint, signedArea, type DetectedRoom } from '../model/rooms';
import { add, cross, dist, dot, leftOf, sub, unit } from '../model/walls';

/**
 * Edits to one floor plan. Each changes the level it is given; the history
 * works out what changed. Nothing here knows about the screen or three.js.
 */
export const EXTERIOR = 0.165;
export const INTERIOR = 0.115;
/** Points closer than this are the same point. */
const SAME = 0.02;
const MIN_WALL = 0.1;

let counter = 0;
export const uid = (prefix: string): Id => `${prefix}${Date.now().toString(36)}${(counter++).toString(36)}`;

export const PAINT: Finish = { material: 'paint', color: '#f1ede4' };
const SIDING: Finish = { material: 'siding', color: '#a3b5a6' };
export const TRIM: Finish = { material: 'trim-paint', color: '#efece4' };

export const newWall = (a: Id, b: Id): Wall => ({ a, b, thickness: EXTERIOR, type: 'exterior', left: { ...SIDING }, right: { ...PAINT }, openings: [] });

const wallsAt = (l: Level, node: Id): Id[] => Object.entries(l.walls).filter(([, w]) => w.a === node || w.b === node).map(([id]) => id);
const between = (l: Level, a: Id, b: Id) => Object.keys(l.walls).find((id) => { const w = l.walls[id]!; return (w.a === a && w.b === b) || (w.a === b && w.b === a); });

export function wallLength(l: Level, w: Wall): number {
  return dist(l.nodes[w.a]!, l.nodes[w.b]!);
}

/** Where a point falls along a wall's center line: distance from its start, and how far off the line it is. */
export function project(l: Level, w: Wall, p: Vec2): { along: number; off: number; length: number } {
  const a = l.nodes[w.a]!;
  const b = l.nodes[w.b]!;
  const d = unit(sub(b, a));
  const length = dist(a, b);
  const along = dot(sub(p, a), d);
  const c = Math.max(0, Math.min(length, along));
  return { along, off: dist(p, add(a, d, c)), length };
}

function splitWall(l: Level, id: Id, at: Vec2): Id {
  const w = l.walls[id]!;
  const n = uid('n');
  const { along } = project(l, w, at);
  l.nodes[n] = at;
  const second: Wall = { ...structuredClone(w), a: n, openings: [] };
  const first: Opening[] = [];
  const total = wallLength(l, { ...w });
  for (const o of w.openings) {
    const mid = o.offset + o.width / 2;
    const near = mid < along;
    const room = near ? along : total - along;
    // A window narrows to stay on its side of the new wall; anything else that no longer fits goes.
    const width = o.kind === 'window' ? Math.min(o.width, room - 0.2) : o.width;
    if (width > room - 0.05 || width < 0.4) continue;
    const start = near ? o.offset : o.offset - along;
    const kept = { ...o, width, offset: Math.max(0.025, Math.min(room - width - 0.025, start)) };
    (near ? first : second.openings).push(kept);
  }
  const end = w.b;
  w.b = n;
  w.openings = first;
  l.walls[uid('w')] = { ...second, b: end };
  return n;
}

/** The node at a point: an existing one, a new one splitting a wall, or a new free one. */
function nodeAt(l: Level, p: Vec2): Id {
  for (const [id, n] of Object.entries(l.nodes)) if (dist(n, p) < SAME) return id;
  for (const [id, w] of Object.entries(l.walls)) {
    const { along, off, length } = project(l, w, p);
    if (off < SAME && along > SAME && along < length - SAME) return splitWall(l, id, p);
  }
  const id = uid('n');
  l.nodes[id] = [...p];
  return id;
}

/** Draws a wall. Joins what it touches, and splits what it crosses. */
export function addWall(l: Level, p: Vec2, q: Vec2, template?: Partial<Wall>): boolean {
  if (dist(p, q) < MIN_WALL) return false;
  const start = nodeAt(l, p);
  const end = nodeAt(l, q);
  if (start === end) return false;
  const a = l.nodes[start]!;
  const b = l.nodes[end]!;
  const d = sub(b, a);
  for (const [id, w] of Object.entries({ ...l.walls })) {
    if ([w.a, w.b].some((n) => n === start || n === end)) continue;
    const c = l.nodes[w.a]!;
    const e = sub(l.nodes[w.b]!, c);
    const den = cross(d, e);
    if (Math.abs(den) < 1e-9) continue;
    const t = cross(sub(c, a), e) / den;
    const u = cross(sub(c, a), d) / den;
    const eps = SAME / Math.hypot(...e);
    if (t > 1e-6 && t < 1 - 1e-6 && u > eps && u < 1 - eps) splitWall(l, id, add(a, d, t));
  }
  const len = dist(a, b);
  const dir = unit(d);
  const stops = Object.entries(l.nodes)
    .map(([id, n]) => ({ id, t: dot(sub(n, a), dir), off: Math.abs(cross(sub(n, a), dir)) }))
    .filter((s) => s.id === start || s.id === end || (s.off < SAME && s.t > SAME && s.t < len - SAME))
    .sort((s, r) => s.t - r.t);
  for (let i = 1; i < stops.length; i++) {
    const [m, n] = [stops[i - 1]!.id, stops[i]!.id];
    if (!between(l, m, n)) l.walls[uid('w')] = { ...newWall(m, n), ...structuredClone(template ?? {}) };
  }
  return true;
}

export function addRoom(l: Level, p: Vec2, q: Vec2): boolean {
  const [x0, x1] = [Math.min(p[0], q[0]), Math.max(p[0], q[0])];
  const [y0, y1] = [Math.min(p[1], q[1]), Math.max(p[1], q[1])];
  if (x1 - x0 < 0.6 || y1 - y0 < 0.6) return false;
  const c: Vec2[] = [[x0, y0], [x1, y0], [x1, y1], [x0, y1]];
  c.forEach((a, i) => addWall(l, a, c[(i + 1) % 4]!));
  return true;
}

function prune(l: Level): void {
  const used = new Set(Object.values(l.walls).flatMap((w) => [w.a, w.b]));
  for (const id of Object.keys(l.nodes)) if (!used.has(id)) delete l.nodes[id];
}

/** Two walls in one straight line with nothing meeting them become one wall again. */
function mergeStraight(l: Level): void {
  for (const node of Object.keys(l.nodes)) {
    const at = wallsAt(l, node);
    if (at.length !== 2) continue;
    const [i, j] = at as [Id, Id];
    const p = l.walls[i]!;
    const q = l.walls[j]!;
    if (p.thickness !== q.thickness || p.type !== q.type || p.height !== q.height) continue;
    const far = (w: Wall) => (w.a === node ? w.b : w.a);
    if (far(p) === far(q)) continue;
    const c = l.nodes[node]!;
    const dp = unit(sub(l.nodes[far(p)]!, c));
    const dq = unit(sub(l.nodes[far(q)]!, c));
    if (Math.abs(cross(dp, dq)) > 1e-4 || dot(dp, dq) > 0) continue;
    // Express both walls running from p's far end to q's far end.
    const run = (w: Wall, forward: boolean): Wall => {
      if (forward) return w;
      const len = wallLength(l, w);
      return { ...w, a: w.b, b: w.a, left: w.right, right: w.left, openings: w.openings.map((o) => ({ ...o, offset: len - o.offset - o.width, ...(o.hinge ? { hinge: o.hinge === 'start' ? 'end' as const : 'start' as const } : {}) })) };
    };
    const P = run(p, p.b === node);
    const Q = run(q, q.a === node);
    if (JSON.stringify([P.left, P.right]) !== JSON.stringify([Q.left, Q.right])) continue;
    const len = wallLength(l, P);
    l.walls[i] = { ...P, b: Q.b, openings: [...P.openings, ...Q.openings.map((o) => ({ ...o, offset: o.offset + len }))] };
    delete l.walls[j];
    delete l.nodes[node];
  }
}

export function removeWall(l: Level, id: Id): void {
  delete l.walls[id];
  prune(l);
  mergeStraight(l);
}

/** Runs a change to node positions, then puts every opening back where it stood in the world. */
function keepOpenings(l: Level, fn: () => void): void {
  const centers = new Map<Opening, Vec2>();
  for (const w of Object.values(l.walls)) {
    const a = l.nodes[w.a]!;
    const d = unit(sub(l.nodes[w.b]!, a));
    for (const o of w.openings) centers.set(o, add(a, d, o.offset + o.width / 2));
  }
  fn();
  for (const w of Object.values(l.walls)) {
    const len = wallLength(l, w);
    w.openings = w.openings.filter((o) => {
      if (o.width > len - 0.05) return false;
      const { along } = project(l, w, centers.get(o)!);
      o.offset = Math.max(0.025, Math.min(len - o.width - 0.025, along - o.width / 2));
      return true;
    });
    w.openings.sort((p, q) => p.offset - q.offset);
    w.openings = w.openings.filter((o, i) => i === 0 || w.openings[i - 1]!.offset + w.openings[i - 1]!.width <= o.offset + 1e-6);
  }
}

/** Joins nodes that landed on each other and drops walls that shrank to nothing. */
function weld(l: Level): void {
  const ids = Object.keys(l.nodes);
  for (const a of ids) for (const b of ids) {
    if (a >= b || !l.nodes[a] || !l.nodes[b] || dist(l.nodes[a]!, l.nodes[b]!) > SAME) continue;
    for (const w of Object.values(l.walls)) { if (w.a === b) w.a = a; if (w.b === b) w.b = a; }
    delete l.nodes[b];
  }
  // Walls that now touch or cross are cut there, so rooms on both sides stay closed.
  const cut = (id: Id, n: Id, p: Vec2) => {
    const m = splitWall(l, id, [...p]);
    if (m === n) return;
    for (const v of Object.values(l.walls)) { if (v.a === m) v.a = n; if (v.b === m) v.b = n; }
    delete l.nodes[m];
  };
  for (const n of Object.keys(l.nodes)) for (const [id, w] of Object.entries(l.walls)) {
    if (w.a === n || w.b === n) continue;
    const p = l.nodes[n]!;
    const { along, off, length } = project(l, w, p);
    if (off < SAME && along > SAME && along < length - SAME) cut(id, n, p);
  }
  const queue = Object.keys(l.walls);
  for (let k = 0; k < queue.length && queue.length < 4000; k++) for (const other of Object.keys(l.walls)) {
    const [v, w] = [l.walls[queue[k]!]!, l.walls[other]!];
    if ([w.a, w.b].some((n) => n === v.a || n === v.b)) continue;
    const [a, c] = [l.nodes[v.a]!, l.nodes[w.a]!];
    const [d, e] = [sub(l.nodes[v.b]!, a), sub(l.nodes[w.b]!, c)];
    const den = cross(d, e);
    if (Math.abs(den) < 1e-9) continue;
    const t = cross(sub(c, a), e) / den;
    const u = cross(sub(c, a), d) / den;
    if (t <= 1e-6 || t >= 1 - 1e-6 || u <= 1e-6 || u >= 1 - 1e-6) continue;
    const at = add(a, d, t);
    const known = new Set(Object.keys(l.walls));
    const n = splitWall(l, other, at);
    cut(queue[k]!, n, at);
    queue.push(...Object.keys(l.walls).filter((x) => !known.has(x)));
  }
  const seen = new Map<string, Id>();
  for (const [id, w] of Object.entries(l.walls)) {
    const key = [w.a, w.b].sort().join();
    const twin = seen.get(key);
    if (w.a !== w.b && !twin) { seen.set(key, id); continue; }
    // Of two walls in one place, the one with doors and windows stays.
    if (twin && w.openings.length > l.walls[twin]!.openings.length) { delete l.walls[twin]; seen.set(key, id); } else delete l.walls[id];
  }
}

export function moveNode(l: Level, id: Id, to: Vec2): boolean {
  if (!l.nodes[id]) return false;
  keepOpenings(l, () => { l.nodes[id] = [...to]; });
  weld(l);
  prune(l);
  return true;
}

/** Slides a wall sideways. Walls that meet it stretch; walls in line with it stay, joined by a short return. */
export function moveWall(l: Level, id: Id, by: number): boolean {
  const w = l.walls[id];
  if (!w || Math.abs(by) < 1e-6) return false;
  const a = l.nodes[w.a]!;
  const d = unit(sub(l.nodes[w.b]!, a));
  const n = leftOf(d);
  keepOpenings(l, () => {
    for (const end of ['a', 'b'] as const) {
      const node = w[end];
      const inline = wallsAt(l, node).filter((o) => o !== id).some((o) => {
        const v = l.walls[o]!;
        return Math.abs(cross(unit(sub(l.nodes[v.b]!, l.nodes[v.a]!)), d)) < 0.05;
      });
      const to = add(l.nodes[node]!, n, by);
      if (inline) {
        const fresh = uid('n');
        l.nodes[fresh] = to;
        w[end] = fresh;
        l.walls[uid('w')] = { ...structuredClone(w), a: node, b: fresh, openings: [] };
      } else l.nodes[node] = to;
    }
  });
  weld(l);
  prune(l);
  return true;
}

/** How far apart two rooms' walls may stand and still be meant as one. */
export const GAP = 0.8;

/**
 * Two rooms drawn a little apart have a wall each. Before a door joins them the
 * far room is stretched to share this wall, so the door leads somewhere.
 */
export function joinAcross(l: Level, id: Id, at: Vec2, half = 0.4): boolean {
  const w = l.walls[id];
  if (!w) return false;
  const a = l.nodes[w.a]!;
  const d = unit(sub(l.nodes[w.b]!, a));
  const n = leftOf(d);
  const rooms = detectRooms(l);
  const inRoom = (p: Vec2) => rooms.some((r) => contains(r.polygon, p));
  const here = dot(sub(at, a), d);
  const spot = add(a, d, here);
  let best: { id: Id; by: number; far: number } | null = null;
  for (const [other, v] of Object.entries(l.walls)) {
    if (other === id) continue;
    const [p, q] = [l.nodes[v.a]!, l.nodes[v.b]!];
    const e = unit(sub(q, p));
    if (Math.abs(cross(d, e)) > 0.02) continue;
    const s = dot(sub(p, a), n);
    if (Math.abs(s) < SAME || Math.abs(s) > GAP) continue;
    const [t0, t1] = [dot(sub(p, a), d), dot(sub(q, a), d)].sort((x, y) => x - y) as [number, number];
    if (here - half < t0 || here + half > t1) continue;
    const k = Math.sign(s);
    if (inRoom(add(spot, n, s / 2)) || !inRoom(add(spot, n, s + 0.12 * k)) || !inRoom(add(spot, n, -0.12 * k))) continue;
    if (!best || Math.abs(s) < best.far) best = { id: other, by: -s * Math.sign(dot(leftOf(e), n)), far: Math.abs(s) };
  }
  if (!best) return false;
  l.walls[best.id]!.openings = [];
  return moveWall(l, best.id, best.by);
}

/** The wall standing at a point, and how far along it the point is. */
export function wallUnder(l: Level, p: Vec2): { id: Id; along: number } | null {
  let best: { id: Id; along: number; off: number } | null = null;
  for (const [id, w] of Object.entries(l.walls)) {
    const { along, off } = project(l, w, p);
    if (off < 0.05 && (!best || off < best.off)) best = { id, along, off };
  }
  return best;
}

/** Joins rooms whose door opens onto a sliver of space instead of the room beyond. Returns whether anything moved. */
export function joinDoors(b: Building): boolean {
  let any = false;
  b.levels.forEach((level, i) => {
    const spots = Object.values(level.walls).flatMap((w) => { const a = level.nodes[w.a]!; const d = unit(sub(level.nodes[w.b]!, a)); return w.openings.filter((o) => o.sill < 0.1).map((o) => add(a, d, o.offset + o.width / 2)); });
    for (const p of spots) {
      const at = wallUnder(level, p);
      const probe = structuredClone(level);
      if (!at || !joinAcross(probe, at.id, p)) continue;
      if (editLevel(b, i, (l) => joinAcross(l, at.id, p))) { any = true; level = b.levels[i]!; }
    }
  });
  return any;
}

/** Pulls a new room's sides onto walls they nearly touch, so neighbors share one wall. */
export function nestle(l: Level, p: Vec2, q: Vec2, reach = 0.45): [Vec2, Vec2] {
  const out: [Vec2, Vec2] = [[...p], [...q]];
  for (const k of [0, 1] as const) for (const c of out) {
    let best = reach;
    let to = c[k];
    const [lo, hi] = [Math.min(p[1 - k]!, q[1 - k]!), Math.max(p[1 - k]!, q[1 - k]!)];
    for (const w of Object.values(l.walls)) {
      const [a, b] = [l.nodes[w.a]!, l.nodes[w.b]!];
      if (Math.abs(a[k] - b[k]) > SAME) continue;
      if (Math.max(a[1 - k]!, b[1 - k]!) < lo - 0.5 || Math.min(a[1 - k]!, b[1 - k]!) > hi + 0.5) continue;
      const far = Math.abs(a[k] - c[k]);
      if (far < best) { best = far; to = a[k]; }
    }
    c[k] = to;
  }
  return out;
}

/** Nearest free spot for an opening of this width, or null when the wall has none. */
export function fitOpening(l: Level, w: Wall, center: number, width: number, ignore?: Id): number | null {
  const len = wallLength(l, w);
  const edge = 0.08;
  const others = w.openings.filter((o) => o.id !== ignore).sort((p, q) => p.offset - q.offset);
  const gaps: [number, number][] = [];
  let from = edge;
  for (const o of others) { gaps.push([from, o.offset - 0.06]); from = o.offset + o.width + 0.06; }
  gaps.push([from, len - edge]);
  let best: number | null = null;
  for (const [a, b] of gaps) {
    if (b - a < width - 1e-9) continue;
    const at = Math.max(a, Math.min(b - width, center - width / 2));
    if (best === null || Math.abs(at + width / 2 - center) < Math.abs(best + width / 2 - center)) best = at;
  }
  return best;
}

export function addOpening(l: Level, wallId: Id, center: number, o: Omit<Opening, 'id' | 'offset'>): Id | null {
  const w = l.walls[wallId];
  if (!w) return null;
  // A door put where windows are replaces them.
  const windows = o.kind === 'window' ? [] : w.openings.filter((x) => x.kind === 'window' && x.offset < center + o.width / 2 + 0.05 && x.offset + x.width > center - o.width / 2 - 0.05);
  const offset = fitOpening(l, { ...w, openings: w.openings.filter((x) => !windows.includes(x)) }, center, o.width);
  if (offset === null || o.sill + o.height > (w.height ?? l.wallHeight) - 0.05) return null;
  w.openings = w.openings.filter((x) => !windows.includes(x));
  const id = uid('o');
  w.openings.push({ ...structuredClone(o), id, offset });
  w.openings.sort((p, q) => p.offset - q.offset);
  return id;
}

export function findOpening(l: Level, id: Id): { wall: Id; opening: Opening } | null {
  for (const [wall, w] of Object.entries(l.walls)) {
    const opening = w.openings.find((o) => o.id === id);
    if (opening) return { wall, opening };
  }
  return null;
}

const common = (list: Finish[]): Finish | undefined => {
  const n = new Map<string, number>();
  for (const f of list) { const k = JSON.stringify(f); n.set(k, (n.get(k) ?? 0) + 1); }
  const top = [...n].sort((p, q) => q[1] - p[1])[0];
  return top && (JSON.parse(top[0]) as Finish);
};

export const BATH_PAINT: Finish = { material: 'paint', color: '#a9c1c0' };
export const BATH_FLOOR: Finish = { material: 'hex-tile', color: '#eeebe3' };

export const roomFinish = (name = 'Room'): Omit<RoomFinish, 'anchor'> => ({
  name, floor: { material: 'oak-floor' }, ceiling: { material: 'paint', color: '#f5f3ee' }, baseboard: { ...TRIM }, crown: { ...TRIM },
});

/**
 * Keeps the plan sensible after any change: every room has a floor and a name,
 * walls that became inside or outside get a fitting finish and thickness.
 */
export function heal(l: Level, before: Level, building: Building): void {
  tidyOpenings(l);
  const rooms = detectRooms(l);
  const old = detectRooms(before);
  const oldFinish = (r: DetectedRoom) => before.rooms.find((f) => contains(r.polygon, f.anchor));
  const taken = new Set<RoomFinish>();
  const next: RoomFinish[] = [];
  const byAnchor = rooms.map((r) => l.rooms.find((f) => contains(r.polygon, f.anchor)));
  rooms.forEach((r, i) => {
    let f = byAnchor[i];
    let fresh = false;
    if (!f || taken.has(f)) {
      // Same walls as a room we knew, or carved out of one.
      const keys = new Set(r.edges.map((e) => e.wall + e.side));
      const host = [...old].map((o) => ({ o, n: o.edges.filter((e) => keys.has(e.wall + e.side)).length })).sort((p, q) => q.n - p.n)[0];
      const p = interiorPoint(r);
      const from = host && host.n > 1 ? host.o : old.find((o) => contains(o.polygon, p));
      f = from && oldFinish(from);
      fresh = !f || taken.has(f) || byAnchor.includes(l.rooms.find((x) => x.anchor[0] === f!.anchor[0] && x.anchor[1] === f!.anchor[1]));
    }
    if (f) taken.add(f);
    const base = f ? structuredClone(f) : { ...roomFinish(), anchor: [0, 0] as Vec2 };
    if (fresh) base.name = nameFor(r, [...next, ...l.rooms].map((x) => x.name));
    if (fresh && /^Bathroom/.test(base.name)) base.floor = { ...BATH_FLOOR };
    next.push({ ...base, anchor: interiorPoint(r) });
  });
  l.rooms = next;

  type Side = 'left' | 'right';
  const sides = ['left', 'right'] as const;
  const inside = new Map<string, DetectedRoom>();
  for (const r of rooms) for (const e of [...r.edges, ...r.holeEdges.flat()]) inside.set(e.wall + e.side, r);
  const wasInside = new Set(old.flatMap((r) => [...r.edges, ...r.holeEdges.flat()]).map((e) => e.wall + e.side));
  /** Whether this side was indoors before the edit; undefined for walls that were not there. */
  const past = (id: Id, w: Wall, s: Side): boolean | undefined => {
    if (before.walls[id]) return wasInside.has(id + s);
    // Half of a wall that was cut in two.
    const [a, c] = [l.nodes[w.a]!, l.nodes[w.b]!];
    const mid: Vec2 = [(a[0] + c[0]) / 2, (a[1] + c[1]) / 2];
    for (const [k, v] of Object.entries(before.walls)) {
      const d = unit(sub(before.nodes[v.b]!, before.nodes[v.a]!));
      const turn = dot(d, unit(sub(c, a)));
      const at = project(before, v, mid);
      if (at.off < 0.02 && at.along > 0 && at.along < at.length && Math.abs(turn) > 0.999) return wasInside.has(k + (turn > 0 ? s : s === 'left' ? 'right' : 'left'));
    }
    return undefined;
  };
  const all = Object.entries(l.walls).flatMap(([id, w]) => sides.map((s) => ({ id, w, s, now: inside.has(id + s), was: past(id, w, s) })));
  const outsideOf = (x: Level) => { const i = new Set(detectRooms(x).flatMap((r) => [...r.edges, ...r.holeEdges.flat()]).map((e) => e.wall + e.side)); return i.size ? Object.entries(x.walls).flatMap(([id, w]) => sides.filter((s) => !i.has(id + s)).map((s) => w[s])) : []; };
  const outer = common(all.filter((x) => !x.now && x.was === false && old.length).map((x) => x.w[x.s])) ?? common(building.levels.filter((x) => x !== l).flatMap(outsideOf)) ?? SIDING;
  const kept = new Map(all.filter((x) => x.now && x.was).map((x) => [x.id + x.s, structuredClone(x.w[x.s])]));
  for (const { id, w, s, now, was } of all) {
    // A side keeps its finish until it changes from indoors to outdoors or back.
    if (now === was) continue;
    if (now) w[s] = structuredClone(common(inside.get(id + s)!.edges.flatMap((e) => kept.get(e.wall + e.side) ?? [])) ?? PAINT);
    else w[s] = structuredClone(outer);
  }
  for (const [id, w] of Object.entries(l.walls)) {
    const both = inside.has(id + 'left') && inside.has(id + 'right');
    if (w.type === 'exterior' && both) { w.type = 'interior'; if (w.thickness === EXTERIOR || w.thickness > 0.16) w.thickness = INTERIOR; }
    else if (w.type === 'interior' && !both && rooms.length) { w.type = 'exterior'; if (w.thickness === INTERIOR) w.thickness = EXTERIOR; }
  }
}

function nameFor(r: DetectedRoom, used: string[]): string {
  const a = Math.abs(signedArea(r.polygon));
  // Every home has one of each big room before it has two of any.
  const base = a < 2.2 ? 'Closet' : a < 6 ? 'Bathroom' : a < 18 ? 'Bedroom' : ['Living room', 'Dining room', 'Family room'].find((n) => !used.includes(n)) ?? 'Room';
  if (!used.includes(base)) return base;
  for (let i = 2; ; i++) if (!used.includes(`${base} ${i}`)) return `${base} ${i}`;
}

/** Adds a floor on top with the same outside walls as the one below. */
export function addLevel(b: Building, copyWalls = true): Level {
  const top = b.levels[b.levels.length - 1]!;
  const l: Level = {
    id: uid('level'), elevation: top.elevation + top.wallHeight + top.slabThickness, wallHeight: top.wallHeight, slabThickness: top.slabThickness,
    nodes: {}, walls: {}, rooms: [], objects: {},
  };
  if (copyWalls) {
    const inside = new Set(detectRooms(top).flatMap((r) => r.edges).map((e) => e.wall + e.side));
    for (const [id, w] of Object.entries(top.walls)) {
      if (inside.has(id + 'left') === inside.has(id + 'right')) continue;
      l.nodes[w.a] = [...top.nodes[w.a]!];
      l.nodes[w.b] = [...top.nodes[w.b]!];
      l.walls[id] = { ...structuredClone(w), openings: structuredClone(w.openings).filter((o) => o.kind === 'window').map((o) => ({ ...o, id: uid('o') })) };
    }
  }
  b.levels.push(l);
  mergeStraight(l);
  heal(l, structuredClone(l), b);
  return l;
}

/** Restacks floors after one changes height or goes away. */
export function restack(b: Building, ground = b.levels[0]?.elevation ?? 0): void {
  let y = ground;
  for (const l of b.levels) { l.elevation = y; y += l.wallHeight + l.slabThickness; }
}

/** Runs an edit on one floor and tidies up after it. */
export function editLevel(b: Building, index: number, fn: (l: Level) => void | boolean): boolean {
  const l = b.levels[index];
  if (!l) return false;
  const before = structuredClone(l);
  if (fn(l) === false) return false;
  heal(l, before, b);
  follow(before, l, index === 0 ? -(b.origin[1] + l.elevation) : null);
  return true;
}
