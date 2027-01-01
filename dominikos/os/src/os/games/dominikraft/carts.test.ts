import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { B, SOLID } from './core/blocks'
import { Chunk } from './core/chunk'
import { I, ITEMS } from './core/items'
import { recipes } from './core/recipes'
import { random } from './core/noise'
import type { SavedCreature } from './creatures'
import { Game, neutral, type Controls, type Info } from './game'
import { MAX, onRail } from './cart'
import { MOUNTS, board as sit, mountable, park } from './ride'
import { cleanCharacter, cleanCommon } from './trust'
import { wildlife } from './wildlife'
import { dispense } from './dispenser'

beforeEach(() => { vi.spyOn(Math, 'random').mockImplementation(random(31)) })
afterEach(() => { vi.restoreAllMocks() })

const open: Info = { id: 'w', name: 'Field', seed: 782, building: false, updated: 1, open: true, version: 2 }
/** Grass at y 4 (land at y 5) over 5 by 5 chunks. */
function land(only = false) {
  const out: Chunk[] = []
  for (let cx = only ? 0 : -2; cx <= (only ? 0 : 2); cx++) for (let cz = only ? 0 : -2; cz <= (only ? 0 : 2); cz++) {
    const c = new Chunk(cx, cz)
    c.ids.fill(B.stone, 0, 256 * 4)
    c.ids.fill(B.grass, 256 * 4, 256 * 5)
    out.push(c)
  }
  return out
}
function table(info: Info = open, chunks = land(), edit: (g: Game) => void = () => {}) {
  const g = new Game({ ...info }, { x: 8.5, y: 5, z: 8.5 })
  for (const c of chunks) g.world.attach(c)
  g.creatures = wildlife(g, -2)
  g.join('a', 'Host')
  edit(g)
  return g
}
const me = (g: Game, id = 'a') => g.people.get(id)!
const run = (g: Game, c: Partial<Controls>, n = 1) => { for (let i = 0; i < n; i++) g.tick(new Map([['a', { ...neutral(), ...c }]])) }
/** A rail on a stone column, so a rail above the ground has its floor. */
const rail = (g: Game, x: number, y: number, z: number, shape = 1, id: number = B.rail) => {
  for (let k = 5; k < y; k++) g.world.set(x, k, z, B.stone)
  g.world.set(x, y, z, id, shape)
}
const row = (g: Game, x0: number, x1: number, z: number, y = 5) => { for (let x = x0; x <= x1; x++) rail(g, x, y, z, 1) }
/** A square loop of corners at (a,a) to (c,c) at y 5; with `drive` the straights are driving rails, each line fed by a spark block under it. */
function ring(g: Game, a: number, c: number, drive = true) {
  rail(g, a, 5, a, 6); rail(g, c, 5, a, 7); rail(g, c, 5, c, 8); rail(g, a, 5, c, 9)
  for (let i = a + 1; i < c; i++) {
    const id = drive ? B.driving_rail : B.rail
    rail(g, i, 5, a, 1, id); rail(g, i, 5, c, 1, id); rail(g, a, 5, i, 0, id); rail(g, c, 5, i, 0, id)
  }
  if (drive) for (const [x, z] of [[a + 1, a], [a + 1, c], [a, a + 1], [c, a + 1]]) g.world.set(x, 4, z, B.spark_block)
}
/** Rails from (x0,y0) climbing one block per cell toward +x (`up`) or toward -x, ending flat at the top. */
function stairs(g: Game, x0: number, n: number, y0 = 5, toward = 1) {
  for (let k = 0; k < n; k++) rail(g, x0 + k * toward, y0 + k, 8, toward > 0 ? 2 : 3)
}
const carts = (g: Game, kind = 'cart') => g.creatures!.save().creatures.filter(c => c.kind === kind)
function moor(g: Game, x: number, y: number, z: number, kind: 'cart' | 'chest_cart' | 'pig' = 'cart') {
  const rec: SavedCreature = { id: 0, kind, coat: kind === 'pig' ? 'pink' : 'default', baby: false, babyTicks: 0, tame: false, sitting: false, sheared: false,
    x, y, z, yaw: 0, hp: 3, breedCd: 0, eggTimer: 0 }
  g.creatures!.moor!(rec)
  return g.creatures!.save().creatures.at(-1)!
}
const TOP = 5 + 1 / 16
/** Exactly one cart exists: in the list or under a rider; on a free spot when in the list. */
function once(g: Game, id: number) {
  const inList = g.creatures!.save().creatures.filter(c => c.id === id)
  const under = [...g.people.values()].filter(p => p.ride?.id === id).length
  expect(inList.length + under).toBe(1)
  for (const c of inList) {
    const x = Math.floor(c.x), z = Math.floor(c.z)
    expect(g.world.loaded(x, z)).toBe(true)
    expect(SOLID[g.world.get(x, Math.floor(c.y + 0.5), z)]).toBeFalsy()
  }
  return inList[0]
}
/** Stand at `from`, look at the cart and press use. */
function press(g: Game, from: { x: number; z: number }, id: number, who = 'a') {
  const p = me(g, who), c = g.creatures!.save().creatures.find(c => c.id === id)!
  Object.assign(p.player, { x: from.x, y: 5, z: from.z })
  const dx = c.x - from.x, dy = c.y + 0.3 - 6.62, dz = c.z - from.z
  run(g, { yaw: Math.atan2(dx, -dz), pitch: Math.atan2(dy, Math.hypot(dx, dz)), place: true })
  run(g, {})
}
/** Sit the person on the cart at once. */
function seat(g: Game, h: SavedCreature) {
  const p = me(g)
  g.creatures!.take!(h.id)
  p.mounted({ id: h.id, kind: 'cart', coat: 'default', hp: h.hp }, h, h.yaw)
  expect(p.ride?.id).toBe(h.id)
  return p
}
const sneak = (g: Game) => run(g, { sneak: true }, 2)

