import { vitals } from '../lib/live.ts'
import { useCanvas } from './useCanvas.ts'

// A standing person built from cross-sections, about eight heads tall. x is to the side, y down, z to the front.
type Ring = { x: number; y: number; z: number; rx: number; rz: number; flat?: boolean }
type Key = [y: number, x: number, z: number, rx: number, rz: number]

const smooth = (a: number, b: number, c: number, d: number, t: number) =>
  0.5 * (2 * b + (c - a) * t + (2 * a - 5 * b + 4 * c - d) * t * t + (3 * b - a - 3 * c + d) * t * t * t)

/** Fill in rings between the given ones with a smooth curve. */
function limb(keys: Key[], count: number): Ring[] {
  return Array.from({ length: count }, (_, i) => {
    const at = (i / (count - 1)) * (keys.length - 1)
    const n = Math.min(Math.floor(at), keys.length - 2)
    const k = [keys[Math.max(0, n - 1)], keys[n], keys[n + 1], keys[Math.min(keys.length - 1, n + 2)]]
    const v = (j: number) => smooth(k[0][j], k[1][j], k[2][j], k[3][j], at - n)
    return { y: v(0), x: v(1), z: v(2), rx: Math.max(0.01, v(3)), rz: Math.max(0.01, v(4)) }
  })
}
const mirror = (keys: Key[]): Key[] => keys.map(([y, x, z, a, b]) => [y, -x, z, a, b])

const HEAD: Key[] = [
  [0, 0, -0.02, 0.05, 0.06], [0.07, 0, -0.02, 0.2, 0.25], [0.2, 0, -0.02, 0.3, 0.37], [0.38, 0, 0, 0.345, 0.41],
  [0.55, 0, 0.01, 0.335, 0.4], [0.7, 0, 0.04, 0.3, 0.36], [0.84, 0, 0.09, 0.24, 0.28], [0.95, 0, 0.12, 0.15, 0.17], [1, 0, 0.13, 0.07, 0.08],
]
const TORSO: Key[] = [
  [0.82, 0, -0.06, 0.2, 0.21], [1.05, 0, -0.05, 0.205, 0.21], [1.22, 0, -0.06, 0.25, 0.23], [1.34, 0, -0.06, 0.44, 0.26],
  [1.46, 0, -0.05, 0.72, 0.31], [1.62, 0, -0.03, 0.88, 0.38], [1.85, 0, 0, 0.9, 0.44], [2.15, 0, 0.02, 0.86, 0.48],
  [2.5, 0, 0.01, 0.79, 0.45], [2.85, 0, 0, 0.7, 0.4], [3.2, 0, 0, 0.645, 0.37], [3.5, 0, -0.01, 0.67, 0.39],
  [3.8, 0, -0.04, 0.74, 0.44], [4.02, 0, -0.05, 0.775, 0.45], [4.24, 0, -0.04, 0.79, 0.44],
]
const LEG: Key[] = [
  [3.95, 0.39, -0.04, 0.385, 0.43], [4.4, 0.42, -0.01, 0.385, 0.43], [4.8, 0.44, 0.02, 0.35, 0.39], [5.25, 0.46, 0.02, 0.29, 0.32],
  [5.65, 0.47, 0.01, 0.225, 0.25], [5.9, 0.475, 0.03, 0.215, 0.235], [6.15, 0.485, -0.03, 0.215, 0.24], [6.45, 0.5, -0.07, 0.235, 0.27],
  [6.8, 0.505, -0.06, 0.185, 0.215], [7.2, 0.51, -0.04, 0.125, 0.145], [7.45, 0.515, -0.03, 0.115, 0.145], [7.62, 0.52, 0, 0.13, 0.19],
]
const FOOT: Key[] = [
  [7.55, 0.52, -0.02, 0.12, 0.18], [7.64, 0.53, 0.06, 0.14, 0.27], [7.74, 0.545, 0.14, 0.165, 0.38], [7.84, 0.555, 0.17, 0.18, 0.44], [7.9, 0.555, 0.17, 0.17, 0.43],
]
const ARM: Key[] = [
  [1.42, 0.82, -0.04, 0.1, 0.12], [1.5, 0.92, -0.04, 0.22, 0.24], [1.7, 1.0, -0.04, 0.255, 0.285], [1.98, 1.07, -0.04, 0.225, 0.26],
  [2.35, 1.16, -0.05, 0.19, 0.225], [2.7, 1.25, -0.05, 0.155, 0.185], [2.95, 1.31, -0.04, 0.15, 0.165], [3.2, 1.37, -0.01, 0.17, 0.18],
  [3.55, 1.46, 0.05, 0.135, 0.145], [3.9, 1.55, 0.11, 0.09, 0.105], [4.05, 1.585, 0.13, 0.082, 0.105],
]
const HAND: Key[] = [
  [4.02, 1.58, 0.13, 0.082, 0.105], [4.18, 1.615, 0.15, 0.085, 0.17], [4.36, 1.65, 0.17, 0.08, 0.2], [4.52, 1.67, 0.18, 0.065, 0.18],
]
const finger = (z: number, length: number): Key[] => [
  [4.48, 1.665, z, 0.036, 0.04], [4.48 + length * 0.5, 1.675, z + 0.01, 0.034, 0.036], [4.48 + length * 0.9, 1.655, z + 0.02, 0.028, 0.03], [4.48 + length, 1.645, z + 0.02, 0.01, 0.01],
]
const THUMB: Key[] = [[4.12, 1.6, 0.28, 0.04, 0.05], [4.27, 1.61, 0.36, 0.042, 0.045], [4.42, 1.615, 0.4, 0.034, 0.036], [4.5, 1.615, 0.41, 0.012, 0.012]]

