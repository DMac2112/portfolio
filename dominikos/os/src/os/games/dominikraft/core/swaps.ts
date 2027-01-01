import { I, ITEMS, stack, store, take, type Stack } from './items'

export const VILLAGER_TRADES = ['farmer', 'smith', 'librarian', 'shepherd'] as const
export type VillagerTrade = (typeof VILLAGER_TRADES)[number]

export const MAX_SWAP_USES = 6
/** Length of a villager's use counters. Older saves hold 3; the missing ones count as 0. */
export const SWAP_SLOTS = 6
export const swapUses = (saved?: readonly number[]) =>
  Array.from({ length: SWAP_SLOTS }, (_, i) => Math.min(MAX_SWAP_USES, Math.max(0, Math.floor(Number(saved?.[i])) || 0)))

export interface SwapOffer {
  give: string
  giveCount: number
  get: string
  getCount: number
}

export interface SwapView {
  entityId: number
  trade: VillagerTrade
  uses: number[]
  have?: number[]
}

export const TRADE_LABELS: Record<VillagerTrade, string> = {
  farmer: 'Farmer',
  smith: 'Smith',
  librarian: 'Librarian',
  shepherd: 'Shepherd',
}

/**
 * Three swaps per trade (the farmer has six), built only from existing items/blocks.
 * Designed as a strict DAG with no swap+craft+smelt cycle that creates value out of nothing.
 */
export const TRADE_OFFERS: Record<VillagerTrade, readonly SwapOffer[]> = {
  farmer: [
    { give: 'wheat', giveCount: 4, get: 'bread', getCount: 2 },
    { give: 'seeds', giveCount: 8, get: 'apple', getCount: 1 },
    { give: 'pumpkin', giveCount: 2, get: 'bread', getCount: 2 },
    { give: 'bread', giveCount: 2, get: 'carrot', getCount: 3 },
    { give: 'wheat', giveCount: 6, get: 'melon_seeds', getCount: 2 },
    { give: 'seeds', giveCount: 6, get: 'potato', getCount: 3 },
  ],
  smith: [
    { give: 'coal', giveCount: 6, get: 'iron_ingot', getCount: 1 },
    { give: 'iron_ingot', giveCount: 4, get: 'iron_pickaxe', getCount: 1 },
    { give: 'iron_ingot', giveCount: 24, get: 'diamond', getCount: 1 },
    { give: 'gold_ingot', giveCount: 3, get: 'spark_dust', getCount: 2 },
  ],
  librarian: [
    { give: 'oak_planks', giveCount: 6, get: 'bookshelf', getCount: 1 },
    { give: 'coal', giveCount: 3, get: 'torch', getCount: 8 },
    { give: 'coal', giveCount: 10, get: 'lamp', getCount: 1 },
    { give: 'paper', giveCount: 20, get: 'blue_stone', getCount: 1 },
  ],
  shepherd: [
    { give: 'string', giveCount: 3, get: 'white_wool', getCount: 1 },
    { give: 'white_wool', giveCount: 4, get: 'bed', getCount: 1 },
    { give: 'leather', giveCount: 4, get: 'leather_chestplate', getCount: 1 },
    { give: 'leather', giveCount: 12, get: 'saddle', getCount: 1 },
  ],
}

export function isVillagerTrade(s: string): s is VillagerTrade {
  return (VILLAGER_TRADES as readonly string[]).includes(s)
}

export function countInPack(pack: readonly Stack[], itemId: number): number {
  let n = 0
  for (let i = 0; i < pack.length; i++) {
    if (pack[i].id === itemId && !pack[i].powers) n += pack[i].count
  }
  return n
}

export function canAffordSwap(pack: readonly Stack[], offer: SwapOffer, uses: number): boolean {
  if (uses >= MAX_SWAP_USES) return false
  const giveId = I[offer.give]
  const getId = I[offer.get]
  if (!giveId || !getId || !ITEMS[giveId] || !ITEMS[getId]) return false
  return countInPack(pack, giveId) >= offer.giveCount
}

/**
 * Executes a swap on `pack`, dropping overflow via `drop` if bag is completely full.
 * Returns true if the swap succeeded.
 */
export function performSwap(
  pack: Stack[],
  offer: SwapOffer,
  uses: number,
  drop: (s: Stack) => void,
): boolean {
  if (!canAffordSwap(pack, offer, uses)) return false
  const giveId = I[offer.give]
  const getId = I[offer.get]
  let need = offer.giveCount
  for (let i = 0; i < pack.length && need > 0; i++) {
    if (pack[i].id !== giveId || pack[i].powers) continue
    const taken = take(pack[i], need)
    need -= taken.count
  }
  const reward = stack(getId, offer.getCount)
  store(reward, pack)
  if (reward.id && reward.count > 0) drop(reward)
  return true
}
