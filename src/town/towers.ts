import { dressFront } from '../edit/front';
import { addLevel, restack, uid } from '../edit/plan';
import { PRESETS, furnish } from '../edit/whole';
import { ITEMS } from '../catalog/items';
import { NEW } from '../model/elevators';
import { spaces } from '../model/outdoors';
import { contains } from '../model/rooms';
import type { Finish, Level, Roof, Vec2 } from '../model/types';
import { dice, type Rnd } from './architect';
import { Draft, paint } from './draft';
import type { Drawn } from './draw';

/**
 * Downtown: office towers, apartment blocks, hotels, a library, a museum and plazas.
 * Each draws its lobby, one plan for every width it has, and a top floor; the floors
 * between are copies with small differences. All of them are ordinary documents.
 */
type Rect = [x0: number, z0: number, x1: number, z1: number];
type Use = 'offices' | 'flats' | 'hotel' | 'library' | 'museum';
interface Look {
  walls: Finish;
  /** The ground floor, when it differs. */
  base?: Finish;
  trim: string;
  /** Window for the floors above, how far apart, and the one for the ground floor. */
  window: string;
  every: number;
  shop: string;
  roof: Pick<Roof, 'type' | 'pitch' | 'overhang' | 'finish'>;
  inside: string;
  floor: Finish;
  wall: string;
  /** What the elevator's shaft is clad in. */
  shaft: Finish;
}

/** Back of every building, and the depth of the strip of rooms beside the elevator. */
const [HALL, CORE] = [2.4, 4.3];
const FLAT = (color: string): Look['roof'] => ({ type: 'flat', pitch: 0.4, overhang: 0.3, finish: paint('membrane', color) });

const GLASS: Look[] = [
  { walls: paint('concrete', '#54646d'), base: paint('stone', '#c9c5bb'), trim: '#36434a', window: 'glazed', every: 3.75, shop: 'glazed', roof: FLAT('#6d7276'), inside: 'nordic', floor: paint('carpet', '#7f8f96'), wall: '#eef0ee', shaft: paint('paint', '#4f6b73') },
  { walls: paint('concrete', '#d9ddd8'), base: paint('polished-concrete', '#8f9a98'), trim: '#e9ece8', window: 'wall', every: 3.4, shop: 'glazed', roof: FLAT('#a7aba7'), inside: 'coast', floor: paint('oak-floor', '#e8dcc8'), wall: '#f3f4f3', shaft: paint('paint', '#4a7f8c') },
  { walls: paint('concrete', '#3f6f73'), base: paint('stone', '#d8d0c0'), trim: '#cfe0dc', window: 'glazed', every: 3.75, shop: 'glazed', roof: FLAT('#5d6d6d'), inside: 'mono', floor: paint('carpet', '#66777a'), wall: '#eef0ee', shaft: paint('paint', '#b4654a') },
];
const STONE: Look[] = [
  { walls: paint('stone', '#dccfb4'), base: paint('stone', '#b9ab92'), trim: '#efe6d2', window: 'steel', every: 2.7, shop: 'picture', roof: { type: 'hip', pitch: 0.95, overhang: 0.35, finish: paint('metal-roof', '#5f8a7d') }, inside: 'loft', floor: paint('walnut-floor', '#b59a80'), wall: '#f1ede4', shaft: paint('paint', '#7d5a45') },
  { walls: paint('stone', '#cbb9a6'), base: paint('stone', '#8d7f72'), trim: '#e8dccb', window: 'hung', every: 2.2, shop: 'picture', roof: { type: 'hip', pitch: 0.8, overhang: 0.35, finish: paint('metal-roof', '#8a5a48') }, inside: 'night', floor: paint('carpet', '#8a7468'), wall: '#f1ede4', shaft: paint('paint', '#4b4a63') },
];
const BRICK: Look[] = [
  { walls: paint('brick', '#a4573f'), base: paint('stone', '#cfc5b2'), trim: '#f1ebdd', window: 'hung', every: 2.3, shop: 'picture', roof: FLAT('#6c6660'), inside: 'farm', floor: paint('oak-floor', '#e8dcc8'), wall: '#f1ede4', shaft: paint('paint', '#7f8a5c') },
  { walls: paint('brick', '#c9a06c'), base: paint('brick', '#7d5a45'), trim: '#36433f', window: 'casement', every: 2.5, shop: 'steel', roof: FLAT('#6c6660'), inside: 'garden', floor: paint('ash-floor', '#e8dcc8'), wall: '#f4f1e9', shaft: paint('paint', '#4d6a56') },
  { walls: paint('brick', '#7c4a44'), base: paint('stucco', '#e6ddcb'), trim: '#ece4d4', window: 'steel', every: 2.6, shop: 'steel', roof: FLAT('#5d5856'), inside: 'plum', floor: paint('walnut-floor', '#c4aa94'), wall: '#efe9dc', shaft: paint('paint', '#7a5068') },
];
const HOTEL: Look[] = [
  { walls: paint('stucco', '#e8b79a'), base: paint('stucco', '#f3e6d0'), trim: '#fbf3e4', window: 'casement', every: 2.6, shop: 'arched', roof: { type: 'hip', pitch: 0.5, overhang: 0.6, finish: paint('metal-roof', '#4f7f86') }, inside: 'rose', floor: paint('carpet', '#a8625c'), wall: '#f6ead9', shaft: paint('paint', '#a8625c') },
  { walls: paint('stucco', '#f0e3c4'), base: paint('stone', '#c3a988'), trim: '#4d6a66', window: 'casement', every: 2.6, shop: 'arched', roof: FLAT('#8f8a80'), inside: 'sunny', floor: paint('carpet', '#4d7a78'), wall: '#f4f1e9', shaft: paint('paint', '#4d7a78') },
];
const CIVIC: Look[] = [
  { walls: paint('stone', '#e6ddc8'), trim: '#f6efdf', window: 'arched', every: 3, shop: 'arched', roof: { type: 'hip', pitch: 0.42, overhang: 0.6, finish: paint('metal-roof', '#6a9384') }, inside: 'loft', floor: paint('oak-floor', '#d9bd94'), wall: '#f1ede4', shaft: paint('paint', '#7d5a45') },
  { walls: paint('stucco', '#f1eee6'), base: paint('stucco', '#d96f4e'), trim: '#e9e6de', window: 'ribbon', every: 5.2, shop: 'glazed', roof: FLAT('#b9b6ae'), inside: 'mono', floor: paint('polished-concrete', '#cfcac0'), wall: '#f6f5f1', shaft: paint('paint', '#b4654a') },
];

