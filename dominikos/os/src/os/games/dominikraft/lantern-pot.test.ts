import { describe, expect, it } from 'vitest'
import { B, BLOCKS, POT_PLANTS } from './core/blocks'
import { Chunk } from './core/chunk'
import { I, stack } from './core/items'
import { meshChunk } from './core/mesh'
import { match } from './core/recipes'
import { boxes } from './core/shapes'
import { place } from './building'
import { solo } from './solo.test-helper'
import type { Controls, View } from './game'

const normals = [[-1,0,0],[1,0,0],[0,-1,0],[0,1,0],[0,0,-1],[0,0,1]]
const info = { id: 'lp', seed: 5, name: 'Lantern', building: false, updated: 0 }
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
const items = (g: ReturnType<typeof fresh>) => g.entities.all.filter(e => e.s.id).map(e => [e.s.id, e.s.count])
const tickN = (g: ReturnType<typeof fresh>, n: number) => { for (let i = 0; i < n; i++) g.world.tick() }

describe('lantern', () => {
  it('appends after the iron bars, then the pot', () => {
    expect(B.lantern).toBe(B.iron_bars + 1)
    expect(B.flower_pot).toBe(B.iron_bars + 2)
  })

  it('placed on every face and broken gives back one lantern', () => {
    for (let face = 0; face < 6; face++) {
      const g = fresh()
      g.world.set(3, 8, 3, B.stone)
      const [nx, ny, nz] = normals[face], at = { x: 3 + nx, y: 8 + ny, z: 3 + nz }
      if (face !== 2) g.world.set(at.x, at.y - 1, at.z, B.stone) // a floor for the cell, but a bottom face hangs
      expect(place(g.world, g.player, hit(3, 8, 3, face), B.lantern, 0, false)).toBe(true)
      expect(g.world.get(at.x, at.y, at.z)).toBe(B.lantern)
      expect(g.world.meta(at.x, at.y, at.z)).toBe(face === 2 ? 1 : 0)
      g.entities.all.length = 0
      g.game.breakBlock(at, I.wood_pickaxe)
      expect(g.world.get(at.x, at.y, at.z)).toBe(0)
      expect(items(g)).toEqual([[B.lantern, 1]])
    }
  })

  it('stands on a top face, hangs from a bottom face, picks by support on a side face', () => {
    const g = fresh()
    g.world.set(3, 8, 3, B.stone)
    expect(place(g.world, g.player, hit(3, 8, 3, 3), B.lantern, 0, false)).toBe(true)
    expect(g.world.meta(3, 9, 3)).toBe(0)
    expect(place(g.world, g.player, hit(3, 8, 3, 2), B.lantern, 0, false)).toBe(true)
    expect(g.world.meta(3, 7, 3)).toBe(1)
    // Side face with a floor below the cell: stands. A roof above and no floor: hangs. Neither: refused.
    g.world.set(8, 10, 8, B.stone)
    g.world.set(9, 9, 8, B.stone)
    expect(place(g.world, g.player, hit(8, 10, 8, 1), B.lantern, 0, false)).toBe(true)
    expect(g.world.meta(9, 10, 8)).toBe(0)
    g.world.set(12, 10, 12, B.stone)
    g.world.set(13, 11, 12, B.stone)
    expect(place(g.world, g.player, hit(12, 10, 12, 1), B.lantern, 0, false)).toBe(true)
    expect(g.world.meta(13, 10, 12)).toBe(1)
    g.world.set(14, 20, 14, B.stone)
    expect(place(g.world, g.player, hit(14, 20, 14, 1), B.lantern, 0, false)).toBe(false)
    expect(g.world.get(15, 20, 14)).toBe(0)
  })

  it('drops when the block it stands on or hangs from goes', () => {
    for (const hanging of [false, true]) {
      const g = fresh()
      const base = hanging ? { x: 3, y: 9, z: 3 } : { x: 3, y: 7, z: 3 }
      g.world.set(base.x, base.y, base.z, B.stone)
      g.world.set(3, 8, 3, B.lantern, +hanging)
      tickN(g, 3)
      expect(g.world.get(3, 8, 3)).toBe(B.lantern)
      g.entities.all.length = 0
      g.world.set(base.x, base.y, base.z, 0)
      tickN(g, 3)
      expect(g.world.get(3, 8, 3)).toBe(0)
      expect(items(g)).toEqual([[B.lantern, 1]])
    }
  })

  it('shines at level 15', () => {
    const g = fresh()
    g.world.set(3, 7, 3, B.stone)
    g.world.set(3, 8, 3, B.lantern)
    expect(g.world.brightness(3, 8, 3)).toBe(15)
    expect(g.world.brightness(5, 8, 3)).toBeGreaterThan(11)
  })

  it('is mined by any pickaxe, not by hand', () => {
    const g = fresh()
    g.world.set(3, 8, 3, B.lantern)
    g.entities.all.length = 0
    g.game.breakBlock({ x: 3, y: 8, z: 3 }, 0)
    expect(items(g)).toEqual([])
  })

  it('recipes', () => {
    const g = (n: number[]) => n.map(id => stack(id, id ? 1 : 0))
    const i = I.iron_ingot, t = I.torch
    const a = match(g([0, i, 0, i, t, i, 0, i, 0]))
    expect([a?.result.id, a?.result.count]).toEqual([I.lantern, 1])
    const b = I.bricks
    const p = match(g([b, 0, b, 0, b, 0, 0, 0, 0]))
    expect([p?.result.id, p?.result.count]).toEqual([I.flower_pot, 1])
  })
})

