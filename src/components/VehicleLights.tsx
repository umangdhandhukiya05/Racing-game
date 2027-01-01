import { useEffect, useMemo, useRef } from 'react'
import { useFrame } from '@react-three/fiber'
import {
  AdditiveBlending,
  CanvasTexture,
  PointLight,
  Sprite,
  SpriteMaterial,
} from 'three'
import type { VehicleLightAnchors } from '../utils/carLights'
import { IS_PHONE } from '../utils/device'

function createTailGlowTexture(): CanvasTexture {
  const size = 128
  const canvas = document.createElement('canvas')
  canvas.width = size
  canvas.height = size
  const ctx = canvas.getContext('2d')!
  const half = size / 2
  const grad = ctx.createRadialGradient(half, half, 2, half, half, half)
  grad.addColorStop(0, 'rgba(255, 255, 255, 1)')
  grad.addColorStop(0.28, 'rgba(239, 68, 68, 0.88)')
  grad.addColorStop(0.65, 'rgba(239, 68, 68, 0.24)')
  grad.addColorStop(1, 'rgba(239, 68, 68, 0)')
  ctx.fillStyle = grad
  ctx.fillRect(0, 0, size, size)
  const tex = new CanvasTexture(canvas)
  tex.needsUpdate = true
  return tex
}

export interface VehicleLightsProps {
  anchors: VehicleLightAnchors
  brakingRef: React.RefObject<boolean>
  reversingRef: React.RefObject<boolean>
}

/**
 * Rear brake and reverse taillight glow sprites + asphalt illumination
 * active only while the vehicle is braking or reversing.
 */
export function VehicleLights({
  anchors,
  brakingRef,
  reversingRef,
}: VehicleLightsProps) {
  const brakeLightRef = useRef<PointLight>(null)
  const leftTailFlareRef = useRef<Sprite>(null)
  const rightTailFlareRef = useRef<Sprite>(null)

  const tailTex = useMemo(() => createTailGlowTexture(), [])

  const tailFlareMat = useMemo(
    () =>
      new SpriteMaterial({
        map: tailTex,
        color: '#ff2b2b',
        transparent: true,
        opacity: 0,
        blending: AdditiveBlending,
        depthWrite: false,
        toneMapped: false,
      }),
    [tailTex],
  )

  useEffect(() => {
    return () => {
      tailTex.dispose()
      tailFlareMat.dispose()
    }
  }, [tailTex, tailFlareMat])

  const brakeBlendRef = useRef(0)

  useFrame((_, rawDelta) => {
    const dt = Math.min(0.05, rawDelta)
    const isBraking = Boolean(brakingRef.current)
    const isRev = Boolean(reversingRef.current)

    const targetBrake = isBraking ? 1 : isRev ? 0.65 : 0
    brakeBlendRef.current += (targetBrake - brakeBlendRef.current) * (1 - Math.exp(-22 * dt))

    const bb = brakeBlendRef.current

    if (brakeLightRef.current) {
      brakeLightRef.current.color.set(isRev && !isBraking ? '#fff3dc' : '#ef4444')
      brakeLightRef.current.intensity = isBraking ? 4.4 * bb : isRev ? 2.4 * bb : 0
    }

    tailFlareMat.color.set(isRev && !isBraking ? '#fff3dc' : '#ff2424')
    tailFlareMat.opacity = Math.min(0.95, bb * 0.9)
    const tailScale = 0.28 + bb * 0.28
    const showTail = bb > 0.02
    if (leftTailFlareRef.current) {
      leftTailFlareRef.current.visible = showTail
      leftTailFlareRef.current.scale.set(tailScale, tailScale, 1)
    }
    if (rightTailFlareRef.current) {
      rightTailFlareRef.current.visible = showTail
      rightTailFlareRef.current.scale.set(tailScale, tailScale, 1)
    }
  })

  return (
    <group>
      <sprite
        ref={leftTailFlareRef}
        visible={false}
        position={[anchors.tailX, anchors.tailY, anchors.tailZ - 0.07]}
        scale={[0.38, 0.38, 1]}
        material={tailFlareMat}
        renderOrder={6}
      />
      <sprite
        ref={rightTailFlareRef}
        visible={false}
        position={[-anchors.tailX, anchors.tailY, anchors.tailZ - 0.07]}
        scale={[0.38, 0.38, 1]}
        material={tailFlareMat}
        renderOrder={6}
      />

      {/* Every light adds work to every pixel, so phones show only the glowing lamps */}
      {!IS_PHONE && <pointLight
        ref={brakeLightRef}
        position={[0, anchors.tailY, anchors.tailZ - 0.45]}
        color="#ef4444"
        distance={5.2}
        decay={2}
        intensity={0}
      />}
    </group>
  )
}
