import { describe, expect, it } from 'vitest'
import { B, BLOCKS } from './core/blocks'
import { Chunk } from './core/chunk'
import { I, stack } from './core/items'
import { match } from './core/recipes'
import { cellMeta, feel } from './core/signal'
import { boxes, hitBoxes } from './core/shapes'
import { meshChunk } from './core/mesh'
import { RAIL_LIFT, isRail, railExits, railMeta, railShape } from './core/rails'
import { World } from './core/world'
import { body } from './core/physics'
import { place } from './building'
import { blockList } from './ui/catalogue'

function flat() {
  const w = new World(7)
  for (let cx = -1; cx <= 1; cx++) for (let cz = -1; cz <= 1; cz++) {
    const c = new Chunk(cx, cz)
    c.ids.fill(B.stone, 0, 256 * 4)
    c.modified = true
    w.attach(c)
  }
  return w
}
const run = (w: World, t: number) => { for (let i = 0; i < t; i++) w.tick(0) }
const me = body({ x: 0.5, y: 10, z: 0.5 })
/** Click the top of the block under x,y,z, as a builder walking along the track would. */
const lay = (w: World, id: number, x: number, y: number, z: number, yaw = 0) => {
  const hit = { x, y: y - 1, z, face: 3, distance: 2, normal: { x: 0, y: 1, z: 0 }, point: { x: x + .5, y, z: z + .5 } }
  expect(place(w, me, hit, id, yaw, false)).toBe(true)
  return w.meta(x, y, z)
}
const shape = (w: World, x: number, y: number, z: number) => railShape(w.get(x, y, z), w.meta(x, y, z))

describe('ids and items', () => {
  it('come after the dispenser, with their item names and a place in the creative list', () => {
    expect([B.rail, B.driving_rail, B.feeling_rail]).toEqual([B.dispenser + 1, B.dispenser + 2, B.dispenser + 3])
    expect(BLOCKS[B.rail].name).toBe('Rail')
    expect(BLOCKS[B.driving_rail].name).toBe('Driving rail')
    expect(BLOCKS[B.feeling_rail].name).toBe('Feeling rail')
    const ids = blockList().map(t => t.id)
    for (const id of [B.rail, B.driving_rail, B.feeling_rail]) expect(ids).toContain(id)
  })
  it('craft: 12 rails, 8 driving rails, 4 feeling rails', () => {
    const grid = (rows: string[], key: Record<string, number>) => rows.join('').split('').map(c => c === ' ' ? stack() : stack(key[c]))
    const i = I.iron_ingot, g = I.gold_ingot
    expect(match(grid(['i i', 'isi', 'i i'], { i, s: I.stick }))?.result).toEqual(stack(I.rail, 12))
    expect(match(grid(['g g', 'gsg', 'gdg'], { g, s: I.stick, d: I.spark_dust }))?.result).toEqual(stack(I.driving_rail, 8))
    expect(match(grid(['i i', 'ipi', 'idi'], { i, p: I.stone_plate, d: I.spark_dust }))?.result).toEqual(stack(I.feeling_rail, 4))
  })
})

