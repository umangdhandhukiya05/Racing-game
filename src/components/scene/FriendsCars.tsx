import { useEffect, useMemo, useRef } from 'react'
import { useFrame } from '@react-three/fiber'
import { useGLTF } from '@react-three/drei'
import {
  CoefficientCombineRule,
  ConvexHullCollider,
  RigidBody,
  type RapierRigidBody,
} from '@react-three/rapier'
import {
  Box3,
  CanvasTexture,
  Euler,
  Object3D,
  Quaternion,
  SpriteMaterial,
  SRGBColorSpace,
  Vector3,
  type CatmullRomCurve3,
} from 'three'
import type { TrackConfig } from '../../data/tracks'
import { BOT_PAINT_SWATCHES, VEHICLE_BY_ID } from '../../data/vehicles'
import {
  latestCar,
  sampleCar,
  useFriends,
  type CarState,
  type FriendsRace,
  type RaceEntry,
} from '../../net/friends'
import { disposeCarDamageRig, prepareDamageableCar } from '../../utils/carDamage'
import { buildVehicleLightsRig, updateVehicleLightsMaterials } from '../../utils/carLights'
import { IS_PHONE } from '../../utils/device'
import { buildRaceBotProfiles } from '../../utils/vehiclePhysics'
import { NitroTailFlames } from '../NitroEffects'
import { VehicleLights } from '../VehicleLights'
import { triggerWorldImpactDamage } from './impactDamage'
import { SeatedDriver } from './SeatedDriver'
import { PHONE_CAR_RANGE_M, TrafficCar, type TrafficRuntimeState } from './TrafficCars'
import { getGridPlaces, lateralOffsetAt, progressToCurveT, wrappedProgressOffset } from './trackMath'
import { getVehicleGeometryHulls } from './vehicleHulls'
import { WORLD_UP } from './sceneConstants'

/** A car nothing has been heard from for this long is taken off the track */
const LOST_AFTER_MS = 2500
/** Finished players stop on the finish line, so their cars go away to keep it clear */
const FINISHED_VISIBLE_SEC = 3
const NAME_RANGE_M = 140

function makeNameTag(name: string, colorHex: string): SpriteMaterial {
  const canvas = document.createElement('canvas')
  canvas.width = 256
  canvas.height = 64
  const ctx = canvas.getContext('2d')
  if (ctx) {
    ctx.fillStyle = 'rgba(8, 10, 14, 0.78)'
    ctx.beginPath()
    ctx.roundRect(4, 8, 248, 48, 14)
    ctx.fill()
    ctx.fillStyle = colorHex
    ctx.fillRect(18, 22, 8, 20)
    ctx.fillStyle = '#ffffff'
    ctx.font = '700 28px "Chakra Petch", sans-serif'
    ctx.textBaseline = 'middle'
    ctx.fillText(name, 38, 33, 204)
  }
  const map = new CanvasTexture(canvas)
  map.colorSpace = SRGBColorSpace
  return new SpriteMaterial({ map, transparent: true, depthWrite: false, fog: false })
}

const OFF_TRACK: [number, number, number] = [0, -200, 0]
const WAITING = { t: 0, x: 0, y: 0, z: 0, yaw: 0, speed: 0, steer: 0, progress: 0, lap: 1, nitro: false, ageMs: 0 }

/** Until something is heard from a car, it waits on its grid place */
function placeOnGrid(
  car: CarState,
  curve: CatmullRomCurve3,
  grid: { progress: number; lane: number },
  startLineT: number,
) {
  const p = curve.getPointAt(grid.progress)
  const tangent = curve.getTangentAt(grid.progress).normalize()
  p.addScaledVector(new Vector3().crossVectors(WORLD_UP, tangent).normalize(), grid.lane)
  car.x = p.x
  car.y = p.y
  car.z = p.z
  car.yaw = Math.atan2(tangent.x, tangent.z)
  car.progress = wrappedProgressOffset(grid.progress, startLineT)
}

interface SharedCarProps {
  entry: RaceEntry
  slotIndex: number
  startLineT: number
  grid: { progress: number; lane: number }
  trackCurveRef: React.RefObject<CatmullRomCurve3 | null>
  trafficStatesRef: React.RefObject<TrafficRuntimeState[]>
  finishTimeSec: number | undefined
}

