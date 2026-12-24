import { CROSSINGS, fromPond, fromRiver, inPark, PLOT, RIVER, roadAt, ROADS, SITES, STREET, toLot, toTown, TRAILS, type Frame, type Site, type Zone } from './city';
import type { Id, LotDoc, Vec2 } from './types';

export { ALONG, PLOT, RIVER, riverAt, STREET, toLot, toTown, type Frame } from './city';

/**
 * The city as data: which home stands on which plot. Every plot holds an ordinary
 * home by its id, so any building on any street can be opened and changed.
 * X is east and Z south, with the middle of Maple Street at 0, 0.
 */
export interface Plot {
  id: Id;
  /** Middle of the plot. */
  at: Vec2;
  /** Which way it looks: 0 is south to the street, a half turn is north, and along a bend anything. */
  yaw: number;
  /** A saved home, or one that is drawn from the numbers in its own id. See `drawnId`. */
  home: Id | null;
  /** What a home the game drew is called here, so that no two share a name. */
  name?: string;
}
export interface TownDoc {
  version: 2;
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

const plotOn = (s: Site): Plot => ({ id: s.id, at: [...s.at], yaw: s.yaw, home: null });
export const emptyTown = (id: Id, name: string): TownDoc => ({ version: 2, id, name, plots: SITES.map(plotOn), here: 'n3' });

/** Lots as they were saved before the streets had bends: half turns only. */
type OldPlot = Omit<Plot, 'yaw'> & { turn: 0 | 1 };
/** Reads a town as any earlier version saved it. Homes and names stay on their plots. */
export function readTown(t: Omit<TownDoc, 'version' | 'plots'> & { version: number; plots: (Plot | OldPlot)[] }): TownDoc {
  return { ...t, version: 2, plots: t.plots.map((p): Plot => { const { turn, yaw, ...rest } = p as OldPlot & Plot; return { ...rest, yaw: yaw ?? (turn ?? 0) * Math.PI }; }) };
}
/**
 * Gives a town saved when the city was smaller the rest of it, and returns the plots
 * that are new. Where a plot lies is always taken from the plan.
 */
export function growTown(t: TownDoc): Plot[] {
  const had = new Set(t.plots.map((p) => p.id));
  for (const p of t.plots) { const s = sites.get(p.id); if (s) { p.at = [...s.at]; p.yaw = s.yaw; } }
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

/** Where a lot's own middle comes to lie: its front edge always meets the sidewalk, whatever its depth. */
export function frameOf(p: Plot, lot: Pick<LotDoc, 'size'> | null): Frame {
  const back = lot ? PLOT[1] / 2 - lot.size[1] / 2 : 0;
  const [x, z] = toTown({ x: p.at[0], z: p.at[1], yaw: p.yaw }, [0, back]);
  return { x, z, yaw: p.yaw };
}

export const plotAt = (t: TownDoc, p: Vec2, reach = 0): Plot | null => t.plots.find((q) => { const [x, z] = toLot({ x: q.at[0], z: q.at[1], yaw: q.yaw }, p); return Math.abs(x) < PLOT[0] / 2 + reach && Math.abs(z) < PLOT[1] / 2 + reach; }) ?? null;

/** A name for wherever someone stands outdoors. */
export function placeName(p: Vec2): string {
  const [x, z] = p;
  const r = roadAt(x, z, STREET.plot);
  if (r) {
    // At a crossing the street with the houses gives the name.
    const c = CROSSINGS.find((q) => Math.hypot(q.at[0] - x, q.at[1] - z) < STREET.plot);
    return (c && [r.road, ...ROADS.filter((q) => q.a === c.id || q.b === c.id)].find((q) => q.street.zone)?.street.name) ?? r.road.street.name;
  }
  const end = CROSSINGS.find((q) => q.round && Math.hypot(q.at[0] - x, q.at[1] - z) < 17);
  if (end) return ROADS.find((q) => q.b === end.id)!.street.name;
  if (inPark(x, z)) return fromPond(x, z) < 9 ? 'By the pond' : 'The park';
  if (TRAILS.some((t) => t.paved && t.path.near(x, z, 4) && t.path.project(x, z).far < 4)) return 'By the river';
  if (fromRiver(x, z) < RIVER + 9) return 'By the river';
  return 'Outside';
}

export function validateTown(t: TownDoc): string[] {
  const out: string[] = [];
  const homes = t.plots.flatMap((p) => (p.home ? [p.home] : []));
  if (new Set(homes).size !== homes.length) out.push('one home stands on two plots');
  if (!t.plots.some((p) => p.id === t.here)) out.push('nobody is anywhere');
  return out;
}
