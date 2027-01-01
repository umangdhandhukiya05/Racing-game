import {
  Box3,
  BufferAttribute,
  BufferGeometry,
  CanvasTexture,
  Color,
  Material,
  Mesh,
  MeshStandardMaterial,
  Object3D,
  SRGBColorSpace,
  Vector3,
} from 'three'
import { IS_PHONE } from './device'
import { applyZignutsNumberPlate, attachZignutsRearGlassLogo } from './carLicensePlate'

const NON_DAMAGE_MATERIAL_PATTERN =
  /^(Seat|Carpet|Headliner|Screen|Speaker|Pedal|Belt|Cage|Tyre|Tread|Sidewall|Mirror|Plate|Skin|Wood|Disc|Pad|Caliper|Lamp_|LED|Projector|Reflector|Lens|Arch|Under|Chassis|Spring|Damper|Exhaust|Cast|Bolt)/i

const PAINT_SHELL_PATTERN =
  /^(Paint_|Race_|Primer|Tape|Plastic|Splitter|Trim|Carbon|Bed_Liner|Alu_Plate)/i

export interface DeformTargetMesh {
  mesh: Mesh
  geometry: BufferGeometry
  origPositions: Float32Array
  /** Colours before any damage; null on glass */
  origColors: Float32Array | null
  localBounds: Box3
  isGlass: boolean
  isPaintShell: boolean
}

export interface DamageableCarRig {
  rootScene: Object3D
  bodyBox: Box3
  deformTargets: DeformTargetMesh[]
  paintTargets: DeformTargetMesh[]
  clonedGeometries: BufferGeometry[]
  clonedMaterials: Material[]
  glassMaterials: Array<{
    mat: MeshStandardMaterial
    baseColor: Color
    baseOpacity: number
    baseRoughness: number
  }>
  baseBodyMaterials: Array<{
    mat: MeshStandardMaterial
    color: Color
    roughness: number
    metalness: number
  }>
  damageLevel: number
  glassStage: 0 | 1 | 2
}

let cachedGlassCrack1: CanvasTexture | null = null
let cachedGlassCrack2: CanvasTexture | null = null

function getCrackedGlassTexture(stage: 1 | 2): CanvasTexture {
  if (stage === 1 && cachedGlassCrack1) return cachedGlassCrack1
  if (stage === 2 && cachedGlassCrack2) return cachedGlassCrack2

  const size = 512
  const canvas = document.createElement('canvas')
  canvas.width = size
  canvas.height = size
  const ctx = canvas.getContext('2d')!
  ctx.clearRect(0, 0, size, size)

  const drawSpiderweb = (hubX: number, hubY: number, radius: number, rays: number, rings: number) => {
    const hubGrad = ctx.createRadialGradient(hubX, hubY, 2, hubX, hubY, radius * 0.36)
    hubGrad.addColorStop(0, 'rgba(248, 250, 252, 0.75)')
    hubGrad.addColorStop(0.35, 'rgba(226, 232, 240, 0.32)')
    hubGrad.addColorStop(1, 'rgba(226, 232, 240, 0)')
    ctx.fillStyle = hubGrad
    ctx.beginPath()
    ctx.arc(hubX, hubY, radius * 0.36, 0, Math.PI * 2)
    ctx.fill()

    for (let r = 0; r < rays; r++) {
      const baseAngle = (r / rays) * Math.PI * 2 + Math.sin(r * 4.3) * 0.14
      const len = radius * (0.55 + ((r * 37) % 100) / 220)
      ctx.strokeStyle = r % 3 === 0 ? 'rgba(255, 255, 255, 0.92)' : 'rgba(203, 213, 225, 0.74)'
      ctx.lineWidth = r % 4 === 0 ? 2.1 : 1.15
      ctx.beginPath()
      ctx.moveTo(hubX, hubY)
      const segs = 5
      for (let s = 1; s <= segs; s++) {
        const dist = (s / segs) * len
        const jitter = Math.sin(r * 7.1 + s * 3.3) * (6 + s * 2)
        const ang = baseAngle + jitter * 0.015
        ctx.lineTo(hubX + Math.cos(ang) * dist, hubY + Math.sin(ang) * dist)
      }
      ctx.stroke()

      if (r % 2 === 0) {
        ctx.strokeStyle = 'rgba(241, 245, 249, 0.56)'
        ctx.lineWidth = 0.8
        ctx.beginPath()
        ctx.moveTo(hubX + Math.cos(baseAngle) * len * 0.45, hubY + Math.sin(baseAngle) * len * 0.45)
        ctx.lineTo(
          hubX + Math.cos(baseAngle + 0.36) * len * 0.82,
          hubY + Math.sin(baseAngle + 0.36) * len * 0.82,
        )
        ctx.stroke()
      }
    }

    for (let ring = 1; ring <= rings; ring++) {
      const rr = (ring / (rings + 1)) * radius * 0.78
      ctx.strokeStyle = ring === 1 ? 'rgba(255, 255, 255, 0.78)' : 'rgba(226, 232, 240, 0.52)'
      ctx.lineWidth = ring <= 2 ? 1.4 : 0.9
      ctx.beginPath()
      for (let r = 0; r <= rays; r++) {
        const ang = (r / rays) * Math.PI * 2 + Math.sin(r * 4.3) * 0.14
        const jag = rr + Math.cos(r * 5.7 + ring * 2.1) * 5
        const rx = hubX + Math.cos(ang) * jag
        const ry = hubY + Math.sin(ang) * jag
        if (r === 0) ctx.moveTo(rx, ry)
        else ctx.lineTo(rx, ry)
      }
      ctx.stroke()
    }
  }

  if (stage === 1) {
    drawSpiderweb(178, 295, 165, 18, 4)
  } else {
    drawSpiderweb(175, 290, 225, 24, 6)
    drawSpiderweb(348, 215, 190, 20, 5)
    drawSpiderweb(260, 370, 145, 14, 3)
  }

  const tex = new CanvasTexture(canvas)
  tex.colorSpace = SRGBColorSpace
  tex.needsUpdate = true
  if (stage === 1) cachedGlassCrack1 = tex
  else cachedGlassCrack2 = tex
  return tex
}