/** A car driven on another device, drawn from the positions it sends */
function RemoteCar({
  entry,
  slotIndex,
  startLineT,
  grid,
  trackCurveRef,
  trafficStatesRef,
  finishTimeSec,
}: SharedCarProps) {
  const vehicle = VEHICLE_BY_ID[entry.vehicleId]
  const { scene } = useGLTF(vehicle.modelUrl)
  const colorHex = entry.paintHex ?? '#e4e4e7'

  const car = useMemo(() => {
    const swatch = entry.isBot && BOT_PAINT_SWATCHES.find((s) => s.hex === entry.paintHex)
    const rig = prepareDamageableCar(
      scene,
      entry.paintHex
        ? {
            primaryMat: vehicle.paintMaterial,
            primaryHex: entry.paintHex,
            ...(swatch && { accentMat: vehicle.accentMaterial, accentHex: swatch.accentHex }),
          }
        : undefined,
    )
    const lights = buildVehicleLightsRig(rig.rootScene, rig.clonedMaterials)
    updateVehicleLightsMaterials(lights, { braking: false, reversing: false })
    const box = new Box3().setFromObject(rig.rootScene)
    const wheels: Record<string, Object3D> = {}
    rig.rootScene.traverse((obj) => {
      if (/^(Wheel_(FL|FR|RL|RR)|Steering_Wheel)$/.test(obj.name)) {
        obj.rotation.order = 'YXZ'
        wheels[obj.name] = obj
      }
    })
    return {
      rig,
      lights,
      wheels,
      groundOffsetY: Number.isFinite(box.min.y) ? -box.min.y : 0,
      height: box.max.y,
      hulls: getVehicleGeometryHulls(scene),
    }
  }, [scene, vehicle, entry])
  useEffect(() => () => disposeCarDamageRig(car.rig), [car])

  const nameTag = useMemo(
    () => (entry.isBot ? null : makeNameTag(entry.name, colorHex)),
    [entry, colorHex],
  )
  useEffect(
    () => () => {
      nameTag?.map?.dispose()
      nameTag?.dispose()
    },
    [nameTag],
  )

  const bodyRef = useRef<RapierRigidBody>(null)
  const visualRef = useRef<Object3D>(null)
  const tagRef = useRef<Object3D>(null)
  const steerRef = useRef(0)
  const brakingRef = useRef(false)
  const reversingRef = useRef(false)
  const nitroRef = useRef({ active: false, strength: 1.05 })
  const lastHitAtRef = useRef(-10)
  const finishedForRef = useRef(0)
  const motionRef = useRef({ spin: 0, pitch: 0, speed: 0, y: NaN })
  const scratch = useMemo(
    () => ({
      pos: new Vector3(),
      tangent: new Vector3(),
      euler: new Euler(0, 0, 0, 'YXZ'),
      quat: new Quaternion(),
    }),
    [],
  )

  const nowRef = useRef<CarState & { ageMs: number }>({ ...WAITING })

  useFrame((state, rawDelta) => {
    const rb = bodyRef.current
    const visual = visualRef.current
    const curve = trackCurveRef.current
    if (!rb?.isValid() || !visual || !curve) return
    const dt = Math.min(0.05, rawDelta)
    const now = nowRef.current
    const motion = motionRef.current
    const heard = sampleCar(entry.id, now)
    if (!heard) placeOnGrid(now, curve, grid, startLineT)

    const finished = finishTimeSec !== undefined
    finishedForRef.current = finished ? finishedForRef.current + dt : 0
    const onTrack =
      !heard ||
      (now.ageMs < LOST_AFTER_MS && (entry.isBot || finishedForRef.current < FINISHED_VISIBLE_SEC))

    const y = now.y + car.groundOffsetY
    scratch.pos.set(now.x, y, now.z)
    scratch.euler.set(0, now.yaw, 0)
    scratch.quat.setFromEuler(scratch.euler)
    // Out of the way under the map while it is not on the track, so nobody hits an invisible car
    rb.setNextKinematicTranslation({ x: now.x, y: onTrack ? y : y - 200, z: now.z })
    rb.setNextKinematicRotation(scratch.quat)

    const distance = scratch.pos.distanceTo(state.camera.position)
    visual.visible = onTrack && (!IS_PHONE || distance < PHONE_CAR_RANGE_M)
    visual.position.copy(scratch.pos)

    // Nose up or down with the road
    const moved = now.speed * dt
    const slope =
      moved > 0.05 && !Number.isNaN(motion.y)
        ? Math.max(-0.4, Math.min(0.4, Math.atan2(now.y - motion.y, moved)))
        : 0
    motion.pitch += (-slope - motion.pitch) * (1 - Math.exp(-8 * dt))
    motion.y = now.y
    scratch.euler.set(motion.pitch, now.yaw, 0)
    visual.quaternion.setFromEuler(scratch.euler)

    const accel = (now.speed - motion.speed) / Math.max(dt, 0.001)
    motion.speed += (now.speed - motion.speed) * (1 - Math.exp(-6 * dt))
    const braking = motion.speed < 0.5 ? now.speed < 0.5 : accel < -14
    if (braking !== brakingRef.current) {
      brakingRef.current = braking
      updateVehicleLightsMaterials(car.lights, { braking, reversing: false })
    }
    nitroRef.current.active = now.nitro

    steerRef.current = now.steer
    motion.spin += (now.speed / vehicle.wheelRadius) * dt
    for (const [name, wheel] of Object.entries(car.wheels)) {
      if (name === 'Steering_Wheel') {
        wheel.rotation.z = -now.steer * 2.2
        continue
      }
      wheel.rotation.x = motion.spin
      if (name === 'Wheel_FL' || name === 'Wheel_FR') wheel.rotation.y = now.steer
    }
    if (tagRef.current) {
      tagRef.current.visible = distance < NAME_RANGE_M
      // Grows with distance, so the name stays readable
      const size = Math.max(0.8, distance / 14)
      tagRef.current.scale.set(2.8 * size, 0.7 * size, 1)
      tagRef.current.position.y = car.height + 0.3 + 0.45 * size
    }

    const curveT = progressToCurveT(now.progress, startLineT, curve.closed)
    trafficStatesRef.current[slotIndex] = {
      id: entry.id,
      name: entry.name,
      colorHex,
      x: now.x,
      z: now.z,
      vx: Math.sin(now.yaw) * now.speed,
      vz: Math.cos(now.yaw) * now.speed,
      // Far off the road when hidden, so computer cars do not steer around nothing
      latOffset: onTrack ? lateralOffsetAt(curve, curveT, now.x, now.z) : 99,
      curveT,
      speed: now.speed,
      lap: now.lap,
      totalProgress: now.progress,
      finished,
      finishTimeSec: finishTimeSec ?? null,
      cooldown: trafficStatesRef.current[slotIndex]?.cooldown ?? 0,
    }
  })

  return (
    <>
      <group ref={visualRef as React.RefObject<never>} position={OFF_TRACK}>
        <primitive object={car.rig.rootScene} />
        <VehicleLights anchors={car.lights.anchors} brakingRef={brakingRef} reversingRef={reversingRef} />
        <NitroTailFlames activeRef={nitroRef} exhaustOffsets={vehicle.exhaustOffsets} />
        <SeatedDriver
          steerAngleRef={steerRef}
          seatPosition={vehicle.driverSeat.position}
          seatScale={vehicle.driverSeat.scale}
          cloneRig
        />
        {nameTag && (
          <sprite
            ref={tagRef as React.RefObject<never>}
            material={nameTag}
            position={[0, car.height + 0.75, 0]}
          />
        )}
      </group>

      <RigidBody
        ref={bodyRef}
        name={`traffic-car-${entry.id}`}
        type="kinematicPosition"
        colliders={false}
        friction={0}
        frictionCombineRule={CoefficientCombineRule.Min}
        restitution={0.2}
        position={OFF_TRACK}
        onCollisionEnter={({ other }) => {
          const at = performance.now() / 1000
          const mine = other.rigidBody
          const theirs = bodyRef.current
          if (other.rigidBodyObject?.name !== 'player-vehicle' || !mine || !theirs) return
          if (at - lastHitAtRef.current < 0.25) return
          lastHitAtRef.current = at
          const a = theirs.translation()
          const b = mine.translation()
          const v = mine.linvel()
          triggerWorldImpactDamage(
            car.rig,
            a,
            nowRef.current.yaw,
            { x: (a.x + b.x) / 2, y: a.y + 0.55, z: (a.z + b.z) / 2 },
            Math.max(14, Math.hypot(v.x, v.z)),
          )
        }}
      >
        <ConvexHullCollider args={[car.hulls.lower]} />
        <ConvexHullCollider args={[car.hulls.mid]} />
        <ConvexHullCollider args={[car.hulls.upper]} />
      </RigidBody>
    </>
  )
}

