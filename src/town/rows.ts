import { addLevel } from '../edit/plan';
import type { Finish, PlacedObject, Vec2 } from '../model/types';
import { dice, type Rnd } from './architect';
import { Draft, paint } from './draft';
import type { Drawn } from './draw';
import { furnishAt } from './shops';

/**
 * Draws a lot of Elm Street: townhouses wall to wall, each with its own stoop, stairs
 * and back garden, and every fifth time a playground. A row is one house to the editor.
 */
interface Face { wall: Finish; trim: string; door: string; window: 'hung' | 'casement' | 'arched' | 'hung-plain'; shutters: string | false; bloom: string }
const face = (wall: Finish, trim: string, door: string, window: Face['window'], shutters: string | false, bloom: string): Face => ({ wall, trim, door, window, shutters, bloom });
/** Warm brick and stone, with a painted front now and then. */
const FACES: Face[] = [
  face(paint('stone', '#a87f66'), '#ead9c0', '#2f4a46', 'hung', false, '#e9e4da'),
  face(paint('brick', '#b2583f'), '#f4ecdc', '#27394f', 'hung', false, '#e0a13f'),
  face(paint('stucco', '#e8cfa6'), '#fbf5e8', '#8a4438', 'arched', '#6f8f86', '#c9503f'),
  face(paint('brick', '#8c4f43'), '#e9dcc4', '#d2a03f', 'hung', false, '#d2648a'),
  face(paint('stone', '#d3c3a4'), '#f7f0e0', '#5b7a62', 'casement', false, '#d2648a'),
  face(paint('brick', '#c98f70'), '#f7efe2', '#7a3f4d', 'hung', '#4d5f58', '#e9e4da'),
  face(paint('stucco', '#c98b7a'), '#fbf3ea', '#3f6d86', 'hung', false, '#e0a13f'),
  face(paint('brick', '#a4684c'), '#efe2c8', '#3f7d74', 'arched', false, '#c9503f'),
];
const NAMES = ['Chestnut Row', 'Fiddler Row', 'Copper Row', 'Marigold Row', 'Lantern Row', 'Plumtree Row', 'Clover Row', 'Sparrow Row'];
const GREENS = ['Tumble Green', 'Acorn Playground', 'Hopscotch Green', 'Puddle Park'];
const LOOKS: [string, string][] = [['farm', 'rose'], ['nordic', 'coast'], ['tuscan', 'garden'], ['loft', 'night'], ['sunny', 'candy'], ['coast', 'nordic'], ['plum', 'rose'], ['garden', 'sunny']];
export const isPlayground = (seed: number): boolean => ((Math.round(seed) % 5) + 5) % 5 === 3;

/** Width of the hall and stairs along one side of a house, and how deep a house is. */
const HALL = 2.4;
const DEEP = 10.8;
const SPLIT = 5.6;
const FRONT = 17.4;
interface House { a: number; w: number; floors: number; flip: boolean; face: Face; look: [string, string] }
const xOf = (h: House, u: number): number => h.a + (h.flip ? h.w - u : u);
const at = (h: House, u: number, v: number): Vec2 => [xOf(h, u), FRONT - v];

