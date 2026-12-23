import { describe, expect, it } from 'vitest';
import { FURNITURE } from '../src/catalog/furniture';
import { ITEMS, middle } from '../src/catalog/items';
import { Kit } from '../src/catalog/kit';
import options from '../src/content/options.json';
import { MATERIALS } from '../src/engine/materials';

describe('furniture made in code', () => {
  for (const [id, spec] of Object.entries(ITEMS)) {
    if (!spec.kit) continue;
    it(`${id} is closed, sized as listed and uses known finishes`, () => {
      const kit = new Kit();
      FURNITURE[spec.kit!]!(kit, Object.fromEntries((spec.parts ?? []).map((p) => [p.slot, p.finish])), spec.params ?? {});
      const lo = [9, 9, 9];
      const hi = [-9, -9, -9];
      let triangles = 0;
      let flipped = 0;
      for (const { finish, geometry } of kit.sink.build()) {
        expect(finish.material === 'bulb' || !!MATERIALS[finish.material], finish.material).toBe(true);
        const [p, n, ix] = [geometry.getAttribute('position'), geometry.getAttribute('normal'), geometry.index!];
        for (let i = 0; i < p.count; i++) for (let k = 0; k < 3; k++) { const v = p.getComponent(i, k); expect(Number.isFinite(v) && Number.isFinite(n.getComponent(i, k))).toBe(true); lo[k] = Math.min(lo[k]!, v); hi[k] = Math.max(hi[k]!, v); }
        for (let i = 0; i < ix.count; i += 3) {
          const [a, b, c] = [0, 1, 2].map((k) => [0, 1, 2].map((m) => p.getComponent(ix.getX(i + k), m))) as [number[], number[], number[]];
          const [u, v] = [b.map((x, m) => x - a[m]!), c.map((x, m) => x - a[m]!)];
          const f = [u[1]! * v[2]! - u[2]! * v[1]!, u[2]! * v[0]! - u[0]! * v[2]!, u[0]! * v[1]! - u[1]! * v[0]!];
          const size = Math.hypot(...f);
          if (size < 1e-9) continue;
          triangles++;
          const mean = [0, 1, 2].map((m) => [0, 1, 2].reduce((t, k) => t + n.getComponent(ix.getX(i + k), m), 0));
          if (f.reduce((t, x, m) => t + x * mean[m]!, 0) / size < -0.2) flipped++;
        }
      }
      expect(flipped, 'faces turned inside out').toBe(0);
      expect(triangles).toBeLessThan(26000);
      const m = middle(id);
      for (const k of [0, 1, 2]) {
        expect(hi[k]! - lo[k]!, `side ${k}`).toBeLessThan(spec.size[k]! + 0.06);
        expect(hi[k]! - lo[k]!, `side ${k}`).toBeGreaterThan(spec.size[k]! - 0.08);
        expect(Math.abs((hi[k]! + lo[k]!) / 2 - m[k]!), `middle ${k}`).toBeLessThan(0.05);
      }
    });
  }
  it('every part offers known choices', () => {
    for (const s of Object.values(ITEMS)) for (const p of s.parts ?? []) { expect(Object.keys(options)).toContain(p.options); expect(MATERIALS[p.finish.material]).toBeTruthy(); }
  });
});
