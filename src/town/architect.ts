import { dressFront } from '../edit/front';
import { addLevel } from '../edit/plan';
import { PRESETS, furnish } from '../edit/whole';
import { spaces } from '../model/outdoors';
import { contains } from '../model/rooms';
import { ITEMS } from '../catalog/items';
import type { Finish, LotDoc, Roof, Vec2 } from '../model/types';
import { Draft, paint } from './draft';

/**
 * Draws whole homes from a number: rooms, doors, windows, roof, furniture and garden.
 * The same number always gives the same home, and each one is an ordinary document
 * that opens in the editor like any other.
 */
export type Rnd = () => number;
export const dice = (seed: number): Rnd => { let s = (Math.abs(Math.round(seed)) * 48271 + 11) % 2147483647 || 7; for (let i = 0; i < 4; i++) s = (s * 16807) % 2147483647; return () => ((s = (s * 16807) % 2147483647) - 1) / 2147483646; };

interface Skin {
  name: string;
  walls: Finish;
  /** Upper floor, when it differs. */
  upper?: Finish;
  trim: string;
  door: string;
  shutters: string | false;
  window: string;
  front: string;
  roof: Pick<Roof, 'type' | 'pitch' | 'overhang' | 'finish'>;
  columns: string;
  foundation: Finish;
  /** Styles for the shared rooms, then for bedrooms. */
  inside: [string, string, string];
}
const roof = (type: Roof['type'], pitch: number, material: string, color: string, overhang = 0.45): Skin['roof'] => ({ type, pitch, overhang, finish: paint(material, color) });
const BASE = paint('concrete', '#a7a196');

/** Outsides that look good together. */
export const SKINS: Skin[] = [
  { name: 'Bluebell House', walls: paint('siding', '#7fa3b8'), trim: '#f7f4ec', door: '#e0b04a', shutters: '#f4f1e9', window: 'hung', front: 'craftsman', roof: roof('gable', 0.62, 'shingles', '#5a5f6b'), columns: 'square', foundation: BASE, inside: ['coast', 'nordic', 'rose'] },
  { name: 'Brick House', walls: paint('brick', '#a4573f'), trim: '#f4f1e9', door: '#27394f', shutters: '#2b3a44', window: 'hung', front: 'panel', roof: roof('hip', 0.55, 'shingles', '#4d4a50'), columns: 'round', foundation: paint('stone', '#cfc5b2'), inside: ['farm', 'night', 'garden'] },
  { name: 'Buttercup Cottage', walls: paint('siding', '#ecd088'), trim: '#fffaf0', door: '#4a7f8c', shutters: '#6f9aa0', window: 'hung', front: 'craftsman', roof: roof('gable', 0.7, 'shingles', '#75604f'), columns: 'square', foundation: BASE, inside: ['sunny', 'coast', 'candy'] },
  { name: 'White Farmhouse', walls: paint('siding', '#f4f2ea'), trim: '#fbfaf5', door: '#9c4a3c', shutters: '#33383a', window: 'hung', front: 'craftsman', roof: roof('gable', 0.75, 'metal-roof', '#4c5458'), columns: 'square', foundation: BASE, inside: ['farm', 'nordic', 'garden'] },
  { name: 'Sage House', walls: paint('siding', '#a3b18f'), upper: paint('siding', '#dfe0cb'), trim: '#f7f4ec', door: '#7a3f35', shutters: false, window: 'casement', front: 'craftsman', roof: roof('gable', 0.5, 'shingles', '#665a4e', 0.6), columns: 'square', foundation: paint('stone', '#bfb5a2'), inside: ['garden', 'farm', 'sunny'] },
  { name: 'Rose House', walls: paint('stucco', '#e6b3a4'), trim: '#fbf5ec', door: '#5d7562', shutters: '#5d7562', window: 'shuttered', front: 'panel', roof: roof('hip', 0.42, 'roof-tile', '#b5633f', 0.55), columns: 'round', foundation: paint('stone', '#cfc0a3'), inside: ['rose', 'tuscan', 'plum'] },
  { name: 'Slate House', walls: paint('stone', '#c9c2b4'), upper: paint('siding', '#5d6d78'), trim: '#f4f1e9', door: '#c0803a', shutters: false, window: 'casement', front: 'craftsman', roof: roof('hip', 0.5, 'shingles', '#474b52'), columns: 'square', foundation: paint('stone', '#bfb5a2'), inside: ['nordic', 'loft', 'night'] },
  { name: 'Plum Cottage', walls: paint('siding', '#a98aa3'), trim: '#fbf7f2', door: '#e6c36a', shutters: '#fbf7f2', window: 'hung', front: 'panel', roof: roof('gable', 0.66, 'shingles', '#54505f'), columns: 'square', foundation: BASE, inside: ['plum', 'rose', 'candy'] },
];

