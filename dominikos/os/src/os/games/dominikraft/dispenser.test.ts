import { afterEach, describe, expect, it, vi } from 'vitest'
import { B } from './core/blocks'
import { Chunk } from './core/chunk'
import { I, slots, stack, type Stack } from './core/items'
import { decodeChunks, encodeChunks } from './core/save'
import { Game, neutral, type Effect } from './game'
import { DISPENSER } from './dispenser'
import { cleanCommon } from './trust'
import { pack, unpack } from './worldfile'
import { Host } from './net/host'
import { Friend } from './net/friend'
import { Pipe } from './net/pipe'

afterEach(() => { vi.restoreAllMocks() })
const info = { id: 'd', name: 'Dispense', seed: 5, building: false, updated: 1 }
const AT = { x: 8, y: 4, z: 8 }, KEY = '8,4,8', FRONT = [9, 4, 8] as const

function rig(held: Stack[] = [], front = 0, emit?: (e: Effect) => void) {
  const g = new Game(info, { x: 2.5, y: 4, z: 2.5 }, undefined, emit)
  const c = new Chunk(0, 0)
  c.ids.fill(B.stone, 0, 4 * 256)
  g.world.attach(c)
  g.join('a', 'Host')
  g.world.set(AT.x, AT.y, AT.z, B.dispenser, 1)
  if (front === B.wheat) g.world.set(9, 3, 8, B.farmland, 7)
  if (front) g.world.set(...FRONT, front)
  const box = slots(27)
  held.forEach((s, i) => { box[i] = s })
  g.things.chests[KEY] = box
  const step = (n = 1) => { for (let i = 0; i < n; i++) g.tick({ a: neutral() }) }
  const fire = () => {
    g.world.set(8, 4, 9, B.lever, 10)
    step(4)
    g.world.set(8, 4, 9, B.lever, 2)
    step(4)
  }
  return { g, box, step, fire }
}
const total = (g: Game, box: Stack[]) => {
  let n = 0
  for (const s of box) n += s.count
  for (const e of g.entities.all) if (e.kind === 'item' || e.kind === 'arrow') n += e.s.count
  return n
}