/** What stands on consecutive lots: tall beside low, glass beside brick, a plaza every sixth. */
const ORDER = ['glass', 'brick', 'stone', 'plaza', 'hotel', 'glass', 'library', 'stone', 'brick', 'plaza', 'glass', 'museum', 'hotel', 'stone', 'glass', 'plaza', 'brick', 'stone'] as const;
const NAMES = ['Halden', 'Marlow', 'Orrin', 'Castell', 'Tamsin', 'Beacon', 'Larkspur', 'Quill', 'Ardmore', 'Juniper', 'Saffron', 'Winslow', 'Pellworth', 'Cobalt', 'Foxglove', 'Merriden'];
const pick = <T>(r: Rnd, of: readonly T[]): T => of[Math.floor(r() * of.length)]!;
const between = (r: Rnd, a: number, b: number) => a + r() * (b - a);
const half = (v: number) => Math.round(v * 2) / 2;

/** Pictures, screens and the like that hang across a window, a door or an archway. */
export function coveringWindows(l: Level): string[] {
  return Object.entries(l.objects).filter(([, o]) => {
    const spec = ITEMS[o.item]!;
    if (spec.mount !== 'wall') return false;
    const [w, h] = [spec.size[0]! / 2, spec.size[1]! / 2];
    return Object.values(l.walls).some((k) => {
      const [a, b] = [l.nodes[k.a]!, l.nodes[k.b]!];
      const len = Math.hypot(b[0] - a[0], b[1] - a[1]);
      const [ux, uz] = [(b[0] - a[0]) / len, (b[1] - a[1]) / len];
      const [dx, dz] = [o.position[0] - a[0], o.position[2] - a[1]];
      if (Math.abs(dx * uz - dz * ux) > k.thickness / 2 + 0.12 || Math.abs(ux * Math.cos(o.rotation) - uz * Math.sin(o.rotation)) < 0.9) return false;
      const t = dx * ux + dz * uz;
      return k.openings.some((g) => t + w > g.offset - 0.06 && t - w < g.offset + g.width + 0.06 && o.position[1] + h > g.sill - 0.06 && o.position[1] - h < g.sill + g.height + 0.06);
    });
  }).map(([id]) => id);
}

/** A tower being drawn. X is measured from the elevator, which stands at the middle of the back wall. */
class Tower extends Draft {
  constructor(readonly r: Rnd, readonly look: Look, readonly back: number) { super(); }
  /** Puts a piece down where there is room for it, and leaves it out where there is not. */
  soft(item: string, x: number, z: number, turn = 0, o: { y?: number; finishes?: Record<string, Finish> } = {}): boolean {
    const n = this.trouble.length;
    const had = Object.keys(this.level.objects).length;
    this.put(item, x, z, turn, o);
    if (this.trouble.length === n) return true;
    this.trouble.length = n;
    const keys = Object.keys(this.level.objects);
    if (keys.length > had) delete this.level.objects[keys[keys.length - 1]!];
    return false;
  }
  shell(w: number, front: number): void { this.room([-w, this.back], [w, front]); }
  /** The hall the elevator opens into, with a way through at its front. */
  hall(front: number, name: string): void {
    for (const x of [-HALL, HALL]) this.line([x, this.back], [x, front]);
    this.line([-HALL, front], [HALL, front]);
    this.name([0, front - 0.5], name);
  }
  name(at: Vec2, name: string, floor = this.look.floor, wall = this.look.wall): void { this.finish(at, name, { floor, ceiling: paint('paint', '#f4f2ec'), walls: paint('paint', wall) }); }
  /** Furnishes a room with the first of these sets that fits. */
  fill(at: Vec2, wants: string[], style = this.look.inside): void {
    const done = wants.some((id) => {
      let good = false;
      this.edit((l) => { const i = spaces(l).rooms.findIndex((q) => contains(q.polygon, at)); good = i >= 0 && furnish(l, i, PRESETS.find((p) => p.id === id)!, style); });
      return good;
    });
    if (!done) this.trouble.push(`no room for ${wants.join(' or ')} at ${at}`);
  }
  /** Windows in even bays along every outside wall. The elevator's back wall stays closed. */
  windows(id: string, every = this.look.every): void {
    const l = this.level;
    const s = spaces(l);
    const spots: Vec2[] = [];
    for (const [k, w] of Object.entries(l.walls)) {
      if (w.type !== 'exterior' || (s.inside.has(`${k}left`) === s.inside.has(`${k}right`))) continue;
      const [a, b] = [l.nodes[w.a]!, l.nodes[w.b]!];
      const len = Math.hypot(b[0] - a[0], b[1] - a[1]);
      const n = Math.max(1, Math.floor((len - 0.3) / every));
      for (let i = 0; i < n; i++) {
        const t = (i + 0.5) / n;
        const p: Vec2 = [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t];
        if (Math.abs(p[1] - this.back) < 0.1 && Math.abs(p[0]) < 2.6) continue;
        if (w.openings.some((o) => Math.abs(o.offset + o.width / 2 - t * len) < o.width / 2 + every / 2)) continue;
        spots.push(p);
      }
    }
    const n = this.trouble.length;
    for (const p of spots) this.opening(id, p, { frame: this.look.trim });
    // A short piece of wall may stay closed.
    this.trouble.length = n;
  }

