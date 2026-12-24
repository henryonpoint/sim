import { facade } from '../world/facade';
import { drawHome } from './architect';
import type { Job } from './crew';

/** Draws homes and their street fronts away from the game, so walking never stutters. */
const port = self as unknown as { onmessage: (e: MessageEvent<{ n: number; job: Job }>) => void; postMessage(m: unknown, move?: Transferable[]): void };
port.onmessage = ({ data: { n, job } }) => {
  try {
    if (job.do === 'home') port.postMessage({ n, done: drawHome(job.seed).lot });
    else { const f = facade(job.lot); port.postMessage({ n, done: f }, [f.position.buffer, f.normal.buffer, f.color.buffer, f.solid.buffer] as Transferable[]); }
  } catch (e) { port.postMessage({ n, error: String(e) }); }
};
