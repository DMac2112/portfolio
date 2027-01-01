import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { describe, expect, it, vi, afterEach } from 'vitest'
import { B, TILES, faceTile } from '../core/blocks'
import {
  TILE_NAMES,
  GREY_TILES,
  CUTOUT_TILES,
  TINTED_TILES,
  TRANSLUCENT_TILES,
  SEAMLESS_TILES,
  paintTile,
  PICTURE_NAMES,
} from './tiles'
import { HULLS } from '../render/creatures'
import { COLOUR_NAMES } from './pixel'
import { ITEM_NAMES, DYE_NAMES, HUD_NAMES, paintItem, paintHud, COMPASS_FRAMES, CLOCK_FRAMES, compassKey, clockKey } from './icons'
import {
  BOX_FACES,
  CREATURE_NAMES,
  COAT_VARIANTS,
  CREATURE_MODELS,
  faceDims,
  getModel,
  paintSkin,
} from './skins'
import {
  MAX_VOICES,
  SOUND_KINDS,
  SOUND_MATERIALS,
  CREATURE_VOICES,
  setAudioContext,
  getActiveVoiceCount,
  stopAllSounds,
  play,
} from './sounds'
import { createMusic } from './music'

const BYTES = 16 * 16 * 4

function bufKey(buf: Uint8ClampedArray): string {
  return Buffer.from(buf.buffer, buf.byteOffset, buf.byteLength).toString('base64')
}

function seamStats(buf: Uint8ClampedArray): {
  seamH: number
  innerH: number
  seamV: number
  innerV: number
} {
  const diff = (x1: number, y1: number, x2: number, y2: number) => {
    const a = (y1 * 16 + x1) * 4
    const b = (y2 * 16 + x2) * 4
    if (buf[a + 3] === 0 && buf[b + 3] === 0) return 0
    return (
      Math.abs(buf[a] - buf[b]) +
      Math.abs(buf[a + 1] - buf[b + 1]) +
      Math.abs(buf[a + 2] - buf[b + 2]) +
      Math.abs(buf[a + 3] - buf[b + 3])
    ) / 3
  }

  let seamH = 0
  let innerH = 0
  let seamV = 0
  let innerV = 0
  for (let y = 0; y < 16; y++) {
    seamH += diff(0, y, 15, y)
    for (let x = 0; x < 15; x++) innerH += diff(x, y, x + 1, y)
  }
  for (let x = 0; x < 16; x++) {
    seamV += diff(x, 0, x, 15)
    for (let y = 0; y < 15; y++) innerV += diff(x, y, x, y + 1)
  }
  return {
    seamH: seamH / 16,
    innerH: innerH / (16 * 15),
    seamV: seamV / 16,
    innerV: innerV / (16 * 15),
  }
}

describe('Dominikraft tiles', () => {
  it('covers every tile registered in core/blocks.ts TILES', () => {
    for (const name of TILES) {
      expect(TILE_NAMES).toContain(name)
      const buf = paintTile(name)
      expect(buf).toBeInstanceOf(Uint8ClampedArray)
      expect(buf.length).toBe(BYTES)
    }
    expect(TILE_NAMES.length).toBe(TILES.length)
  })

  it('is deterministic, immutable on return, and throws on unknown tiles', () => {
    const a = paintTile('stone')
    const b = paintTile('stone')
    expect(a).toEqual(b)
    a[0] = (a[0] + 77) & 255
    const c = paintTile('stone')
    expect(c).toEqual(b)
    expect(() => paintTile('nonexistent_tile_xyz')).toThrow()
  })

  it('enforces greyscale, cutout, translucent, and opaque alpha rules', () => {
    for (const name of TILE_NAMES) {
      const buf = paintTile(name)
      const isGrey = GREY_TILES.has(name)
      const isCutout = CUTOUT_TILES.has(name)
      const targetAlpha = TRANSLUCENT_TILES.get(name)

      let opaqueCount = 0
      let clearCount = 0
      for (let i = 0; i < BYTES; i += 4) {
        const r = buf[i]
        const g = buf[i + 1]
        const b = buf[i + 2]
        const a = buf[i + 3]
        if (a > 0) opaqueCount++
        else clearCount++

        if (isCutout) {
          expect(a === 0 || a === 255, `${name} invalid cutout alpha ${a}`).toBe(true)
        } else if (targetAlpha !== undefined) {
          expect(a, `${name} translucent alpha`).toBeGreaterThanOrEqual(targetAlpha - 15)
          expect(a, `${name} translucent alpha`).toBeLessThanOrEqual(targetAlpha + 15)
        } else if (!TINTED_TILES.has(name)) {
          expect(a, `${name} expected opaque alpha 255, got ${a}`).toBe(255)
        }

        if (isGrey && a > 0) {
          expect(r, `${name} grey R===G`).toBe(g)
          expect(g, `${name} grey G===B`).toBe(b)
        }
      }

      expect(opaqueCount, `${name} has visible pixels`).toBeGreaterThan(0)
      if (isCutout) {
        expect(clearCount, `${name} has see-through pixels`).toBeGreaterThan(0)
      }
    }
  })

  it('keeps seams quiet on all repeating tiles', () => {
    for (const name of SEAMLESS_TILES) {
      const buf = paintTile(name)
      const { seamH, innerH, seamV, innerV } = seamStats(buf)
      // Seam difference must stay in line with interior texture contrast
      expect(seamH, `${name} horizontal seam ${seamH.toFixed(1)} vs inner ${innerH.toFixed(1)}`).toBeLessThanOrEqual(
        Math.max(innerH * 1.9 + 8, 28),
      )
      expect(seamV, `${name} vertical seam ${seamV.toFixed(1)} vs inner ${innerV.toFixed(1)}`).toBeLessThanOrEqual(
        Math.max(innerV * 1.9 + 8, 28),
      )
    }
  })

  it('produces a unique image for every tile name', () => {
    const seen = new Map<string, string>()
    for (const name of TILE_NAMES) {
      const key = bufKey(paintTile(name))
      expect(seen.has(key), `duplicate tile image: ${name} === ${seen.get(key)}`).toBe(false)
      seen.set(key, name)
    }
  })
})

