import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { Game, neutral, type Controls } from '../game'
import { Chunk, index } from '../core/chunk'
import { random } from '../core/noise'
import { B } from '../core/blocks'
import { wildlife } from '../wildlife'
import { Host } from './host'
import { Friend } from './friend'
import { Pipe } from './pipe'
import { decode, encode } from './wire'

beforeEach(() => { vi.spyOn(Math, 'random').mockImplementation(random(31)) })
afterEach(() => { vi.restoreAllMocks() })

/** Land at y 5, a lake x 4..15, z 3..9 three deep. */
function lake() {
  const c = new Chunk(0, 0)
  c.ids.fill(B.stone, 0, 256 * 5)
  for (let y = 2; y <= 4; y++) for (let z = 3; z <= 9; z++) for (let x = 4; x <= 15; x++) c.ids[index(x, y, z)] = B.water
  return c
}
function pair(delay = 80) {
  const g = new Game({ id: 'w', name: 'Lake', seed: 782, building: false, updated: 1, open: true, version: 2 }, { x: 8.5, y: 5, z: 11.5 })
  g.world.attach(lake())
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
  friend.game!.world.attach(lake())
  line.advance(500)
  return { g, host, friend, line, corrections }
}
const boatsIn = (g: Game) => g.creatures!.save().creatures.filter(c => c.kind === 'boat').length + [...g.people.values()].filter(p => p.ride).length

for (const [seed, cycle, delay] of [[3, 90, 80], [41, 90, 80], [2024, 90, 80], [7, 75, 80], [11, 75, 150], [13, 90, 0]]) it(`the friend mounts, rides and dismounts with the host for 2000 random steps (seed ${seed}, every ${cycle} steps, ${delay} ms), only the rounding of the line`, () => {
  const { g, host, friend, line, corrections } = pair(delay)
  g.creatures!.moor!({ id: 0, kind: 'boat', coat: 'birch', baby: false, babyTicks: 0, tame: false, sitting: false, sheared: false, x: 8.5, y: 4.75, z: 8.5, yaw: 0, hp: 4, breedCd: 0, eggTimer: 0 })
  // The friend has not seen the boat until the first scene arrives.
  for (let i = 0; i < 12; i++) { friend.tick(neutral()); line.advance(0); host.tick({ a: neutral() }); line.advance() }
  const rnd = random(seed)
  const pick = (n: number) => Math.floor(rnd() * n)
  let rides = 0, offs = 0, was = false, riding = 0, now = false
  for (let i = 0; i < 2000; i++) {
    const phase = i % cycle, p = host.person!, fp = friend.person!
    let c: Partial<Controls> = {}
    if (phase < 3) {
      // Look at the boat and press use: the boat is in the list, or already under the friend.
      const boat = g.creatures!.save().creatures.find(b => b.kind === 'boat')
      if (boat && !fp.ride) {
        const e = fp.eye(), dx = boat.x - e.x, dy = boat.y + .3 - e.y, dz = boat.z - e.z
        c = { yaw: Math.atan2(dx, -dz), pitch: Math.atan2(dy, Math.hypot(dx, dz)), place: true }
      }
    } else if (phase < 60) {
      c = { forward: pick(3) - 1, right: pick(3) - 1, yaw: (pick(16) - 8) * .4, jump: rnd() < .05, mine: rnd() < .05, place: rnd() < .03 }
      if (phase % 17 === 0) c.pitch = (rnd() - .5) * 2
    } else if (phase < 64) c = { sneak: true }
    else if (phase < cycle - 12) c = {}
    friend.tick({ ...neutral(), ...c })
    line.advance(0)
    host.tick({ a: neutral() })
    line.advance()
    expect(boatsIn(g)).toBe(1)
    now = !!p.ride
    if (now && !was) rides++
    if (!now && was) offs++
    if (now) riding++
    was = now
  }
  for (let i = 0; i < 24; i++) { host.tick(); line.advance() }
  line.advance(1200)
  // Walking has the same: positions go over the line rounded to 1e-7, so a replay differs by about that much.
  const real = corrections.filter(d => d > 1e-6)
  console.log('ride proof', JSON.stringify({ seed, rides, offs, riding, corrections: corrections.length, real: real.length, max: Math.max(0, ...corrections) }))
  expect(rides).toBeGreaterThan(8)
  expect(offs).toBeGreaterThan(8)
  expect(riding).toBeGreaterThan(200)
  expect(real).toEqual([])
  expect([host.wrong, friend.wrong, friend.unconfirmed]).toEqual([0, 0, 0])
  expect(friend.person!.ride?.id).toBe(host.person!.ride?.id)
  expect(friend.person!.player.x).toBeCloseTo(host.person!.player.x, 4)
  expect(friend.person!.player.z).toBeCloseTo(host.person!.player.z, 4)
}, 60000)

