import { B, BLOCKS } from '../core/blocks'
import { ITEMS, type Item } from '../core/items'

/** The block each new block sits next to in the creative list. */
function anchor(key: string) {
  if (key === 'glass_pane' || key === 'iron_bars') return 'glass'
  if (key === 'lantern' || key === 'flower_pot') return 'torch'
  const m = key.replace(/_(slab|stairs|door|trapdoor|fence_gate|fence)$/, '')
  if (/^(oak|birch|spruce)$/.test(m)) return m + '_planks'
  return m === 'stone_brick' ? 'stone_bricks' : m === 'brick' ? 'bricks' : m
}

/** Blocks for the creative list: ids stay saved bytes, so the new ones are slotted in by material. */
export function blockList(): Item[] {
  const list = BLOCKS.filter(b => b.id && b.id <= B.cage).map(b => b.id)
  for (const b of BLOCKS.filter(b => b.id > B.cage)) {
    const a = B[anchor(b.key)]
    let at = list.indexOf(a)
    while (list[at + 1] > B.cage) at++
    list.splice(at + 1, 0, b.id)
  }
  return list.map(id => ITEMS[id])
}
