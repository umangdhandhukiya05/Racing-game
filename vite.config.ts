import type { Server } from 'node:http'
import { defineConfig, type Plugin } from 'vite'
import react from '@vitejs/plugin-react'
import { attachRooms } from './server/rooms.js'

/** Runs the room server inside `npm run dev` and `npm run preview`, so friends on the same Wi-Fi can play */
function friendRooms(): Plugin {
  return {
    name: 'friend-rooms',
    configureServer: ({ httpServer }) => {
      if (httpServer) attachRooms(httpServer as Server)
    },
    configurePreviewServer: ({ httpServer }) => {
      attachRooms(httpServer as Server)
    },
  }
}

export default defineConfig({
  plugins: [react(), friendRooms()],
})
