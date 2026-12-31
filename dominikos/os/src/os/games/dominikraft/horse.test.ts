import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { B } from './core/blocks'
import { Chunk, index } from './core/chunk'
import { I, stack } from './core/items'
import { body } from './core/physics'
import { random } from './core/noise'
import { performSwap, TRADE_OFFERS } from './core/swaps'
import { World } from './core/world'
import { Creatures, type CreatureHooks, type PlayerInfo, type SavedCreature } from './creatures'
import { CREATURE_SPECS } from './creatures/spec'
import { Game, neutral, type Controls, type Info } from './game'
import { HEALTH, JUMP, MAX_CHARGE, SPEED, STAY, TAME_AT, jumpHeight, jumpSpeed, throwAt } from './horse'
import { cleanCharacter } from './trust'
import { wildlife } from './wildlife'

beforeEach(() => { vi.spyOn(Math, 'random').mockImplementation(random(31)) })
afterEach(() => { vi.restoreAllMocks() })

const open: Info = { id: 'w', name: 'Field', seed: 782, building: false, updated: 1, open: true, version: 2 }
/** Land at y 5 (grass at y 4) over 5 by 5 chunks around the start, a lake x 4..15, z -13..-7 three deep. */
function land(extra: (c: Chunk, cx: number, cz: number) => void = () => {}) {
  const chunks: Chunk[] = []
  for (let cx = -2; cx <= 2; cx++) for (let cz = -2; cz <= 2; cz++) {
    const c = new Chunk(cx, cz)
    c.ids.fill(B.stone, 0, 256 * 4)
    c.ids.fill(B.grass, 256 * 4, 256 * 5)
    if (cx === 0 && cz === -1) for (let y = 2; y <= 4; y++) for (let z = 3; z <= 9; z++) for (let x = 4; x <= 15; x++) c.ids[index(x, y, z)] = B.water
    extra(c, cx, cz)
    chunks.push(c)
  }
  return chunks
}
function table(extra?: (c: Chunk, cx: number, cz: number) => void, edit: (g: Game) => void = () => {}) {
  const g = new Game({ ...open }, { x: 8.5, y: 5, z: 8.5 })
  for (const c of land(extra)) g.world.attach(c)
  g.creatures = wildlife(g, -2)
  g.join('a', 'Host')
  edit(g)
  return g
}
const me = (g: Game) => g.people.get('a')!
const run = (g: Game, c: Partial<Controls>, n = 1) => { for (let i = 0; i < n; i++) g.tick(new Map([['a', { ...neutral(), ...c }]])) }
const look = (from: { x: number; y: number; z: number }, to: { x: number; y: number; z: number }): Partial<Controls> => {
  const dx = to.x - from.x, dy = to.y - from.y, dz = to.z - from.z
  return { yaw: Math.atan2(dx, -dz), pitch: Math.atan2(dy, Math.hypot(dx, dz)) }
}
type Own = { spd: number; jmp: number; max: number; temper: number; saddle: boolean; stay: number }
const BASE: Own = { spd: 100, jmp: 30, max: 20, temper: 0, saddle: false, stay: 5000 }
function record(x: number, z: number, o: Partial<Own> = {}, c: Partial<SavedCreature> = {}): SavedCreature {
  return { id: 0, kind: 'horse', coat: 'dun', baby: false, babyTicks: 0, tame: false, sitting: false, sheared: false, x, y: 5, z, yaw: 0,
    hp: 20, breedCd: 0, eggTimer: 0, horse: { ...BASE, ...o }, ...c }
}
/** A horse that stands where it is put, for a long while. */
function moor(g: Game, x: number, z: number, o: Partial<Own> = {}, c: Partial<SavedCreature> = {}) {
  g.creatures!.moor!(record(x, z, o, c))
  return g.creatures!.save().creatures.at(-1)!
}
const horses = (g: Game) => g.creatures!.save().creatures.filter(c => c.kind === 'horse')
const find = (g: Game, id: number) => g.creatures!.save().creatures.find(c => c.id === id)
/** Stand a little way off, hand empty or holding `item`, look at the horse and press use. */
function press(g: Game, id: number, item = 0, n = 2, from?: { x: number; z: number }) {
  const p = me(g), h = find(g, id)!
  const at = from ?? { x: h.x, z: h.z + 2.5 }
  Object.assign(p.player, { x: at.x, y: 5, z: at.z })
  p.state.slots[0] = item
  p.state.selected = 0
  if (p.data.bag.pack[0].id !== item) p.data.bag.pack[0] = stack(item, item ? 9 : 0)
  const eye = { x: at.x, y: 6.62, z: at.z }
  run(g, { ...look(eye, { x: h.x, y: h.y + 1, z: h.z }), place: true, selected: 0 }, n)
}
const board = (g: Game, id: number) => { run(g, {}, 12); press(g, id, 0, 1); run(g, {}, 1) }
const feed = (g: Game, id: number, item: number) => { run(g, {}, 8); press(g, id, item, 1); run(g, {}, 1) }
/** A tame horse with a saddle, ridden. */
function ride(g: Game, o: Partial<Own> = {}, at = { x: 8.5, z: 8.5 }) {
  const h = moor(g, at.x, at.z, { saddle: true, ...o }, { tame: true })
  board(g, h.id)
  expect(me(g).ride?.id).toBe(h.id)
  run(g, {}, 8)
  return h
}

