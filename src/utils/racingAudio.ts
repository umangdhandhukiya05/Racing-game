import type { VehicleId } from '../data/vehicles'
import type { StreetPoleKind } from '../components/InteractiveProps'

type EngineArchitecture =
  | 'pickup-v8'
  | 'rally-boxer'
  | 'pace-supercharged'
  | 'touring-gt'
  | 'drift-street'
  | 'drift-i6-tt'
  | 'nascar-v8'

interface VehicleSoundSpec {
  arch: EngineArchitecture
  baseHz: number
  maxHz: number
  // Harmonics 1..12 defining true cylinder firing timbre (replacing raw sawtooth)
  harmonics: number[]
  // Dual exhaust muffler / intake formant resonances
  chestHz: number
  barkHz: number
  lpfIdleHz: number
  lpfRedlineHz: number
  // Sub-firing pulse ratio (e.g. 0.5 for crossplane V8 / boxer lope)
  subRatio: number
  subMix: number
  // Intake air roar noise weight when throttle is pressed
  intakeWeight: number
  // Idle cam lope wobble depth
  camLope: number
  forcedInduction: 'none' | 'turbo' | 'supercharger'
  gainTrim: number
}

const VEHICLE_SOUND_SPECS: Record<VehicleId, VehicleSoundSpec> = {
  'stock-pickup-racer': {
    // Deep, heavy pushrod truck V8 — low chest rumble, lazy revs, zero shrillness
    arch: 'pickup-v8',
    baseHz: 20,
    maxHz: 96,
    harmonics: [1.0, 0.78, 0.55, 0.42, 0.24, 0.14, 0.08, 0.04, 0.02, 0.01],
    chestHz: 92,
    barkHz: 320,
    lpfIdleHz: 185,
    lpfRedlineHz: 980,
    subRatio: 0.5,
    subMix: 0.58,
    intakeWeight: 0.28,
    camLope: 0.34,
    forcedInduction: 'none',
    gainTrim: 1.0,
  },
  'rallycross-car': {
    // Unequal-length header flat-4 boxer rumble + crisp rally turbo spool & flutter
    arch: 'rally-boxer',
    baseHz: 28,
    maxHz: 138,
    harmonics: [0.95, 0.48, 0.82, 0.34, 0.52, 0.2, 0.26, 0.11, 0.07, 0.03],
    chestHz: 122,
    barkHz: 460,
    lpfIdleHz: 230,
    lpfRedlineHz: 1380,
    subRatio: 0.5,
    subMix: 0.52,
    intakeWeight: 0.36,
    camLope: 0.42,
    forcedInduction: 'turbo',
    gainTrim: 0.96,
  },
  'race-pace-car': {
    // Authoritative V8 interceptor + smooth twin-screw supercharger whine
    arch: 'pace-supercharged',
    baseHz: 25,
    maxHz: 126,
    harmonics: [1.0, 0.68, 0.46, 0.34, 0.22, 0.15, 0.09, 0.05, 0.03, 0.015],
    chestHz: 112,
    barkHz: 410,
    lpfIdleHz: 215,
    lpfRedlineHz: 1280,
    subRatio: 0.5,
    subMix: 0.46,
    intakeWeight: 0.32,
    camLope: 0.22,
    forcedInduction: 'supercharger',
    gainTrim: 0.96,
  },
  'touring-race-sedan': {
    // Tight DTM touring GT high-revving inline-6 — smooth, singing, musical mid bark
    arch: 'touring-gt',
    baseHz: 30,
    maxHz: 154,
    harmonics: [0.88, 0.56, 0.92, 0.36, 0.28, 0.44, 0.16, 0.11, 0.07, 0.04],
    chestHz: 138,
    barkHz: 560,
    lpfIdleHz: 245,
    lpfRedlineHz: 1540,
    subRatio: 0.5,
    subMix: 0.3,
    intakeWeight: 0.4,
    camLope: 0.12,
    forcedInduction: 'none',
    gainTrim: 0.94,
  },
  'drift-missile': {
    // Raw straight-pipe street drift engine — gritty pulse, punchy bark & heavy turbo flutter
    arch: 'drift-street',
    baseHz: 27,
    maxHz: 144,
    harmonics: [0.92, 0.72, 0.64, 0.5, 0.38, 0.28, 0.19, 0.12, 0.07, 0.04],
    chestHz: 128,
    barkHz: 510,
    lpfIdleHz: 240,
    lpfRedlineHz: 1480,
    subRatio: 0.5,
    subMix: 0.44,
    intakeWeight: 0.44,
    camLope: 0.38,
    forcedInduction: 'turbo',
    gainTrim: 0.95,
  },
  'pro-drift-coupe': {
    // Pro 2JZ / Skyline twin-turbo inline-6 screamer — silky high RPM & turbine spool
    arch: 'drift-i6-tt',
    baseHz: 32,
    maxHz: 168,
    harmonics: [0.86, 0.44, 0.96, 0.32, 0.26, 0.48, 0.18, 0.12, 0.08, 0.045],
    chestHz: 146,
    barkHz: 610,
    lpfIdleHz: 255,
    lpfRedlineHz: 1660,
    subRatio: 0.5,
    subMix: 0.32,
    intakeWeight: 0.42,
    camLope: 0.18,
    forcedInduction: 'turbo',
    gainTrim: 0.92,
  },
  'oval-stock-car': {
    // Thundering NASCAR flat-out V8 — massive low-mid exhaust snarl & cam chop
    arch: 'nascar-v8',
    baseHz: 22,
    maxHz: 124,
    harmonics: [1.0, 0.86, 0.7, 0.52, 0.38, 0.24, 0.14, 0.08, 0.045, 0.02],
    chestHz: 104,
    barkHz: 390,
    lpfIdleHz: 210,
    lpfRedlineHz: 1260,
    subRatio: 0.5,
    subMix: 0.62,
    intakeWeight: 0.38,
    camLope: 0.48,
    forcedInduction: 'none',
    gainTrim: 0.98,
  },
}

const STORAGE_MUTED_KEY = 'zig-race-muted'
// Comfortable, low-loudness master output so quiet idle starts soft and speed builds cleanly
const MASTER_VOLUME = 0.22

export interface AudioFrameInput {
  active: boolean
  vehicleId: VehicleId
  rpm: number // 0..8
  gear: string
  throttle: number // -1..1
  speedKmh: number
  driftIntensity: number // 0..1
  isAirborne: boolean
  cameraMode: 'chase' | 'wide' | 'cockpit' | 'lobby'
  nitroActive?: boolean
  nitroStrength?: number
}

/**
 * Realistic low-loudness Web Audio API racing soundscape.
 * Models distinct engine architectures via custom PeriodicWave cylinder-firing
 * profiles, dual muffler cavity formants, cam lope modulation, throttle-linked
 * combustion intake roar, turbo/supercharger induction, and soft tire/road acoustics.
 */
class RacingAudioEngine {
  private ctx: AudioContext | null = null
  private masterGain: GainNode | null = null
  private activeGateGain: GainNode | null = null

  // Engine voices (PeriodicWave cylinder train + sub rumble + cam LFO)
  private subOsc: OscillatorNode | null = null
  private mainOsc: OscillatorNode | null = null
  private mainOscDetuned: OscillatorNode | null = null
  private subGain: GainNode | null = null
  private mainGain: GainNode | null = null
  private camLfo: OscillatorNode | null = null
  private camLfoFilterGain: GainNode | null = null
  private camLfoAmpGain: GainNode | null = null

  // Intake / combustion roar layer (filtered noise tied to throttle & RPM)
  private intakeFilter: BiquadFilterNode | null = null
  private intakeGain: GainNode | null = null

  // Muffler cavity formant chain -> master lowpass
  private chestFilter: BiquadFilterNode | null = null
  private barkFilter: BiquadFilterNode | null = null
  private exhaustLpf: BiquadFilterNode | null = null
  private engineOutGain: GainNode | null = null

  // Forced induction (turbo / supercharger whine)
  private boostOsc: OscillatorNode | null = null
  private boostGain: GainNode | null = null

  // Transmission gear whine (distinct reverse & 1st-6th speed-linked gear mesh)
  private transOsc: OscillatorNode | null = null
  private transGain: GainNode | null = null

  // Lobby street-racing theme music sequencer
  private lobbyMusicGain: GainNode | null = null
  private lobbyPadOscs: OscillatorNode[] = []
  private lobbyAmbienceTarget = false
  private lobbyTimerId: number | null = null
  private lobbyNextStepTime = 0
  private lobbyStepIdx = 0