export function drawRow(seed: number): Drawn {
  if (isPlayground(seed)) return drawPlayground(seed);
  const r = dice(seed + 701);
  const d = new Draft();
  const { lot, b } = d;
  const missed: string[] = [];
  const name = NAMES[Math.abs(seed) % NAMES.length]!;
  Object.assign(lot, { id: `lot-row-${seed}`, name });
  b.name = name;
  const count = [3, 4, 2][Math.abs(seed) % 3]!;
  const wide = count === 4 ? 8.2 : count === 3 ? 9.4 : 10.4;
  const widths = Array.from({ length: count }, () => Math.round((wide + r() * 0.8) * 10) / 10);
  const total = widths.reduce((t, w) => t + w, 0);
  let x = Math.round(-total * 5) / 10;
  const shift = Math.floor(r() * 8);
  const tall = Math.floor(r() * count);
  const houses = widths.map((w, i): House => {
    const h: House = { a: Math.round(x * 10) / 10, w, floors: i === tall || (count < 4 && r() < 0.35) ? 3 : 2, flip: r() < 0.5, face: FACES[(shift + i * 3) % 8]!, look: LOOKS[(shift + seed + i * 5) % 8]! };
    x += w;
    return h;
  });

  b.origin = [0, 1, 0];
  b.foundation = paint('stone', '#b9a78e');
  const plain = paint('brick', '#a87a62');
  const trim = paint('trim-paint', '#efe7d6');
  const roof = { id: 'r1', type: 'flat' as const, pitch: 0, overhang: 0.1, ridge: 'auto' as const, finish: paint('membrane', '#87837c'), trim, soffit: trim };
  b.roofs = [roof, { ...structuredClone(roof), id: 'low', low: true }];

  const floors = Math.max(...houses.map((h) => h.floors));
  const tops = (f: number) => houses.filter((h) => h.floors > f);
  for (let f = 0; f < floors; f++) {
    if (f) addLevel(b, false);
    d.on(f);
    d.level.wallHeight = f ? 2.7 : 3;
    for (const h of tops(f)) d.room(at(h, 0, 0), at(h, h.w, DEEP));
    for (const h of tops(f)) {
      d.line(at(h, HALL, 0), at(h, HALL, DEEP));
      d.line(at(h, HALL, SPLIT), at(h, h.w, SPLIT));
      if (f) d.line(at(h, 0, 8.1), at(h, HALL, 8.1));
    }
    d.outside(plain);
    for (const h of tops(f)) for (const u of [HALL / 2, (HALL + h.w) / 2]) d.outside(h.face.wall, at(h, u, 0));
  }
  houses.forEach((h, i) => {
    for (let f = 0; f + 1 < h.floors; f++) {
      d.on(f);
      const run = f ? 3.5 : 3.8;
      d.edit((l) => { (l.stairs ??= {})[`up${i + 1}`] = { position: at(h, 0.72, 3.1 + run / 2), rotation: 0, width: 1.1, run, finishes: {} }; });
    }
    house(d, h, i, r, missed);
  });

  yard(d, houses, r);
  missed.push(...d.trouble);
  return { lot, name, missed };
}

/** Doors, windows, trimmings and furniture of one house, floor by floor. */
function house(d: Draft, h: House, index: number, r: Rnd, missed: string[]): void {
  const { face: k } = h;
  const frame = k.trim;
  const wood = '#efe9dc';
  const mid = (HALL + h.w) / 2;
  const dye = (color: string) => paint('door-paint', color);
  const wall = (item: string, u: number, v: number, o: Partial<PlacedObject> & { y?: number } = {}) => d.against(item, 'n', at(h, u, v), o);
  const across = h.w - HALL > 7.1 ? [0.2, 0.5, 0.8] : [0.27, 0.73];
  for (let f = 0; f < h.floors; f++) {
    d.on(f);
    const shutters = k.shutters && across.length < 3 ? { shutters: k.shutters } : {};
    for (const t of across) {
      const u = HALL + (h.w - HALL) * t;
      d.opening(k.window, at(h, u, 0), { frame, width: 1.05, height: f ? 1.6 : 1.8, sill: f ? 0.75 : 0.7, ...shutters });
      if (f < 2 && r() < 0.65) wall('window-box', u, 0, { y: f ? 0.5 : 0.45, finishes: { bloom: paint('foliage', k.bloom) } });
    }
    if (f) d.opening(k.window, at(h, 1.35, 0), { frame, width: 0.9, height: 1.6, sill: 0.75 });
    // The back looks over the garden.
    if (f) d.opening('hung', at(h, (HALL + h.w) / 2, DEEP), { frame, width: 1.5 });
    else { d.opening('french', at(h, h.w - 1.5, DEEP), { color: frame, frame }); d.opening('casement', at(h, HALL + 1.6, DEEP), { frame }); }
    if (f) { d.opening('small', at(h, 1.2, DEEP), { frame }); d.opening('panel', at(h, 1.8, 8.1), { color: wood, frame, width: 0.75 }); d.opening('panel', at(h, HALL, 1.6), { color: wood, frame }); d.opening('panel', at(h, HALL, 7.4), { color: wood, frame }); }
    else { d.opening('panel', at(h, 1.45, 0), { color: k.door, frame, width: 1, height: 2.25 }); d.opening('archway', at(h, HALL, 1.7), { width: 1.4, height: 2.3, frame }); d.opening('archway', at(h, HALL, 8.7), { width: 1.4, height: 2.3, frame }); }
    d.finish(at(h, 1.9, 1), f ? (f > 1 ? 'Top landing' : 'Landing') : 'Hall', { floor: paint('oak-floor', '#d9c3a2'), walls: paint('paint', f ? '#efe9dc' : '#eee0c8') });

    const [main, rest] = h.look;
    const rooms: [Vec2, string[], string, string][] = f === 0
      ? [[at(h, mid, 2.5), ['living', 'den', 'library'], main, 'Living room'], [at(h, mid, 8), ['island', 'kitchen'], main, 'Kitchen']]
      : f === 1 ? [[at(h, mid, 2.5), ['bedroom', 'suite', 'guest'], rest, 'Bedroom'], [at(h, mid, 8), index % 2 ? ['guest', 'study'] : ['kids', 'guest'], index % 2 ? rest : 'candy', index % 2 ? 'Guest room' : "Kids' room"]]
        : [[at(h, mid, 2.5), ['library', 'study', 'den'], main, 'Library'], [at(h, mid, 8), ['guest', 'study', 'den'], rest, 'Guest room']];
    for (const [p, wants, look, label] of rooms) if (!furnishAt(d, p, wants, look, label)) missed.push(`house ${index + 1}, floor ${f}: ${wants[0]}`);
    if (f) bath(d, h, f);
    else { d.against('mirror', h.flip ? 'w' : 'e', at(h, HALL, 3.4)); d.put('bench', ...at(h, 1.0, DEEP - 0.35), Math.PI * 0); }
    d.put('ceiling-light', ...at(h, 1.8, 2.2));
  }
  // The crown on top, a lantern and railings at the door.
  d.on(h.floors - 1);
  wall('cornice', h.w / 2, 0, { y: d.level.wallHeight + 0.42, params: { w: h.w - 0.02, kind: Math.floor(r() * 3) }, finishes: { trim: dye(k.trim), accent: dye(k.door) } });
  d.on(0);
  wall('lantern', 0.45, 0, { y: 1.75 });
  d.put('stoop-rail', xOf(h, 1.45), FRONT + 0.09 + 1.2);
}

