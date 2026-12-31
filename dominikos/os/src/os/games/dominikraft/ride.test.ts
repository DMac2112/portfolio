import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { B } from './core/blocks'
import { Chunk, index } from './core/chunk'
import { I, ITEMS, stack } from './core/items'
import { random } from './core/noise'
import { match, recipes } from './core/recipes'
import { Game, neutral, type Controls, type Info } from './game'
import { MOUNTS } from './ride'
import { cleanCharacter } from './trust'
import { wildlife } from './wildlife'
import { v2Fixture } from './v2-fixture'

beforeEach(() => { vi.spyOn(Math, 'random').mockImplementation(random(31)) })
afterEach(() => { vi.restoreAllMocks() })

/** Stone up to y 4, a lake x 4..15, z 3..9 three deep (y 2 to 4). Land at y 5. */
function lake(cx = 0, cz = 0) {
  const c = new Chunk(cx, cz)
  c.ids.fill(B.stone, 0, 256 * 5)
  if (cx === 0 && cz === 0) for (let y = 2; y <= 4; y++) for (let z = 3; z <= 9; z++) for (let x = 4; x <= 15; x++) c.ids[index(x, y, z)] = B.water
  return c
}
const open: Info = { id: 'w', name: 'Lake', seed: 782, building: false, updated: 1, open: true, version: 2 }
function table(info: Info = open, extra: (g: Game) => void = () => {}) {
  const g = new Game({ ...info }, { x: 8.5, y: 5, z: 13.5 })
  g.world.attach(lake())
  g.creatures = wildlife(g, -2)
  g.join('a', 'Host')
  extra(g)
  return g
}
const look = (from: { x: number; y: number; z: number }, to: { x: number; y: number; z: number }): Partial<Controls> => {
  const dx = to.x - from.x, dy = to.y - from.y, dz = to.z - from.z
  return { yaw: Math.atan2(dx, -dz), pitch: Math.atan2(dy, Math.hypot(dx, dz)) }
}
const run = (g: Game, c: Partial<Controls>, n = 1) => { for (let i = 0; i < n; i++) g.tick(new Map([['a', { ...neutral(), ...c }]])) }
const me = (g: Game) => g.people.get('a')!
function boats(g: Game) {
  const inList = g.creatures!.save().creatures.filter(c => c.kind === 'boat')
  const ridden = [...g.people.values()].filter(p => p.ride).length
  const items = g.entities.all.filter(e => e.kind === 'item' && ITEMS[e.s.id].key.endsWith('_boat')).length
  return { inList: inList.length, ridden, items, all: inList.length + ridden + items, ids: inList.map(c => c.id) }
}
function moor(g: Game, x: number, z: number, y = 4.75, coat = 'oak') {
  g.creatures!.moor!({ id: 0, kind: 'boat', coat, baby: false, babyTicks: 0, tame: false, sitting: false, sheared: false, x, y, z, yaw: 0, hp: 4, breedCd: 0, eggTimer: 0 })
  return g.creatures!.save().creatures.at(-1)!
}
/** The person stands on land and looks at a boat, hand empty, and presses use. */
function board(g: Game, id: number, from = { x: 8.5, y: 5, z: 11.5 }) {
  const p = me(g), boat = g.creatures!.save().creatures.find(c => c.id === id)!
  Object.assign(p.player, from)
  const eye = { x: from.x, y: from.y + 1.62, z: from.z }
  run(g, { ...look(eye, { x: boat.x, y: boat.y + .3, z: boat.z }), place: true })
  run(g, {})
}

