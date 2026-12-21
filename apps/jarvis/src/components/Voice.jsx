import { useEffect, useRef } from 'react'

const MOOD = {
  idle: { wobble: 0.025, speed: 0.35 },
  listening: { wobble: 0.07, speed: 0.9 },
  thinking: { wobble: 0.05, speed: 2.6 },
  speaking: { wobble: 0.15, speed: 1.9 },
}
const RINGS = 7

/** Nested rings whose movement shows what Jarvis is doing. */
export default function Voice({ mood }) {
  const canvasRef = useRef(null)
  const moodRef = useRef(mood)
  moodRef.current = mood

  useEffect(() => {
    const canvas = canvasRef.current
    const ctx = canvas.getContext('2d')
    const still = matchMedia('(prefers-reduced-motion: reduce)')
    let frame
    let phase = 0
    let last = performance.now()
    const now = { ...MOOD.idle }

    const draw = (time) => {
      const dt = Math.min(0.05, (time - last) / 1000)
      last = time
      const target = MOOD[moodRef.current]
      for (const key of ['wobble', 'speed']) now[key] += (target[key] - now[key]) * Math.min(1, dt * 5)
      if (!still.matches) phase += dt * now.speed

      const size = canvas.clientWidth * devicePixelRatio
      if (canvas.width !== Math.round(size)) canvas.width = canvas.height = Math.round(size)
      ctx.clearRect(0, 0, size, size)
      ctx.translate(size / 2, size / 2)
      for (let ring = RINGS; ring >= 0; ring--) {
        const base = size * (0.13 + ring * 0.033)
        ctx.beginPath()
        for (let i = 0; i <= 96; i++) {
          const a = (i / 96) * Math.PI * 2
          const wave = Math.sin(a * 3 + phase * 2 + ring * 0.5) + 0.6 * Math.sin(a * 5 - phase * 3 + ring * 0.8)
          const r = base * (1 + now.wobble * wave * (0.3 + ring / RINGS))
          ctx.lineTo(Math.cos(a) * r, Math.sin(a) * r)
        }
        ctx.closePath()
        if (ring === 0) {
          ctx.fillStyle = '#ff7a52'
          ctx.fill()
        } else {
          ctx.strokeStyle = `rgba(255, 122, 82, ${0.85 - ring * 0.1})`
          ctx.lineWidth = size * 0.006
          ctx.stroke()
        }
      }
      ctx.setTransform(1, 0, 0, 1, 0, 0)
      frame = requestAnimationFrame(draw)
    }
    frame = requestAnimationFrame(draw)
    return () => cancelAnimationFrame(frame)
  }, [])

  return <canvas ref={canvasRef} className="voice-canvas" aria-hidden="true" />
}
