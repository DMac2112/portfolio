import { describe, expect, it } from 'vitest'
import { cleanArea, cleanCharacter, cleanCommon, cleanInfo, cleanName, cleanStack } from './trust'
import { I, ITEMS } from './core/items'
import { Chunk } from './core/chunk'
import { encodeChunks } from './core/save'

const person = () => ({
  name: 'Dominik',
  seen: 123,
  position: { x: 1, y: 70, z: 2 },
  yaw: 0,
  pitch: 0,
  flying: false,
  selected: 0,
  slots: [I.stone],
  counts: [3],
})
describe('untrusted saves', () => {
  it('keeps every name DominikOS allows and drops marks nobody can see', () => {
    expect(cleanName('  Żółć\u202e😀 \u200b\n test\ud800  ')).toBe('Żółć😀 test')
    expect(() => cleanName('\u202e \u200b')).toThrow()
    expect(Array.from(cleanName('😀'.repeat(40))).length).toBe(24)
    for (const name of ['Ann (work)', 'नमस्ते', "O'Neil & Co.", 'x'.repeat(24)]) {
      expect(cleanName(name)).toBe(name)
      expect(cleanName(cleanName(name))).toBe(cleanName(name))
    }
  })
  it('bounds invalid numbers and ignores inherited and unknown fields', () => {
    const p = Object.assign(Object.create({ flying: true }), person(), {
      seen: 1e999,
      yaw: NaN,
      pitch: -0,
      selected: '5',
      unknown: 'bad',
    })
    delete p.flying
    const result = cleanCharacter(p)
    expect(result.seen).toBe(0)
    expect(result.yaw).toBe(0)
    expect(Object.is(result.pitch, -0)).toBe(false)
    expect(result.selected).toBe(0)
    expect(result.flying).toBe(false)
    expect(result).not.toHaveProperty('unknown')
  })
  it('preserves creative selections and rejects fractional IDs', () => {
    const p = person()
    p.counts[0] = 0
    expect(cleanCharacter(p).counts[0]).toBe(0)
    expect(cleanStack({ id: I.stone + 0.1, count: 1 }).id).toBe(0)
  })
  it('checks registry IDs, stack limits and wear', () => {
    expect(cleanStack({ id: 99999, count: 99, wear: 99 }).id).toBe(0)
    expect(cleanStack({ id: I.stone, count: 1e999, wear: 99 })).toEqual({ id: I.stone, count: 1, wear: 0 })
    expect(cleanStack({ id: I.wood_pickaxe, count: 99, wear: 1e9 })).toEqual({
      id: I.wood_pickaxe,
      count: 1,
      wear: ITEMS[I.wood_pickaxe].uses - 1,
    })
  })
  it('validates packed chunks and returns a copy', () => {
    const chunk = new Chunk(-1, 2)
    chunk.modified = true
    const data = encodeChunks([chunk])
    expect(() => cleanArea(data, 0, 2)).toThrow()
    expect(() => cleanArea(encodeChunks([]))).toThrow()
    expect(cleanArea(data)).toEqual(data)
    expect(cleanArea(data)).not.toBe(data)
    expect(() => cleanArea(new Uint8Array([68, 75, 1, 0, 255, 255, 255, 255]))).toThrow()
    expect(() => cleanArea(new Uint8Array([68, 75, 1, 0, 0, 0, 0, 0, 1]))).toThrow()
  })
  it('does not copy prototype keys or controls', () => {
    const value = JSON.parse(
      '{"time":2,"things":{"entities":[],"chests":{"__proto__":[],"0,1,2":[]},"kilns":{}}}',
    )
    const result = cleanCommon(value)
    expect(Object.getPrototypeOf(result.things!.chests)).toBeNull()
    expect(Object.keys(result.things!.chests)).toEqual(['0,1,2'])
    expect(cleanInfo({ id: 'a', name: 'A\u202e', seed: '3', updated: NaN }).name).toBe('A')
  })
  it('checks nested IDs, inventory sizes and tick counters', () => {
    const p = person()
    const saved = cleanCharacter({
      ...p,
      survival: {
        spawn: p.position,
        xp: {},
        bag: { pack: Array(100).fill({ id: I.stone, count: 1000 }) },
        body: { breath: -13, fire: 1.75, safe: 1e9 },
      },
    })
    expect(saved.survival!.body).toMatchObject({ breath: -13, fire: 1, safe: 10 })
    expect(saved.survival!.bag.pack).toHaveLength(36)
    expect(saved.survival!.bag.pack[0].count).toBe(ITEMS[I.stone].stack)
    const sheep = { kind: 'sheep', id: 1 }
    expect(() => cleanCommon({ time: 0, creatures: { creatures: [sheep, sheep] } })).toThrow()
    expect(() =>
      cleanCommon({ time: 0, creatures: { creatures: [{ id: 1, kind: 'constructor' }] } }),
    ).toThrow()
  })
  it('cleans 10,000 characters within budget', () => {
    const p = person(),
      start = performance.now()
    for (let i = 0; i < 10000; i++) cleanCharacter(p)
    const elapsed = performance.now() - start
    console.log(`10,000 character cleans: ${elapsed.toFixed(1)} ms`)
    expect(elapsed).toBeLessThan(2000)
  })
})
