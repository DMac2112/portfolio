// Play together as two plain state machines (no React). Panels only draw `state` and call the methods;
// every decision lives here so the tests can walk all of it. Same pattern as worldflow.ts.
import type { Happening, Line, Meet, Meeting, Trouble } from '../net/line'

export interface Keys { newKey(): string; keyIn(hash: string): string | undefined; linkFor(key: string): string; twoWords(): string }
export interface Store { getItem(k: string): string | null; setItem(k: string, v: string): void; removeItem(k: string): void }
export interface Clock { now(): number; setTimeout(f: () => void, ms: number): unknown; clearTimeout(t: unknown): void }
export interface Lock { release(): Promise<void> | void }

/** What both sides need. Loaders are lazy: nothing of net/ is touched until a click needs it. */
export interface Base {
  loadMeet(): Promise<Meet>
  loadKeys(): Promise<Keys>
  clock: Clock
  toast(t: string): void
  show(state: unknown): void
  wakeLock?: { request(): Promise<Lock> }
  onVisible?(f: () => void): () => void
}
export interface HostDeps extends Base {
  worldId: string
  storage: Store
  saves: { saved(): Promise<boolean>; keepBefore(id: string): Promise<boolean> }
  door: { together(send: (b: Uint8Array) => void, happen: (h: Happening) => void): Line }
  clipboard?: { writeText(t: string): Promise<void> }
  share?: (link: string) => Promise<void> // only given on touch devices that can share
}
export interface FriendDeps extends Base {
  sessionStorage: Store
  replaceHash(): void
  door: { join(name: string, send: (b: Uint8Array) => void, happen: (h: Happening) => void): Line }
}

const S = {
  noSave: 'Could not save the world, so your friend cannot come in.',
  taken: 'Somebody else is trying your link. Make a new one.',
  hostNetwork: 'Your friend found you, but your two networks do not let you connect directly. Try the same Wi-Fi or a phone\'s hotspot.',
  relays: 'No way to find your friend right now. Check your internet and try again.',
  removed: 'was removed. The old link no longer works. Make a new one.',
  missing: 'A part of the game did not load. Check your internet, then reload the page.',
  incomplete: 'This link is not complete. Ask your friend to send it again.',
  looking: 'Looking for your friend\'s game…',
  getting: 'Getting the land around you…',
  gone: 'The connection is gone. Trying again…',
  gaveUp: 'The connection is gone. Try joining again.',
  password: 'Wrong password.',
  nobody: 'Nobody is there yet. Ask your friend to open the world and press Play together.',
  full: 'Two people are already playing.',
  network: 'Your two networks do not let you connect directly. Try the same Wi-Fi or a phone\'s hotspot.',
  version: 'Your two games are not the same version. Both reload the page.',
  broken: 'Something went wrong between your two games.',
  youRemoved: 'You were removed from this world.',
} as const
export type TextId = keyof typeof S | 'joined' | 'left' | 'waitingFor' | 'stopped' | 'nameTaken' | 'worldOf' | 'hostRemoved' | 'noSave'
/** Every sentence the panels show, so panels and tests read the same words. */
export function text(id: TextId, name = ''): string {
  switch (id) {
    case 'joined': return `${name} joined.`
    case 'left': return `${name} left.`
    case 'waitingFor': return `Waiting for ${name}…`
    case 'stopped': return `${name} stopped playing.`
    case 'nameTaken': return `${name} is already playing. Type another name.`
    case 'noSave': return S.noSave
    case 'worldOf': return `${name}'s world`
    case 'hostRemoved': return `${name} ${S.removed}`
    default: return S[id]
  }
}

export const LIMITS = { messages: 20, bytes: 64 * 1024, giveUpMs: 60_000, quietMs: 20_000, byeMs: 400, lastMs: 3_000, awayMs: 4_000, mends: 3, mendMs: 60_000, lookMs: 6_000, ghostMs: 3_000 }
const STORE = 'dominikraft.together'
const JOIN = 'dominikraft.join'

