import { SKINS } from './architect';
import { uid } from '../edit/plan';
import { SITES, type Zone } from '../model/city';
import { drawnFrom, drawnId, emptyTown, growTown, siteOf, type Plot, type TownDoc } from '../model/town';
import type { Vec2 } from '../model/types';
import type { HomeEntry, HomeStorage } from '../storage/homes';
import { Crew } from './crew';
import type { Outline } from './outline';

export const TOWN = 'city';

/** What can be put on a plot. */
export type Pick = { home: string } | { template: string } | { surprise: true };
/** A home by name, whether or not its whole document is at hand. */
export interface Resident { id: string; name: string; made?: boolean }
/** What a plot looks like from outside: a key that changes with it, and the way to draw it. */
export interface Look { key: string; draw: () => Promise<Outline> }

const housed = (e: HomeEntry) => e.doc.buildings.some((b) => b.levels.some((l) => Object.keys(l.walls).length));

/**
 * Keeps track of which home stands where. Homes the player made or changed are
 * ordinary entries in storage. A lot the game filled is only a number until
 * someone opens it, and is not stored before the player changes it.
 */
export class Neighborhood {
  town!: TownDoc;
  /** Saved homes on the streets, and drawn ones that have been opened. */
  readonly entries = new Map<string, HomeEntry>();
  readonly crew = new Crew();
  /** False for a street that is only being looked at and not kept. */
  private keep = true;

  constructor(private readonly store: HomeStorage, private readonly template: (id: string) => Promise<HomeEntry['doc']>, private readonly names: Record<string, string>) {}

  get here(): Plot { return this.town.plots.find((p) => p.id === this.town.here)!; }
  plot(id: string): Plot { return this.town.plots.find((p) => p.id === id)!; }
  plotOf(home: string): Plot | null { return this.town.plots.find((p) => p.home === home) ?? null; }
  /** The document of a home, if it is saved or has been opened. */
  on(p: Plot): HomeEntry | null { return (p.home && this.entries.get(p.home)) || null; }
  nameOf(p: Plot): string { return this.on(p)?.name ?? (p.home ? p.name ?? 'A new neighbor' : 'Empty lot'); }
  /** The same, short enough for a sign: a row of shops goes by its first one. */
  shortOf(p: Plot): string { const name = this.nameOf(p); const all = name.split(', '); return all.length > 1 && this.madeOn(p) ? `${all[0]} + ${all.length - 1} more` : name; }
  /** Whether the game filled this plot and the player never changed it. */
  madeOn(p: Plot): boolean { const e = this.on(p); return e ? !!e.made : !!drawnFrom(p.home); }
  private resident(p: Plot): Resident | null { return p.home ? { id: p.home, name: this.nameOf(p), ...(this.madeOn(p) ? { made: true } : {}) } : null; }

  /** Opens the street around the home that is open, or lays out a new one. */
  async open(current: HomeEntry, keep: boolean): Promise<void> {
    this.keep = keep;
    this.entries.set(current.id, current);
    // When the shelf can not be read there may well be a street on it: this one is then only for the visit.
    const stored = keep ? await this.store.town(TOWN).catch(() => { this.keep = false; return null; }) : null;
    if (stored) {
      this.town = stored;
      const gone: Plot[] = [];
      await Promise.all(stored.plots.map(async (p) => {
        if (!p.home || p.home === current.id) return;
        const e = await this.store.load(p.home).catch(() => { this.keep = false; return null; });
        if (e) this.entries.set(e.id, e); else if (!drawnFrom(p.home)) gone.push(p);
      }));
      for (const p of gone) p.home = null;
      const fresh = growTown(this.town);
      this.fill(fresh);
      const at = this.plotOf(current.id) ?? this.room();
      const was = at.home;
      at.home = current.id;
      this.town.here = at.id;
      this.keepTown(...gone, ...fresh, ...(was !== current.id ? [at] : []));
    } else {
      this.town = emptyTown(TOWN, 'Maple Grove');
      this.plot('n3').home = current.id;
      await this.populate(current);
      this.keepTown(...this.town.plots);
    }
  }

  /** A number for every plot. Consecutive ones look different from each other. */
  private fill(plots: Plot[]): void {
    for (const p of plots) { const { zone, street } = siteOf(p); this.assign(p, zone, SITES.filter((s) => s.street === street).findIndex((s) => s.id === p.id)); }
  }
  private assign(p: Plot, zone: Zone, seed: number): void { p.home = drawnId(zone, seed, uid('')); p.name = undefined; }

