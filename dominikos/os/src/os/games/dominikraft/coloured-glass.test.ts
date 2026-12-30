import { describe, expect, it } from 'vitest'
import { B, BLOCKS, FAMILY, TILES, TILE, blockName, faceTile } from './core/blocks'
import { Chunk } from './core/chunk'
import { COLOURS, FAMILIES } from './core/families'
import { I, ITEMS, itemFor, stack, store, transfer } from './core/items'
import { CLASS, GLASS } from './core/joins'
import { meshChunk } from './core/mesh'
import { boxes } from './core/shapes'
import { decodeChunks, encodeChunks } from './core/save'
import { neutral } from './game'
import { place } from './building'
import { decode, encode } from './net/wire'
import { cleanStack } from './trust'
import { v2Fixture } from './v2-fixture'
import { solo } from './solo.test-helper'
import { paintTile } from './render/tiles'

const info = { id: 'cg', seed: 5, name: 'Glass', building: false, updated: 0 }
const fresh = () => {
  const g = solo(info, { x: 12.5, y: 4, z: 12.5 })
  const c = new Chunk(0, 0)
  c.ids.fill(B.dirt, 0, 4 * 256)
  g.world.attach(c)
  return g
}
const normals = [[-1,0,0],[1,0,0],[0,-1,0],[0,1,0],[0,0,-1],[0,0,1]]
const glass = FAMILIES[0].items.map(k => I[k])

describe('coloured glass: the family system', () => {
  it('has block 100 and 16 items from 335, in the saved order', () => {
    expect(B.coloured_glass).toBe(100)
    expect(glass).toEqual(Array.from({ length: 16 }, (_, k) => 335 + k))
    glass.forEach((id, k) => {
      expect(ITEMS[id]).toMatchObject({ block: 100, kind: k, stack: 64 })
      expect(itemFor(100, k << 4)).toBe(id)
      expect(itemFor(100, (k << 4) | 7)).toBe(id)
    })
    expect(ITEMS[I.white_glass].name).toBe('White glass')
    expect(ITEMS[I.light_grey_glass].name).toBe('Light grey glass')
    expect(COLOURS[3]).toBe('black')
    expect(TILES.length).toBeLessThanOrEqual(256)
  })
  it('keeps old ids: ordinary blocks give themselves back', () => {
    for (const b of BLOCKS) if (!FAMILY[b.id]) expect(itemFor(b.id, 0x50)).toBe(b.id)
    expect(ITEMS[B.stone]).toMatchObject({ block: B.stone, kind: 0 })
    expect(ITEMS[I.wheat].block).toBe(0)
  })
  it('names, tiles and boxes are valid for every id and every meta byte', () => {
    for (const b of BLOCKS) for (let m = 0; m < 256; m++) {
      expect(typeof blockName(b.id, m)).toBe('string')
      expect(boxes(b.id, m).length % 6).toBe(0)
      expect(itemFor(b.id, m)).toBeLessThan(ITEMS.length)
      expect(ITEMS[itemFor(b.id, m)]).toBeTruthy()
      for (let f = 0; f < 6; f++) {
        const t = faceTile(b.id, m, f)
        expect(Number.isInteger(t) && t >= 0 && t < 256 && t < TILES.length, `${b.key} ${m} ${f}`).toBe(true)
      }
    }
  })
  it('each kind has its own tile and a name; nothing throws while painting', () => {
    const seen = new Set<number>()
    for (let k = 0; k < 16; k++) {
      const t = faceTile(B.coloured_glass, k << 4, 0)
      expect(TILES[t]).toBe(COLOURS[k] + '_glass')
      expect(TILE[COLOURS[k] + '_glass']).toBe(t)
      seen.add(t)
      expect(paintTile(TILES[t])).toHaveLength(1024)
    }
    expect(seen.size).toBe(16)
    expect(paintTile('nothing_painted_yet')).toHaveLength(1024)
  })
  it('is glass for panes', () => {
    expect(CLASS[B.coloured_glass]).toBe(GLASS)
    expect(BLOCKS[B.coloured_glass]).toMatchObject({ opaque: false, solid: true, drop: null, sound: 'glass' })
  })
})

describe('coloured glass: building and breaking', () => {
  it.each(glass)('item %i: placed on every side keeps its kind, broken drops nothing', item => {
    const kind = ITEMS[item].kind
    for (let face = 0; face < 6; face++) {
      const g = fresh()
      g.world.set(3, 8, 3, B.stone)
      const [nx, ny, nz] = normals[face]
      const hit = { x: 3, y: 8, z: 3, face, distance: 2, normal: { x: nx, y: ny, z: nz },
        point: { x: 3.5 + nx / 2, y: 8.5 + ny / 2, z: 3.5 + nz / 2 } }
      expect(place(g.world, g.player, hit, item, 0, false)).toBe(true)
      const at = { x: 3 + nx, y: 8 + ny, z: 3 + nz }
      expect(g.world.get(at.x, at.y, at.z)).toBe(B.coloured_glass)
      expect(g.world.meta(at.x, at.y, at.z)).toBe(kind << 4)
      g.entities.all.length = 0
      g.game.breakBlock(at, I.iron_pickaxe)
      expect(g.world.get(at.x, at.y, at.z)).toBe(0)
      expect(g.entities.all.filter(e => e.s.id)).toEqual([])
    }
  })
  it('the block id as an item places kind 0; non-block items place nothing', () => {
    const g = fresh()
    g.world.set(3, 8, 3, B.stone)
    const hit = { x: 3, y: 8, z: 3, face: 3, distance: 2, normal: { x: 0, y: 1, z: 0 }, point: { x: 3.5, y: 9, z: 3.5 } }
    expect(place(g.world, g.player, hit, I.wheat, 0, false)).toBe(false)
    expect(place(g.world, g.player, hit, B.coloured_glass, 0, false)).toBe(true)
    expect(g.world.meta(3, 9, 3)).toBe(0)
  })
  it('an explosion breaks every kind and drops nothing', () => {
    const g = fresh()
    for (let k = 0; k < 16; k++) g.world.set(4 + k % 4, 4 + (k >> 2), 4, B.coloured_glass, k << 4)
    g.entities.all.length = 0
    g.game.explode({ x: 5.5, y: 5.5, z: 4.5 }, 5, true)
    let left = 0
    for (let k = 0; k < 16; k++) if (g.world.get(4 + k % 4, 4 + (k >> 2), 4)) left++
    expect(left).toBeLessThan(16)
    expect(g.entities.all.filter(e => e.s.id === B.coloured_glass || e.s.id >= 335)).toEqual([])
  })
  it('a break effect carries the kind item for the crumbs', () => {
    const effects: { kind: string; id: number }[] = []
    const g = solo(info, { x: 12.5, y: 4, z: 12.5 }, undefined, e => effects.push(e))
    const c = new Chunk(0, 0)
    g.world.attach(c)
    g.world.set(2, 8, 2, B.coloured_glass, 5 << 4)
    g.game.breakBlock({ x: 2, y: 8, z: 2 }, 0)
    expect(effects.find(e => e.kind === 'break')?.id).toBe(I.red_glass)
  })
})

