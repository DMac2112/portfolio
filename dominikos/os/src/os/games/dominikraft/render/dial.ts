import { CLOCK_FRAMES, COMPASS_FRAMES } from '../art/icons'
import type { Bag } from '../core/inventory'
import { I } from '../core/items'

const TAU = Math.PI * 2
const wrap = (n: number, k: number) => ((n % k) + k) % k

/** Compass frame 0..15 for a player at (x, z) facing `yaw`: the needle points at `home`, turned against the look. */
export function compassFrame(x: number, z: number, yaw: number, home: { x: number; z: number }): number {
  const dx = home.x - x, dz = home.z - z
  if (dx * dx + dz * dz < .25) return 0
  // North is -z and yaw grows clockwise, as in direction().
  const turn = Math.atan2(dx, -dz) - yaw
  return wrap(Math.round(turn / TAU * COMPASS_FRAMES), COMPASS_FRAMES)
}

/** Clock frame 0..15 for a day value 0..1: noon is day .25 (frame 0), midnight .75 (frame 8). */
export function clockFrame(day: number): number {
  return wrap(Math.round((day - .25) * CLOCK_FRAMES), CLOCK_FRAMES)
}

/** The frame an item shows at a place, or -1 when it is no compass or clock (or the world has no start to point at). */
export function frameFor(id: number, x: number, z: number, yaw: number, home: { x: number; z: number } | undefined, day: number): number {
  if (id === I.clock) return clockFrame(day)
  return id === I.compass && home ? compassFrame(x, z, yaw, home) : -1
}

export const hasDial = (id: number) => id === I.compass || id === I.clock

/** Is a compass or clock in the hotbar or in the open bag? Without one no frame is ever worked out. */
export function wantsDial(v: { slots: readonly number[]; bag?: Bag }): boolean {
  if (v.slots.some(hasDial)) return true
  const b = v.bag
  return !!b && (b.cursor.id !== 0 && hasDial(b.cursor.id) || [b.pack, b.grid, b.chest ?? []].some(l => l.some(s => hasDial(s.id))))
}

/** The frames shown in the screen pictures. They change at most a few times a second and only tell listeners when they do. */
export class Dials {
  static readonly GAP = 250
  compass = -1
  clock = -1
  private at = -Infinity
  private listeners = new Set<() => void>()
  subscribe = (f: () => void) => { this.listeners.add(f); return () => { this.listeners.delete(f) } }
  frame = (id: number) => id === I.compass ? this.compass : id === I.clock ? this.clock : -1
  update(now: number, compass: number, clock: number) {
    if (compass === this.compass && clock === this.clock) return
    if (this.compass >= 0 && now - this.at < Dials.GAP) return
    this.compass = compass
    this.clock = clock
    this.at = now
    for (const f of this.listeners) f()
  }
  clear() {
    if (this.compass < 0 && this.clock < 0) return
    this.compass = this.clock = -1
    this.at = -Infinity
    for (const f of this.listeners) f()
  }
}
export const dials = new Dials()
