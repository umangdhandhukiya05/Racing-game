import { useEffect, useMemo, useRef } from 'react'
import { useFrame } from '@react-three/fiber'
import {
  AdditiveBlending,
  BufferGeometry,
  CanvasTexture,
  Color,
  CylinderGeometry,
  DoubleSide,
  Float32BufferAttribute,
  Group,
  InstancedMesh,
  Matrix4,
  NormalBlending,
  PointLight,
  ShaderMaterial,
  Sprite,
  SpriteMaterial,
  Vector3,
} from 'three'
import { IS_PHONE } from '../utils/device'

export interface NitroEmitState {
  active: boolean
  strength: number // 0..1.5
  carPos: Vector3
  carYaw: number
  velX: number
  velY: number
  velZ: number
  exhaustOffsets: Array<[number, number, number]>
}

const TRAIL_COUNT = 112

interface ExhaustParticle {
  alive: boolean
  age: number
  life: number
  pos: Vector3
  vel: Vector3
  width: number
  length: number
  colorMix: number
}

const JET_VERTEX_SHADER = /* glsl */ `
  varying vec2 vUv;
  varying vec3 vNormalW;
  varying vec3 vWorldPos;

  void main() {
    vUv = uv;
    vec4 worldPos = modelMatrix * vec4(position, 1.0);
    vWorldPos = worldPos.xyz;
    vNormalW = normalize(mat3(modelMatrix) * normal);
    gl_Position = projectionMatrix * viewMatrix * worldPos;
  }
`

const JET_VANE_FRAGMENT_SHADER = /* glsl */ `
  uniform float uTime;
  uniform float uIntensity;
  uniform float uSeed;

  varying vec2 vUv;
  varying vec3 vNormalW;
  varying vec3 vWorldPos;

  float hash21(vec2 p) {
    p = fract(p * vec2(123.34, 456.21));
    p += dot(p, p + 45.32);
    return fract(p.x * p.y);
  }

  float noise2(vec2 p) {
    vec2 i = floor(p);
    vec2 f = fract(p);
    vec2 u = f * f * (3.0 - 2.0 * f);
    float a = hash21(i);
    float b = hash21(i + vec2(1.0, 0.0));
    float c = hash21(i + vec2(0.0, 1.0));
    float d = hash21(i + vec2(1.0, 1.0));
    return mix(mix(a, b, u.x), mix(c, d, u.x), u.y);
  }

  float fbm(vec2 p) {
    float v = 0.62 * noise2(p);
    v += 0.38 * noise2(p * 2.15 + vec2(17.1, 9.4));
    return v;
  }

  void main() {
    float along = clamp(vUv.y, 0.0, 1.0);
    float radial = abs(vUv.x - 0.5) * 2.0;

    // Fade ribbon vanes smoothly when viewed edge-on so crossed planes never show seams
    vec3 viewDir = normalize(cameraPosition - vWorldPos);
    float ndotv = abs(dot(normalize(vNormalW), viewDir));
    float viewFade = smoothstep(0.05, 0.44, ndotv);
    if (viewFade < 0.01) discard;

    // Supersonic backward-advected plasma turbulence
    vec2 flowUv = vec2((vUv.x - 0.5) * 3.0, along * 5.8 - uTime * 23.0 + uSeed);
    float n1 = fbm(flowUv);
    float n2 = fbm(flowUv * vec2(2.4, 1.9) + vec2(3.7, -uTime * 11.0));

    float flutter = (n1 - 0.5) * (0.14 + along * 0.62) + (n2 - 0.5) * 0.22 * along;
    float warpedR = max(0.0, radial + flutter);

    // Tight incandescent inner jet core decaying naturally into turbulent wake
    float coreWidth = mix(9.2, 3.1, pow(along, 0.85));
    float innerCore = exp(-warpedR * warpedR * coreWidth) * pow(1.0 - along, 1.35);

    // Supersonic Mach shock diamonds pulsing near the tailpipe throat
    float diamondWave = pow(max(0.0, cos(along * 26.0 - uTime * 36.0 + uSeed * 4.1)), 4.0);
    float diamonds = diamondWave * exp(-radial * radial * 10.5) * smoothstep(0.62, 0.02, along);

    // Outer plasma body + crackling wispy lightning-like side tendrils
    float bodyFlame = exp(-warpedR * warpedR * 3.1) * (0.55 + 0.72 * n1);
    float tendrilBand = exp(-pow((radial - (0.38 + along * 0.22)) * 2.5, 2.0));
    float tendrils = smoothstep(0.54, 0.88, n2) * tendrilBand * smoothstep(0.03, 0.16, along);

    float axialEnv = smoothstep(0.0, 0.035, along) * pow(max(0.0, 1.0 - along), 1.32);
    float radialCut = smoothstep(1.0, 0.55, radial);

    float energy = (innerCore * 1.45 + diamonds * 1.25 + bodyFlame * 0.85 + tendrils * 0.78) * axialEnv * radialCut * viewFade * uIntensity;
    if (energy < 0.008) discard;

    vec3 deepCobalt = vec3(0.02, 0.24, 0.98);
    vec3 electricBlue = vec3(0.05, 0.68, 1.00);
    vec3 plasmaWhite = vec3(0.95, 0.99, 1.00);

    vec3 col = mix(deepCobalt, electricBlue, clamp(bodyFlame * 0.95 + tendrils * 0.45, 0.0, 1.0));
    col = mix(col, plasmaWhite, clamp(innerCore * 0.8 + diamonds * 0.95, 0.0, 1.0));

    float alpha = clamp(energy * 0.95, 0.0, 0.96);
    gl_FragColor = vec4(col * (1.05 + innerCore * 0.45 + diamonds * 0.55), alpha);
  }
`

