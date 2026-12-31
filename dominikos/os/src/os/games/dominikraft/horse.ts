import { SOLID } from './core/blocks'
import type { Vec3 } from './core/chunk'
import { move, type Body } from './core/physics'
import type { World } from './core/world'
import { wet } from './ride'

const STEP = 1 / 20

/** Whole numbers only, so the host and a friend hold exactly the same value. */
export const HORSE_IDS = 500_000_000
export const SPEED = [90, 110] as const // tenths of a block per second, saddled
export const JUMP = [20, 35] as const // tenths of a block, a full charge
export const HEALTH = [15, 30] as const
export const TAME_AT = 100
/** Temper a horse gains from food, and from each ride that ends with a throw. */
export const FEED: Record<string, number> = { apple: 20, wheat: 15, golden_carrot: 40 }
export const RIDE_TEMPER = 20
export const MAX_CHARGE = 20
export const STAY = 2400
/** A horse that threw its rider stands a moment, then goes. */
export const SHOCK = 100
export const GOLDEN_FOOD: readonly string[] = ['golden_carrot', 'golden_apple']
const SWIM = 2.5
const FLOAT = 0.8
const LIFT = 1

/** What one horse is, apart from where it stands. */
export interface HorseKind { spd: number; jmp: number; max: number; temper: number; tame: boolean; saddle: boolean }
/** The same, as a rider carries it: the jump held so far and the ticks since the last throw. */
export interface HorseRide extends HorseKind { charge: number; rode: number }
/** As kept with a creature in a world file. */
export interface SavedHorse { spd: number; jmp: number; max: number; temper: number; saddle: boolean; stay?: number }

const within = (v: unknown, r: readonly [number, number]) => typeof v === 'number' && Number.isInteger(v) && v >= r[0] && v <= r[1]
const pick = (rng: () => number, r: readonly [number, number]) => r[0] + Math.floor(rng() * (r[1] - r[0] + 1))
export const clampTo = (v: number, r: readonly [number, number]) => Math.max(r[0], Math.min(r[1], Math.round(v)))

/** A horse's own small differences. Anything missing or out of range is rolled again. */
export function rollHorse(rng: () => number, given?: Partial<SavedHorse>): Required<SavedHorse> {
  const spd = within(given?.spd, SPEED) ? given!.spd! : pick(rng, SPEED)
  const jmp = within(given?.jmp, JUMP) ? given!.jmp! : pick(rng, JUMP)
  const max = within(given?.max, HEALTH) ? given!.max! : pick(rng, HEALTH)
  const temper = within(given?.temper, [0, TAME_AT]) ? given!.temper! : Math.floor(rng() * 26)
  const stay = within(given?.stay, [0, STAY]) ? given!.stay! : 0
  return { spd, jmp, max, temper, saddle: given?.saddle === true, stay }
}
/** A foal: about the average of both parents, a little off. */
export function foalOf(a: Pick<HorseKind, 'spd' | 'jmp' | 'max'>, b: Pick<HorseKind, 'spd' | 'jmp' | 'max'>, rng: () => number): Pick<SavedHorse, 'spd' | 'jmp' | 'max'> {
  const mix = (x: number, y: number, d: number, r: readonly [number, number]) =>
    clampTo((x + y) / 2 + Math.floor(rng() * (2 * d + 1)) - d, r)
  return { spd: mix(a.spd, b.spd, 3, SPEED), jmp: mix(a.jmp, b.jmp, 2, JUMP), max: mix(a.max, b.max, 2, HEALTH) }
}
/** Strict check of a received or loaded ride. Returns nothing when it is not right. */
export function goodHorse(h: unknown): HorseRide | undefined {
  if (!h || typeof h !== 'object') return
  const o = h as Record<string, unknown>
  if (!within(o.spd, SPEED) || !within(o.jmp, JUMP) || !within(o.max, HEALTH) || !within(o.temper, [0, TAME_AT]) ||
    !within(o.charge, [0, MAX_CHARGE]) || !within(o.rode, [0, 255]) || typeof o.tame !== 'boolean' || typeof o.saddle !== 'boolean') return
  return { spd: o.spd as number, jmp: o.jmp as number, max: o.max as number, temper: o.temper as number,
    tame: o.tame, saddle: o.saddle, charge: o.charge as number, rode: o.rode as number }
}

