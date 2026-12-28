// The tests run in Node; the game itself does not know its types.
// @ts-expect-error no types for Node here
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { anyone, become, CAST, choicesOf, FIRST, outfit, PICTURES, pictured, type Slot, sound } from '../src/live/looks';

const SLOTS: Slot[] = ['face', 'fringe', 'back', 'top', 'bottom', 'shoes', 'glasses', 'hat', 'earrings'];
const seeded = (s: number) => () => (s = (s * 16807) % 2147483647) / 2147483647;
const file = readFileSync('public/assets/people.bin'), size = file.readUInt32LE(0);
const doc = JSON.parse(file.subarray(4, 4 + size).toString()) as { fringe: object; back: object; extras: object; kinds: Record<'her' | 'his', { faces: object; clothes: object }> };

describe('people', () => {
  it('every choice in the panel has a shape behind it', () => {
    for (const kind of ['her', 'his'] as const) for (const slot of SLOTS) for (const { id } of choicesOf(slot, kind)) {
      if (id === 'none') continue;
      const K = doc.kinds[kind], where = slot === 'face' ? K.faces : slot === 'fringe' ? doc.fringe : slot === 'back' ? doc.back : ['top', 'bottom', 'shoes'].includes(slot) ? K.clothes : doc.extras;
      expect(id in where, `${kind} ${slot} ${id}`).toBe(true);
    }
  });
  it('every choice has a picture, and whoever wears it is whole', () => {
    for (const kind of ['her', 'his'] as const) for (const slot of SLOTS) for (const { id } of choicesOf(slot, kind)) expect(PICTURES.some((p) => p.kind === kind && p.slot === slot && p.id === id), `${kind} ${slot} ${id}`).toBe(true);
    for (const p of PICTURES) expect(sound(pictured(p)).kind).toBe(p.kind);
  });
  it('people made up by the game pass their own check unchanged', () => {
    for (let i = 1; i < 300; i++) { const x = anyone(seeded(i * 77)), y = sound(JSON.parse(JSON.stringify(x))); for (const k of ['kind', 'face', 'fringe', 'back', 'top', 'bottom', 'shoes', 'glasses', 'hat', 'earrings'] as const) expect(y[k] ?? null, `${i} ${k}`).toBe(x[k] ?? null); }
  });
  it('saves from before keep a person, and broken ones do not break the game', () => {
    expect(CAST).toContain(sound({ who: 'mei', outfit: 'x' }));
    for (const bad of [null, undefined, 3, 'x', {}, { who: 'nobody' }]) expect(sound(bad)).toBe(FIRST);
    const odd = sound({ kind: 'her', face: 'x', back: 9, top: 'no', tall: 1e9, build: 'z', shape: { eyes: -50 }, colors: { skin: 'red;', hair: '#123456' } });
    expect(odd.tall).toBeLessThan(1.2); expect(odd.shape!.eyes).toBe(-1); expect(odd.colors.hair).toBe('#123456'); expect(odd.colors.skin).not.toBe('red;');
    expect(choicesOf('top', 'her').some((c) => c.id === odd.top)).toBe(true);
  });
  it('changing the body leaves nothing on that the other cannot wear', () => {
    for (let i = 1; i < 100; i++) { const a = anyone(seeded(i * 31)), b = become(a, a.kind === 'her' ? 'his' : 'her'); expect(sound(b)).toMatchObject({ kind: b.kind, top: b.top, bottom: b.bottom, face: b.face }); }
    expect(outfit('his', seeded(5)).top).toBeTruthy();
  });
});
