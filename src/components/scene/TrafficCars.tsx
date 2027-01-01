import { useEffect, useMemo, useRef } from 'react'
import { useFrame } from '@react-three/fiber'
import { useGLTF } from '@react-three/drei'
import {
  CoefficientCombineRule,
  ConvexHullCollider,
  CuboidCollider,
  RigidBody,
  useRapier,
  type RapierRigidBody,
} from '@react-three/rapier'
import { Box3, CatmullRomCurve3, Euler, Mesh, Object3D, Quaternion, Vector3 } from 'three'
import type { GameModeId } from '../MainMenu'
import { type TrackConfig } from '../../data/tracks'
import { BOT_PAINT_SWATCHES, VEHICLE_BY_ID, VEHICLES, type VehicleId } from '../../data/vehicles'
import { IS_PHONE } from '../../utils/device'
import { leadingProgress, raceSeconds, reportCar, reportFinish, type CarState } from '../../net/friends'
import { buildRaceBotProfiles, type AiDifficulty, type RaceBotPaceProfile } from '../../utils/vehiclePhysics'
import { buildVehicleLightsRig, updateVehicleLightsMaterials } from '../../utils/carLights'
import { NitroTailFlames } from '../NitroEffects'
import { VehicleLights } from '../VehicleLights'
import { disposeCarDamageRig, prepareDamageableCar } from '../../utils/carDamage'
import { RACE_COUNTDOWN_TOTAL_SEC, RACE_TOTAL_LAPS, WORLD_UP } from './sceneConstants'
import { SeatedDriver } from './SeatedDriver'
import { getGridProgressSlots, lateralOffsetAt, progressToCurveT, shuffleArray, wrappedProgressOffset } from './trackMath'
import { getVehicleGeometryHulls } from './vehicleHulls'
import { holdWheelsToRoad, sampleVehicleGroundSurface } from './groundSampling'
import { triggerWorldImpactDamage } from './impactDamage'

/** On phones, other cars are drawn up to this distance (metres) */
export const PHONE_CAR_RANGE_M = 260

export interface TrafficRuntimeState {
  id: string
  name: string
  colorHex: string
  x: number
  z: number
  vx: number
  vz: number
  latOffset: number
  curveT: number
  speed: number
  lap: number
  totalProgress: number
  finished: boolean
  finishTimeSec: number | null
  cooldown: number
  oncoming?: boolean
}

export interface TrafficCarSpec {
  id: string
  vehicleId: VehicleId
  name: string
  url: string
  paintColor: string
  accentColor: string
  initialProgress: number
  lateralOffset: number
  speed: number
  direction: 1 | -1
  weaveAmp?: number
  isRaceBot?: boolean
  isWrongSide?: boolean
  raceProfile?: RaceBotPaceProfile
}

interface TrafficCarProps extends TrafficCarSpec {
  startLineT: number
  slotIndex: number
  trackCurveRef: React.RefObject<CatmullRomCurve3 | null>
  trafficStatesRef: React.RefObject<TrafficRuntimeState[]>
  racePausedRef: React.RefObject<boolean>
  userPausedRef: React.RefObject<boolean>
  wreckSlowMoRef: React.RefObject<boolean>
  playerProgressRef: React.RefObject<number>
  /** In a race with friends: this device drives the car and sends its position to the others */
  shared?: {
    /** Where another device left off driving it */
    resume?: CarState
    finishTimeSec?: number
  }
}

