// Procedural 3D box models and 16x16 pixel-art skins for every Dominikraft creature.
// Every box face is painted deterministically in code with expressive front features.

import {
  BYTES,
  Canvas16,
  PAL,
  SIZE,
  hash2,
  hashStr,
  shiftRgb,
  tileFbm,
  mixRgb,
  type RGB,
} from './pixel'

import { CREATURE_NAMES, COAT_VARIANTS, type CreatureName } from './names'
export { CREATURE_NAMES, COAT_VARIANTS, type CreatureName }

export type BoxFace = 'front' | 'back' | 'left' | 'right' | 'top' | 'bottom'

export const BOX_FACES: readonly BoxFace[] = ['front', 'back', 'left', 'right', 'top', 'bottom']

export interface ModelBox {
  name: string
  x: number
  y: number
  z: number
  w: number
  h: number
  d: number
  pivot: [number, number, number]
  tile: string
}

function box(
  creature: CreatureName,
  name: string,
  x: number,
  y: number,
  z: number,
  w: number,
  h: number,
  d: number,
  pivot: [number, number, number],
): ModelBox {
  return { name, x, y, z, w, h, d, pivot, tile: `${creature}:${name}` }
}

function quadLegs(
  creature: CreatureName,
  xOff: number,
  zFront: number,
  zBack: number,
  w: number,
  h: number,
  d: number,
): ModelBox[] {
  const cx = xOff + w * 0.5
  const czF = zFront + d * 0.5
  const czB = zBack + d * 0.5
  return [
    box(creature, 'leg_fr', -xOff - w, 0, zFront, w, h, d, [-cx, h, czF]),
    box(creature, 'leg_fl', xOff, 0, zFront, w, h, d, [cx, h, czF]),
    box(creature, 'leg_br', -xOff - w, 0, zBack, w, h, d, [-cx, h, czB]),
    box(creature, 'leg_bl', xOff, 0, zBack, w, h, d, [cx, h, czB]),
  ]
}

function spiderLegs(): ModelBox[] {
  const zRows = [2, -0.5, -3, -5.5]
  const out: ModelBox[] = []
  for (let i = 0; i < 4; i++) {
    const z = zRows[i]
    out.push(box('cave_spider', `leg_r${i}`, -12.5, 1, z, 10, 2, 2, [-2.5, 3, z + 1]))
    out.push(box('cave_spider', `leg_l${i}`, 2.5, 1, z, 10, 2, 2, [2.5, 3, z + 1]))
  }
  return out
}

// Neck and head of the horse lean forward and down by a fixed angle (render/creatures.ts); these are their joints.
export const HORSE_NECK_PIVOT: [number, number, number] = [0, 22, 10.5]
export const HORSE_HEAD_PIVOT: [number, number, number] = [0, 32, 17]
// A seated player: leg_r and leg_l give way to thighs (forward) and shins (down). Shown only while seated.
export const SEAT_LEGS: ModelBox[] = [
  box('player', 'thigh_r', -4, 5, -2, 4, 5, 4, [-2, 10, 0]),
  box('player', 'thigh_l', 0, 5, -2, 4, 5, 4, [2, 10, 0]),
  box('player', 'shin_r', -4, 0, -2, 4, 5, 4, [-2, 5, 0]),
  box('player', 'shin_l', 0, 0, -2, 4, 5, 4, [2, 5, 0]),
]

/** Iron tub on four wheels, 1 unit = 1/16 block. render/creatures.ts lifts its floor to the rim to keep water out. */
function cartBoxes(k: 'cart' | 'chest_cart'): ModelBox[] {
  const z: [number, number, number] = [0, 0, 0], b = (n: string, x: number, y: number, zz: number, w: number, h: number, d: number) => box(k, n, x, y, zz, w, h, d, z)
  return [
    b('floor', -7.75, 3, -8, 15.5, 2, 16),
    b('side_r', -7.75, 5, -8, 1.5, 6, 16), b('side_l', 6.25, 5, -8, 1.5, 6, 16),
    b('stern', -6.25, 5, -8, 12.5, 6, 1.5), b('bow', -6.25, 5, 6.5, 12.5, 6, 1.5),
    b('wheel_br', -8, 0, -6, 2, 4, 4), b('wheel_bl', 6, 0, -6, 2, 4, 4),
    b('wheel_fr', -8, 0, 2, 2, 4, 4), b('wheel_fl', 6, 0, 2, 2, 4, 4),
    ...(k === 'chest_cart' ? [b('chest', -5, 5, -4, 10, 5, 8)] : []),
  ]
}

export const CREATURE_MODELS: Record<CreatureName, readonly ModelBox[]> = {
  player: [
    box('player', 'leg_r', -4, 0, -2, 4, 10, 4, [-2, 10, 0]),
    box('player', 'leg_l', 0, 0, -2, 4, 10, 4, [2, 10, 0]),
    box('player', 'body', -4, 10, -2, 8, 11, 4, [0, 10, 0]),
    box('player', 'arm_r', -8, 10, -2, 4, 11, 4, [-6, 20, 0]),
    box('player', 'arm_l', 4, 10, -2, 4, 11, 4, [6, 20, 0]),
    box('player', 'head', -4, 21, -4, 8, 8, 8, [0, 21, 0]),
    ...SEAT_LEGS,
  ],
  cow: [
    ...quadLegs('cow', 1, 3, -7, 4, 10, 4),
    box('cow', 'body', -6, 10, -8, 12, 10, 16, [0, 15, 0]),
    box('cow', 'head', -4, 14, 8, 8, 8, 6, [0, 18, 8]),
    box('cow', 'horn_r', -6, 20, 10, 2, 3, 2, [0, 18, 8]),
    box('cow', 'horn_l', 4, 20, 10, 2, 3, 2, [0, 18, 8]),
  ],
  pig: [
    ...quadLegs('pig', 1, 2, -6, 4, 6, 4),
    box('pig', 'body', -5, 6, -7, 10, 8, 14, [0, 10, 0]),
    box('pig', 'head', -4, 8, 6, 8, 8, 8, [0, 12, 7]),
    box('pig', 'snout', -2, 9, 14, 4, 3, 2, [0, 12, 7]),
  ],
  sheep: [
    ...quadLegs('sheep', 1, 3, -7, 4, 8, 4),
    box('sheep', 'body', -6, 8, -8, 12, 10, 16, [0, 13, 0]),
    box('sheep', 'head', -3.5, 12, 7, 7, 7, 8, [0, 15, 8]),
  ],
  chicken: [
    box('chicken', 'leg_r', -3, 0, -1, 2, 4, 2, [-2, 4, 0]),
    box('chicken', 'leg_l', 1, 0, -1, 2, 4, 2, [2, 4, 0]),
    box('chicken', 'body', -3, 4, -4, 6, 6, 8, [0, 7, 0]),
    box('chicken', 'wing_r', -4, 5, -3, 1, 4, 6, [-3, 9, 0]),
    box('chicken', 'wing_l', 3, 5, -3, 1, 4, 6, [3, 9, 0]),
    box('chicken', 'head', -2, 8, 2, 4, 6, 4, [0, 9, 4]),
    box('chicken', 'comb', -1, 14, 2, 2, 2, 3, [0, 9, 4]),
    box('chicken', 'beak', -2, 10, 6, 4, 2, 2, [0, 9, 4]),
    box('chicken', 'wattle', -1, 8, 6, 2, 2, 2, [0, 9, 4]),
  ],
  goat: [
    ...quadLegs('goat', 1, 3, -7, 3, 8, 3),
    box('goat', 'body', -4.5, 8, -8, 9, 9, 15, [0, 12.5, 0]),
    box('goat', 'scarf', -5, 14, 5, 10, 3, 4, [0, 15.5, 7]),
    box('goat', 'scarf_tail', 2, 9, 8, 3, 6, 2, [3.5, 15, 9]),
    box('goat', 'head', -3, 15, 6, 6, 7, 9, [0, 17, 8]),
    box('goat', 'horn_r', -3, 22, 6, 2, 5, 2, [0, 17, 8]),
    box('goat', 'horn_l', 1, 22, 6, 2, 5, 2, [0, 17, 8]),
    box('goat', 'beard', -1, 12, 12, 2, 3, 2, [0, 17, 8]),
  ],
  capybara: [
    ...quadLegs('capybara', 2, 3, -7, 3, 5, 3),
    box('capybara', 'body', -5.5, 5, -8, 11, 9, 16, [0, 9.5, 0]),
    box('capybara', 'head', -4, 10, 6, 8, 7, 9, [0, 13, 8]),
    box('capybara', 'ear_r', -4.5, 16, 7, 2, 2, 2, [0, 13, 8]),
    box('capybara', 'ear_l', 2.5, 16, 7, 2, 2, 2, [0, 13, 8]),
    box('capybara', 'mandarin', -2, 17, 8, 4, 3, 4, [0, 13, 8]),
    box('capybara', 'mandarin_leaf', -1, 20, 9, 2, 2, 1, [0, 13, 8]),
  ],
  cat: [
    ...quadLegs('cat', 1, 3, -5, 2, 6, 2),
    box('cat', 'body', -3, 6, -6, 6, 6, 12, [0, 9, 0]),
    box('cat', 'head', -3, 9, 5, 6, 5, 6, [0, 11, 6]),
    box('cat', 'ear_r', -3, 14, 6, 2, 2, 2, [0, 11, 6]),
    box('cat', 'ear_l', 1, 14, 6, 2, 2, 2, [0, 11, 6]),
    box('cat', 'tail', -1, 10, -16, 2, 2, 10, [0, 11, -6]),
  ],
  dog: [
    ...quadLegs('dog', 1, 3, -6, 2, 7, 2),
    box('dog', 'body', -3.5, 7, -7, 7, 7, 13, [0, 10.5, 0]),
    box('dog', 'collar', -3.5, 10, 5, 7, 2, 2, [0, 11, 6]),
    box('dog', 'head', -3.5, 10, 6, 7, 6, 7, [0, 13, 7]),
    box('dog', 'snout', -2, 10, 13, 4, 3, 3, [0, 13, 7]),
    box('dog', 'ear_r', -4, 14, 7, 2, 3, 2, [0, 13, 7]),
    box('dog', 'ear_l', 2, 14, 7, 2, 3, 2, [0, 13, 7]),
    box('dog', 'tail', -1, 11, -15, 2, 2, 8, [0, 12, -7]),
  ],
  shambler: [
    box('shambler', 'leg_r', -4, 0, -2, 4, 10, 4, [-2, 10, 0]),
    box('shambler', 'leg_l', 0, 0, -2, 4, 10, 4, [2, 10, 0]),
    box('shambler', 'body', -4, 10, -2, 8, 11, 4, [0, 10, 0]),
    box('shambler', 'arm_r', -8, 10, -2, 4, 11, 4, [-6, 20, 0]),
    box('shambler', 'arm_l', 4, 10, -2, 4, 11, 4, [6, 20, 0]),
    box('shambler', 'head', -4, 21, -4, 8, 8, 8, [0, 21, 0]),
  ],
  bone_archer: [
    box('bone_archer', 'leg_r', -3, 0, -1, 2, 10, 2, [-2, 10, 0]),
    box('bone_archer', 'leg_l', 1, 0, -1, 2, 10, 2, [2, 10, 0]),
    box('bone_archer', 'body', -3, 10, -2, 6, 11, 4, [0, 10, 0]),
    box('bone_archer', 'arm_r', -5, 10, -1, 2, 11, 2, [-4, 20, 0]),
    box('bone_archer', 'arm_l', 3, 10, -1, 2, 11, 2, [4, 20, 0]),
    box('bone_archer', 'head', -4, 21, -4, 8, 8, 8, [0, 21, 0]),
  ],
  cave_spider: [
    box('cave_spider', 'thorax', -2.5, 2, -2, 5, 4, 5, [0, 4, 0]),
    box('cave_spider', 'head', -3, 2, 3, 6, 5, 6, [0, 4, 3]),
    box('cave_spider', 'abdomen', -4.5, 2, -12, 9, 7, 10, [0, 5, -2]),
    ...spiderLegs(),
  ],
  fizzler: [
    ...quadLegs('fizzler', 2, 2, -5, 3, 5, 3),
    box('fizzler', 'body', -5, 5, -5, 10, 13, 10, [0, 11, 0]),
    box('fizzler', 'fuse', -1, 18, -1, 2, 4, 2, [0, 18, 0]),
  ],
  cart: cartBoxes('cart'),
  chest_cart: cartBoxes('chest_cart'),
  boat: [
    box('boat', 'floor', -7, 0, -11, 14, 2, 22, [0, 0, 0]),
    box('boat', 'side_r', -7, 2, -11, 2, 4, 22, [0, 0, 0]),
    box('boat', 'side_l', 5, 2, -11, 2, 4, 22, [0, 0, 0]),
    box('boat', 'stern', -5, 2, -11, 10, 4, 2, [0, 0, 0]),
    box('boat', 'bow', -5, 2, 9, 10, 4, 2, [0, 0, 0]),
    box('boat', 'prow', -3, 1, 11, 6, 5, 2, [0, 0, 0]),
    box('boat', 'seat', -5, 3, -2, 10, 1, 4, [0, 0, 0]),
  ],
  horse: [
    ...quadLegs('horse', 2, 6.5, -9.5, 3, 14, 3),
    box('horse', 'body', -5, 14, -11, 10, 10, 22, [0, 19, 0]),
    box('horse', 'neck', -2, 22, 8, 4, 12, 5, HORSE_NECK_PIVOT),
    box('horse', 'mane', -1, 22.5, 6, 2, 12.5, 3, HORSE_NECK_PIVOT),
    box('horse', 'head', -2.5, 28, 14.5, 5, 5, 9, HORSE_HEAD_PIVOT),
    box('horse', 'ear_r', -2.5, 33, 15, 1.5, 3, 1.5, HORSE_HEAD_PIVOT),
    box('horse', 'ear_l', 1, 33, 15, 1.5, 3, 1.5, HORSE_HEAD_PIVOT),
    box('horse', 'tail', -1.5, 13, -14.5, 3, 11, 3, [0, 24, -12.5]),
    box('horse', 'saddle', -5.5, 24, -4, 11, 1.5, 8, [0, 24, 0]),
    box('horse', 'cantle', -3.5, 25.5, -5, 7, 1.5, 1.5, [0, 24, 0]),
    box('horse', 'pommel', -1.5, 25.5, 3, 3, 1.5, 1.5, [0, 24, 0]),
    box('horse', 'stirrup_r', -6.5, 15, -1, 1, 8.5, 2, [0, 24, 0]),
    box('horse', 'stirrup_l', 5.5, 15, -1, 1, 8.5, 2, [0, 24, 0]),
  ],
  villager: [
    box('villager', 'leg_r', -4, 0, -2, 4, 10, 4, [-2, 10, 0]),
    box('villager', 'leg_l', 0, 0, -2, 4, 10, 4, [2, 10, 0]),
    box('villager', 'body', -4, 10, -2, 8, 11, 4, [0, 10, 0]),
    box('villager', 'arm_r', -8, 10, -2, 4, 10, 4, [-6, 20, 0]),
    box('villager', 'arm_l', 4, 10, -2, 4, 10, 4, [6, 20, 0]),
    box('villager', 'head', -4, 21, -4, 8, 8, 8, [0, 21, 0]),
    box('villager', 'hat', -5, 28, -5, 10, 3, 10, [0, 21, 0]),
  ],
}

