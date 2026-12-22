import {
  CanvasTexture,
  Material,
  Matrix4,
  Mesh,
  MeshStandardMaterial,
  Object3D,
  PlaneGeometry,
  RepeatWrapping,
  SRGBColorSpace,
  Vector3,
} from 'three'

let cachedPlateTexture: CanvasTexture | null = null
let cachedRearGlassTexture: CanvasTexture | null = null

/**
 * Generates and caches a high-contrast "ZIGNUTS" license plate CanvasTexture.
 * Uses `repeat.set(2, 8)` with `flipY = false` so every cell in the 2x8 plate
 * atlas used by the vehicle GLB models renders the text upright and centered.
 */
export function getZignutsPlateTexture(): CanvasTexture {
  if (cachedPlateTexture) return cachedPlateTexture

  const canvas = document.createElement('canvas')
  canvas.width = 512
  canvas.height = 128
  const ctx = canvas.getContext('2d')

  if (ctx) {
    // Brushed light-metal plate base
    const bg = ctx.createLinearGradient(0, 0, 0, canvas.height)
    bg.addColorStop(0, '#f8fafc')
    bg.addColorStop(0.5, '#e2e8f0')
    bg.addColorStop(1, '#cbd5e1')
    ctx.fillStyle = bg
    ctx.fillRect(0, 0, canvas.width, canvas.height)

    // Outer dark frame
    ctx.strokeStyle = '#0f172a'
    ctx.lineWidth = 8
    ctx.strokeRect(4, 4, canvas.width - 8, canvas.height - 8)

    // Inner subtle accent border
    ctx.strokeStyle = '#94a3b8'
    ctx.lineWidth = 2
    ctx.strokeRect(12, 12, canvas.width - 24, canvas.height - 24)

    // Left racing stripe badge
    ctx.fillStyle = '#dc2626'
    ctx.fillRect(14, 14, 18, canvas.height - 28)

    // Mounting bolts
    ctx.fillStyle = '#475569'
    for (const bx of [52, canvas.width - 44]) {
      ctx.beginPath()
      ctx.arc(bx, 28, 4.5, 0, Math.PI * 2)
      ctx.fill()
    }

    // Stamped "ZIGNUTS" text
    ctx.textAlign = 'center'
    ctx.textBaseline = 'middle'
    ctx.font = '900 66px "Arial Black", Impact, system-ui, sans-serif'

    // Subtle emboss highlight + shadow
    ctx.fillStyle = 'rgba(255, 255, 255, 0.7)'
    ctx.fillText('ZIGNUTS', canvas.width / 2 + 8, canvas.height / 2 + 4)

    ctx.fillStyle = '#0f172a'
    ctx.fillText('ZIGNUTS', canvas.width / 2 + 8, canvas.height / 2 + 2)
  }

  const texture = new CanvasTexture(canvas)
  texture.flipY = false
  texture.colorSpace = SRGBColorSpace
  texture.wrapS = RepeatWrapping
  texture.wrapT = RepeatWrapping
  texture.repeat.set(2, 8)
  texture.anisotropy = 4
  texture.needsUpdate = true

  cachedPlateTexture = texture
  return texture
}

/**
 * Clones any `Plate` material on a vehicle Object3D and applies the "ZIGNUTS"
 * license plate texture. Returns the newly cloned materials for disposal.
 */
export function applyZignutsNumberPlate(root: Object3D): Material[] {
  const plateTexture = getZignutsPlateTexture()
  const matCache = new Map<Material, MeshStandardMaterial>()
  const clonedMaterials: Material[] = []

  root.traverse((obj) => {
    if (!(obj instanceof Mesh)) return
    const isMulti = Array.isArray(obj.material)
    const origList: Material[] = isMulti
      ? (obj.material as Material[])
      : [obj.material as Material]

    let changed = false
    const nextList = origList.map((m) => {
      if (m instanceof MeshStandardMaterial && m.name === 'Plate') {
        changed = true
        let cloned = matCache.get(m)
        if (!cloned) {
          cloned = m.clone()
          cloned.map = plateTexture
          cloned.color.set('#ffffff')
          cloned.roughness = 0.35
          cloned.metalness = 0.12
          cloned.needsUpdate = true
          matCache.set(m, cloned)
          clonedMaterials.push(cloned)
        }
        return cloned
      }
      return m
    })

    if (changed) {
      obj.material = isMulti ? nextList : nextList[0]
    }
  })

  return clonedMaterials
}

/**
 * Loads `/logo.svg` once onto a cached CanvasTexture with a crisp frosted-white
 * motorsport decal backing so it remains clearly readable on dark tinted rear glass.
 */