/** Ticks an untamed horse lets somebody sit on it: longer as it gets used to riders. */
export const throwAt = (temper: number) => 40 + Math.floor(temper / 2)
/** One tick of a ride on a horse nobody has tamed. */
export function temper(h: HorseRide): 'throw' | 'tame' | undefined {
  if (h.tame || ++h.rode < throwAt(h.temper)) return
  h.rode = 0
  h.temper = Math.min(TAME_AT, h.temper + RIDE_TEMPER)
  if (h.temper < TAME_AT) return 'throw'
  h.tame = true
  return 'tame'
}
/** Hit points the horse loses in a fall: softer than a person's. */
export const fallHurt = (landed: number) => Math.max(0, Math.floor((landed - 4) / 2))

const launches = new Map<number, number>()
/** Upward speed that lifts a jump to `height` blocks, under the same gravity as walking. */
export function jumpSpeed(height: number) {
  const key = Math.round(height * 100)
  let v0 = launches.get(key)
  if (v0) return v0
  let lo = 0.1, hi = 1.5
  for (let i = 0; i < 40; i++) {
    const mid = (lo + hi) / 2
    let y = 0, v = mid
    while (v > 0) { y += v; v = (v - 0.08) * 0.98 }
    if (y < key / 100) lo = mid
    else hi = mid
  }
  launches.set(key, v0 = (lo + hi) / 2)
  return v0
}
/** How high the jump goes after `charge` ticks of holding: a tap is a person's jump. */
export const jumpHeight = (h: HorseKind, charge: number) => 1.25 + (h.jmp / 10 - 1.25) * Math.min(1, charge / MAX_CHARGE)

/** One 20 Hz step of a ridden horse. `wish` is the control, -1 to 1 each way. Without a saddle it cannot be steered. */
export function gallop(w: World, b: Body, v: Vec3, walk: { x: number; z: number }, h: HorseRide,
  c: { forward: number; right: number; jump: boolean; yaw: number }) {
  const sea = wet(w, b), steer = h.saddle
  const dx = steer ? Math.sin(c.yaw) * c.forward + Math.cos(c.yaw) * c.right : 0
  const dz = steer ? Math.sin(c.yaw) * c.right - Math.cos(c.yaw) * c.forward : 0
  const moving = Math.hypot(dx, dz) > 0.001
  const top = (sea ? SWIM : h.spd / 10) * STEP
  const blend = sea ? 0.2 : b.grounded ? (moving ? 0.59 : 0.9) : 0.18
  walk.x += (dx * top / Math.max(1, Math.hypot(dx, dz)) - walk.x) * blend
  walk.z += (dz * top / Math.max(1, Math.hypot(dx, dz)) - walk.z) * blend
  const m = Math.hypot(walk.x, walk.z)
  if (m > top) { walk.x *= top / m; walk.z *= top / m }
  else if (!moving && m < 2e-4) walk.x = walk.z = 0
  v.x = walk.x; v.z = walk.z
  if (!w.canApproach(Math.floor(b.x + Math.sign(v.x)), Math.floor(b.z))) v.x = 0
  if (!w.canApproach(Math.floor(b.x), Math.floor(b.z + Math.sign(v.z)))) v.z = 0
  if (!w.canApproach(Math.floor(b.x + Math.sign(v.x)), Math.floor(b.z + Math.sign(v.z)))) v.z = 0
  if (sea) {
    h.charge = 0
    const want = sea.top - FLOAT - b.y
    // A bank ahead that is one block up: climb out.
    const r = b.width / 2 + 0.15, len = Math.hypot(v.x, v.z) || 1
    const ax = Math.floor(b.x + v.x / len * r), az = Math.floor(b.z + v.z / len * r)
    const lip = moving && SOLID[w.get(ax, Math.floor(b.y + 0.5), az)] && !SOLID[w.get(ax, Math.floor(b.y + 1.5), az)]
    if (sea.meta & 8) v.y = -0.25
    else if (lip) v.y = 0.3
    else if (Math.abs(want) < 0.001) { b.y += want; v.y = 0 }
    else v.y = Math.max(-0.25, Math.min(0.25, want * 0.3))
  } else if (steer) {
    if (c.jump && b.grounded) h.charge = Math.min(MAX_CHARGE, h.charge + 1)
    else if (!c.jump && h.charge > 0) {
      if (b.grounded) v.y = jumpSpeed(jumpHeight(h, h.charge))
      h.charge = 0
    } else if (c.jump) h.charge = 0
  } else h.charge = 0
  const travel = move(w, b, v, false, LIFT)
  if (Math.abs(travel.y - v.y) > 1e-8) v.y = 0
  if (!sea) v.y = (v.y - 0.08) * 0.98
  return travel
}
