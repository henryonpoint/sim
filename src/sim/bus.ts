/** Things that happen in the world, for anything that wants to listen: sound, saving, and later people. */
export interface WorldEvents {
  'thing:used': { id: string; actor: string; state: Record<string, number> };
  'time:hour': { hour: number; day: number };
}

type Handler<T> = (payload: T) => void;

export class Bus {
  private readonly handlers = new Map<keyof WorldEvents, Set<Handler<never>>>();
  on<K extends keyof WorldEvents>(type: K, fn: Handler<WorldEvents[K]>): () => void {
    const set = this.handlers.get(type) ?? new Set();
    set.add(fn as Handler<never>);
    this.handlers.set(type, set);
    return () => set.delete(fn as Handler<never>);
  }
  emit<K extends keyof WorldEvents>(type: K, payload: WorldEvents[K]): void {
    this.handlers.get(type)?.forEach((fn) => (fn as Handler<WorldEvents[K]>)(payload));
  }
}
