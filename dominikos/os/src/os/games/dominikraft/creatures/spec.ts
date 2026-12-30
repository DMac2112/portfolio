import { COAT_VARIANTS, type CreatureName } from '../art/skins'

export type LiveCreature = Exclude<CreatureName, 'player'>
export type CreatureRole = 'passive' | 'hostile'

export interface DropRule {
  item: string
  cooked?: string
  min: number
  max: number
  unshearedOnly?: boolean
  useCoatWool?: boolean
}

export interface CreatureSpec {
  kind: LiveCreature
  role: CreatureRole
  hp: number
  tameHp?: number
  damage: number
  width: number
  height: number
  babyScale: number
  eyeHeight: number
  walkSpeed: number
  runSpeed: number
  stepHeight: number
  climbs: boolean
  slowFall: boolean
  swimsByChoice: boolean
  burnsInSun: boolean
  peacefulInDay: boolean
  fleeCats: boolean
  foods: readonly string[]
  tameItems: readonly string[]
  milkable: boolean
  shearable: boolean
  laysEggs: boolean
  herdMin: number
  herdMax: number
  spawnWeight: number
  coats: readonly string[]
  coatWeights?: readonly number[]
  drops: readonly DropRule[]
}

export const DAY_KINDS: readonly LiveCreature[] = [
  'cow',
  'pig',
  'sheep',
  'chicken',
  'goat',
  'capybara',
  'cat',
  'dog',
] as const

export const DARK_KINDS: readonly LiveCreature[] = [
  'shambler',
  'bone_archer',
  'cave_spider',
  'fizzler',
] as const

export const LIVE_KINDS: readonly LiveCreature[] = [...DAY_KINDS, ...DARK_KINDS, 'villager'] as const

