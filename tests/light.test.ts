import { describe, expect, it } from 'vitest';
import { daylight } from '../src/engine/atmosphere';
import { sunDirection } from '../src/sim/clock';

const lum = (c: number[]) => 0.2126 * c[0]! + 0.7152 * c[1]! + 0.0722 * c[2]!;

describe('sun path', () => {
  it('rises due east, peaks due south and sets due west at the equinox in Houston', () => {
    const [e, u] = sunDirection(6, 81, 29.76);
    expect(e).toBeCloseTo(1, 3);
    expect(u).toBeCloseTo(0, 3);
    const noon = sunDirection(12, 81, 29.76);
    expect((Math.asin(noon[1]) * 180) / Math.PI).toBeCloseTo(60.24, 1);
    expect(noon[2]).toBeGreaterThan(0);
    expect(sunDirection(18, 81, 29.76)[0]).toBeCloseTo(-1, 3);
  });
});

describe('daylight', () => {
  it('matches real-world light levels in kilolux', () => {
    const d = daylight(sunDirection(12, 81, 29.76));
    expect(lum(d.sun)).toBeGreaterThan(80);
    expect(lum(d.sun)).toBeLessThan(115);
    expect(lum(d.sky)).toBeGreaterThan(9);
    expect(lum(d.sky)).toBeLessThan(22);
    expect(d.sky[2]).toBeGreaterThan(d.sky[0]);
  });
  it('turns low sun orange and dies away after dusk', () => {
    const low = daylight([0.998, 0.06, 0]);
    expect(low.sun[0] / low.sun[2]).toBeGreaterThan(2.5);
    const levels = [0.2, 0.05, 0, -0.05, -0.12].map((u) => lum(daylight([Math.sqrt(1 - u * u), u, 0]).sky));
    for (let i = 1; i < levels.length; i++) expect(levels[i]!).toBeLessThan(levels[i - 1]!);
  });
});
