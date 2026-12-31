import { describe, expect, it } from 'vitest'
import { ITEM_NAMES } from '../art/icons'
import { ITEMS } from '../core/items'
import { FENCE_ICONS } from './hand'
import { CLOCK_FRAMES, COMPASS_FRAMES } from '../art/icons'
import { FENCE0, ICON, STACK_MAX, blockLayers, clockFace, clockLayer, compassFace, compassLayer, extraIcons, iconFace, iconLayers } from './stacks'

describe('two picture stacks', () => {
  it('keeps both under 256 layers', () => {
    expect(blockLayers()).toBeLessThanOrEqual(STACK_MAX)
    expect(iconLayers()).toBeLessThanOrEqual(STACK_MAX)
  })
  it('gives every block-less item past the list its own icon layer, none twice', () => {
    const extras = extraIcons(), seen = new Set<number>()
    for (const e of extras) {
      expect(ITEMS[e.id].block).toBe(0)
      expect(e.layer).toBeGreaterThanOrEqual(FENCE0 + FENCE_ICONS.length)
      expect(seen.has(e.layer)).toBe(false)
      seen.add(e.layer)
      expect(iconFace(e.id, extras)).toBe(ICON + e.layer)
    }
    expect(iconFace(256 + ITEM_NAMES.length - 1)).toBe(ICON + ITEM_NAMES.length - 1)
  })
  it('puts 16 compass and 16 clock frames once after the extras, each in its own layer', () => {
    const last = Math.max(...extraIcons().map(e => e.layer))
    const layers = [...Array.from({ length: COMPASS_FRAMES }, (_, f) => compassLayer(f)), ...Array.from({ length: CLOCK_FRAMES }, (_, f) => clockLayer(f))]
    expect(new Set(layers).size).toBe(32)
    expect(Math.min(...layers)).toBeGreaterThan(last)
    expect(Math.max(...layers)).toBe(iconLayers() - 1)
    expect(compassLayer(16)).toBe(compassLayer(0))
    expect(clockLayer(-1)).toBe(clockLayer(15))
    expect(compassFace(3)).toBe(ICON + compassLayer(3))
    expect(clockFace(3)).toBe(ICON + clockLayer(3))
  })
})
