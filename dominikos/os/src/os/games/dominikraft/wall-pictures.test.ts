import { describe, expect, it } from 'vitest'
import { B, BLOCKS, FACING, TILES, blockName, faceTile } from './core/blocks'
import { Chunk } from './core/chunk'
import { FAMILIES } from './core/families'
import { I, ITEMS, itemFor, slots, stack, store, transfer } from './core/items'
import { loot } from './core/mining'
import { match } from './core/recipes'
import { decodeChunks, encodeChunks } from './core/save'
import { boxes } from './core/shapes'
import { neutral } from './game'
import { place } from './building'
import { solo } from './solo.test-helper'
import { blockList } from './ui/catalogue'
import { blockLayers } from './render/stacks'
import { flat } from './render/hand'

const info = { id: 'wp', seed: 5, name: 'Pictures', building: false, updated: 0 }
const fresh = () => {
  const g = solo(info, { x: 12.5, y: 4, z: 12.5 })
  const c = new Chunk(0, 0)
  c.ids.fill(B.dirt, 0, 4 * 256)
  g.world.attach(c)
  return g
}
const normals = [[-1,0,0],[1,0,0],[0,-1,0],[0,1,0],[0,0,-1],[0,0,1]]
const pics = FAMILIES[4].items.map(k => I[k])
const hitOf = (x: number, y: number, z: number, face: number) => {
  const [nx, ny, nz] = normals[face]
  return { x, y, z, face, distance: 2, normal: { x: nx, y: ny, z: nz }, point: { x: x + .5 + nx / 2, y: y + .5 + ny / 2, z: z + .5 + nz / 2 } }
}
const SIDES = [0, 1, 4, 5]

