import { useEffect, useMemo, useRef } from 'react'
import { useFrame } from '@react-three/fiber'
import {
  CanvasTexture,
  Color,
  Euler,
  InstancedMesh,
  Matrix4,
  Quaternion,
  Vector3,
} from 'three'

export interface DriftEmitState {
  active: boolean
  intensity: number
  rearLeft: Vector3
  rearRight: Vector3
  velX: number
  velZ: number
  moveYaw: number
}

const SMOKE_COUNT = 96
const SKID_COUNT = 220

interface SmokeParticle {
  alive: boolean
  age: number
  life: number
  pos: Vector3
  vel: Vector3
  baseScale: number
}

function createSmokeTexture(): CanvasTexture {
  const size = 128
  const canvas = document.createElement('canvas')
  canvas.width = size
  canvas.height = size
  const ctx = canvas.getContext('2d')!
  const grad = ctx.createRadialGradient(
    size / 2,
    size / 2,
    4,
    size / 2,
    size / 2,
    size / 2,
  )
  grad.addColorStop(0, 'rgba(235, 238, 245, 0.72)')
  grad.addColorStop(0.42, 'rgba(210, 215, 224, 0.36)')
  grad.addColorStop(1, 'rgba(200, 206, 216, 0)')
  ctx.fillStyle = grad
  ctx.fillRect(0, 0, size, size)

  const tex = new CanvasTexture(canvas)
  tex.needsUpdate = true
  return tex
}

export interface DriftEffectsProps {
  emitRef: React.RefObject<DriftEmitState>
}

/**
 * Renders lightweight instanced rear-tire smoke puffs and lingering asphalt
 * skid marks driven imperatively from `emitRef` with zero per-frame React state.
 */
