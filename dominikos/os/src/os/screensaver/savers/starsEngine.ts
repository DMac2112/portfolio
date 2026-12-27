// Stars flying at the viewer. x/y are world offsets, z is depth 0 (at the eye) to 1 (far).
export const NEAR = 0.05;

export class StarsEngine {
  readonly x: Float32Array;
  readonly y: Float32Array;
  readonly z: Float32Array;
  /** 0..1, fixed per star: colour and size */
  readonly tone: Float32Array;

  constructor(readonly count: number, readonly spreadX: number, readonly spreadY: number, private rng: () => number) {
    this.x = new Float32Array(count);
    this.y = new Float32Array(count);
    this.z = new Float32Array(count);
    this.tone = new Float32Array(count);
    for (let i = 0; i < count; i++) this.spawn(i, NEAR + rng() * (1 - NEAR));
  }

  private spawn(i: number, z: number): void {
    // near stars are born near the middle, or they would be out of frame at once
    const k = Math.min(1, z * 1.25);
    this.x[i] = (this.rng() * 2 - 1) * this.spreadX * k;
    this.y[i] = (this.rng() * 2 - 1) * this.spreadY * k;
    this.z[i] = z;
    this.tone[i] = this.rng();
  }

  /** Move `travel` depth units and turn the field by `roll` radians. */
  step(travel: number, roll: number): void {
    const c = Math.cos(roll), s = Math.sin(roll);
    const bx = this.spreadX * 0.5, by = this.spreadY * 0.5;
    for (let i = 0; i < this.count; i++) {
      const x = this.x[i], y = this.y[i];
      this.x[i] = x * c - y * s;
      this.y[i] = x * s + y * c;
      const z = this.z[i] - travel;
      // gone past the eye, or well outside the frame
      if (z < NEAR || Math.abs(this.x[i]) > z * bx * 2.6 || Math.abs(this.y[i]) > z * by * 2.6) this.spawn(i, 1 - this.rng() * 0.05);
      else this.z[i] = z;
    }
  }
}

/** Cruise, with a smooth surge now and then. `phase` is seconds since the last surge began. */
export function warp(phase: number): number {
  if (phase < 0 || phase > 7) return 1;
  const s = Math.sin((phase / 7) * Math.PI);
  return 1 + 5 * s * s * s;
}