describe('a horse of its own', () => {
  it('has its own speed, jump and health in small ranges, and one of four coats', () => {
    const g = table()
    for (let i = 0; i < 60; i++) g.creatures!.moor!({ ...record(8.5 + i * .01, 8.5), horse: undefined })
    const all = horses(g)
    expect(all).toHaveLength(60)
    for (const h of all) {
      expect(h.horse!.spd).toBeGreaterThanOrEqual(SPEED[0]); expect(h.horse!.spd).toBeLessThanOrEqual(SPEED[1])
      expect(h.horse!.jmp).toBeGreaterThanOrEqual(JUMP[0]); expect(h.horse!.jmp).toBeLessThanOrEqual(JUMP[1])
      expect(h.horse!.max).toBeGreaterThanOrEqual(HEALTH[0]); expect(h.horse!.max).toBeLessThanOrEqual(HEALTH[1])
      expect(['chestnut', 'dapple', 'dun', 'piebald']).toContain(h.coat === 'dun' ? 'dun' : h.coat)
      expect(Number.isInteger(h.horse!.spd + h.horse!.jmp + h.horse!.max)).toBe(true)
    }
    expect(new Set(all.map(h => h.horse!.spd)).size).toBeGreaterThan(5)
    expect(new Set(all.map(h => h.horse!.max)).size).toBeGreaterThan(5)
  })
  it('puts a bad saved number back inside its range instead of losing the horse', () => {
    const c = new Creatures(5, hooks(), 0, { v: 1, nextId: 5, creatures: [record(8, 8, { spd: 5000, jmp: -4, max: 0.5, temper: 900 })] })
    const [h] = c.save().creatures
    expect(h.horse).toMatchObject({ saddle: false })
    expect(h.horse!.spd).toBeGreaterThanOrEqual(SPEED[0]); expect(h.horse!.spd).toBeLessThanOrEqual(SPEED[1])
    expect(h.horse!.temper).toBeLessThanOrEqual(TAME_AT)
  })
})

function hooks() {
  return { hurtPlayer: vi.fn(), drop: vi.fn(), shoot: vi.fn(), explode: vi.fn(), sound: vi.fn(), love: vi.fn() } satisfies CreatureHooks
}
function pasture(forest = false) {
  const w = new World(42)
  for (let cx = -3; cx <= 3; cx++) for (let cz = -3; cz <= 3; cz++) {
    const c = new Chunk(cx, cz)
    c.ids.fill(B.stone, 0, 256 * 58)
    c.ids.fill(B.grass, 256 * 58, 256 * 59)
    c.sky.fill(15)
    if (forest) for (let x = 0; x < 16; x += 3) for (let z = 0; z < 16; z += 3) for (let y = 59; y < 64; y++) c.ids[index(x, y, z)] = B.oak_leaves
    w.attach(c)
  }
  return w
}
const person = (x = 8.5, z = 8.5): PlayerInfo => ({ body: Object.assign(body({ x, y: 59, z }), { grounded: true }), eye: { x, y: 60.62, z }, yaw: 0, held: '', sneaking: false, safe: false })

