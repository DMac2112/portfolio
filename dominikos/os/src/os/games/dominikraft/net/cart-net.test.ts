import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { Game, neutral, type Controls } from '../game'
import { Chunk, index } from '../core/chunk'
import { random } from '../core/noise'
import { B } from '../core/blocks'
import { BOX } from '../core/inventory'
import { I } from '../core/items'
import { wildlife } from '../wildlife'
import { Host } from './host'
import { Friend } from './friend'
import { Pipe } from './pipe'
import { decode, encode } from './wire'

beforeEach(() => { vi.spyOn(Math, 'random').mockImplementation(random(31)) })
afterEach(() => { vi.restoreAllMocks() })

const TOP = 5 + 1 / 16
/** A random loop of rails round the middle of the chunk: straights of every kind, corners, maybe a hill on one side. */
function track(seed: number) {
  const rnd = random(seed), pick = (n: number) => Math.floor(rnd() * n)
  const [a, c] = [[3, 7], [4, 8], [3, 8], [5, 9]][pick(4)], hill = rnd() < 0.6
  const kinds = Array.from({ length: 4 * 8 }, () => pick(5))
  kinds[0] = 0
  /** Plain straights: a cart set down on one stays where it is. */
  const cells: [number, number][] = []
  const chunk = () => {
    const ch = new Chunk(0, 0)
    ch.ids.fill(B.stone, 0, 256 * 4)
    ch.ids.fill(B.grass, 256 * 4, 256 * 5)
    const put = (x: number, y: number, z: number, id: number, meta: number) => {
      for (let k = 5; k < y; k++) ch.ids[index(x, k, z)] = B.stone
      ch.ids[index(x, y, z)] = id; ch.meta[index(x, y, z)] = meta
    }
    put(a, 5, a, B.rail, 6); put(c, 5, a, B.rail, 7); put(c, 5, c, B.rail, 8); put(a, 5, c, B.rail, 9)
    let n = 0
    for (let i = a + 1; i < c; i++) for (const [x, z, shape] of [[i, a, 1], [i, c, 1], [a, i, 0], [c, i, 0]] as const) {
      const kind = kinds[n++ % kinds.length]
      if (hill && z === c) {
        // The bottom side climbs, runs along the top and comes down again.
        if (i === a + 1) { put(x, 5, z, B.rail, 2); continue }
        if (i === c - 1) { put(x, 5, z, B.rail, 3); continue }
        put(x, 6, z, B.rail, 1); continue
      }
      if (kind < 2) { put(x, 5, z, B.rail, shape); cells.push([x, z]) }
      else if (kind === 2) put(x, 5, z, B.feeling_rail, shape)
      else {
        put(x, 5, z, B.driving_rail, shape | (kind === 3 ? 24 : 0))
        if (kind === 3) ch.ids[index(x, 4, z)] = B.spark_block
      }
    }
    return ch
  }
  return { chunk, a, c, cells, middle: (a + c + 1) / 2 }
}

function pair(t: ReturnType<typeof track>, delay: number) {
  const g = new Game({ id: 'w', name: 'Rails', seed: 782, building: false, updated: 1, open: true, version: 2 }, { x: t.middle, y: 5, z: t.middle })
  g.world.attach(t.chunk())
  g.creatures = wildlife(g, -2)
  g.join('a', 'Host')
  g.join('known', 'Guest'); g.leave('known')
  const line = new Pipe(delay, 0, 9), corrections: number[] = []
  const host = new Host(g, line.fromHost, { now: line.now })
  const friend = new Friend(line.fromFriend, { now: line.now, onCorrection: n => corrections.push(n) })
  line.connect(host, friend)
  friend.join('Guest')
  line.advance(1000)
  expect(friend.ready).toBe(true)
  friend.game!.world.attach(t.chunk())
  line.advance(500)
  return { g, host, friend, line, corrections }
}
const cartsIn = (g: Game) => g.creatures!.save().creatures.filter(c => c.kind === 'cart').length + [...g.people.values()].filter(p => p.ride).length

