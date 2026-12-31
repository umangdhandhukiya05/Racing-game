import { useRapier, type RapierRigidBody } from '@react-three/rapier'
import { Mesh, Object3D, Vector3 } from 'three'
import { getColliderSurface } from './colliderSurfaces'

export function extractTrimeshFromMesh(mesh: Mesh): { vertices: Float32Array; indices: Uint32Array } | null {
  const { geometry } = mesh
  const posAttr = geometry.getAttribute('position')
  if (!posAttr || posAttr.count < 3) return null

  const vertices = new Float32Array(posAttr.count * 3)
  const v = new Vector3()
  for (let i = 0; i < posAttr.count; i++) {
    v.fromBufferAttribute(posAttr, i).applyMatrix4(mesh.matrixWorld)
    vertices[i * 3] = v.x
    vertices[i * 3 + 1] = v.y
    vertices[i * 3 + 2] = v.z
  }

  const indexAttr = geometry.getIndex()
  let indices: Uint32Array
  if (indexAttr) {
    indices = new Uint32Array(indexAttr.count)
    for (let i = 0; i < indexAttr.count; i++) {
      indices[i] = indexAttr.getX(i)
    }
  } else {
    indices = new Uint32Array(posAttr.count)
    for (let i = 0; i < posAttr.count; i++) {
      indices[i] = i
    }
  }

  if (indices.length < 3) return null
  return { vertices, indices }
}

export function collectAsphaltBorderCells(mesh: Mesh): Set<string> {
  const cells = new Set<string>()
  const posAttr = mesh.geometry.getAttribute('position')
  if (!posAttr) return cells
  const v = new Vector3()
  for (let i = 0; i < posAttr.count; i++) {
    v.fromBufferAttribute(posAttr, i).applyMatrix4(mesh.matrixWorld)
    cells.add(`${Math.round(v.x * 20)},${Math.round(v.z * 20)}`)
  }
  return cells
}

function isNearAsphaltBorder(x: number, z: number, cells: Set<string>): boolean {
  const cx = Math.round(x * 20)
  const cz = Math.round(z * 20)
  for (let dx = -1; dx <= 1; dx++) {
    for (let dz = -1; dz <= 1; dz++) {
      if (cells.has(`${cx + dx},${cz + dz}`)) return true
    }
  }
  return false
}

/**
 * Converts track curb & sidewalk meshes into a seamless mountable Rapier collider:
 * slopes road-adjacent curb edges down to asphalt height (0.10m) and strips 90° vertical
 * step/drop wall triangles so car tires never snag or wedge against sidewalks.
 */
export function buildSidewalkTrimesh(
  mesh: Mesh,
  asphaltBorderCells: Set<string>,
  isCurbRamp: boolean,
): { vertices: Float32Array; indices: Uint32Array } | null {
  const base = extractTrimeshFromMesh(mesh)
  if (!base) return null

  const { vertices, indices } = base
  if (isCurbRamp && asphaltBorderCells.size > 0) {
    for (let i = 0; i < vertices.length; i += 3) {
      if (isNearAsphaltBorder(vertices[i], vertices[i + 2], asphaltBorderCells)) {
        vertices[i + 1] = Math.min(vertices[i + 1], 0.1)
      }
    }
  }

  const kept: number[] = []
  for (let i = 0; i < indices.length; i += 3) {
    const i0 = indices[i]
    const i1 = indices[i + 1]
    const i2 = indices[i + 2]
    const a0 = i0 * 3
    const b0 = i1 * 3
    const c0 = i2 * 3

    const ux = vertices[b0] - vertices[a0]
    const uy = vertices[b0 + 1] - vertices[a0 + 1]
    const uz = vertices[b0 + 2] - vertices[a0 + 2]
    const vx = vertices[c0] - vertices[a0]
    const vy = vertices[c0 + 1] - vertices[a0 + 1]
    const vz = vertices[c0 + 2] - vertices[a0 + 2]

    const nx = uy * vz - uz * vy
    const ny = uz * vx - ux * vz
    const nz = ux * vy - uy * vx
    const len = Math.hypot(nx, ny, nz)
    if (len < 1e-4 || ny / len < 0.35) continue
    kept.push(i0, i1, i2)
  }

  if (kept.length < 3) return null
  return { vertices, indices: new Uint32Array(kept) }
}

interface VehicleGroundSample {
  frontY: number
  centerY: number
  rearY: number
  leftY: number
  rightY: number
  baseSupportY: number
  physicsSupportY: number
  curbRollRad: number
  visualSinkOffset: number
  onRamp: boolean
  hasHit: boolean
}

