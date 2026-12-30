import { describe, expect, it } from 'vitest'
import { B, BLOCKS, faceTile, TILES } from './core/blocks'
import { Chunk } from './core/chunk'
import { COLOURS, FAMILIES, NEW_WOOL } from './core/families'
import { I, ITEMS, itemFor, slots, stack, store, transfer } from './core/items'
import { loot, ticks } from './core/mining'
import { match, recipes } from './core/recipes'
import { decodeChunks, encodeChunks } from './core/save'
import { neutral } from './game'
import { place } from './building'
import { solo } from './solo.test-helper'
import { cleanStack } from './trust'
import { decode, encode } from './net/wire'
import { paintItem } from './art/icons'

const info = { id: 'col', seed: 5, name: 'Colours', building: false, updated: 0 }
const fresh = () => {
  const g = solo(info, { x: 12.5, y: 4, z: 12.5 })
  const c = new Chunk(0, 0)
  c.ids.fill(B.dirt, 0, 4 * 256)
  g.world.attach(c)
  return g
}
const normals = [[-1,0,0],[1,0,0],[0,-1,0],[0,1,0],[0,0,-1],[0,0,1]]
const OLD = ['white','red','orange','yellow','green','blue','purple','black']
const woolItem = (c: string) => I[c + '_wool']
/** What one craft gives when the grid holds exactly these items. */
function craft(...items: (string | number)[]) {
  const grid = slots(9)
  items.forEach((k, i) => { grid[i] = stack(typeof k === 'number' ? k : I[k]) })
  return match(grid)?.result
}

describe('dyes', () => {
  it('are items 351 to 366, not placeable, with names', () => {
    COLOURS.forEach((c, k) => {
      expect(I[c + '_dye']).toBe(351 + k)
      expect(ITEMS[351 + k]).toMatchObject({ key: c + '_dye', block: 0, kind: 0, stack: 64 })
    })
    expect(ITEMS[I.red_dye].name).toBe('Red dye')
    expect(ITEMS[I.light_grey_dye].name).toBe('Light grey dye')
  })
  it('each paints an icon', () => {
    for (const c of COLOURS) expect(paintItem(c + '_dye')).toHaveLength(1024)
  })
  it('come from one plant or mineral each', () => {
    for (const [c, src] of [['red','poppy'],['yellow','dandelion'],['blue','cornflower'],['green','cactus'],
      ['black','coal'],['white','bone_meal'],['brown','brown_mushroom']])
      expect(craft(src)).toEqual(stack(I[c + '_dye'], 1))
  })
  it('mix, two out', () => {
    for (const [out, a, b] of [['orange','red','yellow'],['pink','red','white'],['sky','blue','white'],
      ['grey','black','white'],['light_grey','grey','white'],['lime','green','white'],['cyan','blue','green'],
      ['purple','red','blue'],['magenta','purple','pink']]) {
      expect(craft(a + '_dye', b + '_dye')).toEqual(stack(I[out + '_dye'], 2))
      expect(craft(b + '_dye', a + '_dye')).toEqual(stack(I[out + '_dye'], 2))
    }
  })
  it('bone meal still comes from bone, three out', () => {
    expect(craft('bone')).toEqual(stack(I.bone_meal, 3))
  })
})

describe('wool recipes', () => {
  it('white wool plus a dye gives every colour, old ids for the old eight', () => {
    for (const c of COLOURS) if (c !== 'white') {
      expect(craft('white_wool', c + '_dye')).toEqual(stack(woolItem(c), 1))
      expect(ITEMS[woolItem(c)].block).toBe(OLD.includes(c) ? B[c + '_wool'] : B.wool)
    }
  })
  it('the old flower recipes still work', () => {
    for (const [c, f] of [['red','poppy'],['yellow','dandelion'],['blue','cornflower'],['green','cactus'],['black','coal']])
      expect(craft('white_wool', f)).toEqual(stack(I[c + '_wool'], 1))
    expect(craft('white_wool', 'poppy', 'dandelion')).toEqual(stack(I.orange_wool, 1))
    expect(craft('white_wool', 'poppy', 'cornflower')).toEqual(stack(I.purple_wool, 1))
    expect(craft('string', 'string', 'string', 'string')?.id).toBe(undefined)
  })
  it('a bed takes any of the 16 wools', () => {
    for (const c of COLOURS) {
      const grid = slots(9)
      ;[0,1,2].forEach(i => { grid[i] = stack(woolItem(c)) })
      ;[3,4,5].forEach(i => { grid[i] = stack(I.oak_planks) })
      expect(match(grid)?.result.id).toBe(I.bed)
    }
  })
  it('eight glass around one dye gives 8 glass of that colour', () => {
    for (const c of COLOURS) if (c !== 'white') {
      const grid = slots(9).map((_, i) => stack(i === 4 ? I[c + '_dye'] : B.glass))
      expect(match(grid)?.result).toEqual(stack(I[c + '_glass'], 8))
    }
  })
  it('every recipe has items that exist, including ids from 335', () => {
    for (const r of recipes) for (const ch of r.cells) for (const id of ch) expect(ITEMS[id]).toBeDefined()
  })
})

