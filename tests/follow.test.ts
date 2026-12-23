import { describe, expect, it } from 'vitest';
import empty from '../src/content/empty-lot.json';
import { blocked } from '../src/edit/furnish';
import { History } from '../src/edit/history';
import { addOpening, addRoom, addWall, editLevel, moveWall, removeWall, restack } from '../src/edit/plan';
import { loadLot, validateLot } from '../src/model/lot';
import type { Level, PlacedObject } from '../src/model/types';
import { dist } from '../src/model/walls';

const start = () => { const lot = loadLot(empty); const b = lot.buildings[0]!; editLevel(b, 0, (l) => { addRoom(l, [0, 0], [6, 4]); }); return { lot, b, l: b.levels[0]! }; };
const wallAt = (l: Level, x: number, z: number) => Object.entries(l.walls).find(([, w]) => { const [a, b] = [l.nodes[w.a]!, l.nodes[w.b]!]; return Math.hypot((a[0] + b[0]) / 2 - x, (a[1] + b[1]) / 2 - z) < 0.3; })![0];
const win = { kind: 'window' as const, style: 'casement', width: 1, height: 1.2, sill: 0.9, finishes: {} };
const put = (l: Level, id: string, item: string, position: [number, number, number], rotation = 0) => { l.objects[id] = { item, position, rotation } as PlacedObject; };

describe('a house stays sound through any edit', () => {
  it.each([7, 77, 777])('never leaves openings a save would refuse (%i)', (first) => {
    let seed = first;
    const r = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
    for (let run = 0; run < 20; run++) {
      const { lot, b } = start();
      for (let k = 0; k < 25; k++) editLevel(b, 0, (l) => {
        const ids = Object.keys(l.walls);
        const id = ids[Math.floor(r() * ids.length)]!;
        const w = l.walls[id]!;
        const len = dist(l.nodes[w.a]!, l.nodes[w.b]!);
        const pick = r();
        if (pick < 0.5) addOpening(l, id, r() * len, r() < 0.7 ? { ...win, width: 0.6 + r() * 1.4 } : { ...win, kind: 'door', style: 'panel', width: 0.9, height: 2.05, sill: 0 });
        else if (pick < 0.7) { const x = r() * 6; addWall(l, [x, 0], [x, 4]); }
        else if (pick < 0.85) moveWall(l, id, (r() - 0.5) * 2);
        else addRoom(l, [r() * 4, r() * 3], [r() * 4 + 3, r() * 3 + 3]);
      });
      expect(validateLot(lot)).toEqual([]);
    }
  });
  it('mends a save with overlapping windows instead of refusing it', () => {
    const { lot, l } = start();
    const w = l.walls[wallAt(l, 3, 0)]!;
    w.openings = [{ ...win, id: 'a', offset: 1 }, { ...win, id: 'b', offset: 1.4 }];
    expect(validateLot(lot).length).toBeGreaterThan(0);
    expect(validateLot(loadLot(lot))).toEqual([]);
    expect(Object.values(loadLot(lot).buildings[0]!.levels[0]!.walls).flatMap((x) => x.openings).length).toBe(2);
  });
  it('sets the house down when its ground floor goes', () => {
    const { b } = start();
    const y = b.levels[0]!.elevation;
    b.levels.push({ ...structuredClone(b.levels[0]!), id: 'up', elevation: 3 });
    b.levels.splice(0, 1);
    restack(b, y);
    expect(b.levels[0]!.elevation).toBe(y);
  });
});

describe('furniture follows the house', () => {
  const scene = () => {
    const s = start();
    editLevel(s.b, 0, (l) => {
      const t = l.walls[wallAt(l, 3, 0)]!.thickness / 2;
      put(l, 'print', 'print-tall', [2, 1.55, t + 0.004]);
      put(l, 'sofa', 'sofa', [4, 0, t + 0.5 + 0.03]);
      put(l, 'lamp', 'pendant', [3, l.wallHeight, 2]);
      put(l, 'mid', 'round-table', [3, 0, 2]);
    });
    s.l.objects.sofa!.position[2] = s.l.walls[wallAt(s.l, 3, 0)]!.thickness / 2 + 0.49;
    return s;
  };
  it('moves with its wall', () => {
    const { b, l } = scene();
    const z = [l.objects.print!.position[2], l.objects.sofa!.position[2]];
    editLevel(b, 0, (x) => { moveWall(x, wallAt(x, 3, 0), -1); });
    const by = l.nodes[l.walls[wallAt(l, 3, Object.values(l.nodes).reduce((m, n) => Math.min(m, n[1]) === m ? m : n[1], 9))]!.a]![1];
    expect(Math.abs(by)).toBeCloseTo(1);
    expect(l.objects.print!.position[2] - z[0]!).toBeCloseTo(by);
    expect(l.objects.sofa!.position[2] - z[1]!).toBeCloseTo(by);
    expect(l.objects.print!.position[0]).toBeCloseTo(2);
    expect(l.objects.mid!.position).toEqual([3, 0, 2]);
  });
  it('comes down with a deleted wall and hangs from a new ceiling', () => {
    const { b, l } = scene();
    editLevel(b, 0, (x) => { x.wallHeight = 4; });
    expect(l.objects.lamp!.position[1]).toBe(4);
    editLevel(b, 0, (x) => { removeWall(x, wallAt(x, 3, 0)); });
    expect(l.objects.print).toBeUndefined();
    expect(l.objects.sofa).toBeDefined();
  });
  it('steps out of the way of a new wall', () => {
    const { b, l } = scene();
    editLevel(b, 0, (x) => { addWall(x, [3.2, 0], [3.2, 4]); });
    expect(blocked(l, 'round-table', l.objects.mid!, 'mid')).toBeNull();
  });
});

it('a run of color changes is one step back', () => {
  const h = new History<{ c: string; d: number }>({ c: 'a', d: 0 });
  for (const c of 'bcdef') h.edit('color', (x) => { x.c = c; }, 'k');
  h.edit('other', (x) => { x.d = 1; });
  h.undo(); h.undo();
  expect(h.doc).toEqual({ c: 'a', d: 0 });
  h.redo();
  expect(h.doc.c).toBe('f');
});
