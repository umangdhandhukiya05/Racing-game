import { memo, useEffect, useMemo } from 'react'
import { useGLTF } from '@react-three/drei'
import {
  BufferAttribute,
  BufferGeometry,
  CatmullRomCurve3,
  Euler,
  Material,
  Matrix4,
  Mesh,
  Object3D,
  Quaternion,
  Vector3,
} from 'three'
import {
  InteractiveStreetPoles,
  type StreetPoleKind,
  type StreetPolePart,
  type StreetPoleSpawn,
} from './InteractiveProps'

export const CHEVRON_SIGN_URL = '/assets/models/props/chevron-alignment-sign.glb'
export const NO_PARKING_SIGN_URL = '/assets/models/props/no-parking-sign.glb'
export const CURVE_AHEAD_SIGN_URL = '/assets/models/props/curve-ahead-sign.glb'

useGLTF.preload(CHEVRON_SIGN_URL)
useGLTF.preload(NO_PARKING_SIGN_URL)
useGLTF.preload(CURVE_AHEAD_SIGN_URL)

const WORLD_UP = new Vector3(0, 1, 0)
const SIDEWALK_SURFACE_Y = 0.25

export interface RoadSignBuildingObstacle {
  x: number
  z: number
  halfW: number
  halfD: number
  yaw: number
}

export interface RoadSignPlacementContext {
  curve: CatmullRomCurve3
  rampCenters: Array<{ x: number; z: number }>
  existingPoles: Array<{ x: number; z: number }>
  buildings: RoadSignBuildingObstacle[]
}

interface SignPartBlueprint {
  geometry: BufferGeometry
  material: Material | Material[]
  isFaceMat: boolean
}

function extractSignBlueprints(root: Object3D, faceMatName: string): SignPartBlueprint[] {
  root.updateMatrixWorld(true)
  const parts: SignPartBlueprint[] = []

  root.traverse((obj) => {
    if (!(obj instanceof Mesh) || !obj.geometry) return
    const mat = obj.material
    const isFaceMat = Array.isArray(mat)
      ? mat.some((m) => m?.name === faceMatName)
      : (mat as Material)?.name === faceMatName

    const bakedBase = obj.geometry.clone()
    bakedBase.applyMatrix4(obj.matrixWorld)
    parts.push({
      geometry: bakedBase,
      material: mat,
      isFaceMat,
    })
  })

  return parts
}

function instantiateRotatedSignParts(
  blueprints: SignPartBlueprint[],
  yawRad: number,
  mirrorFaceU: boolean,
  prefix: string,
): StreetPolePart[] {
  const rotMat = new Matrix4().makeRotationY(yawRad)

  return blueprints.map((bp, idx) => {
    const geo = bp.geometry.clone()
    geo.applyMatrix4(rotMat)

    if (mirrorFaceU && bp.isFaceMat) {
      const uvAttr = geo.getAttribute('uv') as BufferAttribute | undefined
      if (uvAttr) {
        for (let i = 0; i < uvAttr.count; i++) {
          uvAttr.setX(i, 1 - uvAttr.getX(i))
        }
        uvAttr.needsUpdate = true
      }
    }

    const posAttr = geo.getAttribute('position') as BufferAttribute
    const origPositions = (posAttr.array as Float32Array).slice()

    return {
      key: `${prefix}-part-${idx}`,
      geometry: geo,
      origPositions,
      material: bp.material,
      isLampGlow: false,
    }
  })
}

function isInsideBuilding(x: number, z: number, b: RoadSignBuildingObstacle, margin = 1.4): boolean {
  const dx = x - b.x
  const dz = z - b.z
  const cos = Math.cos(-b.yaw)
  const sin = Math.sin(-b.yaw)
  const lx = dx * cos - dz * sin
  const lz = dx * sin + dz * cos
  return Math.abs(lx) < b.halfW + margin && Math.abs(lz) < b.halfD + margin
}

export interface TrackRoadSignsProps {
  context: RoadSignPlacementContext | null
  resetVersion: number
  onSignHit: (kind: StreetPoleKind, pos: [number, number, number], speed: number) => void
}