  /* ——— Rooms by use ——— */
  desks([x0, z0, x1, z1]: Rect): void {
    const [nx, nz] = [Math.max(1, Math.floor((x1 - x0) / 5)), Math.max(1, Math.floor((z1 - z0) / 4.8))];
    const [w, d] = [(x1 - x0) / nx, (z1 - z0) / nz];
    const rest = Math.floor(this.r() * nx * nz);
    for (let i = 0; i < nx; i++) for (let k = 0; k < nz; k++) {
      const [x, z] = [x0 + (i + 0.5) * w, z0 + (k + 0.5) * d];
      this.soft('ceiling-light', x, z);
      // The way in from the elevator stays free, and one corner is for sitting together.
      if (Math.abs(x) < 1.6 && k === 0) continue;
      if (i * nz + k === rest) { this.sofas(x, z); continue; }
      for (const s of [-1, 1]) {
        this.soft('office-desk', x + s * 0.77, z + 0.39, 0);
        this.soft('office-desk', x + s * 0.77, z - 0.39, Math.PI);
        this.soft('office-chair', x + s * 0.77 - 0.1, z + 1.12, Math.PI + between(this.r, -0.4, 0.4));
        this.soft('office-chair', x + s * 0.77 + 0.1, z - 1.12, between(this.r, -0.4, 0.4));
      }
      if ((i + k) % 2) this.soft('plant-floor', x + 1.85, z);
    }
  }
  sofas(x: number, z: number): void {
    this.soft('rug', x, z);
    this.soft('coffee-table', x, z, Math.PI / 2);
    this.soft('sofa', x, z - 1.35, 0);
    for (const s of [-1, 1]) this.soft('armchair', x + s * 1.75, z + 0.35, s > 0 ? -Math.PI / 2 : Math.PI / 2);
    this.soft('plant-floor', x + 1.45, z - 1.4);
  }
  tables([x0, z0, x1, z1]: Rect): void {
    const [nx, nz] = [Math.max(1, Math.floor((x1 - x0) / 2.9)), Math.max(1, Math.floor((z1 - z0) / 2.9))];
    for (let i = 0; i < nx; i++) for (let k = 0; k < nz; k++) {
      const [x, z] = [x0 + ((i + 0.5) * (x1 - x0)) / nx, z0 + ((k + 0.5) * (z1 - z0)) / nz];
      if (!this.soft('round-table', x, z)) continue;
      for (const a of [0, 1, 2, 3]) this.soft('dining-chair', x + Math.sin((a * Math.PI) / 2) * 0.85, z + Math.cos((a * Math.PI) / 2) * 0.85, (a * Math.PI) / 2 + Math.PI);
      if ((i + k) % 2 === 0) this.soft('pendant', x, z);
    }
  }
  shelves([x0, z0, x1, z1]: Rect): void {
    const rows = Math.max(1, Math.floor((z1 - z0) / 2.6));
    for (let k = 0; k < rows; k++) {
      const z = z0 + ((k + 0.5) * (z1 - z0)) / rows;
      const n = Math.max(1, Math.floor((x1 - x0) / 2.04));
      for (let i = 0; i < n; i++) this.soft('book-stack', (x0 + x1) / 2 + (i - (n - 1) / 2) * 2.04, z);
      if (k % 2 === 0) this.soft('ceiling-light', (x0 + x1) / 2, z + 1.3);
    }
  }
  pictures([x0, z0, x1, z1]: Rect): void {
    for (let x = x0 + 1.6; x < x1 - 1; x += 2.6) for (const [z, t] of [[z0, 0], [z1, Math.PI]] as const) this.hang(x, z, t);
    for (let z = z0 + 1.6; z < z1 - 1; z += 2.6) for (const [x, t] of [[x0, Math.PI / 2], [x1, -Math.PI / 2]] as const) this.hang(x, z, t);
    const [x, z] = [(x0 + x1) / 2, (z0 + z1) / 2];
    for (const s of [-1, 1]) { this.soft('bench', x, z + s * 0.5, s > 0 ? 0 : Math.PI); this.soft('ceiling-light', x + s * 2, z); }
  }
  private hang(x: number, z: number, turn: number): void { this.soft(pick(this.r, ['print-wide', 'print-tall', 'print-wide']), x + Math.sin(turn) * 0.09, z + Math.cos(turn) * 0.09, turn, { y: 1.6 }); }

