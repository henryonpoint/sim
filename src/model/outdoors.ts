import type { Id, Level, RoomFinish, Vec2, Wall, WallType } from './types';
import { detectRooms, footprints, roomHas, signedArea, type DetectedRoom } from './rooms';
import { outlineWalls, type WallOutline } from './walls';

/**
 * Porches, terraces, balconies and loggias. They are ordinary rooms whose
 * edge you can see and walk through, so they are drawn, moved and joined with
 * the same tools as any other room.
 */
const OPEN: ReadonlySet<WallType> = new Set<WallType>(['columns', 'arches', 'railing', 'half', 'open']);
/** Wall kinds that let air through. */
export const isOpen = (w: Pick<Wall, 'type'>): boolean => OPEN.has(w.type);

/** What each kind of wall can be made as. The first is what it starts with. */
export const WALL_STYLES: Partial<Record<WallType, { id: string; name: string }[]>> = {
  columns: [{ id: 'round', name: 'Round' }, { id: 'square', name: 'Square' }, { id: 'slim', name: 'Slim steel' }],
  arches: [{ id: 'pier', name: 'Square piers' }, { id: 'round', name: 'Round columns' }],
  railing: [{ id: 'stone', name: 'Stone balusters' }, { id: 'iron', name: 'Thin iron' }, { id: 'glass', name: 'Glass' }, { id: 'wood', name: 'Painted wood' }],
};
export const HALF = 0.95;

const edgesOf = (r: DetectedRoom) => [...r.edges, ...r.holeEdges.flat()];

export interface Spaces {
  rooms: DetectedRoom[];
  /** Same order as `rooms`. */
  outdoor: boolean[];
  /** Wall sides that face an indoor room. */
  inside: Set<string>;
  /** Wall sides with any floor beside them, indoors or out. */
  floored: Set<string>;
}

/** Sorts rooms into indoors and outdoors: outdoors is wherever open edges let the outside in. */
export function spaces(level: Pick<Level, 'nodes' | 'walls'>, outlines: Record<Id, WallOutline> = outlineWalls(level), rooms = detectRooms(level, outlines)): Spaces {
  const at = new Map<string, number>();
  rooms.forEach((r, i) => { for (const e of edgesOf(r)) at.set(e.wall + e.side, i); });
  const outdoor = rooms.map(() => false);
  const queue = [-1];
  const doors = Object.entries(level.walls).filter(([, w]) => isOpen(w)).map(([id]) => [at.get(`${id}left`) ?? -1, at.get(`${id}right`) ?? -1] as const);
  while (queue.length) {
    const from = queue.pop()!;
    for (const [a, b] of doors) for (const [p, q] of [[a, b], [b, a]] as const) if (p === from && q >= 0 && !outdoor[q]) { outdoor[q] = true; queue.push(q); }
  }
  const inside = new Set<string>();
  rooms.forEach((r, i) => { if (!outdoor[i]) for (const e of edgesOf(r)) inside.add(e.wall + e.side); });
  return { rooms, outdoor, inside, floored: new Set(at.keys()) };
}

/** Whether an outdoor room has a roof over it. Columns and arches carry one unless told otherwise. */
export function covered(level: Pick<Level, 'walls'>, room: DetectedRoom, f: Pick<RoomFinish, 'sky'> | undefined): boolean {
  return f?.sky === undefined ? edgesOf(room).some((e) => ['columns', 'arches'].includes(level.walls[e.wall]!.type)) : !f.sky;
}

/** Outside edges of just some of the rooms. */
export function outlineOf(level: Pick<Level, 'nodes' | 'walls'>, rooms: DetectedRoom[]): Vec2[][] {
  const keep = new Set(rooms.flatMap(edgesOf).map((e) => e.wall));
  const walls = Object.fromEntries(Object.entries(level.walls).filter(([id]) => keep.has(id)));
  return Object.keys(walls).length ? footprints({ nodes: level.nodes, walls }) : [];
}

/** What a roof on this floor has to cover: every room but the ones open to the sky. */
export function roofed(level: Level, s: Spaces = spaces(level)): Vec2[][] {
  return outlineOf(level, s.rooms.filter((r, i) => !s.outdoor[i] || covered(level, r, level.rooms.find((f) => roomHas(r, f.anchor)))));
}

/** Whether leaving out the roof over this room would show the sky. In a courtyard with rooms all around it the roof goes straight over. */
export function canOpen(level: Level, i: number, s: Spaces = spaces(level)): boolean {
  if (!s.outdoor[i]) return false;
  const kept = s.rooms.filter((r, k) => k !== i && (!s.outdoor[k] || covered(level, r, level.rooms.find((f) => roomHas(r, f.anchor)))));
  const size = (rooms: DetectedRoom[]) => outlineOf(level, rooms).reduce((t, p) => t + Math.abs(signedArea(p)), 0);
  return size([...kept, s.rooms[i]!]) - size(kept) > 0.5;
}
