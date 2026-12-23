import type { LotDoc } from '../model/types';

export interface HomeEntry { id: string; name: string; changed: number; doc: LotDoc }

/** Where homes are kept. Today in the browser; a server could stand behind the same four calls. */
export interface HomeStorage {
  list(): Promise<Omit<HomeEntry, 'doc'>[]>;
  load(id: string): Promise<HomeEntry | null>;
  save(entry: HomeEntry): Promise<void>;
  remove(id: string): Promise<void>;
}

class BrowserHomes implements HomeStorage {
  private db: Promise<IDBDatabase> | null = null;

  private open(): Promise<IDBDatabase> {
    this.db ??= new Promise((yes, no) => {
      const r = indexedDB.open('homes', 1);
      r.onupgradeneeded = () => r.result.createObjectStore('homes', { keyPath: 'id' });
      r.onsuccess = () => yes(r.result);
      r.onerror = () => no(r.error);
    });
    return this.db;
  }

  private async run<T>(mode: IDBTransactionMode, fn: (s: IDBObjectStore) => IDBRequest<T>): Promise<T> {
    const db = await this.open();
    return new Promise((yes, no) => {
      const t = db.transaction('homes', mode);
      const r = fn(t.objectStore('homes'));
      t.oncomplete = () => yes(r.result);
      t.onerror = t.onabort = () => no(t.error);
    });
  }

  async list(): Promise<Omit<HomeEntry, 'doc'>[]> {
    const all = await this.run<HomeEntry[]>('readonly', (s) => s.getAll());
    return all.map(({ id, name, changed }) => ({ id, name, changed })).sort((a, b) => b.changed - a.changed);
  }
  async load(id: string): Promise<HomeEntry | null> { return (await this.run<HomeEntry | undefined>('readonly', (s) => s.get(id))) ?? null; }
  async save(e: HomeEntry): Promise<void> { await this.run('readwrite', (s) => s.put(e)); }
  async remove(id: string): Promise<void> { await this.run('readwrite', (s) => s.delete(id)); }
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
