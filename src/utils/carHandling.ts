import type { VehicleDynamics } from './vehiclePhysics'

/** Seconds to wind on full lock from straight ahead, at walking pace and at speed */
const LOCK_TIME_SLOW_SEC = 0.18
const LOCK_TIME_FAST_SEC = 0.3
/** Seconds to unwind from full lock; quicker than winding on so the car straightens crisply */
const UNWIND_TIME_SEC = 0.13
/** Speed (m/s) at which steering has fully moved to its slower, high-speed response */
const FAST_STEER_SPEED_MS = 45
/** Share of steering that is linear. The rest is quadratic, so taps are gentle and holds are strong. */
const STEER_LINEAR_SHARE = 0.6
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

/** Sideways grip (m/s^2) of the tyres: the base, plus this much for the best handling car */
const TYRE_GRIP_BASE = 25
const TYRE_GRIP_SPREAD = 6

/**
 * Turn rate (rad/s) at full lock that the tyres can actually hold. The faster the car, the wider it
 * turns, so sharp bends have to be braked for or drifted. Slow manoeuvring is not affected.
 */
export function grippedYawRate(dynamics: VehicleDynamics, speedMs: number): number {
  const lock = fullLockYawRate(dynamics, speedMs)
  const speed = Math.abs(speedMs)
  if (speed < 1) return lock
  return Math.min(lock, (TYRE_GRIP_BASE + TYRE_GRIP_SPREAD * dynamics.handlingNorm) / speed)
}