const between = (r: Rnd, a: number, b: number, step = 0.2): number => Math.round((a + r() * (b - a)) / step) * step;
const pick = <T,>(r: Rnd, list: readonly T[]): T => list[Math.min(list.length - 1, Math.floor(r() * list.length))]!;

/** A home of one or two floors around a central hall. */
export function drawHome(seed: number, skin: Skin = SKINS[Math.abs(seed) % SKINS.length]!): { lot: LotDoc; name: string; missed: string[] } {
  const r = dice(seed + 101);
  const d = new Draft();
  const { lot, b } = d;
  const missed: string[] = [];
  const tall = !/Cottage/.test(skin.name);
  const m = r() < 0.5 ? 1 : -1;
  const X = (x: number) => x * m;
  const at = (x: number, z: number): Vec2 => [X(x), z];

  Object.assign(lot, { id: `lot-made-${seed}`, name: skin.name });
  b.name = skin.name;
  b.foundation = { ...skin.foundation };
  const trim = paint('trim-paint', skin.trim);
  b.roofs = [{ id: 'r1', ridge: 'auto', ...structuredClone(skin.roof), trim, soffit: trim }];
  b.roofs.push({ ...structuredClone(b.roofs[0]!), id: 'low', low: true, type: 'shed', pitch: 0.26, overhang: 0.35 });

  // The plan, seen from the street side: hall in the middle, a wing on either side.
  const hall = 3.4;
  const [left, right] = [between(r, 4.6, 5.6), between(r, 4.4, 5.2)];
  const [x0, x1, x2, x3] = [-hall / 2 - left, -hall / 2, hall / 2, hall / 2 + right];
  const deep = between(r, 8.8, 9.6);
  const [zb, zf] = [-deep / 2, deep / 2];
  const [cutL, cutR] = [between(r, -0.8, -0.2), between(r, -0.8, 0)];
  const main = (floor: number) => {
    if (!floor) d.room(at(x0, zb), at(x3, zf));
    d.line(at(x1, zb), at(x1, zf));
    d.line(at(x2, zb), at(x2, zf));
    d.line(at(x0, cutL), at(x1, cutL));
    d.line(at(x2, cutR), at(x3, cutR));
  };
  d.level.wallHeight = 2.9;
  main(0);
  d.outside(skin.walls);
  if (tall) {
    addLevel(b);
    d.on(1);
    d.level.wallHeight = 2.7;
    main(1);
    d.outside(skin.upper ?? skin.walls);
  }

  // Front porch: the whole width, or just around the door.
  d.on(0);
  const wide = r() < 0.55;
  const [p0, p1] = wide ? [x0, x3] : [x1 - 0.6, x2 + 0.6];
  const out = zf + (wide ? 2.4 : 2);
  d.room(at(p0, zf), at(p1, out));
  d.edge('columns', skin.columns, at((p0 + p1) / 2, out), at(p0, (zf + out) / 2), at(p1, (zf + out) / 2));

  if (tall) d.edit((l) => { l.stairs = { main: { position: at(x1 + 0.06 + 0.58, 0.05), rotation: 0, width: 1.1, run: 3.8, finishes: {} } }; });

  // Doors. The front one stands clear of the stairs.
  const frame = skin.trim;
  const wood = '#efe9dc';
  const doorAt = tall ? x1 + 2.3 : 0;
  d.opening(skin.front, at(doorAt, zf), { color: skin.door, frame });
  d.opening('archway', at(x1, zf - 1.45), { width: 1.5, height: 2.3, frame });
  d.opening('archway', at(x2, zf - 1.7), { width: 1.5, height: 2.3, frame });
  d.opening('panel', at(x2, zb + 1.1), { color: wood, frame });
  d.opening('archway', at((x0 + x1) / 2 + left * 0.22, cutL), { width: 1.3, height: 2.3, frame });
  d.opening('french', at(tall ? 0.45 : 0, zb), { color: skin.trim, frame });
  if (tall) {
    d.on(1);
    d.opening('panel', at(x1, zf - 1.1), { color: wood, frame });
    d.opening('panel', at(x1, zb + 0.75), { color: wood, frame });
    d.opening('panel', at(x2, zf - 1.3), { color: wood, frame });
    d.opening('panel', at(x2, zb + 1.2), { color: wood, frame });
  }

  // Windows line up from floor to floor.
  const pane = (x: number, z: number, wet = false) => d.opening(wet ? 'small' : skin.window, at(x, z), { frame, ...(skin.shutters && !wet ? { shutters: skin.shutters } : {}) });
  const floors = tall ? [0, 1] : [0];
  for (const f of floors) {
    d.on(f);
    const two = left > 5 && skin.window !== 'casement';
    for (const t of two ? [0.28, 0.72] : [0.5]) pane(x0 + left * t, zf);
    for (const t of right > 4.9 && skin.window !== 'casement' ? [0.28, 0.72] : [0.5]) pane(x2 + right * t, zf);
    if (f) { pane(0.35, zf); pane(0.45, zb); }
    pane(x0 + left * 0.42, zb);
    pane(x0, (cutL + zf) / 2);
    pane(x3, (cutR + zf) / 2);
    pane(x0, (cutL + zb) / 2);
    pane(x3, (cutR + zb) / 2 + (f ? 0 : 0.2), !tall || f === 1);
  }

  const styled = (f: number, name: string) => { d.on(f); d.finish(at(1.2, 0.2), name, { floor: paint('oak-floor', '#e8dcc8'), walls: paint('paint', f ? '#efe9dc' : '#f3efe4') }); };
  styled(0, 'Hall');
  if (tall) styled(1, 'Landing');

  // Rooms were given names as they were drawn; the furniture decides better ones.
  for (const l of b.levels) l.rooms.forEach((x, i) => { if (x.name !== 'Hall' && x.name !== 'Landing' && !/Porch/.test(x.name ?? '')) x.name = `Room ${i + 1}`; });
  // What each room is for, with something else to try when the first does not fit.
  const [shared, rest, spare] = skin.inside;
  const rooms: [number, Vec2, string[], string][] = [
    [0, at((x0 + x1) / 2, (cutL + zf) / 2), ['living', 'den'], shared],
    [0, at((x0 + x1) / 2, (cutL + zb) / 2), left > 5 ? ['island', 'kitchen'] : ['kitchen', 'island'], shared],
    [0, at((x2 + x3) / 2, (cutR + zf) / 2), tall ? ['dining', 'library'] : ['bedroom', 'guest'], tall ? shared : rest],
    [0, at((x2 + x3) / 2, (cutR + zb) / 2), tall ? [pick(r, ['library', 'study']), 'study', 'den'] : ['bathroom'], tall ? spare : rest],
    ...(tall ? ([
      [1, at((x0 + x1) / 2, (cutL + zf) / 2), ['bedroom', 'suite', 'guest'], rest],
      [1, at((x0 + x1) / 2, (cutL + zb) / 2), [r() < 0.6 ? 'kids' : 'study', 'study', 'guest'], r() < 0.5 ? 'candy' : spare],
      [1, at((x2 + x3) / 2, (cutR + zf) / 2), ['guest', 'bedroom', 'kids'], spare],
      [1, at((x2 + x3) / 2, (cutR + zb) / 2), ['spa', 'bathroom'], rest],
    ] as [number, Vec2, string[], string][]) : []),
  ];
  for (const [f, p, wants, look] of rooms) {
    d.on(f);
    const below = b.levels[f - 1] ?? null;
    const done = wants.some((id) => {
      const preset = PRESETS.find((x) => x.id === id)!;
      let good = false;
      d.edit((l) => { const i = spaces(l).rooms.findIndex((q) => contains(q.polygon, p)); good = i >= 0 && furnish(l, i, preset, look, below); });
      return good;
    });
    if (!done) missed.push(`floor ${f}: ${wants.join(' or ')}`);
  }
  // The halls: a light and something green.
  d.on(0);
  const place = (item: string, x: number, z: number, turn = 0) => { const n = d.trouble.length; const had = new Set(Object.keys(d.level.objects)); d.put(item, X(x), z, turn); if (d.trouble.length > n) { d.trouble.length = n; for (const k of Object.keys(d.level.objects)) if (!had.has(k)) delete d.level.objects[k]; } };
  place('ceiling-light', 0.8, 0.4);
  place('plant-floor', x2 - 0.45, 0.5);
  if (tall) { d.on(1); place('ceiling-light', 0.8, 0.4); place('plant-floor', x2 - 0.45, 0.2); }

  // Something to sit on where the porch has room for it, pots where it does not.
  d.on(0);
  const porch = at((p0 + p1) / 2, (zf + out) / 2);
  let seated = false;
  d.edit((l) => { const i = spaces(l).rooms.findIndex((q) => contains(q.polygon, porch)); seated = furnish(l, i, PRESETS.find((x) => x.id === 'porch')!, shared, null); });
  if (!seated) for (const x of [p0 + 0.55, p1 - 0.55]) place('ball-pot', x, zf + 0.55);

  garden(d, r, [X(x0), X(x3)].sort((p, q) => p - q) as Vec2, [zb, out], m);
  // A walk to the door and hollies beside it, then the way for the car.
  const drive = lot.paths;
  lot.paths = [];
  dressFront(lot);
  lot.paths.push(...drive);
  missed.push(...d.trouble);
  return { lot, name: skin.name, missed };
}

