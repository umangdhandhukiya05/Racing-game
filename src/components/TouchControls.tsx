import {
  useEffect,
  useRef,
  type PointerEvent as ReactPointerEvent,
  type ReactNode,
} from 'react'
import { releaseTouchDrive, requestTouchReset, touchDrive } from '../utils/driveControls'
import { AccelerateIcon, BrakeIcon, NitroIcon, ResetIcon, SteerIcon } from './TouchIcons'
import './TouchControls.css'

type HeldControl = 'gas' | 'brake' | 'nitro'

/** Keeps a finger attached to its button even after it slides off the edge. */
function capture(e: ReactPointerEvent<HTMLElement>) {
  e.preventDefault()
  try {
    e.currentTarget.setPointerCapture(e.pointerId)
  } catch {
    // The finger lifted before the event was handled
  }
}

/** Left and right share one surface, so the thumb can slide between them without lifting. */
function SteerPad() {
  const fingers = useRef(new Map<number, 'left' | 'right'>())
  const padRef = useRef<HTMLDivElement>(null)

  const apply = () => {
    const sides = [...fingers.current.values()]
    touchDrive.left = sides.includes('left')
    touchDrive.right = sides.includes('right')
    const [leftEl, rightEl] = padRef.current?.children ?? []
    leftEl?.toggleAttribute('data-pressed', touchDrive.left)
    rightEl?.toggleAttribute('data-pressed', touchDrive.right)
  }

  const track = (e: ReactPointerEvent<HTMLDivElement>) => {
    const box = e.currentTarget.getBoundingClientRect()
    fingers.current.set(e.pointerId, e.clientX < box.left + box.width / 2 ? 'left' : 'right')
    apply()
  }

  const release = (e: ReactPointerEvent<HTMLDivElement>) => {
    if (fingers.current.delete(e.pointerId)) apply()
  }

  return (
    <div
      ref={padRef}
      className="touch-steer"
      onPointerDown={(e) => {
        capture(e)
        track(e)
      }}
      onPointerMove={(e) => {
        if (fingers.current.has(e.pointerId)) track(e)
      }}
      onPointerUp={release}
      onPointerCancel={release}
      onLostPointerCapture={release}
    >
      <div className="touch-btn touch-btn--left" role="button" aria-label="Steer left">
        <SteerIcon direction="left" />
      </div>
      <div className="touch-btn touch-btn--right" role="button" aria-label="Steer right">
        <SteerIcon direction="right" />
      </div>
    </div>
  )
}

interface HoldButtonProps {
  control: HeldControl
  /** Read out by screen readers; the button itself shows only the symbol */
  label: string
  children: ReactNode
}

function HoldButton({ control, label, children }: HoldButtonProps) {
  const fingers = useRef(new Set<number>())

  const apply = (el: HTMLElement) => {
    touchDrive[control] = fingers.current.size > 0
    el.toggleAttribute('data-pressed', touchDrive[control])
  }

  const release = (e: ReactPointerEvent<HTMLDivElement>) => {
    if (fingers.current.delete(e.pointerId)) apply(e.currentTarget)
  }

  return (
    <div
      className={`touch-btn touch-btn--${control}`}
      role="button"
      aria-label={label}
      onPointerDown={(e) => {
        capture(e)
        fingers.current.add(e.pointerId)
        apply(e.currentTarget)
      }}
      onPointerUp={release}
      onPointerCancel={release}
      onLostPointerCapture={release}
    >
      {children}
    </div>
  )
}

export interface TouchControlsProps {
  /** True during the 3-2-1, so auto gas does not rev the engine on the grid. */
  onGrid: boolean
  /** Holds the throttle open so there is no need to press Accelerate. */
  autoGas: boolean
}

/** On-screen driving controls for phones and tablets. */
export function TouchControls({ onGrid, autoGas }: TouchControlsProps) {
  useEffect(() => {
    touchDrive.autoGas = autoGas && !onGrid
  }, [autoGas, onGrid])

  // Nothing may stay held once the buttons are gone (pause, results, leaving the race)
  useEffect(() => {
    window.addEventListener('blur', releaseTouchDrive)
    return () => {
      window.removeEventListener('blur', releaseTouchDrive)
      releaseTouchDrive()
    }
  }, [])

  return (
    <div className="touch-controls" onContextMenu={(e) => e.preventDefault()}>
      {/* Acts on pointer down: a "click" never fires for a second finger while one is steering */}
      <button
        type="button"
        className="touch-reset"
        aria-label="Reset car"
        onPointerDown={requestTouchReset}
      >
        <ResetIcon />
      </button>

      <SteerPad />

      <div className="touch-pedals">
        <HoldButton control="brake" label="Brake">
          <BrakeIcon />
          <span>Brake</span>
        </HoldButton>
        {!autoGas && (
          <HoldButton control="gas" label="Accelerate">
            <AccelerateIcon />
            <span>Accelerate</span>
          </HoldButton>
        )}
      </div>

      <HoldButton control="nitro" label="Nitro">
        <NitroIcon />
        <span>N2O</span>
      </HoldButton>
    </div>
  )
}