export function DriftEffects({ emitRef }: DriftEffectsProps) {
  const smokeMeshRef = useRef<InstancedMesh>(null)
  const skidMeshRef = useRef<InstancedMesh>(null)

  const smokeTexture = useMemo(() => createSmokeTexture(), [])

  useEffect(() => {
    smokeTexture.needsUpdate = true
    return () => smokeTexture.dispose()
  }, [smokeTexture])

  const particles = useMemo<SmokeParticle[]>(
    () =>
      Array.from({ length: SMOKE_COUNT }, () => ({
        alive: false,
        age: 0,
        life: 1,
        pos: new Vector3(),
        vel: new Vector3(),
        baseScale: 0.4,
      })),
    [],
  )

  const smokeCursorRef = useRef(0)
  const smokeCooldownRef = useRef(0)
  const skidCursorRef = useRef(0)
  const lastSkidLeftRef = useRef(new Vector3(0, -999, 0))
  const lastSkidRightRef = useRef(new Vector3(0, -999, 0))

  const dummyMatrix = useMemo(() => new Matrix4(), [])
  const dummyPos = useMemo(() => new Vector3(), [])
  const dummyScale = useMemo(() => new Vector3(), [])
  const dummyQuat = useMemo(() => new Quaternion(), [])
  const dummyEuler = useMemo(() => new Euler(), [])
  const dummyColor = useMemo(() => new Color(), [])
  const zeroScale = useMemo(() => new Vector3(0, 0, 0), [])

  // Hide all skid instances initially
  useEffect(() => {
    const skidMesh = skidMeshRef.current
    if (!skidMesh) return
    dummyMatrix.compose(dummyPos.set(0, -50, 0), dummyQuat, zeroScale)
    for (let i = 0; i < SKID_COUNT; i++) {
      skidMesh.setMatrixAt(i, dummyMatrix)
    }
    skidMesh.instanceMatrix.needsUpdate = true
  }, [dummyMatrix, dummyPos, dummyQuat, zeroScale])

  useFrame((state, rawDelta) => {
    const dt = Math.min(0.05, rawDelta)
    const emit = emitRef.current
    const smokeMesh = smokeMeshRef.current
    const skidMesh = skidMeshRef.current

    if (emit && emit.active && emit.intensity > 0.15) {
      smokeCooldownRef.current -= dt
      if (smokeCooldownRef.current <= 0) {
        smokeCooldownRef.current = 0.022
        const spawnTire = (origin: Vector3) => {
          const p = particles[smokeCursorRef.current]
          smokeCursorRef.current = (smokeCursorRef.current + 1) % SMOKE_COUNT
          p.alive = true
          p.age = 0
          p.life = 0.75 + Math.random() * 0.45
          p.pos.set(
            origin.x + (Math.random() - 0.5) * 0.18,
            origin.y + 0.08,
            origin.z + (Math.random() - 0.5) * 0.18,
          )
          p.vel.set(
            emit.velX * 0.14 + (Math.random() - 0.5) * 1.1,
            0.7 + Math.random() * 0.65,
            emit.velZ * 0.14 + (Math.random() - 0.5) * 1.1,
          )
          p.baseScale = 0.45 + emit.intensity * 0.55
        }
        spawnTire(emit.rearLeft)
        spawnTire(emit.rearRight)
      }

      if (skidMesh) {
        const placeSkid = (origin: Vector3, lastPos: Vector3) => {
          const dist = origin.distanceTo(lastPos)
          if (lastPos.y < -100 || dist >= 0.48) {
            const len = lastPos.y < -100 ? 0.55 : Math.min(1.1, Math.max(0.5, dist * 1.15))
            dummyPos.set(origin.x, origin.y + 0.014, origin.z)
            dummyEuler.set(-Math.PI / 2, emit.moveYaw, 0, 'YXZ')
            dummyQuat.setFromEuler(dummyEuler)
            dummyScale.set(0.28, len, 1)
            dummyMatrix.compose(dummyPos, dummyQuat, dummyScale)
            skidMesh.setMatrixAt(skidCursorRef.current, dummyMatrix)
            skidCursorRef.current = (skidCursorRef.current + 1) % SKID_COUNT
            skidMesh.instanceMatrix.needsUpdate = true
            lastPos.copy(origin)
          }
        }
        placeSkid(emit.rearLeft, lastSkidLeftRef.current)
        placeSkid(emit.rearRight, lastSkidRightRef.current)
      }
    } else {
      lastSkidLeftRef.current.set(0, -999, 0)
      lastSkidRightRef.current.set(0, -999, 0)
    }

    if (smokeMesh) {
      for (let i = 0; i < SMOKE_COUNT; i++) {
        const p = particles[i]
        if (!p.alive) {
          dummyMatrix.compose(dummyPos.set(0, -50, 0), dummyQuat, zeroScale)
          smokeMesh.setMatrixAt(i, dummyMatrix)
          continue
        }

        p.age += dt
        if (p.age >= p.life) {
          p.alive = false
          dummyMatrix.compose(dummyPos.set(0, -50, 0), dummyQuat, zeroScale)
          smokeMesh.setMatrixAt(i, dummyMatrix)
          continue
        }

        const progress = p.age / p.life
        p.pos.addScaledVector(p.vel, dt)
        p.vel.multiplyScalar(1 - Math.min(1, dt * 1.8))

        const size = p.baseScale * (0.65 + progress * 2.4)
        dummyQuat.copy(state.camera.quaternion)
        dummyScale.set(size, size, size)
        dummyMatrix.compose(p.pos, dummyQuat, dummyScale)
        smokeMesh.setMatrixAt(i, dummyMatrix)

        const shade = 0.88 - progress * 0.35
        dummyColor.setRGB(shade, shade, shade + 0.02)
        smokeMesh.setColorAt(i, dummyColor)
      }
      smokeMesh.instanceMatrix.needsUpdate = true
      if (smokeMesh.instanceColor) smokeMesh.instanceColor.needsUpdate = true
    }
  })

  return (
    <>
      <instancedMesh
        ref={smokeMeshRef}
        args={[undefined, undefined, SMOKE_COUNT]}
        frustumCulled={false}
        renderOrder={3}
      >
        <planeGeometry args={[1, 1]} />
        <meshBasicMaterial
          map={smokeTexture}
          transparent
          opacity={0.42}
          depthWrite={false}
        />
      </instancedMesh>

      <instancedMesh
        ref={skidMeshRef}
        args={[undefined, undefined, SKID_COUNT]}
        frustumCulled={false}
        renderOrder={2}
      >
        <planeGeometry args={[1, 1]} />
        <meshBasicMaterial
          color="#101216"
          transparent
          opacity={0.55}
          depthWrite={false}
          polygonOffset
          polygonOffsetFactor={-3}
          polygonOffsetUnits={-3}
        />
      </instancedMesh>
    </>
  )
}
