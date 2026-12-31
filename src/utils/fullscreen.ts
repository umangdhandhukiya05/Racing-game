// Full screen for the race. iPhone Safari has no full screen for web pages, so these do nothing
// there; adding the game to the Home Screen is the only way to hide the browser bars.
type FullscreenDocument = Document & {
  webkitFullscreenElement?: Element | null
  webkitExitFullscreen?: () => Promise<void> | void
}
type FullscreenRoot = HTMLElement & {
  webkitRequestFullscreen?: () => Promise<void> | void
}
type LockableOrientation = ScreenOrientation & { lock?: (o: 'landscape') => Promise<void> }

const root = () => document.documentElement as FullscreenRoot

export function canFullscreen(): boolean {
  return Boolean(root().requestFullscreen || root().webkitRequestFullscreen)
}

export function isFullscreen(): boolean {
  const doc = document as FullscreenDocument
  return Boolean(doc.fullscreenElement ?? doc.webkitFullscreenElement)
}

/** Must run inside a click, tap or key press, or the browser refuses. */
export async function enterFullscreen(): Promise<void> {
  try {
    if (!isFullscreen()) {
      const el = root()
      if (el.requestFullscreen) await el.requestFullscreen({ navigationUI: 'hide' })
      else await el.webkitRequestFullscreen?.()
    }
    // Phones and tablets only: turn the screen sideways and keep it there
    await (screen.orientation as LockableOrientation | undefined)?.lock?.('landscape')
  } catch {
    // Refused or unsupported: the race simply runs in the window
  }
}

export async function exitFullscreen(): Promise<void> {
  const doc = document as FullscreenDocument
  try {
    if (doc.exitFullscreen) await doc.exitFullscreen()
    else await doc.webkitExitFullscreen?.()
  } catch {
    // Already out of full screen
  }
}

export function onFullscreenChange(callback: () => void): () => void {
  document.addEventListener('fullscreenchange', callback)
  document.addEventListener('webkitfullscreenchange', callback)
  return () => {
    document.removeEventListener('fullscreenchange', callback)
    document.removeEventListener('webkitfullscreenchange', callback)
  }
}
