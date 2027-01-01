import type { Server as HttpServer } from 'node:http'

export const MAX_PLAYERS: number
export function attachRooms(
  httpServer: HttpServer,
  options?: { origin?: string; timing?: Record<string, number> },
): { io: unknown; rooms: Map<string, unknown> }