  // Tire scrub & road wind noise
  private pinkNoiseBuffer: AudioBuffer | null = null
  private brownNoiseBuffer: AudioBuffer | null = null
  private tireFilterLow: BiquadFilterNode | null = null
  private tireFilterHigh: BiquadFilterNode | null = null
  private tireGain: GainNode | null = null
  private windFilter: BiquadFilterNode | null = null
  private windGain: GainNode | null = null

  // Nitrous continuous jet rush + low afterburner rumble
  private nitroFilter: BiquadFilterNode | null = null
  private nitroJetGain: GainNode | null = null
  private nitroSubOsc: OscillatorNode | null = null
  private nitroSubGain: GainNode | null = null

  private waveCache = new Map<EngineArchitecture, PeriodicWave>()
  private appliedVehicleId: VehicleId | null = null
  private hornBuffers: [AudioBuffer | null, AudioBuffer | null] = [null, null]
  private hornsLoading = false
  private uiClickRawPromise: Promise<ArrayBuffer | null> | null = null
  private uiClickBuffer: AudioBuffer | null = null
  private uiClickDecodePromise: Promise<AudioBuffer | null> | null = null

  // State tracking
  private muted = false
  private running = false
  private lastGear = '1'
  private prevThrottle = 0
  private shiftCutUntil = 0
  private downshiftBlipUntil = 0
  private lastCrashAudioTime = 0
  private lastCrashHornTime = 0
  private lastPassHornTime = 0
  private hornAlternate = 0
  private lastPopTime = 0
  private listenersBound = false

  constructor() {
    try {
      this.muted = window.localStorage.getItem(STORAGE_MUTED_KEY) === '1'
    } catch {
      this.muted = false
    }
  }

  public isMuted(): boolean {
    return this.muted
  }

  public setMuted(nextMuted: boolean): void {
    this.muted = nextMuted
    try {
      window.localStorage.setItem(STORAGE_MUTED_KEY, nextMuted ? '1' : '0')
    } catch {
      // Ignore storage access errors
    }
    if (this.ctx && this.masterGain) {
      this.masterGain.gain.setTargetAtTime(nextMuted ? 0 : MASTER_VOLUME, this.ctx.currentTime, 0.05)
    }
  }

  public toggleMuted(): boolean {
    this.setMuted(!this.muted)
    return this.muted
  }

  public bindGlobalUnlock(): void {
    if (this.listenersBound || typeof window === 'undefined') return
    this.listenersBound = true
    if (!this.uiClickRawPromise) {
      this.uiClickRawPromise = fetch('/assets/audio/button-click.wav')
        .then((res) => (res.ok ? res.arrayBuffer() : null))
        .catch(() => null)
    }
    const onGesture = () => {
      this.unlock()
    }
    window.addEventListener('pointerdown', onGesture, { passive: true })
    window.addEventListener('click', onGesture, { passive: true })
    window.addEventListener('keydown', onGesture, { passive: true })
    window.addEventListener('touchstart', onGesture, { passive: true })
  }

