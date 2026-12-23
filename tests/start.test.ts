import { describe, expect, it } from 'vitest';
import { Start, Unreachable, steadyFetch, type Shelf } from '../src/engine/start';

const shelf = (): Shelf & { m: Map<string, string> } => { const m = new Map<string, string>(); return { m, getItem: (k) => m.get(k) ?? null, setItem: (k, v) => void m.set(k, v) }; };

describe('starting on any device', () => {
  it('starts phones on WebGL and tries something lighter after a visit that never said goodbye', () => {
    const s = shelf();
    const a = new Start(true, s, () => 1);
    expect(a.way).toEqual({ webgl: true, quality: 'low' });
    a.note(true);
    const b = new Start(true, s, () => 2);
    expect([b.fell, b.way.quality]).toEqual([true, 'lite']);
    b.note(true);
    b.note(false);
    const c = new Start(true, s, () => 3);
    expect([c.fell, c.step]).toEqual([false, 1]);
  });
  it('stops at the last way and forgets after two weeks', () => {
    const s = shelf();
    const a = new Start(false, s, () => 0);
    expect([a.down(), a.down(), a.down(), a.last]).toEqual([true, true, false, true]);
    expect(new Start(false, s, () => 10).step).toBe(2);
    expect(new Start(false, s, () => 15 * 864e5).step).toBe(0);
  });
  it('survives blocked or damaged storage', () => {
    const bad: Shelf = { getItem: () => '{oops', setItem: () => { throw new Error('full'); } };
    const a = new Start(true, bad);
    a.note(true);
    expect(a.step).toBe(0);
    expect(new Start(true, null).step).toBe(0);
  });
});

describe('downloads', () => {
  const reply = (list: (number | 'drop')[]) => { let i = 0; const f = (async () => { const x = list[Math.min(i++, list.length - 1)]!; if (x === 'drop') throw new TypeError('Load failed'); return new Response('ok', { status: x }); }) as typeof fetch; return { f, tries: () => i }; };
  it('tries again after a dropped line or a busy server', async () => {
    const r = reply(['drop', 503, 200]);
    expect(await (await steadyFetch(r.f, [1, 1, 1])('a.glb')).text()).toBe('ok');
    expect(r.tries()).toBe(3);
  });
  it('does not repeat a missing file, and names the file when it gives up', async () => {
    const r = reply([404]);
    expect((await steadyFetch(r.f, [1])('a.glb')).status).toBe(404);
    expect(r.tries()).toBe(1);
    await expect(steadyFetch(reply([503]).f, [1, 1])('x/rug.glb?1')).rejects.toThrow(/rug\.glb/);
    await expect(steadyFetch(reply(['drop']).f, [1])('x/rug.glb')).rejects.toBeInstanceOf(Unreachable);
  });
  it('leaves saving and a cancelled request alone', async () => {
    const r = reply([503, 200]);
    expect((await steadyFetch(r.f, [1])('a', { method: 'POST' })).status).toBe(503);
    await expect(steadyFetch((async (_: unknown, i?: RequestInit) => { i?.signal?.throwIfAborted(); return new Response(); }) as typeof fetch, [1])('a', { signal: AbortSignal.abort(new Error('stop')) })).rejects.toThrow('stop');
  });
});