describe('items, recipes and kinds', () => {
  it('registers the cart items after the last used id, and the kinds', () => {
    expect([I.cart, I.chest_cart]).toEqual([447, 448])
    expect(ITEMS[I.cart]).toMatchObject({ name: 'Cart', stack: 1 })
    expect(ITEMS[I.chest_cart]).toMatchObject({ name: 'Chest cart', stack: 1 })
    expect(mountable('cart')).toBe(true)
    expect(mountable('chest_cart')).toBe(false)
    expect(MOUNTS.cart.width).toBe(0.98)
    expect(recipes.filter(r => r.result.id === I.cart || r.result.id === I.chest_cart)).toHaveLength(2)
  })
})

describe('placing', () => {
  it('stands on a rail, centred and along it, and not on anything else', () => {
    const g = table(open, land(), g => { rail(g, 10, 5, 8, 1); rail(g, 12, 5, 8, 0) })
    expect(park(g, 11, 5, 8, 'cart')).toBe(false)
    expect(park(g, 10, 4, 8, 'cart')).toBe(false)
    expect(carts(g)).toHaveLength(0)
    expect(park(g, 10, 5, 8, 'cart')).toBe(true)
    expect(park(g, 12, 5, 8, 'chest_cart')).toBe(true)
    const [a] = carts(g), [b] = carts(g, 'chest_cart')
    expect([a.x, a.y, a.z]).toEqual([10.5, TOP, 8.5])
    expect(Math.abs(Math.sin(a.yaw))).toBeCloseTo(1, 3)
    expect([b.x, b.z]).toEqual([12.5, 8.5])
    expect(Math.abs(Math.cos(b.yaw))).toBeCloseTo(1, 3)
  })
  it('a cart item used on a rail places it and is spent, on grass it is kept', () => {
    const g = table({ ...open }, land(), g => { rail(g, 10, 5, 8, 1) })
    const p = me(g)
    p.data.bag.pack[0] = { id: I.cart, count: 1, wear: 0 }
    p.state.selected = 0
    Object.assign(p.player, { x: 10.5, y: 5, z: 10.5 })
    const aim = (x: number, y: number, z: number) => {
      const dx = x - 10.5, dy = y - 6.62, dz = z - 10.5
      return { yaw: Math.atan2(dx, -dz), pitch: Math.atan2(dy, Math.hypot(dx, dz)) }
    }
    run(g, { ...aim(12.5, 4, 10.5), place: true }, 3)
    expect(carts(g)).toHaveLength(0)
    expect(p.data.bag.pack[0].id).toBe(I.cart)
    run(g, { ...aim(10.5, 5.05, 8.5), place: true }, 3)
    expect(carts(g)).toHaveLength(1)
    expect(p.data.bag.pack[0].id).toBe(0)
  })
  it('a dispenser facing a rail puts a cart on it, facing anything else it throws the item out', () => {
    const g = table(open, land(), g => { rail(g, 10, 5, 8, 1); g.world.set(9, 5, 8, B.dispenser, 5) })
    const slot = () => g.things.chests['9,5,8'] ?? (g.things.chests['9,5,8'] = Array.from({ length: 27 }, () => ({ id: 0, count: 0, wear: 0 })))
    slot()[0] = { id: I.cart, count: 1, wear: 0 }
    dispense(g, 9, 5, 8, 1)
    expect(carts(g)).toHaveLength(1)
    expect(slot()[0].count).toBe(0)
    slot()[0] = { id: I.cart, count: 1, wear: 0 }
    dispense(g, 9, 5, 8, 0)
    expect(carts(g)).toHaveLength(1)
  })
})

