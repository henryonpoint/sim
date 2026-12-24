import { LOT_VERSION, type LotDoc } from './types';
import { tidyOpenings } from './openings';
import { elevatorFault } from './elevators';
import { outlineWalls } from './walls';

type Migration = (doc: any) => any;

/** migrations[n] turns a version n document into version n + 1. Old saves must always open. */
const migrations: Record<number, Migration> = {};

export function loadLot(raw: unknown): LotDoc {
  let doc = structuredClone(raw) as any;
  if (typeof doc?.version !== 'number') throw new Error('Not a lot document: no version');
  if (doc.version > LOT_VERSION) throw new Error('This lot was saved by a newer version of the game');
  while (doc.version < LOT_VERSION) {
    const step = migrations[doc.version];
    if (!step) throw new Error(`No migration from lot version ${doc.version}`);
    doc = step(doc);
  }
  let problems = validateLot(doc);
  // A save with a small fault is mended, never refused.
  if (problems.length) { mend(doc); problems = validateLot(doc); }
  if (problems.length) throw new Error(`Lot ${doc.id} is not valid: ${problems.join('; ')}`);
  return doc;
}

function mend(lot: LotDoc): void {
  for (const b of lot.buildings) for (const [id, e] of Object.entries(b.elevators ?? {})) if (elevatorFault(b, e)) delete b.elevators![id];
  for (const b of lot.buildings) for (const l of b.levels) {
    for (const [id, w] of Object.entries(l.walls)) {
      if (!l.nodes[w.a] || !l.nodes[w.b] || w.a === w.b) delete l.walls[id];
      else if (!(w.thickness > 0)) w.thickness = 0.115;
    }
    tidyOpenings(l);
  }
}

/** Plain-language problems; an empty list means the document is sound. */
export function validateLot(lot: LotDoc): string[] {
  const out: string[] = [];
  for (const b of lot.buildings) {
    for (const [id, e] of Object.entries(b.elevators ?? {})) { const why = elevatorFault(b, e); if (why) out.push(`elevator ${id} ${why}`); }
    for (const level of b.levels) {
      for (const [id, w] of Object.entries(level.walls)) {
        if (!level.nodes[w.a] || !level.nodes[w.b]) { out.push(`wall ${id} is missing an end`); continue; }
        if (w.a === w.b) out.push(`wall ${id} has no length`);
        if (!(w.thickness > 0)) out.push(`wall ${id} has no thickness`);
      }
      if (out.length) continue;
      const outlines = outlineWalls(level);
      for (const [id, o] of Object.entries(outlines)) {
        const h = o.wall.height ?? level.wallHeight;
        const sorted = [...o.wall.openings].sort((p, q) => p.offset - q.offset);
        sorted.forEach((op, i) => {
          if (op.offset < 0 || op.offset + op.width > o.length + 1e-6) out.push(`opening ${op.id} is wider than wall ${id}`);
          if (op.sill + op.height > h + 1e-6) out.push(`opening ${op.id} is taller than wall ${id}`);
          const next = sorted[i + 1];
          if (next && op.offset + op.width > next.offset + 1e-6) out.push(`openings ${op.id} and ${next.id} overlap`);
        });
      }
    }
  }
  return out;
}
