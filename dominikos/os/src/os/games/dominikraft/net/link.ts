// Dominikraft, finding the friend's browser. This is the only file that touches Trystero (MIT,
// https://github.com/dmotz/trystero, pinned 0.27.0). It is loaded with import() after the click on
// "Play together" or "Join", so nothing reaches any other computer before that.
//
// Who sees what:
//  - Nostr relays (public, picked by Trystero, 5 of the list below at a time): a hashed topic made from our
//    appId and the room name, which is itself a hash of the secret KEY, and encrypted connection offers.
//    They see no KEY, no password, no names, no game data, and cannot read the offers.
//    wss://relay.primal.net relay.snort.social relay.nostr.net relay.ditto.pub nostr.data.haus
//    relay.guggero.org no.str.cr soloco.nl yabu.me ... (Trystero's own list, see defaultRelayUrls).
//  - STUN (stun.l.google.com:19302 and :19305-style siblings, stun.cloudflare.com:3478): each browser asks
//    "which public address do I have?" so the two can reach each other. They see the IP address of
//    whoever asks, and nothing else. No TURN server is used: a strict firewall means trouble('network').
//  - After that the two browsers talk directly (WebRTC, encrypted), and the game data never leaves them.
//
// Who gets in: the link is enough to reach the door, not to come in. Friend and host prove to each other that they
// know the password (see `over`), nothing is handed to the game before that, ten wrong passwords end the link, and
// a second person with the right password is only let in when the first one no longer answers (a reloaded page).
//
// What can keep two people apart: browsers hide the address inside your own Wi-Fi behind a name, and on a Mac
// Chrome may only look such names up when System Settings, Privacy & Security, Local Network allows it.
import { proof, proofOk, secrets } from './key'

export type Trouble = 'password' | 'nobody' | 'full' | 'network' | 'relays'
export interface Meeting {
  send(bytes: Uint8Array): void // ordered, complete; what cannot go is kept until `lost`
  leave(): void // room left, listeners gone, nothing is sent any more
}

export const MAX_BYTES = 131_072
const HIGH_WATER = 256 * 1024
const WAIT_MS = 20_000
const FULL_MS = 25_000 // longer than a browser needs to notice that a page is gone (about 10 s)
const BLOCKED_MS = 8_000 // a first try may fail and the second one work
const PROVE_MS = 10_000 // how long somebody at the door has to prove the password
const DENY_MS = 2_000 // how long a friend who was told "wrong password" waits for somebody at the door who knows better
const ANSWER_MS = 1_500 // how long the friend who is in has to say "still here"
const APP = 'dominikos/dominikraft'
let met = 0 // meetings of this page so far
const PLACES = 4 // the two players and two more at the door, so a stranger with the link does not keep the friend out
const WRONG = 10 // wrong passwords per link
const HOLD = 64 // frames that may wait for their turn, and
const HOLD_BYTES = 2 * 1024 * 1024 // how many bytes together

const HELLO = 0 // role byte (0 host, 1 friend) and 16 fresh random bytes
const DATA = 1
const PROOF = 2 // friend to host: the friend's proof
const ACCEPT = 3 // host to friend: the proof was right, and the host's own proof
const DENY = 4 // host to friend: the proof was wrong
const FULL = 5 // host to friend: somebody else is playing, with a proof of its own
const ASK = 6 // host to the friend who is in: still here?
const HERE = 7 // the answer
const HEAD = 5 // tag byte + 4 byte counter
const FRESH = 16

/** Somebody at the door or in. Until the password is proved nothing they send reaches the game. */
interface Seat {
  step: 'new' | 'proving' | 'in' | 'out' // out: a stranger, whatever it says is ignored
  mine: Uint8Array // the fresh number we gave them
  timer?: ReturnType<typeof setTimeout>
  next: number // the next counter we may hand on
  held: Map<number, Uint8Array> // frames that came too early
  bytes: number // in `held`
  expect?: Uint8Array // friend: what the host has to prove to let us in, and
  full?: Uint8Array // to be believed that the place is taken
}

const te = new TextEncoder()
/** What a proof is made over. Both peer ids are in it, and Trystero ties those to the encrypted connection, so
 *  somebody in the middle cannot pass one side's proof on to the other. */
const over = (who: 'host' | 'friend' | 'full', host: string, friend: string, a: Uint8Array, b: Uint8Array): Uint8Array => {
  const head = te.encode(`dominikraft ${who} ${host} ${friend} `)
  const m = new Uint8Array(head.length + a.length + b.length)
  m.set(head)
  m.set(a, head.length)
  m.set(b, head.length + a.length)
  return m
}

