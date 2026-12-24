import { ITEMS } from '../catalog/items';
import { addLevel } from '../edit/plan';
import { PRESETS, furnish } from '../edit/whole';
import { spaces } from '../model/outdoors';
import { contains } from '../model/rooms';
import type { Finish, PlacedObject, Vec2 } from '../model/types';
import { dice, type Rnd } from './architect';
import { Draft, paint, type Side } from './draft';
import type { Drawn } from './draw';

/**
 * Draws a piece of Main Street: a few shops side by side with their windows on the
 * sidewalk, a store room behind each and a flat over some, or a picture house, or a
 * market square. All of it is one ordinary house as far as the editor knows.
 */
export type Kind = 'cafe' | 'bakery' | 'grocery' | 'books' | 'clothes' | 'flowers' | 'toys' | 'diner' | 'ice' | 'hardware' | 'cinema' | 'market';

/** What stands on the lot. The last digit of the seed decides, so ten lots in a row have everything. */
const PLANS: Kind[][] = [
  ['cafe', 'books', 'flowers'], ['bakery', 'clothes', 'toys', 'ice'], ['grocery', 'hardware'], ['cinema', 'diner'], ['toys', 'cafe', 'hardware'],
  ['flowers', 'bakery', 'books', 'clothes'], ['market'], ['ice', 'grocery', 'clothes'], ['diner', 'flowers', 'cafe', 'books'], ['hardware', 'toys', 'bakery'],
];
export const shopsOf = (seed: number): Kind[] => PLANS[((Math.round(seed) % 10) + 10) % 10]!;

const NAMES: Record<Kind, string[]> = {
  cafe: ['Thimble & Bean', 'The Warm Spoon', 'Pebble Coffee'], bakery: ['Crumb & Willow', 'The Flour Mouse', 'Butter Lane'], grocery: ['Turnip & Tide', 'Marrow Corner', 'The Full Basket'],
  books: ['Inkwell Attic', 'The Dog-Ear', 'Paper Heron'], clothes: ['Button & Finch', 'The Loose Thread', 'Wren Outfits'], flowers: ['Petal & Moss', 'The Green Bucket', 'Bloom Alley'],
  toys: ['Wobble & Hoop', 'The Tin Rocket', 'Bear Necessaries'], diner: ["Dottie's Diner", 'The Chrome Plum', 'Blue Plate Corner'], ice: ['Polar Pip', 'Two Scoops Up', 'The Cold Cherry'],
  hardware: ['Hinge & Bracket', 'The Handy Newt', 'Nail & Fern'], cinema: ['The Moonbeam', 'The Velvet Owl', 'The Lantern'], market: ['Market Square', 'Quince Market', 'Bell Market'],
};
const ICON: Record<Kind, string> = { cafe: 'cup', bakery: 'loaf', grocery: 'apple', books: 'book', clothes: 'shirt', flowers: 'flower', toys: 'bear', diner: 'burger', ice: 'cone', hardware: 'hammer', cinema: 'star', market: 'apple' };
const ICONS = ['cup', 'loaf', 'apple', 'book', 'shirt', 'flower', 'bear', 'cone', 'hammer', 'burger', 'star'];

interface Front { wall: Finish; upper: Finish; trim: string; board: string; letters: string; stripe: string }
const front = (wall: Finish, trim: string, board: string, stripe: string, upper = wall, letters = '#f8edcf'): Front => ({ wall, upper, trim, board, stripe, letters });
/** Fronts that look good next to any other here. */
const FRONTS: Front[] = [
  front(paint('siding', '#4f7f86'), '#f3ead6', '#2f4f57', '#cf6a4c', paint('siding', '#dfe3d4')),
  front(paint('brick', '#b4654a'), '#f4ecdc', '#3a3f4a', '#3f7d74'),
  front(paint('stucco', '#ecc87c'), '#fdf6e6', '#8a4438', '#c4574a', paint('stucco', '#f1d89c')),
  front(paint('siding', '#c98a8d'), '#fbf3ea', '#6b3d4d', '#5f8f86', paint('siding', '#efd9d0')),
  front(paint('stone', '#d8cdb6'), '#f6efdf', '#3f5b46', '#6f9a55'),
  front(paint('siding', '#7d9468'), '#f5eedb', '#3d4d33', '#e0a13f', paint('siding', '#dfe0c4')),
  front(paint('stucco', '#86a9bf'), '#f7f3e8', '#2f4660', '#d99a4a'),
  front(paint('brick', '#8f5548'), '#efe2c8', '#26463f', '#d2a03f', paint('brick', '#a06a55')),
];
/** Floor and walls inside. */
const ROOMS: Record<Kind, [Finish, string]> = {
  cafe: [paint('oak-floor', '#d9c3a2'), '#e9dcc3'], bakery: [paint('hex-tile', '#efe7d8'), '#f2dcc6'], grocery: [paint('floor-tile', '#e6dfcf'), '#dfe7d3'], books: [paint('walnut-floor', '#a98a6c'), '#9db0a2'],
  clothes: [paint('ash-floor', '#e6d9c3'), '#ecd8d2'], flowers: [paint('terracotta', '#c98f6c'), '#e4ebd8'], toys: [paint('oak-floor', '#e6d3ac'), '#a9cdd6'], diner: [paint('floor-tile', '#dfe6e2'), '#f2e4c4'],
  ice: [paint('hex-tile', '#f3e3e2'), '#f4cfd1'], hardware: [paint('polished-concrete', '#bdb6a8'), '#dccfae'], cinema: [paint('carpet', '#8d3f42'), '#7c3a40'], market: [paint('oak-floor', '#d9c3a2'), '#e9dcc3'],
};
const pick = <T,>(r: Rnd, list: readonly T[]): T => list[Math.min(list.length - 1, Math.floor(r() * list.length))]!;
const TALL = 3.5;
const SALES = 7.8;
type Extra = Partial<PlacedObject> & { y?: number };