describe('coloured glass: kinds stay apart', () => {
  it('red and blue never merge in a stack, a bag or a chest', () => {
    const red = stack(I.red_glass, 10), blue = stack(I.blue_glass, 5)
    expect(transfer(red, blue)).toBe(0)
    expect(blue).toMatchObject({ id: I.blue_glass, count: 5 })
    const slots = [stack(), stack(), stack()]
    store(stack(I.red_glass, 3), slots)
    store(stack(I.blue_glass, 3), slots)
    store(stack(I.red_glass, 3), slots)
    expect(slots.map(s => [s.id, s.count])).toEqual([[I.red_glass, 6], [I.blue_glass, 3], [0, 0]])
  })
  it('dropped red and blue glass are picked up as red and blue', () => {
    const g = fresh()
    g.entities.drop(stack(I.red_glass, 2), { x: 12.5, y: 4, z: 12.5 })
    g.entities.drop(stack(I.blue_glass, 3), { x: 12.5, y: 4, z: 12.5 })
    for (let i = 0; i < 80; i++) g.tick(neutral())
    const have = (id: number) => g.data.bag.pack.filter(s => s.id === id).reduce((n, s) => n + s.count, 0)
    expect([have(I.red_glass), have(I.blue_glass)]).toEqual([2, 3])
  })
  it('trusts and sends items 335 and up', () => {
    expect(cleanStack({ id: I.pink_glass, count: 64, wear: 0 })).toEqual({ id: I.pink_glass, count: 64, wear: 0 })
    expect(cleanStack({ id: 351, count: 1, wear: 0 }).id).toBe(0)
    const msg = { kind: 'effects', seq: 1, effects: [{ kind: 'break', id: I.pink_glass, at: { x: 1, y: 2, z: 3 } }] } as never
    expect(decode(encode(msg))).toEqual(msg)
  })
})

describe('coloured glass: drawing', () => {
  const chunk = (a: [number, number], b: [number, number]) => {
    const c = new Chunk(0, 0)
    c.ids[256 * 4 + 16 * 4 + 4] = B.coloured_glass; c.meta[256 * 4 + 16 * 4 + 4] = a[0]
    c.ids[256 * 4 + 16 * 4 + 5] = b[1] ? B.coloured_glass : B.glass; c.meta[256 * 4 + 16 * 4 + 5] = b[0]
    return c
  }
  const quads = (c: Chunk) => meshChunk(c).transparent.length
  it('keeps the face between two kinds, hides it between the same kind', () => {
    const same = quads(chunk([5 << 4, 1], [5 << 4, 1])), different = quads(chunk([5 << 4, 1], [12 << 4, 1]))
    expect(different).toBeGreaterThan(same)
    // Low bits never matter for a cube.
    expect(quads(chunk([(5 << 4) | 3, 1], [5 << 4, 1]))).toBe(same)
  })
  it('keeps the face between coloured and plain glass', () => {
    const same = quads(chunk([0, 1], [0, 1]))
    expect(quads(chunk([0, 1], [0, 0]))).toBeGreaterThan(same)
  })
})

describe('coloured glass: saved worlds', () => {
  it('files out and in with every kind and every shape bit', () => {
    const c = new Chunk(0, 0)
    c.modified = true
    for (let m = 0; m < 256; m++) { c.ids[300 + m] = B.coloured_glass; c.meta[300 + m] = m }
    const back = decodeChunks(encodeChunks([c]))[0]
    expect(Buffer.from(back.ids).equals(c.ids) && Buffer.from(back.meta).equals(c.meta)).toBe(true)
    for (let m = 0; m < 256; m++) expect(back.meta[300 + m] >> 4).toBe(m >> 4)
  })
  it('a world saved before opens the same', () => {
    const [chunk] = decodeChunks(v2Fixture.changedChunk)
    const again = decodeChunks(encodeChunks([chunk]))[0]
    expect(Buffer.from(again.ids).equals(chunk.ids) && Buffer.from(again.meta).equals(chunk.meta)).toBe(true)
    expect([...new Set(chunk.ids)].every(id => id < B.coloured_glass)).toBe(true)
    expect(BLOCKS[B.cage + 25].key).toBe('flower_pot')
    expect(BLOCKS[B.coloured_glass - 1].key).toBe('flower_pot')
  })
})
