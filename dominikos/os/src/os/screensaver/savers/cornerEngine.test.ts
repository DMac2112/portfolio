import { describe, expect, it } from 'vitest';
import { CornerEngine } from './cornerEngine';
import { mulberry32 } from './types';

function run(e: CornerEngine, seconds: number, dt: number) {
  const hits: number[] = [];
  let walls = 0;
  for (let t = 0; t < seconds; t += dt) {
    const h = e.step(dt);
    if (h.wallX || h.wallY) walls++;
    if (h.corner) hits.push(t);
    expect(e.x).toBeGreaterThanOrEqual(-0.001);
    expect(e.y).toBeGreaterThanOrEqual(-0.001);
  }
  return { hits, walls };
}

describe('corner bounce', () => {
  it('counts one dead-on corner exactly once', () => {
    const e = new CornerEngine(500, 500, 100, 100, 100, mulberry32(1), 1e9);
    e.x = 40;
    e.y = 40;
    e.vx = -60;
    e.vy = -60;
    const { hits } = run(e, 2, 1 / 60);
    expect(hits.length).toBe(1);
    expect(hits[0]).toBeCloseTo(40 / 60, 1);
  });
  it('does not count a near miss', () => {
    const e = new CornerEngine(500, 500, 100, 100, 100, mulberry32(1), 1e9);
    e.x = 40;
    e.y = 52;
    e.vx = -60;
    e.vy = -60;
    expect(run(e, 2, 1 / 60).hits.length).toBe(0);
  });
  it('gives a patient watcher corner hits, but not all the time', () => {
    for (const [w, h] of [[1849, 1025], [1280, 720], [390, 844]]) {
      for (let seed = 1; seed <= 6; seed++) {
        const speed = Math.min(w, h) * 0.13;
        const e = new CornerEngine(w, h, Math.min(w, h) * 0.17, Math.min(w, h) * 0.17, speed, mulberry32(seed));
        const { hits, walls } = run(e, 600, 1 / 60);
        expect(hits.length).toBeGreaterThanOrEqual(2);
        expect(hits.length).toBeLessThanOrEqual(12);
        expect(walls).toBeGreaterThan(40);
      }
    }
  });
});
