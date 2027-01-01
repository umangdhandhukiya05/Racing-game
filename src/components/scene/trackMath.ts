import { Vector3, type CatmullRomCurve3 } from 'three'
import { type TrackConfig } from '../../data/tracks'

export function wrappedProgressOffset(t: number, startT = 0.008): number {
  let diff = t - startT
  if (diff > 0.5) diff -= 1
  if (diff < -0.5) diff += 1
  return diff
}

/** Opposite of race progress: where on the track curve (0..1) a car with this much progress is */
export function progressToCurveT(progress: number, startLineT: number, closed: boolean): number {
  return closed
    ? (((progress + startLineT) % 1) + 1) % 1
    : Math.max(0.002, Math.min(0.998, progress * (SPRINT_FINISH_T - startLineT) + startLineT))
}

const point = new Vector3()
const tangent = new Vector3()

/** Metres from the middle of the road, positive to the left */
export function lateralOffsetAt(curve: CatmullRomCurve3, curveT: number, x: number, z: number): number {
  curve.getPointAt(curveT, point)
  curve.getTangentAt(curveT, tangent)
  const length = Math.hypot(tangent.x, tangent.z) || 1
  return ((x - point.x) * tangent.z - (z - point.z) * tangent.x) / length
}

/** Where the finish line of a point-to-point track is on its curve */
const SPRINT_FINISH_T = 0.985

export const TRACK_PROGRESS_SEGMENTS = 360

/**
 * Projects a world position onto evenly spaced centerline samples and returns continuous
 * progress (0..1), interpolated between samples so it is comparable with AI car progress.
 */
export function projectTrackProgress(samples: Vector3[], x: number, z: number): number {
  const segments = samples.length - 1
  let bestT = 0
  let bestDistSq = Infinity
  for (let i = 0; i < segments; i++) {
    const a = samples[i]
    const b = samples[i + 1]
    const abX = b.x - a.x
    const abZ = b.z - a.z
    const lenSq = abX * abX + abZ * abZ
    const f =
      lenSq > 0 ? Math.max(0, Math.min(1, ((x - a.x) * abX + (z - a.z) * abZ) / lenSq)) : 0
    const dx = a.x + abX * f - x
    const dz = a.z + abZ * f - z
    const dSq = dx * dx + dz * dz
    if (dSq < bestDistSq) {
      bestDistSq = dSq
      bestT = (i + f) / segments
    }
  }
  return bestT
}

export function getGridProgressSlots(curveLengthM: number, track: TrackConfig) {
  const safeLen = Math.max(400, curveLengthM)
  const leadT = track.gridLeadMeters / safeLen
  const rowT = track.gridRowSpacingMeters / safeLen
  const normalize = (v: number) =>
    track.isPointToPoint ? Math.max(0.002, Math.min(0.98, v)) : ((v % 1) + 1) % 1
  return {
    p1: normalize(track.startLineT - leadT),
    p2: normalize(track.startLineT - leadT - rowT),
    p3: normalize(track.startLineT - leadT - rowT * 2),
    p4: normalize(track.startLineT - leadT - rowT * 3),
    player: normalize(track.startLineT - leadT - rowT * 4),
    camMid: normalize(track.startLineT - leadT - rowT * 1.8),
  }
}

/** Places on the starting grid, front to back */
export function getGridPlaces(curveLengthM: number, track: TrackConfig) {
  const slots = getGridProgressSlots(curveLengthM, track)
  return [slots.p1, slots.p2, slots.p3, slots.p4, slots.player].map((progress, idx) => ({
    progress,
    lane: idx % 2 === 0 ? -2.4 : 2.4,
  }))
}

export function shuffleArray<T>(items: T[]): T[] {
  const arr = [...items]
  for (let i = arr.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1))
    ;[arr[i], arr[j]] = [arr[j], arr[i]]
  }
  return arr
}