/** Holds a Screen Wake Lock while on; asks again when the page comes back; releases on off(). */
function hold(d: Base) {
  let want = false, lock: Lock | null = null, un: (() => void) | undefined
  const ask = () => {
    if (!want || lock || !d.wakeLock) return
    d.wakeLock.request().then(l => { if (want && !lock) lock = l; else void l.release() }, () => {})
  }
  return {
    on() { if (want) return; want = true; un = d.onVisible?.(() => { lock = null; ask() }); ask() },
    off() { want = false; un?.(); un = undefined; const l = lock; lock = null; if (l) void l.release() },
  }
}

/** The engine writes a goodbye a moment after it is asked for one, and the other side can only read it while the
 *  meeting is open. So the meeting stays open until they hang up, but not for ever, and not when a new one starts. */
function parting(d: Base, most: number) {
  let open: { attempt: number; gen: number; m: Meeting } | null = null, t: unknown = null
  const done = () => { if (!open) return; d.clock.clearTimeout(t); const { m } = open; open = null; m.leave() }
  return {
    start(attempt: number, gen: number, m: Meeting) { done(); open = { attempt, gen, m }; t = d.clock.setTimeout(done, most) },
    send(attempt: number, b: Uint8Array) { if (open?.attempt === attempt) open.m.send(b) },
    lost(gen: number) { if (open?.gen === gen) done() },
    done,
  }
}

/** When our own engine gives up a line, meeting again brings both back in. Only so often, or it would never end. */
function mending(d: Base) {
  let tries: number[] = []
  return () => {
    const t = d.clock.now()
    tries = tries.filter(x => t - x < LIMITS.mendMs)
    return tries.length < LIMITS.mends && tries.push(t) > 0
  }
}

// ---------------------------------------------------------------- first player
export type HostState =
  | { panel: 'closed' }
  | { panel: 'offer'; password: string }
  | { panel: 'waiting'; password: string; link: string; copied: boolean }
  | { panel: 'here'; name: string }
  | { panel: 'problem'; why: 'save' | 'taken' | 'network' | 'relays' | 'removed' | 'missing' | 'broken'; text: string; roomKept: boolean }

