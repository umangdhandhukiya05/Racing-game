import { useEffect, useRef } from 'react'
import { liveHudTelemetry } from '../utils/hudTelemetry'

/**
 * Real-time motorsport N2O fuel bar updated cleanly via requestAnimationFrame
 * so bar animation, active shimmer, cooldown, and empty alert run at 60 FPS
 * with zero React re-renders.
 */
export function NitroMeter({ title = 'N2O // NITRO' }: { title?: string }) {
  const rootRef = useRef<HTMLDivElement>(null)
  const fillRef = useRef<HTMLDivElement>(null)
  const pctRef = useRef<HTMLSpanElement>(null)
  const statusRef = useRef<HTMLSpanElement>(null)

  const smoothPctRef = useRef(100)
  const lastStatusRef = useRef('')

  useEffect(() => {
    let rafId = 0
    let lastTime = performance.now()

    const tick = (now: number) => {
      const dt = Math.min(0.05, (now - lastTime) / 1000)
      lastTime = now

      const n = liveHudTelemetry.nitro
      smoothPctRef.current += (n.percent - smoothPctRef.current) * (1 - Math.exp(-18 * dt))
      const clampedPct = Math.max(0, Math.min(100, smoothPctRef.current))

      if (fillRef.current) {
        fillRef.current.style.width = `${clampedPct.toFixed(1)}%`
      }
      if (pctRef.current) {
        const displayNum = Math.round(n.percent)
        const nextTxt = `${displayNum}%`
        if (pctRef.current.textContent !== nextTxt) {
          pctRef.current.textContent = nextTxt
        }
      }

      const statusLabel = n.active
        ? n.fromPad
          ? 'PAD BOOST'
          : 'BOOSTING'
        : n.emptyFlash || n.percent <= 0
          ? 'EMPTY'
          : n.cooldown
            ? 'COOLDOWN'
            : n.percent < 100
              ? 'RECHARGING'
              : 'READY'

      if (statusRef.current && lastStatusRef.current !== statusLabel) {
        lastStatusRef.current = statusLabel
        statusRef.current.textContent = statusLabel
      }

      if (rootRef.current) {
        rootRef.current.classList.toggle('nitro-meter--active', n.active)
        rootRef.current.classList.toggle('nitro-meter--empty', n.emptyFlash || n.percent <= 0)
        rootRef.current.classList.toggle('nitro-meter--cooldown', !n.active && n.cooldown)
        rootRef.current.classList.toggle('nitro-meter--surge', n.gainFlash > 0.08)
      }

      rafId = window.requestAnimationFrame(tick)
    }

    rafId = window.requestAnimationFrame(tick)
    return () => window.cancelAnimationFrame(rafId)
  }, [])

  return (
    <div ref={rootRef} className="nitro-meter" aria-label="Nitro Boost Meter">
      <div className="nitro-meter__header">
        <span className="nitro-meter__title">{title}</span>
        <div className="nitro-meter__meta">
          <span ref={statusRef} className="nitro-meter__status">
            READY
          </span>
          <span ref={pctRef} className="nitro-meter__pct">
            100%
          </span>
        </div>
      </div>

      <div className="nitro-meter__track">
        <div ref={fillRef} className="nitro-meter__fill" style={{ width: '100%' }} />
      </div>
    </div>
  )
}

/**
 * Subtle classic-racing edge vignette & peripheral radial speed streaks while boosting.
 */
export function NitroSpeedOverlay() {
  const overlayRef = useRef<HTMLDivElement>(null)
  const streaksRef = useRef<HTMLDivElement>(null)
  const opacitySmoothRef = useRef(0)

  useEffect(() => {
    let rafId = 0
    let lastTime = performance.now()

    const tick = (now: number) => {
      const dt = Math.min(0.05, (now - lastTime) / 1000)
      lastTime = now

      const n = liveHudTelemetry.nitro
      const target = n.active ? Math.min(1, 0.65 + n.strength * 0.32) : 0
      opacitySmoothRef.current +=
        (target - opacitySmoothRef.current) * (1 - Math.exp(-(n.active ? 12 : 8) * dt))

      const op = opacitySmoothRef.current
      if (overlayRef.current) {
        overlayRef.current.style.opacity = op > 0.01 ? op.toFixed(3) : '0'
      }
      if (streaksRef.current && op > 0.01) {
        const pulse = 1 + Math.sin(now * 0.022) * 0.035 + (n.strength - 1) * 0.03
        const spin = ((now * 0.018) % 360).toFixed(2)
        streaksRef.current.style.transform = `scale(${pulse.toFixed(4)}) rotate(${spin}deg)`
      }

      rafId = window.requestAnimationFrame(tick)
    }

    rafId = window.requestAnimationFrame(tick)
    return () => window.cancelAnimationFrame(rafId)
  }, [])

  return (
    <div ref={overlayRef} className="nitro-speed-overlay" aria-hidden="true">
      <div ref={streaksRef} className="nitro-speed-overlay__streaks" />
    </div>
  )
}
