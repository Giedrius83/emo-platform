import { Check, ChevronDown, RefreshCw } from 'lucide-react'
import { useEffect, useRef, useState } from 'react'
import type { Model, Tier } from '../lib/types.ts'
import type { Agent } from '../lib/useAgent.ts'

const HELP: Record<string, string> = {
  'local off': 'Ollama is not running. Start it on your PC, then refresh.',
  'local empty': 'Ollama is running but has no models. On your PC, run: ollama pull qwen3:8b',
  'local away': 'Local models need Jarvis running on your PC.',
  'local loading': 'Looking for Ollama',
  'cloud missing': 'OpenCode is not installed on your PC. Get it at opencode.ai, sign in, then refresh.',
  'cloud signed-out': 'OpenCode is installed but not signed in. On your PC, run: opencode auth login',
  'cloud failed': 'OpenCode did not answer. Refresh to try again.',
  'cloud no-key': 'Add an OpenCode key to this site to use more models here.',
  'cloud loading': 'Asking OpenCode for your models',
}

const cost = (m: Model) => (m.free ? 'Free' : m.price ? `$${m.price[0]} in, $${m.price[1]} out` : '')
const about = (m: Model, side: Tier) => [side === 'local' ? [m.parameters, m.size].filter(Boolean).join(', ') : cost(m), m.images && 'sees photos', m.tools === false && 'chat only'].filter(Boolean).join(', ')

export default function ModelPicker({ agent, side }: { agent: Agent; side: Tier }) {
  const [open, setOpen] = useState(false)
  const [filter, setFilter] = useState('')
  const box = useRef<HTMLDivElement>(null)
  const { status, models } = agent.models[side]
  const chosen = agent[side]
  useEffect(() => {
    if (!open) return
    const away = (e: Event) => {
      if (e instanceof KeyboardEvent ? e.key === 'Escape' : !box.current?.contains(e.target as Node)) setOpen(false)
    }
    addEventListener('pointerdown', away)
    addEventListener('keydown', away)
    return () => {
      removeEventListener('pointerdown', away)
      removeEventListener('keydown', away)
    }
  }, [open])
  const shown = models.filter((m) => `${m.name} ${m.group ?? ''}`.toLowerCase().includes(filter.toLowerCase()))
  const groups = [...new Set(shown.map((m) => m.group ?? ''))]
  const gold = side === 'cloud'
  return (
    <div ref={box} className="relative min-w-0">
      <button type="button" className="flex min-h-8 max-w-52 items-center gap-1.5 text-[15px]" onClick={() => setOpen(!open)} aria-expanded={open} aria-label={`${gold ? 'Cloud' : 'Local'} model: ${chosen?.name ?? 'none'}`}>
        <i className={`h-2 w-2 flex-none ${chosen ? (gold ? 'bg-gold' : 'bg-cyan') : 'bg-muted'}`} />
        <span className="truncate">{chosen?.name ?? (gold ? 'Choose cloud model' : status === 'loading' ? 'Looking for Ollama' : 'No local model')}</span>
        <ChevronDown size={14} className="flex-none text-dim" aria-hidden="true" />
      </button>
      {open && (
        <div className="absolute bottom-full left-0 z-40 mb-3 flex max-h-[min(420px,60dvh)] w-[min(340px,calc(100vw-40px))] flex-col border border-cyan/40 bg-[#081425] shadow-2xl max-lg:fixed max-lg:inset-x-5 max-lg:bottom-40 max-lg:w-auto">
          <div className="flex items-center gap-2 border-b border-line pl-3">
            <span className="heading flex-1 py-2">{gold ? 'Cloud models' : 'Models on your PC'}</span>
            <button type="button" className="icon" onClick={() => agent.loadModels(true)} disabled={agent.loadingModels} aria-label="Refresh the list" title="Refresh the list">
              <RefreshCw size={15} className={agent.loadingModels ? 'animate-spin' : ''} />
            </button>
          </div>
          {models.length > 8 && <input className="field m-2" value={filter} onChange={(e) => setFilter(e.target.value)} placeholder="Filter by name" aria-label="Filter models" />}
          {status !== 'ok' && <p className="px-3 py-2 text-dim">{HELP[`${side} ${status}`] ?? 'No models found.'}</p>}
          <div className="min-h-0 overflow-y-auto pb-1" role="listbox" aria-label={gold ? 'Cloud models' : 'Local models'}>
            {groups.map((g) => (
              <div key={g} role="group" aria-label={g || undefined}>
                {g && <p className="label px-3 pt-2">{g}</p>}
                {shown
                  .filter((m) => (m.group ?? '') === g)
                  .map((m) => (
                    <button
                      key={m.id}
                      type="button"
                      role="option"
                      aria-selected={m.id === chosen?.id}
                      className={`flex w-full items-center gap-2 px-3 py-1.5 text-left leading-tight hover:bg-cyan/10 ${m.id === chosen?.id ? (gold ? 'bg-gold/12' : 'bg-cyan/12') : ''}`}
                      onClick={() => {
                        agent.set({ [gold ? 'cloudModel' : 'localModel']: m.id })
                        setOpen(false)
                      }}
                    >
                      <span className="min-w-0 flex-1">
                        <span className="block truncate font-semibold">{m.name}</span>
                        <span className="block text-[14px] text-dim">{about(m, side)}</span>
                      </span>
                      {m.id === chosen?.id && <Check size={16} className={gold ? 'text-gold' : 'text-cyan'} aria-hidden="true" />}
                    </button>
                  ))}
              </div>
            ))}
          </div>
          {gold && models.some((m) => m.price) && <p className="border-t border-line px-3 py-1.5 text-[13px] text-dim">Prices per million tokens. Free models may learn from what you send.</p>}
        </div>
      )}
    </div>
  )
}