/** One shop, measured from its left front corner as seen from the street: `u` along the front, `v` going in. */
class Shop {
  constructor(readonly d: Draft, readonly a: number, readonly w: number, readonly zf: number, readonly flip: boolean) {}
  x(u: number): number { return this.a + (this.flip ? this.w - u : u); }
  at(u: number, v: number): Vec2 { return [this.x(u), this.zf - v]; }
  put(item: string, u: number, v: number, turn = 0, o: Extra = {}): void { this.d.put(item, this.x(u), this.zf - v, this.flip ? -turn : turn, o); }
  /** Against a wall: `w` is the one at u = 0. */
  against(item: string, side: Side, u: number, v: number, o: Extra = {}): void { this.d.against(item, this.flip && side === 'w' ? 'e' : this.flip && side === 'e' ? 'w' : side, this.at(u, v), o); }
  /** On top of the counter whose middle is here. */
  on(item: string, u: number, v: number, y: number, turn = 0): void { this.put(item, u, v, turn, { y }); }
  /** A counter to pay at. The till looks at whoever stands behind it. */
  pay(u: number, v: number, body: string, panel: string): void { this.put('shop-counter', u, v, 0, { finishes: { body: paint('door-paint', body), panel: paint('door-paint', panel) } }); this.on('till', u + 0.3, v + 0.05, 0.95, Math.PI); }
  table(u: number, v: number, chairs = [0, Math.PI]): void { this.put('round-table', u, v); for (const a of chairs) this.put('dining-chair', u + Math.sin(a) * 0.82, v - Math.cos(a) * 0.82, a + Math.PI); }
  /** The same shelf over and over along the back wall, as far as the door to the store room. */
  row(item: string, from: number, to = this.w - 1.45): void { const w = ITEMS[item]!.size[0]!; for (let u = from + w / 2; u + w / 2 < to; u += w + 0.02) this.against(item, 'n', u, SALES); }
  get wide(): boolean { return this.w > 9.5; }
  lights(...at: Vec2[]): void { for (const [u, v] of at) this.put('ceiling-light', u, v); }
}

