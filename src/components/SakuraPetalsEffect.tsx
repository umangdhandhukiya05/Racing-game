import { memo, useEffect, useMemo, useRef } from 'react'
import { useFrame } from '@react-three/fiber'
import {
  CatmullRomCurve3,
  Color,
  DoubleSide,
  InstancedMesh,
  MeshStandardMaterial,
  Object3D,
  Shape,
  ShapeGeometry,
  Vector3,
} from 'three'
import { IS_PHONE } from '../utils/device'

const PETAL_PALETTE = ['#fbcfe8', '#f9a8d4', '#f472b6', '#fdf2f8', '#fda4af']

function seededRand(seed: number): number {
  const x = Math.sin(seed * 127.1 + 311.7) * 43758.5453123
  return x - Math.floor(x)
}

/** Creates a delicate notched cherry-blossom petal geometry. */
function createSakuraPetalGeometry(): ShapeGeometry {
  const s = new Shape()
  s.moveTo(0, -0.14)
  s.bezierCurveTo(0.09, -0.09, 0.12, 0.05, 0.06, 0.13)
  s.lineTo(0.015, 0.095)
  s.lineTo(0, 0.14)
  s.lineTo(-0.015, 0.095)
  s.lineTo(-0.06, 0.13)
  s.bezierCurveTo(-0.12, 0.05, -0.09, -0.09, 0, -0.14)
  const geo = new ShapeGeometry(s, 4)
  geo.rotateX(-Math.PI / 2)
  return geo
}

interface FloatingPetalState {
  ox: number
  oy: number
  oz: number
  fallSpeed: number
  swayFreq: number
  swayPhase: number
  swayAmp: number
  rx: number
  ry: number
  rz: number
  vrx: number
  vry: number
  vrz: number
  scale: number
}

/**
 * Renders both fallen sakura petals scattered across the 24m-wide road surface
 * and animated snow-like drifting cherry-blossom petals swirling around the camera.
 */