export const CREATURE_SPECS: Record<LiveCreature, CreatureSpec> = {
  cow: {
    kind: 'cow',
    role: 'passive',
    hp: 10,
    damage: 0,
    width: 0.85,
    height: 1.4,
    babyScale: 0.5,
    eyeHeight: 1.15,
    walkSpeed: 2.0,
    runSpeed: 3.6,
    stepHeight: 1,
    climbs: false,
    slowFall: false,
    swimsByChoice: false,
    burnsInSun: false,
    peacefulInDay: true,
    fleeCats: false,
    foods: ['wheat'],
    tameItems: [],
    milkable: true,
    shearable: false,
    laysEggs: false,
    herdMin: 2,
    herdMax: 4,
    spawnWeight: 18,
    coats: ['default'],
    drops: [
      { item: 'leather', min: 1, max: 2 },
      { item: 'beef', cooked: 'cooked_beef', min: 1, max: 3 },
    ],
  },
  pig: {
    kind: 'pig',
    role: 'passive',
    hp: 10,
    damage: 0,
    width: 0.8,
    height: 0.95,
    babyScale: 0.5,
    eyeHeight: 0.78,
    walkSpeed: 2.1,
    runSpeed: 3.7,
    stepHeight: 1,
    climbs: false,
    slowFall: false,
    swimsByChoice: false,
    burnsInSun: false,
    peacefulInDay: true,
    fleeCats: false,
    foods: ['apple', 'carrot', 'potato', 'beetroot'],
    tameItems: [],
    milkable: false,
    shearable: false,
    laysEggs: false,
    herdMin: 2,
    herdMax: 4,
    spawnWeight: 18,
    coats: ['default'],
    drops: [{ item: 'pork', cooked: 'cooked_pork', min: 1, max: 3 }],
  },
  sheep: {
    kind: 'sheep',
    role: 'passive',
    hp: 8,
    damage: 0,
    width: 0.85,
    height: 1.25,
    babyScale: 0.5,
    eyeHeight: 1.0,
    walkSpeed: 2.0,
    runSpeed: 3.5,
    stepHeight: 1,
    climbs: false,
    slowFall: false,
    swimsByChoice: false,
    burnsInSun: false,
    peacefulInDay: true,
    fleeCats: false,
    foods: ['wheat'],
    tameItems: [],
    milkable: false,
    shearable: true,
    laysEggs: false,
    herdMin: 2,
    herdMax: 4,
    spawnWeight: 20,
    coats: COAT_VARIANTS.sheep ?? ['white'],
    coatWeights: [55, 6, 6, 6, 6, 6, 5, 10, 0, 0, 0, 0, 0, 0, 0, 0], // dyed coats never spawn wild
    drops: [
      { item: 'mutton', cooked: 'cooked_mutton', min: 1, max: 2 },
      { item: 'white_wool', min: 1, max: 1, unshearedOnly: true, useCoatWool: true },
    ],
  },
  chicken: {
    kind: 'chicken',
    role: 'passive',
    hp: 4,
    damage: 0,
    width: 0.45,
    height: 0.8,
    babyScale: 0.5,
    eyeHeight: 0.65,
    walkSpeed: 2.2,
    runSpeed: 3.8,
    stepHeight: 1,
    climbs: false,
    slowFall: true,
    swimsByChoice: false,
    burnsInSun: false,
    peacefulInDay: true,
    fleeCats: false,
    foods: ['seeds', 'beetroot_seeds', 'pumpkin_seeds', 'melon_seeds'],
    tameItems: [],
    milkable: false,
    shearable: false,
    laysEggs: true,
    herdMin: 2,
    herdMax: 4,
    spawnWeight: 18,
    coats: COAT_VARIANTS.chicken ?? ['white'],
    drops: [
      { item: 'chicken', cooked: 'cooked_chicken', min: 1, max: 1 },
      { item: 'feather', min: 1, max: 2 },
    ],
  },
  goat: {
    kind: 'goat',
    role: 'passive',
    hp: 10,
    damage: 1,
    width: 0.8,
    height: 1.35,
    babyScale: 0.5,
    eyeHeight: 1.1,
    walkSpeed: 2.3,
    runSpeed: 5.2,
    stepHeight: 2,
    climbs: false,
    slowFall: false,
    swimsByChoice: false,
    burnsInSun: false,
    peacefulInDay: true,
    fleeCats: false,
    foods: ['wheat'],
    tameItems: [],
    milkable: true,
    shearable: false,
    laysEggs: false,
    herdMin: 2,
    herdMax: 3,
    spawnWeight: 12,
    coats: COAT_VARIANTS.goat ?? ['white'],
    drops: [{ item: 'mutton', cooked: 'cooked_mutton', min: 1, max: 2 }],
  },
  capybara: {
    kind: 'capybara',
    role: 'passive',
    hp: 12,
    damage: 0,
    width: 0.85,
    height: 1.1,
    babyScale: 0.5,
    eyeHeight: 0.88,
    walkSpeed: 1.65,
    runSpeed: 3.0,
    stepHeight: 1,
    climbs: false,
    slowFall: false,
    swimsByChoice: true,
    burnsInSun: false,
    peacefulInDay: true,
    fleeCats: false,
    foods: ['melon', 'melon_slice'],
    tameItems: [],
    milkable: false,
    shearable: false,
    laysEggs: false,
    herdMin: 2,
    herdMax: 3,
    spawnWeight: 10,
    coats: ['default'],
    drops: [{ item: 'leather', min: 1, max: 1 }],
  },
  cat: {
    kind: 'cat',
    role: 'passive',
    hp: 10,
    tameHp: 14,
    damage: 0,
    width: 0.55,
    height: 0.75,
    babyScale: 0.5,
    eyeHeight: 0.62,
    walkSpeed: 2.3,
    runSpeed: 4.4,
    stepHeight: 1,
    climbs: false,
    slowFall: false,
    swimsByChoice: false,
    burnsInSun: false,
    peacefulInDay: true,
    fleeCats: false,
    foods: ['chicken', 'cooked_chicken', 'silverfin', 'mudgill'],
    tameItems: ['chicken', 'cooked_chicken', 'silverfin', 'mudgill'],
    milkable: false,
    shearable: false,
    laysEggs: false,
    herdMin: 2,
    herdMax: 2,
    spawnWeight: 5,
    coats: COAT_VARIANTS.cat ?? ['tabby'],
    drops: [{ item: 'string', min: 1, max: 2 }],
  },
  dog: {
    kind: 'dog',
    role: 'passive',
    hp: 12,
    tameHp: 20,
    damage: 4,
    width: 0.6,
    height: 0.9,
    babyScale: 0.5,
    eyeHeight: 0.74,
    walkSpeed: 2.6,
    runSpeed: 4.8,
    stepHeight: 1,
    climbs: false,
    slowFall: false,
    swimsByChoice: false,
    burnsInSun: false,
    peacefulInDay: true,
    fleeCats: false,
    foods: ['bone', 'beef', 'pork', 'mutton', 'chicken', 'cooked_beef', 'cooked_pork', 'cooked_mutton', 'cooked_chicken'],
    tameItems: ['bone'],
    milkable: false,
    shearable: false,
    laysEggs: false,
    herdMin: 2,
    herdMax: 3,
    spawnWeight: 6,
    coats: COAT_VARIANTS.dog ?? ['wolf'],
    drops: [],
  },
  shambler: {
    kind: 'shambler',
    role: 'hostile',
    hp: 20,
    damage: 3,
    width: 0.6,
    height: 1.8,
    babyScale: 0.5,
    eyeHeight: 1.6,
    walkSpeed: 2.25,
    runSpeed: 2.5,
    stepHeight: 1,
    climbs: false,
    slowFall: false,
    swimsByChoice: false,
    burnsInSun: true,
    peacefulInDay: false,
    fleeCats: false,
    foods: [],
    tameItems: [],
    milkable: false,
    shearable: false,
    laysEggs: false,
    herdMin: 1,
    herdMax: 2,
    spawnWeight: 40,
    coats: ['default'],
    drops: [{ item: 'rotten_meat', min: 1, max: 2 }],
  },
  bone_archer: {
    kind: 'bone_archer',
    role: 'hostile',
    hp: 20,
    damage: 3,
    width: 0.6,
    height: 1.8,
    babyScale: 0.5,
    eyeHeight: 1.6,
    walkSpeed: 2.5,
    runSpeed: 2.9,
    stepHeight: 1,
    climbs: false,
    slowFall: false,
    swimsByChoice: false,
    burnsInSun: true,
    peacefulInDay: false,
    fleeCats: false,
    foods: [],
    tameItems: [],
    milkable: false,
    shearable: false,
    laysEggs: false,
    herdMin: 1,
    herdMax: 2,
    spawnWeight: 26,
    coats: ['default'],
    drops: [
      { item: 'bone', min: 1, max: 2 },
      { item: 'arrow', min: 1, max: 2 },
    ],
  },
  cave_spider: {
    kind: 'cave_spider',
    role: 'hostile',
    hp: 16,
    damage: 2,
    width: 0.85,
    height: 0.65,
    babyScale: 0.5,
    eyeHeight: 0.45,
    walkSpeed: 3.1,
    runSpeed: 3.9,
    stepHeight: 1,
    climbs: true,
    slowFall: false,
    swimsByChoice: false,
    burnsInSun: false,
    peacefulInDay: true,
    fleeCats: false,
    foods: [],
    tameItems: [],
    milkable: false,
    shearable: false,
    laysEggs: false,
    herdMin: 1,
    herdMax: 2,
    spawnWeight: 16,
    coats: ['default'],
    drops: [{ item: 'string', min: 1, max: 2 }],
  },
  fizzler: {
    kind: 'fizzler',
    role: 'hostile',
    hp: 20,
    damage: 0,
    width: 0.65,
    height: 1.35,
    babyScale: 0.5,
    eyeHeight: 1.05,
    walkSpeed: 2.4,
    runSpeed: 2.85,
    stepHeight: 1,
    climbs: false,
    slowFall: false,
    swimsByChoice: false,
    burnsInSun: false,
    peacefulInDay: false,
    fleeCats: true,
    foods: [],
    tameItems: [],
    milkable: false,
    shearable: false,
    laysEggs: false,
    herdMin: 1,
    herdMax: 1,
    spawnWeight: 18,
    coats: ['default'],
    drops: [{ item: 'gunpowder', min: 1, max: 2 }],
  },
  villager: {
    kind: 'villager',
    role: 'passive',
    hp: 20,
    damage: 0,
    width: 0.6,
    height: 1.8,
    babyScale: 0.5,
    eyeHeight: 1.6,
    walkSpeed: 2.1,
    runSpeed: 4.1,
    stepHeight: 1,
    climbs: false,
    slowFall: false,
    swimsByChoice: false,
    burnsInSun: false,
    peacefulInDay: true,
    fleeCats: false,
    foods: [],
    tameItems: [],
    milkable: false,
    shearable: false,
    laysEggs: false,
    herdMin: 0,
    herdMax: 0,
    spawnWeight: 0,
    coats: COAT_VARIANTS.villager ?? ['farmer', 'smith', 'librarian', 'shepherd'],
    drops: [],
  },
}

