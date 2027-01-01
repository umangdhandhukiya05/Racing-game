import type { Vector3 } from 'three'

/**
 * Help for taking bends, chosen in Settings. It slows the car before a bend that is too tight for
 * its speed, and turns it gently along the road. The player can always steer against it.
 */
export type DriveHelpLevel = 'easy' | 'medium' | 'off'

interface HelpTuning {
  /** Share of the road's own turning the car does by itself (0..1) */
  follow: number
  /** How firmly the car is turned back to the road's direction (1/s) */
  straighten: number
  /** Sideways pull (m/s^2) the car may have in a bend before it is slowed. The tyres hold about 25. */
  bendPull: number
  /** How hard the car brakes for a bend (m/s^2) */
  braking: number
}

const TUNING: Record<Exclude<DriveHelpLevel, 'off'>, HelpTuning> = {
  easy: { follow: 0.9, straighten: 2.2, bendPull: 17, braking: 20 },
  medium: { follow: 0.6, straighten: 1.2, bendPull: 21, braking: 20 },
}

/** Bends are never slowed below this (m/s), about 50 km/h */
const MIN_BEND_SPEED = 14
/** Help ends when the car points this far (rad) off the road: the player means to turn round */
const MAX_OFF_ROAD_ANGLE = 1.2
/** Distance (m) from the road's edge at which the car is turned back in */
const EDGE_MARGIN = 3.5

export interface RoadShape {
  points: Vector3[]
  closed: boolean
  spacingM: number
  /** Direction of the road at each point */
  yaw: number[]
  /** Turn per metre (rad/m) at each point; positive is left */
  bend: number[]
}

const wrapAngle = (a: number) => Math.atan2(Math.sin(a), Math.cos(a))

/** `points` are evenly spaced along the road; on a closed track the last repeats the first */
export function measureRoad(points: Vector3[], closed: boolean): RoadShape {
  const n = points.length - 1
  const at = (i: number) => (closed ? ((i % n) + n) % n : Math.max(0, Math.min(n, i)))
  const spacingM = Math.max(0.1, points[0].distanceTo(points[1]))
  const yaw = points.map((_, i) => {
    const a = points[at(i - 1)]
    const b = points[at(i + 1)]
    return Math.atan2(b.x - a.x, b.z - a.z)
  })
  const reach = Math.max(1, Math.round(6 / spacingM))
  const bend = points.map((_, i) => {
    const from = at(i - reach)
    const to = at(i + reach)
    return wrapAngle(yaw[to] - yaw[from]) / (2 * reach * spacingM)
  })
  return { points, closed, spacingM, yaw, bend }
}

export interface DriveHelp {
  /** Turn rate (rad/s) to follow the road; positive is left */
  yawRate: number
  /** Fastest the car should go now (m/s) to make the next bend */
  maxSpeed: number
  braking: number
}

export function computeDriveHelp(
  level: DriveHelpLevel,
  road: RoadShape,
  car: { curveT: number; x: number; z: number; yaw: number; speed: number },
  roadWidthM: number,
): DriveHelp | null {
  if (level === 'off' || car.speed < 4) return null
  const tuning = TUNING[level]
  const last = road.points.length - 1
  const index = (i: number) => (road.closed ? ((i % last) + last) % last : Math.max(0, Math.min(last, i)))
  const here = index(Math.round(car.curveT * last))

  const offRoad = wrapAngle(car.yaw - road.yaw[here])
  if (Math.abs(offRoad) > MAX_OFF_ROAD_ANGLE) return null
  const p = road.points[here]
  /** Metres from the middle of the road, positive to the left */
  const side = (car.x - p.x) * Math.cos(road.yaw[here]) - (car.z - p.z) * Math.sin(road.yaw[here])
  if (Math.abs(side) > roadWidthM / 2 + 10) return null

  // Aim a little ahead, so the turn starts with the bend and not after it
  const ahead = index(here + Math.round((car.speed * 0.25) / road.spacingM))
  const nearEdge = Math.max(0, Math.min(1, (Math.abs(side) - (roadWidthM / 2 - EDGE_MARGIN)) / EDGE_MARGIN))
  const wantedYaw = road.yaw[here] - Math.sign(side) * nearEdge * 0.22
  const yawRate =
    road.bend[ahead] * car.speed * tuning.follow +
    wrapAngle(wantedYaw - car.yaw) * tuning.straighten * (1 + nearEdge)

  let maxSpeed = Infinity
  const lookM = (car.speed * car.speed) / (2 * tuning.braking) + 12
  for (let i = 0; i * road.spacingM <= lookM; i++) {
    const bend = Math.abs(road.bend[index(here + i)])
    if (bend < 0.002) continue
    const bendSpeed = Math.max(MIN_BEND_SPEED, Math.sqrt(tuning.bendPull / bend))
    const distance = Math.max(0, i * road.spacingM - 6)
    maxSpeed = Math.min(maxSpeed, Math.sqrt(bendSpeed * bendSpeed + 2 * tuning.braking * distance))
  }
  return { yawRate, maxSpeed, braking: tuning.braking }
}

