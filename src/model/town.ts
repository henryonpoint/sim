import type { Id, LotDoc, Vec2 } from './types';

/**
 * The neighborhood as data: a street with plots on both sides. Every plot holds
 * an ordinary home by its id, so any house on the street can be opened and changed.
 * X is east and Z south, with the middle of the street at 0, 0.
 */
export interface Plot {
  id: Id;
  /** Middle of the plot. */
  at: Vec2;
  /** Half turns: 0 looks south to the street, 1 looks north. */
  turn: 0 | 1;
  home: Id | null;
}
export interface TownDoc {
  version: 1;
  id: Id;
  name: string;
  plots: Plot[];
  /** The plot that is open right now. */
  here: Id;
}

export const PLOT: Vec2 = [40, 44];
export const STREET = {
  name: 'Maple Street',
  /** Half the roadway, then the outer edges of the grass strip and the sidewalk. */
  road: 4, verge: 5.4, walk: 7.35, plot: 7.6,
  /** Where the roadway opens into a turning circle at either end. */
  end: 118, circle: 11.5,
};
const PITCH = 42;
export const ALONG = [-2, -1, 0, 1, 2].map((k) => k * PITCH);

export function emptyTown(id: Id, name: string): TownDoc {
  const z = STREET.plot + PLOT[1] / 2;
  const plots: Plot[] = [
    ...ALONG.map((x, i): Plot => ({ id: `n${i + 1}`, at: [x, -z], turn: 0, home: null })),
    ...ALONG.map((x, i): Plot => ({ id: `s${i + 1}`, at: [x, z], turn: 1, home: null })),
  ];
  return { version: 1, id, name, plots, here: 'n3' };
}

/** Middle line of the river behind the north side. */
export const riverAt = (x: number): number => -70 + 5.5 * Math.sin(x / 31 + 0.6) + 2.2 * Math.sin(x / 13);
export const RIVER = 6.2;

/** Where a lot's own middle comes to lie: its front edge always meets the sidewalk, whatever its depth. */
export interface Frame { x: number; z: number; turn: 0 | 1 }
export function frameOf(p: Plot, lot: Pick<LotDoc, 'size'> | null): Frame {
  const back = lot ? PLOT[1] / 2 - lot.size[1] / 2 : 0;
  return { x: p.at[0], z: p.at[1] + (p.turn ? -back : back), turn: p.turn };
}
/** From a lot to the town, and back. */
export const toTown = (f: Frame, p: Vec2): Vec2 => (f.turn ? [f.x - p[0], f.z - p[1]] : [f.x + p[0], f.z + p[1]]);
export const toLot = (f: Frame, p: Vec2): Vec2 => (f.turn ? [f.x - p[0], f.z - p[1]] : [p[0] - f.x, p[1] - f.z]);

export const plotAt = (t: TownDoc, p: Vec2, reach = 0): Plot | null => t.plots.find((q) => Math.abs(p[0] - q.at[0]) < PLOT[0] / 2 + reach && Math.abs(p[1] - q.at[1]) < PLOT[1] / 2 + reach) ?? null;

/** A name for wherever someone stands outdoors. */
export function placeName(p: Vec2): string {
  if (Math.abs(p[1]) < STREET.plot && Math.abs(p[0]) < STREET.end + STREET.circle + 4) return STREET.name;
  if (Math.abs(p[1] - riverAt(p[0])) < RIVER + 9) return 'By the river';
  return 'Outside';
}

export function validateTown(t: TownDoc): string[] {
  const out: string[] = [];
  const homes = t.plots.flatMap((p) => (p.home ? [p.home] : []));
  if (new Set(homes).size !== homes.length) out.push('one home stands on two plots');
  if (!t.plots.some((p) => p.id === t.here)) out.push('nobody is anywhere');
  return out;
}
