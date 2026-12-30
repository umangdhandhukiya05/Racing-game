import { memo, useEffect, useMemo, useRef } from 'react'
import { useFrame } from '@react-three/fiber'
import { CuboidCollider, RigidBody } from '@react-three/rapier'
import {
  CanvasTexture,
  CatmullRomCurve3,
  MeshStandardMaterial,
  RepeatWrapping,
  SRGBColorSpace,
  Vector3,
} from 'three'

export interface BoostPadConfig {
  id: string
  position: [number, number, number]
  rotationY: number
  width: number
  length: number
  boostDuration: number
  boostStrength: number
}

interface PadRouteBlueprint {
  t: number
  lateralOffset: number
  width: number
  length: number
  boostDuration: number
  boostStrength: number
}

// Strategic flat-road boost strips placed along straightaways and ramp approaches
const TRACK_PAD_BLUEPRINTS: PadRouteBlueprint[] = [
  { t: 0.055, lateralOffset: 1.8, width: 3.1, length: 7.4, boostDuration: 2.0, boostStrength: 1.15 },
  { t: 0.25, lateralOffset: -2.0, width: 3.2, length: 7.8, boostDuration: 2.3, boostStrength: 1.28 },
  { t: 0.51, lateralOffset: 1.8, width: 3.2, length: 8.2, boostDuration: 2.4, boostStrength: 1.32 },
  { t: 0.67, lateralOffset: -1.8, width: 3.1, length: 7.4, boostDuration: 2.1, boostStrength: 1.2 },
  { t: 0.89, lateralOffset: 0.0, width: 3.4, length: 8.4, boostDuration: 2.5, boostStrength: 1.35 },
]

/**
 * Generates multiple track-aligned boost pad placements along the road spline,
 * avoiding stunt ramps so pads sit flush on flat asphalt.
 */
export function generateTrackBoostPads(
  curve: CatmullRomCurve3,
  rampCenters: Array<{ x: number; z: number }>,
  /** Height of the pad origin, just above this track's asphalt so the pad lies on it. */
  padY: number,
): BoostPadConfig[] {
  const worldUp = new Vector3(0, 1, 0)
  const right = new Vector3()
  const pads: BoostPadConfig[] = []

  TRACK_PAD_BLUEPRINTS.forEach((bp, idx) => {
    const pt = curve.getPointAt(bp.t % 1)
    const tan = curve.getTangentAt(bp.t % 1).normalize()
    right.crossVectors(worldUp, tan).normalize()
    pt.addScaledVector(right, bp.lateralOffset)

    // Safety guard: nudge forward slightly if any ramp sits nearby
    const nearRamp = rampCenters.some((r) => Math.hypot(r.x - pt.x, r.z - pt.z) < 16)
    if (nearRamp) {
      const shiftedT = (bp.t + 0.028) % 1
      const shiftedPt = curve.getPointAt(shiftedT)
      const shiftedTan = curve.getTangentAt(shiftedT).normalize()
      right.crossVectors(worldUp, shiftedTan).normalize()
      shiftedPt.addScaledVector(right, bp.lateralOffset)
      pads.push({
        id: `boost-pad-${idx}`,
        position: [shiftedPt.x, padY, shiftedPt.z],
        rotationY: Math.atan2(shiftedTan.x, shiftedTan.z),
        width: bp.width,
        length: bp.length,
        boostDuration: bp.boostDuration,
        boostStrength: bp.boostStrength,
      })
      return
    }

    pads.push({
      id: `boost-pad-${idx}`,
      position: [pt.x, padY, pt.z],
      rotationY: Math.atan2(tan.x, tan.z),
      width: bp.width,
      length: bp.length,
      boostDuration: bp.boostDuration,
      boostStrength: bp.boostStrength,
    })
  })

  return pads
}

function createBoostChevronTexture(): CanvasTexture {
  const w = 256
  const h = 512
  const canvas = document.createElement('canvas')
  canvas.width = w
  canvas.height = h
  const ctx = canvas.getContext('2d')!

  // Recessed brushed dark slate-steel backing plate
  ctx.fillStyle = '#141923'
  ctx.fillRect(0, 0, w, h)

  // Subtle metallic grid & edge borders
  ctx.fillStyle = '#1f2937'
  ctx.fillRect(0, 0, 14, h)
  ctx.fillRect(w - 14, 0, 14, h)
  ctx.fillStyle = '#f59e0b'
  ctx.fillRect(14, 0, 6, h)
  ctx.fillRect(w - 20, 0, 6, h)

  // 4 clean motorsport directional chevrons pointing toward +Z (canvas +Y)
  const chevronCount = 4
  const step = h / chevronCount
  for (let i = 0; i < chevronCount; i++) {
    const cy = i * step + step * 0.56
    const tipY = cy + step * 0.24
    const shoulderY = cy - step * 0.22
    const thickness = step * 0.2

    // Subtle cool-amber outer border + clean sky-cyan core chevron
    ctx.beginPath()
    ctx.moveTo(34, shoulderY - thickness)
    ctx.lineTo(w * 0.5, tipY - thickness)
    ctx.lineTo(w - 34, shoulderY - thickness)
    ctx.lineTo(w - 34, shoulderY)
    ctx.lineTo(w * 0.5, tipY)
    ctx.lineTo(34, shoulderY)
    ctx.closePath()

    const grad = ctx.createLinearGradient(34, shoulderY - thickness, w - 34, tipY)
    grad.addColorStop(0, '#0284c7')
    grad.addColorStop(0.5, '#38bdf8')
    grad.addColorStop(1, '#fb923c')
    ctx.fillStyle = grad
    ctx.fill()

    // Crisp bright center highlight spine
    ctx.strokeStyle = 'rgba(248, 250, 252, 0.78)'
    ctx.lineWidth = 3
    ctx.beginPath()
    ctx.moveTo(46, shoulderY - thickness * 0.45)
    ctx.lineTo(w * 0.5, tipY - thickness * 0.45)
    ctx.lineTo(w - 46, shoulderY - thickness * 0.45)
    ctx.stroke()
  }

  const tex = new CanvasTexture(canvas)
  tex.colorSpace = SRGBColorSpace
  tex.wrapS = RepeatWrapping
  tex.wrapT = RepeatWrapping
  tex.repeat.set(1, 2)
  tex.needsUpdate = true
  return tex
}