function applyGlassPlanarUVs(geometry: BufferGeometry): void {
  const posAttr = geometry.getAttribute('position')
  if (!posAttr) return
  geometry.computeBoundingBox()
  const bb = geometry.boundingBox
  if (!bb) return

  const spanX = Math.max(0.1, bb.max.x - bb.min.x)
  const spanY = Math.max(0.1, bb.max.y - bb.min.y)
  const spanZ = Math.max(0.1, bb.max.z - bb.min.z)
  const uvs = new Float32Array(posAttr.count * 2)

  for (let i = 0; i < posAttr.count; i++) {
    const u = (posAttr.getX(i) - bb.min.x) / spanX
    const vZ = (posAttr.getZ(i) - bb.min.z) / spanZ
    const vY = (posAttr.getY(i) - bb.min.y) / spanY
    uvs[i * 2] = u
    uvs[i * 2 + 1] = vY * 0.65 + vZ * 0.35
  }
  geometry.setAttribute('uv', new BufferAttribute(uvs, 2))
}

/**
 * Clones a car GLTF scene into an isolated rig capable of real-time vertex
 * denting, bare-metal paint scuffs on body vertices, and progressive windshield cracks.
 */
export function prepareDamageableCar(
  sourceScene: Object3D,
  paintOverride?: { primaryMat: string; primaryHex: string; accentMat?: string; accentHex?: string },
): DamageableCarRig {
  const cloned = sourceScene.clone(true)
  cloned.position.set(0, 0, 0)
  cloned.rotation.set(0, 0, 0)
  cloned.updateMatrixWorld(true)

  const bodyBox = new Box3()
  const deformTargets: DeformTargetMesh[] = []
  const paintTargets: DeformTargetMesh[] = []
  const clonedGeometries: BufferGeometry[] = []
  const clonedMaterials: Material[] = []
  const glassMaterials: DamageableCarRig['glassMaterials'] = []
  const baseBodyMaterials: DamageableCarRig['baseBodyMaterials'] = []
  const matCache = new Map<Material, Material>()

  cloned.traverse((obj) => {
    if (!(obj instanceof Mesh)) return
    // On phones the shell and wheels are enough for a car-shaped shadow
    const partName = ([] as Material[]).concat(obj.material)[0]?.name ?? ''
    obj.castShadow = !IS_PHONE || /^(Paint_|Race_|Body_Matte|Under_Matte)/.test(partName)
    obj.receiveShadow = true

    if (
      obj.name === 'Wheel_FL' ||
      obj.name === 'Wheel_FR' ||
      obj.name === 'Wheel_RL' ||
      obj.name === 'Wheel_RR' ||
      obj.name === 'Steering_Wheel'
    ) {
      return
    }

    const srcMat = Array.isArray(obj.material) ? obj.material[0] : obj.material
    const matName = srcMat?.name ?? ''
    if (NON_DAMAGE_MATERIAL_PATTERN.test(matName)) return

    const isGlass = matName === 'Glass'
    const isPaintShell = !isGlass && PAINT_SHELL_PATTERN.test(matName)

    const geo = obj.geometry.clone()
    obj.geometry = geo
    clonedGeometries.push(geo)

    const posAttr = geo.getAttribute('position') as BufferAttribute | undefined
    if (!posAttr || posAttr.count < 3) return
    if (!geo.getAttribute('normal')) {
      geo.computeVertexNormals()
    }

    const origPositions = (posAttr.array as Float32Array).slice()

    let origColors: Float32Array | null = null
    if (isGlass) {
      applyGlassPlanarUVs(geo)
    } else {
      // Phone models carry paint in their vertices; on the full models every vertex is white
      const baked = geo.getAttribute('color')
      const colors = new Float32Array(posAttr.count * 3).fill(1)
      if (baked) {
        for (let i = 0; i < posAttr.count; i++) {
          colors[i * 3] = baked.getX(i)
          colors[i * 3 + 1] = baked.getY(i)
          colors[i * 3 + 2] = baked.getZ(i)
        }
      }
      origColors = colors.slice()
      geo.setAttribute('color', new BufferAttribute(colors, 3))
    }

    if (srcMat instanceof MeshStandardMaterial) {
      let clonedMat = matCache.get(srcMat) as MeshStandardMaterial | undefined
      if (!clonedMat) {
        clonedMat = srcMat.clone()
        if (paintOverride) {
          if (matName === paintOverride.primaryMat) {
            clonedMat.color.set(paintOverride.primaryHex)
          } else if (paintOverride.accentMat && matName === paintOverride.accentMat && paintOverride.accentHex) {
            clonedMat.color.set(paintOverride.accentHex)
          }
        }
        if (isGlass) {
          glassMaterials.push({
            mat: clonedMat,
            baseColor: clonedMat.color.clone(),
            baseOpacity: clonedMat.opacity,
            baseRoughness: clonedMat.roughness,
          })
        } else {
          clonedMat.vertexColors = true
          baseBodyMaterials.push({
            mat: clonedMat,
            color: clonedMat.color.clone(),
            roughness: clonedMat.roughness,
            metalness: clonedMat.metalness,
          })
        }
        clonedMat.needsUpdate = true
        matCache.set(srcMat, clonedMat)
        clonedMaterials.push(clonedMat)
      }
      obj.material = clonedMat
    }

    geo.computeBoundingBox()
    const localBounds = (geo.boundingBox ?? new Box3()).clone()
    const entry: DeformTargetMesh = {
      mesh: obj,
      geometry: geo,
      origPositions,
      origColors,
      localBounds,
      isGlass,
      isPaintShell,
    }
    deformTargets.push(entry)
    if (isPaintShell) {
      paintTargets.push(entry)
      bodyBox.union(localBounds)
    }
  })

  if (bodyBox.isEmpty()) {
    bodyBox.setFromObject(cloned)
  }

  clonedMaterials.push(...applyZignutsNumberPlate(cloned))
  const rearLogo = attachZignutsRearGlassLogo(cloned)
  clonedMaterials.push(...rearLogo.materials)
  clonedGeometries.push(...rearLogo.geometries)

  return {
    rootScene: cloned,
    bodyBox,
    deformTargets,
    paintTargets,
    clonedGeometries,
    clonedMaterials,
    glassMaterials,
    baseBodyMaterials,
    damageLevel: 0,
    glassStage: 0,
  }
}

