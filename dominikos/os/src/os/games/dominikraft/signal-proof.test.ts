import { describe, expect, it, vi } from 'vitest'
import * as signal from './core/signal'
import { B } from './core/blocks'
import { random } from './core/noise'
import { World } from './core/world'
import { Reference, flat, quiet, run, scheduledCells, type Box } from './signal-proof.test-helper'

const { SIGNAL_STEP, held, repeaterFace, torchSide } = signal

// ---- 1. random contraptions against the slow reference ----
const AREA: Box = { x0: 2, x1: 13, z0: 2, z1: 13, y0: 4, y1: 7 }

function build(seed: number) {
  const rnd = random(seed), w = flat()
  const pick = <T,>(xs: T[]) => xs[Math.floor(rnd() * xs.length)]
  const layers = 2 + Math.floor(rnd() * 2)
  const density = .35 + rnd() * .5
  for (let y = 4; y < 4 + layers; y++) for (let z = 2; z <= 13; z++) for (let x = 2; x <= 13; x++) {
    if (rnd() > density) continue
    const r = rnd()
    if (r < .42) w.set(x, y, z, B.spark_dust)
    else if (r < .66) w.set(x, y, z, B.stone)
    else if (r < .72) w.set(x, y, z, B.spark_block)
    else if (r < .80) w.set(x, y, z, B.spark_lamp)
    else if (r < .84) w.set(x, y, z, B.iron_trapdoor, Math.floor(rnd() * 8) & 7)
    else if (r < .88 && y < 4 + layers - 1 && !w.get(x, y + 1, z)) { w.set(x, y, z, B.oak_door, 0); w.set(x, y + 1, z, B.oak_door, 4) }
    else w.set(x, y, z, B.lever, pick([0, 1, 2, 3, 4, 5]) | (rnd() < .5 ? 8 : 0))
  }
  // Take away what cannot stay (dust on glass, levers on air), until it all can.
  for (let again = true; again;) {
    again = false
    for (let y = 4; y < 8; y++) for (let z = 2; z <= 13; z++) for (let x = 2; x <= 13; x++) {
      const id = w.get(x, y, z)
      if ((id === B.lever || id === B.spark_dust) && !held(w, x, y, z, id, w.meta(x, y, z))) { w.set(x, y, z, 0); again = true }
      if (id === B.oak_door && w.meta(x, y, z) === 0 && w.get(x, y + 1, z) !== B.oak_door) { w.set(x, y, z, 0); again = true }
    }
  }
  const levers: number[][] = []
  for (let y = 4; y < 8; y++) for (let z = 2; z <= 13; z++) for (let x = 2; x <= 13; x++) if (w.get(x, y, z) === B.lever) levers.push([x, y, z])
  return { w, rnd, levers }
}

describe('quick rule against the slow reference', () => {
  it('200 random contraptions, 100 lever switchings each, always agree', () => {
    let switched = 0, lit = 0, strong = 0
    for (let seed = 1; seed <= 200; seed++) {
      const { w, rnd, levers } = build(seed * 7919)
      const ref = new Reference(w, AREA)
      const check = (what: string) => {
        expect(quiet(w, AREA), `seed ${seed} ${what}: never quiet`).toBeGreaterThan(0)
        ref.settle()
        const bad = ref.compare()
        if (bad) throw new Error(`seed ${seed} ${what}: ${bad}`)
      }
      check('start')
      for (let s = 0; s < 100 && levers.length; s++) {
        const [x, y, z] = levers[Math.floor(rnd() * levers.length)]
        // Flipping (or setting) one lever, and every so often a second one at once.
        w.set(x, y, z, B.lever, w.meta(x, y, z) ^ 8)
        if (rnd() < .2) { const [a, b, c] = levers[Math.floor(rnd() * levers.length)]; w.set(a, b, c, B.lever, w.meta(a, b, c) ^ 8) }
        switched++
        check(`switch ${s}`)
      }
      for (const v of ref.dust.values()) { if (v) lit++; if (v > 8) strong++ }
    }
    // The contraptions must actually do something.
    expect(switched).toBeGreaterThan(15000)
    expect(lit).toBeGreaterThan(2000)
    expect(strong).toBeGreaterThan(200)
  }, 120000)
})

// ---- 2. clocks and loops ----
const FACE = (d: number) => [0, 1, 2, 3].find(m => repeaterFace(m) === d)!
const HANG = (d: number) => [1, 2, 3, 4].find(m => torchSide(m) === d)!

