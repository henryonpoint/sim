import { describe, expect, it } from 'vitest';
import { drawHome, drawPark, SKINS } from '../src/town/architect';
import { loadLot, validateLot } from '../src/model/lot';
import { stairSound } from '../src/edit/stairs';
import { spaces } from '../src/model/outdoors';
import { AVENUES, SITES, STREETS } from '../src/model/city';
import { drawnFrom, drawnId, emptyTown, frameOf, growTown, mergeTown, placeName, plotAt, PLOT, riverAt, RIVER, siteOf, STREET, toLot, toTown, validateTown, type TownDoc } from '../src/model/town';
import { outline, SIZES } from '../src/town/outline';
import { BRIDGE, buildAvenues, buildLand, buildStreet, spans, type Paint } from '../src/world/streets';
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

describe('the city', () => {
  const town = emptyTown('t', 'Test');
  it('has plots that meet the sidewalk, stay apart and keep off the river', () => {
    expect(validateTown(town)).toEqual([]);
    for (const p of town.plots) for (const depth of [30, 44]) {
      const f = frameOf(p, { size: [18, depth] });
      const front = toTown(f, [3, depth / 2]);
      expect(Math.abs(front[1] - STREETS.find((s) => s.id === siteOf(p).street)!.z)).toBeCloseTo(STREET.plot);
      const q: Vec2 = [4.2, -7];
      toLot(f, toTown(f, q)).forEach((v, i) => expect(v).toBeCloseTo(q[i]!));
    }
    for (const p of town.plots) expect(plotAt(town, p.at)).toBe(p);
    for (let x = -105; x <= 105; x++) expect(riverAt(x) + RIVER + 2.5).toBeLessThan(-STREET.plot - PLOT[1] + 0.01);
  });
  it('names every place outdoors', () => {
    expect(placeName([0, 0])).toBe('Maple Street');
    for (const st of STREETS) expect(placeName([30, st.z + 6])).toBe(st.name);
    for (const a of AVENUES) expect(placeName([a.x, 50])).toBe(a.name);
    expect(placeName([0, riverAt(0)])).toBe('By the river');
  });
  it.each(STREETS.map((s) => [s.name, s] as const))('leaves driveways and walks open on %s, with no lamp or tree in the way', (_, st) => {
    const lots = town.plots.filter((p) => siteOf(p).street === st.id).map((p, i) => { const { lot } = drawHome(i); return { frame: frameOf(p, lot), lot }; });
    const s = buildStreet(st, lots);
    expect(s.paint.position.every(Number.isFinite)).toBe(true);
    expect(s.lamps.length).toBeGreaterThan(6);
    for (const { frame, lot } of lots) for (const w of lot.paths) {
      const [x, z] = toTown(frame, w.points[0]!);
      const same = (v: number) => Math.sign(v - st.z) === Math.sign(z - st.z);
      for (const [lx, lz] of s.lamps) expect(!same(lz) || Math.abs(lx - x) > w.width / 2).toBe(true);
      for (const t of s.trees) if (t.kind !== 'bush') expect(!same(t.at[1]) || Math.abs(t.at[1] - st.z) > 8 || Math.abs(t.at[0] - x) > w.width / 2).toBe(true);
    }
  });
  it('has sidewalks without a gap, and roads without anything in them', () => {
    /** Height of the highest thing lying flat under a point. */
    const ground = (all: Paint[], x: number, z: number) => {
      let y = 0;
      for (const { position: p, normal: n } of all) for (let i = 0; i < p.length; i += 9) {
        if (n[i + 1]! < 0.9 || p[i + 1]! > 0.3) continue;
        const side = (a: number, b: number) => (p[i + b * 3]! - p[i + a * 3]!) * (z - p[i + a * 3 + 2]!) - (p[i + b * 3 + 2]! - p[i + a * 3 + 2]!) * (x - p[i + a * 3]!);
        const [a, b, c] = [side(0, 1), side(1, 2), side(2, 0)];
        if ((a >= 0 && b >= 0 && c >= 0) || (a <= 0 && b <= 0 && c <= 0)) y = Math.max(y, p[i + 1]!);
      }
      return y;
    };
    const all = [...STREETS.map((s) => buildStreet(s, []).paint), buildAvenues().paint];
    const walk = (STREET.verge + STREET.walk) / 2;
    const end = AVENUES[1]!.x;
    const last = STREETS[STREETS.length - 1]!.z;
    // Once round every block, and once round the whole city.
    for (const [x0, x1, z0, z1] of [...STREETS.slice(1).map((s, i) => [-end + walk, end - walk, STREETS[i]!.z + walk, s.z - walk] as const)]) {
      for (let x = x0; x <= x1; x += 3.31) for (const z of [z0, z1]) expect(ground(all, x, z), `${x}, ${z}`).toBeGreaterThan(0.08);
      for (let z = z0; z <= z1; z += 3.31) for (const x of [x0, x1]) expect(ground(all, x, z), `${x}, ${z}`).toBeGreaterThan(0.08);
    }
    for (let x = -end; x <= end; x += 3.31) for (const z of [-walk, last + walk]) expect(ground(all, x, z), `${x}, ${z}`).toBeGreaterThan(0.08);
    for (let z = 0; z <= last; z += 3.31) for (const x of [-end - walk, end + walk]) expect(ground(all, x, z), `${x}, ${z}`).toBeGreaterThan(0.08);
    for (const s of STREETS) for (let x = -end; x <= end; x += 4.13) for (const z of [s.z - 2, s.z + 2]) { const y = ground(all, x, z); expect(y, `${x}, ${z}`).toBeGreaterThan(0.04); expect(y).toBeLessThan(0.08); }
    for (const { solid } of all) for (let i = 0; i < solid.length; i += 3) for (const s of STREETS) if (Math.abs(solid[i]!) < end) expect(Math.abs(solid[i + 2]! - s.z)).toBeGreaterThan(STREET.road + 0.1);
  });
  it('has a river nobody can wade through, with one bridge', () => {
    const { paint } = buildLand(60);
    const crossed = (x: number) => { const z = riverAt(x) + RIVER + 0.3; for (let i = 0; i < paint.solid.length; i += 9) { const xs = [0, 3, 6].map((k) => paint.solid[i + k]!); const zs = [2, 5, 8].map((k) => paint.solid[i + k]!); if (Math.max(...xs) - Math.min(...xs) > 0.2 && Math.min(...xs) <= x && Math.max(...xs) >= x && Math.abs(zs[0]! - z) < 4 && Math.max(...[1, 4, 7].map((k) => paint.solid[i + k]!)) > 2.5) return true; } return false; };
    for (let x = -130; x < 130; x += 4.7) if (Math.abs(x - BRIDGE) > 2) expect(crossed(x), String(x)).toBe(true);
    expect(crossed(BRIDGE)).toBe(false);
    expect(spans(0, 10, [[2, 3], [8, 12]])).toEqual([[0, 2], [3, 8]]);
  });
  it('gives a saved street of ten lots the rest of the city and moves nobody', () => {
    const old: TownDoc = { version: 1, id: 'town', name: 'Mine', here: 's2', plots: emptyTown('x', 'x').plots.slice(0, 10).map((p, i) => ({ ...p, home: i === 4 ? null : `home${i}` })) };
    expect(old.plots.map((p) => p.id)).toEqual(['n1', 'n2', 'n3', 'n4', 'n5', 's1', 's2', 's3', 's4', 's5']);
    const before = structuredClone(old);
    expect(growTown(old).length).toBe(30);
    expect(old.plots.slice(0, 10)).toEqual(before.plots);
    expect(old.plots.map((p) => p.id)).toEqual(SITES.map((q) => q.id));
    expect([old.here, old.name]).toEqual(['s2', 'Mine']);
    expect(growTown(old)).toEqual([]);
  });
  it('keeps what two tabs have placed', () => {
    const base = emptyTown('t', 'T');
    base.plots[0]!.home = 'a'; base.plots[1]!.home = 'b';
    const [ours, theirs] = [structuredClone(base), structuredClone(base)];
    theirs.plots[2]!.home = 'theirs'; theirs.name = 'Renamed';
    ours.plots[3]!.home = 'b'; ours.plots[1]!.home = null;
    const m = mergeTown(theirs, ours, new Set(['n4', 'n2']));
    expect(m.plots.slice(0, 4).map((p) => p.home)).toEqual(['a', null, 'theirs', 'b']);
    expect(m.name).toBe('Renamed');
    // Both moved the same home: the last one to say so is right, and it stands once.
    theirs.plots[5]!.home = 'b'; theirs.plots[1]!.home = null;
    const n = mergeTown(theirs, ours, new Set(['n4', 'n2']));
    expect(validateTown(n)).toEqual([]);
    expect(n.plots[3]!.home).toBe('b');
  });
  it('tells drawn lots from saved ones', () => {
    expect(drawnFrom(drawnId('shops', 12, 'q1'))).toEqual({ zone: 'shops', seed: 12 });
    for (const id of [null, 'home123', 'draw:castles:1:a']) expect(drawnFrom(id)).toBeNull();
  });
  it('packs a home so that the largest parts come first', () => {
    const o = outline(drawHome(2).lot);
    expect(o.upTo.length).toBe(SIZES.length);
    expect(o.upTo[0]).toBe(o.position.length / 3);
    for (let i = 1; i < SIZES.length; i++) expect(o.upTo[i]!).toBeLessThanOrEqual(o.upTo[i - 1]!);
    expect(o.upTo.at(-1)! / 3).toBeLessThan(2500);
    expect(o.upTo.at(-1)! / 3).toBeGreaterThan(400);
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
    const store = {
      entries: all, kept: null as TownDoc | null,
      list: async () => [...all.values()], load: async (id: string) => structuredClone(all.get(id)) ?? null, save: async (e: HomeEntry) => void all.set(e.id, structuredClone(e)),
      remove: async (id: string) => void all.delete(id), removeMade: async (id: string) => { if (all.get(id)?.made) all.delete(id); },
      town: async () => structuredClone(store.kept), keepTown: async (t: TownDoc, changed: ReadonlySet<string>) => void (store.kept = structuredClone(mergeTown(store.kept, t, changed))),
    };
    return store as typeof store & HomeStorage;
  };
  const mine = (id: string): HomeEntry => ({ id, name: id, changed: 1, doc: loadLot(JSON.parse(JSON.stringify(cottage))) as LotDoc });
  const start = async (store: ReturnType<typeof shelf>, id = 'mine') => { const n = new Neighborhood(store, async () => loadLot(JSON.parse(JSON.stringify(empty))), {}); await n.open(mine(id), true); return n; };
  const maple = (n: Neighborhood) => n.town.plots.slice(0, 10);

  it('puts the player in the middle, their other homes nearby, fills the city, and remembers it', async () => {
    const store = shelf();
    await store.save(mine('older'));
    const n = await start(store);
    expect(n.on(n.here)!.id).toBe('mine');
    expect(n.plotOf('older')).not.toBeNull();
    expect(maple(n).filter((p) => p.home).length).toBe(9);
    expect(n.town.plots.filter((p) => p.home).length).toBe(39);
    for (const p of n.town.plots.slice(10)) expect(drawnFrom(p.home)!.zone).toBe(siteOf(p).zone);
    // Lots nobody has touched take no room on the shelf.
    expect(store.entries.size).toBeLessThan(6);
    await store.save(mine('mine'));
    const again = await start(store);
    expect(again.town).toEqual(n.town);
  });
  it('opens a street saved before there was a city, with every home where it was', async () => {
    const store = shelf();
    const old = emptyTown('town', 'Our Street');
    old.plots = old.plots.slice(0, 10);
    for (const [i, id] of [[2, 'mine'], [0, 'a'], [6, 'b'], [9, 'c']] as const) { old.plots[i]!.home = id; await store.save(mine(id)); }
    old.plots[5]!.home = 'drawn'; await store.save({ ...mine('drawn'), made: true });
    store.kept = structuredClone(old);
    const n = await start(store);
    for (const t of [n.town, store.kept!]) {
      expect(t.plots.slice(0, 10)).toEqual(old.plots);
      expect(t.plots.length).toBe(40);
      expect(t.plots.slice(10).every((p) => drawnFrom(p.home))).toBe(true);
      expect([t.name, t.here]).toEqual(['Our Street', 'n3']);
    }
    expect([...store.entries.keys()].sort()).toEqual(['a', 'b', 'c', 'drawn', 'mine']);
  });
  it('draws an untouched lot again just as it was, and keeps it once it is changed', async () => {
    const store = shelf();
    const n = await start(store);
    await store.save(mine('mine'));
    const p = n.plot('elm-n2');
    const first = (await n.latest(p))!;
    expect(first.made).toBe(true);
    expect(store.entries.has(first.id)).toBe(false);
    n.move(p); n.move(n.plot('n3'));
    expect(n.on(p)).toBeNull();
    const second = (await n.latest(p))!;
    expect(second.name).toBe(first.name);
    expect(second.doc.buildings[0]!.levels.length).toBe(first.doc.buildings[0]!.levels.length);
    const { made: _, ...own } = second;
    await store.save({ ...own, name: 'Changed', changed: Date.now() });
    // Both this visit and the next one find the changed home, and new neighbors leave it alone.
    expect((await n.latest(p))!.name).toBe('Changed');
    const again = await start(store);
    expect(again.madeOn(again.plot('elm-n2'))).toBe(false);
    await again.refresh('elm');
    expect(again.plot('elm-n2').home).toBe(second.id);
    expect(again.nameOf(again.plot('elm-n2'))).toBe('Changed');
  });
  it('gives every drawn home a name of its own', async () => {
    const n = await start(shelf());
    for (const p of n.town.plots.slice(10, 26)) await n.latest(p);
    const names = n.town.plots.slice(10, 26).map((p) => n.nameOf(p));
    expect(new Set(names).size).toBe(names.length);
  });
  it('replaces only what the player never touched, on one street at a time', async () => {
    const store = shelf();
    await store.save(mine('older'));
    const n = await start(store);
    n.entries.set('green', { ...mine('green'), made: true, doc: drawPark(1) });
    n.place(n.plot('s3'), 'green');
    const s1 = (await n.latest(n.plot('s1')))!;
    const touched: HomeEntry = { ...s1, made: undefined };
    n.update(touched);
    await store.save(touched);
    const before = structuredClone(n.town.plots);
    const done = await n.refresh('maple');
    expect(done.length).toBeGreaterThan(3);
    for (const id of ['mine', 'older', 'green', s1.id]) expect(n.plotOf(id)).not.toBeNull();
    expect(validateTown(n.town)).toEqual([]);
    expect(maple(n).every((p) => p.home)).toBe(true);
    for (const p of done) expect(p.home).not.toBe(before.find((q) => q.id === p.id)!.home);
    expect(n.town.plots.slice(10)).toEqual(before.slice(10));
  });
  it('never deletes or moves a home that was built on in another tab', async () => {
    const store = shelf();
    const n = await start(store);
    await store.save(mine('mine'));
    const at = n.town.plots.filter((p) => n.madeOn(p) && siteOf(p).zone !== 'downtown');
    const [a, b] = [at[0]!, at[1]!];
    // Another tab saves both; this one still believes the game drew them.
    for (const p of [a, b]) { const e = n.on(p) ?? (await n.drawEntry(p.home!))!; await store.save({ ...e, made: undefined, name: 'My dream house', changed: Date.now() + 5 }); }
    const [first, second] = [a.home!, b.home!];
    await n.sync(b);
    n.place(b, (await n.make({ surprise: true }, b)).id);
    await n.refresh();
    expect(store.entries.get(first)?.name).toBe('My dream house');
    expect(store.entries.get(second)?.name).toBe('My dream house');
    expect(a.home).toBe(first);
  });
  it('sees what another tab put on a lot before touching it', async () => {
    const store = shelf();
    const one = await start(store);
    await store.save(mine('mine'));
    const two = await start(store);
    await store.save(mine('villa'));
    two.place(two.plot('main-s2'), (await two.make({ home: 'villa' }, two.plot('main-s2'))).id);
    // The first tab writes something of its own meanwhile.
    one.place(one.plot('elm-n1'), null);
    expect(store.kept!.plots.find((p) => p.id === 'main-s2')!.home).toBe('villa');
    expect(store.kept!.plots.find((p) => p.id === 'elm-n1')!.home).toBeNull();
    await one.refresh('main');
    expect(one.plot('main-s2').home).toBe('villa');
    expect(store.kept!.plots.find((p) => p.id === 'main-s2')!.home).toBe('villa');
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
    const e = await n.make({ surprise: true }, other);
    expect(n.place(other, e.id)!.id).toBe('mine');
    expect(await store.load('mine')).not.toBeNull();
    expect(validateTown(n.town)).toEqual([]);
  });
});
