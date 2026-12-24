import styles from '../content/styles.json';
import { ITEMS } from '../catalog/items';
import { isOpen } from '../model/outdoors';
import { spaces } from '../model/outdoors';
import { contains, roomHas } from '../model/rooms';
import type { Building, Finish, Level, PlacedObject } from '../model/types';

/** A look for a whole room: walls, floor and everything in it that comes in colors. */
export interface Style {
  id: string;
  name: string;
  walls: string | Finish;
  floor: Finish;
  /** Bathrooms take their own walls and floor. */
  wet: { walls: string | Finish; floor: Finish };
  trim: string;
  fabric: string;
  accent: string;
  second: string;
  wood: Finish;
  cabinet: string;
  stone: Finish;
  metal: Finish;
  rug: string;
}
export const STYLES = styles as Style[];
export const styleOf = (id: string | null | undefined): Style | null => STYLES.find((s) => s.id === id) ?? null;

const paint = (c: string | Finish): Finish => (typeof c === 'string' ? { material: 'paint', color: c } : { ...c });

/** What each part of a piece is made of in this style. Parts with a character of their own, like leaves or porcelain, stay as they are. */
export function wear(item: string, s: Style): Record<string, Finish> {
  const out: Record<string, Finish> = {};
  for (const p of ITEMS[item]?.parts ?? []) {
    const dye = (color: string): Finish => ({ material: p.finish.material, color });
    if (p.options === 'wood') out[p.slot] = p.slot === 'cabinet' ? { material: 'door-paint', color: s.cabinet } : { ...s.wood };
    else if (p.options === 'fabric') {
      if (p.slot === 'shade' || p.slot === 'sheet') continue;
      out[p.slot] = dye(p.slot === 'rug' ? s.rug : p.slot === 'headboard' ? s.second : ['accent', 'border', 'wool', 'canopy'].includes(p.slot) || item === 'pouf' || item === 'dining-chair' || item === 'bar-stool' ? s.accent : s.fabric);
    } else if (p.options === 'stone' && (p.slot === 'counter' || p.slot === 'top')) out[p.slot] = { ...s.stone };
    else if (p.options === 'metal') out[p.slot] = { ...s.metal };
    else if (p.slot === 'ceramic') out[p.slot] = dye(s.accent);
  }
  return out;
}
export function dressIn(o: PlacedObject, s: Style): void {
  const f = wear(o.item, s);
  if (Object.keys(f).length) o.finishes = { ...o.finishes, ...f };
}

const WET = /^(toilet|bathtub|vanity)/;

/** Gives one room of a floor a new look. Outdoor rooms keep their floor and columns. */
export function restyle(l: Level, i: number, s: Style): boolean {
  const space = spaces(l);
  const r = space.rooms[i];
  if (!r) return false;
  const inside = Object.values(l.objects).filter((o) => contains(r.polygon, [o.position[0], o.position[2]]) && !r.holes.some((h) => contains(h, [o.position[0], o.position[2]])));
  for (const o of inside) dressIn(o, s);
  if (space.outdoor[i]) return true;
  const doc = l.rooms.find((f) => roomHas(r, f.anchor));
  const wet = inside.some((o) => WET.test(o.item)) || /^Bath/.test(doc?.name ?? '');
  const look = wet ? s.wet : s;
  for (const e of [...r.edges, ...r.holeEdges.flat()]) { const w = l.walls[e.wall]; if (w && (!isOpen(w) || w.type === 'half')) w[e.side] = paint(look.walls); }
  if (doc) {
    doc.floor = { ...look.floor };
    const trim: Finish = { material: 'trim-paint', color: s.trim };
    if (doc.baseboard) doc.baseboard = { ...trim };
    if (doc.crown) doc.crown = { ...trim };
  }
  return true;
}

export function restyleHome(b: Building, s: Style): void {
  for (const l of b.levels) spaces(l).rooms.forEach((_, i) => restyle(l, i, s));
}