/** A stone block with a torch on its east side, dust round to a straight line into the block's south side. */
function torchClock(w: World, x = 4, z = 4) {
  w.set(x, 4, z, B.stone)
  w.set(x + 1, 4, z, B.spark_torch, HANG(0))
  for (const [a, b] of [[x + 2, z], [x + 2, z + 1], [x + 2, z + 2], [x + 1, z + 2], [x, z + 2], [x, z + 1]]) w.set(a, 4, b, B.spark_dust)
  return { torch: [x + 1, 4, z] as const }
}
/** Dust that climbs on top of the block, so the loop runs around and over it. */
function loopOverBlock(w: World, x = 4, z = 4) {
  w.set(x, 4, z, B.stone)
  w.set(x + 1, 4, z, B.spark_torch, HANG(0))
  w.set(x + 1, 4, z + 1, B.spark_dust)
  w.set(x, 4, z + 1, B.spark_dust)
  w.set(x, 5, z, B.spark_dust)
  return { torch: [x + 1, 4, z] as const }
}
/** Repeater facing north into a stone block, torch on the block's east, dust from the torch back to the repeater. */
function repeaterClock(w: World, x: number, z: number, delay = 0) {
  w.set(x, 4, z - 1, B.stone)
  w.set(x, 4, z, B.repeater, FACE(4) | delay << 2)
  w.set(x + 1, 4, z - 1, B.spark_torch, HANG(0))
  w.set(x + 1, 4, z, B.spark_dust)
  w.set(x + 1, 4, z + 1, B.spark_dust)
  w.set(x, 4, z + 1, B.spark_dust)
  return { torch: [x + 1, 4, z - 1] as const, repeater: [x, 4, z] as const }
}
/** Two repeaters round a loop of dust, with a torch inverter in it so it cannot settle. */
function ringClock(w: World) {
  w.set(0, 4, 0, B.repeater, FACE(1))
  w.set(1, 4, 0, B.spark_dust); w.set(2, 4, 0, B.spark_dust)
  w.set(3, 4, 0, B.repeater, FACE(1) | 1 << 2)
  w.set(4, 4, 0, B.stone)
  w.set(4, 4, 1, B.spark_torch, HANG(4))
  for (const [x, z] of [[4, 2], [3, 2], [2, 2], [1, 2], [0, 2], [-1, 2], [-1, 1], [-1, 0]]) w.set(x, 4, z, B.spark_dust)
  return { torch: [4, 4, 1] as const }
}
/** Two repeaters in a loop with no inverter: a latch that a lever kicks and that then holds. */
function latchLoop(w: World) {
  w.set(0, 4, 0, B.repeater, FACE(1))
  w.set(1, 4, 0, B.spark_dust)
  w.set(2, 4, 0, B.repeater, FACE(1))
  w.set(3, 4, 0, B.spark_dust); w.set(3, 4, 1, B.spark_dust); w.set(3, 4, 2, B.spark_dust)
  for (let x = 2; x >= -1; x--) w.set(x, 4, 2, B.spark_dust)
  w.set(-1, 4, 1, B.spark_dust); w.set(-1, 4, 0, B.spark_dust)
  w.set(-1, 4, -1, B.spark_dust)
  w.set(-2, 4, -1, B.lever, 1)
}

/** Runs 2000 ticks and records timing, changes per 100 ticks, queue length and torch rests. */
function watch(w: World, torch: readonly number[], ticks = 2000) {
  let changes = 0, slowest = 0
  w.changed = () => { changes++ }
  const perHundred: number[] = [], queue: number[] = [], rests = new Set<number>()
  for (let t = 1; t <= ticks; t++) {
    const t0 = performance.now()
    w.tick(0)
    slowest = Math.max(slowest, performance.now() - t0)
    queue.push(scheduledCells(w))
    const m = w.meta(torch[0], torch[1], torch[2]) >> 4
    rests.add(m)
    if (t % 100 === 0) { perHundred.push(changes); changes = 0 }
  }
  return { perHundred, queue, rests, slowest }
}
const sum = (xs: number[]) => xs.reduce((a, b) => a + b, 0)

