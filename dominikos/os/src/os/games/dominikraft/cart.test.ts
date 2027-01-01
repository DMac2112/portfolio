import { describe, expect, it } from 'vitest'
import { B } from './core/blocks'
import { Chunk } from './core/chunk'
import { body, blocked, type Body } from './core/physics'
import { railExits } from './core/rails'
import { World } from './core/world'
import { CART, MAX, bump, onRail, roll } from './cart'

const FLOOR = 4
const TOP = FLOOR + 1 / 16
/** Stone up to y 3, so the floor is at 4. */
function flat(chunks: [number, number][] = [[-1, -1], [0, -1], [1, -1], [-1, 0], [0, 0], [1, 0], [-1, 1], [0, 1], [1, 1]]) {
  const w = new World(7)
  for (const [cx, cz] of chunks) {
    const c = new Chunk(cx, cz)
    c.ids.fill(B.stone, 0, 256 * FLOOR)
    c.modified = true
    w.attach(c)
  }
  return w
}
const rail = (w: World, x: number, y: number, z: number, shape: number, id: number = B.rail) => w.set(x, y, z, id, shape)
const row = (w: World, x0: number, x1: number, z: number, y = FLOOR) => { for (let x = x0; x <= x1; x++) rail(w, x, y, z, 1) }
const cart = (x: number, y: number, z: number, h: number = CART.height) => body({ x, y, z }, CART.width, h)
const still = { x: 0, z: 0 }
/** Distance from the nearest of the two lines every path lies on (u = .5 or v = .5 of its cell). */
const off = (b: Body) => Math.min(Math.abs(b.x - Math.floor(b.x) - 0.5), Math.abs(b.z - Math.floor(b.z) - 0.5))
const run = (w: World, b: Body, v: { x: number; y: number; z: number }, n: number, push = still, rider = false) => {
  for (let i = 0; i < n; i++) roll(w, b, v, push, rider)
}

describe('shapes', () => {
  for (let s = 0; s < 10; s++) for (const end of [0, 1]) for (const speed of [0.05, MAX]) {
    it(`shape ${s} toward end ${end} at ${speed}`, () => {
      const w = flat()
      const r = railExits(s), cx = 8, cz = 8
      rail(w, cx, FLOOR, cz, s)
      // A neighbour and one more beyond it on each end, up for a raised end.
      for (let e = 0; e < 2; e++) {
        const [dx, dz] = r.exits[e], ny = r.up === e ? FLOOR + 1 : FLOOR
        for (let k = 1; k <= 2; k++) rail(w, cx + dx * k, ny, cz + dz * k, dx ? 1 : 0)
      }
      const rise = r.up === end ? 1 : r.up === -1 ? 0 : -1
      const [dx, dz] = r.exits[end]
      const b = cart(cx + 0.5, TOP + (r.up < 0 ? 0 : 0.5), cz + 0.5)
      const v = { x: dx * speed, y: 0, z: dz * speed }
      const slow = speed < 0.1 && rise > 0
      let moved = false
      for (let i = 0; i < 120 && !moved; i++) {
        roll(w, b, v, still, false)
        expect(off(b)).toBeLessThan(0.01)
        expect(blocked(w, b)).toBe(false)
        moved = Math.floor(b.x) !== cx || Math.floor(b.z) !== cz
      }
      expect(moved).toBe(true)
      // Uphill too slowly: the cart is pulled back out of the way it came.
      const out = slow ? r.exits[1 - end] : r.exits[end]
      expect([Math.floor(b.x) - cx, Math.floor(b.z) - cz]).toEqual(out)
    })
  }
})

function ring(w: World, drive: boolean) {
  const [a, c] = [4, 7]
  rail(w, a, FLOOR, a, 6); rail(w, c, FLOOR, a, 7); rail(w, c, FLOOR, c, 8); rail(w, a, FLOOR, c, 9)
  for (let i = a + 1; i < c; i++) {
    for (const z of [a, c]) rail(w, i, FLOOR, z, 1, drive ? B.driving_rail : B.rail)
    for (const x of [a, c]) rail(w, x, FLOOR, i, 0, drive ? B.driving_rail : B.rail)
  }
  if (drive) for (let i = a + 1; i < c; i++) {
    w.set(i, FLOOR, a, B.driving_rail, 1 | 8); w.set(i, FLOOR, c, B.driving_rail, 1 | 8)
    w.set(a, FLOOR, i, B.driving_rail, 8); w.set(c, FLOOR, i, B.driving_rail, 8)
  }
}
const lap = () => {
  const w = flat()
  ring(w, true)
  const b = cart(5.5, TOP, 4.5), v = { x: 0.1, y: 0, z: 0 }
  let angle = 0, last = Math.atan2(b.z - 6, b.x - 6), worst = 0
  const seen: number[] = []
  for (let i = 0; i < 900; i++) {
    roll(w, b, v, still, true)
    expect(blocked(w, b)).toBe(false)
    worst = Math.max(worst, off(b))
    const a = Math.atan2(b.z - 6, b.x - 6)
    angle += Math.atan2(Math.sin(a - last), Math.cos(a - last))
    last = a
    seen.push(b.x, b.z)
  }
  return { angle, worst, seen }
}
describe('loop', () => {
  it('goes round three times with driving rails on, on the centre line', () => {
    const r = lap()
    expect(r.angle).toBeGreaterThan(3 * 2 * Math.PI)
    expect(r.worst).toBeLessThan(0.01)
  })
  it('is deterministic', () => {
    expect(lap().seen).toEqual(lap().seen)
  })
})

