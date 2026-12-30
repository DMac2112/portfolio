import { describe, expect, it, vi } from 'vitest'
import type { Happening, Line, MeetOn, Meeting } from '../net/line'
import { friend, host, LIMITS, text, type FriendDeps, type HostDeps, type Keys } from './together'

const tick = async () => { for (let i = 0; i < 8; i++) await Promise.resolve() }
const store = () => { const m = new Map<string, string>(); return { getItem: (k: string) => m.get(k) ?? null, setItem: (k: string, v: string) => void m.set(k, v), removeItem: (k: string) => void m.delete(k), m } }
function clock() {
  let t = 0, id = 0; const q = new Map<number, { at: number; f: () => void }>()
  return {
    now: () => t, setTimeout: (f: () => void, ms: number) => { q.set(++id, { at: t + ms, f }); return id },
    clearTimeout: (i: unknown) => void q.delete(i as number), pending: () => q.size,
    advance(ms: number) { t += ms; for (const [i, x] of [...q]) if (x.at <= t) { q.delete(i); x.f() } },
  }
}
const KEY = 'a'.repeat(22)
const keys: Keys = {
  newKey: vi.fn(() => KEY), keyIn: h => (h === '#join=' + KEY ? KEY : undefined),
  linkFor: k => 'https://x/os/play/#join=' + k, twoWords: () => 'red fox',
}
function line() { return { receive: vi.fn(), ready: vi.fn(), cut: vi.fn(), bye: vi.fn(), remove: vi.fn() } satisfies Line }
function rig() {
  const rooms: { role: string; key: string; pw: string; on: MeetOn; m: Meeting & { leave: ReturnType<typeof vi.fn>; send: ReturnType<typeof vi.fn> } }[] = []
  const meet = vi.fn(async (role: 'host' | 'friend', key: string, pw: string, on: MeetOn) => {
    const m = { leave: vi.fn(), send: vi.fn() }; rooms.push({ role, key, pw, on, m }); return m
  })
  const c = clock(), locks: { release: ReturnType<typeof vi.fn> }[] = []
  const base = {
    loadMeet: vi.fn(async () => meet), loadKeys: vi.fn(async () => keys), clock: c, toast: vi.fn(), show: vi.fn(),
    wakeLock: { request: vi.fn(async () => { const l = { release: vi.fn() }; locks.push(l); return l }) },
  }
  return { rooms, meet, c, locks, base, last: () => rooms[rooms.length - 1]! }
}
const released = (r: ReturnType<typeof rig>) => r.locks.every(l => l.release.mock.calls.length === 1)
type Hap = (h: Happening) => void

function hostRig(over: Partial<HostDeps> = {}) {
  const r = rig(), lines: ReturnType<typeof line>[] = [], haps: Hap[] = [], sends: ((b: Uint8Array) => void)[] = []
  const storage = store()
  const saves = { saved: vi.fn(async () => true), keepBefore: vi.fn(async () => true) }
  const clipboard = { writeText: vi.fn(async () => {}) }
  const d: HostDeps = { ...r.base, worldId: 'w1', storage, saves, clipboard, door: { together: (s, h) => { const l = line(); lines.push(l); haps.push(h); sends.push(s); return l } }, ...over }
  return { r, h: host(d), lines, haps, sends, storage, saves, clipboard, d }
}
async function hostUp(x = hostRig()) {
  await x.h.openPanel(); x.h.copyLink('fox1'); await tick()
  return x
}
async function hostOpen(x = hostRig()) {
  await hostUp(x); x.r.last().on.open(); await tick(); return x
}
const ended = (x: ReturnType<typeof hostRig>) => {
  x.r.c.advance(LIMITS.lastMs)
  expect(x.r.rooms.every(o => o.m.leave.mock.calls.length >= 1)).toBe(true)
  expect(x.r.c.pending()).toBe(0); expect(released(x.r)).toBe(true)
}

