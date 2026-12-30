import type { VehicleId } from './vehicles'

export const ENGINE_LOOP_SAMPLE_RATE = 32000

/** One loop inside a car's sound file: firing rate in Hz, then start and length in samples */
export type LoopSpan = [hz: number, offset: number, length: number]

export interface EngineRecording {
  /** 16-bit mono wav holding every loop back to back. `v` changes with the file, so a cached
   * older copy is never paired with these loop positions. */
  url: string
  /** Cylinder firings per second at idle and at the rev limit */
  idleHz: number
  redlineHz: number
  gainTrim: number
  /** Loops off the gas and at full throttle, from low to high revs */
  coast: LoopSpan[]
  power: LoopSpan[]
}

/** Each car plays a real engine picked to suit its body. Sources are listed in public/assets/audio/CREDITS.txt. */
export const ENGINE_RECORDINGS: Record<VehicleId, EngineRecording> = {
  // Old work truck: 1979 Ford Bronco V8
  'stock-pickup-racer': {
    url: '/assets/audio/engines/stock-pickup-racer.wav?v=0f9675fc',
    idleHz: 40.9,
    redlineHz: 225,
    gainTrim: 1.1,
    coast: [
      [42.2, 347903, 60639],
      [119.85019, 408542, 57672],
      [155.33981, 466214, 57680],
      [179.77528, 523894, 57672],
      [205.12821, 581566, 58500],
    ],
    power: [
      [42.2, 0, 60639],
      [108.10811, 60639, 56832],
      [130.0813, 117471, 56580],
      [155.33981, 174051, 57680],
      [179.77528, 231731, 57672],
      [205.12821, 289403, 58500],
    ],
  },
  // Small retro hot hatch: Abarth 500 turbo four-cylinder
  'rallycross-car': {
    url: '/assets/audio/engines/rallycross-car.wav?v=2eaea177',
    idleHz: 55,
    redlineHz: 200,
    gainTrim: 1,
    coast: [
      [54.98282, 287332, 58200],
      [74.94145, 345532, 57645],
      [94.95549, 403177, 56616],
      [119.85019, 459793, 57672],
      [144.79638, 517465, 57460],
    ],
    power: [
      [65.97938, 0, 58200],
      [82.05128, 58200, 58500],
      [100.0, 116700, 56320],
      [122.1374, 173020, 56592],
      [144.14414, 229612, 57720],
    ],
  },
  // Modern performance sedan: Cadillac CT5-V Blackwing supercharged V8
  'race-pace-car': {
    url: '/assets/audio/engines/race-pace-car.wav?v=abdb2ce5',
    idleHz: 45,
    redlineHz: 430,
    gainTrim: 1,
    coast: [
      [45, 511367, 50704],
      [109.96564, 562071, 58200],
      [130.0813, 620271, 56580],
      [174.86339, 676851, 57096],
      [214.7651, 733947, 58110],
      [256.0, 792057, 57375],
      [299.06542, 849432, 57780],
      [344.08602, 907212, 57288],
      [390.2439, 964500, 57564],
    ],
    power: [
      [45, 0, 50704],
      [109.96564, 50704, 58200],
      [139.73799, 108904, 57250],
      [174.86339, 166154, 57096],
      [214.7651, 223250, 58110],
      [256.0, 281360, 57375],
      [299.06542, 338735, 57780],
      [344.08602, 396515, 57288],
      [390.2439, 453803, 57564],
    ],
  },
  // European race sedan: BMW M3 twin-turbo straight-six
  'touring-race-sedan': {
    url: '/assets/audio/engines/touring-race-sedan.wav?v=785cfa84',
    idleHz: 46,
    redlineHz: 330,
    gainTrim: 1,
    coast: [
      [56.04203, 400826, 57100],
      [78.04878, 457926, 56580],
      [104.91803, 514506, 58560],
      [144.79638, 573066, 57681],
      [205.12821, 630747, 58500],
      [250.0, 689247, 56576],
      [290.90909, 745823, 57200],
    ],
    power: [
      [56.04203, 0, 57100],
      [80.0, 57100, 57600],
      [111.88811, 114700, 57200],
      [155.33981, 171900, 56650],
      [205.12821, 228550, 58500],
      [250.0, 287050, 56576],
      [290.90909, 343626, 57200],
    ],
  },
  // Classic muscle car: Oldsmobile 442 big-block V8
  'drift-missile': {
    url: '/assets/audio/engines/drift-missile.wav?v=440c083b',
    idleHz: 58,
    redlineHz: 300,
    gainTrim: 1,
    coast: [
      [60, 396316, 52238],
      [122.1374, 448554, 56592],
      [142.22222, 505146, 58500],
      [205.12821, 563646, 58500],
      [299.06542, 622146, 57780],
    ],
    power: [
      [60, 0, 52238],
      [122.1374, 52238, 56592],
      [142.22222, 108830, 58500],
      [211.92053, 167330, 56625],
      [240.6015, 223955, 56525],
      [264.46281, 280480, 57596],
      [285.71429, 338076, 58240],
    ],
  },
  // Long-hood V8 coupe: 2012 Shelby GT500
  'pro-drift-coupe': {
    url: '/assets/audio/engines/pro-drift-coupe.wav?v=a950d99e',
    idleHz: 57.0,
    redlineHz: 310,
    gainTrim: 1,
    coast: [
      [58.8, 262103, 89183],
      [115.10791, 351286, 57824],
      [184.9711, 409110, 58128],
      [235.29412, 467238, 57120],
    ],
    power: [
      [58.8, 0, 89183],
      [119.85019, 89183, 57672],
      [184.9711, 146855, 58128],
      [235.29412, 204983, 57120],
    ],
  },
  // Stock car: Corvette Z06 big-bore V8, tuned up to racing revs
  'oval-stock-car': {
    url: '/assets/audio/engines/oval-stock-car.wav?v=17f02042',
    idleHz: 62,
    redlineHz: 310,
    gainTrim: 1,
    coast: [
      [62.76708, 347390, 57100],
      [134.23221, 404490, 57672],
      [173.98058, 462162, 57680],
      [213.33333, 519842, 58464],
    ],
    power: [
      [71.68, 0, 57500],
      [102.98851, 57500, 58464],
      [125.31469, 115964, 57200],
      [156.50655, 173164, 57250],
      [190.6383, 230414, 58656],
      [221.23457, 289070, 58320],
    ],
  },
}
