/**
 * Calls `onFrame` with the time at most `fps` times a second, in step with the screen.
 * Returns a function that stops it.
 */
export function startFrameLoop(fps: number, onFrame: (now: number) => void): () => void {
  const interval = 1000 / fps
  let next = 0
  let id = window.requestAnimationFrame(function tick(now) {
    id = window.requestAnimationFrame(tick)
    // Screens tick slightly unevenly, so a frame that is almost due counts as due
    if (now < next - 4) return
    next = Math.max(next + interval, now)
    onFrame(now)
  })
  return () => window.cancelAnimationFrame(id)
}
