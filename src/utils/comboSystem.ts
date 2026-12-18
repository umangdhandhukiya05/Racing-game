/** Unified credits conversion rate shared with `progressionStore` so HUD popups match banked CR. */
export const SCORE_TO_CREDITS_RATE = 0.025

export interface ComboConfig {
  maxMultiplier: number
  comboWindowSec: number
  minDriftDeg: number
  minDriftSpeedKmh: number
  minCashoutDurationSec: number
  minCashoutPoints: number
  sustainedMilestonePts: number
}

export const DEFAULT_COMBO_CONFIG: ComboConfig = {
  maxMultiplier: 5,
  comboWindowSec: 3.8,
  minDriftDeg: 10,
  minDriftSpeedKmh: 34,
  minCashoutDurationSec: 0.45,
  minCashoutPoints: 40,
  sustainedMilestonePts: 380,
}

export interface ComboState {
  multiplier: number
  chainCount: number
  bestCombo: number
  timerSec: number
  driftActive: boolean
  driftDurationSec: number
  driftPendingPts: number
  lastMilestonePts: number
  actionLabel: string | null
  actionLabelTimerSec: number
  gainFlash: number
}

export function createComboState(): ComboState {
  return {
    multiplier: 1,
    chainCount: 0,
    bestCombo: 1,
    timerSec: 0,
    driftActive: false,
    driftDurationSec: 0,
    driftPendingPts: 0,
    lastMilestonePts: 0,
    actionLabel: null,
    actionLabelTimerSec: 0,
    gainFlash: 0,
  }
}

export function resetComboState(state: ComboState): void {
  state.multiplier = 1
  state.chainCount = 0
  state.bestCombo = 1
  state.timerSec = 0
  state.driftActive = false
  state.driftDurationSec = 0
  state.driftPendingPts = 0
  state.lastMilestonePts = 0
  state.actionLabel = null
  state.actionLabelTimerSec = 0
  state.gainFlash = 0
}

export interface ComboAwardResult {
  pointsAdded: number
  multiplier: number
  nitroGainPct: number
  banner: string
}

function advanceComboChain(state: ComboState, label: string, cfg: ComboConfig): number {
  if (state.timerSec > 0) {
    state.chainCount += 1
  } else {
    state.chainCount = 1
  }
  state.multiplier = Math.min(cfg.maxMultiplier, 1 + Math.floor(state.chainCount / 1))
  state.bestCombo = Math.max(state.bestCombo, state.multiplier)
  state.timerSec = cfg.comboWindowSec
  state.actionLabel = label
  state.actionLabelTimerSec = 1.8
  return state.multiplier
}

/**
 * Registers a discrete skill event (near miss, overtake, stunt jump landing, prop/pole smash)
 * stepping up the active combo multiplier and awarding bonus points & nitrous fuel.
 */
export function registerComboEvent(
  state: ComboState,
  _kind: 'near-miss' | 'overtake' | 'stunt-ramp' | 'prop' | 'pole',
  basePoints: number,
  baseNitroPct: number,
  label: string,
  advanceMultiplier = true,
  cfg: ComboConfig = DEFAULT_COMBO_CONFIG,
): ComboAwardResult {
  let mult = state.multiplier
  if (advanceMultiplier) {
    mult = advanceComboChain(state, label, cfg)
  } else {
    state.timerSec = Math.max(state.timerSec, cfg.comboWindowSec * 0.85)
    state.actionLabel = label
    state.actionLabelTimerSec = 1.5
  }

  const pointsAdded = Math.round(basePoints * mult)
  const creditsBonus = Math.max(1, Math.round(pointsAdded * SCORE_TO_CREDITS_RATE))
  const nitroGainPct = Math.round(baseNitroPct * (1 + Math.min(0.45, (mult - 1) * 0.06)))
  if (nitroGainPct > 0) {
    state.gainFlash = 1
  }

  const head = `${label}${mult > 1 ? ` x${mult}` : ''}`
  const details =
    nitroGainPct > 0
      ? `+${pointsAdded} PTS • +${creditsBonus} CR • +${nitroGainPct}% N2O`
      : `+${pointsAdded} PTS • +${creditsBonus} CR`

  return {
    pointsAdded,
    multiplier: mult,
    nitroGainPct,
    banner: `${head}  |  ${details}`,
  }
}