describe('riding', () => {
  it('gets in by use, starts slowly from a push, goes round a loop with driving rails and gets out', () => {
    const g = table(open, land(), g => ring(g, 3, 6))
    run(g, {}, 5)
    park(g, 4, 5, 3, 'cart')
    const c = carts(g)[0]
    const p = me(g)
    press(g, { x: 4.5, z: 4.8 }, c.id)
    expect(p.ride).toMatchObject({ id: c.id, kind: 'cart' })
    expect(carts(g)).toHaveLength(0)
    expect(p.player.width).toBe(0.98)
    let angle = 0, last = Math.atan2(p.player.z - 5, p.player.x - 5), fastest = 0, off = 0
    let x = p.player.x, z = p.player.z
    for (let i = 0; i < 900; i++) {
      run(g, i < 20 ? { forward: 1, yaw: Math.PI / 2 } : {})
      const a = Math.atan2(p.player.z - 5, p.player.x - 5)
      angle += Math.atan2(Math.sin(a - last), Math.cos(a - last)); last = a
      fastest = Math.max(fastest, Math.hypot(p.player.x - x, p.player.z - z)); x = p.player.x; z = p.player.z
      if (!onRail(g.world, p.player)) off++
      expect(p.ride?.kind).toBe('cart')
    }
    expect(angle).toBeGreaterThan(4 * Math.PI)
    expect(off).toBe(0)
    // 8 blocks a second at most, curves included.
    expect(fastest).toBeLessThanOrEqual(MAX + 1e-6)
    expect(fastest).toBeGreaterThan(MAX - 0.05)
    sneak(g)
    expect(p.ride).toBeUndefined()
    expect(carts(g)).toHaveLength(1)
    expect(p.player.width).toBe(0.6)
  })
  it('a push forward from still starts it slowly, and a plain rail never lets it get fast by pushing', () => {
    const g = table(open, land(), g => row(g, 4, 14, 8))
    const p = seat(g, moor(g, 5.5, TOP, 8.5))
    run(g, { forward: 1, yaw: Math.PI / 2 }, 3)
    expect(Math.hypot(p.velocity.x, p.velocity.z)).toBeGreaterThan(0.02)
    expect(Math.hypot(p.velocity.x, p.velocity.z)).toBeLessThan(0.08)
    run(g, { forward: 1, yaw: Math.PI / 2 }, 20)
    expect(Math.hypot(p.velocity.x, p.velocity.z)).toBeLessThan(0.15)
  })
  it('the cart faces along the track and the rider looks where he likes', () => {
    const g = table(open, land(), g => { row(g, 4, 14, 8); row(g, 4, 14, 8) })
    const h = moor(g, 5.5, TOP, 8.5)
    const p = seat(g, h)
    run(g, { forward: 1, yaw: Math.PI / 2 }, 30)
    expect(p.player.x).toBeGreaterThan(5.6)
    expect(Math.sin(p.mountYaw)).toBeGreaterThan(0.9)
    run(g, { forward: 0, yaw: Math.PI }, 3)
    expect(p.state.yaw).toBe(Math.PI)
  })
  it('a cart on a feeling rail lights it on the host', () => {
    const g = table(open, land(), g => { row(g, 4, 6, 8); rail(g, 7, 5, 8, 1, B.feeling_rail); row(g, 8, 12, 8) })
    const p = seat(g, moor(g, 5.5, TOP, 8.5))
    let lit = 0
    for (let i = 0; i < 40; i++) { run(g, { forward: 1, yaw: Math.PI / 2 }); if (g.world.meta(7, 5, 8) & 8) lit++ }
    expect(p.player.x).toBeGreaterThan(7)
    expect(lit).toBeGreaterThan(3)
  })
  it('a friend-side prediction never sets a feeling rail', () => {
    const g = table(open, land(), g => { row(g, 4, 6, 8); rail(g, 7, 5, 8, 1, B.feeling_rail); row(g, 8, 12, 8) })
    const p = seat(g, moor(g, 6.5, TOP, 8.5))
    const before = g.world.meta(7, 5, 8)
    for (let i = 0; i < 40; i++) p.step({ ...neutral(), forward: 1, yaw: Math.PI / 2 }, false, false, true)
    expect(p.player.x).toBeGreaterThan(7)
    expect(g.world.meta(7, 5, 8)).toBe(before)
  })
})