/** A small bathroom at the end of the landing. */
function bath(d: Draft, h: House, f: number): void {
  const p = at(h, 1.2, 9.5);
  d.finish(p, f > 1 ? 'Shower room' : 'Bathroom', { floor: paint('hex-tile', '#eeebe3'), walls: paint('paint', '#a9c1c0') });
  const [far, near] = h.flip ? (['e', 'w'] as const) : (['w', 'e'] as const);
  d.against('shower', far, at(h, 0, 10.1));
  d.against('toilet', far, at(h, 0, 8.95));
  d.against('vanity', near, at(h, HALL, 10.05));
}

const tree = (species: string, x: number, z: number, scale: number, r: Rnd) => ({ species, position: [Math.round(x * 10) / 10, Math.round(z * 10) / 10] as Vec2, scale, rotation: Math.round(r() * 62) / 10, variant: r() < 0.5 ? 0 : 1 });

/** Little front gardens behind a railing, and a garden each at the back with walls between. */
function yard(d: Draft, houses: House[], r: Rnd): void {
  const { lot } = d;
  d.on(0);
  const slabs = paint('concrete', '#c4b8a4');
  const back = FRONT - DEEP;
  lot.paths = [];
  lot.plants = [];
  const last = houses[houses.length - 1]!;
  const [left, right] = [houses[0]!.a, last.a + last.w];
  houses.forEach((h, i) => {
    const door = xOf(h, 1.45);
    lot.paths.push({ id: `walk${i + 1}`, points: [[door, 21.95], [door, FRONT + 2.5]], width: 1.5, finish: slabs });
    // Railings from the walk to the edge of the front garden.
    const iron = r() < 0.75;
    const item = iron ? 'garden-rail' : 'hedge';
    for (const s of [-1, 1]) for (let x = door + s * 1.95; s > 0 ? x < h.a + h.w - 0.6 : x > h.a + 0.6; x += s * 2.02) d.put(item, x, 21.4);
    d.put('flower-pot', door + (h.flip ? 1.35 : -1.35) * 0.95, FRONT + 2.9);
    d.put('hedge', xOf(h, HALL + (h.w - HALL) / 2), FRONT + 0.6);
    if (i % 2 === 0) lot.plants.push(tree('crape-myrtle', xOf(h, h.w - 2), 19.9, 0.72, r));

    const out = xOf(h, h.w - 1.5);
    const mid = h.a + h.w / 2;
    const end = back - 9.4;
    lot.paths.push({ id: `patio${i + 1}`, points: [[out, back - 2.5], [out, back - 5.2]], width: 2.7, finish: slabs });
    const side = out > mid ? -1 : 1;
    const kind = Math.floor((r() + i) * 4) % 4;
    if (kind === 0) { d.put('fire-pit', mid, back - 6.8); for (const a of [0.6, 2.6, 4.7]) d.put('garden-chair', mid + Math.sin(a) * 1.8, back - 6.8 + Math.cos(a) * 1.8, a + Math.PI); }
    else if (kind === 1) { d.put('garden-table', mid + side * 1.2, back - 6.6); for (const x of [-0.6, 0.6]) { d.put('dining-chair', mid + side * 1.2 + x, back - 7.45, 0); d.put('dining-chair', mid + side * 1.2 + x, back - 5.75, Math.PI); } }
    else if (kind === 2) { d.put('sandbox', mid + side * 1.6, back - 6.6); d.put('park-bench', mid + side * 1.6, back - 8.8); }
    else { for (const x of [-1.6, 0, 1.6]) d.put('planter', mid + x, back - 7.6); d.put('park-bench', mid + side * 2.2, back - 5.4, (-side * Math.PI) / 2); }
    lot.plants.push(tree(i % 2 ? 'live-oak' : 'crape-myrtle', mid - side * 1.4, end - 4.5 - r() * 3, i % 2 ? 0.75 : 1, r));
  });
  for (const x of [left, ...houses.map((h) => h.a + h.w)]) for (const k of [0, 1, 2, 3]) d.put('garden-wall', x, back - 1.12 - k * 2, Math.PI / 2);
  // A lane to bring the bins out by, shared by all of them.
  lot.paths.push({ id: 'lane', points: [[left - 0.3, back - 11], [right + 0.3, back - 11]], width: 1.6, finish: slabs });
}

