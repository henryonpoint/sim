import { contains, detectRooms } from '../model/rooms';
import type { Building, Level, Stair, Vec2 } from '../model/types';
import { project } from './plan';

const steps = (l: Level) => Math.max(3, Math.round((l.wallHeight + l.slabThickness) / 0.18)) - 1;
/** Shortest and longest comfortable flight for a floor's height. */
export const runFor = (l: Level): [number, number] => [steps(l) * 0.2, steps(l) * 0.25];

const place = (s: Stair, x: number, z: number): Vec2 => {
  const [c, n] = [Math.cos(s.rotation), Math.sin(s.rotation)];
  return [s.position[0] + x * c + z * n, s.position[1] - x * n + z * c];
};

/** Whether a flight stands clear of walls and inside one room, with floor to step off onto above. */
export function stairSound(b: Building, i: number, s: Stair): boolean {
  const l = b.levels[i]!;
  const up = b.levels[i + 1];
  if (!up) return false;
  const [hw, hr] = [s.width / 2 - 0.02, s.run / 2 - 0.02];
  // Points along both sides and the middle, close enough together that no wall fits between them.
  const pts: Vec2[] = [];
  for (const x of [-hw, 0, hw]) { const n = Math.ceil((hr * 2) / 0.1); for (let k = 0; k <= n; k++) pts.push(place(s, x, -hr + (2 * hr * k) / n)); }
  const clear = (f: Level, list: Vec2[]) => Object.values(f.walls).every((w) => list.every((p) => { const at = project(f, w, p); return at.off > w.thickness / 2 - 0.02; }));
  const room = detectRooms(l).find((r) => contains(r.polygon, s.position));
  if (!room || !pts.every((p) => contains(room.polygon, p)) || !clear(l, pts)) return false;
  const [foot, head] = [place(s, 0, hr + 0.5), place(s, 0, -hr - 0.5)];
  return contains(room.polygon, foot) && clear(up, pts) && detectRooms(up).some((r) => contains(r.polygon, head));
}

/**
 * Keeps stairs true to the house after an edit: as long as their climb needs, and gone when
 * they lead nowhere. Returns false when the edit would run a wall through them.
 */
export function tidyStairs(before: Building, b: Building): boolean {
  let sound = true;
  b.levels.forEach((l, i) => {
    for (const [id, s] of Object.entries(l.stairs ?? {})) {
      if (i === b.levels.length - 1) { delete l.stairs![id]; continue; }
      const [least, most] = runFor(l);
      const was = before.levels.findIndex((x) => x.id === l.id);
      const old = before.levels[was];
      const fits = !!old?.stairs?.[id] && stairSound(before, was, old.stairs[id]);
      const run = Math.max(least, Math.min(most, s.run));
      if (Math.abs(run - s.run) < 1e-6) {
        if (fits && !stairSound(b, i, s)) sound = false;
        continue;
      }
      // Another height needs another length: grow where there is room.
      let done = false;
      for (const r of [run, least]) for (const by of [0, 0.25, -0.25, 0.5, -0.5, 0.8, -0.8, 1.2, -1.2, 1.7, -1.7, 2.3, -2.3]) {
        if (done) break;
        const next: Stair = { ...s, run: r, position: place(s, 0, by) };
        if (stairSound(b, i, next)) { l.stairs![id] = next; done = true; }
      }
      if (!done) sound = false;
    }
  });
  return sound;
}
