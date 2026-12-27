// A box bouncing inside a box. Corner hits are real geometry; now and then the path is bent a
// little at a wall so that a patient watcher gets one.
export interface Bounce {
  wallX: boolean;
  wallY: boolean;
  corner: boolean;
}

const CORNER_TOL = 1.5;
const BEND = 0.2;

export class CornerEngine {
  x: number;
  y: number;
  vx: number;
  vy: number;
  private rangeX: number;
  private rangeY: number;
  private readonly baseVy: number;
  private clock = 0;
  private aimAt: number;
  /** a bent path is held until it has arrived */
  private bentUntil = 0;
  private sinceCorner = 1e9;
  /** set by step(), reused */
  readonly hit: Bounce = { wallX: false, wallY: false, corner: false };

  constructor(
    width: number,
    height: number,
    boxW: number,
    boxH: number,
    speed: number,
    private rng: () => number,
    firstAimAfter = 40,
  ) {
    this.rangeX = Math.max(1, width - boxW);
    this.rangeY = Math.max(1, height - boxH);
    this.x = this.rangeX * (0.15 + rng() * 0.7);
    this.y = this.rangeY * (0.15 + rng() * 0.7);
    this.vx = speed * 0.8 * (rng() < 0.5 ? -1 : 1);
    this.baseVy = speed * 0.6;
    this.vy = this.baseVy * (rng() < 0.5 ? -1 : 1);
    this.aimAt = firstAimAfter;
  }

  step(dt: number): Bounce {
    const hit = this.hit;
    hit.wallX = hit.wallY = hit.corner = false;
    this.clock += dt;
    this.sinceCorner += dt;
    this.x += this.vx * dt;
    this.y += this.vy * dt;
    if (this.x <= 0 || this.x >= this.rangeX) {
      this.x = this.x <= 0 ? -this.x : 2 * this.rangeX - this.x;
      this.vx = -this.vx;
      hit.wallX = true;
    }
    if (this.y <= 0 || this.y >= this.rangeY) {
      this.y = this.y <= 0 ? -this.y : 2 * this.rangeY - this.y;
      this.vy = -this.vy;
      hit.wallY = true;
    }
    if (hit.wallX || hit.wallY) {
      // how far each axis is from its wall at the moment the other one bounced
      const gapX = Math.min(this.x, this.rangeX - this.x);
      const gapY = Math.min(this.y, this.rangeY - this.y);
      const step = Math.hypot(this.vx, this.vy) * dt;
      if (this.sinceCorner > 1 && gapX <= CORNER_TOL + (hit.wallX ? step : 0) && gapY <= CORNER_TOL + (hit.wallY ? step : 0)
        && this.meetsCorner(hit)) {
        hit.corner = true;
        this.sinceCorner = 0;
      } else if (hit.wallX) {
        this.steer();
      }
    }
    return hit;
  }

  /** Both walls must be reached within the same hair's breadth of travel. */
  private meetsCorner(hit: Bounce): boolean {
    const tx = Math.min(this.x, this.rangeX - this.x) / Math.abs(this.vx);
    const ty = Math.min(this.y, this.rangeY - this.y) / Math.abs(this.vy);
    const apart = hit.wallX && hit.wallY ? Math.abs(tx - ty) : hit.wallX ? ty : tx;
    return apart * Math.max(Math.abs(this.vx), Math.abs(this.vy)) <= CORNER_TOL;
  }

  /** Called just after a side wall. */
  private steer(): void {
    const dirY = Math.sign(this.vy) || 1;
    if (this.clock < this.bentUntil) return;
    if (this.clock < this.aimAt) {
      this.vy = dirY * this.baseVy;
      return;
    }
    const vx = Math.abs(this.vx);
    const now = Math.min(this.x, this.rangeX - this.x);
    // distance travelled in y, measured from the wall it is moving away from
    const u = dirY > 0 ? this.y : this.rangeY - this.y;
    for (let k = 1; k <= 6; k++) {
      const t = (k * this.rangeX - now) / vx;
      const m = Math.round((u + this.baseVy * t) / this.rangeY);
      const vy = (m * this.rangeY - u) / t;
      if (vy > 0 && Math.abs(vy / this.baseVy - 1) <= BEND) {
        this.vy = dirY * vy;
        this.bentUntil = this.clock + t - 0.001;
        this.aimAt = this.clock + t + 60 + this.rng() * 70;
        return;
      }
    }
  }
}
