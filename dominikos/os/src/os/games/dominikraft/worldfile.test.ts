import { expect, it } from 'vitest'
import { Chunk } from './core/chunk'
import { encodeChunks } from './core/save'
import { Game, neutral } from './game'
import { findSpawn } from './core/gen'
import { B } from './core/blocks'
import { I, stack } from './core/items'
import { random } from './core/noise'
import { cleanCharacter, cleanCommon } from './trust'
import { wildlife } from './wildlife'
import { fileName, pack, unpack, WorldFileError } from './worldfile'

const info = { id: 'a', name: 'Home', seed: 7, building: true, updated: 1 }
const game = new Game(info, { x: 0, y: 70, z: 0 })
game.join('guest', 'Guest')
const chunk = new Chunk(0, 0)
chunk.modified = true
chunk.ids[0] = 1
const save = { info, ...game.snapshot(), chunks: new Map([['0,0', encodeChunks([chunk])]]) }
const head = new TextEncoder().encode('DKWORLD\x01')
it('round trips a played game', async () => {
  const result = await unpack(await pack(save))
  expect({ ...result, people: { ...result.people } }).toEqual(save)
})
it('keeps every field of a world two people are playing in', () => {
  // Whoever adds a field to a save and forgets trust.ts finds out here, not in somebody's lost world.
  const chance = Math.random, r = random(41)
  Math.random = random(17)
  try {
    const seed = 7717, spawn = findSpawn(seed)
    const g = new Game({ id: 'b', name: 'Two', seed, building: false, updated: 1, version: 2 }, spawn)
    const cx = spawn.x >> 4, cz = spawn.z >> 4
    for (let x = cx - 2; x <= cx + 2; x++) for (let z = cz - 2; z <= cz + 2; z++) g.world.load(x, z)
    const two = [g.join('1', 'Żółć'), g.join('2', 'Ann')]
    g.creatures = wildlife(g, 3)
    g.world.time = 13000
    two.forEach((p, i) => {
      p.data.bag.pack.splice(0, 4, stack(I.bow, 1, 3), stack(I.arrow, 40), stack(B.stone, 9), stack(I.iron_pickaxe, 1, 5))
      const at = { x: Math.floor(p.player.x) + 1, y: Math.floor(p.player.y), z: Math.floor(p.player.z) + i }
      g.world.set(at.x, at.y, at.z, i ? B.chest : B.furnace)
      p.life.station(i ? B.chest : B.furnace, at)
      p.life.action({ kind: 'shift', index: 2 })
    })
    let c = [neutral(), neutral()]
    for (let t = 0; t < 900; t++) {
      if (t % 9 === 0) c = c.map(() => ({ ...neutral(), forward: r() < .6 ? 1 : 0, jump: r() < .3, dig: r() < .4, use: r() < .5,
        drop: r() < .1, sneak: r() < .2, selected: Math.floor(r() * 4), yaw: r() * 6, pitch: r() * 2 - 1 }))
      g.tick({ 1: c[0], 2: c[1] })
      if (t % 60) continue
      const { world, people } = JSON.parse(JSON.stringify(g.snapshot()))
      expect(JSON.parse(JSON.stringify(cleanCommon(world)))).toEqual(world)
      for (const p of Object.values(people)) expect(JSON.parse(JSON.stringify(cleanCharacter(p)))).toEqual(p)
    }
  } finally { Math.random = chance }
})
it('says so when a world comes from a newer build', async () => {
  await expect(unpack(await pack({ ...save, info: { ...info, version: 3 } }))).rejects.toMatchObject({ code: 'newer' })
})
it('rejects corruption and truncation without leaking errors', async () => {
  const blob = await pack(save),
    bytes = new Uint8Array(await blob.arrayBuffer()),
    expected = await unpack(blob)
  for (let i = 0; i < bytes.length; i++) {
    const changed = bytes.slice()
    changed[i] ^= 1
    try {
      expect(await unpack(new Blob([changed]))).toEqual(expected)
    } catch (e) {
      expect(e).toBeInstanceOf(WorldFileError)
    }
  }
  for (let i = 0; i < bytes.length; i += 10)
    await expect(unpack(new Blob([bytes.slice(0, i)]))).rejects.toBeInstanceOf(WorldFileError)
})
it('rejects random JSON headers', async () => {
  for (let i = 0; i < 200; i++) {
    const raw = new Uint8Array(16)
    new DataView(raw.buffer).setUint32(0, 8, true)
    crypto.getRandomValues(raw.subarray(4, 12))
    const zip = await new Response(new Blob([raw]).stream().pipeThrough(new CompressionStream('gzip'))).blob()
    await expect(unpack(new Blob([head, zip]))).rejects.toBeInstanceOf(WorldFileError)
  }
})
it('stops expanded gzip bombs at the limit', async () => {
  const raw = new Uint8Array(1024 * 1024),
    prefix = new Uint8Array(4)
  new DataView(prefix.buffer).setUint32(0, 257 * 1024 * 1024, true)
  const stream = new ReadableStream<Uint8Array>({
    start(c) {
      c.enqueue(prefix)
      for (let i = 0; i < 257; i++) c.enqueue(raw)
      c.close()
    },
  })
  const zip = await new Response(
    stream.pipeThrough(
      new CompressionStream('gzip') as unknown as ReadableWritablePair<Uint8Array, Uint8Array>,
    ),
  ).blob()
  await expect(unpack(new Blob([head, zip]))).rejects.toMatchObject({ code: 'too-big' })
})
it('packs 20,000 small areas promptly', async () => {
  const empty = encodeChunks([]),
    chunks = new Map<string, Uint8Array>()
  for (let i = 0; i < 20_000; i++) chunks.set(`${i},0`, empty)
  const start = performance.now()
  await pack({ ...save, chunks })
  const ms = performance.now() - start
  console.log(`20,000 areas: ${ms.toFixed(0)}ms`)
  expect(ms).toBeLessThan(3000)
})
it('makes portable filenames', () => {
  expect(fileName({ ...info, name: 'CON' })).toBe('My world.dominikraft')
  expect(fileName({ ...info, name: 'My/world. ' })).toBe('Myworld.dominikraft')
})
