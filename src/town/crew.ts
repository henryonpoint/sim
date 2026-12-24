import type { LotDoc } from '../model/types';
import type { Facade } from '../world/facade';

export type Job = { do: 'home'; seed: number } | { do: 'facade'; lot: LotDoc };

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
    if (job.do === 'home') return (await import('./architect')).drawHome(job.seed).lot;
    return (await import('../world/facade')).facade(job.lot);
  }
  private give<T>(job: Job): Promise<T> {
    if (!this.worker) return this.here(job) as Promise<T>;
    return new Promise<T>((yes, no) => { this.open.set(++this.n, { job, yes: yes as never, no }); this.worker!.postMessage({ n: this.n, job }); });
  }
  home(seed: number): Promise<LotDoc> { return this.give({ do: 'home', seed }); }
  facade(lot: LotDoc): Promise<Facade> { return this.give({ do: 'facade', lot }); }
}
