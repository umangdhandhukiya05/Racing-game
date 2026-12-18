import { useEffect, useState } from 'react'
import {
  readMergedDriveInput,
  resetVirtualControls,
  virtualControlState,
  type VirtualControlState,
} from '../utils/driveControls'
import './DriveController.css'

interface DriveControllerProps {
  disabled?: boolean
}

type ControlKey = keyof VirtualControlState

export function DriveController({ disabled = false }: DriveControllerProps) {
  const [activeState, setActiveState] = useState({
    gas: false,
    brake: false,
    left: false,
    right: false,
    handbrake: false,
    gamepadConnected: false,
  })

  useEffect(() => {
    const keys: Record<string, boolean> = {}
    const onKeyDown = (e: KeyboardEvent) => {
      keys[e.code] = true
    }
    const onKeyUp = (e: KeyboardEvent) => {
      keys[e.code] = false
    }
    const onBlur = () => {
      for (const k of Object.keys(keys)) keys[k] = false
      resetVirtualControls()
    }

    window.addEventListener('keydown', onKeyDown)
    window.addEventListener('keyup', onKeyUp)
    window.addEventListener('blur', onBlur)

    let raf = 0
    const syncUi = () => {
      const merged = readMergedDriveInput(keys)
      setActiveState((prev) => {
        if (
          prev.gas === merged.gasActive &&
          prev.brake === merged.brakeActive &&
          prev.left === merged.leftActive &&
          prev.right === merged.rightActive &&
          prev.handbrake === merged.handbrake &&
          prev.gamepadConnected === merged.gamepadConnected
        ) {
          return prev
        }
        return {
          gas: merged.gasActive,
          brake: merged.brakeActive,
          left: merged.leftActive,
          right: merged.rightActive,
          handbrake: merged.handbrake,
          gamepadConnected: merged.gamepadConnected,
        }
      })
      raf = window.requestAnimationFrame(syncUi)
    }
    raf = window.requestAnimationFrame(syncUi)

    return () => {
      window.cancelAnimationFrame(raf)
      window.removeEventListener('keydown', onKeyDown)
      window.removeEventListener('keyup', onKeyUp)
      window.removeEventListener('blur', onBlur)
      resetVirtualControls()
    }
  }, [])

  const bindControl = (control: ControlKey) => ({
    onPointerDown: (e: React.PointerEvent<HTMLButtonElement>) => {
      if (disabled) return
      e.preventDefault()
      e.currentTarget.setPointerCapture?.(e.pointerId)
      virtualControlState[control] = true
    },
    onPointerUp: (e: React.PointerEvent<HTMLButtonElement>) => {
      e.preventDefault()
      virtualControlState[control] = false
    },
    onPointerCancel: () => {
      virtualControlState[control] = false
    },
    onLostPointerCapture: () => {
      virtualControlState[control] = false
    },
    onContextMenu: (e: React.MouseEvent<HTMLButtonElement>) => {
      e.preventDefault()
    },
  })

  return (
    <div
      className={`drive-controller ${disabled ? 'drive-controller--locked' : ''}`}
      aria-label="Racing Controller"
    >
      {/* Left Side: Steering Paddles */}
      <div className="drive-controller__steer-cluster">
        <button
          type="button"
          className={`ctrl-pad ctrl-pad--steer ${activeState.left ? 'ctrl-pad--active' : ''}`}
          aria-label="Steer Left"
          {...bindControl('left')}
        >
          <span className="ctrl-pad__arrow">◀</span>
          <span className="ctrl-pad__key">A</span>
        </button>

        <button
          type="button"
          className={`ctrl-pad ctrl-pad--steer ${activeState.right ? 'ctrl-pad--active' : ''}`}
          aria-label="Steer Right"
          {...bindControl('right')}
        >
          <span className="ctrl-pad__arrow">▶</span>
          <span className="ctrl-pad__key">D</span>
        </button>
      </div>

      {/* Center Status Pill */}
      <div className="drive-controller__hint">
        <span>WASD / ARROWS • SPACE DRIFT • C CAMERA</span>
        {activeState.gamepadConnected && (
          <span className="drive-controller__gp-badge">GAMEPAD CONNECTED</span>
        )}
      </div>

      {/* Right Side: Drift / Brake / Gas Pedals */}
      <div className="drive-controller__pedal-cluster">
        <button
          type="button"
          className={`ctrl-pad ctrl-pad--drift ${activeState.handbrake ? 'ctrl-pad--active-amber' : ''}`}
          aria-label="Handbrake Drift"
          {...bindControl('handbrake')}
        >
          <span className="ctrl-pad__label">DRIFT</span>
          <span className="ctrl-pad__key">SPACE</span>
        </button>

        <button
          type="button"
          className={`ctrl-pad ctrl-pad--brake ${activeState.brake ? 'ctrl-pad--active-red' : ''}`}
          aria-label="Brake or Reverse"
          {...bindControl('brake')}
        >
          <span className="ctrl-pad__label">BRAKE</span>
          <span className="ctrl-pad__key">S</span>
        </button>

        <button
          type="button"
          className={`ctrl-pad ctrl-pad--gas ${activeState.gas ? 'ctrl-pad--active-green' : ''}`}
          aria-label="Accelerate"
          {...bindControl('gas')}
        >
          <span className="ctrl-pad__label">GAS</span>
          <span className="ctrl-pad__key">W</span>
        </button>
      </div>
    </div>
  )
}
