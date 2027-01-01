import { describe, expect, it, vi } from 'vitest'
import { B } from './core/blocks'
import { Chunk } from './core/chunk'
import { BOX } from './core/inventory'
import { I, ITEMS, stack, type Stack } from './core/items'
import { MAX_OFFER_LEVEL, learn, offersFor, priceOf, shelvesAround } from './core/learning'
import { TRADE_OFFERS, performSwap } from './core/swaps'
import { recipes, match } from './core/recipes'
import { powersOf } from './core/powers'
import { initialExperience } from './core/experience'
import { cleanCharacter } from './trust'
import { decode, encode } from './net/wire'
import { solo } from './solo.test-helper'
import { Game } from './game'

const at = { x: 8, y: 5, z: 8 }
function room(shelves = 0) {
  const g = solo({ id: 'p', seed: 9, name: 'Learning', building: false, updated: 0 }, { x: 5.5, y: 5, z: 5.5 })
  for (let cx = -1; cx <= 1; cx++) for (let cz = -1; cz <= 1; cz++) {
    const c = new Chunk(cx, cz)
    c.ids.fill(B.stone, 0, 256 * 5)
    g.world.attach(c)
  }
  g.world.set(at.x, at.y, at.z, B.learning_table)
  const ring = [[-2, -2], [-2, -1], [-2, 0], [-2, 1], [-2, 2], [2, -2], [2, -1], [2, 0], [2, 1], [2, 2], [-1, -2], [0, -2], [1, -2], [-1, 2], [0, 2], [1, 2]]
  for (let i = 0; i < Math.min(shelves, 15); i++) {
    const [dx, dz] = ring[i % 16], dy = i < 16 ? 0 : 1
    g.world.set(at.x + dx, at.y + dy, at.z + dz, B.bookshelf)
  }
  return g
}
const open = (g: ReturnType<typeof room>) => g.life.station(B.learning_table, at)
const put = (g: ReturnType<typeof room>, thing: Stack, ore = 0) => {
  const b = g.data.bag
  b.bench![0] = thing
  b.bench![1] = stack(I.blue_stone, ore || 1)
  if (!ore) b.bench![1] = stack()
  g.life.action({ kind: 'learn', offer: 9 }) // any action refreshes the offers
}
const rich = (g: ReturnType<typeof room>, level: number, seed = 12345) => { g.data.xp = initialExperience({ level, points: 0, seed }) }
const sword = () => stack(I.iron_sword, 1, 3)
const count = (g: ReturnType<typeof room>, id: number) => {
  const b = g.data.bag
  return [...b.pack, ...b.armour, ...b.grid, ...b.bench ?? [], b.cursor].filter(s => s.id === id).reduce((n, s) => n + s.count, 0)
}

describe('the learning table, its stone and shelves', () => {
  it('has the ids, the recipes and the swap the plan names', () => {
    expect(B.learning_table).toBe(126)
    expect(I.blue_stone).toBe(449)
    expect(ITEMS[449]).toMatchObject({ key: 'blue_stone', name: 'Blue stone', stack: 64 })
    const stone = recipes.find(r => r.result.id === I.blue_stone)!
    expect(stone.result.count).toBe(2)
    expect(stone.cells.map(c => c[0])).toEqual([I.blue_dye, I.cobblestone, I.blue_dye])
    const table = recipes.find(r => r.result.id === B.learning_table)!
    expect([table.width, table.height]).toEqual([3, 3])
    expect(table.cells.map(c => c[0])).toEqual([I.paper, I.paper, I.paper, I.diamond, B.bookshelf, I.diamond, I.cobblestone, I.cobblestone, I.cobblestone])
    expect(match([stack(I.paper), stack(I.paper), stack(I.paper), stack(I.diamond), stack(B.bookshelf), stack(I.diamond), stack(I.cobblestone), stack(I.cobblestone), stack(I.cobblestone)])?.result.id).toBe(B.learning_table)
    expect(TRADE_OFFERS.librarian[3]).toEqual({ give: 'paper', giveCount: 20, get: 'blue_stone', getCount: 1 })
    const pack = [stack(I.paper, 20)]
    expect(performSwap(pack, TRADE_OFFERS.librarian[3], 0, () => { throw Error('dropped') })).toBe(true)
    expect(pack[0]).toMatchObject({ id: I.blue_stone, count: 1 })
  })
  it('counts bookshelves two blocks away with air between, at most 15', () => {
    const w = new Map<string, number>()
    const get = (x: number, y: number, z: number) => w.get([x, y, z].join()) ?? 0
    expect(shelvesAround(get, 0, 0, 0)).toBe(0)
    w.set('2,0,0', B.bookshelf); w.set('-2,1,2', B.bookshelf); w.set('1,0,0', B.bookshelf)
    w.set('3,0,0', B.bookshelf) // too far
    expect(shelvesAround(get, 0, 0, 0)).toBe(1) // the one at 1,0,0 is in the way, and -2,1,2 has air at -1,1,1
    w.delete('1,0,0')
    expect(shelvesAround(get, 0, 0, 0)).toBe(2)
    for (let x = -2; x <= 2; x++) for (let z = -2; z <= 2; z++) for (const y of [0, 1]) if (Math.max(Math.abs(x), Math.abs(z)) === 2) w.set([x, y, z].join(), B.bookshelf)
    expect(shelvesAround(get, 0, 0, 0)).toBe(15)
  })
  it('counts the shelves once, when the window opens', () => {
    const g = room(6)
    open(g)
    expect(g.data.bag.shelves).toBe(6)
    g.world.set(at.x + 2, at.y, at.z + 2, 0)
    g.life.action({ kind: 'learn', offer: 0 })
    expect(g.data.bag.shelves).toBe(6)
  })
})

