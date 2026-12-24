import { create } from 'zustand';
import type { Finish, Opening, Vec2 } from '../model/types';

export type Tool = 'select' | 'wall' | 'room' | 'door' | 'window' | 'stairs' | 'elevator' | 'paint' | 'furnish';
export type PaintWhere = 'style' | 'inside' | 'outside' | 'floor' | 'ceiling' | 'trim' | 'roof';
export type Pick =
  | { kind: 'wall'; id: string; side: 'left' | 'right' }
  | { kind: 'node'; id: string }
  | { kind: 'opening'; id: string; wall: string }
  | { kind: 'room'; id: number }
  | { kind: 'object'; id: string }
  | { kind: 'stair'; id: string }
  | { kind: 'elevator'; id: string };

export interface EditState {
  on: boolean;
  tool: Tool;
  level: number;
  picked: Pick | null;
  /** What the opening tools place. */
  door: string;
  window: string;
  item: string | null;
  /** The ready-made room in hand, and the style new rooms come in; null is each one's own. */
  preset: string | null;
  look: string | null;
  /** The style the Finishes tool puts on. */
  wear: string | null;
  where: PaintWhere;
  finish: Finish;
  /** Paint a whole room or one wall. */
  whole: boolean;
  tilted: boolean;
  snap: boolean;
  canUndo: boolean;
  canRedo: boolean;
  /** Goes up with every change, so panels know to look at the document again. */
  version: number;
  saved: 'saved' | 'saving' | 'failed';
  note: string;
  typed: string;
  set: (p: Partial<EditState>) => void;
}

export const useEdit = create<EditState>((set) => ({
  on: false, tool: 'select', level: 0, picked: null, door: 'panel', window: 'hung', item: null, preset: null, look: null, wear: null, where: 'inside', finish: { material: 'paint', color: '#aacfd1' }, whole: true,
  tilted: false, snap: true, canUndo: false, canRedo: false, version: 0, saved: 'saved', note: '', typed: '',
  set: (p) => set(p),
}));

export interface OpeningKind { id: string; name: string; kind: Opening['kind']; style: string; width: number; height: number; sill: number; leaf?: string; frame?: string; grid?: [number, number]; top?: 'round'; shutters?: boolean }
export type { Vec2 };