describe('getting in and out in awkward spots', () => {
  it('cannot get in under a low ceiling, and a cart already ridden stays single', () => {
    const g = table(open, land(), g => { row(g, 6, 11, 8); for (let x = 6; x <= 11; x++) for (let z = 7; z <= 9; z++) g.world.set(x, 7, z, B.stone) })
    const h = moor(g, 8.5, TOP, 8.5)
    run(g, {}, 3)
    press(g, { x: 8.5, z: 10.5 }, h.id)
    expect(me(g).ride).toBeUndefined()
    once(g, h.id)
  })
  it('gets off between walls, in a one block tunnel, and the cart stays once', () => {
    const g = table(open, land(), g => {
      row(g, 4, 14, 8)
      for (let y = 5; y <= 7; y++) for (let x = 4; x <= 14; x++) { g.world.set(x, y, 7, B.stone); g.world.set(x, y, 9, B.stone) }
      for (let x = 4; x <= 14; x++) g.world.set(x, 8, 8, B.stone)
    })
    const h = moor(g, 8.5, TOP, 8.5)
    const p = seat(g, h)
    run(g, { forward: 1, yaw: Math.PI / 2 }, 10)
    sneak(g)
    if (!p.ride) expect(p.player.width).toBe(0.6)
    once(g, h.id)
    p.hurt(100, 'test')
    expect(p.ride).toBeUndefined()
    once(g, h.id)
  })
  it('gets off on a slope and next to lava, never into the lava', () => {
    const g = table(open, land(), g => { rail(g, 8, 5, 8, 2); row(g, 9, 12, 8, 6); for (let x = 7; x <= 10; x++) g.world.set(x, 5, 9, B.lava); g.world.set(7, 5, 8, B.lava) })
    const h = moor(g, 8.5, TOP + 0.5, 8.5)
    const p = seat(g, h)
    sneak(g)
    if (!p.ride) expect(p.player.y).toBeGreaterThan(4.9)
    for (const [dx, dz] of [[0, 0]]) expect(g.world.get(Math.floor(p.player.x) + dx, Math.floor(p.player.y), Math.floor(p.player.z) + dz)).not.toBe(B.lava)
    once(g, h.id)
    p.hurt(100, 'test')
    once(g, h.id)
  })
  it('gets off under water, once', () => {
    const g = table(open, land(), g => { row(g, 6, 11, 8); for (let y = 6; y <= 9; y++) for (let x = 5; x <= 12; x++) for (let z = 6; z <= 10; z++) if (!(z === 8 && y === 5)) g.world.set(x, y, z, B.water) })
    const h = moor(g, 8.5, TOP, 8.5)
    const p = seat(g, h)
    run(g, {}, 5)
    sneak(g)
    once(g, h.id)
    p.hurt(100, 'test')
    once(g, h.id)
  })
  it('stops at the outer wall of a closed world and gets off inside it', () => {
    const closed: Info = { id: 'c', name: 'Closed', seed: 782, building: false, updated: 1, version: 2, wall: { x0: -1, z0: -1, x1: 1, z1: 1 } }
    const g = table(closed, land(), g => row(g, 10, 15, 8))
    const h = moor(g, 12.5, TOP, 8.5)
    const p = seat(g, h)
    run(g, { forward: 1, yaw: Math.PI / 2 }, 120)
    expect(p.player.x).toBeLessThan(16)
    sneak(g)
    if (!p.ride) expect(p.player.x).toBeLessThan(16)
    once(g, h.id)
  })
  it('stops at the edge of an area that is not loaded and gets off onto loaded ground', () => {
    const g = table(open, land(true), g => row(g, 8, 15, 8))
    const h = moor(g, 10.5, TOP, 8.5)
    const p = seat(g, h)
    run(g, { forward: 1, yaw: Math.PI / 2 }, 120)
    expect(g.world.loaded(Math.floor(p.player.x), Math.floor(p.player.z))).toBe(true)
    expect(p.player.x).toBeLessThan(16)
    sneak(g)
    if (!p.ride) expect(g.world.loaded(Math.floor(p.player.x), Math.floor(p.player.z))).toBe(true)
    once(g, h.id)
  })
  it('a chest cart cannot be sat on', () => {
    const g = table(open, land(), g => row(g, 6, 11, 8))
    const h = moor(g, 8.5, TOP, 8.5, 'chest_cart')
    press(g, { x: 8.5, z: 10.5 }, h.id)
    expect(me(g).ride).toBeUndefined()
    expect(carts(g, 'chest_cart')).toHaveLength(1)
  })
})