describe('wall pictures', () => {
  it('is block 104 with items 407-414', () => {
    expect(B.wall_picture).toBe(104)
    expect(pics).toEqual(Array.from({ length: 8 }, (_, k) => 407 + k))
    pics.forEach((id, k) => expect(ITEMS[id]).toMatchObject({ block: 104, kind: k, stack: 64 }))
    expect(ITEMS[I.goat_picture].name).toBe('Goat picture')
    expect(BLOCKS[104]).toMatchObject({ shape: 'picture', solid: false, opaque: false, absorption: 0, sound: 'wood', hardness: .5, tool: 'hand' })
    expect(TILES.length).toBeLessThanOrEqual(256)
    expect(blockLayers()).toBeLessThanOrEqual(256)
    for (const id of pics) expect(flat(id)).toBe(true)
  })
  it('all ids and metas give valid boxes, names and tiles', () => {
    for (let m = 0; m < 256; m++) {
      expect(blockName(104, m).length).toBeGreaterThan(5)
      expect(boxes(104, m).length).toBe(6)
      expect(ITEMS[itemFor(104, m)].block).toBe(104)
      for (let f = 0; f < 6; f++) expect(faceTile(104, m, f)).toBeLessThan(TILES.length)
    }
    expect(new Set(pics.map((_, k) => faceTile(104, k << 4, 4))).size).toBe(8)
    expect(faceTile(104, 3 << 4, 4)).toBe(TILES.indexOf('picture_night_sky'))
  })
  it.each(pics)('item %i: hangs on all four sides with its kind, 1/16 thick on that wall, breaks back to itself', item => {
    for (const face of SIDES) {
      const g = fresh()
      g.world.set(3, 8, 3, B.stone)
      const [nx, , nz] = normals[face]
      expect(place(g.world, g.player, hitOf(3, 8, 3, face), item, 0, false)).toBe(true)
      const at = { x: 3 + nx, y: 8, z: 3 + nz }
      expect(g.world.get(at.x, at.y, at.z)).toBe(B.wall_picture)
      const m = g.world.meta(at.x, at.y, at.z)
      expect(m).toBe(FACING.indexOf(face) | ITEMS[item].kind << 4)
      const b = Array.from(boxes(104, m))
      // Thin along the axis of the wall, touching the wall side of the cell.
      const axis = face >> 1
      expect(b[axis + 3] - b[axis]).toBe(1)
      expect(b[axis + (face & 1 ? 0 : 3)]).toBe(face & 1 ? 0 : 16)
      g.entities.all.length = 0
      g.game.breakBlock(at, 0)
      expect(g.world.get(at.x, at.y, at.z)).toBe(0)
      expect(g.entities.all.filter(e => e.s.id).map(e => e.s.id)).toEqual([item])
    }
  })
  it('is refused on top and bottom, and on non-full sides', () => {
    const g = fresh()
    g.world.set(3, 8, 3, B.stone)
    for (const face of [2, 3]) expect(place(g.world, g.player, hitOf(3, 8, 3, face), I.ship_picture, 0, false)).toBe(false)
    g.world.set(6, 8, 6, B.oak_slab)
    g.world.set(8, 8, 8, B.torch)
    g.world.set(10, 8, 10, B.oak_fence)
    g.world.set(10, 8, 6, B.glass_pane)
    for (const [x, z] of [[6, 6], [8, 8], [10, 10], [10, 6]])
      for (const face of SIDES) expect(place(g.world, g.player, hitOf(x, 8, z, face), I.ship_picture, 0, false)).toBe(false)
    expect(g.world.get(3, 9, 3) + g.world.get(3, 7, 3)).toBe(0)
  })
  it('you walk through it: not solid', () => {
    expect(BLOCKS[B.wall_picture].solid).toBe(false)
  })
  it('use turns it to the next kind, wraps after 8, whatever is in the hand', () => {
    const g = fresh()
    g.world.set(3, 8, 3, B.stone)
    place(g.world, g.player, hitOf(3, 8, 3, 5), I.sunset_hill_picture, 0, false)
    const m0 = g.world.meta(3, 8, 4) & 15
    for (let i = 1; i <= 9; i++) {
      expect(place(g.world, g.player, hitOf(3, 8, 4, 5), i % 2 ? 0 : B.stone, 0, false)).toBe(true)
      expect(g.world.meta(3, 8, 4)).toBe(m0 | (i % 8) << 4)
      expect(g.world.get(3, 8, 4)).toBe(B.wall_picture)
    }
    // Sneaking does not turn it.
    const before = g.world.meta(3, 8, 4)
    place(g.world, g.player, hitOf(3, 8, 4, 5), B.stone, 0, true)
    expect(g.world.meta(3, 8, 4)).toBe(before)
  })
  it('drops its kind when the wall behind it goes away', () => {
    const g = fresh()
    g.world.set(3, 8, 3, B.stone)
    place(g.world, g.player, hitOf(3, 8, 3, 1), I.flower_picture, 0, false)
    g.entities.all.length = 0
    g.world.set(3, 8, 3, 0)
    for (let i = 0; i < 10; i++) g.tick(neutral())
    expect(g.world.get(4, 8, 3)).toBe(0)
    expect(g.entities.all.filter(e => e.s.id).map(e => e.s.id)).toEqual([I.flower_picture])
  })
  it('stays when only something else changes, and an explosion gives kinds back', () => {
    const g = fresh()
    for (let k = 0; k < 8; k++) g.world.set(4 + k % 4, 4 + (k >> 2), 4, B.wall_picture, k << 4 | 1)
    g.entities.all.length = 0
    g.game.explode({ x: 5.5, y: 4.5, z: 4.5 }, 5, true)
    const got = g.entities.all.filter(e => e.s.id).map(e => e.s.id).filter(id => id >= 407 && id <= 414)
    expect(got.length).toBeGreaterThan(0)
    for (const id of got) expect(pics).toContain(id)
  })
  it('loots its kind', () => {
    pics.forEach((p, k) => expect(loot(B.wall_picture, k << 4, 0).map(s => s.id)).toEqual([p]))
  })
  it('kinds stay apart in stacks, bags and chests; dropped ones are picked up as the same kinds', () => {
    expect(transfer(stack(pics[1], 10), stack(pics[2], 5))).toBe(0)
    const s = [stack(), stack(), stack()]
    store(stack(pics[1], 3), s); store(stack(pics[6], 3), s); store(stack(pics[1], 3), s)
    expect(s.map(x => [x.id, x.count])).toEqual([[pics[1], 6], [pics[6], 3], [0, 0]])
    const g = fresh()
    for (const id of [pics[0], pics[7]]) g.entities.drop(stack(id, 2), { x: 12.5, y: 4, z: 12.5 })
    for (let i = 0; i < 80; i++) g.tick(neutral())
    const have = (id: number) => g.data.bag.pack.filter(t => t.id === id).reduce((n, t) => n + t.count, 0)
    expect([have(pics[0]), have(pics[7]), have(pics[3])]).toEqual([2, 2, 0])
  })
  it('crafts from sticks around one wool of any colour, and is listed beside the ladder', () => {
    for (const w of ['white_wool', 'red_wool', 'pink_wool', 'light_grey_wool']) {
      const grid = slots(9)
      for (let i = 0; i < 9; i++) grid[i] = stack(i === 4 ? I[w] : I.stick)
      expect(match(grid)?.result).toEqual(stack(I.sunset_hill_picture, 1))
    }
    const list = blockList().map(t => t.id), at = list.indexOf(B.ladder)
    expect(list.slice(at + 1, at + 9)).toEqual(pics)
  })
  it('files out and in with every kind at every meta', () => {
    const c = new Chunk(0, 0)
    c.modified = true
    for (let m = 0; m < 256; m++) { c.ids[300 + m] = B.wall_picture; c.meta[300 + m] = m }
    const back = decodeChunks(encodeChunks([c]))[0]
    expect(Buffer.from(back.ids).equals(c.ids) && Buffer.from(back.meta).equals(c.meta)).toBe(true)
  })
})