export function host(d: HostDeps) {
  const wake = hold(d), bye = parting(d, LIMITS.lastMs), mend = mending(d)
  let away: unknown = null // runs from a lost connection until it is clear that nobody comes back
  const back = () => { if (away !== null) d.clock.clearTimeout(away); away = null }
  let ghost: unknown = null // runs from the end of a visit until the friend is off the line as well
  const offLine = () => { if (ghost !== null) d.clock.clearTimeout(ghost); ghost = null }
  let state: HostState = { panel: 'closed' }
  let keys: Keys | null = null, meeting: Meeting | null = null, line: Line | null = null
  let gen = 0, attempt = 0, building = -1, kept = false, opening = false
  let roomPw = '', roomKey = '', link = '', copied = false, name = '', lastReady: boolean | undefined
  let queue: Uint8Array[] = [], queued = 0, overflow = false, held: 'password' | 'full' | null = null
  const set = (s: HostState) => { state = s; d.show(s) }
  const mine = (): Record<string, { key: string; password: string }> => {
    try { return JSON.parse(d.storage.getItem(STORE) ?? '{}') ?? {} } catch { return {} }
  }
  const remember = (key: string, password: string) => {
    const m = mine(); m[d.worldId] = { key, password }; d.storage.setItem(STORE, JSON.stringify(m))
  }
  const forgetKey = () => { const m = mine(), p = m[d.worldId]?.password; if (keys && p !== undefined) remember(keys.newKey(), p) }
  const waiting = () => set({ panel: 'waiting', password: roomPw, link, copied })

  function endRoom(how: 'bye' | 'cut' | 'remove' | null) {
    const a = attempt, was = gen, l = line, m = meeting
    gen++; attempt++; building = -1; line = null; meeting = null; back(); offLine()
    if (l && m && (how === 'bye' || how === 'remove')) { bye.start(a, was, m); l[how]() }
    else { if (l && how) l[how](); m?.leave() }
    queue = []; queued = 0; overflow = false; held = null; roomPw = ''; roomKey = ''; lastReady = undefined
    wake.off()
  }
  /** Somebody tried this link too often: it is never used again, also not after closing the panel. */
  const taken = () => { held = null; endRoom(null); forgetKey(); set({ panel: 'problem', why: 'taken', text: S.taken, roomKept: false }) }

  async function open(g: number) {
    if (g !== gen || line || building !== -1) return
    const a = (building = ++attempt)
    try {
      if (!kept) {
        if (!(await d.saves.saved())) throw new Error('save')
        if (g !== gen || a !== attempt) return
        if (!(await d.saves.keepBefore(d.worldId))) throw new Error('save')
        kept = true
      }
    } catch {
      if (a === attempt) { building = -1; set({ panel: 'problem', why: 'save', text: S.noSave, roomKept: true }) }
      return
    }
    if (g !== gen || a !== attempt) return
    let made: Line
    try {
      made = d.door.together(b => { if (a === attempt) meeting?.send(b); else bye.send(a, b) }, h => {
        if (a === attempt) happen(h)
      })
    } catch { building = -1; set({ panel: 'problem', why: 'save', text: S.noSave, roomKept: true }); return }
    building = -1
    if (overflow) { made.cut(); return broken() }
    line = made
    wake.on()
    if (lastReady !== undefined) made.ready(lastReady)
    for (const b of queue) made.receive(b)
    queue = []; queued = 0
  }

  /** The friend is out of the world and may be back in a second: said only when they stay away. */
  function gone() {
    const was = state.panel === 'here'
    waiting()
    if (was) away = d.clock.setTimeout(() => { away = null; d.toast(text('left', name)) }, LIMITS.awayMs)
  }

  /** The two games cannot go on like this. A new meeting brings an honest friend back in and puts anybody else out. */
  function broken() {
    if (mend()) { begin(roomKey, roomPw); return gone() }
    endRoom(null); set({ panel: 'problem', why: 'broken', text: S.broken, roomKept: false })
  }

  function happen(h: Happening) {
    if (h.type === 'left' && h.why === 'broken' && !held) return broken()
    if (h.type === 'joined') { back(); name = h.name; set({ panel: 'here', name }); d.toast(text('joined', name)) }
    else if (h.type === 'left') {
      d.toast(text('left', h.name || name))
      if (held) return taken()
      if (state.panel === 'here') waiting()
      // Out of the game but still on the line, they would keep everybody else out.
      const g = gen
      ghost ??= d.clock.setTimeout(() => { ghost = null; if (g === gen) begin(roomKey, roomPw) }, LIMITS.ghostMs)
    } else if (h.type === 'quiet' && h.on) d.toast(text('waitingFor', name))
  }

  function onTrouble(t: Trouble, g: number) {
    if (g !== gen) return
    if (t === 'password' || t === 'full') { if (line) held = t; else taken() }
    else if (t === 'network' || t === 'relays') {
      if (state.panel === 'here') return
      set({ panel: 'problem', why: t, text: t === 'network' ? S.hostNetwork : S.relays, roomKept: true })
    }
  }

  function begin(key: string, password: string) {
    endRoom(null); bye.done()
    const g = gen
    roomPw = password; roomKey = key
    d.loadMeet().then(meet => meet('host', key, password, {
      open: () => { void open(g) },
      bytes: b => {
        if (g !== gen) return
        if (line) return line.receive(b)
        if (queue.length >= LIMITS.messages || queued + b.length > LIMITS.bytes) { overflow = true; queue = []; queued = 0; return }
        queue.push(b); queued += b.length
      },
      lost: () => {
        if (g !== gen) return bye.lost(g)
        attempt++; building = -1; offLine()
        const l = line; line = null; l?.cut()
        queue = []; queued = 0; overflow = false; wake.off()
        if (held) return taken()
        if (state.panel === 'here') gone()
      },
      ready: yes => { if (g === gen) { lastReady = yes; line?.ready(yes) } },
      trouble: t => onTrouble(t, g),
    })).then(m => { if (g === gen) meeting = m; else m.leave() }, () => {
      if (g === gen) { endRoom(null); set({ panel: 'problem', why: 'missing', text: S.missing, roomKept: false }) }
    })
  }

  return {
    get state() { return state },
    /** Opens the offer. Loads only the small pure key helpers (not the network part). */
    async openPanel() {
      if (state.panel !== 'closed' || opening) return
      opening = true
      try { keys ??= await d.loadKeys() } catch { opening = false; return set({ panel: 'problem', why: 'missing', text: S.missing, roomKept: false }) }
      opening = false
      if (state.panel === 'closed') set({ panel: 'offer', password: mine()[d.worldId]?.password ?? keys.twoWords() })
    },
    /** Must run inside the click: the link goes to the clipboard (or share sheet) before any await. */
    copyLink(password: string) { return this.sendLink(password, false) },
    sendLink(password: string, share = true) {
      const s = state.panel
      if (!keys || password.length < 4 || (s !== 'offer' && s !== 'waiting' && !(s === 'problem' && state.roomKept))) return
      const old = mine()[d.worldId]
      const key = old?.key ?? keys.newKey()
      remember(key, password)
      link = keys.linkFor(key)
      copied = false
      const done = (ok: boolean) => { copied = ok; if (state.panel === 'waiting') waiting() }
      try {
        const p = share && d.share ? d.share(link) : d.clipboard ? d.clipboard.writeText(link) : Promise.reject(new Error('none'))
        p.then(() => done(true), () => done(false))
      } catch { done(false) }
      const fresh = roomPw !== password || roomKey !== key
      if (fresh) begin(key, password)
      waiting()
    },
    remove() {
      if (!line) return
      const n = name
      endRoom('remove'); forgetKey()
      set({ panel: 'problem', why: 'removed', text: text('hostRemoved', n), roomKept: false })
    },
    /** The same link and password once more: the friend has them already and is still looking. */
    retry() {
      if (state.panel !== 'problem' || !state.roomKept || !roomKey) return
      begin(roomKey, roomPw); waiting()
    },
    newLink() {
      if (state.panel === 'closed') return
      endRoom('cut'); forgetKey()
      set({ panel: 'offer', password: mine()[d.worldId]?.password ?? '' })
    },
    stop() { endRoom('bye'); kept = false; set({ panel: 'closed' }) },
  }
}

