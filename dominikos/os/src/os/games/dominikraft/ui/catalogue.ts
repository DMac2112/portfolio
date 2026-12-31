import { B, BLOCKS } from '../core/blocks'
import { FAMILIES } from '../core/families'
import { ITEMS, itemFor, type Item } from '../core/items'

/** The block each new block sits next to in the creative list. */
function anchor(key: string) {
  if (key === 'coloured_glass' || key === 'glass_pane' || key === 'iron_bars') return 'glass'
  if (key === 'coloured_pane') return 'glass_pane'
  if (key === 'wool' || key === 'carpet') return 'black_wool'
  if (key === 'wall_picture') return 'ladder'
  if (key === 'hay' || key === 'cake') return 'wheat'
  if (key === 'lantern' || key === 'flower_pot') return 'torch'
  if (key === 'iron_door' || key === 'iron_trapdoor') return 'iron_bars'
  if (key === 'piston' || key === 'sticky_piston' || key === 'dispenser') return 'furnace'
  if (/rail$/.test(key)) return 'ladder'
  if (/^(spark_|lever|button|pressure_plate|repeater|note_block)/.test(key)) return 'tnt'
  const m = key.replace(/_(slab|stairs|door|trapdoor|fence_gate|fence)$/, '')
  if (/^(oak|birch|spruce)$/.test(m)) return m + '_planks'
  return m === 'stone_brick' ? 'stone_bricks' : m === 'brick' ? 'bricks' : m
}

/** Name filter for the creative list. A search looks through blocks and items together, so "dye" finds the dyes. */
/** The filled map comes only from an empty one, never from the list. */
const offered = (t: Item) => t.id >= 256 && !t.block && t.key !== 'map'

export function findPieces(query: string, items: boolean): Item[] {
  const q = query.trim().toLowerCase()
  const pool = items ? ITEMS.filter(offered) : blockList()
  if (!q) return pool
  const all = [...blockList(), ...ITEMS.filter(offered)]
  return all.filter(t => t.name.toLowerCase().includes(q))
}

/** Blocks for the creative list: ids stay saved bytes, so the new ones are slotted in by material. */
export function blockList(): Item[] {
  const list = BLOCKS.filter(b => b.id && b.id <= B.cage).map(b => b.id)
  // The crop block is only ever planted from a seed, never held, so it is not offered.
  for (const b of BLOCKS.filter(b => b.id > B.cage && b.id !== B.crops && b.id !== B.piston_head)) {
    const a = B[anchor(b.key)]
    let at = list.indexOf(a)
    while (list[at + 1] > B.cage) at++
    const kinds = FAMILIES.find(f => f.key === b.key)?.items.length
    list.splice(at + 1, 0, ...(kinds ? Array.from({ length: kinds }, (_, k) => itemFor(b.id, k << 4)) : [b.id]))
  }
  return list.map(id => ITEMS[id])
}
