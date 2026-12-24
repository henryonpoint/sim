import type { Finish } from '../model/types';
import data from '../content/items.json';
import shop from '../content/shop.json';
import office from '../content/office.json';

export interface ItemSpec {
  name: string;
  model?: string;
  /** A made-to-measure part instead of a model. */
  build?: string;
  /** Furniture made in code, and the sizes it is made with. */
  kit?: string;
  params?: Record<string, number>;
  /** Width, height, depth in meters. */
  size: number[];
  offset?: number[];
  solid?: boolean;
  /** Only a thin post of this width stops you; there is room to walk under or beside the rest. */
  post?: number;
  /** How high it stops people, when that is more than its own height. */
  wall?: number;
  /** Set into the lawn: nothing grows inside its outline. */
  dug?: boolean;
  /** Where a seated person's eyes are. */
  seats?: number[][];
  light?: { at: number[]; lumens: number; kelvin: number; shade: number };
  /** Its light is a fire: nothing shows until it is lit. */
  fire?: boolean;
  art?: string;
  category?: string;
  /** Where it goes. Left out: on the floor. */
  mount?: 'floor' | 'wall' | 'table' | 'ceiling';
  /** Wall items: height of its origin above the floor. */
  height?: number;
  /** Has a back that belongs against a wall. */
  back?: boolean;
  skirting?: boolean;
  /** Height of a surface small things can stand on. */
  top?: number;
  /** Parts whose color the player can choose. */
  parts?: { slot: string; name: string; options: string; finish: Finish }[];
  /** Where the eyes of someone lying down are. */
  bed?: number[][];
  /** What can be done here besides sitting: see `DEEDS` in live/deeds.ts. */
  deed?: string;
  /** Has a picture to watch. */
  screen?: boolean;
  /** Stops people only at these blocks instead of all over: center, then size. */
  blocks?: number[][];
  /** Carries writing of the player's choice, and what it says until then. */
  text?: string;
  /** Hangs out over doors and windows, so it may be put above and across them. */
  over?: boolean;
  /** The part that moves while it is used, such as the seat of a swing. */
  moves?: string;
  price: number | null;
}

export const ITEMS = { ...data, ...shop, ...office } as unknown as Record<string, ItemSpec>;

/** Middle of an item in its own frame. Wall pieces are centered on their height, ceiling pieces hang down. */
export function middle(id: string): [number, number, number] {
  const s = ITEMS[id]!;
  const h = s.size[1]!;
  const low = id === 'kitchen-wall' ? h / 2 : s.mount === 'wall' ? (s.light ? h / 2 - 0.05 : id === 'shelf' ? -0.055 : 0) : s.mount === 'ceiling' ? -h / 2 : h / 2;
  return [s.offset?.[0] ?? 0, low, s.offset?.[1] ?? 0];
}
