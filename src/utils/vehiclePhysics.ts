import { DEFAULT_NITRO_CONFIG, type NitroConfig } from './nitroSystem'
import type { VehicleConfig } from '../data/vehicles'

export interface VehicleDynamics {
  /** Normalized performance tiers (0..1) from garage stats */
  speedNorm: number
  handlingNorm: number
  driftNorm: number
  /** Natural flat-asphalt top speed without nitro (m/s) */
  maxForwardMs: number
  /** Natural flat-asphalt top speed in km/h (aligned with speedometer HUD) */
  topSpeedKmh: number
  /** Peak nitro top speed in km/h (aligned with speedometer HUD) */
  nitroTopSpeedKmh: number
  /** Base reverse speed (m/s, negative) */
  maxReverseMs: number
  /** Peak launch / mid-gear acceleration capability (m/s^2) */
  torqueAccelMs2: number
  /** Braking deceleration capability (m/s^2), scaled by handling tier */
  brakeDecelMs2: number
  /** Calibrated aerodynamic drag coefficient k_d in a_aero = k_d * v^2 */
  aeroDragCoeff: number
  /** Tire rolling resistance deceleration (m/s^2) */
  rollingResistMs2: number
  /** Base yaw angular velocity limit (rad/s) */
  baseMaxYawRate: number
  /** Max front wheel steering lock at low speed (rad) */
  maxSteerRad: number
  /** Normal driving lateral tire grip decay rate (1/s) */
  normalLateralGrip: number
  /** Active drift lateral tire grip decay rate (1/s) */
  driftLateralGrip: number
  /** Extra yaw rotation boost while holding a controlled drift */
  driftTurnFactor: number
  /** Throttle power loss fraction while sliding (lower = better drift power retention) */
  driftThrottleLoss: number
  /** Forward speed scrub multiplier during deep drifts */
  driftScrubFactor: number
  /** Nitro parameters tuned cleanly per vehicle tier */
  nitroConfig: NitroConfig
}

function clamp01(v: number): number {
  return Math.max(0, Math.min(1, v))
}

/**
 * Converts garage vehicle stats (`speed`, `handling`, `drift` in ~55..100) into
 * physically balanced top speed, torque curve, quadratic aero equilibrium,
 * cornering grip, braking power, drift control, and nitro boost tuning.
 */
export function computeVehicleDynamics(vehicle: VehicleConfig): VehicleDynamics {
  const speedNorm = clamp01((vehicle.stats.speed - 60) / 40)
  const handlingNorm = clamp01((vehicle.stats.handling - 55) / 45)
  const driftNorm = clamp01((vehicle.stats.drift - 55) / 45)

  // Flat-road base top speed spans ~48.0 m/s (173 km/h) up to ~63.6 m/s (229 km/h)
  const maxForwardMs = 47.2 + speedNorm * 16.8
  // Realistic launch & gear acceleration (~0.78G starter up to ~1.19G pro stock)
  const torqueAccelMs2 = 7.4 + speedNorm * 4.4
  const brakeDecelMs2 = 28 + handlingNorm * 12
  const rollingResistMs2 = 0.34 - speedNorm * 0.06

  // Derive aero drag coefficient so full-throttle high-gear pull meets top speed smoothly
  const highGearTorque = torqueAccelMs2 * 0.56 - rollingResistMs2
  const aeroDragCoeff = (highGearTorque * 0.84) / Math.max(100, maxForwardMs * maxForwardMs)

  const nitroConfig: NitroConfig = {
    ...DEFAULT_NITRO_CONFIG,
    drainRatePerSec: 28,
    rechargeRatePerSec: 4.5 + driftNorm * 1.8, // Reward skill maneuvers to keep reserve fueled
    manualAccelMs2: 9.5 + speedNorm * 1.8 + driftNorm * 1.2,
    manualTopSpeedBonusMs: 12.2 + speedNorm * 2.4, // +44..53 km/h temporary nitro overdrive
  }

  return {
    speedNorm,
    handlingNorm,
    driftNorm,
    maxForwardMs,
    topSpeedKmh: Math.round(maxForwardMs * 3.6),
    nitroTopSpeedKmh: Math.round((maxForwardMs + nitroConfig.manualTopSpeedBonusMs) * 3.6),
    maxReverseMs: -18,
    torqueAccelMs2,
    brakeDecelMs2,
    aeroDragCoeff,
    rollingResistMs2,
    baseMaxYawRate: 1.66 + handlingNorm * 0.46,
    maxSteerRad: 0.52 + handlingNorm * 0.08,
    normalLateralGrip: 17.0 + handlingNorm * 4.5,
    driftLateralGrip: 2.25 + (1 - driftNorm) * 1.15,
    driftTurnFactor: 0.15 + driftNorm * 0.16,
    driftThrottleLoss: 0.09 - driftNorm * 0.065,
    driftScrubFactor: 0.32 - driftNorm * 0.14,
    nitroConfig,
  }
}

