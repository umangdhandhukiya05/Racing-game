import { Box3, Color, Material, Mesh, MeshStandardMaterial, Object3D } from 'three'

const TAILLIGHT_MAT_PATTERN = /^(LED_Red|Lamp_RedDark)$/i

interface MaterialBackup {
  mat: MeshStandardMaterial
  baseEmissive: Color
  baseEmissiveIntensity: number
}

export interface VehicleLightAnchors {
  tailX: number
  tailY: number
  tailZ: number
}

export interface VehicleLightsRig {
  taillightMats: MaterialBackup[]
  anchors: VehicleLightAnchors
}

const SCRATCH_BOX = new Box3()

/**
 * Isolates a vehicle's rear taillight materials (`LED_Red`, `Lamp_RedDark`)
 * and locates rear brake light anchor bounds for brake/reverse illumination.
 */
export function buildVehicleLightsRig(
  rootScene: Object3D,
  disposeBucket?: Material[],
): VehicleLightsRig {
  const taillightMats: MaterialBackup[] = []
  const clonedBySrc = new Map<MeshStandardMaterial, MeshStandardMaterial>()
  const tailBox = new Box3()

  rootScene.updateMatrixWorld(true)

  const getIsolatedMat = (src: MeshStandardMaterial): MeshStandardMaterial => {
    const existing = clonedBySrc.get(src)
    if (existing) return existing
    const cloned = src.clone()
    clonedBySrc.set(src, cloned)
    disposeBucket?.push(cloned)
    return cloned
  }

  rootScene.traverse((obj) => {
    if (!(obj instanceof Mesh)) return
    const isArr = Array.isArray(obj.material)
    const mats = isArr ? (obj.material as Material[]) : [obj.material as Material]
    obj.geometry.computeBoundingBox()
    const bb = obj.geometry.boundingBox
    if (!bb) return

    SCRATCH_BOX.copy(bb).applyMatrix4(obj.matrixWorld)
    const centerZ = (SCRATCH_BOX.min.z + SCRATCH_BOX.max.z) * 0.5

    let replaced = false
    const nextMats = mats.map((m) => {
      if (!(m instanceof MeshStandardMaterial)) return m
      const name = m.name ?? ''

      if (TAILLIGHT_MAT_PATTERN.test(name) && centerZ < -0.8) {
        tailBox.union(SCRATCH_BOX)
        const alreadyRecorded = clonedBySrc.has(m)
        const iso = getIsolatedMat(m)
        if (!alreadyRecorded) {
          taillightMats.push({
            mat: iso,
            baseEmissive: m.emissive.clone(),
            baseEmissiveIntensity: m.emissiveIntensity,
          })
        }
        replaced = true
        return iso
      }

      return m
    })

    if (replaced) {
      obj.material = isArr ? nextMats : nextMats[0]
    }
  })

  const fullBox = new Box3().setFromObject(rootScene)
  const fallbackW = Number.isFinite(fullBox.max.x) ? fullBox.max.x * 0.68 : 0.64

  const tailZ = !tailBox.isEmpty() ? tailBox.min.z : fullBox.min.z + 0.08
  const tailY = !tailBox.isEmpty() ? (tailBox.min.y + tailBox.max.y) * 0.5 : 0.82
  const tailX = !tailBox.isEmpty()
    ? Math.max(0.44, Math.max(Math.abs(tailBox.min.x), Math.abs(tailBox.max.x)) - 0.16)
    : fallbackW

  return {
    taillightMats,
    anchors: { tailX, tailY, tailZ },
  }
}

const TAIL_BRAKE_EMISSIVE = new Color('#ff1b1b')
const TAIL_REVERSE_EMISSIVE = new Color('#fff3dc')

/**
 * Updates rear taillight emissive intensity strictly during braking or reversing.
 */
export function updateVehicleLightsMaterials(
  rig: VehicleLightsRig,
  params: {
    braking: boolean
    reversing: boolean
  },
): void {
  const { braking, reversing } = params

  for (const entry of rig.taillightMats) {
    if (braking) {
      entry.mat.emissive.copy(TAIL_BRAKE_EMISSIVE)
      entry.mat.emissiveIntensity = 4.2
    } else if (reversing) {
      entry.mat.emissive.copy(TAIL_REVERSE_EMISSIVE)
      entry.mat.emissiveIntensity = 2.8
    } else {
      entry.mat.emissive.copy(entry.baseEmissive)
      entry.mat.emissiveIntensity = Math.min(entry.baseEmissiveIntensity, 0.35)
    }
  }
}