describe('farm and fishing pictures', () => {
  const names = ['carrot', 'potato', 'beetroot', 'beetroot_seeds', 'pumpkin_seeds', 'melon_seeds', 'melon_slice', 'sugar', 'baked_potato', 'cookie',
    'pumpkin_pie', 'beetroot_soup', 'vegetable_stew', 'golden_carrot', 'fishing_rod', 'silverfin', 'cooked_silverfin', 'mudgill', 'cooked_mudgill']
  it('paints each by key with binary alpha and no two alike', () => {
    const seen = new Set<string>()
    for (const n of names) {
      const b = paintItem(n)
      for (let i = 3; i < BYTES; i += 4) expect(b[i] === 0 || b[i] === 255, n).toBe(true)
      seen.add(bufKey(b))
    }
    expect(seen.size).toBe(names.length)
  })
  it('the cookie is a round disc with dark chips, not a lump like the potato', () => {
    const b = paintItem('cookie'), solid: number[][] = []
    for (let y = 0; y < 16; y++) for (let x = 0; x < 16; x++) if (b[(y * 16 + x) * 4 + 3]) solid.push([x, y])
    const w = Math.max(...solid.map(p => p[0])) - Math.min(...solid.map(p => p[0])) + 1
    const h = Math.max(...solid.map(p => p[1])) - Math.min(...solid.map(p => p[1])) + 1
    expect(Math.abs(w - h)).toBeLessThanOrEqual(1)
    // a disc fills about pi/4 of its box; the potato does not
    expect(solid.length / (w * h)).toBeGreaterThan(.72)
    const dark = solid.filter(([x, y]) => b[(y * 16 + x) * 4] < 80).length
    expect(dark).toBeGreaterThan(10)
    expect(bufKey(b)).not.toBe(bufKey(paintItem('baked_potato')))
  })
  it('crop stages differ and keep real see-through pixels', () => {
    for (const k of ['carrots', 'potatoes', 'beetroots', 'stem']) {
      const imgs = [0, 1, 2, 3].map(i => paintTile(`${k}_${i}`))
      expect(new Set(imgs.map(bufKey)).size).toBe(4)
      for (const b of imgs) expect([...b].some((v, i) => i % 4 === 3 && v === 0)).toBe(true)
    }
  })
})

