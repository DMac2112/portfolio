import { afterEach, describe, expect, it, vi } from 'vitest'
import { B, kindMeta } from './core/blocks'
import { Chunk } from './core/chunk'
import { CROPS } from './core/families'
import { I, ITEMS, itemFor, stack, slots } from './core/items'
import { loot } from './core/mining'
import { match, recipes } from './core/recipes'
import { act, bag, GRID, RESULT } from './core/inventory'
import { fire, furnace, smelt } from './core/furnace'
import { randomTick, trample } from './core/simulation'
import { MILESTONES } from './core/milestones'
import { body } from './core/physics'
import { hazards, vitals } from './core/vitals'
import { Creatures, CREATURE_SPECS, type CreatureHooks, type PlayerInfo, type SavedCreature } from './creatures'
import { SWAP_SLOTS, TRADE_OFFERS } from './core/swaps'
import { neutral } from './game'
import { place } from './building'
import { solo } from './solo.test-helper'
import { World } from './core/world'

afterEach(() => { vi.restoreAllMocks() })

const info = { id: 'farm', seed: 5, name: 'Farm', building: false, updated: 0 }
const fresh = () => {
  const g = solo(info, { x: 12.5, y: 4, z: 12.5 })
  const c = new Chunk(0, 0)
  c.ids.fill(B.dirt, 0, 4 * 256)
  g.world.attach(c)
  return g
}
const normals = [[-1,0,0],[1,0,0],[0,-1,0],[0,1,0],[0,0,-1],[0,0,1]]
const hitOf = (x: number, y: number, z: number, face: number) => {
  const [nx, ny, nz] = normals[face]
  return { x, y, z, face, distance: 2, normal: { x: nx, y: ny, z: nz }, point: { x: x + .5 + nx / 2, y: y + .5 + ny / 2, z: z + .5 + nz / 2 } }
}
const cell = (id: number) => ({ id, count: 1, wear: 0 })
const sum = (list: { id: number; count: number }[]) => Object.fromEntries(list.map(s => [s.id, s.count]))
const KINDS = CROPS.length
const SEED_OF = [I.carrot, I.potato, I.beetroot_seeds, I.pumpkin_seeds, I.melon_seeds]
const rngOf = (v: number) => () => v

/** Farmland at (x,3,z) with air above and light on top. */
function field(g: ReturnType<typeof fresh>, x = 3, z = 3, wet = 0) {
  g.world.set(x, 3, z, B.farmland, wet)
  return { x, y: 4, z }
}
const use = (g: ReturnType<typeof fresh>, h: ReturnType<typeof hitOf>, s: ReturnType<typeof stack>, sneak = false) =>
  (((g.use as unknown as { delay: number }).delay = 0), g.use).run({ ...neutral(), place: true, sneak }, { hit: h, target: g.world.get(h.x, h.y, h.z), eye: { x: 12.5, y: 5.6, z: 12.5 }, day: .3, underwater: false } as never, s)

describe('item ids', () => {
  it('are fixed from 415 in the agreed order', () => {
    const keys = ['carrot','potato','beetroot','beetroot_seeds','pumpkin_seeds','melon_seeds','melon_slice','sugar','baked_potato',
      'cookie','pumpkin_pie','beetroot_soup','vegetable_stew','golden_carrot','fishing_rod','silverfin','cooked_silverfin','mudgill','cooked_mudgill']
    keys.forEach((k, i) => expect(I[k]).toBe(415 + i))
    expect(ITEMS[I.vegetable_stew].name).toBe('Root stew')
    expect(ITEMS[I.silverfin].name).toBe('Raw silverfin')
    expect(I.hay).toBe(106)
    expect(I.cake).toBe(107)
    expect(ITEMS[I.fishing_rod]).toMatchObject({ stack: 1, uses: 64 })
  })
})

describe('planting', () => {
  for (let k = 0; k < KINDS; k++) it(`plants ${CROPS[k]} from ${ITEMS[SEED_OF[k]].key} on farmland, not on dirt`, () => {
    const g = fresh(), at = field(g)
    const s = stack(SEED_OF[k], 3)
    expect(use(g, hitOf(5, 3, 5, 3), s)).toBe(true)
    expect(g.world.get(5, 4, 5)).toBe(0)
    g.data.bag.pack[0] = s
    use(g, hitOf(at.x, 3, at.z, 3), s)
    expect(g.world.get(at.x, 4, at.z)).toBe(B.crops)
    expect(g.world.meta(at.x, 4, at.z)).toBe(kindMeta(k))
    expect(s.count).toBe(2)
    // a second seed does not go on top of a crop
    use(g, hitOf(at.x, 3, at.z, 3), s)
    expect(s.count).toBe(2)
  })
  it('eats a carrot when not aimed at farmland', () => {
    const g = fresh(), s = stack(I.carrot, 2)
    g.data.body.food = 5
    for (let i = 0; i < 40; i++) use(g, hitOf(5, 3, 5, 3), s)
    expect(s.count).toBe(1)
    expect(g.data.body.food).toBe(8)
  })
})

