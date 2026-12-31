import { useRef } from 'react'
import { useFrame } from '@react-three/fiber'
import { AmbientLight, Color, Fog, HemisphereLight, Object3D, PointLight } from 'three'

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
export function TunnelAtmosphereController({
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