const JET_CORE_FRAGMENT_SHADER = /* glsl */ `
  uniform float uTime;
  uniform float uIntensity;
  uniform float uSeed;

  varying vec2 vUv;
  varying vec3 vNormalW;
  varying vec3 vWorldPos;

  float hash21(vec2 p) {
    p = fract(p * vec2(127.1, 311.7));
    p += dot(p, p + 31.7);
    return fract(p.x * p.y);
  }

  float noise2(vec2 p) {
    vec2 i = floor(p);
    vec2 f = fract(p);
    vec2 u = f * f * (3.0 - 2.0 * f);
    return mix(
      mix(hash21(i), hash21(i + vec2(1.0, 0.0)), u.x),
      mix(hash21(i + vec2(0.0, 1.0)), hash21(i + vec2(1.0, 1.0)), u.x),
      u.y
    );
  }

  void main() {
    float along = clamp(vUv.y, 0.0, 1.0);
    vec3 viewDir = normalize(cameraPosition - vWorldPos);

    // Soft Fresnel feathering ensures zero hard conical polygon edges at any view angle
    float centerFacing = abs(dot(normalize(vNormalW), viewDir));
    float fresnelSoft = pow(centerFacing, 1.25);

    float turb = noise2(vec2(vUv.x * 8.0 + uSeed, along * 9.0 - uTime * 30.0));
    float diamonds = pow(max(0.0, cos(along * 24.0 - uTime * 36.0 + uSeed * 3.0)), 3.0) * smoothstep(0.68, 0.02, along);

    float axialFade = smoothstep(0.0, 0.04, along) * pow(max(0.0, 1.0 - along), 1.55);
    float heat = (0.58 + 0.52 * turb + diamonds * 0.9) * fresnelSoft * axialFade * uIntensity;
    if (heat < 0.008) discard;

    vec3 outerBlue = vec3(0.03, 0.52, 1.00);
    vec3 throatWhite = vec3(0.96, 0.99, 1.00);
    float coreMix = clamp(smoothstep(0.38, 0.0, along) * 0.85 + diamonds * 0.65, 0.0, 1.0);
    vec3 col = mix(outerBlue, throatWhite, coreMix);

    gl_FragColor = vec4(col * (1.05 + coreMix * 0.5), clamp(heat * 0.94, 0.0, 0.96));
  }
`