  /** A first city: the player's other homes, the ready-made ones, and the rest drawn for the occasion. */
  private async populate(current: HomeEntry): Promise<void> {
    const put = (plot: string, e: HomeEntry) => { this.entries.set(e.id, e); this.plot(plot).home = e.id; };
    const own = this.keep ? (await this.store.list().catch(() => [])).filter((h) => h.id !== current.id && !h.made).slice(0, 4) : [];
    const mine = (await Promise.all(own.map((h) => this.store.load(h.id).catch(() => null)))).filter((e): e is HomeEntry => !!e);
    const first = ['n4', 's2', 'n2', 's4'];
    mine.forEach((e, i) => put(first[i]!, e));
    const rest = first.slice(mine.length);
    ['n1', 'n5', 's1', ...rest.slice(2)].forEach((p, i) => this.assign(this.plot(p), 'homes', [0, 1, 5, 3, 6][i]!));
    const ready: [string, string][] = [['s3', 'park'], ...rest.slice(0, 2).map((p, i): [string, string] => [p, ['villa', 'modern'][i]!])];
    for (const [p, e] of await Promise.all(ready.map(async ([p, what]) => [p, await this.ready(what)] as const))) put(p, e);
    this.fill(this.town.plots.filter((p) => siteOf(p).street !== 'maple'));
  }

  /** A home for a plot, not yet standing there. Only the id of one that is still to be drawn. */
  async make(what: Pick, plot: Plot): Promise<{ id: string; entry: HomeEntry | null }> {
    if ('home' in what) {
      const e = this.entries.get(what.home) ?? (await this.store.load(what.home));
      if (!e) throw new Error('That home is gone');
      this.entries.set(e.id, e);
      return { id: e.id, entry: e };
    }
    if ('surprise' in what) return { id: drawnId(siteOf(plot).zone, Math.floor(Math.random() * 1e6), uid('')), entry: null };
    const e = await this.ready(what.template);
    return { id: e.id, entry: e };
  }
  /** One of the ready-made homes. */
  private async ready(template: string): Promise<HomeEntry> {
    const e: HomeEntry = { id: uid('home'), name: this.names[template] ?? 'New home', changed: Date.now(), doc: await this.template(template), made: true };
    this.entries.set(e.id, e);
    this.note(e);
    return e;
  }

  /** Draws a lot from the numbers in its id. The time of change is as old as can be, so whatever any tab saved is newer. */
  async drawEntry(id: string, name?: string): Promise<HomeEntry | null> {
    const from = drawnFrom(id);
    if (!from) return null;
    const { lot, name: plain } = await this.crew.lot(from.zone, from.seed);
    return { id, name: name ?? plain, changed: 1, doc: lot, made: true };
  }
  /** Remembers the name of a drawn home, with a number where the city has one like it already. */
  private call(p: Plot, name: string): string {
    if (p.name?.startsWith(name)) return p.name;
    const taken = new Set([...this.town.plots.filter((q) => q !== p).map((q) => (q.home ? this.on(q)?.name ?? q.name : undefined)), ...[...this.entries.values()].filter((e) => e.id !== p.home).map((e) => e.name)]);
    p.name = name;
    for (let i = 2; taken.has(p.name); i++) p.name = `${name} ${i}`;
    return p.name;
  }

  look(p: Plot): Look | null {
    const { home } = p;
    if (!home) return null;
    const e = this.on(p);
    if (e && !(e.made && drawnFrom(home))) return { key: `${home}@${e.changed}`, draw: () => this.crew.outline(e.doc) };
    const from = drawnFrom(home);
    if (!from) return null;
    return { key: home, draw: async () => { const o = await this.sight(home, from); if (p.home === home) this.call(p, o.name); return o; } };
  }
  private readonly early = new Map<string, Promise<Outline>>();
  private sight(id: string, { zone, seed }: { zone: Zone; seed: number }): Promise<Outline> {
    const o = this.early.get(id) ?? this.crew.sight(zone, seed);
    this.early.delete(id);
    return o;
  }
  /** Gets the nearest lots under way while the open home is still being set up. */
  begin(count: number): void {
    for (const p of this.nearest().slice(0, count)) { const from = drawnFrom(p.home); if (from && !this.on(p)) { const o = this.crew.sight(from.zone, from.seed); o.catch(() => {}); this.early.set(p.home!, o); } }
  }
  /** All other plots, the closest first. */
  nearest([x, z]: Vec2 = this.here.at): Plot[] {
    const far = (p: Plot) => Math.hypot(p.at[0] - x, p.at[1] - z);
    return this.town.plots.filter((p) => p.id !== this.town.here).sort((a, b) => far(a) - far(b));
  }