/**
 * Adds the help to the player's own turn rate. Steering the same way is not doubled, and steering
 * the other way, to overtake or change lane, wins over it.
 */
export function blendYawRate(player: number, help: number): number {
  if (player === 0) return help
  if (player * help > 0) return Math.sign(player) * Math.max(Math.abs(player), Math.abs(help))
  return player + help * 0.4
}

/**
 * Rails run along the road, but their shape in the physics includes every post, and hitting a post
 * looks like a hit from the front. So near the road's edge the way off the rail is taken from the
 * road: the unit vector pointing back to its middle. Returns null away from the edge.
 */
export function awayFromRail(
  road: RoadShape,
  car: { curveT: number; x: number; z: number },
  roadWidthM: number,
): { x: number; z: number } | null {
  const last = road.points.length - 1
  const here = Math.max(0, Math.min(last, Math.round(car.curveT * last)))
  const leftX = Math.cos(road.yaw[here])
  const leftZ = -Math.sin(road.yaw[here])
  const side = (car.x - road.points[here].x) * leftX + (car.z - road.points[here].z) * leftZ
  const fromEdge = Math.abs(side) - roadWidthM / 2
  if (fromEdge < -2.5 || fromEdge > 9) return null
  const sign = -Math.sign(side)
  return { x: leftX * sign, z: leftZ * sign }
}

/** Share of the sliding speed lost per second when scraping along at a right angle */
const SCRAPE_LOSS = 9
/** How quickly the nose turns along the rail (1/s), from standstill and at speed */
const RAIL_TURN_RATE_SLOW = 4
const RAIL_TURN_RATE_FAST = 14

/** Share of the speed going into the rail above which a hit counts as nearly head-on */
const HEAD_ON = 0.85

/**
 * The car touches a rail: slide along it. Without this the nose keeps pushing into the rail and the
 * physics takes speed away every frame until the car is stuck.
 * `wanted` is the velocity before the hit, and the unit vector `n` points away from the rail.
 * With `onGas` the car slides the way its nose points, even if the hit has just bounced it back;
 * otherwise it goes on the way it was rolling, which may be in reverse.
 */
export function slideAlongRail(
  wanted: { x: number; z: number },
  n: { x: number; z: number },
  yaw: number,
  onGas: boolean,
  dt: number,
): { vx: number; vz: number; yaw: number } {
  const speed = Math.hypot(wanted.x, wanted.z)
  const into = Math.max(0, -(wanted.x * n.x + wanted.z * n.z) / Math.max(0.01, speed))
  const aim = onGas ? { x: Math.sin(yaw), z: Math.cos(yaw) } : wanted
  let tx = -n.z
  let tz = n.x
  if (tx * aim.x + tz * aim.z < 0) {
    tx = -tx
    tz = -tz
  }
  let kept = speed * Math.exp(-SCRAPE_LOSS * into ** 2 * dt)
  // Nearly head-on is a real crash and costs speed, but the car is still turned along the rail
  if (into > HEAD_ON) kept *= Math.sqrt((1 - Math.min(1, into) ** 2) / (1 - HEAD_ON ** 2))
  if (tx * wanted.x + tz * wanted.z < 0) kept = 0
  const turnRate =
    RAIL_TURN_RATE_SLOW + (RAIL_TURN_RATE_FAST - RAIL_TURN_RATE_SLOW) * Math.min(1, speed / 8)
  let turn = wrapAngle(Math.atan2(tx, tz) - yaw)
  // In reverse it is the tail that leads along the rail
  if (Math.abs(turn) > Math.PI / 2) turn = wrapAngle(turn + Math.PI)
  const nose = turn * (1 - Math.exp(-turnRate * dt))
  return { vx: tx * kept + n.x * 0.6, vz: tz * kept + n.z * 0.6, yaw: yaw + nose }
}