const MODEL_PARTS: Record<CreatureName, Set<string>> = Object.fromEntries(
  CREATURE_NAMES.map((name) => [name, new Set(CREATURE_MODELS[name].map((b) => b.name))]),
) as Record<CreatureName, Set<string>>

function parseCreature(creature: string): { base: CreatureName; inlineVariant?: string } {
  const colon = creature.indexOf(':')
  const rawBase = colon >= 0 ? creature.slice(0, colon) : creature
  const inlineVariant = colon >= 0 ? creature.slice(colon + 1) : undefined
  if (!Object.prototype.hasOwnProperty.call(CREATURE_MODELS, rawBase)) {
    throw new Error(`Unknown creature: ${creature}`)
  }
  return { base: rawBase as CreatureName, inlineVariant }
}

export function getModel(creature: string): readonly ModelBox[] {
  const { base } = parseCreature(creature)
  return CREATURE_MODELS[base]
}

// ---------------------------------------------------------------------------
// Shared Pixel-Art Helpers
// ---------------------------------------------------------------------------

function shadeFace(c: Canvas16, face: BoxFace, seed: number, noiseStrength = 8): void {
  if (noiseStrength > 0) c.softNoise(seed, noiseStrength)
  if (face === 'top') {
    c.bevel(0, 0, SIZE, SIZE, 14, -8)
  } else if (face === 'bottom') {
    for (let y = 0; y < SIZE; y++) {
      for (let x = 0; x < SIZE; x++) c.shade(x, y, -18)
    }
  } else {
    c.bevel(0, 0, SIZE, SIZE, 10, -14)
  }
}

function paintFur(c: Canvas16, base: RGB, dark: RGB, light: RGB, seed: number, vertical = true): void {
  c.fill(base)
  for (let y = 0; y < SIZE; y++) {
    for (let x = 0; x < SIZE; x++) {
      const n = tileFbm(x, y, seed, 4, 8)
      const strand = vertical
        ? ((x * 3 + (y >> 1)) % 5 === 0 ? 0.14 : (x * 5 + y) % 7 === 0 ? -0.14 : 0)
        : ((y * 3 + (x >> 1)) % 5 === 0 ? 0.14 : -0.08)
      const v = n * 0.6 + strand
      if (v > 0.24) c.set(x, y, light)
      else if (v < -0.22) c.set(x, y, dark)
    }
  }
}

function paintWool(c: Canvas16, ramp: readonly [RGB, RGB, RGB], face: BoxFace, seed: number): void {
  c.fill(ramp[1])
  for (let y = 0; y < SIZE; y++) {
    for (let x = 0; x < SIZE; x++) {
      const n = tileFbm(x, y, seed, 4, 8)
      const curl = ((x + y * 2) % 4 === 0 && n > 0.05) || ((x * 2 - y + 16) % 5 === 0 && n > 0.25)
      if (curl || n > 0.32) c.set(x, y, ramp[2])
      else if (n < -0.25) c.set(x, y, ramp[0])
    }
  }
  shadeFace(c, face, seed + 17, 5)
}

function paintEyes(
  c: Canvas16,
  y: number,
  xLeft: number,
  xRight: number,
  iris: RGB,
  glint: RGB,
  sclera?: RGB,
  w = 2,
  h = 2,
): void {
  for (const ex of [xLeft, xRight]) {
    if (sclera) {
      c.rect(ex, y, w + 1, h, sclera)
      const pupilX = ex < SIZE / 2 ? ex + 1 : ex
      c.rect(pupilX, y, w, h, iris)
      c.set(pupilX, y, glint)
    } else {
      c.rect(ex, y, w, h, iris)
      c.set(ex, y, glint)
    }
  }
}

function paintPatches(
  c: Canvas16,
  patchColor: RGB,
  seed: number,
  threshold = 0.14,
  scale = 3,
): void {
  for (let y = 0; y < SIZE; y++) {
    for (let x = 0; x < SIZE; x++) {
      if (tileFbm(x, y, seed, scale, scale * 2) > threshold) {
        c.set(x, y, patchColor)
      }
    }
  }
}

function paintStripes(c: Canvas16, stripeColor: RGB, seed: number, step = 4): void {
  for (let y = 0; y < SIZE; y++) {
    for (let x = 0; x < SIZE; x++) {
      const wobble = Math.round(tileFbm(x, y, seed, 2, 4) * 1.2)
      if ((y + wobble + 16) % step === 0 && (x + y) % 5 !== 0) {
        c.set(x, y, stripeColor)
      }
    }
  }
}

function paintQuadLeg(
  c: Canvas16,
  face: BoxFace,
  upper: RGB,
  lower: RGB,
  splitY: number,
  seed: number,
  cuff?: RGB,
): void {
  if (face === 'top') {
    c.fill(upper)
    shadeFace(c, face, seed, 7)
    return
  }
  if (face === 'bottom') {
    c.fill(lower)
    c.rect(3, 3, 10, 10, shiftRgb(lower, -16))
    shadeFace(c, face, seed, 4)
    return
  }
  c.fill(upper)
  if (cuff) c.rect(0, 0, SIZE, 5, cuff)
  c.rect(0, splitY, SIZE, SIZE - splitY, lower)
  c.hline(0, splitY, SIZE, shiftRgb(lower, 12))
  c.vline(7, splitY + 1, SIZE - splitY - 1, shiftRgb(lower, -18))
  shadeFace(c, face, seed, 7)
}

function resolveVariant(creature: CreatureName, variant?: string): string {
  const list = COAT_VARIANTS[creature]
  if (!list || list.length === 0) return 'default'
  if (variant && list.includes(variant)) return variant
  return list[0]
}