describe('hill', () => {
  /** Flat x 1..5, slope at 6 rising toward +x, flat on y+1 from 7 to 12 (floating). */
  function hill() {
    const w = flat()
    row(w, 1, 5, 8)
    rail(w, 6, FLOOR, 8, 2)
    row(w, 7, 12, 8, FLOOR + 1)
    return w
  }
  it('rolls down by itself', () => {
    const w = hill(), b = cart(6.5, TOP + 0.5, 8.5), v = { x: 0, y: 0, z: 0 }
    run(w, b, v, 40)
    expect(b.x).toBeLessThan(6)
    expect(b.y).toBeCloseTo(TOP, 3)
  })
  it('climbs with speed', () => {
    const w = hill(), b = cart(3.5, TOP, 8.5), v = { x: MAX, y: 0, z: 0 }
    run(w, b, v, 30)
    expect(b.x).toBeGreaterThan(7)
    expect(b.y).toBeCloseTo(TOP + 1, 3)
  })
  it('stops by gravity and rolls back without speed', () => {
    const w = hill(), b = cart(4.5, TOP, 8.5), v = { x: 0.15, y: 0, z: 0 }
    let maxX = 0, back = false
    for (let i = 0; i < 80; i++) {
      roll(w, b, v, still, false)
      maxX = Math.max(maxX, b.x)
      if (v.x < 0) back = true
    }
    expect(maxX).toBeLessThan(7)
    expect(back).toBe(true)
    expect(b.x).toBeLessThan(maxX)
  })
})

describe('driving and feeling rails', () => {
  it('a driving rail that is off brakes to 0 and holds', () => {
    const w = flat()
    row(w, 2, 12, 8)
    rail(w, 8, FLOOR, 8, 1, B.driving_rail)
    const b = cart(8.2, TOP, 8.5), v = { x: MAX, y: 0, z: 0 }
    run(w, b, v, 12)
    const at = b.x
    expect(v.x).toBe(0)
    run(w, b, v, 30)
    expect(b.x).toBe(at)
    expect(Math.floor(b.x)).toBe(8)
  })
  it('a driving rail that is on carries a cart on', () => {
    const w = flat()
    row(w, 2, 12, 8)
    for (let x = 4; x <= 10; x++) w.set(x, FLOOR, 8, B.driving_rail, 1 | 8)
    const b = cart(4.5, TOP, 8.5), v = { x: 0.1, y: 0, z: 0 }
    run(w, b, v, 10)
    expect(v.x).toBeGreaterThan(0.2)
  })
  it('a still cart on a driving rail is pushed away from a solid end', () => {
    const w = flat()
    row(w, 2, 8, 8)
    for (let x = 5; x <= 8; x++) w.set(x, FLOOR, 8, B.driving_rail, 1 | 8)
    w.set(9, FLOOR, 8, B.stone)
    const b = cart(8.5, TOP, 8.5), v = { x: 0, y: 0, z: 0 }
    roll(w, b, v, still, false)
    expect(v.x).toBeLessThan(0)
    const n = cart(6.5, TOP, 10.5), nv = { x: 0, y: 0, z: 0 }
    row(w, 2, 12, 10)
    w.set(6, FLOOR, 10, B.driving_rail, 1 | 8)
    roll(w, n, nv, still, false)
    expect(nv.x).toBe(0)
  })
  it('a feeling rail is on while the cart stands on it', () => {
    const w = flat()
    row(w, 2, 12, 8)
    w.set(6, FLOOR, 8, B.feeling_rail, 1)
    const b = cart(5.2, TOP, 8.5), v = { x: 0.1, y: 0, z: 0 }
    run(w, b, v, 3)
    expect(w.meta(6, FLOOR, 8) & 8).toBe(0)
    run(w, b, v, 8)
    expect(w.meta(6, FLOOR, 8) & 8).toBe(8)
  })
  it('a push moves a still cart, a fast one ignores it', () => {
    const w = flat()
    row(w, 2, 12, 8)
    const b = cart(6.5, TOP, 8.5), v = { x: 0, y: 0, z: 0 }
    run(w, b, v, 20, { x: 1, z: 0 }, true)
    expect(b.x).toBeGreaterThan(6.5)
    expect(v.x).toBeLessThan(0.15)
    const f = cart(4.5, TOP, 8.5), fv = { x: 0.3, y: 0, z: 0 }
    roll(w, f, fv, { x: 1, z: 0 }, true)
    expect(fv.x).toBeLessThan(0.3)
  })
  it('an empty cart slows faster than a ridden one, and a slow one stops dead', () => {
    const w = flat()
    row(w, 1, 14, 8)
    const a = cart(2.5, TOP, 8.5), av = { x: 0.2, y: 0, z: 0 }, c = cart(2.5, TOP, 8.5), cv = { x: 0.2, y: 0, z: 0 }
    run(w, a, av, 5, still, true); run(w, c, cv, 5, still, false)
    expect(av.x).toBeGreaterThan(cv.x)
    run(w, a, av, 400, still, true)
    expect(av.x).toBe(0)
  })
})

