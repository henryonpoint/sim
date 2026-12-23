import data from '../content/items.json';

export interface ItemSpec {
  name: string;
  model?: string;
  /** A made-to-measure part instead of a model. */
  build?: string;
  /** Width, height, depth in meters. */
  size: number[];
  offset?: number[];
  solid?: boolean;
  /** Where a seated person's eyes are. */
  seats?: number[][];
  light?: { at: number[]; lumens: number; kelvin: number; shade: number };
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
  parts?: { slot: string; name: string; material: string; color: string; palette: string }[];
  bed?: number[][];
  price: number | null;
}

export const ITEMS = data as Record<string, ItemSpec>;