describe('boat, saddle, paper, map, compass and clock pictures', () => {
  const keys = ['oak_boat', 'birch_boat', 'spruce_boat', 'cart', 'chest_cart', 'saddle', 'paper', 'empty_map', 'map', 'compass', 'clock']
  it('paints every new key with binary alpha, something in it, and no two alike', () => {
    const seen = new Set<string>()
    for (const k of keys) {
      const b = paintItem(k)
      let solid = 0
      for (let i = 3; i < BYTES; i += 4) {
        expect(b[i] === 0 || b[i] === 255, k).toBe(true)
        if (b[i]) solid++
      }
      expect(solid, k).toBeGreaterThan(30)
      seen.add(bufKey(b))
    }
    expect(seen.size).toBe(keys.length)
  })
  it('paints the cart and the chest cart in iron with the same size and look as a boat icon', () => {
    const a = paintItem('cart'), b = paintItem('chest_cart'), boat = paintItem('oak_boat')
    let solid = [0, 0, 0]
    for (let i = 3; i < BYTES; i += 4) { if (a[i]) solid[0]++; if (b[i]) solid[1]++; if (boat[i]) solid[2]++ }
    expect(a.length).toBe(boat.length)
    expect(solid[1]).toBeGreaterThan(solid[0])
    expect(Math.abs(solid[0] - solid[2])).toBeLessThan(solid[2])
    // the plain cart is iron grey all over
    for (let i = 0; i < BYTES; i += 4) if (a[i + 3]) expect(Math.abs(a[i] - a[i + 2])).toBeLessThan(40)
  })
  it('keeps the three boats the colour of their planks', () => {
    const mean = (k: string) => { const b = paintItem(k); let r = 0, n = 0; for (let i = 0; i < BYTES; i += 4) if (b[i + 3]) { r += b[i] + b[i + 1] + b[i + 2]; n++ } return r / n }
    expect(mean('birch_boat')).toBeGreaterThan(mean('oak_boat'))
    expect(mean('oak_boat')).toBeGreaterThan(mean('spruce_boat'))
  })
  it('the map shows drawn land the empty map does not', () => {
    const green = (k: string) => { const b = paintItem(k); let n = 0; for (let i = 0; i < BYTES; i += 4) if (b[i + 3] && b[i + 1] > b[i] + 30 && b[i + 1] > b[i + 2] + 30) n++; return n }
    expect(green('map')).toBeGreaterThan(6)
    expect(green('empty_map')).toBe(0)
  })
  it('has 16 compass and 16 clock frames that all differ', () => {
    expect(COMPASS_FRAMES).toBe(16)
    expect(CLOCK_FRAMES).toBe(16)
    const compass = Array.from({ length: COMPASS_FRAMES }, (_, f) => bufKey(paintItem(compassKey(f))))
    const clock = Array.from({ length: CLOCK_FRAMES }, (_, f) => bufKey(paintItem(clockKey(f))))
    expect(new Set(compass).size).toBe(16)
    expect(new Set(clock).size).toBe(16)
    expect(() => paintItem(compassKey(16))).toThrow()
  })
  it('the compass needle turns by 22.5 degrees a frame', () => {
    // The red end is the reddest pixel cluster; its angle from the centre must grow by a step each frame.
    const angle = (f: number) => {
      const b = paintItem(compassKey(f)); let sx = 0, sy = 0, n = 0
      for (let y = 0; y < 16; y++) for (let x = 0; x < 16; x++) {
        const o = (y * 16 + x) * 4
        if (b[o + 3] && b[o] > 190 && b[o + 1] < 70 && Math.hypot(x - 7.5, y - 7.5) > 2) { sx += x + 0.5 - 8; sy += y + 0.5 - 8; n++ }
      }
      expect(n).toBeGreaterThan(1)
      return Math.atan2(sx, -sy)
    }
    for (let f = 0; f < 4; f++) {
      const want = (f * Math.PI) / 8
      expect(Math.abs(Math.atan2(Math.sin(angle(f) - want), Math.cos(angle(f) - want)))).toBeLessThan(0.45)
    }
  })
  it('the clock face is bright at noon and dark at midnight', () => {
    const light = (f: number) => { const b = paintItem(clockKey(f)); return b[(8 * 16 + 8) * 4] + b[(8 * 16 + 8) * 4 + 1] + b[(8 * 16 + 8) * 4 + 2] }
    expect(light(0)).toBeGreaterThan(light(8) * 2)
  })
})