describe('where horses turn up', () => {
  it('is seldom, in open grass only, and nothing else about the animals changes', () => {
    const run1 = (horsesOn: boolean) => {
      const c = new Creatures(11, hooks(), 0)
      ;(c as unknown as { horseRng: () => number }).horseRng = horsesOn ? random(5) : () => 0.99
      const w = pasture()
      const seen: number[] = []
      for (let t = 0; t < 24000; t++) {
        c.tick(w, person(), 0.25)
        if (t % 6000 === 5999) seen.push(c.save().creatures.filter(e => e.kind === 'horse').length)
      }
      return { c, seen }
    }
    const withHorses = run1(true), without = run1(false)
    expect(without.seen).toEqual([0, 0, 0, 0])
    const count = Math.max(...withHorses.seen)
    expect(count).toBeGreaterThan(0)
    expect(count).toBeLessThanOrEqual(2)
    const others = (c: Creatures) => c.save().creatures.filter(e => e.kind !== 'horse').map(e => [e.kind, e.coat, Math.round(e.x), Math.round(e.z)].join()).sort()
    expect(others(withHorses.c)).toEqual(others(without.c))
  })
  it('never in a wood: leaves and trunks all around keep them away', () => {
    const c = new Creatures(11, hooks(), 0)
    const w = pasture(true)
    for (let t = 0; t < 30000; t++) c.tick(w, person(), 0.25)
    expect(c.save().creatures.filter(e => e.kind === 'horse')).toHaveLength(0)
    expect(c.save().creatures.length).toBeGreaterThan(0)
  })
  it('turns up in a world saved before horses just the same', () => {
    const old = { v: 1 as const, nextId: 3, creatures: [{ ...record(8, 8), kind: 'cow' as const, coat: 'default', horse: undefined }] }
    const c = new Creatures(21, hooks(), 0, old)
    const w = pasture()
    let max = 0
    for (let t = 0; t < 40000; t++) {
      c.tick(w, person(), 0.25)
      if (t % 100 === 0) max = Math.max(max, c.save().creatures.filter(e => e.kind === 'horse').length)
    }
    expect(max).toBeGreaterThan(0)
    expect(c.save().creatures.find(e => e.kind === 'cow')).toBeDefined()
  })
  it('starts a new world with a horse in a few chunks, in open grass', () => {
    let found = 0
    for (let seed = 1; seed <= 60; seed++) {
      const c = new Creatures(seed, hooks(), 0)
      const w = pasture()
      for (let cx = -3; cx <= 3; cx++) for (let cz = -3; cz <= 3; cz++) c.herd(w, cx, cz)
      found += c.save().creatures.filter(e => e.kind === 'horse').length
    }
    expect(found).toBeGreaterThan(0)
    expect(found).toBeLessThan(60 * 49 * 0.15)
  })
})

describe('taming', () => {
  it('can be sat on with an empty hand, throws you off after a fixed time, and each ride adds temper', () => {
    const g = table()
    const h = moor(g, 8.5, 8.5)
    let temper = 0
    for (let ride = 1; ride <= 4; ride++) {
      board(g, h.id)
      expect(me(g).ride?.id).toBe(h.id)
      const sat = me(g).ride!.horse!
      expect(sat.tame).toBe(false)
      let ticks = 0
      while (me(g).ride) { run(g, {}); ticks++ }
      // Seated at the first tick after boarding, thrown after throwAt ticks of riding.
      expect(Math.abs(ticks - throwAt(temper))).toBeLessThanOrEqual(1)
      temper += 20
      expect(find(g, h.id)!.horse).toMatchObject({ temper, stay: expect.any(Number) })
      expect(find(g, h.id)!.tame).toBe(false)
      expect(g.view('a').notice).toMatch(/threw you off/)
    }
  })
  it('is tame after enough rides, and then stays under you', () => {
    const g = table()
    const h = moor(g, 8.5, 8.5, { temper: 85 })
    board(g, h.id)
    run(g, {}, 100)
    expect(me(g).ride).toBeDefined()
    expect(me(g).ride!.horse).toMatchObject({ tame: true, temper: TAME_AT })
    expect(g.view('a').notice).toMatch(/trusts you/)
    run(g, { sneak: true })
    expect(find(g, h.id)).toMatchObject({ tame: true })
  })
  it('is tamed by feeding apple, wheat or golden carrot as well, and each is used up', () => {
    const g = table()
    const h = moor(g, 8.5, 8.5)
    feed(g, h.id, I.apple)
    expect(find(g, h.id)!.horse!.temper).toBe(20)
    expect(me(g).data.bag.pack[0].count).toBe(8)
    feed(g, h.id, I.wheat)
    expect(find(g, h.id)!.horse!.temper).toBe(35)
    feed(g, h.id, I.golden_carrot)
    expect(find(g, h.id)!.horse!.temper).toBe(75)
    expect(find(g, h.id)!.tame).toBe(false)
    feed(g, h.id, I.golden_carrot)
    expect(find(g, h.id)).toMatchObject({ tame: true })
    expect(find(g, h.id)!.horse!.temper).toBe(TAME_AT)
  })
})