const tmpTestBox = new Box3()
const tmpRayOrig = new Vector3()
const tmpRayDir = new Vector3()
const tmpOutDir = new Vector3()
const tmpSurfPt = new Vector3()
const tmpSurfNorm = new Vector3()

/**
 * Möller–Trumbore raycast across outer paint-shell triangles in car local space.
 * Snaps impact coordinates onto the exact outer panel triangle for clean denting.
 */
function raycastPaintShell(
  rig: DamageableCarRig,
  origin: Vector3,
  dir: Vector3,
  outHitPt: Vector3,
  outHitNormal: Vector3,
): boolean {
  let bestT = Infinity
  const ox = origin.x
  const oy = origin.y
  const oz = origin.z
  const dx = dir.x
  const dy = dir.y
  const dz = dir.z
  const EPS = 1e-6

  for (let tIdx = 0; tIdx < rig.paintTargets.length; tIdx++) {
    const target = rig.paintTargets[tIdx]
    const posArr = target.geometry.getAttribute('position').array as Float32Array
    const idxAttr = target.geometry.index
    const idxArr = idxAttr ? idxAttr.array : null
    const triCount = idxArr ? idxArr.length / 3 : posArr.length / 9

    for (let i = 0; i < triCount; i++) {
      const aIdx = (idxArr ? idxArr[i * 3] : i * 3) * 3
      const bIdx = (idxArr ? idxArr[i * 3 + 1] : i * 3 + 1) * 3
      const cIdx = (idxArr ? idxArr[i * 3 + 2] : i * 3 + 2) * 3

      const ax = posArr[aIdx]
      const ay = posArr[aIdx + 1]
      const az = posArr[aIdx + 2]
      const bx = posArr[bIdx]
      const by = posArr[bIdx + 1]
      const bz = posArr[bIdx + 2]
      const cx = posArr[cIdx]
      const cy = posArr[cIdx + 1]
      const cz = posArr[cIdx + 2]

      const e1x = bx - ax
      const e1y = by - ay
      const e1z = bz - az
      const e2x = cx - ax
      const e2y = cy - ay
      const e2z = cz - az

      const nx = e1y * e2z - e1z * e2y
      const ny = e1z * e2x - e1x * e2z
      const nz = e1x * e2y - e1y * e2x
      if (nx * dx + ny * dy + nz * dz >= -EPS) continue

      const px = dy * e2z - dz * e2y
      const py = dz * e2x - dx * e2z
      const pz = dx * e2y - dy * e2x
      const det = e1x * px + e1y * py + e1z * pz
      if (Math.abs(det) < EPS) continue

      const invDet = 1 / det
      const tx = ox - ax
      const ty = oy - ay
      const tz = oz - az
      const u = (tx * px + ty * py + tz * pz) * invDet
      if (u < 0 || u > 1) continue

      const qx = ty * e1z - tz * e1y
      const qy = tz * e1x - tx * e1z
      const qz = tx * e1y - ty * e1x
      const v = (dx * qx + dy * qy + dz * qz) * invDet
      if (v < 0 || u + v > 1) continue

      const t = (e2x * qx + e2y * qy + e2z * qz) * invDet
      if (t > 0.05 && t < bestT) {
        bestT = t
        outHitPt.set(ox + dx * t, oy + dy * t, oz + dz * t)
        const nLen = Math.hypot(nx, ny, nz) || 1
        outHitNormal.set(nx / nLen, ny / nLen, nz / nLen)
      }
    }
  }

  return bestT < Infinity
}

