import { useEffect, useMemo, useRef } from 'react'
import { useFrame, useThree } from '@react-three/fiber'
import { Environment, Lightformer, OrbitControls, useGLTF } from '@react-three/drei'
import { Box3, Fog, Group, Material, Mesh, MeshStandardMaterial, PerspectiveCamera, Vector3 } from 'three'
import type { OrbitControls as OrbitControlsImpl } from 'three-stdlib'
import { VEHICLE_BY_ID, type VehicleId } from '../data/vehicles'
import { applyZignutsNumberPlate, attachZignutsRearGlassLogo } from '../utils/carLicensePlate'
import { showroomStage } from '../utils/showroomStage'

/** Distance from the car on a large screen, and the space (scene units) the car needs to fit */
const VIEW_DISTANCE = 6.4
const CAR_FIT_WIDTH = 5.4
const CAR_FIT_HEIGHT = 2.6
const scratchOffset = new Vector3()

export interface GarageShowroomProps {
  previewVehicleId: VehicleId
  previewColorHex?: string | null
  /** From the graphics setting; 0 turns shadows off */
  shadowMapSize?: number
}

export function GarageShowroom({
  previewVehicleId,
  previewColorHex = null,
  shadowMapSize = 2048,
}: GarageShowroomProps) {
  const vehicle = VEHICLE_BY_ID[previewVehicleId]
  const { scene } = useGLTF(vehicle.modelUrl)
  const turntableRef = useRef<Group>(null)
  const controlsRef = useRef<OrbitControlsImpl>(null)
  const fogRef = useRef<Fog>(null)
  const { camera } = useThree()

  // The driving camera shares this camera, so hand it back unshifted
  useEffect(() => {
    return () => (camera as PerspectiveCamera).clearViewOffset()
  }, [camera])

  const { clonedScene, groundOffsetY, clonedMats, clonedGeos } = useMemo(() => {
    const clone = scene.clone(true)
    clone.position.set(0, 0, 0)
    clone.rotation.set(0, 0, 0)
    clone.updateMatrixWorld(true)

    const matsToDispose: Material[] = []
    clone.traverse((obj) => {
      if (obj instanceof Mesh) {
        obj.castShadow = true
        obj.receiveShadow = true
        if (previewColorHex) {
          const isMulti = Array.isArray(obj.material)
          const origList: Material[] = isMulti
            ? (obj.material as Material[])
            : [obj.material as Material]
          const nextList = origList.map((m: Material) => {
            if (m instanceof MeshStandardMaterial && m.name === vehicle.paintMaterial) {
              const cloned = m.clone()
              cloned.color.set(previewColorHex)
              cloned.needsUpdate = true
              matsToDispose.push(cloned)
              return cloned
            }
            return m
          })
          obj.material = isMulti ? nextList : nextList[0]
        }
      }
    })
    matsToDispose.push(...applyZignutsNumberPlate(clone))
    const rearLogo = attachZignutsRearGlassLogo(clone)
    matsToDispose.push(...rearLogo.materials)
    const geosToDispose = rearLogo.geometries

    const box = new Box3().setFromObject(clone)
    const offset = Number.isFinite(box.min.y) ? -box.min.y : 0
    return {
      clonedScene: clone,
      groundOffsetY: offset,
      clonedMats: matsToDispose,
      clonedGeos: geosToDispose,
    }
  }, [scene, previewColorHex, vehicle.paintMaterial])

  useEffect(() => {
    return () => {
      clonedMats.forEach((m) => m.dispose())
      clonedGeos.forEach((g) => g.dispose())
    }
  }, [clonedMats, clonedGeos])

  useEffect(() => {
    const persp = camera as { fov?: number; updateProjectionMatrix?: () => void }
    if (persp.fov !== undefined) {
      persp.fov = 46
      persp.updateProjectionMatrix?.()
    }

    camera.position.set(4.15, 1.95, 4.65)
    if (controlsRef.current) {
      controlsRef.current.target.set(0, 0.45, 0)
      controlsRef.current.update()
    }
    if (turntableRef.current) {
      turntableRef.current.rotation.y = 0.45
    }
  }, [previewVehicleId, camera])

  useFrame(({ size }, rawDelta) => {
    const dt = Math.min(0.05, rawDelta)

    // On phones, move back until the car fits the free area and shift the picture to sit in it
    const view = camera as PerspectiveCamera
    const controls = controlsRef.current
    if (controls) {
      let distance = VIEW_DISTANCE
      let shiftY = 0
      if (showroomStage.height > 0) {
        const pxPerUnit = Math.min(
          showroomStage.width / CAR_FIT_WIDTH,
          showroomStage.height / CAR_FIT_HEIGHT,
        )
        const halfFov = (view.fov * Math.PI) / 360
        distance = Math.max(VIEW_DISTANCE, size.height / (2 * Math.tan(halfFov) * pxPerUnit))
        shiftY = Math.round(size.height / 2 - showroomStage.centerY)
      }
      scratchOffset.subVectors(view.position, controls.target).setLength(distance)
      view.position.copy(controls.target).add(scratchOffset)
      if ((view.view?.offsetY ?? 0) !== shiftY || view.view?.fullHeight !== size.height) {
        view.setViewOffset(size.width, size.height, 0, shiftY, size.width, size.height)
      }
      if (fogRef.current) {
        fogRef.current.near = distance + 5.6
        fogRef.current.far = distance + 25.6
      }
    }
    if (turntableRef.current) {
      turntableRef.current.rotation.y += dt * 0.24
    }
  })

  return (
    <>
      <color attach="background" args={['#1a2844']} />
      <fog ref={fogRef} attach="fog" args={['#1a2844', 12, 32]} />

      <ambientLight intensity={0.55} />
      <hemisphereLight args={['#c8dcff', '#0e1628', 0.85]} />
      <directionalLight
        position={[4.5, 7, 5]}
        intensity={2.4}
        key={shadowMapSize}
        castShadow={shadowMapSize > 0}
        shadow-mapSize-width={shadowMapSize || 1}
        shadow-mapSize-height={shadowMapSize || 1}
        shadow-camera-near={0.5}
        shadow-camera-far={25}
        shadow-camera-left={-4.5}
        shadow-camera-right={4.5}
        shadow-camera-top={4.5}
        shadow-camera-bottom={-4.5}
        shadow-bias={-0.0003}
      />
      <directionalLight position={[-5, 3.5, -4]} intensity={0.9} color="#93c5fd" />

      <Environment resolution={256} frames={1}>
        <Lightformer
          form="rect"
          intensity={2.6}
          color="#eef4ff"
          position={[0, 8, 0]}
          rotation={[Math.PI / 2, 0, 0]}
          scale={[12, 8, 1]}
        />
        <Lightformer
          form="rect"
          intensity={1.8}
          color="#ffcca8"
          position={[-8, 3, 2]}
          rotation={[0, Math.PI / 2, 0]}
          scale={[10, 4, 1]}
        />
        <Lightformer
          form="rect"
          intensity={1.6}
          color="#93c5fd"
          position={[8, 3, -2]}
          rotation={[0, -Math.PI / 2, 0]}
          scale={[10, 4, 1]}
        />
      </Environment>

      <mesh rotation={[-Math.PI / 2, 0, 0]} position={[0, -0.001, 0]} receiveShadow>
        <circleGeometry args={[12, 64]} />
        <shadowMaterial opacity={0.45} />
      </mesh>

      <mesh rotation={[-Math.PI / 2, 0, 0]} position={[0, 0.001, 0]}>
        <ringGeometry args={[2.55, 2.6, 80]} />
        <meshBasicMaterial color="#60a5fa" transparent opacity={0.22} />
      </mesh>

      <group ref={turntableRef}>
        <primitive object={clonedScene} position={[0, groundOffsetY, 0]} />
      </group>

      <OrbitControls
        ref={controlsRef}
        makeDefault
        enableDamping
        dampingFactor={0.08}
        enableZoom={false}
        enablePan={false}
        maxPolarAngle={Math.PI / 2 - 0.04}
      />
    </>
  )
}
