import { memo, useEffect, useMemo, useRef, useState } from 'react'
import { useFrame, useThree } from '@react-three/fiber'
import { useGLTF } from '@react-three/drei'
import {
  CoefficientCombineRule,
  ConvexHullCollider,
  RigidBody,
  useRapier,
  type RapierRigidBody,
} from '@react-three/rapier'
import {
  AmbientLight,
  Box3,
  CatmullRomCurve3,
  Euler,
  Fog,
  HemisphereLight,
  Mesh,
  Object3D,
  PointLight,
  Quaternion,
  Vector3,
} from 'three'
import type { ModeHudState, RacerStanding } from '../App'
import type { GameModeId } from './MainMenu'
import { DEFAULT_TRACK_ID, TRACK_BY_ID, type TrackConfig, type TrackId } from '../data/tracks'
import { VEHICLE_BY_ID, VEHICLES, type VehicleId } from '../data/vehicles'
import { raceSeconds, reportCar, reportFinish, type FriendsRace } from '../net/friends'
import { consumeTouchReset, readMergedDriveInput } from '../utils/driveControls'
import { computeGearAndRpm, liveHudTelemetry } from '../utils/hudTelemetry'
import {
  activatePadBoost,
  createNitroState,
  grantNitroCharge,
  resetNitroState,
  stepNitroSystem,
} from '../utils/nitroSystem'
import {
  DEFAULT_COMBO_CONFIG,
  breakComboOnCrash,
  createComboState,
  registerComboEvent,
  resetComboState,
  stepComboAndDrift,
} from '../utils/comboSystem'
import { computeVehicleDynamics } from '../utils/vehiclePhysics'
import type { AiDifficulty } from '../utils/vehiclePhysics'
import {
  grippedYawRate,
  steeringStrength,
  stepSteering,
} from '../utils/carHandling'
import {
  awayFromRail,
  blendYawRate,
  computeDriveHelp,
  measureRoad,
  slideAlongRail,
  type DriveHelpLevel,
  type RoadShape,
} from '../utils/driveHelp'
import { buildVehicleLightsRig, updateVehicleLightsMaterials } from '../utils/carLights'
import { racingAudio } from '../utils/racingAudio'
import { TrackBoostPads, type BoostPadConfig } from './BoostPad'
import { DriftEffects, type DriftEmitState } from './DriftEffects'
import { NitroTailFlames, NitroTrailParticles, type NitroEmitState } from './NitroEffects'
import { VehicleLights } from './VehicleLights'
import {
  ImpactSparks,
  InteractiveStreetPoles,
  type SparkBurstRequest,
  type StreetPoleKind,
  type StreetPoleSpawn,
} from './InteractiveProps'
import { TrackRoadSigns, type RoadSignPlacementContext } from './RoadSigns'
import { RealisticSky } from './RealisticSky'
import { DAY_HDRI_URL, SceneEnvironment } from './SceneEnvironment'
import { TrackObstacles } from './TrackObstacles'
import {
  charWreckedCar,
  disposeCarDamageRig,
  prepareDamageableCar,
  resetCarDamage,
} from '../utils/carDamage'
import { BIKER_MODEL_URL, SeatedDriver } from './scene/SeatedDriver'
import { CINEMATIC_SHOTS, SHOT_DURATION_SEC } from './scene/cinematicShots'
import { CarExplosionEffect, type CarExplosionState } from './scene/CarExplosionEffect'
import { ClassicMap } from './scene/ClassicMap'
import { FriendsCars } from './scene/FriendsCars'
import { ModeTrafficVehicles, type TrafficRuntimeState } from './scene/TrafficCars'
import { RACE_COUNTDOWN_STEP_SEC, RACE_COUNTDOWN_TOTAL_SEC, RACE_TOTAL_LAPS, WORLD_UP } from './scene/sceneConstants'
import { TRACK_PROGRESS_SEGMENTS, getGridPlaces, getGridProgressSlots, projectTrackProgress, wrappedProgressOffset } from './scene/trackMath'
import { TunnelAtmosphereController } from './scene/TunnelAtmosphere'
import { getColliderSurface } from './scene/colliderSurfaces'
import { getVehicleGeometryHulls } from './scene/vehicleHulls'
import { holdWheelsToRoad, sampleVehicleGroundSurface } from './scene/groundSampling'
import { triggerWorldImpactDamage } from './scene/impactDamage'

const DUSK_SUN_OFFSET: [number, number, number] = [82, 46, 62]
const DAY_SUN_OFFSET: [number, number, number] = [65, 110, 75]

export type DrivingCameraMode = 'chase' | 'wide' | 'cockpit'
useGLTF.preload(TRACK_BY_ID[DEFAULT_TRACK_ID].modelUrl)
useGLTF.preload(BIKER_MODEL_URL)
for (const vehicle of VEHICLES) {
  useGLTF.preload(vehicle.modelUrl)
}

interface HeroDriveVehicleProps {
  track: TrackConfig
  vehicleId: VehicleId
  playerPaintHex?: string | null
  selectedMode: GameModeId
  friendsRace: FriendsRace | null
  started: boolean
  paused?: boolean
  driveHelp: DriveHelpLevel
  raceSessionId: number
  cameraMode: DrivingCameraMode
  onCycleCamera: () => void
  trackCurveRef: React.RefObject<CatmullRomCurve3 | null>
  splineProgressRef: React.RefObject<number>
  playerRaceProgressRef: React.RefObject<number>
  playerWorldPosRef: React.RefObject<{ x: number; y: number; z: number }>
  driftEmitRef: React.RefObject<DriftEmitState>
  nitroEmitRef: React.RefObject<NitroEmitState>
  pendingBoostPadQueueRef: React.RefObject<BoostPadConfig[]>
  trafficStatesRef: React.RefObject<TrafficRuntimeState[]>
  racePausedRef: React.RefObject<boolean>
  sparkQueueRef: React.RefObject<SparkBurstRequest[]>
  explosionRef: React.RefObject<CarExplosionState>
  wreckSlowMoRef: React.RefObject<boolean>
  pendingPoleSmashRef: React.RefObject<
    Array<{ kind: StreetPoleKind; pos: [number, number, number]; speed: number }>
  >
  sunLightRef: React.RefObject<Object3D | null>
  sunTarget: Object3D
  onCinematicChange: (label: string) => void
  onTelemetryChange: (speedKmh: number, driftDegrees: number) => void
  onModeHudChange: (state: ModeHudState) => void
}

