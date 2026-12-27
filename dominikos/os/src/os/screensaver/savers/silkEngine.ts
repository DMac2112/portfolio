// The path of one ribbon. It is a sum of slow waves with unrelated periods, so it can be
// sampled at any moment (no history kept) and does not come back to the same shape.
export interface Wave {
  f: Float64Array;
  p: Float64Array;
}

export function makeWave(rng: () => number): Wave {
  const base = [0.31, 0.197, 0.113, 0.271, 0.163, 0.089, 0.229, 0.137, 0.071, 0.41];
  return {
    f: Float64Array.from(base, (b) => b * (0.82 + rng() * 0.36)),
    p: Float64Array.from(base, () => rng() * Math.PI * 2),
  };
}

/** Writes x, y (about -1..1), z (-1..1) and the twist angle at time t into out[0..3]. */
export function sample(w: Wave, t: number, out: Float64Array): void {
  const { f, p } = w;
  out[0] = 0.72 * Math.sin(t * f[0] + p[0]) + 0.3 * Math.sin(t * f[1] * 2.3 + p[1]);
  out[1] = 0.66 * Math.sin(t * f[2] * 2.1 + p[2]) + 0.34 * Math.sin(t * f[3] * 1.7 + p[3]);
  out[2] = 0.7 * Math.sin(t * f[4] * 1.9 + p[4]) + 0.3 * Math.sin(t * f[5] * 3.1 + p[5]);
  out[3] = 2.4 * Math.sin(t * f[6] + p[6]) + 1.6 * Math.sin(t * f[9] + p[9]) + t * 0.21 + p[7];
}