describe('wool family', () => {
  it('is block 101 with 8 kinds, items 367 to 374', () => {
    expect(B.wool).toBe(101)
    expect(FAMILIES[1].items).toEqual(NEW_WOOL.map(c => c + '_wool'))
    NEW_WOOL.forEach((c, k) => {
      expect(I[c + '_wool']).toBe(367 + k)
      expect(ITEMS[367 + k]).toMatchObject({ block: 101, kind: k, fuel: 5 })
      expect(itemFor(101, (k << 4) | 3)).toBe(367 + k)
      expect(TILES[faceTile(101, k << 4, 2)]).toBe(c + '_wool')
    })
    expect(ITEMS[I.light_grey_wool].name).toBe('Light grey wool')
    expect(BLOCKS[101]).toMatchObject({ sound: 'cloth', tool: 'shears', hardness: .8 })
    expect(itemFor(101, 8 << 4)).toBe(367)
  })
  it('shears speed up all wool, new and old', () => {
    expect(ticks(B.wool, I.shears)).toBe(ticks(B.white_wool, I.shears))
    expect(ticks(B.wool, I.shears)).toBeLessThan(ticks(B.wool, 0))
  })
  it.each(NEW_WOOL.map(c => I[c + '_wool']))('item %i: placed on every side, broken or blown up gives its exact kind', item => {
    const kind = ITEMS[item].kind
    for (let face = 0; face < 6; face++) {
      const g = fresh()
      g.world.set(3, 8, 3, B.stone)
      const [nx, ny, nz] = normals[face]
      const hit = { x: 3, y: 8, z: 3, face, distance: 2, normal: { x: nx, y: ny, z: nz },
        point: { x: 3.5 + nx / 2, y: 8.5 + ny / 2, z: 3.5 + nz / 2 } }
      expect(place(g.world, g.player, hit, item, 0, false)).toBe(true)
      const at = { x: 3 + nx, y: 8 + ny, z: 3 + nz }
      expect(g.world.get(at.x, at.y, at.z)).toBe(B.wool)
      expect(g.world.meta(at.x, at.y, at.z)).toBe(kind << 4)
      g.entities.all.length = 0
      g.game.breakBlock(at, I.shears)
      expect(g.world.get(at.x, at.y, at.z)).toBe(0)
      expect(g.entities.all.filter(e => e.s.id).map(e => e.s.id)).toEqual([item])
      expect(loot(B.wool, kind << 4, 0, Math.random, true)).toEqual([stack(item)])
    }
  })
  it('an explosion drops the exact kind of each wool it breaks', () => {
    const g = fresh()
    for (let k = 0; k < 8; k++) g.world.set(4 + k % 4, 5 + (k >> 2), 4, B.wool, k << 4)
    g.entities.all.length = 0
    g.game.explode({ x: 5.5, y: 5.5, z: 4.5 }, 5, true)
    const dropped = g.entities.all.filter(e => e.s.id >= 367 && e.s.id <= 374)
    expect(dropped.length).toBeGreaterThan(0)
    for (const e of dropped) expect(ITEMS[e.s.id].block).toBe(B.wool)
  })
  it('keeps the 16 wools apart in stacks, bags and chests', () => {
    const all = COLOURS.map(c => woolItem(c))
    expect(new Set(all).size).toBe(16)
    for (const a of all) for (const b of all) if (a !== b) expect(transfer(stack(a, 5), stack(b, 5))).toBe(0)
    const chest = slots(16)
    for (const id of all) store(stack(id, 3), chest)
    for (const id of all) store(stack(id, 3), chest)
    expect(chest.map(s => [s.id, s.count])).toEqual(all.map(id => [id, 6]))
  })
  it('dropped wools are picked up as the same 16 kinds', () => {
    const g = fresh()
    const all = COLOURS.map(c => woolItem(c))
    for (const id of all) g.entities.drop(stack(id, 2), { x: 12.5, y: 4, z: 12.5 })
    for (let i = 0; i < 120; i++) g.tick(neutral())
    const have = (id: number) => g.data.bag.pack.filter(s => s.id === id).reduce((n, s) => n + s.count, 0)
    expect(all.map(have)).toEqual(all.map(() => 2))
  })
  it('trusts and sends the new items', () => {
    for (const id of [I.red_dye, I.pink_dye, I.pink_wool])
      expect(cleanStack({ id, count: 3, wear: 0 })).toEqual({ id, count: 3, wear: 0 })
    const msg = { kind: 'effects', seq: 1, effects: [{ kind: 'break', id: I.pink_wool, at: { x: 1, y: 2, z: 3 } }] } as never
    expect(decode(encode(msg))).toEqual(msg)
  })
  it('files out and in with every wool kind and shape bit', () => {
    const c = new Chunk(0, 0)
    c.modified = true
    for (let m = 0; m < 256; m++) { c.ids[300 + m] = B.wool; c.meta[300 + m] = m }
    const back = decodeChunks(encodeChunks([c]))[0]
    expect(Buffer.from(back.ids).equals(c.ids) && Buffer.from(back.meta).equals(c.meta)).toBe(true)
  })
  it('every id with every meta still has a valid item, tile and no throw', () => {
    for (const b of BLOCKS) for (let m = 0; m < 256; m++) {
      expect(ITEMS[itemFor(b.id, m)]).toBeTruthy()
      for (let f = 0; f < 6; f++) { const t = faceTile(b.id, m, f); expect(t >= 0 && t < 256 && t < TILES.length).toBe(true) }
      expect(Array.isArray(loot(b.id, m, 0, () => .5, true))).toBe(true)
    }
  })
})