/** What stands in each kind of shop. The way in is `door`, the way to the store room is at the far right. */
const INSIDE: Record<Exclude<Kind, 'cinema' | 'market'>, (s: Shop, door: number) => void> = {
  cafe(s) {
    s.put('coffee-bar', 1.3, 6.0); s.put('pastry-case', 3.0, 6.0); s.pay(4.55, 6.0, '#5f4637', '#d2a76a');
    s.against('menu-board', 'n', 1.7, SALES, { params: { icon: 0 }, text: 'Coffee' }); s.against('shelf', 'n', 4.2, SALES);
    s.table(1.5, 3.6); s.table(1.6, 1.3, [Math.PI / 2, -Math.PI / 2]); s.table(s.w - 1.5, 1.4, [0.9, -0.9 - Math.PI / 2]); s.table(s.w - 1.4, 4.0);
    s.put('plant-floor', s.w - 0.45, 5.6); for (const u of [1.5, s.w - 1.45]) s.put('pendant', u, 3.7);
    if (s.wide) { s.table(s.w / 2, 3.6); s.against('book-wall', 'n', s.w - 3.6, SALES); s.put('rug-round', s.w - 3.4, 5.6); s.put('armchair', s.w - 4.1, 5.7, 0.5); s.put('armchair', s.w - 2.7, 5.6, -0.6); }
    s.lights([s.w / 2, 5.0]);
  },
  bakery(s) {
    s.put('pastry-case', 1.2, 5.9); s.put('pastry-case', 2.72, 5.9); s.pay(4.24, 5.9, '#f1e7d6', '#d98f86');
    s.row('shelf-bread', 0.2);
    s.against('shelf-bread', 'w', 0, 3.4); s.against('shelf-bread', 'w', 0, 2.1);
    s.table(s.w - 1.45, 1.6); s.table(s.w - 1.45, 4.1, [Math.PI / 2, 0]);
    s.against('menu-board', 'e', s.w, 2.9, { params: { icon: 1 }, text: 'Fresh today' });
    if (s.wide) { s.table(s.w / 2, 3.3); s.put('shelf-bread', 3.0, 0.7, Math.PI); }
    s.lights([2.6, 5.0], [s.w - 1.6, 3]);
  },
  grocery(s, door) {
    s.against('fridge-wall', 'w', 0, 4.6); s.against('fridge-wall', 'w', 0, 2.75);
    for (const v of [1.6, 2.85, 4.1, 5.35]) s.against('shelf-groceries', 'e', s.w, v);
    for (const v of [2.9, 4.11]) for (const [u, t] of [[-0.23, -Math.PI / 2], [0.23, Math.PI / 2]] as const) s.put('shelf-groceries', (s.wide ? door - 1.9 : 3.0) + u, v, t);
    s.put('fruit-stand', 1.4, 0.75, Math.PI); if (s.wide) s.put('fruit-stand', 3.0, 0.75, Math.PI);
    s.pay(2.2, 6.2, '#e9e2d2', '#7f9f64'); s.pay(4.2, 6.2, '#e9e2d2', '#7f9f64');
    if (s.wide) for (const v of [2.9, 4.11]) for (const t of [-1, 1]) s.put('shelf-groceries', door + 2.2 + t * 0.23, v, (t * Math.PI) / 2);
    s.row('shelf-groceries', 0.2);
    s.lights([2.2, 5], [s.w - 2, 4], [s.w - 2, 1.4]);
  },
  books(s) {
    for (const v of [1.4, 2.62, 3.84, 5.06]) { s.against('book-wall', 'w', 0, v); s.against('book-wall', 'e', s.w, v); }
    s.row('book-wall', 0.2);
    s.put('book-table', 2.2, 4.0, Math.PI / 2); if (s.wide) s.put('book-table', s.w - 2.6, 4.0, Math.PI / 2);
    s.pay(2.6, 6.0, '#5b4a3c', '#7d9a88');
    s.put('rug-round', s.w - 1.9, 1.5); s.put('armchair', s.w - 1.3, 1.3, -Math.PI / 2 - 0.4); s.put('lamp-floor', s.w - 2.4, 0.5); s.put('book-table', 1.9, 1.0, Math.PI);
    if (s.wide) { s.put('book-wall', s.w / 2 + 0.6, 5.9, -Math.PI / 2); s.put('book-wall', s.w / 2 + 0.95, 5.9, Math.PI / 2); }
    s.lights([s.w / 2, 5], [s.w / 2, 2.2]);
  },
  clothes(s, door) {
    s.put('mannequin', 1.0, 0.7, 0); s.put('mannequin', 1.9, 0.8, 0.3, { finishes: { top: paint('linen', '#c9694f'), skirt: paint('linen', '#3f5f78') } }); s.put('mannequin', s.w - 1.1, 0.7, -0.2, { finishes: { top: paint('linen', '#e4c06a'), skirt: paint('linen', '#6b8c62') } });
    s.put('clothes-rack', 0.75, 2.7, Math.PI / 2); s.put('clothes-rack', 0.75, 4.4, Math.PI / 2); s.put('clothes-rack', s.w - 0.75, 2.5, -Math.PI / 2); s.put('clothes-rack', s.w - 0.75, 4.2, -Math.PI / 2);
    if (s.wide) { s.put('clothes-rack', door - 2.2, 3.4, 0); s.put('clothes-rack', door + 2.2, 3.4, 0); s.put('clothes-rack', s.w - 3.2, 6.4, 0); s.put('mannequin', s.w - 2.1, 6.9, -0.4); s.put('book-table', door, 5.2); }
    for (const u of [0.75, 1.95]) s.against('fitting-room', 'n', u, SALES);
    s.pay(4.4, 6.2, '#f1e7dd', '#b98a8f'); s.put('pouf', 2.4, 5.2); s.against('mirror', 'n', 3.0, SALES);
    s.put('rug-round', s.w / 2, 3.3); s.lights([s.w / 2, 3], [2, 5.4]);
  },
  flowers(s) {
    s.put('flower-stand', 1.1, 0.75, Math.PI); s.put('flower-stand', s.w - 1.2, 0.75, Math.PI);
    s.against('flower-stand', 'w', 0, 2.6); s.against('flower-stand', 'w', 0, 3.95); s.against('plant-stand', 'e', s.w, 2.6); s.against('plant-stand', 'e', s.w, 3.95);
    s.row('shelf-plants', 0.2);
    s.pay(2.4, 6.0, '#e8e2d0', '#6f8f66'); s.on('vase-tall', 1.95, 6.0, 0.95);
    s.put('round-table', s.w / 2, 3.4); s.on('vase-wide', s.w / 2, 3.4, 0.75); s.put('plant-floor', s.w - 0.5, 5.4);
    if (s.wide) { s.put('flower-stand', s.w - 3.2, 5.6); s.put('plant-stand', 2.6, 3.4, 0); s.put('flower-stand', s.w - 2.9, 3.3, 0); }
    s.lights([s.w / 2, 5], [s.w / 2, 2.2]);
  },
  toys(s) {
    for (const v of [1.7, 2.95, 4.2]) { s.against('toy-shelf', 'w', 0, v, { finishes: { wood: paint('door-paint', v === 2.95 ? '#e0b04a' : '#7fb0b8') } }); s.against('toy-shelf', 'e', s.w, v, { finishes: { wood: paint('door-paint', v === 2.95 ? '#d98f86' : '#8fae6f') } }); }
    s.row('toy-shelf', 0.2);
    s.put('big-bear', 1.8, 0.75, Math.PI - 0.4); s.put('big-bear', s.w - 1.8, 0.75, Math.PI + 0.4, { finishes: { fur: paint('linen', '#e6c9a0') } });
    s.put('rug-round', s.w / 2, 3.5, 0, { finishes: {} }); s.put('pouf', s.w / 2 - 0.5, 3.2); s.put('pouf', s.w / 2 + 0.5, 3.9);
    s.pay(2.6, 6.0, '#f4e6c4', '#c9694f');
    if (s.wide) for (const u of [2.9, s.w - 2.9]) for (const t of [-1, 1]) s.put('toy-shelf', u + t * 0.22, 3.6, (t * Math.PI) / 2); s.lights([s.w / 2, 5], [s.w / 2, 2]);
  },
  diner(s, door) {
    // Booths face each other over a table, along the side walls.
    const nook = (u: number, v: number) => { s.put('booth', u, v - 0.72, Math.PI); s.put('booth', u, v + 0.72, 0); s.put('diner-table', u, v); };
    nook(0.85, 1.25); nook(0.85, 3.45); nook(s.w - 0.85, 1.25); nook(s.w - 0.85, 3.45);
    s.put('coffee-bar', 1.35, 6.0, 0, { finishes: { body: paint('door-paint', '#efe6d4'), panel: paint('door-paint', '#b7483c') } });
    s.put('shop-counter', 3.02, 6.0, 0, { finishes: { body: paint('door-paint', '#efe6d4'), panel: paint('door-paint', '#b7483c') } }); s.pay(4.54, 6.0, '#efe6d4', '#b7483c');
    for (const u of [2.65, 3.35, 4.05]) s.put('diner-stool', u, 5.35);
    if (s.wide) { nook(3.4, 2.3); nook(s.w - 3.4, 2.3); s.table(s.w - 3.2, 5.4); }
    s.against('menu-board', 'n', 2.6, SALES, { params: { icon: 9 }, text: 'Blue plate' }); s.lights([door, 4.4], [door, 1.6]);
  },
  ice(s) {
    s.put('ice-counter', 1.4, 5.9); s.put('ice-counter', 3.22, 5.9, 0, { finishes: { panel: paint('door-paint', '#8fc0c2') } }); s.pay(4.9, 5.9, '#f4efe6', '#e79fae');
    s.against('menu-board', 'n', 2.3, SALES, { params: { icon: 7 }, text: 'Scoops' });
    for (const [u, v] of [[1.4, 1.5], [1.4, 3.7], [s.w - 1.4, 1.5], [s.w - 1.4, 3.7]] as const) { s.put('diner-table', u, v, 0, { finishes: { top: paint('marble-slab', '#f3c9cf') } }); for (const t of [-0.32, 0.32]) for (const k of [-0.62, 0.62]) s.put('diner-stool', u + t, v + k, 0, { finishes: { seat: paint('linen', k < 0 ? '#e79fae' : '#8fc0c2') } }); }
    if (s.wide) { s.table(s.w / 2, 3.4); s.put('booth', s.w - 3.2, 7.4); s.put('plant-floor', s.w - 4.3, 7.4); }
    s.lights([s.w / 2, 5], [s.w / 2, 2]);
  },
  hardware(s, door) {
    for (const v of [1.5, 2.95, 4.4]) s.against('tool-wall', 'w', 0, v);
    for (const v of [1.5, 2.75, 4.0]) s.against('shelf-paint', 'e', s.w, v);
    s.row('shelf-paint', 0.2);
    if (s.wide) for (const v of [2.4, 3.65]) for (const [u, t] of [[-0.29, -Math.PI / 2], [0.29, Math.PI / 2]] as const) s.put(v < 3 ? 'plant-stand' : 'shelf-paint', door - 2.2 + u * (v < 3 ? 1 : 0.76), v, t);
    s.put('plant-stand', s.w - 1.6, 0.6, Math.PI); if (s.wide) for (const t of [-1, 1]) s.put('shelf-paint', door + 2.2 + t * 0.22, 3.2, (t * Math.PI) / 2); s.pay(2.8, 6.0, '#6b5a48', '#c98a3a'); s.lights([s.w / 2, 5], [s.w / 2, 2]);
  },
};
/** What the store room behind keeps on its shelves. */
const STOCK: Record<Kind, string> = { cafe: 'shelf-groceries', bakery: 'shelf-bread', grocery: 'shelf-groceries', books: 'book-wall', clothes: 'shelf-groceries', flowers: 'shelf-plants', toys: 'toy-shelf', diner: 'shelf-groceries', ice: 'shelf-groceries', hardware: 'shelf-paint', cinema: 'shelf-groceries', market: 'shelf-groceries' };
const COOKS = new Set<Kind>(['cafe', 'bakery', 'diner', 'ice', 'market']);

