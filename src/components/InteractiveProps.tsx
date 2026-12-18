import { useEffect, useMemo, useRef } from 'react'
import { useFrame } from '@react-three/fiber'
import { CylinderCollider, RigidBody } from '@react-three/rapier'
import {
  AdditiveBlending,
  BufferAttribute,
  BufferGeometry,
  Color,
  InstancedMesh,
  Material,
  Matrix4,
  Mesh,
  Quaternion,
  Vector3,
} from 'three'

export type StreetPoleKind =
  | 'lamp'
  | 'signal'
  | 'chevron'
  | 'ramp-sign'
  | 'curve-sign'
  | 'no-parking'

export interface StreetPolePart {
  key: string
  geometry: BufferGeometry
  origPositions: Float32Array
  material: Material | Material[]
  isLampGlow: boolean
}

export interface StreetPoleSpawn {
  key: string
  kind: StreetPoleKind
  basePosition: [number, number, number]
  height: number
  radius: number
  parts: StreetPolePart[]
}

export interface SparkBurstRequest {
  x: number
  y: number
  z: number
  kind: 'crash' | 'land' | 'pole'
}

interface SparkParticle {
  alive: boolean
  age: number
  life: number
  pos: Vector3
  vel: Vector3
  color: Color
  scale: number
}

const SPARK_COUNT = 140

export interface ImpactSparksProps {
  burstQueueRef: React.RefObject<SparkBurstRequest[]>
}

/**
 * Lightweight instanced particle burst renderer for vehicle collisions,
 * road-sign/pole impacts, and ramp stunt landings.
 */
export function ImpactSparks({ burstQueueRef }: ImpactSparksProps) {
  const meshRef = useRef<InstancedMesh>(null)

  const particles = useMemo<SparkParticle[]>(
    () =>
      Array.from({ length: SPARK_COUNT }, () => ({
        alive: false,
        age: 0,
        life: 0.5,
        pos: new Vector3(),
        vel: new Vector3(),
        color: new Color('#fb923c'),
        scale: 0.1,
      })),
    [],
  )

  const cursorRef = useRef(0)
  const dummyMat = useMemo(() => new Matrix4(), [])
  const dummyPos = useMemo(() => new Vector3(), [])
  const dummyScale = useMemo(() => new Vector3(), [])
  const dummyDir = useMemo(() => new Vector3(), [])
  const upAxis = useMemo(() => new Vector3(0, 1, 0), [])
  const dummyQuat = useMemo(() => new Quaternion(), [])
  const zeroScale = useMemo(() => new Vector3(0, 0, 0), [])

  useEffect(() => {
    const mesh = meshRef.current
    if (!mesh) return
    dummyMat.compose(dummyPos.set(0, -50, 0), dummyQuat, zeroScale)
    for (let i = 0; i < SPARK_COUNT; i++) {
      mesh.setMatrixAt(i, dummyMat)
    }
    mesh.instanceMatrix.needsUpdate = true
  }, [dummyMat, dummyPos, dummyQuat, zeroScale])

  useFrame((_, rawDelta) => {
    const dt = Math.min(0.05, rawDelta)
    const mesh = meshRef.current
    if (!mesh) return

    const queue = burstQueueRef.current
    while (queue.length > 0) {
      const burst = queue.shift()!
      const count =
        burst.kind === 'crash' ? 24 : burst.kind === 'pole' ? 20 : 14
      for (let k = 0; k < count; k++) {
        const p = particles[cursorRef.current]
        cursorRef.current = (cursorRef.current + 1) % SPARK_COUNT
        p.alive = true
        p.age = 0
        p.life = 0.18 + Math.random() * 0.22

        const angle = Math.random() * Math.PI * 2
        const speed = 9 + Math.random() * 14
        p.pos.set(
          burst.x + (Math.random() - 0.5) * 0.24,
          burst.y + 0.18 + Math.random() * 0.22,
          burst.z + (Math.random() - 0.5) * 0.24,
        )
        p.vel.set(
          Math.cos(angle) * speed,
          3.2 + Math.random() * 6.5,
          Math.sin(angle) * speed,
        )

        if (burst.kind === 'pole') {
          p.color.set(k % 3 === 0 ? '#ffffff' : k % 2 === 0 ? '#fde68a' : '#f59e0b')
          p.scale = 0.012 + Math.random() * 0.008
        } else {
          // White-hot incandescent steel sparks
          p.color.set(k % 3 === 0 ? '#fffbeb' : k % 2 === 0 ? '#fbbf24' : '#f97316')
          p.scale = 0.011 + Math.random() * 0.008
        }
      }
    }

    for (let i = 0; i < SPARK_COUNT; i++) {
      const p = particles[i]
      if (!p.alive) {
        dummyMat.compose(dummyPos.set(0, -50, 0), dummyQuat, zeroScale)
        mesh.setMatrixAt(i, dummyMat)
        continue
      }

      p.age += dt
      if (p.age >= p.life) {
        p.alive = false
        dummyMat.compose(dummyPos.set(0, -50, 0), dummyQuat, zeroScale)
        mesh.setMatrixAt(i, dummyMat)
        continue
      }

      p.vel.y -= 18 * dt
      p.pos.addScaledVector(p.vel, dt)
      if (p.pos.y < 0.12) {
        p.pos.y = 0.12
        p.vel.y = Math.abs(p.vel.y) * 0.4
      }

      const fade = 1 - p.age / p.life
      const vLen = p.vel.length()
      if (vLen > 0.05) {
        dummyDir.copy(p.vel).divideScalar(vLen)
        dummyQuat.setFromUnitVectors(upAxis, dummyDir)
      }
      const thickness = p.scale * (0.4 + fade * 0.6)
      const streakLen = Math.max(thickness * 2.2, vLen * 0.018 * fade)
      dummyScale.set(thickness, streakLen, thickness)
      dummyMat.compose(p.pos, dummyQuat, dummyScale)
      mesh.setMatrixAt(i, dummyMat)
      mesh.setColorAt(i, p.color)
    }

    mesh.instanceMatrix.needsUpdate = true
    if (mesh.instanceColor) mesh.instanceColor.needsUpdate = true
  })

  return (
    <instancedMesh
      ref={meshRef}
      args={[undefined, undefined, SPARK_COUNT]}
      frustumCulled={false}
      renderOrder={4}
    >
      <boxGeometry args={[1, 1, 1]} />
      <meshBasicMaterial
        transparent
        opacity={0.92}
        blending={AdditiveBlending}
        depthWrite={false}
        toneMapped={false}
      />
    </instancedMesh>
  )
}

