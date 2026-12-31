import type { VehicleId } from '../data/vehicles'
import type { StreetPoleKind } from '../components/InteractiveProps'
import { ENGINE_RECORDINGS } from '../data/engineRecordings'
import { EngineVoice } from './engineVoice'

/** Sounds with several takes play a different one each time */
const SAMPLE_URLS = {
  tireSqueal: ['/assets/audio/tire-squeal-loop.wav?v=2'],
  crashLight: takes('crash-light', 3),
  crashMedium: takes('crash-medium', 3),
  crashHeavy: takes('crash-heavy', 3),
  scrape: takes('scrape', 2),
  poleHit: takes('pole-hit', 2),
  glassCrack: ['/assets/audio/glass-crack.wav'],
  glassShatter: ['/assets/audio/glass-shatter.wav'],
  starter: ['/assets/audio/starter-crank.wav'],
  gearShift: ['/assets/audio/gear-shift.wav'],
}
type SampleName = keyof typeof SAMPLE_URLS

function takes(name: string, count: number): string[] {
  return Array.from({ length: count }, (_, i) => `/assets/audio/${name}-${i + 1}.wav`)
}

/** Closing speeds (m/s) from which a hit bends bodywork, and from which it is a full wreck */
const MEDIUM_CRASH_MS = 7
const HEAVY_CRASH_MS = 17

/** Gauge reading (x1000 rpm) at idle and at redline */
const GAUGE_IDLE = 0.95
const GAUGE_REDLINE = 7.85

const STORAGE_MUTED_KEY = 'zig-race-muted'
// Comfortable, low-loudness master output so quiet idle starts soft and speed builds cleanly
const MASTER_VOLUME = 0.22

export interface AudioVolumes {
  master: number
  music: number
  effects: number
}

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
 * Racing soundscape: a recorded engine per car, recorded tire squeal, crashes and gear clunks,
 * plus wind, nitro, horns and menu music.
 */
class RacingAudioEngine {
  private ctx: AudioContext | null = null
  private masterGain: GainNode | null = null
  // Everything but the menu music runs through effects; the two have their own sliders
  private effectsGain: GainNode | null = null
  private musicLevelGain: GainNode | null = null
  private volumes: AudioVolumes = { master: 1, music: 1, effects: 1 }
  private activeGateGain: GainNode | null = null

  private engine: EngineVoice | null = null
  private engineLoad = 0
  private samples: Partial<Record<SampleName, AudioBuffer[]>> = {}
  private lastTake: Partial<Record<SampleName, AudioBuffer>> = {}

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
  private squealSources: AudioBufferSourceNode[] = []
  private squealFilter: BiquadFilterNode | null = null
  private squealGain: GainNode | null = null
  private scrubFilter: BiquadFilterNode | null = null
  private scrubGain: GainNode | null = null
  private windFilter: BiquadFilterNode | null = null
  private windGain: GainNode | null = null

