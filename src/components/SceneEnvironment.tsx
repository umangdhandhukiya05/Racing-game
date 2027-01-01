import { Environment, useEnvironment } from '@react-three/drei'
import type { Euler } from '@react-three/fiber'
import { deviceAsset } from '../utils/device'

export const GAME_HDRI_URL = '/assets/hdri/purple_foil_room_1k.hdr'
export const DAY_HDRI_URL = deviceAsset('/assets/hdri/clarens_midday_4k.hdr')

useEnvironment.preload({ files: GAME_HDRI_URL })

export interface SceneEnvironmentProps {
  hdriUrl?: string
  background?: boolean | 'only'
  backgroundBlurriness?: number
  backgroundIntensity?: number
  environmentIntensity?: number
  environmentRotation?: Euler
  backgroundRotation?: Euler
}

/**
 * Shared HDRI image-based lighting component backed by `purple_foil_room_1k.hdr`.
 * Passes `map` into `<Environment>` so the preloaded texture stays cached cleanly
 * across GameScene and GarageShowroom switches without premature GPU disposal.
 */
export function SceneEnvironment({
  hdriUrl = GAME_HDRI_URL,
  background = false,
  backgroundBlurriness = 0.65,
  backgroundIntensity = 0.45,
  environmentIntensity = 1.2,
  environmentRotation = [0, 0, 0],
  backgroundRotation = [0, 0, 0],
}: SceneEnvironmentProps) {
  const envMap = useEnvironment({ files: hdriUrl })

  return (
    <Environment
      map={envMap}
      background={background}
      backgroundBlurriness={backgroundBlurriness}
      backgroundIntensity={backgroundIntensity}
      environmentIntensity={environmentIntensity}
      environmentRotation={environmentRotation}
      backgroundRotation={backgroundRotation}
    />
  )
}