describe('cart models', () => {
  it('give every box a painted, opaque tile on every face, as big in the model as the box face', () => {
    for (const kind of ['cart', 'chest_cart'] as const) {
      for (const box of CREATURE_MODELS[kind]) {
        expect(box.tile).toBe(`${kind}:${box.name}`)
        for (const face of BOX_FACES) {
          const [fw, fh] = faceDims(kind, box.name, face)
          const want = face === 'top' || face === 'bottom' ? [box.w, box.d] : face === 'left' || face === 'right' ? [box.d, box.h] : [box.w, box.h]
          expect([fw, fh]).toEqual(want)
          const b = paintSkin(kind, box.name, face)
          let flat = true
          for (let i = 3; i < BYTES; i += 4) { expect(b[i]).toBe(255); if (b[i - 3] !== b[0] || b[i - 2] !== b[1]) flat = false }
          expect(flat, `${kind}:${box.name}:${face}`).toBe(false)
        }
      }
    }
  })
  it('sizes the tub about a block wide and 0.7 high, with four wheels, and only the chest cart has a chest', () => {
    for (const kind of ['cart', 'chest_cart'] as const) {
      const m = CREATURE_MODELS[kind]
      const lo = Math.min(...m.map(b => b.x)), hi = Math.max(...m.map(b => b.x + b.w))
      expect(hi - lo).toBeLessThanOrEqual(16)
      expect(Math.max(...m.map(b => b.y + b.h))).toBeCloseTo(11, 5)
      expect(Math.min(...m.map(b => b.y))).toBe(0)
      expect(m.filter(b => b.name.startsWith('wheel_')).length).toBe(4)
      for (const b of m) { expect(b.x).toBeGreaterThanOrEqual(-8); expect(b.x + b.w).toBeLessThanOrEqual(8); expect(b.z).toBeGreaterThanOrEqual(-8); expect(b.z + b.d).toBeLessThanOrEqual(8) }
    }
    const chest = CREATURE_MODELS.chest_cart.find(b => b.name === 'chest')!, floor = CREATURE_MODELS.chest_cart.find(b => b.name === 'floor')!
    expect(CREATURE_MODELS.cart.some(b => b.name === 'chest')).toBe(false)
    // the chest sits inside the walls, on the floor, below the rim
    expect(chest.y).toBe(floor.y + floor.h)
    expect(chest.y + chest.h).toBeLessThan(11)
    expect(chest.x).toBeGreaterThan(-6.25)
    expect(chest.x + chest.w).toBeLessThan(6.25)
  })
  it('has no water inside: walls rise above the floor by the lid height and nothing is open below the rim', () => {
    for (const kind of ['cart', 'chest_cart'] as const) {
      const m = CREATURE_MODELS[kind], floor = m.find(b => b.name === 'floor')!, wall = m.find(b => b.name === 'side_l')!
      expect(floor.y + floor.h * HULLS[kind]!).toBeCloseTo(wall.y + wall.h, 5)
      for (const n of ['side_r', 'side_l', 'stern', 'bow']) expect(m.find(b => b.name === n)!.y).toBe(floor.y + floor.h)
    }
  })
})

describe('boat and horse models', () => {
  it('give every box a tile for every face and coat, painted opaque, never alike across coats', () => {
    for (const kind of ['boat', 'horse'] as const) {
      const coats = COAT_VARIANTS[kind]!
      expect(coats.length).toBeGreaterThanOrEqual(3)
      for (const box of CREATURE_MODELS[kind]) {
        expect(box.tile).toBe(`${kind}:${box.name}`)
        for (const face of BOX_FACES) {
          const [fw, fh] = faceDims(kind, box.name, face)
          expect(fw).toBeGreaterThan(0)
          expect(fh).toBeGreaterThan(0)
          for (const coat of coats) {
            const b = paintSkin(kind, box.name, face, coat)
            expect(b.length).toBe(BYTES)
            for (let i = 3; i < BYTES; i += 4) expect(b[i]).toBe(255)
          }
        }
      }
      for (const part of ['body', 'floor'].filter(p => CREATURE_MODELS[kind].some(b => b.name === p))) {
        const set = new Set(coats.map(c => bufKey(paintSkin(kind, part, 'top', c))))
        expect(set.size, `${kind} ${part} coats`).toBe(coats.length)
      }
    }
  })
  it('sizes the boat as a low open hull and the horse with long neck, ears, mane, tail and four legs', () => {
    const boat = CREATURE_MODELS.boat
    const wide = Math.max(...boat.map(b => b.x + b.w)) - Math.min(...boat.map(b => b.x))
    const high = Math.max(...boat.map(b => b.y + b.h))
    expect(wide).toBeGreaterThanOrEqual(14)
    expect(high).toBeLessThanOrEqual(7)
    expect(boat.some(b => b.name === 'seat')).toBe(true)
    expect(boat.some(b => b.name.startsWith('leg_'))).toBe(false)
    const horse = CREATURE_MODELS.horse.map(b => b.name)
    for (const n of ['leg_fr', 'leg_fl', 'leg_br', 'leg_bl', 'neck', 'head', 'ear_r', 'ear_l', 'mane', 'tail', 'saddle', 'stirrup_r', 'stirrup_l']) expect(horse).toContain(n)
    const legs = CREATURE_MODELS.horse.filter(b => b.name.startsWith('leg_'))
    expect(Math.min(...legs.map(b => b.h))).toBeGreaterThanOrEqual(12)
  })
  it('paints a face by its size in the model: planks 2 units apart whatever the face', () => {
    expect(faceDims('boat', 'side_r', 'right')).toEqual([22, 4])
    expect(faceDims('horse', 'leg_fr', 'front')).toEqual([3, 14])
    const b = paintSkin('boat', 'side_r', 'right', 'oak')
    // 4 units over 16 rows: a seam at the top of each 2-unit board, so rows 0 and 8, not row 4 or 12
    const lum = (y: number) => { let t = 0; for (let x = 8; x < 16; x++) t += b[(y * 16 + x) * 4] + b[(y * 16 + x) * 4 + 1]; return t }
    expect(lum(0)).toBeLessThan(lum(4))
    expect(lum(8)).toBeLessThan(lum(4))
    expect(lum(8)).toBeLessThan(lum(12))
  })
  it('paints the seated thigh as trousers and the shin as trousers ending in the shoe', () => {
    const px = (b: Uint8ClampedArray, y: number) => [b[(y * 16 + 8) * 4], b[(y * 16 + 8) * 4 + 1], b[(y * 16 + 8) * 4 + 2]]
    const thigh = paintSkin('player', 'thigh_r', 'front'), shin = paintSkin('player', 'shin_r', 'front')
    for (const y of [0, 7, 15]) expect(px(thigh, y)[2]).toBeGreaterThan(px(thigh, y)[0])
    expect(px(shin, 0)[2]).toBeGreaterThan(px(shin, 0)[0])
    const sum = (a: number[]) => a[0] + a[1] + a[2]
    expect(sum(px(shin, 12))).toBeLessThan(sum(px(shin, 0)))
  })
})