// ---------------------------------------------------------------------------
// Creature Painters
// ---------------------------------------------------------------------------

function paintPlayer(c: Canvas16, part: string, face: BoxFace, _variant: string, seed: number): void {
  const hair: RGB = [104, 66, 38]
  const hairDark: RGB = [76, 46, 26]
  const hairHi: RGB = [132, 86, 52]
  const skin: RGB = [232, 186, 150]
  const skinShade: RGB = [206, 154, 118]
  const shirt: RGB = [238, 240, 245]
  const shirtShade: RGB = [214, 218, 228]
  const denim: RGB = [56, 88, 138]
  const denimDark: RGB = [40, 64, 106]
  const shoe: RGB = [44, 46, 54]
  const shoeTrim: RGB = [222, 226, 234]

  if (part.startsWith('thigh_') || part.startsWith('shin_')) {
    // The seated leg is the standing leg cut in two: upper half to the thigh, lower half to the shin.
    const thigh = part.startsWith('thigh_')
    const leg = new Canvas16()
    const capped = face === 'top' || face === 'bottom'
    paintPlayer(leg, 'leg_r', capped && (thigh || face === 'top') ? 'top' : face, _variant, seed)
    for (let y = 0; y < SIZE; y++) {
      const src = capped ? y : (thigh ? 0 : 8) + (y >> 1)
      for (let x = 0; x < SIZE; x++) {
        const o = (src * SIZE + x) * 4
        c.set(x, y, [leg.data[o], leg.data[o + 1], leg.data[o + 2]])
      }
    }
    return
  }

  if (part === 'head') {
    if (face === 'top') {
      c.fill(hair)
      for (let x = 0; x < SIZE; x += 3) c.vline(x, 0, SIZE, hairHi)
      c.rect(2, 6, 12, 2, hairDark)
      shadeFace(c, face, seed, 8)
      return
    }
    if (face === 'back') {
      c.fill(hair)
      c.rect(0, 12, SIZE, 4, hairDark)
      for (let x = 1; x < SIZE; x += 3) c.vline(x, 0, 12, hairHi)
      shadeFace(c, face, seed, 8)
      return
    }
    if (face === 'bottom') {
      c.fill(skinShade)
      c.rect(4, 4, 8, 8, skin)
      shadeFace(c, face, seed, 5)
      return
    }
    if (face === 'left' || face === 'right') {
      c.fill(hair)
      const faceFront = face === 'left' ? 0 : 7
      c.rect(faceFront, 5, 9, 11, skin)
      c.rect(face === 'left' ? 0 : 12, 3, 4, 3, hairDark)
      // Sideburn & ear peek
      const earX = face === 'left' ? 7 : 6
      c.rect(earX, 8, 3, 4, skinShade)
      c.rect(earX + 1, 9, 1, 2, skin)
      shadeFace(c, face, seed, 6)
      return
    }
    // front: warm face, side-swept brown fringe, friendly dark eyes & warm smile
    c.fill(skin)
    c.rect(0, 0, SIZE, 4, hair)
    c.rect(0, 4, 11, 2, hair)
    c.rect(0, 6, 5, 1, hairDark)
    c.rect(12, 1, 3, 2, hairHi)
    c.rect(13, 4, 3, 2, hairDark)
    // Eyebrows
    c.hline(3, 6, 3, hairDark)
    c.hline(10, 6, 3, hairDark)
    // Friendly dark eyes with white sclera & bright sparkle
    c.rect(3, 7, 3, 2, [246, 246, 248])
    c.rect(10, 7, 3, 2, [246, 246, 248])
    c.rect(4, 7, 2, 2, [58, 38, 26])
    c.rect(10, 7, 2, 2, [58, 38, 26])
    c.set(4, 7, [255, 255, 255])
    c.set(10, 7, [255, 255, 255])
    // Nose & rosy cheeks + warm smile
    c.rect(7, 9, 2, 2, skinShade)
    c.rect(2, 10, 2, 1, [236, 152, 140])
    c.rect(12, 10, 2, 1, [236, 152, 140])
    c.hline(5, 13, 6, [154, 86, 72])
    c.set(4, 12, [176, 104, 88])
    c.set(11, 12, [176, 104, 88])
    shadeFace(c, face, seed, 4)
    return
  }

  if (part === 'body') {
    c.fill(shirt)
    if (face === 'front') {
      c.rect(4, 0, 8, 2, skin)
      c.rect(5, 2, 6, 1, skinShade)
      c.hline(3, 2, 10, [196, 202, 214])
      c.set(3, 1, [196, 202, 214])
      c.set(12, 1, [196, 202, 214])
      c.vline(2, 3, 11, shirtShade)
      c.vline(13, 3, 11, shirtShade)
      c.hline(0, 14, SIZE, shirtShade)
    } else if (face === 'back') {
      c.rect(4, 0, 8, 2, shirtShade)
      c.hline(0, 14, SIZE, shirtShade)
    } else if (face === 'top') {
      c.rect(5, 4, 6, 8, skin)
    } else {
      c.hline(0, 14, SIZE, shirtShade)
    }
    shadeFace(c, face, seed, 4)
    return
  }

  if (part === 'arm_l' || part === 'arm_r') {
    if (face === 'top') {
      c.fill(shirt)
      shadeFace(c, face, seed, 5)
      return
    }
    if (face === 'bottom') {
      c.fill(skin)
      c.rect(4, 4, 8, 8, skinShade)
      shadeFace(c, face, seed, 5)
      return
    }
    c.fill(skin)
    c.rect(0, 0, SIZE, 6, shirt)
    c.hline(0, 5, SIZE, shirtShade)
    c.hline(0, 14, SIZE, skinShade)
    shadeFace(c, face, seed, 5)
    return
  }

  // leg_l / leg_r: classic mid-blue denim jeans + dark charcoal sneakers
  if (face === 'top') {
    c.fill(denim)
    shadeFace(c, face, seed, 6)
    return
  }
  if (face === 'bottom') {
    c.fill([30, 32, 38])
    c.hline(2, 4, 12, [64, 66, 76])
    c.hline(2, 11, 12, [64, 66, 76])
    shadeFace(c, face, seed, 4)
    return
  }
  c.fill(denim)
  c.vline(2, 0, 12, denimDark)
  c.vline(13, 0, 12, denimDark)
  c.rect(4, 4, 8, 3, [74, 110, 164])
  c.hline(0, 11, SIZE, denimDark)
  c.rect(0, 12, SIZE, 4, shoe)
  if (face === 'front') {
    c.rect(4, 12, 8, 2, shoeTrim)
  }
  c.hline(0, 15, SIZE, shoeTrim)
  shadeFace(c, face, seed, 5)
}

function paintCow(c: Canvas16, part: string, face: BoxFace, _variant: string, seed: number): void {
  const brown: RGB = [96, 60, 38]
  const cream: RGB = [242, 236, 224]
  const muzzle: RGB = [232, 164, 170]
  const hoof: RGB = [46, 42, 40]

  if (part === 'horn_l' || part === 'horn_r') {
    c.fill([216, 206, 182])
    c.rect(0, 0, SIZE, 5, [238, 230, 210])
    c.rect(0, 11, SIZE, 5, [172, 160, 136])
    shadeFace(c, face, seed, 5)
    return
  }

  if (part.startsWith('leg_')) {
    paintQuadLeg(c, face, brown, hoof, 13, seed)
    if (face !== 'bottom' && face !== 'top') {
      c.rect(3, 5, 7, 5, cream)
      shadeFace(c, face, seed + 3, 5)
    }
    return
  }

  if (part === 'body') {
    c.fill(brown)
    paintPatches(c, cream, seed + (face === 'front' ? 1 : face === 'left' ? 2 : 3), 0.12, 3)
    if (face === 'bottom') {
      c.rect(4, 4, 8, 8, muzzle)
    }
    shadeFace(c, face, seed, 7)
    return
  }

  // head
  c.fill(brown)
  if (face === 'front') {
    c.rect(5, 1, 6, 7, cream)
    c.rect(6, 0, 4, 2, cream)
    // Wide friendly eyes safely inset inside the head
    paintEyes(c, 5, 2, 11, [34, 26, 24], [250, 250, 252], [244, 240, 236], 2, 2)
    // Wide pink muzzle + nostrils
    c.rect(2, 9, 12, 7, muzzle)
    c.hline(3, 9, 10, [244, 188, 192])
    c.rect(4, 11, 2, 3, [128, 66, 72])
    c.rect(10, 11, 2, 3, [128, 66, 72])
    c.hline(5, 14, 6, [186, 116, 124])
  } else {
    paintPatches(c, cream, seed + 11, 0.25, 3)
    if (face === 'left' || face === 'right') {
      const earX = face === 'left' ? 9 : 2
      c.rect(earX, 3, 5, 3, shiftRgb(brown, -16))
      c.rect(earX + 1, 4, 3, 1, muzzle)
    }
  }
  shadeFace(c, face, seed, 6)
}

function paintPig(c: Canvas16, part: string, face: BoxFace, _variant: string, seed: number): void {
  const pink: RGB = [238, 164, 174]
  const pinkDark: RGB = [212, 132, 144]
  const snoutPink: RGB = [244, 146, 162]
  const hoof: RGB = [132, 84, 86]

  if (part === 'snout') {
    c.fill(snoutPink)
    if (face === 'front') {
      c.bevel(0, 0, SIZE, SIZE, 18, -18)
      c.rect(3, 5, 3, 6, [98, 42, 52])
      c.rect(10, 5, 3, 6, [98, 42, 52])
      c.set(3, 5, [134, 68, 78])
      c.set(10, 5, [134, 68, 78])
    } else {
      shadeFace(c, face, seed, 5)
    }
    return
  }

  if (part.startsWith('leg_')) {
    paintQuadLeg(c, face, pink, hoof, 13, seed)
    return
  }

  if (part === 'body') {
    // Smooth plump rosy pig skin with soft belly gradient (not blotchy!)
    c.fill(pink)
    c.rect(0, 0, SIZE, 4, [246, 180, 190])
    c.rect(0, 13, SIZE, 3, [224, 146, 158])
    if (face === 'bottom') c.rect(2, 2, 12, 12, pinkDark)
    if (face === 'back') {
      c.rect(6, 5, 4, 4, pinkDark)
      c.rect(7, 6, 2, 2, [248, 194, 202])
    }
    shadeFace(c, face, seed, 4)
    return
  }

  // head
  c.fill(pink)
  c.rect(0, 0, SIZE, 3, [246, 180, 190])
  if (face === 'front') {
    // Wide friendly pig eyes
    paintEyes(c, 5, 1, 12, [34, 26, 28], [255, 255, 255], [250, 246, 246], 2, 3)
    c.rect(2, 11, 2, 2, [246, 138, 152])
    c.rect(12, 11, 2, 2, [246, 138, 152])
    c.rect(5, 9, 6, 5, pinkDark)
  } else if (face === 'left' || face === 'right') {
    const earX = face === 'left' ? 7 : 3
    c.rect(earX, 2, 6, 4, pinkDark)
    c.rect(earX + 1, 3, 4, 2, [244, 146, 162])
  }
  shadeFace(c, face, seed, 4)
}

