import { useSyncExternalStore } from 'react'
import type { Socket } from 'socket.io-client'
import { TRACK_BY_ID, type TrackId } from '../data/tracks'
import { VEHICLE_BY_ID, VEHICLES, type VehicleId } from '../data/vehicles'
import type { AiDifficulty } from '../utils/vehiclePhysics'

/**
 * Racing with friends in a private room. The rules live in server/rooms.js.
 *
 * Every player's device drives their own car and sends its position. One device, the driver, also
 * drives the computer cars. All other cars on screen are drawn from the positions received.
 */

export interface FriendProfile {
  name: string
  vehicleId: VehicleId
  paintHex: string | null
}

export interface RoomPlayer extends FriendProfile {
  id: string
  ready: boolean
  /** False while the player's phone is locked, on another page or offline */
  here: boolean
}

export interface Room {
  code: string
  hostId: string
  trackId: TrackId
  computerCars: boolean
  phase: 'lobby' | 'racing'
  players: RoomPlayer[]
  /** Player whose device drives the computer cars */
  driverId: string
  /** Players who left the race; the driver's device drives their cars */
  takenOver: string[]
  /** Finish times in seconds, by car */
  finishes: Record<string, number>
  loadedIds: string[]
}

export interface RaceEntry extends FriendProfile {
  id: string
  isBot: boolean
}

/** One race, from loading until everyone has finished. `entries` is the grid, front to back. */
export interface FriendsRace {
  seq: number
  trackId: TrackId
  difficulty: AiDifficulty
  entries: RaceEntry[]
  myId: string
}

export interface FriendsState {
  status: 'idle' | 'connecting' | 'online' | 'offline'
  room: Room | null
  myId: string
  error: string | null
  race: FriendsRace | null
  /** True once the server has given the start signal */
  raceGo: boolean
}

/** Position of one car. Sent as a plain list to keep messages small. */
export interface CarState {
  /** Server time in ms */
  t: number
  x: number
  /** Height of the ground under the car */
  y: number
  z: number
  yaw: number
  speed: number
  steer: number
  /** Distance raced, in laps (or in tracks, for a sprint) */
  progress: number
  lap: number
  nitro: boolean
}

const SEND_EVERY_MS = 66
const NAME_KEY = 'zigrace.playerName'
const SEAT_KEY = 'zigrace.friendRoom'
/** Empty: the room server has the same address as the game, as in `npm run dev` */
const SERVER_URL: string = import.meta.env.VITE_ROOM_SERVER_URL ?? ''

let state: FriendsState = {
  status: 'idle',
  room: null,
  myId: '',
  error: null,
  race: null,
  raceGo: false,
}
const listeners = new Set<() => void>()
function update(patch: Partial<FriendsState>) {
  state = { ...state, ...patch }
  for (const fn of listeners) fn()
}
function subscribe(fn: () => void) {
  listeners.add(fn)
  return () => {
    listeners.delete(fn)
  }
}
export function useFriends(): FriendsState {
  return useSyncExternalStore(subscribe, () => state)
}
export const getFriends = () => state

let socket: Socket | null = null
let connecting: Promise<Socket> | null = null
/** Proof of who we are in the room, for taking our place back after losing the connection */
let seat: { code: string; token: string } | null = null
let clockOffset = 0
let startAt: number | null = null
let lastSentAt = 0

const received = new Map<string, CarState[]>()
const mine = new Map<string, CarState>()
/** How late positions arrive, per car, in ms */
const lateness = new Map<string, number>()

export const serverNow = () => Date.now() + clockOffset

/** Seconds since the 3-2-1 began, the same for every player. 0 until then. */
export function raceSeconds(): number {
  return startAt === null ? 0 : Math.max(0, (serverNow() - startAt) / 1000)
}

// ---------- Saved between visits ----------

export function loadPlayerName(): string {
  try {
    return window.localStorage.getItem(NAME_KEY) ?? ''
  } catch {
    return ''
  }
}

export function savePlayerName(name: string): void {
  try {
    window.localStorage.setItem(NAME_KEY, name)
  } catch {
    // Private browsing: the name just is not remembered
  }
}

function saveSeat(next: typeof seat) {
  seat = next
  try {
    if (next) window.sessionStorage.setItem(SEAT_KEY, JSON.stringify(next))
    else window.sessionStorage.removeItem(SEAT_KEY)
  } catch {
    // Only reloading the page loses the seat
  }
}

function savedSeat(): typeof seat {
  try {
    const saved = JSON.parse(window.sessionStorage.getItem(SEAT_KEY) ?? 'null')
    return typeof saved?.code === 'string' && typeof saved?.token === 'string' ? saved : null
  } catch {
    return null
  }
}

/** True if this page was reloaded while in a room */
export const hasSavedSeat = () => savedSeat() !== null

// ---------- Connection ----------

const ask = <T>(s: Socket, event: string, data: unknown): Promise<T> =>
  s.timeout(10_000).emitWithAck(event, data) as Promise<T>

