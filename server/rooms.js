/**
 * Private rooms for racing with friends.
 *
 * The server owns who is in a room, who the host is, when a race starts and the finish times.
 * It does not simulate cars: each player's own device drives their car and the server passes its
 * position on. One player's device, the driver, also drives the computer cars.
 */
import { randomBytes, randomInt } from 'node:crypto'
import { Server } from 'socket.io'

export const MAX_PLAYERS = 5
const MAX_ROOMS = 500
// No I, L, O or U: they are easy to misread or spell something rude
const CODE_LETTERS = 'ABCDEFGHJKMNPQRSTVWXYZ'
const DIFFICULTIES = ['easy', 'normal', 'hard']

const DEFAULT_TIMING = {
  /** A player who drops out of a running race has this long to come back */
  raceGraceMs: 20_000,
  /** Longer in the lobby, where people leave the page to send the code to friends */
  lobbyGraceMs: 180_000,
  /** The race starts without anyone who is still loading after this */
  loadLimitMs: 45_000,
  /** Gap between "go" and the countdown, so the message reaches everyone first */
  startDelayMs: 700,
  /** The room opens again this long after the first finish, even if someone is still driving */
  finishLimitMs: 120_000,
}

const isId = (v) => typeof v === 'string' && /^[a-z0-9-]{1,40}$/.test(v)
const isColor = (v) => typeof v === 'string' && /^#[0-9a-f]{6}$/i.test(v)

function cleanName(v) {
  const name = typeof v === 'string' ? v.replace(/[\p{C}<>]/gu, '').trim() : ''
  return [...name].slice(0, 12).join('') || 'Player'
}

/** One car's position: a short list of ordinary numbers */
const isCarState = (v) => Array.isArray(v) && v.length === 10 && v.every(Number.isFinite)

function shuffled(items) {
  const list = [...items]
  for (let i = list.length - 1; i > 0; i--) {
    const j = randomInt(i + 1)
    ;[list[i], list[j]] = [list[j], list[i]]
  }
  return list
}