const ASPHALT_GLOW_FRAGMENT_SHADER = /* glsl */ `
  uniform float uTime;
  uniform float uIntensity;
  uniform float uSeed;

  varying vec2 vUv;

  float hash21(vec2 p) {
    p = fract(p * vec2(91.7, 213.4));
    p += dot(p, p + 19.3);
    return fract(p.x * p.y);
  }

  float noise2(vec2 p) {
    vec2 i = floor(p);
    vec2 f = fract(p);
    vec2 u = f * f * (3.0 - 2.0 * f);
    return mix(
      mix(hash21(i), hash21(i + vec2(1.0, 0.0)), u.x),
      mix(hash21(i + vec2(0.0, 1.0)), hash21(i + vec2(1.0, 1.0)), u.x),
      u.y
    );
  }

  void main() {
    float x = abs(vUv.x - 0.5) * 2.0;
    float along = clamp(vUv.y, 0.0, 1.0);

    float beamSpread = mix(0.24, 0.88, along);
    float radial = exp(-pow(x / beamSpread, 2.0) * 2.2);
    float axial = smoothstep(0.0, 0.14, along) * pow(max(0.0, 1.0 - along), 1.45);
    float shimmer = 0.82 + 0.24 * noise2(vec2(vUv.x * 5.0 + uSeed, along * 8.0 - uTime * 22.0));

    float strength = radial * axial * shimmer * uIntensity;
    if (strength < 0.008) discard;

    vec3 deepBlue = vec3(0.02, 0.36, 0.98);
    vec3 skyGlow = vec3(0.18, 0.76, 1.00);
    vec3 col = mix(deepBlue, skyGlow, clamp(radial * (1.0 - along * 0.7), 0.0, 1.0));

    gl_FragColor = vec4(col, clamp(strength * 0.32, 0.0, 0.42));
  }
`

/**
 * Builds 5 crossed, gently flaring longitudinal plume sheets centered on Z=0..-1
 * (`uv.y = 0` at exhaust nozzle -> `1` at jet tip).
 */
function buildJetVanesGeometry(vaneCount = 5, lengthSegments = 18): BufferGeometry {
  const positions: number[] = []
  const normals: number[] = []
  const uvs: number[] = []
  const indices: number[] = []

  const rStart = 0.072
  const rEnd = 0.34
  let vertOffset = 0

  for (let v = 0; v < vaneCount; v++) {
    const angle = (v / vaneCount) * Math.PI
    const ux = Math.cos(angle)
    const uy = Math.sin(angle)
    const nx = -Math.sin(angle)
    const ny = Math.cos(angle)

    for (let s = 0; s <= lengthSegments; s++) {
      const t = s / lengthSegments
      const z = 0.05 - t * 1.05
      const r = rStart + Math.pow(t, 0.84) * (rEnd - rStart)

      positions.push(-ux * r, -uy * r, z, ux * r, uy * r, z)
      normals.push(nx, ny, 0, nx, ny, 0)
      uvs.push(0, t, 1, t)
    }

    for (let s = 0; s < lengthSegments; s++) {
      const row = vertOffset + s * 2
      indices.push(row, row + 1, row + 2, row + 1, row + 3, row + 2)
    }

    vertOffset += (lengthSegments + 1) * 2
  }

  const geo = new BufferGeometry()
  geo.setAttribute('position', new Float32BufferAttribute(positions, 3))
  geo.setAttribute('normal', new Float32BufferAttribute(normals, 3))
  geo.setAttribute('uv', new Float32BufferAttribute(uvs, 2))
  geo.setIndex(indices)
  return geo
}

/**
 * Builds an open flared volumetric sheath around the jet axis with `uv.y = 0` at exhaust nozzle
 * and `uv.y = 1` at the far jet tail.
 */
function buildJetCoreShellGeometry(): BufferGeometry {
  const geo = new CylinderGeometry(0.21, 0.055, 1.0, 24, 16, true)
  geo.rotateX(-Math.PI / 2)
  geo.translate(0, 0, -0.47)
  return geo
}

function createNozzleFlareTexture(): CanvasTexture {
  const size = 128
  const canvas = document.createElement('canvas')
  canvas.width = size
  canvas.height = size
  const ctx = canvas.getContext('2d')!
  const half = size / 2
  const grad = ctx.createRadialGradient(half, half, 2, half, half, half)
  grad.addColorStop(0, 'rgba(255, 255, 255, 1)')
  grad.addColorStop(0.16, 'rgba(224, 248, 255, 0.96)')
  grad.addColorStop(0.38, 'rgba(56, 189, 248, 0.72)')
  grad.addColorStop(0.68, 'rgba(37, 99, 235, 0.28)')
  grad.addColorStop(1, 'rgba(29, 78, 216, 0)')
  ctx.fillStyle = grad
  ctx.fillRect(0, 0, size, size)
  const tex = new CanvasTexture(canvas)
  tex.needsUpdate = true
  return tex
}

