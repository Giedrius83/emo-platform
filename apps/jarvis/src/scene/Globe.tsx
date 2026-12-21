import { useRef } from 'react'
import earth from '../data/earth.json'
import type { Mood } from '../lib/useAgent.ts'
import type { Tier } from '../lib/types.ts'
import { useCanvas } from './useCanvas.ts'

const RAD = Math.PI / 180
type P = [number, number, number]
const point = (lng: number, lat: number): P => [Math.cos(lat * RAD) * Math.sin(lng * RAD), -Math.sin(lat * RAD), Math.cos(lat * RAD) * Math.cos(lng * RAD)]
const pairs = (flat: number[]) => Array.from({ length: flat.length / 2 }, (_, i) => point(flat[i * 2], flat[i * 2 + 1]))

const DOTS = pairs(earth.dots)
const COAST = earth.coast.map(pairs)
const GRID: P[][] = [
  ...Array.from({ length: 12 }, (_, i) => Array.from({ length: 41 }, (_, j) => point(i * 30, -90 + j * 4.5))),
  ...Array.from({ length: 5 }, (_, i) => Array.from({ length: 73 }, (_, j) => point(j * 5, -60 + i * 30))),
]
const ORBITS = [
  { tilt: 24, turn: 0, size: 1.3, speed: 0.5 },
  { tilt: -38, turn: 40, size: 1.22, speed: -0.38 },
  { tilt: 4, turn: 90, size: 1.42, speed: 0.27 },
]
const CYAN = '0, 229, 255'
const GOLD = '245, 158, 11'
const TILT = 18 * RAD
const cosT = Math.cos(TILT)
const sinT = Math.sin(TILT)

