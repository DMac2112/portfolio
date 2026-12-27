export interface SaverOptions {
  /** CSS size of the canvas */
  width: number;
  height: number;
  dpr: number;
  rng: () => number;
  /** drawn inside the little monitor */
  mini: boolean;
  cornerHits?: number;
  onCornerHit?: () => number;
}

export interface Saver {
  /** advance by dt seconds and draw; must not allocate */
  frame(dt: number): void;
}

export type SaverFactory = (canvas: HTMLCanvasElement, o: SaverOptions) => Saver;

/** Small seeded generator, so engines are repeatable in tests. */
export function mulberry32(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export function sizeCanvas(c: HTMLCanvasElement, w: number, h: number, scale: number): CanvasRenderingContext2D {
  c.width = Math.max(1, Math.round(w * scale));
  c.height = Math.max(1, Math.round(h * scale));
  const ctx = c.getContext('2d', { alpha: false })!;
  ctx.fillStyle = '#000';
  ctx.fillRect(0, 0, c.width, c.height);
  return ctx;
}
