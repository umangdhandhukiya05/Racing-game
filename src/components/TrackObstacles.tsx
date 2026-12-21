import { memo, useEffect, useMemo } from 'react'
import {
  BufferAttribute,
  CatmullRomCurve3,
  CylinderGeometry,
  Matrix4,
  MeshStandardMaterial,
  Vector3,
} from 'three'
import type { TrackConfig } from '../data/tracks'
import {
  InteractiveStreetPoles,
  type StreetPoleKind,
  type StreetPolePart,
  type StreetPoleSpawn,
} from './InteractiveProps'

export interface TrackObstaclesProps {
  track: TrackConfig
  curve: CatmullRomCurve3 | null
  resetVersion: number
  onObstacleHit: (kind: StreetPoleKind, pos: [number, number, number], speed: number) => void
}

function makePart(
  key: string,
  geo: CylinderGeometry,
  yOffset: number,
  mat: MeshStandardMaterial,
): StreetPolePart {
  const cloned = geo.clone()
  cloned.applyMatrix4(new Matrix4().makeTranslation(0, yOffset, 0))
  const posAttr = cloned.getAttribute('position') as BufferAttribute
  const origPositions = (posAttr.array as Float32Array).slice()
  return {
    key,
    geometry: cloned,
    origPositions,
    material: mat,
    isLampGlow: false,
  }
}

/**
 * Places interactive smashable traffic cones and safety crash barrels along
 * corner apexes, chicanes, and road shoulders on Tunnel Hairpin and Sakura Blossom.
 */
export const TrackObstacles = memo(function TrackObstacles({
  track,
  curve,
  resetVersion,
  onObstacleHit,
}: TrackObstaclesProps) {
  const sharedAssets = useMemo(() => {
    const coneBaseGeo = new CylinderGeometry(0.32, 0.34, 0.08, 12)
    const coneBodyGeo = new CylinderGeometry(0.08, 0.25, 0.78, 12)
    const coneStripeGeo = new CylinderGeometry(0.145, 0.195, 0.22, 12)

    const barrelBodyGeo = new CylinderGeometry(0.34, 0.34, 0.96, 14)
    const barrelStripeGeo = new CylinderGeometry(0.352, 0.352, 0.26, 14)
    const barrelCapGeo = new CylinderGeometry(0.31, 0.34, 0.08, 14)

    const orangeMat = new MeshStandardMaterial({
      color: '#f97316',
      roughness: 0.42,
      metalness: 0.08,
    })
    const whiteStripeMat = new MeshStandardMaterial({
      color: '#f8fafc',
      emissive: '#e2e8f0',
      emissiveIntensity: 0.18,
      roughness: 0.3,
    })
    const baseMat = new MeshStandardMaterial({
      color: '#18181b',
      roughness: 0.88,
      metalness: 0.05,
    })
    const yellowBarrelMat = new MeshStandardMaterial({
      color: '#eab308',
      roughness: 0.4,
      metalness: 0.12,
    })

    return {
      geos: [
        coneBaseGeo,
        coneBodyGeo,
        coneStripeGeo,
        barrelBodyGeo,
        barrelStripeGeo,
        barrelCapGeo,
      ],
      mats: [orangeMat, whiteStripeMat, baseMat, yellowBarrelMat],
      coneBaseGeo,
      coneBodyGeo,
      coneStripeGeo,
      barrelBodyGeo,
      barrelStripeGeo,
      barrelCapGeo,
      orangeMat,
      whiteStripeMat,
      baseMat,
      yellowBarrelMat,
    }
  }, [])

  const spawns = useMemo<StreetPoleSpawn[]>(() => {
    if (!curve || (!track.isTunnelCircuit && !track.isBlossomCircuit)) return []

    const roadY = track.isTunnelCircuit ? 0.05 : 0.0
    const roadHalf = track.roadWidthM * 0.5
    const outerLane = Math.max(4.5, roadHalf - 2.6)
    const innerChicane = Math.max(2.6, roadHalf * 0.36)
    const worldUp = new Vector3(0, 1, 0)
    const pt = new Vector3()
    const tan = new Vector3()
    const right = new Vector3()
    const out: StreetPoleSpawn[] = []

    // Deterministic clusters of cones & barrels (skipping start grid & finish zone)
    const clusterTs = [
      0.08, 0.13, 0.19, 0.24, 0.31, 0.37, 0.43, 0.49, 0.56, 0.62, 0.69, 0.75, 0.82, 0.88,
    ]

    clusterTs.forEach((tCenter, cIdx) => {
      const side = cIdx % 2 === 0 ? 1 : -1
      const isBarrelCluster = cIdx % 3 === 1
      const patternCount = isBarrelCluster ? 3 : 4
      const baseLat = cIdx % 4 === 2 ? side * innerChicane : side * outerLane

      for (let k = 0; k < patternCount; k++) {
        const t = tCenter + k * 0.0038
        if (t <= 0.055 || t >= 0.935) continue

        curve.getPointAt(t, pt)
        curve.getTangentAt(t, tan).normalize()
        right.crossVectors(worldUp, tan).normalize()

        const latJitter = (k - (patternCount - 1) * 0.5) * 0.45 * side
        const wx = pt.x + right.x * (baseLat + latJitter)
        const wz = pt.z + right.z * (baseLat + latJitter)
        const key = `obs-${track.id}-${cIdx}-${k}`

        if (isBarrelCluster) {
          out.push({
            key,
            kind: 'chevron',
            basePosition: [wx, roadY, wz],
            height: 1.04,
            radius: 0.4,
            parts: [
              makePart(`${key}-body`, sharedAssets.barrelBodyGeo, 0.48, sharedAssets.yellowBarrelMat),
              makePart(`${key}-stripe`, sharedAssets.barrelStripeGeo, 0.52, sharedAssets.whiteStripeMat),
              makePart(`${key}-cap`, sharedAssets.barrelCapGeo, 0.98, sharedAssets.baseMat),
            ],
          })
        } else {
          out.push({
            key,
            kind: 'curve-sign',
            basePosition: [wx, roadY, wz],
            height: 0.92,
            radius: 0.36,
            parts: [
              makePart(`${key}-base`, sharedAssets.coneBaseGeo, 0.04, sharedAssets.baseMat),
              makePart(`${key}-body`, sharedAssets.coneBodyGeo, 0.45, sharedAssets.orangeMat),
              makePart(`${key}-stripe`, sharedAssets.coneStripeGeo, 0.48, sharedAssets.whiteStripeMat),
            ],
          })
        }
      }
    })

    return out
  }, [curve, track.id, track.isTunnelCircuit, track.isBlossomCircuit, track.roadWidthM, sharedAssets])

  useEffect(() => {
    return () => {
      spawns.forEach((s) => s.parts.forEach((p) => p.geometry.dispose()))
    }
  }, [spawns])

  useEffect(() => {
    return () => {
      sharedAssets.geos.forEach((g) => g.dispose())
      sharedAssets.mats.forEach((m) => m.dispose())
    }
  }, [sharedAssets])

  if (spawns.length === 0) return null

  return (
    <InteractiveStreetPoles
      poles={spawns}
      resetVersion={resetVersion}
      onPoleHit={onObstacleHit}
    />
  )
})
