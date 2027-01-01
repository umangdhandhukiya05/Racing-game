import { memo, useEffect, useMemo } from 'react'
import { useGLTF } from '@react-three/drei'
import { useFrame } from '@react-three/fiber'
import {
  CoefficientCombineRule,
  CuboidCollider,
  RigidBody,
  TrimeshCollider,
} from '@react-three/rapier'
import {
  Box3,
  BufferAttribute,
  BufferGeometry,
  CatmullRomCurve3,
  Euler,
  Material,
  Matrix3,
  Matrix4,
  Mesh,
  MeshStandardMaterial,
  Object3D,
  Quaternion,
  RepeatWrapping,
  SRGBColorSpace,
  Vector3,
} from 'three'
import { type TrackConfig } from '../../data/tracks'
import { IS_PHONE } from '../../utils/device'
import { liveHudTelemetry } from '../../utils/hudTelemetry'
import { generateTrackBoostPads, type BoostPadConfig } from '../BoostPad'
import { type StreetPoleKind, type StreetPolePart, type StreetPoleSpawn } from '../InteractiveProps'
import { buildRoadSignBuildings, type RoadSignPlacementContext } from '../RoadSigns'
import { SakuraPetalsEffect } from '../SakuraPetalsEffect'
import { BUILDING_COLLIDER_PATTERN, CURB_RAMP_MATERIALS, ROAD_TRIMESH_COLLIDER_PATTERN, SIDEWALK_CURB_MATERIALS, type StaticSurfaceKind } from './colliderSurfaces'
import { applyBoxProjectedUVs, createSurfaceTexture } from './surfaceTextures'
import { buildSidewalkTrimesh, collectAsphaltBorderCells, extractTrimeshFromMesh } from './groundSampling'
import { buildStaticBatch } from './staticBatch'
import { extractBlossomTrackCurve, extractNewMapTrackCurve, extractTrackCurve } from './trackCurves'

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

/** Keeps the road sharp into the distance; phones have less to spend on it */
const MAP_ANISOTROPY = IS_PHONE ? 2 : 8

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

export const ClassicMap = memo(function ClassicMap({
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

  const { buildingCuboids, roadTrimeshes, trackCurve, streetPoles, batch } = useMemo(() => {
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
            mat.map.anisotropy = MAP_ANISOTROPY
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
            mat.map.anisotropy = MAP_ANISOTROPY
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
          mat.map.anisotropy = MAP_ANISOTROPY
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
      batch: buildStaticBatch(scene),
    }
  }, [scene, surfaceTextures, track.isTunnelCircuit, track.isBlossomCircuit])

  useEffect(() => () => batch.dispose(), [batch])
  useFrame(({ camera }) => batch.updateForCamera(camera.position))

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
      <primitive object={batch.group} />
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