export async function meet(
  role: 'host' | 'friend',
  key: string,
  password: string,
  on: {
    open(): void
    bytes(b: Uint8Array): void
    lost(): void
    ready(yes: boolean): void
    trouble(t: Trouble): void
  },
  relays?: string[],
): Promise<Meeting> {
  const [{ joinRoom, clearUserIdentity }, s] = await Promise.all([import('trystero'), secrets(key, password)])
  // Trystero ignores a page it was connected to for up to 23 s when that page comes back under the same name
  // (after a mistyped password, say), and a page keeps its name until it is reloaded. This gives it a new one.
  if (met++) void clearUserIdentity(APP).catch(() => {})
  const room = joinRoom(
    {
      appId: APP,
      // Only the link (KEY) is needed to get this far. The typed password is proved afterwards, over the
      // connection, because Trystero's own password check only tells the side that happens to be the answerer:
      // a friend with a wrong password would be told in about half of the tries and left waiting in the rest.
      password: s.link,
      maxUsers: PLACES,
      identity: 'none', // no stored identity, a new anonymous one for every page
      maxReceiveBytes: 1024 * 1024,
      relayConfig: { warnOnRelayFailure: false, ...(relays ? { urls: relays } : {}) },
    },
    s.room,
  )
  const action = room.makeAction<Uint8Array>('b')

  let closed = false
  let active: string | undefined // the one connected friend (or host), by peer id
  const seats = new Map<string, Seat>()
  let sentCount = 0 // counter of the next data frame we send to `active`
  let queue: Uint8Array[] = [] // payloads waiting
  let pending = 0 // bytes waiting or on their way
  let flying = false
  let round = 0 // who is at the other end: what was still on its way to the one before must not touch the queue
  let retry: ReturnType<typeof setTimeout> | undefined
  let readyNow = true
  let told = new Set<Trouble>()
  let wrong = 0 // wrong passwords so far
  const asked = new Set<() => void>() // waiting for HERE
  let wait: ReturnType<typeof setTimeout> | undefined
  let fullTimer: ReturnType<typeof setTimeout> | undefined
  let blockedTimer: ReturnType<typeof setTimeout> | undefined
  let crowd: ReturnType<typeof setTimeout> | undefined
  let denied: ReturnType<typeof setTimeout> | undefined
  const me = room.getSelf().then((x) => x.peerId)

  const guard = (f: () => void): void => {
    try {
      f()
    } catch (e) {
      console.error(e) // a mistake in the game must never stop the connection
    }
  }
  const tell = (t: Trouble): void => {
    if (closed || told.has(t)) return
    told.add(t)
    guard(() => on.trouble(t))
  }
  const ready = (): void => {
    const r = pending <= HIGH_WATER
    if (r !== readyNow) {
      readyNow = r
      if (!closed) guard(() => on.ready(r))
    }
  }
  const seat = (id: string): Seat => {
    let x = seats.get(id)
    if (!x) {
      x = { step: 'new', mine: crypto.getRandomValues(new Uint8Array(FRESH)), next: 0, held: new Map(), bytes: 0 }
      seats.set(id, x)
      if (role === 'host') x.timer = setTimeout(() => out(id), PROVE_MS)
    }
    return x
  }
  /** A stranger: nothing it sends counts any more. When only strangers fill the places the link is worth nothing. */
  const out = (id: string): void => {
    const x = seats.get(id)
    if (!x) return
    x.step = 'out'
    clearTimeout(x.timer)
    x.held.clear()
    x.bytes = 0
    if (role === 'host') {
      clearTimeout(crowd)
      crowd = setTimeout(() => {
        if (!active && [...seats.values()].filter((y) => y.step === 'out').length >= PLACES - 1) end('full')
      }, PROVE_MS) // a friend who mistyped is gone by then
    }
  }
  const end = (t: Trouble): void => {
    tell(t)
    stop()
  }
  const say = (id: string, tag: number, body: Uint8Array = new Uint8Array(0)): Promise<void> =>
    action.send(frame(tag, 0, body), { target: id }).then(() => {}, () => {})
  const frame = (tag: number, count: number, body: Uint8Array): Uint8Array => {
    const f = new Uint8Array(HEAD + body.length)
    f[0] = tag
    new DataView(f.buffer).setUint32(1, count >>> 0)
    f.set(body, HEAD)
    return f
  }

  // ---- sending: one frame in flight, in order, counted
  const pump = async (): Promise<void> => {
    if (flying || closed || !active || queue.length === 0) return
    flying = true
    const to = active
    const mine = round
    const body = queue[0]
    const f = frame(DATA, sentCount, body)
    try {
      await action.send(f, { target: to })
      if (closed || mine !== round) return
      queue.shift()
      sentCount++
      pending -= body.length
      ready()
      flying = false
      void pump()
    } catch {
      if (closed || mine !== round) return
      flying = false
      retry = setTimeout(() => void pump(), 250) // same frame, same counter: a copy is dropped by the other side
    }
  }

  // ---- receiving
  const deliver = (id: string, x: Seat): void => {
    for (;;) {
      const b = x.held.get(x.next)
      if (!b) return
      x.held.delete(x.next)
      x.bytes -= b.length
      x.next++
      if (closed || active !== id) return
      guard(() => on.bytes(b))
    }
  }
  const activate = (id: string, x: Seat): void => {
    active = id
    round++
    x.step = 'in'
    clearTimeout(x.timer)
    clearTimeout(wait)
    clearTimeout(fullTimer)
    clearTimeout(blockedTimer)
    clearTimeout(denied)
    fullTimer = blockedTimer = denied = undefined
    sentCount = 0
    flying = false
    told = new Set()
    guard(() => on.open())
    if (closed) return
    deliver(id, x)
    void pump()
  }
  const drop = (id: string): void => {
    clearTimeout(seats.get(id)?.timer)
    seats.delete(id)
    if (active !== id) return
    active = undefined
    round++
    flying = false
    clearTimeout(retry)
    queue = []
    pending = 0
    ready()
    if (!closed) guard(() => on.lost())
    if (!closed && wrong >= WRONG) end('password')
  }
  /** Is the friend who is in still there? A page that was closed or reloaded does not answer. */
  const stillHere = (id: string): Promise<boolean> =>
    new Promise((yes) => {
      const done = (here: boolean): void => {
        clearTimeout(t)
        asked.delete(heard)
        yes(here)
      }
      const heard = (): void => done(true)
      const t = setTimeout(() => done(false), ANSWER_MS)
      asked.add(heard)
      void say(id, ASK)
    })

  // host: somebody shows a proof. One try per connection, WRONG tries per link.
  const atTheDoor = async (id: string, x: Seat, body: Uint8Array): Promise<void> => {
    x.step = 'proving'
    clearTimeout(x.timer)
    if (wrong >= WRONG) return out(id)
    const theirs = body.slice(0, FRESH)
    const my = await me
    const [right, mine] = await Promise.all([
      proofOk(s.password, over('friend', my, id, x.mine, theirs), body.slice(FRESH)),
      proof(s.password, over('host', my, id, x.mine, theirs)),
    ])
    if (closed || seats.get(id) !== x) return
    if (!right) {
      wrong++
      out(id)
      await say(id, DENY)
      if (wrong >= WRONG && !active) end('password')
      return
    }
    while (active) {
      const old = active
      const here = await stillHere(old)
      if (closed || seats.get(id) !== x) return
      if (active !== old) continue
      if (here) {
        const full = await proof(s.password, over('full', my, id, x.mine, theirs))
        if (closed || seats.get(id) !== x) return
        void say(id, FULL, full)
        return out(id)
      }
      void say(old, FULL) // should that page wake up again, it learns that its place is taken
      drop(old)
      if (closed) return
    }
    void say(id, ACCEPT, mine)
    activate(id, x)
  }

  // `data` comes from the other browser: trust nothing about it
  const offData = action.onMessage((data, ctx) => {
    if (closed || !(data instanceof Uint8Array) || data.length < HEAD || data.length > HEAD + MAX_BYTES) return
    const id = ctx.peerId
    const tag = data[0]
    const x = tag === HELLO ? seat(id) : seats.get(id)
    if (!x || x.step === 'out') return
    const count = new DataView(data.buffer, data.byteOffset, data.byteLength).getUint32(1)
    const body = data.subarray(HEAD)

    if (tag === DATA) {
      // a friend may get the first bytes while it still checks the host's proof; a host never needs to wait
      if (active !== id && (role === 'host' || x.step !== 'proving')) return
      if (count < x.next || x.held.has(count)) return
      if (x.held.size >= HOLD || x.bytes + body.length > HOLD_BYTES) return active === id ? drop(id) : out(id)
      x.held.set(count, body.slice())
      x.bytes += body.length
      if (active === id) deliver(id, x)
    } else if (tag === HELLO) {
      if (x.step !== 'new') return
      if (body.length !== 1 + FRESH || body[0] !== (role === 'host' ? 1 : 0)) return out(id)
      if (role === 'host' || active) return
      x.step = 'proving'
      const theirs = body.slice(1)
      void me
        .then(async (my) => {
          const p = await proof(s.password, over('friend', id, my, theirs, x.mine))
          const all = new Uint8Array(FRESH + p.length)
          all.set(x.mine)
          all.set(p, FRESH)
          x.expect = over('host', id, my, theirs, x.mine)
          x.full = over('full', id, my, theirs, x.mine)
          if (!closed) void say(id, PROOF, all)
        })
        .catch(() => out(id))
    } else if (role === 'host') {
      if (tag === PROOF && x.step === 'new' && body.length === FRESH + 32) void atTheDoor(id, x, body.slice()).catch(() => out(id))
      else if (tag === HERE && active === id) {
        for (const heard of [...asked]) heard()
      }
    } else if (tag === ASK) {
      if (active === id) void say(id, HERE)
    } else if (tag === ACCEPT) {
      if (x.step !== 'proving' || active || !x.expect) return
      void proofOk(s.password, x.expect, body.slice())
        .then((right) => {
          if (closed || active || seats.get(id) !== x || x.step !== 'proving') return
          if (right) activate(id, x)
          else out(id) // it does not know the password: not our friend's game
        })
        .catch(() => out(id))
    } else if (tag === DENY) {
      if (x.step !== 'proving' || active) return
      out(id)
      // Somebody who has only the link can say this too: whoever else is at the door gets a moment to answer.
      if ([...seats.values()].every((y) => y.step === 'out')) end('password')
      else denied ??= setTimeout(() => { if (!closed && !active) end('password') }, DENY_MS)
    } else if (tag === FULL) {
      if (active === id) {
        drop(id)
        if (!closed) end('full')
      } else if (x.step === 'proving' && !active && x.full) {
        void proofOk(s.password, x.full, body.slice())
          .then((right) => {
            if (closed || active || seats.get(id) !== x) return
            if (right) end('full')
            else out(id)
          })
          .catch(() => out(id))
      }
    }
  })

  const offJoin = room.onPeerJoin(({ peerId }) => {
    if (closed) return
    const hello = new Uint8Array(1 + FRESH)
    hello[0] = role === 'host' ? 0 : 1
    hello.set(seat(peerId).mine, 1)
    void say(peerId, HELLO, hello)
  })
  const offLeave = room.onPeerLeave(({ peerId }) => {
    if (!closed) drop(peerId)
  })
  const offError = room.onError((e) => {
    if (closed) return
    if (e.code === 'decrypt-failed') {
      // someone outside the link tried the room: nothing to tell
    } else if (e.code === 'room-full') {
      // Every place is taken, perhaps by pages that were just closed and are not noticed yet: Trystero goes on
      // trying, so wait before saying it.
      if (role === 'friend' && !active && fullTimer === undefined) {
        clearTimeout(wait) // somebody is there, so "nobody" would be wrong
        fullTimer = setTimeout(() => {
          if (!closed && !active) end('full')
        }, FULL_MS)
      }
    } else if (e.code === 'peer-connect-failed') {
      if (!active && blockedTimer === undefined) {
        blockedTimer = setTimeout(() => {
          blockedTimer = undefined
          if (!active) tell('network')
        }, BLOCKED_MS)
      }
    } else if (e.code === 'relay-failed') {
      tell('relays')
    }
  })

  // a friend who finds nobody says so after 20 s, and goes on looking
  const look = (): void => {
    wait = setTimeout(() => {
      if ([...seats.values()].some((x) => x.step !== 'out')) look() // somebody is just being let in
      else tell('nobody')
    }, WAIT_MS)
  }
  if (role === 'friend') look()

  function stop(): void {
    if (closed) return
    closed = true
    clearTimeout(wait)
    clearTimeout(fullTimer)
    clearTimeout(blockedTimer)
    clearTimeout(crowd)
    clearTimeout(denied)
    clearTimeout(retry)
    for (const heard of [...asked]) heard()
    for (const x of seats.values()) clearTimeout(x.timer)
    offData()
    offJoin()
    offLeave()
    offError()
    queue = []
    pending = 0
    seats.clear()
    active = undefined
    void room.leave().catch(() => {})
  }

  return {
    send(bytes) {
      if (closed || !active) return
      if (bytes.length > MAX_BYTES) throw new RangeError('a message to the friend is too long')
      queue.push(bytes.slice())
      pending += bytes.length
      ready()
      void pump()
    },
    leave: stop,
  }
}
