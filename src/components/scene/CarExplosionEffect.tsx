import { useMemo, useRef } from 'react'
import { useFrame } from '@react-three/fiber'
import {
  AdditiveBlending,
  CanvasTexture,
  Color,
  Group,
  Material,
  Mesh,
  SRGBColorSpace,
  Sprite,
  SpriteMaterial,
} from 'three'

export interface CarExplosionState {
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

export function CarExplosionEffect({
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
