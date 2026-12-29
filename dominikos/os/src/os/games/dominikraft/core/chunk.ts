export const SIZE = 16, HEIGHT = 128, VOLUME = 32768, SEA = 62
export const index = (x: number, y: number, z: number) => y << 8 | (z & 15) << 4 | x & 15
export const key = (cx: number, cz: number) => cx + ',' + cz
export interface Reader {
  wall?:import('./wall').Wall
  get(x: number, y: number, z: number): number
  meta(x: number, y: number, z: number): number
}
export interface Vec3 { x: number; y: number; z: number }
export class Chunk {
  ids = new Uint8Array(VOLUME)
  meta = new Uint8Array(VOLUME)
  sky = new Uint8Array(VOLUME)
  light = new Uint8Array(VOLUME)
  direct = new Uint8Array(VOLUME)
  /** First cell above the highest solid block. */
  height = new Uint8Array(256)
  // west, east, north, south
  neighbors: (Chunk | undefined)[] = new Array(4)
  dirty = true
  modified = false
  readOnly = false
  constructor(readonly cx: number, readonly cz: number) {}
}
