import type { QualityName } from './quality';

/**
 * How the game gets itself running on any device. Each way of starting is
 * lighter or safer than the one before it. A start that never finishes, because
 * the browser gave up or the page was thrown out for using too much memory, is
 * remembered, and the next visit begins one step further down.
 */
export interface Way { webgl: boolean; quality: QualityName | null }

const PHONE: Way[] = [
  { webgl: true, quality: 'low' },
  { webgl: true, quality: 'lite' },
  { webgl: false, quality: 'lite' },
];
const DESK: Way[] = [
  { webgl: false, quality: null },
  { webgl: true, quality: 'low' },
  { webgl: true, quality: 'lite' },
];

const KEY = 'simulation.start.v1';
/** After this long a device gets another chance at the better picture: browsers and phones get updated. */
const FORGET = 14 * 864e5;

interface Note { step: number; busy: boolean; since: number }
export interface Shelf { getItem(k: string): string | null; setItem(k: string, v: string): void }

export class Start {
  readonly ways: Way[];
  step = 0;
  /** True when the last visit ended without saying goodbye. */
  readonly fell: boolean;
  private since: number;

  constructor(phone: boolean, private readonly shelf: Shelf | null, private readonly now: () => number = Date.now) {
    this.ways = phone ? PHONE : DESK;
    let note: Note | null = null;
    try { note = JSON.parse(shelf?.getItem(KEY) ?? 'null') as Note | null; } catch { /* unreadable or blocked: start fresh */ }
    if (note && (typeof note.step !== 'number' || now() - note.since > FORGET)) note = null;
    this.fell = !!note?.busy;
    this.since = note?.since ?? now();
    this.step = Math.max(0, Math.min(this.ways.length - 1, (note?.step ?? 0) + (this.fell ? 1 : 0)));
    if (this.fell) this.since = now();
  }

  get way(): Way { return this.ways[this.step]!; }
  get last(): boolean { return this.step >= this.ways.length - 1; }

  /** Busy while the picture is running in front of the player; anything that ends the page then counts as a fall. */
  note(busy: boolean): void {
    try { this.shelf?.setItem(KEY, JSON.stringify({ step: this.step, busy, since: this.since } satisfies Note)); } catch { /* private browsing */ }
  }

  /** Moves one step down. False when there is nothing lighter left. */
  down(): boolean {
    if (this.last) return false;
    this.step++;
    this.since = this.now();
    this.note(false);
    return true;
  }
}

/** Problems with the connection, which a lighter picture would not help. */
export class Unreachable extends Error {}

const wait = (ms: number) => new Promise<void>((r) => setTimeout(r, ms));

/** Fetches again when a download drops, stalls or the server is briefly busy. One bad moment on a phone should not end the game. */
export function steadyFetch(plain: typeof fetch, pauses = [400, 1200, 3000, 6000], stall = 30000): typeof fetch {
  return async (input, init) => {
    const method = (init?.method ?? (input instanceof Request ? input.method : 'GET')).toUpperCase();
    const url = input instanceof Request ? input.url : String(input);
    if (method !== 'GET' || /^(blob|data):/.test(url)) return plain(input, init);
    for (let i = 0; ; i++) {
      const gone = new AbortController();
      const outer = init?.signal ?? (input instanceof Request ? input.signal : null);
      const stop = () => gone.abort(outer?.reason);
      if (outer?.aborted) stop(); else outer?.addEventListener('abort', stop, { once: true });
      // Only the wait for an answer is timed: a big file on a slow line may take as long as it needs.
      const timer = setTimeout(() => gone.abort(), stall);
      try {
        const r = await plain(input instanceof Request ? input.clone() : input, { ...init, signal: gone.signal });
        if (r.ok || (r.status < 500 && r.status !== 429 && r.status !== 408)) return r;
        if (i >= pauses.length) throw new Unreachable(`${name(url)} could not be downloaded (${r.status})`);
      } catch (e) {
        if (outer?.aborted) throw e;
        if (e instanceof Unreachable) throw e;
        if (i >= pauses.length) throw new Unreachable(`${name(url)} could not be downloaded`);
      } finally { clearTimeout(timer); }
      await wait(pauses[i]!);
    }
  };
}
const name = (url: string) => url.split(/[?#]/)[0]!.split('/').pop() || 'A file';