describe('crops grow and drop', () => {
  const grown = (k: number, grow: number) => kindMeta(k, grow)
  it('every kind and stage drops exactly the agreed items', () => {
    for (let k = 0; k < KINDS; k++) for (let gr = 0; gr < 8; gr++) {
      const m = grown(k, gr)
      for (const blast of [false, true]) {
        const out = loot(B.crops, m, 0, rngOf(0.5), blast)
        if (k < 2) expect(sum(out), `${k}/${gr}`).toEqual(gr < 7 ? { [SEED_OF[k]]: 1 } : { [SEED_OF[k]]: 3 })
        else if (k === 2) expect(sum(out)).toEqual(gr < 7 ? { [I.beetroot_seeds]: 1 } : { [I.beetroot]: 1, [I.beetroot_seeds]: 2 })
        else expect(sum(out)).toEqual({ [SEED_OF[k]]: 1 })
      }
    }
    // ranges at the ends of the rng
    expect(loot(B.crops, grown(0, 7), 0, rngOf(0))[0].count).toBe(2)
    expect(loot(B.crops, grown(1, 7), 0, rngOf(.999))[0].count).toBe(4)
    expect(loot(B.crops, grown(2, 7), 0, rngOf(0)).map(s => s.count)).toEqual([1, 1])
    expect(loot(B.crops, grown(2, 7), 0, rngOf(.999)).map(s => s.count)).toEqual([1, 3])
  })
  it('melon block gives 3-7 slices; tall grass gives seeds or rarely a root', () => {
    expect(loot(B.melon, 0, 0, rngOf(0))[0]).toMatchObject({ id: I.melon_slice, count: 3 })
    expect(loot(B.melon, 0, I.shears, rngOf(.999))[0]).toMatchObject({ id: I.melon_slice, count: 7 })
    expect(loot(B.melon, 0, 0, rngOf(.999), true)[0].count).toBe(7)
    expect(loot(B.tall_grass, 0, 0, rngOf(.1))[0].id).toBe(I.seeds)
    expect(loot(B.tall_grass, 0, 0, rngOf(.5))).toEqual([])
    const seq = (...v: number[]) => () => v.shift() ?? .99
    expect(loot(B.fern, 0, 0, seq(.5, .01, 0))[0].id).toBe(I.carrot)
    expect(loot(B.fern, 0, 0, seq(.5, .01, .4))[0].id).toBe(I.potato)
    expect(loot(B.fern, 0, 0, seq(.5, .01, .9))[0].id).toBe(I.beetroot)
    expect(loot(B.tall_grass, 0, I.shears, seq(.5, .01))[0].id).toBe(B.tall_grass)
  })
  it('grows by random ticks like wheat: dry .25, wet .65, needs light', () => {
    const g = fresh()
    for (let k = 0; k < KINDS; k++) for (const wet of [0, 7]) {
      const at = field(g, 3 + k, 3 + wet, wet)
      g.world.set(at.x, 4, at.z, B.crops, kindMeta(k, 2))
      randomTick(g.world, at.x, 4, at.z, rngOf(wet ? .64 : .24))
      expect(g.world.meta(at.x, 4, at.z)).toBe(kindMeta(k, 3))
      randomTick(g.world, at.x, 4, at.z, rngOf(wet ? .66 : .26))
      expect(g.world.meta(at.x, 4, at.z)).toBe(kindMeta(k, 3))
      g.world.set(at.x, 4, at.z, B.crops, kindMeta(k, 6))
      randomTick(g.world, at.x, 4, at.z, rngOf(0))
      expect(g.world.meta(at.x, 4, at.z)).toBe(kindMeta(k, 7))
      randomTick(g.world, at.x, 4, at.z, rngOf(0))
      expect(g.world.meta(at.x, 4, at.z) & 7).toBe(7)
    }
  })
  it('bone meal adds 2 to 5 below stage 7 and keeps the kind', () => {
    const g = fresh()
    for (let k = 0; k < KINDS; k++) for (const [r, add] of [[0, 2], [.999, 5]] as const) {
      const at = field(g, 4, 4)
      g.world.set(at.x, 4, at.z, B.crops, kindMeta(k, 0))
      vi.spyOn(Math, 'random').mockReturnValue(r)
      const s = stack(I.bone_meal, 5)
      g.data.bag.pack[0] = s
      use(g, hitOf(at.x, 4, at.z, 3), s)
      expect(g.world.meta(at.x, 4, at.z)).toBe(kindMeta(k, add))
      g.world.set(at.x, 4, at.z, B.crops, kindMeta(k, 7))
      const n = s.count
      use(g, hitOf(at.x, 4, at.z, 3), s)
      expect(g.world.meta(at.x, 4, at.z)).toBe(kindMeta(k, 7))
      expect(s.count).toBe(n)
      vi.restoreAllMocks()
      s.count = 5
    }
  })
  it('a ripe vine sets one fruit and stays at 7; not next to another fruit; not on bad ground', () => {
    const g = fresh(), w = g.world
    for (const [k, fruit] of [[3, B.pumpkin], [4, B.melon]] as const) {
      const at = field(g, 6, 6, 7)
      w.set(at.x, 4, at.z, B.crops, kindMeta(k, 7))
      const sides = [[-1, 0], [1, 0], [0, -1], [0, 1]]
      for (const [i, [dx, dz]] of sides.entries()) {
        w.set(6 + dx, 3, 6 + dz, B.dirt)
        const pick = (i + .1) / 4
        const seq = [pick, .3]
        randomTick(w, at.x, 4, at.z, () => seq.shift() ?? 0)
        expect(w.get(6 + dx, 4, 6 + dz), `${k}/${i}`).toBe(fruit)
        expect(w.meta(at.x, 4, at.z)).toBe(kindMeta(k, 7))
        // a fruit already touching: nothing more grows
        const other = sides[(i + 1) % 4]
        randomTick(w, at.x, 4, at.z, () => (i + 1.1) / 4)
        expect(w.get(6 + other[0], 4, 6 + other[1])).toBe(0)
        w.set(6 + dx, 4, 6 + dz, 0)
      }
      // stone below the target: no fruit
      w.set(5, 3, 6, B.stone)
      randomTick(w, at.x, 4, at.z, rngOf(0))
      expect(w.get(5, 4, 6)).toBe(0)
      w.set(at.x, 4, at.z, 0)
    }
  })
  it('pops off as drops when the farmland goes, or when water washes it, or in a blast', () => {
    const g = fresh(), w = g.world
    const dropped: number[] = []
    w.dislodged = (_x, _y, _z, id, m) => { for (const s of loot(id, m, 0, rngOf(.5), true)) dropped.push(s.id) }
    for (let k = 0; k < KINDS; k++) for (const gr of [0, 7]) {
      const at = field(g, 8, 8, 7)
      w.set(at.x, 4, at.z, B.crops, kindMeta(k, gr))
      dropped.length = 0
      w.set(8, 3, 8, B.dirt)
      for (let t = 0; t < 4; t++) w.tick()
      expect(w.get(8, 4, 8), `dirt ${k}/${gr}`).toBe(0)
      expect(dropped.length).toBeGreaterThan(0)
      // water beside it
      field(g, 8, 8, 7)
      w.set(8, 4, 8, B.crops, kindMeta(k, gr))
      dropped.length = 0
      w.set(9, 4, 8, B.water)
      for (let t = 0; t < 14; t++) w.tick()
      expect(w.get(8, 4, 8), `water ${k}/${gr}`).toBe(B.water)
      expect(dropped.length).toBeGreaterThan(0)
      w.set(9, 4, 8, 0)
      for (let t = 0; t < 40; t++) w.tick()
      for (let x = 7; x <= 11; x++) for (let z = 7; z <= 9; z++) w.set(x, 4, z, 0)
    }
    // a crop with random tick above non-farmland also pops
    w.set(2, 3, 2, B.dirt)
    w.set(2, 4, 2, B.crops, kindMeta(0, 3))
    dropped.length = 0
    randomTick(w, 2, 4, 2, rngOf(0))
    expect(w.get(2, 4, 2)).toBe(0)
    expect(dropped).toEqual([I.carrot])
  })
  it('breaking by hand and a TNT blast drop the same items', () => {
    const g = fresh(), w = g.world
    for (const blast of [false, true]) for (let k = 0; k < KINDS; k++) {
      const at = field(g, 10, 10)
      w.set(at.x, 4, at.z, B.crops, kindMeta(k, 7))
      g.entities.all.length = 0
      g.game.breakBlock(at, 0, blast)
      expect(w.get(at.x, 4, at.z)).toBe(0)
      const got = g.entities.all.filter(e => e.kind === 'item').reduce((n, e) => n + e.s.count, 0)
      expect(got).toBeGreaterThanOrEqual(k === 2 ? 2 : 1)
    }
    const at = field(g, 10, 10)
    w.set(at.x, 4, at.z, B.crops, kindMeta(0, 7))
    g.entities.all.length = 0
    g.game.explode({ x: 10.5, y: 4.5, z: 10.5 }, 4)
    expect(w.get(10, 4, 10)).toBe(0)
    expect(g.entities.all.some(e => e.kind === 'item' && e.s.id === I.carrot)).toBe(true)
  })
})

