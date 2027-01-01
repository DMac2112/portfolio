import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { B } from './core/blocks'
import { Chunk } from './core/chunk'
import { encodeChunks } from './core/save'
import { BOX, act, bag, type Action } from './core/inventory'
import { I, assign, slots, stack, store, take, transfer, same, type Stack } from './core/items'
import { plan, recipes } from './core/recipes'
import { random } from './core/noise'
import { P, POWERS, cleanPowers, describe as words, strength } from './core/powers'
import { performSwap, TRADE_OFFERS } from './core/swaps'
import { Game, neutral, type Info } from './game'
import { wildlife } from './wildlife'
import { solo } from './solo.test-helper'
import { cleanCharacter, cleanCommon, cleanStack } from './trust'
import { pack, unpack } from './worldfile'
import { decode, encode, type Message } from './net/wire'

const swift2 = P.swift * 4 + 2, sturdy1 = P.sturdy * 4 + 1
const axe = (powers?: number[], wear = 0) => stack(I.iron_pickaxe, 1, wear, powers)
const spawn = { x: 7.5, y: 4, z: 7.5 }
const info = { id: 'w', seed: 25, name: 'Test', building: false, updated: 0 }
function setup() {
  const g = solo(info, spawn)
  const c = new Chunk(0, 0)
  c.ids.fill(B.dirt, 0, 4 * 256)
  g.world.attach(c)
  return g
}
const drop = () => {}

describe('the power table', () => {
  it('keeps ids in order and gives each power plain words', () => {
    POWERS.forEach((p, i) => expect(p.id).toBe(i))
    expect(POWERS).toHaveLength(15)
    expect(words(axe([swift2]))).toEqual(['Swift 2: digs faster'])
  })
})

describe('cleanPowers', () => {
  it('does not wrap oversized numbers into powers or scan past the save limit', () => {
    expect(cleanPowers(I.iron_pickaxe, [2 ** 32 + swift2])).toBeUndefined()
    expect(cleanPowers(I.iron_pickaxe, [...Array(16).fill(0), swift2])).toBeUndefined()
  })
  it('keeps what fits and cuts the rest', () => {
    expect(cleanPowers(I.iron_pickaxe, [swift2, sturdy1])).toEqual([swift2, sturdy1])
    expect(cleanPowers(I.iron_pickaxe, [99 * 4 + 1])).toBeUndefined()
    expect(cleanPowers(I.iron_pickaxe, [P.keen * 4 + 1])).toBeUndefined() // blades only
    expect(cleanPowers(I.iron_sword, [P.keen * 4 + 1])).toEqual([P.keen * 4 + 1])
    expect(cleanPowers(I.apple, [swift2])).toBeUndefined()
    expect(cleanPowers(I.iron_pickaxe, [P.swift * 4])).toBeUndefined() // strength 0
    expect(cleanPowers(I.iron_pickaxe, [P.whole * 4 + 3])).toEqual([P.whole * 4 + 1]) // over the most
    expect(cleanPowers(I.iron_pickaxe, [swift2, P.swift * 4 + 3])).toEqual([swift2]) // repeat
    expect(cleanPowers(I.iron_pickaxe, [P.plenty * 4 + 1, P.whole * 4 + 1])).toEqual([P.plenty * 4 + 1])
    expect(cleanPowers(I.iron_pickaxe, [P.whole * 4 + 1, P.plenty * 4 + 1])).toEqual([P.whole * 4 + 1])
    expect(cleanPowers(I.iron_boots, [P.feather * 4 + 1, P.fins * 4 + 1, P.sturdy * 4 + 1, P.guard * 4 + 1]))
      .toHaveLength(4)
    expect(cleanPowers(I.iron_helmet, [P.feather * 4 + 1])).toBeUndefined() // boots only
    expect(cleanPowers(I.iron_helmet, [P.gills * 4 + 2])).toEqual([P.gills * 4 + 2])
  })
  it('allows at most four and never throws', () => {
    const many = [P.sturdy, P.guard, P.feather, P.fins].map(p => p * 4 + 1)
    expect(cleanPowers(I.iron_boots, [...many, P.swift * 4 + 1])).toEqual(many)
    for (const junk of [undefined, null, 5, 'x', {}, [NaN], [1.5], [-3], [Infinity], [{}], [[]], Object.create(null)])
      expect(() => cleanPowers(I.iron_pickaxe, junk)).not.toThrow()
    expect(cleanPowers(I.iron_pickaxe, [])).toBeUndefined()
    expect(cleanPowers(0, [swift2])).toBeUndefined()
  })
  it('reads the strength of a power', () => {
    expect(strength(axe([swift2]), P.swift)).toBe(2)
    expect(strength(axe([swift2]), P.sturdy)).toBe(0)
    expect(strength(axe(), P.swift)).toBe(0)
  })
})

