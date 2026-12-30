import { describe, expect, it } from 'vitest'
import { B, BLOCKS, FACING, TILE, TILES, WOODS } from './core/blocks'
import { Chunk } from './core/chunk'
import { I, stack } from './core/items'
import { match } from './core/recipes'
import { boxes } from './core/shapes'
import { place } from './building'
import { solo } from './solo.test-helper'

const info = { id: 'blocks-1a', seed: 5, name: 'Blocks', building: false, updated: 0 }
const fresh = () => {
  const g = solo(info, { x: 12.5, y: 4, z: 12.5 })
  const c = new Chunk(0, 0)
  c.ids.fill(B.dirt, 0, 4 * 256)
  g.world.attach(c)
  return g
}
const names = ['birch_slab','birch_stairs','spruce_slab','spruce_stairs','stone_brick_slab','stone_brick_stairs',
  'brick_slab','brick_stairs','sandstone_slab','sandstone_stairs','birch_door','spruce_door',
  'oak_trapdoor','birch_trapdoor','spruce_trapdoor']
const normals = [[-1,0,0],[1,0,0],[0,-1,0],[0,1,0],[0,0,-1],[0,0,1]]

describe('step 1 blocks', () => {
  it('append after cage in plan order', () => {
    names.forEach((k, i) => expect(B[k]).toBe(B.cage + 1 + i))
    expect(BLOCKS[B.oak_door].key).toBe('oak_door')
    expect(TILE.birch_door_upper).toBeDefined()
    expect(TILES.length).toBeLessThanOrEqual(256)
  })

  it.each(names)('%s: placed on every face and broken gives back what was used', k => {
    const id = B[k], door = BLOCKS[id].shape === 'door'
    const tool = BLOCKS[id].tool === 'axe' ? I.iron_axe : I.iron_pickaxe
    for (let face = 0; face < 6; face++) {
      if (door && face === 2) continue // nothing to stand a door on
      for (const upper of [false, true]) {
        const g = fresh()
        const y = door ? 4 : 8
        g.world.set(3, y, 3, B.stone)
        const [nx, ny, nz] = normals[face]
        const hit = { x: 3, y, z: 3, face, distance: 2, normal: { x: nx, y: ny, z: nz },
          point: { x: 3.5 + nx / 2, y: y + (nx || nz ? (upper ? .8 : .2) : .5) + ny / 2, z: 3.5 + nz / 2 } }
        expect(place(g.world, g.player, hit, id, 0, false)).toBe(true)
        const at = { x: 3 + nx, y: y + ny, z: 3 + nz }
        expect(g.world.get(at.x, at.y, at.z)).toBe(id)
        if (door) expect(g.world.get(at.x, at.y + 1, at.z)).toBe(id)
        g.entities.all.length = 0
        g.game.breakBlock(door && upper ? { ...at, y: at.y + 1 } : at, tool)
        expect(g.world.get(at.x, at.y, at.z)).toBe(0)
        if (door) expect(g.world.get(at.x, at.y + 1, at.z)).toBe(0)
        const got = g.entities.all.filter(e => e.s.id).map(e => [e.s.id, e.s.count])
        expect(got).toEqual([[id, 1]])
      }
    }
  })

  it('trapdoor: side clicks pick the half, top is lower, bottom is upper, use toggles', () => {
    const g = fresh()
    g.world.set(3, 8, 3, B.stone)
    const at = (face: number, py: number) => {
      const [nx, ny, nz] = normals[face]
      return { x: 3, y: 8, z: 3, face, distance: 2, normal: { x: nx, y: ny, z: nz }, point: { x: 3.5, y: py, z: 3.5 } }
    }
    place(g.world, g.player, at(1, 8.8), B.oak_trapdoor, 0, false)
    expect(g.world.meta(4, 8, 3)).toBe(FACING.indexOf(1) | 4)
    place(g.world, g.player, at(5, 8.2), B.oak_trapdoor, 0, false)
    expect(g.world.meta(3, 8, 4)).toBe(FACING.indexOf(5))
    place(g.world, g.player, at(3, 9), B.oak_trapdoor, 0, false)
    expect(g.world.meta(3, 9, 3) & 4).toBe(0)
    place(g.world, g.player, at(2, 8), B.oak_trapdoor, 0, false)
    expect(g.world.meta(3, 7, 3) & 4).toBe(4)
    const hit = { ...at(1, 8.5), x: 4, face: 1 }
    expect(place(g.world, g.player, hit, 0, 0, false)).toBe(true)
    expect(g.world.meta(4, 8, 3) & 8).toBe(8)
  })

  it('every id and meta gives valid boxes', () => {
    for (let id = 0; id < BLOCKS.length; id++) for (let m = 0; m < 256; m++) {
      const b = boxes(id, m)
      expect(b.length % 6).toBe(0)
      for (let i = 0; i < b.length; i += 6) for (let j = 0; j < 3; j++) {
        expect(b[i + j]).toBeGreaterThanOrEqual(0)
        expect(b[i + j + 3]).toBeLessThanOrEqual(16)
        expect(b[i + j]).toBeLessThan(b[i + j + 3])
      }
    }
  })

  it('two slabs of a kind make the full block', () => {
    const full: Record<string, string> = { birch: 'birch_planks', spruce: 'spruce_planks', stone_brick: 'stone_bricks',
      brick: 'bricks', sandstone: 'sandstone' }
    for (const [k, v] of Object.entries(full)) {
      const g = fresh()
      g.world.set(3, 4, 3, B[k + '_slab'])
      const hit = { x: 3, y: 4, z: 3, face: 3, distance: 2, normal: { x: 0, y: 1, z: 0 }, point: { x: 3.5, y: 5, z: 3.5 } }
      place(g.world, g.player, hit, B[k + '_slab'], 0, false)
      expect(g.world.get(3, 4, 3)).toBe(B[v])
    }
  })

  it('each wood makes its own things', () => {
    for (const w of WOODS) {
      const p = I[w + '_planks'], grid = (n: number[]) => n.map(id => stack(id, id ? 1 : 0))
      expect(match(grid([p, p, p, 0, 0, 0, 0, 0, 0]))?.result.id).toBe(I[w + '_slab'])
      expect(match(grid([p, 0, 0, p, p, 0, p, p, p]))?.result.id).toBe(I[w + '_stairs'])
      expect(match(grid([p, p, 0, p, p, 0, p, p, 0]))?.result.id).toBe(I[w + '_door'])
      expect(match(grid([p, p, p, p, p, p, 0, 0, 0]))?.result.id).toBe(I[w + '_trapdoor'])
    }
    const o = I.oak_planks, b = I.birch_planks
    expect(match([stack(o, 1), stack(o, 1), stack(b, 1), stack(), stack(), stack(), stack(), stack(), stack()])).toBeUndefined()
  })

  it('an old world keeps its blocks', () => {
    // Every id an old save can hold still means the same block.
    const old = ['air','stone','cobblestone','mossy_cobblestone','dirt','grass','sand','sandstone']
    old.forEach((k, i) => expect(B[k]).toBe(i))
    expect(BLOCKS[B.cage].key).toBe('cage')
    expect(BLOCKS[B.packed_snow].key).toBe('packed_snow')
  })
})
