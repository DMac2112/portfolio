// Pipes growing through a 3D grid. A cell holds at most one piece of pipe, ever.
export const DIRS: ReadonlyArray<readonly [number, number, number]> = [
  [1, 0, 0], [-1, 0, 0], [0, 1, 0], [0, -1, 0], [0, 0, 1], [0, 0, -1],
];

export interface PipeEvent {
  /** 0 = a new pipe appears, 1 = it grows one cell, 2 = it is stuck and ends */
  type: 0 | 1 | 2;
  pipe: number;
  color: number;
  /** cell the event starts from */
  x: number;
  y: number;
  z: number;
  /** direction of growth (type 1) */
  dir: number;
  /** growth changed direction, so a joint belongs at (x,y,z) */
  turned: boolean;
}

export interface PipesOptions {
  nx: number;
  ny: number;
  nz: number;
  maxPipes: number;
  colors: number;
  /** share of cells used before the run is over */
  fill: number;
  turnChance: number;
  rng: () => number;
}

interface Pipe {
  alive: boolean;
  x: number;
  y: number;
  z: number;
  dir: number;
  color: number;
}

export class PipesEngine {
  readonly cells: Uint8Array;
  used = 0;
  /** reused every tick: read `count` entries */
  readonly events: PipeEvent[];
  count = 0;
  private pipes: Pipe[];
  private colorCursor: number;
  private ticks = 0;
  private readonly free = new Int8Array(6);

  constructor(readonly o: PipesOptions) {
    this.cells = new Uint8Array(o.nx * o.ny * o.nz);
    this.pipes = Array.from({ length: o.maxPipes }, () => ({ alive: false, x: 0, y: 0, z: 0, dir: 0, color: 0 }));
    this.events = Array.from({ length: o.maxPipes }, () => ({
      type: 0 as const, pipe: 0, color: 0, x: 0, y: 0, z: 0, dir: 0, turned: false,
    }));
    this.colorCursor = Math.floor(o.rng() * o.colors);
  }

  get full(): boolean {
    return this.used >= this.cells.length * this.o.fill;
  }

  private isFree(x: number, y: number, z: number): boolean {
    const { nx, ny, nz } = this.o;
    return x >= 0 && y >= 0 && z >= 0 && x < nx && y < ny && z < nz && this.cells[x + nx * (y + ny * z)] === 0;
  }

  private take(x: number, y: number, z: number): void {
    this.cells[x + this.o.nx * (y + this.o.ny * z)] = 1;
    this.used++;
  }

  private emit(type: 0 | 1 | 2, i: number, p: Pipe, dir: number, turned: boolean): void {
    const e = this.events[this.count++];
    e.type = type;
    e.pipe = i;
    e.color = p.color;
    e.x = p.x;
    e.y = p.y;
    e.z = p.z;
    e.dir = dir;
    e.turned = turned;
  }

  /** One growth step for every pipe. New pipes join one at a time. */
  tick(): void {
    this.count = 0;
    const { nx, ny, nz, rng } = this.o;
    const open = Math.min(this.o.maxPipes, 1 + Math.floor(this.ticks++ / 14));
    for (let i = 0; i < open && !this.full; i++) {
      const p = this.pipes[i];
      if (!p.alive) {
        for (let tries = 0; tries < 24; tries++) {
          const x = Math.floor(rng() * nx), y = Math.floor(rng() * ny), z = Math.floor(rng() * nz);
          if (!this.isFree(x, y, z)) continue;
          p.alive = true;
          p.x = x;
          p.y = y;
          p.z = z;
          p.dir = -1;
          p.color = this.colorCursor++ % this.o.colors;
          this.take(x, y, z);
          this.emit(0, i, p, 0, false);
          break;
        }
        continue;
      }
      let n = 0;
      let straight = false;
      for (let d = 0; d < 6; d++) {
        const [dx, dy, dz] = DIRS[d];
        if (!this.isFree(p.x + dx, p.y + dy, p.z + dz)) continue;
        if (d === p.dir) straight = true;
        else this.free[n++] = d;
      }
      if (!straight && n === 0) {
        p.alive = false;
        this.emit(2, i, p, Math.max(0, p.dir), false);
        continue;
      }
      const d = straight && (n === 0 || rng() >= this.o.turnChance) ? p.dir : this.free[Math.floor(rng() * n)];
      this.emit(1, i, p, d, p.dir >= 0 && d !== p.dir);
      p.dir = d;
      p.x += DIRS[d][0];
      p.y += DIRS[d][1];
      p.z += DIRS[d][2];
      this.take(p.x, p.y, p.z);
    }
  }
}
