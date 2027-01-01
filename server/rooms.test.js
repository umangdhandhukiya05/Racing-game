import assert from 'node:assert/strict'
import { createServer } from 'node:http'
import { afterEach, beforeEach, test } from 'node:test'
import { io as connect } from 'socket.io-client'
import { attachRooms } from './rooms.js'

let http, server, url
let clients = []
const wait = (ms) => new Promise((r) => setTimeout(r, ms))

beforeEach(async () => {
  http = createServer()
  server = attachRooms(http, {
    timing: { raceGraceMs: 150, lobbyGraceMs: 400, loadLimitMs: 300, startDelayMs: 10, finishLimitMs: 300 },
  })
  await new Promise((r) => http.listen(0, r))
  url = `http://localhost:${http.address().port}`
})
afterEach(() => {
  for (const c of clients) c.close()
  clients = []
  server.io.close()
})

async function player(name) {
  const s = connect(url, { transports: ['websocket'], reconnection: false })
  clients.push(s)
  const p = { s, name, room: null, load: null, go: null, cars: [], removed: null }
  s.on('room', (r) => (p.room = r))
  s.on('race:load', (r) => (p.load = r))
  s.on('race:go', (g) => (p.go = g))
  s.on('s', (d) => p.cars.push(d))
  s.on('room:removed', (m) => (p.removed = m))
  await new Promise((r) => s.on('connect', r))
  p.ask = async (event, data) => {
    const reply = await s.emitWithAck(event, data)
    if (reply.ok) Object.assign(p, { id: reply.playerId, token: reply.token, room: reply.room })
    return reply
  }
  p.create = () => p.ask('room:create', { profile: { name, vehicleId: 'rallycross-car' } })
  p.join = (code) => p.ask('room:join', { code, profile: { name } })
  return p
}

async function racing(count = 2, bots = 1) {
  const all = []
  for (let i = 0; i < count; i++) all.push(await player(`P${i}`))
  await all[0].create()
  for (const p of all.slice(1)) {
    await p.join(all[0].room.code)
    p.s.emit('room:ready', true)
  }
  await wait(20)
  all[0].s.emit('race:start', { difficulty: 'hard', bots: Array(bots).fill({ name: 'CPU', vehicleId: 'x' }) })
  await wait(20)
  return all
}
const loadAll = async (all) => {
  for (const p of all) p.s.emit('race:loaded', p.load.seq)
  await wait(20)
}
const car = (x = 1) => [Date.now(), x, 0, 0, 0, 10, 0, 0.1, 1, 0]

test('friends join by code, in any letter case, and the sixth is refused', async () => {
  const host = await player('Host')
  await host.create()
  assert.match(host.room.code, /^[A-Z]{4}$/)
  for (let i = 0; i < 4; i++) {
    assert.equal((await (await player(`F${i}`)).join(host.room.code.toLowerCase())).ok, true)
  }
  assert.equal((await (await player('Late')).join(host.room.code)).ok, false)
  assert.equal((await (await player('Lost')).join('QQQQ')).ok, false)
  await wait(20)
  assert.equal(host.room.players.length, 5)
})

test('bad names and data are cleaned up', async () => {
  const p = await player('')
  await p.ask('room:create', { profile: { name: '  <b>a very long name\u0000 ', vehicleId: '../x', paintHex: 'red' } })
  const [me] = p.room.players
  assert.equal(me.name, 'ba very long')
  assert.equal(me.vehicleId, 'stock-pickup-racer')
  assert.equal(me.paintHex, null)
  for (const event of ['room:profile', 'room:options', 'race:start', 'race:finish', 's', 'room:join']) {
    p.s.emit(event, null)
    p.s.emit(event, 'x')
  }
  await wait(30)
  assert.equal(p.s.connected, true)
})

test('only the host starts, and only when everyone is ready', async () => {
  const a = await player('A')
  const b = await player('B')
  await a.create()
  await b.join(a.room.code)
  a.s.emit('race:start', {})
  b.s.emit('race:start', {})
  await wait(20)
  assert.equal(a.load, null)
  b.s.emit('room:ready', true)
  b.s.emit('race:start', {})
  await wait(20)
  assert.equal(a.load, null)
  a.s.emit('race:start', {})
  await wait(20)
  assert.equal(a.load.entries.length, 2)
})