export interface BoostPadItemProps {
  pad: BoostPadConfig
  playerPosRef: React.RefObject<{ x: number; y: number; z: number }>
  onBoostTriggered: (pad: BoostPadConfig) => void
}

function BoostPadItem({ pad, playerPosRef, onBoostTriggered }: BoostPadItemProps) {
  const matRef = useRef<MeshStandardMaterial | null>(null)
  const insideCountRef = useRef(0)
  const triggerFlashRef = useRef(0)

  const chevronTex = useMemo(() => createBoostChevronTexture(), [])

  useEffect(() => {
    return () => {
      chevronTex.dispose()
    }
  }, [chevronTex])

  useFrame((_, rawDelta) => {
    const dt = Math.min(0.05, rawDelta)
    const p = playerPosRef.current
    const dx = p.x - pad.position[0]
    const dz = p.z - pad.position[2]
    const dist = Math.hypot(dx, dz)

    // Smooth proximity acceleration: chevron arrows scroll faster as car closes within 36m
    const proximity = Math.max(0, Math.min(1, 1 - (dist - 5) / 34))
    triggerFlashRef.current = Math.max(0, triggerFlashRef.current - dt * 1.8)

    const scrollSpeed = 0.95 + proximity * 2.1 + triggerFlashRef.current * 2.2
    chevronTex.offset.y = (chevronTex.offset.y + dt * scrollSpeed) % 1

    if (matRef.current) {
      matRef.current.emissiveIntensity =
        0.55 + proximity * 0.7 + triggerFlashRef.current * 0.85
    }
  })

  return (
    <RigidBody
      type="fixed"
      colliders={false}
      position={pad.position}
      rotation={[0, pad.rotationY, 0]}
      onIntersectionEnter={({ other }) => {
        if (other.rigidBodyObject?.name !== 'player-vehicle') return
        const wasInside = insideCountRef.current > 0
        insideCountRef.current += 1
        if (wasInside) return
        triggerFlashRef.current = 1
        onBoostTriggered(pad)
      }}
      onIntersectionExit={({ other }) => {
        if (other.rigidBodyObject?.name !== 'player-vehicle') return
        insideCountRef.current = Math.max(0, insideCountRef.current - 1)
      }}
    >
      <CuboidCollider
        sensor
        args={[pad.width * 0.52, 0.95, pad.length * 0.5]}
        position={[0, 0.7, 0]}
      />

      {/* Road-integrated chamfered steel base plate */}
      <mesh position={[0, 0.004, 0]} receiveShadow>
        <boxGeometry args={[pad.width + 0.24, 0.022, pad.length + 0.22]} />
        <meshStandardMaterial color="#1e2430" metalness={0.65} roughness={0.45} />
      </mesh>

      {/* Directional animated boost pad surface */}
      <mesh
        position={[0, 0.017, 0]}
        rotation={[-Math.PI / 2, 0, 0]}
        receiveShadow
      >
        <planeGeometry args={[pad.width, pad.length]} />
        <meshStandardMaterial
          ref={matRef}
          map={chevronTex}
          emissiveMap={chevronTex}
          emissive="#bae6fd"
          emissiveIntensity={0.6}
          roughness={0.34}
          metalness={0.25}
          polygonOffset
          polygonOffsetFactor={-2}
          polygonOffsetUnits={-2}
        />
      </mesh>
    </RigidBody>
  )
}

export interface TrackBoostPadsProps {
  pads: BoostPadConfig[]
  playerPosRef: React.RefObject<{ x: number; y: number; z: number }>
  onBoostTriggered: (pad: BoostPadConfig) => void
}

/** Renders all configured sensor-backed boost pads along the fixed circuit track. */
export const TrackBoostPads = memo(function TrackBoostPads({
  pads,
  playerPosRef,
  onBoostTriggered,
}: TrackBoostPadsProps) {
  return (
    <>
      {pads.map((pad) => (
        <BoostPadItem
          key={pad.id}
          pad={pad}
          playerPosRef={playerPosRef}
          onBoostTriggered={onBoostTriggered}
        />
      ))}
    </>
  )
})
