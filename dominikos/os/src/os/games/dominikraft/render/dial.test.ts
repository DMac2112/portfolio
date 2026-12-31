import { describe, expect, it } from 'vitest'
import { bag } from '../core/inventory'
import { I } from '../core/items'
import { Dials, clockFrame, compassFrame, frameFor, wantsDial } from './dial'

const home = { x: 0, z: 0 }
const Q = Math.PI / 2

describe('compass frame', () => {
  it('points the needle at the start, turned against the look', () => {
    // Start due north, facing north: straight up.
    expect(compassFrame(0, 10, 0, home)).toBe(0)
    // Start due north, facing east: it is on the left.
    expect(compassFrame(0, 10, Q, home)).toBe(12)
    // Start due east, facing north: on the right. Facing south: behind.
    expect(compassFrame(-10, 0, 0, home)).toBe(4)
    expect(compassFrame(0, -10, 0, home)).toBe(8)
    expect(compassFrame(10, 0, 0, home)).toBe(12)
  })
  it('turns with the look and wraps', () => {
    const seen = new Set<number>()
    for (let i = -40; i <= 40; i++) {
      const f = compassFrame(5, 5, i * .3, home)
      expect(Number.isInteger(f) && f >= 0 && f < 16).toBe(true)
      seen.add(f)
    }
    expect(seen.size).toBe(16)
    expect(compassFrame(0, 10, 2 * Math.PI * 3, home)).toBe(0)
    expect(compassFrame(0, 10, -2 * Math.PI, home)).toBe(0)
  })
  it('keeps still on the start itself', () => {
    expect(compassFrame(.1, -.2, 1.3, home)).toBe(0)
  })
  it('works from any start', () => {
    expect(compassFrame(100, 100, 0, { x: 100, z: 90 })).toBe(0)
  })
})

describe('clock frame', () => {
  it('shows noon at .25 and midnight at .75', () => {
    expect(clockFrame(.25)).toBe(0)
    expect(clockFrame(.75)).toBe(8)
    expect(clockFrame(0)).toBe(12)
    expect(clockFrame(.5)).toBe(4)
  })
  it('stays in 0..15 for every day value', () => {
    for (let d = 0; d <= 1; d += .01) {
      const f = clockFrame(d)
      expect(f >= 0 && f < 16).toBe(true)
    }
    expect(clockFrame(1)).toBe(clockFrame(0))
  })
  it('is picked by item', () => {
    expect(frameFor(I.clock, 0, 0, 0, undefined, .75)).toBe(8)
    expect(frameFor(I.compass, 0, 10, 0, home, 0)).toBe(0)
    expect(frameFor(I.compass, 0, 10, 0, undefined, 0)).toBe(-1)
    expect(frameFor(I.stick, 0, 0, 0, home, 0)).toBe(-1)
  })
})

describe('screen pictures', () => {
  it('wants frames only with a compass or clock in the hotbar or bag', () => {
    expect(wantsDial({ slots: [1, 2, 3] })).toBe(false)
    expect(wantsDial({ slots: [1, I.compass] })).toBe(true)
    const b = bag()
    expect(wantsDial({ slots: [0], bag: b })).toBe(false)
    b.pack[20] = { id: I.clock, count: 1, wear: 0 }
    expect(wantsDial({ slots: [0], bag: b })).toBe(true)
  })
  it('tells listeners only when a frame changes, and not faster than a few times a second', () => {
    const d = new Dials()
    let calls = 0
    d.subscribe(() => calls++)
    d.update(0, 3, 5)
    d.update(10, 3, 5)
    d.update(20, 3, 5)
    expect(calls).toBe(1)
    d.update(100, 4, 5) // too soon after the last change
    expect(calls).toBe(1)
    expect(d.compass).toBe(3)
    d.update(300, 4, 5)
    expect(calls).toBe(2)
    expect(d.frame(I.compass)).toBe(4)
    expect(d.frame(I.clock)).toBe(5)
    expect(d.frame(I.stick)).toBe(-1)
    for (let t = 300; t < 600; t += 16) d.update(t, 4, 5)
    expect(calls).toBe(2)
    d.clear()
    d.clear()
    expect(calls).toBe(3)
    expect(d.compass).toBe(-1)
  })
})