  /* ——— Floors ——— */
  /** The ground floor: a lobby in the middle, something for everyone at either side. */
  lobby(use: Use, w: number, front: number): void {
    const { back } = this;
    this.level.wallHeight = 3.9;
    this.shell(w, front);
    const mid = Math.min(5.2, w - 4.4);
    for (const x of [-mid, mid]) this.line([x, back], [x, front]);
    this.name([0, front - 1], 'Lobby', paint('marble', '#e6e1d6'));
    const wings: Record<Use, [string, string]> = { offices: ['Coffee bar', 'Shared desks'], flats: ['Reading room', 'Common table'], hotel: ['Restaurant', 'Lounge'], library: ['Fiction', 'Children'], museum: ['East gallery', 'West gallery'] };
    wings[use].forEach((n, i) => this.name([(i ? 1 : -1) * (w - 1), front - 1], n));
    for (const x of [-mid, mid]) for (const z of [back + CORE + 1.6, front - 3.4]) if (z < front - 2) this.opening('archway', [x, z], { width: 1.9, height: 2.5, frame: this.look.trim });
    this.opening('french', [0, front], { color: this.look.trim, frame: this.look.trim });
    for (const s of [-1, 1]) this.opening('picture', [s * (mid / 2 + 0.75), front], { frame: this.look.trim, width: 1.8, height: 2.3, sill: 0.3 });
    this.windows(this.look.shop, Math.max(3, this.look.every));
    // The way from the door to the elevator is straight and free.
    const z = (back + front) / 2;
    const [L, R] = [Math.PI / 2, -Math.PI / 2];
    this.soft('reception', -mid + 1.95, z - 0.4);
    this.soft('office-chair', -mid + 1.95, z - 1.35, 0);
    this.soft('print-wide', -mid + 0.07, z - 1.2, L, { y: 1.75 });
    this.sofas(mid - 2.35, z + 1.4);
    // Runners show the way in, with plants, pictures and lamps along it.
    for (let q = back + 4.6; q < front - 2; q += 3.1) this.soft('rug', 0, q, L);
    for (const s of [-1, 1]) for (const q of [front - 6.2, front - 1.2]) if (q > z + 3 || s < 0) {
      const at = s * (mid - 0.6);
      this.soft('cypress-pot', at, q);
      this.soft('print-tall', s * (mid - 0.07), q - 0.95, s < 0 ? L : R, { y: 1.7 });
    }
    this.soft('bench', -mid + 0.4, front - 4.9, L);
    for (const k of [0.2, 0.5, 0.8]) for (const s of [-1, 1]) this.soft(k === 0.5 ? 'pendant' : 'ceiling-light', s * mid * 0.45, back + 2.2 + (front - back - 2.2) * k);
    for (const s of [-1, 1]) { this.soft('plant-floor', s * (HALL - 0.4), back + 0.5); this.soft('print-wide', s * (HALL + 0.9), back + 0.09, 0, { y: 1.7 }); }
    const wing = (s: -1 | 1): Rect => (s < 0 ? [-w + 0.4, back + 0.5, -mid - 0.4, front - 0.5] : [mid + 0.4, back + 0.5, w - 0.4, front - 0.5]);
    const [l, r] = [wing(-1), wing(1)];
    if (use === 'offices') { this.tables(l); this.desks(r); }
    if (use === 'flats') { this.shelves([l[0], l[1], l[2], l[1] + 5]); this.sofas((l[0] + l[2]) / 2, front - 3); this.tables(r); }
    if (use === 'hotel') { this.tables(l); this.sofas((r[0] + r[2]) / 2, front - 3); this.sofas((r[0] + r[2]) / 2, back + 3); }
    if (use === 'library') { this.shelves(l); this.shelves([r[0], r[1], r[2], r[1] + 4.5]); this.sofas((r[0] + r[2]) / 2, front - 3); }
    if (use === 'museum') { this.pictures([-w + 0.08, back + 0.08, -mid - 0.06, front - 0.08]); this.pictures([mid + 0.06, back + 0.08, w - 0.08, front - 0.08]); }
  }

  /** Open desks at the windows, small rooms beside the elevator. */
  offices(w: number, front: number): void {
    const { back } = this;
    this.shell(w, front);
    this.hall(back + CORE, 'Elevator hall');
    const c = back + CORE;
    for (const s of [-1, 1]) this.line([s * w, c], [s * HALL, c]);
    const cut = (w + HALL) / 2 + 0.4;
    if (w > 8.4) for (const s of [-1, 1]) this.line([s * cut, back], [s * cut, c]);
    this.name([0, front - 1], 'Office');
    const cool = paint('ash-floor', '#e8dcc8');
    this.name([-w + 0.6, back + 0.6], 'Meeting room', cool, pick(this.r, ['#cfe0dc', '#e9cfae', '#d5dbe6']));
    this.name([w - 0.6, back + 0.6], 'Quiet room', cool);
    if (w > 8.4) { this.name([-HALL - 0.6, back + 0.6], 'Kitchen', cool); this.name([HALL + 0.6, back + 0.6], 'Washroom', paint('floor-tile', '#d8d2c5'), '#dfe9e6'); }
    this.opening('archway', [0, c], { width: 2, height: 2.4, frame: this.look.trim });
    for (const x of w > 8.4 ? [-(w + cut) / 2, (w + cut) / 2, -(HALL + cut) / 2, (HALL + cut) / 2] : [-(w + HALL) / 2, (w + HALL) / 2]) this.opening('glass', [x, c], { color: this.look.trim, frame: this.look.trim });
    this.windows(this.look.window);
    this.soft('ceiling-light', 0, c - 1.1);
    this.soft('plant-floor', HALL - 0.45, c - 0.5);
    const mx = w > 8.4 ? -(w + cut) / 2 : -(w + HALL) / 2;
    this.soft('meeting-table', mx, back + 2);
    for (const x of [-0.8, 0, 0.8]) for (const s of [-1, 1]) this.soft('office-chair', mx + x, back + 2 + s * 0.88, s > 0 ? Math.PI : 0);
    this.soft('pendant', mx, back + 2);
    this.soft('office-desk', -mx, back + 1.7, 0);
    this.soft('office-chair', -mx, back + 2.45, Math.PI);
    this.soft('ceiling-light', -mx, back + 2.2);
    if (w > 8.4) { this.fill([-HALL - 0.6, back + 0.6], ['kitchen', 'dining', 'den']); this.fill([HALL + 0.6, back + 0.6], ['bathroom', 'spa'], 'coast'); }
    this.desks([-w + 0.3, c + 0.3, w - 0.3, front - 0.3]);
  }