describe('Dominikraft items and HUD', () => {
  const PLAN_BASE_ITEMS = [
    'stick', 'coal', 'charcoal', 'iron_ingot', 'gold_ingot', 'diamond', 'leather', 'feather',
    'string', 'bone', 'gunpowder', 'flint', 'wheat', 'seeds', 'bread', 'apple', 'golden_apple',
    'pork', 'cooked_pork', 'beef', 'cooked_beef', 'mutton', 'cooked_mutton', 'chicken',
    'cooked_chicken', 'rotten_meat', 'egg', 'bucket', 'water_bucket', 'lava_bucket',
    'milk_bucket', 'flint_and_steel', 'shears', 'bow', 'arrow', 'bone_meal', 'bowl',
    'mushroom_stew',
  ]
  const TOOL_MATS = ['wood', 'stone', 'iron', 'gold', 'diamond']
  const TOOL_KINDS = ['sword', 'pickaxe', 'axe', 'shovel', 'hoe']
  const ARMOUR_MATS = ['leather', 'iron', 'gold', 'diamond']
  const ARMOUR_PIECES = ['helmet', 'chestplate', 'leggings', 'boots']
  const PLAN_HUD = [
    'heart_full', 'heart_half', 'heart_empty',
    'food_full', 'food_half', 'food_empty',
    'armour_full', 'armour_half', 'armour_empty',
    'bubble', 'crosshair', 'slot', 'selected_slot',
    'pad_up', 'pad_down', 'pad_left', 'pad_right', 'pad_upleft', 'pad_upright', 'pad_sneak', 'pad_more', 'pad_jump',
  ]

  it('paints every plan item with binary alpha and unique artwork', () => {
    const expected = [
      ...PLAN_BASE_ITEMS,
      ...TOOL_MATS.flatMap(m => TOOL_KINDS.map(k => `${m}_${k}`)),
      ...ARMOUR_MATS.flatMap(m => ARMOUR_PIECES.map(p => `${m}_${p}`)),
    ]
    expect(ITEM_NAMES.length).toBe(expected.length)
    const seen = new Map<string, string>()
    for (const name of expected) {
      expect(ITEM_NAMES).toContain(name)
      const buf = paintItem(name)
      expect(buf.length).toBe(BYTES)
      expect(paintItem(name)).toEqual(buf)
      let solid = 0
      for (let i = 3; i < BYTES; i += 4) {
        expect(buf[i] === 0 || buf[i] === 255, `${name} alpha ${buf[i]}`).toBe(true)
        if (buf[i] === 255) solid++
      }
      expect(solid, `${name} non-empty`).toBeGreaterThan(8)
      const key = bufKey(buf)
      expect(seen.has(key), `duplicate item ${name} === ${seen.get(key)}`).toBe(false)
      seen.set(key, name)
    }
    expect(paintItem('wooden_pickaxe')).toEqual(paintItem('wood_pickaxe'))
    expect(() => paintItem('unknown_item_xyz')).toThrow()
  })

  it('paints every HUD icon with valid alpha and unique artwork', () => {
    const seen = new Map<string, string>()
    for (const name of PLAN_HUD) {
      expect(HUD_NAMES).toContain(name)
      const buf = paintHud(name)
      expect(buf.length).toBe(BYTES)
      let solid = 0
      for (let i = 3; i < BYTES; i += 4) {
        expect(buf[i] === 0 || buf[i] === 255, `${name} alpha ${buf[i]}`).toBe(true)
        if (buf[i] === 255) solid++
      }
      expect(solid).toBeGreaterThan(4)
      const key = bufKey(buf)
      expect(seen.has(key), `duplicate hud ${name} === ${seen.get(key)}`).toBe(false)
      seen.set(key, name)
    }
    expect(paintHud('armor_full')).toEqual(paintHud('armour_full'))
    expect(() => paintHud('unknown_hud_xyz')).toThrow()
  })
})