interface Mesh {
  sides: number
  rings: number
  /** x, y, z and the outward direction x, z for each vertex. */
  v: Float32Array
  /** How clearly each ring is drawn. Ends that sit inside another part fade out, so no seam shows. */
  clear: number[]
}

function skin(rings: Ring[], sides: number, shape?: ((angle: number, y: number) => number) | null, fadeIn = 0, fadeOut = 0): Mesh {
  const v = new Float32Array(rings.length * sides * 5)
  rings.forEach((ring, i) => {
    for (let j = 0; j < sides; j++) {
      const a = (j / sides) * Math.PI * 2
      const [c, s] = [Math.cos(a), Math.sin(a)]
      const k = shape?.(a, ring.y) ?? 1
      const n = Math.hypot(c * ring.rz, s * ring.rx) || 1
      v.set([ring.x + c * ring.rx * k, ring.y, ring.z + s * ring.rz * k, (c * ring.rz) / n, (s * ring.rx) / n], (i * sides + j) * 5)
    }
  })
  const clear = rings.map((_, i) => Math.min(1, fadeIn ? (i / fadeIn) ** 2 : 1, fadeOut ? ((rings.length - 1 - i) / fadeOut) ** 2 : 1))
  return { sides, rings: rings.length, v, clear }
}

const bump = (value: number, at: number, width: number) => Math.exp(-(((value - at) / width) ** 2))
/** Chest, midline and shoulder blades, so the torso does not read as a tube. */
const chest = (a: number, y: number) => {
  const front = Math.sin(a)
  if (front > 0) return 1 + 0.12 * bump(y, 2.02, 0.28) * (bump(a, Math.PI * 0.34, 0.33) + bump(a, Math.PI * 0.66, 0.33)) - 0.07 * bump(a, Math.PI / 2, 0.13) * bump(y, 2.3, 0.9)
  return 1 - 0.1 * bump(a, Math.PI * 1.5, 0.16) * bump(y, 2.4, 0.9) + 0.07 * bump(y, 4, 0.25) * (bump(a, Math.PI * 1.35, 0.25) + bump(a, Math.PI * 1.65, 0.25))
}
const face = (a: number, y: number) => {
  const mid = bump(a, Math.PI / 2, 0.16)
  return 1 + mid * (0.17 * bump(y, 0.6, 0.07) + 0.05 * bump(y, 0.77, 0.05)) - 0.08 * bump(y, 0.45, 0.05) * (bump(a, Math.PI * 0.36, 0.17) + bump(a, Math.PI * 0.64, 0.17))
}

const both = (keys: Key[], count: number, sides: number, fadeIn = 0) => [keys, mirror(keys)].map((k) => skin(limb(k, count), sides, null, fadeIn))
const BODY: Mesh[] = [
  skin(limb(HEAD, 26), 30, face, 0, 2),
  skin(limb(TORSO, 58), 42, chest, 5, 9),
  ...both(LEG, 52, 20, 7),
  ...both(FOOT, 8, 18),
  ...both(ARM, 40, 16, 7),
  ...both(HAND, 8, 12),
  ...[0.02, 0.13, 0.24, 0.33].flatMap((z, i) => both(finger(z, [0.24, 0.31, 0.34, 0.3][i]), 7, 6)),
  ...both(THUMB, 7, 6),
]
const TALL = 7.95
const SHADES = 7

