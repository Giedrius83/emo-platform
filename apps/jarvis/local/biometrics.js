import { WebSocketServer } from 'ws'
import { createBody, VITALS } from '../server/telemetry.js'

const FRESH = 5 * 60_000
const RANGES = { heartRate: [20, 250], systolic: [50, 260], diastolic: [30, 180], spo2: [50, 100], temperature: [30, 45], focus: [0, 100] }

/**
 * Sends vitals to every open dashboard once a second. A wearable can post real values; those replace the
 * simulated ones for five minutes, and `live` names which values are real.
 */
export function createBiometrics() {
  const sockets = new WebSocketServer({ noServer: true, maxPayload: 1024 })
  const body = createBody()
  const real = {}
  let timer

  function frame() {
    const now = Date.now()
    const live = VITALS.filter((k) => real[k] && now - real[k].at < FRESH)
    return { at: now, live, ...body(), ...Object.fromEntries(live.map((k) => [k, real[k].value])) }
  }
  const send = () => {
    const text = JSON.stringify(frame())
    for (const client of sockets.clients) if (client.readyState === 1) client.send(text)
  }
  sockets.on('connection', (socket) => {
    socket.on('error', () => socket.terminate())
    socket.send(JSON.stringify(frame()))
    timer ??= setInterval(() => {
      if (sockets.clients.size) return send()
      clearInterval(timer)
      timer = undefined
    }, 1000)
  })

  return {
    connect: (req, socket, head) => sockets.handleUpgrade(req, socket, head, (ws) => sockets.emit('connection', ws)),
    push(values) {
      const taken = []
      for (const key of VITALS) {
        const [low, high] = RANGES[key]
        if (typeof values?.[key] !== 'number' || !(values[key] >= low && values[key] <= high)) continue
        real[key] = { value: values[key], at: Date.now() }
        taken.push(key)
      }
      return taken
    },
    close() {
      clearInterval(timer)
      for (const client of sockets.clients) client.terminate()
      sockets.close()
    },
  }
}
