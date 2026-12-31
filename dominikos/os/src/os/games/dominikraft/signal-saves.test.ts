import { describe, expect, it } from 'vitest'
import { B, BLOCKS } from './core/blocks'
import { Chunk, VOLUME } from './core/chunk'
import { random } from './core/noise'
import { decodeChunks, encodeChunks } from './core/save'
import { cellMeta, repeaterFace, torchSide } from './core/signal'
import { World } from './core/world'
import { Game } from './game'
import { flat, run, scheduledCells } from './signal-proof.test-helper'
import { fileName, pack, unpack } from './worldfile'

const FACE = (d: number) => [0, 1, 2, 3].find(m => repeaterFace(m) === d)!
const HANG = (d: number) => [1, 2, 3, 4].find(m => torchSide(m) === d)!

const info = { id: 'sig', name: 'Signals', seed: 9, building: false, updated: 1 }
type Hooks = NonNullable<World['signals']>

/** Save the world's chunks and load them into a fresh World, the plain way or by way of a world file. */
type Route = (w: World) => Promise<Chunk[]>
const direct: Route = async w => decodeChunks(encodeChunks(w.chunks.values()))
const viaFile: Route = async w => {
  const g = new Game(info, { x: 0, y: 70, z: 0 })
  const bytes = new Map<string, Uint8Array>()
  for (const c of w.chunks.values()) bytes.set(`${c.cx},${c.cz}`, encodeChunks([c]))
  const back = await unpack(await pack({ info, ...g.snapshot(), chunks: bytes }))
  expect(fileName(info)).toBeTruthy()
  return [...back.chunks.values()].flatMap(b => decodeChunks(b))
}
function reload(chunks: Chunk[], hooks?: Hooks) {
  const w = new World(7)
  if (hooks) w.signals = hooks
  for (const c of chunks) w.attach(c)
  return w
}

describe.each([['the chunk codec', direct], ['a world file', viaFile]] as const)('signals through %s', (_name, route) => {
  it('a pressed button lets go', async () => {
    const w = flat()
    w.set(5, 4, 5, B.button, 2 | 8)
    w.set(6, 4, 5, B.spark_lamp)
    run(w, 3)
    expect(w.meta(5, 4, 5) & 8).toBe(8)
    const w2 = reload(await route(w))
    expect(w2.meta(5, 4, 5) & 8).toBe(8)
    run(w2, 40)
    expect(w2.meta(5, 4, 5) & 8).toBe(0)
    expect(w2.meta(6, 4, 5) & 1).toBe(0)
  })

  it('a pressed plate lets go when nobody stands on it, and holds while somebody does', async () => {
    const w = flat()
    w.signals = { pressing: () => true }
    w.set(5, 4, 5, B.pressure_plate, 1)
    w.set(6, 4, 5, B.spark_lamp)
    run(w, 5)
    expect(w.meta(6, 4, 5) & 1).toBe(1)
    const chunks = await route(w)
    const held = reload(chunks.map(c => decodeChunks(encodeChunks([c]))[0]), { pressing: () => true })
    run(held, 40)
    expect(held.meta(5, 4, 5) & 1).toBe(1)
    expect(held.meta(6, 4, 5) & 1).toBe(1)
    const w2 = reload(chunks, { pressing: () => false })
    run(w2, 30)
    expect(w2.meta(5, 4, 5) & 1).toBe(0)
    expect(w2.meta(6, 4, 5) & 1).toBe(0)
  })

  it('a repeater in the middle of its delay still delivers', async () => {
    const w = flat()
    w.set(5, 4, 5, B.lever, 2)
    w.set(6, 4, 5, B.spark_dust)
    w.set(7, 4, 5, B.repeater, FACE(1) | 3 << 2) // 8 ticks
    w.set(8, 4, 5, B.spark_lamp)
    run(w, 3)
    w.set(5, 4, 5, B.lever, 2 | 8)
    run(w, 3)
    expect(w.meta(7, 4, 5) & 16).toBe(0)
    expect(w.meta(6, 4, 5) & 15).toBe(15)
    const w2 = reload(await route(w))
    expect(w2.meta(8, 4, 5) & 1).toBe(0)
    run(w2, 30)
    expect(w2.meta(7, 4, 5) & 16).toBe(16)
    expect(w2.meta(8, 4, 5) & 1).toBe(1)
    // and the other way: the lever goes off, the repeater lets go
    w2.set(5, 4, 5, B.lever, 2)
    run(w2, 30)
    expect(w2.meta(7, 4, 5) & 16).toBe(0)
    expect(w2.meta(8, 4, 5) & 1).toBe(0)
  })

  it('a resting torch counts down and wakes', async () => {
    const w = flat()
    w.set(5, 4, 5, B.spark_torch, 3 << 4 | 8)
    w.set(6, 4, 5, B.spark_lamp)
    run(w, 5)
    expect(w.meta(5, 4, 5) >> 4).toBe(3)
    const w2 = reload(await route(w))
    expect(w2.meta(5, 4, 5)).toBe(3 << 4 | 8)
    run(w2, 150)
    expect(w2.meta(5, 4, 5)).toBe(0)
    expect(w2.meta(6, 4, 5) & 1).toBe(1)
    expect(scheduledCells(w2)).toBe(0)
  })
})