for (const [seed, cycle, delay] of [[3, 100, 80], [41, 100, 80], [2024, 100, 80], [7, 90, 80], [11, 90, 150], [13, 100, 0]]) it(`the friend gets into a cart, rides a random track and gets out with the host for 2000 random steps (seed ${seed}, every ${cycle} steps, ${delay} ms), only the rounding of the line`, () => {
  const t = track(seed)
  const { g, host, friend, line, corrections } = pair(t, delay)
  const start = (x: number, z: number) => ({ id: 0, kind: 'cart' as const, coat: 'default', baby: false, babyTicks: 0, tame: false, sitting: false, sheared: false, x: x + 0.5, y: TOP, z: z + 0.5, yaw: 0, hp: 3, breedCd: 0, eggTimer: 0 })
  g.creatures!.moor!(start(t.cells[0][0], t.cells[0][1]))
  for (let i = 0; i < 12; i++) { friend.tick(neutral()); line.advance(0); host.tick({ a: neutral() }); line.advance() }
  const rnd = random(seed + 1)
  const pick = (n: number) => Math.floor(rnd() * n)
  let rides = 0, offs = 0, was = false, riding = 0, fast = 0, span = 0
  for (let i = 0; i < 2000; i++) {
    const phase = i % cycle, p = host.person!, fp = friend.person!
    const stood = g.creatures!.save().creatures.find(b => b.kind === 'cart')
    // Between rides the cart is put back on a plain straight near the friend, not on top of him: it stays where it is put.
    if (phase === cycle - 14 && stood && !p.ride && !fp.ride) {
      const d = (c: number[]) => Math.hypot(c[0] + .5 - fp.player.x, c[1] + .5 - fp.player.z)
      const [x, z] = t.cells.filter(c => d(c) > 1.3).reduce((best, c) => d(c) < d(best) ? c : best)
      g.creatures!.take!(stood.id)
      g.creatures!.moor!({ ...start(x, z), id: stood.id })
    }
    let c: Partial<Controls> = {}
    if (phase < 3) {
      if (stood && !fp.ride) {
        const e = fp.eye(), dx = stood.x - e.x, dy = stood.y + .3 - e.y, dz = stood.z - e.z
        c = { yaw: Math.atan2(dx, -dz), pitch: Math.atan2(dy, Math.hypot(dx, dz)), place: true }
      }
    } else if (phase < 70) {
      c = { forward: rnd() < .7 ? 1 : pick(3) - 1, right: rnd() < .15 ? pick(3) - 1 : 0, yaw: rnd() < .8 ? Math.floor(phase / 12) % 4 * Math.PI / 2 : (pick(16) - 8) * .4, mine: rnd() < .03, place: rnd() < .03 }
      if (phase % 17 === 0) c.pitch = (rnd() - .5) * 2
    } else if (phase < 74) c = { sneak: true }
    friend.tick({ ...neutral(), ...c })
    line.advance(0)
    host.tick({ a: neutral() })
    line.advance()
    expect(cartsIn(g)).toBe(1)
    const now = !!p.ride
    if (now && !was) rides++
    if (!now && was) offs++
    if (now) { span = Math.max(span, Math.hypot(p.player.x - t.cells[0][0], p.player.z - t.cells[0][1])); riding++; if (Math.hypot(p.velocity.x, p.velocity.z) > .2) fast++ }
    was = now
  }
  // The friend gets out, so nothing is left rolling while only the host steps.
  for (let i = 0; i < 24; i++) { friend.tick({ ...neutral(), sneak: i < 12 }); line.advance(0); host.tick({ a: neutral() }); line.advance() }
  for (let i = 0; i < 24; i++) { host.tick(); line.advance() }
  line.advance(1200)
  const real = corrections.filter(d => d > 1e-6)
  console.log('cart proof', JSON.stringify({ seed, rides, offs, riding, fast, corrections: corrections.length, real: real.length, max: Math.max(0, ...corrections) }))
  expect(rides).toBeGreaterThan(8)
  expect(offs).toBeGreaterThan(8)
  expect(riding).toBeGreaterThan(250)
  expect(span).toBeGreaterThan(2)
  expect(real).toEqual([])
  expect([host.wrong, friend.wrong, friend.unconfirmed]).toEqual([0, 0, 0])
  expect(friend.person!.ride?.id).toBe(host.person!.ride?.id)
  expect(friend.person!.player.x).toBeCloseTo(host.person!.player.x, 4)
  expect(friend.person!.player.z).toBeCloseTo(host.person!.player.z, 4)
}, 120000)

