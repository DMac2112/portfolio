import { Canvas16, PAL } from '../art/pixel'
import type { BoxFace } from '../art/skins'

export type ArmourMaterial = 'leather' | 'iron' | 'gold' | 'diamond'
export type ArmourSlot = 'helmet' | 'chestplate' | 'leggings' | 'boots'
export type ArmourPiece = 'helmet' | 'chestplate' | 'pauldron' | 'belt' | 'leggings' | 'boots'

export const ARMOUR_MATERIALS: readonly ArmourMaterial[] = ['leather', 'iron', 'gold', 'diamond']
export const ARMOUR_PIECES: readonly ArmourPiece[] = ['helmet', 'chestplate', 'pauldron', 'belt', 'leggings', 'boots']

export interface ArmourSpec {
  helmet?: ArmourMaterial
  chestplate?: ArmourMaterial
  leggings?: ArmourMaterial
  boots?: ArmourMaterial
}

export function parseArmour(armour: readonly string[]): ArmourSpec {
  const spec: ArmourSpec = {}
  const slots: readonly ArmourSlot[] = ['helmet', 'chestplate', 'leggings', 'boots']
  for (const raw of armour) {
    if (!raw || typeof raw !== 'string') continue
    const lower = raw.toLowerCase().trim()
    const mat = ARMOUR_MATERIALS.find((m) => lower.includes(m))
    const slot = slots.find((s) => lower.includes(s))
    if (mat && slot) spec[slot] = mat
  }
  return spec
}

const armourTexCache = new Map<string, Uint8ClampedArray>()

export function paintArmourFace(
  mat: ArmourMaterial,
  piece: ArmourPiece,
  face: BoxFace,
): Uint8ClampedArray {
  const key = `${mat}:${piece}:${face}`
  const cached = armourTexCache.get(key)
  if (cached) return cached

  const ramp = PAL.material[mat] ?? PAL.material.iron
  const [dark, shadow, mid, bright, spec] = ramp
  const c = new Canvas16()

  if (piece === 'helmet') {
    if (face === 'bottom') {
      return c.data
    } else if (face === 'front') {
      c.rect(0, 0, 16, 5, mid)
      c.hline(1, 1, 14, bright)
      c.hline(2, 2, 6, spec)
      c.hline(0, 4, 16, dark)
      c.rect(0, 5, 2, 7, shadow)
      c.rect(14, 5, 2, 7, shadow)
      c.rect(7, 4, 2, 3, bright)
      c.set(7, 4, spec)
    } else {
      c.fill(mid)
      c.rect(0, 0, 16, 3, bright)
      c.rect(0, 12, 16, 4, shadow)
      c.hline(0, 15, 16, dark)
      if (face === 'top') c.rect(3, 3, 10, 4, spec)
      else c.bevel(0, 0, 16, 16, 12, -16)
    }
  } else if (piece === 'chestplate') {
    c.fill(mid)
    c.bevel(0, 0, 16, 16, 14, -18)
    c.hline(0, 14, 16, dark)
    if (face === 'front') {
      c.rect(5, 0, 6, 2, [0, 0, 0], 0)
      c.rect(2, 3, 12, 5, bright)
      c.hline(3, 3, 10, spec)
      c.hline(2, 8, 12, shadow)
      c.vline(7, 4, 9, shadow)
      c.rect(6, 11, 4, 2, dark)
      c.rect(7, 11, 2, 2, spec)
    } else if (face === 'back') {
      c.rect(3, 2, 10, 8, shadow)
      c.hline(4, 3, 8, bright)
    }
  } else if (piece === 'pauldron') {
    c.rect(0, 0, 16, 8, mid)
    c.hline(0, 0, 16, bright)
    c.hline(0, 1, 12, spec)
    c.hline(0, 6, 16, shadow)
    c.hline(0, 7, 16, dark)
  } else if (piece === 'belt') {
    c.rect(0, 11, 16, 5, shadow)
    c.hline(0, 11, 16, dark)
    c.hline(0, 13, 16, mid)
    if (face === 'front') {
      c.rect(6, 11, 4, 4, dark)
      c.rect(7, 12, 2, 2, spec)
    }
  } else if (piece === 'leggings') {
    c.rect(0, 0, 16, 11, mid)
    c.hline(0, 0, 16, shadow)
    c.vline(2, 1, 9, bright)
    c.vline(13, 1, 9, shadow)
    c.hline(0, 9, 16, shadow)
    c.hline(0, 10, 16, dark)
    if (face === 'front') c.rect(4, 4, 8, 3, bright)
  } else {
    c.rect(0, 9, 16, 7, mid)
    c.hline(0, 9, 16, bright)
    c.hline(0, 10, 16, spec)
    c.rect(0, 14, 16, 2, dark)
    if (face === 'front') c.rect(3, 11, 10, 2, bright)
  }

  armourTexCache.set(key, c.data)
  return c.data
}
