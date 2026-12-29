import { terrain, type Biome } from './gen'
import { random } from './noise'

export type Precipitation = 'rain' | 'snow' | 'dry'

export interface WeatherState {
  active: boolean
  timer: number
  strength: number
  thunderTimer: number
  flash: number
}

// Clear for 2 to 4.5 in-game days (48k..108k ticks), rain for 5 to 10 minutes (6k..12k ticks).
export const CLEAR_MIN = 48000
export const CLEAR_MAX = 108000
export const RAIN_MIN = 6000
export const RAIN_MAX = 12000
const THUNDER_MIN = 300
const THUNDER_MAX = 900

export function initialWeather(seed: number, saved?: Partial<WeatherState>): WeatherState {
  const rng = random(seed ^ 0x57ea74)
  const base: WeatherState = {
    active: false,
    timer: CLEAR_MIN + Math.floor(rng() * (CLEAR_MAX - CLEAR_MIN)),
    strength: 0,
    thunderTimer: THUNDER_MIN + Math.floor(rng() * (THUNDER_MAX - THUNDER_MIN)),
    flash: 0,
  }
  if (!saved) return base
  return {
    active: Boolean(saved.active),
    timer: typeof saved.timer === 'number' && Number.isFinite(saved.timer) ? Math.max(0, Math.floor(saved.timer)) : base.timer,
    strength: typeof saved.strength === 'number' && Number.isFinite(saved.strength) ? Math.max(0, Math.min(1, saved.strength)) : (saved.active ? 1 : 0),
    thunderTimer: typeof saved.thunderTimer === 'number' && Number.isFinite(saved.thunderTimer) ? Math.max(0, Math.floor(saved.thunderTimer)) : base.thunderTimer,
    flash: typeof saved.flash === 'number' && Number.isFinite(saved.flash) ? Math.max(0, Math.min(1, saved.flash)) : 0,
  }
}

export function precipitationForBiome(biome: Biome, y: number): Precipitation {
  if (biome === 'desert' || biome === 'savanna') return 'dry'
  if (biome === 'spruce_forest' || (biome === 'mountains' && y > 88)) return 'snow'
  return 'rain'
}

export function precipitationAt(seed: number, x: number, z: number, y: number): Precipitation {
  const { biome } = terrain(seed, Math.floor(x), Math.floor(z))
  return precipitationForBiome(biome, y)
}

/** Advances weather by one 20 Hz tick. Returns true when a thunderclap fires. */
export function tickWeather(w: WeatherState, rng: () => number): boolean {
  if (w.flash > 0) w.flash = Math.max(0, w.flash - 0.12)
  if (--w.timer <= 0) {
    w.active = !w.active
    w.timer = w.active
      ? RAIN_MIN + Math.floor(rng() * (RAIN_MAX - RAIN_MIN))
      : CLEAR_MIN + Math.floor(rng() * (CLEAR_MAX - CLEAR_MIN))
    if (w.active) {
      w.thunderTimer = THUNDER_MIN + Math.floor(rng() * (THUNDER_MAX - THUNDER_MIN))
    }
  }
  const target = w.active ? 1 : 0
  if (w.strength < target) w.strength = Math.min(1, w.strength + 1 / 60)
  else if (w.strength > target) w.strength = Math.max(0, w.strength - 1 / 60)

  if (w.active && w.strength > 0.6) {
    if (--w.thunderTimer <= 0) {
      w.thunderTimer = THUNDER_MIN + Math.floor(rng() * (THUNDER_MAX - THUNDER_MIN))
      w.flash = 1
      return true
    }
  }
  return false
}