interface Unit { s: Shop; kind: Kind; front: Front; name: string; back: number; door: number; flat: boolean; lead: number }

/** Windows, door, sign, awning and crown of a front. */
function dress(d: Draft, q: Unit, r: Rnd): void {
  const { s, kind, front: f, door } = q;
  const frame = f.trim;
  const wide = s.wide || kind === 'cinema';
  const half = (wide ? 1.6 : 1.05) / 2;
  d.on(0);
  d.outside(f.wall, s.at(s.w / 2, 0));
  d.opening(wide ? 'french' : 'glass', s.at(door, 0), { color: f.board, frame, height: 2.3, ...(wide ? { width: 1.6 } : { width: 1.05 }) });
  for (const [from, to] of [[0.45, door - half - 0.3], [door + half + 0.3, s.w - 0.45]] as const) {
    const n = Math.max(1, Math.round((to - from) / 3));
    const w = (to - from) / n - 0.16;
    if (w > 0.9) for (let i = 0; i < n; i++) d.opening('picture', s.at(from + ((i + 0.5) * (to - from)) / n, 0), { frame, width: w, height: 2.0, sill: 0.4 });
  }
  const on = (item: string, u: number, o: Extra) => s.against(item, 'n', u, 0, o);
  on('shop-sign', s.w / 2, { y: 3.17, text: q.name, params: { w: Math.min(s.w - 1.6, 5.6) }, finishes: { board: paint('door-paint', f.board), letters: paint('door-paint', f.letters), edge: paint('door-paint', f.trim) } });
  on('awning', s.w / 2, { y: 2.48, params: { w: s.w - 1.7 }, finishes: { canopy: paint('door-paint', f.stripe), stripe: paint('door-paint', '#f8f2e4') } });
  on(`sign-${ICON[kind]}`, 0.4, { y: 2.6, finishes: { edge: paint('door-paint', f.board) } });
  const crown = (floor: number) => { d.on(floor); on('cornice', s.w / 2, { y: d.level.wallHeight + 0.42, params: { w: s.w - 0.02, kind: kind === 'cinema' ? 2 : Math.floor(r() * 3) }, finishes: { trim: paint('door-paint', f.trim), accent: paint('door-paint', f.board) } }); };
  crown(q.flat ? 1 : 0);
}