describe('stacks', () => {
  it('take, transfer and store keep the powers and never leave stale ones', () => {
    const a = axe([swift2], 5), got = take(a)
    expect(got.powers).toEqual([swift2])
    expect(got.powers).not.toBe([swift2])
    expect(a).toEqual({ id: 0, count: 0, wear: 0 })
    expect(a).not.toHaveProperty('powers')
    const s = axe([swift2], 5), into = slots(3)
    store(s, into)
    expect(into[0]).toEqual(axe([swift2], 5))
    expect(s.id).toBe(0)
    const dst = stack()
    dst.powers = [sturdy1]
    assign(dst, stack(I.apple, 2))
    expect(dst).toEqual({ id: I.apple, count: 2, wear: 0 })
    expect(dst).not.toHaveProperty('powers')
  })
  it('things with different powers never merge', () => {
    expect(same(axe([swift2]), axe([swift2]))).toBe(true)
    expect(same(axe([swift2, sturdy1]), axe([sturdy1, swift2]))).toBe(true)
    expect(same(axe([swift2]), axe())).toBe(false)
    expect(same(axe([swift2]), axe([sturdy1]))).toBe(false)
    const a = stack(I.iron_pickaxe, 1, 0, [swift2]), b = stack(I.iron_pickaxe, 1)
    expect(transfer(a, b)).toBe(0)
    expect(transfer(b, a)).toBe(0)
    expect(a.powers).toEqual([swift2])
  })
})

describe('the bag', () => {
  const click = (b: ReturnType<typeof bag>, index: number, right = false) => act(b, { kind: 'click', index, right }, drop)
  // Two single-count stacks of a stackable thing, to see every merge refuse.
  const arrow = (powers?: number[], count = 1) => stack(I.arrow, count, 0, powers)
  it('click picks up and puts down with powers, and swaps when they differ', () => {
    const b = bag()
    b.pack[0] = axe([swift2], 4)
    b.pack[1] = axe([sturdy1], 4)
    click(b, 0)
    expect(b.cursor).toEqual(axe([swift2], 4))
    click(b, 1)
    expect(b.cursor).toEqual(axe([sturdy1], 4))
    expect(b.pack[1]).toEqual(axe([swift2], 4))
    click(b, 2)
    expect(b.pack[2]).toEqual(axe([sturdy1], 4))
    expect(b.cursor.id).toBe(0)
    expect(b.cursor).not.toHaveProperty('powers')
    expect(b.pack[0]).not.toHaveProperty('powers')
  })
  it('a powered stack and a plain one of the same thing do not merge on click, spread, shift or gather', () => {
    const b = bag()
    b.pack[0] = arrow([swift2], 3)
    b.pack[1] = arrow(undefined, 3)
    b.cursor = arrow(undefined, 2)
    click(b, 0)
    expect(b.cursor.powers).toEqual([swift2])
    expect(b.pack[0]).toEqual(arrow(undefined, 2))
    expect(b.pack[1]).toEqual(arrow(undefined, 3))
    act(b, { kind: 'spread', indices: [1, 5], right: false } as Action, drop)
    expect(b.pack[1]).toEqual(arrow(undefined, 3))
    expect(b.pack[5].id).toBe(I.arrow)
    expect(b.pack[5].powers).toEqual([swift2])
    b.cursor = stack()
    b.pack[20] = arrow([swift2], 1)
    act(b, { kind: 'shift', index: 20 }, drop)
    const total = (powered: boolean) => b.pack.filter(s => s.id === I.arrow && !!s.powers === powered).reduce((n, s) => n + s.count, 0)
    expect(total(true)).toBe(4)
    expect(total(false)).toBe(5)
    b.pack[2] = arrow(undefined, 1)
    act(b, { kind: 'click', index: 2 }, drop)
    act(b, { kind: 'gather', index: 2 }, drop)
    expect(b.cursor.powers).toBeUndefined()
    expect(b.cursor.count).toBe(6)
  })
  it('swap with a hotbar key and close keep powers on everything that returns', () => {
    const b = bag()
    b.pack[0] = axe([swift2])
    b.pack[12] = axe([sturdy1])
    act(b, { kind: 'swap', index: 12, hot: 0 }, drop)
    expect(b.pack[0].powers).toEqual([sturdy1])
    expect(b.pack[12].powers).toEqual([swift2])
    b.cursor = axe([swift2], 3)
    b.grid[0] = axe([sturdy1], 2)
    const dropped: Stack[] = []
    act(b, { kind: 'close' }, s => dropped.push(s))
    const all = [...b.pack, ...dropped].filter(s => s.id)
    expect(all.map(s => s.powers).sort()).toEqual([[sturdy1], [swift2], [sturdy1], [swift2]].sort())
    expect(b.cursor.id).toBe(0)
  })
  it('a chest keeps them in and out', () => {
    const b = bag()
    b.chest = slots(27)
    b.pack[0] = axe([swift2], 7)
    act(b, { kind: 'shift', index: 0 }, drop)
    expect(b.chest[0]).toEqual(axe([swift2], 7))
    click(b, BOX)
    expect(b.cursor).toEqual(axe([swift2], 7))
    expect(b.chest[0]).not.toHaveProperty('powers')
  })
  it('recipe fill never selects a powered bow for the dispenser', () => {
    const recipe = recipes.find(r => r.result.id === B.dispenser)!
    const held = stack(I.bow, 1, 4, [sturdy1])
    const pack = [held, stack(I.cobblestone, 7), stack(I.spark_dust), stack(I.bow)]
    const filled = plan(recipe, pack, 3)!
    expect(filled.grid[4]).toEqual(stack(I.bow))
    expect(filled.rest[0]).toEqual(held)
    expect(plan(recipe, pack.slice(0, 3), 3)).toBeUndefined()
  })
  it('a furnace slot keeps and clears them', () => {
    const b = bag()
    const kiln = { slots: slots(3), burn: 0, duration: 0, cook: 0, recipe: 0 }
    b.kiln = kiln
    const s = stack(I.iron_sword, 1, 0, [P.keen * 4 + 1])
    b.cursor = s
    // A sword is neither fuel nor smeltable: the slot refuses it, the cursor keeps it with its powers.
    click(b, BOX)
    expect(b.cursor.powers).toEqual([P.keen * 4 + 1])
    expect(kiln.slots[0].id).toBe(0)
  })
})