export function sampleVehicleGroundSurface(
  world: ReturnType<typeof useRapier>['world'],
  rapier: ReturnType<typeof useRapier>['rapier'],
  excludeBody: RapierRigidBody | undefined,
  cx: number,
  cz: number,
  baseY: number,
  fwdX: number,
  fwdZ: number,
  leftX: number,
  leftZ: number,
): VehicleGroundSample {
  const downDir = { x: 0, y: -1, z: 0 }
  const driveSurfaceOnly = (col: {
    isSensor: () => boolean
    parent: () => { bodyType: () => number; userData?: unknown } | null
  }) => {
    // Rays also hit trigger volumes, which are not ground: their tops would lift the car
    if (col.isSensor() || col.parent()?.bodyType() !== rapier.RigidBodyType.Fixed) return false
    const surf = getColliderSurface(col)
    return surf === 'road' || surf === 'sidewalk' || surf === 'ramp'
  }

  const rayOriginY = Math.max(8, baseY + 3.5)
  const castY = (ox: number, oz: number) => {
    const hit = world.castRay(
      new rapier.Ray({ x: ox, y: rayOriginY, z: oz }, downDir),
      rayOriginY + 4,
      true,
      undefined,
      undefined,
      undefined,
      excludeBody,
      driveSurfaceOnly,
    )
    return {
      y: hit ? rayOriginY - hit.timeOfImpact : -999,
      isRamp: hit ? getColliderSurface(hit.collider) === 'ramp' : false,
    }
  }

  const fl = castY(cx + fwdX * 1.42 + leftX * 0.8, cz + fwdZ * 1.42 + leftZ * 0.8)
  const fr = castY(cx + fwdX * 1.42 - leftX * 0.8, cz + fwdZ * 1.42 - leftZ * 0.8)
  const c = castY(cx, cz)
  const rl = castY(cx - fwdX * 1.35 + leftX * 0.8, cz - fwdZ * 1.35 + leftZ * 0.8)
  const rr = castY(cx - fwdX * 1.35 - leftX * 0.8, cz - fwdZ * 1.35 - leftZ * 0.8)

  const avgValid = (a: number, b: number) =>
    a > -900 && b > -900 ? (a + b) * 0.5 : Math.max(a, b)

  const frontY = avgValid(fl.y, fr.y)
  const rearY = avgValid(rl.y, rr.y)
  const leftY = avgValid(fl.y, rl.y)
  const rightY = avgValid(fr.y, rr.y)
  const centerY = c.y

  const axleAvgY = avgValid(frontY, rearY)
  const baseSupportY =
    centerY > -900
      ? axleAvgY > -900
        ? Math.max(centerY, axleAvgY)
        : centerY
      : axleAvgY

  const maxWheelY = Math.max(fl.y, fr.y, centerY, rl.y, rr.y)
  const hasHit = baseSupportY > -900
  const physicsSupportY =
    hasHit && maxWheelY - baseSupportY <= 0.35 ? Math.max(baseSupportY, maxWheelY) : baseSupportY

  const canTilt =
    leftY > -900 && rightY > -900 && Math.abs(leftY - rightY) <= 0.35
  const curbRollRad = canTilt
    ? Math.max(-0.14, Math.min(0.14, Math.atan2(leftY - rightY, 1.6)))
    : 0
  const visualSinkOffset = hasHit
    ? Math.max(-0.18, Math.min(0, baseSupportY - physicsSupportY))
    : 0

  return {
    frontY,
    centerY,
    rearY,
    leftY,
    rightY,
    baseSupportY,
    physicsSupportY,
    curbRollRad,
    visualSinkOffset,
    onRamp: fl.isRamp || fr.isRamp || c.isRamp || rl.isRamp || rr.isRamp,
    hasHit,
  }
}

/**
 * The whole model, wheels included, leans and pitches with weight transfer. Moving each wheel
 * the opposite way keeps the tyres on the road while the bodywork moves over them.
 */
export function holdWheelsToRoad(
  wheels: { fl?: Object3D; fr?: Object3D; rl?: Object3D; rr?: Object3D },
  bodyRoll: number,
  bodyPitch: number,
) {
  for (const wheel of [wheels.fl, wheels.fr, wheels.rl, wheels.rr]) {
    if (!wheel) continue
    const restY = (wheel.userData.restY ??= wheel.position.y) as number
    wheel.position.y = restY - wheel.position.x * bodyRoll + wheel.position.z * bodyPitch
  }
}
