import { describe, expect, it } from 'vitest';
import { ITEMS } from '../src/catalog/items';
import { buildLevel, levelKey, mainCladding } from '../src/build/building';
import { TALL } from '../src/build/light';
import { elevatorRefused, tidyElevators } from '../src/edit/elevators';
import { dressFront } from '../src/edit/front';
import { apply, diff, History } from '../src/edit/history';
import { addLevel, addRoom, addWall, editLevel, repeatFloor } from '../src/edit/plan';
import { Ride, rideTime } from '../src/live/elevator';
import { fromShaft, toShaft } from '../src/model/elevators';
import { loadLot, validateLot } from '../src/model/lot';
import type { Building, Elevator, LotDoc } from '../src/model/types';
import { Draft } from '../src/town/draft';
import { coveringWindows, drawTower } from '../src/town/towers';
import { facade } from '../src/world/facade';

const lift = (o: Partial<Elevator> = {}): Elevator => ({ position: [0, 0], rotation: 0, width: 1.95, depth: 1.95, finishes: {}, ...o });
/** A plain house of ten by ten with this many floors. */
function house(floors: number): Draft {
  const d = new Draft();
  d.room([-5, -5], [5, 5]);
  for (let i = 1; i < floors; i++) addLevel(d.b);
  return d;
}
const ids = (b: Building) => b.levels.flatMap((l) => Object.values(l.walls).flatMap((w) => w.openings.map((o) => o.id)));

describe('the ride', () => {
  const stops = Array.from({ length: 24 }, (_, i) => 0.2 + i * 3.1);
  const run = (r: Ride, s: number, who: 'in' | 'way' | 'out' = 'in', ready = true) => { let t = 0; let by = 0; while (t < s) { by += r.tick(1 / 60, who, ready); t += 1 / 60; } return by; };
  it('opens where it is called, and takes whoever is in it to the floor asked for', () => {
    const r = new Ride(lift(), stops);
    r.send(0);
    run(r, 1, 'out');
    expect(r.open(0)).toBe(true);
    r.send(23);
    let t = 0;
    let by = 0;
    let last = r.y;
    while (!r.open(23) && t < 20) {
      by += r.tick(1 / 60, 'in', true);
      expect(r.y).toBeGreaterThanOrEqual(last);
      // The doors are shut whenever it moves.
      if (r.y !== last) for (const f of [0, 23]) if (f !== r.at || r.to !== null) expect(r.gap(f)).toBe(0);
      last = r.y;
      t += 1 / 60;
    }
    expect(t).toBeLessThan(8);
    expect(by).toBeCloseTo(stops[23]! - stops[0]!, 6);
  });
  it('waits for the floor to be ready, and never shuts on anyone', () => {
    const r = new Ride(lift(), stops);
    r.send(5);
    run(r, 12, 'in', false);
    expect([r.y.toFixed(3), r.open(5), r.to]).toEqual([stops[5]!.toFixed(3), false, 5]);
    run(r, 1.2);
    expect(r.open(5)).toBe(true);
    run(r, 20, 'way');
    expect(r.open(5)).toBe(true);
    run(r, 20, 'out');
    expect(r.gap(5)).toBe(0);
  });
  it('comes back by itself when called from another floor', () => {
    const r = new Ride(lift(), stops);
    r.send(10);
    run(r, 6, 'out');
    expect(r.open(10)).toBe(true);
    expect(rideTime(100)).toBeLessThan(6);
  });
  it('knows who stands inside', () => {
    const r = new Ride(lift(), [0, 3]);
    expect([r.where(0, 0, 0), r.where(0, 0, 0.98), r.where(0, 0, 2), r.where(0, 3, 0)]).toEqual(['in', 'way', 'out', 'out']);
    const e = lift({ position: [2, 3], rotation: 1.1 });
    const p = toShaft(e, fromShaft(e, 0.4, -0.7));
    expect([p[0].toFixed(6), p[1].toFixed(6)]).toEqual(['0.400000', '-0.700000']);
  });
});