/** Asks the server for the time a few times and trusts the quickest answer */
async function syncClock(s: Socket) {
  let best = Infinity
  for (let i = 0; i < 6; i++) {
    const sent = Date.now()
    try {
      const time = (await s.timeout(3000).emitWithAck('clock')) as number
      const trip = Date.now() - sent
      if (trip < best) {
        best = trip
        clockOffset = time + trip / 2 - Date.now()
      }
    } catch {
      return
    }
  }
}

function readRoom(raw: Room): Room {
  return {
    ...raw,
    trackId: TRACK_BY_ID[raw.trackId] ? raw.trackId : 'classic-city',
    players: raw.players.map(readCar),
  }
}

/** A friend on another version of the game may have a car this one does not know */
function readCar<T extends FriendProfile>(car: T): T {
  return VEHICLE_BY_ID[car.vehicleId] ? car : { ...car, vehicleId: VEHICLES[0].id }
}

function endRace() {
  startAt = null
  received.clear()
  mine.clear()
  lateness.clear()
  if (state.race) update({ race: null, raceGo: false })
}

function forgetRoom(error: string | null) {
  saveSeat(null)
  endRace()
  update({ room: null, myId: '', error })
}

type JoinReply =
  | { ok: true; playerId: string; token: string; room: Room; startAt?: number | null }
  | { ok: false; error: string }

function applyJoin(reply: JoinReply): boolean {
  if (!reply.ok) {
    update({ error: reply.error })
    return false
  }
  saveSeat({ code: reply.room.code, token: reply.token })
  update({ room: readRoom(reply.room), myId: reply.playerId, error: null })
  return true
}

async function rejoin(s: Socket, reloaded: boolean) {
  const place = reloaded ? savedSeat() : seat
  if (!place) return
  try {
    const reply = await ask<JoinReply>(s, 'room:rejoin', { ...place, reloaded })
    if (!applyJoin(reply)) {
      forgetRoom(reply.ok ? null : reply.error)
    } else if (reply.ok && state.race && !state.raceGo && reply.startAt) {
      startAt = reply.startAt
      update({ raceGo: true })
    }
    sendPresence()
  } catch {
    // Lost again: the next connection tries once more
  }
}

const sendPresence = () => {
  if (state.room) socket?.emit('room:away', document.hidden)
}

/** Connects to the room server. Safe to call at any time. */
export function connectFriends(): Promise<Socket> {
  connecting ??= (async () => {
    update({ status: 'connecting' })
    const { io } = await import('socket.io-client')
    const s = io(SERVER_URL || window.location.origin, {
      transports: ['websocket', 'polling'],
      tryAllTransports: true,
      // A sleeping free server needs up to a minute
      timeout: 70_000,
      reconnectionDelay: 500,
      reconnectionDelayMax: 3000,
    })
    socket = s
    let first = true
    s.on('connect', () => {
      update({ status: 'online' })
      void syncClock(s)
      void rejoin(s, first)
      first = false
    })
    s.on('disconnect', () => update({ status: 'offline' }))
    s.on('connect_error', () => update({ status: 'offline' }))

    s.on('room', (room: Room) => {
      if (seat?.code === room.code) update({ room: readRoom(room) })
    })
    s.on('room:removed', (message: string) => forgetRoom(message))
    s.on('race:load', (race: Omit<FriendsRace, 'myId'>) => {
      // Only for those on the grid: someone who joined meanwhile waits in the room
      if (!race.entries.some((e) => e.id === state.myId)) return
      endRace()
      void syncClock(s)
      update({
        race: {
          ...race,
          trackId: TRACK_BY_ID[race.trackId] ? race.trackId : 'classic-city',
          entries: race.entries.map(readCar),
          myId: state.myId,
        },
        raceGo: false,
      })
    })
    s.on('race:go', (data: { seq: number; startAt: number }) => {
      if (state.race?.seq !== data.seq) return
      startAt = data.startAt
      update({ raceGo: true })
    })
    s.on('s', ([seq, cars]: [number, Array<[string, number[]]>]) => {
      if (state.race?.seq !== seq) return
      for (const [id, list] of cars) receive(id, unpack(list))
    })
    document.addEventListener('visibilitychange', sendPresence)
    return s
  })()
  return connecting
}

async function enterRoom(event: string, data: unknown): Promise<boolean> {
  update({ error: null })
  try {
    return applyJoin(await ask<JoinReply>(await connectFriends(), event, data))
  } catch {
    update({ error: 'Cannot reach the room server. Check your internet and try again.' })
    return false
  }
}

export const createRoom = (profile: FriendProfile, trackId: TrackId) =>
  enterRoom('room:create', { profile, trackId })
export const joinRoom = (profile: FriendProfile, code: string) =>
  enterRoom('room:join', { profile, code })

export function leaveRoom(): void {
  socket?.emit('room:leave')
  forgetRoom(null)
}

