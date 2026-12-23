import { expect, it } from 'vitest';
import { buildBuilding } from '../src/build/building';
import { OUTDOORS, Sight } from '../src/world/sight';
import { mansion } from './mansion';

const levels = buildBuilding(mansion().buildings[0]!);
const rooms = levels.flatMap((l) => l.storey.rooms);
const links = levels.flatMap((l) => l.links);
const sight = new Sight(rooms, links);
const middle = (i: number): [number, number, number] => { const r = rooms[i]!; return [(r.min[0] + r.max[0]) / 2, r.min[1] + 1.6, (r.min[2] + r.max[2]) / 2]; };

it('closed doors hide the rest of the house', () => {
  const inner = rooms.findIndex((_, i) => !sight.from(middle(i), () => false).has(OUTDOORS));
  expect(inner).toBeGreaterThanOrEqual(0);
  expect([...sight.from(middle(inner), () => false)]).toEqual([inner]);
});

it('open doors show the rooms in line and not the ones round the corner', () => {
  const at = rooms.findIndex((r) => middle(rooms.indexOf(r))[0] < 0 && !sight.from(middle(rooms.indexOf(r)), () => false).has(OUTDOORS));
  const seen = sight.from(middle(at), () => true);
  expect(seen.size).toBeGreaterThan(4);
  expect(seen.size).toBeLessThan(18);
  expect([...seen].every((i) => i < 18)).toBe(true);
  // Never misses anything a straight line through open air can reach.
  const eye = middle(at);
  const wall = (p: number[]) => sight.roomAt([p[0]!, eye[1], p[2]!]) < 0 && !links.some((k) => !k.stairs && eye[1] > k.y0 && eye[1] < k.y1 && Math.abs((k.b[0] - k.a[0]) * (p[2]! - k.a[1]) - (k.b[1] - k.a[1]) * (p[0]! - k.a[0])) / Math.hypot(k.b[0] - k.a[0], k.b[1] - k.a[1]) < 0.1 && Math.hypot(p[0]! - (k.a[0] + k.b[0]) / 2, p[2]! - (k.a[1] + k.b[1]) / 2) < 0.5);
  for (let i = 0; i < 720; i++) {
    const t = (i / 720) * Math.PI * 2;
    for (let d = 0; d < 25; d += 0.02) {
      const p = [eye[0] + Math.cos(t) * d, eye[1], eye[2] + Math.sin(t) * d];
      if (wall(p)) break;
      const r = sight.roomAt([p[0]!, eye[1], p[2]!]);
      if (r >= 0) expect(seen.has(r)).toBe(true);
    }
  }
});

it('from the lawn only rooms on the near side show', () => {
  const seen = sight.from([0, 1.6, 30], () => false);
  expect(seen.has(OUTDOORS)).toBe(true);
  expect(seen.size).toBeLessThan(1 + 3 * 12);
  expect(seen.size).toBeGreaterThan(3 * 5);
});
