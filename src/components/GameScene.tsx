import { memo, useEffect, useMemo, useRef, useState } from 'react'
import { useFrame, useThree } from '@react-three/fiber'
import { useGLTF } from '@react-three/drei'
import {
  CoefficientCombineRule,
  ConvexHullCollider,
  CuboidCollider,
  RigidBody,
  TrimeshCollider,
  useRapier,
  type RapierRigidBody,
} from '@react-three/rapier'
import {
  AdditiveBlending,
  AmbientLight,
  Box3,
  BufferAttribute,
  BufferGeometry,
  CanvasTexture,
  CatmullRomCurve3,
  Color,
  Euler,
  Fog,
  Group,
  HemisphereLight,
  Material,
  Matrix3,
  Matrix4,
  Mesh,
  MeshStandardMaterial,
  Object3D,
  PointLight,
  Quaternion,
  RepeatWrapping,
  SRGBColorSpace,
  Sprite,
  SpriteMaterial,
  Vector3,
} from 'three'
import { SkeletonUtils } from 'three-stdlib'
import type { ModeHudState, RacerStanding } from '../App'
import type { GameModeId } from './MainMenu'
import {
  DEFAULT_TRACK_ID,
  TRACK_BY_ID,
  type TrackConfig,
  type TrackId,
} from '../data/tracks'
import {
  BOT_PAINT_SWATCHES,
  VEHICLE_BY_ID,
  VEHICLES,
  type VehicleId,
} from '../data/vehicles'
import { readMergedDriveInput } from '../utils/driveControls'
import { computeGearAndRpm, liveHudTelemetry } from '../utils/hudTelemetry'
import {
  activatePadBoost,
  createNitroState,
  grantNitroCharge,
  resetNitroState,
  stepNitroSystem,
} from '../utils/nitroSystem'
import {
  DEFAULT_COMBO_CONFIG,
  breakComboOnCrash,
  createComboState,
  registerComboEvent,
  resetComboState,
  stepComboAndDrift,
} from '../utils/comboSystem'
import {
  buildRaceBotProfiles,
  computeVehicleDynamics,
  type RaceBotPaceProfile,
} from '../utils/vehiclePhysics'
import {
  cornerSlowdown,
  fullLockYawRate,
  steeringStrength,
  stepSteering,
} from '../utils/carHandling'
import {
  buildVehicleLightsRig,
  updateVehicleLightsMaterials,
} from '../utils/carLights'
import { racingAudio } from '../utils/racingAudio'
import { TrackBoostPads, generateTrackBoostPads, type BoostPadConfig } from './BoostPad'
import { DriftEffects, type DriftEmitState } from './DriftEffects'
import {
  NitroTailFlames,
  NitroTrailParticles,
  type NitroEmitState,
} from './NitroEffects'
import { VehicleLights } from './VehicleLights'
import { ImpactSparks, InteractiveStreetPoles, type SparkBurstRequest, type StreetPoleKind, type StreetPolePart, type StreetPoleSpawn } from './InteractiveProps'
import { TrackRoadSigns, buildRoadSignBuildings, type RoadSignPlacementContext } from './RoadSigns'
import { RealisticSky } from './RealisticSky'
import { SakuraPetalsEffect } from './SakuraPetalsEffect'
import { DAY_HDRI_URL, SceneEnvironment } from './SceneEnvironment'
import { TrackObstacles } from './TrackObstacles'

const DUSK_SUN_OFFSET: [number, number, number] = [82, 46, 62]
const DAY_SUN_OFFSET: [number, number, number] = [65, 110, 75]
import {
  applyCarImpactDamage,
  charWreckedCar,
  disposeCarDamageRig,
  prepareDamageableCar,
  resetCarDamage,
  type DamageableCarRig,
} from '../utils/carDamage'

const _dmgTmpPt = new Vector3()
const _dmgTmpDir = new Vector3()
const _dmgInvQuat = new Quaternion()

function triggerWorldImpactDamage(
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

const BIKER_MODEL_URL = '/assets/models/characters/biker_rigged_tpose.glb'
export type DrivingCameraMode = 'chase' | 'wide' | 'cockpit'
const RACE_TOTAL_LAPS = 3
const RACE_COUNTDOWN_STEP_SEC = 1.1
const RACE_COUNTDOWN_TOTAL_SEC = RACE_COUNTDOWN_STEP_SEC * 3

function wrappedProgressOffset(t: number, startT = 0.008): number {
  let diff = t - startT
  if (diff > 0.5) diff -= 1
  if (diff < -0.5) diff += 1
  return diff
}

const TRACK_PROGRESS_SEGMENTS = 360

/**
 * Projects a world position onto evenly spaced centerline samples and returns continuous
 * progress (0..1), interpolated between samples so it is comparable with AI car progress.
 */
function projectTrackProgress(samples: Vector3[], x: number, z: number): number {
  const segments = samples.length - 1
  let bestT = 0
  let bestDistSq = Infinity
  for (let i = 0; i < segments; i++) {
    const a = samples[i]
    const b = samples[i + 1]
    const abX = b.x - a.x
    const abZ = b.z - a.z
    const lenSq = abX * abX + abZ * abZ
    const f =
      lenSq > 0 ? Math.max(0, Math.min(1, ((x - a.x) * abX + (z - a.z) * abZ) / lenSq)) : 0
    const dx = a.x + abX * f - x
    const dz = a.z + abZ * f - z
    const dSq = dx * dx + dz * dz
    if (dSq < bestDistSq) {
      bestDistSq = dSq
      bestT = (i + f) / segments
    }
  }
  return bestT
}

function getGridProgressSlots(curveLengthM: number, track: TrackConfig) {
  const safeLen = Math.max(400, curveLengthM)
  const leadT = track.gridLeadMeters / safeLen
  const rowT = track.gridRowSpacingMeters / safeLen
  const normalize = (v: number) =>
    track.isPointToPoint ? Math.max(0.002, Math.min(0.98, v)) : ((v % 1) + 1) % 1
  return {
    p1: normalize(track.startLineT - leadT),
    p2: normalize(track.startLineT - leadT - rowT),
    p3: normalize(track.startLineT - leadT - rowT * 2),
    p4: normalize(track.startLineT - leadT - rowT * 3),
    player: normalize(track.startLineT - leadT - rowT * 4),
    camMid: normalize(track.startLineT - leadT - rowT * 1.8),
  }
}

function shuffleArray<T>(items: T[]): T[] {
  const arr = [...items]
  for (let i = arr.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1))
    ;[arr[i], arr[j]] = [arr[j], arr[i]]
  }
  return arr
}

useGLTF.preload(TRACK_BY_ID[DEFAULT_TRACK_ID].modelUrl)
useGLTF.preload(BIKER_MODEL_URL)
for (const vehicle of VEHICLES) {
  useGLTF.preload(vehicle.modelUrl)
}

const BUILDING_TINTS: Record<string, string> = {
  MAT_Bldg_Grey: '#e2e4e8',
  MAT_Bldg_Cream: '#f4ecd8',
  MAT_Bldg_Concrete: '#d4d7dc',
  MAT_Bldg_Brick: '#d6a99a',
  MAT_Bldg_Beige: '#e6d7be',
  MAT_Tower_Blue: '#c4daf5',
  MAT_Tower_Dark: '#8c96a6',
  MAT_Tower_Teal: '#bce3e0',
}

const WORLD_TILED_SURFACE_MATERIALS = new Set([
  'MAT_Asphalt',
  'MAT_Ground_Concrete',
  'MAT_Sidewalk',
  'MAT_Curb',
  'MAT_Barrier',
])

const BUILDING_COLLIDER_PATTERN = /^(BLDG|TOWER)_/i
const ROAD_TRIMESH_COLLIDER_PATTERN = /^(CITY_GROUND|ROAD_|TRACK_ROAD|RAMP_0\d|TRACK_BARRIERS)/i
const SIDEWALK_CURB_MATERIALS = new Set([
  'MAT_Sidewalk',
  'MAT_Curb',
  'MAT_Curb_Red',
  'MAT_Curb_White',
])
const CURB_RAMP_MATERIALS = new Set(['MAT_Curb', 'MAT_Curb_Red', 'MAT_Curb_White'])

type StaticSurfaceKind = 'road' | 'sidewalk' | 'ramp' | 'barrier'

function getColliderSurface(
  col: { parent: () => { userData?: unknown } | null } | null | undefined,
): StaticSurfaceKind | undefined {
  const data = col?.parent()?.userData as { surface?: StaticSurfaceKind } | undefined
  return data?.surface
}

interface BuildingCuboidData {
  key: string
  position: [number, number, number]
  quaternion: [number, number, number, number]
  args: [number, number, number]
}

interface RoadTrimeshData {
  key: string
  vertices: Float32Array
  indices: Uint32Array
  friction: number
  surface: StaticSurfaceKind
}

interface CinematicShot {
  id: string
  label: string
  forward: number
  right: number
  up: number
  fov: number
  rightFrameRatio: number
}

const CINEMATIC_SHOTS: CinematicShot[] = [
  {
    id: 'front-tracking',
    label: 'CAM 01 // FRONT TRACKING',
    forward: 6.8,
    right: 3.1,
    up: 1.5,
    fov: 44,
    rightFrameRatio: 0.22,
  },
  {
    id: 'rear-chase',
    label: 'CAM 02 // REAR DRIFT CHASE',
    forward: -6.4,
    right: 2.7,
    up: 1.65,
    fov: 48,
    rightFrameRatio: 0.22,
  },
  {
    id: 'driver-roll',
    label: 'CAM 03 // DRIVER WINDOW',
    forward: 1.4,
    right: 3.9,
    up: 1.25,
    fov: 40,
    rightFrameRatio: 0.2,
  },
  {
    id: 'heli-sweeper',
    label: 'CAM 04 // AERIAL TRACK',
    forward: 10.5,
    right: 11.5,
    up: 10.5,
    fov: 46,
    rightFrameRatio: 0.2,
  },
  {
    id: 'low-fender',
    label: 'CAM 05 // LOW APEX FENDER',
    forward: 4.5,
    right: -2.4,
    up: 0.95,
    fov: 42,
    rightFrameRatio: 0.21,
  },
]

const SHOT_DURATION_SEC = 5.5
const WORLD_UP = new Vector3(0, 1, 0)

function hash2d(x: number, y: number) {
  const n = Math.sin(x * 127.1 + y * 311.7) * 43758.5453123
  return n - Math.floor(n)
}