function HeroDriveVehicle({
  track,
  vehicleId,
  playerPaintHex = null,
  selectedMode,
  friendsRace,
  started,
  paused = false,
  driveHelp,
  raceSessionId,
  cameraMode,
  onCycleCamera,
  trackCurveRef,
  splineProgressRef,
  playerRaceProgressRef,
  playerWorldPosRef,
  driftEmitRef,
  nitroEmitRef,
  pendingBoostPadQueueRef,
  trafficStatesRef,
  racePausedRef,
  sparkQueueRef,
  explosionRef,
  wreckSlowMoRef,
  pendingPoleSmashRef,
  sunLightRef,
  sunTarget,
  onCinematicChange,
  onTelemetryChange,
  onModeHudChange,
}: HeroDriveVehicleProps) {
  const { rapier, world } = useRapier()
  const vehicle = VEHICLE_BY_ID[vehicleId]
  const dynamics = useMemo(() => computeVehicleDynamics(vehicle), [vehicle])
  const { scene } = useGLTF(vehicle.modelUrl)

  const { damageRig, lightsRig, displayScene, groundOffsetY, parts, hulls, cockpitAnchor } = useMemo(() => {
    const rig = prepareDamageableCar(
      scene,
      playerPaintHex
        ? {
            primaryMat: vehicle.paintMaterial,
            primaryHex: playerPaintHex,
          }
        : undefined,
    )
    const clonedRoot = rig.rootScene
    const lights = buildVehicleLightsRig(clonedRoot, rig.clonedMaterials)

    const found: {
      fl?: Object3D
      fr?: Object3D
      rl?: Object3D
      rr?: Object3D
      steeringWheel?: Object3D
    } = {}

    const glassBox = new Box3()
    const childBox = new Box3()

    clonedRoot.traverse((obj) => {
      if (obj instanceof Mesh) {
        const m = Array.isArray(obj.material) ? obj.material[0] : obj.material
        if (m?.name === 'Glass') {
          obj.geometry.computeBoundingBox()
          if (obj.geometry.boundingBox) {
            childBox.copy(obj.geometry.boundingBox).applyMatrix4(obj.matrixWorld)
            glassBox.union(childBox)
          }
        }
      }
      if (obj.name === 'Wheel_FL') {
        obj.rotation.order = 'YXZ'
        found.fl = obj
      } else if (obj.name === 'Wheel_FR') {
        obj.rotation.order = 'YXZ'
        found.fr = obj
      } else if (obj.name === 'Wheel_RL') {
        found.rl = obj
      } else if (obj.name === 'Wheel_RR') {
        found.rr = obj
      } else if (obj.name === 'Steering_Wheel') {
        found.steeringWheel = obj
      }
    })

    const box = new Box3().setFromObject(clonedRoot)
    const offset = Number.isFinite(box.min.y) ? -box.min.y : 0

    // Measure steering wheel & windshield vertical center for wide inside-car POV
    const swLocal = new Vector3(vehicle.driverSeat.position[0], 0.78, 0.2)
    if (found.steeringWheel) {
      found.steeringWheel.getWorldPosition(swLocal)
    }
    const eyeY = !glassBox.isEmpty()
      ? glassBox.min.y + (glassBox.max.y - glassBox.min.y) * 0.44
      : swLocal.y + 0.3

    return {
      damageRig: rig,
      lightsRig: lights,
      displayScene: clonedRoot,
      groundOffsetY: offset,
      parts: found,
      hulls: getVehicleGeometryHulls(scene),
      cockpitAnchor: new Vector3(swLocal.x, eyeY, swLocal.z - 0.18),
    }
  }, [scene, vehicle, playerPaintHex])

  useEffect(() => {
    return () => {
      racingAudio.setDrivingActive(false)
      disposeCarDamageRig(damageRig)
    }
  }, [damageRig])

  const bodyRef = useRef<RapierRigidBody>(null)
  const playerVisualRef = useRef<Object3D>(null)
  const autoColliderRef = useRef<RapierRigidBody>(null)
  const autoCarRef = useRef<Object3D>(null)
  const suspensionGroupRef = useRef<Object3D>(null)
  const poseRef = useRef({
    x: track.spawnFallback[0],
    y: track.spawnFallback[1] + groundOffsetY,
    z: track.spawnFallback[2],
    yaw: Math.PI / 2,
  })
  const smoothYawRef = useRef<number | null>(null)
  const camYawRef = useRef(Math.PI / 2)
  const driftBlendRef = useRef(0)
  const smoothChasePivotRef = useRef(
    new Vector3(track.spawnFallback[0], track.spawnFallback[1], track.spawnFallback[2]),
  )
  const autoDriftSlipRef = useRef(0)
  const steerAngleRef = useRef(0)
  /** Steering position (-1..1) before it is shaped into a wheel angle */
  const steerPositionRef = useRef(0)
  const wheelVisualSteerRef = useRef(0)
  const wheelSpinRef = useRef(0)
  const bodyRollRef = useRef(0)
  const bodyPitchRef = useRef(0)
  const rampPitchRef = useRef(0)
  const curbRollRef = useRef(0)
  const visualSinkRef = useRef(0)
  const airTimeRef = useRef(0)
  const isAirborneRef = useRef(false)
  const autoYRef = useRef(0.1)
  const autoVyRef = useRef(0)
  const autoAirborneRef = useRef(false)
  const impactShakeRef = useRef(0)
  const lastCrashSparkRef = useRef(-10)
  const shotIndexRef = useRef(0)
  const shotTimerRef = useRef(0)
  const smoothLookRef = useRef(new Vector3(-130, 1, 153))
  const currentSpeedRef = useRef(0)
  const lastCmdSpeedRef = useRef(0)
  const rpmRef = useRef(0.95)
  const gearRef = useRef('1')
  const lastCountdownPipRef = useRef(0)
  const passHornRef = useRef<
    Map<
      string,
      {
        prevFwdDot: number
        cooldownUntil: number
        /** Car has been clearly ahead of the player, so passing it can score */
        wasAhead: boolean
        /** Contact with this car blocks scoring until this tracker time */
        contactUntil: number
      }
    >
  >(new Map())
  const velXZRef = useRef({ x: 0, z: 0 })
  const lastReportedRef = useRef({ speed: -1, drift: -1 })
  const headingRef = useRef(Math.PI / 2)
  const needsGridSnapRef = useRef(false)
  const carImpactPreserveRef = useRef<{
    fwdSpeed: number
    pushVx: number
    pushVz: number
    yawKick: number
    until: number
  } | null>(null)
  const nitroStateRef = useRef(createNitroState())
  const comboStateRef = useRef(createComboState())
  const brakingActiveRef = useRef(false)
  const reversingActiveRef = useRef(false)
  const nitroTailRef = useRef<{ active: boolean; strength: number }>({ active: false, strength: 0 })
  const keysRef = useRef<Record<string, boolean>>({})
  const resetRequestedRef = useRef(false)
  const resetReadyAtRef = useRef(0)
  const ccdOffFramesRef = useRef(0)
  const lastDamageTimeRef = useRef(-10)
  const wreckElapsedRef = useRef(0)
  const modeTrackerRef = useRef({
    elapsed: 0,
    distanceMeters: 0,
    score: 0,
    nearMisses: 0,
    lap: 1,
    cumulativeProgress: 0,
    lastCurveT: 0.976,
    bannerTimer: 0,
    bannerText: null as string | null,
    bannerSeq: 0,
    lastEmitTime: 0,
    raceFinished: false,
    damagePct: 0,
    carWrecked: false,
    finishTimeSec: null as number | null,
    bestFinishPos: 1,
  })
  const curveSamplesRef = useRef<Vector3[] | null>(null)
  const roadShapeRef = useRef<RoadShape | null>(null)
  const finishReportedRef = useRef(false)

  // Reusable scratch vectors to avoid per-frame allocations
  const scratchPos = useMemo(() => new Vector3(), [])
  const scratchTangent = useMemo(() => new Vector3(), [])
  const scratchNextTangent = useMemo(() => new Vector3(), [])
  const scratchRight = useMemo(() => new Vector3(), [])
  const scratchViewDir = useMemo(() => new Vector3(), [])
  const scratchScreenRight = useMemo(() => new Vector3(), [])
  const scratchCamPos = useMemo(() => new Vector3(), [])
  const scratchLookTarget = useMemo(() => new Vector3(), [])
  const scratchEuler = useMemo(() => new Euler(0, 0, 0, 'YXZ'), [])
  const scratchQuat = useMemo(() => new Quaternion(), [])
  const cockpitSuspEuler = useMemo(() => new Euler(0, 0, 0, 'YXZ'), [])
  const cockpitSuspQuat = useMemo(() => new Quaternion(), [])
  const startedRef = useRef(started)
  startedRef.current = started
  const pausedRef = useRef(paused)
  pausedRef.current = paused
  const onCycleCameraRef = useRef(onCycleCamera)
  onCycleCameraRef.current = onCycleCamera

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      keysRef.current[e.code] = true
      if (e.code === 'KeyC' && !e.repeat && startedRef.current) {
        onCycleCameraRef.current()
      }
      if (
        e.code === 'KeyR' &&
        !e.repeat &&
        !e.metaKey &&
        !e.ctrlKey &&
        startedRef.current &&
        !pausedRef.current
      ) {
        resetRequestedRef.current = true
      }
    }
    // Keyup never arrives while another window has focus, so release everything on blur
    const releaseKeys = () => {
      keysRef.current = {}
    }
    const onKeyUp = (e: KeyboardEvent) => {
      keysRef.current[e.code] = false
    }
    window.addEventListener('keydown', onKeyDown)
    window.addEventListener('keyup', onKeyUp)
    window.addEventListener('blur', releaseKeys)
    return () => {
      window.removeEventListener('keydown', onKeyDown)
      window.removeEventListener('keyup', onKeyUp)
      window.removeEventListener('blur', releaseKeys)
    }
  }, [])

  // Moves the car instantly. Continuous collision detection has to be off for the next steps,
  // otherwise it drags a fast-moving car back to where it was.
  const teleportBody = (rb: RapierRigidBody, x: number, y: number, z: number, yaw: number) => {
    rb.enableCcd(false)
    ccdOffFramesRef.current = 3
    rb.setTranslation({ x, y, z }, true)
    scratchEuler.set(0, yaw, 0)
    scratchQuat.setFromEuler(scratchEuler)
    rb.setRotation(
      { x: scratchQuat.x, y: scratchQuat.y, z: scratchQuat.z, w: scratchQuat.w },
      true,
    )
    rb.setLinvel({ x: 0, y: 0, z: 0 }, true)
  }

  // Sync initial pose when toggling between cinematic autopilot and playable drive
  useEffect(() => {
    if (!started) {
      resetCarDamage(damageRig)
      wreckSlowMoRef.current = false
      wreckElapsedRef.current = 0
      modeTrackerRef.current.carWrecked = false
      modeTrackerRef.current.damagePct = 0
      modeTrackerRef.current.raceFinished = false
      racingAudio.setDrivingActive(false)
      shotTimerRef.current = 0
      rpmRef.current = 2.4
      gearRef.current = '2'
      smoothYawRef.current = null
      autoDriftSlipRef.current = 0
      autoYRef.current = 0.1
      autoVyRef.current = 0
      autoAirborneRef.current = false
      rampPitchRef.current = 0
      curbRollRef.current = 0
      visualSinkRef.current = 0
      lastCmdSpeedRef.current = 0
      airTimeRef.current = 0
      isAirborneRef.current = false
      racePausedRef.current = false
      onCinematicChange(CINEMATIC_SHOTS[shotIndexRef.current].label)
    } else {
      const curve = trackCurveRef.current
      if (selectedMode === 'race' && curve) {
        // Line up at the back of the staggered grid, or with friends at the place the server gave
        const places = getGridPlaces(curve.getLength(), track)
        const gridPlace = friendsRace
          ? Math.max(0, friendsRace.entries.findIndex((e) => e.id === friendsRace.myId))
          : places.length - 1
        const totalRacers = friendsRace?.entries.length ?? 5
        const { progress: gridT, lane } = places[gridPlace]
        const gridPt = curve.getPointAt(gridT)
        const gridTan = curve.getTangentAt(gridT).normalize()
        const gridLeft = new Vector3().crossVectors(WORLD_UP, gridTan).normalize()
        gridPt.addScaledVector(gridLeft, lane)
        const gridYaw = Math.atan2(gridTan.x, gridTan.z)

        poseRef.current = {
          x: gridPt.x,
          y: gridPt.y + groundOffsetY,
          z: gridPt.z,
          yaw: gridYaw,
        }
        const initProgress = wrappedProgressOffset(gridT, track.startLineT)
        splineProgressRef.current = gridT
        playerRaceProgressRef.current = initProgress
        headingRef.current = gridYaw
        currentSpeedRef.current = 0
        velXZRef.current = { x: 0, z: 0 }
        racePausedRef.current = true
        modeTrackerRef.current = {
          elapsed: 0,
          distanceMeters: 0,
          score: 0,
          nearMisses: 0,
          lap: 1,
          cumulativeProgress: initProgress,
          lastCurveT: gridT,
          bannerTimer: 0,
          bannerText: null,
          bannerSeq: 0,
          lastEmitTime: -1,
          raceFinished: false,
          damagePct: 0,
          carWrecked: false,
          finishTimeSec: null,
          bestFinishPos: gridPlace + 1,
        }
        onModeHudChange({
          countdown: 1,
          lap: 1,
          totalLaps: RACE_TOTAL_LAPS,
          position: gridPlace + 1,
          totalRacers,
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
        })
      } else {
        const yaw = poseRef.current.yaw
        headingRef.current = yaw
        velXZRef.current = {
          x: Math.sin(yaw) * currentSpeedRef.current,
          z: Math.cos(yaw) * currentSpeedRef.current,
        }
        racePausedRef.current = false
        modeTrackerRef.current = {
          elapsed: 0,
          distanceMeters: 0,
          score: 0,
          nearMisses: 0,
          lap: 1,
          cumulativeProgress: 0,
          lastCurveT: splineProgressRef.current,
          bannerTimer: 1.4,
          bannerText:
            selectedMode === 'wrong-side' ? 'WRONG SIDE • DODGE TRAFFIC!' : 'HIGHWAY RUSH!',
          bannerSeq: 1,
          lastEmitTime: -1,
          raceFinished: false,
          damagePct: 0,
          carWrecked: false,
          finishTimeSec: null,
          bestFinishPos: 1,
        }
        onModeHudChange({
          countdown: 0,
          lap: 1,
          totalLaps: RACE_TOTAL_LAPS,
          position: 1,
          totalRacers: 1,
          score: 0,
          nearMisses: 0,
          distanceKm: 0,
          elapsedSec: 0,
          bannerText: modeTrackerRef.current.bannerText,
          bannerSeq: modeTrackerRef.current.bannerSeq,
          raceFinished: false,
          damagePct: 0,
          carWrecked: false,
          bestCombo: 1,
          standings: [],
        })
      }
      resetRequestedRef.current = false
      resetReadyAtRef.current = 0
      // Reset ramp & stunt state on mode start or race restart
      needsGridSnapRef.current = selectedMode === 'race'
      lastDamageTimeRef.current = -10
      wreckElapsedRef.current = 0
      wreckSlowMoRef.current = false
      if (bodyRef.current?.isValid() && selectedMode === 'race') {
        const p = poseRef.current
        teleportBody(bodyRef.current, p.x, p.y, p.z, p.yaw)
        needsGridSnapRef.current = false
      }
      rampPitchRef.current = 0
      curbRollRef.current = 0
      visualSinkRef.current = 0
      lastCmdSpeedRef.current = 0
      airTimeRef.current = 0
      isAirborneRef.current = false
      driftBlendRef.current = 0
      steerPositionRef.current = 0
      carImpactPreserveRef.current = null
      camYawRef.current = poseRef.current.yaw
      smoothChasePivotRef.current.set(
        poseRef.current.x,
        poseRef.current.y - groundOffsetY,
        poseRef.current.z,
      )
      impactShakeRef.current = 0
      pendingPoleSmashRef.current = []
      resetCarDamage(damageRig)
      resetNitroState(nitroStateRef.current, dynamics.nitroConfig)
      resetComboState(comboStateRef.current)
      brakingActiveRef.current = false
      reversingActiveRef.current = false
      nitroTailRef.current.active = false
      nitroTailRef.current.strength = 0
      if (nitroEmitRef.current) nitroEmitRef.current.active = false
      pendingBoostPadQueueRef.current = []
      liveHudTelemetry.nitro = {
        percent: 100,
        active: false,
        fromPad: false,
        cooldown: false,
        emptyFlash: false,
        strength: 0,
        gainFlash: 0,
      }
      liveHudTelemetry.combo = {
        multiplier: 1,
        timerRatio: 0,
        activeDriftPts: 0,
        actionLabel: null,
      }
      rpmRef.current = 0.95
      gearRef.current = '1'
      liveHudTelemetry.player = {
        x: poseRef.current.x,
        z: poseRef.current.z,
        yaw: poseRef.current.yaw,
        speedKmh: 0,
        gear: '1',
        rpm: 0.95,
        driftDeg: 0,
      }
      lastReportedRef.current = { speed: -1, drift: -1 }
      lastCountdownPipRef.current = 0
      passHornRef.current.clear()
    }
  }, [
    started,
    selectedMode,
    friendsRace,
    raceSessionId,
    groundOffsetY,
    damageRig,
    trackCurveRef,
    splineProgressRef,
    playerRaceProgressRef,
    racePausedRef,
    onCinematicChange,
    onModeHudChange,
  ])

  useFrame((state, rawDelta) => {
    const trackCurve = trackCurveRef.current
    if (!trackCurve) return

    if (startedRef.current && pausedRef.current) {
      racingAudio.setDrivingActive(false)
      return
    }

    const rawDt = Math.min(0.05, rawDelta)
    wreckSlowMoRef.current = modeTrackerRef.current.carWrecked
    const dt = modeTrackerRef.current.carWrecked ? rawDt * 0.28 : rawDt
    let targetRoll = 0
    let targetPitch = 0
    let driftIntensity = 0
    let moveYaw = poseRef.current.yaw

    if (!started) {
      // --- MENU AUTOPILOT WITH DRIFT SLIP, COUNTER-STEER & BODY ROLL ---
      const carObj = autoCarRef.current
      if (!carObj) return
      // Refs keep pointing at removed bodies until their replacement mounts, and touching a
      // removed body crashes the physics engine
      const autoBody = autoColliderRef.current?.isValid() ? autoColliderRef.current : undefined

      const curveLen = trackCurve.getLength()
      const t = trackCurve.closed
        ? splineProgressRef.current % 1
        : Math.max(0, Math.min(0.97, splineProgressRef.current))
      const tLook = trackCurve.closed ? (t + 0.016) % 1 : Math.min(0.995, t + 0.016)
      trackCurve.getTangentAt(t, scratchTangent).normalize()
      trackCurve.getTangentAt(tLook, scratchNextTangent).normalize()

      const turnCross =
        scratchTangent.x * scratchNextTangent.z - scratchTangent.z * scratchNextTangent.x
      const cornerFactor = Math.min(1, Math.abs(turnCross) * 6.5)
      const targetSpeed = 37 - cornerFactor * 16 // 21..37 m/s (~75-133 km/h showcase sweep across gears 2-4)
      const prevSpeed = currentSpeedRef.current
      currentSpeedRef.current +=
        (targetSpeed - currentSpeedRef.current) * (1 - Math.exp(-4 * dt))
      const accel = (currentSpeedRef.current - prevSpeed) / Math.max(dt, 0.001)

      const rawNextT = t + (currentSpeedRef.current * dt) / curveLen
      const nextT = trackCurve.closed
        ? rawNextT % 1
        : rawNextT >= 0.96
          ? 0.02
          : rawNextT
      splineProgressRef.current = nextT

      trackCurve.getPointAt(nextT, scratchPos)
      trackCurve.getTangentAt(nextT, scratchTangent).normalize()

      const pathYaw = Math.atan2(scratchTangent.x, scratchTangent.z)
      if (smoothYawRef.current === null) {
        smoothYawRef.current = pathYaw
      } else {
        let diff = pathYaw - smoothYawRef.current
        while (diff > Math.PI) diff -= Math.PI * 2
        while (diff < -Math.PI) diff += Math.PI * 2
        smoothYawRef.current += diff * (1 - Math.exp(-10 * dt))
      }

      // Kick tail sideways around corners for realistic drifting motion
      const desiredSlip = cornerFactor > 0.08 ? -Math.sign(turnCross) * cornerFactor * 0.42 : 0
      autoDriftSlipRef.current +=
        (desiredSlip - autoDriftSlipRef.current) * (1 - Math.exp(-5.5 * dt))

      const carYaw = smoothYawRef.current + autoDriftSlipRef.current
      moveYaw = smoothYawRef.current

      // Follow drivable road, sidewalk & ramp surface height cleanly (ignoring track barriers)
      const fwdXAuto = Math.sin(carYaw)
      const fwdZAuto = Math.cos(carYaw)
      const leftXAuto = Math.cos(carYaw)
      const leftZAuto = -Math.sin(carYaw)
      const autoSample = sampleVehicleGroundSurface(
        world,
        rapier,
        autoBody,
        scratchPos.x,
        scratchPos.z,
        autoYRef.current,
        fwdXAuto,
        fwdZAuto,
        leftXAuto,
        leftZAuto,
      )
      const frontGY = autoSample.frontY > -900 ? autoSample.frontY : 0.1
      const rearGY = autoSample.rearY > -900 ? autoSample.rearY : 0.1
      const supportY = autoSample.hasHit ? autoSample.physicsSupportY : 0.1
      const onAutoRamp = autoSample.onRamp
      curbRollRef.current +=
        (autoSample.curbRollRad - curbRollRef.current) * (1 - Math.exp(-16 * dt))
      visualSinkRef.current +=
        (autoSample.visualSinkOffset - visualSinkRef.current) * (1 - Math.exp(-16 * dt))

      // Grounded ramp/road tracking in autopilot (zero artificial jump pop or flips)
      if (autoYRef.current > supportY + 0.14) {
        autoAirborneRef.current = true
        autoVyRef.current -= (16 + currentSpeedRef.current * 0.25) * dt
        autoYRef.current += autoVyRef.current * dt
        if (autoYRef.current <= supportY) {
          autoYRef.current = supportY
          autoVyRef.current = 0
          autoAirborneRef.current = false
          bodyPitchRef.current += 0.065
        }
        const dropPitch = Math.max(-0.22, Math.min(0.24, -autoVyRef.current * 0.025))
        rampPitchRef.current += (dropPitch - rampPitchRef.current) * (1 - Math.exp(-8 * dt))
      } else {
        autoAirborneRef.current = false
        autoVyRef.current = 0
        autoYRef.current += (supportY - autoYRef.current) * (1 - Math.exp(-26 * dt))
        const slopeAngle = Math.max(-0.46, Math.min(0.46, Math.atan2(frontGY - rearGY, 3.0)))
        const targetSlopePitch = onAutoRamp ? -slopeAngle : 0
        rampPitchRef.current +=
          (targetSlopePitch - rampPitchRef.current) * (1 - Math.exp(-14 * dt))
      }

      scratchPos.y = autoYRef.current
      carObj.position.set(scratchPos.x, scratchPos.y + groundOffsetY, scratchPos.z)
      carObj.rotation.order = 'YXZ'
      carObj.rotation.set(0, carYaw, 0)

      if (autoBody) {
        scratchEuler.set(0, carYaw, 0)
        scratchQuat.setFromEuler(scratchEuler)
        autoBody.setNextKinematicTranslation({
          x: scratchPos.x,
          y: scratchPos.y + groundOffsetY,
          z: scratchPos.z,
        })
        autoBody.setNextKinematicRotation({
          x: scratchQuat.x,
          y: scratchQuat.y,
          z: scratchQuat.z,
          w: scratchQuat.w,
        })
      }

      poseRef.current = {
        x: scratchPos.x,
        y: scratchPos.y + groundOffsetY,
        z: scratchPos.z,
        yaw: carYaw,
      }
      playerWorldPosRef.current.x = scratchPos.x
      playerWorldPosRef.current.y = scratchPos.y
      playerWorldPosRef.current.z = scratchPos.z
      nitroTailRef.current.active = false
      nitroTailRef.current.strength = 0
      if (nitroEmitRef.current) nitroEmitRef.current.active = false

      // Camera tracks smoothed road direction so the drifting side profile shines
      scratchTangent.set(Math.sin(moveYaw), 0, Math.cos(moveYaw))
      scratchRight.crossVectors(WORLD_UP, scratchTangent).normalize()

      // Counter-steer front tires into the slide
      const desiredSteer = Math.max(
        -0.48,
        Math.min(0.48, -turnCross * 1.4 - autoDriftSlipRef.current * 0.95),
      )
      steerAngleRef.current += (desiredSteer - steerAngleRef.current) * (1 - Math.exp(-8 * dt))
      wheelVisualSteerRef.current = steerAngleRef.current

      // Suspension lean & pitch
      targetRoll = Math.max(-0.08, Math.min(0.08, -turnCross * 0.24 - autoDriftSlipRef.current * 0.09))
      targetPitch = Math.max(-0.035, Math.min(0.035, -accel * 0.0025))
      driftIntensity = Math.min(1, Math.max(0, (Math.abs(autoDriftSlipRef.current) - 0.1) / 0.28))

      const autoBraking = accel < -2.2
      brakingActiveRef.current = autoBraking
      reversingActiveRef.current = false
      updateVehicleLightsMaterials(lightsRig, {
        braking: autoBraking,
        reversing: false,
      })

      velXZRef.current = {
        x: scratchTangent.x * currentSpeedRef.current,
        z: scratchTangent.z * currentSpeedRef.current,
      }

      shotTimerRef.current += dt
      if (shotTimerRef.current >= SHOT_DURATION_SEC) {
        shotTimerRef.current = 0
        shotIndexRef.current = (shotIndexRef.current + 1) % CINEMATIC_SHOTS.length
        onCinematicChange(CINEMATIC_SHOTS[shotIndexRef.current].label)
      }

      const shot = CINEMATIC_SHOTS[shotIndexRef.current]
      scratchCamPos
        .copy(scratchPos)
        .addScaledVector(scratchTangent, shot.forward)
        .addScaledVector(scratchRight, shot.right)
        .addScaledVector(WORLD_UP, shot.up)

      scratchViewDir.subVectors(scratchPos, scratchCamPos).normalize()
      scratchScreenRight.crossVectors(scratchViewDir, WORLD_UP).normalize()
      const camDist = scratchCamPos.distanceTo(scratchPos)

      scratchLookTarget
        .copy(scratchPos)
        .addScaledVector(WORLD_UP, 0.85)
        .addScaledVector(scratchScreenRight, -camDist * shot.rightFrameRatio)

      const persp = state.camera as { fov?: number; updateProjectionMatrix?: () => void }
      if (persp.fov !== undefined && Math.abs(persp.fov - shot.fov) > 0.2) {
        persp.fov += (shot.fov - persp.fov) * (1 - Math.exp(-8 * dt))
        persp.updateProjectionMatrix?.()
      }

      state.camera.position.copy(scratchCamPos)
      smoothLookRef.current.copy(scratchLookTarget)
      state.camera.lookAt(smoothLookRef.current)
    } else {
      // --- ACTIVE GAMEPLAY DRIVE WITH REAL 2D LATERAL TIRE GRIP & DRIFT PHYSICS ---
      const rb = bodyRef.current
      if (!rb?.isValid()) return

      if (ccdOffFramesRef.current > 0) {
        ccdOffFramesRef.current -= 1
        if (ccdOffFramesRef.current === 0) rb.enableCcd(true)
      }

      if (needsGridSnapRef.current) {
        const p = poseRef.current
        teleportBody(rb, p.x, p.y, p.z, p.yaw)
        needsGridSnapRef.current = false
      }

      const keys = keysRef.current
      const tracker = modeTrackerRef.current
      // With friends everyone follows the server's clock, so the start and the times are the same
      tracker.elapsed = friendsRace ? Math.max(tracker.elapsed, raceSeconds()) : tracker.elapsed + dt

      // Handle 1 - 2 - 3 - GO! pre-race countdown in Race mode
      let countdownNum = 0
      if (selectedMode === 'race') {
        if (tracker.elapsed < RACE_COUNTDOWN_TOTAL_SEC) {
          countdownNum = Math.min(3, Math.floor(tracker.elapsed / RACE_COUNTDOWN_STEP_SEC) + 1)
          racePausedRef.current = true
          if (countdownNum !== lastCountdownPipRef.current) {
            lastCountdownPipRef.current = countdownNum
            racingAudio.playCountdownPip(false)
          }
        } else {
          if (racePausedRef.current) {
            racePausedRef.current = false
            tracker.bannerText = 'GO!'
            tracker.bannerTimer = 1.0
            tracker.bannerSeq += 1
            if (lastCountdownPipRef.current !== -1) {
              lastCountdownPipRef.current = -1
              racingAudio.playCountdownPip(true)
            }
          }
        }
      }

      if (tracker.bannerTimer > 0) {
        tracker.bannerTimer = Math.max(0, tracker.bannerTimer - dt)
        if (tracker.bannerTimer === 0) {
          tracker.bannerText = null
        }
      }

      const driveInput = readMergedDriveInput(keys, currentSpeedRef.current)
      const isLocked = countdownNum > 0 || tracker.raceFinished
      const throttle = isLocked ? 0 : driveInput.throttle
      const steerInput = tracker.raceFinished ? 0 : driveInput.steer
      const handbrake = !isLocked && driveInput.handbrake

      // Put the car back on the road at its current progress: on request [R], or after falling off
      const roadY = trackCurve.getPointAt(tracker.lastCurveT, scratchPos).y
      const fellOff = rb.translation().y < roadY - 10
      const resetRequested = consumeTouchReset() || resetRequestedRef.current
      resetRequestedRef.current = false
      if (
        (resetRequested || fellOff) &&
        !isLocked &&
        !tracker.carWrecked &&
        tracker.elapsed >= resetReadyAtRef.current
      ) {
        resetReadyAtRef.current = tracker.elapsed + 2
        const resetT = trackCurve.closed
          ? tracker.lastCurveT
          : Math.max(0.002, Math.min(0.98, tracker.lastCurveT))
        trackCurve.getPointAt(resetT, scratchPos)
        trackCurve.getTangentAt(resetT, scratchTangent).normalize()
        scratchRight.crossVectors(WORLD_UP, scratchTangent).normalize()

        // Use whichever lane has the most room around it
        const lanes =
          selectedMode === 'traffic-rush'
            ? [1.8, 4.8]
            : selectedMode === 'wrong-side'
              ? [0, -3.6, 3.6]
              : [0, -2.7, 2.7]
        let bestLane = lanes[0]
        let bestClearance = -1
        for (const lane of lanes) {
          const laneX = scratchPos.x + scratchRight.x * lane
          const laneZ = scratchPos.z + scratchRight.z * lane
          let clearance = 25
          for (const car of trafficStatesRef.current) {
            if (car) clearance = Math.min(clearance, Math.hypot(car.x - laneX, car.z - laneZ))
          }
          if (clearance > bestClearance) {
            bestClearance = clearance
            bestLane = lane
          }
        }
        scratchPos.addScaledVector(scratchRight, bestLane)

        const yaw = Math.atan2(scratchTangent.x, scratchTangent.z)
        const ground = sampleVehicleGroundSurface(
          world,
          rapier,
          rb,
          scratchPos.x,
          scratchPos.z,
          scratchPos.y,
          Math.sin(yaw),
          Math.cos(yaw),
          Math.cos(yaw),
          -Math.sin(yaw),
        )
        const surfaceY = ground.hasHit ? ground.physicsSupportY : scratchPos.y
        teleportBody(rb, scratchPos.x, surfaceY + groundOffsetY, scratchPos.z, yaw)
        poseRef.current = {
          x: scratchPos.x,
          y: surfaceY + groundOffsetY,
          z: scratchPos.z,
          yaw,
        }
        headingRef.current = yaw
        camYawRef.current = yaw
        smoothChasePivotRef.current.set(scratchPos.x, surfaceY, scratchPos.z)
        velXZRef.current = { x: 0, z: 0 }
        currentSpeedRef.current = 0
        lastCmdSpeedRef.current = 0
        steerAngleRef.current = 0
        steerPositionRef.current = 0
        driftBlendRef.current = 0
        rampPitchRef.current = 0
        airTimeRef.current = 0
        isAirborneRef.current = false
        carImpactPreserveRef.current = null
        // Cars skipped by the reset must not count as passes
        passHornRef.current.clear()
        // Brief crash immunity so a reset into traffic is not punished
        lastDamageTimeRef.current = performance.now() / 1000 + 1.5
        tracker.bannerText = 'BACK ON TRACK'
        tracker.bannerTimer = 1
        tracker.bannerSeq += 1
      }

      // Process any track boost pad sensor triggers cleanly before stepping nitro
      const padQueue = pendingBoostPadQueueRef.current
      while (padQueue.length > 0) {
        const hitPad = padQueue.shift()!
        if (!isLocked) {
          const { startedNow } = activatePadBoost(
            nitroStateRef.current,
            hitPad.boostDuration,
            hitPad.boostStrength,
            dynamics.nitroConfig,
          )
          tracker.bannerText = 'BOOST PAD!'
          tracker.bannerTimer = 0.85
          tracker.bannerSeq += 1
          if (startedNow) {
            racingAudio.playNitroActivate(true)
          }
        }
      }

      // Read real velocity from Rapier (preserves collision bounce/deflection)
      const rbVel = rb.linvel()
      let vx = rbVel.x
      let vz = rbVel.z

      // On car-to-car accidents, keep player speed up cleanly and apply lateral deflection bounce
      const preserve = carImpactPreserveRef.current
      if (preserve) {
        if (performance.now() / 1000 <= preserve.until) {
          const curMag = Math.hypot(vx, vz)
          const minTargetMag = Math.abs(preserve.fwdSpeed) * 0.96
          if (curMag < minTargetMag) {
            const hFwdX = Math.sin(headingRef.current)
            const hFwdZ = Math.cos(headingRef.current)
            vx = hFwdX * preserve.fwdSpeed + preserve.pushVx
            vz = hFwdZ * preserve.fwdSpeed + preserve.pushVz
          } else {
            vx += preserve.pushVx * 0.35
            vz += preserve.pushVz * 0.35
          }
          headingRef.current += preserve.yawKick * 0.35
        }
        carImpactPreserveRef.current = null
      }

      const fwdX = Math.sin(headingRef.current)
      const fwdZ = Math.cos(headingRef.current)
      // Car local +X is LEFT when facing +Z
      const leftX = Math.cos(headingRef.current)
      const leftZ = -Math.sin(headingRef.current)

      const rbActualSpeed = Math.hypot(vx, vz)
      const wanted = velXZRef.current
      // What the physics took away since the last frame points away from whatever the car hit
      const pushX = vx - wanted.x
      const pushZ = vz - wanted.z
      const push = Math.hypot(pushX, pushZ)
      if (
        !preserve &&
        !isLocked &&
        lastCmdSpeedRef.current > 0.08 &&
        push > 0.03 &&
        rbActualSpeed < lastCmdSpeedRef.current * 0.998
      ) {
        const curPosNow = rb.translation()
        const barrierOnly = (col: {
          parent: () => { bodyType: () => number; userData?: unknown } | null
        }) =>
          col.parent()?.bodyType() === rapier.RigidBodyType.Fixed &&
          getColliderSurface(col) === 'barrier'

        const probeWall = (ox: number, oz: number, dx: number, dz: number, maxDist: number) =>
          world.castRay(
            new rapier.Ray({ x: ox, y: curPosNow.y + 0.55, z: oz }, { x: dx, y: 0, z: dz }),
            maxDist,
            true,
            undefined,
            undefined,
            undefined,
            rb,
            barrierOnly,
          )

        let touchesRail = false
        for (let i = 0; i < rb.numColliders() && !touchesRail; i++) {
          const mine = rb.collider(i)
          world.contactPairsWith(mine, (other) => {
            if (touchesRail || !barrierOnly(other)) return
            world.contactPair(mine, other, (manifold) => {
              if (manifold.numContacts() > 0) touchesRail = true
            })
          })
        }
        const n =
          touchesRail && roadShapeRef.current
            ? awayFromRail(
                roadShapeRef.current,
                { curveT: tracker.lastCurveT, x: curPosNow.x, z: curPosNow.z },
                track.roadWidthM,
              )
            : null
        const slide = n ? slideAlongRail(wanted, n, headingRef.current, throttle > 0, dt) : null
        const pinned = throttle > 0 && !handbrake && rbActualSpeed < lastCmdSpeedRef.current * 0.68
        // Nose first into a rail: turn toward whichever side has more room
        const hitFL =
          !slide && pinned && probeWall(curPosNow.x + leftX * 0.72, curPosNow.z + leftZ * 0.72, fwdX, fwdZ, 2.75)
        const hitFR =
          !slide && pinned && probeWall(curPosNow.x - leftX * 0.72, curPosNow.z - leftZ * 0.72, fwdX, fwdZ, 2.75)
        if (slide) {
          headingRef.current = slide.yaw
          vx = slide.vx
          vz = slide.vz
        } else if (hitFL || hitFR) {
          const leftDist = hitFL ? hitFL.timeOfImpact : 3.2
          const rightDist = hitFR ? hitFR.timeOfImpact : 3.2
          const clearSign = leftDist >= rightDist ? 1 : -1
          headingRef.current += clearSign * Math.min(0.055, 2.4 * dt)
          const minSlide = Math.min(8.5, Math.max(rbActualSpeed, lastCmdSpeedRef.current * 0.45))
          vx = Math.sin(headingRef.current) * minSlide + clearSign * leftX * 1.4
          vz = Math.cos(headingRef.current) * minSlide + clearSign * leftZ * 1.4
        }
      }

      let forwardSpeed = vx * fwdX + vz * fwdZ
      let leftSpeed = vx * leftX + vz * leftZ

      const canNitroBoost = !isLocked && !handbrake && throttle >= 0 && forwardSpeed >= -1.0
      const nitroStep = stepNitroSystem(
        nitroStateRef.current,
        {
          shiftHeld: driveInput.nitro,
          canBoost: canNitroBoost,
          dt,
        },
        dynamics.nitroConfig,
      )
      if (nitroStep.justActivated) {
        racingAudio.playNitroActivate(nitroStep.activatedFromPad)
      }

      // Tuned for the maps' tight bends: taps make small corrections, holds reach full lock fast
      steerPositionRef.current = stepSteering(steerPositionRef.current, steerInput, forwardSpeed, dt)
      const steerRatio = steeringStrength(steerPositionRef.current)
      const maxSteerRad =
        dynamics.maxSteerRad / (1 + Math.pow(Math.abs(forwardSpeed) / 72, 1.15))
      steerAngleRef.current = steerRatio * maxSteerRad

      const targetDriftBlend = handbrake ? 1 : 0
      driftBlendRef.current += (targetDriftBlend - driftBlendRef.current) * (1 - Math.exp(-8.5 * dt))
      const driftBlend = driftBlendRef.current

      // Multi-band torque curve + calibrated quadratic aero drag equilibrium per vehicle tier
      const airborneNow = isAirborneRef.current
      const wrongSideSpeedScale =
        selectedMode === 'wrong-side'
          ? 0.58 + 0.42 * Math.min(1, tracker.elapsed / 42)
          : 1
      const maxForward = dynamics.maxForwardMs * wrongSideSpeedScale
      const activeMaxForward = maxForward + nitroStep.topSpeedBonusMs
      const maxReverse = dynamics.maxReverseMs
      let accelInput = 0

      if (!curveSamplesRef.current) {
        curveSamplesRef.current = trackCurve.getSpacedPoints(TRACK_PROGRESS_SEGMENTS)
      }
      roadShapeRef.current ??= measureRoad(curveSamplesRef.current, trackCurve.closed)
      // Not while drifting: a slide is the player's own way round the bend
      const help =
        airborneNow || handbrake || isLocked || throttle < 0
          ? null
          : computeDriveHelp(
              driveHelp,
              roadShapeRef.current,
              {
                curveT: tracker.lastCurveT,
                x: poseRef.current.x,
                z: poseRef.current.z,
                yaw: headingRef.current,
                speed: forwardSpeed,
              },
              track.roadWidthM,
            )
      const slowForBend = help !== null && forwardSpeed > help.maxSpeed

      if (airborneNow) {
        // Minimal aerodynamic drag during brief stunt air time
        const airAero = 0.00045 * forwardSpeed * Math.abs(forwardSpeed)
        forwardSpeed -= Math.sign(forwardSpeed) * airAero * dt
      } else {
        const speedAbs = Math.abs(forwardSpeed)
        if (slowForBend) {
          forwardSpeed = Math.max(help.maxSpeed, forwardSpeed - help.braking * dt)
        } else if (throttle > 0) {
          if (forwardSpeed <= activeMaxForward) {
            const speedRatio = Math.max(0, forwardSpeed) / Math.max(1, maxForward)
            // Progressive clutch launch off the line -> peak mid-gear pull -> high-gear aero taper
            const torqueCurve =
              speedRatio < 0.14
                ? 0.68 + (speedRatio / 0.14) * 0.4
                : speedRatio < 0.38
                  ? 1.08
                  : Math.max(0.56, 1.08 - (speedRatio - 0.38) * 0.84)
            const driveAccel =
              dynamics.torqueAccelMs2 * torqueCurve * (1 - driftBlend * dynamics.driftThrottleLoss)
            const accelAero = dynamics.aeroDragCoeff * forwardSpeed * speedAbs + dynamics.rollingResistMs2
            forwardSpeed = Math.min(activeMaxForward, forwardSpeed + (driveAccel - accelAero) * dt)
          } else {
            // Smooth aerodynamic bleed when exiting nitro above natural top speed
            const bleed = 4.6 + dynamics.aeroDragCoeff * speedAbs * speedAbs
            forwardSpeed = Math.max(activeMaxForward, forwardSpeed - bleed * dt)
          }
          accelInput = 1
        } else if (throttle < 0) {
          if (forwardSpeed > 0.8) {
            forwardSpeed = Math.max(
              0,
              forwardSpeed - (dynamics.brakeDecelMs2 + speedAbs * 0.25) * dt,
            )
          } else {
            forwardSpeed = Math.max(maxReverse, forwardSpeed - 16 * dt)
          }
          accelInput = -1
        } else {
          // True speed-based coasting when gas is released:
          // when nitro boost is active without W, skip engine braking so forward force propels cleanly
          let decel: number
          if (isLocked) {
            decel = 22 + 0.0014 * speedAbs * speedAbs
          } else if (handbrake) {
            decel = 14 + 0.0012 * speedAbs * speedAbs
          } else if (nitroStep.active) {
            decel = 0.00045 * speedAbs * speedAbs
          } else {
            const lowSpeedSettle = speedAbs < 3.0 ? (1 - speedAbs / 3.0) * 0.65 : 0
            const rollingResistance = dynamics.rollingResistMs2 + lowSpeedSettle
            const engineDrag = speedAbs * 0.015
            const aeroCoastDrag = (dynamics.aeroDragCoeff * 0.42) * speedAbs * speedAbs
            decel = rollingResistance + engineDrag + aeroCoastDrag
          }
          if (speedAbs <= decel * dt) {
            forwardSpeed = 0
          } else {
            forwardSpeed -= Math.sign(forwardSpeed) * decel * dt
          }
        }
      }

      if (!airborneNow && handbrake && forwardSpeed > 0.5) {
        forwardSpeed = Math.max(0, forwardSpeed - 11.5 * dt)
        accelInput = Math.min(accelInput, -0.6)
      }

      // Consistent cornering turn rate across all speeds with smooth weight-transfer turn-in
      const brakeTurnBonus = accelInput < 0 && !handbrake ? 1.15 : 1.0
      const driftTurnBoost = 1 + driftBlend * dynamics.driftTurnFactor + (handbrake ? 0.16 : 0)
      const steerSign = forwardSpeed >= -0.5 ? 1 : -1
      const ownYawRate = airborneNow
        ? steerInput * 0.22
        : steerRatio * grippedYawRate(dynamics, forwardSpeed) * driftTurnBoost * brakeTurnBonus * steerSign
      headingRef.current += (help ? blendYawRate(ownYawRate, help.yawRate) : ownYawRate) * dt

      const newFwdX = Math.sin(headingRef.current)
      const newFwdZ = Math.cos(headingRef.current)
      const newLeftX = Math.cos(headingRef.current)
      const newLeftZ = -Math.sin(headingRef.current)

      // Preserve world velocity vector while car nose rotates -> progressive lateral tire slip
      vx = forwardSpeed * fwdX + leftSpeed * leftX
      vz = forwardSpeed * fwdZ + leftSpeed * leftZ

      // Project onto new heading & blend lateral grip smoothly without abrupt cliff changes
      let newFwdSpeed = vx * newFwdX + vz * newFwdZ
      let newLeftSpeed = vx * newLeftX + vz * newLeftZ

      const normalGrip = dynamics.normalLateralGrip
      const driftGrip = dynamics.driftLateralGrip
      const blendedGroundGrip = normalGrip + (driftGrip - normalGrip) * driftBlend
      const lowSpeedHandbrake = handbrake && Math.abs(newFwdSpeed) < 1.5
      const lateralGrip = airborneNow
        ? 0.35
        : isLocked
          ? 10.5
          : handbrake && !lowSpeedHandbrake
            ? 1.55
            : blendedGroundGrip
      newLeftSpeed *= Math.exp(-lateralGrip * dt)

      if (!airborneNow && Math.abs(newLeftSpeed) > 2.4 && newFwdSpeed > 4) {
        const slipScrub = Math.min(7.5, Math.abs(newLeftSpeed) * dynamics.driftScrubFactor)
        newFwdSpeed = Math.max(0, newFwdSpeed - slipScrub * dt)
      }

      newLeftSpeed = Math.max(-18, Math.min(18, newLeftSpeed))

      // Lock out micro-creep and lateral sliding when the car comes to a stop
      const noDriveInput = Math.abs(throttle) < 0.05 && !nitroStep.active
      if (!airborneNow && (isLocked || noDriveInput)) {
        if (Math.abs(newFwdSpeed) < 0.32 && Math.abs(newLeftSpeed) < 0.42) {
          newFwdSpeed = 0
          newLeftSpeed = 0
        }
      }

      vx = newFwdX * newFwdSpeed + newLeftX * newLeftSpeed
      vz = newFwdZ * newFwdSpeed + newLeftZ * newLeftSpeed
      velXZRef.current = { x: vx, z: vz }
      currentSpeedRef.current = newFwdSpeed
      lastCmdSpeedRef.current = Math.hypot(vx, vz)

      // --- 5-POINT ROAD / SIDEWALK / RAMP TRACKING & ANTI-SINK RECOVERY ---
      const curT = rb.translation()
      const groundSample = sampleVehicleGroundSurface(
        world,
        rapier,
        rb,
        curT.x,
        curT.z,
        curT.y - groundOffsetY,
        newFwdX,
        newFwdZ,
        newLeftX,
        newLeftZ,
      )
      const frontGroundY = groundSample.frontY
      const rearGroundY = groundSample.rearY
      const onRampSurface = groundSample.onRamp
      const tireBottomY = curT.y - groundOffsetY
      const supportY = groundSample.hasHit ? groundSample.physicsSupportY : -999
      const heightAboveGround = supportY > -900 ? tireBottomY - supportY : 0

      curbRollRef.current +=
        (groundSample.curbRollRad - curbRollRef.current) * (1 - Math.exp(-16 * dt))
      visualSinkRef.current +=
        (groundSample.visualSinkOffset - visualSinkRef.current) * (1 - Math.exp(-16 * dt))

      // Grounded vertical suspension & downforce tracking (NO speed jumping, NO ramp bounce)
      let nextVy = rbVel.y
      const downforceG = 8.5 + Math.abs(newFwdSpeed) * 0.28

      if (supportY > -900) {
        const slopeAngle = Math.max(
          -0.46,
          Math.min(0.46, Math.atan2(frontGroundY - rearGroundY, 3.0)),
        )
        const targetCenterY = supportY + groundOffsetY
        const sinkDepth = targetCenterY - curT.y

        if (sinkDepth > 0.025) {
          // Immediately pop car out if wheels/hull ever dipped below road/curb/ramp plane
          rb.setTranslation({ x: curT.x, y: targetCenterY + 0.006, z: curT.z }, true)
          isAirborneRef.current = false
          airTimeRef.current = 0
          nextVy = Math.max(0, rbVel.y)
          rampPitchRef.current += (0 - rampPitchRef.current) * (1 - Math.exp(-16 * dt))
        } else if (heightAboveGround > 0.26) {
          // Dropping cleanly down off an elevated ramp ledge under gravity + downforce (zero upward jump)
          isAirborneRef.current = true
          airTimeRef.current += dt
          nextVy = Math.min(0, rbVel.y - downforceG * dt)
          const dropPitch = Math.max(-0.18, Math.min(0.24, -nextVy * 0.025))
          rampPitchRef.current += (dropPitch - rampPitchRef.current) * (1 - Math.exp(-7 * dt))
        } else {
          if (isAirborneRef.current) {
            isAirborneRef.current = false
            const landedAirTime = airTimeRef.current
            if (landedAirTime >= 0.18) {
              // Firm suspension compression on touchdown with zero rebound bounce
              bodyPitchRef.current += 0.07
              impactShakeRef.current = Math.max(impactShakeRef.current, 0.1)
              racingAudio.playLanding(landedAirTime)
              sparkQueueRef.current.push({
                x: curT.x,
                y: tireBottomY,
                z: curT.z,
                kind: 'land',
              })

              if (!isLocked && countdownNum === 0) {
                const stuntBasePts = Math.round(160 + landedAirTime * 280)
                const stuntBaseNitro = Math.min(34, Math.max(14, Math.round(12 + landedAirTime * 18)))
                const award = registerComboEvent(
                  comboStateRef.current,
                  'stunt-ramp',
                  stuntBasePts,
                  stuntBaseNitro,
                  `AIR ${landedAirTime.toFixed(1)}s`,
                )
                grantNitroCharge(nitroStateRef.current, award.nitroGainPct, dynamics.nitroConfig)
                tracker.score += award.pointsAdded
                tracker.bannerText = award.banner
                tracker.bannerTimer = 1.25
                tracker.bannerSeq += 1
              }
            }
            airTimeRef.current = 0
          }

          if (onRampSurface && frontGroundY >= rearGroundY - 0.12 && newFwdSpeed > 1.5) {
            // Smoothly follow actual ramp incline without overshooting or launching upward
            const climbVy = newFwdSpeed * Math.tan(Math.max(0, slopeAngle))
            const settleCorrection = (targetCenterY - curT.y) * 14
            nextVy = Math.min(climbVy + Math.max(-3, settleCorrection), climbVy + 0.6)
            rampPitchRef.current += (-slopeAngle - rampPitchRef.current) * (1 - Math.exp(-16 * dt))
          } else {
            // Flat asphalt & subtle intersection seams: hold cleanly and seat tires flush on road
            rampPitchRef.current += (0 - rampPitchRef.current) * (1 - Math.exp(-16 * dt))
            nextVy =
              sinkDepth > 0.002
                ? Math.min(4.5, sinkDepth * 18)
                : heightAboveGround > 0.005
                  ? Math.max(-8, (targetCenterY - curT.y) * 14)
                  : Math.min(0, rbVel.y)
          }
        }
      } else {
        nextVy = Math.min(0, rbVel.y - downforceG * dt)
      }

      const isAirborne = isAirborneRef.current

      // Process any bent road signs & street poles since last frame
      const poleQueue = pendingPoleSmashRef.current
      while (poleQueue.length > 0) {
        const hitPole = poleQueue.shift()!
        const basePts = hitPole.kind === 'lamp' || hitPole.kind === 'signal' ? 75 : 50
        const poleLabel =
          hitPole.kind === 'lamp'
            ? 'STREET LIGHT'
            : hitPole.kind === 'signal'
              ? 'SIGNAL POLE'
              : hitPole.kind === 'chevron'
                ? 'CHEVRON SIGN'
                : hitPole.kind === 'curve-sign'
                  ? 'CURVE SIGN'
                  : hitPole.kind === 'no-parking'
                    ? 'NO PARKING SIGN'
                    : 'SIGN SMASH'
        const award = registerComboEvent(
          comboStateRef.current,
          'pole',
          basePts,
          7,
          poleLabel,
          false,
        )
        grantNitroCharge(nitroStateRef.current, award.nitroGainPct, dynamics.nitroConfig)
        tracker.score += award.pointsAdded
        tracker.bannerText = award.banner
        tracker.bannerTimer = 1.0
        tracker.bannerSeq += 1
        impactShakeRef.current = Math.max(impactShakeRef.current, 0.12)
        const prevGlassStage = damageRig.glassStage
        triggerWorldImpactDamage(
          damageRig,
          poseRef.current,
          headingRef.current,
          { x: hitPole.pos[0], y: hitPole.pos[1], z: hitPole.pos[2] },
          hitPole.speed * 0.72,
        )
        racingAudio.playPoleSmash(hitPole.kind, hitPole.speed)
        if (damageRig.glassStage > prevGlassStage) {
          racingAudio.playGlassCrack(damageRig.glassStage === 2)
        }
        // Subtle metallic crunch thud (~6% speed scrub) without stalling the car
        vx *= 0.94
        vz *= 0.94
      }

      // Keep physics collider strictly level (yaw only) & sync visual car group on the exact same frame
      scratchEuler.set(0, headingRef.current, 0)
      scratchQuat.setFromEuler(scratchEuler)
      rb.setRotation(
        { x: scratchQuat.x, y: scratchQuat.y, z: scratchQuat.z, w: scratchQuat.w },
        true,
      )
      const isStandstill =
        !airborneNow &&
        newFwdSpeed === 0 &&
        newLeftSpeed === 0 &&
        (isLocked || Math.abs(throttle) < 0.05) &&
        !nitroStep.active
      if (isStandstill && supportY > -900 && Math.abs(heightAboveGround) < 0.06) {
        // Hold zero velocity & gravity at standstill so zero-friction ground/curbs never induce slope creep
        rb.setGravityScale(0, true)
        rb.setLinvel({ x: 0, y: 0, z: 0 }, true)
        rb.setAngvel({ x: 0, y: 0, z: 0 }, true)
      } else {
        rb.setGravityScale(1, true)
        rb.setLinvel({ x: vx, y: nextVy, z: vz }, true)
      }

      // Apply Nitro boost physically in the car's actual forward direction via Rapier addForce()
      // (resetForces every step guarantees forces never accumulate infinitely across frames)
      rb.resetForces(true)
      if (nitroStep.active && !airborneNow && !isLocked && nitroStep.accelBonusMs2 > 0) {
        const speedHeadroom = Math.max(0, Math.min(1, (activeMaxForward - newFwdSpeed) / 4.0))
        if (speedHeadroom > 0.01) {
          const forceMag = rb.mass() * nitroStep.accelBonusMs2 * speedHeadroom
          rb.addForce({ x: newFwdX * forceMag, y: 0, z: newFwdZ * forceMag }, true)
        }
      }

      const t = rb.translation()
      scratchPos.set(t.x, t.y - groundOffsetY, t.z)
      poseRef.current = { x: t.x, y: t.y, z: t.z, yaw: headingRef.current }
      playerWorldPosRef.current.x = t.x
      playerWorldPosRef.current.y = t.y
      playerWorldPosRef.current.z = t.z

      if (playerVisualRef.current) {
        playerVisualRef.current.position.set(t.x, t.y, t.z)
        playerVisualRef.current.quaternion.copy(scratchQuat)
      }

      // Track distance, laps, race position, and near-miss/overtake scoring
      const frameSpeed = Math.hypot(vx, vz)
      if (countdownNum === 0) {
        tracker.distanceMeters += frameSpeed * dt
      }

      const curCurveT = projectTrackProgress(curveSamplesRef.current, scratchPos.x, scratchPos.z)
      let dCurveT = curCurveT - tracker.lastCurveT
      if (!track.isPointToPoint) {
        if (dCurveT > 0.5) dCurveT -= 1
        if (dCurveT < -0.5) dCurveT += 1
      }
      tracker.cumulativeProgress = track.isPointToPoint
        ? (curCurveT - track.startLineT) / Math.max(0.1, 0.985 - track.startLineT)
        : tracker.cumulativeProgress + dCurveT
      tracker.lastCurveT = curCurveT

      const raceElapsedNow = Math.max(
        0,
        tracker.elapsed - (selectedMode === 'race' ? RACE_COUNTDOWN_TOTAL_SEC : 0),
      )

      if (selectedMode === 'race') {
        if (track.isPointToPoint) {
          tracker.lap = 1
          if (!tracker.raceFinished && curCurveT >= 0.985) {
            tracker.raceFinished = true
            tracker.finishTimeSec = raceElapsedNow
            tracker.score += 500
            racingAudio.playLapChime(true)
          }
        } else {
          const computedLap = Math.min(
            RACE_TOTAL_LAPS,
            Math.max(1, Math.floor(Math.max(0, tracker.cumulativeProgress)) + 1),
          )
          if (computedLap > tracker.lap && !tracker.raceFinished) {
            tracker.lap = computedLap
            tracker.bannerText =
              tracker.lap === RACE_TOTAL_LAPS ? 'FINAL LAP!' : `LAP ${tracker.lap}!`
            tracker.bannerTimer = 1.5
            tracker.bannerSeq += 1
            racingAudio.playLapChime(false)
          }
          if (!tracker.raceFinished && tracker.cumulativeProgress >= RACE_TOTAL_LAPS) {
            tracker.raceFinished = true
            tracker.finishTimeSec = raceElapsedNow
            tracker.score += 500
            racingAudio.playLapChime(true)
          }
        }
      } else if (!track.isPointToPoint && tracker.lastCurveT < 0.18 && dCurveT < -0.5) {
        tracker.lap += 1
      }

      if (friendsRace) {
        reportCar(friendsRace.myId, {
          x: scratchPos.x,
          y: scratchPos.y,
          z: scratchPos.z,
          yaw: headingRef.current,
          speed: newFwdSpeed,
          steer: wheelVisualSteerRef.current,
          progress: tracker.cumulativeProgress,
          lap: tracker.lap,
          nitro: nitroStep.active,
        })
        if (tracker.finishTimeSec !== null && !finishReportedRef.current) {
          reportFinish(friendsRace.myId, tracker.finishTimeSec)
        }
        finishReportedRef.current = tracker.finishTimeSec !== null
      }

      let racePosition = 1
      const trafficList = trafficStatesRef.current
      const playerTotalProgress = tracker.cumulativeProgress
      playerRaceProgressRef.current = playerTotalProgress

      const standingsList: RacerStanding[] = []
      if (selectedMode === 'race') {
        standingsList.push({
          id: 'player',
          name: friendsRace?.entries.find((e) => e.id === friendsRace.myId)?.name ?? vehicle.name,
          colorHex: (friendsRace && playerPaintHex) || '#ef4444',
          isPlayer: true,
          position: 1,
          lap: tracker.lap,
          totalProgress: playerTotalProgress,
          finished: tracker.raceFinished,
          finishTimeSec: tracker.finishTimeSec,
        })
      }

      for (let i = 0; i < trafficList.length; i++) {
        const tr = trafficList[i]
        if (!tr) continue
        if (tr.cooldown > 0) tr.cooldown = Math.max(0, tr.cooldown - dt)

        const relX = tr.x - scratchPos.x
        const relZ = tr.z - scratchPos.z
        const dist = Math.hypot(relX, relZ)
        const fwdDot = relX * newFwdX + relZ * newFwdZ
        const latSigned = relX * newLeftX + relZ * newLeftZ
        let passEntry = passHornRef.current.get(tr.id)
        if (!passEntry) {
          passEntry = { prevFwdDot: fwdDot, cooldownUntil: 1.8, wasAhead: false, contactUntil: 0 }
          passHornRef.current.set(tr.id, passEntry)
        } else {
          const crossedPlane =
            passEntry.prevFwdDot * fwdDot <= 0 && Math.abs(passEntry.prevFwdDot - fwdDot) > 0.15
          if (
            countdownNum === 0 &&
            tracker.elapsed >= 1.8 &&
            tracker.elapsed >= passEntry.cooldownUntil &&
            dist < 5.8 &&
            Math.abs(latSigned) < 4.8 &&
            (crossedPlane || (tr.oncoming && dist < 5.0))
          ) {
            passEntry.cooldownUntil = tracker.elapsed + 3.0
            racingAudio.playCarHorn({
              reason: 'pass',
              pan: Math.max(-0.85, Math.min(0.85, -latSigned / 5)),
              slotSeed: i,
            })
            racingAudio.playPassWhoosh()
          }
          passEntry.prevFwdDot = fwdDot
        }

        if (selectedMode === 'race') {
          standingsList.push({
            id: tr.id,
            name: tr.name,
            colorHex: tr.colorHex,
            isPlayer: false,
            position: 1,
            lap: tr.lap,
            totalProgress: tr.totalProgress,
            finished: tr.finished,
            finishTimeSec: tr.finishTimeSec,
          })
        }

        // Score only clean passes: the car must go from ahead of the player to behind, side by side,
        // without recent contact. Being overtaken, tailgating or crashing earns nothing.
        let passedCar = false
        if (fwdDot > 3) {
          passEntry.wasAhead = dist < 40
        } else if (fwdDot < 0) {
          passedCar = passEntry.wasAhead && fwdDot > -8 && Math.abs(latSigned) < 4.4
          passEntry.wasAhead = false
        }

        if (countdownNum === 0 && !tracker.raceFinished && frameSpeed >= 10 && tr.cooldown === 0) {
          if (passedCar && tracker.elapsed >= passEntry.contactUntil) {
            tr.cooldown = 2.4
            tracker.nearMisses += 1
            racingAudio.playPassWhoosh()
            const basePts = frameSpeed >= 25 ? 150 : 100
            const baseNitro = selectedMode === 'wrong-side' ? 16 : 12
            const label = selectedMode === 'wrong-side' ? 'NEAR MISS' : 'OVERTAKE'
            const award = registerComboEvent(
              comboStateRef.current,
              selectedMode === 'wrong-side' ? 'near-miss' : 'overtake',
              basePts,
              baseNitro,
              label,
            )
            grantNitroCharge(nitroStateRef.current, award.nitroGainPct, dynamics.nitroConfig)
            tracker.score += award.pointsAdded
            tracker.bannerText = award.banner
            tracker.bannerTimer = 1.05
            tracker.bannerSeq += 1
          }
        }
      }

      if (selectedMode === 'race' && standingsList.length > 0) {
        standingsList.sort((a, b) => {
          if (a.finished && b.finished) {
            return (a.finishTimeSec ?? 9999) - (b.finishTimeSec ?? 9999)
          }
          if (a.finished) return -1
          if (b.finished) return 1
          return b.totalProgress - a.totalProgress
        })
        standingsList.forEach((entry, idx) => {
          entry.position = idx + 1
          if (entry.isPlayer) {
            racePosition = entry.position
          }
        })
        if (tracker.raceFinished && tracker.bannerText === null) {
          tracker.bannerText =
            racePosition === 1
              ? '1ST PLACE VICTORY!'
              : racePosition <= 3
                ? `${racePosition}${racePosition === 2 ? 'ND' : 'RD'} PLACE PODIUM!`
                : `FINISHED P${racePosition}!`
          tracker.bannerTimer = 2.5
          tracker.bannerSeq += 1
        }
      }

      // Slip angle, visual counter-steer, drift combo cashout & N2O rewards
      const slipAngle =
        Math.abs(newFwdSpeed) > 2.5 ? Math.atan2(newLeftSpeed, Math.abs(newFwdSpeed)) : 0
      const driftDeg = Math.round(Math.abs((slipAngle * 180) / Math.PI))
      driftIntensity = isAirborne
        ? 0
        : Math.min(1, Math.max(0, (Math.abs(newLeftSpeed) - 2.3) / 8.5))

      // Rotate front tires directly with steering angle (realistic front-wheel steering)
      wheelVisualSteerRef.current +=
        (steerAngleRef.current - wheelVisualSteerRef.current) * (1 - Math.exp(-16 * dt))

      const nextKmh = Math.round(Math.hypot(vx, vz) * 3.6)
      const reportedDrift = driftDeg >= 6 && nextKmh >= 18 ? driftDeg : 0

      const driftStep = stepComboAndDrift(comboStateRef.current, {
        active: started && !isLocked && countdownNum === 0,
        driftDeg: reportedDrift,
        speedKmh: nextKmh,
        isAirborne,
        dt,
      })
      if (driftStep.milestoneNitroPct > 0) {
        grantNitroCharge(nitroStateRef.current, driftStep.milestoneNitroPct, dynamics.nitroConfig)
      }
      if (driftStep.cashedOut) {
        grantNitroCharge(nitroStateRef.current, driftStep.cashedOut.nitroGainPct, dynamics.nitroConfig)
        tracker.score += driftStep.cashedOut.pointsAdded
        tracker.bannerText = driftStep.cashedOut.banner
        tracker.bannerTimer = 1.05
        tracker.bannerSeq += 1
      }

      if (tracker.elapsed - tracker.lastEmitTime >= 0.1 || tracker.raceFinished) {
        if (tracker.elapsed - tracker.lastEmitTime >= 0.1) {
          tracker.lastEmitTime = tracker.elapsed
        }
        onModeHudChange({
          countdown: countdownNum,
          lap: tracker.lap,
          totalLaps: RACE_TOTAL_LAPS,
          position: racePosition,
          totalRacers: friendsRace
            ? friendsRace.entries.length
            : selectedMode === 'race'
              ? Math.max(5, standingsList.length)
              : 1,
          score: tracker.score,
          nearMisses: tracker.nearMisses,
          distanceKm: tracker.distanceMeters / 1000,
          elapsedSec: tracker.finishTimeSec ?? raceElapsedNow,
          bannerText: tracker.bannerText,
          bannerSeq: tracker.bannerSeq,
          raceFinished: tracker.raceFinished,
          damagePct: tracker.damagePct,
          carWrecked: tracker.carWrecked,
          bestCombo: comboStateRef.current.bestCombo,
          standings: standingsList,
        })
      }

      // Keep chassis flat during turns (no exaggerated body bend); subtle throttle/brake pitch only
      targetRoll = 0
      targetPitch = nitroStep.active
        ? -0.028
        : accelInput > 0
          ? -0.018
          : accelInput < 0
            ? 0.044
            : 0

      nitroTailRef.current.active = nitroStep.active
      nitroTailRef.current.strength = nitroStep.strength
      if (nitroEmitRef.current) {
        nitroEmitRef.current.active = nitroStep.active
        nitroEmitRef.current.strength = nitroStep.strength
        nitroEmitRef.current.carPos.set(t.x, t.y, t.z)
        nitroEmitRef.current.carYaw = headingRef.current
        nitroEmitRef.current.velX = vx
        nitroEmitRef.current.velY = nextVy
        nitroEmitRef.current.velZ = vz
        nitroEmitRef.current.exhaustOffsets = vehicle.exhaustOffsets
      }

      if (
        nextKmh !== lastReportedRef.current.speed ||
        reportedDrift !== lastReportedRef.current.drift
      ) {
        lastReportedRef.current = { speed: nextKmh, drift: reportedDrift }
        onTelemetryChange(nextKmh, reportedDrift)
      }

      const rawInputForGauge = readMergedDriveInput(keys, newFwdSpeed)
      const isBrakingNow =
        countdownNum > 0 ||
        tracker.raceFinished ||
        rawInputForGauge.handbrake ||
        (rawInputForGauge.throttle < -0.05 && newFwdSpeed > 0.6)
      const isReversingNow =
        !isLocked && rawInputForGauge.throttle < -0.05 && newFwdSpeed <= 0.6
      brakingActiveRef.current = isBrakingNow
      reversingActiveRef.current = isReversingNow
      updateVehicleLightsMaterials(lightsRig, {
        braking: isBrakingNow,
        reversing: isReversingNow,
      })

      const gearState = computeGearAndRpm(
        newFwdSpeed,
        nextKmh,
        rawInputForGauge.throttle,
        countdownNum > 0,
        tracker.elapsed,
        rpmRef.current,
        dt,
        gearRef.current,
        dynamics.topSpeedKmh,
      )
      rpmRef.current = gearState.rpm
      gearRef.current = gearState.gear
      liveHudTelemetry.player.x = poseRef.current.x
      liveHudTelemetry.player.z = poseRef.current.z
      liveHudTelemetry.player.yaw = headingRef.current
      liveHudTelemetry.player.speedKmh = nextKmh
      liveHudTelemetry.player.gear = gearState.gear
      liveHudTelemetry.player.rpm = gearState.rpm
      liveHudTelemetry.player.driftDeg = reportedDrift
      liveHudTelemetry.input.steer = rawInputForGauge.steer
      liveHudTelemetry.input.brake = rawInputForGauge.brake
      liveHudTelemetry.input.handbrake = rawInputForGauge.handbrake
      liveHudTelemetry.nitro.percent = Math.round(nitroStateRef.current.amount)
      liveHudTelemetry.nitro.active = nitroStep.active
      liveHudTelemetry.nitro.fromPad = nitroStep.padActive
      liveHudTelemetry.nitro.cooldown = nitroStep.cooldownActive
      liveHudTelemetry.nitro.emptyFlash = nitroStep.emptyFlash
      liveHudTelemetry.nitro.strength = nitroStep.strength
      liveHudTelemetry.nitro.gainFlash = comboStateRef.current.gainFlash
      liveHudTelemetry.combo.multiplier = comboStateRef.current.multiplier
      liveHudTelemetry.combo.timerRatio =
        comboStateRef.current.timerSec / DEFAULT_COMBO_CONFIG.comboWindowSec
      liveHudTelemetry.combo.activeDriftPts = comboStateRef.current.driftActive
        ? comboStateRef.current.driftPendingPts
        : 0
      liveHudTelemetry.combo.actionLabel = comboStateRef.current.actionLabel

      racingAudio.updateFrame({
        active: started && !tracker.raceFinished,
        vehicleId,
        rpm: gearState.rpm,
        gear: gearState.gear,
        throttle: rawInputForGauge.throttle,
        speedKmh: nextKmh,
        driftIntensity,
        isAirborne,
        cameraMode,
        nitroActive: nitroStep.active,
        nitroStrength: nitroStep.strength,
      })

      const blips: typeof liveHudTelemetry.cars = []
      for (let i = 0; i < trafficList.length; i++) {
        const tr = trafficList[i]
        if (!tr) continue
        blips.push({
          x: tr.x,
          z: tr.z,
          colorHex: tr.colorHex,
          oncoming: tr.oncoming ?? false,
        })
      }
      liveHudTelemetry.cars = blips

      // Dynamic chase tangent: only blend velocity vector when moving forward (prevents 180 flip in reverse)
      const totalSpeed = Math.hypot(vx, vz)
      if (newFwdSpeed > 2.0 && totalSpeed > 2.0) {
        const velDirX = vx / totalSpeed
        const velDirZ = vz / totalSpeed
        scratchTangent
          .set(velDirX * 0.55 + newFwdX * 0.45, 0, velDirZ * 0.55 + newFwdZ * 0.45)
          .normalize()
        moveYaw = Math.atan2(vx, vz)
      } else {
        scratchTangent.set(newFwdX, 0, newFwdZ)
        moveYaw = headingRef.current
      }

      const persp = state.camera as {
        fov?: number
        near?: number
        updateProjectionMatrix?: () => void
      }
      const desiredNear = selectedMode === 'race' && countdownNum > 0 ? 0.2 : cameraMode === 'cockpit' ? 0.08 : 0.2
      if (persp.near !== undefined && Math.abs(persp.near - desiredNear) > 0.01) {
        persp.near = desiredNear
        persp.updateProjectionMatrix?.()
      }

      if (tracker.carWrecked) {
        wreckElapsedRef.current += rawDt
        const wt = wreckElapsedRef.current
        const orbitAngle = headingRef.current + Math.PI * 0.72 + wt * 0.42
        const radius = 6.0 + Math.min(4.0, wt * 1.35)
        const height = 2.2 + Math.min(2.6, wt * 0.9)
        scratchCamPos.set(
          scratchPos.x + Math.sin(orbitAngle) * radius,
          scratchPos.y + height,
          scratchPos.z + Math.cos(orbitAngle) * radius,
        )
        scratchLookTarget.set(scratchPos.x, scratchPos.y + 0.65, scratchPos.z)
        state.camera.position.lerp(scratchCamPos, 1 - Math.exp(-4.5 * rawDt))
        smoothLookRef.current.lerp(scratchLookTarget, 1 - Math.exp(-6.5 * rawDt))
        state.camera.lookAt(smoothLookRef.current)
        if (persp.fov !== undefined && Math.abs(persp.fov - 56) > 0.2) {
          persp.fov += (56 - persp.fov) * (1 - Math.exp(-4 * rawDt))
          persp.updateProjectionMatrix?.()
        }
      } else if (selectedMode === 'race' && countdownNum > 0) {
        // Panoramic grid flyby showcasing all 5 lined-up racers during 1 - 2 - 3 countdown
        const p = Math.min(1, tracker.elapsed / RACE_COUNTDOWN_TOTAL_SEC)
        const camGridT = getGridProgressSlots(trackCurve.getLength(), track).camMid
        const gridMidPt = trackCurve.getPointAt(camGridT)
        const gridTan = trackCurve.getTangentAt(camGridT).normalize()
        const gridSide = scratchRight.crossVectors(WORLD_UP, gridTan).normalize()

        const desiredCamX = scratchPos.x - newFwdX * 7.1
        const desiredCamY = scratchPos.y + 2.65
        const desiredCamZ = scratchPos.z - newFwdZ * 7.1

        if (p < 0.62) {
          // Stage 1 (count 1 -> 2): elevated wide front-3/4 glide looking down the entire 5-car grid
          const q = p / 0.62
          const easeQ = q * q * (3 - 2 * q)
          const aheadDist = 26 - easeQ * 14
          const lateralDist = 6.2 - easeQ * 0.4
          const camH = 4.2 - easeQ * 0.6

          scratchCamPos
            .copy(gridMidPt)
            .addScaledVector(gridTan, aheadDist)
            .addScaledVector(gridSide, lateralDist)
            .addScaledVector(WORLD_UP, camH)

          scratchLookTarget
            .copy(gridMidPt)
            .addScaledVector(gridTan, -4 * easeQ)
            .addScaledVector(WORLD_UP, 0.9)
        } else {
          // Stage 2 (count 3 -> GO!): smooth sweep back behind player into racing chase view
          const q = (p - 0.62) / 0.38
          const easeQ = q * q * (3 - 2 * q)
          const midCam = new Vector3()
            .copy(gridMidPt)
            .addScaledVector(gridTan, 12)
            .addScaledVector(gridSide, 5.8)
            .addScaledVector(WORLD_UP, 3.6)

          const chaseEnd = new Vector3(desiredCamX, desiredCamY, desiredCamZ)
          scratchCamPos.lerpVectors(midCam, chaseEnd, easeQ)
          // Slight outward arc so camera sweeps gracefully around the side of the pack
          scratchCamPos.addScaledVector(gridSide, Math.sin(easeQ * Math.PI) * 5.2)
          scratchCamPos.y += Math.sin(easeQ * Math.PI) * 1.4

          const gridLook = new Vector3()
            .copy(gridMidPt)
            .addScaledVector(gridTan, -4)
            .addScaledVector(WORLD_UP, 0.9)
          const chaseLook = new Vector3(
            scratchPos.x + newFwdX * 4.2,
            scratchPos.y + 1.15,
            scratchPos.z + newFwdZ * 4.2,
          )
          scratchLookTarget.lerpVectors(gridLook, chaseLook, easeQ)
        }

        const persp = state.camera as { fov?: number; updateProjectionMatrix?: () => void }
        if (persp.fov !== undefined && Math.abs(persp.fov - 50) > 0.2) {
          persp.fov += (50 - persp.fov) * (1 - Math.exp(-6 * dt))
          persp.updateProjectionMatrix?.()
        }

        state.camera.position.copy(scratchCamPos)
        smoothLookRef.current.copy(scratchLookTarget)
        state.camera.lookAt(smoothLookRef.current)
      } else if (cameraMode === 'cockpit') {
        // Inside-Car Driver POV: wide FOV panoramic cockpit behind windshield & steering wheel
        impactShakeRef.current = Math.max(0, impactShakeRef.current - dt * 0.55)
        cockpitSuspEuler.set(
          bodyPitchRef.current + rampPitchRef.current,
          0,
          bodyRollRef.current + curbRollRef.current,
        )
        cockpitSuspQuat.setFromEuler(cockpitSuspEuler).premultiply(scratchQuat)

        scratchCamPos.copy(cockpitAnchor).applyQuaternion(cockpitSuspQuat).add(t)
        scratchCamPos.y += visualSinkRef.current
        if (nitroStep.active) {
          scratchCamPos.y += Math.sin(state.clock.elapsedTime * 48) * 0.009 * nitroStep.strength
        }

        // Look slightly level through the wide windshield with smooth apex gaze
        const apexLookX = wheelVisualSteerRef.current * 2.8
        scratchLookTarget
          .set(cockpitAnchor.x + apexLookX, cockpitAnchor.y - 0.05, cockpitAnchor.z + 24)
          .applyQuaternion(cockpitSuspQuat)
          .add(t)
        scratchLookTarget.y += visualSinkRef.current

        const targetFov =
          78 + Math.min(9, (totalSpeed / 58) * 9) + (nitroStep.active ? 5.5 * nitroStep.strength : 0)
        if (persp.fov !== undefined && Math.abs(persp.fov - targetFov) > 0.15) {
          persp.fov += (targetFov - persp.fov) * (1 - Math.exp(-6 * dt))
          persp.updateProjectionMatrix?.()
        }

        state.camera.position.copy(scratchCamPos)
        smoothLookRef.current.copy(scratchLookTarget)
        state.camera.lookAt(scratchLookTarget)
      } else {
        // Real gaming exterior cameras: Action Chase (1) or Pro Wide Track (2)
        // Smooth polar-arc camera yaw around the car prevents chord-cutting & turn stutter
        const isWide = cameraMode === 'wide'
        smoothChasePivotRef.current.copy(scratchPos)

        let desiredCamYaw = headingRef.current
        if (newFwdSpeed > 1.8 && totalSpeed > 1.8) {
          let driftOffset = moveYaw - headingRef.current
          while (driftOffset > Math.PI) driftOffset -= Math.PI * 2
          while (driftOffset < -Math.PI) driftOffset += Math.PI * 2
          desiredCamYaw = headingRef.current + driftOffset * 0.36
        }
        let camYawDiff = desiredCamYaw - camYawRef.current
        while (camYawDiff > Math.PI) camYawDiff -= Math.PI * 2
        while (camYawDiff < -Math.PI) camYawDiff += Math.PI * 2
        const yawFollowRate = isWide ? 7.2 : 8.4
        camYawRef.current += camYawDiff * (1 - Math.exp(-yawFollowRate * dt))

        scratchTangent.set(Math.sin(camYawRef.current), 0, Math.cos(camYawRef.current))

        // Impact shake + subtle high-boost tremble during active nitro surge
        impactShakeRef.current = Math.max(0, impactShakeRef.current - dt * 0.5)
        const boostShakeAmp = nitroStep.active ? 0.028 * nitroStep.strength : 0
        const shakeAmp = impactShakeRef.current * 0.45 + boostShakeAmp
        const shakeX = shakeAmp > 0.002 ? Math.sin(state.clock.elapsedTime * 42) * shakeAmp : 0
        const shakeY = shakeAmp > 0.002 ? Math.cos(state.clock.elapsedTime * 51) * shakeAmp * 0.65 : 0

        const boostBackOffset = nitroStep.active ? 0.52 * nitroStep.strength : 0
        const backDist = isWide
          ? -9.2 - Math.min(1.8, totalSpeed * 0.03) - boostBackOffset
          : -6.7 - Math.min(1.3, totalSpeed * 0.024) - boostBackOffset
        const camHeight = isWide ? 3.55 : 2.45
        const lookAhead = isWide ? 6.2 : 4.4
        const lookHeight = isWide ? 1.25 : 1.15

        scratchCamPos
          .copy(smoothChasePivotRef.current)
          .addScaledVector(scratchTangent, backDist)
          .addScaledVector(WORLD_UP, camHeight)
        scratchCamPos.x += shakeX
        scratchCamPos.y += shakeY

        scratchLookTarget
          .copy(smoothChasePivotRef.current)
          .addScaledVector(scratchTangent, lookAhead)
          .addScaledVector(WORLD_UP, lookHeight)

        const baseFov = isWide ? 56 : 50
        const targetFov =
          baseFov +
          Math.min(18, (totalSpeed / 58) * 18) +
          (nitroStep.active ? 6.5 * nitroStep.strength : 0)
        if (persp.fov !== undefined && Math.abs(persp.fov - targetFov) > 0.15) {
          persp.fov += (targetFov - persp.fov) * (1 - Math.exp(-5 * dt))
          persp.updateProjectionMatrix?.()
        }

        state.camera.position.copy(scratchCamPos)
        smoothLookRef.current.copy(scratchLookTarget)
        state.camera.lookAt(smoothLookRef.current)
      }
    }

    // Smooth suspension body roll, throttle/brake weight transfer pitch & road slope on visual mesh only
    bodyRollRef.current += (targetRoll - bodyRollRef.current) * (1 - Math.exp(-10 * dt))
    bodyPitchRef.current += (targetPitch - bodyPitchRef.current) * (1 - Math.exp(-9 * dt))

    if (suspensionGroupRef.current) {
      suspensionGroupRef.current.position.y = visualSinkRef.current
      suspensionGroupRef.current.rotation.order = 'YXZ'
      suspensionGroupRef.current.rotation.y = 0
      suspensionGroupRef.current.rotation.z = bodyRollRef.current + curbRollRef.current
      suspensionGroupRef.current.rotation.x = bodyPitchRef.current + rampPitchRef.current
    }

    // Spin wheels & steer front tires + steering wheel
    wheelSpinRef.current += (currentSpeedRef.current / vehicle.wheelRadius) * dt
    const visualSteer = wheelVisualSteerRef.current
    if (parts.fl) {
      parts.fl.rotation.y = visualSteer
      parts.fl.rotation.x = wheelSpinRef.current
    }
    if (parts.fr) {
      parts.fr.rotation.y = visualSteer
      parts.fr.rotation.x = wheelSpinRef.current
    }
    if (parts.rl) parts.rl.rotation.x = wheelSpinRef.current
    if (parts.rr) parts.rr.rotation.x = wheelSpinRef.current
    holdWheelsToRoad(parts, bodyRollRef.current, bodyPitchRef.current)
    if (parts.steeringWheel) parts.steeringWheel.rotation.z = -visualSteer * 2.2

    // Update rear-tire smoke & skid mark emitter
    const carYawNow = poseRef.current.yaw
    const fwdXNow = Math.sin(carYawNow)
    const fwdZNow = Math.cos(carYawNow)
    const leftXNow = Math.cos(carYawNow)
    const leftZNow = -Math.sin(carYawNow)
    const emit = driftEmitRef.current
    if (emit) {
      emit.active = driftIntensity > 0.15
      emit.intensity = driftIntensity
      emit.velX = velXZRef.current.x
      emit.velZ = velXZRef.current.z
      emit.moveYaw = moveYaw
      emit.rearLeft.set(
        scratchPos.x - fwdXNow * 1.34 + leftXNow * 0.8,
        scratchPos.y,
        scratchPos.z - fwdZNow * 1.34 + leftZNow * 0.8,
      )
      emit.rearRight.set(
        scratchPos.x - fwdXNow * 1.34 - leftXNow * 0.8,
        scratchPos.y,
        scratchPos.z - fwdZNow * 1.34 - leftZNow * 0.8,
      )
    }

    // Texel-snap directional shadow frustum to eliminate shadow edge shimmer while moving
    const shadowTexel = 150 / 2048
    const snapX = Math.round(scratchPos.x / shadowTexel) * shadowTexel
    const snapZ = Math.round(scratchPos.z / shadowTexel) * shadowTexel
    sunTarget.position.set(snapX, 0, snapZ)
    sunTarget.updateMatrixWorld()
    if (sunLightRef.current) {
      const sunOffset =
        track.isTunnelCircuit || track.isBlossomCircuit ? DAY_SUN_OFFSET : DUSK_SUN_OFFSET
      sunLightRef.current.position.set(
        snapX + sunOffset[0],
        sunOffset[1],
        snapZ + sunOffset[2],
      )
    }
  })

  if (!started) {
    return (
      <>
        <group
          ref={autoCarRef as React.RefObject<never>}
          position={[poseRef.current.x, poseRef.current.y, poseRef.current.z]}
          rotation={[0, poseRef.current.yaw, 0]}
        >
          <group ref={suspensionGroupRef as React.RefObject<never>}>
            <primitive object={displayScene} />
            <VehicleLights
              anchors={lightsRig.anchors}
              brakingRef={brakingActiveRef}
              reversingRef={reversingActiveRef}
            />
            <NitroTailFlames activeRef={nitroTailRef} exhaustOffsets={vehicle.exhaustOffsets} />
            <SeatedDriver
              steerAngleRef={steerAngleRef}
              seatPosition={vehicle.driverSeat.position}
              seatScale={vehicle.driverSeat.scale}
            />
          </group>
        </group>

        <RigidBody
          key={`auto-col-${vehicle.id}`}
          ref={autoColliderRef}
          type="kinematicPosition"
          colliders={false}
          friction={0}
          frictionCombineRule={CoefficientCombineRule.Min}
          position={[poseRef.current.x, poseRef.current.y, poseRef.current.z]}
          rotation={[0, poseRef.current.yaw, 0]}
        >
          <ConvexHullCollider args={[hulls.lower]} />
          <ConvexHullCollider args={[hulls.mid]} />
          <ConvexHullCollider args={[hulls.upper]} />
        </RigidBody>
      </>
    )
  }

  return (
    <>
      <group
        ref={playerVisualRef as React.RefObject<never>}
        position={[poseRef.current.x, poseRef.current.y, poseRef.current.z]}
        rotation={[0, poseRef.current.yaw, 0]}
      >
        <group ref={suspensionGroupRef as React.RefObject<never>}>
          <primitive object={displayScene} />
          <VehicleLights
            anchors={lightsRig.anchors}
            brakingRef={brakingActiveRef}
            reversingRef={reversingActiveRef}
          />
          <NitroTailFlames activeRef={nitroTailRef} exhaustOffsets={vehicle.exhaustOffsets} />
          <group visible={cameraMode !== 'cockpit'}>
            <SeatedDriver
              steerAngleRef={steerAngleRef}
              seatPosition={vehicle.driverSeat.position}
              seatScale={vehicle.driverSeat.scale}
            />
          </group>
        </group>
      </group>

      <RigidBody
        key={vehicle.id}
        name="player-vehicle"
        ref={bodyRef}
        type="dynamic"
        ccd
        colliders={false}
        enabledRotations={[false, true, false]}
        linearDamping={0}
        friction={0}
        frictionCombineRule={CoefficientCombineRule.Min}
        restitution={0}
        position={[poseRef.current.x, poseRef.current.y, poseRef.current.z]}
        rotation={[0, poseRef.current.yaw, 0]}
        onCollisionEnter={({ other }) => {
          if (!started) return
          const otherBody = other.rigidBody
          const otherSurf = getColliderSurface(other.collider)
          if (otherSurf === 'road' || otherSurf === 'sidewalk' || otherSurf === 'ramp') return

          const otherName = other.rigidBodyObject?.name ?? ''
          const isCarCrash = otherName.startsWith('traffic-car-')
          const speedNow = Math.hypot(velXZRef.current.x, velXZRef.current.z)
          const now = performance.now() / 1000

          const applyPlayerDamage = (rawDelta: number, blastPos: { x: number; y: number; z: number }) => {
            if (selectedMode === 'race') return
            const tracker = modeTrackerRef.current
            if (tracker.carWrecked || tracker.raceFinished) return
            if (now - lastDamageTimeRef.current < 0.35) return
            const dmgAdd = Math.max(1, Math.round(rawDelta))
            lastDamageTimeRef.current = now
            tracker.damagePct = Math.min(100, tracker.damagePct + dmgAdd)
            if (tracker.damagePct >= 100) {
              tracker.carWrecked = true
              tracker.raceFinished = true
              tracker.finishTimeSec = tracker.elapsed
              tracker.bannerText = 'CAR DESTROYED!'
              tracker.bannerTimer = 2.2
              tracker.bannerSeq += 1
              impactShakeRef.current = Math.max(impactShakeRef.current, 0.48)
              explosionRef.current = {
                x: blastPos.x,
                y: blastPos.y,
                z: blastPos.z,
                seq: explosionRef.current.seq + 1,
              }
              charWreckedCar(damageRig)
              racingAudio.playExplosion()
              if (bodyRef.current) {
                const curV = bodyRef.current.linvel()
                bodyRef.current.setLinvel(
                  { x: curV.x * 0.15, y: 2.6, z: curV.z * 0.15 },
                  true,
                )
                bodyRef.current.setAngvel({ x: 0.45, y: 1.4, z: -0.35 }, true)
              }
            }
            onModeHudChange({
              countdown: 0,
              lap: tracker.lap,
              totalLaps: RACE_TOTAL_LAPS,
              position: tracker.bestFinishPos,
              totalRacers: 1,
              score: tracker.score,
              nearMisses: tracker.nearMisses,
              distanceKm: tracker.distanceMeters / 1000,
              elapsedSec: tracker.finishTimeSec ?? tracker.elapsed,
              bannerText: tracker.bannerText,
              bannerSeq: tracker.bannerSeq,
              raceFinished: tracker.raceFinished,
              damagePct: tracker.damagePct,
              carWrecked: tracker.carWrecked,
              bestCombo: comboStateRef.current.bestCombo,
              standings: [],
            })
          }

          if (isCarCrash && otherBody) {
            const contactEntry = passHornRef.current.get(otherName.slice('traffic-car-'.length))
            if (contactEntry) contactEntry.contactUntil = modeTrackerRef.current.elapsed + 1.5

            // Two-car accident: preserve driving momentum and laterally deflect smoothly out of contact
            const pPos = bodyRef.current ? bodyRef.current.translation() : poseRef.current
            const bPos = otherBody.translation()
            const dx = pPos.x - bPos.x
            const dz = pPos.z - bPos.z
            const dist = Math.hypot(dx, dz) || 1
            const nx = dx / dist
            const nz = dz / dist

            const fwdXNow = Math.sin(poseRef.current.yaw)
            const fwdZNow = Math.cos(poseRef.current.yaw)
            const leftXNow = Math.cos(poseRef.current.yaw)
            const leftZNow = -Math.sin(poseRef.current.yaw)
            const leftDot = nx * leftXNow + nz * leftZNow
            const latDir = Math.abs(leftDot) > 0.2 ? Math.sign(leftDot) : 1
            const pushX = leftXNow * latDir * 5.4 + nx * 1.4
            const pushZ = leftZNow * latDir * 5.4 + nz * 1.4
            const impactAlignment = Math.abs(nx * fwdXNow + nz * fwdZNow)
            const speedRetention = Math.max(0.68, 0.96 - impactAlignment * 0.24)
            const preservedFwd = currentSpeedRef.current * speedRetention

            carImpactPreserveRef.current = {
              fwdSpeed: preservedFwd,
              pushVx: pushX,
              pushVz: pushZ,
              yawKick: latDir * -0.09,
              until: now + 0.08,
            }
            if (bodyRef.current && speedNow > 3) {
              bodyRef.current.setLinvel(
                {
                  x: fwdXNow * preservedFwd + pushX,
                  y: bodyRef.current.linvel().y,
                  z: fwdZNow * preservedFwd + pushZ,
                },
                true,
              )
            }
            if (now - lastCrashSparkRef.current > 0.22) {
              lastCrashSparkRef.current = now
              impactShakeRef.current = Math.max(impactShakeRef.current, 0.14)
              const midPt = {
                x: (pPos.x + bPos.x) * 0.5,
                y: pPos.y + 0.55,
                z: (pPos.z + bPos.z) * 0.5,
              }
              const prevGlassStage = damageRig.glassStage
              triggerWorldImpactDamage(
                damageRig,
                pPos,
                poseRef.current.yaw,
                midPt,
                Math.max(speedNow, 12),
              )
              racingAudio.playCarHorn({
                reason: 'crash',
                pan: Math.max(-0.85, Math.min(0.85, -leftDot * 0.65)),
              })
              if (damageRig.glassStage > prevGlassStage) {
                racingAudio.playGlassCrack(damageRig.glassStage === 2)
              }
              const botId = otherName.slice('traffic-car-'.length)
              const botState = trafficStatesRef.current.find((t) => t && t.id === botId)
              const otherVel = botState
                ? { x: botState.vx, z: botState.vz }
                : otherBody.linvel()
              const relSpeed = Math.hypot(
                velXZRef.current.x - otherVel.x,
                velXZRef.current.z - otherVel.z,
              )
              racingAudio.playCrash(
                relSpeed * (0.45 + 0.55 * impactAlignment),
                'car',
                impactAlignment < 0.4,
              )
              const crashDamage = Math.min(
                48,
                Math.max(6, relSpeed * (0.45 + 0.55 * impactAlignment) * 0.72),
              )
              applyPlayerDamage(crashDamage, pPos)
              if (speedNow > 11 && breakComboOnCrash(comboStateRef.current)) {
                modeTrackerRef.current.bannerText = 'COMBO LOST!'
                modeTrackerRef.current.bannerTimer = 0.85
                modeTrackerRef.current.bannerSeq += 1
              }
              sparkQueueRef.current.push({
                x: midPt.x,
                y: midPt.y,
                z: midPt.z,
                kind: 'crash',
              })
            }
            return
          }

          if (speedNow > 5.5 && now - lastCrashSparkRef.current > 0.26) {
            lastCrashSparkRef.current = now
            impactShakeRef.current = Math.max(impactShakeRef.current, 0.12)
            const curPos = bodyRef.current ? bodyRef.current.translation() : poseRef.current
            const carYaw = poseRef.current.yaw
            const fX = Math.sin(carYaw)
            const fZ = Math.cos(carYaw)
            const lX = Math.cos(carYaw)
            const lZ = -Math.sin(carYaw)

            // Locate closest barrier/building hit point along car axes for accurate dents & scratches
            const rayOrigin = { x: curPos.x, y: curPos.y + 0.55, z: curPos.z }
            const probeDirs = [
              { x: fX, y: 0, z: fZ },
              { x: -fX, y: 0, z: -fZ },
              { x: lX, y: 0, z: lZ },
              { x: -lX, y: 0, z: -lZ },
            ]
            const barrierOnly = (col: {
              parent: () => { bodyType: () => number; userData?: unknown } | null
            }) =>
              col.parent()?.bodyType() === rapier.RigidBodyType.Fixed &&
              getColliderSurface(col) === 'barrier'

            let bestToi = 99
            let wallImpactSpeed = speedNow * 0.6
            let hitWorld = {
              x: curPos.x + fX * 1.4,
              y: curPos.y + 0.55,
              z: curPos.z + fZ * 1.4,
            }
            for (const d of probeDirs) {
              const h = world.castRayAndGetNormal(
                new rapier.Ray(rayOrigin, d),
                3.2,
                true,
                undefined,
                undefined,
                undefined,
                bodyRef.current ?? undefined,
                barrierOnly,
              )
              if (h && h.timeOfImpact < bestToi) {
                bestToi = h.timeOfImpact
                wallImpactSpeed = Math.abs(
                  velXZRef.current.x * h.normal.x + velXZRef.current.z * h.normal.z,
                )
                hitWorld = {
                  x: rayOrigin.x + d.x * bestToi,
                  y: rayOrigin.y,
                  z: rayOrigin.z + d.z * bestToi,
                }
              }
            }

            const prevGlassStage = damageRig.glassStage
            triggerWorldImpactDamage(damageRig, curPos, carYaw, hitWorld, speedNow)
            racingAudio.playCrash(wallImpactSpeed, 'barrier', wallImpactSpeed < speedNow * 0.4)
            if (damageRig.glassStage > prevGlassStage) {
              racingAudio.playGlassCrack(damageRig.glassStage === 2)
            }
            if (speedNow > 7) {
              const wallDamage = Math.min(28, Math.max(3, (speedNow - 5) * 0.55))
              applyPlayerDamage(wallDamage, curPos)
            }
            if (speedNow > 11 && breakComboOnCrash(comboStateRef.current)) {
              modeTrackerRef.current.bannerText = 'COMBO LOST!'
              modeTrackerRef.current.bannerTimer = 0.85
              modeTrackerRef.current.bannerSeq += 1
            }
            sparkQueueRef.current.push({
              x: hitWorld.x,
              y: hitWorld.y,
              z: hitWorld.z,
              kind: 'crash',
            })
          }
        }}
      >
        <ConvexHullCollider args={[hulls.lower]} />
        <ConvexHullCollider args={[hulls.mid]} />
        <ConvexHullCollider args={[hulls.upper]} />
      </RigidBody>
    </>
  )
}

