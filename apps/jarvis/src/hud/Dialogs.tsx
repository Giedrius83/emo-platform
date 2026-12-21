import { ShieldAlert, X } from 'lucide-react'
import { useEffect, useRef, type ReactNode } from 'react'
import { LANGUAGES } from '../lib/speech.ts'
import type { Settings as Values } from '../lib/types.ts'
import type { Agent, Ask } from '../lib/useAgent.ts'

function Dialog({ label, gold, onClose, children }: { label: string; gold?: boolean; onClose: () => void; children: ReactNode }) {
  const ref = useRef<HTMLDialogElement>(null)
  useEffect(() => ref.current!.showModal(), [])
  return (
    <dialog
      ref={ref}
      className="overflow-visible"
      aria-label={label}
      onCancel={(e) => {
        e.preventDefault()
        onClose()
      }}
      onClick={(e) => e.target === ref.current && onClose()}
    >
      <div className="bracket relative" style={gold ? ({ '--edge': 'var(--color-gold)' } as React.CSSProperties) : undefined}>
        <div className="max-h-[calc(100dvh-30px)] overflow-y-auto p-5">{children}</div>
      </div>
    </dialog>
  )
}

/** Nothing private goes to the cloud until the user has answered here. */
export function ClearanceDialog({ ask, agent }: { ask: Ask; agent: Agent }) {
  const { decision, handoff, answer } = ask
  const name = agent.cloud?.name ?? 'the cloud model'
  const files = decision.found.filter((f) => f.what === 'private file')
  const secrets = decision.found.filter((f) => f.what !== 'private file')
  return (
    <Dialog label="Confirm sending private data" gold onClose={() => answer(null)}>
      <h2 className="flex items-center gap-3 text-[21px] font-bold">
        <ShieldAlert size={24} className="flex-none text-gold" aria-hidden="true" />
        This would leave your PC
      </h2>
      <p className="mt-2 text-dim">
        {name} runs in the cloud. {handoff ? 'The work so far' : 'Your message'} contains:
      </p>
      <ul className="my-4 grid gap-2">
        {files.map((f, i) => (
          <li key={`f${i}`} className="border-l-2 border-gold bg-gold/8 px-3 py-1.5">
            <strong>{f.where}</strong>
            {f.why && <span className="block text-[15px] text-dim">Private because of {f.why}</span>}
          </li>
        ))}
        {secrets.map((f, i) => (
          <li key={`s${i}`} className="border-l-2 border-gold bg-gold/8 px-3 py-1.5">
            <strong>Looks like a {f.what}</strong>
            <span className="block text-[15px] text-dim">Found in {f.where}</span>
          </li>
        ))}
      </ul>
      <div className="grid gap-2">
        {decision.localReady && (
          <button className="button solid" onClick={() => answer('local')} autoFocus>
            Keep it on my PC
          </button>
        )}
        <button className="button" onClick={() => answer('redact')}>
          Send without the private parts
        </button>
        <button className="button gold" onClick={() => answer('raw')}>
          Send everything to {name}
        </button>
        <button className="min-h-9 text-dim hover:text-ink" onClick={() => answer(null)}>
          Cancel
        </button>
      </div>
    </Dialog>
  )
}

const Row = ({ label, hint, children }: { label: string; hint?: string; children: ReactNode }) => (
  <label className="flex items-center justify-between gap-4 border-b border-line py-3 font-semibold">
    <span>
      {label}
      {hint && <span className="block text-[15px] leading-tight font-medium text-dim">{hint}</span>}
    </span>
    {children}
  </label>
)

export function Settings({ agent, onClose }: { agent: Agent; onClose: () => void }) {
  const { settings } = agent.state
  const { pc } = agent
  return (
    <Dialog label="Settings" onClose={onClose}>
      <header className="flex items-center justify-between">
        <h2 className="text-[21px] font-bold">Settings</h2>
        <button className="icon -mr-2" onClick={onClose} aria-label="Close settings">
          <X size={20} />
        </button>
      </header>
      {agent.canListen && (
        <Row label="Answer to my name" hint="Say “Jarvis” anywhere in a sentence, hands free">
          <input type="checkbox" role="switch" className="switch" checked={settings.alwaysListen} onChange={(e) => agent.set({ alwaysListen: e.target.checked })} />
        </Row>
      )}
      <Row label="Voice language">
        <select className="field" value={agent.language} onChange={(e) => agent.set({ language: e.target.value })}>
          {LANGUAGES.map(([code, name]) => (
            <option key={code} value={code}>
              {name}
            </option>
          ))}
        </select>
      </Row>
      <Row label="Read replies aloud">
        <select className="field" value={settings.speak} onChange={(e) => agent.set({ speak: e.target.value as Values['speak'] })}>
          <option value="voice">When I speak</option>
          <option value="always">Always</option>
          <option value="never">Never</option>
        </select>
      </Row>
      <Row label="Routing log" hint={`${agent.state.log.length} requests, kept in this browser`}>
        <button className="button" onClick={agent.clearLog} disabled={!agent.state.log.length}>
          Clear
        </button>
      </Row>
      <div className="mt-4 grid gap-2.5 text-[15px] leading-snug text-dim">
        <p>
          {pc
            ? `Memory, tasks and uploads are kept on ${pc.pc}.${pc.agents.length ? ` Other assistants found there: ${pc.agents.join(', ')}.` : ''}`
            : 'To use your files and local models, start Jarvis on your PC and open the link it shows. Until then, memory and tasks stay in this browser.'}
        </p>
        <p>Local models keep what you say on your PC. Cloud models receive it to answer you, and web searches go to a search service. Your browser may send microphone audio to Google, Microsoft or Apple to turn it into text.</p>
        <p>Body readings are simulated until a watch or another device sends real ones. The README shows how to connect one. They are not medical measurements.</p>
      </div>
    </Dialog>
  )
}