  /** Four flats around the hall. */
  flats(w: number, front: number, balconies: boolean): void {
    const { back } = this;
    const mid = back + (front - back) / 2;
    this.shell(w, front);
    this.hall(mid, 'Hall');
    const c = mid - 5.2;
    const f = mid + 4.3;
    const styles = [this.look.inside, 'nordic', 'coast', 'rose', 'loft', 'sunny'].sort(() => this.r() - 0.5);
    const bed = (HALL + w) / 2 + 0.2;
    const doorway = { color: '#efe9dc', frame: this.look.trim };
    this.line([0, mid], [0, front]);
    for (const s of [-1, 1]) {
      const X = (x: number) => s * x;
      this.line([X(w), mid], [X(HALL), mid]);
      // Toward the back: bedroom and bath behind, kitchen and living room before them.
      this.line([X(w), c], [X(HALL), c]);
      this.line([X(bed), back], [X(bed), c]);
      this.line([X(HALL + 3.9), c], [X(HALL + 3.9), mid]);
      // Toward the street: living room and kitchen along the windows.
      this.line([X(w), f], [0, f]);
      this.line([X(w - 4.6), mid], [X(w - 4.6), f]);
      this.line([X(HALL + 0.2), mid], [X(HALL + 0.2), f]);
      this.line([X(4.3), f], [X(4.3), front]);
    }
    if (balconies) for (const s of [-1, 1]) { this.room([s * (w - 1.2), front], [s * (w - 4.6), front + 1.5]); }
    const deck = paint('concrete', '#b9b4aa');
    for (const s of [-1, 1]) {
      const X = (x: number) => s * x;
      const [one, two] = s < 0 ? [styles[0]!, styles[1]!] : [styles[2]!, styles[3]!];
      if (balconies) { this.edge('railing', 'iron', [X(w - 2.9), front + 1.5], [X(w - 1.2), front + 0.7], [X(w - 4.6), front + 0.7]); this.finish([X(w - 2.9), front + 0.7], 'Balcony', { floor: deck }); this.opening('french', [X(w - 2.9), front], { color: this.look.trim, frame: this.look.trim }); }
      this.opening('panel', [X(HALL), mid - 1], { color: '#4d6a66', frame: this.look.trim });
      this.opening('panel', [X(1.2), mid], { color: '#4d6a66', frame: this.look.trim });
      this.opening('archway', [X(HALL + 3.9), mid - 2.4], { width: 1.5, height: 2.3, frame: this.look.trim });
      this.opening('panel', [X(w - 1), c], doorway);
      this.opening('panel', [X(HALL + 1), c], doorway);
      this.opening('archway', [X(1.3), f], { width: 1.4, height: 2.3, frame: this.look.trim });
      this.opening('archway', [X(4.3), front - 1.6], { width: 1.5, height: 2.3, frame: this.look.trim });
      this.opening('panel', [X(w - 3.9), f], doorway);
      this.opening('panel', [X(HALL + 0.2), f - 0.8], doorway);
      const wet = paint('floor-tile', '#d8d2c5');
      for (const [p, n] of [[[w - 1, c + 1], 'Living room'], [[HALL + 1, c + 1], 'Kitchen'], [[w - 1, back + 1], 'Bedroom'], [[w - 1, front - 1], 'Living room'], [[2, front - 1], 'Kitchen'], [[w - 1, mid + 1], 'Bedroom'], [[1, mid + 1], 'Entry']] as [Vec2, string][]) this.name([X(p[0]), p[1]], n);
      for (const p of [[HALL + 1, back + 1], [HALL + 1.2, mid + 1]] as Vec2[]) this.name([X(p[0]), p[1]], 'Bathroom', wet, '#dfe9e6');
      this.rooms.push(
        [[X(w - 1), c + 1], ['living', 'den'], one], [[X(HALL + 1), c + 1], ['kitchen', 'island'], one], [[X(w - 1), back + 1], ['bedroom', 'guest', 'kids'], one], [[X(HALL + 1), back + 1], ['bathroom', 'spa'], one],
        [[X(w - 1), front - 1], ['living', 'den'], two], [[X(2), front - 1], ['kitchen', 'dining'], two], [[X(w - 1), mid + 1], ['bedroom', 'guest', 'kids'], two], [[X(HALL + 1.2), mid + 1], ['bathroom'], two],
      );
    }
    this.windows(this.look.window);
    for (const [p, wants, style] of this.rooms.splice(0)) this.fill(p, wants, style);
    this.soft('ceiling-light', 0, mid - 1.4);
    this.soft('plant-floor', -HALL + 0.4, back + 3.4);
    for (let q = back + 4.4; q < mid - 1.2; q += 2.9) { this.soft('rug', 0, q, Math.PI / 2); for (const s of [-1, 1]) if (q < mid - 2.4) this.soft('print-wide', s * (HALL - 0.07), q, s < 0 ? Math.PI / 2 : -Math.PI / 2, { y: 1.6 }); }
    for (const s of [-1, 1]) this.soft('ceiling-light', s * 1.2, mid + 2);
  }
  private readonly rooms: [Vec2, string[], string][] = [];

