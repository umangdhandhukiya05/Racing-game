import { useEffect, useId, useRef, useState } from 'react'
import { useProgress } from '@react-three/drei'
import './RacingLoader.css'

const LIGHT_COUNT = 5
const LIGHT_STEP_MS = 160
const MIN_DISPLAY_MS = 1600

export interface RacingLoaderProps {
  /** True only after Suspense resolves and the 3D map + car models finish mounting & compiling. */
  isSceneReady: boolean
  /** Large background game title displayed inside the rounded vignette. */
  gameTitle?: string
  /** Subtle subtitle below the game title. */
  gameSubtitle?: string
  /** Minimum display duration in ms before fading out at 100%. */
  minDisplayMs?: number
  /** Called once the loader reaches 100% and finishes fading out. */
  onComplete?: () => void
}

interface GantryLightPodProps {
  isOn: boolean
  podId: string
}

function GantryLightPod({ isOn, podId }: GantryLightPodProps) {
  const gradOnId = `${podId}-on`
  const gradOffId = `${podId}-off`
  const ledGridId = `${podId}-grid`
  const glareId = `${podId}-glare`

  return (
    <div className={`racing-loader__pod${isOn ? ' racing-loader__pod--on' : ''}`}>
      <span className="racing-loader__rivet racing-loader__rivet--tl" />
      <span className="racing-loader__rivet racing-loader__rivet--tr" />
      <span className="racing-loader__rivet racing-loader__rivet--bl" />
      <span className="racing-loader__rivet racing-loader__rivet--br" />

      <div className="racing-loader__shroud">
        <svg className="racing-loader__lens-svg" viewBox="0 0 100 100" aria-hidden="true">
          <defs>
            <radialGradient id={gradOffId} cx="46%" cy="42%" r="58%">
              <stop offset="0%" stopColor="#261013" />
              <stop offset="55%" stopColor="#15080a" />
              <stop offset="88%" stopColor="#090405" />
              <stop offset="100%" stopColor="#030203" />
            </radialGradient>

            <radialGradient id={gradOnId} cx="48%" cy="46%" r="55%">
              <stop offset="0%" stopColor="#fff3f2" />
              <stop offset="22%" stopColor="#ff8a80" />
              <stop offset="52%" stopColor="#ef2323" />
              <stop offset="82%" stopColor="#991111" />
              <stop offset="100%" stopColor="#3b0505" />
            </radialGradient>

            <pattern id={ledGridId} width="9" height="9" patternUnits="userSpaceOnUse">
              <circle
                cx="4.5"
                cy="4.5"
                r={isOn ? 2.4 : 1.9}
                fill={isOn ? 'rgba(255, 225, 220, 0.42)' : 'rgba(90, 20, 24, 0.35)'}
              />
              <circle
                cx="4.5"
                cy="4.5"
                r="0.9"
                fill={isOn ? 'rgba(255, 255, 255, 0.65)' : 'rgba(140, 32, 36, 0.28)'}
              />
            </pattern>

            <linearGradient id={glareId} x1="0%" y1="0%" x2="0%" y2="100%">
              <stop offset="0%" stopColor="rgba(255, 255, 255, 0.34)" />
              <stop offset="45%" stopColor="rgba(255, 255, 255, 0.04)" />
              <stop offset="100%" stopColor="rgba(255, 255, 255, 0)" />
            </linearGradient>
          </defs>

          <circle
            cx="50"
            cy="50"
            r="48"
            fill="#060709"
            stroke={isOn ? 'rgba(255, 110, 100, 0.55)' : 'rgba(255, 255, 255, 0.08)'}
            strokeWidth="2"
          />

          <circle cx="50" cy="50" r="45" fill={`url(#${isOn ? gradOnId : gradOffId})`} />
          <circle cx="50" cy="50" r="43" fill={`url(#${ledGridId})`} />

          <circle
            cx="50"
            cy="50"
            r="36"
            fill="none"
            stroke={isOn ? 'rgba(255, 200, 195, 0.28)' : 'rgba(255, 255, 255, 0.05)'}
            strokeWidth="1"
          />
          <circle
            cx="50"
            cy="50"
            r="25"
            fill="none"
            stroke={isOn ? 'rgba(255, 220, 215, 0.32)' : 'rgba(255, 255, 255, 0.045)'}
            strokeWidth="1"
          />
          <circle
            cx="50"
            cy="50"
            r="14"
            fill="none"
            stroke={isOn ? 'rgba(255, 240, 240, 0.38)' : 'rgba(255, 255, 255, 0.04)'}
            strokeWidth="1"
          />

          <ellipse cx="46" cy="26" rx="28" ry="13" fill={`url(#${glareId})`} />

          <circle
            cx="50"
            cy="50"
            r="45"
            fill="none"
            stroke="rgba(0, 0, 0, 0.65)"
            strokeWidth="4"
          />
        </svg>
      </div>
    </div>
  )
}

/**
 * Full-screen racing starting-grid loader driven by real Three.js asset loading
 * (`useProgress`) plus Suspense/WebGL mount readiness (`isSceneReady`).
 */
