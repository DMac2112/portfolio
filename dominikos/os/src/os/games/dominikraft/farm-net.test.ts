import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { Game, neutral, type Controls } from './game'
import { Chunk, index } from './core/chunk'
import { random } from './core/noise'
import { B, kindMeta } from './core/blocks'
import { CROPS } from './core/families'
import { I, stack } from './core/items'
import { Host } from './net/host'
import { Friend } from './net/friend'
import { Pipe } from './net/pipe'

beforeEach(() => {
  vi.spyOn(Math, 'random').mockImplementation(random(31))
  vi.spyOn(Date, 'now').mockReturnValue(1700000000000)
})
afterEach(() => { vi.restoreAllMocks() })

const SEEDS = [I.carrot, I.potato, I.beetroot_seeds, I.pumpkin_seeds, I.melon_seeds]
const same = (a: Chunk, b: Chunk) => Buffer.from(a.ids).equals(b.ids) && Buffer.from(a.meta).equals(b.meta)

function field() {
  const c = new Chunk(0, 0)
  c.ids.fill(B.stone, 0, 256 * 4)
  for (let z = 0; z < 16; z++) for (let x = 0; x < 16; x++) { c.ids[index(x, 4, z)] = B.farmland; c.meta[index(x, 4, z)] = 7 }
  return c
}
function pair(make: () => Chunk, y: number, building: boolean) {
  const g = new Game({ id: '', name: 'test', seed: 782, building, updated: 1700000000000 }, { x: 8.5, y, z: 8.5 })
  g.world.attach(make())
  g.join('a', 'Host')
  g.join('known', 'Guest'); g.leave('known')
  const line = new Pipe(80, 0, 9), corrections: number[] = []
  const host = new Host(g, line.fromHost, { now: line.now })
  const friend = new Friend(line.fromFriend, { now: line.now, onCorrection: n => corrections.push(n) })
  line.connect(host, friend)
  friend.join('Guest')
  line.advance(1000)
  friend.game!.world.attach(make())
  line.advance(500)
  const step = (c: Partial<Controls>) => {
    friend.tick({ ...neutral(), ...c })
    line.advance(0)
    host.tick({ a: neutral() })
    line.advance()
  }
  const settle = () => { for (let i = 0; i < 24; i++) { host.tick(); line.advance() } line.advance(1200) }
  return { g, line, host, friend, corrections, step, settle }
}