function paintSheep(c: Canvas16, part: string, face: BoxFace, variant: string, seed: number): void {
  const wool = PAL.wool[variant] ?? PAL.wool.white
  const skin: RGB = [236, 212, 184]
  const skinShade: RGB = [210, 182, 154]
  const hoof: RGB = [52, 48, 52]

  if (part === 'body') {
    paintWool(c, wool, face, seed)
    return
  }

  if (part.startsWith('leg_')) {
    paintQuadLeg(c, face, skin, hoof, 13, seed, wool[1])
    if (face !== 'top' && face !== 'bottom') {
      c.rect(3, 1, 3, 2, wool[2])
      c.rect(10, 2, 4, 2, wool[0])
    }
    return
  }

  // head
  if (face === 'front') {
    paintWool(c, wool, face, seed)
    c.rect(2, 6, 12, 9, skin)
    c.rect(4, 5, 8, 1, skin)
    c.rect(3, 13, 10, 3, skinShade)
    // Gentle dark eyes + soft pink nose
    paintEyes(c, 7, 3, 11, [38, 34, 38], [248, 246, 244], [250, 248, 246], 2, 2)
    c.rect(6, 11, 4, 2, [226, 162, 166])
    c.hline(7, 13, 2, [168, 118, 114])
    return
  }
  paintWool(c, wool, face, seed)
  if (face === 'bottom') c.rect(3, 3, 10, 10, skinShade)
}

function paintChicken(c: Canvas16, part: string, face: BoxFace, variant: string, seed: number): void {
  const plumageMap: Record<string, [RGB, RGB, RGB]> = {
    white: [[216, 212, 204], [240, 238, 232], [250, 248, 244]],
    brown: [[126, 76, 44], [158, 98, 58], [186, 122, 76]],
    speckled: [[188, 168, 138], [218, 200, 170], [238, 224, 198]],
    black: [[32, 34, 42], [46, 48, 58], [68, 72, 88]],
  }
  const plum = plumageMap[variant] ?? plumageMap.white
  const red: RGB = [204, 44, 46]
  const yellow: RGB = [238, 186, 46]

  if (part === 'comb' || part === 'wattle') {
    c.fill(red)
    c.rect(2, 1, 12, 4, [232, 72, 68])
    c.rect(0, 12, SIZE, 4, [162, 28, 32])
    shadeFace(c, face, seed, 6)
    return
  }
  if (part === 'beak') {
    c.fill(yellow)
    c.rect(0, 0, SIZE, 5, [250, 212, 82])
    c.hline(0, 8, SIZE, [184, 132, 28])
    shadeFace(c, face, seed, 5)
    return
  }
  if (part === 'leg_l' || part === 'leg_r') {
    c.fill(yellow)
    for (let y = 2; y < SIZE; y += 3) c.hline(0, y, SIZE, [196, 144, 30])
    shadeFace(c, face, seed, 5)
    return
  }

  // body, head, wing_l, wing_r — overlapping scalloped plumage tufts (no rigid dot grid)
  paintFur(c, plum[1], plum[0], plum[2], seed + 13, true)
  for (let y = 3; y < SIZE - 1; y += 4) {
    const off = (y >> 2) % 2 === 0 ? 1 : 3
    for (let x = off; x < SIZE - 2; x += 5) {
      c.hline(x, y, 3, plum[2])
      c.set(x + 1, y + 1, plum[0])
    }
  }
  if (variant === 'speckled') {
    paintPatches(c, [96, 62, 42], seed + 7, 0.34, 6)
    paintPatches(c, [48, 44, 46], seed + 19, 0.44, 6)
  }
  if (part === 'body' && face === 'back') {
    c.rect(4, 2, 8, 6, plum[0])
  }
  if (part === 'head' && face === 'front') {
    paintEyes(c, 5, 2, 12, [24, 24, 28], [255, 255, 255], undefined, 2, 3)
  }
  shadeFace(c, face, seed, 5)
}

function paintGoat(c: Canvas16, part: string, face: BoxFace, variant: string, seed: number): void {
  const coatMap: Record<string, [RGB, RGB]> = {
    white: [[236, 234, 228], [208, 204, 196]],
    cream: [[232, 214, 178], [202, 182, 146]],
    grey: [[154, 158, 166], [122, 126, 134]],
    brown: [[138, 96, 62], [106, 70, 44]],
  }
  const [coat, coatDark] = coatMap[variant] ?? coatMap.white
  const hoof: RGB = [48, 44, 44]

  if (part === 'scarf' || part === 'scarf_tail') {
    const crimson: RGB = [188, 36, 42]
    const crimsonHi: RGB = [220, 62, 66]
    const crimsonLo: RGB = [142, 24, 30]
    const stripe: RGB = [242, 218, 176]
    c.fill(crimson)
    // Knit rib texture + woven cream-gold stripe
    for (let y = 0; y < SIZE; y++) {
      for (let x = 0; x < SIZE; x++) {
        if ((x + y) % 4 === 0) c.set(x, y, crimsonHi)
        else if ((x + y) % 4 === 2) c.set(x, y, crimsonLo)
      }
    }
    if (part === 'scarf') {
      c.hline(0, 6, SIZE, stripe)
      c.hline(0, 9, SIZE, stripe)
    } else {
      c.hline(0, 10, SIZE, stripe)
      c.hline(0, 12, SIZE, stripe)
      // Fringe tassels at bottom of scarf_tail
      if (face !== 'top' && face !== 'bottom') {
        for (let x = 0; x < SIZE; x += 3) {
          c.vline(x, 14, 2, crimsonLo)
          c.vline(x + 1, 14, 2, stripe)
        }
      }
    }
    shadeFace(c, face, seed, 5)
    return
  }

  if (part === 'horn_l' || part === 'horn_r') {
    c.fill([108, 96, 84])
    for (let y = 1; y < SIZE; y += 3) c.hline(0, y, SIZE, [78, 68, 58])
    c.rect(0, 0, SIZE, 3, [138, 124, 110])
    shadeFace(c, face, seed, 5)
    return
  }

  if (part === 'beard') {
    c.fill(coatDark)
    for (let x = 1; x < SIZE; x += 3) c.vline(x, 0, SIZE, coat)
    shadeFace(c, face, seed, 6)
    return
  }

  if (part.startsWith('leg_')) {
    paintQuadLeg(c, face, coat, hoof, 13, seed)
    return
  }

  if (part === 'body') {
    paintFur(c, coat, coatDark, shiftRgb(coat, 14), seed + 5, true)
    c.rect(0, 0, SIZE, 2, coatDark)
    shadeFace(c, face, seed, 6)
    return
  }

  // head
  paintFur(c, coat, coatDark, shiftRgb(coat, 14), seed + 9, true)
  if (face === 'front') {
    c.rect(4, 2, 8, 12, shiftRgb(coat, 10))
    c.rect(5, 0, 6, 3, coatDark)
    // Iconic golden-amber goat eyes with crisp dark horizontal rectangular pupils
    c.rect(1, 5, 4, 3, [232, 192, 74])
    c.rect(11, 5, 4, 3, [232, 192, 74])
    c.hline(2, 6, 3, [28, 24, 24])
    c.hline(11, 6, 3, [28, 24, 24])
    c.set(1, 5, [252, 232, 146])
    c.set(11, 5, [252, 232, 146])
    // Rosy-grey muzzle & nostrils
    c.rect(5, 11, 6, 4, [216, 174, 172])
    c.set(6, 12, [104, 74, 76])
    c.set(9, 12, [104, 74, 76])
    c.hline(7, 14, 2, [138, 98, 100])
  } else if (face === 'left' || face === 'right') {
    const earX = face === 'left' ? 8 : 3
    c.rect(earX, 3, 5, 3, coatDark)
    c.rect(earX + 1, 4, 3, 1, [212, 168, 168])
  }
  shadeFace(c, face, seed, 5)
}

function paintCapybara(c: Canvas16, part: string, face: BoxFace, _variant: string, seed: number): void {
  const fur: RGB = [148, 106, 70]
  const furDark: RGB = [116, 80, 50]
  const snout: RGB = [76, 52, 36]
  const mandarin: RGB = [242, 134, 28]

  if (part === 'mandarin') {
    c.fill(mandarin)
    for (let y = 3; y < 14; y += 3) {
      for (let x = 2; x < 14; x += 3) {
        c.set(x, y, [214, 104, 18])
      }
    }
    c.rect(2, 3, 5, 4, [252, 178, 64])
    c.rect(3, 3, 2, 2, [255, 224, 142])
    // Crisp green stem calyx & leaf hint
    if (face === 'top') {
      c.rect(6, 6, 4, 4, [72, 142, 46])
      c.rect(7, 7, 2, 2, [112, 182, 72])
    } else {
      c.rect(6, 0, 4, 2, [72, 142, 46])
      c.rect(7, 0, 2, 1, [112, 182, 72])
    }
    shadeFace(c, face, seed, 4)
    return
  }

  if (part === 'mandarin_leaf') {
    c.fill([74, 158, 52])
    c.rect(2, 2, 8, 8, [108, 192, 76])
    c.line(2, 13, 13, 2, [52, 118, 36])
    shadeFace(c, face, seed, 4)
    return
  }

  if (part === 'ear_l' || part === 'ear_r') {
    c.fill(furDark)
    if (face === 'front') c.rect(4, 4, 8, 8, [186, 134, 102])
    shadeFace(c, face, seed, 5)
    return
  }

  if (part.startsWith('leg_')) {
    paintQuadLeg(c, face, fur, snout, 13, seed)
    return
  }

  if (part === 'body') {
    paintFur(c, fur, [132, 92, 58], [164, 120, 82], seed + 7, true)
    if (face === 'bottom') c.rect(2, 2, 12, 12, furDark)
    shadeFace(c, face, seed, 5)
    return
  }

  // head: chill half-closed zen eyes & wide dark blunt snout
  paintFur(c, fur, [132, 92, 58], [164, 120, 82], seed + 11, true)
  if (face === 'front') {
    // Chill half-closed zen eyes
    c.hline(2, 5, 4, furDark)
    c.hline(10, 5, 4, furDark)
    c.hline(2, 6, 4, [42, 28, 22])
    c.hline(10, 6, 4, [42, 28, 22])
    // Blunt dark snout
    c.rect(3, 9, 10, 7, snout)
    c.hline(4, 9, 8, [96, 68, 48])
    c.rect(5, 11, 2, 2, [38, 24, 18])
    c.rect(9, 11, 2, 2, [38, 24, 18])
    c.hline(6, 14, 4, [48, 32, 24])
  } else if (face === 'left' || face === 'right') {
    const zenX = face === 'left' ? 2 : 10
    c.hline(zenX, 6, 4, [42, 28, 22])
    const sX = face === 'left' ? 0 : 11
    c.rect(sX, 9, 5, 7, snout)
  }
  shadeFace(c, face, seed, 7)
}