function createPlasmaSparkTexture(): CanvasTexture {
  const w = 64
  const h = 128
  const canvas = document.createElement('canvas')
  canvas.width = w
  canvas.height = h
  const ctx = canvas.getContext('2d')!
  ctx.clearRect(0, 0, w, h)

  ctx.save()
  ctx.translate(w / 2, h / 2)
  ctx.scale(0.38, 1)
  const grad = ctx.createRadialGradient(0, 0, 1, 0, 0, h * 0.48)
  grad.addColorStop(0, 'rgba(255, 255, 255, 1)')
  grad.addColorStop(0.24, 'rgba(186, 238, 255, 0.92)')
  grad.addColorStop(0.58, 'rgba(37, 130, 255, 0.45)')
  grad.addColorStop(1, 'rgba(29, 78, 216, 0)')
  ctx.fillStyle = grad
  ctx.fillRect(-w * 2, -h, w * 4, h * 2)
  ctx.restore()

  const tex = new CanvasTexture(canvas)
  tex.needsUpdate = true
  return tex
}

export interface NitroTailFlamesProps {
  activeRef: React.RefObject<{ active: boolean; strength: number }>
  exhaustOffsets: Array<[number, number, number]>
}

/**
 * High-detail procedural GLSL nitro afterburner jets mounted at each car's exhaust tips:
 * volumetric shock-diamond plasma plumes, wispy side filaments, throat bloom sprites,
 * and dynamic asphalt road reflections.
 */
