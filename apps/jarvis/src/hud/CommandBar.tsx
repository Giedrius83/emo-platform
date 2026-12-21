import { ArrowUp, FileText, Lock, Mic, Paperclip, Square, X } from 'lucide-react'
import { useRef, useState } from 'react'
import type { Route } from '../lib/types.ts'
import type { Agent } from '../lib/useAgent.ts'
import ModelPicker from './ModelPicker.tsx'

const ROUTES: [Route, string, string][] = [
  ['auto', 'Auto', 'Local first, cloud when it is needed'],
  ['local', 'Local', 'Always your PC'],
  ['cloud', 'Cloud', 'Always the cloud model'],
]

export default function CommandBar({ agent }: { agent: Agent }) {
  const [input, setInput] = useState('')
  const files = useRef<HTMLInputElement>(null)
  const { attachments, attaching, queue, busy, routing, talking } = agent
  const { route } = agent.state.settings
  const { offline } = agent.state.controls
  const ready = !attaching && !routing && Boolean(input.trim() || attachments.length || queue.length)
  const submit = async () => {
    if (!ready) return
    const text = input
    setInput('')
    if (!(await agent.send(text))) setInput((now) => now || text)
  }
  const seen = route === 'cloud' ? agent.cloud : (agent.local ?? agent.cloud)
  const blind = attachments.some((a) => a.preview) && seen && !seen.images
  return (
    <form
      className="panel bracket"
      style={{ '--edge': route === 'cloud' && !offline ? 'var(--color-gold)' : 'var(--color-cyan)' } as React.CSSProperties}
      onSubmit={(e) => {
        e.preventDefault()
        submit()
      }}
    >
      {(attachments.length > 0 || queue.length > 0 || attaching) && (
        <ul className="flex flex-wrap gap-2 px-3 pt-3" aria-label="Goes with your next message">
          {attachments.map((a) => (
            <li key={a.id} className="flex max-w-56 items-center gap-2 border border-line bg-void/60 pl-2">
              {a.preview ? <img src={a.preview} alt="" className="h-6 w-6 object-cover" /> : <FileText size={15} aria-hidden="true" />}
              <span className="truncate text-[15px]">{a.name}</span>
              <button type="button" className="icon h-8 w-8" onClick={() => agent.detach(a.id)} aria-label={`Remove ${a.name}`}>
                <X size={13} />
              </button>
            </li>
          ))}
          {queue.map((path) => (
            <li key={path} className="flex max-w-56 items-center gap-2 border border-cyan/50 bg-cyan/6 pl-2" title={path}>
              <FileText size={15} className="flex-none text-cyan" aria-hidden="true" />
              <span className="truncate text-[15px]">{path.split(/[\\/]/).at(-1)}</span>
              <button type="button" className="icon h-8 w-8" onClick={() => agent.toggleQueued(path)} aria-label={`Take ${path} out of the queue`}>
                <X size={13} />
              </button>
            </li>
          ))}
          {attaching && <li className="self-center text-dim">Preparing files</li>}
        </ul>
      )}
      {blind && <p className="px-3 pt-2 text-[15px] text-gold">{seen.name} cannot see photos. Choose a model that can.</p>}
      <div className="flex items-end gap-1 p-1.5">
        <input
          ref={files}
          type="file"
          multiple
          hidden
          accept={agent.pc ? undefined : 'image/*,video/*,text/*,.md,.csv,.json'}
          onChange={(e) => {
            agent.addFiles(e.target.files!)
            e.target.value = ''
          }}
        />
        <button type="button" className="icon h-10" onClick={() => files.current!.click()} aria-label="Add photos, videos or files" title="Add photos, videos or files">
          <Paperclip size={18} />
        </button>
        <textarea
          className="field-sizing-content max-h-40 min-h-10 min-w-0 flex-1 resize-none bg-transparent py-2 text-[17px] leading-6 placeholder:text-muted"
          rows={1}
          value={input}
          onChange={(e) => setInput(e.target.value)}
          onKeyDown={(e) => {
            if (e.key !== 'Enter' || e.shiftKey || e.nativeEvent.isComposing) return
            e.preventDefault()
            submit()
          }}
          onPaste={(e) => {
            if (!e.clipboardData.files.length) return
            e.preventDefault()
            agent.addFiles(e.clipboardData.files)
          }}
          placeholder={agent.interim || 'Give a command'}
          aria-label="Command for Jarvis"
          maxLength={8000}
        />
        {agent.canListen && (
          <button type="button" className={`icon h-10 ${talking ? 'bg-cyan/15 text-cyan shadow-[0_0_14px_rgb(0_229_255/0.35)]' : ''}`} onClick={agent.talk} aria-pressed={talking} aria-label={talking ? 'Stop listening' : 'Talk to Jarvis'} title={talking ? 'Stop listening' : 'Talk to Jarvis'}>
            <Mic size={19} />
          </button>
        )}
        {busy ? (
          <button type="button" className="button solid h-10 px-3" onClick={agent.interrupt} aria-label="Stop">
            <Square size={14} fill="currentColor" />
          </button>
        ) : (
          <button type="submit" className="button solid h-10 px-3" disabled={!ready} aria-label="Send">
            <ArrowUp size={18} />
          </button>
        )}
      </div>
      <div className="flex flex-wrap items-center gap-x-3 gap-y-1 border-t border-line px-2 py-1.5">
        {offline ? (
          <p className="flex min-h-8 items-center gap-2 px-1 font-semibold text-gold">
            <Lock size={14} aria-hidden="true" /> Offline lock
          </p>
        ) : (
          <div className="flex border border-line" role="radiogroup" aria-label="Where requests go">
            {ROUTES.map(([id, name, hint]) => (
              <button
                key={id}
                type="button"
                role="radio"
                aria-checked={route === id}
                title={hint}
                className={`min-h-8 px-3 text-[15px] font-semibold ${route === id ? (id === 'cloud' ? 'bg-gold text-[#241500]' : 'bg-cyan text-[#03202a]') : 'text-dim hover:text-ink'}`}
                onClick={() => agent.set({ route: id })}
              >
                {name}
              </button>
            ))}
          </div>
        )}
        <ModelPicker agent={agent} side="local" />
        {!offline && <ModelPicker agent={agent} side="cloud" />}
      </div>
    </form>
  )
}
