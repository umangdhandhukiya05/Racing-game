import { deviceAsset } from '../utils/device'

export type TrackId = 'classic-city' | 'tunnel-hairpin' | 'sakura-blossom'

export interface TrackTunnelSegment {
  id: string
  start: [number, number]
  end: [number, number]
}

export interface TrackConfig {
  id: TrackId
  name: string
  shortName: string
  subtitle: string
  environment: string
  modelUrl: string
  lengthKm: number
  turns: number
  roadWidthM: number
  laps: number
  difficulty: 'MEDIUM' | 'HARD'
  difficultyScore: number
  speedRating: number
  technicalRating: number
  features: string[]
  startLineT: number
  /** Distance (m) from the start line back to P1 pole slot. */
  gridLeadMeters: number
  /** Spacing (m) between consecutive grid rows. */
  gridRowSpacingMeters: number
  spawnFallback: [number, number, number]
  hasRoadSigns: boolean
  isTunnelCircuit: boolean
  isBlossomCircuit?: boolean
  isPointToPoint?: boolean
  accentHex: string
  skyTheme: {
    bg: string
    fog: string
    fogNear: number
    fogFar: number
  }
  svgViewBox: string
  svgPath: string
  svgStart: [number, number]
  svgEnd?: [number, number]
  svgTunnels: TrackTunnelSegment[]
}

export const DEFAULT_TRACK_ID: TrackId = 'classic-city'

