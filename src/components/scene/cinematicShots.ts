

interface CinematicShot {
  id: string
  label: string
  forward: number
  right: number
  up: number
  fov: number
  rightFrameRatio: number
}

export const CINEMATIC_SHOTS: CinematicShot[] = [
  {
    id: 'front-tracking',
    label: 'CAM 01 // FRONT TRACKING',
    forward: 6.8,
    right: 3.1,
    up: 1.5,
    fov: 44,
    rightFrameRatio: 0.22,
  },
  {
    id: 'rear-chase',
    label: 'CAM 02 // REAR DRIFT CHASE',
    forward: -6.4,
    right: 2.7,
    up: 1.65,
    fov: 48,
    rightFrameRatio: 0.22,
  },
  {
    id: 'driver-roll',
    label: 'CAM 03 // DRIVER WINDOW',
    forward: 1.4,
    right: 3.9,
    up: 1.25,
    fov: 40,
    rightFrameRatio: 0.2,
  },
  {
    id: 'heli-sweeper',
    label: 'CAM 04 // AERIAL TRACK',
    forward: 10.5,
    right: 11.5,
    up: 10.5,
    fov: 46,
    rightFrameRatio: 0.2,
  },
  {
    id: 'low-fender',
    label: 'CAM 05 // LOW APEX FENDER',
    forward: 4.5,
    right: -2.4,
    up: 0.95,
    fov: 42,
    rightFrameRatio: 0.21,
  },
]

export const SHOT_DURATION_SEC = 5.5