it('shows the friend its own boat once and the host boat of the friend seated', () => {
  const { g, host, friend, line } = pair()
  g.creatures!.moor!({ id: 0, kind: 'boat', coat: 'spruce', baby: false, babyTicks: 0, tame: false, sitting: false, sheared: false, x: 8.5, y: 4.75, z: 8.5, yaw: 0, hp: 4, breedCd: 0, eggTimer: 0 })
  for (let i = 0; i < 6; i++) { friend.tick(neutral()); line.advance(0); host.tick({ a: neutral() }); line.advance() }
  const e = friend.person!.eye(), dx = 0, dy = 5.3 - e.y, dz = 8.5 - e.z
  for (let i = 0; i < 4; i++) {
    friend.tick({ ...neutral(), yaw: Math.atan2(dx, -dz), pitch: Math.atan2(dy, Math.hypot(dx, dz)), place: true })
    line.advance(0); host.tick({ a: neutral() }); line.advance()
  }
  for (let i = 0; i < 10; i++) { friend.tick(neutral()); line.advance(0); host.tick({ a: neutral() }); line.advance() }
  expect(host.person!.ride).toBeDefined()
  expect(friend.person!.ride?.id).toBe(host.person!.ride!.id)
  // The friend's own view draws its boat once, from its own state.
  expect(friend.view().creatures!.filter(c => c.kind === 'boat')).toHaveLength(1)
  // The host sees the boat under the friend, and the friend's body seated.
  const hv = g.view('a')
  expect(hv.creatures!.filter(c => c.kind === 'boat')).toHaveLength(1)
  expect(hv.others[0].body.seated).toBe(true)
  // The friend cannot sit on what the host rides: the host takes the boat, the friend gets off first.
  expect(friend.person!.ride).toBeDefined()
})

it('sends the riding state: motion, start character and a seated body round trip, and bad values are refused', () => {
  const { host, friend, line, g } = pair()
  g.creatures!.moor!({ id: 0, kind: 'boat', coat: 'oak', baby: false, babyTicks: 0, tame: false, sitting: false, sheared: false, x: 8.5, y: 4.75, z: 8.5, yaw: 0, hp: 4, breedCd: 0, eggTimer: 0 })
  const p = host.person!
  p.mounted({ id: 5, kind: 'boat', coat: 'birch', hp: 3 }, { x: 8.5, y: 4.75, z: 8.5 }, 1)
  const m = p.motion()
  const state = { kind: 'state' as const, seq: 1, ack: 1, tick: 1, time: 1, motion: m }
  expect((decode(encode(state)) as typeof state).motion.ride).toEqual({ id: 5, kind: 'boat', coat: 'birch' })
  const body = { ...p.other().body, seated: true as const, saddle: true as const }
  const scene = { kind: 'scene' as const, seq: 2, tick: 1, others: [], creatures: [{ ...body, kind: 'boat' as const, coat: 'birch' }], sprites: [] }
  expect(decode(encode(scene))).toMatchObject({ creatures: [{ seated: true, saddle: true }] })
  for (const ride of [{ id: 0, kind: 'boat', coat: 'oak' }, { id: 5, kind: 'cow', coat: 'default' }, { id: 5, kind: 'boat', coat: 'pink' }, { id: 2e9, kind: 'boat', coat: 'oak' }])
    expect(() => encode({ ...state, motion: { ...m, ride: ride as never } })).toThrow()
  expect(line && friend).toBeTruthy()
})

