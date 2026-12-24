import type { Job } from './crew';
import { drawn, outline, outlineOf } from './outline';

/** Draws homes and their street fronts away from the game, so walking never stutters. */
const port = self as unknown as { onmessage: (e: MessageEvent<{ n: number; job: Job }>) => void; postMessage(m: unknown, move?: Transferable[]): void };
port.onmessage = ({ data: { n, job } }) => {
  try {
    if (job.do === 'lot') { const { lot, name } = drawn(job.zone, job.seed); port.postMessage({ n, done: { lot, name } }); return; }
    const o = job.do === 'outline' ? outline(job.lot) : outlineOf(job.zone, job.seed);
    port.postMessage({ n, done: o }, [o.position.buffer, o.normal.buffer, o.color.buffer, o.solid.buffer] as Transferable[]);
  } catch (e) { port.postMessage({ n, error: String(e) }); }
};