describe('items and recipes', () => {
  it('registers the nine items at their ids', () => {
    const keys = ['oak_boat', 'birch_boat', 'spruce_boat', 'saddle', 'compass', 'clock', 'paper', 'empty_map', 'map']
    keys.forEach((k, i) => { expect(I[k]).toBe(434 + i); expect(ITEMS[434 + i].key).toBe(k) })
    expect(ITEMS[I.oak_boat].stack).toBe(1)
    expect(ITEMS[I.paper].stack).toBe(64)
  })
  it('crafts the boat of each wood, saddle, compass, clock, paper and empty map', () => {
    const grid = (ids: number[]) => ids.map(id => stack(id, id ? 1 : 0))
    const P = (w: string) => I[w + '_planks']
    for (const w of ['oak', 'birch', 'spruce'])
      expect(match(grid([P(w), 0, P(w), P(w), P(w), P(w), 0, 0, 0]))?.result.id).toBe(I[w + '_boat'])
    expect(match(grid([P('oak'), 0, P('birch'), P('oak'), P('oak'), P('oak'), 0, 0, 0]))).toBeUndefined()
    const L = I.leather, N = I.iron_ingot
    expect(match(grid([L, L, L, L, N, L, 0, 0, 0]))?.result.id).toBe(I.saddle)
    expect(match(grid([0, N, 0, N, I.flint, N, 0, N, 0]))?.result.id).toBe(I.compass)
    const G = I.gold_ingot
    expect(match(grid([0, G, 0, G, I.coal, G, 0, G, 0]))?.result.id).toBe(I.clock)
    const S = I.sugar_cane
    expect(match(grid([S, S, S, 0, 0, 0, 0, 0, 0]))).toMatchObject({ result: { id: I.paper, count: 3 } })
    const A = I.paper
    expect(match(grid([A, A, A, A, I.compass, A, A, A, A]))?.result.id).toBe(I.empty_map)
    expect(recipes.filter(r => r.result.id === I.oak_boat)).toHaveLength(1)
  })
})

describe('a boat in the world', () => {
  it('is placed on water by the item, which is used up, and not on land', () => {
    const g = table()
    const p = me(g)
    p.state.slots[0] = I.birch_boat; p.state.counts[0] = 1
    p.data.bag.pack[0] = stack(I.birch_boat)
    Object.assign(p.player, { x: 8.5, y: 5, z: 10.5 })
    run(g, { ...look({ x: 8.5, y: 6.62, z: 10.5 }, { x: 8.5, y: 4.5, z: 7.5 }), place: true })
    const [b] = g.creatures!.save().creatures
    expect(b).toMatchObject({ kind: 'boat', coat: 'birch' })
    expect(b.y).toBeCloseTo(4.75, 2)
    expect(p.data.bag.pack[0].id).toBe(0)
    // On land: nothing happens, the item stays.
    p.data.bag.pack[0] = stack(I.oak_boat)
    run(g, { ...look({ x: 8.5, y: 6.62, z: 10.5 }, { x: 8.5, y: 5, z: 14.5 }), place: true }, 15)
    expect(g.creatures!.save().creatures).toHaveLength(1)
    expect(p.data.bag.pack[0].id).toBe(I.oak_boat)
  })
  it('floats at the surface, drifts to a stop and rests on land', () => {
    const g = table()
    const b = moor(g, 8.5, 6.5, 6)
    run(g, {}, 60)
    const after = g.creatures!.save().creatures[0]
    expect(after.y).toBe(4.75)
    expect(boats(g).all).toBe(1)
    g.creatures!.save()
    // A shove: it slides, slows and stops.
    g.creatures!.blast({ x: 8.5, y: 4.75, z: 7.5 }, 1)
    const hit = g.creatures!.save().creatures[0]
    run(g, {}, 80)
    const rest = g.creatures!.save().creatures[0]
    expect(Math.hypot(rest.x - 8.5, rest.z - 6.5)).toBeGreaterThan(0.2)
    const again = g.creatures!.save().creatures[0]
    run(g, {}, 20)
    expect(g.creatures!.save().creatures[0].z).toBe(again.z)
    expect(hit.id).toBe(b.id)
    // On the shore it sinks to the ground.
    const land = moor(g, 8.5, 14.5, 8)
    run(g, {}, 40)
    expect(g.creatures!.save().creatures.find(c => c.id === land.id)!.y).toBe(5)
  })
  it('breaks after a few hits and gives its own item back, no xp', () => {
    const g = table()
    const b = moor(g, 8.5, 8.5, 4.75, 'spruce')
    Object.assign(me(g).player, { x: 8.5, y: 5, z: 11.5 })
    const eye = { x: 8.5, y: 6.62, z: 11.5 }
    let hits = 0
    for (let i = 0; i < 80 && g.creatures!.save().creatures.length; i++) {
      const at = g.creatures!.save().creatures[0]
      run(g, { ...look(eye, { x: at.x, y: at.y + .3, z: at.z }), mine: true })
      hits++
    }
    expect(g.creatures!.save().creatures).toHaveLength(0)
    expect(hits).toBeLessThan(60)
    const drops = g.entities.all.filter(e => e.kind === 'item')
    expect(drops.map(e => e.s.id)).toEqual([I.spruce_boat])
    expect(g.entities.all.some(e => e.kind === 'orb')).toBe(false)
    expect(b.id).toBeGreaterThan(0)
  })
})

