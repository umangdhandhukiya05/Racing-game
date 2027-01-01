import { useEffect, useMemo, useRef } from 'react'
import { useFrame } from '@react-three/fiber'
import { useGLTF } from '@react-three/drei'
import { Mesh, Object3D, Vector3 } from 'three'
import { SkeletonUtils } from 'three-stdlib'
import { deviceAsset, IS_PHONE } from '../../utils/device'

export const BIKER_MODEL_URL = deviceAsset('/assets/models/characters/biker_rigged_tpose.glb')
/** On phones, drivers of other cars are left out beyond this distance (metres) */
const RIVAL_DRIVER_RANGE_M = 40
const scratchPos = new Vector3()

interface SeatedDriverProps {
  steerAngleRef: React.RefObject<number>
  seatPosition: [number, number, number]
  seatScale: number
  cloneRig?: boolean
}

/**
 * Seats `biker_rigged_tpose.glb` inside the vehicle cabin, hands gripping the
 * steering wheel, legs in the pedal footwell, and head/arms turning with steer.
 */
export function SeatedDriver({
  steerAngleRef,
  seatPosition,
  seatScale,
  cloneRig = false,
}: SeatedDriverProps) {
  const { scene } = useGLTF(BIKER_MODEL_URL)
  const driverScene = useMemo(
    () => (cloneRig ? SkeletonUtils.clone(scene) : scene),
    [scene, cloneRig],
  )
  const bonesRef = useRef<Record<string, Object3D>>({})

  useEffect(() => {
    const bones: Record<string, Object3D> = {}

    driverScene.traverse((obj) => {
      if (obj.name) bones[obj.name] = obj
      if (obj instanceof Mesh) {
        obj.castShadow = !IS_PHONE
        obj.receiveShadow = true
        obj.frustumCulled = false
      }
    })

    if (bones.Spine) bones.Spine.rotation.set(-0.2, 0, 0)
    if (bones.Spine1) bones.Spine1.rotation.set(-0.06, 0, 0)
    if (bones.Spine2) bones.Spine2.rotation.set(0, 0, 0)
    if (bones.Neck) bones.Neck.rotation.set(0, 0, 0)
    if (bones.Head) bones.Head.rotation.set(0, 0, 0)

    if (bones.LeftUpLeg) {
      bones.LeftUpLeg.rotation.order = 'XYZ'
      bones.LeftUpLeg.rotation.set(-1.68, 0.06, -0.04)
    }
    if (bones.RightUpLeg) {
      bones.RightUpLeg.rotation.order = 'XYZ'
      bones.RightUpLeg.rotation.set(-1.68, -0.06, 0.04)
    }
    if (bones.LeftLeg) bones.LeftLeg.rotation.set(0.48, 0, 0)
    if (bones.RightLeg) bones.RightLeg.rotation.set(0.48, 0, 0)
    if (bones.LeftFoot) bones.LeftFoot.rotation.set(-0.4, 0, 0)
    if (bones.RightFoot) bones.RightFoot.rotation.set(-0.4, 0, 0)

    if (bones.LeftShoulder) bones.LeftShoulder.rotation.set(0, -0.18, -0.08)
    if (bones.RightShoulder) bones.RightShoulder.rotation.set(0, 0.18, 0.08)
    if (bones.LeftArm) {
      bones.LeftArm.rotation.order = 'YXZ'
      bones.LeftArm.rotation.set(-0.12, -1.08, -0.58)
    }
    if (bones.RightArm) {
      bones.RightArm.rotation.order = 'YXZ'
      bones.RightArm.rotation.set(-0.12, 1.08, 0.58)
    }
    if (bones.LeftForeArm) bones.LeftForeArm.rotation.set(0, -0.44, 0)
    if (bones.RightForeArm) bones.RightForeArm.rotation.set(0, 0.44, 0)
    if (bones.LeftHand) {
      bones.LeftHand.rotation.order = 'XYZ'
      bones.LeftHand.rotation.set(0.45, 0, -0.25)
    }
    if (bones.RightHand) {
      bones.RightHand.rotation.order = 'XYZ'
      bones.RightHand.rotation.set(0.45, 0, 0.25)
    }

    bonesRef.current = bones
  }, [driverScene])

  useFrame(({ camera }) => {
    if (IS_PHONE && cloneRig) {
      driverScene.visible =
        driverScene.getWorldPosition(scratchPos).distanceTo(camera.position) < RIVAL_DRIVER_RANGE_M
      if (!driverScene.visible) return
    }
    const steer = steerAngleRef.current
    const { Head, Spine2, LeftArm, RightArm } = bonesRef.current

    if (Head) Head.rotation.y = steer * 0.4
    if (Spine2) Spine2.rotation.y = steer * 0.16
    if (LeftArm) LeftArm.rotation.x = -0.12 - steer * 0.32
    if (RightArm) RightArm.rotation.x = -0.12 + steer * 0.32
  })

  return <primitive object={driverScene} position={seatPosition} scale={seatScale} />
}
