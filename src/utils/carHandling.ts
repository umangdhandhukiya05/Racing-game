import type { VehicleDynamics } from './vehiclePhysics'

/** Seconds to wind on full lock from straight ahead, at walking pace and at speed */
const LOCK_TIME_SLOW_SEC = 0.072
const LOCK_TIME_FAST_SEC = 0.12
/** Seconds to unwind from full lock; quicker than winding on so the car straightens crisply */
const UNWIND_TIME_SEC = 0.08
/** Speed (m/s) at which steering has fully moved to its slower, high-speed response */
const FAST_STEER_SPEED_MS = 45
/** Share of steering that is linear. The rest is quadratic, so taps are gentle and holds are strong. */
const STEER_LINEAR_SHARE = 0.6
/** Held corners pull the car down toward this speed (m/s), tightening its line through hairpins */
const CORNER_SETTLE_SPEED_MS = 32
/** Strength of that slowdown (1/s) */
const CORNER_SETTLE_RATE = 0.55
/** Steering share where the slowdown begins, so gentle bends cost no speed */
const CORNER_SETTLE_FROM = 0.8

/**
 * Moves the steering toward the player's input and returns the new position (-1..1).
 * Moving at a steady rate, a keyboard tap makes a small correction and a hold gives full lock.
 */
export function stepSteering(position: number, input: number, speedMs: number, dt: number): number {
  const fast = Math.min(1, Math.abs(speedMs) / FAST_STEER_SPEED_MS)
  const windTime = LOCK_TIME_SLOW_SEC + (LOCK_TIME_FAST_SEC - LOCK_TIME_SLOW_SEC) * fast
  let next = position
  let timeLeft = dt

  const isUnwinding =
    position !== 0 && (input * position <= 0 || Math.abs(input) < Math.abs(position))
  if (isUnwinding) {
    const unwindTarget = input * position > 0 ? input : 0
    const distance = Math.abs(position - unwindTarget)
    const step = Math.min(distance, timeLeft / UNWIND_TIME_SEC)
    next -= Math.sign(position) * step
    timeLeft -= step * UNWIND_TIME_SEC
    if (step < distance) return next
    next = unwindTarget
  }

  const remaining = input - next
  return next + Math.sign(remaining) * Math.min(Math.abs(remaining), timeLeft / windTime)
}

/** Steering strength (-1..1) produced by a steering position */
export function steeringStrength(position: number): number {
  return position * (STEER_LINEAR_SHARE + (1 - STEER_LINEAR_SHARE) * Math.abs(position))
}

/** Turn rate (rad/s) at full lock on the ground, before drift and braking bonuses */
export function fullLockYawRate(dynamics: VehicleDynamics, speedMs: number): number {
  const speedAbs = Math.abs(speedMs)
  const rolling = Math.min(1, speedAbs / 5.5)
  const highSpeedScale =
    1 - Math.min(0.28, Math.max(0, speedAbs - 28) * (0.0085 - dynamics.handlingNorm * 0.0022))
  return dynamics.baseMaxYawRate * rolling * highSpeedScale
}

/** Slowdown (m/s^2) from holding the car in a tight corner above its settling speed */
export function cornerSlowdown(strength: number, speedMs: number): number {
  const load = Math.max(0, Math.abs(strength) - CORNER_SETTLE_FROM) / (1 - CORNER_SETTLE_FROM)
  return load * Math.max(0, speedMs - CORNER_SETTLE_SPEED_MS) * CORNER_SETTLE_RATE
}
