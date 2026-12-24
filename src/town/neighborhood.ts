import { SKINS } from './architect';
import { uid } from '../edit/plan';
import { emptyTown, type Plot, type TownDoc } from '../model/town';
import type { LotDoc } from '../model/types';
import type { HomeEntry, HomeStorage } from '../storage/homes';
import { Crew } from './crew';

export const TOWN = 'town';

/** What can be put on a plot. */
export type Pick = { home: string } | { template: string } | { surprise: true };

/**
 * Keeps track of which home stands where. Every home is an ordinary entry in
 * storage; the ones the game drew are marked until the player changes them.
 */
export class Neighborhood {
  town!: TownDoc;
  readonly entries = new Map<string, HomeEntry>();
  readonly crew = new Crew();
  /** False for a street that is only being looked at and not kept. */
  private keep = true;

  constructor(private readonly store: HomeStorage, private readonly template: (id: string) => Promise<HomeEntry['doc']>, private readonly names: Record<string, string>) {}

  get here(): Plot { return this.town.plots.find((p) => p.id === this.town.here)!; }
  plot(id: string): Plot { return this.town.plots.find((p) => p.id === id)!; }
  plotOf(home: string): Plot | null { return this.town.plots.find((p) => p.home === home) ?? null; }
  on(p: Plot): HomeEntry | null { return (p.home && this.entries.get(p.home)) || null; }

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
        if (e) this.entries.set(e.id, e); else gone.push(p);
      }));
      for (const p of gone) p.home = null;
      const at = this.plotOf(current.id) ?? this.room();
      at.home = current.id;
      this.town.here = at.id;
    } else {
      this.town = emptyTown(TOWN, 'Maple Grove');
      this.plot('n3').home = current.id;
      await this.populate(current);
    }
    this.keepTown();
  }

  /** A first street: the player's other homes, the ready-made ones, and some drawn for the occasion. */
  private async populate(current: HomeEntry): Promise<void> {
    const put = (plot: string, e: HomeEntry) => { this.entries.set(e.id, e); this.plot(plot).home = e.id; };
    const own = this.keep ? (await this.store.list().catch(() => [])).filter((h) => h.id !== current.id && !h.made).slice(0, 4) : [];
    const mine = (await Promise.all(own.map((h) => this.store.load(h.id).catch(() => null)))).filter((e): e is HomeEntry => !!e);
    const first = ['n4', 's2', 'n2', 's4'];
    mine.forEach((e, i) => put(first[i]!, e));
    const rest = first.slice(mine.length);
    const drawn = ['n1', 'n5', 's1', ...rest.slice(2)];
    const ready: [string, Pick][] = [['s3', { template: 'park' }], ...rest.slice(0, 2).map((p, i): [string, Pick] => [p, { template: ['villa', 'modern'][i]! }])];
    const made = await Promise.all([...ready.map(async ([p, what]) => [p, await this.make(what)] as const), ...drawn.map(async (p, i) => [p, await this.draw([0, 1, 5, 3, 6][i]!)] as const)]);
    for (const [p, e] of made) put(p, e);
  }

  /** A new home, not yet standing anywhere. */
  async make(what: Pick): Promise<HomeEntry> {
    if ('home' in what) {
      const e = this.entries.get(what.home) ?? (await this.store.load(what.home));
      if (!e) throw new Error('That home is gone');
      this.entries.set(e.id, e);
      return e;
    }
    if ('surprise' in what) return this.draw(Math.floor(Math.random() * 1e6));
    const e: HomeEntry = { id: uid('home'), name: this.names[what.template] ?? 'New home', changed: Date.now(), doc: await this.template(what.template), made: true };
    return this.add(e);
  }
  private async draw(seed: number): Promise<HomeEntry> {
    const doc: LotDoc = await this.crew.home(seed);
    return this.add({ id: uid('home'), name: doc.name, changed: Date.now(), doc, made: true });
  }
  private add(e: HomeEntry): HomeEntry {
    this.entries.set(e.id, e);
    this.note(e);
    return e;
  }

  /** What stands on a plot, as last saved by any tab. */
  async latest(p: Plot): Promise<HomeEntry | null> {
    const e = this.on(p);
    if (!e || !this.keep) return e;
    const saved = await this.store.load(e.id).catch(() => null);
    if (saved && (saved.changed > e.changed || (e.made && !saved.made))) { this.entries.set(e.id, saved); return saved; }
    return e;
  }
  /** The home on a plot goes on under a new id. */
  adopt(from: string, e: HomeEntry): void {
    this.entries.set(e.id, e);
    const p = this.plotOf(from);
    if (p) { p.home = e.id; this.keepTown(); }
  }
  /** Writes a home the game drew, if this street is kept at all. */
  note(e: HomeEntry): void { if (this.keep) void this.store.save(e).catch(() => {}); }

  /** The home was saved after a change. */
  update(e: HomeEntry): void { this.entries.set(e.id, e); }

  /** Where another home can go: a free plot, one the game filled, or right here. */
  room(): Plot {
    const { plots } = this.town;
    const [x, z] = this.here.at;
    const near = [...plots].sort((a, b) => Math.hypot(a.at[0] - x, a.at[1] - z) - Math.hypot(b.at[0] - x, b.at[1] - z));
    return near.find((p) => !p.home) ?? near.find((p) => p.id !== this.town.here && this.on(p)?.made) ?? this.here;
  }

  /** Puts a home on a plot and returns the one that stood there. */
  place(plot: Plot, home: string | null): HomeEntry | null {
    const old = plot.home !== home ? this.on(plot) : null;
    // A home stands in one place only.
    for (const p of this.town.plots) if (p !== plot && p.home === home) p.home = null;
    plot.home = home;
    // Homes the game drew and nobody touched can be drawn again any time.
    if (old?.made) { this.entries.delete(old.id); if (this.keep) void this.store.removeMade(old.id).catch(() => {}); }
    this.keepTown();
    return old;
  }

  move(plot: Plot): void { this.town.here = plot.id; this.keepTown(); }

  /** New neighbors everywhere the player has not built. */
  async refresh(): Promise<Plot[]> {
    const old = this.town.plots.filter((p) => p.id !== this.town.here && (!p.home || (this.on(p)?.made && this.on(p)!.doc.buildings.some((b) => b.levels.some((l) => Object.keys(l.walls).length)))));
    const start = Math.floor(Math.random() * 1e5) * 8;
    // Consecutive numbers give different looks. Looks that stay on the street come last, so neighbors rarely match.
    const stay = new Set(this.town.plots.filter((p) => !old.includes(p)).map((p) => this.on(p)?.name.replace(/ \d+$/, '')));
    const looks = SKINS.map((k, i) => ({ i, taken: stay.has(k.name) })).sort((a, b) => Number(a.taken) - Number(b.taken));
    const made = await Promise.all(old.map((_, i) => this.draw(start + 8 * Math.floor(i / 8) + looks[i % 8]!.i)));
    const done: Plot[] = [];
    for (const [i, p] of old.entries()) {
      // Another tab may have moved in meanwhile.
      const now = await this.latest(p);
      if (now && !now.made) { this.entries.delete(made[i]!.id); if (this.keep) void this.store.removeMade(made[i]!.id).catch(() => {}); } else this.place(p, made[i]!.id);
      done.push(p);
    }
    return done;
  }

  rename(name: string): void { this.town.name = name; this.keepTown(); }
  private keepTown(): void { if (this.keep) void this.store.keepTown(structuredClone(this.town)).catch(() => {}); }
}