describe('elevators in the plan', () => {
  it('need two floors, room on each, and say what is in the way', () => {
    expect(elevatorRefused(house(1).b, lift())).toMatch(/two or more floors/);
    const d = house(3);
    expect(elevatorRefused(d.b, lift())).toBeNull();
    expect(elevatorRefused(d.b, lift({ position: [4.5, 0] }))).toMatch(/wall is in the way/);
    expect(elevatorRefused(d.b, lift({ position: [9, 0] }))).toMatch(/no room/);
    editLevel(d.b, 2, (l) => { addWall(l, [-5, 0.3], [5, 0.3]); });
    expect(elevatorRefused(d.b, lift())).toMatch(/On floor 3 a wall/);
    d.on(1).put('sofa', 2.5, 0.2);
    expect(elevatorRefused(d.b, lift({ position: [2.5, -3] }))).toBeNull();
    expect(elevatorRefused(d.b, lift({ position: [2.5, -0.8] }))).toMatch(/floor/);
  });
  it('reach new floors, hold off edits that would block them, and go with the last upper floor', () => {
    const d = house(2);
    d.b.elevators = { a: lift() };
    const was = structuredClone(d.b);
    addLevel(d.b);
    expect(tidyElevators(was, d.b)).toBeNull();
    const cut = structuredClone(d.b);
    editLevel(cut, 1, (l) => { addWall(l, [-5, 0.3], [5, 0.3]); });
    expect(tidyElevators(d.b, cut)).toMatch(/wall/);
    const one = structuredClone(d.b);
    one.levels.length = 1;
    expect(tidyElevators(d.b, one)).toBeNull();
    expect(one.elevators).toBeUndefined();
  });
  it('are checked when a home is opened, and homes without one stay as they were', () => {
    const d = house(2);
    expect(validateLot(d.lot)).toEqual([]);
    const key = levelKey(d.b, 0);
    d.b.elevators = { a: lift() };
    expect(validateLot(d.lot)).toEqual([]);
    expect(levelKey(d.b, 0)).not.toBe(key);
    d.b.elevators.b = lift({ width: 40 });
    expect(validateLot(d.lot).join()).toMatch(/size/);
    expect(Object.keys(loadLot(structuredClone(d.lot)).buildings[0]!.elevators ?? {})).toEqual(['a']);
  });
  it('leave no floor inside the shaft and stand solid around it', () => {
    const d = house(3);
    const plain = buildLevel(d.b, 1);
    d.b.elevators = { a: lift() };
    const built = buildLevel(d.b, 1);
    const count = (g: { position: number[] } | undefined) => g?.position.length ?? 0;
    const solid = (x: typeof built) => [...x.collider.buckets.values()].reduce((n, g) => n + count(g), 0);
    expect(solid(built)).toBeGreaterThan(solid(plain));
    // Nothing to stand on in the middle of the shaft.
    for (const g of built.collider.buckets.values()) for (let i = 0; i < g.index.length; i += 3) {
      const p = [0, 1, 2].map((k) => { const j = g.index[i + k]! * 3; return [g.position[j]!, g.position[j + 1]!, g.position[j + 2]!]; });
      const side = (a: number[], b: number[]) => (b[0]! - a[0]!) * (0.02 - a[2]!) - (b[2]! - a[2]!) * (0.01 - a[0]!);
      const s = [side(p[0]!, p[1]!), side(p[1]!, p[2]!), side(p[2]!, p[0]!)];
      expect(s.every((v) => v > 1e-6) || s.every((v) => v < -1e-6)).toBe(false);
    }
  });
});

describe('building tall', () => {
  it('repeats a floor as often as asked with one undo, fast', () => {
    const d = house(2);
    d.on(1).put('sofa', 2, 2);
    d.b.elevators = { a: lift() };
    const h = new History<LotDoc>(d.lot);
    const before = JSON.stringify(h.doc);
    expect(h.edit('repeat', (x) => { repeatFloor(x.buildings[0]!, 1, 20); })).toBe(true);
    const b = h.doc.buildings[0]!;
    expect(b.levels.length).toBe(22);
    expect(new Set(b.levels.map((l) => l.id)).size).toBe(22);
    expect(new Set(ids(b)).size).toBe(ids(b).length);
    expect(b.levels.every((l, i) => !i || Math.abs(l.elevation - b.levels[i - 1]!.elevation - b.levels[i - 1]!.wallHeight - b.levels[i - 1]!.slabThickness) < 1e-6)).toBe(true);
    expect(Object.values(b.levels[21]!.objects).map((o) => o.item)).toEqual(['sofa']);
    expect(validateLot(h.doc)).toEqual([]);
    h.undo();
    expect(JSON.stringify(h.doc)).toBe(before);
    h.redo();
    expect(h.doc.buildings[0]!.levels.length).toBe(22);
  });
  it('leaves no door into the air when the ground floor is repeated', () => {
    const d = house(1);
    d.opening('panel', [0, 5]);
    repeatFloor(d.b, 0, 2);
    const kinds = d.b.levels.map((l) => Object.values(l.walls).flatMap((w) => w.openings.map((o) => o.kind)));
    expect(kinds).toEqual([['door'], ['window'], ['window']]);
  });
  it('keeps only the floors that changed in the undo history', () => {
    const { lot } = drawTower(5);
    const next = structuredClone(lot);
    addLevel(next.buildings[0]!);
    const patches = diff(lot, next);
    expect(JSON.stringify(patches).length).toBeLessThan(JSON.stringify(lot).length / 10);
    expect(apply(lot, patches)).toEqual(next);
    expect(apply(next, patches, true)).toEqual(lot);
    // Floors taken out of the middle while another one changes.
    const cut = structuredClone(lot);
    cut.buildings[0]!.levels.splice(3, 2);
    cut.buildings[0]!.levels[1]!.wallHeight = 3.3;
    cut.buildings[0]!.levels[9]!.wallHeight = 3.3;
    const p = diff(lot, cut);
    expect(apply(lot, p)).toEqual(cut);
    expect(apply(cut, p, true)).toEqual(lot);
  });
  it('edits, undoes and saves a tall furnished tower quickly', () => {
    const { lot } = drawTower(5);
    const h = new History<LotDoc>(lot);
    const time = (fn: () => void) => { const t = performance.now(); fn(); return performance.now() - t; };
    const add = time(() => h.edit('add', (x) => { const was = h.doc.buildings[0]!; const b = x.buildings[0]!; addLevel(b); expect(tidyElevators(was, b)).toBeNull(); }));
    const undo = time(() => h.undo());
    const room = time(() => h.edit('room', (x) => { editLevel(x.buildings[0]!, 4, (l) => { addRoom(l, [2, 6], [5, 9]); }); }));
    const save = time(() => JSON.stringify(h.doc));
    console.log(`24 floors: add ${add | 0} ms, undo ${undo | 0} ms, draw a room ${room | 0} ms, write ${save | 0} ms`);
    // Far above what it takes, for a busy machine.
    expect(add + undo + room + save).toBeLessThan(4000);
  });
});

