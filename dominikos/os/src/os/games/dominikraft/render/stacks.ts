import { ITEM_NAMES } from '../art/icons'
import { TILES } from '../core/blocks'
import { ITEMS } from '../core/items'
import { FENCE_ICONS, HAND_TILES } from './hand'

/** Two picture stacks: block tiles (the mesh packs the tile in 8 bits) and everything else. */
export const ICON = 1024 // a face value from this up is a layer of the second stack
export const STACK_MAX = 256
export const ORBS = ITEM_NAMES.length, FLAME = ORBS + 3, HEART = ORBS + 4, HAND0 = ORBS + 5, FENCE0 = HAND0 + HAND_TILES

/** Items past the fixed list that are no block (dyes and the like): painted by their key, found by id. */
export function extraIcons(): { id: number; key: string; layer: number }[] {
  const out: { id: number; key: string; layer: number }[] = []
  for (let id = 256 + ITEM_NAMES.length; id < ITEMS.length; id++) {
    const it = ITEMS[id]
    if (it && !it.block) out.push({ id, key: it.key, layer: FENCE0 + FENCE_ICONS.length + out.length })
  }
  return out
}
export const blockLayers = () => TILES.length
export const iconLayers = () => FENCE0 + FENCE_ICONS.length + extraIcons().length

/** Face value for an item id with no block: its icon layer in the second stack, or -1. */
export function iconFace(id: number, extras = extraIcons()): number {
  if (id >= 256 && id < 256 + ITEM_NAMES.length) return ICON + id - 256
  const e = extras.find(x => x.id === id)
  return e ? ICON + e.layer : -1
}