describe('ends and gaps', () => {
  it('stops at the end of a track against a wall', () => {
    const w = flat()
    row(w, 3, 6, 8)
    w.set(7, FLOOR, 8, B.stone)
    const b = cart(3.5, TOP, 8.5), v = { x: MAX, y: 0, z: 0 }
    for (let i = 0; i < 60; i++) { roll(w, b, v, still, false); expect(blocked(w, b)).toBe(false) }
    expect(v.x).toBe(0)
    expect(b.x).toBeGreaterThan(6.4)
    expect(b.x).toBeLessThan(6.52)
    expect(onRail(w, b)).toBe(true)
  })
  it('stops at the end of the last rail against open air and a hole, never rolling off', () => {
    const w = flat()
    row(w, 3, 6, 8)
    for (let y = 0; y < FLOOR; y++) for (let x = 7; x <= 9; x++) w.set(x, y, 8, B.air)
    const b = cart(3.5, TOP, 8.5), v = { x: MAX, y: 0, z: 0 }
    run(w, b, v, 80)
    expect(b.x).toBeGreaterThan(6.9)
    expect(b.x).toBeLessThan(7)
    expect(v.x).toBe(0)
    expect(onRail(w, b)).toBe(true)
    expect(b.y).toBeCloseTo(TOP, 3)
    run(w, b, v, 40, { x: 1, z: 0 })
    expect(onRail(w, b)).toBe(true)
  })
  it('stops at a missing piece instead of rolling over it', () => {
    const w = flat()
    row(w, 2, 6, 8); row(w, 8, 14, 8)
    const b = cart(3.5, TOP, 8.5), v = { x: MAX, y: 0, z: 0 }
    run(w, b, v, 80)
    expect(b.x).toBeLessThan(7)
    expect(onRail(w, b)).toBe(true)
    expect(v.x).toBe(0)
  })
  it('stops at the end of a track on top of a hill, and at the start going backwards', () => {
    const w = flat()
    rail(w, 5, FLOOR, 8, 2); row(w, 6, 8, 8, FLOOR + 1)
    const b = cart(5.5, TOP + 0.5, 8.5), v = { x: 0.25, y: 0, z: 0 }
    run(w, b, v, 80)
    expect(onRail(w, b)).toBe(true)
    expect(b.x).toBeLessThan(9)
    run(w, b, { x: -MAX, y: 0, z: 0 }, 1)
    run(w, b, v, 80)
    expect(onRail(w, b) || b.x < 9).toBe(true)
  })
  it('a cart off the rails is a heavy box: gravity, friction, collisions', () => {
    const w = flat()
    w.set(10, FLOOR, 4, B.stone)
    const b = cart(4.5, FLOOR + 3, 4.5), v = { x: 0.3, y: 0, z: 0 }
    run(w, b, v, 80)
    expect(b.y).toBeCloseTo(FLOOR, 3)
    expect(v.x).toBe(0)
    expect(b.x).toBeLessThan(10)
    expect(blocked(w, b)).toBe(false)
  })
})

