import { CatmullRomCurve3, Mesh, MeshStandardMaterial, Object3D, Vector3 } from 'three'

/**
 * Extracts a closed Catmull-Rom centerline loop from the `TRACK_ROAD` asphalt
 * ribbon so the hero car smoothly drives the real racing circuit.
 */
export function extractTrackCurve(scene: Object3D): CatmullRomCurve3 {
  const trackNode = scene.getObjectByName('TRACK_ROAD')
  let asphaltMesh: Mesh | null = null

  if (trackNode) {
    trackNode.traverse((child) => {
      if (asphaltMesh || !(child instanceof Mesh)) return
      const mats = Array.isArray(child.material) ? child.material : [child.material]
      if (mats.some((m) => m instanceof MeshStandardMaterial && m.name === 'MAT_Asphalt')) {
        asphaltMesh = child
      }
    })
  }

  if (asphaltMesh) {
    const pos = (asphaltMesh as Mesh).geometry.getAttribute('position')
    if (pos && pos.count >= 20) {
      const centers: Vector3[] = []
      centers.push(
        new Vector3(
          (pos.getX(0) + pos.getX(2)) / 2,
          0.1,
          (pos.getZ(0) + pos.getZ(2)) / 2,
        ),
      )
      for (let i = 4; i < pos.count - 1; i += 12) {
        centers.push(
          new Vector3(
            (pos.getX(i) + pos.getX(i + 1)) / 2,
            0.1,
            (pos.getZ(i) + pos.getZ(i + 1)) / 2,
          ),
        )
      }
      if (centers.length >= 6) {
        return new CatmullRomCurve3(centers, true, 'centripetal')
      }
    }
  }

  // Fallback oval if TRACK_ROAD wasn't found.
  return new CatmullRomCurve3(
    [
      new Vector3(-130, 0.1, 150),
      new Vector3(0, 0.1, 155),
      new Vector3(130, 0.1, 140),
      new Vector3(140, 0.1, -140),
      new Vector3(-140, 0.1, -140),
    ],
    true,
    'centripetal',
  )
}

/**
 * Extracts a closed Catmull-Rom centerline loop from `ROAD_EXPORT` in `new_map.glb`.
 */
export function extractNewMapTrackCurve(scene: Object3D): CatmullRomCurve3 {
  const roadNode = scene.getObjectByName('ROAD_EXPORT')
  let roadMesh: Mesh | null = null
  if (roadNode instanceof Mesh) {
    roadMesh = roadNode
  } else if (roadNode) {
    roadNode.traverse((child) => {
      if (!roadMesh && child instanceof Mesh) roadMesh = child
    })
  }

  if (roadMesh) {
    roadMesh.updateMatrixWorld(true)
    const pos = roadMesh.geometry.getAttribute('position')
    if (pos && pos.count >= 40) {
      const m = roadMesh.matrixWorld
      const a = new Vector3()
      const b = new Vector3()
      const topCenters: Vector3[] = []
      for (let i = 0; i < pos.count - 1; i += 2) {
        a.fromBufferAttribute(pos, i).applyMatrix4(m)
        b.fromBufferAttribute(pos, i + 1).applyMatrix4(m)
        if (a.y > -0.05 && b.y > -0.05) {
          topCenters.push(new Vector3((a.x + b.x) * 0.5, 0.08, (a.z + b.z) * 0.5))
        }
      }
      if (topCenters.length >= 20) {
        const stride = Math.max(1, Math.floor(topCenters.length / 240))
        const sampled: Vector3[] = []
        for (let i = 0; i < topCenters.length; i += stride) {
          sampled.push(topCenters[i])
        }
        if (sampled.length >= 12) {
          return new CatmullRomCurve3(sampled, true, 'centripetal')
        }
      }
    }
  }

  return extractTrackCurve(scene)
}

/**
 * Extracts the 3.0km point-to-point sprint route from `Road` (`Road.001`) in `Blossam_map.glb`.
 * Starts at (-384.7, 458.7) and ends at (384.3, -457.4) with no loop closure.
 */
export function extractBlossomTrackCurve(scene: Object3D): CatmullRomCurve3 {
  const roadNode = scene.getObjectByName('Road')
  let roadMesh: Mesh | null = null
  if (roadNode instanceof Mesh) {
    roadMesh = roadNode
  } else if (roadNode) {
    roadNode.traverse((child) => {
      if (!roadMesh && child instanceof Mesh) roadMesh = child
    })
  }

  if (roadMesh) {
    roadMesh.updateMatrixWorld(true)
    const pos = roadMesh.geometry.getAttribute('position')
    if (pos && pos.count >= 2340 * 4) {
      const m = roadMesh.matrixWorld
      const a = new Vector3()
      const b = new Vector3()
      const quadStarts: Vector3[] = []
      for (let i = 0; i < pos.count - 3; i += 4) {
        a.fromBufferAttribute(pos, i).applyMatrix4(m)
        b.fromBufferAttribute(pos, i + 1).applyMatrix4(m)
        quadStarts.push(new Vector3((a.x + b.x) * 0.5, 0.05, (a.z + b.z) * 0.5))
      }
      if (quadStarts.length >= 2000) {
        const sprint: Vector3[] = []
        for (let i = 0; i <= 1149; i++) sprint.push(quadStarts[i])
        for (let i = 1990; i < quadStarts.length; i++) sprint.push(quadStarts[i])
        const stride = Math.max(1, Math.floor(sprint.length / 220))
        const sampled: Vector3[] = []
        for (let i = 0; i < sprint.length; i += stride) {
          sampled.push(sprint[i])
        }
        const last = sprint[sprint.length - 1]
        if (sampled[sampled.length - 1] !== last) {
          sampled.push(last)
        }
        if (sampled.length >= 20) {
          return new CatmullRomCurve3(sampled, false, 'centripetal')
        }
      }
    }
  }

  return extractTrackCurve(scene)
}