/** Swings, a slide, a climbing frame and sand, on soft ground of different colors, with benches to watch from. */
function drawPlayground(seed: number): Drawn {
  const r = dice(seed + 701);
  const d = new Draft();
  const { lot } = d;
  const name = GREENS[Math.abs(Math.floor(seed / 5)) % GREENS.length]!;
  Object.assign(lot, { id: `lot-row-${seed}`, name });
  d.b.name = name;
  const m = r() < 0.5 ? 1 : -1;
  const gravel = paint('concrete', '#d2c4a8');
  const soft = (id: string, x: number, z0: number, z1: number, width: number, color: string) => ({ id, points: [[m * x, z0], [m * x, z1]] as Vec2[], width, finish: paint('concrete', color) });
  lot.paths = [
    soft('swinging', -9.5, 11.4, 3.4, 7.4, '#c98f6c'), soft('sliding', 9.5, 11.4, 3.4, 7.4, '#8fb0a8'), soft('climbing', -9.5, -3.4, -10.6, 7.4, '#d9bd74'), soft('digging', 9.5, -3.4, -10.6, 7.4, '#b7c08c'),
    { id: 'walk', points: [[0, 21.95], [0, 15.4]], width: 2.4, finish: gravel }, { id: 'middle', points: [[0, 14.2], [0, -14.2]], width: 2.4, finish: gravel },
    { id: 'west', points: [[-1.2, 0], [-14, 0]], width: 1.8, finish: gravel }, { id: 'east', points: [[1.2, 0], [14, 0]], width: 1.8, finish: gravel },
  ];
  d.put('swings', m * -9.5, 9.6); d.put('swings', m * -9.5, 5.6, 0, { finishes: { frame: paint('door-paint', '#4f8bab') } });
  d.put('slide', m * 9.5, 7.4, 0);
  d.put('climbing-frame', m * -9.5, -5.4); d.put('climbing-frame', m * -9.5, -8.8, Math.PI, { finishes: { deck: paint('door-paint', '#c9503f') } });
  d.put('sandbox', m * 11, -5.4); d.put('sandbox', m * 8, -8.6);
  for (const s of [-1, 1]) {
    for (const z of [10.6, 4.4, -5, -10.6]) d.put('park-bench', s * 2.4, z, (s * Math.PI) / 2);
    d.put('bin', s * 2.3, 1.7); d.put('flower-pot', s * 2.2, 14.6); d.put('garden-lamp', s * 1.8, 18.6); d.put('garden-lamp', s * 1.8, -2);
    for (let x = 2.6; x < 18.6; x += 2.02) d.put('garden-rail', s * x, 20.9);
    for (let z = 18; z > -17; z -= 6) d.put('hedge', s * 18.6, z, Math.PI / 2);
  }
  d.put('garden-table', 0, -16.4); for (const x of [-0.6, 0.6]) { d.put('dining-chair', x, -17.25, 0); d.put('dining-chair', x, -15.55, Math.PI); }
  lot.plants = [[-15.6, 15.6], [15.4, 15], [-15.8, -14.6], [15.6, -15], [-6, -17.6], [6.4, -18]].map(([x, z], i) => tree(i % 3 === 2 ? 'crape-myrtle' : 'live-oak', x! + r() - 0.5, z! + r() - 0.5, 0.95, r));
  return { lot, name, missed: d.trouble };
}