describe('water, ceilings, walls', () => {
  it('is slower under water', () => {
    const dist = (water: boolean) => {
      const w = flat()
      row(w, 0, 14, 8)
      if (water) for (let x = 0; x <= 14; x++) for (let y = FLOOR + 1; y <= FLOOR + 2; y++) w.set(x, y, 8, B.water)
      const b = cart(1.5, TOP, 8.5), v = { x: 0.3, y: 0, z: 0 }
      run(w, b, v, 12)
      return b.x
    }
    expect(dist(true)).toBeLessThan(dist(false) - 0.5)
  })
  it('stops under a low ceiling and is never inside a block', () => {
    const w = flat()
    row(w, 2, 10, 8)
    w.set(6, FLOOR + 2, 8, B.stone)
    const b = cart(3.5, TOP, 8.5, 1.95), v = { x: MAX, y: 0, z: 0 }
    for (let i = 0; i < 40; i++) { roll(w, b, v, still, true); expect(blocked(w, b)).toBe(false) }
    expect(v.x).toBe(0)
    expect(b.x).toBeLessThan(5.6)
    const low = cart(3.5, TOP, 8.5), lv = { x: MAX, y: 0, z: 0 }
    run(w, low, lv, 40)
    expect(low.x).toBeGreaterThan(8)
  })
  it('stops at the outer wall', () => {
    const w = flat([[0, 0]])
    w.wall = { x0: 0, z0: 0, x1: 1, z1: 1 }
    row(w, 8, 15, 8)
    const b = cart(8.5, TOP, 8.5), v = { x: MAX, y: 0, z: 0 }
    for (let i = 0; i < 60; i++) { roll(w, b, v, still, false); expect(b.x).toBeLessThanOrEqual(16 - CART.width / 2 + 1e-9) }
    expect(v.x).toBe(0)
  })
  it('stops at an unloaded area', () => {
    const w = flat([[0, 0]])
    row(w, 8, 15, 8)
    const b = cart(8.5, TOP, 8.5), v = { x: MAX, y: 0, z: 0 }
    for (let i = 0; i < 60; i++) { roll(w, b, v, still, false); expect(b.x).toBeLessThanOrEqual(16 - CART.width / 2 + 1e-9) }
    expect(v.x).toBe(0)
    // Off the rails too.
    const f = cart(14.5, FLOOR, 4.5), fv = { x: MAX, y: 0, z: 0 }
    run(w, f, fv, 40)
    expect(f.x).toBeLessThan(16)
  })
})

describe('two carts', () => {
  it('meeting head on never pass and never overlap more than a little', () => {
    const w = flat()
    row(w, 1, 14, 8)
    const a = cart(2.5, TOP, 8.5), av = { x: 0.3, y: 0, z: 0 }, b = cart(12.5, TOP, 8.5), bv = { x: -0.3, y: 0, z: 0 }
    let met = false
    for (let i = 0; i < 120; i++) {
      roll(w, a, av, still, false); roll(w, b, bv, still, false)
      bump(a, av, b, bv)
      expect(a.x).toBeLessThan(b.x)
      expect(b.x - a.x).toBeGreaterThan(CART.width - 0.05)
      if (av.x < 0 && bv.x > 0) met = true
    }
    expect(met).toBe(true)
  })
  it('a fast one hitting a still one shares its speed', () => {
    const a = cart(5, TOP, 8.5), av = { x: 0.4, y: 0, z: 0 }, b = cart(5.6, TOP, 8.5), bv = { x: 0, y: 0, z: 0 }
    bump(a, av, b, bv)
    expect(bv.x).toBeGreaterThan(0.2)
    expect(av.x).toBeLessThan(0.2)
    expect(b.x - a.x).toBeCloseTo(CART.width, 6)
  })
})

describe('speed', () => {
  it('50 carts rolling 200 steps cost well under 1 ms a step', () => {
    let best = Infinity
    for (let round = 0; round < 3; round++) {
      const w = flat()
      ring(w, true)
      const cars = Array.from({ length: 50 }, (_, i) => ({ b: cart(5.5 + (i % 2) * 0.3, TOP, 4.5), v: { x: 0.1 + (i % 5) * 0.06, y: 0, z: 0 } }))
      const t0 = performance.now()
      for (let s = 0; s < 200; s++) for (const c of cars) roll(w, c.b, c.v, still, true)
      best = Math.min(best, (performance.now() - t0) / 200)
    }
    console.log(`50 carts: ${best.toFixed(3)} ms per step`)
    expect(best).toBeLessThan(1)
  })
})

describe('track boundary regressions', () => {
  it('stays aboard when a full step lands exactly on the missing piece', () => {
    const w = flat()
    row(w, 6, 8, 8)
    const b = cart(8.6, TOP, 8.5)
    roll(w, b, { x: .5, y: 0, z: 0 }, still, false)
    expect(onRail(w, b)).toBe(true)
  })
})

it('edge regression: a full step ending at a join carries on into the curve', () => {
  const w = flat()
  row(w, 6, 8, 8)
  rail(w, 9, FLOOR, 8, 7)
  const b = cart(8.6, TOP, 8.5), v = { x: .5, y: 0, z: 0 }
  roll(w, b, v, still, false)
  expect(b.x).toBeGreaterThanOrEqual(9)
  expect(v.x).toBe(MAX)
  run(w, b, v, 2)
  expect(b.z).toBeGreaterThan(8.5)
})
