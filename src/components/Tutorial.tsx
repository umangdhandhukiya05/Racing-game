import { useEffect, useRef, useState } from 'react'
import { liveHudTelemetry } from '../utils/hudTelemetry'
import {
  TUTORIAL_START,
  TUTORIAL_STEPS,
  advanceTutorial,
  type TutorialTarget,
} from '../utils/tutorial'
import './Tutorial.css'

export interface TutorialProps {
  /** False while paused or counting down: the tip is hidden and its clock stops */
  active: boolean
  isTouch: boolean
  autoGas: boolean
  /** Tells the HUD which button to point at */
  onTarget: (target: TutorialTarget | null) => void
  onFinish: () => void
}

export function Tutorial({ active, isTouch, autoGas, onTarget, onFinish }: TutorialProps) {
  const [step, setStep] = useState(0)
  const progressRef = useRef(TUTORIAL_START)
  const current = TUTORIAL_STEPS[step]

  useEffect(() => {
    if (!active) return
    let last = performance.now()
    let rafId = window.requestAnimationFrame(function tick(now) {
      // A stalled frame must not count as seconds of holding a button
      const dt = Math.min(100, Math.max(0, now - last))
      last = now
      const { player, nitro, input } = liveHudTelemetry
      progressRef.current = advanceTutorial(
        progressRef.current,
        {
          speedKmh: player.speedKmh,
          driftDeg: player.driftDeg,
          steer: input.steer,
          brake: input.brake,
          handbrake: input.handbrake,
          nitro: nitro.active && !nitro.fromPad,
        },
        dt,
      )
      setStep(progressRef.current.step)
      rafId = window.requestAnimationFrame(tick)
    })
    return () => window.cancelAnimationFrame(rafId)
  }, [active])

  const target = active && current ? current.target : null
  useEffect(() => {
    onTarget(target)
    return () => onTarget(null)
  }, [target, onTarget])

  useEffect(() => {
    if (step >= TUTORIAL_STEPS.length) onFinish()
  }, [step, onFinish])

  if (!active || !current) return null

  return (
    <div className="tutorial" role="status">
      <span className="tutorial__count">
        {step + 1}/{TUTORIAL_STEPS.length}
      </span>
      <span key={step} className="tutorial__text">
        {current.text({ touch: isTouch, autoGas })}
      </span>
      {/* Pointer down, because a "click" never fires for a second finger while one is driving */}
      <button type="button" className="tutorial__skip" onPointerDown={onFinish} onClick={onFinish}>
        Skip
      </button>
    </div>
  )
}
