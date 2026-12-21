import { useEffect, useRef } from 'react'

// height: how tall the loops are. calm: how much of the line stays flat. speed: how fast it is written.
const MOOD = {
  idle: { height: 0.62, calm: 0.42, speed: 0.16 },
  listening: { height: 0.72, calm: 0.25, speed: 0.5 },
  thinking: { height: 0.4, calm: 0, speed: 1.6 },
  speaking: { height: 1, calm: 0.1, speed: 1 },
}
const PEN = -0.7

/** A line of handwriting that never quite becomes words. It loops when Jarvis hears, thinks or speaks. */
export default function Ink({ mood, pulse }) {
  const canvasRef = useRef(null)
  const live = useRef({ mood, energy: 0 })
  live.current.mood = mood
  useEffect(() => {
    if (pulse) live.current.energy = 1
  }, [pulse])

  useEffect(() => {
    const canvas = canvasRef.current
    const ctx = canvas.getContext('2d')
    const still = matchMedia('(prefers-reduced-motion: reduce)')
    const now = { ...MOOD.idle }
    let frame
    let phase = 4
    let last = performance.now()

    const draw = (time) => {
      const dt = Math.min(0.05, (time - last) / 1000)
      last = time
      const target = MOOD[live.current.mood]
      for (const key of Object.keys(now)) now[key] += (target[key] - now[key]) * Math.min(1, dt * 4)
      live.current.energy *= 1 - Math.min(1, dt * 2.5)
      if (!still.matches) phase += dt * now.speed

      const w = Math.round(canvas.clientWidth * devicePixelRatio)
      const h = Math.round(canvas.clientHeight * devicePixelRatio)
      if (canvas.width !== w || canvas.height !== h) Object.assign(canvas, { width: w, height: h })
      ctx.clearRect(0, 0, w, h)
      ctx.strokeStyle = getComputedStyle(canvas).color
      ctx.lineCap = 'round'

      const loops = w / (h * 0.36)
      const steps = Math.round(loops * 40)
      const thick = Math.max(1.5 * devicePixelRatio, h * 0.034)
      let px, py
      for (let i = 0; i <= steps; i++) {
        const u = i / steps
        const ends = Math.sin(Math.min(1, u * 5, (1 - u) * 5) * (Math.PI / 2))
        // Slow waves decide where the hand writes tall loops and where it only glides.
        const swell = 0.5 + 0.32 * Math.sin(u * 8 - phase * 2.1) + 0.18 * Math.sin(u * 19 + phase * 1.3)
        const size = Math.max(0, swell - now.calm) / (1 - now.calm)
        const r = h * 0.4 * Math.min(1, now.height + live.current.energy * 0.35) * ends * size ** 0.7
        const a = u * loops * Math.PI * 2 - phase * 3
        const up = r * (1 - Math.cos(a))
        const x = h * 0.1 + u * (w - h * 0.4) - Math.sin(a) * r * 0.5 + up * 0.28
        const y = h * 0.88 - up + Math.sin(u * 5 + phase) * h * 0.02
        if (i) {
          const slant = Math.abs(Math.sin(Math.atan2(y - py, x - px) - PEN))
          ctx.lineWidth = thick * (0.45 + 0.55 * slant) * (0.4 + 0.6 * ends)
          ctx.beginPath()
          ctx.moveTo(px, py)
          ctx.lineTo(x, y)
          ctx.stroke()
        }
        px = x
        py = y
      }
      frame = requestAnimationFrame(draw)
    }
    frame = requestAnimationFrame(draw)
    return () => cancelAnimationFrame(frame)
  }, [])

  return <canvas ref={canvasRef} className="ink" aria-hidden="true" />
}