/**
 * Applies physical 3D sheet-metal denting, direct on-mesh paint scuffing,
 * and progressive windshield cracks based on impact point and speed.
 */
export function applyCarImpactDamage(
  rig: DamageableCarRig,
  localHitPoint: Vector3,
  localInwardDir: Vector3,
  impactSpeed: number,
): void {
  if (impactSpeed < 4.5) return

  const intensity = Math.min(1, (impactSpeed - 4) / 42)
  rig.damageLevel = Math.min(2.5, rig.damageLevel + 0.14 + intensity * 0.42)

  tmpOutDir.copy(localInwardDir).negate()
  tmpOutDir.y *= 0.25
  if (tmpOutDir.lengthSq() < 0.001) tmpOutDir.set(0, 0, 1)
  tmpOutDir.normalize()

  const minDoorY = rig.bodyBox.min.y + 0.16
  const maxDoorY = Math.max(minDoorY + 0.15, rig.bodyBox.max.y - 0.18)
  const clampedY = Math.max(minDoorY, Math.min(maxDoorY, localHitPoint.y))

  tmpRayOrig.set(
    localHitPoint.x + tmpOutDir.x * 2.4,
    clampedY + tmpOutDir.y * 0.6,
    localHitPoint.z + tmpOutDir.z * 2.4,
  )
  tmpRayDir.copy(tmpOutDir).negate()

  let hasSurfaceHit = raycastPaintShell(rig, tmpRayOrig, tmpRayDir, tmpSurfPt, tmpSurfNorm)
  if (!hasSurfaceHit) {
    const beltY = rig.bodyBox.min.y + (rig.bodyBox.max.y - rig.bodyBox.min.y) * 0.36
    const targetZ = Math.max(rig.bodyBox.min.z * 0.72, Math.min(rig.bodyBox.max.z * 0.72, localHitPoint.z))
    tmpRayDir.set(0 - tmpRayOrig.x, beltY - tmpRayOrig.y, targetZ - tmpRayOrig.z).normalize()
    hasSurfaceHit = raycastPaintShell(rig, tmpRayOrig, tmpRayDir, tmpSurfPt, tmpSurfNorm)
  }

  const hx = hasSurfaceHit ? tmpSurfPt.x : localHitPoint.x
  const hy = hasSurfaceHit ? tmpSurfPt.y : clampedY
  const hz = hasSurfaceHit ? tmpSurfPt.z : localHitPoint.z
  const hitAnchor = tmpTestBox.min.set(hx, hy, hz)

  const radius = Math.min(1.2, 0.45 + intensity * 0.7)
  const radiusSq = radius * radius
  const dentDepth = Math.min(0.24, 0.04 + intensity * 0.18)
  const inX = localInwardDir.x
  const inY = localInwardDir.y
  const inZ = localInwardDir.z

  for (let t = 0; t < rig.deformTargets.length; t++) {
    const target = rig.deformTargets[t]
    tmpTestBox.copy(target.localBounds).expandByScalar(radius)
    if (!tmpTestBox.containsPoint(hitAnchor.set(hx, hy, hz))) continue

    const posAttr = target.geometry.getAttribute('position') as BufferAttribute
    const normAttr = target.geometry.getAttribute('normal') as BufferAttribute | undefined
    const colorAttr = target.geometry.getAttribute('color') as BufferAttribute | undefined
    const posArr = posAttr.array as Float32Array
    const normArr = normAttr ? (normAttr.array as Float32Array) : null
    const origArr = target.origPositions
    const colArr = colorAttr ? (colorAttr.array as Float32Array) : null

    let modified = false

    for (let i = 0; i < posArr.length; i += 3) {
      const vx = posArr[i]
      const vy = posArr[i + 1]
      const vz = posArr[i + 2]
      const dx = vx - hx
      const dy = vy - hy
      const dz = vz - hz
      const dSq = dx * dx + dy * dy + dz * dz
      if (dSq >= radiusSq) continue

      const falloff = 1 - dSq / radiusSq
      const weight = falloff * falloff
      const ox = origArr[i]
      const oy = origArr[i + 1]
      const oz = origArr[i + 2]

      const ripple = 1 + Math.sin(ox * 21 + oy * 17 + oz * 19) * 0.24
      const step = dentDepth * weight * ripple

      let nextX = vx + inX * step
      let nextY = vy + inY * step
      let nextZ = vz + inZ * step

      const totalDx = nextX - ox
      const totalDy = nextY - oy
      const totalDz = nextZ - oz
      const totalDisp = Math.hypot(totalDx, totalDy, totalDz)
      if (totalDisp > 0.28) {
        const s = 0.28 / totalDisp
        nextX = ox + totalDx * s
        nextY = oy + totalDy * s
        nextZ = oz + totalDz * s
      }

      posArr[i] = nextX
      posArr[i + 1] = nextY
      posArr[i + 2] = nextZ
      modified = true

      // Paint bare-metal/primer scuffs directly onto deformed exterior mesh vertices
      if (colArr && !target.isGlass && weight > 0.06) {
        const vDotOut = normArr
          ? normArr[i] * tmpOutDir.x + normArr[i + 1] * tmpOutDir.y + normArr[i + 2] * tmpOutDir.z
          : 1
        if (vDotOut > 0.05) {
          const streak = Math.abs(Math.sin(oy * 46 + ox * 22 + Math.sin(oz * 7) * 2.4))
          if (streak > 0.68 || weight > 0.45) {
            const scuffAmt = Math.min(0.85, weight * 1.15)
            const targetShade = streak > 0.86 ? 0.56 : 0.22
            colArr[i] = colArr[i] + (targetShade - colArr[i]) * scuffAmt
            colArr[i + 1] = colArr[i + 1] + (targetShade - colArr[i + 1]) * scuffAmt
            colArr[i + 2] = colArr[i + 2] + (targetShade * 1.04 - colArr[i + 2]) * scuffAmt
          }
        }
      }
    }

    if (modified) {
      posAttr.needsUpdate = true
      if (colorAttr) colorAttr.needsUpdate = true
      target.geometry.computeVertexNormals()
    }
  }

  // Progressive windshield crack / shatter progression on front or heavy impacts
  const isFrontOrUpperHit = hz > 0.2 || hy > (rig.bodyBox.min.y + rig.bodyBox.max.y) * 0.52
  const nextStage: 0 | 1 | 2 =
    rig.damageLevel >= 0.95 || (isFrontOrUpperHit && intensity >= 0.72)
      ? 2
      : rig.damageLevel >= 0.34 || (isFrontOrUpperHit && intensity >= 0.32)
        ? 1
        : rig.glassStage

  if (nextStage > rig.glassStage && (nextStage === 1 || nextStage === 2)) {
    rig.glassStage = nextStage
    const crackTex = getCrackedGlassTexture(nextStage)
    for (const b of rig.baseBodyMaterials) {
    b.mat.color.copy(b.color)
    b.mat.roughness = b.roughness
    b.mat.metalness = b.metalness
    b.mat.needsUpdate = true
  }

  for (const g of rig.glassMaterials) {
      g.mat.map = crackTex
      g.mat.color.set('#e2e8f0')
      g.mat.opacity = Math.max(g.baseOpacity, nextStage === 2 ? 0.68 : 0.52)
      g.mat.roughness = 0.28
      g.mat.needsUpdate = true
    }
  }
}

