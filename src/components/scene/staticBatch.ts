import {
  BufferGeometry,
  Group,
  InstancedMesh,
  Material,
  Matrix4,
  Mesh,
  Object3D,
  Sphere,
  Vector3,
} from 'three'
import { IS_PHONE } from '../../utils/device'

/** Map objects are drawn in square areas of this size (metres), so those out of view are skipped */
const AREA_M = 110
/** On phones, grass is drawn only this close to the camera (metres) */
const GRASS_RANGE_M = 120
/** On phones, blossom beyond this distance (metres) is drawn with fewer petals */
const FULL_BLOSSOM_RANGE_M = 90
const FAR_BLOSSOM_SHARE = 0.4

const GRASS = /^(GR_|M_GRASS_)/
const BLOSSOM = /^SK_(Pink|Center|Leaf)/

interface DistanceRule {
  mesh: Mesh
  sphere: Sphere
  near: BufferGeometry
  /** Used beyond the range; null hides the mesh there */
  far: BufferGeometry | null
  range: number
}

export interface StaticBatch {
  group: Group
  updateForCamera: (camera: Vector3) => void
  dispose: () => void
}

/** The first part of a shuffled list of petals, which is an evenly thinner version of the whole */
function thinnerCopy(source: BufferGeometry): BufferGeometry {
  const copy = new BufferGeometry()
  copy.index = source.index
  for (const name in source.attributes) copy.setAttribute(name, source.attributes[name])
  copy.boundingSphere = source.boundingSphere
  const count = source.index?.count ?? source.attributes.position.count
  copy.setDrawRange(0, Math.floor((count * FAR_BLOSSOM_SHARE) / 3) * 3)
  return copy
}

/**
 * Builds a fast-to-draw stand-in for a map. Objects that repeat (trees, grass, barrier posts,
 * buildings) are drawn together instead of one at a time. `scene` itself is left as it is.
 */
export function buildStaticBatch(scene: Object3D): StaticBatch {
  const group = new Group()
  const batches = new Map<string, { source: Mesh; matrices: Matrix4[] }>()
  const instanced: InstancedMesh[] = []
  const copies = new Map<BufferGeometry, BufferGeometry>()
  const rules: DistanceRule[] = []
  const at = new Vector3()

  const collect = (obj: Object3D) => {
    if (!obj.visible) return
    if (obj instanceof Mesh) {
      if (!obj.geometry.boundingSphere) obj.geometry.computeBoundingSphere()
      at.copy(obj.geometry.boundingSphere!.center).applyMatrix4(obj.matrixWorld)
      const area = `${Math.floor(at.x / AREA_M)},${Math.floor(at.z / AREA_M)}`
      const materials = ([] as Material[]).concat(obj.material).map((m) => m.uuid)
      // Mirrored objects need their own batch: their triangles face the other way
      const mirrored = obj.matrixWorld.determinant() < 0
      const key = [obj.geometry.uuid, ...materials, obj.castShadow, obj.receiveShadow, mirrored, area].join()
      const batch = batches.get(key)
      if (batch) batch.matrices.push(obj.matrixWorld)
      else batches.set(key, { source: obj, matrices: [obj.matrixWorld] })
    }
    obj.children.forEach(collect)
  }
  scene.updateMatrixWorld(true)
  collect(scene)

  const local = new Matrix4()
  const inverse = new Matrix4()
  for (const { source, matrices } of batches.values()) {
    let mesh: Mesh
    if (matrices.length === 1) {
      mesh = new Mesh(source.geometry, source.material)
      mesh.matrix.copy(matrices[0])
    } else {
      // Placing the batch at its first object keeps mirroring right for all of them
      const batch = new InstancedMesh(source.geometry, source.material, matrices.length)
      batch.matrix.copy(matrices[0])
      inverse.copy(matrices[0]).invert()
      matrices.forEach((m, i) => batch.setMatrixAt(i, local.multiplyMatrices(inverse, m)))
      batch.computeBoundingSphere()
      instanced.push(batch)
      mesh = batch
    }
    mesh.name = source.name
    // On phones only the cars cast shadows; drawing the whole map twice costs too much
    mesh.castShadow = source.castShadow && !IS_PHONE
    mesh.receiveShadow = source.receiveShadow
    mesh.matrixAutoUpdate = false
    mesh.matrixWorldNeedsUpdate = true
    group.add(mesh)

    if (!IS_PHONE) continue
    const name = ([] as Material[]).concat(source.material)[0].name
    const isGrass = GRASS.test(name)
    if (!isGrass && !BLOSSOM.test(name)) continue
    const bounds = mesh instanceof InstancedMesh ? mesh.boundingSphere : source.geometry.boundingSphere
    let far: BufferGeometry | null = null
    if (!isGrass) {
      far = copies.get(source.geometry) ?? thinnerCopy(source.geometry)
      copies.set(source.geometry, far)
    }
    rules.push({
      mesh,
      sphere: bounds!.clone().applyMatrix4(mesh.matrix),
      near: source.geometry,
      far,
      range: isGrass ? GRASS_RANGE_M : FULL_BLOSSOM_RANGE_M,
    })
  }

  return {
    group,
    updateForCamera: (camera) => {
      for (const { mesh, sphere, near, far, range } of rules) {
        const isNear = sphere.distanceToPoint(camera) < range
        if (far) mesh.geometry = isNear ? near : far
        else mesh.visible = isNear
      }
    },
    dispose: () => {
      // Geometry and materials belong to the loaded model, which stays cached
      instanced.forEach((mesh) => mesh.dispose())
      copies.forEach((copy) => copy.dispose())
    },
  }
}