describe('sharing a cart', () => {
  it('nobody can sit on a cart somebody already sits on', () => {
    const g = table(open, land(), g => row(g, 6, 11, 8))
    g.join('f', 'Friend')
    const h = moor(g, 8.5, TOP, 8.5)
    const a = seat(g, h)
    expect(sit(me(g, 'f'), h.id)).toBe(false)
    expect(a.ride?.id).toBe(h.id)
    once(g, h.id)
  })
})

describe('dying, leaving and saving while riding', () => {
  it('puts the cart back once when the rider dies or leaves, and keeps the ride in a save', () => {
    const g = table(open, land(), g => row(g, 4, 14, 8))
    const h = moor(g, 6.5, TOP, 8.5)
    seat(g, h)
    run(g, { forward: 1, yaw: Math.PI / 2 }, 12)
    const snap = JSON.parse(JSON.stringify(g.snapshot()))
    expect(snap.world.creatures.creatures.filter((c: SavedCreature) => c.kind === 'cart')).toHaveLength(0)
    const k = new Game({ ...open }, { x: 8.5, y: 5, z: 8.5 }, snap.world, undefined, [], { host: cleanCharacter(snap.people.host) })
    for (const c of land()) k.world.attach(c)
    k.creatures = wildlife(k, -2)
    k.join('a', 'Host')
    expect(me(k).ride).toMatchObject({ id: h.id, kind: 'cart' })
    once(k, h.id)
    me(k).hurt(100, 'test')
    expect(me(k).ride).toBeUndefined()
    once(k, h.id)
    // Leaving puts it back, too.
    const l = table(open, land(), g => row(g, 4, 14, 8))
    const m = moor(l, 6.5, TOP, 8.5)
    seat(l, m)
    l.leave('a')
    expect(carts(l)).toHaveLength(1)
  })
  it('a world with strange cart records opens and the strange values become harmless', () => {
    const records = [
      { id: 5, kind: 'cart', coat: 'neon', baby: true, babyTicks: -3, tame: 1, sitting: 'x', sheared: 1, x: 8.5, y: 5.06, z: 8.5, yaw: 99, hp: 1e9, breedCd: 0, eggTimer: 0, rider: 'pig' },
      { id: 6, kind: 'chest_cart', coat: 'x', baby: false, babyTicks: 0, tame: false, sitting: false, sheared: false, x: 9.5, y: 5.06, z: 8.5, yaw: 0, hp: 0, breedCd: 0, eggTimer: 0, rider: 999 },
    ]
    const common = cleanCommon({ time: 0, creatures: { v: 1, nextId: 7, creatures: records } })
    expect(common.creatures!.creatures.map(c => [c.kind, c.coat])).toEqual([['cart', 'default'], ['chest_cart', 'default']])
    expect(common.creatures!.creatures[0].rider).toBeUndefined()
    const g = new Game({ ...open }, { x: 8.5, y: 5, z: 8.5 }, common, undefined, [], {})
    for (const c of land()) g.world.attach(c)
    g.creatures = wildlife(g, -2)
    g.join('a', 'Host')
    run(g, {}, 5)
    expect(carts(g)).toHaveLength(1)
    expect(carts(g)[0].hp).toBeLessThanOrEqual(3)
    expect(carts(g, 'chest_cart')).toHaveLength(1)
  })
})

