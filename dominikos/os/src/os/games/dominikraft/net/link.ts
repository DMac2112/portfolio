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
import { proof, proofOk, secrets } from './key'

export type Trouble = 'password' | 'nobody' | 'full' | 'network' | 'relays'
export interface Meeting {
  send(bytes: Uint8Array): void // ordered, complete; what cannot go is kept until `lost`
  leave(): void // room left, listeners gone, nothing is sent any more
}

export const MAX_BYTES = 131_072
const HIGH_WATER = 256 * 1024
const WAIT_MS = 20_000
const FULL_MS = 25_000 // longer than a host needs to notice that a page is gone (about 10 s)
const HELLO = 0 // body: role byte (0 host, 1 friend), from the host 16 more bytes: a fresh number to prove against
const DATA = 1
const PROOF = 2 // friend to host: the password proof over that number
const ACCEPT = 3 // host to friend: the proof was right
const DENY = 4 // host to friend: the proof was wrong
const HEAD = 5 // tag byte + 4 byte counter

interface Seat {
  role?: 'host' | 'friend'
  nonce?: Uint8Array // the number we gave this peer (host side)
  next: number // the next counter we may hand on
  held: Map<number, Uint8Array> // frames that came too early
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
  const [{ joinRoom }, s] = await Promise.all([import('trystero'), secrets(key, password)])
  const room = joinRoom(
    {
      appId: 'dominikos/dominikraft',
      // Only the link (KEY) is needed to get this far. The typed password is proved afterwards, over the
      // connection, because Trystero's own password check only tells the side that happens to be the answerer:
      // a friend with a wrong password would be told in about half of the tries and left waiting in the rest.
      password: s.link,
      maxUsers: 2,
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
  let retry: ReturnType<typeof setTimeout> | undefined
  let readyNow = true
  let told = new Set<Trouble>()
  let wait: ReturnType<typeof setTimeout> | undefined
  let fullTimer: ReturnType<typeof setTimeout> | undefined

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
    if (!x) seats.set(id, (x = { next: 0, held: new Map() }))
    return x
  }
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
    const body = queue[0]
    const f = frame(DATA, sentCount, body)
    try {
      await action.send(f, { target: to })
      if (closed || active !== to) return
      queue.shift()
      sentCount++
      pending -= body.length
      ready()
      flying = false
      void pump()
    } catch {
      flying = false
      if (closed || active !== to) return
      retry = setTimeout(() => void pump(), 250) // same frame, same counter: a copy is dropped by the other side
    }
  }

  // ---- receiving
  const deliver = (id: string, x: Seat): void => {
    for (;;) {
      const b = x.held.get(x.next)
      if (!b) return
      x.held.delete(x.next)
      x.next++
      if (closed || active !== id) return
      guard(() => on.bytes(b))
    }
  }
  const activate = (id: string): void => {
    if (active === id) return
    if (active) drop(active)
    active = id
    sentCount = 0
    flying = false
    told = new Set()
    guard(() => on.open())
    if (closed) return
    deliver(id, seat(id))
    void pump()
  }
  const drop = (id: string): void => {
    seats.delete(id)
    if (active !== id) return
    active = undefined
    flying = false
    clearTimeout(retry)
    queue = []
    pending = 0
    ready()
    if (!closed) guard(() => on.lost())
  }

  // `data` comes from the other browser: trust nothing about it
  const offData = action.onMessage((data, ctx) => {
    if (closed || !(data instanceof Uint8Array) || data.length < HEAD || data.length > HEAD + MAX_BYTES) return
    const id = ctx.peerId
    const x = seat(id)
    const count = new DataView(data.buffer, data.byteOffset, data.byteLength).getUint32(1)
    const body = data.subarray(HEAD)
    if (data[0] === HELLO) {
      const r = body[0]
      if ((r !== 0 && r !== 1) || body.length !== (r === 0 ? 17 : 1)) return
      x.role = r === 0 ? 'host' : 'friend'
      // two pages with the same role must not connect to each other
      if (x.role === role) return
      if (role === 'friend') {
        const nonce = body.slice(1)
        void proof(s.password, nonce).then((p) => {
          if (!closed) action.send(frame(PROOF, 0, p), { target: id }).catch(() => {})
        })
      }
    } else if (data[0] === PROOF) {
      if (role !== 'host' || x.role !== 'friend' || !x.nonce) return
      const nonce = x.nonce
      x.nonce = undefined // one try per number
      void proofOk(s.password, nonce, body.slice()).then((ok) => {
        if (closed || !seats.has(id)) return
        action.send(frame(ok ? ACCEPT : DENY, 0, new Uint8Array(0)), { target: id }).catch(() => {})
        if (ok) activate(id)
      })
    } else if (data[0] === ACCEPT) {
      if (role === 'friend' && x.role === 'host') activate(id)
    } else if (data[0] === DENY) {
      if (role === 'friend' && x.role === 'host' && !active) {
        tell('password')
        stop()
      }
    } else if (data[0] === DATA) {
      if (count < x.next || x.held.size > 4096) return
      x.held.set(count, data.slice(HEAD))
      if (active === id) deliver(id, x)
    }
  })

  const offJoin = room.onPeerJoin(({ peerId }) => {
    if (closed) return
    const x = seat(peerId)
    const hello = role === 'host' ? Uint8Array.of(0, ...(x.nonce = crypto.getRandomValues(new Uint8Array(16)))) : Uint8Array.of(1)
    action.send(frame(HELLO, 0, hello), { target: peerId }).catch(() => {})
  })
  const offLeave = room.onPeerLeave(({ peerId }) => {
    if (!closed) drop(peerId)
  })
  const offError = room.onError((e) => {
    if (closed) return
    if (e.code === 'decrypt-failed') {
      // someone outside the link tried the room: nothing to tell
    } else if (e.code === 'room-full') {
      // Two seats. A friend who came back may meet its own ghost for a few seconds (the host has not yet
      // noticed that the old page is gone), so wait for the seat before telling a stranger it is full.
      if (!active && Object.keys(room.getPeers()).length === 0 && fullTimer === undefined) {
        clearTimeout(wait) // somebody is there, so "nobody" would be wrong
        fullTimer = setTimeout(() => {
          if (!closed && !active) {
            tell('full')
            stop()
          }
        }, FULL_MS)
      }
    } else if (e.code === 'peer-connect-failed') {
      if (!active) tell('network')
    } else if (e.code === 'relay-failed') {
      tell('relays')
    }
  })

  // a friend who finds nobody says so after 20 s, and goes on looking
  wait = role === 'friend' ? setTimeout(() => {
    if (!closed && !active && seats.size === 0) tell('nobody')
  }, WAIT_MS) : undefined

  function stop(): void {
    if (closed) return
    closed = true
    clearTimeout(wait)
    clearTimeout(fullTimer)
    clearTimeout(retry)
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
      if (closed || !(bytes instanceof Uint8Array) || bytes.length > MAX_BYTES) return
      queue.push(bytes.slice())
      pending += bytes.length
      ready()
      void pump()
    },
    leave: stop,
  }
}