  // Nitrous continuous jet rush + low afterburner rumble
  private nitroFilter: BiquadFilterNode | null = null
  private nitroJetGain: GainNode | null = null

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
  private lastFrameTime = 0
  private shiftCutUntil = 0
  private downshiftBlipUntil = 0
  private lastCrashAudioTime = 0
  private crashDuckUntil = 0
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
      this.masterGain.gain.setTargetAtTime(this.masterLevel(), this.ctx.currentTime, 0.05)
    }
  }

  /** Player's sliders, each 0..1 of the designed loudness */
  public setVolumes(next: AudioVolumes): void {
    this.volumes = { ...next }
    if (!this.ctx) return
    const now = this.ctx.currentTime
    this.masterGain?.gain.setTargetAtTime(this.masterLevel(), now, 0.05)
    this.effectsGain?.gain.setTargetAtTime(next.effects, now, 0.05)
    this.musicLevelGain?.gain.setTargetAtTime(next.music, now, 0.05)
  }

  private masterLevel(): number {
    return this.muted ? 0 : MASTER_VOLUME * this.volumes.master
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
      master.gain.setValueAtTime(this.masterLevel(), ctx.currentTime)

      const effects = ctx.createGain()
      effects.gain.setValueAtTime(this.volumes.effects, ctx.currentTime)

      const gate = ctx.createGain()
      gate.gain.setValueAtTime(0, ctx.currentTime)

      compressor.connect(effects)
      effects.connect(master)
      master.connect(ctx.destination)
      gate.connect(compressor)

      this.masterGain = master
      this.effectsGain = effects
      this.activeGateGain = gate

      this.pinkNoiseBuffer = this.createPinkNoiseBuffer(ctx, 2.5)
      this.brownNoiseBuffer = this.createBrownNoiseBuffer(ctx, 2.5)
      this.engine = new EngineVoice(ctx, gate)
      this.buildTireAndWindGraph(ctx, gate)
      this.buildLobbyAmbienceGraph(ctx, master)
      this.preloadHornBuffers(ctx)
      this.preloadSamples(ctx)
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
    const musicLevel = ctx.createGain()
    musicLevel.gain.setValueAtTime(this.volumes.music, ctx.currentTime)
    musicBus.connect(musicLevel).connect(destination)
    this.lobbyMusicGain = musicBus
    this.musicLevelGain = musicLevel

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

  private preloadSamples(ctx: AudioContext): void {
    for (const name of Object.keys(SAMPLE_URLS) as SampleName[]) {
      for (const url of SAMPLE_URLS[name]) {
        void fetch(url)
          .then((res) => (res.ok ? res.arrayBuffer() : null))
          .then((data) => (data ? ctx.decodeAudioData(data) : null))
          .then((decoded) => {
            if (!decoded) return
            ;(this.samples[name] ??= []).push(decoded)
            if (name === 'tireSqueal') this.startTireSqueal(ctx, decoded)
          })
          .catch(() => {
            // A missing recording only silences that one take
          })
      }
    }
  }

  /** Two copies at different points of the recording, so front and rear tires never sing in unison */
  private startTireSqueal(ctx: AudioContext, buffer: AudioBuffer): void {
    const { squealFilter } = this
    if (!squealFilter) return
    this.squealSources = [1, 0.6].map((level, i) => {
      const source = ctx.createBufferSource()
      source.buffer = buffer
      source.loop = true
      const gain = ctx.createGain()
      gain.gain.value = level
      source.connect(gain).connect(squealFilter)
      source.start(0, (buffer.duration * i) / 2)
      return source
    })
  }

  private playSample(
    name: SampleName,
    destination: AudioNode,
    options: { gain: number; rate?: number },
  ): boolean {
    const ctx = this.ctx
    const all = this.samples[name]
    if (!ctx || !all?.length) return false
    const fresh = all.length > 1 ? all.filter((take) => take !== this.lastTake[name]) : all
    const buffer = fresh[Math.floor(Math.random() * fresh.length)]
    this.lastTake[name] = buffer
    const at = ctx.currentTime
    const source = ctx.createBufferSource()
    source.buffer = buffer
    source.playbackRate.setValueAtTime(options.rate ?? 1, at)
    const gain = ctx.createGain()
    gain.gain.setValueAtTime(options.gain, at)
    source.connect(gain).connect(destination)
    source.start(at)
    return true
  }

  private buildTireAndWindGraph(ctx: AudioContext, destination: AudioNode): void {
    const pink = this.pinkNoiseBuffer
    const brown = this.brownNoiseBuffer ?? pink
    if (!pink || !brown) return

    // Rubber scrubbing across asphalt: heard first, before the tires start to squeal
    const scrubSource = ctx.createBufferSource()
    scrubSource.buffer = pink
    scrubSource.loop = true
    const scrubFilter = ctx.createBiquadFilter()
    scrubFilter.type = 'bandpass'
    scrubFilter.frequency.value = 420
    scrubFilter.Q.value = 0.7
    const scrubGain = ctx.createGain()
    scrubGain.gain.value = 0
    scrubSource.connect(scrubFilter).connect(scrubGain).connect(destination)

    // The recorded squeal joins this bus once it has loaded
    const squealFilter = ctx.createBiquadFilter()
    squealFilter.type = 'lowpass'
    squealFilter.frequency.value = 2400
    const squealGain = ctx.createGain()
    squealGain.gain.value = 0
    squealFilter.connect(squealGain).connect(destination)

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

    scrubSource.start()
    windSource.start()
    nitroSource.start()

    this.scrubFilter = scrubFilter
    this.scrubGain = scrubGain
    this.squealFilter = squealFilter
    this.squealGain = squealGain
    this.windFilter = windFilter
    this.windGain = windGain
    this.nitroFilter = nitroFilter
    this.nitroJetGain = nitroJetGain
  }

  public setDrivingActive(active: boolean): void {
    if (!this.ctx || !this.activeGateGain) return
    this.running = active
    const now = this.ctx.currentTime
    this.activeGateGain.gain.setTargetAtTime(active ? 1 : 0, now, active ? 0.09 : 0.1)
    if (!active && this.windGain) {
      this.scrubGain?.gain.setTargetAtTime(0, now, 0.06)
      this.squealGain?.gain.setTargetAtTime(0, now, 0.06)
      this.windGain.gain.setTargetAtTime(0, now, 0.06)
      this.nitroJetGain?.gain.setTargetAtTime(0, now, 0.03)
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

    void this.engine?.load(input.vehicleId)

    const recording = ENGINE_RECORDINGS[input.vehicleId]
    const rpmNorm = Math.max(
      0,
      Math.min(1, (input.rpm - GAUGE_IDLE) / (GAUGE_REDLINE - GAUGE_IDLE)),
    )
    const speedNorm = Math.max(0, Math.min(1, input.speedKmh / 220))
    const lobbyScale = input.cameraMode === 'lobby' ? 0.74 : 1
    const isGas = input.throttle > 0.1

    // Gear upshift torque cut + shift thump, and downshift rev-match blip
    const prevGearNum = this.lastGear === 'R' ? 0 : Number(this.lastGear) || 1
    const curGearNum = input.gear === 'R' ? 0 : Number(input.gear) || 1
    if (curGearNum > prevGearNum && prevGearNum >= 1 && isGas) {
      this.shiftCutUntil = now + 0.11
      this.playGearShift()
    } else if (curGearNum < prevGearNum && curGearNum >= 1 && input.speedKmh > 18) {
      this.downshiftBlipUntil = now + 0.12
    }
    // Overrun exhaust burble on throttle snap-off
    if (this.prevThrottle > 0.55 && input.throttle <= 0.05 && input.rpm > 4.2 && now - this.lastPopTime > 0.42) {
      this.lastPopTime = now
      this.playExhaustPops()
    }
    this.lastGear = input.gear
    this.prevThrottle = input.throttle

    const inDownshiftBlip = now < this.downshiftBlipUntil
    const effectiveRpmNorm = inDownshiftBlip ? Math.min(1, rpmNorm + 0.14) : rpmNorm

    // Blend nitro engine opening + continuous afterburner jet stream (stops immediately when nitro ends)
    const isLobbyMode = input.cameraMode === 'lobby'
    const nitroBlend =
      !isLobbyMode && input.nitroActive ? Math.max(0.65, Math.min(1.5, input.nitroStrength ?? 1)) : 0

    const inShiftCut = now < this.shiftCutUntil
    const elapsed = this.lastFrameTime > 0 ? Math.min(0.1, now - this.lastFrameTime) : 0
    this.lastFrameTime = now
    // Ignition cuts between gears, so the engine drops its load for a moment and then hits again
    const gas = Math.max(0, input.gear === 'R' ? -input.throttle : input.throttle)
    const wantedLoad = inShiftCut ? 0 : nitroBlend > 0 || inDownshiftBlip ? 1 : gas
    this.engineLoad += (wantedLoad - this.engineLoad) * (1 - Math.exp(-elapsed / 0.045))

    const inCockpit = input.cameraMode === 'cockpit'
    const engineLevel =
      recording.gainTrim *
      (isLobbyMode ? 0.7 : 1) *
      (inShiftCut ? 0.6 : 1) *
      (now < this.crashDuckUntil ? 0.45 : 1) *
      (1 + nitroBlend * 0.12) *
      (0.3 + effectiveRpmNorm * 0.3 + this.engineLoad * (0.2 + effectiveRpmNorm * 0.2))
    // The cabin muffles the exhaust when driving from inside
    this.engine?.update(effectiveRpmNorm, this.engineLoad, engineLevel, inCockpit ? 1900 : 12000)

    if (this.nitroFilter && this.nitroJetGain) {
      if (nitroBlend > 0) {
        const cabinTrim = input.cameraMode === 'cockpit' ? 0.72 : 1
        this.nitroFilter.frequency.setTargetAtTime(760 + nitroBlend * 480 + speedNorm * 280, now, 0.03)
        this.nitroJetGain.gain.setTargetAtTime(0.11 * nitroBlend * cabinTrim, now, 0.025)
      } else {
        // Immediate clean shutoff when nitro releases or expires
        this.nitroJetGain.gain.setTargetAtTime(0, now, 0.018)
      }
    }

    // A small slide only scrubs. Past that the rubber starts to squeal, higher and harsher with slip.
    const hardBrakeSlip = !input.isAirborne && input.throttle < -0.5 && input.speedKmh > 52 ? 0.35 : 0
    const rolling = Math.min(1, input.speedKmh / 25)
    const slip = input.isAirborne
      ? 0
      : Math.min(1, Math.max(input.driftIntensity, hardBrakeSlip)) * rolling
    if (this.scrubFilter && this.scrubGain && this.squealFilter && this.squealGain) {
      const speedShare = Math.min(1, input.speedKmh / 200)
      const squeal = Math.max(0, Math.min(1, (slip - 0.12) / 0.6))
      // Grip comes and goes, so the note is never perfectly steady
      const waver = Math.sin(now * 5.3) * 0.018 + Math.sin(now * 13.7 + 1.1) * 0.012
      const pitch = 0.7 + slip * 0.16 + speedShare * 0.08
      this.squealSources.forEach((source, i) => {
        const spread = i === 0 ? 1 + waver : 0.91 - waver
        source.playbackRate.setTargetAtTime(pitch * spread, now, 0.07)
      })
      const cabin = input.cameraMode === 'cockpit' ? 0.6 : 1
      this.squealFilter.frequency.setTargetAtTime((1700 + squeal * 3600) * cabin, now, 0.06)
      // Bites quickly, lets go more slowly
      const squealVol = Math.pow(squeal, 0.8) * 0.62 * cabin * lobbyScale
      const isRising = squealVol > this.squealGain.gain.value
      this.squealGain.gain.setTargetAtTime(squealVol, now, isRising ? 0.045 : 0.12)
      this.scrubFilter.frequency.setTargetAtTime(330 + speedShare * 260, now, 0.06)
      const scrubVol = Math.min(1, slip * 2.2) * (0.35 + speedShare * 0.35) * lobbyScale
      this.scrubGain.gain.setTargetAtTime(scrubVol, now, 0.06)
    }

    // Asphalt roll + subtle wind rush
    if (this.windFilter && this.windGain) {
      const windSpeedNorm = Math.max(0, Math.min(1, input.speedKmh / 215))
      const airBoost = input.isAirborne ? 1.28 : 1
      this.windFilter.frequency.setTargetAtTime((120 + windSpeedNorm * 420) * airBoost, now, 0.06)
      this.windGain.gain.setTargetAtTime(Math.pow(windSpeedNorm, 1.45) * 0.13 * lobbyScale, now, 0.07)
    }
  }

  private playGearShift(): void {
    const gate = this.activeGateGain
    if (!gate || this.muted) return
    this.playSample('gearShift', gate, { gain: 0.3, rate: 0.95 + Math.random() * 0.12 })
  }

  /** A short, uneven crackle of unburnt fuel after lifting off at high revs */
  private playExhaustPops(): void {
    const ctx = this.ctx
    const gate = this.activeGateGain
    const buf = this.pinkNoiseBuffer
    if (!ctx || !gate || this.muted || !buf) return

    let at = ctx.currentTime + 0.05
    const count = 3 + Math.floor(Math.random() * 4)
    for (let i = 0; i < count; i++) {
      const src = ctx.createBufferSource()
      src.buffer = buf
      const body = ctx.createBiquadFilter()
      body.type = 'bandpass'
      body.frequency.setValueAtTime(260 + Math.random() * 520, at)
      body.Q.setValueAtTime(0.8, at)
      const g = ctx.createGain()
      const length = 0.03 + Math.random() * 0.035
      g.gain.setValueAtTime(0.0001, at)
      g.gain.exponentialRampToValueAtTime(0.35 + Math.random() * 0.55, at + 0.002)
      g.gain.exponentialRampToValueAtTime(0.001, at + length)
      src.connect(body).connect(g).connect(gate)
      src.start(at, Math.random() * 2)
      src.stop(at + length + 0.01)
      at += 0.045 + Math.random() * 0.11
    }
  }

  public playCountdownPip(isGo: boolean): void {
    const ctx = this.unlock()
    if (!ctx || !this.effectsGain || this.muted) return
    const now = ctx.currentTime

    if (!isGo) {
      const osc = ctx.createOscillator()
      osc.type = 'sine'
      osc.frequency.setValueAtTime(440, now)
      const g = ctx.createGain()
      g.gain.setValueAtTime(0.24, now)
      g.gain.exponentialRampToValueAtTime(0.001, now + 0.16)
      osc.connect(g).connect(this.effectsGain)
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
        osc.connect(g).connect(this.effectsGain)
        osc.start(now)
        osc.stop(now + 0.4)
      }
    }
  }

  /**
   * `impactMs` is how fast the car closed on what it hit, not how fast it was driving.
   * `isGlancing` is a slide along a wall or another car rather than a hit into it.
   */
  public playCrash(impactMs: number, kind: 'car' | 'barrier' = 'car', isGlancing = false): void {
    const ctx = this.ctx
    const gate = this.activeGateGain
    if (!ctx || !gate || this.muted) return
    const now = ctx.currentTime
    if (now - this.lastCrashAudioTime < 0.15) return
    this.lastCrashAudioTime = now

    // Walls and barriers sound a little deeper than another car's bodywork
    const rate = (kind === 'car' ? 1 : 0.92) * (0.95 + Math.random() * 0.1)
    if (isGlancing) {
      this.playSample('scrape', gate, { gain: 0.4 + Math.min(1, impactMs / 10) * 0.4, rate })
    }
    if (impactMs >= HEAVY_CRASH_MS) {
      const force = Math.min(1, (impactMs - HEAVY_CRASH_MS) / 18)
      this.playSample('crashHeavy', gate, { gain: 1.15 + force * 0.35, rate })
      this.crashDuckUntil = now + 0.7
    } else if (impactMs >= MEDIUM_CRASH_MS) {
      const force = (impactMs - MEDIUM_CRASH_MS) / (HEAVY_CRASH_MS - MEDIUM_CRASH_MS)
      this.playSample('crashMedium', gate, { gain: 0.8 + force * 0.3, rate })
      this.crashDuckUntil = now + 0.35
    } else if (!isGlancing) {
      this.playSample('crashLight', gate, { gain: 0.45 + (impactMs / MEDIUM_CRASH_MS) * 0.35, rate })
    }
  }

  public playExplosion(): void {
    const ctx = this.ctx
    const gate = this.activeGateGain
    if (!ctx || !gate || this.muted) return
    const now = ctx.currentTime

    this.playSample('crashHeavy', gate, { gain: 1.2, rate: 0.82 })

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
    const gate = this.activeGateGain
    if (!gate || this.muted) return
    this.playSample(shattered ? 'glassShatter' : 'glassCrack', gate, {
      gain: shattered ? 0.6 : 0.45,
      rate: 0.94 + Math.random() * 0.12,
    })
  }

  public playPoleSmash(kind: StreetPoleKind, speedMs: number): void {
    const gate = this.activeGateGain
    if (!gate || this.muted) return
    const intensity = Math.max(0.25, Math.min(1, speedMs / 34))
    // Heavier poles ring lower
    const size = kind === 'signal' ? 0.86 : kind === 'lamp' ? 0.95 : 1.08
    this.playSample('poleHit', gate, {
      gain: 0.5 + intensity * 0.6,
      rate: size * (0.96 + Math.random() * 0.08),
    })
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
    if (!ctx || !this.effectsGain || this.muted) return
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
      osc.connect(g).connect(this.effectsGain!)
      osc.start(t0)
      osc.stop(t0 + 0.28)
    })
  }

  private playClickBuffer(ctx: AudioContext, destination: GainNode, buf: AudioBuffer, rate = 1): void {
    const now = ctx.currentTime
    const src = ctx.createBufferSource()
    src.buffer = buf
    src.playbackRate.setValueAtTime(rate, now)

    const g = ctx.createGain()
    g.gain.setValueAtTime(0.36, now)
    src.connect(g).connect(destination)
    src.start(now, 0)
  }

  public playUiClick(playbackRate = 1): void {
    const ctx = this.unlock()
    if (!ctx || !this.effectsGain || this.muted) return
    const effects = this.effectsGain

    if (this.uiClickBuffer) {
      this.playClickBuffer(ctx, effects, this.uiClickBuffer, playbackRate)
      return
    }

    if (this.uiClickDecodePromise) {
      void this.uiClickDecodePromise.then((decoded) => {
        if (decoded && !this.muted && this.ctx && this.effectsGain) {
          this.playClickBuffer(this.ctx, this.effectsGain, decoded, playbackRate)
        }
      })
    }
  }

  public playUiConfirm(): void {
    this.playUiClick(1.06)
  }

  public playUiLocked(): void {
    const ctx = this.unlock()
    if (!ctx || !this.effectsGain || this.muted) return
    const now = ctx.currentTime

    const osc = ctx.createOscillator()
    osc.type = 'sine'
    osc.frequency.setValueAtTime(145, now)
    osc.frequency.exponentialRampToValueAtTime(88, now + 0.12)
    const g = ctx.createGain()
    g.gain.setValueAtTime(0.16, now)
    g.gain.exponentialRampToValueAtTime(0.001, now + 0.13)
    osc.connect(g).connect(this.effectsGain)
    osc.start(now)
    osc.stop(now + 0.14)
  }

  /** Starter motor cranking; the car's own engine takes over once the run begins */
  public playStartIgnition(): void {
    if (!this.unlock() || !this.effectsGain || this.muted) return
    this.playSample('starter', this.effectsGain, { gain: 0.8 })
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
