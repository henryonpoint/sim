import type { Level, Opening } from './types';
import { dist } from './walls';

const EDGE = 0.025;
const GAP = 0.05;
const LEAST = 0.4;

/**
 * Makes doors and windows fit their walls: inside the ends, under the ceiling, not over each other.
 * Doors win over windows. Windows get narrower; whatever is left with no room goes.
 */
export function tidyOpenings(l: Level): void {
  for (const w of Object.values(l.walls)) {
    const [a, b] = [l.nodes[w.a], l.nodes[w.b]];
    if (!a || !b) continue;
    const length = dist(a, b);
    const height = w.height ?? l.wallHeight;
    const placed: Opening[] = [];
    const free = (from: number, to: number) => placed.every((q) => to <= q.offset - GAP + 1e-6 || from >= q.offset + q.width + GAP - 1e-6);
    const order = (o: Opening) => (o.kind === 'window' ? 1 : 0);
    for (const o of [...w.openings].sort((p, q) => order(p) - order(q) || p.offset - q.offset)) {
      if (o.sill + o.height > height) o.sill = Math.max(0, height - o.height);
      if (o.sill + o.height > height || !(o.width > 0)) continue;
      if (o.offset >= EDGE - 1e-6 && o.offset + o.width <= length - EDGE + 1e-6 && free(o.offset, o.offset + o.width)) { placed.push(o); continue; }
      // The free stretch of wall nearest to where it was.
      const stops = [EDGE - GAP, ...placed.flatMap((q) => [q.offset, q.offset + q.width]).sort((p, q) => p - q), length - EDGE + GAP];
      const mid = o.offset + o.width / 2;
      let best: { offset: number; width: number; by: number } | null = null;
      for (let i = 0; i < stops.length; i += 2) {
        const [from, to] = [stops[i]! + GAP, stops[i + 1]! - GAP];
        const width = o.kind === 'window' ? Math.min(o.width, to - from) : o.width;
        if (width > to - from + 1e-9 || width < Math.min(LEAST, o.width)) continue;
        const offset = Math.max(from, Math.min(to - width, o.offset));
        const by = Math.abs(offset + width / 2 - mid) + (o.width - width);
        if (!best || by < best.by) best = { offset, width, by };
      }
      if (best && best.by < 1.5) { o.offset = best.offset; o.width = best.width; placed.push(o); }
    }
    w.openings = placed.sort((p, q) => p.offset - q.offset);
  }
}