/** The room behind the shop: shelves, somewhere to wash hands, the way out the back and up. */
function store(d: Draft, q: Unit): void {
  const { s, kind } = q;
  const deep = s.zf - q.back;
  d.on(0);
  d.opening('flush', s.at(s.w - 0.85, SALES), { color: '#efe9dc', frame: '#f3ead6' });
  d.opening('panel', s.at(s.w - 1.3, deep), { color: q.front.board, frame: q.front.trim });
  d.finish(s.at(s.w - 1.5, SALES + 1.6), `${q.name} store`, { floor: paint('polished-concrete', '#b9b2a5'), walls: paint('paint', '#e8e2d4') });
  if (COOKS.has(kind)) { s.against('range', 's', 0.65, SALES); s.against('kitchen-sink', 's', 1.55, SALES); s.against('kitchen-doors', 's', 2.45, SALES); s.against('fridge', 's', 3.5, SALES); s.against(STOCK[kind], 's', s.w - 2.5, SALES); }
  else for (let u = 0.8; u < s.w - 2.2; u += 1.3) s.against(STOCK[kind], 's', u, SALES);
  if (!q.flat) for (let u = 0.8; u < s.w - 3; u += 1.3) s.against(STOCK[kind], 'n', u, deep);
  s.put('ceiling-light', s.w - 1.6, SALES + 1.5);
}

/** A flat over the shop: living room and bedroom to the street, kitchen and bath behind them. */
function flat(d: Draft, q: Unit, r: Rnd, missed: string[]): void {
  const { s, front: f } = q;
  const deep = s.zf - q.back;
  const mid = Math.round(s.w * 5) / 10;
  d.on(0);
  const run = 4.3;
  d.edit((l) => { (l.stairs ??= {})[`up${q.lead}`] = { position: [s.x(1.15 + run / 2), q.back + 0.72], rotation: s.flip ? -Math.PI / 2 : Math.PI / 2, width: 1.1, run, finishes: {} }; });
  d.on(1);
  d.outside(f.upper, s.at(mid, 0));
  d.line(s.at(0, SALES), s.at(s.w, SALES));
  // A narrow flat gives its kitchen a little more room to walk through.
  const cut = s.wide ? 4.4 : 3.9;
  d.line(s.at(0, cut), s.at(s.w, cut));
  d.line(s.at(mid, 0), s.at(mid, SALES));
  const [wood, frame] = ['#efe9dc', f.trim];
  d.opening('archway', s.at(mid - (s.wide ? 1.1 : 0.85), cut), { width: s.wide ? 1.3 : 1.1, height: 2.2, frame });
  d.opening('panel', s.at(mid, cut - 1), { color: wood, frame });
  d.opening('panel', s.at(mid - 0.65, SALES), { color: wood, frame });
  d.opening('panel', s.at(mid + 0.8, SALES), { color: wood, frame });
  const n = s.wide ? [0.28, 0.72] : [0.5];
  for (const [a, b] of [[0, mid], [mid, s.w]] as const) for (const t of n) { const u = a + (b - a) * t; d.opening('hung', s.at(u, 0), { frame, width: n.length > 1 ? 0.95 : 1.3 }); if (r() < 0.6) s.against('window-box', 'n', u, 0, { finishes: { bloom: paint('foliage', pick(r, ['#d2648a', '#e0a13f', '#c9503f', '#e9e4da'])) } }); }
  d.opening('hung', s.at(s.w - 1.4, deep), { frame });
  const look = ['coast', 'nordic', 'sunny', 'garden', 'loft', 'rose'][Math.floor(r() * 6)]!;
  d.finish(s.at(s.w - 0.6, SALES + 1), 'Landing', { floor: paint('oak-floor', '#e0cfb4'), walls: paint('paint', '#efe9dc') });
  s.put('ceiling-light', s.w - 1.5, SALES + 1);
  const rooms: [Vec2, string[], string][] = [[s.at(mid / 2, 2), ['living', 'den', 'study'], 'Living room'], [s.at((mid + s.w) / 2, 2), ['bedroom', 'guest', 'kids'], 'Bedroom'], [s.at(mid / 2, 6), ['kitchen', 'dining'], 'Kitchen'], [s.at((mid + s.w) / 2, 6), ['bathroom', 'spa'], 'Bathroom']];
  for (const [p, wants, name] of rooms) if (!furnishAt(d, p, wants, look, name)) missed.push(`flat ${q.lead}: ${wants[0]}`);
}
/** Furnishes the room at a point with the first of these that fits. */
export function furnishAt(d: Draft, p: Vec2, wants: string[], look: string, name?: string): boolean {
  const floor = d.b.levels.indexOf(d.level);
  const done = wants.some((id) => { let good = false; d.edit((l) => { const i = spaces(l).rooms.findIndex((q) => contains(q.polygon, p)); good = i >= 0 && furnish(l, i, PRESETS.find((x) => x.id === id)!, look, d.b.levels[floor - 1] ?? null); }); return good; });
  if (name) d.edit((l) => { const room = spaces(l).rooms.find((q) => contains(q.polygon, p)); const f = room && l.rooms.find((q) => contains(room.polygon, q.anchor)); if (f) f.name = name; });
  return done;
}

