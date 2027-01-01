import { useEffect, useRef } from 'react'
import { HUD_FPS } from '../utils/device'
import { startFrameLoop } from '../utils/frameLoop'
import { liveHudTelemetry } from '../utils/hudTelemetry'

const MAX_RPM = 8

/** Phone speedometer: red rev ring, large speed and the gear underneath. */
export function TouchSpeedometer() {
  const speedRef = useRef<SVGTextElement>(null)
  const gearRef = useRef<SVGTextElement>(null)
  const revRef = useRef<SVGPathElement>(null)

  useEffect(() => {
    const tick = () => {
      const { speedKmh, gear, rpm } = liveHudTelemetry.player
      // Writing text makes the browser repaint even when it says the same as before
      const speed = String(speedKmh)
      if (speedRef.current && speedRef.current.textContent !== speed) speedRef.current.textContent = speed
      if (gearRef.current && gearRef.current.textContent !== gear) gearRef.current.textContent = gear
      const revs = Math.max(0, Math.min(1, rpm / MAX_RPM))
      revRef.current?.setAttribute('stroke-dasharray', `${(revs * 100).toFixed(1)} 100`)
    }
    return startFrameLoop(HUD_FPS, tick)
  }, [])

  return (
    <svg className="touch-speedo" viewBox="0 0 200 200" role="img" aria-label="Speedometer">
      <circle className="touch-speedo__disc" cx="100" cy="100" r="97" />
      {/* Ring runs from 7:30 over the top to 4:30, dark red on the left and bright red on the right */}
      <path className="touch-speedo__band touch-speedo__band--low" d="M40 160A85 85 0 0 1 100 15" />
      <path className="touch-speedo__band touch-speedo__band--high" d="M100 15a85 85 0 0 1 60 145" />
      <path className="touch-speedo__ticks" d="M48 152a73.5 73.5 0 1 1 104 0" />
      <path
        ref={revRef}
        className="touch-speedo__revs"
        d="M46 154a76 76 0 1 1 108 0"
        pathLength="100"
        strokeDasharray="0 100"
      />
      <text ref={speedRef} className="touch-speedo__speed" x="100" y="103">
        0
      </text>
      <text className="touch-speedo__unit" x="100" y="127">
        KM/H
      </text>
      <path className="touch-speedo__gearbox" d="M40 160q60-50 120 0a84 84 0 0 1-120 0Z" />
      <text ref={gearRef} className="touch-speedo__gear" x="100" y="164">
        1
      </text>
      <text className="touch-speedo__caption" x="100" y="180">
        GEAR
      </text>
    </svg>
  )
}
