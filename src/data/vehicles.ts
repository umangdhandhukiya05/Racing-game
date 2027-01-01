import { deviceAsset } from '../utils/device'

export type DriverPosture = 'car' | 'pickup'

export type VehicleId =
  | 'stock-pickup-racer'
  | 'rallycross-car'
  | 'race-pace-car'
  | 'touring-race-sedan'
  | 'drift-missile'
  | 'pro-drift-coupe'
  | 'oval-stock-car'

export interface VehicleConfig {
  id: VehicleId
  name: string
  category: string
  modelUrl: string
  paintMaterial: string
  accentMaterial?: string
  locked: boolean
  price: number
  wheelRadius: number
  colliderHalfExtents: [number, number, number]
  colliderCenterY: number
  driverSeat: {
    position: [number, number, number]
    scale: number
    posture: DriverPosture
  }
  exhaustOffsets: Array<[number, number, number]>
  stats: {
    speed: number
    handling: number
    drift: number
  }
}

export const VEHICLES: VehicleConfig[] = [
  {
    id: 'stock-pickup-racer',
    name: 'Stock Pickup Racer',
    category: 'Truck Series',
    modelUrl: deviceAsset('/assets/models/cars/stock-pickup-racer.glb'),
    paintMaterial: 'Race_Red',
    accentMaterial: 'Race_White',
    locked: false,
    price: 0,
    wheelRadius: 0.405,
    colliderHalfExtents: [1.06, 0.68, 2.74],
    colliderCenterY: 0.88,
    driverSeat: {
      position: [0.42, -0.05, -0.12],
      scale: 0.92,
      posture: 'pickup',
    },
    exhaustOffsets: [
      [0.56, 0.31, -3.22],
      [-0.56, 0.31, -3.22],
    ],
    stats: { speed: 62, handling: 56, drift: 60 },
  },
  {
    id: 'rallycross-car',
    name: 'Rallycross Car',
    category: 'Rally Spec',
    modelUrl: deviceAsset('/assets/models/cars/rallycross-car.glb'),
    paintMaterial: 'Race_Lime',
    accentMaterial: 'Paint_Cream',
    locked: false,
    price: 0,
    wheelRadius: 0.29,
    colliderHalfExtents: [0.94, 0.58, 1.84],
    colliderCenterY: 0.74,
    driverSeat: {
      position: [0.31, -0.34, -0.22],
      scale: 0.88,
      posture: 'car',
    },
    exhaustOffsets: [
      [0.42, 0.21, -1.78],
      [-0.42, 0.21, -1.78],
    ],
    stats: { speed: 66, handling: 72, drift: 68 },
  },
  {
    id: 'race-pace-car',
    name: 'Race Pace Car',
    category: 'Track Pace',
    modelUrl: deviceAsset('/assets/models/cars/race-pace-car.glb'),
    paintMaterial: 'Race_Silver',
    accentMaterial: 'Race_Orange',
    locked: false,
    price: 0,
    wheelRadius: 0.345,
    colliderHalfExtents: [1.0, 0.58, 2.38],
    colliderCenterY: 0.76,
    driverSeat: {
      position: [0.36, -0.39, -0.18],
      scale: 0.9,
      posture: 'car',
    },
    exhaustOffsets: [
      [0.54, 0.24, -2.42],
      [-0.54, 0.24, -2.42],
    ],
    stats: { speed: 74, handling: 70, drift: 66 },
  },
  {
    id: 'touring-race-sedan',
    name: 'Touring Race Sedan',
    category: 'Touring GT',
    modelUrl: deviceAsset('/assets/models/cars/touring-race-sedan.glb'),
    paintMaterial: 'Race_White',
    accentMaterial: 'Race_Red',
    locked: false,
    price: 0,
    wheelRadius: 0.345,
    colliderHalfExtents: [1.02, 0.56, 2.42],
    colliderCenterY: 0.74,
    driverSeat: {
      position: [0.37, -0.37, -0.16],
      scale: 0.9,
      posture: 'car',
    },
    exhaustOffsets: [
      [0.53, 0.3, -2.56],
      [-0.53, 0.3, -2.56],
    ],
    stats: { speed: 78, handling: 76, drift: 70 },
  },
  {
    id: 'drift-missile',
    name: 'Drift Missile',
    category: 'Street Drift',
    modelUrl: deviceAsset('/assets/models/cars/drift-missile.glb'),
    paintMaterial: 'Paint_Faded_Red',
    locked: true,
    price: 15000,
    wheelRadius: 0.35,
    colliderHalfExtents: [0.98, 0.55, 2.32],
    colliderCenterY: 0.72,
    driverSeat: {
      position: [0.36, -0.42, -0.26],
      scale: 0.9,
      posture: 'car',
    },
    exhaustOffsets: [
      [0.46, 0.24, -2.45],
      [-0.46, 0.24, -2.45],
    ],
    stats: { speed: 88, handling: 86, drift: 98 },
  },
  {
    id: 'pro-drift-coupe',
    name: 'Pro Drift Coupe',
    category: 'Drift Spec',
    modelUrl: deviceAsset('/assets/models/cars/pro-drift-coupe.glb'),
    paintMaterial: 'Paint_Drift_Red',
    locked: true,
    price: 35000,
    wheelRadius: 0.355,
    colliderHalfExtents: [0.98, 0.55, 2.32],
    colliderCenterY: 0.72,
    driverSeat: {
      position: [0.36, -0.46, -0.25],
      scale: 0.9,
      posture: 'car',
    },
    exhaustOffsets: [
      [0.62, 0.25, -2.38],
      [-0.62, 0.25, -2.38],
    ],
    stats: { speed: 92, handling: 94, drift: 96 },
  },
  {
    id: 'oval-stock-car',
    name: 'Oval Stock Car',
    category: 'Stock Racer',
    modelUrl: deviceAsset('/assets/models/cars/oval-stock-car.glb'),
    paintMaterial: 'Race_Orange',
    accentMaterial: 'Race_White',
    locked: true,
    price: 65000,
    wheelRadius: 0.35,
    colliderHalfExtents: [1.02, 0.55, 2.38],
    colliderCenterY: 0.72,
    driverSeat: {
      position: [0.37, -0.43, -0.26],
      scale: 0.9,
      posture: 'car',
    },
    exhaustOffsets: [
      [0.54, 0.24, -2.42],
      [-0.54, 0.24, -2.42],
    ],
    stats: { speed: 99, handling: 89, drift: 90 },
  },
]

