import { Settings2, SquarePen } from 'lucide-react'
import { useLive, latency, system } from '../lib/live.ts'
import { formatLeft } from '../lib/store.ts'
import type { Agent } from '../lib/useAgent.ts'

const cloudState: Record<string, string> = {
  loading: 'Connecting',
  missing: 'Not installed',
  'signed-out': 'Signed out',
  failed: 'Not answering',
  'no-key': 'No key set',
}

/** Which side answers now, or would answer an everyday request. */
export function currentTier({ tier, state: { settings, controls }, local, cloud }: Agent) {
  if (tier) return tier
  if (settings.route === 'cloud' && cloud && !controls.offline) return 'cloud'
  if (local) return 'local'
  return cloud && !controls.offline && controls.fallback && settings.route !== 'local' ? 'cloud' : null
}

export function TopBar({ agent, onSettings }: { agent: Agent; onSettings: () => void }) {
  const { now, simulated } = useLive(system)
  const tier = currentTier(agent)
  const files = now?.files
  const access = agent.state.controls.filesAccess
  const time = new Date(agent.now)
  return (
    <header className="flex h-12 items-center gap-3 px-3 lg:gap-6 lg:px-4">
      <h1 className="glow font-title text-[15px] font-semibold tracking-[0.12em] whitespace-nowrap text-cyan lg:text-[17px]">
        J.A.R.V.I.S.<span className="hidden sm:inline"> PROTOCOL</span>
      </h1>
      <p className={`tag ${tier === 'cloud' ? 'text-gold' : tier ? 'text-cyan' : 'text-alert'} ${agent.busy ? 'animate-pulse' : ''}`} style={{ padding: '6px 9px', fontSize: 12 }}>
        {tier && <span className="max-sm:hidden">{tier === 'cloud' ? 'CLOUD: ' : 'LOCAL: '}</span>}
        {tier === 'cloud' ? (agent.cloud?.id.startsWith('vercel:') ? 'VERCEL' : 'OPENCODE') : tier ? 'OLLAMA' : 'NO MODEL'}
      </p>
      <p className="hidden min-w-0 items-center gap-2 truncate text-[14px] text-dim md:flex">
        <i className={`h-2 w-2 flex-none rounded-full ${files?.watching && access ? 'bg-cyan shadow-[0_0_8px_var(--color-cyan)]' : 'bg-muted'}`} />
        {simulated || !agent.pc
          ? 'No PC connected'
          : !agent.pc.online
            ? `${agent.pc.pc} is not answering`
            : !access
              ? 'File access is off'
              : files?.watching
                ? `Watching ${files.folders} ${files.folders === 1 ? 'folder' : 'folders'}${files.changes ? `, ${files.changes} changed` : ''}`
                : 'Files are not watched'}
      </p>
      <span className="flex-1" />
      {agent.state.timers.length > 0 && <span className="num text-gold">{formatLeft(Math.min(...agent.state.timers.map((t) => t.endsAt)) - agent.now)}</span>}
      <button className="icon -mr-2" onClick={agent.newChat} aria-label="New conversation" title="New conversation">
        <SquarePen size={18} />
      </button>
      <button className="icon -mr-2" onClick={onSettings} aria-label="Settings" title="Settings">
        <Settings2 size={18} />
      </button>
      <time className="num hidden text-[13px] text-dim sm:block" dateTime={time.toISOString()}>
        {time.toLocaleDateString('en-CA')} <span className="text-ink">{time.toLocaleTimeString('en-GB')}</span>
      </time>
    </header>
  )
}

export function BottomStrip({ agent }: { agent: Agent }) {
  const { now } = useLive(system)
  const ms = useLive(latency)
  const { state, local, cloud, models } = agent
  const ago = (at: number) => {
    const m = Math.round((agent.now - at) / 60_000)
    return m < 1 ? 'just now' : m < 60 ? `${m} min ago` : `${Math.round(m / 60)} h ago`
  }
  const open = state.tasks.filter((t) => !t.done)
  const last = state.log.at(-1)
  const news = [
    last && `Last request went ${last.tier === 'cloud' ? 'to the cloud' : 'to the local model'}: ${last.reason}`,
    ...state.timers.map((t) => `${t.label} ends at ${new Date(t.endsAt).toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit' })}`),
    `${open.length || 'No'} open ${open.length === 1 ? 'task' : 'tasks'}${open[0] ? `, first: ${open[0].text}` : ''}`,
    ...(now?.files?.recent.slice(0, 4).map((f) => `${f.name} changed ${ago(f.at)}`) ?? []),
    ...(now?.loaded?.map((m) => `${m.name} is in memory, ${m.size}, ${m.onGpu}% on the GPU`) ?? []),
    state.controls.offline && 'Offline lock is on. Nothing leaves this PC.',
    `${state.memories.length} saved ${state.memories.length === 1 ? 'memory' : 'memories'}`,
  ].filter(Boolean) as string[]
  const line = news.map((n, i) => (
    <span key={i} className="flex items-center gap-7 pr-7">
      {n}
      <i className="h-1 w-1 bg-cyan" />
    </span>
  ))
  const readiness = models.cloud.status === 'ok' ? (cloud ? 'Ready' : 'Choose a model') : cloud ? 'Not set up' : (cloudState[models.cloud.status] ?? models.cloud.status)
  return (
    <footer className="flex h-11 items-center gap-4 overflow-hidden px-4 text-[14px]">
      <div className="ticker-box min-w-0 flex-1 overflow-hidden whitespace-nowrap text-dim [mask-image:linear-gradient(90deg,transparent,#000_24px,#000_calc(100%-24px),transparent)]">
        <div className="ticker" style={{ '--time': `${Math.max(30, news.join('').length / 6)}s` } as React.CSSProperties}>
          <div className="flex">{line}</div>
          <div className="flex" aria-hidden="true">
            {line}
          </div>
        </div>
      </div>
      <Stat name="Latency" value={ms === null ? 'none' : `${ms < 10 ? ms.toFixed(1) : Math.round(ms)} ms`} />
      <Stat name="Ollama" value={local?.name ?? (agent.pc ? 'Not running' : 'On your PC')} />
      <Stat name="OpenCode" value={state.controls.offline ? 'Locked' : readiness} gold />
    </footer>
  )
}

const Stat = ({ name, value, gold }: { name: string; value: string; gold?: boolean }) => (
  <p className="flex items-baseline gap-2 border-l border-line pl-4 whitespace-nowrap">
    <span className="text-dim">{name}</span>
    <span className={`num text-[13px] ${gold ? 'text-gold' : 'text-cyan'}`}>{value}</span>
  </p>
)
