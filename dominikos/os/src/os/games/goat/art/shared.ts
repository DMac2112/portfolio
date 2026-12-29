// Shared canvas drawing helpers for all ten Desktop Zoo animals.
// Flat warm shapes with a 1.5 px brown ink outline, matching the original goat.
import type { CrawlState, Mode } from '../core';
import type { CoatPalette } from '../species';

export const INK = '#3b2a22';
export const LINE = 1.5;

export type Ctx = CanvasRenderingContext2D;
export type HitPoly = readonly (readonly [number, number])[];

export interface Look {
  mode: Mode;
  /** Walking stride 0..1, or running counter for animated poses */
  phase: number;
  shut: boolean;
  /** Head tilt towards the pointer, radians (up is negative) */
  gaze: number;
  /** Individual coat colours */
  coat?: CoatPalette;
  /** Mode-specific extra value (bath depth, burrow progress, rock tilt, hop height) */
  aux?: number;
  /** Snake perimeter crawl state */
  crawl?: CrawlState;
  /** Facing direction, used by world-aligned poses */
  dir?: 1 | -1;
  /** World coordinates, used by perimeter-wrapping poses */
  x?: number;
  y?: number;
}

export function shape(ctx: Ctx, fill: string, path: () => void, line = LINE): void {
  ctx.beginPath();
  path();
  ctx.fillStyle = fill;
  ctx.fill();
  if (line) {
    ctx.lineWidth = line;
    ctx.strokeStyle = INK;
    ctx.lineJoin = 'round';
    ctx.lineCap = 'round';
    ctx.stroke();
  }
}

export function strokeOnly(ctx: Ctx, path: () => void, line = LINE, colour = INK): void {
  ctx.beginPath();
  path();
  ctx.lineWidth = line;
  ctx.strokeStyle = colour;
  ctx.lineJoin = 'round';
  ctx.lineCap = 'round';
  ctx.stroke();
}

export function drawEye(ctx: Ctx, x: number, y: number, shut: boolean, r = 1.6, iris?: string): void {
  if (shut) {
    strokeOnly(ctx, () => {
      ctx.moveTo(x - r, y);
      ctx.quadraticCurveTo(x, y + r * 0.9, x + r, y);
    }, 1.2);
    return;
  }
  if (iris) {
    shape(ctx, iris, () => ctx.ellipse(x, y, r * 1.25, r * 1.15, 0, 0, Math.PI * 2), 0.9);
    ctx.fillStyle = INK;
    ctx.beginPath();
    ctx.ellipse(x + 0.2, y, r * 0.55, r * 0.75, 0, 0, Math.PI * 2);
    ctx.fill();
  } else {
    ctx.fillStyle = INK;
    ctx.beginPath();
    ctx.arc(x, y, r, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = '#fff9ee';
    ctx.beginPath();
    ctx.arc(x - r * 0.3, y - r * 0.35, Math.max(0.45, r * 0.32), 0, Math.PI * 2);
    ctx.fill();
  }
}