describe('dispenser', () => {
  it('a lever fires it and an empty one only clicks', () => {
    const seen: Effect[] = []
    const { fire } = rig([], 0, e => seen.push(e))
    fire()
    expect(seen.some(e => e.kind === 'click' && e.id === B.dispenser)).toBe(true)
  })

  it('drops one of an ordinary item with a push', () => {
    const { g, box, fire } = rig([stack(I.coal, 5)])
    fire()
    expect(box[0].count).toBe(4)
    expect(g.entities.all.filter(e => e.kind === 'item').map(e => [e.s.id, e.s.count])).toEqual([[I.coal, 1]])
    expect(g.entities.all[0].v.x).toBeGreaterThan(0)
  })

  it('shoots an arrow out of the front', () => {
    const { g, box, fire } = rig([stack(I.arrow, 3)])
    fire()
    expect(box[0].count).toBe(2)
    const a = g.entities.all.find(e => e.kind === 'arrow')!
    expect(a.v.x).toBeGreaterThan(1)
  })

  it('water goes out and an empty bucket stays; the empty bucket takes it back', () => {
    const { g, box, fire } = rig([stack(I.water_bucket)])
    fire()
    expect(g.world.get(...FRONT)).toBe(B.water)
    expect(box[0].id).toBe(I.bucket)
    fire()
    expect(g.world.get(...FRONT)).toBe(0)
    expect(box[0].id).toBe(I.water_bucket)
  })

  it('lava fills only a free cell and a solid one leaves the bucket inside', () => {
    const { g, box, fire } = rig([stack(I.lava_bucket)], B.stone)
    fire()
    expect(g.world.get(...FRONT)).toBe(B.stone)
    expect(box[0].id).toBe(I.lava_bucket)
    expect(total(g, box)).toBe(1)
    const free = rig([stack(I.lava_bucket)])
    free.fire()
    expect(free.g.world.get(...FRONT)).toBe(B.lava)
    expect(free.box[0].id).toBe(I.bucket)
  })

  it('bone meal grows the crop in front and is kept when there is nothing to grow', () => {
    const grow = rig([stack(I.bone_meal, 2)], B.wheat)
    grow.fire()
    expect(grow.g.world.meta(...FRONT) & 7).toBeGreaterThan(0)
    expect(grow.box[0].count).toBe(1)
    const none = rig([stack(I.bone_meal, 2)])
    none.fire()
    expect(none.box[0].count).toBe(2)
  })

  it('flint and steel lights tnt in front and otherwise does nothing', () => {
    const lit = rig([stack(I.flint_and_steel)], B.tnt)
    lit.fire()
    expect(lit.g.world.get(...FRONT)).toBe(0)
    expect(lit.g.entities.all.some(e => e.kind === 'fuse')).toBe(true)
    expect(lit.box[0].wear).toBe(1)
    const idle = rig([stack(I.flint_and_steel)])
    idle.fire()
    expect(idle.box[0].wear).toBe(0)
    expect(idle.g.entities.all.length).toBe(0)
  })

  it('tnt goes out primed', () => {
    const { g, box, fire } = rig([stack(B.tnt, 2)])
    fire()
    expect(box[0].count).toBe(1)
    expect(g.entities.all.filter(e => e.kind === 'fuse').length).toBe(1)
  })

  it('a boat lands on water in front and drops when there is none', () => {
    const wet = rig([stack(I.oak_boat)], B.water)
    const moor = vi.fn(() => true)
    Object.defineProperty(wet.g.people.get('a')!, 'creatures', { value: { moor } })
    wet.fire()
    expect(moor).toHaveBeenCalledTimes(1)
    expect(wet.box[0].id).toBe(0)
    const dry = rig([stack(I.oak_boat)])
    dry.fire()
    expect(dry.g.entities.all.filter(e => e.kind === 'item').length).toBe(1)
  })

  it('nothing is lost or doubled over 20 firings', () => {
    const { g, box, fire } = rig([stack(I.coal, 7), stack(I.stick, 9), stack(I.arrow, 4)])
    for (let i = 0; i < 20; i++) {
      fire()
      expect(total(g, box)).toBe(20)
    }
  })

  it('breaking it drops everything it holds', () => {
    const { g, box } = rig([stack(I.coal, 5), stack(I.stick, 3)])
    g.breakBlock(AT, 0)
    expect(g.things.chests[KEY]).toBeUndefined()
    const dropped = g.entities.all.filter(e => e.kind === 'item').map(e => [e.s.id, e.s.count])
    expect(dropped).toContainEqual([I.coal, 5])
    expect(dropped).toContainEqual([I.stick, 3])
    expect(box.length).toBe(27)
  })

  it('opens with 9 places that are the first 9 of the stored 27', () => {
    const { g, box } = rig([stack(I.coal, 5)])
    const p = g.people.get('a')!
    p.life.station(B.dispenser, AT)
    expect(p.data.bag.chest!.length).toBe(DISPENSER)
    expect(p.data.bag.chest![0]).toBe(box[0])
  })

  it('storage survives a save and a world file; a strange value loads empty', async () => {
    const { g, box } = rig([stack(I.coal, 5)])
    box[20] = stack(I.stick, 2)
    const snap = g.snapshot()
    const through = cleanCommon(JSON.parse(JSON.stringify(snap.world)))
    expect(through.things!.chests[KEY][0]).toMatchObject({ id: I.coal, count: 5 })
    const file = await unpack(await pack({ info, ...snap, chunks: new Map([['0,0', encodeChunks([g.world.chunks.get('0,0')!])]]) }))
    expect((file.world.things!.chests[KEY] as Stack[]).length).toBe(27)
    expect(file.world.things!.chests[KEY][0]).toMatchObject({ id: I.coal, count: 5 })
    expect(decodeChunks(file.chunks.get('0,0')!).length).toBe(1)
    const bad = JSON.parse(JSON.stringify(snap.world))
    bad.things.chests[KEY] = { nope: 1 }
    bad.things.chests['1,1,1'] = [{ id: 'x', count: -4 }, null, 7]
    const loaded = cleanCommon(bad)
    expect(loaded.things!.chests[KEY].every((s: Stack) => !s.id)).toBe(true)
    expect(loaded.things!.chests['1,1,1'].every((s: Stack) => !s.id)).toBe(true)
  })

  it('the friend sees the arrow, the drop and the water', () => {
    const { g, box } = rig([stack(I.water_bucket), stack(I.coal, 3)])
    const line = new Pipe(80, 0, 9)
    const host = new Host(g, line.fromHost, { now: line.now })
    const friend = new Friend(line.fromFriend, { now: line.now })
    line.connect(host, friend)
    g.join('known', 'Guest'); g.leave('known')
    friend.join('Guest')
    line.advance(1000)
    const c = new Chunk(0, 0)
    c.ids.fill(B.stone, 0, 4 * 256)
    friend.game!.world.attach(c)
    line.advance(500)
    g.world.set(AT.x, AT.y, AT.z, B.dispenser, 1)
    g.world.set(8, 4, 9, B.lever, 10)
    for (let i = 0; i < 24; i++) { host.tick(); line.advance() }
    line.advance(1200)
    expect(friend.game!.world.get(...FRONT) === B.water || friend.game!.things.entities.length > 0 || box[0].id === I.bucket).toBe(true)
    expect(friend.game!.world.get(...FRONT)).toBe(g.world.get(...FRONT))
    expect(friend.game!.things.entities.length).toBe(g.things.entities.length)
  })
})

it.each([I.coal,I.arrow,B.tnt])('keeps %i when aimed outside playable land',id=>{
  const {g,box}=rig([stack(id)])
  g.world.set(15,4,8,B.dispenser,1)
  g.things.chests['15,4,8']=box
  g.world.signals!.dispense!(15,4,8,1)
  expect(box[0].id).toBe(id)
  expect(g.entities.all).toHaveLength(0)
})
it('never ejects an item inside stone',()=>{
  const {g,box}=rig([stack(I.coal)],B.stone)
  g.world.signals!.dispense!(8,4,8,1)
  expect(box[0].id).toBe(I.coal)
  expect(g.entities.all).toHaveLength(0)
})

it('a full dispenser returns the filled bucket as a drop',()=>{
  const {g,box}=rig(Array.from({length:9},()=>stack(I.bucket,16)),B.water)
  g.world.signals!.dispense!(8,4,8,1)
  expect(g.world.get(...FRONT)).toBe(0)
  expect(box.reduce((n,s)=>n+s.count,0)).toBe(143)
  expect(g.entities.all.map(e=>e.s.id)).toEqual([I.water_bucket])
})
