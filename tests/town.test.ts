import { describe, expect, it } from 'vitest';
import { drawHome, drawPark, SKINS } from '../src/town/architect';
import { loadLot, validateLot } from '../src/model/lot';
import { stairSound } from '../src/edit/stairs';
import { spaces } from '../src/model/outdoors';
import { emptyTown, frameOf, plotAt, PLOT, riverAt, RIVER, STREET, toLot, toTown, validateTown } from '../src/model/town';
import { buildStreets } from '../src/world/streets';
import { facade } from '../src/world/facade';
import { Neighborhood } from '../src/town/neighborhood';
import type { HomeEntry, HomeStorage } from '../src/storage/homes';
import type { LotDoc, Vec2 } from '../src/model/types';
import cottage from '../src/content/cottage.json';
import villa from '../src/content/villa.json';
import empty from '../src/content/empty-lot.json';

describe('homes drawn from a number', () => {
  it.each(Array.from({ length: 24 }, (_, i) => i))('number %i is whole, furnished and has stairs that lead somewhere', (seed) => {
    const { lot, missed } = drawHome(seed);
    expect(missed).toEqual([]);
    expect(validateLot(lot)).toEqual([]);
    const b = loadLot(JSON.parse(JSON.stringify(lot))).buildings[0]!;
    for (const s of Object.values(b.levels[0]!.stairs ?? {})) expect(stairSound(b, 0, s)).toBe(true);
    expect(spaces(b.levels[0]!).rooms.length).toBe(6);
    for (const l of b.levels) expect(l.rooms.map((x) => x.name).filter((n) => / \d+$/.test(n ?? '') || !n)).toEqual([]);
    for (const l of b.levels) expect(Object.keys(l.objects).length).toBeGreaterThan(20);
  });
  it('comes out the same every time', () => {
    const shape = (n: number) => { const { lot } = drawHome(n); return lot.buildings[0]!.levels.map((l) => Object.values(l.objects).map((o) => [o.item, o.position])); };
    expect(shape(5)).toEqual(shape(5));
    expect(SKINS.length).toBe(8);
  });
  it('lays out the park', () => expect(validateLot(drawPark(1))).toEqual([]));
});

describe('the street', () => {
  const town = emptyTown('t', 'Test');
  it('has plots that meet the sidewalk, stay apart and keep off the river', () => {
    expect(validateTown(town)).toEqual([]);
    for (const p of town.plots) for (const depth of [30, 44]) {
      const f = frameOf(p, { size: [18, depth] });
      const front = toTown(f, [3, depth / 2]);
      expect(Math.abs(front[1])).toBeCloseTo(STREET.plot);
      const q: Vec2 = [4.2, -7];
      toLot(f, toTown(f, q)).forEach((v, i) => expect(v).toBeCloseTo(q[i]!));
    }
    for (const p of town.plots) expect(plotAt(town, p.at)).toBe(p);
    for (let x = -105; x <= 105; x++) expect(riverAt(x) + RIVER + 2.5).toBeLessThan(-STREET.plot - PLOT[1] + 0.01);
  });
  it('leaves driveways and walks open, with no lamp or tree in the way', () => {
    const lots = town.plots.map((p, i) => { const { lot } = drawHome(i); return { frame: frameOf(p, lot), lot }; });
    const s = buildStreets(lots, 40);
    expect(s.paint.position.every(Number.isFinite)).toBe(true);
    for (const { frame, lot } of lots) for (const w of lot.paths) {
      const [x, z] = toTown(frame, w.points[0]!);
      for (const [lx, lz] of s.lamps) expect(Math.sign(lz) !== Math.sign(z) || Math.abs(lx - x) > w.width / 2).toBe(true);
      for (const t of s.trees) if (t.kind !== 'bush') expect(Math.sign(t.at[1]) !== Math.sign(z) || Math.abs(t.at[1]) > 8 || Math.abs(t.at[0] - x) > w.width / 2).toBe(true);
    }
  });
  it('shows any home in few triangles, with something to bump into', () => {
    for (const doc of [cottage, villa, drawHome(3).lot, drawPark(1)]) {
      const f = facade(loadLot(JSON.parse(JSON.stringify(doc))));
      expect(f.position.length / 9).toBeGreaterThan(1000);
      expect(f.position.length / 9).toBeLessThan(25000);
      expect([...f.position, ...f.normal, ...f.color].every(Number.isFinite)).toBe(true);
    }
    expect(facade(loadLot(JSON.parse(JSON.stringify(empty)))).position.length).toBe(0);
  });
});