export const TRACKS: TrackConfig[] = [
  {
    id: 'classic-city',
    name: 'Classic City Circuit',
    shortName: 'Classic City',
    subtitle: 'Downtown street loop with stunt ramps & dusk skyline',
    environment: 'Downtown Street',
    modelUrl: deviceAsset('/assets/models/tracks/classic_map.glb'),
    lengthKm: 1.55,
    turns: 10,
    roadWidthM: 12,
    laps: 3,
    difficulty: 'MEDIUM',
    difficultyScore: 54,
    speedRating: 76,
    technicalRating: 62,
    features: ['City Skyline', 'Stunt Ramps', 'Street Props', 'Dusk Sun'],
    startLineT: 0.008,
    gridLeadMeters: 18,
    gridRowSpacingMeters: 7.8,
    spawnFallback: [-130, 0.1, 150],
    hasRoadSigns: true,
    isTunnelCircuit: false,
    accentHex: '#ef4444',
    skyTheme: {
      bg: '#432c52',
      fog: '#432c52',
      fogNear: 175,
      fogFar: 480,
    },
    svgViewBox: '0 0 260 180',
    svgPath:
      'M75.5,156.8 L76.3,157.2 L81,158.8 L85.9,159.6 L90.9,159.9 L95.9,160 L100.9,159.9 L105.9,159.7 L110.9,159.4 L115.9,159.1 L120.9,158.9 L125.8,158.8 L130.8,158.7 L135.8,158.6 L140.8,158.5 L145.8,158.2 L150.8,157.8 L155.7,157.2 L160.7,156.4 L165.5,155.2 L170.3,153.7 L175,152 L179.6,150.1 L184.1,147.9 L188.4,145.4 L192.3,142.3 L195.7,138.7 L198.4,134.5 L200.3,129.9 L201.8,125.1 L202.7,120.2 L203.1,115.2 L202.9,110.2 L202,105.3 L200.3,100.7 L198.1,96.2 L195.3,92 L192.1,88.3 L188.2,85.2 L183.5,83.5 L178.5,83.9 L173.8,85.3 L169.1,87.1 L164.5,89.1 L159.8,90.8 L155.1,92.3 L150.5,94.3 L145.9,96.3 L141.2,98 L136.3,98.8 L131.4,97.9 L127,95.5 L123.1,92.4 L119.8,88.7 L117.3,84.4 L116.3,79.5 L116.5,74.5 L117.7,69.7 L119.8,65.2 L123.2,61.6 L127.7,59.4 L132.5,58 L137.4,57 L142.3,56.3 L147.3,55.7 L152.2,55.2 L157.2,54.7 L162.2,54.8 L167.2,55.2 L172.1,55.7 L177.1,56.1 L182.1,55.8 L186.9,54.4 L191.2,52 L195.2,49 L198.7,45.5 L201,41.1 L200.9,36.1 L199.1,31.5 L196.5,27.3 L193.1,23.6 L188.7,21.3 L183.8,20.3 L178.9,20 L173.9,20.1 L168.9,20.3 L163.9,20.5 L158.9,20.9 L153.9,21.4 L149,22 L144.1,22.8 L139.1,23.6 L134.2,24.6 L129.4,25.7 L124.5,26.9 L119.7,28.3 L115.1,30.1 L110.5,32 L106,34.2 L101.6,36.5 L97.1,38.9 L92.7,41.1 L88.1,43.1 L83.5,45 L78.9,47 L74.5,49.3 L70.3,52 L66.7,55.5 L63.8,59.5 L61.3,63.9 L59.4,68.4 L57.9,73.2 L57,78.1 L56.9,83.1 L58.2,87.9 L60.4,92.4 L63,96.6 L65.6,100.9 L67.9,105.4 L69.2,110.1 L68.9,115.1 L67.3,119.8 L65.1,124.3 L63,128.8 L61.2,133.5 L61,138.4 L62.6,143.2 L65.1,147.5 L68.3,151.4 L72,154.6 Z',
    svgStart: [75.5, 156.8],
    svgTunnels: [],
  },
  {
    id: 'tunnel-hairpin',
    name: 'Tunnel Hairpin Circuit',
    shortName: 'Tunnel Hairpin',
    subtitle: 'High-speed switchback course with 4 LED-lit tunnels',
    environment: 'Underground Expressway',
    modelUrl: deviceAsset('/assets/models/tracks/new_map.glb'),
    lengthKm: 3.0,
    turns: 8,
    roadWidthM: 16,
    laps: 3,
    difficulty: 'HARD',
    difficultyScore: 82,
    speedRating: 96,
    technicalRating: 88,
    features: ['4 LED Tunnels', 'Hairpin Switchbacks', '16m Wide Deck', '3.0 KM Run'],
    startLineT: 0.025,
    gridLeadMeters: 16,
    gridRowSpacingMeters: 8.2,
    spawnFallback: [-150, 0.1, 150],
    hasRoadSigns: false,
    isTunnelCircuit: true,
    accentHex: '#38bdf8',
    skyTheme: {
      bg: '#cde3f7',
      fog: '#cde3f7',
      fogNear: 240,
      fogFar: 700,
    },
    svgViewBox: '0 0 260 180',
    svgPath:
      'M50.2,160 L64.2,160 L78.2,160 L92.2,160 L106.2,160 L120.2,160 L134.2,160 L148.2,160 L162.2,160 L176.2,160 L190.2,160 L204.2,160 L218.2,160 L230.4,154.3 L232.2,141 L222,132.3 L208,132 L194,132 L180,132 L166,132 L152,132 L138,132 L124,132 L110,132 L96,132 L82,132 L68,132 L54,132 L40.9,128.4 L36.4,115.8 L44.6,105.2 L58.4,104 L72.4,104 L86.4,104 L100.4,104 L114.4,104 L128.4,104 L142.4,104 L156.4,104 L170.4,104 L184.4,104 L198.4,104 L212.4,104 L226.1,102.1 L233.1,90.7 L227.3,78.6 L213.8,76 L199.8,76 L185.8,76 L171.8,76 L157.8,76 L143.8,76 L129.8,76 L115.8,76 L101.8,76 L87.8,76 L73.8,76 L59.8,76 L45.9,75.3 L36.7,65.5 L39.9,52.5 L52.7,48 L66.7,48 L80.7,48 L94.7,48 L108.7,48 L122.7,48 L136.7,48 L150.7,48 L164.7,48 L178.7,48 L192.7,48 L206.7,48 L220.7,47.9 L231.7,40.2 L231.1,26.8 L219.6,20 L205.6,20 L191.6,20 L177.6,20 L163.6,20 L149.6,20 L135.6,20 L121.6,20 L107.6,20 L93.6,20 L79.6,20 L65.6,20 L51.6,20 L38.2,23.3 L29,33.6 L26.9,47.3 L26.9,61.3 L26.9,75.3 L26.9,89.3 L26.9,103.3 L26.9,117.3 L26.9,131.3 L28.5,145.1 L37.1,155.9 Z',
    svgStart: [50.2, 160],
    svgTunnels: [
      { id: 'T01', start: [87.6, 160], end: [190.2, 160] },
      { id: 'T02', start: [73.6, 104], end: [157.6, 104] },
      { id: 'T03', start: [186.5, 76], end: [74.5, 76] },
      { id: 'T04', start: [96.9, 48], end: [166.9, 48] },
    ],
  },
  {
    id: 'sakura-blossom',
    name: 'Sakura Blossom Sprint',
    shortName: 'Sakura Blossom',
    subtitle: '3.0 km point-to-point sprint through cherry blossoms, shrines & pagodas',
    environment: 'Cherry Blossom Valley',
    modelUrl: deviceAsset('/assets/models/tracks/Blossam_map.glb'),
    lengthKm: 3.0,
    turns: 14,
    roadWidthM: 24,
    laps: 1,
    difficulty: 'MEDIUM',
    difficultyScore: 68,
    speedRating: 88,
    technicalRating: 80,
    features: ['Point-to-Point', 'Sakura Trees', 'Pagodas & Shrines', '24m Wide Road'],
    startLineT: 0.022,
    gridLeadMeters: 16,
    gridRowSpacingMeters: 8.2,
    spawnFallback: [-384.7, 0.1, 458.7],
    hasRoadSigns: false,
    isTunnelCircuit: false,
    isBlossomCircuit: true,
    isPointToPoint: true,
    accentHex: '#f472b6',
    skyTheme: {
      bg: '#d9ecfb',
      fog: '#d9ecfb',
      fogNear: 260,
      fogFar: 780,
    },
    svgViewBox: '0 0 260 180',
    svgPath:
      'M73.4,158.3 L77.7,159.2 L82.1,159.8 L86.5,160 L90.9,159.9 L95.3,159.3 L99.6,158.3 L103.7,156.8 L107.5,154.5 L110.6,151.4 L112.1,147.3 L111.3,143 L108.9,139.3 L105.6,136.3 L101.9,133.9 L98,132 L93.8,130.4 L89.6,129.1 L85.5,127.5 L82.4,124.5 L82.7,120.2 L84.1,116.3 L83,112 L82,107.7 L80.9,103.4 L79.8,99.1 L79,94.8 L79.6,90.5 L82.7,87.5 L87.1,86.7 L91.5,86.9 L95.8,87.8 L100.1,88.6 L104.5,89.5 L108.8,90.4 L113.1,91.2 L117.5,92.1 L121.8,93 L126.2,93.1 L130.3,91.5 L132.3,87.7 L132.4,83.3 L131.4,79.1 L128.5,75.7 L124.5,74 L120.1,73.3 L115.7,72.8 L111.4,72.2 L107,71.5 L102.6,70.9 L98.2,70.3 L93.9,69.7 L89.5,69 L85.3,67.8 L81.5,65.5 L79.2,61.8 L78.9,57.4 L80.1,53.2 L82.5,49.5 L86,46.9 L90.3,45.9 L94.7,46.1 L99.1,47 L103.3,48.4 L107.4,49.8 L111.6,51.2 L115.8,52.6 L120,54 L124.2,55.3 L128.4,56.7 L132.7,57.8 L137.1,58.2 L141.5,58.2 L145.9,57.6 L150.2,56.4 L154.3,54.8 L158.2,52.8 L160.9,50 L160,45.8 L156.6,43.1 L152.6,41.3 L148.4,39.9 L144.3,38.2 L140.7,35.8 L138.7,31.9 L139.3,27.6 L141.5,23.8 L145.1,21.2 L149.3,20 L153.7,20 L158,21 L162,22.8 L165.6,25.4 L168.6,28.7 L171.1,32.3 L174.1,35.6 L178,37.4 L181.7,35.2 L183.8,31.4 L185.4,27.3 L186.6,23.3',
    svgStart: [73.4, 158.3],
    svgEnd: [186.6, 23.3],
    svgTunnels: [],
  },
]

export const TRACK_BY_ID: Record<TrackId, TrackConfig> = Object.fromEntries(
  TRACKS.map((t) => [t.id, t]),
) as Record<TrackId, TrackConfig>
