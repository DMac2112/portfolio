import { describe, expect, it, vi } from 'vitest'
import { keyIn, linkFor, newKey, normalise, proof, proofOk, secrets, twoWords, WORDS } from './key'

describe('key', () => {
  it('newKey is 22 base64url characters and never repeats', () => {
    const seen = new Set<string>()
    for (let i = 0; i < 200; i++) {
      const k = newKey()
      expect(k).toMatch(/^[A-Za-z0-9_-]{22}$/)
      seen.add(k)
    }
    expect(seen.size).toBe(200)
  })
  it('keyIn accepts only an exact #join=KEY', () => {
    const k = newKey()
    expect(keyIn('#join=' + k)).toBe(k)
    for (const bad of ['', '#', '#join=', '#join=' + k.slice(1), '#join=' + k + 'A', '#join=' + k + '&x=1', ' #join=' + k, '#Join=' + k, 'join=' + k, '#join=' + k.slice(1) + '+', '#join=' + k.slice(1) + '=', '#join=' + k.slice(1) + '/', '#x=1#join=' + k, '#join=' + k + '#']) {
      expect(keyIn(bad), JSON.stringify(bad)).toBeUndefined()
    }
    expect(keyIn(undefined as unknown as string)).toBeUndefined()
  })
  it('linkFor puts the key in the fragment', () => {
    vi.stubGlobal('location', { origin: 'https://example.test' })
    const k = newKey()
    const l = linkFor(k)
    vi.unstubAllGlobals()
    expect(l).toBe('https://example.test/os/play/#join=' + k)
    expect(keyIn(new URL(l).hash)).toBe(k)
  })
})

describe('words', () => {
  it('has at least 1,024 short, plain, distinct words', () => {
    expect(WORDS.length).toBeGreaterThanOrEqual(1024)
    expect(new Set(WORDS).size).toBe(WORDS.length)
    for (const w of WORDS) expect(w, w).toMatch(/^[a-z]{2,8}$/)
  })
  it('has nothing rude: no word is one, and none holds a long one inside', () => {
    const rude = ['ass', 'arse', 'butt', 'bum', 'cock', 'tit', 'dick', 'cum', 'sex', 'fuck', 'shit', 'piss', 'anus', 'slut', 'nazi', 'rape', 'fart', 'poo', 'damn', 'hell', 'crap', 'gay', 'wank', 'bitch', 'cunt', 'porn', 'hate', 'kill', 'dead', 'die', 'suck', 'boob', 'nude', 'naked', 'drug', 'gun', 'nig', 'fag', 'kkk', 'pee', 'pimp', 'whore', 'sexy']
    for (const w of WORDS) for (const r of rude) {
      expect(w === r || (r.length >= 5 && w.includes(r)), `${w} / ${r}`).toBe(false)
    }
    // pairs are always two whole words with a space, so a pair is rude only if one word is
    expect(WORDS.some((w) => rude.includes(w))).toBe(false)
  })
  it('twoWords gives two words from the list, and varies', () => {
    const seen = new Set<string>()
    for (let i = 0; i < 300; i++) {
      const p = twoWords()
      const [a, b, ...rest] = p.split(' ')
      expect(rest.length).toBe(0)
      expect(WORDS).toContain(a)
      expect(WORDS).toContain(b)
      seen.add(p)
    }
    expect(seen.size).toBeGreaterThan(290)
  })
})

describe('secrets', () => {
  const k = 'AAAAAAAAAAAAAAAAAAAAAA'
  it('same input, same secrets; room does not depend on the password', async () => {
    const a = await secrets(k, 'blue fox')
    const b = await secrets(k, 'blue fox')
    expect(a).toEqual(b)
    expect(a.room).toMatch(/^[0-9a-f]{64}$/)
    expect(a.password).toMatch(/^[A-Za-z0-9_-]{43}$/)
    const c = await secrets(k, 'red fox')
    expect(c.room).toBe(a.room)
    expect(c.link).toBe(a.link)
    expect(c.password).not.toBe(a.password)
    expect(a.link).toMatch(/^[0-9a-f]{64}$/)
    expect(a.link).not.toBe(a.room)
  })
  it('typing differences do not matter: case, spaces, width forms', async () => {
    const a = await secrets(k, 'blue fox')
    for (const t of ['  Blue   FOX ', 'BLUE\tfox', 'ｂｌｕｅ ｆｏｘ', '\nblue fox\n']) expect((await secrets(k, t)).password, JSON.stringify(t)).toBe(a.password)
  })
  it('another key gives another room and another password; the key is not in the output', async () => {
    const a = await secrets(k, 'blue fox')
    const k2 = 'AAAAAAAAAAAAAAAAAAAAAB'
    const b = await secrets(k2, 'blue fox')
    expect(b.room).not.toBe(a.room)
    expect(b.password).not.toBe(a.password)
    expect(JSON.stringify(a)).not.toContain(k)
  })
  it('a proof only holds for the right password and the right number', async () => {
    const a = await secrets(k, 'blue fox'), b = await secrets(k, 'red fox')
    const n = crypto.getRandomValues(new Uint8Array(16)), n2 = crypto.getRandomValues(new Uint8Array(16))
    const p = await proof(a.password, n)
    expect(p.length).toBe(32)
    expect(await proofOk(a.password, n, p)).toBe(true)
    expect(await proofOk(b.password, n, p)).toBe(false)
    expect(await proofOk(a.password, n2, p)).toBe(false)
    expect(await proofOk(a.password, n, p.slice(0, 31))).toBe(false)
  })
  it('normalise follows the rule', () => {
    expect(normalise('  Ａb   C d ')).toBe('ab c d')
  })
}, 60000)