describe('Dominikraft creature models and skins', () => {
  it('defines chunky box models for player and all creatures with signature parts', () => {
    expect(CREATURE_NAMES.length).toBe(18)
    for (const c of CREATURE_NAMES) {
      const boxes = getModel(c)
      expect(boxes.length).toBeGreaterThanOrEqual(4)
      for (const b of boxes) {
        expect(b.w).toBeGreaterThan(0)
        expect(b.h).toBeGreaterThan(0)
        expect(b.d).toBeGreaterThan(0)
        expect(b.pivot.length).toBe(3)
        expect(b.tile).toContain(c)
      }
    }
    expect(getModel('goat').some(b => b.name.includes('scarf'))).toBe(true)
    expect(getModel('capybara').some(b => b.name.includes('mandarin'))).toBe(true)
    expect(getModel('fizzler').some(b => b.name.includes('fuse'))).toBe(true)
  })

  it('paints distinct opaque faces for every creature and coat variant', () => {
    const frontFaces = new Set<string>()
    for (const c of CREATURE_NAMES) {
      const boxes = getModel(c)
      const facePart = boxes.find(b => b.name === 'head') ?? boxes[0]
      const front = paintSkin(c, facePart.name, 'front')
      expect(front.length).toBe(BYTES)
      frontFaces.add(bufKey(front))

      for (const b of boxes) {
        for (const face of BOX_FACES) {
          const buf = paintSkin(c, b.name, face)
          expect(buf.length).toBe(BYTES)
          for (let i = 3; i < BYTES; i += 4) {
            expect(buf[i]).toBe(255)
          }
        }
      }
    }
    expect(frontFaces.size).toBe(CREATURE_NAMES.length)

    for (const c of ['sheep', 'cat', 'dog', 'goat', 'chicken', 'villager'] as const) {
      const variants = COAT_VARIANTS[c] ?? []
      expect(variants.length).toBeGreaterThanOrEqual(4)
      const bodyKeys = new Set<string>()
      for (const v of variants) {
        const a = paintSkin(c, 'body', 'front', v)
        const b = paintSkin(`${c}:${v}`, 'body', 'front')
        expect(a).toEqual(b)
        bodyKeys.add(bufKey(a))
      }
      expect(bodyKeys.size, `${c} variants distinct`).toBe(variants.length)
    }
  })
})

interface MockNode {
  connected: boolean
  stopped?: boolean
  onended: (() => void) | null
  connect: (dest: unknown) => unknown
  disconnect: () => void
  start?: () => void
  stop?: () => void
}

