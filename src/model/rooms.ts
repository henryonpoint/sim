import type { Id, Level, Vec2 } from './types';
import { outlineWalls, type WallOutline } from './walls';

/** One stretch of wall as seen from inside a room. */
export interface RoomEdge {
  wall: Id;
  side: 'left' | 'right';
  from: Vec2;
  to: Vec2;
}

export interface DetectedRoom {
  /** Finished inside faces, in order. */
  polygon: Vec2[];
  edges: RoomEdge[];
  /** Outer faces of anything standing free inside this room. */
  holes: Vec2[][];
  holeEdges: RoomEdge[][];
  area: number;
  center: Vec2;
}

export function signedArea(poly: Vec2[]): number {
  let s = 0;
  for (let i = 0; i < poly.length; i++) {
    const p = poly[i]!;
    const q = poly[(i + 1) % poly.length]!;
    s += p[0] * q[1] - q[0] * p[1];
  }
  return s / 2;
}

export function contains(poly: Vec2[], [x, y]: Vec2): boolean {
  let inside = false;
  for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
    const [xi, yi] = poly[i]!;
    const [xj, yj] = poly[j]!;
    if (yi > y !== yj > y && x < ((xj - xi) * (y - yi)) / (yj - yi) + xi) inside = !inside;
  }
  return inside;
}

interface Half { wall: Id; from: Id; to: Id; angle: number; twin: Half | null; used: boolean }

function dedupe(points: Vec2[]): Vec2[] {
  return points.filter((p, i) => {
    const q = points[(i + points.length - 1) % points.length]!;
    return Math.hypot(p[0] - q[0], p[1] - q[1]) > 1e-6;
  });
}

/**
 * Finds rooms by walking around the wall graph, always taking the tightest turn.
 * Nobody draws rooms: they exist the moment walls close a loop.
 */
export function detectRooms(
  level: Pick<Level, 'nodes' | 'walls'>,
  outlines: Record<Id, WallOutline> = outlineWalls(level),
): DetectedRoom[] {
  return traceLoops(level, outlines).rooms;
}

/** Outside edges of everything enclosed, counter-clockwise in X/Z. Holes in the plan (courtyards) are rooms, so none appear here. */
export function footprints(
  level: Pick<Level, 'nodes' | 'walls'>,
  outlines: Record<Id, WallOutline> = outlineWalls(level),
): Vec2[][] {
  const { rooms, outer } = traceLoops(level, outlines);
  const hosted = new Set(rooms.flatMap((r) => r.holes));
  return outer.filter((o) => !hosted.has(o.polygon) && Math.abs(signedArea(o.nodes)) > 0.01).map((o) => [...o.polygon].reverse());
}

/** A point safely inside a room, even an L-shaped one. */
export function interiorPoint(room: Pick<DetectedRoom, 'polygon' | 'holes' | 'center'>): Vec2 {
  const ok = (p: Vec2) => contains(room.polygon, p) && !room.holes.some((h) => contains(h, p));
  const edge = (p: Vec2) => Math.min(...[room.polygon, ...room.holes].flatMap((poly) => poly.map((a, i) => segmentDistance(p, a, poly[(i + 1) % poly.length]!))));
  let best: Vec2 = room.center;
  let score = ok(best) ? edge(best) * 1.5 : -1;
  const xs = room.polygon.map((p) => p[0]);
  const ys = room.polygon.map((p) => p[1]);
  const [x0, x1, y0, y1] = [Math.min(...xs), Math.max(...xs), Math.min(...ys), Math.max(...ys)];
  for (let i = 1; i < 12; i++) for (let j = 1; j < 12; j++) {
    const p: Vec2 = [x0 + ((x1 - x0) * i) / 12, y0 + ((y1 - y0) * j) / 12];
    if (!ok(p)) continue;
    const d = edge(p);
    if (d > score) { score = d; best = p; }
  }
  return best;
}