/** A driveway, trees at the corners and one reason to go out the back door. */
function garden(d: Draft, r: Rnd, [w, e]: Vec2, [back, front]: Vec2, m: number): void {
  const { lot } = d;
  const [hx, hz] = [lot.size[0] / 2, lot.size[1] / 2];
  const side = m;
  const edge = side > 0 ? e : -w;
  const drive = Math.min(hx - 2.4, edge + 2.9);
  lot.paths = [{ id: 'drive', points: [[side * drive, hz], [side * drive, -1]], width: 3.4, finish: paint('concrete', pick(r, ['#bdb9b1', '#c4b8a4', '#a9a49b'])) }];
  const tree = (species: string, x: number, z: number, scale: number) => ({ species, position: [Math.round(x * 10) / 10, Math.round(z * 10) / 10] as Vec2, scale: Math.round(scale * 100) / 100, rotation: Math.round(r() * 62) / 10, variant: r() < 0.5 ? 0 : 1 });
  lot.plants = [
    tree('live-oak', -side * (hx - 3 - r() * 2), hz - 6 - r() * 3, 0.85 + r() * 0.2),
    tree('live-oak', (r() < 0.5 ? -1 : 1) * (hx - 4 - r() * 3), -hz + 4 + r() * 3, 0.95 + r() * 0.3),
    tree('crape-myrtle', -side * (4 + r() * 3), -hz + 3 + r() * 2, 0.9 + r() * 0.25),
    tree('crape-myrtle', side * (3 + r() * 4), -hz + 3.5 + r() * 2, 0.9 + r() * 0.25),
  ];
  d.on(0);
  const lawn = (item: string, x: number, z: number, turn = 0) => d.put(item, x, z, turn);
  const kind = Math.floor(r() * 3);
  const z = back - 6.2;
  if (kind === 0) {
    lawn('pool-small', 0, z);
    for (const x of [-3.4, 3.4]) lawn('lounger', x, z, 0);
    lawn('parasol', -5, z);
  } else if (kind === 1) {
    lawn('fire-pit', 0, z);
    for (const a of [0.2, 1.9, 3.6, 5.1]) lawn('garden-chair', Math.sin(a) * 2, z + Math.cos(a) * 2, a + Math.PI);
  } else {
    lawn('garden-table', 0, z);
    for (const x of [-0.6, 0.6]) { lawn('dining-chair', x, z - 0.85, 0); lawn('dining-chair', x, z + 0.85, Math.PI); }
    lawn('parasol', 2.6, z);
    for (const x of [-4, -2.6]) lawn('planter', x, z - 2.4, 0);
  }
  // Some front yards have a hedge along the sidewalk, open at the walk and the driveway.
  if (r() < 0.5) for (let x = -hx + 1.5; x < hx - 1; x += 1.7) if (Math.abs(x) > 2.6 && Math.abs(x - side * drive) > 2.9) lawn('hedge', x, hz - 0.9);
  else for (const x of [w + 0.8, w + 2, e - 2, e - 0.8]) lawn('flower-pot', x, front + 0.6);
  if (ITEMS['garden-lamp']) for (const k of [0, 1, 2]) lawn('garden-lamp', side * (drive - 2.1), front + 3 + k * 4);
}

