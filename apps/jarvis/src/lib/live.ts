import { useSyncExternalStore } from 'react'
import { createBody, createMachine } from '../../server/telemetry.js'
import type { Controls } from './types.ts'

// Readings change every second or two. They live outside React so only the gauges redraw, not the conversation.

const KEPT = 48

export interface Gpu {
  name: string
  load: number | null
  memoryUsed: number | null
  memoryTotal: number | null
  temperature: number | null
  power: number | null
  powerLimit: number | null
}
export interface Reading {
  cpu: { load: number; cores: number }
  memory: { used: number; total: number }
  gpu: Gpu | null
  temperature: number | null
  network: { down: number | null; up: number | null }
  threads: number | null
  files?: { watching: boolean; folders: number; changes: number; recent: { path: string; name: string; at: number }[] }
  loaded?: { name: string; size: string; onGpu: number }[]
  controls?: Controls
}
export interface Vitals {
  heartRate: number
  systolic: number
  diastolic: number
  spo2: number
  temperature: number
  focus: number
  live: string[]
}

function createStore<T>(value: T) {
  const listeners = new Set<() => void>()
  return {
    get: () => value,
    set(next: T) {
      value = next
      for (const l of listeners) l()
    },
    subscribe(l: () => void) {
      listeners.add(l)
      return () => void listeners.delete(l)
    },
  }
}
type Store<T> = ReturnType<typeof createStore<T>>
export const useLive = <T>(store: Store<T>) => useSyncExternalStore(store.subscribe, store.get)

export interface System {
  now: Reading | null
  history: Reading[]
  simulated: boolean
}
export const system = createStore<System>({ now: null, history: [], simulated: true })
export const vitals = createStore<{ now: Vitals | null; history: Vitals[] }>({ now: null, history: [] })
export const latency = createStore<number | null>(null)
export const work = { active: false }

const addReading = (now: Reading, simulated: boolean) =>
  system.set({ now, simulated, history: [...(system.get().simulated === simulated ? system.get().history : []), now].slice(-KEPT) })
const addVitals = (now: Vitals) => vitals.set({ now, history: [...vitals.get().history, now].slice(-KEPT) })

/** Start the feeds. With a PC they are real readings; without one they are simulated and labelled as such. */
export function startLive(onPc: boolean, onControls: (c: Controls) => void) {
  const timers: ReturnType<typeof setInterval>[] = []
  const every = (ms: number, fn: () => void) => {
    fn()
    timers.push(setInterval(() => document.hidden || fn(), ms))
  }
  let stopped = false
  let socket: WebSocket | undefined
  let heard = 0

  if (onPc) {
    every(2000, async () => {
      try {
        const reading = await (await fetch('/api/system')).json()
        if (stopped) return
        addReading(reading, false)
        onControls(reading.controls)
      } catch {
        // The connection light already says the PC is away.
      }
    })
    const connect = () => {
      if (stopped) return
      socket = new WebSocket(`${location.protocol === 'https:' ? 'wss' : 'ws'}://${location.host}/ws/biometrics`)
      socket.onmessage = (e) => {
        heard = Date.now()
        addVitals(JSON.parse(e.data))
      }
      socket.onclose = () => setTimeout(connect, 3000)
    }
    connect()
  } else {
    const machine = createMachine()
    for (let i = 0; i < KEPT; i++) addReading(machine(), true)
    every(1500, () => addReading(machine(work.active), true))
  }

  const body = createBody()
  if (!onPc) for (let i = 0; i < KEPT; i++) addVitals({ ...body(), live: [] })
  every(1000, () => {
    if (Date.now() - heard > 4000) addVitals({ ...body(), live: [] })
  })

  // How long a round trip takes, without the time a model needs.
  every(onPc ? 5000 : 20_000, async () => {
    const from = performance.now()
    try {
      await fetch(onPc ? '/api/hello' : '/icon.svg', { cache: 'no-store' })
      if (!stopped) latency.set(performance.now() - from)
    } catch {
      latency.set(null)
    }
  })

  return () => {
    stopped = true
    timers.forEach(clearInterval)
    socket?.close()
  }
}