it('sends the cart: motion, character and a cart in the scene round trip, and bad values are refused', () => {
  const t = track(5)
  const { host, friend, line, g } = pair(t, 80)
  const p = host.person!
  p.mounted({ id: 5, kind: 'cart', coat: 'default', hp: 3 }, { x: 4.5, y: TOP, z: 4.5 }, 1)
  const m = p.motion()
  const state = { kind: 'state' as const, seq: 1, ack: 1, tick: 1, time: 1, motion: m }
  expect((decode(encode(state)) as typeof state).motion.ride).toEqual({ id: 5, kind: 'cart', coat: 'default' })
  const view = { ...p.other().body, kind: 'chest_cart' as const, coat: 'default', seated: true as const }
  const scene = { kind: 'scene' as const, seq: 2, tick: 1, others: [], creatures: [view, { ...view, id: 9, kind: 'cart' as const }], sprites: [] }
  expect(decode(encode(scene))).toMatchObject({ creatures: [{ kind: 'chest_cart', seated: true }, { kind: 'cart' }] })
  for (const ride of [{ id: 5, kind: 'cart', coat: 'oak' }, { id: 5, kind: 'chest_cart', coat: 'default' }, { id: 0, kind: 'cart', coat: 'default' }, { id: 5, kind: 'cart', coat: 'default', hp: 4 }])
    expect(() => encode({ ...state, motion: { ...m, ride: ride as never } })).toThrow()
  expect(friend && g && line).toBeTruthy()
})

it('a friend opens a chest cart, takes while the host takes, and a take after it broke does nothing', () => {
  const t = track(3)
  const { g, host, friend, line, corrections } = pair(t, 80)
  const [x, z] = t.cells[0]
  g.creatures!.moor!({ id: 0, kind: 'chest_cart', coat: 'default', baby: false, babyTicks: 0, tame: false, sitting: false, sheared: false, x: x + .5, y: TOP, z: z + .5, yaw: 0, hp: 3, breedCd: 0, eggTimer: 0 })
  const h = g.creatures!.save().creatures.at(-1)!
  const places = g.creatures!.chestOf!(h.id)!.slots
  places[0] = { id: I.apple, count: 6, wear: 0 }; places[1] = { id: I.bread, count: 3, wear: 0 }
  const step = (c: Partial<Controls> = {}, n = 1) => { for (let i = 0; i < n; i++) { friend.tick({ ...neutral(), ...c }); line.advance(0); host.tick({ a: neutral() }); line.advance() } }
  step({}, 4)
  const fp = friend.person!, hp = host.person!
  Object.assign(hp.player, { x: x + .5, y: 5, z: z + 2.5 })
  const e = hp.eye(), dx = h.x - e.x, dy = h.y + .3 - e.y, dz = h.z - e.z
  step({ yaw: Math.atan2(dx, -dz), pitch: Math.atan2(dy, Math.hypot(dx, dz)), place: true })
  step({}, 12)
  expect(fp.data.bag.chest).toHaveLength(27)
  expect(fp.data.bag.cart).toBe(h.id)
  expect(fp.life.open).toBe(true)
  // Both take the same place in the same step: one gets it.
  const hostSide = g.people.get('a')!
  hostSide.life.cart(h.id, g.creatures!.chestOf!(h.id)!.slots, h)
  friend.action({ kind: 'click', index: BOX })
  line.advance(200)
  host.tick({ a: neutral() })
  hostSide.life.action({ kind: 'click', index: BOX })
  step({}, 12)
  const got = [fp.data.bag.cursor, hostSide.data.bag.cursor].filter(s => s.id === I.apple)
  expect(got).toHaveLength(1)
  expect(got[0].count).toBe(6)
  expect(places[0].id).toBe(0)
  // It breaks while the friend's window is open; the friend's late take finds nothing.
  for (let i = 0; i < 3; i++) { g.creatures!.hit(h.id, 1, { x: 0, y: 5, z: 0 }); step({}, 12) }
  expect(g.creatures!.save().creatures.some(c => c.kind === 'chest_cart')).toBe(false)
  expect(fp.life.open).toBe(false)
  const bread = g.entities.all.filter(en => en.s.id === I.bread).reduce((n, en) => n + en.s.count, 0)
  expect(bread).toBe(3)
  friend.action({ kind: 'shift', index: BOX + 1 })
  step({}, 12)
  expect(g.entities.all.filter(en => en.s.id === I.bread).reduce((n, en) => n + en.s.count, 0)).toBe(3)
  expect(fp.data.bag.pack.some(s => s.id === I.bread)).toBe(false)
  expect(corrections.length).toBeLessThan(3)
})

/** A loop of powered rails: a cart set on it runs up to speed by itself. */
function loop() {
  const a = 3, c = 9
  const chunk = () => {
    const ch = new Chunk(0, 0)
    ch.ids.fill(B.stone, 0, 256 * 4)
    ch.ids.fill(B.grass, 256 * 4, 256 * 5)
    const put = (x: number, z: number, id: number, meta: number) => { ch.ids[index(x, 5, z)] = id; ch.meta[index(x, 5, z)] = meta }
    put(a, a, B.rail, 6); put(c, a, B.rail, 7); put(c, c, B.rail, 8); put(a, c, B.rail, 9)
    for (let i = a + 1; i < c; i++) for (const [x, z, shape] of [[i, a, 1], [i, c, 1], [a, i, 0], [c, i, 0]] as const) {
      put(x, z, B.driving_rail, shape | 24)
      ch.ids[index(x, 4, z)] = B.spark_block
    }
    return ch
  }
  return { chunk, middle: 6 }
}