describe('empty carts', () => {
  it('roll downhill by themselves and stop at the end of the track', () => {
    const g = table(open, land(), g => { rail(g, 8, 5, 8, 2); row(g, 9, 9, 8, 6); row(g, 4, 7, 8) })
    const h = moor(g, 8.5, TOP + 0.5, 8.5)
    run(g, {}, 80)
    const c = once(g, h.id)
    expect(c.x).toBeLessThan(8)
    expect(c.x).toBeGreaterThan(4)
    expect(c.y).toBeCloseTo(TOP, 2)
  })
  it('are pushed by a person who walks into them', () => {
    const g = table(open, land(), g => row(g, 4, 14, 8))
    moor(g, 8.5, TOP, 8.5)
    const p = me(g)
    Object.assign(p.player, { x: 7.8, y: 5, z: 8.5 })
    run(g, {}, 3)
    expect(carts(g)[0].x).toBeGreaterThan(8.5)
  })
  it('two that meet do not pass each other', () => {
    const g = table(open, land(), g => { stairs(g, 7, 4, 5, -1); stairs(g, 8, 4, 5, 1) })
    const a = moor(g, 4.5, 8.0625 + 0.2, 8.5), b = moor(g, 11.5, 8.0625 + 0.2, 8.5)
    let met = 0
    for (let i = 0; i < 120; i++) {
      run(g, {})
      const [p, q] = [a.id, b.id].map(id => carts(g).find(c => c.id === id)!)
      expect(q.x - p.x).toBeGreaterThan(0.6)
      if (q.x - p.x < 1.05) met++
    }
    expect(met).toBeGreaterThan(2)
  })
  /** A cart that rolls down a hill at a pig that stands at the bottom. */
  function pigRide() {
    const g = table(open, land(), g => { stairs(g, 9, 4); row(g, 3, 8, 8) })
    const h = moor(g, 12.5, 8.0625 + 0.2, 8.5)
    const pig = moor(g, 5.5, 5, 8.5, 'pig')
    for (let i = 0; i < 60 && !carts(g)[0].rider; i++) run(g, {})
    return { g, h, pig }
  }
  it('an animal that touches a rolling cart rides along, and use lets it out', () => {
    const { g, h, pig } = pigRide()
    run(g, {}, 5)
    const cart = carts(g)[0], pigAt = g.creatures!.save().creatures.find(c => c.id === pig.id)!
    expect(cart.rider).toBe(pig.id)
    expect(pigAt.x).toBeCloseTo(cart.x, 5)
    expect(g.creatures!.views().find(v => v.id === pig.id)?.seated).toBe(true)
    run(g, {}, 60)
    const before = carts(g)[0]
    press(g, { x: before.x, z: 10.5 }, h.id)
    expect(me(g).ride).toBeUndefined()
    expect(carts(g)[0].rider).toBeUndefined()
    const out = g.creatures!.save().creatures.find(c => c.id === pig.id)!
    expect(Math.hypot(out.x - before.x, out.z - before.z)).toBeGreaterThan(0.9)
    expect(g.creatures!.views().find(v => v.id === pig.id)?.seated).toBeUndefined()
  })
  it('an animal in a cart is saved with it and comes back in it', () => {
    const { g, pig } = pigRide()
    run(g, {}, 5)
    const snap = JSON.parse(JSON.stringify(g.snapshot()))
    const k = new Game({ ...open }, { x: 8.5, y: 5, z: 8.5 }, cleanCommon(snap.world), undefined, [], {})
    for (const c of land()) k.world.attach(c)
    k.creatures = wildlife(k, -2)
    k.join('a', 'Host')
    expect(carts(k)[0].rider).toBe(pig.id)
    run(k, {}, 3)
    expect(k.creatures!.views().find(v => v.id === pig.id)?.seated).toBe(true)
  })
  it('three hits break it, it drops its item and lets the animal out', () => {
    const { g, h, pig } = pigRide()
    for (let i = 0; i < 3; i++) { expect(carts(g)).toHaveLength(1); g.creatures!.hit(h.id, 1, { x: 8, y: 5, z: 8 }); run(g, {}, 12) }
    expect(carts(g)).toHaveLength(0)
    expect(g.entities.all.filter(x => x.kind === 'item').map(x => x.s.id)).toEqual([I.cart])
    expect(g.creatures!.save().creatures.some(c => c.id === pig.id)).toBe(true)
    expect(g.creatures!.views().find(v => v.id === pig.id)?.seated).toBeUndefined()
  })
  it('stand still while their area is not loaded and are still there when it loads', () => {
    const g = table(open, land(true))
    const h = moor(g, 20.5, TOP, 8.5)
    run(g, {}, 40)
    expect(carts(g)[0]).toMatchObject({ id: h.id, x: 20.5, y: TOP, z: 8.5 })
    const c = new Chunk(1, 0)
    c.ids.fill(B.stone, 0, 256 * 4)
    c.ids.fill(B.grass, 256 * 4, 256 * 5)
    g.world.attach(c)
    run(g, {}, 40)
    expect(once(g, h.id).y).toBeCloseTo(5, 1)
  })
  it('fifty of them cost under a millisecond a step', () => {
    const g = table(open, land(), g => ring(g, 3, 12))
    run(g, {}, 5)
    for (let i = 0; i < 50; i++) moor(g, 4.5 + (i % 8), TOP, 3.5)
    run(g, {}, 40)
    let best = Infinity
    for (let round = 0; round < 5; round++) {
      const t0 = performance.now()
      for (let s = 0; s < 100; s++) g.creatures!.tick(false, false)
      best = Math.min(best, (performance.now() - t0) / 100)
    }
    console.log(`50 carts in the creature step: ${best.toFixed(3)} ms per step`)
    expect(carts(g)).toHaveLength(50)
    expect(best).toBeLessThan(1)
  })
})

