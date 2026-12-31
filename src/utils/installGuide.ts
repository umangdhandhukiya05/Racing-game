const SEEN_KEY = 'zigrace.installGuideSeen'

/** The full screen guide interrupts a race start once; after that the menu link reopens it. */
export function installGuideSeen(): boolean {
  try {
    return window.localStorage.getItem(SEEN_KEY) === '1'
  } catch {
    return false
  }
}

export function markInstallGuideSeen(): void {
  try {
    window.localStorage.setItem(SEEN_KEY, '1')
  } catch {
    // Private browsing: the guide just shows again next time
  }
}