function createSurfaceTexture(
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

function applyBoxProjectedUVs(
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
function getVehicleGeometryHulls(rootScene: Object3D): VehicleGeometryHulls {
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

function extractTrimeshFromMesh(mesh: Mesh): { vertices: Float32Array; indices: Uint32Array } | null {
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

function collectAsphaltBorderCells(mesh: Mesh): Set<string> {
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
function buildSidewalkTrimesh(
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

function sampleVehicleGroundSurface(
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
function holdWheelsToRoad(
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

/**
 * Extracts a closed Catmull-Rom centerline loop from the `TRACK_ROAD` asphalt
 * ribbon so the hero car smoothly drives the real racing circuit.
 */
function extractTrackCurve(scene: Object3D): CatmullRomCurve3 {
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
function extractNewMapTrackCurve(scene: Object3D): CatmullRomCurve3 {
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
function extractBlossomTrackCurve(scene: Object3D): CatmullRomCurve3 {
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

function extractStreetPolesFromNode(
  rootObj: Object3D,
  kind: StreetPoleKind,
  radius: number,
): StreetPoleSpawn[] {
  const childMeshes: Mesh[] = []
  rootObj.traverse((c) => {
    if (c instanceof Mesh) childMeshes.push(c)
  })
  if (childMeshes.length === 0) return []

  const bases: Array<{
    x: number
    z: number
    sx: number
    sz: number
    count: number
    minY: number
    maxY: number
  }> = []
  const tmpV = new Vector3()

  // Cluster vertices near the ground (y < 0.85) to locate each distinct pole base
  for (const m of childMeshes) {
    const pos = m.geometry.getAttribute('position')
    if (!pos) continue
    for (let i = 0; i < pos.count; i++) {
      tmpV.fromBufferAttribute(pos, i).applyMatrix4(m.matrixWorld)
      if (tmpV.y < 0.85) {
        let found = bases.find((b) => Math.hypot(b.x - tmpV.x, b.z - tmpV.z) < 1.25)
        if (!found) {
          bases.push({
            x: tmpV.x,
            z: tmpV.z,
            sx: tmpV.x,
            sz: tmpV.z,
            count: 1,
            minY: tmpV.y,
            maxY: tmpV.y,
          })
        } else {
          found.sx += tmpV.x
          found.sz += tmpV.z
          found.count++
          found.x = found.sx / found.count
          found.z = found.sz / found.count
          if (tmpV.y < found.minY) found.minY = tmpV.y
          if (tmpV.y > found.maxY) found.maxY = tmpV.y
        }
      }
    }
  }
  if (bases.length === 0) return []

  type PartBucket = {
    positions: number[]
    normals: number[]
    uvs: number[]
  }
  const buckets: PartBucket[][] = Array.from({ length: bases.length }, () =>
    childMeshes.map(() => ({ positions: [], normals: [], uvs: [] })),
  )

  const va = new Vector3()
  const vb = new Vector3()
  const vc = new Vector3()
  const na = new Vector3()
  const nb = new Vector3()
  const nc = new Vector3()
  const normMatrix = new Matrix3()

  for (let mIdx = 0; mIdx < childMeshes.length; mIdx++) {
    const child = childMeshes[mIdx]
    const pos = child.geometry.getAttribute('position')
    if (!pos) continue
    const norm = child.geometry.getAttribute('normal')
    const uv = child.geometry.getAttribute('uv')
    const idxAttr = child.geometry.getIndex()
    normMatrix.getNormalMatrix(child.matrixWorld)

    const triCount = idxAttr ? Math.floor(idxAttr.count / 3) : Math.floor(pos.count / 3)
    for (let t = 0; t < triCount; t++) {
      const ia = idxAttr ? idxAttr.getX(t * 3) : t * 3
      const ib = idxAttr ? idxAttr.getX(t * 3 + 1) : t * 3 + 1
      const ic = idxAttr ? idxAttr.getX(t * 3 + 2) : t * 3 + 2

      va.fromBufferAttribute(pos, ia).applyMatrix4(child.matrixWorld)
      vb.fromBufferAttribute(pos, ib).applyMatrix4(child.matrixWorld)
      vc.fromBufferAttribute(pos, ic).applyMatrix4(child.matrixWorld)

      const cx = (va.x + vb.x + vc.x) / 3
      const cz = (va.z + vb.z + vc.z) / 3

      let bestIdx = 0
      let bestDistSq = Infinity
      for (let b = 0; b < bases.length; b++) {
        const dx = cx - bases[b].x
        const dz = cz - bases[b].z
        const dSq = dx * dx + dz * dz
        if (dSq < bestDistSq) {
          bestDistSq = dSq
          bestIdx = b
        }
      }

      const base = bases[bestIdx]
      const baseY = base.minY
      base.maxY = Math.max(base.maxY, va.y, vb.y, vc.y)

      const target = buckets[bestIdx][mIdx]
      target.positions.push(
        va.x - base.x,
        va.y - baseY,
        va.z - base.z,
        vb.x - base.x,
        vb.y - baseY,
        vb.z - base.z,
        vc.x - base.x,
        vc.y - baseY,
        vc.z - base.z,
      )

      if (norm) {
        na.fromBufferAttribute(norm, ia).applyMatrix3(normMatrix).normalize()
        nb.fromBufferAttribute(norm, ib).applyMatrix3(normMatrix).normalize()
        nc.fromBufferAttribute(norm, ic).applyMatrix3(normMatrix).normalize()
        target.normals.push(na.x, na.y, na.z, nb.x, nb.y, nb.z, nc.x, nc.y, nc.z)
      }

      if (uv) {
        target.uvs.push(
          uv.getX(ia),
          uv.getY(ia),
          uv.getX(ib),
          uv.getY(ib),
          uv.getX(ic),
          uv.getY(ic),
        )
      }
    }
  }

  rootObj.visible = false

  return bases.map((base, bIdx) => {
    const parts: StreetPolePart[] = []
    for (let mIdx = 0; mIdx < childMeshes.length; mIdx++) {
      const bucket = buckets[bIdx][mIdx]
      if (bucket.positions.length < 9) continue

      const geo = new BufferGeometry()
      const posArr = new Float32Array(bucket.positions)
      geo.setAttribute('position', new BufferAttribute(posArr, 3))
      if (bucket.normals.length === posArr.length) {
        geo.setAttribute('normal', new BufferAttribute(new Float32Array(bucket.normals), 3))
      } else {
        geo.computeVertexNormals()
      }
      if (bucket.uvs.length > 0) {
        geo.setAttribute('uv', new BufferAttribute(new Float32Array(bucket.uvs), 2))
      }

      const mat = childMeshes[mIdx].material
      const isLampGlow = Array.isArray(mat)
        ? mat.some((m) => m.name === 'MAT_LampGlow')
        : (mat as Material)?.name === 'MAT_LampGlow'

      parts.push({
        key: `${rootObj.name}-${bIdx}-part-${mIdx}`,
        geometry: geo,
        origPositions: posArr.slice(),
        material: mat,
        isLampGlow,
      })
    }

    return {
      key: `pole-${rootObj.name}-${bIdx}`,
      kind,
      basePosition: [base.x, base.minY, base.z],
      height: Math.max(2.2, base.maxY - base.minY),
      radius,
      parts,
    }
  })
}

interface ClassicMapProps {
  track: TrackConfig
  onCurveReady: (curve: CatmullRomCurve3) => void
  onRoadSignsReady: (context: RoadSignPlacementContext) => void
  onPolesReady: (poles: StreetPoleSpawn[]) => void
  onBoostPadsReady: (pads: BoostPadConfig[]) => void
}

const ClassicMap = memo(function ClassicMap({
  track,
  onCurveReady,
  onRoadSignsReady,
  onPolesReady,
  onBoostPadsReady,
}: ClassicMapProps) {
  const { scene } = useGLTF(track.modelUrl)

  const surfaceTextures = useMemo(
    () => ({
      MAT_Asphalt: createSurfaceTexture('asphalt'),
      MAT_Ground_Concrete: createSurfaceTexture('ground'),
      MAT_Sidewalk: createSurfaceTexture('sidewalk'),
      MAT_Curb: createSurfaceTexture('curb'),
      MAT_Barrier: createSurfaceTexture('barrier'),
      MAT_Hazard: createSurfaceTexture('hazard'),
    }),
    [],
  )

  useEffect(() => {
    Object.values(surfaceTextures).forEach((tex) => {
      tex.needsUpdate = true
    })
    return () => {
      Object.values(surfaceTextures).forEach((tex) => tex.dispose())
    }
  }, [surfaceTextures])

  const { buildingCuboids, roadTrimeshes, trackCurve, streetPoles } = useMemo(() => {
    const fixedMaterials = new Set<MeshStandardMaterial>()
    const cuboids: BuildingCuboidData[] = []
    const trimeshes: RoadTrimeshData[] = []
    const poleSpawns: StreetPoleSpawn[] = []

    const isLibraryTemplate = (node: Object3D): boolean => {
      let cur: Object3D | null = node
      while (cur) {
        if (/^LIB_/i.test(cur.name)) return true
        cur = cur.parent
      }
      return false
    }

    scene.traverse((obj) => {
      if (track.isBlossomCircuit) {
        if (!(obj instanceof Mesh)) return
        const selfName = obj.name || ''
        const parentName = obj.parent?.name || ''
        const isFoliageOrGround =
          /^(Grass_Tuft|Hair_Tuft|Lite_Blossoms|Sakura_Blossoms|Road|Main_Plane|Center_Line|Edge_Lines|Lane_Dashes)/i.test(
            selfName,
          ) ||
          /^(Grass_Field|Hair_Field|sakura|Sakura_Blossoms|Road|Main_Plane|Center_Line|Edge_Lines|Lane_Dashes)/i.test(
            parentName,
          )
        obj.castShadow = !isFoliageOrGround
        obj.receiveShadow = true
        // The model's painted lines hover up to 7 cm over its 0-3 cm asphalt, so tyres cut
        // through them. Lay them just above the highest part of the road.
        if (selfName === 'Center_Line' || selfName === 'Lane_Dashes') obj.position.y = -0.036
        else if (selfName === 'Edge_Lines') obj.position.y = -0.026
        const mats = Array.isArray(obj.material) ? obj.material : [obj.material]
        for (const mat of mats) {
          if (!(mat instanceof MeshStandardMaterial) || fixedMaterials.has(mat)) continue
          fixedMaterials.add(mat)
          if (mat.name === 'RT_Yellow' || mat.name === 'RT_White') {
            mat.polygonOffset = true
            mat.polygonOffsetFactor = -2
            mat.polygonOffsetUnits = -2
          }
          if (mat.map) {
            mat.map.colorSpace = SRGBColorSpace
            mat.map.anisotropy = 8
            mat.map.needsUpdate = true
          }
          mat.needsUpdate = true
        }
        return
      }

      if (track.isTunnelCircuit) {
        const selfName = obj.name || ''
        const parentName = obj.parent?.name || ''
        if (
          /^COL_/i.test(selfName) ||
          /^COL_/i.test(parentName) ||
          selfName === 'ROAD_GENERATOR' ||
          parentName === 'ROAD_GENERATOR'
        ) {
          obj.visible = false
          return
        }
        if (!(obj instanceof Mesh)) return
        obj.castShadow = !/^TUN_/.test(selfName) && !/^ROAD_EXPORT/i.test(selfName) && !/^GROUND_PLANE/i.test(selfName)
        obj.receiveShadow = true
        const mats = Array.isArray(obj.material) ? obj.material : [obj.material]
        for (const mat of mats) {
          if (!(mat instanceof MeshStandardMaterial) || fixedMaterials.has(mat)) continue
          fixedMaterials.add(mat)
          if (
            mat.name === 'M_TRACK_MARKING_WHITE' ||
            mat.name === 'M_TRACK_BARRIER' ||
            mat.name === 'M_DECAL_TIRE_MARKS' ||
            mat.name === 'M_DECAL_DRAIN_GRATE' ||
            mat.name === 'M_DECAL_HAZARD'
          ) {
            mat.polygonOffset = true
            mat.polygonOffsetFactor = -2
            mat.polygonOffsetUnits = -2
          } else if (/^MAT_T0\d_INT_BAKED$/i.test(mat.name)) {
            // Push tunnel interior wall slightly back in depth so coplanar M_TRACK_BARRIER faces never z-fight
            mat.polygonOffset = true
            mat.polygonOffsetFactor = 2
            mat.polygonOffsetUnits = 2
          }
          if (mat.map) {
            mat.map.colorSpace = SRGBColorSpace
            mat.map.anisotropy = 8
            mat.map.needsUpdate = true
          }
          mat.needsUpdate = true
        }
        return
      }

      if (/^LIB_/i.test(obj.name)) {
        obj.visible = false
        return
      }
      if (!(obj instanceof Mesh) || isLibraryTemplate(obj)) return

      obj.castShadow = true
      obj.receiveShadow = true

      if (obj.name === 'ROAD_MAIN_H01' || obj.name === 'ROAD_MAIN_H02') {
        obj.position.y = Math.max(obj.position.y, 0.025)
      } else if (obj.name === 'TRACK_MARKINGS') {
        obj.position.y = Math.max(obj.position.y, 0.004)
      }

      const mats = Array.isArray(obj.material) ? obj.material : [obj.material]
      const usesWorldSurface = mats.some(
        (m) => m instanceof MeshStandardMaterial && WORLD_TILED_SURFACE_MATERIALS.has(m.name),
      )

      if (usesWorldSurface) {
        applyBoxProjectedUVs(obj, { scale: 0.25, alignToBounds: false, overwrite: true })
      } else {
        applyBoxProjectedUVs(obj, { scale: 1, alignToBounds: true, overwrite: false })
      }

      for (const mat of mats) {
        if (!(mat instanceof MeshStandardMaterial) || fixedMaterials.has(mat)) continue
        fixedMaterials.add(mat)

        const proceduralMap = surfaceTextures[mat.name as keyof typeof surfaceTextures]
        if (proceduralMap) {
          mat.map = proceduralMap
          mat.color.set('#ffffff')
        }

        if (mat.map) {
          mat.map.channel = 0
          mat.map.wrapS = RepeatWrapping
          mat.map.wrapT = RepeatWrapping
          mat.map.anisotropy = 8
          mat.map.needsUpdate = true
        }

        const tint = BUILDING_TINTS[mat.name]
        if (tint) {
          mat.color.set(tint)
        }

        if (mat.name === 'MAT_Marking_White' || mat.name === 'MAT_Marking_Black') {
          mat.polygonOffset = true
          mat.polygonOffsetFactor = -2
          mat.polygonOffsetUnits = -2
        }

        mat.needsUpdate = true
      }
    })

    scene.updateMatrixWorld(true)

    const invParentMatrix = new Matrix4()
    const relMatrix = new Matrix4()
    const tempBox = new Box3()
    const localBox = new Box3()
    const localSize = new Vector3()
    const localCenter = new Vector3()
    const worldCenter = new Vector3()
    const worldQuat = new Quaternion()
    const worldScale = new Vector3()
    const processedBuildingIds = new Set<number>()

    scene.traverse((obj) => {
      if (track.isBlossomCircuit) {
        if (/^(Road|Main_Plane)$/i.test(obj.name)) {
          obj.traverse((child) => {
            if (!(child instanceof Mesh)) return
            const extracted = extractTrimeshFromMesh(child)
            if (!extracted) return
            trimeshes.push({
              key: `blossom-road-${obj.name}-${child.id}`,
              vertices: extracted.vertices,
              indices: extracted.indices,
              friction: 1.0,
              surface: 'road',
            })
          })
        } else if (/^Wooden_Fence$/i.test(obj.name)) {
          obj.traverse((child) => {
            if (!(child instanceof Mesh)) return
            const extracted = extractTrimeshFromMesh(child)
            if (!extracted) return
            trimeshes.push({
              key: `blossom-fence-${child.id}`,
              vertices: extracted.vertices,
              indices: extracted.indices,
              friction: 0.05,
              surface: 'barrier',
            })
          })
        } else if (
          /^(castle-turret|five-story-pagoda|public-bathhouse|shinto-shrine|temple-gate)(\.\d+)?$/i.test(
            obj.name,
          ) &&
          !processedBuildingIds.has(obj.id)
        ) {
          processedBuildingIds.add(obj.id)
          localBox.makeEmpty()
          invParentMatrix.copy(obj.matrixWorld).invert()
          obj.traverse((child) => {
            if (!(child instanceof Mesh)) return
            if (!child.geometry.boundingBox) child.geometry.computeBoundingBox()
            if (!child.geometry.boundingBox) return
            relMatrix.multiplyMatrices(invParentMatrix, child.matrixWorld)
            tempBox.copy(child.geometry.boundingBox).applyMatrix4(relMatrix)
            localBox.union(tempBox)
          })
          if (!localBox.isEmpty()) {
            localBox.getSize(localSize)
            localBox.getCenter(localCenter)
            worldCenter.copy(localCenter).applyMatrix4(obj.matrixWorld)
            obj.getWorldQuaternion(worldQuat)
            obj.getWorldScale(worldScale)
            const halfW = (localSize.x * Math.abs(worldScale.x)) / 2
            const halfH = (localSize.y * Math.abs(worldScale.y)) / 2
            const halfD = (localSize.z * Math.abs(worldScale.z)) / 2
            if (halfW > 0.01 && halfH > 0.01 && halfD > 0.01) {
              cuboids.push({
                key: `blossom-bldg-${obj.name}-${obj.id}`,
                position: [worldCenter.x, worldCenter.y, worldCenter.z],
                quaternion: [worldQuat.x, worldQuat.y, worldQuat.z, worldQuat.w],
                args: [halfW, halfH, halfD],
              })
            }
          }
        }
        return
      }

      if (track.isTunnelCircuit) {
        if (/^(ROAD_EXPORT|GROUND_PLANE)$/i.test(obj.name)) {
          obj.traverse((child) => {
            if (!(child instanceof Mesh)) return
            const extracted = extractTrimeshFromMesh(child)
            if (!extracted) return
            trimeshes.push({
              key: `new-road-${obj.name}-${child.id}`,
              vertices: extracted.vertices,
              indices: extracted.indices,
              friction: 1.0,
              surface: 'road',
            })
          })
        } else if (/^TRACK_SIDEWALKS$/i.test(obj.name)) {
          obj.traverse((child) => {
            if (!(child instanceof Mesh)) return
            const extracted = extractTrimeshFromMesh(child)
            if (!extracted) return
            trimeshes.push({
              key: `new-sidewalk-${child.id}`,
              vertices: extracted.vertices,
              indices: extracted.indices,
              friction: 0,
              surface: 'sidewalk',
            })
          })
        } else if (/^T0\d_SHELL$/i.test(obj.name)) {
          obj.traverse((child) => {
            if (!(child instanceof Mesh) || /^TUN_/.test(child.name)) return
            const extracted = extractTrimeshFromMesh(child)
            if (!extracted) return
            trimeshes.push({
              key: `new-tunnel-wall-${obj.name}-${child.id}`,
              vertices: extracted.vertices,
              indices: extracted.indices,
              friction: 0.05,
              surface: 'barrier',
            })
          })
        } else if (/^TRACK_BARRIERS$/i.test(obj.name)) {
          const chunks: Array<{ vertices: Float32Array; indices: Uint32Array }> = []
          let totalVertFloats = 0
          let totalIdx = 0
          obj.traverse((child) => {
            if (!(child instanceof Mesh)) return
            const extracted = extractTrimeshFromMesh(child)
            if (!extracted) return
            chunks.push(extracted)
            totalVertFloats += extracted.vertices.length
            totalIdx += extracted.indices.length
          })
          if (chunks.length > 0) {
            const mergedVerts = new Float32Array(totalVertFloats)
            const mergedIndices = new Uint32Array(totalIdx)
            let vFloatOffset = 0
            let iOffset = 0
            for (const c of chunks) {
              const vBase = vFloatOffset / 3
              mergedVerts.set(c.vertices, vFloatOffset)
              for (let k = 0; k < c.indices.length; k++) {
                mergedIndices[iOffset + k] = c.indices[k] + vBase
              }
              vFloatOffset += c.vertices.length
              iOffset += c.indices.length
            }
            trimeshes.push({
              key: 'new-track-barriers-merged',
              vertices: mergedVerts,
              indices: mergedIndices,
              friction: 0.05,
              surface: 'barrier',
            })
          }
        }
        return
      }

      if (isLibraryTemplate(obj)) return
      if (BUILDING_COLLIDER_PATTERN.test(obj.name) && !processedBuildingIds.has(obj.id)) {
        processedBuildingIds.add(obj.id)
        localBox.makeEmpty()
        invParentMatrix.copy(obj.matrixWorld).invert()

        obj.traverse((child) => {
          if (!(child instanceof Mesh)) return
          if (!child.geometry.boundingBox) {
            child.geometry.computeBoundingBox()
          }
          if (!child.geometry.boundingBox) return

          relMatrix.multiplyMatrices(invParentMatrix, child.matrixWorld)
          tempBox.copy(child.geometry.boundingBox).applyMatrix4(relMatrix)
          localBox.union(tempBox)
        })

        if (!localBox.isEmpty()) {
          localBox.getSize(localSize)
          localBox.getCenter(localCenter)
          worldCenter.copy(localCenter).applyMatrix4(obj.matrixWorld)
          obj.getWorldQuaternion(worldQuat)
          obj.getWorldScale(worldScale)

          const halfW = (localSize.x * Math.abs(worldScale.x)) / 2
          const halfH = (localSize.y * Math.abs(worldScale.y)) / 2
          const halfD = (localSize.z * Math.abs(worldScale.z)) / 2

          if (halfW > 0.01 && halfH > 0.01 && halfD > 0.01) {
            cuboids.push({
              key: `bldg-${obj.name}-${obj.id}`,
              position: [worldCenter.x, worldCenter.y, worldCenter.z],
              quaternion: [worldQuat.x, worldQuat.y, worldQuat.z, worldQuat.w],
              args: [halfW, halfH, halfD],
            })
          }
        }
        return
      }

      if (ROAD_TRIMESH_COLLIDER_PATTERN.test(obj.name)) {
        const isRamp = /^RAMP_0\d/i.test(obj.name)
        const isBarrier = /^TRACK_BARRIERS/i.test(obj.name)
        const isTrackRoad = obj.name === 'TRACK_ROAD'

        let asphaltBorderCells = new Set<string>()
        if (isTrackRoad) {
          obj.traverse((child) => {
            if (!(child instanceof Mesh)) return
            const mats = Array.isArray(child.material) ? child.material : [child.material]
            if (mats.some((m) => m instanceof MeshStandardMaterial && m.name === 'MAT_Asphalt')) {
              asphaltBorderCells = collectAsphaltBorderCells(child)
            }
          })
        }

        obj.traverse((child) => {
          if (!(child instanceof Mesh)) return
          const mats = Array.isArray(child.material) ? child.material : [child.material]
          const isSidewalkMesh = mats.some(
            (m) => m instanceof MeshStandardMaterial && SIDEWALK_CURB_MATERIALS.has(m.name),
          )
          const isCurbRamp = mats.some(
            (m) => m instanceof MeshStandardMaterial && CURB_RAMP_MATERIALS.has(m.name),
          )

          const extracted = isSidewalkMesh
            ? buildSidewalkTrimesh(child, asphaltBorderCells, isCurbRamp)
            : extractTrimeshFromMesh(child)
          if (!extracted) return

          const surface: StaticSurfaceKind = isRamp
            ? 'ramp'
            : isBarrier
              ? 'barrier'
              : isSidewalkMesh
                ? 'sidewalk'
                : 'road'

          trimeshes.push({
            key: `road-${obj.name}-${child.id}`,
            vertices: extracted.vertices,
            indices: extracted.indices,
            friction: isRamp || isSidewalkMesh ? 0 : isBarrier ? 0.05 : 1.0,
            surface,
          })
        })
        return
      }

      if (/^PROP_(Cone|Barrel)_/i.test(obj.name) || obj.name === 'CHEVRON_SIGNS') {
        // Hide fake cone/barrel obstacles & boxy placeholder chevrons; replaced by TrackRoadSigns GLBs
        obj.visible = false
        return
      }

      if (obj.name === 'LAMPPOSTS') {
        poleSpawns.push(...extractStreetPolesFromNode(obj, 'lamp', 0.28))
      } else if (obj.name === 'RAMP_WARNING_SIGNS') {
        poleSpawns.push(...extractStreetPolesFromNode(obj, 'ramp-sign', 0.26))
      } else if (obj.name === 'TRAFFIC_SIGNALS') {
        poleSpawns.push(...extractStreetPolesFromNode(obj, 'signal', 0.34))
      }
    })

    return {
      buildingCuboids: cuboids,
      roadTrimeshes: trimeshes,
      trackCurve: track.isTunnelCircuit
        ? extractNewMapTrackCurve(scene)
        : track.isBlossomCircuit
          ? extractBlossomTrackCurve(scene)
          : extractTrackCurve(scene),
      streetPoles: poleSpawns,
    }
  }, [scene, surfaceTextures, track.isTunnelCircuit, track.isBlossomCircuit])

  useEffect(() => {
    onCurveReady(trackCurve)
    onPolesReady(streetPoles)

    // Sync static minimap terrain geometry (road loop/sprint, buildings, stunt ramps, start line)
    liveHudTelemetry.trackPoints = trackCurve.getSpacedPoints(220).map((p) => ({ x: p.x, z: p.z }))
    liveHudTelemetry.trackClosed = !track.isPointToPoint
    const slPos = trackCurve.getPointAt(track.startLineT)
    const slTan = trackCurve.getTangentAt(track.startLineT).normalize()
    liveHudTelemetry.startLine = { x: slPos.x, z: slPos.z, tx: slTan.x, tz: slTan.z }

    const bQuat = new Quaternion()
    const bEuler = new Euler(0, 0, 0, 'YXZ')
    liveHudTelemetry.buildings = buildingCuboids.map((b) => {
      bQuat.set(b.quaternion[0], b.quaternion[1], b.quaternion[2], b.quaternion[3])
      bEuler.setFromQuaternion(bQuat, 'YXZ')
      return {
        x: b.position[0],
        z: b.position[2],
        w: b.args[0] * 2,
        d: b.args[2] * 2,
        yaw: bEuler.y,
      }
    })

    const rampCoords: Array<{ x: number; z: number }> = []
    for (const tm of roadTrimeshes) {
      if (tm.surface !== 'ramp') continue
      let minX = Infinity
      let maxX = -Infinity
      let minZ = Infinity
      let maxZ = -Infinity
      for (let i = 0; i < tm.vertices.length; i += 3) {
        const vx = tm.vertices[i]
        const vz = tm.vertices[i + 2]
        if (vx < minX) minX = vx
        if (vx > maxX) maxX = vx
        if (vz < minZ) minZ = vz
        if (vz > maxZ) maxZ = vz
      }
      if (Number.isFinite(minX)) {
        rampCoords.push({ x: (minX + maxX) * 0.5, z: (minZ + maxZ) * 0.5 })
      }
    }
    liveHudTelemetry.ramps = rampCoords

    // Each track model has its asphalt at a different height
    const padY = track.isBlossomCircuit ? 0.028 : track.isTunnelCircuit ? 0.06 : 0.108
    const boostPads = generateTrackBoostPads(trackCurve, rampCoords, padY)
    liveHudTelemetry.boostPads = boostPads.map((p) => ({ x: p.position[0], z: p.position[2] }))
    onBoostPadsReady(boostPads)

    onRoadSignsReady({
      curve: trackCurve,
      rampCenters: rampCoords,
      existingPoles: streetPoles.map((p) => ({ x: p.basePosition[0], z: p.basePosition[2] })),
      buildings: buildRoadSignBuildings(buildingCuboids),
    })
  }, [
    trackCurve,
    track.startLineT,
    buildingCuboids,
    roadTrimeshes,
    streetPoles,
    onCurveReady,
    onRoadSignsReady,
    onPolesReady,
    onBoostPadsReady,
  ])

  const { roadMeshes, sidewalkMeshes, rampMeshes, barrierMeshes } = useMemo(() => {
    const road: RoadTrimeshData[] = []
    const sidewalk: RoadTrimeshData[] = []
    const ramp: RoadTrimeshData[] = []
    const barrier: RoadTrimeshData[] = []
    for (const tm of roadTrimeshes) {
      if (tm.surface === 'ramp') ramp.push(tm)
      else if (tm.surface === 'sidewalk') sidewalk.push(tm)
      else if (tm.surface === 'barrier') barrier.push(tm)
      else road.push(tm)
    }
    return { roadMeshes: road, sidewalkMeshes: sidewalk, rampMeshes: ramp, barrierMeshes: barrier }
  }, [roadTrimeshes])

  return (
    <>
      <primitive object={scene} />
      {track.isBlossomCircuit && trackCurve && (
        <SakuraPetalsEffect curve={trackCurve} />
      )}
      <RigidBody
        type="fixed"
        colliders={false}
        restitution={0}
        userData={{ surface: 'road' }}
      >
        {roadMeshes.map((trimesh) => (
          <TrimeshCollider
            key={trimesh.key}
            args={[trimesh.vertices, trimesh.indices]}
            friction={trimesh.friction}
          />
        ))}
      </RigidBody>
      <RigidBody
        type="fixed"
        colliders={false}
        restitution={0}
        friction={0}
        frictionCombineRule={CoefficientCombineRule.Min}
        userData={{ surface: 'sidewalk' }}
      >
        {sidewalkMeshes.map((trimesh) => (
          <TrimeshCollider
            key={trimesh.key}
            args={[trimesh.vertices, trimesh.indices]}
            friction={0}
          />
        ))}
      </RigidBody>
      <RigidBody
        type="fixed"
        colliders={false}
        restitution={0}
        userData={{ surface: 'ramp' }}
      >
        {rampMeshes.map((trimesh) => (
          <TrimeshCollider
            key={trimesh.key}
            args={[trimesh.vertices, trimesh.indices]}
            friction={trimesh.friction}
          />
        ))}
      </RigidBody>
      <RigidBody
        type="fixed"
        colliders={false}
        restitution={0.08}
        friction={0.05}
        frictionCombineRule={CoefficientCombineRule.Min}
        userData={{ surface: 'barrier' }}
      >
        {buildingCuboids.map((cuboid) => (
          <CuboidCollider
            key={cuboid.key}
            args={cuboid.args}
            position={cuboid.position}
            quaternion={cuboid.quaternion}
          />
        ))}
        {barrierMeshes.map((trimesh) => (
          <TrimeshCollider
            key={trimesh.key}
            args={[trimesh.vertices, trimesh.indices]}
            friction={trimesh.friction}
          />
        ))}
      </RigidBody>
    </>
  )
})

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
function SeatedDriver({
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
        obj.castShadow = true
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

  useFrame(() => {
    const steer = steerAngleRef.current
    const { Head, Spine2, LeftArm, RightArm } = bonesRef.current

    if (Head) Head.rotation.y = steer * 0.4
    if (Spine2) Spine2.rotation.y = steer * 0.16
    if (LeftArm) LeftArm.rotation.x = -0.12 - steer * 0.32
    if (RightArm) RightArm.rotation.x = -0.12 + steer * 0.32
  })

  return <primitive object={driverScene} position={seatPosition} scale={seatScale} />
}

interface CarExplosionState {
  x: number
  y: number
  z: number
  seq: number
}

let cachedBlastPlumeTex: CanvasTexture | null = null

function getBlastPlumeTexture(): CanvasTexture {
  if (cachedBlastPlumeTex) return cachedBlastPlumeTex
  const canvas = document.createElement('canvas')
  canvas.width = 128
  canvas.height = 128
  const ctx = canvas.getContext('2d')
  if (ctx) {
    ctx.clearRect(0, 0, 128, 128)
    // Overlapping organic radial lobes so fire & smoke look wispy, never spherical
    const puffs = [
      [64, 64, 56, 0.92],
      [48, 52, 38, 0.72],
      [82, 56, 36, 0.72],
      [56, 80, 38, 0.68],
      [76, 78, 34, 0.65],
      [64, 42, 32, 0.6],
    ]
    for (const [cx, cy, r, alpha] of puffs) {
      const g = ctx.createRadialGradient(cx, cy, 2, cx, cy, r)
      g.addColorStop(0, `rgba(255, 255, 255, ${alpha})`)
      g.addColorStop(0.42, `rgba(255, 255, 255, ${alpha * 0.55})`)
      g.addColorStop(1, 'rgba(255, 255, 255, 0)')
      ctx.fillStyle = g
      ctx.beginPath()
      ctx.arc(cx, cy, r, 0, Math.PI * 2)
      ctx.fill()
    }
  }
  const tex = new CanvasTexture(canvas)
  tex.colorSpace = SRGBColorSpace
  tex.needsUpdate = true
  cachedBlastPlumeTex = tex
  return tex
}

function CarExplosionEffect({
  explosionRef,
  playerPosRef,
  slowMoRef,
}: {
  explosionRef: React.RefObject<CarExplosionState>
  playerPosRef: React.RefObject<{ x: number; y: number; z: number }>
  slowMoRef: React.RefObject<boolean>
}) {
  const groupRef = useRef<Group>(null)
  const flashRef = useRef<Sprite>(null)
  const ringRef = useRef<Mesh>(null)
  const scorchRef = useRef<Mesh>(null)
  const fireRefs = useRef<Array<Sprite | null>>([])
  const smokeRefs = useRef<Array<Sprite | null>>([])
  const wreckFlameRefs = useRef<Array<Sprite | null>>([])
  const sparkRefs = useRef<Array<Mesh | null>>([])
  const debrisRefs = useRef<Array<Mesh | null>>([])
  const activeSeqRef = useRef(0)
  const ageRef = useRef(99)

  const plumeTex = useMemo(() => getBlastPlumeTexture(), [])
  const cYellow = useMemo(() => new Color('#fef08a'), [])
  const cOrange = useMemo(() => new Color('#f97316'), [])
  const cRed = useMemo(() => new Color('#b91c1c'), [])
  const cSoot = useMemo(() => new Color('#18181b'), [])
  const cTmp = useMemo(() => new Color(), [])

  const particles = useMemo(() => {
    const fire = Array.from({ length: 10 }, (_, i) => {
      const angle = (i / 10) * Math.PI * 2 + (i % 3) * 0.25
      const speed = 1.2 + (i % 4) * 0.85
      return {
        vx: Math.cos(angle) * speed,
        vy: 1.9 + (i % 4) * 1.15,
        vz: Math.sin(angle) * speed,
        delay: (i % 3) * 0.045,
        baseScale: 2.2 + (i % 3) * 0.75,
        rotSpeed: (i % 2 === 0 ? 1 : -1) * (0.8 + (i % 3) * 0.4),
      }
    })
    const smoke = Array.from({ length: 12 }, (_, i) => {
      const angle = (i / 12) * Math.PI * 2 + 0.35
      const speed = 0.55 + (i % 3) * 0.45
      return {
        vx: Math.cos(angle) * speed + 0.35, // slight wind drift
        vy: 2.5 + (i % 4) * 0.65,
        vz: Math.sin(angle) * speed,
        delay: 0.06 + i * 0.07,
        baseScale: 2.6 + (i % 4) * 0.8,
        rotSpeed: (i % 2 === 0 ? 1 : -1) * (0.45 + (i % 3) * 0.2),
      }
    })
    const sparks = Array.from({ length: 14 }, (_, i) => {
      const angle = (i / 14) * Math.PI * 2 + (i % 3) * 0.18
      const hSpeed = 6.5 + (i % 5) * 2.4
      return {
        vx: Math.cos(angle) * hSpeed,
        vy: 4.5 + (i % 4) * 2.1,
        vz: Math.sin(angle) * hSpeed,
      }
    })
    const debris = Array.from({ length: 8 }, (_, i) => {
      const angle = (i / 8) * Math.PI * 2 + 0.25
      const hSpeed = 3.8 + (i % 4) * 1.6
      return {
        vx: Math.cos(angle) * hSpeed,
        vy: 5.2 + (i % 3) * 1.7,
        vz: Math.sin(angle) * hSpeed,
        rx: ((i % 4) - 1.5) * 4.2,
        ry: ((i % 3) - 1) * 4.8,
        scale: 0.14 + (i % 2) * 0.06,
      }
    })
    return { fire, smoke, sparks, debris }
  }, [])

  useFrame((_, rawDelta) => {
    const dt = Math.min(rawDelta, 0.05)
    const state = explosionRef.current
    const grp = groupRef.current
    if (!grp) return

    if (state.seq !== activeSeqRef.current) {
      activeSeqRef.current = state.seq
      ageRef.current = 0
      grp.visible = true
    }

    if (ageRef.current > 4.5) {
      grp.visible = false
      return
    }

    const p = playerPosRef.current
    grp.position.set(p.x, p.y + 0.35, p.z)

    const timeScale = slowMoRef.current && ageRef.current < 1.25 ? 0.32 : 1
    ageRef.current += dt * timeScale
    const t = ageRef.current

    // Initial intense detonation flash
    if (flashRef.current) {
      const ft = Math.min(1, t / 0.26)
      flashRef.current.visible = t < 0.28
      const s = 2.4 + ft * 6.5
      flashRef.current.scale.set(s, s, 1)
      ;(flashRef.current.material as SpriteMaterial).opacity = Math.max(0, 1 - ft)
    }

    // Asphalt shockwave & scorch mark
    if (ringRef.current) {
      const rt = Math.min(1, t / 0.58)
      ringRef.current.visible = t < 0.62
      ringRef.current.scale.setScalar(0.8 + rt * 10.5)
      ;(ringRef.current.material as Material).opacity = Math.max(0, 0.65 * (1 - rt))
    }
    if (scorchRef.current) {
      const st = Math.min(1, t / 0.35)
      scorchRef.current.scale.setScalar(1.2 + st * 2.6)
      ;(scorchRef.current.material as Material).opacity = Math.min(0.62, st * 0.62)
    }

    // Turbulent fireball plumes shifting yellow -> orange -> crimson -> soot
    for (let i = 0; i < particles.fire.length; i++) {
      const sp = fireRefs.current[i]
      if (!sp) continue
      const f = particles.fire[i]
      const ft = Math.max(0, t - f.delay)
      const norm = Math.min(1, ft / 1.05)
      sp.visible = ft > 0 && ft < 1.12
      const drag = 1 - norm * 0.5
      sp.position.set(f.vx * ft * drag, f.vy * ft * drag, f.vz * ft * drag)
      const s = (0.7 + Math.sin(norm * Math.PI * 0.72) * f.baseScale) * 1.15
      sp.scale.set(s, s, 1)
      const mat = sp.material as SpriteMaterial
      mat.rotation = f.rotSpeed * ft
      if (norm < 0.28) {
        cTmp.lerpColors(cYellow, cOrange, norm / 0.28)
      } else if (norm < 0.65) {
        cTmp.lerpColors(cOrange, cRed, (norm - 0.28) / 0.37)
      } else {
        cTmp.lerpColors(cRed, cSoot, (norm - 0.65) / 0.35)
      }
      mat.color.copy(cTmp)
      mat.opacity = Math.max(0, 0.92 * (1 - norm))
    }

    // Billowing dark smoke column
    for (let i = 0; i < particles.smoke.length; i++) {
      const sp = smokeRefs.current[i]
      if (!sp) continue
      const sCfg = particles.smoke[i]
      const st = Math.max(0, t - sCfg.delay)
      const norm = Math.min(1, st / 3.4)
      sp.visible = st > 0 && st < 3.6
      sp.position.set(sCfg.vx * st * 0.75, 0.4 + sCfg.vy * st * 0.85, sCfg.vz * st * 0.75)
      const sc = 1.1 + norm * sCfg.baseScale
      sp.scale.set(sc, sc, 1)
      const mat = sp.material as SpriteMaterial
      mat.rotation = sCfg.rotSpeed * st
      mat.opacity = Math.max(0, 0.66 * Math.sin(Math.min(1, norm * 3.5) * (Math.PI * 0.5)) * (1 - norm))
    }

    // Persistent flickering wreck engine fire
    for (let i = 0; i < 3; i++) {
      const wf = wreckFlameRefs.current[i]
      if (!wf) continue
      wf.visible = t > 0.25 && t < 4.4
      const phase = (t * 2.1 + i * 0.33) % 1
      wf.position.set((i - 1) * 0.45, 0.25 + phase * 1.15, (i === 1 ? 0.3 : -0.2))
      const sc = 1.05 + Math.sin(phase * Math.PI) * 0.75
      wf.scale.set(sc, sc * 1.25, 1)
      const mat = wf.material as SpriteMaterial
      mat.rotation = t * (i % 2 === 0 ? 1.2 : -1.2)
      mat.opacity = Math.max(0, 0.75 * (1 - phase) * Math.min(1, (4.4 - t) * 1.2))
    }

    // Velocity-aligned glowing spark streaks
    for (let i = 0; i < particles.sparks.length; i++) {
      const m = sparkRefs.current[i]
      if (!m) continue
      const sk = particles.sparks[i]
      m.visible = t < 0.85
      const g = 16
      const vx = sk.vx * Math.exp(-1.1 * t)
      const vy = sk.vy - g * t
      const vz = sk.vz * Math.exp(-1.1 * t)
      let y = 0.3 + sk.vy * t - 0.5 * g * t * t
      if (y < -0.2) y = -0.2 + Math.abs(y + 0.2) * 0.3
      m.position.set(sk.vx * t * 0.85, y, sk.vz * t * 0.85)
      m.lookAt(m.position.x + vx, m.position.y + vy, m.position.z + vz)
      m.scale.set(0.04, 0.04, Math.max(0.12, Math.hypot(vx, vy, vz) * 0.055))
    }

    // Dark charred metal debris fragments
    for (let i = 0; i < particles.debris.length; i++) {
      const m = debrisRefs.current[i]
      if (!m) continue
      const d = particles.debris[i]
      m.visible = t < 2.0
      const g = 14.5
      let y = 0.3 + d.vy * t - 0.5 * g * t * t
      if (y < -0.2) y = -0.2 + Math.abs(y + 0.2) * 0.3
      m.position.set(d.vx * t * 0.8, y, d.vz * t * 0.8)
      m.rotation.set(d.rx * t, d.ry * t, d.rx * 0.5 * t)
      m.scale.setScalar(d.scale * Math.max(0.25, 1 - t / 2.2))
    }
  })

  return (
    <group ref={groupRef} visible={false}>
      <mesh ref={scorchRef} rotation={[-Math.PI / 2, 0, 0]} position={[0, -0.28, 0]}>
        <circleGeometry args={[1.0, 24]} />
        <meshBasicMaterial color="#09090b" transparent opacity={0.6} depthWrite={false} />
      </mesh>
      <mesh ref={ringRef} rotation={[-Math.PI / 2, 0, 0]} position={[0, -0.24, 0]}>
        <ringGeometry args={[0.78, 1.0, 28]} />
        <meshBasicMaterial
          color="#fed7aa"
          transparent
          opacity={0.65}
          blending={AdditiveBlending}
          depthWrite={false}
        />
      </mesh>
      <sprite ref={flashRef}>
        <spriteMaterial
          map={plumeTex}
          color="#fffbeb"
          transparent
          opacity={1}
          blending={AdditiveBlending}
          depthWrite={false}
        />
      </sprite>
      {particles.fire.map((_, idx) => (
        <sprite
          key={`f-${idx}`}
          ref={(el) => {
            fireRefs.current[idx] = el
          }}
        >
          <spriteMaterial
            map={plumeTex}
            color="#f97316"
            transparent
            opacity={0.9}
            blending={AdditiveBlending}
            depthWrite={false}
          />
        </sprite>
      ))}
      {particles.smoke.map((_, idx) => (
        <sprite
          key={`s-${idx}`}
          ref={(el) => {
            smokeRefs.current[idx] = el
          }}
        >
          <spriteMaterial
            map={plumeTex}
            color={idx % 2 === 0 ? '#18181b' : '#27272a'}
            transparent
            opacity={0.66}
            depthWrite={false}
          />
        </sprite>
      ))}
      {[0, 1, 2].map((idx) => (
        <sprite
          key={`wf-${idx}`}
          ref={(el) => {
            wreckFlameRefs.current[idx] = el
          }}
        >
          <spriteMaterial
            map={plumeTex}
            color={idx === 1 ? '#fb923c' : '#ef4444'}
            transparent
            opacity={0.75}
            blending={AdditiveBlending}
            depthWrite={false}
          />
        </sprite>
      ))}
      {particles.sparks.map((_, idx) => (
        <mesh
          key={`sk-${idx}`}
          ref={(el) => {
            sparkRefs.current[idx] = el
          }}
        >
          <boxGeometry args={[1, 1, 1]} />
          <meshBasicMaterial color="#fde047" blending={AdditiveBlending} transparent opacity={0.95} />
        </mesh>
      ))}
      {particles.debris.map((_, idx) => (
        <mesh
          key={`d-${idx}`}
          ref={(el) => {
            debrisRefs.current[idx] = el
          }}
        >
          <boxGeometry args={[1, 0.35, 1.3]} />
          <meshBasicMaterial color="#1c1917" />
        </mesh>
      ))}
    </group>
  )
}

interface HeroDriveVehicleProps {
  track: TrackConfig
  vehicleId: VehicleId
  playerPaintHex?: string | null
  selectedMode: GameModeId
  started: boolean
  paused?: boolean
  raceSessionId: number
  cameraMode: DrivingCameraMode
  onCycleCamera: () => void
  trackCurveRef: React.RefObject<CatmullRomCurve3 | null>
  splineProgressRef: React.RefObject<number>
  playerRaceProgressRef: React.RefObject<number>
  playerWorldPosRef: React.RefObject<{ x: number; y: number; z: number }>
  driftEmitRef: React.RefObject<DriftEmitState>
  nitroEmitRef: React.RefObject<NitroEmitState>
  pendingBoostPadQueueRef: React.RefObject<BoostPadConfig[]>
  trafficStatesRef: React.RefObject<TrafficRuntimeState[]>
  racePausedRef: React.RefObject<boolean>
  sparkQueueRef: React.RefObject<SparkBurstRequest[]>
  explosionRef: React.RefObject<CarExplosionState>
  wreckSlowMoRef: React.RefObject<boolean>
  pendingPoleSmashRef: React.RefObject<
    Array<{ kind: StreetPoleKind; pos: [number, number, number]; speed: number }>
  >
  sunLightRef: React.RefObject<Object3D | null>
  sunTarget: Object3D
  onCinematicChange: (label: string) => void
  onTelemetryChange: (speedKmh: number, driftDegrees: number) => void
  onModeHudChange: (state: ModeHudState) => void
}

function HeroDriveVehicle({
  track,
  vehicleId,
  playerPaintHex = null,
  selectedMode,
  started,
  paused = false,
  raceSessionId,
  cameraMode,
  onCycleCamera,
  trackCurveRef,
  splineProgressRef,
  playerRaceProgressRef,
  playerWorldPosRef,
  driftEmitRef,
  nitroEmitRef,
  pendingBoostPadQueueRef,
  trafficStatesRef,
  racePausedRef,
  sparkQueueRef,
  explosionRef,
  wreckSlowMoRef,
  pendingPoleSmashRef,
  sunLightRef,
  sunTarget,
  onCinematicChange,
  onTelemetryChange,
  onModeHudChange,
}: HeroDriveVehicleProps) {
  const { rapier, world } = useRapier()
  const vehicle = VEHICLE_BY_ID[vehicleId]
  const dynamics = useMemo(() => computeVehicleDynamics(vehicle), [vehicle])
  const { scene } = useGLTF(vehicle.modelUrl)

  const { damageRig, lightsRig, displayScene, groundOffsetY, parts, hulls, cockpitAnchor } = useMemo(() => {
    const rig = prepareDamageableCar(
      scene,
      playerPaintHex
        ? {
            primaryMat: vehicle.paintMaterial,
            primaryHex: playerPaintHex,
          }
        : undefined,
    )
    const clonedRoot = rig.rootScene
    const lights = buildVehicleLightsRig(clonedRoot, rig.clonedMaterials)

    const found: {
      fl?: Object3D
      fr?: Object3D
      rl?: Object3D
      rr?: Object3D
      steeringWheel?: Object3D
    } = {}

    const glassBox = new Box3()
    const childBox = new Box3()

    clonedRoot.traverse((obj) => {
      if (obj instanceof Mesh) {
        const m = Array.isArray(obj.material) ? obj.material[0] : obj.material
        if (m?.name === 'Glass') {
          obj.geometry.computeBoundingBox()
          if (obj.geometry.boundingBox) {
            childBox.copy(obj.geometry.boundingBox).applyMatrix4(obj.matrixWorld)
            glassBox.union(childBox)
          }
        }
      }
      if (obj.name === 'Wheel_FL') {
        obj.rotation.order = 'YXZ'
        found.fl = obj
      } else if (obj.name === 'Wheel_FR') {
        obj.rotation.order = 'YXZ'
        found.fr = obj
      } else if (obj.name === 'Wheel_RL') {
        found.rl = obj
      } else if (obj.name === 'Wheel_RR') {
        found.rr = obj
      } else if (obj.name === 'Steering_Wheel') {
        found.steeringWheel = obj
      }
    })

    const box = new Box3().setFromObject(clonedRoot)
    const offset = Number.isFinite(box.min.y) ? -box.min.y : 0

    // Measure steering wheel & windshield vertical center for wide inside-car POV
    const swLocal = new Vector3(vehicle.driverSeat.position[0], 0.78, 0.2)
    if (found.steeringWheel) {
      found.steeringWheel.getWorldPosition(swLocal)
    }
    const eyeY = !glassBox.isEmpty()
      ? glassBox.min.y + (glassBox.max.y - glassBox.min.y) * 0.44
      : swLocal.y + 0.3

    return {
      damageRig: rig,
      lightsRig: lights,
      displayScene: clonedRoot,
      groundOffsetY: offset,
      parts: found,
      hulls: getVehicleGeometryHulls(scene),
      cockpitAnchor: new Vector3(swLocal.x, eyeY, swLocal.z - 0.18),
    }
  }, [scene, vehicle, playerPaintHex])

  useEffect(() => {
    return () => {
      racingAudio.setDrivingActive(false)
      disposeCarDamageRig(damageRig)
    }
  }, [damageRig])

  const bodyRef = useRef<RapierRigidBody>(null)
  const playerVisualRef = useRef<Object3D>(null)
  const autoColliderRef = useRef<RapierRigidBody>(null)
  const autoCarRef = useRef<Object3D>(null)
  const suspensionGroupRef = useRef<Object3D>(null)
  const poseRef = useRef({
    x: track.spawnFallback[0],
    y: track.spawnFallback[1] + groundOffsetY,
    z: track.spawnFallback[2],
    yaw: Math.PI / 2,
  })
  const smoothYawRef = useRef<number | null>(null)
  const camYawRef = useRef(Math.PI / 2)
  const driftBlendRef = useRef(0)
  const smoothChasePivotRef = useRef(
    new Vector3(track.spawnFallback[0], track.spawnFallback[1], track.spawnFallback[2]),
  )
  const autoDriftSlipRef = useRef(0)
  const steerAngleRef = useRef(0)
  /** Steering position (-1..1) before it is shaped into a wheel angle */
  const steerPositionRef = useRef(0)
  const wheelVisualSteerRef = useRef(0)
  const wheelSpinRef = useRef(0)
  const bodyRollRef = useRef(0)
  const bodyPitchRef = useRef(0)
  const rampPitchRef = useRef(0)
  const curbRollRef = useRef(0)
  const visualSinkRef = useRef(0)
  const airTimeRef = useRef(0)
  const isAirborneRef = useRef(false)
  const autoYRef = useRef(0.1)
  const autoVyRef = useRef(0)
  const autoAirborneRef = useRef(false)
  const impactShakeRef = useRef(0)
  const lastCrashSparkRef = useRef(-10)
  const shotIndexRef = useRef(0)
  const shotTimerRef = useRef(0)
  const smoothLookRef = useRef(new Vector3(-130, 1, 153))
  const currentSpeedRef = useRef(0)
  const lastCmdSpeedRef = useRef(0)
  const rpmRef = useRef(0.95)
  const gearRef = useRef('1')
  const lastCountdownPipRef = useRef(0)
  const passHornRef = useRef<
    Map<
      string,
      {
        prevFwdDot: number
        cooldownUntil: number
        /** Car has been clearly ahead of the player, so passing it can score */
        wasAhead: boolean
        /** Contact with this car blocks scoring until this tracker time */
        contactUntil: number
      }
    >
  >(new Map())
  const velXZRef = useRef({ x: 0, z: 0 })
  const lastReportedRef = useRef({ speed: -1, drift: -1 })
  const headingRef = useRef(Math.PI / 2)
  const needsGridSnapRef = useRef(false)
  const carImpactPreserveRef = useRef<{
    fwdSpeed: number
    pushVx: number
    pushVz: number
    yawKick: number
    until: number
  } | null>(null)
  const nitroStateRef = useRef(createNitroState())
  const comboStateRef = useRef(createComboState())
  const brakingActiveRef = useRef(false)
  const reversingActiveRef = useRef(false)
  const nitroTailRef = useRef<{ active: boolean; strength: number }>({ active: false, strength: 0 })
  const keysRef = useRef<Record<string, boolean>>({})
  const resetRequestedRef = useRef(false)
  const resetReadyAtRef = useRef(0)
  const ccdOffFramesRef = useRef(0)
  const lastDamageTimeRef = useRef(-10)
  const wreckElapsedRef = useRef(0)
  const modeTrackerRef = useRef({
    elapsed: 0,
    distanceMeters: 0,
    score: 0,
    nearMisses: 0,
    lap: 1,
    cumulativeProgress: 0,
    lastCurveT: 0.976,
    bannerTimer: 0,
    bannerText: null as string | null,
    bannerSeq: 0,
    lastEmitTime: 0,
    raceFinished: false,
    damagePct: 0,
    carWrecked: false,
    finishTimeSec: null as number | null,
    bestFinishPos: 1,
  })
  const curveSamplesRef = useRef<Vector3[] | null>(null)

  // Reusable scratch vectors to avoid per-frame allocations
  const scratchPos = useMemo(() => new Vector3(), [])
  const scratchTangent = useMemo(() => new Vector3(), [])
  const scratchNextTangent = useMemo(() => new Vector3(), [])
  const scratchRight = useMemo(() => new Vector3(), [])
  const scratchViewDir = useMemo(() => new Vector3(), [])
  const scratchScreenRight = useMemo(() => new Vector3(), [])
  const scratchCamPos = useMemo(() => new Vector3(), [])
  const scratchLookTarget = useMemo(() => new Vector3(), [])
  const scratchEuler = useMemo(() => new Euler(0, 0, 0, 'YXZ'), [])
  const scratchQuat = useMemo(() => new Quaternion(), [])
  const cockpitSuspEuler = useMemo(() => new Euler(0, 0, 0, 'YXZ'), [])
  const cockpitSuspQuat = useMemo(() => new Quaternion(), [])
  const startedRef = useRef(started)
  startedRef.current = started
  const pausedRef = useRef(paused)
  pausedRef.current = paused
  const onCycleCameraRef = useRef(onCycleCamera)
  onCycleCameraRef.current = onCycleCamera

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      keysRef.current[e.code] = true
      if (e.code === 'KeyC' && !e.repeat && startedRef.current) {
        onCycleCameraRef.current()
      }
      if (
        e.code === 'KeyR' &&
        !e.repeat &&
        !e.metaKey &&
        !e.ctrlKey &&
        startedRef.current &&
        !pausedRef.current
      ) {
        resetRequestedRef.current = true
      }
    }
    // Keyup never arrives while another window has focus, so release everything on blur
    const releaseKeys = () => {
      keysRef.current = {}
    }
    const onKeyUp = (e: KeyboardEvent) => {
      keysRef.current[e.code] = false
    }
    window.addEventListener('keydown', onKeyDown)
    window.addEventListener('keyup', onKeyUp)
    window.addEventListener('blur', releaseKeys)
    return () => {
      window.removeEventListener('keydown', onKeyDown)
      window.removeEventListener('keyup', onKeyUp)
      window.removeEventListener('blur', releaseKeys)
    }
  }, [])

  // Moves the car instantly. Continuous collision detection has to be off for the next steps,
  // otherwise it drags a fast-moving car back to where it was.
  const teleportBody = (rb: RapierRigidBody, x: number, y: number, z: number, yaw: number) => {
    rb.enableCcd(false)
    ccdOffFramesRef.current = 3
    rb.setTranslation({ x, y, z }, true)
    scratchEuler.set(0, yaw, 0)
    scratchQuat.setFromEuler(scratchEuler)
    rb.setRotation(
      { x: scratchQuat.x, y: scratchQuat.y, z: scratchQuat.z, w: scratchQuat.w },
      true,
    )
    rb.setLinvel({ x: 0, y: 0, z: 0 }, true)
  }

  // Sync initial pose when toggling between cinematic autopilot and playable drive
  useEffect(() => {
    if (!started) {
      resetCarDamage(damageRig)
      wreckSlowMoRef.current = false
      wreckElapsedRef.current = 0
      modeTrackerRef.current.carWrecked = false
      modeTrackerRef.current.damagePct = 0
      modeTrackerRef.current.raceFinished = false
      racingAudio.setDrivingActive(false)
      shotTimerRef.current = 0
      rpmRef.current = 2.4
      gearRef.current = '2'
      smoothYawRef.current = null
      autoDriftSlipRef.current = 0
      autoYRef.current = 0.1
      autoVyRef.current = 0
      autoAirborneRef.current = false
      rampPitchRef.current = 0
      curbRollRef.current = 0
      visualSinkRef.current = 0
      lastCmdSpeedRef.current = 0
      airTimeRef.current = 0
      isAirborneRef.current = false
      racePausedRef.current = false
      onCinematicChange(CINEMATIC_SHOTS[shotIndexRef.current].label)
    } else {
      const curve = trackCurveRef.current
      if (selectedMode === 'race' && curve) {
        // Line player up at staggered P5 grid slot behind the 4 bots & Start/Finish line
        const gridSlots = getGridProgressSlots(curve.getLength(), track)
        const gridT = gridSlots.player
        const gridPt = curve.getPointAt(gridT)
        const gridTan = curve.getTangentAt(gridT).normalize()
        const gridLeft = new Vector3().crossVectors(WORLD_UP, gridTan).normalize()
        gridPt.addScaledVector(gridLeft, -2.4)
        const gridYaw = Math.atan2(gridTan.x, gridTan.z)

        poseRef.current = {
          x: gridPt.x,
          y: gridPt.y + groundOffsetY,
          z: gridPt.z,
          yaw: gridYaw,
        }
        const initProgress = wrappedProgressOffset(gridT, track.startLineT)
        splineProgressRef.current = gridT
        playerRaceProgressRef.current = initProgress
        headingRef.current = gridYaw
        currentSpeedRef.current = 0
        velXZRef.current = { x: 0, z: 0 }
        racePausedRef.current = true
        modeTrackerRef.current = {
          elapsed: 0,
          distanceMeters: 0,
          score: 0,
          nearMisses: 0,
          lap: 1,
          cumulativeProgress: initProgress,
          lastCurveT: gridT,
          bannerTimer: 0,
          bannerText: null,
          bannerSeq: 0,
          lastEmitTime: -1,
          raceFinished: false,
          damagePct: 0,
          carWrecked: false,
          finishTimeSec: null,
          bestFinishPos: 5,
        }
        onModeHudChange({
          countdown: 1,
          lap: 1,
          totalLaps: RACE_TOTAL_LAPS,
          position: 5,
          totalRacers: 5,
          score: 0,
          nearMisses: 0,
          distanceKm: 0,
          elapsedSec: 0,
          bannerText: null,
          bannerSeq: 0,
          raceFinished: false,
          damagePct: 0,
          carWrecked: false,
          bestCombo: 1,
          standings: [],
        })
      } else {
        const yaw = poseRef.current.yaw
        headingRef.current = yaw
        velXZRef.current = {
          x: Math.sin(yaw) * currentSpeedRef.current,
          z: Math.cos(yaw) * currentSpeedRef.current,
        }
        racePausedRef.current = false
        modeTrackerRef.current = {
          elapsed: 0,
          distanceMeters: 0,
          score: 0,
          nearMisses: 0,
          lap: 1,
          cumulativeProgress: 0,
          lastCurveT: splineProgressRef.current,
          bannerTimer: 1.4,
          bannerText:
            selectedMode === 'wrong-side' ? 'WRONG SIDE • DODGE TRAFFIC!' : 'HIGHWAY RUSH!',
          bannerSeq: 1,
          lastEmitTime: -1,
          raceFinished: false,
          damagePct: 0,
          carWrecked: false,
          finishTimeSec: null,
          bestFinishPos: 1,
        }
        onModeHudChange({
          countdown: 0,
          lap: 1,
          totalLaps: RACE_TOTAL_LAPS,
          position: 1,
          totalRacers: 1,
          score: 0,
          nearMisses: 0,
          distanceKm: 0,
          elapsedSec: 0,
          bannerText: modeTrackerRef.current.bannerText,
          bannerSeq: modeTrackerRef.current.bannerSeq,
          raceFinished: false,
          damagePct: 0,
          carWrecked: false,
          bestCombo: 1,
          standings: [],
        })
      }
      resetRequestedRef.current = false
      resetReadyAtRef.current = 0
      // Reset ramp & stunt state on mode start or race restart
      needsGridSnapRef.current = selectedMode === 'race'
      lastDamageTimeRef.current = -10
      wreckElapsedRef.current = 0
      wreckSlowMoRef.current = false
      if (bodyRef.current?.isValid() && selectedMode === 'race') {
        const p = poseRef.current
        teleportBody(bodyRef.current, p.x, p.y, p.z, p.yaw)
        needsGridSnapRef.current = false
      }
      rampPitchRef.current = 0
      curbRollRef.current = 0
      visualSinkRef.current = 0
      lastCmdSpeedRef.current = 0
      airTimeRef.current = 0
      isAirborneRef.current = false
      driftBlendRef.current = 0
      steerPositionRef.current = 0
      carImpactPreserveRef.current = null
      camYawRef.current = poseRef.current.yaw
      smoothChasePivotRef.current.set(
        poseRef.current.x,
        poseRef.current.y - groundOffsetY,
        poseRef.current.z,
      )
      impactShakeRef.current = 0
      pendingPoleSmashRef.current = []
      resetCarDamage(damageRig)
      resetNitroState(nitroStateRef.current, dynamics.nitroConfig)
      resetComboState(comboStateRef.current)
      brakingActiveRef.current = false
      reversingActiveRef.current = false
      nitroTailRef.current.active = false
      nitroTailRef.current.strength = 0
      if (nitroEmitRef.current) nitroEmitRef.current.active = false
      pendingBoostPadQueueRef.current = []
      liveHudTelemetry.nitro = {
        percent: 100,
        active: false,
        fromPad: false,
        cooldown: false,
        emptyFlash: false,
        strength: 0,
        gainFlash: 0,
      }
      liveHudTelemetry.combo = {
        multiplier: 1,
        timerRatio: 0,
        activeDriftPts: 0,
        actionLabel: null,
      }
      rpmRef.current = 0.95
      gearRef.current = '1'
      liveHudTelemetry.player = {
        x: poseRef.current.x,
        z: poseRef.current.z,
        yaw: poseRef.current.yaw,
        speedKmh: 0,
        gear: '1',
        rpm: 0.95,
        driftDeg: 0,
      }
      lastReportedRef.current = { speed: -1, drift: -1 }
      lastCountdownPipRef.current = 0
      passHornRef.current.clear()
    }
  }, [
    started,
    selectedMode,
    raceSessionId,
    groundOffsetY,
    damageRig,
    trackCurveRef,
    splineProgressRef,
    playerRaceProgressRef,
    racePausedRef,
    onCinematicChange,
    onModeHudChange,
  ])

  useFrame((state, rawDelta) => {
    const trackCurve = trackCurveRef.current
    if (!trackCurve) return

    if (startedRef.current && pausedRef.current) {
      racingAudio.setDrivingActive(false)
      return
    }

    const rawDt = Math.min(0.05, rawDelta)
    wreckSlowMoRef.current = modeTrackerRef.current.carWrecked
    const dt = modeTrackerRef.current.carWrecked ? rawDt * 0.28 : rawDt
    let targetRoll = 0
    let targetPitch = 0
    let driftIntensity = 0
    let moveYaw = poseRef.current.yaw

    if (!started) {
      // --- MENU AUTOPILOT WITH DRIFT SLIP, COUNTER-STEER & BODY ROLL ---
      const carObj = autoCarRef.current
      if (!carObj) return
      // Refs keep pointing at removed bodies until their replacement mounts, and touching a
      // removed body crashes the physics engine
      const autoBody = autoColliderRef.current?.isValid() ? autoColliderRef.current : undefined

      const curveLen = trackCurve.getLength()
      const t = trackCurve.closed
        ? splineProgressRef.current % 1
        : Math.max(0, Math.min(0.97, splineProgressRef.current))
      const tLook = trackCurve.closed ? (t + 0.016) % 1 : Math.min(0.995, t + 0.016)
      trackCurve.getTangentAt(t, scratchTangent).normalize()
      trackCurve.getTangentAt(tLook, scratchNextTangent).normalize()

      const turnCross =
        scratchTangent.x * scratchNextTangent.z - scratchTangent.z * scratchNextTangent.x
      const cornerFactor = Math.min(1, Math.abs(turnCross) * 6.5)
      const targetSpeed = 37 - cornerFactor * 16 // 21..37 m/s (~75-133 km/h showcase sweep across gears 2-4)
      const prevSpeed = currentSpeedRef.current
      currentSpeedRef.current +=
        (targetSpeed - currentSpeedRef.current) * (1 - Math.exp(-4 * dt))
      const accel = (currentSpeedRef.current - prevSpeed) / Math.max(dt, 0.001)

      const rawNextT = t + (currentSpeedRef.current * dt) / curveLen
      const nextT = trackCurve.closed
        ? rawNextT % 1
        : rawNextT >= 0.96
          ? 0.02
          : rawNextT
      splineProgressRef.current = nextT

      trackCurve.getPointAt(nextT, scratchPos)
      trackCurve.getTangentAt(nextT, scratchTangent).normalize()

      const pathYaw = Math.atan2(scratchTangent.x, scratchTangent.z)
      if (smoothYawRef.current === null) {
        smoothYawRef.current = pathYaw
      } else {
        let diff = pathYaw - smoothYawRef.current
        while (diff > Math.PI) diff -= Math.PI * 2
        while (diff < -Math.PI) diff += Math.PI * 2
        smoothYawRef.current += diff * (1 - Math.exp(-10 * dt))
      }

      // Kick tail sideways around corners for realistic drifting motion
      const desiredSlip = cornerFactor > 0.08 ? -Math.sign(turnCross) * cornerFactor * 0.42 : 0
      autoDriftSlipRef.current +=
        (desiredSlip - autoDriftSlipRef.current) * (1 - Math.exp(-5.5 * dt))

      const carYaw = smoothYawRef.current + autoDriftSlipRef.current
      moveYaw = smoothYawRef.current

      // Follow drivable road, sidewalk & ramp surface height cleanly (ignoring track barriers)
      const fwdXAuto = Math.sin(carYaw)
      const fwdZAuto = Math.cos(carYaw)
      const leftXAuto = Math.cos(carYaw)
      const leftZAuto = -Math.sin(carYaw)
      const autoSample = sampleVehicleGroundSurface(
        world,
        rapier,
        autoBody,
        scratchPos.x,
        scratchPos.z,
        autoYRef.current,
        fwdXAuto,
        fwdZAuto,
        leftXAuto,
        leftZAuto,
      )
      const frontGY = autoSample.frontY > -900 ? autoSample.frontY : 0.1
      const rearGY = autoSample.rearY > -900 ? autoSample.rearY : 0.1
      const supportY = autoSample.hasHit ? autoSample.physicsSupportY : 0.1
      const onAutoRamp = autoSample.onRamp
      curbRollRef.current +=
        (autoSample.curbRollRad - curbRollRef.current) * (1 - Math.exp(-16 * dt))
      visualSinkRef.current +=
        (autoSample.visualSinkOffset - visualSinkRef.current) * (1 - Math.exp(-16 * dt))

      // Grounded ramp/road tracking in autopilot (zero artificial jump pop or flips)
      if (autoYRef.current > supportY + 0.14) {
        autoAirborneRef.current = true
        autoVyRef.current -= (16 + currentSpeedRef.current * 0.25) * dt
        autoYRef.current += autoVyRef.current * dt
        if (autoYRef.current <= supportY) {
          autoYRef.current = supportY
          autoVyRef.current = 0
          autoAirborneRef.current = false
          bodyPitchRef.current += 0.065
        }
        const dropPitch = Math.max(-0.22, Math.min(0.24, -autoVyRef.current * 0.025))
        rampPitchRef.current += (dropPitch - rampPitchRef.current) * (1 - Math.exp(-8 * dt))
      } else {
        autoAirborneRef.current = false
        autoVyRef.current = 0
        autoYRef.current += (supportY - autoYRef.current) * (1 - Math.exp(-26 * dt))
        const slopeAngle = Math.max(-0.46, Math.min(0.46, Math.atan2(frontGY - rearGY, 3.0)))
        const targetSlopePitch = onAutoRamp ? -slopeAngle : 0
        rampPitchRef.current +=
          (targetSlopePitch - rampPitchRef.current) * (1 - Math.exp(-14 * dt))
      }

      scratchPos.y = autoYRef.current
      carObj.position.set(scratchPos.x, scratchPos.y + groundOffsetY, scratchPos.z)
      carObj.rotation.order = 'YXZ'
      carObj.rotation.set(0, carYaw, 0)

      if (autoBody) {
        scratchEuler.set(0, carYaw, 0)
        scratchQuat.setFromEuler(scratchEuler)
        autoBody.setNextKinematicTranslation({
          x: scratchPos.x,
          y: scratchPos.y + groundOffsetY,
          z: scratchPos.z,
        })
        autoBody.setNextKinematicRotation({
          x: scratchQuat.x,
          y: scratchQuat.y,
          z: scratchQuat.z,
          w: scratchQuat.w,
        })
      }

      poseRef.current = {
        x: scratchPos.x,
        y: scratchPos.y + groundOffsetY,
        z: scratchPos.z,
        yaw: carYaw,
      }
      playerWorldPosRef.current.x = scratchPos.x
      playerWorldPosRef.current.y = scratchPos.y
      playerWorldPosRef.current.z = scratchPos.z
      nitroTailRef.current.active = false
      nitroTailRef.current.strength = 0
      if (nitroEmitRef.current) nitroEmitRef.current.active = false

      // Camera tracks smoothed road direction so the drifting side profile shines
      scratchTangent.set(Math.sin(moveYaw), 0, Math.cos(moveYaw))
      scratchRight.crossVectors(WORLD_UP, scratchTangent).normalize()

      // Counter-steer front tires into the slide
      const desiredSteer = Math.max(
        -0.48,
        Math.min(0.48, -turnCross * 1.4 - autoDriftSlipRef.current * 0.95),
      )
      steerAngleRef.current += (desiredSteer - steerAngleRef.current) * (1 - Math.exp(-8 * dt))
      wheelVisualSteerRef.current = steerAngleRef.current

      // Suspension lean & pitch
      targetRoll = Math.max(-0.08, Math.min(0.08, -turnCross * 0.24 - autoDriftSlipRef.current * 0.09))
      targetPitch = Math.max(-0.035, Math.min(0.035, -accel * 0.0025))
      driftIntensity = Math.min(1, Math.max(0, (Math.abs(autoDriftSlipRef.current) - 0.1) / 0.28))

      const autoBraking = accel < -2.2
      brakingActiveRef.current = autoBraking
      reversingActiveRef.current = false
      updateVehicleLightsMaterials(lightsRig, {
        braking: autoBraking,
        reversing: false,
      })

      velXZRef.current = {
        x: scratchTangent.x * currentSpeedRef.current,
        z: scratchTangent.z * currentSpeedRef.current,
      }

      shotTimerRef.current += dt
      if (shotTimerRef.current >= SHOT_DURATION_SEC) {
        shotTimerRef.current = 0
        shotIndexRef.current = (shotIndexRef.current + 1) % CINEMATIC_SHOTS.length
        onCinematicChange(CINEMATIC_SHOTS[shotIndexRef.current].label)
      }

      const shot = CINEMATIC_SHOTS[shotIndexRef.current]
      scratchCamPos
        .copy(scratchPos)
        .addScaledVector(scratchTangent, shot.forward)
        .addScaledVector(scratchRight, shot.right)
        .addScaledVector(WORLD_UP, shot.up)

      scratchViewDir.subVectors(scratchPos, scratchCamPos).normalize()
      scratchScreenRight.crossVectors(scratchViewDir, WORLD_UP).normalize()
      const camDist = scratchCamPos.distanceTo(scratchPos)

      scratchLookTarget
        .copy(scratchPos)
        .addScaledVector(WORLD_UP, 0.85)
        .addScaledVector(scratchScreenRight, -camDist * shot.rightFrameRatio)

      const persp = state.camera as { fov?: number; updateProjectionMatrix?: () => void }
      if (persp.fov !== undefined && Math.abs(persp.fov - shot.fov) > 0.2) {
        persp.fov += (shot.fov - persp.fov) * (1 - Math.exp(-8 * dt))
        persp.updateProjectionMatrix?.()
      }

      state.camera.position.copy(scratchCamPos)
      smoothLookRef.current.copy(scratchLookTarget)
      state.camera.lookAt(smoothLookRef.current)
    } else {
      // --- ACTIVE GAMEPLAY DRIVE WITH REAL 2D LATERAL TIRE GRIP & DRIFT PHYSICS ---
      const rb = bodyRef.current
      if (!rb?.isValid()) return

      if (ccdOffFramesRef.current > 0) {
        ccdOffFramesRef.current -= 1
        if (ccdOffFramesRef.current === 0) rb.enableCcd(true)
      }

      if (needsGridSnapRef.current) {
        const p = poseRef.current
        teleportBody(rb, p.x, p.y, p.z, p.yaw)
        needsGridSnapRef.current = false
      }

      const keys = keysRef.current
      const tracker = modeTrackerRef.current
      tracker.elapsed += dt

      // Handle 1 - 2 - 3 - GO! pre-race countdown in Race mode
      let countdownNum = 0
      if (selectedMode === 'race') {
        if (tracker.elapsed < RACE_COUNTDOWN_TOTAL_SEC) {
          countdownNum = Math.min(3, Math.floor(tracker.elapsed / RACE_COUNTDOWN_STEP_SEC) + 1)
          racePausedRef.current = true
          if (countdownNum !== lastCountdownPipRef.current) {
            lastCountdownPipRef.current = countdownNum
            racingAudio.playCountdownPip(false)
          }
        } else {
          if (racePausedRef.current) {
            racePausedRef.current = false
            tracker.bannerText = 'GO!'
            tracker.bannerTimer = 1.0
            tracker.bannerSeq += 1
            if (lastCountdownPipRef.current !== -1) {
              lastCountdownPipRef.current = -1
              racingAudio.playCountdownPip(true)
            }
          }
        }
      }

      if (tracker.bannerTimer > 0) {
        tracker.bannerTimer = Math.max(0, tracker.bannerTimer - dt)
        if (tracker.bannerTimer === 0) {
          tracker.bannerText = null
        }
      }

      const driveInput = readMergedDriveInput(keys)
      const isLocked = countdownNum > 0 || tracker.raceFinished
      const throttle = isLocked ? 0 : driveInput.throttle
      const steerInput = tracker.raceFinished ? 0 : driveInput.steer
      const handbrake = !isLocked && driveInput.handbrake

      // Put the car back on the road at its current progress: on request [R], or after falling off
      const roadY = trackCurve.getPointAt(tracker.lastCurveT, scratchPos).y
      const fellOff = rb.translation().y < roadY - 10
      const resetRequested = resetRequestedRef.current
      resetRequestedRef.current = false
      if (
        (resetRequested || fellOff) &&
        !isLocked &&
        !tracker.carWrecked &&
        tracker.elapsed >= resetReadyAtRef.current
      ) {
        resetReadyAtRef.current = tracker.elapsed + 2
        const resetT = trackCurve.closed
          ? tracker.lastCurveT
          : Math.max(0.002, Math.min(0.98, tracker.lastCurveT))
        trackCurve.getPointAt(resetT, scratchPos)
        trackCurve.getTangentAt(resetT, scratchTangent).normalize()
        scratchRight.crossVectors(WORLD_UP, scratchTangent).normalize()

        // Use whichever lane has the most room around it
        const lanes =
          selectedMode === 'traffic-rush'
            ? [1.8, 4.8]
            : selectedMode === 'wrong-side'
              ? [0, -3.6, 3.6]
              : [0, -2.7, 2.7]
        let bestLane = lanes[0]
        let bestClearance = -1
        for (const lane of lanes) {
          const laneX = scratchPos.x + scratchRight.x * lane
          const laneZ = scratchPos.z + scratchRight.z * lane
          let clearance = 25
          for (const car of trafficStatesRef.current) {
            if (car) clearance = Math.min(clearance, Math.hypot(car.x - laneX, car.z - laneZ))
          }
          if (clearance > bestClearance) {
            bestClearance = clearance
            bestLane = lane
          }
        }
        scratchPos.addScaledVector(scratchRight, bestLane)

        const yaw = Math.atan2(scratchTangent.x, scratchTangent.z)
        const ground = sampleVehicleGroundSurface(
          world,
          rapier,
          rb,
          scratchPos.x,
          scratchPos.z,
          scratchPos.y,
          Math.sin(yaw),
          Math.cos(yaw),
          Math.cos(yaw),
          -Math.sin(yaw),
        )
        const surfaceY = ground.hasHit ? ground.physicsSupportY : scratchPos.y
        teleportBody(rb, scratchPos.x, surfaceY + groundOffsetY, scratchPos.z, yaw)
        poseRef.current = {
          x: scratchPos.x,
          y: surfaceY + groundOffsetY,
          z: scratchPos.z,
          yaw,
        }
        headingRef.current = yaw
        camYawRef.current = yaw
        smoothChasePivotRef.current.set(scratchPos.x, surfaceY, scratchPos.z)
        velXZRef.current = { x: 0, z: 0 }
        currentSpeedRef.current = 0
        lastCmdSpeedRef.current = 0
        steerAngleRef.current = 0
        steerPositionRef.current = 0
        driftBlendRef.current = 0
        rampPitchRef.current = 0
        airTimeRef.current = 0
        isAirborneRef.current = false
        carImpactPreserveRef.current = null
        // Cars skipped by the reset must not count as passes
        passHornRef.current.clear()
        // Brief crash immunity so a reset into traffic is not punished
        lastDamageTimeRef.current = performance.now() / 1000 + 1.5
        tracker.bannerText = 'BACK ON TRACK'
        tracker.bannerTimer = 1
        tracker.bannerSeq += 1
      }

      // Process any track boost pad sensor triggers cleanly before stepping nitro
      const padQueue = pendingBoostPadQueueRef.current
      while (padQueue.length > 0) {
        const hitPad = padQueue.shift()!
        if (!isLocked) {
          const { startedNow } = activatePadBoost(
            nitroStateRef.current,
            hitPad.boostDuration,
            hitPad.boostStrength,
            dynamics.nitroConfig,
          )
          tracker.bannerText = 'BOOST PAD!'
          tracker.bannerTimer = 0.85
          tracker.bannerSeq += 1
          if (startedNow) {
            racingAudio.playNitroActivate(true)
          }
        }
      }

      // Read real velocity from Rapier (preserves collision bounce/deflection)
      const rbVel = rb.linvel()
      let vx = rbVel.x
      let vz = rbVel.z

      // On car-to-car accidents, keep player speed up cleanly and apply lateral deflection bounce
      const preserve = carImpactPreserveRef.current
      if (preserve) {
        if (performance.now() / 1000 <= preserve.until) {
          const curMag = Math.hypot(vx, vz)
          const minTargetMag = Math.abs(preserve.fwdSpeed) * 0.96
          if (curMag < minTargetMag) {
            const hFwdX = Math.sin(headingRef.current)
            const hFwdZ = Math.cos(headingRef.current)
            vx = hFwdX * preserve.fwdSpeed + preserve.pushVx
            vz = hFwdZ * preserve.fwdSpeed + preserve.pushVz
          } else {
            vx += preserve.pushVx * 0.35
            vz += preserve.pushVz * 0.35
          }
          headingRef.current += preserve.yawKick * 0.35
        }
        carImpactPreserveRef.current = null
      }

      const fwdX = Math.sin(headingRef.current)
      const fwdZ = Math.cos(headingRef.current)
      // Car local +X is LEFT when facing +Z
      const leftX = Math.cos(headingRef.current)
      const leftZ = -Math.sin(headingRef.current)

      // Smooth barrier/wall glancing deflection if holding gas while front bumper is pinched
      const rbActualSpeed = Math.hypot(vx, vz)
      if (
        !preserve &&
        !isLocked &&
        !handbrake &&
        throttle > 0 &&
        lastCmdSpeedRef.current > 2.5 &&
        rbActualSpeed < lastCmdSpeedRef.current * 0.68
      ) {
        const curPosNow = rb.translation()
        const barrierOnly = (col: {
          parent: () => { bodyType: () => number; userData?: unknown } | null
        }) =>
          col.parent()?.bodyType() === rapier.RigidBodyType.Fixed &&
          getColliderSurface(col) === 'barrier'

        const probeWall = (ox: number, oz: number, dx: number, dz: number, maxDist: number) =>
          world.castRay(
            new rapier.Ray({ x: ox, y: curPosNow.y + 0.55, z: oz }, { x: dx, y: 0, z: dz }),
            maxDist,
            true,
            undefined,
            undefined,
            undefined,
            rb,
            barrierOnly,
          )

        const hitFL = probeWall(curPosNow.x + leftX * 0.72, curPosNow.z + leftZ * 0.72, fwdX, fwdZ, 2.75)
        const hitFR = probeWall(curPosNow.x - leftX * 0.72, curPosNow.z - leftZ * 0.72, fwdX, fwdZ, 2.75)
        if (hitFL || hitFR) {
          const leftDist = hitFL ? hitFL.timeOfImpact : 3.2
          const rightDist = hitFR ? hitFR.timeOfImpact : 3.2
          const clearSign = leftDist >= rightDist ? 1 : -1
          headingRef.current += clearSign * Math.min(0.055, 2.4 * dt)
          const minSlide = Math.min(8.5, Math.max(rbActualSpeed, lastCmdSpeedRef.current * 0.45))
          vx = Math.sin(headingRef.current) * minSlide + clearSign * leftX * 1.4
          vz = Math.cos(headingRef.current) * minSlide + clearSign * leftZ * 1.4
        }
      }

      let forwardSpeed = vx * fwdX + vz * fwdZ
      let leftSpeed = vx * leftX + vz * leftZ

      const canNitroBoost = !isLocked && !handbrake && throttle >= 0 && forwardSpeed >= -1.0
      const nitroStep = stepNitroSystem(
        nitroStateRef.current,
        {
          shiftHeld: driveInput.nitro,
          canBoost: canNitroBoost,
          dt,
        },
        dynamics.nitroConfig,
      )
      if (nitroStep.justActivated) {
        racingAudio.playNitroActivate(nitroStep.activatedFromPad)
      }

      // Tuned for the maps' tight bends: taps make small corrections, holds reach full lock fast
      steerPositionRef.current = stepSteering(steerPositionRef.current, steerInput, forwardSpeed, dt)
      const steerRatio = steeringStrength(steerPositionRef.current)
      const maxSteerRad =
        dynamics.maxSteerRad / (1 + Math.pow(Math.abs(forwardSpeed) / 72, 1.15))
      steerAngleRef.current = steerRatio * maxSteerRad

      const targetDriftBlend = handbrake ? 1 : 0
      driftBlendRef.current += (targetDriftBlend - driftBlendRef.current) * (1 - Math.exp(-8.5 * dt))
      const driftBlend = driftBlendRef.current

      // Multi-band torque curve + calibrated quadratic aero drag equilibrium per vehicle tier
      const airborneNow = isAirborneRef.current
      const wrongSideSpeedScale =
        selectedMode === 'wrong-side'
          ? 0.58 + 0.42 * Math.min(1, tracker.elapsed / 42)
          : 1
      const maxForward = dynamics.maxForwardMs * wrongSideSpeedScale
      const activeMaxForward = maxForward + nitroStep.topSpeedBonusMs
      const maxReverse = dynamics.maxReverseMs
      let accelInput = 0

      if (airborneNow) {
        // Minimal aerodynamic drag during brief stunt air time
        const airAero = 0.00045 * forwardSpeed * Math.abs(forwardSpeed)
        forwardSpeed -= Math.sign(forwardSpeed) * airAero * dt
      } else {
        const speedAbs = Math.abs(forwardSpeed)
        if (throttle > 0) {
          if (forwardSpeed <= activeMaxForward) {
            const speedRatio = Math.max(0, forwardSpeed) / Math.max(1, maxForward)
            // Progressive clutch launch off the line -> peak mid-gear pull -> high-gear aero taper
            const torqueCurve =
              speedRatio < 0.14
                ? 0.68 + (speedRatio / 0.14) * 0.4
                : speedRatio < 0.38
                  ? 1.08
                  : Math.max(0.56, 1.08 - (speedRatio - 0.38) * 0.84)
            const driveAccel =
              dynamics.torqueAccelMs2 * torqueCurve * (1 - driftBlend * dynamics.driftThrottleLoss)
            const accelAero = dynamics.aeroDragCoeff * forwardSpeed * speedAbs + dynamics.rollingResistMs2
            forwardSpeed = Math.min(activeMaxForward, forwardSpeed + (driveAccel - accelAero) * dt)
          } else {
            // Smooth aerodynamic bleed when exiting nitro above natural top speed
            const bleed = 4.6 + dynamics.aeroDragCoeff * speedAbs * speedAbs
            forwardSpeed = Math.max(activeMaxForward, forwardSpeed - bleed * dt)
          }
          accelInput = 1
        } else if (throttle < 0) {
          if (forwardSpeed > 0.8) {
            forwardSpeed = Math.max(
              0,
              forwardSpeed - (dynamics.brakeDecelMs2 + speedAbs * 0.25) * dt,
            )
          } else {
            forwardSpeed = Math.max(maxReverse, forwardSpeed - 16 * dt)
          }
          accelInput = -1
        } else {
          // True speed-based coasting when gas is released:
          // when nitro boost is active without W, skip engine braking so forward force propels cleanly
          let decel: number
          if (isLocked) {
            decel = 22 + 0.0014 * speedAbs * speedAbs
          } else if (handbrake) {
            decel = 14 + 0.0012 * speedAbs * speedAbs
          } else if (nitroStep.active) {
            decel = 0.00045 * speedAbs * speedAbs
          } else {
            const lowSpeedSettle = speedAbs < 3.0 ? (1 - speedAbs / 3.0) * 0.65 : 0
            const rollingResistance = dynamics.rollingResistMs2 + lowSpeedSettle
            const engineDrag = speedAbs * 0.015
            const aeroCoastDrag = (dynamics.aeroDragCoeff * 0.42) * speedAbs * speedAbs
            decel = rollingResistance + engineDrag + aeroCoastDrag
          }
          if (speedAbs <= decel * dt) {
            forwardSpeed = 0
          } else {
            forwardSpeed -= Math.sign(forwardSpeed) * decel * dt
          }
        }
      }

      if (!airborneNow && handbrake && forwardSpeed > 0.5) {
        forwardSpeed = Math.max(0, forwardSpeed - 11.5 * dt)
        accelInput = Math.min(accelInput, -0.6)
      }

      // Consistent cornering turn rate across all speeds with smooth weight-transfer turn-in
      const brakeTurnBonus = accelInput < 0 && !handbrake ? 1.15 : 1.0
      const driftTurnBoost = 1 + driftBlend * dynamics.driftTurnFactor + (handbrake ? 0.16 : 0)
      const steerSign = forwardSpeed >= -0.5 ? 1 : -1
      const yawRate = airborneNow
        ? steerInput * 0.22
        : steerRatio * fullLockYawRate(dynamics, forwardSpeed) * driftTurnBoost * brakeTurnBonus * steerSign
      if (!airborneNow) {
        // Ease off in tight held corners so the car stays on the road; drifts keep their speed
        forwardSpeed -= cornerSlowdown(steerRatio, forwardSpeed) * (1 - driftBlend) * dt
      }
      headingRef.current += yawRate * dt

      const newFwdX = Math.sin(headingRef.current)
      const newFwdZ = Math.cos(headingRef.current)
      const newLeftX = Math.cos(headingRef.current)
      const newLeftZ = -Math.sin(headingRef.current)

      // Preserve world velocity vector while car nose rotates -> progressive lateral tire slip
      vx = forwardSpeed * fwdX + leftSpeed * leftX
      vz = forwardSpeed * fwdZ + leftSpeed * leftZ

      // Project onto new heading & blend lateral grip smoothly without abrupt cliff changes
      let newFwdSpeed = vx * newFwdX + vz * newFwdZ
      let newLeftSpeed = vx * newLeftX + vz * newLeftZ

      const normalGrip = dynamics.normalLateralGrip
      const driftGrip = dynamics.driftLateralGrip
      const blendedGroundGrip = normalGrip + (driftGrip - normalGrip) * driftBlend
      const lowSpeedHandbrake = handbrake && Math.abs(newFwdSpeed) < 1.5
      const lateralGrip = airborneNow
        ? 0.35
        : isLocked
          ? 10.5
          : handbrake && !lowSpeedHandbrake
            ? 1.55
            : blendedGroundGrip
      newLeftSpeed *= Math.exp(-lateralGrip * dt)

      if (!airborneNow && Math.abs(newLeftSpeed) > 2.4 && newFwdSpeed > 4) {
        const slipScrub = Math.min(7.5, Math.abs(newLeftSpeed) * dynamics.driftScrubFactor)
        newFwdSpeed = Math.max(0, newFwdSpeed - slipScrub * dt)
      }

      newLeftSpeed = Math.max(-18, Math.min(18, newLeftSpeed))

      // Lock out micro-creep and lateral sliding when the car comes to a stop
      const noDriveInput = Math.abs(throttle) < 0.05 && !nitroStep.active
      if (!airborneNow && (isLocked || noDriveInput)) {
        if (Math.abs(newFwdSpeed) < 0.32 && Math.abs(newLeftSpeed) < 0.42) {
          newFwdSpeed = 0
          newLeftSpeed = 0
        }
      }

      vx = newFwdX * newFwdSpeed + newLeftX * newLeftSpeed
      vz = newFwdZ * newFwdSpeed + newLeftZ * newLeftSpeed
      velXZRef.current = { x: vx, z: vz }
      currentSpeedRef.current = newFwdSpeed
      lastCmdSpeedRef.current = Math.hypot(vx, vz)

      // --- 5-POINT ROAD / SIDEWALK / RAMP TRACKING & ANTI-SINK RECOVERY ---
      const curT = rb.translation()
      const groundSample = sampleVehicleGroundSurface(
        world,
        rapier,
        rb,
        curT.x,
        curT.z,
        curT.y - groundOffsetY,
        newFwdX,
        newFwdZ,
        newLeftX,
        newLeftZ,
      )
      const frontGroundY = groundSample.frontY
      const rearGroundY = groundSample.rearY
      const onRampSurface = groundSample.onRamp
      const tireBottomY = curT.y - groundOffsetY
      const supportY = groundSample.hasHit ? groundSample.physicsSupportY : -999
      const heightAboveGround = supportY > -900 ? tireBottomY - supportY : 0

      curbRollRef.current +=
        (groundSample.curbRollRad - curbRollRef.current) * (1 - Math.exp(-16 * dt))
      visualSinkRef.current +=
        (groundSample.visualSinkOffset - visualSinkRef.current) * (1 - Math.exp(-16 * dt))

      // Grounded vertical suspension & downforce tracking (NO speed jumping, NO ramp bounce)
      let nextVy = rbVel.y
      const downforceG = 8.5 + Math.abs(newFwdSpeed) * 0.28

      if (supportY > -900) {
        const slopeAngle = Math.max(
          -0.46,
          Math.min(0.46, Math.atan2(frontGroundY - rearGroundY, 3.0)),
        )
        const targetCenterY = supportY + groundOffsetY
        const sinkDepth = targetCenterY - curT.y

        if (sinkDepth > 0.025) {
          // Immediately pop car out if wheels/hull ever dipped below road/curb/ramp plane
          rb.setTranslation({ x: curT.x, y: targetCenterY + 0.006, z: curT.z }, true)
          isAirborneRef.current = false
          airTimeRef.current = 0
          nextVy = Math.max(0, rbVel.y)
          rampPitchRef.current += (0 - rampPitchRef.current) * (1 - Math.exp(-16 * dt))
        } else if (heightAboveGround > 0.26) {
          // Dropping cleanly down off an elevated ramp ledge under gravity + downforce (zero upward jump)
          isAirborneRef.current = true
          airTimeRef.current += dt
          nextVy = Math.min(0, rbVel.y - downforceG * dt)
          const dropPitch = Math.max(-0.18, Math.min(0.24, -nextVy * 0.025))
          rampPitchRef.current += (dropPitch - rampPitchRef.current) * (1 - Math.exp(-7 * dt))
        } else {
          if (isAirborneRef.current) {
            isAirborneRef.current = false
            const landedAirTime = airTimeRef.current
            if (landedAirTime >= 0.18) {
              // Firm suspension compression on touchdown with zero rebound bounce
              bodyPitchRef.current += 0.07
              impactShakeRef.current = Math.max(impactShakeRef.current, 0.1)
              racingAudio.playLanding(landedAirTime)
              sparkQueueRef.current.push({
                x: curT.x,
                y: tireBottomY,
                z: curT.z,
                kind: 'land',
              })

              if (!isLocked && countdownNum === 0) {
                const stuntBasePts = Math.round(160 + landedAirTime * 280)
                const stuntBaseNitro = Math.min(34, Math.max(14, Math.round(12 + landedAirTime * 18)))
                const award = registerComboEvent(
                  comboStateRef.current,
                  'stunt-ramp',
                  stuntBasePts,
                  stuntBaseNitro,
                  `AIR ${landedAirTime.toFixed(1)}s`,
                )
                grantNitroCharge(nitroStateRef.current, award.nitroGainPct, dynamics.nitroConfig)
                tracker.score += award.pointsAdded
                tracker.bannerText = award.banner
                tracker.bannerTimer = 1.25
                tracker.bannerSeq += 1
              }
            }
            airTimeRef.current = 0
          }

          if (onRampSurface && frontGroundY >= rearGroundY - 0.12 && newFwdSpeed > 1.5) {
            // Smoothly follow actual ramp incline without overshooting or launching upward
            const climbVy = newFwdSpeed * Math.tan(Math.max(0, slopeAngle))
            const settleCorrection = (targetCenterY - curT.y) * 14
            nextVy = Math.min(climbVy + Math.max(-3, settleCorrection), climbVy + 0.6)
            rampPitchRef.current += (-slopeAngle - rampPitchRef.current) * (1 - Math.exp(-16 * dt))
          } else {
            // Flat asphalt & subtle intersection seams: hold cleanly and seat tires flush on road
            rampPitchRef.current += (0 - rampPitchRef.current) * (1 - Math.exp(-16 * dt))
            nextVy =
              sinkDepth > 0.002
                ? Math.min(4.5, sinkDepth * 18)
                : heightAboveGround > 0.005
                  ? Math.max(-8, (targetCenterY - curT.y) * 14)
                  : Math.min(0, rbVel.y)
          }
        }
      } else {
        nextVy = Math.min(0, rbVel.y - downforceG * dt)
      }

      const isAirborne = isAirborneRef.current

      // Process any bent road signs & street poles since last frame
      const poleQueue = pendingPoleSmashRef.current
      while (poleQueue.length > 0) {
        const hitPole = poleQueue.shift()!
        const basePts = hitPole.kind === 'lamp' || hitPole.kind === 'signal' ? 75 : 50
        const poleLabel =
          hitPole.kind === 'lamp'
            ? 'STREET LIGHT'
            : hitPole.kind === 'signal'
              ? 'SIGNAL POLE'
              : hitPole.kind === 'chevron'
                ? 'CHEVRON SIGN'
                : hitPole.kind === 'curve-sign'
                  ? 'CURVE SIGN'
                  : hitPole.kind === 'no-parking'
                    ? 'NO PARKING SIGN'
                    : 'SIGN SMASH'
        const award = registerComboEvent(
          comboStateRef.current,
          'pole',
          basePts,
          7,
          poleLabel,
          false,
        )
        grantNitroCharge(nitroStateRef.current, award.nitroGainPct, dynamics.nitroConfig)
        tracker.score += award.pointsAdded
        tracker.bannerText = award.banner
        tracker.bannerTimer = 1.0
        tracker.bannerSeq += 1
        impactShakeRef.current = Math.max(impactShakeRef.current, 0.12)
        const prevGlassStage = damageRig.glassStage
        triggerWorldImpactDamage(
          damageRig,
          poseRef.current,
          headingRef.current,
          { x: hitPole.pos[0], y: hitPole.pos[1], z: hitPole.pos[2] },
          hitPole.speed * 0.72,
        )
        racingAudio.playPoleSmash(hitPole.kind, hitPole.speed)
        if (damageRig.glassStage > prevGlassStage) {
          racingAudio.playGlassCrack(damageRig.glassStage === 2)
        }
        // Subtle metallic crunch thud (~6% speed scrub) without stalling the car
        vx *= 0.94
        vz *= 0.94
      }

      // Keep physics collider strictly level (yaw only) & sync visual car group on the exact same frame
      scratchEuler.set(0, headingRef.current, 0)
      scratchQuat.setFromEuler(scratchEuler)
      rb.setRotation(
        { x: scratchQuat.x, y: scratchQuat.y, z: scratchQuat.z, w: scratchQuat.w },
        true,
      )
      const isStandstill =
        !airborneNow &&
        newFwdSpeed === 0 &&
        newLeftSpeed === 0 &&
        (isLocked || Math.abs(throttle) < 0.05) &&
        !nitroStep.active
      if (isStandstill && supportY > -900 && Math.abs(heightAboveGround) < 0.06) {
        // Hold zero velocity & gravity at standstill so zero-friction ground/curbs never induce slope creep
        rb.setGravityScale(0, true)
        rb.setLinvel({ x: 0, y: 0, z: 0 }, true)
        rb.setAngvel({ x: 0, y: 0, z: 0 }, true)
      } else {
        rb.setGravityScale(1, true)
        rb.setLinvel({ x: vx, y: nextVy, z: vz }, true)
      }

      // Apply Nitro boost physically in the car's actual forward direction via Rapier addForce()
      // (resetForces every step guarantees forces never accumulate infinitely across frames)
      rb.resetForces(true)
      if (nitroStep.active && !airborneNow && !isLocked && nitroStep.accelBonusMs2 > 0) {
        const speedHeadroom = Math.max(0, Math.min(1, (activeMaxForward - newFwdSpeed) / 4.0))
        if (speedHeadroom > 0.01) {
          const forceMag = rb.mass() * nitroStep.accelBonusMs2 * speedHeadroom
          rb.addForce({ x: newFwdX * forceMag, y: 0, z: newFwdZ * forceMag }, true)
        }
      }

      const t = rb.translation()
      scratchPos.set(t.x, t.y - groundOffsetY, t.z)
      poseRef.current = { x: t.x, y: t.y, z: t.z, yaw: headingRef.current }
      playerWorldPosRef.current.x = t.x
      playerWorldPosRef.current.y = t.y
      playerWorldPosRef.current.z = t.z

      if (playerVisualRef.current) {
        playerVisualRef.current.position.set(t.x, t.y, t.z)
        playerVisualRef.current.quaternion.copy(scratchQuat)
      }

      // Track distance, laps, race position, and near-miss/overtake scoring
      const frameSpeed = Math.hypot(vx, vz)
      if (countdownNum === 0) {
        tracker.distanceMeters += frameSpeed * dt
      }

      if (!curveSamplesRef.current) {
        curveSamplesRef.current = trackCurve.getSpacedPoints(TRACK_PROGRESS_SEGMENTS)
      }
      const curCurveT = projectTrackProgress(curveSamplesRef.current, scratchPos.x, scratchPos.z)
      let dCurveT = curCurveT - tracker.lastCurveT
      if (!track.isPointToPoint) {
        if (dCurveT > 0.5) dCurveT -= 1
        if (dCurveT < -0.5) dCurveT += 1
      }
      tracker.cumulativeProgress = track.isPointToPoint
        ? (curCurveT - track.startLineT) / Math.max(0.1, 0.985 - track.startLineT)
        : tracker.cumulativeProgress + dCurveT
      tracker.lastCurveT = curCurveT

      const raceElapsedNow = Math.max(
        0,
        tracker.elapsed - (selectedMode === 'race' ? RACE_COUNTDOWN_TOTAL_SEC : 0),
      )

      if (selectedMode === 'race') {
        if (track.isPointToPoint) {
          tracker.lap = 1
          if (!tracker.raceFinished && curCurveT >= 0.985) {
            tracker.raceFinished = true
            tracker.finishTimeSec = raceElapsedNow
            tracker.score += 500
            racingAudio.playLapChime(true)
          }
        } else {
          const computedLap = Math.min(
            RACE_TOTAL_LAPS,
            Math.max(1, Math.floor(Math.max(0, tracker.cumulativeProgress)) + 1),
          )
          if (computedLap > tracker.lap && !tracker.raceFinished) {
            tracker.lap = computedLap
            tracker.bannerText =
              tracker.lap === RACE_TOTAL_LAPS ? 'FINAL LAP!' : `LAP ${tracker.lap}!`
            tracker.bannerTimer = 1.5
            tracker.bannerSeq += 1
            racingAudio.playLapChime(false)
          }
          if (!tracker.raceFinished && tracker.cumulativeProgress >= RACE_TOTAL_LAPS) {
            tracker.raceFinished = true
            tracker.finishTimeSec = raceElapsedNow
            tracker.score += 500
            racingAudio.playLapChime(true)
          }
        }
      } else if (!track.isPointToPoint && tracker.lastCurveT < 0.18 && dCurveT < -0.5) {
        tracker.lap += 1
      }

      let racePosition = 1
      const trafficList = trafficStatesRef.current
      const playerTotalProgress = tracker.cumulativeProgress
      playerRaceProgressRef.current = playerTotalProgress

      const standingsList: RacerStanding[] = []
      if (selectedMode === 'race') {
        standingsList.push({
          id: 'player',
          name: vehicle.name,
          colorHex: '#ef4444',
          isPlayer: true,
          position: 1,
          lap: tracker.lap,
          totalProgress: playerTotalProgress,
          finished: tracker.raceFinished,
          finishTimeSec: tracker.finishTimeSec,
        })
      }

      for (let i = 0; i < trafficList.length; i++) {
        const tr = trafficList[i]
        if (!tr) continue
        if (tr.cooldown > 0) tr.cooldown = Math.max(0, tr.cooldown - dt)

        const relX = tr.x - scratchPos.x
        const relZ = tr.z - scratchPos.z
        const dist = Math.hypot(relX, relZ)
        const fwdDot = relX * newFwdX + relZ * newFwdZ
        const latSigned = relX * newLeftX + relZ * newLeftZ
        let passEntry = passHornRef.current.get(tr.id)
        if (!passEntry) {
          passEntry = { prevFwdDot: fwdDot, cooldownUntil: 1.8, wasAhead: false, contactUntil: 0 }
          passHornRef.current.set(tr.id, passEntry)
        } else {
          const crossedPlane =
            passEntry.prevFwdDot * fwdDot <= 0 && Math.abs(passEntry.prevFwdDot - fwdDot) > 0.15
          if (
            countdownNum === 0 &&
            tracker.elapsed >= 1.8 &&
            tracker.elapsed >= passEntry.cooldownUntil &&
            dist < 5.8 &&
            Math.abs(latSigned) < 4.8 &&
            (crossedPlane || (tr.oncoming && dist < 5.0))
          ) {
            passEntry.cooldownUntil = tracker.elapsed + 3.0
            racingAudio.playCarHorn({
              reason: 'pass',
              pan: Math.max(-0.85, Math.min(0.85, -latSigned / 5)),
              slotSeed: i,
            })
            racingAudio.playPassWhoosh()
          }
          passEntry.prevFwdDot = fwdDot
        }

        if (selectedMode === 'race') {
          standingsList.push({
            id: tr.id,
            name: tr.name,
            colorHex: tr.colorHex,
            isPlayer: false,
            position: 1,
            lap: tr.lap,
            totalProgress: tr.totalProgress,
            finished: tr.finished,
            finishTimeSec: tr.finishTimeSec,
          })
        }

        // Score only clean passes: the car must go from ahead of the player to behind, side by side,
        // without recent contact. Being overtaken, tailgating or crashing earns nothing.
        let passedCar = false
        if (fwdDot > 3) {
          passEntry.wasAhead = dist < 40
        } else if (fwdDot < 0) {
          passedCar = passEntry.wasAhead && fwdDot > -8 && Math.abs(latSigned) < 4.4
          passEntry.wasAhead = false
        }

        if (countdownNum === 0 && !tracker.raceFinished && frameSpeed >= 10 && tr.cooldown === 0) {
          if (passedCar && tracker.elapsed >= passEntry.contactUntil) {
            tr.cooldown = 2.4
            tracker.nearMisses += 1
            racingAudio.playPassWhoosh()
            const basePts = frameSpeed >= 25 ? 150 : 100
            const baseNitro = selectedMode === 'wrong-side' ? 16 : 12
            const label = selectedMode === 'wrong-side' ? 'NEAR MISS' : 'OVERTAKE'
            const award = registerComboEvent(
              comboStateRef.current,
              selectedMode === 'wrong-side' ? 'near-miss' : 'overtake',
              basePts,
              baseNitro,
              label,
            )
            grantNitroCharge(nitroStateRef.current, award.nitroGainPct, dynamics.nitroConfig)
            tracker.score += award.pointsAdded
            tracker.bannerText = award.banner
            tracker.bannerTimer = 1.05
            tracker.bannerSeq += 1
          }
        }
      }

      if (selectedMode === 'race' && standingsList.length > 0) {
        standingsList.sort((a, b) => {
          if (a.finished && b.finished) {
            return (a.finishTimeSec ?? 9999) - (b.finishTimeSec ?? 9999)
          }
          if (a.finished) return -1
          if (b.finished) return 1
          return b.totalProgress - a.totalProgress
        })
        standingsList.forEach((entry, idx) => {
          entry.position = idx + 1
          if (entry.isPlayer) {
            racePosition = entry.position
          }
        })
        if (tracker.raceFinished && tracker.bannerText === null) {
          tracker.bannerText =
            racePosition === 1
              ? '1ST PLACE VICTORY!'
              : racePosition <= 3
                ? `${racePosition}${racePosition === 2 ? 'ND' : 'RD'} PLACE PODIUM!`
                : `FINISHED P${racePosition}!`
          tracker.bannerTimer = 2.5
          tracker.bannerSeq += 1
        }
      }

      // Slip angle, visual counter-steer, drift combo cashout & N2O rewards
      const slipAngle =
        Math.abs(newFwdSpeed) > 2.5 ? Math.atan2(newLeftSpeed, Math.abs(newFwdSpeed)) : 0
      const driftDeg = Math.round(Math.abs((slipAngle * 180) / Math.PI))
      driftIntensity = isAirborne
        ? 0
        : Math.min(1, Math.max(0, (Math.abs(newLeftSpeed) - 2.3) / 8.5))

      // Rotate front tires directly with steering angle (realistic front-wheel steering)
      wheelVisualSteerRef.current +=
        (steerAngleRef.current - wheelVisualSteerRef.current) * (1 - Math.exp(-16 * dt))

      const nextKmh = Math.round(Math.hypot(vx, vz) * 3.6)
      const reportedDrift = driftDeg >= 6 && nextKmh >= 18 ? driftDeg : 0

      const driftStep = stepComboAndDrift(comboStateRef.current, {
        active: started && !isLocked && countdownNum === 0,
        driftDeg: reportedDrift,
        speedKmh: nextKmh,
        isAirborne,
        dt,
      })
      if (driftStep.milestoneNitroPct > 0) {
        grantNitroCharge(nitroStateRef.current, driftStep.milestoneNitroPct, dynamics.nitroConfig)
      }
      if (driftStep.cashedOut) {
        grantNitroCharge(nitroStateRef.current, driftStep.cashedOut.nitroGainPct, dynamics.nitroConfig)
        tracker.score += driftStep.cashedOut.pointsAdded
        tracker.bannerText = driftStep.cashedOut.banner
        tracker.bannerTimer = 1.05
        tracker.bannerSeq += 1
      }

      if (tracker.elapsed - tracker.lastEmitTime >= 0.1 || tracker.raceFinished) {
        if (tracker.elapsed - tracker.lastEmitTime >= 0.1) {
          tracker.lastEmitTime = tracker.elapsed
        }
        onModeHudChange({
          countdown: countdownNum,
          lap: tracker.lap,
          totalLaps: RACE_TOTAL_LAPS,
          position: racePosition,
          totalRacers: selectedMode === 'race' ? Math.max(5, standingsList.length) : 1,
          score: tracker.score,
          nearMisses: tracker.nearMisses,
          distanceKm: tracker.distanceMeters / 1000,
          elapsedSec: tracker.finishTimeSec ?? raceElapsedNow,
          bannerText: tracker.bannerText,
          bannerSeq: tracker.bannerSeq,
          raceFinished: tracker.raceFinished,
          damagePct: tracker.damagePct,
          carWrecked: tracker.carWrecked,
          bestCombo: comboStateRef.current.bestCombo,
          standings: standingsList,
        })
      }

      // Keep chassis flat during turns (no exaggerated body bend); subtle throttle/brake pitch only
      targetRoll = 0
      targetPitch = nitroStep.active
        ? -0.028
        : accelInput > 0
          ? -0.018
          : accelInput < 0
            ? 0.044
            : 0

      nitroTailRef.current.active = nitroStep.active
      nitroTailRef.current.strength = nitroStep.strength
      if (nitroEmitRef.current) {
        nitroEmitRef.current.active = nitroStep.active
        nitroEmitRef.current.strength = nitroStep.strength
        nitroEmitRef.current.carPos.set(t.x, t.y, t.z)
        nitroEmitRef.current.carYaw = headingRef.current
        nitroEmitRef.current.velX = vx
        nitroEmitRef.current.velY = nextVy
        nitroEmitRef.current.velZ = vz
        nitroEmitRef.current.exhaustOffsets = vehicle.exhaustOffsets
      }

      if (
        nextKmh !== lastReportedRef.current.speed ||
        reportedDrift !== lastReportedRef.current.drift
      ) {
        lastReportedRef.current = { speed: nextKmh, drift: reportedDrift }
        onTelemetryChange(nextKmh, reportedDrift)
      }

      const rawInputForGauge = readMergedDriveInput(keys)
      const isBrakingNow =
        countdownNum > 0 ||
        tracker.raceFinished ||
        rawInputForGauge.handbrake ||
        (rawInputForGauge.throttle < -0.05 && newFwdSpeed > 0.6)
      const isReversingNow =
        !isLocked && rawInputForGauge.throttle < -0.05 && newFwdSpeed <= 0.6
      brakingActiveRef.current = isBrakingNow
      reversingActiveRef.current = isReversingNow
      updateVehicleLightsMaterials(lightsRig, {
        braking: isBrakingNow,
        reversing: isReversingNow,
      })

      const gearState = computeGearAndRpm(
        newFwdSpeed,
        nextKmh,
        rawInputForGauge.throttle,
        countdownNum > 0,
        tracker.elapsed,
        rpmRef.current,
        dt,
        gearRef.current,
        dynamics.topSpeedKmh,
      )
      rpmRef.current = gearState.rpm
      gearRef.current = gearState.gear
      liveHudTelemetry.player.x = poseRef.current.x
      liveHudTelemetry.player.z = poseRef.current.z
      liveHudTelemetry.player.yaw = headingRef.current
      liveHudTelemetry.player.speedKmh = nextKmh
      liveHudTelemetry.player.gear = gearState.gear
      liveHudTelemetry.player.rpm = gearState.rpm
      liveHudTelemetry.player.driftDeg = reportedDrift
      liveHudTelemetry.nitro.percent = Math.round(nitroStateRef.current.amount)
      liveHudTelemetry.nitro.active = nitroStep.active
      liveHudTelemetry.nitro.fromPad = nitroStep.padActive
      liveHudTelemetry.nitro.cooldown = nitroStep.cooldownActive
      liveHudTelemetry.nitro.emptyFlash = nitroStep.emptyFlash
      liveHudTelemetry.nitro.strength = nitroStep.strength
      liveHudTelemetry.nitro.gainFlash = comboStateRef.current.gainFlash
      liveHudTelemetry.combo.multiplier = comboStateRef.current.multiplier
      liveHudTelemetry.combo.timerRatio =
        comboStateRef.current.timerSec / DEFAULT_COMBO_CONFIG.comboWindowSec
      liveHudTelemetry.combo.activeDriftPts = comboStateRef.current.driftActive
        ? comboStateRef.current.driftPendingPts
        : 0
      liveHudTelemetry.combo.actionLabel = comboStateRef.current.actionLabel

      racingAudio.updateFrame({
        active: started && !tracker.raceFinished,
        vehicleId,
        rpm: gearState.rpm,
        gear: gearState.gear,
        throttle: rawInputForGauge.throttle,
        speedKmh: nextKmh,
        driftIntensity,
        isAirborne,
        cameraMode,
        nitroActive: nitroStep.active,
        nitroStrength: nitroStep.strength,
      })

      const blips: typeof liveHudTelemetry.cars = []
      for (let i = 0; i < trafficList.length; i++) {
        const tr = trafficList[i]
        if (!tr) continue
        blips.push({
          x: tr.x,
          z: tr.z,
          colorHex: tr.colorHex,
          oncoming: tr.oncoming ?? false,
        })
      }
      liveHudTelemetry.cars = blips

      // Dynamic chase tangent: only blend velocity vector when moving forward (prevents 180 flip in reverse)
      const totalSpeed = Math.hypot(vx, vz)
      if (newFwdSpeed > 2.0 && totalSpeed > 2.0) {
        const velDirX = vx / totalSpeed
        const velDirZ = vz / totalSpeed
        scratchTangent
          .set(velDirX * 0.55 + newFwdX * 0.45, 0, velDirZ * 0.55 + newFwdZ * 0.45)
          .normalize()
        moveYaw = Math.atan2(vx, vz)
      } else {
        scratchTangent.set(newFwdX, 0, newFwdZ)
        moveYaw = headingRef.current
      }

      const persp = state.camera as {
        fov?: number
        near?: number
        updateProjectionMatrix?: () => void
      }
      const desiredNear = selectedMode === 'race' && countdownNum > 0 ? 0.2 : cameraMode === 'cockpit' ? 0.08 : 0.2
      if (persp.near !== undefined && Math.abs(persp.near - desiredNear) > 0.01) {
        persp.near = desiredNear
        persp.updateProjectionMatrix?.()
      }

      if (tracker.carWrecked) {
        wreckElapsedRef.current += rawDt
        const wt = wreckElapsedRef.current
        const orbitAngle = headingRef.current + Math.PI * 0.72 + wt * 0.42
        const radius = 6.0 + Math.min(4.0, wt * 1.35)
        const height = 2.2 + Math.min(2.6, wt * 0.9)
        scratchCamPos.set(
          scratchPos.x + Math.sin(orbitAngle) * radius,
          scratchPos.y + height,
          scratchPos.z + Math.cos(orbitAngle) * radius,
        )
        scratchLookTarget.set(scratchPos.x, scratchPos.y + 0.65, scratchPos.z)
        state.camera.position.lerp(scratchCamPos, 1 - Math.exp(-4.5 * rawDt))
        smoothLookRef.current.lerp(scratchLookTarget, 1 - Math.exp(-6.5 * rawDt))
        state.camera.lookAt(smoothLookRef.current)
        if (persp.fov !== undefined && Math.abs(persp.fov - 56) > 0.2) {
          persp.fov += (56 - persp.fov) * (1 - Math.exp(-4 * rawDt))
          persp.updateProjectionMatrix?.()
        }
      } else if (selectedMode === 'race' && countdownNum > 0) {
        // Panoramic grid flyby showcasing all 5 lined-up racers during 1 - 2 - 3 countdown
        const p = Math.min(1, tracker.elapsed / RACE_COUNTDOWN_TOTAL_SEC)
        const camGridT = getGridProgressSlots(trackCurve.getLength(), track).camMid
        const gridMidPt = trackCurve.getPointAt(camGridT)
        const gridTan = trackCurve.getTangentAt(camGridT).normalize()
        const gridSide = scratchRight.crossVectors(WORLD_UP, gridTan).normalize()

        const desiredCamX = scratchPos.x - newFwdX * 7.1
        const desiredCamY = scratchPos.y + 2.65
        const desiredCamZ = scratchPos.z - newFwdZ * 7.1

        if (p < 0.62) {
          // Stage 1 (count 1 -> 2): elevated wide front-3/4 glide looking down the entire 5-car grid
          const q = p / 0.62
          const easeQ = q * q * (3 - 2 * q)
          const aheadDist = 26 - easeQ * 14
          const lateralDist = 6.2 - easeQ * 0.4
          const camH = 4.2 - easeQ * 0.6

          scratchCamPos
            .copy(gridMidPt)
            .addScaledVector(gridTan, aheadDist)
            .addScaledVector(gridSide, lateralDist)
            .addScaledVector(WORLD_UP, camH)

          scratchLookTarget
            .copy(gridMidPt)
            .addScaledVector(gridTan, -4 * easeQ)
            .addScaledVector(WORLD_UP, 0.9)
        } else {
          // Stage 2 (count 3 -> GO!): smooth sweep back behind player into racing chase view
          const q = (p - 0.62) / 0.38
          const easeQ = q * q * (3 - 2 * q)
          const midCam = new Vector3()
            .copy(gridMidPt)
            .addScaledVector(gridTan, 12)
            .addScaledVector(gridSide, 5.8)
            .addScaledVector(WORLD_UP, 3.6)

          const chaseEnd = new Vector3(desiredCamX, desiredCamY, desiredCamZ)
          scratchCamPos.lerpVectors(midCam, chaseEnd, easeQ)
          // Slight outward arc so camera sweeps gracefully around the side of the pack
          scratchCamPos.addScaledVector(gridSide, Math.sin(easeQ * Math.PI) * 5.2)
          scratchCamPos.y += Math.sin(easeQ * Math.PI) * 1.4

          const gridLook = new Vector3()
            .copy(gridMidPt)
            .addScaledVector(gridTan, -4)
            .addScaledVector(WORLD_UP, 0.9)
          const chaseLook = new Vector3(
            scratchPos.x + newFwdX * 4.2,
            scratchPos.y + 1.15,
            scratchPos.z + newFwdZ * 4.2,
          )
          scratchLookTarget.lerpVectors(gridLook, chaseLook, easeQ)
        }

        const persp = state.camera as { fov?: number; updateProjectionMatrix?: () => void }
        if (persp.fov !== undefined && Math.abs(persp.fov - 50) > 0.2) {
          persp.fov += (50 - persp.fov) * (1 - Math.exp(-6 * dt))
          persp.updateProjectionMatrix?.()
        }

        state.camera.position.copy(scratchCamPos)
        smoothLookRef.current.copy(scratchLookTarget)
        state.camera.lookAt(smoothLookRef.current)
      } else if (cameraMode === 'cockpit') {
        // Inside-Car Driver POV: wide FOV panoramic cockpit behind windshield & steering wheel
        impactShakeRef.current = Math.max(0, impactShakeRef.current - dt * 0.55)
        cockpitSuspEuler.set(
          bodyPitchRef.current + rampPitchRef.current,
          0,
          bodyRollRef.current + curbRollRef.current,
        )
        cockpitSuspQuat.setFromEuler(cockpitSuspEuler).premultiply(scratchQuat)

        scratchCamPos.copy(cockpitAnchor).applyQuaternion(cockpitSuspQuat).add(t)
        scratchCamPos.y += visualSinkRef.current
        if (nitroStep.active) {
          scratchCamPos.y += Math.sin(state.clock.elapsedTime * 48) * 0.009 * nitroStep.strength
        }

        // Look slightly level through the wide windshield with smooth apex gaze
        const apexLookX = wheelVisualSteerRef.current * 2.8
        scratchLookTarget
          .set(cockpitAnchor.x + apexLookX, cockpitAnchor.y - 0.05, cockpitAnchor.z + 24)
          .applyQuaternion(cockpitSuspQuat)
          .add(t)
        scratchLookTarget.y += visualSinkRef.current

        const targetFov =
          78 + Math.min(9, (totalSpeed / 58) * 9) + (nitroStep.active ? 5.5 * nitroStep.strength : 0)
        if (persp.fov !== undefined && Math.abs(persp.fov - targetFov) > 0.15) {
          persp.fov += (targetFov - persp.fov) * (1 - Math.exp(-6 * dt))
          persp.updateProjectionMatrix?.()
        }

        state.camera.position.copy(scratchCamPos)
        smoothLookRef.current.copy(scratchLookTarget)
        state.camera.lookAt(scratchLookTarget)
      } else {
        // Real gaming exterior cameras: Action Chase (1) or Pro Wide Track (2)
        // Smooth polar-arc camera yaw around the car prevents chord-cutting & turn stutter
        const isWide = cameraMode === 'wide'
        smoothChasePivotRef.current.copy(scratchPos)

        let desiredCamYaw = headingRef.current
        if (newFwdSpeed > 1.8 && totalSpeed > 1.8) {
          let driftOffset = moveYaw - headingRef.current
          while (driftOffset > Math.PI) driftOffset -= Math.PI * 2
          while (driftOffset < -Math.PI) driftOffset += Math.PI * 2
          desiredCamYaw = headingRef.current + driftOffset * 0.36
        }
        let camYawDiff = desiredCamYaw - camYawRef.current
        while (camYawDiff > Math.PI) camYawDiff -= Math.PI * 2
        while (camYawDiff < -Math.PI) camYawDiff += Math.PI * 2
        const yawFollowRate = isWide ? 7.2 : 8.4
        camYawRef.current += camYawDiff * (1 - Math.exp(-yawFollowRate * dt))

        scratchTangent.set(Math.sin(camYawRef.current), 0, Math.cos(camYawRef.current))

        // Impact shake + subtle high-boost tremble during active nitro surge
        impactShakeRef.current = Math.max(0, impactShakeRef.current - dt * 0.5)
        const boostShakeAmp = nitroStep.active ? 0.028 * nitroStep.strength : 0
        const shakeAmp = impactShakeRef.current * 0.45 + boostShakeAmp
        const shakeX = shakeAmp > 0.002 ? Math.sin(state.clock.elapsedTime * 42) * shakeAmp : 0
        const shakeY = shakeAmp > 0.002 ? Math.cos(state.clock.elapsedTime * 51) * shakeAmp * 0.65 : 0

        const boostBackOffset = nitroStep.active ? 0.52 * nitroStep.strength : 0
        const backDist = isWide
          ? -9.2 - Math.min(1.8, totalSpeed * 0.03) - boostBackOffset
          : -6.7 - Math.min(1.3, totalSpeed * 0.024) - boostBackOffset
        const camHeight = isWide ? 3.55 : 2.45
        const lookAhead = isWide ? 6.2 : 4.4
        const lookHeight = isWide ? 1.25 : 1.15

        scratchCamPos
          .copy(smoothChasePivotRef.current)
          .addScaledVector(scratchTangent, backDist)
          .addScaledVector(WORLD_UP, camHeight)
        scratchCamPos.x += shakeX
        scratchCamPos.y += shakeY

        scratchLookTarget
          .copy(smoothChasePivotRef.current)
          .addScaledVector(scratchTangent, lookAhead)
          .addScaledVector(WORLD_UP, lookHeight)

        const baseFov = isWide ? 56 : 50
        const targetFov =
          baseFov +
          Math.min(18, (totalSpeed / 58) * 18) +
          (nitroStep.active ? 6.5 * nitroStep.strength : 0)
        if (persp.fov !== undefined && Math.abs(persp.fov - targetFov) > 0.15) {
          persp.fov += (targetFov - persp.fov) * (1 - Math.exp(-5 * dt))
          persp.updateProjectionMatrix?.()
        }

        state.camera.position.copy(scratchCamPos)
        smoothLookRef.current.copy(scratchLookTarget)
        state.camera.lookAt(smoothLookRef.current)
      }
    }

    // Smooth suspension body roll, throttle/brake weight transfer pitch & road slope on visual mesh only
    bodyRollRef.current += (targetRoll - bodyRollRef.current) * (1 - Math.exp(-10 * dt))
    bodyPitchRef.current += (targetPitch - bodyPitchRef.current) * (1 - Math.exp(-9 * dt))

    if (suspensionGroupRef.current) {
      suspensionGroupRef.current.position.y = visualSinkRef.current
      suspensionGroupRef.current.rotation.order = 'YXZ'
      suspensionGroupRef.current.rotation.y = 0
      suspensionGroupRef.current.rotation.z = bodyRollRef.current + curbRollRef.current
      suspensionGroupRef.current.rotation.x = bodyPitchRef.current + rampPitchRef.current
    }

    // Spin wheels & steer front tires + steering wheel
    wheelSpinRef.current += (currentSpeedRef.current / vehicle.wheelRadius) * dt
    const visualSteer = wheelVisualSteerRef.current
    if (parts.fl) {
      parts.fl.rotation.y = visualSteer
      parts.fl.rotation.x = wheelSpinRef.current
    }
    if (parts.fr) {
      parts.fr.rotation.y = visualSteer
      parts.fr.rotation.x = wheelSpinRef.current
    }
    if (parts.rl) parts.rl.rotation.x = wheelSpinRef.current
    if (parts.rr) parts.rr.rotation.x = wheelSpinRef.current
    holdWheelsToRoad(parts, bodyRollRef.current, bodyPitchRef.current)
    if (parts.steeringWheel) parts.steeringWheel.rotation.z = -visualSteer * 2.2

    // Update rear-tire smoke & skid mark emitter
    const carYawNow = poseRef.current.yaw
    const fwdXNow = Math.sin(carYawNow)
    const fwdZNow = Math.cos(carYawNow)
    const leftXNow = Math.cos(carYawNow)
    const leftZNow = -Math.sin(carYawNow)
    const emit = driftEmitRef.current
    if (emit) {
      emit.active = driftIntensity > 0.15
      emit.intensity = driftIntensity
      emit.velX = velXZRef.current.x
      emit.velZ = velXZRef.current.z
      emit.moveYaw = moveYaw
      emit.rearLeft.set(
        scratchPos.x - fwdXNow * 1.34 + leftXNow * 0.8,
        scratchPos.y,
        scratchPos.z - fwdZNow * 1.34 + leftZNow * 0.8,
      )
      emit.rearRight.set(
        scratchPos.x - fwdXNow * 1.34 - leftXNow * 0.8,
        scratchPos.y,
        scratchPos.z - fwdZNow * 1.34 - leftZNow * 0.8,
      )
    }

    // Texel-snap directional shadow frustum to eliminate shadow edge shimmer while moving
    const shadowTexel = 150 / 2048
    const snapX = Math.round(scratchPos.x / shadowTexel) * shadowTexel
    const snapZ = Math.round(scratchPos.z / shadowTexel) * shadowTexel
    sunTarget.position.set(snapX, 0, snapZ)
    sunTarget.updateMatrixWorld()
    if (sunLightRef.current) {
      const sunOffset =
        track.isTunnelCircuit || track.isBlossomCircuit ? DAY_SUN_OFFSET : DUSK_SUN_OFFSET
      sunLightRef.current.position.set(
        snapX + sunOffset[0],
        sunOffset[1],
        snapZ + sunOffset[2],
      )
    }
  })

  if (!started) {
    return (
      <>
        <group
          ref={autoCarRef as React.RefObject<never>}
          position={[poseRef.current.x, poseRef.current.y, poseRef.current.z]}
          rotation={[0, poseRef.current.yaw, 0]}
        >
          <group ref={suspensionGroupRef as React.RefObject<never>}>
            <primitive object={displayScene} />
            <VehicleLights
              anchors={lightsRig.anchors}
              brakingRef={brakingActiveRef}
              reversingRef={reversingActiveRef}
            />
            <NitroTailFlames activeRef={nitroTailRef} exhaustOffsets={vehicle.exhaustOffsets} />
            <SeatedDriver
              steerAngleRef={steerAngleRef}
              seatPosition={vehicle.driverSeat.position}
              seatScale={vehicle.driverSeat.scale}
            />
          </group>
        </group>

        <RigidBody
          key={`auto-col-${vehicle.id}`}
          ref={autoColliderRef}
          type="kinematicPosition"
          colliders={false}
          friction={0}
          frictionCombineRule={CoefficientCombineRule.Min}
          position={[poseRef.current.x, poseRef.current.y, poseRef.current.z]}
          rotation={[0, poseRef.current.yaw, 0]}
        >
          <ConvexHullCollider args={[hulls.lower]} />
          <ConvexHullCollider args={[hulls.mid]} />
          <ConvexHullCollider args={[hulls.upper]} />
        </RigidBody>
      </>
    )
  }

  return (
    <>
      <group
        ref={playerVisualRef as React.RefObject<never>}
        position={[poseRef.current.x, poseRef.current.y, poseRef.current.z]}
        rotation={[0, poseRef.current.yaw, 0]}
      >
        <group ref={suspensionGroupRef as React.RefObject<never>}>
          <primitive object={displayScene} />
          <VehicleLights
            anchors={lightsRig.anchors}
            brakingRef={brakingActiveRef}
            reversingRef={reversingActiveRef}
          />
          <NitroTailFlames activeRef={nitroTailRef} exhaustOffsets={vehicle.exhaustOffsets} />
          <group visible={cameraMode !== 'cockpit'}>
            <SeatedDriver
              steerAngleRef={steerAngleRef}
              seatPosition={vehicle.driverSeat.position}
              seatScale={vehicle.driverSeat.scale}
            />
          </group>
        </group>
      </group>

      <RigidBody
        key={vehicle.id}
        name="player-vehicle"
        ref={bodyRef}
        type="dynamic"
        ccd
        colliders={false}
        enabledRotations={[false, true, false]}
        linearDamping={0}
        friction={0}
        frictionCombineRule={CoefficientCombineRule.Min}
        restitution={0}
        position={[poseRef.current.x, poseRef.current.y, poseRef.current.z]}
        rotation={[0, poseRef.current.yaw, 0]}
        onCollisionEnter={({ other }) => {
          if (!started) return
          const otherBody = other.rigidBody
          const otherSurf = getColliderSurface(other.collider)
          if (otherSurf === 'road' || otherSurf === 'sidewalk' || otherSurf === 'ramp') return

          const otherName = other.rigidBodyObject?.name ?? ''
          const isCarCrash = otherName.startsWith('traffic-car-')
          const speedNow = Math.hypot(velXZRef.current.x, velXZRef.current.z)
          const now = performance.now() / 1000

          const applyPlayerDamage = (rawDelta: number, blastPos: { x: number; y: number; z: number }) => {
            if (selectedMode === 'race') return
            const tracker = modeTrackerRef.current
            if (tracker.carWrecked || tracker.raceFinished) return
            if (now - lastDamageTimeRef.current < 0.35) return
            const dmgAdd = Math.max(1, Math.round(rawDelta))
            lastDamageTimeRef.current = now
            tracker.damagePct = Math.min(100, tracker.damagePct + dmgAdd)
            if (tracker.damagePct >= 100) {
              tracker.carWrecked = true
              tracker.raceFinished = true
              tracker.finishTimeSec = tracker.elapsed
              tracker.bannerText = 'CAR DESTROYED!'
              tracker.bannerTimer = 2.2
              tracker.bannerSeq += 1
              impactShakeRef.current = Math.max(impactShakeRef.current, 0.48)
              explosionRef.current = {
                x: blastPos.x,
                y: blastPos.y,
                z: blastPos.z,
                seq: explosionRef.current.seq + 1,
              }
              charWreckedCar(damageRig)
              racingAudio.playExplosion()
              if (bodyRef.current) {
                const curV = bodyRef.current.linvel()
                bodyRef.current.setLinvel(
                  { x: curV.x * 0.15, y: 2.6, z: curV.z * 0.15 },
                  true,
                )
                bodyRef.current.setAngvel({ x: 0.45, y: 1.4, z: -0.35 }, true)
              }
            }
            onModeHudChange({
              countdown: 0,
              lap: tracker.lap,
              totalLaps: RACE_TOTAL_LAPS,
              position: tracker.bestFinishPos,
              totalRacers: 1,
              score: tracker.score,
              nearMisses: tracker.nearMisses,
              distanceKm: tracker.distanceMeters / 1000,
              elapsedSec: tracker.finishTimeSec ?? tracker.elapsed,
              bannerText: tracker.bannerText,
              bannerSeq: tracker.bannerSeq,
              raceFinished: tracker.raceFinished,
              damagePct: tracker.damagePct,
              carWrecked: tracker.carWrecked,
              bestCombo: comboStateRef.current.bestCombo,
              standings: [],
            })
          }

          if (isCarCrash && otherBody) {
            const contactEntry = passHornRef.current.get(otherName.slice('traffic-car-'.length))
            if (contactEntry) contactEntry.contactUntil = modeTrackerRef.current.elapsed + 1.5

            // Two-car accident: preserve driving momentum and laterally deflect smoothly out of contact
            const pPos = bodyRef.current ? bodyRef.current.translation() : poseRef.current
            const bPos = otherBody.translation()
            const dx = pPos.x - bPos.x
            const dz = pPos.z - bPos.z
            const dist = Math.hypot(dx, dz) || 1
            const nx = dx / dist
            const nz = dz / dist

            const fwdXNow = Math.sin(poseRef.current.yaw)
            const fwdZNow = Math.cos(poseRef.current.yaw)
            const leftXNow = Math.cos(poseRef.current.yaw)
            const leftZNow = -Math.sin(poseRef.current.yaw)
            const leftDot = nx * leftXNow + nz * leftZNow
            const latDir = Math.abs(leftDot) > 0.2 ? Math.sign(leftDot) : 1
            const pushX = leftXNow * latDir * 5.4 + nx * 1.4
            const pushZ = leftZNow * latDir * 5.4 + nz * 1.4
            const impactAlignment = Math.abs(nx * fwdXNow + nz * fwdZNow)
            const speedRetention = Math.max(0.68, 0.96 - impactAlignment * 0.24)
            const preservedFwd = currentSpeedRef.current * speedRetention

            carImpactPreserveRef.current = {
              fwdSpeed: preservedFwd,
              pushVx: pushX,
              pushVz: pushZ,
              yawKick: latDir * -0.09,
              until: now + 0.08,
            }
            if (bodyRef.current && speedNow > 3) {
              bodyRef.current.setLinvel(
                {
                  x: fwdXNow * preservedFwd + pushX,
                  y: bodyRef.current.linvel().y,
                  z: fwdZNow * preservedFwd + pushZ,
                },
                true,
              )
            }
            if (now - lastCrashSparkRef.current > 0.22) {
              lastCrashSparkRef.current = now
              impactShakeRef.current = Math.max(impactShakeRef.current, 0.14)
              const midPt = {
                x: (pPos.x + bPos.x) * 0.5,
                y: pPos.y + 0.55,
                z: (pPos.z + bPos.z) * 0.5,
              }
              const prevGlassStage = damageRig.glassStage
              triggerWorldImpactDamage(
                damageRig,
                pPos,
                poseRef.current.yaw,
                midPt,
                Math.max(speedNow, 12),
              )
              racingAudio.playCarHorn({
                reason: 'crash',
                pan: Math.max(-0.85, Math.min(0.85, -leftDot * 0.65)),
              })
              if (damageRig.glassStage > prevGlassStage) {
                racingAudio.playGlassCrack(damageRig.glassStage === 2)
              }
              const botId = otherName.slice('traffic-car-'.length)
              const botState = trafficStatesRef.current.find((t) => t && t.id === botId)
              const otherVel = botState
                ? { x: botState.vx, z: botState.vz }
                : otherBody.linvel()
              const relSpeed = Math.hypot(
                velXZRef.current.x - otherVel.x,
                velXZRef.current.z - otherVel.z,
              )
              racingAudio.playCrash(
                relSpeed * (0.45 + 0.55 * impactAlignment),
                'car',
                impactAlignment < 0.4,
              )
              const crashDamage = Math.min(
                48,
                Math.max(6, relSpeed * (0.45 + 0.55 * impactAlignment) * 0.72),
              )
              applyPlayerDamage(crashDamage, pPos)
              if (speedNow > 11 && breakComboOnCrash(comboStateRef.current)) {
                modeTrackerRef.current.bannerText = 'COMBO LOST!'
                modeTrackerRef.current.bannerTimer = 0.85
                modeTrackerRef.current.bannerSeq += 1
              }
              sparkQueueRef.current.push({
                x: midPt.x,
                y: midPt.y,
                z: midPt.z,
                kind: 'crash',
              })
            }
            return
          }

          if (speedNow > 5.5 && now - lastCrashSparkRef.current > 0.26) {
            lastCrashSparkRef.current = now
            impactShakeRef.current = Math.max(impactShakeRef.current, 0.12)
            const curPos = bodyRef.current ? bodyRef.current.translation() : poseRef.current
            const carYaw = poseRef.current.yaw
            const fX = Math.sin(carYaw)
            const fZ = Math.cos(carYaw)
            const lX = Math.cos(carYaw)
            const lZ = -Math.sin(carYaw)

            // Locate closest barrier/building hit point along car axes for accurate dents & scratches
            const rayOrigin = { x: curPos.x, y: curPos.y + 0.55, z: curPos.z }
            const probeDirs = [
              { x: fX, y: 0, z: fZ },
              { x: -fX, y: 0, z: -fZ },
              { x: lX, y: 0, z: lZ },
              { x: -lX, y: 0, z: -lZ },
            ]
            const barrierOnly = (col: {
              parent: () => { bodyType: () => number; userData?: unknown } | null
            }) =>
              col.parent()?.bodyType() === rapier.RigidBodyType.Fixed &&
              getColliderSurface(col) === 'barrier'

            let bestToi = 99
            let wallImpactSpeed = speedNow * 0.6
            let hitWorld = {
              x: curPos.x + fX * 1.4,
              y: curPos.y + 0.55,
              z: curPos.z + fZ * 1.4,
            }
            for (const d of probeDirs) {
              const h = world.castRayAndGetNormal(
                new rapier.Ray(rayOrigin, d),
                3.2,
                true,
                undefined,
                undefined,
                undefined,
                bodyRef.current ?? undefined,
                barrierOnly,
              )
              if (h && h.timeOfImpact < bestToi) {
                bestToi = h.timeOfImpact
                wallImpactSpeed = Math.abs(
                  velXZRef.current.x * h.normal.x + velXZRef.current.z * h.normal.z,
                )
                hitWorld = {
                  x: rayOrigin.x + d.x * bestToi,
                  y: rayOrigin.y,
                  z: rayOrigin.z + d.z * bestToi,
                }
              }
            }

            const prevGlassStage = damageRig.glassStage
            triggerWorldImpactDamage(damageRig, curPos, carYaw, hitWorld, speedNow)
            racingAudio.playCrash(wallImpactSpeed, 'barrier', wallImpactSpeed < speedNow * 0.4)
            if (damageRig.glassStage > prevGlassStage) {
              racingAudio.playGlassCrack(damageRig.glassStage === 2)
            }
            if (speedNow > 7) {
              const wallDamage = Math.min(28, Math.max(3, (speedNow - 5) * 0.55))
              applyPlayerDamage(wallDamage, curPos)
            }
            if (speedNow > 11 && breakComboOnCrash(comboStateRef.current)) {
              modeTrackerRef.current.bannerText = 'COMBO LOST!'
              modeTrackerRef.current.bannerTimer = 0.85
              modeTrackerRef.current.bannerSeq += 1
            }
            sparkQueueRef.current.push({
              x: hitWorld.x,
              y: hitWorld.y,
              z: hitWorld.z,
              kind: 'crash',
            })
          }
        }}
      >
        <ConvexHullCollider args={[hulls.lower]} />
        <ConvexHullCollider args={[hulls.mid]} />
        <ConvexHullCollider args={[hulls.upper]} />
      </RigidBody>
    </>
  )
}

interface SceneReadySignalProps {
  onReady: () => void
}

function SceneReadySignal({ onReady }: SceneReadySignalProps) {
  const { gl, scene, camera } = useThree()
  const firedRef = useRef(false)

  useEffect(() => {
    if (firedRef.current) return

    let raf1 = 0
    let raf2 = 0

    gl.compile(scene, camera)

    raf1 = window.requestAnimationFrame(() => {
      raf2 = window.requestAnimationFrame(() => {
        if (!firedRef.current) {
          firedRef.current = true
          onReady()
        }
      })
    })

    return () => {
      window.cancelAnimationFrame(raf1)
      window.cancelAnimationFrame(raf2)
    }
  }, [gl, scene, camera, onReady])

  return null
}

export interface TrafficRuntimeState {
  id: string
  name: string
  colorHex: string
  x: number
  z: number
  vx: number
  vz: number
  latOffset: number
  curveT: number
  speed: number
  lap: number
  totalProgress: number
  finished: boolean
  finishTimeSec: number | null
  cooldown: number
  oncoming?: boolean
}

interface TrafficCarSpec {
  id: string
  vehicleId: VehicleId
  name: string
  url: string
  paintColor: string
  accentColor: string
  initialProgress: number
  lateralOffset: number
  speed: number
  direction: 1 | -1
  weaveAmp?: number
  isRaceBot?: boolean
  isWrongSide?: boolean
  raceProfile?: RaceBotPaceProfile
}

interface TrafficCarProps extends TrafficCarSpec {
  startLineT: number
  slotIndex: number
  trackCurveRef: React.RefObject<CatmullRomCurve3 | null>
  trafficStatesRef: React.RefObject<TrafficRuntimeState[]>
  racePausedRef: React.RefObject<boolean>
  userPausedRef: React.RefObject<boolean>
  wreckSlowMoRef: React.RefObject<boolean>
  playerProgressRef: React.RefObject<number>
}

function TrafficCar({
  id,
  vehicleId,
  name,
  url,
  paintColor,
  accentColor,
  initialProgress,
  lateralOffset,
  speed,
  direction,
  weaveAmp = 0,
  isRaceBot = false,
  isWrongSide = false,
  raceProfile,
  startLineT,
  slotIndex,
  trackCurveRef,
  trafficStatesRef,
  racePausedRef,
  userPausedRef,
  wreckSlowMoRef,
  playerProgressRef,
}: TrafficCarProps) {
  const { rapier, world } = useRapier()
  const { scene } = useGLTF(url)
  const vehicleConfig = useMemo(
    () => VEHICLE_BY_ID[vehicleId] ?? VEHICLES[0],
    [vehicleId],
  )
  const rbRef = useRef<RapierRigidBody>(null)
  const visualGroupRef = useRef<Object3D>(null)
  const tiltGroupRef = useRef<Object3D>(null)
  const progressRef = useRef(initialProgress)
  const cumulativeProgressRef = useRef(
    direction === 1 ? wrappedProgressOffset(initialProgress, startLineT) : 0,
  )
  const lapRef = useRef(1)
  const finishedRef = useRef(false)
  const finishTimeRef = useRef<number | null>(null)
  const raceClockRef = useRef(0)
  const wheelSpinRef = useRef(0)
  const steerRef = useRef(0)
  const currentSpeedRef = useRef(0)
  const smoothYawRef = useRef<number | null>(null)
  const rampPitchRef = useRef(0)
  const rollRef = useRef(0)
  const pitchRef = useRef(0)
  const botYRef = useRef(0.1)
  const botVyRef = useRef(0)
  const bumpWobbleRef = useRef(0)
  const hitLateralOffsetRef = useRef(0)
  const hitLateralVelRef = useRef(0)
  const hitYawOffsetRef = useRef(0)
  const hitSpeedBoostRef = useRef(0)
  const lastBotHitAtRef = useRef(-10)
  const aiLaneOffsetRef = useRef(lateralOffset)
  const desiredLaneRef = useRef(lateralOffset)
  const aiNitroTimerRef = useRef(0)
  const aiNitroCooldownRef = useRef(2.8 + slotIndex * 1.4)
  const botNitroTailRef = useRef<{ active: boolean; strength: number }>({
    active: false,
    strength: 0,
  })

  const scratchPos = useMemo(() => new Vector3(), [])
  const scratchTangent = useMemo(() => new Vector3(), [])
  const scratchNextTangent = useMemo(() => new Vector3(), [])
  const scratchLookTangent = useMemo(() => new Vector3(), [])
  const scratchRight = useMemo(() => new Vector3(), [])
  const scratchEuler = useMemo(() => new Euler(0, 0, 0, 'YXZ'), [])
  const scratchQuat = useMemo(() => new Quaternion(), [])

  const { botDamageRig, botLightsRig, clonedScene, groundOffsetY, wheels, hulls } = useMemo(() => {
    const sourceHulls = getVehicleGeometryHulls(scene)
    const rig = prepareDamageableCar(scene, {
      primaryMat: vehicleConfig.paintMaterial,
      primaryHex: paintColor,
      accentMat: vehicleConfig.accentMaterial,
      accentHex: accentColor,
    })
    const clone = rig.rootScene
    if (!isRaceBot) {
      clone.traverse((obj) => {
        if (obj instanceof Mesh) {
          obj.castShadow = false
        }
      })
    }
    const botLights = buildVehicleLightsRig(clone, rig.clonedMaterials)
    updateVehicleLightsMaterials(botLights, {
      braking: false,
      reversing: false,
    })
    const box = new Box3().setFromObject(clone)
    const offset = Number.isFinite(box.min.y) ? -box.min.y : 0

    const found: {
      fl?: Object3D
      fr?: Object3D
      rl?: Object3D
      rr?: Object3D
      steeringWheel?: Object3D
    } = {}

    clone.traverse((obj) => {
      if (obj.name === 'Wheel_FL') {
        obj.rotation.order = 'YXZ'
        found.fl = obj
      } else if (obj.name === 'Wheel_FR') {
        obj.rotation.order = 'YXZ'
        found.fr = obj
      } else if (obj.name === 'Wheel_RL') {
        found.rl = obj
      } else if (obj.name === 'Wheel_RR') {
        found.rr = obj
      } else if (obj.name === 'Steering_Wheel') {
        found.steeringWheel = obj
      }
    })

    return {
      botDamageRig: rig,
      botLightsRig: botLights,
      clonedScene: clone,
      groundOffsetY: offset,
      wheels: found,
      hulls: sourceHulls,
    }
  }, [scene, vehicleConfig, paintColor, accentColor])

  const botBrakeRef = useRef(false)
  const botRevRef = useRef(false)
  const avoidCooldownRef = useRef((slotIndex % 6) * 0.03)

  useEffect(() => {
    return () => {
      disposeCarDamageRig(botDamageRig)
    }
  }, [botDamageRig])

  const initPose = useMemo(() => {
    const curve = trackCurveRef.current
    if (!curve) {
      return {
        position: [-130, 0.1 + groundOffsetY, 150] as [number, number, number],
        rotation: [0, Math.PI / 2, 0] as [number, number, number],
      }
    }
    const p = curve.getPointAt(initialProgress)
    const tang = curve.getTangentAt(initialProgress).normalize()
    const right = new Vector3().crossVectors(WORLD_UP, tang).normalize()
    p.addScaledVector(right, lateralOffset)
    const yaw = Math.atan2(tang.x * direction, tang.z * direction)
    return {
      position: [p.x, p.y + groundOffsetY, p.z] as [number, number, number],
      rotation: [0, yaw, 0] as [number, number, number],
    }
  }, [trackCurveRef, initialProgress, lateralOffset, direction, groundOffsetY])

  useFrame((state, rawDelta) => {
    const rb = rbRef.current
    const curve = trackCurveRef.current
    if (!rb || !curve) return

    const dt = Math.min(0.05, rawDelta) * (wreckSlowMoRef.current ? 0.25 : 1)
    if (userPausedRef.current) return
    const paused = racePausedRef.current
    if (paused) {
      raceClockRef.current = 0
      currentSpeedRef.current = 0
      progressRef.current = initialProgress
      aiLaneOffsetRef.current = lateralOffset
      hitLateralOffsetRef.current = 0
      hitLateralVelRef.current = 0
      hitYawOffsetRef.current = 0
      hitSpeedBoostRef.current = 0
      smoothYawRef.current = null
      botNitroTailRef.current.active = false
      botNitroTailRef.current.strength = 0

      curve.getPointAt(initialProgress, scratchPos)
      curve.getTangentAt(initialProgress, scratchTangent).normalize()
      scratchRight.crossVectors(WORLD_UP, scratchTangent).normalize()
      scratchPos.addScaledVector(scratchRight, lateralOffset)

      const gridYaw = Math.atan2(scratchTangent.x * direction, scratchTangent.z * direction)
      const fwdX = Math.sin(gridYaw)
      const fwdZ = Math.cos(gridYaw)
      const leftXBot = Math.cos(gridYaw)
      const leftZBot = -Math.sin(gridYaw)
      const botGround = sampleVehicleGroundSurface(
        world,
        rapier,
        rb,
        scratchPos.x,
        scratchPos.z,
        botYRef.current,
        fwdX,
        fwdZ,
        leftXBot,
        leftZBot,
      )
      const supportY = botGround.hasHit ? botGround.physicsSupportY : scratchPos.y
      botYRef.current = supportY
      botVyRef.current = 0

      scratchEuler.set(0, gridYaw, 0)
      scratchQuat.setFromEuler(scratchEuler)
      rb.setTranslation(
        { x: scratchPos.x, y: supportY + groundOffsetY, z: scratchPos.z },
        true,
      )
      rb.setRotation(
        { x: scratchQuat.x, y: scratchQuat.y, z: scratchQuat.z, w: scratchQuat.w },
        true,
      )
      if (visualGroupRef.current) {
        visualGroupRef.current.position.set(
          scratchPos.x,
          supportY + groundOffsetY,
          scratchPos.z,
        )
        visualGroupRef.current.quaternion.copy(scratchQuat)
      }
      if (!botBrakeRef.current) {
        botBrakeRef.current = true
        updateVehicleLightsMaterials(botLightsRig, { braking: true, reversing: false })
      }
      trafficStatesRef.current[slotIndex] = {
        id,
        name,
        colorHex: paintColor,
        x: scratchPos.x,
        z: scratchPos.z,
        vx: 0,
        vz: 0,
        latOffset: lateralOffset,
        curveT: initialProgress,
        speed: 0,
        lap: lapRef.current,
        totalProgress: cumulativeProgressRef.current,
        finished: finishedRef.current,
        finishTimeSec: finishTimeRef.current,
        cooldown: trafficStatesRef.current[slotIndex]?.cooldown ?? 0,
        oncoming: direction < 0,
      }
      return
    }
    raceClockRef.current += dt
    const prevT = progressRef.current
    const curveLen = Math.max(100, curve.getLength())

    // Compute true path curvature (rad/m) ahead for physical centripetal cornering limits
    const dsStep = 0.014
    const dsLook = 0.032
    const sampleT = (tVal: number) =>
      curve.closed ? ((tVal % 1) + 1) % 1 : Math.max(0, Math.min(0.998, tVal))
    curve.getTangentAt(sampleT(prevT), scratchTangent).normalize()
    curve.getTangentAt(sampleT(prevT + direction * dsStep), scratchNextTangent).normalize()
    curve.getTangentAt(sampleT(prevT + direction * dsLook), scratchLookTangent).normalize()

    const turnCross =
      (scratchTangent.x * scratchNextTangent.z - scratchTangent.z * scratchNextTangent.x) *
      direction
    const nearDot = Math.max(
      -1,
      Math.min(1, scratchTangent.x * scratchNextTangent.x + scratchTangent.z * scratchNextTangent.z),
    )
    const lookCross =
      (scratchTangent.x * scratchLookTangent.z - scratchTangent.z * scratchLookTangent.x) *
      direction
    const lookDot = Math.max(
      -1,
      Math.min(1, scratchTangent.x * scratchLookTangent.x + scratchTangent.z * scratchLookTangent.z),
    )
    const thetaNear = Math.abs(Math.atan2(turnCross, nearDot))
    const thetaLook = Math.abs(Math.atan2(lookCross, lookDot))
    const curvature = Math.max(
      thetaNear / Math.max(4, dsStep * curveLen),
      (thetaLook / Math.max(8, dsLook * curveLen)) * 0.88,
    )
    const latAccelLimit = raceProfile ? raceProfile.lateralGripMs2 : 21
    const cornerSpeedLimit =
      curvature > 0.0018 ? Math.sqrt(latAccelLimit / curvature) : 999

    // Asymmetric race AI pacing, slipstream draft & straightaway nitro bursts
    let paceOffset = 0
    let aiNitroBonus = 0
    let aiNitroActiveNow = false
    if (isRaceBot && raceProfile && !finishedRef.current && !paused) {
      const gap = cumulativeProgressRef.current - playerProgressRef.current

      // Never hand out easy victories when AI holds the lead; apply firm chase pressure behind player
      if (gap > 0.24) {
        paceOffset = -Math.min(1.8, (gap - 0.24) * 10)
      } else if (gap < -0.015) {
        const behindGap = -gap - 0.015
        paceOffset = Math.min(7.2, (1.4 + behindGap * 64) * raceProfile.chaseAggression)
      }

      if (gap < -0.003 && gap > -0.045) {
        paceOffset += 2.2 // Slipstream draft pull
      }

      if (aiNitroTimerRef.current > 0) {
        aiNitroTimerRef.current = Math.max(0, aiNitroTimerRef.current - dt)
        aiNitroBonus = raceProfile.nitroBurstMs
        aiNitroActiveNow = true
      } else {
        aiNitroCooldownRef.current = Math.max(0, aiNitroCooldownRef.current - dt)
        if (
          aiNitroCooldownRef.current <= 0 &&
          curvature < 0.0065 &&
          (gap < 0.045 || slotIndex === 0)
        ) {
          aiNitroTimerRef.current = 2.1
          aiNitroCooldownRef.current = raceProfile.nitroCooldownSec
          aiNitroBonus = raceProfile.nitroBurstMs
          aiNitroActiveNow = true
        }
      }
    }

    botNitroTailRef.current.active = aiNitroActiveNow && !paused && !finishedRef.current
    botNitroTailRef.current.strength = aiNitroActiveNow ? 1.05 : 0

    // Realistic car-to-car accident recovery: spring lateral knockback back to lane without slowing down
    hitLateralVelRef.current -= hitLateralOffsetRef.current * 14 * dt
    hitLateralVelRef.current *= Math.exp(-5.2 * dt)
    hitLateralOffsetRef.current = Math.max(
      -3.8,
      Math.min(3.8, hitLateralOffsetRef.current + hitLateralVelRef.current * dt),
    )
    hitYawOffsetRef.current *= Math.exp(-4.2 * dt)
    hitSpeedBoostRef.current *= Math.exp(-1.9 * dt)

    const baseStraight = raceProfile ? raceProfile.straightSpeedMs : speed
    const wrongSideComplexity = isWrongSide ? Math.min(1.4, raceClockRef.current / 35) : 0
    const effectiveStraight = isWrongSide
      ? baseStraight * (0.82 + 0.34 * wrongSideComplexity)
      : baseStraight
    let desiredCruisingSpeed = finishedRef.current
      ? !curve.closed && prevT >= 0.992
        ? 0
        : 24
      : Math.max(
          15,
          Math.min(
            effectiveStraight + paceOffset + aiNitroBonus + hitSpeedBoostRef.current,
            cornerSpeedLimit + hitSpeedBoostRef.current * 0.5,
          ),
        )

    // Non-race traffic avoidance & lane pacing (throttled & allocation-free)
    if (!isRaceBot && !paused) {
      avoidCooldownRef.current -= dt
      const allBots = trafficStatesRef.current
      const allowedLanes = isWrongSide
        ? [-3.6, 0, 3.6]
        : direction < 0
          ? [-4.8, -1.8]
          : [1.8, 4.8]

      for (let i = 0; i < allBots.length; i++) {
        const other = allBots[i]
        if (!other || other.id === id) continue
        if (Boolean(other.oncoming) !== (direction < 0)) continue

        let dtAhead = (other.curveT - prevT) * direction
        if (dtAhead < 0) dtAhead += 1
        if (dtAhead > 0.5) dtAhead -= 1
        const aheadM = dtAhead * curveLen

        if (aheadM > 0 && aheadM < 28 && Math.abs(other.latOffset - desiredLaneRef.current) < 2.2) {
          let switched = false
          if (avoidCooldownRef.current <= 0) {
            avoidCooldownRef.current = 0.2
            for (let li = 0; li < allowedLanes.length; li++) {
              const cand = allowedLanes[li]
              if (Math.abs(cand - desiredLaneRef.current) <= 1.2) continue
              let blocked = false
              for (let bi = 0; bi < allBots.length; bi++) {
                const b = allBots[bi]
                if (!b || b.id === id || Boolean(b.oncoming) !== (direction < 0)) continue
                let dtSep = Math.abs(b.curveT - prevT)
                if (dtSep > 0.5) dtSep = 1 - dtSep
                if (dtSep * curveLen < 22 && Math.abs(b.latOffset - cand) < 2.2) {
                  blocked = true
                  break
                }
              }
              if (!blocked) {
                desiredLaneRef.current = cand
                switched = true
                break
              }
            }
          }
          if (!switched) {
            const followCap =
              aheadM < 11 ? Math.max(0, other.speed * 0.45) : Math.max(6, other.speed * (aheadM / 22))
            desiredCruisingSpeed = Math.min(desiredCruisingSpeed, followCap)
          }
          break
        }
      }
    }

    const targetBotSpeed = paused ? 0 : desiredCruisingSpeed
    const prevBotSpeed = currentSpeedRef.current
    if (paused) {
      raceClockRef.current = 0
      currentSpeedRef.current = 0
    } else if (targetBotSpeed >= prevBotSpeed) {
      const ratio = prevBotSpeed / Math.max(1, baseStraight)
      const gearFactor =
        ratio < 0.14
          ? 0.68 + (ratio / 0.14) * 0.4
          : ratio < 0.38
            ? 1.08
            : Math.max(0.52, 1.08 - (ratio - 0.38) * 0.84)
      const baseBotAccel = 8.4 * (raceProfile ? raceProfile.accelResponse / 2.2 : 1.15)
      const maxAccel = (aiNitroActiveNow ? baseBotAccel + 7.5 : baseBotAccel) * gearFactor
      currentSpeedRef.current = Math.min(targetBotSpeed, prevBotSpeed + maxAccel * dt)
    } else {
      const brakeDecel = Math.min(28, 12 + (prevBotSpeed - targetBotSpeed) * 2.2)
      currentSpeedRef.current = Math.max(targetBotSpeed, prevBotSpeed - brakeDecel * dt)
    }
    const accel = (currentSpeedRef.current - prevBotSpeed) / Math.max(dt, 0.001)

    const rawNextT = prevT + (direction * currentSpeedRef.current * dt) / curveLen
    const nextT = curve.closed
      ? ((rawNextT % 1) + 1) % 1
      : Math.max(0, Math.min(0.996, rawNextT))

    progressRef.current = nextT

    if (direction === 1) {
      if (!curve.closed) {
        cumulativeProgressRef.current = (nextT - startLineT) / Math.max(0.1, 0.985 - startLineT)
        lapRef.current = 1
        if (isRaceBot && !finishedRef.current && nextT >= 0.985) {
          finishedRef.current = true
          finishTimeRef.current = raceClockRef.current
        }
      } else {
        cumulativeProgressRef.current += wrappedProgressOffset(nextT, prevT)
        lapRef.current = Math.min(
          RACE_TOTAL_LAPS,
          Math.max(1, Math.floor(Math.max(0, cumulativeProgressRef.current)) + 1),
        )
        if (isRaceBot && !finishedRef.current && cumulativeProgressRef.current >= RACE_TOTAL_LAPS) {
          finishedRef.current = true
          finishTimeRef.current = raceClockRef.current
        }
      }
    }

    curve.getPointAt(nextT, scratchPos)
    curve.getTangentAt(nextT, scratchTangent).normalize()
    scratchRight.crossVectors(WORLD_UP, scratchTangent).normalize()

    const launchRamp = Math.max(0, Math.min(1, (raceClockRef.current - 3.5) / 2.5))
    const weave =
      weaveAmp > 0 && !paused
        ? Math.sin(state.clock.elapsedTime * 0.55 + slotIndex * 2.1) * weaveAmp * launchRamp
        : 0
    let targetLane = lateralOffset + weave

    if (isRaceBot && !paused && raceClockRef.current > 4.5) {
      const allBots = trafficStatesRef.current
      const closeAheadT = 12 / curveLen
      const minClearT = 0.8 / curveLen
      const sideClearT = 10 / curveLen
      for (let i = 0; i < allBots.length; i++) {
        const other = allBots[i]
        if (!other || other.id === id || other.oncoming) continue
        const aheadProg = other.totalProgress - cumulativeProgressRef.current
        if (aheadProg > minClearT && aheadProg < closeAheadT && Math.abs(other.latOffset - targetLane) < 2.2) {
          const candidateLane = other.latOffset >= 0 ? -2.7 : 2.7
          const laneBlocked = allBots.some(
            (b) =>
              b &&
              b.id !== id &&
              !b.oncoming &&
              Math.abs(b.totalProgress - cumulativeProgressRef.current) < sideClearT &&
              Math.abs(b.latOffset - candidateLane) < 2.2,
          )
          if (!laneBlocked) {
            targetLane = candidateLane
          }
          break
        }
      }
      targetLane = Math.max(-3.6, Math.min(3.6, targetLane))
      aiLaneOffsetRef.current += (targetLane - aiLaneOffsetRef.current) * (1 - Math.exp(-2.8 * dt))
    } else if (!isRaceBot && !paused) {
      aiLaneOffsetRef.current +=
        (desiredLaneRef.current - aiLaneOffsetRef.current) * (1 - Math.exp(-3.2 * dt))
    } else {
      aiLaneOffsetRef.current = lateralOffset
    }

    scratchPos.addScaledVector(
      scratchRight,
      aiLaneOffsetRef.current + hitLateralOffsetRef.current,
    )

    const targetYaw = Math.atan2(scratchTangent.x * direction, scratchTangent.z * direction)
    if (smoothYawRef.current === null) {
      smoothYawRef.current = targetYaw
    } else {
      let diff = targetYaw - smoothYawRef.current
      while (diff > Math.PI) diff -= Math.PI * 2
      while (diff < -Math.PI) diff += Math.PI * 2
      smoothYawRef.current += diff * (1 - Math.exp(-9 * dt))
    }
    const botYaw = smoothYawRef.current + hitYawOffsetRef.current

    // Track drivable road elevation; use full 6-ray ground sampling only for race bots
    const fwdX = Math.sin(botYaw)
    const fwdZ = Math.cos(botYaw)
    let supportY = scratchPos.y
    let frontGY = scratchPos.y
    let rearGY = scratchPos.y
    let onBotRamp = false
    if (isRaceBot) {
      const leftXBot = Math.cos(botYaw)
      const leftZBot = -Math.sin(botYaw)
      const botGround = sampleVehicleGroundSurface(
        world,
        rapier,
        rb,
        scratchPos.x,
        scratchPos.z,
        botYRef.current,
        fwdX,
        fwdZ,
        leftXBot,
        leftZBot,
      )
      frontGY = botGround.frontY > -900 ? botGround.frontY : 0.1
      rearGY = botGround.rearY > -900 ? botGround.rearY : 0.1
      supportY = botGround.hasHit ? botGround.physicsSupportY : 0.1
      onBotRamp = botGround.onRamp
    }

    if (botYRef.current <= supportY + 0.04 && botVyRef.current <= 0.4) {
      botYRef.current = supportY
      botVyRef.current = 0
      const slopeAngle = Math.max(-0.44, Math.min(0.44, Math.atan2(frontGY - rearGY, 2.9)))
      rampPitchRef.current +=
        ((onBotRamp ? -slopeAngle : 0) - rampPitchRef.current) * (1 - Math.exp(-12 * dt))
    } else {
      botVyRef.current -= 14.5 * dt
      botYRef.current += botVyRef.current * dt
      if (botYRef.current <= supportY) {
        botYRef.current = supportY
        botVyRef.current = 0
      }
    }

    // Keep kinematic physics collider level (yaw only) & render visual group in exact camera lockstep
    scratchEuler.set(0, botYaw, 0)
    scratchQuat.setFromEuler(scratchEuler)

    rb.setNextKinematicTranslation({
      x: scratchPos.x,
      y: botYRef.current + groundOffsetY,
      z: scratchPos.z,
    })
    rb.setNextKinematicRotation({
      x: scratchQuat.x,
      y: scratchQuat.y,
      z: scratchQuat.z,
      w: scratchQuat.w,
    })

    if (visualGroupRef.current) {
      visualGroupRef.current.position.set(
        scratchPos.x,
        botYRef.current + groundOffsetY,
        scratchPos.z,
      )
      visualGroupRef.current.quaternion.copy(scratchQuat)
    }

    // Realistic front-wheel steering (including counter-steer into fishtail), body roll, pitch & impact wobble
    const desiredSteer = Math.max(
      -0.46,
      Math.min(0.46, -turnCross * 2.2 - hitYawOffsetRef.current * 0.9),
    )
    steerRef.current += (desiredSteer - steerRef.current) * (1 - Math.exp(-9 * dt))

    bumpWobbleRef.current = Math.max(0, bumpWobbleRef.current - dt * 2.4)
    const wobbleRoll =
      Math.sin(state.clock.elapsedTime * 22) * bumpWobbleRef.current * 0.12
    const targetRoll = wobbleRoll
    const targetPitch = Math.max(-0.022, Math.min(0.025, -accel * 0.0018))

    const botBraking = paused || accel < -1.8
    if (botBraking !== botBrakeRef.current) {
      botBrakeRef.current = botBraking
      updateVehicleLightsMaterials(botLightsRig, {
        braking: botBraking,
        reversing: false,
      })
    }

    rollRef.current += (targetRoll - rollRef.current) * (1 - Math.exp(-9 * dt))
    pitchRef.current += (targetPitch - pitchRef.current) * (1 - Math.exp(-9 * dt))
    if (tiltGroupRef.current) {
      tiltGroupRef.current.rotation.order = 'YXZ'
      tiltGroupRef.current.rotation.z = rollRef.current
      tiltGroupRef.current.rotation.x = pitchRef.current + rampPitchRef.current
    }

    wheelSpinRef.current += (currentSpeedRef.current / vehicleConfig.wheelRadius) * dt
    if (wheels.fl) {
      wheels.fl.rotation.y = steerRef.current
      wheels.fl.rotation.x = wheelSpinRef.current
    }
    if (wheels.fr) {
      wheels.fr.rotation.y = steerRef.current
      wheels.fr.rotation.x = wheelSpinRef.current
    }
    if (wheels.rl) wheels.rl.rotation.x = wheelSpinRef.current
    if (wheels.rr) wheels.rr.rotation.x = wheelSpinRef.current
    holdWheelsToRoad(wheels, rollRef.current, pitchRef.current)
    if (wheels.steeringWheel) wheels.steeringWheel.rotation.z = -steerRef.current * 2.2

    const existing = trafficStatesRef.current[slotIndex]
    trafficStatesRef.current[slotIndex] = {
      id,
      name,
      colorHex: paintColor,
      x: scratchPos.x,
      z: scratchPos.z,
      vx: fwdX * currentSpeedRef.current,
      vz: fwdZ * currentSpeedRef.current,
      latOffset: aiLaneOffsetRef.current,
      curveT: nextT,
      speed: currentSpeedRef.current,
      lap: lapRef.current,
      totalProgress: cumulativeProgressRef.current,
      finished: finishedRef.current,
      finishTimeSec: finishTimeRef.current,
      cooldown: existing?.cooldown ?? 0,
      oncoming: direction < 0,
    }
  })

  return (
    <>
      <group
        ref={visualGroupRef as React.RefObject<never>}
        position={initPose.position}
        rotation={initPose.rotation}
      >
        <group ref={tiltGroupRef as React.RefObject<never>}>
          <primitive object={clonedScene} />
          <VehicleLights
            anchors={botLightsRig.anchors}
            brakingRef={botBrakeRef}
            reversingRef={botRevRef}
          />
          {isRaceBot && (
            <NitroTailFlames activeRef={botNitroTailRef} exhaustOffsets={vehicleConfig.exhaustOffsets} />
          )}
          <SeatedDriver
            steerAngleRef={steerRef}
            seatPosition={vehicleConfig.driverSeat.position}
            seatScale={vehicleConfig.driverSeat.scale}
            cloneRig
          />
        </group>
      </group>

      <RigidBody
        ref={rbRef}
        name={`traffic-car-${id}`}
        type="kinematicPosition"
        colliders={false}
        friction={0}
        frictionCombineRule={CoefficientCombineRule.Min}
        restitution={0.2}
        position={initPose.position}
        rotation={initPose.rotation}
        onCollisionEnter={({ other }) => {
          if (other.rigidBodyObject?.name !== 'player-vehicle') return
          const now = performance.now() / 1000
          if (now - lastBotHitAtRef.current < 0.25) return
          lastBotHitAtRef.current = now
          bumpWobbleRef.current = 1

          const botRb = rbRef.current
          const playerRb = other.rigidBody
          if (!botRb || !playerRb) return

          const bPos = botRb.translation()
          const pPos = playerRb.translation()
          const pVel = playerRb.linvel()
          const dx = bPos.x - pPos.x
          const dz = bPos.z - pPos.z
          const dist = Math.hypot(dx, dz) || 1
          const nx = dx / dist
          const nz = dz / dist

          const latDot = nx * scratchRight.x + nz * scratchRight.z
          const latSign = Math.abs(latDot) > 0.15 ? Math.sign(latDot) : slotIndex % 2 === 0 ? 1 : -1
          const impactSpeed = Math.hypot(pVel.x, pVel.z)

          triggerWorldImpactDamage(
            botDamageRig,
            bPos,
            smoothYawRef.current ?? 0,
            {
              x: (pPos.x + bPos.x) * 0.5,
              y: bPos.y + 0.55,
              z: (pPos.z + bPos.z) * 0.5,
            },
            Math.max(impactSpeed, 14),
          )

          // Shove bot laterally & spin nose subtly like a real-world sideswipe / PIT nudge
          hitLateralVelRef.current = latSign * Math.min(11, 5.5 + impactSpeed * 0.12)
          hitYawOffsetRef.current = Math.max(
            -0.38,
            Math.min(0.38, hitYawOffsetRef.current - latSign * 0.26),
          )

          // Transfer forward momentum if rear-ended instead of bogging down speed
          const botFwdX = scratchTangent.x * direction
          const botFwdZ = scratchTangent.z * direction
          const playerAlongBotFwd = pVel.x * botFwdX + pVel.z * botFwdZ
          if (playerAlongBotFwd > currentSpeedRef.current + 2) {
            hitSpeedBoostRef.current = Math.min(
              14,
              (playerAlongBotFwd - currentSpeedRef.current) * 0.5 + 3.5,
            )
          }
        }}
      >
        {isRaceBot ? (
          <>
            <ConvexHullCollider args={[hulls.lower]} />
            <ConvexHullCollider args={[hulls.mid]} />
            <ConvexHullCollider args={[hulls.upper]} />
          </>
        ) : (
          <CuboidCollider args={[0.95, 0.65, 2.25]} position={[0, 0.75, 0]} />
        )}
      </RigidBody>
    </>
  )
}

interface ModeTrafficVehiclesProps {
  track: TrackConfig
  mode: GameModeId
  playerVehicleId: VehicleId
  raceSessionId: number
  playerStartProgressRef: React.RefObject<number>
  trackCurveRef: React.RefObject<CatmullRomCurve3 | null>
  trafficStatesRef: React.RefObject<TrafficRuntimeState[]>
  racePausedRef: React.RefObject<boolean>
  userPausedRef: React.RefObject<boolean>
  wreckSlowMoRef: React.RefObject<boolean>
  playerProgressRef: React.RefObject<number>
}

function ModeTrafficVehicles({
  track,
  mode,
  playerVehicleId,
  raceSessionId,
  playerStartProgressRef,
  trackCurveRef,
  trafficStatesRef,
  racePausedRef,
  userPausedRef,
  wreckSlowMoRef,
  playerProgressRef,
}: ModeTrafficVehiclesProps) {
  const specs = useMemo<TrafficCarSpec[]>(() => {
    const startT = playerStartProgressRef.current
    const shuffledColors = shuffleArray(BOT_PAINT_SWATCHES)

    if (mode === 'race') {
      // Select 4 distinct rival cars, sort by performance rating so faster cars hold Pole/P2,
      // and calibrate each bot's physics profile from its actual Garage stats
      const playerVehicle = VEHICLE_BY_ID[playerVehicleId] ?? VEHICLES[0]
      const highTierPool = shuffleArray(VEHICLES.filter((v) => v.stats.speed >= 74))
      const allPool = shuffleArray(VEHICLES)
      const usedIds = new Set<VehicleId>()
      const pickedBots = Array.from({ length: 4 }, (_, idx) => {
        const pick =
          (idx < 2 ? highTierPool.find((v) => !usedIds.has(v.id)) : undefined) ??
          allPool.find((v) => !usedIds.has(v.id)) ??
          allPool[idx % allPool.length]
        usedIds.add(pick.id)
        return pick
      })
      const selectedBots = [...pickedBots].sort(
        (a, b) =>
          b.stats.speed * 0.72 + b.stats.handling * 0.28 - (a.stats.speed * 0.72 + a.stats.handling * 0.28),
      )
      const botProfiles = buildRaceBotProfiles(playerVehicle, selectedBots)
      const slots = getGridProgressSlots(
        trackCurveRef.current?.getLength() ?? track.lengthKm * 1000,
        track,
      )
      const raceGrid = [
        { progress: slots.p1, lane: -2.4 }, // P1 Pole
        { progress: slots.p2, lane: 2.4 },  // P2
        { progress: slots.p3, lane: -2.4 }, // P3
        { progress: slots.p4, lane: 2.4 },  // P4
      ]
      return raceGrid.map((slot, idx) => {
        const botCfg = selectedBots[idx % selectedBots.length]
        const swatch = shuffledColors[idx % shuffledColors.length]
        const profile = botProfiles[idx]
        return {
          id: `race-bot-${idx}-${raceSessionId}`,
          vehicleId: botCfg.id,
          name: botCfg.name,
          url: botCfg.modelUrl,
          paintColor: swatch.hex,
          accentColor: swatch.accentHex,
          initialProgress: slot.progress,
          lateralOffset: slot.lane,
          speed: profile.straightSpeedMs,
          direction: 1,
          weaveAmp: 0.85,
          isRaceBot: true,
          raceProfile: profile,
        }
      })
    }

    const randomPool = shuffleArray(VEHICLES)
    const pickCar = (idx: number) => randomPool[idx % randomPool.length]
    const pickSwatch = (idx: number) => shuffledColors[idx % shuffledColors.length]

    if (mode === 'wrong-side') {
      const lanes = [-3.6, 0, 3.6]
      const total = 10
      return Array.from({ length: total }, (_, idx) => {
        const cfg = pickCar(idx)
        const swatch = pickSwatch(idx)
        return {
          id: `wrong-side-${idx}-${raceSessionId}`,
          vehicleId: cfg.id,
          name: cfg.name,
          url: cfg.modelUrl,
          paintColor: swatch.hex,
          accentColor: swatch.accentHex,
          initialProgress: (startT + 0.05 + idx / total) % 1,
          lateralOffset: lanes[idx % lanes.length],
          speed: 23 + (idx % 4) * 2.5,
          direction: -1,
          isWrongSide: true,
        }
      })
    }

    // traffic-rush: continuous multi-lane highway traffic on Tunnel Hairpin (separated by direction)
    const oncomingLanes = [-4.8, -1.8]
    const forwardLanes = [1.8, 4.8]
    const total = 12
    return Array.from({ length: total }, (_, idx) => {
      const oncoming = idx % 3 === 0
      const cfg = pickCar(idx)
      const swatch = pickSwatch(idx)
      return {
        id: `traffic-rush-${idx}-${raceSessionId}`,
        vehicleId: cfg.id,
        name: cfg.name,
        url: cfg.modelUrl,
        paintColor: swatch.hex,
        accentColor: swatch.accentHex,
        initialProgress: (startT + 0.03 + idx / total) % 1,
        lateralOffset: oncoming
          ? oncomingLanes[idx % oncomingLanes.length]
          : forwardLanes[idx % forwardLanes.length],
        speed: oncoming ? 26 + (idx % 3) * 2.5 : 19 + (idx % 4) * 2.6,
        direction: oncoming ? -1 : 1,
      }
    })
  }, [mode, playerVehicleId, raceSessionId, playerStartProgressRef, track, trackCurveRef])

  useEffect(() => {
    trafficStatesRef.current = new Array(specs.length)
    return () => {
      trafficStatesRef.current = []
    }
  }, [specs.length, trafficStatesRef])

  return (
    <>
      {specs.map((spec, idx) => (
        <TrafficCar
          key={spec.id}
          {...spec}
          startLineT={track.startLineT}
          slotIndex={idx}
          trackCurveRef={trackCurveRef}
          trafficStatesRef={trafficStatesRef}
          racePausedRef={racePausedRef}
          userPausedRef={userPausedRef}
          wreckSlowMoRef={wreckSlowMoRef}
          playerProgressRef={playerProgressRef}
        />
      ))}
    </>
  )
}

const TUNNEL_BOXES = [
  { minX: -100.97, maxX: 119.03, z: 150 },
  { minX: -130.97, maxX: 49.03, z: 30 },
  { minX: -129.03, maxX: 110.97, z: -30 },
  { minX: -80.97, maxX: 69.03, z: -90 },
] as const

const DAY_FOG_COLOR = new Color('#cde3f7')
const TUNNEL_FOG_COLOR = new Color('#0d121c')

/**
 * Smoothly shifts world ambient, hemisphere, sunlight, IBL environment, fog,
 * and overhead ceiling/LED point lights when driving through T01–T04 so
 * tunnels feel realistically shaded and atmospheric compared to daylight outdoors.
 */
function TunnelAtmosphereController({
  enabled,
  ambientRef,
  hemiRef,
  sunRef,
  fogRef,
  warmLightRef,
  blueLightRef,
}: {
  enabled: boolean
  ambientRef: React.RefObject<AmbientLight | null>
  hemiRef: React.RefObject<HemisphereLight | null>
  sunRef: React.RefObject<Object3D | null>
  fogRef: React.RefObject<Fog | null>
  warmLightRef: React.RefObject<PointLight | null>
  blueLightRef: React.RefObject<PointLight | null>
}) {
  const factorRef = useRef(0)
  const activeTunnelZRef = useRef(150)

  useFrame((state, rawDelta) => {
    if (!enabled) return
    const dt = Math.min(0.05, rawDelta)
    const cx = state.camera.position.x
    const cz = state.camera.position.z

    let target = 0
    for (const tb of TUNNEL_BOXES) {
      if (Math.abs(cz - tb.z) < 11.2 && cx >= tb.minX - 6 && cx <= tb.maxX + 6) {
        const edgeDist = Math.min(cx - (tb.minX - 6), tb.maxX + 6 - cx)
        const f = Math.max(0, Math.min(1, edgeDist / 12))
        if (f > target) {
          target = f
          activeTunnelZRef.current = tb.z
        }
      }
    }

    const alpha = 1 - Math.exp(-8.5 * dt)
    const f = factorRef.current + (target - factorRef.current) * alpha
    factorRef.current = f

    if (ambientRef.current) {
      ambientRef.current.intensity = 0.36 + (0.1 - 0.36) * f
    }
    if (hemiRef.current) {
      hemiRef.current.intensity = 0.48 + (0.12 - 0.48) * f
    }
    if (sunRef.current && 'intensity' in sunRef.current) {
      ;(sunRef.current as unknown as { intensity: number }).intensity = 1.55 + (0.18 - 1.55) * f
    }
    state.scene.environmentIntensity = 0.55 + (0.18 - 0.55) * f

    if (fogRef.current) {
      fogRef.current.color.lerpColors(DAY_FOG_COLOR, TUNNEL_FOG_COLOR, f)
      fogRef.current.near = 240 + (45 - 240) * f
      fogRef.current.far = 700 + (260 - 700) * f
    }

    const tz = activeTunnelZRef.current
    if (warmLightRef.current) {
      warmLightRef.current.position.set(cx, 6.1, tz)
      // Subtle fixture-passing rhythm along ceiling lights spaced every ~20m
      const pulse = 0.72 + 0.28 * Math.cos(cx * 0.314)
      warmLightRef.current.intensity = f * 34 * pulse
    }
    if (blueLightRef.current) {
      blueLightRef.current.position.set(cx, 2.2, tz)
      blueLightRef.current.intensity = f * 18
    }
  })

  return null
}

export interface GameSceneProps {
  trackId: TrackId
  vehicleId: VehicleId
  playerPaintHex?: string | null
  selectedMode: GameModeId
  started: boolean
  paused?: boolean
  raceSessionId: number
  cameraMode: DrivingCameraMode
  onCycleCamera: () => void
  onReady: () => void
  onCinematicChange: (label: string) => void
  onTelemetryChange: (speedKmh: number, driftDegrees: number) => void
  onModeHudChange: (state: ModeHudState) => void
}

export const GameScene = memo(function GameScene({
  trackId,
  vehicleId,
  playerPaintHex = null,
  selectedMode,
  started,
  paused = false,
  raceSessionId,
  cameraMode,
  onCycleCamera,
  onReady,
  onCinematicChange,
  onTelemetryChange,
  onModeHudChange,
}: GameSceneProps) {
  const track = TRACK_BY_ID[trackId] ?? TRACK_BY_ID[DEFAULT_TRACK_ID]
  const trackCurveRef = useRef<CatmullRomCurve3 | null>(null)
  const sunLightRef = useRef<Object3D>(null)
  const ambientLightRef = useRef<AmbientLight>(null)
  const hemiLightRef = useRef<HemisphereLight>(null)
  const fogRef = useRef<Fog>(null)
  const tunnelWarmLightRef = useRef<PointLight>(null)
  const tunnelBlueLightRef = useRef<PointLight>(null)
  const playerSplineRef = useRef(0.02)
  const playerRaceProgressRef = useRef(0)
  const trafficStatesRef = useRef<TrafficRuntimeState[]>([])
  const racePausedRef = useRef(false)
  const userPausedRef = useRef(paused)
  userPausedRef.current = paused
  const lastSyncedRaceSessionRef = useRef(-1)
  if (started && selectedMode === 'race' && lastSyncedRaceSessionRef.current !== raceSessionId) {
    lastSyncedRaceSessionRef.current = raceSessionId
    racePausedRef.current = true
  }
  const sparkQueueRef = useRef<SparkBurstRequest[]>([])
  const explosionRef = useRef<CarExplosionState>({ x: 0, y: 0, z: 0, seq: 0 })
  const wreckSlowMoRef = useRef(false)
  const pendingPoleSmashRef = useRef<
    Array<{ kind: StreetPoleKind; pos: [number, number, number]; speed: number }>
  >([])
  const [roadSignContext, setRoadSignContext] = useState<RoadSignPlacementContext | null>(null)
  const [obstacleCurve, setObstacleCurve] = useState<CatmullRomCurve3 | null>(null)
  const [streetPoles, setStreetPoles] = useState<StreetPoleSpawn[]>([])
  const [boostPads, setBoostPads] = useState<BoostPadConfig[]>([])
  const [propResetVersion, setPropResetVersion] = useState(0)
  const playerWorldPosRef = useRef({
    x: track.spawnFallback[0],
    y: track.spawnFallback[1],
    z: track.spawnFallback[2],
  })
  const pendingBoostPadQueueRef = useRef<BoostPadConfig[]>([])
  const driftEmitRef = useRef<DriftEmitState>({
    active: false,
    intensity: 0,
    rearLeft: new Vector3(),
    rearRight: new Vector3(),
    velX: 0,
    velZ: 0,
    moveYaw: 0,
  })
  const nitroEmitRef = useRef<NitroEmitState>({
    active: false,
    strength: 0,
    carPos: new Vector3(),
    carYaw: 0,
    velX: 0,
    velY: 0,
    velZ: 0,
    exhaustOffsets: [],
  })

  useEffect(() => {
    setPropResetVersion((v) => v + 1)
  }, [started, selectedMode, raceSessionId])

  const sunTarget = useMemo(() => {
    const obj = new Object3D()
    obj.position.set(track.spawnFallback[0], 0, track.spawnFallback[2] + 3)
    return obj
  }, [track.spawnFallback])

  const handleCurveReady = useMemo(
    () => (curve: CatmullRomCurve3) => {
      trackCurveRef.current = curve
      setObstacleCurve(curve)
    },
    [],
  )

  const handleRoadSignsReady = useMemo(
    () => (context: RoadSignPlacementContext) => {
      setRoadSignContext(context)
    },
    [],
  )

  const handlePolesReady = useMemo(
    () => (poles: StreetPoleSpawn[]) => {
      setStreetPoles(poles)
    },
    [],
  )

  const handleBoostPadsReady = useMemo(
    () => (pads: BoostPadConfig[]) => {
      setBoostPads(pads)
      if (selectedMode !== 'race') {
        liveHudTelemetry.boostPads = []
      }
    },
    [selectedMode],
  )

  useEffect(() => {
    if (selectedMode !== 'race') {
      liveHudTelemetry.boostPads = []
    } else {
      liveHudTelemetry.boostPads = boostPads.map((p) => ({
        x: p.position[0],
        z: p.position[2],
      }))
    }
  }, [selectedMode, boostPads])

  const handleBoostPadTrigger = useMemo(
    () => (pad: BoostPadConfig) => {
      pendingBoostPadQueueRef.current.push(pad)
    },
    [],
  )

  const handlePoleHit = useMemo(
    () => (kind: StreetPoleKind, pos: [number, number, number], speed: number) => {
      pendingPoleSmashRef.current.push({ kind, pos, speed })
      sparkQueueRef.current.push({ x: pos[0], y: pos[1], z: pos[2], kind: 'pole' })
    },
    [],
  )

  const isDayMap = Boolean(track.isTunnelCircuit || track.isBlossomCircuit)

  return (
    <>
      {!isDayMap && <color attach="background" args={[track.skyTheme.bg]} />}
      <fog
        ref={fogRef}
        attach="fog"
        args={[track.skyTheme.fog, track.skyTheme.fogNear, track.skyTheme.fogFar]}
      />

      {!isDayMap && <RealisticSky sunDirection={DUSK_SUN_OFFSET} mode="dusk" />}

      <ambientLight ref={ambientLightRef} intensity={isDayMap ? 0.4 : 0.42} />
      <hemisphereLight
        ref={hemiLightRef}
        args={
          isDayMap
            ? ['#dceeff', '#4f6b3c', 0.52]
            : ['#b8a5e8', '#151221', 0.64]
        }
      />
      {track.isTunnelCircuit && (
        <>
          <pointLight
            ref={tunnelWarmLightRef}
            color="#ffe2b5"
            intensity={0}
            distance={52}
            decay={1.5}
          />
          <pointLight
            ref={tunnelBlueLightRef}
            color="#38bdf8"
            intensity={0}
            distance={42}
            decay={1.6}
          />
        </>
      )}
      <TunnelAtmosphereController
        enabled={Boolean(track.isTunnelCircuit)}
        ambientRef={ambientLightRef}
        hemiRef={hemiLightRef}
        sunRef={sunLightRef}
        fogRef={fogRef}
        warmLightRef={tunnelWarmLightRef}
        blueLightRef={tunnelBlueLightRef}
      />
      <primitive object={sunTarget} />
      <directionalLight
        ref={sunLightRef as React.RefObject<never>}
        position={
          isDayMap
            ? [
                track.spawnFallback[0] + DAY_SUN_OFFSET[0],
                DAY_SUN_OFFSET[1],
                track.spawnFallback[2] + DAY_SUN_OFFSET[2],
              ]
            : [-130 + DUSK_SUN_OFFSET[0], DUSK_SUN_OFFSET[1], 153 + DUSK_SUN_OFFSET[2]]
        }
        target={sunTarget}
        color={isDayMap ? '#fff6e5' : '#ffe2c4'}
        intensity={isDayMap ? 1.65 : 2.25}
        castShadow
        shadow-mapSize-width={2048}
        shadow-mapSize-height={2048}
        shadow-camera-near={1}
        shadow-camera-far={260}
        shadow-camera-left={-75}
        shadow-camera-right={75}
        shadow-camera-top={75}
        shadow-camera-bottom={-75}
        shadow-bias={-0.0004}
        shadow-normalBias={0.03}
      />

      {isDayMap ? (
        <SceneEnvironment
          hdriUrl={DAY_HDRI_URL}
          background={true}
          backgroundBlurriness={0}
          backgroundIntensity={0.8}
          environmentIntensity={0.58}
        />
      ) : (
        <SceneEnvironment background={false} environmentIntensity={1.08} />
      )}

      <ClassicMap
        key={track.id}
        track={track}
        onCurveReady={handleCurveReady}
        onRoadSignsReady={handleRoadSignsReady}
        onPolesReady={handlePolesReady}
        onBoostPadsReady={handleBoostPadsReady}
      />

      {selectedMode === 'race' && (
        <TrackBoostPads
          pads={boostPads}
          playerPosRef={playerWorldPosRef}
          onBoostTriggered={handleBoostPadTrigger}
        />
      )}

      <InteractiveStreetPoles
        poles={streetPoles}
        resetVersion={propResetVersion}
        onPoleHit={handlePoleHit}
      />

      {track.hasRoadSigns && (
        <TrackRoadSigns
          context={roadSignContext}
          resetVersion={propResetVersion}
          onSignHit={handlePoleHit}
        />
      )}

      {(track.isTunnelCircuit || track.isBlossomCircuit) && (
        <TrackObstacles
          track={track}
          curve={obstacleCurve}
          resetVersion={propResetVersion}
          onObstacleHit={handlePoleHit}
        />
      )}

      <HeroDriveVehicle
        track={track}
        vehicleId={vehicleId}
        playerPaintHex={playerPaintHex}
        selectedMode={selectedMode}
        started={started}
        paused={paused}
        raceSessionId={raceSessionId}
        cameraMode={cameraMode}
        onCycleCamera={onCycleCamera}
        trackCurveRef={trackCurveRef}
        splineProgressRef={playerSplineRef}
        playerRaceProgressRef={playerRaceProgressRef}
        playerWorldPosRef={playerWorldPosRef}
        driftEmitRef={driftEmitRef}
        nitroEmitRef={nitroEmitRef}
        pendingBoostPadQueueRef={pendingBoostPadQueueRef}
        trafficStatesRef={trafficStatesRef}
        racePausedRef={racePausedRef}
        sparkQueueRef={sparkQueueRef}
        explosionRef={explosionRef}
        wreckSlowMoRef={wreckSlowMoRef}
        pendingPoleSmashRef={pendingPoleSmashRef}
        sunLightRef={sunLightRef}
        sunTarget={sunTarget}
        onCinematicChange={onCinematicChange}
        onTelemetryChange={onTelemetryChange}
        onModeHudChange={onModeHudChange}
      />

      <DriftEffects emitRef={driftEmitRef} />
      <NitroTrailParticles emitRef={nitroEmitRef} />
      <ImpactSparks burstQueueRef={sparkQueueRef} />
      <CarExplosionEffect
        explosionRef={explosionRef}
        playerPosRef={playerWorldPosRef}
        slowMoRef={wreckSlowMoRef}
      />

      {started && (
        <ModeTrafficVehicles
          track={track}
          mode={selectedMode}
          playerVehicleId={vehicleId}
          raceSessionId={raceSessionId}
          playerStartProgressRef={playerSplineRef}
          trackCurveRef={trackCurveRef}
          trafficStatesRef={trafficStatesRef}
          racePausedRef={racePausedRef}
          userPausedRef={userPausedRef}
          wreckSlowMoRef={wreckSlowMoRef}
          playerProgressRef={playerRaceProgressRef}
        />
      )}

      <SceneReadySignal
        key={`${track.id}-${started ? raceSessionId : 'lobby'}`}
        onReady={onReady}
      />
    </>
  )
})
