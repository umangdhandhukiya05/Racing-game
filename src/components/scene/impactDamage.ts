import { Quaternion, Vector3 } from 'three'
import { applyCarImpactDamage, type DamageableCarRig } from '../../utils/carDamage'
import { WORLD_UP } from './sceneConstants'

const _dmgTmpPt = new Vector3()
const _dmgTmpDir = new Vector3()
const _dmgInvQuat = new Quaternion()

export function triggerWorldImpactDamage(
  rig: DamageableCarRig,
  carPos: { x: number; y: number; z: number },
  carYaw: number,
  worldHitPos: { x: number; y: number; z: number },
  impactSpeed: number,
): void {
  _dmgInvQuat.setFromAxisAngle(WORLD_UP, -carYaw)
  const rawLocalY = worldHitPos.y - carPos.y
  const beltMinY = rig.bodyBox.min.y + 0.18
  const beltDefaultY = rig.bodyBox.min.y + (rig.bodyBox.max.y - rig.bodyBox.min.y) * 0.36
  _dmgTmpPt.set(
    worldHitPos.x - carPos.x,
    rawLocalY < beltMinY ? beltDefaultY : rawLocalY,
    worldHitPos.z - carPos.z,
  )
  _dmgTmpPt.applyQuaternion(_dmgInvQuat)
  const cx = Math.max(rig.bodyBox.min.x, Math.min(rig.bodyBox.max.x, _dmgTmpPt.x))
  const cy = Math.max(beltMinY, Math.min(rig.bodyBox.max.y - 0.16, _dmgTmpPt.y))
  const cz = Math.max(rig.bodyBox.min.z, Math.min(rig.bodyBox.max.z, _dmgTmpPt.z))
  _dmgTmpPt.set(cx, cy, cz)
  _dmgTmpDir.set(-cx, -cy * 0.18, -cz)
  if (_dmgTmpDir.lengthSq() < 0.001) _dmgTmpDir.set(0, 0, -1)
  _dmgTmpDir.normalize()
  applyCarImpactDamage(rig, _dmgTmpPt, _dmgTmpDir, impactSpeed)
}
