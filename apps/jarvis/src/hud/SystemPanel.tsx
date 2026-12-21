import { useLive, system, type Reading } from '../lib/live.ts'
import type { Agent } from '../lib/useAgent.ts'
import { Bar, Ring, Spark } from './gauges.tsx'

const show = (value: number | null | undefined, unit: string, digits = 0) => (value == null ? 'No sensor' : `${value.toFixed(digits)}${unit}`)
const speed = (kb: number | null) => (kb === null ? 'No sensor' : kb >= 1000 ? `${(kb / 1024).toFixed(1)} MB/s` : `${Math.round(kb)} KB/s`)

function Row({ name, value, muted, children }: { name: string; value: string; muted?: boolean; children: React.ReactNode }) {
  return (
    <div>
      <div className="flex items-baseline justify-between gap-2">
        <span className="heading">{name}</span>
        <span className={`num text-[13px] whitespace-nowrap ${muted || value === 'No sensor' ? 'text-dim' : 'text-cyan'}`}>{value}</span>
      </div>
      {children}
    </div>
  )
}

export default function SystemPanel({ agent, className = '' }: { agent: Agent; className?: string }) {
  const { now, history, simulated } = useLive(system)
  const { controls } = agent.state
  const step = simulated ? 1.5 : 2
  const take = (pick: (r: Reading) => number | null | undefined) => history.map((r) => pick(r) ?? null)
  const gpu = now?.gpu
  const temperature = gpu?.temperature ?? now?.temperature ?? null
  const vram = gpu?.memoryUsed != null && gpu.memoryTotal ? (100 * gpu.memoryUsed) / gpu.memoryTotal : null
  // The model runs on the graphics card when there is one.
  const core = gpu?.load ?? now?.cpu.load ?? null
  const tier = agent.tier ?? 'local'

  return (
    <section className={`panel bracket flex min-h-0 flex-col justify-between gap-[clamp(6px,1.1vh,13px)] overflow-y-auto p-4 ${className}`} aria-label="System status">
      <header className="flex items-start justify-between gap-2">
        <div>
          <h2 className="heading">System status</h2>
          <p className="text-[14px] leading-tight text-cyan">{agent.pc ? agent.pc.pc : 'No PC connected'}</p>
        </div>
        {simulated && <span className="tag text-gold">SIMULATED</span>}
      </header>

      <Row name="CPU" value={show(now?.cpu.load, '%')}>
        <Spark series={[{ tone: 'cyan', label: 'CPU', values: take((r) => r.cpu.load) }]} max={100} unit="%" step={step} />
      </Row>
      <Row name="GPU" value={show(gpu?.load, '%')}>
        {gpu && <Spark series={[{ tone: 'cyan', label: 'GPU', values: take((r) => r.gpu?.load) }]} max={100} unit="%" step={step} />}
      </Row>
      {vram !== null ? (
        <Row name="VRAM" value={`${gpu!.memoryUsed!.toFixed(1)} / ${gpu!.memoryTotal!.toFixed(0)} GB`}>
          <Bar value={vram} tone="gold" />
        </Row>
      ) : (
        <Row name={gpu?.memoryUsed != null ? 'VRAM' : 'RAM'} value={gpu?.memoryUsed != null ? `${gpu.memoryUsed} GB` : now ? `${now.memory.used} / ${now.memory.total} GB` : ''}>
          {gpu?.memoryUsed == null && now && <Bar value={(100 * now.memory.used) / now.memory.total} tone="gold" />}
        </Row>
      )}
      <div className="grid grid-cols-2 gap-4">
        <Row name="Power" value={show(gpu?.power, ' W')}>
          {gpu?.power != null && <Spark series={[{ tone: 'gold', label: 'Power', values: take((r) => r.gpu?.power) }]} max={gpu.powerLimit ?? undefined} unit=" W" step={step} height="clamp(24px, 3.4vh, 44px)" />}
        </Row>
        <Row name="Temp" value={show(temperature, '°C')}>
          {temperature !== null && <Spark series={[{ tone: 'cyan', label: 'Temp', values: take((r) => r.gpu?.temperature ?? r.temperature) }]} min={20} max={100} unit="°C" step={step} height="clamp(24px, 3.4vh, 44px)" />}
        </Row>
      </div>
      <Row name="Network" value="">
        <Spark
          series={[
            { tone: 'gold', label: 'Down', values: take((r) => r.network.down) },
            { tone: 'cyan', label: 'Up', values: take((r) => r.network.up) },
          ]}
          unit=" KB/s"
          step={step}
          height="clamp(36px, 7vh, 96px)"
        />
        {now && (
          <p className="num mt-1 flex justify-between text-[12px] text-dim">
            <span>
              <i className="mr-1.5 inline-block h-2 w-2 bg-gold" />
              Down {speed(now.network.down)}
            </span>
            <span>
              <i className="mr-1.5 inline-block h-2 w-2 bg-cyan" />
              Up {speed(now.network.up)}
            </span>
          </p>
        )}
      </Row>

      <div className="my-auto">
        <h2 className="heading">AI core process</h2>
        <div className="mx-auto w-[clamp(120px,20vh,240px)]">
          <Ring value={core} tone={tier === 'cloud' ? 'gold' : 'cyan'} active={agent.busy}>
            <span className={`text-[12px] font-semibold ${agent.busy ? 'text-gold' : 'text-dim'}`}>{agent.busy ? 'ACTIVE' : 'STANDBY'}</span>
            <span className="num glow text-[clamp(20px,3vh,28px)] font-medium text-cyan">{core === null ? '··' : `${Math.round(core)}%`}</span>
            <span className="num text-[10.5px] text-dim">{now?.threads ? `THREADS ${now.threads}` : gpu ? 'GPU LOAD' : 'CPU LOAD'}</span>
          </Ring>
        </div>
      </div>

      <div className="grid gap-1.5 border-t border-line pt-2.5">
        <Toggle label="Local files access" on={controls.filesAccess && Boolean(agent.pc)} disabled={!agent.pc} onChange={(filesAccess) => agent.setControl({ filesAccess })} />
        <Toggle label="Offline lock" on={controls.offline} warm onChange={(offline) => agent.setControl({ offline })} />
        <Toggle label="Cloud fallback" on={controls.fallback && !controls.offline} disabled={controls.offline} onChange={(fallback) => agent.setControl({ fallback })} />
      </div>
    </section>
  )
}

function Toggle({ label, on, warm, disabled, onChange }: { label: string; on: boolean; warm?: boolean; disabled?: boolean; onChange: (on: boolean) => void }) {
  return (
    <label className={`flex min-h-7 items-center justify-between gap-3 font-semibold ${disabled ? 'text-muted' : ''}`}>
      {label}
      <input type="checkbox" role="switch" className={`switch ${warm ? 'warm' : ''}`} checked={on} disabled={disabled} onChange={(e) => onChange(e.target.checked)} />
    </label>
  )
}
