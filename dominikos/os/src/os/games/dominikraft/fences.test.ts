import { describe, expect, it, vi } from 'vitest'
import { B, BLOCKS, TALL } from './core/blocks'
import { Chunk } from './core/chunk'
import { I, ITEMS, stack } from './core/items'
import { joins } from './core/joins'
import { meshChunk } from './core/mesh'
import { body, physicsTick } from './core/physics'
import { match } from './core/recipes'
import { boxes, hitBoxes } from './core/shapes'
import { World } from './core/world'
import { place } from './building'
import { Creatures } from './creatures/index'
import { solo } from './solo.test-helper'

const woods = ['oak', 'birch', 'spruce']
const names = woods.flatMap(w => [w + '_fence', w + '_fence_gate'])
const normals = [[-1,0,0],[1,0,0],[0,-1,0],[0,1,0],[0,0,-1],[0,0,1]]
const info = { id: 'fences', seed: 5, name: 'Fences', building: false, updated: 0 }
const fresh = () => {
  const g = solo(info, { x: 12.5, y: 4, z: 12.5 })
  const c = new Chunk(0, 0)
  c.ids.fill(B.dirt, 0, 4 * 256)
  g.world.attach(c)
  return g
}
function flat(radius = 2, floor = 60) {
  const w = new World(42)
  for (let cx = -radius; cx <= radius; cx++) for (let cz = -radius; cz <= radius; cz++) {
    const c = new Chunk(cx, cz)
    c.ids.fill(B.stone, 0, 256 * (floor - 1))
    c.ids.fill(B.grass, 256 * (floor - 1), 256 * floor)
    w.attach(c)
  }
  return w
}
const hit = (x: number, y: number, z: number, face: number) => {
  const [nx, ny, nz] = normals[face]
  return { x, y, z, face, distance: 2, normal: { x: nx, y: ny, z: nz }, point: { x: x + .5 + nx / 2, y: y + .5 + ny / 2, z: z + .5 + nz / 2 } }
}