describe('the saddle', () => {
  it('goes on a tame horse by use, is kept, and is drawn and sent', () => {
    const g = table()
    const wild = moor(g, 4.5, 8.5)
    feed(g, wild.id, I.saddle)
    expect(find(g, wild.id)!.horse!.saddle).toBe(false)
    expect(me(g).data.bag.pack[0].count).toBe(9)
    const h = moor(g, 8.5, 8.5, { temper: TAME_AT }, { tame: true })
    feed(g, h.id, I.saddle)
    expect(find(g, h.id)!.horse!.saddle).toBe(true)
    expect(me(g).data.bag.pack[0].count).toBe(8)
    expect(g.view('a').creatures!.find(c => c.id === h.id)).toMatchObject({ saddle: true, tame: true, horse: { spd: 100, jmp: 30 } })
    // A second saddle is not taken, and hitting does not take it off.
    feed(g, h.id, I.saddle)
    expect(me(g).data.bag.pack[0].count).toBe(8)
    g.creatures!.hit(h.id, 1, { x: 0, y: 5, z: 0 })
    expect(find(g, h.id)!.horse!.saddle).toBe(true)
  })
  it('is needed to steer: without it the horse stands, with it it runs at its own speed', () => {
    const g = table()
    const h = moor(g, 8.5, 8.5, { temper: TAME_AT }, { tame: true })
    board(g, h.id)
    run(g, {}, 5)
    const z0 = me(g).player.z
    run(g, { forward: 1, yaw: 0 }, 30)
    expect(Math.abs(me(g).player.z - z0)).toBeLessThan(.1)
    run(g, { sneak: true })
    const fast = moor(g, 30.5, 8.5, { saddle: true, temper: TAME_AT, spd: SPEED[1] }, { tame: true })
    const slow = moor(g, 30.5, 22.5, { saddle: true, temper: TAME_AT, spd: SPEED[0] }, { tame: true })
    for (const [rec, want] of [[fast, 11], [slow, 9]] as const) {
      board(g, rec.id)
      run(g, { forward: 1, yaw: 0 }, 10)
      const a = me(g).player.z
      run(g, { forward: 1, yaw: 0 }, 20)
      expect(a - me(g).player.z).toBeGreaterThan(want * 1 - .6)
      expect(a - me(g).player.z).toBeLessThan(want * 1 + .1)
      run(g, { sneak: true })
      expect(me(g).ride).toBeUndefined()
    }
  })
  it('jumps higher the longer jump was held, and goes when it is let go', () => {
    const peaks: number[] = []
    for (const held of [1, 6, 12, MAX_CHARGE, MAX_CHARGE + 15]) {
      const g = table()
      ride(g, { jmp: 35 })
      const y0 = me(g).player.y
      run(g, { jump: true }, held)
      expect(me(g).player.y).toBeCloseTo(y0, 3)
      let top = y0
      for (let i = 0; i < 30; i++) { run(g, {}); top = Math.max(top, me(g).player.y) }
      peaks.push(top - y0)
    }
    expect(peaks[0]).toBeGreaterThan(1.15)
    for (let i = 1; i < 4; i++) expect(peaks[i]).toBeGreaterThan(peaks[i - 1] + .1)
    expect(peaks[3]).toBeGreaterThan(3.4); expect(peaks[3]).toBeLessThan(3.6)
    expect(peaks[4]).toBeCloseTo(peaks[3], 2)
    expect(jumpHeight({ jmp: 20 } as never, 0)).toBeCloseTo(1.25)
    expect(jumpSpeed(1.25)).toBeCloseTo(.42, 2)
  })
  it('steps up one full block, not two', () => {
    const block = (high: number) => (c: Chunk, cx: number, cz: number) => {
      if (cx === 0 && cz === -1) for (let z = 12; z < 16; z++) for (let x = 0; x < 16; x++) for (let y = 5; y < 5 + high; y++) c.ids[index(x, y, z)] = B.stone
    }
    const g = table(block(1))
    ride(g)
    for (let i = 0; i < 40 && me(g).player.z > -2.6; i++) run(g, { forward: 1, yaw: 0 })
    expect(me(g).player.y).toBeCloseTo(6, 1)
    // Two blocks high is a wall.
    const w = table(block(2))
    ride(w)
    run(w, { forward: 1, yaw: 0 }, 40)
    expect(me(w).player.y).toBeCloseTo(5, 1)
    expect(me(w).player.z).toBeGreaterThan(.4)
  })
  it('swims slowly and does not sink', () => {
    const g = table()
    const h = moor(g, 8.5, 14.5, { saddle: true, temper: TAME_AT }, { tame: true })
    g.creatures!.take!(h.id)
    me(g).mounted({ id: h.id, kind: 'horse', coat: 'dun', hp: 20, horse: { spd: 100, jmp: 30, max: 20, temper: TAME_AT, tame: true, saddle: true, charge: 0, rode: 0 } }, { x: 8.5, y: 4.1, z: -8.5 }, 0)
    run(g, {}, 30)
    expect(me(g).player.water).toBe(true)
    expect(me(g).player.y).toBeGreaterThan(3.8); expect(me(g).player.y).toBeLessThan(4.4)
    const z0 = me(g).player.z
    run(g, { forward: 1, yaw: 0 }, 20)
    expect(z0 - me(g).player.z).toBeGreaterThan(1.5); expect(z0 - me(g).player.z).toBeLessThan(2.6)
    run(g, { jump: true }, 40)
    expect(me(g).player.y).toBeGreaterThan(3.8)
  })
  it('hurts the horse a little in a long fall, and not the rider', () => {
    const g = table()
    ride(g)
    const p = me(g), hp = p.ride!.hp, food = p.data.body.health
    Object.assign(p.player, { y: 5 + 10 })
    run(g, {}, 40)
    expect(p.player.grounded).toBe(true)
    expect(hp - p.ride!.hp).toBeGreaterThanOrEqual(2); expect(hp - p.ride!.hp).toBeLessThanOrEqual(4)
    expect(p.data.body.health).toBe(food)
  })
  it('is dropped when the horse dies, and a horse that died under its rider drops it too', () => {
    const c = new Creatures(3, hooks(), 0, { v: 1, nextId: 5, creatures: [record(8.5, 8.5, { saddle: true }, { id: 4, tame: true })] })
    const dropped = hooks()
    const k = new Creatures(3, dropped, 0, c.save())
    const w = pasture()
    k.hit(4, 1, { x: 0, y: 59, z: 0 })
    expect(k.save().creatures[0].horse!.saddle).toBe(true)
    for (let t = 0; t < 12; t++) k.tick(w, person(), 0.25)
    k.hit(4, 100, { x: 0, y: 59, z: 0 })
    for (let t = 0; t < 40; t++) k.tick(w, person(), 0.25)
    expect(dropped.drop.mock.calls.filter(([i]) => i === 'saddle')).toHaveLength(1)
    expect(k.save().creatures.find(e => e.id === 4)).toBeUndefined()
    // A horse hurt too much by a fall under its rider.
    const g = table()
    const rider = ride(g)
    me(g).ride!.hp = 1
    Object.assign(me(g).player, { y: 5 + 12 })
    run(g, {}, 40)
    expect(me(g).ride).toBeUndefined()
    run(g, {}, 40)
    expect(find(g, rider.id)).toBeUndefined()
    // On the ground, or already picked up by the rider standing next to it.
    const lying = g.entities.all.some(e => e.kind === 'item' && e.s.id === I.saddle)
    expect(lying || me(g).data.bag.pack.some(s => s.id === I.saddle)).toBe(true)
  })
})

