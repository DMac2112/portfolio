import { describe, expect, it } from 'vitest'
import { B, BLOCKS, FAMILY, TILES, blockName, faceTile } from './core/blocks'
import { Chunk } from './core/chunk'
import { FAMILIES, COLOURS } from './core/families'
import { I, ITEMS, itemFor, slots, stack, store, transfer } from './core/items'
import { CLASS, PANE } from './core/joins'
import { loot } from './core/mining'
import { match } from './core/recipes'
import { decodeChunks, encodeChunks } from './core/save'
import { boxes, carries } from './core/shapes'
import { neutral } from './game'
import { place } from './building'
import { solo } from './solo.test-helper'
import { FENCE_ICONS, paintFenceIcon } from './render/hand'
import { v2Fixture } from './v2-fixture'

const info = { id: 'cp', seed: 5, name: 'Carpets', building: false, updated: 0 }
const fresh = () => {
  const g = solo(info, { x: 12.5, y: 4, z: 12.5 })
  const c = new Chunk(0, 0)
  c.ids.fill(B.dirt, 0, 4 * 256)
  g.world.attach(c)
  return g
}
const normals = [[-1,0,0],[1,0,0],[0,-1,0],[0,1,0],[0,0,-1],[0,0,1]]
const panes = FAMILIES[2].items.map(k => I[k]), carpets = FAMILIES[3].items.map(k => I[k])
const hitOf = (x: number, y: number, z: number, face: number) => {
  const [nx, ny, nz] = normals[face]
  return { x, y, z, face, distance: 2, normal: { x: nx, y: ny, z: nz }, point: { x: x + .5 + nx / 2, y: y + .5 + ny / 2, z: z + .5 + nz / 2 } }
}
function craft(...items: (string | number)[]) {
  const grid = slots(9)
  items.forEach((k, i) => { grid[i] = stack(typeof k === 'number' ? k : I[k]) })
  return match(grid)?.result
}

describe('carpets and coloured panes: the families', () => {
  it('has blocks 102 and 103 and items 375-406 in the saved order', () => {
    expect([B.coloured_pane, B.carpet]).toEqual([102, 103])
    expect(panes).toEqual(Array.from({ length: 16 }, (_, k) => 375 + k))
    expect(carpets).toEqual(Array.from({ length: 16 }, (_, k) => 391 + k))
    panes.forEach((id, k) => expect(ITEMS[id]).toMatchObject({ block: 102, kind: k, stack: 64 }))
    carpets.forEach((id, k) => expect(ITEMS[id]).toMatchObject({ block: 103, kind: k, stack: 64 }))
    expect(ITEMS[I.red_glass_pane].name).toBe('Red glass pane')
    expect(ITEMS[I.light_grey_carpet].name).toBe('Light grey carpet')
    expect(BLOCKS[102]).toMatchObject({ shape: 'pane', drop: null, sound: 'glass', opaque: false })
    expect(BLOCKS[103]).toMatchObject({ shape: 'carpet', solid: true, opaque: false, absorption: 0, sound: 'cloth', hardness: .1, tool: 'hand' })
    expect(CLASS[102]).toBe(PANE)
    expect(TILES.length).toBeLessThanOrEqual(256)
  })
  it('names, tiles and boxes are valid for every meta byte of both', () => {
    for (const id of [102, 103]) for (let m = 0; m < 256; m++) {
      expect(blockName(id, m).length).toBeGreaterThan(3)
      expect(boxes(id, m).length % 6).toBe(0)
      expect(ITEMS[itemFor(id, m)].block).toBe(id)
      for (let f = 0; f < 6; f++) expect(faceTile(id, m, f)).toBeLessThan(TILES.length)
    }
    expect(Array.from(boxes(103, 0))).toEqual([0, 0, 0, 16, 1, 16])
    const tiles = new Set(Array.from({ length: 16 }, (_, k) => faceTile(103, k << 4, 3)))
    expect(tiles.size).toBe(16)
    expect(faceTile(103, 5 << 4, 3)).toBe(faceTile(B.red_wool, 0, 3))
    expect(faceTile(102, 5 << 4, 3)).toBe(TILES.indexOf('red_glass'))
  })
  it('a kind past the list is kind 0 and nothing throws', () => {
    expect(FAMILY[102] && FAMILY[103]).toBe(1)
    expect(blockName(103, 0xf0)).toBe('Pink carpet')
  })
  it('gives each coloured pane its own picture, none twice', () => {
    const seen = new Set<string>()
    for (const id of panes) {
      expect(FENCE_ICONS).toContain(id)
      seen.add(paintFenceIcon(id).join())
    }
    expect(seen.size).toBe(16)
    expect(FENCE_ICONS.length).toBe(new Set(FENCE_ICONS).size)
  })
})

