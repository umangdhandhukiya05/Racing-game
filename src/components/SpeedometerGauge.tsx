import { useEffect, useRef } from 'react'
import { liveHudTelemetry } from '../utils/hudTelemetry'

interface SpeedometerGaugeProps {
  modeLabel: string
  size?: number
}

// 270-degree dial sweep: 0 RPM at 7:30 (+135°), 4 RPM at 12:00 (-90°), 8 RPM at 4:30 (+45°)
const START_ANGLE = Math.PI * 0.75
const SWEEP_ANGLE = Math.PI * 1.5
const MAX_RPM = 8

export function SpeedometerGauge({ modeLabel, size = 236 }: SpeedometerGaugeProps) {
  const canvasRef = useRef<HTMLCanvasElement | null>(null)
  const gearRef = useRef<HTMLSpanElement | null>(null)
  const speedRef = useRef<HTMLSpanElement | null>(null)
  const lastDomRef = useRef({ gear: '1', speed: 0 })

  useEffect(() => {
    let rafId = 0

    const draw = () => {
      const { speedKmh, gear, rpm } = liveHudTelemetry.player

      if (gearRef.current && lastDomRef.current.gear !== gear) {
        lastDomRef.current.gear = gear
        gearRef.current.textContent = gear
      }
      if (speedRef.current && lastDomRef.current.speed !== speedKmh) {
        lastDomRef.current.speed = speedKmh
        speedRef.current.textContent = String(speedKmh)
      }

      const canvas = canvasRef.current
      if (canvas) {
        const dpr = Math.min(2, window.devicePixelRatio || 1)
        const px = Math.round(size * dpr)
        if (canvas.width !== px || canvas.height !== px) {
          canvas.width = px
          canvas.height = px
        }

        const ctx = canvas.getContext('2d')
        if (ctx) {
          ctx.setTransform(dpr, 0, 0, dpr, 0, 0)
          const r = size * 0.5
          const cx = r
          const cy = r
          const scale = size / 176
          const outerR = r - 8 * scale

          ctx.clearRect(0, 0, size, size)

          // Soft dark smoked glass backdrop so numerals stay legible on bright road
          const discGrad = ctx.createRadialGradient(cx, cy, outerR * 0.15, cx, cy, outerR + 4 * scale)
          discGrad.addColorStop(0, 'rgba(8, 11, 16, 0.72)')
          discGrad.addColorStop(0.76, 'rgba(8, 11, 16, 0.52)')
          discGrad.addColorStop(1, 'rgba(8, 11, 16, 0.08)')
          ctx.fillStyle = discGrad
          ctx.beginPath()
          ctx.arc(cx, cy, outerR + 4 * scale, START_ANGLE - 0.14, START_ANGLE + SWEEP_ANGLE + 0.14)
          ctx.lineTo(cx, cy)
          ctx.closePath()
          ctx.fill()

          // Subtle base arc ring
          ctx.beginPath()
          ctx.arc(cx, cy, outerR, START_ANGLE, START_ANGLE + SWEEP_ANGLE)
          ctx.strokeStyle = 'rgba(255, 255, 255, 0.22)'
          ctx.lineWidth = 1.7 * scale
          ctx.stroke()

          // Redline outer arc segment (from 6.8 to 8.0 RPM)
          const redStart = START_ANGLE + (6.8 / MAX_RPM) * SWEEP_ANGLE
          const redEnd = START_ANGLE + SWEEP_ANGLE
          ctx.beginPath()
          ctx.arc(cx, cy, outerR, redStart, redEnd)
          ctx.strokeStyle = '#ef4444'
          ctx.lineWidth = 3.2 * scale
          ctx.stroke()

          // Active amber/orange RPM progress glow arc up to current needle
          const clampedRpm = Math.max(0, Math.min(MAX_RPM, rpm))
          const needleAngle = START_ANGLE + (clampedRpm / MAX_RPM) * SWEEP_ANGLE
          if (clampedRpm > 0.05) {
            ctx.beginPath()
            ctx.arc(cx, cy, outerR - 3 * scale, START_ANGLE, needleAngle)
            ctx.strokeStyle = clampedRpm >= 6.8 ? 'rgba(239, 68, 68, 0.55)' : 'rgba(251, 146, 60, 0.45)'
            ctx.lineWidth = 5.2 * scale
            ctx.stroke()
          }

          // Major & minor graduation ticks + numerals (0..8)
          const subSteps = 4
          const totalTicks = MAX_RPM * subSteps
          ctx.textAlign = 'center'
          ctx.textBaseline = 'middle'

          for (let i = 0; i <= totalTicks; i++) {
            const val = i / subSteps
            const ang = START_ANGLE + (val / MAX_RPM) * SWEEP_ANGLE
            const cosA = Math.cos(ang)
            const sinA = Math.sin(ang)
            const isMajor = i % subSteps === 0
            const isHalf = i % 2 === 0 && !isMajor
            const isRedline = val >= 6.85

            const tickOuter = outerR - 1 * scale
            const tickInner = isMajor
              ? outerR - 12 * scale
              : isHalf
                ? outerR - 8 * scale
                : outerR - 5.2 * scale

            ctx.beginPath()
            ctx.moveTo(cx + cosA * tickInner, cy + sinA * tickInner)
            ctx.lineTo(cx + cosA * tickOuter, cy + sinA * tickOuter)
            ctx.strokeStyle = isRedline
              ? '#ef4444'
              : isMajor
                ? 'rgba(255, 255, 255, 0.94)'
                : 'rgba(255, 255, 255, 0.48)'
            ctx.lineWidth = (isMajor ? 2.1 : 1.05) * scale
            ctx.stroke()

            if (isMajor) {
              const numR = outerR - 23 * scale
              const fontPx = Math.round(12 * scale)
              ctx.font = `700 ${fontPx}px "Chakra Petch", Inter, system-ui, sans-serif`
              ctx.fillStyle = isRedline ? '#f87171' : 'rgba(248, 250, 252, 0.92)'
              ctx.fillText(String(val), cx + cosA * numR, cy + sinA * numR)
            }
          }

          // Orange floating perimeter needle matching reference gauge
          const nCos = Math.cos(needleAngle)
          const nSin = Math.sin(needleAngle)
          const needleInner = outerR - 22 * scale
          const needleOuter = outerR + 3.5 * scale
          ctx.save()
          ctx.shadowColor = clampedRpm >= 6.8 ? 'rgba(239, 68, 68, 0.95)' : 'rgba(251, 146, 60, 0.9)'
          ctx.shadowBlur = 9 * scale
          ctx.beginPath()
          ctx.moveTo(cx + nCos * needleInner, cy + nSin * needleInner)
          ctx.lineTo(cx + nCos * needleOuter, cy + nSin * needleOuter)
          ctx.strokeStyle = clampedRpm >= 6.8 ? '#ef4444' : '#fb923c'
          ctx.lineWidth = 3.2 * scale
          ctx.lineCap = 'round'
          ctx.stroke()
          ctx.restore()
        }
      }

      rafId = window.requestAnimationFrame(draw)
    }

    rafId = window.requestAnimationFrame(draw)
    return () => window.cancelAnimationFrame(rafId)
  }, [size])

  return (
    <div
      className="speedo-gauge"
      style={{ width: size, height: size }}
      aria-label="Speedometer and Tachometer"
    >
      <canvas ref={canvasRef} className="speedo-gauge__canvas" />

      <div className="speedo-gauge__center">
        <span ref={gearRef} className="speedo-gauge__gear">
          1
        </span>
        <span ref={speedRef} className="speedo-gauge__speed">
          0
        </span>
        <span className="speedo-gauge__unit">KM/H</span>
      </div>

      <span className="speedo-gauge__mode">{modeLabel}</span>
    </div>
  )
}