describe('getting off', () => {
  it('leaves the horse standing where you got off, for a good while', () => {
    const g = table()
    const h = ride(g)
    run(g, { forward: 1, yaw: 1 }, 20)
    const at = { x: me(g).player.x, z: me(g).player.z }
    run(g, { sneak: true })
    expect(me(g).ride).toBeUndefined()
    expect(find(g, h.id)!.horse!.stay).toBeGreaterThan(STAY - 5)
    run(g, {}, 600)
    expect(find(g, h.id)!.x).toBeCloseTo(at.x, 1)
    expect(find(g, h.id)!.z).toBeCloseTo(at.z, 1)
    expect(find(g, h.id)!.horse!.stay).toBeLessThan(STAY - 500)
    expect(horses(g).filter(c => c.id === h.id)).toHaveLength(1)
  })
})

describe('foals and food', () => {
  it('follows apple, wheat and golden carrot in hand, and nothing else', () => {
    expect(CREATURE_SPECS.horse.foods).toEqual(['apple', 'wheat', 'golden_carrot'])
    const w = pasture()
    const c = new Creatures(3, hooks(), 0, { v: 1, nextId: 5, creatures: [record(14, 14, { stay: 0 }, { id: 4, y: 59 })] })
    const far = () => Math.hypot(c.save().creatures[0].x - 8.5, c.save().creatures[0].z - 8.5)
    const p = person()
    for (let t = 0; t < 400; t++) c.tick(w, { ...p, held: 'golden_carrot' }, 0.25)
    expect(far()).toBeLessThan(5)
  })
  it('breeds on golden carrot or golden apple and the foal is about the average of its parents', () => {
    const w = pasture()
    const h = hooks()
    const mk = (id: number, x: number, o: Partial<Own>) => record(x, 8.5, { temper: TAME_AT, stay: 0, ...o }, { id, tame: true, y: 59 })
    const c = new Creatures(8, h, 0, { v: 1, nextId: 9, creatures: [mk(1, 8, { spd: 92, jmp: 22, max: 16 }), mk(2, 10, { spd: 108, jmp: 34, max: 28 })] })
    expect(c.use(1, 'apple')).toMatchObject({ used: false })
    expect(c.use(1, 'golden_carrot')).toMatchObject({ used: true, consume: true })
    expect(c.use(2, 'golden_apple')).toMatchObject({ used: true, consume: true })
    for (let t = 0; t < 200; t++) c.tick(w, person(9, 9), 0.25)
    const foal = c.save().creatures.find(e => e.baby)
    expect(foal).toBeDefined()
    expect(foal!.tame).toBe(true)
    expect(Math.abs(foal!.horse!.spd - 100)).toBeLessThanOrEqual(3)
    expect(Math.abs(foal!.horse!.jmp - 28)).toBeLessThanOrEqual(2)
    expect(Math.abs(foal!.horse!.max - 22)).toBeLessThanOrEqual(2)
    expect(foal!.horse!.saddle).toBe(false)
    // A foal cannot be sat on.
    expect(c.peek(foal!.id)).toBeNull()
    expect(c.take(foal!.id)).toBe(false)
  })
})