export function isLiveCreature(kind: string): kind is LiveCreature {
  return Object.prototype.hasOwnProperty.call(CREATURE_SPECS, kind)
}

export function pickWeighted<T>(items: readonly T[], weights: readonly number[], rng: () => number): T {
  let total = 0
  for (let i = 0; i < weights.length; i++) total += weights[i]
  let r = rng() * total
  for (let i = 0; i < items.length; i++) {
    r -= weights[i]
    if (r <= 0) return items[i]
  }
  return items[items.length - 1]
}

export function pickCoat(kind: LiveCreature, rng: () => number): string {
  const spec = CREATURE_SPECS[kind]
  if (spec.coats.length <= 1) return spec.coats[0] ?? 'default'
  if (spec.coatWeights) return pickWeighted(spec.coats, spec.coatWeights, rng)
  return spec.coats[Math.floor(rng() * spec.coats.length)]
}

export function pickDayKind(rng: () => number): LiveCreature {
  const weights = DAY_KINDS.map((k) => CREATURE_SPECS[k].spawnWeight)
  return pickWeighted(DAY_KINDS, weights, rng)
}

export function pickDarkKind(rng: () => number): LiveCreature {
  const weights = DARK_KINDS.map((k) => CREATURE_SPECS[k].spawnWeight)
  return pickWeighted(DARK_KINDS, weights, rng)
}
