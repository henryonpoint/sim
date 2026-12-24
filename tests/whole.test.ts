import { describe, expect, it } from 'vitest';
import empty from '../src/content/empty-lot.json';
import villa from '../src/content/villa.json';
import modern from '../src/content/modern.json';
import cottage from '../src/content/cottage.json';
import { ITEMS } from '../src/catalog/items';
import options from '../src/content/options.json';
import { MATERIALS } from '../src/engine/materials';
import { blocked } from '../src/edit/furnish';
import { addRoom, addWall, editLevel, uid } from '../src/edit/plan';
import { restyle, restyleHome, STYLES, wear } from '../src/edit/style';
import { chunkOf, dock, furnish, lift, misfit, PRESETS, setDown, shortfall, type Chunk } from '../src/edit/whole';
import { loadLot, validateLot } from '../src/model/lot';
import { spaces } from '../src/model/outdoors';
import { roomHas } from '../src/model/rooms';
import type { Building, Level, Vec2 } from '../src/model/types';

const bare = () => { const lot = loadLot(structuredClone(empty)); return { lot, b: lot.buildings[0]! }; };
const preset = (id: string) => PRESETS.find((p) => p.id === id)!;
const names = (l: Level) => l.rooms.map((r) => r.name).sort();
/** Walls two rooms share that let you through. */
const links = (l: Level) => { const { rooms } = spaces(l); return Object.entries(l.walls).filter(([id, w]) => w.openings.some((o) => o.kind !== 'window') && rooms.filter((r) => r.edges.some((e) => e.wall === id)).length === 2).length; };
const doorsOut = (l: Level) => { const { rooms } = spaces(l); return Object.entries(l.walls).filter(([id, w]) => w.openings.some((o) => o.kind !== 'window') && rooms.filter((r) => r.edges.some((e) => e.wall === id)).length === 1).length; };
const drop = (b: Building, id: string, at: Vec2, q = 0, i = 0) => { const c = chunkOf(preset(id), b.levels[i]!.wallHeight); const to = dock(b.levels[i]!, c, at, q, 0.6, 0.1524); expect(misfit(b.levels[i]!, spaces(b.levels[i]!), c, to, q), `${id} at ${to}`).toBeNull(); return { c, to, room: setDown(b, i, c, to, q) }; };
const wedged = (l: Level) => Object.entries(l.objects).filter(([id, o]) => ITEMS[o.item]!.category && blocked(l, o.item, o, id)).map(([id, o]) => `${o.item}: ${blocked(l, o.item, o, id)}`);