export function TrafficCar({
  id,
  vehicleId,
  name,
  url,
  paintColor,
  accentColor,
  initialProgress,
  lateralOffset,
  speed,
  direction,
  weaveAmp = 0,
  isRaceBot = false,
  isWrongSide = false,
  raceProfile,
  startLineT,
  slotIndex,
  trackCurveRef,
  trafficStatesRef,
  racePausedRef,
  userPausedRef,
  wreckSlowMoRef,
  playerProgressRef,
  shared,
}: TrafficCarProps) {
  const resume = shared?.resume
  const { rapier, world } = useRapier()
  const { scene } = useGLTF(url)
  const vehicleConfig = useMemo(
    () => VEHICLE_BY_ID[vehicleId] ?? VEHICLES[0],
    [vehicleId],
  )
  const rbRef = useRef<RapierRigidBody>(null)
  const visualGroupRef = useRef<Object3D>(null)
  const tiltGroupRef = useRef<Object3D>(null)
  const progressRef = useRef(
    resume && trackCurveRef.current
      ? progressToCurveT(resume.progress, startLineT, trackCurveRef.current.closed)
      : initialProgress,
  )
  const cumulativeProgressRef = useRef(
    resume?.progress ?? (direction === 1 ? wrappedProgressOffset(initialProgress, startLineT) : 0),
  )
  const lapRef = useRef(resume?.lap ?? 1)
  const finishedRef = useRef(shared?.finishTimeSec !== undefined)
  const finishTimeRef = useRef<number | null>(shared?.finishTimeSec ?? null)
  const raceClockRef = useRef(resume ? Math.max(0, raceSeconds() - RACE_COUNTDOWN_TOTAL_SEC) : 0)
  const wheelSpinRef = useRef(0)
  const steerRef = useRef(0)
  const currentSpeedRef = useRef(resume?.speed ?? 0)
  const smoothYawRef = useRef<number | null>(resume?.yaw ?? null)
  const rampPitchRef = useRef(0)
  const rollRef = useRef(0)
  const pitchRef = useRef(0)
  const botYRef = useRef(resume?.y ?? 0.1)
  const botVyRef = useRef(0)
  const bumpWobbleRef = useRef(0)
  const hitLateralOffsetRef = useRef(0)
  const hitLateralVelRef = useRef(0)
  const hitYawOffsetRef = useRef(0)
  const hitSpeedBoostRef = useRef(0)
  const lastBotHitAtRef = useRef(-10)
  const aiLaneOffsetRef = useRef(
    resume && trackCurveRef.current
      ? lateralOffsetAt(trackCurveRef.current, progressRef.current, resume.x, resume.z)
      : lateralOffset,
  )
  const desiredLaneRef = useRef(lateralOffset)
  const aiNitroTimerRef = useRef(0)
  const aiNitroCooldownRef = useRef(2.8 + slotIndex * 1.4)
  const botNitroTailRef = useRef<{ active: boolean; strength: number }>({
    active: false,
    strength: 0,
  })

  const scratchPos = useMemo(() => new Vector3(), [])
  const scratchTangent = useMemo(() => new Vector3(), [])
  const scratchNextTangent = useMemo(() => new Vector3(), [])
  const scratchLookTangent = useMemo(() => new Vector3(), [])
  const scratchRight = useMemo(() => new Vector3(), [])
  const scratchEuler = useMemo(() => new Euler(0, 0, 0, 'YXZ'), [])
  const scratchQuat = useMemo(() => new Quaternion(), [])

  const { botDamageRig, botLightsRig, clonedScene, groundOffsetY, wheels, hulls } = useMemo(() => {
    const sourceHulls = getVehicleGeometryHulls(scene)
    const rig = prepareDamageableCar(scene, {
      primaryMat: vehicleConfig.paintMaterial,
      primaryHex: paintColor,
      accentMat: vehicleConfig.accentMaterial,
      accentHex: accentColor,
    })
    const clone = rig.rootScene
    if (!isRaceBot) {
      clone.traverse((obj) => {
        if (obj instanceof Mesh) {
          obj.castShadow = false
        }
      })
    }
    const botLights = buildVehicleLightsRig(clone, rig.clonedMaterials)
    updateVehicleLightsMaterials(botLights, {
      braking: false,
      reversing: false,
    })
    const box = new Box3().setFromObject(clone)
    const offset = Number.isFinite(box.min.y) ? -box.min.y : 0

    const found: {
      fl?: Object3D
      fr?: Object3D
      rl?: Object3D
      rr?: Object3D
      steeringWheel?: Object3D
    } = {}

    clone.traverse((obj) => {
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

    return {
      botDamageRig: rig,
      botLightsRig: botLights,
      clonedScene: clone,
      groundOffsetY: offset,
      wheels: found,
      hulls: sourceHulls,
    }
  }, [scene, vehicleConfig, paintColor, accentColor])

  const botBrakeRef = useRef(false)
  const botRevRef = useRef(false)
  const avoidCooldownRef = useRef((slotIndex % 6) * 0.03)

  useEffect(() => {
    return () => {
      disposeCarDamageRig(botDamageRig)
    }
  }, [botDamageRig])

  const initPose = useMemo(() => {
    if (resume) {
      return {
        position: [resume.x, resume.y + groundOffsetY, resume.z] as [number, number, number],
        rotation: [0, resume.yaw, 0] as [number, number, number],
      }
    }
    const curve = trackCurveRef.current
    if (!curve) {
      return {
        position: [-130, 0.1 + groundOffsetY, 150] as [number, number, number],
        rotation: [0, Math.PI / 2, 0] as [number, number, number],
      }
    }
    const p = curve.getPointAt(initialProgress)
    const tang = curve.getTangentAt(initialProgress).normalize()
    const right = new Vector3().crossVectors(WORLD_UP, tang).normalize()
    p.addScaledVector(right, lateralOffset)
    const yaw = Math.atan2(tang.x * direction, tang.z * direction)
    return {
      position: [p.x, p.y + groundOffsetY, p.z] as [number, number, number],
      rotation: [0, yaw, 0] as [number, number, number],
    }
  }, [resume, trackCurveRef, initialProgress, lateralOffset, direction, groundOffsetY])

  useFrame((state, rawDelta) => {
    const rb = rbRef.current
    const curve = trackCurveRef.current
    if (!rb || !curve) return

    const dt = Math.min(0.05, rawDelta) * (wreckSlowMoRef.current ? 0.25 : 1)
    if (userPausedRef.current) return
    const paused = racePausedRef.current
    if (paused) {
      raceClockRef.current = 0
      currentSpeedRef.current = 0
      progressRef.current = initialProgress
      aiLaneOffsetRef.current = lateralOffset
      hitLateralOffsetRef.current = 0
      hitLateralVelRef.current = 0
      hitYawOffsetRef.current = 0
      hitSpeedBoostRef.current = 0
      smoothYawRef.current = null
      botNitroTailRef.current.active = false
      botNitroTailRef.current.strength = 0

      curve.getPointAt(initialProgress, scratchPos)
      curve.getTangentAt(initialProgress, scratchTangent).normalize()
      scratchRight.crossVectors(WORLD_UP, scratchTangent).normalize()
      scratchPos.addScaledVector(scratchRight, lateralOffset)

      const gridYaw = Math.atan2(scratchTangent.x * direction, scratchTangent.z * direction)
      const fwdX = Math.sin(gridYaw)
      const fwdZ = Math.cos(gridYaw)
      const leftXBot = Math.cos(gridYaw)
      const leftZBot = -Math.sin(gridYaw)
      const botGround = sampleVehicleGroundSurface(
        world,
        rapier,
        rb,
        scratchPos.x,
        scratchPos.z,
        botYRef.current,
        fwdX,
        fwdZ,
        leftXBot,
        leftZBot,
      )
      const supportY = botGround.hasHit ? botGround.physicsSupportY : scratchPos.y
      botYRef.current = supportY
      botVyRef.current = 0

      scratchEuler.set(0, gridYaw, 0)
      scratchQuat.setFromEuler(scratchEuler)
      rb.setTranslation(
        { x: scratchPos.x, y: supportY + groundOffsetY, z: scratchPos.z },
        true,
      )
      rb.setRotation(
        { x: scratchQuat.x, y: scratchQuat.y, z: scratchQuat.z, w: scratchQuat.w },
        true,
      )
      if (visualGroupRef.current) {
        visualGroupRef.current.position.set(
          scratchPos.x,
          supportY + groundOffsetY,
          scratchPos.z,
        )
        visualGroupRef.current.quaternion.copy(scratchQuat)
      }
      if (!botBrakeRef.current) {
        botBrakeRef.current = true
        updateVehicleLightsMaterials(botLightsRig, { braking: true, reversing: false })
      }
      if (shared) {
        reportCar(id, {
          x: scratchPos.x,
          y: supportY,
          z: scratchPos.z,
          yaw: gridYaw,
          speed: 0,
          steer: 0,
          progress: cumulativeProgressRef.current,
          lap: 1,
          nitro: false,
        })
      }
      trafficStatesRef.current[slotIndex] = {
        id,
        name,
        colorHex: paintColor,
        x: scratchPos.x,
        z: scratchPos.z,
        vx: 0,
        vz: 0,
        latOffset: lateralOffset,
        curveT: initialProgress,
        speed: 0,
        lap: lapRef.current,
        totalProgress: cumulativeProgressRef.current,
        finished: finishedRef.current,
        finishTimeSec: finishTimeRef.current,
        cooldown: trafficStatesRef.current[slotIndex]?.cooldown ?? 0,
        oncoming: direction < 0,
      }
      return
    }
    raceClockRef.current += dt
    const prevT = progressRef.current
    const curveLen = Math.max(100, curve.getLength())

    // Compute true path curvature (rad/m) ahead for physical centripetal cornering limits
    const dsStep = 0.014
    const dsLook = 0.032
    const sampleT = (tVal: number) =>
      curve.closed ? ((tVal % 1) + 1) % 1 : Math.max(0, Math.min(0.998, tVal))
    curve.getTangentAt(sampleT(prevT), scratchTangent).normalize()
    curve.getTangentAt(sampleT(prevT + direction * dsStep), scratchNextTangent).normalize()
    curve.getTangentAt(sampleT(prevT + direction * dsLook), scratchLookTangent).normalize()

    const turnCross =
      (scratchTangent.x * scratchNextTangent.z - scratchTangent.z * scratchNextTangent.x) *
      direction
    const nearDot = Math.max(
      -1,
      Math.min(1, scratchTangent.x * scratchNextTangent.x + scratchTangent.z * scratchNextTangent.z),
    )
    const lookCross =
      (scratchTangent.x * scratchLookTangent.z - scratchTangent.z * scratchLookTangent.x) *
      direction
    const lookDot = Math.max(
      -1,
      Math.min(1, scratchTangent.x * scratchLookTangent.x + scratchTangent.z * scratchLookTangent.z),
    )
    const thetaNear = Math.abs(Math.atan2(turnCross, nearDot))
    const thetaLook = Math.abs(Math.atan2(lookCross, lookDot))
    const curvature = Math.max(
      thetaNear / Math.max(4, dsStep * curveLen),
      (thetaLook / Math.max(8, dsLook * curveLen)) * 0.88,
    )
    const latAccelLimit = raceProfile ? raceProfile.lateralGripMs2 : 21
    const cornerSpeedLimit =
      curvature > 0.0018 ? Math.sqrt(latAccelLimit / curvature) : 999

    // Asymmetric race AI pacing, slipstream draft & straightaway nitro bursts
    let paceOffset = 0
    let aiNitroBonus = 0
    let aiNitroActiveNow = false
    if (isRaceBot && raceProfile && !finishedRef.current && !paused) {
      const rivalProgress = shared
        ? leadingProgress(playerProgressRef.current)
        : playerProgressRef.current
      const gap = cumulativeProgressRef.current - rivalProgress

      // Never hand out easy victories when AI holds the lead; apply firm chase pressure behind player
      if (gap > 0.24) {
        paceOffset = -Math.min(1.8, (gap - 0.24) * 10)
      } else if (gap < -0.015) {
        const behindGap = -gap - 0.015
        paceOffset = Math.min(7.2, (1.4 + behindGap * 64) * raceProfile.chaseAggression)
      }

      if (gap < -0.003 && gap > -0.045) {
        paceOffset += 2.2 // Slipstream draft pull
      }

      if (aiNitroTimerRef.current > 0) {
        aiNitroTimerRef.current = Math.max(0, aiNitroTimerRef.current - dt)
        aiNitroBonus = raceProfile.nitroBurstMs
        aiNitroActiveNow = true
      } else {
        aiNitroCooldownRef.current = Math.max(0, aiNitroCooldownRef.current - dt)
        if (
          aiNitroCooldownRef.current <= 0 &&
          curvature < 0.0065 &&
          (gap < 0.045 || slotIndex === 0)
        ) {
          aiNitroTimerRef.current = 2.1
          aiNitroCooldownRef.current = raceProfile.nitroCooldownSec
          aiNitroBonus = raceProfile.nitroBurstMs
          aiNitroActiveNow = true
        }
      }
    }

    botNitroTailRef.current.active = aiNitroActiveNow && !paused && !finishedRef.current
    botNitroTailRef.current.strength = aiNitroActiveNow ? 1.05 : 0

    // Realistic car-to-car accident recovery: spring lateral knockback back to lane without slowing down
    hitLateralVelRef.current -= hitLateralOffsetRef.current * 14 * dt
    hitLateralVelRef.current *= Math.exp(-5.2 * dt)
    hitLateralOffsetRef.current = Math.max(
      -3.8,
      Math.min(3.8, hitLateralOffsetRef.current + hitLateralVelRef.current * dt),
    )
    hitYawOffsetRef.current *= Math.exp(-4.2 * dt)
    hitSpeedBoostRef.current *= Math.exp(-1.9 * dt)

    const baseStraight = raceProfile ? raceProfile.straightSpeedMs : speed
    const wrongSideComplexity = isWrongSide ? Math.min(1.4, raceClockRef.current / 35) : 0
    const effectiveStraight = isWrongSide
      ? baseStraight * (0.82 + 0.34 * wrongSideComplexity)
      : baseStraight
    let desiredCruisingSpeed = finishedRef.current
      ? !curve.closed && prevT >= 0.992
        ? 0
        : 24
      : Math.max(
          15,
          Math.min(
            effectiveStraight + paceOffset + aiNitroBonus + hitSpeedBoostRef.current,
            cornerSpeedLimit + hitSpeedBoostRef.current * 0.5,
          ),
        )

    // Non-race traffic avoidance & lane pacing (throttled & allocation-free)
    if (!isRaceBot && !paused) {
      avoidCooldownRef.current -= dt
      const allBots = trafficStatesRef.current
      const allowedLanes = isWrongSide
        ? [-3.6, 0, 3.6]
        : direction < 0
          ? [-4.8, -1.8]
          : [1.8, 4.8]

      for (let i = 0; i < allBots.length; i++) {
        const other = allBots[i]
        if (!other || other.id === id) continue
        if (Boolean(other.oncoming) !== (direction < 0)) continue

        let dtAhead = (other.curveT - prevT) * direction
        if (dtAhead < 0) dtAhead += 1
        if (dtAhead > 0.5) dtAhead -= 1
        const aheadM = dtAhead * curveLen

        if (aheadM > 0 && aheadM < 28 && Math.abs(other.latOffset - desiredLaneRef.current) < 2.2) {
          let switched = false
          if (avoidCooldownRef.current <= 0) {
            avoidCooldownRef.current = 0.2
            for (let li = 0; li < allowedLanes.length; li++) {
              const cand = allowedLanes[li]
              if (Math.abs(cand - desiredLaneRef.current) <= 1.2) continue
              let blocked = false
              for (let bi = 0; bi < allBots.length; bi++) {
                const b = allBots[bi]
                if (!b || b.id === id || Boolean(b.oncoming) !== (direction < 0)) continue
                let dtSep = Math.abs(b.curveT - prevT)
                if (dtSep > 0.5) dtSep = 1 - dtSep
                if (dtSep * curveLen < 22 && Math.abs(b.latOffset - cand) < 2.2) {
                  blocked = true
                  break
                }
              }
              if (!blocked) {
                desiredLaneRef.current = cand
                switched = true
                break
              }
            }
          }
          if (!switched) {
            const followCap =
              aheadM < 11 ? Math.max(0, other.speed * 0.45) : Math.max(6, other.speed * (aheadM / 22))
            desiredCruisingSpeed = Math.min(desiredCruisingSpeed, followCap)
          }
          break
        }
      }
    }

    const targetBotSpeed = paused ? 0 : desiredCruisingSpeed
    const prevBotSpeed = currentSpeedRef.current
    if (paused) {
      raceClockRef.current = 0
      currentSpeedRef.current = 0
    } else if (targetBotSpeed >= prevBotSpeed) {
      const ratio = prevBotSpeed / Math.max(1, baseStraight)
      const gearFactor =
        ratio < 0.14
          ? 0.68 + (ratio / 0.14) * 0.4
          : ratio < 0.38
            ? 1.08
            : Math.max(0.52, 1.08 - (ratio - 0.38) * 0.84)
      const baseBotAccel = 8.4 * (raceProfile ? raceProfile.accelResponse / 2.2 : 1.15)
      const maxAccel = (aiNitroActiveNow ? baseBotAccel + 7.5 : baseBotAccel) * gearFactor
      currentSpeedRef.current = Math.min(targetBotSpeed, prevBotSpeed + maxAccel * dt)
    } else {
      const brakeDecel = Math.min(28, 12 + (prevBotSpeed - targetBotSpeed) * 2.2)
      currentSpeedRef.current = Math.max(targetBotSpeed, prevBotSpeed - brakeDecel * dt)
    }
    const accel = (currentSpeedRef.current - prevBotSpeed) / Math.max(dt, 0.001)

    const rawNextT = prevT + (direction * currentSpeedRef.current * dt) / curveLen
    const nextT = curve.closed
      ? ((rawNextT % 1) + 1) % 1
      : Math.max(0, Math.min(0.996, rawNextT))

    progressRef.current = nextT

    const finish = () => {
      finishedRef.current = true
      // With friends everyone is timed by the server's clock
      finishTimeRef.current = shared
        ? raceSeconds() - RACE_COUNTDOWN_TOTAL_SEC
        : raceClockRef.current
      if (shared) reportFinish(id, finishTimeRef.current)
    }
    if (direction === 1) {
      if (!curve.closed) {
        cumulativeProgressRef.current = (nextT - startLineT) / Math.max(0.1, 0.985 - startLineT)
        lapRef.current = 1
        if (isRaceBot && !finishedRef.current && nextT >= 0.985) {
          finish()
        }
      } else {
        cumulativeProgressRef.current += wrappedProgressOffset(nextT, prevT)
        lapRef.current = Math.min(
          RACE_TOTAL_LAPS,
          Math.max(1, Math.floor(Math.max(0, cumulativeProgressRef.current)) + 1),
        )
        if (isRaceBot && !finishedRef.current && cumulativeProgressRef.current >= RACE_TOTAL_LAPS) {
          finish()
        }
      }
    }

    curve.getPointAt(nextT, scratchPos)
    curve.getTangentAt(nextT, scratchTangent).normalize()
    scratchRight.crossVectors(WORLD_UP, scratchTangent).normalize()

    const launchRamp = Math.max(0, Math.min(1, (raceClockRef.current - 3.5) / 2.5))
    const weave =
      weaveAmp > 0 && !paused
        ? Math.sin(state.clock.elapsedTime * 0.55 + slotIndex * 2.1) * weaveAmp * launchRamp
        : 0
    let targetLane = lateralOffset + weave

    if (isRaceBot && !paused && raceClockRef.current > 4.5) {
      const allBots = trafficStatesRef.current
      const closeAheadT = 12 / curveLen
      const minClearT = 0.8 / curveLen
      const sideClearT = 10 / curveLen
      for (let i = 0; i < allBots.length; i++) {
        const other = allBots[i]
        if (!other || other.id === id || other.oncoming) continue
        const aheadProg = other.totalProgress - cumulativeProgressRef.current
        if (aheadProg > minClearT && aheadProg < closeAheadT && Math.abs(other.latOffset - targetLane) < 2.2) {
          const candidateLane = other.latOffset >= 0 ? -2.7 : 2.7
          const laneBlocked = allBots.some(
            (b) =>
              b &&
              b.id !== id &&
              !b.oncoming &&
              Math.abs(b.totalProgress - cumulativeProgressRef.current) < sideClearT &&
              Math.abs(b.latOffset - candidateLane) < 2.2,
          )
          if (!laneBlocked) {
            targetLane = candidateLane
          }
          break
        }
      }
      targetLane = Math.max(-3.6, Math.min(3.6, targetLane))
      aiLaneOffsetRef.current += (targetLane - aiLaneOffsetRef.current) * (1 - Math.exp(-2.8 * dt))
    } else if (!isRaceBot && !paused) {
      aiLaneOffsetRef.current +=
        (desiredLaneRef.current - aiLaneOffsetRef.current) * (1 - Math.exp(-3.2 * dt))
    } else {
      aiLaneOffsetRef.current = lateralOffset
    }

    scratchPos.addScaledVector(
      scratchRight,
      aiLaneOffsetRef.current + hitLateralOffsetRef.current,
    )

    const targetYaw = Math.atan2(scratchTangent.x * direction, scratchTangent.z * direction)
    if (smoothYawRef.current === null) {
      smoothYawRef.current = targetYaw
    } else {
      let diff = targetYaw - smoothYawRef.current
      while (diff > Math.PI) diff -= Math.PI * 2
      while (diff < -Math.PI) diff += Math.PI * 2
      smoothYawRef.current += diff * (1 - Math.exp(-9 * dt))
    }
    const botYaw = smoothYawRef.current + hitYawOffsetRef.current

    // Track drivable road elevation; use full 6-ray ground sampling only for race bots
    const fwdX = Math.sin(botYaw)
    const fwdZ = Math.cos(botYaw)
    let supportY = scratchPos.y
    let frontGY = scratchPos.y
    let rearGY = scratchPos.y
    let onBotRamp = false
    if (isRaceBot) {
      const leftXBot = Math.cos(botYaw)
      const leftZBot = -Math.sin(botYaw)
      const botGround = sampleVehicleGroundSurface(
        world,
        rapier,
        rb,
        scratchPos.x,
        scratchPos.z,
        botYRef.current,
        fwdX,
        fwdZ,
        leftXBot,
        leftZBot,
      )
      frontGY = botGround.frontY > -900 ? botGround.frontY : 0.1
      rearGY = botGround.rearY > -900 ? botGround.rearY : 0.1
      supportY = botGround.hasHit ? botGround.physicsSupportY : 0.1
      onBotRamp = botGround.onRamp
    }

    if (botYRef.current <= supportY + 0.04 && botVyRef.current <= 0.4) {
      botYRef.current = supportY
      botVyRef.current = 0
      const slopeAngle = Math.max(-0.44, Math.min(0.44, Math.atan2(frontGY - rearGY, 2.9)))
      rampPitchRef.current +=
        ((onBotRamp ? -slopeAngle : 0) - rampPitchRef.current) * (1 - Math.exp(-12 * dt))
    } else {
      botVyRef.current -= 14.5 * dt
      botYRef.current += botVyRef.current * dt
      if (botYRef.current <= supportY) {
        botYRef.current = supportY
        botVyRef.current = 0
      }
    }

    // Keep kinematic physics collider level (yaw only) & render visual group in exact camera lockstep
    scratchEuler.set(0, botYaw, 0)
    scratchQuat.setFromEuler(scratchEuler)

    rb.setNextKinematicTranslation({
      x: scratchPos.x,
      y: botYRef.current + groundOffsetY,
      z: scratchPos.z,
    })
    rb.setNextKinematicRotation({
      x: scratchQuat.x,
      y: scratchQuat.y,
      z: scratchQuat.z,
      w: scratchQuat.w,
    })

    if (visualGroupRef.current) {
      // A car this far off is a few pixels tall, yet costs as much to draw as a near one
      visualGroupRef.current.visible =
        !IS_PHONE || scratchPos.distanceTo(state.camera.position) < PHONE_CAR_RANGE_M
      visualGroupRef.current.position.set(
        scratchPos.x,
        botYRef.current + groundOffsetY,
        scratchPos.z,
      )
      visualGroupRef.current.quaternion.copy(scratchQuat)
    }

    // Realistic front-wheel steering (including counter-steer into fishtail), body roll, pitch & impact wobble
    const desiredSteer = Math.max(
      -0.46,
      Math.min(0.46, -turnCross * 2.2 - hitYawOffsetRef.current * 0.9),
    )
    steerRef.current += (desiredSteer - steerRef.current) * (1 - Math.exp(-9 * dt))

    bumpWobbleRef.current = Math.max(0, bumpWobbleRef.current - dt * 2.4)
    const wobbleRoll =
      Math.sin(state.clock.elapsedTime * 22) * bumpWobbleRef.current * 0.12
    const targetRoll = wobbleRoll
    const targetPitch = Math.max(-0.022, Math.min(0.025, -accel * 0.0018))

    const botBraking = paused || accel < -1.8
    if (botBraking !== botBrakeRef.current) {
      botBrakeRef.current = botBraking
      updateVehicleLightsMaterials(botLightsRig, {
        braking: botBraking,
        reversing: false,
      })
    }

    rollRef.current += (targetRoll - rollRef.current) * (1 - Math.exp(-9 * dt))
    pitchRef.current += (targetPitch - pitchRef.current) * (1 - Math.exp(-9 * dt))
    if (tiltGroupRef.current) {
      tiltGroupRef.current.rotation.order = 'YXZ'
      tiltGroupRef.current.rotation.z = rollRef.current
      tiltGroupRef.current.rotation.x = pitchRef.current + rampPitchRef.current
    }

    wheelSpinRef.current += (currentSpeedRef.current / vehicleConfig.wheelRadius) * dt
    if (wheels.fl) {
      wheels.fl.rotation.y = steerRef.current
      wheels.fl.rotation.x = wheelSpinRef.current
    }
    if (wheels.fr) {
      wheels.fr.rotation.y = steerRef.current
      wheels.fr.rotation.x = wheelSpinRef.current
    }
    if (wheels.rl) wheels.rl.rotation.x = wheelSpinRef.current
    if (wheels.rr) wheels.rr.rotation.x = wheelSpinRef.current
    holdWheelsToRoad(wheels, rollRef.current, pitchRef.current)
    if (wheels.steeringWheel) wheels.steeringWheel.rotation.z = -steerRef.current * 2.2

    if (shared) {
      reportCar(id, {
        x: scratchPos.x,
        y: botYRef.current,
        z: scratchPos.z,
        yaw: botYaw,
        speed: currentSpeedRef.current,
        steer: steerRef.current,
        progress: cumulativeProgressRef.current,
        lap: lapRef.current,
        nitro: aiNitroActiveNow,
      })
    }

    const existing = trafficStatesRef.current[slotIndex]
    trafficStatesRef.current[slotIndex] = {
      id,
      name,
      colorHex: paintColor,
      x: scratchPos.x,
      z: scratchPos.z,
      vx: fwdX * currentSpeedRef.current,
      vz: fwdZ * currentSpeedRef.current,
      latOffset: aiLaneOffsetRef.current,
      curveT: nextT,
      speed: currentSpeedRef.current,
      lap: lapRef.current,
      totalProgress: cumulativeProgressRef.current,
      finished: finishedRef.current,
      finishTimeSec: finishTimeRef.current,
      cooldown: existing?.cooldown ?? 0,
      oncoming: direction < 0,
    }
  })

  return (
    <>
      <group
        ref={visualGroupRef as React.RefObject<never>}
        position={initPose.position}
        rotation={initPose.rotation}
      >
        <group ref={tiltGroupRef as React.RefObject<never>}>
          <primitive object={clonedScene} />
          <VehicleLights
            anchors={botLightsRig.anchors}
            brakingRef={botBrakeRef}
            reversingRef={botRevRef}
          />
          {isRaceBot && (
            <NitroTailFlames activeRef={botNitroTailRef} exhaustOffsets={vehicleConfig.exhaustOffsets} />
          )}
          <SeatedDriver
            steerAngleRef={steerRef}
            seatPosition={vehicleConfig.driverSeat.position}
            seatScale={vehicleConfig.driverSeat.scale}
            cloneRig
          />
        </group>
      </group>

      <RigidBody
        ref={rbRef}
        name={`traffic-car-${id}`}
        type="kinematicPosition"
        colliders={false}
        friction={0}
        frictionCombineRule={CoefficientCombineRule.Min}
        restitution={0.2}
        position={initPose.position}
        rotation={initPose.rotation}
        onCollisionEnter={({ other }) => {
          if (other.rigidBodyObject?.name !== 'player-vehicle') return
          const now = performance.now() / 1000
          if (now - lastBotHitAtRef.current < 0.25) return
          lastBotHitAtRef.current = now
          bumpWobbleRef.current = 1

          const botRb = rbRef.current
          const playerRb = other.rigidBody
          if (!botRb || !playerRb) return

          const bPos = botRb.translation()
          const pPos = playerRb.translation()
          const pVel = playerRb.linvel()
          const dx = bPos.x - pPos.x
          const dz = bPos.z - pPos.z
          const dist = Math.hypot(dx, dz) || 1
          const nx = dx / dist
          const nz = dz / dist

          const latDot = nx * scratchRight.x + nz * scratchRight.z
          const latSign = Math.abs(latDot) > 0.15 ? Math.sign(latDot) : slotIndex % 2 === 0 ? 1 : -1
          const impactSpeed = Math.hypot(pVel.x, pVel.z)

          triggerWorldImpactDamage(
            botDamageRig,
            bPos,
            smoothYawRef.current ?? 0,
            {
              x: (pPos.x + bPos.x) * 0.5,
              y: bPos.y + 0.55,
              z: (pPos.z + bPos.z) * 0.5,
            },
            Math.max(impactSpeed, 14),
          )

          // Shove bot laterally & spin nose subtly like a real-world sideswipe / PIT nudge
          hitLateralVelRef.current = latSign * Math.min(11, 5.5 + impactSpeed * 0.12)
          hitYawOffsetRef.current = Math.max(
            -0.38,
            Math.min(0.38, hitYawOffsetRef.current - latSign * 0.26),
          )

          // Transfer forward momentum if rear-ended instead of bogging down speed
          const botFwdX = scratchTangent.x * direction
          const botFwdZ = scratchTangent.z * direction
          const playerAlongBotFwd = pVel.x * botFwdX + pVel.z * botFwdZ
          if (playerAlongBotFwd > currentSpeedRef.current + 2) {
            hitSpeedBoostRef.current = Math.min(
              14,
              (playerAlongBotFwd - currentSpeedRef.current) * 0.5 + 3.5,
            )
          }
        }}
      >
        {isRaceBot ? (
          <>
            <ConvexHullCollider args={[hulls.lower]} />
            <ConvexHullCollider args={[hulls.mid]} />
            <ConvexHullCollider args={[hulls.upper]} />
          </>
        ) : (
          <CuboidCollider args={[0.95, 0.65, 2.25]} position={[0, 0.75, 0]} />
        )}
      </RigidBody>
    </>
  )
}

interface ModeTrafficVehiclesProps {
  difficulty: AiDifficulty
  track: TrackConfig
  mode: GameModeId
  playerVehicleId: VehicleId
  raceSessionId: number
  playerStartProgressRef: React.RefObject<number>
  trackCurveRef: React.RefObject<CatmullRomCurve3 | null>
  trafficStatesRef: React.RefObject<TrafficRuntimeState[]>
  racePausedRef: React.RefObject<boolean>
  userPausedRef: React.RefObject<boolean>
  wreckSlowMoRef: React.RefObject<boolean>
  playerProgressRef: React.RefObject<number>
}

export function ModeTrafficVehicles({
  difficulty,
  track,
  mode,
  playerVehicleId,
  raceSessionId,
  playerStartProgressRef,
  trackCurveRef,
  trafficStatesRef,
  racePausedRef,
  userPausedRef,
  wreckSlowMoRef,
  playerProgressRef,
}: ModeTrafficVehiclesProps) {
  const specs = useMemo<TrafficCarSpec[]>(() => {
    const startT = playerStartProgressRef.current
    const shuffledColors = shuffleArray(BOT_PAINT_SWATCHES)

    if (mode === 'race') {
      // Select 4 distinct rival cars, sort by performance rating so faster cars hold Pole/P2,
      // and calibrate each bot's physics profile from its actual Garage stats
      const playerVehicle = VEHICLE_BY_ID[playerVehicleId] ?? VEHICLES[0]
      const highTierPool = shuffleArray(VEHICLES.filter((v) => v.stats.speed >= 74))
      const allPool = shuffleArray(VEHICLES)
      const usedIds = new Set<VehicleId>()
      const pickedBots = Array.from({ length: 4 }, (_, idx) => {
        const pick =
          (idx < 2 ? highTierPool.find((v) => !usedIds.has(v.id)) : undefined) ??
          allPool.find((v) => !usedIds.has(v.id)) ??
          allPool[idx % allPool.length]
        usedIds.add(pick.id)
        return pick
      })
      const selectedBots = [...pickedBots].sort(
        (a, b) =>
          b.stats.speed * 0.72 + b.stats.handling * 0.28 - (a.stats.speed * 0.72 + a.stats.handling * 0.28),
      )
      const botProfiles = buildRaceBotProfiles(playerVehicle, selectedBots, difficulty)
      const slots = getGridProgressSlots(
        trackCurveRef.current?.getLength() ?? track.lengthKm * 1000,
        track,
      )
      const raceGrid = [
        { progress: slots.p1, lane: -2.4 }, // P1 Pole
        { progress: slots.p2, lane: 2.4 },  // P2
        { progress: slots.p3, lane: -2.4 }, // P3
        { progress: slots.p4, lane: 2.4 },  // P4
      ]
      return raceGrid.map((slot, idx) => {
        const botCfg = selectedBots[idx % selectedBots.length]
        const swatch = shuffledColors[idx % shuffledColors.length]
        const profile = botProfiles[idx]
        return {
          id: `race-bot-${idx}-${raceSessionId}`,
          vehicleId: botCfg.id,
          name: botCfg.name,
          url: botCfg.modelUrl,
          paintColor: swatch.hex,
          accentColor: swatch.accentHex,
          initialProgress: slot.progress,
          lateralOffset: slot.lane,
          speed: profile.straightSpeedMs,
          direction: 1,
          weaveAmp: 0.85,
          isRaceBot: true,
          raceProfile: profile,
        }
      })
    }

    const randomPool = shuffleArray(VEHICLES)
    const pickCar = (idx: number) => randomPool[idx % randomPool.length]
    const pickSwatch = (idx: number) => shuffledColors[idx % shuffledColors.length]

    if (mode === 'wrong-side') {
      const lanes = [-3.6, 0, 3.6]
      const total = 10
      return Array.from({ length: total }, (_, idx) => {
        const cfg = pickCar(idx)
        const swatch = pickSwatch(idx)
        return {
          id: `wrong-side-${idx}-${raceSessionId}`,
          vehicleId: cfg.id,
          name: cfg.name,
          url: cfg.modelUrl,
          paintColor: swatch.hex,
          accentColor: swatch.accentHex,
          initialProgress: (startT + 0.05 + idx / total) % 1,
          lateralOffset: lanes[idx % lanes.length],
          speed: 23 + (idx % 4) * 2.5,
          direction: -1,
          isWrongSide: true,
        }
      })
    }

    // traffic-rush: continuous multi-lane highway traffic on Tunnel Hairpin (separated by direction)
    const oncomingLanes = [-4.8, -1.8]
    const forwardLanes = [1.8, 4.8]
    const total = 12
    return Array.from({ length: total }, (_, idx) => {
      const oncoming = idx % 3 === 0
      const cfg = pickCar(idx)
      const swatch = pickSwatch(idx)
      return {
        id: `traffic-rush-${idx}-${raceSessionId}`,
        vehicleId: cfg.id,
        name: cfg.name,
        url: cfg.modelUrl,
        paintColor: swatch.hex,
        accentColor: swatch.accentHex,
        initialProgress: (startT + 0.03 + idx / total) % 1,
        lateralOffset: oncoming
          ? oncomingLanes[idx % oncomingLanes.length]
          : forwardLanes[idx % forwardLanes.length],
        speed: oncoming ? 26 + (idx % 3) * 2.5 : 19 + (idx % 4) * 2.6,
        direction: oncoming ? -1 : 1,
      }
    })
  }, [mode, playerVehicleId, raceSessionId, difficulty, playerStartProgressRef, track, trackCurveRef])

  useEffect(() => {
    trafficStatesRef.current = new Array(specs.length)
    return () => {
      trafficStatesRef.current = []
    }
  }, [specs.length, trafficStatesRef])

  return (
    <>
      {specs.map((spec, idx) => (
        <TrafficCar
          key={spec.id}
          {...spec}
          startLineT={track.startLineT}
          slotIndex={idx}
          trackCurveRef={trackCurveRef}
          trafficStatesRef={trafficStatesRef}
          racePausedRef={racePausedRef}
          userPausedRef={userPausedRef}
          wreckSlowMoRef={wreckSlowMoRef}
          playerProgressRef={playerProgressRef}
        />
      ))}
    </>
  )
}
