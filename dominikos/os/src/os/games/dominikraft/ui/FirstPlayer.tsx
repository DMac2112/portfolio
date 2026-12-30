// The first player's side of Play together: the host() object and its three pieces (the owner that keeps it
// for the whole visit, the pause-menu button, the panel). Loaded with import() only when __TOGETHER__ is on.
// Panels only draw host().state and call its methods; the sentences come from together.ts.
import { useEffect, useRef, useState } from 'react'
import './panels.css'
import type { Session } from '../session'
import { keepBefore } from '../saves'
import { together as door, loadKeys, loadMeet } from './door'
import { macLine } from './mac'
import { host as makeHost, type HostState } from './together'

type Host = ReturnType<typeof makeHost>
/** What the game keeps while a world is open: the host() object and its latest state. */
export interface Handle { host: Host; state: HostState }

const store = {
  getItem: (k: string) => { try { return localStorage.getItem(k) } catch { return null } },
  setItem: (k: string, v: string) => { try { localStorage.setItem(k, v) } catch { /* this visit only */ } },
  removeItem: (k: string) => { try { localStorage.removeItem(k) } catch { /* nothing to remove */ } },
}
const clock = {
  now: () => Date.now(),
  setTimeout: (f: () => void, ms: number) => window.setTimeout(f, ms),
  clearTimeout: (t: unknown) => window.clearTimeout(t as number),
}

/** Owns host() for one open world. Draws nothing. Closing the world ends the room. */
export function TogetherHost({ worldId, session, touch, toast, onHandle }: {
  worldId: string
  session: () => Session | undefined
  touch: boolean
  toast: (t: string) => void
  onHandle: (h: Handle | null) => void
}) {
  const latest = useRef({ session, touch, toast, onHandle })
  latest.current = { session, touch, toast, onHandle }
  const [state, setState] = useState<HostState>({ panel: 'closed' })
  const made = useRef<Host>()
  made.current ??= makeHost({
    worldId, storage: store, clock, loadMeet, loadKeys,
    toast: t => latest.current.toast(t),
    show: s => setState(s as HostState),
    saves: { saved: () => latest.current.session()?.saved() ?? Promise.resolve(false), keepBefore },
    door: { together: (send, happen) => {
      const s = latest.current.session()
      if (!s) throw new Error('no session')
      return door(s, send, happen)
    } },
    clipboard: typeof navigator !== 'undefined' && navigator.clipboard ? { writeText: t => navigator.clipboard.writeText(t) } : undefined,
    share: touch && typeof navigator !== 'undefined' && typeof navigator.share === 'function'
      ? l => navigator.share({ url: l }) : undefined,
    wakeLock: typeof navigator !== 'undefined' && 'wakeLock' in navigator ? { request: () => navigator.wakeLock.request('screen') } : undefined,
    onVisible: f => {
      const g = () => { if (document.visibilityState === 'visible') f() }
      document.addEventListener('visibilitychange', g)
      return () => document.removeEventListener('visibilitychange', g)
    },
  })
  const h = made.current
  useEffect(() => { latest.current.onHandle({ host: h, state }) }, [h, state])
  useEffect(() => () => {
    latest.current.onHandle(null)
    try { h.stop() } catch { /* the game is already gone */ }
  }, [h])
  return null
}

/** The pause-menu button, above "Keep this world as a file". */
export function TogetherButton({ handle, open }: { handle: Handle; open: () => void }) {
  const s = handle.state
  const label = s.panel === 'here' ? `Playing with ${s.name}` : s.panel === 'waiting' ? 'Waiting for your friend…' : 'Play together'
  return <button data-dk="together" onClick={() => { void handle.host.openPanel(); open() }}>{label}</button>
}

/** First field or button gets the focus whenever the picture changes. */
function useFocusOn<T extends HTMLElement>(key: string) {
  const ref = useRef<T>(null)
  useEffect(() => { ref.current?.querySelector<HTMLElement>('input:not([readonly]),button')?.focus({ preventScroll: true }) }, [key])
  return ref
}

