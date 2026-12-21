import { readFile } from 'node:fs/promises'
import { cpus, freemem, platform, totalmem } from 'node:os'
import { run, start } from './run.js'

const WINDOWS = platform() === 'win32'
const EVERY = 2000
const REST_AFTER = 30_000

/** Null for anything a sensor does not answer, such as "[N/A]". */
const number = (v) => (v == null || v === '' || !Number.isFinite(+v) ? null : +v)
const gb = (bytes) => +(bytes / 1024 ** 3).toFixed(1)

export function readNvidia(text) {
  const cells = text.trim().split('\n')[0]?.split(',').map((x) => x.trim()) ?? []
  if (cells.length < 7) return null
  const [load, used, total, temperature, power, powerLimit] = cells.slice(-6).map(number)
  if (total === null) return null
  return { name: cells.slice(0, -6).join(','), load, memoryUsed: +(used / 1024).toFixed(1), memoryTotal: +(total / 1024).toFixed(1), temperature, power, powerLimit }
}

// One PowerShell stays open while someone is looking, since starting it each time is slow.
// These class names are the same in every Windows language, unlike counter names.
const WATCH = (parent) => `
$ErrorActionPreference='SilentlyContinue'
while (Get-Process -Id ${parent}) {
  $s = Get-CimInstance Win32_PerfFormattedData_PerfOS_System
  $n = Get-CimInstance Win32_PerfRawData_Tcpip_NetworkInterface | Measure-Object -Sum BytesReceivedPersec, BytesSentPersec
  $g = Get-CimInstance Win32_PerfFormattedData_GPUPerformanceCounters_GPUEngine | Where-Object { $_.Name -like '*engtype_3D*' -or $_.Name -like '*engtype_Compute*' } | Measure-Object -Sum UtilizationPercentage
  $m = Get-CimInstance Win32_PerfFormattedData_GPUPerformanceCounters_GPUAdapterMemory | Measure-Object -Sum DedicatedUsage
  @{ threads=$s.Threads; down=$n[0].Sum; up=$n[1].Sum; gpu=$g.Sum; vram=$m.Sum } | ConvertTo-Json -Compress
  Start-Sleep -Seconds 2
}`

async function linuxCounters() {
  const [net, load, heat] = await Promise.all(['/proc/net/dev', '/proc/loadavg', '/sys/class/thermal/thermal_zone0/temp'].map((f) => readFile(f, 'utf8').catch(() => '')))
  let down = 0
  let up = 0
  for (const line of net.split('\n').slice(2)) {
    const [name, rest] = line.split(':')
    if (!rest || name.trim() === 'lo') continue
    const cells = rest.trim().split(/\s+/)
    down += +cells[0]
    up += +cells[8]
  }
  return { down: net ? down : null, up: net ? up : null, threads: number(load.split(' ')[3]?.split('/')[1]), heat: heat ? Math.round(+heat / 1000) : null }
}

/** Real readings from this PC. Nothing is measured unless somebody is looking at the dashboard. */
export function createSystem() {
  let latest = null
  let asked = 0
  let timer
  let shell
  let nvidia = true
  let windows = {}
  let before = { cpu: cpuTimes(), at: 0, down: null, up: null }

  function cpuTimes() {
    return cpus().reduce((sum, { times }) => {
      const total = Object.values(times).reduce((a, b) => a + b, 0)
      return { idle: sum.idle + times.idle, total: sum.total + total }
    }, { idle: 0, total: 0 })
  }

  async function readGpu() {
    if (nvidia) {
      const { exitCode, output } = await run('nvidia-smi', ['--query-gpu=name,utilization.gpu,memory.used,memory.total,temperature.gpu,power.draw,power.limit', '--format=csv,noheader,nounits'], { timeout: 4000 })
      const gpu = exitCode === 0 ? readNvidia(output) : null
      if (gpu) return gpu
      nvidia = false
    }
    if (windows.gpu == null) return null
    // Other brands: Windows knows the load and memory in use, but not the heat or power.
    return { name: 'GPU', load: Math.min(100, Math.round(windows.gpu)), memoryUsed: windows.vram == null ? null : gb(windows.vram), memoryTotal: null, temperature: null, power: null, powerLimit: null }
  }

  async function measure() {
    const [gpu, counters] = await Promise.all([readGpu(), WINDOWS ? windows : platform() === 'linux' ? linuxCounters() : {}])
    const now = { cpu: cpuTimes(), at: Date.now(), down: counters.down ?? null, up: counters.up ?? null }
    const total = now.cpu.total - before.cpu.total
    const seconds = (now.at - before.at) / 1000
    const speed = (key) => (now[key] === null || before[key] === null || seconds > 60 ? null : +(Math.max(0, now[key] - before[key]) / 1024 / seconds).toFixed(1))
    latest = {
      cpu: { load: total > 0 ? Math.round(100 * (1 - (now.cpu.idle - before.cpu.idle) / total)) : (latest?.cpu.load ?? 0), cores: cpus().length },
      memory: { used: gb(totalmem() - freemem()), total: gb(totalmem()) },
      gpu,
      temperature: counters.heat ?? null,
      // KB per second.
      network: { down: speed('down'), up: speed('up') },
      threads: counters.threads ?? null,
    }
    before = now
  }

  function wake() {
    if (timer) return
    if (WINDOWS) {
      shell = start('powershell.exe', ['-NoProfile', '-NonInteractive', '-EncodedCommand', Buffer.from(WATCH(process.pid), 'utf16le').toString('base64')], {
        onLine: (line) => {
          try {
            windows = JSON.parse(line)
          } catch {
            // Half a line or a warning.
          }
        },
      })
    }
    let busy = false
    timer = setInterval(async () => {
      if (Date.now() - asked > REST_AFTER) return stop()
      if (busy) return
      busy = true
      await measure().catch((error) => console.error('[jarvis] system', error.message))
      busy = false
    }, EVERY)
    timer.unref()
  }

  function stop() {
    clearInterval(timer)
    timer = undefined
    shell?.stop()
    shell = undefined
  }

  return {
    stop,
    async read() {
      asked = Date.now()
      wake()
      if (!latest) await measure()
      return latest
    },
  }
}