export const VEHICLE_BY_ID: Record<VehicleId, VehicleConfig> = Object.fromEntries(
  VEHICLES.map((v) => [v.id, v]),
) as Record<VehicleId, VehicleConfig>

export interface BotPaintSwatch {
  name: string
  hex: string
  accentHex: string
}

export const BOT_PAINT_SWATCHES: BotPaintSwatch[] = [
  { name: 'Cobalt Blue', hex: '#1d4ed8', accentHex: '#f8fafc' },
  { name: 'Signal Yellow', hex: '#eab308', accentHex: '#18181b' },
  { name: 'Emerald Green', hex: '#059669', accentHex: '#ecfdf5' },
  { name: 'Ultraviolet', hex: '#7c3aed', accentHex: '#f5f3ff' },
  { name: 'Cyber Cyan', hex: '#0891b2', accentHex: '#ecfeff' },
  { name: 'Hyper Orange', hex: '#ea580c', accentHex: '#18181b' },
  { name: 'Crimson Red', hex: '#dc2626', accentHex: '#fef2f2' },
  { name: 'Neon Magenta', hex: '#db2777', accentHex: '#fdf2f8' },
]

export const PAINT_COLOR_PRICE = 100

export interface PlayerPaintOption {
  id: string
  name: string
  hex: string | null
  price: number
}

export const PLAYER_PAINT_OPTIONS: PlayerPaintOption[] = [
  { id: 'factory', name: 'Factory Stock', hex: null, price: 0 },
  { id: 'crimson', name: 'Crimson Red', hex: '#dc2626', price: PAINT_COLOR_PRICE },
  { id: 'cobalt', name: 'Cobalt Blue', hex: '#1d4ed8', price: PAINT_COLOR_PRICE },
  { id: 'hyper-orange', name: 'Hyper Orange', hex: '#ea580c', price: PAINT_COLOR_PRICE },
  { id: 'signal-yellow', name: 'Signal Yellow', hex: '#eab308', price: PAINT_COLOR_PRICE },
  { id: 'emerald', name: 'Emerald Green', hex: '#059669', price: PAINT_COLOR_PRICE },
  { id: 'cyber-cyan', name: 'Cyber Cyan', hex: '#0891b2', price: PAINT_COLOR_PRICE },
  { id: 'ultraviolet', name: 'Ultraviolet', hex: '#7c3aed', price: PAINT_COLOR_PRICE },
  { id: 'neon-magenta', name: 'Neon Magenta', hex: '#db2777', price: PAINT_COLOR_PRICE },
  { id: 'pearl-white', name: 'Pearl White', hex: '#f1f5f9', price: PAINT_COLOR_PRICE },
  { id: 'metallic-silver', name: 'Metallic Silver', hex: '#94a3b8', price: PAINT_COLOR_PRICE },
  { id: 'stealth-black', name: 'Stealth Black', hex: '#18181b', price: PAINT_COLOR_PRICE },
]
