// The friend's side of Play together: the friend() object and its pieces (the owner, the Join a friend panel,
// the "Leave" panel over the still picture). Loaded with import() only when __TOGETHER__ is on, on the play page.
// Panels only draw friend().state and call its methods; the sentences come from together.ts.
import { useEffect, useRef, useState } from 'react'
import './panels.css'
import { accountFor, GUEST, MAX_NAME, PICTURES, signIn } from '../../../users'
import { canFullscreen, enter, isFullscreen } from '../fullscreen'
import type { Event, Hud, Options, Session } from '../session'
import { join as doorJoin, loadKeys, loadMeet } from './door'
import { macLine } from './mac'
import { tapToPlayEntersFullscreen } from './phone'
import { friend as makeFriend, text, type FriendState } from './together'
import type { Who } from '../people'

type Friend = ReturnType<typeof makeFriend>
/** What the game keeps while the join page is open: the friend() object and its latest state. */
export interface FriendHandle { friend: Friend; state: FriendState }

/** What the game lends so that a joined session can take the place of the title's picture. */
export interface Stage {
  canvas(): HTMLCanvasElement | null
  options(): Options
  event(e: Event): void
  hud(h: Hud): void
  stats(s: string): void
  begin(): void // the picture behind goes away; the visit starts
  attach(s: Session): void
}

const tab = {
  getItem: (k: string) => { try { return sessionStorage.getItem(k) } catch { return null } },
  setItem: (k: string, v: string) => { try { sessionStorage.setItem(k, v) } catch { /* stays in memory only */ } },
  removeItem: (k: string) => { try { sessionStorage.removeItem(k) } catch { /* nothing to remove */ } },
}
const clock = {
  now: () => Date.now(),
  setTimeout: (f: () => void, ms: number) => window.setTimeout(f, ms),
  clearTimeout: (t: unknown) => window.clearTimeout(t as number),
}

/** Owns friend() while the join page is open. Draws nothing. */
export function FriendHost({ stage, onHandle }: { stage: Stage; onHandle: (h: FriendHandle | null) => void }) {
  const latest = useRef({ stage, onHandle })
  latest.current = { stage, onHandle }
  const [state, setState] = useState<FriendState>({ panel: 'form' })
  const made = useRef<Friend>()
  made.current ??= makeFriend({
    loadMeet, loadKeys, clock, toast: () => {}, show: s => setState(s as FriendState),
    sessionStorage: tab,
    replaceHash: () => { try { history.replaceState(null, '', location.pathname + location.search) } catch { /* the key stays visible */ } },
    wakeLock: typeof navigator !== 'undefined' && 'wakeLock' in navigator ? { request: () => navigator.wakeLock.request('screen') } : undefined,
    onVisible: f => {
      const g = () => { if (document.visibilityState === 'visible') f() }
      document.addEventListener('visibilitychange', g)
      return () => document.removeEventListener('visibilitychange', g)
    },
    door: { join: (name, send, happen) => {
      const s = latest.current.stage
      const canvas = s.canvas()
      if (!canvas) throw new Error('no canvas')
      s.begin()
      const r = doorJoin(canvas, s.options(), name, send, happen, s.event, s.hud, s.stats)
      s.attach(r.session)
      return r.line
    } },
  })
  const f = made.current
  useEffect(() => { latest.current.onHandle({ friend: f, state }) }, [f, state])
  useEffect(() => {
    void f.start(location.hash)
    return () => { latest.current.onHandle(null); try { f.cancel() } catch { /* already gone */ } }
  }, [f])
  return null
}