it('a friend gets into a cart rolling at .3 a step: one smoothed snap at most, then the two sides agree and ride on without a correction', () => {
  const t = loop() as ReturnType<typeof track>
  for (const delay of [0, 80, 150]) {
    const { g, host, friend, line, corrections } = pair(t, delay)
    g.creatures!.moor!({ id: 0, kind: 'cart', coat: 'default', baby: false, babyTicks: 0, tame: false, sitting: false, sheared: false, x: 5.5, y: TOP, z: 3.5, yaw: 0, hp: 3, breedCd: 0, eggTimer: 0 })
    const step = (c: Partial<Controls> = {}) => { friend.tick({ ...neutral(), ...c }); line.advance(0); host.tick({ a: neutral() }); line.advance() }
    const at = () => g.creatures!.save().creatures.find(c => c.kind === 'cart')
    for (const w of [g.world, friend.game!.world]) for (const [x, z] of [[4, 3], [4, 9], [3, 4], [9, 4]]) w.set(x, 4, z, B.spark_block)
    for (let i = 0; i < 6; i++) step()
    g.creatures!.hit(at()!.id, 1, { x: 5, y: 5, z: 3 }, false)
    const fp = friend.person!, hp = host.person!
    let speed = 0, seen = false, last = at()!
    // Stand in the middle, look at the cart as the friend's scene shows it, press use once it is up to speed, until the host seats him.
    for (let i = 0; i < 400 && !hp.ride; i++) {
      const c = at() ?? last, e = fp.eye(), dx = c.x - e.x, dy = c.y + .3 - e.y, dz = c.z - e.z
      speed = Math.hypot(c.x - last.x, c.z - last.z); last = c
      if (speed > .3) seen = true
      step({ yaw: Math.atan2(dx, -dz), pitch: Math.atan2(dy, Math.hypot(dx, dz)), place: seen && !fp.ride && Math.hypot(dx, dz) < 3.5 })
    }
    expect(seen).toBe(true)
    for (let i = 0; i < 20; i++) step()
    // Compare the same step after the host has played every input in flight.
    line.advance(1200)
    for (let i = 0; i < 12 && friend.unconfirmed; i++) { host.tick(); line.advance(1200) }
    expect(friend.unconfirmed).toBe(0)
    expect(fp.ride?.id).toBe(hp.ride?.id)
    expect(fp.player.x).toBeCloseTo(hp.player.x, 4)
    expect(fp.player.z).toBeCloseTo(hp.player.z, 4)
    console.log('rolling board', delay, !!hp.ride, JSON.stringify(corrections.map(d => +d.toFixed(3))))
    // Getting in arrives with the host's answer: one jump into the seat, no rubber band of failed tries.
    expect(corrections.filter(d => d > 1e-6).length).toBeLessThanOrEqual(1)
    const before = corrections.length
    // Riding on round the powered loop: not one correction more.
    if (hp.ride) for (let i = 0; i < 200; i++) step({ forward: i % 50 < 20 ? 1 : 0 })
    for (let i = 0; i < 12; i++) { host.tick(); line.advance() }
    line.advance(1200)
    expect(corrections.slice(before).filter(d => d > 1e-6)).toEqual([])
    expect(fp.player.x).toBeCloseTo(hp.player.x, 4)
    expect([host.wrong, friend.wrong, friend.unconfirmed]).toEqual([0, 0, 0])
    if (delay === 0) expect(hp.ride?.kind).toBe('cart')
  }
})

it('bag regression: an impossible cart reference becomes an ordinary bag', () => {
  const { host } = pair(track(5), 80)
  const { data, state } = host.person!
  const msg = { seq: 1, kind: 'bagState' as const, bag: { ...data.bag, cart: 0 }, open: true, slots: state.slots, counts: state.counts }
  expect((decode(encode(msg)) as typeof msg).bag.cart).toBeUndefined()
})

it('losing the connection while riding leaves one free cart', () => {
  const { g, line, host } = pair(track(5), 80)
  const p = host.person!
  p.mounted({ id: 42, kind: 'cart', coat: 'default', hp: 3 }, { x: 4.5, y: TOP, z: 4.5 }, 1)
  line.cut()
  expect(cartsIn(g)).toBe(1)
  expect(g.creatures!.save().creatures.filter(c => c.id === 42)).toHaveLength(1)
  expect(g.characters.guest.ride).toBeUndefined()
})