// ---- an area leaves the world in the middle of a clock ----
function clock(w: World, x: number, z: number) {
  w.set(x, 4, z - 1, B.stone)
  w.set(x, 4, z, B.repeater, FACE(4))
  w.set(x + 1, 4, z - 1, B.spark_torch, HANG(0))
  for (const [a, b] of [[x + 1, z], [x + 1, z + 1], [x, z + 1]]) w.set(a, 4, b, B.spark_dust)
}
describe('an area unloaded in the middle of a clock', () => {
  it.each([['the whole clock', 4, 0], ['a clock across the seam, one half goes', 15, 1], ['a clock in the next area', 16, 1]] as const)('%s', (_n, x, gx) => {
    const w = flat()
    clock(w, x, 6)
    let changes = 0
    w.changed = () => { changes++ }
    const rate = (ticks: number) => { changes = 0; run(w, ticks); return changes }
    run(w, 50)
    const before = rate(400)
    expect(before).toBeGreaterThan(0)
    const gone = w.unload(gx, 0)!
    expect(gone).toBeTruthy()
    expect(() => run(w, 100)).not.toThrow()
    const queued = scheduledCells(w)
    run(w, 100)
    expect(scheduledCells(w)).toBeLessThanOrEqual(queued)
    expect(() => w.attach(gone)).not.toThrow()
    run(w, 20)
    const after = rate(400)
    expect(after).toBeGreaterThan(0)
    expect(after).toBeLessThanOrEqual(before * 1.5 + 10)
    expect(Math.max(...Array.from({ length: 20 }, () => (run(w, 1), scheduledCells(w))))).toBeLessThan(60)
  })
})

// ---- bytes nobody has seen yet ----
describe('unknown meta bytes of the signal blocks', () => {
  const ids = Array.from({ length: 15 }, (_, i) => 108 + i)
  it('the new ids are what we think they are', () => {
    expect(BLOCKS.length).toBeGreaterThan(122)
    expect(ids[0]).toBe(B.spark_dust)
    expect(ids[ids.length - 1]).toBe(B.dispenser)
  })
  it('every id with every byte loads without throwing, as its plain value', () => {
    const c = new Chunk(0, 0)
    c.modified = true
    let n = 0
    for (const id of ids) for (let m = 0; m < 256; m++, n++) { c.ids[256 * 20 + n] = id; c.meta[256 * 20 + n] = m }
    const d = decodeChunks(encodeChunks([c]))[0]
    n = 0
    for (const id of ids) for (let m = 0; m < 256; m++, n++) {
      const got = d.meta[256 * 20 + n]
      expect(d.ids[256 * 20 + n]).toBe(id)
      expect(got).toBe(cellMeta(id, m))
      expect(cellMeta(id, got), `id ${id} byte ${m} is not stable`).toBe(got)
      expect(got).toBeLessThanOrEqual(255)
    }
    // some plain values written out
    const at = (id: number, m: number) => d.meta[256 * 20 + (id - 108) * 256 + m]
    expect(at(B.spark_dust, 0xfa)).toBe(10)
    expect(at(B.spark_lamp, 0xff)).toBe(1)
    expect(at(B.repeater, 0xff)).toBe(31)
    expect(at(B.spark_torch, 7)).toBe(0)
    expect(at(B.lever, 7)).toBe(2)
    for (const id of ids) for (const m of [0, 1, 2, 3, 4, 5]) if (id === B.lever) expect(at(id, m)).toBe(m)
  })
  it('the same through the raw layout, and a world holding them all ticks without throwing', () => {
    const rnd = random(99)
    const c = new Chunk(0, 0)
    c.modified = true
    for (let i = 256 * 4; i < VOLUME; i++) { c.ids[i] = 108 + Math.floor(rnd() * 15); c.meta[i] = Math.floor(rnd() * 256) }
    const bytes = encodeChunks([c])
    expect(bytes.length).toBeGreaterThan(65536) // too ragged for runs: stored raw
    const [d] = decodeChunks(bytes)
    for (let i = 256 * 4; i < VOLUME; i++) expect(d.meta[i]).toBe(cellMeta(d.ids[i], c.meta[i]))
    const w = new World(5)
    w.attach(d)
    expect(() => run(w, 5)).not.toThrow()
  })
})
