import { Matrix4, Mesh, Object3D, Vector3 } from 'three'

interface VehicleGeometryHulls {
  lower: Float32Array
  mid: Float32Array
  upper: Float32Array
}

const vehicleHullCache = new WeakMap<Object3D, VehicleGeometryHulls>()

function quantizePoints(pts: number[], cell = 0.09): Float32Array {
  const buckets = new Map<string, [number, number, number]>()
  for (let i = 0; i < pts.length; i += 3) {
    const x = pts[i]
    const y = pts[i + 1]
    const z = pts[i + 2]
    const key = `${Math.round(x / cell)}_${Math.round(y / cell)}_${Math.round(z / cell)}`
    if (!buckets.has(key)) {
      buckets.set(key, [x, y, z])
    }
  }
  const out = new Float32Array(buckets.size * 3)
  let j = 0
  for (const [x, y, z] of buckets.values()) {
    out[j++] = x
    out[j++] = y
    out[j++] = z
  }
  return out
}

/**
 * Builds a 3-zone (lower chassis/wheels, mid hood/fenders/trunk, upper cabin/roof/wing)
 * geometry-derived Rapier convex hull collider from the car's exterior meshes (`0.09m` grid),
 * cached per GLTF scene for crisp mesh-hugging collision across player and bot vehicles.
 */
export function getVehicleGeometryHulls(rootScene: Object3D): VehicleGeometryHulls {
  const cached = vehicleHullCache.get(rootScene)
  if (cached) return cached

  rootScene.updateMatrixWorld(true)
  const invRoot = new Matrix4().copy(rootScene.matrixWorld).invert()
  const relMatrix = new Matrix4()
  const tempVec = new Vector3()

  const allPts: number[] = []
  const isWheelPt: number[] = []
  let minY = Infinity
  let maxY = -Infinity
  let minZ = Infinity
  let maxZ = -Infinity

  rootScene.traverse((obj) => {
    if (!(obj instanceof Mesh)) return
    if (obj.name === 'Steering_Wheel') return
    const posAttr = obj.geometry.getAttribute('position')
    if (!posAttr) return

    const isWheel = /^Wheel_(FL|FR|RL|RR)$/i.test(obj.name) ? 1 : 0
    relMatrix.multiplyMatrices(invRoot, obj.matrixWorld)
    for (let i = 0; i < posAttr.count; i++) {
      tempVec.fromBufferAttribute(posAttr, i).applyMatrix4(relMatrix)
      allPts.push(tempVec.x, tempVec.y, tempVec.z)
      isWheelPt.push(isWheel)
      if (tempVec.y < minY) minY = tempVec.y
      if (tempVec.y > maxY) maxY = tempVec.y
      if (tempVec.z < minZ) minZ = tempVec.z
      if (tempVec.z > maxZ) maxZ = tempVec.z
    }
  })

  const midZ = Number.isFinite(minZ) && Number.isFinite(maxZ) ? (minZ + maxZ) * 0.5 : 0
  const height = Math.max(0.5, maxY - minY)
  const lowerCut = minY + height * 0.43
  const midLowCut = minY + height * 0.28
  const midHighCut = minY + height * 0.65
  const upperCut = minY + height * 0.56

  const lowerPts: number[] = []
  const midPts: number[] = []
  const upperPts: number[] = []

  for (let i = 0, p = 0; i < allPts.length; i += 3, p++) {
    let x = allPts[i]
    let y = allPts[i + 1]
    const rawY = y
    let z = allPts[i + 2]
    const isWheel = isWheelPt[p] === 1

    // Keep all 4 tires resting at minY with a bottom edge bevel so tires never snag on
    // curb lips, and lift non-wheel chassis sills/overhangs above the 0.15m sidewalk step.
    if (y <= lowerCut) {
      if (isWheel) {
        const bevelHeight = 0.11
        if (y < minY + bevelHeight) {
          const bevelT = 1 - (y - minY) / bevelHeight
          if (Math.abs(x) > 0.15) x -= Math.sign(x) * bevelT * 0.08
          const dz = z - midZ
          if (Math.abs(dz) > 0.2) z -= Math.sign(dz) * bevelT * 0.08
        }
      } else {
        const overhangClearance = Math.abs(z - midZ) > 1.35 ? 0.20 : 0.16
        if (y < minY + overhangClearance) {
          y = minY + overhangClearance
        }
      }
      lowerPts.push(x, y, z)
    }
    if (rawY >= midLowCut && rawY <= midHighCut) {
      midPts.push(x, rawY, z)
    }
    if (rawY >= upperCut) {
      upperPts.push(x, rawY, z)
    }
  }

  const hulls: VehicleGeometryHulls = {
    lower: quantizePoints(lowerPts, 0.09),
    mid: quantizePoints(midPts.length >= 12 ? midPts : lowerPts, 0.09),
    upper: quantizePoints(upperPts, 0.09),
  }
  vehicleHullCache.set(rootScene, hulls)
  return hulls
}