describe('what is offered', () => {
  it('death loses levels without rerolling untaken offers', () => {
    const g = room()
    rich(g, 9)
    open(g)
    put(g, sword(), 2)
    g.hurt(100, 'You fell.')
    expect(g.data.xp).toEqual({ level: 0, points: 0, seed: 12345 })
  })
  it('stays the same until one is taken, then changes', () => {
    const g = room(4)
    open(g)
    rich(g, 20)
    put(g, sword(), 5)
    const first = JSON.stringify(g.data.bag.offers)
    for (let i = 0; i < 3; i++) g.life.action({ kind: 'learn', offer: 9 })
    expect(JSON.stringify(g.data.bag.offers)).toBe(first)
    expect(g.data.bag.offers).toHaveLength(3)
    const seedBefore = g.data.xp.seed
    g.life.action({ kind: 'learn', offer: 0 })
    expect(g.data.xp.seed).not.toBe(seedBefore)
    expect(powersOf(g.data.bag.bench![0])).not.toHaveLength(0)
    // A thing that carries powers already is offered nothing, and a fresh one is offered new things.
    expect(g.data.bag.offers).toEqual([])
    put(g, stack(I.iron_sword), 3)
    expect(JSON.stringify(g.data.bag.offers)).not.toBe(first)
  })
  it('allows higher levels with more shelves, and the shapes follow the plan', () => {
    const mean = (k: number) => {
      let n = 0
      for (let s = 1; s <= 200; s++) n += offersFor(s * 7919, I.iron_pickaxe, k)[2].level
      return n / 200
    }
    expect(mean(15)).toBeGreaterThan(mean(8))
    expect(mean(8)).toBeGreaterThan(mean(0))
    for (let s = 1; s < 200; s++) for (const k of [0, 5, 15]) {
      const o = offersFor(s, I.diamond_boots, k)
      expect(o).toHaveLength(3)
      expect(o[0].level).toBeLessThanOrEqual(o[2].level + 1)
      for (const x of o) { expect(x.level).toBeGreaterThanOrEqual(1); expect(x.level).toBeLessThanOrEqual(MAX_OFFER_LEVEL); expect(x.powers.length).toBeGreaterThan(0) }
    }
    expect(offersFor(1, I.apple, 3)).toEqual([])
    expect(offersFor(1, I.iron_sword, 3)).toEqual(offersFor(1, I.iron_sword, 3))
  })
})

