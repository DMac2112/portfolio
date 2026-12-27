import { describe, expect, it } from 'vitest';
import { DIRS, PipesEngine } from './pipesEngine';
import { mulberry32 } from './types';

const make = (seed: number, fill = 0.3) =>
  new PipesEngine({ nx: 12, ny: 10, nz: 8, maxPipes: 5, colors: 6, fill, turnChance: 0.3, rng: mulberry32(seed) });

describe('pipes growth', () => {
  it('never puts two pieces in one cell and never leaves the grid', () => {
    for (let seed = 1; seed <= 25; seed++) {
      const e = make(seed);
      const seen = new Set<string>();
      const heads = new Map<number, string>();
      for (let t = 0; t < 2000 && !e.full; t++) {
        e.tick();
        for (let i = 0; i < e.count; i++) {
          const ev = e.events[i];
          const from = `${ev.x},${ev.y},${ev.z}`;
          if (ev.type === 0) {
            expect(seen.has(from)).toBe(false);
            seen.add(from);
            heads.set(ev.pipe, from);
          } else {
            expect(heads.get(ev.pipe)).toBe(from);
          }
          if (ev.type === 1) {
            const [dx, dy, dz] = DIRS[ev.dir];
            const x = ev.x + dx, y = ev.y + dy, z = ev.z + dz;
            expect(x >= 0 && x < 12 && y >= 0 && y < 10 && z >= 0 && z < 8).toBe(true);
            const to = `${x},${y},${z}`;
            expect(seen.has(to)).toBe(false);
            seen.add(to);
            heads.set(ev.pipe, to);
          }
        }
      }
      expect(seen.size).toBe(e.used);
    }
  });
  it('reaches the fill target and then stops growing', () => {
    const e = make(3);
    for (let t = 0; t < 2000 && !e.full; t++) e.tick();
    expect(e.full).toBe(true);
    expect(e.used).toBeLessThanOrEqual(Math.ceil(12 * 10 * 8 * 0.3) + 4);
    e.tick();
    expect(e.count).toBe(0);
  });
  it('is repeatable from a seed and differs between seeds', () => {
    const run = (seed: number) => {
      const e = make(seed);
      for (let t = 0; t < 120; t++) e.tick();
      return e.cells.join('');
    };
    expect(run(7)).toBe(run(7));
    expect(run(7)).not.toBe(run(8));
  });
});
