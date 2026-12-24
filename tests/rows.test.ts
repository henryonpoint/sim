import { MeshSink } from '../src/build/sink';
import { buildStair } from '../src/build/stairs';
import { describe, expect, it } from 'vitest';
import { stairSound } from '../src/edit/stairs';
import { loadLot, validateLot } from '../src/model/lot';
import { spaces } from '../src/model/outdoors';
import { contains } from '../src/model/rooms';
import { drawRow, isPlayground } from '../src/town/rows';
import { reachAll } from './walk';
import { facade } from '../src/world/facade';

const seeds = Array.from({ length: 15 }, (_, i) => i);
describe('Elm Street', () => {
  it.each(seeds)('lot %i is whole, furnished on every floor and has stairs that lead somewhere', (seed) => {
    const { lot, missed, name } = drawRow(seed);
    expect(missed).toEqual([]);
    expect(name).toBeTruthy();
    expect(validateLot(lot)).toEqual([]);
    const text = JSON.stringify(lot);
    expect(text.length).toBeLessThan(140000);
    const seen = facade(lot).position.length / 9;
    expect(seen).toBeLessThan(17000);
    if (isPlayground(seed)) return;
    const b = loadLot(JSON.parse(text)).buildings[0]!;
    b.levels.forEach((l, i) => {
      for (const s of Object.values(l.stairs ?? {})) expect(stairSound(b, i, s)).toBe(true);
      // No door opens on an empty room.
      const s = spaces(l);
      s.rooms.forEach((q, k) => { if (!s.outdoor[k]) expect(Object.values(l.objects).some((o) => contains(q.polygon, [o.position[0], o.position[2]])), `floor ${i}`).toBe(true); });
    });
  });
  it.each(seeds)('every room of lot %i can be walked to from the sidewalk', (seed) => expect(reachAll(drawRow(seed).lot)).toEqual([]));
  it('leaves headroom under a flight that stands over another', () => {
    const lowest = (over: boolean) => {
      const solid = new MeshSink();
      buildStair(new MeshSink(), solid, { position: [0, 0], rotation: 0, width: 1.1, run: 3.5, finishes: {} }, 3, false, false, over);
      const at = [...solid.buckets.values()][0]!.position;
      // Near the top of the flight, where the one below comes up.
      return Math.min(...at.flatMap((_, k) => (k % 3 === 2 && at[k]! < -1.3 ? [at[k - 1]!] : [])));
    };
    expect(lowest(false)).toBeLessThan(0.01);
    expect(lowest(true)).toBeGreaterThan(2);
  });
  it('has a playground every fifth lot, and rows of two to four houses', () => {
    for (const from of [0, 4, 11]) expect(Array.from({ length: 5 }, (_, i) => isPlayground(from + i)).filter(Boolean).length).toBe(1);
    const doors = seeds.filter((s) => !isPlayground(s)).map((s) => drawRow(s).lot.paths.filter((p) => /^walk/.test(p.id)).length);
    expect(new Set(doors)).toEqual(new Set([2, 3, 4]));
  });
});
