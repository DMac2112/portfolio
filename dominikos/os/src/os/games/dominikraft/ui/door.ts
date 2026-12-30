// The one place that reaches parts which may be missing from a build (net/link.ts, net/key.ts,
// Session.together, Session.join). import.meta.glob gives {} for an absent file, so this compiles either way.
// Nothing here runs at import time except defining functions.
import type { Happening, Line, Meet } from '../net/line'
import { Session } from '../session'

export interface Keys {
  newKey(): string
  keyIn(hash: string): string | undefined
  linkFor(key: string): string
  twoWords(): string
}

type Dev = { __meet?: Meet; __keys?: Keys; __door?: { together?: Function; join?: Function } }
const dev = (): Dev | undefined => (import.meta.env.DEV ? (window as unknown as Dev) : undefined)

export async function loadMeet(): Promise<Meet> {
  const d = dev()?.__meet
  if (d) return d
  const f = import.meta.glob('../net/link.ts')['../net/link.ts']
  if (!f) throw new Error('Play together is not in this build yet: net/link.ts is missing')
  return ((await f()) as { meet: Meet }).meet
}

export async function loadKeys(): Promise<Keys> {
  const d = dev()?.__keys
  if (d) return d
  const f = import.meta.glob('../net/key.ts')['../net/key.ts']
  if (!f) throw new Error('Play together is not in this build yet: net/key.ts is missing')
  const m = (await f()) as Keys
  return { newKey: m.newKey, keyIn: m.keyIn, linkFor: m.linkFor, twoWords: m.twoWords }
}

type Send = (b: Uint8Array) => void
type Happen = (h: Happening) => void

export function together(session: Session, send: Send, happen: Happen): Line {
  const f = dev()?.__door?.together ?? (session as unknown as { together?: unknown }).together
  if (typeof f !== 'function') throw new Error('door missing: Session.together')
  return f.call(session, send, happen) as Line
}

export function join(
  canvas: HTMLCanvasElement,
  options: unknown,
  who: unknown,
  send: Send,
  happen: Happen,
  event: unknown,
  hud: unknown,
  stats: unknown,
): { session: Session; line: Line } {
  const f = dev()?.__door?.join ?? (Session as unknown as { join?: unknown }).join
  if (typeof f !== 'function') throw new Error('door missing: Session.join')
  return f.call(Session, canvas, options, who, send, happen, event, hud, stats) as { session: Session; line: Line }
}
