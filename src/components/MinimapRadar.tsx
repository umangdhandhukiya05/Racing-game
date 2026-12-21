import { useEffect, useRef } from 'react'
import { liveHudTelemetry } from '../utils/hudTelemetry'

interface MinimapRadarProps {
  size?: number
}

export function MinimapRadar({ size = 158 }: MinimapRadarProps) {
  const canvasRef = useRef<HTMLCanvasElement | null>(null)
  const northBadgeRef = useRef<HTMLDivElement | null>(null)

  useEffect(() => {
    let rafId = 0

    const draw = () => {
      const canvas = canvasRef.current
      if (canvas) {
        const dpr = Math.min(2, window.devicePixelRatio || 1)
        const targetPx = Math.round(size * dpr)
        if (canvas.width !== targetPx || canvas.height !== targetPx) {
          canvas.width = targetPx
          canvas.height = targetPx
        }

        const ctx = canvas.getContext('2d')
        if (ctx) {
          ctx.setTransform(dpr, 0, 0, dpr, 0, 0)
          const r = size * 0.5
          const cx = r
          const cy = r
          // Place player anchor slightly below center so upcoming turns are clearly visible ahead
          const anchorY = r + r * 0.28
          // World scale: ~0.95 px per meter -> shows ~125m ahead and ~80m left/right
          const zoom = 0.92

          ctx.clearRect(0, 0, size, size)

          // Clip strictly inside circular radar disc
          ctx.save()
          ctx.beginPath()
          ctx.arc(cx, cy, r - 2, 0, Math.PI * 2)
          ctx.clip()

          // Dark slate terrain backdrop with subtle radial depth
          const bgGrad = ctx.createRadialGradient(cx, anchorY, 8, cx, cy, r)
          bgGrad.addColorStop(0, 'rgba(18, 26, 38, 0.88)')
          bgGrad.addColorStop(1, 'rgba(8, 12, 18, 0.94)')
          ctx.fillStyle = bgGrad
          ctx.fillRect(0, 0, size, size)

          const { x: px, z: pz, yaw } = liveHudTelemetry.player
          const sinY = Math.sin(yaw)
          const cosY = Math.cos(yaw)

          const toScreen = (wx: number, wz: number) => {
            const dx = wx - px
            const dz = wz - pz
            const rightM = dx * -cosY + dz * sinY
            const fwdM = dx * sinY + dz * cosY
            return {
              x: cx + rightM * zoom,
              y: anchorY - fwdM * zoom,
            }
          }

          // Subtle radar range rings centered around the player car
          ctx.strokeStyle = 'rgba(148, 163, 184, 0.12)'
          ctx.lineWidth = 1
          for (const distM of [45, 95]) {
            ctx.beginPath()
            ctx.arc(cx, anchorY, distM * zoom, 0, Math.PI * 2)
            ctx.stroke()
          }

          // Surrounding city building footprints in muted slate
          const buildings = liveHudTelemetry.buildings
          if (buildings.length > 0) {
            ctx.fillStyle = 'rgba(42, 54, 72, 0.72)'
            ctx.strokeStyle = 'rgba(100, 116, 139, 0.25)'
            ctx.lineWidth = 0.75
            for (let i = 0; i < buildings.length; i++) {
              const b = buildings[i]
              const dx = b.x - px
              const dz = b.z - pz
              if (dx * dx + dz * dz > 220 * 220) continue
              const sp = toScreen(b.x, b.z)
              ctx.save()
              ctx.translate(sp.x, sp.y)
              ctx.rotate(yaw - b.yaw)
              const bw = b.w * zoom
              const bd = b.d * zoom
              ctx.fillRect(-bw * 0.5, -bd * 0.5, bw, bd)
              ctx.strokeRect(-bw * 0.5, -bd * 0.5, bw, bd)
              ctx.restore()
            }
          }

          // Road corridor & golden route ribbon
          const pts = liveHudTelemetry.trackPoints
          if (pts.length > 2) {
            ctx.lineJoin = 'round'
            ctx.lineCap = 'round'

            ctx.beginPath()
            for (let i = 0; i < pts.length; i++) {
              const sp = toScreen(pts[i].x, pts[i].z)
              if (i === 0) ctx.moveTo(sp.x, sp.y)
              else ctx.lineTo(sp.x, sp.y)
            }
            if (liveHudTelemetry.trackClosed) {
              ctx.closePath()
            }

            // Outer shoulder border
            ctx.strokeStyle = 'rgba(15, 23, 42, 0.95)'
            ctx.lineWidth = 17 * zoom
            ctx.stroke()

            // Asphalt lane bed
            ctx.strokeStyle = 'rgba(64, 78, 98, 0.92)'
            ctx.lineWidth = 13.5 * zoom
            ctx.stroke()

            // Warm gold driving route line inspired by reference HUD
            ctx.strokeStyle = '#f59e0b'
            ctx.lineWidth = 3.2
            ctx.stroke()
            ctx.strokeStyle = '#fde68a'
            ctx.lineWidth = 1.2
            ctx.stroke()
          }

          // Start / finish marker bar
          const sl = liveHudTelemetry.startLine
          if (sl) {
            const sp = toScreen(sl.x, sl.z)
            const slAngle = yaw - Math.atan2(sl.tx, sl.tz)
            ctx.save()
            ctx.translate(sp.x, sp.y)
            ctx.rotate(slAngle)
            ctx.fillStyle = '#ffffff'
            ctx.fillRect(-7, -2, 14, 4)
            ctx.fillStyle = '#111827'
            ctx.fillRect(-3.5, -2, 3.5, 2)
            ctx.fillRect(0, 0, 3.5, 2)
            ctx.restore()
          }

          // Track boost pad markers (bright sky-cyan bar)
          const pads = liveHudTelemetry.boostPads
          for (let i = 0; i < pads.length; i++) {
            const bp = toScreen(pads[i].x, pads[i].z)
            if (Math.hypot(bp.x - cx, bp.y - cy) > r) continue
            ctx.fillStyle = '#0ea5e9'
            ctx.beginPath()
            ctx.arc(bp.x, bp.y, 3.2, 0, Math.PI * 2)
            ctx.fill()
            ctx.fillStyle = '#e0f2fe'
            ctx.beginPath()
            ctx.arc(bp.x, bp.y, 1.3, 0, Math.PI * 2)
            ctx.fill()
          }

          // Stunt ramp markers (cyan chevron dot)
          const ramps = liveHudTelemetry.ramps
          for (let i = 0; i < ramps.length; i++) {
            const rp = toScreen(ramps[i].x, ramps[i].z)
            if (Math.hypot(rp.x - cx, rp.y - cy) > r) continue
            ctx.fillStyle = '#38bdf8'
            ctx.beginPath()
            ctx.arc(rp.x, rp.y, 2.7, 0, Math.PI * 2)
            ctx.fill()
          }

          // Live rival bots & traffic cars
          const cars = liveHudTelemetry.cars
          for (let i = 0; i < cars.length; i++) {
            const c = cars[i]
            const cp = toScreen(c.x, c.z)
            const distFromCenter = Math.hypot(cp.x - cx, cp.y - cy)
            // Keep distant opponents clamped subtly inside rim edge so player knows ahead/behind
            let drawX = cp.x
            let drawY = cp.y
            let isClamped = false
            if (distFromCenter > r - 7) {
              const s = (r - 7) / distFromCenter
              drawX = cx + (cp.x - cx) * s
              drawY = cy + (cp.y - cy) * s
              isClamped = true
            }

            ctx.beginPath()
            ctx.arc(drawX, drawY, isClamped ? 3 : 4.1, 0, Math.PI * 2)
            ctx.fillStyle = c.oncoming ? '#ef4444' : c.colorHex || '#f87171'
            ctx.fill()
            ctx.lineWidth = 1.4
            ctx.strokeStyle = 'rgba(8, 12, 18, 0.95)'
            ctx.stroke()
          }

          // Crisp player directional chevron arrow pointing UP
          ctx.save()
          ctx.translate(cx, anchorY)
          ctx.shadowColor = 'rgba(0, 0, 0, 0.75)'
          ctx.shadowBlur = 5
          ctx.beginPath()
          ctx.moveTo(0, -8.5)
          ctx.lineTo(6.2, 6.5)
          ctx.lineTo(0, 3.4)
          ctx.lineTo(-6.2, 6.5)
          ctx.closePath()
          ctx.fillStyle = '#ffffff'
          ctx.fill()
          ctx.lineWidth = 1.1
          ctx.strokeStyle = '#0f172a'
          ctx.stroke()
          ctx.restore()

          ctx.restore()

          // Clean outer circular ring
          ctx.beginPath()
          ctx.arc(cx, cy, r - 1.5, 0, Math.PI * 2)
          ctx.strokeStyle = 'rgba(255, 255, 255, 0.34)'
          ctx.lineWidth = 1.5
          ctx.stroke()

          // Update rotating North (N) badge along the outer rim
          if (northBadgeRef.current) {
            const nx = -sinY
            const ny = -cosY // world north (-Z) projected onto screen (right = -sinY, up = -cosY)
            const badgeR = r - 2
            const bx = cx + nx * badgeR
            const by = cy - ny * badgeR
            northBadgeRef.current.style.transform = `translate(${bx - 9}px, ${by - 9}px)`
          }
        }
      }

      rafId = window.requestAnimationFrame(draw)
    }

    rafId = window.requestAnimationFrame(draw)
    return () => window.cancelAnimationFrame(rafId)
  }, [size])

  return (
    <div
      className="minimap-radar"
      style={{ width: size, height: size }}
      aria-label="Track Minimap Radar"
    >
      <canvas ref={canvasRef} className="minimap-radar__canvas" />
      <div ref={northBadgeRef} className="minimap-radar__north" aria-hidden="true">
        N
      </div>
    </div>
  )
}