describe('clocks and loops never run away', () => {
  const clocks: [string, (w: World) => { torch: readonly number[] }][] = [
    ['torch clock', w => torchClock(w)],
    ['dust loop over a block', w => loopOverBlock(w)],
    ['repeater clock', w => repeaterClock(w, 4, 6)],
    ['two repeaters round a loop with a torch', ringClock],
  ]
  for (const [name, make] of clocks) it(name, () => {
    const w = flat()
    const { torch } = make(w)
    run(w, 5)
    const r = watch(w, torch)
    expect(r.slowest, 'slowest tick (ms)').toBeLessThan(10)
    const first = r.perHundred.slice(0, 10), last = r.perHundred.slice(10)
    expect(sum(first), 'it must be running').toBeGreaterThan(0)
    expect(sum(last), 'changes do not grow').toBeLessThanOrEqual(sum(first) * 1.25 + 10)
    expect(Math.max(...r.perHundred), 'bounded per 100 ticks').toBeLessThan(300)
    expect(Math.max(...r.queue.slice(1000)), 'queue does not grow').toBeLessThanOrEqual(Math.max(...r.queue.slice(0, 1000)) + 2)
    expect(Math.max(...r.queue)).toBeLessThan(40)
  })

  for (const [name, make] of [['torch clock', (w: World) => torchClock(w)], ['dust loop over a block', (w: World) => loopOverBlock(w)]] as const)
    it(`the torch of the ${name} rests after flickering and wakes again`, () => {
      const w = flat()
      const { torch } = make(w)
      const rest: number[] = [], flipped: number[] = []
      let lastOut = -1
      for (let t = 1; t <= 2000; t++) {
        w.tick(0)
        const m = w.meta(torch[0], torch[1], torch[2])
        rest.push(m >> 4)
        const out = (m & 8) >> 3
        if (out !== lastOut) { flipped.push(t); lastOut = out }
      }
      const first = rest.findIndex(r => r > 0)
      expect(first, 'it rests at some point').toBeGreaterThan(0)
      const woke = rest.findIndex((r, i) => i > first && r === 0)
      expect(woke, 'it counts down to zero').toBeGreaterThan(first)
      expect(Math.max(...rest)).toBe(signal.TORCH_REST)
      // after waking it flickers again, and rests again
      expect(rest.findIndex((r, i) => i > woke && r > 0), 'it rests a second time').toBeGreaterThan(woke)
      expect(flipped.some(t => t > woke + 1)).toBe(true)
    })

  it('a lever kicks a loop of repeaters into a latch that then holds still', () => {
    const w = flat()
    latchLoop(w)
    run(w, 10)
    w.set(-2, 4, -1, B.lever, 1 | 8)
    run(w, 40)
    w.set(-2, 4, -1, B.lever, 1)
    let changes = 0
    w.changed = () => { changes++ }
    run(w, 200)
    expect(changes).toBeLessThan(200)
    expect(scheduledCells(w)).toBeLessThan(5)
    const r = watch(w, [0, 0, 0], 600)
    expect(r.slowest).toBeLessThan(10)
    expect(Math.max(...r.queue)).toBeLessThan(10)
  })
})

// ---- 3. speed ----
describe('100 repeater clocks', () => {
  it('cost under 2 ms a tick on average and 10 ms at worst', () => {
    const times: number[] = []
    let worst = 0
    for (let attempt = 0; attempt < 3; attempt++) {
      const w = flat()
      let n = 0
      for (let gz = 0; gz < 10; gz++) for (let gx = 0; gx < 10; gx++) { repeaterClock(w, -14 + gx * 4, -13 + gz * 4 + 1, n++ % 4); }
      run(w, 100)
      let total = 0, slowest = 0
      for (let t = 0; t < 1000; t++) {
        const t0 = performance.now()
        w.tick(0)
        const dt = performance.now() - t0
        total += dt
        slowest = Math.max(slowest, dt)
      }
      times.push(total / 1000)
      worst = Math.max(worst, slowest)
    }
    const best = Math.min(...times)
    console.log(`100 clocks: average ${best.toFixed(3)} ms per tick (runs ${times.map(t => t.toFixed(3)).join(', ')}), slowest tick ${worst.toFixed(2)} ms`)
    expect(best).toBeLessThan(2)
    expect(worst).toBeLessThan(10)
  })
})