describe('laying', () => {
  it('a line of rails runs one way', () => {
    const w = flat()
    for (const x of [4, 5, 6, 7]) lay(w, B.rail, x, 4, 8, Math.PI / 2)
    for (const x of [4, 5, 6, 7]) expect(shape(w, x, 4, 8)).toBe(1)
  })
  it('an L corner curves both ways round', () => {
    const w = flat()
    lay(w, B.rail, 5, 4, 8); lay(w, B.rail, 6, 4, 8); lay(w, B.rail, 6, 4, 9)
    expect([shape(w, 5, 4, 8), shape(w, 6, 4, 8), shape(w, 6, 4, 9)]).toEqual([1, 7, 0])
    const v = flat()
    lay(v, B.rail, 5, 4, 8); lay(v, B.rail, 4, 4, 8); lay(v, B.rail, 4, 4, 9)
    expect([shape(v, 5, 4, 8), shape(v, 4, 4, 8), shape(v, 4, 4, 9)]).toEqual([1, 6, 0])
    const n = flat()
    lay(n, B.rail, 5, 4, 8); lay(n, B.rail, 6, 4, 8); lay(n, B.rail, 6, 4, 7)
    expect(shape(n, 6, 4, 8)).toBe(8)
    expect(shape(n, 6, 4, 7)).toBe(0)
    const m = flat()
    lay(m, B.rail, 5, 4, 8); lay(m, B.rail, 4, 4, 8); lay(m, B.rail, 4, 4, 7)
    expect(shape(m, 4, 4, 8)).toBe(9)
  })
  it('a T junction keeps the line and gives the same answer every time', () => {
    for (let run = 0; run < 2; run++) {
      const w = flat()
      for (const x of [4, 5, 6]) lay(w, B.rail, x, 4, 8, Math.PI / 2)
      lay(w, B.rail, 5, 4, 9)
      expect([4, 5, 6].map(x => shape(w, x, 4, 8))).toEqual([1, 1, 1])
      expect(shape(w, 5, 4, 9)).toBe(0)
    }
  })
  it('goes up and down a hill, laid in either direction', () => {
    const up = flat()
    up.set(7, 4, 8, B.stone); up.set(8, 4, 8, B.stone)
    for (const [x, y] of [[5, 4], [6, 4], [7, 5], [8, 5]]) lay(up, B.rail, x, y, 8, Math.PI / 2)
    expect([[5, 4], [6, 4], [7, 5], [8, 5]].map(([x, y]) => shape(up, x, y, 8))).toEqual([1, 2, 1, 1])
    const down = flat()
    down.set(7, 4, 8, B.stone); down.set(8, 4, 8, B.stone)
    for (const [x, y] of [[8, 5], [7, 5], [6, 4], [5, 4]]) lay(down, B.rail, x, y, 8, Math.PI / 2)
    expect([[5, 4], [6, 4], [7, 5], [8, 5]].map(([x, y]) => shape(down, x, y, 8))).toEqual([1, 2, 1, 1])
    const north = flat()
    north.set(8, 4, 6, B.stone)
    lay(north, B.rail, 8, 4, 9); lay(north, B.rail, 8, 5, 6); lay(north, B.rail, 8, 4, 7)
    expect(shape(north, 8, 4, 7)).toBe(4)
  })
  it('driving and feeling rails never curve, and plain rails do not bend them', () => {
    const w = flat()
    lay(w, B.driving_rail, 5, 4, 8, Math.PI / 2); lay(w, B.driving_rail, 6, 4, 8, Math.PI / 2)
    lay(w, B.rail, 6, 4, 9)
    expect([shape(w, 5, 4, 8), shape(w, 6, 4, 8), shape(w, 6, 4, 9)]).toEqual([1, 1, 0])
    const v = flat()
    lay(v, B.rail, 5, 4, 8); lay(v, B.rail, 6, 4, 8); lay(v, B.driving_rail, 6, 4, 9)
    expect(shape(v, 6, 4, 9)).toBe(0)
    expect(shape(v, 6, 4, 8)).toBe(7)
    const u = flat()
    lay(u, B.rail, 5, 4, 8); lay(u, B.feeling_rail, 6, 4, 8, Math.PI / 2); lay(u, B.feeling_rail, 7, 4, 9)
    expect([6, 7].map(x => shape(u, x, 4, x === 6 ? 8 : 9)).every(s => s < 6)).toBe(true)
  })
  it('keeps the on bit of a driving rail it turns', () => {
    const w = flat()
    lay(w, B.driving_rail, 5, 4, 8, Math.PI / 2)
    w.set(5, 4, 8, B.driving_rail, 1 | 8)
    lay(w, B.rail, 6, 4, 8)
    expect(w.meta(5, 4, 8) & 8).toBe(8)
  })
  it('stands only on a full block, and drops when it goes', () => {
    const w = flat()
    w.set(9, 3, 9, B.glass)
    expect(place(w, me, { x: 9, y: 3, z: 9, face: 3, distance: 2, normal: { x: 0, y: 1, z: 0 }, point: { x: 9.5, y: 4, z: 9.5 } }, B.rail, 0, false)).toBe(false)
    w.set(9, 3, 9, B.stone)
    lay(w, B.rail, 9, 4, 9)
    const lost: number[] = []
    w.dislodged = (_x, _y, _z, id) => { lost.push(id) }
    w.set(9, 3, 9, 0)
    run(w, 4)
    expect(w.get(9, 4, 9)).toBe(0)
    expect(lost).toEqual([B.rail])
  })
})