describe('swaps', () => {
  it('a powered stack is not paid away, and the reward carries none', () => {
    const offer = TRADE_OFFERS.farmer[0], give = I[offer.give]
    const pk = slots(36)
    pk[0] = stack(give, offer.giveCount, 0, [swift2])
    expect(performSwap(pk, offer, 0, drop)).toBe(false)
    pk[1] = stack(give, offer.giveCount)
    expect(performSwap(pk, offer, 0, drop)).toBe(true)
    expect(pk[0].powers).toEqual([swift2])
    expect(pk.find(s => s.id === I[offer.get])).not.toHaveProperty('powers')
  })
})

describe('saves', () => {
  it('an old save without powers reads exactly as before', () => {
    const old = { id: I.iron_pickaxe, count: 1, wear: 12 }
    expect(cleanStack(old)).toEqual(old)
    expect(cleanStack(old)).not.toHaveProperty('powers')
    expect(cleanStack({ id: I.apple, count: 3, wear: 0, powers: [] })).toEqual({ id: I.apple, count: 3, wear: 0 })
    const g = setup()
    g.data.bag.pack[0] = stack(I.apple, 3)
    const snap = JSON.parse(JSON.stringify(g.game.snapshot()))
    const c = cleanCharacter(snap.people.guest)
    expect(c.survival!.bag.pack[0]).toEqual({ id: I.apple, count: 3, wear: 0 })
    expect(JSON.stringify(c)).not.toContain('powers')
  })
  it('cuts impossible powers from a saved stack', () => {
    expect(cleanStack({ id: I.iron_pickaxe, count: 1, wear: 0, powers: [swift2, 99 * 4 + 1, P.keen * 4 + 2] }).powers).toEqual([swift2])
    expect(cleanStack({ id: I.apple, count: 1, wear: 0, powers: [swift2] })).not.toHaveProperty('powers')
    expect(() => cleanStack({ id: I.iron_pickaxe, count: 1, powers: 'no' })).not.toThrow()
  })
  it('round trips a bag, a chest and the ground through a save and a world file', async () => {
    const g = setup()
    g.data.bag.pack[0] = axe([swift2, sturdy1], 9)
    g.data.bag.cursor = stack(I.iron_sword, 1, 0, [P.keen * 4 + 3])
    g.game.things.chests['1,2,3'] = slots(27)
    g.game.things.chests['1,2,3'][4] = axe([swift2], 2)
    g.entities.drop(axe([sturdy1], 3), { x: 3, y: 4, z: 3 })
    const snap = g.game.snapshot()
    const via = JSON.parse(JSON.stringify(snap))
    const back = cleanCharacter(via.people.guest)
    expect(back.survival!.bag.pack[0]).toEqual(axe([swift2, sturdy1], 9))
    expect(back.survival!.bag.cursor.powers).toEqual([P.keen * 4 + 3])
    const common = cleanCommon(via.world)
    expect(common.things!.chests['1,2,3'][4]).toEqual(axe([swift2], 2))
    expect(common.things!.entities[0].s.powers).toEqual([sturdy1])
    const area = new Chunk(0, 0)
    area.modified = true; area.ids[0] = 1
    const file = await unpack(await pack({ info: { ...info } as Info, ...snap, chunks: new Map([['0,0', encodeChunks([area])]]) } as never))
    const again = cleanCharacter(JSON.parse(JSON.stringify(file.people.guest)))
    expect(again.survival!.bag.pack[0]).toEqual(axe([swift2, sturdy1], 9))
    expect(cleanCommon(JSON.parse(JSON.stringify(file.world))).things!.chests['1,2,3'][4].powers).toEqual([swift2])
  })
})

