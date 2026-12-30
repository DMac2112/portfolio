import { describe, expect, it } from 'vitest'
import { FAR_SIGN, NEAR_SIGN, SIGN_HEIGHT, signAnchor, signHeight, signVisible } from './names'

describe('name signs', () => {
  it('shows up to 32 blocks and not beyond', () => {
    expect(signVisible(1, false, false)).toBe(true)
    expect(signVisible(FAR_SIGN, false, false)).toBe(true)
    expect(signVisible(FAR_SIGN + 0.01, false, false)).toBe(false)
    expect(signVisible(NaN, false, false)).toBe(false)
  })
  it('hides behind a wall except within 8 blocks', () => {
    expect(signVisible(20, false, true)).toBe(false)
    expect(signVisible(NEAR_SIGN + 0.01, false, true)).toBe(false)
    expect(signVisible(NEAR_SIGN, false, true)).toBe(true)
  })
  it('shows a sneaking person only within 8 blocks', () => {
    expect(signVisible(NEAR_SIGN, true, false)).toBe(true)
    expect(signVisible(NEAR_SIGN + 0.5, true, false)).toBe(false)
  })
  it('keeps the same size on screen from 8 blocks on', () => {
    expect(signHeight(3)).toBe(SIGN_HEIGHT)
    expect(signHeight(8)).toBe(SIGN_HEIGHT)
    // height over distance is what the eye sees: it stays put
    expect(signHeight(16) / 16).toBeCloseTo(signHeight(32) / 32, 9)
    expect(signHeight(16)).toBeCloseTo(SIGN_HEIGHT * 2, 9)
  })
  it('sits lower over a crouched or lying person', () => {
    const at = (sneaking: boolean, pose: number) => signAnchor({ x: 0, y: 10, z: 0, sneaking, pose }).y
    expect(at(true, 0)).toBeLessThan(at(false, 0))
    expect(at(false, 1)).toBeLessThan(at(true, 0))
  })
})