interface FriendsCarsProps {
  race: FriendsRace
  track: TrackConfig
  trackCurveRef: React.RefObject<CatmullRomCurve3 | null>
  trafficStatesRef: React.RefObject<TrafficRuntimeState[]>
  racePausedRef: React.RefObject<boolean>
  userPausedRef: React.RefObject<boolean>
  wreckSlowMoRef: React.RefObject<boolean>
  playerProgressRef: React.RefObject<number>
}

/** Every other car in a race with friends */
export function FriendsCars({ race, track, trackCurveRef, trafficStatesRef, ...shared }: FriendsCarsProps) {
  const { room } = useFriends()
  const iDriveComputers = room?.driverId === race.myId

  const cars = useMemo(() => {
    const places = getGridPlaces(trackCurveRef.current?.getLength() ?? track.lengthKm * 1000, track)
    const fastest = race.entries
      .filter((e) => !e.isBot)
      .map((e) => VEHICLE_BY_ID[e.vehicleId])
      .reduce((a, b) => (b.stats.speed > a.stats.speed ? b : a))
    return race.entries
      .map((entry, place) => {
        const vehicle = VEHICLE_BY_ID[entry.vehicleId]
        const profiles = buildRaceBotProfiles(fastest, Array(4).fill(vehicle), race.difficulty)
        return { entry, grid: places[place], profile: profiles[Math.min(place, 3)] }
      })
      .filter(({ entry }) => entry.id !== race.myId)
  }, [race, track, trackCurveRef])

  useEffect(() => {
    trafficStatesRef.current = new Array(cars.length)
    return () => {
      trafficStatesRef.current = []
    }
  }, [cars, trafficStatesRef])

  return cars.map(({ entry, grid, profile }, slotIndex) => {
    const finishTimeSec = room?.finishes[entry.id]
    const leftRace = room?.takenOver.includes(entry.id) ?? false
    const computerDrives = entry.isBot || (leftRace && finishTimeSec === undefined)
    if (!computerDrives || !iDriveComputers) {
      return (
        <RemoteCar
          key={`${race.seq}-${entry.id}`}
          entry={entry}
          slotIndex={slotIndex}
          startLineT={track.startLineT}
          grid={grid}
          trackCurveRef={trackCurveRef}
          trafficStatesRef={trafficStatesRef}
          finishTimeSec={finishTimeSec}
        />
      )
    }
    const vehicle = VEHICLE_BY_ID[entry.vehicleId]
    const swatch = BOT_PAINT_SWATCHES.find((s) => s.hex === entry.paintHex)
    return (
      <ComputerCar
        key={`${race.seq}-${entry.id}-mine`}
        {...shared}
        id={entry.id}
        vehicleId={entry.vehicleId}
        name={entry.name}
        url={vehicle.modelUrl}
        paintColor={entry.paintHex ?? '#e4e4e7'}
        accentColor={swatch?.accentHex ?? '#f8fafc'}
        initialProgress={grid.progress}
        lateralOffset={grid.lane}
        speed={profile.straightSpeedMs}
        direction={1}
        weaveAmp={0.85}
        isRaceBot
        raceProfile={profile}
        startLineT={track.startLineT}
        slotIndex={slotIndex}
        trackCurveRef={trackCurveRef}
        trafficStatesRef={trafficStatesRef}
        finishTimeSec={finishTimeSec}
      />
    )
  })
}

/** A computer car driven on this device. It may carry on from where another device left it. */
function ComputerCar({
  finishTimeSec,
  ...props
}: Omit<React.ComponentProps<typeof TrafficCar>, 'shared'> & { finishTimeSec?: number }) {
  // Only what was true when this device took the car over matters
  const shared = useRef({ resume: latestCar(props.id), finishTimeSec })
  return <TrafficCar {...props} shared={shared.current} />
}
