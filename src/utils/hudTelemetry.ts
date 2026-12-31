export interface MinimapBuilding {
  x: number
  z: number
  w: number
  d: number
  yaw: number
}

export interface MinimapRamp {
  x: number
  z: number
}

export interface MinimapBoostPad {
  x: number
  z: number
}

export interface MinimapCarBlip {
  x: number
  z: number
  colorHex: string
  oncoming: boolean
}

export interface LiveHudTelemetry {
  player: {
    x: number
    z: number
    yaw: number
    speedKmh: number
    gear: string
    rpm: number // 0..8 (x1000 RPM)
    driftDeg: number
  }
  /** What the player is asking the car to do this frame, from any controller */
  input: { steer: number; brake: boolean; handbrake: boolean }
  nitro: {
    percent: number
    active: boolean
    fromPad: boolean
    cooldown: boolean
    emptyFlash: boolean
    strength: number
    gainFlash: number
  }
  combo: {
    multiplier: number
    timerRatio: number // 0..1
    activeDriftPts: number
    actionLabel: string | null
  }
  trackPoints: Array<{ x: number; z: number }>
  trackClosed: boolean
  buildings: MinimapBuilding[]
  ramps: MinimapRamp[]
  boostPads: MinimapBoostPad[]
  startLine: { x: number; z: number; tx: number; tz: number } | null
  cars: MinimapCarBlip[]
}

export const liveHudTelemetry: LiveHudTelemetry = {
  input: { steer: 0, brake: false, handbrake: false },
  player: {
    x: 0,
    z: 0,
    yaw: 0,
    speedKmh: 0,
    gear: '1',
    rpm: 0.95,
    driftDeg: 0,
  },
  nitro: {
    percent: 100,
    active: false,
    fromPad: false,
    cooldown: false,
    emptyFlash: false,
    strength: 0,
    gainFlash: 0,
  },
  combo: {
    multiplier: 1,
    timerRatio: 0,
    activeDriftPts: 0,
    actionLabel: null,
  },
  trackPoints: [],
  trackClosed: true,
  buildings: [],
  ramps: [],
  boostPads: [],
  startLine: null,
  cars: [],
}

const BASE_GEAR_UPSHIFT_KMH = [38, 76, 116, 156, 194, 240]
const BASE_GEAR_DOWNSHIFT_KMH = [0, 26, 56, 92, 128, 166]
const BASE_GEAR_RATIO_TOP_KMH = [42, 82, 126, 168, 210, 252]

/**
 * Computes realistic 6-speed + reverse automatic transmission gear ('R' | '1'..'6')
 * scaled to the active car's true top speed so every vehicle hits redline accurately.
 */
export function computeGearAndRpm(
  forwardSpeedMs: number,
  speedKmh: number,
  throttleInput: number,
  inCountdown: boolean,
  elapsedSec: number,
  prevRpm: number,
  dt: number,
  prevGear = '1',
  carTopSpeedKmh = 205,
): { gear: string; rpm: number } {
  const gearScale = Math.max(0.86, Math.min(1.2, carTopSpeedKmh / 205))
  const idleRpm = 0.92 + Math.sin(elapsedSec * 12) * 0.03

  if (inCountdown) {
    const revTarget = throttleInput > 0.1 ? 5.6 + Math.sin(elapsedSec * 28) * 0.28 : idleRpm
    const lerpRate = 1 - Math.exp(-(throttleInput > 0.1 ? 10 : 6) * dt)
    return {
      gear: '1',
      rpm: prevRpm + (revTarget - prevRpm) * lerpRate,
    }
  }

  if (forwardSpeedMs < -1.2) {
    const revRpm = Math.min(7.2, 1.2 + (speedKmh / 62) * 5.6)
    const rate = 1 - Math.exp(-12 * dt)
    return {
      gear: 'R',
      rpm: prevRpm + (revRpm - prevRpm) * rate,
    }
  }

  if (speedKmh <= 2) {
    const blip = throttleInput > 0.1 ? 2.2 + throttleInput * 2.2 : idleRpm
    const rate = 1 - Math.exp(-9 * dt)
    return {
      gear: '1',
      rpm: prevRpm + (blip - prevRpm) * rate,
    }
  }

  let gearIdx = prevGear === 'R' ? 0 : Math.max(0, Math.min(5, (Number(prevGear) || 1) - 1))
  while (
    gearIdx < BASE_GEAR_UPSHIFT_KMH.length - 1 &&
    speedKmh >= BASE_GEAR_UPSHIFT_KMH[gearIdx] * gearScale
  ) {
    gearIdx++
  }
  while (gearIdx > 0 && speedKmh < BASE_GEAR_DOWNSHIFT_KMH[gearIdx] * gearScale) {
    gearIdx--
  }

  const ratioFrac = Math.min(1, speedKmh / (BASE_GEAR_RATIO_TOP_KMH[gearIdx] * gearScale))
  const loadRpmOffset = throttleInput > 0.1 ? 0.32 : throttleInput < -0.1 ? -0.15 : -0.28
  const targetRpm = Math.max(
    1.05,
    Math.min(7.85, 0.95 + ratioFrac * 6.85 + loadRpmOffset + Math.sin(elapsedSec * 20) * 0.04),
  )

  const shifted = gearIdx + 1 !== (prevGear === 'R' ? 1 : Number(prevGear) || 1)
  const smoothRate = 1 - Math.exp(-(shifted ? 24 : 14) * dt)
  return {
    gear: String(gearIdx + 1),
    rpm: prevRpm + (targetRpm - prevRpm) * smoothRate,
  }
}
