export interface NitroConfig {
  /** Maximum nitro tank capacity (0..100). */
  maxCapacity: number
  /** Nitro units consumed per second when holding Shift. */
  drainRatePerSec: number
  /** Nitro units recharged per second while not boosting. */
  rechargeRatePerSec: number
  /** Delay after releasing Shift before passive recharge starts. */
  rechargeDelaySec: number
  /** Lockout cooldown after draining tank to 0% before reactivating. */
  cooldownAfterEmptySec: number
  /** Brief anti-spam cooldown between manual activations. */
  activationCooldownSec: number
  /** Minimum tank % required to engage manual Shift boost. */
  minActivatePct: number
  /** Base forward acceleration added during manual Shift nitro (m/s^2). */
  manualAccelMs2: number
  /** Extra top speed granted while holding manual Shift nitro (m/s). */
  manualTopSpeedBonusMs: number
  /** Extra nitro tank % refilled when hitting a track boost pad. */
  padBonusChargePct: number
}

export const DEFAULT_NITRO_CONFIG: NitroConfig = {
  maxCapacity: 100,
  drainRatePerSec: 26,
  rechargeRatePerSec: 7.5,
  rechargeDelaySec: 1.05,
  cooldownAfterEmptySec: 1.65,
  activationCooldownSec: 0.28,
  minActivatePct: 8,
  manualAccelMs2: 20.5,
  manualTopSpeedBonusMs: 16.5, // +~59 km/h over vehicle's base top speed
  padBonusChargePct: 20,
}

export interface NitroState {
  amount: number // 0..maxCapacity
  manualActive: boolean
  padTimerSec: number
  padDurationSec: number
  padStrength: number // multiplier ~1.0..1.5
  cooldownTimerSec: number
  rechargeDelayTimerSec: number
  emptyAlertTimerSec: number
  wasShiftHeld: boolean
}

export interface NitroStepResult {
  /** True whenever either manual Shift or a track boost pad is actively propelling the car. */
  active: boolean
  /** True specifically when boost comes from player holding Shift. */
  manualActive: boolean
  /** True when a track boost pad burst is active. */
  padActive: boolean
  /** Normalized strength (0..1.5) driving flame length, audio roar, and camera shake. */
  strength: number
  /** Additional forward acceleration (m/s^2) to apply via Rapier addForce. */
  accelBonusMs2: number
  /** Additional forward top-speed headroom (m/s). */
  topSpeedBonusMs: number
  /** Normalized meter percentage (0..100). */
  percent: number
  /** True during post-depletion or anti-spam reactivation lockout. */
  cooldownActive: boolean
  /** True briefly if player presses Shift with insufficient/empty nitro. */
  emptyFlash: boolean
  /** True on the exact transition frame when nitro engages. */
  justActivated: boolean
  /** Whether activation came from a pad rather than manual Shift. */
  activatedFromPad: boolean
  /** True on the exact transition frame when active boost stops. */
  justStopped: boolean
}

export function createNitroState(config: NitroConfig = DEFAULT_NITRO_CONFIG): NitroState {
  return {
    amount: config.maxCapacity,
    manualActive: false,
    padTimerSec: 0,
    padDurationSec: 0,
    padStrength: 1,
    cooldownTimerSec: 0,
    rechargeDelayTimerSec: 0,
    emptyAlertTimerSec: 0,
    wasShiftHeld: false,
  }
}

export function resetNitroState(
  state: NitroState,
  config: NitroConfig = DEFAULT_NITRO_CONFIG,
): void {
  state.amount = config.maxCapacity
  state.manualActive = false
  state.padTimerSec = 0
  state.padDurationSec = 0
  state.padStrength = 1
  state.cooldownTimerSec = 0
  state.rechargeDelayTimerSec = 0
  state.emptyAlertTimerSec = 0
  state.wasShiftHeld = false
}

/**
 * Triggers a temporary automatic track boost pad surge and partially tops up
 * the player's nitro tank without consuming reserve fuel.
 */
export function activatePadBoost(
  state: NitroState,
  durationSec: number,
  strength: number,
  config: NitroConfig = DEFAULT_NITRO_CONFIG,
): { startedNow: boolean } {
  const wasPadActive = state.padTimerSec > 0
  state.padTimerSec = Math.max(state.padTimerSec, durationSec)
  state.padDurationSec = Math.max(state.padDurationSec, durationSec)
  state.padStrength = Math.max(state.padStrength, strength)
  state.amount = Math.min(config.maxCapacity, state.amount + config.padBonusChargePct)
  state.cooldownTimerSec = 0
  return { startedNow: !wasPadActive && !state.manualActive }
}

/**
 * Rewards earned nitro tank fuel from driving skills (drifts, near misses, overtakes,
 * stunt ramp touchdowns, and smashing track props) and clears empty lockout if ready.
 */