export function charWreckedCar(rig: DamageableCarRig): void {
  rig.damageLevel = 2.5
  rig.glassStage = 2

  for (const mat of rig.clonedMaterials) {
    if (mat instanceof MeshStandardMaterial && mat.name !== 'Glass' && mat.name !== 'Plate') {
      mat.color.multiplyScalar(0.18)
      mat.roughness = 0.92
      mat.metalness = 0.1
      mat.needsUpdate = true
    }
  }
}

export function resetCarDamage(rig: DamageableCarRig): void {
  rig.damageLevel = 0
  rig.glassStage = 0

  for (const target of rig.deformTargets) {
    const posAttr = target.geometry.getAttribute('position') as BufferAttribute
    ;(posAttr.array as Float32Array).set(target.origPositions)
    posAttr.needsUpdate = true
    target.geometry.computeVertexNormals()

    const colorAttr = target.geometry.getAttribute('color') as BufferAttribute | undefined
    if (colorAttr && target.origColors) {
      ;(colorAttr.array as Float32Array).set(target.origColors)
      colorAttr.needsUpdate = true
    }
  }

  for (const b of rig.baseBodyMaterials) {
    b.mat.color.copy(b.color)
    b.mat.roughness = b.roughness
    b.mat.metalness = b.metalness
    b.mat.needsUpdate = true
  }

  for (const g of rig.glassMaterials) {
    g.mat.map = null
    g.mat.color.copy(g.baseColor)
    g.mat.opacity = g.baseOpacity
    g.mat.roughness = g.baseRoughness
    g.mat.needsUpdate = true
  }
}

export function disposeCarDamageRig(rig: DamageableCarRig): void {
  for (const geo of rig.clonedGeometries) geo.dispose()
  for (const mat of rig.clonedMaterials) mat.dispose()
}