describe('getting on and off', () => {
  it('sits on with an empty hand or a block, not sneaking, not with food in hand', () => {
    const g = table()
    const b = moor(g, 8.5, 8.5)
    const p = me(g)
    p.data.bag.pack[0] = stack(I.apple)
    p.data.body.food = 10
    board(g, b.id)
    expect(p.ride).toBeUndefined()
    p.data.bag.pack[0] = stack(B.stone, 5)
    run(g, { sneak: true, place: true }, 3)
    expect(p.ride).toBeUndefined()
    Object.assign(p.player, { x: 8.5, y: 5, z: 11.5 })
    run(g, {}, 12)
    board(g, b.id)
    expect(p.ride).toMatchObject({ id: b.id, kind: 'boat', coat: 'oak' })
    expect(g.creatures!.save().creatures).toHaveLength(0)
    expect(boats(g)).toMatchObject({ all: 1, ridden: 1 })
    expect(p.player.width).toBe(MOUNTS.boat.width)
    expect(p.player.height).toBe(MOUNTS.boat.height)
    expect(p.eye().y - p.player.y).toBeCloseTo(MOUNTS.boat.eye, 9)
    expect(p.player.x).toBeCloseTo(8.5, 2)
    expect(p.player.z).toBeCloseTo(8.5, 2)
    const v = g.view('a')
    expect(v.creatures!.filter(c => c.id === b.id)).toHaveLength(1)
    expect(p.other().body.seated).toBe(true)
    expect(v.playerBody).toBeUndefined()
  })
  it('can be left with sneak, and the boat is back in the world once', () => {
    const g = table()
    const b = moor(g, 8.5, 8.5)
    board(g, b.id)
    expect(me(g).ride).toBeDefined()
    run(g, { sneak: true }, 1)
    expect(me(g).ride).toBeUndefined()
    expect(boats(g)).toMatchObject({ all: 1, inList: 1, ridden: 0 })
    expect(g.creatures!.save().creatures[0].id).toBe(b.id)
    const q = me(g).player
    expect(q.width).toBe(.6)
    expect(Math.hypot(q.x - 8.5, q.z - 8.5)).toBeGreaterThan(.99)
    expect(Math.hypot(q.x - 8.5, q.z - 8.5)).toBeLessThan(2)
  })
  it('cannot be boarded under a low ceiling, and says so', () => {
    const g = table(open, g => { for (let x = 6; x <= 11; x++) for (let z = 7; z <= 9; z++) g.world.set(x, 6, z, B.stone) })
    const b = moor(g, 8.5, 8.5)
    board(g, b.id)
    expect(me(g).ride).toBeUndefined()
    expect(g.view('a').notice).toMatch(/room/)
    expect(g.creatures!.save().creatures).toHaveLength(1)
    // Two blocks of room is not enough for the whole rider either; with the ceiling gone it works.
    for (let x = 6; x <= 11; x++) for (let z = 7; z <= 9; z++) g.world.set(x, 6, z, 0)
    run(g, {}, 12)
    board(g, b.id)
    expect(me(g).ride).toBeDefined()
  })
  it('does not ride under a one block gap', () => {
    const g = table(open, g => { for (let z = 4; z <= 5; z++) for (let x = 4; x <= 15; x++) g.world.set(x, 6, z, B.stone) })
    const b = moor(g, 8.5, 8.5)
    board(g, b.id)
    run(g, { forward: 1, yaw: 0 }, 160)
    // One block of air above the water: boat and rider together are taller than that.
    expect(me(g).ride).toBeDefined()
    expect(me(g).player.z).toBeGreaterThan(6 + MOUNTS.boat.width / 2 - 1e-6)
  })
  it('gets off beside a cliff on the safe side, never into the air', () => {
    const g = table(open, g => {
      Object.assign(g.people.get('a')!.player, { x: 1.5, y: 5, z: 1.5 })
      // A ledge: stone up to y 10 for z >= 12; the boat rests on it right at the edge.
      for (let y = 5; y <= 10; y++) for (let z = 12; z <= 15; z++) for (let x = 0; x <= 15; x++) g.world.set(x, y, z, B.stone)
    })
    moor(g, 8.5, 12.7, 11)
    const p = me(g)
    Object.assign(p.player, { x: 8.5, y: 11, z: 14.5 })
    run(g, {}, 5)
    const eye = { x: 8.5, y: 12.62, z: 14.5 }
    run(g, { ...look(eye, { x: 8.5, y: 11.3, z: 12.7 }), place: true })
    expect(p.ride).toBeDefined()
    run(g, { yaw: 0, sneak: true })
    expect(p.ride).toBeUndefined()
    expect(p.player.y).toBeCloseTo(11, 1)
    expect(g.world.get(Math.floor(p.player.x), 10, Math.floor(p.player.z))).toBe(B.stone)
    expect(boats(g).all).toBe(1)
  })
  it('gets off into deep water by swimming', () => {
    const g = table()
    const b = moor(g, 9.5, 8.5)
    board(g, b.id)
    me(g).player.z = 5.5
    run(g, {}, 5)
    const at = { x: me(g).player.x, z: me(g).player.z }
    run(g, { sneak: true })
    expect(me(g).ride).toBeUndefined()
    run(g, {}, 3)
    expect(me(g).player.water).toBe(true)
    expect(Math.hypot(me(g).player.x - at.x, me(g).player.z - at.z)).toBeLessThan(3)
    expect(boats(g).all).toBe(1)
  })
  it('stays on, with a notice, when there is nowhere to stand; death still sets it free', () => {
    // One block of stone high in the air with one block of water on it.
    const g = table(open, g => {
      for (let y = 20; y <= 30; y++) g.world.set(1, y, 1, B.stone)
      g.world.set(1, 31, 1, B.water)
    })
    const b = moor(g, 1.5, 1.5, 31.75)
    const p = me(g)
    g.creatures!.take!(b.id)
    p.mounted({ id: b.id, kind: 'boat', coat: 'oak', hp: 4 }, { x: 1.5, y: 31.75, z: 1.5 }, 0)
    run(g, { sneak: true }, 2)
    expect(p.ride).toBeDefined()
    expect(g.view('a').notice).toMatch(/No room/)
    expect(boats(g)).toMatchObject({ all: 1, ridden: 1 })
    p.hurt(100, 'test')
    expect(p.ride).toBeUndefined()
    expect(boats(g)).toMatchObject({ all: 1, inList: 1 })
  })
})

