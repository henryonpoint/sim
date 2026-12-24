import type { Id } from '../model/types';

type Json = unknown;
export interface Patch { path: string[]; before?: Json; after?: Json }

/** One edit, as plain data. Can be stored, sent, replayed or reversed. */
export interface Command {
  id: Id;
  author: Id;
  label: string;
  at: number;
  patches: Patch[];
  /** Quick repeats of the same change, such as dragging through colors, count as one step. */
  run?: string;
}

const plain = (v: Json): v is Record<string, Json> => typeof v === 'object' && v !== null && !Array.isArray(v);

/** The smallest set of changes between two documents. Lists are replaced whole. */
export function diff(a: Json, b: Json, path: string[] = [], out: Patch[] = []): Patch[] {
  if (a === b) return out;
  if (plain(a) && plain(b)) {
    for (const k of new Set([...Object.keys(a), ...Object.keys(b)])) diff(a[k], b[k], [...path, k], out);
    return out;
  }
  // Same-length lists of objects (levels, buildings) are compared item by item, so an edit names only what changed.
  if (Array.isArray(a) && Array.isArray(b) && a.length === b.length && a.length && a.every(plain) && b.every(plain)) {
    a.forEach((v, i) => diff(v, b[i], [...path, String(i)], out));
    return out;
  }
  if (JSON.stringify(a) !== JSON.stringify(b)) out.push({ path, before: structuredClone(a), after: structuredClone(b) });
  return out;
}

export function apply<T>(doc: T, patches: Patch[], reverse = false): T {
  const next = structuredClone(doc);
  for (const p of reverse ? [...patches].reverse() : patches) {
    const value = reverse ? p.before : p.after;
    let at = next as any;
    for (const k of p.path.slice(0, -1)) at = at[k];
    const last = p.path[p.path.length - 1]!;
    if (value === undefined) delete at[last];
    else at[last] = structuredClone(value);
  }
  return next;
}

/** The document being edited, and every step that led here. */
export class History<T> {
  private done: Command[] = [];
  private undone: Command[] = [];
  private listeners = new Set<(doc: T, command: Command) => void>();
  private count = 0;
  /** Set while the document is being put away; edits that arrive then are left out. */
  frozen = false;

  constructor(public doc: T, readonly author: Id = 'player') {}

  onChange(fn: (doc: T, command: Command) => void): () => void {
    this.listeners.add(fn);
    return () => this.listeners.delete(fn);
  }

  /** Runs an edit on a copy. Nothing is recorded when nothing changed or the edit refuses by returning false. */
  edit(label: string, fn: (draft: T) => void | false, run?: string): boolean {
    if (this.frozen) return false;
    const draft = structuredClone(this.doc);
    if (fn(draft) === false) return false;
    const patches = diff(this.doc, draft);
    if (!patches.length) return false;
    const last = this.done[this.done.length - 1];
    if (run && last?.run === run && !this.undone.length && Date.now() - last.at < 1500) {
      const start = apply(this.doc, last.patches, true);
      this.doc = apply(this.doc, patches);
      last.patches = diff(start, this.doc);
      last.at = Date.now();
      this.tell(last);
      return true;
    }
    const command: Command = { id: `c${Date.now().toString(36)}-${this.count++}`, author: this.author, label, at: Date.now(), patches, ...(run ? { run } : {}) };
    this.doc = apply(this.doc, patches);
    this.done.push(command);
    this.undone = [];
    if (this.done.length > 300) this.done.shift();
    this.tell(command);
    return true;
  }

  /** Opens another document. Its past starts now. */
  open(doc: T): void { this.doc = doc; this.done = []; this.undone = []; }

  undo(): string | null { return this.step(this.done, this.undone, true); }
  redo(): string | null { return this.step(this.undone, this.done, false); }

  private step(from: Command[], to: Command[], reverse: boolean): string | null {
    const c = this.frozen ? undefined : from.pop();
    if (!c) return null;
    this.doc = apply(this.doc, c.patches, reverse);
    to.push(c);
    this.tell(c);
    return c.label;
  }

  get canUndo(): boolean { return this.done.length > 0; }
  get canRedo(): boolean { return this.undone.length > 0; }

  private tell(c: Command): void { for (const fn of this.listeners) fn(this.doc, c); }
}