describe('the friend and the farm', () => {
  for (let k = 0; k < CROPS.length; k++) it(`plants ${CROPS[k]} on farmland with no correction and sees it`, () => {
    const { g, friend, corrections, step, settle } = pair(field, 4.9375, true)
    step({ equip: SEEDS[k], pitch: -1.5, place: true })
    // Predicted at once on the friend's side, then confirmed by the host.
    expect(friend.game!.world.get(8, 5, 8)).toBe(B.crops)
    settle()
    for (const w of [g.world, friend.game!.world]) {
      expect(w.get(8, 5, 8)).toBe(B.crops)
      expect(w.meta(8, 5, 8)).toBe(kindMeta(k))
    }
    expect(corrections.length).toBe(0)
    expect([friend.wrong, friend.unconfirmed]).toEqual([0, 0])
    expect(same(g.world.chunks.get('0,0')!, friend.game!.world.chunks.get('0,0')!)).toBe(true)
  })
  it('does not plant on dirt, and the host agrees', () => {
    const { g, friend, corrections, step, settle } = pair(() => { const c = field(); c.ids[index(8, 4, 8)] = B.dirt; return c }, 5, true)
    step({ equip: SEEDS[0], pitch: -1.5, place: true })
    settle()
    expect([g.world.get(8, 5, 8), friend.game!.world.get(8, 5, 8)]).toEqual([0, 0])
    expect(corrections.length).toBe(0)
  })
  it('shows every stage of growth the host sends', () => {
    const { g, friend, corrections, settle } = pair(field, 4.9375, true)
    for (let k = 0; k < CROPS.length; k++) g.world.set(2 + k * 2, 5, 3, B.crops, kindMeta(k))
    settle()
    // The host may grow a crop on its own between our changes; the friend must show whatever the host holds.
    for (let stage = 1; stage < 8; stage++) {
      for (let k = 0; k < CROPS.length; k++) g.world.set(2 + k * 2, 5, 3, B.crops, kindMeta(k, stage))
      settle()
      for (let k = 0; k < CROPS.length; k++) expect(friend.game!.world.meta(2 + k * 2, 5, 3)).toBe(g.world.meta(2 + k * 2, 5, 3))
    }
    expect(corrections.length).toBe(0)
  })
  it('shows cake slices going down as the host eats them', () => {
    const { g, friend, settle } = pair(field, 4.9375, false)
    g.world.set(3, 5, 3, B.cake, 0)
    for (let m = 1; m <= 6; m++) { g.world.set(3, 5, 3, B.cake, m); settle(); expect(friend.game!.world.meta(3, 5, 3)).toBe(m) }
    g.world.set(3, 5, 3, 0); settle()
    expect(friend.game!.world.get(3, 5, 3)).toBe(0)
  })
  it('walks off a tower onto hay with no correction and takes a fifth of the fall damage', () => {
    const hurt = (landing: number) => {
      const make = () => {
        const c = field()
        for (let x = 10; x < 16; x++) for (let z = 6; z < 11; z++) c.ids[index(x, 4, z)] = landing
        for (let x = 6; x <= 8; x++) for (let y = 5; y < 16; y++) c.ids[index(x, y, 8)] = B.stone
        return c
      }
      const { g, host, friend, corrections, step, settle } = pair(make, 16, false)
      for (let i = 0; i < 5; i++) step({ yaw: Math.PI / 2 })
      let low = 20
      for (let i = 0; i < 80; i++) { step({ yaw: Math.PI / 2, forward: 1 }); low = Math.min(low, host.person!.data.body.health) }
      settle()
      // Free fall leaves float dust of about 1e-7 between replays; nothing the eye could see.
      expect(corrections.filter(d => d > 1e-4)).toEqual([])
      expect(host.person!.player.y).toBe(5)
      expect(same(g.world.chunks.get('0,0')!, friend.game!.world.chunks.get('0,0')!)).toBe(true)
      return 20 - low
    }
    const stone = hurt(B.stone), hay = hurt(B.hay)
    expect(stone).toBeGreaterThan(0)
    expect(hay).toBeCloseTo(stone * .2, 5)
  })
})

describe('cake eaten by two people in one step', () => {
  function table(meta: number) {
    const g = new Game({ id: '', name: 'cake', seed: 5, building: false, updated: 0 }, { x: 6.5, y: 5, z: 8.5 })
    const c = new Chunk(0, 0)
    c.ids.fill(B.stone, 0, 256 * 5)
    g.world.attach(c)
    const a = g.join('a', 'A'), b = g.join('b', 'B')
    for (const [p, x] of [[a, 6.5], [b, 5.5]] as const) {
      p.player.x = x; p.player.y = 5; p.player.z = 8.5
      p.data.body.food = 6; p.data.body.saturation = 0
      p.data.bag.pack[p.state.selected] = stack(0)
    }
    g.world.set(8, 5, 8, B.cake, meta)
    // Both stand west of the cake and aim at its far east edge, which is there until the last slice.
    const eat = (x: number) => ({ ...neutral(), place: true, yaw: Math.PI / 2, pitch: -Math.atan2(6.62 - 5.25, 8.88 - x) })
    return { g, a, b, run: () => g.tick({ a: eat(6.5), b: eat(5.5) }) }
  }
  it('both eat, and the cake loses two slices', () => {
    const { g, a, b, run } = table(2)
    run()
    expect(g.world.get(8, 5, 8)).toBe(B.cake)
    expect(g.world.meta(8, 5, 8)).toBe(4)
    expect([a.data.body.food, b.data.body.food]).toEqual([8, 8])
  })
  it('the sixth and seventh slice go to two people and the cake is gone', () => {
    const { g, a, b, run } = table(5)
    run()
    expect(g.world.get(8, 5, 8)).toBe(0)
    expect([a.data.body.food, b.data.body.food]).toEqual([8, 8])
    run()
    expect(g.world.get(8, 5, 8)).toBe(0)
  })
  it('the last slice feeds only one of them, and a removed cake is never eaten twice', () => {
    const { g, a, b, run } = table(6)
    run()
    expect(g.world.get(8, 5, 8)).toBe(0)
    expect(a.data.body.food + b.data.body.food).toBe(6 + 8)
    for (let i = 0; i < 6; i++) run()
    expect(g.world.get(8, 5, 8)).toBe(0)
    expect(a.data.body.food + b.data.body.food).toBe(6 + 8)
  })
})
