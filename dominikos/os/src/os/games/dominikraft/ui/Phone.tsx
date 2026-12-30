import { useEffect, useRef, useState } from 'react'
import { enter, isFullscreen } from '../fullscreen'
import { rememberTip } from './phone'

/** "Full screen" for the tools row, top right. Show it only when showFullscreenButton says so; it hides itself while full. */
export function FullscreenButton() {
  const [full, setFull] = useState(isFullscreen)
  useEffect(() => {
    const sync = () => setFull(isFullscreen())
    document.addEventListener('fullscreenchange', sync)
    document.addEventListener('webkitfullscreenchange', sync)
    return () => {
      document.removeEventListener('fullscreenchange', sync)
      document.removeEventListener('webkitfullscreenchange', sync)
    }
  }, [])
  if (full) return null
  return <button onClick={() => { void enter() }}>Full screen</button>
}

/** Once, on an iPhone in Safari with no worlds yet. */
export function HomeScreenTip({ onDone }: { onDone: () => void }) {
  const go = useRef<HTMLButtonElement>(null)
  useEffect(() => { go.current?.focus() }, [])
  return <div className="dk-panel">
    <h2>Play on the whole screen</h2>
    <p>Tap Share, then Add to Home Screen, and open Dominikraft from there.</p>
    <p>Worlds stay where you make them, so do this before you build.</p>
    <button ref={go} className="dk-go" onClick={() => { rememberTip(); onDone() }}>Not now</button>
  </div>
}

/** On the title in DominikOS on a phone: opens the page of its own. */
export function PlayLink() {
  return <a className="dk-playlink" href="/os/play/">Play on the whole screen</a>
}