describe('flower pot', () => {
  const controls = (): Controls => ({ forward: 0, right: 0, yaw: 0, pitch: 0, sprint: false, sneak: false, jump: false,
    toggleFlight: false, mine: false, place: true, pick: false, drop: false, selected: 0 })
  const use = (g: ReturnType<typeof fresh>, s: ReturnType<typeof stack>, predict = false) => {
    const h = hit(3, 8, 3, 3), v = { hit: h, target: g.world.get(3, 8, 3), eye: { x: 3.5, y: 10, z: 3.5 }, day: 1 } as unknown as View
    g.use.run(controls(), v, s, undefined, predict)
    for (let i = 0; i < 8; i++) g.use.run({ ...controls(), place: false }, v, s, undefined, predict)
  }

  it('placed on every face and broken gives back one pot', () => {
    for (let face = 0; face < 6; face++) {
      const g = fresh()
      g.world.set(3, 8, 3, B.stone)
      g.world.set(3, 7, 3, B.stone)
      g.world.set(4, 7, 3, B.stone)
      g.world.set(2, 7, 3, B.stone)
      g.world.set(3, 7, 4, B.stone)
      g.world.set(3, 7, 2, B.stone)
      g.world.set(3, 9, 3, face === 2 ? B.stone : 0)
      const ok = place(g.world, g.player, hit(3, 8, 3, face), B.flower_pot, 0, false)
      const [nx, ny, nz] = normals[face], at = { x: 3 + nx, y: 8 + ny, z: 3 + nz }
      // Needs a block below the cell.
      expect(ok).toBe(!!(g.world.get(at.x, at.y - 1, at.z)))
      if (!ok) continue
      g.entities.all.length = 0
      g.game.breakBlock(at, 0)
      expect(items(g)).toEqual([[B.flower_pot, 1]])
    }
  })

  it('a pot with a plant gives back pot and plant', () => {
    const g = fresh()
    g.world.set(3, 8, 3, B.flower_pot, 5)
    g.world.set(3, 7, 3, B.stone)
    g.entities.all.length = 0
    g.game.breakBlock({ x: 3, y: 8, z: 3 }, 0)
    expect(items(g).sort()).toEqual([[B.flower_pot, 1], [POT_PLANTS[4], 1]].sort())
  })

  it('drops with its plant when the floor goes', () => {
    const g = fresh()
    g.world.set(3, 7, 3, B.stone)
    g.world.set(3, 8, 3, B.flower_pot, 2)
    tickN(g, 3)
    g.entities.all.length = 0
    g.world.set(3, 7, 3, 0)
    tickN(g, 3)
    expect(g.world.get(3, 8, 3)).toBe(0)
    expect(items(g).sort()).toEqual([[B.flower_pot, 1], [POT_PLANTS[1], 1]].sort())
  })

  it.each(POT_PLANTS.map((id, i) => [BLOCKS[id].key, id, i]))('%s goes in and comes back out', (_k, id, i) => {
    const g = fresh()
    g.world.set(3, 7, 3, B.stone)
    g.world.set(3, 8, 3, B.flower_pot)
    const bag = g.data.bag.pack
    bag[0] = stack(id as number, 3)
    g.entities.all.length = 0
    use(g, bag[0])
    expect(g.world.meta(3, 8, 3)).toBe((i as number) + 1)
    expect(bag[0].count).toBe(2)
    // Anything in the hand takes it back out into the bag.
    bag[1] = stack(B.stone, 2)
    use(g, bag[1])
    expect(g.world.meta(3, 8, 3)).toBe(0)
    expect(g.world.get(3, 8, 3)).toBe(B.flower_pot)
    expect(bag[1].count).toBe(2)
    const total = g.data.bag.pack.filter(s => s.id === id).reduce((n, s) => n + s.count, 0) + g.entities.all.filter(e => e.s.id === id).length
    expect(total).toBe(3)
  })

  it('the friend predicts the same through place()', () => {
    const g = fresh()
    g.world.set(3, 7, 3, B.stone)
    g.world.set(3, 8, 3, B.flower_pot)
    const s = stack(B.poppy, 3)
    use(g, s, true)
    expect(g.world.meta(3, 8, 3)).toBe(2)
    expect(s.count).toBe(3) // only the host takes it from the hand
    use(g, stack(B.stone), true)
    expect(g.world.meta(3, 8, 3)).toBe(0)
  })

  it('an empty pot with a block in the hand does not toggle', () => {
    const g = fresh()
    g.world.set(3, 7, 3, B.stone)
    g.world.set(3, 8, 3, B.flower_pot)
    const s = stack(B.stone, 2)
    use(g, s)
    expect(g.world.meta(3, 8, 3)).toBe(0)
    expect(s.count).toBe(1)
    expect(g.world.get(3, 8, 3)).toBe(B.flower_pot)
  })
})