function paintCat(c: Canvas16, part: string, face: BoxFace, variant: string, seed: number): void {
  const specs: Record<string, { base: RGB; mark: RGB; eye: RGB; point?: RGB; bib?: RGB }> = {
    tabby: { base: [168, 120, 74], mark: [94, 60, 36], eye: [86, 198, 94], bib: [236, 224, 204] },
    tuxedo: { base: [38, 40, 48], mark: [26, 28, 34], eye: [242, 188, 62], bib: [244, 244, 248] },
    ginger: { base: [226, 134, 54], mark: [176, 84, 26], eye: [94, 204, 102], bib: [246, 232, 208] },
    siamese: { base: [234, 220, 192], mark: [212, 194, 164], eye: [96, 178, 244], point: [74, 52, 42] },
    calico: { base: [242, 238, 230], mark: [224, 124, 48], eye: [188, 204, 68], point: [44, 44, 52] },
  }
  const spec = specs[variant] ?? specs.tabby
  const nose: RGB = [232, 146, 162]

  if (part === 'ear_l' || part === 'ear_r') {
    c.fill(spec.point ?? spec.base)
    if (face === 'front') c.rect(4, 4, 8, 10, nose)
    shadeFace(c, face, seed, 5)
    return
  }

  if (part === 'tail') {
    c.fill(spec.point ?? spec.base)
    if (variant === 'tabby' || variant === 'ginger') paintStripes(c, spec.mark, seed, 4)
    if (variant === 'tuxedo' && face === 'back') c.rect(0, 0, SIZE, 5, spec.bib!)
    if (variant === 'calico') paintPatches(c, spec.mark, seed, 0.2, 4)
    shadeFace(c, face, seed, 6)
    return
  }

  if (part.startsWith('leg_')) {
    const paw =
      variant === 'tuxedo' ? spec.bib! : variant === 'siamese' ? spec.point! : shiftRgb(spec.base, 14)
    paintQuadLeg(c, face, spec.base, paw, 12, seed)
    return
  }

  if (part === 'body') {
    paintFur(c, spec.base, shiftRgb(spec.base, -14), shiftRgb(spec.base, 14), seed + 3, false)
    if (variant === 'tabby' || variant === 'ginger') paintStripes(c, spec.mark, seed, 4)
    if (variant === 'tuxedo' && face === 'front') {
      c.rect(5, 0, 6, 11, spec.bib!)
      c.rect(6, 11, 4, 2, spec.bib!)
    }
    if (variant === 'siamese') {
      // Soft cream torso with subtle warm toasted-tan chest/belly shading (dark points stay on face, ears, paws, tail)
      c.rect(0, 12, SIZE, 4, spec.mark)
      if (face === 'front') {
        c.rect(4, 10, 8, 5, [196, 174, 144])
        c.rect(6, 12, 4, 3, [164, 138, 108])
      }
    }
    if (variant === 'calico') {
      paintPatches(c, spec.mark, seed + 5, 0.2, 3)
      paintPatches(c, spec.point!, seed + 17, 0.26, 3)
    }
    if (face === 'bottom' && spec.bib) c.rect(3, 2, 10, 12, spec.bib)
    shadeFace(c, face, seed, 5)
    return
  }

  // head
  paintFur(c, spec.base, shiftRgb(spec.base, -12), shiftRgb(spec.base, 12), seed + 11, true)
  if (variant === 'tabby' || variant === 'ginger') {
    if (face !== 'front') paintStripes(c, spec.mark, seed + 2, 4)
  }
  if (variant === 'calico') {
    paintPatches(c, spec.mark, seed + 2, 0.28, 4)
    paintPatches(c, spec.point!, seed + 13, 0.34, 4)
  }
  if (face === 'front') {
    if (variant === 'siamese') c.rect(2, 3, 12, 11, spec.point!)
    if (variant === 'tuxedo') c.rect(4, 9, 8, 7, spec.bib!)
    if (variant === 'tabby' || variant === 'ginger') {
      c.vline(5, 1, 3, spec.mark)
      c.vline(7, 1, 4, spec.mark)
      c.vline(8, 1, 4, spec.mark)
      c.vline(10, 1, 3, spec.mark)
    }
    // Bright emerald/amber/blue cat eyes
    paintEyes(c, 6, 2, 11, spec.eye, [255, 255, 255], [30, 30, 34], 2, 3)
    c.rect(7, 10, 2, 2, nose)
    c.hline(6, 12, 4, shiftRgb(spec.base, -18))
    // Whisker hints
    c.hline(1, 11, 3, [236, 234, 228])
    c.hline(12, 11, 3, [236, 234, 228])
    c.hline(1, 13, 3, [236, 234, 228])
    c.hline(12, 13, 3, [236, 234, 228])
  }
  shadeFace(c, face, seed, 4)
}

function paintDog(c: Canvas16, part: string, face: BoxFace, variant: string, seed: number): void {
  const specs: Record<string, { coat: RGB; belly: RGB; dark: RGB; eye: RGB }> = {
    wolf: { coat: [168, 172, 178], belly: [228, 224, 212], dark: [98, 104, 114], eye: [226, 176, 68] },
    golden: { coat: [222, 168, 84], belly: [242, 206, 144], dark: [184, 128, 52], eye: [58, 38, 26] },
    husky: { coat: [64, 70, 82], belly: [240, 242, 246], dark: [42, 46, 56], eye: [110, 194, 248] },
    spotted: { coat: [240, 236, 226], belly: [248, 246, 240], dark: [42, 44, 52], eye: [64, 42, 28] },
    brown: { coat: [138, 86, 50], belly: [198, 148, 98], dark: [98, 58, 32], eye: [52, 34, 24] },
  }
  const spec = specs[variant] ?? specs.wolf

  if (part === 'collar') {
    c.fill([198, 42, 42])
    c.hline(0, 2, SIZE, [224, 72, 68])
    c.hline(0, 13, SIZE, [148, 26, 28])
    if (face === 'front') c.rect(6, 7, 4, 5, PAL.material.gold[3])
    shadeFace(c, face, seed, 4)
    return
  }

  if (part === 'snout') {
    paintFur(c, spec.belly, shiftRgb(spec.belly, -14), shiftRgb(spec.belly, 10), seed + 2, true)
    if (face === 'front') {
      c.rect(0, 0, SIZE, 3, spec.coat)
      // Wide glossy dark dog nose + cute muzzle smile
      c.rect(4, 2, 8, 5, [30, 30, 36])
      c.rect(5, 2, 6, 1, [68, 72, 82])
      c.rect(5, 3, 2, 1, [118, 122, 136])
      c.rect(7, 7, 2, 3, [46, 40, 42])
      c.hline(4, 10, 3, [54, 46, 48])
      c.hline(9, 10, 3, [54, 46, 48])
      c.rect(6, 11, 4, 2, [218, 118, 124])
    } else if (face === 'top') {
      c.rect(4, 9, 8, 7, [30, 30, 36])
      c.rect(5, 10, 6, 2, [68, 72, 82])
    }
    shadeFace(c, face, seed, 4)
    return
  }

  if (part === 'ear_l' || part === 'ear_r') {
    c.fill(spec.dark)
    if (face === 'front') c.rect(4, 4, 8, 10, spec.belly)
    shadeFace(c, face, seed, 5)
    return
  }

  if (part === 'tail') {
    c.fill(spec.coat)
    if (variant === 'spotted') paintPatches(c, spec.dark, seed, 0.25, 4)
    if (face === 'back') c.rect(0, 0, SIZE, 5, spec.belly)
    shadeFace(c, face, seed, 6)
    return
  }

  if (part.startsWith('leg_')) {
    paintQuadLeg(c, face, spec.coat, spec.belly, 12, seed)
    if (variant === 'spotted' && face !== 'top' && face !== 'bottom') {
      paintPatches(c, spec.dark, seed + 4, 0.34, 5)
    }
    return
  }

  if (part === 'body') {
    paintFur(c, spec.coat, shiftRgb(spec.coat, -14), shiftRgb(spec.coat, 14), seed + 6, true)
    if (variant === 'spotted') paintPatches(c, spec.dark, seed + 9, 0.24, 3)
    if (face === 'front') {
      // Feathered V-shaped fluffy chest bib instead of a hard box
      for (let y = 1; y < 14; y++) {
        const half = y < 4 ? 5 : y < 9 ? 4 : y < 12 ? 3 : 2
        const jag = (y & 1) === 0 ? 1 : 0
        c.hline(8 - half, y, half * 2 - jag, spec.belly)
      }
    } else if (face === 'bottom') {
      c.rect(3, 2, 10, 12, spec.belly)
    } else if (face === 'top') {
      c.rect(4, 0, 8, SIZE, spec.dark)
    }
    shadeFace(c, face, seed, 4)
    return
  }

  // head
  paintFur(c, spec.coat, shiftRgb(spec.coat, -14), shiftRgb(spec.coat, 14), seed + 12, true)
  if (variant === 'spotted') paintPatches(c, spec.dark, seed + 3, 0.32, 4)
  if (face === 'front') {
    if (variant === 'husky' || variant === 'wolf') {
      c.rect(2, 6, 12, 10, spec.belly)
      c.rect(6, 0, 4, 6, spec.coat)
    }
    // Cute brows + friendly expressive eyes with crisp dark pupils
    c.rect(2, 4, 3, 1, spec.dark)
    c.rect(11, 4, 3, 1, spec.dark)
    paintEyes(c, 6, 2, 11, spec.eye, [255, 255, 255], [248, 248, 250], 2, 3)
    c.set(4, 7, [26, 24, 28])
    c.set(11, 7, [26, 24, 28])
    c.rect(4, 11, 8, 5, spec.belly)
  } else if (face === 'left' || face === 'right') {
    const earX = face === 'left' ? 7 : 4
    c.rect(earX, 3, 5, 5, spec.dark)
    c.rect(earX + 1, 8, 3, 2, spec.dark)
  }
  shadeFace(c, face, seed, 4)
}