describe('farmland and hay', () => {
  it('turns to dirt when something lands after a fall, not when walking', () => {
    const g = fresh(), w = g.world
    const p = { x: 6.5, y: 4 - 1 / 16, z: 6.5, width: .6 }
    w.set(6, 3, 6, B.farmland, 0)
    trample(w, p, .3)
    expect(w.get(6, 3, 6)).toBe(B.farmland)
    trample(w, p, 1.3)
    expect(w.get(6, 3, 6)).toBe(B.dirt)
    // a crop on it pops off
    const dropped: number[] = []
    w.dislodged = (_x, _y, _z, id) => dropped.push(id)
    w.set(6, 3, 6, B.farmland, 0)
    w.set(6, 4, 6, B.crops, kindMeta(1, 7))
    trample(w, p, 2)
    for (let t = 0; t < 3; t++) w.tick()
    expect(w.get(6, 4, 6)).toBe(0)
    expect(dropped).toEqual([B.crops])
  })
  it('a real jump onto farmland tramples; walking over it does not', () => {
    const g = fresh(), w = g.world
    for (let x = 0; x < 16; x++) for (let z = 0; z < 16; z++) w.set(x, 3, z, B.farmland, 0)
    g.player.y = 3 + 15 / 16
    g.player.x = 12.5; g.player.z = 12.5
    const walk = { ...neutral(), forward: 1 }
    for (let t = 0; t < 10; t++) g.tick(walk)
    expect(w.get(12, 3, 12)).toBe(B.farmland)
    for (let t = 0; t < 40; t++) g.tick({ ...neutral(), jump: t === 0 })
    const dirt = [...Array(16).keys()].some(x => w.get(x, 3, 12) === B.dirt) || [...Array(16).keys()].some(z => w.get(12, 3, z) === B.dirt)
    expect(dirt).toBe(true)
  })
  it('hay takes 80 per cent off a fall', () => {
    const g = fresh(), w = g.world
    const v = vitals(), p = body({ x: 6.5, y: 4, z: 6.5 })
    const hurt = vi.fn()
    w.set(6, 3, 6, B.hay)
    hazards(w, p, v, false, 10, hurt)
    expect(hurt).toHaveBeenCalledWith(7 * .2, 'You fell too far.')
    const q = body({ x: 8.5, y: 4, z: 8.5 })
    const hurt2 = vi.fn()
    hazards(w, q, vitals(), false, 10, hurt2)
    expect(hurt2).toHaveBeenCalledWith(7, 'You fell too far.')
  })
  it('the goals Root Cellar, Seven Slices and Soft Landing unlock', () => {
    const g = fresh()
    const ms = g.milestones!
    for (const id of ['root_cellar', 'seven_slices', 'soft_landing']) {
      expect(MILESTONES.find(m => m.id === id)).toBeTruthy()
      expect(ms.has(id)).toBe(false)
    }
    const at = field(g)
    g.world.set(at.x, 4, at.z, B.crops, kindMeta(2, 7))
    g.data.bag.pack[g.state.selected] = stack(0)
    ms.onHay(2)
    expect(ms.has('soft_landing')).toBe(false)
    ms.onHay(5)
    expect(ms.has('soft_landing')).toBe(true)
  })
})

