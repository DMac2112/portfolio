import { describe, expect, it, vi } from 'vitest'
import { Chunk } from './core/chunk'
import { B } from './core/blocks'
import { COLOURS } from './core/families'
import { I } from './core/items'
import { World } from './core/world'
import { Creatures as Population } from './creatures'
import { paintSkin } from './art/skins'
import { cleanCommon } from './trust'
import { pack, unpack } from './worldfile'
import { decode, encode } from './net/wire'

function field() {
  const world = new World(42)
  for (let cx = -1; cx <= 1; cx++) for (let cz = -1; cz <= 1; cz++) {
    const chunk = new Chunk(cx, cz)
    chunk.ids.fill(B.stone, 0, 4 * 256)
    world.attach(chunk)
  }
  return world
}
function flock(saved?: unknown) {
  const drop = vi.fn()
  const animals = new Population(42, { hurtPlayer: vi.fn(), drop, shoot: vi.fn(), explode: vi.fn(), sound: vi.fn() }, 0, saved)
  return { animals, drop }
}
function sheepOf(animals: Population) {
  return animals.view().find((v) => v.kind === 'sheep')!
}

describe('dyeing sheep', () => {
  it('takes every colour, spends the dye, and shears into that wool', () => {
    for (const c of COLOURS) {
      const { animals, drop } = flock()
      const world = field()
      animals.spawnAt(world, 'sheep', { x: 8.5, y: 4, z: 8.5 }, c === 'white' ? 'red' : 'white')
      const id = sheepOf(animals).id
      const r = animals.use(id, `${c}_dye`)
      expect(r, c).toMatchObject({ used: true, consume: true })
      expect(sheepOf(animals).coat).toBe(c)
      expect(animals.use(id, 'shears').used).toBe(true)
      const [key] = drop.mock.calls[0]
      expect(key).toBe(`${c}_wool`)
      expect(I[key], c).toBeDefined()
    }
  })
  it('does not spend a dye of the colour it already has, or on other animals', () => {
    const { animals } = flock()
    const world = field()
    animals.spawnAt(world, 'sheep', { x: 8.5, y: 4, z: 8.5 }, 'red')
    animals.spawnAt(world, 'cow', { x: 12.5, y: 4, z: 8.5 })
    const sheep = sheepOf(animals), cow = animals.view().find((v) => v.kind === 'cow')!
    expect(animals.use(sheep.id, 'red_dye').used).toBe(false)
    expect(animals.use(cow.id, 'red_dye').consume).toBeFalsy()
    expect(animals.use(sheep.id, 'chartreuse_dye').used).toBe(false)
  })
  it('keeps the colour through save, load and a world file', async () => {
    const { animals } = flock()
    animals.spawnAt(field(), 'sheep', { x: 8.5, y: 4, z: 8.5 }, 'white')
    animals.use(sheepOf(animals).id, 'pink_dye')
    const saved = animals.save()
    expect(sheepOf(flock(JSON.parse(JSON.stringify(saved))).animals).coat).toBe('pink')
    const common = cleanCommon({ time: 0, creatures: JSON.parse(JSON.stringify(saved)) })
    const info = { id: 'a', name: 'Home', seed: 7, building: true, updated: 1 }
    const file = { info, world: common, people: {}, chunks: new Map() } as unknown as Parameters<typeof pack>[0]
    const back = await unpack(await pack(file))
    expect(sheepOf(flock(back.world.creatures).animals).coat).toBe('pink')
  })
  it('reaches a friend with its colour', () => {
    const { animals } = flock()
    animals.spawnAt(field(), 'sheep', { x: 8.5, y: 4, z: 8.5 }, 'white')
    animals.use(sheepOf(animals).id, 'sky_dye')
    const scene = (creatures: unknown) => ({ kind: 'scene', seq: 1, tick: 1, others: [], creatures, sprites: [] }) as never
    const got = decode(encode(scene(animals.view()))) as unknown as { creatures: { coat: string }[] }
    expect(got.creatures[0].coat).toBe('sky')
  })
  it('shows a harmless coat for an unknown one', () => {
    const { animals } = flock({ creatures: [{ id: 3, kind: 'sheep', coat: 'chartreuse', x: 8.5, y: 4, z: 8.5 }] })
    expect(sheepOf(animals).coat).toBe('white')
    const clean = cleanCommon({ time: 0, creatures: { creatures: [{ id: 3, kind: 'sheep', coat: 'chartreuse', x: 1, y: 4, z: 1 }] } })
    expect(clean.creatures!.creatures[0].coat).toBe('white')
    expect(paintSkin('sheep', 'body', 'front', 'chartreuse')).toEqual(paintSkin('sheep', 'body', 'front', 'white'))
    // A friend's packet with a coat index past the list is refused, not thrown.
    const v = (coat: string) => ({ id: 1, kind: 'sheep', coat, baby: false, tame: false, sitting: false, sheared: false,
      x: 1, y: 4, z: 1, yaw: 0, headYaw: 0, headPitch: 0, walk: 0, speed: 0, hurt: 0, death: 0, fuse: 0, pose: 0, sky: 15, block: 0 })
    const msg = (coat: string) => encode({ kind: 'scene', seq: 1, tick: 1, others: [], creatures: [v(coat)], sprites: [] } as never)
    const a = msg('white'), b = msg('pink')
    const at = a.findIndex((x, i) => x !== b[i])
    const forged = a.slice(); forged[at] = 200
    expect(() => decode(forged)).not.toThrow()
    expect((decode(forged) as { creatures?: unknown[] } | undefined)?.creatures?.length ?? 0).toBe(0)
  })
  it('keeps wild sheep to the old eight colours', () => {
    const { animals } = flock()
    const world = field()
    for (let i = 0; i < 60; i++) animals.spawnAt(world, 'sheep', { x: 2 + (i % 12), y: 4, z: 2 + Math.floor(i / 12) * 2 })
    const wild = new Set(animals.view().map((v) => v.coat))
    for (const c of wild) expect(['white', 'red', 'orange', 'yellow', 'green', 'blue', 'purple', 'black']).toContain(c)
  })
})