describe('who lives where', () => {
  const shelf = () => {
    const all = new Map<string, HomeEntry>();
    const store = { entries: all, kept: null as unknown, list: async () => [...all.values()], load: async (id: string) => all.get(id) ?? null, save: async (e: HomeEntry) => void all.set(e.id, structuredClone(e)), remove: async (id: string) => void all.delete(id), removeMade: async (id: string) => { if (all.get(id)?.made) all.delete(id); }, town: async () => store.kept as never, keepTown: async (t: unknown) => void (store.kept = t) };
    return store as typeof store & HomeStorage;
  };
  const mine = (id: string): HomeEntry => ({ id, name: id, changed: 1, doc: loadLot(JSON.parse(JSON.stringify(cottage))) as LotDoc });
  const start = async (store: ReturnType<typeof shelf>, id = 'mine') => { const n = new Neighborhood(store, async () => loadLot(JSON.parse(JSON.stringify(empty))), {}); await n.open(mine(id), true); return n; };

  it('puts the player in the middle, their other homes nearby, and remembers it', async () => {
    const store = shelf();
    await store.save(mine('older'));
    const n = await start(store);
    expect(n.on(n.here)!.id).toBe('mine');
    expect(n.plotOf('older')).not.toBeNull();
    expect(n.town.plots.filter((p) => p.home).length).toBe(9);
    await store.save(mine('mine'));
    const again = await start(store);
    expect(again.town).toEqual(n.town);
  });
  it('replaces only what the player never touched', async () => {
    const store = shelf();
    await store.save(mine('older'));
    const n = await start(store);
    n.plot('s3').home = n.entries.set('green', { ...mine('green'), made: true, doc: drawPark(1) }).get('green')!.id;
    const s1 = n.on(n.plot('s1'))!;
    const touched: HomeEntry = { ...s1, made: undefined };
    n.update(touched);
    await store.save(touched);
    await n.refresh();
    const names = n.town.plots.map((p) => n.on(p)!.name);
    expect(names.filter((x, i) => x !== 'New home' && names.indexOf(x) !== i)).toEqual([]);
    for (const id of ['mine', 'older', 'green', s1.id]) expect(n.plotOf(id)).not.toBeNull();
    expect(validateTown(n.town)).toEqual([]);
    expect(n.town.plots.every((p) => p.home)).toBe(true);
  });
  it('never deletes or moves a home that was built on in another tab', async () => {
    const store = shelf();
    const n = await start(store);
    await store.save(mine('mine'));
    const at = n.town.plots.filter((p) => n.on(p)?.made);
    const [a, b] = [at[0]!, at[1]!];
    // Another tab saves both; this one still believes the game drew them.
    for (const p of [a, b]) await store.save({ ...n.on(p)!, made: undefined, name: 'My dream house', changed: Date.now() + 5 });
    const [first, second] = [a.home!, b.home!];
    n.place(b, (await n.make({ surprise: true })).id);
    await n.refresh();
    expect(store.entries.get(first)?.name).toBe('My dream house');
    expect(store.entries.get(second)?.name).toBe('My dream house');
    expect(a.home).toBe(first);
  });
  it('leaves the saved street alone when it can not be read', async () => {
    const store = shelf();
    await start(store);
    await store.save(mine('mine'));
    const [kept, size] = [JSON.stringify(store.kept), store.entries.size];
    const read = store.town;
    store.town = async () => { throw new Error('busy'); };
    const n = await start(store);
    await n.refresh();
    expect(n.town.plots.filter((p) => p.home).length).toBeGreaterThan(5);
    store.town = read;
    expect(JSON.stringify(store.kept)).toBe(kept);
    expect(store.entries.size).toBe(size);
  });
  it('never lets one home stand twice, and keeps the player\'s own when it makes room', async () => {
    const store = shelf();
    const n = await start(store);
    await store.save(mine('mine'));
    const { here } = n;
    const other = n.plot('n1');
    n.place(other, 'mine');
    expect(here.home).toBeNull();
    const e = await n.make({ surprise: true });
    expect(n.place(other, e.id)!.id).toBe('mine');
    expect(await store.load('mine')).not.toBeNull();
    expect(validateTown(n.town)).toEqual([]);
  });
});
