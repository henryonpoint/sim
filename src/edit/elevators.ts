import { elevatorFault, floorRefuses, footprint } from '../model/elevators';
import { contains, detectRooms } from '../model/rooms';
import type { Building, Elevator, Id, Level } from '../model/types';
import { shaftHit } from './furnish';

const floor = (i: number) => (i ? `floor ${i + 1}` : 'the ground floor');
/** Everything on a floor that can be in a shaft's way. */
const plan = (b: Building, i: number) => { const l = b.levels[i]!; return JSON.stringify([l.nodes, l.walls, l.wallHeight, l.objects, l.stairs, b.levels[i - 1]?.stairs]); };

function hitsStairs(l: Level | undefined, e: Elevator): boolean {
  const box = footprint(e);
  return Object.values(l?.stairs ?? {}).some((s) => {
    const flight = footprint({ position: s.position, rotation: s.rotation, width: s.width, depth: s.run, finishes: {} });
    // Two boxes meet when a point of one lies in the other; points along the edges catch those that cross.
    const along = (p: typeof box) => p.flatMap((a, i) => { const q = p[(i + 1) % 4]!; return [0, 0.2, 0.4, 0.6, 0.8].map((t): [number, number] => [a[0] + (q[0] - a[0]) * t, a[1] + (q[1] - a[1]) * t]); });
    return along(box).some((p) => contains(flight, p)) || along(flight).some((p) => contains(box, p));
  });
}

/** Why an elevator can't stand here, in words for the player, or null when it can. Floors with the same plan are looked at once. */
export function elevatorRefused(b: Building, e: Elevator, self: Id | null = null, only?: (i: number) => boolean): string | null {
  if (b.levels.length < 2) return 'An elevator needs two or more floors. Add a floor first';
  if (elevatorFault(b, e)) return 'An elevator of that size does not work';
  for (const [id, o] of Object.entries(b.elevators ?? {})) if (id !== self && [...footprint(e), e.position].some((p) => contains(footprint(o), p)) || (id !== self && [...footprint(o), o.position].some((p) => contains(footprint(e), p)))) return 'There is an elevator here already';
  const seen = new Set<string>();
  for (let i = 0; i < b.levels.length; i++) {
    if (only && !only(i)) continue;
    const l = b.levels[i]!;
    const key = plan(b, i);
    if (seen.has(key)) continue;
    seen.add(key);
    const why = floorRefuses(l, detectRooms(l), e);
    if (why) return `On ${floor(i)} ${why}`;
    if (hitsStairs(l, e) || hitsStairs(b.levels[i - 1], e)) return `On ${floor(i)} the stairs are in the way`;
    const piece = shaftHit(l, e);
    if (piece) return `${piece} on ${floor(i)} is in the way`;
  }
  return null;
}

/**
 * Keeps elevators true to the house after an edit. They reach every floor by themselves, and go when only
 * one is left. Returns what is wrong when the edit would block one. Only floors that changed are looked at.
 */
export function tidyElevators(before: Building, b: Building): string | null {
  if (!Object.keys(b.elevators ?? {}).length) return null;
  if (b.levels.length < 2) { delete b.elevators; return null; }
  const old = new Set(before.levels.map((_, i) => plan(before, i)));
  const changed = b.levels.map((_, i) => !old.has(plan(b, i)));
  for (const [id, e] of Object.entries(b.elevators!)) {
    const same = JSON.stringify(before.elevators?.[id]) === JSON.stringify(e);
    if (same && !changed.some(Boolean)) continue;
    const why = elevatorRefused(b, e, id, same ? (i) => changed[i]! : undefined);
    // One that stood badly already does not hold up other work.
    if (why && !(same && elevatorRefused(before, e, id))) return why;
  }
  return null;
}
