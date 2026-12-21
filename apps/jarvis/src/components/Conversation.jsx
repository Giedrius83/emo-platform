import { useEffect, useRef } from 'react'
import Markdown from 'react-markdown'

const LABELS = {
  'tool-weather': ['Checking the weather', 'Checked the weather'],
  'tool-web_search': ['Searching the web', 'Searched the web'],
  'tool-remember': ['Saving a memory', 'Saved a memory'],
  'tool-forget': ['Forgetting', 'Forgot a memory'],
  'tool-add_task': ['Adding a task', 'Added a task'],
  'tool-complete_task': ['Completing a task', 'Completed a task'],
  'tool-set_timer': ['Starting a timer', 'Started a timer'],
  'tool-cancel_timer': ['Cancelling a timer', 'Cancelled a timer'],
}

const link = {
  a: ({ node, ...props }) => <a {...props} target="_blank" rel="noreferrer" />,
  // Images in a reply could leak data to other sites through their address.
  img: ({ alt }) => <span>{alt}</span>,
}

function Part({ part, role }) {
  if (part.type === 'text')
    return role === 'user' ? <p>{part.text}</p> : <Markdown components={link}>{part.text}</Markdown>
  const label = LABELS[part.type]
  if (!label) return null
  if (part.state === 'output-error') return <p className="did failed">{label[0]} did not work</p>
  return <p className="did">{part.state === 'output-available' ? label[1] : `${label[0]}…`}</p>
}

const STARTERS = [
  'Give me my briefing',
  'Set a 10 minute timer for pasta',
  'Remember that I prefer short answers',
  'What is in the news today?',
]

export default function Conversation({ messages, waiting, error, onRetry, onStarter }) {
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
      {messages.map((m) => (
        <article key={m.id} className={`message ${m.role}`}>
          {m.parts.map((part, i) => (
            <Part key={i} part={part} role={m.role} />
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