describe('carpets', () => {
  it.each(carpets)('item %i: placed on every side keeps its kind, broken gives itself back', item => {
    for (let face = 0; face < 6; face++) {
      const g = fresh()
      g.world.set(3, 8, 3, B.stone)
      const [nx, ny, nz] = normals[face]
      const at = { x: 3 + nx, y: 8 + ny, z: 3 + nz }
      g.world.set(at.x, at.y - 1, at.z, B.stone) // support below every spot
      const ok = place(g.world, g.player, hitOf(3, 8, 3, face), item, 0, false)
      expect(ok).toBe(true)
      expect(g.world.get(at.x, at.y, at.z)).toBe(B.carpet)
      expect(g.world.meta(at.x, at.y, at.z)).toBe(ITEMS[item].kind << 4)
      g.entities.all.length = 0
      g.game.breakBlock(at, 0)
      expect(g.world.get(at.x, at.y, at.z)).toBe(0)
      expect(g.entities.all.filter(e => e.s.id).map(e => e.s.id)).toEqual([item])
    }
  })
  it('needs something to stand on, and not another carpet', () => {
    const g = fresh()
    g.world.set(3, 8, 3, B.stone)
    expect(place(g.world, g.player, hitOf(3, 8, 3, 4), I.red_carpet, 0, false)).toBe(false) // nothing under the spot beside
    expect(place(g.world, g.player, hitOf(3, 8, 3, 3), I.red_carpet, 0, false)).toBe(true)
    expect(place(g.world, g.player, hitOf(3, 9, 3, 3), I.blue_carpet, 0, false)).toBe(false)
    expect(g.world.get(3, 10, 3)).toBe(0)
    expect(carries(B.carpet, 0, 3)).toBe(false)
  })
  it('drops when its support is removed, giving back its kind', () => {
    const g = fresh()
    g.world.set(3, 8, 3, B.stone)
    expect(place(g.world, g.player, hitOf(3, 8, 3, 3), I.pink_carpet, 0, false)).toBe(true)
    g.entities.all.length = 0
    g.world.set(3, 8, 3, 0)
    for (let i = 0; i < 10; i++) g.tick(neutral())
    expect(g.world.get(3, 9, 3)).toBe(0)
    expect(g.entities.all.filter(e => e.s.id).map(e => e.s.id)).toEqual([I.pink_carpet])
  })
  it('an explosion breaks carpets and gives their kinds back', () => {
    const g = fresh()
    for (let k = 0; k < 4; k++) g.world.set(4 + k, 4, 4, B.carpet, (k + 5) << 4)
    g.entities.all.length = 0
    g.game.explode({ x: 5.5, y: 4.5, z: 4.5 }, 5, true)
    const got = g.entities.all.filter(e => e.s.id).map(e => e.s.id)
    const mine = got.filter(id => id >= 391)
    for (const id of mine) expect(carpets).toContain(id)
    expect(mine.length).toBeGreaterThan(0)
  })
  it('loots its kind', () => {
    for (let k = 0; k < 16; k++) expect(loot(B.carpet, k << 4, 0).map(s => s.id)).toEqual([carpets[k]])
  })
})

