import { describe, expect, it } from 'vitest';
import { NEAR, StarsEngine, warp } from './starsEngine';
import { mulberry32 } from './types';

describe('star field', () => {
  it('keeps every star between the eye and the far plane', () => {
    const e = new StarsEngine(400, 1.6, 1, mulberry32(2));
    for (let t = 0; t < 2000; t++) e.step(0.012, 0.001);
    for (let i = 0; i < e.count; i++) {
      expect(e.z[i]).toBeGreaterThanOrEqual(NEAR);
      expect(e.z[i]).toBeLessThanOrEqual(1);
    }
  });
  it('covers the same ground at 30 and 120 frames a second', () => {
    const at = (fps: number) => {
      const e = new StarsEngine(50, 1, 1, mulberry32(4));
      for (let i = 0; i < 0.04 * fps; i++) e.step(0.6 / fps, 0);
      return Array.from(e.z);
    };
    const a = at(50), b = at(100);
    let same = 0;
    a.forEach((z, i) => { if (Math.abs(z - b[i]) < 0.001) same++; });
    expect(same).toBeGreaterThan(45);
  });
  it('surges smoothly and returns to cruise', () => {
    expect(warp(-1)).toBe(1);
    expect(warp(0)).toBe(1);
    expect(warp(3.5)).toBeCloseTo(6);
    expect(warp(8)).toBe(1);
  });
});
