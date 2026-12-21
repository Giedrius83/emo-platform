// Realistic made-up readings. The page always labels them SIM.

const clamp = (v, lo, hi) => Math.min(hi, Math.max(lo, v))
/** Wanders around `mid` and is always pulled back to it. */
const drift = (value, mid, pull, noise) => value + (mid - value) * pull + (Math.random() - 0.5) * 2 * noise
const round = (v, digits = 0) => +v.toFixed(digits)

export const VITALS = ['heartRate', 'systolic', 'diastolic', 'spo2', 'temperature', 'focus']

/** One person at a desk: a heartbeat that rises and settles, with the other readings following it. */
export function createBody() {
  const v = { heartRate: 70, systolic: 118, diastolic: 77, spo2: 98, temperature: 36.8, focus: 74 }
  let effort = 0
  return () => {
    if (Math.random() < 0.02) effort = 6 + Math.random() * 12
    effort *= 0.96
    v.heartRate = clamp(drift(v.heartRate, 69 + effort, 0.12, 1.4), 52, 130)
    v.systolic = clamp(drift(v.systolic, 117 + effort * 0.5, 0.08, 0.8), 95, 150)
    v.diastolic = clamp(drift(v.diastolic, 76 + effort * 0.2, 0.08, 0.5), 60, 95)
    v.spo2 = clamp(drift(v.spo2, 98, 0.1, 0.25), 94, 100)
    v.temperature = clamp(drift(v.temperature, 36.8 + effort * 0.01, 0.03, 0.02), 36, 38.5)
    v.focus = clamp(drift(v.focus, 78, 0.05, 2.4), 20, 99)
    return {
      heartRate: round(v.heartRate),
      systolic: round(v.systolic),
      diastolic: round(v.diastolic),
      spo2: round(v.spo2),
      temperature: round(v.temperature, 1),
      focus: round(v.focus),
    }
  }
}

/** Stands in for a PC when none is connected, in the shape GET /api/system answers. */
export function createMachine() {
  const v = { cpu: 22, gpu: 30, vram: 6.1, power: 95, temp: 52, down: 40, up: 8, threads: 3120 }
  let job = 0
  return (working = false) => {
    if (Math.random() < 0.05) job = 20 + Math.random() * 35
    job *= 0.9
    const load = job + (working ? 45 : 0)
    v.cpu = clamp(drift(v.cpu, 14 + load * 0.6, 0.3, 5), 2, 98)
    v.gpu = clamp(drift(v.gpu, 12 + load, 0.35, 5), 0, 99)
    v.vram = clamp(drift(v.vram, working ? 9.6 : 6.2, 0.2, 0.08), 1, 11.6)
    v.power = clamp(drift(v.power, 55 + v.gpu * 1.7, 0.4, 6), 30, 250)
    v.temp = clamp(drift(v.temp, 42 + v.gpu * 0.35, 0.12, 0.5), 34, 86)
    v.down = clamp(drift(v.down, 30 + job * 6, 0.4, 25), 0, 900)
    v.up = clamp(drift(v.up, 8 + job, 0.4, 5), 0, 200)
    v.threads = clamp(drift(v.threads, 3100, 0.1, 20), 2500, 4200)
    return {
      cpu: { load: round(v.cpu), cores: 16 },
      memory: { used: round(14 + v.cpu / 20, 1), total: 32 },
      gpu: { name: 'Simulated', load: round(v.gpu), memoryUsed: round(v.vram, 1), memoryTotal: 12, temperature: round(v.temp), power: round(v.power), powerLimit: 250 },
      temperature: null,
      network: { down: round(v.down, 1), up: round(v.up, 1) },
      threads: round(v.threads),
    }
  }
}
