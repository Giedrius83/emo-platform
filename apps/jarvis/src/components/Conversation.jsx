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
  if (!current) return <p className="did">Not answered: {title}</p>
  return (
    <div className="approval" role="alertdialog" aria-label="Jarvis needs your OK">
      <p>{title}</p>
      <pre>{detail}</pre>
      <button className="primary" onClick={() => onAnswer(part.approval.id, true)}>
        Allow
      </button>
      <button onClick={() => onAnswer(part.approval.id, false)}>Don’t allow</button>
    </div>
  )
}

function Part({ part, role, current, onAnswer }) {
  if (part.type === 'text') {
    if (role !== 'user') return <Markdown components={link}>{part.text}</Markdown>
    const note = NOTE.exec(part.text)
    return note ? <p className="did">{note[1] === 'saved on PC' ? 'Saved on your PC' : note[2]}</p> : <p>{part.text}</p>
  }
  if (part.type === 'file') return <img className="photo" src={part.url} alt={part.filename ?? ''} />
  if (part.state === 'approval-requested' && REQUESTS[part.type])
    return <Approval part={part} current={current} onAnswer={onAnswer} />
  if (part.type === 'tool-send_file' && part.output?.url?.startsWith('/api/file?'))
    return (
      <p>
        <a href={part.output.url} download={part.output.name}>
          Download {part.output.name}
        </a>
      </p>
    )
  const label = LABELS[part.type]
  if (!label) return null
  if (part.state === 'output-denied' || part.approval?.approved === false) return <p className="did">You did not allow this</p>
  if (part.state === 'output-error' || part.output?.error) return <p className="did failed">{label[0]} did not work</p>
  return <p className="did">{part.state === 'output-available' ? label[1] : `${label[0]}…`}</p>
}

const STARTERS = [
  'Give me my briefing',
  'Set a 10 minute timer for pasta',
  'Remember that I prefer short answers',
  'What is in the news today?',
]

export default function Conversation({ messages, waiting, error, onRetry, onStarter, onAnswer }) {
  const endRef = useRef(null)
  useEffect(() => {
    endRef.current?.scrollIntoView({ block: 'end' })
  }, [messages, waiting, error])

  return (
    <section className="conversation" aria-label="Conversation" aria-live="polite">
      {messages.length === 0 && (
        <div className="empty">
          <h1>What can I take off your mind?</h1>
          <ul>
            {STARTERS.map((s) => (
              <li key={s}>
                <button onClick={() => onStarter(s)}>{s}</button>
              </li>
            ))}
          </ul>
        </div>
      )}
      {messages.map((m, n) => (
        <article key={m.id} className={`message ${m.role}`}>
          {m.parts.map((part, i) => (
            <Part key={i} part={part} role={m.role} current={n === messages.length - 1} onAnswer={onAnswer} />
          ))}
        </article>
      ))}
      {waiting && <p className="did">Thinking…</p>}
      {error && (
        <div className="error" role="alert">
          <p>{error}</p>
          <button onClick={onRetry}>Try again</button>
        </div>
      )}
      <div ref={endRef} />
    </section>
  )
}
