import type { VehicleId } from '../data/vehicles'
import {
  ENGINE_LOOP_SAMPLE_RATE,
  ENGINE_RECORDINGS,
  type EngineRecording,
  type LoopSpan,
} from '../data/engineRecordings'

interface LoopLayer {
  source: AudioBufferSourceNode
  gain: GainNode
  /** Engine firing rate the loop was recorded at */
  hz: number
}

/** The same engine speeds, recorded off the gas and at full throttle */
interface LoadedVoice {
  vehicleId: VehicleId
  coast: LoopLayer[]
  power: LoopLayer[]
  /** Current firing rate in Hz. It drives every loop, so their engine pulses stay in step. */
  pitch: ConstantSourceNode
  fade: GainNode
}

interface DecodedLoop {
  hz: number
  buffer: AudioBuffer
}

interface DecodedLoops {
  coast: DecodedLoop[]
  power: DecodedLoop[]
}

const PITCH_SMOOTH_SEC = 0.022
const LAYER_SMOOTH_SEC = 0.03
const VOICE_FADE_SEC = 0.06

const WAV_HEADER_BYTES = 44

/**
 * Plays recordings of a real engine, looped at several engine speeds. The two loops nearest the current
 * speed are pitched to match it and blended, and coasting and full-throttle sets are mixed by load.
 */
export class EngineVoice {
  private readonly ctx: BaseAudioContext
  private readonly tone: BiquadFilterNode
  private readonly out: GainNode
  private readonly decoded = new Map<VehicleId, Promise<DecodedLoops>>()
  private voice: LoadedVoice | null = null
  private wantedId: VehicleId | null = null

  constructor(ctx: BaseAudioContext, destination: AudioNode) {
    this.ctx = ctx
    this.tone = ctx.createBiquadFilter()
    this.tone.type = 'lowpass'
    this.tone.frequency.value = 12000
    this.tone.Q.value = 0.5
    this.out = ctx.createGain()
    this.out.gain.value = 0
    this.tone.connect(this.out).connect(destination)
  }

  /** Switches cars. The previous engine keeps playing until the new one is ready. */
  public async load(vehicleId: VehicleId): Promise<void> {
    if (this.wantedId === vehicleId) return
    this.wantedId = vehicleId
    let pending = this.decoded.get(vehicleId)
    if (!pending) {
      pending = this.fetchLoops(ENGINE_RECORDINGS[vehicleId])
      this.decoded.set(vehicleId, pending)
    }
    let loops: DecodedLoops
    try {
      loops = await pending
    } catch {
      // Forget the failed download so choosing this car again retries it
      this.decoded.delete(vehicleId)
      return
    }
    if (this.wantedId !== vehicleId) return
    this.start(vehicleId, loops)
  }

  /** `revs` is 0 at idle and 1 at redline; `load` is 0 for coasting and 1 for full throttle */
  public update(revs: number, load: number, level: number, cutoffHz: number): void {
    const now = this.ctx.currentTime
    this.out.gain.setTargetAtTime(level, now, 0.03)
    this.tone.frequency.setTargetAtTime(cutoffHz, now, 0.05)
    const voice = this.voice
    if (!voice) return

    const { idleHz, redlineHz } = ENGINE_RECORDINGS[voice.vehicleId]
    const hz = idleHz + revs * (redlineHz - idleHz)
    voice.pitch.offset.setTargetAtTime(hz, now, PITCH_SMOOTH_SEC)
    this.mixLayers(voice.coast, hz, 1 - load, now)
    this.mixLayers(voice.power, hz, load, now)
  }

  private mixLayers(layers: LoopLayer[], hz: number, weight: number, now: number): void {
    let upper = layers.findIndex((layer) => layer.hz >= hz)
    if (upper < 0) upper = layers.length - 1
    const lower = Math.max(0, upper - 1)
    const span = Math.log(layers[upper].hz / layers[lower].hz)
    const blend =
      span > 0 ? Math.max(0, Math.min(1, Math.log(hz / layers[lower].hz) / span)) : 1

    layers.forEach((layer, i) => {
      const share = i === upper ? blend : i === lower ? 1 - blend : 0
      // Neighbouring loops are pulse-aligned, so a plain linear blend keeps the level steady
      layer.gain.gain.setTargetAtTime(share * weight, now, LAYER_SMOOTH_SEC)
    })
  }

  private async fetchLoops(recording: EngineRecording): Promise<DecodedLoops> {
    const response = await fetch(recording.url)
    if (!response.ok) throw new Error(`Engine sound ${recording.url} failed: ${response.status}`)
    // Read the samples directly: decodeAudioData would resample the file and blur the loop points
    const pcm = new Int16Array(await response.arrayBuffer(), WAV_HEADER_BYTES)
    const decode = ([hz, offset, length]: LoopSpan): DecodedLoop => {
      // Reading past the end would feed NaN into the audio graph, which silences everything
      if (offset + length > pcm.length) throw new Error(`Engine sound ${recording.url} is too short`)
      const samples = new Float32Array(length)
      for (let i = 0; i < length; i++) samples[i] = pcm[offset + i] / 32768
      const buffer = this.ctx.createBuffer(1, length, ENGINE_LOOP_SAMPLE_RATE)
      buffer.copyToChannel(samples, 0)
      return { hz, buffer }
    }
    return { coast: recording.coast.map(decode), power: recording.power.map(decode) }
  }

  private start(vehicleId: VehicleId, loops: DecodedLoops): void {
    const now = this.ctx.currentTime
    const startAt = now + 0.02
    const { idleHz } = ENGINE_RECORDINGS[vehicleId]
    const fade = this.ctx.createGain()
    fade.gain.setValueAtTime(0, now)
    fade.gain.setTargetAtTime(1, startAt, VOICE_FADE_SEC)
    fade.connect(this.tone)

    const pitch = this.ctx.createConstantSource()
    pitch.offset.setValueAtTime(idleHz, now)
    pitch.start(now)

    const createLayers = (set: DecodedLoop[]): LoopLayer[] =>
      set.map(({ hz, buffer }) => {
        const source = this.ctx.createBufferSource()
        source.buffer = buffer
        source.loop = true
        // The rate is the shared firing rate divided by the rate this loop was recorded at
        source.playbackRate.value = 0
        const ratio = this.ctx.createGain()
        ratio.gain.value = 1 / hz
        pitch.connect(ratio).connect(source.playbackRate)
        const gain = this.ctx.createGain()
        gain.gain.setValueAtTime(0, now)
        source.connect(gain).connect(fade)
        source.start(startAt)
        return { source, gain, hz }
      })

    const previous = this.voice
    this.voice = {
      vehicleId,
      coast: createLayers(loops.coast),
      power: createLayers(loops.power),
      pitch,
      fade,
    }

    if (previous) {
      previous.fade.gain.setTargetAtTime(0, now, VOICE_FADE_SEC)
      const layers = [...previous.coast, ...previous.power]
      layers[0].source.onended = () => previous.fade.disconnect()
      for (const layer of layers) layer.source.stop(now + VOICE_FADE_SEC * 6)
      previous.pitch.stop(now + VOICE_FADE_SEC * 6)
    }
  }
}