describe('downtown', () => {
  const drawn = Array.from({ length: 18 }, (_, i) => drawTower(i));
  it('draws sound, furnished documents with an elevator that reaches every floor', () => {
    for (const { lot, missed, name } of drawn) {
      expect(missed, name).toEqual([]);
      expect(validateLot(lot), name).toEqual([]);
      const b = lot.buildings[0]!;
      if (b.levels.length < 2) continue;
      expect(elevatorRefused(b, b.elevators!.lift!, 'lift'), name).toBeNull();
      expect(new Set(ids(b)).size, name).toBe(ids(b).length);
      for (const l of b.levels) expect(Object.keys(l.objects).length, name).toBeGreaterThan(20);
      expect(Object.values(b.levels[0]!.objects).some((o) => o.item === 'reception'), name).toBe(true);
      expect(Object.values(b.levels[0]!.objects).every((o) => ITEMS[o.item])).toBe(true);
    }
  });
  it('hangs nothing across a window', () => {
    for (const { lot, name } of drawn) for (const l of lot.buildings[0]?.levels ?? []) expect(coveringWindows(l), name).toEqual([]);
    const l = structuredClone(drawn[11]!.lot.buildings[0]!.levels[0]!);
    // A picture put in the middle of a window is found.
    const w = Object.values(l.walls).find((k) => k.openings.some((o) => o.kind === 'window'))!;
    const o = w.openings.find((k) => k.kind === 'window')!;
    const [a, b] = [l.nodes[w.a]!, l.nodes[w.b]!];
    const t = (o.offset + o.width / 2) / Math.hypot(b[0] - a[0], b[1] - a[1]);
    l.objects.x = { item: 'print-wide', position: [a[0] + (b[0] - a[0]) * t, o.sill + o.height / 2, a[1] + (b[1] - a[1]) * t], rotation: Math.atan2(a[1] - b[1], b[0] - a[0]) };
    expect(coveringWindows(l)).toEqual(['x']);
  });
  it('is the same every time, and different next door', () => {
    const plan = (n: number) => drawTower(n).lot.buildings[0]!.levels.map((l) => [l.elevation, Object.values(l.nodes), Object.values(l.objects).map((o) => [o.item, o.position])]);
    expect(plan(4)).toEqual(plan(4));
    drawn.slice(1).forEach((d, i) => {
      const [a, b] = [drawn[i]!.lot.buildings[0]!, d.lot.buildings[0]!];
      expect(a.levels.length !== b.levels.length || JSON.stringify(mainCladding(a)) !== JSON.stringify(mainCladding(b))).toBe(true);
    });
    const floors = drawn.map((d) => d.lot.buildings[0]!.levels.length);
    expect(Math.max(...floors)).toBeGreaterThanOrEqual(20);
    expect(Math.max(...floors)).toBeLessThanOrEqual(24);
    expect(drawn.filter((d) => d.lot.buildings[0]!.levels.length === 1).length).toBe(3);
  });
  it('stays as drawn when someone starts to edit it', () => {
    const { lot } = drawn[0]!;
    const next = structuredClone(lot);
    dressFront(next);
    expect(next).toEqual(lot);
  });
  it('is light from across the street', () => {
    const sizes = drawn.map((d) => [d.name, d.lot.buildings[0]!.levels.length, facade(d.lot).position.length / 9] as const);
    console.log(sizes.map(([n, f, t]) => `${n} ${f}: ${t}`).join(', '));
    for (const [name, , t] of sizes) expect(t, name).toBeLessThan(14500);
    expect(TALL).toBeGreaterThan(2);
  });
});