function paintShambler(c: Canvas16, part: string, face: BoxFace, _variant: string, seed: number): void {
  const moss: RGB = [98, 134, 84]
  const mossDark: RGB = [68, 98, 58]
  const tunic: RGB = [44, 86, 92]
  const tunicDark: RGB = [30, 58, 64]
  const trouser: RGB = [58, 52, 78]

  if (part === 'head') {
    c.fill(moss)
    paintPatches(c, mossDark, seed + 2, 0.25, 4)
    if (face === 'top' || face === 'back') {
      c.rect(0, 0, SIZE, face === 'top' ? SIZE : 6, [54, 78, 46])
    }
    if (face === 'front') {
      // Shadowy sunken eye sockets with pale eerie glint
      c.rect(2, 6, 4, 3, [22, 32, 22])
      c.rect(10, 6, 4, 3, [22, 32, 22])
      c.rect(3, 7, 2, 1, [182, 218, 142])
      c.rect(11, 7, 2, 1, [182, 218, 142])
      c.hline(3, 5, 4, mossDark)
      c.hline(9, 5, 4, mossDark)
      c.hline(5, 12, 6, [44, 62, 42])
      c.set(6, 13, [28, 42, 28])
      c.set(10, 13, [28, 42, 28])
    }
    shadeFace(c, face, seed, 8)
    return
  }

  if (part === 'body') {
    paintFur(c, tunic, tunicDark, [58, 104, 110], seed + 4, false)
    if (face === 'front') {
      // Torn tattered neckline + jagged frayed rip showing mossy ribs
      c.rect(5, 0, 6, 3, moss)
      c.rect(6, 3, 4, 1, mossDark)
      c.blit([
        '....t....t......',
        '...tmm..tt......',
        '....mmmt........',
        '.....tt.........',
      ], { t: tunicDark, m: moss }, 6, 6)
      // Frayed hem
      for (let x = 0; x < SIZE; x += 2) {
        c.vline(x, 13 + (x % 3 === 0 ? 1 : 0), 3, tunicDark)
      }
    } else {
      c.rect(0, 13, SIZE, 3, tunicDark)
    }
    shadeFace(c, face, seed, 6)
    return
  }

  if (part === 'arm_l' || part === 'arm_r') {
    c.fill(moss)
    if (face !== 'bottom') {
      c.rect(0, 0, SIZE, 6, tunic)
      c.hline(0, 5, SIZE, tunicDark)
    }
    if (face !== 'top') c.rect(0, 13, SIZE, 3, mossDark)
    shadeFace(c, face, seed, 7)
    return
  }

  // legs
  c.fill(trouser)
  c.rect(0, 12, SIZE, 4, [42, 38, 44])
  shadeFace(c, face, seed, 7)
}

function paintBoneArcher(c: Canvas16, part: string, face: BoxFace, _variant: string, seed: number): void {
  const bone: RGB = [226, 222, 208]
  const boneShade: RGB = [184, 178, 162]
  const hollow: RGB = [32, 32, 36]

  if (part === 'head') {
    c.fill(bone)
    if (face === 'front') {
      // Deep dark eye sockets, nose notch & teeth
      c.rect(2, 6, 4, 4, hollow)
      c.rect(10, 6, 4, 4, hollow)
      c.rect(7, 10, 2, 2, hollow)
      c.rect(3, 13, 10, 3, hollow)
      for (let x = 4; x <= 11; x += 2) {
        c.vline(x, 13, 2, bone)
      }
    } else if (face === 'top' || face === 'back') {
      c.hline(2, 7, 12, boneShade)
      c.vline(8, 2, 12, boneShade)
    } else if (face === 'left' || face === 'right') {
      c.rect(3, 10, 10, 2, boneShade)
      c.rect(face === 'left' ? 4 : 9, 6, 3, 3, boneShade)
    }
    shadeFace(c, face, seed, 6)
    return
  }

  if (part === 'body') {
    c.fill(hollow)
    if (face === 'front' || face === 'back') {
      c.vline(7, 0, 13, bone)
      c.vline(8, 0, 13, boneShade)
      for (const ry of [2, 5, 8, 11]) {
        c.hline(2, ry, 12, bone)
      }
      c.rect(2, 13, 12, 3, boneShade)
    } else if (face === 'left' || face === 'right') {
      for (const ry of [2, 5, 8, 11]) c.hline(2, ry, 12, bone)
      c.rect(2, 13, 12, 3, boneShade)
    } else {
      c.fill(boneShade)
    }
    shadeFace(c, face, seed, 5)
    return
  }

  // thin arms & legs
  c.fill(bone)
  c.rect(0, 0, SIZE, 2, boneShade)
  c.rect(0, 14, SIZE, 2, boneShade)
  c.vline(12, 2, 12, boneShade)
  shadeFace(c, face, seed, 5)
}

function paintCaveSpider(c: Canvas16, part: string, face: BoxFace, _variant: string, seed: number): void {
  const chitin: RGB = [42, 46, 68]
  const chitinHi: RGB = [74, 84, 122]
  const violet: RGB = [86, 52, 108]
  const crimson: RGB = [238, 44, 54]

  c.fill(chitin)
  if (part === 'head') {
    if (face === 'front') {
      // 6 glowing crimson eyes + dark curved fangs
      c.rect(4, 5, 3, 3, crimson)
      c.rect(9, 5, 3, 3, crimson)
      c.set(4, 5, [255, 162, 148])
      c.set(9, 5, [255, 162, 148])
      c.rect(1, 4, 2, 2, crimson)
      c.rect(13, 4, 2, 2, crimson)
      c.rect(2, 8, 2, 1, crimson)
      c.rect(12, 8, 2, 1, crimson)
      // Fangs
      c.rect(3, 11, 3, 5, [24, 22, 32])
      c.rect(10, 11, 3, 5, [24, 22, 32])
      c.vline(3, 11, 4, chitinHi)
      c.vline(12, 11, 4, chitinHi)
    } else {
      c.hline(2, 2, 10, chitinHi)
      c.hline(3, 3, 6, violet)
      c.hline(2, 12, 12, [28, 30, 46])
    }
    shadeFace(c, face, seed, 6)
    return
  }

  if (part === 'abdomen') {
    if (face === 'top' || face === 'back') {
      c.hline(4, 3, 8, violet)
      c.hline(5, 4, 6, [118, 66, 144])
      c.hline(5, 8, 6, violet)
      c.hline(6, 9, 4, [118, 66, 144])
      c.hline(2, 2, 5, chitinHi)
    } else {
      c.hline(2, 2, 10, chitinHi)
      c.hline(4, 7, 8, violet)
      c.hline(2, 13, 12, [28, 30, 46])
    }
    shadeFace(c, face, seed, 6)
    return
  }

  if (part.startsWith('leg_')) {
    c.hline(0, 1, SIZE, chitinHi)
    for (let x = 3; x < SIZE; x += 4) c.vline(x, 0, SIZE, violet)
    shadeFace(c, face, seed, 5)
    return
  }

  // thorax
  c.hline(2, 2, 10, chitinHi)
  c.hline(4, 7, 8, violet)
  shadeFace(c, face, seed, 6)
}

function paintFizzler(c: Canvas16, part: string, face: BoxFace, _variant: string, seed: number): void {
  if (part === 'fuse') {
    // Coiled hemp cord with glowing bright orange-yellow spark tip on top
    c.fill([166, 134, 84])
    for (let y = 4; y < SIZE; y += 2) {
      c.hline(0, y, SIZE, y % 4 === 0 ? [126, 96, 56] : [188, 154, 102])
    }
    c.rect(0, 0, SIZE, 5, [255, 144, 32])
    c.rect(2, 0, 12, 3, [255, 224, 78])
    c.rect(5, 0, 6, 2, [255, 250, 198])
    shadeFace(c, face, seed, 4)
    return
  }

  if (part.startsWith('leg_')) {
    paintQuadLeg(c, face, PAL.oakBark[1], [44, 48, 56], 11, seed)
    return
  }

  // barrel body: warm-weathered oak staves, two dark riveted iron hoops, grumpy glowing face on front
  if (face === 'top') {
    c.fill(PAL.oak[1])
    for (let x = 4; x < SIZE; x += 4) c.vline(x, 0, SIZE, PAL.oakBark[0])
    c.rect(0, 0, SIZE, 2, PAL.material.iron[1])
    c.rect(0, 14, SIZE, 2, PAL.material.iron[1])
    c.rect(6, 6, 4, 4, PAL.material.iron[0])
    shadeFace(c, face, seed, 6)
    return
  }
  if (face === 'bottom') {
    c.fill(PAL.oakBark[1])
    for (let x = 4; x < SIZE; x += 4) c.vline(x, 0, SIZE, PAL.oakBark[0])
    shadeFace(c, face, seed, 6)
    return
  }

  // Side / front / back staves
  c.fill(PAL.oak[1])
  for (let x = 0; x < SIZE; x += 4) {
    c.vline(x, 0, SIZE, PAL.oakBark[0])
    c.vline(x + 1, 0, SIZE, PAL.oak[2])
  }
  // Two dark riveted iron hoops
  for (const hy of [2, 12]) {
    c.rect(0, hy, SIZE, 2, PAL.material.iron[0])
    c.hline(0, hy, SIZE, PAL.material.iron[1])
    for (const rx of [2, 6, 10, 14]) c.set(rx, hy + 1, PAL.material.iron[3])
  }

  if (face === 'front') {
    // Grumpy glowing-eyed charcoal face carved onto the oak staves
    c.rect(2, 5, 4, 3, [26, 22, 22])
    c.rect(10, 5, 4, 3, [26, 22, 22])
    c.rect(3, 6, 2, 2, [252, 208, 64])
    c.rect(11, 6, 2, 2, [252, 208, 64])
    c.set(3, 6, [255, 246, 178])
    c.set(11, 6, [255, 246, 178])
    // Furrowed brows & grumpy charcoal frown
    c.line(2, 4, 5, 5, [30, 24, 22])
    c.line(13, 4, 10, 5, [30, 24, 22])
    c.rect(5, 9, 6, 2, [26, 22, 22])
    c.rect(4, 10, 2, 2, [26, 22, 22])
    c.rect(10, 10, 2, 2, [26, 22, 22])
  }
  shadeFace(c, face, seed, 6)
}