export function NitroTailFlames({ activeRef, exhaustOffsets }: NitroTailFlamesProps) {
  const flamesGroupRef = useRef<Group>(null)
  const plumeRefs = useRef<Array<Group | null>>([])
  const spriteRefs = useRef<Array<Sprite | null>>([])
  const asphaltRefs = useRef<Array<Group | null>>([])
  const lightRef = useRef<PointLight>(null)
  const prewarmFramesRef = useRef(2)

  const vaneGeo = useMemo(() => buildJetVanesGeometry(5, 16), [])
  const coreGeo = useMemo(() => buildJetCoreShellGeometry(), [])
  const nozzleTex = useMemo(() => createNozzleFlareTexture(), [])

  const nozzleSpriteMat = useMemo(
    () =>
      new SpriteMaterial({
        map: nozzleTex,
        color: '#e0f2fe',
        transparent: true,
        opacity: 0.9,
        blending: AdditiveBlending,
        depthWrite: false,
        toneMapped: false,
      }),
    [nozzleTex],
  )

  // Shared pre-warmable ShaderMaterials avoid compiling duplicate programs or toggling PointLight counts mid-race
  const sharedShaders = useMemo(() => {
    const vaneMat = new ShaderMaterial({
      vertexShader: JET_VERTEX_SHADER,
      fragmentShader: JET_VANE_FRAGMENT_SHADER,
      uniforms: {
        uTime: { value: 0 },
        uIntensity: { value: 0.002 },
        uSeed: { value: 0.37 },
      },
      transparent: true,
      blending: NormalBlending,
      depthWrite: false,
      side: DoubleSide,
      toneMapped: false,
    })
    const coreMat = new ShaderMaterial({
      vertexShader: JET_VERTEX_SHADER,
      fragmentShader: JET_CORE_FRAGMENT_SHADER,
      uniforms: {
        uTime: { value: 0 },
        uIntensity: { value: 0.002 },
        uSeed: { value: 0.37 },
      },
      transparent: true,
      blending: NormalBlending,
      depthWrite: false,
      side: DoubleSide,
      toneMapped: false,
    })
    const asphaltMat = new ShaderMaterial({
      vertexShader: JET_VERTEX_SHADER,
      fragmentShader: ASPHALT_GLOW_FRAGMENT_SHADER,
      uniforms: {
        uTime: { value: 0 },
        uIntensity: { value: 0.002 },
        uSeed: { value: 0.37 },
      },
      transparent: true,
      blending: NormalBlending,
      depthWrite: false,
      polygonOffset: true,
      polygonOffsetFactor: -2,
      polygonOffsetUnits: -2,
      toneMapped: false,
    })
    return { vaneMat, coreMat, asphaltMat }
  }, [])

  useEffect(() => {
    return () => {
      vaneGeo.dispose()
      coreGeo.dispose()
      nozzleTex.dispose()
      nozzleSpriteMat.dispose()
      sharedShaders.vaneMat.dispose()
      sharedShaders.coreMat.dispose()
      sharedShaders.asphaltMat.dispose()
    }
  }, [vaneGeo, coreGeo, nozzleTex, nozzleSpriteMat, sharedShaders])

  const intensitySmoothRef = useRef(0)

  useFrame((state, rawDelta) => {
    const dt = Math.min(0.05, rawDelta)
    const st = activeRef.current
    const target = st?.active ? Math.max(0.7, Math.min(1.45, st.strength)) : 0
    intensitySmoothRef.current +=
      (target - intensitySmoothRef.current) * (1 - Math.exp(-(target > 0 ? 24 : 18) * dt))

    const blend = intensitySmoothRef.current
    const warming = prewarmFramesRef.current > 0
    if (warming) {
      prewarmFramesRef.current -= 1
    }
    const visible = warming || blend > 0.025

    if (flamesGroupRef.current) {
      flamesGroupRef.current.visible = visible
    }
    if (!visible) {
      if (lightRef.current) lightRef.current.intensity = 0
      return
    }

    const t = state.clock.elapsedTime
    const activeBlend = warming && blend <= 0.025 ? 0.002 : blend
    for (let i = 0; i < exhaustOffsets.length; i++) {
      const pulse = 0.92 + Math.sin(t * 48 + i * 2.1) * 0.08 + Math.cos(t * 83 + i) * 0.05
      const jetLen = warming && blend <= 0.025 ? 0.001 : (1.35 + activeBlend * 0.65) * pulse
      const radScale = warming && blend <= 0.025 ? 0.001 : 0.78 + activeBlend * 0.22

      const plumeG = plumeRefs.current[i]
      if (plumeG) {
        plumeG.scale.set(radScale, radScale, jetLen)
      }

      const sp = spriteRefs.current[i]
      if (sp) {
        const spSize =
          warming && blend <= 0.025
            ? 0.001
            : (0.48 + activeBlend * 0.16) * (0.94 + Math.sin(t * 62 + i) * 0.06)
        sp.scale.set(spSize, spSize, 1)
      }

      const asp = asphaltRefs.current[i]
      if (asp) {
        if (warming && blend <= 0.025) {
          asp.scale.set(0.001, 1, 0.001)
        } else {
          asp.scale.set(1 + activeBlend * 0.22, 1, 0.88 + activeBlend * 0.34)
        }
      }
    }

    const uVal = warming && blend <= 0.025 ? 0.002 : Math.min(1.5, activeBlend * 1.08)
    sharedShaders.vaneMat.uniforms.uTime.value = t
    sharedShaders.vaneMat.uniforms.uIntensity.value = uVal
    sharedShaders.coreMat.uniforms.uTime.value = t
    sharedShaders.coreMat.uniforms.uIntensity.value = uVal
    sharedShaders.asphaltMat.uniforms.uTime.value = t
    sharedShaders.asphaltMat.uniforms.uIntensity.value =
      warming && blend <= 0.025 ? 0.002 : Math.min(1.35, activeBlend)

    nozzleSpriteMat.opacity =
      warming && blend <= 0.025 ? 0.002 : Math.min(0.95, 0.82 * activeBlend)
    if (lightRef.current) {
      lightRef.current.intensity =
        warming && blend <= 0.025
          ? 0
          : activeBlend * 4.8 + Math.sin(t * 52) * 0.45 * activeBlend
    }
  })

  const rearZ = exhaustOffsets[0]?.[2] ?? -2.4
  const avgY = exhaustOffsets[0]?.[1] ?? 0.25

  return (
    <group>
      <group ref={flamesGroupRef}>
        {exhaustOffsets.map((offset, idx) => (
          <group key={idx}>
            <group position={offset} rotation={[0.028, 0, 0]}>
              <group
                ref={(el) => {
                  plumeRefs.current[idx] = el
                }}
              >
                <mesh geometry={coreGeo} material={sharedShaders.coreMat} renderOrder={4} />
                <mesh geometry={vaneGeo} material={sharedShaders.vaneMat} renderOrder={5} />
              </group>
              <sprite
                ref={(el) => {
                  spriteRefs.current[idx] = el
                }}
                position={[0, 0, -0.02]}
                material={nozzleSpriteMat}
                renderOrder={6}
              />
            </group>

            <group
              ref={(el) => {
                asphaltRefs.current[idx] = el
              }}
              position={[offset[0], 0.036, offset[2] - 1.15]}
            >
              <mesh
                rotation={[-Math.PI / 2, 0, 0]}
                material={sharedShaders.asphaltMat}
                renderOrder={3}
              >
                <planeGeometry args={[0.85, 2.2]} />
              </mesh>
            </group>
          </group>
        ))}
      </group>

      {/* Keep PointLight permanently mounted outside visibility toggles so NUM_POINT_LIGHTS never triggers shader recompiles */}
      {!IS_PHONE && <pointLight
        ref={lightRef}
        position={[0, avgY + 0.14, rearZ - 0.55]}
        color="#38bdf8"
        intensity={0}
        distance={7.8}
        decay={2}
      />}
    </group>
  )
}