it('does not let the friend sit on a boat the host rides, and draws it under the host seated', () => {
  const { g, host, friend, line, corrections } = pair()
  g.creatures!.moor!({ id: 0, kind: 'boat', coat: 'oak', baby: false, babyTicks: 0, tame: false, sitting: false, sheared: false, x: 8.5, y: 4.75, z: 8.5, yaw: 0, hp: 4, breedCd: 0, eggTimer: 0 })
  const boat = g.creatures!.save().creatures[0]
  const a = g.people.get('a')!
  g.creatures!.take!(boat.id)
  a.mounted({ id: boat.id, kind: 'boat', coat: 'oak', hp: 4 }, { x: 8.5, y: 4.75, z: 8.5 }, 0)
  for (let i = 0; i < 8; i++) { friend.tick(neutral()); line.advance(0); host.tick({ a: neutral() }); line.advance() }
  const e = friend.person!.eye()
  for (let i = 0; i < 30; i++) {
    friend.tick({ ...neutral(), yaw: Math.atan2(8.5 - e.x, -(8.5 - e.z)), pitch: Math.atan2(5.3 - e.y, 3), place: true })
    line.advance(0); host.tick({ a: neutral() }); line.advance()
  }
  expect(host.person!.ride).toBeUndefined()
  expect(g.people.get('a')!.ride?.id).toBe(boat.id)
  expect(friend.person!.ride).toBeUndefined()
  expect(boatsIn(g)).toBe(1)
  expect(corrections.filter(d => d > 1e-6)).toEqual([])
  const seen = friend.view()
  expect(seen.creatures!.filter(c => c.kind === 'boat')).toHaveLength(1)
  expect(seen.others[0].body).toMatchObject({ seated: true })
})

/** A horse standing on the land beside the lake, for as long as it is left alone. */
const horseAt = (x: number, z: number, tame: boolean, stay = 5000) => ({ id: 0, kind: 'horse' as const, coat: 'dapple', baby: false, babyTicks: 0, tame, sitting: false, sheared: false,
  x, y: 5, z, yaw: 0, hp: 20, breedCd: 0, eggTimer: 0, horse: { spd: 104, jmp: 31, max: 22, temper: tame ? 100 : 0, saddle: tame, stay } })
const horsesIn = (g: Game) => g.creatures!.save().creatures.filter(c => c.kind === 'horse').length + [...g.people.values()].filter(p => p.ride).length

for (const [tame, seed, cycle, delay] of [[true, 12, 100, 80], [true, 29, 100, 150], [false, 8, 130, 80], [false, 57, 130, 150], [false, 3, 130, 0]] as const)
  it(`the friend mounts, rides, is ${tame ? 'carried and set down' : 'thrown by the untamed horse'} and mounts again with the host for 2000 random steps (seed ${seed}, ${delay} ms), only the rounding of the line`, () => {
    const { g, host, friend, line, corrections } = pair(delay)
    g.creatures!.moor!(horseAt(8.5, 14.5, tame))
    for (let i = 0; i < 12; i++) { friend.tick(neutral()); line.advance(0); host.tick({ a: neutral() }); line.advance() }
    const rnd = random(seed)
    const pick = (n: number) => Math.floor(rnd() * n)
    let rides = 0, offs = 0, thrown = 0, was = false, riding = 0, moved = 0, jumps = 0
    for (let i = 0; i < 2000; i++) {
      const phase = i % cycle, p = host.person!, fp = friend.person!
      const stood = g.creatures!.save().creatures.find(b => b.kind === 'horse')
      let c: Partial<Controls> = {}
      // Between rides the horse is put back as it was: nobody rides it, so nothing is lost.
      if (phase === cycle - 14 && stood && !p.ride && !fp.ride) {
        g.creatures!.take!(stood.id)
        g.creatures!.moor!({ ...stood, tame, x: 8.5, y: 5, z: 14.5, hp: 20, horse: { ...stood.horse!, temper: tame ? 100 : 0, saddle: tame, stay: 5000 } })
      }
      if (phase < 40) {
        if (stood && !fp.ride) {
          const e = fp.eye(), dx = stood.x - e.x, dy = stood.y + 1 - e.y, dz = stood.z - e.z
          const near = Math.hypot(dx, dz) < 2.4
          c = { yaw: Math.atan2(dx, -dz), pitch: near ? Math.atan2(dy, Math.hypot(dx, dz)) : 0, forward: near ? 0 : 1, place: near }
        }
      } else if (phase < 80) {
        c = { forward: pick(3) - 1, right: pick(3) - 1, yaw: (pick(16) - 8) * .4, jump: rnd() < .12, place: rnd() < .03 }
        if (phase % 17 === 0) c.pitch = (rnd() - .5) * 2
        // On foot, keep off the lake: walking in water has its own rounding, and is the walking test's to prove.
        if (!fp.ride && fp.player.z < 11) c = { forward: 1, yaw: Math.PI }
      } else if (phase < 84) c = { sneak: true }
      friend.tick({ ...neutral(), ...c })
      line.advance(0)
      host.tick({ a: neutral() })
      line.advance()
      expect(horsesIn(g)).toBe(1)
      const now = !!p.ride
      if (now && !was) rides++
      if (!now && was) { offs++; if (!c.sneak) thrown++ }
      if (now) { riding++; if (fp.ride?.horse?.charge) jumps++; if (Math.hypot(p.player.x - 8.5, p.player.z - 14.5) > 3) moved++ }
      was = now
    }
    for (let i = 0; i < 24; i++) { host.tick(); line.advance() }
    line.advance(1200)
    const real = corrections.filter(d => d > 1e-6)
    console.log('horse proof', JSON.stringify({ tame, seed, rides, offs, thrown, riding, moved, jumps, corrections: corrections.length, real: real.length, max: Math.max(0, ...corrections) }))
    expect(rides).toBeGreaterThan(8)
    expect(offs).toBeGreaterThan(8)
    if (tame) { expect(riding).toBeGreaterThan(300); expect(moved).toBeGreaterThan(50); expect(jumps).toBeGreaterThan(5) }
    else { expect(thrown).toBeGreaterThan(8) }
    expect(real).toEqual([])
    expect([host.wrong, friend.wrong, friend.unconfirmed]).toEqual([0, 0, 0])
    expect(friend.person!.ride?.id).toBe(host.person!.ride?.id)
    expect(friend.person!.ride?.horse).toEqual(host.person!.ride?.horse)
    expect(friend.person!.player.x).toBeCloseTo(host.person!.player.x, 4)
    expect(friend.person!.player.z).toBeCloseTo(host.person!.player.z, 4)
  }, 120000)