/** The core of the dashboard: calm when idle, quick and pulsing at work. Gold means the cloud is answering. */
export default function Globe({ mood, tier, pulse }: { mood: Mood; tier: Tier | null; pulse: string }) {
  const s = useRef({ spin: 20, energy: 0, gold: 0, at: 0, pulse: '', kick: 0 })
  const ref = useCanvas((ctx, w, h, time) => {
    const m = s.current
    const dt = Math.min(0.1, Math.max(0, time - m.at))
    m.at = time
    if (pulse !== m.pulse) m.kick = pulse ? 1 : 0
    m.pulse = pulse
    m.kick *= 0.9
    const want = { idle: 0, listening: 0.35, thinking: 1, speaking: 0.7 }[mood]
    m.energy += (want - m.energy) * 0.06
    m.gold += ((tier === 'cloud' ? 1 : 0) - m.gold) * 0.06
    m.spin += dt * (5 + m.energy * 34)
    const beat = mood === 'speaking' ? 0.5 + 0.5 * Math.sin(time * 9) * Math.sin(time * 3.7) : 0
    const r = Math.min(w / 3.12, h / 2.2) * (1 + 0.012 * Math.sin(time * 1.2) + 0.03 * m.kick + 0.02 * beat)
    const [cx, cy] = [w / 2, h / 2]
    const a = m.spin * RAD
    const [ca, sa] = [Math.cos(a), Math.sin(a)]
    const put = ([x, y, z]: P): P => {
      const x1 = x * ca + z * sa
      const z1 = z * ca - x * sa
      return [cx + x1 * r, cy + (y * cosT + z1 * sinT) * r, z1 * cosT - y * sinT]
    }
    const main = m.gold > 0.5 ? GOLD : CYAN
    const other = m.gold > 0.5 ? CYAN : GOLD

    const glow = ctx.createRadialGradient(cx, cy, r * 0.2, cx, cy, r * 1.55)
    glow.addColorStop(0, `rgba(${main}, ${0.1 + 0.08 * m.energy})`)
    glow.addColorStop(0.62, `rgba(${main}, ${0.13 + 0.1 * m.energy + 0.1 * m.kick})`)
    glow.addColorStop(0.68, `rgba(${main}, 0.05)`)
    glow.addColorStop(1, `rgba(${main}, 0)`)
    ctx.fillStyle = glow
    ctx.fillRect(0, 0, w, h)
    ctx.globalCompositeOperation = 'lighter'

    // Orbits are drawn in two halves, so the globe covers the far one.
    const orbit = (near: boolean) => {
      for (const o of ORBITS) {
        const R = r * o.size
        const [ct, st] = [Math.cos(o.tilt * RAD), Math.sin(o.tilt * RAD)]
        const at = (angle: number) => {
          const [ex, ey] = [Math.cos(angle) * R, Math.sin(angle) * R * 0.27]
          return [cx + ex * ct - ey * st, cy + ex * st + ey * ct]
        }
        ctx.beginPath()
        for (let i = 0; i <= 40; i++) {
          const [x, y] = at((near ? 0 : Math.PI) + (i / 40) * Math.PI)
          i ? ctx.lineTo(x, y) : ctx.moveTo(x, y)
        }
        ctx.strokeStyle = `rgba(${o.tilt === 4 ? main : other}, ${near ? 0.75 : 0.22})`
        ctx.lineWidth = 1.1
        ctx.stroke()
        const spot = (time * o.speed * (1 + m.energy * 2) + o.turn) % (Math.PI * 2)
        const angle = spot < 0 ? spot + Math.PI * 2 : spot
        if (angle < Math.PI !== near) continue
        const [x, y] = at(angle)
        ctx.fillStyle = `rgba(${other}, 0.25)`
        ctx.beginPath()
        ctx.arc(x, y, 6, 0, 7)
        ctx.fill()
        ctx.fillStyle = '#fff'
        ctx.beginPath()
        ctx.arc(x, y, 1.8, 0, 7)
        ctx.fill()
      }
    }
    orbit(false)

    const lines = (sets: P[][], alpha: number, width: number) => {
      const back = new Path2D()
      const front = new Path2D()
      for (const line of sets) {
        let before = put(line[0])
        for (let i = 1; i < line.length; i++) {
          const now = put(line[i])
          const path = now[2] > 0 ? front : back
          path.moveTo(before[0], before[1])
          path.lineTo(now[0], now[1])
          before = now
        }
      }
      ctx.lineWidth = width
      ctx.strokeStyle = `rgba(${main}, ${alpha * 0.16})`
      ctx.stroke(back)
      ctx.strokeStyle = `rgba(${main}, ${alpha})`
      ctx.stroke(front)
    }
    lines(GRID, 0.17, 0.6)
    lines(COAST, 0.95, 1)

    const dot = Math.max(1, r / 150)
    const steps = [new Path2D(), new Path2D(), new Path2D()]
    for (const d of DOTS) {
      const [x, y, z] = put(d)
      if (z < 0.02) continue
      steps[Math.min(2, Math.floor(z * 3))].rect(x - dot / 2, y - dot / 2, dot, dot)
    }
    steps.forEach((path, i) => {
      ctx.fillStyle = `rgba(150, 240, 255, ${0.3 + i * 0.25})`
      ctx.fill(path)
    })

    ctx.strokeStyle = `rgba(${main}, 0.75)`
    ctx.lineWidth = 1.2
    ctx.beginPath()
    ctx.arc(cx, cy, r, 0, 7)
    ctx.stroke()
    orbit(true)

    // Brackets around the globe, as in the drawing: long cyan arcs with short gold ones.
    const sway = Math.sin(time * 0.3) * 0.05
    for (const side of [0, Math.PI]) {
      const arc = (R: number, from: number, to: number, color: string, width: number) => {
        ctx.beginPath()
        ctx.arc(cx, cy, r * R, side + from + sway, side + to + sway)
        ctx.strokeStyle = color
        ctx.lineWidth = width
        ctx.stroke()
      }
      arc(1.48, -0.62, 0.62, `rgba(${main}, 0.85)`, 2.5)
      arc(1.4, -0.5, 0.36, `rgba(${main}, 0.3)`, 1)
      arc(1.53, -0.42, -0.2, `rgba(${other}, 0.8)`, 5)
      arc(1.53, 0.22, 0.44, `rgba(${other}, 0.45)`, 5)
    }
    ctx.globalCompositeOperation = 'source-over'
  })
  return <canvas ref={ref} className="h-full w-full" aria-hidden="true" />
}