describe('food', () => {
  const FOODS: [string, number, number][] = [['carrot', 3, 3.6], ['potato', 1, .6], ['baked_potato', 5, 6], ['beetroot', 1, 1.2],
    ['beetroot_soup', 6, 7.2], ['melon_slice', 2, 1.2], ['cookie', 2, .4], ['pumpkin_pie', 8, 4.8], ['golden_carrot', 6, 14.4],
    ['vegetable_stew', 10, 12], ['silverfin', 2, .4], ['cooked_silverfin', 5, 6], ['mudgill', 2, .4], ['cooked_mudgill', 6, 9.6]]
  for (const [key, food, sat] of FOODS) it(`${key} gives ${food} food and ${sat} saturation`, () => {
    const g = fresh(), v = g.data.body
    v.food = 0; v.saturation = 0
    const s = stack(I[key], ITEMS[I[key]].stack > 1 ? 2 : 1)
    g.data.bag.pack[0] = s
    for (let i = 0; i < 36; i++) use(g, hitOf(5, 3, 5, 3), s)
    expect(v.food).toBe(food)
    expect(v.saturation).toBeCloseTo(Math.min(food, sat))
    if (/soup|stew/.test(key)) { expect(ITEMS[I[key]].stack).toBe(1); expect(g.data.bag.pack[0].id).toBe(I.bowl) }
    else expect(s.count).toBe(1)
  })
})