function paintVillager(c: Canvas16, part: string, face: BoxFace, variant: string, seed: number): void {
  const outfits: Record<string, {
    hat: RGB; trim: RGB; shirt: RGB; vest: RGB; belt: RGB; pants: RGB; boots: RGB; hair: RGB; skin: RGB
  }> = {
    farmer: {
      hat: [216, 182, 84], trim: [158, 92, 42], shirt: [84, 132, 62], vest: [222, 204, 162],
      belt: [112, 74, 42], pants: [84, 96, 72], boots: [92, 62, 38], hair: [116, 78, 42], skin: [228, 184, 146],
    },
    smith: {
      hat: [54, 58, 66], trim: [216, 166, 62], shirt: [168, 72, 54], vest: [62, 68, 78],
      belt: [44, 46, 52], pants: [56, 62, 74], boots: [40, 42, 48], hair: [58, 46, 40], skin: [214, 166, 132],
    },
    librarian: {
      hat: [42, 92, 116], trim: [228, 194, 88], shirt: [236, 230, 212], vest: [46, 82, 136],
      belt: [188, 148, 58], pants: [46, 56, 76], boots: [58, 46, 38], hair: [132, 128, 122], skin: [234, 194, 164],
    },
    shepherd: {
      hat: [232, 224, 208], trim: [168, 56, 78], shirt: [232, 222, 202], vest: [116, 98, 164],
      belt: [168, 56, 78], pants: [76, 86, 112], boots: [86, 64, 46], hair: [94, 66, 44], skin: [226, 186, 152],
    },
  }
  const o = outfits[variant] ?? outfits.farmer

  if (part === 'hat') {
    c.fill(o.hat)
    if (face === 'front') {
      c.rect(0, 10, SIZE, 4, o.trim)
      if (variant === 'smith') {
        // Brass goggles on smith cap
        c.rect(2, 6, 4, 4, [218, 174, 68])
        c.rect(10, 6, 4, 4, [218, 174, 68])
        c.rect(3, 7, 2, 2, [132, 196, 218])
        c.rect(11, 7, 2, 2, [132, 196, 218])
      } else if (variant === 'shepherd') {
        c.hline(0, 4, SIZE, o.trim)
        c.hline(0, 12, SIZE, o.trim)
      }
    } else if (face !== 'top' && face !== 'bottom') {
      c.rect(0, 10, SIZE, 3, o.trim)
    } else {
      c.rect(3, 3, 10, 10, shiftRgb(o.hat, 12))
    }
    shadeFace(c, face, seed, 6)
    return
  }

  if (part === 'head') {
    if (face === 'front') {
      c.fill(o.skin)
      c.rect(0, 0, SIZE, 3, o.hair)
      c.rect(0, 3, 2, 4, o.hair)
      c.rect(14, 3, 2, 4, o.hair)
      // Friendly eyes + brows + rosy cheeks + smile (distinct from big-nose tropes)
      c.rect(3, 6, 3, 2, [248, 250, 255])
      c.rect(10, 6, 3, 2, [248, 250, 255])
      c.rect(4, 6, 2, 2, [38, 62, 88])
      c.rect(10, 6, 2, 2, [38, 62, 88])
      c.hline(3, 5, 3, shiftRgb(o.hair, -12))
      c.hline(10, 5, 3, shiftRgb(o.hair, -12))
      c.rect(2, 9, 2, 2, [224, 146, 134])
      c.rect(12, 9, 2, 2, [224, 146, 134])
      c.rect(6, 11, 4, 2, [166, 94, 82])
      c.set(5, 10, [166, 94, 82])
      c.set(10, 10, [166, 94, 82])
    } else {
      c.fill(o.hair)
      if (face === 'left' || face === 'right') c.rect(4, 6, 8, 8, o.skin)
    }
    shadeFace(c, face, seed, 6)
    return
  }

  if (part === 'body') {
    c.fill(o.shirt)
    if (face === 'front') {
      c.rect(2, 1, 12, 13, o.vest)
      c.rect(6, 0, 4, 3, o.shirt)
      c.rect(0, 11, SIZE, 2, o.belt)
      c.rect(7, 11, 2, 2, o.trim)
      if (variant === 'librarian') {
        c.set(7, 5, o.trim)
        c.set(7, 8, o.trim)
      }
    } else if (face === 'back') {
      c.rect(1, 1, 14, 12, o.vest)
      c.rect(0, 11, SIZE, 2, o.belt)
    }
    shadeFace(c, face, seed, 6)
    return
  }

  if (part === 'arm_r' || part === 'arm_l') {
    c.fill(o.shirt)
    c.rect(0, 11, SIZE, 5, o.skin)
    c.hline(0, 10, SIZE, o.trim)
    shadeFace(c, face, seed, 6)
    return
  }

  // legs
  c.fill(o.pants)
  c.rect(0, 11, SIZE, 5, o.boots)
  c.hline(0, 11, SIZE, shiftRgb(o.boots, 16))
  shadeFace(c, face, seed, 6)
}

// ---------------------------------------------------------------------------
// Boat and horse: painted in model units, so a face is never stretched by its box.
// ---------------------------------------------------------------------------

/** Size of a box face in model units: [across the tile, down the tile]. */
export function faceDims(creature: CreatureName, part: string, face: BoxFace): [number, number] {
  const b = CREATURE_MODELS[creature].find((m) => m.name === part)
  if (!b) throw new Error(`Unknown part "${part}" for creature "${creature}"`)
  if (face === 'top' || face === 'bottom') return [b.w, b.d]
  if (face === 'left' || face === 'right') return [b.d, b.h]
  return [b.w, b.h]
}

/** Soft value noise in model units. */
function vnoise(x: number, y: number, seed: number): number {
  const x0 = Math.floor(x), y0 = Math.floor(y), tx = x - x0, ty = y - y0
  const sx = tx * tx * (3 - 2 * tx), sy = ty * ty * (3 - 2 * ty)
  const a = hash2(x0, y0, seed), b = hash2(x0 + 1, y0, seed), c = hash2(x0, y0 + 1, seed), d = hash2(x0 + 1, y0 + 1, seed)
  return (a + (b - a) * sx) + ((c + (d - c) * sx) - (a + (b - a) * sx)) * sy
}

type ModelPixel = (mu: number, mv: number, u: number, v: number) => RGB | undefined

/** Calls fn for every texel with its place in model units across and down the face. */
function paintModel(c: Canvas16, dims: [number, number], fn: ModelPixel): void {
  for (let v = 0; v < SIZE; v++) {
    for (let u = 0; u < SIZE; u++) {
      const col = fn(((u + 0.5) / SIZE) * dims[0], ((v + 0.5) / SIZE) * dims[1], u, v)
      if (col) c.set(u, v, col)
    }
  }
}

/** Boards of 2 model units: true while the texel sits on a seam, whatever the face's size. */
function onSeam(pos: number, texel: number, size = 2, thick = 0.45): boolean {
  const m = ((pos % size) + size) % size
  return m < Math.max(thick, texel * 0.9)
}

const WOODS: Record<string, readonly RGB[]> = { oak: PAL.oak, birch: PAL.birch, spruce: PAL.spruce }

function paintBoat(c: Canvas16, part: string, face: BoxFace, variant: string, seed: number): void {
  const w = WOODS[variant] ?? PAL.oak
  const dims = faceDims('boat', part, face)
  const tu = dims[0] / SIZE, tv = dims[1] / SIZE
  const dark = shiftRgb(w[0], -14), iron: RGB = [150, 158, 170]
  const top = face === 'top', under = face === 'bottom'
  const sideFace = face === 'left' || face === 'right'
  // Which side of the hull is outside: the outer wall of each side plank, the back of the stern, the front of the bow.
  const outside =
    part === 'side_r' ? face === 'right' : part === 'side_l' ? face === 'left'
      : part === 'stern' ? face === 'back' : part === 'bow' || part === 'prow' ? face === 'front'
        : part === 'floor' ? under : false
  if (part === 'seat') {
    paintModel(c, dims, (mu, mv) => {
      const lane = onSeam(top ? mu : mv, top ? tu : tv, 2.5)
      return lane ? w[0] : w[top ? 3 : 2]
    })
    shadeFace(c, face, seed, 5)
    return
  }
  if (part === 'floor' && (top || under)) {
    // Boards run along the boat; joints staggered.
    paintModel(c, dims, (mu, mv) => {
      const lane = Math.floor(mu / 2)
      if (onSeam(mu, tu)) return w[0]
      if (onSeam(mv + lane * 5.3, tv, 9)) return w[0]
      return (lane % 2 ? w[1] : w[2])
    })
    if (under) for (let y = 0; y < SIZE; y++) for (let x = 0; x < SIZE; x++) if (x < 7 || x > 8) c.shade(x, y, -12)
    shadeFace(c, face, seed, 5)
    return
  }
  if (top && part !== 'floor') {
    // Rail: a lighter cap with a grain line along it.
    c.fill(w[3])
    paintModel(c, dims, (mu, mv) => (onSeam(dims[0] >= dims[1] ? mv : mu, dims[0] >= dims[1] ? tv : tu, 1.2, 0.3) ? w[2] : undefined))
    shadeFace(c, face, seed, 4)
    return
  }
  if (sideFace || face === 'front' || face === 'back') {
    // Overlapping strakes, two units tall; rivets on the seams of the outer wall.
    paintModel(c, dims, (mu, mv) => {
      const strake = Math.floor(mv / 2)
      if (onSeam(mv, tv)) return outside ? dark : w[0]
      const base = outside ? (strake % 2 ? w[1] : w[2]) : w[1]
      if (outside && onSeam(mv - 0.9, tv, 2, 0.5) && onSeam(mu + 1.5, tu, 4.4, 0.8)) return iron
      if (onSeam(mu + strake * 3.7, tu, 11, 0.5) && !outside) return w[0]
      return base
    })
    if (part === 'bow' && face === 'front') {
      // A little iron ring for the painter rope.
      c.rect(6, 5, 4, 5, iron)
      c.rect(7, 6, 2, 3, dark)
    }
    shadeFace(c, face, seed, 5)
    return
  }
  c.fill(w[1])
  shadeFace(c, face, seed, 5)
}

