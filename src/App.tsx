import { useEffect, Suspense, useCallback, useRef, useState, type CSSProperties } from 'react'
import { SettingsPanel } from './components/SettingsPanel'
import { Tutorial } from './components/Tutorial'
import { loadTutorialDone, saveTutorialDone, type TutorialTarget } from './utils/tutorial'
import {
  BUTTON_SCALES,
  GRAPHICS_PRESETS,
  loadSettings,
  saveSettings,
  type GameSettings,
} from './utils/settings'
import { Canvas } from '@react-three/fiber'
import { Physics } from '@react-three/rapier'
import { ComboHud } from './components/ComboHud'
import { GameScene, type DrivingCameraMode } from './components/GameScene'
import { GarageShowroom } from './components/GarageShowroom'
import { CurrencyCoinIcon, SoundIcon } from './components/HudIcons'
import { FriendsPage } from './components/FriendsPage'
import { InstallGuide } from './components/InstallGuide'
import { FrameLimiter } from './components/scene/FrameLimiter'
import { InventoryPage } from './components/InventoryPage'
import { MinimapRadar } from './components/MinimapRadar'
import { NitroMeter, NitroSpeedOverlay } from './components/NitroMeter'
import { SpeedometerGauge } from './components/SpeedometerGauge'
import { MainMenu, type GameModeId } from './components/MainMenu'
import { RacingLoader } from './components/RacingLoader'
import { TouchControls } from './components/TouchControls'
import { PauseIcon } from './components/TouchIcons'
import {
  CameraIcon,
  FullscreenIcon,
  PauseButton,
  QuitIcon,
  RestartIcon,
  ResumeIcon,
  SettingsIcon,
} from './components/PauseButton'
import { TouchSpeedometer } from './components/TouchSpeedometer'
import { TrackSelectPage } from './components/TrackSelectPage'
import { DEFAULT_TRACK_ID, TRACK_BY_ID, type TrackId } from './data/tracks'
import { VEHICLES, type VehicleId } from './data/vehicles'
import {
  applyRunOutcome,
  computeRaceWinRatioPct,
  loadPlayerProgression,
  purchaseVehicle,
  savePlayerProgression,
  setVehiclePaintColor,
  type PlayerProgression,
  type RunOutcomeSummary,
} from './utils/progressionStore'
import {
  canFullscreen,
  enterFullscreen,
  exitFullscreen,
  isFullscreen,
  onFullscreenChange,
} from './utils/fullscreen'
import {
  closeFriendsRace,
  hasSavedSeat,
  leaveRoom,
  loadPlayerName,
  reportLoaded,
  sendProfile,
  useFriends,
} from './net/friends'
import { IS_PHONE } from './utils/device'
import { installGuideSeen, markInstallGuideSeen } from './utils/installGuide'
import { loadAutoGas, saveAutoGas } from './utils/driveControls'
import { racingAudio } from './utils/racingAudio'
import { useMediaQuery } from './utils/useMediaQuery'

const MODE_LABELS: Record<GameModeId, string> = {
  race: 'Race',
  'wrong-side': 'Wrong Side',
  'traffic-rush': 'Highway Traffic Rush',
}

export interface RacerStanding {
  id: string
  name: string
  colorHex: string
  isPlayer: boolean
  position: number
  lap: number
  totalProgress: number
  finished: boolean
  finishTimeSec: number | null
}

export interface ModeHudState {
  countdown: number // 1 -> 2 -> 3 before race launch; 0 = active
  lap: number
  totalLaps: number
  position: number
  totalRacers: number
  score: number
  nearMisses: number
  distanceKm: number
  elapsedSec: number
  bannerText: string | null
  bannerSeq: number
  raceFinished: boolean
  damagePct: number
  carWrecked: boolean
  bestCombo: number
  standings: RacerStanding[]
}

const INITIAL_MODE_HUD: ModeHudState = {
  countdown: 0,
  lap: 1,
  totalLaps: 3,
  position: 1,
  totalRacers: 5,
  score: 0,
  nearMisses: 0,
  distanceKm: 0,
  elapsedSec: 0,
  bannerText: null,
  bannerSeq: 0,
  raceFinished: false,
  damagePct: 0,
  carWrecked: false,
  bestCombo: 1,
  standings: [],
}

const CAMERA_MODES: Array<{ id: DrivingCameraMode; label: string }> = [
  { id: 'chase', label: 'Chase' },
  { id: 'wide', label: 'Wide' },
  { id: 'cockpit', label: 'Inside Car' },
]

function formatOrdinal(pos: number): string {
  if (pos === 1) return '1ST PLACE'
  if (pos === 2) return '2ND PLACE'
  if (pos === 3) return '3RD PLACE'
  return `${pos}TH PLACE`
}

/** From an invite link, such as ?room=ABCD */
const INVITE_CODE = (new URLSearchParams(window.location.search).get('room') ?? '')
  .toUpperCase()
  .replace(/[^A-Z]/g, '')
  .slice(0, 4)