describe('first player', () => {
  it('opening the panel loads and sends nothing', async () => {
    const x = hostRig(); await x.h.openPanel()
    expect(x.h.state).toEqual({ panel: 'offer', password: 'red fox' })
    expect(x.r.meet).not.toHaveBeenCalled(); expect(x.d.loadMeet).not.toHaveBeenCalled()
  })
  it('prefills the remembered password', async () => {
    const x = hostRig(); x.storage.setItem('dominikraft.together', JSON.stringify({ w1: { key: KEY, password: 'blue' } }))
    await x.h.openPanel(); expect(x.h.state).toEqual({ panel: 'offer', password: 'blue' })
  })
  it('copies synchronously in the click and keeps key in storage by world', async () => {
    const x = hostRig(); await x.h.openPanel(); x.h.copyLink('fox1')
    expect(x.clipboard.writeText).toHaveBeenCalledWith('https://x/os/play/#join=' + KEY)
    expect(JSON.parse(x.storage.m.get('dominikraft.together')!)).toEqual({ w1: { key: KEY, password: 'fox1' } })
    await tick(); expect(x.h.state).toMatchObject({ panel: 'waiting', copied: true })
    expect(x.r.last()).toMatchObject({ role: 'host', key: KEY, pw: 'fox1' })
  })
  it('short password stays; refused clipboard shows the link', async () => {
    const x = hostRig(); await x.h.openPanel(); x.h.copyLink('abc')
    expect(x.h.state.panel).toBe('offer'); expect(x.clipboard.writeText).not.toHaveBeenCalled()
    x.clipboard.writeText.mockRejectedValueOnce(new Error('no')); x.h.copyLink('fox1'); await tick()
    expect(x.h.state).toMatchObject({ panel: 'waiting', copied: false, link: 'https://x/os/play/#join=' + KEY })
  })
  it('uses the share sheet when given', async () => {
    const share = vi.fn(async () => {}); const x = hostRig({ share }); await x.h.openPanel(); x.h.sendLink('fox1')
    expect(share).toHaveBeenCalled(); expect(x.clipboard.writeText).not.toHaveBeenCalled()
  })
  it('saves, keeps, then builds the line once for two friends', async () => {
    const x = await hostOpen()
    expect(x.saves.saved).toHaveBeenCalledOnce(); expect(x.saves.keepBefore).toHaveBeenCalledWith('w1'); expect(x.lines).toHaveLength(1)
    x.r.last().on.lost(); x.r.last().on.open(); await tick()
    expect(x.lines).toHaveLength(2); expect(x.saves.saved).toHaveBeenCalledOnce()
    expect(x.lines[0]!.cut).toHaveBeenCalled()
  })
  it('two opens in a row make one line', async () => {
    const x = await hostUp(); x.r.last().on.open(); x.r.last().on.open(); await tick(); x.r.last().on.open(); await tick()
    expect(x.lines).toHaveLength(1)
  })
  it('a failed save keeps the friend out', async () => {
    const x = hostRig(); x.saves.keepBefore.mockResolvedValue(false); await hostOpen(x)
    expect(x.lines).toHaveLength(0); expect(x.h.state).toMatchObject({ panel: 'problem', why: 'save', text: text('noSave') })
  })
  it('queues bytes until the line exists, then hands them over', async () => {
    const x = await hostUp(); const on = x.r.last().on
    on.open(); on.bytes(new Uint8Array([1])); on.bytes(new Uint8Array([2])); await tick()
    expect(x.lines[0]!.receive).toHaveBeenCalledTimes(2)
    on.bytes(new Uint8Array([3])); expect(x.lines[0]!.receive).toHaveBeenCalledTimes(3)
  })
  it('too many early messages cut that attempt', async () => {
    const x = await hostUp(); const on = x.r.last().on
    on.open(); for (let i = 0; i <= LIMITS.messages; i++) on.bytes(new Uint8Array(1)); await tick()
    expect(x.lines[0]!.cut).toHaveBeenCalled(); expect(x.lines[0]!.receive).not.toHaveBeenCalled()
  })
  it('too many early bytes cut that attempt', async () => {
    const x = await hostUp(); const on = x.r.last().on
    on.open(); on.bytes(new Uint8Array(LIMITS.bytes + 1)); await tick()
    expect(x.lines[0]!.cut).toHaveBeenCalled()
  })
  it('happenings: joined, quiet, left', async () => {
    const x = await hostOpen()
    x.haps[0]!({ type: 'joined', name: 'Ann' })
    expect(x.h.state).toEqual({ panel: 'here', name: 'Ann' }); expect(x.d.toast).toHaveBeenCalledWith('Ann joined.')
    x.haps[0]!({ type: 'quiet', on: true }); expect(x.d.toast).toHaveBeenCalledWith('Waiting for Ann…')
    x.haps[0]!({ type: 'left', name: 'Ann', why: 'bye' }); expect(x.d.toast).toHaveBeenCalledWith('Ann left.')
    expect(x.h.state.panel).toBe('waiting')
  })
  it('ready goes to the line, also if it came early', async () => {
    const x = await hostUp(); const on = x.r.last().on; on.ready(true); on.open(); await tick()
    expect(x.lines[0]!.ready).toHaveBeenCalledWith(true); on.ready(false); expect(x.lines[0]!.ready).toHaveBeenLastCalledWith(false)
  })
  it('sends from the line go to the meeting, not after it is cut', async () => {
    const x = await hostOpen(); x.sends[0]!(new Uint8Array(1)); expect(x.r.last().m.send).toHaveBeenCalledOnce()
    x.r.last().on.lost(); x.sends[0]!(new Uint8Array(1)); expect(x.r.last().m.send).toHaveBeenCalledOnce()
  })
  it('a reload on the friend side (lost, then open) works and the room stays', async () => {
    const x = await hostOpen(); x.haps[0]!({ type: 'joined', name: 'Ann' })
    x.r.last().on.lost(); expect(x.h.state.panel).toBe('waiting'); expect(x.r.last().m.leave).not.toHaveBeenCalled()
    x.r.last().on.open(); await tick(); x.haps[1]!({ type: 'joined', name: 'Ann' })
    expect(x.h.state.panel).toBe('here'); x.haps[0]!({ type: 'joined', name: 'Zed' }); expect(x.h.state).toMatchObject({ name: 'Ann' })
  })
  it('wake lock is held while open and released on lost', async () => {
    const x = await hostOpen(); expect(x.r.base.wakeLock.request).toHaveBeenCalledTimes(1)
    x.r.last().on.lost(); await tick(); expect(released(x.r)).toBe(true)
  })
  it('asks the wake lock again when the page is visible', async () => {
    let seen = () => {}; const x = hostRig({ onVisible: f => { seen = f; return () => {} } }); await hostOpen(x)
    seen(); await tick(); expect(x.r.base.wakeLock.request).toHaveBeenCalledTimes(2)
  })
  it('password or full ends the room with a new-link offer', async () => {
    for (const t of ['password', 'full'] as const) {
      const x = await hostUp(); x.r.last().on.trouble(t)
      expect(x.h.state).toMatchObject({ panel: 'problem', why: 'taken', text: 'Somebody else is trying your link. Make a new one.' }); ended(x)
    }
  })
  it('a link that was tried too often is never used again, also after closing the panel', async () => {
    const x = await hostUp(), next = 'b'.repeat(22); vi.mocked(keys.newKey).mockReturnValueOnce(next)
    x.r.last().on.trouble('password'); x.h.stop(); await x.h.openPanel(); x.h.copyLink('fox1'); await tick()
    expect(x.r.last()).toMatchObject({ key: next, pw: 'fox1' }); x.h.stop(); ended(x)
  })
  it('somebody who floods the door is put out, and an honest friend gets in afterwards', async () => {
    const x = await hostUp(), first = x.r.last(); first.on.open(); first.on.bytes(new Uint8Array(LIMITS.bytes + 1)); await tick()
    expect(first.m.leave).toHaveBeenCalled(); expect(x.r.rooms).toHaveLength(2); expect(x.h.state.panel).toBe('waiting')
    x.r.last().on.open(); await tick(); x.haps[1]!({ type: 'joined', name: 'Ann' }); expect(x.h.state.panel).toBe('here'); x.h.stop(); ended(x)
  })
  it('whoever has left the game but stays on the line is put out', async () => {
    const x = await hostOpen(); x.haps[0]!({ type: 'joined', name: 'Ann' }); x.haps[0]!({ type: 'left', name: 'Ann', why: 'bye' })
    x.r.c.advance(LIMITS.ghostMs - 1); expect(x.r.rooms).toHaveLength(1); x.r.c.advance(1); await tick()
    expect(x.r.rooms).toHaveLength(2); expect(x.r.rooms[0]!.m.leave).toHaveBeenCalled(); expect(x.h.state.panel).toBe('waiting'); x.h.stop(); ended(x)
    const y = await hostOpen(); y.haps[0]!({ type: 'joined', name: 'Ann' }); y.haps[0]!({ type: 'left', name: 'Ann', why: 'bye' }); y.r.last().on.lost()
    y.r.c.advance(LIMITS.ghostMs); await tick(); expect(y.r.rooms).toHaveLength(1); y.h.stop(); ended(y)
  })
  it('trying again keeps the link the friend already has', async () => {
    for (const why of ['network', 'relays'] as const) {
      const x = await hostUp(), before = x.r.last(); before.on.trouble(why); expect(x.h.state).toMatchObject({ panel: 'problem', why })
      x.h.retry(); await tick(); expect(x.r.rooms).toHaveLength(2); expect(before.m.leave).toHaveBeenCalled()
      expect([x.r.last().key, x.r.last().pw]).toEqual([before.key, before.pw]); expect(x.h.state.panel).toBe('waiting'); x.h.stop(); ended(x)
    }
    const y = await hostUp(); y.h.retry(); expect(y.r.rooms).toHaveLength(1); y.h.stop(); ended(y)
  })
  it('holds that trouble while a friend is inside, shows it after they leave', async () => {
    const x = await hostOpen(); x.haps[0]!({ type: 'joined', name: 'Ann' }); x.r.last().on.trouble('password')
    expect(x.h.state.panel).toBe('here'); expect(x.r.last().m.leave).not.toHaveBeenCalled()
    x.haps[0]!({ type: 'left', name: 'Ann', why: 'bye' })
    expect(x.h.state).toMatchObject({ why: 'taken' }); ended(x)
  })
  it('network and relays do not end the room', async () => {
    const x = await hostUp(); x.r.last().on.trouble('network')
    expect(x.h.state).toMatchObject({ why: 'network', text: expect.stringContaining('hotspot') }); expect(x.r.last().m.leave).not.toHaveBeenCalled()
    x.r.last().on.trouble('relays'); expect(x.h.state).toMatchObject({ why: 'relays', text: expect.stringContaining('Check your internet') })
    x.r.last().on.open(); await tick(); x.haps[0]!({ type: 'joined', name: 'Ann' }); expect(x.h.state.panel).toBe('here'); x.h.stop(); ended(x)
  })
  it('remove removes, leaves and kills the old link', async () => {
    const x = await hostOpen(); x.haps[0]!({ type: 'joined', name: 'Ann' }); x.h.remove()
    expect(x.lines[0]!.remove).toHaveBeenCalled(); expect(x.h.state).toMatchObject({ why: 'removed', text: 'Ann was removed. The old link no longer works. Make a new one.' }); ended(x)
    expect(keys.newKey).toHaveBeenCalled()
  })
  it('new link ends the room without removing and offers again', async () => {
    const x = await hostOpen(); x.h.newLink()
    expect(x.lines[0]!.remove).not.toHaveBeenCalled(); expect(x.h.state.panel).toBe('offer'); ended(x)
  })
  it('stop says bye, leaves and releases everything', async () => {
    const x = await hostOpen(); x.h.stop(); expect(x.lines[0]!.bye).toHaveBeenCalled(); expect(x.h.state.panel).toBe('closed'); ended(x)
  })
  it.each(['stop', 'remove'] as const)('%s keeps the meeting open until the goodbye is out', async how => {
    const x = await hostOpen(); x.haps[0]!({ type: 'joined', name: 'Ann' }); x.h[how]()
    const m = x.r.last().m, last = new Uint8Array([9]); expect(m.leave).not.toHaveBeenCalled()
    x.sends[0]!(last); expect(m.send).toHaveBeenCalledWith(last)
    x.r.c.advance(LIMITS.lastMs - 1); expect(m.leave).not.toHaveBeenCalled(); x.r.c.advance(1); expect(m.leave).toHaveBeenCalledTimes(1)
    m.send.mockClear(); x.sends[0]!(last); expect(m.send).not.toHaveBeenCalled(); ended(x)
  })
  it.each(['stop', 'remove'] as const)('%s hangs up as soon as the friend has', async how => {
    const x = await hostOpen(); x.haps[0]!({ type: 'joined', name: 'Ann' }); x.h[how](); const { m, on } = x.r.last(), was = x.h.state
    on.lost(); expect(m.leave).toHaveBeenCalledTimes(1); expect(x.h.state).toBe(was); expect(x.r.c.pending()).toBe(0); ended(x)
  })
  it('starting again at once leaves the old meeting first', async () => {
    const x = await hostOpen(); x.h.stop(); const old = x.r.last().m; await x.h.openPanel(); expect(old.leave).not.toHaveBeenCalled()
    x.r.meet.mockClear(); x.h.copyLink('fox1'); expect(old.leave).toHaveBeenCalledTimes(1); expect(x.r.meet).not.toHaveBeenCalled()
    await tick(); expect(x.r.rooms).toHaveLength(2); x.r.c.advance(LIMITS.lastMs)
    expect(old.leave).toHaveBeenCalledTimes(1); expect(x.r.last().m.leave).not.toHaveBeenCalled()
  })
  it('a lost friend is said to have left only when they do not come back', async () => {
    const x = await hostOpen(); x.haps[0]!({ type: 'joined', name: 'Ann' }); x.d.toast = x.r.base.toast; x.r.base.toast.mockClear()
    x.r.last().on.lost(); x.r.last().on.open(); await tick(); x.haps[1]!({ type: 'joined', name: 'Ann' }); x.r.c.advance(LIMITS.awayMs)
    expect(x.r.base.toast.mock.calls.flat()).toEqual(['Ann joined.'])
    x.r.last().on.lost(); x.r.c.advance(LIMITS.awayMs); expect(x.r.base.toast.mock.calls.flat()).toEqual(['Ann joined.', 'Ann left.'])
    x.r.last().on.open(); await tick(); x.haps[2]!({ type: 'joined', name: 'Ann' }); x.r.last().on.lost(); x.h.stop(); ended(x)
    expect(x.r.base.toast.mock.calls.flat()).toEqual(['Ann joined.', 'Ann left.', 'Ann joined.'])
  })
  it('a broken line meets again with the same link, three times a minute, then says so', async () => {
    const x = await hostOpen(); x.haps[0]!({ type: 'joined', name: 'Ann' }); x.r.base.toast.mockClear()
    for (let i = 0; i < LIMITS.mends; i++) {
      const old = x.r.last(); x.haps.at(-1)!({ type: 'left', name: 'Ann', why: 'broken' })
      expect(old.m.leave).toHaveBeenCalledTimes(1); expect(x.h.state.panel).toBe('waiting'); await tick()
      expect(x.r.rooms).toHaveLength(i + 2); expect(x.r.last()).toMatchObject({ key: old.key, pw: old.pw })
      x.r.last().on.open(); await tick(); x.haps.at(-1)!({ type: 'joined', name: 'Ann' }); expect(x.h.state.panel).toBe('here')
    }
    expect(x.r.base.toast.mock.calls.flat()).not.toContain('Ann left.')
    x.haps.at(-1)!({ type: 'left', name: 'Ann', why: 'broken' })
    expect(x.h.state).toMatchObject({ panel: 'problem', why: 'broken', text: 'Something went wrong between your two games.' }); ended(x)
  })
  it('a line broken long after the last one is mended again', async () => {
    const x = await hostOpen()
    for (let i = 0; i < 5; i++) {
      x.haps.at(-1)!({ type: 'left', name: 'Ann', why: 'broken' }); expect(x.h.state.panel).toBe('waiting'); await tick()
      x.r.last().on.open(); await tick(); x.r.c.advance(LIMITS.mendMs)
    }
  })
  it('stop while saving: no line is built afterwards', async () => {
    const x = hostRig(); let go!: (b: boolean) => void
    x.saves.saved.mockReturnValue(new Promise<boolean>(r => { go = r }))
    await hostUp(x); x.r.last().on.open(); await tick(); x.h.stop(); go(true); await tick()
    expect(x.lines).toHaveLength(0); expect(x.saves.keepBefore).not.toHaveBeenCalled(); ended(x)
  })
  it('stop before the meeting is ready still leaves it once it is', async () => {
    const x = hostRig(); await x.h.openPanel(); x.h.copyLink('fox1'); x.h.stop(); await tick(); ended(x)
  })
  it('remove while connecting does nothing', async () => {
    const x = await hostUp(); x.h.remove(); expect(x.h.state.panel).toBe('waiting'); expect(x.r.last().m.leave).not.toHaveBeenCalled()
  })
  it('an open after stop does nothing', async () => {
    const x = await hostOpen(); const on = x.r.last().on; x.h.stop(); on.open(); on.bytes(new Uint8Array(1)); await tick()
    expect(x.lines).toHaveLength(1); expect(x.h.state.panel).toBe('closed')
  })
  it('a line that happens after stop does nothing', async () => {
    const x = await hostOpen(); x.h.stop(); x.haps[0]!({ type: 'joined', name: 'Ann' }); expect(x.h.state.panel).toBe('closed')
  })
  it('a missing net part gives a problem, not a crash', async () => {
    const x = hostRig({ loadMeet: async () => { throw new Error('missing') } }); await x.h.openPanel(); x.h.copyLink('fox1'); await tick()
    expect(x.h.state).toMatchObject({ panel: 'problem', why: 'missing' })
  })
  it('a second copy with the same password keeps the room', async () => {
    const x = await hostUp(); x.h.copyLink('fox1'); await tick(); expect(x.r.rooms).toHaveLength(1)
    x.h.copyLink('other1'); await tick(); expect(x.r.rooms).toHaveLength(2); expect(x.r.rooms[0]!.m.leave).toHaveBeenCalled()
  })
})