test('everyone gets the same grid, and the countdown waits until all have loaded', async () => {
  const [a, b] = await racing(2, 9)
  assert.deepEqual(a.load, b.load)
  assert.equal(a.load.entries.length, 5)
  assert.deepEqual(a.load.entries.map((e) => e.isBot), [true, true, true, false, false])
  a.s.emit('race:loaded', 1)
  await wait(30)
  assert.equal(a.go, null)
  b.s.emit('race:loaded', 1)
  await wait(30)
  assert.ok(a.go.startAt > 0)
  assert.deepEqual(a.go, b.go)
})

test('the race starts without someone who never loads', async () => {
  const [a] = await racing()
  a.s.emit('race:loaded', 1)
  await wait(350)
  assert.ok(a.go)
})

test('players can only send their own car; the driver also sends computer cars', async () => {
  const [a, b] = await racing()
  await loadAll([a, b])
  a.s.emit('s', [1, [[a.id, car(5)], ['bot-0', car(6)], [b.id, car(7)]]])
  b.s.emit('s', [1, [[b.id, car(8)], ['bot-0', car(9)], [a.id, [1, 2]]]])
  b.s.emit('s', [99, [[b.id, car(10)]]])
  await wait(30)
  assert.deepEqual(b.cars.map(([, c]) => c.map(([id, s]) => [id, s[1]])), [[[a.id, 5], ['bot-0', 6]]])
  assert.deepEqual(a.cars.map(([, c]) => c.map(([id, s]) => [id, s[1]])), [[[b.id, 8]]])
})

test('the room opens again when everyone has finished', async () => {
  const [a, b] = await racing()
  await loadAll([a, b])
  a.s.emit('race:finish', { seq: 1, id: a.id, timeSec: 61.23456 })
  a.s.emit('race:finish', { seq: 1, id: b.id, timeSec: 1 })
  await wait(20)
  assert.equal(b.room.phase, 'racing')
  assert.deepEqual(b.room.finishes, { [a.id]: 61.235 })
  b.s.emit('race:finish', { seq: 1, id: b.id, timeSec: 70 })
  await wait(20)
  assert.equal(b.room.phase, 'lobby')
  assert.equal(b.room.players.some((p) => p.ready), false)
})

test('a slow finisher does not keep the room closed', async () => {
  const [a, b] = await racing()
  await loadAll([a, b])
  a.s.emit('race:finish', { seq: 1, id: a.id, timeSec: 60 })
  await wait(350)
  assert.equal(a.room.phase, 'lobby')
})

test('host and driver move on when the host leaves, and a computer takes the car', async () => {
  const [a, b, c] = await racing(3)
  await loadAll([a, b, c])
  a.s.close()
  await wait(40)
  assert.notEqual(b.room.hostId, a.id)
  assert.notEqual(b.room.driverId, a.id)
  assert.deepEqual(b.room.takenOver, [])
  await wait(180)
  assert.deepEqual(b.room.takenOver, [a.id])
  assert.equal(b.room.players.length, 2)
  const driver = [b, c].find((p) => p.id === b.room.driverId)
  driver.s.emit('s', [1, [[a.id, car(3)]]])
  await wait(20)
  assert.equal([b, c].find((p) => p !== driver).cars.length, 1)
})

test('the driver moves on when they go back to the room', async () => {
  const [a, b] = await racing()
  await loadAll([a, b])
  a.s.emit('race:finish', { seq: 1, id: a.id, timeSec: 60 })
  a.s.emit('race:close', 1)
  await wait(20)
  assert.equal(b.room.driverId, b.id)
  assert.equal(b.room.hostId, a.id)
})

test('a player who reconnects in time keeps their place', async () => {
  const [a, b] = await racing()
  await loadAll([a, b])
  b.s.close()
  await wait(50)
  const again = await player('B again')
  const reply = await again.ask('room:rejoin', { code: a.room.code, token: b.token })
  assert.equal(reply.playerId, b.id)
  assert.equal(reply.startAt, a.go.startAt)
  await wait(200)
  assert.deepEqual(a.room.takenOver, [])
  assert.equal((await again.ask('room:rejoin', { code: a.room.code, token: 'wrong' })).ok, false)
})

test('a player who is away too long is told, and can join again', async () => {
  const [a, b] = await racing()
  await loadAll([a, b])
  b.s.emit('room:away', true)
  await wait(200)
  assert.match(b.removed, /away too long/)
  assert.deepEqual(a.room.takenOver, [b.id])
  assert.equal((await b.join(a.room.code)).ok, true)
})

test('empty rooms are removed', async () => {
  const a = await player('A')
  await a.create()
  a.s.emit('room:leave')
  await wait(20)
  assert.equal(server.rooms.size, 0)
})
