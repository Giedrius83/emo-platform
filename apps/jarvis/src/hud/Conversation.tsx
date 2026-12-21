import { Check, CircleAlert, CloudUpload, Download, LoaderCircle, ShieldQuestion } from 'lucide-react'
import { useEffect, useRef, type ReactNode } from 'react'
import Markdown from 'react-markdown'
import { NOTE } from '../lib/media.ts'
import { nameOf } from '../lib/models.ts'
import type { Message, Part } from '../lib/types.ts'
import type { Agent } from '../lib/useAgent.ts'

const LABELS: Record<string, [string, string]> = {
  'tool-weather': ['Checking the weather', 'Checked the weather'],
  'tool-web_search': ['Searching the web', 'Searched the web'],
  'tool-remember': ['Saving a memory', 'Saved a memory'],
  'tool-forget': ['Forgetting', 'Forgot a memory'],
  'tool-add_task': ['Adding a task', 'Added a task'],
  'tool-complete_task': ['Completing a task', 'Completed a task'],
  'tool-set_timer': ['Starting a timer', 'Started a timer'],
  'tool-cancel_timer': ['Cancelling a timer', 'Cancelled a timer'],
  'tool-ask_agent': ['Asking another assistant', 'Asked another assistant'],
  'tool-list_folder': ['Looking in a folder', 'Looked in a folder'],
  'tool-find_files': ['Finding files', 'Searched your files'],
  'tool-read_file': ['Reading a file', 'Read a file'],
  'tool-look_at_photo': ['Looking at a photo', 'Looked at a photo'],
  'tool-send_file': ['Fetching a file', 'Fetched a file'],
  'tool-write_file': ['Writing a file', 'Wrote a file'],
  'tool-open_on_pc': ['Opening on your PC', 'Opened on your PC'],
  'tool-run_command': ['Running a command', 'Ran a command'],
}

const safe = {
  a: ({ node, ...props }: any) => <a {...props} target="_blank" rel="noreferrer" />,
  // Images in a reply could leak data to other sites through their address.
  img: ({ alt }: any) => <span>{alt}</span>,
}

const REQUESTS: Record<string, (input: any) => [string, string]> = {
  'tool-run_command': ({ why, command }) => [why, command],
  'tool-write_file': ({ path, text }) => [`Write ${path}`, text],
  'tool-open_on_pc': ({ target }) => ['Open this on your PC', target],
  'tool-web_search': ({ query }) => ['Search the web. Private files are part of this conversation', query],
  'tool-ask_agent': ({ agent, prompt }) => [`Send this to ${agent}. Private files are part of this conversation`, prompt],
}

function Did({ children, busy, failed }: { children: ReactNode; busy?: boolean; failed?: boolean }) {
  const Icon = busy ? LoaderCircle : failed ? CircleAlert : Check
  return (
    <p className={`flex items-center gap-2 text-[15px] ${failed ? 'text-gold' : 'text-dim'}`}>
      <Icon size={15} className={`flex-none ${busy ? 'animate-spin text-cyan' : ''}`} aria-hidden="true" />
      <span className="min-w-0">{children}</span>
    </p>
  )
}

function Request({ title, detail, icon, children }: { title: string; detail?: string; icon: ReactNode; children: ReactNode }) {
  return (
    <div className="bracket relative my-1 grid gap-3 bg-gold/8 p-4" style={{ '--edge': 'var(--color-gold)', '--corner': '10px' } as React.CSSProperties} role="alertdialog" aria-label="Jarvis needs your OK">
      <p className="flex gap-2.5 font-semibold">
        <span className="mt-0.5 flex-none text-gold">{icon}</span>
        {title}
      </p>
      {detail && <pre className="code max-h-52">{detail}</pre>}
      <div className="flex flex-wrap gap-2">{children}</div>
    </div>
  )
}

