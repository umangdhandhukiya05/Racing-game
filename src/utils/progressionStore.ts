import type { GameModeId } from '../components/MainMenu'
import { DEFAULT_TRACK_ID, TRACK_BY_ID, type TrackId } from '../data/tracks'
import { PAINT_COLOR_PRICE, VEHICLES, VEHICLE_BY_ID, type VehicleId } from '../data/vehicles'
import { SCORE_TO_CREDITS_RATE } from './comboSystem'

const PROGRESSION_STORAGE_KEY = 'zig-race-progression-v1'
const STARTING_CREDITS = 500

export interface RaceBestRecord {
  bestTimeSec: number | null
  racesPlayed: number
  wins: number
  podiums: number
  lastPosition: number | null
  bestScore: number
  bestCombo: number
}

export function computeRaceWinRatioPct(
  race: Pick<RaceBestRecord, 'racesPlayed' | 'wins'>,
): number {
  if (race.racesPlayed <= 0) return 0
  return Math.max(0, Math.min(100, Math.round((race.wins / race.racesPlayed) * 100)))
}

export interface EndlessBestRecord {
  bestScore: number
  bestDistanceKm: number
  bestNearMisses: number
  bestCombo: number
}

export interface PlayerProgression {
  credits: number
  unlockedVehicles: VehicleId[]
  equippedVehicleId: VehicleId
  vehicleColors?: Partial<Record<VehicleId, string>>
  unlockedVehicleColors?: Partial<Record<VehicleId, string[]>>
  bestRecords: {
    race: RaceBestRecord
    'wrong-side': EndlessBestRecord
    'traffic-rush': EndlessBestRecord
  }
  trackRecords?: Partial<Record<TrackId, RaceBestRecord>>
}

export interface RunOutcomeSummary {
  mode: GameModeId
  creditsEarned: number
  newCreditsTotal: number
  newBestScore: boolean
  newBestTime: boolean
  score: number
  bestCombo: number
  position?: number
  elapsedSec?: number
  distanceKm: number
  nearMisses: number
}

function createEmptyRaceRecord(): RaceBestRecord {
  return {
    bestTimeSec: null,
    racesPlayed: 0,
    wins: 0,
    podiums: 0,
    lastPosition: null,
    bestScore: 0,
    bestCombo: 1,
  }
}

function normalizeRaceRecord(rawRace: Partial<RaceBestRecord> | undefined): RaceBestRecord {
  const parsedWins =
    typeof rawRace?.wins === 'number' && rawRace.wins >= 0 ? Math.round(rawRace.wins) : 0
  const parsedRaces =
    typeof rawRace?.racesPlayed === 'number' && rawRace.racesPlayed >= 0
      ? Math.round(rawRace.racesPlayed)
      : parsedWins
  const parsedPodiums =
    typeof rawRace?.podiums === 'number' && rawRace.podiums >= 0
      ? Math.round(rawRace.podiums)
      : parsedWins
  return {
    bestTimeSec:
      typeof rawRace?.bestTimeSec === 'number' && rawRace.bestTimeSec > 0
        ? rawRace.bestTimeSec
        : null,
    racesPlayed: Math.max(parsedWins, parsedRaces),
    wins: parsedWins,
    podiums: Math.max(parsedWins, Math.min(Math.max(parsedWins, parsedRaces), parsedPodiums)),
    lastPosition:
      typeof rawRace?.lastPosition === 'number' && rawRace.lastPosition >= 1
        ? Math.round(rawRace.lastPosition)
        : null,
    bestScore:
      typeof rawRace?.bestScore === 'number' && rawRace.bestScore >= 0
        ? Math.round(rawRace.bestScore)
        : 0,
    bestCombo:
      typeof rawRace?.bestCombo === 'number' && rawRace.bestCombo >= 1
        ? Math.round(rawRace.bestCombo)
        : 1,
  }
}

function defaultUnlockedIds(): VehicleId[] {
  return VEHICLES.filter((v) => !v.locked).map((v) => v.id)
}