interface SceneReadySignalProps {
  onReady: () => void
}

function SceneReadySignal({ onReady }: SceneReadySignalProps) {
  const { gl, scene, camera } = useThree()
  const firedRef = useRef(false)

  useEffect(() => {
    if (firedRef.current) return

    let raf1 = 0
    let raf2 = 0

    gl.compile(scene, camera)

    raf1 = window.requestAnimationFrame(() => {
      raf2 = window.requestAnimationFrame(() => {
        if (!firedRef.current) {
          firedRef.current = true
          onReady()
        }
      })
    })

    return () => {
      window.cancelAnimationFrame(raf1)
      window.cancelAnimationFrame(raf2)
    }
  }, [gl, scene, camera, onReady])

  return null
}

export interface GameSceneProps {
  trackId: TrackId
  vehicleId: VehicleId
  playerPaintHex?: string | null
  selectedMode: GameModeId
  /** Set during a race in a private room; null against computer cars only */
  friendsRace?: FriendsRace | null
  started: boolean
  paused?: boolean
  raceSessionId: number
  cameraMode: DrivingCameraMode
  onCycleCamera: () => void
  onReady: () => void
  onCinematicChange: (label: string) => void
  onTelemetryChange: (speedKmh: number, driftDegrees: number) => void
  onModeHudChange: (state: ModeHudState) => void
  /** Sun shadow resolution from the graphics setting; 0 turns shadows off */
  shadowMapSize?: number
  /** Pace of the rival cars in Race mode */
  difficulty?: AiDifficulty
  driveHelp?: DriveHelpLevel
}