describe('coloured panes', () => {
  it.each(panes)('item %i: placed on every side keeps its kind, broken drops nothing', item => {
    for (let face = 0; face < 6; face++) {
      const g = fresh()
      g.world.set(3, 8, 3, B.stone)
      const [nx, ny, nz] = normals[face]
      expect(place(g.world, g.player, hitOf(3, 8, 3, face), item, 0, false)).toBe(true)
      const at = { x: 3 + nx, y: 8 + ny, z: 3 + nz }
      expect(g.world.get(at.x, at.y, at.z)).toBe(B.coloured_pane)
      expect(g.world.meta(at.x, at.y, at.z) >> 4).toBe(ITEMS[item].kind)
      g.entities.all.length = 0
      g.game.breakBlock(at, I.iron_pickaxe)
      expect(g.world.get(at.x, at.y, at.z)).toBe(0)
      expect(g.entities.all.filter(e => e.s.id)).toEqual([])
    }
  })
  it('joins panes, bars, glass, coloured glass and cubes, and keeps its kind when rejoining', () => {
    const g = fresh()
    const w = g.world
    w.set(5, 6, 5, B.coloured_pane, 9 << 4)
    for (const [dx, dz, id, bit] of [[0, -1, B.glass_pane, 1], [1, 0, B.iron_bars, 2], [0, 1, B.coloured_glass, 4], [-1, 0, B.stone, 8]] as const) {
      w.set(5 + dx, 6, 5 + dz, id)
      expect(w.meta(5, 6, 5) & bit).toBe(bit)
      expect(w.meta(5, 6, 5) >> 4).toBe(9)
    }
    w.set(5, 6, 4, 0)
    expect(w.meta(5, 6, 5) & 1).toBe(0)
    expect(w.meta(5, 6, 5) >> 4).toBe(9)
    w.set(5, 6, 4, B.coloured_pane, 3 << 4)
    expect(w.meta(5, 6, 4) & 4).toBe(4)
    expect(w.meta(5, 6, 4) >> 4).toBe(3)
    expect(w.meta(5, 6, 5) & 1).toBe(1)
    // A fence does not join a pane.
    w.set(8, 6, 8, B.coloured_pane, 1 << 4)
    w.set(9, 6, 8, B.oak_fence)
    expect(w.meta(8, 6, 8) & 2).toBe(0)
  })
  it('an explosion drops no pane', () => {
    const g = fresh()
    for (let k = 0; k < 16; k++) g.world.set(4 + k % 4, 4 + (k >> 2), 4, B.coloured_pane, k << 4)
    g.entities.all.length = 0
    g.game.explode({ x: 5.5, y: 5.5, z: 4.5 }, 5, true)
    expect(g.entities.all.filter(e => e.s.id >= 335)).toEqual([])
  })
})

describe('carpets and panes: kinds stay apart', () => {
  it('different kinds never merge in stacks, bags or chests', () => {
    for (const set of [panes, carpets]) {
      const a = stack(set[5], 10), b = stack(set[12], 5)
      expect(transfer(a, b)).toBe(0)
      const s = [stack(), stack(), stack()]
      store(stack(set[5], 3), s); store(stack(set[12], 3), s); store(stack(set[5], 3), s)
      expect(s.map(x => [x.id, x.count])).toEqual([[set[5], 6], [set[12], 3], [0, 0]])
    }
    expect(transfer(stack(I.red_carpet, 3), stack(I.red_glass_pane, 1))).toBe(0)
  })
  it('dropped carpets and panes are picked up as the same kinds', () => {
    const g = fresh()
    for (const id of [I.red_carpet, I.blue_carpet, I.red_glass_pane]) g.entities.drop(stack(id, 2), { x: 12.5, y: 4, z: 12.5 })
    for (let i = 0; i < 80; i++) g.tick(neutral())
    const have = (id: number) => g.data.bag.pack.filter(s => s.id === id).reduce((n, s) => n + s.count, 0)
    expect([have(I.red_carpet), have(I.blue_carpet), have(I.red_glass_pane)]).toEqual([2, 2, 2])
  })
})

describe('carpets and panes: recipes', () => {
  it('two wool of a colour make 3 carpets, all 16 colours', () => {
    for (const c of COLOURS) expect(craft(c + '_wool', c + '_wool')).toEqual(stack(I[c + '_carpet'], 3))
    expect(craft('red_wool', 'blue_wool')).toBeUndefined()
  })
  it('six coloured glass make 16 panes, all 16 colours', () => {
    for (const c of COLOURS) expect(craft(...Array(6).fill(c + '_glass'))).toEqual(stack(I[c + '_glass_pane'], 16))
  })
  it('eight glass panes around a dye make 8 coloured panes', () => {
    for (const c of COLOURS) {
      const ring = Array(9).fill('glass_pane'); ring[4] = c + '_dye'
      expect(craft(...ring)).toEqual(stack(I[c + '_glass_pane'], 8))
    }
  })
})

describe('carpets and panes: saved worlds', () => {
  it('files out and in with every kind of both', () => {
    const c = new Chunk(0, 0)
    c.modified = true
    for (let m = 0; m < 256; m++) { c.ids[300 + m] = B.carpet; c.meta[300 + m] = m; c.ids[600 + m] = B.coloured_pane; c.meta[600 + m] = m }
    const back = decodeChunks(encodeChunks([c]))[0]
    expect(Buffer.from(back.ids).equals(c.ids) && Buffer.from(back.meta).equals(c.meta)).toBe(true)
  })
  it('a world saved before opens the same', () => {
    const [chunk] = decodeChunks(v2Fixture.changedChunk)
    expect([...new Set(chunk.ids)].every(id => id < B.coloured_glass)).toBe(true)
  })
})
