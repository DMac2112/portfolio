import { describe, expect, it } from 'vitest'
import { friend, type FriendDeps } from './together'
import { joinHash, joinWanted, JOIN_STORE } from './joinHash'

describe('a friend\'s link is waiting', () => {
  const tab = (v: string | null) => ({ getItem: (k: string) => (k === JOIN_STORE ? v : null) })
  it('by the address or by what this tab kept', () => {
    expect(joinWanted('#join=abc', tab(null))).toBe(true)
    expect(joinWanted('', tab('abc'))).toBe(true)
    expect(joinWanted('', tab(null))).toBe(false)
    expect(joinWanted('#other', undefined)).toBe(false)
    expect(joinHash('#join=')).toBe(true)
  })
  it('uses the name together.ts keeps the key under', async () => {
    const m = new Map<string, string>()
    const KEY = 'k'.repeat(22)
    const f = friend({
      loadKeys: async () => ({ newKey: () => KEY, keyIn: h => (h === '#join=' + KEY ? KEY : undefined), linkFor: k => k, twoWords: () => 'a b' }),
      loadMeet: async () => { throw new Error('not here') },
      clock: { now: () => 0, setTimeout: () => 0, clearTimeout: () => {} }, toast: () => {}, show: () => {}, replaceHash: () => {},
      sessionStorage: { getItem: k => m.get(k) ?? null, setItem: (k, v) => void m.set(k, v), removeItem: k => void m.delete(k) },
      door: { join: () => { throw new Error('no') } },
    } satisfies FriendDeps)
    await f.start('#join=' + KEY)
    expect(joinWanted('', { getItem: k => m.get(k) ?? null })).toBe(true)
  })
})
