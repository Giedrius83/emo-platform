import { useState } from 'react'
import { RULES } from '../../server/router.js'
import { nameOf } from '../lib/models.ts'
import type { LogEntry } from '../lib/types.ts'
import type { Agent } from '../lib/useAgent.ts'

const clock = (at: number) => new Date(at).toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit' })

export function RoutingLog({ agent }: { agent: Agent }) {
  const log = [...agent.state.log].reverse()
  if (!log.length) return <p className="p-3 text-dim">Every request is listed here, with where it went and why.</p>
  return (
    <ul className="h-full overflow-y-auto">
      {log.map((e) => (
        <li key={e.id} className={`border-l-2 border-b border-b-line/50 px-3 py-1.5 leading-snug ${e.tier === 'cloud' ? 'border-l-gold' : 'border-l-cyan'}`}>
          <p className="flex items-center gap-2 text-[14px]">
            <span className="num text-[12px] text-dim">{clock(e.at)}</span>
            <span className={`tag ${e.tier === 'cloud' ? 'text-gold' : 'text-cyan'}`}>{e.tier === 'cloud' ? 'CLOUD' : 'LOCAL'}</span>
            <span className="font-semibold whitespace-nowrap">{RULES[e.rule as keyof typeof RULES] ?? e.rule}</span>
            <span className="num ml-auto truncate text-[12px] text-dim">{e.status === 'running' ? 'running' : e.status === 'done' ? (e.ms ? `${(e.ms / 1000).toFixed(1)} s` : '') : e.status}</span>
          </p>
          <p className="truncate">{e.text}</p>
          <p className="text-[14px] text-dim">
            {e.reason} <span className="num text-[12px] whitespace-nowrap text-ink/80">{nameOf(agent.models, e.model)}</span>
          </p>
        </li>
      ))}
    </ul>
  )
}

/** Speed while writing, without the wait before the first word. */
const speedOf = (e: LogEntry) => {
  const seconds = ((e.ms ?? 0) - (e.firstMs ?? 0)) / 1000
  return e.output && seconds > 0.05 ? e.output / seconds : null
}

const Legend = () => (
  <p className="flex gap-3 text-[13px] text-dim">
    <span>
      <i className="mr-1.5 inline-block h-2 w-2 bg-cyan" />
      Local
    </span>
    <span>
      <i className="mr-1.5 inline-block h-2 w-2 bg-gold" />
      Cloud
    </span>
  </p>
)

interface Column {
  key: string
  label: string
  parts: { value: number; tier: 'local' | 'cloud' }[]
  tip: string[]
}
function Columns({ title, unit, columns, ticks }: { title: string; unit: string; columns: Column[]; ticks: (c: Column, i: number) => boolean }) {
  const [on, setOn] = useState<number | null>(null)
  const top = Math.max(1, ...columns.map((c) => c.parts.reduce((n, p) => n + p.value, 0)))
  return (
    <figure className="flex min-h-0 min-w-0 flex-1 flex-col">
      <figcaption className="flex items-baseline justify-between gap-2 whitespace-nowrap">
        <span className="label whitespace-nowrap">{title}</span>
        <span className="num text-[11px] text-dim">
          {top >= 10 ? Math.round(top) : +top.toFixed(1)}
          {unit}
        </span>
      </figcaption>
      <div className="relative flex min-h-10 flex-1 items-end gap-0.5 border-b border-line bg-[linear-gradient(var(--color-line)_1px,transparent_1px)] bg-[size:100%_50%]" onPointerLeave={() => setOn(null)}>
        {columns.map((c, i) => (
          <div key={c.key} className="flex h-full min-w-0 flex-1 flex-col justify-end gap-0.5" tabIndex={c.tip.length ? 0 : -1} role={c.tip.length ? 'img' : undefined} aria-label={c.tip.join(', ')} onPointerEnter={() => setOn(i)} onFocus={() => setOn(i)} onBlur={() => setOn(null)}>
            {c.parts.map((p) => p.value > 0 && <span key={p.tier} className={`mx-auto w-full max-w-4 ${p.tier === 'cloud' ? 'bg-gold' : 'bg-cyan'} ${on === i ? '' : 'opacity-80'}`} style={{ height: `${Math.max(2, (100 * p.value) / top)}%` }} />)}
          </div>
        ))}
        {on !== null && columns[on]?.tip.length > 0 && (
          <span className="tip bottom-auto top-0" style={{ left: `${Math.min(76, Math.max(24, ((on + 0.5) / columns.length) * 100))}%` }}>
            {columns[on].tip.map((t) => (
              <span key={t} className="block">
                {t}
              </span>
            ))}
          </span>
        )}
      </div>
      <div className="num flex gap-0.5 text-[10px] text-dim">
        {columns.map((c, i) => (
          <span key={c.key} className={`min-w-0 flex-1 whitespace-nowrap ${i > 0 && i === columns.length - 1 ? '[direction:rtl]' : ''}`}>
            {ticks(c, i) ? c.label : ''}
          </span>
        ))}
      </div>
    </figure>
  )
}

export function Charts({ agent }: { agent: Agent }) {
  const { log } = agent.state
  const replies = log.map((e) => ({ e, speed: speedOf(e) })).filter((r) => r.speed !== null).slice(-24)
  const today = new Date(agent.now).toDateString()
  const here = log.filter((e) => new Date(e.at).toDateString() === today)
  const hours = Array.from({ length: 24 }, (_, h) => {
    const mine = here.filter((e) => new Date(e.at).getHours() === h)
    const [local, cloud] = (['local', 'cloud'] as const).map((t) => mine.filter((e) => e.tier === t).length)
    return {
      key: String(h),
      label: String(h).padStart(2, '0'),
      parts: [{ value: cloud, tier: 'cloud' as const }, { value: local, tier: 'local' as const }],
      tip: mine.length ? [`${String(h).padStart(2, '0')}:00`, `Local ${local}`, `Cloud ${cloud}`] : [],
    }
  })
  const total = (t: string) => log.filter((e) => e.tier === t).reduce((n, e) => n + (e.input ?? 0) + (e.output ?? 0), 0)
  if (!log.length) return <p className="p-3 text-dim">Speed and activity are drawn here after your first request.</p>
  return (
    <div className="flex h-full min-h-0 flex-col gap-1.5 overflow-hidden px-3 py-2">
      <div className="flex flex-wrap justify-between gap-x-3">
        <Legend />
        <p className="num text-[11px] text-dim">
          Tokens: {total('local').toLocaleString('en')} local, {total('cloud').toLocaleString('en')} cloud
        </p>
      </div>
      <div className="flex min-h-0 flex-1 gap-4">
        {replies.length > 0 && (
          <Columns
            title="Token speed"
            unit=" tok/s"
            ticks={(_, i) => i === 0 || i === replies.length - 1}
            columns={replies.map(({ e, speed }) => ({ key: e.id, label: clock(e.at), parts: [{ value: speed!, tier: e.tier }], tip: [`${speed!.toFixed(1)} tok/s`, nameOf(agent.models, e.model), clock(e.at)] }))}
          />
        )}
        <Columns title="Requests" unit="/h" columns={hours} ticks={(_, i) => i % 6 === 0} />
      </div>
    </div>
  )
}