export function createDefaultProgression(): PlayerProgression {
  const unlocked = defaultUnlockedIds()
  return {
    credits: STARTING_CREDITS,
    unlockedVehicles: unlocked,
    equippedVehicleId: unlocked[0] ?? VEHICLES[0].id,
    vehicleColors: {},
    unlockedVehicleColors: {},
    bestRecords: {
      race: createEmptyRaceRecord(),
      'wrong-side': { bestScore: 0, bestDistanceKm: 0, bestNearMisses: 0, bestCombo: 1 },
      'traffic-rush': { bestScore: 0, bestDistanceKm: 0, bestNearMisses: 0, bestCombo: 1 },
    },
    trackRecords: {},
  }
}

export function loadPlayerProgression(): PlayerProgression {
  const fallback = createDefaultProgression()
  try {
    const raw = window.localStorage.getItem(PROGRESSION_STORAGE_KEY)
    if (!raw) return fallback
    const parsed = JSON.parse(raw) as Partial<PlayerProgression>

    const defaultUnlocked = new Set(defaultUnlockedIds())
    const unlockedList = Array.isArray(parsed.unlockedVehicles)
      ? parsed.unlockedVehicles.filter((id): id is VehicleId => Boolean(VEHICLE_BY_ID[id as VehicleId]))
      : []
    for (const id of unlockedList) defaultUnlocked.add(id)
    const unlockedVehicles = Array.from(defaultUnlocked)

    const rawEquipped = parsed.equippedVehicleId as VehicleId | undefined
    const equippedVehicleId =
      rawEquipped && defaultUnlocked.has(rawEquipped) ? rawEquipped : fallback.equippedVehicleId

    const rawRace = parsed.bestRecords?.race
    const rawWs = parsed.bestRecords?.['wrong-side']
    const rawTr = parsed.bestRecords?.['traffic-rush']

    return {
      credits:
        typeof parsed.credits === 'number' && Number.isFinite(parsed.credits) && parsed.credits >= 0
          ? Math.round(parsed.credits)
          : fallback.credits,
      unlockedVehicles,
      equippedVehicleId,
      vehicleColors: (() => {
        const result: Partial<Record<VehicleId, string>> = {}
        const rawCols = parsed.vehicleColors
        if (rawCols && typeof rawCols === 'object') {
          for (const key of Object.keys(rawCols) as VehicleId[]) {
            const val = rawCols[key]
            if (VEHICLE_BY_ID[key] && typeof val === 'string' && /^#[0-9a-f]{6}$/i.test(val)) {
              result[key] = val
            }
          }
        }
        return result
      })(),
      unlockedVehicleColors: (() => {
        const result: Partial<Record<VehicleId, string[]>> = {}
        const rawUnlocked = parsed.unlockedVehicleColors
        if (rawUnlocked && typeof rawUnlocked === 'object') {
          for (const key of Object.keys(rawUnlocked) as VehicleId[]) {
            const list = rawUnlocked[key]
            if (VEHICLE_BY_ID[key] && Array.isArray(list)) {
              result[key] = list.filter(
                (val): val is string => typeof val === 'string' && /^#[0-9a-f]{6}$/i.test(val),
              )
            }
          }
        }
        return result
      })(),
      bestRecords: {
        race: normalizeRaceRecord(rawRace),
        'wrong-side': {
          bestScore:
            typeof rawWs?.bestScore === 'number' && rawWs.bestScore >= 0
              ? Math.round(rawWs.bestScore)
              : 0,
          bestDistanceKm:
            typeof rawWs?.bestDistanceKm === 'number' && rawWs.bestDistanceKm >= 0
              ? rawWs.bestDistanceKm
              : 0,
          bestNearMisses:
            typeof rawWs?.bestNearMisses === 'number' && rawWs.bestNearMisses >= 0
              ? Math.round(rawWs.bestNearMisses)
              : 0,
          bestCombo:
            typeof rawWs?.bestCombo === 'number' && rawWs.bestCombo >= 1
              ? Math.round(rawWs.bestCombo)
              : 1,
        },
        'traffic-rush': {
          bestScore:
            typeof rawTr?.bestScore === 'number' && rawTr.bestScore >= 0
              ? Math.round(rawTr.bestScore)
              : 0,
          bestDistanceKm:
            typeof rawTr?.bestDistanceKm === 'number' && rawTr.bestDistanceKm >= 0
              ? rawTr.bestDistanceKm
              : 0,
          bestNearMisses:
            typeof rawTr?.bestNearMisses === 'number' && rawTr.bestNearMisses >= 0
              ? Math.round(rawTr.bestNearMisses)
              : 0,
          bestCombo:
            typeof rawTr?.bestCombo === 'number' && rawTr.bestCombo >= 1
              ? Math.round(rawTr.bestCombo)
              : 1,
        },
      },
      trackRecords: (() => {
        const result: Partial<Record<TrackId, RaceBestRecord>> = {}
        const rawTracks = parsed.trackRecords
        if (rawTracks && typeof rawTracks === 'object') {
          for (const key of Object.keys(rawTracks) as TrackId[]) {
            if (TRACK_BY_ID[key] && rawTracks[key]) {
              result[key] = normalizeRaceRecord(rawTracks[key])
            }
          }
        }
        return result
      })(),
    }
  } catch {
    return fallback
  }
}

