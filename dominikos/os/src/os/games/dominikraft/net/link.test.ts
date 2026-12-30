import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { newKey, proof, secrets } from './key'
import { MAX_BYTES, meet, type Meeting, type Trouble } from './link'

// A small stand-in for Trystero: everybody in a room hears of everybody else and messages arrive a moment later.
type Heard = (d: Uint8Array, c: { peerId: string }) => void
interface Room { makeAction(n: string): { send(d: Uint8Array, o: { target: string }): Promise<void>; onMessage(f: Heard): () => void }; onPeerJoin(f: (c: { peerId: string }) => void): () => void; onPeerLeave(f: (c: { peerId: string }) => void): () => void; onError(f: (e: { code: string }) => void): () => void; getSelf(): Promise<{ peerId: string }>; getPeers(): Record<string, object>; leave(): Promise<void> }
class Page {
  static rooms = new Map<string, Set<Page>>()
  static count = 0
  static names = 0 // how often a page took a new name
  id = 'peer' + ++Page.count
  heard?: Heard
  join?: (c: { peerId: string }) => void
  gone?: (c: { peerId: string }) => void
  fail?: (e: { code: string }) => void
  frozen = false // a page that was closed, and nobody has noticed yet
  slow?: Promise<void> // game data on its way to this page takes until then
  room: Room
  constructor(public place: Set<Page>) {
    const others = (): Page[] => [...place].filter((p) => p !== this)
    this.room = {
      makeAction: () => ({
        send: async (d, o) => { const to = others().find((p) => p.id === o.target); if (!to) throw new Error('gone'); const copy = d.slice(); await null; if (d[0] === 1) await to.slow; if (!to.frozen && !this.frozen && place.has(to)) to.heard?.(copy, { peerId: this.id }) },
        onMessage: (f) => { this.heard = f; return () => { this.heard = undefined } },
      }),
      onPeerJoin: (f) => { this.join = f; return () => { this.join = undefined } },
      onPeerLeave: (f) => { this.gone = f; return () => { this.gone = undefined } },
      onError: (f) => { this.fail = f; return () => { this.fail = undefined } },
      getSelf: async () => ({ peerId: this.id }),
      getPeers: () => Object.fromEntries(others().map((p) => [p.id, {}])),
      leave: async () => { place.delete(this); for (const p of place) p.gone?.({ peerId: this.id }) },
    }
    void Promise.resolve().then(() => { const there = [...place]; place.add(this); for (const p of there) { p.join?.({ peerId: this.id }); this.join?.({ peerId: p.id }) } })
  }
}
let last: Page
vi.mock('trystero', () => ({ clearUserIdentity: async () => { Page.names++ }, joinRoom: (c: { password: string }, name: string) => { const n = name + c.password; if (!Page.rooms.has(n)) Page.rooms.set(n, new Set()); last = new Page(Page.rooms.get(n)!); return last.room } }))

const now = (): number => performance.now()
async function until(ok: () => boolean, ms = 3000): Promise<void> { const t = now(); while (!ok()) { if (now() - t > ms) throw new Error('waited too long: ' + ok); await new Promise((r) => setImmediate(r)) } }
const calm = async (): Promise<void> => { const t = now(); while (now() - t < 30) await new Promise((r) => setImmediate(r)) }
interface Side { m: Meeting; page: Page; log: string[]; got: number[]; trouble: Trouble[] }
const all: Side[] = []
async function side(role: 'host' | 'friend', key: string, password: string, atOpen?: (x: Side) => void): Promise<Side> {
  const x = { log: [], got: [], trouble: [] } as unknown as Side
  let early = false
  x.m = await meet(role, key, password, {
    open: () => { x.log.push('open'); if (x.m) atOpen?.(x); else early = true },
    bytes: (b) => { x.got.push(new DataView(b.buffer, b.byteOffset).getUint32(0)) },
    lost: () => { x.log.push('lost') }, ready: () => {}, trouble: (t) => { x.trouble.push(t) },
  })
  x.page = last
  if (early) atOpen?.(x)
  all.push(x)
  return x
}
const num = (i: number, n = 8): Uint8Array => { const b = new Uint8Array(n); new DataView(b.buffer).setUint32(0, i); return b }
/** Somebody who has the link, not the password, and their own program. */
async function stranger(key: string): Promise<{ page: Page; say(id: string, tag: number, body: Uint8Array): void; heard: { from: string; tag: number; body: Uint8Array }[] }> {
  const s = await secrets(key, 'x')
  const place = Page.rooms.get(s.room + s.link)!
  const page = new Page(place)
  const heard: { from: string; tag: number; body: Uint8Array }[] = []
  const act = page.room.makeAction('b')
  act.onMessage((d, c) => heard.push({ from: c.peerId, tag: d[0], body: d.slice(5) }))
  await until(() => place.has(page))
  return { page, heard, say: (id, tag, body) => { const f = new Uint8Array(5 + body.length); f[0] = tag; f.set(body, 5); void act.send(f, { target: id }).catch(() => {}) } }
}
const role = (r: number): Uint8Array => { const b = new Uint8Array(17); b[0] = r; return b }

