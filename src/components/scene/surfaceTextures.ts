import { BufferAttribute, CanvasTexture, Mesh, RepeatWrapping, SRGBColorSpace } from 'three'

function hash2d(x: number, y: number) {
  const n = Math.sin(x * 127.1 + y * 311.7) * 43758.5453123
  return n - Math.floor(n)
}

export function createSurfaceTexture(
  kind: 'asphalt' | 'ground' | 'sidewalk' | 'curb' | 'barrier' | 'hazard',
): CanvasTexture {
  const size = 256
  const canvas = document.createElement('canvas')
  canvas.width = size
  canvas.height = size
  const ctx = canvas.getContext('2d')!

  if (kind === 'hazard') {
    ctx.fillStyle = '#eab308'
    ctx.fillRect(0, 0, size, size)
    ctx.fillStyle = '#18181b'
    const stripe = 32
    for (let i = -size; i < size * 2; i += stripe * 2) {
      ctx.beginPath()
      ctx.moveTo(i, 0)
      ctx.lineTo(i + stripe, 0)
      ctx.lineTo(i + stripe - size, size)
      ctx.lineTo(i - size, size)
      ctx.closePath()
      ctx.fill()
    }
  } else {
    const palette = {
      asphalt: { base: [36, 39, 45], spread: 18, grid: false },
      ground: { base: [56, 60, 68], spread: 16, grid: true },
      sidewalk: { base: [122, 126, 134], spread: 14, grid: true },
      curb: { base: [96, 100, 108], spread: 14, grid: false },
      barrier: { base: [108, 112, 120], spread: 16, grid: false },
    }[kind]

    const img = ctx.createImageData(size, size)
    for (let y = 0; y < size; y++) {
      for (let x = 0; x < size; x++) {
        const fine = hash2d(x, y) - 0.5
        const coarse = hash2d(Math.floor(x / 4), Math.floor(y / 4)) - 0.5
        const delta = fine * palette.spread + coarse * (palette.spread * 0.55)

        const idx = (y * size + x) * 4
        img.data[idx] = Math.max(0, Math.min(255, palette.base[0] + delta))
        img.data[idx + 1] = Math.max(0, Math.min(255, palette.base[1] + delta))
        img.data[idx + 2] = Math.max(0, Math.min(255, palette.base[2] + delta))
        img.data[idx + 3] = 255
      }
    }
    ctx.putImageData(img, 0, 0)

    if (palette.grid) {
      ctx.strokeStyle = 'rgba(0, 0, 0, 0.22)'
      ctx.lineWidth = 2
      const step = kind === 'sidewalk' ? 64 : 128
      for (let p = 0; p <= size; p += step) {
        ctx.beginPath()
        ctx.moveTo(p, 0)
        ctx.lineTo(p, size)
        ctx.stroke()

        ctx.beginPath()
        ctx.moveTo(0, p)
        ctx.lineTo(size, p)
        ctx.stroke()
      }
    }
  }

  const texture = new CanvasTexture(canvas)
  texture.colorSpace = SRGBColorSpace
  texture.wrapS = RepeatWrapping
  texture.wrapT = RepeatWrapping
  texture.anisotropy = 8
  texture.needsUpdate = true
  return texture
}

export function applyBoxProjectedUVs(
  mesh: Mesh,
  options: { scale: number; alignToBounds: boolean; overwrite: boolean },
) {
  const { geometry } = mesh
  if (!options.overwrite && geometry.getAttribute('uv')) return

  const posAttr = geometry.getAttribute('position')
  const normAttr = geometry.getAttribute('normal')
  if (!posAttr) return

  let minX = 0
  let minY = 0
  let minZ = 0
  if (options.alignToBounds) {
    if (!geometry.boundingBox) {
      geometry.computeBoundingBox()
    }
    minX = geometry.boundingBox?.min.x ?? 0
    minY = geometry.boundingBox?.min.y ?? 0
    minZ = geometry.boundingBox?.min.z ?? 0
  }

  const uvs = new Float32Array(posAttr.count * 2)
  const { scale } = options

  for (let i = 0; i < posAttr.count; i++) {
    const x = (posAttr.getX(i) - minX) * scale
    const y = (posAttr.getY(i) - minY) * scale
    const z = (posAttr.getZ(i) - minZ) * scale

    const nx = normAttr ? Math.abs(normAttr.getX(i)) : 0
    const ny = normAttr ? Math.abs(normAttr.getY(i)) : 0
    const nz = normAttr ? Math.abs(normAttr.getZ(i)) : 0

    let u = x
    let v = 1 - y

    if (ny >= nx && ny >= nz) {
      u = x
      v = z
    } else if (nx >= nz) {
      u = z
      v = 1 - y
    } else {
      u = x
      v = 1 - y
    }

    uvs[i * 2] = u
    uvs[i * 2 + 1] = v
  }

  geometry.setAttribute('uv', new BufferAttribute(uvs, 2))
}