describe('shape and meta', () => {
  it('every byte of every rail id reads as a valid shape and meshes without throwing', () => {
    const w = flat()
    for (const id of [B.rail, B.driving_rail, B.feeling_rail]) for (let m = 0; m < 256; m++) {
      expect(isRail(id)).toBe(true)
      const s = railShape(id, m)
      expect(s).toBeGreaterThanOrEqual(0)
      expect(s).toBeLessThanOrEqual(id === B.rail ? 9 : 5)
      if (id === B.rail ? (m & 15) > 9 : (m & 7) > 5) expect(s).toBe(0)
      expect(railShape(id, railMeta(id, m))).toBe(s)
      expect(railShape(id, cellMeta(id, m))).toBe(s)
      expect(hitBoxes(id, m).length).toBe(0)
      expect(boxes(id, m).length).toBe(6)
      const [a, b] = railExits(s).exits
      expect(Math.abs(a[0]) + Math.abs(a[1])).toBe(1)
      expect(Math.abs(b[0]) + Math.abs(b[1])).toBe(1)
      w.set(m & 15, 4 + (id - B.rail), m >> 4, id, m)
    }
    const { cutout } = meshChunk(w.load(0, 0))
    expect(cutout.length).toBe(3 * 256 * 12)
  })
  it('a slope rises a block, a flat rail sits a sixteenth up', () => {
    const w = flat()
    w.set(3, 4, 3, B.rail, 2)
    w.set(5, 4, 5, B.rail, 0)
    const rows = (m: Uint32Array) => Array.from({ length: m.length / 2 }, (_, i) => (m[i * 2] >>> 18) & 4095)
    const ys = rows(meshChunk(w.load(0, 0)).cutout)
    expect(Math.max(...ys) - 4 * 16).toBe(16 + RAIL_LIFT)
    expect(Math.min(...ys) - 4 * 16).toBe(RAIL_LIFT)
  })
  it('the straight rail is flat, not solid, with no body box', () => {
    for (const id of [B.rail, B.driving_rail, B.feeling_rail]) {
      expect(BLOCKS[id].solid).toBe(false)
      expect(hitBoxes(id, 0).length).toBe(0)
    }
  })
})

describe('driving rail', () => {
  it('is on while a lever powers a rail of its line, up to 8 away, and off when the lever goes', () => {
    const w = flat()
    w.set(0, 4, 8, B.lever, 2)
    for (let x = 1; x <= 14; x++) w.set(x, 4, 8, B.driving_rail, 1)
    run(w, 30)
    for (let x = 1; x <= 14; x++) expect(w.meta(x, 4, 8) & 8).toBe(0)
    w.set(0, 4, 8, B.lever, 2 | 8)
    run(w, 40)
    for (let x = 1; x <= 9; x++) expect(w.meta(x, 4, 8) & 8, 'x' + x).toBe(8)
    for (let x = 10; x <= 14; x++) expect(w.meta(x, 4, 8) & 8, 'x' + x).toBe(0)
    w.set(0, 4, 8, B.lever, 2)
    run(w, 40)
    for (let x = 1; x <= 14; x++) expect(w.meta(x, 4, 8) & 8).toBe(0)
    // Nothing is left asking to be looked at again.
    let moved = 0
    w.changed = () => { moved++ }
    run(w, 20)
    expect(moved).toBe(0)
  })
  it('a gap in the line stops it, and a rail laid in the gap joins it', () => {
    const w = flat()
    w.set(0, 4, 8, B.lever, 2 | 8)
    for (const x of [1, 2, 4, 5]) w.set(x, 4, 8, B.driving_rail, 1)
    run(w, 20)
    expect([1, 2, 4, 5].map(x => w.meta(x, 4, 8) & 8)).toEqual([8, 8, 0, 0])
    w.set(3, 4, 8, B.driving_rail, 1)
    run(w, 20)
    expect([1, 2, 3, 4, 5].map(x => w.meta(x, 4, 8) & 8)).toEqual([8, 8, 8, 8, 8])
    w.set(3, 4, 8, 0)
    run(w, 20)
    expect([1, 2, 4, 5].map(x => w.meta(x, 4, 8) & 8)).toEqual([8, 8, 0, 0])
  })
  it('power from a second source in the middle of a long line spreads on', () => {
    const w = flat()
    w.set(0, 4, 8, B.lever, 2 | 8)
    for (let x = 1; x <= 14; x++) w.set(x, 4, 8, B.driving_rail, 1)
    run(w, 40)
    expect(w.meta(14, 4, 8) & 8).toBe(0)
    w.set(8, 5, 8, B.lever, 2 | 8)
    w.set(8, 4, 8, B.stone)
    run(w, 40)
    expect(w.get(8, 4, 8)).toBe(B.stone)
    w.set(12, 4, 9, B.lever, 2 | 8)
    w.set(12, 3, 9, B.stone)
    run(w, 40)
    expect(w.meta(14, 4, 8) & 8).toBe(8)
  })
})