export const sendProfile = (profile: FriendProfile) => {
  if (state.room) socket?.emit('room:profile', profile)
}
export const setReady = (ready: boolean) => socket?.emit('room:ready', ready)
export const setRoomOptions = (options: { trackId?: TrackId; computerCars?: boolean }) =>
  socket?.emit('room:options', options)
export const startFriendsRace = (difficulty: AiDifficulty, bots: FriendProfile[]) =>
  socket?.emit('race:start', { difficulty, bots })
/** Tells the others that this device has the track on screen */
export const reportLoaded = () => {
  if (state.race) socket?.emit('race:loaded', state.race.seq)
}
export const reportFinish = (id: string, timeSec: number) => {
  if (state.race) socket?.emit('race:finish', { seq: state.race.seq, id, timeSec })
}
/** Takes the race off the screen and goes back to the room */
export function closeFriendsRace(): void {
  if (state.race) socket?.emit('race:close', state.race.seq)
  endRace()
}

// ---------- Car positions ----------

const round = (v: number, step: number) => Math.round(v * step) / step

const pack = (c: CarState) => [
  Math.round(c.t),
  round(c.x, 100),
  round(c.y, 100),
  round(c.z, 100),
  round(c.yaw, 1000),
  round(c.speed, 10),
  round(c.steer, 100),
  round(c.progress, 100_000),
  c.lap,
  c.nitro ? 1 : 0,
]
const unpack = ([t, x, y, z, yaw, speed, steer, progress, lap, nitro]: number[]): CarState => ({
  t, x, y, z, yaw, speed, steer, progress, lap, nitro: nitro === 1,
})

function receive(id: string, car: CarState) {
  const list = received.get(id) ?? []
  if (list.length && car.t <= list[list.length - 1].t) return
  list.push(car)
  if (list.length > 20) list.shift()
  received.set(id, list)
  const late = Math.max(0, serverNow() - car.t)
  const before = lateness.get(id) ?? late
  // Quick to rise and slow to fall, so an uneven connection does not make the car stutter
  lateness.set(id, late > before ? before + (late - before) * 0.5 : before + (late - before) * 0.03)
}

/** Cars this device drives report here every frame; they are sent about 15 times a second */
export function reportCar(id: string, car: Omit<CarState, 't'>): void {
  mine.set(id, { ...car, t: serverNow() })
  const now = performance.now()
  if (now - lastSentAt < SEND_EVERY_MS || !state.race || !socket?.connected) return
  lastSentAt = now
  const cars = [...mine].map(([carId, c]) => [carId, pack(c)])
  mine.clear()
  socket.volatile.emit('s', [state.race.seq, cars])
}

/** Last known position of a car, for taking over driving it */
export function latestCar(id: string): CarState | undefined {
  return received.get(id)?.at(-1)
}

/** Progress of the leading player, which the computer cars measure themselves against */
export function leadingProgress(mineNow: number): number {
  let lead = mineNow
  for (const entry of state.race?.entries ?? []) {
    if (!entry.isBot) lead = Math.max(lead, latestCar(entry.id)?.progress ?? -1)
  }
  return lead
}

const angleBetween = (from: number, to: number) => {
  const d = (to - from) % (Math.PI * 2)
  return d > Math.PI ? d - Math.PI * 2 : d < -Math.PI ? d + Math.PI * 2 : d
}

/**
 * Where to draw another player's car now: slightly in the past, between two received positions.
 * If the next one is late, the car carries on in its direction for a moment.
 * Returns false if nothing has been received.
 */
export function sampleCar(id: string, out: CarState & { ageMs: number }): boolean {
  const list = received.get(id)
  if (!list?.length) return false
  const delay = Math.min(450, (lateness.get(id) ?? 0) + SEND_EVERY_MS + 20)
  const time = serverNow() - delay
  let i = list.length - 1
  while (i > 0 && list[i - 1].t > time) i--
  const b = list[i]
  const a = list[i - 1]
  Object.assign(out, b)
  out.ageMs = serverNow() - list[list.length - 1].t
  if (time >= b.t) {
    const ahead = Math.min(0.25, (time - b.t) / 1000) * b.speed
    out.x += Math.sin(b.yaw) * ahead
    out.z += Math.cos(b.yaw) * ahead
  } else if (a) {
    // More than a car can drive between two positions: it was put back on the road
    const jumped = Math.hypot(b.x - a.x, b.z - a.z) > 8 + (b.t - a.t) * 0.11
    const f = jumped ? 0 : Math.max(0, Math.min(1, (time - a.t) / (b.t - a.t)))
    out.x = a.x + (b.x - a.x) * f
    out.y = a.y + (b.y - a.y) * f
    out.z = a.z + (b.z - a.z) * f
    out.yaw = a.yaw + angleBetween(a.yaw, b.yaw) * f
    out.speed = a.speed + (b.speed - a.speed) * f
    out.steer = a.steer + (b.steer - a.steer) * f
    out.progress = a.progress + (b.progress - a.progress) * f
  }
  return true
}