function makeMockAudioContext() {
  const nodes: MockNode[] = []
  let now = 1.0
  const makeParam = () => ({
    value: 0,
    setValueAtTime: vi.fn(),
    linearRampToValueAtTime: vi.fn(),
    exponentialRampToValueAtTime: vi.fn(),
    setTargetAtTime: vi.fn(),
    cancelScheduledValues: vi.fn(),
  })
  const makeNode = (stoppable = false) => {
    const n: MockNode & Record<string, unknown> = {
      connected: false,
      stopped: false,
      onended: null,
      connect(dest: unknown) {
        this.connected = true
        return dest
      },
      disconnect() {
        this.connected = false
      },
    }
    if (stoppable) {
      n.start = vi.fn()
      n.stop = vi.fn(() => {
        n.stopped = true
        if (n.onended) {
          const cb = n.onended
          n.onended = null
          cb()
        }
      })
    }
    nodes.push(n)
    return n
  }
  const ctx = {
    get currentTime() {
      return now
    },
    advance(dt: number) {
      now += dt
    },
    sampleRate: 44100,
    state: 'running',
    destination: { kind: 'dest' },
    resume: vi.fn(() => Promise.resolve()),
    createGain: () => Object.assign(makeNode(false), { gain: makeParam() }),
    createBiquadFilter: () =>
      Object.assign(makeNode(false), { type: 'lowpass', frequency: makeParam(), Q: makeParam() }),
    createDelay: () => Object.assign(makeNode(false), { delayTime: makeParam() }),
    createOscillator: () =>
      Object.assign(makeNode(true), { type: 'sine', frequency: makeParam(), detune: makeParam() }),
    createBuffer: (_ch: number, len: number, sr: number) => {
      const data = new Float32Array(len)
      return { sampleRate: sr, length: len, getChannelData: () => data }
    },
    createBufferSource: () => Object.assign(makeNode(true), { buffer: null, loop: false }),
    nodes,
  }
  return ctx
}

describe('Dominikraft sounds and music', () => {
  afterEach(() => {
    stopAllSounds()
    setAudioContext(null)
    vi.useRealTimers()
  })

  it('plays all kinds, materials, and two creature voice variants while capping at 12 voices without leaks', () => {
    const mock = makeMockAudioContext()
    setAudioContext(mock as unknown as AudioContext)

    for (const mat of SOUND_MATERIALS) {
      expect(play('step', mat, 0.8)).toBe(true)
      expect(play('dig', mat, 0.8)).toBe(true)
      expect(play('break', mat, 0.8)).toBe(true)
      expect(play('place', mat, 0.8)).toBe(true)
    }
    for (const kind of SOUND_KINDS) {
      expect(play(kind, undefined, 0.7)).toBe(true)
      expect(getActiveVoiceCount()).toBeLessThanOrEqual(MAX_VOICES)
    }
    for (const c of CREATURE_VOICES) {
      expect(play(c, '0', 0.8)).toBe(true)
      expect(play(c, '1', 0.8)).toBe(true)
      expect(getActiveVoiceCount()).toBeLessThanOrEqual(MAX_VOICES)
    }

    stopAllSounds()
    expect(getActiveVoiceCount()).toBe(0)
    expect(mock.nodes.every(n => !n.connected)).toBe(true)
  })

  it('runs generative music with start/stop fades and disconnects cleanly', () => {
    vi.useFakeTimers()
    const mock = makeMockAudioContext()
    const music = createMusic(() => mock as unknown as AudioContext)
    expect(music.isPlaying()).toBe(false)
    music.start(0.35)
    expect(music.isPlaying()).toBe(true)
    vi.advanceTimersByTime(6000)
    expect(mock.nodes.length).toBeGreaterThan(2)
    music.setVolume(0.2)
    music.stop(0.2)
    expect(music.isPlaying()).toBe(false)
    vi.advanceTimersByTime(1000)
    expect(mock.nodes.every(n => !n.connected)).toBe(true)
  })
})

describe('Dominikraft naming hygiene', () => {
  it('contains zero forbidden franchise words across art/', () => {
    const dir = path.dirname(fileURLToPath(import.meta.url))
    // Encoded in base64 so the banned words do not appear in this test either.
    const banned = [
      'bWluZWNyYWZ0',
      'bW9qYW5n',
      'Y3JlZXBlcg==',
      'c3RldmU=',
      'bmV0aGVy',
      'ZW5kZXI=',
      'cmVkc3RvbmU=',
    ].map(s => Buffer.from(s, 'base64').toString('utf8'))
    const re = new RegExp(`\\b(${banned.join('|')})\\b|${banned[0]}|${banned[1]}`, 'i')

    for (const file of fs.readdirSync(dir)) {
      if (!file.endsWith('.ts')) continue
      const content = fs.readFileSync(path.join(dir, file), 'utf8')
      expect(re.test(content), `forbidden token found in ${file}`).toBe(false)
      expect(re.test(file), `forbidden token found in filename ${file}`).toBe(false)
    }
  })
})