describe('feeling rail', () => {
  it('gives a signal while feel() says something stands on it, and lets go about 10 ticks after', () => {
    const w = flat()
    w.set(8, 4, 8, B.feeling_rail, 0)
    w.set(9, 4, 8, B.spark_lamp, 0)
    run(w, 5)
    expect(w.meta(9, 4, 8) & 1).toBe(0)
    feel(w, 8, 4, 8, true)
    run(w, 1)
    expect(w.meta(8, 4, 8) & 8).toBe(8)
    run(w, 4)
    expect(w.meta(9, 4, 8) & 1).toBe(1)
    feel(w, 8, 4, 8, true)
    run(w, 8)
    expect(w.meta(8, 4, 8) & 8).toBe(8)
    run(w, 6)
    expect(w.meta(8, 4, 8) & 8).toBe(0)
    run(w, 3)
    expect(w.meta(9, 4, 8) & 1).toBe(0)
  })
  it('a call every tick keeps it on, and the block under it is charged', () => {
    const w = flat()
    w.set(8, 4, 8, B.feeling_rail, 0)
    w.set(8, 3, 8, B.stone)
    w.set(8, 3, 9, B.spark_lamp, 0)
    for (let i = 0; i < 30; i++) { feel(w, 8, 4, 8, true); run(w, 1) }
    expect(w.meta(8, 4, 8) & 8).toBe(8)
    expect(w.meta(8, 3, 9) & 1).toBe(1)
    run(w, 14)
    expect(w.meta(8, 4, 8) & 8).toBe(0)
  })
})

describe('driving line regressions', () => {
  it('an idle feeling rail cannot carry power across a break', () => {
    const w = flat()
    w.set(0, 4, 8, B.lever, 10)
    for (let x = 1; x <= 6; x++) w.set(x, 4, 8, x === 3 ? B.feeling_rail : B.driving_rail, 1)
    run(w, 20)
    expect(w.meta(4, 4, 8) & 8).toBe(0)
  })
  it('a flat rail does not feed a disconnected track one block higher', () => {
    const w = flat()
    w.set(1, 4, 8, B.driving_rail, 1)
    w.set(2, 4, 8, B.stone)
    w.set(2, 5, 8, B.driving_rail, 1)
    w.set(3, 4, 8, B.stone)
    w.set(3, 5, 8, B.lever, 10)
    run(w, 20)
    expect(w.meta(2, 5, 8) & 8).toBe(8)
    expect(w.meta(1, 4, 8) & 8).toBe(0)
    w.set(1, 4, 8, B.driving_rail, 2)
    run(w, 20)
    expect(w.meta(1, 4, 8) & 8).toBe(8)
  })
})

it('invalid rail shapes cannot switch on a signal', () => {
  for (const id of [B.rail, B.driving_rail, B.feeling_rail]) expect(cellMeta(id, 255)).toBe(0)
})

it('rejects both halves of a slab and farmland as supports', () => {
  const w = flat()
  for (const [id, meta] of [[B.oak_slab, 0], [B.oak_slab, 4], [B.farmland, 0]]) {
    w.set(9, 3, 9, id, meta)
    expect(place(w, me, { x: 9, y: 3, z: 9, face: 3, distance: 2, normal: { x: 0, y: 1, z: 0 }, point: { x: 9.5, y: 4, z: 9.5 } }, B.rail, 0, false)).toBe(false)
  }
})