describe('moving in a boat', () => {
  it('is fast and slippery on water and slow on land', () => {
    const g = table()
    const b = moor(g, 5.5, 8.5)
    board(g, b.id, { x: 5.5, y: 5, z: 11.5 })
    const p = me(g)
    run(g, { forward: 0, right: 1, yaw: 0 }, 25)
    const speed = (Math.hypot(p.motion().wx, p.motion().wz)) * 20
    expect(speed).toBeGreaterThan(6.5)
    expect(speed).toBeLessThan(8.2)
    // Slippery: after letting go it still glides.
    const x = p.player.x
    run(g, {}, 10)
    expect(p.player.x - x).toBeGreaterThan(1.5)
    run(g, {}, 200)
    // Land: the boat creeps along at about a block a second.
    Object.assign(p.player, { x: 8.5, y: 5, z: 11.5 })
    run(g, { forward: -1, yaw: 0 }, 40)
    const z = p.player.z
    run(g, { forward: -1, yaw: 0 }, 20)
    expect(Math.abs(p.player.z - z)).toBeGreaterThan(.8)
    expect(Math.abs(p.player.z - z)).toBeLessThan(1.3)
    expect(p.ride).toBeDefined()
  })
  it('floats up to the surface and no fall damage when it lands in water', () => {
    const g = table()
    const b = moor(g, 8.5, 8.5, 4.75)
    board(g, b.id)
    const p = me(g)
    Object.assign(p.player, { y: 3.0 })
    run(g, {}, 40)
    expect(p.player.y).toBeCloseTo(4.75, 2)
    Object.assign(p.player, { y: 40 })
    const health = p.data.body.health
    run(g, {}, 120)
    expect(p.player.y).toBeCloseTo(4.75, 2)
    expect(p.data.body.health).toBe(health)
  })
  it('is carried by flowing water', () => {
    const g = table(open, g => {
      // A shallow channel: source at x=4, a run of flowing water east of it.
      for (let x = 4; x <= 15; x++) g.world.set(x, 5, 13, B.water, x === 4 ? 0 : Math.min(7, x - 4))
    })
    moor(g, 6.5, 13.5, 5.5)
    run(g, {}, 120)
    expect(g.creatures!.save().creatures[0].x).toBeGreaterThan(6.9)
  })
  it('cannot pass the wall of a world that is not open, nor go into a chunk that is not there', () => {
    const closed: Info = { id: 'c', name: 'Closed', seed: 782, building: false, updated: 1, version: 2, wall: { x0: -1, z0: -1, x1: 1, z1: 1 } }
    const g = new Game(closed, { x: 8.5, y: 5, z: 13.5 })
    g.world.attach(lake())
    g.creatures = wildlife(g, -2)
    g.join('a', 'Host')
    const b = moor(g, 9.5, 8.5)
    board(g, b.id)
    const p = me(g)
    run(g, { right: 1, yaw: 0 }, 200)
    expect(p.ride).toBeDefined()
    // 16 is the wall; the boat is 1.375 wide.
    expect(p.player.x).toBeLessThanOrEqual(16 - MOUNTS.boat.width / 2 + 1e-9)
    expect(p.player.x).toBeGreaterThan(14)
    // Getting off at the wall: the rider stands inside it.
    run(g, { sneak: true })
    expect(p.ride).toBeUndefined()
    expect(p.player.x).toBeLessThan(16)
    expect(boats(g).all).toBe(1)
  })
  it('stops at a chunk that has not arrived yet', () => {
    const g = table()
    const b = moor(g, 9.5, 8.5)
    board(g, b.id)
    const p = me(g)
    run(g, { right: 1, yaw: 0 }, 200)
    expect(g.world.loaded(Math.floor(p.player.x), Math.floor(p.player.z))).toBe(true)
    expect(p.player.x).toBeLessThan(16)
    run(g, { sneak: true })
    expect(p.ride).toBeUndefined()
    expect(g.world.loaded(Math.floor(p.player.x), Math.floor(p.player.z))).toBe(true)
  })
  it('does not fit through a doorway but is stopped by the wall', () => {
    const g = table(open, g => {
      for (let y = 5; y <= 8; y++) for (let x = 4; x <= 15; x++) if (x !== 9) g.world.set(x, y, 5, B.stone)
    })
    const b = moor(g, 9.5, 8.5)
    board(g, b.id)
    run(g, { forward: 1, yaw: 0 }, 160)
    // A doorway is one block wide, the boat 1.375: it stops at the wall.
    expect(me(g).player.z).toBeGreaterThan(6 + MOUNTS.boat.width / 2 - 1e-6)
    run(g, { sneak: true })
    expect(me(g).ride).toBeUndefined()
    expect(boats(g).all).toBe(1)
  })
})