function Piece({ part, message, current, agent }: { part: Part; message: Message; current: boolean; agent: Agent }) {
  if (part.type === 'text') {
    if (message.role !== 'user')
      return (
        <div className="prose">
          <Markdown components={safe}>{part.text}</Markdown>
        </div>
      )
    const note = NOTE.exec(part.text!)
    if (!note) return <p className="whitespace-pre-wrap">{part.text}</p>
    return <p className="text-[14px] text-dim">{note[1] === 'saved on PC' ? 'Saved on your PC' : note[2].split(/[\\/]/).at(-1)}</p>
  }
  if (part.type === 'reasoning') return part.state === 'streaming' ? <Did busy>Thinking it through</Did> : null
  if (part.type === 'file') return <img className="max-h-52 border border-line" src={part.url} alt={part.filename ?? ''} />
  if (part.type === 'tool-hand_to_cloud') {
    if (part.state === 'output-available') return <Did>{part.output.accepted ? 'Handed over to the cloud model' : 'Kept with the local model'}</Did>
    if (part.state !== 'input-available' || agent.busy) return <Did busy={current}>Considering the cloud model</Did>
    if (!current) return <Did failed>The offer to use the cloud was not answered</Did>
    return (
      <Request title={`The local model suggests the cloud: ${part.input.reason}`} icon={<CloudUpload size={19} />}>
        <button className="button gold" onClick={() => agent.answerHandoff(part, true)}>
          Send to {agent.cloud?.name ?? 'the cloud'}
        </button>
        <button className="button" onClick={() => agent.answerHandoff(part, false)}>
          Stay local
        </button>
      </Request>
    )
  }
  if (part.state === 'approval-requested' && REQUESTS[part.type]) {
    const [title, detail] = REQUESTS[part.type](part.input)
    if (!current) return <Did failed>Not answered: {title}</Did>
    return (
      <Request title={title} detail={detail} icon={<ShieldQuestion size={19} />}>
        <button className="button solid" onClick={() => agent.answerApproval(part.approval!.id, true)}>
          Allow
        </button>
        <button className="button" onClick={() => agent.answerApproval(part.approval!.id, false)}>
          Don’t allow
        </button>
        {message.metadata?.tier === 'cloud' && part.type === 'tool-run_command' && <p className="self-center text-[14px] text-dim">The cloud model will see what this prints.</p>}
      </Request>
    )
  }
  if (part.type === 'tool-send_file' && part.output?.url?.startsWith('/api/file?'))
    return (
      <a className="button inline-flex w-fit items-center gap-2" href={part.output.url} download={part.output.name}>
        <Download size={17} aria-hidden="true" /> {part.output.name}
      </a>
    )
  const label = LABELS[part.type]
  if (!label) return null
  if (part.state === 'output-denied' || part.approval?.approved === false) return <Did failed>You did not allow this</Did>
  if (part.output?.withheld) return <Did failed>Private file kept on your PC</Did>
  if (part.state === 'output-error' || part.output?.error) return <Did failed>{label[0]} did not work</Did>
  const done = part.state === 'output-available'
  return (
    <Did busy={!done && current}>
      {done ? label[1] : label[0]}
      {part.output?.private && ' (private, stays local)'}
    </Did>
  )
}

export default function Conversation({ agent }: { agent: Agent }) {
  const { messages, waiting, error } = agent
  const end = useRef<HTMLDivElement>(null)
  useEffect(() => {
    end.current?.scrollIntoView({ block: 'end' })
  }, [messages, waiting, error])
  return (
    <section className="h-full overflow-y-auto overscroll-contain px-4 py-4 text-[17px] lg:px-6" aria-label="Conversation" aria-live="polite">
      <div className="mx-auto flex min-h-full max-w-[720px] flex-col justify-end gap-4">
        {messages.map((m, n) => {
          const gold = m.metadata?.tier === 'cloud'
          return m.role === 'user' ? (
            <article key={m.id} className="ml-auto grid max-w-[85%] gap-1.5 border border-cyan/25 bg-[#0c2036]/90 px-3.5 py-2">
              {m.parts.map((p, i) => (
                <Piece key={i} part={p as Part} message={m} current={false} agent={agent} />
              ))}
            </article>
          ) : (
            <article key={m.id} className={`grid gap-2 border-l-2 bg-void/55 py-1 pl-4 ${gold ? 'border-gold' : 'border-cyan'}`}>
              {m.metadata?.tier && (
                <p className="flex flex-wrap items-center gap-2 text-[13px] text-dim">
                  <span className={`tag ${gold ? 'text-gold' : 'text-cyan'}`}>{gold ? (m.metadata.model?.startsWith('vercel:') ? 'VERCEL' : 'OPENCODE') : 'OLLAMA'}</span>
                  {nameOf(agent.models, m.metadata.model)}
                </p>
              )}
              {m.parts.map((p, i) => (
                <Piece key={i} part={p as Part} message={m} current={n === messages.length - 1} agent={agent} />
              ))}
            </article>
          )
        })}
        {(waiting || agent.routing) && <Did busy>{agent.routing ? 'Choosing where this goes' : 'Thinking'}</Did>}
        {error && (
          <div className="flex flex-wrap items-center gap-3 border-l-2 border-alert bg-alert/8 px-4 py-2.5" role="alert">
            <p className="min-w-0 flex-1">{error}</p>
            <button className="button" onClick={agent.retry}>
              Try again
            </button>
          </div>
        )}
        <div ref={end} />
      </div>
    </section>
  )
}