  /** Rooms with a bath on both sides of a corridor. */
  suites(w: number, front: number): void {
    const { back } = this;
    const mid = back + 6.6;
    const c = mid + 1.8;
    this.shell(w, front);
    this.hall(mid, 'Elevator hall');
    this.line([-w, mid], [-HALL, mid]);
    this.line([HALL, mid], [w, mid]);
    this.line([-w, c], [w, c]);
    const red = this.look.floor;
    this.name([w - 1, mid + 0.9], 'Corridor', red);
    this.opening('archway', [0, mid], { width: 2.2, height: 2.4, frame: this.look.trim });
    const n = Math.max(3, Math.floor((2 * w) / 5.2));
    const cells: [number, number, number, number][] = [];
    for (let i = 0; i < n; i++) cells.push([-w + (2 * w * i) / n, -w + (2 * w * (i + 1)) / n, c, front]);
    const m = Math.max(1, Math.floor((w - HALL) / 5));
    for (let i = 0; i < m; i++) { const [a, b] = [HALL + ((w - HALL) * i) / m, HALL + ((w - HALL) * (i + 1)) / m]; cells.push([a, b, mid, back], [-b, -a, mid, back]); }
    for (const [a, b, from, to] of cells) {
      const s = Math.sign(to - from);
      if (b < w - 0.1 && Math.abs(b + HALL) > 0.1) this.line([b, from], [b, to]);
      this.line([a, from + s * 2.7], [a + 2.5, from + s * 2.7]);
      this.line([a + 2.5, from], [a + 2.5, from + s * 2.7]);
    }
    cells.forEach(([a, b, from], i) => {
      const s = from === c ? 1 : -1;
      this.opening('panel', [a + 3.2, from], { color: this.look.trim === '#fbf3e4' ? '#8a4f4a' : this.look.trim, frame: this.look.trim });
      this.opening('panel', [a + 2.5, from + s * 1.9], { color: '#efe9dc', frame: this.look.trim, width: 0.8 });
      this.name([a + 0.5, from + s * 0.5], 'Bathroom', paint('floor-tile', '#d8d2c5'), '#dfe9e6');
      this.name([b - 0.5, from + s * 3.6], `Room ${i + 1}`, paint('carpet', '#cbb9a2'), pick(this.r, ['#f6ead9', '#e3ebe4', '#efe0d6']));
    });
    this.windows(this.look.window);
    for (const [a, b, from, to] of cells) {
      const s = Math.sign(to - from);
      const z = from + s * 4.55;
      const [L, R] = [Math.PI / 2, -Math.PI / 2];
      this.soft('bed-queen', a + 1.2, z, L);
      for (const k of [-1, 1]) { this.soft('nightstand', a + 0.32, z + k * 1.13, L); this.soft('lamp-table', a + 0.32, z + k * 1.13, L, { y: 0.52 }); }
      this.soft('rug-plain', a + 2.1, z, L);
      this.soft('dresser', b - 0.36, z, R);
      this.soft('television', b - 0.09, z, R, { y: 1.45 });
      this.soft('print-wide', a + 0.09, z, L, { y: 1.75 });
      this.soft('armchair', b - 0.75, to - s * 0.8, s > 0 ? Math.PI * 1.2 : -0.4);
      this.soft('ceiling-light', a + 3, z);
      this.soft('toilet', a + 0.45, from + s * 0.8, L);
      this.soft('vanity', a + 1.25, from + s * 0.42, s > 0 ? 0 : Math.PI);
      this.soft('shower', a + 0.65, from + s * 2.1, s > 0 ? Math.PI : 0);
      this.soft('ceiling-light', a + 1.4, from + s * 1.4);
    }
    for (const x of [-0.62, 0, 0.62]) this.soft(x ? 'sconce' : 'ceiling-light', x * w, x ? mid + 0.09 : mid - 1.5, 0);
    for (const x of [-1.6, 1.6]) this.soft('armchair', x, mid - 0.75, Math.PI);
  }

  reading(w: number, front: number, use: Use): void {
    const { back } = this;
    this.shell(w, front);
    this.name([0, front - 1], use === 'library' ? 'Reading room' : 'Upper gallery');
    if (use === 'museum') { for (const s of [-1, 1]) this.line([s * 5, back], [s * 5, front]); for (const s of [-1, 1]) { this.name([s * (w - 1), front - 1], s < 0 ? 'Blue gallery' : 'Red gallery', this.look.floor, s < 0 ? '#7f9fb4' : '#c98a78'); this.opening('archway', [s * 5, front - 3], { width: 2, height: 2.5 }); } }
    this.windows(this.look.window);
    this.soft('ceiling-light', 0, back + 3.2);
    if (use === 'library') {
      this.shelves([-w + 0.4, back + 0.5, -3, front - 5.5]);
      this.shelves([3, back + 0.5, w - 0.4, front - 5.5]);
      for (let x = -w + 2.5; x < w - 2; x += 3.4) { if (!this.soft('meeting-table', x, front - 3)) continue; for (const k of [-0.7, 0.7]) for (const s of [-1, 1]) this.soft('dining-chair', x + k, front - 3 + s * 0.85, s > 0 ? Math.PI : 0); this.soft('pendant', x, front - 3); }
    } else {
      this.pictures([-w + 0.08, back + 0.08, -5.06, front - 0.08]);
      this.pictures([5.06, back + 0.08, w - 0.08, front - 0.08]);
      this.sofas(0, front - 3);
    }
  }