/** A small green with a fountain, benches and shade: the park. */
export function drawPark(seed: number): LotDoc {
  const r = dice(seed + 7);
  const d = new Draft();
  const { lot } = d;
  Object.assign(lot, { id: 'lot-park', name: 'Fountain Green' });
  d.b.name = 'Fountain Green';
  const gravel = paint('concrete', '#d2c4a8');
  const ring: Vec2[] = Array.from({ length: 13 }, (_, i): Vec2 => [Math.sin((i / 12) * Math.PI * 2) * 5.4, Math.cos((i / 12) * Math.PI * 2) * 5.4]);
  lot.paths = [
    { id: 'ring', points: ring, width: 1.7, finish: gravel },
    { id: 'south', points: [[0, 22], [0, 6.1]], width: 2.2, finish: gravel },
    { id: 'north', points: [[0, -6.1], [0, -20]], width: 1.8, finish: gravel },
    { id: 'west', points: [[-6.1, 0], [-18, 0]], width: 1.8, finish: gravel },
    { id: 'east', points: [[6.1, 0], [18, 0]], width: 1.8, finish: gravel },
  ];
  d.put('fountain', 0, 0);
  for (const a of [0.785, 2.356, 3.927, 5.498]) { d.put('garden-sofa', Math.sin(a) * 7.6, Math.cos(a) * 7.6, a + Math.PI); d.put('flower-pot', Math.sin(a + 0.26) * 7.7, Math.cos(a + 0.26) * 7.7, 0); d.put('flower-pot', Math.sin(a - 0.26) * 7.7, Math.cos(a - 0.26) * 7.7, 0); }
  for (const x of [-1.9, 1.9]) for (const z of [9, 13, 17]) d.put('garden-lamp', x, z);
  for (const s of [-1, 1]) for (const x of [4, 6.2, 8.4, 10.6, 12.8, 15]) d.put('hedge', s * x, 20.6, 0);
  for (const s of [-1, 1]) { d.put('garden-table', s * 13.5, -9, 0); for (const x of [-0.6, 0.6]) { d.put('dining-chair', s * 13.5 + x, -9.85, 0); d.put('dining-chair', s * 13.5 + x, -8.15, Math.PI); } }
  lot.plants = ([['live-oak', -12, 12], ['live-oak', 12.5, 11], ['live-oak', -9.5, -13], ['live-oak', 9, -14.5], ['crape-myrtle', -17, 3.5], ['crape-myrtle', 17, 3.5], ['crape-myrtle', -17, -4], ['crape-myrtle', 17, -4], ['crape-myrtle', -4, -19], ['crape-myrtle', 4, -19]] as [string, number, number][])
    .map(([species, x, z], i) => ({ species, position: [x, z] as Vec2, scale: 0.9 + r() * 0.3, rotation: r() * 6, variant: i % 2 }));
  return lot;
}