export function savePlayerProgression(prog: PlayerProgression): void {
  try {
    window.localStorage.setItem(PROGRESSION_STORAGE_KEY, JSON.stringify(prog))
  } catch {
    // Ignore storage quota / privacy mode restrictions cleanly
  }
}

const RACE_POSITION_CREDITS = [1800, 1100, 650, 320, 150]
const MAX_RACE_SKILL_CREDITS = 900
const MAX_ENDLESS_RUN_CREDITS = 4500
const MIN_RACE_FORFEIT_SEC = 12

export function applyRunOutcome(
  prev: PlayerProgression,
  input: {
    mode: GameModeId
    trackId?: TrackId
    score: number
    nearMisses: number
    distanceKm: number
    bestCombo: number
    position: number
    elapsedSec: number
    raceFinished: boolean
  },
): { next: PlayerProgression; summary: RunOutcomeSummary } {
  let creditsEarned = 0
  let newBestScore = false
  let newBestTime = false

  const next: PlayerProgression = {
    ...prev,
    bestRecords: {
      race: { ...prev.bestRecords.race },
      'wrong-side': { ...prev.bestRecords['wrong-side'] },
      'traffic-rush': { ...prev.bestRecords['traffic-rush'] },
    },
    trackRecords: { ...(prev.trackRecords ?? {}) },
  }

  const resolvedTrackId: TrackId =
    input.trackId && TRACK_BY_ID[input.trackId] ? input.trackId : DEFAULT_TRACK_ID
  const ensureTrackRec = (): RaceBestRecord => {
    const existing = next.trackRecords?.[resolvedTrackId]
    const copy = existing ? { ...existing } : createEmptyRaceRecord()
    if (!next.trackRecords) next.trackRecords = {}
    next.trackRecords[resolvedTrackId] = copy
    return copy
  }

  if (input.mode === 'race' && input.raceFinished) {
    const posIndex = Math.max(0, Math.min(RACE_POSITION_CREDITS.length - 1, input.position - 1))
    const posBonus = RACE_POSITION_CREDITS[posIndex]
    const skillBonus = Math.min(
      MAX_RACE_SKILL_CREDITS,
      Math.round(input.score * SCORE_TO_CREDITS_RATE),
    )
    const prevRec = next.bestRecords.race
    const trackRec = ensureTrackRec()

    prevRec.racesPlayed += 1
    prevRec.lastPosition = input.position
    trackRec.racesPlayed += 1
    trackRec.lastPosition = input.position
    if (trackRec.bestTimeSec === null || input.elapsedSec < trackRec.bestTimeSec) {
      trackRec.bestTimeSec = Number(input.elapsedSec.toFixed(2))
      // Tracks differ in length, so only a per-track best counts as a new record
      newBestTime = true
    }
    if (prevRec.bestTimeSec === null || input.elapsedSec < prevRec.bestTimeSec) {
      prevRec.bestTimeSec = Number(input.elapsedSec.toFixed(2))
    }
    if (input.position === 1) {
      prevRec.wins += 1
      trackRec.wins += 1
    }
    if (input.position <= 3) {
      prevRec.podiums += 1
      trackRec.podiums += 1
    }
    if (input.score > trackRec.bestScore) {
      trackRec.bestScore = input.score
    }
    if (input.score > prevRec.bestScore) {
      prevRec.bestScore = input.score
      newBestScore = true
    }
    prevRec.bestCombo = Math.max(prevRec.bestCombo, input.bestCombo)
    trackRec.bestCombo = Math.max(trackRec.bestCombo, input.bestCombo)

    creditsEarned = posBonus + skillBonus + (newBestTime ? 250 : 0)
  } else if (input.mode === 'race' && !input.raceFinished && input.elapsedSec >= MIN_RACE_FORFEIT_SEC) {
    // Quitting mid-race after real racing begins records an unfinished race attempt in win ratio
    const prevRec = next.bestRecords.race
    const trackRec = ensureTrackRec()
    prevRec.racesPlayed += 1
    prevRec.lastPosition = input.position
    trackRec.racesPlayed += 1
    trackRec.lastPosition = input.position
  } else if (input.mode !== 'race' && (input.score > 0 || input.distanceKm >= 0.05)) {
    const modeRec = next.bestRecords[input.mode]
    if (input.score > modeRec.bestScore) {
      modeRec.bestScore = input.score
      newBestScore = true
    }
    if (input.distanceKm > modeRec.bestDistanceKm) {
      modeRec.bestDistanceKm = Number(input.distanceKm.toFixed(2))
    }
    if (input.nearMisses > modeRec.bestNearMisses) {
      modeRec.bestNearMisses = input.nearMisses
    }
    modeRec.bestCombo = Math.max(modeRec.bestCombo, input.bestCombo)

    const rawEndlessCr = Math.round(
      input.score * SCORE_TO_CREDITS_RATE + input.distanceKm * 120 + input.nearMisses * 18,
    )
    creditsEarned = Math.max(30, Math.min(MAX_ENDLESS_RUN_CREDITS, rawEndlessCr))
  }

  next.credits = prev.credits + creditsEarned
  savePlayerProgression(next)

  return {
    next,
    summary: {
      mode: input.mode,
      creditsEarned,
      newCreditsTotal: next.credits,
      newBestScore,
      newBestTime,
      score: input.score,
      bestCombo: input.bestCombo,
      position: input.mode === 'race' ? input.position : undefined,
      elapsedSec: input.mode === 'race' ? input.elapsedSec : undefined,
      distanceKm: input.distanceKm,
      nearMisses: input.nearMisses,
    },
  }
}

