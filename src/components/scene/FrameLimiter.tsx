import { useEffect } from 'react'
import { useThree } from '@react-three/fiber'
import { startFrameLoop } from '../../utils/frameLoop'

/**
 * Runs the game and draws it `fps` times a second. Needs `frameloop="never"` on the canvas:
 * with "demand", the physics asks for another frame after every step and the limit has no effect.
 */
export function FrameLimiter({ fps }: { fps: number }) {
  const advance = useThree((state) => state.advance)
  const clock = useThree((state) => state.clock)

  useEffect(() => {
    let last: number | null = null
    return startFrameLoop(fps, (now) => {
      // Coming back from another app must not look like one enormous frame
      const seconds = last === null ? 1 / fps : Math.min(0.1, (now - last) / 1000)
      last = now
      advance(clock.elapsedTime + seconds)
    })
  }, [fps, advance, clock])

  return null
}