describe('shapes', () => {
  it('boxes are valid for every id and meta 0..255', () => {
    for (const b of BLOCKS) for (let m = 0; m < 256; m++) {
      const a = boxes(b.id, m)
      if (!b.id) continue
      expect(a.length % 6).toBe(0)
      for (let i = 0; i < a.length; i += 6) {
        for (let k = 0; k < 3; k++) {
          expect(a[i + k]).toBeGreaterThanOrEqual(0)
          expect(a[i + k + 3]).toBeLessThanOrEqual(16)
          expect(a[i + k]).toBeLessThan(a[i + k + 3])
        }
      }
    }
  })

  it('a hanging lantern sits higher than a standing one, with a chain', () => {
    const stand = boxes(B.lantern, 0), hang = boxes(B.lantern, 1)
    expect(hang[1]).toBeGreaterThan(stand[1])
    expect(hang.length).toBe(12)
    expect(hang[10]).toBe(16)
  })

  it('every pot and lantern meta meshes without throwing', () => {
    const c = new Chunk(0, 0)
    c.ids.fill(B.stone, 0, 256)
    for (let m = 0; m < 24; m++) {
      c.ids[256 + m] = m < 12 ? B.flower_pot : B.lantern
      c.meta[256 + m] = m % 12
    }
    const mesh = meshChunk(c)
    expect(mesh.cutout.length).toBeGreaterThan(0)
  })
})