/** A slowly turning wireframe body, cyan on one side and gold on the other. The heart beats at the measured rate. */
export default function Figure() {
  const ref = useCanvas((ctx, w, h, time) => {
    const size = Math.min((h * 0.9) / TALL, w / 3.62)
    const [cx, top] = [w / 2, (h - size * TALL) / 2 - size * 0.05]
    const turn = Math.sin(time * 0.35) * 0.55
    const [c, s] = [Math.cos(turn), Math.sin(turn)]

    const floor = top + size * 7.85
    ctx.globalCompositeOperation = 'lighter'
    for (const [i, rx] of [1.1, 1.5, 1.85].entries()) {
      ctx.strokeStyle = `rgba(0, 229, 255, ${0.5 - i * 0.14})`
      ctx.lineWidth = i ? 0.8 : 1.3
      ctx.setLineDash(i === 1 ? [2, 5] : [])
      ctx.beginPath()
      ctx.ellipse(cx, floor, rx * size, rx * size * 0.17, 0, 0, 7)
      ctx.stroke()
    }
    ctx.setLineDash([])

    const paint = ctx.createLinearGradient(cx - size * 1.6, 0, cx + size * 1.6, 0)
    paint.addColorStop(0, '#00e5ff')
    paint.addColorStop(0.42, '#6cecff')
    paint.addColorStop(0.62, '#ffd58a')
    paint.addColorStop(1, '#f59e0b')

    // Lines are sorted by brightness, so each shade is one stroke.
    const shades = Array.from({ length: SHADES }, () => new Path2D())
    const skinFill = new Path2D()
    for (const { sides, rings, v, clear } of BODY) {
      const px = new Float32Array(rings * sides * 3)
      for (let i = 0; i < rings * sides; i++) {
        const [x, y, z, nx, nz] = [v[i * 5], v[i * 5 + 1], v[i * 5 + 2], v[i * 5 + 3], v[i * 5 + 4]]
        const depth = z * c - x * s
        const near = 1 + depth * 0.035
        px[i * 3] = cx + (x * c + z * s) * size * near
        px[i * 3 + 1] = top + (y + depth * 0.035) * size
        px[i * 3 + 2] = nz * c - nx * s
      }
      for (let i = 0; i < rings; i++)
        for (let j = 0; j < sides; j++) {
          const a = i * sides + j
          const right = i * sides + ((j + 1) % sides)
          const facing = px[a * 3 + 2]
          // Edges that turn away glow, like light through glass. The far side is only hinted at.
          const light = facing < -0.05 ? 0 : (0.26 + 0.74 * (1 - facing) ** 1.6) * clear[i]
          const path = shades[Math.min(SHADES - 1, Math.floor(light * SHADES))]
          path.moveTo(px[a * 3], px[a * 3 + 1])
          path.lineTo(px[right * 3], px[right * 3 + 1])
          if (i + 1 === rings) continue
          const below = a + sides
          path.moveTo(px[a * 3], px[a * 3 + 1])
          path.lineTo(px[below * 3], px[below * 3 + 1])
          if (facing < 0) continue
          const corner = right + sides
          skinFill.moveTo(px[a * 3], px[a * 3 + 1])
          skinFill.lineTo(px[right * 3], px[right * 3 + 1])
          skinFill.lineTo(px[corner * 3], px[corner * 3 + 1])
          skinFill.lineTo(px[below * 3], px[below * 3 + 1])
        }
    }
    ctx.fillStyle = paint
    ctx.globalAlpha = 0.1
    ctx.fill(skinFill)
    ctx.strokeStyle = paint
    ctx.lineWidth = Math.max(0.5, size / 75)
    shades.forEach((path, i) => {
      ctx.globalAlpha = i ? 0.1 + (i / (SHADES - 1)) * 0.75 : 0.045
      ctx.stroke(path)
    })
    ctx.globalAlpha = 1

    // The heart, in time with the reading.
    const rate = vitals.get().now?.heartRate ?? 70
    const beat = Math.exp(-(((time * rate) / 60) % 1) * 5)
    const [hx, hy] = [cx + (0.14 * c + 0.4 * s) * size, top + 2.05 * size]
    const heart = ctx.createRadialGradient(hx, hy, 0, hx, hy, size * (0.3 + 0.25 * beat))
    heart.addColorStop(0, `rgba(255, 236, 200, ${0.7 + 0.3 * beat})`)
    heart.addColorStop(0.3, `rgba(245, 158, 11, ${0.35 + 0.35 * beat})`)
    heart.addColorStop(1, 'rgba(245, 158, 11, 0)')
    ctx.fillStyle = heart
    ctx.fillRect(hx - size, hy - size, size * 2, size * 2)

    // A scan line travels down now and then.
    const scan = (time * 0.11) % 1.5
    if (scan < 1) {
      const y = top + scan * size * TALL
      for (const [k, alpha] of [0.7, 0.28, 0.12].entries()) {
        ctx.strokeStyle = `rgba(0, 229, 255, ${alpha * Math.sin(scan * Math.PI)})`
        ctx.lineWidth = 1.2
        ctx.beginPath()
        ctx.ellipse(cx, y - k * size * 0.07, size * 1.72, size * 0.2, 0, 0, 7)
        ctx.stroke()
      }
    }
    ctx.globalCompositeOperation = 'source-over'
  })
  return <canvas ref={ref} className="h-full w-full" role="img" aria-label="Wireframe of a human body" />
}