// ---- 4. a world without signals pays nothing ----
describe('no signals, no signal cost', () => {
  it('stone, water and sand never reach the signal code', () => {
    const w = flat()
    const spy = vi.spyOn(signal, 'tick')
    const stir = vi.spyOn(signal, 'stir')
    for (let x = 2; x < 10; x++) for (let z = 2; z < 10; z++) w.set(x, 4, z, B.stone)
    w.set(5, 5, 5, B.water)
    for (let y = 10; y < 14; y++) w.set(13, y, 13, B.sand)
    w.set(12, 8, 12, B.water)
    run(w, 500)
    expect(w.get(13, 13, 13)).toBe(0) // the sand fell
    expect(w.get(13, 4, 13)).toBe(B.sand)
    expect(spy).not.toHaveBeenCalled()
    expect(stir).not.toHaveBeenCalled()
    expect(scheduledCells(w)).toBe(0)
    spy.mockRestore(); stir.mockRestore()
  })
})

// ---- 6. budget ----
const FIELD: Box = { x0: -16, x1: 31, z0: -16, z1: 31, y0: 4, y1: 4 }
function field(w: World, size: number, at: number) {
  for (let x = at; x < at + size; x++) for (let z = at; z < at + size; z++) w.set(x, 4, z, B.spark_dust)
}
/** Ticks one by one, summing what the signal code reports it spent. */
function spend(w: World, spy: { mockClear(): void; mock: { results: { value: unknown }[] } }, max: number) {
  let most = 0, biggest = 0, ticks = 0
  for (; ticks < max; ticks++) {
    spy.mockClear()
    w.tick(0)
    const costs = spy.mock.results.map(r => r.value as number)
    most = Math.max(most, sum(costs))
    biggest = Math.max(biggest, ...costs, 0)
    if (!scheduledCells(w)) { ticks++; break }
  }
  return { most, biggest, ticks }
}
describe('a 40 by 40 dust field', () => {
  it('switched on by one lever: one tick never spends far beyond the step, and the field ends correct', () => {
    const w = flat()
    const spy = vi.spyOn(signal, 'tick')
    field(w, 40, -15)
    w.set(-16, 4, -16, B.lever, 2)
    w.set(-16, 4, -15, B.lever, 2)
    w.set(25, 4, 25, B.spark_lamp)
    quiet(w, FIELD, 400)
    w.set(-16, 4, -16, B.lever, 2 | 8)
    w.set(-16, 4, -15, B.lever, 2 | 8)
    const { most, biggest, ticks } = spend(w, spy, 400)
    console.log(`one lever: most spent in one tick ${most}, biggest single look ${biggest}, ticks ${ticks}, step ${SIGNAL_STEP}`)
    expect(ticks).toBeLessThan(400)
    expect(most).toBeLessThanOrEqual(SIGNAL_STEP + biggest)
    expect(quiet(w, FIELD, 60)).toBeGreaterThan(0)
    const ref = new Reference(w, FIELD)
    ref.settle()
    expect(ref.compare()).toBe('')
    expect(w.meta(-15, 4, -15)).toBe(15)
    expect(w.meta(-15 + 14, 4, -15)).toBe(1)
    spy.mockRestore()
  })

  it('asked for far more than one step can pay (36 levers at once): spending stays near the step', () => {
    const w = flat()
    const spy = vi.spyOn(signal, 'tick')
    field(w, 40, -15)
    const levers: number[][] = []
    for (let x = -13; x <= 24; x += 5) for (let z = -13; z <= 24; z += 5) { w.set(x, 4, z, B.lever, 2); levers.push([x, z]) }
    quiet(w, FIELD, 400)
    for (const [x, z] of levers) w.set(x, 4, z, B.lever, 2 | 8)
    const { most, biggest } = spend(w, spy, 100)
    console.log(`36 levers: most spent in one tick ${most}, biggest single look ${biggest}, step ${SIGNAL_STEP}`)
    expect(most).toBeGreaterThan(SIGNAL_STEP / 2)
    expect(most).toBeLessThanOrEqual(SIGNAL_STEP + biggest)
    expect(most).toBeLessThan(SIGNAL_STEP * 3)
    spy.mockRestore()
  })

  it('several levers switched together in a big field settle to the right answer', () => {
    const w = flat()
    for (let x = 0; x < 30; x++) for (let z = 0; z < 30; z++) w.set(x + 2, 4, z + 2, B.spark_dust)
    const ls = [[3, 3], [3, 18], [18, 3], [18, 18]]
    for (const [x, z] of ls) w.set(x, 4, z, B.lever, 2)
    run(w, 20)
    for (const [x, z] of ls) w.set(x, 4, z, B.lever, 2 | 8)
    expect(quiet(w, FIELD, 300)).toBeGreaterThan(0)
    const ref = new Reference(w, FIELD)
    ref.settle()
    expect(ref.compare()).toBe('')
  })
})