export interface NitroTrailParticlesProps {
  emitRef: React.RefObject<NitroEmitState>
}

/**
 * Instanced velocity-aligned supersonic plasma sparks & ionized exhaust streak wisps
 * trailing behind the vehicle during boost.
 */
export function NitroTrailParticles({ emitRef }: NitroTrailParticlesProps) {
  const meshRef = useRef<InstancedMesh>(null)
  const spriteTex = useMemo(() => createPlasmaSparkTexture(), [])

  useEffect(() => {
    return () => {
      spriteTex.dispose()
    }
  }, [spriteTex])

  const particles = useMemo<ExhaustParticle[]>(
    () =>
      Array.from({ length: TRAIL_COUNT }, () => ({
        alive: false,
        age: 0,
        life: 0.22,
        pos: new Vector3(),
        vel: new Vector3(),
        width: 0.06,
        length: 0.45,
        colorMix: 0,
      })),
    [],
  )

  const cursorRef = useRef(0)
  const spawnAccumRef = useRef(0)

  const dummyMatrix = useMemo(() => new Matrix4(), [])
  const basisMatrix = useMemo(() => new Matrix4(), [])
  const dummyPos = useMemo(() => new Vector3(), [])
  const dummyScale = useMemo(() => new Vector3(), [])
  const zeroScale = useMemo(() => new Vector3(0, 0, 0), [])
  const dummyColor = useMemo(() => new Color(), [])
  const tmpLocal = useMemo(() => new Vector3(), [])
  const tangentAxis = useMemo(() => new Vector3(), [])
  const viewAxis = useMemo(() => new Vector3(), [])
  const sideAxis = useMemo(() => new Vector3(), [])
  const normalAxis = useMemo(() => new Vector3(), [])
  const fallbackAxis = useMemo(() => new Vector3(0, 1, 0), [])
  const tmpRotQuat = useMemo(() => new Matrix4(), [])
  const rotEulerDummy = useMemo(() => new Vector3(0, 1, 0), [])

  useEffect(() => {
    const mesh = meshRef.current
    if (!mesh) return
    dummyMatrix.makeScale(0, 0, 0)
    dummyColor.setRGB(1, 1, 1)
    for (let i = 0; i < TRAIL_COUNT; i++) {
      mesh.setMatrixAt(i, dummyMatrix)
      mesh.setColorAt(i, dummyColor)
    }
    mesh.instanceMatrix.needsUpdate = true
    if (mesh.instanceColor) mesh.instanceColor.needsUpdate = true
  }, [dummyMatrix, dummyColor])

  useFrame((state, rawDelta) => {
    const dt = Math.min(0.05, rawDelta)
    const mesh = meshRef.current
    if (!mesh) return

    const emit = emitRef.current
    if (emit && emit.active && emit.exhaustOffsets.length > 0) {
      spawnAccumRef.current += dt
      const interval = 0.011
      while (spawnAccumRef.current >= interval) {
        spawnAccumRef.current -= interval
        const fwdX = Math.sin(emit.carYaw)
        const fwdZ = Math.cos(emit.carYaw)
        const leftX = Math.cos(emit.carYaw)
        const leftZ = -Math.sin(emit.carYaw)

        for (let e = 0; e < emit.exhaustOffsets.length; e++) {
          const [ox, oy, oz] = emit.exhaustOffsets[e]
          const blastDist = 0.35 + Math.random() * 0.65
          tmpLocal.set(
            emit.carPos.x + leftX * ox + fwdX * (oz - blastDist),
            emit.carPos.y + oy + (Math.random() - 0.45) * 0.08,
            emit.carPos.z + leftZ * ox + fwdZ * (oz - blastDist),
          )

          const p = particles[cursorRef.current]
          cursorRef.current = (cursorRef.current + 1) % TRAIL_COUNT
          p.alive = true
          p.age = 0
          p.life = 0.14 + Math.random() * 0.12
          p.pos.copy(tmpLocal)
          const ejectSpeed = 14 + emit.strength * 8
          p.vel.set(
            emit.velX * 0.25 - fwdX * ejectSpeed + (Math.random() - 0.5) * 2.2,
            emit.velY * 0.2 + (Math.random() - 0.3) * 1.1,
            emit.velZ * 0.25 - fwdZ * ejectSpeed + (Math.random() - 0.5) * 2.2,
          )
          p.width = 0.045 + Math.random() * 0.05
          p.length = 0.45 + Math.random() * 0.55 + emit.strength * 0.22
          p.colorMix = Math.random()
        }
      }
    } else {
      spawnAccumRef.current = 0
    }

    const camPos = state.camera.position

    for (let i = 0; i < TRAIL_COUNT; i++) {
      const p = particles[i]
      if (!p.alive) {
        dummyMatrix.makeScale(0, 0, 0)
        mesh.setMatrixAt(i, dummyMatrix)
        continue
      }

      p.age += dt
      if (p.age >= p.life) {
        p.alive = false
        dummyMatrix.makeScale(0, 0, 0)
        mesh.setMatrixAt(i, dummyMatrix)
        continue
      }

      const progress = p.age / p.life
      p.pos.addScaledVector(p.vel, dt)
      p.vel.multiplyScalar(1 - Math.min(1, dt * 4.5))

      tangentAxis.copy(p.vel)
      if (tangentAxis.lengthSq() < 1e-4) {
        tangentAxis.copy(rotEulerDummy)
      } else {
        tangentAxis.normalize()
      }

      viewAxis.subVectors(camPos, p.pos).normalize()
      sideAxis.crossVectors(tangentAxis, viewAxis)
      if (sideAxis.lengthSq() < 1e-4) {
        sideAxis.crossVectors(tangentAxis, fallbackAxis)
      }
      sideAxis.normalize()
      normalAxis.crossVectors(sideAxis, tangentAxis).normalize()

      const fade = 1 - progress
      const w = p.width * (0.4 + fade * 0.85)
      const len = p.length * (0.55 + fade * 0.75)

      basisMatrix.makeBasis(sideAxis, tangentAxis, normalAxis)
      dummyScale.set(w, len, 1)
      basisMatrix.scale(dummyScale)
      basisMatrix.setPosition(p.pos)
      mesh.setMatrixAt(i, basisMatrix)

      // White-cyan hot ionization fading into electric royal blue
      if (progress < 0.3) {
        dummyColor.setRGB(0.75 + p.colorMix * 0.25, 0.94, 1.0)
      } else {
        const cool = Math.max(0, 1 - (progress - 0.3) / 0.7)
        dummyColor.setRGB(0.12 * cool, 0.45 * cool + 0.15, 0.98 * cool + 0.12)
      }
      mesh.setColorAt(i, dummyColor)
    }

    mesh.instanceMatrix.needsUpdate = true
    if (mesh.instanceColor) mesh.instanceColor.needsUpdate = true

    void dummyPos
    void zeroScale
    void tmpRotQuat
  })

  return (
    <instancedMesh
      ref={meshRef}
      args={[undefined, undefined, TRAIL_COUNT]}
      frustumCulled={false}
      renderOrder={6}
    >
      <planeGeometry args={[1, 1]} />
      <meshBasicMaterial
        map={spriteTex}
        transparent
        opacity={0.86}
        blending={AdditiveBlending}
        depthWrite={false}
        side={DoubleSide}
        toneMapped={false}
      />
    </instancedMesh>
  )
}
