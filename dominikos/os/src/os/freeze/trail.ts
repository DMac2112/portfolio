// The "Not responding" smear: where the copies of a hung window go. Pure maths, no DOM.
export interface Pt { x: number; y: number }

/** One copy for every this many pixels of travel. */
export const STAMP_SPACING = 10;
/** Upper bound of copies in one freeze (12,000 px of trail). */
export const STAMP_CAP = 1200;
/** Past this many copies the window drops and bounces, like a finished game of cards. */
export const CASCADE_AT = 300;
export const FREEZE_MS = 12_000;

export interface Trail { last: Pt; count: number }

export const startTrail = (at: Pt): Trail => ({ last: { x: at.x, y: at.y }, count: 0 });

/** Walks from the last copy towards `to` and returns every copy owed on the way, so a fast
 *  flick leaves the same unbroken staircase as a slow drag. */
export function extendTrail(
  trail: Trail,
  to: Pt,
  spacing = STAMP_SPACING,
  cap = STAMP_CAP,
): { trail: Trail; stamps: Pt[] } {
  const dx = to.x - trail.last.x;
  const dy = to.y - trail.last.y;
  const distance = Math.hypot(dx, dy);
  const due = Math.min(Math.floor(distance / spacing), Math.max(0, cap - trail.count));
  const stamps: Pt[] = [];
  for (let i = 1; i <= due; i++) {
    const f = (i * spacing) / distance;
    stamps.push({ x: trail.last.x + dx * f, y: trail.last.y + dy * f });
  }
  return {
    trail: { last: stamps[stamps.length - 1] ?? trail.last, count: trail.count + stamps.length },
    stamps,
  };
}

/** Keeps enough of the window on screen to grab it again. */
export function clampDrag(at: Pt, size: { width: number; height: number }, area: { width: number; height: number }): Pt {
  return {
    x: Math.min(area.width - 60, Math.max(60 - size.width, at.x)),
    y: Math.min(area.height - 30, Math.max(0, at.y)),
  };
}

export interface Ball { x: number; y: number; vx: number; vy: number }

/** One step of the bounce: gravity, a lossy floor, hard side walls. */
export function bounce(
  b: Ball,
  dt: number,
  size: { width: number; height: number },
  area: { width: number; height: number },
): Ball {
  let { x, y, vx, vy } = b;
  vy += 1800 * dt;
  x += vx * dt;
  y += vy * dt;
  const floor = area.height - size.height;
  if (y > floor) {
    y = floor;
    vy = -Math.abs(vy) * 0.78;
  }
  const right = area.width - size.width;
  if (x < 0 && vx < 0) { x = 0; vx = -vx; }
  if (x > right && vx > 0) { x = Math.max(0, right); vx = -vx; }
  return { x, y, vx, vy };
}