/** A foyer, a big dark room behind it with rows of seats, and a picture running. */
function cinema(d: Draft, q: Unit): void {
  const { s } = q;
  const deep = s.zf - q.back;
  const hall = 4.6;
  d.on(0);
  d.line(s.at(0, hall), s.at(s.w, hall));
  for (const u of [1.6, s.w - 1.6]) d.opening('double', s.at(u, hall), { color: '#7a3338', frame: '#d2a76a' });
  d.opening('panel', s.at(s.w - 0.9, deep), { color: q.front.board, frame: q.front.trim });
  const [floor, wall] = ROOMS.cinema;
  d.finish(s.at(1, 1), q.name, { floor: paint('floor-tile', '#d9cbb2'), walls: paint('paint', '#e6cfa4') });
  d.finish(s.at(1, hall + 2), 'Picture room', { floor, walls: paint('paint', wall), ceiling: paint('paint', '#4a2c33') });
  s.put('popcorn-cart', s.w / 2 - 1.5, 3.7); s.pay(s.w / 2 + 0.2, 3.3, '#7a3338', '#d2a76a'); s.against('menu-board', 'n', s.w / 2, hall, { params: { icon: 10 }, text: 'Now showing' });
  s.put('bench', 1.2, 0.8, Math.PI); s.put('plant-floor', s.w - 0.6, 0.6); s.put('plant-floor', 0.5, 3.9); s.lights([s.w / 2, 1.8]);
  s.against('cinema-screen', 'n', s.w / 2, deep, { y: 1.85 });
  for (const v of [6.2, 7.4, 8.6, 9.8, 11]) for (const k of [-1.95, 0, 1.95]) s.put('cinema-seats', s.w / 2 + k, v, Math.PI);
  for (const v of [6, 12]) for (const side of ['w', 'e'] as const) s.against('sconce', side, side === 'w' ? 0 : s.w, v);
}

/** Draws shops, with everything in and on them, as one house. */
function build(d: Draft, units: Unit[], r: Rnd, missed: string[]): void {
  const { b } = d;
  b.origin = [0, 0.12, 0];
  // The floor is a hand's width above the paving, so no door needs steps.
  b.steps = [];
  b.foundation = paint('concrete', '#a7a196');
  const plain = paint('brick', '#b99a80');
  const trim = paint('trim-paint', '#efe7d6');
  b.roofs = [{ id: 'r1', type: 'flat', pitch: 0, overhang: 0.1, ridge: 'auto', finish: paint('membrane', '#8d8a84'), trim, soffit: trim }];
  if (units.some((q) => q.flat)) b.roofs.push({ ...structuredClone(b.roofs[0]!), id: 'low', low: true });
  d.level.wallHeight = TALL;
  for (const q of units) d.room(q.s.at(0, 0), [q.s.x(q.s.w), q.back]);
  for (const q of units) if (q.kind !== 'cinema') d.line(q.s.at(0, SALES), q.s.at(q.s.w, SALES));
  d.outside(plain);
  if (units.some((q) => q.flat)) {
    addLevel(b, false);
    d.on(1);
    d.level.wallHeight = 2.7;
    for (const q of units) if (q.flat) d.room(q.s.at(0, 0), [q.s.x(q.s.w), q.back]);
    d.outside(plain);
  }
  for (const q of units) dress(d, q, r);
  for (const q of units) {
    if (q.kind === 'cinema') { cinema(d, q); continue; }
    d.on(0);
    const [floor, wall] = ROOMS[q.kind];
    d.finish(q.s.at(1, 1), q.name, { floor, walls: paint('paint', wall) });
    if (q.flat) flat(d, q, r, missed);
    store(d, q);
    INSIDE[q.kind === 'market' ? 'cafe' : q.kind](q.s, q.door);
    // Pictures where a side wall is still bare.
    for (const side of ['w', 'e'] as const) for (const v of [1.6, 3.4, 5.2]) {
      const [was, had] = [d.trouble.length, new Set(Object.keys(d.level.objects))];
      q.s.against(v === 3.4 ? 'print-wide' : 'print-tall', side, side === 'w' ? 0 : q.s.w, v, { y: 1.85 });
      if (d.trouble.length > was) { d.trouble.length = was; for (const k of Object.keys(d.level.objects)) if (!had.has(k)) delete d.level.objects[k]; }
    }
  }
}

