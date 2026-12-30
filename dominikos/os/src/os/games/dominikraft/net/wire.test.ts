import { describe, expect, it } from 'vitest'
import { Chunk } from '../core/chunk'
import { encodeChunks } from '../core/save'
import { decode, encode, name, type Message } from './wire'

describe('wire', () => {
  it('round trips simple packets and keeps sequence ordering the caller’s responsibility', () => {
    const packets: Message[] = [
      { kind: 'hello', seq: 0, name: 'Dom' },
      { kind: 'bye', seq: 4294967295 },
      { kind: 'keys', seq: 3, keys: ['1,-2'] },
      { kind: 'watch', seq: 4, keys: [] },
      { kind: 'unwatch', seq: 5, keys: [] },
      { kind: 'bag', seq: 9, action: { kind: 'spread', indices: [0, 1], right: false } },
      { kind: 'state', seq: 8, ack: 3, tick: 9, time: 100 },
    ]
    for (const p of packets) expect(decode(encode(p))).toEqual(p)
    expect(encode(packets[6]).length).toBeLessThan(35)
    expect(name('  D\u0000om  ')).toBe('Dom')
    expect(() => encode({ kind: 'hello', seq: 1, name: ' Dom ' })).toThrow()
  })
  it('checks one matching chunk before decoding', () => {
    const c = new Chunk(2, -3)
    c.modified = true
    const data = encodeChunks([c]),
      msg: Message = { kind: 'area', seq: 1, key: '2,-3', data }
    expect(decode(encode(msg))).toEqual(msg)
    expect(() => encode({ ...msg, key: '3,-3' })).toThrow()
    const forged = data.slice()
    new DataView(forged.buffer).setUint32(4, 0xffffffff, true)
    expect(() => encode({ ...msg, data: forged })).toThrow()
  })
  it('rejects invalid values and trailing or truncated bytes', () => {
    expect(() => encode({ kind: 'keys', seq: 1, keys: Array(513).fill('0,0') })).toThrow()
    expect(() => encode({ kind: 'bye', seq: -1 })).toThrow()
    const bytes = encode({ kind: 'bag', seq: 3, action: { kind: 'click', index: 0 } })
    for (let i = 0; i < bytes.length; i++) expect(decode(bytes.slice(0, i))).toBeUndefined()
    expect(decode(Uint8Array.from([...bytes, 0]))).toBeUndefined()
  })
  it('bounds a typical 40-creature scene', () => {
    const cow = {
      id: 1,
      kind: 'cow' as const,
      coat: 'default',
      baby: false,
      tame: false,
      sitting: false,
      sheared: false,
      x: 1,
      y: 300,
      z: -1,
      yaw: 0,
      headYaw: 0,
      headPitch: 0,
      walk: 0,
      speed: 0,
      hurt: 0,
      death: 0,
      fuse: 0,
      pose: 0,
      sky: 15,
      block: 0,
    }
    const bytes = encode({
      kind: 'scene',
      seq: 1,
      tick: 1,
      others: [],
      creatures: Array(40).fill(cow),
      sprites: [],
    })
    expect(bytes.length).toBeLessThan(40 * 53 + 32)
    expect(decode(bytes)?.kind).toBe('scene')
  })
  it('never throws on 10,000 random malformed packets', () => {
    let x = 0x12345678
    for (let n = 0; n < 10000; n++) {
      x ^= x << 13
      x ^= x >>> 17
      x ^= x << 5
      const b = new Uint8Array((x >>> 0) % 128)
      for (let j = 0; j < b.length; j++) {
        x ^= x << 13
        x ^= x >>> 17
        x ^= x << 5
        b[j] = x & 255
      }
      expect(() => decode(b)).not.toThrow()
    }
  })
})


it('strictly bounds transient effects, swap jobs and notices', () => {
  const effect = {kind:'thunder',id:0,volume:.5}
  const packet: Message = {kind:'effects',seq:1,effects:[effect]}
  expect(decode(encode(packet))).toEqual(packet)
  expect(() => encode({...packet,effects:Array(33).fill(effect)})).toThrow()
  expect(() => encode({...packet,effects:[{...effect,volume:2}]})).toThrow()
  expect(() => encode({...packet,effects:[{...effect,kind:'unknown'}]})).toThrow()
  expect(() => encode({kind:'swap',seq:1,action:'trade'})).toThrow()
  expect(() => encode({kind:'swapState',seq:1,notice:'x'.repeat(121)})).toThrow()
})