beforeEach(() => { vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] }); Page.rooms.clear() })
afterEach(() => { for (const x of all.splice(0)) x.m.leave(); expect(vi.getTimerCount()).toBe(0); vi.useRealTimers() })

describe('Dominikraft, who is let in', () => {
  it('two people with the same password meet, and everything arrives in order', async () => {
    const k = newKey(), h = await side('host', k, 'red apple', (x) => { for (let i = 0; i < 40; i++) x.m.send(num(i, i % 7 ? 8 : 60000)) })
    const f = await side('friend', k, ' Red  Apple', (x) => { for (let i = 100; i < 120; i++) x.m.send(num(i)) })
    await until(() => h.got.length === 20 && f.got.length === 40)
    expect(f.got).toEqual(Array.from({ length: 40 }, (_, i) => i)); expect(h.got).toEqual(Array.from({ length: 20 }, (_, i) => 100 + i))
    expect([h.log, f.log, h.trouble, f.trouble]).toEqual([['open'], ['open'], [], []])
    expect(() => h.m.send(new Uint8Array(MAX_BYTES + 1))).toThrow()
  })
  it('a wrong password is told to the friend only, and the next try gets in', async () => {
    const k = newKey(), h = await side('host', k, 'red apple'), a = await side('friend', k, 'red pear')
    await until(() => a.trouble.length > 0); expect(a.trouble).toEqual(['password']); expect(h.trouble).toEqual([])
    const b = await side('friend', k, 'red apple'); await until(() => b.log.length > 0 && h.log.length > 0)
    expect([h.log, b.log, a.log]).toEqual([['open'], ['open'], []])
  })
  it('ten wrong passwords close the door and the first player is told', async () => {
    const k = newKey(), h = await side('host', k, 'red apple')
    for (let i = 0; i < 10; i++) { const a = await side('friend', k, 'try ' + i); await until(() => a.trouble.length > 0) }
    await until(() => h.trouble.length > 0); expect(h.trouble).toEqual(['password']); expect(h.page.place.has(h.page)).toBe(false)
  })
  it('ten wrong passwords do not disturb a running game, only end the link when that friend leaves', async () => {
    const k = newKey(), h = await side('host', k, 'red apple'), f = await side('friend', k, 'red apple'); await until(() => f.log.length > 0)
    for (let i = 0; i < 10; i++) { const a = await side('friend', k, 'try ' + i); await until(() => a.trouble.length > 0) }
    h.m.send(num(7)); await until(() => f.got.length === 1); expect(h.trouble).toEqual([]); expect(h.log).toEqual(['open'])
    f.m.leave(); await until(() => h.trouble.length > 0); expect(h.log).toEqual(['open', 'lost']); expect(h.trouble).toEqual(['password'])
  })
  it('a stranger with the link reaches nothing: no bytes, no seat, no second try', async () => {
    const k = newKey(), h = await side('host', k, 'red apple'), s = await stranger(k); await until(() => s.heard.length > 0)
    for (let i = 0; i < 50; i++) s.say(h.page.id, 1, new Uint8Array(100000))
    s.say(h.page.id, 0, role(1)); s.say(h.page.id, 2, new Uint8Array(48)); await until(() => s.heard.some((x) => x.tag === 4))
    s.say(h.page.id, 0, role(1)); s.say(h.page.id, 2, new Uint8Array(48)); s.say(h.page.id, 7, new Uint8Array(0)); await calm()
    expect(s.heard.filter((x) => x.tag === 4)).toHaveLength(1); expect([h.log, h.got, h.trouble]).toEqual([[], [], []])
    const f = await side('friend', k, 'red apple'); await until(() => f.log.length > 0 && h.log.length > 0) // and the friend still gets in
  })
  it('strangers who take every place make the first player ask for a new link', async () => {
    const k = newKey(), h = await side('host', k, 'red apple'); for (let i = 0; i < 3; i++) await stranger(k)
    await calm(); await vi.advanceTimersByTimeAsync(10_100); expect(h.trouble).toEqual([]); await vi.advanceTimersByTimeAsync(10_100); expect(h.trouble).toEqual(['full'])
  })
  it('somebody who only claims to be the first player is not believed', async () => {
    const k = newKey(); const h0 = await side('host', k, 'x y'); h0.m.leave()
    const s = await stranger(k), f = await side('friend', k, 'red apple'); await until(() => s.heard.length > 0)
    s.say(f.page.id, 0, role(0)); await until(() => s.heard.some((x) => x.tag === 2)); s.say(f.page.id, 1, num(1)); s.say(f.page.id, 3, new Uint8Array(32)); await calm()
    expect([f.log, f.got, f.trouble]).toEqual([[], [], []])
    const h = await side('host', k, 'red apple'); await until(() => f.log.length > 0 && h.log.length > 0); expect(f.got).toEqual([])
    s.say(f.page.id, 3, new Uint8Array(32)); s.say(f.page.id, 5, new Uint8Array(0)); s.say(f.page.id, 1, num(1)); await calm(); expect([f.log, f.got]).toEqual([['open'], []])
  })
  it('somebody with only the link cannot tell a friend that the password is wrong or the place taken', async () => {
    const k = newKey(); const h0 = await side('host', k, 'x y'); h0.m.leave()
    const a = await stranger(k), b = await stranger(k), f = await side('friend', k, 'red apple'); await until(() => a.heard.length > 0 && b.heard.length > 0)
    for (const x of [a, b]) { x.say(f.page.id, 0, role(0)); await until(() => x.heard.some((y) => y.tag === 2)) }
    a.say(f.page.id, 5, new Uint8Array(0)); a.say(f.page.id, 5, new Uint8Array(32)); await calm(); expect(f.trouble).toEqual([])
    const h = await side('host', k, 'red apple'); await until(() => h.page.place.has(h.page)); b.say(f.page.id, 4, new Uint8Array(0))
    await until(() => f.log.length > 0 && h.log.length > 0); await vi.advanceTimersByTimeAsync(5000); expect([f.log, f.trouble]).toEqual([['open'], []])
  })
  it('somebody in the middle cannot use one side’s proof for the other', async () => {
    const k = newKey(), h = await side('host', k, 'red apple'), s = await stranger(k); await until(() => s.heard.length > 0)
    const number = s.heard[0].body.slice(1)
    h.page.frozen = true; const f = await side('friend', k, 'red apple'); await until(() => s.heard.some((x) => x.from === f.page.id)); h.page.frozen = false
    const fake = role(0); fake.set(number, 1); s.say(f.page.id, 0, fake); await until(() => s.heard.some((x) => x.tag === 2))
    s.say(h.page.id, 2, s.heard.find((x) => x.tag === 2)!.body); await until(() => s.heard.some((x) => x.tag === 4)); expect(h.log).toEqual([])
  })
  it('a third person with the right password hears that two are playing, and nobody is thrown out', async () => {
    const k = newKey(), h = await side('host', k, 'red apple'), f = await side('friend', k, 'red apple'); await until(() => f.log.length > 0)
    const t = await side('friend', k, 'red apple'); await until(() => t.trouble.length > 0); expect(t.trouble).toEqual(['full'])
    h.m.send(num(3)); await until(() => f.got.length === 1); expect([h.log, f.log, t.log]).toEqual([['open'], ['open'], []])
  })
  it('a friend who reloads is back after a moment, and gets nothing meant for the old page', async () => {
    const k = newKey(), h = await side('host', k, 'red apple'), a = await side('friend', k, 'red apple'); await until(() => h.log.length > 0 && a.log.length > 0)
    a.page.frozen = true; h.m.send(num(1)); h.m.send(num(2))
    const b = await side('friend', k, 'red apple'); await calm(); expect(h.log).toEqual(['open']); await vi.advanceTimersByTimeAsync(1600)
    await until(() => b.log.length > 0); expect(h.log).toEqual(['open', 'lost', 'open']); h.m.send(num(9)); await until(() => b.got.length > 0); expect(b.got).toEqual([9])
    a.page.frozen = false; a.m.send(num(5)); await calm(); expect(h.got).toEqual([])
  })
  it('a message to the old page that fails late does not disturb the new one', async () => {
    const k = newKey(), h = await side('host', k, 'red apple'), a = await side('friend', k, 'red apple'); await until(() => h.log.length > 0 && a.log.length > 0)
    let fail = (_: Error): void => {}, go = (): void => {}; a.page.slow = new Promise((_, no) => { fail = no }); h.m.send(num(1)); a.page.frozen = true
    const b = await side('friend', k, 'red apple'); b.page.slow = new Promise((yes) => { go = yes }); await calm(); await vi.advanceTimersByTimeAsync(1600); await until(() => b.log.length > 0)
    h.m.send(num(2)); h.m.send(num(3)); await calm(); fail(new Error('gone')); await calm(); h.m.send(num(4)); await calm(); go()
    await until(() => b.got.length === 3); await calm(); h.m.send(num(5)); await until(() => b.got.length === 4); expect(b.got).toEqual([2, 3, 4, 5])
  })
  it('a friend alone hears it after 20 seconds and still gets in later', async () => {
    const k = newKey(), f = await side('friend', k, 'red apple'); await vi.advanceTimersByTimeAsync(20_100); expect(f.trouble).toEqual(['nobody'])
    const h = await side('host', k, 'red apple'); await until(() => f.log.length > 0 && h.log.length > 0)
  })
  it('two pages of the same kind do not meet, and after leaving nothing is heard', async () => {
    const k = newKey(), a = await side('host', k, 'red apple'), b = await side('host', k, 'red apple'); await calm(); expect([a.log, b.log]).toEqual([[], []]); b.m.leave()
    const f = await side('friend', k, 'red apple'); await until(() => a.log.length > 0 && f.log.length > 0); a.m.leave(); await until(() => f.log.length === 2)
    a.m.send(num(1)); await calm(); expect([a.log, a.trouble, f.got]).toEqual([['open'], [], []])
  })
  it('the proof depends on the password', async () => {
    const n = new Uint8Array(16); expect(await proof('a', n)).not.toEqual(await proof('b', n))
  })
})