// ---------------------------------------------------------------- friend
export type FriendState =
  | { panel: 'form'; focus?: 'name' | 'password'; note?: string }
  | { panel: 'looking'; note?: string }
  | { panel: 'getting' }
  | { panel: 'start'; title: string }
  | { panel: 'playing' }
  | { panel: 'gone'; text: string }
  | { panel: 'quiet'; text: string; leave: boolean }
  | { panel: 'problem'; text: string; reload?: boolean }

export function friend(d: FriendDeps) {
  const wake = hold(d), bye = parting(d, LIMITS.byeMs), mend = mending(d)
  let state: FriendState = { panel: 'form' }
  let key = '', who = '', pw = '', host = '', started = false, meeting: Meeting | null = null, line: Line | null = null
  let early = false // Join was pressed before the link was read
  let gen = 0, attempt = 0, lastReady: boolean | undefined
  let giveUp: unknown = null, quietT: unknown = null, lookT: unknown = null
  const set = (s: FriendState) => { state = s; d.show(s) }
  const clear = () => { for (const t of [giveUp, quietT, lookT]) if (t !== null) d.clock.clearTimeout(t); giveUp = quietT = lookT = null }

  /** Ends everything. `how` says what to tell the line, if there is one. */
  function endAll(how: 'bye' | 'cut' | null) {
    const a = attempt, was = gen, l = line, m = meeting
    gen++; attempt++; clear(); line = null; meeting = null
    if (l && m && how === 'bye') { bye.start(a, was, m); l.bye() }
    else { if (l && how) l[how](); m?.leave() }
    started = early = false; lastReady = undefined; wake.off()
  }
  // The key stays in this tab, so that after any problem a reload leads back to the form.
  const forget = () => d.sessionStorage.removeItem(JOIN)
  const fail = (t: string, reload?: boolean) => { endAll(null); set({ panel: 'problem', text: t, reload }) }
  const back = (s: FriendState) => { endAll(null); set(s) }

  function lose() {
    attempt++
    const l = line; line = null; l?.cut(); wake.off()
    if (quietT !== null) { d.clock.clearTimeout(quietT); quietT = null }
    set({ panel: 'gone', text: S.gone })
    giveUp ??= d.clock.setTimeout(() => { giveUp = null; fail(S.gaveUp) }, LIMITS.giveUpMs)
    searchOn()
  }
  /** While the first player is out of reach, a new meeting every few seconds finds them sooner than waiting in the old one. */
  function searchOn() {
    lookT ??= d.clock.setTimeout(() => { lookT = null; if (state.panel === 'gone') { look(); searchOn() } }, LIMITS.lookMs)
  }

  function go() {
    endAll(null); bye.done(); d.sessionStorage.setItem(JOIN, key)
    if (state.panel !== 'looking') set({ panel: 'looking' })
    look()
  }

  /** Meets with the key and the password at hand. */
  function look() {
    meeting?.leave(); meeting = null; lastReady = undefined
    const g = ++gen
    d.loadMeet().then(meet => meet('friend', key, pw, {
      open: () => enter(g),
      bytes: b => { if (g === gen) line?.receive(b) },
      lost: () => { if (g !== gen) bye.lost(g); else if (line || started) lose() },
      ready: yes => { if (g === gen) { lastReady = yes; line?.ready(yes) } },
      trouble: t => onTrouble(t, g),
    })).then(m => { if (g === gen) meeting = m; else m.leave() }, () => { if (g === gen) fail(S.missing, true) })
  }

  function enter(g: number) {
    if (g !== gen || line) return
    clear()
    const a = ++attempt
    try {
      line = d.door.join(who, b => { if (a === attempt) meeting?.send(b); else bye.send(a, b) }, h => { if (a === attempt) happen(h) })
    } catch { fail(S.missing, true); return }
    wake.on()
    if (lastReady !== undefined) line.ready(lastReady)
    if (state.panel !== 'gone' || !started) set({ panel: 'getting' })
  }

  function happen(h: Happening) {
    if (h.type === 'joined') {
      host = h.name
      if (quietT !== null) { d.clock.clearTimeout(quietT); quietT = null }
      set(started ? { panel: 'playing' } : { panel: 'start', title: text('worldOf', h.name) })
      started = true
    } else if (h.type === 'left') {
      if (h.why === 'cut') lose()
      else if (h.why === 'bye') fail(text('stopped', h.name || host))
      else if (h.why === 'broken' && mend()) { lose(); look() }
      else if (h.why === 'removed') { forget(); fail(S.youRemoved) }
      else fail(S.broken)
    } else if (h.type === 'refused') {
      if (h.why === 'version') fail(S.version, true)
      else back({ panel: 'form', focus: 'name', note: text('nameTaken', who) })
    } else if (h.on) {
      set({ panel: 'quiet', text: text('waitingFor', host), leave: false })
      quietT ??= d.clock.setTimeout(() => {
        quietT = null
        if (state.panel === 'quiet') set({ panel: 'quiet', text: state.text, leave: true })
      }, LIMITS.quietMs)
    } else {
      if (quietT !== null) { d.clock.clearTimeout(quietT); quietT = null }
      if (state.panel === 'quiet') set({ panel: 'playing' })
    }
  }

  function onTrouble(t: Trouble, g: number) {
    if (g !== gen) return
    if (t === 'password') back({ panel: 'form', focus: 'password', note: S.password })
    else if (t === 'full') fail(S.full)
    else if (state.panel === 'looking') set({ panel: 'looking', note: S[t === 'nobody' ? 'nobody' : t === 'network' ? 'network' : 'relays'] })
  }

  return {
    get state() { return state },
    /** `hash` is location.hash. The key leaves the address bar at once and waits in sessionStorage. */
    async start(hash: string) {
      let k: Keys
      try { k = await d.loadKeys() } catch { return fail(S.missing, true) }
      const got = k.keyIn(hash)
      if (got) { d.sessionStorage.setItem(JOIN, got); d.replaceHash() }
      const found = got ?? k.keyIn('#join=' + (d.sessionStorage.getItem(JOIN) ?? ''))
      if (!found) return fail(S.incomplete)
      key = found
      if (early) go()
      else if (state.panel !== 'form') set({ panel: 'form' }) // a form that is being filled in stays as it is
    },
    join(name: string, password: string) {
      if (state.panel !== 'form' || !name.trim()) return
      who = name.trim(); pw = password
      if (key) return go()
      early = true; set({ panel: 'looking' })
    },
    /** Cancel while looking or getting, or leave from the quiet offer. */
    cancel() { if (state.panel === 'form' || state.panel === 'problem') return; endAll(line ? 'bye' : null); set({ panel: 'form' }) },
    /** Leaving on purpose (menu, window closing, tab takeover). */
    stop() { endAll(line ? 'bye' : null); forget(); set({ panel: 'form' }) },
  }
}