function friendRig(over: Partial<FriendDeps> = {}) {
  const r = rig(), lines: ReturnType<typeof line>[] = [], haps: Hap[] = [], names: string[] = [], sends: ((b: Uint8Array) => void)[] = []
  const ss = store(), replaceHash = vi.fn()
  const d: FriendDeps = { ...r.base, sessionStorage: ss, replaceHash, door: { join: (n, s, h) => { const l = line(); lines.push(l); haps.push(h); names.push(n); sends.push(s); return l } }, ...over }
  return { r, f: friend(d), lines, haps, names, sends, ss, replaceHash, d }
}
async function looking(x = friendRig()) {
  await x.f.start('#join=' + KEY); x.f.join('Bea', 'fox1'); await tick(); return x
}
async function inside(x = friendRig()) {
  await looking(x); x.r.last().on.open(); x.haps[0]!({ type: "joined", name: "Ann" }); await tick(); return x
}
const fended = (x: ReturnType<typeof friendRig>) => {
  x.r.c.advance(LIMITS.byeMs)
  expect(x.r.rooms.every(o => o.m.leave.mock.calls.length >= 1)).toBe(true)
  expect(x.r.c.pending()).toBe(0); expect(released(x.r)).toBe(true)
}

describe('friend', () => {
  it('takes the key out of the address bar into sessionStorage', async () => {
    const x = friendRig(); await x.f.start('#join=' + KEY)
    expect(x.replaceHash).toHaveBeenCalled(); expect(x.ss.m.get('dominikraft.join')).toBe(KEY); expect(x.f.state.panel).toBe('form')
  })
  it('a reload returns to the form from sessionStorage', async () => {
    const x = friendRig(); x.ss.setItem('dominikraft.join', KEY); await x.f.start(''); expect(x.f.state.panel).toBe('form')
    x.f.join('Bea', 'fox1'); await tick(); expect(x.r.last().key).toBe(KEY)
  })
  it('Join pressed before the link was read counts once it is', async () => {
    const x = friendRig(), ready = x.f.start('#join=' + KEY); x.f.join('Bea', 'fox1')
    expect(x.f.state).toEqual({ panel: 'looking' }); expect(x.r.rooms).toHaveLength(0)
    await ready; await tick(); expect(x.r.last()).toMatchObject({ key: KEY, pw: 'fox1' }); expect(x.f.state).toEqual({ panel: 'looking' })
    x.r.last().on.open(); expect(x.names).toEqual(['Bea'])
  })
  it('cancel takes an early Join back', async () => {
    const x = friendRig(), ready = x.f.start('#join=' + KEY); x.f.join('Bea', 'fox1'); x.f.cancel()
    await ready; await tick(); expect(x.f.state).toEqual({ panel: 'form' }); expect(x.r.rooms).toHaveLength(0)
  })
  it('an early Join with half a link, or with a part that does not load, is answered', async () => {
    const x = friendRig(), ready = x.f.start('#join=bad'); x.f.join('Bea', 'fox1'); await ready
    expect(x.f.state).toEqual({ panel: 'problem', text: 'This link is not complete. Ask your friend to send it again.' })
    const y = friendRig({ loadKeys: async () => { throw new Error('offline') } }), late = y.f.start('#join=' + KEY); y.f.join('Bea', 'fox1'); await late
    expect(y.f.state).toMatchObject({ panel: 'problem', reload: true }); expect(y.replaceHash).not.toHaveBeenCalled()
  })
  it('reading the link does not disturb somebody who is already typing', async () => {
    const x = friendRig(); await x.f.start('#join=' + KEY); expect(x.d.show).not.toHaveBeenCalled()
  })
  it('a broken key is said so', async () => {
    const x = friendRig(); await x.f.start('#join=bad')
    expect(x.f.state).toEqual({ panel: 'problem', text: 'This link is not complete. Ask your friend to send it again.' })
  })
  it('looking, getting, then the start panel', async () => {
    const x = friendRig(); await x.f.start('#join=' + KEY); x.f.join('Bea', 'fox1')
    expect(x.f.state).toEqual({ panel: 'looking' }); await tick()
    expect(x.r.last()).toMatchObject({ role: 'friend', pw: 'fox1' })
    x.r.last().on.open(); expect(x.f.state.panel).toBe('getting'); expect(x.names).toEqual(['Bea'])
    x.haps[0]!({ type: 'joined', name: 'Ann' }); expect(x.f.state).toEqual({ panel: 'start', title: "Ann's world" })
  })
  it('cancel while looking leaves and returns to the form', async () => {
    const x = await looking(); x.f.cancel(); expect(x.f.state.panel).toBe('form'); fended(x)
    x.r.last().on.open(); expect(x.lines).toHaveLength(0)
  })
  it('cancel while getting says bye', async () => {
    const x = await looking(); x.r.last().on.open(); await tick(); x.f.cancel(); expect(x.lines[0]!.bye).toHaveBeenCalled(); fended(x)
  })
  it('leaving keeps the meeting open until the goodbye is out, and joining again closes it first', async () => {
    const x = await inside(); x.f.stop(); const m = x.r.last().m, last = new Uint8Array([9])
    x.sends[0]!(last); expect(m.send).toHaveBeenCalledWith(last); expect(m.leave).not.toHaveBeenCalled()
    x.f.join('Bea', 'fox1'); expect(m.leave).toHaveBeenCalledTimes(1); await tick(); expect(x.r.rooms).toHaveLength(2)
    m.send.mockClear(); x.sends[0]!(last); expect(m.send).not.toHaveBeenCalled(); expect(x.r.last().m.send).not.toHaveBeenCalled()
  })
  it('cancel before the meeting is ready still leaves it', async () => {
    const x = friendRig(); await x.f.start('#join=' + KEY); x.f.join('Bea', 'fox1'); x.f.cancel(); await tick(); fended(x)
  })
  it('two opens in a row make one session', async () => {
    const x = await looking(); x.r.last().on.open(); x.r.last().on.open(); expect(x.lines).toHaveLength(1)
  })
  it('lost waits in the room, then looks again every few seconds, and rejoins with the same name', async () => {
    const x = await inside(); x.r.last().on.lost()
    expect(x.f.state).toEqual({ panel: 'gone', text: 'The connection is gone. Trying again…' }); expect(x.lines[0]!.cut).toHaveBeenCalled()
    const first = x.r.last(); x.r.c.advance(LIMITS.lookMs - 1); expect(first.m.leave).not.toHaveBeenCalled()
    x.r.c.advance(1); await tick(); expect(first.m.leave).toHaveBeenCalledTimes(1); expect(x.r.rooms).toHaveLength(2)
    first.on.open(); expect(x.lines).toHaveLength(1)
    x.r.c.advance(LIMITS.lookMs); await tick(); expect(x.r.rooms).toHaveLength(3); expect(x.f.state.panel).toBe('gone')
    x.r.last().on.open(); expect(x.names).toEqual(['Bea', 'Bea']); expect(x.r.c.pending()).toBe(0)
    x.haps[1]!({ type: 'joined', name: 'Ann' }); expect(x.f.state.panel).toBe('playing')
    x.r.c.advance(LIMITS.giveUpMs); await tick(); expect(x.r.rooms).toHaveLength(3); expect(x.f.state.panel).toBe('playing')
  })
  it('a broken line is met again with the same name and password, three times a minute, then ends', async () => {
    const x = await inside()
    for (let i = 0; i < LIMITS.mends; i++) {
      const old = x.r.last(); x.haps.at(-1)!({ type: 'left', name: 'Ann', why: 'broken' }); expect(x.f.state.panel).toBe('gone')
      expect(old.m.leave).toHaveBeenCalledTimes(1); old.on.lost(); old.on.open(); await tick()
      expect(x.r.rooms).toHaveLength(i + 2); expect(x.r.last()).toMatchObject({ key: old.key, pw: old.pw })
      x.r.last().on.open(); x.haps.at(-1)!({ type: 'joined', name: 'Ann' }); expect(x.f.state.panel).toBe('playing')
    }
    expect(x.names).toEqual(['Bea', 'Bea', 'Bea', 'Bea']); await tick()
    x.haps.at(-1)!({ type: 'left', name: 'Ann', why: 'broken' })
    expect(x.f.state).toMatchObject({ panel: 'problem', text: 'Something went wrong between your two games.' }); fended(x)
  })
  it('left with cut behaves like lost', async () => {
    const x = await inside(); x.haps[0]!({ type: 'left', name: 'Ann', why: 'cut' }); expect(x.f.state.panel).toBe('gone')
  })
  it('after 60 s it gives up and ends everything', async () => {
    const x = await inside(); x.r.last().on.lost(); x.r.c.advance(LIMITS.giveUpMs)
    expect(x.f.state).toMatchObject({ panel: 'problem', text: 'The connection is gone. Try joining again.' }); fended(x)
  })
  it('bye and removed each end everything', async () => {
    const cases: [Happening, string][] = [
      [{ type: 'left', name: 'Ann', why: 'bye' }, 'Ann stopped playing.'],
      [{ type: 'left', name: 'Ann', why: 'removed' }, 'You were removed from this world.'],
    ]
    for (const [h, t] of cases) { const x = await inside(); x.haps[0]!(h); expect(x.f.state).toMatchObject({ panel: 'problem', text: t }); fended(x) }
  })
  it('after any problem a reload leads back to the form; whoever was removed or left needs the link again', async () => {
    type X = Awaited<ReturnType<typeof inside>>; const left = (why: 'bye' | 'removed') => (x: X) => x.haps[0]!({ type: 'left', name: 'Ann', why })
    const cases: [(x: X) => void, string | null][] = [
      [x => x.r.last().on.trouble('full'), KEY], [x => { x.r.last().on.lost(); x.r.c.advance(LIMITS.giveUpMs) }, KEY], [left('bye'), KEY],
      [x => x.haps[0]!({ type: 'refused', why: 'version' }), KEY], [x => x.f.cancel(), KEY], [left('removed'), null], [x => x.f.stop(), null],
    ]
    for (const [end, stays] of cases) { const x = await inside(); end(x); expect(x.ss.getItem('dominikraft.join')).toBe(stays); fended(x) }
  })
  it('wrong password returns to the form on the password; ends the meeting', async () => {
    const x = await looking(); x.r.last().on.trouble('password')
    expect(x.f.state).toEqual({ panel: 'form', focus: 'password', note: 'Wrong password.' }); fended(x)
  })
  it('full ends it', async () => {
    const x = await looking(); x.r.last().on.trouble('full'); expect(x.f.state).toMatchObject({ text: 'Two people are already playing.' }); fended(x)
  })
  it('nobody, network and relays keep looking and an open afterwards counts', async () => {
    const x = await looking(); const on = x.r.last().on
    on.trouble('nobody'); expect(x.f.state).toMatchObject({ panel: 'looking', note: expect.stringContaining('Nobody is there yet') })
    on.trouble('network'); expect(x.f.state).toMatchObject({ panel: 'looking', note: expect.stringContaining('hotspot') })
    on.trouble('relays'); expect(x.f.state).toMatchObject({ panel: 'looking', note: expect.stringContaining('Check your internet') })
    expect(x.r.last().m.leave).not.toHaveBeenCalled(); on.open(); expect(x.f.state.panel).toBe('getting')
  })
  it('refused version offers a reload; refused name goes back to the name', async () => {
    const a = await looking(); a.haps.length = 0; a.r.last().on.open(); await tick(); a.haps[0]!({ type: 'refused', why: 'version' })
    expect(a.f.state).toEqual({ panel: 'problem', text: 'Your two games are not the same version. Both reload the page.', reload: true }); fended(a)
    const b = await looking(); b.r.last().on.open(); await tick(); b.haps[0]!({ type: 'refused', why: 'name' })
    expect(b.f.state).toEqual({ panel: 'form', focus: 'name', note: 'Bea is already playing. Type another name.' }); fended(b)
  })
  it('quiet shows waiting, then a leave offer after 20 s; back to normal when it ends', async () => {
    const x = await inside(); x.haps[0]!({ type: 'quiet', on: true })
    expect(x.f.state).toEqual({ panel: 'quiet', text: 'Waiting for Ann…', leave: false }); x.r.c.advance(LIMITS.quietMs)
    expect(x.f.state).toMatchObject({ leave: true }); x.haps[0]!({ type: 'quiet', on: false }); expect(x.f.state.panel).toBe('playing'); expect(x.r.c.pending()).toBe(0)
  })
  it('leaving from the quiet offer ends everything', async () => {
    const x = await inside(); x.haps[0]!({ type: 'quiet', on: true }); x.r.c.advance(LIMITS.quietMs); x.f.cancel()
    expect(x.lines[0]!.bye).toHaveBeenCalled(); fended(x)
  })
  it('stop ends everything and later callbacks do nothing', async () => {
    const x = await inside(); const on = x.r.last().on; x.f.stop()
    fended(x); on.open(); on.lost(); on.bytes(new Uint8Array(1)); x.haps[0]!({ type: 'joined', name: 'Zed' }); x.sends[0]!(new Uint8Array(1))
    expect(x.f.state.panel).toBe('form'); expect(x.lines).toHaveLength(1); expect(x.r.last().m.send).not.toHaveBeenCalled(); expect(x.lines[0]!.receive).not.toHaveBeenCalled()
  })
  it('holds a wake lock only while the line is open', async () => {
    const x = await inside(); expect(x.r.base.wakeLock.request).toHaveBeenCalledTimes(1); x.f.stop(); await tick(); expect(released(x.r)).toBe(true)
  })
  it('works without a wake lock', async () => {
    const x = friendRig({ wakeLock: undefined }); await inside(x); x.f.stop(); fended(x)
  })
  it('ready goes to the line', async () => {
    const x = await inside(); x.r.last().on.ready(true); expect(x.lines[0]!.ready).toHaveBeenCalledWith(true)
  })
  it('join without a name, or twice, does nothing', async () => {
    const x = friendRig(); await x.f.start('#join=' + KEY); x.f.join('  ', 'p'); expect(x.f.state.panel).toBe('form')
    x.f.join('Bea', 'p'); x.f.join('Bea', 'p'); await tick(); expect(x.r.rooms).toHaveLength(1)
  })
  it('a missing net part gives a problem', async () => {
    const x = friendRig({ loadMeet: async () => { throw new Error('x') } }); await x.f.start('#join=' + KEY); x.f.join('Bea', 'p'); await tick()
    expect(x.f.state.panel).toBe('problem')
  })
})
