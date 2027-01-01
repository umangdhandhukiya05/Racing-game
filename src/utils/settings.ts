import { IS_PHONE } from './device'
import type { DriveHelpLevel } from './driveHelp'
import type { AiDifficulty } from './vehiclePhysics'

/** Player options that are kept between visits. */

export type GraphicsQuality = 'low' | 'medium' | 'high'
/** Phones only: 30 frames a second keeps the phone cooler, 60 looks smoother */
export type FrameRate = '30' | '60'
export type ButtonSize = 'small' | 'medium' | 'large'
/** Which side of a phone screen holds gas and brake. Steering takes the other side. */
export type PedalSide = 'right' | 'left'

export interface GameSettings {
  graphics: GraphicsQuality
  frameRate: FrameRate
  /** Volumes are whole percentages, 0 to 100 */
  masterVolume: number
  musicVolume: number
  effectsVolume: number
  buttonSize: ButtonSize
  pedalSide: PedalSide
  /** Slows and turns the car a little for bends */
  driveHelp: DriveHelpLevel
  /** How fast the rival cars are in Race mode */
  difficulty: AiDifficulty
}

export const GRAPHICS_PRESETS: Record<
  GraphicsQuality,
  { dpr: number | [number, number]; shadowMapSize: number }
> = IS_PHONE
  ? {
      low: { dpr: 0.85, shadowMapSize: 0 }, // 0 turns shadows off
      medium: { dpr: 1.25, shadowMapSize: 1024 },
      high: { dpr: [1, 1.75], shadowMapSize: 1024 },
    }
  : {
      low: { dpr: 0.85, shadowMapSize: 0 },
      medium: { dpr: [1, 1.5], shadowMapSize: 1024 },
      high: { dpr: [1, 2], shadowMapSize: 2048 },
    }

export const BUTTON_SCALES: Record<ButtonSize, number> = {
  small: 0.85,
  medium: 1,
  large: 1.2,
}

const SETTINGS_KEY = 'zigrace.settings'

/** Phones start on medium: they render fewer pixels and have less to spend on shadows. */
export function defaultSettings(isTouch: boolean): GameSettings {
  return {
    graphics: isTouch ? 'medium' : 'high',
    frameRate: '30',
    masterVolume: 100,
    musicVolume: 100,
    effectsVolume: 100,
    buttonSize: 'medium',
    pedalSide: 'right',
    // Two steering buttons are harder to be exact with than a keyboard or gamepad
    driveHelp: isTouch ? 'medium' : 'off',
    difficulty: 'normal',
  }
}

function oneOf<T extends string>(value: unknown, allowed: readonly T[], fallback: T): T {
  return allowed.includes(value as T) ? (value as T) : fallback
}

function percent(value: unknown, fallback: number): number {
  return typeof value === 'number' && Number.isFinite(value)
    ? Math.round(Math.max(0, Math.min(100, value)))
    : fallback
}

/** Anything missing or unreadable in storage falls back to its default, one field at a time. */
export function loadSettings(isTouch: boolean): GameSettings {
  const fallback = defaultSettings(isTouch)
  try {
    const saved = JSON.parse(window.localStorage.getItem(SETTINGS_KEY) ?? '{}') ?? {}
    return {
      graphics: oneOf(saved.graphics, ['low', 'medium', 'high'], fallback.graphics),
      frameRate: oneOf(saved.frameRate, ['30', '60'], fallback.frameRate),
      masterVolume: percent(saved.masterVolume, fallback.masterVolume),
      musicVolume: percent(saved.musicVolume, fallback.musicVolume),
      effectsVolume: percent(saved.effectsVolume, fallback.effectsVolume),
      buttonSize: oneOf(saved.buttonSize, ['small', 'medium', 'large'], fallback.buttonSize),
      pedalSide: oneOf(saved.pedalSide, ['right', 'left'], fallback.pedalSide),
      driveHelp: oneOf(saved.driveHelp, ['easy', 'medium', 'off'], fallback.driveHelp),
      difficulty: oneOf(saved.difficulty, ['easy', 'normal', 'hard'], fallback.difficulty),
    }
  } catch {
    return fallback
  }
}

export function saveSettings(settings: GameSettings): void {
  try {
    window.localStorage.setItem(SETTINGS_KEY, JSON.stringify(settings))
  } catch {
    // Private browsing: the choices just are not remembered
  }
}
