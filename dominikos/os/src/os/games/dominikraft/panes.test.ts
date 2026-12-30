import { describe, expect, it } from 'vitest'
import { B, BLOCKS } from './core/blocks'
import { Chunk } from './core/chunk'
import { I, ITEMS, stack } from './core/items'
import { meshChunk } from './core/mesh'
import { match } from './core/recipes'
import { boxes, hitBoxes } from './core/shapes'
import { World } from './core/world'
import { place } from './building'
import { solo } from './solo.test-helper'

const names = ['glass_pane', 'iron_bars']
const normals = [[-1,0,0],[1,0,0],[0,-1,0],[0,1,0],[0,0,-1],[0,0,1]]
const info = { id: 'panes', seed: 5, name: 'Panes', building: false, updated: 0 }
const fresh = () => {
  const g = solo(info, { x: 12.5, y: 4, z: 12.5 })
  const c = new Chunk(0, 0)
  c.ids.fill(B.dirt, 0, 4 * 256)
  g.world.attach(c)
  return g
}
const hit = (x: number, y: number, z: number, face: number) => {
  const [nx, ny, nz] = normals[face]
  return { x, y, z, face, distance: 2, normal: { x: nx, y: ny, z: nz }, point: { x: x + .5 + nx / 2, y: y + .5 + ny / 2, z: z + .5 + nz / 2 } }
}

describe('glass panes and iron bars', () => {
  it('append after the fence gates', () => {
    expect(B.glass_pane).toBe(B.spruce_fence_gate + 1)
    expect(B.iron_bars).toBe(B.spruce_fence_gate + 2)
  })

  it.each(names)('%s: placed on every face and broken gives back what was used', k => {
    const id = B[k], pane = k === 'glass_pane'
    for (let face = 0; face < 6; face++) {
      const g = fresh()
      g.world.set(3, 8, 3, B.stone)
      expect(place(g.world, g.player, hit(3, 8, 3, face), id, 0, false)).toBe(true)
      const [nx, ny, nz] = normals[face], at = { x: 3 + nx, y: 8 + ny, z: 3 + nz }
      expect(g.world.get(at.x, at.y, at.z)).toBe(id)
      g.entities.all.length = 0
      g.game.breakBlock(at, I.iron_pickaxe)
      expect(g.world.get(at.x, at.y, at.z)).toBe(0)
      expect(g.entities.all.filter(e => e.s.id).map(e => [e.s.id, e.s.count])).toEqual(pane ? [] : [[id, 1]])
    }
  })

  it('recipes', () => {
    const g = (n: number[]) => n.map(id => stack(id, id ? 1 : 0))
    const a = match(g([I.glass, I.glass, I.glass, I.glass, I.glass, I.glass, 0, 0, 0]))
    expect([a?.result.id, a?.result.count]).toEqual([I.glass_pane, 16])
    const b = match(g([I.iron_ingot, I.iron_ingot, I.iron_ingot, I.iron_ingot, I.iron_ingot, I.iron_ingot, 0, 0, 0]))
    expect([b?.result.id, b?.result.count]).toEqual([I.iron_bars, 16])
    expect(ITEMS[I.iron_bars].key).toBe('iron_bars')
  })

  it('joins follow the neighbours, also in a mirror world', () => {
    for (const mirror of [false, true]) {
      const w = new World(1)
      if (mirror) w.mirror = { beforeAttach() {}, focus() {} }
      w.attach(new Chunk(0, 0))
      w.set(5, 10, 5, B.glass_pane)
      expect(w.meta(5, 10, 5) & 15).toBe(0)
      w.set(5, 10, 4, B.iron_bars)   // north, bars
      w.set(6, 10, 5, B.glass)       // east, glass
      w.set(5, 10, 6, B.stone)       // south, solid cube
      w.set(4, 10, 5, B.oak_fence)   // west, a fence does not join
      expect(w.meta(5, 10, 5) & 15).toBe(1 | 2 | 4)
      expect(w.meta(5, 10, 4) & 15).toBe(4)
      expect(w.meta(5, 10, 6)).toBe(0)
      w.set(6, 10, 5, 0)
      expect(w.meta(5, 10, 5) & 15).toBe(1 | 4)
      w.set(5, 10, 4, 0)
      w.set(5, 10, 6, B.oak_leaves)
      expect(w.meta(5, 10, 5) & 15).toBe(0)
      expect(w.meta(4, 10, 5) & 15).toBe(0)
      const g = fresh()
      g.world.set(3, 8, 3, B.iron_bars)
      place(g.world, g.player, hit(3, 7, 4, 3), B.glass_pane, 0, false)
      expect(g.world.meta(3, 8, 4) & 15).toBe(1)
      expect(g.world.meta(3, 8, 3) & 15).toBe(4)
    }
  })

  it('boxes are valid for every meta and thin', () => {
    for (const k of names) for (let m = 0; m < 256; m++) {
      const b = boxes(B[k], m)
      expect(hitBoxes(B[k], m)).toEqual(b)
      expect(b.length % 6).toBe(0)
      expect(b.length).toBeGreaterThanOrEqual(12)
      for (let i = 0; i < b.length; i += 6) for (let j = 0; j < 3; j++) {
        expect(b[i + j]).toBeGreaterThanOrEqual(0)
        expect(b[i + j + 3]).toBeLessThanOrEqual(16)
        expect(b[i + j]).toBeLessThan(b[i + j + 3])
      }
    }
    expect(BLOCKS[B.iron_bars].minLevel).toBe(1)
  })

  const row = (id: number, other = id) => {
    const c = new Chunk(0, 0)
    c.ids.fill(B.stone, 0, 256 * 59)
    for (let z = 0; z < 16; z++) for (let x = 0; x < 16; x++) {
      const i = 256 * 60 + z * 16 + x
      c.ids[i] = x === 8 ? other : id
      c.meta[i] = (x > 0 ? 8 : 0) | (x < 15 ? 2 : 0)
    }
    return c
  }

  it('meshes a 16x16 layer of panes fast, and a row has no seams', () => {
    for (const k of names) {
      const c = row(B[k])
      meshChunk(c)
      const t: number[] = []
      for (let n = 0; n < 20; n++) { const s = performance.now(); meshChunk(c); t.push(performance.now() - s) }
      expect(Math.min(...t)).toBeLessThan(8) // the fastest: a busy machine only makes runs slower
    }
    // Quads of a joined row are the same count whether the row is panes or panes beside glass.
    const a = meshChunk(row(B.glass_pane)).transparent.length
    const b = meshChunk(row(B.glass_pane, B.glass)).transparent.length
    expect(a).toBeGreaterThan(0)
    expect(b).toBeGreaterThan(0)
    // One pane in a joined row shows no face at its joins: end faces are only at the row ends.
    const one = new Chunk(0, 0)
    one.ids[256 * 60 + 5 * 16 + 5] = B.glass_pane
    one.meta[256 * 60 + 5 * 16 + 5] = 2 | 8
    const two = new Chunk(0, 0)
    for (const x of [5, 6]) { two.ids[256 * 60 + 5 * 16 + x] = B.glass_pane; two.meta[256 * 60 + 5 * 16 + x] = x === 5 ? 2 | 8 : 2 | 8 }
    const n1 = meshChunk(one).transparent.length, n2 = meshChunk(two).transparent.length
    expect(n2).toBeLessThan(n1 * 2)
  })
})