const place = (d: Draft, item: string, x: number, z: number, turn = 0, o: Extra = {}): void => { d.on(0); d.put(item, x, z, turn, o); };
const tree = (species: string, x: number, z: number, scale: number, r: Rnd) => ({ species, position: [Math.round(x * 10) / 10, Math.round(z * 10) / 10] as Vec2, scale, rotation: Math.round(r() * 62) / 10, variant: r() < 0.5 ? 0 : 1 });
/** A table outside with two chairs. */
function terrace(d: Draft, x: number, z: number): void { place(d, 'round-table', x, z); for (const s of [-1, 1]) place(d, 'dining-chair', x + s * 0.82, z, (-s * Math.PI) / 2); }

/** What stands on the paving in front, clear of the door and its way to the street. */
function forecourt(d: Draft, q: Unit, r: Rnd): void {
  const { s, kind, front: f } = q;
  const side = q.door > s.w / 2 ? 0 : s.w;
  const u = (k: number) => Math.abs(side - k);
  const at = (item: string, k: number, v: number, turn = 0, o: Extra = {}) => place(d, item, s.x(u(k)), s.zf - v, turn, o);
  at('board-stand', Math.abs(side - q.door) - 1.6, -2.4, 0.15, { params: { icon: ICONS.indexOf(ICON[kind]) }, finishes: { frame: paint('door-paint', f.board) } });
  if (kind === 'cafe' || kind === 'bakery' || kind === 'ice' || kind === 'diner' || kind === 'market') { terrace(d, s.x(u(1.6)), s.zf + 1.9); if (s.wide) terrace(d, s.x(u(s.w - 1.7)), s.zf + 1.9); }
  else if (kind === 'grocery') { at('fruit-stand', 1.3, -0.65); at('fruit-stand', 2.8, -0.65); at('park-bench', 1.6, -3.2, Math.PI); }
  else if (kind === 'flowers') { at('flower-stand', 1.2, -0.55); at('plant-stand', 2.6, -0.55); at('flower-pot', 1.1, -3.4); }
  else { at('park-bench', 1.7, -0.55); at('flower-pot', 0.45, -0.6, 0); }
  if (r() < 0.7) at('planter', s.w - 1.2, -3.5);
}

export function drawShops(seed: number): Drawn {
  const kinds = shopsOf(seed);
  if (kinds[0] === 'market') return drawMarket(seed);
  const r = dice(seed + 401);
  const d = new Draft();
  const { lot } = d;
  const missed: string[] = [];
  const order = r() < 0.5 ? kinds : [...kinds].reverse();
  // Two shops leave room beside them for a pocket garden; more of them fill the lot.
  const spans = order.map((k) => (k === 'cinema' ? 13.6 : kinds.length === 2 ? 11.2 : kinds.length === 3 ? 11.6 : 8.8) + Math.round((r() * 0.6 - 0.3) * 10) / 10);
  const total = spans.reduce((t, w) => t + w, 0);
  const pocket = 37.6 - total > 7 ? 37.6 - total : 0;
  let x = pocket && r() < 0.5 ? 18.8 - total : pocket ? -18.8 : -total / 2;
  const zf = 17.4;
  const shift = Math.floor(r() * FRONTS.length);
  const flats = order.map((k, i) => k !== 'cinema' && (i + seed) % 2 === 0);
  if (!flats.some(Boolean)) flats[order.findIndex((k) => k !== 'cinema')] = true;
  const units = order.map((kind, i): Unit => {
    const w = spans[i]!;
    const s = new Shop(d, Math.round(x * 100) / 100, w, zf, r() < 0.5);
    x += w;
    return { s, kind, front: FRONTS[(shift + i * 3) % FRONTS.length]!, name: NAMES[kind][Math.abs(Math.floor(seed / 10) + i + seed) % 3]!, back: kind === 'cinema' ? zf - 15 : zf - 11, door: w > 9.5 ? w / 2 : Math.round((w / 2 + (r() - 0.5) * 0.8) * 10) / 10, flat: flats[i]!, lead: i + 1 };
  });
  const name = units.map((q) => q.name).join(', ');
  Object.assign(lot, { id: `lot-shops-${seed}`, name });
  d.b.name = 'Main Street shops';
  build(d, units, r, missed);

  const slabs = paint('concrete', pick(r, ['#c9bfae', '#bfb8ab', '#cdbba3']));
  const left = units[0]!.s.a;
  lot.paths = [{ id: 'forecourt', points: [[-19.6, 19.75], [19.6, 19.75]], width: 4.4, finish: slabs }];
  for (const q of units) forecourt(d, q, r);
  // Behind: a paved lane along the back doors, round one end to the street.
  const deepest = Math.min(...units.map((q) => q.back));
  const lane = deepest - 1.3;
  lot.paths.push({ id: 'lane', points: [[left + 0.3, lane], [left + total - 0.3, lane]], width: 1.9, finish: slabs });
  for (const q of units) if (q.back > deepest + 1) lot.paths.push({ id: `back${q.lead}`, points: [[q.s.x(q.s.w - 1.3), q.back - 0.1], [q.s.x(q.s.w - 1.3), lane + 0.9]], width: 1.4, finish: slabs });
  for (const q of units) place(d, 'bin', q.s.x(q.s.w - 2.6), q.back - 0.5);
  lot.plants = [tree('live-oak', -13 + r() * 4, -9 - r() * 4, 0.95, r), tree('live-oak', 9 + r() * 5, -12 - r() * 3, 1.05, r), tree('crape-myrtle', -3 + r() * 5, -16, 1, r), tree('crape-myrtle', 17, -4, 0.95, r), tree('crape-myrtle', -17, -17, 0.95, r)];
  for (const s of [-1, 1]) place(d, 'park-bench', s * 3.2, lane - 3.4, s < 0 ? 0.3 : -0.3);
  terrace(d, 0, lane - 4.6);
  if (pocket) {
    const c = left < -18 ? 18.8 - pocket / 2 : -18.8 + pocket / 2;
    lot.paths.push({ id: 'pocket', points: [[c, 17.5], [c, 8.2]], width: 3, finish: slabs });
    place(d, 'fountain', c, 7);
    for (const s of [-1, 1]) { place(d, 'park-bench', c + s * 2.4, 13.5, (-s * Math.PI) / 2); place(d, 'flower-pot', c + s * 2.4, 11.9); place(d, 'flower-pot', c + s * 2.4, 15.1); place(d, 'garden-lamp', c + s * 1.9, 17); }
    lot.plants.push(tree('crape-myrtle', c - 3.4, 9.5, 0.95, r), tree('crape-myrtle', c + 3.4, 9.5, 0.95, r));
  }
  missed.push(...d.trouble);
  return { lot, name, missed };
}

