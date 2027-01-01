/** Runs the private-room server by itself, for hosting it online. */
import { createServer } from 'node:http'
import { attachRooms } from './rooms.js'

const port = Number(process.env.PORT) || 3001

const http = createServer((_req, res) => {
  // Opening this address is how the game wakes a sleeping free server
  res.writeHead(200, { 'Content-Type': 'text/plain', 'Access-Control-Allow-Origin': '*' })
  res.end('ZIG RACE room server is running')
})

// ALLOWED_ORIGIN: the game's address, such as https://zigrace.example. Empty allows any site.
attachRooms(http, { origin: process.env.ALLOWED_ORIGIN || '*' })
http.listen(port, () => console.log(`Room server on port ${port}`))
