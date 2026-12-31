import { describe, expect, it } from 'vitest'
import { World } from './world'
import { B, BLOCKS, TILE } from './blocks'
import { Chunk } from './chunk'
import { meshChunk } from './mesh'
import { joins } from './joins'

const at = (x: number, y: number, z: number) => y * 256 + z * 16 + x
/** What each face of the only block in a chunk says about its picture (bits 8..10). */
function fits(id: number, meta = 0) {
  const c = new Chunk(0, 0)
  c.ids[at(5, 9, 5)] = id; c.meta[at(5, 9, 5)] = meta
  const m = meshChunk(c), out = new Set<number>()
  for (const words of [m.solid, m.cutout, m.transparent]) for (let i = 1; i < words.length; i += 2) out.add(words[i] >> 8 & 7)
  return [...out].sort()
}
const faces = [0, 1, 2, 3, 4, 5]

describe('every part of a block shows its own part of the picture', () => {
  it.each(['stone', 'oak_slab', 'oak_stairs', 'oak_fence', 'oak_fence_gate', 'oak_trapdoor', 'oak_door', 'glass_pane', 'iron_bars',
    'coloured_glass', 'coloured_pane', 'carpet', 'wall_picture', 'ladder', 'farmland', 'snow', 'cake'])('%s: by its place in the cell', key => {
    expect(fits(B[key])).toEqual(faces)
  })
  it.each(['lantern', 'flower_pot', 'bed'])('%s: painted to fill its faces', key => {
    expect(fits(B[key])).toEqual([6])
  })
  it('a torch keeps its own piece on the floor and on every wall', () => {
    for (let m = 0; m < 5; m++) expect(fits(B.torch, m)).toEqual([7])
  })
  it('a bitten cake still has every face, and its cut face shows the inside', () => {
    for (let m = 0; m < 7; m++) expect(fits(B.cake, m)).toEqual(faces)
  })
  it('plants are whole pictures', () => {
    for (const b of BLOCKS) if (b.shape === 'cross') expect(fits(b.id), b.key).toEqual([6])
  })
  it('no seam between panes or carpets of two colours, but one between two glass blocks', () => {
    const quads = (id: number, a: number, b: number) => {
      const c = new Chunk(0, 0)
      const w = { get: (x: number, y: number, z: number) => c.ids[at(x, y, z)] ?? 0, meta: (x: number, y: number, z: number) => c.meta[at(x, y, z)] ?? 0 }
      for (const [x, k] of [[5, a], [6, b]]) { c.ids[at(x, 9, 5)] = id; c.meta[at(x, 9, 5)] = k << 4 }
      if (id === B.coloured_pane) for (const x of [5, 6]) c.meta[at(x, 9, 5)] |= joins(w as never, x, 9, 5, id)
      const m = meshChunk(c)
      return (m.solid.length + m.cutout.length + m.transparent.length) / 12
    }
    for (const id of [B.coloured_pane, B.carpet]) expect(quads(id, 3, 9), BLOCKS[id].key).toBe(quads(id, 3, 3))
    expect(quads(B.coloured_glass, 3, 9)).toBe(quads(B.coloured_glass, 3, 3) + 2)
  })
})

it.each([false, true])('lights recessed tops in a grass field, mirror %s', mirror => {
  const world = new World(1), c = new Chunk(0, 0), i = at(5, 9, 5)
  if (mirror) world.mirror = { beforeAttach() {}, focus() {} }
  c.ids.fill(B.grass, 9 * 256, 10 * 256)
  world.attach(c)
  const check = (chunk: Chunk, id: number) => {
    const m = meshChunk(chunk)
    let found = false
    for (const words of [m.solid, m.cutout, m.transparent]) for (let k = 0; k < words.length; k += 2) {
      const y = words[k] >>> 18 & 4095, b = words[k+1]
      if (y <= 144 || y >= 160 || (b >> 27 & 15) !== 10) continue
      found = true
      expect(b >> 13 & 63, BLOCKS[id].key).toBe(4 * chunk.sky[i])
      expect(b >> 11 & 3, BLOCKS[id].key).toBe(0)
    }
    expect(found, BLOCKS[id].key).toBe(true)
  }
  for (const key of ['farmland','oak_slab','oak_stairs','snow','carpet','cake','bed','oak_trapdoor']) {
    world.set(5, 9, 5, B[key])
    check(c, B[key])
    if (key === 'farmland') {
      const saved = new Chunk(0, 0)
      saved.ids.set(c.ids)
      new World(1).attach(saved)
      check(saved, B.farmland)
      world.set(5, 9, 5, B.dirt)
      expect(c.sky[i]).toBe(0)
    }
  }
})

it('the cut uses the lower eight rows of cake_inner without a dark strip from the floor', () => {
  const c = new Chunk(0, 0)
  c.ids.fill(B.stone, 0, 9 * 256)
  c.ids[at(5, 9, 5)] = B.cake
  c.meta[at(5, 9, 5)] = 2
  new World(1).attach(c)
  const words = meshChunk(c).solid, rows = new Set<number>()
  for (let i = 0; i < words.length; i += 2) if ((words[i+1] & 255) === TILE.cake_inner) {
    expect(words[i+1] >> 8 & 7).toBe(0)
    rows.add(16 - ((words[i] >>> 18 & 4095) - 144))
    expect(words[i+1] >> 13 & 63).toBe(60)
  }
  expect([...rows].sort((a,b) => a-b)).toEqual([8,16])
})
