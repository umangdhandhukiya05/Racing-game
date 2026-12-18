export interface VirtualControlState {
  gas: boolean
  brake: boolean
  left: boolean
  right: boolean
  handbrake: boolean
  nitro: boolean
}

export interface MergedDriveInput {
  throttle: number // -1..1
  steer: number // -1..1 (positive = steer left, negative = steer right)
  handbrake: boolean
  nitro: boolean
  gasActive: boolean
  brakeActive: boolean
  leftActive: boolean
  rightActive: boolean
  gamepadConnected: boolean
}

/** Shared zero-overhead bridge between on-screen touch/pointer controls and R3F useFrame. */
export const virtualControlState: VirtualControlState = {
  gas: false,
  brake: false,
  left: false,
  right: false,
  handbrake: false,
  nitro: false,
}

export function resetVirtualControls(): void {
  virtualControlState.gas = false
  virtualControlState.brake = false
  virtualControlState.left = false
  virtualControlState.right = false
  virtualControlState.handbrake = false
  virtualControlState.nitro = false
}

export function readMergedDriveInput(keys: Record<string, boolean>): MergedDriveInput {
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
  let gamepadConnected = false

  if (typeof navigator !== 'undefined' && typeof navigator.getGamepads === 'function') {
    const pads = navigator.getGamepads()
    for (let i = 0; i < pads.length; i++) {
      const pad = pads[i]
      if (!pad || !pad.connected) continue
      gamepadConnected = true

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

  const gasVal = Math.min(1, Math.max(keyGas || virtualControlState.gas ? 1 : 0, gpGas))
  const brakeVal = Math.min(1, Math.max(keyBrake || virtualControlState.brake ? 1 : 0, gpBrake))
  const keyTouchSteer =
    (keyLeft || virtualControlState.left ? 1 : 0) -
    (keyRight || virtualControlState.right ? 1 : 0)
  const steer = Math.max(-1, Math.min(1, keyTouchSteer + gpSteer))

  return {
    throttle: Math.max(-1, Math.min(1, gasVal - brakeVal)),
    steer,
    handbrake: keyHandbrake || virtualControlState.handbrake || gpHandbrake,
    nitro: keyNitro || virtualControlState.nitro || gpNitro,
    gasActive: gasVal > 0.1,
    brakeActive: brakeVal > 0.1,
    leftActive: steer > 0.12,
    rightActive: steer < -0.12,
    gamepadConnected,
  }
}