export function getZignutsRearGlassTexture(): CanvasTexture {
  if (cachedRearGlassTexture) return cachedRearGlassTexture

  const canvas = document.createElement('canvas')
  canvas.width = 512
  canvas.height = 160
  const ctx = canvas.getContext('2d')

  const drawBackdrop = () => {
    if (!ctx) return
    ctx.clearRect(0, 0, canvas.width, canvas.height)
    const r = 22
    const pad = 6
    const w = canvas.width - pad * 2
    const h = canvas.height - pad * 2

    ctx.beginPath()
    ctx.roundRect(pad, pad, w, h, r)
    ctx.fillStyle = 'rgba(255, 255, 255, 0.92)'
    ctx.fill()
    ctx.lineWidth = 4
    ctx.strokeStyle = 'rgba(20, 144, 254, 0.85)'
    ctx.stroke()
  }

  drawBackdrop()

  const texture = new CanvasTexture(canvas)
  texture.colorSpace = SRGBColorSpace
  texture.anisotropy = 4
  texture.needsUpdate = true

  const img = new Image()
  img.onload = () => {
    if (ctx) {
      drawBackdrop()
      const maxW = canvas.width - 48
      const maxH = canvas.height - 28
      const scale = Math.min(maxW / (img.width || 161), maxH / (img.height || 48))
      const dw = (img.width || 161) * scale
      const dh = (img.height || 48) * scale
      ctx.drawImage(img, (canvas.width - dw) * 0.5, (canvas.height - dh) * 0.5, dw, dh)
      texture.needsUpdate = true
    }
  }
  img.src = '/assets/images/logo.svg'

  cachedRearGlassTexture = texture
  return texture
}

/**
 * Computes the rear windshield center & slope from the `Glass` mesh and attaches
 * a flush `/logo.svg` branding decal mesh facing rearward.
 */
export function attachZignutsRearGlassLogo(root: Object3D): {
  materials: Material[]
  geometries: PlaneGeometry[]
} {
  if (root.getObjectByName('Zignuts_Rear_Glass_Logo')) {
    return { materials: [], geometries: [] }
  }

  root.updateMatrixWorld(true)
  const vPos = new Vector3()
  const vNorm = new Vector3()
  const normMat = new Matrix4()

  let minX = Infinity
  let maxX = -Infinity
  let minY = Infinity
  let maxY = -Infinity
  let minZ = Infinity
  let maxZ = -Infinity
  let nySum = 0
  let nzSum = 0
  let count = 0

  root.traverse((obj) => {
    if (!(obj instanceof Mesh)) return
    const mats = Array.isArray(obj.material) ? obj.material : [obj.material]
    if (!mats.some((m) => m?.name === 'Glass')) return

    const posAttr = obj.geometry.getAttribute('position')
    const normAttr = obj.geometry.getAttribute('normal')
    if (!posAttr || !normAttr) return

    normMat.extractRotation(obj.matrixWorld)
    for (let i = 0; i < posAttr.count; i++) {
      vPos.fromBufferAttribute(posAttr, i).applyMatrix4(obj.matrixWorld)
      vNorm.fromBufferAttribute(normAttr, i).applyMatrix4(normMat).normalize()
      if (vPos.z < -0.1 && vNorm.z < -0.15 && Math.abs(vNorm.x) < 0.35 && Math.abs(vPos.x) < 0.5) {
        if (vPos.x < minX) minX = vPos.x
        if (vPos.x > maxX) maxX = vPos.x
        if (vPos.y < minY) minY = vPos.y
        if (vPos.y > maxY) maxY = vPos.y
        if (vPos.z < minZ) minZ = vPos.z
        if (vPos.z > maxZ) maxZ = vPos.z
        nySum += vNorm.y
        nzSum += vNorm.z
        count++
      }
    }
  })

  if (count === 0) return { materials: [], geometries: [] }

  const cy = (minY + maxY) * 0.5
  const cz = (minZ + maxZ) * 0.5
  const nLen = Math.hypot(nySum, nzSum) || 1
  const ny = nySum / nLen
  const nz = nzSum / nLen

  const spanX = Math.max(0.4, maxX - minX)
  const decalW = Math.min(0.64, Math.max(0.42, spanX * 0.68))
  const decalH = decalW * (160 / 512)

  const geo = new PlaneGeometry(decalW, decalH)
  const mat = new MeshStandardMaterial({
    map: getZignutsRearGlassTexture(),
    transparent: true,
    roughness: 0.25,
    metalness: 0.05,
    depthWrite: false,
    polygonOffset: true,
    polygonOffsetFactor: -2,
  })

  const decal = new Mesh(geo, mat)
  decal.name = 'Zignuts_Rear_Glass_Logo'
  decal.position.set(0, cy + ny * 0.015, cz + nz * 0.015)

  // Local +X = (-1, 0, 0) (viewer's right from behind), +Z = outward rear-glass normal
  const xAxis = new Vector3(-1, 0, 0)
  const zAxis = new Vector3(0, ny, nz).normalize()
  const yAxis = new Vector3().crossVectors(zAxis, xAxis).normalize()
  const rotMat = new Matrix4().makeBasis(xAxis, yAxis, zAxis)
  decal.quaternion.setFromRotationMatrix(rotMat)

  root.add(decal)
  return { materials: [mat], geometries: [geo] }
}