  /** The best place in the building: a bright room and a terrace over the street. */
  top(use: Use, w: number, front: number): void {
    const { back } = this;
    const edge = front - Math.min(6.5, (front - back) * 0.36);
    this.room([-w, back], [w, edge]);
    this.room([-w, edge], [w, front]);
    this.edge('railing', 'glass', [0, front], [-w, (edge + front) / 2], [w, (edge + front) / 2]);
    this.finish([0, front - 1], 'Roof terrace', { floor: paint('oak-floor', '#c9a883') });
    const flat = use === 'flats';
    if (flat) for (const s of [-1, 1]) { this.line([s * HALL, back], [s * HALL, back + CORE]); this.line([s * HALL, back + CORE], [s * w, back + CORE]); }
    this.name([0, edge - 0.6], flat ? 'Penthouse' : use === 'hotel' ? 'Sky bar' : 'Sky lounge', paint('walnut-floor', '#c4aa94'));
    if (flat) { this.name([-w + 1, back + 1], 'Bedroom'); this.name([w - 1, back + 1], 'Bathroom', paint('marble', '#eceae5')); for (const s of [-1, 1]) this.opening('panel', [s * (HALL + 1.2), back + CORE], { color: '#efe9dc', frame: this.look.trim }); }
    this.opening('slider', [0, edge], { frame: this.look.trim, color: this.look.trim });
    for (const s of [-1, 1]) this.opening('wall', [s * Math.min(4.6, w - 2), edge], { frame: this.look.trim });
    this.windows(this.look.window);
    this.soft('ceiling-light', 0, back + 3.2);
    const z = (back + (flat ? CORE : 0) + edge) / 2;
    const m = (w + HALL) / 2;
    if (flat) { this.fill([-w + 1, back + 1], ['suite', 'bedroom', 'guest']); this.fill([w - 1, back + 1], ['spa', 'bathroom']); }
    this.sofas(-m, flat ? (z + edge) / 2 - 0.8 : z);
    if (flat) this.tables([HALL, back + CORE + 0.6, w - 0.4, edge - 0.8]); else { this.tables([HALL + 0.6, back + 3, w - 0.4, edge - 0.8]); this.soft('meeting-table', m, back + 1.6); }
    this.soft('lamp-floor', -w + 0.5, edge - 0.7);
    // Outside, plants along the railing and places to sit.
    const y = (edge + front) / 2;
    for (let x = -w + 1.2; x <= w - 1; x += 2.6) this.soft('planter', x, front - 0.5, Math.PI);
    for (const s of [-1, 1]) this.soft(pick(this.r, ['olive-pot', 'cypress-pot']), s * (w - 0.9), edge + 0.9);
    if (use === 'hotel') { for (let x = 2.4; x < w - 1.4; x += 1.5) this.soft('lounger', x, y, Math.PI); this.soft('garden-table', -m, y); for (const x of [-0.6, 0.6]) for (const s of [-1, 1]) this.soft('dining-chair', -m + x, y + s * 0.85, s > 0 ? Math.PI : 0); } else {
      this.soft('fire-pit', -m, y);
      for (const a of [0, 1.57, 3.14, 4.71]) this.soft('garden-chair', -m + Math.sin(a) * 1.6, y + Math.cos(a) * 1.6, a + Math.PI);
      this.soft('garden-table', m, y);
      for (const x of [-0.6, 0.6]) for (const s of [-1, 1]) this.soft('dining-chair', m + x, y + s * 0.85, s > 0 ? Math.PI : 0);
    }
  }
}

/** A copy of a floor with its own names for things, and a few other colors in it. */
function again(l: Level, r: Rnd): Level {
  const c = structuredClone(l);
  c.id = uid('level');
  for (const w of Object.values(c.walls)) for (const o of w.openings) o.id = uid('o');
  const cloth = pick(r, ['#5f7f86', '#b4654a', '#7f8a5c', '#d0a24c', '#6d6a86', '#a9a49b', '#4a7f8c']);
  for (const [id, o] of Object.entries(c.objects)) {
    if (['office-chair', 'armchair', 'sofa'].includes(o.item)) { const slot = o.finishes?.seat && !o.finishes.fabric ? 'seat' : 'fabric'; o.finishes = { ...o.finishes, [slot]: { material: 'linen', color: cloth } }; }
    if (['plant-floor', 'office-chair'].includes(o.item) && r() < 0.14) delete c.objects[id];
  }
  return c;
}

const tree = (r: Rnd, species: string, x: number, z: number, scale: number) => ({ species, position: [Math.round(x * 10) / 10, Math.round(z * 10) / 10] as Vec2, scale: Math.round(scale * 100) / 100, rotation: Math.round(r() * 62) / 10, variant: r() < 0.5 ? 0 : 1 });