describe('furnace', () => {
  for (const [a, b] of [['potato', 'baked_potato'], ['silverfin', 'cooked_silverfin'], ['mudgill', 'cooked_mudgill']])
    it(`cooks ${a}`, () => {
      expect(smelt(I[a])).toBe(I[b])
      const f = furnace()
      f.slots[0] = stack(I[a], 1)
      f.slots[1] = stack(I.coal, 1)
      for (let t = 0; t < 220; t++) fire(f)
      expect(f.slots[2]).toMatchObject({ id: I[b], count: 1 })
    })
})

describe('recipes', () => {
  const named = (key: string, n = 1) => recipes.filter(r => r.result.id === I[key] && r.result.count === n)
  const craftHand = (key: string, count: number) => {
    const r = named(key, count)[0]
    expect(r, key).toBeTruthy()
    const grid = slots(9)
    if (r.loose) r.cells.filter(c => c[0]).forEach((c, i) => grid[i] = cell(c[0]))
    else r.cells.forEach((c, i) => grid[Math.floor(i / r.width) * 3 + i % r.width] = c[0] ? cell(c[0]) : stack())
    expect(match(grid)?.result.id, key).toBe(I[key])
    return grid
  }
  it('every farm recipe crafts the agreed amount', () => {
    for (const [k, n] of [['sugar', 1], ['cookie', 6], ['pumpkin_pie', 1], ['beetroot_soup', 1], ['vegetable_stew', 1], ['golden_carrot', 1],
      ['cake', 1], ['hay', 1], ['wheat', 9], ['melon', 1], ['melon_seeds', 1], ['pumpkin_seeds', 4], ['fishing_rod', 1]] as const) craftHand(k, n)
    expect(match([cell(I.sugar_cane), ...slots(8)])?.result).toMatchObject({ id: I.sugar, count: 1 })
    expect(match([cell(I.hay), ...slots(8)])?.result).toMatchObject({ id: I.wheat, count: 9 })
    expect(match([cell(I.melon_slice), ...slots(8)])?.result).toMatchObject({ id: I.melon_seeds, count: 1 })
    expect(match([cell(I.pumpkin), ...slots(8)])?.result).toMatchObject({ id: I.pumpkin_seeds, count: 4 })
    const stew = [I.carrot, I.potato, I.beetroot, I.brown_mushroom, I.bowl].map(cell)
    expect(match([...stew, ...slots(4)])?.result.id).toBe(I.vegetable_stew)
    const soup = [I.beetroot, I.beetroot, I.beetroot, I.bowl].map(cell)
    expect(match([...soup, ...slots(5)])?.result.id).toBe(I.beetroot_soup)
    const melon = Array.from({ length: 9 }, () => cell(I.melon_slice))
    expect(match(melon)?.result).toMatchObject({ id: B.melon, count: 1 })
    expect(match([cell(I.melon_slice), cell(I.melon_slice), ...slots(7)])).toBeUndefined()
  })
  it('the cake leaves an empty bucket by hand and by quick-craft', () => {
    const grid = craftHand('cake', 1)
    const b = bag()
    b.grid = grid
    const noDrop = () => { throw new Error('overflow') }
    act(b, { kind: 'click', index: RESULT }, noDrop)
    expect(b.cursor).toMatchObject({ id: B.cake, count: 1 })
    expect(b.grid.map(s => s.id).filter(Boolean)).toEqual([I.bucket])
    // quick craft from the book
    const c = bag()
    c.grid = slots(9)
    c.pack[0] = stack(I.milk_bucket); c.pack[1] = stack(I.sugar, 2); c.pack[2] = stack(I.egg); c.pack[3] = stack(I.wheat, 3)
    act(c, { kind: 'fill', recipe: recipes.indexOf(named('cake')[0]) }, noDrop)
    expect(match(c.grid)?.result.id).toBe(B.cake)
    act(c, { kind: 'click', index: RESULT }, noDrop)
    expect(c.cursor.id).toBe(B.cake)
    expect(c.grid.map(s => s.id).filter(Boolean)).toEqual([I.bucket])
    expect(c.pack.some(s => s.id === I.milk_bucket)).toBe(false)
    // shift-click does the same
    const d = bag()
    d.grid = craftHand('cake', 1)
    act(d, { kind: 'shift', index: RESULT }, noDrop)
    expect(d.pack.some(s => s.id === B.cake)).toBe(true)
    expect(d.grid.map(s => s.id).filter(Boolean)).toEqual([I.bucket])
    expect(GRID).toBeGreaterThan(0)
  })
})

