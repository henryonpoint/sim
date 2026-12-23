import { describe, expect, it } from 'vitest';
import modernDoc from '../src/content/modern.json';
import villaDoc from '../src/content/villa.json';
import { modern, villa } from './homes';
import { loadLot, validateLot } from '../src/model/lot';
import { buildLevel } from '../src/build/building';
import { stairSound } from '../src/edit/stairs';

describe.each([['villa', villa, villaDoc], ['modern', modern, modernDoc]] as const)('%s', (_name, make, saved) => {
  const { lot, trouble } = make();
  it('has every piece standing clear', () => expect(trouble).toEqual([]));
  it('is a sound document', () => { expect(validateLot(lot)).toEqual([]); const doc = JSON.parse(JSON.stringify(saved)); expect(loadLot(doc)).toEqual(doc); });
  it('leaves the stairwell clear', () => {
    const b = lot.buildings[0]!;
    const s = Object.values(b.levels[0]!.stairs!)[0]!;
    for (const [i, k] of [[0, 'collider'], [0, 'roof'], [0, 'ceiling'], [1, 'collider'], [1, 'shell']] as const) for (const { geometry } of buildLevel(b, i)[k].build()) {
      const [p, ix] = [geometry.getAttribute('position'), geometry.index!];
      for (let t = 0; t < ix.count; t += 3) {
        const q = [0, 1, 2].map((n) => { const v = ix.getX(t + n); return [p.getX(v), p.getY(v), p.getZ(v)]; }) as [number, number, number][];
        // Level faces overhead that cover the middle of the flight.
        if (Math.max(...q.map((v) => v[1])) - Math.min(...q.map((v) => v[1])) > 0.01 || q[0]![1] < b.levels[0]!.wallHeight - 0.1 || q[0]![1] > b.levels[1]!.elevation + 0.7) continue;
        const [x, z] = s.position;
        const side = (u: number[], v: number[]) => (v[0]! - u[0]!) * (z - u[2]!) - (v[2]! - u[2]!) * (x - u[0]!);
        const d = [side(q[0]!, q[1]!), side(q[1]!, q[2]!), side(q[2]!, q[0]!)];
        expect(d.every((v) => v > 0) || d.every((v) => v < 0), `${k} at ${q[0]![1]}`).toBe(false);
      }
    }
  });
  it('has stairs that lead somewhere', () => { const b = lot.buildings[0]!; for (const s of Object.values(b.levels[0]!.stairs!)) expect(stairSound(b, 0, s)).toBe(true); });
});
