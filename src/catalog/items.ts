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
  price: number | null;
}

export const ITEMS = data as Record<string, ItemSpec>;