export const GameScene = memo(function GameScene({
  trackId,
  vehicleId,
  playerPaintHex = null,
  selectedMode,
  friendsRace = null,
  started,
  paused = false,
  raceSessionId,
  cameraMode,
  onCycleCamera,
  onReady,
  onCinematicChange,
  onTelemetryChange,
  onModeHudChange,
  shadowMapSize = 2048,
  difficulty = 'normal',
  driveHelp = 'off',
}: GameSceneProps) {
  const track = TRACK_BY_ID[trackId] ?? TRACK_BY_ID[DEFAULT_TRACK_ID]
  const trackCurveRef = useRef<CatmullRomCurve3 | null>(null)
  const sunLightRef = useRef<Object3D>(null)
  const ambientLightRef = useRef<AmbientLight>(null)
  const hemiLightRef = useRef<HemisphereLight>(null)
  const fogRef = useRef<Fog>(null)
  const tunnelWarmLightRef = useRef<PointLight>(null)
  const tunnelBlueLightRef = useRef<PointLight>(null)
  const playerSplineRef = useRef(0.02)
  const playerRaceProgressRef = useRef(0)
  const trafficStatesRef = useRef<TrafficRuntimeState[]>([])
  const racePausedRef = useRef(false)
  const userPausedRef = useRef(paused)
  userPausedRef.current = paused
  const lastSyncedRaceSessionRef = useRef(-1)
  if (started && selectedMode === 'race' && lastSyncedRaceSessionRef.current !== raceSessionId) {
    lastSyncedRaceSessionRef.current = raceSessionId
    racePausedRef.current = true
  }
  const sparkQueueRef = useRef<SparkBurstRequest[]>([])
  const explosionRef = useRef<CarExplosionState>({ x: 0, y: 0, z: 0, seq: 0 })
  const wreckSlowMoRef = useRef(false)
  const pendingPoleSmashRef = useRef<
    Array<{ kind: StreetPoleKind; pos: [number, number, number]; speed: number }>
  >([])
  const [roadSignContext, setRoadSignContext] = useState<RoadSignPlacementContext | null>(null)
  const [obstacleCurve, setObstacleCurve] = useState<CatmullRomCurve3 | null>(null)
  const [streetPoles, setStreetPoles] = useState<StreetPoleSpawn[]>([])
  const [boostPads, setBoostPads] = useState<BoostPadConfig[]>([])
  const [propResetVersion, setPropResetVersion] = useState(0)
  const playerWorldPosRef = useRef({
    x: track.spawnFallback[0],
    y: track.spawnFallback[1],
    z: track.spawnFallback[2],
  })
  const pendingBoostPadQueueRef = useRef<BoostPadConfig[]>([])
  const driftEmitRef = useRef<DriftEmitState>({
    active: false,
    intensity: 0,
    rearLeft: new Vector3(),
    rearRight: new Vector3(),
    velX: 0,
    velZ: 0,
    moveYaw: 0,
  })
  const nitroEmitRef = useRef<NitroEmitState>({
    active: false,
    strength: 0,
    carPos: new Vector3(),
    carYaw: 0,
    velX: 0,
    velY: 0,
    velZ: 0,
    exhaustOffsets: [],
  })

  useEffect(() => {
    setPropResetVersion((v) => v + 1)
  }, [started, selectedMode, raceSessionId])

  const sunTarget = useMemo(() => {
    const obj = new Object3D()
    obj.position.set(track.spawnFallback[0], 0, track.spawnFallback[2] + 3)
    return obj
  }, [track.spawnFallback])

  const handleCurveReady = useMemo(
    () => (curve: CatmullRomCurve3) => {
      trackCurveRef.current = curve
      setObstacleCurve(curve)
    },
    [],
  )

  const handleRoadSignsReady = useMemo(
    () => (context: RoadSignPlacementContext) => {
      setRoadSignContext(context)
    },
    [],
  )

  const handlePolesReady = useMemo(
    () => (poles: StreetPoleSpawn[]) => {
      setStreetPoles(poles)
    },
    [],
  )

  const handleBoostPadsReady = useMemo(
    () => (pads: BoostPadConfig[]) => {
      setBoostPads(pads)
      if (selectedMode !== 'race') {
        liveHudTelemetry.boostPads = []
      }
    },
    [selectedMode],
  )

  useEffect(() => {
    if (selectedMode !== 'race') {
      liveHudTelemetry.boostPads = []
    } else {
      liveHudTelemetry.boostPads = boostPads.map((p) => ({
        x: p.position[0],
        z: p.position[2],
      }))
    }
  }, [selectedMode, boostPads])

  const handleBoostPadTrigger = useMemo(
    () => (pad: BoostPadConfig) => {
      pendingBoostPadQueueRef.current.push(pad)
    },
    [],
  )

  const handlePoleHit = useMemo(
    () => (kind: StreetPoleKind, pos: [number, number, number], speed: number) => {
      pendingPoleSmashRef.current.push({ kind, pos, speed })
      sparkQueueRef.current.push({ x: pos[0], y: pos[1], z: pos[2], kind: 'pole' })
    },
    [],
  )

  const isDayMap = Boolean(track.isTunnelCircuit || track.isBlossomCircuit)

  return (
    <>
      {!isDayMap && <color attach="background" args={[track.skyTheme.bg]} />}
      <fog
        ref={fogRef}
        attach="fog"
        args={[track.skyTheme.fog, track.skyTheme.fogNear, track.skyTheme.fogFar]}
      />

      {!isDayMap && <RealisticSky sunDirection={DUSK_SUN_OFFSET} mode="dusk" />}

      <ambientLight ref={ambientLightRef} intensity={isDayMap ? 0.4 : 0.42} />
      <hemisphereLight
        ref={hemiLightRef}
        args={
          isDayMap
            ? ['#dceeff', '#4f6b3c', 0.52]
            : ['#b8a5e8', '#151221', 0.64]
        }
      />
      {track.isTunnelCircuit && (
        <>
          <pointLight
            ref={tunnelWarmLightRef}
            color="#ffe2b5"
            intensity={0}
            distance={52}
            decay={1.5}
          />
          <pointLight
            ref={tunnelBlueLightRef}
            color="#38bdf8"
            intensity={0}
            distance={42}
            decay={1.6}
          />
        </>
      )}
      <TunnelAtmosphereController
        enabled={Boolean(track.isTunnelCircuit)}
        ambientRef={ambientLightRef}
        hemiRef={hemiLightRef}
        sunRef={sunLightRef}
        fogRef={fogRef}
        warmLightRef={tunnelWarmLightRef}
        blueLightRef={tunnelBlueLightRef}
      />
      <primitive object={sunTarget} />
      <directionalLight
        // A new light is how three.js picks up a different shadow map size
        key={shadowMapSize}
        ref={sunLightRef as React.RefObject<never>}
        position={
          isDayMap
            ? [
                track.spawnFallback[0] + DAY_SUN_OFFSET[0],
                DAY_SUN_OFFSET[1],
                track.spawnFallback[2] + DAY_SUN_OFFSET[2],
              ]
            : [-130 + DUSK_SUN_OFFSET[0], DUSK_SUN_OFFSET[1], 153 + DUSK_SUN_OFFSET[2]]
        }
        target={sunTarget}
        color={isDayMap ? '#fff6e5' : '#ffe2c4'}
        intensity={isDayMap ? 1.65 : 2.25}
        castShadow={shadowMapSize > 0}
        shadow-mapSize-width={shadowMapSize || 1}
        shadow-mapSize-height={shadowMapSize || 1}
        shadow-camera-near={1}
        shadow-camera-far={260}
        shadow-camera-left={-75}
        shadow-camera-right={75}
        shadow-camera-top={75}
        shadow-camera-bottom={-75}
        shadow-bias={-0.0004}
        shadow-normalBias={0.03}
      />

      {isDayMap ? (
        <SceneEnvironment
          hdriUrl={DAY_HDRI_URL}
          background={true}
          backgroundBlurriness={0}
          backgroundIntensity={0.8}
          environmentIntensity={0.58}
        />
      ) : (
        <SceneEnvironment background={false} environmentIntensity={1.08} />
      )}

      <ClassicMap
        key={track.id}
        track={track}
        onCurveReady={handleCurveReady}
        onRoadSignsReady={handleRoadSignsReady}
        onPolesReady={handlePolesReady}
        onBoostPadsReady={handleBoostPadsReady}
      />

      {selectedMode === 'race' && (
        <TrackBoostPads
          pads={boostPads}
          playerPosRef={playerWorldPosRef}
          onBoostTriggered={handleBoostPadTrigger}
        />
      )}

      <InteractiveStreetPoles
        poles={streetPoles}
        resetVersion={propResetVersion}
        onPoleHit={handlePoleHit}
      />

      {track.hasRoadSigns && (
        <TrackRoadSigns
          context={roadSignContext}
          resetVersion={propResetVersion}
          onSignHit={handlePoleHit}
        />
      )}

      {(track.isTunnelCircuit || track.isBlossomCircuit) && (
        <TrackObstacles
          track={track}
          curve={obstacleCurve}
          resetVersion={propResetVersion}
          onObstacleHit={handlePoleHit}
        />
      )}

      <HeroDriveVehicle
        track={track}
        vehicleId={vehicleId}
        playerPaintHex={playerPaintHex}
        selectedMode={selectedMode}
        friendsRace={friendsRace}
        started={started}
        paused={paused}
        driveHelp={driveHelp}
        raceSessionId={raceSessionId}
        cameraMode={cameraMode}
        onCycleCamera={onCycleCamera}
        trackCurveRef={trackCurveRef}
        splineProgressRef={playerSplineRef}
        playerRaceProgressRef={playerRaceProgressRef}
        playerWorldPosRef={playerWorldPosRef}
        driftEmitRef={driftEmitRef}
        nitroEmitRef={nitroEmitRef}
        pendingBoostPadQueueRef={pendingBoostPadQueueRef}
        trafficStatesRef={trafficStatesRef}
        racePausedRef={racePausedRef}
        sparkQueueRef={sparkQueueRef}
        explosionRef={explosionRef}
        wreckSlowMoRef={wreckSlowMoRef}
        pendingPoleSmashRef={pendingPoleSmashRef}
        sunLightRef={sunLightRef}
        sunTarget={sunTarget}
        onCinematicChange={onCinematicChange}
        onTelemetryChange={onTelemetryChange}
        onModeHudChange={onModeHudChange}
      />

      <DriftEffects emitRef={driftEmitRef} />
      <NitroTrailParticles emitRef={nitroEmitRef} />
      <ImpactSparks burstQueueRef={sparkQueueRef} />
      <CarExplosionEffect
        explosionRef={explosionRef}
        playerPosRef={playerWorldPosRef}
        slowMoRef={wreckSlowMoRef}
      />

      {started && friendsRace && (
        <FriendsCars
          race={friendsRace}
          track={track}
          trackCurveRef={trackCurveRef}
          trafficStatesRef={trafficStatesRef}
          racePausedRef={racePausedRef}
          userPausedRef={userPausedRef}
          wreckSlowMoRef={wreckSlowMoRef}
          playerProgressRef={playerRaceProgressRef}
        />
      )}

      {started && !friendsRace && (
        <ModeTrafficVehicles
          difficulty={difficulty}
          track={track}
          mode={selectedMode}
          playerVehicleId={vehicleId}
          raceSessionId={raceSessionId}
          playerStartProgressRef={playerSplineRef}
          trackCurveRef={trackCurveRef}
          trafficStatesRef={trafficStatesRef}
          racePausedRef={racePausedRef}
          userPausedRef={userPausedRef}
          wreckSlowMoRef={wreckSlowMoRef}
          playerProgressRef={playerRaceProgressRef}
        />
      )}

      <SceneReadySignal
        key={`${track.id}-${started ? raceSessionId : 'lobby'}`}
        onReady={onReady}
      />
    </>
  )
})
