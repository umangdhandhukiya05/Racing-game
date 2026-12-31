/** First-run tips: one at a time, each moving on once the player has actually done it. */

export interface TutorialSample {
  speedKmh: number
  driftDeg: number
  /** -1..1 */
  steer: number
  brake: boolean
  handbrake: boolean
  /** Nitro the player fired, not a boost pad */
  nitro: boolean
}

/** Which on-screen button a tip is about, so the HUD can point at it */
export type TutorialTarget = 'gas' | 'steer' | 'brake' | 'drift' | 'nitro' | 'ready'

export interface TutorialStep {
  target: TutorialTarget
  /** How long the action has to be kept up */
  holdMs: number
  done: (sample: TutorialSample) => boolean
  text: (device: { touch: boolean; autoGas: boolean }) => string
}

/** A tip nobody manages to follow gives way to the next one */
export const TUTORIAL_GIVE_UP_MS = 20000

export const TUTORIAL_STEPS: TutorialStep[] = [
  {
    target: 'gas',
    holdMs: 300,
    done: (s) => s.speedKmh > 30,
    text: ({ touch, autoGas }) =>
      !touch
        ? 'Hold W or ↑ to accelerate'
        : autoGas
          ? 'Your car speeds up by itself'
          : 'Hold ACCELERATE to drive',
  },
  {
    target: 'steer',
    holdMs: 500,
    done: (s) => Math.abs(s.steer) > 0.5 && s.speedKmh > 5,
    text: ({ touch }) => (touch ? 'Steer with the two arrows' : 'Steer with A and D'),
  },
  {
    target: 'brake',
    holdMs: 300,
    done: (s) => s.brake && !s.handbrake && s.speedKmh > 3,
    text: ({ touch }) => (touch ? 'Hold BRAKE to slow down' : 'Press S to brake'),
  },
  {
    target: 'drift',
    holdMs: 400,
    done: (s) => s.handbrake && s.speedKmh > 25 && s.driftDeg >= 8,
    text: ({ touch }) =>
      touch ? 'Go fast, then hold BRAKE + an arrow to drift' : 'Go fast, then hold Space and steer to drift',
  },
  {
    target: 'nitro',
    holdMs: 300,
    done: (s) => s.nitro,
    text: ({ touch }) => (touch ? 'Hold N2O for a burst of speed' : 'Hold Shift for nitro'),
  },
  {
    target: 'ready',
    holdMs: 4000,
    done: () => true,
    text: ({ touch }) =>
      touch ? 'You’re ready! Stuck? Tap ↻ to reset the car' : 'You’re ready! Stuck? Press R to reset the car',
  },
]

export interface TutorialProgress {
  step: number
  /** Time the current action has been kept up */
  heldMs: number
  /** Time this tip has been on screen */
  shownMs: number
}

export const TUTORIAL_START: TutorialProgress = { step: 0, heldMs: 0, shownMs: 0 }

/** Moves the tutorial on by one frame. Finished once `step` passes the last one. */
export function advanceTutorial(
  progress: TutorialProgress,
  sample: TutorialSample,
  dtMs: number,
): TutorialProgress {
  const current = TUTORIAL_STEPS[progress.step]
  if (!current) return progress
  const heldMs = current.done(sample) ? progress.heldMs + dtMs : 0
  const shownMs = progress.shownMs + dtMs
  if (heldMs >= current.holdMs || shownMs >= TUTORIAL_GIVE_UP_MS) {
    return { step: progress.step + 1, heldMs: 0, shownMs: 0 }
  }
  return { step: progress.step, heldMs, shownMs }
}

const DONE_KEY = 'zigrace.tutorialDone'

export function loadTutorialDone(): boolean {
  try {
    return window.localStorage.getItem(DONE_KEY) === '1'
  } catch {
    return false
  }
}

export function saveTutorialDone(done: boolean): void {
  try {
    window.localStorage.setItem(DONE_KEY, done ? '1' : '0')
  } catch {
    // Private browsing: the tips will show again next time
  }
}
