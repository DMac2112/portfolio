// Full screen and landscape for the phone. Every call may fail quietly: a browser that says no is not an error.
type Lockable = ScreenOrientation & { lock?: (o: string) => Promise<void> }
type Prefixed = Document & { webkitFullscreenElement?: Element | null; webkitExitFullscreen?: () => Promise<void> | void }
type PrefixedElement = HTMLElement & { webkitRequestFullscreen?: () => Promise<void> | void }

export const isIPhone = (): boolean => /iPhone|iPod/.test(navigator.userAgent)

/** Opened from the home screen, so the browser's own bars are already gone. */
export const onHomeScreen = (): boolean =>
  matchMedia('(display-mode: standalone)').matches || matchMedia('(display-mode: fullscreen)').matches ||
  (navigator as Navigator & { standalone?: boolean }).standalone === true

/** The page can ask for full screen. iPhone Safari cannot, and a home screen app already is. */
export const canFullscreen = (): boolean =>
  !isIPhone() && !onHomeScreen() && (document.fullscreenEnabled || 'webkitRequestFullscreen' in document.documentElement)

export const isFullscreen = (): boolean =>
  !!(document.fullscreenElement || (document as Prefixed).webkitFullscreenElement)

/** Call it inside a tap or a key press: browsers refuse it anywhere else. */
export async function enter(): Promise<void> {
  const el = document.documentElement as PrefixedElement
  try {
    if (el.requestFullscreen) await el.requestFullscreen({ navigationUI: 'hide' })
    else await el.webkitRequestFullscreen?.()
  } catch { return }
  try { await (screen.orientation as Lockable).lock?.('landscape') } catch { /* a desktop has nothing to turn */ }
}

export async function leave(): Promise<void> {
  try { (screen.orientation as Lockable).unlock?.() } catch { /* nothing locked */ }
  try {
    if (document.exitFullscreen) await document.exitFullscreen()
    else await (document as Prefixed).webkitExitFullscreen?.()
  } catch { /* already out */ }
}