describe('cart collision regressions', () => {
  it('a bump cannot push the last cart off the end', () => {
    const g = table(open, land(), g => row(g, 4, 12, 8))
    moor(g, 12.5, TOP, 8.5)
    moor(g, 12.99, TOP, 8.5)
    run(g, {})
    expect(carts(g).every(c => c.x < 13)).toBe(true)
    expect(carts(g)[1].x - carts(g)[0].x).toBeCloseTo(.98)
  })
  it('a bad passenger number never brings animal one into a cart', () => {
    const g = table(open, land(), g => row(g, 4, 12, 8))
    const pig = { ...moor(g, 5, TOP, 8.5, 'pig'), id: 1 }
    const cart = { ...moor(g, 12, TOP, 8.5), id: 2, rider: -1 }
    const saved = cleanCommon({ time: 0, creatures: { v: 1, nextId: 3, creatures: [pig, cart] } })
    expect(saved.creatures!.creatures[1].rider).toBeUndefined()
  })
})

it('rolling regression: catching a cart on a powered line keeps its speed', () => {
  const g = table(open, land(), g => {
    for (let x = 4; x <= 14; x++) rail(g, x, 5, 8, 1, B.driving_rail)
    g.world.set(3, 5, 8, B.stone)
    g.world.set(6, 4, 8, B.spark_block)
  })
  const h = moor(g, 4.5, TOP, 8.5)
  run(g, {}, 9)
  const x = carts(g)[0].x
  run(g, {})
  const before = carts(g)[0].x
  expect(before - x).toBeGreaterThan(.25)
  expect(sit(me(g), h.id)).toBe(true)
  run(g, {})
  expect(me(g).player.x - before).toBeGreaterThan(.25)
})

it('saved cart angles stay in range for the friend even before the cart moves', () => {
  const g = table()
  const h = moor(g, 9.5, TOP, 8.5)
  const k = wildlife(g, -2, { v: 1, nextId: 6, creatures: [{ ...h, yaw: 1e30 }] })
  expect(Math.abs(k.save().creatures[0].yaw)).toBeLessThanOrEqual(Math.PI)
})
