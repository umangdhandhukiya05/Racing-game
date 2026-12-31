import { Vector3 } from 'three'
import { type TrackConfig } from '../../data/tracks'

export function wrappedProgressOffset(t: number, startT = 0.008): number {
  let diff = t - startT
  if (diff > 0.5) diff -= 1
  if (diff < -0.5) diff += 1
  return diff
}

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

export function shuffleArray<T>(items: T[]): T[] {
  const arr = [...items]
  for (let i = arr.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1))
    ;[arr[i], arr[j]] = [arr[j], arr[i]]
  }
  return arr
}