describe('taking an offer', () => {
  it('pays the price once and writes the powers once, whatever the clicks', () => {
    const g = room(3)
    open(g)
    rich(g, 15)
    put(g, sword(), 6)
    const shown = g.data.bag.offers![1]
    const level = g.data.xp.level
    for (let i = 0; i < 5; i++) g.life.action({ kind: 'learn', offer: 1 })
    expect(g.data.bag.bench![0].powers).toEqual(shown.powers)
    expect(g.data.bag.bench![1].count).toBe(6 - priceOf(1))
    expect(g.data.xp.level).toBe(level - priceOf(1))
    g.life.action({ kind: 'learn', offer: 0 })
    g.life.action({ kind: 'learn', offer: 2 })
    expect(g.data.bag.bench![1].count).toBe(4)
    expect(g.data.xp.level).toBe(level - 2)
  })
  it('works with a full bag and gives back on close, or drops, never twice', () => {
    const g = room(2)
    open(g)
    rich(g, 12)
    put(g, sword(), 3)
    g.life.action({ kind: 'learn', offer: 0 })
    for (let i = 0; i < 36; i++) if (!g.data.bag.pack[i].id) g.data.bag.pack[i] = stack(I.cobblestone, 64)
    const dropped: number[] = []
    const spy = vi.spyOn(g.entities, 'drop').mockImplementation((s: Stack) => { dropped.push(s.id) })
    g.life.action({ kind: 'close' })
    g.life.action({ kind: 'close' })
    expect(g.data.bag.bench).toBeUndefined()
    expect(g.data.bag.desk).toBeUndefined()
    expect(g.life.open).toBe(false)
    expect(dropped.filter(id => id === I.iron_sword)).toHaveLength(1)
    expect(dropped.filter(id => id === I.blue_stone)).toHaveLength(1)
    expect(count(g, I.iron_sword)).toBe(0)
    spy.mockRestore()
  })
  it('closing in the middle returns the things to the bag, once', () => {
    const g = room(2)
    open(g)
    rich(g, 12)
    put(g, sword(), 3)
    g.life.action({ kind: 'close' })
    g.life.action({ kind: 'close' })
    expect(count(g, I.iron_sword)).toBe(1)
    expect(count(g, I.blue_stone)).toBe(3)
    g.life.action({ kind: 'learn', offer: 0 })
    expect(g.data.xp.level).toBe(12)
    expect(count(g, I.blue_stone)).toBe(3)
  })
  it('gives two people at the same table separate benches', () => {
    const g = room(5)
    const b = g.game.join('b', 'Other')
    open(g)
    b.life.station(B.learning_table, at)
    rich(g, 20, 1)
    b.data.xp = initialExperience({ level: 20, points: 0, seed: 2 })
    put(g, sword(), 3)
    expect(b.data.bag.bench![0].id).toBe(0)
    b.life.action({ kind: 'learn', offer: 0 })
    expect(count(g, I.blue_stone)).toBe(3)
    expect(g.data.xp.level).toBe(20)
    g.life.action({ kind: 'learn', offer: 0 })
    expect(g.data.xp.level).toBe(19)
    expect(b.data.xp.level).toBe(20)
    expect(b.data.bag.bench![0].powers).toBeUndefined()
  })
  it('does nothing for a forged message', () => {
    const g = room(5)
    open(g)
    rich(g, 20)
    const state = () => JSON.stringify([g.data.bag, g.data.xp])
    // Nothing in the slot.
    g.life.action({ kind: 'learn', offer: 0 })
    const empty = state()
    g.life.action({ kind: 'learn', offer: 1 })
    expect(state()).toBe(empty)
    // A thing, but no blue stone.
    put(g, sword())
    const noStone = state()
    for (const offer of [0, 1, 2, 3, -1, 1.5, NaN]) g.life.action({ kind: 'learn', offer })
    expect(state()).toBe(noStone)
    // Stone, but too few levels for the offer and its price.
    put(g, sword(), 1)
    g.data.xp = initialExperience({ level: 0, points: 0, seed: 12345 })
    const poor = state()
    for (const offer of [0, 1, 2]) g.life.action({ kind: 'learn', offer })
    expect(state()).toBe(poor)
    // Stone for the first only: the others do nothing.
    rich(g, 30)
    const [first, second] = [g.data.bag.offers![0], g.data.bag.offers![1]]
    expect(first && second).toBeTruthy()
    g.life.action({ kind: 'learn', offer: 2 })
    g.life.action({ kind: 'learn', offer: 1 })
    expect(g.data.bag.bench![0].powers).toBeUndefined()
    // Not at a learning table at all.
    g.life.action({ kind: 'close' })
    g.data.bag.cursor = stack()
    const before = JSON.stringify(g.data.xp)
    g.life.action({ kind: 'learn', offer: 0 })
    expect(JSON.stringify(g.data.xp)).toBe(before)
    // The host takes the offer from its own workings: the message holds only a place.
    expect(decode(encode({ kind: 'bag', seq: 1, action: { kind: 'learn', offer: 2 } }))).toMatchObject({ action: { kind: 'learn', offer: 2 } })
    expect(() => encode({ kind: 'bag', seq: 1, action: { kind: 'learn', offer: 3 } })).toThrow()
  })
  it('only takes the stone into the stone place, and a thing that carries powers into the other', () => {
    const g = room()
    open(g)
    g.data.bag.pack[0] = stack(I.apple)
    g.life.action({ kind: 'click', index: 0 })
    g.life.action({ kind: 'click', index: BOX })
    g.life.action({ kind: 'click', index: BOX + 1 })
    expect(g.data.bag.bench!.map(s => s.id)).toEqual([0, 0])
    expect(g.data.bag.cursor.id).toBe(I.apple)
  })
  it('never changes the powers list it was given', () => {
    const list = [4]
    const xp = initialExperience({ level: 9, points: 0, seed: 5 })
    const thing = stack(I.iron_sword, 1, 0)
    const desk = { desk: B.learning_table, bench: [thing, stack(I.blue_stone, 2)], shelves: 0 }
    const offers = offersFor(5, I.iron_sword, 0)
    expect(learn(desk, xp, 0)).toBe(true)
    expect(thing.powers).toEqual(offers[0].powers)
    expect(thing.powers).not.toBe(offers[0].powers)
    expect(list).toEqual([4])
  })
})

