import { Check, CircleAlert, Download, LoaderCircle, ShieldQuestion } from 'lucide-react'
import { useEffect, useRef } from 'react'
import Markdown from 'react-markdown'
import { NOTE } from '../lib/media.js'

const LABELS = {
  'tool-weather': ['Checking the weather', 'Checked the weather'],
  'tool-web_search': ['Searching the web', 'Searched the web'],
  'tool-remember': ['Saving a memory', 'Saved a memory'],
  'tool-forget': ['Forgetting', 'Forgot a memory'],
  'tool-add_task': ['Adding a task', 'Added a task'],
  'tool-complete_task': ['Completing a task', 'Completed a task'],
  'tool-set_timer': ['Starting a timer', 'Started a timer'],
  'tool-ask_agent': ['Asking another assistant', 'Asked another assistant'],
  'tool-list_folder': ['Looking in a folder', 'Looked in a folder'],
  'tool-find_files': ['Finding files', 'Searched your files'],
  'tool-read_file': ['Reading a file', 'Read a file'],
  'tool-look_at_photo': ['Looking at a photo', 'Looked at a photo'],
  'tool-send_file': ['Fetching a file', 'Fetched a file'],
  'tool-write_file': ['Writing a file', 'Wrote a file'],
  'tool-open_on_pc': ['Opening on your PC', 'Opened on your PC'],
  'tool-run_command': ['Running a command', 'Ran a command'],
  'tool-cancel_timer': ['Cancelling a timer', 'Cancelled a timer'],
}

const link = {
  a: ({ node, ...props }) => <a {...props} target="_blank" rel="noreferrer" />,
  // Images in a reply could leak data to other sites through their address.
  img: ({ alt }) => <span>{alt}</span>,
}

const REQUESTS = {
  'tool-run_command': ({ why, command }) => [why, command],
  'tool-write_file': ({ path, text }) => [`Write ${path}`, text],
  'tool-open_on_pc': ({ target }) => ['Open this on your PC', target],
}

function Approval({ part, current, onAnswer }) {
  const [title, detail] = REQUESTS[part.type](part.input)
  if (!current) return <Did failed>Not answered: {title}</Did>
  return (
    <div className="approval" role="alertdialog" aria-label="Jarvis needs your OK">
      <p>
        <ShieldQuestion size={20} aria-hidden="true" />
        {title}
      </p>
      <pre>{detail}</pre>
      <div>
        <button className="primary" onClick={() => onAnswer(part.approval.id, true)}>
          Allow
        </button>
        <button className="plain" onClick={() => onAnswer(part.approval.id, false)}>
          Don’t allow
        </button>
      </div>
    </div>
  )
}

function Did({ children, busy, failed }) {
  const Icon = busy ? LoaderCircle : failed ? CircleAlert : Check
  return (
    <p className={`did ${failed ? 'failed' : ''}`}>
      <Icon size={15} className={busy ? 'turning' : ''} aria-hidden="true" />
      <span>{children}</span>
    </p>
  )
}

function Part({ part, role, current, onAnswer }) {
  if (part.type === 'text') {
    if (role !== 'user') return <Markdown components={link}>{part.text}</Markdown>
    const note = NOTE.exec(part.text)
    return note ? <p className="note">{note[1] === 'saved on PC' ? 'Saved on your PC' : note[2]}</p> : <p>{part.text}</p>
  }
  if (part.type === 'reasoning') return part.state === 'streaming' ? <Did busy>Thinking it through…</Did> : null
  if (part.type === 'file') return <img className="photo" src={part.url} alt={part.filename ?? ''} />
  if (part.state === 'approval-requested' && REQUESTS[part.type])
    return <Approval part={part} current={current} onAnswer={onAnswer} />
  if (part.type === 'tool-send_file' && part.output?.url?.startsWith('/api/file?'))
    return (
      <a className="download" href={part.output.url} download={part.output.name}>
        <Download size={17} aria-hidden="true" /> {part.output.name}
      </a>
    )
  const label = LABELS[part.type]
  if (!label) return null
  if (part.state === 'output-denied' || part.approval?.approved === false) return <Did failed>You did not allow this</Did>
  if (part.state === 'output-error' || part.output?.error) return <Did failed>{label[0]} did not work</Did>
  const done = part.state === 'output-available'
  return <Did busy={!done && current}>{done ? label[1] : `${label[0]}…`}</Did>
}

export default function Conversation({ messages, waiting, talking, error, onRetry, onAnswer }) {
  const endRef = useRef(null)
  useEffect(() => {
    endRef.current?.scrollIntoView({ block: 'end' })
  }, [messages, waiting, talking, error])

  return (
    <section className="conversation" aria-label="Conversation" aria-live="polite">
      {messages.map((m, n) => (
        <article key={m.id} className={`message ${m.role}`}>
          {m.parts.map((part, i) => (
            <Part key={i} part={part} role={m.role} current={n === messages.length - 1} onAnswer={onAnswer} />
          ))}
        </article>
      ))}
      {waiting && <Did busy>Thinking…</Did>}
      {error && (
        <div className="error" role="alert">
          <p>{error}</p>
          <button className="plain" onClick={onRetry}>
            Try again
          </button>
        </div>
      )}
      <div ref={endRef} />
    </section>
  )
}
