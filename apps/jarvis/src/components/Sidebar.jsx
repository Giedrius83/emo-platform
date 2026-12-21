import { Plus, Settings2, SquarePen, X } from 'lucide-react'
import { useState } from 'react'
import { formatLeft } from '../lib/store.js'

const day = (due) => {
  const date = new Date(`${due}T12:00`)
  return Number.isNaN(+date) ? due : date.toLocaleDateString(undefined, { weekday: 'short', day: 'numeric', month: 'short' })
}

function Remove({ label, onClick }) {
  return (
    <button className="icon small remove" onClick={onClick} aria-label={label} title={label}>
      <X size={15} />
    </button>
  )
}

export default function Sidebar({ pc, state, now, actions, open, onClose, onNewChat, onSettings }) {
  const [draft, setDraft] = useState('')
  const tasks = [...state.tasks].sort((a, b) => a.done - b.done)
  return (
    <aside className={`sidebar ${open ? 'open' : ''}`} id="sidebar" aria-label="Tasks, timers and memory">
      <div className="brand">
        <strong>Jarvis</strong>
        <button className="icon only-small" onClick={onClose} aria-label="Close">
          <X size={20} />
        </button>
      </div>
      <button className="new-chat" onClick={onNewChat}>
        <SquarePen size={17} aria-hidden="true" /> New chat
      </button>

      <div className="lists">
        {state.timers.length > 0 && (
          <section>
            <h2>Timers</h2>
            <ul>
              {state.timers.map((t) => (
                <li key={t.id}>
                  <span className="left">{formatLeft(t.endsAt - now)}</span>
                  <span className="grow">{t.label}</span>
                  <Remove label={`Cancel ${t.label}`} onClick={() => actions.remove('timers', t.id)} />
                </li>
              ))}
            </ul>
          </section>
        )}
        <section>
          <h2>Tasks</h2>
          <ul>
            {tasks.map((t) => (
              <li key={t.id} className={t.done ? 'done' : ''}>
                <label className="grow">
                  <input type="checkbox" checked={t.done} onChange={(e) => actions.toggleTask(t.id, e.target.checked)} />
                  <span>
                    {t.text}
                    {t.due && <small>Due {day(t.due)}</small>}
                  </span>
                </label>
                <Remove label={`Delete ${t.text}`} onClick={() => actions.remove('tasks', t.id)} />
              </li>
            ))}
          </ul>
          <form
            className="add"
            onSubmit={(e) => {
              e.preventDefault()
              if (!draft.trim()) return
              actions.addTask(draft.trim())
              setDraft('')
            }}
          >
            <Plus size={16} aria-hidden="true" />
            <input value={draft} onChange={(e) => setDraft(e.target.value)} placeholder="Add a task" aria-label="Add a task" maxLength={300} />
          </form>
        </section>
        <section>
          <h2>Memory</h2>
          {state.memories.length === 0 && <p className="hint">Tell Jarvis something about you, and it will remember.</p>}
          <ul>
            {state.memories.map((m) => (
              <li key={m.id}>
                <span className="grow">{m.text}</span>
                <Remove label={`Forget ${m.text}`} onClick={() => actions.remove('memories', m.id)} />
              </li>
            ))}
          </ul>
        </section>
      </div>

      <div className="foot">
        <p className={`pc ${pc?.online ? 'online' : ''}`}>
          {pc ? (pc.online ? `Connected to ${pc.pc}` : `${pc.pc} is not answering`) : 'No PC connected'}
        </p>
        <button className="icon" onClick={onSettings} aria-label="Settings" title="Settings">
          <Settings2 size={19} />
        </button>
      </div>
    </aside>
  )
}
