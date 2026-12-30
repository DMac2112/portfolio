import { describe, expect, it } from 'vitest'
import { ITEM_NAMES } from '../art/icons'
import { ITEMS } from '../core/items'
import { FENCE_ICONS } from './hand'
import { FENCE0, ICON, STACK_MAX, blockLayers, extraIcons, iconFace, iconLayers } from './stacks'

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
})