describe('the wire', () => {
  const state = (stacks: Partial<Record<number, Stack>>, cursor = stack()): Message => {
    const b = { pack: slots(36), armour: slots(4), cursor, grid: slots(9) }
    for (const [i, s] of Object.entries(stacks)) b.pack[+i] = s!
    return { kind: 'bagState', seq: 1, bag: b, open: true, slots: Array(9).fill(0), counts: Array(9).fill(0) }
  }
  it('sends powers and gets them back, for a bag and the cursor', () => {
    const m = state({ 0: axe([swift2, sturdy1], 5), 3: stack(I.apple, 9) }, stack(I.iron_sword, 1, 0, [P.keen * 4 + 1]))
    expect(decode(encode(m))).toEqual(m)
  })
  it('costs nothing for a stack without powers and little for one with', () => {
    const plain = encode(state({ 0: axe() })).length
    expect(encode(state({ 0: axe([swift2]) })).length).toBe(plain + 2)
    expect(encode(state({ 0: axe([swift2, sturdy1]) })).length).toBe(plain + 3)
    expect(decode(encode(state({ 0: axe() })))).toEqual(state({ 0: axe() }))
  })
  it('cuts impossible powers on the way in, without failing the message', () => {
    const bytes = encode(state({ 0: axe([swift2]) }))
    const i = bytes.lastIndexOf(swift2)
    const forged = bytes.slice()
    forged[i] = 99 * 4 + 1
    const m = decode(forged) as Extract<Message, { kind: 'bagState' }>
    expect(m).toBeDefined()
    expect(m.bag.pack[0]).toEqual(axe())
    expect(m.bag.pack[0]).not.toHaveProperty('powers')
  })
  it('refuses to send more than four', () => {
    expect(() => encode(state({ 0: axe([1, 2, 3, 4, 5]) }))).toThrow()
  })
})

describe('in the world', () => {
  beforeEach(() => { vi.spyOn(Math, 'random').mockImplementation(random(31)) })
  afterEach(() => { vi.restoreAllMocks() })
  it('a thrown thing lands as an item with its powers and is picked up with them', () => {
    const g = setup()
    g.data.bag.pack[0] = axe([swift2, sturdy1], 6)
    g.tick({ ...neutral(), drop: true })
    const e = g.entities.all[0]
    expect(e.s).toEqual(axe([swift2, sturdy1], 6))
    expect(g.data.bag.pack[0].id).toBe(0)
    expect(g.data.bag.pack[0]).not.toHaveProperty('powers')
    e.delay = 0
    for (let i = 0; i < 80 && g.entities.all.length; i++) g.entities.tick()
    expect(g.data.bag.pack.find(s => s.id === I.iron_pickaxe)).toEqual(axe([swift2, sturdy1], 6))
  })
  it('two dropped things with different powers stay two', () => {
    const g = setup()
    g.entities.drop(axe([swift2]), { x: 2, y: 4, z: 2 })
    g.entities.drop(axe([sturdy1]), { x: 2, y: 4, z: 2 })
    for (const e of g.entities.all) e.v = { x: 0, y: 0, z: 0 }
    for (let i = 0; i < 20; i++) g.entities.tick()
    expect(g.entities.all.map(e => e.s.powers)).toEqual([[swift2], [sturdy1]])
  })
  it('dying drops every powered thing with its powers', () => {
    const g = setup()
    g.data.bag.pack[2] = axe([swift2])
    g.data.bag.armour[3] = stack(I.iron_boots, 1, 0, [P.feather * 4 + 2])
    g.data.bag.cursor = stack(I.iron_sword, 1, 0, [P.keen * 4 + 1])
    g.hurt(100, 'You fell.')
    const got = g.entities.all.map(e => e.s.powers).sort()
    expect(got).toEqual([[swift2], [P.feather * 4 + 2], [P.keen * 4 + 1]].sort())
    for (const s of [...g.data.bag.pack, ...g.data.bag.armour, g.data.bag.cursor]) expect(s).not.toHaveProperty('powers')
  })
})

