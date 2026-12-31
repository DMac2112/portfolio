import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { B, CROP_TILE, faceTile, kindMeta } from './core/blocks'
import { Chunk, index, VOLUME } from './core/chunk'
import { CROPS } from './core/families'
import { ITEMS, stack } from './core/items'
import { meshChunk } from './core/mesh'
import { decodeChunks, encodeChunks } from './core/save'
import { hitBoxes } from './core/shapes'
import { Game } from './game'
import { MemoryDB } from './memory-db.test-helper'
import { load } from './saves'
import { v2Fixture } from './v2-fixture'
import { fileName, pack, unpack } from './worldfile'

let db: MemoryDB
beforeEach(() => { db = new MemoryDB(); db.install(); vi.stubGlobal('navigator', {}) })
afterEach(() => { db.onversionchange?.(); vi.unstubAllGlobals() })

const same = (a: Chunk, b: Chunk) => Buffer.from(a.ids).equals(b.ids) && Buffer.from(a.meta).equals(b.meta)
const many = (id: number, n: number) => stack(id, Math.min(n, ITEMS[id].stack))
const NEW_ITEMS = Array.from({ length: 19 }, (_, i) => 415 + i)

/** One chunk holding every new block in every state, laid out in a grid. */
function everything() {
  const c = new Chunk(0, 0)
  c.modified = true
  let n = 0
  const put = (id: number, meta: number) => {
    const at = index(n % 16, 20 + Math.floor(n / 256), Math.floor(n / 16) % 16)
    c.ids[at] = id; c.meta[at] = meta; n++
  }
  for (let k = 0; k < CROPS.length; k++) for (let g = 0; g < 8; g++) put(B.crops, kindMeta(k, g))
  put(B.hay, 0)
  for (let m = 0; m < 7; m++) put(B.cake, m)
  for (let m = 0; m < 16; m++) put(B.melon, m)
  return { c, n }
}

describe('worlds from before the farm', () => {
  it('open with the same blocks and the same bags', async () => {
    const { info, state, changedChunk } = v2Fixture, k = '1,-1'
    db.records.set('saves:' + JSON.stringify(info.id), { info, state })
    db.records.set('chunks:' + JSON.stringify([info.id, k]), changedChunk)
    const opened = (await load(info.id))!
    expect(await opened.areas.read(k)).toEqual(changedChunk)
    const [chunk] = decodeChunks(changedChunk)
    expect(decodeChunks(encodeChunks([chunk]))[0]).toSatisfy((d: Chunk) => same(d, chunk))
    expect(Math.max(...chunk.ids)).toBeLessThan(B.crops)
    const { survival } = state
    const g = new Game(opened.info, survival.spawn, opened.world, undefined, opened.areas.keys, opened.people)
    const p = g.join('local', 'Guest')
    expect(p.data.bag).toEqual(survival.bag)
    expect(g.things.chests).toEqual(survival.chests)
    // The saved bag still holds exactly what it did, and the first save writes it back unchanged.
    expect(g.snapshot().people.guest.survival?.bag).toEqual(survival.bag)
  })
})

describe('worlds with the farm in them', () => {
  const info = { id: 'farm', name: 'Farm', seed: 9, building: false, updated: 1 }
  function played() {
    const g = new Game(info, { x: 0, y: 70, z: 0 })
    const p = g.join('guest', 'Guest')
    NEW_ITEMS.forEach((id, i) => { p.data.bag.pack[i] = many(id, 1 + i % 5) })
    p.data.bag.pack[19] = many(B.hay, 7)
    p.data.bag.pack[20] = many(B.cake, 2)
    g.things.chests['3,70,3'] = Array.from({ length: 27 }, (_, i) => i < 21 ? many([...NEW_ITEMS, B.hay, B.cake][i], 3) : stack(0))
    return { g, p }
  }
  it('keep every new item in bags and chests through save and load', () => {
    const { g, p } = played()
    const snap = JSON.parse(JSON.stringify(g.snapshot()))
    const back = new Game(info, { x: 0, y: 70, z: 0 }, snap.world, undefined, undefined, snap.people)
    const q = back.join('local', 'Guest')
    expect(q.data.bag).toEqual(p.data.bag)
    expect(back.things.chests).toEqual(g.things.chests)
    expect(q.data.bag.pack.slice(0, 19).map(s => s.id)).toEqual(NEW_ITEMS)
  })
  it('keep every crop stage, hay, cake slice and melon through the chunk codec', () => {
    const { c, n } = everything()
    expect(n).toBe(40 + 1 + 7 + 16)
    expect(same(decodeChunks(encodeChunks([c]))[0], c)).toBe(true)
  })
  it('file out and in again exactly, with the bags and chests too', async () => {
    const { g } = played()
    const { c } = everything()
    const save = { info, ...g.snapshot(), chunks: new Map([['0,0', encodeChunks([c])]]) }
    const file = await pack(save)
    expect(fileName(info)).toBeTruthy()
    const back = await unpack(file)
    expect({ ...back, people: { ...back.people } }).toEqual(save)
    expect(same(decodeChunks(back.chunks.get('0,0')!)[0], c)).toBe(true)
  })
})

describe('bytes nobody has seen yet', () => {
  it('every crop meta byte and cake meta draws, meshes and has a box without throwing', () => {
    for (let m = 0; m < 256; m++) {
      expect(CROP_TILE[m]).toBeGreaterThan(0)
      for (let f = 0; f < 6; f++) expect(() => faceTile(B.crops, m, f)).not.toThrow()
      expect(() => hitBoxes(B.crops, m)).not.toThrow()
      expect(() => hitBoxes(B.cake, m)).not.toThrow()
      for (let f = 0; f < 6; f++) expect(() => faceTile(B.cake, m, f)).not.toThrow()
    }
    // an unknown kind draws as the first crop, at its own stage
    expect(CROP_TILE[kindMeta(9, 3)]).toBe(CROP_TILE[kindMeta(0, 3)])
    const c = new Chunk(0, 0)
    c.ids.fill(B.dirt, 0, 256 * 4)
    for (let m = 0; m < 256; m++) {
      c.ids[index(m % 16, 4, Math.floor(m / 16))] = B.crops; c.meta[index(m % 16, 4, Math.floor(m / 16))] = m
      c.ids[index(m % 16, 6, Math.floor(m / 16))] = B.cake; c.meta[index(m % 16, 6, Math.floor(m / 16))] = m
    }
    expect(() => meshChunk(c)).not.toThrow()
  })
})

it.each([[B.crops,8,0],[B.crops,13,5],[B.crops,80,0],[B.hay,1,0],[B.cake,7,0]])('an area with a strange farm value %i/%i opens, the value becomes %i', (id,m,plain)=>{
  const {c}=everything()
  c.ids[0]=id
  c.meta[0]=m
  const raw=new Uint8Array(18+2*VOLUME), short=encodeChunks([c])
  raw.set(short.subarray(0,18)); raw[16]=raw[17]=0; raw.set(c.ids,18); raw.set(c.meta,18+VOLUME)
  for (const bytes of [short,raw]) {
    const [back]=decodeChunks(bytes)
    expect([back.ids[0],back.meta[0]]).toEqual([id,plain])
    back.meta[0]=m
    expect(same(back,c)).toBe(true)
  }
})