export function grantNitroCharge(
  state: NitroState,
  amountPct: number,
  config: NitroConfig = DEFAULT_NITRO_CONFIG,
): number {
  if (amountPct <= 0) return 0
  const prev = state.amount
  state.amount = Math.min(config.maxCapacity, prev + amountPct)
  if (state.amount >= config.minActivatePct) {
    state.cooldownTimerSec = 0
    state.emptyAlertTimerSec = 0
  }
  return Math.max(0, Math.round(state.amount - prev))
}

/**
 * Advances nitro consumption, cooldown anti-spam guards, delayed recharge,
 * and active boost pad timers cleanly using bounded frame delta `dt`.
 */
export function stepNitroSystem(
  state: NitroState,
  params: {
    shiftHeld: boolean
    canBoost: boolean // false during countdown, finish, braking, handbrake, or reverse
    dt: number
  },
  config: NitroConfig = DEFAULT_NITRO_CONFIG,
): NitroStepResult {
  const { shiftHeld, canBoost, dt } = params
  const wasActive = state.manualActive || state.padTimerSec > 0
  const justPressedShift = shiftHeld && !state.wasShiftHeld
  state.wasShiftHeld = shiftHeld

  if (state.cooldownTimerSec > 0) {
    state.cooldownTimerSec = Math.max(0, state.cooldownTimerSec - dt)
  }
  if (state.emptyAlertTimerSec > 0) {
    state.emptyAlertTimerSec = Math.max(0, state.emptyAlertTimerSec - dt)
  }

  let padJustActivated = false
  if (state.padTimerSec > 0) {
    state.padTimerSec = Math.max(0, state.padTimerSec - dt)
    if (state.padTimerSec === 0) {
      state.padDurationSec = 0
      state.padStrength = 1
    }
  }

  let manualJustActivated = false
  if (!canBoost || !shiftHeld) {
    if (state.manualActive) {
      state.manualActive = false
      state.rechargeDelayTimerSec = Math.max(state.rechargeDelayTimerSec, config.rechargeDelaySec)
      if (state.amount < config.minActivatePct && state.cooldownTimerSec <= 0) {
        state.cooldownTimerSec = config.activationCooldownSec
      }
    }
    if (justPressedShift && canBoost && state.amount < config.minActivatePct) {
      state.emptyAlertTimerSec = 0.55
    }
  } else if (state.manualActive) {
    // Already boosting manually: drain fuel smoothly
    state.amount = Math.max(0, state.amount - config.drainRatePerSec * dt)
    state.rechargeDelayTimerSec = config.rechargeDelaySec
    if (state.amount <= 0.01) {
      state.amount = 0
      state.manualActive = false
      state.cooldownTimerSec = config.cooldownAfterEmptySec
      state.emptyAlertTimerSec = 0.65
    }
  } else {
    // Attempt fresh Shift activation
    const hasEnoughFuel = state.amount >= config.minActivatePct
    if (hasEnoughFuel && state.cooldownTimerSec <= 0) {
      state.manualActive = true
      manualJustActivated = true
      state.cooldownTimerSec = config.activationCooldownSec
      state.rechargeDelayTimerSec = config.rechargeDelaySec
      state.amount = Math.max(0, state.amount - config.drainRatePerSec * dt)
    } else if (justPressedShift && !hasEnoughFuel) {
      state.emptyAlertTimerSec = 0.55
    }
  }

  // Passive recharge when not draining manual nitro
  if (!state.manualActive) {
    if (state.rechargeDelayTimerSec > 0) {
      state.rechargeDelayTimerSec = Math.max(0, state.rechargeDelayTimerSec - dt)
    } else if (state.amount < config.maxCapacity) {
      state.amount = Math.min(config.maxCapacity, state.amount + config.rechargeRatePerSec * dt)
    }
  }

  const padActive = canBoost && state.padTimerSec > 0
  const active = state.manualActive || padActive

  let strength = 0
  let accelBonusMs2 = 0
  let topSpeedBonusMs = 0

  if (active) {
    const manualMult = state.manualActive ? 1.0 : 0
    const padMult = padActive ? state.padStrength : 0
    // Blending manual + pad gives extra punch without unstable exponential spikes
    const combinedMult = Math.min(1.5, Math.max(manualMult, padMult) + (manualMult > 0 && padMult > 0 ? 0.18 : 0))
    strength = combinedMult
    accelBonusMs2 = config.manualAccelMs2 * combinedMult
    topSpeedBonusMs = config.manualTopSpeedBonusMs * Math.min(1.38, combinedMult)
  }

  const justActivated = (!wasActive && active) || manualJustActivated || padJustActivated
  const justStopped = wasActive && !active

  return {
    active,
    manualActive: state.manualActive,
    padActive,
    strength,
    accelBonusMs2,
    topSpeedBonusMs,
    percent: Math.round((state.amount / config.maxCapacity) * 100),
    cooldownActive: state.cooldownTimerSec > 0 && !state.manualActive && state.amount < config.maxCapacity,
    emptyFlash: state.emptyAlertTimerSec > 0,
    justActivated,
    activatedFromPad: padActive && !state.manualActive,
    justStopped,
  }
}