describe('cake', () => {
  it('stands on a block, is eaten in 7 slices, then is gone', () => {
    const g = fresh(), w = g.world
    expect(place(w, g.player, hitOf(5, 3, 5, 3), B.cake, 0, false)).toBe(true)
    expect(w.get(5, 4, 5)).toBe(B.cake)
    const v = g.data.body
    v.food = 20
    const s = stack(0)
    use(g, hitOf(5, 4, 5, 3), s)
    expect(w.meta(5, 4, 5)).toBe(0)
    for (let i = 1; i <= 7; i++) {
      v.food = 2; v.saturation = 0
      g.use.cancel()
      use(g, hitOf(5, 4, 5, 3), s)
      if (i < 7) { expect(w.get(5, 4, 5)).toBe(B.cake); expect(w.meta(5, 4, 5)).toBe(i) }
      else expect(w.get(5, 4, 5)).toBe(0)
      expect(v.food).toBe(4)
      expect(v.saturation).toBeCloseTo(.4)
    }
    expect(g.milestones!.has('seven_slices')).toBe(true)
  })
  it('does not stand on air or against a side without support, drops nothing, pops off', () => {
    const g = fresh(), w = g.world
    expect(place(w, g.player, hitOf(5, 6, 5, 3), B.cake, 0, false)).toBe(false)
    w.set(8, 4, 8, B.dirt)
    expect(place(w, g.player, hitOf(8, 4, 8, 3), B.cake, 0, false)).toBe(true)
    expect(loot(B.cake, 3, 0)).toEqual([])
    const dropped: number[] = []
    w.dislodged = (_x, _y, _z, id, m) => { for (const s of loot(id, m, 0, Math.random, true)) dropped.push(s.id) }
    w.set(8, 4, 8, 0)
    for (let t = 0; t < 3; t++) w.tick()
    expect(w.get(8, 5, 8)).toBe(0)
    expect(dropped).toEqual([])
    g.entities.all.length = 0
    w.set(9, 4, 9, B.dirt)
    place(w, g.player, hitOf(9, 4, 9, 3), B.cake, 0, false)
    g.game.breakBlock({ x: 9, y: 5, z: 9 }, 0)
    expect(g.entities.all.length).toBe(0)
  })
  it('is not eaten at full food outside creative', () => {
    const g = fresh(), w = g.world
    place(w, g.player, hitOf(5, 3, 5, 3), B.cake, 0, false)
    g.data.body.food = 20
    for (let t = 0; t < 8; t++) use(g, hitOf(5, 4, 5, 3), stack(0))
    expect(w.meta(5, 4, 5)).toBe(0)
  })
})