/** The page "Join a friend", also its way and its problems. Lives in the place of the title menu. */
export function FriendPanel({ handle, who, touch, back }: { handle: FriendHandle; who: Who; touch: boolean; back: () => void }) {
  const { friend: f, state: s } = handle
  const [name, setName] = useState(who.id === GUEST.id ? '' : who.name)
  const [password, setPassword] = useState('')
  const ref = useRef<HTMLDivElement>(null)
  const nameField = useRef<HTMLInputElement>(null)
  const pwField = useRef<HTMLInputElement>(null)
  useEffect(() => {
    if (s.panel === 'form') {
      const want = s.focus === 'name' ? nameField : s.focus === 'password' ? pwField : name.trim() ? pwField : nameField
      want.current?.focus({ preventScroll: true })
      if (s.focus) want.current?.select()
    } else ref.current?.querySelector<HTMLElement>('button')?.focus({ preventScroll: true })
  }, [s]) // eslint-disable-line react-hooks/exhaustive-deps

  const join = () => {
    const typed = name.trim()
    if (!typed || !password) return
    // Remembered like on the title. A browser with five names takes this one for this visit only.
    if (typed !== who.name) { const user = accountFor(typed, PICTURES[0]); if (user) signIn(user) }
    if (tapToPlayEntersFullscreen({ page: __PAGE__, touch, canFullscreen: canFullscreen() }) && !isFullscreen()) void enter()
    f.join(typed, password)
  }

  if (s.panel === 'form') return <form className="dk-panel dk-ask dk-tg" data-dk="join-form" onSubmit={e => { e.preventDefault(); join() }}>
    <h2>Join a friend</h2>
    {s.note && <p role="alert" data-dk="note">{s.note}</p>}
    <label>Your name
      <input ref={nameField} name="name" data-dk="name" value={name} maxLength={MAX_NAME} autoComplete="off"
        onChange={e => setName(e.target.value)}/></label>
    <label>Password
      <input ref={pwField} name="password" data-dk="password" value={password} autoCapitalize="none" autoComplete="off"
        autoCorrect="off" spellCheck={false} onChange={e => setPassword(e.target.value)}/></label>
    <button className="dk-go" data-dk="join" disabled={!name.trim() || !password}>Join</button>
    <button type="button" data-dk="back" onClick={back}>Back</button>
  </form>

  if (s.panel === 'looking' || s.panel === 'getting') {
    const mac = s.panel === 'looking' && s.note === text('network') ? macLine() : undefined
    return <div className="dk-panel dk-ask dk-tg" ref={ref} data-dk={s.panel}>
      <h2>{text(s.panel)}</h2>
      {s.panel === 'looking' && s.note && <p role="status" data-dk="note">{s.note}</p>}
      {mac && <p>{mac}</p>}
      <button onClick={() => f.cancel()}>Cancel</button>
    </div>
  }

  if (s.panel === 'problem') return <div className="dk-panel dk-ask dk-tg" ref={ref} data-dk="problem">
    <h2>Join a friend</h2>
    <p role="alert" data-dk="note">{s.text}</p>
    {s.reload
      ? <button className="dk-go" data-dk="reload" onClick={() => location.reload()}>Reload</button>
      : s.text !== text('youRemoved') && <button className="dk-go" data-dk="again" onClick={() => { void f.start(location.hash) }}>Try again</button>}
    <button data-dk="back" className={s.reload || s.text === text('youRemoved') ? 'dk-go' : undefined} onClick={back}>Back</button>
  </div>

  return null
}

/** Over the still picture: the connection is gone for a while, or the friend has been quiet for long. */
export function FriendOverlay({ handle, leave }: { handle: FriendHandle; leave: () => void }) {
  const s = handle.state
  const ref = useRef<HTMLDivElement>(null)
  const shown = s.panel === 'gone' || (s.panel === 'quiet' && s.leave)
  useEffect(() => { if (shown) ref.current?.querySelector<HTMLElement>('button')?.focus({ preventScroll: true }) }, [shown])
  if (!shown) return null
  return <div className="dk-screen dk-gone"><div className="dk-panel dk-ask dk-tg" ref={ref} data-dk="gone">
    <p role="status">{s.text}</p>
    <button className="dk-go" data-dk="leave" onClick={leave}>Leave</button>
  </div></div>
}