export function attachRooms(httpServer, { origin, timing } = {}) {
  const t = { ...DEFAULT_TIMING, ...timing }
  const rooms = new Map()
  const io = new Server(httpServer, {
    cors: origin ? { origin } : undefined,
    maxHttpBufferSize: 20_000,
    // Vite's own live-reload socket shares this server in development
    destroyUpgrade: false,
    serveClient: false,
    // A phone that is locked or loses signal goes silent; notice within about 13 seconds
    pingInterval: 5000,
    pingTimeout: 8000,
  })

  const isHere = (p) => p.connected && !p.away

  const publicRoom = (room) => ({
    code: room.code,
    hostId: room.hostId,
    trackId: room.trackId,
    computerCars: room.computerCars,
    phase: room.phase,
    players: room.players.map(({ id, name, vehicleId, paintHex, ready, connected, away }) => ({
      id,
      name,
      vehicleId,
      paintHex,
      ready,
      here: connected && !away,
    })),
    takenOver: room.race ? [...room.race.takenOver] : [],
    finishes: room.race ? room.race.finishes : {},
    loadedIds: room.race ? [...room.race.loaded] : [],
    driverId: room.race?.driverId ?? '',
  })

  const sendRoom = (room) => io.to(room.code).emit('room', publicRoom(room))

  const newCode = () => {
    for (;;) {
      let code = ''
      for (let i = 0; i < 4; i++) code += CODE_LETTERS[randomInt(CODE_LETTERS.length)]
      if (!rooms.has(code)) return code
    }
  }

  const addPlayer = (room, socket, profile) => {
    const player = {
      id: `p${randomBytes(4).toString('hex')}`,
      // Lets only this player take their place back after losing the connection
      token: randomBytes(16).toString('hex'),
      ready: false,
      connected: true,
      away: false,
      graceTimer: null,
      socketId: socket.id,
      ...readProfile(profile),
    }
    room.players.push(player)
    socket.data = { ...socket.data, room, player }
    socket.join(room.code)
    return player
  }

  const readProfile = (profile) => ({
    name: cleanName(profile?.name),
    vehicleId: isId(profile?.vehicleId) ? profile.vehicleId : 'stock-pickup-racer',
    paintHex: isColor(profile?.paintHex) ? profile.paintHex : null,
  })

  /** Both roles move to someone else as soon as the player who has them is not there */
  const checkRoles = (room) => {
    checkDriver(room)
    const host = room.players.find((p) => p.id === room.hostId)
    if (host && isHere(host)) return
    const next = room.players.find(isHere) ?? host ?? room.players[0]
    if (next) room.hostId = next.id
  }

  /** Computer cars only move while the device that drives them has the race on screen */
  const checkDriver = (room) => {
    const race = room.race
    if (!race) return
    const able = humansRacing(race).filter((id) => {
      const p = room.players.find((q) => q.id === id)
      return p && isHere(p) && !race.closed.has(id)
    })
    if (!able.includes(race.driverId)) {
      race.driverId = able.includes(room.hostId) ? room.hostId : (able[0] ?? race.driverId)
    }
  }

  const humansRacing = (race) =>
    race.entries.filter((e) => !e.isBot && !race.takenOver.has(e.id)).map((e) => e.id)

  const closeRaceIfDone = (room) => {
    const race = room.race
    if (!race || room.phase !== 'racing') return
    if (humansRacing(race).every((id) => race.finishes[id] !== undefined)) openLobby(room)
  }

  const openLobby = (room) => {
    clearTimeout(room.race?.finishTimer)
    room.phase = 'lobby'
    for (const p of room.players) p.ready = false
  }

  const goIfLoaded = (room) => {
    const race = room.race
    if (!race || race.startAt !== null) return
    const waitingFor = humansRacing(race).filter((id) => {
      const p = room.players.find((q) => q.id === id)
      return p && isHere(p) && !race.loaded.has(id)
    })
    if (waitingFor.length === 0) go(room)
  }

  const go = (room) => {
    const race = room.race
    if (!race || race.startAt !== null) return
    clearTimeout(race.loadTimer)
    race.startAt = Date.now() + t.startDelayMs
    io.to(room.code).emit('race:go', { seq: race.seq, startAt: race.startAt })
  }

  const closeRoom = (room) => {
    clearTimeout(room.race?.loadTimer)
    clearTimeout(room.race?.finishTimer)
    rooms.delete(room.code)
  }

  const removePlayer = (room, player) => {
    clearTimeout(player.graceTimer)
    room.players = room.players.filter((p) => p !== player)
    if (room.players.length === 0) return closeRoom(room)
    if (room.race?.entries.some((e) => e.id === player.id)) room.race.takenOver.add(player.id)
    checkRoles(room)
    goIfLoaded(room)
    closeRaceIfDone(room)
    sendRoom(room)
  }

  /** Call whenever a player comes or goes: starts or stops the time they have to return */
  const presenceChanged = (room, player) => {
    clearTimeout(player.graceTimer)
    if (!isHere(player)) {
      const inRace =
        room.phase === 'racing' && humansRacing(room.race).includes(player.id) &&
        room.race.finishes[player.id] === undefined
      player.graceTimer = setTimeout(() => {
        io.in(player.socketId).socketsLeave(room.code)
        const socket = io.sockets.sockets.get(player.socketId)
        if (socket?.data.player === player) {
          socket.emit('room:removed', 'You were away too long, so you left the room.')
          socket.data.room = socket.data.player = null
        }
        removePlayer(room, player)
      }, inRace ? t.raceGraceMs : t.lobbyGraceMs)
    }
    checkRoles(room)
    goIfLoaded(room)
    sendRoom(room)
  }

  io.on('connection', (socket) => {
    socket.data = { room: null, player: null }
    let tries = 0

    /** Runs `fn(room, player, data)` only for someone who is in a room */
    const onRoom = (event, fn) =>
      socket.on(event, (data) => {
        const { room, player } = socket.data
        if (room && player) fn(room, player, data)
      })
    const reply = (ack, body) => typeof ack === 'function' && ack(body)
    const joined = (room, player) => ({
      ok: true,
      playerId: player.id,
      token: player.token,
      room: publicRoom(room),
    })

    const leave = () => {
      const { room, player } = socket.data
      if (!room || !player) return
      socket.data.room = socket.data.player = null
      socket.leave(room.code)
      removePlayer(room, player)
    }

    socket.on('clock', (ack) => reply(ack, Date.now()))

    socket.on('room:create', (data, ack) => {
      leave()
      if (rooms.size >= MAX_ROOMS) {
        return reply(ack, { ok: false, error: 'All rooms are in use. Try again soon.' })
      }
      const room = {
        code: newCode(),
        hostId: '',
        trackId: isId(data?.trackId) ? data.trackId : 'classic-city',
        computerCars: true,
        phase: 'lobby',
        players: [],
        race: null,
        raceCount: 0,
      }
      rooms.set(room.code, room)
      const player = addPlayer(room, socket, data?.profile)
      room.hostId = player.id
      reply(ack, joined(room, player))
    })

    socket.on('room:join', (data, ack) => {
      // Stops a script from guessing its way into rooms
      if (++tries > 30) return reply(ack, { ok: false, error: 'Too many tries. Reload the page.' })
      const code = typeof data?.code === 'string' ? data.code.trim().toUpperCase() : ''
      const room = rooms.get(code)
      if (!room) return reply(ack, { ok: false, error: 'No room has this code.' })
      if (socket.data.room === room) return reply(ack, joined(room, socket.data.player))
      if (room.players.length >= MAX_PLAYERS) {
        return reply(ack, { ok: false, error: 'This room is full (5 players).' })
      }
      leave()
      const player = addPlayer(room, socket, data?.profile)
      reply(ack, joined(room, player))
      sendRoom(room)
    })

    socket.on('room:rejoin', (data, ack) => {
      const room = rooms.get(data?.code)
      const player = room?.players.find((p) => p.token === data?.token)
      if (!room || !player) return reply(ack, { ok: false, error: 'You are no longer in that room.' })
      const old = io.sockets.sockets.get(player.socketId)
      if (old && old !== socket) {
        old.data.room = old.data.player = null
        old.leave(room.code)
      }
      socket.data.room = room
      socket.data.player = player
      socket.join(room.code)
      Object.assign(player, { socketId: socket.id, connected: true, away: false })
      // The page was reloaded, so the race it was in is gone: a computer finishes it
      if (data.reloaded && room.phase === 'racing') {
        if (room.race.entries.some((e) => e.id === player.id)) room.race.takenOver.add(player.id)
        closeRaceIfDone(room)
      }
      presenceChanged(room, player)
      reply(ack, { ...joined(room, player), startAt: room.race?.startAt ?? null })
    })

    socket.on('room:leave', leave)

    onRoom('room:away', (room, player, away) => {
      player.away = away === true
      if (player.away) player.ready = false
      presenceChanged(room, player)
    })

    onRoom('room:profile', (room, player, profile) => {
      Object.assign(player, readProfile(profile))
      sendRoom(room)
    })

    onRoom('room:ready', (room, player, ready) => {
      player.ready = ready === true
      sendRoom(room)
    })

    onRoom('room:options', (room, player, data) => {
      if (player.id !== room.hostId || room.phase !== 'lobby') return
      if (isId(data?.trackId)) room.trackId = data.trackId
      if (typeof data?.computerCars === 'boolean') room.computerCars = data.computerCars
      sendRoom(room)
    })

    onRoom('race:start', (room, player, data) => {
      const racers = room.players.filter(isHere)
      if (player.id !== room.hostId || room.phase !== 'lobby' || racers.length < 2) return
      if (racers.some((p) => p !== player && !p.ready)) return

      const bots = (room.computerCars && Array.isArray(data?.bots) ? data.bots : [])
        .slice(0, MAX_PLAYERS - racers.length)
        .map((b, i) => ({
          id: `bot-${i}`,
          isBot: true,
          name: cleanName(b?.name),
          vehicleId: isId(b?.vehicleId) ? b.vehicleId : 'rallycross-car',
          paintHex: isColor(b?.paintHex) ? b.paintHex : '#1d4ed8',
        }))
      const humans = shuffled(racers).map(({ id, name, vehicleId, paintHex }) => ({
        id,
        isBot: false,
        name,
        vehicleId,
        paintHex,
      }))
      clearTimeout(room.race?.loadTimer)
      clearTimeout(room.race?.finishTimer)
      const race = {
        seq: ++room.raceCount,
        trackId: room.trackId,
        difficulty: DIFFICULTIES.includes(data?.difficulty) ? data.difficulty : 'normal',
        // Grid order: computer cars line up in front, as they do in a normal race
        entries: [...bots, ...humans],
        startAt: null,
        loaded: new Set(),
        takenOver: new Set(),
        /** Players who have gone back to the room */
        closed: new Set(),
        driverId: room.hostId,
        finishes: {},
        loadTimer: setTimeout(() => go(room), t.loadLimitMs),
        finishTimer: null,
      }
      room.race = race
      room.phase = 'racing'
      sendRoom(room)
      const { seq, trackId, difficulty, entries } = race
      io.to(room.code).emit('race:load', { seq, trackId, difficulty, entries })
    })

    onRoom('race:loaded', (room, player, seq) => {
      if (room.race?.seq !== seq || room.phase !== 'racing') return
      room.race.loaded.add(player.id)
      goIfLoaded(room)
      sendRoom(room)
    })

    onRoom('race:close', (room, player, seq) => {
      if (room.race?.seq !== seq) return
      room.race.closed.add(player.id)
      checkDriver(room)
      sendRoom(room)
    })

    onRoom('race:finish', (room, player, data) => {
      const race = room.race
      if (!race || race.seq !== data?.seq || race.startAt === null) return
      const entry = race.entries.find((e) => e.id === data.id)
      if (!entry || race.finishes[entry.id] !== undefined) return
      const isComputer = entry.isBot || race.takenOver.has(entry.id)
      if (player.id !== (isComputer ? race.driverId : entry.id)) return
      if (!Number.isFinite(data.timeSec) || data.timeSec <= 0) return
      race.finishes[entry.id] = Math.round(data.timeSec * 1000) / 1000
      if (!isComputer && !race.finishTimer) {
        race.finishTimer = setTimeout(() => {
          openLobby(room)
          sendRoom(room)
        }, t.finishLimitMs)
      }
      closeRaceIfDone(room)
      sendRoom(room)
    })

    // Car positions, many times a second. Volatile: an old position is useless, so never queue it.
    onRoom('s', (room, player, data) => {
      const race = room.race
      if (!race || !Array.isArray(data) || data[0] !== race.seq || !Array.isArray(data[1])) return
      const cars = data[1].slice(0, MAX_PLAYERS).filter((car) => {
        if (!Array.isArray(car) || !isCarState(car[1])) return false
        const entry = race.entries.find((e) => e.id === car[0])
        if (!entry) return false
        const isComputer = entry.isBot || race.takenOver.has(entry.id)
        return player.id === (isComputer ? race.driverId : entry.id)
      })
      if (cars.length) socket.to(room.code).volatile.emit('s', [race.seq, cars])
    })

    socket.on('disconnect', () => {
      const { room, player } = socket.data
      if (!room || !player || player.socketId !== socket.id) return
      player.connected = false
      player.ready = false
      presenceChanged(room, player)
    })
  })

  return { io, rooms }
}