describe('animals', () => {
  it('eat the new foods', () => {
    expect(CREATURE_SPECS.pig.foods).toEqual(expect.arrayContaining(['carrot', 'potato', 'beetroot']))
    expect(CREATURE_SPECS.chicken.foods).toEqual(expect.arrayContaining(['seeds', 'beetroot_seeds', 'pumpkin_seeds', 'melon_seeds']))
    expect(CREATURE_SPECS.capybara.foods).toEqual(expect.arrayContaining(['melon', 'melon_slice']))
    expect(CREATURE_SPECS.cat.foods).toEqual(expect.arrayContaining(['silverfin', 'mudgill']))
    expect(CREATURE_SPECS.cat.tameItems).toEqual(expect.arrayContaining(['silverfin', 'mudgill']))
    for (const spec of Object.values(CREATURE_SPECS)) for (const f of [...spec.foods, ...spec.tameItems]) expect(I[f], f).toBeGreaterThan(0)
  })
  it('shamblers rarely drop a carrot or potato', () => {
    const w = flat()
    const hooks = makeHooks()
    const c = new Creatures(3, hooks, 0, savedOf([{ id: 1, kind: 'shambler', hp: 1 }]), )
    const values = [0, .01, .2]
    ;(c as unknown as { rng: () => number }).rng = () => values.shift() ?? 0
    c.hit(1, 50, { x: 0, y: 60, z: 0 })
    for (let t = 0; t < 40; t++) c.tick(w, makePlayer(8.5, 60, 20), .75)
    expect(hooks.drop.mock.calls.some(([item]) => item === 'carrot' || item === 'potato')).toBe(true)
  })
  it('farmer villagers swap for roots and melon seeds; old saved uses of length 3 load', () => {
    const f = TRADE_OFFERS.farmer.map(o => `${o.give}>${o.get}`)
    expect(f).toEqual(expect.arrayContaining(['bread>carrot', 'wheat>melon_seeds']))
    expect(TRADE_OFFERS.farmer.length).toBe(6)
    expect(SWAP_SLOTS).toBeGreaterThanOrEqual(6)
    for (const trade of Object.values(TRADE_OFFERS)) for (const o of trade) { expect(I[o.give]).toBeGreaterThan(0); expect(I[o.get]).toBeGreaterThan(0) }
    const w = flat()
    const old = savedOf([{ id: 1, kind: 'villager', coat: 'farmer' }])
    ;(old.creatures[0] as unknown as { swapUses: number[]; swapDay: number }).swapUses = [1, 2, 3]
    ;(old.creatures[0] as unknown as { swapDay: number }).swapDay = 0
    const c = new Creatures(3, makeHooks(), 0, old)
    void w
    const sv = c.swapView(1, 0)!
    expect(sv.uses.slice(0, 3)).toEqual([1, 2, 3])
    expect(sv.uses.slice(3)).toEqual([0, 0, 0])
    expect(c.recordSwap(1, 5, 0)!.uses[5]).toBe(1)
    expect(c.recordSwap(1, 6, 0)).toBeNull()
  })
})

function flat(radius = 1) {
  const w = new World(42)
  for (let cx = -radius; cx <= radius; cx++) for (let cz = -radius; cz <= radius; cz++) {
    const c = new Chunk(cx, cz)
    c.ids.fill(B.stone, 0, 256 * 58)
    c.ids.fill(B.dirt, 256 * 58, 256 * 59)
    c.ids.fill(B.grass, 256 * 59, 256 * 60)
    w.attach(c)
  }
  return w
}
function makePlayer(x = 8.5, y = 60, z = 8.5, extra?: Partial<PlayerInfo>): PlayerInfo {
  const b = body({ x, y, z })
  b.grounded = true
  return { body: b, eye: { x, y: y + 1.62, z }, yaw: 0, held: '', sneaking: false, safe: false, ...extra }
}
function makeHooks() {
  return { hurtPlayer: vi.fn(), drop: vi.fn(), shoot: vi.fn(), explode: vi.fn(), sound: vi.fn() } satisfies CreatureHooks
}
function savedOf(list: Partial<SavedCreature>[]) {
  return {
    v: 1 as const,
    nextId: list.length + 10,
    creatures: list.map((c, i) => ({
      id: c.id ?? i + 1, kind: c.kind ?? 'cow', coat: c.coat ?? 'default', baby: c.baby ?? false,
      babyTicks: c.babyTicks ?? (c.baby ? 6000 : 0), tame: c.tame ?? false, sitting: false, sheared: false,
      x: c.x ?? 8.5, y: c.y ?? 60, z: c.z ?? 8.5, yaw: 0, hp: c.hp ?? 20, breedCd: c.breedCd ?? 0, eggTimer: c.eggTimer ?? 8000,
    })) as SavedCreature[],
  }
}

describe('breeding and growing up, every kind that can breed', () => {
  const FEED: Record<string, string> = { cow: 'wheat', pig: 'carrot', sheep: 'wheat', chicken: 'seeds', goat: 'wheat',
    capybara: 'melon_slice', cat: 'mudgill', dog: 'beef' }
  for (const [kindName, food] of Object.entries(FEED)) it(`${kindName}: two adults and ${food} make a young one that grows up`, () => {
    const w = flat()
    const c = new Creatures(7, makeHooks(), 0, savedOf([
      { id: 1, kind: kindName as never, x: 6.5, z: 8.5, tame: true },
      { id: 2, kind: kindName as never, x: 8.5, z: 8.5, tame: true },
    ]))
    expect(c.use(1, food)).toMatchObject({ used: true, consume: true })
    expect(c.use(2, food)).toMatchObject({ used: true, consume: true })
    for (let t = 0; t < 120; t++) c.tick(w, makePlayer(20, 60, 20), .25)
    const young = c.view().filter(v => v.baby)
    expect(young.length, kindName).toBe(1)
    expect(young[0].kind).toBe(kindName)
    const snap = c.save() as { v: 1; nextId: number; creatures: SavedCreature[] }
    const saved = snap.creatures.find(s => s.baby)!
    expect(saved.babyTicks).toBeGreaterThan(5700)
    saved.babyTicks = 5
    const c2 = new Creatures(7, makeHooks(), 0, snap)
    for (let t = 0; t < 8; t++) c2.tick(w, makePlayer(20, 60, 20), .25)
    expect(c2.view().find(v => v.id === saved.id)?.baby).toBe(false)
    // the parents rest before they breed again
    expect(snap.creatures.filter(s => s.id <= 2).every(s => (s.breedCd ?? 0) > 0)).toBe(true)
  })
  it('a young one grows up on its own timer, and food speeds it up', () => {
    const w = flat()
    const c = new Creatures(7, makeHooks(), 0, savedOf([{ id: 1, kind: 'pig', baby: true, babyTicks: 6000 }]))
    expect(c.use(1, 'carrot')).toMatchObject({ used: true })
    const t0 = (c.save() as { creatures: SavedCreature[] }).creatures[0].babyTicks
    expect(t0).toBe(5400)
    for (let t = 0; t < 5400; t++) c.tick(w, makePlayer(20, 60, 20), .25)
    expect(c.view()[0].baby).toBe(false)
  })
})

