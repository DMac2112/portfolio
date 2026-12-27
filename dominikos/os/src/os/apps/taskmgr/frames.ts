// Frame-time arithmetic for Task Manager's graph. Numbers are the real gaps between this
// page's animation frames, in milliseconds. Pure.
export const HISTORY = 600;

export function pushSample(samples: number[], ms: number, keep = HISTORY): number[] {
  if (!Number.isFinite(ms) || ms <= 0) return samples;
  samples.push(ms);
  if (samples.length > keep) samples.splice(0, samples.length - keep);
  return samples;
}

export interface FrameStats { now: number; average: number; slowest: number; slow: number }

/** `slow` counts frames that missed at least one refresh of a 60 Hz screen. */
export function frameStats(samples: readonly number[], last = 240): FrameStats {
  const from = Math.max(0, samples.length - last);
  let total = 0;
  let slowest = 0;
  let slow = 0;
  for (let i = from; i < samples.length; i++) {
    total += samples[i];
    if (samples[i] > slowest) slowest = samples[i];
    if (samples[i] > 25) slow++;
  }
  const n = samples.length - from;
  return { now: samples[samples.length - 1] ?? 0, average: n ? total / n : 0, slowest, slow };
}

/** Top of the graph: steps, so the trace does not rescale on every frame. */
export function graphCeiling(slowest: number): number {
  if (slowest <= 50) return 50;
  if (slowest <= 100) return 100;
  return slowest <= 250 ? 250 : 1000;
}

export const formatMs = (ms: number): string => (ms > 0 ? `${ms.toFixed(1)} ms` : '-');