describe('ready-made rooms', () => {
  for (const p of PRESETS) it(`${p.name} has a place for everything in it`, () => {
    for (const i of p.items) expect(ITEMS[i.item], i.item).toBeTruthy();
    expect(shortfall(p)).toEqual([]);
    const { lot, b } = bare();
    const { room } = drop(b, p.id, [1.3, -2.2]);
    expect(room).not.toBeNull();
    const l = b.levels[0]!;
    expect(Object.keys(l.objects)).toHaveLength(p.items.length);
    expect(names(l)).toEqual([p.as ?? p.name]);
    expect(spaces(l).outdoor[0]).toBe(!!p.edge);
    expect(wedged(l)).toEqual([]);
    if (!p.edge) expect(doorsOut(l)).toBe(1);
    expect(validateLot(lot)).toEqual([]);
  });
  it('come turned any way', () => {
    for (const p of PRESETS) for (const q of [1, 2, 3]) {
      const { b } = bare();
      drop(b, p.id, [0, 0], q);
      expect(Object.keys(b.levels[0]!.objects), p.id).toHaveLength(p.items.length);
      expect(wedged(b.levels[0]!), `${p.id} ${q}`).toEqual([]);
    }
  });
  it('leave the furniture of the room next door where it stands', () => {
    const { b } = bare();
    drop(b, 'living', [0, 0]);
    const sofa = () => Object.values(b.levels[0]!.objects).find((o) => o.item === 'sofa')!.position;
    const was = [...sofa()];
    // It may slide a little to make way for the door, but never leaves its wall.
    drop(b, 'den', [0.2, 2.4 + preset('den').size[1] / 2 + 0.3]);
    expect(Math.abs(sofa()[2] - was[2]!)).toBeLessThan(0.05);
    expect(Math.abs(sofa()[0] - was[0]!)).toBeLessThan(1.6);
  });
  it('share a wall with the neighbor and get a door to it', () => {
    const apart: string[] = [];
    for (const p of PRESETS) for (const side of [0, 1, 2, 3]) {
      const { lot, b } = bare();
      drop(b, 'living', [0, 0]);
      const c = chunkOf(p, 2.7);
      const [w, d] = p.size;
      const at: Vec2 = side === 0 ? [2.8 + w / 2 + 0.3, 0.2] : side === 1 ? [-2.8 - w / 2 - 0.3, 0.2] : side === 2 ? [0.2, 2.4 + d / 2 + 0.3] : [0.2, -2.4 - d / 2 - 0.2];
      const to = dock(b.levels[0]!, c, at, 0, 0.6, 0.1524);
      expect(setDown(b, 0, c, to, 0)).not.toBeNull();
      const l = b.levels[0]!;
      expect(spaces(l).rooms, `${p.id} ${side}`).toHaveLength(2);
      // Counters and plumbing stay put. Where they fill the wall, the room opens to the garden instead.
      if (!links(l)) { apart.push(p.shelf); expect(doorsOut(l), `${p.id} on side ${side}`).toBeGreaterThan(1); }
      expect(wedged(l), `${p.id} on side ${side}`).toEqual([]);
      expect(validateLot(lot)).toEqual([]);
    }
    expect(apart.every((x) => x === 'Kitchen' || x === 'Bathroom')).toBe(true);
    expect(apart.length).toBeLessThan(6);
  });
  it('do not go on top of another room', () => {
    const { b } = bare();
    drop(b, 'living', [0, 0]);
    const l = b.levels[0]!;
    expect(misfit(l, spaces(l), chunkOf(preset('den'), 2.7), [0.4, 0.3], 0)).toMatch(/room/);
    expect(misfit(l, spaces(l), chunkOf(preset('suite'), 2.7), [0, 0], 0)).toMatch(/room/);
    expect(misfit(l, spaces(l), chunkOf(preset('den'), 2.7), [9, 0], 0)).toBeNull();
  });
  it('fill a room that is already there', () => {
    const { b } = bare();
    editLevel(b, 0, (l) => addRoom(l, [0, 0], [4.2, 5]));
    editLevel(b, 0, (l) => { l.objects[uid('i')] = { item: 'sofa', position: [2, 0, 2], rotation: 0 }; });
    editLevel(b, 0, (l) => furnish(l, 0, preset('bedroom')));
    const l = b.levels[0]!;
    const items = Object.values(l.objects).map((o) => o.item);
    expect(items).toContain('bed-queen');
    expect(items).not.toContain('sofa');
    expect(items.length).toBeGreaterThan(9);
    expect(names(l)).toEqual(['Bedroom']);
    expect(wedged(l)).toEqual([]);
  });
  it('say no to a room far too small', () => {
    const { b } = bare();
    editLevel(b, 0, (l) => addRoom(l, [0, 0], [1.4, 1.4]));
    expect(editLevel(b, 0, (l) => furnish(l, 0, preset('bedroom')))).toBe(false);
  });
});

describe('moving a whole room', () => {
  const pair = () => { const x = bare(); drop(x.b, 'living', [0, 0]); drop(x.b, 'bedroom', [5.3, 0]); return x; };
  const roomNamed = (l: Level, name: string) => { const s = spaces(l); return s.rooms.findIndex((r) => l.rooms.some((f) => f.name === name && roomHas(r, f.anchor))); };
  it('takes everything along, and leaves the neighbor whole', () => {
    const { lot, b } = pair();
    const was = Object.values(b.levels[0]!.objects).map((o) => o.item).sort();
    const i = roomNamed(b.levels[0]!, 'Bedroom');
    const c = lift(b.levels[0]!, i) as Chunk;
    expect(setDown(b, 0, c, [12, 1], 0, i)).not.toBeNull();
    const l = b.levels[0]!;
    expect(names(l)).toEqual(['Bedroom', 'Living room']);
    expect(Object.values(l.objects).map((o) => o.item).sort()).toEqual(was);
    expect(links(l)).toBe(0);
    // Each has its own way in now.
    expect(doorsOut(l)).toBe(2);
    expect(wedged(l)).toEqual([]);
    expect(validateLot(lot)).toEqual([]);
    const r = spaces(l).rooms[roomNamed(l, 'Bedroom')]!;
    const w = l.walls[r.edges[0]!.wall]![r.edges[0]!.side];
    expect(w).toEqual({ material: 'paint', color: STYLES.find((s) => s.id === 'coast')!.walls });
  });
  it('comes back to where it was', () => {
    const { b } = pair();
    const i = roomNamed(b.levels[0]!, 'Bedroom');
    const c = lift(b.levels[0]!, i) as Chunk;
    setDown(b, 0, c, [12, 1], 1, i);
    const j = roomNamed(b.levels[0]!, 'Bedroom');
    const d = lift(b.levels[0]!, j) as Chunk;
    setDown(b, 0, d, c.middle, 3, j);
    const l = b.levels[0]!;
    expect(spaces(l).rooms).toHaveLength(2);
    expect(links(l)).toBe(1);
    expect(wedged(l)).toEqual([]);
  });
  it('keeps the door when it slides along the wall', () => {
    const { b } = pair();
    const i = roomNamed(b.levels[0]!, 'Bedroom');
    const c = lift(b.levels[0]!, i) as Chunk;
    setDown(b, 0, c, [c.middle[0], c.middle[1] + 0.6], 0, i);
    expect(links(b.levels[0]!)).toBe(1);
    expect(spaces(b.levels[0]!).rooms).toHaveLength(2);
  });
  it('works for every room of the ready-made homes that has no stairs in it', () => {
    let moved = 0;
    for (const doc of [cottage, villa, modern]) for (const k of [0, 1]) {
      const first = loadLot(structuredClone(doc) as never).buildings[0]!.levels[k];
      if (!first) continue;
      spaces(first).rooms.forEach((_, i) => {
        const lot = loadLot(structuredClone(doc) as never);
        const b = lot.buildings[0]!;
        const l0 = b.levels[k]!;
        const c = lift(l0, i, b.levels[k - 1] ?? null);
        if (typeof c === 'string') return;
        const n = Object.keys(l0.objects).length;
        const rooms = spaces(l0).rooms.length;
        const label = `${lot.name} ${k} ${c.finish.name}`;
        expect(setDown(b, k, c, [40, 0], 1, i), label).not.toBeNull();
        const l = b.levels[k]!;
        expect(spaces(l).rooms.length, label).toBe(rooms);
        expect(l.rooms.some((r) => r.name === c.finish.name), label).toBe(true);
        expect(Object.keys(l.objects).length, label).toBeGreaterThanOrEqual(n - 6);
        expect(validateLot(lot), label).toEqual([]);
        moved++;
      });
    }
    expect(moved).toBeGreaterThan(15);
  });
});

