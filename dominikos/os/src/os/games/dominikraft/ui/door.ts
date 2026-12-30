// The one place that reaches the network parts (net/link.ts, net/key.ts, Session.together, Session.join).
// Only the panels import this file, and only through import(), so a build without __TOGETHER__ has none of it.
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
  return (await import('../net/link')).meet as Meet
}

export async function loadKeys(): Promise<Keys> {
  const d = dev()?.__keys
  if (d) return d
  const m = await import('../net/key')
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
