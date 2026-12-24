import type { LotDoc } from '../model/types';
import type { Zone } from '../model/city';
import { drawn, outline, outlineOf, type Outline } from './outline';

export type Job = { do: 'lot'; zone: Zone; seed: number } | { do: 'sight'; zone: Zone; seed: number } | { do: 'outline'; lot: LotDoc };

/** Hands work to the worker, or does it here where workers are not to be had. */
export class Crew {
  private worker: Worker | null = null;
  private n = 0;
  private readonly open = new Map<number, { job: Job; yes: (v: never) => void; no: (e: unknown) => void }>();

  constructor() {
    try {
      this.worker = new Worker(new URL('./worker.ts', import.meta.url), { type: 'module' });
      this.worker.onmessage = ({ data }: MessageEvent<{ n: number; done?: never; error?: string }>) => {
        const w = this.open.get(data.n);
        this.open.delete(data.n);
        if (data.error) w?.no(new Error(data.error)); else w?.yes(data.done!);
      };
      this.worker.onerror = (e) => { console.warn('Drawing homes without a worker', e.message); this.worker?.terminate(); this.worker = null; for (const { job, yes, no } of this.open.values()) this.here(job).then(yes as never, no); this.open.clear(); };
    } catch { this.worker = null; }
  }

  private async here(job: Job): Promise<unknown> {
    return job.do === 'lot' ? drawn(job.zone, job.seed) : job.do === 'sight' ? outlineOf(job.zone, job.seed) : outline(job.lot);
  }
  private give<T>(job: Job): Promise<T> {
    if (!this.worker) return this.here(job) as Promise<T>;
    return new Promise<T>((yes, no) => { this.open.set(++this.n, { job, yes: yes as never, no }); this.worker!.postMessage({ n: this.n, job }); });
  }
  /** A whole lot, furniture and all, ready to be opened. */
  lot(zone: Zone, seed: number): Promise<{ lot: LotDoc; name: string }> { return this.give({ do: 'lot', zone, seed }); }
  /** Only the outside of the same lot. */
  sight(zone: Zone, seed: number): Promise<Outline> { return this.give({ do: 'sight', zone, seed }); }
  outline(lot: LotDoc): Promise<Outline> { return this.give({ do: 'outline', lot }); }
}
