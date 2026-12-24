import type { Building, Elevator, Level, Vec2 } from './types';
import { contains, type DetectedRoom } from './rooms';

/** Thickness of the shaft's walls. */
export const SHAFT = 0.1;
/** The way in, the same on every floor. */
export const DOORWAY: Vec2 = [1.06, 2.1];
/** The car's inside height. A floor needs a little more than this. */
export const CAR_TALL = 2.24;
/** Room between the shaft and the inside of the car: at the sides and back, and at the front, where both pairs of doors are. */
const [AROUND, FRONT] = [0.07, 0.13];
export const SIZES: [number, number] = [1.7, 2.8];
export const NEW: Vec2 = [1.95, 1.95];
/** Clear floor in front of the doors. */
export const LOBBY = 1.1;

/** Inside of the car in its own frame: half its width, back and front. */
export const carOf = (e: Pick<Elevator, 'width' | 'depth'>) => ({ half: e.width / 2 - SHAFT - AROUND, back: -e.depth / 2 + SHAFT + AROUND, front: e.depth / 2 - FRONT });

/** From the elevator's own frame to the plan. */
export const fromShaft = (e: Pick<Elevator, 'position' | 'rotation'>, x: number, z: number): Vec2 => {
  const [c, s] = [Math.cos(e.rotation), Math.sin(e.rotation)];
  return [e.position[0] + x * c + z * s, e.position[1] - x * s + z * c];
};
/** And back again. */
export const toShaft = (e: Pick<Elevator, 'position' | 'rotation'>, p: Vec2): Vec2 => {
  const [c, s] = [Math.cos(e.rotation), Math.sin(e.rotation)];
  const [x, z] = [p[0] - e.position[0], p[1] - e.position[1]];
  return [x * c - z * s, x * s + z * c];
};
export const footprint = (e: Elevator, grow = 0): Vec2[] => { const [w, d] = [e.width / 2 + grow, e.depth / 2 + grow]; return [fromShaft(e, -w, -d), fromShaft(e, w, -d), fromShaft(e, w, d), fromShaft(e, -w, d)]; };

/** What makes a stored elevator unusable, whatever stands around it. */
export function elevatorFault(b: Building, e: Elevator): string | null {
  if (b.levels.length < 2) return 'needs a second floor';
  if (![...(e.position ?? []), e.rotation, e.width, e.depth].every(Number.isFinite) || e.position.length !== 2) return 'has no proper place';
  if (Math.min(e.width, e.depth) < SIZES[0] - 0.01 || Math.max(e.width, e.depth) > SIZES[1] + 0.01) return 'has an impossible size';
  return e.finishes ? null : 'has no finishes';
}

/** Points along the outside of a shaft and in the space before its doors, close enough together that no wall fits between them. */
function outline(e: Elevator): Vec2[] {
  const [w, d] = [e.width / 2 - 0.01, e.depth / 2 - 0.01];
  const out: Vec2[] = [];
  for (let i = 0; i <= 20; i++) { const t = i / 10 - 1; out.push([t * w, -d], [t * w, 0], [t * w, d], [-w, t * d], [w, t * d], [0, t * d]); }
  for (const x of [-0.45, 0, 0.45]) for (let z = 0; z <= LOBBY; z += 0.1) out.push([x, d + z]);
  return out.map(([x, z]) => fromShaft(e, x, z));
}

/** Why a shaft can not go through a floor, in words for the player. Its rooms are passed in, as finding them takes time. */
export function floorRefuses(l: Level, rooms: DetectedRoom[], e: Elevator): string | null {
  if (l.wallHeight < CAR_TALL + 0.16) return 'the ceiling is too low';
  const pts = outline(e);
  const room = rooms.find((r) => contains(r.polygon, e.position) && !r.holes.some((h) => contains(h, e.position)));
  if (!room) return 'there is no room at this spot';
  if (!pts.every((p) => contains(room.polygon, p) && !room.holes.some((h) => contains(h, p)))) return 'a wall is in the way';
  for (const w of Object.values(l.walls)) {
    const [a, b] = [l.nodes[w.a]!, l.nodes[w.b]!];
    const [dx, dz] = [b[0] - a[0], b[1] - a[1]];
    const n = dx * dx + dz * dz;
    if (n > 0 && pts.some((p) => { const t = Math.max(0, Math.min(1, ((p[0] - a[0]) * dx + (p[1] - a[1]) * dz) / n)); return Math.hypot(p[0] - a[0] - dx * t, p[1] - a[1] - dz * t) < w.thickness / 2 - 0.03; })) return 'a wall is in the way';
  }
  return null;
}

/** Which floor a height belongs to. */
export const floorAt = (b: Building, y: number): number => { let at = 0; b.levels.forEach((l, i) => { if (y >= b.origin[1] + l.elevation - 0.4) at = i; }); return at; };