export function RacingLoader({
  isSceneReady,
  gameTitle = 'ZIG RACE',
  gameSubtitle = 'STREET & TRACK SERIES',
  minDisplayMs = MIN_DISPLAY_MS,
  onComplete,
}: RacingLoaderProps) {
  const { active, progress, total, errors } = useProgress()
  const [displayProgress, setDisplayProgress] = useState(0)
  const [lightStep, setLightStep] = useState(0)
  const [fadingOut, setFadingOut] = useState(false)
  const [hidden, setHidden] = useState(false)
  const rawId = useId()
  const baseId = rawId.replace(/[^a-zA-Z0-9_-]/g, '')

  const stateRef = useRef({ active, progress, total, isSceneReady })
  stateRef.current = { active, progress, total, isSceneReady }
  const displayRef = useRef(0)

  // Linear on/off sequence across the 5 starting gantry lights:
  // Steps 0..4 turn lights 1..5 ON sequentially; steps 5..9 turn lights 1..5 OFF sequentially.
  useEffect(() => {
    if (fadingOut) return

    const timer = window.setInterval(() => {
      setLightStep((prev) => (prev + 1) % (LIGHT_COUNT * 2))
    }, LIGHT_STEP_MS)

    return () => window.clearInterval(timer)
  }, [fadingOut])

  // Monotonically advance displayProgress based on real GLTF/texture load progress
  // and only allow 100% once every asset has loaded, mounted, and compiled.
  useEffect(() => {
    let frameId = 0
    let lastNow = performance.now()
    const startTime = lastNow

    const tick = (now: number) => {
      const dt = Math.min(0.05, (now - lastNow) / 1000)
      lastNow = now

      const elapsed = now - startTime
      const minTimeFactor = Math.min(1, elapsed / Math.max(1, minDisplayMs))
      const {
        active: isDownloading,
        progress: rawProgress,
        total: itemCount,
        isSceneReady: mountedAndCompiled,
      } = stateRef.current

      const allLoaded =
        mountedAndCompiled && !isDownloading && itemCount > 0 && rawProgress >= 100

      // Cap below 99% until all GLBs, embedded textures, and WebGL shaders are truly ready.
      const realCeiling = allLoaded
        ? 100
        : Math.min(98, Math.max(itemCount > 0 ? rawProgress * 0.96 : 6, 6))

      const target = allLoaded
        ? minTimeFactor >= 1
          ? 100
          : Math.min(99, realCeiling * minTimeFactor)
        : Math.min(realCeiling, Math.max(12 * minTimeFactor, realCeiling))

      const prev = displayRef.current
      const rawNext = prev + (target - prev) * Math.min(1, dt * 8)
      const clamped = Math.max(prev, Math.min(allLoaded ? 100 : 98, rawNext))
      const nextValue =
        allLoaded && minTimeFactor >= 1 && 100 - clamped < 0.25 ? 100 : clamped

      displayRef.current = nextValue
      setDisplayProgress(nextValue)

      if (nextValue < 100 || !allLoaded) {
        frameId = window.requestAnimationFrame(tick)
      }
    }

    frameId = window.requestAnimationFrame(tick)
    return () => window.cancelAnimationFrame(frameId)
  }, [minDisplayMs])

  // Fade out cleanly after hitting 100%.
  const isComplete = displayProgress >= 100

  useEffect(() => {
    if (!isComplete) return

    const fadeTimer = window.setTimeout(() => {
      setFadingOut(true)
    }, 280)

    const unmountTimer = window.setTimeout(() => {
      setHidden(true)
      onComplete?.()
    }, 850)

    return () => {
      window.clearTimeout(fadeTimer)
      window.clearTimeout(unmountTimer)
    }
  }, [isComplete, onComplete])

  if (hidden) return null

  const roundedPercent = Math.round(displayProgress)

  const isLightOn = (index: number) => {
    if (roundedPercent >= 100) return false
    if (lightStep < LIGHT_COUNT) {
      return index <= lightStep
    }
    return index > lightStep - LIGHT_COUNT
  }

  const litCount = Array.from({ length: LIGHT_COUNT }).filter((_, idx) => isLightOn(idx)).length
  const ambientRedOpacity = litCount / LIGHT_COUNT

  return (
    <div
      className={`racing-loader${fadingOut ? ' racing-loader--done' : ''}`}
      role="progressbar"
      aria-label="Assets preparing"
      aria-valuemin={0}
      aria-valuemax={100}
      aria-valuenow={roundedPercent}
    >
      <div className="racing-loader__bg-frame" aria-hidden="true">
        <div
          className="racing-loader__ambient-red"
          style={{ opacity: ambientRedOpacity }}
        />

        <div className="racing-loader__brand-wrap">
          <div className="racing-loader__brand-title">{gameTitle}</div>
          {gameSubtitle && (
            <div className="racing-loader__brand-sub">{gameSubtitle}</div>
          )}
        </div>

        <div className="racing-loader__vignette" />
      </div>

      <div className="racing-loader__center">
        <div className="racing-loader__gantry-rig" aria-hidden="true">
          <div className="racing-loader__truss" />
          <div className="racing-loader__mounts">
            <span className="racing-loader__mount-strut" />
            <span className="racing-loader__mount-strut" />
          </div>
          <div className="racing-loader__gantry">
            {Array.from({ length: LIGHT_COUNT }, (_, index) => (
              <GantryLightPod
                key={index}
                isOn={isLightOn(index)}
                podId={`${baseId}-pod-${index}`}
              />
            ))}
          </div>
        </div>

        <div className="racing-loader__progress-wrap">
          <div className="racing-loader__meta">
            <span>Assets preparing..</span>
            <span className="racing-loader__percent">{roundedPercent}%</span>
          </div>

          <div className="racing-loader__bar-track">
            <div
              className="racing-loader__bar-fill"
              style={{ width: `${displayProgress}%` }}
            />
          </div>

          {errors.length > 0 && (
            <p className="racing-loader__error">
              Failed to load asset: {errors[0]}
            </p>
          )}
        </div>
      </div>
    </div>
  )
}