describe('trading', () => {
  it('has a saddle among the shepherd offers, added at the end', () => {
    const o = TRADE_OFFERS.shepherd
    expect(o).toHaveLength(4)
    expect(o[0].get).toBe('white_wool'); expect(o[2].get).toBe('leather_chestplate')
    expect(o[3]).toEqual({ give: 'leather', giveCount: 12, get: 'saddle', getCount: 1 })
    const pack = [stack(I.leather, 12)]
    expect(performSwap(pack, o[3], 0, () => {})).toBe(true)
    expect(pack.some(s => s.id === I.saddle)).toBe(true)
  })
})

describe('never lost, never doubled', () => {
  const count = (g: Game, id = 1) => horses(g).filter(c => c.id === id).length + [...g.people.values()].filter(p => p.ride?.id === id).length
  it('is back in the world, with its saddle and temper, when the rider dies', () => {
    const g = table()
    const h = ride(g)
    me(g).hurt(100, 'test')
    expect(me(g).ride).toBeUndefined()
    expect(count(g, h.id)).toBe(1)
    expect(find(g, h.id)).toMatchObject({ tame: true, horse: { saddle: true, temper: TAME_AT } })
  })
  it('is back in the world when the rider leaves and not in the list while saved with the rider', () => {
    const g = table()
    g.join('f', 'Friend')
    const f = g.people.get('f')!
    const h = moor(g, 8.5, 8.5, { saddle: true, temper: TAME_AT }, { tame: true })
    Object.assign(f.player, { x: 8.5, y: 5, z: 11 })
    f.life.sync()
    g.tick(new Map([['f', { ...neutral(), ...look({ x: 8.5, y: 6.62, z: 11 }, { x: 8.5, y: 6, z: 8.5 }), place: true }]]))
    expect(f.ride).toBeDefined()
    expect(count(g, h.id)).toBe(1)
    const snap = g.snapshot()
    expect(snap.people.friend.ride).toMatchObject({ id: h.id, kind: 'horse', horse: { saddle: true, tame: true } })
    expect(snap.world.creatures!.creatures.filter(c => c.kind === 'horse')).toHaveLength(0)
    g.leave('f')
    expect(count(g, h.id)).toBe(1)
    expect(find(g, h.id)!.horse!.saddle).toBe(true)
  })
  it('is saved with the person, loads again, and is not ridden twice when it is also in the list', () => {
    const g = table()
    const h = ride(g, { jmp: 27 })
    run(g, { jump: true }, 7)
    const snap = JSON.parse(JSON.stringify(g.snapshot()))
    const saved = cleanCharacter(snap.people.host)
    expect(saved.ride).toMatchObject({ id: h.id, kind: 'horse', horse: { spd: 100, jmp: 27, temper: TAME_AT, tame: true, saddle: true, charge: 7 } })
    const k = new Game({ ...open }, { x: 8.5, y: 5, z: 8.5 }, snap.world, undefined, [], { host: saved })
    for (const c of land()) k.world.attach(c)
    k.creatures = wildlife(k, -2)
    k.join('a', 'Host')
    expect(k.people.get('a')!.ride).toMatchObject({ id: h.id, horse: { jmp: 27, charge: 7 } })
    expect(k.people.get('a')!.player.width).toBe(1.2)
    expect(count(k, h.id)).toBe(1)
    const twin = { ...record(8.5, 8.5), id: h.id }
    const t = new Game({ ...open }, { x: 8.5, y: 5, z: 8.5 }, { ...snap.world, creatures: { v: 1, nextId: 99, creatures: [twin] } }, undefined, [], { host: saved })
    t.join('a', 'Host')
    expect(t.people.get('a')!.ride).toBeUndefined()
  })
  it('refuses a saved ride whose horse numbers are wrong', () => {
    const g = table()
    g.join('f', 'Friend')
    const base = JSON.parse(JSON.stringify(g.snapshot().people.friend))
    const ok = { spd: 100, jmp: 30, max: 20, temper: 10, tame: true, saddle: true, charge: 0, rode: 0 }
    const ride = (horse?: unknown) => ({ id: 3, kind: 'horse', coat: 'dun', hp: 5, horse })
    expect(cleanCharacter({ ...base, ride: ride(ok) }).ride).toMatchObject({ kind: 'horse', horse: ok })
    for (const bad of [undefined, null, 5, {}, { ...ok, spd: 500 }, { ...ok, spd: 100.5 }, { ...ok, jmp: 1 }, { ...ok, max: 99 }, { ...ok, temper: -1 },
      { ...ok, tame: 1 }, { ...ok, saddle: 'yes' }, { ...ok, charge: 21 }, { ...ok, rode: 1000 }])
      expect(cleanCharacter({ ...base, ride: ride(bad) }).ride, JSON.stringify(bad)).toBeUndefined()
    expect(cleanCharacter({ ...base, ride: { id: 3, kind: 'boat', coat: 'oak', hp: 3, horse: ok } }).ride).toMatchObject({ kind: 'boat' })
  })
  it('opens a world saved before horses as it was', () => {
    const g = table()
    const snap = JSON.parse(JSON.stringify(g.snapshot()))
    expect(JSON.stringify(snap.world.creatures).includes('horse')).toBe(false)
    expect(g.people.get('a')!.character().ride).toBeUndefined()
  })
})