describe('fences and gates', () => {
  it('append after the trapdoors in plan order', () => {
    names.forEach((k, i) => expect(B[k]).toBe(B.spruce_trapdoor + 1 + [0, 3, 1, 4, 2, 5][i]))
    expect(B.oak_fence).toBe(B.spruce_trapdoor + 1)
    expect(B.spruce_fence_gate).toBe(B.spruce_trapdoor + 6)
    expect(BLOCKS[B.oak_fence].opaque).toBe(false)
  })

  it.each(names)('%s: placed on every face and broken gives back what was used', k => {
    const id = B[k]
    for (let face = 0; face < 6; face++) {
      const g = fresh()
      g.world.set(3, 8, 3, B.stone)
      expect(place(g.world, g.player, hit(3, 8, 3, face), id, 0, false)).toBe(true)
      const [nx, ny, nz] = normals[face], at = { x: 3 + nx, y: 8 + ny, z: 3 + nz }
      expect(g.world.get(at.x, at.y, at.z)).toBe(id)
      g.entities.all.length = 0
      g.game.breakBlock(at, I.iron_axe)
      expect(g.world.get(at.x, at.y, at.z)).toBe(0)
      expect(g.entities.all.filter(e => e.s.id).map(e => [e.s.id, e.s.count])).toEqual([[id, 1]])
    }
  })

  it('recipes and fuel', () => {
    for (const w of woods) {
      const p = I[w + '_planks'], s = I.stick, g = (n: number[]) => n.map(id => stack(id, id ? 1 : 0))
      const fence = match(g([p, s, p, p, s, p, 0, 0, 0]))
      expect(fence?.result.id).toBe(I[w + '_fence'])
      expect(fence?.result.count).toBe(3)
      const gate = match(g([s, p, s, s, p, s, 0, 0, 0]))
      expect(gate?.result.id).toBe(I[w + '_fence_gate'])
      expect(gate?.result.count).toBe(1)
      expect(ITEMS[I[w + '_fence']].fuel).toBe(15)
      expect(ITEMS[I[w + '_fence_gate']].fuel).toBe(15)
    }
  })

  it('joins follow the neighbours, also in a mirror world', () => {
    for (const mirror of [false, true]) {
      const w = new World(1)
      if (mirror) w.mirror = { beforeAttach() {}, focus() {} }
      w.attach(new Chunk(0, 0))
      w.set(5, 10, 5, B.oak_fence)
      expect(w.meta(5, 10, 5) & 15).toBe(0)
      w.set(5, 10, 4, B.birch_fence)       // north, any wood
      w.set(6, 10, 5, B.spruce_fence_gate) // east, a gate
      w.set(5, 10, 6, B.stone)             // south, a solid cube
      w.set(4, 10, 5, B.glass)             // west, glass does not join a fence
      expect(w.meta(5, 10, 5) & 15).toBe(1 | 2 | 4)
      expect(w.meta(5, 10, 4) & 15).toBe(4) // the north fence joins back
      expect(joins(w, 5, 10, 5)).toBe(7)
      w.set(6, 10, 5, 0)
      w.set(5, 10, 6, B.lit_pumpkin)
      expect(w.meta(5, 10, 5) & 15).toBe(1 | 4)
      w.set(5, 10, 4, 0)
      expect(w.meta(5, 10, 5) & 15).toBe(4)
      w.set(5, 10, 6, B.oak_leaves)
      expect(w.meta(5, 10, 5) & 15).toBe(0)
      // A fence placed beside others starts out joined.
      const g = fresh()
      g.world.set(3, 8, 3, B.oak_fence)
      place(g.world, g.player, hit(3, 7, 4, 3), B.oak_fence, 0, false)
      expect(g.world.meta(3, 8, 4) & 15).toBe(1)
      expect(g.world.meta(3, 8, 3) & 15).toBe(4)
    }
  })

  it('boxes and hitBoxes are valid for every id and meta', () => {
    for (let id = 0; id < BLOCKS.length; id++) for (let m = 0; m < 256; m++) {
      for (const [b, max] of [[boxes(id, m), 16], [hitBoxes(id, m), 24]] as const) {
        expect(b.length % 6).toBe(0)
        for (let i = 0; i < b.length; i += 6) for (let j = 0; j < 3; j++) {
          expect(b[i + j]).toBeGreaterThanOrEqual(0)
          expect(b[i + j + 3]).toBeLessThanOrEqual(max)
          expect(b[i + j]).toBeLessThan(b[i + j + 3])
        }
      }
    }
    expect(hitBoxes(B.oak_fence, 0)[4]).toBe(24)
    expect(hitBoxes(B.oak_fence_gate, 0).length).toBe(6)
    expect(hitBoxes(B.oak_fence_gate, 8).length).toBe(0)
    expect(boxes(B.oak_fence, 0)[4]).toBe(16)
    expect(TALL[B.oak_fence]).toBe(1)
    expect(TALL[B.stone]).toBe(0)
  })

  it('a gate opens away from the player and not onto a body', () => {
    const g = fresh()
    g.world.set(3, 8, 3, B.oak_fence_gate, 0)
    g.player.x = 3.5; g.player.y = 20; g.player.z = 0.5
    expect(place(g.world, g.player, hit(3, 8, 3, 1), 0, 0, false)).toBe(true)
    expect(g.world.meta(3, 8, 3)).toBe(2 | 8) // player in the north: leaves swing south
    expect(place(g.world, g.player, hit(3, 8, 3, 1), 0, 0, false)).toBe(true)
    expect(g.world.meta(3, 8, 3)).toBe(2)
    g.world.set(3, 8, 3, B.oak_fence_gate, 8)
    g.player.y = 8; g.player.x = 3.5; g.player.z = 3.5 // standing in the open gate
    expect(place(g.world, g.player, hit(3, 8, 3, 1), 0, 0, false)).toBe(false)
    expect(g.world.meta(3, 8, 3)).toBe(8)
    // Sneak does not use it.
    g.player.y = 20
    expect(place(g.world, g.player, hit(3, 8, 3, 1), I.oak_planks, 0, true)).toBe(true)
    expect(g.world.get(4, 8, 3)).toBe(B.oak_planks)
    expect(g.world.meta(3, 8, 3)).toBe(8)
  })

  it('nobody jumps onto or over a fence, but they walk through an open gate', () => {
    const w = flat()
    for (let x = 0; x < 16; x++) w.set(x, 60, 8, x === 8 ? B.oak_fence_gate : B.oak_fence)
    const b = body({ x: 4.5, y: 60, z: 6.5 }), v = { x: 0, y: 0, z: .2 }
    let top = 60
    for (let i = 0; i < 300; i++) {
      physicsTick(w, b, v, true)
      top = Math.max(top, b.y)
    }
    expect(b.z).toBeLessThan(8.1)
    expect(top).toBeLessThan(61.4)
    // Standing on a block beside the fence, the body still cannot walk into it.
    w.set(2, 60, 6, B.stone)
    const c = body({ x: 2.5, y: 61, z: 6.5 }), u = { x: .2, y: 0, z: 0 }
    w.set(3, 60, 6, B.oak_fence)
    for (let i = 0; i < 40; i++) physicsTick(w, c, u, false)
    expect(c.x).toBeLessThan(3.4)
    w.set(8, 60, 8, B.oak_fence_gate, 8)
    const d = body({ x: 8.5, y: 60, z: 6.5 }), t = { x: 0, y: 0, z: .2 }
    for (let i = 0; i < 40; i++) physicsTick(w, d, t, false)
    expect(d.z).toBeGreaterThan(9)
  })

  it('animals and a shambler stay in a closed ring and leave through an open gate', () => {
    const run = (open: boolean) => {
      const w = flat()
      for (let i = 4; i <= 11; i++) for (const [x, z] of [[i, 4], [i, 11], [4, i], [11, i]])
        w.set(x, 60, z, B.oak_fence)
      w.set(8, 60, 11, B.oak_fence_gate, open ? 8 : 0)
      const hooks = { hurtPlayer: vi.fn(), drop: vi.fn(), shoot: vi.fn(), explode: vi.fn(), sound: vi.fn() }
      const c = new Creatures(7, hooks, 0)
      c.spawnAt(w, 'goat', { x: 6.5, y: 60, z: 6.5 })
      c.spawnAt(w, 'cow', { x: 9.5, y: 60, z: 7.5 })
      c.spawnAt(w, 'shambler', { x: 8.5, y: 60, z: 8.5 })
      const ids = c.view().map(e => e.id)
      expect(ids.length).toBe(3)
      const pb = body({ x: 8.5, y: 60, z: 17.5 })
      pb.grounded = true
      const player = { body: pb, eye: { x: 8.5, y: 61.62, z: 17.5 }, yaw: 0, held: '', sneaking: false, safe: false }
      let left = 0, steps = 0
      for (; steps < 3000 && !left; steps++) {
        c.tick(w, player, .75)
        for (const e of c.view()) if (ids.includes(e.id) && (e.x < 4 || e.x > 12 || e.z < 4 || e.z > 12)) left++
      }
      return left
    }
    expect(run(false)).toBe(0)
    expect(run(true)).toBeGreaterThan(0)
  }, 60000)

  it('meshes a full layer of fences fast, and draws the faces next to them', () => {
    const c = new Chunk(0, 0)
    c.ids.fill(B.stone, 0, 256 * 59)
    for (let i = 0; i < 256; i++) c.ids[256 * 60 + i] = B.oak_fence
    for (let i = 0; i < 256; i++) c.meta[256 * 60 + i] = 15
    meshChunk(c)
    const times: number[] = []
    for (let n = 0; n < 20; n++) {
      const t = performance.now()
      meshChunk(c)
      times.push(performance.now() - t)
    }
    // The fastest run: another program on the machine only ever makes one slower.
    expect(Math.min(...times)).toBeLessThan(8)
    expect(meshChunk(c).cutout.length).toBeGreaterThan(0)
    // The top of a stone block under a fence is not hidden by it.
    const d = new Chunk(0, 0)
    d.ids.fill(B.stone, 0, 256 * 60)
    const bare = meshChunk(d).solid.length
    d.ids[256 * 60 + 17] = B.oak_fence
    expect(meshChunk(d).solid.length).toBe(bare)
  })
})
