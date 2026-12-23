import type { Id, Level, Vec2, Wall } from './types';

/** The plan-view footprint of one wall after its corners are resolved against its neighbors. */
export interface WallOutline {
  id: Id;
  wall: Wall;
  a: Vec2;
  b: Vec2;
  /** Unit direction a to b, and the unit normal pointing to the left side. */
  dir: Vec2;
  left: Vec2;
  length: number;
  /** Corner points: left and right side, at the start and end of the wall. */
  la: Vec2;
  lb: Vec2;
  ra: Vec2;
  rb: Vec2;
}

export const sub = (p: Vec2, q: Vec2): Vec2 => [p[0] - q[0], p[1] - q[1]];
export const add = (p: Vec2, q: Vec2, s = 1): Vec2 => [p[0] + q[0] * s, p[1] + q[1] * s];
export const cross = (p: Vec2, q: Vec2) => p[0] * q[1] - p[1] * q[0];
export const dot = (p: Vec2, q: Vec2) => p[0] * q[0] + p[1] * q[1];
export const dist = (p: Vec2, q: Vec2) => Math.hypot(p[0] - q[0], p[1] - q[1]);
export const unit = (p: Vec2): Vec2 => {
  const l = Math.hypot(p[0], p[1]) || 1;
  return [p[0] / l, p[1] / l];
};
/** A quarter turn. With X east and Z south this is the left hand side when walking along d. */
export const leftOf = (d: Vec2): Vec2 => [d[1], -d[0]];

/** How far past a node a sharp corner may reach, in multiples of the thicker wall. */
const MITER_LIMIT = 4;

interface Spoke {
  id: Id;
  /** Direction pointing away from the node. */
  out: Vec2;
  angle: number;
  half: number;
  atStart: boolean;
}

/**
 * Corner between two walls that are neighbors around a node: where the facing
 * edge of one meets the facing edge of the other.
 */
function corner(node: Vec2, p: Spoke, q: Spoke): [Vec2, Vec2] {
  // q follows p in increasing angle, so p's edge toward q is offset by +90 degrees.
  const np: Vec2 = [-p.out[1], p.out[0]];
  const nq: Vec2 = [q.out[1], -q.out[0]];
  const p0 = add(node, np, p.half);
  const q0 = add(node, nq, q.half);
  const den = cross(p.out, q.out);
  if (Math.abs(den) < 1e-4) return [p0, q0];
  const t = cross(sub(q0, p0), q.out) / den;
  const hit = add(p0, p.out, t);
  const limit = MITER_LIMIT * Math.max(p.half, q.half) * 2;
  const reach = dist(hit, node);
  if (reach > limit) {
    // Too sharp to miter: square both ends off so nothing shoots across the plan.
    return [p0, q0];
  }
  return [hit, hit];
}

/** Resolves every wall's four corners so any number of walls can meet without gaps or overlaps. */
export function outlineWalls(level: Pick<Level, 'nodes' | 'walls'>): Record<Id, WallOutline> {
  const spokes = new Map<Id, Spoke[]>();
  const out: Record<Id, WallOutline> = {};

  for (const [id, wall] of Object.entries(level.walls)) {
    const a = level.nodes[wall.a];
    const b = level.nodes[wall.b];
    if (!a || !b) throw new Error(`Wall ${id} points at a missing node`);
    const dir = unit(sub(b, a));
    const left = leftOf(dir);
    const half = wall.thickness / 2;
    out[id] = {
      id, wall, a, b, dir, left, length: dist(a, b),
      la: add(a, left, half), lb: add(b, left, half),
      ra: add(a, left, -half), rb: add(b, left, -half),
    };
    for (const atStart of [true, false]) {
      const d: Vec2 = atStart ? dir : [-dir[0], -dir[1]];
      const key = atStart ? wall.a : wall.b;
      const list = spokes.get(key) ?? [];
      list.push({ id, out: d, angle: Math.atan2(d[1], d[0]), half, atStart });
      spokes.set(key, list);
    }
  }

  for (const [nodeId, list] of spokes) {
    if (list.length < 2) continue;
    const node = level.nodes[nodeId]!;
    list.sort((p, q) => p.angle - q.angle);
    list.forEach((p, i) => {
      const q = list[(i + 1) % list.length]!;
      const [cp, cq] = corner(node, p, q);
      // +90 degrees from the outward direction is the right side at the start, left side at the end.
      const op = out[p.id]!;
      const oq = out[q.id]!;
      if (p.atStart) op.ra = cp; else op.lb = cp;
      if (q.atStart) oq.la = cq; else oq.rb = cq;
    });
  }
  return out;
}