export type AiDifficulty = 'easy' | 'normal' | 'hard'

/** How the rivals differ from their normal pace. `chase` is how hard they fight to catch up. */
const AI_DIFFICULTY: Record<
  AiDifficulty,
  { speed: number; grip: number; accel: number; nitro: number; cooldown: number; chase: number }
> = {
  easy: { speed: 0.86, grip: 0.86, accel: 0.82, nitro: 0.5, cooldown: 1.6, chase: 0.35 },
  normal: { speed: 1, grip: 1, accel: 1, nitro: 1, cooldown: 1, chase: 1 },
  hard: { speed: 1.07, grip: 1.08, accel: 1.12, nitro: 1.15, cooldown: 0.8, chase: 1.25 },
}

export interface RaceBotPaceProfile {
  /** Base straightaway cruising speed (m/s) before cornering or nitro */
  straightSpeedMs: number
  /** Peak lateral tire acceleration limit in bends (m/s^2) governing v_corner = sqrt(a_lat / kappa) */
  lateralGripMs2: number
  /** Throttle gain multiplier vs curvature & catchup */
  accelResponse: number
  /** Straightaway AI nitro extra speed (m/s) */
  nitroBurstMs: number
  /** Seconds between eligible AI nitro deployments */
  nitroCooldownSec: number
  /** How strongly the bot defends or attacks when trailing behind the player */
  chaseAggression: number
}

const RACE_SLOT_TIERS = [
  { paceMult: 1.038, latGripBase: 26.5, accelResp: 2.6, nitroBurstMs: 7.2, nitroCd: 9.5, chase: 1.0 },
  { paceMult: 1.004, latGripBase: 24.8, accelResp: 2.45, nitroBurstMs: 5.8, nitroCd: 11.5, chase: 0.9 },
  { paceMult: 0.964, latGripBase: 23.2, accelResp: 2.25, nitroBurstMs: 4.5, nitroCd: 13.5, chase: 0.78 },
  { paceMult: 0.924, latGripBase: 21.8, accelResp: 2.1, nitroBurstMs: 3.6, nitroCd: 15.0, chase: 0.65 },
]

/**
 * Generates 4 competitive Race Bot pace profiles blending the player's difficulty benchmark
 * with each bot vehicle's actual Garage stats so faster models visibly drive and corner faster.
 */
export function buildRaceBotProfiles(
  playerVehicle: VehicleConfig,
  botVehicles?: VehicleConfig[],
  difficulty: AiDifficulty = 'normal',
): RaceBotPaceProfile[] {
  const level = AI_DIFFICULTY[difficulty]
  const scaled = (p: RaceBotPaceProfile): RaceBotPaceProfile => ({
    straightSpeedMs: p.straightSpeedMs * level.speed,
    lateralGripMs2: p.lateralGripMs2 * level.grip,
    accelResponse: p.accelResponse * level.accel,
    nitroBurstMs: p.nitroBurstMs * level.nitro,
    nitroCooldownSec: p.nitroCooldownSec * level.cooldown,
    chaseAggression: p.chaseAggression * level.chase,
  })

  const benchmarkMs = Math.min(
    59.0,
    Math.max(48.0, 48.0 + (playerVehicle.stats.speed - 60) * 0.25),
  )

  const profiles = RACE_SLOT_TIERS.map((tier, idx) => {
    const slotBaseSpeed = benchmarkMs * tier.paceMult
    const botVehicle = botVehicles?.[idx]
    if (!botVehicle) {
      return {
        straightSpeedMs: slotBaseSpeed,
        lateralGripMs2: tier.latGripBase,
        accelResponse: tier.accelResp,
        nitroBurstMs: tier.nitroBurstMs,
        nitroCooldownSec: tier.nitroCd,
        chaseAggression: tier.chase,
      }
    }

    const botDyn = computeVehicleDynamics(botVehicle)
    // Align each bot's top speed, launch torque & cornering grip with its actual Garage car specs
    const straightSpeedMs = slotBaseSpeed * 0.74 + botDyn.maxForwardMs * 0.26
    const carCornerGrip = 19.8 + botDyn.handlingNorm * 7.6
    const lateralGripMs2 = tier.latGripBase * 0.65 + carCornerGrip * 0.35
    const accelResponse = tier.accelResp * (0.9 + botDyn.speedNorm * 0.22)

    return {
      straightSpeedMs,
      lateralGripMs2,
      accelResponse,
      nitroBurstMs: tier.nitroBurstMs * (0.92 + botDyn.driftNorm * 0.14),
      nitroCooldownSec: tier.nitroCd,
      chaseAggression: tier.chase,
    }
  })
  return profiles.map(scaled)
}
