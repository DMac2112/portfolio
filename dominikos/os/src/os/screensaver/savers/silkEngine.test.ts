import { describe, expect, it } from 'vitest';
import { makeWave, sample } from './silkEngine';
import { mulberry32 } from './types';

describe('silk path', () => {
  it('stays on screen, moves smoothly and does not repeat within a long watch', () => {
    const w = makeWave(mulberry32(5));
    const a = new Float64Array(4), b = new Float64Array(4), first = new Float64Array(4);
    sample(w, 0, first);
    sample(w, 0, a);
    let back = 0;
    for (let t = 1 / 60; t < 900; t += 1 / 60) {
      sample(w, t, b);
      expect(Math.abs(b[0])).toBeLessThanOrEqual(1.02);
      expect(Math.abs(b[1])).toBeLessThanOrEqual(1.02);
      expect(Math.hypot(b[0] - a[0], b[1] - a[1])).toBeLessThan(0.03);
      if (t > 20 && Math.hypot(b[0] - first[0], b[1] - first[1], b[2] - first[2]) < 0.02) back++;
      a.set(b);
    }
    expect(back).toBeLessThan(30);
  });
});