const SHORT = 4
export function TogetherPanel({ handle, back, play, touch }: { handle: Handle; back: () => void; play: () => void; touch: boolean }) {
  const { host: h, state: s } = handle
  const ref = useFocusOn<HTMLFormElement>(s.panel + ('why' in s ? s.why : ''))
  const [typed, setTyped] = useState<string | undefined>()
  const lastPw = useRef('')
  const password = s.panel === 'offer' ? typed ?? s.password : lastPw.current
  const canShare = touch && typeof navigator !== 'undefined' && typeof navigator.share === 'function'
  const send = (pw: string) => {
    lastPw.current = pw
    if (canShare) h.sendLink(pw, true); else h.copyLink(pw)
  }
  // Same link again if the password is at hand, else back to the offer, where the remembered one is filled in.
  const again = () => {
    if (!lastPw.current) { h.newLink(); setTyped(undefined); return }
    if (s.panel === 'problem' && s.why === 'save') h.newLink()
    send(lastPw.current)
  }
  const leaveRoom = () => { h.stop(); setTyped(undefined); back() }
  const mac = s.panel === 'problem' && s.why === 'network' ? macLine() : undefined
  const sendLabel = canShare ? 'Send link' : 'Copy link'
  const stop = <button type="button" data-dk="stop" onClick={leaveRoom}>Stop playing together</button>
  const form = (children: React.ReactNode, submit?: () => void) =>
    <form className="dk-panel dk-ask dk-tg" ref={ref} onSubmit={e => { e.preventDefault(); submit?.() }}>{children}</form>

  if (s.panel === 'closed') return null

  if (s.panel === 'offer') return form(<>
    <h2>Play together</h2>
    <p>Send this link to a friend and tell them the password. They stand next to you a moment later.</p>
    <label>Password
      <input data-dk="password" value={password} onChange={e => setTyped(e.target.value)} autoCapitalize="none" autoComplete="off"
        autoCorrect="off" spellCheck={false} minLength={SHORT} aria-describedby="dk-pw-hint"/></label>
    <small className="dk-note" id="dk-pw-hint">Pick a word you use nowhere else.</small>
    <p>Only play with people you know: your two browsers connect directly.</p>
    <button className="dk-go" data-dk="copy" disabled={password.length < SHORT}>{sendLabel}</button>
    <button type="button" onClick={() => { h.stop(); setTyped(undefined); back() }}>Back</button>
  </>, () => send(password))

  if (s.panel === 'waiting') return form(<Waiting s={s} sendLabel={sendLabel} send={() => send(s.password)}
    h={h} play={play} stop={stop}/>)

  if (s.panel === 'here') return form(<>
    <h2>{s.name} is here.</h2>
    <div className="dk-tg-actions">
      <button type="button" className="dk-go" onClick={play}>Keep playing</button>
      <button type="button" onClick={() => h.remove()}>Remove {s.name}</button>
      {stop}
    </div>
  </>)

  // A problem. One sentence, then what can be done about it.
  const kept = s.roomKept
  return form(<>
    <h2>{s.why === 'taken' ? 'Somebody else is trying your link.' : 'Play together'}</h2>
    <p role="alert">{s.text}</p>
    {mac && <p>{mac}</p>}
    {s.why === 'save' && <button type="button" className="dk-go" onClick={again}>Try again</button>}
    {s.why === 'save' && <button type="button" onClick={back}>Back</button>}
    {(s.why === 'network' || s.why === 'relays') && kept && <>
      <button type="button" className="dk-go" onClick={again}>Try again</button>
      <button type="button" onClick={play}>Keep playing</button>
      {stop}
    </>}
    {(s.why === 'taken' || s.why === 'removed' || s.why === 'broken') && <>
      <button type="button" className="dk-go" onClick={() => { h.newLink(); setTyped(undefined) }}>New link</button>
      {s.why === 'taken' ? stop : <button type="button" onClick={play}>Keep playing</button>}
    </>}
    {s.why === 'missing' && <button type="button" className="dk-go" onClick={back}>Back</button>}
  </>)
}

function Waiting({ s, sendLabel, send, h, play, stop }: {
  s: Extract<HostState, { panel: 'waiting' }>
  sendLabel: string
  send: () => void
  h: Host
  play: () => void
  stop: React.ReactNode
}) {
  // The copy answers a moment after the click. Only when it stays refused is the link shown to copy by hand.
  const [late, setLate] = useState(false)
  useEffect(() => {
    setLate(false)
    if (s.copied) return
    const t = window.setTimeout(() => setLate(true), 700)
    return () => window.clearTimeout(t)
  }, [s.copied, s.link])
  const field = useRef<HTMLInputElement>(null)
  const showLink = late && !s.copied
  useEffect(() => { if (showLink) { field.current?.focus({ preventScroll: true }); field.current?.select() } }, [showLink])
  return <>
    <h2>Waiting for your friend…</h2>
    {s.copied && <p role="status">Link copied.</p>}
    {showLink && <label>Copy this link by hand
      <input ref={field} data-dk="link" readOnly value={s.link} onFocus={e => e.currentTarget.select()}/></label>}
    <p>Password</p>
    <strong className="dk-word" data-dk="word">{s.password}</strong>
    <div className="dk-tg-actions">
      <button type="button" data-dk="copy" onClick={send}>{sendLabel}</button>
      <button type="button" className="dk-go" onClick={play}>Keep playing</button>
      <button type="button" onClick={() => h.newLink()}>New link</button>
      {stop}
    </div>
  </>
}