export function drawTower(seed: number): Drawn {
  const n = Math.abs(Math.round(seed));
  const r = dice(n + 907);
  const kind = ORDER[n % ORDER.length]!;
  if (kind === 'plaza') return drawPlaza(n, r);
  // The same kind comes in another dress each time around.
  const turn = Math.floor(n / ORDER.length) + ORDER.slice(0, n % ORDER.length).filter((k) => k === kind).length;
  const of = { glass: GLASS, stone: STONE, brick: BRICK, hotel: HOTEL, library: CIVIC, museum: CIVIC }[kind];
  const look = kind === 'library' ? of[0]! : kind === 'museum' ? of[1]! : of[turn % of.length]!;
  const use: Use = kind === 'glass' || kind === 'stone' ? 'offices' : kind === 'brick' ? 'flats' : kind;
  const front = 15.5;
  const [w, deep, floors] = {
    glass: () => [half(between(r, 11, 15)), half(between(r, 17, 22)), 15 + Math.floor(r() * 10)],
    stone: () => [half(between(r, 13, 15.5)), half(between(r, 20, 24)), 12 + Math.floor(r() * 10)],
    brick: () => [half(between(r, 12, 13.5)), half(between(r, 20, 21)), 6 + Math.floor(r() * 6)],
    hotel: () => [half(between(r, 14, 16)), 15, 9 + Math.floor(r() * 7)],
    library: () => [14, 17, 2], museum: () => [15.5, 18, 3],
  }[kind]() as [number, number, number];
  const back = front - deep;
  const name = `${pick(r, NAMES)} ${{ glass: 'Tower', stone: 'Exchange', brick: 'Flats', hotel: 'Hotel', library: 'Library', museum: 'Museum' }[kind]}`;

  const d = new Tower(r, look, back);
  const { lot, b } = d;
  Object.assign(lot, { id: `lot-made-t${n}`, name });
  b.name = name;
  b.origin = [0, 0.16, 0];
  b.foundation = { ...(look.base ?? look.walls) };
  const trim = paint('trim-paint', look.trim);
  b.roofs = [{ id: 'r1', ridge: 'auto', ...structuredClone(look.roof), trim, soffit: trim }];
  d.lobby(use, w, front);
  d.outside(look.base ?? look.walls);

  // One plan for each width the building has, from the bottom up.
  const plans: { level: Level; times: number }[] = [];
  const add = (times: number, draw: () => void, walls = look.walls) => {
    addLevel(b, false);
    d.on(b.levels.length - 1);
    d.level.wallHeight = 2.8;
    draw();
    d.outside(walls);
    plans.push({ level: d.level, times });
  };
  const typical = floors - 2;
  if (kind === 'glass') {
    // Some step back once, high up.
    const step = r() < 0.5 && w > 12 ? Math.round(typical * between(r, 0.5, 0.75)) : typical;
    add(step, () => d.offices(w, front));
    if (step < typical) add(typical - step, () => d.offices(w - 2.5, front - 2));
    add(1, () => d.top(use, step < typical ? w - 2.5 : w, step < typical ? front - 2 : front));
  } else if (kind === 'stone') {
    const [one, two] = [Math.round(typical * between(r, 0.35, 0.5)), Math.round(typical * between(r, 0.25, 0.35))];
    add(one, () => d.offices(w, front));
    add(two, () => d.offices(w - 2.5, front - 2.5));
    add(typical - one - two, () => d.offices(w - 5, front - 5));
    add(1, () => d.top(use, w - 5, front - 5));
  } else if (kind === 'brick') {
    add(typical, () => d.flats(w, front, r() < 0.65));
    add(1, () => d.top(use, w, front));
  } else if (kind === 'hotel') {
    add(typical, () => d.suites(w, front));
    add(1, () => d.top(use, w, front));
  } else {
    add(floors === 2 ? 1 : 1, () => d.reading(w, front, use));
    if (floors > 2) add(1, () => d.top(use, w - 3, front - 1.5));
  }
  for (const l of [b.levels[0]!, ...plans.map((x) => x.level)]) for (const id of coveringWindows(l)) delete l.objects[id];
  b.levels = [b.levels[0]!, ...plans.flatMap(({ level, times }) => [level, ...Array.from({ length: times - 1 }, () => again(level, r))])];
  restack(b);
  // The shaft stands against the back wall on every floor.
  b.elevators = { lift: { position: [0, back + 0.0825 + NEW[1] / 2 + 0.005], rotation: 0, width: NEW[0], depth: NEW[1], finishes: { wall: look.shaft, trim: paint('brass', '#a8966f'), door: paint('brass', '#b9a478') } } };

  // Out front a paved forecourt with trees, behind the building a green court.
  const stone = paint(pick(r, ['stone', 'concrete']), pick(r, ['#cfc5b2', '#c9c6bf', '#b9b1a4']));
  lot.paths = [{ id: 'court', points: [[-w + 3, 18.9], [w - 3, 18.9]], width: 6.2, finish: stone }];
  lot.plants = [...[-1, 1].map((s) => tree(r, 'crape-myrtle', s * (w - 1.5), 19.2, 0.95)), ...[-1, 1].map((s) => tree(r, 'live-oak', s * between(r, 9, 14), -16 - r() * 2, 0.9 + r() * 0.2)), tree(r, 'crape-myrtle', between(r, -4, 4), -18, 1)];
  d.on(0);
  for (const s of [-1, 1]) { d.soft('ball-pot', s * 1.9, front + 0.75); d.soft('planter', s * (w / 2 + 0.6), 17, 0); d.soft('bench', s * (w / 2 + 0.6), 18, 0); }
  dressFront(lot);
  return { lot, name, missed: d.trouble };
}

/** A paved square with a fountain, shade and somewhere to sit. */
function drawPlaza(seed: number, r: Rnd): Drawn {
  const d = new Draft();
  const { lot } = d;
  const name = `${pick(r, NAMES)} ${pick(r, ['Plaza', 'Square', 'Court'])}`;
  Object.assign(lot, { id: `lot-made-t${seed}`, name });
  d.b.name = name;
  const stone = paint(pick(r, ['stone', 'concrete']), pick(r, ['#d2c8b4', '#c9c9c4', '#dcc7ac', '#c7a78f']));
  // Trees grow in two green strips, as nothing grows out of paving.
  lot.paths = [
    { id: 'middle', points: [[0, 21.9], [0, -19]], width: 14, finish: stone },
    ...[-1, 1].map((s) => ({ id: `side${s}`, points: [[s * 13.8, 21.9], [s * 13.8, -19]] as Vec2[], width: 7.6, finish: stone })),
    ...([[19.4, 5], [1, 4], [-16.5, 5]] as const).map(([z, width]) => ({ id: `across${z}`, points: [[-17.6, z], [17.6, z]] as Vec2[], width, finish: stone })),
  ];
  d.put('fountain', 0, 1);
  const turned = r() < 0.5;
  for (let i = 0; i < 6; i++) { const a = (i / 6) * Math.PI * 2 + (turned ? Math.PI / 6 : 0); d.put('bench', Math.sin(a) * 4.6, 1 + Math.cos(a) * 4.6, a + Math.PI); }
  const spots: Vec2[] = [];
  for (const x of [-8.5, 8.5]) for (const z of turned ? [-11.5, -5, 6.5, 13.5] : [-9, -3.5, 5.5, 10, 14.5]) spots.push([x, z]);
  const kind = pick(r, ['crape-myrtle', 'live-oak']);
  lot.plants = spots.map(([x, z]) => tree(r, kind, x, z, kind === 'live-oak' ? 0.72 : 1.1));
  for (const s of [-1, 1]) for (const z of [-11, 0.5, 11]) { d.put('planter', s * 11, z, Math.PI / 2); d.put('garden-lamp', s * 6.6, z + 1.5); d.put('bench', s * 14.5, z, s * -Math.PI / 2); }
  for (const s of [-1, 1]) { d.put('garden-table', s * 4.5, -13, 0); d.put('parasol', s * 4.5, -14.6); for (const x of [-0.6, 0.6]) { d.put('dining-chair', s * 4.5 + x, -13.85, 0); d.put('dining-chair', s * 4.5 + x, -12.15, Math.PI); } }
  return { lot, name, missed: d.trouble };
}
