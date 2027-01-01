import { B, BLOCKS } from './blocks'
import { ITEMS } from './items'

export interface ExperienceState {
  level: number
  points: number
  /** Makes what the learning table offers; changes when an offer is taken. A u32. */
  seed: number
}

export const ORB_MAGNET_RANGE = 7
export const ORB_PICKUP_RANGE = 1.15
export const ORB_MERGE_RANGE = 1.6
export const ORB_MAX_AGE = 6000 // 5 minutes at 20 ticks/s

// Not Math.random: a test that fixes it would see its later draws move.
const freshSeed = () => globalThis.crypto?.getRandomValues(new Uint32Array(1))[0] ?? Date.now() >>> 0

export function initialExperience(saved?: Partial<ExperienceState>): ExperienceState {
  const level = Math.max(0, Math.floor(saved?.level ?? 0))
  const cap = xpForLevel(level)
  const points = Math.max(0, Math.min(cap - 1, Math.floor(saved?.points ?? 0)))
  const n = saved?.seed
  const seed = typeof n === 'number' && Number.isInteger(n) && n >= 0 && n <= 0xffffffff ? n : freshSeed()
  return { level, points, seed }
}

/** Points needed to advance from `level` to `level + 1`. */
export function xpForLevel(level: number): number {
  const l = Math.max(0, Math.floor(level))
  if (l <= 15) return 2 * l + 7
  if (l <= 30) return 5 * l - 38
  return 9 * l - 158
}

export function xpProgress(s: ExperienceState): number {
  const need = xpForLevel(s.level)
  return need > 0 ? Math.max(0, Math.min(1, s.points / need)) : 0
}

export function addXp(s: ExperienceState, amount: number): { leveledUp: boolean; level: number } {
  const add = Math.max(0, Math.floor(amount))
  if (!add) return { leveledUp: false, level: s.level }
  let leveledUp = false
  s.points += add
  while (s.points >= xpForLevel(s.level)) {
    s.points -= xpForLevel(s.level)
    s.level++
    leveledUp = true
  }
  return { leveledUp, level: s.level }
}

export function deathDropXp(level: number): number {
  return Math.min(100, Math.max(0, Math.floor(level) * 7))
}

/** Three visual orb tiers: 0 small, 1 medium, 2 large. */
export function orbSize(value: number): 0 | 1 | 2 {
  if (value <= 2) return 0
  if (value <= 6) return 1
  return 2
}

/** Split an XP drop into one or more orb values so large drops scatter cleanly. */
export function splitOrbs(total: number): number[] {
  let rem = Math.max(0, Math.floor(total))
  if (rem <= 0) return []
  if (rem <= 7) return [rem]
  const out: number[] = []
  const steps = [17, 11, 7, 5, 3, 2, 1]
  while (rem > 0) {
    for (const s of steps) {
      if (rem >= s) {
        out.push(s)
        rem -= s
        break
      }
    }
  }
  return out
}

function randInt(min: number, max: number, rng: () => number): number {
  return min + Math.floor(rng() * (max - min + 1))
}

/** XP from mining ores that drop a mineral directly (not raw ore blocks). */
export function oreXp(blockId: number, rng: () => number = Math.random): number {
  const b = BLOCKS[blockId]
  if (!b || !b.key.endsWith('_ore') || !b.drop || b.drop === b.key) return 0
  if (blockId === B.coal_ore) return randInt(0, 2, rng)
  if (blockId === B.diamond_ore) return randInt(3, 7, rng)
  return randInt(2, 5, rng)
}

const FURNACE_RATES: Record<string, number> = {
  iron_ingot: 0.7,
  gold_ingot: 1.0,
  diamond: 1.0,
  cooked_pork: 0.35,
  cooked_beef: 0.35,
  cooked_chicken: 0.35,
  cooked_mutton: 0.35,
  coal: 0.1,
  charcoal: 0.15,
  stone: 0.1,
  glass: 0.1,
  bricks: 0.3,
}

/** XP from taking finished items out of a furnace output slot. */
export function furnaceXp(itemId: number, count: number, rng: () => number = Math.random): number {
  const item = ITEMS[itemId]
  if (!item || count <= 0) return 0
  const rate = FURNACE_RATES[item.key] ?? 0.15
  const raw = rate * count
  const whole = Math.floor(raw)
  return whole + (rng() < raw - whole ? 1 : 0)
}

/** XP from creatures killed by the player. */
export function creatureXp(
  role: 'passive' | 'hostile',
  baby: boolean,
  rng: () => number = Math.random,
): number {
  if (baby) return 0
  return role === 'hostile' ? 5 : randInt(1, 3, rng)
}

/** XP from breeding two animals. */
export function breedXp(rng: () => number = Math.random): number {
  return randInt(1, 7, rng)
}