describe('styles', () => {
  it('use materials and choices that exist', () => {
    for (const s of STYLES) {
      for (const f of [s.floor, s.wet.floor, s.wood, s.stone, s.metal]) expect(MATERIALS[f.material], `${s.id} ${f.material}`).toBeTruthy();
      for (const [id, spec] of Object.entries(ITEMS)) for (const [slot, f] of Object.entries(wear(id, s))) {
        const part = spec.parts!.find((p) => p.slot === slot)!;
        expect(MATERIALS[f.material]).toBeTruthy();
        expect(Object.keys(options)).toContain(part.options);
      }
    }
  });
  it('dress one room and leave the next alone', () => {
    const { b } = bare();
    drop(b, 'living', [0, 0]);
    drop(b, 'bedroom', [5.3, 0]);
    const before = structuredClone(b.levels[0]!);
    const s = spaces(before);
    const i = s.rooms.findIndex((r) => before.rooms.some((f) => f.name === 'Bedroom' && roomHas(r, f.anchor)));
    editLevel(b, 0, (l) => restyle(l, i, STYLES.find((x) => x.id === 'candy')!));
    const l = b.levels[0]!;
    expect(l.rooms.find((r) => r.name === 'Living room')).toEqual(before.rooms.find((r) => r.name === 'Living room'));
    for (const [id, o] of Object.entries(l.objects)) if (o.item === 'sofa') expect(o).toEqual(before.objects[id]);
    expect(l.rooms.find((r) => r.name === 'Bedroom')!.floor.material).toBe('hex-tile');
    for (const e of s.rooms.find((_, k) => k !== i)!.edges) expect(l.walls[e.wall]![e.side]).toEqual(before.walls[e.wall]![e.side]);
  });
  it('dress a whole home', () => {
    const lot = loadLot(structuredClone(villa) as never);
    restyleHome(lot.buildings[0]!, STYLES[0]!);
    expect(validateLot(lot)).toEqual([]);
  });
});

describe('found by trying to break it', () => {
  it('a room does not land on another when their edges line up', () => {
    const { b } = bare();
    const { c, to } = drop(b, 'living', [0, 0]);
    expect(misfit(b.levels[0]!, spaces(b.levels[0]!), c, [to[0], to[1] + 3], 0)).not.toBeNull();
  });
  it('a loose wall is in the way', () => {
    const { b } = bare();
    editLevel(b, 0, (l) => { addWall(l, [-3, 0.5], [3, 0.5]); });
    expect(misfit(b.levels[0]!, spaces(b.levels[0]!), chunkOf(preset('living'), 2.7), [0, 0], 0)).toBe('A wall is in the way');
  });
  it('a room against a porch keeps its name and style', () => {
    const { b } = bare();
    drop(b, 'porch', [0, 0]);
    const c = chunkOf(preset('bedroom'), 2.7, 'candy');
    const to = dock(b.levels[0]!, c, [0, -4], 0, 0.6, 0.1524);
    const i = setDown(b, 0, c, to, 0)!;
    const l = b.levels[0]!;
    const r = spaces(l).rooms[i]!;
    const doc = l.rooms.find((f) => Math.hypot(f.anchor[0] - r.center[0], f.anchor[1] - r.center[1]) < 2)!;
    expect(doc.name).toBe('Bedroom');
    expect(doc.floor.material).toBe('hex-tile');
  });
});