  public unlock(): AudioContext | null {
    if (typeof window === 'undefined') return null
    const AudioCtx =
      window.AudioContext ||
      (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext
    if (!AudioCtx) return null

    if (!this.ctx) {
      const ctx = new AudioCtx()
      this.ctx = ctx

      const compressor = ctx.createDynamicsCompressor()
      compressor.threshold.setValueAtTime(-5, ctx.currentTime)
      compressor.knee.setValueAtTime(10, ctx.currentTime)
      compressor.ratio.setValueAtTime(3, ctx.currentTime)
      compressor.attack.setValueAtTime(0.008, ctx.currentTime)
      compressor.release.setValueAtTime(0.22, ctx.currentTime)

      const master = ctx.createGain()
      master.gain.setValueAtTime(this.muted ? 0 : MASTER_VOLUME, ctx.currentTime)

      const gate = ctx.createGain()
      gate.gain.setValueAtTime(0, ctx.currentTime)

      compressor.connect(master)
      master.connect(ctx.destination)
      gate.connect(compressor)

      this.masterGain = master
      this.activeGateGain = gate

      this.pinkNoiseBuffer = this.createPinkNoiseBuffer(ctx, 2.5)
      this.brownNoiseBuffer = this.createBrownNoiseBuffer(ctx, 2.5)
      this.buildEngineGraph(ctx, gate)
      this.buildTireAndWindGraph(ctx, gate)
      this.buildLobbyAmbienceGraph(ctx, master)
      this.preloadHornBuffers(ctx)
    }

    if (this.ctx.state === 'suspended') {
      void this.ctx.resume().then(() => {
        if (this.lobbyAmbienceTarget) {
          this.startLobbySequencer()
        }
      })
    } else if (this.lobbyAmbienceTarget) {
      this.startLobbySequencer()
    }
    return this.ctx
  }

  private buildLobbyAmbienceGraph(ctx: AudioContext, destination: AudioNode): void {
    // Dedicated smooth bus for the lobby racing theme music
    const musicBus = ctx.createGain()
    musicBus.gain.setValueAtTime(this.lobbyAmbienceTarget ? 0.52 : 0, ctx.currentTime)
    musicBus.connect(destination)
    this.lobbyMusicGain = musicBus

    // Subtle harmonic chord pad voices underlying the rhythmic racing theme
    const padFilter = ctx.createBiquadFilter()
    padFilter.type = 'lowpass'
    padFilter.frequency.setValueAtTime(540, ctx.currentTime)
    padFilter.Q.setValueAtTime(0.8, ctx.currentTime)

    const padLevel = ctx.createGain()
    padLevel.gain.setValueAtTime(0.22, ctx.currentTime)
    padFilter.connect(padLevel).connect(musicBus)

    const initChord = [174.61, 207.65, 261.63, 392.0]
    this.lobbyPadOscs = initChord.map((f, idx) => {
      const osc = ctx.createOscillator()
      osc.type = 'sine'
      osc.frequency.setValueAtTime(f, ctx.currentTime)
      const vg = ctx.createGain()
      vg.gain.setValueAtTime(idx === 0 ? 0.28 : 0.2, ctx.currentTime)
      osc.connect(vg).connect(padFilter)
      osc.start()
      return osc
    })
  }

  public setLobbyAmbience(active: boolean): void {
    this.lobbyAmbienceTarget = active
    if (!this.ctx || !this.lobbyMusicGain) return
    const now = this.ctx.currentTime
    this.lobbyMusicGain.gain.setTargetAtTime(active ? 0.52 : 0, now, active ? 0.22 : 0.14)
    if (active) {
      this.startLobbySequencer()
    } else {
      this.stopLobbySequencer()
    }
  }

  private startLobbySequencer(): void {
    if (!this.ctx || this.ctx.state !== 'running' || this.lobbyTimerId !== null) return
    this.lobbyStepIdx = 0
    this.lobbyNextStepTime = this.ctx.currentTime + 0.04
    const stepSec = 60 / 112 / 4 // 112 BPM 16th-note pulse (~0.1339s)

    const scheduleTick = () => {
      if (!this.ctx || !this.lobbyAmbienceTarget || this.ctx.state !== 'running') return
      const lookAhead = this.ctx.currentTime + 0.18
      while (this.lobbyNextStepTime < lookAhead) {
        this.scheduleLobbyStep(this.lobbyStepIdx, this.lobbyNextStepTime)
        this.lobbyStepIdx = (this.lobbyStepIdx + 1) % 64
        this.lobbyNextStepTime += stepSec
      }
    }

    scheduleTick()
    this.lobbyTimerId = window.setInterval(scheduleTick, 55)
  }

  private stopLobbySequencer(): void {
    if (this.lobbyTimerId !== null) {
      window.clearInterval(this.lobbyTimerId)
      this.lobbyTimerId = null
    }
  }

  private scheduleLobbyStep(step: number, time: number): void {
    const ctx = this.ctx
    const bus = this.lobbyMusicGain
    if (!ctx || !bus || this.muted) return

    const bar = Math.floor(step / 16)
    const stepInBar = step % 16

    // 4-bar street-racing progression: Fm9 -> Dbmaj9 -> Abadd9 -> Ebsus4
    const bassRoots = [87.31, 69.3, 103.83, 77.78]
    const chords = [
      [174.61, 207.65, 261.63, 392.0],
      [138.59, 174.61, 207.65, 311.13],
      [155.56, 207.65, 261.63, 349.23],
      [155.56, 196.0, 233.08, 349.23],
    ]
    const arpPools = [
      [349.23, 415.3, 523.25, 392.0, 523.25, 415.3],
      [277.18, 349.23, 415.3, 311.13, 415.3, 349.23],
      [311.13, 415.3, 523.25, 349.23, 523.25, 415.3],
      [311.13, 392.0, 466.16, 349.23, 466.16, 392.0],
    ]

    // Glide chord pad smoothly on beat 1 of each bar
    if (stepInBar === 0 && this.lobbyPadOscs.length === 4) {
      const chord = chords[bar]
      for (let i = 0; i < 4; i++) {
        this.lobbyPadOscs[i].frequency.setTargetAtTime(chord[i], time, 0.08)
      }
    }

    // 1. Deep driving kick on quarter notes (0, 4, 8, 12) + syncopated pickup on 14
    if (stepInBar % 4 === 0 || (bar % 2 === 1 && stepInBar === 14)) {
      const kick = ctx.createOscillator()
      kick.type = 'sine'
      kick.frequency.setValueAtTime(108, time)
      kick.frequency.exponentialRampToValueAtTime(42, time + 0.14)
      const kg = ctx.createGain()
      kg.gain.setValueAtTime(stepInBar === 14 ? 0.22 : 0.36, time)
      kg.gain.exponentialRampToValueAtTime(0.001, time + 0.18)
      kick.connect(kg).connect(bus)
      kick.start(time)
      kick.stop(time + 0.19)
    }

    // 2. Soft crisp snare/rim pulse on beats 2 & 4 (steps 4, 12)
    if ((stepInBar === 4 || stepInBar === 12) && this.pinkNoiseBuffer) {
      const rim = ctx.createBufferSource()
      rim.buffer = this.pinkNoiseBuffer
      const bp = ctx.createBiquadFilter()
      bp.type = 'bandpass'
      bp.frequency.setValueAtTime(1650, time)
      bp.Q.setValueAtTime(1.6, time)
      const rg = ctx.createGain()
      rg.gain.setValueAtTime(0.14, time)
      rg.gain.exponentialRampToValueAtTime(0.001, time + 0.08)
      rim.connect(bp).connect(rg).connect(bus)
      rim.start(time)
      rim.stop(time + 0.09)
    }

    // 3. Tight off-beat brushed hi-hat groove
    if (this.pinkNoiseBuffer && (stepInBar % 2 === 0 || stepInBar === 15)) {
      const hat = ctx.createBufferSource()
      hat.buffer = this.pinkNoiseBuffer
      const hp = ctx.createBiquadFilter()
      hp.type = 'highpass'
      hp.frequency.setValueAtTime(6200, time)
      const hg = ctx.createGain()
      const hatVol = stepInBar % 4 === 2 ? 0.085 : 0.035
      hg.gain.setValueAtTime(hatVol, time)
      hg.gain.exponentialRampToValueAtTime(0.001, time + 0.04)
      hat.connect(hp).connect(hg).connect(bus)
      hat.start(time)
      hat.stop(time + 0.05)
    }

    // 4. Rolling analog synth bassline
    if (stepInBar === 0 || stepInBar === 3 || stepInBar === 6 || stepInBar === 8 || stepInBar === 11 || stepInBar === 14) {
      const root = bassRoots[bar]
      const noteFreq = stepInBar === 14 ? root * 1.5 : root
      const bassOsc = ctx.createOscillator()
      bassOsc.type = 'triangle'
      bassOsc.frequency.setValueAtTime(noteFreq, time)
      const lp = ctx.createBiquadFilter()
      lp.type = 'lowpass'
      lp.frequency.setValueAtTime(420, time)
      lp.frequency.exponentialRampToValueAtTime(160, time + 0.2)
      const bg = ctx.createGain()
      bg.gain.setValueAtTime(0.001, time)
      bg.gain.linearRampToValueAtTime(0.24, time + 0.012)
      bg.gain.exponentialRampToValueAtTime(0.001, time + 0.23)
      bassOsc.connect(lp).connect(bg).connect(bus)
      bassOsc.start(time)
      bassOsc.stop(time + 0.25)
    }

    // 5. Melodic midnight garage pluck hook
    if (stepInBar === 0 || stepInBar === 3 || stepInBar === 6 || stepInBar === 10 || stepInBar === 12) {
      const pool = arpPools[bar]
      const note = pool[(stepInBar + bar) % pool.length]
      const arpOsc = ctx.createOscillator()
      arpOsc.type = 'triangle'
      arpOsc.frequency.setValueAtTime(note, time)
      const lp = ctx.createBiquadFilter()
      lp.type = 'lowpass'
      lp.frequency.setValueAtTime(1250, time)
      lp.frequency.exponentialRampToValueAtTime(320, time + 0.22)
      const ag = ctx.createGain()
      ag.gain.setValueAtTime(0.001, time)
      ag.gain.linearRampToValueAtTime(0.11, time + 0.01)
      ag.gain.exponentialRampToValueAtTime(0.001, time + 0.24)
      arpOsc.connect(lp).connect(ag).connect(bus)
      arpOsc.start(time)
      arpOsc.stop(time + 0.26)
    }
  }

  private preloadHornBuffers(ctx: AudioContext): void {
    if (!this.uiClickDecodePromise && !this.uiClickBuffer) {
      const rawP =
        this.uiClickRawPromise ??
        fetch('/assets/audio/button-click.wav')
          .then((res) => (res.ok ? res.arrayBuffer() : null))
          .catch(() => null)
      this.uiClickDecodePromise = rawP
        .then((buf) => (buf ? ctx.decodeAudioData(buf.slice(0)) : null))
        .then((decoded) => {
          if (decoded) this.uiClickBuffer = decoded
          return decoded
        })
        .catch(() => null)
    }

    if (this.hornsLoading) return
    this.hornsLoading = true
    const urls = ['/assets/audio/car-horn-1.mp3', '/assets/audio/car-horn-2.mp3'] as const
    urls.forEach((url, idx) => {
      void fetch(url)
        .then((res) => (res.ok ? res.arrayBuffer() : null))
        .then((buf) => (buf ? ctx.decodeAudioData(buf) : null))
        .then((decoded) => {
          if (decoded) {
            this.hornBuffers[idx as 0 | 1] = decoded
          }
        })
        .catch(() => {
          // Ignore optional horn decode errors if audio resource unavailable
        })
    })
  }

  private createPinkNoiseBuffer(ctx: AudioContext, seconds: number): AudioBuffer {
    const length = Math.floor(ctx.sampleRate * seconds)
    const buffer = ctx.createBuffer(1, length, ctx.sampleRate)
    const data = buffer.getChannelData(0)
    let b0 = 0
    let b1 = 0
    let b2 = 0
    let b3 = 0
    let b4 = 0
    let b5 = 0
    let b6 = 0
    for (let i = 0; i < length; i++) {
      const white = Math.random() * 2 - 1
      b0 = 0.99886 * b0 + white * 0.0555179
      b1 = 0.99332 * b1 + white * 0.0750759
      b2 = 0.969 * b2 + white * 0.153852
      b3 = 0.8665 * b3 + white * 0.3104856
      b4 = 0.55 * b4 + white * 0.5329522
      b5 = -0.7616 * b5 - white * 0.016898
      data[i] = (b0 + b1 + b2 + b3 + b4 + b5 + b6 + white * 0.5362) * 0.11
      b6 = white * 0.115926
    }
    return buffer
  }

  private createBrownNoiseBuffer(ctx: AudioContext, seconds: number): AudioBuffer {
    const length = Math.floor(ctx.sampleRate * seconds)
    const buffer = ctx.createBuffer(1, length, ctx.sampleRate)
    const data = buffer.getChannelData(0)
    let lastOut = 0
    for (let i = 0; i < length; i++) {
      const white = Math.random() * 2 - 1
      lastOut = (lastOut + 0.03 * white) / 1.03
      data[i] = Math.max(-1, Math.min(1, lastOut * 2.8))
    }
    return buffer
  }

  private createSoftSaturationCurve(): Float32Array<ArrayBuffer> {
    const samples = 512
    const curve = new Float32Array(new ArrayBuffer(samples * 4))
    for (let i = 0; i < samples; i++) {
      const x = (i * 2) / samples - 1
      // Gentle warm asymmetric exhaust tube saturation (no harsh fuzz)
      curve[i] = x >= 0 ? Math.tanh(x * 1.45) : Math.tanh(x * 1.18) * 0.95
    }
    return curve
  }

  private getOrCreateWave(ctx: AudioContext, spec: VehicleSoundSpec): PeriodicWave {
    const cached = this.waveCache.get(spec.arch)
    if (cached) return cached

    const n = spec.harmonics.length + 1
    const real = new Float32Array(new ArrayBuffer(n * 4))
    const imag = new Float32Array(new ArrayBuffer(n * 4))
    for (let i = 0; i < spec.harmonics.length; i++) {
      // Phase-staggered harmonics sound warm & organic instead of rigid buzzy sawtooth
      const phase = i * 0.48
      real[i + 1] = spec.harmonics[i] * Math.cos(phase) * 0.65
      imag[i + 1] = spec.harmonics[i] * Math.sin(phase) * 0.65
    }
    const wave = ctx.createPeriodicWave(real, imag, { disableNormalization: false })
    this.waveCache.set(spec.arch, wave)
    return wave
  }

  private buildEngineGraph(ctx: AudioContext, destination: AudioNode): void {
    const subOsc = ctx.createOscillator()
    subOsc.type = 'sine'

    const mainOsc = ctx.createOscillator()
    const mainOscDetuned = ctx.createOscillator()

    const subGain = ctx.createGain()
    subGain.gain.setValueAtTime(0.45, ctx.currentTime)

    const mainGain = ctx.createGain()
    mainGain.gain.setValueAtTime(0.48, ctx.currentTime)

    const detuneGain = ctx.createGain()
    detuneGain.gain.setValueAtTime(0.26, ctx.currentTime)

    // Warm combustion noise mixed into the exhaust path so cylinder strokes breathe
    const intakeSource = ctx.createBufferSource()
    intakeSource.buffer = this.brownNoiseBuffer ?? this.pinkNoiseBuffer
    intakeSource.loop = true

    const intakeFilter = ctx.createBiquadFilter()
    intakeFilter.type = 'bandpass'
    intakeFilter.frequency.setValueAtTime(190, ctx.currentTime)
    intakeFilter.Q.setValueAtTime(0.9, ctx.currentTime)

    const intakeGain = ctx.createGain()
    intakeGain.gain.setValueAtTime(0.16, ctx.currentTime)

    const shaper = ctx.createWaveShaper()
    shaper.curve = this.createSoftSaturationCurve()
    shaper.oversample = '2x'

    // Dual muffler cavity formants (exhaust body chest + intake bark) + clean LPF
    const chestFilter = ctx.createBiquadFilter()
    chestFilter.type = 'peaking'
    chestFilter.frequency.setValueAtTime(115, ctx.currentTime)
    chestFilter.Q.setValueAtTime(1.4, ctx.currentTime)
    chestFilter.gain.setValueAtTime(4.5, ctx.currentTime)

    const barkFilter = ctx.createBiquadFilter()
    barkFilter.type = 'peaking'
    barkFilter.frequency.setValueAtTime(440, ctx.currentTime)
    barkFilter.Q.setValueAtTime(1.6, ctx.currentTime)
    barkFilter.gain.setValueAtTime(3.2, ctx.currentTime)

    const exhaustLpf = ctx.createBiquadFilter()
    exhaustLpf.type = 'lowpass'
    exhaustLpf.frequency.setValueAtTime(240, ctx.currentTime)
    exhaustLpf.Q.setValueAtTime(0.85, ctx.currentTime)

    const engineOutGain = ctx.createGain()
    engineOutGain.gain.setValueAtTime(0.24, ctx.currentTime)

    // Cam lope LFO gently breathes filter & gain at idle for mechanical character
    const camLfo = ctx.createOscillator()
    camLfo.type = 'sine'
    camLfo.frequency.setValueAtTime(5.5, ctx.currentTime)
    const camLfoFilterGain = ctx.createGain()
    camLfoFilterGain.gain.setValueAtTime(22, ctx.currentTime)
    const camLfoAmpGain = ctx.createGain()
    camLfoAmpGain.gain.setValueAtTime(0.02, ctx.currentTime)

    camLfo.connect(camLfoFilterGain).connect(exhaustLpf.frequency)
    camLfo.connect(camLfoAmpGain).connect(engineOutGain.gain)

    subOsc.connect(subGain).connect(shaper)
    mainOsc.connect(mainGain).connect(shaper)
    mainOscDetuned.connect(detuneGain).connect(shaper)
    intakeSource.connect(intakeFilter).connect(intakeGain).connect(shaper)

    shaper
      .connect(chestFilter)
      .connect(barkFilter)
      .connect(exhaustLpf)
      .connect(engineOutGain)
      .connect(destination)

    // Soft forced induction voice (turbo spool or supercharger whine)
    const boostOsc = ctx.createOscillator()
    boostOsc.type = 'sine'
    boostOsc.frequency.setValueAtTime(1200, ctx.currentTime)
    const boostGain = ctx.createGain()
    boostGain.gain.setValueAtTime(0, ctx.currentTime)
    boostOsc.connect(boostGain).connect(destination)

    // Subtle speed-linked transmission gear-mesh & reverse gear whine
    const transOsc = ctx.createOscillator()
    transOsc.type = 'triangle'
    transOsc.frequency.setValueAtTime(220, ctx.currentTime)
    const transFilter = ctx.createBiquadFilter()
    transFilter.type = 'bandpass'
    transFilter.frequency.setValueAtTime(520, ctx.currentTime)
    transFilter.Q.setValueAtTime(1.5, ctx.currentTime)
    const transGain = ctx.createGain()
    transGain.gain.setValueAtTime(0, ctx.currentTime)
    transOsc.connect(transFilter).connect(transGain).connect(destination)

    subOsc.start()
    mainOsc.start()
    mainOscDetuned.start()
    intakeSource.start()
    camLfo.start()
    boostOsc.start()
    transOsc.start()

    this.subOsc = subOsc
    this.mainOsc = mainOsc
    this.mainOscDetuned = mainOscDetuned
    this.subGain = subGain
    this.mainGain = mainGain
    this.camLfo = camLfo
    this.camLfoFilterGain = camLfoFilterGain
    this.camLfoAmpGain = camLfoAmpGain
    this.intakeFilter = intakeFilter
    this.intakeGain = intakeGain
    this.chestFilter = chestFilter
    this.barkFilter = barkFilter
    this.exhaustLpf = exhaustLpf
    this.engineOutGain = engineOutGain
    this.boostOsc = boostOsc
    this.boostGain = boostGain
    this.transOsc = transOsc
    this.transGain = transGain
  }

  private applyVehicleVoice(vehicleId: VehicleId): void {
    const ctx = this.ctx
    if (!ctx) return
    const spec = VEHICLE_SOUND_SPECS[vehicleId] ?? VEHICLE_SOUND_SPECS['pro-drift-coupe']
    const wave = this.getOrCreateWave(ctx, spec)
    const now = ctx.currentTime

    this.mainOsc?.setPeriodicWave(wave)
    this.mainOscDetuned?.setPeriodicWave(wave)
    this.chestFilter?.frequency.setTargetAtTime(spec.chestHz, now, 0.05)
    this.barkFilter?.frequency.setTargetAtTime(spec.barkHz, now, 0.05)
    this.subGain?.gain.setTargetAtTime(spec.subMix, now, 0.05)
    this.appliedVehicleId = vehicleId
  }

  private buildTireAndWindGraph(ctx: AudioContext, destination: AudioNode): void {
    const pink = this.pinkNoiseBuffer
    const brown = this.brownNoiseBuffer ?? pink
    if (!pink || !brown) return

    // Real tire scrub: asphalt rubber grit + muted dual tire chirp bands (not harsh whistle)
    const tireSource = ctx.createBufferSource()
    tireSource.buffer = pink
    tireSource.loop = true

    const tireFilterLow = ctx.createBiquadFilter()
    tireFilterLow.type = 'bandpass'
    tireFilterLow.frequency.setValueAtTime(340, ctx.currentTime)
    tireFilterLow.Q.setValueAtTime(1.4, ctx.currentTime)

    const tireFilterHigh = ctx.createBiquadFilter()
    tireFilterHigh.type = 'bandpass'
    tireFilterHigh.frequency.setValueAtTime(920, ctx.currentTime)
    tireFilterHigh.Q.setValueAtTime(4.2, ctx.currentTime)

    const tireLowGain = ctx.createGain()
    tireLowGain.gain.setValueAtTime(0.65, ctx.currentTime)
    const tireHighGain = ctx.createGain()
    tireHighGain.gain.setValueAtTime(0.42, ctx.currentTime)

    const tireGain = ctx.createGain()
    tireGain.gain.setValueAtTime(0, ctx.currentTime)

    tireSource.connect(tireFilterLow).connect(tireLowGain).connect(tireGain)
    tireSource.connect(tireFilterHigh).connect(tireHighGain).connect(tireGain)
    tireGain.connect(destination)

    // Smooth road roll + wind hum from warm brown noise
    const windSource = ctx.createBufferSource()
    windSource.buffer = brown
    windSource.loop = true

    const windFilter = ctx.createBiquadFilter()
    windFilter.type = 'lowpass'
    windFilter.frequency.setValueAtTime(150, ctx.currentTime)
    windFilter.Q.setValueAtTime(0.6, ctx.currentTime)

    const windGain = ctx.createGain()
    windGain.gain.setValueAtTime(0, ctx.currentTime)

    windSource.connect(windFilter).connect(windGain).connect(destination)

    // Nitro continuous pressurized turbine roar + deep exhaust torch rumble
    const nitroSource = ctx.createBufferSource()
    nitroSource.buffer = pink
    nitroSource.loop = true

    const nitroFilter = ctx.createBiquadFilter()
    nitroFilter.type = 'bandpass'
    nitroFilter.frequency.setValueAtTime(880, ctx.currentTime)
    nitroFilter.Q.setValueAtTime(0.95, ctx.currentTime)

    const nitroJetGain = ctx.createGain()
    nitroJetGain.gain.setValueAtTime(0, ctx.currentTime)
    nitroSource.connect(nitroFilter).connect(nitroJetGain).connect(destination)

    const nitroSubOsc = ctx.createOscillator()
    nitroSubOsc.type = 'triangle'
    nitroSubOsc.frequency.setValueAtTime(64, ctx.currentTime)
    const nitroSubGain = ctx.createGain()
    nitroSubGain.gain.setValueAtTime(0, ctx.currentTime)
    nitroSubOsc.connect(nitroSubGain).connect(destination)

    tireSource.start()
    windSource.start()
    nitroSource.start()
    nitroSubOsc.start()

    this.tireFilterLow = tireFilterLow
    this.tireFilterHigh = tireFilterHigh
    this.tireGain = tireGain
    this.windFilter = windFilter
    this.windGain = windGain
    this.nitroFilter = nitroFilter
    this.nitroJetGain = nitroJetGain
    this.nitroSubOsc = nitroSubOsc
    this.nitroSubGain = nitroSubGain
  }

  public setDrivingActive(active: boolean): void {
    if (!this.ctx || !this.activeGateGain) return
    this.running = active
    const now = this.ctx.currentTime
    this.activeGateGain.gain.setTargetAtTime(active ? 1 : 0, now, active ? 0.09 : 0.1)
    if (!active && this.tireGain && this.windGain && this.boostGain && this.transGain) {
      this.tireGain.gain.setTargetAtTime(0, now, 0.06)
      this.windGain.gain.setTargetAtTime(0, now, 0.06)
      this.boostGain.gain.setTargetAtTime(0, now, 0.06)
      this.transGain.gain.setTargetAtTime(0, now, 0.06)
      this.nitroJetGain?.gain.setTargetAtTime(0, now, 0.03)
      this.nitroSubGain?.gain.setTargetAtTime(0, now, 0.03)
    }
  }

  public updateFrame(input: AudioFrameInput): void {
    if (!this.ctx || !this.activeGateGain) return
    if (this.ctx.state !== 'running') return

    const now = this.ctx.currentTime
    if (!input.active) {
      if (this.running) this.setDrivingActive(false)
      return
    }
    if (!this.running) {
      this.setDrivingActive(true)
    }

    if (this.appliedVehicleId !== input.vehicleId) {
      this.applyVehicleVoice(input.vehicleId)
    }

    const spec = VEHICLE_SOUND_SPECS[input.vehicleId] ?? VEHICLE_SOUND_SPECS['pro-drift-coupe']
    const rpmNorm = Math.max(0, Math.min(1, (input.rpm - 0.8) / 7.2))
    const speedNorm = Math.max(0, Math.min(1, input.speedKmh / 220))
    const throttleAbs = Math.max(0, Math.abs(input.throttle))
    const isGas = input.throttle > 0.1

    // Gear upshift torque cut + shift thump, and downshift rev-match blip
    const prevGearNum = this.lastGear === 'R' ? 0 : Number(this.lastGear) || 1
    const curGearNum = input.gear === 'R' ? 0 : Number(input.gear) || 1
    if (curGearNum > prevGearNum && prevGearNum >= 1 && isGas) {
      this.shiftCutUntil = now + 0.085
      this.playShiftThump(spec.chestHz)
      if (spec.forcedInduction === 'turbo') {
        this.playTurboFlutter(0.75)
      }
    } else if (curGearNum < prevGearNum && curGearNum >= 1 && input.speedKmh > 18) {
      this.downshiftBlipUntil = now + 0.12
    }
    // Overrun exhaust burble & wastegate chirp on throttle snap-off
    if (this.prevThrottle > 0.55 && input.throttle <= 0.05 && input.rpm > 4.2 && now - this.lastPopTime > 0.42) {
      this.lastPopTime = now
      this.playExhaustPop(spec.chestHz)
      if (spec.forcedInduction === 'turbo') {
        this.playTurboFlutter(0.55)
      }
    }
    this.lastGear = input.gear
    this.prevThrottle = input.throttle

    const inDownshiftBlip = now < this.downshiftBlipUntil
    const effectiveRpmNorm = inDownshiftBlip ? Math.min(1, rpmNorm + 0.14) : rpmNorm

    // Gear-wise tonal weight: lower gears sound tight & snappy; tall gears (4-6) carry deep highway load
    const gearRatioIdx = Math.max(0, Math.min(5, curGearNum - 1))
    const gearPitchFactor = curGearNum === 0 ? 1.04 : 1 - gearRatioIdx * 0.032

    // Blend nitro engine opening + continuous afterburner jet stream (stops immediately when nitro ends)
    const isLobbyMode = input.cameraMode === 'lobby'
    const nitroBlend =
      !isLobbyMode && input.nitroActive ? Math.max(0.65, Math.min(1.5, input.nitroStrength ?? 1)) : 0
    const nitroBoostFactor = nitroBlend > 0 ? 1 + nitroBlend * 0.22 : 1

    // Cylinder firing frequency scaled smoothly per car architecture & active gear
    const fundHz =
      (spec.baseHz + Math.pow(effectiveRpmNorm, 0.92) * (spec.maxHz - spec.baseHz)) *
      gearPitchFactor *
      (1 + nitroBlend * 0.05)
    if (this.subOsc && this.mainOsc && this.mainOscDetuned) {
      this.subOsc.frequency.setTargetAtTime(fundHz * spec.subRatio, now, 0.025)
      this.mainOsc.frequency.setTargetAtTime(fundHz, now, 0.025)
      this.mainOscDetuned.frequency.setTargetAtTime(fundHz * 1.007, now, 0.025)
    }

    // Idle cam lope fades smoothly as speed and revs build
    if (this.camLfo && this.camLfoFilterGain && this.camLfoAmpGain) {
      const idleFactor = Math.max(0, 1 - effectiveRpmNorm * 2.4)
      this.camLfo.frequency.setTargetAtTime(4.6 + effectiveRpmNorm * 7.5, now, 0.08)
      this.camLfoFilterGain.gain.setTargetAtTime(spec.camLope * idleFactor * 36, now, 0.06)
      this.camLfoAmpGain.gain.setTargetAtTime(spec.camLope * idleFactor * 0.014, now, 0.06)
    }

    // Exhaust body chest resonance deepens progressively in higher gears & higher road speeds
    if (this.chestFilter && this.barkFilter) {
      this.chestFilter.gain.setTargetAtTime(3.2 + speedNorm * 4.2 + (gearRatioIdx / 5) * 2.2, now, 0.08)
      this.barkFilter.gain.setTargetAtTime(1.8 + effectiveRpmNorm * 3.0 + throttleAbs * 1.6, now, 0.06)
    }

    // Mechanical intake air roar: whisper-quiet at standstill, opens strongly with speed & gas
    if (this.intakeFilter && this.intakeGain) {
      this.intakeFilter.frequency.setTargetAtTime(
        spec.chestHz * 1.3 + effectiveRpmNorm * 420 + speedNorm * 140,
        now,
        0.04,
      )
      const intakeLevel =
        spec.intakeWeight * (0.04 + speedNorm * 0.36 + effectiveRpmNorm * 0.35 + throttleAbs * 0.38)
      this.intakeGain.gain.setTargetAtTime(intakeLevel, now, 0.035)
    }

    // Quiet low starting idle -> continuous dynamic expansion as speed & gear RPM climb
    const cockpitMuffle = isLobbyMode ? 0.88 : input.cameraMode === 'cockpit' ? 0.72 : 1
    const baseOpen = spec.lpfIdleHz * 0.74
    const targetLpf =
      (baseOpen +
        (spec.lpfRedlineHz - baseOpen) *
          (0.14 * speedNorm + 0.42 * effectiveRpmNorm + 0.44 * effectiveRpmNorm * throttleAbs)) *
      cockpitMuffle
    const inShiftCut = now < this.shiftCutUntil
    const idleGainFloor = 0.048
    const speedAndRevBuild = speedNorm * 0.14 + Math.pow(effectiveRpmNorm, 1.15) * 0.12 + throttleAbs * 0.08
    const lobbyScale = isLobbyMode ? 0.74 : 1
    const targetGain =
      spec.gainTrim *
      lobbyScale *
      nitroBoostFactor *
      (inShiftCut ? Math.max(0.055, speedAndRevBuild * 0.38) : idleGainFloor + speedAndRevBuild)

    if (this.exhaustLpf && this.engineOutGain && this.mainGain) {
      this.exhaustLpf.frequency.setTargetAtTime(targetLpf * nitroBoostFactor, now, 0.035)
      this.mainGain.gain.setTargetAtTime(0.32 + effectiveRpmNorm * 0.22 + speedNorm * 0.1, now, 0.04)
      this.engineOutGain.gain.setTargetAtTime(targetGain, now, 0.03)
    }

    if (this.nitroFilter && this.nitroJetGain && this.nitroSubOsc && this.nitroSubGain) {
      if (nitroBlend > 0) {
        const cabinTrim = input.cameraMode === 'cockpit' ? 0.72 : 1
        this.nitroFilter.frequency.setTargetAtTime(760 + nitroBlend * 480 + speedNorm * 280, now, 0.03)
        this.nitroJetGain.gain.setTargetAtTime(0.26 * nitroBlend * cabinTrim, now, 0.025)
        this.nitroSubOsc.frequency.setTargetAtTime(58 + nitroBlend * 22 + speedNorm * 14, now, 0.03)
        this.nitroSubGain.gain.setTargetAtTime(0.075 * nitroBlend * cabinTrim, now, 0.025)
      } else {
        // Immediate clean shutoff when nitro releases or expires
        this.nitroJetGain.gain.setTargetAtTime(0, now, 0.018)
        this.nitroSubGain.gain.setTargetAtTime(0, now, 0.018)
      }
    }

    // Speed & gear transmission sound (classic reverse whine in R + light gearbox mesh in forward gears)
    if (this.transOsc && this.transGain) {
      const cabinScale = isLobbyMode ? 0.55 : input.cameraMode === 'cockpit' ? 0.85 : 0.65
      if (input.gear === 'R' && input.speedKmh > 1) {
        this.transOsc.frequency.setTargetAtTime(260 + (input.speedKmh / 62) * 520, now, 0.03)
        this.transGain.gain.setTargetAtTime(Math.min(0.05, (input.speedKmh / 45) * 0.045) * cabinScale, now, 0.04)
      } else if (input.speedKmh > 5) {
        const gearMeshFreq = 160 + speedNorm * 340 + (5 - gearRatioIdx) * 18
        this.transOsc.frequency.setTargetAtTime(gearMeshFreq, now, 0.04)
        this.transGain.gain.setTargetAtTime((0.008 + speedNorm * 0.018) * cabinScale, now, 0.05)
      } else {
        this.transGain.gain.setTargetAtTime(0, now, 0.05)
      }
    }

    // Forced induction (distinct per car!)
    if (this.boostOsc && this.boostGain) {
      const cabinScale = isLobbyMode ? 0.65 : input.cameraMode === 'cockpit' ? 0.55 : 1
      if (spec.forcedInduction === 'turbo' && isGas && effectiveRpmNorm > 0.34) {
        const boost = (effectiveRpmNorm - 0.34) / 0.66
        this.boostOsc.frequency.setTargetAtTime(1650 + boost * 1950, now, 0.05)
        this.boostGain.gain.setTargetAtTime(boost * 0.038 * cabinScale, now, 0.05)
      } else if (spec.forcedInduction === 'supercharger' && effectiveRpmNorm > 0.14) {
        // Supercharger whine rises linearly across all gears with throttle boost
        const sc = (effectiveRpmNorm - 0.14) / 0.86
        this.boostOsc.frequency.setTargetAtTime(760 + sc * 1850, now, 0.04)
        this.boostGain.gain.setTargetAtTime((0.012 + sc * 0.032) * (0.5 + throttleAbs * 0.5) * cabinScale, now, 0.04)
      } else {
        this.boostGain.gain.setTargetAtTime(0, now, 0.06)
      }
    }

    // Subtle rubber tire scrub (no shrill high-Q siren)
    const hardBrakeSlip = !input.isAirborne && input.throttle < -0.5 && input.speedKmh > 52 ? 0.28 : 0
    const squealLevel = input.isAirborne ? 0 : Math.min(1, Math.max(input.driftIntensity, hardBrakeSlip))
    if (this.tireFilterLow && this.tireFilterHigh && this.tireGain) {
      const mod = 1 + Math.sin(now * 19) * 0.025 + Math.min(0.2, input.speedKmh / 260)
      this.tireFilterLow.frequency.setTargetAtTime(330 * mod, now, 0.04)
      this.tireFilterHigh.frequency.setTargetAtTime(860 * mod, now, 0.04)
      const tireVol = (squealLevel > 0.06 ? Math.pow(squealLevel, 1.2) * 0.26 : 0) * lobbyScale
      this.tireGain.gain.setTargetAtTime(tireVol, now, 0.04)
    }

    // Asphalt roll + subtle wind rush
    if (this.windFilter && this.windGain) {
      const windSpeedNorm = Math.max(0, Math.min(1, input.speedKmh / 215))
      const airBoost = input.isAirborne ? 1.28 : 1
      this.windFilter.frequency.setTargetAtTime((120 + windSpeedNorm * 420) * airBoost, now, 0.06)
      this.windGain.gain.setTargetAtTime(Math.pow(windSpeedNorm, 1.45) * 0.22 * lobbyScale, now, 0.07)
    }
  }

  private playShiftThump(chestHz: number): void {
    const ctx = this.ctx
    const gate = this.activeGateGain
    const buf = this.brownNoiseBuffer ?? this.pinkNoiseBuffer
    if (!ctx || !gate || this.muted || !buf) return
    const now = ctx.currentTime

    const src = ctx.createBufferSource()
    src.buffer = buf
    const lp = ctx.createBiquadFilter()
    lp.type = 'lowpass'
    lp.frequency.setValueAtTime(Math.max(180, chestHz * 1.9), now)
    lp.frequency.exponentialRampToValueAtTime(75, now + 0.08)

    const g = ctx.createGain()
    g.gain.setValueAtTime(0.14, now)
    g.gain.exponentialRampToValueAtTime(0.001, now + 0.085)

    src.connect(lp).connect(g).connect(gate)
    src.start(now)
    src.stop(now + 0.095)
  }

  private playTurboFlutter(strength: number): void {
    const ctx = this.ctx
    const gate = this.activeGateGain
    const buf = this.pinkNoiseBuffer
    if (!ctx || !gate || this.muted || !buf) return
    const now = ctx.currentTime

    for (let i = 0; i < 3; i++) {
      const t0 = now + i * 0.05
      const src = ctx.createBufferSource()
      src.buffer = buf
      const bp = ctx.createBiquadFilter()
      bp.type = 'bandpass'
      bp.frequency.setValueAtTime(2450 - i * 340, t0)
      bp.Q.setValueAtTime(4.2, t0)
      const g = ctx.createGain()
      const amp = 0.09 * strength * Math.pow(0.62, i)
      g.gain.setValueAtTime(0.0001, t0)
      g.gain.exponentialRampToValueAtTime(amp, t0 + 0.012)
      g.gain.exponentialRampToValueAtTime(0.0001, t0 + 0.048)
      src.connect(bp).connect(g).connect(gate)
      src.start(t0)
      src.stop(t0 + 0.055)
    }
  }

  private playExhaustPop(chestHz: number): void {
    const ctx = this.ctx
    const gate = this.activeGateGain
    const buf = this.brownNoiseBuffer ?? this.pinkNoiseBuffer
    if (!ctx || !gate || this.muted || !buf) return
    const now = ctx.currentTime

    const src = ctx.createBufferSource()
    src.buffer = buf
    const lp = ctx.createBiquadFilter()
    lp.type = 'lowpass'
    lp.frequency.setValueAtTime(Math.max(260, chestHz * 2.8), now)
    lp.frequency.exponentialRampToValueAtTime(85, now + 0.1)

    const g = ctx.createGain()
    g.gain.setValueAtTime(0.18, now)
    g.gain.exponentialRampToValueAtTime(0.001, now + 0.1)

    src.connect(lp).connect(g).connect(gate)
    src.start(now)
    src.stop(now + 0.11)
  }

  public playCountdownPip(isGo: boolean): void {
    const ctx = this.unlock()
    if (!ctx || !this.masterGain || this.muted) return
    const now = ctx.currentTime

    if (!isGo) {
      const osc = ctx.createOscillator()
      osc.type = 'sine'
      osc.frequency.setValueAtTime(440, now)
      const g = ctx.createGain()
      g.gain.setValueAtTime(0.24, now)
      g.gain.exponentialRampToValueAtTime(0.001, now + 0.16)
      osc.connect(g).connect(this.masterGain)
      osc.start(now)
      osc.stop(now + 0.18)
    } else {
      for (const freq of [587.33, 880]) {
        const osc = ctx.createOscillator()
        osc.type = 'sine'
        osc.frequency.setValueAtTime(freq, now)
        const g = ctx.createGain()
        g.gain.setValueAtTime(0.2, now)
        g.gain.exponentialRampToValueAtTime(0.001, now + 0.36)
        osc.connect(g).connect(this.masterGain)
        osc.start(now)
        osc.stop(now + 0.4)
      }
    }
  }

  public playCrash(speedMs: number, kind: 'car' | 'barrier' = 'car'): void {
    const ctx = this.ctx
    const gate = this.activeGateGain
    if (!ctx || !gate || this.muted) return
    const now = ctx.currentTime
    if (now - this.lastCrashAudioTime < 0.15) return
    this.lastCrashAudioTime = now

    const intensity = Math.max(0.2, Math.min(1, speedMs / 36))

    const subOsc = ctx.createOscillator()
    subOsc.type = 'sine'
    subOsc.frequency.setValueAtTime(kind === 'car' ? 102 : 84, now)
    subOsc.frequency.exponentialRampToValueAtTime(30, now + 0.2)
    const subGain = ctx.createGain()
    subGain.gain.setValueAtTime(0.45 * intensity, now)
    subGain.gain.exponentialRampToValueAtTime(0.001, now + 0.22)
    subOsc.connect(subGain).connect(gate)
    subOsc.start(now)
    subOsc.stop(now + 0.24)

    const crunchBuf = this.pinkNoiseBuffer
    if (crunchBuf) {
      const src = ctx.createBufferSource()
      src.buffer = crunchBuf
      const lp = ctx.createBiquadFilter()
      lp.type = 'lowpass'
      lp.frequency.setValueAtTime(kind === 'car' ? 880 : 680, now)
      lp.frequency.exponentialRampToValueAtTime(160, now + 0.22)
      const nGain = ctx.createGain()
      nGain.gain.setValueAtTime(0.38 * intensity, now)
      nGain.gain.exponentialRampToValueAtTime(0.001, now + 0.24)
      src.connect(lp).connect(nGain).connect(gate)
      src.start(now)
      src.stop(now + 0.26)
    }
  }

  public playExplosion(): void {
    const ctx = this.ctx
    const gate = this.activeGateGain
    if (!ctx || !gate || this.muted) return
    const now = ctx.currentTime

    // Deep sub-bass boom
    const subOsc = ctx.createOscillator()
    subOsc.type = 'triangle'
    subOsc.frequency.setValueAtTime(98, now)
    subOsc.frequency.exponentialRampToValueAtTime(22, now + 0.95)
    const subGain = ctx.createGain()
    subGain.gain.setValueAtTime(0.75, now)
    subGain.gain.exponentialRampToValueAtTime(0.001, now + 1.0)
    subOsc.connect(subGain).connect(gate)
    subOsc.start(now)
    subOsc.stop(now + 1.05)

    // Wide fireball roar
    const noiseBuf = this.pinkNoiseBuffer
    if (noiseBuf) {
      const roar = ctx.createBufferSource()
      roar.buffer = noiseBuf
      const lp = ctx.createBiquadFilter()
      lp.type = 'lowpass'
      lp.frequency.setValueAtTime(1650, now)
      lp.frequency.exponentialRampToValueAtTime(95, now + 1.15)
      const roarGain = ctx.createGain()
      roarGain.gain.setValueAtTime(0.7, now)
      roarGain.gain.exponentialRampToValueAtTime(0.001, now + 1.2)
      roar.connect(lp).connect(roarGain).connect(gate)
      roar.start(now)
      roar.stop(now + 1.25)

      // Secondary debris crackle
      const crackle = ctx.createBufferSource()
      crackle.buffer = noiseBuf
      const bp = ctx.createBiquadFilter()
      bp.type = 'bandpass'
      bp.frequency.setValueAtTime(1250, now + 0.08)
      bp.Q.setValueAtTime(1.4, now + 0.08)
      const crackleGain = ctx.createGain()
      crackleGain.gain.setValueAtTime(0.32, now + 0.08)
      crackleGain.gain.exponentialRampToValueAtTime(0.001, now + 0.72)
      crackle.connect(bp).connect(crackleGain).connect(gate)
      crackle.start(now + 0.08)
      crackle.stop(now + 0.75)
    }
  }

  public playGlassCrack(shattered = false): void {
    const ctx = this.ctx
    const gate = this.activeGateGain
    if (!ctx || !gate || this.muted || !this.pinkNoiseBuffer) return
    const now = ctx.currentTime

    const shards = shattered ? 4 : 2
    for (let i = 0; i < shards; i++) {
      const t0 = now + i * 0.028
      const src = ctx.createBufferSource()
      src.buffer = this.pinkNoiseBuffer
      const bp = ctx.createBiquadFilter()
      bp.type = 'bandpass'
      bp.frequency.setValueAtTime(2200 + i * 480, t0)
      bp.Q.setValueAtTime(2.5, t0)
      const g = ctx.createGain()
      g.gain.setValueAtTime(0.16, t0)
      g.gain.exponentialRampToValueAtTime(0.001, t0 + 0.12)
      src.connect(bp).connect(g).connect(gate)
      src.start(t0)
      src.stop(t0 + 0.14)
    }
  }

  public playPoleSmash(kind: StreetPoleKind, speedMs: number): void {
    const ctx = this.ctx
    const gate = this.activeGateGain
    if (!ctx || !gate || this.muted) return
    const now = ctx.currentTime
    const intensity = Math.max(0.25, Math.min(1, speedMs / 34))

    this.playCrash(speedMs * 0.85, 'barrier')

    const ringFreq = kind === 'signal' ? 235 : kind === 'lamp' ? 295 : 370
    for (const mult of [1, 1.58]) {
      const osc = ctx.createOscillator()
      osc.type = 'sine'
      osc.frequency.setValueAtTime(ringFreq * mult, now)
      const g = ctx.createGain()
      g.gain.setValueAtTime(0.14 * intensity, now)
      g.gain.exponentialRampToValueAtTime(0.001, now + 0.3)
      osc.connect(g).connect(gate)
      osc.start(now)
      osc.stop(now + 0.32)
    }
  }

  public playLanding(airTimeSec: number): void {
    const ctx = this.ctx
    const gate = this.activeGateGain
    if (!ctx || !gate || this.muted) return
    const now = ctx.currentTime
    const strength = Math.max(0.3, Math.min(1, airTimeSec / 1.1))

    const osc = ctx.createOscillator()
    osc.type = 'sine'
    osc.frequency.setValueAtTime(84, now)
    osc.frequency.exponentialRampToValueAtTime(30, now + 0.16)
    const g = ctx.createGain()
    g.gain.setValueAtTime(0.34 * strength, now)
    g.gain.exponentialRampToValueAtTime(0.001, now + 0.18)
    osc.connect(g).connect(gate)
    osc.start(now)
    osc.stop(now + 0.2)
  }

  public playPassWhoosh(): void {
    const ctx = this.ctx
    const gate = this.activeGateGain
    const buf = this.brownNoiseBuffer ?? this.pinkNoiseBuffer
    if (!ctx || !gate || this.muted || !buf) return
    const now = ctx.currentTime

    const src = ctx.createBufferSource()
    src.buffer = buf
    const bp = ctx.createBiquadFilter()
    bp.type = 'bandpass'
    bp.frequency.setValueAtTime(680, now)
    bp.frequency.exponentialRampToValueAtTime(190, now + 0.22)
    bp.Q.setValueAtTime(1.2, now)
    const g = ctx.createGain()
    g.gain.setValueAtTime(0.001, now)
    g.gain.linearRampToValueAtTime(0.22, now + 0.04)
    g.gain.exponentialRampToValueAtTime(0.001, now + 0.24)
    src.connect(bp).connect(g).connect(gate)
    src.start(now)
    src.stop(now + 0.25)
  }

  public playCarHorn(options?: {
    reason?: 'crash' | 'pass'
    pan?: number
    slotSeed?: number
  }): void {
    const ctx = this.ctx
    const gate = this.activeGateGain
    if (!ctx || !gate || this.muted || ctx.state !== 'running') return

    const reason = options?.reason ?? 'crash'
    const now = ctx.currentTime
    if (reason === 'crash') {
      if (now - this.lastCrashHornTime < 0.75) return
      this.lastCrashHornTime = now
    } else {
      if (now - this.lastPassHornTime < 0.95) return
      this.lastPassHornTime = now
    }

    const availableIndices: Array<0 | 1> = []
    if (this.hornBuffers[0]) availableIndices.push(0)
    if (this.hornBuffers[1]) availableIndices.push(1)
    if (availableIndices.length === 0) return

    const chosenIdx: 0 | 1 =
      availableIndices.length === 2
        ? options?.slotSeed !== undefined
          ? (Math.abs(options.slotSeed) % 2 as 0 | 1)
          : ((this.hornAlternate++ % 2) as 0 | 1)
        : availableIndices[0]

    const buffer = this.hornBuffers[chosenIdx]
    if (!buffer) return

    const src = ctx.createBufferSource()
    src.buffer = buffer
    // Subtle natural pitch offset across different traffic/bot cars
    const rateJitter = 0.95 + ((options?.slotSeed ?? this.hornAlternate) % 5) * 0.03
    src.playbackRate.setValueAtTime(rateJitter, now)

    // Normalize both MP3 peaks cleanly and skip leading silence in car-horn-1.mp3 (1.28s)
    let offsetSec = 0
    let playDurSec = 0.6
    let peakGain = 0.22
    if (chosenIdx === 0) {
      offsetSec = reason === 'crash' ? 1.28 : 1.66
      playDurSec = reason === 'crash' ? 1.32 : 0.72
      peakGain = reason === 'crash' ? 0.56 : 0.42
    } else {
      offsetSec = 0.0
      playDurSec = 0.58
      peakGain = reason === 'crash' ? 0.22 : 0.16
    }

    const maxSafeDur = Math.max(0.15, (buffer.duration - offsetSec) / rateJitter)
    const dur = Math.min(playDurSec, maxSafeDur)

    const env = ctx.createGain()
    env.gain.setValueAtTime(0.001, now)
    env.gain.linearRampToValueAtTime(peakGain, now + 0.015)
    env.gain.setValueAtTime(peakGain, now + Math.max(0.02, dur - 0.09))
    env.gain.exponentialRampToValueAtTime(0.001, now + dur)

    const panVal = Math.max(-0.85, Math.min(0.85, options?.pan ?? 0))
    if (typeof ctx.createStereoPanner === 'function') {
      const panner = ctx.createStereoPanner()
      panner.pan.setValueAtTime(panVal, now)
      src.connect(env).connect(panner).connect(gate)
    } else {
      src.connect(env).connect(gate)
    }

    src.start(now, offsetSec, dur + 0.02)
  }

  public playLapChime(isVictory = false): void {
    const ctx = this.ctx
    if (!ctx || !this.masterGain || this.muted) return
    const now = ctx.currentTime
    const notes = isVictory ? [523.25, 659.25, 783.99, 1046.5] : [587.33, 880]

    notes.forEach((freq, idx) => {
      const t0 = now + idx * 0.09
      const osc = ctx.createOscillator()
      osc.type = 'sine'
      osc.frequency.setValueAtTime(freq, t0)
      const g = ctx.createGain()
      g.gain.setValueAtTime(0.16, t0)
      g.gain.exponentialRampToValueAtTime(0.001, t0 + 0.26)
      osc.connect(g).connect(this.masterGain!)
      osc.start(t0)
      osc.stop(t0 + 0.28)
    })
  }

  private playClickBuffer(ctx: AudioContext, master: GainNode, buf: AudioBuffer, rate = 1): void {
    const now = ctx.currentTime
    const src = ctx.createBufferSource()
    src.buffer = buf
    src.playbackRate.setValueAtTime(rate, now)

    const g = ctx.createGain()
    g.gain.setValueAtTime(0.36, now)
    src.connect(g).connect(master)
    src.start(now, 0)
  }

  public playUiClick(playbackRate = 1): void {
    const ctx = this.unlock()
    if (!ctx || !this.masterGain || this.muted) return
    const master = this.masterGain

    if (this.uiClickBuffer) {
      this.playClickBuffer(ctx, master, this.uiClickBuffer, playbackRate)
      return
    }

    if (this.uiClickDecodePromise) {
      void this.uiClickDecodePromise.then((decoded) => {
        if (decoded && !this.muted && this.ctx && this.masterGain) {
          this.playClickBuffer(this.ctx, this.masterGain, decoded, playbackRate)
        }
      })
    }
  }

  public playUiConfirm(): void {
    this.playUiClick(1.06)
  }

  public playUiLocked(): void {
    const ctx = this.unlock()
    if (!ctx || !this.masterGain || this.muted) return
    const now = ctx.currentTime

    const osc = ctx.createOscillator()
    osc.type = 'sine'
    osc.frequency.setValueAtTime(145, now)
    osc.frequency.exponentialRampToValueAtTime(88, now + 0.12)
    const g = ctx.createGain()
    g.gain.setValueAtTime(0.16, now)
    g.gain.exponentialRampToValueAtTime(0.001, now + 0.13)
    osc.connect(g).connect(this.masterGain)
    osc.start(now)
    osc.stop(now + 0.14)
  }

  public playStartIgnition(): void {
    const ctx = this.unlock()
    if (!ctx || !this.masterGain || this.muted) return
    const now = ctx.currentTime

    const osc = ctx.createOscillator()
    osc.type = 'triangle'
    osc.frequency.setValueAtTime(76, now)
    osc.frequency.exponentialRampToValueAtTime(185, now + 0.24)
    const g = ctx.createGain()
    g.gain.setValueAtTime(0.001, now)
    g.gain.linearRampToValueAtTime(0.22, now + 0.05)
    g.gain.exponentialRampToValueAtTime(0.001, now + 0.34)
    osc.connect(g).connect(this.masterGain)
    osc.start(now)
    osc.stop(now + 0.36)
  }

  public playNitroActivate(fromPad = false): void {
    const ctx = this.ctx
    const gate = this.activeGateGain
    if (!ctx || !gate || this.muted || ctx.state !== 'running') return
    const now = ctx.currentTime

    // Pressurized N2O ignition thump
    const sub = ctx.createOscillator()
    sub.type = 'sine'
    sub.frequency.setValueAtTime(fromPad ? 165 : 138, now)
    sub.frequency.exponentialRampToValueAtTime(52, now + 0.18)
    const subGain = ctx.createGain()
    subGain.gain.setValueAtTime(0.28, now)
    subGain.gain.exponentialRampToValueAtTime(0.001, now + 0.2)
    sub.connect(subGain).connect(gate)
    sub.start(now)
    sub.stop(now + 0.22)

    // Crisp pressurized release whoosh
    if (this.pinkNoiseBuffer) {
      const src = ctx.createBufferSource()
      src.buffer = this.pinkNoiseBuffer
      const bp = ctx.createBiquadFilter()
      bp.type = 'bandpass'
      bp.frequency.setValueAtTime(fromPad ? 1850 : 1450, now)
      bp.frequency.exponentialRampToValueAtTime(640, now + 0.24)
      bp.Q.setValueAtTime(1.4, now)
      const g = ctx.createGain()
      g.gain.setValueAtTime(0.001, now)
      g.gain.linearRampToValueAtTime(0.32, now + 0.02)
      g.gain.exponentialRampToValueAtTime(0.001, now + 0.25)
      src.connect(bp).connect(g).connect(gate)
      src.start(now)
      src.stop(now + 0.26)
    }
  }
}

export const racingAudio = new RacingAudioEngine()
