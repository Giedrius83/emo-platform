import { useEffect, useRef } from 'react'

type Draw = (ctx: CanvasRenderingContext2D, width: number, height: number, time: number) => void

/** Runs a drawing at about 30 frames a second, only while it can be seen. */
export function useCanvas(draw: Draw) {
  const ref = useRef<HTMLCanvasElement>(null)
  const latest = useRef(draw)
  latest.current = draw
  useEffect(() => {
    const canvas = ref.current!
    const ctx = canvas.getContext('2d')!
    const still = matchMedia('(prefers-reduced-motion: reduce)')
    let frame = 0
    let last = 0
    let visible = true
    const paint = (time: number) => {
      const scale = Math.min(devicePixelRatio || 1, 2)
      const { clientWidth: w, clientHeight: h } = canvas
      if (!w || !h) return
      if (canvas.width !== Math.round(w * scale) || canvas.height !== Math.round(h * scale)) {
        canvas.width = Math.round(w * scale)
        canvas.height = Math.round(h * scale)
      }
      ctx.setTransform(scale, 0, 0, scale, 0, 0)
      ctx.clearRect(0, 0, w, h)
      latest.current(ctx, w, h, time / 1000)
    }
    const loop = (time: number) => {
      frame = requestAnimationFrame(loop)
      // With reduced motion the picture still follows the data, but slowly and without turning.
      if (!visible || time - last < (still.matches ? 1000 : 30)) return
      last = time
      paint(still.matches ? 0 : time)
    }
    const seen = new IntersectionObserver(([e]) => (visible = e.isIntersecting))
    seen.observe(canvas)
    frame = requestAnimationFrame(loop)
    return () => {
      cancelAnimationFrame(frame)
      seen.disconnect()
    }
  }, [])
  return ref
}