describe('the chest cart', () => {
  const open = { id: 'w', name: 'Field', seed: 782, building: false, updated: 1, open: true, version: 2 } as Info
  function table(common?: ReturnType<typeof cleanCommon>) {
    const g = new Game({ ...open }, { x: 8.5, y: 5, z: 8.5 }, common)
    for (let cx = -2; cx <= 2; cx++) for (let cz = -2; cz <= 2; cz++) {
      const c = new Chunk(cx, cz)
      c.ids.fill(B.stone, 0, 256 * 4)
      c.ids.fill(B.grass, 256 * 4, 256 * 5)
      g.world.attach(c)
    }
    g.creatures = wildlife(g, -2)
    g.join('a', 'Host')
    for (let x = 4; x <= 14; x++) g.world.set(x, 5, 8, B.rail, 1)
    return g
  }
  const carts = (g: Game) => g.creatures!.save().creatures.filter(c => c.kind === 'chest_cart')
  beforeEach(() => { vi.spyOn(Math, 'random').mockImplementation(random(31)) })
  afterEach(() => { vi.restoreAllMocks() })
  it('keeps its powered things through a save, cutting only impossible powers', () => {
    const g = table()
    g.creatures!.moor!({ id: 0, kind: 'chest_cart', coat: 'default', baby: false, babyTicks: 0, tame: false, sitting: false, sheared: false,
      x: 8.5, y: 5 + 1 / 16, z: 8.5, yaw: 0, hp: 3, breedCd: 0, eggTimer: 0 })
    const h = carts(g).at(-1)!
    const places = g.creatures!.chestOf!(h.id)!.slots
    places[5] = axe([swift2, sturdy1], 9)
    places[6] = stack(I.apple, 2)
    const snap = JSON.parse(JSON.stringify(g.snapshot()))
    snap.world.creatures.creatures.find((c: { id: number }) => c.id === h.id).slots[7] = { id: I.iron_pickaxe, count: 1, wear: 0, powers: [swift2, 999] }
    const k = table(cleanCommon(snap.world))
    const kept = carts(k).at(-1)!.slots!
    expect(kept[5]).toEqual(axe([swift2, sturdy1], 9))
    expect(kept[6]).toEqual({ id: I.apple, count: 2, wear: 0 })
    expect(kept[6]).not.toHaveProperty('powers')
    expect(kept[7].powers).toEqual([swift2])
  })
  it('gives its powered things back when it breaks', () => {
    const g = table()
    g.creatures!.moor!({ id: 0, kind: 'chest_cart', coat: 'default', baby: false, babyTicks: 0, tame: false, sitting: false, sheared: false,
      x: 8.5, y: 5 + 1 / 16, z: 8.5, yaw: 0, hp: 3, breedCd: 0, eggTimer: 0 })
    const h = carts(g).at(-1)!
    const places = g.creatures!.chestOf!(h.id)!.slots
    places[5] = axe([swift2, sturdy1], 9)
    for (let i = 0; i < 3; i++) { g.creatures!.hit(h.id, 1, { x: 8, y: 5, z: 8 }); for (let k = 0; k < 12; k++) g.tick(new Map([['a', neutral()]])) }
    expect(carts(g)).toHaveLength(0)
    const back = [...g.entities.all.map(e => e.s), ...g.people.get('a')!.data.bag.pack].find(s => s.id === I.iron_pickaxe)
    expect(back).toEqual(axe([swift2, sturdy1], 9))
    expect(places[5]).toEqual({ id: 0, count: 0, wear: 0 })
    expect(places[5]).not.toHaveProperty('powers')
  })
})