describe('never lost, never doubled', () => {
  it('goes back into the world when the rider dies', () => {
    const g = table()
    const b = moor(g, 8.5, 8.5)
    board(g, b.id)
    me(g).hurt(100, 'test')
    expect(me(g).data.body.death).toBeTruthy()
    expect(me(g).ride).toBeUndefined()
    expect(boats(g)).toMatchObject({ all: 1, inList: 1 })
    expect(boats(g).ids).toEqual([b.id])
  })
  it('goes back into the world when the rider leaves, and not when saved', () => {
    const g = table()
    g.join('f', 'Friend')
    const f = g.people.get('f')!
    const b = moor(g, 8.5, 8.5)
    Object.assign(f.player, { x: 8.5, y: 5, z: 11.5 })
    f.life.sync()
    // The friend boards through its own controls.
    const eye = { x: 8.5, y: 6.62, z: 11.5 }
    g.tick(new Map([['f', { ...neutral(), ...look(eye, { x: 8.5, y: 5, z: 8.5 }), place: true }]]))
    expect(f.ride).toBeDefined()
    const snap = g.snapshot()
    expect(snap.people.friend.ride).toMatchObject({ id: b.id, kind: 'boat' })
    expect(snap.world.creatures!.creatures.filter(c => c.kind === 'boat')).toHaveLength(0)
    const left = g.leave('f')
    expect(left.ride).toBeUndefined()
    expect(boats(g)).toMatchObject({ all: 1, inList: 1, ridden: 0 })
  })
  it('is saved with the person and the person sits on it again', () => {
    const g = table()
    const b = moor(g, 8.5, 8.5)
    board(g, b.id)
    run(g, { right: 1, yaw: 0 }, 30)
    const at = { x: me(g).player.x, z: me(g).player.z }
    const snap = JSON.parse(JSON.stringify(g.snapshot()))
    const saved = cleanCharacter(snap.people.host)
    expect(saved.ride).toEqual({ id: b.id, kind: 'boat', coat: 'oak', hp: 4 })
    const info: Info = { ...open }
    const h = new Game(info, { x: 8.5, y: 5, z: 13.5 }, snap.world, undefined, [], { host: saved })
    h.world.attach(lake())
    h.creatures = wildlife(h, -2)
    h.join('a', 'Host')
    const p = h.people.get('a')!
    expect(p.ride).toMatchObject({ id: b.id, kind: 'boat' })
    expect(p.player.width).toBe(MOUNTS.boat.width)
    expect(p.player.x).toBeCloseTo(at.x, 3)
    expect(boats(h)).toMatchObject({ all: 1, inList: 0, ridden: 1 })
    expect(h.view('a').creatures!.some(c => c.id === b.id)).toBe(true)
    // Nobody can board what is ridden: the id is gone from the list.
    expect(h.creatures!.peek!(b.id)).toBeNull()
    // A boat that is in the list is not ridden twice.
    const twin = { id: b.id, kind: 'boat', coat: 'oak', baby: false, babyTicks: 0, tame: false, sitting: false, sheared: false, x: 8.5, y: 4.75, z: 8.5, yaw: 0, hp: 4, breedCd: 0, eggTimer: 0 }
    const k = new Game({ ...info }, { x: 8.5, y: 5, z: 13.5 }, { ...snap.world, creatures: { v: 1, nextId: 9, creatures: [twin] } }, undefined, [], { host: saved })
    k.join('a', 'Host')
    expect(k.people.get('a')!.ride).toBeUndefined()
  })
  it('a saved ride that is wrong or has bad numbers is simply no ride', () => {
    const g = table()
    g.join('f', 'Friend')
    const base = JSON.parse(JSON.stringify(g.snapshot().people.friend))
    for (const ride of [{ id: 3, kind: 'cow', coat: 'default', hp: 3 }, { id: -1, kind: 'boat', coat: 'oak', hp: 3 },
      { id: 3, kind: 'boat', coat: 'oak', hp: 'x' }, { id: 1.5, kind: 'boat', coat: 'oak', hp: 3 }, 5, null, [], { kind: 'boat' }]) {
      expect(() => cleanCharacter({ ...base, ride })).not.toThrow()
      expect(cleanCharacter({ ...base, ride }).ride).toBeUndefined()
    }
    expect(cleanCharacter({ ...base, ride: { id: 3, kind: 'boat', coat: 'pink', hp: 1e9 } }).ride).toEqual({ id: 3, kind: 'boat', coat: 'oak', hp: 4 })
  })
  it('opens a world saved before boats exactly as it was', () => {
    const { info, state } = v2Fixture
    const { time, weather, ...character } = state as typeof state & { weather: unknown }
    const g = new Game({ ...info }, state.survival.spawn, { time, weather } as never, undefined, [], { guest: { name: 'Guest', seen: 1, ...character } as never })
    g.join('a', 'Guest')
    const p = g.people.get('a')!
    expect(p.ride).toBeUndefined()
    expect(p.character().ride).toBeUndefined()
    expect('ride' in p.character()).toBe(false)
    expect(p.player.width).toBe(.6)
  })
})

it('launches where the finger points while the camera faces land', () => {
  const g = table(), p = me(g)
  p.data.bag.pack[0] = stack(I.oak_boat)
  Object.assign(p.player, { x: 8.5, y: 5, z: 10.5 })
  run(g, { yaw: Math.PI, pitch: -.6, point: { yaw: 0, pitch: -.6 }, place: true })
  expect(boats(g).inList).toBe(1)
})