export const SakuraPetalsEffect = memo(function SakuraPetalsEffect({
  curve,
}: {
  curve: CatmullRomCurve3
}) {
  const floatingRef = useRef<InstancedMesh>(null)

  const petalGeo = useMemo(() => createSakuraPetalGeometry(), [])

  const fallenMat = useMemo(
    () =>
      new MeshStandardMaterial({
        color: '#ffffff',
        roughness: 0.78,
        metalness: 0,
        side: DoubleSide,
        polygonOffset: true,
        polygonOffsetFactor: -3,
        polygonOffsetUnits: -3,
      }),
    [],
  )

  const floatMat = useMemo(
    () =>
      new MeshStandardMaterial({
        color: '#ffffff',
        emissive: '#f9a8d4',
        emissiveIntensity: 0.22,
        roughness: 0.65,
        metalness: 0,
        side: DoubleSide,
      }),
    [],
  )

  // Fallen petals spread naturally along the 3.0 km road (denser near edges, lighter in lanes)
  const fallenInst = useMemo(() => {
    const count = IS_PHONE ? 600 : 1350
    const inst = new InstancedMesh(petalGeo, fallenMat, count)
    inst.castShadow = false
    inst.receiveShadow = true

    const worldUp = new Vector3(0, 1, 0)
    const pt = new Vector3()
    const tan = new Vector3()
    const right = new Vector3()
    const dummy = new Object3D()
    const col = new Color()

    for (let i = 0; i < count; i++) {
      const t = seededRand(i * 7 + 1) * 0.996
      curve.getPointAt(t, pt)
      curve.getTangentAt(t, tan).normalize()
      right.crossVectors(worldUp, tan).normalize()

      // Bias slightly toward road shoulders while still sprinkling across all lanes
      const u = seededRand(i * 7 + 2) * 2 - 1
      const biased = Math.sign(u) * Math.pow(Math.abs(u), 0.72)
      const lateral = biased * 11.1

      dummy.position.set(pt.x + right.x * lateral, 0.035 + seededRand(i * 7 + 3) * 0.012, pt.z + right.z * lateral)
      dummy.rotation.set(
        (seededRand(i * 7 + 4) - 0.5) * 0.14,
        seededRand(i * 7 + 5) * Math.PI * 2,
        (seededRand(i * 7 + 6) - 0.5) * 0.14,
      )
      const sc = 0.85 + seededRand(i * 7 + 7) * 0.95
      dummy.scale.set(sc, sc, sc)
      dummy.updateMatrix()
      inst.setMatrixAt(i, dummy.matrix)

      col.set(PETAL_PALETTE[i % PETAL_PALETTE.length])
      inst.setColorAt(i, col)
    }

    inst.instanceMatrix.needsUpdate = true
    if (inst.instanceColor) inst.instanceColor.needsUpdate = true
    return inst
  }, [petalGeo, fallenMat, curve])

  // Floating snow-like petals in a 90m x 22m x 90m camera-centered wrap volume
  const FLOAT_COUNT = IS_PHONE ? 140 : 380
  const floatVolumeXZ = 90
  const floatVolumeY = 22
  const floatStates = useMemo<FloatingPetalState[]>(() => {
    const out: FloatingPetalState[] = []
    for (let i = 0; i < FLOAT_COUNT; i++) {
      out.push({
        ox: (seededRand(i * 11 + 1) - 0.5) * floatVolumeXZ,
        oy: seededRand(i * 11 + 2) * floatVolumeY,
        oz: (seededRand(i * 11 + 3) - 0.5) * floatVolumeXZ,
        fallSpeed: 1.05 + seededRand(i * 11 + 4) * 1.45,
        swayFreq: 0.7 + seededRand(i * 11 + 5) * 1.1,
        swayPhase: seededRand(i * 11 + 6) * Math.PI * 2,
        swayAmp: 0.8 + seededRand(i * 11 + 7) * 1.4,
        rx: seededRand(i * 11 + 8) * Math.PI * 2,
        ry: seededRand(i * 11 + 9) * Math.PI * 2,
        rz: seededRand(i * 11 + 10) * Math.PI * 2,
        vrx: (seededRand(i * 11 + 11) - 0.5) * 2.4,
        vry: (seededRand(i * 11 + 12) - 0.5) * 2.8,
        vrz: (seededRand(i * 11 + 13) - 0.5) * 2.2,
        scale: 0.9 + seededRand(i * 11 + 14) * 1.1,
      })
    }
    return out
  }, [])

  useEffect(() => {
    const inst = floatingRef.current
    if (!inst) return
    const col = new Color()
    for (let i = 0; i < FLOAT_COUNT; i++) {
      col.set(PETAL_PALETTE[i % PETAL_PALETTE.length])
      inst.setColorAt(i, col)
    }
    if (inst.instanceColor) inst.instanceColor.needsUpdate = true
  }, [])

  const dummyObj = useMemo(() => new Object3D(), [])

  useEffect(() => {
    return () => {
      petalGeo.dispose()
      fallenMat.dispose()
      floatMat.dispose()
    }
  }, [petalGeo, fallenMat, floatMat])

  useFrame((state, rawDelta) => {
    const inst = floatingRef.current
    if (!inst) return
    const dt = Math.min(0.05, rawDelta)
    const elapsed = state.clock.elapsedTime
    const camX = state.camera.position.x
    const camZ = state.camera.position.z
    const halfXZ = floatVolumeXZ * 0.5

    for (let i = 0; i < floatStates.length; i++) {
      const p = floatStates[i]
      p.oy -= p.fallSpeed * dt
      if (p.oy < 0.08) {
        p.oy += floatVolumeY
      }
      // Gentle cross-breeze drift
      p.ox += (0.9 + Math.sin(elapsed * p.swayFreq + p.swayPhase) * p.swayAmp) * dt
      p.oz += (0.45 + Math.cos(elapsed * p.swayFreq * 0.85 + p.swayPhase) * p.swayAmp * 0.7) * dt

      // Wrap relative to camera position so petals continuously surround the viewer
      const relX = ((((p.ox - camX) % floatVolumeXZ) + floatVolumeXZ + halfXZ) % floatVolumeXZ) - halfXZ
      const relZ = ((((p.oz - camZ) % floatVolumeXZ) + floatVolumeXZ + halfXZ) % floatVolumeXZ) - halfXZ

      p.rx += p.vrx * dt
      p.ry += p.vry * dt
      p.rz += p.vrz * dt

      dummyObj.position.set(camX + relX, p.oy, camZ + relZ)
      dummyObj.rotation.set(p.rx, p.ry, p.rz)
      dummyObj.scale.setScalar(p.scale)
      dummyObj.updateMatrix()
      inst.setMatrixAt(i, dummyObj.matrix)
    }

    inst.instanceMatrix.needsUpdate = true
  })

  return (
    <group name="sakura-petals-effect">
      <primitive object={fallenInst} />
      <instancedMesh
        ref={floatingRef}
        args={[petalGeo, floatMat, FLOAT_COUNT]}
        frustumCulled={false}
      />
    </group>
  )
})