export function purchaseVehicle(
  prev: PlayerProgression,
  vehicleId: VehicleId,
): { ok: boolean; next: PlayerProgression } {
  const cfg = VEHICLE_BY_ID[vehicleId]
  if (!cfg) return { ok: false, next: prev }
  if (prev.unlockedVehicles.includes(vehicleId)) {
    return { ok: true, next: prev }
  }
  if (prev.credits < cfg.price) {
    return { ok: false, next: prev }
  }

  const next: PlayerProgression = {
    ...prev,
    credits: prev.credits - cfg.price,
    unlockedVehicles: [...prev.unlockedVehicles, vehicleId],
    equippedVehicleId: vehicleId,
  }
  savePlayerProgression(next)
  return { ok: true, next }
}

export function setVehiclePaintColor(
  prev: PlayerProgression,
  vehicleId: VehicleId,
  hex: string | null,
): { ok: boolean; purchased: boolean; next: PlayerProgression } {
  const nextColors: Partial<Record<VehicleId, string>> = { ...(prev.vehicleColors ?? {}) }
  if (!hex) {
    delete nextColors[vehicleId]
    const next: PlayerProgression = { ...prev, vehicleColors: nextColors }
    savePlayerProgression(next)
    return { ok: true, purchased: false, next }
  }

  const nextUnlocked: Partial<Record<VehicleId, string[]>> = {
    ...(prev.unlockedVehicleColors ?? {}),
  }
  const owned = nextUnlocked[vehicleId] ?? []
  if (owned.includes(hex)) {
    nextColors[vehicleId] = hex
    const next: PlayerProgression = { ...prev, vehicleColors: nextColors }
    savePlayerProgression(next)
    return { ok: true, purchased: false, next }
  }

  if (prev.credits < PAINT_COLOR_PRICE) {
    return { ok: false, purchased: false, next: prev }
  }

  nextUnlocked[vehicleId] = [...owned, hex]
  nextColors[vehicleId] = hex
  const next: PlayerProgression = {
    ...prev,
    credits: prev.credits - PAINT_COLOR_PRICE,
    vehicleColors: nextColors,
    unlockedVehicleColors: nextUnlocked,
  }
  savePlayerProgression(next)
  return { ok: true, purchased: true, next }
}
