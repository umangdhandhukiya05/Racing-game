export interface MergedDriveInput {
  throttle: number // -1..1
  steer: number // -1..1 (positive = steer left, negative = steer right)
  handbrake: boolean
  nitro: boolean
  /** The brake is being asked for, even if the throttle is held against it */
  brake: boolean
}

/** What the on-screen buttons are holding down. TouchControls writes it, the game loop reads it. */
export const touchDrive = {
  left: false,
  right: false,
  gas: false,
  brake: false,
  nitro: false,
  autoGas: false,
}

export function releaseTouchDrive(): void {
  for (const key of Object.keys(touchDrive) as Array<keyof typeof touchDrive>) {
    touchDrive[key] = false
  }
  touchDrifting = false
  slidThisPress = false
}

/** Phones have no drift button: braking while steering at speed slides the car instead. */
const TOUCH_DRIFT_START_MS = 11 // about 40 km/h; below this, brake and steer just manoeuvre
const TOUCH_DRIFT_END_MS = 6 // lower than the start, so a slide does not flicker on and off
let touchDrifting = false
/** Set once this press of the brake has slid the car, until the brake is let go */
let slidThisPress = false

/**
 * What the brake pedal does right now: slide the car ('drift'), stop it at the end of a slide
 * without rolling into reverse ('hold'), or the ordinary brake and reverse ('brake').
 */
function touchBrakeMode(forwardSpeedMs: number): 'drift' | 'hold' | 'brake' {
  if (!touchDrive.brake) {
    touchDrifting = false
    slidThisPress = false
    return 'brake'
  }
  const steering = touchDrive.left !== touchDrive.right
  const minSpeed = touchDrifting ? TOUCH_DRIFT_END_MS : TOUCH_DRIFT_START_MS
  touchDrifting = steering && forwardSpeedMs > minSpeed
  if (touchDrifting) slidThisPress = true
  if (touchDrifting) return 'drift'
  return slidThisPress && forwardSpeedMs <= TOUCH_DRIFT_END_MS ? 'hold' : 'brake'
}

const AUTO_GAS_KEY = 'zigrace.autoGas'

/** Auto gas is off unless the player turned it on in Settings. */
export function loadAutoGas(): boolean {
  try {
    return window.localStorage.getItem(AUTO_GAS_KEY) === '1'
  } catch {
    return false
  }
}

export function saveAutoGas(on: boolean): void {
  try {
    window.localStorage.setItem(AUTO_GAS_KEY, on ? '1' : '0')
  } catch {
    // Private browsing: the choice just is not remembered
  }
}

let touchResetRequested = false

export function requestTouchReset(): void {
  touchResetRequested = true
}

export function consumeTouchReset(): boolean {
  const requested = touchResetRequested
  touchResetRequested = false
  return requested
}

export function readMergedDriveInput(
  keys: Record<string, boolean>,
  forwardSpeedMs: number,
): MergedDriveInput {
  const keyGas = Boolean(keys.KeyW || keys.ArrowUp)
  const keyBrake = Boolean(keys.KeyS || keys.ArrowDown)
  const keyLeft = Boolean(keys.KeyA || keys.ArrowLeft)
  const keyRight = Boolean(keys.KeyD || keys.ArrowRight)
  const keyHandbrake = Boolean(keys.Space)
  const keyNitro = Boolean(keys.ShiftLeft || keys.ShiftRight)

  let gpGas = 0
  let gpBrake = 0
  let gpSteer = 0
  let gpHandbrake = false
  let gpNitro = false

  if (typeof navigator !== 'undefined' && typeof navigator.getGamepads === 'function') {
    const pads = navigator.getGamepads()
    for (let i = 0; i < pads.length; i++) {
      const pad = pads[i]
      if (!pad || !pad.connected) continue

      const axisX = pad.axes[0] ?? 0
      if (Math.abs(axisX) > 0.12) {
        // Standard gamepad +X is right -> negate so +1 = left turn matching KeyA
        gpSteer -= axisX
      }
      if (pad.buttons[14]?.pressed) gpSteer += 1 // D-pad left
      if (pad.buttons[15]?.pressed) gpSteer -= 1 // D-pad right

      const rt = pad.buttons[7]?.value ?? 0
      const lt = pad.buttons[6]?.value ?? 0
      gpGas = Math.max(gpGas, rt, pad.buttons[0]?.pressed ? 1 : 0)
      gpBrake = Math.max(gpBrake, lt, pad.buttons[2]?.pressed ? 1 : 0)
      if (pad.buttons[1]?.pressed || pad.buttons[5]?.pressed) {
        gpHandbrake = true
      }
      if (pad.buttons[3]?.pressed || pad.buttons[4]?.pressed) {
        gpNitro = true
      }
      break
    }
  }

  const brakeMode = touchBrakeMode(forwardSpeedMs)
  const drifting = brakeMode === 'drift'
  const holding = brakeMode === 'hold'
  // While drifting the brake pedal works the handbrake and the engine keeps pulling
  const touchBrake = touchDrive.brake && brakeMode === 'brake'
  const brakeVal = Math.min(1, Math.max(keyBrake || touchBrake ? 1 : 0, gpBrake))
  // Auto gas lets go while braking, so the brake pedal still slows and reverses the car
  const touchGas =
    drifting || (!holding && (touchDrive.gas || (touchDrive.autoGas && brakeVal === 0)))
  const gasVal = Math.min(1, Math.max(keyGas || touchGas ? 1 : 0, gpGas))
  const keySteer = (keyLeft ? 1 : 0) - (keyRight ? 1 : 0)
  const touchSteer = (touchDrive.left ? 1 : 0) - (touchDrive.right ? 1 : 0)
  const steer = Math.max(-1, Math.min(1, keySteer + touchSteer + gpSteer))

  return {
    throttle: Math.max(-1, Math.min(1, gasVal - brakeVal)),
    steer,
    handbrake: keyHandbrake || drifting || holding || gpHandbrake,
    nitro: keyNitro || touchDrive.nitro || gpNitro,
    brake: brakeVal > 0.5,
  }
}