it.each([I.seeds, I.carrot, I.melon_seeds])('keeps seed %i when planting above the world fails', id => {
  const g = fresh(), s = stack(id, 2)
  g.world.set(3, 127, 3, B.farmland)
  use(g, hitOf(3, 127, 3, 3), s)
  expect(s.count).toBe(2)
})

it('requires light at night for both growth and fruit, but accepts torchlight', () => {
  const g = fresh(), w = g.world
  w.time = 13500
  field(g)
  w.set(3, 4, 3, B.crops, kindMeta(3, 6))
  randomTick(w, 3, 4, 3, rngOf(0))
  expect(w.meta(3, 4, 3)).toBe(kindMeta(3, 6))
  w.set(3, 4, 3, B.crops, kindMeta(3, 7))
  randomTick(w, 3, 4, 3, rngOf(0))
  expect(w.get(2, 4, 3)).toBe(0)
  w.set(4, 4, 3, B.torch)
  randomTick(w, 3, 4, 3, rngOf(0))
  expect(w.get(2, 4, 3)).toBe(B.pumpkin)
})

it('does not feed a baby twice when the first bite finishes growth', () => {
  const c = new Creatures(7, makeHooks(), 0, savedOf([{ kind: 'pig', baby: true, babyTicks: 1 }]))
  expect(c.use(1, 'carrot').consume).toBe(true)
  expect(c.use(1, 'carrot').used).toBe(false)
})

it('does not breed animals on separate floors', () => {
  const w = flat()
  w.set(8, 63, 8, B.stone)
  const c = new Creatures(7, makeHooks(), 0, savedOf([{kind:'pig'}, {kind:'pig', y:64}]))
  for (const id of [1,2]) c.use(id, 'carrot')
  for (let t=0;t<6;t++) c.tick(w, makePlayer(), .25)
  expect(c.view().some(v => v.baby)).toBe(false)
})

it('bounds imported farmer counters to the daily limit', () => {
  const saved = savedOf([{kind:'villager', coat:'farmer'}])
  Object.assign(saved.creatures[0], {swapDay:0, swapUses:[0,1,2,3,4,999]})
  expect(new Creatures(7,makeHooks(),0,saved).swapView(1,0)!.uses[5]).toBe(6)
})

it('pick block returns the planting item and raw crops cannot be placed', () => {
  const g = fresh()
  for (const [k,id] of SEED_OF.entries()) expect(itemFor(B.crops,kindMeta(k,7))).toBe(id)
  expect(place(g.world,g.player,hitOf(3,3,3,3),B.crops,0,false)).toBe(false)
})

it('waits for the neighbouring area before a vine sets a second fruit', () => {
  const g=fresh(), w=g.world
  field(g,0,3)
  w.set(0,4,3,B.crops,kindMeta(4,7))
  randomTick(w,0,4,3,rngOf(.3))
  expect(w.get(1,4,3)).toBe(0)
  w.attach(new Chunk(-1,0))
  randomTick(w,0,4,3,rngOf(.3))
  expect(w.get(1,4,3)).toBe(B.melon)
})

it('the friend does not eat cake while predicting a rod cast', () => {
  const g=fresh()
  g.world.set(3,4,3,B.cake)
  g.data.body.food=10
  g.use.run({...neutral(),place:true},{hit:hitOf(3,4,3,3),target:B.cake} as never,stack(I.fishing_rod),undefined,true)
  expect(g.world.meta(3,4,3)).toBe(0)
})