export function App() {
  const friends = useFriends()
  const friendsRace = friends.race
  const [inFriends, setInFriends] = useState(() => INVITE_CODE !== '' || hasSavedSeat())
  const [isSceneReady, setIsSceneReady] = useState(false)
  const [loaderDone, setLoaderDone] = useState(false)
  const [loaderKey, setLoaderKey] = useState(0)
  const [inInventory, setInInventory] = useState(false)
  const [inTrackSelect, setInTrackSelect] = useState(false)
  const [started, setStarted] = useState(false)
  const [isPaused, setIsPaused] = useState(false)
  const [raceSessionId, setRaceSessionId] = useState(0)
  const [selectedMode, setSelectedMode] = useState<GameModeId>('race')
  const [selectedTrackId, setSelectedTrackId] = useState<TrackId>(DEFAULT_TRACK_ID)
  const [drivingCamMode, setDrivingCamMode] = useState<DrivingCameraMode>('chase')
  const [progression, setProgression] = useState<PlayerProgression>(() =>
    loadPlayerProgression(),
  )
  const [previewVehicleId, setPreviewVehicleId] = useState<VehicleId>(
    () => loadPlayerProgression().equippedVehicleId ?? VEHICLES[0].id,
  )
  const [previewColorHex, setPreviewColorHex] = useState<string | null>(
    () => loadPlayerProgression().vehicleColors?.[loadPlayerProgression().equippedVehicleId ?? VEHICLES[0].id] ?? null,
  )
  const [soundMuted, setSoundMuted] = useState(() => racingAudio.isMuted())
  const [cinematicLabel, setCinematicLabel] = useState('CAM 01 // FRONT TRACKING')
  const [driftDeg, setDriftDeg] = useState(0)
  const [modeHud, setModeHud] = useState<ModeHudState>(INITIAL_MODE_HUD)
  const [rewardToast, setRewardToast] = useState<{
    id: number
    text: string
    tone: 'reward' | 'go' | 'lost' | 'nitro'
  } | null>(null)
  const [lastRunOutcome, setLastRunOutcome] = useState<RunOutcomeSummary | null>(null)
  const bankedSessionRef = useRef(-1)
  const lastBannerSeqRef = useRef(0)
  const rewardTimerRef = useRef<number | null>(null)
  const isTouch = useMediaQuery('(pointer: coarse)')
  const isPortrait = useMediaQuery('(orientation: portrait)')
  const isStandalone = useMediaQuery('(display-mode: fullscreen), (display-mode: standalone)')
  const [fullscreenOn, setFullscreenOn] = useState(false)
  // False only after the player leaves full screen with our own button
  const wantsFullscreenRef = useRef(true)

  useEffect(() => onFullscreenChange(() => setFullscreenOn(isFullscreen())), [])

  // iPhone in a browser tab: the only full screen is the Home Screen app, so say how before racing
  const needsInstall = isTouch && !canFullscreen() && !isStandalone
  const [installGuide, setInstallGuide] = useState<{ start?: () => void } | null>(null)
  const startOrExplain = useCallback(
    (start: () => void) => {
      if (needsInstall && !installGuideSeen()) setInstallGuide({ start })
      else start()
    },
    [needsInstall],
  )
  const closeInstallGuide = () => {
    markInstallGuideSeen()
    setInstallGuide(null)
  }

  const startFullscreen = useCallback(() => {
    wantsFullscreenRef.current = true
    void enterFullscreen()
  }, [])

  const toggleFullscreen = useCallback(() => {
    racingAudio.playUiClick()
    wantsFullscreenRef.current = !isFullscreen()
    void (isFullscreen() ? exitFullscreen() : enterFullscreen())
  }, [])

  const [settings, setSettings] = useState(() =>
    loadSettings(window.matchMedia('(pointer: coarse)').matches),
  )
  const [settingsOpen, setSettingsOpen] = useState(false)
  const updateSettings = useCallback((patch: Partial<GameSettings>) => {
    setSettings((prev) => {
      const next = { ...prev, ...patch }
      saveSettings(next)
      return next
    })
  }, [])
  const openSettings = useCallback(() => {
    racingAudio.playUiClick()
    setSettingsOpen(true)
  }, [])
  const graphics = GRAPHICS_PRESETS[settings.graphics]

  useEffect(() => {
    racingAudio.setVolumes({
      master: settings.masterVolume / 100,
      music: settings.musicVolume / 100,
      effects: settings.effectsVolume / 100,
    })
  }, [settings.masterVolume, settings.musicVolume, settings.effectsVolume])

  const [tutorialDone, setTutorialDone] = useState(loadTutorialDone)
  const [tipTarget, setTipTarget] = useState<TutorialTarget | null>(null)
  const finishTutorial = useCallback(() => {
    saveTutorialDone(true)
    setTutorialDone(true)
  }, [])
  const replayTutorial = useCallback(() => {
    racingAudio.playUiClick()
    saveTutorialDone(false)
    setTutorialDone(false)
  }, [])

  const [autoGas, setAutoGas] = useState(loadAutoGas)
  const toggleAutoGas = useCallback(() => {
    racingAudio.playUiClick()
    setAutoGas((prev) => {
      saveAutoGas(!prev)
      return !prev
    })
  }, [])

  useEffect(() => {
    if (!started || modeHud.countdown > 0 || modeHud.raceFinished) {
      setRewardToast(null)
      if (!started || modeHud.bannerSeq === 0) lastBannerSeqRef.current = 0
      return
    }
    if (modeHud.bannerText && modeHud.bannerSeq > 0 && modeHud.bannerSeq !== lastBannerSeqRef.current) {
      lastBannerSeqRef.current = modeHud.bannerSeq
      const txt = modeHud.bannerText
      const tone: 'reward' | 'go' | 'lost' | 'nitro' = /LOST/i.test(txt)
        ? 'lost'
        : /BOOST PAD/i.test(txt)
          ? 'nitro'
          : /^(GO!|LAP |FINAL LAP|WRONG SIDE|HIGHWAY|1ST|2ND|3RD|FINISHED)/i.test(txt)
            ? 'go'
            : 'reward'
      setRewardToast({ id: modeHud.bannerSeq, text: txt, tone })
      if (rewardTimerRef.current !== null) {
        window.clearTimeout(rewardTimerRef.current)
      }
      rewardTimerRef.current = window.setTimeout(() => {
        setRewardToast((cur) => (cur?.id === modeHud.bannerSeq ? null : cur))
        rewardTimerRef.current = null
      }, 1400)
    }
  }, [started, modeHud.countdown, modeHud.raceFinished, modeHud.bannerText, modeHud.bannerSeq])

  useEffect(() => {
    return () => {
      if (rewardTimerRef.current !== null) {
        window.clearTimeout(rewardTimerRef.current)
      }
    }
  }, [])

  const equippedVehicleId = progression.equippedVehicleId
  const activeTrackId: TrackId =
    selectedMode === 'race'
      ? selectedTrackId
      : selectedMode === 'traffic-rush'
        ? 'tunnel-hairpin'
        : DEFAULT_TRACK_ID
  const activeTrack = TRACK_BY_ID[activeTrackId]

  // Keep the background 3D scene track untouched on MainMenu / TrackSelectPage
  // so selecting modes or maps in the lobby never triggers a 3D map reload.
  const [sceneTrackId, setSceneTrackId] = useState<TrackId>(DEFAULT_TRACK_ID)
  useEffect(() => {
    if (started) {
      setSceneTrackId(activeTrackId)
    }
  }, [activeTrackId, started])

  const handleSceneReady = useCallback(() => {
    setIsSceneReady(true)
  }, [])

  const handleLoaderComplete = useCallback(() => {
    setLoaderDone(true)
  }, [])

  const handleTelemetryChange = useCallback((_kmh: number, drift: number) => {
    setDriftDeg(drift)
  }, [])

  const handleModeHudChange = useCallback((next: ModeHudState) => {
    setModeHud(next)
  }, [])

  const bankSessionProgress = useCallback(
    (hud: ModeHudState, session: number) => {
      if (bankedSessionRef.current === session) return
      bankedSessionRef.current = session
      const { next, summary } = applyRunOutcome(progression, {
        mode: selectedMode,
        trackId: activeTrackId,
        score: hud.score,
        nearMisses: hud.nearMisses,
        distanceKm: hud.distanceKm,
        bestCombo: hud.bestCombo,
        position: hud.position,
        elapsedSec: hud.elapsedSec,
        raceFinished: hud.raceFinished && !hud.carWrecked,
      })
      setProgression(next)
      if (summary.creditsEarned > 0) {
        setLastRunOutcome(summary)
      }
    },
    [progression, selectedMode, activeTrackId],
  )

  useEffect(() => {
    if (started && selectedMode === 'race' && modeHud.raceFinished) {
      bankSessionProgress(modeHud, raceSessionId)
    }
  }, [started, selectedMode, modeHud, raceSessionId, bankSessionProgress])

  const handleReturnToLobby = useCallback(() => {
    setIsPaused(false)
    bankSessionProgress(modeHud, raceSessionId)
    setStarted(false)
    if (friendsRace) {
      // Finished: back to the room for another race. Quitting halfway means leaving the room.
      if (modeHud.raceFinished) {
        closeFriendsRace()
      } else {
        leaveRoom()
        setInFriends(false)
      }
    }
  }, [bankSessionProgress, modeHud, raceSessionId, friendsRace])

  const handleOpenInventory = useCallback(() => {
    racingAudio.playUiClick()
    setPreviewVehicleId(equippedVehicleId)
    setPreviewColorHex(progression.vehicleColors?.[equippedVehicleId] ?? null)
    setInInventory(true)
  }, [equippedVehicleId, progression.vehicleColors])

  const handleUnlockVehicle = useCallback(
    (id: VehicleId) => {
      const result = purchaseVehicle(progression, id)
      if (!result.ok) {
        racingAudio.playUiLocked()
        return
      }
      racingAudio.playLapChime(true)
      racingAudio.playUiConfirm()
      setProgression(result.next)
    },
    [progression],
  )

  const handleEquipVehicle = useCallback(
    (id: VehicleId) => {
      if (!progression.unlockedVehicles.includes(id)) {
        racingAudio.playUiLocked()
        return
      }
      racingAudio.playUiConfirm()
      const next: PlayerProgression = { ...progression, equippedVehicleId: id }
      savePlayerProgression(next)
      setProgression(next)
      setInInventory(false)
    },
    [progression],
  )

  const handleSelectVehicleColor = useCallback(
    (id: VehicleId, hex: string | null): boolean => {
      const result = setVehiclePaintColor(progression, id, hex)
      if (!result.ok) {
        racingAudio.playUiLocked()
        return false
      }
      if (result.purchased) {
        racingAudio.playUiConfirm()
      } else {
        racingAudio.playUiClick()
      }
      setProgression(result.next)
      return true
    },
    [progression],
  )

  useEffect(() => {
    racingAudio.bindGlobalUnlock()
  }, [])

  useEffect(() => {
    racingAudio.setLobbyAmbience(loaderDone && !started)
  }, [loaderDone, started])

  const handleToggleSound = useCallback(() => {
    racingAudio.unlock()
    const nextMuted = racingAudio.toggleMuted()
    setSoundMuted(nextMuted)
    if (!nextMuted) racingAudio.playUiClick()
  }, [])

  const handleLaunchRace = useCallback((trackId: TrackId) => {
    startFullscreen()
    setSelectedTrackId(trackId)
    setInTrackSelect(false)
    setIsPaused(false)
    setIsSceneReady(false)
    setLoaderDone(false)
    setLoaderKey((prev) => prev + 1)
    racingAudio.unlock()
    racingAudio.playStartIgnition()
    setLastRunOutcome(null)
    setModeHud(INITIAL_MODE_HUD)
    setRaceSessionId((prev) => prev + 1)
    setStarted(true)
  }, [startFullscreen])

  // The host started a race: everyone in the room goes to the track
  const friendsSeq = friendsRace?.seq
  const friendsTrackId = friendsRace?.trackId
  useEffect(() => {
    if (friendsSeq === undefined || !friendsTrackId) return
    setInFriends(true)
    setInInventory(false)
    setSettingsOpen(false)
    setSelectedMode('race')
    handleLaunchRace(friendsTrackId)
  }, [friendsSeq, friendsTrackId, handleLaunchRace])

  // The room is gone, so the race is over too
  const launchedFriendsRef = useRef(false)
  useEffect(() => {
    if (friendsSeq !== undefined) {
      launchedFriendsRef.current = true
    } else if (launchedFriendsRef.current) {
      launchedFriendsRef.current = false
      setIsPaused(false)
      setStarted(false)
    }
  }, [friendsSeq])

  useEffect(() => {
    if (friendsSeq !== undefined && started && loaderDone) reportLoaded()
  }, [friendsSeq, started, loaderDone])

  const inRoom = friends.room !== null
  const myPaintHex = progression.vehicleColors?.[equippedVehicleId] ?? null
  useEffect(() => {
    if (inRoom) {
      sendProfile({ name: loadPlayerName(), vehicleId: equippedVehicleId, paintHex: myPaintHex })
    }
  }, [inRoom, equippedVehicleId, myPaintHex])

  const handleStartGame = useCallback(() => {
    if (selectedMode === 'race') {
      racingAudio.playUiClick()
      setInTrackSelect(true)
      return
    }
    startFullscreen()
    setIsPaused(false)
    setIsSceneReady(false)
    setLoaderDone(false)
    setLoaderKey((prev) => prev + 1)
    racingAudio.unlock()
    racingAudio.playStartIgnition()
    setLastRunOutcome(null)
    setModeHud(INITIAL_MODE_HUD)
    setRaceSessionId((prev) => prev + 1)
    setStarted(true)
  }, [selectedMode, startFullscreen])

  const handleRestartRace = useCallback(() => {
    startFullscreen()
    setIsPaused(false)
    bankSessionProgress(modeHud, raceSessionId)
    racingAudio.unlock()
    racingAudio.playStartIgnition()
    setLastRunOutcome(null)
    setModeHud(INITIAL_MODE_HUD)
    setRaceSessionId((prev) => prev + 1)
  }, [bankSessionProgress, modeHud, raceSessionId, startFullscreen])

  const handleCycleCamera = useCallback(() => {
    setDrivingCamMode((prev) =>
      prev === 'chase' ? 'wide' : prev === 'wide' ? 'cockpit' : 'chase',
    )
  }, [])

  useEffect(() => {
    if (!loaderDone) return
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.code === 'Escape' && settingsOpen) {
        // Esc closes the dialog on top, not the pause menu under it
        racingAudio.playUiClick()
        setSettingsOpen(false)
      } else if (e.code === 'Escape' && !e.repeat && !inInventory && started) {
        racingAudio.playUiClick()
        if (modeHud.carWrecked || (selectedMode === 'race' && modeHud.raceFinished)) {
          handleReturnToLobby()
        } else {
          setIsPaused((prev) => !prev)
        }
      } else if (e.code === 'KeyM' && !e.repeat) {
        racingAudio.unlock()
        const nextMuted = racingAudio.toggleMuted()
        setSoundMuted(nextMuted)
      }
    }
    window.addEventListener('keydown', onKeyDown)
    return () => window.removeEventListener('keydown', onKeyDown)
  }, [loaderDone, inInventory, started, settingsOpen, handleReturnToLobby])

  // Auto-pause when the window loses focus or the tab is hidden mid-run
  const runOver = modeHud.carWrecked || (selectedMode === 'race' && modeHud.raceFinished)
  const withFriends = friendsRace !== null
  useEffect(() => {
    // A race with friends goes on without you, so there is nothing to pause
    if (!started || runOver || withFriends) return
    const pauseRun = () => {
      setIsPaused(true)
      // Hidden tabs stop rendering frames, so silence the engine here instead of in the game loop
      racingAudio.setDrivingActive(false)
    }
    const onVisibilityChange = () => {
      if (document.hidden) pauseRun()
    }
    window.addEventListener('blur', pauseRun)
    document.addEventListener('visibilitychange', onVisibilityChange)
    return () => {
      window.removeEventListener('blur', pauseRun)
      document.removeEventListener('visibilitychange', onVisibilityChange)
    }
  }, [started, runOver, withFriends])

  // Esc or the phone's back gesture drops out of full screen: pause rather than drive on
  useEffect(() => {
    if (!started || runOver) return
    return onFullscreenChange(() => {
      if (!isFullscreen() && wantsFullscreenRef.current) setIsPaused(true)
    })
  }, [started, runOver])

  // A phone held upright cannot fit the controls. The race holds until it is turned, and one
  // that was already under way waits on the pause menu afterwards.
  const needsRotate = isTouch && isPortrait && started
  const raceUnderway = modeHud.countdown === 0 && modeHud.elapsedSec > 1
  useEffect(() => {
    if (needsRotate && raceUnderway && !runOver) setIsPaused(true)
  }, [needsRotate, raceUnderway, runOver])

  // With friends the menu opens over a race that keeps going
  const gamePaused = friendsRace
    ? !loaderDone || !friends.raceGo
    : isPaused || !loaderDone || needsRotate

  // Drawing fewer frames is what keeps a phone cool. Nothing moves while paused, so that needs few.
  const isStill = started && loaderDone && gamePaused
  const phoneFps = isStill ? 10 : started ? Number(settings.frameRate) : 30

  // The minimap draws on a canvas, so it needs its real size: the same unit as the touch CSS
  const touchUnit = Math.max(0.86, Math.min(1.4, Math.min(window.innerWidth, window.innerHeight) / 390))
  const minimapSize = isTouch ? Math.round(96 * touchUnit) : 160

  return (
    <>
      {needsRotate && (
        <div className="rotate-prompt" role="alert">
          <span className="rotate-prompt__icon" aria-hidden="true" />
          Turn your phone sideways
        </div>
      )}

      {loaderDone && !started && !inInventory && needsInstall && (
        <button type="button" className="install-tip" onClick={() => setInstallGuide({})}>
          Play in full screen on iPhone ›
        </button>
      )}

      {installGuide && (
        <InstallGuide
          continueLabel="Play in Safari"
          onContinue={
            installGuide.start &&
            (() => {
              closeInstallGuide()
              installGuide.start?.()
            })
          }
          onClose={closeInstallGuide}
        />
      )}

      <RacingLoader
        key={loaderKey}
        isSceneReady={isSceneReady}
        minDisplayMs={started ? 750 : 1600}
        gameSubtitle={
          started
            ? `${MODE_LABELS[selectedMode].toUpperCase()} • ${activeTrack.shortName.toUpperCase()}`
            : 'STREET & TRACK SERIES'
        }
        onComplete={handleLoaderComplete}
      />

      {friendsRace && started && !friends.raceGo && (
        <div className="friends-wait" role="status">
          <strong>WAITING FOR FRIENDS</strong>
          <span>
            {friendsRace.entries
              .filter((e) => !e.isBot && !friends.room?.loadedIds.includes(e.id))
              .map((e) => e.name)
              .join(', ') || 'Starting…'}
          </span>
        </div>
      )}

      {loaderDone && !inInventory && inFriends && !started && (
        <FriendsPage
          vehicleId={equippedVehicleId}
          paintHex={myPaintHex}
          difficulty={settings.difficulty}
          initialCode={INVITE_CODE}
          onOpenInventory={handleOpenInventory}
          onBack={() => setInFriends(false)}
        />
      )}

      {loaderDone && !inInventory && !inTrackSelect && !inFriends && !started && (
        <MainMenu
          selectedMode={selectedMode}
          onSelectMode={setSelectedMode}
          selectedTrackId={selectedTrackId}
          equippedVehicleId={equippedVehicleId}
          credits={progression.credits}
          bestRecords={progression.bestRecords}
          lastRunOutcome={lastRunOutcome}
          onDismissRunOutcome={() => setLastRunOutcome(null)}
          soundMuted={soundMuted}
          onToggleSound={handleToggleSound}
          cinematicLabel={cinematicLabel}
          onOpenInventory={handleOpenInventory}
          onOpenSettings={openSettings}
          onOpenFriends={() => {
            racingAudio.playUiClick()
            setInFriends(true)
          }}
          onStart={selectedMode === 'race' ? handleStartGame : () => startOrExplain(handleStartGame)}
        />
      )}

      {loaderDone && !inInventory && inTrackSelect && !started && (
        <TrackSelectPage
          selectedTrackId={selectedTrackId}
          credits={progression.credits}
          trackRecords={progression.trackRecords}
          soundMuted={soundMuted}
          onToggleSound={handleToggleSound}
          onSelectTrack={setSelectedTrackId}
          difficulty={settings.difficulty}
          onDifficulty={(difficulty) => updateSettings({ difficulty })}
          onStartRace={(trackId) => startOrExplain(() => handleLaunchRace(trackId))}
          onBack={() => setInTrackSelect(false)}
        />
      )}

      {loaderDone && inInventory && (
        <InventoryPage
          credits={progression.credits}
          unlockedVehicles={progression.unlockedVehicles}
          equippedVehicleId={equippedVehicleId}
          previewVehicleId={previewVehicleId}
          savedColorHex={progression.vehicleColors?.[previewVehicleId] ?? null}
          unlockedColorsForPreview={progression.unlockedVehicleColors?.[previewVehicleId] ?? []}
          soundMuted={soundMuted}
          onToggleSound={handleToggleSound}
          onPreviewVehicle={setPreviewVehicleId}
          onPreviewColorChange={setPreviewColorHex}
          onSelectColor={handleSelectVehicleColor}
          onUnlockVehicle={handleUnlockVehicle}
          onEquipVehicle={handleEquipVehicle}
          onBack={() => {
            racingAudio.playUiClick()
            setInInventory(false)
          }}
        />
      )}

      {loaderDone && !inInventory && started && (
        <div
          className={`drive-hud${isTouch ? ' drive-hud--touch' : ''}${
            isTouch && settings.pedalSide === 'left' ? ' drive-hud--lefty' : ''
          }`}
          style={{ '--btn-scale': BUTTON_SCALES[settings.buttonSize] } as CSSProperties}
          data-tip={tipTarget ?? undefined}
          onClick={(e) => {
            // Drop focus after a click so Space (handbrake) never re-triggers a HUD button
            if (e.target instanceof Element) e.target.closest('button')?.blur()
          }}
        >
          <NitroSpeedOverlay />
          <div className="drive-hud__top">
            <div className="drive-hud__left-top">
              <button
                type="button"
                className="drive-hud__menu-btn"
                aria-label="Menu"
                onClick={() => {
                  racingAudio.playUiClick()
                  if (modeHud.carWrecked || (selectedMode === 'race' && modeHud.raceFinished)) {
                    handleReturnToLobby()
                  } else {
                    setIsPaused((prev) => !prev)
                  }
                }}
              >
                {isTouch ? <PauseIcon /> : 'Menu'}
              </button>
              {!isTouch && (
              <button
                type="button"
                className={`drive-hud__sound-icon-btn${
                  soundMuted ? ' drive-hud__sound-icon-btn--muted' : ''
                }`}
                onClick={handleToggleSound}
                title={soundMuted ? 'Unmute Audio [M]' : 'Mute Audio [M]'}
                aria-label={soundMuted ? 'Unmute audio' : 'Mute audio'}
                aria-pressed={soundMuted}
              >
                <SoundIcon muted={soundMuted} size={18} />
                <span className="drive-hud__sound-key">M</span>
              </button>
              )}
              {!isTouch && canFullscreen() && (
                <button
                  type="button"
                  className="drive-hud__sound-icon-btn"
                  onClick={toggleFullscreen}
                  title={fullscreenOn ? 'Leave full screen' : 'Full screen'}
                  aria-label={fullscreenOn ? 'Leave full screen' : 'Full screen'}
                  aria-pressed={fullscreenOn}
                >
                  ⛶
                </button>
              )}
            </div>

            <div className="drive-hud__mode-stats">
              {selectedMode === 'race' && (
                <>
                  <div className="drive-hud__stat-pill">
                    <span className="drive-hud__stat-label">POS</span>
                    <span className="drive-hud__stat-val">
                      <b>{modeHud.position}</b>/{modeHud.totalRacers}
                    </span>
                  </div>
                  <div className="drive-hud__stat-pill">
                    <span className="drive-hud__stat-label">
                      {activeTrack.isPointToPoint ? 'FORMAT' : 'LAP'}
                    </span>
                    <span className="drive-hud__stat-val">
                      {activeTrack.isPointToPoint ? (
                        'SPRINT'
                      ) : (
                        <>
                          <b>{modeHud.lap}</b>/{modeHud.totalLaps}
                        </>
                      )}
                    </span>
                  </div>
                  <div className="drive-hud__stat-pill">
                    <span className="drive-hud__stat-label">TIME</span>
                    <span className="drive-hud__stat-val">
                      {isTouch ? modeHud.elapsedSec.toFixed(2) : `${modeHud.elapsedSec.toFixed(1)}s`}
                    </span>
                  </div>
                  {!isTouch && (
                    <div className="drive-hud__stat-pill">
                      <span className="drive-hud__stat-label">PTS</span>
                      <span className="drive-hud__stat-val">{modeHud.score}</span>
                    </div>
                  )}
                </>
              )}

              {selectedMode === 'wrong-side' && (
                <>
                  <div className="drive-hud__stat-pill">
                    <span className="drive-hud__stat-label">NEAR MISS</span>
                    <span className="drive-hud__stat-val">{modeHud.nearMisses}</span>
                  </div>
                  <div className="drive-hud__stat-pill">
                    <span className="drive-hud__stat-label">SCORE</span>
                    <span className="drive-hud__stat-val">{modeHud.score}</span>
                  </div>
                  <div className="drive-hud__stat-pill">
                    <span className="drive-hud__stat-label">DIST</span>
                    <span className="drive-hud__stat-val">
                      {modeHud.distanceKm.toFixed(2)} KM
                    </span>
                  </div>
                </>
              )}

              {selectedMode === 'traffic-rush' && (
                <>
                  <div className="drive-hud__stat-pill">
                    <span className="drive-hud__stat-label">OVERTAKES</span>
                    <span className="drive-hud__stat-val">{modeHud.nearMisses}</span>
                  </div>
                  <div className="drive-hud__stat-pill">
                    <span className="drive-hud__stat-label">SCORE</span>
                    <span className="drive-hud__stat-val">{modeHud.score}</span>
                  </div>
                  <div className="drive-hud__stat-pill">
                    <span className="drive-hud__stat-label">DIST</span>
                    <span className="drive-hud__stat-val">
                      {modeHud.distanceKm.toFixed(2)} KM
                    </span>
                  </div>
                </>
              )}

              {selectedMode !== 'race' && (
                <div
                  className={`drive-hud__stat-pill drive-hud__damage-pill${
                    modeHud.damagePct >= 70 ? ' drive-hud__damage-pill--critical' : ''
                  }`}
                  aria-label="Vehicle Integrity"
                >
                  <span className="drive-hud__stat-label">INTEGRITY</span>
                  <span className="drive-hud__stat-val">
                    {Math.max(0, 100 - modeHud.damagePct)}%
                  </span>
                  <span className="drive-hud__damage-bar">
                    <span
                      className="drive-hud__damage-fill"
                      style={{
                        width: `${Math.max(0, 100 - modeHud.damagePct)}%`,
                        backgroundColor:
                          modeHud.damagePct >= 70
                            ? '#ef4444'
                            : modeHud.damagePct >= 35
                              ? '#f59e0b'
                              : '#22c55e',
                      }}
                    />
                  </span>
                </div>
              )}
            </div>

            <div className="drive-hud__right-top">
              <div className="drive-hud__cam-switch" role="group" aria-label="Camera View">
                <span className="drive-hud__cam-hint">CAM [C]</span>
                {CAMERA_MODES.map((cam) => (
                  <button
                    key={cam.id}
                    type="button"
                    className={`drive-hud__cam-btn${
                      drivingCamMode === cam.id ? ' drive-hud__cam-btn--active' : ''
                    }`}
                    onClick={() => {
                      racingAudio.playUiClick()
                      setDrivingCamMode(cam.id)
                    }}
                  >
                    {cam.label}
                  </button>
                ))}
              </div>
              <div className="drive-hud__mode-badge">
                {selectedMode === 'race'
                  ? `${MODE_LABELS[selectedMode]} • ${activeTrack.shortName}`
                  : MODE_LABELS[selectedMode]}
              </div>
              <div className="drive-hud__credits-pill" aria-label="Player Credits">
                <CurrencyCoinIcon size={18} className="drive-hud__coin-icon" />
                <span className="drive-hud__credits-val">
                  {progression.credits.toLocaleString()}
                  <span className="drive-hud__credits-unit">CR</span>
                </span>
              </div>
            </div>
          </div>

          {modeHud.countdown > 0 && (
            <div className="drive-hud__countdown-wrap" aria-live="assertive">
              <div className="drive-hud__countdown-pips">
                {[1, 2, 3].map((pip) => (
                  <span
                    key={pip}
                    className={`drive-hud__pip ${modeHud.countdown >= pip ? 'drive-hud__pip--lit' : ''}`}
                  />
                ))}
              </div>
              <div className="drive-hud__center-banner">{modeHud.countdown}</div>
              <div className="drive-hud__countdown-sub">
                STARTING GRID // {modeHud.totalRacers} RACERS — CINEMATIC VIEW
              </div>
            </div>
          )}

          {rewardToast && (
            <div
              key={rewardToast.id}
              className={`drive-hud__reward-toast drive-hud__reward-toast--${rewardToast.tone}`}
            >
              {rewardToast.text}
            </div>
          )}

          {selectedMode === 'race' &&
            !modeHud.raceFinished &&
            modeHud.standings.length > 0 && (
              <div className="drive-hud__standings" aria-label="Live Race Standings">
                <div className="drive-hud__standings-title">RACE STANDINGS</div>
                {modeHud.standings.map((racer) => (
                  <div
                    key={racer.id}
                    className={`drive-hud__standings-row ${racer.isPlayer ? 'drive-hud__standings-row--player' : ''}`}
                  >
                    <span className="drive-hud__standings-pos">{racer.position}</span>
                    <span
                      className="drive-hud__standings-dot"
                      style={{ backgroundColor: racer.colorHex }}
                    />
                    <span className="drive-hud__standings-name">
                      {racer.name}
                      {racer.isPlayer ? ' (YOU)' : ''}
                    </span>
                    <span className="drive-hud__standings-lap">
                      {racer.finished ? 'FIN' : `L${racer.lap}`}
                    </span>
                  </div>
                ))}
              </div>
            )}

          {selectedMode === 'race' && modeHud.raceFinished && !modeHud.carWrecked && (
            <div className="drive-hud__results-backdrop">
              <div className="drive-hud__results-card">
                <div className="drive-hud__results-kicker">
                  {activeTrack.isPointToPoint
                    ? 'POINT-TO-POINT SPRINT COMPLETE'
                    : '3-LAP CIRCUIT COMPLETE'}
                </div>
                <h2 className="drive-hud__results-title">
                  {formatOrdinal(modeHud.position)}
                </h2>
                <div className="drive-hud__results-meta">
                  <span>TIME {modeHud.elapsedSec.toFixed(2)}s</span>
                  <span>SCORE {modeHud.score.toLocaleString()} PTS</span>
                  <span>
                    WIN RATIO {computeRaceWinRatioPct(progression.bestRecords.race)}% (
                    {progression.bestRecords.race.wins}/{progression.bestRecords.race.racesPlayed})
                  </span>
                </div>

                {lastRunOutcome && (
                  <div className="drive-hud__results-payout">
                    <span className="drive-hud__results-cr">
                      +{lastRunOutcome.creditsEarned.toLocaleString()} CR EARNED
                    </span>
                    <span className="drive-hud__results-bank">
                      BANK: {lastRunOutcome.newCreditsTotal.toLocaleString()} CR
                    </span>
                    {(lastRunOutcome.newBestTime || lastRunOutcome.newBestScore) && (
                      <span className="drive-hud__results-record">
                        {lastRunOutcome.newBestTime ? 'NEW BEST TIME!' : 'NEW HIGH SCORE!'}
                      </span>
                    )}
                  </div>
                )}

                <div className="drive-hud__results-table">
                  {modeHud.standings.map((racer) => (
                    <div
                      key={racer.id}
                      className={`drive-hud__results-row ${racer.isPlayer ? 'drive-hud__results-row--player' : ''}`}
                    >
                      <span className="drive-hud__results-pos">#{racer.position}</span>
                      <span
                        className="drive-hud__standings-dot"
                        style={{ backgroundColor: racer.colorHex }}
                      />
                      <span className="drive-hud__results-name">
                        {racer.name}
                        {racer.isPlayer ? ' • YOU' : ''}
                      </span>
                      <span className="drive-hud__results-time">
                        {racer.finishTimeSec !== null
                          ? `${racer.finishTimeSec.toFixed(2)}s`
                          : activeTrack.isPointToPoint
                            ? 'RACING'
                            : `LAP ${racer.lap}/${activeTrack.laps}`}
                      </span>
                    </div>
                  ))}
                </div>

                <div className="drive-hud__results-actions">
                  <button
                    type="button"
                    className="drive-hud__results-btn drive-hud__results-btn--primary"
                    onClick={friendsRace ? handleReturnToLobby : handleRestartRace}
                  >
                    {friendsRace ? 'BACK TO ROOM' : 'RACE AGAIN'}
                  </button>
                  {!friendsRace && (
                    <button
                      type="button"
                      className="drive-hud__results-btn"
                      onClick={() => {
                        racingAudio.playUiClick()
                        handleReturnToLobby()
                      }}
                    >
                      BACK TO LOBBY
                    </button>
                  )}
                </div>
              </div>
            </div>
          )}

          {isPaused && !modeHud.carWrecked && !(selectedMode === 'race' && modeHud.raceFinished) && (
            <div className="drive-hud__results-backdrop" role="dialog" aria-label="Game Paused">
              <div className="drive-hud__results-card pause-card">
                <div className="drive-hud__results-kicker">
                  {MODE_LABELS[selectedMode]} • {activeTrack.shortName}
                  {selectedMode === 'race' && ` • ${settings.difficulty[0].toUpperCase()}${settings.difficulty.slice(1)}`}
                </div>
                <h2 className="drive-hud__results-title">{friendsRace ? 'MENU' : 'PAUSED'}</h2>
                {friendsRace && <p className="pause-note">The race is still running.</p>}
                {isTouch && (
                  <div className="pause-row">
                    <PauseButton
                      icon={<SoundIcon muted={soundMuted} size={22} />}
                      onClick={handleToggleSound}
                    >
                      Sound: {soundMuted ? 'Off' : 'On'}
                    </PauseButton>
                    <PauseButton
                      icon={<CameraIcon />}
                      onClick={() => {
                        racingAudio.playUiClick()
                        handleCycleCamera()
                      }}
                    >
                      Camera: {CAMERA_MODES.find((cam) => cam.id === drivingCamMode)?.label}
                    </PauseButton>
                    {canFullscreen() && (
                      <PauseButton icon={<FullscreenIcon />} onClick={toggleFullscreen}>
                        Full screen: {fullscreenOn ? 'On' : 'Off'}
                      </PauseButton>
                    )}
                  </div>
                )}
                <div className="pause-row">
                  <PauseButton
                    primary
                    icon={<ResumeIcon />}
                    onClick={() => {
                      racingAudio.playUiClick()
                      if (wantsFullscreenRef.current) void enterFullscreen()
                      setIsPaused(false)
                    }}
                  >
                    Resume
                  </PauseButton>
                  {!friendsRace && (
                    <PauseButton icon={<RestartIcon />} onClick={handleRestartRace}>
                      Restart
                    </PauseButton>
                  )}
                  <PauseButton icon={<SettingsIcon />} onClick={openSettings}>
                    Settings
                  </PauseButton>
                  <PauseButton
                    icon={<QuitIcon />}
                    onClick={() => {
                      racingAudio.playUiClick()
                      handleReturnToLobby()
                    }}
                  >
                    {friendsRace ? 'Leave race' : 'Quit game'}
                  </PauseButton>
                </div>
              </div>
            </div>
          )}

          {modeHud.carWrecked && (
            <div className="drive-hud__results-backdrop drive-hud__gameover-backdrop">
              <div className="drive-hud__results-card drive-hud__gameover-card">
                <div className="drive-hud__results-kicker drive-hud__gameover-kicker">
                  CAR DESTROYED • 100% DAMAGE
                </div>
                <h2 className="drive-hud__results-title drive-hud__gameover-title">
                  WASTED
                </h2>
                <div className="drive-hud__results-meta">
                  <span>TIME {modeHud.elapsedSec.toFixed(2)}s</span>
                  <span>DIST {modeHud.distanceKm.toFixed(2)} KM</span>
                  <span>SCORE {modeHud.score.toLocaleString()} PTS</span>
                  {selectedMode !== 'race' && (
                    <span>
                      {selectedMode === 'wrong-side' ? 'NEAR MISS' : 'OVERTAKES'}{' '}
                      {modeHud.nearMisses}
                    </span>
                  )}
                </div>

                <div className="drive-hud__results-actions">
                  <button
                    type="button"
                    className="drive-hud__results-btn drive-hud__results-btn--primary"
                    onClick={handleRestartRace}
                  >
                    TRY AGAIN
                  </button>
                  <button
                    type="button"
                    className="drive-hud__results-btn"
                    onClick={() => {
                      racingAudio.playUiClick()
                      handleReturnToLobby()
                    }}
                  >
                    BACK TO LOBBY
                  </button>
                </div>
              </div>
            </div>
          )}

          {isTouch && !gamePaused && !isPaused && !runOver && (
            <TouchControls onGrid={modeHud.countdown > 0} autoGas={autoGas} />
          )}

          {!tutorialDone && !runOver && (
            <Tutorial
              active={!gamePaused && !isPaused && !settingsOpen && modeHud.countdown === 0}
              isTouch={isTouch}
              autoGas={autoGas}
              onTarget={setTipTarget}
              onFinish={finishTutorial}
            />
          )}

          <div className="drive-hud__bottom-stack">
            <div className="drive-hud__gauges">
              <div className="drive-hud__gauges-left">
                <MinimapRadar size={minimapSize} />
              </div>

              <div className="drive-hud__key-hints" aria-label="Driving Controls">
                <div className="drive-hud__key-item">
                  <kbd className="drive-hud__kbd">W</kbd>
                  <span className="drive-hud__key-label">Drive</span>
                </div>
                <div className="drive-hud__key-item">
                  <span className="drive-hud__key-group">
                    <kbd className="drive-hud__kbd">A</kbd>
                    <kbd className="drive-hud__kbd">D</kbd>
                  </span>
                  <span className="drive-hud__key-label">Steer</span>
                </div>
                <div className="drive-hud__key-item">
                  <kbd className="drive-hud__kbd">S</kbd>
                  <span className="drive-hud__key-label">Brake</span>
                </div>
                <div className="drive-hud__key-item">
                  <kbd className="drive-hud__kbd drive-hud__kbd--wide">Space</kbd>
                  <span className="drive-hud__key-label">Drift</span>
                </div>
                <div className="drive-hud__key-item">
                  <kbd className="drive-hud__kbd drive-hud__kbd--wide">Shift</kbd>
                  <span className="drive-hud__key-label">Nitro</span>
                </div>
                <div className="drive-hud__key-item">
                  <kbd className="drive-hud__kbd">C</kbd>
                  <span className="drive-hud__key-label">Camera</span>
                </div>
                <div className="drive-hud__key-item">
                  <kbd className="drive-hud__kbd">R</kbd>
                  <span className="drive-hud__key-label">Reset</span>
                </div>
                <div className="drive-hud__key-item">
                  <kbd className="drive-hud__kbd drive-hud__kbd--wide">Esc</kbd>
                  <span className="drive-hud__key-label">Menu</span>
                </div>
              </div>

              <div className="drive-hud__gauges-right">
                <ComboHud />
                {driftDeg > 0 && (
                  <div className="drive-hud__drift">DRIFT {driftDeg}°</div>
                )}
                <NitroMeter title={isTouch ? 'N2O / NITRO' : undefined} />
                {isTouch ? (
                  <TouchSpeedometer />
                ) : (
                  <SpeedometerGauge modeLabel={MODE_LABELS[selectedMode]} size={236} />
                )}
              </div>
            </div>
          </div>
        </div>
      )}

      {settingsOpen && (
        <SettingsPanel
          settings={settings}
          onChange={updateSettings}
          soundMuted={soundMuted}
          onToggleSound={handleToggleSound}
          isTouch={isTouch}
          autoGas={autoGas}
          onToggleAutoGas={toggleAutoGas}
          tutorialDone={tutorialDone}
          onReplayTutorial={replayTutorial}
          onClose={() => setSettingsOpen(false)}
        />
      )}

      <Canvas
        shadows
        frameloop={IS_PHONE ? 'never' : 'always'}
        gl={IS_PHONE ? { powerPreference: 'default' } : undefined}
        dpr={graphics.dpr}
        camera={{ position: [-122, 2.2, 156], fov: 46, near: 0.2, far: 1000 }}
      >
        {IS_PHONE && <FrameLimiter fps={phoneFps} />}
        <Suspense fallback={null}>
          {inInventory ? (
            <GarageShowroom
              previewVehicleId={previewVehicleId}
              previewColorHex={previewColorHex}
              shadowMapSize={graphics.shadowMapSize}
            />
          ) : (
            <Physics
              key={sceneTrackId}
              timeStep="vary"
              gravity={[0, -9.81, 0]}
              paused={gamePaused}
            >
              <GameScene
                key={sceneTrackId}
                trackId={sceneTrackId}
                vehicleId={equippedVehicleId}
                playerPaintHex={progression.vehicleColors?.[equippedVehicleId] ?? null}
                selectedMode={selectedMode}
                friendsRace={friendsRace}
                started={started}
                paused={gamePaused}
                raceSessionId={raceSessionId}
                cameraMode={drivingCamMode}
                onCycleCamera={handleCycleCamera}
                onReady={handleSceneReady}
                onCinematicChange={setCinematicLabel}
                onTelemetryChange={handleTelemetryChange}
                onModeHudChange={handleModeHudChange}
                difficulty={settings.difficulty}
                driveHelp={settings.driveHelp}
                shadowMapSize={graphics.shadowMapSize}
              />
            </Physics>
          )}
        </Suspense>
      </Canvas>
    </>
  )
}

export default App
