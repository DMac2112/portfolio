import { useEffect, useRef, useState } from 'react'
import { I } from '../core/items'
import { MILESTONES, type Milestone } from '../core/milestones'
import { BlockIcon } from './Blocks'

const BY_ID = new Map<string, Milestone>(MILESTONES.map((m) => [m.id, m]))

export function MilestoneToast({ done, touch }: { done?: string[]; touch: boolean }) {
  const seen = useRef<Set<string>>()
  const [queue, setQueue] = useState<Milestone[]>([])

  useEffect(() => {
    if (!done) {
      seen.current = undefined
      setQueue([])
      return
    }
    if (!seen.current) {
      seen.current = new Set(done)
      return
    }
    const fresh: Milestone[] = []
    for (const id of done) {
      if (!seen.current.has(id)) {
        seen.current.add(id)
        const m = BY_ID.get(id)
        if (m) fresh.push(m)
      }
    }
    if (fresh.length) setQueue((q) => [...q, ...fresh])
  }, [done])

  const current = queue[0]
  useEffect(() => {
    if (!current) return
    const timer = window.setTimeout(() => setQueue((q) => q.slice(1)), 3800)
    return () => window.clearTimeout(timer)
  }, [current])

  if (!current) return null
  return (
    <div className={'dk-toast' + (touch ? ' dk-toast-touch' : '')} role="status" aria-live="polite">
      <BlockIcon id={I[current.icon]} />
      <div>
        <strong>{current.name}</strong>
        <small>{current.line}</small>
      </div>
    </div>
  )
}

export function MilestoneList({ done, back }: { done: string[]; back: () => void }) {
  const set = new Set(done)
  return (
    <div className="dk-panel dk-goals">
      <h2>Goals · {set.size}/{MILESTONES.length}</h2>
      <div className="dk-goal-list">
        {MILESTONES.map((m) => {
          const ok = set.has(m.id)
          return (
            <div key={m.id} className={'dk-goal' + (ok ? ' dk-goal-done' : '')}>
              <BlockIcon id={I[m.icon]} />
              <div>
                <strong>{m.name}</strong>
                <small>{m.line}</small>
              </div>
              <span>{ok ? 'Done' : 'Open'}</span>
            </div>
          )
        })}
      </div>
      <button className="dk-go" onClick={back}>Back</button>
    </div>
  )
}