interface InteractiveStreetPoleItemProps {
  pole: StreetPoleSpawn
  resetVersion: number
  onPoleHit: (kind: StreetPoleKind, pos: [number, number, number], speed: number) => void
}

function InteractiveStreetPoleItem({
  pole,
  resetVersion,
  onPoleHit,
}: InteractiveStreetPoleItemProps) {
  const meshRefs = useRef<Array<Mesh | null>>([])
  const bendStateRef = useRef({
    hit: false,
    settled: false,
    elapsed: 0,
    dirX: 0,
    dirZ: 1,
    maxBendRad: 0,
  })

  // Restore upright geometry & glowing bulb state whenever race/mode resets
  useEffect(() => {
    const st = bendStateRef.current
    st.hit = false
    st.settled = false
    st.elapsed = 0
    st.maxBendRad = 0

    for (let p = 0; p < pole.parts.length; p++) {
      const part = pole.parts[p]
      const posAttr = part.geometry.getAttribute('position') as BufferAttribute | undefined
      if (posAttr) {
        ;(posAttr.array as Float32Array).set(part.origPositions)
        posAttr.needsUpdate = true
      }
      const mesh = meshRefs.current[p]
      if (mesh) mesh.visible = true
    }
  }, [resetVersion, pole])

  useFrame((_, rawDelta) => {
    const st = bendStateRef.current
    if (!st.hit || st.settled) return

    const dt = Math.min(0.05, rawDelta)
    st.elapsed += dt

    const k = Math.min(1, st.elapsed / 0.24)
    const ease = 1 - Math.pow(1 - k, 3)
    const wobble =
      Math.sin(st.elapsed * 18) * Math.exp(-4.4 * st.elapsed) * Math.min(0.18, st.maxBendRad * 0.22)
    const currentBend = Math.max(0.04, st.maxBendRad * ease + wobble)

    // Rodrigues rotation axis perpendicular to impact direction in XZ plane
    const ax = st.dirZ
    const az = -st.dirX
    const yPivot = 0.14
    const hSpan = Math.max(0.8, pole.height - yPivot)

    for (let p = 0; p < pole.parts.length; p++) {
      const part = pole.parts[p]
      const orig = part.origPositions
      const posAttr = part.geometry.getAttribute('position') as BufferAttribute | undefined
      if (!posAttr) continue
      const arr = posAttr.array as Float32Array

      for (let i = 0; i < orig.length; i += 3) {
        const vx = orig[i]
        const vy = orig[i + 1]
        const vz = orig[i + 2]
        if (vy <= yPivot) {
          arr[i] = vx
          arr[i + 1] = vy
          arr[i + 2] = vz
          continue
        }

        const dy = vy - yPivot
        const hNorm = Math.min(1, Math.max(0, dy / hSpan))
        // Smooth progressive curve along shaft (bolted near base, curving into impact direction)
        const theta = currentBend * Math.pow(hNorm, 0.72)
        const cosT = Math.cos(theta)
        const sinT = Math.sin(theta)
        const kDotV = ax * vx + az * vz
        const oneMinusCos = 1 - cosT

        arr[i] = vx * cosT + -az * dy * sinT + ax * kDotV * oneMinusCos
        arr[i + 1] = yPivot + dy * cosT + (az * vx - ax * vz) * sinT
        arr[i + 2] = vz * cosT + ax * dy * sinT + az * kDotV * oneMinusCos
      }
      posAttr.needsUpdate = true

      // Flicker and kill smashed street light bulb after hard impact
      const mesh = meshRefs.current[p]
      if (mesh && part.isLampGlow && st.maxBendRad > 0.65) {
        mesh.visible = st.elapsed < 0.42 && Math.sin(st.elapsed * 52) > 0
      }
    }

    if (st.elapsed >= 1.45) {
      st.settled = true
      for (let p = 0; p < pole.parts.length; p++) {
        pole.parts[p].geometry.computeVertexNormals()
      }
    }
  })

  return (
    <RigidBody
      type="fixed"
      colliders={false}
      position={pole.basePosition}
      userData={{ surface: 'pole' }}
      onIntersectionEnter={({ other }) => {
        const objName = other.rigidBodyObject?.name ?? ''
        const isPlayer = objName === 'player-vehicle'
        const isBot = objName.startsWith('traffic-car-')
        if (!isPlayer && !isBot) return

        const rb = other.rigidBody
        const st = bendStateRef.current
        const vel = rb ? rb.linvel() : { x: 0, z: 0 }
        const hitSpeed = Math.hypot(vel.x, vel.z)
        if (hitSpeed < 1.2) return

        let dx = vel.x
        let dz = vel.z
        const len = Math.hypot(dx, dz)
        if (len > 0.01) {
          dx /= len
          dz /= len
        } else if (rb) {
          const p = rb.translation()
          dx = pole.basePosition[0] - p.x
          dz = pole.basePosition[2] - p.z
          const d = Math.hypot(dx, dz) || 1
          dx /= d
          dz /= d
        } else {
          dx = 0
          dz = 1
        }

        // Convert velocity-based severity into realistic permanent metal bend angle
        const severity = Math.min(1, hitSpeed / 32)
        const targetBend = 0.42 + severity * 1.04 // ~24 deg tap up to ~84 deg smashed flat

        if (!st.hit || targetBend > st.maxBendRad + 0.15) {
          st.hit = true
          st.settled = false
          st.elapsed = 0
          st.dirX = dx
          st.dirZ = dz
          st.maxBendRad = Math.max(st.maxBendRad, targetBend)

          if (isPlayer) {
            onPoleHit(
              pole.kind,
              [pole.basePosition[0], pole.basePosition[1] + 1.0, pole.basePosition[2]],
              hitSpeed,
            )
          }
        }
      }}
    >
      <CylinderCollider sensor args={[1.8, pole.radius]} position={[0, 1.8, 0]} />
      <group>
        {pole.parts.map((part, idx) => (
          <mesh
            key={part.key}
            ref={(el) => {
              meshRefs.current[idx] = el
            }}
            geometry={part.geometry}
            material={part.material}
            castShadow
            receiveShadow
          />
        ))}
      </group>
    </RigidBody>
  )
}

export interface InteractiveStreetPolesProps {
  poles: StreetPoleSpawn[]
  resetVersion: number
  onPoleHit: (kind: StreetPoleKind, pos: [number, number, number], speed: number) => void
}

export function InteractiveStreetPoles({
  poles,
  resetVersion,
  onPoleHit,
}: InteractiveStreetPolesProps) {
  return (
    <>
      {poles.map((pole) => (
        <InteractiveStreetPoleItem
          key={pole.key}
          pole={pole}
          resetVersion={resetVersion}
          onPoleHit={onPoleHit}
        />
      ))}
    </>
  )
}