export function segmentDistance(p: Vec2, a: Vec2, b: Vec2): number {
  const [dx, dy] = [b[0] - a[0], b[1] - a[1]];
  const l = dx * dx + dy * dy;
  const t = l ? Math.max(0, Math.min(1, ((p[0] - a[0]) * dx + (p[1] - a[1]) * dy) / l)) : 0;
  return Math.hypot(p[0] - a[0] - dx * t, p[1] - a[1] - dy * t);
}

function traceLoops(
  level: Pick<Level, 'nodes' | 'walls'>,
  outlines: Record<Id, WallOutline>,
): { rooms: DetectedRoom[]; outer: { polygon: Vec2[]; edges: RoomEdge[]; nodes: Vec2[] }[] } {
  const from = new Map<Id, Half[]>();
  const halves: Half[] = [];
  const angle = (a: Id, b: Id) => {
    const p = level.nodes[a]!;
    const q = level.nodes[b]!;
    return Math.atan2(q[1] - p[1], q[0] - p[0]);
  };
  for (const [id, w] of Object.entries(level.walls)) {
    const h: Half = { wall: id, from: w.a, to: w.b, angle: angle(w.a, w.b), twin: null, used: false };
    const t: Half = { wall: id, from: w.b, to: w.a, angle: angle(w.b, w.a), twin: h, used: false };
    h.twin = t;
    halves.push(h, t);
    for (const e of [h, t]) from.set(e.from, [...(from.get(e.from) ?? []), e]);
  }
  for (const list of from.values()) list.sort((p, q) => p.angle - q.angle);

  const inner: DetectedRoom[] = [];
  const outer: { polygon: Vec2[]; edges: RoomEdge[]; nodes: Vec2[] }[] = [];

  for (const start of halves) {
    if (start.used) continue;
    const loop: Half[] = [];
    let h = start;
    do {
      h.used = true;
      loop.push(h);
      const around = from.get(h.to)!;
      const i = around.indexOf(h.twin!);
      h = around[(i + around.length - 1) % around.length]!;
    } while (h !== start);

    const nodes = loop.map((e) => level.nodes[e.from]!);
    const edges = loop.map((e): RoomEdge => {
      const o = outlines[e.wall]!;
      const forward = e.from === level.walls[e.wall]!.a;
      // The face lies on the +90 degree side of travel: the right side going forward.
      return forward
        ? { wall: e.wall, side: 'right', from: o.ra, to: o.rb }
        : { wall: e.wall, side: 'left', from: o.lb, to: o.la };
    });
    const polygon = dedupe(edges.flatMap((e) => [e.from, e.to]));
    const area = signedArea(nodes);
    if (area > 1e-6) {
      const a = signedArea(polygon);
      let cx = 0;
      let cy = 0;
      polygon.forEach((p, i) => {
        const q = polygon[(i + 1) % polygon.length]!;
        const f = p[0] * q[1] - q[0] * p[1];
        cx += (p[0] + q[0]) * f;
        cy += (p[1] + q[1]) * f;
      });
      inner.push({ polygon, edges, holes: [], holeEdges: [], area: a, center: [cx / (6 * a), cy / (6 * a)] });
    } else {
      outer.push({ polygon, edges, nodes });
    }
  }

  // Free-standing pieces belong to the smallest room around them.
  for (const o of outer) {
    const p = o.nodes[0]!;
    const host = inner
      .filter((r) => contains(r.polygon, p) && !r.edges.some((e) => o.edges.some((f) => f.wall === e.wall)))
      .sort((r, s) => r.area - s.area)[0];
    if (host) {
      host.holes.push(o.polygon);
      host.holeEdges.push(o.edges);
      host.area += signedArea(o.polygon);
    }
  }
  return { rooms: inner, outer };
}

/** Whether a spot is in this room itself, not in one that stands in the middle of it. */
export const roomHas = (r: Pick<DetectedRoom, 'polygon' | 'holes'>, p: Vec2): boolean => contains(r.polygon, p) && !r.holes.some((h) => contains(h, p));
