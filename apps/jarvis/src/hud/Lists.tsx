import { Plus, X } from 'lucide-react'
import { useState } from 'react'
import { formatLeft } from '../lib/store.ts'
import type { Agent } from '../lib/useAgent.ts'

const day = (due: string) => {
  const date = new Date(`${due}T12:00`)
  return Number.isNaN(+date) ? due : date.toLocaleDateString('en-GB', { weekday: 'short', day: 'numeric', month: 'short' })
}

const Remove = ({ label, onClick }: { label: string; onClick: () => void }) => (
  <button className="icon h-8 w-8" onClick={onClick} aria-label={label} title={label}>
    <X size={14} />
  </button>
)

export function Tasks({ agent }: { agent: Agent }) {
  const [draft, setDraft] = useState('')
  const { tasks, timers } = agent.state
  return (
    <div className="flex h-full min-h-0 flex-col">
      <ul className="min-h-0 flex-1 overflow-y-auto py-1.5 pl-3">
        {timers.map((t) => (
          <li key={t.id} className="flex items-center gap-3">
            <span className="num text-gold">{formatLeft(t.endsAt - agent.now)}</span>
            <span className="min-w-0 flex-1 truncate">{t.label}</span>
            <Remove label={`Cancel ${t.label}`} onClick={() => agent.remove('timers', t.id)} />
          </li>
        ))}
        {[...tasks]
          .sort((a, b) => +a.done - +b.done)
          .map((t) => (
            <li key={t.id} className="flex items-center gap-1">
              <label className={`flex min-w-0 flex-1 items-center gap-2.5 py-1 leading-tight ${t.done ? 'text-muted line-through' : ''}`}>
                <input type="checkbox" className="h-4 w-4 flex-none accent-cyan" checked={t.done} onChange={(e) => agent.toggleTask(t.id, e.target.checked)} />
                <span className="min-w-0">
                  {t.text}
                  {t.due && !t.done && <span className="ml-2 text-[14px] text-gold">{day(t.due)}</span>}
                </span>
              </label>
              <Remove label={`Delete ${t.text}`} onClick={() => agent.remove('tasks', t.id)} />
            </li>
          ))}
        {!tasks.length && !timers.length && <li className="py-1 text-dim">Nothing to do yet. Ask Jarvis to add a task or start a timer.</li>}
      </ul>
      <form
        className="flex items-center gap-2 border-t border-line px-3"
        onSubmit={(e) => {
          e.preventDefault()
          if (!draft.trim()) return
          agent.addTask(draft.trim())
          setDraft('')
        }}
      >
        <Plus size={15} className="text-cyan" aria-hidden="true" />
        <input className="bare min-w-0 flex-1 bg-transparent py-1.5 placeholder:text-muted" value={draft} onChange={(e) => setDraft(e.target.value)} placeholder="Add a task" aria-label="Add a task" maxLength={300} />
      </form>
    </div>
  )
}

export const Memories = ({ agent }: { agent: Agent }) => (
  <ul className="h-full overflow-y-auto py-1.5 pl-3">
    {agent.state.memories.map((m) => (
      <li key={m.id} className="flex items-center gap-2">
        <span className="min-w-0 flex-1 py-1 leading-tight">{m.text}</span>
        <Remove label={`Forget ${m.text}`} onClick={() => agent.remove('memories', m.id)} />
      </li>
    ))}
    {!agent.state.memories.length && <li className="py-1 text-dim">Tell Jarvis something about you, and it will remember.</li>}
  </ul>
)