  /** Learns what any other tab has put on a plot or changed there since. */
  async sync(p: Plot): Promise<void> {
    if (!this.keep) return;
    if (p.id !== this.town.here && !this.unsaved.has(p.id)) {
      const q = (await this.store.town(TOWN).catch(() => null))?.plots.find((x) => x.id === p.id);
      if (q?.home && q.home !== p.home) {
        const e = await this.store.load(q.home).catch(() => null);
        // The home that is open here stays where this tab has it.
        if ((e || drawnFrom(q.home)) && q.home !== this.here.home) {
          for (const o of this.town.plots) if (o.home === q.home) o.home = null;
          if (e) this.entries.set(e.id, e);
          p.home = q.home;
          p.name = q.name;
        }
      }
    }
    if (!p.home) return;
    const e = this.on(p);
    const saved = await this.store.load(p.home).catch(() => null);
    if (saved && (!e || saved.changed > e.changed || (e.made && !saved.made))) this.entries.set(saved.id, saved);
  }
  /** What stands on a plot, as last saved by any tab, drawn if it has to be. */
  async latest(p: Plot): Promise<HomeEntry | null> {
    await this.sync(p);
    const e = this.on(p);
    if (e || !p.home) return e;
    const { home } = p;
    const made = await this.drawEntry(home);
    if (!made) return null;
    made.name = this.call(p, made.name);
    this.entries.set(home, made);
    return made;
  }
  /** The home on a plot goes on under a new id. */
  adopt(from: string, e: HomeEntry): void {
    this.entries.set(e.id, e);
    const p = this.plotOf(from);
    if (p) { p.home = e.id; this.keepTown(p); }
  }
  /** Writes a home the game drew, if this street is kept at all. */
  note(e: HomeEntry): void { if (this.keep) void this.store.save(e).catch(() => {}); }

  /** The home was saved after a change. */
  update(e: HomeEntry): void { this.entries.set(e.id, e); }

  /** Where another home can go: a free plot, one the game filled, or right here. */
  room(): Plot {
    const near = [this.here, ...this.nearest()];
    return near.find((p) => !p.home) ?? near.find((p) => p.id !== this.town.here && this.madeOn(p)) ?? this.here;
  }

  /** Puts a home on a plot and returns the one that stood there. */
  place(plot: Plot, home: string | null): Resident | null {
    const old = plot.home !== home ? this.resident(plot) : null;
    // A home stands in one place only.
    const moved = this.town.plots.filter((p) => p !== plot && p.home && p.home === home);
    for (const p of moved) p.home = null;
    if (plot.home !== home) plot.name = undefined;
    plot.home = home;
    // Homes the game drew and nobody touched can be drawn again any time.
    if (old?.made) { this.entries.delete(old.id); if (this.keep) void this.store.removeMade(old.id).catch(() => {}); }
    this.keepTown(plot, ...moved);
    return old;
  }

  move(plot: Plot): void {
    const from = this.on(this.here);
    // Left as it was: its number is enough to come back to.
    if (from?.made && drawnFrom(from.id) && plot !== this.here) { this.here.name = from.name; this.entries.delete(from.id); }
    this.town.here = plot.id;
    this.keepTown();
  }

  /** New neighbors on a street, or everywhere, wherever the player has not built. */
  async refresh(street?: string): Promise<Plot[]> {
    const mine = (p: Plot) => p.id === this.town.here || (!!p.home && (!this.madeOn(p) || (!!this.on(p) && !housed(this.on(p)!))));
    const on = this.town.plots.filter((p) => !street || siteOf(p).street === street);
    for (const p of on) await this.sync(p);
    const old = on.filter((p) => !mine(p));
    const start = Math.floor(Math.random() * 1e5) * 8;
    // Consecutive numbers give different looks. Looks that stay on the street come last, so neighbors rarely match.
    const stay = new Set(on.filter((p) => !old.includes(p)).map((p) => this.nameOf(p).replace(/ \d+$/, '')));
    const looks = SKINS.map((k, i) => ({ i, taken: stay.has(k.name) })).sort((a, b) => Number(a.taken) - Number(b.taken));
    old.forEach((p, i) => {
      const { zone } = siteOf(p);
      this.place(p, drawnId(zone, start + (zone === 'homes' ? 8 * Math.floor(i / 8) + looks[i % 8]!.i : i), uid('')));
    });
    return old;
  }

  rename(name: string): void { this.town.name = name; this.unsaved.add('name'); this.keepTown(); }
  /** Plots changed here and not yet written. */
  private readonly unsaved = new Set<string>();
  /** Writes which home stands where, after a change to these plots. */
  keepTown(...changed: Plot[]): void {
    if (!this.keep) return;
    for (const p of changed) this.unsaved.add(p.id);
    const sent = new Set(this.unsaved);
    void this.store.keepTown(structuredClone(this.town), sent).then(() => { for (const k of sent) this.unsaved.delete(k); }, () => {});
  }
}