describe('colour, glass, picture and dye art', () => {
  const names = [
    ...COLOUR_NAMES.map(c => `${c}_glass`),
    ...COLOUR_NAMES.map(c => `${c}_wool`),
    ...PICTURE_NAMES.map(p => `picture_${p}`),
  ]
  it('paints every new tile at 1024 bytes with the right alpha contract', () => {
    for (const n of names) {
      const b = paintTile(n)
      expect(b.length, n).toBe(1024)
      if (n.endsWith('_glass')) {
        // Tinted all over: you look through every part, and the frame is denser than the pane.
        expect(TINTED_TILES.has(n), n).toBe(true)
        const pane = b[(8 * 16 + 8) * 4 + 3], frame = b[3]
        expect(pane, n).toBeGreaterThan(80)
        expect(pane, n).toBeLessThan(150)
        expect(frame, n).toBeGreaterThan(pane + 60)
        for (let i = 3; i < 1024; i += 4) expect(b[i] >= pane && b[i] < 255, n).toBe(true)
      } else for (let i = 3; i < 1024; i += 4) expect(b[i], n).toBe(255)
    }
  })
  it('keeps the 16 wools distinct', () => {
    const seen = new Set<string>()
    for (const c of COLOUR_NAMES) seen.add(Array.from(paintTile(`${c}_wool`).slice(0, 4)).join())
    const avg = COLOUR_NAMES.map(c => {
      const b = paintTile(`${c}_wool`)
      let r = 0, g = 0, bl = 0
      for (let i = 0; i < 1024; i += 4) { r += b[i]; g += b[i + 1]; bl += b[i + 2] }
      return [r / 256, g / 256, bl / 256]
    })
    for (let i = 0; i < 16; i++) for (let j = i + 1; j < 16; j++) {
      const d = Math.hypot(avg[i][0] - avg[j][0], avg[i][1] - avg[j][1], avg[i][2] - avg[j][2])
      expect(d, `${COLOUR_NAMES[i]} vs ${COLOUR_NAMES[j]}`).toBeGreaterThan(25)
    }
  })
  it('paints 16 dye icons', () => {
    expect(DYE_NAMES.length).toBe(16)
    for (const n of DYE_NAMES) expect(paintItem(n).length, n).toBe(1024)
    expect(ITEM_NAMES.some(n => n.endsWith('_dye'))).toBe(false)
  })
})

describe('spark, door, piston and dispenser tiles', () => {
  const names = ['spark_dust', 'spark_dust_on', 'lever', 'spark_torch', 'spark_torch_off', 'spark_block', 'smooth_stone', 'repeater',
    'repeater_on', 'spark_lamp', 'spark_lamp_lit', 'iron_door_lower', 'iron_door_upper', 'iron_trapdoor', 'note_block', 'piston_side',
    'piston_bottom', 'piston_top', 'piston_top_sticky', 'piston_inner', 'dispenser_front', 'dispenser_front_vertical']
  it('paints all of them with something in them, and no two alike', () => {
    const seen = new Set<string>()
    for (const n of names) {
      const b = paintTile(n)
      expect(b.length, n).toBe(1024)
      expect([...b].filter((v, i) => i % 4 === 3 && v === 255).length, n).toBeGreaterThan(20)
      seen.add(bufKey(b))
    }
    expect(seen.size).toBe(names.length)
  })
  it('lets the dust, lever and torches be see-through, and the others stay solid', () => {
    for (const n of ['spark_dust', 'spark_dust_on', 'lever', 'spark_torch', 'spark_torch_off']) expect(CUTOUT_TILES.has(n), n).toBe(true)
    for (const n of names.slice(5, 7)) expect(CUTOUT_TILES.has(n), n).toBe(false)
  })
})

it('shows fresh, chipped and cracked iron above the dark sides',()=>{
  const side=paintTile('anvil')
  const tops=['anvil_top','anvil_chip','anvil_crack'].map(paintTile)
  expect(new Set(side.filter((_,i)=>i%4===0)).size).toBeGreaterThan(6)
  expect(new Set(tops.map(bufKey)).size).toBe(3)
  for(const t of tops) expect(t.reduce((a,b)=>a+b)).toBeGreaterThan(side.reduce((a,b)=>a+b))
})

it('points the copper arrow along the output and marks one dot per delay step',()=>{
  for (const power of [0,16]) for(let d=0;d<4;d++) for(let delay=0;delay<4;delay++) {
    const pixels=paintTile(TILES[faceTile(B.repeater,power|delay<<2|d,3)])
    const red=(x:number,y:number)=>{
      for(let i=0;i<d;i++) [x,y]=[15-y,x]
      return pixels[(y*16+x)*4]
    }
    expect(red(5,6)).toBe(power?244:132)
    expect([1,5,9,13].filter(x=>red(x,11)===(power?206:70))).toHaveLength(delay+1)
  }
})