/**
 * Generates authentic interactive 3D road signs (`chevron-alignment-sign`,
 * `curve-ahead-sign`, `no-parking-sign`) aligned along curvy track bends and urban sidewalks.
 */
export const TrackRoadSigns = memo(function TrackRoadSigns({
  context,
  resetVersion,
  onSignHit,
}: TrackRoadSignsProps) {
  const { scene: chevronScene } = useGLTF(CHEVRON_SIGN_URL)
  const { scene: curveScene } = useGLTF(CURVE_AHEAD_SIGN_URL)
  const { scene: noParkScene } = useGLTF(NO_PARKING_SIGN_URL)

  const blueprints = useMemo(() => {
    return {
      chevron: extractSignBlueprints(chevronScene, 'Sign_Chevron'),
      curveAhead: extractSignBlueprints(curveScene, 'Sign_Curve'),
      noParking: extractSignBlueprints(noParkScene, 'Sign_Nopark'),
    }
  }, [chevronScene, curveScene, noParkScene])

  useEffect(() => {
    return () => {
      blueprints.chevron.forEach((p) => p.geometry.dispose())
      blueprints.curveAhead.forEach((p) => p.geometry.dispose())
      blueprints.noParking.forEach((p) => p.geometry.dispose())
    }
  }, [blueprints])

  const signSpawns = useMemo<StreetPoleSpawn[]>(() => {
    if (!context) return []
    const { curve, rampCenters, existingPoles, buildings } = context
    const curveLen = Math.max(120, curve.getLength())
    const sampleCount = 260
    const ds = curveLen / sampleCount

    const points = Array.from({ length: sampleCount }, (_, i) => curve.getPointAt(i / sampleCount))
    const tangents = Array.from({ length: sampleCount }, (_, i) =>
      curve.getTangentAt(i / sampleCount).normalize(),
    )

    // Measure smoothed signed curvature (rad/m): negative = left turn, positive = right turn
    const span = 4
    const arcSpan = Math.max(4, ds * span * 2)
    const curvatures = new Float32Array(sampleCount)
    for (let i = 0; i < sampleCount; i++) {
      const tPrev = tangents[(i - span + sampleCount) % sampleCount]
      const tNext = tangents[(i + span) % sampleCount]
      const cross = tPrev.x * tNext.z - tPrev.z * tNext.x
      const dot = Math.max(-1, Math.min(1, tPrev.x * tNext.x + tPrev.z * tNext.z))
      curvatures[i] = Math.atan2(cross, dot) / arcSpan
    }

    // Group contiguous curvy segments with wrap-around awareness
    interface CurveSegment {
      indices: number[]
      isLeftTurn: boolean
      peakAbsCurvature: number
    }
    const rawRuns: Array<{ indices: number[]; sign: -1 | 1 }> = []
    const CURVE_ENTRY_THRESHOLD = 0.0082
    let currentRun: { indices: number[]; sign: -1 | 1 } | null = null

    for (let i = 0; i < sampleCount; i++) {
      const k = curvatures[i]
      if (Math.abs(k) >= CURVE_ENTRY_THRESHOLD) {
        const sgn: -1 | 1 = k < 0 ? -1 : 1
        if (currentRun && currentRun.sign === sgn) {
          currentRun.indices.push(i)
        } else {
          if (currentRun) rawRuns.push(currentRun)
          currentRun = { indices: [i], sign: sgn }
        }
      } else if (currentRun) {
        rawRuns.push(currentRun)
        currentRun = null
      }
    }
    if (currentRun) rawRuns.push(currentRun)

    // Merge segment wrapping across t=1 -> t=0 seam
    if (
      rawRuns.length >= 2 &&
      rawRuns[0].indices[0] === 0 &&
      rawRuns[rawRuns.length - 1].indices[rawRuns[rawRuns.length - 1].indices.length - 1] ===
        sampleCount - 1 &&
      rawRuns[0].sign === rawRuns[rawRuns.length - 1].sign
    ) {
      const last = rawRuns.pop()!
      rawRuns[0].indices = [...last.indices, ...rawRuns[0].indices]
    }

    const curveSegments: CurveSegment[] = []
    for (const run of rawRuns) {
      let totalAngle = 0
      let peakK = 0
      for (const idx of run.indices) {
        const absK = Math.abs(curvatures[idx])
        totalAngle += absK * ds
        if (absK > peakK) peakK = absK
      }
      if (totalAngle >= 0.28 && run.indices.length >= 4) {
        curveSegments.push({
          indices: run.indices,
          isLeftTurn: run.sign < 0,
          peakAbsCurvature: peakK,
        })
      }
    }

    const placed: StreetPoleSpawn[] = []
    const placedCoords: Array<{ x: number; z: number; kind: StreetPoleKind }> = []

    const isClearSpot = (x: number, z: number, minOtherSignDist: number, minSameDist: number, kind: StreetPoleKind) => {
      // Never intrude onto 16m drivable asphalt (+ curb margin)
      for (let i = 0; i < points.length; i += 2) {
        const dx = points[i].x - x
        const dz = points[i].z - z
        if (dx * dx + dz * dz < 8.6 * 8.6) return false
      }
      for (const ramp of rampCenters) {
        if (Math.hypot(ramp.x - x, ramp.z - z) < 18) return false
      }
      for (const pole of existingPoles) {
        if (Math.hypot(pole.x - x, pole.z - z) < 4.5) return false
      }
      for (const b of buildings) {
        if (isInsideBuilding(x, z, b)) return false
      }
      for (const p of placedCoords) {
        const minDist = p.kind === kind ? minSameDist : minOtherSignDist
        if (Math.hypot(p.x - x, p.z - z) < minDist) return false
      }
      return true
    }

    const driverLeft = new Vector3()
    const outsideDir = new Vector3()
    const faceDir = new Vector3()

    // 1. Place outer-bend Chevron Alignment arrays & upstream Curve Ahead warning signs on every curve
    curveSegments.forEach((seg, segIdx) => {
      // Upstream Curve Ahead warning sign ~32m before curve entry on right sidewalk
      if (seg.peakAbsCurvature >= 0.0105) {
        const entryIdx = seg.indices[0]
        const leadSteps = Math.round(32 / ds)
        const warnIdx = (entryIdx - leadSteps + sampleCount) % sampleCount
        const warnPt = points[warnIdx]
        const warnTan = tangents[warnIdx]
        driverLeft.crossVectors(WORLD_UP, warnTan).normalize()

        const signX = warnPt.x - driverLeft.x * 9.75
        const signZ = warnPt.z - driverLeft.z * 9.75
        if (isClearSpot(signX, signZ, 8.5, 16.0, 'curve-sign')) {
          faceDir
            .set(-warnTan.x * 0.92 + driverLeft.x * 0.39, 0, -warnTan.z * 0.92 + driverLeft.z * 0.39)
            .normalize()
          const yaw = Math.atan2(faceDir.x, faceDir.z)
          const key = `roadsign-curve-${segIdx}-${warnIdx}`
          placedCoords.push({ x: signX, z: signZ, kind: 'curve-sign' })
          placed.push({
            key,
            kind: 'curve-sign',
            basePosition: [signX, SIDEWALK_SURFACE_Y, signZ],
            height: 2.48,
            radius: 0.3,
            parts: instantiateRotatedSignParts(blueprints.curveAhead, yaw, seg.isLeftTurn, key),
          })
        }
      }

      // Outer-wall Chevron Alignment array guiding drivers cleanly around the apex
      const chevronStep = Math.max(2, Math.round(15.5 / ds))
      const firstOffset = Math.min(2, Math.floor(seg.indices.length * 0.15))
      for (let k = firstOffset; k < seg.indices.length - 1; k += chevronStep) {
        const idx = seg.indices[k]
        const pt = points[idx]
        const tan = tangents[idx]
        driverLeft.crossVectors(WORLD_UP, tan).normalize()

        // Left turn curves away from driverRight -> outside sidewalk is driverRight (-driverLeft)
        // Right turn curves away from driverLeft -> outside sidewalk is driverLeft (+driverLeft)
        if (seg.isLeftTurn) {
          outsideDir.copy(driverLeft).negate()
        } else {
          outsideDir.copy(driverLeft)
        }

        const signX = pt.x + outsideDir.x * 10.15
        const signZ = pt.z + outsideDir.z * 10.15
        if (!isClearSpot(signX, signZ, 7.5, 11.8, 'chevron')) continue

        faceDir
          .set(-tan.x * 0.82 - outsideDir.x * 0.57, 0, -tan.z * 0.82 - outsideDir.z * 0.57)
          .normalize()
        const yaw = Math.atan2(faceDir.x, faceDir.z)
        const key = `roadsign-chevron-${segIdx}-${idx}`
        placedCoords.push({ x: signX, z: signZ, kind: 'chevron' })
        placed.push({
          key,
          kind: 'chevron',
          basePosition: [signX, SIDEWALK_SURFACE_Y, signZ],
          height: 1.57,
          radius: 0.42,
          parts: instantiateRotatedSignParts(blueprints.chevron, yaw, seg.isLeftTurn, key),
        })
      }
    })

    // 2. Place No Parking signs along clean urban straightaways & city sidewalks
    const noParkStep = Math.max(6, Math.round(54 / ds))
    let straightOrder = 0
    for (let i = 4; i < sampleCount; i += noParkStep) {
      if (Math.abs(curvatures[i]) > 0.0065) continue
      const pt = points[i]
      const tan = tangents[i]
      driverLeft.crossVectors(WORLD_UP, tan).normalize()

      const useLeftSidewalk = straightOrder % 2 === 1
      straightOrder += 1
      const sideX = useLeftSidewalk ? driverLeft.x : -driverLeft.x
      const sideZ = useLeftSidewalk ? driverLeft.z : -driverLeft.z
      const signX = pt.x + sideX * 9.75
      const signZ = pt.z + sideZ * 9.75
      if (!isClearSpot(signX, signZ, 10.0, 26.0, 'no-parking')) continue

      const travelDir = useLeftSidewalk ? 1 : -1 // Left sidewalk faces Wrong Side / opposite stream too
      faceDir
        .set(
          tan.x * travelDir * 0.92 - sideX * 0.39,
          0,
          tan.z * travelDir * 0.92 - sideZ * 0.39,
        )
        .normalize()
      const yaw = Math.atan2(faceDir.x, faceDir.z)
      const key = `roadsign-nopark-${i}`
      placedCoords.push({ x: signX, z: signZ, kind: 'no-parking' })
      placed.push({
        key,
        kind: 'no-parking',
        basePosition: [signX, SIDEWALK_SURFACE_Y, signZ],
        height: 2.42,
        radius: 0.28,
        parts: instantiateRotatedSignParts(blueprints.noParking, yaw, false, key),
      })
    }

    return placed
  }, [context, blueprints])

  useEffect(() => {
    return () => {
      signSpawns.forEach((spawn) => {
        spawn.parts.forEach((part) => part.geometry.dispose())
      })
    }
  }, [signSpawns])

  if (signSpawns.length === 0) return null

  return (
    <InteractiveStreetPoles
      poles={signSpawns}
      resetVersion={resetVersion}
      onPoleHit={onSignHit}
    />
  )
})

export function buildRoadSignBuildings(
  cuboids: Array<{
    args: [number, number, number]
    position: [number, number, number]
    quaternion: [number, number, number, number]
  }>,
): RoadSignBuildingObstacle[] {
  const bQuat = new Quaternion()
  const bEuler = new Euler(0, 0, 0, 'YXZ')
  return cuboids.map((b) => {
    bQuat.set(b.quaternion[0], b.quaternion[1], b.quaternion[2], b.quaternion[3])
    bEuler.setFromQuaternion(bQuat, 'YXZ')
    return {
      x: b.position[0],
      z: b.position[2],
      halfW: b.args[0],
      halfD: b.args[2],
      yaw: bEuler.y,
    }
  })
}
