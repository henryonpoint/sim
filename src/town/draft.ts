import emptyLot from '../content/empty-lot.json';
import { ITEMS } from '../catalog/items';
import { DOORS, WINDOWS } from '../edit/kinds';
import { blocked } from '../edit/furnish';
import { addOpening, addRoom, addWall, editLevel, findOpening, setStyle, setWall, wallUnder } from '../edit/plan';
import { loadLot } from '../model/lot';
import { spaces } from '../model/outdoors';
import { contains } from '../model/rooms';
import type { Finish, Level, LotDoc, PlacedObject, RoomFinish, Vec2, WallType } from '../model/types';

/** Draws a home with the same tools a player has. */
export type Side = 'n' | 's' | 'e' | 'w';
const FACE: Record<Side, { turn: number; n: Vec2 }> = { n: { turn: 0, n: [0, 1] }, s: { turn: Math.PI, n: [0, -1] }, w: { turn: Math.PI / 2, n: [1, 0] }, e: { turn: -Math.PI / 2, n: [-1, 0] } };
export const paint = (material: string, color: string): Finish => ({ material, color });
const ON = { state: { on: 0 } };

export class Draft {
  readonly lot: LotDoc = structuredClone(loadLot(emptyLot));
  readonly b = this.lot.buildings[0]!;
  readonly trouble: string[] = [];
  private n = 0;
  private i = 0;
  on(i: number): this { this.i = i; return this; }
  get level(): Level { return this.b.levels[this.i]!; }
  edit(fn: (l: Level) => void): void { editLevel(this.b, this.i, fn); }
  private wall(l: Level, p: Vec2): string { const w = wallUnder(l, p); if (!w) throw new Error(`No wall at ${p}`); return w.id; }
  room(p: Vec2, q: Vec2): void { this.edit((l) => { addRoom(l, p, q); }); }
  line(p: Vec2, q: Vec2): void { this.edit((l) => { addWall(l, p, q); }); }
  edge(type: WallType, style: string | null, ...at: Vec2[]): void { for (const p of at) this.edit((l) => { const id = this.wall(l, p); setWall(l, id, type, this.i === 0); if (style) setStyle(l, id, style); }); }
  /** Makes the way through nearest this point a given width. */
  gap(p: Vec2, width: number): void { this.edit((l) => { const w = l.walls[this.wall(l, p)]!; const o = w.openings[0]!; o.offset += (o.width - width) / 2; o.width = width; }); }
  opening(id: string, p: Vec2, o: { color?: string; frame?: string; width?: number; height?: number; sill?: number; shutters?: string | false; top?: 'round' } = {}): void {
    const k = [...DOORS, ...WINDOWS].find((d) => d.id === id)!;
    this.edit((l) => {
      const at = wallUnder(l, p);
      if (!at) throw new Error(`No wall for ${id} at ${p}`);
      const leaf = o.color ?? k.leaf;
      const done = addOpening(l, at.id, at.along, {
        kind: k.kind, style: k.style, width: o.width ?? k.width, height: Math.min(o.height ?? k.height, l.wallHeight - 0.08 - (o.sill ?? k.sill)), sill: o.sill ?? k.sill,
        finishes: { frame: paint('trim-paint', o.frame ?? k.frame ?? '#efece4'), ...(leaf ? { leaf: paint('door-paint', leaf) } : {}), ...(o.shutters ? { shutter: paint('door-paint', o.shutters) } : {}) },
        ...((o.top ?? k.top) ? { top: 'round' as const } : {}), ...(o.shutters ? { shutters: true } : {}), ...(k.grid ? { grid: k.grid } : {}), ...(k.kind === 'door' ? { hinge: 'start' as const, swing: 'right' as const } : {}),
      });
      if (!done) this.trouble.push(`${id} does not fit at ${p}`);
      else findOpening(l, done);
    });
  }
  finish(at: Vec2, name: string, f: Partial<RoomFinish> & { walls?: Finish }): void {
    this.edit((l) => {
      const s = spaces(l);
      const r = s.rooms.find((q) => contains(q.polygon, at))!;
      const { walls, ...rest } = f;
      Object.assign(l.rooms.find((q) => contains(r.polygon, q.anchor))!, { name, ...rest });
      if (walls) for (const e of [...r.edges, ...r.holeEdges.flat()]) if (s.inside.has(e.wall + e.side)) l.walls[e.wall]![e.side] = { ...walls };
    });
  }
  /** Every outside wall face of this floor, or only those near the given points. */
  outside(f: Finish, ...near: Vec2[]): void {
    this.edit((l) => {
      const s = spaces(l);
      const only = near.length ? new Set(near.map((p) => this.wall(l, p))) : null;
      for (const [id, w] of Object.entries(l.walls)) for (const side of ['left', 'right'] as const) if (w.type === 'exterior' && !s.inside.has(id + side) && (!only || only.has(id))) w[side] = { ...f };
    });
  }
  put(item: string, x: number, z: number, turn = 0, o: Partial<PlacedObject> & { y?: number } = {}): void {
    const spec = ITEMS[item];
    if (!spec) throw new Error(`No item ${item}`);
    const l = this.level;
    const inside = spaces(l).rooms.some((r) => contains(r.polygon, [x, z]));
    const y = o.y ?? (spec.mount === 'ceiling' ? l.wallHeight : spec.mount === 'wall' ? spec.height ?? 1.5 : this.i === 0 && !inside ? -this.b.origin[1] - l.elevation : 0);
    const why = inside || spec.mount === 'wall' ? blocked(l, item, { position: [x, y, z], rotation: turn }, null, this.b.levels[this.i - 1] ?? null) : null;
    if (why && spec.mount !== 'table') this.trouble.push(`floor ${this.i}: ${item} at ${x}, ${z}: ${why}`);
    const { y: _y, ...rest } = o;
    l.objects[`h${++this.n}`] = { item, position: [x, y, z].map((v) => Math.round(v * 1000) / 1000) as [number, number, number], rotation: turn, ...(spec.light ? ON : {}), ...rest };
  }
  /** Sets a piece with its back against a wall. `at` is a point on the wall. */
  against(item: string, side: Side, at: Vec2, o: Partial<PlacedObject> & { y?: number } = {}): void {
    const { turn, n } = FACE[side];
    const l = this.level;
    const w = l.walls[this.wall(l, at)]!;
    const spec = ITEMS[item]!;
    const off = w.thickness / 2 + (spec.mount === 'wall' ? 0.004 : spec.size[2]! / 2 - (spec.offset?.[1] ?? 0) + 0.03);
    this.put(item, at[0] + n[0] * off, at[1] + n[1] * off, turn, o);
  }
  /** A run of cabinets side by side. */
  run(side: Side, at: Vec2, items: string[]): void {
    let t = 0;
    for (const i of items) { const w = ITEMS[i]!.size[0]!; const m = t + w / 2; this.against(i, side, side === 'n' || side === 's' ? [at[0] + m, at[1]] : [at[0], at[1] + m]); t += w; }
  }
}