describe('older saves and the wire', () => {
  it('reads a save with no seed and no bench', () => {
    const xp = initialExperience({ level: 3, points: 2 })
    expect(xp.seed).toBeGreaterThanOrEqual(0)
    expect(xp.seed).toBeLessThanOrEqual(0xffffffff)
    expect(initialExperience({ level: 3, seed: 77 }).seed).toBe(77)
    expect(initialExperience({ level: 3, seed: -4 }).seed).toBeGreaterThanOrEqual(0)
    expect(initialExperience({ level: 3, seed: 1.5 }).seed % 1).toBe(0)
  })
  it('keeps the bench in a cleaned save and drops offers and nonsense', () => {
    const g = room(3)
    open(g)
    put(g, sword(), 2)
    const state = JSON.parse(JSON.stringify(g.game.snapshot().people.guest))
    const clean = cleanCharacter(state)
    expect(clean.survival!.bag.bench!.map(s => s.id)).toEqual([I.iron_sword, I.blue_stone])
    expect(clean.survival!.bag.desk).toBe(B.learning_table)
    expect(clean.survival!.bag.shelves).toBe(3)
    expect(clean.survival!.bag.offers).toBeUndefined()
    expect(clean.survival!.xp.seed).toBe(g.data.xp.seed)
    state.survival.bag.desk = 5
    expect(cleanCharacter(state).survival!.bag.bench).toBeUndefined()
    delete state.survival.bag.bench; delete state.survival.xp.seed
    const old = cleanCharacter(state).survival!
    expect(old.bag.bench).toBeUndefined()
    expect(old.xp.seed).toBeGreaterThanOrEqual(0)
  })
  it('puts the bench back in the bag when a saved world opens again', () => {
    const g = room(3)
    open(g)
    put(g, sword(), 2)
    const saved = JSON.parse(JSON.stringify(g.game.snapshot()))
    const again = new Game(g.game.info, { x: 5.5, y: 5, z: 5.5 }, saved.world, undefined, undefined, saved.people)
    const p = again.join('local', 'Guest')
    expect(p.data.bag.bench).toBeUndefined()
    expect(count(p as never, I.iron_sword)).toBe(1)
    expect(count(p as never, I.blue_stone)).toBe(2)
  })
  it('clears impossible offers without losing the bench or shifting prices', () => {
    const g = room()
    open(g)
    put(g, sword(), 2)
    const bag = g.data.bag
    bag.offers![1].powers = [255]
    const read = () => decode(encode({ kind: 'bagState', seq: 1, bag, open: true, slots: Array(9).fill(0), counts: Array(9).fill(0) }))
    expect(read()).toMatchObject({ bag: { bench: bag.bench, offers: [] } })
  })
  it('an incomplete table message falls back to the bag', () => {
    const g = room()
    open(g)
    delete g.data.bag.bench
    const m = decode(encode({ kind: 'bagState', seq: 1, bag: g.data.bag, open: true, slots: Array(9).fill(0), counts: Array(9).fill(0) }))
    expect(m?.kind === 'bagState' && m.bag.desk).toBeUndefined()
    expect(m?.kind).toBe('bagState')
  })
  it('sends the bench and the offers over the wire', () => {
    const g = room(4)
    open(g)
    put(g, sword(), 2)
    const m = decode(encode({ kind: 'bagState', seq: 1, bag: g.data.bag, open: true, slots: Array(9).fill(0), counts: Array(9).fill(0) }))
    expect(m).toMatchObject({ kind: 'bagState', bag: { desk: B.learning_table, shelves: 4 } })
    expect((m as { bag: { offers: unknown[] } }).bag.offers).toHaveLength(3)
  })
})
