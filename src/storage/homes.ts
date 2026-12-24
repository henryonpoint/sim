import { mergeTown, readTown, validateTown, type TownDoc } from '../model/town';
import type { LotDoc } from '../model/types';

export interface HomeEntry { id: string; name: string; changed: number; doc: LotDoc;
  /** Drawn by the game and never changed by the player. */
  made?: boolean }

/** Where homes are kept. Today in the browser; a server could stand behind the same four calls. */
export interface HomeStorage {
  /** Called when another tab is in the way, and again when it no longer is. */
  onWait?: (waiting: boolean) => void;
  list(): Promise<Omit<HomeEntry, 'doc'>[]>;
  load(id: string): Promise<HomeEntry | null>;
  save(entry: HomeEntry): Promise<void>;
  remove(id: string): Promise<void>;
  /** Deletes a home only if the game drew it and nobody, in any tab, has changed it since. */
  removeMade(id: string): Promise<void>;
  /** Which home stands where. */
  town(id: string): Promise<TownDoc | null>;
  /** Writes the plots that were changed here, and leaves the others as any other tab left them. */
  keepTown(t: TownDoc, changed: ReadonlySet<string>): Promise<void>;
}

class BrowserHomes implements HomeStorage {
  private db: Promise<IDBDatabase> | null = null;
  onWait: (waiting: boolean) => void = () => {};

  private open(): Promise<IDBDatabase> {
    this.db ??= new Promise((yes, no) => {
      const r = indexedDB.open('homes', 2);
      r.onupgradeneeded = () => { for (const s of ['homes', 'towns']) if (!r.result.objectStoreNames.contains(s)) r.result.createObjectStore(s, { keyPath: 'id' }); };
      // A tab with an older version still holds the shelf; this goes on by itself once that one closes.
      r.onblocked = () => this.onWait(true);
      r.onsuccess = () => { this.onWait(false); r.result.onversionchange = () => { r.result.close(); this.db = null; }; yes(r.result); };
      r.onerror = () => no(r.error);
    });
    // The next call tries again.
    this.db.catch(() => { this.db = null; });
    return this.db;
  }

  private async run<T>(mode: IDBTransactionMode, fn: (s: IDBObjectStore) => IDBRequest<T>, shelf = 'homes'): Promise<T> {
    const db = await this.open();
    return new Promise((yes, no) => {
      const t = db.transaction(shelf, mode);
      const r = fn(t.objectStore(shelf));
      t.oncomplete = () => yes(r.result);
      t.onerror = t.onabort = () => no(t.error);
    });
  }

  async list(): Promise<Omit<HomeEntry, 'doc'>[]> {
    const all = await this.run<HomeEntry[]>('readonly', (s) => s.getAll());
    return all.map(({ id, name, changed, made }) => ({ id, name, changed, made })).sort((a, b) => b.changed - a.changed);
  }
  async load(id: string): Promise<HomeEntry | null> { return (await this.run<HomeEntry | undefined>('readonly', (s) => s.get(id))) ?? null; }
  async save(e: HomeEntry): Promise<void> { await this.run('readwrite', (s) => s.put(e)); }
  async remove(id: string): Promise<void> { await this.run('readwrite', (s) => s.delete(id)); }
  async removeMade(id: string): Promise<void> {
    const db = await this.open();
    await new Promise<void>((yes, no) => {
      const t = db.transaction('homes', 'readwrite');
      const shelf = t.objectStore('homes');
      const r = shelf.get(id) as IDBRequest<HomeEntry | undefined>;
      r.onsuccess = () => { if (r.result?.made) shelf.delete(id); };
      t.oncomplete = () => yes();
      t.onerror = t.onabort = () => no(t.error);
    });
  }
  async town(id: string): Promise<TownDoc | null> {
    const read = async (k: string) => { const t = await this.run<TownDoc | undefined>('readonly', (s) => s.get(k), 'towns'); return t && !validateTown(t).length ? { ...readTown(t), id } : null; };
    // The city from before it grew, and the single street from before that. They are only
    // read: a tab that still runs one of those versions may go on writing its own.
    return (await read(id)) ?? (await read('city')) ?? (await read('town'));
  }
  async keepTown(t: TownDoc, changed: ReadonlySet<string>): Promise<void> {
    const db = await this.open();
    await new Promise<void>((yes, no) => {
      const job = db.transaction('towns', 'readwrite');
      const shelf = job.objectStore('towns');
      const r = shelf.get(t.id) as IDBRequest<TownDoc | undefined>;
      r.onsuccess = () => { shelf.put(mergeTown(r.result && !validateTown(r.result).length ? r.result : null, t, changed)); };
      job.oncomplete = () => yes();
      job.onerror = job.onabort = () => no(job.error);
    });
  }
}

export const homes: HomeStorage = new BrowserHomes();

const LAST = 'simulation.home';
export const lastHome = {
  // Each tab remembers its own home; a new tab starts with the latest.
  get: (): string | null => { try { return sessionStorage.getItem(LAST) ?? localStorage.getItem(LAST); } catch { return null; } },
  set: (id: string) => { try { sessionStorage.setItem(LAST, id); localStorage.setItem(LAST, id); } catch { /* private browsing */ } },
};

const DRAFT = 'simulation.draft';
/**
 * The one save that can still finish while a page is closing. Browsers may drop
 * the slower kind, so an edit made just before leaving is kept here until next time.
 */
export const draft = {
  keep: (e: HomeEntry) => { try { localStorage.setItem(DRAFT, JSON.stringify(e)); } catch { /* full or private: the normal save still runs */ } },
  take: (id: string): HomeEntry | null => {
    try {
      const e = JSON.parse(localStorage.getItem(DRAFT) ?? 'null') as HomeEntry | null;
      if (e?.id !== id) return null;
      localStorage.removeItem(DRAFT);
      return e;
    } catch { return null; }
  },
};