/** Stalls round a fountain, trees, benches and a small cafe at the far end. */
function drawMarket(seed: number): Drawn {
  const r = dice(seed + 401);
  const d = new Draft();
  const { lot } = d;
  const missed: string[] = [];
  const turn = Math.abs(Math.floor(seed / 10));
  const name = NAMES.market[turn % 3]!;
  Object.assign(lot, { id: `lot-shops-${seed}`, name });
  d.b.name = 'Market cafe';
  const w = 10.4;
  const cafe: Unit = { s: new Shop(d, -w / 2, w, -7, r() < 0.5), kind: 'market', front: pick(r, FRONTS), name: NAMES.cafe[(turn + 1) % 3]!, back: -18, door: w / 2, flat: true, lead: 1 };
  build(d, [cafe], r, missed);
  const slabs = paint('concrete', pick(r, ['#cbbda5', '#c4b8a4', '#d0c0a6']));
  lot.paths = [-1, 0, 1].map((k) => ({ id: `square${k + 1}`, points: [[k * 9.2, 21.7], [k * 9.2, -6.9]] as Vec2[], width: 9.2, finish: slabs }));
  place(d, 'fountain', 0, 7);
  const goods = ['stall-fruit', 'stall-flowers', 'stall-bread', 'stall-pottery'];
  const stripes = ['#7a9f58', '#c4574a', '#4f8bab', '#e0a13f', '#b9738a', '#3f7d74'];
  // Two rows of stalls, their fronts to the middle.
  for (const s of [-1, 1]) [15.2, 10.4, 5.6, 0.8].forEach((z, i) => place(d, goods[(i + (s > 0 ? 2 : 0) + turn) % 4]!, s * 7.6, z, (-s * Math.PI) / 2, { finishes: { canopy: paint('door-paint', stripes[(i * 2 + (s > 0 ? 1 : 0) + turn) % 6]!) } }));
  for (const s of [-1, 1]) { place(d, 'park-bench', s * 2.9, 7, (s * Math.PI) / 2); place(d, 'park-bench', s * 12.4, 7.9, (-s * Math.PI) / 2); place(d, 'planter', s * 3.4, 19.8); place(d, 'flower-pot', s * 2, 13); place(d, 'flower-pot', s * 2, 1.4); place(d, 'bin', s * 12.6, 4.2); for (const z of [17.5, 2.4]) place(d, 'garden-lamp', s * 2.4, z); }
  for (const s of [-1, 1]) terrace(d, s * 3.4, -4.6);
  place(d, 'popcorn-cart', 3.6, 16.4, -0.4);
  place(d, 'board-stand', -4.6, 17.6, 0.2, { params: { icon: 2 } });
  lot.plants = [-1, 1].flatMap((s) => [tree('live-oak', s * 16.6, 12, 0.85, r), tree('live-oak', s * 16.4, -1, 0.9, r), tree('crape-myrtle', s * 10.5, -10.5, 1, r), tree('crape-myrtle', s * 12, -17, 1, r), tree('crape-myrtle', s * 16.8, 19, 0.85, r)]);
  missed.push(...d.trouble);
  return { lot, name, missed };
}