it('sends the riding state of a horse: motion, character and what a rider needs to know of the horse in the scene, and bad values are refused', () => {
  const { host, line, g } = pair()
  g.creatures!.moor!(horseAt(8.5, 14.5, true))
  const p = host.person!
  const ride = { id: 5, kind: 'horse' as const, coat: 'dun', hp: 17, horse: { spd: 95, jmp: 25, max: 18, temper: 40, tame: true, saddle: true, charge: 3, rode: 7 } }
  p.mounted(ride, { x: 8.5, y: 5, z: 14.5 }, 1)
  const m = p.motion()
  const state = { kind: 'state' as const, seq: 1, ack: 1, tick: 1, time: 1, motion: m }
  expect((decode(encode(state)) as typeof state).motion.ride).toEqual(ride)
  for (const bad of [{ ...ride, hp: undefined }, { ...ride, horse: undefined }, { ...ride, horse: { ...ride.horse, spd: 60 } }, { ...ride, horse: { ...ride.horse, charge: 99 } },
    { ...ride, kind: 'boat', coat: 'oak' }, { ...ride, hp: 19 }, { ...ride, hp: 0 }, { ...ride, hp: 99 }])
    expect(() => encode({ ...state, motion: { ...m, ride: bad as never } })).toThrow()
  const view = { ...p.other().body, kind: 'horse' as const, coat: 'dun', saddle: true as const, horse: { spd: 95, jmp: 25, max: 18, temper: 40, hp: 17 } }
  const scene = { kind: 'scene' as const, seq: 2, tick: 1, others: [], creatures: [view], sprites: [] }
  expect(decode(encode(scene))).toMatchObject({ creatures: [{ saddle: true, horse: view.horse }] })
  expect(() => encode({ ...scene, creatures: [{ ...view, horse: { ...view.horse, hp: 19 } }] })).toThrow()
  expect(() => encode({ ...scene, creatures: [{ ...view, kind: 'boat' as const, coat: 'oak' }] })).toThrow()
  expect(() => encode({ ...scene, creatures: [{ ...view, horse: { ...view.horse, spd: 5 } }] })).toThrow()
  expect(line).toBeTruthy()
})
