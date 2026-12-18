import { useEffect, useRef } from 'react'
import { liveHudTelemetry } from '../utils/hudTelemetry'

/**
 * Live 60fps combo multiplier, active action callout, drift accumulation counter,
 * and decaying chain fuse bar synchronized via `liveHudTelemetry.combo`.
 */
export function ComboHud() {
  const wrapRef = useRef<HTMLDivElement>(null)
  const multRef = useRef<HTMLSpanElement>(null)
  const labelRef = useRef<HTMLSpanElement>(null)
  const fuseRef = useRef<HTMLDivElement>(null)

  useEffect(() => {
    let rafId = 0

    const tick = () => {
      const c = liveHudTelemetry.combo
      const visible = c.multiplier > 1 || c.timerRatio > 0.01 || c.activeDriftPts >= 20

      if (wrapRef.current) {
        wrapRef.current.dataset.active = visible ? 'true' : 'false'
        wrapRef.current.dataset.hot = c.multiplier >= 4 ? 'true' : 'false'
      }
      if (multRef.current) {
        multRef.current.textContent = `x${c.multiplier}`
      }
      if (labelRef.current) {
        if (c.activeDriftPts >= 20) {
          labelRef.current.textContent = `DRIFT +${Math.round(c.activeDriftPts)}`
        } else {
          labelRef.current.textContent = c.actionLabel ?? 'COMBO CHAIN'
        }
      }
      if (fuseRef.current) {
        fuseRef.current.style.transform = `scaleX(${Math.max(0, Math.min(1, c.timerRatio)).toFixed(3)})`
      }

      rafId = window.requestAnimationFrame(tick)
    }

    rafId = window.requestAnimationFrame(tick)
    return () => window.cancelAnimationFrame(rafId)
  }, [])

  return (
    <div ref={wrapRef} className="combo-hud" data-active="false" data-hot="false" aria-live="polite">
      <div className="combo-hud__row">
        <span ref={multRef} className="combo-hud__mult">
          x1
        </span>
        <span ref={labelRef} className="combo-hud__label">
          COMBO CHAIN
        </span>
      </div>
      <div className="combo-hud__track">
        <div ref={fuseRef} className="combo-hud__fuse" />
      </div>
    </div>
  )
}
