import { memo, useEffect, useMemo, useRef } from 'react'
import { useFrame } from '@react-three/fiber'
import { BackSide, Mesh, ShaderMaterial, Vector3 } from 'three'

const SKY_VERTEX_SHADER = /* glsl */ `
  varying vec3 vWorldDir;
  void main() {
    vWorldDir = position;
    gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
  }
`

const SKY_FRAGMENT_SHADER = /* glsl */ `
  uniform vec3 uSunDir;
  uniform vec3 uHorizonColor;
  uniform float uTime;
  varying vec3 vWorldDir;

  float hash21(vec2 p) {
    p = fract(p * vec2(123.34, 456.21));
    p += dot(p, p + 45.32);
    return fract(p.x * p.y);
  }

  float hash31(vec3 p) {
    p = fract(p * 0.1031);
    p += dot(p, p.yzx + 33.33);
    return fract((p.x + p.y) * p.z);
  }

  float valueNoise(vec2 p) {
    vec2 i = floor(p);
    vec2 f = fract(p);
    f = f * f * (3.0 - 2.0 * f);
    float a = hash21(i);
    float b = hash21(i + vec2(1.0, 0.0));
    float c = hash21(i + vec2(0.0, 1.0));
    float d = hash21(i + vec2(1.0, 1.0));
    return mix(mix(a, b, f.x), mix(c, d, f.x), f.y);
  }

  float fbmClouds(vec2 p) {
    float val = 0.0;
    float amp = 0.5;
    mat2 rot = mat2(0.8, 0.6, -0.6, 0.8);
    for (int i = 0; i < 4; i++) {
      val += amp * valueNoise(p);
      p = rot * p * 2.04 + vec2(7.3, -4.1);
      amp *= 0.5;
    }
    return val;
  }

  void main() {
    vec3 dir = normalize(vWorldDir);
    float elev = clamp(dir.y, -0.2, 1.0);
    float upFactor = pow(max(0.0, elev), 0.58);

    // Rich deep twilight gradient aligned with scene fog & purple dusk IBL
    vec3 zenithCol = vec3(0.008, 0.009, 0.032);
    vec3 midTwilight = vec3(0.034, 0.019, 0.075);
    vec3 horizonBase = uHorizonColor;

    vec3 skyCol = mix(horizonBase, midTwilight, smoothstep(0.0, 0.28, upFactor));
    skyCol = mix(skyCol, zenithCol, smoothstep(0.24, 0.92, upFactor));

    // Sunward golden-amber & rose sunset scattering along horizon
    float sunCos = max(0.0, dot(dir, uSunDir));
    float horizonBand = exp(-max(0.0, elev) * 5.2);
    skyCol += vec3(0.28, 0.085, 0.14) * pow(sunCos, 3.0) * horizonBand * 0.95;
    skyCol += vec3(0.58, 0.24, 0.075) * pow(sunCos, 10.0) * horizonBand * 1.15;

    // Crisp sun core & soft Mie atmospheric corona above skyline
    float sunHalo = pow(sunCos, 96.0) * 0.72 + smoothstep(0.9982, 0.9997, sunCos) * 1.8;
    skyCol += vec3(1.0, 0.76, 0.48) * sunHalo * smoothstep(-0.04, 0.05, dir.y);

    // Faint high-altitude stars in dark zenith away from sunset glare
    if (dir.y > 0.22) {
      vec3 starGrid = floor(dir * 260.0);
      vec3 cellFrac = fract(dir * 260.0) - 0.5;
      float seed = hash31(starGrid);
      if (seed > 0.9935) {
        float dist = length(cellFrac);
        float twinkle = 0.72 + 0.28 * sin(uTime * 1.8 + seed * 90.0);
        float starMask = smoothstep(0.28, 0.04, dist) * smoothstep(0.22, 0.55, dir.y);
        float glareAtten = 1.0 - smoothstep(0.35, 0.85, sunCos);
        skyCol += vec3(0.82, 0.86, 1.0) * starMask * glareAtten * twinkle * 0.95;
      }
    }

    // Layered drifting dusk clouds with sunward rim lighting and horizon fade
    if (dir.y > 0.015) {
      vec2 cloudUv = (dir.xz / (dir.y + 0.19)) * 0.75 + uTime * vec2(0.011, 0.006);
      float density = fbmClouds(cloudUv);
      float wisps = fbmClouds(cloudUv * 2.1 - uTime * vec2(0.007, 0.004));
      float cloudCov = smoothstep(0.47, 0.76, density * 0.78 + wisps * 0.26);
      float horizonFade = smoothstep(0.015, 0.19, dir.y);
      cloudCov *= horizonFade * 0.78;

      float sunLit = smoothstep(0.25, 0.88, sunCos);
      vec3 cloudShadow = vec3(0.022, 0.015, 0.046);
      vec3 cloudRim = mix(vec3(0.22, 0.10, 0.21), vec3(0.72, 0.34, 0.21), sunLit);
      float rimEdge = smoothstep(0.78, 0.42, density);
      vec3 cloudColor = mix(cloudShadow, cloudRim, 0.32 + 0.68 * rimEdge * (0.35 + 0.65 * sunLit));

      skyCol = mix(skyCol, cloudColor, cloudCov);
    }

    // Match below-horizon color seamlessly into fog
    if (dir.y < 0.0) {
      skyCol = mix(horizonBase, vec3(0.015, 0.01, 0.028), smoothstep(0.0, -0.18, dir.y));
    }

    gl_FragColor = vec4(skyCol, 1.0);
    #include <tonemapping_fragment>
    #include <colorspace_fragment>
  }
`

export interface RealisticSkyProps {
  /** Normalized direction pointing toward the sunset/dusk key light source. */
  sunDirection: [number, number, number]
}

/**
 * Full-sphere atmospheric dusk sky dome featuring sunset horizon scattering,
 * drifting backlit twilight clouds, subtle zenith stars, and fog-matched haze.
 */
export const RealisticSky = memo(function RealisticSky({ sunDirection }: RealisticSkyProps) {
  const meshRef = useRef<Mesh>(null)

  const material = useMemo(() => {
    const sunVec = new Vector3(sunDirection[0], sunDirection[1], sunDirection[2]).normalize()
    // Linear RGB equivalent of horizon fog #432c52 for seamless building silhouette blend
    const horizonLinear = new Vector3(0.056, 0.025, 0.084)

    return new ShaderMaterial({
      side: BackSide,
      depthWrite: false,
      fog: false,
      uniforms: {
        uSunDir: { value: sunVec },
        uHorizonColor: { value: horizonLinear },
        uTime: { value: 0 },
      },
      vertexShader: SKY_VERTEX_SHADER,
      fragmentShader: SKY_FRAGMENT_SHADER,
    })
  }, [sunDirection])

  useEffect(() => {
    return () => {
      material.dispose()
    }
  }, [material])

  useFrame((state, rawDelta) => {
    material.uniforms.uTime.value += Math.min(0.05, rawDelta)
    if (meshRef.current) {
      meshRef.current.position.copy(state.camera.position)
    }
  })

  return (
    <mesh ref={meshRef} renderOrder={-10} frustumCulled={false} material={material}>
      <sphereGeometry args={[620, 48, 32]} />
    </mesh>
  )
})
