import { describe, expect, it } from 'vitest';
import { formatMs, frameStats, graphCeiling, pushSample } from './frames';

describe('frame times', () => {
  it('keeps only the newest samples and ignores nonsense', () => {
    const samples: number[] = [];
    for (let i = 1; i <= 10; i++) pushSample(samples, i, 4);
    pushSample(samples, 0, 4);
    pushSample(samples, Number.NaN, 4);
    expect(samples).toEqual([7, 8, 9, 10]);
  });

  it('reports the measured values as they are', () => {
    expect(frameStats([16, 17, 120])).toEqual({ now: 120, average: 51, slowest: 120, slow: 1 });
    expect(frameStats([])).toEqual({ now: 0, average: 0, slowest: 0, slow: 0 });
  });

  it('only looks at the recent window', () => {
    expect(frameStats([500, 10, 10], 2).slowest).toBe(10);
  });

  it('scales the graph in steps', () => {
    expect([graphCeiling(17), graphCeiling(80), graphCeiling(200), graphCeiling(900)]).toEqual([50, 100, 250, 1000]);
  });

  it('labels milliseconds', () => {
    expect(formatMs(16.666)).toBe('16.7 ms');
    expect(formatMs(0)).toBe('-');
  });
});