/** Open iron tub on four wheels; the chest cart carries a small oak chest. Painted in model units like the boat. */
function paintCart(k: 'cart' | 'chest_cart', c: Canvas16, part: string, face: BoxFace, seed: number): void {
  const iron = PAL.material.iron, plate = iron[1], seam = iron[0], rim = shiftRgb(iron[0], -12), rivet = iron[3]
  const dims = faceDims(k, part, face), tu = dims[0] / SIZE, tv = dims[1] / SIZE
  const top = face === 'top', under = face === 'bottom'
  if (part === 'chest') {
    const o = PAL.oak, band: RGB = [66, 68, 74], flat = top || under
    paintModel(c, dims, (mu, mv) => {
      if (onSeam(flat ? mv : mu, flat ? tv : tu, 3.5, 0.5)) return o[0]
      if (!flat && onSeam(mv - 1.5, tv, 6, 0.6)) return band
      if (top && (mu < 1.2 || mu > dims[0] - 1.2)) return band
      return onSeam(flat ? mu : mv, flat ? tu : tv, 2.5, 0.35) ? o[1] : o[2]
    })
    if (face === 'front') c.rect(6, 4, 4, 3, PAL.material.gold[1])
    shadeFace(c, face, seed, 5)
    return
  }
  if (part.startsWith('wheel')) {
    const out = face === 'left' || face === 'right'
    paintModel(c, dims, (mu, mv) => {
      if (!out) return onSeam(mu + mv, tu, 2, 0.5) ? seam : rim
      const r = Math.hypot(mu - dims[0] / 2, mv - dims[1] / 2)
      return r < 0.7 ? rivet : r < 1.4 ? plate : r < 1.9 ? seam : rim
    })
    shadeFace(c, face, seed, 4)
    return
  }
  if (part === 'floor') {
    paintModel(c, dims, (mu, mv) => (onSeam(mu, tu, 4, 0.45) || onSeam(mv, tv, 8, 0.45) ? seam : under ? rim : plate))
    shadeFace(c, face, seed, 6)
    return
  }
  // Walls: the outer face is plated and riveted, the inner plain and darker, the rim dark.
  const outside = part === 'side_r' ? face === 'right' : part === 'side_l' ? face === 'left' : part === 'stern' ? face === 'back' : face === 'front'
  if (top) { c.fill(rim); shadeFace(c, face, seed, 4); return }
  paintModel(c, dims, (mu, mv) => {
    if (mv < 1.4) return rim
    if (!outside) return shiftRgb(plate, -22)
    if (onSeam(mu, tu, 8, 0.5) || onSeam(mv - 1.4, tv, 5, 0.45)) return seam
    return onSeam(mu - 0.9, tu, 8, 0.8) && onSeam(mv - 2.4, tv, 5, 0.9) ? rivet : plate
  })
  shadeFace(c, face, seed, 5)
}

interface HorseCoat { base: RGB; belly: RGB; mane: RGB; leg: RGB; hoof: RGB; muzzle: RGB; eye: RGB }
const HORSE_COATS: Record<string, HorseCoat> = {
  chestnut: { base: [150, 80, 42], belly: [176, 108, 62], mane: [72, 38, 22], leg: [116, 60, 32], hoof: [48, 34, 28], muzzle: [118, 72, 52], eye: [30, 20, 18] },
  dapple: { base: [158, 160, 168], belly: [200, 202, 208], mane: [58, 58, 66], leg: [84, 86, 96], hoof: [44, 44, 50], muzzle: [100, 100, 108], eye: [28, 26, 30] },
  dun: { base: [206, 172, 112], belly: [228, 204, 156], mane: [50, 38, 30], leg: [58, 44, 34], hoof: [38, 30, 26], muzzle: [156, 124, 86], eye: [34, 24, 18] },
  piebald: { base: [240, 236, 228], belly: [250, 248, 242], mane: [36, 34, 38], leg: [236, 232, 224], hoof: [60, 54, 52], muzzle: [226, 166, 170], eye: [30, 24, 26] },
}

function paintHorse(c: Canvas16, part: string, face: BoxFace, variant: string, seed: number): void {
  const k = HORSE_COATS[variant] ?? HORSE_COATS.chestnut
  const dims = faceDims('horse', part, face)
  const tu = dims[0] / SIZE, tv = dims[1] / SIZE
  const leather: RGB = [136, 82, 48], leatherDark: RGB = [86, 50, 30], iron: RGB = [170, 178, 190]
  const dapple = variant === 'dapple', dun = variant === 'dun', pie = variant === 'piebald'
  // Where the coat is dark: dapple rings, piebald patches (noise in model units, so spots stay round).
  const spot = (mu: number, mv: number, sd: number) => {
    if (pie) return vnoise(mu / 4.5, mv / 4.5, seed + sd) > 0.6
    if (dapple) return vnoise(mu / 1.5, mv / 1.5, seed + sd) > 0.68
    return false
  }
  const coat = (mu: number, mv: number, sd: number): RGB => {
    if (spot(mu, mv, sd)) return pie ? k.mane : shiftRgb(k.base, -26)
    return k.base
  }

  if (part === 'saddle' || part === 'cantle' || part === 'pommel') {
    paintModel(c, dims, (mu, mv) => {
      if (face === 'top' && part === 'saddle' && (onSeam(mu, tu, 11, 0.6) || onSeam(mv, tv, 8, 0.6))) return leatherDark
      return part === 'saddle' && face !== 'top' ? leatherDark : leather
    })
    if (part === 'saddle' && face === 'top') c.rect(4, 4, 8, 8, [166, 104, 62])
    shadeFace(c, face, seed, 5)
    return
  }
  if (part.startsWith('stirrup')) {
    // Leather strap above, iron foot plate below.
    paintModel(c, dims, (_mu, mv) => (mv > dims[1] - 2.2 ? iron : leatherDark))
    shadeFace(c, face, seed, 4)
    return
  }
  if (part.startsWith('leg_')) {
    paintModel(c, dims, (mu, mv) => {
      if (mv > dims[1] - 2.4) return k.hoof
      if (mv > dims[1] - 5) return k.leg
      if (dun && onSeam(mv, tv, 3.2, 0.9) && mv > 4) return k.mane
      return pie && spot(mu + 9, mv + 4, 7) ? k.mane : k.base
    })
    if (face === 'bottom') c.fill(k.hoof)
    shadeFace(c, face, seed, 5)
    return
  }
  if (part === 'tail' || part === 'mane') {
    paintModel(c, dims, (mu, mv) => {
      const strand = vnoise(mu * 3 + (face === 'left' || face === 'right' ? mv * 0.2 : 0), mv / 3, seed)
      return strand > 0.62 ? shiftRgb(k.mane, 18) : strand < 0.3 ? shiftRgb(k.mane, -10) : k.mane
    })
    shadeFace(c, face, seed, 4)
    return
  }
  if (part === 'body' || part === 'neck') {
    paintModel(c, dims, (mu, mv) => {
      let col = coat(mu + (face === 'right' ? 40 : 0), mv + (face === 'back' ? 30 : 0), part === 'neck' ? 5 : 1)
      if (face === 'bottom' || (face !== 'top' && mv > dims[1] - 2.2 && part === 'body')) col = pie ? k.belly : mixRgb(col, k.belly, 0.7)
      if (dun && face === 'top' && Math.abs(mu - dims[0] / 2) < 0.9) col = k.mane
      if (dapple && face !== 'top' && face !== 'bottom') {
        const ring = vnoise(mu / 1.5, mv / 1.5, seed + 9) > 0.7 ? 1 : 0
        if (ring) col = shiftRgb(col, -18)
      }
      return col
    })
    shadeFace(c, face, seed, 5)
    return
  }
  if (part === 'ear_r' || part === 'ear_l') {
    c.fill(pie ? k.mane : shiftRgb(k.base, -12))
    if (face === 'front') c.rect(5, 4, 6, 9, k.muzzle)
    shadeFace(c, face, seed, 4)
    return
  }
  // head: eyes sit on the sides, nostrils on the muzzle end (the front face).
  paintModel(c, dims, (mu, mv) => {
    if (pie && ((face === 'left' && mu > 3) || face === 'top' || face === 'back')) return mv < 2.4 && face !== 'top' ? k.mane : k.base
    return k.base
  })
  if (face === 'front') {
    c.fill(k.muzzle)
    c.rect(0, 0, SIZE, 3, k.base)
    c.rect(3, 8, 3, 3, shiftRgb(k.muzzle, -52))
    c.rect(10, 8, 3, 3, shiftRgb(k.muzzle, -52))
    if (variant === 'chestnut' || variant === 'piebald') c.rect(6, 0, 4, 7, [244, 240, 232])
  } else if (face === 'left' || face === 'right') {
    const ex = face === 'left' ? 9 : 5
    c.rect(face === 'left' ? 0 : 11, 7, 5, 9, shiftRgb(k.muzzle, 4))
    c.rect(ex, 4, 2, 2, k.eye)
    c.set(ex, 4, [250, 250, 252])
    c.rect(face === 'left' ? 13 : 1, 11, 2, 1, shiftRgb(k.muzzle, -52))
  }
  shadeFace(c, face, seed, 5)
}

const PAINTERS: Record<
  CreatureName,
  (c: Canvas16, part: string, face: BoxFace, variant: string, seed: number) => void
> = {
  player: paintPlayer,
  cow: paintCow,
  pig: paintPig,
  sheep: paintSheep,
  chicken: paintChicken,
  goat: paintGoat,
  capybara: paintCapybara,
  cat: paintCat,
  dog: paintDog,
  shambler: paintShambler,
  bone_archer: paintBoneArcher,
  cave_spider: paintCaveSpider,
  fizzler: paintFizzler,
  villager: paintVillager,
  boat: paintBoat,
  cart: (c, part, face, _v, seed) => paintCart('cart', c, part, face, seed),
  chest_cart: (c, part, face, _v, seed) => paintCart('chest_cart', c, part, face, seed),
  horse: paintHorse,
}

export function paintSkin(
  creature: string,
  part: string,
  face: BoxFace,
  variant?: string,
): Uint8ClampedArray {
  const { base, inlineVariant } = parseCreature(creature)
  if (!MODEL_PARTS[base].has(part)) {
    throw new Error(`Unknown part "${part}" for creature "${base}"`)
  }
  if (!BOX_FACES.includes(face)) {
    throw new Error(`Unknown box face: ${face}`)
  }

  const resolvedVariant = resolveVariant(base, variant ?? inlineVariant)
  const seed = hashStr(`skin:${base}:${resolvedVariant}:${part}:${face}`)
  const c = new Canvas16()
  PAINTERS[base](c, part, face, resolvedVariant, seed)

  // Guarantee fully opaque alpha 255 across every pixel of box faces.
  for (let i = 3; i < BYTES; i += 4) {
    c.data[i] = 255
  }
  return c.data
}
