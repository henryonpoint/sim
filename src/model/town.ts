import { AVENUES, PLOT, SITES, STREET, STREETS, type Site, type Zone } from './city';
import type { Id, LotDoc, Vec2 } from './types';

export { ALONG, PLOT, STREET } from './city';

/**
 * The city as data: which home stands on which plot. Every plot holds an ordinary
 * home by its id, so any building on any street can be opened and changed.
 * X is east and Z south, with the middle of Maple Street at 0, 0.
 */
export interface Plot {
  id: Id;
  /** Middle of the plot. */
  at: Vec2;
  /** Half turns: 0 looks south to the street, 1 looks north. */
  turn: 0 | 1;
  /** A saved home, or one that is drawn from the numbers in its own id. See `drawnId`. */
  home: Id | null;
  /** What a home the game drew is called here, so that no two share a name. */
  name?: string;
}
export interface TownDoc {
  version: 1;
  id: Id;
  name: string;
  plots: Plot[];
  /** The plot that is open right now. */
  here: Id;
}

/**
 * A lot nobody has touched is not stored: its id says how to draw it again. The
 * last part makes the id its own, so a home the player changed and moved away
 * is never mistaken for a new one drawn from the same number.
 */
export const drawnId = (zone: Zone, seed: number, own: string): Id => `draw:${zone}:${seed}:${own}`;
export function drawnFrom(id: Id | null): { zone: Zone; seed: number } | null {
  const m = /^draw:(homes|rows|shops|downtown):(\d+):/.exec(id ?? '');
  return m && { zone: m[1] as Zone, seed: Number(m[2]) };
}

const sites = new Map(SITES.map((s) => [s.id, s]));
export const siteOf = (p: Pick<Plot, 'id'>): Site => sites.get(p.id) ?? SITES[0]!;

const plotOn = (s: Site): Plot => ({ id: s.id, at: [...s.at], turn: s.turn, home: null });
export const emptyTown = (id: Id, name: string): TownDoc => ({ version: 1, id, name, plots: SITES.map(plotOn), here: 'n3' });

/** Gives a town saved when there was only Maple Street the rest of the city. Returns the plots that are new. */
export function growTown(t: TownDoc): Plot[] {
  const had = new Set(t.plots.map((p) => p.id));
  const fresh = SITES.filter((s) => !had.has(s.id)).map(plotOn);
  t.plots.push(...fresh);
  return fresh;
}

/**
 * What to write when another tab may have written since: our own changes over
 * theirs, plot by plot. `changed` names the plots this tab put something on.
 */
export function mergeTown(theirs: TownDoc | null, ours: TownDoc, changed: ReadonlySet<Id>): TownDoc {
  if (!theirs) return ours;
  const old = new Map(theirs.plots.map((p) => [p.id, p]));
  const placed = new Set(ours.plots.flatMap((p) => (changed.has(p.id) && p.home ? [p.home] : [])));
  const plots = ours.plots.map((p): Plot => {
    const q = old.get(p.id);
    if (!q || changed.has(p.id)) return p;
    // One home stands on one plot: the last move counts.
    if (q.home && placed.has(q.home)) return { ...p, home: null, name: undefined };
    return { ...p, home: q.home, name: q.name ?? (q.home === p.home ? p.name : undefined) };
  });
  return { ...ours, name: changed.has('name') ? ours.name : theirs.name, plots };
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
  const by = AVENUES.find((a) => Math.abs(p[0] - a.x) < STREET.plot);
  const s = STREETS.find((q) => Math.abs(p[1] - q.z) < STREET.plot);
  if (s && Math.abs(p[0]) < AVENUES[1]!.x + STREET.plot) return s.name;
  if (by && p[1] > 0 && p[1] < STREETS[STREETS.length - 1]!.z) return by.name;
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