export interface DriftStepOutput {
  cashedOut: ComboAwardResult | null
  milestoneNitroPct: number
  isDriftingNow: boolean
}

/**
 * Advances live combo decay and continuous drifting accumulation. When a clean drift ends
 * (or crosses sustained drift milestones), banks multiplied points and refills Nitrous fuel.
 */
export function stepComboAndDrift(
  state: ComboState,
  params: {
    active: boolean
    driftDeg: number
    speedKmh: number
    isAirborne: boolean
    dt: number
  },
  cfg: ComboConfig = DEFAULT_COMBO_CONFIG,
): DriftStepOutput {
  const { active, driftDeg, speedKmh, isAirborne, dt } = params

  if (state.gainFlash > 0) {
    state.gainFlash = Math.max(0, state.gainFlash - dt * 2.2)
  }
  if (state.actionLabelTimerSec > 0) {
    state.actionLabelTimerSec = Math.max(0, state.actionLabelTimerSec - dt)
    if (state.actionLabelTimerSec === 0) state.actionLabel = null
  }

  const sliding =
    active &&
    !isAirborne &&
    driftDeg >= cfg.minDriftDeg &&
    speedKmh >= cfg.minDriftSpeedKmh

  let cashedOut: ComboAwardResult | null = null
  let milestoneNitroPct = 0

  if (sliding) {
    state.driftActive = true
    state.driftDurationSec += dt
    const rate = (32 + driftDeg * 2.4) * (0.65 + Math.min(1.4, speedKmh / 140))
    state.driftPendingPts += rate * dt

    if (state.timerSec > 0) {
      // Keep active combo fuse alive while actively holding a slide
      state.timerSec = Math.max(state.timerSec, cfg.comboWindowSec * 0.72)
    }

    // Grant smooth incremental N2O + combo bump during long drifts
    if (state.driftPendingPts - state.lastMilestonePts >= cfg.sustainedMilestonePts) {
      state.lastMilestonePts = state.driftPendingPts
      advanceComboChain(state, 'MEGA DRIFT', cfg)
      milestoneNitroPct = 10
      state.gainFlash = 1
    }
  } else {
    if (state.driftActive) {
      if (
        state.driftDurationSec >= cfg.minCashoutDurationSec &&
        state.driftPendingPts >= cfg.minCashoutPoints
      ) {
        const rawPts = Math.round(state.driftPendingPts)
        const baseNitro = Math.min(
          22,
          Math.max(6, Math.round(state.driftDurationSec * 7 + state.driftPendingPts / 48)),
        )
        const remainingNitro = Math.max(4, baseNitro - (state.lastMilestonePts > 0 ? 4 : 0))
        cashedOut = registerComboEvent(
          state,
          'near-miss',
          rawPts,
          remainingNitro,
          'DRIFT',
          true,
          cfg,
        )
      }
      state.driftActive = false
      state.driftDurationSec = 0
      state.driftPendingPts = 0
      state.lastMilestonePts = 0
    }

    if (state.timerSec > 0) {
      state.timerSec = Math.max(0, state.timerSec - dt)
      if (state.timerSec === 0) {
        state.multiplier = 1
        state.chainCount = 0
      }
    }
  }

  return {
    cashedOut,
    milestoneNitroPct,
    isDriftingNow: state.driftActive,
  }
}

/**
 * Resets an active streak on hard vehicle/barrier collisions; returns true if a >= x2 combo was lost.
 */
export function breakComboOnCrash(state: ComboState): boolean {
  const hadStreak = state.multiplier >= 2 || state.driftPendingPts >= 60
  state.multiplier = 1
  state.chainCount = 0
  state.timerSec = 0
  state.driftActive = false
  state.driftDurationSec = 0
  state.driftPendingPts = 0
  state.lastMilestonePts = 0
  if (hadStreak) {
    state.actionLabel = 'COMBO LOST'
    state.actionLabelTimerSec = 1.2
  }
  return hadStreak
}
